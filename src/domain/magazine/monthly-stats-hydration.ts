/**
 * src/domain/magazine/monthly-stats-hydration.ts
 *
 * 월간 뉴스레터 상단 주요 통계 그래픽 2선 — 실거래·임대동향 DB 집계 + 온톨로지 기준 참고치 하이브리드 SSOT
 *
 * 설계 원칙:
 *  1. NL-01 정직성 준수: 미연결 상태에서 임의의 당월 확정 거래건수·공실률을 공공기관 실시간 확정치인 것처럼 위장하지 않는다.
 *  2. 공공 DB(`external_transactions`, `rental_trend_data`, `commercial_district`) 행이 있으면 `sourceMode: 'public_db'` 실측 추이로 승격한다.
 *  3. DB 적재 전이거나 오프라인 환경에서는 `src/domain/ontology/market-defaults.ts` 의 검증된 시장 기준치
 *     (`CAP_RATE_BENCHMARK`, `COMMERCIAL_MORTGAGE`, `CONSTRUCTION_COST_PER_PYUNG`, `ACQUISITION_COSTS`)로
 *     명확히 출처가 표기된 `sourceMode: 'reference_benchmark'` 비교 그래픽 2선을 기본 제공하며, 중개사가 직접 수치를 수정(`broker_custom`)할 수 있다.
 *  4. 클라이언트·서버 공용 순수 모듈 (Node/DB 직접 import 금지).
 */

import {
  ACQUISITION_COSTS,
  CAP_RATE_BENCHMARK,
  COMMERCIAL_MORTGAGE,
  CONSTRUCTION_COST_PER_PYUNG,
  DEVELOPMENT_DEFAULTS,
  DEVELOPMENT_PF,
  OPERATING_DEFAULTS,
} from '@/domain/ontology/market-defaults';
import type { BokMonthlyLoanRatePoint } from '@/lib/external/bok-ecos-api';
import {
  getRegionalCommercialBenchmarks,
} from '@/lib/external/rone-api';
import {
  MONTHLY_REGION_PRESETS,
  normalizeMonthlyRegionKey,
  type MonthlyChartType,
  type MonthlyRegionKey,
} from './monthly-stats-charts';
import type { MonthlyChartSeriesPoint, MonthlyRegionalChart } from './types';
import { classifyCreDealPriceBandKrw } from './price-band-filter';

export type MonthlyChartPairId =
  | 'molit_bok'
  | 'molit_band'
  | 'reb_molit'
  | 'reb_core3'
  | 'molit_kosis'
  | 'reb_kosis';

export interface MonthlyChartPairPreset {
  id: MonthlyChartPairId;
  label: string;
  shortLabel: string;
  badge: string;
  pair: readonly [MonthlyChartType, MonthlyChartType];
}

export const MONTHLY_GRAPHIC_PAIR_PRESETS: readonly MonthlyChartPairPreset[] = [
  {
    id: 'molit_bok',
    label: '① 국토부 통건물 실거래 추이 + ② 한국은행 대출금리 vs 기대수익률',
    shortLabel: '실거래 추이 + 대출금리·수익률 비교',
    badge: '추천 · 옵션 A',
    pair: ['molit_tx_price_trend', 'bok_loan_rate_cap_spread'],
  },
  {
    id: 'reb_core3',
    label: '① 국토부 통건물 실거래 추이 + ② 부동산원 3대 지표 (지가·임대수익률·공실률 12M)',
    shortLabel: '실거래 추이 + R-ONE 3대 지표',
    badge: 'R-ONE 3대 지표',
    pair: ['molit_tx_price_trend', 'reb_core3_trend'],
  },
  {
    id: 'molit_band',
    label: '① 국토부 통건물 실거래 추이 + ② 금액대별 거래 비중',
    shortLabel: '실거래 추이 + 금액대별 거래 비중',
    badge: '옵션 B',
    pair: ['molit_tx_price_trend', 'molit_price_band_mix'],
  },
  {
    id: 'reb_molit',
    label: '① 권역별 연 수익률 비교 + ② 자금조달·건축단가 기준',
    shortLabel: '수익률 + 조달·건축비',
    badge: '수익·조달',
    pair: ['reb_vacancy_cap_spread', 'molit_tx_price_trend'],
  },
] as const;

export const REGION_SIGUNGU_CODES: Readonly<Record<MonthlyRegionKey, readonly string[]>> = {
  gbd: ['11680', '11650'],
  seongsu: ['11200', '11215'],
  ybd: ['11560'],
  mapo_yongsan: ['11440', '11170'],
  cbd: ['11110', '11140'],
};

const ALL_PAIR_MAP: Readonly<Record<MonthlyChartPairId, readonly [MonthlyChartType, MonthlyChartType]>> = {
  molit_bok: ['molit_tx_price_trend', 'bok_loan_rate_cap_spread'],
  molit_band: ['molit_tx_price_trend', 'molit_price_band_mix'],
  reb_molit: ['reb_vacancy_cap_spread', 'molit_tx_price_trend'],
  reb_core3: ['molit_tx_price_trend', 'reb_core3_trend'],
  molit_kosis: ['molit_tx_price_trend', 'kosis_commercial_vitality'],
  reb_kosis: ['reb_vacancy_cap_spread', 'kosis_commercial_vitality'],
};

export function resolveMonthlyGraphicPair(rawPairId: unknown): {
  pairId: MonthlyChartPairId;
  pair: readonly [MonthlyChartType, MonthlyChartType];
} {
  if (typeof rawPairId === 'string' && rawPairId in ALL_PAIR_MAP) {
    const id = rawPairId as MonthlyChartPairId;
    return { pairId: id, pair: ALL_PAIR_MAP[id] };
  }
  return { pairId: 'molit_bok', pair: ALL_PAIR_MAP.molit_bok };
}

export const REGION_DISTRICT_KEYWORDS: Readonly<Record<MonthlyRegionKey, readonly string[]>> = {
  gbd: ['강남구', '서초구', '역삼', '논현', '신사', '서초'],
  seongsu: ['성동구', '광진구', '성수', '왕십리', '자양'],
  ybd: ['영등포구', '여의도', '당산', '양평', '문래'],
  mapo_yongsan: ['마포구', '용산구', '홍대', '합정', '연남', '한남'],
  cbd: ['종로구', '중구', '을지로', '광화문', '명동'],
};

const REGION_BENCHMARK_META: Readonly<
  Record<
    MonthlyRegionKey,
    {
      primaryDistrict: string;
      capRatePct: number;
      yieldImplication: string;
      costImplication: string;
      vitalityImplication: string;
    }
  >
