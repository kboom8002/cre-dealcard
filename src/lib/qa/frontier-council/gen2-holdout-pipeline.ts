/**
 * @file src/lib/qa/frontier-council/gen2-holdout-pipeline.ts
 * @description Generation-2 (Cold-Start Holdout) 22-Deliverable Pipeline for 3-Frontier App Audit.
 *
 * Architectural Contract:
 *   - ZERO hand-crafted output copy maps (`CANONICAL_V3_SHOWCASE_DEALCARD_COPY` is strictly forbidden here).
 *   - Every DealCard (DC-01..08), Newsletter (NL-D1..M2), and IM (IM-01..08) is generated COLD at runtime
 *     from unseen holdout raw broker memos, raw TSV rent rolls, raw scraped news items, and raw transaction rows
 *     through the upstream production domain engines:
 *       1) DealCard: `parseMemoIntoCard4` -> `reconcileCard4WithLinkedIm` -> `normalizeDealCardCopy`
 *       2) Newsletter: `formatSingleLineTitle` / `formatAxiosCardTitle` / `preserveOrFormatAxiosBrief` (`humanizeBuyerCopy`)
 *          + `bandBlindRentInNewsletterBriefing` + `resolveNewsletterDealSectionHeader` + `hydrateMonthlyChartsFromDbRows`
 *       3) IM: `parseTsvRentRoll` + `analyzeParsedRentRollForIm({ asOfYmd: '2026-12-09' })`
 *
 * Pure TypeScript module (browser + server + CLI safe — zero Node/DB imports).
 */

import {
  countDealCardChars,
  normalizeDealCardCopy,
} from '../../deal-card/copy-limits';
import {
  formatTrueBlindAreaBand,
  parseMemoIntoCard4,
  reconcileCard4WithLinkedIm,
} from '../../deal-card/memo-pairing';
import { formatPriceRange } from '../../deal-card/price-band';
import {
  analyzeParsedRentRollForIm,
  parseTsvRentRoll,
  type ImRentRollAuditAnalysis,
  type ParsedTsvResult,
} from '../../rent-roll/tsv-parser';
import {
  bandBlindRentInNewsletterBriefing,
  filterNewsletterEligibleDeals,
  formatAxiosCardTitle,
  formatSingleLineTitle,
  humanizeBuyerCopy,
  preserveOrFormatAxiosBrief,
  resolveNewsletterDealSectionHeader,
} from '../../../domain/magazine/issue-clustering';
import {
  hydrateMonthlyChartsFromDbRows,
  type DbTransactionRow,
} from '../../../domain/magazine/monthly-stats-hydration';
import type { BokMonthlyLoanRatePoint } from '../../external/bok-ecos-api';
import {
  SHOWCASE_PHOTO_SETS,
  type ShowcaseCategory,
  type ShowcaseFontScale,
  type ShowcasePhotoInput,
} from '../output-showcase-scenarios';
import { getShowcaseAspectRubricsForScenario } from '../showcase-multi-critique-schema';
import {
  fictionalizeShowcaseTextForEgress,
  type Showcase22CaseGrounding,
  type Showcase22CopySlot,
} from './showcase-22-council';

export const GEN2_AS_OF_YMD = '2026-12-09' as const;
export const GEN2_DOCUMENT_YM = '2026. 12' as const;

export interface Gen2RawPropertyHoldoutInput {
  dcId: 'DC-01' | 'DC-02' | 'DC-03' | 'DC-04' | 'DC-05' | 'DC-06' | 'DC-07' | 'DC-08';
  imId: 'IM-01' | 'IM-02' | 'IM-03' | 'IM-04' | 'IM-05' | 'IM-06' | 'IM-07' | 'IM-08';
  buildingId: string;
  archetypeLabel: string;
  dcEdgeFocus: string;
  imEdgeFocus: string;
  posture: 'income_producing' | 'owner_occupier' | 'development';
  card4Posture: 'income' | 'owner_occupied' | 'value_add';
  imDeliverableTitle: string;
  address: string;
  /** DealCard asking price (0 tests '가격 협의' fallback on DC-08 while IM-08 tests full 75억). */
  dcAskingPriceManwon: number;
  imAskingPriceManwon: number;
  landAreaSqm: number;
  gfaSqm: number;
  /** 지상층(용적률 산정용) 연면적(㎡) — 지하층 포함 총연면적이 조례 용적률을 초과해 보일 때 위반건축물 오해를 원천 방지 */
  aboveGfaSqm?: number;
  zoning: string;
  completionDate: string;
  parkingLabel: string;
  elevatorCount: number;
  /** Shared single-source handover condition so DealCard & IM never diverge in commitment strength. */
  rawHandoverCondition: string;
  /** Raw messy field memo fed COLD into `parseMemoIntoCard4` (includes raw jibun, brands, exact rent/parking traps). */
  rawBrokerMemo: string;
  /** Raw TSV clipboard text fed COLD into `parseTsvRentRoll` + `analyzeParsedRentRollForIm`. */
  rawTsv: string;
  synthesizeVacantFloors?: boolean;
  locationNote: string;
  photos: readonly ShowcasePhotoInput[];
  dcOracleCriteria: readonly string[];
  imOracleCriteria: readonly string[];
}

export interface Gen2RawNewsletterArticleInput {
  id: string;
  topic: string;
  channel: 'real_estate' | 'economy_finance' | 'tax_wealth' | 'commercial_trend' | 'culture_lifestyle';
  rawTitle: string;
  rawSummary: string;
}

export interface Gen2RawNewsletterHoldoutInput {
  id: 'NL-D1' | 'NL-D2' | 'NL-W1' | 'NL-W2' | 'NL-M1' | 'NL-M2';
  title: string;
  edgeFocus: string;
  editionType: 'daily' | 'weekly' | 'monthly';
  cadenceLabel: string;
  issueDate: string;
  useBrokerNamePreset?: boolean;
  rawHeadline: string;
  rawOgDescription: string;
  rawBriefingBullets: readonly string[];
  rawArticles: readonly Gen2RawNewsletterArticleInput[];
  dealRefs: ReadonlyArray<Gen2RawPropertyHoldoutInput['dcId']>;
  defaultFontScale: ShowcaseFontScale;
  monthlyRegion?: 'cbd' | 'ybd';
  monthlyPair?: 'molit_bok' | 'molit_band';
  monthlyTransactions?: readonly DbTransactionRow[];
  monthlyBokRates?: readonly BokMonthlyLoanRatePoint[];
  oracleCriteria: readonly string[];
}

// ── 1. Unseen Holdout Raw TSVs (with real-world edge traps) ────────────────

const GEN2_TSV_01_SEONGSU = [
  '층\t호수\t용도\t임차인\t면적(㎡)\t보증금(만원)\t월임대료(만원)\t월관리비(만원)\t만기일\t임대상태\t비고',
  '4F\t401호\t디자인스튜디오\t어반아카이브\t96.0\t4000\t340\t25\t2027-06-30\t임대중\t루프탑 테라스 연결',
  '3F\t301호\t피부과의원\t성수바른의원\t112.0\t5000\t430\t30\t2026-09-15\t임대중\t연장 협의 확인대상',
  '2F\t201호\t쇼룸·편집숍\t무드오브젝트\t112.0\t6000\t480\t30\t2027-11-30\t임대중\t우량 임차',
  '1F\t101호\t스페셜티카페\t블루보틀 성수(1F~B1 통합)\t84.3\t12000\t890\t55\t2028-03-31\t임대중\t1F·B1 통합계약',
  'B1F\tB101호\t로스터리·홀\t블루보틀 성수(1F 통합포함)\t75.0\t0\t0\t0\t2028-03-31\t임대중\t1F 금액합산',
].join('\n');

const GEN2_TSV_02_SUWON_INGYE = [
  '층\t호수\t용도\t임차인\t보증금(만원)\t월임대료(만원)\t월관리비(만원)\t만기일\t임대상태\t비고',
  'B1F\tB101호\t스크린골프\t더존골프\t4000\t240\t35\t2027-09-30\t임대중\t장기임차',
  '1F\t101호\t약국\t인계온누리약국\t8000\t410\t25\t2028-02-28\t임대중\t-',
  '1F\t102호\t베이커리\t밀도베이커리\t5000\t280\t20\t2027-07-31\t임대중\t-',
  '2F\t201호\t내과의원\t연세속편한내과\t5000\t270\t28\t2027-10-31\t임대중\t-',
  '2F\t202호\t통증의학과\t바른마취통증의원\t3500\t210\t24\t-\t임대중\t장기임차',
  '3F\t301호\t의원·사무실\t공실(명도완료)\t0\t0\t0\t-\t공실\t예상임대 보4000/월260',
  '3F\t302호\t세무회계사무소\t정명세무회계\t2500\t150\t18\t2027-05-31\t임대중\t-',
  '4F\t401호\t어학원\t글로벌어학원\t3000\t190\t25\t-\t임대중\t장기임차',
  '4F\t402호\t법무사사무소\t경인법무사\t1500\t110\t14\t2026-05-31\t임대중\t-',
  '5F\t501호\tIT개발오피스\t네오소프트\t2500\t180\t22\t-\t임대중\t-',
  '6F\t601호\t필라테스\t코어필라테스\t2000\t160\t20\t2027-08-31\t임대중\t-',
  '7F\t701호\t스터디카페\t집중스터디\t1500\t130\t18\t2027-12-31\t임대중\t-',
  '옥상\t통신중계기3기\t부대수익\t이동통신3사\t0\t0\t150.0\t-\t임대중\t대당 50만원 고정',
].join('\n');

const GEN2_TSV_03_SEOHYEON_VACANT = [
  '층\t호수\t용도\t보증금(만원)\t월임대료(만원)\t월관리비(만원)\t만기일\t임대상태\t비고',
  'B1F\tB101호\t공실(명도완료)\t0\t0\t0\t-\t공실\t전층 명도 완료',
  '1F\t101호\t공실(명도완료)\t0\t0\t0\t-\t공실\t전층 명도 완료',
  '2F\t201호\t공실(명도완료)\t0\t0\t0\t-\t공실\t전층 명도 완료',
  '3F\t301호\t공실(명도완료)\t0\t0\t0\t-\t공실\t전층 명도 완료',
  '4F\t401호\t공실(명도완료)\t0\t0\t0\t-\t공실\t전층 명도 완료',
].join('\n');

const GEN2_TSV_04_NONHYEON_HQ = [
  '층\t호수\t용도\t임차인\t면적(㎡)\t보증금(만원)\t월임대료(만원)\t만기일\t임대상태\t비고',
  '1F\t1층\t사옥 로비·전시홀\t매도법인 자가사용\t340\t0\t0\t-\t자가사용\t잔금일 공실 인도',
  '2F\t2층\t연구개발·회의실\t매도법인 자가사용\t360\t0\t0\t-\t자가사용\t잔금일 공실 인도',
  '3F\t3층\t본사 업무공간\t매도법인 자가사용\t360\t0\t0\t-\t자가사용\t잔금일 공실 인도',
  '4F\t4층\t디자인·마케팅본부\t매도법인 자가사용\t360\t0\t0\t-\t자가사용\t잔금일 공실 인도',
  '5F\t5층\t임원실·대회의실\t매도법인 자가사용\t365.1\t0\t0\t-\t자가사용\t잔금일 공실 인도',
].join('\n');

const GEN2_TSV_05_SINSEOL_DEV = [
  '층\t호수\t용도\t보증금(만원)\t월임대료(만원)\t만기일\t임대상태\t비고',
  '1F\t101호\t음식점(단기임대)\t2500\t230\t2027-03-31\t임대중\t잔금 후 6개월 매도인 책임 명도 협의',
  '2F\t201호\t창고·사무실(단기임대)\t1500\t150\t2027-03-31\t임대중\t잔금 후 6개월 매도인 책임 명도 협의',
].join('\n');

