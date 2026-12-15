/**
 * src/domain/magazine/event-taxonomy-c1-c8.ts — C1~C8 통합 사건 분류기 · 법령단계 · 모집단 배지 (WP-M5: M5.1)
 *
 * ChatGPT Repo Kit (C1~C8) & Playbook v0.5 (7분류) 통합:
 * - C1..C8 <-> Playbook 7분류 + culture_lifestyle(보조 코너, 온도·필수소식 제외) 1:1 양방향 호환.
 * - 모집단·분모 배지 자동 부착 + 면적 공실률→점포 개수 환산 하드 차단(T07).
 * - 법령 5단계(proposed|committee|passed|promulgated|effective) & 정정고시·도시정비 단계(추진위≠착공, A4/T07).
 */

export type EventCategoryCode =
  | 'C1'
  | 'C2'
  | 'C3'
  | 'C4'
  | 'C5'
  | 'C6'
  | 'C7'
  | 'C8'
  | 'culture_lifestyle';

export type PlaybookCategoryCode =
  | 'price_deal'
  | 'rent_district'
  | 'rate_loan'
  | 'tax_succession'
  | 'law_dispute'
  | 'location_dev'
  | 'ops_valueup'
  | 'culture_lifestyle';

export type LegalStage =
  | 'proposed'
  | 'committee'
  | 'passed'
  | 'promulgated'
  | 'effective';

export interface EventCategoryMeta {
  code: EventCategoryCode;
  badge: string;
  labelKo: string;
  playbookCategory: PlaybookCategoryCode;
  includeInTemperatureAndMustCarry: boolean;
}

export const EVENT_CATEGORY_TAXONOMY: Readonly<Record<EventCategoryCode, EventCategoryMeta>> = {
  C1: {
    code: 'C1',
    badge: '[시세·거래]',
    labelKo: '거래·가격',
    playbookCategory: 'price_deal',
    includeInTemperatureAndMustCarry: true,
  },
  C2: {
    code: 'C2',
    badge: '[임대·상권]',
    labelKo: '임대·상권',
    playbookCategory: 'rent_district',
    includeInTemperatureAndMustCarry: true,
  },
  C3: {
    code: 'C3',
    badge: '[수요·소비]',
    labelKo: '임차수요·관광소비',
    playbookCategory: 'rent_district',
    includeInTemperatureAndMustCarry: true,
  },
  C4: {
    code: 'C4',
    badge: '[정비·개발]',
    labelKo: '도시정비·교통개발',
    playbookCategory: 'location_dev',
    includeInTemperatureAndMustCarry: true,
  },
  C5: {
    code: 'C5',
    badge: '[금리·여신]',
    labelKo: '금리·대출',
    playbookCategory: 'rate_loan',
    includeInTemperatureAndMustCarry: true,
  },
  C6: {
    code: 'C6',
    badge: '[법령·판례]',
    labelKo: '법령·판례',
    playbookCategory: 'law_dispute',
    includeInTemperatureAndMustCarry: true,
  },
  C7: {
    code: 'C7',
    badge: '[공사·운영]',
    labelKo: '신축·공사비·수리',
    playbookCategory: 'ops_valueup',
    includeInTemperatureAndMustCarry: true,
  },
  C8: {
    code: 'C8',
    badge: '[세제·승계]',
    labelKo: '세금·상속·증여',
    playbookCategory: 'tax_succession',
    includeInTemperatureAndMustCarry: true,
  },
  culture_lifestyle: {
    code: 'culture_lifestyle',
    badge: '[쉬어가기]',
    labelKo: '자산가 라이프·문화',
    playbookCategory: 'culture_lifestyle',
    includeInTemperatureAndMustCarry: false,
  },
};

export function mapEventCodeToPlaybookCategory(code: EventCategoryCode): PlaybookCategoryCode {
  return EVENT_CATEGORY_TAXONOMY[code].playbookCategory;
}

export function mapPlaybookCategoryToEventCode(pb: PlaybookCategoryCode): EventCategoryCode {
  switch (pb) {
    case 'price_deal':
      return 'C1';
    case 'rent_district':
      return 'C2';
    case 'rate_loan':
      return 'C5';
    case 'tax_succession':
      return 'C8';
    case 'law_dispute':
      return 'C6';
    case 'location_dev':
      return 'C4';
    case 'ops_valueup':
      return 'C7';
    case 'culture_lifestyle':
      return 'culture_lifestyle';
  }
}

