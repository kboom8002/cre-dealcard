/**
 * src/components/magazine/cre-financing-tax-sim.ts
 * WP-P1-5: 상업용 빌딩 개인 RTI(임대업이자상환비율 1.5배) & 매수 주체별 취득세율(4.6% vs 9.4%) 순수 시뮬레이터
 *
 * 뷰어 클라이언트 섬 번들 격리(viewer-e3-structure.test.ts) 준수를 위해 `roi-calc.ts`와 동일하게
 * 순수 모듈로 위치하며, `src/domain/magazine/cre-financing-tax-sim.ts`에서도 re-export 한다.
 */
import { ROI_ASSUMPTIONS, type RoiInputs } from './roi-calc';

export type BuyerEntityKind = 'individual' | 'corp_qualified' | 'corp_overcrowded_under5y';

export const BUYER_ENTITY_OPTIONS: readonly {
  id: BuyerEntityKind;
  label: string;
  taxBadge: string;
  description: string;
}[] = [
  {
    id: 'individual',
    label: '개인 매수',
    taxBadge: '취득세 4.6%',
    description: '비주거용 임대업이자상환비율(RTI 1.5배) 심사 적용 · 일반 취득세율(4.6%)',
  },
  {
    id: 'corp_qualified',
    label: '적격 법인 (5년 이상·비과밀)',
    taxBadge: '취득세 4.6%',
    description: '설립 5년 경과 또는 비과밀권역 법인 · 일반 취득세율(4.6%) 및 법인 신용·담보 심사',
  },
  {
    id: 'corp_overcrowded_under5y',
    label: '과밀권역 5년 미만 법인',
    taxBadge: '중과 9.4%',
    description: '수도권 과밀억제권역 내 설립·전입 5년 미만 법인 본·지점 취득 시 중과세율(9.4%) 주의',
  },
] as const;

export const NON_RESIDENTIAL_RTI_THRESHOLD = 1.5;
export const GENERAL_CRE_ACQ_TAX_RATE_PCT = 4.6;
export const OVERCROWDED_CORP_ACQ_TAX_RATE_PCT = 9.4;

export const CRE_FINANCING_TAX_DISCLAIMER =
  '※ 본 비교는 비주거용 임대업이자상환비율(RTI 1.5배) 및 지방세법상 상업용 일반(4.6%)·수도권 과밀억제권역 5년 미만 법인 중과(9.4%) 기준 참고 시뮬레이션입니다. 실제 대출 한도와 중과 제외 업종·감면 여부는 금융기관 및 세무 전문가와 반드시 사전 확인하시기 바랍니다.';

export interface RtiAndCorpTaxSimInput extends RoiInputs {
  buyerEntity: BuyerEntityKind;
  /** 토지거래허가구역 여부 (해당 시 비주택 담보 LTV 상한 70% -> 40% 제한) */
  isLandPermitZone?: boolean;
  /** 임대보증금 차감 반영 여부 */
  deductDepositFromLoan?: boolean;
  /** 복합건물 내 주택 면적 비율 (%, 법인 주택 중과 12~13.4% 경보용) */
  residentialAreaRatioPct?: number;
  /** 공시지가 합계(원) — 매수 토지가격 / 공시지가 비율(<=2.0배 안전권) 산정용 */
  officialLandValueTotalWon?: number;
  /** 건물 시가표준액·감가잔존가(원) — 추정 시가 vs 기준시가 차액(5억/10%) 판정용 */
  buildingDepreciatedValueWon?: number;
  /** 무상임대(렌트프리) 개월 수 — 실효 임대수익률 산출용 */
  rentFreeMonths?: number;
  /** 총 임대차 기간(개월, 기본 24개월) */
  leaseTermMonths?: number;
}

export interface RtiAndCorpTaxSimResult {
  buyerEntity: BuyerEntityKind;
  annualRentalIncomeForRti: number;
  annualInterest: number;
  rtiRatio: number;
  rtiPassed: boolean;
  maxLoanForRti150: number;
  rtiShortfallEquityWon: number;
  acquisitionTaxRatePct: number;
  acquisitionTaxWon: number;
  surchargeDeltaWon: number;
  effectiveLtvCapPct: number;
  cappedLoanAmountWon: number;
  loanNetOfDepositWon: number;
  actualRequiredEquityWon: number;
  mixedUseCorpTaxAlert: boolean;
  mixedUseResidentialAcqTaxRatePct?: number;
  mixedUseCorpAcqTaxWon?: number;
  landToOfficialPriceRatio?: number;
  landPriceRatioSafe?: boolean;
  estimatedMarketVsStandardGapWon?: number;
  postAppraisalRiskAlert: boolean;
  nominalCapRatePct?: number;
  effectiveCapRatePct?: number;
  disclaimer: string;
}

