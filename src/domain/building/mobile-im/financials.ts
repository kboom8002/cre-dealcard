// src/domain/building/mobile-im/financials.ts
// 모바일 IM용 고급 재무 계산 엔진 (Strategy Pattern 포스처 대응 지원).
// 5종 포스처(income, development, operating, owner_occupied, trading)별 산출 전략 구현.

import type { InvestmentPosture } from "@/domain/ontology";
import { generateDCFSensitivity, calculateWACC, calculateIRR, type DCFOutputs } from "./dcf-sensitivity";
import { sqmToPyeong, pyeongToSqm, SQM_RATIO } from "@/lib/utils/area-conversion";

import {
  type FinancialInputs,
  type FinancialOutputs,
  calculateFinancials as domainCalculateFinancials,
} from '@/domain/building/im-core/financial-calculator';

export type { FinancialInputs, FinancialOutputs };
import { resolveDevHoldMonthlyRentManwon } from './lease-vacancy';
export { resolveDevHoldMonthlyRentManwon };

import { ASSUMPTIONS } from './assumptions';
import { getAssumptions } from '../assumptions';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('financials');


/**
 * 한국 CRE 시장 기준 자산 유형별 운영비율 (관리비·세금·보험·유지보수 합산)
 */
function getOpexRatio(assetType?: string): number {
  if (!assetType) return 0.18;
  const t = assetType.toLowerCase();
  if (t.includes('오피스') || t.includes('office') || t.includes('업무')) return 0.15;
  if (t.includes('상가') || t.includes('근린') || t.includes('리테일')) return 0.20;
  if (t.includes('지식산업') || t.includes('지산')) return 0.22;
  if (t.includes('물류') || t.includes('창고') || t.includes('데이터센터')) return 0.12;
  if (t.includes('꼬마') || t.includes('빌딩') || t.includes('주상복합')) return 0.18;
  if (t.includes('호텔') || t.includes('숙박') || t.includes('생활형숙박') || t.includes('레지던스')) return 0.25;
  // W-IM-2: 누락 assetType 보충
  if (t.includes('원룸') || t.includes('다세대') || t.includes('다가구') || t.includes('오피스텔')) return 0.15;
  if (t.includes('병원') || t.includes('의료') || t.includes('요양')) return 0.22;
  if (t.includes('주유소') || t.includes('세차')) return 0.10;
  if (t.includes('교육') || t.includes('학원')) return 0.20;
  log.warn(`[financials] Unknown assetType for opexRatio: "${assetType}", using default 18%`);
  return 0.18;
}

// ── Strategy Pattern 인터페이스 ──
export interface PostureFinancialStrategy {
  calculate(inputs: FinancialInputs): FinancialOutputs;
  formatMarkdown(outputs: FinancialOutputs, grade?: string): string;
}

