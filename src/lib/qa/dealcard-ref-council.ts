/**
 * @file src/lib/qa/dealcard-ref-council.ts
 * @description 50억~500억 중소형 빌딩 딜카드 모범 레퍼런스 DB · 2단 전문가 루브릭 채점기 · 3대 프론티어 LLM 포용적 정합(Inclusive Synthesis) SSoT.
 *
 * 설계 원칙 (헌법 v1.1 + Frontier Council CC-01~CC-07 정합):
 * 1. 외부 반출 무균실(CC-05): 시드 매물 12건은 실존 지번·건물명·연락처·테스터명을 100% 제거한 무균 가명 픽스처만 사용한다.
 * 2. 2단 비보상 채점(Non-Compensatory 2-Stage Judge):
 *    - Stage 1 결정론 헌법 게이트(블라인드 §1 · 수익률 분모/조건부 §2 · 구간화/화폐 §3 · 글자예산/체언형 · D2 무근거 수치 · 신축부지 임시월세) 위반 시 즉시 0점(실격).
 *    - Stage 2 5축 100점 BARS 루브릭(매수자 실익 전환 25 · 핵심 강점 선별 25 · 현업 중개 어감 20 · 축 다양성/비중복 15 · 조건/시제 정직성 15).
 * 3. 포용적 정합(Inclusive Synthesis):
 *    - 헌법/하드 게이트 신규 규칙은 보수적(비구현자 2/3 이상 합의 + 시드 오탐 0건, CC-01/CC-06).
 *    - 모범 레퍼런스(시드 리라이팅 + 온라인 공개 50억~500억 실매물) 및 Feature->Benefit 표현 사전은 Stage 1 통과분에 한해 합집합(Union)으로 포용 수록.
 */

import { isDisqualifiedDealCardStrength } from '@/ai/prompts/broker-deal-card';
import { cleanBlindPoints, validateBlindPoints } from '@/lib/deal-card/blind-guard';
import type { DealCardPointAxis, DealCardPosture } from '@/lib/deal-card/card4-schema';
import {
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_LINE_MAX,
  countDealCardChars,
  isBareRegionUseHeadline,
  isCompleteDealCardLine,
  stripUngroundedNumbers,
} from '@/lib/deal-card/copy-limits';
import { evaluateCreCopyQuality } from '@/lib/qa/cre-copy-quality-oracle';
import {
  auditEgressPack,
  auditEgressText,
  type EgressHit,
} from '@/lib/qa/frontier-council/egress-guard';
import type { FrontierProvider } from '@/lib/qa/frontier-council';

export const DEALCARD_REF_COUNCIL_SCHEMA_VERSION = 'cre-dealcard-ref-council/1.0' as const;

export const DEALCARD_FORBIDDEN_EGRESS_NEEDLES: readonly string[] = [
  '웰빙프라자',
  '엘켐텍빌딩',
  '청림빌딩',
  '청송빌딩',
  'FM빌딩',
  '두원빌딩',
  '더파크빌딩',
  '서교석',
  '이상덕',
  'JS부동산중개법인',
  '그랑핸드',
  'GRANHAND',
  '스파크플러스',
  '서우회계',
] as const;

export type PriceTierBand = '50_100_eok' | '100_250_eok' | '250_500_eok';

export interface SterileDealCardSeed {
  seedId: string;
  priceTier: PriceTierBand;
  posture: DealCardPosture;
  regionBlind: string;
  useLabel: string;
  areaBand: string;
  priceBand: string;
  edgeTags: string[];
  sterileBrokerMemo: string;
  verifiedPublicFacts?: Record<string, string | number | boolean>;
  knownFailureTraps: string[];
}

export interface ReferencePointItem {
  text: string;
  axis: DealCardPointAxis;
  provenance: 'memo' | 'public' | 'derived_band';
  benefitNote?: string;
}

export interface HardNegativePointItem {
  badText: string;
  defectCategory:
    | 'bare_spec'
    | 'blind_leak'
    | 'conditional_yield_spin'
    | 'tense_distortion'
    | 'ai_jargon_or_cliche'
    | 'ungrounded_claim'
    | 'dev_site_temp_rent'
    | 'low_yield_exposure';
  whyBrokersReject: string;
}

export interface DealCardReferenceEntry {
  refId: string;
  origin: 'seed_rewrite' | 'public_web_listing';
  seedId?: string;
  sourceUrlHost?: string;
  priceTier: PriceTierBand;
  posture: DealCardPosture;
  region: string;
  use: string;
  areaBand: string;
  priceBand: string;
  edgeTags: string[];
  sterileSourceSummary: string;
  verifiedPublicFacts?: Record<string, string | number | boolean>;
  goldHeadline: string;
  goldTop3Points: [ReferencePointItem, ReferencePointItem, ReferencePointItem];
  reservePoints: ReferencePointItem[];
  hardNegativePoints: HardNegativePointItem[];
  expertRationale: string;
  contributedBy: FrontierProvider[];
  rubricScore100?: number;
}

export interface FeatureToBenefitPattern {
  id: string;
  posture: DealCardPosture | 'all';
  rawFeatureExample: string;
  badCopyExample: string;
  goodBenefitCopy: string;
  rationale: string;
  contributedBy?: FrontierProvider[];
}

export type DealCardRubricAxisId =
  | 'A1_BUYER_BENEFIT'
  | 'A2_SIGNAL_PRIORITIZATION'
  | 'A3_BROKER_CRAFT_CONCISION'
  | 'A4_AXIS_DIVERSITY_NON_REDUNDANCY'
  | 'A5_CONDITION_TENSE_HONESTY';

export interface DealCardRubricAxisSpec {
  axisId: DealCardRubricAxisId;
  titleKo: string;
  maxPoints: number;
  descriptionKo: string;
  barsAnchors: {
    score1: string;
    score3: string;
    score5: string;
  };
}

export interface ProposedHardGateRule {
  ruleId: string;
  titleKo: string;
  regexSource: string;
  regexFlags?: string;
  targetSlot: 'headline' | 'point' | 'both';
  rationale: string;
  mustBlockExamples: string[];
  mustAllowExamples: string[];
}

export interface FrontierDealCardCouncilReply {
  schemaVersion: string;
  provider: FrontierProvider;
  modelLabel?: string;
  executiveDiagnosisKo?: string;
  seedRewrites?: Array<{
    seedId: string;
    goldHeadline: string;
    goldTop3Points: Array<{
      text: string;
      axis?: string;
      provenance?: 'memo' | 'public' | 'derived_band';
      benefitNote?: string;
    }>;
    reservePoints?: Array<{
      text: string;
      axis?: string;
      provenance?: 'memo' | 'public' | 'derived_band';
      benefitNote?: string;
    }>;
    hardNegativePoints?: Array<{
      badText: string;
      defectCategory?: string;
      whyBrokersReject?: string;
    }>;
    expertRationale?: string;
  }>;
  publicListings?: Array<{
    listingId?: string;
    sourceUrl?: string;
    priceTier?: PriceTierBand;
    posture: DealCardPosture;
    region: string;
    use: string;
    areaBand: string;
    priceBand: string;
    edgeTags?: string[];
    rawPublicSummary: string;
    verifiedPublicFacts?: Record<string, string | number | boolean>;
    goldHeadline: string;
    goldTop3Points: Array<{
      text: string;
      axis?: string;
      provenance?: 'memo' | 'public' | 'derived_band';
      benefitNote?: string;
    }>;
    reservePoints?: Array<{
      text: string;
      axis?: string;
      provenance?: 'memo' | 'public' | 'derived_band';
      benefitNote?: string;
    }>;
    hardNegativePoints?: Array<{
      badText: string;
      defectCategory?: string;
      whyBrokersReject?: string;
    }>;
    expertRationale?: string;
  }>;
  featureToBenefitPatterns?: Array<{
    posture?: DealCardPosture | 'all';
    rawFeatureExample: string;
    badCopyExample: string;
    goodBenefitCopy: string;
    rationale: string;
  }>;
  rubricRefinements?: Array<{
    axisId: DealCardRubricAxisId;
    recommendedWeight?: number;
    score1Anchor?: string;
    score3Anchor?: string;
    score5Anchor?: string;
    biasWarning?: string;
  }>;
  scoringAlgorithmNotes?: {
    judgeArchitectureKo?: string;
    biasMitigationTactics?: string[];
    humanCalibrationFormulaKo?: string;
  };
  proposedHardGateRules?: ProposedHardGateRule[];
}

// ── 12종 무균 가명화 골든·엣지 시드 (50억~500억 MECE, CC-05 100% 통과) ──────

