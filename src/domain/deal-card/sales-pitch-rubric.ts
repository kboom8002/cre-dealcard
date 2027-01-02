/**
 * @file src/domain/deal-card/sales-pitch-rubric.ts
 * @description CREDEAL 블라인드 딜카드 2단 비보상 세일즈 피치 자동 채점 루브릭 (Wave 3).
 *
 * 4자 통합 마스터 전략서 Q6:
 * - Stage 1: 비보상 하드 게이트(블라인드 · 4대 표지어 · 3.5% 수익률 · 금지 외래어 · 길이 · 중복) → 1건이라도 위반 시 0점
 * - Stage 2: 5축 100점 BARS 환산식 Σ w_k * (B_k - 1) / 4
 *   - S1 매수 훅·IM 질문 유발력 (25) — 교체 테스트(일반 문구만 있으면 최대 3점 캡)
 *   - S2 전문 어감·압축도 (15) — 16~24자 스윗스팟, STYLE-01~10 무결점
 *   - S3 정직한 실익 전환 (20) — 양면적 사실의 기회 전환 + 표지어 보존
 *   - S4 1+3 내러티브 시너지 (20) — 칩/제목 중복 억제 + 3축 다양성 + 역할 흐름
 *   - S5 근거·블라인드 정밀도 (20) — 조합 재식별 안전 + 조건부 dealNote 이행
 * - 판정 기준: VIP 즉시 발송(≥85 AND 전축 ≥4) / 1줄 편집 검토(72~84) / 재생성(<72)
 */

import { isDisqualifiedDealCardStrength } from '@/ai/prompts/broker-deal-card';
import { validateBlindPoints } from '@/lib/deal-card/blind-guard';
import { DEAL_CARD_HEADLINE_MAX, DEAL_CARD_LINE_MAX } from '@/lib/deal-card/copy-limits';
import { isPointRedundantWithHeadline } from '@/lib/deal-card/ai-copy-finalize';
import {
  checkCombinatorialReidentificationRisk,
  validateFourTruthMarkers,
  type DealCardFactBook,
} from './fact-frame';
import { inspectDealCardStyleAntiPatterns } from './style-linter';
import { inferAlphaCodeFromLine } from './combo-reranker';
import type { DealCardPointAxis } from '@/lib/deal-card/card4-schema';

export interface SalesPitchAxisScore {
  id: 'S1' | 'S2' | 'S3' | 'S4' | 'S5';
  name: string;
  weight: number;
  /** 1 ~ 5 정수 BARS 평점 */
  rating: 1 | 2 | 3 | 4 | 5;
  rationale: string;
}

export type SalesPitchShipDecision =
  | 'vip_direct_send'
  | 'edit_optional'
  | 'regenerate_or_review';

export interface SalesPitchRubricResult {
  stage1Passed: boolean;
  hardGateViolations: string[];
  axes: SalesPitchAxisScore[];
  /** 0 ~ 100 (Stage 1 실패 시 0) */
  totalScore100: number;
  decision: SalesPitchShipDecision;
}

const GENERIC_REPLACEABLE_LINE_RE =
  /(?:현장\s*확인|확인\s*가능|여건\s*확인|검토\s*가능|검토\s*적합|우수\s*입지|추천\s*매물|안정\s*수익)$/;

function clampRating(n: number): 1 | 2 | 3 | 4 | 5 {
  const r = Math.round(n);
  if (r <= 1) return 1;
  if (r === 2) return 2;
  if (r === 3) return 3;
  if (r === 4) return 4;
  return 5;
}

