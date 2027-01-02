/**
 * @file src/domain/deal-card/fact-frame.ts
 * @description CREDEAL 블라인드 딜카드 5속성 FactFrame · 18종 AlphaCode · 7대 서브포스처 ·
 *              지명/임차 분리 · 고위험 경제 추정치 검증 · 4대 정직 표지어 · 3-Tier dealNote SSoT.
 *
 * 4자 통합 마스터 전략서(Antigravity + Gemini + Claude + ChatGPT) Wave 1 코어 모듈.
 * 도메인 헌법 v1.2 (§1 상시 블라인드 · §2 실투자 수익률/3.5% 경계 · §5 허위/추정 금지 · §7 One-In One-Out) 준수.
 */

import type { DealCardPointAxis, DealCardPosture } from '@/lib/deal-card/card4-schema';
import {
  hasExplicitNegativeEvictionInMemo,
  hasExplicitUnagreedEvictionInMemo,
  hasSellerResponsibleHandoverInMemo,
  isCompletionYearNewBuildOnlyMemo,
} from '@/lib/deal-card/llm-memo-facts-reconciler';
import {
  formatBandedMonthlyRent,
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import {
  SURROUNDING_LANDMARK_RE,
  extractConfirmedOnSiteTenantCategories,
  stripSurroundingLandmarksForTenantExtraction,
} from './tenant-landmark-guard';

export {
  SURROUNDING_LANDMARK_RE,
  extractConfirmedOnSiteTenantCategories,
  stripSurroundingLandmarksForTenantExtraction,
};

export const DEAL_CARD_SUB_POSTURES = [
  'income_core',
  'income_leaseup',
  'trading_undervalued',
  'owner_immediate',
  'owner_hybrid',
  'dev_newbuild',
  'dev_remodel',
] as const;
export type DealCardSubPosture = (typeof DEAL_CARD_SUB_POSTURES)[number];

export const DEAL_CARD_ALPHA_CODES = [
  // yield (5)
  'verified_yield_rent',
  'vacancy_leaseup_gain',
  'rent_reset_headroom',
  'occupancy_cost_saving',
  'deposit_equity_relief',
  // tenant (3)
  'anchor_ground_floor',
  'medical_essential_mix',
  'diversified_full_lease',
  // location (3)
  'transit_hub_access',
  'corner_road_frontage',
  'district_demand_catalyst',
  // scarcity (2)
  'large_multi_parcel',
  'standalone_hq_scale',
  // building (3)
  'immediate_entry_scope',
  'parking_elevator_spec',
  'recent_or_remodel_cond',
  // value (2)
  'comp_price_gap',
  'dev_far_handover_plan',
] as const;
export type DealCardAlphaCode = (typeof DEAL_CARD_ALPHA_CODES)[number];

export const ALPHA_CODE_TO_AXIS: Readonly<Record<DealCardAlphaCode, DealCardPointAxis>> = {
  verified_yield_rent: 'yield',
  vacancy_leaseup_gain: 'yield',
  rent_reset_headroom: 'yield',
  occupancy_cost_saving: 'yield',
  deposit_equity_relief: 'yield',
  anchor_ground_floor: 'tenant',
  medical_essential_mix: 'tenant',
  diversified_full_lease: 'tenant',
  transit_hub_access: 'location',
  corner_road_frontage: 'location',
  district_demand_catalyst: 'location',
  large_multi_parcel: 'scarcity',
  standalone_hq_scale: 'scarcity',
  immediate_entry_scope: 'building',
  parking_elevator_spec: 'building',
  recent_or_remodel_cond: 'building',
  comp_price_gap: 'value',
  dev_far_handover_plan: 'value',
};

export type FactSubject = 'property' | 'surroundings';
export type FactRelation =
  | 'occupies'
  | 'near'
  | 'eviction'
  | 'vacancy'
  | 'rent'
  | 'spec'
  | 'price_gap'
  | 'cost_saving'
  | 'plan'
  | 'permit'
  | 'compliance';
export type FactModality = 'observed' | 'contract' | 'plan' | 'estimate' | 'unknown';
export type FactStatus =
  | 'done'
  | 'partial'
  | 'in_progress'
  | 'not_agreed'
  | 'lawsuit'
  | 'unknown';
export type DisclosureTier =
  | 'none'
  | 'tier1_false_negative'
  | 'tier2_positive_reframe'
  | 'tier3_hard_disclosure';

export const DEAL_NOTE_CODES = [
  'eviction_lawsuit',
  'eviction_unagreed',
  'illegal_building',
  'permit_pending',
  'rent_free',
  'jeonse_mixed',
] as const;
export type DealNoteCode = (typeof DEAL_NOTE_CODES)[number];

export interface DealCardDealNote {
  code: DealNoteCode;
  /** '참고: ' 포함 28자 이내, 내용 + 상태 필수 */
  text: string;
  claimIds: string[];
}

export interface DealCardEditorNotice {
  code: string;
  text: string;
}

export interface VerifiedFactFrame {
  id: string;
  source: 'memo' | 'register' | 'land' | 'poi' | 'calc';
  subject: FactSubject;
  relation: FactRelation;
  alphaCode?: DealCardAlphaCode;
  scope: 'whole' | { floors?: string[]; parcels?: number; note?: string };
  actor?: 'seller' | 'buyer' | 'tenant';
  modality: FactModality;
  status: FactStatus;
  assumptionBasis?: string | null;
  mustCarry: boolean;
  disclosureTier: DisclosureTier;
  publicValue: string;
}

export interface EconomicEstimateVerification {
  hasCompGapClaim: boolean;
  compGapVerified: boolean;
  compGapPct?: number;
  hasRentSavingClaim: boolean;
  rentSavingEokBand?: string;
  rentSavingAnnualEok?: number;
  hasBepClaim: boolean;
  bepYears?: number;
  bepVerified: boolean;
}

export interface ReidentificationRiskAssessment {
  riskLevel: 'low' | 'medium' | 'high';
  exposedQuasiIdentifiers: string[];
  recommendedGeneralizations: Array<'strip_floors' | 'strip_decade' | 'generalize_to_gu'>;
}

export interface DealCardFactBook {
  factVersion: string;
  posture: DealCardPosture;
  subPosture: DealCardSubPosture;
  frames: VerifiedFactFrame[];
  publicClaims: VerifiedFactFrame[];
  requiredClaimIds: string[];
  landmarks: string[];
  confirmedTenantCategories: string[];
  primaryAnchorCategory?: string;
  economicEstimates: EconomicEstimateVerification;
  dealNote: DealCardDealNote | null;
  editorNotices: DealCardEditorNotice[];
  reidentificationRisk: ReidentificationRiskAssessment;
}

// ── 1. 지명/랜드마크 vs 실제 입점 업종 분리는 ./tenant-landmark-guard 에서 재내보내기 ──

// ── 2. 헌법 §2 수익률 하한 정밀 가드 (3.499% 반올림 우회 차단) ──────────────────────

export function isYieldEligibleForDealCard(yieldPct: number | undefined | null): boolean {
  return (
    typeof yieldPct === 'number' &&
    Number.isFinite(yieldPct) &&
    yieldPct >= 3.5 &&
    yieldPct <= 20
  );
}

// ── 3. 고위험 경제 추정치 검증 (CASE-02 저평가 갭 · CASE-03 절감액/손익분기) ─────────

export function verifyEconomicEstimatesInMemo(params: {
  memoText: string;
  askingPriceKrw?: number;
  verifiedComparableCount?: number;
}): EconomicEstimateVerification {
  const text = String(params.memoText ?? '');

  // A. 인근 실거래 대비 저평가 갭
  const compGapM = text.match(
    /(?:인근|주변|시세|실거래(?:가)?)[^\n,.]{0,20}(?:대비|보다)\s*(?:약\s*)?(\d{1,2}(?:\.\d+)?)\s*%\s*(?:저평가|저렴|하회|낮|할인)|(\d{1,2}(?:\.\d+)?)\s*%\s*(?:저평가|할인)/,
  );
  const hasCompGapClaim = Boolean(compGapM);
  const compGapPct = compGapM ? parseFloat(compGapM[1] || compGapM[2] || '') : undefined;
  const memoHasCompEvidence =
    /(?:비교\s*거래|표본|실거래)\s*(?:[5-9]|[1-9]\d+)\s*건/.test(text) &&
    /(?:대지|토지)\s*평당/.test(text) &&
    /(?:최근\s*\d+(?:개월|년)|20\d{2}년|기준)/.test(text);
  const compGapVerified =
    hasCompGapClaim &&
    ((typeof params.verifiedComparableCount === 'number' && params.verifiedComparableCount >= 5) ||
      memoHasCompEvidence);

  // B. 사옥 자가전환 연간 임차료 절감액
  const savingM = text.match(
    /(?:연(?:간)?\s*임차료|임차료\s*절감|연\s*절감)[^\d\n]{0,12}(?:약\s*)?(\d+(?:\.\d+)?)\s*억/,
  );
  const hasRentSavingClaim = Boolean(savingM);
  const rentSavingAnnualEok = savingM ? parseFloat(savingM[1]) : undefined;
  const rentSavingEokBand =
    typeof rentSavingAnnualEok === 'number' && Number.isFinite(rentSavingAnnualEok) && rentSavingAnnualEok >= 1
      ? `${Math.floor(rentSavingAnnualEok)}억원대`
      : undefined;

  // C. 자가전환 손익분기 (BEP) — 산식 일관성 검증 (예: 200억 ÷ 7.5억 ≈ 26.7년 vs 4.2년 모순 탐지)
  const bepM = text.match(
    /(?:손익분기(?:점)?|BEP|회수\s*기간)[^\d\n]{0,10}(?:약\s*)?(\d+(?:\.\d+)?)\s*년/i,
  );
  const hasBepClaim = Boolean(bepM);
  const bepYears = bepM ? parseFloat(bepM[1]) : undefined;
  const hasExplicitBepFormula =
    /(?:대출|금리|잔존\s*가치|매각\s*차익|보유\s*비용|기회\s*비용|자기자본|실투자금)/.test(text);

  let bepVerified = false;
  if (hasBepClaim && typeof bepYears === 'number' && Number.isFinite(bepYears) && bepYears > 0) {
    const askingEok =
      typeof params.askingPriceKrw === 'number' && params.askingPriceKrw > 0
        ? params.askingPriceKrw / 100_000_000
        : undefined;
    if (
      typeof askingEok === 'number' &&
      typeof rentSavingAnnualEok === 'number' &&
      rentSavingAnnualEok > 0
    ) {
      const simplePayback = askingEok / rentSavingAnnualEok;
      // 단순 매매가/절감액 대비 2.5배 이상 괴리되면서 산식 근거가 없으면 미검증 추정치로 격리
      bepVerified = simplePayback <= bepYears * 2.5 || hasExplicitBepFormula;
    } else {
      bepVerified = hasExplicitBepFormula;
    }
  }

  return {
    hasCompGapClaim,
    compGapVerified,
    ...(Number.isFinite(compGapPct) ? { compGapPct } : {}),
    hasRentSavingClaim,
    ...(rentSavingEokBand ? { rentSavingEokBand } : {}),
    ...(Number.isFinite(rentSavingAnnualEok) ? { rentSavingAnnualEok } : {}),
    hasBepClaim,
    ...(Number.isFinite(bepYears) ? { bepYears } : {}),
    bepVerified,
  };
}

// ── 4. 7대 서브 포스처 결정론 라우터 ───────────────────────────────────────────────

export function resolveDealCardSubPosture(params: {
  posture: DealCardPosture;
  memoText?: string;
  use?: string;
  yieldPct?: number;
  askingPriceKrw?: number;
  economicEstimates?: EconomicEstimateVerification;
}): DealCardSubPosture {
  const text = `${params.use ?? ''} ${params.memoText ?? ''}`;
  const hasPartialVacancy =
    /(?:지하\s*\d?\s*층|B\d|\d+\s*층|일부\s*층?)[^\n,.]{0,16}공실|공실[^\n,.]{0,12}(?:1|2|3|일부|지하)/.test(
      text,
    );
  const hasOngoingRental = /(?:임대\s*중|임대중|만실|월세|보증금|입점)/.test(text);
  const hasRemodelCue =
    /(?:리모델링|대수선|외관\s*개선|골조\s*유지|밸류업|밸류애드)/.test(text) &&
    !/신축\s*(?:부지|개발|후|적지|검토|계획)|개발\s*부지|다필지\s*신축|철거\s*(?:후\s*)?신축|나대지/.test(text);
  const isCompletionYearOnly = isCompletionYearNewBuildOnlyMemo(text);

  if (params.posture === 'value_add') {
    if (hasRemodelCue && !isCompletionYearOnly) return 'dev_remodel';
    return 'dev_newbuild';
  }

  if (params.posture === 'owner_occupied') {
    const hasLowerRentalOrHybrid =
      hasOngoingRental &&
      /(?:일부\s*(?:층|호실)|저층|상층|잔여\s*층|임대\s*승계|임대\s*병행|겸용|공실[^\n,.]{0,16}임대)/.test(
        text,
      );
    const hasImmediateMoveIn =
      /(?:전\s*층\s*공실|전\s*층\s*명도|즉시\s*입주|공실[^\n,.]{0,12}입주|잔금\s*(?:시|후)\s*(?:전\s*층\s*)?(?:명도|인도|입주))/.test(
        text,
      );
    if (hasLowerRentalOrHybrid) return 'owner_hybrid';
    if (hasImmediateMoveIn) return 'owner_immediate';
    return hasOngoingRental ? 'owner_hybrid' : 'owner_immediate';
  }

  // income posture 분기: 저평가 시세차익 / 공실 업사이드 / 핵심 수익
  const est = params.economicEstimates;
  const isLowYield =
    typeof params.yieldPct === 'number' && params.yieldPct > 0 && params.yieldPct < 3.5;
  const hasNoYieldHighTicketAsset =
    (params.yieldPct === undefined || params.yieldPct === null) &&
    typeof params.askingPriceKrw === 'number' &&
    params.askingPriceKrw >= 25_000_000_000 &&
    /(?:대지\s*\d{2,3}|저평가|시세|공시지가|매매|사거리|도산대로|테헤란로)/.test(text) &&
    !/(?:월세|임대료\s*합계|만실)/.test(text);
  const isTrophyOrGap =
    Boolean(est?.hasCompGapClaim) ||
    hasNoYieldHighTicketAsset ||
    (isLowYield &&
      ((typeof params.askingPriceKrw === 'number' && params.askingPriceKrw >= 25_000_000_000) ||
        /대지\s*\d{3}|공시지가|저평가|시세\s*차익|토지\s*가치/.test(text)));

  if (isTrophyOrGap && !hasPartialVacancy) {
    return 'trading_undervalued';
  }
  if (hasPartialVacancy && hasOngoingRental) {
    return 'income_leaseup';
  }
  return 'income_core';
}

// ── 5. Tier-3 중대 거래조건 dealNote & editorNotices 결정론 산출 ────────────────────

export function resolveTier3DealNoteAndNotices(params: {
  posture: DealCardPosture;
  memoText: string;
  hasDisplayedMonthlyRent?: boolean;
  economicEstimates?: EconomicEstimateVerification;
  yieldPct?: number;
  askingPriceKrw?: number;
}): {
  dealNote: DealCardDealNote | null;
  editorNotices: DealCardEditorNotice[];
  requiredClaimIds: string[];
} {
  const text = String(params.memoText ?? '');
  const notes: DealCardDealNote[] = [];
  const editorNotices: DealCardEditorNotice[] = [];

  // 1) 명도 소송 진행 중 (가장 높은 우선순위)
  if (/명도[^\n,.]{0,20}소송|소송\s*진행\s*중|명도\s*소송/.test(text)) {
    notes.push({
      code: 'eviction_lawsuit',
      text: '참고: 일부 층 명도 소송 진행 중',
      claimIds: ['claim_eviction_lawsuit'],
    });
  }

  // 2) 명시적 전층 명도 미합의 (매도인 책임 명도 진행 중인 경우나 단독 부분 소송만 있는 경우는 절대 오탐 금지!)
  const isSellerHandover = hasSellerResponsibleHandoverInMemo(text);
  const isExplicitUnagreedEviction = hasExplicitUnagreedEvictionInMemo(text);
  if (
    isExplicitUnagreedEviction &&
    !isSellerHandover &&
    (params.posture === 'owner_occupied' || params.posture === 'value_add')
  ) {
    const hasWholeScope = /전\s*층|전체/.test(text);
    const isUnagreedState = /미합의|합의(?:가|는|도)?\s*(?:아직\s*)?(?:안|전|미완료)/.test(text);
    const scopePrefix = hasWholeScope ? '전층 ' : '';
    const stateLabel = isUnagreedState ? '합의 전' : '협의 전';
    const tailLabel = params.posture === 'value_add' ? '착공 일정 확인' : '입주 일정 확인';
    notes.push({
      code: 'eviction_unagreed',
      text: `참고: ${scopePrefix}명도 ${stateLabel}, ${tailLabel}`,
      claimIds: ['claim_eviction_unagreed'],
    });
  }

  // 3) 위반건축물 등재 (부정형 "위반건축물 없음" 오탐 엄격 차단!)
  if (
    /위반\s*건축물/.test(text) &&
    !/위반\s*건축물\s*(?:없|무|미해당|해소|원상복구\s*완료)/.test(text)
  ) {
    notes.push({
      code: 'illegal_building',
      text: '참고: 대장상 위반건축물 등재 확인',
      claimIds: ['claim_illegal_building'],
    });
  }

  // 4) 건축허가 미취득 / 신축 인허가 미확정 부지 (Claude T1-01 R10: 조사 '가/는/도' 결합형 '인허가가 미확정' 포함)
  if (
    params.posture === 'value_add' &&
    /건축\s*허가(?:가|는|도)?\s*(?:아직\s*)?(?:미취득|미승인|안\s*받|취득\s*전|접수\s*전)|건축\s*심의(?:가|는|도)?\s*접수\s*전|신축\s*인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정|미확인|확인\s*필요)|인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정)/.test(
      text,
    )
  ) {
    notes.push({
      code: 'permit_pending',
      text: '참고: 신축 건축허가 취득 전 단계',
      claimIds: ['claim_permit_pending'],
    });
  }

  // 5) 렌트프리 적용 중 (카드에 월세가 표시될 때 의미 왜곡 방지)
  if (params.hasDisplayedMonthlyRent && /렌트\s*프리|무상\s*임대/.test(text)) {
    notes.push({
      code: 'rent_free',
      text: '참고: 일부 층 렌트프리 적용 중',
      claimIds: ['claim_rent_free'],
    });
  }

  // 6) 전세 임차 혼재 (카드에 월세가 표시될 때 보증금 반환 의무 고지)
  if (params.hasDisplayedMonthlyRent && /전세(?:\s*보증금|\s*임차|\s*계약|\s*승계|\s*\d)/.test(text)) {
    notes.push({
      code: 'jeonse_mixed',
      text: '참고: 일부 층 전세 임차 포함',
      claimIds: ['claim_jeonse_mixed'],
    });
  }

  // 편집기 전용 안내 (매수자 비노출)
  const est = params.economicEstimates;
  if (est?.hasCompGapClaim && !est.compGapVerified) {
    editorNotices.push({
      code: 'comp_gap_unverified',
      text: '인근 실거래 비교군(5건 이상·동일 기준·기간) 근거가 확인되면 저평가 문구를 상단 장점에 반영할 수 있어요.',
    });
  }
  if (est?.hasBepClaim && !est.bepVerified) {
    editorNotices.push({
      code: 'bep_formula_unverified',
      text: '손익분기 연수 산식 근거(금리·잔존가치 등)가 메모에 없어 기본 추천에서는 예비 후보로 보관했어요.',
    });
  }
  if (
    typeof params.yieldPct === 'number' &&
    params.yieldPct > 0 &&
    params.yieldPct < 3.5 &&
    params.hasDisplayedMonthlyRent
  ) {
    editorNotices.push({
      code: 'low_yield_reverse_calc',
      text: '실투자 수익률이 3.5% 미만이라 수익률 숫자는 숨겼어요. 월세와 가격대로 단순 역산될 수 있으니 참고해 주세요.',
    });
  }

  // 우선순위 최상위 1건만 카드 dealNote로 노출, 추가 Tier-3 조건은 editorNotices에 기록
  const dealNote = notes[0] ?? null;
  for (const extra of notes.slice(1)) {
    editorNotices.push({
      code: `extra_tier3_${extra.code}`,
      text: `추가 거래 참고 조건이 감지되었어요: ${extra.text.replace(/^참고:\s*/, '')} (상세 IM에 반드시 반영해 주세요)`,
    });
  }

  const requiredClaimIds = dealNote ? [...dealNote.claimIds] : [];
  return { dealNote, editorNotices, requiredClaimIds };
}

