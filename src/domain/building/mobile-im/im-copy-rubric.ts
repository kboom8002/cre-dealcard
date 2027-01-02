/**
 * @file src/domain/building/mobile-im/im-copy-rubric.ts
 * @description CREDEAL IM 멀티슬롯(투자 포인트 3선 + 슬라이드 4~10 4대 해설) 2단 비보상 채점 엔진 (Wave 3).
 *
 * 3대 프론티어 LLM IM 위원회 합의 스펙(`im-rubric-and-judge-spec.v1.json`)의 순수 도메인 코드화:
 * - Stage 1: 비보상 하드 게이트(헌법 §1~§5 · SSOT 수치 · im-copy-lexicon-ssot · im-style-linter · 3-gram>0.65)
 * - Stage 2: 5축 100점 BARS + 결정론 편향 방지 캡
 *   - I1 언더라이팅 설득력 (25)
 *   - I2 다원천 팩트 교차 종합 (25)
 *   - I3 기관급 문체·조판 밀도 (20) — 본문 >95자 또는 동일 어미 3연속 시 최대 3점 캡
 *   - I4 슬라이드 간 직교성 (15) — Slide 2 ↔ Slide 4~10 3-gram Jaccard >0.40 시 최대 2점 캡
 *   - I5 제약·리스크 정직 고지 (15) — 필수 제약 1건 누락 시 I5 최대 2점 + 총점 74점 상한 캡
 */

import { findNumbersNotInContext } from '@/lib/magazine/ai-comment-schema';
import { auditImCopyLexicon } from './im-copy-lexicon-ssot';
import {
  compute3GramJaccard,
  detectMonotoneSentenceEndings,
  inspectImCopyStyle,
} from './im-style-linter';

export interface ImRubricPointInput {
  title: string;
  body: string;
}

export interface ImRubricSlideNarrativesInput {
  location?: string;
  land?: string;
  leaseYield?: string;
  compsClosing?: string;
}

export interface ImRubricAxisScore {
  id: 'I1' | 'I2' | 'I3' | 'I4' | 'I5';
  name: string;
  weight: number;
  rating: 1 | 2 | 3 | 4 | 5;
  rationale: string;
}

export interface ImCopyRubricResult {
  stage1Passed: boolean;
  hardGateViolations: string[];
  axes: ImRubricAxisScore[];
  maxCrossSlideJaccard: number;
  missingMandatoryConstraints: string[];
  /** 0 ~ 100 (Stage 1 실패 시 0, I5 필수 제약 누락 시 최대 74점 상한) */
  totalScore100: number;
  decision: 'institutional_ready' | 'edit_optional' | 'regenerate_or_review';
}

const PROSE_LOT_REPEAT_RE = /[가-힣]{2,6}동(?:\d+가)?\s+\d{1,4}(?:-\d{1,4})?(?:번지)?/;
const FORBIDDEN_YIELD_TERM_RE =
  /(?:연\s*순수익률|명목\s*수익률|실수령\s*수익률|표면\s*수익률|현행\s*임대수익률|자본환원율|Cap\s*Rate|캡레이트)/i;
const OVER_10EOK_DECIMAL_RE = /(?<!\d)[1-9]\d+\.\d+\s*억\s*원?/;
const SMALL_SAMPLE_MEDIAN_RE = /(?:표본|비교\s*사례)\s*[1-4]\s*건[^\n.]{0,20}중앙값/;
const PHONE_PII_RE = /01[016789][-\s]?\d{3,4}[-\s]?\d{4}/;
const TEASER_VAGUE_BAND_RE =
  /\d[\d,.]*\s*(?:만\s*원?|억\s*원?|평)\s*대(?!비|출|지|금|상|표|응|로변)|\d[\d,]*\s*대\s*이상|(?:19|20)\d0년대/;

function clampRating(n: number): 1 | 2 | 3 | 4 | 5 {
  const r = Math.round(n);
  if (r <= 1) return 1;
  if (r === 2) return 2;
  if (r === 3) return 3;
  if (r === 4) return 4;
  return 5;
}