// ── 1. Income Strategy (임대수익형) ──
class IncomeFinancialStrategy implements PostureFinancialStrategy {
  calculate(inputs: FinancialInputs): FinancialOutputs {
    const {
      monthlyRentKrw = 0,
      purchasePriceKrw,
      holdYears = 5,
      vacancyRatePct = getAssumptions(inputs.assetType).vacancyReservePct,
      rentGrowthPctPerYear = getAssumptions(inputs.assetType).annualRentGrowthPct,
      landPricePerSqm,
      totalAreaSqm,
      platAreaSqm,
      assetType,
      totalDepositManwon,
      mgmtFeeTotalManwon,
      loanAmountManwon,
    } = inputs;

    const opexRatio = inputs.opexRatioPct != null
      ? inputs.opexRatioPct / 100
      : getOpexRatio(assetType);
    const vacancyRate = vacancyRatePct / 100;
    const rentGrowth = rentGrowthPctPerYear / 100;

    const annualMgmtFee = (mgmtFeeTotalManwon ?? 0) * 10000 * 12;
    const annualGross = monthlyRentKrw * 12;

    const effectiveOpex = annualMgmtFee > 0
      ? annualMgmtFee
      : annualGross * opexRatio;
    const effectiveOpexHigh = annualMgmtFee > 0
      ? annualMgmtFee * 1.15
      : annualGross * (opexRatio + 0.03);

    const noiBest  = annualGross - (annualMgmtFee > 0 ? annualMgmtFee * 0.9 : annualGross * Math.max(0, opexRatio - 0.02));
    const noiBase  = annualGross * (1 - vacancyRate) - effectiveOpex;
    const noiWorst = annualGross * (1 - Math.min(0.20, vacancyRate * 2)) - effectiveOpexHigh;

    let capRate: { best: number; base: number; worst: number } | null = null;
    if (purchasePriceKrw > 0 && noiBase > 0) {
      capRate = {
        best:  parseFloat(((noiBest  / purchasePriceKrw) * 100).toFixed(2)),
        base:  parseFloat(((noiBase  / purchasePriceKrw) * 100).toFixed(2)),
        worst: parseFloat(((noiWorst / purchasePriceKrw) * 100).toFixed(2)),
      };
    }

    let irr5Year: { best: number; base: number; worst: number } | null = null;
    if (purchasePriceKrw > 0 && noiBase > 0) {
      const entryCapBase = capRate ? capRate.base / 100 : getAssumptions(assetType).entryCapBase;
      const exitCapBest  = entryCapBase + 0.0025;
      const exitCapBase  = entryCapBase + 0.005;
      const exitCapWorst = entryCapBase + 0.01;

      const buildCFs = (startNoi: number, growth: number, exitCap: number): number[] => {
        const cfs = [-purchasePriceKrw];
        for (let y = 1; y <= holdYears; y++) {
          const periodNoi = startNoi * Math.pow(1 + growth, y - 1);
          const exitValue = y === holdYears ? periodNoi / exitCap : 0;
          cfs.push(periodNoi + exitValue);
        }
        return cfs;
      };

      const irrBase  = calculateIRR(buildCFs(noiBase,  rentGrowth,          exitCapBase));
      const irrBest  = calculateIRR(buildCFs(noiBest,  rentGrowth + 0.01,   exitCapBest));
      const irrWorst = calculateIRR(buildCFs(noiWorst, Math.max(0, rentGrowth - 0.01), exitCapWorst));

      if (irrBase !== null) {
        irr5Year = {
          best:  irrBest  ?? irrBase + 1.5,
          base:  irrBase,
          worst: irrWorst ?? Math.max(0, irrBase - 2.0),
        };
      }
    }

    const pricePerSqm = (purchasePriceKrw > 0 && totalAreaSqm && totalAreaSqm > 0)
      ? Math.round(purchasePriceKrw / totalAreaSqm) : null;
    const pricePerPyeong = pricePerSqm ? Math.round(pricePerSqm * SQM_RATIO) : null;

    const landPriceTotal = platAreaSqm && landPricePerSqm ? platAreaSqm * landPricePerSqm : 0;
    const landValueRatio = (purchasePriceKrw > 0 && landPriceTotal > 0 && platAreaSqm)
      ? parseFloat(((landPriceTotal / purchasePriceKrw) * 100).toFixed(1))
      : null;
    const landValueRatioNote: string | null = landValueRatio === null
      ? !platAreaSqm ? "대지가치 미산출 — 대지면적(공부 확인 필요)" : !landPricePerSqm ? "대지가치 미산출 — 공시지가 데이터 확인 필요" : null
      : null;

    const yieldOnCost = (purchasePriceKrw > 0 && monthlyRentKrw > 0)
      ? parseFloat(((annualGross / purchasePriceKrw) * 100).toFixed(2))
      : null;

    const depositKrw = (totalDepositManwon ?? 0) * 10000;
    const loanKrw = (loanAmountManwon ?? 0) * 10000;
    const totalDepositBil = depositKrw > 0 ? parseFloat((depositKrw / 1e8).toFixed(1)) : null;
    const loanAmountBil = loanKrw > 0 ? parseFloat((loanKrw / 1e8).toFixed(1)) : null;

    // Phase 3: 취득원가 4줄 내역 계산 (매매가 + 취득세 4.6% + 중개보수 0.9%)
    const taxRate = ASSUMPTIONS.acquisitionTaxRate.value ?? 0.046;
    const brokerRate = ASSUMPTIONS.brokerFeeRateMax.value ?? 0.009;
    const acquisitionTaxKrw = purchasePriceKrw * taxRate;
    const brokerFeeKrw = purchasePriceKrw * brokerRate;
    const totalAcquisitionCostKrw = purchasePriceKrw + acquisitionTaxKrw + brokerFeeKrw;

    const totalAcquisitionCostBil = purchasePriceKrw > 0 ? parseFloat((totalAcquisitionCostKrw / 1e8).toFixed(1)) : null;
    const acquisitionTaxBil = purchasePriceKrw > 0 ? parseFloat((acquisitionTaxKrw / 1e8).toFixed(2)) : null;
    const brokerFeeBil = purchasePriceKrw > 0 ? parseFloat((brokerFeeKrw / 1e8).toFixed(2)) : null;

    // 순수 자산 에쿼티 (레버리지 수익률 산출용)
    const pureEquityKrw = purchasePriceKrw - depositKrw - loanKrw;
    const defaultLoanRatePct = (ASSUMPTIONS.loanRateDefault.value ?? 0.045) * 100;
    const annualInterestKrw = loanKrw > 0 ? loanKrw * (defaultLoanRatePct / 100) : 0;
    const netCashFlowKrw = noiBase - annualInterestKrw;
    const leveragedYield = (pureEquityKrw > 0 && noiBase > 0)
      ? parseFloat(((netCashFlowKrw / pureEquityKrw) * 100).toFixed(2))
      : null;

    // 취득 부대비용 포함 총 필요 실투자금
    const equityKrw = totalAcquisitionCostKrw - depositKrw - loanKrw;
    const equityRequired = equityKrw > 0 ? parseFloat((equityKrw / 1e8).toFixed(1)) : (pureEquityKrw > 0 ? parseFloat((pureEquityKrw / 1e8).toFixed(1)) : null);

    // Phase 3: 역레버리지 검사 (대출금리 > 총수익률)
    // loanKrw가 0이더라도, 총수익률이 시장 대출금리보다 낮으면 잠재적 역레버리지 경고
    const isExplicitNegativeLeverage = !!(yieldOnCost !== null && yieldOnCost < defaultLoanRatePct && loanKrw > 0);
    const isPotentialNegativeLeverage = !!(yieldOnCost !== null && yieldOnCost < defaultLoanRatePct && loanKrw === 0);
    const isNegativeLeverage = isExplicitNegativeLeverage || isPotentialNegativeLeverage;
    const negativeLeverageWarning = isExplicitNegativeLeverage
      ? `대출금리(연 ${defaultLoanRatePct}%)가 총수익률(${yieldOnCost}%)보다 높아 대출 실행 시 자기자본수익률이 하락하는 역레버리지 구간입니다.`
      : isPotentialNegativeLeverage
      ? `총수익률(${yieldOnCost}%)이 통상 대출금리(연 ${defaultLoanRatePct}%)보다 낮아, 대출 활용 시 역레버리지가 발생합니다. 무차입 기준 수익률을 표기합니다.`
      : null;

    let wacc: number | null = null;
    const rawDebtRatio = purchasePriceKrw > 0 ? (loanKrw + depositKrw) / purchasePriceKrw : 0;
    const debtRatio = Math.min(Math.max(rawDebtRatio, 0), 1);
    const equityRatio = Math.max(1 - debtRatio, 0);
    if (purchasePriceKrw > 0) {
      wacc = calculateWACC(equityRatio, 0.08, debtRatio, 0.05, 0.22);
    }

    let dcf10Year: DCFOutputs | null = null;
    if (purchasePriceKrw > 0 && noiBase > 0 && wacc !== null) {
      const exitCapRate = capRate ? (capRate.base + 0.5) / 100 : 0.045;
      dcf10Year = generateDCFSensitivity({
        purchasePriceKrw,
        initialNoiKrw: noiBase,
        holdYears: 10,
        rentGrowthRate: rentGrowth,
        baseExitCapRate: exitCapRate,
        baseDiscountRate: wacc,
      });
    }

    // PPTX A23 전용: 한국식 표면 임대수익률
    const denominatorForYield = purchasePriceKrw - depositKrw;
    const grossYieldOnEquity = (denominatorForYield > 0 && annualGross > 0)
      ? parseFloat(((annualGross / denominatorForYield) * 100).toFixed(2))
      : null;
    const stabilizedAnnualGross = vacancyRate > 0 && vacancyRate < 1
      ? annualGross / (1 - vacancyRate)
      : annualGross;
    const grossYieldStabilized = (denominatorForYield > 0 && stabilizedAnnualGross > 0 && vacancyRate > 0)
      ? parseFloat(((stabilizedAnnualGross / denominatorForYield) * 100).toFixed(2))
      : null;
    const annualRentBil = annualGross / 1e8;

    return {
      posture: 'income',
      annualNoi: { best: Math.round(noiBest), base: Math.round(noiBase), worst: Math.round(noiWorst) },
      capRate,
      irr5Year,
      pricePerSqm,
      pricePerPyeong,
      landValueRatio,
      landValueRatioNote,
      yieldOnCost,
      totalDepositBil,
      loanAmountBil,
      equityRequired,
      leveragedYield,
      dcf10Year,
      wacc,
      totalAcquisitionCostBil,
      acquisitionTaxBil,
      brokerFeeBil,
      negativeLeverage: isNegativeLeverage,
      negativeLeverageWarning,
      opexSource: (inputs.opexRatioPct != null || (inputs.mgmtFeeTotalManwon ?? 0) > 0) ? 'user' : 'assumed',
      disclaimer: 'AI 추정값 (참고용). 실제 수익은 임대차 조건·공실률·세금에 따라 상이합니다.',
      isBasicMode: inputs.isBasicMode,
      grossYieldOnEquity,
      grossYieldStabilized,
      annualRentBil,
      noiBaseKrw: Math.round(noiBase),
      opexPct: annualGross > 0 ? parseFloat(((effectiveOpex / annualGross) * 100).toFixed(1)) : null,
      vacancyReservePct: vacancyRatePct,
      depositKrw,
    };
  }