export function computeRtiAndCorpTaxSim(input: RtiAndCorpTaxSimInput): RtiAndCorpTaxSimResult {
  const {
    purchasePrice,
    ltvRatio,
    interestRate,
    deposit,
    monthlyRent,
    vacancyFloors,
    totalFloors,
    buyerEntity,
    isLandPermitZone = false,
    deductDepositFromLoan = true,
    residentialAreaRatioPct = 0,
    officialLandValueTotalWon,
    buildingDepreciatedValueWon,
    rentFreeMonths = 0,
    leaseTermMonths = 24,
  } = input;

  const safePrice = Math.max(0, purchasePrice);
  const effectiveLtvCapPct = isLandPermitZone ? 40 : 70;
  const effectiveLtvRatio = Math.min(Math.max(0, ltvRatio), effectiveLtvCapPct);
  const loanAmount = safePrice * (Math.max(0, ltvRatio) / 100);
  const cappedLoanAmountWon = Math.round(safePrice * (effectiveLtvRatio / 100));
  const safeRate = Math.max(0, interestRate);
  const annualInterest = loanAmount * (safeRate / 100);

  const rawOccupancy = totalFloors > 0 ? (totalFloors - Math.max(0, vacancyFloors)) / totalFloors : 1;
  const occupancyRate = Math.min(1, Math.max(0, rawOccupancy));
  const effectiveRent = Math.max(0, monthlyRent) * 12 * occupancyRate;
  const effectiveDeposit = Math.max(0, deposit) * occupancyRate;
  const depositImputedIncome = effectiveDeposit * ROI_ASSUMPTIONS.depositReturnRate;
  const annualRentalIncomeForRti = effectiveRent + depositImputedIncome;

  const rtiRatio =
    annualInterest > 0 ? Math.round((annualRentalIncomeForRti / annualInterest) * 100) / 100 : 99.9;
  const rtiPassed =
    annualInterest <= 0 || annualRentalIncomeForRti / annualInterest >= NON_RESIDENTIAL_RTI_THRESHOLD - 1e-9;

  const maxAnnualInterestForRti150 = annualRentalIncomeForRti / NON_RESIDENTIAL_RTI_THRESHOLD;
  const maxLoanForRti150 =
    safeRate > 0
      ? Math.min(safePrice, Math.max(0, Math.floor(maxAnnualInterestForRti150 / (safeRate / 100))))
      : safePrice;
  const rtiShortfallEquityWon = Math.max(0, Math.round(loanAmount - maxLoanForRti150));

  const loanNetOfDepositWon = Math.max(
    0,
    Math.round(
      Math.min(cappedLoanAmountWon, maxLoanForRti150) - (deductDepositFromLoan ? effectiveDeposit : 0),
    ),
  );
  const actualRequiredEquityWon = Math.max(
    0,
    Math.round(safePrice - loanNetOfDepositWon - effectiveDeposit),
  );

  const acquisitionTaxRatePct =
    buyerEntity === 'corp_overcrowded_under5y'
      ? OVERCROWDED_CORP_ACQ_TAX_RATE_PCT
      : GENERAL_CRE_ACQ_TAX_RATE_PCT;
  const baseTaxWon = Math.round(safePrice * (GENERAL_CRE_ACQ_TAX_RATE_PCT / 100));
  const acquisitionTaxWon = Math.round(safePrice * (acquisitionTaxRatePct / 100));
  const surchargeDeltaWon = Math.max(0, acquisitionTaxWon - baseTaxWon);

  const clampedResPct = Math.min(
    100,
    Math.max(0, Number.isFinite(residentialAreaRatioPct) ? residentialAreaRatioPct : 0),
  );
  const isCorpBuyer = buyerEntity === 'corp_qualified' || buyerEntity === 'corp_overcrowded_under5y';
  const mixedUseCorpTaxAlert = isCorpBuyer && clampedResPct > 0;
  const mixedUseResidentialAcqTaxRatePct = mixedUseCorpTaxAlert ? 12.0 : undefined;
  const mixedUseCorpAcqTaxWon = mixedUseCorpTaxAlert
    ? Math.round(
        safePrice * (clampedResPct / 100) * 0.12 +
          safePrice * ((100 - clampedResPct) / 100) * (acquisitionTaxRatePct / 100),
      )
    : undefined;

  let landToOfficialPriceRatio: number | undefined;
  let landPriceRatioSafe: boolean | undefined;
  let estimatedMarketVsStandardGapWon: number | undefined;
  let postAppraisalRiskAlert = false;

  if (
    typeof officialLandValueTotalWon === 'number' &&
    Number.isFinite(officialLandValueTotalWon) &&
    officialLandValueTotalWon > 0 &&
    safePrice > 0
  ) {
    const standardTotal =
      officialLandValueTotalWon +
      (typeof buildingDepreciatedValueWon === 'number' && Number.isFinite(buildingDepreciatedValueWon)
        ? Math.max(0, buildingDepreciatedValueWon)
        : 0);
    const estLandShareWon = Math.max(0, safePrice - (buildingDepreciatedValueWon ?? 0));
    landToOfficialPriceRatio = Math.round((estLandShareWon / officialLandValueTotalWon) * 100) / 100;
    landPriceRatioSafe = landToOfficialPriceRatio <= 2.0;
    estimatedMarketVsStandardGapWon = Math.round(safePrice - standardTotal);
    const gapRatioPct = standardTotal > 0 ? ((safePrice - standardTotal) / standardTotal) * 100 : 0;
    postAppraisalRiskAlert =
      estimatedMarketVsStandardGapWon >= 500_000_000 || gapRatioPct >= 10;
  }

  let nominalCapRatePct: number | undefined;
  let effectiveCapRatePct: number | undefined;
  if (safePrice > 0) {
    const annualMgmt = effectiveRent * ROI_ASSUMPTIONS.managementCostRate;
    const annualNoi = Math.max(0, effectiveRent - annualMgmt);
    nominalCapRatePct = Math.round((annualNoi / safePrice) * 10000) / 100;
    const safeTerm = Math.max(1, leaseTermMonths);
    const rfMonths = Math.min(safeTerm, Math.max(0, rentFreeMonths));
    const rfFactor = (safeTerm - rfMonths) / safeTerm;
    effectiveCapRatePct = Math.round(nominalCapRatePct * rfFactor * 100) / 100;
  }

  return {
    buyerEntity,
    annualRentalIncomeForRti: Math.round(annualRentalIncomeForRti),
    annualInterest: Math.round(annualInterest),
    rtiRatio,
    rtiPassed,
    maxLoanForRti150,
    rtiShortfallEquityWon,
    acquisitionTaxRatePct,
    acquisitionTaxWon,
    surchargeDeltaWon,
    effectiveLtvCapPct,
    cappedLoanAmountWon,
    loanNetOfDepositWon,
    actualRequiredEquityWon,
    mixedUseCorpTaxAlert,
    mixedUseResidentialAcqTaxRatePct,
    mixedUseCorpAcqTaxWon,
    landToOfficialPriceRatio,
    landPriceRatioSafe,
    estimatedMarketVsStandardGapWon,
    postAppraisalRiskAlert,
    nominalCapRatePct,
    effectiveCapRatePct,
    disclaimer: CRE_FINANCING_TAX_DISCLAIMER,
  };
}