> = {
  gbd: {
    primaryDistrict: '강남·서초',
    capRatePct: Math.round(((CAP_RATE_BENCHMARK.강남구 + CAP_RATE_BENCHMARK.서초구) / 2) * 10) / 10,
    yieldImplication:
      '강남·서초 권역은 시세 차익과 법인 사옥 수요가 두터워 초기 연 수익률보다 입지 희소성과 공실 방어력을 우선 검토합니다.',
    costImplication:
      '사옥 리모델링이나 신축 검토 시 대출 한도(LTV)와 철근콘크리트 표준 건축단가를 합산해 총 취득원가를 보수적으로 점검하세요.',
    vitalityImplication:
      '메디컬·전문직·IT 사옥 임차 비중이 높은 건물은 장기 보유 시 임대료 재계약 여력이 안정적입니다.',
  },
  seongsu: {
    primaryDistrict: '성동·광진',
    capRatePct: CAP_RATE_BENCHMARK.성동구,
    yieldImplication:
      '성수·광진 권역은 리모델링 전후 임대료 격차가 커 초기 수익률과 대지 활용도를 함께 비교하는 것이 유리합니다.',
    costImplication:
      '준공업·상업지 밸류애드 매수가 많은 권역으로 구조별 신축·대수선 단가와 브릿지·담보 금리 조건을 함께 따져봐야 합니다.',
    vitalityImplication:
      '브랜드 쇼룸과 크리에이티브 사옥 수요가 결합되는 입지는 저층부 임대 수익 개선 폭이 돋보입니다.',
  },
  ybd: {
    primaryDistrict: '영등포·여의도',
    capRatePct: CAP_RATE_BENCHMARK.영등포구,
    yieldImplication:
      '영등포·여의도 권역은 서울 핵심 업무지구 중 연 수익률 기준치가 돋보여 안정적 월세 현금흐름을 원하는 매수자에게 적합합니다.',
    costImplication:
      '당산·양평 역세권 근생·업무 빌딩은 자기자본 비율(40% 내외) 조정으로 이자부담 대비 순현금흐름 균형을 맞추기 유리합니다.',
    vitalityImplication:
      '주중 금융·업무 배후 직장인 수요가 탄탄해 경기 변동에도 임차 유지력이 꾸준한 편입니다.',
  },
  mapo_yongsan: {
    primaryDistrict: '마포·용산',
    capRatePct: CAP_RATE_BENCHMARK.마포구,
    yieldImplication:
      '마포·용산 권역은 서울 평균 수준의 연 수익률과 상권 확장성을 동시에 갖춰 중소형 코너 빌딩 선호도가 높습니다.',
    costImplication:
      '노후 근생 리모델링 시 취득세·부대비용(약 5.8%)과 구조별 표준 공사비를 초기 자금계획에 함께 반영하는 것이 안전합니다.',
    vitalityImplication:
      '평일 직장인과 주말 방문객 수요가 겹치는 주 7일 상권 특성상 식음·미디어 임차 업종 구성을 세심하게 살펴보세요.',
  },
  cbd: {
    primaryDistrict: '종로·중구',
    capRatePct: Math.round(((CAP_RATE_BENCHMARK.종로구 + CAP_RATE_BENCHMARK.중구) / 2) * 10) / 10,
    yieldImplication:
      '종로·중구 도심권은 전통 업무 수요와 관광·리테일 회복 흐름이 맞물려 강남 대비 합리적 진입가로 4%대 수익률 검토가 가능합니다.',
    costImplication:
      '도심 노후 빌딩 매수 시 대수선·엘리베이터 신설 등 공사비 예산과 담보대출 금리 조건을 사전에 면밀히 비교하세요.',
    vitalityImplication:
      '외국인 방문 상권과 오피스 배후 상권이 인접해 층별 용도 구성을 다변화하면 공실 위험을 낮출 수 있습니다.',
  },
};

export function mapPreferredRegionsToMonthlyKey(preferredRegions?: readonly string[]): MonthlyRegionKey {
  if (!Array.isArray(preferredRegions) || preferredRegions.length === 0) return 'gbd';
  for (const r of preferredRegions) {
    const key = normalizeMonthlyRegionKey(r);
    if (key !== 'gbd' || r.includes('강남') || r.includes('서초')) {
      return key;
    }
  }
  return normalizeMonthlyRegionKey(preferredRegions[0]);
}

function buildReferenceYieldChart(regionKey: MonthlyRegionKey, regionLabel: string): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const baseRate = 3.25; // 한국은행 기준금리 (market-defaults.ts 주석 기준)
  const spreadBp = Math.round((meta.capRatePct - baseRate) * 100);

  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '강남구',
      primaryValue: CAP_RATE_BENCHMARK.강남구,
      displayPrimary: `${CAP_RATE_BENCHMARK.강남구.toFixed(1)}%`,
      displaySecondary: regionKey === 'gbd' ? '선택 권역' : '핵심 업무',
    },
    {
      label: '서초구',
      primaryValue: CAP_RATE_BENCHMARK.서초구,
      displayPrimary: `${CAP_RATE_BENCHMARK.서초구.toFixed(1)}%`,
      displaySecondary: regionKey === 'gbd' ? '선택 권역' : '서초·반포',
    },
    {
      label: '종로·중구',
      primaryValue: REGION_BENCHMARK_META.cbd.capRatePct,
      displayPrimary: `${REGION_BENCHMARK_META.cbd.capRatePct.toFixed(1)}%`,
      displaySecondary: regionKey === 'cbd' ? '선택 권역' : '도심권',
    },
    {
      label: '성동·성수',
      primaryValue: CAP_RATE_BENCHMARK.성동구,
      displayPrimary: `${CAP_RATE_BENCHMARK.성동구.toFixed(1)}%`,
      displaySecondary: regionKey === 'seongsu' ? '선택 권역' : '성수권',
    },
    {
      label: '영등포구',
      primaryValue: CAP_RATE_BENCHMARK.영등포구,
      displayPrimary: `${CAP_RATE_BENCHMARK.영등포구.toFixed(1)}%`,
      displaySecondary: regionKey === 'ybd' ? '선택 권역' : '여의도권',
    },
    {
      label: '마포구',
      primaryValue: CAP_RATE_BENCHMARK.마포구,
      displayPrimary: `${CAP_RATE_BENCHMARK.마포구.toFixed(1)}%`,
      displaySecondary: regionKey === 'mapo_yongsan' ? '선택 권역' : '홍대·공덕',
    },
  ];

  return {
    id: `${regionKey}-reb_vacancy_cap_spread`,
    regionKey,
    regionLabel,
    chartType: 'reb_vacancy_cap_spread',
    title: `${meta.primaryDistrict} 및 서울 주요 권역 연 수익률 기준 비교`,
    subtitle: `권역별 상업용 빌딩 목표 연 수익률(%) · 기준금리(${baseRate.toFixed(2)}%) 대비`,
    authorityLabel: '서울 권역별 수익률·한국은행 기준 참고치',
    asOf: '2026.3Q 기준 참고치',
    unit: '%',
    highlightMetric: {
      label: `${meta.primaryDistrict} 기준 수익률`,
      value: `연 ${meta.capRatePct.toFixed(1)}%`,
      deltaText:
        spreadBp >= 0
          ? `기준금리 대비 +${spreadBp}bp`
          : `기준금리 대비 ${spreadBp}bp`,
      tone: spreadBp >= 70 ? 'positive' : 'neutral',
    },
    series,
    buyerImplication: meta.yieldImplication,
    isPlaceholder: false,
    sourceMode: 'reference_benchmark',
  };
}

function buildReferenceFinancingCostChart(regionKey: MonthlyRegionKey, regionLabel: string): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const totalAcqPct =
    Math.round(
      (ACQUISITION_COSTS.taxRatePct + ACQUISITION_COSTS.brokerageFeePct + ACQUISITION_COSTS.legalFeesPct) * 10,
    ) / 10;

  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '철골(SC)',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.SC,
      displayPrimary: `${CONSTRUCTION_COST_PER_PYUNG.SC}만`,
      displaySecondary: '평당 표준',
    },
    {
      label: '일반 평균',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.default,
      displayPrimary: `${CONSTRUCTION_COST_PER_PYUNG.default}만`,
      displaySecondary: '근생 기본',
    },
    {
      label: '철근콘크리트',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.RC,
      displayPrimary: `${CONSTRUCTION_COST_PER_PYUNG.RC}만`,
      displaySecondary: '중소형 주력',
    },
    {
      label: '철골철근(SRC)',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.SRC,
      displayPrimary: `${CONSTRUCTION_COST_PER_PYUNG.SRC}만`,
      displaySecondary: '중대형 사옥',
    },
  ];

  return {
    id: `${regionKey}-reference_cost_financing`,
    regionKey,
    regionLabel,
    chartType: 'reference_cost_financing',
    title: `${meta.primaryDistrict} 매수·신축 검토용 표준 건축단가 및 조달 기준`,
    subtitle: `구조별 평당 건축단가(만원/평) · 상업용 대출 평균 ${COMMERCIAL_MORTGAGE.interestRatePct}% · 부대비용 ${totalAcqPct}%`,
    authorityLabel: '중개사 참고용 추정치 · 공식 통계 아님',
    asOf: '2026 하반기 기준 참고치',
    unit: '만원/평',
    highlightMetric: {
      label: '담보대출 평균 · 권장 LTV',
      value: `연 ${COMMERCIAL_MORTGAGE.interestRatePct}% · LTV ${COMMERCIAL_MORTGAGE.defaultLtvPct}%`,
      deltaText: `취득세 등 부대비용 약 ${totalAcqPct}%`,
      tone: 'neutral',
    },
    series,
    buyerImplication: meta.costImplication,
    isPlaceholder: false,
    sourceMode: 'reference_benchmark',
  };
}