  formatMarkdown(f: FinancialOutputs, grade?: string): string {
    const bil = (n: number) => `약 ${(n / 100_000_000).toFixed(1)}억 원`;
    const pct = (n: number) => `${n.toFixed(1)}%`;
    const rows: string[] = [];

    if (f.annualNoi.base > 0) rows.push(`| **연 순영업소득(남는 돈 NOI)** | ${bil(f.annualNoi.worst)}~**${bil(f.annualNoi.best)}** | 운영비 차감 후 실질 순수익 |`);
    if (f.capRate) {
      // 운영비 자료가 없으면 AI 가정 운영비 기준임을 명시 (QA-DUP-01 / QA-BASIS-01 해소)
      const capLabel = f.opexSource === 'user'
        ? '매매가 대비 NOI 기준 구간 추정'
        : 'AI 가정 운영비 기준 구간 추정';
      rows.push(`| **연 수익률 (Cap Rate)** | ${pct(f.capRate.worst)}–**${pct(f.capRate.best)}** | ${capLabel} |`);
    }
    if (f.irr5Year && !f.isBasicMode) rows.push(`| **5년 보유 시 투자수익률(IRR)** | ${pct(f.irr5Year.worst)}–**${pct(f.irr5Year.best)}** | 시나리오 추정, 참고용 |`);
    if (f.yieldOnCost !== null) rows.push(`| **총 수익률(Gross Yield)** | **${pct(f.yieldOnCost)}** | 연 임대수입/매매가 (운영비 미차감) |`);
    if (f.pricePerPyeong !== null) rows.push(`| **평당 매매가** | **${f.pricePerPyeong.toLocaleString()}원/평** | 참고용 |`);
    if (f.landValueRatio !== null) rows.push(`| **토지 평가액 비중** | **${f.landValueRatio}%** | 높을수록 원금 하방 경직성 확보 |`);
    if (f.totalDepositBil !== null) rows.push(`| **임대 보증금 합계** | **${f.totalDepositBil}억 원** | 중개인 제공 |`);
    if (f.loanAmountBil !== null) rows.push(`| **선순위 대출 잔액** | **${f.loanAmountBil}억 원** | 중개인 제공 |`);
    if (f.totalAcquisitionCostBil !== null) rows.push(`| **총취득원가** | **약 ${f.totalAcquisitionCostBil}억 원** | 매매가 + 취득세(4.6%) + 중개보수(0.9%) |`);
    if (f.equityRequired !== null) rows.push(`| **실투자금(취득비용 포함)** | **약 ${f.equityRequired}억 원** | 총취득원가 - 보증금 - 대출금 |`);
    if (f.wacc !== null && !f.isBasicMode) rows.push(`| **추정 자본비용(WACC)** | **${pct(f.wacc * 100)}** | LTV 및 금리 반영 |`);
    if (f.dcf10Year && !f.isBasicMode) rows.push(`| **10년 현금흐름 현재가치(NPV)** | **${f.dcf10Year.npvBase > 0 ? '+' : ''}${bil(f.dcf10Year.npvBase)}** | 기준 시나리오 |`);
    if (f.leveragedYield !== null && !f.isBasicMode) {
      const roeLabel = f.loanAmountBil ? '대출 활용 시 연 수익률' : '무차입 기준 연 수익률';
      rows.push(`| **자기자본수익률(Leveraged Yield)** | **${f.leveragedYield}%** | ${roeLabel} |`);
    }

    if (rows.length === 0) return '';

    let markdown = `### 수익 지표 (AI 추정)
| 항목 | 추정값 | 비고 |
|------|--------|------|
${rows.join('\n')}

> ⚠️ **면책**: ${f.disclaimer}`;

    if (grade === 'B' && f.dcf10Year) {
      f.dcf10Year = undefined as any;
      markdown += '\n\n> ⚠️ **B등급 데이터**: DCF 분석은 A등급 이상에서 제공됩니다. 데이터를 보강하여 등급을 높여주세요.';
    }
    if (grade === 'C' || grade === 'D') {
      markdown = markdown.replace(/\|.*총수익률.*\|.*\|.*\|\n?/g, '');
      markdown += '\n\n> ⚠️ **C등급 데이터**: 총수익률 분석은 B등급 이상에서 제공됩니다.';
    }

    return markdown;
  }
}