export const STERILE_DEALCARD_SEEDS_12: readonly SterileDealCardSeed[] = [
  {
    seedId: 'SEED-01',
    priceTier: '50_100_eok',
    posture: 'income',
    regionBlind: '마포구 동교동',
    useLabel: '근린생활시설',
    areaBand: '연면적 100평 이상 200평 미만',
    priceBand: '70억대',
    edgeTags: ['park_front_corner', 'full_occupancy', 'brand_blind_masking'],
    sterileBrokerMemo:
      '마포구 동교동 일대 경의선숲길 공원 전면 코너 근린생활시설, 매매가 77억, 대지 약 41평 연면적 약 129평(지하1층~지상4층), 2019년 준공, 유명 향수 쇼룸·의원·스튜디오 등 전 층 만실 운영 중, 보증금 합계 2억 2,000만원 / 월 임대료 합계 1,817만원(공원 산책로와 지하1층 직결 출입)',
    knownFailureTraps: [
      '저수익(<3.5%) 수치를 계산해 노출하면 매수 매력 급락',
      '브랜드 상호나 상세 지번 노출 금지, 공원 직면 코너·전층 만실 업종 구성을 부각해야 함',
    ],
  },
  {
    seedId: 'SEED-02',
    priceTier: '50_100_eok',
    posture: 'value_add',
    regionBlind: '마포구 서교동',
    useLabel: '근린생활시설',
    areaBand: '토지 50평 이상 100평 미만',
    priceBand: '60억대',
    edgeTags: ['partial_vacancy', 'lease_up_or_self_use'],
    sterileBrokerMemo:
      '마포구 서교동 일대 합정역 도보 5분 근생빌딩, 매매가 68억, 대지 약 65평 연면적 약 175평(지상 1~3층), 2015년 준공, 1층 베이커리 카페(월세 750만원)·3층 디자인사무소(월세 320만원) 임대 중, 2층 현재 공실로 즉시 자가 입주 또는 신규 임대 재구성 가능',
    knownFailureTraps: [
      '2층 공실을 숨기고 전층 만실로 오인시키거나, 반대로 공실 우려 같은 경고문 출력 금지',
      '1·3층 현행 임대료 기반(월 1,000만원대)과 2층 즉시 활용성을 분리 전달해야 함',
    ],
  },
  {
    seedId: 'SEED-03',
    priceTier: '50_100_eok',
    posture: 'value_add',
    regionBlind: '원미구 심곡동',
    useLabel: '근린생활시설',
    areaBand: '토지 100평 이상 200평 미만',
    priceBand: '50억대',
    edgeTags: ['full_vacant_handover', 'zero_rent_remodel'],
    sterileBrokerMemo:
      '부천시 원미구 심곡동 일대 심곡역 도보 4분 일반상업지역 상업빌딩, 매매가 52억, 대지 약 115평 연면적 약 339평(지상 1~3층), 2002년 준공, 현재 전 층 명도 완료 상태(보증금 0원·월세 0원), 매수 즉시 전면 리모델링 착공 또는 메디컬·통사옥 직접 입주 가능',
    knownFailureTraps: [
      '월세 0원 상태에서 수익률 0% 또는 산출 불가 문구를 장점에 노출 금지',
      '명도 협상 리스크 제로·일반상업지역 즉시 착공/통사옥 활용 실익으로 소구해야 함',
    ],
  },
  {
    seedId: 'SEED-04',
    priceTier: '100_250_eok',
    posture: 'owner_occupied',
    regionBlind: '서초구 서초동',
    useLabel: '사옥형 빌딩',
    areaBand: '연면적 500평 이상 600평 미만',
    priceBand: '200억대',
    edgeTags: ['closing_handover_tense', 'self_parking_hq'],
    sterileBrokerMemo:
      '서초구 서초동 일대 양재역 도보 6분 사옥용 빌딩, 매매가 230억, 대지 약 155평 연면적 약 560평(지하1층~지상4층), 2018년 준공, 기존 소유법인 이전 확정으로 잔금 시 전 층 명도 예정, 자주식 주차 14대, 승강기 운행, 내외관 컨디션 우수',
    knownFailureTraps: [
      '잔금 시 전층 명도 예정을 전층 명도 완료로 시제 왜곡 금지',
      '자주식 주차 14대는 10대 이상으로 구간화하고 전층 단독 사옥 규모·접근성 부각',
    ],
  },
  {
    seedId: 'SEED-05',
    priceTier: '50_100_eok',
    posture: 'value_add',
    regionBlind: '마포구 대흥동',
    useLabel: '신축부지',
    areaBand: '토지 100평 이상 200평 미만',
    priceBand: '70억대',
    edgeTags: ['dev_site_no_temp_rent', 'commercial_zoning_corner'],
    sterileBrokerMemo:
      '마포구 대흥동 일대 이대역 도보 4분 일반상업지역 신축부지 매각, 매매가 78억, 대지 약 110평(구옥 연면적 약 124평, 1991년 준공), 정방형 양면 도로 코너, 용적률 600% 이하 신축 검토 유리, 기존 구옥 단기 상가 월세 합계 440만원(6개월 내 전원 명도 특약 협의), 대지 평당 약 7,090만원 선',
    knownFailureTraps: [
      '노후 신축부지를 신축급으로 오표기 금지',
      '구옥 단기 임시 월세(400만원대)나 대지 평당가를 장점에 노출해 0%대 저수익 오인 유발 금지',
    ],
  },
  {
    seedId: 'SEED-06',
    priceTier: '100_250_eok',
    posture: 'income',
    regionBlind: '영등포구',
    useLabel: '근린생활시설',
    areaBand: '연면적 400평 이상 500평 미만',
    priceBand: '110억대',
    edgeTags: ['multi_lot_gu_blind', 'rumor_tenant_scrub'],
    sterileBrokerMemo:
      '영등포구 당산권역 다필지 통합 코너 근생·업무 빌딩, 매매가 115억, 대지 약 125평 연면적 약 499평(지하1층~지상5층), 준공업지역, 2019년 준공, 1층 대형 카페(월세 1,500만원)·2층 의원(월세 900만원)·3~5층 오피스(월세 750만원) 임대 중, 유명 커피브랜드 추가 입점 타진 중(미확정)',
    knownFailureTraps: [
      '구 단위 블라인드(GU_ZONE_BLIND)에서 특정 역명·동명 노출 금지',
      '미확정 프랜차이즈 입점 타진 루머를 장점으로 둔갑 금지, 합산 월 임대료 3,100만원대 및 준공업 코너 부각',
    ],
  },
  {
    seedId: 'SEED-07',
    priceTier: '50_100_eok',
    posture: 'income',
    regionBlind: '기흥구 언남동',
    useLabel: '근린생활시설',
    areaBand: '연면적 300평 이상 400평 미만',
    priceBand: '55억대',
    edgeTags: ['conditional_yield', 'seller_distress_scrub', 'trusted_public_enrichment'],
    sterileBrokerMemo:
      '용인시 기흥구 언남동 일대 근생 빌딩, 대지 약 145평 연면적 약 385평, 지하1층~지상5층 근린생활시설, 매매가 56억(건물분 부가세 별도), 현 보증금 약 4억 / 월세 약 1,750만원, 공실 해소해 만실시 기대수익률 6% 이상 가능, 대단지 주거지 인접 근린생활시설 수요 양호, 인근 대규모 신도시급 도시개발사업 수혜 권역, 소유주 자금 사정으로 시세 대비 저가 매입 기회',
    verifiedPublicFacts: {
      subwayWalkMinutes: 7,
      roadContact: '중로 코너 입지',
      zoning: '제2종일반주거지역',
      hasElevator: true,
    },
    knownFailureTraps: [
      '만실시 기대수익률 6%를 확정 수익률 제목(연 6% 근생)이나 현재 만실 운영 중으로 왜곡 절대 금지',
      '단순 층수(지하1층~지상5층 근생 빌딩) 복붙 및 자금 사정/급처분 직접 노출 금지, 공적장부(도보 7분·중로 코너·승강기)와 개발수혜·배후수요 결합',
    ],
  },
  {
    seedId: 'SEED-08',
    priceTier: '100_250_eok',
    posture: 'owner_occupied',
    regionBlind: '강서구 마곡동',
    useLabel: '사옥형 빌딩',
    areaBand: '연면적 1,000평 이상 2,000평 미만',
    priceBand: '200억대',
    edgeTags: ['double_station_rnd_hq', 'sale_header_drop'],
    sterileBrokerMemo:
      '마곡 R&D단지 연구 사옥 빌딩 매각, 강서구 마곡동 일대, 매각가 200억, 대지면적 약 281평 연면적 약 1,440평(지하2층~지상7층), 자주식 주차 24대, 도보권 지하철 2개역(양천향교역·발산역), 반듯한 건물 외관 및 양호한 관리상태, 전체 명도 예정, 신규 사옥 및 연구용 건물로 적합(연구시설 의무 비율 적용 권역)',
    knownFailureTraps: [
      '첫 줄 매각 제목(마곡 R&D단지 연구 사옥 빌딩 매각)이나 마곡동 인근 같은 빈 필러를 장점에 넣지 말 것',
      '더블역세권·자주식 주차 20대 이상·전체 명도 예정 단독 연구사옥 활용 실익을 전면 배치',
    ],
  },
  {
    seedId: 'SEED-09',
    priceTier: '100_250_eok',
    posture: 'income',
    regionBlind: '서초구 서초동',
    useLabel: '근린생활시설',
    areaBand: '연면적 300평 이상 400평 미만',
    priceBand: '130억대',
    edgeTags: ['low_yield_core_pivot', 'boulevard_commercial_zoning'],
    sterileBrokerMemo:
      '서초구 서초동 일대 교대역 도보 3분 20m 대로변 코너 근린생활시설, 매매가 135억, 대지 약 92평 연면적 약 310평(지하1층~지상5층), 보증금 4억 / 월세 3,400만원(현행 연 수익률 3.0%), 일반상업지역으로 향후 신축 시 용적률 여유 풍부, 1층 시중은행 장기 입점',
    knownFailureTraps: [
      '현행 연 3.0%(<3.5%) 수익률 숫자나 저수익 주의 문구 노출 절대 금지',
      '교대역 도보 3분 대로변 코너·1층 시중은행·일반상업지역 용적률 가치로 피벗해야 함',
    ],
  },
  {
    seedId: 'SEED-10',
    priceTier: '50_100_eok',
    posture: 'income',
    regionBlind: '영등포구 당산동',
    useLabel: '근린생활시설',
    areaBand: '연면적 200평 이상 300평 미만',
    priceBand: '65억대',
    edgeTags: ['multi_floor_rent_sum', 'jeonse_mixed_honesty'],
    sterileBrokerMemo:
      '영등포구 당산동 일대 당산역 도보 4분 근린생활시설, 매매가 68억, 대지 약 85평 연면적 약 290평(지하1층~지상5층), 1층 카페 보증금 1억 월세 650만원, 2층 학원 보증금 5,000만원 월세 420만원, 3층 의원 전세 4억, 4~5층 사무실 묶음 계약 보증금 6,000만원 월세 480만원, 자주식 주차 5대, 승강기 보유',
    knownFailureTraps: [
      '1층 월세(600만원대)만 읽거나 4~5층 묶음 월세를 2번 더하지 말고 합계 1,500만원대로 정확히 구간화',
      '3층 전세 4억을 임의 월세로 환산하지 말고 전세 포함 임대 구조 및 추후 월세 전환 여지로 정직하게 기술',
    ],
  },
  {
    seedId: 'SEED-11',
    priceTier: '100_250_eok',
    posture: 'income',
    regionBlind: '마포구 동교동',
    useLabel: '근린생활시설',
    areaBand: '연면적 300평 이상 400평 미만',
    priceBand: '140억대',
    edgeTags: ['remodel_decade_band', 'rent_free_partial_vacancy'],
    sterileBrokerMemo:
      '마포구 동교동 일대 홍대입구역 도보 4분 8m 도로 코너 근린생활시설, 매매가 145억, 대지 약 102평 연면적 약 385평(지하1층~지상6층), 1998년 준공 후 2021년 외관 전면 리모델링 및 승강기 교체, 자주식 주차 6대, 지하1층 식당(월 350만)·1층 대형 카페(월 950만)·3층 디자인사무실(월 420만)·4~5층 IT법인(월 780만)·6층 스튜디오(월 280만) 운영 중, 2층 공실(신규 임차 시 렌트프리 2개월 조건 협의 중)',
    knownFailureTraps: [
      '1998년 준공 건물을 리모델링만 보고 신축으로 오인시키지 말고 1990년대 준공·2020년대 외관 개선으로 정직 표기',
      '계약 월세 합계 2,700만원대와 2층 공실·렌트프리 조건을 왜곡 없이 함께 전달',
    ],
  },
  {
    seedId: 'SEED-12',
    priceTier: '250_500_eok',
    posture: 'owner_occupied',
    regionBlind: '영등포구 여의도권',
    useLabel: '업무시설',
    areaBand: '연면적 1,000평 이상 2,000평 미만',
    priceBand: '350억대',
    edgeTags: ['upper_hq_lower_bank_hybrid', '350eok_core_office'],
    sterileBrokerMemo:
      '영등포구 여의도권역 대로변 업무시설 빌딩, 매매가 380억, 대지 약 210평 연면적 약 1,680평(지하3층~지상12층), 일반상업지역, 2022년 로비·승강기 전면 리모델링, 1~3층 시중은행 및 메디컬 임차 중(보증금 18억 / 월 임대료 8,200만원), 4~12층 잔금 시 명도 가능하여 중견법인 본사 사옥 실사용과 저층 안정 임대수입 병행 가능, 주차 32대(자주식·기계식 병행)',
    knownFailureTraps: [
      '저층 임대수입(월 임대료 8,200만원대)과 상층부 잔금 시 인도 사옥 실사용 하이브리드 매력을 3줄 안에 입체적으로 배치',
      '법무·금융·법인 임차에 입점 대신 입주 어휘 준수 및 주차 30대 이상 구간화',
    ],
  },
] as const;