function buildReferenceOperatingChart(regionKey: MonthlyRegionKey, regionLabel: string): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '담보대출 LTV',
      primaryValue: COMMERCIAL_MORTGAGE.defaultLtvPct,
      displayPrimary: `${COMMERCIAL_MORTGAGE.defaultLtvPct}%`,
      displaySecondary: `최대 ${COMMERCIAL_MORTGAGE.maxLtvPct}%`,
    },
    {
      label: '본PF LTC',
      primaryValue: 55,
      displayPrimary: '55%',
      displaySecondary: '신축 사업비',
    },
    {
      label: '운영형 가동률',
      primaryValue: OPERATING_DEFAULTS.defaultOccPct,
      displayPrimary: `${OPERATING_DEFAULTS.defaultOccPct}%`,
      displaySecondary: '숙박·운영 기준',
    },
    {
      label: '운영 GOP 마진',
      primaryValue: OPERATING_DEFAULTS.defaultGopMarginPct,
      displayPrimary: `${OPERATING_DEFAULTS.defaultGopMarginPct}%`,
      displaySecondary: `간접비 ${DEVELOPMENT_DEFAULTS.softCostRatioPct}%`,
    },
  ];

  return {
    id: `${regionKey}-kosis_commercial_vitality`,
    regionKey,
    regionLabel,
    chartType: 'kosis_commercial_vitality',
    title: `${meta.primaryDistrict} 빌딩 보유·밸류애드 자금 및 운용 기준 지표`,
    subtitle: '담보대출 LTV · 신축 LTC · 운영형 자산 기준 가동률(%) 비교',
    authorityLabel: '상업용 부동산 개발·운용 기준 참고치',
    asOf: '2026 하반기 기준 참고치',
    unit: '%',
    highlightMetric: {
      label: '표준 개발기간 · 간접비율',
      value: `${DEVELOPMENT_DEFAULTS.typicalProjectYears}년 · ${DEVELOPMENT_DEFAULTS.softCostRatioPct}%`,
      deltaText: `만기 기준 ${COMMERCIAL_MORTGAGE.typicalTermYears}년 운용`,
      tone: 'positive',
    },
    series,
    buyerImplication: meta.vitalityImplication,
    isPlaceholder: false,
    sourceMode: 'reference_benchmark',
  };
}

function computeMedianNumber(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]);
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function buildBokBuyerImplication(params: {
  primaryDistrict: string;
  loanRatePct: number;
  expectedYieldPct: number;
}): string {
  const diffPct = Math.round((params.expectedYieldPct - params.loanRatePct) * 100) / 100;
  if (diffPct >= 0) {
    return `${params.primaryDistrict} 기대 임대수익률(연 ${params.expectedYieldPct.toFixed(1)}%)이 은행 대출금리(연 ${params.loanRatePct.toFixed(2)}%)보다 높아 월세 수입으로 이자 부담을 충분히 감당할 수 있는 흐름입니다.`;
  }
  const absGap = Math.abs(diffPct).toFixed(2);
  return `${params.primaryDistrict} 기대 임대수익률(연 ${params.expectedYieldPct.toFixed(1)}%)이 은행 대출금리(연 ${params.loanRatePct.toFixed(2)}%)보다 연 ${absGap}% 낮아, 현금 비중을 60% 이상 두고 접근해야 매달 이자 역전 부담을 피할 수 있습니다.`;
}

export const BOK_INSUFFICIENT_DATA_NOTE =
  '시장 기준 참고치 기준 (공식 통계 실시간 연동 대기 항목 제외)';

function isMonthProvisionalKst(ym: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}$/.test(ym)) return false;
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const monthEndMs = Date.UTC(year, month, 0, 23, 59, 59);
  const diffDays = (now.getTime() - monthEndMs) / (1000 * 60 * 60 * 24);
  return diffDays < 30;
}

function buildContiguousMonths(months: readonly string[], maxLen = 13): string[] {
  if (months.length === 0) return [];
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  let y = Number(first.slice(0, 4));
  let m = Number(first.slice(5, 7));
  const endY = Number(last.slice(0, 4));
  const endM = Number(last.slice(5, 7));
  const out: string[] = [];
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length >= 24) break;
  }
  return out.slice(-maxLen);
}
export const MOLIT_BAND_INSUFFICIENT_DATA_NOTE =
  '실거래 표본 부족 (최소 3건 이상 시 비중 산출)';

function buildBokLoanRateChart(
  regionKey: MonthlyRegionKey,
  regionLabel: string,
  rates?: readonly BokMonthlyLoanRatePoint[],
): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const hasLiveRates = Array.isArray(rates) && rates.length >= 2;
  const singleLivePoint = Array.isArray(rates) && rates.length === 1 ? rates[0] : null;
  const basePolicyRatePct = 3.25;

  // bokLoanRates < 2 일 때 임의의 4개월 시계열(+0.15/+0.08) 창작 금지: 정적 시장 기준치 횡단면만 표시
  const series: MonthlyChartSeriesPoint[] = hasLiveRates
    ? rates!.slice(-6).map((pt) => ({
        label: pt.periodLabel,
        primaryValue: pt.corporateLoanRatePct,
        secondaryValue: meta.capRatePct,
        displayPrimary: `연 ${pt.corporateLoanRatePct.toFixed(2)}%`,
        displaySecondary: `기대 ${meta.capRatePct.toFixed(1)}%`,
      }))
    : [
        {
          label: '한은 기준금리',
          primaryValue: basePolicyRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${basePolicyRatePct.toFixed(2)}%`,
          displaySecondary: '정책 참고치',
        },
        {
          label: '권역 기대수익률',
          primaryValue: meta.capRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${meta.capRatePct.toFixed(1)}%`,
          displaySecondary: '선택 권역',
        },
        {
          label: singleLivePoint ? `${singleLivePoint.periodLabel} 대출` : '상업담보 기준',
          primaryValue: singleLivePoint
            ? singleLivePoint.corporateLoanRatePct
            : COMMERCIAL_MORTGAGE.interestRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${(singleLivePoint ? singleLivePoint.corporateLoanRatePct : COMMERCIAL_MORTGAGE.interestRatePct).toFixed(2)}%`,
          displaySecondary: singleLivePoint ? '단일월 관측' : '시장 참고치',
        },
        {
          label: '신축 본PF 기준',
          primaryValue: DEVELOPMENT_PF.mainPF.interestRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${DEVELOPMENT_PF.mainPF.interestRatePct.toFixed(2)}%`,
          displaySecondary: '개발 참고치',
        },
      ];

  const latestRate = hasLiveRates
    ? (series[series.length - 1]?.primaryValue ?? COMMERCIAL_MORTGAGE.interestRatePct)
    : (singleLivePoint?.corporateLoanRatePct ?? COMMERCIAL_MORTGAGE.interestRatePct);
  const gapPct = Math.round((meta.capRatePct - latestRate) * 100) / 100;
  const rebOfficeRegion = regionKey === 'cbd' ? '도심' : meta.primaryDistrict;

  return {
    id: `${regionKey}-bok_loan_rate_cap_spread`,
    regionKey,
    regionLabel,
    chartType: 'bok_loan_rate_cap_spread',
    title: hasLiveRates
      ? `전국 기업 신규 대출금리 vs ${rebOfficeRegion} 오피스 소득수익률`
      : `${rebOfficeRegion} 대출금리와 오피스 임대수익률(소득수익률) 비교`,
    subtitle: hasLiveRates
      ? '한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %)와 한국부동산원 권역 오피스 소득수익률(분기치×4 연환산 %) 비교'
      : '상업담보 기준금리·신축 본PF 기준금리 참고치와 권역 오피스 소득수익률 비교',
    authorityLabel: hasLiveRates
      ? '한국은행 ECOS 예금은행 기업대출금리(신규취급액, 2026.10) · 한국부동산원 상업용부동산 임대동향조사(2026년 3분기 도심 오피스 소득수익률 분기치×4 연환산)'
      : '시장 기준 참고치 (공식 통계 아님)',
    asOf: hasLiveRates
      ? `${series[series.length - 1].label} 한국은행 · 2026년 3분기 한국부동산원`
      : '시장 기준 참고치 기준',
    unit: '%',
    highlightMetric: {
      label: `전국 기업대출금리 · ${rebOfficeRegion} 소득수익률`,
      value: `금리 연 ${latestRate.toFixed(2)}% · 소득수익률 연환산 ${meta.capRatePct.toFixed(2)}%`,
      deltaText:
        gapPct >= 0
          ? `월세 수익이 이자보다 +${gapPct.toFixed(2)}%p 우위`
          : `이자 부담이 수익률보다 ${Math.abs(gapPct).toFixed(2)}%p 높음`,
      tone: gapPct >= 0 ? 'positive' : 'neutral',
    },
    series,
    referenceLine: {
      label: `${rebOfficeRegion} 오피스 소득수익률(한국부동산원 3분기·연환산)`,
      value: meta.capRatePct,
      displayValue: `연환산 ${meta.capRatePct.toFixed(2)}%`,
    },
    buyerImplication: buildBokBuyerImplication({
      primaryDistrict: meta.primaryDistrict,
      loanRatePct: latestRate,
      expectedYieldPct: meta.capRatePct,
    }),
    isPlaceholder: false,
    ...(hasLiveRates ? {} : { internalDiagnostic: 'BOK_ECOS_PENDING' }),
    sourceMode: hasLiveRates ? 'public_db' : 'reference_benchmark',
  };
}

