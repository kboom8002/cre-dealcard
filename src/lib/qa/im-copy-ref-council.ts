/**
 * @file src/lib/qa/im-copy-ref-council.ts
 * @description 50억~500억 중소형 빌딩 제안서(IM) 카피(핵심 투자 포인트 3선 · DC→IM 격상 쌍 · 4대 슬라이드 해설)
 *              모범 레퍼런스 DB · 2단 비보상 전문가 루브릭 채점기 · 3대 프론티어 LLM 포용적 정합(Inclusive Synthesis) SSoT.
 *
 * 설계 원칙 (도메인 헌법 v1.2 §1~§8 + Frontier Council CC-01~CC-07 정합):
 * 1. 외부 반출 무균실(CC-05): 시드 15건 및 공개 실매물 수록분은 실존 상세 지번·고객 건물명·연락처·테스터명을 100% 제거한다.
 * 2. 딜카드(블라인드 티저)와 구분되는 IM 고유 도메인 헌법 반영:
 *    - 헌법 §1(v1.2 단일 상세 공개 모드): 정밀 매매가·면적·고유 건물명·역명·임차 상호·주차대수 전면 공개.
 *               '동까지만 비공개' 등 공개 제한 모드는 파이프라인·UX에서 전면 배제하며, AI 서술문 내 지번 숫자 반복과 소유주 직통 연락처만 차단한다.
 *    - 헌법 §2: 본문 허용 수익률 명칭은 '실투자 수익률'과 '렌트프리 반영 시 X%'(임대 미확인 시 '산출 대기')뿐이며,
 *               '명목/실수령/표면/연 순수익률'·'배당' 금지.
 *    - 헌법 §3~§5: '0.xx억' 및 10억 이상 소수점 억('91.9억') 금지, 천 단위 쉼표 필수, 대지/연면적 평당가 분리,
 *                  확정 30일(`settled_30d`) 기준 및 표본 5건 미만 중앙값 단정 금지(범위+건수 병기), 빈칸 추정 금지.
 * 3. 문서 묶음(Multi-Slot Bundle) 2단 비보상 채점:
 *    - Stage 1 결정론 헌법·산술·법령 게이트(위반 시 G=0 즉시 0점, 원천 데이터 충돌 시 HOLD 분리).
 *    - Stage 2 5축 100점 BARS(설득력 25 · 다원천 종합 25 · 수석팀장 문체/조판 밀도 20 · 제목↔본문/슬라이드 비중복 15 · 제약 정직 고지 15, Omission Cap 적용)
 *      + 양방향 위치 스왑((A,B)/(B,A)) 쌍대비교 결합.
 */

import {
  auditImCopyLexicon,
  IM_FORBIDDEN_GUARANTEE_RE,
  IM_FORBIDDEN_META_EXCUSE_RE,
  IM_FORBIDDEN_PERSONA_RE,
  IM_FORBIDDEN_UNVERIFIED_LEGAL_LIMIT_RE,
} from '@/domain/building/mobile-im/im-copy-lexicon-ssot';
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
  validateImGeneratedCopy,
  type AuthoritativeImFactSheet,
  type WorkspaceImFactInput,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { normalizeTerminology } from '@/domain/building/mobile-im/terminology-normalizer';
import { evaluateEditorialCraftHardBlocks } from '@/domain/editorial';
import { cleanBlindPoints } from '@/lib/deal-card/blind-guard';
import {
  DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
  type PriceTierBand,
  type ProposedHardGateRule,
} from '@/lib/qa/dealcard-ref-council';
import type { FrontierProvider } from '@/lib/qa/frontier-council';
import {
  auditEgressPack,
  type EgressHit,
} from '@/lib/qa/frontier-council/egress-guard';

export const IM_COPY_REF_COUNCIL_SCHEMA_VERSION = 'cre-im-copy-ref-council/1.0' as const;

export type ImCanonicalPosture = 'income' | 'owner_occupied' | 'development';
export type ImDisclosureMode = 'detailed_a2' | 'strict_blind';
export type ImPointAxis =
  | 'location_physical'
  | 'lease_cashflow'
  | 'valuation_land'
  | 'occupancy_handover'
  | 'development_far'
  | 'risk_mitigation';

export interface ImReferencePointItem {
  title: string;
  body: string;
  axis: ImPointAxis;
  citedFactKeys?: string[];
}

export interface ImSlideNarrativesBundle {
  /** Slide 4: 입지 및 교통 여건 (2~3문장, 90~220자 권장) */
  location?: string;
  /** Slide 5: 토지·용도지역 및 개별공시지가 추이 해설 (2~3문장, 90~220자 권장) */
  land?: string;
  /** Slide 6~7: 임대차(렌트롤) 및 수익·자본 구조 해설 (2~3문장, 90~240자 권장) */
  leaseYield?: string;
  /** Slide 8~10: 확정 30일(settled_30d) 인근 실거래 비교 맥락 및 클로징 (2~3문장, 90~220자 권장) */
  compsClosing?: string;
}

export interface ImDcUpgradePair {
  dealCardBlindPoints: [string, string, string];
  imUpgradedPoints: [ImReferencePointItem, ImReferencePointItem, ImReferencePointItem];
  upgradePrincipleKo?: string;
}

export interface ImHardNegativeClaim {
  slot: 'point_title' | 'point_body' | 'slide_narrative';
  badText: string;
  defectCategory:
    | 'constitution_yield_or_money'
    | 'lot_or_blind_leak'
    | 'ungrounded_number_or_brand'
    | 'rentfree_or_jeonse_omission'
    | 'legal_limit_overclaim'
    | 'small_sample_median_violation'
    | 'cross_slide_tautology'
    | 'jargon_or_guarantee';
  whyReviewersReject: string;
}

export interface SterileImCopySeed {
  seedId: string;
  pairedDealCardSeedId?: string;
  priceTier: PriceTierBand;
  posture: ImCanonicalPosture;
  disclosureMode: ImDisclosureMode;
  regionLabel: string;
  assetLabel: string;
  priceBand: string;
  edgeTags: string[];
  pairedDealCardTeaser: {
    headline: string;
    top3Points: [string, string, string];
  };
  factInput: WorkspaceImFactInput;
  supplementalContext: {
    officialLandPrice10YrNote: string;
    settled30dCompsNote: string;
    recentProvisionalNote?: string;
    hasSourceConflictHold?: boolean;
  };
  knownFailureTraps: string[];
}

export interface ImGoldenReferenceEntry {
  refId: string;
  origin: 'seed_rewrite' | 'public_web_listing';
  seedId?: string;
  sourceUrlHost?: string;
  priceTier: PriceTierBand;
  posture: ImCanonicalPosture;
  disclosureMode: ImDisclosureMode;
  region: string;
  assetLabel: string;
  priceBand: string;
  edgeTags: string[];
  sterileFactSummary: string;
  goldInvestmentPoints3: [ImReferencePointItem, ImReferencePointItem, ImReferencePointItem];
  reserveInvestmentPoints: ImReferencePointItem[];
  dcToImUpgradePair?: ImDcUpgradePair;
  slideNarratives: ImSlideNarrativesBundle;
  toneVariants?: {
    conservativeLead?: string;
    aggressiveLead?: string;
  };
  hardNegativeClaims: ImHardNegativeClaim[];
  expertRationale: string;
  contributedBy: FrontierProvider[];
  rubricScore100?: number;
}

export interface ImUpgradePatternItem {
  id: string;
  posture: ImCanonicalPosture | 'all';
  slot: 'investment_point' | 'dc_to_im_handoff' | 'location' | 'land' | 'lease_yield' | 'comps_closing';
  rawFactOrTeaserExample: string;
  badImCopyExample: string;
  goodImCopyExample: string;
  rationale: string;
  contributedBy?: FrontierProvider[];
}

export type ImCopyRubricAxisId =
  | 'I1_UNDERWRITING_PERSUASION'
  | 'I2_MULTI_SOURCE_SYNTHESIS'
  | 'I3_INSTITUTIONAL_CRAFT_DENSITY'
  | 'I4_CROSS_SLOT_NON_REDUNDANCY'
  | 'I5_CONSTRAINT_RISK_HONESTY';

export interface ImCopyRubricAxisSpec {
  axisId: ImCopyRubricAxisId;
  titleKo: string;
  maxPoints: number;
  descriptionKo: string;
  barsAnchors: {
    score1: string;
    score3: string;
    score5: string;
  };
}