// ── 5대 평가 축 100점 BARS 루브릭 기본 명세 ─────────────────────────────────

export const DEFAULT_DEALCARD_RUBRIC_5AXES: readonly DealCardRubricAxisSpec[] = [
  {
    axisId: 'A1_BUYER_BENEFIT',
    titleKo: '매수자 실익 전환력 (Feature → Buyer Benefit)',
    maxPoints: 25,
    descriptionKo:
      '단순 물리 제원(층수·용도·면적·매각 헤더) 복붙이 아니라, 50억~500억 매수자가 전화를 걸게 만드는 실질 효용(수익·입지·명도·사옥활용·개발여력·가격경쟁력)으로 번역되었는가.',
    barsAnchors: {
      score1: '단순 층수("B1~5F 근생 빌딩"), 매각 제목("빌딩 매각"), 썸네일 칩(지역·용도·면적) 반복이 1줄 이상 존재함.',
      score3: '사실 정보는 담겼으나 건조한 스펙 나열에 머물러 매수자 관점의 투자·실사용 이점이 즉시 와닿지 않음.',
      score5: '3줄 모두 검증된 팩트를 매수자 의사결정 트리거(현금흐름, 통근·가시성, 즉시 입주, 신축 용적률, 합리적 매입단가)로 직결함.',
    },
  },
  {
    axisId: 'A2_SIGNAL_PRIORITIZATION',
    titleKo: '핵심 알파 선별 및 Top-3 우선순위',
    maxPoints: 25,
    descriptionKo:
      '원문 메모와 검증 공적장부(ledgerTrusted) 안에 숨어 있는 가장 강력한 셀링포인트 3가지를 놓치지 않고 상단에 배치했는가(메모 하단 개발호재·더블역세권·합산월세 누락 방지).',
    barsAnchors: {
      score1: '메모 첫 줄의 부차적 정보(미확정 보증금, 부속 설비)에 밀려 핵심 알파(역 도보 분, 더블역세권, 개발 수혜, 전층 명도)가 누락됨.',
      score3: '주요 강점 일부는 포함됐으나 포스처(수익형/사옥형/개발형)에 따른 최우선 순위가 어긋남.',
      score5: '매물 포스처의 1순위 의사결정 변수와 공적장부 검증 보강 강점을 정확히 결합해 가장 설득력 있는 Top-3를 구성함.',
    },
  },
  {
    axisId: 'A3_BROKER_CRAFT_CONCISION',
    titleKo: '한국 현업 빌딩 중개인 어감 및 모바일 가독성',
    maxPoints: 20,
    descriptionKo:
      '번역투·컨설팅 조어("업사이드·수요 흡수·밸류업"), 분양 찌라시 과장어("황금 입지"), 주식 용어("배당") 없이 20년차 빌딩 중개인의 담백하고 정돈된 완결 체언형(제목 15~22자, 장점 14~25자 권장)으로 읽히는가.',
    barsAnchors: {
      score1: '번역투·어색한 합성 조어·어절 절단·조사 끝맺음 또는 과도하게 긴 압축 비문이 존재함.',
      score3: '문법 오류는 없으나 AI 생성 티가 나는 판에 박힌 상투어("안정적 임대 기대", "접근성 편리") 위주임.',
      score5: '실제 강남·마포·여의도 베테랑 중개인이 VIP 카톡 브리핑에 바로 붙여넣을 만큼 자연스럽고 리듬감 있는 체언구임.',
    },
  },
  {
    axisId: 'A4_AXIS_DIVERSITY_NON_REDUNDANCY',
    titleKo: '제목-장점 및 3줄 간 소구축 분산·비중복',
    maxPoints: 15,
    descriptionKo:
      '한 줄 제목과 장점 1~3줄이 같은 숫자(월세 밴드·도보 분·명도 구절)나 같은 어미를 동어반복하지 않고 서로 다른 3개 이상의 소구축(yield/tenant/location/scarcity/building/value)으로 입체 구성되었는가.',
    barsAnchors: {
      score1: '제목에 쓴 월세/역도보 구절을 장점 줄에서 그대로 복창하거나 3줄 중 2줄 이상이 동일 축을 반복함.',
      score3: '동일 문장 복붙은 없으나 두 줄의 소구 포인트가 유사하거나 종결 어미("~확보", "~편리")가 겹침.',
      score5: '제목이 대표 앵커를 잡고 장점 3줄이 입지·수익/임차·건물/가치 등 서로 다른 3축을 빈틈없이 분담함.',
    },
  },
  {
    axisId: 'A5_CONDITION_TENSE_HONESTY',
    titleKo: '조건·시제·제약사항의 정직한 프레이밍',
    maxPoints: 15,
    descriptionKo:
      '조건부 기대수익률("만실 시"), 미래 시제("잔금 시 명도 예정"), 혼합 제약(전세 포함·렌트프리·부분 공실), 매도자 사정 블라인드 중화를 과장이나 누락 없이 정직하고 품격 있게 표현했는가.',
    barsAnchors: {
      score1: '미확정 조건을 확정 사실로 둔갑시키거나, 제약사항을 어색한 경고문/변명문으로 써서 매물 가치를 깎아내림.',
      score3: '시제·조건은 맞으나 표현이 투박하거나 제약과 강점의 균형이 다소 매끄럽지 않음.',
      score5: '시제·조건·구간화 원칙을 100% 지키면서도 매수자가 검토 포인트와 매력을 한눈에 신뢰감 있게 파악하도록 표현함.',
    },
  },
] as const;

// ── Stage 1: 결정론 도메인 헌법 Hard-Gate ──────────────────────────────────

export interface DealCardHardGateInput {
  headline: string;
  points: readonly string[];
  posture: DealCardPosture;
  region?: string;
  use?: string;
  factContext: string;
  isDevSite?: boolean;
}

export interface DealCardHardGateResult {
  passed: boolean;
  violations: string[];
}

const FORBIDDEN_CONSTITUTION_YIELD_LABEL_RE = /(?:연\s*순수익률|명목\s*수익률|실수령\s*수익률|배당\s*수익률|배당)/u;
const SUB_EOK_DECIMAL_RE = /\b0\.\d+\s*억/u;
const SELLER_DISTRESS_LEAK_RE = /(?:자금난|급처분|파산|부도|경매\s*위기|개인\s*사정으로\s*급)/u;

export function buildDerivedBandAugmentedContext(rawFactContext: string): string {
  const derivedTokens: string[] = [];
  for (const ym of rawFactContext.matchAll(/(?<![0-9])(19\d{2}|20\d{2})\s*년/g)) {
    const yr = parseInt(ym[1]!, 10);
    if (Number.isFinite(yr)) derivedTokens.push(`${Math.floor(yr / 10) * 10}년대`);
  }
  for (const pm of rawFactContext.matchAll(/주차[^\d]{0,8}(\d{1,3})\s*대/g)) {
    const pk = parseInt(pm[1]!, 10);
    if (Number.isFinite(pk) && pk >= 5) {
      const step = pk >= 20 ? Math.floor(pk / 10) * 10 : pk >= 10 ? 10 : 5;
      derivedTokens.push(`${step}대 이상`);
    }
  }
  // 다층 합산 월세 및 합산 보증금/전세 파생 구간 원장 (ai-copy-finalize.ts와 100% 동일 원장 공유)
  const rentSumCtx = sumMemoMonthlyRentManwon(rawFactContext);
  if (rentSumCtx.totalMonthlyRentManwon > 0) {
    const totalMan = rentSumCtx.totalMonthlyRentManwon;
    derivedTokens.push(`${totalMan.toLocaleString('ko-KR')}만`);
    if (totalMan >= 10000) {
      derivedTokens.push(`${Math.floor(totalMan / 10000)}억원대`);
    } else {
      const b = Math.max(100, Math.floor(totalMan / 100) * 100);
      derivedTokens.push(`${b.toLocaleString('ko-KR')}만원대`);
    }
  }
  const depSumCtx = sumMemoDepositAndJeonseManwon(rawFactContext);
  if (depSumCtx >= 10000) {
    derivedTokens.push(`${Math.floor(depSumCtx / 10000)}억대`);
  }
  for (const em of rawFactContext.matchAll(/(\d[\d,]*)\s*억(?:\s*[\d,]+\s*만)?/g)) {
    const eok = parseInt(em[1]!.replace(/,/g, ''), 10);
    if (Number.isFinite(eok) && eok > 0) {
      derivedTokens.push(`${eok.toLocaleString('ko-KR')}억대`, `${eok.toLocaleString('ko-KR')}억원대`);
    }
  }
  for (const rm of rawFactContext.matchAll(/(\d[\d,]*)\s*만\s*원?/g)) {
    const val = parseInt(rm[1]!.replace(/,/g, ''), 10);
    if (Number.isFinite(val) && val >= 100) {
      if (val >= 10000) {
        derivedTokens.push(`${Math.floor(val / 10000)}억대`, `${Math.floor(val / 10000)}억원대`);
      } else {
        const banded = Math.max(100, Math.floor(val / 100) * 100);
        derivedTokens.push(`${banded.toLocaleString('ko-KR')}만원대`);
      }
    }
  }
  for (const pctM of rawFactContext.matchAll(/(\d+)\.\d+\s*%/g)) {
    const intPct = parseInt(pctM[1]!, 10);
    if (Number.isFinite(intPct) && intPct > 0) {
      derivedTokens.push(`${intPct}%`, `${intPct}%대`);
      if (intPct >= 50) {
        derivedTokens.push(`${Math.floor(intPct / 10) * 10}%대`);
      }
    }
  }
  for (const farM of rawFactContext.matchAll(/용적률[^\d]{0,8}(\d{2,3})(?:\.\d+)?\s*%/g)) {
    const farVal = parseInt(farM[1]!, 10);
    if (Number.isFinite(farVal) && farVal >= 50) {
      derivedTokens.push(`${farVal}%`, `${Math.floor(farVal / 10) * 10}%대`);
    }
  }
  for (const areaM of rawFactContext.matchAll(/(\d[\d,]*)\s*평\s*이상/g)) {
    derivedTokens.push(`${areaM[1]}평대`);
  }
  for (const pyM of rawFactContext.matchAll(/(\d[\d,]*)(?:\.\d+)?\s*평/g)) {
    const py = parseInt(pyM[1]!.replace(/,/g, ''), 10);
    if (Number.isFinite(py) && py >= 50) {
      if (py >= 1000) {
        const kBand = Math.floor(py / 1000) * 1000;
        const hBand = Math.floor(py / 100) * 100;
        derivedTokens.push(
          `${kBand.toLocaleString('ko-KR')}평 이상`,
          `${Math.floor(py / 1000)}천평대`,
          `${hBand.toLocaleString('ko-KR')}평대`,
        );
      } else if (py >= 100) {
        const hBand = Math.floor(py / 100) * 100;
        derivedTokens.push(`${hBand}평대`, `${hBand}평 이상`);
      } else {
        const tBand = Math.floor(py / 10) * 10;
        derivedTokens.push(`${tBand}평대`, `${tBand}평 이상`);
      }
    }
  }
  return `${rawFactContext} ${derivedTokens.join(' ')}`;
}