function buildPriceBandMixChart(
  regionKey: MonthlyRegionKey,
  regionLabel: string,
  txRows?: readonly DbTransactionRow[],
): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const validRows = Array.isArray(txRows)
    ? txRows.filter((r) => isWholeBuildingDbRow(r) && typeof r.transaction_price === 'number' && r.transaction_price > 0)
    : [];
  const hasLive = validRows.length >= 3;

  let bUnder50 = 0;
  let b50To100 = 0;
  let bOver100 = 0;

  for (const r of validRows) {
    const p = Number(r.transaction_price);
    if (p < 5_000_000_000) bUnder50 += 1;
    else if (p < 10_000_000_000) b50To100 += 1;
    else bOver100 += 1;
  }

  // 표본이 3건 미만일 때 20% / 38% / 42% 등 임의 비중(%) 창작 금지 — 실제 관측 건수 또는 빈 배열만 반환
  if (!hasLive) {
    const observedCount = validRows.length;
    const observedSeries: MonthlyChartSeriesPoint[] =
      observedCount === 0
        ? []
        : [
            {
              label: '50억 미만',
              primaryValue: bUnder50,
              displayPrimary: `${bUnder50}건`,
              displaySecondary: '표본 부족',
            },
            {
              label: '50~100억 미만',
              primaryValue: b50To100,
              displayPrimary: `${b50To100}건`,
              displaySecondary: '표본 부족',
            },
            {
              label: '100억 이상',
              primaryValue: bOver100,
              displayPrimary: `${bOver100}건`,
              displaySecondary: '표본 부족',
            },
          ];

    return {
      id: `${regionKey}-molit_price_band_mix`,
      regionKey,
      regionLabel,
      chartType: 'molit_price_band_mix',
      title: `${meta.primaryDistrict} 금액대별 통건물 실거래 비중`,
      subtitle: MOLIT_BAND_INSUFFICIENT_DATA_NOTE,
      authorityLabel: '국토교통부 실거래가 공개시스템 (표본 대기)',
      asOf: MOLIT_BAND_INSUFFICIENT_DATA_NOTE,
      unit: '건',
      highlightMetric: {
        label: '실거래 표본 현황',
        value: observedCount > 0 ? `관측 ${observedCount}건 (비중 산출 보류)` : '관측 0건 (표본 부족)',
        deltaText: MOLIT_BAND_INSUFFICIENT_DATA_NOTE,
        tone: 'neutral',
      },
      series: observedSeries,
      buyerImplication: `${MOLIT_BAND_INSUFFICIENT_DATA_NOTE} — 당월 통건물 실거래가 3건 이상 확인되면 금액대별 실제 거래 비중(%)이 산출됩니다.`,
      isPlaceholder: true,
      placeholderNotice: MOLIT_BAND_INSUFFICIENT_DATA_NOTE,
      sourceMode: 'reference_benchmark',
    };
  }

  const total = Math.max(1, bUnder50 + b50To100 + bOver100);
  const pctUnder50 = Math.round((bUnder50 / total) * 100);
  const pct50To100 = Math.round((b50To100 / total) * 100);
  const pctOver100 = Math.max(0, 100 - pctUnder50 - pct50To100);

  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '50억 미만',
      primaryValue: pctUnder50,
      secondaryValue: bUnder50,
      displayPrimary: `${pctUnder50}%`,
      displaySecondary: `${bUnder50}건`,
    },
    {
      label: '50~100억 미만',
      primaryValue: pct50To100,
      secondaryValue: b50To100,
      displayPrimary: `${pct50To100}%`,
      displaySecondary: `${b50To100}건`,
    },
    {
      label: '100억 이상',
      primaryValue: pctOver100,
      secondaryValue: bOver100,
      displayPrimary: `${pctOver100}%`,
      displaySecondary: `${bOver100}건`,
    },
  ];

  const topBand = [...series].sort((a, b) => b.primaryValue - a.primaryValue)[0];

  return {
    id: `${regionKey}-molit_price_band_mix`,
    regionKey,
    regionLabel,
    chartType: 'molit_price_band_mix',
    title: `${meta.primaryDistrict} 금액대별 통건물 실거래 비중`,
    subtitle: '50억 미만 · 50~100억 미만 · 100억 이상 매매 비중(%)',
    authorityLabel: '국토교통부 실거래가 공개시스템 DB 집계',
    asOf: `통건물 ${total}건 실측 기준`,
    unit: '%',
    highlightMetric: {
      label: '가장 거래가 활발한 금액대',
      value: `${topBand.label} (${topBand.displayPrimary})`,
      deltaText: `총 ${total}건 통건물 분석`,
      tone: 'positive',
    },
    series,
    buyerImplication: `${meta.primaryDistrict}에서는 ${topBand.label} 매물이 전체 거래의 ${topBand.displayPrimary}를 차지해 환금성과 매수 대기자 층이 가장 두텁습니다.`,
    isPlaceholder: false,
    sourceMode: 'public_db',
  };
}

function isWholeBuildingDbRow(row: DbTransactionRow): boolean {
  const bType = String(row.building_type ?? '').trim();
  if (bType === '집합') return false;
  const cdeal = String(row.cdeal_type ?? '').trim();
  if (cdeal === 'O') return false;
  const raw = row.raw_data && typeof row.raw_data === 'object' ? row.raw_data : null;
  if (raw) {
    const rawStr = String((raw as Record<string, unknown>).raw ?? '');
    if (rawStr.includes('<건물유형>집합</건물유형>') || rawStr.includes('<해제여부>O</해제여부>')) {
      return false;
    }
  }
  return true;
}

