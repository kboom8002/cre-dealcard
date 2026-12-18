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
  seongsu: ['11200'],
  ybd: ['11560'],
  mapo_yongsan: ['11440', '11170'],
  cbd: ['11110', '11140'],
  songpa_gangdong: ['11710', '11740'],
  bundang_pangyo: ['41135'],
  seoul_all: [
    '11110', '11140', '11170', '11200', '11215',
    '11230', '11260', '11290', '11305', '11320',
    '11350', '11380', '11410', '11440', '11470',
    '11500', '11530', '11545', '11560', '11590',
    '11620', '11650', '11680', '11710', '11740',
  ],
};

const REGION_SIGUNGU_SCOPE_LABEL: Readonly<Record<MonthlyRegionKey, string>> = {
  gbd: '강남구(11680)·서초구(11650)',
  seongsu: '성동구(11200)',
  ybd: '영등포구(11560)',
  mapo_yongsan: '마포구(11440)·용산구(11170)',
  cbd: '종로구(11110)·중구(11140)',
  songpa_gangdong: '송파구(11710)·강동구(11740)',
  bundang_pangyo: '성남시 분당구(41135)',
  seoul_all: '서울특별시 25개 자치구 전체(분당구 제외)',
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
  seongsu: ['성동구', '성수', '왕십리', '행당', '금호', '옥수'],
  ybd: ['영등포구', '여의도', '당산', '양평', '문래'],
  mapo_yongsan: ['마포구', '용산구', '홍대', '합정', '연남', '한남'],
  cbd: ['종로구', '중구', '을지로', '광화문', '명동'],
  songpa_gangdong: ['송파구', '강동구', '잠실', '문정', '석촌', '천호', '고덕'],
  bundang_pangyo: ['분당구', '분당', '판교', '정자', '서현', '수내', '삼평'],
  seoul_all: ['서울특별시', '서울시'],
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
      '사옥 리모델링이나 신축 검토 시 대출 가능 금액과 담보인정비율(LTV), 철근콘크리트 표준 건축단가를 함께 따져 총 취득원가를 보수적으로 점검하세요.',
    vitalityImplication:
      '메디컬·전문직·IT 사옥 임차 비중이 높은 건물은 장기 보유 시 임대료 재계약 여력이 안정적입니다.',
  },
  seongsu: {
    primaryDistrict: '성수·성동',
    capRatePct: CAP_RATE_BENCHMARK.성동구,
    yieldImplication:
      '성수·성동 권역은 리모델링 전후 임대료 격차가 커 초기 수익률과 대지 활용도를 함께 비교하는 것이 유리합니다.',
    costImplication:
      '구조별 신축·대수선 단가와 담보·브릿지 금리 조건을 함께 따져 보시기 바랍니다.',
    vitalityImplication:
      '브랜드 쇼룸과 크리에이티브 사옥 수요가 결합되는 입지는 저층부 임대 수익 개선 폭이 돋보입니다.',
  },
  ybd: {
    primaryDistrict: '영등포·여의도',
    capRatePct: CAP_RATE_BENCHMARK.영등포구,
    yieldImplication:
      '영등포·여의도 권역은 서울 핵심 업무지구 중 연 수익률 기준치가 돋보여 안정적 월세 현금흐름을 원하는 매수자에게 적합합니다.',
    costImplication:
      '영등포·여의도 권역 빌딩은 구조별 공사비와 담보대출 금리 조건을 함께 비교해 총 조달 비용을 보수적으로 점검하는 것이 안전합니다.',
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
  songpa_gangdong: {
    primaryDistrict: '송파·강동',
    capRatePct: Math.round((((CAP_RATE_BENCHMARK.송파구 ?? 4.1) + (CAP_RATE_BENCHMARK.강동구 ?? 4.4)) / 2) * 10) / 10,
    yieldImplication:
      '송파·강동 권역은 잠실 MICE·문정 업무지구와 배후 주거 수요가 결합돼 병의원·학원·근생 임차 안정성을 함께 점검하는 것이 유리합니다.',
    costImplication:
      '역세권 노후 근생 리모델링 시 공사비 단가와 담보대출 금리 조건을 함께 따져 총 취득원가를 보수적으로 산정하세요.',
    vitalityImplication:
      '주거 밀집 배후와 업무지구 수요가 겹치는 생활밀착형 상권은 경기 변동에도 임대료 방어력이 꾸준합니다.',
  },
  bundang_pangyo: {
    primaryDistrict: '분당·판교',
    capRatePct: CAP_RATE_BENCHMARK.분당구 ?? 4.6,
    yieldImplication:
      '분당·판교 권역은 IT·테크 기업 사옥 수요가 두터우며 서울 도심 대비 합리적 진입가로 안정적 임대 현금흐름을 검토할 수 있습니다.',
    costImplication:
      '판교·정자 업무권역은 주차 대수와 전용률 경쟁력이 임차 조건을 좌우하므로 초기 개보수·조달 비용을 함께 점검하세요.',
    vitalityImplication:
      '주중 직장인 배후와 주말 가족 단위 소비가 결합된 역세권 상권은 우량 프랜차이즈·메디컬 임차 유지력이 높습니다.',
  },
  seoul_all: {
    primaryDistrict: '서울 전체',
    capRatePct: CAP_RATE_BENCHMARK.영등포구 ?? 4.3,
    yieldImplication:
      '서울 전역은 핵심 업무권역(GBD·CBD·YBD)과 성장 상권(성수·마포) 간 공실률과 수익률 편차가 커 권역별 선별 기준이 중요합니다.',
    costImplication:
      '서울 전 권역 통건물 검토 시 차입 금리와 구조별 공사비 단가를 권역 기대수익률과 대조해 보수적으로 산정하세요.',
    vitalityImplication:
      '서울 상권은 도심·강남·성수·홍대 등 권역별로 임차 수요와 공실 회복 속도가 뚜렷하게 갈립니다.',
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

function buildReferenceFinancingCostChart(
  regionKey: MonthlyRegionKey,
  regionLabel: string,
  audienceRole: 'owner' | 'buyer' = 'buyer',
): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const totalAcqPct =
    Math.round(
      (ACQUISITION_COSTS.taxRatePct + ACQUISITION_COSTS.brokerageFeePct + ACQUISITION_COSTS.legalFeesPct) * 10,
    ) / 10;

  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '철골조(S)',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.SC,
      displayPrimary: '630~730만',
      displaySecondary: '평당 참고',
    },
    {
      label: 'RC조',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.RC,
      displayPrimary: '700~800만',
      displaySecondary: '중소형 주력',
    },
    {
      label: 'SRC조',
      primaryValue: CONSTRUCTION_COST_PER_PYUNG.SRC,
      displayPrimary: '800~900만',
      displaySecondary: '중대형 사옥',
    },
  ];

  return {
    id: `${regionKey}-reference_cost_financing`,
    regionKey,
    regionLabel: '서울 공통',
    chartType: 'reference_cost_financing',
    title: '서울 신축 공사비 참고치',
    subtitle: '구조별 연면적 평당 신축비 범위(설계·감리·인허가·철거·부가세 별도)',
    authorityLabel: '당사 신축비 기준 참고표 · 공식 통계 아님',
    asOf: '2026 하반기 참고',
    unit: '만원/평',
    highlightMetric: {
      label: 'RC조(중소형 주력) 참고 공사비',
      value: 'RC조 기준 연면적 평당 700~800만 원',
      deltaText: '골조+기본마감 · 설계·감리·인허가·철거·부가세 별도 · 2026 하반기',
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

function computeExactMedianManwon(rawValues: readonly number[]): number | undefined {
  if (!rawValues.length) return undefined;
  const sorted = [...rawValues].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const rawMed = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(rawMed);
}

function stripRegionAbbrev(label: string): string {
  return String(label ?? '').replace(/\s*\([A-Z]{2,4}\)/g, '').trim();
}

/**
 * 60일 롤링 동일 물건·동일 금액 실거래 중복 제거 (v8 R4):
 * - 국토부 실거래 공개데이터에서 해제 표기(`cdeal_type='O'`) 누락 재계약·동일 물건 단기 재신고(예: 29~36일 간격 동일 주소·연면적·대지면적·거래가)가
 *   월 거래건수와 평당가 중앙값을 왜곡하지 않도록 60일 창 내 최신 계약일 1건만 유지한다.
 */
export function deduplicateWholeBuildingTxRows<T extends DbTransactionRow>(
  rows: readonly T[],
  windowDays = 60,
): { deduplicated: T[]; removedCount: number } {
  const validWhole = rows.filter(isWholeBuildingDbRow);
  const sorted = [...validWhole].sort((a, b) =>
    String(a.transaction_date ?? '').localeCompare(String(b.transaction_date ?? '')),
  );
  const kept: T[] = [];
  const lastIndexByKey = new Map<string, { idx: number; dateMs: number }>();
  let removedCount = 0;

  for (const row of sorted) {
    const dateStr = String(row.transaction_date ?? '').slice(0, 10);
    const dateMs = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? Date.parse(`${dateStr}T00:00:00Z`) : NaN;
    const price = Number(row.transaction_price ?? 0);
    const bArea = Number(row.building_area ?? 0);
    const lArea = Number(row.land_area ?? 0);
    const rd = (row.raw_data && typeof row.raw_data === 'object' ? row.raw_data : {}) as Record<string, unknown>;
    const sigungu = String(row.sigungu_code ?? rd.sigunguCode ?? row.district ?? '').trim();
    const dong = String(row.dong ?? '').trim();
    const addr = String(row.address ?? '').replace(/\s+/g, ' ').trim();

    if (price > 0 && bArea > 0 && Number.isFinite(dateMs) && (addr || dong)) {
      const key = `${sigungu}|${dong}|${addr}|${bArea.toFixed(2)}|${lArea.toFixed(2)}|${Math.round(price)}`;
      const prev = lastIndexByKey.get(key);
      if (prev && Math.abs(dateMs - prev.dateMs) <= windowDays * 86_400_000) {
        // 같은 물건·같은 금액이 60일 내 재등장 → 최신 계약일 행으로 교체해 중복 제거
        kept[prev.idx] = row;
        lastIndexByKey.set(key, { idx: prev.idx, dateMs });
        removedCount += 1;
        continue;
      }
      lastIndexByKey.set(key, { idx: kept.length, dateMs });
    }
    kept.push(row);
  }

  return { deduplicated: kept, removedCount };
}

export function resolveMonthlyTxWindowStartDate(
  anchorYearMonth?: string,
  months = 6,
  now = new Date(),
): string {
  const safeMonths = Math.max(2, Math.min(13, Math.floor(months)));
  let year: number;
  let month: number;
  if (anchorYearMonth && /^\d{4}-\d{2}$/.test(anchorYearMonth)) {
    year = Number(anchorYearMonth.slice(0, 4));
    month = Number(anchorYearMonth.slice(5, 7));
  } else {
    const kst = new Date(now.getTime() + 9 * 3_600_000);
    year = kst.getUTCFullYear();
    month = kst.getUTCMonth() + 1;
  }
  const start = new Date(Date.UTC(year, month - 1 - (safeMonths - 1), 1));
  return `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function resolveMonthlyTxWindowEndDateExclusive(
  anchorYearMonth?: string,
  now = new Date(),
): string {
  let year: number;
  let month: number;
  if (anchorYearMonth && /^\d{4}-\d{2}$/.test(anchorYearMonth)) {
    year = Number(anchorYearMonth.slice(0, 4));
    month = Number(anchorYearMonth.slice(5, 7));
  } else {
    const kst = new Date(now.getTime() + 9 * 3_600_000);
    year = kst.getUTCFullYear();
    month = kst.getUTCMonth() + 1;
  }
  const next = new Date(Date.UTC(year, month, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/** 한국은행 공식 기준금리 월말 확정 이력 (금통위 의결 기준 — 동월 가산폭 정합 비교 SSOT) */
const OFFICIAL_BOK_BASE_RATE_BY_YM: Readonly<Record<string, number>> = {
  '202501': 3.0,
  '202502': 2.75,
  '202503': 2.75,
  '202504': 2.75,
  '202505': 2.5,
  '202506': 2.5,
  '202507': 2.5,
  '202508': 2.5,
  '202509': 2.5,
  '202510': 2.5,
  '202511': 2.5,
  '202512': 2.5,
  '202601': 2.5,
  '202602': 2.5,
  '202603': 2.5,
  '202604': 2.5,
  '202605': 2.5,
  '202606': 2.5,
  '202607': 2.75,
  '202608': 3.0,
  '202609': 3.0,
  '202610': 3.0,
  '202611': 3.25,
};

export interface BokBaseRateHistoryPoint {
  ym: string;
  ratePct: number;
}

function normalizeYm6(raw: string): string {
  const digits = String(raw ?? '').replace(/[^0-9]/g, '');
  if (digits.length === 6) return digits;
  if (digits.length === 4) return `20${digits}`;
  return '';
}

function resolveBokBaseRateForYm(
  ymOrPeriod: string,
  history?: readonly BokBaseRateHistoryPoint[],
): number | null {
  const key = normalizeYm6(ymOrPeriod);
  if (!key) return null;
  if (Array.isArray(history) && history.length > 0) {
    const exact = history.find((h) => normalizeYm6(h.ym) === key);
    if (exact && Number.isFinite(exact.ratePct)) return exact.ratePct;
    const earlier = [...history]
      .map((h) => ({ k: normalizeYm6(h.ym), v: h.ratePct }))
      .filter((h) => h.k && h.k <= key && Number.isFinite(h.v))
      .sort((a, b) => b.k.localeCompare(a.k))[0];
    if (earlier) return earlier.v;
    // 전달된 이력 배열이 모두 조회 구간 이후의 미래 월(예: 테스트용 202612 단독)뿐이면 결측('이력 없음') 상태를 보존한다.
    const hasAnyNonFutureHistory = history.some((h) => {
      const hk = normalizeYm6(h.ym);
      return Boolean(hk) && hk <= '202611';
    });
    if (!hasAnyNonFutureHistory) return null;
  }
  // F08 수정: DB 스냅샷에 과거 월(예: 202605) 기준금리가 누락된 경우 공식 한은 월말 이력 SSOT(2.50%)로 보충하며 최신월(3.00%)을 거슬러 오적용하지 않는다.
  if (key in OFFICIAL_BOK_BASE_RATE_BY_YM) {
    return OFFICIAL_BOK_BASE_RATE_BY_YM[key];
  }
  return null;
}

function toKoMonthLabel(label?: string): string {
  const m = String(label ?? '').match(/^\d{2}\.(\d{2})$/);
  return m ? `${parseInt(m[1], 10)}월` : String(label ?? '');
}

function buildBokBuyerImplication(params: {
  primaryDistrict: string;
  loanRatePct: number;
  sameMonthBaseRatePct: number | null;
  latestPolicyRatePct: number | null;
  hasSubsequentPolicyHike: boolean;
  firstPeriodLabel?: string;
  firstLoanRatePct?: number;
  latestPeriodLabel?: string;
  audienceRole?: 'owner' | 'buyer';
}): string {
  const hasBase = params.sameMonthBaseRatePct !== null && Number.isFinite(params.sameMonthBaseRatePct);
  const spreadPct = hasBase
    ? Math.round((params.loanRatePct - (params.sameMonthBaseRatePct as number)) * 100) / 100
    : null;
  const spreadAbsStr = spreadPct !== null ? Math.abs(spreadPct).toFixed(2) : '';
  const hasTrend =
    typeof params.firstLoanRatePct === 'number' &&
    Boolean(params.firstPeriodLabel) &&
    Boolean(params.latestPeriodLabel);
  const periodDiff = hasTrend
    ? Math.round((params.loanRatePct - params.firstLoanRatePct!) * 100) / 100
    : 0;
  const mLabelNum = params.latestPeriodLabel?.match(/\.(\d{2})$/)?.[1] ?? params.latestPeriodLabel?.match(/^(\d{1,2})월$/)?.[1];
  const latestMonthNum = mLabelNum ? `${parseInt(mLabelNum, 10)}월` : '해당 월';
  const compareClause = hasBase
    ? spreadPct! > 0
      ? `${latestMonthNum} 당시 한국은행 기준금리(연 ${(params.sameMonthBaseRatePct as number).toFixed(2)}%)보다 ${spreadAbsStr}%p 높았습니다.`
      : spreadPct! < 0
        ? `${latestMonthNum} 당시 한국은행 기준금리(연 ${(params.sameMonthBaseRatePct as number).toFixed(2)}%)보다 ${spreadAbsStr}%p 낮았습니다.`
        : `${latestMonthNum} 당시 한국은행 기준금리(연 ${(params.sameMonthBaseRatePct as number).toFixed(2)}%)와 같았습니다.`
    : `${latestMonthNum} 기준금리 이력이 확인되지 않아 동월 기준금리 격차는 산출하지 않았습니다.`;
  const trendLead = hasTrend
    ? `예금은행 신규 기업대출금리(잠정)가 ${toKoMonthLabel(params.firstPeriodLabel)} 연 ${params.firstLoanRatePct!.toFixed(2)}%에서 ${toKoMonthLabel(params.latestPeriodLabel)} 연 ${params.loanRatePct.toFixed(2)}%로 ${
        periodDiff > 0
          ? `${periodDiff.toFixed(2)}%p 올라`
          : periodDiff < 0
            ? `${Math.abs(periodDiff).toFixed(2)}%p 내려`
            : '유지되며'
      }, ${compareClause}`
    : `예금은행 신규 기업대출금리(연 ${params.loanRatePct.toFixed(2)}%)가 ${compareClause}`;
  const subsequentNote =
    params.hasSubsequentPolicyHike && params.latestPolicyRatePct !== null
      ? ` 이후 인상된 기준금리(연 ${params.latestPolicyRatePct.toFixed(2)}%)는 해당 월 대출금리에 아직 반영 전이므로`
      : '';

  if (params.audienceRole === 'owner') {
    return `${trendLead}${subsequentNote ? `${subsequentNote},` : ''} 대출 만기에 앞서 금융사별 대환 금리와 고정·변동 비중, 일부 상환 여부를 비교해 보시길 권합니다.`;
  }
  return `${trendLead}${subsequentNote ? `${subsequentNote},` : ''} 매입 검토 시 운영비를 뺀 순임대수입으로 대출 이자를 감당할 수 있는지 실제 대출 견적으로 확인해 보시길 권합니다.`;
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
  audienceRole: 'owner' | 'buyer' = 'buyer',
  bokBaseRates?: readonly BokBaseRateHistoryPoint[],
  compactHighlightValue = false,
): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const hasLiveRates = Array.isArray(rates) && rates.length >= 2;
  const singleLivePoint = Array.isArray(rates) && rates.length === 1 ? rates[0] : null;
  const hasExplicitBaseRates = Array.isArray(bokBaseRates) && bokBaseRates.length > 0;
  const latestPolicyPoint: { ym: string; ratePct: number } | null = (() => {
    if (hasExplicitBaseRates) {
      const top = [...bokBaseRates!]
        .filter((h) => Number.isFinite(h.ratePct))
        .sort((a, b) => normalizeYm6(b.ym).localeCompare(normalizeYm6(a.ym)))[0];
      return top ? { ym: normalizeYm6(top.ym), ratePct: top.ratePct } : null;
    }
    const officialTop = Object.entries(OFFICIAL_BOK_BASE_RATE_BY_YM).sort(([a], [b]) => b.localeCompare(a))[0];
    return officialTop ? { ym: officialTop[0], ratePct: officialTop[1] } : null;
  })();
  const latestPolicyRatePct: number | null = latestPolicyPoint?.ratePct ?? null;
  const hikeDateLabel =
    latestPolicyPoint?.ym === '202611' && latestPolicyPoint.ratePct === 3.25
      ? '11.26'
      : latestPolicyPoint?.ym
        ? `${parseInt(latestPolicyPoint.ym.slice(4, 6), 10)}월`
        : '이후';

  // bokLoanRates < 2 일 때 임의의 4개월 시계열(+0.15/+0.08) 창작 금지: 정적 시장 기준치 횡단면만 표시
  const liveSlice = hasLiveRates ? rates!.slice(-6) : [];
  const series: MonthlyChartSeriesPoint[] = hasLiveRates
    ? liveSlice.map((pt) => {
        const monthBase = resolveBokBaseRateForYm(pt.ym || pt.periodLabel, bokBaseRates);
        const mPeriod = pt.periodLabel.match(/^\d{2}\.(\d{2})$/)?.[1] ?? pt.periodLabel.match(/^(\d{1,2})월$/)?.[1];
      const unifiedLabel = mPeriod ? `${parseInt(mPeriod, 10)}월` : toKoMonthLabel(pt.periodLabel);
      return {
          label: unifiedLabel,
          primaryValue: pt.corporateLoanRatePct,
          ...(monthBase !== null ? { secondaryValue: monthBase } : {}),
          displayPrimary: `연 ${pt.corporateLoanRatePct.toFixed(2)}%`,
          displaySecondary: monthBase !== null ? `월말 기준 연 ${monthBase.toFixed(2)}%` : '기준금리 이력 없음',
        };
      })
    : [
        ...(latestPolicyRatePct !== null
          ? [
              {
                label: '기준금리',
                primaryValue: latestPolicyRatePct,
                secondaryValue: meta.capRatePct,
                displayPrimary: `연 ${latestPolicyRatePct.toFixed(2)}%`,
                displaySecondary: '공식·한국은행',
              },
            ]
          : []),
        {
          label: '가정 수익률(당사 예시)',
          primaryValue: meta.capRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${meta.capRatePct.toFixed(2)}%`,
          displaySecondary: '당사 예시 · 총임대료',
        },
        {
          label: singleLivePoint ? `${singleLivePoint.periodLabel} 대출` : '상업담보 대출',
          primaryValue: singleLivePoint
            ? singleLivePoint.corporateLoanRatePct
            : COMMERCIAL_MORTGAGE.interestRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${(singleLivePoint ? singleLivePoint.corporateLoanRatePct : COMMERCIAL_MORTGAGE.interestRatePct).toFixed(2)}%`,
          displaySecondary: singleLivePoint ? '단일월 관측' : '담보 금리',
        },
        {
          label: '신축 PF 대출',
          primaryValue: DEVELOPMENT_PF.mainPF.interestRatePct,
          secondaryValue: meta.capRatePct,
          displayPrimary: `연 ${DEVELOPMENT_PF.mainPF.interestRatePct.toFixed(2)}%`,
          displaySecondary: '개발 금융',
        },
      ];

  const latestRate = hasLiveRates
    ? (series[series.length - 1]?.primaryValue ?? COMMERCIAL_MORTGAGE.interestRatePct)
    : (singleLivePoint?.corporateLoanRatePct ?? COMMERCIAL_MORTGAGE.interestRatePct);
  const latestLiveYm = hasLiveRates ? liveSlice[liveSlice.length - 1]?.ym || '' : '';
  const sameMonthBaseRatePct: number | null = hasLiveRates
    ? resolveBokBaseRateForYm(latestLiveYm || series[series.length - 1]?.label || '', bokBaseRates)
    : latestPolicyRatePct;
  const firstMonthBaseRatePct: number | null = hasLiveRates
    ? (typeof series[0]?.secondaryValue === 'number' ? series[0].secondaryValue : sameMonthBaseRatePct)
    : latestPolicyRatePct;
  const hasSubsequentPolicyHike =
    hasLiveRates &&
    sameMonthBaseRatePct !== null &&
    latestPolicyRatePct !== null &&
    Math.round((latestPolicyRatePct - sameMonthBaseRatePct) * 100) > 0;
  const prevRate = hasLiveRates && series.length >= 2 ? series[series.length - 2] : null;
  const firstRatePt = hasLiveRates && series.length >= 2 ? series[0] : null;
  const momDiffPct = prevRate ? Math.round((latestRate - prevRate.primaryValue) * 100) / 100 : null;
  const spreadOverSameMonthBasePct =
    sameMonthBaseRatePct !== null ? Math.round((latestRate - sameMonthBaseRatePct) * 100) / 100 : null;
  const gapPct = Math.round((meta.capRatePct - latestRate) * 100) / 100;
  const rebOfficeRegion = regionKey === 'cbd' ? '도심' : meta.primaryDistrict;

  const latestPeriodLabel = hasLiveRates ? series[series.length - 1].label : '';
  const mLatestShort = latestPeriodLabel.match(/\.(\d{2})$/)?.[1] ?? latestPeriodLabel.match(/^(\d{1,2})월$/)?.[1];
  const latestMonthShort = mLatestShort ? `${parseInt(mLatestShort, 10)}월` : '동월';
  const momText =
    momDiffPct !== null && prevRate
      ? `전월비 ${momDiffPct >= 0 ? '+' : ''}${momDiffPct.toFixed(2)}%p`
      : '';
  const stepBaseDisplay =
    sameMonthBaseRatePct === null
      ? '기준금리 이력 없음'
      : firstMonthBaseRatePct !== null && firstMonthBaseRatePct !== sameMonthBaseRatePct
        ? `연 ${firstMonthBaseRatePct.toFixed(2)}→${sameMonthBaseRatePct.toFixed(2)}%`
        : `연 ${sameMonthBaseRatePct.toFixed(2)}%`;
  const spreadSignedText =
    spreadOverSameMonthBasePct !== null
      ? `동월 기준금리 대비 ${spreadOverSameMonthBasePct >= 0 ? '+' : ''}${spreadOverSameMonthBasePct.toFixed(2)}%p`
      : '동월 기준금리 이력 없음';
  const liveMonthCountLabel = `${series.length}개월 공식 추이`;
  const normalizedLatestYm =
    /^\d{6}$/.test(latestLiveYm)
      ? `${latestLiveYm.slice(0, 4)}-${latestLiveYm.slice(4, 6)}`
      : /^\d{2}\.\d{2}$/.test(latestPeriodLabel)
        ? `20${latestPeriodLabel.slice(0, 2)}-${latestPeriodLabel.slice(3, 5)}`
        : latestPeriodLabel;
  const loanReleaseNote =
    normalizedLatestYm === '2026-10' ? '2026-11-25 공표' : '익월 공표';
  return {
    id: `${regionKey}-bok_loan_rate_cap_spread`,
    regionKey,
    regionLabel: hasLiveRates ? '한국은행 공식 금리' : stripRegionAbbrev(regionLabel),
    chartType: 'bok_loan_rate_cap_spread',
    title: hasLiveRates
      ? '기업대출금리·동월 기준금리 추이'
      : `${rebOfficeRegion} 오피스 금리·수익률 비교 예시`,
    subtitle: hasLiveRates
      ? `예금은행 신규 기업대출금리(한국은행 경제통계시스템(ECOS), 연 %) ${liveMonthCountLabel}`
      : '공식 한국은행 기준금리와 당사 참고 시뮬레이션(총임대료 기준 · 공실/운영비 미차감) 비교',
    authorityLabel: hasLiveRates
      ? `한국은행 경제통계시스템(ECOS) 예금은행 기업대출금리(${normalizedLatestYm} 잠정치 · ${loanReleaseNote}) | 한국은행 월말 기준금리(${normalizedLatestYm} ${
          sameMonthBaseRatePct !== null ? `연 ${sameMonthBaseRatePct.toFixed(2)}%` : '이력 없음'
        }${
          hasSubsequentPolicyHike && latestPolicyRatePct !== null
            ? ` · 이후 인상 연 ${latestPolicyRatePct.toFixed(2)}% 반영 전`
            : ''
        })`
      : '한국은행 기준금리 공식 발표 | 당사 참고 시뮬레이션(공식 통계 아님)',
    asOf: hasLiveRates
      ? `${normalizedLatestYm} 잠정 (${loanReleaseNote})`
      : '시장 기준 참고치 기준',
    unit: '%',
    ...(hasLiveRates ? { secondaryUnit: '동월 월말 기준금리' } : {}),
    highlightMetric: {
      label: hasLiveRates
        ? compactHighlightValue
          ? `${latestMonthShort} 기업대출(잠정) · 기준금리`
          : `기업대출금리(${latestPeriodLabel} 잠정) · 동월 기준금리`
        : '당사 참고 예시 · 대출금리 vs 가정 수익률',
      value: hasLiveRates
        ? `대출 연 ${latestRate.toFixed(2)}% · ${compactHighlightValue ? '기준' : `${latestMonthShort} 기준금리`} ${
            sameMonthBaseRatePct !== null ? `연 ${sameMonthBaseRatePct.toFixed(2)}%` : '이력 없음'
          }`
        : `대출 연 ${latestRate.toFixed(2)}% vs 가정 연 ${meta.capRatePct.toFixed(2)}% (${gapPct >= 0 ? `가정 수익률이 ${Math.abs(gapPct).toFixed(2)}%p 높음` : `대출금리가 ${Math.abs(gapPct).toFixed(2)}%p 높음`})`,
      deltaText: hasLiveRates
        ? compactHighlightValue
          ? `${momText ? `${momText} · ` : ''}금리차 ${
              spreadOverSameMonthBasePct !== null
                ? `${spreadOverSameMonthBasePct >= 0 ? '+' : ''}${spreadOverSameMonthBasePct.toFixed(2)}%p`
                : '미산출'
            }${
              hasSubsequentPolicyHike && latestPolicyRatePct !== null
                ? ` (${hikeDateLabel} 연 ${latestPolicyRatePct.toFixed(2)}% 반영 전)`
                : ''
            }`
          : `${momText ? `${momText} · ` : ''}${spreadSignedText}${
              hasSubsequentPolicyHike && latestPolicyRatePct !== null
                ? ` · ${hikeDateLabel} 인상(연 ${latestPolicyRatePct.toFixed(2)}%) 반영 전`
                : ''
            }`
        : '당사 참고 가정 · 총임대료 기준(공실·운영비 미차감)',
      tone: hasLiveRates ? 'neutral' : gapPct >= 0 ? 'positive' : 'neutral',
    },
    series,
    ...(sameMonthBaseRatePct !== null
      ? {
          referenceLine: {
            label: hasLiveRates
              ? `동월 한은 기준금리 계단선 (${stepBaseDisplay})`
              : '한국은행 기준금리 (공식)',
            value: sameMonthBaseRatePct,
            displayValue: hasLiveRates ? stepBaseDisplay : `연 ${(latestPolicyRatePct ?? sameMonthBaseRatePct).toFixed(2)}%`,
          },
        }
      : {}),
    buyerImplication: buildBokBuyerImplication({
      primaryDistrict: meta.primaryDistrict,
      loanRatePct: latestRate,
      sameMonthBaseRatePct,
      latestPolicyRatePct,
      hasSubsequentPolicyHike,
      firstPeriodLabel: firstRatePt?.label,
      firstLoanRatePct: firstRatePt?.primaryValue,
      latestPeriodLabel,
      audienceRole,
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
  completenessStatusInput?: 'complete' | 'partial' | 'confirmed_zero' | 'missing',
): MonthlyRegionalChart {
  const meta = REGION_BENCHMARK_META[regionKey];
  const validRows = Array.isArray(txRows)
    ? txRows.filter((r) => isWholeBuildingDbRow(r) && typeof r.transaction_price === 'number' && r.transaction_price > 0)
    : [];

  let b30_100 = 0;
  let b100_300 = 0;
  let b300_500 = 0;

  for (const r of validRows) {
    const { code } = classifyCreDealPriceBandKrw(Number(r.transaction_price), {
      metricKind: 'sale_price',
    });
    if (code === 'b30_100') b30_100 += 1;
    else if (code === 'b100_300') b100_300 += 1;
    else if (code === 'b300_500') b300_500 += 1;
  }

  const bandTotal = b30_100 + b100_300 + b300_500;
  const isTruncated = completenessStatusInput === 'partial' || completenessStatusInput === 'missing';
  const hasLive = bandTotal >= 3 && !isTruncated;
  const effectiveCompleteness: 'complete' | 'partial' | 'confirmed_zero' | 'missing' =
    completenessStatusInput ?? (bandTotal === 0 ? 'confirmed_zero' : 'complete');

  // 표본이 3건 미만이거나 수집이 불완전(partial/missing)일 때 임의 비중(%) 창작 금지 — 실제 관측 건수 또는 빈 배열만 반환
  if (!hasLive) {
    const observedCount = bandTotal;
    const observedSeries: MonthlyChartSeriesPoint[] =
      observedCount === 0
        ? []
        : [
            {
              label: '30~100억',
              primaryValue: b30_100,
              displayPrimary: `${b30_100}건`,
              displaySecondary: isTruncated ? '일부 집계' : '표본 부족',
            },
            {
              label: '100~300억',
              primaryValue: b100_300,
              displayPrimary: `${b100_300}건`,
              displaySecondary: isTruncated ? '일부 집계' : '표본 부족',
            },
            {
              label: '300~500억',
              primaryValue: b300_500,
              displayPrimary: `${b300_500}건`,
              displaySecondary: isTruncated ? '일부 집계' : '표본 부족',
            },
          ];

    const statusNote = isTruncated
      ? '표본 일부만 수집됨 (비중 산출 보류)'
      : MOLIT_BAND_INSUFFICIENT_DATA_NOTE;

    return {
      id: `${regionKey}-molit_price_band_mix`,
      regionKey,
      regionLabel,
      chartType: 'molit_price_band_mix',
      title: `${meta.primaryDistrict} 금액대별 통건물 실거래 비중`,
      subtitle: statusNote,
      authorityLabel: isTruncated
        ? '국토교통부 실거래가 공개시스템 (일부 수집 · 상한 도달)'
        : '국토교통부 실거래가 공개시스템 (표본 대기)',
      asOf: statusNote,
      unit: '건',
      highlightMetric: {
        label: '실거래 표본 현황',
        value:
          observedCount > 0
            ? `관측 ${observedCount}건 (비중 산출 보류)`
            : isTruncated
              ? '일부 구간 수집 실패'
              : '관측 0건 (표본 부족)',
        deltaText: statusNote,
        tone: 'neutral',
      },
      series: observedSeries,
      buyerImplication: `${statusNote} — 30~500억 구간 통건물 실거래 3건 이상이 완전 집계되면 비중(%)이 산출됩니다.`,
      isPlaceholder: true,
      placeholderNotice: statusNote,
      sourceMode: 'reference_benchmark',
      completenessStatus: effectiveCompleteness,
      isProvisional: isTruncated,
    };
  }

  const total = Math.max(1, bandTotal);
  const pct30To100 = Math.round((b30_100 / total) * 100);
  const pct100To300 = Math.round((b100_300 / total) * 100);
  const pct300To500 = Math.max(0, 100 - pct30To100 - pct100To300);

  const series: MonthlyChartSeriesPoint[] = [
    {
      label: '30~100억',
      primaryValue: pct30To100,
      secondaryValue: b30_100,
      displayPrimary: `${pct30To100}%`,
      displaySecondary: `${b30_100}건`,
    },
    {
      label: '100~300억',
      primaryValue: pct100To300,
      secondaryValue: b100_300,
      displayPrimary: `${pct100To300}%`,
      displaySecondary: `${b100_300}건`,
    },
    {
      label: '300~500억',
      primaryValue: pct300To500,
      secondaryValue: b300_500,
      displayPrimary: `${pct300To500}%`,
      displaySecondary: `${b300_500}건`,
    },
  ];

  const topBand = [...series].sort((a, b) => b.primaryValue - a.primaryValue)[0];

  return {
    id: `${regionKey}-molit_price_band_mix`,
    regionKey,
    regionLabel,
    chartType: 'molit_price_band_mix',
    title: `${meta.primaryDistrict} 금액대별 통건물 실거래 비중`,
    subtitle: '30~100억 · 100~300억 · 300~500억(500억 포함) 매매 비중(%)',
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
    completenessStatus: 'complete',
  };
}

function isWholeBuildingDbRow(row: DbTransactionRow): boolean {
  const bType = String(row.building_type ?? '').trim();
  const uType = String(row.usage_type ?? '').trim();
  if (bType === '집합' || uType === '집합') return false;
  const cdeal = String(row.cdeal_type ?? '').trim();
  if (cdeal === 'O') return false;
  const shareType = String(row.share_dealing_type ?? '').trim();
  if (shareType === '지분') return false;
  const raw = row.raw_data && typeof row.raw_data === 'object' ? row.raw_data : null;
  if (raw) {
    const rawObj = raw as Record<string, unknown>;
    if (
      String(rawObj.buildingType ?? '') === '집합' ||
      String(rawObj.cdeal_type ?? '') === 'O' ||
      String(rawObj.shareDealingType ?? '') === '지분'
    ) {
      return false;
    }
    const rawStr = String(rawObj.raw ?? '');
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
  audienceRole: 'owner' | 'buyer' = 'buyer',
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
    return buildReferenceFinancingCostChart(regionKey, preset.label, audienceRole);
  }
  if (chartType === 'bok_loan_rate_cap_spread') {
    return buildBokLoanRateChart(regionKey, preset.label, undefined, audienceRole);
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
  audienceRole: 'owner' | 'buyer' = 'buyer',
  opts?: { includeConstructionCostChart?: boolean },
): MonthlyRegionalChart[] {
  const pair: readonly [MonthlyChartType, MonthlyChartType] =
    typeof pairOrId === 'string'
      ? (ALL_PAIR_MAP[pairOrId] ?? ALL_PAIR_MAP.molit_bok)
      : pairOrId;

  const charts = [
    buildReferenceChartByType(regionKeyInput, pair[0], audienceRole),
    buildReferenceChartByType(regionKeyInput, pair[1], audienceRole),
  ];
  if (opts?.includeConstructionCostChart === false) {
    return charts.filter((c) => c.chartType !== 'reference_cost_financing');
  }
  if (
    charts.length === 2 &&
    charts[0].chartType === 'reference_cost_financing' &&
    charts[1].chartType === 'bok_loan_rate_cap_spread'
  ) {
    return [charts[1], charts[0]];
  }
  return charts;
}

export interface DbTransactionRow {
  transaction_date?: string | null;
  transaction_price?: number | null;
  building_area?: number | null;
  land_area?: number | null;
  sigungu_code?: string | null;
  district?: string | null;
  dong?: string | null;
  address?: string | null;
  usage_type?: string | null;
  building_type?: string | null;
  cdeal_type?: string | null;
  share_dealing_type?: string | null;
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
  audienceRole?: 'owner' | 'buyer';
  includeConstructionCostChart?: boolean;
  transactions?: readonly DbTransactionRow[];
  rentalRows?: readonly DbRentalTrendRow[];
  commercialRows?: readonly DbCommercialDistrictRow[];
  bokLoanRates?: readonly BokMonthlyLoanRatePoint[];
  bokBaseRates?: readonly BokBaseRateHistoryPoint[];
  txCompletenessStatus?: 'complete' | 'partial' | 'confirmed_zero' | 'missing';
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

  // 1. 통건물 실거래 월별 집계 (60일 롤링 동일 물건 중복 제거 · 연면적/대지면적 엄격 분리 · 원시 소수 중앙값 후 반올림)
  let liveTxChart: MonthlyRegionalChart | null = null;
  const rawTxRows = Array.isArray(input.transactions) ? input.transactions : [];
  const { deduplicated: txRows, removedCount: dedupRemovedCount } = deduplicateWholeBuildingTxRows(rawTxRows);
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
          cur.gfaPyeongPrices.push(price / gfaPyeong / 10_000);
          totalGfaSamples += 1;
        }
      }

      const landArea = typeof r.land_area === 'number' ? r.land_area : 0;
      if (landArea > 0) {
        const landPyeong = landArea * 0.3025;
        if (landPyeong > 0) {
          cur.landPyeongPrices.push(price / landPyeong / 10_000);
          totalLandSamples += 1;
        }
      }

      bucket.set(ym, cur);
    }

    const monthKeysForSpan = Array.from(bucket.keys());
    if (typeof input.yearMonth === 'string' && /^\d{4}-\d{2}$/.test(input.yearMonth)) {
      monthKeysForSpan.push(input.yearMonth);
    }
    const sortedMonths = buildContiguousMonths(monthKeysForSpan, 13).slice(-6);
    if (sortedMonths.length >= 2) {
      // 연면적(building_area > 0) 우선 사용, 연면적 표본이 전혀 없고 대지면적(land_area > 0)만 있을 때만 '대지 평당가'로 명시 분리 (혼합 평균·중앙값 절대 금지)
      const useLandBasis = totalGfaSamples === 0 && totalLandSamples > 0;
      const unitBasisLabel = useLandBasis ? '대지 평당가' : '연면적 평당가';
      const unitAreaPrefix = useLandBasis ? '대지' : '연면적';

      const latestYm = sortedMonths[sortedMonths.length - 1];
      const latestIsProvisional = isMonthProvisionalKst(latestYm);
      const series: MonthlyChartSeriesPoint[] = sortedMonths.map((ym, idx) => {
        const b = bucket.get(ym) ?? { count: 0, gfaPyeongPrices: [], landPyeongPrices: [] };
        const isProvRow = idx === sortedMonths.length - 1 && latestIsProvisional;
        const baseLabel = `${Number(ym.slice(5, 7))}월`;
        const label = isProvRow ? `${baseLabel}(잠정)` : baseLabel;
        if (b.count === 0) {
          return {
            label,
            primaryValue: 0,
            displayPrimary: '표본 없음',
          };
        }
        const targetSamples = useLandBasis ? b.landPyeongPrices : b.gfaPyeongPrices;
        const medianPyeongManwon =
          b.count >= 3 && targetSamples.length >= 3
            ? computeExactMedianManwon(targetSamples)
            : undefined;
        return {
          label,
          primaryValue: b.count,
          ...(medianPyeongManwon !== undefined ? { secondaryValue: medianPyeongManwon } : {}),
          displayPrimary: `${b.count}건`,
          displaySecondary:
            medianPyeongManwon !== undefined
              ? `${medianPyeongManwon.toLocaleString()}만`
              : '표본 부족',
        };
      });
      const completedLastIdx = latestIsProvisional && series.length >= 2 ? series.length - 2 : series.length - 1;
      const completedPrevIdx = Math.max(0, completedLastIdx - 1);
      const completedLast = series[completedLastIdx];
      const completedPrev = series[completedPrevIdx];
      const diff = completedLast.primaryValue - completedPrev.primaryValue;
      const latest = series[series.length - 1];
      const isIncompleteFetch =
        input.txCompletenessStatus === 'partial' || input.txCompletenessStatus === 'missing';
      const priorClosedSlice = series.slice(0, completedLastIdx).filter((s) => s.primaryValue > 0);
      const priorAvg =
        priorClosedSlice.length >= 3
          ? priorClosedSlice.reduce((acc, s) => acc + s.primaryValue, 0) / priorClosedSlice.length
          : null;

      // 최근 3개 마감월 개별 표본 통합 참고 중앙값 (저표본·고편차 월 보강)
      const rolling3mYms = sortedMonths.slice(Math.max(0, completedLastIdx - 2), completedLastIdx + 1);
      const rolling3mWindow = series.slice(Math.max(0, completedLastIdx - 2), completedLastIdx + 1);
      const rolling3mCount = rolling3mWindow.reduce((sum, pt) => sum + Math.max(0, pt.primaryValue), 0);
      const rolling3mSamples = rolling3mYms.flatMap((ym) => {
        const b = bucket.get(ym);
        return b ? (useLandBasis ? b.landPyeongPrices : b.gfaPyeongPrices) : [];
      });
      const rolling3mMedianManwon =
        rolling3mSamples.length >= 3 ? computeExactMedianManwon(rolling3mSamples) : undefined;
      const rolling3mLabelRange =
        rolling3mWindow.length >= 2
          ? `${rolling3mWindow[0].label}~${completedLast.label}`
          : completedLast.label;
      const rolling3mRefBadge =
        rolling3mMedianManwon !== undefined
          ? `${rolling3mLabelRange} 참고 중앙값 ${rolling3mMedianManwon.toLocaleString()}만 원(${rolling3mSamples.length}건)`
          : rolling3mCount >= 3
            ? `${rolling3mLabelRange} 누적 ${rolling3mCount}건`
            : '';

      const completedDeltaLabel = isIncompleteFetch
        ? '일부 구간만 수집됨 · 전월 대비 증감 미산출'
        : completedLast.primaryValue <= 2 && priorAvg !== null && priorAvg >= 5 && diff < 0
          ? `전월(${completedPrev.label} ${completedPrev.displayPrimary}) 대비 ${diff}건 · ${priorClosedSlice[0].label}~${completedPrev.label} 월평균 ${priorAvg.toFixed(1)}건`
          : diff > 0
            ? `전월(${completedPrev.label}) 대비 +${diff}건`
            : diff < 0
              ? `전월(${completedPrev.label}) 대비 ${diff}건`
              : `전월(${completedPrev.label})과 동일`;
      const hasAnyMedianSample = series.some((pt) => pt.secondaryValue !== undefined);
      const dbRegionBadgeLabel =
        regionKey === 'ybd'
          ? '영등포·여의도 권역'
          : regionKey === 'seoul_all'
            ? '서울 전체 권역'
            : stripRegionAbbrev(preset.label);
      const dbDistrictHeading =
        regionKey === 'ybd'
          ? '영등포구(여의도 포함)'
          : regionKey === 'seongsu'
            ? '성동구 전체(성수동 포함)'
            : regionKey === 'seoul_all'
              ? '서울 전체'
              : meta.primaryDistrict;
      const dbSigunguScope = REGION_SIGUNGU_SCOPE_LABEL[regionKey];
      const dedupFootnote = dedupRemovedCount > 0 ? ' · 60일 내 동일물건 재신고 중복 제거' : '';
      const deltaWithRolling =
        completedLast.secondaryValue === undefined && rolling3mRefBadge
          ? `${completedDeltaLabel} · ${rolling3mRefBadge}`
          : latestIsProvisional
            ? `${completedDeltaLabel} · ${latest.label} ${latest.displayPrimary}`
            : completedDeltaLabel;
      liveTxChart = {
        id: `${regionKey}-molit_tx_price_trend`,
        regionKey,
        regionLabel: dbRegionBadgeLabel,
        chartType: 'molit_tx_price_trend',
        title: hasAnyMedianSample
          ? `${dbDistrictHeading} 통건물 월별 실거래량 · ${unitBasisLabel} 중앙값`
          : `${dbDistrictHeading} 통건물 월별 실거래 건수 추이`,
        subtitle: hasAnyMedianSample
          ? `막대: 월 거래건수(건) · 하단: ${unitBasisLabel} 중앙값(만원/평)`
          : '막대: 월별 통건물 실거래 신고 건수(건)',
        authorityLabel: hasAnyMedianSample
          ? `국토교통부 실거래가 공개시스템 공개자료 자체 집계 (${dbSigunguScope} 일반 통건물 · 5억 이상 · 해제·지분 제외${dedupFootnote} · ${unitBasisLabel} 중앙값 · 3건 미만 미산출)`
          : `국토교통부 실거래가 공개시스템 공개자료 자체 집계 (${dbSigunguScope} 일반 통건물 · 5억 이상 · 해제·지분 제외${dedupFootnote} · 신고기한 30일 반영)`,
        asOf: isIncompleteFetch
          ? `${sortedMonths[completedLastIdx]} 일부 수집 (상한/오류로 누락 가능)`
          : latestIsProvisional
            ? `${sortedMonths[completedLastIdx]} 마감 · ${latestYm} 신고 집계 중`
            : `${latestYm} 마감 집계`,
        unit: '건',
        secondaryUnit: '만원/평',
        isProvisional: latestIsProvisional || isIncompleteFetch,
        completenessStatus: input.txCompletenessStatus ?? 'complete',
        highlightMetric: {
          label: isIncompleteFetch
            ? `최근 관측 거래건수 (일부 수집) · 중앙 ${unitBasisLabel}`
            : latestIsProvisional
              ? `${completedLast.label} 마감 실거래 요약`
              : `최근 집계 실거래 요약`,
          value: completedLast.displaySecondary && completedLast.secondaryValue !== undefined
            ? `${completedLast.displayPrimary} · ${unitAreaPrefix} 평당가 중앙값 ${completedLast.displaySecondary} 원`
            : `${completedLast.displayPrimary} · 평당가 표본 부족(3건 미만)`,
          deltaText: isIncompleteFetch ? completedDeltaLabel : deltaWithRolling,
          tone: isIncompleteFetch ? 'neutral' : diff >= 0 ? 'positive' : 'neutral',
        },
        series,
        buyerImplication: (() => {
          const base = `${dbDistrictHeading} 일반 통건물(5억 이상) 실거래가 ${completedLast.label} 마감 기준 ${completedLast.displayPrimary} 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.`;
          if (rolling3mRefBadge) {
            return `${base} 최근 3개월(${rolling3mLabelRange}) 통합 표본 기준 ${rolling3mRefBadge.replace(`${rolling3mLabelRange} `, '')}을 함께 참고할 수 있습니다.`;
          }
          return base;
        })(),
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
    audienceRole: input.audienceRole,
    includeConstructionCostChart: input.includeConstructionCostChart,
    liveTxChart,
    transactionsForBand: txRowsForBand,
    rentalRows: input.rentalRows,
    commercialRows: input.commercialRows,
    bokLoanRates: input.bokLoanRates,
    bokBaseRates: input.bokBaseRates,
    txCompletenessStatus: input.txCompletenessStatus,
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
  audienceRole?: 'owner' | 'buyer';
  includeConstructionCostChart?: boolean;
  rpcRows: readonly RpcMonthlyTxStatRow[];
  transactions?: readonly DbTransactionRow[];
  rentalRows?: readonly DbRentalTrendRow[];
  commercialRows?: readonly DbCommercialDistrictRow[];
  bokLoanRates?: readonly BokMonthlyLoanRatePoint[];
  bokBaseRates?: readonly BokBaseRateHistoryPoint[];
  txCompletenessStatus?: 'complete' | 'partial' | 'confirmed_zero' | 'missing';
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

    const latestYm = sortedRows[sortedRows.length - 1].ym;
    const latestIsProvisional = isMonthProvisionalKst(latestYm);

    const series: MonthlyChartSeriesPoint[] = sortedRows.map((r, idx) => {
      const txCount = Math.max(0, Number(r.tx_count ?? 0));
      const isProvRow = idx === sortedRows.length - 1 && latestIsProvisional;
      const baseLabel = `${Number(r.ym.slice(5, 7))}월`;
      const label = isProvRow ? `${baseLabel}(잠정)` : baseLabel;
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
    // 신고기한(계약 후 30일) 미완료 월(잠정)은 대표값·증감 계산에서 제외하고 직전 마감월을 기준으로 삼는다
    const completedLastIdx =
      latestIsProvisional && series.length >= 2 ? series.length - 2 : series.length - 1;
    const completedPrevIdx = completedLastIdx >= 1 ? completedLastIdx - 1 : completedLastIdx;
    const completedLast = series[completedLastIdx];
    const completedPrev = series[completedPrevIdx];
    const completedLastYm = sortedRows[completedLastIdx].ym;
    const diff = completedLast.primaryValue - completedPrev.primaryValue;
    const priorClosedSlice = series.slice(0, completedLastIdx).filter((s) => s.primaryValue > 0);
    const priorAvg =
      priorClosedSlice.length >= 3
        ? priorClosedSlice.reduce((acc, s) => acc + s.primaryValue, 0) / priorClosedSlice.length
        : null;
    const completedDeltaLabel =
      completedLast.primaryValue <= 2 && priorAvg !== null && priorAvg >= 5 && diff < 0
        ? `전월(${completedPrev.label} ${completedPrev.displayPrimary}) 대비 ${diff}건 · ${priorClosedSlice[0].label}~${completedPrev.label} 월평균 ${priorAvg.toFixed(1)}건`
        : diff > 0
          ? `전월(${completedPrev.label}) 대비 +${diff}건`
          : diff < 0
            ? `전월(${completedPrev.label}) 대비 ${diff}건`
            : `전월(${completedPrev.label})과 동일`;
    const txRegionBadgeLabel =
      regionKey === 'ybd'
        ? '영등포·여의도 권역'
        : regionKey === 'seoul_all'
          ? '서울 전체 권역'
          : stripRegionAbbrev(preset.label);
    const txDistrictHeading =
      regionKey === 'ybd'
        ? '영등포구(여의도 포함)'
        : regionKey === 'seongsu'
          ? '성동구 전체(성수동 포함)'
          : regionKey === 'seoul_all'
            ? '서울 전체'
            : meta.primaryDistrict;
    // 저표본(<3건) 마감월 보강 (S-D4): 최근 3개 마감월 누적 거래건수만 정직하게 병기 (중앙값의 중앙값 근사 금지)
    const rolling3mWindow = series.slice(Math.max(0, completedLastIdx - 2), completedLastIdx + 1);
    const rolling3mCount = rolling3mWindow.reduce((sum, pt) => sum + Math.max(0, pt.primaryValue), 0);
    const lowSampleSupplement =
      completedLast.secondaryValue === undefined && rolling3mCount >= 3
        ? ` 최근 3개월(${rolling3mWindow[0]?.label}~${completedLast.label}) 누적 거래는 ${rolling3mCount}건입니다.`
        : '';

    const txSigunguScope = REGION_SIGUNGU_SCOPE_LABEL[regionKey];
    const unitAreaPrefix = useLandBasis ? '대지' : '연면적';
    const txChartTitlePrefix =
      regionKey === 'ybd'
        ? '영등포구'
        : regionKey === 'seongsu'
          ? '성동구'
          : regionKey === 'bundang_pangyo'
            ? '분당구'
            : regionKey === 'seoul_all'
              ? '서울 전체'
              : meta.primaryDistrict;
    const compactDeltaLabel =
      completedLast.primaryValue <= 2 && priorAvg !== null && priorAvg >= 5 && diff < 0
        ? completedDeltaLabel
        : diff > 0
          ? `전월비 +${diff}건`
          : diff < 0
            ? `전월비 ${diff}건`
            : '전월과 동일';
    liveTxChart = {
      id: `${regionKey}-molit_tx_price_trend`,
      regionKey,
      regionLabel: txRegionBadgeLabel,
      chartType: 'molit_tx_price_trend',
      title: `${txChartTitlePrefix} 통건물 실거래·평당가`,
      subtitle: `${txDistrictHeading} · 막대: 거래건수(건) · 하단: ${unitBasisLabel} 중앙값(만원/평)`,
      authorityLabel: `국토교통부 실거래가 공개시스템 공개자료 자체 집계 (${txSigunguScope} 일반 통건물 · 5억 원 이상 · 해제·지분 제외 · ${unitBasisLabel} 중앙값 · 3건 미만 미산출)`,
      asOf: latestIsProvisional
        ? `${completedLastYm} 마감 (${latestYm} 잠정)`
        : `${latestYm} 마감`,
      unit: '건',
      secondaryUnit: '만원/평',
      highlightMetric: {
        label: latestIsProvisional
          ? `${completedLast.label} 마감 (${unitAreaPrefix} 평당가 중앙값)`
          : `최근 마감 (${unitAreaPrefix} 평당가 중앙값)`,
        value:
          completedLast.secondaryValue !== undefined && completedLast.displaySecondary
            ? `${completedLast.displayPrimary} · ${unitAreaPrefix} 평당 ${completedLast.displaySecondary} 원`
            : `${completedLast.displayPrimary} · 표본 부족(3건 미만)`,
        deltaText:
          input.txCompletenessStatus === 'partial' || input.txCompletenessStatus === 'missing'
            ? '일부 구간 수집 · 전월비 미산출'
            : latestIsProvisional
              ? `${compactDeltaLabel} · ${latest.label} ${latest.displayPrimary}`
              : compactDeltaLabel,
        tone:
          input.txCompletenessStatus === 'partial' || input.txCompletenessStatus === 'missing'
            ? 'neutral'
            : diff >= 0
              ? 'positive'
              : 'neutral',
      },
      series,
      buyerImplication: (() => {
        const gfaVsLandNote = useLandBasis ? '' : '(대지 평당가와 구분)';
        const medianStepClause =
          completedPrev.secondaryValue !== undefined &&
          completedLast.secondaryValue !== undefined &&
          completedPrev.label !== completedLast.label
            ? ` ${unitAreaPrefix} 평당가 중앙값${gfaVsLandNote}은 ${completedPrev.label} ${completedPrev.displaySecondary} 원에서 ${completedLast.label} ${completedLast.displaySecondary} 원으로 집계됐습니다.`
            : !useLandBasis
              ? ' 하단 단가는 대지 면적이 아닌 연면적 기준 평당가 중앙값(대지 평당가와 구분)입니다.'
              : '';
        const hasHigherPriorMonth = series.some((pt) => pt.primaryValue >= 10);
        const lowSampleScopeLead = hasHigherPriorMonth
          ? `최근 마감월(${completedLast.label}) 거래 표본이 10건 미만으로 적어`
          : '월 거래 표본이 10건 미만으로 적어';
        const sampleCaution =
          completedLast.primaryValue < 10
            ? ` ${lowSampleScopeLead} 개별 거래 건물의 규모·입지에 따른 중앙값 진폭이 크므로 단기 시세 급변으로 해석하지 마시고, 3건 미만 월은 중앙값을 표시하지 않습니다.`
            : ' 거래 건물의 입지·규모 구성에 따라 월별 중앙값이 달라질 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.';
        return `${txDistrictHeading} 일반 통건물(5억 이상) 실거래가 ${completedLast.label} 마감 기준 ${completedLast.displayPrimary} 체결되었습니다.${medianStepClause}${sampleCaution}${lowSampleSupplement}`;
      })(),
      isPlaceholder: false,
      sourceMode: 'public_db',
      completenessStatus: input.txCompletenessStatus ?? 'complete',
      ...(latestIsProvisional ||
      input.txCompletenessStatus === 'partial' ||
      input.txCompletenessStatus === 'missing'
        ? { isProvisional: true }
        : {}),
    };
  }

  const txRowsForBand = Array.isArray(input.transactions)
    ? input.transactions.filter(isWholeBuildingDbRow)
    : [];
  return finalizeHydratedMonthlyPair({
    regionKey,
    yearMonth: input.yearMonth,
    pair,
    audienceRole: input.audienceRole,
    includeConstructionCostChart: input.includeConstructionCostChart,
    liveTxChart,
    transactionsForBand: txRowsForBand,
    rentalRows: input.rentalRows,
    commercialRows: input.commercialRows,
    bokLoanRates: input.bokLoanRates,
    bokBaseRates: input.bokBaseRates,
    txCompletenessStatus: input.txCompletenessStatus,
    compactHighlightValue: true,
  });
}

function finalizeHydratedMonthlyPair(params: {
  regionKey: MonthlyRegionKey;
  yearMonth?: string;
  pair: readonly [MonthlyChartType, MonthlyChartType];
  audienceRole?: 'owner' | 'buyer';
  includeConstructionCostChart?: boolean;
  liveTxChart: MonthlyRegionalChart | null;
  transactionsForBand: readonly DbTransactionRow[];
  rentalRows?: readonly DbRentalTrendRow[];
  commercialRows?: readonly DbCommercialDistrictRow[];
  bokLoanRates?: readonly BokMonthlyLoanRatePoint[];
  bokBaseRates?: readonly BokBaseRateHistoryPoint[];
  txCompletenessStatus?: 'complete' | 'partial' | 'confirmed_zero' | 'missing';
  compactHighlightValue?: boolean;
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
      title: `${meta.primaryDistrict} 점포수 기반 상권 밀도 지표`,
      subtitle: '점포수 파생 상권 지수(pt) · 실제 매출액·유동인구·폐업률은 미제공',
      authorityLabel: '소상공인진흥공단 점포수 파생 지표 (실매출·유동 아님)',
      asOf: params.yearMonth ? `${params.yearMonth} 점포수 기준` : '최근 점포수 기준',
      unit: 'pt',
      highlightMetric: {
        label: `${latest.label} 점포 밀도 파생 지수`,
        value: latest.displayPrimary,
        deltaText: `${latest.displaySecondary ?? '점포수 파생'} (매출·폐업률 미제공)`,
        tone: 'neutral',
      },
      series,
      buyerImplication: `${meta.vitalityImplication} (본 지표는 등록 점포 수 기반 파생 지수로, 실제 카드 매출·보행 유동·폐업률 수치는 별도 확인이 필요합니다.)`,
      isPlaceholder: false,
      sourceMode: 'public_db',
    };
  }

  const bokChart = buildBokLoanRateChart(
    regionKey,
    preset.label,
    params.bokLoanRates,
    params.audienceRole,
    params.bokBaseRates,
    params.compactHighlightValue ?? false,
  );
  const bandChart = buildPriceBandMixChart(
    regionKey,
    preset.label,
    transactionsForBand,
    params.txCompletenessStatus,
  );

  const pickChart = (type: MonthlyChartType): MonthlyRegionalChart => {
    if (type === 'molit_tx_price_trend') {
      return liveTxChart ?? buildReferenceChartByType(regionKey, type, params.audienceRole);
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
      return liveRentalChart ?? buildReferenceChartByType(regionKey, type, params.audienceRole);
    }
    return liveCommercialChart ?? buildReferenceChartByType(regionKey, type, params.audienceRole);
  };

  const selected = [pickChart(pair[0]), pickChart(pair[1])];
  if (params.includeConstructionCostChart === false) {
    return selected.filter((c) => c.chartType !== 'reference_cost_financing');
  }
  if (
    selected.length === 2 &&
    selected[0].chartType === 'reference_cost_financing' &&
    selected[1].chartType === 'bok_loan_rate_cap_spread'
  ) {
    return [selected[1], selected[0]];
  }
  return selected;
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