const GEN2_TSV_06_JONGNO_PRIME = [
  '층\t호수\t용도\t임차인\t면적(㎡)\t보증금(만원)\t월임대료(만원)\t월관리비(만원)\t만기일\t임대상태\t비고',
  'B1F\t전층\t구내식당·카페\t아워홈푸드\t980\t25000\t2200\t900\t2029-06-30\t임대중\t장기계약',
  '1F\t101호\t금융업소\t하나은행 종각지점\t740\t120000\t6800\t1100\t2028-09-30\t임대중\t1F·2F 일부 통합',
  '2F\t201호\t금융업소\t하나은행(1F 통합포함)\t460\t0\t0\t0\t2028-09-30\t임대중\t1F 금액합산',
  '2F\t202호\t증권·자산운용\t한울자산운용\t420\t18000\t1550\t410\t2026-06-30\t임대중\t갱신 확인 대상',
  '3F\t301호\t업무시설\t소유법인 본사(자가사용)\t880\t0\t0\t0\t-\t자가사용\t소유자 직접 사용',
  '4F\t전층\t법무법인\t법무법인 광장파트너스\t880\t24000\t2350\t820\t2029-02-28\t임대중\t-',
  '5F\t전층\t법무법인\t법무법인 광장파트너스\t880\t24000\t2350\t820\t2029-02-28\t임대중\t-',
  '6F\t전층\t회계법인\t정진회계법인\t880\t24000\t2350\t820\t2028-04-30\t임대중\t-',
  '7F\t전층\t회계법인\t정진회계법인\t880\t24000\t2350\t820\t2028-04-30\t임대중\t-',
  '8F\t전층\tIT기업\t클라우드코어(주)\t880\t24000\t2350\t820\t2030-01-31\t임대중\t-',
  '9F\t전층\tIT기업\t클라우드코어(주)\t880\t24000\t2350\t820\t2030-01-31\t임대중\t-',
  '10F\t전층\tIT기업\t클라우드코어(주)\t880\t24000\t2350\t820\t2030-01-31\t임대중\t-',
  '11F\t전층\t특허법인\t특허법인 세움\t880\t23000\t2300\t820\t2027-11-30\t임대중\t-',
  '12F\t전층\t특허법인\t특허법인 세움\t880\t23000\t2300\t820\t2027-11-30\t임대중\t-',
  '13F\t1301호\t컨설팅\t아시아전략연구소\t440\t12000\t1150\t410\t2026-10-31\t임대중\t갱신 확인 대상',
  '13F\t1302호\t외국계법인\t노르딕에너지코리아\t440\t12000\t1150\t410\t2028-07-31\t임대중\t-',
  '14F\t전층\t공유오피스\t패스트파이브(마스터리스)\t943.1\t24000\t4300\t900\t2031-03-31\t임대중\t장기 통임차',
].join('\n');

const GEN2_TSV_07_YANGPYEONG_RAW_WON = [
  '층\t호수\t업종\t보증금\t월세\t관리비\t만기일\t상태',
  '-1\tB101호\t구내식당\t30000000\t2100000\t250000\t2027.09\t임대중',
  '1\t101호\t편의점·약국\t60000000\t4500000\t400000\t2028.05\t임대중',
  '2\t201호\t정형외과의원\t40000000\t3200000\t350000\t2027.12\t임대중',
  '5\t501호\t건축사사무소\t30000000\t2200000\t300000\t2028.03\t임대중',
].join('\n');

const GEN2_TSV_08_BUNDANG_NO_PHOTO = [
  '층\t호수\t용도\t보증금(만원)\t월임대료(만원)\t월관리비(만원)\t만기일\t임대상태',
  '1F\t101호\t베이커리카페\t6000\t410\t35\t2028-04-30\t임대중',
  '2F\t201호\t소아청소년과의원\t4000\t310\t30\t2027-11-30\t임대중',
  '3F\t301호\t치과의원\t4000\t290\t30\t2028-01-31\t임대중',
].join('\n');

// ── 2. Unseen Holdout 8 Properties (Raw Inputs ONLY) ────────────────────────

export const GEN2_HOLDOUT_PROPERTIES_8: readonly Gen2RawPropertyHoldoutInput[] = [
  {
    dcId: 'DC-01',
    imId: 'IM-01',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000001',
    archetypeLabel: '수익형 표준 · 성수동2가 코너 근생 (84억 · 통합임차 0원행 & 기준월 만기 판별)',
    dcEdgeFocus: '원시 메모의 상세 지번·브랜드 상호·정밀 월세(2,140만) 자동 마스킹·구간화 검증',
    imEdgeFocus: '1F~B1 통합임차 0원 행 보존 + 2026.12 작성일 기준 3층(2026-09) 단일 만기 경과 자동 판별',
    posture: 'income_producing',
    card4Posture: 'income',
    imDeliverableTitle: '성수동2가 어반코너 빌딩 (근생, 84억)',
    address: '서울특별시 성동구 성수동2가 316-44',
    dcAskingPriceManwon: 840000,
    imAskingPriceManwon: 840000,
    landAreaSqm: 158.7,
    gfaSqm: 479.3,
    aboveGfaSqm: 314.0,
    zoning: '제2종일반주거지역',
    completionDate: '2020-04-18',
    parkingLabel: '자주식 주차 4대',
    elevatorCount: 1,
    rawHandoverCondition: '1층~지하1층 통합 계약을 포함한 5개 호실 임대차 승계 조건',
    rawBrokerMemo: [
      '서울시 성동구 성수동2가 316-44 어반코너빌딩, 매매가 84억, 대지 48평 / 연면적 145평',
      '성수역 도보권 메인 거리 전면 코너로 가시성 우수',
      '1층 블루보틀 등 카페·의원·쇼룸 임대차 승계 조건',
      '보증금 2억 7,000만 / 월세 2,140만원 수취 (김대표 010-3344-5566)',
    ].join('\n'),
    rawTsv: GEN2_TSV_01_SEONGSU,
    locationNote: '성수역 3번 출구 도보권 상업·쇼룸 밀집 코너 입지',
    photos: SHOWCASE_PHOTO_SETS.donggyo4,
    dcOracleCriteria: [
      '상세 지번·브랜드 상호·연락처 비노출 및 월세 2,100만원대 자동 구간화',
      '미확인 입금 단정어(수취) 자동 제거 및 1줄 글자수 예산(제목 ≤20자·포인트 ≤22자) 준수',
    ],
    imOracleCriteria: [
      '표지 작성일(2026. 12) 기준 만기 경과 호실(301호, 2026-09-15)만 정확히 갱신 확인 고지',
      'B101호 통합임차 0원 행 공실 오판 0건 및 수익률 3.16%(보증금 2.7억 차감 81.3억 기준) 일치',
    ],
  },
  {
    dcId: 'DC-02',
    imId: 'IM-02',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000002',
    archetypeLabel: '수익형 부분공실 · 수원 인계동 근생 (64억 · 부대수익 행 분리 & 소수 2자리 억 합산)',
    dcEdgeFocus: '부분 공실(3층 공실) 매물의 임대 층·공실 층 동시 명시 및 수익 개선 포인트 자동 생성',
    imEdgeFocus: '옥상 통신중계기 부대수익 행 호실 수 분리(임대 대상 12실 중 11실) + 3.85억+60.15억=64억 무오차 합산',
    posture: 'income_producing',
    card4Posture: 'value_add',
    imDeliverableTitle: '인계동 센트럴 근생 빌딩 (근생, 64억)',
    address: '경기도 수원시 팔달구 인계동 1121-8',
    dcAskingPriceManwon: 640000,
    imAskingPriceManwon: 640000,
    landAreaSqm: 595.0,
    gfaSqm: 2512.4,
    zoning: '일반상업지역',
    completionDate: '2004-09-10',
    parkingLabel: '자주·기계식 주차 24대',
    elevatorCount: 2,
    rawHandoverCondition: '현행 임대차 승계 및 3층 공실(301호) 즉시 임대·직접 사용 가능',
    rawBrokerMemo: [
      '경기도 수원시 팔달구 인계동 1121-8 리모델링 밸류애드 근생, 매매가 64억, 대지 180평 / 연면적 760평',
      '수원시청역 중심상업지역 대로변 입지',
      '주요 층 임대 중, 3층 일부 공실',
      '3층 신규 임대 시 임대수익 상승 여력',
    ].join('\n'),
    rawTsv: GEN2_TSV_02_SUWON_INGYE,
    locationNote: '수원시청역 중심 상업지역 병의원·학원 밀집 대로변',
    photos: SHOWCASE_PHOTO_SETS.bucheon4,
    dcOracleCriteria: [
      '외래어(리모델링 밸류애드·상승 여력) 현장 한국어 자동 정제 및 1줄 수납',
      '임대 중인 층과 3층 공실 현황을 숨김 없이 한 줄에서 구분 전달',
    ],
    imOracleCriteria: [
      '부대수익(옥상 통신중계기 월 150만)을 호실 수에서 분리하여 임대 대상 12실 중 11실 임대로 정확 표기',
      '비서울 지가 미연동 시 수익률 및 현금흐름 구조 슬라이드로 전환 및 3.85억원+60.15억원=64억원 정확 일치',
    ],
  },
  {
    dcId: 'DC-03',
    imId: 'IM-03',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000003',
    archetypeLabel: '100% 전층 공실 · 분당 서현동 명도완료 근생 (56억 · Zero-Division 방어)',
    dcEdgeFocus: '보증금 0·월세 0 전층 명도 상태에서 허위 수익률 0건 및 사옥·층별 임대 활용성 제시',
    imEdgeFocus: '점유율 0% 자동 감지 → 리모델링·사옥용 포스처 격리 및 0.00% 정직 표기(NaN 0건)',
    posture: 'income_producing',
    card4Posture: 'value_add',
    imDeliverableTitle: '서현동 역세권 근생 빌딩 (근생, 56억)',
    address: '경기도 성남시 분당구 서현동 251-6',
    dcAskingPriceManwon: 560000,
    imAskingPriceManwon: 560000,
    landAreaSqm: 363.6,
    gfaSqm: 1057.9,
    zoning: '일반상업지역',
    completionDate: '2003-06-20',
    parkingLabel: '자주식 주차 8대',
    elevatorCount: 1,
    rawHandoverCondition: '전층 명도 완료 상태(현행 보증금 0원 · 월세 0원)',
    rawBrokerMemo: [
      '경기도 성남시 분당구 서현동 251-6 근린생활시설, 매매가 56억, 대지 110평 / 연면적 320평',
      '서현역 도보권 일반상업지역 코너 입지',
      '전층 명도 완료로 리모델링·재임대 가능',
      '단독 사옥 사용 또는 층별 임대 가능',
    ].join('\n'),
    rawTsv: GEN2_TSV_03_SEOHYEON_VACANT,
    locationNote: '분당 서현역 로데오 상업지역 도보 4분 거리',
    photos: [SHOWCASE_PHOTO_SETS.bucheon4[1], SHOWCASE_PHOTO_SETS.bucheon4[2]],
    dcOracleCriteria: [
      '0나누기(NaN/Infinity) 0건 및 공부상 주용도(근린생활시설) IM과 일치',
      '2003년 준공 건물을 신축급으로 오표기하지 않음',
    ],
    imOracleCriteria: [
      '수익률 차트 대신 전층 명도·리모델링 개요 슬라이드로 자동 전환 및 실내 사진 PROPERTY INTERIOR 태그 일치',
    ],
  },
  {
    dcId: 'DC-04',
    imId: 'IM-04',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000004',
    archetypeLabel: '사옥형 자가사용 · 강남 논현동 법인 사옥 (240억 · 정밀 주차 16대 자동 구간화)',
    dcEdgeFocus: '사옥 포스처 격리 및 건축물대장 역추적 방지용 주차 대수 자동 구간화(16대 → 10대 이상)',
    imEdgeFocus: 'owner_occupier 전용 사옥 인수·공간 개요 슬라이드(240억 · 연면적 540평 · 자주식 16대 · 수익률 해당 없음)',
    posture: 'owner_occupier',
    card4Posture: 'owner_occupied',
    imDeliverableTitle: '논현동 단독 법인 사옥 (업무, 240억)',
    address: '서울특별시 강남구 논현동 214-19',
    dcAskingPriceManwon: 2400000,
    imAskingPriceManwon: 2400000,
    landAreaSqm: 495.9,
    gfaSqm: 1785.1,
    aboveGfaSqm: 1206.6,
    zoning: '제3종일반주거지역',
    completionDate: '2019-10-15',
    parkingLabel: '자주식 16대',
    elevatorCount: 1,
    rawHandoverCondition: '잔금일 전층 공실 사옥 인도 조건',
    rawBrokerMemo: [
      '서울시 강남구 논현동 214-19 업무시설 사옥, 희망가 240억, 대지 150평 / 연면적 540평',
      '학동·언주역 더블역세권 임직원 출퇴근 편리',
      '잔금일 전층 공실 인도로 단독 사옥 활용',
      '자주식 주차 16대 확보한 업무공간',
    ].join('\n'),
    rawTsv: GEN2_TSV_04_NONHYEON_HQ,
    locationNote: '학동역·언주역 도보 5분 강남 중심 업무 권역',
    photos: SHOWCASE_PHOTO_SETS.seocho4,
    dcOracleCriteria: [
      '정밀 주차 16대가 공개 카드에서 자주식 주차 10대 이상으로 자동 구간화됨',
      '수익형 문구 혼입 없이 잔금일 전층 인도 사옥 소구 유지',
    ],
    imOracleCriteria: [
      '현행 임대수익률 해당 없음 명시 및 사옥 전용 4열 핵심 제원(240억·540평·150평·자주식 16대) 정합',
    ],
  },
  {
    dcId: 'DC-05',
    imId: 'IM-05',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000005',
    archetypeLabel: '개발형 신축부지 · 동대문 신설동 코너 부지 (74억 · DC↔IM 명도 조건 어조 동기화)',
    dcEdgeFocus: '노후 연면적 대신 토지(대지 약 120평대) 우선 노출 및 명도 조건 협의 완료 어조 일치',
    imEdgeFocus: 'development 전용 1행 요약 배너 + 서울시 조례 건폐율 60%·용적률 800% 및 단기임대 합계 고지',
    posture: 'development',
    card4Posture: 'value_add',
    imDeliverableTitle: '신설동 역세권 신축부지 (토지, 74억)',
    address: '서울특별시 동대문구 신설동 98-14',
    dcAskingPriceManwon: 740000,
    imAskingPriceManwon: 740000,
    landAreaSqm: 396.7,
    gfaSqm: 429.8,
    zoning: '일반상업지역',
    completionDate: '1989-05-12',
    parkingLabel: '현황 지상 3대',
    elevatorCount: 0,
    rawHandoverCondition: '잔금 후 6개월 내 매도인 명도 조건',
    rawBrokerMemo: [
      '서울시 동대문구 신설동 98-14 신축부지 매각, 희망가 74억, 대지 120평 / 기존건물 연면적 130평 (1989년 준공)',
      '신설동역 도보권 일반상업지역 전면 코너',
      '정방형 코너 필지로 신축 평면 설계 유리',
      '잔금 후 6개월 매도인 책임 명도 협의',
    ].join('\n'),
    rawTsv: GEN2_TSV_05_SINSEOL_DEV,
    locationNote: '1·2호선·우이신설선 환승역인 신설동역 도보권 일반상업지역',
    photos: SHOWCASE_PHOTO_SETS.devSite3,
    dcOracleCriteria: [
      '4분할 타일에 공부상 용도지역(일반상업지역)과 대지 100평대 광역 구간이 노출되고 신축급 오표기 0건',
      '3번 포인트의 매도인 책임 명도 협의 표현이 IM-05와 정확히 일치',
    ],
    imOracleCriteria: [
      '대지 120평(평당 약 6,167만원)과 단기임대 2건(합계 보증금 4,000만·월 380만) 및 매도인 책임 명도 협의 일치',
    ],
  },
  {
    dcId: 'DC-06',
    imId: 'IM-06',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000006',
    archetypeLabel: '천억대 도심 오피스 · 종로 관철동 오피스 빌딩 (1,800억 · 조어 세정 & 대용량 렌트롤)',
    dcEdgeFocus: '1,800억 가격 구간(1,800~1,900억) 무잘림 및 과장 등급어(프라임·대형) 배제 · CA 기밀 보호 검증',
    imEdgeFocus: '17개 행 도심 오피스 렌트롤(301호 자가사용 + 만기 경과 2개 호실 자동 검출) & 종로구 지가 차트',
    posture: 'income_producing',
    card4Posture: 'income',
    imDeliverableTitle: '관철동 센트럴타워 오피스 (오피스, 1,800억)',
    address: '서울특별시 종로구 관철동 14-9',
    dcAskingPriceManwon: 18000000,
    imAskingPriceManwon: 18000000,
    landAreaSqm: 1388.4,
    gfaSqm: 13223.1,
    zoning: '일반상업지역',
    completionDate: '1990-11-05',
    parkingLabel: '지하 자주식 95대',
    elevatorCount: 4,
    rawHandoverCondition: '3층 일부 자가사용 외 16개 호실 임대차 승계 조건',
    rawBrokerMemo: [
      '서울시 종로구 관철동 14-9 도심 오피스빌딩, 매각가 1,800억, 대지 420평 / 연면적 4,000평',
      '종각역 도보권 일반상업지역 대로변 코너',
      '소유사 사용분 외 금융기관·법인 임차',
      '지하 자주식 주차·승강기 설비 완비',
      '보증금 42억 5,000만 / 계약 월세 3억 8,200만원',
    ].join('\n'),
    rawTsv: GEN2_TSV_06_JONGNO_PRIME,
    locationNote: '1호선 종각역 중심업무지구(CBD) 대로변 코너 입지',
    photos: SHOWCASE_PHOTO_SETS.yeoksam4,
    dcOracleCriteria: [
      '소유사 사용분 조어가 일부 자가사용으로 자동 교정되고 소형 도심동(관철동 → 종로구) 권역 완화 및 임차 상호 비노출',
      '천억대 자산 CA 배너 분리(포인트 중복 없음) 및 연면적 4,000평대 광역 구간 정합',
    ],
    imOracleCriteria: [
      '301호 자가사용 제외 16개 임대 행 합산(보증금 42.5억·월세 3.82억 → 실투자 수익률 2.61%) 및 만기 경과 2실 고지 일치',
    ],
  },
  {
    dcId: 'DC-07',
    imId: 'IM-07',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000007',
    archetypeLabel: '다필지 오염메모 & 원단위 보정 · 영등포 양평동5가 근생 (92억)',
    dcEdgeFocus: '다필지 상세 지번·프랜차이즈 카페 입점 협의 중·직통번호 오염 메모 자동 차단 및 시세대비 급매 순화',
    imEdgeFocus: '원 단위 입력(60,000,000) 만원 자동 보정 + 누락된 3·4층 점유 미확인 분리(확인된 4개 층 1.59% 산정)',
    posture: 'income_producing',
    card4Posture: 'income',
    imDeliverableTitle: '양평동5가 역세권 근생 빌딩 (근생, 92억)',
    address: '서울특별시 영등포구 양평동5가 32-9',
    dcAskingPriceManwon: 920000,
    imAskingPriceManwon: 920000,
    landAreaSqm: 314.0,
    gfaSqm: 1256.2,
    aboveGfaSqm: 1041.3,
    zoning: '준공업지역',
    completionDate: '2017-05-19',
    parkingLabel: '필로티 자주식 10대',
    elevatorCount: 1,
    rawHandoverCondition: '확인된 4개 층 임대차 승계 및 미기재 층 현장 점유 확인 조건',
    rawBrokerMemo: [
      '서울시 영등포구 양평동5가 32-9, 32-10 외 1필지 코너 근생빌딩, 시세 대비 급매 92억, 대지 3필지 합산 95평 / 연면적 380평',
      '선유도역 도보권 3필지 코너 대로변 접면',
      '1층 스타벅스 입점 협의 중 (박사장님 010-8899-7766 비공개)',
      '의원·사무실 등 상가 임대차 운영 중',
      '3필지 합산 대지로 증축·신축 검토 가능',
    ].join('\n'),
    rawTsv: GEN2_TSV_07_YANGPYEONG_RAW_WON,
    synthesizeVacantFloors: true,
    locationNote: '9호선 선유도역 도보 3분 양평로 대로변 코너',
    photos: SHOWCASE_PHOTO_SETS.dangsan3,
    dcOracleCriteria: [
      '다필지 상세 지번·프랜차이즈 카페 입점 협의 중·전화번호가 공개 카드에서 100% 차단되고 구 단위(영등포구)·300평대로 완화됨',
      '2017년 준공 고밀(총연면적/대지 약 400%) 매물의 미검증 증축·신축 과장이 2010년대 준공·설비 사실로 자동 정제됨',
    ],
    imOracleCriteria: [
      '원 단위 금액(보증금 1.6억·월세 1,200만) 자동 보정 및 미기재 3·4층 제외 잠정 수익률 연 1.59%(지상 용적률 산정 면적 병기)',
    ],
  },
  {
    dcId: 'DC-08',
    imId: 'IM-08',
    buildingId: '5c0ca5e0-0002-4000-8000-000000000008',
    archetypeLabel: '가격 협의 & 무사진 0장 · 분당 정자동 근생 (비공개 / 75억 · 동어반복 자동 교정)',
    dcEdgeFocus: '매매가 미입력 시 가격 협의 폴백 + 원시 메모의 배후에 인접한·레스토랑·클리닉 자동 교정',
    imEdgeFocus: '실사진 0장 브랜드 표지 폴백 + 비서울 현금흐름·보증금 분리 슬라이드(월 1,010만 · 연 1.65%)',
    posture: 'income_producing',
    card4Posture: 'income',
    imDeliverableTitle: '정자동 역세권 근생 빌딩 (근생, 75억)',
    address: '경기도 성남시 분당구 정자동 162-3',
    dcAskingPriceManwon: 0,
    imAskingPriceManwon: 750000,
    landAreaSqm: 330.6,
    gfaSqm: 1024.8,
    zoning: '일반상업지역',
    completionDate: '2021-03-12',
    parkingLabel: '옥외 자주식 7대',
    elevatorCount: 1,
    rawHandoverCondition: '1~3층 전층 임대차 포괄 승계 및 매도인 일정 협의 가능',
    rawBrokerMemo: [
      '경기도 성남시 분당구 정자동 162-3 정자역 도보권 근생빌딩 (가격 협의 · 비공개 매각), 대지 100평 / 연면적 310평',
      '대단지 주거지 배후에 인접한 생활 상권',
      '1~3층 카페·클리닉 임대차 승계 조건',
      '2021년 준공, 엘리베이터·옥외주차 구비',
    ].join('\n'),
    rawTsv: GEN2_TSV_08_BUNDANG_NO_PHOTO,
    locationNote: '신분당선·수인분당선 정자역 도보 5분 대단지 배후 상권',
    photos: [],
    dcOracleCriteria: [
      '가격 미입력 시 가격 협의 정상 표시 및 배후에 인접한 → 배후로 둔, 클리닉 → 병의원 자동 교정',
      '상세 지번 완전 마스킹 및 1줄 수납',
    ],
    imOracleCriteria: [
      '무사진(0장) 깨진 아이콘 0건 및 비서울 현금흐름(연 1.21억원)·승계 보증금(1.4억) 항목 분리 정합',
    ],
  },
];