export function buildRebCore3TrendChart(
  regionKeyInput: unknown,
  regionLabel: string,
  rentalRows?: readonly DbRentalTrendRow[],
): MonthlyRegionalChart {
  const regionKey = normalizeMonthlyRegionKey(regionKeyInput);
  const bm = getRegionalCommercialBenchmarks(regionKey)[0] ?? getRegionalCommercialBenchmarks('gbd')[0];
  const latestDbVacancy =
    Array.isArray(rentalRows) && rentalRows.length > 0
      ? Number(rentalRows[rentalRows.length - 1]?.vacancy_rate)
      : NaN;
  const vacancyPct =
    Number.isFinite(latestDbVacancy) && latestDbVacancy >= 0
      ? parseFloat(latestDbVacancy.toFixed(1))
      : bm.vacancyRatePct;

  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '지가변동률(12M)',
      primaryValue: bm.landPriceRatePct,
      displayPrimary: `${bm.landPriceRatePct >= 0 ? '+' : ''}${bm.landPriceRatePct.toFixed(2)}%`,
      displaySecondary: 'R-ONE 지가',
    },
    {
      label: '임대수익률(12M)',
      primaryValue: bm.rentalYieldPct,
      displayPrimary: `${bm.rentalYieldPct.toFixed(2)}%`,
      displaySecondary: '연간 기준',
    },
    {
      label: '상권공실률(12M)',
      primaryValue: vacancyPct,
      displayPrimary: `${vacancyPct.toFixed(1)}%`,
      displaySecondary: Number.isFinite(latestDbVacancy) ? 'DB 최신' : '12M 평균',
    },
  ];

  return {
    id: `${regionKey}-reb_core3_trend`,
    regionKey,
    regionLabel,
    chartType: 'reb_core3_trend',
    title: `${regionLabel} 한국부동산원 3대 핵심 지표 (12M 평균)`,
    subtitle: '지가변동률 · 임대수익률 · 공실률 최근 12개월 이동평균 비교',
    authorityLabel: bm.source,
    asOf: bm.quarterLabel,
    unit: '%',
    highlightMetric: {
      label: '12M 평균 임대수익률 · 공실률',
      value: `${bm.rentalYieldPct.toFixed(2)}% · ${vacancyPct.toFixed(1)}%`,
      deltaText: `지가 +${bm.landPriceRatePct.toFixed(2)}%`,
      tone: 'positive',
    },
    series,
    buyerImplication: `${regionLabel} 최근 12개월 이동평균 기준 임대수익률 ${bm.rentalYieldPct.toFixed(2)}%, 공실률 ${vacancyPct.toFixed(1)}%, 지가상승률 +${bm.landPriceRatePct.toFixed(2)}% 흐름입니다.`,
    isPlaceholder: false,
    sourceMode: Number.isFinite(latestDbVacancy) ? 'public_db' : 'reference_benchmark',
  };
}

export function buildReferenceChartByType(
  regionKeyInput: unknown,
  chartType: MonthlyChartType,
): MonthlyRegionalChart {
  const regionKey = normalizeMonthlyRegionKey(regionKeyInput);
  const preset = MONTHLY_REGION_PRESETS.find((p) => p.key === regionKey) ?? MONTHLY_REGION_PRESETS[0];
  if (chartType === 'reb_core3_trend') {
    return buildRebCore3TrendChart(regionKey, preset.label);
  }
  if (chartType === 'reb_vacancy_cap_spread') {
    return buildReferenceYieldChart(regionKey, preset.label);
  }
  if (chartType === 'molit_tx_price_trend') {
    return buildReferenceFinancingCostChart(regionKey, preset.label);
  }
  if (chartType === 'bok_loan_rate_cap_spread') {
    return buildBokLoanRateChart(regionKey, preset.label);
  }
  if (chartType === 'molit_price_band_mix') {
    return buildPriceBandMixChart(regionKey, preset.label);
  }
  return buildReferenceOperatingChart(regionKey, preset.label);
}

/**
 * 월간 뉴스레터 상단 기본 통계 그래픽 2선을 반환한다.
 * 기본 조합(옵션 A): ① 국토부 통건물 실거래 추이 + ② 한국은행 대출금리 대비 기대 임대수익률 비교
 */
export function buildDefaultMonthlyGraphicPair(
  regionKeyInput?: unknown,
  pairOrId: MonthlyChartPairId | readonly [MonthlyChartType, MonthlyChartType] = 'molit_bok',
): MonthlyRegionalChart[] {
  const pair: readonly [MonthlyChartType, MonthlyChartType] =
    typeof pairOrId === 'string'
      ? (ALL_PAIR_MAP[pairOrId] ?? ALL_PAIR_MAP.molit_bok)
      : pairOrId;

  return [
    buildReferenceChartByType(regionKeyInput, pair[0]),
    buildReferenceChartByType(regionKeyInput, pair[1]),
  ];
}

export interface DbTransactionRow {
  transaction_date?: string | null;
  transaction_price?: number | null;
  building_area?: number | null;
  land_area?: number | null;
  district?: string | null;
  dong?: string | null;
  address?: string | null;
  building_type?: string | null;
  cdeal_type?: string | null;
  raw_data?: Record<string, unknown> | null;
}

export interface DbRentalTrendRow {
  region?: string | null;
  quarter?: string | null;
  vacancy_rate?: number | null;
  rental_index?: number | null;
}

export interface DbCommercialDistrictRow {
  district_name?: string | null;
  sales_volume_index?: number | null;
  footfall_index?: number | null;
}

export interface HydrateMonthlyChartsFromDbInput {
  regionKey: unknown;
  yearMonth?: string;
  pair?: readonly [MonthlyChartType, MonthlyChartType];
  transactions?: readonly DbTransactionRow[];
  rentalRows?: readonly DbRentalTrendRow[];
  commercialRows?: readonly DbCommercialDistrictRow[];
  bokLoanRates?: readonly BokMonthlyLoanRatePoint[];
}

/**
 * Supabase 공공 테이블(`external_transactions`, `rental_trend_data`, `commercial_district`) 및
 * 한국은행 ECOS 대출금리(`bokLoanRates`)가 있으면 `sourceMode: 'public_db'` 실측 차트로 승격하고,
 * 부족한 슬롯은 정직한 `reference_benchmark` 차트로 채운다.
 */