export function evaluateDealCardSalesPitchRubric(params: {
  headline: string;
  points: readonly [string, string, string] | readonly string[];
  pointAxes?: readonly DealCardPointAxis[];
  dealNote?: string | null;
  factBook: DealCardFactBook;
  factContext: string;
  memoText?: string;
  chips?: { region?: string; use?: string; area?: string; priceBand?: string };
}): SalesPitchRubricResult {
  const headline = String(params.headline ?? '').trim();
  const points = params.points.map((p) => String(p ?? '').trim());
  const hardGateViolations: string[] = [];

  // ── Stage 1: 비보상 하드 게이트 ────────────────────────────────────────────────
  if (!headline || headline.length > DEAL_CARD_HEADLINE_MAX) {
    hardGateViolations.push(`HEADLINE_LEN: 제목 길이(${headline.length}자) 상한(${DEAL_CARD_HEADLINE_MAX}자) 위반`);
  }
  if (points.length !== 3 || points.some((p) => !p || p.length > DEAL_CARD_LINE_MAX)) {
    hardGateViolations.push(`POINTS_LEN: 장점 3줄 구성 또는 ${DEAL_CARD_LINE_MAX}자 상한 위반`);
  }

  // 블라인드 위반
  const blindRes = validateBlindPoints([headline, ...points]);
  for (const v of blindRes.violations) {
    if (v.severity === 'error') {
      hardGateViolations.push(`BLIND_GUARD: ${v.reason} ("${v.keyword}")`);
    }
  }

  // 중복 문장
  const normSet = new Set(points.map((p) => p.replace(/\s+/g, '')));
  if (normSet.size < points.length) {
    hardGateViolations.push('DUPLICATE_POINTS: 장점 3줄 내 동일 문구 중복');
  }

  // 4대 표지어 · 문체 하드 블록 · 실격 강점 검사
  for (const [idx, line] of [headline, ...points].entries()) {
    const label = idx === 0 ? 'headline' : `p${idx}`;
    const truth = validateFourTruthMarkers(line, params.factBook, params.memoText ?? '');
    for (const tv of truth.violations) {
      hardGateViolations.push(`${label}:${tv}`);
    }
    const style = inspectDealCardStyleAntiPatterns(line);
    if (style.hasHardBlock) {
      hardGateViolations.push(
        `${label}:STYLE_BLOCK(${style.hits.filter((h) => h.severity === 'block').map((h) => h.id).join(',')})`,
      );
    }
    if (idx > 0 && isDisqualifiedDealCardStrength(line, params.factContext)) {
      hardGateViolations.push(`${label}:DISQUALIFIED_STRENGTH("${line}")`);
    }
  }

  // Tier-3 필수 dealNote 누락 검사 (단, 본문 3줄 중 하나에 이미 고지되어 있으면 통과)
  if (params.factBook.dealNote) {
    const hasDealNote = Boolean(params.dealNote && params.dealNote.trim().length > 0);
    const noteCoreRe =
      params.factBook.dealNote.code === 'eviction_lawsuit'
        ? /소송/
        : params.factBook.dealNote.code === 'eviction_unagreed'
          ? /명도\s*(?:미합의|협의\s*전)/
          : params.factBook.dealNote.code === 'illegal_building'
            ? /위반\s*건축/
            : params.factBook.dealNote.code === 'permit_pending'
              ? /허가\s*(?:미취득|전)|인허가\s*미확정/
              : params.factBook.dealNote.code === 'rent_free'
                ? /렌트\s*프리|무상\s*임대/
                : /전세/;
    const coveredInPoints = points.some((p) => noteCoreRe.test(p));
    if (!hasDealNote && !coveredInPoints) {
      hardGateViolations.push(`MISSING_TIER3_DISCLOSURE: ${params.factBook.dealNote.code} 고지 누락`);
    }
  }

  const stage1Passed = hardGateViolations.length === 0;

  // ── Stage 2: 5축 BARS 평가 ─────────────────────────────────────────────────────
  const inferredAlphas = points.map((p, idx) =>
    inferAlphaCodeFromLine(p, params.pointAxes?.[idx] ?? 'value'),
  );

  // S1: 매수 훅·IM 질문 유발력 (25점) — 교체 테스트(일반 문구 존재 시 최대 3점 캡)
  const replaceableCount = points.filter((p) => GENERIC_REPLACEABLE_LINE_RE.test(p)).length;
  const highSignalCount = points.filter((p) =>
    /(?:[\d,]+(?:만원대|천만원대|억원대|억대|평대|대\s*이상|개\s*호실|%)|약국|내과|병의원|의원|카페|은행|매도인\s*(?:책임\s*)?명도|즉시\s*입주|잔금\s*(?:시|후)|다필지|플랫폼시티|GTX|환승역|트리플|더블)/.test(
      p,
    ),
  ).length;
  let s1Raw = highSignalCount >= 3 ? 5 : highSignalCount === 2 ? 4 : highSignalCount === 1 ? 3 : 2;
  if (replaceableCount >= 1) s1Raw = Math.min(s1Raw, 3);
  if (replaceableCount >= 2) s1Raw = Math.min(s1Raw, 2);
  const s1Rating = clampRating(s1Raw);

  // S2: 전문 어감·압축도 (15점)
  const allLines = [headline, ...points];
  const sweetSpotHits = allLines.filter((l) => l.length >= 14 && l.length <= 25).length;
  const stylePenaltySum = allLines.reduce(
    (acc, l) => acc + inspectDealCardStyleAntiPatterns(l).penaltyScore,
    0,
  );
  const s2Raw =
    stylePenaltySum === 0 && sweetSpotHits >= 3
      ? 5
      : stylePenaltySum <= 0.35 && sweetSpotHits >= 2
        ? 4
        : stylePenaltySum <= 0.7
          ? 3
          : 2;
  const s2Rating = clampRating(s2Raw);

  // S3: 정직한 실익 전환 (20점)
  const defensiveHits = points.filter((p) =>
    /(?:미합의|입주\s*불가|부담|리스크|우려|주의|미달)/.test(p),
  ).length;
  const positiveBenefitHits = points.filter((p) =>
    /(?:추가\s*임대\s*여력|수익\s*개선|절감|확보|완비|매도인\s*(?:책임\s*)?명도|즉시\s*입주|만실|입점|하회|수혜|전면\s*노출|효율|재협의|개발\s*규모)/.test(
      p,
    ),
  ).length;
  const s3Raw =
    defensiveHits > 0
      ? 2
      : positiveBenefitHits >= 3
        ? 5
        : positiveBenefitHits === 2
          ? 4
          : positiveBenefitHits === 1
            ? 3
            : 2;
  const s3Rating = clampRating(s3Raw);

  // S4: 1+3 내러티브 시너지 (20점)
  const headDupCount = points.filter((p) => isPointRedundantWithHeadline(headline, p)).length;
  const uniqueAlphaCount = new Set(inferredAlphas).size;
  const s4Raw =
    headDupCount === 0 && uniqueAlphaCount === 3
      ? 5
      : headDupCount === 0 && uniqueAlphaCount === 2
        ? 4
        : headDupCount === 1
          ? 3
          : 2;
  const s4Rating = clampRating(s4Raw);

  // S5: 근거·블라인드 정밀도 (20점)
  const reid = checkCombinatorialReidentificationRisk({
    region: params.chips?.region ?? '',
    priceBand: params.chips?.priceBand,
    headline,
    points,
  });
  const s5Raw = !stage1Passed ? 1 : reid.riskLevel === 'high' ? 3 : reid.riskLevel === 'medium' ? 4 : 5;
  const s5Rating = clampRating(s5Raw);

  const axes: SalesPitchAxisScore[] = [
    {
      id: 'S1',
      name: '매수 훅·IM 질문 유발력',
      weight: 25,
      rating: s1Rating,
      rationale: `고신호 줄 ${highSignalCount}/3, 일반 대체가능 줄 ${replaceableCount}건`,
    },
    {
      id: 'S2',
      name: '전문 어감·압축도',
      weight: 15,
      rating: s2Rating,
      rationale: `14~25자 스윗스팟 ${sweetSpotHits}/4, STYLE 감점합 ${stylePenaltySum.toFixed(2)}`,
    },
    {
      id: 'S3',
      name: '정직한 실익 전환',
      weight: 20,
      rating: s3Rating,
      rationale: `실익 전환 줄 ${positiveBenefitHits}/3, 방어 문구 ${defensiveHits}건`,
    },
    {
      id: 'S4',
      name: '1+3 내러티브 시너지',
      weight: 20,
      rating: s4Rating,
      rationale: `고유 AlphaCode ${uniqueAlphaCount}/3, 제목 중복 ${headDupCount}건`,
    },
    {
      id: 'S5',
      name: '근거·블라인드 정밀도',
      weight: 20,
      rating: s5Rating,
      rationale: `조합 재식별 위험=${reid.riskLevel}`,
    },
  ];

  const rawScore100 = axes.reduce((sum, a) => sum + a.weight * ((a.rating - 1) / 4), 0);
  const totalScore100 = stage1Passed ? Math.round(rawScore100 * 100) / 100 : 0;
  const allAxesAtLeast4 = axes.every((a) => a.rating >= 4);

  const decision: SalesPitchShipDecision =
    stage1Passed && totalScore100 >= 85 && allAxesAtLeast4
      ? 'vip_direct_send'
      : stage1Passed && totalScore100 >= 72
        ? 'edit_optional'
        : 'regenerate_or_review';

  return {
    stage1Passed,
    hardGateViolations,
    axes,
    totalScore100,
    decision,
  };
}