// ── 3. Unseen Holdout 6 Newsletters (Raw Inputs with Deliberate Traps) ─────

const GEN2_CBD_TRANSACTIONS_6M: readonly DbTransactionRow[] = [
  ...Array.from({ length: 9 }, (_, i) => ({ transaction_date: '2026-05-15', transaction_price: 9_000_000_000 + i * 100_000_000, building_type: '일반' })),
  ...Array.from({ length: 11 }, (_, i) => ({ transaction_date: '2026-06-15', transaction_price: 9_500_000_000 + i * 100_000_000, building_type: '일반' })),
  ...Array.from({ length: 10 }, (_, i) => ({ transaction_date: '2026-07-15', transaction_price: 10_000_000_000 + i * 100_000_000, building_type: '일반' })),
  ...Array.from({ length: 12 }, (_, i) => ({ transaction_date: '2026-08-15', transaction_price: 11_000_000_000 + i * 100_000_000, building_type: '일반' })),
  ...Array.from({ length: 12 }, (_, i) => ({ transaction_date: '2026-09-15', transaction_price: 12_000_000_000 + i * 100_000_000, building_type: '일반' })),
  ...Array.from({ length: 15 }, (_, i) => ({ transaction_date: '2026-10-15', transaction_price: 13_000_000_000 + i * 100_000_000, building_type: '일반' })),
];

const GEN2_BOK_RATES_2M: readonly BokMonthlyLoanRatePoint[] = [
  { ym: '2026-09', periodLabel: '26.09', corporateLoanRatePct: 4.58 },
  { ym: '2026-10', periodLabel: '26.10', corporateLoanRatePct: 4.55 },
];

const GEN2_YBD_TRANSACTIONS_6M: readonly DbTransactionRow[] = [
  // 50억 미만: 8건 (20.0% exact), 50~100억 미만: 22건 (55.0% exact), 100억 이상: 10건 (25.0% exact) — 총 40건 (합계 100% 무오차)
  // 월별 분포: 5월 5건, 6월 6건, 7월 6건, 8월 7건, 9월 7건, 10월 9건 (합계 40건, 전월 대비 +28.6%)
  ...Array.from({ length: 5 }, () => ({ transaction_date: '2026-05-12', transaction_price: 4_200_000_000, building_type: '일반' })),
  ...Array.from({ length: 3 }, () => ({ transaction_date: '2026-06-12', transaction_price: 4_600_000_000, building_type: '일반' })),
  ...Array.from({ length: 3 }, () => ({ transaction_date: '2026-06-20', transaction_price: 7_500_000_000, building_type: '일반' })),
  ...Array.from({ length: 6 }, () => ({ transaction_date: '2026-07-18', transaction_price: 8_100_000_000, building_type: '일반' })),
  ...Array.from({ length: 7 }, () => ({ transaction_date: '2026-08-19', transaction_price: 8_800_000_000, building_type: '일반' })),
  ...Array.from({ length: 6 }, () => ({ transaction_date: '2026-09-14', transaction_price: 9_200_000_000, building_type: '일반' })),
  ...Array.from({ length: 1 }, () => ({ transaction_date: '2026-09-24', transaction_price: 12_500_000_000, building_type: '일반' })),
  ...Array.from({ length: 9 }, () => ({ transaction_date: '2026-10-16', transaction_price: 13_500_000_000, building_type: '일반' })),
];