// ── 2. Development Strategy (개발형) ──
class DevelopmentFinancialStrategy implements PostureFinancialStrategy {
  calculate(inputs: FinancialInputs): FinancialOutputs {
    const purchasePrice = inputs.purchasePriceKrw || 0;
    const platArea = inputs.platAreaSqm || 0;
    const platPyeong = sqmToPyeong(platArea);

    // 중개인 제시 토지평당가(만원/평)가 있으면 매매가/대지면적 역산값보다 우선 (Rule 34)
    const brokerLandPrice = Number(inputs.brokerLandPricePerPyeongManwon) > 0 ? Math.round(Number(inputs.brokerLandPricePerPyeongManwon)) : null;
    const landPricePerPyeong = brokerLandPrice ?? ((purchasePrice > 0 && platPyeong > 0)
      ? Math.round((purchasePrice / 10000) / platPyeong)
      : null);

    const constCostPerPyeong = inputs.constructionCostPerPyeong
      ?? ((ASSUMPTIONS.constructionCostPerPyeong.value ?? 12_000_000) / 10000); 
    const targetGrossPyeong = inputs.targetGrossAreaPyeong ?? (platPyeong > 0 ? platPyeong * 4 : 500); 
    const estConstructionCostKrw = targetGrossPyeong * constCostPerPyeong * 10000;
    const contingencyRate = ASSUMPTIONS.devContingencyRate.value ?? 0.05;
    const otherProjectCostKrw = (purchasePrice + estConstructionCostKrw) * contingencyRate; 
    const totalProjectCostKrw = purchasePrice + estConstructionCostKrw + otherProjectCostKrw;
    const totalProjectCostBil = totalProjectCostKrw > 0 ? parseFloat((totalProjectCostKrw / 1e8).toFixed(1)) : null;

    // D2(Rule 34): 분양가·공사비는 중개인이 입력한 값만으로 수익률을 산출한다.
    // 구 기본값(분양가 = 토지평단가×1.4 또는 3,500만/평, 공사비 1,200만/평)으로 계산한 개발이익률은 날조 수치(예: 201.4%)였다.
    const brokerSalesPricePerPyeong = Number(inputs.expectedSalesPricePerPyeong) > 0 ? Number(inputs.expectedSalesPricePerPyeong) : null;
    const brokerConstCostPerPyeong = Number(inputs.constructionCostPerPyeong) > 0 ? Number(inputs.constructionCostPerPyeong) : null;
    const expectedSalesRevenueKrw = brokerSalesPricePerPyeong != null ? targetGrossPyeong * brokerSalesPricePerPyeong * 10000 : 0;
    const expectedSalesRevenueBil = expectedSalesRevenueKrw > 0 ? parseFloat((expectedSalesRevenueKrw / 1e8).toFixed(1)) : null;

    // Hold 모드 분기(D-DEV-1): 신축 후 stackingPlan(또는 holdMonthlyRentManwon) 임대수익이 있을 때만 보유형 연 수익률 산출 (현황 floor_leases 명도 대상 월세 제외)
    const devSpec = (inputs as any).developmentSpec as Record<string, any> | undefined;
    const holdMonthlyRentManwon = devSpec !== undefined
      ? (resolveDevHoldMonthlyRentManwon(devSpec) ?? 0)
      : ((inputs as any).floor_leases !== undefined ? 0 : (inputs.devHoldMonthlyRentManwon ?? 0));
    const holdAnnualRentKrw = holdMonthlyRentManwon * 12 * 10000;
    // 보유형 수익률은 총사업비(공사비 포함) 분모 — 공사비 미입력이면 기본 단가 추정으로 수익률을 만들지 않는다 (D2)
    const devHoldYieldPct = (brokerConstCostPerPyeong != null && holdAnnualRentKrw > 0 && totalProjectCostKrw > 0)
      ? parseFloat(((holdAnnualRentKrw / totalProjectCostKrw) * 100).toFixed(2))
      : null;

    // 분양형 개발수익률(총사업비 대비) — 분양가·공사비가 모두 입력된 경우에만 산출 (D2)
    const saleProfitMarginPct = (brokerSalesPricePerPyeong != null && brokerConstCostPerPyeong != null && totalProjectCostKrw > 0 && expectedSalesRevenueKrw > 0)
      ? parseFloat((((expectedSalesRevenueKrw - totalProjectCostKrw) / totalProjectCostKrw) * 100).toFixed(1))
      : null;

    // devProfitMarginPct: hold 모드면 hold 수익률 우선, 아니면 분양 이익률
    const devProfitMarginPct = devHoldYieldPct ?? saleProfitMarginPct;

    const landCostRatioPct = (totalProjectCostKrw > 0 && purchasePrice > 0)
      ? parseFloat(((purchasePrice / totalProjectCostKrw) * 100).toFixed(1))
      : null;

    const pricePerSqm = (purchasePrice > 0 && inputs.totalAreaSqm && inputs.totalAreaSqm > 0)
      ? Math.round(purchasePrice / inputs.totalAreaSqm) : null;
    const pricePerPyeong = pricePerSqm ? Math.round(pricePerSqm * SQM_RATIO) : null;

    const loanKrw = (inputs.loanAmountManwon ?? 0) * 10000;
    const loanAmountBil = loanKrw > 0 ? parseFloat((loanKrw / 1e8).toFixed(1)) : null;
    const equityKrw = purchasePrice - loanKrw;
    const equityRequired = equityKrw > 0 ? parseFloat((equityKrw / 1e8).toFixed(1)) : null;

    const regulationExpiry = ASSUMPTIONS.regulationExpiry.value ?? '2028-05-18';
    const regDays = Math.max(0, Math.ceil((new Date(regulationExpiry).getTime() - Date.now()) / (1000 * 60 * 60 * 24)));

    return {
      posture: 'development',
      annualNoi: { best: 0, base: 0, worst: 0 },
      capRate: null,
      irr5Year: null,
      pricePerSqm,
      pricePerPyeong,
      landValueRatio: null,
      landValueRatioNote: devHoldYieldPct ? "개발형(보유형) — 연 임대수익률 기준 분석 적용" : "개발형 자산 — 사업수지(개발이익률) 분석 적용",
      yieldOnCost: null,
      totalDepositBil: null,
      loanAmountBil,
      equityRequired,
      leveragedYield: null,
      dcf10Year: null,
      wacc: null,
      estConstructionCostBil: parseFloat((estConstructionCostKrw / 1e8).toFixed(1)),
      totalProjectCostBil,
      expectedSalesRevenueBil,
      devProfitMarginPct,
      devHoldYieldPct,
      landPricePerPyeong,
      landCostRatioPct,
      regulationExpiry,
      regulationDaysLeft: regDays,
      disclaimer: devHoldYieldPct
        ? 'AI 보유형 개발 수익률 추정값 (참고용). 임대료·공사비·인허가 변동에 따라 상이할 수 있습니다.'
        : 'AI 개발 사업수지 추정값 (참고용). 공사비·인허가·분양가 변동에 따라 상이할 수 있습니다.',
      grossYieldOnEquity: null,
      grossYieldStabilized: null,
      annualRentBil: null,
    };
  }

  formatMarkdown(f: FinancialOutputs): string {
    const rows: string[] = [];
    if (f.landPricePerPyeong != null) rows.push(`| **토지 평당가** | **${f.landPricePerPyeong.toLocaleString()}만원/평** | 대지면적 기준 |`);
    if (f.totalProjectCostBil != null) rows.push(`| **총 사업비 추정** | **약 ${f.totalProjectCostBil}억 원** | 토지비 + 공사비(평당 1,200만) + 기타비용 |`);
    if (f.expectedSalesRevenueBil != null) rows.push(`| **예상 분양/매각 수입** | **약 ${f.expectedSalesRevenueBil}억 원** | 목표 연면적 기준 |`);
    if (f.devProfitMarginPct != null) rows.push(`| **개발수익률(총사업비 대비)** | **${f.devProfitMarginPct}%** | 중개인 입력 분양가·공사비 기준 |`);
    if (f.landCostRatioPct != null) rows.push(`| **토지비 비중** | **${f.landCostRatioPct}%** | 총 사업비 내 비중 |`);
    if (f.equityRequired != null) rows.push(`| **토지 매입 실투자금(자기자본)** | **약 ${f.equityRequired}억 원** | 브릿지 대출 제외 초기자금 |`);
    if (f.regulationExpiry != null) rows.push(`| **한시 규제완화 기한** | **${f.regulationExpiry} (잔여 ${f.regulationDaysLeft}일)** | 서울시 소규모 신축 완화 |`);

    if (rows.length === 0) return '';

    return `### 개발 사업수지 지표 (AI 추정)
| 항목 | 추정값 | 비고 |
|------|--------|------|
${rows.join('\n')}

> ⚠️ **면책**: ${f.disclaimer}`;
  }
}

