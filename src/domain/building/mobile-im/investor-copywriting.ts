/**
 * @file investor-copywriting.ts
 * @description 기관 및 전문 투자자 표준 포스처별 투자 포인트 및 카피라이팅 블록 생성기
 */

import type { InvestmentPosture } from "@/domain/ontology";
import type { FinancialOutputs } from "./financials";

export interface InvestorCopyBlock {
  /** 한줄 헤드라인 (예: "강남 이면 역세권, 인근 대비 가격 경쟁력 확보 메디컬빌딩") */
  headline: string;
  /** 3대 투자 포인트 — 불릿 3줄 */
  investmentPoints: [string, string, string];
  /** 핵심 리스크 및 대응 방안 1줄 (주요 검토사항: 명도, 공실, 노후도) */
  keyRisk: string;
  /** 실투자금 & 월 순수익 요약 */
  cashFlowSummary?: {
    totalInvestment: string;  // "실투자금(자기자본) 약 30억"
    monthlyCashFlow: string;  // "월 순수입 약 1,070만원"
    annualReturn: string;     // "자기자본수익률 4.28%"
  };
}

export interface InvestorCopyParams {
  posture: InvestmentPosture;
  areaSignal?: string;
  assetType?: string;
  priceBand?: string;
  financials?: FinancialOutputs | null;
  buildingAge?: number;
  vacancyPct?: number;
  zoningDistrict?: string;
  landValueRatio?: number | null;
}

/**
 * D56 표준 기관용 섹션 타이틀 매핑 (Rule 1 & Rule 2 준수)
 */
export const D56_INSTITUTIONAL_SECTION_TITLES: Record<string, string> = {
  property_overview: '부동산 개요 및 물리적 현황',
  location_access: '입지 여건 및 상권 분석',
  lease_status: '임대차 현황 및 현금흐름 분석',
  income_analysis: '투자 구조 및 밸류에이션',
  risk_check: '위험요인 및 반대근거',
  investment_thesis: '투자 핵심 가치제안(Value Proposition)',
  next_steps: '실사사항 및 매입의향 조건',
  // Non-income / 확장 섹션
  occupancy_fit: '사옥 입주 적합성 분석',
  cost_comparison: '자가 사용 vs 임차 비용 비교 분석',
  site_analysis: '개발 부지 조건 및 공법 분석',
  development_feasibility: '개발 사업수지 및 수지분석',
  operation_overview: '운영 자산 현황 및 실적 분석',
  gop_analysis: '실질 영업이익(GOP) 및 손익 분석',
  market_position: '시장 내 자산 위치 및 가격 경쟁력',
  comparable_analysis: '유사 거래사례 및 비교 분석',
  title_rights: '등기사항증명서 권리관계 및 소유구조',
  land_detail: '토지 현황 및 공법상 이용제한',
  comparables: '인근 유사 거래사례 비교',
  decision_snapshot: '핵심 검토요약',
  market_rent_gap: '시장 임대료 격차 분석',
  value_add_plan: '가치개선(Value-add) 계획 및 기대효과',
  stabilized_scenario: '안정화 후 예상 현금흐름 시나리오',
  evidence_status: '자료 확인현황 및 근거',
  checklist: '실사 체크리스트 및 다음 확인사항',
  closing: '면책조항 및 자료 유의사항',
};

/**
 * 섹션 타입 또는 비표준 타이틀을 D56 기관용 표준 타이틀로 변환합니다.
 */
export function getD56InstitutionalSectionTitle(sectionTypeOrTitle: string): string {
  const legacyToD56Map: Record<string, string> = {
    '물건 개요': '부동산 개요 및 물리적 현황',
    '물건개요': '부동산 개요 및 물리적 현황',
    '자산 개요': '부동산 개요 및 물리적 현황',
    '입지 및 상권 분석': '입지 여건 및 상권 분석',
    '입지 및 상권': '입지 여건 및 상권 분석',
    '임대차 및 캐시플로우': '임대차 현황 및 현금흐름 분석',
    '임대 현황': '임대차 현황 및 현금흐름 분석',
    '투자 가치 및 밸류에이션': '투자 구조 및 밸류에이션',
    '수익 분석': '투자 구조 및 밸류에이션',
  };
  return legacyToD56Map[sectionTypeOrTitle] ?? D56_INSTITUTIONAL_SECTION_TITLES[sectionTypeOrTitle] ?? sectionTypeOrTitle;
}