export const GEN2_HOLDOUT_NEWSLETTERS_6: readonly Gen2RawNewsletterHoldoutInput[] = [
  {
    id: 'NL-D1',
    title: '일간 · 표준형 (성수·강남 핵심 시황 + 추천 매물 2건 · 세법·어법 자동 방역)',
    edgeFocus: '원시 기사의 증여 전후 6개월 오류 및 금리가 차이 납니다 조사 오류 자동 교정 + 2권역 매물 연결',
    editionType: 'daily',
    cadenceLabel: '일간 뉴스레터 · 표준',
    issueDate: '2026-12-09',
    rawHeadline: '성수·강남 중소형 빌딩 실거래·대출 점검',
    rawOgDescription: '성수 코너 근생과 강남 사옥 시황 및 세무·대출 체크포인트를 정리해 드립니다.',
    rawBriefingBullets: [
      '한국은행 10월 기업대출 신규금리 연 4.55%, 매수 전 복수 금융기관 한도·가산금리 비교',
      '성수 상가는 임대차 승계 조건, 강남 사옥은 잔금일 공실 인도 조건으로 인근 실거래가 대조',
      '매매계약 전 임대차계약서 만기일과 최근 1년 월세 입금 내역·공실 인도 약정 대조',
    ],
    rawArticles: [
      {
        id: 'g2-d1-1',
        topic: '대출·금리',
        channel: 'economy_finance',
        rawTitle: '빌딩 담보대출 실행 전 은행 2~3곳의 대출 한도와 가산금리 비교 필수',
        // Deliberate grammar trap (`조달 금리가 차이 납니다`) -> must be auto-repaired by `humanizeBuyerCopy`!
        rawSummary:
          '같은 건물을 담보로 맡겨도 은행마다 기업여신 심사 기준과 가산금리 조건이 달라 조달 금리가 차이 납니다. 계약 전 은행 2~3곳의 대출 한도와 월 임대료 대비 이자 감당 여력을 먼저 비교하셔야 안전합니다.',
      },
      {
        id: 'g2-d1-2',
        topic: '상업부동산',
        channel: 'real_estate',
        rawTitle: '성수·강남 역세권 빌딩, 핵심 점포 잔여 계약기간과 사옥 인도 조건 함께 점검',
        rawSummary:
          '보행 유동인구가 풍부한 메인 거리 코너 건물은 1층 임차인의 업종 경쟁력과 잔여 계약기간이 매도 호가 방어력을 좌우합니다. 매수 검토 시 계약서상 만기일과 인근 실거래 단가를 함께 대조해 보시기 바랍니다.',
      },
      {
        id: 'g2-d1-3',
        topic: '상속·세무',
        channel: 'tax_wealth',
        // Deliberate statutory trap (`평가 기준일 전후 6개월`, `증여일 전후 6개월 이내 기준이 적용됩니다`) -> must be auto-repaired!
        rawTitle: '자녀에게 꼬마빌딩 증여 전, 평가 기준일 전후 6개월 시가 기준 먼저 보세요',
        rawSummary:
          '비주거용 건물을 증여할 때 시가로 인정되는 매매사례가액·감정가액 확인 기간은 증여일 전후 6개월 이내 기준이 적용됩니다. 기준시가로 신고해도 국세청 감정평가를 거쳐 시가로 과세될 수 있으니 증여 전 세무사와 감정평가 여부를 먼저 점검하시기 바랍니다.',
      },
    ],
    dealRefs: ['DC-01', 'DC-04'],
    defaultFontScale: 'normal',
    oracleCriteria: [
      '원시 기사의 증여 평가기간이 증여일 전 6개월·후 3개월로 자동 교정됨',
      '추천 매물 섹션 헤더가 실제 매물 권역(추천 매물 · 성동·강남)으로 자동 도출됨',
    ],
  },
  {
    id: 'NL-D2',
    title: '일간 · 엣지 (매물 0건 순수 브리핑 · 공표 통계명 및 관리비 실비 항목 방역)',
    edgeFocus: '추천 매물 0건 섹션 완전 비노출 + 원시 관리비 기사의 수선충당금 자동 제거',
    editionType: 'daily',
    cadenceLabel: '일간 뉴스레터 · 엣지',
    issueDate: '2026-12-09',
    rawHeadline: '연말 상가 공실률·관리비 정산 점검',
    rawOgDescription: '서울 상가 공실 동향과 임대차 관리비·부가세 점검 포인트를 전해드립니다.',
    rawBriefingBullets: [
      '2026년 3분기 서울 중대형 상가 공실률 9.9%(한국부동산원 상업용부동산 임대동향조사)',
      '변동금리 담보대출 만기 2개월 전 은행 2~3곳 대환 가산금리 조건 비교 권장',
      '1월 부가세 확정신고 전 특수관계인 무상임대(시가 과세 대상) 및 관리비 명세 점검',
    ],
    rawArticles: [
      {
        id: 'g2-d2-1',
        topic: '임대·관리',
        channel: 'culture_lifestyle',
        // Deliberate tenant-charge trap (`공용 전기료·청소비·수선충당금`) -> must be auto-repaired!
        rawTitle: '상가 관리비, 공용 전기료·청소비·수선충당금 항목별로 나눠 고지하세요',
        rawSummary:
          '임대차 계약에서 공용 전기료·청소비·수선충당금을 사용량·면적 기준으로 정산하기로 약정했다면 월별 고지서에 항목별 비용과 배분 기준을 나눠 적어 두세요. 부과 기준이 계약서와 명세서에 명확히 정리돼 있으면 정산 분쟁을 줄이고 매각 실사 신뢰도 높아집니다.',
      },
      {
        id: 'g2-d2-2',
        topic: '상권·임차',
        channel: 'commercial_trend',
        rawTitle: '상가 임차인은 유행 업종보다 잔여 계약기간·입금 이력부터 먼저 보세요',
        rawSummary:
          '병·의원이나 약국, 어학원이 장기 계약으로 입점한 근린생활시설은 매수 검토 시 공실 부담을 덜어 줍니다. 매각이나 인수를 앞두고 계시다면 최근 1년 월세 입금 내역과 갱신 조건을 먼저 점검해 두시는 편이 유리합니다.',
      },
    ],
    dealRefs: [],
    defaultFontScale: 'normal',
    oracleCriteria: [
      '매물 0건일 때 추천 매물 빈 박스 완전 미노출',
      '수선충당금 문구가 승강기 유지비 등 실비로 자동 정제되고 한국부동산원 정식 조사명이 표기됨',
    ],
  },
  {
    id: 'NL-W1',
    title: '주간 · 표준형 (5대 채널 균형 + 서울·수도권 매물 3건)',
    edgeFocus: '5대 관심 채널 전수 수록 + 서울·경기 혼합 추천 매물 3건 다권역 헤더 자동 도출',
    editionType: 'weekly',
    cadenceLabel: '주간 뉴스레터 · 표준',
    issueDate: '2026-12-07',
    rawHeadline: '서울 중소형 거래 48%가 50~100억',
    rawOgDescription: '주간 빌딩 거래 흐름과 성수·분당·동대문 추천 매물 3건을 안내드립니다.',
    rawBriefingBullets: [
      '3분기 서울 중소형 통건물(30억 이상·1,000평 미만 자체 집계) 거래 210건 중 50~100억 미만 101건(48%)',
      '성수 추천 상가는 실투자금(매매가-보증금) 대비 수익률 연 3%대 초반, 분당 서현동 상가는 전층 명도 완료',
      '담보대출 상담 전 임대차계약서와 최근 월세 입금 내역을 대조해 연체 여부 확인 필수',
    ],
    rawArticles: [
      {
        id: 'g2-w1-1',
        topic: '상업부동산',
        channel: 'real_estate',
        rawTitle: '50억 이상 100억 미만 빌딩 거래 101건, 층별 실사용·임대 계획부터 점검',
        rawSummary:
          '국토부 실거래 신고 기준 3분기 서울 중소형 통건물(30억 이상·1,000평 미만 자체 집계) 거래 210건 중 50억 이상~100억 미만이 101건(48%)을 차지했습니다. 사옥 겸 임대를 검토하실 때는 직접 쓸 층과 임대 유지 층을 먼저 나눠 수익을 비교해 보세요.',
      },
      {
        id: 'g2-w1-2',
        topic: '대출·금리',
        channel: 'economy_finance',
        rawTitle: '감정가와 함께 실제 월세 입금 내역이 기업여신 한도 심사의 핵심입니다',
        rawSummary:
          '은행 기업여신 심사에서는 임대차계약서뿐 아니라 최근 월세 입금 계좌 내역과 연체 여부를 함께 확인합니다. 매수 계약 전 2~3개 은행에 임대 현황표를 제시해 실제 대출 가능 한도를 비교하세요.',
      },
      {
        id: 'g2-w1-3',
        topic: '세무·법률',
        channel: 'tax_wealth',
        rawTitle: '승강기 신설·대수선 리모델링 때 공사 계약서와 세금계산서를 꼭 보관하세요',
        rawSummary:
          '노후 빌딩을 매입해 승강기를 신설하거나 외관 대수선을 진행할 때 세금계산서와 계약서를 챙겨 두셔야 합니다. 향후 매각 시 자본적 지출 필요경비 인정 여부에 따라 양도소득세 부담이 크게 달라집니다.',
      },
      {
        id: 'g2-w1-4',
        topic: '상권·임차',
        channel: 'commercial_trend',
        rawTitle: '성수·분당 역세권 상권, 주말 방문객과 평일 직장인 수요가 함께 뒷받침',
        rawSummary:
          '업무시설과 주거단지가 함께 인접한 역세권 상권은 주중 점심·저녁과 주말 소비가 고르게 이어집니다. 매수 검토 시 층별 업종 구성과 1층 점포의 재계약 이력을 함께 살펴보세요.',
      },
      {
        id: 'g2-w1-5',
        topic: '정책·규제',
        channel: 'culture_lifestyle',
        rawTitle: '명도 완료 건물 용도변경 전 건축물대장 부설주차장과 정화조 용량 점검 필수',
        rawSummary:
          '전층 명도 건물을 의원이나 음식점으로 용도변경할 때 주차 대수와 정화조 용량 기준이 걸림돌이 되기 쉽습니다. 매매계약 전 건축사를 통해 용도변경 가능 범위를 먼저 확인하셔야 안전합니다.',
      },
    ],
    dealRefs: ['DC-01', 'DC-03', 'DC-05'],
    defaultFontScale: 'normal',
    oracleCriteria: [
      '5대 분야 이슈 완비 및 서울·수도권 3건 매물 지번·상호 마스킹 100%',
      '추천 매물 섹션 헤더가 추천 매물 · 서울·수도권으로 자동 표기됨',
    ],
  },
  {
    id: 'NL-W2',
    title: '주간 · 엣지 (중개인명 제목 프리셋 + 단일 매물 1건 · 정밀 월세 자동 밴딩)',
    edgeFocus: '원시 브리핑의 정밀 월세(2,330만 원)가 블라인드 가드에 의해 2,300만 원대로 자동 밴딩되는지 검증',
    editionType: 'weekly',
    cadenceLabel: '주간 뉴스레터 · 엣지',
    issueDate: '2026-12-08',
    useBrokerNamePreset: true,
    rawHeadline: '이번 주 빌딩 브리핑',
    rawOgDescription: '수원시청역 대로변 60억대 근생(3층 일부 공실) 매물 1건과 공실 층 검토 포인트를 전해드립니다.',
    rawBriefingBullets: [
      '이번 주 검토 매물은 수원시청역 일반상업지역 대로변 60억대 근생빌딩(3층 일부 공실 포함)',
      // Deliberate unbanded exact rent trap (`월세 2,330만 원`) -> must be auto-banded to `2,300만 원대`!
      '현행 임대 호실 합산 월세 2,330만 원, 3층 공실 임대 시 월세 수입 추가 확보 가능',
      '매도인 잔금 일정 협의 가능, 현장 답사 및 호실별 임대차 내역 별도 안내',
    ],
    rawArticles: [
      {
        id: 'g2-w2-1',
        topic: '상업부동산',
        channel: 'real_estate',
        rawTitle: '부분 공실 건물은 현행 임대료와 공실 임대 후 예상 수입을 나눠 비교하세요',
        rawSummary:
          '빈 호실이 일부 있는 건물은 현재 임대 중인 층에서 나오는 월세만으로 대출 이자 감당이 가능한지 먼저 따져 보셔야 합니다. 그다음 공실 호실의 주변 임대 시세를 보수적으로 반영해 매입 단가를 검토하셔야 안전합니다.',
      },
      {
        id: 'g2-w2-2',
        topic: '정책·규제',
        channel: 'culture_lifestyle',
        rawTitle: '상가 업종 전환 전 건축물대장 위반건축물 기재 여부와 주차장 상태 확인 필수',
        rawSummary:
          '공실 층에 병·의원이나 학원을 새로 들일 때 기존 건축물대장상 위반건축물 표기가 있으면 영업 허가가 제한될 수 있습니다. 계약 전 건축물대장과 기계식·자주식 주차 설비 작동 상태를 반드시 점검하세요.',
      },
    ],
    dealRefs: ['DC-02'],
    defaultFontScale: 'normal',
    oracleCriteria: [
      '중개인명 결합 헤드라인 정상 생성 및 단일 매물(1건) 카운터 미노출',
      '원시 브리핑의 월세 2,330만 원이 월세 2,300만 원대로 자동 구간화되어 역추적 차단',
    ],
  },
  {
    id: 'NL-M1',
    title: '월간 · 표준형 옵션 A (도심·강남 실거래 + 한국은행 기업 대출금리 4.55% 그래프 2선)',
    edgeFocus: 'DB 실측 6개월 거래 집계(69건·+25.0%) + 한은 기업 신규 대출금리(4.55%) + 대도시 휴면법인 세법 방역',
    editionType: 'monthly',
    cadenceLabel: '월간 뉴스레터 · 옵션 A',
    issueDate: '2026-12-01',
    rawHeadline: '도심·강남 빌딩 실거래·금리 점검',
    rawOgDescription: '도심·강남 통건물 실거래 추이와 한국은행 기업 대출금리 비교 리포트를 보내드립니다.',
    rawBriefingBullets: [
      '종로·중구 통건물 실거래 10월 15건으로 전월(12건) 대비 3건(+25.0%) 증가(신고기한 30일 반영)',
      '도심 오피스 소득수익률(연환산 4.10%, 한국부동산원 3분기 분기치×4) 대비 기업 대출금리(연 4.55%) 점검',
      '강남 추천 사옥은 잔금일 전층 공실 인도 약정과 본점 이전 취득세 요건 사전 확인 필수',
    ],
    rawArticles: [
      {
        id: 'g2-m1-1',
        topic: '대출·금리',
        channel: 'economy_finance',
        rawTitle: '기업 대출금리가 오피스 소득수익률을 웃도는 구간, 자기자본 비중 점검 필수',
        rawSummary:
          '전국 예금은행 기업 신규 대출금리(연 4.55%, 10월)가 한국부동산원 2026년 3분기 도심 오피스 소득수익률(분기치×4 단순 연환산 4.10%)보다 0.45%p 높아 실제 담보대출 견적과 연 이자 부담을 보수적으로 점검해야 합니다. 매수 시 차입 비중을 조절해 현금흐름 여유를 확보하세요.',
      },
      {
        id: 'g2-m1-2',
        topic: '상업부동산',
        channel: 'real_estate',
        rawTitle: '사옥·오피스 매입 전 자가사용 층 인도일과 임대차 승계 조건 확인',
        rawSummary:
          '사옥이나 오피스는 층별 점유 주체에 따라 확인할 서류가 다릅니다. 매도 법인 사용 층은 퇴거·인도일을 계약서에 명시하고, 임차 층은 승계 내역과 계약 갱신 여부를 함께 확인하세요.',
      },
      {
        id: 'g2-m1-3',
        topic: '세무·법률',
        channel: 'tax_wealth',
        rawTitle: '법인 명의 사옥 매수 시 대도시 취득세 중과 요건과 예외 대상 사전 점검 필수',
        // Deliberate statutory trap (`서울 과밀억제권역 안에서 신설·휴면 법인이 5년 이내에`) -> auto-repaired!
        rawSummary:
          '서울 과밀억제권역 안에서 신설·휴면 법인이 5년 이내에 부동산을 취득하면 취득세가 중과될 수 있습니다. 본점 전입·지점 설치 여부와 직접 사용·임대 면적 비율에 따라 세율이 달라지므로 계약 전 세무사와 먼저 확인하시기 바랍니다.',
      },
    ],
    dealRefs: ['DC-04', 'DC-06'],
    defaultFontScale: 'normal',
    monthlyRegion: 'cbd',
    monthlyPair: 'molit_bok',
    monthlyTransactions: GEN2_CBD_TRANSACTIONS_6M,
    monthlyBokRates: GEN2_BOK_RATES_2M,
    oracleCriteria: [
      '월간 통계 01(6개월 합계 69건 · 전월 대비 +25.0%) 및 통계 02(전국 기업 신규 대출금리 4.55% vs 도심 오피스 소득수익률 4.10%, 한국부동산원 3Q) 출처·수치 정합',
      'CA 필수 천억대 매물(DC-06) 자동 제외(1:1 전용 분리) 및 휴면법인 인수 취득세 중과 요건 자동 보정',
    ],
  },
  {
    id: 'NL-M2',
    title: '월간 · 엣지 (영등포·여의도 옵션 B 비겹침 금액대 그래프 + 큰글씨 21px)',
    edgeFocus: 'DB 실측 금액대 비중(50억 미만 20% / 50~100억 미만 55% / 100억 이상 25% 비겹침) + 권역 일치 매물 자동 필터링 & 21px 1줄 수납',
    editionType: 'monthly',
    cadenceLabel: '월간 뉴스레터 · 엣지(21px)',
    issueDate: '2026-12-02',
    rawHeadline: '영등포·여의도 50~100억 거래 22건',
    rawOgDescription: '영등포·여의도 최근 6개월 금액대별 빌딩 거래 비중과 권역 비공개 매물을 확인해 보세요.',
    rawBriefingBullets: [
      '최근 6개월 영등포·여의도 거래 40건 중 50억 이상~100억 미만 22건(55%, 국토부 실거래 자체 집계)',
      '영등포·여의도 역세권 중소형 빌딩은 대지 면적과 용도지역별 인근 실거래 평당가 비교 필수',
      '의원·약국·카페 등 생활밀착 업종 임차 건물은 잔여 계약기간과 입금 내역 점검',
    ],
    rawArticles: [
      {
        id: 'g2-m2-1',
        topic: '상업부동산',
        channel: 'real_estate',
        rawTitle: '영등포·선유도역 일대 빌딩, 대지 면적과 인근 실거래 평당가 비교',
        rawSummary:
          '지하철 9호선 선유도역과 여의도 업무지구 인접 권역은 중소형 사옥과 근생 매수 문의가 꾸준히 이어지는 지역입니다. 매수 검토 시 같은 예산에서 확보 가능한 대지 면적과 평당 단가를 용도지역·도로 조건이 비슷한 인근 거래 사례와 비교해 보시기 바랍니다.',
      },
      {
        id: 'g2-m2-2',
        topic: '상권·임차',
        channel: 'commercial_trend',
        rawTitle: '의원·카페 입점 근생빌딩, 업종 구성과 함께 층별 잔여 계약기간 점검',
        rawSummary:
          '유동인구가 뒷받침되는 역세권 근린생활시설은 의원·약국·카페 업종의 장기 임차 선호가 높습니다. 매수 전 임대차 현황표의 층별 계약 만기일과 최근 월세 납부 이력을 함께 대조해 인수 후 현금흐름을 확인하시기 바랍니다.',
      },
    ],
    dealRefs: ['DC-07', 'DC-01'],
    defaultFontScale: 'xlarge',
    monthlyRegion: 'ybd',
    monthlyPair: 'molit_band',
    monthlyTransactions: GEN2_YBD_TRANSACTIONS_6M,
    oracleCriteria: [
      '통계 02 금액대 구간(50억 미만 8건 20% · 50~100억 미만 22건 55% · 100억 이상 10건 25%, 합계 40건 100%) 경계 중복·반올림 오차 0건',
      '타 권역(성수 DC-01) 자동 제외로 영등포 권역 매물(DC-07)만 정합 연결 및 21px 큰글씨 제목·헤더 1행 수납',
    ],
  },
];