// ── 3. Operating Strategy (운영형) ──
class OperatingFinancialStrategy implements PostureFinancialStrategy {
  calculate(inputs: FinancialInputs): FinancialOutputs {
    const purchasePrice = inputs.purchasePriceKrw || 0;
    const annualRevenue = inputs.annualRevenueKrw ?? ((inputs.monthlyRentKrw ?? 0) * 12);
    // Rule 34: GOP 마진·GOP 는 중개인 제시값(gopMarginPct / gopKrw)만 사용한다.
    // 구 기본 마진 35% 가정은 중개인 38% 와 충돌해 히어로카드에 영속되었다 → 제거 (미입력이면 null → 호출부 '-' 또는 행 생략).
    const brokerGopMarginPct = Number(inputs.gopMarginPct) > 0 ? Number(inputs.gopMarginPct) : null;
    const brokerGopKrw = Number(inputs.gopKrw) > 0 ? Number(inputs.gopKrw) : null;
    const annualGopKrw = brokerGopKrw ?? (brokerGopMarginPct != null && annualRevenue > 0 ? annualRevenue * brokerGopMarginPct / 100 : 0);
    const annualGopBil = annualGopKrw > 0 ? parseFloat((annualGopKrw / 1e8).toFixed(1)) : null;
    const gopMarginPct = brokerGopMarginPct
      ?? (brokerGopKrw != null && annualRevenue > 0 ? parseFloat(((brokerGopKrw / annualRevenue) * 100).toFixed(1)) : null);

    const gopCapRatePct = (purchasePrice > 0 && annualGopKrw > 0)
      ? parseFloat(((annualGopKrw / purchasePrice) * 100).toFixed(2))
      : null;

    const adrKrw = inputs.adrKrw ?? null;
    const occPct = inputs.occPct ?? null;
    // RevPAR: 중개인 제시값 우선(충돌하는 두 숫자 동시 표기 금지), 없으면 ADR×OCC 결정론 파생
    const revparKrw = Number(inputs.revparKrw) > 0
      ? Math.round(Number(inputs.revparKrw))
      : ((adrKrw && occPct) ? Math.round(adrKrw * (occPct / 100)) : null);

    const pricePerSqm = (purchasePrice > 0 && inputs.totalAreaSqm && inputs.totalAreaSqm > 0)
      ? Math.round(purchasePrice / inputs.totalAreaSqm) : null;
    const pricePerPyeong = pricePerSqm ? Math.round(pricePerSqm * SQM_RATIO) : null;

    const loanKrw = (inputs.loanAmountManwon ?? 0) * 10000;
    const loanAmountBil = loanKrw > 0 ? parseFloat((loanKrw / 1e8).toFixed(1)) : null;
    const equityKrw = purchasePrice - loanKrw;
    const equityRequired = equityKrw > 0 ? parseFloat((equityKrw / 1e8).toFixed(1)) : null;

    return {
      posture: 'operating',
      annualNoi: { best: Math.round(annualGopKrw * 1.1), base: Math.round(annualGopKrw), worst: Math.round(annualGopKrw * 0.9) },
      capRate: gopCapRatePct ? { best: gopCapRatePct * 1.1, base: gopCapRatePct, worst: gopCapRatePct * 0.9 } : null,
      irr5Year: null,
      pricePerSqm,
      pricePerPyeong,
      landValueRatio: null,
      landValueRatioNote: "운영형 자산 — GOP 및 객단가/가동률 분석 적용",
      yieldOnCost: null,
      totalDepositBil: null,
      loanAmountBil,
      equityRequired,
      leveragedYield: null,
      dcf10Year: null,
      wacc: null,
      annualGopBil,
      gopMarginPct,
      adrKrw,
      occPct,
      revparKrw,
      gopCapRatePct,
      disclaimer: 'AI 직영 운영 지표 추정값 (참고용). 매출·가동률·운영비에 따라 변동될 수 있습니다.',
      grossYieldOnEquity: null,
      grossYieldStabilized: null,
      annualRentBil: null,
    };
  }

  formatMarkdown(f: FinancialOutputs): string {
    const rows: string[] = [];
    if (f.annualGopBil != null) rows.push(`| **연 실질 영업이익(GOP)** | **약 ${f.annualGopBil}억 원/년** | ${f.gopMarginPct != null ? `총매출의 ${f.gopMarginPct}% 마진 기준` : '중개인 제시 GOP'} |`);
    if (f.gopMarginPct != null) rows.push(`| **GOP 마진율** | **${f.gopMarginPct}%** | 총매출 대비 실질 마진 |`);
    if (f.gopCapRatePct != null) rows.push(`| **GOP 수익률 (GOP Cap Rate)** | **${f.gopCapRatePct}%** | 매매가 대비 직영 영업이익 |`);
    if (f.adrKrw != null) rows.push(`| **객실 단가(ADR)** | **${f.adrKrw.toLocaleString()}원/박** | 실측 또는 인근 평균 |`);
    if (f.occPct != null) rows.push(`| **평균 가동률(OCC)** | **${f.occPct}%** | 연간 평균 투숙률 |`);
    if (f.revparKrw != null) rows.push(`| **객실당 매출(RevPAR)** | **${f.revparKrw.toLocaleString()}원** | ADR × 가동률 |`);
    if (f.pricePerPyeong != null) rows.push(`| **평당 매매가** | **${f.pricePerPyeong.toLocaleString()}원/평** | 참고용 |`);
    if (f.equityRequired != null) rows.push(`| **운영 인수 실투자금(자기자본)** | **약 ${f.equityRequired}억 원** | 시설자금 대출 제외 초기자금 |`);

    if (rows.length === 0) return '';

    return `### 운영 재무 지표 (GOP 기반)
| 항목 | 추정값 | 비고 |
|------|--------|------|
${rows.join('\n')}

> ⚠️ **면책**: ${f.disclaimer}`;
  }
}