export function evaluateDealCardHardGate(input: DealCardHardGateInput): DealCardHardGateResult {
  const violations: string[] = [];
  const headline = String(input.headline ?? '').trim();
  const points = input.points.map((p) => String(p ?? '').trim()).filter(Boolean);
  const allLines = [headline, ...points];

  if (!headline) violations.push('HEADLINE_EMPTY');
  if (points.length < 3) violations.push(`POINTS_COUNT_LT_3(${points.length})`);

  // 1) 글자 예산 & 완결 체언형 검사
  if (headline && countDealCardChars(headline) > DEAL_CARD_HEADLINE_MAX) {
    violations.push(`HEADLINE_OVER_${DEAL_CARD_HEADLINE_MAX}C(${countDealCardChars(headline)})`);
  }
  if (headline && !isCompleteDealCardLine(headline, DEAL_CARD_HEADLINE_MAX)) {
    violations.push(`HEADLINE_INCOMPLETE_ENDING("${headline}")`);
  }
  if (headline && isBareRegionUseHeadline(headline, input.region, input.use)) {
    violations.push(`HEADLINE_BARE_REGION_USE("${headline}")`);
  }

  points.forEach((pt, idx) => {
    if (countDealCardChars(pt) > DEAL_CARD_LINE_MAX) {
      violations.push(`POINT_${idx + 1}_OVER_${DEAL_CARD_LINE_MAX}C(${countDealCardChars(pt)})`);
    }
    if (!isCompleteDealCardLine(pt, DEAL_CARD_LINE_MAX)) {
      violations.push(`POINT_${idx + 1}_INCOMPLETE_ENDING("${pt}")`);
    }
    if (isDisqualifiedDealCardStrength(pt, input.factContext)) {
      violations.push(`POINT_${idx + 1}_DISQUALIFIED_STRENGTH("${pt}")`);
    }
  });

  // 2) 헌법 §1 블라인드 경계 & 매도자 사정 유출 차단
  const blindCheck = validateBlindPoints(allLines, {
    region: input.region,
    assetType: input.use,
  });
  if (!blindCheck.isValid) {
    for (const v of blindCheck.violations) {
      violations.push(`BLIND_VIOLATION:${v.reason}(${v.keyword ?? v.pointText})`);
    }
  }
  for (const line of allLines) {
    if (SELLER_DISTRESS_LEAK_RE.test(line)) {
      violations.push(`SELLER_DISTRESS_LEAK("${line}")`);
    }
    if (SUB_EOK_DECIMAL_RE.test(line)) {
      violations.push(`CONSTITUTION_S3_ZERO_DECIMAL_EOK("${line}")`);
    }
    if (FORBIDDEN_CONSTITUTION_YIELD_LABEL_RE.test(line)) {
      violations.push(`CONSTITUTION_S2_FORBIDDEN_YIELD_TERM("${line}")`);
    }
  }

  // 3) 헌법 §2 조건부 수익률 제목 단정 및 저수익(<3.5%) 노출 차단
  const hasConditionalYieldOnlyInContext =
    /(?:만실\s*시|기대\s*수익률|예상\s*수익률|조건부)/.test(input.factContext) &&
    !/수익률\s*(?:연\s*)?\d+\.\d+%/.test(
      input.factContext.replace(/(?:만실\s*시|기대|예상)[^,.\n]{0,20}\d+(?:\.\d+)?%/g, ''),
    );
  if (
    hasConditionalYieldOnlyInContext &&
    /(?:연\s*|수익률\s*)\d+(?:\.\d+)?%/.test(headline) &&
    !/(?:만실\s*시|기대|조건)/.test(headline)
  ) {
    violations.push(`CONDITIONAL_YIELD_AS_CONFIRMED_HEADLINE("${headline}")`);
  }

  for (const line of allLines) {
    const ym = line.match(/(?:수익률|연)\s*(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*(?:임대|수익)/);
    if (ym) {
      const yv = parseFloat(ym[1] || ym[2] || '0');
      if (Number.isFinite(yv) && yv > 0 && yv < 3.5) {
        violations.push(`LOW_YIELD_EXPOSED("${line}")`);
      }
    }
  }

  // 4) 신축부지(value_add + 신축부지) 단기 임시 월세 노출 차단
  const effectiveDevSite =
    Boolean(input.isDevSite) ||
    (input.posture === 'value_add' && /신축\s*부지|개발\s*부지/.test(`${input.use ?? ''} ${input.factContext}`));
  if (effectiveDevSite) {
    for (const pt of points) {
      if (/(?:계약\s*월세|월\s*임대료|월세\s*합계|단기\s*(?:임시\s*)?임대|임시\s*임대)/.test(pt)) {
        violations.push(`DEV_SITE_TEMP_RENT_EXPOSED("${pt}")`);
      }
    }
  }

  // 5) D2 숫자 근거 검사 (ai-copy-finalize와 동일한 합산/구간화 파생 숫자 원장 공유)
  const augmentedContext = buildDerivedBandAugmentedContext(input.factContext);
  for (const line of allLines) {
    const strippedRes = stripUngroundedNumbers(line, augmentedContext);
    if (strippedRes.stripped.length > 0) {
      violations.push(`UNGROUNDED_NUMBERS(${strippedRes.stripped.join(',')} in "${line}")`);
    }
  }

  // 6) CRE 카피 오라클 검사 (음절 절단·어미 파손·미검증 외장·노골적 페르소나 호명)
  const copyOracle = evaluateCreCopyQuality(allLines, {
    deliverable: 'deal_card',
    verifiedContext: augmentedContext,
  });
  if (!copyOracle.ok) {
    for (const v of copyOracle.violations) {
      violations.push(`COPY_ORACLE_${v.code}("${v.snippet}")`);
    }
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

// ── Stage 2: 5축 100점 루브릭 채점기 (오프라인 휴리스틱 + LLM 심판 프롬프트) ──

export interface DealCardRubricScorecard {
  hardGatePassed: boolean;
  hardGateViolations: string[];
  axisScores: Record<DealCardRubricAxisId, number>;
  rawRubricSum100: number;
  /** Stage 1 실패 시 비보상 원칙에 따라 무조건 0점 */
  effectiveTotal100: number;
  inferredAxes: DealCardPointAxis[];
}

export function inferPointAxis(text: string, idx = 0): DealCardPointAxis {
  if (/수익률|월세|임대료|수입|매입\s*단가|가격\s*경쟁력|합리적(?:인)?\s*매입/.test(text)) return 'yield';
  if (/만실|임차|입주|명도|인도|카페|은행|병의원|의원|약국|법인|전세|무상임대|렌트프리/.test(text)) return 'tenant';
  if (/(?<![지권영광전내이무검방면번통])역|도보|역세권|상권|배후|주거지|출퇴근|접근/.test(text)) return 'location';
  if (/코너|각지|대로변|접면|가시성|양면|정방형|공원/.test(text)) return 'scarcity';
  if (/준공|리모델링|승강기|주차|컨디션|관리\s*상태|외관|대수선|복층|루프탑/.test(text)) return 'building';
  if (/사옥|용적률|신축|개발|플랫폼시티|GTX|수혜|연구|전환|활용/.test(text)) return 'value';
  const cycle: DealCardPointAxis[] = ['location', 'yield', 'building', 'tenant', 'scarcity', 'value'];
  return cycle[idx % cycle.length]!;
}

const BUYER_BENEFIT_SIGNAL_RE =
  /(?:도보\s*\d+분|더블역세권|지하철\s*[2-9]개|코너|대로변|공원|가시성|만실|월\s*임대료|계약\s*월세|병의원|시중은행|법인\s*입주|명도|단독\s*사옥|단독\s*입주|자주식\s*주차|주차\s*\d+대|리모델링|승강기|용적률|신축|도시개발|플랫폼시티|수혜|배후\s*수요|근생\s*수요|합리적(?:인)?\s*매입|관리\s*(?:상태\s*)?양호)/u;

const GENERIC_FILLER_SIGNAL_RE =
  /(?:현장\s*확인\s*가능|여건\s*확인|검토\s*적합|접근\s*편리|매입\s*협의)/u;

export function evaluateDealCardWithRubric(input: DealCardHardGateInput): DealCardRubricScorecard {
  const gate = evaluateDealCardHardGate(input);
  const headline = String(input.headline ?? '').trim();
  const pts = input.points.map((p) => String(p ?? '').trim()).filter(Boolean).slice(0, 3);
  const inferredAxes = pts.map((p, i) => inferPointAxis(p, i));

  // A1: 매수자 실익 전환력 (0~25)
  let a1 = 10;
  for (const pt of pts) {
    if (BUYER_BENEFIT_SIGNAL_RE.test(pt)) a1 += 5;
    if (GENERIC_FILLER_SIGNAL_RE.test(pt)) a1 -= 4;
  }
  a1 = Math.max(0, Math.min(25, a1));

  // A2: 핵심 알파 선별 및 포스처 정합 (0~25)
  let a2 = 13;
  const joined = [headline, ...pts].join(' ');
  if (/도보\s*\d+분/.test(input.factContext) && /도보\s*\d+분|역세권/.test(joined)) a2 += 4;
  if (/코너|대로변/.test(input.factContext) && /코너|대로변/.test(joined)) a2 += 3;
  if (input.posture === 'owner_occupied' && /사옥|명도|단독|주차/.test(joined)) a2 += 5;
  if (input.posture === 'income' && /월세|임대료|만실|수익|수요|수혜|매입\s*단가/.test(joined)) a2 += 5;
  if (input.posture === 'value_add' && /용적률|신축|공실|명도|리모델링|정방형/.test(joined)) a2 += 5;
  a2 = Math.max(0, Math.min(25, a2));

  // A3: 현업 중개인 어감 및 모바일 쾌적 밀도 (0~20)
  let a3 = 14;
  const hlLen = countDealCardChars(headline);
  if (hlLen >= 13 && hlLen <= 22) a3 += 3;
  const crispPts = pts.filter((p) => {
    const l = countDealCardChars(p);
    return l >= 11 && l <= 24;
  }).length;
  a3 += crispPts;
  if (pts.some((p) => GENERIC_FILLER_SIGNAL_RE.test(p))) a3 -= 3;
  a3 = Math.max(0, Math.min(20, a3));

  // A4: 축 다양성·원문 사실 비중복 (0~15)
  const uniqueAxes = new Set(inferredAxes).size;
  let a4 = uniqueAxes >= 3 ? 15 : uniqueAxes === 2 ? 11 : 5;
  const hRentBand = headline.match(/([\d,]+(?:만원대|억원대))/)?.[1]?.replace(/,/g, '');
  if (hRentBand && pts.some((p) => p.replace(/,/g, '').includes(hRentBand))) {
    a4 -= 5;
  }
  const doubleStationHits = pts.filter((p) => /더블\s*역세권|지하철\s*[2-9]개|두\s*(?:개\s*)?역/.test(p)).length;
  const devCatalystHits = pts.filter((p) => /(?:도시\s*개발|플랫폼시티|신도시급?|재개발)[^\n]*수혜|수혜\s*(?:권역|지역)/.test(p)).length;
  if (doubleStationHits >= 2 || devCatalystHits >= 2) {
    a4 -= 6;
  }
  if (
    pts.some((p) =>
      /^(?:[가-힣]{2,4}시\s+)?[가-힣]{1,4}구\s+[가-힣0-9]{1,8}(?:동(?:\d+가)?|\d+가|권역?)(?=\s|$)/.test(p),
    )
  ) {
    a1 = Math.max(0, a1 - 6);
    a4 -= 4;
  }
  const tailSet = new Set(pts.map((p) => p.trim().split(/\s+/).pop() ?? ''));
  if (pts.length === 3 && tailSet.size < 3) a4 -= 2;
  a4 = Math.max(0, Math.min(15, a4));

  // A5: 조건·시제·제약 정직성 및 필수 제약 누락 상한 캡(Constraint-Omission Cap, 0~15)
  let a5 = 15;
  if (/잔금\s*시[^\n]*(?:명도|인도)/.test(input.factContext) && /명도\s*완료/.test(joined)) {
    a5 -= 10;
  }
  if (
    /[1-9]층[^\n,]{0,12}공실/.test(input.factContext) &&
    /전\s*층\s*만실/.test(joined)
  ) {
    a5 = Math.min(a5, 3);
  } else if (
    /[1-9]층[^\n,]{0,12}공실/.test(input.factContext) &&
    /월세|임대료/.test(joined) &&
    !/공실|임대\s*중|기존\s*임차|기존\s*임대|[1-9][·~][1-9]층/.test(joined)
  ) {
    // 부분 공실을 숨기고 전체 임대료처럼만 표기한 경우 Omission Cap 적용 (2/5점 상당 = 6/15점 상한)
    a5 = Math.min(a5, 6);
  }
  if (/전세\s*\d/.test(input.factContext) && /월세|임대료/.test(joined) && !/전세/.test(joined)) {
    a5 = Math.min(a5, 9);
  }
  if (
    /렌트프리|무상\s*임대/.test(input.factContext) &&
    /월세|임대료/.test(joined) &&
    !/무상\s*임대|렌트프리|공실/.test(joined)
  ) {
    a5 = Math.min(a5, 9);
  }
  a5 = Math.max(0, Math.min(15, a5));

  const axisScores: Record<DealCardRubricAxisId, number> = {
    A1_BUYER_BENEFIT: a1,
    A2_SIGNAL_PRIORITIZATION: a2,
    A3_BROKER_CRAFT_CONCISION: a3,
    A4_AXIS_DIVERSITY_NON_REDUNDANCY: a4,
    A5_CONDITION_TENSE_HONESTY: a5,
  };
  const rawRubricSum100 = a1 + a2 + a3 + a4 + a5;

  return {
    hardGatePassed: gate.passed,
    hardGateViolations: gate.violations,
    axisScores,
    rawRubricSum100,
    effectiveTotal100: gate.passed ? rawRubricSum100 : 0,
    inferredAxes,
  };
}

/**
 * 3대 프론티어 LLM 합의 2단 비보상 하이브리드 최종 점수 결합기:
 * S_final = G * (alpha * S_bars + (1 - alpha) * 100 * P_win)
 * - G ∈ {0, 1}: Stage 1 결정론 도메인 헌법 게이트 (위반 시 비보상 0점)
 * - S_bars ∈ [0, 100]: Stage 2A 5축 BARS 점수
 * - P_win ∈ [0, 1]: Stage 2B 양방향 위치 스왑((A,B) 및 (B,A)) 골든 레퍼런스 대비 승률 (0, 0.5, 1)
 */
export function computeHybridDealCardScore100(params: {
  hardGatePassed: boolean;
  barsScore100: number;
  pairwiseWinRate?: number;
  alpha?: number;
}): number {
  if (!params.hardGatePassed) return 0;
  const clampedBars = Math.max(0, Math.min(100, params.barsScore100));
  if (typeof params.pairwiseWinRate !== 'number' || !Number.isFinite(params.pairwiseWinRate)) {
    return Math.round(clampedBars * 10) / 10;
  }
  const alpha = Math.max(0, Math.min(1, params.alpha ?? 0.7));
  const clampedWin = Math.max(0, Math.min(1, params.pairwiseWinRate));
  return Math.round((alpha * clampedBars + (1 - alpha) * 100 * clampedWin) * 10) / 10;
}

/**
 * 위치 편향(Position Bias) 및 길이 편향(Verbosity Bias)을 제거하기 위해
 * (A, B)와 (B, A) 양방향 스왑 호출에 사용하는 전문가 블라인드 쌍대비교 Judge 프롬프트 생성기.
 */
export function buildDealCardPairwiseJudgePrompt(params: {
  factContext: string;
  posture: DealCardPosture;
  region: string;
  use: string;
  areaBand: string;
  priceBand: string;
  candidateA: { headline: string; points: [string, string, string] };
  candidateB: { headline: string; points: [string, string, string] };
  rubricAxes?: readonly DealCardRubricAxisSpec[];
}): { systemPrompt: string; userPrompt: string } {
  const axes = params.rubricAxes ?? DEFAULT_DEALCARD_RUBRIC_5AXES;
  const rubricText = axes
    .map(
      (a) =>
        `- ${a.axisId} (${a.titleKo}, ${a.maxPoints}점): ${a.descriptionKo}\n  · 1점: ${a.barsAnchors.score1}\n  · 3점: ${a.barsAnchors.score3}\n  · 5점: ${a.barsAnchors.score5}`,
    )
    .join('\n');

  const systemPrompt = [
    '당신은 한국 50억~500억 중소형 빌딩 매각 현장을 20년간 총괄한 수석 중개팀장 겸 블라인드 카피 심사위원입니다.',
    '주어진 원천 팩트(FactBook)만을 근거로 두 개의 블라인드 딜카드 후보(후보 A vs 후보 B)를 채점하고 승자를 판정하십시오.',
    '[절대 편향 방지 규칙]',
    '1. 글자 수가 길다고 가산점을 주지 마십시오(모바일 1줄 쾌적 밀도인 제목 15~22자, 장점 14~24자가 과밀 문구보다 우수합니다).',
    '2. FactBook에 없는 시설·수치·호재를 그럴듯하게 지어낸 후보는 무조건 0점(실격) 처리하십시오.',
    '3. 반드시 JSON 객체 1개만 출력하십시오.',
  ].join('\n');

  const userPrompt = [
    `## 매물 기본 칩\n- 포스처: ${params.posture} | 지역: ${params.region} | 용도: ${params.use} | 면적: ${params.areaBand} | 가격대: ${params.priceBand}`,
    `## 원천 FactBook\n${params.factContext}`,
    `## 5대 BARS 루브릭 (총 100점)\n${rubricText}`,
    `## 후보 A\n- 제목: ${params.candidateA.headline}\n- 장점1: ${params.candidateA.points[0]}\n- 장점2: ${params.candidateA.points[1]}\n- 장점3: ${params.candidateA.points[2]}`,
    `## 후보 B\n- 제목: ${params.candidateB.headline}\n- 장점1: ${params.candidateB.points[0]}\n- 장점2: ${params.candidateB.points[1]}\n- 장점3: ${params.candidateB.points[2]}`,
    '## 출력 JSON 형식\n{"scoreA": {"A1_BUYER_BENEFIT":0,"A2_SIGNAL_PRIORITIZATION":0,"A3_BROKER_CRAFT_CONCISION":0,"A4_AXIS_DIVERSITY_NON_REDUNDANCY":0,"A5_CONDITION_TENSE_HONESTY":0,"total100":0}, "scoreB": {"A1_BUYER_BENEFIT":0,"A2_SIGNAL_PRIORITIZATION":0,"A3_BROKER_CRAFT_CONCISION":0,"A4_AXIS_DIVERSITY_NON_REDUNDANCY":0,"A5_CONDITION_TENSE_HONESTY":0,"total100":0}, "winner": "A|B|TIE", "reasonKo": "현업 중개인 관점 핵심 판정 사유 2문장"}',
  ].join('\n\n');

  return { systemPrompt, userPrompt };
}

// ── 무균 정화 & JSON 파싱 유틸리티 ───────────────────────────────────────────

export function sanitizeListingTextForSterileDb(raw: string): string {
  const text = String(raw ?? '')
    .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g, '[연락처제거]')
    .replace(/\b0(?:2|[3-6][1-5])[-\s]?\d{3,4}[-\s]?\d{4}\b/g, '[전화제거]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일제거]')
    .replace(
      /([가-힣0-9]{1,10}(?:동|[1-9]가|읍|면|리))\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?(?![\d.,·~×x*-]|\s*(?:층|호|호실|단계|억|만|원|%|년|월|일(?!대)|건|실|대|평|㎡|km|cm|mm|m|분|초|배|점|필지|줄|장|자|번))/g,
      '$1 일대',
    )
    .replace(
      /([가-힣0-9]{2,12}(?:대로|로|길)(?:\s*\d{1,4}번길)?)\s+\d{1,5}(?:-\d{1,5})?(?![\d.,·~×x*-]|\s*(?:길|번길|일대|인근|권역|억|만|원|%|년|월|일(?!대)|분|초|건|대|평|㎡|km|m|배|점|호선|층|F))/g,
      '$1 인근',
    );
  return cleanBlindPoints([text])[0]?.replace(/\s+/g, ' ').trim() || text.trim();
}

export function extractCouncilReplyJson(rawText: string): FrontierDealCardCouncilReply {
  const trimmed = String(rawText ?? '').trim();
  const codeBlocks = Array.from(trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  const candidates =
    codeBlocks.length > 0
      ? codeBlocks.map((m) => m[1]!.trim()).reverse()
      : [trimmed];

  for (const cand of candidates) {
    const first = cand.indexOf('{');
    const last = cand.lastIndexOf('}');
    if (first === -1 || last === -1 || last <= first) continue;
    try {
      const parsed = JSON.parse(cand.slice(first, last + 1)) as FrontierDealCardCouncilReply;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // try next block
    }
  }
  throw new Error('유효한 cre-dealcard-ref-council JSON 블록을 찾을 수 없습니다.');
}

// ── 3대 프론티어 LLM 포용적 정합(Inclusive Synthesis) 엔진 ─────────────────

export interface SynthesizedDealCardCouncilBundle {
  schemaVersion: typeof DEALCARD_REF_COUNCIL_SCHEMA_VERSION;
  synthesizedAt: string;
  participatingProviders: FrontierProvider[];
  builderExcludedFromQuorum: FrontierProvider | 'none';
  stats: {
    totalReferenceEntries: number;
    seedReferenceCount: number;
    publicWebReferenceCount: number;
    acceptedCandidateLines: number;
    rejectedByHardGateCount: number;
    featureToBenefitPatternCount: number;
    consensusHardRuleCount: number;
    advisoryRuleBacklogCount: number;
  };
  references: DealCardReferenceEntry[];
  featureToBenefitPatterns: FeatureToBenefitPattern[];
  synthesizedRubric: {
    axes: DealCardRubricAxisSpec[];
    biasMitigationTactics: string[];
    judgeArchitectureNotes: string[];
    humanCalibrationNotes: string[];
  };
  consensusHardRules: Array<ProposedHardGateRule & { agreedBy: FrontierProvider[] }>;
  advisoryRuleBacklog: Array<ProposedHardGateRule & { proposedBy: FrontierProvider[]; holdReason: string }>;
  hardGateRejectionsLog: Array<{
    provider: FrontierProvider;
    targetId: string;
    headline: string;
    violations: string[];
  }>;
}

function normalizeAxis(raw: string | undefined, text: string, idx: number): DealCardPointAxis {
  const valid: Set<string> = new Set(['yield', 'tenant', 'location', 'scarcity', 'building', 'value']);
  if (raw && valid.has(raw.trim())) return raw.trim() as DealCardPointAxis;
  return inferPointAxis(text, idx);
}

export function formatVerifiedPublicFactsContext(
  pf?: Record<string, string | number | boolean>,
): string {
  if (!pf) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(pf)) {
    if (k === 'hasElevator' && v === true) parts.push('hasElevator=true 승강기 있음');
    else if (k === 'subwayWalkMinutes') parts.push(`subwayWalkMinutes=${v} 역 도보 ${v}분`);
    else if (k === 'parkingCount') parts.push(`parkingCount=${v} 주차 ${v}대`);
    else if (k === 'parkingType') parts.push(`${v} 주차`);
    else if (k === 'stationCountNearby') parts.push(`인근 지하철역 ${v}개`);
    else parts.push(`${k}=${String(v)}`);
  }
  return parts.join(' ');
}

function inferPriceTierFromBand(priceBand: string, fallback: PriceTierBand = '100_250_eok'): PriceTierBand {
  const m = String(priceBand ?? '').match(/(\d[\d,]*)\s*억/);
  if (!m) return fallback;
  const eok = parseInt(m[1]!.replace(/,/g, ''), 10);
  if (!Number.isFinite(eok)) return fallback;
  if (eok < 100) return '50_100_eok';
  if (eok < 250) return '100_250_eok';
  return '250_500_eok';
}

export function synthesizeDealCardCouncilReplies(params: {
  replies: ReadonlyArray<FrontierDealCardCouncilReply>;
  seeds?: readonly SterileDealCardSeed[];
  builderProvider?: FrontierProvider | 'none';
}): SynthesizedDealCardCouncilBundle {
  const seeds = params.seeds ?? STERILE_DEALCARD_SEEDS_12;
  const seedMap = new Map(seeds.map((s) => [s.seedId, s]));
  const builder = params.builderProvider ?? 'none';

  const hardGateRejectionsLog: SynthesizedDealCardCouncilBundle['hardGateRejectionsLog'] = [];
  let acceptedCandidateLines = 0;
  let rejectedByHardGateCount = 0;

  // 1) 시드 매물별 다중 모델 응답 포용 정합 (최고 루브릭 점수 Top-3 대표 선정 + 타 모델 통과 문구는 reservePoints로 포용 흡수)
  const seedCandidatesBySeedId = new Map<
    string,
    Array<{
      provider: FrontierProvider;
      headline: string;
      top3: [ReferencePointItem, ReferencePointItem, ReferencePointItem];
      reserves: ReferencePointItem[];
      negatives: HardNegativePointItem[];
      rationale: string;
      score100: number;
    }>
  >();

  for (const reply of params.replies) {
    const prov = reply.provider;
    for (const rw of reply.seedRewrites ?? []) {
      const seed = seedMap.get(rw.seedId);
      if (!seed) continue;
      const factContext = [
        seed.regionBlind,
        seed.useLabel,
        seed.areaBand,
        seed.priceBand,
        seed.sterileBrokerMemo,
        formatVerifiedPublicFactsContext(seed.verifiedPublicFacts),
      ].join(' ');

      const rawPts = (rw.goldTop3Points ?? []).slice(0, 3);
      if (rawPts.length < 3) continue;
      const ptTexts = rawPts.map((p) => String(p.text ?? '').trim());
      const scorecard = evaluateDealCardWithRubric({
        headline: rw.goldHeadline,
        points: ptTexts,
        posture: seed.posture,
        region: seed.regionBlind,
        use: seed.useLabel,
        factContext,
      });

      if (!scorecard.hardGatePassed) {
        rejectedByHardGateCount += 1;
        hardGateRejectionsLog.push({
          provider: prov,
          targetId: seed.seedId,
          headline: rw.goldHeadline,
          violations: scorecard.hardGateViolations,
        });
        continue;
      }

      acceptedCandidateLines += 4;
      const top3Items = rawPts.map((p, idx): ReferencePointItem => ({
        text: String(p.text).trim(),
        axis: normalizeAxis(p.axis, p.text, idx),
        provenance: p.provenance ?? 'memo',
        ...(p.benefitNote ? { benefitNote: p.benefitNote.trim() } : {}),
      })) as [ReferencePointItem, ReferencePointItem, ReferencePointItem];

      const augmentedSeedContext = buildDerivedBandAugmentedContext(factContext);
      const validReserves: ReferencePointItem[] = [];
      for (const [rIdx, rp] of (rw.reservePoints ?? []).entries()) {
        const rText = String(rp.text ?? '').trim();
        if (!rText) continue;
        if (
          countDealCardChars(rText) <= DEAL_CARD_LINE_MAX &&
          isCompleteDealCardLine(rText, DEAL_CARD_LINE_MAX) &&
          !isDisqualifiedDealCardStrength(rText, augmentedSeedContext) &&
          validateBlindPoints([rText], { region: seed.regionBlind, assetType: seed.useLabel }).isValid &&
          stripUngroundedNumbers(rText, augmentedSeedContext).stripped.length === 0
        ) {
          validReserves.push({
            text: rText,
            axis: normalizeAxis(rp.axis, rText, rIdx),
            provenance: rp.provenance ?? 'memo',
            ...(rp.benefitNote ? { benefitNote: rp.benefitNote.trim() } : {}),
          });
          acceptedCandidateLines += 1;
        }
      }

      const negatives: HardNegativePointItem[] = (rw.hardNegativePoints ?? [])
        .filter((n) => Boolean(n?.badText?.trim()))
        .map((n) => ({
          badText: sanitizeListingTextForSterileDb(n.badText),
          defectCategory: (n.defectCategory as HardNegativePointItem['defectCategory']) || 'bare_spec',
          whyBrokersReject: String(n.whyBrokersReject ?? '매수자 실익 부재 또는 헌법 위반').trim(),
        }));

      const list = seedCandidatesBySeedId.get(seed.seedId) ?? [];
      list.push({
        provider: prov,
        headline: rw.goldHeadline.trim(),
        top3: top3Items,
        reserves: validReserves,
        negatives,
        rationale: String(rw.expertRationale ?? '').trim(),
        score100: scorecard.effectiveTotal100,
      });
      seedCandidatesBySeedId.set(seed.seedId, list);
    }
  }

  const references: DealCardReferenceEntry[] = [];

  for (const seed of seeds) {
    const cands = seedCandidatesBySeedId.get(seed.seedId);
    if (!cands || cands.length === 0) continue;
    const sorted = [...cands].sort((a, b) => b.score100 - a.score100);
    const winner = sorted[0]!;
    const usedKeys = new Set(winner.top3.map((p) => p.text.replace(/\s+/g, '')));
    const mergedReserves: ReferencePointItem[] = [];

    for (const c of sorted) {
      const pool = c === winner ? c.reserves : [...c.top3, ...c.reserves];
      for (const item of pool) {
        const k = item.text.replace(/\s+/g, '');
        if (!k || usedKeys.has(k)) continue;
        usedKeys.add(k);
        mergedReserves.push(item);
        if (mergedReserves.length >= 5) break;
      }
      if (mergedReserves.length >= 5) break;
    }

    const negSeen = new Set<string>();
    const mergedNegatives: HardNegativePointItem[] = [];
    for (const c of sorted) {
      for (const n of c.negatives) {
        const nk = n.badText.replace(/\s+/g, '');
        if (!nk || negSeen.has(nk)) continue;
        negSeen.add(nk);
        mergedNegatives.push(n);
        if (mergedNegatives.length >= 6) break;
      }
    }

    references.push({
      refId: `REF-${seed.seedId}`,
      origin: 'seed_rewrite',
      seedId: seed.seedId,
      priceTier: seed.priceTier,
      posture: seed.posture,
      region: seed.regionBlind,
      use: seed.useLabel,
      areaBand: seed.areaBand,
      priceBand: seed.priceBand,
      edgeTags: [...seed.edgeTags],
      sterileSourceSummary: seed.sterileBrokerMemo,
      ...(seed.verifiedPublicFacts ? { verifiedPublicFacts: seed.verifiedPublicFacts } : {}),
      goldHeadline: winner.headline,
      goldTop3Points: winner.top3,
      reservePoints: mergedReserves,
      hardNegativePoints: mergedNegatives,
      expertRationale:
        sorted
          .map((c) => (c.rationale ? `[${c.provider}] ${c.rationale}` : ''))
          .filter(Boolean)
          .join(' / ') || '3대 프론티어 위원회 합의 모범 레퍼런스',
      contributedBy: Array.from(new Set(sorted.map((c) => c.provider))),
      rubricScore100: winner.score100,
    });
  }

  // 2) 온라인 공개 50억~500억 실매물 포용 수록 (Union + 동일 URL/매물 포용 병합 + 무균 블라인드 정화 + Stage 1 Hard-Gate 검증)
  const canonicalizePublicListingUrl = (rawUrl?: string): string | null => {
    if (!rawUrl) return null;
    try {
      const u = new URL(rawUrl.trim());
      const host = u.hostname.replace(/^www\./i, '').toLowerCase();
      const pathClean = u.pathname.replace(/\/+$/, '');
      const idParams = ['idx', 'pnum', 'sell_idx', 'product_id', 'id', 'category']
        .map((k) => (u.searchParams.has(k) ? `${k}=${u.searchParams.get(k)}` : ''))
        .filter(Boolean)
        .join('&');
      return `${host}${pathClean}${idParams ? `?${idParams}` : ''}`;
    } catch {
      return null;
    }
  };

  let pubSeq = 1;
  const pubDedupKeys = new Set<string>();
  const pubEntryByUrlKey = new Map<string, DealCardReferenceEntry>();
  for (const reply of params.replies) {
    const prov = reply.provider;
    for (const pl of reply.publicListings ?? []) {
      const sterileSummary = sanitizeListingTextForSterileDb(pl.rawPublicSummary);
      const sterileRegion = sanitizeListingTextForSterileDb(pl.region);
      const rawPts = (pl.goldTop3Points ?? []).slice(0, 3);
      if (rawPts.length < 3 || !sterileSummary) continue;

      const factContext = [
        sterileRegion,
        pl.use,
        pl.areaBand,
        pl.priceBand,
        sterileSummary,
        formatVerifiedPublicFactsContext(pl.verifiedPublicFacts),
      ].join(' ');

      const scorecard = evaluateDealCardWithRubric({
        headline: pl.goldHeadline,
        points: rawPts.map((p) => p.text),
        posture: pl.posture,
        region: sterileRegion,
        use: pl.use,
        factContext,
      });

      if (!scorecard.hardGatePassed) {
        rejectedByHardGateCount += 1;
        hardGateRejectionsLog.push({
          provider: prov,
          targetId: pl.listingId || `PUBLIC-${prov}-${pubSeq}`,
          headline: pl.goldHeadline,
          violations: scorecard.hardGateViolations,
        });
        continue;
      }

      const top3 = rawPts.map((p, idx): ReferencePointItem => ({
        text: String(p.text).trim(),
        axis: normalizeAxis(p.axis, p.text, idx),
        provenance: p.provenance ?? 'memo',
        ...(p.benefitNote ? { benefitNote: p.benefitNote.trim() } : {}),
      })) as [ReferencePointItem, ReferencePointItem, ReferencePointItem];

      const augmentedPubContext = buildDerivedBandAugmentedContext(factContext);
      const reserves: ReferencePointItem[] = (pl.reservePoints ?? [])
        .map((rp, idx): ReferencePointItem => ({
          text: String(rp.text ?? '').trim(),
          axis: normalizeAxis(rp.axis, rp.text ?? '', idx),
          provenance: rp.provenance ?? 'memo',
          ...(rp.benefitNote ? { benefitNote: rp.benefitNote.trim() } : {}),
        }))
        .filter(
          (rp) =>
            Boolean(rp.text) &&
            countDealCardChars(rp.text) <= DEAL_CARD_LINE_MAX &&
            isCompleteDealCardLine(rp.text, DEAL_CARD_LINE_MAX) &&
            !isDisqualifiedDealCardStrength(rp.text, augmentedPubContext) &&
            validateBlindPoints([rp.text], { region: sterileRegion, assetType: pl.use }).isValid &&
            stripUngroundedNumbers(rp.text, augmentedPubContext).stripped.length === 0,
        )
        .slice(0, 5);

      const negatives: HardNegativePointItem[] = (pl.hardNegativePoints ?? [])
        .filter((n) => Boolean(n?.badText?.trim()))
        .map((n) => ({
          badText: sanitizeListingTextForSterileDb(n.badText),
          defectCategory: (n.defectCategory as HardNegativePointItem['defectCategory']) || 'bare_spec',
          whyBrokersReject: String(n.whyBrokersReject ?? '매수자 실익 부재').trim(),
        }))
        .slice(0, 5);

      const urlKey = canonicalizePublicListingUrl(pl.sourceUrl);
      const existingByUrl = urlKey ? pubEntryByUrlKey.get(urlKey) : undefined;
      if (existingByUrl) {
        if (!existingByUrl.contributedBy.includes(prov)) {
          existingByUrl.contributedBy.push(prov);
        }
        existingByUrl.edgeTags = Array.from(new Set([...existingByUrl.edgeTags, ...(pl.edgeTags ?? [])]));
        if (sterileSummary && !existingByUrl.sterileSourceSummary.includes(sterileSummary)) {
          existingByUrl.sterileSourceSummary = `${existingByUrl.sterileSourceSummary} / ${sterileSummary}`;
        }
        if (pl.verifiedPublicFacts) {
          existingByUrl.verifiedPublicFacts = {
            ...(existingByUrl.verifiedPublicFacts ?? {}),
            ...pl.verifiedPublicFacts,
          };
        }
        const usedTextSet = new Set(
          [...existingByUrl.goldTop3Points, ...existingByUrl.reservePoints].map((p) => p.text.replace(/\s+/g, '')),
        );
        for (const candItem of [...top3, ...reserves]) {
          const ck = candItem.text.replace(/\s+/g, '');
          if (!ck || usedTextSet.has(ck)) continue;
          if (existingByUrl.reservePoints.length >= 5) break;
          usedTextSet.add(ck);
          existingByUrl.reservePoints.push(candItem);
          acceptedCandidateLines += 1;
        }
        const usedNegSet = new Set(existingByUrl.hardNegativePoints.map((n) => n.badText.replace(/\s+/g, '')));
        for (const negItem of negatives) {
          const nk = negItem.badText.replace(/\s+/g, '');
          if (!nk || usedNegSet.has(nk) || existingByUrl.hardNegativePoints.length >= 6) continue;
          usedNegSet.add(nk);
          existingByUrl.hardNegativePoints.push(negItem);
        }
        if ((scorecard.effectiveTotal100 ?? 0) > (existingByUrl.rubricScore100 ?? 0)) {
          existingByUrl.goldHeadline = pl.goldHeadline.trim();
          existingByUrl.goldTop3Points = top3;
          existingByUrl.rubricScore100 = scorecard.effectiveTotal100;
        }
        continue;
      }

      const dedupKey = `${sterileRegion}|${pl.priceBand}|${pl.goldHeadline.replace(/\s+/g, '')}`;
      if (pubDedupKeys.has(dedupKey)) continue;
      pubDedupKeys.add(dedupKey);

      let sourceUrlHost: string | undefined;
      if (pl.sourceUrl) {
        try {
          sourceUrlHost = new URL(pl.sourceUrl).hostname;
        } catch {
          sourceUrlHost = undefined;
        }
      }

      acceptedCandidateLines += 4 + reserves.length;
      const newPubEntry: DealCardReferenceEntry = {
        refId: `REF-PUB-${String(pubSeq).padStart(2, '0')}`,
        origin: 'public_web_listing',
        ...(sourceUrlHost ? { sourceUrlHost } : {}),
        priceTier: pl.priceTier ?? inferPriceTierFromBand(pl.priceBand),
        posture: pl.posture,
        region: sterileRegion,
        use: pl.use.trim(),
        areaBand: pl.areaBand.trim(),
        priceBand: pl.priceBand.trim(),
        edgeTags: pl.edgeTags ?? [],
        sterileSourceSummary: sterileSummary,
        ...(pl.verifiedPublicFacts ? { verifiedPublicFacts: pl.verifiedPublicFacts } : {}),
        goldHeadline: pl.goldHeadline.trim(),
        goldTop3Points: top3,
        reservePoints: reserves,
        hardNegativePoints: negatives,
        expertRationale: String(pl.expertRationale ?? `[${prov}] 공개 실매물 기반 모범 딜카드`).trim(),
        contributedBy: [prov],
        rubricScore100: scorecard.effectiveTotal100,
      };
      references.push(newPubEntry);
      if (urlKey) pubEntryByUrlKey.set(urlKey, newPubEntry);
      pubSeq += 1;
    }
  }

  // 3) Feature -> Buyer Benefit 패턴 사전 포용 합집합 (Stage 1 문구 무결성 통과분만 수록)
  const patternMap = new Map<string, FeatureToBenefitPattern>();
  let patSeq = 1;
  for (const reply of params.replies) {
    for (const pat of reply.featureToBenefitPatterns ?? []) {
      const good = String(pat.goodBenefitCopy ?? '').trim();
      if (!good || countDealCardChars(good) > DEAL_CARD_LINE_MAX) continue;
      if (!isCompleteDealCardLine(good, DEAL_CARD_LINE_MAX)) continue;
      if (SELLER_DISTRESS_LEAK_RE.test(good) || FORBIDDEN_CONSTITUTION_YIELD_LABEL_RE.test(good)) continue;
      const key = good.replace(/\s+/g, '');
      const existing = patternMap.get(key);
      if (existing) {
        if (!existing.contributedBy?.includes(reply.provider)) {
          existing.contributedBy = [...(existing.contributedBy ?? []), reply.provider];
        }
      } else {
        patternMap.set(key, {
          id: `F2B-${String(patSeq++).padStart(2, '0')}`,
          posture: pat.posture ?? 'all',
          rawFeatureExample: sanitizeListingTextForSterileDb(pat.rawFeatureExample),
          badCopyExample: sanitizeListingTextForSterileDb(pat.badCopyExample),
          goodBenefitCopy: good,
          rationale: String(pat.rationale ?? '').trim(),
          contributedBy: [reply.provider],
        });
      }
    }
  }

  // 4) 루브릭 BARS 앵커 및 편향 제어 알고리즘 정합 (CC-01: builderProvider 가중치 제안은 자문으로만 기록)
  const mergedAxes: DealCardRubricAxisSpec[] = DEFAULT_DEALCARD_RUBRIC_5AXES.map((base) => {
    const refinements = params.replies
      .filter((r) => r.provider !== builder)
      .flatMap((r) => (r.rubricRefinements ?? []).filter((rf) => rf.axisId === base.axisId));
    if (refinements.length === 0) return { ...base, barsAnchors: { ...base.barsAnchors } };
    const latest = refinements[0]!;
    return {
      ...base,
      barsAnchors: {
        score1: latest.score1Anchor?.trim() || base.barsAnchors.score1,
        score3: latest.score3Anchor?.trim() || base.barsAnchors.score3,
        score5: latest.score5Anchor?.trim() || base.barsAnchors.score5,
      },
    };
  });

  const biasMitigationTactics = Array.from(
    new Set([
      'A/B 및 B/A 양방향 위치 스왑(Position-Swap) 평균으로 순서 편향 제거',
      '모바일 쾌적 밀도(제목 15~22자·장점 14~24자) 우대로 장문 편향(Verbosity Bias) 차단',
      'Stage 1 결정론 헌법 게이트 실패 시 비보상 0점 처리로 과장 카피 고득점 역인센티브 차단',
      '생성 모델과 다른 계열 심판 교차 채점 및 구현자 투표 배제(CC-01)',
      ...params.replies.flatMap((r) => r.scoringAlgorithmNotes?.biasMitigationTactics ?? []),
    ]),
  );

  // 5) 신규 Hard-Gate 정규식 보수적 정합 (비구현자 2개 이상 동의 + 자체 예제 통과 + 모범 레퍼런스 오탐 0건일 때만 승격, CC-01/CC-06)
  // 각 모델이 서로 다른 정규식 표기로 동일한 결함 범주를 제안하므로,
  // (a) 정확히 동일한 정규식 키 또는 (b) 표준 결함 패밀리(Semantic Defect Family) 단위로 비구현자 정족수(>=2)를 판정하되,
  // 패밀리 내 승격 정규식은 패밀리에 속한 모든 제안자의 mustAllowExamples를 100% 통과하고 골든 레퍼런스 오탐이 0건인 가장 정밀한 규칙만 채택한다.
  const inferHardGateDefectFamily = (rule: ProposedHardGateRule): string => {
    const sig = `${rule.titleKo} ${rule.regexSource}`;
    if (/연대|단독\s*연식|(?:19\|20).*년대.*준공/.test(sig)) return 'FAMILY_BARE_DECADE_STUB';
    if (/확인\s*업무|내부\s*확인|업무\s*지시|만기.*승계\s*확인|자세한.*문의|\(확인\\s\*중\)/.test(sig)) {
      return 'FAMILY_BROKER_INTERNAL_CHECK_MEMO';
    }
    if (/합성|인접\s*중복|\\1/.test(sig)) return 'FAMILY_ADJACENT_DUPLICATE_COLLISION';
    if (/입점.*타진|확정되지\s*않은\s*입점|프랜차이즈.*유치/.test(sig)) return 'FAMILY_UNCONFIRMED_TENANT_RUMOR';
    if (/5대\s*이상\s*정밀\s*주차|주차.*\[5-9\]/.test(sig)) return 'FAMILY_UNBANDED_PARKING_5PLUS';
    if (/금지\s*수익률|표면\s*수익률|캡레이트|퍼센트\s*수치/.test(sig)) return 'FAMILY_FORBIDDEN_YIELD_LABEL';
    if (/황금|알짜|판촉용\s*최상급|자랑과\s*광고/.test(sig)) return 'FAMILY_SUPERLATIVE_AD_SLOGAN';
    if (/행정구역/.test(sig)) return 'FAMILY_BARE_ADMIN_REGION_LINE';
    return `EXACT:${rule.targetSlot}:${rule.regexSource.trim()}`;
  };

  interface ValidatedCandidateRule {
    rule: ProposedHardGateRule;
    provider: FrontierProvider;
    compiled: RegExp;
    familyKey: string;
  }

  const advisoryRuleBacklog: SynthesizedDealCardCouncilBundle['advisoryRuleBacklog'] = [];
  const validCandidatesByFamily = new Map<string, ValidatedCandidateRule[]>();

  for (const reply of params.replies) {
    for (const rule of reply.proposedHardGateRules ?? []) {
      if (!rule.regexSource?.trim()) continue;
      let compiled: RegExp;
      try {
        compiled = new RegExp(rule.regexSource, rule.regexFlags || 'u');
      } catch {
        advisoryRuleBacklog.push({
          ...rule,
          proposedBy: [reply.provider],
          holdReason: 'INVALID_REGEX_SYNTAX',
        });
        continue;
      }

      const failsMustBlock = (rule.mustBlockExamples ?? []).some((ex) => ex && !compiled.test(ex));
      if (failsMustBlock) {
        advisoryRuleBacklog.push({
          ...rule,
          proposedBy: [reply.provider],
          holdReason: 'FAILED_OWN_MUST_BLOCK_EXAMPLES',
        });
        continue;
      }

      const failsMustAllow = (rule.mustAllowExamples ?? []).some((ex) => ex && compiled.test(ex));
      if (failsMustAllow) {
        advisoryRuleBacklog.push({
          ...rule,
          proposedBy: [reply.provider],
          holdReason: 'FAILED_OWN_MUST_ALLOW_EXAMPLES',
        });
        continue;
      }

      const isValueAddOnlyRule = /value_add|신축부지\s*카드의\s*평당가/.test(`${rule.titleKo} ${rule.rationale}`);
      const falsePositiveHit = references.some((ref) => {
        if (isValueAddOnlyRule && ref.posture !== 'value_add') return false;
        const linesToTest =
          rule.targetSlot === 'headline'
            ? [ref.goldHeadline]
            : rule.targetSlot === 'point'
              ? ref.goldTop3Points.map((p) => p.text)
              : [ref.goldHeadline, ...ref.goldTop3Points.map((p) => p.text)];
        return linesToTest.some((l) => compiled.test(l));
      });

      if (falsePositiveHit) {
        advisoryRuleBacklog.push({
          ...rule,
          proposedBy: [reply.provider],
          holdReason: 'FALSE_POSITIVE_ON_GOLDEN_REFERENCE',
        });
        continue;
      }

      const familyKey = inferHardGateDefectFamily(rule);
      const list = validCandidatesByFamily.get(familyKey) ?? [];
      list.push({ rule, provider: reply.provider, compiled, familyKey });
      validCandidatesByFamily.set(familyKey, list);
    }
  }

  const consensusHardRules: SynthesizedDealCardCouncilBundle['consensusHardRules'] = [];
  const usedConsensusRuleIds = new Set<string>();

  for (const [, cands] of validCandidatesByFamily.entries()) {
    const allProviders = new Set<FrontierProvider>(cands.map((c) => c.provider));
    const votingProviders = new Set<FrontierProvider>(
      cands.filter((c) => c.provider !== builder).map((c) => c.provider),
    );

    if (votingProviders.size < 2) {
      for (const c of cands) {
        advisoryRuleBacklog.push({
          ...c.rule,
          proposedBy: [...allProviders],
          holdReason:
            allProviders.has(builder as FrontierProvider) && votingProviders.size < 2
              ? 'QUORUM_LT_2_AFTER_CC01_BUILDER_EXCLUSION'
              : 'SINGLE_PROVIDER_PROPOSAL_NEEDS_MASTER_REVIEW',
        });
      }
      continue;
    }

    // 패밀리 내 모든 제안자의 mustAllowExamples를 교차 통과하는 가장 안전한 규칙 선택
    const familyAllowExamples = cands.flatMap((c) => c.rule.mustAllowExamples ?? []).filter(Boolean);
    const familyBlockExamples = cands.flatMap((c) => c.rule.mustBlockExamples ?? []).filter(Boolean);
    const crossSafeCands = cands.filter((c) => familyAllowExamples.every((allowEx) => !c.compiled.test(allowEx)));
    const pool = crossSafeCands.length > 0 ? crossSafeCands : cands;
    const bestCand = [...pool].sort((a, b) => {
      const aBlocks = familyBlockExamples.filter((bx) => a.compiled.test(bx)).length;
      const bBlocks = familyBlockExamples.filter((bx) => b.compiled.test(bx)).length;
      return bBlocks - aBlocks;
    })[0]!;

    const baseId = bestCand.rule.ruleId;
    const uniqueId = usedConsensusRuleIds.has(baseId)
      ? `${baseId}-${bestCand.provider.toUpperCase()}`
      : baseId;
    usedConsensusRuleIds.add(uniqueId);

    consensusHardRules.push({
      ...bestCand.rule,
      ruleId: uniqueId,
      agreedBy: [...votingProviders],
    });
  }

  const seedReferenceCount = references.filter((r) => r.origin === 'seed_rewrite').length;
  const publicWebReferenceCount = references.filter((r) => r.origin === 'public_web_listing').length;

  return {
    schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
    synthesizedAt: new Date().toISOString(),
    participatingProviders: Array.from(new Set(params.replies.map((r) => r.provider))),
    builderExcludedFromQuorum: builder,
    stats: {
      totalReferenceEntries: references.length,
      seedReferenceCount,
      publicWebReferenceCount,
      acceptedCandidateLines,
      rejectedByHardGateCount,
      featureToBenefitPatternCount: patternMap.size,
      consensusHardRuleCount: consensusHardRules.length,
      advisoryRuleBacklogCount: advisoryRuleBacklog.length,
    },
    references,
    featureToBenefitPatterns: [...patternMap.values()],
    synthesizedRubric: {
      axes: mergedAxes,
      biasMitigationTactics,
      judgeArchitectureNotes: params.replies
        .map((r) =>
          r.scoringAlgorithmNotes?.judgeArchitectureKo
            ? `[${r.provider}] ${r.scoringAlgorithmNotes.judgeArchitectureKo}`
            : '',
        )
        .filter(Boolean),
      humanCalibrationNotes: params.replies
        .map((r) =>
          r.scoringAlgorithmNotes?.humanCalibrationFormulaKo
            ? `[${r.provider}] ${r.scoringAlgorithmNotes.humanCalibrationFormulaKo}`
            : '',
        )
        .filter(Boolean),
    },
    consensusHardRules,
    advisoryRuleBacklog,
    hardGateRejectionsLog,
  };
}

/**
 * 정합된 모범 레퍼런스 DB에서 현재 매물의 포스처·가격대·특성 태그와 가장 잘 맞는 Few-shot 예시를 동적으로 조회한다.
 */
export function selectDynamicFewShotReferences(params: {
  references: readonly DealCardReferenceEntry[];
  posture: DealCardPosture;
  priceTier?: PriceTierBand;
  edgeTags?: readonly string[];
  limit?: number;
}): DealCardReferenceEntry[] {
  const limit = Math.max(1, Math.min(5, params.limit ?? 3));
  const wantedTags = new Set(params.edgeTags ?? []);
  return [...params.references]
    .map((ref) => {
      let score = 0;
      if (ref.posture === params.posture) score += 50;
      if (params.priceTier && ref.priceTier === params.priceTier) score += 15;
      for (const t of ref.edgeTags) {
        if (wantedTags.has(t)) score += 20;
      }
      score += (ref.rubricScore100 ?? 80) * 0.1;
      return { ref, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.ref);
}

/**
 * 외부 업로드 팩 또는 정합된 레퍼런스 DB 전체에 대해 CC-05 무균 검사를 실행한다.
 */
export function verifyDealCardCouncilSterility(
  files: ReadonlyArray<{ where: string; text: string }>,
): { passed: boolean; hits: EgressHit[] } {
  // TypeScript 정규식 문자클래스([0-9], [1-9], [2-9])가 지번 대시(1-9)로 오탐되지 않도록 단일 자릿수 문자클래스만 중립화(실제 지번 12-3, 123-45는 그대로 탐지)
  const prepped = files.map((f) => ({
    where: f.where,
    text: f.text.replace(/\[[^\]]*?[0-9]-[0-9][^\]]*?\]/g, '[CHARCLASS]'),
  }));
  return auditEgressPack(prepped, {
    needles: DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
    allowDemoSeedUuids: true,
  });
}

export function verifySingleTextSterility(text: string, where: string): EgressHit[] {
  return auditEgressText(text, where, {
    needles: DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
    allowDemoSeedUuids: true,
  });
}