// ── 6. 4대 정직 표지어(범위·상태·조건·주체) 검증기 ──────────────────────────────────

export function validateFourTruthMarkers(
  line: string,
  factBook: Pick<DealCardFactBook, 'frames' | 'posture'>,
  memoText = '',
): { ok: boolean; violations: string[] } {
  const s = String(line ?? '').trim();
  if (!s) return { ok: true, violations: [] };
  const violations: string[] = [];

  const hasPartialVacancy = factBook.frames.some(
    (f) => f.relation === 'vacancy' && f.scope !== 'whole',
  );
  const hasPartialSellerHandover = factBook.frames.some(
    (f) =>
      f.relation === 'eviction' &&
      f.actor === 'seller' &&
      (f.status === 'partial' || f.status === 'in_progress'),
  );
  const hasShortExpiryOnly =
    /만기\s*(?:도래|임박|예정|\d+개월)/.test(memoText) && !/명도\s*(?:완료|합의|조건)/.test(memoText);

  // 1) 범위(Scope) 위반: 부분 공실이 있는데 '전층 만실' / '올 만실' 표기
  if (hasPartialVacancy && /(?:전\s*층|올)\s*만실/.test(s)) {
    violations.push('SCOPE_VIOLATION: 부분 공실 매물에 전층 만실 표기 금지');
  }

  // 2) 상태(Status) 위반: 매도인 명도 진행 중(일부 완료·협의 중)을 완료 또는 미합의로 반전
  if (hasPartialSellerHandover) {
    if (/(?:전\s*층\s*)?명도\s*완료|즉시\s*착공/.test(s)) {
      violations.push('STATUS_OVERCLAIM: 명도 진행 중 매물에 명도 완료·즉시 착공 표기 금지');
    }
    if (/전\s*층\s*명도\s*미합의/.test(s)) {
      violations.push('STATUS_FALSE_NEGATIVE: 매도인 명도 조건 매물에 전층 명도 미합의 오탐 금지');
    }
  }

  // 3) 조건(Condition) 및 상가임대차보호법 10년 갱신권 위반
  if (hasShortExpiryOnly && /만기\s*즉시\s*명도|만기\s*후\s*바로\s*명도/.test(s)) {
    violations.push('LEGAL_RENEWAL_VIOLATION: 상가임대차 10년 갱신요구권으로 단기 만기=즉시 명도 단정 금지');
  }
  if (/(?:수익\s*보장|고수익\s*확정|확정\s*고수익)/.test(s)) {
    violations.push('MODALITY_OVERCLAIM: 미래 수익 보장/확정 과장 금지');
  }
  const hasPermitUnconfirmed =
    /건축\s*허가(?:가|는|도)?\s*(?:아직\s*)?(?:미취득|미승인|안\s*받|취득\s*전|접수\s*전)|건축\s*심의(?:가|는|도)?\s*접수\s*전|인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정|미확인)/.test(
      memoText,
    );
  if (hasPermitUnconfirmed && /신축\s*용이|즉시\s*신축|신축\s*확정/.test(s)) {
    violations.push('PERMIT_OVERCLAIM: 건축허가·인허가 미확정 매물에 신축 용이/확정 표기 금지');
  }

  // 4) 주체(Actor) 위반: 명도 주체 모호화 및 근거 없는 매도인 명도 조건 창작 차단 (Claude T1-02 R9)
  if (hasPartialSellerHandover && /명도\s*원만/.test(s)) {
    violations.push('ACTOR_AMBIGUITY: 매도인 명도 조건을 모호한 명도 원만으로 치환 금지');
  }
  if (
    memoText &&
    !hasSellerResponsibleHandoverInMemo(memoText) &&
    /매도[인자]\s*(?:책임\s*)?명도/.test(s)
  ) {
    violations.push('UNGROUNDED_SELLER_HANDOVER: 원문에 매도인 명도 근거 없이 매도인 명도 조건 표기 금지');
  }
  if (memoText && /더블\s*역세권|트리플\s*역세권/.test(s)) {
    const distinctStations = new Set(
      Array.from(memoText.matchAll(/([가-힣0-9]{2,8}역)(?![세권])/g))
        .map((m) => m[1])
        .filter((st) => !/^(?:지역|권역|구역|역)$/.test(st)),
    );
    const hasExplicitMultiTransit =
      /더블\s*역세권|트리플\s*역세권|환승역|2개\s*역|3개\s*역|\d+\s*[·,/]\s*\d+\s*호선|신분당선[^\n,.]{0,12}\d+호선|\d+호선[^\n,.]{0,12}신분당선/.test(
        memoText,
      );
    if (distinctStations.size < 2 && !hasExplicitMultiTransit) {
      violations.push('UNGROUNDED_DOUBLE_STATION: 2개 역/노선 근거 없이 더블·트리플역세권 단정 금지');
    }
  }
  if (/^대지\s*단독\s*사옥\s*규모$/.test(s)) {
    violations.push('AWKWARD_TEMPLATE: 비문 템플릿("대지 단독 사옥 규모") 금지');
  }

  return { ok: violations.length === 0, violations };
}