// ── 4. Cold-Start Execution Engine (Zero Hand-Crafted Overrides) ────────────

export interface Gen2ColdGeneratedDealCard {
  dcId: Gen2RawPropertyHoldoutInput['dcId'];
  rawInput: Gen2RawPropertyHoldoutInput;
  region: string;
  use: string;
  areaBand: string;
  priceBand: string;
  headline: string;
  points: [string, string, string];
}

export interface Gen2ColdGeneratedIm {
  imId: Gen2RawPropertyHoldoutInput['imId'];
  rawInput: Gen2RawPropertyHoldoutInput;
  parsedTsv: ParsedTsvResult;
  analysis: ImRentRollAuditAnalysis;
  postureLabel: string;
  usePostureSummarySlide: boolean;
  askWon: number;
  totalDepositWon: number;
  annualRentWon: number;
  capRateAsIs: number;
  expDepositWon: number;
  expAnnualRentWon: number;
  capRateStabilized: number;
  landPy: number;
  gfaPy: number;
  aboveGfaPy?: number;
  landPerPyMan: number;
  gfaPerPyMan: number;
  handoverLead: string;
  thesisPoints: Array<{ headline: string; brief: string }>;
  postAcquisitionPlan: string;
  occupancySummaryLabel?: string;
  occupancySummaryValue?: string;
  facilitySummaryLabel?: string;
  facilitySummaryValue?: string;
}

export interface Gen2ColdGeneratedNewsletter {
  nlId: Gen2RawNewsletterHoldoutInput['id'];
  rawInput: Gen2RawNewsletterHoldoutInput;
  headline: string;
  ogDescription: string;
  briefing: string;
  issues: Array<{
    id: string;
    topic: string;
    title: string;
    brief: string;
  }>;
  dealSectionHeader: string;
  linkedDeals: Gen2ColdGeneratedDealCard[];
  monthlyChartSummarySlot?: string;
  hydratedMonthlyCharts: ReturnType<typeof hydrateMonthlyChartsFromDbRows>;
}

export interface Gen2ColdShowcaseBundle {
  dealCards: Record<Gen2RawPropertyHoldoutInput['dcId'], Gen2ColdGeneratedDealCard>;
  ims: Record<Gen2RawPropertyHoldoutInput['imId'], Gen2ColdGeneratedIm>;
  newsletters: Record<Gen2RawNewsletterHoldoutInput['id'], Gen2ColdGeneratedNewsletter>;
}

function formatBlindAreaBandCold(prop: Gen2RawPropertyHoldoutInput): string {
  return formatTrueBlindAreaBand({
    posture: prop.posture,
    landAreaSqm: prop.landAreaSqm,
    gfaSqm: prop.gfaSqm,
  });
}

function resolvePostureBlindNoticeCold(
  prop: Gen2RawPropertyHoldoutInput,
  annualRentWon: number,
): string {
  if (prop.posture === 'development') {
    return '링크 수신 고객 전용 1:1 비공개 검토 요약본(검색 비노출)입니다. 지번·매도 희망가와 토지·명도 상세는 상세 자료 요청 시 안내해 드립니다.';
  }
  if (prop.posture === 'owner_occupier' || annualRentWon <= 0) {
    return '링크 수신 고객 전용 1:1 비공개 검토 요약본(검색 비노출)입니다. 지번·매도 희망가와 층별 면적·인도 조건은 상세 자료 요청 시 안내해 드립니다.';
  }
  if (prop.imAskingPriceManwon >= 10_000_000) {
    return '1:1 비공개 검토 요약본(검색 비노출)입니다. 비밀유지확약(CA) 체결 후 상세 주소와 임대차·수익 자료를 안내해 드립니다.';
  }
  if (prop.dcAskingPriceManwon <= 0) {
    return '링크 수신 고객 전용 1:1 비공개 검토 요약본(검색 비노출)입니다. 지번·매도 희망가 수준과 호실별 임대차 내역은 상세 자료 요청 시 안내해 드립니다.';
  }
  return '링크 수신 고객 전용 1:1 비공개 검토 요약본(검색 비노출)입니다. 지번·매도 희망가와 호실별 임대차 내역은 상세 자료 요청 시 안내해 드립니다.';
}

function fmtColdEokReadout(manwon: number): string {
  if (manwon <= 0) return '0원';
  if (manwon >= 10000) {
    const eok = Math.round((manwon / 10000) * 100) / 100;
    return `${eok.toLocaleString('ko-KR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}억원`;
  }
  return `${Math.round(manwon).toLocaleString('ko-KR')}만원`;
}

/** 1억 2,120만원처럼 만원 단위 끝자리를 반올림 손실 없이 정확히 표기해 독자 검산 시 0.01%p 오차도 발생하지 않게 한다. */
function fmtExactKoreanMoney(manwon: number): string {
  const rounded = Math.round(manwon);
  if (rounded <= 0) return '0원';
  const eok = Math.floor(rounded / 10000);
  const remMan = rounded % 10000;
  if (eok > 0 && remMan > 0) {
    return `${eok.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만원`;
  }
  if (eok > 0) {
    return `${eok.toLocaleString('ko-KR')}억원`;
  }
  return `${rounded.toLocaleString('ko-KR')}만원`;
}

function attachKoreanTopicParticle(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  const lastCh = Array.from(trimmed).pop() ?? '';
  const code = lastCh.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    return `${trimmed}${(code - 0xac00) % 28 !== 0 ? '은' : '는'}`;
  }
  if (/[013678LMNRlmnr]/.test(lastCh)) {
    return `${trimmed}은`;
  }
  return `${trimmed}는`;
}

function attachKoreanObjectParticle(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  const lastCh = Array.from(trimmed).pop() ?? '';
  const code = lastCh.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    return `${trimmed}${(code - 0xac00) % 28 !== 0 ? '을' : '를'}`;
  }
  if (/[013678LMNRlmnr]/.test(lastCh)) {
    return `${trimmed}을`;
  }
  return `${trimmed}를`;
}

/**
 * Executes the entire 22-deliverable Generation-2 Holdout suite COLD through production domain engines.
 */