// ── M3.1 결정론적 코드 환산기 & 원(KRW) 정수 가격대 판정기 ──

export function formatExactKrw(won: number): string {
  if (!Number.isFinite(won)) return '0원';
  const sign = won < 0 ? '-' : '';
  const abs = Math.round(Math.abs(won));
  if (abs === 0) return '0원';
  const eok = Math.floor(abs / 100_000_000);
  const man = Math.round((abs % 100_000_000) / 10_000);
  const remainder = abs % 10_000;
  if (eok > 0 && man > 0) {
    return `${sign}${eok.toLocaleString('ko-KR')}억 ${man.toLocaleString('ko-KR')}만 원`;
  }
  if (eok > 0) {
    return `${sign}${eok.toLocaleString('ko-KR')}억 원`;
  }
  if (abs >= 10_000 && remainder === 0) {
    return `${sign}${Math.round(abs / 10_000).toLocaleString('ko-KR')}만 원`;
  }
  return `${sign}${abs.toLocaleString('ko-KR')}원`;
}

export type EditorialConversionFormula =
  | {
      formula: 'interest_delta';
      principalKrw: number;
      deltaPp: number;
      years?: number;
    }
  | {
      formula: 'cost_scale';
      baseCostKrw: number;
      pct: number;
    }
  | {
      formula: 'vacancy_rent_loss';
      monthlyRentKrw: number;
      vacantMonths: number;
    }
  | {
      formula: 'ltv_equity_delta';
      priceKrw: number;
      prevLtvPct: number;
      nextLtvPct: number;
    };

