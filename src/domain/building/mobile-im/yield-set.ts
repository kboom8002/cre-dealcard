/**
 * @file yield-set.ts
 * @description D10 — 수익률 표기 정합성: 단일 YieldSet.
 *
 * 요약 슬라이드(A02)와 수익률 슬라이드(A23)가 **같은 객체**에서 값·이름·가정을 읽는다.
 * 같은 지표는 같은 값, 같은 이름. 지표는 4종이며 분모/분자가 서로 다르다:
 *
 *  ① grossYieldOnPrice       = 연 임대료 ÷ 매매가                (운영비 차감 전)
 *  ② grossYieldNetOfDeposit  = 연 임대료 ÷ (매매가 − 보증금)     (운영비 차감 전, 보증금 승계 가정)
 *  ③ noiCapRate              = NOI ÷ 매매가                     (운영비·공실충당 차감 후)
 *  ④ stabilized              = 아래 셋 중 하나 (종류를 값과 함께 반드시 표기). 우선순위 market_rent > target_rent > reserve_excluded
 *       - 'market_rent'      : (현재 연 임대료 + Σ공실·자가사용 행의 J[층 구분](원/전용평·월) × 전용면적(㎡)/3.305785 × 12) ÷ (매매가 − 보증금)
 *                              → 렌트롤 J5~J7(시장 임대료)이 있고 모든 공실·자가사용 행의 전용면적·해당 층 단가를 알 때만.
 *                              임대면적으로 대체하지 않는다. 단위(원/전용평)는 환산하지 않는다 — 표기만 원→만원.
 *       - 'target_rent'      : (현재 연 임대료 + 실제 공실·자가사용 면적 × 목표임대료 × 12) ÷ (매매가 − 보증금)
 *                              → 중개인이 목표임대료(평당 만원/월)를 입력했고 해당 면적을 알 때만
 *                              (단위 만원/임대평 — market_rent 의 J 값(원/전용평)과 절대 섞지 않는다)
 *       - 'reserve_excluded' : 현재 연 임대료를 공실충당률로 역산(÷(1−충당률)) ÷ (매매가 − 보증금)
 *                              → 시세 임대 가정이 **아님**. '공실충당 N% 제외 기준 (참고)'로만 표기
 *  ⑤ grossYieldInclOtherIncome = (연 임대료 + 기타수입 월액×12) ÷ (매매가 − 보증금)  [렌트롤 V05]
 *       → IM 에는 별도 줄. 헤드라인(②)에 합산하지 않는다.
 *
 * 금융 문구 원칙: 근거 없는 시장 비교·평가 문구는 만들지 않는다 (시장 벤치마크 표 없음).
 */
import { sqmToPyeong } from '@/lib/utils/area-conversion';
import { extractApplicableNoteRentFreeMonths } from '@/lib/rent-roll/rent-free-guard';
import { resolveLeaseOccupancy, isNonLeasableLeaseRow } from './lease-vacancy';
import { PYEONG_TO_SQM_V15, type RentRollMarketRent } from './rentroll-meta';
import { parseLegacyPostAcquisitionPlanUnits, type AcquisitionPlanUnit } from './broker-extras';
import { splitFloorAndUnit } from './floor-unit-resolver';
import { summarizeRentRollContracts } from '@/lib/rent-roll/summarize-contracts';

export type OpexSource = 'user' | 'assumed';
export type StabilizedKind = 'broker_plan' | 'market_rent' | 'target_rent' | 'reserve_excluded';

export interface YieldAssumptions {
  /** 운영비 ÷ 연 임대료 (%) — 미상이면 null */
  opexPct: number | null;
  opexSource: OpexSource;
  /** 공실충당률 (%) — NOI·'공실충당 제외 기준'에 적용된 값 */
  vacancyReservePct: number | null;
  /** 렌트롤에서 확인된 실제 공실률 (%) — 미상이면 null */
  actualVacancyPct: number | null;
  /** 승계 보증금 (원) */
  depositKrw: number;
  /** 중개인 입력 목표임대료 (만원/평/월) — 없으면 null */
  targetRentPerPyeongManwon: number | null;
  /** 렌트롤 J8 기타수입 (원/월, VAT 별도) — 없으면 null/undefined */
  otherIncomeKrw?: number | null;
}

export interface BrokerPlanSummary {
  floors: string[];
  addedDepositKrw: number;
  addedMonthlyRentKrw: number;
  newAnnualRentKrw: number;
  newDepositKrw: number;
  newNetPurchaseKrw: number;
  units: AcquisitionPlanUnit[];
}

export interface StabilizedYield {
  kind: StabilizedKind;
  /** % */
  value: number;
  /** 행 라벨 — 종류에 따라 정확히 구분 */
  label: string;
  /** 근거 한 줄 (broker_plan·market_rent·target_rent일 때만; reserve_excluded는 null) */
  caption: string | null;
  /** target_rent: 목표임대료를 적용한 면적(평, 임대면적 기준) */
  appliedAreaPyeong?: number;
  /** market_rent: 시장 임대료를 적용한 전용면적(평) */
  appliedExclusivePyeong?: number;
  /** broker_plan·market_rent: 가정 임대수입 증가분 (원/년) */
  addedRentKrw?: number;
  /** broker_plan: 가정 보증금 증가분 (원) */
  addedDepositKrw?: number;
  /** broker_plan: 매입 후 실행 플랜 가정 요약 */
  planSummary?: BrokerPlanSummary;
  /** market_rent: 캡션에 인용한 시장 임대료 출처 (M5~M7) */
  marketRentSources?: string[];
}

export interface YieldSet {
  grossYieldOnPrice: number | null;
  grossYieldNetOfDeposit: number | null;
  /** V05 — (연 임대료 + 기타수입×12) ÷ (매매가−보증금). 기타수입이 없으면 null. 헤드라인에 합산하지 않는다. */
  grossYieldInclOtherIncome: number | null;
  noiCapRate: number | null;
  stabilized: StabilizedYield | null;
  annualRentKrw: number;
  noiBaseKrw: number | null;
  assumptions: YieldAssumptions;
}