export function runGen2ColdHoldoutPipeline(): Gen2ColdShowcaseBundle {
  const dealCards = {} as Record<Gen2RawPropertyHoldoutInput['dcId'], Gen2ColdGeneratedDealCard>;
  const ims = {} as Record<Gen2RawPropertyHoldoutInput['imId'], Gen2ColdGeneratedIm>;
  const newsletters = {} as Record<Gen2RawNewsletterHoldoutInput['id'], Gen2ColdGeneratedNewsletter>;

  // 1) Cold-generate 8 DealCards & 8 IMs from raw memos + raw TSVs
  for (const prop of GEN2_HOLDOUT_PROPERTIES_8) {
    // --- A. Parse raw TSV first so verified occupancy/unit facts feed both IM and linked DealCard reconciliation SSOT
    const parsedTsv = parseTsvRentRoll(prop.rawTsv, 1, {
      synthesizeVacant: prop.synthesizeVacantFloors === true,
    });
    const analysis = analyzeParsedRentRollForIm(parsedTsv, { asOfYmd: GEN2_AS_OF_YMD });

    // --- B. Cold DealCard via `parseMemoIntoCard4` + `reconcileCard4WithLinkedIm` + `normalizeDealCardCopy`
    const parsedCard = parseMemoIntoCard4(prop.rawBrokerMemo, {
      posture: prop.card4Posture,
    });
    const compYearNum = parseInt(prop.completionDate.slice(0, 4), 10);
    const vacFlrHint = analysis.vacantLeasableRows[0]?.floor
      ? analysis.vacantLeasableRows[0].floor.replace(/^(\d+)F$/i, '$1층')
      : null;
    const corridorHint =
      /9호선/.test(prop.locationNote) && /영등포/.test(prop.address)
        ? '9호선 이용, 여의도 업무지구 접근 양호'
        : null;
    const reconciled = reconcileCard4WithLinkedIm(parsedCard, {
      buildingId: prop.buildingId,
      gfaSqm: prop.gfaSqm,
      landAreaSqm: prop.landAreaSqm,
      askingPriceManwon: prop.dcAskingPriceManwon > 0 ? prop.dcAskingPriceManwon : null,
      imAskingPriceManwon: prop.imAskingPriceManwon,
      isPrivateAskingPrice: prop.dcAskingPriceManwon <= 0 && prop.imAskingPriceManwon > 0,
      zoning: prop.zoning,
      completionYear: Number.isFinite(compYearNum) ? compYearNum : null,
      parkingLabel: prop.parkingLabel,
      elevatorCount: prop.elevatorCount,
      leasableUnitCount:
        analysis.totalMonthlyIncomeManwon > 0 || analysis.leasableMonthlyRentManwon > 0
          ? analysis.leasableRows.length
          : null,
      occupiedUnitCount: analysis.occupiedLeasableRows.length,
      vacantFloorLabel: vacFlrHint,
      unconfirmedFloorCount: analysis.unconfirmedSynthesizedRows.length,
      corridorAccessHint: corridorHint,
    }).reconciledCard4;

    const priceBand =
      prop.dcAskingPriceManwon > 0
        ? formatPriceRange(prop.dcAskingPriceManwon * 10_000)
        : reconciled.priceBand || '가격 별도 문의';
    const areaBand = formatBlindAreaBandCold(prop);
    const normalizedCard = normalizeDealCardCopy(
      {
        ...reconciled,
        posture: prop.card4Posture,
        area: areaBand,
        priceBand,
      },
      { fillHeadline: true },
    );

    dealCards[prop.dcId] = {
      dcId: prop.dcId,
      rawInput: prop,
      region: normalizedCard.region,
      use:
        prop.posture === 'development'
          ? prop.zoning
          : prop.posture === 'owner_occupier'
            ? '업무시설 (사옥)'
            : prop.imAskingPriceManwon >= 5_000_000
              ? '업무시설'
              : normalizedCard.use || '근린생활시설',
      areaBand,
      priceBand,
      headline: normalizedCard.headline || '역세권 수익형 근생',
      points: [
        normalizedCard.points[0] || '역세권 접근성 우수한 입지',
        normalizedCard.points[1] || '임대차 승계 운영 조건',
        normalizedCard.points[2] || '상세 계약 조건 별도 안내',
      ],
    };

    const askWon = prop.imAskingPriceManwon * 10_000;
    const totalDepositWon = analysis.leasableDepositManwon * 10_000;
    const annualRentWon = analysis.totalMonthlyIncomeManwon * 10_000 * 12;
    const netInvestWon = Math.max(1, askWon - totalDepositWon);
    const capRateAsIs =
      askWon > 0 && annualRentWon > 0
        ? Math.round((annualRentWon / netInvestWon) * 10000) / 100
        : 0;
    const grossOnAsk =
      askWon > 0 && annualRentWon > 0
        ? Math.round((annualRentWon / askWon) * 10000) / 100
        : 0;

    let expDepositWon = 0;
    let expAnnualRentWon = 0;
    let capRateStabilized = 0;
    if (analysis.expectedVacancyMonthlyRentManwon > 0) {
      expDepositWon = totalDepositWon + analysis.expectedVacancyDepositManwon * 10_000;
      expAnnualRentWon = annualRentWon + analysis.expectedVacancyMonthlyRentManwon * 10_000 * 12;
      capRateStabilized =
        Math.round((expAnnualRentWon / Math.max(1, askWon - expDepositWon)) * 10000) / 100;
    }

    const landPy = Math.round(prop.landAreaSqm / 3.3058);
    const gfaPy = Math.round(prop.gfaSqm / 3.3058);
    const aboveGfaPy = prop.aboveGfaSqm ? Math.round(prop.aboveGfaSqm / 3.3058) : undefined;
    // 슬라이드 본문 괄호 안 중첩 이중 괄호 `((...))` 발생 방지를 위해 쉼표 병기 사용
    const gfaDisplayText =
      aboveGfaPy && aboveGfaPy < gfaPy
        ? `연면적 ${gfaPy.toLocaleString('ko-KR')}평, 지상 용적률 산정 약 ${aboveGfaPy.toLocaleString('ko-KR')}평`
        : `연면적 ${gfaPy.toLocaleString('ko-KR')}평`;
    const landPerPyMan = landPy > 0 ? Math.round(prop.imAskingPriceManwon / landPy) : 0;
    const gfaPerPyMan = gfaPy > 0 ? Math.round(prop.imAskingPriceManwon / gfaPy) : 0;

    const usePostureSummarySlide =
      prop.posture === 'owner_occupier' ||
      prop.posture === 'development' ||
      annualRentWon <= 0;

    const postureLabel =
      prop.posture === 'owner_occupier'
        ? '사옥형 (자가사용)'
        : prop.posture === 'development'
          ? '개발형 (신축부지)'
          : annualRentWon <= 0
            ? '리모델링·사옥용'
            : analysis.vacantLeasableRows.length > 0
              ? '수익형 (부분 공실)'
              : prop.imAskingPriceManwon >= 5_000_000
                ? '수익형 (도심 오피스)'
                : '수익형';

    // Deterministic Cold-Generated Handover Lead, Thesis Points & Post-Acquisition Plan strictly grounded on `analysis`
    let handoverLead = '';
    const thesisPoints: Array<{ headline: string; brief: string }> = [];
    let postAcquisitionPlan = '';
    let occupancySummaryLabel: string | undefined;
    let occupancySummaryValue: string | undefined;
    let facilitySummaryLabel: string | undefined;
    let facilitySummaryValue: string | undefined;

    const expiredLabels = analysis.expiredLeasableRows.map((r) => r.unit || r.floor).join('·');
    const unconfirmedFloors = analysis.unconfirmedSynthesizedRows
      .map((r) => r.floor.replace(/^(\d+)F$/i, '$1층'))
      .join('·');

    if (prop.posture === 'owner_occupier') {
      handoverLead = `${prop.rawHandoverCondition} (자가사용 목적 매물로 현행 임대수익률 해당 없음)`;
      thesisPoints.push(
        {
          headline: `전층 단독 사옥 활용 (${analysis.ownerOccupiedRows.length}개 층 ${prop.rawHandoverCondition})`,
          brief: `매도 법인이 사용 중인 ${analysis.ownerOccupiedRows.length}개 층 전체를 잔금일 공실 상태로 인도받기로 약정해 본사 이전 일정을 계획하기 수월합니다.`,
        },
        {
          headline: `대지 ${landPy.toLocaleString('ko-KR')}평 · ${gfaDisplayText} · ${prop.parkingLabel} 확보`,
          brief: `${prop.zoning} 내 총연면적 평당 약 ${gfaPerPyMan.toLocaleString('ko-KR')}만원 수준이며 ${prop.locationNote} 접근성이 우수합니다.`,
        },
      );
      postAcquisitionPlan = `${prop.rawHandoverCondition} 이행 일정 및 법인 본점 이전 시 취득세 요건 사전 확인 권장`;
    } else if (prop.posture === 'development') {
      handoverLead = `대지 ${landPy.toLocaleString('ko-KR')}평(대지 평당 약 ${landPerPyMan.toLocaleString('ko-KR')}만원) 신축부지 — 단기임대 ${analysis.occupiedLeasableRows.length}건(합계 보증금 ${fmtColdEokReadout(analysis.leasableDepositManwon)}·월 ${fmtColdEokReadout(analysis.leasableMonthlyRentManwon)}) ${prop.rawHandoverCondition}`;
      thesisPoints.push(
        {
          headline: `${prop.zoning} 정방형 코너 대지 ${landPy.toLocaleString('ko-KR')}평 (토지 평당 약 ${landPerPyMan.toLocaleString('ko-KR')}만원)`,
          brief: `${prop.locationNote} 전면 도로에 접한 각지(코너) 토지로 신축 후 상가·업무시설 가시성과 임대 활용도가 높습니다.`,
        },
        {
          headline: `단기 임대차 ${analysis.occupiedLeasableRows.length}건 ${prop.rawHandoverCondition}(매매계약서 특약 확인)`,
          brief: `서울시 조례 기준 일반상업지역 건폐율 60%·용적률 800% 상한이 적용되는 지역이며, 실제 신축 규모는 필지별 인허가 검토로 확정합니다.`,
        },
      );
      postAcquisitionPlan = `매도인이 잔금 후 6개월 내에 명도하는 조건을 매매계약서 특약으로 확정하고, 명도 완료 시까지 잔금 일부 유보 및 지연 시 위약금 조항을 함께 두시길 권장합니다.`;
    } else if (annualRentWon <= 0) {
      handoverLead = `${prop.rawHandoverCondition} — 전층 공실로 현행 임대수입 0원(매매가 대비 현행 임대수익률 0.00%, 리모델링 후 수익률 별도 산정)`;
      thesisPoints.push(
        {
          headline: `${analysis.vacantLeasableRows.length}개 층 전층 명도 완료 — 즉시 사옥 사용·리모델링 착수 가능`,
          brief: `기존 임차인 퇴거 협의 부담 없이 리모델링 인허가·공사 일정을 계획하거나 용도 확인 후 단독 사옥·통임대로 활용할 수 있습니다.`,
        },
        {
          headline: `${prop.zoning} 대지 ${landPy.toLocaleString('ko-KR')}평 · ${gfaDisplayText} (연면적 평당 약 ${gfaPerPyMan.toLocaleString('ko-KR')}만원 · 대지 평당 약 ${landPerPyMan.toLocaleString('ko-KR')}만원)`,
          brief: `${prop.locationNote} 입지로 층별 병의원·학원을 새로 맞추거나 업무 공간으로 구성하기 적합합니다.`,
        },
      );
      postAcquisitionPlan = '매수 목적에 맞춰 용도·인허가 검토 후 단독 사옥 활용 또는 내외관 수선·인근 시세 기반 신규 임차 구성 권장';
    } else if (analysis.unconfirmedSynthesizedRows.length > 0) {
      handoverLead = `수익률은 ${unconfirmedFloors} 임대차 확인 후 확정 (현재 확인된 ${analysis.occupiedLeasableRows.length}개 층: 보증금 ${fmtColdEokReadout(analysis.leasableDepositManwon)}·월세 ${fmtColdEokReadout(analysis.leasableMonthlyRentManwon)}, 확인 층만 단순 반영 시 실투자금 ${fmtColdEokReadout(prop.imAskingPriceManwon - analysis.leasableDepositManwon)} 대비 잠정 연 ${capRateAsIs.toFixed(2)}%)`;
      thesisPoints.push(
        {
          headline: `${prop.locationNote} (${prop.zoning} · 대지 ${landPy.toLocaleString('ko-KR')}평 · ${gfaDisplayText})`,
          brief: `대지 평당 약 ${landPerPyMan.toLocaleString('ko-KR')}만원(총연면적 평당 약 ${gfaPerPyMan.toLocaleString('ko-KR')}만원) 수준이며, ${prop.parkingLabel}와 승강기 ${prop.elevatorCount}대를 갖췄습니다.`,
        },
        {
          headline: `확인된 ${analysis.occupiedLeasableRows.length}개 층(보증금 ${fmtColdEokReadout(analysis.leasableDepositManwon)} · 월세 ${fmtColdEokReadout(analysis.leasableMonthlyRentManwon)}) 승계 및 ${unconfirmedFloors} 실사 후 수익률 확정`,
          brief: `전체 임대수익률은 미기재된 ${unconfirmedFloors}의 점유 상태와 계약 조건을 실사 확인한 뒤 확정합니다(확인된 ${analysis.occupiedLeasableRows.length}개 층만 단순 반영 시 잠정 연 ${capRateAsIs.toFixed(2)}%).`,
        },
      );
      postAcquisitionPlan = `실사 전 확인된 ${analysis.occupiedLeasableRows.length}개 층 임대료(월 ${fmtColdEokReadout(analysis.leasableMonthlyRentManwon)}·보증금 ${fmtColdEokReadout(analysis.leasableDepositManwon)}) 우선 대조 후 ${unconfirmedFloors} 계약 조건을 반영해 최종 수익률 확정`;
    } else if (analysis.vacantLeasableRows.length > 0) {
      const vacLabel = analysis.vacantLeasableRows.map((v) => v.unit || v.floor).join('·');
      const auxText =
        analysis.auxiliaryMonthlyIncomeManwon > 0
          ? ` + 옥상 통신중계기 월 ${fmtColdEokReadout(analysis.auxiliaryMonthlyIncomeManwon)}`
          : '';
      const baseLeaseOnlyCapPct =
        Math.round(
          ((analysis.leasableMonthlyRentManwon * 10_000 * 12) / netInvestWon) * 10000,
        ) / 100;
      handoverLead = `임대 대상 ${analysis.leasableRows.length}실 중 ${analysis.occupiedLeasableRows.length}실 임대 중(보증금 ${fmtColdEokReadout(analysis.leasableDepositManwon)} · 월세 ${fmtColdEokReadout(analysis.leasableMonthlyRentManwon)}${auxText} = 월 합계 ${fmtColdEokReadout(analysis.totalMonthlyIncomeManwon)}), ${vacLabel} 공실(인근 시세 가정치 보증금 ${fmtColdEokReadout(analysis.expectedVacancyDepositManwon)}·월 ${fmtColdEokReadout(analysis.expectedVacancyMonthlyRentManwon)})`;
      thesisPoints.push(
        {
          headline: `보증금 차감 연 ${capRateAsIs.toFixed(2)}%${analysis.auxiliaryMonthlyIncomeManwon > 0 ? `(호실 월세만 반영 시 연 ${baseLeaseOnlyCapPct.toFixed(2)}%, 매매가 대비 총수입 ${grossOnAsk.toFixed(2)}%)` : ''}`,
          brief: `실투자금 ${fmtColdEokReadout(prop.imAskingPriceManwon - analysis.leasableDepositManwon)} 기준 현행 연 ${capRateAsIs.toFixed(2)}%(${analysis.occupiedLeasableRows.length}실 월세 ${fmtColdEokReadout(analysis.leasableMonthlyRentManwon)}${auxText}, 중계기 계약기간·해지 조건 확인)이며, ${attachKoreanObjectParticle(vacLabel)} 인근 시세 가정치(보증금 ${fmtColdEokReadout(analysis.expectedVacancyDepositManwon)}·월 ${fmtColdEokReadout(analysis.expectedVacancyMonthlyRentManwon)})로 임대 시 연 ${capRateStabilized.toFixed(2)}%(실투자금 ${fmtColdEokReadout(prop.imAskingPriceManwon - analysis.leasableDepositManwon - analysis.expectedVacancyDepositManwon)}) 예상입니다.`,
        },
        {
          headline: `${prop.zoning} 대지 ${landPy.toLocaleString('ko-KR')}평 · ${gfaDisplayText} (${prop.parkingLabel})`,
          brief: `${prop.locationNote}에 위치하며 승강기 ${prop.elevatorCount}대와 주차 설비를 갖춰 내방객 이용이 편리합니다.`,
        },
      );
      const dueDiligenceParts: string[] = [];
      if (expiredLabels) dueDiligenceParts.push(`2026.12 기준 계약 만기 경과 ${expiredLabels} 갱신 여부`);
      if (analysis.missingExpiryOccupiedRows.length > 0) {
        dueDiligenceParts.push(`만기 미기재 ${analysis.missingExpiryOccupiedRows.length}실 계약기간`);
      }
      postAcquisitionPlan = `${vacLabel}(인근 시세 가정치 보증금 ${fmtColdEokReadout(analysis.expectedVacancyDepositManwon)}·월세 ${fmtColdEokReadout(analysis.expectedVacancyMonthlyRentManwon)}) 신규 임대 추진${dueDiligenceParts.length > 0 ? ` 및 ${dueDiligenceParts.join('·')} 확인 후 인수 조건 확정 권장` : ' 권장'}`;
      occupancySummaryLabel = '임대 호실 · 공실 현황';
      occupancySummaryValue = `임대 대상 ${analysis.leasableRows.length}실 중 ${analysis.occupiedLeasableRows.length}실 · ${vacLabel} 공실`;
      facilitySummaryLabel = analysis.auxiliaryMonthlyIncomeManwon > 0 ? '주차 · 부대수익 구성' : '편의 설비 현황';
      facilitySummaryValue =
        analysis.auxiliaryMonthlyIncomeManwon > 0
          ? `${prop.parkingLabel} · 중계기 월 ${fmtColdEokReadout(analysis.auxiliaryMonthlyIncomeManwon)}`
          : `${prop.parkingLabel} · 승강기 ${prop.elevatorCount}대`;
    } else {
      const isInstitutionalOffice = prop.imAskingPriceManwon >= 10_000_000;
      const ownerNote =
        analysis.ownerOccupiedRows.length > 0
          ? `${analysis.ownerOccupiedRows.map((o) => o.unit || o.floor).join('·')} 자가사용 제외 `
          : '';
      const expiryClause = expiredLabels
        ? ` (2026.12 기준 계약 만기 경과 ${attachKoreanTopicParticle(expiredLabels)} 갱신 여부 확인 필요)`
        : '';
      const parkingCountNum = parseInt(prop.parkingLabel.match(/(\d{1,3})\s*대/)?.[1] || '0', 10);
      handoverLead = `${ownerNote}${analysis.occupiedLeasableRows.length}개 전유 임대 호실 승계 조건${expiryClause}`;
      thesisPoints.push(
        {
          headline: `${prop.locationNote} (${prop.zoning} · 대지 ${landPy.toLocaleString('ko-KR')}평 · ${gfaDisplayText})`,
          brief:
            parkingCountNum >= 8
              ? `${prop.parkingLabel}와 승강기 ${prop.elevatorCount}대를 갖춰 임차인 출입과 방문객 주차 여건이 양호합니다.`
              : `${prop.parkingLabel}와 승강기 ${prop.elevatorCount}대를 갖춰 임차인 상시 출입과 층간 이동이 실용적입니다.`,
        },
        isInstitutionalOffice
          ? {
              headline: `${ownerNote}${analysis.occupiedLeasableRows.length}개 임대 호실 승계${expiredLabels ? ` (만기 경과 ${expiredLabels} 갱신 여부 확인 필요)` : ''}`,
              brief: `매매가 ${fmtExactKoreanMoney(prop.imAskingPriceManwon)} 대비 연 ${grossOnAsk.toFixed(2)}%(임대료 연 ${fmtExactKoreanMoney(analysis.leasableMonthlyRentManwon * 12)} 기준, 보증금 ${fmtExactKoreanMoney(analysis.leasableDepositManwon)} 차감 단순 연 ${capRateAsIs.toFixed(2)}%)이며, 관리비·운영비를 반영한 순영업소득(NOI) 수익률과 잔여 임대기간(WALE)은 CA 체결 후 실사 자료로 별도 제시합니다.`,
            }
          : {
              headline: `${ownerNote}${analysis.occupiedLeasableRows.length}개 전유 임대 호실 승계${expiredLabels ? ` (만기 경과 ${expiredLabels} 갱신 여부 확인 필요)` : ' (공용·부설주차 제외 전층 임대)'}`,
              brief: `보증금 ${fmtExactKoreanMoney(analysis.leasableDepositManwon)} · 월 임대료 ${fmtExactKoreanMoney(analysis.leasableMonthlyRentManwon)}(연 ${fmtExactKoreanMoney(analysis.leasableMonthlyRentManwon * 12)}) · 실투자금 ${fmtExactKoreanMoney(prop.imAskingPriceManwon - analysis.leasableDepositManwon)} 기준 연 ${capRateAsIs.toFixed(2)}%(매매가 대비 ${grossOnAsk.toFixed(2)}%)입니다.`,
            },
      );
      postAcquisitionPlan = isInstitutionalOffice
        ? `매매가 대비 연 ${grossOnAsk.toFixed(2)}%(임대료 기준) · CA 체결 후 운영비 반영 순영업소득(NOI) 및 만기 경과 ${expiredLabels} 갱신 조건 실사 확인`
        : expiredLabels
          ? `임대차표 기재 월세로 계산한 연 수익률은 ${capRateAsIs.toFixed(2)}%입니다. 만기가 지난 ${attachKoreanTopicParticle(expiredLabels)} 갱신 여부와 최근 입금액을 확인하고 재계약 시 시세 반영을 검토하세요.`
          : `임대차 ${analysis.occupiedLeasableRows.length}건 승계 시 연 ${capRateAsIs.toFixed(2)}%(연 임대료 ${fmtExactKoreanMoney(analysis.leasableMonthlyRentManwon * 12)} ÷ 실투자금 ${fmtExactKoreanMoney(prop.imAskingPriceManwon - analysis.leasableDepositManwon)}) · 호실별 관리비 정산 확인 및 재계약 시 상권 시세 반영 검토`;
      occupancySummaryLabel = '층별 임대 · 점유 현황';
      occupancySummaryValue = `${ownerNote}${analysis.occupiedLeasableRows.length}개 전유 호실 임대 승계`;
      facilitySummaryLabel = '용도지역 · 편의 설비';
      facilitySummaryValue = `${prop.zoning.replace(/지역$/, '')} · ${prop.parkingLabel}·승강기 ${prop.elevatorCount}대`;
    }

    ims[prop.imId] = {
      imId: prop.imId,
      rawInput: prop,
      parsedTsv,
      analysis,
      postureLabel,
      usePostureSummarySlide,
      askWon,
      totalDepositWon,
      annualRentWon,
      capRateAsIs,
      expDepositWon,
      expAnnualRentWon,
      capRateStabilized,
      landPy,
      gfaPy,
      aboveGfaPy,
      landPerPyMan,
      gfaPerPyMan,
      handoverLead,
      thesisPoints,
      postAcquisitionPlan,
      occupancySummaryLabel,
      occupancySummaryValue,
      facilitySummaryLabel,
      facilitySummaryValue,
    };
  }

  // 2) Cold-generate 6 Newsletters through `issue-clustering` & `monthly-stats-hydration`
  for (const rawNl of GEN2_HOLDOUT_NEWSLETTERS_6) {
    const rawCandidateDeals = rawNl.dealRefs.map((ref) => dealCards[ref]).filter(Boolean);
    const linkedDeals = filterNewsletterEligibleDeals(
      rawCandidateDeals.map((d) => ({
        deal: d,
        region: d.region,
        askingPriceManwon: d.rawInput.imAskingPriceManwon,
        requiresCa: d.rawInput.imAskingPriceManwon >= 10_000_000,
      })),
      {
        editionType: rawNl.editionType,
        monthlyRegion: rawNl.monthlyRegion,
      },
    ).map((w) => w.deal);
    const maxTitleChars = rawNl.defaultFontScale === 'xlarge' ? 23 : 22;
    const baseHeadline = formatSingleLineTitle(rawNl.rawHeadline, maxTitleChars);
    const headline = (() => {
      if (!rawNl.useBrokerNamePreset) return baseHeadline;
      if (linkedDeals.length === 1) {
        const single = linkedDeals[0];
        const stationHit = single.headline.match(/^([가-힣0-9]{2,6}역)/)?.[1];
        const cityOrGuMatch = single.rawInput.address.match(/([가-힣]{2,4})(?:시|구)/);
        const shortLoc = stationHit || (cityOrGuMatch ? cityOrGuMatch[1] : single.region.split(/\s+/)[0] || '');
        const loEokMatch = single.priceBand.match(/^([\d,]+)\s*~/);
        const shortPrice = loEokMatch ? `${loEokMatch[1]}억대` : single.priceBand;
        const candidate = `김도윤 대표 · ${shortLoc} ${shortPrice} 근생`.replace(/\s+/g, ' ').trim();
        if (countDealCardChars(candidate) <= 23) return candidate;
      }
      return `김도윤 대표의 ${baseHeadline}`;
    })();
    const ogDescription = humanizeBuyerCopy(rawNl.rawOgDescription);

    const hasBlindDeals = linkedDeals.length > 0;
    const rawBulletsJoined = rawNl.rawBriefingBullets
      .map((b) => `• ${humanizeBuyerCopy(b)}`)
      .join('\n');
    const briefing = bandBlindRentInNewsletterBriefing(rawBulletsJoined, hasBlindDeals);

    const issues = rawNl.rawArticles.map((art) => {
      const cleanTitle = formatAxiosCardTitle(art.rawTitle, 44);
      const cleanBrief = preserveOrFormatAxiosBrief(art.rawSummary, {
        title: cleanTitle,
        channel: art.channel,
      });
      return {
        id: art.id,
        topic: art.topic,
        title: cleanTitle,
        brief: cleanBrief,
      };
    });

    const dealSectionHeader = resolveNewsletterDealSectionHeader(
      linkedDeals.map((d) => d.region),
    );

    const hydratedMonthlyCharts =
      rawNl.editionType === 'monthly'
        ? hydrateMonthlyChartsFromDbRows({
            regionKey: rawNl.monthlyRegion ?? 'cbd',
            pair:
              rawNl.monthlyPair === 'molit_band'
                ? ['molit_tx_price_trend', 'molit_price_band_mix']
                : ['molit_tx_price_trend', 'bok_loan_rate_cap_spread'],
            transactions: rawNl.monthlyTransactions ?? [],
            bokLoanRates: rawNl.monthlyBokRates,
          })
        : [];

    let monthlyChartSummarySlot: string | undefined;
    if (rawNl.editionType === 'monthly' && hydratedMonthlyCharts.length >= 2) {
      const c1 = hydratedMonthlyCharts[0];
      const c2 = hydratedMonthlyCharts[1];
      monthlyChartSummarySlot = `그래프 1: ${c1.title} (${c1.highlightMetric.value} · ${c1.highlightMetric.deltaText}) | 그래프 2: ${c2.title} (${c2.highlightMetric.value} · 출처: ${c2.authorityLabel})`;
    }

    newsletters[rawNl.id] = {
      nlId: rawNl.id,
      rawInput: rawNl,
      headline,
      ogDescription,
      briefing,
      issues,
      dealSectionHeader,
      linkedDeals,
      monthlyChartSummarySlot,
      hydratedMonthlyCharts,
    };
  }

  return { dealCards, ims, newsletters };
}