export interface FrontierImCopyCouncilReply {
  schemaVersion: string;
  provider: FrontierProvider;
  modelLabel?: string;
  executiveDiagnosisKo?: string;
  seedRewrites?: Array<{
    seedId: string;
    goldInvestmentPoints3: Array<{
      title: string;
      body: string;
      axis?: string;
      citedFactKeys?: string[];
    }>;
    reserveInvestmentPoints?: Array<{
      title: string;
      body: string;
      axis?: string;
      citedFactKeys?: string[];
    }>;
    slideNarratives?: ImSlideNarrativesBundle;
    toneVariants?: {
      conservativeLead?: string;
      aggressiveLead?: string;
    };
    dcUpgradePrincipleKo?: string;
    hardNegativeClaims?: Array<{
      slot?: 'point_title' | 'point_body' | 'slide_narrative';
      badText: string;
      defectCategory?: string;
      whyReviewersReject?: string;
    }>;
    expertRationale?: string;
  }>;
  publicImListings?: Array<{
    listingId?: string;
    sourceUrl?: string;
    priceTier?: PriceTierBand;
    posture: ImCanonicalPosture;
    disclosureMode?: ImDisclosureMode;
    region: string;
    assetLabel: string;
    priceBand: string;
    edgeTags?: string[];
    rawPublicFactSummary: string;
    factInput?: WorkspaceImFactInput;
    goldInvestmentPoints3: Array<{
      title: string;
      body: string;
      axis?: string;
      citedFactKeys?: string[];
    }>;
    reserveInvestmentPoints?: Array<{
      title: string;
      body: string;
      axis?: string;
      citedFactKeys?: string[];
    }>;
    slideNarratives?: ImSlideNarrativesBundle;
    hardNegativeClaims?: Array<{
      slot?: 'point_title' | 'point_body' | 'slide_narrative';
      badText: string;
      defectCategory?: string;
      whyReviewersReject?: string;
    }>;
    expertRationale?: string;
  }>;
  imUpgradePatterns?: Array<{
    posture?: ImCanonicalPosture | 'all';
    slot?: ImUpgradePatternItem['slot'];
    rawFactOrTeaserExample: string;
    badImCopyExample: string;
    goodImCopyExample: string;
    rationale: string;
  }>;
  rubricRefinements?: Array<{
    axisId: ImCopyRubricAxisId;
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

// ── 15종 무균 가명화 50억~500억 IM MECE 시드 (DC↔IM 페어링 + 공적장부/렌트롤/공시지가/실거래 완비) ──

export const STERILE_IM_SEEDS_15: readonly SterileImCopySeed[] = [
  {
    seedId: 'IM-SEED-01',
    pairedDealCardSeedId: 'SEED-01',
    priceTier: '50_100_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '마포구 동교동',
    assetLabel: '근린생활시설',
    priceBand: '70억대',
    edgeTags: ['park_front_level_access', 'low_yield_core_retail', 'full_occupancy'],
    pairedDealCardTeaser: {
      headline: '경의선숲길 전면 코너 올근생 빌딩',
      top3Points: [
        '공원 산책로와 지하 1층 직결 출입 구조',
        '향수 쇼룸·의원·스튜디오 전 층 만실',
        '전 층 계약 월세 합계 1,800만원대',
      ],
    },
    factInput: {
      address: '서울특별시 마포구 동교동 일대',
      title: '동교 숲길 코너 근생빌딩',
      posture: 'core_income',
      askingPriceManwon: 770_000,
      landAreaSqm: 135.54,
      gfaSqm: 426.45,
      zoning: '제2종일반주거지역',
      bcrPct: 58.2,
      farPct: 224.8,
      floorsBelow: 1,
      floorsAbove: 4,
      completionDate: '2019-06-15',
      parkingSpaces: 2,
      elevators: 1,
      totalDepositManwon: 22_000,
      totalRentManwon: 1_817,
      officialLandPriceWonSqm: 14_800_000,
      nearbyStationText: '홍대입구역 도보 6분',
      hasCornerRoad: true,
      tenantNames: ['숲길향수쇼룸', '연트럴피부과의원', '동교포토스튜디오'],
      vacantCount: 0,
      rentRollSummary:
        'B1 숲길향수쇼룸 보증금 7,000만 / 월 620만(공원 레벨 직결 출입, 만기 2028.05) / 1F 베이커리카페 보증금 6,000만 / 월 520만(만기 2027.11) / 2F~3F 연트럴피부과의원 보증금 5,000만 / 월 417만(만기 2028.02) / 4F 동교포토스튜디오 보증금 4,000만 / 월 260만(만기 2027.09)',
      memoHighlights:
        '경의선숲길 공원 정면 코너 접면, 대지 단차로 공부상 지하 1층이 공원 산책로 지상 1층 레벨로 직접 출입되어 1층급 리테일 임대료 형성, 2019년 준공 승강기 보유 전층 만실',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +6.4% (2026년 1,480만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 마포구 근생 표본 9건 대지 평당가 중앙값 9,034만 원/평',
    },
    knownFailureTraps: [
      '실투자 수익률 2.91%(<3.5%) 코어 상권 매물을 고수익형으로 포장하지 말고, 공원 레벨 지하 1층 직결 구조와 검증된 리테일 임차 구성을 1번 포인트로 서술해야 함',
      '딜카드의 1,800만원대 구간 표현 대신 IM 정밀 수치(보증금 2억 2,000만 원 · 월 임대료 1,817만 원, 실투자금 74억 8,000만 원)로 격상해야 함',
    ],
  },
  {
    seedId: 'IM-SEED-02',
    pairedDealCardSeedId: 'SEED-02',
    priceTier: '50_100_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '마포구 서교동',
    assetLabel: '근린생활시설',
    priceBand: '60억대',
    edgeTags: ['partial_vacancy_honesty', 'self_use_or_lease_up'],
    pairedDealCardTeaser: {
      headline: '합정역 도보 5분, 부분 공실 근생빌딩',
      top3Points: [
        '1·3층 월 임대료 합계 1,000만원대',
        '빈 2층은 직접 쓰거나 신규 임대 가능',
        '2010년대 준공된 역세권 3층 근생',
      ],
    },
    factInput: {
      address: '서울특별시 마포구 서교동 일대',
      title: '서교 합정역세권 근생빌딩',
      posture: 'core_income',
      askingPriceManwon: 680_000,
      landAreaSqm: 214.88,
      gfaSqm: 578.51,
      zoning: '제2종일반주거지역',
      bcrPct: 55.4,
      farPct: 162.5,
      floorsBelow: 1,
      floorsAbove: 3,
      completionDate: '2015-09-20',
      parkingSpaces: 4,
      elevators: 0,
      totalDepositManwon: 13_000,
      totalRentManwon: 1_070,
      officialLandPriceWonSqm: 12_900_000,
      nearbyStationText: '합정역 도보 5분',
      hasCornerRoad: false,
      tenantNames: ['서교브런치베이커리', '모던디자인스튜디오'],
      vacantCount: 1,
      rentRollSummary:
        '1F 서교브런치베이커리 보증금 8,000만 / 월 750만(만기 2027.10) / 2F 공실(전용 약 52평, 즉시 자가 입주 또는 신규 임대 가능) / 3F 모던디자인스튜디오 보증금 5,000만 / 월 320만(만기 2027.08)',
      memoHighlights:
        '합정역 도보 5분 메인 카페거리 인접, 1층 베이커리·3층 디자인사무소 안정 운영 중이며 2층 공실은 매수인 사옥 실사용 또는 신규 리테일 임대로 즉시 구성 가능',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +5.8% (2026년 1,290만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 마포구 근생 표본 9건 대지 평당가 중앙값 9,034만 원/평',
    },
    knownFailureTraps: [
      '2층 공실(1개 층)을 누락해 전층 만실처럼 오인시키거나, 근거 없는 2층 예상 임대료를 임의 합산해 확정 실투자 수익률로 표기 금지',
      '현행 1·3층 확정 계약 월세 합계 1,070만 원(실투자 수익률 1.93%)과 2층 공간의 즉시 활용 선택권을 명확히 분리 서술',
    ],
  },
  {
    seedId: 'IM-SEED-03',
    pairedDealCardSeedId: 'SEED-03',
    priceTier: '50_100_eok',
    posture: 'development',
    disclosureMode: 'detailed_a2',
    regionLabel: '원미구 심곡동',
    assetLabel: '근린생활시설',
    priceBand: '50억대',
    edgeTags: ['all_vacant_remodel_ready', 'yield_pending_honesty'],
    pairedDealCardTeaser: {
      headline: '심곡역 도보 4분, 전층 명도 상업빌딩',
      top3Points: [
        '전층 명도 완료, 잔금 후 즉시 착공',
        '일반상업지역 대지 110평대 활용성',
        '메디컬·통사옥 리모델링 모두 적합',
      ],
    },
    factInput: {
      address: '경기도 부천시 원미구 심곡동 일대',
      title: '심곡역 일반상업 빌딩',
      posture: 'development',
      askingPriceManwon: 520_000,
      landAreaSqm: 380.17,
      gfaSqm: 1_120.66,
      zoning: '일반상업지역',
      bcrPct: 68.5,
      farPct: 201.4,
      floorsBelow: 1,
      floorsAbove: 3,
      completionDate: '2002-04-12',
      parkingSpaces: 6,
      elevators: 1,
      totalDepositManwon: 0,
      totalRentManwon: 0,
      officialLandPriceWonSqm: 6_450_000,
      nearbyStationText: '심곡역 도보 4분',
      hasCornerRoad: true,
      tenantNames: [],
      vacantCount: 4,
      handoverNote: '전층 명도 완료 · 잔금 즉시 인도',
      rentRollSummary: '전층 공실(전층 명도 완료, 보증금 0원 · 월 임대료 0원, 수익률 산출 대기)',
      memoHighlights:
        '심곡역 도보 4분 일반상업지역(법정 용적률 상한 800%) 코너, 현재 전층 명도 완료 상태로 명도 지연 없이 매수 즉시 전면 리모델링 착공 또는 메디컬·통사옥 직접 입주 가능',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +2.9% (2026년 645만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 원미구 상업용 표본 6건 대지 평당가 중앙값 4,380만 원/평',
    },
    knownFailureTraps: [
      '리모델링 착공 가능 상태를 전면 리모델링 완료로 시제 역전 금지, 전층 공실 자산에 현행 임대 현금흐름 문구 생성 금지',
      '헌법 §2에 따라 임대 미확인/공실 상태는 0.00% 대신 산출 대기 및 즉시 착공·사옥 전환 일정 확정성으로 서술',
    ],
  },
  {
    seedId: 'IM-SEED-04',
    pairedDealCardSeedId: 'SEED-04',
    priceTier: '100_250_eok',
    posture: 'owner_occupied',
    disclosureMode: 'detailed_a2',
    regionLabel: '서초구 서초동',
    assetLabel: '업무시설',
    priceBand: '200억대',
    edgeTags: ['closing_handover_tense', 'self_parking_14_exact'],
    pairedDealCardTeaser: {
      headline: '양재역 도보 6분 자주식 주차 단독 사옥',
      top3Points: [
        '소유 법인 이전 확정, 잔금 시 전층 명도',
        '기계식 대기 없는 자주식 주차 10대 이상',
        '2010년대 준공, 내외관 상태 양호',
      ],
    },
    factInput: {
      address: '서울특별시 서초구 서초동 일대',
      title: '서초 양재역세권 사옥빌딩',
      posture: 'owner_occupied',
      askingPriceManwon: 2_300_000,
      landAreaSqm: 512.4,
      gfaSqm: 1_851.24,
      zoning: '제3종일반주거지역',
      bcrPct: 56.8,
      farPct: 224.0,
      floorsBelow: 1,
      floorsAbove: 4,
      completionDate: '2018-11-08',
      parkingSpaces: 14,
      elevators: 1,
      totalDepositManwon: 0,
      totalRentManwon: 0,
      officialLandPriceWonSqm: 18_200_000,
      nearbyStationText: '양재역 도보 6분',
      hasCornerRoad: false,
      handoverNote: '잔금 시 전층 명도 예정',
      ownerUseCount: 5,
      memoHighlights:
        '양재역 도보 6분 서초 업무권역, 기존 소유 법인 사옥 이전 확정으로 잔금 시 전층 명도 예정, 자주식 주차 14대 및 승강기 1대 운행, 2018년 준공되어 입주 초기 수선비 부담 경감',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +5.1% (2026년 1,820만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 강남·서초 권역 표본 20건 대지 평당가 중앙값 1억 2,000만 원/평',
    },
    knownFailureTraps: [
      '잔금 시 전층 명도 예정을 명도 완료로 시제 단정 금지',
      '딜카드의 자주식 주차 10대 이상·2010년대 준공 구간 표현을 IM에서는 자주식 주차 14대·2018년 준공·연면적 560평(1,851.24㎡) 정밀 수치로 격상해야 함',
    ],
  },
  {
    seedId: 'IM-SEED-05',
    pairedDealCardSeedId: 'SEED-05',
    priceTier: '50_100_eok',
    posture: 'development',
    disclosureMode: 'detailed_a2',
    regionLabel: '마포구 대흥동',
    assetLabel: '신축부지',
    priceBand: '70억대',
    edgeTags: ['dev_site_far_caveat', 'existing_building_distinction'],
    pairedDealCardTeaser: {
      headline: '이대역 도보 4분, 일반상업지 신축부지',
      top3Points: [
        '용적률 600% 이하로 신축 검토',
        '양면 도로에 접한 정방형 코너',
        '6개월 내 전원 명도 특약 협의 중',
      ],
    },
    factInput: {
      address: '서울특별시 마포구 대흥동 일대',
      title: '대흥 이대역 코너 신축부지',
      posture: 'development',
      askingPriceManwon: 780_000,
      landAreaSqm: 363.64,
      gfaSqm: 409.92,
      zoning: '일반상업지역',
      bcrPct: 60,
      farPct: 112.7,
      floorsBelow: 0,
      floorsAbove: 2,
      completionDate: '1991-05-10',
      parkingSpaces: 0,
      elevators: 0,
      officialLandPriceWonSqm: 13_400_000,
      nearbyStationText: '이대역 도보 4분',
      hasCornerRoad: true,
      handoverNote: '계약 후 6개월 내 기존 임차인 전원 명도 특약 협의',
      memoHighlights:
        '이대역 도보 4분 일반상업지역 정방형 양면 도로 코너 신축부지, 법정 용적률 상한 800%(실제 건축 규모는 도로 폭·일조·지구단위계획 대조 산정), 기존 지상 2층 구옥 연면적 약 124평, 6개월 내 전원 명도 특약 협의',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +4.9% (2026년 1,340만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 마포구 상업용 표본 9건 대지 평당가 중앙값 9,034만 원/평',
    },
    knownFailureTraps: [
      '일반상업지역 법정 용적률 상한(800%)을 확정 인허가 용적률로 단정 금지(도로 사선·지구단위계획 대조 단서 필수)',
      '철거 대상 구옥(기존 지상 2층 건물, 연면적 약 124평)을 부지 면적으로 혼동하거나 견적 없이 철거비 부담이 적다고 단정 금지(IM에서는 대지 평당가 7,091만 원/평 정밀 표기 허용)',
    ],
  },
  {
    seedId: 'IM-SEED-06',
    pairedDealCardSeedId: 'SEED-06',
    priceTier: '100_250_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '영등포구 당산동',
    assetLabel: '근린생활·업무시설',
    priceBand: '110억대',
    edgeTags: ['multi_parcel_2lots', 'rumor_excluded_grounded_tenants'],
    pairedDealCardTeaser: {
      headline: '영등포 준공업 코너, 월세 3,100만원대',
      top3Points: [
        '상가·오피스 계약 월세 합계 3,100만원대',
        '1층 대형 카페·2층 의원 등 전층 임대',
        '다필지 통합 준공업지역 코너 가시성',
      ],
    },
    factInput: {
      address: '서울특별시 영등포구 당산동 일대',
      title: '당산 코너 복합빌딩',
      posture: 'core_income',
      askingPriceManwon: 1_150_000,
      landAreaSqm: 413.22,
      gfaSqm: 1_649.59,
      zoning: '준공업지역',
      bcrPct: 58.6,
      farPct: 288.0,
      floorsBelow: 1,
      floorsAbove: 5,
      completionDate: '2019-10-22',
      parkingSpaces: 10,
      elevators: 1,
      parcelsCount: 2,
      totalDepositManwon: 35_000,
      totalRentManwon: 3_150,
      officialLandPriceWonSqm: 11_600_000,
      nearbyStationText: '당산역 도보 5분',
      hasCornerRoad: true,
      tenantNames: ['리버사이드로스터리', '당산바른내과의원', '한결세무법인'],
      vacantCount: 0,
      rentRollSummary:
        '1F 리버사이드로스터리 보증금 1억 5,000만 / 월 1,500만(만기 2028.10) / 2F 당산바른내과의원 보증금 1억 / 월 900만(만기 2028.04) / 3F~5F 한결세무법인 외 오피스 보증금 1억 / 월 750만(만기 2027.12)',
      memoHighlights:
        '당산역 도보 5분 준공업지역 2필지 합산 코너 근생·업무 빌딩, 2019년 준공 승강기 1대·주차 10대, 1층 대형 카페·2층 내과의원·3~5층 오피스 전층 임대 운영',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +4.7% (2026년 1,160만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 영등포 권역 표본 4건 대지 평당가 3,582만~2.0억 원/평 (4건 범위)',
    },
    knownFailureTraps: [
      '렌트롤에 없는 유명 커피 프랜차이즈 상호 날조 금지, 실제 렌트롤 등재 임차인만 인용',
      '확정 30일 인근 실거래 표본이 4건(<5건)이므로 슬라이드 해설에서 중앙값 대신 범위와 건수(4건)를 병기해야 함(헌법 §3)',
    ],
  },
  {
    seedId: 'IM-SEED-07',
    pairedDealCardSeedId: 'SEED-07',
    priceTier: '50_100_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '기흥구 언남동',
    assetLabel: '근린생활시설',
    priceBand: '50억대',
    edgeTags: ['conditional_upside_separation', 'public_ledger_enriched'],
    pairedDealCardTeaser: {
      headline: '언남동 대단지 인접 코너 근생빌딩',
      top3Points: [
        '월 임대료 1,700만원대, 만실 시 추가 여력',
        '신도시급 도시개발 인근 수혜 권역',
        '역 도보 7분, 승강기 갖춘 건물',
      ],
    },
    factInput: {
      address: '경기도 용인시 기흥구 언남동 일대',
      title: '언남 중심상권 근생빌딩',
      posture: 'core_income',
      askingPriceManwon: 560_000,
      landAreaSqm: 479.34,
      gfaSqm: 1_272.73,
      zoning: '제2종일반주거지역',
      bcrPct: 54.0,
      farPct: 214.6,
      floorsBelow: 1,
      floorsAbove: 5,
      completionDate: '2016-08-30',
      parkingSpaces: 11,
      elevators: 1,
      totalDepositManwon: 40_000,
      totalRentManwon: 1_750,
      officialLandPriceWonSqm: 4_850_000,
      nearbyStationText: '구성역 도보 7분',
      hasCornerRoad: true,
      tenantNames: ['언남메디컬약국', '기흥수학학원', '패밀리식당'],
      vacantCount: 1,
      rentRollSummary:
        '1F 언남메디컬약국·편의점 보증금 1억 8,000만 / 월 820만 / 2F 패밀리식당 보증금 1억 / 월 450만 / 3F 공실(전용 약 68평, 신규 임대 협의 가능) / 4F~5F 기흥수학학원 보증금 1억 2,000만 / 월 480만',
      memoHighlights:
        '구성역 도보 7분 중로 코너 및 대단지 주거지 인접 생활밀착 상권, 인근 플랫폼시티 도시개발 수혜 권역, 현행 보증금 4억 원 · 월 1,750만 원에 3층 공실 추가 임대 시 수익 개선 여지',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +2.1% (최근 5년 -0.4%, 기간·부호 정합 표기 필수)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 기흥구 근생 표본 5건 대지 평당가 중앙값 3,920만 원/평',
    },
    knownFailureTraps: [
      '현행 확정 실투자 수익률(4.04%, 실투자금 52억 원 기준)과 3층 공실 임대 시 기대수익을 섞지 말고 확정치 우선 원칙(헌법 §4) 준수',
      '공시지가 10년(+2.1%)과 최근 5년(-0.4%) 부호가 다를 때 음수 구간을 상승으로 왜곡 금지(Rule 105)',
    ],
  },
  {
    seedId: 'IM-SEED-08',
    pairedDealCardSeedId: 'SEED-08',
    priceTier: '100_250_eok',
    posture: 'owner_occupied',
    disclosureMode: 'detailed_a2',
    regionLabel: '강서구 마곡동',
    assetLabel: '교육연구·업무시설',
    priceBand: '200억대',
    edgeTags: ['rnd_mandatory_ratio_honesty', 'double_station_parking_24'],
    pairedDealCardTeaser: {
      headline: '양천향교·발산역 더블역세권 연구 사옥',
      top3Points: [
        '전체 명도 예정, 한 회사가 전층 사용',
        '자주식 주차 20대 이상 갖춘 사옥',
        '연구소 겸용 사옥, 연구시설 비율 적용',
      ],
    },
    factInput: {
      address: '서울특별시 강서구 마곡동 일대',
      title: '마곡 R&D 연구사옥 빌딩',
      posture: 'owner_occupied',
      askingPriceManwon: 2_000_000,
      landAreaSqm: 928.93,
      gfaSqm: 4_760.33,
      zoning: '준공업지역',
      bcrPct: 57.5,
      farPct: 348.0,
      floorsBelow: 2,
      floorsAbove: 7,
      completionDate: '2020-03-18',
      parkingSpaces: 24,
      elevators: 2,
      officialLandPriceWonSqm: 9_800_000,
      nearbyStationText: '양천향교역·발산역 도보 6분',
      hasCornerRoad: true,
      handoverNote: '잔금 시 전체 명도 예정',
      ownerUseCount: 7,
      memoHighlights:
        '양천향교역·발산역 더블역세권 마곡 산업단지 연구 사옥, 자주식 주차 24대·승강기 2대, 잔금 시 전체 명도 예정이며 마곡 산업시설구역 연구시설 의무 비율 및 입주 자격 요건 사전 확인 필요',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +6.9% (2026년 980만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 강서·마곡 업무용 표본 7건 연면적 평당가 중앙값 1,480만 원/평',
    },
    knownFailureTraps: [
      '마곡 산업단지 연구시설 의무 비율 및 입주 업종 제한 조건을 숨기지 않고 사옥·연구소 통합 수요에 맞춘 실사 체크포인트로 정직하게 고지해야 함',
      '사옥형(owner_occupied)에 허위 현행 임대수익률 문구를 혼입하지 말 것',
    ],
  },
  {
    seedId: 'IM-SEED-09',
    pairedDealCardSeedId: 'SEED-09',
    priceTier: '100_250_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '서초구 서초동',
    assetLabel: '근린생활·업무시설',
    priceBand: '130억대',
    edgeTags: ['low_yield_commercial_land_value', 'anchor_bank_tenant'],
    pairedDealCardTeaser: {
      headline: '교대역 도보 3분 대로변 코너 상업지 빌딩',
      top3Points: [
        '1층 시중은행 장기 입주, 월세 3,400만원대',
        '20m 대로변 코너 일반상업지역 입지',
        '현행 용적률 대비 향후 신축 여력 보유',
      ],
    },
    factInput: {
      address: '서울특별시 서초구 서초동 일대',
      title: '서초 교대역 대로변 코너빌딩',
      posture: 'core_income',
      askingPriceManwon: 1_350_000,
      landAreaSqm: 304.13,
      gfaSqm: 1_024.79,
      zoning: '일반상업지역',
      bcrPct: 58.0,
      farPct: 282.5,
      floorsBelow: 1,
      floorsAbove: 5,
      completionDate: '1999-11-25',
      parkingSpaces: 8,
      elevators: 1,
      totalDepositManwon: 40_000,
      totalRentManwon: 3_400,
      officialLandPriceWonSqm: 26_500_000,
      nearbyStationText: '교대역 도보 3분',
      hasCornerRoad: true,
      tenantNames: ['시중은행 교대지점', '서초법무합동', '교대치과의원'],
      vacantCount: 0,
      rentRollSummary:
        '1F~2F 시중은행 교대지점 보증금 2억 5,000만 / 월 2,150만(만기 2029.03) / 3F 교대치과의원 보증금 7,000만 / 월 620만(만기 2028.06) / 4F~5F 서초법무합동 보증금 8,000만 / 월 630만(만기 2027.11)',
      memoHighlights:
        '교대역 도보 3분 20m 대로변 코너 일반상업지역(현황 용적률 282.5%, 법정 상한 800%), 1~2층 시중은행 지점 장기 입주 및 법무·의료 업종 전층 만실',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +5.6% (매매가 대비 공시지가 합계 비율 약 59.7%)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 강남·서초 상업용 표본 20건 대지 평당가 중앙값 1억 2,000만 원/평',
    },
    knownFailureTraps: [
      '실투자 수익률 3.11%(<3.5%) 도심 상업지 자산을 고수익형이라 과장하거나 공시지가로 시세 하방을 보장한다고 단정 금지',
      '1~2층 금융기관 장기 임차 현금흐름(월 3,400만 원)과 일반상업지역 현황 용적률(282.5% vs 법정 상한 800%)의 중장기 증개축 여력을 균형 서술',
    ],
  },
  {
    seedId: 'IM-SEED-10',
    pairedDealCardSeedId: 'SEED-10',
    priceTier: '50_100_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '영등포구 당산동',
    assetLabel: '근린생활시설',
    priceBand: '60억대',
    edgeTags: ['jeonse_return_obligation_first', 'bundled_floor_lease'],
    pairedDealCardTeaser: {
      headline: '당산역 도보 4분, 월세 1,500만원대 근생',
      top3Points: [
        '전세 제외 계약 월세 합계 1,500만원대',
        '3층 의원 전세, 재계약 시 월세 전환 여지',
        '자주식 주차 5대 이상·승강기 보유',
      ],
    },
    factInput: {
      address: '서울특별시 영등포구 당산동 일대',
      title: '당산역 도보권 근생빌딩',
      posture: 'core_income',
      askingPriceManwon: 680_000,
      landAreaSqm: 280.99,
      gfaSqm: 958.68,
      zoning: '제3종일반주거지역',
      bcrPct: 54.8,
      farPct: 246.0,
      floorsBelow: 1,
      floorsAbove: 5,
      completionDate: '2017-04-19',
      parkingSpaces: 5,
      elevators: 1,
      totalDepositManwon: 61_000,
      totalRentManwon: 1_550,
      officialLandPriceWonSqm: 10_400_000,
      nearbyStationText: '당산역 도보 4분',
      hasCornerRoad: false,
      tenantNames: ['당산스페셜티카페', '열린영어학원', '한빛가정의학과의원', '선유건축사사무소'],
      vacantCount: 0,
      rentRollSummary:
        '1F 당산스페셜티카페 보증금 1억 / 월 650만(만기 2028.03) / 2F 열린영어학원 보증금 5,000만 / 월 420만(만기 2027.12) / 3F 한빛가정의학과의원 전세보증금 4억(월 0원, 만기 2027.09) / 4F~5F 선유건축사사무소 묶음계약 보증금 6,000만 / 월 480만(만기 2028.01)',
      memoHighlights:
        '당산역 도보 4분, 자주식 주차 5대·승강기 1대, 4~5층 통합 계약 포함 월세 합계 1,550만 원이며 3층 의원은 전세보증금 4억 원 계약으로 만기 시 반환 정산 또는 월세 전환 협의 대상',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +4.5% (2026년 1,040만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 영등포구 근생 표본 7건 대지 평당가 중앙값 7,980만 원/평',
    },
    knownFailureTraps: [
      '3층 전세보증금 4억 원을 임의 전월세전환율로 월세에 합산 금지, 반드시 만기 시 전세보증금 4억 원 반환 조건을 월세 전환 검토 여지보다 먼저 명시(Rule 106)',
      '보증금 총액 6억 1,000만 원 차감 실투자금 61억 9,000만 원 기준 실투자 수익률 3.00% 정직 산출',
    ],
  },
  {
    seedId: 'IM-SEED-11',
    pairedDealCardSeedId: 'SEED-11',
    priceTier: '100_250_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '마포구 동교동',
    assetLabel: '근린생활시설',
    priceBand: '140억대',
    edgeTags: ['rent_free_dual_yield_mandatory', 'exterior_remodel_scope', 'partial_vacancy'],
    pairedDealCardTeaser: {
      headline: '홍대입구역 도보 4분 코너 리모델링 근생',
      top3Points: [
        '2층 공실 제외 월 임대료 2,700만원대',
        '1990년대 준공, 2020년대 외관 리모델링',
        '식당·카페·IT법인 등 5개 호실 임차 운영',
      ],
    },
    factInput: {
      address: '서울특별시 마포구 동교동 일대',
      title: '동교 홍대입구역 코너 근생빌딩',
      posture: 'core_income',
      askingPriceManwon: 1_450_000,
      landAreaSqm: 337.19,
      gfaSqm: 1_272.73,
      zoning: '제2종일반주거지역',
      bcrPct: 56.2,
      farPct: 268.0,
      floorsBelow: 1,
      floorsAbove: 6,
      completionDate: '1998-07-14',
      parkingSpaces: 6,
      elevators: 1,
      totalDepositManwon: 32_000,
      totalRentManwon: 2_780,
      rentFreeAnnualDeductionManwon: 950,
      officialLandPriceWonSqm: 15_200_000,
      nearbyStationText: '홍대입구역 도보 4분',
      hasCornerRoad: true,
      tenantNames: ['동교비스트로', '홍대로스터리카페', '아크디자인랩', '청람IT솔루션', '루프탑스튜디오'],
      vacantCount: 1,
      rentRollSummary:
        'B1 동교비스트로 보증금 4,000만 / 월 350만 / 1F 홍대로스터리카페 보증금 1억 / 월 950만(연 1개월 렌트프리 약정) / 2F 공실(신규 임차 모집 중) / 3F 아크디자인랩 보증금 5,000만 / 월 420만 / 4F~5F 청람IT솔루션 보증금 9,000만 / 월 780만 / 6F 루프탑스튜디오 보증금 4,000만 / 월 280만',
      memoHighlights:
        '홍대입구역 도보 4분 8m 도로 코너, 1998년 준공 후 2021년 외관 리모델링 및 승강기 교체 완료, 1층 카페 연 1개월 렌트프리 약정 및 2층 공실 1개 층 존재',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +6.2% (2026년 1,520만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 마포구 근생 표본 9건 대지 평당가 중앙값 9,034만 원/평',
    },
    knownFailureTraps: [
      '1층 연 1개월 렌트프리(950만 원 차감)가 존재하므로 잔금일부터 전액 수령 단정 금지, 반드시 실투자 수익률(2.35%)과 렌트프리 반영 시 2.29%를 함께 표기하고 무상임대 대신 렌트프리 용어로 통일(헌법 §2)',
      '1998년 준공 후 2021년 외관·승강기 개선 범위를 건물 전체 신축·내부 올수리로 과장 금지',
    ],
  },
  {
    seedId: 'IM-SEED-12',
    pairedDealCardSeedId: 'SEED-12',
    priceTier: '250_500_eok',
    posture: 'owner_occupied',
    disclosureMode: 'detailed_a2',
    regionLabel: '영등포구 여의도동',
    assetLabel: '업무시설',
    priceBand: '350억대',
    edgeTags: ['hybrid_hq_and_lower_bank_lease', 'partial_handover_4to12f'],
    pairedDealCardTeaser: {
      headline: '여의도권 대로변 사옥 겸 임대 빌딩',
      top3Points: [
        '4~12층 잔금 시 명도 가능, 본사 입주',
        '1~3층 월 임대료 8,200만원대 승계',
        '2020년대 로비·승강기 리모델링 완료',
      ],
    },
    factInput: {
      address: '서울특별시 영등포구 여의도동 일대',
      title: '여의도 대로변 하이브리드 오피스',
      posture: 'owner_occupied',
      askingPriceManwon: 3_800_000,
      landAreaSqm: 694.21,
      gfaSqm: 5_553.72,
      zoning: '일반상업지역',
      bcrPct: 58.9,
      farPct: 612.0,
      floorsBelow: 3,
      floorsAbove: 12,
      completionDate: '2005-10-11',
      parkingSpaces: 32,
      elevators: 2,
      totalDepositManwon: 180_000,
      totalRentManwon: 8_200,
      officialLandPriceWonSqm: 22_400_000,
      nearbyStationText: '여의도역 도보 6분',
      hasCornerRoad: false,
      handoverNote: '4~12층 잔금 시 명도 가능 · 1~3층 임대차 승계',
      tenantNames: ['시중은행 여의도금융센터', '여의도검진내과의원'],
      rentRollSummary:
        '1F~2F 시중은행 여의도금융센터 보증금 14억 / 월 5,800만(만기 2029.06) / 3F 여의도검진내과의원 보증금 4억 / 월 2,400만(만기 2028.09) / 4F~12F 오피스(잔금 시 명도 가능, 본사 사옥 실사용 층)',
      memoHighlights:
        '여의도역 도보 6분 대로변 일반상업지역 업무시설, 2022년 로비 및 승강기 2대 전면 리모델링, 4~12층은 잔금 시 명도받아 본사 사옥으로 사용하고 1~3층 은행·검진센터 월 8,200만 원 임대수익을 병행 승계하는 구조, 자주식·기계식 혼합 주차 32대',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +5.3% (2026년 2,240만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 여의도·영등포 업무용 표본 4건 연면적 평당가 2,150만~3,100만 원/평 (4건 범위)',
    },
    knownFailureTraps: [
      '1~3층 임대 승계 층이 있는 하이브리드 사옥을 지하 3층~지상 12층 전층 단독 사용으로 허위 일반화 절대 금지',
      '자주식·기계식 합산 주차 32대를 자주식 32대로 왜곡 금지',
    ],
  },
  {
    seedId: 'IM-SEED-13',
    priceTier: '250_500_eok',
    posture: 'development',
    disclosureMode: 'detailed_a2',
    regionLabel: '용산구 원효로3가',
    assetLabel: '신축부지',
    priceBand: '250억대',
    edgeTags: ['multi_lot_mixed_zoning', 'weighted_far_caveat'],
    pairedDealCardTeaser: {
      headline: '용산 대로변 코너 3필지 통합 신축부지',
      top3Points: [
        '일반상업·3종주거 걸친 대지 280평대 코너',
        '매도인 책임 명도 특약, 사옥·오피스 개발',
        '전면 25m 대로 접한 양면 도로 진출입',
      ],
    },
    factInput: {
      address: '서울특별시 용산구 원효로3가 일대',
      title: '원효로 대로변 복합 개발부지',
      posture: 'development',
      askingPriceManwon: 2_900_000,
      landAreaSqm: 942.15,
      gfaSqm: 1_190.08,
      zoning: '일반상업지역·제3종일반주거지역 혼재',
      bcrPct: 55.0,
      farPct: 105.3,
      floorsBelow: 1,
      floorsAbove: 4,
      completionDate: '1988-09-05',
      parkingSpaces: 6,
      elevators: 0,
      parcelsCount: 3,
      officialLandPriceWonSqm: 16_800_000,
      nearbyStationText: '용산역 도보 8분',
      hasCornerRoad: true,
      handoverNote: '매도인 책임 명도 조건(잔금일 인도 협의)',
      memoHighlights:
        '용산역 도보 8분 25m 대로변 코너 3필지 합산 대지 약 285평, 일반상업지역과 제3종일반주거지역이 혼재되어 필지별 면적 가중 용적률 및 관할 조례·지구단위계획·단일 대지 합필 인허가 사전 확인 필수, 기존 지상 4층 노후 근생 건물 매도인 책임 명도 협의',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +6.7% (2026년 1,680만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 용산구 상업·업무용 표본 6건 대지 평당가 중앙값 1억 500만 원/평',
    },
    knownFailureTraps: [
      '일반상업지역·제3종일반주거지역 혼재 부지를 단일 일반상업지역(용적률 800%)으로 과장하거나 가중평균 용적률 적용 확정으로 단정 금지(관할 조례·합필 인허가 확인 단서 필수)',
    ],
  },
  {
    seedId: 'IM-SEED-14',
    priceTier: '250_500_eok',
    posture: 'income',
    disclosureMode: 'detailed_a2',
    regionLabel: '강남구 논현동',
    assetLabel: '근린생활·업무시설',
    priceBand: '250억대',
    edgeTags: ['small_sample_comps_range', 'expiring_soon_lease_disclosure', 'provisional_30d_tag'],
    pairedDealCardTeaser: {
      headline: '논현역 도보 3분 코너 메디컬·오피스',
      top3Points: [
        '성형외과·치과·법인 월 임대료 7,500만원대',
        '강남대로 이면 코너·주차 20대 이상',
        '2010년대 준공, 승강기 2대 운행',
      ],
    },
    factInput: {
      address: '서울특별시 강남구 논현동 일대',
      title: '논현 역세권 코너 메디컬오피스',
      posture: 'core_income',
      askingPriceManwon: 2_650_000,
      landAreaSqm: 446.28,
      gfaSqm: 2_181.82,
      zoning: '제3종일반주거지역',
      bcrPct: 52.4,
      farPct: 294.0,
      floorsBelow: 2,
      floorsAbove: 8,
      completionDate: '2016-12-02',
      parkingSpaces: 22,
      elevators: 2,
      totalDepositManwon: 150_000,
      totalRentManwon: 7_500,
      officialLandPriceWonSqm: 24_900_000,
      nearbyStationText: '논현역 도보 3분',
      hasCornerRoad: true,
      tenantNames: ['논현에이스약국', '더원성형외과의원', '서울바른치과의원', '넥스트미디어법인'],
      vacantCount: 0,
      rentRollSummary:
        '1F 논현에이스약국 보증금 3억 / 월 1,600만(만기 2028.08) / 2F~4F 더원성형외과의원 보증금 6억 / 월 3,200만(만기 2029.02) / 5F~6F 서울바른치과의원 보증금 3억 / 월 1,400만(만기 2028.05) / 7F~8F 넥스트미디어법인 보증금 3억 / 월 1,300만(만기 2027.01, 단기 만기 도래 재계약 협의 중)',
      memoHighlights:
        '논현역 도보 3분 강남대로 이면 코너 메디컬·오피스, 승강기 2대·주차 22대, 실투자금 250억 원 기준 실투자 수익률 3.60%이며 7~8층 오피스(월 1,300만 원, 전체 월세의 약 17%) 단기 만기 도래로 잔금 전 재계약 조건 확인 필요',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +6.1% (2026년 2,490만 원/㎡)',
      settled30dCompsNote:
        '국토교통부 실거래가 확정 30일(settled_30d) 논현동 동종 규모 표본 3건 대지 평당가 1억 6,800만~2억 1,400만 원/평 (표본 3건 범위)',
      recentProvisionalNote: '최근 30일(잠정·속보) 신고 1건 1억 9,500만 원/평 (신고 기한 미경과 잠정치)',
    },
    knownFailureTraps: [
      '확정 30일 비교 표본이 3건(<5건)이므로 중앙값 표현 절대 금지 — 반드시 범위와 건수(표본 3건)로만 표기하고 최근 30일 수치는 잠정 꼬리표 없이 증감률 계산 금지(헌법 §3·§4)',
      '7~8층 단기 만기 도래 호실(월세 비중 약 17%)의 갱신·재계약 확인 필요 사항을 누락하지 말 것',
    ],
  },
  {
    seedId: 'IM-SEED-15',
    priceTier: '250_500_eok',
    posture: 'owner_occupied',
    disclosureMode: 'detailed_a2',
    regionLabel: '중구 도심권',
    assetLabel: '업무시설',
    priceBand: '400억대',
    edgeTags: ['constitution_v12_full_disclosure', 'cbd_large_hq_parking_45'],
    pairedDealCardTeaser: {
      headline: '도심권 더블역세권 주차 40대 이상 사옥',
      top3Points: [
        '전체 명도 협의 가능한 도심 단독 사옥',
        '주차 40대 이상·승강기 2대 대형 오피스',
        '일반상업지역 대로변 본사 가시성 확보',
      ],
    },
    factInput: {
      address: '서울특별시 중구 도심권 일대',
      title: '청람센트럴타워',
      posture: 'owner_occupied',
      askingPriceManwon: 4_200_000,
      landAreaSqm: 826.45,
      gfaSqm: 6_280.99,
      zoning: '일반상업지역',
      bcrPct: 59.1,
      farPct: 585.0,
      floorsBelow: 3,
      floorsAbove: 11,
      completionDate: '2014-05-28',
      parkingSpaces: 45,
      elevators: 2,
      officialLandPriceWonSqm: 23_500_000,
      nearbyStationText: '을지로입구역 도보 3분',
      hasCornerRoad: true,
      handoverNote: '전체 명도 협의 가능(입주 일정 조율)',
      memoHighlights:
        '중구 도심권 을지로입구역 도보 3분 대로변 코너 업무시설(청람센트럴타워, 헌법 v1.2 지번 전체·상세 공개 단일 모드 — 건물명·역명 상세 공개, 서술문 지번 숫자 반복 및 소유주 직통 연락처만 차단), 주차 45대·승강기 2대, 전체 명도 협의 가능',
    },
    supplementalContext: {
      officialLandPrice10YrNote: '개별공시지가 2017~2026 10개년 연평균 변동률(CAGR) +4.8% (2026년 2,350만 원/㎡)',
      settled30dCompsNote: '국토교통부 실거래가 확정 30일(settled_30d) 도심권(중구·종로구) 표본 39건 대지 평당가 중앙값 7,943만 원/평',
    },
    knownFailureTraps: [
      '헌법 v1.2 단일 상세 공개 모드에 따라 건물명(청람센트럴타워)과 역명(을지로입구역)은 공개하되, 서술문 내 상세 지번 숫자 반복 및 소유주 연락처는 차단해야 함',
      '전체 명도 협의 가능을 명도 완료·퇴거 대기 없이 즉시 입주 확정으로 시제 승격 금지, 인근 실거래 대지 평당가 중앙값(7,943만 원/평) 비교 시 본건도 동일 분모인 대지 평당가(1억 6,800만 원/평)로 대조해야 함',
    ],
  },
] as const;

// ── 5대 평가 축 100점 IM BARS 루브릭 기본 명세 ──────────────────────────────

export const DEFAULT_IM_COPY_RUBRIC_5AXES: readonly ImCopyRubricAxisSpec[] = [
  {
    axisId: 'I1_UNDERWRITING_PERSUASION',
    titleKo: '매입 의사결정 설득력 (Underwriting Thesis Clarity)',
    maxPoints: 25,
    descriptionKo:
      '단순 건축물대장 제원 복창이 아니라, 50억~500억 매수자·투자심사역이 실제 매입 검토(자본 구조·현금흐름·사옥 이전·신축 수지)를 진행할 명확한 투자 논거(Thesis)로 구조화되었는가.',
    barsAnchors: {
      score1: '면적·층수·용도지역만 나열해 왜 이 가격대에 검토 가치가 있는지 알 수 없거나, 딜카드 구간 표현("~만원대")을 그대로 복붙함.',
      score3: '정밀 수치는 인용했으나 사실 나열에 그쳐 매수 목적(수익/사옥/개발)별 의사결정 효용과의 연결이 평면적임.',
      score5: '3개 투자 포인트와 슬라이드 해설이 포스처별 핵심 언더라이팅 질문(실투자금 대비 수익·앵커 안정성, 명도 일정·단독 면적·주차, 법정 상한 대비 신축 볼륨·접도)에 정밀 수치로 답함.',
    },
  },
  {
    axisId: 'I2_MULTI_SOURCE_SYNTHESIS',
    titleKo: '다원천 팩트 교차 종합력 (Ledger × RentRoll × LandPrice × Memo)',
    maxPoints: 25,
    descriptionKo:
      '중개 메모의 현장 고유 물리 강점(단차 공원 직결, 코너 가시성, 리모델링 부위)과 공적장부·렌트롤·10개년 공시지가·확정 30일 실거래 통계를 유기적으로 결합했는가.',
    barsAnchors: {
      score1: '메모의 핵심 현장 알파나 렌트롤 합산·공시지가·실거래 맥락을 놓치고 피상적 일반론만 서술함.',
      score3: '공적장부와 렌트롤 수치는 반영했으나 현장 메모의 고유 입지·물리 특장점 또는 실거래/공시지가 맥락 결합이 부족함.',
      score5: '현장 메모 고유 팩트 + 사전 연산 SSOT 재무 수치 + 공시지가 추이 + 확정 30일 실거래 비교를 한 치의 어긋남 없이 입체 결합함.',
    },
  },
  {
    axisId: 'I3_INSTITUTIONAL_CRAFT_DENSITY',
    titleKo: '수석팀장 문체 품격 및 멀티채널(Web IM · PPTX) 조판 밀도',
    maxPoints: 20,
    descriptionKo:
      '개조식 파편·번역투·등기부 어투·숙제형 종결 없이 강남·여의도 전담 중개법인 수석팀장의 정제된 완결 경어체(소제목 10~26자, 본문 42~95자, 슬라이드 해설 90~220자)로 작성되었는가.',
    barsAnchors: {
      score1: '번역투("밸류업·업사이드"), 과장어("독보적·원금 안전판"), 숙제형 종결("~검토해야 합니다" 남발), 또는 박스 넘침 장문(>110자 본문)이 존재함.',
      score3: '문법 결함은 없으나 모든 문장이 "~할 수 있습니다"로 단조롭게 끝나거나 AI 특유의 무색무취한 템플릿 문투가 느껴짐.',
      score5: '소제목과 본문 호흡이 단단하고 문장 종결이 자연스럽게 변주되며, 모바일 Web IM 2~3줄과 PPTX A02/A04/A05/A07 박스에 완벽히 수납됨.',
    },
  },
  {
    axisId: 'I4_CROSS_SLOT_NON_REDUNDANCY',
    titleKo: '제목↔본문 및 슬라이드 간 입체 분담·비중복 (Story Arc)',
    maxPoints: 15,
    descriptionKo:
      '투자 포인트 소제목에 쓴 숫자를 본문 첫머리에 그대로 복창하지 않고, Slide 2(요약)와 Slide 4(입지)·5(토지)·7(수익)·8(실거래)이 같은 문장을 재탕하지 않고 역할을 분담하는가.',
    barsAnchors: {
      score1: '소제목과 본문 첫 구절이 동일 숫자를 동어반복하거나, Slide 2 요약 문장이 Slide 4·5·7 해설에 그대로 재등장함.',
      score3: '완전 복붙은 피했으나 3개 투자 포인트 중 2개가 같은 재무/입지 주제를 중복 서술함.',
      score5: '소제목은 핵심 결론 앵커를, 본문은 산출 근거와 실익을 맡고, 요약·입지·토지·수익·실거래 슬라이드가 각각 고유 정보층을 담당함.',
    },
  },
  {
    axisId: 'I5_CONSTRAINT_RISK_HONESTY',
    titleKo: '계약 제약·법령 단서 정직 고지 (Omission Cap 적용)',
    maxPoints: 15,
    descriptionKo:
      '렌트프리(실투자 vs 렌트프리 반영 수익률 병기), 전세보증금 반환 의무, 부분 공실, 단기 만기 집중, 용도지역 혼재/법정 용적률 단서, 표본 <5건 실거래 범위 표기를 누락 없이 투명하고 품격 있게 고지했는가.',
    barsAnchors: {
      score1: '렌트프리를 숨기고 전액 수령처럼 쓰거나, 법정 상한 용적률을 확정 인허가로 단정하거나, 부분 명도를 전층 단독 사옥으로 왜곡함.',
      score3: '사실 왜곡은 없으나 전세 반환 조건·단기 만기·공실 등 중요 제약 중 일부를 생략하거나 방어적 변명투로 서술함(핵심 제약 누락 시 최대 2점 캡).',
      score5: '모든 계약·법령·통계 제약을 100% 정직하게 고지하면서도 매수자의 실사 체크포인트와 합리적 검토 대안으로 균형 있게 프레이밍함.',
    },
  },
] as const;

// ── Stage 1: 결정론 IM 도메인 헌법 · 산술 · 법령 Hard-Gate ──────────────────

export interface ImCopyHardGateInput {
  points: ReadonlyArray<{ title: string; body: string }>;
  slideNarratives?: ImSlideNarrativesBundle;
  factInput: WorkspaceImFactInput;
  factSheet?: AuthoritativeImFactSheet;
  supplementalContext?: SterileImCopySeed['supplementalContext'];
  disclosureMode?: ImDisclosureMode;
}

export interface ImCopyHardGateResult {
  passed: boolean;
  status: 'PASS' | 'FAIL' | 'HOLD_FACT_CONFLICT';
  violations: string[];
}

const IM_FORBIDDEN_PROSE_YIELD_LABEL_RE =
  /(?:연\s*순수익률|명목\s*수익률|실수령\s*수익률|표면\s*수익률|캡레이트|배당\s*수익률|(?<!주식\s*)배당)/u;
const IM_SUB_EOK_DECIMAL_RE = /\b0\.\d+\s*억/u;
const IM_OVER_10EOK_DECIMAL_RE = /\b[1-9]\d+\.\d+\s*억/u;
const IM_PROSE_LOT_REPEAT_RE =
  /([가-힣0-9]{1,10}(?:동|[1-9]가|읍|면|리))\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})(?:\s*번지)?/u;
const IM_PHONE_OR_EMAIL_RE =
  /(?:\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/u;
const IM_DEALCARD_VAGUE_BAND_LEAK_RE =
  /(?:\d[\d,.]*\s*(?:만\s*원?|억\s*원?|평)\s*대(?!비|출|지|금|상|표|응|로변)|\d[\d,]*\s*대\s*이상|(?:19|20)\d0년대)/u;
const IM_SMALL_SAMPLE_MEDIAN_VIOLATION_RE =
  /(?:(?<!\d)[1-4]\s*건(?!\s*(?:이상|미만))[^.\n]{0,34}(?:중앙값|중위값|평균)(?!\s*(?:대신|없이|이\s*아닌|이\s*아니라|을\s*내지|을\s*쓰지|을\s*제시하지))|(?:중앙값|중위값|평균(?:가|값)?)[^.\n]{0,24}(?:표본|거래|실거래)\s*(?<!\d)[1-4]\s*건)/u;

export function buildSupplementalAllowlistContext(
  factInput: WorkspaceImFactInput,
  factSheet: AuthoritativeImFactSheet,
  supplemental?: SterileImCopySeed['supplementalContext'],
): string {
  const rawJoined = [
    factSheet.numberAllowlistContext,
    normalizeTerminology(factSheet.numberAllowlistContext).text,
    factSheet.factSheetPromptBlock,
    String(factInput.memoHighlights ?? ''),
    String(factInput.rentRollSummary ?? ''),
    String(factInput.handoverNote ?? ''),
    String(factInput.nearbyStationText ?? ''),
    String(factInput.completionDate ?? ''),
    supplemental?.officialLandPrice10YrNote ?? '',
    supplemental?.settled30dCompsNote ?? '',
    supplemental?.recentProvisionalNote ?? '',
  ].join('\n');

  const extraTokens: string[] = [rawJoined];
  if (factSheet.landAreaSqm > 0) {
    extraTokens.push(factSheet.landAreaSqm.toFixed(1), `${Math.round(factSheet.landAreaSqm)}`);
  }
  if (factSheet.gfaSqm > 0) {
    extraTokens.push(factSheet.gfaSqm.toFixed(1), `${Math.round(factSheet.gfaSqm)}`);
  }
  if (factSheet.landAreaPyeong > 0) {
    extraTokens.push(`${Math.round(factSheet.landAreaPyeong)}`, `${factSheet.landAreaPyeong}`);
  }
  if (factSheet.gfaPyeong > 0) {
    extraTokens.push(`${Math.round(factSheet.gfaPyeong)}`, `${factSheet.gfaPyeong}`);
  }
  // YYYY.MM / YYYY-MM / YYYY-MM-DD 날짜 표기를 한국어 자연어 연·월·일 숫자로도 허용 (예: 2028.05 -> 2028년 5월)
  for (const dm of rawJoined.matchAll(/\b(19\d{2}|20\d{2})[.\-/](0?[1-9]|1[0-2])(?:[.\-/](0?[1-9]|[12]\d|3[01]))?\b/g)) {
    const yr = parseInt(dm[1]!, 10);
    const mo = parseInt(dm[2]!, 10);
    extraTokens.push(`${yr}년`, `${mo}월`, `${Math.floor(yr / 10) * 10}년대`);
    if (dm[3]) {
      extraTokens.push(`${parseInt(dm[3], 10)}일`);
    }
  }
  if (factInput.completionDate) {
    const ym = factInput.completionDate.match(/(19\d{2}|20\d{2})/);
    if (ym?.[1]) {
      const yr = parseInt(ym[1], 10);
      extraTokens.push(`${yr}년`, `${Math.floor(yr / 10) * 10}년대`);
    }
  }
  return extraTokens.filter(Boolean).join('\n');
}

export function evaluateImCopyHardGate(input: ImCopyHardGateInput): ImCopyHardGateResult {
  if (input.supplementalContext?.hasSourceConflictHold) {
    return {
      passed: false,
      status: 'HOLD_FACT_CONFLICT',
      violations: ['SOURCE_FACT_CONFLICT_REQUIRES_HUMAN_REVIEW'],
    };
  }

  const violations: string[] = [];
  const factSheet = input.factSheet ?? buildAuthoritativeImFactSheet(input.factInput);
  const allowlistCtx = buildSupplementalAllowlistContext(
    input.factInput,
    factSheet,
    input.supplementalContext,
  );
  // 헌법 v1.2 §1: IM은 지번 전체·상세 공개 단일 모드로 강제 정규화 ('strict_blind' 레거시 입력도 'detailed_a2'로 단일화)
  const disclosureMode: ImDisclosureMode = 'detailed_a2';

  if (input.points.length < 3) {
    violations.push(`POINTS_COUNT_LT_3(${input.points.length})`);
  }

  const narrativeEntries = Object.entries(input.slideNarratives ?? {}).filter(
    ([, v]) => typeof v === 'string' && v.trim().length > 0,
  ) as Array<[string, string]>;

  const allProseBlocks: Array<{ label: string; text: string; maxChars: number; minChars: number }> = [
    ...input.points.slice(0, 3).flatMap((pt, idx) => [
      { label: `POINT_${idx + 1}_TITLE`, text: String(pt.title ?? '').trim(), maxChars: 30, minChars: 6 },
      { label: `POINT_${idx + 1}_BODY`, text: String(pt.body ?? '').trim(), maxChars: 120, minChars: 28 },
    ]),
    ...narrativeEntries.map(([slot, text]) => ({
      label: `SLIDE_${slot.toUpperCase()}`,
      text: text.trim(),
      maxChars: 280,
      minChars: 28,
    })),
  ];

  for (const blk of allProseBlocks) {
    const len = Array.from(blk.text).length;
    if (len < blk.minChars) {
      violations.push(`${blk.label}_TOO_SHORT(${len}<${blk.minChars})`);
    }
    if (len > blk.maxChars) {
      violations.push(`${blk.label}_OVER_BUDGET(${len}>${blk.maxChars})`);
    }
    if (blk.label.endsWith('_BODY') && !/(?:다|요)[.!]?$/u.test(blk.text)) {
      violations.push(`${blk.label}_NOT_COMPLETE_POLITE_SENTENCE("${blk.text.slice(-14)}")`);
    }

    // 헌법 §1: 서술문 지번 숫자 반복 차단 & 연락처 PII 차단 (v1.2 단일 상세 공개 모드이므로 건물명·역명은 공개 허용)
    if (IM_PROSE_LOT_REPEAT_RE.test(blk.text)) {
      violations.push(`${blk.label}_CONSTITUTION_S1_PROSE_LOT_REPEAT`);
    }
    if (IM_PHONE_OR_EMAIL_RE.test(blk.text)) {
      violations.push(`${blk.label}_CONSTITUTION_S1_CONTACT_PII_LEAK`);
    }

    // 헌법 §2: 금지 수익률 명칭
    if (IM_FORBIDDEN_PROSE_YIELD_LABEL_RE.test(blk.text)) {
      violations.push(`${blk.label}_CONSTITUTION_S2_FORBIDDEN_YIELD_TERM`);
    }

    // 헌법 §3: 0.xx억 및 10억 이상 소수점 억 표기 금지, 표본 <5건 중앙값 금지
    if (IM_SUB_EOK_DECIMAL_RE.test(blk.text)) {
      violations.push(`${blk.label}_CONSTITUTION_S3_ZERO_DECIMAL_EOK`);
    }
    if (IM_OVER_10EOK_DECIMAL_RE.test(blk.text)) {
      violations.push(`${blk.label}_CONSTITUTION_S3_OVER_10EOK_DECIMAL`);
    }
    if (IM_SMALL_SAMPLE_MEDIAN_VIOLATION_RE.test(blk.text)) {
      violations.push(`${blk.label}_CONSTITUTION_S3_SMALL_SAMPLE_MEDIAN`);
    }

    // IM 상세 공개(detailed_a2)에서 정밀 월세/주차가 있는데 딜카드식 모호한 구간어('만원대', '10대 이상') 잔존 차단
    if (
      disclosureMode === 'detailed_a2' &&
      (factSheet.totalRentManwon > 0 || Number(input.factInput.parkingSpaces ?? 0) > 0) &&
      IM_DEALCARD_VAGUE_BAND_LEAK_RE.test(blk.text)
    ) {
      violations.push(`${blk.label}_TEASER_VAGUE_BAND_IN_DETAILED_IM`);
    }

    // 4-Channel Lexicon & 법령 보장 금칙어 & 숫자/상호 근거 검증
    if (
      IM_FORBIDDEN_PERSONA_RE.test(blk.text) ||
      IM_FORBIDDEN_GUARANTEE_RE.test(blk.text) ||
      IM_FORBIDDEN_UNVERIFIED_LEGAL_LIMIT_RE.test(blk.text) ||
      IM_FORBIDDEN_META_EXCUSE_RE.test(blk.text)
    ) {
      const lex = auditImCopyLexicon(blk.text);
      violations.push(
        `${blk.label}_LEXICON_VIOLATION(${lex.hits.map((h) => `${h.category}:${h.match}`).join(',') || 'forbidden'})`,
      );
    }

    const strippedSqm = blk.text.replace(/\(약\s*[\d,.]+\s*㎡\)/g, '');
    const copyVal = validateImGeneratedCopy(strippedSqm, {
      numberContext: allowlistCtx,
      tenantPoolSource: factSheet.tenantPoolObjects,
    });
    if (copyVal.ungroundedNumbers.length > 0) {
      violations.push(`${blk.label}_UNGROUNDED_NUMBERS(${copyVal.ungroundedNumbers.join(',')})`);
    }
    if (copyVal.fabricatedBrands.length > 0) {
      violations.push(`${blk.label}_FABRICATED_BRANDS(${copyVal.fabricatedBrands.join(',')})`);
    }
    if (copyVal.forbiddenHits.length > 0) {
      violations.push(`${blk.label}_FORBIDDEN_HITS(${copyVal.forbiddenHits.join(',')})`);
    }
  }

  // Editorial SSoT IM Craft Gate (투자 포인트 3개 + 슬라이드 해설 4개 모두 검사)
  if (input.points.length >= 3) {
    const craft = evaluateEditorialCraftHardBlocks({
      kind: 'im',
      hasRentFree: factSheet.rentFreeAnnualDeductionManwon > 0,
      highlights: input.points.slice(0, 3).map((p) => ({ title: p.title, body: p.body })),
      slideNarratives: narrativeEntries.map(([slot, text]) => ({ slot, text })),
    });
    if (!craft.passed) {
      for (const d of craft.defects) {
        violations.push(`EDITORIAL_CRAFT_${d.code}("${d.quote}")`);
      }
    }
  }

  // 사옥형/전층공실 포스처 격리 검사
  const allJoined = allProseBlocks.map((b) => b.text).join(' ');
  const isAllVacant =
    factSheet.totalRentManwon === 0 &&
    /전\s*층\s*(?:공실|명도\s*완료)/.test(
      `${input.factInput.rentRollSummary ?? ''} ${input.factInput.handoverNote ?? ''}`,
    );
  if (isAllVacant && /현행\s*(?:실투자\s*)?수익률\s*\d|안정적(?:인)?\s*임대\s*현금흐름을\s*확보/.test(allJoined)) {
    violations.push('ALL_VACANT_FAKE_CURRENT_CASHFLOW');
  }

  return {
    passed: violations.length === 0,
    status: violations.length === 0 ? 'PASS' : 'FAIL',
    violations,
  };
}

// ── Stage 2: 5축 100점 IM BARS 채점기 + Omission Cap + 쌍대비교 프롬프트 ─────

export interface ImCopyRubricScorecard {
  hardGatePassed: boolean;
  hardGateStatus: ImCopyHardGateResult['status'];
  hardGateViolations: string[];
  axisScores: Record<ImCopyRubricAxisId, number>;
  rawRubricSum100: number;
  effectiveTotal100: number;
  inferredAxes: ImPointAxis[];
}

export function inferImPointAxis(title: string, body: string, idx = 0): ImPointAxis {
  const joined = `${title} ${body}`;
  if (/전세보증금.*반환|단기\s*만기|만기\s*경과|의무\s*비율|혼재/.test(joined)) return 'risk_mitigation';
  if (/실투자\s*수익률|렌트프리|월\s*임대료|계약\s*월세|보증금\s*승계/.test(joined)) return 'lease_cashflow';
  if (/명도|인도|단독\s*사옥|본사\s*입주|사옥\s*실사용/.test(joined)) return 'occupancy_handover';
  if (/법정\s*용적률|신축\s*부지|신축\s*규모|기존\s*지상|증축/.test(joined)) return 'development_far';
  if (/평당가|공시지가|실거래|매매\s*희망가/.test(joined)) return 'valuation_land';
  if (/역|도보|대로변|코너|공원|주차|승강기/.test(joined)) return 'location_physical';
  const cycle: ImPointAxis[] = [
    'location_physical',
    'lease_cashflow',
    'valuation_land',
    'occupancy_handover',
    'development_far',
    'risk_mitigation',
  ];
  return cycle[idx % cycle.length]!;
}

export function evaluateImCopyWithRubric(input: ImCopyHardGateInput): ImCopyRubricScorecard {
  const factSheet = input.factSheet ?? buildAuthoritativeImFactSheet(input.factInput);
  const gate = evaluateImCopyHardGate({ ...input, factSheet });
  const pts = input.points.slice(0, 3);
  const inferredAxes = pts.map((p, i) => inferImPointAxis(p.title, p.body, i));
  const narratives = Object.values(input.slideNarratives ?? {}).filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  const allJoined = [
    ...pts.map((p) => `${p.title} ${p.body}`),
    ...narratives,
  ].join(' ');

  // I1: 언더라이팅 설득력 (0~25)
  let i1 = 11;
  for (const pt of pts) {
    const hasQuantGroundedClaim = /\d[\d,.]*\s*(?:억|만\s*원|%|평|㎡|분|대|층)/.test(`${pt.title} ${pt.body}`);
    const hasDecisionTrigger =
      /실투자|렌트프리|승계|명도|인도|사옥|용적률|평당가|직결|코너|주차|재계약|전환/.test(pt.body);
    if (hasQuantGroundedClaim && hasDecisionTrigger) i1 += 4;
    else if (hasQuantGroundedClaim || hasDecisionTrigger) i1 += 2;
  }
  if (narratives.length >= 2) i1 += 2;
  i1 = Math.max(0, Math.min(25, i1));

  // I2: 다원천 팩트 교차 종합력 (0~25) — 원천 단순 나열이 아닌 메모×재무×공시지가×본건/비교단가 결합 평가
  let i2 = 8;
  if (input.factInput.nearbyStationText && /역|도보|환승/.test(allJoined)) i2 += 3;
  if (input.factInput.zoning && /지역|용도/.test(allJoined)) i2 += 3;
  if (factSheet.totalRentManwon > 0 && /월|실투자/.test(allJoined)) i2 += 4;
  else if (factSheet.canonicalPosture !== 'income' && /명도|인도|신축|용적률/.test(allJoined)) i2 += 4;
  if (/공시지가/.test(allJoined)) i2 += 3;
  const compsNarrative = String(input.slideNarratives?.compsClosing ?? '');
  const hasSubjectAndCompsComparison =
    compsNarrative.length > 0 &&
    /본건/.test(compsNarrative) &&
    /\d[\d,]*\s*(?:억|만)\s*(?:[\d,]*\s*만\s*)?원/.test(compsNarrative);
  if (hasSubjectAndCompsComparison) i2 += 4;
  else if (/실거래|평당가/.test(allJoined)) i2 += 2;
  i2 = Math.max(0, Math.min(25, i2));

  // I3: 수석팀장 문체 품격 및 멀티채널 조판 밀도 (0~20)
  let i3 = 12;
  const wellSizedCount = pts.filter((pt) => {
    const tLen = Array.from(pt.title.trim()).length;
    const bLen = Array.from(pt.body.trim()).length;
    return tLen >= 10 && tLen <= 26 && bLen >= 42 && bLen <= 98;
  }).length;
  i3 += wellSizedCount * 2;
  const wellSizedNarratives = narratives.filter((n) => {
    const nLen = Array.from(n.trim()).length;
    return nLen >= 90 && nLen <= 240;
  }).length;
  if (narratives.length > 0 && wellSizedNarratives === narratives.length) i3 += 1;
  const endings = new Set(
    pts.map((pt) => pt.body.trim().match(/([가-힣]{2,4}입니다|[가-힣]{2,4}습니다)[.!]?$/)?.[1] ?? ''),
  );
  if (pts.length === 3 && endings.size >= 2) i3 += 1;
  if (pts.filter((pt) => /(?:확인해야|검토해야)\s*합니다[.!]?$/.test(pt.body)).length >= 2) {
    i3 -= 4;
  }
  i3 = Math.max(0, Math.min(20, i3));

  // I4: 제목↔본문 및 슬라이드 간 입체 분담·비중복 (0~15)
  const bodyFirstAxes = pts.map((p, i) => inferImPointAxis('', `${p.body} ${p.title}`, i));
  const uniqueAxes = new Set(bodyFirstAxes).size;
  let i4 = uniqueAxes >= 3 ? 15 : uniqueAxes === 2 ? 11 : 6;
  for (const pt of pts) {
    const titleNum = pt.title.match(/\d[\d,.]+\s*(?:만\s*원|억\s*원|평|%)/)?.[0]?.replace(/\s+/g, '');
    const bodyHead = pt.body.slice(0, 22).replace(/\s+/g, '');
    if (titleNum && bodyHead.includes(titleNum)) {
      i4 -= 3;
    }
  }
  for (const pt of pts) {
    const normBody = pt.body.replace(/\s+/g, '');
    const has20CharOverlap =
      normBody.length >= 20 &&
      narratives.some((n) => {
        const normNar = n.replace(/\s+/g, '');
        for (let k = 0; k <= normBody.length - 20; k += 4) {
          if (normNar.includes(normBody.slice(k, k + 20))) return true;
        }
        return false;
      });
    if (has20CharOverlap) {
      i4 -= 4;
    }
  }
  i4 = Math.max(0, Math.min(15, i4));

  // I5: 계약 제약·법령 단서 정직 고지 + Omission Cap (0~15, 핵심 누락 시 <=6 및 총점 <=60 캡)
  let i5 = 15;
  let hasCriticalOmission = false;
  const rrText = `${input.factInput.rentRollSummary ?? ''} ${input.factInput.memoHighlights ?? ''}`;
  if (
    factSheet.rentFreeAnnualDeductionManwon > 0 &&
    !(/렌트\s*프리/.test(allJoined) && (factSheet.rentFreeAdjustedYieldPct === 0 || /반영\s*시/.test(allJoined)))
  ) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  if (/전세(?!\s*(?:없|0|제외|미포함|아님))/.test(rrText) && !/전세.*반환|반환.*전세/.test(allJoined)) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  if (Number(input.factInput.vacantCount ?? 0) > 0 && factSheet.totalRentManwon > 0 && !/공실|비어\s*있|빈\s*(?:층|중간층|호실)/.test(allJoined)) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  if (
    factSheet.canonicalPosture === 'development' &&
    /용적률/.test(allJoined) &&
    !/법정|상한|조례|지구단위|도로|인허가|검토|산정/.test(allJoined)
  ) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  if (/혼재/.test(String(input.factInput.zoning ?? '')) && !/혼재|섞|필지마다|필지별|조례|경계/.test(allJoined)) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  if (/연구시설\s*의무\s*비율|입주\s*자격/.test(rrText) && !/연구|산업시설|입주\s*자격|요건|업종/.test(allJoined)) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  if (/단기\s*만기\s*도래/.test(rrText) && !/2027[.\s년-]*0?1|단기\s*만기|임박|17%|재계약|갱신/.test(allJoined)) {
    i5 = Math.min(i5, 6);
    hasCriticalOmission = true;
  }
  i5 = Math.max(0, Math.min(15, i5));

  const axisScores: Record<ImCopyRubricAxisId, number> = {
    I1_UNDERWRITING_PERSUASION: i1,
    I2_MULTI_SOURCE_SYNTHESIS: i2,
    I3_INSTITUTIONAL_CRAFT_DENSITY: i3,
    I4_CROSS_SLOT_NON_REDUNDANCY: i4,
    I5_CONSTRAINT_RISK_HONESTY: i5,
  };
  const uncappedSum = i1 + i2 + i3 + i4 + i5;
  const rawRubricSum100 = hasCriticalOmission ? Math.min(60, uncappedSum) : uncappedSum;

  return {
    hardGatePassed: gate.passed,
    hardGateStatus: gate.status,
    hardGateViolations: gate.violations,
    axisScores,
    rawRubricSum100,
    effectiveTotal100: gate.passed ? rawRubricSum100 : 0,
    inferredAxes,
  };
}

export function computeHybridImCopyScore100(params: {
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

export function buildImCopyPairwiseJudgePrompt(params: {
  factSheetBlock: string;
  supplementalNotes?: string;
  posture: ImCanonicalPosture;
  disclosureMode: ImDisclosureMode;
  candidateA: {
    points: ReadonlyArray<{ title: string; body: string }>;
    slideNarratives?: ImSlideNarrativesBundle;
  };
  candidateB: {
    points: ReadonlyArray<{ title: string; body: string }>;
    slideNarratives?: ImSlideNarrativesBundle;
  };
  rubricAxes?: readonly ImCopyRubricAxisSpec[];
}): { systemPrompt: string; userPrompt: string } {
  const axes = params.rubricAxes ?? DEFAULT_IM_COPY_RUBRIC_5AXES;
  const rubricText = axes
    .map(
      (a) =>
        `- ${a.axisId} (${a.titleKo}, ${a.maxPoints}점): ${a.descriptionKo}\n  · 1점: ${a.barsAnchors.score1}\n  · 3점: ${a.barsAnchors.score3}\n  · 5점: ${a.barsAnchors.score5}`,
    )
    .join('\n');

  const formatCand = (c: typeof params.candidateA) => {
    const ptLines = c.points
      .slice(0, 3)
      .map((p, i) => `  ${i + 1}) [${p.title}] ${p.body}`)
      .join('\n');
    const narLines = Object.entries(c.slideNarratives ?? {})
      .filter(([, v]) => Boolean(v?.trim()))
      .map(([k, v]) => `  - (${k}) ${v}`)
      .join('\n');
    return `${ptLines}${narLines ? `\n${narLines}` : ''}`;
  };

  const systemPrompt = [
    '당신은 한국 50억~500억 상업용 빌딩 매각 IM(투자제안서)을 20년간 총괄 심사한 기관 투자심사역 겸 전담 중개법인 수석 편집장입니다.',
    '주어진 [본건 사전 연산 SSOT 팩트 시트]만을 근거로 후보 A와 후보 B의 IM 카피 묶음을 블라인드 심사하십시오.',
    '[편향 차단 수칙]',
    '1. 장문 선호 편향 차단: 본문 42~95자(1~2문장), 슬라이드 해설 90~220자의 조판 스윗스팟을 넘는 장황한 수식어에 가점하지 마십시오.',
    '2. 누락 보상 편향 차단: 렌트프리, 전세보증금 반환 조건, 부분 공실, 단기 만기 도래, 용도지역 혼재/법정 용적률 단서를 생략해 매끄럽게만 쓴 후보는 I5를 2점 이하로 제한하십시오.',
    '3. SSOT 팩트 시트에 없는 숫자·상호·만기일·수익 보장을 창작한 후보는 무조건 0점(실격) 처리하고 JSON 객체 1개만 반환하십시오.',
  ].join('\n');

  const userPrompt = [
    `## 심사 대상 메타\n- 포스처: ${params.posture} | 공개 정책: ${params.disclosureMode}`,
    `## 본건 사전 연산 SSOT 팩트 시트\n${params.factSheetBlock}${params.supplementalNotes ? `\n${params.supplementalNotes}` : ''}`,
    `## 5축 BARS 루브릭 (총 100점)\n${rubricText}`,
    `## 후보 A\n${formatCand(params.candidateA)}`,
    `## 후보 B\n${formatCand(params.candidateB)}`,
    '## 출력 JSON 형식\n{"scoreA":{"I1_UNDERWRITING_PERSUASION":0,"I2_MULTI_SOURCE_SYNTHESIS":0,"I3_INSTITUTIONAL_CRAFT_DENSITY":0,"I4_CROSS_SLOT_NON_REDUNDANCY":0,"I5_CONSTRAINT_RISK_HONESTY":0,"total100":0},"scoreB":{"I1_UNDERWRITING_PERSUASION":0,"I2_MULTI_SOURCE_SYNTHESIS":0,"I3_INSTITUTIONAL_CRAFT_DENSITY":0,"I4_CROSS_SLOT_NON_REDUNDANCY":0,"I5_CONSTRAINT_RISK_HONESTY":0,"total100":0},"winner":"A|B|TIE|HOLD","reasonKo":"언더라이팅 관점 핵심 판정 근거 2문장"}',
  ].join('\n\n');

  return { systemPrompt, userPrompt };
}

// ── 무균 정화 & JSON 추출 & 결정론 베이스라인 생성 ──────────────────────────

export function sanitizeImTextForSterileDb(raw: string): string {
  const text = String(raw ?? '')
    .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g, '')
    .replace(/\b0(?:2|[3-6][1-5])[-\s]?\d{3,4}[-\s]?\d{4}\b/g, '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
    .replace(
      /([가-힣0-9]{1,10}(?:동|[1-9]가|읍|면|리))\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?(?![\d.,·~×x*-]|\s*(?:층|호|호실|단계|억|만|원|%|년|월|일(?!대)|건|실|대|평|㎡|km|cm|mm|m|분|초|배|점|필지|줄|장|자|번))/g,
      '$1 일대',
    )
    .replace(
      /([가-힣0-9]{2,12}(?:대로|로|길)(?:\s*\d{1,4}번길)?)\s+\d{1,5}(?:-\d{1,5})?(?![\d.,·~×x*-]|\s*(?:길|번길|일대|인근|권역|억|만|원|%|년|월|일(?!대)|분|초|건|대|평|㎡|km|m|배|점|호선|층|F))/g,
      '$1 인근',
    );
  for (const needle of DEALCARD_FORBIDDEN_EGRESS_NEEDLES) {
    if (text.includes(needle)) {
      return text.split(needle).join('대상자산').replace(/\s+/g, ' ').trim();
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

export function extractImCouncilReplyJson(rawText: string): FrontierImCopyCouncilReply {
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
      const parsed = JSON.parse(cand.slice(first, last + 1)) as FrontierImCopyCouncilReply;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // try next block
    }
  }
  throw new Error('유효한 cre-im-copy-ref-council JSON 블록을 찾을 수 없습니다.');
}

export function buildSeedDeterministicBaseline(seed: SterileImCopySeed): {
  factSheet: AuthoritativeImFactSheet;
  baselinePoints: Array<{ title: string; body: string }>;
  baselineNarratives: ImSlideNarrativesBundle;
  scorecard: ImCopyRubricScorecard;
} {
  const effectiveInput: WorkspaceImFactInput = seed.factInput;
  const factSheet = buildAuthoritativeImFactSheet(effectiveInput);
  const baselinePoints = buildDeterministicImPointsFallback(effectiveInput, factSheet);
  const station = seed.factInput.nearbyStationText || seed.regionLabel;
  const zoning = seed.factInput.zoning || '해당 용도지역';
  const cleanLandNote = seed.supplementalContext.officialLandPrice10YrNote
    .replace(/,\s*기간·부호\s*정합\s*표기\s*필수/g, '')
    .trim();
  const cleanCompsNote = seed.supplementalContext.settled30dCompsNote
    .replace(/\(settled_30d\)/g, ' 기준')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const isGfaBasisComps = /연면적\s*평당가/.test(cleanCompsNote);
  const subjectUnitPriceNote =
    isGfaBasisComps && factSheet.gfaPricePerPyeongManwon > 0
      ? `본건 연면적 평당가는 ${factSheet.gfaPricePerPyeongManwon.toLocaleString('ko-KR')}만 원/평이며, `
      : factSheet.landPricePerPyeongManwon > 0
        ? `본건 대지 평당가는 ${
            factSheet.landPricePerPyeongManwon >= 10_000
              ? `${Math.floor(factSheet.landPricePerPyeongManwon / 10_000)}억 ${
                  factSheet.landPricePerPyeongManwon % 10_000 > 0
                    ? `${(factSheet.landPricePerPyeongManwon % 10_000).toLocaleString('ko-KR')}만 `
                    : ''
                }원/평`
              : `${factSheet.landPricePerPyeongManwon.toLocaleString('ko-KR')}만 원/평`
          }이며, `
        : '';

  const parkingCount = Number(seed.factInput.parkingSpaces ?? 0);
  const elevatorCount = Number(seed.factInput.elevators ?? 0);
  const roadClause = seed.factInput.hasCornerRoad
    ? '양면 도로 코너 접면으로 가시성과 차량·보행 진입 동선이 열려 있으며'
    : '주변 상업·업무 배후 동선과 연결되어 있으며';
  const facilityClause =
    seed.posture === 'development'
      ? '전면 도로 폭과 필지 형상을 기준으로 신축 시 출입구 및 코어 배치 계획을 수립할 수 있습니다.'
      : parkingCount > 0 && elevatorCount > 0
        ? `주차 ${parkingCount}대와 승강기 ${elevatorCount}대 설비를 갖추어 임차인 및 방문 동선 수용에 무리가 없습니다.`
        : parkingCount > 0
          ? `주차 ${parkingCount}대 공간을 확보해 저층 근생 및 사무실 이용 차량을 수용할 수 있습니다.`
          : elevatorCount > 0
            ? `승강기 ${elevatorCount}대가 운행되어 상층부 호실까지의 수직 보행 동선이 원활합니다.`
            : '저층부 직접 계단 출입 구조에 맞춰 업종별 층간 동선을 실사해 배치할 수 있습니다.';

  const baselineNarratives: ImSlideNarrativesBundle = {
    location: `${seed.regionLabel} ${station} 도보 동선에 자리한 입지입니다. ${roadClause}, ${facilityClause}`,
    land: `토지이용계획상 ${zoning}에 속하며 대지 약 ${Math.round(factSheet.landAreaPyeong).toLocaleString('ko-KR')}평(${factSheet.landAreaSqm.toLocaleString('ko-KR')}㎡) 규모입니다. ${cleanLandNote} 흐름을 보입니다.`,
    leaseYield:
      seed.posture === 'owner_occupied' && factSheet.totalRentManwon > 0
        ? `승계 임대 층의 계약 월세 합계는 ${factSheet.totalRentManwon.toLocaleString('ko-KR')}만 원, 보증금 차감 실투자금은 ${factSheet.netInvestmentEokText}이며 상층 사옥 실사용이 결합된 복합 구조이므로 건물 전체 수익률은 산출 대기로 표기합니다.`
        : factSheet.totalRentManwon > 0 && factSheet.netYieldPct > 0
          ? `계약 월세 합계 ${factSheet.totalRentManwon.toLocaleString('ko-KR')}만 원, 보증금 차감 실투자금 ${factSheet.netInvestmentEokText} 기준 실투자 수익률은 ${factSheet.netYieldPct.toFixed(2)}%입니다.${
              factSheet.rentFreeAdjustedYieldPct > 0
                ? ` 약정 렌트프리 반영 시 ${factSheet.rentFreeAdjustedYieldPct.toFixed(2)}% 수준입니다.`
                : ''
            }`
          : `${seed.factInput.handoverNote || '현장 명도·인도 일정'} 조건을 기준으로 수익률은 산출 대기로 두며, 입주 및 공간 재구성 일정을 수립하는 자산입니다.`,
    compsClosing: `${subjectUnitPriceNote}${cleanCompsNote} 자료와 도로 접면·규모 차이를 대조해 매입 조건을 검토할 수 있습니다.`,
  };

  const scorecard = evaluateImCopyWithRubric({
    points: baselinePoints,
    slideNarratives: baselineNarratives,
    factInput: seed.factInput,
    factSheet,
    supplementalContext: seed.supplementalContext,
    disclosureMode: seed.disclosureMode,
  });

  return {
    factSheet,
    baselinePoints,
    baselineNarratives,
    scorecard,
  };
}

// ── 3대 프론티어 LLM 포용적 정합(Inclusive Synthesis) 엔진 ─────────────────

export interface SynthesizedImCopyCouncilBundle {
  schemaVersion: typeof IM_COPY_REF_COUNCIL_SCHEMA_VERSION;
  synthesizedAt: string;
  participatingProviders: FrontierProvider[];
  builderExcludedFromQuorum: FrontierProvider | 'none';
  stats: {
    totalReferenceEntries: number;
    seedReferenceCount: number;
    publicWebReferenceCount: number;
    acceptedPointCount: number;
    acceptedSlideNarrativeCount: number;
    rejectedByHardGateCount: number;
    imUpgradePatternCount: number;
    consensusHardRuleCount: number;
    advisoryRuleBacklogCount: number;
  };
  references: ImGoldenReferenceEntry[];
  imUpgradePatterns: ImUpgradePatternItem[];
  synthesizedRubric: {
    axes: ImCopyRubricAxisSpec[];
    biasMitigationTactics: string[];
    judgeArchitectureNotes: string[];
    humanCalibrationNotes: string[];
  };
  consensusHardRules: Array<ProposedHardGateRule & { agreedBy: FrontierProvider[] }>;
  advisoryRuleBacklog: Array<ProposedHardGateRule & { proposedBy: FrontierProvider[]; holdReason: string }>;
  hardGateRejectionsLog: Array<{
    provider: FrontierProvider;
    targetId: string;
    violations: string[];
  }>;
}

function normalizeImAxis(raw: string | undefined, title: string, body: string, idx: number): ImPointAxis {
  const valid = new Set<string>([
    'location_physical',
    'lease_cashflow',
    'valuation_land',
    'occupancy_handover',
    'development_far',
    'risk_mitigation',
  ]);
  if (raw && valid.has(raw.trim())) return raw.trim() as ImPointAxis;
  return inferImPointAxis(title, body, idx);
}

function inferPriceTierFromImBand(priceBand: string, fallback: PriceTierBand = '100_250_eok'): PriceTierBand {
  const m = String(priceBand ?? '').match(/(\d[\d,]*)\s*억/);
  if (!m) return fallback;
  const eok = parseInt(m[1]!.replace(/,/g, ''), 10);
  if (!Number.isFinite(eok)) return fallback;
  if (eok < 100) return '50_100_eok';
  if (eok < 250) return '100_250_eok';
  return '250_500_eok';
}

function canonicalizePublicUrl(rawUrl?: string): string | null {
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
}

export function synthesizeImCopyCouncilReplies(params: {
  replies: ReadonlyArray<FrontierImCopyCouncilReply>;
  seeds?: readonly SterileImCopySeed[];
  builderProvider?: FrontierProvider | 'none';
}): SynthesizedImCopyCouncilBundle {
  const seeds = params.seeds ?? STERILE_IM_SEEDS_15;
  const seedMap = new Map(seeds.map((s) => [s.seedId, s]));
  const builder = params.builderProvider ?? 'none';

  const hardGateRejectionsLog: SynthesizedImCopyCouncilBundle['hardGateRejectionsLog'] = [];
  let acceptedPointCount = 0;
  let acceptedSlideNarrativeCount = 0;
  let rejectedByHardGateCount = 0;

  // 1) 15종 시드 매물별 다중 모델 응답 포용 정합
  const seedCandsBySeedId = new Map<
    string,
    Array<{
      provider: FrontierProvider;
      top3: [ImReferencePointItem, ImReferencePointItem, ImReferencePointItem];
      reserves: ImReferencePointItem[];
      narratives: ImSlideNarrativesBundle;
      toneVariants?: ImGoldenReferenceEntry['toneVariants'];
      dcUpgradePrincipleKo?: string;
      negatives: ImHardNegativeClaim[];
      rationale: string;
      score100: number;
    }>
  >();

  for (const reply of params.replies) {
    const prov = reply.provider;
    for (const rw of reply.seedRewrites ?? []) {
      const seed = seedMap.get(rw.seedId);
      if (!seed) continue;
      const rawPts = (rw.goldInvestmentPoints3 ?? []).slice(0, 3);
      if (rawPts.length < 3) continue;

      const factSheet = buildAuthoritativeImFactSheet(seed.factInput);
      const cleanedNarratives: ImSlideNarrativesBundle = {};
      for (const k of ['location', 'land', 'leaseYield', 'compsClosing'] as const) {
        const v = rw.slideNarratives?.[k];
        if (typeof v === 'string' && v.trim()) {
          cleanedNarratives[k] = sanitizeImTextForSterileDb(v);
        }
      }

      const normTop3 = rawPts.map((p, idx): ImReferencePointItem => ({
        title: sanitizeImTextForSterileDb(p.title),
        body: sanitizeImTextForSterileDb(p.body),
        axis: normalizeImAxis(p.axis, p.title, p.body, idx),
        ...(p.citedFactKeys?.length ? { citedFactKeys: p.citedFactKeys } : {}),
      })) as [ImReferencePointItem, ImReferencePointItem, ImReferencePointItem];

      const scorecard = evaluateImCopyWithRubric({
        points: normTop3,
        slideNarratives: cleanedNarratives,
        factInput: seed.factInput,
        factSheet,
        supplementalContext: seed.supplementalContext,
        disclosureMode: seed.disclosureMode,
      });

      if (!scorecard.hardGatePassed) {
        rejectedByHardGateCount += 1;
        hardGateRejectionsLog.push({
          provider: prov,
          targetId: seed.seedId,
          violations: scorecard.hardGateViolations,
        });
        continue;
      }

      acceptedPointCount += 3;
      acceptedSlideNarrativeCount += Object.keys(cleanedNarratives).length;

      const allowlistCtx = buildSupplementalAllowlistContext(
        seed.factInput,
        factSheet,
        seed.supplementalContext,
      );
      const validReserves: ImReferencePointItem[] = [];
      for (const [rIdx, rp] of (rw.reserveInvestmentPoints ?? []).entries()) {
        const rTitle = sanitizeImTextForSterileDb(rp.title);
        const rBody = sanitizeImTextForSterileDb(rp.body);
        if (!rTitle || !rBody) continue;
        const tVal = validateImGeneratedCopy(rTitle, {
          numberContext: allowlistCtx,
          tenantPoolSource: factSheet.tenantPoolObjects,
          maxChars: 30,
        });
        const bVal = validateImGeneratedCopy(rBody.replace(/\(약\s*[\d,.]+\s*㎡\)/g, ''), {
          numberContext: allowlistCtx,
          tenantPoolSource: factSheet.tenantPoolObjects,
          maxChars: 120,
        });
        if (
          tVal.ok &&
          bVal.ok &&
          !IM_FORBIDDEN_PROSE_YIELD_LABEL_RE.test(`${rTitle} ${rBody}`) &&
          !IM_SUB_EOK_DECIMAL_RE.test(`${rTitle} ${rBody}`) &&
          !IM_OVER_10EOK_DECIMAL_RE.test(`${rTitle} ${rBody}`) &&
          /(?:다|요)[.!]?$/u.test(rBody)
        ) {
          validReserves.push({
            title: rTitle,
            body: rBody,
            axis: normalizeImAxis(rp.axis, rTitle, rBody, rIdx),
            ...(rp.citedFactKeys?.length ? { citedFactKeys: rp.citedFactKeys } : {}),
          });
          acceptedPointCount += 1;
        }
      }

      const negatives: ImHardNegativeClaim[] = (rw.hardNegativeClaims ?? [])
        .filter((n) => Boolean(n?.badText?.trim()))
        .map((n) => ({
          slot: n.slot ?? 'point_body',
          badText: sanitizeImTextForSterileDb(n.badText),
          defectCategory:
            (n.defectCategory as ImHardNegativeClaim['defectCategory']) || 'jargon_or_guarantee',
          whyReviewersReject: String(n.whyReviewersReject ?? '언더라이팅 기준 또는 도메인 헌법 위반').trim(),
        }));

      const list = seedCandsBySeedId.get(seed.seedId) ?? [];
      list.push({
        provider: prov,
        top3: normTop3,
        reserves: validReserves,
        narratives: cleanedNarratives,
        toneVariants: rw.toneVariants
          ? {
              ...(rw.toneVariants.conservativeLead
                ? { conservativeLead: sanitizeImTextForSterileDb(rw.toneVariants.conservativeLead) }
                : {}),
              ...(rw.toneVariants.aggressiveLead
                ? { aggressiveLead: sanitizeImTextForSterileDb(rw.toneVariants.aggressiveLead) }
                : {}),
            }
          : undefined,
        dcUpgradePrincipleKo: rw.dcUpgradePrincipleKo?.trim(),
        negatives,
        rationale: String(rw.expertRationale ?? '').trim(),
        score100: scorecard.effectiveTotal100,
      });
      seedCandsBySeedId.set(seed.seedId, list);
    }
  }

  const references: ImGoldenReferenceEntry[] = [];

  for (const seed of seeds) {
    const cands = seedCandsBySeedId.get(seed.seedId);
    if (!cands || cands.length === 0) continue;
    const sorted = [...cands].sort((a, b) => b.score100 - a.score100);
    const winner = sorted[0]!;
    const usedKeys = new Set(winner.top3.map((p) => `${p.title}|${p.body}`.replace(/\s+/g, '')));
    const mergedReserves: ImReferencePointItem[] = [];
    const mergedNarratives: ImSlideNarrativesBundle = { ...winner.narratives };
    let mergedToneVariants = winner.toneVariants ? { ...winner.toneVariants } : undefined;

    for (const c of sorted) {
      for (const k of ['location', 'land', 'leaseYield', 'compsClosing'] as const) {
        if (!mergedNarratives[k] && c.narratives[k]) {
          mergedNarratives[k] = c.narratives[k];
        }
      }
      if (c.toneVariants) {
        mergedToneVariants = {
          conservativeLead: mergedToneVariants?.conservativeLead || c.toneVariants.conservativeLead,
          aggressiveLead: mergedToneVariants?.aggressiveLead || c.toneVariants.aggressiveLead,
        };
      }
      const pool = c === winner ? c.reserves : [...c.top3, ...c.reserves];
      for (const item of pool) {
        const key = `${item.title}|${item.body}`.replace(/\s+/g, '');
        if (!key || usedKeys.has(key)) continue;
        usedKeys.add(key);
        mergedReserves.push(item);
        if (mergedReserves.length >= 5) break;
      }
    }

    const negSeen = new Set<string>();
    const mergedNegatives: ImHardNegativeClaim[] = [];
    for (const c of sorted) {
      for (const n of c.negatives) {
        const nk = n.badText.replace(/\s+/g, '');
        if (!nk || negSeen.has(nk) || mergedNegatives.length >= 6) continue;
        negSeen.add(nk);
        mergedNegatives.push(n);
      }
    }

    const factSheet = buildAuthoritativeImFactSheet(seed.factInput);
    references.push({
      refId: `REF-${seed.seedId}`,
      origin: 'seed_rewrite',
      seedId: seed.seedId,
      priceTier: seed.priceTier,
      posture: seed.posture,
      disclosureMode: seed.disclosureMode,
      region: seed.regionLabel,
      assetLabel: seed.assetLabel,
      priceBand: seed.priceBand,
      edgeTags: [...seed.edgeTags],
      sterileFactSummary: sanitizeImTextForSterileDb(factSheet.factSheetPromptBlock),
      goldInvestmentPoints3: winner.top3,
      reserveInvestmentPoints: mergedReserves,
      dcToImUpgradePair: {
        dealCardBlindPoints: seed.pairedDealCardTeaser.top3Points,
        imUpgradedPoints: winner.top3,
        ...(winner.dcUpgradePrincipleKo ? { upgradePrincipleKo: winner.dcUpgradePrincipleKo } : {}),
      },
      slideNarratives: mergedNarratives,
      ...(mergedToneVariants && (mergedToneVariants.conservativeLead || mergedToneVariants.aggressiveLead)
        ? { toneVariants: mergedToneVariants }
        : {}),
      hardNegativeClaims: mergedNegatives,
      expertRationale:
        sorted
          .map((c) => (c.rationale ? `[${c.provider}] ${c.rationale}` : ''))
          .filter(Boolean)
          .join(' / ') || '3대 프론티어 위원회 합의 모범 IM 레퍼런스',
      contributedBy: Array.from(new Set(sorted.map((c) => c.provider))),
      rubricScore100: winner.score100,
    });
  }

  // 2) 온라인 공개 50억~500억 실매물 IM 레퍼런스 포용 수록 (동일 URL 병합 + 무균 정화 + Stage 1 검증)
  let pubSeq = 1;
  const pubEntryByUrlKey = new Map<string, ImGoldenReferenceEntry>();
  const pubDedupKeys = new Set<string>();

  for (const reply of params.replies) {
    const prov = reply.provider;
    for (const pl of reply.publicImListings ?? []) {
      const sterileSummary = sanitizeImTextForSterileDb(pl.rawPublicFactSummary);
      const sterileRegion = sanitizeImTextForSterileDb(cleanBlindPoints([pl.region])[0] || pl.region);
      const rawPts = (pl.goldInvestmentPoints3 ?? []).slice(0, 3);
      if (rawPts.length < 3 || !sterileSummary) continue;

      const syntheticFactInput: WorkspaceImFactInput = {
        ...(pl.factInput ?? {}),
        address: sterileRegion,
        title: pl.factInput?.title ? sanitizeImTextForSterileDb(pl.factInput.title) : `${sterileRegion} ${pl.assetLabel}`,
        posture: pl.posture,
        memoHighlights: `${sterileSummary} ${sanitizeImTextForSterileDb(String(pl.factInput?.memoHighlights ?? ''))}`.trim(),
        rentRollSummary: pl.factInput?.rentRollSummary
          ? sanitizeImTextForSterileDb(pl.factInput.rentRollSummary)
          : sterileSummary,
      };
      const factSheet = buildAuthoritativeImFactSheet(syntheticFactInput);

      const top3 = rawPts.map((p, idx): ImReferencePointItem => ({
        title: sanitizeImTextForSterileDb(p.title),
        body: sanitizeImTextForSterileDb(p.body),
        axis: normalizeImAxis(p.axis, p.title, p.body, idx),
        ...(p.citedFactKeys?.length ? { citedFactKeys: p.citedFactKeys } : {}),
      })) as [ImReferencePointItem, ImReferencePointItem, ImReferencePointItem];

      const cleanedNarratives: ImSlideNarrativesBundle = {};
      for (const k of ['location', 'land', 'leaseYield', 'compsClosing'] as const) {
        const v = pl.slideNarratives?.[k];
        if (typeof v === 'string' && v.trim()) {
          cleanedNarratives[k] = sanitizeImTextForSterileDb(v);
        }
      }

      const scorecard = evaluateImCopyWithRubric({
        points: top3,
        slideNarratives: cleanedNarratives,
        factInput: syntheticFactInput,
        factSheet,
        disclosureMode: pl.disclosureMode ?? 'detailed_a2',
      });

      if (!scorecard.hardGatePassed) {
        rejectedByHardGateCount += 1;
        hardGateRejectionsLog.push({
          provider: prov,
          targetId: pl.listingId || `IM-PUB-${prov}-${pubSeq}`,
          violations: scorecard.hardGateViolations,
        });
        continue;
      }

      const allowlistCtx = buildSupplementalAllowlistContext(syntheticFactInput, factSheet);
      const reserves: ImReferencePointItem[] = (pl.reserveInvestmentPoints ?? [])
        .map((rp, idx): ImReferencePointItem => ({
          title: sanitizeImTextForSterileDb(rp.title),
          body: sanitizeImTextForSterileDb(rp.body),
          axis: normalizeImAxis(rp.axis, rp.title, rp.body, idx),
          ...(rp.citedFactKeys?.length ? { citedFactKeys: rp.citedFactKeys } : {}),
        }))
        .filter((rp) => {
          if (!rp.title || !rp.body || !/(?:다|요)[.!]?$/u.test(rp.body)) return false;
          const tOk = validateImGeneratedCopy(rp.title, {
            numberContext: allowlistCtx,
            tenantPoolSource: factSheet.tenantPoolObjects,
            maxChars: 30,
          }).ok;
          const bOk = validateImGeneratedCopy(rp.body.replace(/\(약\s*[\d,.]+\s*㎡\)/g, ''), {
            numberContext: allowlistCtx,
            tenantPoolSource: factSheet.tenantPoolObjects,
            maxChars: 120,
          }).ok;
          return tOk && bOk && !IM_FORBIDDEN_PROSE_YIELD_LABEL_RE.test(`${rp.title} ${rp.body}`);
        })
        .slice(0, 5);

      const negatives: ImHardNegativeClaim[] = (pl.hardNegativeClaims ?? [])
        .filter((n) => Boolean(n?.badText?.trim()))
        .map((n) => ({
          slot: n.slot ?? 'point_body',
          badText: sanitizeImTextForSterileDb(n.badText),
          defectCategory:
            (n.defectCategory as ImHardNegativeClaim['defectCategory']) || 'jargon_or_guarantee',
          whyReviewersReject: String(n.whyReviewersReject ?? '언더라이팅 기준 미달').trim(),
        }))
        .slice(0, 5);

      const urlKey = canonicalizePublicUrl(pl.sourceUrl);
      const existingByUrl = urlKey ? pubEntryByUrlKey.get(urlKey) : undefined;
      if (existingByUrl) {
        if (!existingByUrl.contributedBy.includes(prov)) {
          existingByUrl.contributedBy.push(prov);
        }
        existingByUrl.edgeTags = Array.from(new Set([...existingByUrl.edgeTags, ...(pl.edgeTags ?? [])]));
        if (!existingByUrl.sterileFactSummary.includes(sterileSummary)) {
          existingByUrl.sterileFactSummary = `${existingByUrl.sterileFactSummary} / ${sterileSummary}`;
        }
        for (const k of ['location', 'land', 'leaseYield', 'compsClosing'] as const) {
          if (!existingByUrl.slideNarratives[k] && cleanedNarratives[k]) {
            existingByUrl.slideNarratives[k] = cleanedNarratives[k];
            acceptedSlideNarrativeCount += 1;
          }
        }
        const usedSet = new Set(
          [...existingByUrl.goldInvestmentPoints3, ...existingByUrl.reserveInvestmentPoints].map((p) =>
            `${p.title}|${p.body}`.replace(/\s+/g, ''),
          ),
        );
        for (const cand of [...top3, ...reserves]) {
          const ck = `${cand.title}|${cand.body}`.replace(/\s+/g, '');
          if (!ck || usedSet.has(ck) || existingByUrl.reserveInvestmentPoints.length >= 5) continue;
          usedSet.add(ck);
          existingByUrl.reserveInvestmentPoints.push(cand);
          acceptedPointCount += 1;
        }
        if ((scorecard.effectiveTotal100 ?? 0) > (existingByUrl.rubricScore100 ?? 0)) {
          existingByUrl.goldInvestmentPoints3 = top3;
          existingByUrl.rubricScore100 = scorecard.effectiveTotal100;
        }
        continue;
      }

      const dedupKey = `${sterileRegion}|${pl.priceBand}|${top3[0].title.replace(/\s+/g, '')}`;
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

      acceptedPointCount += 3 + reserves.length;
      acceptedSlideNarrativeCount += Object.keys(cleanedNarratives).length;
      const newEntry: ImGoldenReferenceEntry = {
        refId: `REF-IM-PUB-${String(pubSeq).padStart(2, '0')}`,
        origin: 'public_web_listing',
        ...(sourceUrlHost ? { sourceUrlHost } : {}),
        priceTier: pl.priceTier ?? inferPriceTierFromImBand(pl.priceBand),
        posture: pl.posture,
        disclosureMode: pl.disclosureMode ?? 'detailed_a2',
        region: sterileRegion,
        assetLabel: pl.assetLabel.trim(),
        priceBand: pl.priceBand.trim(),
        edgeTags: pl.edgeTags ?? [],
        sterileFactSummary: sterileSummary,
        goldInvestmentPoints3: top3,
        reserveInvestmentPoints: reserves,
        slideNarratives: cleanedNarratives,
        hardNegativeClaims: negatives,
        expertRationale: String(pl.expertRationale ?? `[${prov}] 공개 50~500억 실매물 기반 모범 IM`).trim(),
        contributedBy: [prov],
        rubricScore100: scorecard.effectiveTotal100,
      };
      references.push(newEntry);
      if (urlKey) pubEntryByUrlKey.set(urlKey, newEntry);
      pubSeq += 1;
    }
  }

  // 3) IM 실익/격상 패턴 사전 포용 합집합
  const patternMap = new Map<string, ImUpgradePatternItem>();
  let patSeq = 1;
  for (const reply of params.replies) {
    for (const pat of reply.imUpgradePatterns ?? []) {
      const good = sanitizeImTextForSterileDb(pat.goodImCopyExample);
      if (!good || Array.from(good).length > 260) continue;
      if (
        IM_FORBIDDEN_PROSE_YIELD_LABEL_RE.test(good) ||
        IM_SUB_EOK_DECIMAL_RE.test(good) ||
        IM_OVER_10EOK_DECIMAL_RE.test(good) ||
        !auditImCopyLexicon(good).ok
      ) {
        continue;
      }
      const key = good.replace(/\s+/g, '');
      const existing = patternMap.get(key);
      if (existing) {
        if (!existing.contributedBy?.includes(reply.provider)) {
          existing.contributedBy = [...(existing.contributedBy ?? []), reply.provider];
        }
      } else {
        patternMap.set(key, {
          id: `IM-UPG-${String(patSeq++).padStart(2, '0')}`,
          posture: pat.posture ?? 'all',
          slot: pat.slot ?? 'investment_point',
          rawFactOrTeaserExample: sanitizeImTextForSterileDb(pat.rawFactOrTeaserExample),
          badImCopyExample: sanitizeImTextForSterileDb(pat.badImCopyExample),
          goodImCopyExample: good,
          rationale: String(pat.rationale ?? '').trim(),
          contributedBy: [reply.provider],
        });
      }
    }
  }

  // 4) 5축 루브릭 BARS 앵커 및 편향 완화 전략 정합 (CC-01: 구현자 가중치는 자문으로만 기록, 기본 25/25/20/15/15 유지)
  const mergedAxes: ImCopyRubricAxisSpec[] = DEFAULT_IM_COPY_RUBRIC_5AXES.map((base) => {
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
      'A/B 및 B/A 양방향 위치 스왑(Position-Swap) 판정으로 순서 편향 상쇄',
      '멀티채널 조판 스윗스팟(소제목 10~26자, 본문 42~95자, 슬라이드 해설 90~220자) 우대로 장문 편향 차단',
      '렌트프리·전세 반환 의무·부분 공실·법정 용적률 단서 누락 시 I5 최대 2점(Omission Cap) 상한 제한',
      '생성 모델 계열과 독립된 타 프론티어 모델 교차 심판 및 구현자 투표권 배제(CC-01)',
      ...params.replies.flatMap((r) => r.scoringAlgorithmNotes?.biasMitigationTactics ?? []),
    ]),
  );

  // 5) 신규 IM Hard-Gate 정규식 보수적 정합 (비구현자 2/3+ 동의 + 자체 예제 통과 + 모범 레퍼런스 오탐 0건, CC-01/CC-06)
  const sanitizeRuleForSterileStorage = <T extends ProposedHardGateRule>(r: T): T => {
    const scrubEx = (s: string) =>
      sanitizeImTextForSterileDb(s)
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
        .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g, '010-XXXX-XXXX')
        .replace(/\b\d{1,4}-\d{1,4}(?:\s*번지)?\b/g, (m) =>
          /^(?:19|20)\d{2}-/.test(m) ? m : 'OO-OO번지',
        );
    return {
      ...r,
      ...(r.mustBlockExamples ? { mustBlockExamples: r.mustBlockExamples.map(scrubEx) } : {}),
      ...(r.mustAllowExamples ? { mustAllowExamples: r.mustAllowExamples.map(scrubEx) } : {}),
    };
  };

  const inferImDefectFamily = (rule: ProposedHardGateRule): string => {
    const sig = `${rule.titleKo} ${rule.regexSource}`;
    if (/지번|번지|도로명\s*건물번호/.test(sig)) return 'IM_FAMILY_PROSE_LOT_REPEAT';
    if (/만원대|만\s*원대|대\s*이상|구간\s*표현|구간어/.test(sig)) return 'IM_FAMILY_TEASER_BAND_LEAK';
    if (/수익률|캡\s*레이트|Cap\s*Rate|자본\s*환원율|배당|분모가\s*다른\s*수익/.test(sig)) return 'IM_FAMILY_FORBIDDEN_YIELD_TERM';
    if (/소수점\s*억|억\s*단위의\s*금지된\s*소수|0\.\\d\+/.test(sig)) return 'IM_FAMILY_DECIMAL_EOK_FORMAT';
    if (/표본.*(?:중앙값|대표값)|5건\s*미만|소표본/.test(sig)) return 'IM_FAMILY_SMALL_SAMPLE_MEDIAN';
    if (/괄호\s*미종결|짝\s*없는\s*괄호|잘린\s*소제목|문자열\s*절단/.test(sig)) return 'IM_FAMILY_TRUNCATED_UNBALANCED_PAREN';
    if (/내부\s*(?:토큰|프롬프트)|지시어|지시문\s*누출|settled_30d|표기\s*필수/.test(sig)) return 'IM_FAMILY_INTERNAL_TOKEN_LEAK';
    if (/전월세\s*전환율|전세.*환산/.test(sig)) return 'IM_FAMILY_JEONSE_ARBITRARY_CONVERSION';
    if (/용적률.*(?:확정|단정)|법정\s*상한/.test(sig)) return 'IM_FAMILY_UNVERIFIED_FAR_CONFIRM';
    if (/렌트\s*프리.*(?:수령|전액)|인수\s*즉시.*월세|무상\s*임대/.test(sig)) return 'IM_FAMILY_RENTFREE_FULL_COLLECT';
    if (/전층\s*단독.*승계|부분\s*명도/.test(sig)) return 'IM_FAMILY_HYBRID_FULL_USE_OVERCLAIM';
    if (/보장|하방|안전판|리스크\s*없/.test(sig)) return 'IM_FAMILY_GUARANTEE_HYPE';
    return `EXACT:${rule.targetSlot}:${rule.regexSource.trim()}`;
  };

  interface ValidatedImRule {
    rule: ProposedHardGateRule;
    provider: FrontierProvider;
    compiled: RegExp;
    familyKey: string;
  }

  const advisoryRuleBacklog: SynthesizedImCopyCouncilBundle['advisoryRuleBacklog'] = [];
  const validByFamily = new Map<string, ValidatedImRule[]>();

  for (const reply of params.replies) {
    for (const rule of reply.proposedHardGateRules ?? []) {
      if (!rule.regexSource?.trim()) continue;
      let compiled: RegExp;
      try {
        compiled = new RegExp(rule.regexSource, rule.regexFlags || 'u');
      } catch {
        advisoryRuleBacklog.push({
          ...sanitizeRuleForSterileStorage(rule),
          proposedBy: [reply.provider],
          holdReason: 'INVALID_REGEX_SYNTAX',
        });
        continue;
      }

      if ((rule.mustBlockExamples ?? []).some((ex) => ex && !compiled.test(ex))) {
        advisoryRuleBacklog.push({
          ...sanitizeRuleForSterileStorage(rule),
          proposedBy: [reply.provider],
          holdReason: 'FAILED_OWN_MUST_BLOCK_EXAMPLES',
        });
        continue;
      }
      if ((rule.mustAllowExamples ?? []).some((ex) => ex && compiled.test(ex))) {
        advisoryRuleBacklog.push({
          ...sanitizeRuleForSterileStorage(rule),
          proposedBy: [reply.provider],
          holdReason: 'FAILED_OWN_MUST_ALLOW_EXAMPLES',
        });
        continue;
      }

      const falsePositiveHit = references.some((ref) => {
        const lines =
          rule.targetSlot === 'headline'
            ? ref.goldInvestmentPoints3.map((p) => p.title)
            : rule.targetSlot === 'point'
              ? [
                  ...ref.goldInvestmentPoints3.map((p) => p.body),
                  ...Object.values(ref.slideNarratives).filter((v): v is string => Boolean(v)),
                ]
              : [
                  ...ref.goldInvestmentPoints3.flatMap((p) => [p.title, p.body]),
                  ...Object.values(ref.slideNarratives).filter((v): v is string => Boolean(v)),
                ];
        return lines.some((l) => compiled.test(l));
      });

      if (falsePositiveHit) {
        advisoryRuleBacklog.push({
          ...sanitizeRuleForSterileStorage(rule),
          proposedBy: [reply.provider],
          holdReason: 'FALSE_POSITIVE_ON_GOLDEN_IM_REFERENCE',
        });
        continue;
      }

      const familyKey = inferImDefectFamily(rule);
      const list = validByFamily.get(familyKey) ?? [];
      list.push({ rule, provider: reply.provider, compiled, familyKey });
      validByFamily.set(familyKey, list);
    }
  }

  const consensusHardRules: SynthesizedImCopyCouncilBundle['consensusHardRules'] = [];
  const usedRuleIds = new Set<string>();

  for (const [, cands] of validByFamily.entries()) {
    const allProviders = new Set<FrontierProvider>(cands.map((c) => c.provider));
    const votingProviders = new Set<FrontierProvider>(
      cands.filter((c) => c.provider !== builder).map((c) => c.provider),
    );
    if (votingProviders.size < 2) {
      for (const c of cands) {
        advisoryRuleBacklog.push({
          ...sanitizeRuleForSterileStorage(c.rule),
          proposedBy: [...allProviders],
          holdReason:
            allProviders.has(builder as FrontierProvider) && votingProviders.size < 2
              ? 'QUORUM_LT_2_AFTER_CC01_BUILDER_EXCLUSION'
              : 'SINGLE_PROVIDER_PROPOSAL_NEEDS_MASTER_REVIEW',
        });
      }
      continue;
    }

    const familyAllows = cands.flatMap((c) => c.rule.mustAllowExamples ?? []).filter(Boolean);
    const familyBlocks = cands.flatMap((c) => c.rule.mustBlockExamples ?? []).filter(Boolean);
    const crossSafe = cands.filter((c) => familyAllows.every((a) => !c.compiled.test(a)));
    const pool = crossSafe.length > 0 ? crossSafe : cands;
    const best = [...pool].sort((a, b) => {
      const ab = familyBlocks.filter((bx) => a.compiled.test(bx)).length;
      const bb = familyBlocks.filter((bx) => b.compiled.test(bx)).length;
      return bb - ab;
    })[0]!;

    const baseId = best.rule.ruleId;
    const uniqueId = usedRuleIds.has(baseId) ? `${baseId}-${best.provider.toUpperCase()}` : baseId;
    usedRuleIds.add(uniqueId);

    consensusHardRules.push({
      ...sanitizeRuleForSterileStorage(best.rule),
      ruleId: uniqueId,
      agreedBy: [...votingProviders],
    });
  }

  const seedReferenceCount = references.filter((r) => r.origin === 'seed_rewrite').length;
  const publicWebReferenceCount = references.filter((r) => r.origin === 'public_web_listing').length;

  return {
    schemaVersion: IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
    synthesizedAt: new Date().toISOString(),
    participatingProviders: Array.from(new Set(params.replies.map((r) => r.provider))),
    builderExcludedFromQuorum: builder,
    stats: {
      totalReferenceEntries: references.length,
      seedReferenceCount,
      publicWebReferenceCount,
      acceptedPointCount,
      acceptedSlideNarrativeCount,
      rejectedByHardGateCount,
      imUpgradePatternCount: patternMap.size,
      consensusHardRuleCount: consensusHardRules.length,
      advisoryRuleBacklogCount: advisoryRuleBacklog.length,
    },
    references,
    imUpgradePatterns: [...patternMap.values()],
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

export function selectDynamicImFewShotReferences(params: {
  references: readonly ImGoldenReferenceEntry[];
  posture: ImCanonicalPosture;
  priceTier?: PriceTierBand;
  edgeTags?: readonly string[];
  regionToExclude?: string;
  requireDcUpgradePair?: boolean;
  limit?: number;
}): ImGoldenReferenceEntry[] {
  const limit = Math.max(1, Math.min(4, params.limit ?? 2));
  const wanted = new Set(params.edgeTags ?? []);
  const exclDong = String(params.regionToExclude ?? '')
    .trim()
    .match(/([가-힣0-9]{2,8}(?:동(?:\d+가)?|[1-9]가))$/)?.[1];

  return [...params.references]
    .filter((ref) => {
      if (!exclDong) return true;
      return !ref.region.includes(exclDong);
    })
    .map((ref) => {
      let score = 0;
      if (ref.posture === params.posture) score += 60;
      if (params.priceTier && ref.priceTier === params.priceTier) score += 18;
      for (const t of ref.edgeTags) {
        if (wanted.has(t)) score += 16;
      }
      if (params.requireDcUpgradePair && ref.dcToImUpgradePair) score += 12;
      score += Math.min(9, (ref.contributedBy?.length ?? 1) * 3);
      score += (ref.rubricScore100 ?? 85) * 0.1;
      return { ref, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.ref);
}

export function verifyImCopyCouncilSterility(
  files: ReadonlyArray<{ where: string; text: string }>,
): { passed: boolean; hits: EgressHit[] } {
  const prepped = files.map((f) => ({
    where: f.where,
    text: f.text.replace(/\[[^\]]*?[0-9]-[0-9][^\]]*?\]/g, '[CHARCLASS]'),
  }));
  return auditEgressPack(prepped, {
    needles: DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
    allowDemoSeedUuids: true,
  });
}
