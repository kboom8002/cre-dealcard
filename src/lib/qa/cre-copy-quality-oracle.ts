/**
 * @file src/lib/qa/cre-copy-quality-oracle.ts
 * @description 딜카드(DealCard) · 뉴스레터(Newsletter) · IM(모바일/PPTX) 전 산출물 통합
 * 한국 상업용 부동산(CRE) 현장 카피 품질 오라클 (CRE-Copy-Oracle).
 *
 * 서교석 중개인 72h 실사용 리뷰 5대 결함 축을 결정론적으로 검수한다:
 * 1. 음절 절단(dangling_syllable_stem): "출퇴근 편", "명도 협", "흡수 용", "공실이 없"
 * 2. 서술어/용어 파손(corrupted_copula): "커짐입니다", "확인 후 중개입니다", "임대가능면적 전부 계약 중시"
 * 3. 블라인드 플레이스홀더·독성 토큰 누출(blind_placeholder_leak): "OO사옥", "undefined", "NaN"
 * 4. 딜카드 비장점·단순 제원·저수익 역효과(dealcard_non_strength): "권역 평균 대비 저수익", "지하1층·지상6층 규모"
 * 5. 뉴스레터 훈계조·내부 라벨(newsletter_preachy_lecture): "팩트 | 브로커 임플리케이션", "선별 매수와 보유 점검"
 * 6. 미검증 설비 단정(unverified_facility_claim): 근거 없는 "승강기·주차 설비 상태 양호", "전면 통창·석재 마감"
 * 7. 노골적 페르소나 호명(explicit_persona_label, Rule 1): "60대 자산가", "70대 매수자", "은퇴 부부"
 */

import { isDisqualifiedDealCardStrength } from '@/ai/prompts/broker-deal-card';

export type CreDeliverableKind = 'deal_card' | 'newsletter' | 'im';

export type CreCopyViolationCode =
  | 'dangling_syllable_stem'
  | 'corrupted_copula'
  | 'blind_placeholder_leak'
  | 'dealcard_non_strength'
  | 'newsletter_preachy_lecture'
  | 'unverified_facility_claim'
  | 'explicit_persona_label';

export interface CreCopyViolation {
  code: CreCopyViolationCode;
  snippet: string;
  message: string;
}

export interface CreCopyOracleOptions {
  deliverable: CreDeliverableKind;
  /** 원문 메모·공적장부·렌트롤 등 검증된 근거 텍스트 (미검증 설비·마감재 판별용) */
  verifiedContext?: string;
}

export interface CreCopyOracleReport {
  ok: boolean;
  deliverable: CreDeliverableKind;
  violations: CreCopyViolation[];
}

const DANGLING_SYLLABLE_STEM_RE =
  /(?:출퇴근\s*편|접근성\s*편|이용\s*편|명도\s*협|조건\s*협|일정\s*협|흡수\s*용|진입\s*용|전환\s*용|확보\s*가|입주\s*가|협의\s*가|공실이\s*없|부담이\s*없|리스크가\s*없|가시성\s*우|접근성\s*양)(?=[.,!?\s]|$)/u;

const CORRUPTED_COPULA_OR_LEXICON_RE =
  /(?:커짐|낮아짐|벌어짐|높아짐|늘어남|줄어듦|좁혀짐|나타남|드러남|이어짐|확대됨|축소됨|강화됨|완화됨)입니다|(?:확인|점검|검토)\s*후\s*중개입니다|임대가능면적\s*전부\s*계약\s*중시|역세권\(도보\s*5분\s*이내\)/u;

const BLIND_PLACEHOLDER_OR_POISON_RE =
  /(?:OO|○○|XX)\s*(?:사옥|빌딩|타워|건물|맨션)|\b(?:undefined|null|NaN|Infinity)\b/iu;

const EXPLICIT_PERSONA_RE =
  /(?:\d{2}대\s*(?:자산가|매수자|투자자)|은퇴\s*(?:부부|자산가|세대)|법인\s*대표\s*맞춤|병원장\s*맞춤|초보\s*투자자용)/u;