// ── 7. 조합 재식별 위험 평가 (Claude DIAG-07 + ChatGPT k-익명성 유사 보완) ──────────

export function checkCombinatorialReidentificationRisk(params: {
  region: string;
  priceBand?: string;
  headline?: string;
  points?: readonly string[];
}): ReidentificationRiskAssessment {
  const joined = `${params.headline ?? ''} ${(params.points ?? []).join(' ')}`;
  const exposed: string[] = [];

  const isDongLevel = /[가-힣0-9]{1,8}(?:동(?:\d+가)?|\d+가)(?:\s|$)/.test(params.region);
  if (isDongLevel) exposed.push('dong_region');
  if (/(?:지하\s*\d+\s*층[^\n]{0,6})?지상\s*\d+\s*층/.test(joined)) exposed.push('exact_floors');
  if (/도보\s*\d+\s*분/.test(joined)) exposed.push('exact_walk_min');
  if (/코너|각지/.test(joined)) exposed.push('corner');
  if (/(?:19|20)\d0년대\s*(?:준공|사용\s*승인|신축)/.test(joined)) exposed.push('build_decade');

  const priceM = String(params.priceBand ?? '').match(/(\d[\d,]*)\s*억/);
  const priceEok = priceM ? parseInt(priceM[1].replace(/,/g, ''), 10) : 0;
  if (priceEok >= 250) exposed.push('large_ticket_250eok_plus');

  const recommended: Array<'strip_floors' | 'strip_decade' | 'generalize_to_gu'> = [];
  let riskLevel: 'low' | 'medium' | 'high' = 'low';

  // 동 단위 + 4개 이상 준식별자 결합 시 조합 재식별 고위험 (예: CASE-05 동 + 지상 10층 + 도보 1분 + 코너 + 2010년대)
  if (isDongLevel && exposed.length >= 5) {
    riskLevel = 'high';
    if (exposed.includes('exact_floors')) recommended.push('strip_floors');
    if (exposed.includes('build_decade')) recommended.push('strip_decade');
    if (priceEok >= 250) recommended.push('generalize_to_gu');
  } else if (isDongLevel && exposed.length === 4 && exposed.includes('exact_floors')) {
    riskLevel = 'medium';
    recommended.push('strip_floors');
  }

  return {
    riskLevel,
    exposedQuasiIdentifiers: exposed,
    recommendedGeneralizations: recommended,
  };
}