export interface EditorialConversionResult {
  formula: EditorialConversionFormula['formula'];
  resultKrw: number;
  formattedKrw: string;
  assumptionText: string;
  recheckPassed: boolean;
}

export function computeEditorialConversion(
  input: EditorialConversionFormula,
): EditorialConversionResult {
  if (input.formula === 'interest_delta') {
    const years = input.years ?? 1;
    const resultKrw = Math.round(input.principalKrw * (input.deltaPp / 100) * years);
    const formattedKrw = formatExactKrw(resultKrw);
    return {
      formula: 'interest_delta',
      resultKrw,
      formattedKrw,
      assumptionText: `대출금리가 같은 폭(${input.deltaPp}%포인트)으로 오른다고 가정하면, ${formatExactKrw(input.principalKrw)}의 이자는 ${years}년에 약 ${formattedKrw} 늘어납니다.`,
      recheckPassed: Number.isFinite(resultKrw),
    };
  }
  if (input.formula === 'cost_scale') {
    const resultKrw = Math.round(input.baseCostKrw * (1 + input.pct / 100));
    const formattedKrw = formatExactKrw(resultKrw);
    return {
      formula: 'cost_scale',
      resultKrw,
      formattedKrw,
      assumptionText: `기준 공사비 ${formatExactKrw(input.baseCostKrw)}에 변동률 ${input.pct}%가 그대로 반영된다고 가정하면 약 ${formattedKrw}입니다.`,
      recheckPassed: Number.isFinite(resultKrw),
    };
  }
  if (input.formula === 'vacancy_rent_loss') {
    const resultKrw = Math.round(input.monthlyRentKrw * input.vacantMonths);
    const formattedKrw = formatExactKrw(resultKrw);
    return {
      formula: 'vacancy_rent_loss',
      resultKrw,
      formattedKrw,
      assumptionText: `월 임대료 ${formatExactKrw(input.monthlyRentKrw)} 기준으로 ${input.vacantMonths}개월 공실이라고 가정하면 미수입 금액은 약 ${formattedKrw}입니다.`,
      recheckPassed: Number.isFinite(resultKrw),
    };
  }
  const resultKrw = Math.round(
    input.priceKrw * ((input.prevLtvPct - input.nextLtvPct) / 100),
  );
  const formattedKrw = formatExactKrw(Math.abs(resultKrw));
  return {
    formula: 'ltv_equity_delta',
    resultKrw,
    formattedKrw,
    assumptionText: `${formatExactKrw(input.priceKrw)} 매입 시 담보인정비율(LTV)이 ${input.prevLtvPct}%에서 ${input.nextLtvPct}%로 바뀐다고 가정하면 필요 자기자본 변동은 ${formattedKrw}입니다.`,
    recheckPassed: Number.isFinite(resultKrw),
  };
}

export type CreDealPriceBandKey = 'out' | 'low' | 'mid' | 'high' | 'unknown';
export type CreDealPriceBandDetail = 'out' | 'b30_100' | 'b100_300' | 'b300_500' | 'unknown';

export interface ClassifyPriceBandOptions {
  /** 'sale_price' 외 비매매 금액(대출원금·관광객·문의금액 등) 대입 차단 (T06) */
  metricKind?: 'sale_price' | 'loan_principal' | 'visitors' | 'inquiry_budget';
}

export function classifyCreDealPriceBandKrw(
  amountKrw: number | null | undefined,
  opts: ClassifyPriceBandOptions = {},
): { band: CreDealPriceBandKey; code: CreDealPriceBandDetail } {
  if (opts.metricKind && opts.metricKind !== 'sale_price') {
    return { band: 'unknown', code: 'unknown' };
  }
  if (typeof amountKrw !== 'number' || !Number.isFinite(amountKrw) || amountKrw <= 0) {
    return { band: 'unknown', code: 'unknown' };
  }
  if (amountKrw < 3_000_000_000) {
    return { band: 'out', code: 'out' };
  }
  if (amountKrw <= 9_999_999_999) {
    return { band: 'low', code: 'b30_100' };
  }
  if (amountKrw <= 29_999_999_999) {
    return { band: 'mid', code: 'b100_300' };
  }
  if (amountKrw <= 50_000_000_000) {
    return { band: 'high', code: 'b300_500' };
  }
  return { band: 'out', code: 'out' };
}