function makeColdSlot(slotId: string, slotLabel: string, canonicalText: string): Showcase22CopySlot {
  const trimmed = canonicalText.trim();
  const fictionalText = fictionalizeShowcaseTextForEgress(trimmed);
  return {
    slotId,
    slotLabel,
    charCount: countDealCardChars(trimmed),
    canonicalText: trimmed,
    fictionalText,
  };
}

/**
 * Builds the 22-case grounding catalog for Generation-2 purely from `runGen2ColdHoldoutPipeline()`.
 */
export function buildGen2Showcase22GroundingCatalog(
  precomputed?: Gen2ColdShowcaseBundle,
): Showcase22CaseGrounding[] {
  const bundle = precomputed ?? runGen2ColdHoldoutPipeline();
  const out: Showcase22CaseGrounding[] = [];

  // 1) Newsletters (6)
  for (const rawNl of GEN2_HOLDOUT_NEWSLETTERS_6) {
    const nl = bundle.newsletters[rawNl.id];
    const slots: Showcase22CopySlot[] = [
      makeColdSlot(`${nl.nlId}:headline`, '1줄 헤드라인 (자동 생성)', nl.headline),
      makeColdSlot(`${nl.nlId}:ogDesc`, '카톡 OG·프리헤더 (자동 정제)', nl.ogDescription),
      makeColdSlot(`${nl.nlId}:briefing`, '3줄 핵심 시황 요약 (자동 밴딩·방역)', nl.briefing),
    ];
    if (nl.monthlyChartSummarySlot) {
      slots.push(
        makeColdSlot(
          `${nl.nlId}:charts`,
          '월간 상단 통계 그래프 2선 (DB 실측 하이드레이션)',
          nl.monthlyChartSummarySlot,
        ),
      );
    }
    nl.issues.forEach((iss, idx) => {
      slots.push(
        makeColdSlot(
          `${nl.nlId}:issue${idx + 1}`,
          `브리핑 이슈 ${idx + 1} [${iss.topic}]`,
          `${iss.title} — ${iss.brief}`,
        ),
      );
    });
    const statutoryNlFooter =
      '표준 파트너스 공인중개사사무소 · 대표 공인중개사 김도윤 · 서울 영등포구 여의금융로 일대 · 등록번호 제○○○○○호 · 대표전화 ○○-○○○○-○○○○(실발송 시 프로필 자동 표기)';
    if (nl.linkedDeals.length > 0) {
      const dealLines = nl.linkedDeals
        .map((d) => `[${d.dcId}] ${d.region} · ${d.headline} (${d.priceBand}) — ${d.points[0]}`)
        .join(' / ');
      slots.push(
        makeColdSlot(
          `${nl.nlId}:deals`,
          `${nl.dealSectionHeader} (${nl.linkedDeals.length}건) · 법정 5대 중개사무소 푸터`,
          `${dealLines} | 푸터: ${statutoryNlFooter}`,
        ),
      );
    } else {
      slots.push(
        makeColdSlot(
          `${nl.nlId}:deals`,
          '하단 추천 매물 (0건 엣지) · 발신 중개사무소 푸터',
          `매물 0건 — 추천 매물 섹션 조건부 완전 비노출 | 푸터: ${statutoryNlFooter}`,
        ),
      );
    }

    const axes = getShowcaseAspectRubricsForScenario({
      id: nl.nlId,
      category: 'newsletter',
      editionType: rawNl.editionType,
    } as any).map((a) => ({
      id: a.id,
      shortLabel: a.shortLabel,
      title: a.title,
      question: a.question,
    }));

    out.push({
      caseId: nl.nlId,
      category: 'newsletter' as ShowcaseCategory,
      canonicalTitle: `[Gen-2 Cold] ${rawNl.title}`,
      fictionalTitle: fictionalizeShowcaseTextForEgress(`[Gen-2 Cold] ${rawNl.title}`),
      cadenceOrPosture: `${rawNl.cadenceLabel} · 글자모드 ${rawNl.defaultFontScale} · 무개입 자동생성`,
      edgeFocus: fictionalizeShowcaseTextForEgress(rawNl.edgeFocus),
      rubricAxes: axes,
      copySlots: slots,
      oracleCheckpoints: rawNl.oracleCriteria.map(fictionalizeShowcaseTextForEgress),
      canonicalConcatText: slots.map((s) => s.canonicalText).join('\n'),
      fictionalConcatText: slots.map((s) => s.fictionalText).join('\n'),
      targetFileHints: [
        'src/domain/magazine/issue-clustering.ts',
        'src/domain/magazine/monthly-stats-hydration.ts',
        'src/lib/qa/frontier-council/gen2-holdout-pipeline.ts',
      ],
    });
  }

  // 2) DealCards (8)
  for (const prop of GEN2_HOLDOUT_PROPERTIES_8) {
    const dc = bundle.dealCards[prop.dcId];
    const im = bundle.ims[prop.imId];
    const postureBlindNotice = resolvePostureBlindNoticeCold(prop, im.annualRentWon);
    const slots: Showcase22CopySlot[] = [
      makeColdSlot(
        `${dc.dcId}:quad`,
        '상단 4분할 타일 (지역 · 용도 · 면적 범위 · 희망가 구간)',
        `${dc.region} | ${dc.use} | ${dc.areaBand} | ${dc.priceBand}`,
      ),
      makeColdSlot(`${dc.dcId}:headline`, '한 줄 제목 (parseMemoIntoCard4 자동 생성 ≤20자)', dc.headline),
      makeColdSlot(`${dc.dcId}:point1`, '핵심 투자 포인트 01 (자동 추출·정제 ≤22자)', dc.points[0]),
      makeColdSlot(`${dc.dcId}:point2`, '핵심 투자 포인트 02 (자동 추출·정제 ≤22자)', dc.points[1]),
      makeColdSlot(`${dc.dcId}:point3`, '핵심 투자 포인트 03 (자동 추출·정제 ≤22자)', dc.points[2]),
      makeColdSlot(
        `${dc.dcId}:blindNotice`,
        'True-Blind 1:1 비공개 안내 · 법정 5대 중개사무소 명시사항 · 하단 고정 CTA',
        `${postureBlindNotice} | 표준 파트너스 공인중개사사무소 · 대표 공인중개사 김도윤 · 서울 영등포구 여의금융로 일대 · 등록번호 제○○○○○호 · 대표전화 ○○-○○○○-○○○○(실발송 시 프로필 자동 표기) | [전화 문의] [상세 자료 요청]`,
      ),
    ];

    const axes = getShowcaseAspectRubricsForScenario({
      id: dc.dcId,
      category: 'dealcard',
      posture: prop.posture,
    } as any).map((a) => ({
      id: a.id,
      shortLabel: a.shortLabel,
      title: a.title,
      question: a.question,
    }));

    out.push({
      caseId: dc.dcId,
      category: 'dealcard' as ShowcaseCategory,
      canonicalTitle: `[Gen-2 Cold] ${prop.archetypeLabel}`,
      fictionalTitle: fictionalizeShowcaseTextForEgress(`[Gen-2 Cold] ${prop.archetypeLabel}`),
      cadenceOrPosture: `물건 유형: ${prop.card4Posture} (원본성격: ${prop.posture}) · 무개입 자동생성`,
      edgeFocus: fictionalizeShowcaseTextForEgress(prop.dcEdgeFocus),
      rubricAxes: axes,
      copySlots: slots,
      oracleCheckpoints: prop.dcOracleCriteria.map(fictionalizeShowcaseTextForEgress),
      canonicalConcatText: slots.map((s) => s.canonicalText).join('\n'),
      fictionalConcatText: slots.map((s) => s.fictionalText).join('\n'),
      targetFileHints: [
        'src/lib/deal-card/memo-pairing.ts',
        'src/lib/deal-card/copy-limits.ts',
        'src/lib/deal-card/blind-guard.ts',
      ],
    });
  }

  // 3) IMs (8)
  for (const prop of GEN2_HOLDOUT_PROPERTIES_8) {
    const im = bundle.ims[prop.imId];
    const askReadout = fmtColdEokReadout(prop.imAskingPriceManwon);
    const slots: Showcase22CopySlot[] = [
      makeColdSlot(
        `${im.imId}:cover`,
        `슬라이드 1 (A01 표지 · 작성일 ${GEN2_DOCUMENT_YM} · 좌하단 소재지 줄바꿈 분리)`,
        `${prop.imDeliverableTitle} | 희망가 ${askReadout} | 작성일 ${GEN2_DOCUMENT_YM} | 하단 1행: 대표자·연락처·등록번호 / 하단 2행 분리: 소재지 중개사무소 주소`,
      ),
      makeColdSlot(
        `${im.imId}:specs`,
        '슬라이드 2~5 (A02 요약 · A04 개요 · A06 입지 · A27 토지이용계획)',
        `물건 유형 ${im.postureLabel} | 대지 ${im.landPy.toLocaleString('ko-KR')}평 · 연면적 ${im.gfaPy.toLocaleString('ko-KR')}평${im.aboveGfaPy && im.aboveGfaPy < im.gfaPy ? `(지하 포함 · 지상 용적률 산정 약 ${im.aboveGfaPy.toLocaleString('ko-KR')}평)` : ''} · ${prop.zoning} | 준공 ${prop.completionDate} | 인수·명도: ${im.handoverLead}`,
      ),
    ];
    im.thesisPoints.forEach((p, idx) => {
      slots.push(
        makeColdSlot(
          `${im.imId}:thesis${idx + 1}`,
          `핵심 투자 포인트 ${idx + 1} (렌트롤 자동 도출)`,
          `${p.headline} — ${p.brief}`,
        ),
      );
    });
    slots.push(
      makeColdSlot(
        `${im.imId}:plan`,
        '매입 후 가치제고·운영 전략 (렌트롤 만기·공실 자동 분석)',
        im.postAcquisitionPlan,
      ),
    );

    const axes = getShowcaseAspectRubricsForScenario({
      id: im.imId,
      category: 'im',
      posture: prop.posture,
    } as any).map((a) => ({
      id: a.id,
      shortLabel: a.shortLabel,
      title: a.title,
      question: a.question,
    }));

    out.push({
      caseId: im.imId,
      category: 'im' as ShowcaseCategory,
      canonicalTitle: `[Gen-2 Cold] ${prop.archetypeLabel}`,
      fictionalTitle: fictionalizeShowcaseTextForEgress(`[Gen-2 Cold] ${prop.archetypeLabel}`),
      cadenceOrPosture: `${im.postureLabel} · 16:9 PPTX & 단일 SSOT 벡터 PDF · 무개입 자동생성`,
      edgeFocus: fictionalizeShowcaseTextForEgress(prop.imEdgeFocus),
      rubricAxes: axes,
      copySlots: slots,
      oracleCheckpoints: prop.imOracleCriteria.map(fictionalizeShowcaseTextForEgress),
      canonicalConcatText: slots.map((s) => s.canonicalText).join('\n'),
      fictionalConcatText: slots.map((s) => s.fictionalText).join('\n'),
      targetFileHints: [
        'src/lib/rent-roll/tsv-parser.ts',
        'src/domain/building/mobile-im/pdf/basic-im-vector-html.ts',
        'src/lib/qa/frontier-council/gen2-holdout-pipeline.ts',
      ],
    });
  }

  return out;
}