// ── 4. OwnerOccupied Strategy (자가사용형) ──
class OwnerOccupiedFinancialStrategy implements PostureFinancialStrategy {
  calculate(inputs: FinancialInputs): FinancialOutputs {
    const purchasePrice = inputs.purchasePriceKrw || 0;
    const totalAreaPyeong = sqmToPyeong(inputs.totalAreaSqm || 0);
    const selfUseAreaPyeong = inputs.selfUseAreaPyeong ?? (totalAreaPyeong > 0 ? totalAreaPyeong : 100);

    // 1. 현재 임차료 지출액 우선 사용 (사용자 입력)
    const currentRentManwon = inputs.currentRentMonthlyManwon
      ?? inputs.currentRentManwon
      ?? inputs.occupancySpec?.currentRentManwon
      ?? inputs.occupancySpec?.currentRentMonthlyManwon;
    const currentRentMonthlyKrw = currentRentManwon ? currentRentManwon * 10000 : null;

    // Rule 34: 임차 대비 절감은 현 임차료(중개인) 또는 입력된 시장임대료로만 산출한다.
    // 구 기본 시장임대료 7만원/평 가정(절감 5.3억·손익분기 43년)은 중개인 값(7.5억/4.2년)과 충돌했다 → 제거.
    const marketRentPerPyeong = Number(inputs.marketRentPerPyeongKrw) > 0 ? Number(inputs.marketRentPerPyeongKrw) : null;
    const virtualAnnualRentKrw: number | null = currentRentMonthlyKrw
      ? currentRentMonthlyKrw * 12
      : (marketRentPerPyeong != null ? marketRentPerPyeong * selfUseAreaPyeong * 12 : null);
    // 잔여층/지하층 임대수입 가산
    const annualRentalIncomeKrw = (inputs.monthlyRentKrw ?? 0) * 12;

    // 대출금: 명시적 입력이 있으면 사용, 미입력 시 0원
    const loanKrw = inputs.loanAmountManwon ? inputs.loanAmountManwon * 10000 : 0;
    const loanRate = ASSUMPTIONS.loanRateDefault.value ?? 0.045;
    const annualDebtServiceKrw = loanKrw * loanRate;
    // 중개인 제시 절감액이 있으면 그 값을 우선 (구조화/원문 메모 명시값)
    const brokerSavingsBil = Number(inputs.brokerAnnualSavingsBil) > 0 ? Number(inputs.brokerAnnualSavingsBil) : null;
    const computedSavingsKrw: number | null = virtualAnnualRentKrw != null
      ? (virtualAnnualRentKrw + annualRentalIncomeKrw) - annualDebtServiceKrw
      : null;
    const ownVsLeaseSavingsKrw: number | null = brokerSavingsBil != null ? brokerSavingsBil * 1e8 : computedSavingsKrw;
    const ownVsLeaseSavingsBil = ownVsLeaseSavingsKrw != null ? parseFloat((ownVsLeaseSavingsKrw / 1e8).toFixed(1)) : null;

    const equityKrw = purchasePrice - loanKrw;
    const equityRequired = equityKrw > 0 ? parseFloat((equityKrw / 1e8).toFixed(1)) : null;
    const brokerBreakevenYears = Number(inputs.brokerBreakevenYears) > 0 ? Number(inputs.brokerBreakevenYears) : null;
    const breakevenYears = brokerBreakevenYears
      ?? ((equityKrw > 0 && ownVsLeaseSavingsKrw != null && ownVsLeaseSavingsKrw > 0)
        ? parseFloat((equityKrw / ownVsLeaseSavingsKrw).toFixed(1))
        : null);

    const monthlyMgmtFeeKrw = (inputs.mgmtFeeTotalManwon ?? 0) * 10000;
    const occupancyCostPerPyeongMonthly = selfUseAreaPyeong > 0
      ? Math.round((annualDebtServiceKrw / 12 + monthlyMgmtFeeKrw) / selfUseAreaPyeong)
      : null;

    const pricePerSqm = (purchasePrice > 0 && inputs.totalAreaSqm && inputs.totalAreaSqm > 0)
      ? Math.round(purchasePrice / inputs.totalAreaSqm) : null;
    const pricePerPyeong = pricePerSqm ? Math.round(pricePerSqm * SQM_RATIO) : null;

    const acqTaxRate = ASSUMPTIONS.acquisitionTaxRate.value ?? 0.046;
    const brokerFeeRate = ASSUMPTIONS.brokerFeeRateMax.value ?? 0.009;
    const acquisitionTaxKrw = purchasePrice * acqTaxRate;
    const brokerFeeKrw = purchasePrice * brokerFeeRate;
    const totalAcquisitionCostKrw = purchasePrice + acquisitionTaxKrw + brokerFeeKrw;
    const totalAcquisitionCostBil = parseFloat((totalAcquisitionCostKrw / 1e8).toFixed(2));
    const acquisitionTaxBil = parseFloat((acquisitionTaxKrw / 1e8).toFixed(2));
    const brokerFeeBil = parseFloat((brokerFeeKrw / 1e8).toFixed(2));
    const loanAmountBil = loanKrw > 0 ? parseFloat((loanKrw / 1e8).toFixed(1)) : null;

    return {
      posture: 'owner_occupied',
      annualNoi: { best: 0, base: 0, worst: 0 },
      capRate: null,
      irr5Year: null,
      pricePerSqm,
      pricePerPyeong,
      landValueRatio: null,
      landValueRatioNote: "자가사용형 자산 — 사옥 실입주 임차 대비 절감액 분석 적용",
      yieldOnCost: null,
      totalDepositBil: null,
      totalAcquisitionCostBil,
      acquisitionTaxBil,
      brokerFeeBil,
      loanAmountBil,
      equityRequired,
      leveragedYield: null,
      dcf10Year: null,
      wacc: null,
      ownVsLeaseSavingsBil,
      breakevenYears,
      occupancyCostPerPyeongMonthly,
      disclaimer: 'AI 사옥용 비용비교 추정값 (참고용). 시장 임대료 및 금융 조건에 따라 상이할 수 있습니다.',
      grossYieldOnEquity: null,
      grossYieldStabilized: null,
      annualRentBil: null,
    };
  }

  formatMarkdown(f: FinancialOutputs): string {
    const rows: string[] = [];
    if (f.ownVsLeaseSavingsBil != null) rows.push(`| **임차 대비 연 절감액** | **약 ${f.ownVsLeaseSavingsBil}억 원/년** | 시설자금 대출이자 차감 후 순절감 |`);
    if (f.breakevenYears != null) rows.push(`| **자가전환 손익분기** | **약 ${f.breakevenYears}년** | 임대료 절감으로 초기자본 회수 |`);
    if (f.occupancyCostPerPyeongMonthly != null) rows.push(`| **실사용 평당 점유비용** | **월 ${f.occupancyCostPerPyeongMonthly.toLocaleString()}원/평** | 금융비용 + 관리비 합산 |`);
    if (f.pricePerPyeong != null) rows.push(`| **연면적 평당 매매가** | **${f.pricePerPyeong.toLocaleString()}원/평** | 사옥 자산가치 |`);
    if (f.initialCashWithCostsBil != null) {
      rows.push(`| **초기 필요 자기자본(취득부대비 포함)** | **약 ${f.initialCashWithCostsBil}억 원** | 시설자금(LTV ${f.assumedLtvPct ?? 60}%) 제외 + 취득세·부대비 5.5% |`);
    } else if (f.equityRequired != null) {
      rows.push(`| **사옥 매입 실투자금(자기자본)** | **약 ${f.equityRequired}억 원** | 시설자금 대출 제외 초기자금 |`);
    }

    if (rows.length === 0) return '';

    return `### 자가사용 비용 비교 지표 (AI 추정)
| 항목 | 추정값 | 비고 |
|------|--------|------|
${rows.join('\n')}

> ⚠️ **면책**: ${f.disclaimer}`;
  }
}