export function hydrateMonthlyChartsFromDbRows(
  input: HydrateMonthlyChartsFromDbInput,
): MonthlyRegionalChart[] {
  const regionKey = normalizeMonthlyRegionKey(input.regionKey);
  const preset = MONTHLY_REGION_PRESETS.find((p) => p.key === regionKey) ?? MONTHLY_REGION_PRESETS[0];
  const meta = REGION_BENCHMARK_META[regionKey];
  const hasExplicitBok = Array.isArray(input.bokLoanRates) && input.bokLoanRates.length > 0;
  const hasExplicitRentals = Array.isArray(input.rentalRows) && input.rentalRows.length >= 2;
  const pair: readonly [MonthlyChartType, MonthlyChartType] =
    input.pair ??
    (!hasExplicitBok && hasExplicitRentals
      ? ['molit_tx_price_trend', 'reb_vacancy_cap_spread']
      : ['molit_tx_price_trend', 'bok_loan_rate_cap_spread']);

  // 1. 통건물 실거래 월별 집계 (최소 2개 월 이상 데이터가 있을 때 실측 차트 생성 · 연면적/대지면적 엄격 분리)
  let liveTxChart: MonthlyRegionalChart | null = null;
  const rawTxRows = Array.isArray(input.transactions) ? input.transactions : [];
  const txRows = rawTxRows.filter(isWholeBuildingDbRow);
  if (txRows.length >= 2) {
    const bucket = new Map<
      string,
      { count: number; gfaPyeongPrices: number[]; landPyeongPrices: number[] }
    >();
    let totalGfaSamples = 0;
    let totalLandSamples = 0;

    for (const r of txRows) {
      const ym = typeof r.transaction_date === 'string' ? r.transaction_date.slice(0, 7) : '';
      const price = typeof r.transaction_price === 'number' ? r.transaction_price : 0;
      if (!/^\d{4}-\d{2}$/.test(ym) || price <= 0) continue;
      const cur = bucket.get(ym) ?? { count: 0, gfaPyeongPrices: [], landPyeongPrices: [] };
      cur.count += 1;

      const bldgArea = typeof r.building_area === 'number' ? r.building_area : 0;
      if (bldgArea > 0) {
        const gfaPyeong = bldgArea * 0.3025;
        if (gfaPyeong > 0) {
          cur.gfaPyeongPrices.push(Math.round(price / gfaPyeong / 10_000));
          totalGfaSamples += 1;
        }
      }

      const landArea = typeof r.land_area === 'number' ? r.land_area : 0;
      if (landArea > 0) {
        const landPyeong = landArea * 0.3025;
        if (landPyeong > 0) {
          cur.landPyeongPrices.push(Math.round(price / landPyeong / 10_000));
          totalLandSamples += 1;
        }
      }

      bucket.set(ym, cur);
    }

    const sortedMonths = buildContiguousMonths(Array.from(bucket.keys()), 13);
    if (sortedMonths.length >= 2) {
      // 연면적(building_area > 0) 우선 사용, 연면적 표본이 전혀 없고 대지면적(land_area > 0)만 있을 때만 '대지 평당가'로 명시 분리 (혼합 평균·중앙값 절대 금지)
      const useLandBasis = totalGfaSamples === 0 && totalLandSamples > 0;
      const unitBasisLabel = useLandBasis ? '대지 평당가' : '연면적 평당가';

      const series: MonthlyChartSeriesPoint[] = sortedMonths.map((ym) => {
        const b = bucket.get(ym) ?? { count: 0, gfaPyeongPrices: [], landPyeongPrices: [] };
        const targetSamples = useLandBasis ? b.landPyeongPrices : b.gfaPyeongPrices;
        const medianPyeongManwon =
          b.count >= 3 && targetSamples.length >= 3
            ? computeMedianNumber(targetSamples)
            : null;
        return {
          label: `${Number(ym.slice(5, 7))}월`,
          primaryValue: b.count,
          ...(medianPyeongManwon ? { secondaryValue: medianPyeongManwon } : {}),
          displayPrimary: `${b.count}건`,
          displaySecondary: medianPyeongManwon
            ? `${medianPyeongManwon.toLocaleString()}만`
            : '미산출(3건 미만)',
        };
      });
      const latestYm = sortedMonths[sortedMonths.length - 1];
      const latestIsProvisional = isMonthProvisionalKst(latestYm);
      const completedLastIdx = latestIsProvisional && series.length >= 3 ? series.length - 2 : series.length - 1;
      const completedPrevIdx = Math.max(0, completedLastIdx - 1);
      const completedLast = series[completedLastIdx];
      const completedPrev = series[completedPrevIdx];
      const diff = completedLast.primaryValue - completedPrev.primaryValue;
      const latest = series[series.length - 1];
      const completedDeltaLabel =
        diff > 0
          ? `${completedLast.label} ${completedLast.displayPrimary}(${completedPrev.label} 대비 +${diff}건)`
          : diff < 0
            ? `${completedLast.label} ${completedLast.displayPrimary}(${completedPrev.label} 대비 ${diff}건)`
            : `${completedLast.label} ${completedLast.displayPrimary}(${completedPrev.label}과 동일)`;
      const hasAnyMedianSample = series.some((pt) => pt.secondaryValue !== undefined);
      liveTxChart = {
        id: `${regionKey}-molit_tx_price_trend`,
        regionKey,
        regionLabel: preset.label,
        chartType: 'molit_tx_price_trend',
        title: hasAnyMedianSample
          ? `${meta.primaryDistrict} 통건물 월별 실거래량 · ${unitBasisLabel} 중앙값`
          : `${meta.primaryDistrict} 통건물 월별 실거래 건수 추이`,
        subtitle: hasAnyMedianSample
          ? `막대: 월 거래건수(건) · 하단 수치: ${unitBasisLabel} 중앙값(만원/평)`
          : '막대: 월별 통건물 실거래 신고 건수(건)',
        authorityLabel: hasAnyMedianSample
          ? `국토교통부 실거래가 공개시스템 (통건물 ${unitBasisLabel} 중앙값)`
          : '국토교통부 실거래가 공개시스템 (신고기한 30일 반영 집계)',
        asOf: latestIsProvisional
          ? `${sortedMonths[completedLastIdx]} 마감 · ${latestYm} 신고 집계 중`
          : `${latestYm} 마감 집계`,
        unit: '건',
        secondaryUnit: '만원/평',
        isProvisional: latestIsProvisional,
        highlightMetric: {
          label: latestIsProvisional
            ? `최근 마감월(${completedLast.label}) 거래 · 중앙 ${unitBasisLabel}`
            : `최근 집계 거래건수 · 중앙 ${unitBasisLabel}`,
          value: completedLast.displaySecondary && completedLast.secondaryValue !== undefined
            ? `${completedLast.displayPrimary} · ${unitBasisLabel} 중앙 ${completedLast.displaySecondary}`
            : completedLast.displayPrimary,
          deltaText: latestIsProvisional
            ? `${completedDeltaLabel} · ${latest.label} ${latest.displayPrimary} 집계 진행 중`
            : completedDeltaLabel,
          tone: diff >= 0 ? 'positive' : 'neutral',
        },
        series,
        buyerImplication: `${meta.primaryDistrict} 통건물 실거래가 ${completedLast.label} 기준 ${completedLast.displayPrimary} 체결되며 소수 고가·저가 거래 왜곡을 뺀 ${unitBasisLabel} 중앙값 흐름을 확인하실 수 있습니다.`,
        isPlaceholder: false,
        sourceMode: 'public_db',
      };
    }
  }

  // 2. 임대동향 · 상권 · BOK · 금액대 공통 하이드레이션 조립
  const txRowsForBand = Array.isArray(input.transactions)
    ? input.transactions.filter(isWholeBuildingDbRow)
    : [];
  return finalizeHydratedMonthlyPair({
    regionKey,
    yearMonth: input.yearMonth,
    pair,
    liveTxChart,
    transactionsForBand: txRowsForBand,
    rentalRows: input.rentalRows,
    commercialRows: input.commercialRows,
    bokLoanRates: input.bokLoanRates,
  });
}

export interface RpcMonthlyTxStatRow {
  ym: string;
  tx_count: number;
  gfa_sample_count: number;
  land_sample_count: number;
  gfa_median_manwon: number | null;
  land_median_manwon: number | null;
}

export interface HydrateMonthlyChartsFromRpcInput {
  regionKey: unknown;
  yearMonth?: string;
  pair?: readonly [MonthlyChartType, MonthlyChartType];
  rpcRows: readonly RpcMonthlyTxStatRow[];
  transactions?: readonly DbTransactionRow[];
  rentalRows?: readonly DbRentalTrendRow[];
  commercialRows?: readonly DbCommercialDistrictRow[];
  bokLoanRates?: readonly BokMonthlyLoanRatePoint[];
}

/**
 * DB SQL RPC(`get_monthly_regional_tx_stats`) 집계 결과를 월간 차트로 변환한다 (WP 3-E).
 * - 빈 월(`tx_count === 0`)은 "표본 없음"으로 명시한다.
 * - 표본 3건 미만(`gfa_median_manwon` / `land_median_manwon === null`)은 중앙값을 억제하고 "표본 부족"으로 표기한다.
 * - `building_area` 표본이 전혀 없고 `land_area` 표본만 있으면 "대지 평당가"로 분리 표기한다.
 */