/**
 * 투자 데이터 및 포스처를 기반으로 전문 투자자 관점의 카피라이팅 블록을 생성합니다.
 */
export function generateInvestorCopyBlock(params: InvestorCopyParams): InvestorCopyBlock {
  const {
    posture = 'income',
    areaSignal = '핵심 권역',
    assetType = '상업용 빌딩',
    priceBand = '매각가 협의',
    financials,
    buildingAge,
    vacancyPct,
    zoningDistrict,
    landValueRatio,
  } = params;

  switch (posture) {
    case 'income': {
      const landRatio = landValueRatio ?? financials?.landValueRatio ?? null;
      const leveragedYield = financials?.leveragedYield ?? null;
      const equityReq = financials?.equityRequired ? `약 ${financials.equityRequired}억 원` : '대출 조건 연동';
      const monthlyNet = financials?.annualNoi?.base 
        ? `월 약 ${Math.round(financials.annualNoi.base / 12 / 10000).toLocaleString()}만원` 
        : '안정적 월 임대료';

      // leveragedYield = (NOI − 대출이자) ÷ 순투자금 — 대출 없으면 이자 0
      const roeBasis = (financials?.loanAmountBil ?? 0) > 0 ? '(NOI−이자)÷순투자금' : 'NOI÷순투자금';

      return {
        headline: `${areaSignal} 임대수익형 빌딩 (매도 희망가 ${priceBand})`,
        investmentPoints: [
          landRatio !== null ? `토지 평가액 비중 ${landRatio}% 구조로 대지 가치 기반 하방 경직성 확보` : null,
          `층별 업종 분산을 통한 공실 위험 완화 및 ${monthlyNet} 규모의 월 현금흐름 시현`,
          leveragedYield !== null ? `선순위 담보대출 및 임대보증금 활용 시 자기자본수익률(${roeBasis}) ${leveragedYield}% 산출` : null,
        ].filter(Boolean) as [string, string, string],
        keyRisk: vacancyPct && vacancyPct > 10 
          ? `일부 공실(${vacancyPct}%) 발생 → 층별 임차 업종 재편 및 인테리어 지원금(TI) / 렌트프리(무상임대) 협의를 통한 임대 안정화 추진` 
          : '향후 금리 변동 위험 → 고정금리 조건 비교 및 재계약 시 임대료 인상 조항 점검 권장',
        cashFlowSummary: {
          // Wave 9.3 (b안): 지표마다 산출 기준을 병기 — 실투자금(취득비용 포함) / 순투자금(매매가−보증금−대출)
          totalInvestment: `실투자금(취득비용 포함) ${equityReq}`,
          monthlyCashFlow: `순영업소득(NOI) ${monthlyNet}`,
          annualReturn: leveragedYield !== null ? `자기자본수익률(${roeBasis}) ${leveragedYield}%` : '자기자본수익률 -',
        },
      };
    }

    case 'owner_occupied': {
      const savings = financials?.ownVsLeaseSavingsBil 
        ? `연간 약 ${financials.ownVsLeaseSavingsBil}억 원` 
        : '연간 임차료 지출분';
      const breakeven = financials?.breakevenYears 
        ? `약 ${financials.breakevenYears}년` 
        : '산출 불가 (데이터 부족)';
      void breakeven;

      return {
        headline: `${areaSignal} 법인 단독 사옥 실사용 적합 자산 (사옥 단독 명칭 표기 가능)`,
        investmentPoints: [
          `자가 사옥 전환을 통해 외부 임차료 지출을 절감(${savings})하고 고정 영업 거점 확보`,
          `건물 감가상각비 및 차입 이자비용 손금 산입을 통한 법인 세무 효율화 가능`,
          `사옥 단독 명칭 표기(간판 설치권) 확보 및 향후 유휴 층 임대 병행 운용 가능`,
        ],
        keyRisk: buildingAge && buildingAge > 15 
          ? `건물 연식(${buildingAge}년 경과) → 입주 전 외관 파사드 및 설비 점검·수선 예산 사전 반영 권장` 
          : '기존 임차인 명도 일정 → 매매계약 특약에 잔금 전 명도 완료 일정 명기 권장',
      };
    }

    case 'trading': {
      const discount = financials?.marketDiscountPct 
        ? `인근 대비 ${financials.marketDiscountPct}% 매입 단가 여력` 
        : '인근 실거래 대비 매입 단가 비교 검토';
      const targetGain = financials?.targetCapitalGainBil 
        ? `약 ${financials.targetCapitalGainBil}억 원` 
        : '목표 매각차익 시나리오';
      const hpr = financials?.targetHprPct ? `${financials.targetHprPct}%` : '산출 불가';

      return {
        headline: `${areaSignal} 실거래 비교 기반 가치개선(리모델링·임차재편) 대상 자산`,
        investmentPoints: [
          `인근 유사 실거래 사례 대비 3.3㎡당 단가(${discount}) 기준 매입 안전마진 검토`,
          `외관 파사드 정비 및 핵심 층 임차 업종 재편을 통한 임대수익률 개선 가능`,
          `보유 기간 중 임대 정상화 완료 후 매각 시 ${targetGain}(보유기간 수익률 ${hpr}) 시나리오 검토`,
        ],
        keyRisk: '단기 거래시장 변동 위험 → 매입 직후 공정·임대 일정 관리 및 보수적 차입 비율 유지 권장',
      };
    }

    case 'development': {
      const devProfit = financials?.devProfitMarginPct ? `${financials.devProfitMarginPct}%` : '산출 불가';
      const landPyeong = financials?.landPricePerPyeong 
        ? `3.3㎡당 ${financials.landPricePerPyeong.toLocaleString()}만원` 
        : '대지면적 기준 토지 단가';

      return {
        headline: `${areaSignal} 신축·증축 검토 부지 (${zoningDistrict || '용도지역 공부 확인'})`,
        investmentPoints: [
          `대지 단가(${landPyeong}) 및 전면 접도 여건 기반 신축·리모델링 사업성 검토`,
          `공부상 용도지역 및 건축 한도를 활용한 기준층 전용면적·연면적 효율화 기획 가능`,
          `준공 후 통임대·매각 시 예상 개발 이익률(${devProfit}) 기준 사업수지 시나리오 수립`,
        ],
        keyRisk: '인허가 기간 및 건축 공사비 변동 위험 → 착공 전 도급 단가 확정 및 명도 일정 선행 관리 권장',
      };
    }

    case 'operating': {
      const gopMargin = financials?.gopMarginPct ? `${financials.gopMarginPct}%` : '산출 불가';
      const annualGop = financials?.annualGopBil ? `약 ${financials.annualGopBil}억 원` : '연간 실질 영업이익';
      const revpar = financials?.revparKrw 
        ? `객실당 매출 ${(financials.revparKrw / 10000).toFixed(1)}만원` 
        : '직영 영업 현금흐름';

      return {
        headline: `${areaSignal} 직영 운영 현금흐름 자산 (${revpar})`,
        investmentPoints: [
          `영업 매출 대비 마진율(${gopMargin}) 기준 ${annualGop} 규모의 실질 영업이익 (GOP) 산출`,
          `전문 위탁 운영 또는 직영 원가율 개선을 통한 연 순수익률 (Cap Rate) 제고 여력`,
          `비수기 수요 보완을 위한 저층부 식음·근생 복합 구성을 통한 현금흐름 변동성 완화`,
        ],
        keyRisk: '인건비·에너지 비용 변동 위험 → 설비 효율화 및 표준 운영원가 관리 체계 도입 권장',
      };
    }
  }
}