/** 두 슬라이드가 공유하는 지표명 (같은 지표 = 같은 이름 · 헌법 §2 v1.1) */
export const YIELD_LABELS = {
  grossNetOfDeposit: '실투자 수익률',
  grossOnPrice: '총수익률',
  grossInclOtherIncome: '기타수입 포함 수익률 (참고)',
  noiCapRate: 'Cap Rate (NOI 기준)',
  stabilizedBrokerPlan: '기대수익률',
  stabilizedTargetRent: '기대수익률',
  stabilizedMarketRent: '기대수익률 (시장 임대료 가정)',
} as const;

export const stabilizedReserveLabel = (vacancyReservePct: number | null | undefined): string =>
  vacancyReservePct != null && Number.isFinite(vacancyReservePct) && vacancyReservePct > 0
    ? `공실충당 ${trimNum(vacancyReservePct)}% 제외 기준 (참고)`
    : '공실충당 제외 기준 (참고)';

function trimNum(n: number, digits = 1): string {
  return String(Number(n.toFixed(digits)));
}

const pos = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const r2 = (n: number): number => parseFloat(n.toFixed(2));

/* ─────────────────────────── 공실·자가사용 면적 ─────────────────────────── */

const VACANT_RE = /공실/;
const OWNER_USE_RE = /자가\s*사용/;

export interface VacantAreaSummary {
  /** 공실 면적 합 (평) */
  vacantPyeong: number;
  /** 자가사용 면적 합 (평) */
  ownerUsePyeong: number;
  /** 공실·자가사용 호실이 있는지 */
  hasVacantOrOwnerUse: boolean;
  /** true면 모든 공실·자가사용 호실의 면적을 알고 있음 (하나라도 모르면 false → 목표임대료 계산 금지) */
  areaKnown: boolean;
}

function leaseText(l: Record<string, any>): string {
  return [l.tenant_name, l.tenant, l.tenant_type, l.tenant_sector, l.lease_state]
    .map((v) => (v == null ? '' : String(v)))
    .join(' ');
}

/** 호실 1개의 면적(평). 대용값(area_sqm_is_proxy)은 임대면적이 아니므로 미상 처리. */
function leaseAreaPyeong(l: Record<string, any>): number | null {
  const sqm = !l.area_sqm_is_proxy ? pos(l.area_sqm) : null;
  if (sqm != null) return sqmToPyeong(sqm);
  return pos(l.area_pyeong);
}

/**
 * floor_leases에서 '실제로' 공실이거나 자가사용인 호실의 면적을 합산한다.
 * (면적을 모르는 공실이 하나라도 있으면 areaKnown=false)
 */
export function summarizeVacantOwnerUseArea(floorLeases: unknown): VacantAreaSummary {
  const leases = (Array.isArray(floorLeases) ? floorLeases : []).filter(
    (l): l is Record<string, any> => !!l && typeof l === 'object',
  );
  let vacantPyeong = 0;
  let ownerUsePyeong = 0;
  let count = 0;
  let areaKnown = true;
  for (const l of leases) {
    const text = leaseText(l);
    // 점유 상태 SSOT(lease-vacancy) 우선 — 월세 0 추정으로 오염된 is_vacant(자가사용·통합계약 후행)를 공실 면적으로 합산하지 않는다.
    // 기존 텍스트 판정(OWNER_USE_RE/VACANT_RE)은 SSOT 가 '임대중' 으로 본 행에 한해 보조로 유지한다.
    const occ = resolveLeaseOccupancy(l);
    const isOwnerUse = occ === '자가사용' || l.lease_state === '자가사용' || OWNER_USE_RE.test(text);
    const isVacant = !isOwnerUse && (occ === '공실' || l.lease_state === '공실' || VACANT_RE.test(text));
    if (!isOwnerUse && !isVacant) continue;
    count += 1;
    const py = leaseAreaPyeong(l);
    if (py == null) {
      areaKnown = false;
      continue;
    }
    if (isOwnerUse) ownerUsePyeong += py;
    else vacantPyeong += py;
  }
  return {
    vacantPyeong: Number(vacantPyeong.toFixed(2)),
    ownerUsePyeong: Number(ownerUsePyeong.toFixed(2)),
    hasVacantOrOwnerUse: count > 0,
    areaKnown,
  };
}

/* ─────────────────────────── YieldSet 빌더 ─────────────────────────── */

export interface BuildYieldSetParams {
  annualRentKrw: number;
  askingPriceKrw: number;
  depositKrw?: number;
  /** FinancialOutputs.annualNoi.base (원) */
  noiBaseKrw?: number | null;
  /** FinancialOutputs.capRate.base (%) — 있으면 그대로 사용 (요약 슬라이드 값과 동일) */
  noiCapRatePct?: number | null;
  opexPct?: number | null;
  opexSource?: OpexSource;
  vacancyReservePct?: number | null;
  actualVacancyPct?: number | null;
  floorLeases?: unknown;
  /** broker_extras.target_rent_per_pyeong_manwon (만원/임대평/월) — market_rent 의 J 값(원/전용평)과 단위가 다르다. 섞지 않는다. */
  targetRentPerPyeongManwon?: number | null;
  /** 렌트롤 J8 기타수입 (원/월, VAT 별도) — V05 별도 줄 전용. 헤드라인에 합산하지 않는다. */
  otherIncomeKrw?: number | null;
  /** 렌트롤 J5~J7 + M5~M7 (원/전용평·월, 환산 금지) — 있으면 market_rent 안정화 수익률 후보 */
  marketRent?: RentRollMarketRent | null;
  /** broker_extras.post_acquisition_units (또는 post_acquisition_plan 파싱 결과) — 최우선 안정화 수익률 후보 */
  postAcquisitionUnits?: AcquisitionPlanUnit[] | null;
  /** body.expected_rent_roll — 중개인 기대수익률 임대차 현황 전체 행 목록 (공실 해소·정상화 후) */
  expectedRentRoll?: unknown;
  /** G03: 임대 금액이 전부 확인되어 0.00% 포함 확정 수익률 산출이 가능한 경우 true */
  isYieldComputable?: boolean;
  /** broker_extras.summary_yield_basis ('auto' | 'current' | 'stabilized') */
  summaryYieldBasis?: 'auto' | 'current' | 'stabilized' | null;
}