export function evaluateImMultiSlotRubric(params: {
  points: readonly ImRubricPointInput[];
  slideNarratives?: ImRubricSlideNarrativesInput;
  numberAllowlistContext?: string;
  mandatoryConstraints?: readonly string[];
}): ImCopyRubricResult {
  const points = params.points.map((p) => ({
    title: String(p.title ?? '').trim(),
    body: String(p.body ?? '').trim(),
  }));
  const narr = params.slideNarratives ?? {};
  const narrativeEntries = (
    [
      ['location', narr.location],
      ['land', narr.land],
      ['leaseYield', narr.leaseYield],
      ['compsClosing', narr.compsClosing],
    ] as const
  ).filter(([, v]) => typeof v === 'string' && v.trim().length > 0) as Array<[string, string]>;

  const hardGateViolations: string[] = [];

  // ── Stage 1: 비보상 하드 게이트 ────────────────────────────────────────────────
  if (points.length !== 3 || points.some((p) => !p.title || !p.body)) {
    hardGateViolations.push('POINTS_COUNT: 투자 포인트 3개(제목+본문) 필수');
  }

  for (const [idx, pt] of points.entries()) {
    const slot = `P${idx + 1}`;
    const combined = `${pt.title} ${pt.body}`;
    if (pt.title.length > 28) hardGateViolations.push(`${slot}_TITLE_CAP: 소제목 28자 초과(${pt.title.length}자)`);
    if (pt.body.length > 120) hardGateViolations.push(`${slot}_BODY_CAP: 본문 120자 초과(${pt.body.length}자)`);
    if (PROSE_LOT_REPEAT_RE.test(combined)) hardGateViolations.push(`${slot}_S1_PROSE_LOT_REPEAT`);
    if (PHONE_PII_RE.test(combined)) hardGateViolations.push(`${slot}_S1_PHONE_PII_LEAK`);
    if (FORBIDDEN_YIELD_TERM_RE.test(combined)) hardGateViolations.push(`${slot}_S2_FORBIDDEN_YIELD_LABEL`);
    if (OVER_10EOK_DECIMAL_RE.test(combined)) hardGateViolations.push(`${slot}_S3_OVER_10EOK_DECIMAL`);
    if (SMALL_SAMPLE_MEDIAN_RE.test(combined)) hardGateViolations.push(`${slot}_S3_SMALL_SAMPLE_MEDIAN`);
    if (TEASER_VAGUE_BAND_RE.test(combined)) hardGateViolations.push(`${slot}_TEASER_BAND_LEAK`);

    const style = inspectImCopyStyle({ title: pt.title, body: pt.body });
    if (style.hasHardBlock) {
      hardGateViolations.push(
        `${slot}_STYLE_BLOCK(${style.hits.filter((h) => h.severity === 'block').map((h) => h.id).join(',')})`,
      );
    }

    if (params.numberAllowlistContext) {
      const stripped = combined.replace(/\((?:약\s*)?[\d,.]+\s*㎡\)/g, '');
      const ungrounded = findNumbersNotInContext(stripped, params.numberAllowlistContext);
      if (ungrounded.length > 0) {
        hardGateViolations.push(`${slot}_UNGROUNDED_NUM(${ungrounded.join(',')})`);
      }
    }
  }

  // Slide 4~10 해설 검사 + 교차 3-gram Jaccard 측정
  const slide2AllText = points.map((p) => `${p.title} ${p.body}`).join(' ');
  let maxCrossSlideJaccard = 0;

  for (const [key, text] of narrativeEntries) {
    if (text.length > 260) hardGateViolations.push(`SLIDE_${key}_CAP: 해설 260자 초과(${text.length}자)`);
    if (PHONE_PII_RE.test(text)) hardGateViolations.push(`SLIDE_${key}_PHONE_PII_LEAK`);
    if (FORBIDDEN_YIELD_TERM_RE.test(text)) hardGateViolations.push(`SLIDE_${key}_FORBIDDEN_YIELD_LABEL`);
    if (OVER_10EOK_DECIMAL_RE.test(text)) hardGateViolations.push(`SLIDE_${key}_OVER_10EOK_DECIMAL`);
    if (SMALL_SAMPLE_MEDIAN_RE.test(text)) hardGateViolations.push(`SLIDE_${key}_SMALL_SAMPLE_MEDIAN`);

    const style = inspectImCopyStyle({ body: text, isCommentary: true });
    if (style.hasHardBlock) {
      hardGateViolations.push(
        `SLIDE_${key}_STYLE_BLOCK(${style.hits.filter((h) => h.severity === 'block').map((h) => h.id).join(',')})`,
      );
    }
    const lex = auditImCopyLexicon(text);
    if (!lex.ok && lex.hits.some((h) => h.category !== 'jargon')) {
      hardGateViolations.push(`SLIDE_${key}_LEXICON_BLOCK(${lex.hits.map((h) => h.match).join(',')})`);
    }

    const j = compute3GramJaccard(slide2AllText, text);
    if (j > maxCrossSlideJaccard) maxCrossSlideJaccard = j;
    if (j > 0.65) {
      hardGateViolations.push(`SLIDE_${key}_CROSS_DUPLICATE_BLOCK(jaccard=${j})`);
    }
  }

  const stage1Passed = hardGateViolations.length === 0;

  // ── Stage 2: 5축 BARS + 결정론 캡 ──────────────────────────────────────────────
  const allCombined = [slide2AllText, ...narrativeEntries.map(([, t]) => t)].join(' ');

  // I1: 언더라이팅 설득력 (25)
  const strongPointsCount = points.filter((p) => {
    const s = `${p.title} ${p.body}`;
    return (
      /\d/.test(s) &&
      /(?:실투자\s*수익률|월\s*임대료|계약\s*월세|보증금|용적률|대지\s*평당가|명도|공실|단독\s*사옥|역\s*도보|코너|승강기|주차|공시지가)/.test(
        s,
      )
    );
  }).length;
  const i1Rating = clampRating(strongPointsCount >= 3 ? 5 : strongPointsCount === 2 ? 4 : 2);

  // I2: 다원천 팩트 교차 종합 (25)
  const sourceSignals = [
    /역\s*도보|역세권|노선|도로|코너/.test(allCombined),
    /연면적|대지|용도지역|용적률|준공|승강기|주차/.test(allCombined),
    /보증금|월세|임대료|수익률|임차|만실|공실|명도/.test(allCombined),
    /공시지가|실거래|비교|단가/.test(allCombined),
  ].filter(Boolean).length;
  const i2Rating = clampRating(sourceSignals >= 4 ? 5 : sourceSignals === 3 ? 4 : sourceSignals === 2 ? 3 : 2);

  // I3: 기관급 문체·조판 밀도 (20) — 본문 >95자 시 최대 3점 캡, 동일 어미 3연속 시 최대 3점 캡
  const anyBodyOver95 = points.some((p) => p.body.length > 95);
  const sweetPointsCount = points.filter(
    (p) => p.title.length >= 12 && p.title.length <= 24 && p.body.length >= 42 && p.body.length <= 95,
  ).length;
  const monotoneEndings = detectMonotoneSentenceEndings(points.map((p) => p.body));
  const stylePenSum = points.reduce(
    (sum, p) => sum + inspectImCopyStyle({ title: p.title, body: p.body }).penaltyScore,
    0,
  );
  let i3Raw = sweetPointsCount === 3 && stylePenSum === 0 ? 5 : sweetPointsCount >= 2 && stylePenSum <= 0.3 ? 4 : 3;
  if (anyBodyOver95 || monotoneEndings) i3Raw = Math.min(i3Raw, 3);
  const i3Rating = clampRating(i3Raw);

  // I4: 슬라이드 간 직교성 (15) — Slide 2 ↔ Slide 4~10 3-gram Jaccard >0.40 시 최대 2점 캡
  const maxIntraPointJaccard =
    points.length === 3
      ? Math.max(
          compute3GramJaccard(points[0].body, points[1].body),
          compute3GramJaccard(points[1].body, points[2].body),
          compute3GramJaccard(points[0].body, points[2].body),
        )
      : 0;
  let i4Raw = maxCrossSlideJaccard <= 0.25 && maxIntraPointJaccard <= 0.25 ? 5 : maxCrossSlideJaccard <= 0.4 ? 4 : 2;
  if (maxCrossSlideJaccard > 0.4) i4Raw = Math.min(i4Raw, 2);
  const i4Rating = clampRating(i4Raw);

  // I5: 제약·리스크 정직 고지 (15) — 필수 제약 1건 누락 시 I5 최대 2점 + 총점 74점 상한 캡
  const mandatoryConstraints = params.mandatoryConstraints ?? [];
  const missingMandatoryConstraints: string[] = [];
  for (const c of mandatoryConstraints) {
    if (c === 'rent_free' && !/렌트프리|무상\s*임대/.test(allCombined)) {
      missingMandatoryConstraints.push(c);
    } else if (c === 'jeonse_return' && !/전세/.test(allCombined)) {
      missingMandatoryConstraints.push(c);
    } else if (c === 'partial_vacancy' && !/공실/.test(allCombined)) {
      missingMandatoryConstraints.push(c);
    } else if (c === 'short_expiry' && !/만기/.test(allCombined)) {
      missingMandatoryConstraints.push(c);
    }
  }
  const i5Rating = clampRating(missingMandatoryConstraints.length > 0 ? 2 : 5);

  const axes: ImRubricAxisScore[] = [
    { id: 'I1', name: '언더라이팅 설득력', weight: 25, rating: i1Rating, rationale: `고신호 포인트 ${strongPointsCount}/3` },
    { id: 'I2', name: '다원천 팩트 교차 종합', weight: 25, rating: i2Rating, rationale: `원천 결합 ${sourceSignals}/4축` },
    {
      id: 'I3',
      name: '기관급 문체·조판 밀도',
      weight: 20,
      rating: i3Rating,
      rationale: `스윗스팟 ${sweetPointsCount}/3, >95자=${anyBodyOver95}, 단조어미=${monotoneEndings}`,
    },
    {
      id: 'I4',
      name: '슬라이드 간 직교성',
      weight: 15,
      rating: i4Rating,
      rationale: `교차 3-gram 최대=${maxCrossSlideJaccard}, 포인트 간 최대=${maxIntraPointJaccard}`,
    },
    {
      id: 'I5',
      name: '제약·리스크 정직 고지',
      weight: 15,
      rating: i5Rating,
      rationale:
        missingMandatoryConstraints.length > 0
          ? `필수 제약 누락(${missingMandatoryConstraints.join(',')}) → 총점 74점 상한 캡`
          : '필수 제약 100% 반영',
    },
  ];

  let totalScore100 = 0;
  if (stage1Passed) {
    const raw100 = axes.reduce((acc, a) => acc + a.weight * ((a.rating - 1) / 4), 0);
    totalScore100 = Math.round(raw100 * 100) / 100;
    if (missingMandatoryConstraints.length > 0) {
      totalScore100 = Math.min(74, totalScore100);
    }
  }

  const allAtLeast4 = axes.every((a) => a.rating >= 4);
  const decision: ImCopyRubricResult['decision'] =
    stage1Passed && totalScore100 >= 85 && allAtLeast4
      ? 'institutional_ready'
      : stage1Passed && totalScore100 >= 72
        ? 'edit_optional'
        : 'regenerate_or_review';

  return {
    stage1Passed,
    hardGateViolations,
    axes,
    maxCrossSlideJaccard,
    missingMandatoryConstraints,
    totalScore100,
    decision,
  };
}