// ── 5. Trading Strategy (단기매매형) ──
class TradingFinancialStrategy implements PostureFinancialStrategy {
  calculate(inputs: FinancialInputs): FinancialOutputs {
    const purchasePrice = inputs.purchasePriceKrw || 0;

    const pricePerSqm = (purchasePrice > 0 && inputs.totalAreaSqm && inputs.totalAreaSqm > 0)
      ? Math.round(purchasePrice / inputs.totalAreaSqm) : null;
    const pricePerPyeong = pricePerSqm ? Math.round(pricePerSqm * SQM_RATIO) : null;

    const hasExplicitComp =
      typeof inputs.comparablePricePerPyeongKrw === 'number' &&
      Number.isFinite(inputs.comparablePricePerPyeongKrw) &&
      inputs.comparablePricePerPyeongKrw > 0;
    const comparablePricePerPyeong = hasExplicitComp
      ? Math.round(inputs.comparablePricePerPyeongKrw! / 10000)
      : null;

    const explicitMarketDiscount =
      typeof inputs.marketDiscountPct === 'number' && Number.isFinite(inputs.marketDiscountPct)
        ? parseFloat(inputs.marketDiscountPct.toFixed(1))
        : null;

    const marketDiscountPct = explicitMarketDiscount
      ?? ((pricePerPyeong && comparablePricePerPyeong && comparablePricePerPyeong > 0)
        ? parseFloat((((comparablePricePerPyeong * 10000 - pricePerPyeong) / (comparablePricePerPyeong * 10000)) * 100).toFixed(1))
        : null);

    const hasExplicitTargetExit =
      typeof inputs.targetExitPriceKrw === 'number' &&
      Number.isFinite(inputs.targetExitPriceKrw) &&
      inputs.targetExitPriceKrw > 0;
    const targetExitPrice = hasExplicitTargetExit ? inputs.targetExitPriceKrw! : null;
    const targetCapitalGainKrw = targetExitPrice !== null && purchasePrice > 0 ? targetExitPrice - purchasePrice : 0;
    const targetCapitalGainBil = (targetExitPrice !== null && targetCapitalGainKrw > 0)
      ? parseFloat((targetCapitalGainKrw / 1e8).toFixed(1))
      : null;

    const loanKrw = (inputs.loanAmountManwon ?? 0) * 10000;
    const equityKrw = purchasePrice - loanKrw;
    const targetHprPct = (targetExitPrice !== null && equityKrw > 0 && targetCapitalGainKrw > 0)
      ? parseFloat(((targetCapitalGainKrw / equityKrw) * 100).toFixed(1))
      : null;

    const loanAmountBil = loanKrw > 0 ? parseFloat((loanKrw / 1e8).toFixed(1)) : null;
    const equityRequired = equityKrw > 0 ? parseFloat((equityKrw / 1e8).toFixed(1)) : null;

    const hasGroundedTradingInputs = marketDiscountPct !== null || targetCapitalGainBil !== null;
    const tradingMissingNote = '실거래 비교사례·목표 매각가 입력 시 산출';

    return {
      posture: 'trading',
      annualNoi: { best: 0, base: 0, worst: 0 },
      capRate: null,
      irr5Year: null,
      pricePerSqm,
      pricePerPyeong,
      landValueRatio: null,
      landValueRatioNote: hasGroundedTradingInputs
        ? "단기매매형 자산 — 비교사례 및 마켓 갭(할인율) 분석 적용"
        : tradingMissingNote,
      yieldOnCost: null,
      totalDepositBil: null,
      loanAmountBil,
      equityRequired,
      leveragedYield: null,
      dcf10Year: null,
      wacc: null,
      marketDiscountPct,
      targetHprPct,
      targetCapitalGainBil,
      disclaimer: hasGroundedTradingInputs
        ? 'AI 매매 시세차익 추정값 (참고용). 부동산 시장 주기 및 거래 시점에 따라 상이할 수 있습니다.'
        : `${tradingMissingNote}. 부동산 시장 주기 및 거래 시점에 따라 상이할 수 있습니다.`,
      grossYieldOnEquity: null,
      grossYieldStabilized: null,
      annualRentBil: null,
    };
  }

  formatMarkdown(f: FinancialOutputs): string {
    const rows: string[] = [];
    const hasAnyMetric =
      f.pricePerPyeong != null ||
      f.marketDiscountPct != null ||
      f.targetCapitalGainBil != null ||
      f.targetHprPct != null ||
      f.equityRequired != null;
    if (!hasAnyMetric) return '';

    if (f.pricePerPyeong != null) rows.push(`| **평당 매매 희망가** | **${f.pricePerPyeong.toLocaleString()}원/평** | 희망가 기준 |`);
    if (f.marketDiscountPct != null) {
      rows.push(`| **인근 시세 대비 할인율(저평가 갭)** | **${f.marketDiscountPct}%** | 주변 거래사례 대비 |`);
    }
    if (f.targetCapitalGainBil != null) {
      rows.push(`| **목표 시세차익** | **약 ${f.targetCapitalGainBil}억 원** | 목표 매각가 기준 |`);
    }
    if (f.targetHprPct != null) rows.push(`| **자기자본 수익률(HPR)** | **${f.targetHprPct}%** | 보유기간 총수익률 |`);
    if (f.marketDiscountPct == null && f.targetCapitalGainBil == null) {
      rows.push(`| **비교사례·목표차익** | 확인 필요 | 실거래 비교사례·목표 매각가 입력 시 산출 |`);
    }
    if (f.equityRequired != null) rows.push(`| **필요 실투자금(자기자본)** | **약 ${f.equityRequired}억 원** | 초기 투입 자금 |`);

    if (rows.length === 0) return '';

    return `### 매매 시세 분석 지표 (AI 추정)
| 항목 | 추정값 | 비고 |
|------|--------|------|
${rows.join('\n')}

> ⚠️ **면책**: ${f.disclaimer}`;
  }
}

// ── 전략 레지스트리 ──
const STRATEGIES: Record<InvestmentPosture, PostureFinancialStrategy> = {
  income: new IncomeFinancialStrategy(),
  development: new DevelopmentFinancialStrategy(),
  operating: new OperatingFinancialStrategy(),
  owner_occupied: new OwnerOccupiedFinancialStrategy(),
  trading: new TradingFinancialStrategy(),
};

/**
 * 포스처별 고급 재무 지표를 계산합니다. (domain im-core 위임)
 */
export function calculateFinancials(inputs: FinancialInputs): FinancialOutputs {
  if (inputs.posture === 'development') {
    const devSpec = (inputs as any).developmentSpec as Record<string, any> | undefined;
    const resolvedHold = devSpec !== undefined
      ? resolveDevHoldMonthlyRentManwon(devSpec)
      : ((inputs as any).floor_leases !== undefined ? undefined : inputs.devHoldMonthlyRentManwon);
    const out = domainCalculateFinancials({
      ...inputs,
      devHoldMonthlyRentManwon: resolvedHold,
    });
    if (out.devProfitMarginPct == null && out.devHoldYieldPct != null) {
      out.devProfitMarginPct = out.devHoldYieldPct;
    }
    return out;
  }
  return domainCalculateFinancials(inputs);
}