/* ─────────────────────────── 시장 임대료(J5~J7) 안정화 ─────────────────────────── */

export type MarketRentClass = '1f' | 'upper' | 'basement';

const MARKET_CLASS_LABEL: Record<MarketRentClass, string> = { '1f': '1층', upper: '지상층', basement: '지하층' };

/** 층 구분: B*·지하·B101호 → basement, 1F·1층·101호~199호 → 1f, 그 외 → upper. 층 표기가 비면 null(분류 불가). */
export function classifyFloorForMarketRent(floor: unknown): MarketRentClass | null {
  const f = floor == null ? '' : String(floor).trim();
  if (!f) return null;
  const resolved = splitFloorAndUnit(f);
  if (resolved.isSubterranean || /^(B\d*|지하)/i.test(f)) return 'basement';
  if (resolved.order === 1 || /^(지상\s*)?1\s*(F|층)/i.test(f) || f === '1') return '1f';
  return 'upper';
}

export interface MarketRentSimulation {
  /** 가정 임대수입 증가분 (원/년) */
  addedRentKrw: number;
  /** 적용 전용면적 합 (평) */
  appliedExclusivePyeong: number;
  /** 적용 행 종류 ('공실' | '자가사용') */
  kinds: string[];
  /** 사용된 층 구분별 단가 (원/전용평·월) — 환산 없이 입력값 그대로 */
  usedRates: Partial<Record<MarketRentClass, number>>;
  /** 사용된 층 구분의 출처(M5~M7) — 없으면 빈 문자열 */
  usedSources: Partial<Record<MarketRentClass, string>>;
}

/**
 * Σ(공실·자가사용 행의 J[층 구분] × 전용면적(㎡)/3.305785) × 12.
 * 산출 불가(null) 조건 — 임대면적으로 대체하지 않고 호출자가 다음 안정화 종류로 폴스루한다:
 *  - 공실·자가사용 행이 없음
 *  - 공실·자가사용 행 중 전용면적이 없거나, 층 구분을 못하거나, 해당 구분의 J 값이 없는 행이 하나라도 있음
 */