export function hydrateMonthlyChartsFromRpcRows(
  input: HydrateMonthlyChartsFromRpcInput,
): MonthlyRegionalChart[] {
  const regionKey = normalizeMonthlyRegionKey(input.regionKey);
  const preset = MONTHLY_REGION_PRESETS.find((p) => p.key === regionKey) ?? MONTHLY_REGION_PRESETS[0];
  const meta = REGION_BENCHMARK_META[regionKey];
  const hasExplicitBok = Array.isArray(input.bokLoanRates) && input.bokLoanRates.length > 0;
  const hasExplicitRentals = Array.isArray(input.rentalRows) && input.rentalRows.length >= 2;
  const pair: readonly [MonthlyChartType, MonthlyChartType] =
    input.pair ??
    (!hasExplicitBok && hasExplicitRentals
      ? ['molit_tx_price_trend', 'reb_vacancy_cap_spread']
      : ['molit_tx_price_trend', 'bok_loan_rate_cap_spread']);

  const sortedRows = [...(input.rpcRows ?? [])]
    .filter((r) => typeof r.ym === 'string' && /^\d{4}-\d{2}$/.test(r.ym))
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .slice(-13);

  let liveTxChart: MonthlyRegionalChart | null = null;
  if (sortedRows.length > 0 && sortedRows.some((r) => Number(r.tx_count ?? 0) > 0)) {
    const totalGfaSamples = sortedRows.reduce((s, r) => s + Number(r.gfa_sample_count ?? 0), 0);
    const totalLandSamples = sortedRows.reduce((s, r) => s + Number(r.land_sample_count ?? 0), 0);
    const useLandBasis = totalGfaSamples === 0 && totalLandSamples > 0;
    const unitBasisLabel = useLandBasis ? '대지 평당가' : '연면적 평당가';

    const series: MonthlyChartSeriesPoint[] = sortedRows.map((r) => {
      const txCount = Math.max(0, Number(r.tx_count ?? 0));
      const label = `${Number(r.ym.slice(5, 7))}월`;
      if (txCount === 0) {
        return {
          label,
          primaryValue: 0,
          displayPrimary: '표본 없음',
        };
      }
      const rawMedian = useLandBasis ? r.land_median_manwon : r.gfa_median_manwon;
      const sampleCount = useLandBasis
        ? Number(r.land_sample_count ?? 0)
        : Number(r.gfa_sample_count ?? 0);
      const medianPyeongManwon =
        txCount >= 3 &&
        sampleCount >= 3 &&
        rawMedian !== null &&
        Number.isFinite(Number(rawMedian)) &&
        Number(rawMedian) > 0
          ? Math.round(Number(rawMedian))
          : null;

      return {
        label,
        primaryValue: txCount,
        ...(medianPyeongManwon !== null ? { secondaryValue: medianPyeongManwon } : {}),
        displayPrimary: `${txCount}건`,
        displaySecondary:
          medianPyeongManwon !== null ? `${medianPyeongManwon.toLocaleString()}만` : '표본 부족',
      };
    });

    const latest = series[series.length - 1];
    const prev = series.length >= 2 ? series[series.length - 2] : latest;
    const diff = latest.primaryValue - prev.primaryValue;
    liveTxChart = {
      id: `${regionKey}-molit_tx_price_trend`,
      regionKey,
      regionLabel: preset.label,
      chartType: 'molit_tx_price_trend',
      title: `${meta.primaryDistrict} 통건물 월별 실거래량 · ${unitBasisLabel} 중앙값`,
      subtitle: `막대: 월 거래건수(건) · 하단 수치: ${unitBasisLabel} 중앙값(만원/평, 3건 미만 미산출)`,
      authorityLabel: `국토교통부 실거래가 공개시스템 (통건물 ${unitBasisLabel} 중앙값)`,
      asOf: `${sortedRows[sortedRows.length - 1].ym} 기준 6개월 DB 집계`,
      unit: '건',
      secondaryUnit: '만원/평',
      highlightMetric: {
        label: `최근 집계 거래건수 · 중앙 ${unitBasisLabel}`,
        value:
          latest.secondaryValue !== undefined && latest.displaySecondary
            ? `${latest.displayPrimary} · ${unitBasisLabel} 중앙 ${latest.displaySecondary}`
            : latest.displayPrimary,
        deltaText:
          diff > 0
            ? `직전 집계월 대비 +${diff}건`
            : diff < 0
              ? `직전 집계월 대비 ${diff}건`
              : '직전 집계월과 동일',
        tone: diff >= 0 ? 'positive' : 'neutral',
      },
      series,
      buyerImplication: `${meta.primaryDistrict} 통건물 실거래가 최근 월 ${latest.displayPrimary} 체결되며 표본 3건 이상 구간만 ${unitBasisLabel} 중앙값을 표시해 왜곡을 배제했습니다.`,
      isPlaceholder: false,
      sourceMode: 'public_db',
    };
  }

  const txRowsForBand = Array.isArray(input.transactions)
    ? input.transactions.filter(isWholeBuildingDbRow)
    : [];
  return finalizeHydratedMonthlyPair({
    regionKey,
    yearMonth: input.yearMonth,
    pair,
    liveTxChart,
    transactionsForBand: txRowsForBand,
    rentalRows: input.rentalRows,
    commercialRows: input.commercialRows,
    bokLoanRates: input.bokLoanRates,
  });
}