const NEWSLETTER_PREACHY_OR_LABEL_RE =
  /(?:\d줄\s*:\s*핵심\s*팩트|브로커\s*임플리케이션|추천\s*액션\s*:|선별\s*매수와\s*보유\s*점검|(?:중개|브리핑|안내)하세요)/u;

const UNVERIFIED_FACILITY_CLAIMS: Array<{ pattern: RegExp; groundKeyword: RegExp; label: string }> = [
  {
    pattern: /승강기·주차\s*설비\s*상태\s*양호/u,
    groundKeyword: /승강기.*양호|주차.*양호/u,
    label: '승강기·주차 설비 상태 양호 단정',
  },
  {
    pattern: /전면\s*통창·석재\s*마감/u,
    groundKeyword: /통창|석재|커튼월/u,
    label: '미검증 외장재(전면 통창·석재 마감) 단정',
  },
  {
    pattern: /스프링클러\s*완비/u,
    groundKeyword: /스프링클러/u,
    label: '미검증 스프링클러 완비 단정',
  },
  {
    pattern: /단독\s*소유\s*확인/u,
    groundKeyword: /단독\s*소유|소유자\s*1인|지분\s*100%/u,
    label: '미검증 단독 소유 단정',
  },
];

export function evaluateCreCopyQuality(
  linesOrText: string | ReadonlyArray<string>,
  options: CreCopyOracleOptions,
): CreCopyOracleReport {
  const lines = (Array.isArray(linesOrText) ? linesOrText : String(linesOrText).split(/\r?\n/))
    .map((line) => String(line ?? '').trim())
    .filter(Boolean);

  const violations: CreCopyViolation[] = [];
  const verifiedContext = options.verifiedContext;

  for (const line of lines) {
    const stemMatch = line.match(DANGLING_SYLLABLE_STEM_RE);
    if (stemMatch) {
      violations.push({
        code: 'dangling_syllable_stem',
        snippet: stemMatch[0],
        message: `미완결 음절 절단이 감지되었습니다: "${line}"`,
      });
    }

    const copulaMatch = line.match(CORRUPTED_COPULA_OR_LEXICON_RE);
    if (copulaMatch) {
      violations.push({
        code: 'corrupted_copula',
        snippet: copulaMatch[0],
        message: `비문 종결어미 또는 용어 오치환이 감지되었습니다: "${line}"`,
      });
    }

    const blindMatch = line.match(BLIND_PLACEHOLDER_OR_POISON_RE);
    if (blindMatch) {
      violations.push({
        code: 'blind_placeholder_leak',
        snippet: blindMatch[0],
        message: `블라인드 플레이스홀더 또는 결측 토큰이 노출되었습니다: "${line}"`,
      });
    }

    const personaMatch = line.match(EXPLICIT_PERSONA_RE);
    if (personaMatch) {
      violations.push({
        code: 'explicit_persona_label',
        snippet: personaMatch[0],
        message: `노골적 매수자 연령·페르소나 호명(Rule 1 위반)이 감지되었습니다: "${line}"`,
      });
    }

    if (options.deliverable === 'deal_card') {
      if (isDisqualifiedDealCardStrength(line, verifiedContext)) {
        violations.push({
          code: 'dealcard_non_strength',
          snippet: line,
          message: `딜카드 장점 부적격 문구(비장점·저수익 경고·단순 스펙·미검증 외장)가 포함되었습니다: "${line}"`,
        });
      }
    }

    if (options.deliverable === 'newsletter') {
      const preachyMatch = line.match(NEWSLETTER_PREACHY_OR_LABEL_RE);
      if (preachyMatch) {
        violations.push({
          code: 'newsletter_preachy_lecture',
          snippet: preachyMatch[0],
          message: `뉴스레터 내부 프롬프트 라벨 또는 상투적 훈계 문구가 감지되었습니다: "${line}"`,
        });
      }
    }

    for (const claim of UNVERIFIED_FACILITY_CLAIMS) {
      if (claim.pattern.test(line) && !claim.groundKeyword.test(verifiedContext ?? '')) {
        violations.push({
          code: 'unverified_facility_claim',
          snippet: line,
          message: `${claim.label}: 원문 근거 없이 단정되었습니다.`,
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    deliverable: options.deliverable,
    violations,
  };
}