export function computeMarketRentStabilization(
  floorLeases: unknown,
  marketRent: RentRollMarketRent | null | undefined,
): MarketRentSimulation | null {
  if (!marketRent) return null;
  const rate: Record<MarketRentClass, number | null> = {
    '1f': pos(marketRent.market_rent_1f),
    upper: pos(marketRent.market_rent_upper),
    basement: pos(marketRent.market_rent_basement),
  };
  const normalizeSource = (raw: unknown): string => {
    const s = String(raw ?? '').trim();
    if (/^\d{5}$/.test(s)) {
      const n = Number(s);
      if (n > 30000 && n < 80000) {
        return new Date(Math.round((n - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
      }
    }
    return s;
  };
  const src: Record<MarketRentClass, string> = {
    '1f': normalizeSource(marketRent.market_rent_1f_source),
    upper: normalizeSource(marketRent.market_rent_upper_source),
    basement: normalizeSource(marketRent.market_rent_basement_source),
  };
  const leases = (Array.isArray(floorLeases) ? floorLeases : []).filter(
    (l): l is Record<string, any> => !!l && typeof l === 'object',
  );
  let monthlyKrw = 0;
  let exclPyeong = 0;
  let count = 0;
  const kinds = new Set<string>();
  const usedRates: Partial<Record<MarketRentClass, number>> = {};
  const usedSources: Partial<Record<MarketRentClass, string>> = {};
  for (const l of leases) {
    if (isNonLeasableLeaseRow(l)) continue;
    const occ = resolveLeaseOccupancy(l);
    if (occ !== '공실' && occ !== '자가사용') continue;
    count += 1;
    const excl = pos(l.exclusive_area_sqm ?? l.exclusiveAreaSqm);
    const cls = classifyFloorForMarketRent(l.floor ?? l.unit ?? l.unit_label ?? l.unitLabel);
    if (excl == null || cls == null) return null;
    const j = rate[cls];
    if (j == null) return null;
    const py = excl / PYEONG_TO_SQM_V15;
    monthlyKrw += j * py;
    exclPyeong += py;
    kinds.add(occ);
    usedRates[cls] = j;
    usedSources[cls] = src[cls];
  }
  if (count === 0 || !(monthlyKrw > 0)) return null;
  return {
    addedRentKrw: monthlyKrw * 12,
    appliedExclusivePyeong: exclPyeong,
    kinds: [...kinds],
    usedRates,
    usedSources,
  };
}

export function buildYieldSet(p: BuildYieldSetParams): YieldSet {
  const annualRent = pos(p.annualRentKrw) ?? 0;
  const price = pos(p.askingPriceKrw) ?? 0;
  const deposit = Math.max(0, Number.isFinite(Number(p.depositKrw)) ? Number(p.depositKrw) : 0);
  const net = price - deposit;
  const reservePct = p.vacancyReservePct != null && Number.isFinite(p.vacancyReservePct) ? p.vacancyReservePct : null;
  const target = pos(p.targetRentPerPyeongManwon);
  const otherIncome = pos(p.otherIncomeKrw);

  // G03: explicit 0 annualRent (when askingPrice > deposit and ALL active leases confirmed 0) is valid 0.00%,
  // while missing lease amounts set annualRentKrw=0 + block yield unless yieldComputable explicitly true.
  const canComputeYieldFromInputs =
    p.isYieldComputable !== false &&
    (annualRent > 0 || (p.isYieldComputable === true && price > deposit));
  const grossYieldOnPrice = price > 0 && canComputeYieldFromInputs ? r2((annualRent / price) * 100) : null;
  const grossYieldNetOfDeposit = net > 0 && canComputeYieldFromInputs ? r2((annualRent / net) * 100) : null;
  // V05: 기타수입은 별도 줄 — 분자에만 더하고 헤드라인(②)에는 절대 합산하지 않는다
  const grossYieldInclOtherIncome = net > 0 && annualRent > 0 && otherIncome != null
    ? r2(((annualRent + otherIncome * 12) / net) * 100)
    : null;

  const noiBase = p.noiBaseKrw != null && Number.isFinite(p.noiBaseKrw) ? p.noiBaseKrw : null;
  const noiCapRate = pos(p.noiCapRatePct) ?? (price > 0 && noiBase != null && noiBase > 0 ? r2((noiBase / price) * 100) : null);

  // ④ 기대수익률(안정화) — 우선순위: expectedRentRoll > broker_plan > market_rent > target_rent > reserve_excluded
  let stabilized: StabilizedYield | null = null;
  const area = summarizeVacantOwnerUseArea(p.floorLeases);
  const appliedArea = area.vacantPyeong + area.ownerUsePyeong;

  const expectedRows = (Array.isArray(p.expectedRentRoll) ? p.expectedRentRoll : []).filter(
    (r): r is Record<string, any> => !!r && typeof r === 'object',
  );
  if (expectedRows.length > 0 && price > 0) {
    let expDepMan = 0;
    let expRentMan = 0;
    const expFloors: string[] = [];
    for (const r of expectedRows) {
      if (isNonLeasableLeaseRow(r)) continue;
      const depM = Number(r.depositManwon ?? r.deposit_manwon ?? 0);
      const rentM = Number(r.monthlyRentManwon ?? r.rent_manwon ?? r.monthlyRent ?? 0);
      const st = String(r.status ?? r.lease_state ?? '').trim();
      const isExplicitOwner = st === 'owner' || st === '자가사용' || st === '자가';
      const isEmptyVacant =
        (st === 'vacant' || st === '공실' || r.is_vacant === true) &&
        rentM <= 0 &&
        depM <= 0;
      if (isExplicitOwner || isEmptyVacant) {
        continue;
      }
      if (Number.isFinite(depM) && depM > 0) expDepMan += depM;
      if (Number.isFinite(rentM) && rentM > 0) expRentMan += rentM;
      const fl = String(r.floor ?? '').trim();
      if (fl) expFloors.push(fl);
    }
    const newDepositKrw = Math.round(expDepMan * 10_000);
    const addedDepositKrw = Math.round(newDepositKrw - deposit);
    const addedMonthlyRentKrw = Math.round(expRentMan * 10_000 - annualRent / 12);
    const newAnnualRent = Math.round(expRentMan * 12 * 10_000);
    const newDenom = price - newDepositKrw;
    if (newDenom > 0 && newAnnualRent > 0) {
      stabilized = {
        kind: 'broker_plan',
        value: r2((newAnnualRent / newDenom) * 100),
        label: YIELD_LABELS.stabilizedBrokerPlan,
        caption: `기대 임대차 현황 반영 (연 임대료 ${(newAnnualRent / 1e8).toFixed(2)}억 / 보증금 ${(newDepositKrw / 1e8).toFixed(2)}억 가정)`,
        addedRentKrw: Math.round(newAnnualRent - annualRent),
        addedDepositKrw,
        planSummary: {
          floors: expFloors,
          addedDepositKrw,
          addedMonthlyRentKrw,
          newAnnualRentKrw: newAnnualRent,
          newDepositKrw,
          newNetPurchaseKrw: Math.round(newDenom),
          units: [],
        },
      };
    }
  }

  const planUnits = (Array.isArray(p.postAcquisitionUnits) ? p.postAcquisitionUnits : []).filter(
    (u): u is AcquisitionPlanUnit => !!u && typeof u === 'object' && u.action !== 'rerent' && Number(u.rent_manwon) > 0,
  );
  if (!stabilized && planUnits.length > 0 && price > 0 && annualRent > 0) {
    const addedDepositKrw = planUnits.reduce((acc, u) => acc + Math.max(0, Number(u.deposit_manwon) || 0), 0) * 10_000;
    const addedMonthlyRentKrw = planUnits.reduce((acc, u) => acc + Math.max(0, Number(u.rent_manwon) || 0), 0) * 10_000;
    const addedAnnualRentKrw = addedMonthlyRentKrw * 12;
    const newDepositKrw = deposit + addedDepositKrw;
    const newDenom = price - newDepositKrw;
    const newAnnualRent = annualRent + addedAnnualRentKrw;
    if (newDenom > 0 && newAnnualRent > 0) {
      stabilized = {
        kind: 'broker_plan',
        value: r2((newAnnualRent / newDenom) * 100),
        label: YIELD_LABELS.stabilizedBrokerPlan,
        caption: buildBrokerPlanCaption(planUnits, addedDepositKrw, addedMonthlyRentKrw),
        addedRentKrw: Math.round(addedAnnualRentKrw),
        addedDepositKrw: Math.round(addedDepositKrw),
        planSummary: {
          floors: planUnits.map((u) => u.floor),
          addedDepositKrw: Math.round(addedDepositKrw),
          addedMonthlyRentKrw: Math.round(addedMonthlyRentKrw),
          newAnnualRentKrw: Math.round(newAnnualRent),
          newDepositKrw: Math.round(newDepositKrw),
          newNetPurchaseKrw: Math.round(newDenom),
          units: planUnits,
        },
      };
    }
  }

  const market = !stabilized && net > 0 && annualRent > 0 ? computeMarketRentStabilization(p.floorLeases, p.marketRent) : null;
  if (!stabilized && market) {
    stabilized = {
      kind: 'market_rent',
      value: r2(((annualRent + market.addedRentKrw) / net) * 100),
      label: YIELD_LABELS.stabilizedMarketRent,
      caption: buildMarketRentCaption(market),
      appliedExclusivePyeong: Number(market.appliedExclusivePyeong.toFixed(1)),
      addedRentKrw: Math.round(market.addedRentKrw),
      marketRentSources: (['1f', 'upper', 'basement'] as MarketRentClass[])
        .map((c) => market.usedSources[c])
        .filter((v): v is string => !!v),
    };
  } else if (!stabilized && net > 0 && annualRent > 0 && target != null && area.areaKnown && appliedArea > 0) {
    const addedRentKrw = appliedArea * target * 12 * 10_000; // 만원/평/월 → 원/년
    stabilized = {
      kind: 'target_rent',
      value: r2(((annualRent + addedRentKrw) / net) * 100),
      label: YIELD_LABELS.stabilizedTargetRent,
      caption: buildTargetRentCaption(area, target),
      appliedAreaPyeong: Number(appliedArea.toFixed(1)),
    };
  } else if (!stabilized && net > 0 && annualRent > 0 && reservePct != null && reservePct > 0 && reservePct < 100) {
    stabilized = {
      kind: 'reserve_excluded',
      value: r2(((annualRent / (1 - reservePct / 100)) / net) * 100),
      label: stabilizedReserveLabel(reservePct),
      caption: null,
    };
  }

  return {
    grossYieldOnPrice,
    grossYieldNetOfDeposit,
    grossYieldInclOtherIncome,
    noiCapRate,
    stabilized,
    annualRentKrw: annualRent,
    noiBaseKrw: noiBase,
    assumptions: {
      opexPct: p.opexPct != null && Number.isFinite(p.opexPct) ? p.opexPct : null,
      opexSource: p.opexSource ?? 'assumed',
      vacancyReservePct: reservePct,
      actualVacancyPct: p.actualVacancyPct != null && Number.isFinite(p.actualVacancyPct) ? p.actualVacancyPct : null,
      depositKrw: deposit,
      targetRentPerPyeongManwon: target,
      otherIncomeKrw: otherIncome,
    },
  };
}

function buildBrokerPlanCaption(
  units: AcquisitionPlanUnit[],
  addedDepositKrw: number,
  addedMonthlyRentKrw: number,
): string {
  const floorList = units.map((u) => u.floor).join('·');
  const actionLabel = units.every((u) => u.action === 'vacant_lease')
    ? '공실 임대 전환'
    : units.every((u) => u.action === 'owner_use_to_lease')
      ? '자가사용 임대 전환'
      : '공실·자가사용 임대 전환';
  const unitDetails = units
    .map((u) => {
      const depVal =
        typeof u.deposit_manwon === 'number' && Number.isFinite(u.deposit_manwon)
          ? u.deposit_manwon
          : null;
      const rentVal =
        typeof u.rent_manwon === 'number' && Number.isFinite(u.rent_manwon)
          ? u.rent_manwon
          : null;
      const depStr = depVal != null && depVal > 0 ? `보증 ${depVal.toLocaleString()}만/` : '';
      const rentStr = rentVal != null ? `월 ${rentVal.toLocaleString()}만` : '임대료 미확인';
      return `${u.floor} ${depStr}${rentStr}`;
    })
    .join(', ');
  const depTotalMan = Math.round(addedDepositKrw / 10_000);
  const rentTotalMan = Math.round(addedMonthlyRentKrw / 10_000);
  const depSummary = depTotalMan > 0 ? `보증금 +${depTotalMan.toLocaleString()}만원, ` : '';
  return `${floorList} ${actionLabel} 가정 (${unitDetails} · ${depSummary}월세 +${rentTotalMan.toLocaleString()}만원)`;
}

function buildTargetRentCaption(area: VacantAreaSummary, targetManwon: number): string {
  const kinds = [area.vacantPyeong > 0 ? '공실' : '', area.ownerUsePyeong > 0 ? '자가사용' : ''].filter(Boolean).join('·');
  const total = Number((area.vacantPyeong + area.ownerUsePyeong).toFixed(1));
  return `${kinds} ${total.toLocaleString()}평을 목표임대료 평당 ${trimNum(targetManwon, 2)}만원으로 임대 가정 (중개인 입력)`;
}

/** market_rent 캡션 — 표기 단위만 원→만원 (J 값 자체는 환산하지 않음), 출처(M5~M7) 인용 */
function buildMarketRentCaption(m: MarketRentSimulation): string {
  const order: MarketRentClass[] = ['1f', 'upper', 'basement'];
  const used = order.filter((c) => m.usedRates[c] != null);
  const rates = used.map((c) => `${MARKET_CLASS_LABEL[c]} ${trimNum((m.usedRates[c] as number) / 10_000, 2)}만원`).join(' · ');
  const sources = used
    .map((c) => `${MARKET_CLASS_LABEL[c]} ${m.usedSources[c] ? m.usedSources[c] : '출처 미기재'}`)
    .join('; ');
  const total = Number(m.appliedExclusivePyeong.toFixed(1)).toLocaleString();
  return `${m.kinds.join('·')} 전용 ${total}평 · 시장 임대료 ${rates}/전용평·월 적용 (${sources})`;
}

/* ─────────────────────────── 요약 슬라이드 부제 / 각주 ─────────────────────────── */

const opexVerb = (src: OpexSource | undefined): string => (src === 'user' ? '제공' : '가정');

/**
 * 요약 Cap Rate 카드 부제. 비율을 모르면 숫자를 지어내지 않는다.
 *  - 알 때:  '운영비 18% 가정 · 공실충당 5%'  / '운영비 12% 제공 · 공실충당 5%'
 *  - 모를 때: '운영비·공실충당 차감 후'
 */
export function summaryCapRateSub(a: {
  opexPct?: number | null;
  opexSource?: OpexSource;
  vacancyReservePct?: number | null;
}): string {
  const hasOpex = a.opexPct != null && Number.isFinite(a.opexPct);
  const hasVac = a.vacancyReservePct != null && Number.isFinite(a.vacancyReservePct) && a.vacancyReservePct > 0;
  if (!hasOpex && !hasVac) return '운영비·공실충당 차감 후';
  const parts: string[] = [];
  if (hasOpex) parts.push(`운영비 ${trimNum(a.opexPct as number)}% ${opexVerb(a.opexSource)}`);
  else parts.push('운영비 차감');
  if (hasVac) parts.push(`공실충당 ${trimNum(a.vacancyReservePct as number)}%`);
  return parts.join(' · ');
}

/** 수익률 슬라이드 각주 (8pt 한 줄). 모르는 값은 생략한다. Basic 기본값에서는 Cap Rate 문구를 제외한다. */
export function yieldFootnote(a: YieldAssumptions, opts?: { includeCapRateInFootnote?: boolean }): string {
  if (opts?.includeCapRateInFootnote) {
    const opex = a.opexPct != null
      ? `운영비율 ${trimNum(a.opexPct)}%(${a.opexSource === 'user' ? '중개인 제공' : '가정'})`
      : '운영비율 가정';
    const vac = a.vacancyReservePct != null && a.vacancyReservePct > 0 ? `, 공실충당 ${trimNum(a.vacancyReservePct)}%` : '';
    return `※ ${opex}${vac}, 보증금 승계 가정. 임대수익률은 운영비 차감 전, Cap Rate는 차감 후.`;
  }
  return '※ 보증금 승계 가정. 임대수익률은 운영비 차감 전(제세공과금 포함) 기준, 기대수익률은 공실·자가사용 임대 전환 가정치입니다.';
}

/* ─────────────────────────── 문서 body → YieldSet ─────────────────────────── */

const numOrNull = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * document_objects.body에서 YieldSet을 만든다 — 요약 슬라이드(heroCard.capRateBase)와 수익률 슬라이드가 같은
 * body.financials(FinancialCalculator 산출)를 읽으므로 같은 지표는 같은 값이다.
 *
 * 레거시 문서(D10 이전 financials에 noiBaseKrw/opexPct/vacancyReservePct 없음)는 보존된 값에서 역산한다:
 *  - 공실충당 = 1 − 임대수익률 ÷ 공실충당 제외 수익률 (정수 % 반올림)
 *  - 운영비율 = (연 임대료×(1−공실충당) − NOI) ÷ 연 임대료
 */
export function buildYieldSetFromBody(body: Record<string, any> | null | undefined): YieldSet {
  const b = body ?? {};
  const fin = (b.financials ?? {}) as Record<string, any>;
  const hero = (b.heroCard ?? {}) as Record<string, any>;
  const ssot = (b.ssot_summary ?? {}) as Record<string, any>;

  const floorLeasesList = Array.isArray(b.floor_leases)
    ? (b.floor_leases as Array<Record<string, any>>)
    : Array.isArray(b.rent_roll)
      ? (b.rent_roll as Array<Record<string, any>>)
      : [];
  const leasableFloorList = floorLeasesList.filter((r) => r && !isNonLeasableLeaseRow(r));
  const floorSummary = summarizeRentRollContracts(leasableFloorList);
  const finRentKrw = (numOrNull(fin.annualRentBil) ?? 0) * 1e8;
  const ssotExplicitMonthlyRentKrw =
    numOrNull(ssot.monthly_rent_total_krw) ??
    (numOrNull(ssot.monthly_rent_total_manwon) != null
      ? Number(ssot.monthly_rent_total_manwon) * 10_000
      : null);
  const explicitAggregateRentKrw =
    finRentKrw > 0
      ? finRentKrw
      : numOrNull(ssot.annual_rent_krw) ??
        (ssotExplicitMonthlyRentKrw != null ? ssotExplicitMonthlyRentKrw * 12 : 0);
  const hasAnyRowAmountField = leasableFloorList.some(
    (r) =>
      r.deposit_manwon !== undefined ||
      r.deposit !== undefined ||
      r.depositManwon !== undefined ||
      r.rent_manwon !== undefined ||
      r.monthly_rent !== undefined ||
      r.monthly_rent_manwon !== undefined ||
      r.monthlyRentManwon !== undefined ||
      r.deposit_input_state !== undefined ||
      r.monthly_rent_input_state !== undefined ||
      r.depositInputState !== undefined ||
      r.monthlyRentInputState !== undefined,
  );
  const isAreaOnlyFloorListWithExplicitRent = explicitAggregateRentKrw > 0 && !hasAnyRowAmountField;
  const hasIncompleteLeaseAmounts =
    !isAreaOnlyFloorListWithExplicitRent &&
    leasableFloorList.length > 0 &&
    floorSummary.activeLeaseContractCount > 0 &&
    !floorSummary.isYieldComputable;
  const leasedFloorDepositKrw = floorSummary.totalDepositManwon * 10_000;
  const leasedFloorMonthlyRentKrw = floorSummary.totalMonthlyRentManwon * 10_000;

  const askKrw = (numOrNull(ssot.asking_price_manwon ?? b.asking_price_manwon) ?? 0) * 10_000;
  const ssotDepositManwon =
    numOrNull(ssot.total_deposit_manwon) ?? numOrNull(ssot.deposit_total_manwon);
  const depositKrw =
    numOrNull(fin.depositKrw) ??
    (ssotDepositManwon != null ? ssotDepositManwon * 10_000 : null) ??
    (leasedFloorDepositKrw > 0 ? leasedFloorDepositKrw : 0);
  const ssotMonthlyRentKrw =
    ssotExplicitMonthlyRentKrw ??
    (leasedFloorMonthlyRentKrw > 0 ? leasedFloorMonthlyRentKrw : 0);
  const annualRentKrw =
    hasIncompleteLeaseAmounts
      ? 0
      : finRentKrw > 0
        ? finRentKrw
        : numOrNull(ssot.annual_rent_krw) ?? ssotMonthlyRentKrw * 12;

  const explicitSsotNoiKrw =
    hasIncompleteLeaseAmounts
      ? null
      : numOrNull(ssot.noi_krw) ??
        (numOrNull(ssot.noi_manwon) != null ? Number(ssot.noi_manwon) * 10_000 : null);
  const noiBaseKrw = hasIncompleteLeaseAmounts
    ? null
    : numOrNull(fin.noiBaseKrw) ?? numOrNull(fin.annualNoi?.base) ?? explicitSsotNoiKrw;
  const derivedExplicitCapRate =
    explicitSsotNoiKrw != null && explicitSsotNoiKrw > 0 && askKrw > 0
      ? Number(((explicitSsotNoiKrw / askKrw) * 100).toFixed(2))
      : null;
  const noiCapRatePct = hasIncompleteLeaseAmounts
    ? null
    : numOrNull(fin.capRate?.base) ??
      derivedExplicitCapRate ??
      (explicitSsotNoiKrw != null ? numOrNull(ssot.cap_rate_pct) : null) ??
      numOrNull(hero.capRateBase);

  let reservePct = numOrNull(fin.vacancyReservePct) ?? numOrNull(hero.vacancyReservePct);
  if (reservePct == null) {
    const g = numOrNull(fin.grossYieldOnEquity);
    const s = numOrNull(fin.grossYieldStabilized);
    if (g != null && s != null && g > 0 && s > g) reservePct = Math.round((1 - g / s) * 100);
  }

  let opexPct = numOrNull(fin.opexPct) ?? numOrNull(hero.opexPct);
  if (opexPct == null && annualRentKrw > 0 && noiBaseKrw != null && noiBaseKrw > 0) {
    const effReserve = reservePct ?? 0;
    const opexKrw = annualRentKrw * (1 - effReserve / 100) - noiBaseKrw;
    if (opexKrw >= 0) opexPct = parseFloat(((opexKrw / annualRentKrw) * 100).toFixed(1));
  }

  const opexSource: OpexSource =
    (fin.opexSource ?? hero.opexSource) === 'user' || explicitSsotNoiKrw != null
      ? 'user'
      : 'assumed';
  const vacPct = numOrNull(ssot.vacancy_pct);

  const structuredUnits =
    Array.isArray(b.broker_extras?.post_acquisition_units) && b.broker_extras.post_acquisition_units.length > 0
      ? (b.broker_extras.post_acquisition_units as AcquisitionPlanUnit[])
      : parseLegacyPostAcquisitionPlanUnits(b.broker_extras?.post_acquisition_plan, b.floor_leases);

  return buildYieldSet({
    annualRentKrw,
    askingPriceKrw: askKrw,
    depositKrw,
    noiBaseKrw,
    noiCapRatePct,
    opexPct,
    opexSource,
    vacancyReservePct: reservePct,
    actualVacancyPct: vacPct != null && vacPct > 0 ? vacPct : null,
    floorLeases: b.floor_leases,
    // Phase C가 추가하는 중개인 입력 — 필드가 아직 없을 수 있으므로 방어적으로 읽는다.
    targetRentPerPyeongManwon: numOrNull(
      b.broker_extras?.target_rent_per_pyeong_manwon ??
        b.broker_extras?.stabilized_target_rent_per_pyeong_manwon
    ),
    // 렌트롤 v1.5 헤더 블록 (doc.body.rent_roll_meta) — J8 기타수입(V05 별도 줄), J5~J7 시장 임대료(market_rent)
    otherIncomeKrw:
      numOrNull(b.rent_roll_meta?.other_income_krw) ??
      (numOrNull(b.other_income_monthly_manwon ?? ssot.other_income_monthly_manwon) != null
        ? Number(b.other_income_monthly_manwon ?? ssot.other_income_monthly_manwon) * 10_000
        : null),
    marketRent: b.rent_roll_meta && typeof b.rent_roll_meta === 'object' ? (b.rent_roll_meta as RentRollMarketRent) : null,
    postAcquisitionUnits: structuredUnits.length > 0 ? structuredUnits : null,
    expectedRentRoll: b.expected_rent_roll ?? b.expectedRentRoll ?? null,
    isYieldComputable: isAreaOnlyFloorListWithExplicitRent
      ? true
      : leasableFloorList.length > 0
        ? floorSummary.isYieldComputable
        : undefined,
    summaryYieldBasis: b.broker_extras?.summary_yield_basis ?? null,
  });
}

export interface RentFreeEffectiveYieldSummary {
  hasRentFree: boolean;
  maxRentFreeMonths: number;
  nominalAnnualRentKrw: number;
  effectiveAnnualRentKrw: number;
  steadyStateAnnualRentKrw: number;
  nominalYieldNetOfDeposit: number | null;
  effectiveYieldNetOfDeposit: number | null;
  steadyStateYieldNetOfDeposit: number | null;
  hasMixedRecurrence: boolean;
  recurrence: 'annual' | 'first_year' | 'one_time' | 'unspecified';
  isOneTimeOrFirstYear: boolean;
  endDateLabel?: string;
  yieldRowLabel: string;
}

/**
 * Computes annual effective cash yield when one or more lease rows grant
 * rent-free months (preserving recurrence: annual vs first_year/one_time vs mixed Year-2 steady state).
 */
export function computeRentFreeEffectiveYield(params: {
  floorLeases: unknown;
  askingPriceKrw: number;
  depositKrw: number;
  nominalAnnualRentKrw?: number;
}): RentFreeEffectiveYieldSummary {
  const rows = (Array.isArray(params.floorLeases) ? params.floorLeases : []).filter(
    (r): r is Record<string, any> => !!r && typeof r === 'object',
  );
  let hasRentFree = false;
  let maxRentFreeMonths = 0;
  let rowNominalSumKrw = 0;
  let rowEffectiveSumKrw = 0;
  let rowSteadyStateSumKrw = 0;
  let sawAnnual = false;
  let sawFirstYear = false;
  let sawOneTime = false;
  let endDateLabel: string | undefined;

  for (const r of rows) {
    if (isNonLeasableLeaseRow(r)) continue;
    const occ = resolveLeaseOccupancy(r);
    if (occ === '공실' || occ === '자가사용') continue;
    const rentMan =
      Number(
        r.monthlyRentManwon ??
          r.monthly_rent_manwon ??
          r.rent_manwon ??
          r.monthlyRent ??
          (Number(r.rentKrw ?? r.monthly_rent_krw ?? r.rent_krw) || 0) / 10_000,
      ) || 0;
    if (rentMan <= 0) continue;
    const noteBlob = [r.note, r.memo, r.remark, r.remarks, r.specialTerms, r.special_terms, r.lease_note]
      .filter((v) => typeof v === 'string')
      .join(' ');
    const explicitRf = Number(
      r.rentFreeMonths ?? r.rent_free_months ?? r.rentFreeMonthsPerYear ?? 0,
    );
    let rfMonths = Number.isFinite(explicitRf) && explicitRf > 0 ? explicitRf : 0;
    if (rfMonths <= 0) {
      rfMonths = extractApplicableNoteRentFreeMonths(noteBlob, String(r.floor ?? ''));
    }
    const clampedRf = Math.max(0, Math.min(11, Math.round(rfMonths)));
    let rowIsOneTime = false;
    let rowIsAnnual = false;
    if (clampedRf > 0) {
      hasRentFree = true;
      if (clampedRf > maxRentFreeMonths) maxRentFreeMonths = clampedRf;
      const explicitRec = String(r.rentFreeRecurrence ?? r.rent_free_recurrence ?? '').trim();
      const endM = noteBlob.match(
        /((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지|(?:20)?\d{2}[-.]\d{1,2}[-.]\d{1,2}\s*(?:까지|종료)?)/,
      );
      if (endM?.[1] && !endDateLabel) {
        endDateLabel = endM[1].replace(/\s+/g, ' ').trim();
      }
      if (explicitRec === 'first_year' || /최초|첫해|입주\s*첫해|초기\s*무상/.test(noteBlob)) {
        sawFirstYear = true;
        rowIsOneTime = true;
      } else if (explicitRec === 'one_time' || /일회성|1회성|1회/.test(noteBlob) || Boolean(endM)) {
        sawOneTime = true;
        rowIsOneTime = true;
      } else if (explicitRec === 'annual' || /매년|(?:^|[\s(·,/])연\s*\d/.test(noteBlob)) {
        sawAnnual = true;
        rowIsAnnual = true;
      }
    }
    const monthlyKrw = rentMan * 10_000;
    rowNominalSumKrw += monthlyKrw * 12;
    rowEffectiveSumKrw += monthlyKrw * (12 - clampedRf);
    rowSteadyStateSumKrw +=
      rowIsOneTime && !rowIsAnnual
        ? monthlyKrw * 12
        : monthlyKrw * (12 - clampedRf);
  }

  const nominalAnnualRentKrw =
    rowNominalSumKrw > 0 ? rowNominalSumKrw : Math.max(0, Number(params.nominalAnnualRentKrw) || 0);
  const effectiveAnnualRentKrw = hasRentFree ? rowEffectiveSumKrw : nominalAnnualRentKrw;
  const steadyStateAnnualRentKrw = hasRentFree ? rowSteadyStateSumKrw : nominalAnnualRentKrw;
  const netInvestKrw = Number(params.askingPriceKrw || 0) - Math.max(0, Number(params.depositKrw || 0));
  const hasMixedRecurrence = (sawFirstYear || sawOneTime) && sawAnnual;
  const recurrence: RentFreeEffectiveYieldSummary['recurrence'] =
    sawFirstYear
      ? 'first_year'
      : sawOneTime
        ? 'one_time'
        : sawAnnual
          ? 'annual'
          : 'unspecified';
  const isOneTimeOrFirstYear = sawFirstYear || sawOneTime;
  const yieldRowLabel = isOneTimeOrFirstYear
    ? '첫해 렌트프리 반영 시'
    : '렌트프리 반영 시';

  return {
    hasRentFree,
    maxRentFreeMonths,
    nominalAnnualRentKrw,
    effectiveAnnualRentKrw,
    steadyStateAnnualRentKrw,
    nominalYieldNetOfDeposit:
      netInvestKrw > 0 && nominalAnnualRentKrw > 0
        ? r2((nominalAnnualRentKrw / netInvestKrw) * 100)
        : null,
    effectiveYieldNetOfDeposit:
      hasRentFree && netInvestKrw > 0 && effectiveAnnualRentKrw >= 0
        ? r2((effectiveAnnualRentKrw / netInvestKrw) * 100)
        : null,
    steadyStateYieldNetOfDeposit:
      hasRentFree && hasMixedRecurrence && netInvestKrw > 0 && steadyStateAnnualRentKrw >= 0
        ? r2((steadyStateAnnualRentKrw / netInvestKrw) * 100)
        : null,
    hasMixedRecurrence,
    recurrence,
    isOneTimeOrFirstYear,
    ...(endDateLabel ? { endDateLabel } : {}),
    yieldRowLabel,
  };
}