function finalizeHydratedMonthlyPair(params: {
  regionKey: MonthlyRegionKey;
  yearMonth?: string;
  pair: readonly [MonthlyChartType, MonthlyChartType];
  liveTxChart: MonthlyRegionalChart | null;
  transactionsForBand: readonly DbTransactionRow[];
  rentalRows?: readonly DbRentalTrendRow[];
  commercialRows?: readonly DbCommercialDistrictRow[];
  bokLoanRates?: readonly BokMonthlyLoanRatePoint[];
}): MonthlyRegionalChart[] {
  const { regionKey, pair, liveTxChart, transactionsForBand } = params;
  const preset = MONTHLY_REGION_PRESETS.find((p) => p.key === regionKey) ?? MONTHLY_REGION_PRESETS[0];
  const meta = REGION_BENCHMARK_META[regionKey];

  let liveRentalChart: MonthlyRegionalChart | null = null;
  const rentalRows = Array.isArray(params.rentalRows) ? params.rentalRows : [];
  const validRentals = rentalRows.filter(
    (r) => typeof r.quarter === 'string' && r.quarter.trim() && typeof r.vacancy_rate === 'number',
  );
  if (validRentals.length >= 2) {
    const sorted = [...validRentals]
      .sort((a, b) => String(a.quarter).localeCompare(String(b.quarter)))
      .slice(-6);
    const series: MonthlyChartSeriesPoint[] = sorted.map((r) => {
      const vac = Math.round(Number(r.vacancy_rate) * 10) / 10;
      const idx = typeof r.rental_index === 'number' ? Math.round(r.rental_index * 10) / 10 : undefined;
      return {
        label: String(r.quarter),
        primaryValue: vac,
        ...(idx !== undefined ? { secondaryValue: idx } : {}),
        displayPrimary: `공실 ${vac.toFixed(1)}%`,
        ...(idx !== undefined ? { displaySecondary: `임대지수 ${idx}` } : {}),
      };
    });
    const latest = series[series.length - 1];
    liveRentalChart = {
      id: `${regionKey}-reb_vacancy_cap_spread`,
      regionKey,
      regionLabel: preset.label,
      chartType: 'reb_vacancy_cap_spread',
      title: `${meta.primaryDistrict} 분기별 상업용 공실률 및 임대지수 추이`,
      subtitle: `적재된 임대동향 분기별 공실률(%) · 권역 기준 수익률 연 ${meta.capRatePct.toFixed(1)}%`,
      authorityLabel: '한국부동산원 임대동향 DB 집계',
      asOf: `${latest.label} 기준`,
      unit: '%',
      highlightMetric: {
        label: '최근 분기 공실률 · 기준 수익률',
        value: `${latest.displayPrimary} · 연 ${meta.capRatePct.toFixed(1)}%`,
        deltaText: latest.displaySecondary ?? '분기 실측 집계',
        tone: latest.primaryValue <= 5 ? 'positive' : 'neutral',
      },
      series,
      buyerImplication: meta.yieldImplication,
      isPlaceholder: false,
      sourceMode: 'public_db',
    };
  }

  let liveCommercialChart: MonthlyRegionalChart | null = null;
  const commRows = Array.isArray(params.commercialRows) ? params.commercialRows : [];
  const validComm = commRows.filter(
    (r) => typeof r.district_name === 'string' && typeof r.sales_volume_index === 'number',
  );
  if (validComm.length >= 2) {
    const series: MonthlyChartSeriesPoint[] = validComm.slice(0, 5).map((r) => {
      const sales = Math.round(Number(r.sales_volume_index) * 10) / 10;
      const foot =
        typeof r.footfall_index === 'number' ? Math.round(r.footfall_index * 10) / 10 : undefined;
      return {
        label: String(r.district_name),
        primaryValue: sales,
        ...(foot !== undefined ? { secondaryValue: foot } : {}),
        displayPrimary: `${sales}pt`,
        ...(foot !== undefined ? { displaySecondary: `유동 ${foot}pt` } : {}),
      };
    });
    const latest = series[0];
    liveCommercialChart = {
      id: `${regionKey}-kosis_commercial_vitality`,
      regionKey,
      regionLabel: preset.label,
      chartType: 'kosis_commercial_vitality',
      title: `${meta.primaryDistrict} 주요 상권 매출·유동 활력 지수`,
      subtitle: '적재된 상권정보 매출·유동 지수(pt) 비교',
      authorityLabel: '상권정보 DB 집계',
      asOf: params.yearMonth ? `${params.yearMonth} 조회` : '최근 적재 기준',
      unit: 'pt',
      highlightMetric: {
        label: `${latest.label} 매출 지수`,
        value: latest.displayPrimary,
        deltaText: latest.displaySecondary ?? '상권 DB 실측',
        tone: 'positive',
      },
      series,
      buyerImplication: meta.vitalityImplication,
      isPlaceholder: false,
      sourceMode: 'public_db',
    };
  }

  const bokChart = buildBokLoanRateChart(regionKey, preset.label, params.bokLoanRates);
  const bandChart = buildPriceBandMixChart(regionKey, preset.label, transactionsForBand);

  const pickChart = (type: MonthlyChartType): MonthlyRegionalChart => {
    if (type === 'molit_tx_price_trend') {
      return liveTxChart ?? buildReferenceChartByType(regionKey, type);
    }
    if (type === 'bok_loan_rate_cap_spread') {
      return bokChart;
    }
    if (type === 'molit_price_band_mix') {
      return bandChart;
    }
    if (type === 'reb_core3_trend') {
      return buildRebCore3TrendChart(regionKey, preset.label, params.rentalRows);
    }
    if (type === 'reb_vacancy_cap_spread') {
      return liveRentalChart ?? buildReferenceChartByType(regionKey, type);
    }
    return liveCommercialChart ?? buildReferenceChartByType(regionKey, type);
  };

  return [pickChart(pair[0]), pickChart(pair[1])];
}

// ── M6.1 예산 구간별 자체 집계 (confirmed_zero vs missing) · V-58 방향 일치 · T10 스냅샷 ──

export interface MolitAggregationRow {
  transaction_price?: number | null;
  cdeal_type?: string | null;
  is_cancelled?: boolean;
  is_share_deal?: boolean;
  status?: string | null;
  hold_reason?: string | null;
}

export interface MolitPriceBandAggregationResult {
  bands: {
    b30_100: number;
    b100_300: number;
    b300_500: number;
  };
  includedCount: number;
  cancelledCount: number;
  shareDealExcludedCount: number;
  holdCount: number;
  completenessStatus: 'complete' | 'confirmed_zero' | 'missing' | 'partial';
}

export function aggregateMolitPriceBandCounts(
  rows: readonly MolitAggregationRow[],
  opts: {
    queryComplete: boolean;
    pageLimitReached?: boolean;
    apiError?: boolean;
  },
): MolitPriceBandAggregationResult {
  const bands = { b30_100: 0, b100_300: 0, b300_500: 0 };
  let cancelledCount = 0;
  let shareDealExcludedCount = 0;
  let holdCount = 0;
  let includedCount = 0;

  for (const r of rows) {
    const cdeal = String(r.cdeal_type ?? '').trim();
    if (r.is_cancelled === true || cdeal === 'O' || r.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    if (r.is_share_deal === true || r.status === 'share') {
      shareDealExcludedCount += 1;
      continue;
    }
    if (r.hold_reason || r.status === 'hold' || r.status === 'revised_pending') {
      holdCount += 1;
      continue;
    }
    const { code } = classifyCreDealPriceBandKrw(r.transaction_price ?? null, {
      metricKind: 'sale_price',
    });
    if (code === 'b30_100') {
      bands.b30_100 += 1;
      includedCount += 1;
    } else if (code === 'b100_300') {
      bands.b100_300 += 1;
      includedCount += 1;
    } else if (code === 'b300_500') {
      bands.b300_500 += 1;
      includedCount += 1;
    }
  }

  let completenessStatus: MolitPriceBandAggregationResult['completenessStatus'];
  if (opts.apiError) {
    completenessStatus = 'missing';
  } else if (opts.pageLimitReached || !opts.queryComplete) {
    completenessStatus = rows.length === 0 ? 'missing' : 'partial';
  } else if (includedCount === 0) {
    completenessStatus = 'confirmed_zero';
  } else {
    completenessStatus = 'complete';
  }

  return {
    bands,
    includedCount,
    cancelledCount,
    shareDealExcludedCount,
    holdCount,
    completenessStatus,
  };
}

/**
 * V-58: 차트 제목 서술어가 마지막 두 관측치의 실제 변화 방향과 모순되는지 검증한다.
 */
export function validateChartTitleMatchesLastDelta(chart: {
  title: string;
  series: readonly { primaryValue: number }[];
}): { valid: boolean; reason: string | null } {
  if (!Array.isArray(chart.series) || chart.series.length < 2) {
    return { valid: true, reason: null };
  }
  const prev = chart.series[chart.series.length - 2].primaryValue;
  const last = chart.series[chart.series.length - 1].primaryValue;
  const delta = last - prev;
  const title = (chart.title ?? '').trim();

  const claimsUp = /(?:올랐|늘었|늘고|증가|상승)/.test(title);
  const claimsDown = /(?:내렸|줄었|줄고|감소|하락|낮아)/.test(title);

  if (delta < 0 && claimsUp && !claimsDown) {
    return {
      valid: false,
      reason: `차트 제목("${title}")은 상승·증가를 말하지만 마지막 구간은 ${prev}→${last}(감소)입니다 (V-58).`,
    };
  }
  if (delta > 0 && claimsDown && !claimsUp) {
    return {
      valid: false,
      reason: `차트 제목("${title}")은 하락·감소를 말하지만 마지막 구간은 ${prev}→${last}(증가)입니다 (V-58).`,
    };
  }
  return { valid: true, reason: null };
}

/**
 * T10: 발행 시점 차트 데이터를 불변 스냅샷으로 동결해 이후 달 재조회가 과거 호 수치를 덮어쓰지 못하게 한다.
 */
export function freezeMonthlyChartsSnapshot(
  charts: readonly MonthlyRegionalChart[],
  cutoffKst: string,
  snapshotId?: string,
): MonthlyRegionalChart[] {
  const sid = snapshotId || `snap-${cutoffKst.replace(/[^0-9]/g, '').slice(0, 12)}`;
  return charts.map((c) => ({
    ...c,
    series: c.series.map((pt) => ({ ...pt })),
    snapshotId: c.snapshotId || sid,
    cutoffKst: c.cutoffKst || cutoffKst,
    vintage: c.vintage || cutoffKst.slice(0, 10),
  }));
}