export function classifyEventCategory(text: string): EventCategoryCode {
  const t = (text ?? '').trim();
  if (!t) return 'C1';
  if (/기준금리|대출금리|주택담보|기업대출|ECOS|LTV|DSR|RTI/i.test(t)) return 'C5';
  if (/세법|종부세|취득세|양도세|상속|증여|감정평가|부담부/.test(t)) return 'C8';
  // 공실률·임대료 주제는 해설 말미의 '관리비' 점검 문구에 밀려 C7(공사·운영)로 오분류되지 않도록 우선 판별
  if (/공실률|임대료|임대가격지수|소규모\s*상가|중대형\s*상가|일반상가|오피스\s*공실|상가\s*공실/.test(t)) return 'C2';
  if (/공사비|건축비|대수선|리모델링|관리비|시공/.test(t)) return 'C7';
  if (/재개발|재건축|추진위|정비구역|지구단위계획|역세권\s*개발|GTX|착공|준공|복합개발|실시계획/.test(t)) return 'C4';
  if (/시행령|입법예고|대법원|판결|임대차보호법|상임법|권리금|조례/.test(t)) return 'C6';
  if (/방문객|유동인구|매출지수|관광|소비/.test(t)) return 'C3';
  if (/실거래|거래량|매매|거래금액|통건물|꼬마빌딩/.test(t)) return 'C1';
  if (/클래식|건강검진|미식|갤러리|여가|전시/.test(t)) return 'culture_lifestyle';
  return 'C1';
}

export function resolvePopulationBadge(text: string): string | null {
  const t = text ?? '';
  if (/공실률/.test(t) && /상가/.test(t)) {
    if (/소규모/.test(t)) return '소규모 상가(2층·330㎡ 이하) · 임대 가능 면적 기준';
    return '일반상가 · 임대 가능 면적 기준';
  }
  if (/공실률/.test(t) && /오피스/.test(t)) {
    if (/프라임|A급|글로벌/i.test(t)) return '글로벌 프라임 A급 한정';
    return '한국부동산원 6층 이상 일반빌딩 기준';
  }
  if (/신규\s*취급액/.test(t)) return '한국은행 예금은행 신규 취급액 기준';
  return null;
}

/** T07: 면적 기준 공실률을 점포 개수로 오역·환산하는 문장 차단 */
export function detectAreaVacancyToStoreCountConversion(text: string): string | null {
  if (!text) return null;
  if (/(?:점포|가게|호실)\s*(?:수|개수).{0,18}공실|공실률.{0,18}(?:점포|가게)\s*(?:개수|개\s*중\s*\d+개)/.test(text)) {
    return '면적 기준 공실률을 점포 개수 비율로 환산하여 표기할 수 없습니다 (T07).';
  }
  return null;
}

export function validateLegalStageAndFreshness(input: {
  text: string;
  legalStage?: LegalStage;
  publishedAtYmd?: string;
  issueDateYmd?: string;
  correctedNoticeDate?: string;
}): {
  valid: boolean;
  hardErrors: string[];
  warnings: string[];
  needsReverifyDueToAge: boolean;
} {
  const hardErrors: string[] = [];
  const warnings: string[] = [];
  const text = input.text ?? '';

  // A4/T07: 추진위 구성 승인을 '착공' 또는 '확정 준공'으로 승격 표현 차단
  if (
    (/추진위|추진위원회/.test(text) || input.legalStage === 'proposed' || input.legalStage === 'committee') &&
    /(?:착공에\s*들어갔|곧\s*착공|착공\s*확정|이미\s*시행)/.test(text)
  ) {
    hardErrors.push('추진위 승인 또는 입법예고·심의 단계 사업을 착공·확정 시행으로 승격 표기할 수 없습니다 (T07).');
  }

  // V-24: 미시행 제도/고시 기사가 발행일 기준 3일 초과 경과 시 재확인 경고
  let needsReverifyDueToAge = false;
  if (
    input.legalStage &&
    input.legalStage !== 'effective' &&
    input.publishedAtYmd &&
    input.issueDateYmd
  ) {
    const pubMs = Date.parse(`${input.publishedAtYmd}T00:00:00+09:00`);
    const issMs = Date.parse(`${input.issueDateYmd}T00:00:00+09:00`);
    if (Number.isFinite(pubMs) && Number.isFinite(issMs)) {
      const diffDays = (issMs - pubMs) / (1000 * 60 * 60 * 24);
      if (diffDays > 3) {
        needsReverifyDueToAge = true;
        warnings.push(
          `미시행 제도 기사(${input.publishedAtYmd})가 발행일(${input.issueDateYmd}) 대비 ${Math.floor(diffDays)}일 경과하여 본회의/공포/정정고시 최신 상태 재확인이 필요합니다 (V-24).`,
        );
      }
    }
  }

  return {
    valid: hardErrors.length === 0,
    hardErrors,
    warnings,
    needsReverifyDueToAge,
  };
}