/**
 * 재무 지표를 IM 섹션용 마크다운 테이블로 포맷합니다.
 */
export function formatFinancialsMarkdown(f: FinancialOutputs, grade?: string): string {
  const posture = f.posture ?? 'income';
  const strategy = STRATEGIES[posture] ?? STRATEGIES.income;
  return strategy.formatMarkdown(f, grade);
}

/**
 * Income 포스처 전용 간편 계산기
 */
export function calculateIncomeFinancials(args: {
  askingPriceKrw: number;
  monthlyRentTotalKrw: number;
  opexKrw?: number | null;
  loanRatePct?: number;
  totalDepositKrw?: number;
  loanAmountKrw?: number;
}) {
  const res = calculateFinancials({
    posture: 'income',
    purchasePriceKrw: args.askingPriceKrw,
    monthlyRentKrw: args.monthlyRentTotalKrw,
    totalDepositManwon: args.totalDepositKrw ? Math.round(args.totalDepositKrw / 10000) : undefined,
    loanAmountManwon: args.loanAmountKrw ? Math.round(args.loanAmountKrw / 10000) : undefined,
  });
  return {
    ...res,
    noiKrw: args.opexKrw === null ? null : (res.annualNoi?.base ?? null),
    capRateNetPct: args.opexKrw === null ? null : (res.capRate?.base ?? null),
  };
}

/**
 * Development 포스처 전용 간편 계산기
 */
export function calculateDevelopmentFinancials(args: {
  landAreaSqm: number;
  askingPriceKrw: number;
  targetFarPct: number | null;
  targetBcrPct?: number;
}) {
  if (args.targetFarPct === null) {
    return {
      targetGrossAreaPyung: null,
      estConstructionCostBil: null,
      totalProjectCostBil: null,
      targetFarPct: null,
      regulationExpiry: null,
      regulationDaysLeft: null,
    };
  }
  const landPyung = sqmToPyeong(args.landAreaSqm);
  const targetGrossAreaPyeong = Math.round(landPyung * (args.targetFarPct / 100));
  const res = calculateFinancials({
    posture: 'development',
    purchasePriceKrw: args.askingPriceKrw,
    platAreaSqm: args.landAreaSqm,
    targetGrossAreaPyeong,
  });
  return {
    ...res,
    targetFarPct: args.targetFarPct,
    targetGrossAreaPyung: targetGrossAreaPyeong,
    estConstructionCostBil: res.estConstructionCostBil,
  };
}

/**
 * OwnerOccupied 포스처 전용 간편 계산기
 */
export function calculateOwnerOccupiedFinancials(args: {
  askingPriceKrw: number;
  totalGrossAreaPyung: number;
  loanRatePct?: number;
  loanAmountKrw?: number;
  mgmtFeeTotalKrw?: number;
}) {
  const loanManwon = args.loanAmountKrw
    ? Math.round(args.loanAmountKrw / 10000)
    : Math.round((args.askingPriceKrw * 0.6) / 10000);
  return calculateFinancials({
    posture: 'owner_occupied',
    purchasePriceKrw: args.askingPriceKrw,
    totalAreaSqm: pyeongToSqm(args.totalGrossAreaPyung),
    selfUseAreaPyeong: args.totalGrossAreaPyung,
    loanAmountManwon: loanManwon,
    mgmtFeeTotalManwon: args.mgmtFeeTotalKrw ? Math.round(args.mgmtFeeTotalKrw / 10000) : 300,
  });
}

/**
 * Trading 포스처 전용 간편 계산기
 */
export function calculateTradingFinancials(args: {
  askingPriceKrw: number;
  totalAreaSqm?: number;
  platAreaSqm?: number;
  comparablePricePerPyeongKrw?: number;
  comparableLandPricePerPyeongKrw?: number;
  targetExitPriceKrw?: number;
  manualComps?: {
    comparablePricePerPyeongKrw?: number;
    comparableLandPricePerPyeongKrw?: number;
    targetExitPriceKrw?: number;
    totalAreaSqm?: number;
    platAreaSqm?: number;
  } | any;
}) {
  const derivedCompLandKrw = (() => {
    if (typeof args.comparableLandPricePerPyeongKrw === 'number' && args.comparableLandPricePerPyeongKrw > 0) {
      return args.comparableLandPricePerPyeongKrw;
    }
    if (Array.isArray(args.manualComps) && args.manualComps.length > 0) {
      const vals = args.manualComps
        .map((c: any) => Number(c?.pricePerPyeongManwon ?? c?.land_price_per_pyeong_manwon ?? 0) * 10_000)
        .filter((v: number) => Number.isFinite(v) && v > 0);
      if (vals.length > 0) {
        return Math.round(vals.reduce((a: number, b: number) => a + b, 0) / vals.length);
      }
    }
    return args.manualComps?.comparableLandPricePerPyeongKrw;
  })();
  const compPricePerPyeong =
    args.comparablePricePerPyeongKrw ?? args.manualComps?.comparablePricePerPyeongKrw;
  const targetExitPriceKrw =
    args.targetExitPriceKrw ?? args.manualComps?.targetExitPriceKrw;
  const totalAreaSqm =
    args.totalAreaSqm ?? args.manualComps?.totalAreaSqm;
  const platAreaSqm =
    args.platAreaSqm ?? args.manualComps?.platAreaSqm;

  const hasCompInput =
    (typeof derivedCompLandKrw === 'number' && derivedCompLandKrw > 0) ||
    (typeof compPricePerPyeong === 'number' && compPricePerPyeong > 0) ||
    (typeof targetExitPriceKrw === 'number' && targetExitPriceKrw > 0);

  if (!args.manualComps && !hasCompInput) {
    return {
      marketDiscountPct: null,
      targetExitPriceBil: null,
      targetCapitalGainBil: null,
      expectedReturnPct: null,
      expectedHprPct: null,
      note: '실거래 비교사례·목표 매각가 입력 시 산출',
    };
  }
  const res = calculateFinancials({
    posture: 'trading',
    purchasePriceKrw: args.askingPriceKrw,
    totalAreaSqm,
    platAreaSqm,
    comparablePricePerPyeongKrw: compPricePerPyeong,
    comparableLandPricePerPyeongKrw: derivedCompLandKrw,
    targetExitPriceKrw,
  });
  return {
    ...res,
    targetExitPriceBil: res.targetCapitalGainBil,
    expectedReturnPct: res.targetHprPct,
    expectedHprPct: res.targetHprPct,
    note:
      res.marketDiscountPct == null && res.targetCapitalGainBil == null
        ? '실거래 비교사례·목표 매각가 입력 시 산출'
        : undefined,
  };
}