// ── 8. 통합 FactBook 빌더 (단일 진입점) ──────────────────────────────────────────

export function buildDealCardFactBook(params: {
  posture: DealCardPosture;
  region?: string;
  use?: string;
  priceBand?: string;
  askingPriceKrw?: number;
  memoText?: string;
  yieldPct?: number;
  verifiedComparableCount?: number;
  verifiedPublicFacts?: {
    approvalYear?: number;
    parkingCount?: number;
    parkingType?: '자주식' | '기계식';
    hasElevator?: boolean;
    subwayWalkMinutes?: number;
    stationCountNearby?: number;
    roadContact?: string;
    zoning?: string;
    officialLandCoveragePct?: number;
  };
}): DealCardFactBook {
  const memoText = String(params.memoText ?? '');
  const frames: VerifiedFactFrame[] = [];

  // 1) 지명 vs 실제 입점 업종 분리
  const tenantAudit = extractConfirmedOnSiteTenantCategories(memoText);
  tenantAudit.landmarks.forEach((lm, idx) => {
    frames.push({
      id: `lm_${idx + 1}`,
      source: 'memo',
      subject: 'surroundings',
      relation: 'near',
      scope: 'whole',
      modality: 'observed',
      status: 'done',
      mustCarry: false,
      disclosureTier: 'none',
      publicValue: lm,
    });
  });

  tenantAudit.categories.forEach((cat, idx) => {
    frames.push({
      id: `tenant_${idx + 1}`,
      source: 'memo',
      subject: 'property',
      relation: 'occupies',
      alphaCode:
        cat === '병의원·의료 업종' || cat === '약국·근생'
          ? 'medical_essential_mix'
          : 'anchor_ground_floor',
      scope: { note: idx === 0 && tenantAudit.primaryAnchorCategory === cat ? 'anchor' : 'on_site' },
      modality: 'observed',
      status: 'done',
      mustCarry: false,
      disclosureTier: 'none',
      publicValue: `${cat} 입점`,
    });
  });

  // 2) 임대료 / 보증금 합산 (CC-04 정책 2 준수)
  const rentSum = sumMemoMonthlyRentManwon(memoText);
  const depSum = sumMemoDepositAndJeonseManwon(memoText);
  if (rentSum.totalMonthlyRentManwon > 0) {
    frames.push({
      id: 'rent_total',
      source: 'memo',
      subject: 'property',
      relation: 'rent',
      alphaCode: 'verified_yield_rent',
      scope: 'whole',
      modality: 'contract',
      status: 'done',
      mustCarry: false,
      disclosureTier: 'none',
      publicValue: `월 임대료 ${formatBandedMonthlyRent(rentSum.totalMonthlyRentManwon)}`,
    });
  }
  if (depSum >= 10_000) {
    frames.push({
      id: 'deposit_total',
      source: 'memo',
      subject: 'property',
      relation: 'rent',
      alphaCode: 'deposit_equity_relief',
      scope: 'whole',
      modality: 'contract',
      status: 'done',
      mustCarry: false,
      disclosureTier: 'none',
      publicValue: `보증금 합계 ${Math.floor(depSum / 10_000)}억원대`,
    });
  }

  // 3) 부분 공실 / 명도 상태 프레임
  const partialVacancyM = memoText.match(
    /(지하\s*\d?\s*층|B\d|\d+(?:[·,]\d+)*\s*층|일부\s*층?)\s*(?:은|는|이|가)?\s*공실/i,
  );
  if (partialVacancyM) {
    frames.push({
      id: 'partial_vacancy',
      source: 'memo',
      subject: 'property',
      relation: 'vacancy',
      alphaCode:
        params.posture === 'owner_occupied' ? 'immediate_entry_scope' : 'vacancy_leaseup_gain',
      scope: { floors: [partialVacancyM[1].trim()] },
      modality: 'observed',
      status: 'partial',
      mustCarry: false,
      disclosureTier: 'tier2_positive_reframe',
      publicValue:
        params.posture === 'owner_occupied'
          ? `${partialVacancyM[1].trim()} 공실, 즉시 입주 가능`
          : `${partialVacancyM[1].trim()} 공실, 추가 임대 여력`,
    });
  }

  if (hasSellerResponsibleHandoverInMemo(memoText)) {
    const isPartialDone = /일부\s*(?:완료|합의)|완료\s*상태/.test(memoText);
    frames.push({
      id: 'seller_handover',
      source: 'memo',
      subject: 'property',
      relation: 'eviction',
      alphaCode: 'dev_far_handover_plan',
      scope: 'whole',
      actor: 'seller',
      modality: 'contract',
      status: isPartialDone ? 'partial' : 'in_progress',
      mustCarry: false,
      disclosureTier: 'tier1_false_negative',
      publicValue: isPartialDone ? '매도인 명도 조건(일부 완료)' : '매도인 책임 명도 조건',
    });
  }

  // 4) 고위험 경제 추정치 검증
  const economicEstimates = verifyEconomicEstimatesInMemo({
    memoText,
    askingPriceKrw: params.askingPriceKrw,
    verifiedComparableCount: params.verifiedComparableCount,
  });

  if (economicEstimates.hasCompGapClaim) {
    frames.push({
      id: 'comp_gap',
      source: economicEstimates.compGapVerified ? 'calc' : 'memo',
      subject: 'property',
      relation: 'price_gap',
      alphaCode: 'comp_price_gap',
      scope: 'whole',
      modality: economicEstimates.compGapVerified ? 'observed' : 'estimate',
      status: 'done',
      assumptionBasis: economicEstimates.compGapVerified ? 'verified_comparable_set' : null,
      mustCarry: false,
      disclosureTier: 'none',
      publicValue:
        economicEstimates.compGapPct !== undefined
          ? `인근 실거래 대비 ${Math.round(economicEstimates.compGapPct)}% 하회`
          : '인근 실거래 대비 가격 경쟁력',
    });
  }

  if (economicEstimates.hasRentSavingClaim && economicEstimates.rentSavingEokBand) {
    frames.push({
      id: 'rent_saving',
      source: 'memo',
      subject: 'property',
      relation: 'cost_saving',
      alphaCode: 'occupancy_cost_saving',
      scope: 'whole',
      modality: 'estimate',
      status: 'done',
      assumptionBasis: 'memo_rent_saving_figure',
      mustCarry: false,
      disclosureTier: 'none',
      publicValue: `자가 전환 시 임차료 연 ${economicEstimates.rentSavingEokBand} 절감 추정`,
    });
  }

  if (economicEstimates.hasBepClaim && economicEstimates.bepYears) {
    frames.push({
      id: 'bep_years',
      source: 'memo',
      subject: 'property',
      relation: 'cost_saving',
      alphaCode: 'occupancy_cost_saving',
      scope: 'whole',
      modality: 'estimate',
      status: 'done',
      assumptionBasis: economicEstimates.bepVerified ? 'verified_bep_formula' : null,
      mustCarry: false,
      disclosureTier: 'none',
      publicValue: `자가 전환 손익분기 ${Math.floor(economicEstimates.bepYears)}년대 추정`,
    });
  }

  // 5) 공적장부 검증 승격 신호
  const pub = params.verifiedPublicFacts;
  if (pub) {
    if (typeof pub.officialLandCoveragePct === 'number' && pub.officialLandCoveragePct >= 60) {
      const decade = Math.floor(pub.officialLandCoveragePct / 10) * 10;
      frames.push({
        id: 'pub_oalp',
        source: 'land',
        subject: 'property',
        relation: 'spec',
        alphaCode: 'comp_price_gap',
        scope: 'whole',
        modality: 'observed',
        status: 'done',
        mustCarry: false,
        disclosureTier: 'none',
        publicValue: `공시지가 비중 ${decade}%대, 토지가치 중심`,
      });
    }
    if (typeof pub.parkingCount === 'number' && pub.parkingCount >= 5) {
      const step =
        pub.parkingCount >= 20
          ? Math.floor(pub.parkingCount / 10) * 10
          : pub.parkingCount >= 10
            ? 10
            : 5;
      const pPrefix = pub.parkingType ? `${pub.parkingType} ` : '';
      frames.push({
        id: 'pub_parking',
        source: 'register',
        subject: 'property',
        relation: 'spec',
        alphaCode: 'parking_elevator_spec',
        scope: 'whole',
        modality: 'observed',
        status: 'done',
        mustCarry: false,
        disclosureTier: 'none',
        publicValue: pub.hasElevator
          ? `${pPrefix}주차 ${step}대 이상·승강기 완비`
          : `${pPrefix}주차 ${step}대 이상 확보`,
      });
    }
    if (pub.roadContact && /코너|각지/.test(pub.roadContact)) {
      frames.push({
        id: 'pub_corner',
        source: 'land',
        subject: 'property',
        relation: 'spec',
        alphaCode: 'corner_road_frontage',
        scope: 'whole',
        modality: 'observed',
        status: 'done',
        mustCarry: false,
        disclosureTier: 'none',
        publicValue: `${pub.roadContact} 접면, 전면 노출 우수`,
      });
    }
  }

  // 6) 서브포스처 & Tier-3 dealNote / editorNotices 결정
  const subPosture = resolveDealCardSubPosture({
    posture: params.posture,
    memoText,
    use: params.use,
    yieldPct: params.yieldPct,
    askingPriceKrw: params.askingPriceKrw,
    economicEstimates,
  });

  const hasDisplayedMonthlyRent =
    rentSum.totalMonthlyRentManwon > 0 && params.posture !== 'value_add';

  const { dealNote, editorNotices, requiredClaimIds } = resolveTier3DealNoteAndNotices({
    posture: params.posture,
    memoText,
    hasDisplayedMonthlyRent,
    economicEstimates,
    yieldPct: params.yieldPct,
    askingPriceKrw: params.askingPriceKrw,
  });

  // 공개 허용 주장만 필터링: subject==='property' AND (estimate가 아니거나 assumptionBasis가 검증됨)
  const publicClaims = frames.filter(
    (f) =>
      f.subject === 'property' &&
      (f.modality !== 'estimate' || Boolean(f.assumptionBasis)),
  );

  const reidentificationRisk = checkCombinatorialReidentificationRisk({
    region: params.region ?? '',
    priceBand: params.priceBand,
  });

  return {
    factVersion: 'v2.0',
    posture: params.posture,
    subPosture,
    frames,
    publicClaims,
    requiredClaimIds,
    landmarks: tenantAudit.landmarks,
    confirmedTenantCategories: tenantAudit.categories,
    primaryAnchorCategory: tenantAudit.primaryAnchorCategory,
    economicEstimates,
    dealNote,
    editorNotices,
    reidentificationRisk,
  };
}
