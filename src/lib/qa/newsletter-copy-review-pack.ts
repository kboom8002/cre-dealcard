/**
 * @file src/lib/qa/newsletter-copy-review-pack.ts
 * @description 인간 중개인용 부동산 뉴스(매거진) 카피 상용화 검수 팩 SSOT (6대 실전·경계 시나리오 × 8대 구성 요소 전문)
 *   및 휴먼 피드백 → Co-Evolution Loop v2.2(`QaFlywheelActivityEvent[]`) 직결 변환기.
 *
 * 설계 목적:
 *  1. 요약 발췌본만으로는 검증할 수 없는 실제 독자 전달 요소 8종 전체를 6개 대표·경계 시나리오로 생성한다.
 *  2. 중개인의 3가지 경량 평가 동작(① 슬롯별 발송 신호등 판정 + 사유 칩, ② 빨간펜 원문→현업 표현 교정 쌍, ③ 블라인드 A/B 선호 투표)을
 *     `qa_byod_anonymized_diff`, `qa_pin_created(redpen)`, `qa_zero_hint_telemetry`, `qa_hitl_arbiter_decision`
 *     표준 이벤트 배열로 무손실 변환하여 `run-self-evolving-loop.ts` 및 `/testguide` 보드에 즉시 공급한다.
 */

import { adaptBuildingToMagazineDeal } from '@/domain/magazine/deal-adapter';
import { composeStoryToDealBridge } from '@/domain/magazine/deal-bridge-composer';
import {
  buildMobileLead60CharHook,
  glossStandardReaderCopy,
} from '@/domain/magazine/editorial-copy-contract';
import {
  renderMagazineEmail,
  renderMagazineKakaoText,
} from '@/domain/magazine/email-template';
import { humanizeBuyerCopy } from '@/domain/magazine/issue-clustering';
import { buildDefaultMonthlyGraphicPair } from '@/domain/magazine/monthly-stats-hydration';
import type { NewsletterByodSlotKey } from '@/lib/magazine/edition-save';
import { P_SCORE_CONFIG_SHA256 } from './p-score-ssot';
import type { QaFlywheelActivityEvent } from './redpen-flywheel-analyzer';

export type CopyReviewSlotKey =
  | NewsletterByodSlotKey
  | 'field_note'
  | 'tax_poll_extra'
  | 'mobile_hook_60';

export type CopySlotVerdict = 'PASS' | 'EDIT' | 'FAIL';

export type CopyFrictionReasonCode =
  | 'ai_stiff_tone'
  | 'jargon_barrier'
  | 'weak_grounding'
  | 'too_salesy'
  | 'lacks_field_sense'
  | 'awkward_length';

export const COPY_FRICTION_REASON_LABELS: Record<CopyFrictionReasonCode, string> = {
  ai_stiff_tone: '번역투·AI 티가 남',
  jargon_barrier: '독자에게 용어가 어려움',
  weak_grounding: '수치·근거가 추상적임',
  too_salesy: '영업·광고 느낌이 강함',
  lacks_field_sense: '실제 중개 현장감과 다름',
  awkward_length: '문장이 길거나 호흡이 끊김',
};

export interface CopyReviewSlotBlock {
  slotId: string;
  canonicalSlot: CopyReviewSlotKey;
  labelKo: string;
  evaluationPromptKo: string;
  copyLines: string[];
  metaBadge?: string;
}

export interface CopyAbVoteItem {
  agendaId: string;
  slot: CopyReviewSlotKey;
  questionKo: string;
  optionALabel: string;
  optionACopy: string;
  optionBLabel: string;
  optionBCopy: string;
}

export interface CopyReviewScenarioPack {
  packId: 'PACK-01' | 'PACK-02' | 'PACK-03' | 'PACK-04' | 'PACK-05' | 'PACK-06';
  titleKo: string;
  subtitleKo: string;
  targetAudienceKo: string;
  cadenceLabelKo: string;
  stanceAndVoiceKo: string;
  focusCheckKo: string;
  slots: CopyReviewSlotBlock[];
}

export interface BrokerSlotVerdictInput {
  slotId: string;
  packId: string;
  canonicalSlot: CopyReviewSlotKey;
  verdict: CopySlotVerdict;
  reasons?: CopyFrictionReasonCode[];
}

export interface BrokerRedpenPairInput {
  packId?: string;
  canonicalSlot: CopyReviewSlotKey;
  originalText: string;
  suggestedText: string;
  reasonCategory?: CopyFrictionReasonCode | string;
}

export interface BrokerAbVoteInput {
  agendaId: string;
  choice: 'APPROVED_OPTION_A' | 'APPROVED_OPTION_B' | 'HOLD_DEFERRED';
}

export interface BrokerCopyReviewSubmission {
  sessionId?: string;
  cohort?: string;
  consentGranted?: boolean;
  viewportBucket?: 'mobile' | 'tablet' | 'desktop' | 'unknown';
  slotVerdicts: BrokerSlotVerdictInput[];
  redpenPairs?: BrokerRedpenPairInput[];
  abVotes?: BrokerAbVoteInput[];
  submittedAt?: string;
}

const CANONICAL_BYOD_SLOTS: ReadonlySet<string> = new Set([
  'headline',
  'briefing',
  'unit_issue_brief',
  'chart_note',
  'deal_bridge',
  'field_note',
  'tax_poll_extra',
  'mobile_hook_60',
]);

/**
 * 6대 실전·경계 시나리오 × 8대 구성 요소 전문 카피 팩과 블라인드 A/B 투표 문항을 결정론적으로 생성한다.
 */
export function buildNewsletterCopyReviewPacks(): {
  packs: CopyReviewScenarioPack[];
  abVoteItems: CopyAbVoteItem[];
} {
  const rawFiveIssues = [
    {
      channelLabel: '부동산·빌딩 (한국경제)',
      title: '강남·성수 역세권 근생 빌딩 실수요 거래량 완만한 회복',
      brief:
        '강남·성수 50억~100억대 근생 빌딩을 중심으로 사옥 겸용 실수요 문의가 전월 대비 늘어났습니다. 매수 검토 시 기존 임차인의 잔여 만기와 임대료 현실화 여지를 함께 확인하시면 유리합니다.',
    },
    {
      channelLabel: '경제·금리 (매일경제)',
      title: '한은 기준금리 동결 속 시중은행 담보대출 우대금리 차별화',
      brief: glossStandardReaderCopy(
        '한국은행 기준금리 동결 이후 은행권 우량 담보대출 금리가 차주 신용과 LTV에 따라 분화되고 있습니다. 잔금 전 은행별 DSCR 심사 기준과 이자 부담을 미리 비교해 현금흐름 여유를 확보해야 합니다.',
      ),
    },
    {
      channelLabel: '상권·트렌드 (서울경제)',
      title: '피부과·약국 등 메디컬 업종 역세권 코너 장기 임차 선호',
      brief:
        '경기를 덜 타는 병의원·약국 업종이 역세권 코너 건물 1~3층으로 꾸준히 유입되고 있습니다. 승강기 유무와 1층 출입구 가시성을 갖추면 공실 위험을 낮추고 안정적인 월세를 유지하기 좋습니다.',
    },
    {
      channelLabel: '절세·상속 (조선비즈)',
      title: '상업용 꼬마빌딩 증여·상속 감정평가 기준 사전 점검 필수',
      brief:
        '고가 수익형 부동산 승계 시 감정평가 기준에 따라 예상 세액 차이가 크게 벌어집니다. 계약 전 개인·법인 명의 유불리와 과거 대수선 공사비 영수증 증빙을 미리 챙기시는 것이 안전합니다.',
    },
    {
      channelLabel: '문화·공간 (헤럴드경제)',
      title: '준공 30년 노후 근생 외관 리모델링으로 우량 사옥 임차 유치',
      brief: glossStandardReaderCopy(
        '신축 공사비 부담이 이어지면서 골조가 튼튼한 노후 건물의 외벽·출입구 수선이 실속형 대안으로 부상했습니다. CapEx 투입 대비 예상 임대료 상승 폭을 보수적으로 따져보시기 바랍니다.',
      ),
    },
  ];

  const dealCore = adaptBuildingToMagazineDeal({
    building: {
      id: '44444444-4444-4444-8444-444444444481',
      raw_address: '서울특별시 강남구 역삼동 736-12',
      area_signal: '역삼역 도보 4분',
      asset_type: '근린생활시설',
      price_band: '68억 원',
      status: 'public_signal_ready',
      layers: {
        depositWon: 400_000_000,
        monthlyRentWon: 24_000_000,
        noiCapRate: 4.35,
        zoning: '제2종일반주거지역',
      },
    },
    imDoc: null,
    editionContext: { toneStance: 'neutral', marketTemp: '선별 매수', formatMode: 'standard' },
  });

  const dealMedical = adaptBuildingToMagazineDeal({
    building: {
      id: '44444444-4444-4444-8444-444444444482',
      raw_address: '서울특별시 서초구 서초동 1672-9',
      area_signal: '교대역 도보 5분',
      asset_type: '근린생활시설',
      price_band: '82억 원',
      status: 'public_signal_ready',
      layers: {
        depositWon: 600_000_000,
        monthlyRentWon: 31_000_000,
        zoning: '제3종일반주거지역',
      },
    },
    imDoc: null,
    editionContext: { toneStance: 'neutral', marketTemp: '선별 매수', formatMode: 'standard' },
  });

  const stdBriefing = glossStandardReaderCopy(
    [
      '• 금리 동결 이후 강남·성수 역세권 근생 빌딩을 중심으로 사옥·임대 겸용 실수요 문의가 회복되고 있습니다.',
      '• NOI 기준 Cap Rate 4.3% 내외와 LTV 한도 충족 여부가 실제 거래 성사를 가르고 있습니다.',
      '• 추격 매수보다 주변 실거래 단가와 기존 임차인 만기 일정을 대조해 선별 접근하시기 바랍니다.',
    ].join('\n'),
  );

  const stdEmail = renderMagazineEmail({
    brokerName: '김도윤 대표중개사',
    officeName: '한성빌딩부동산중개법인',
    brokerContact: '02-555-2026',
    senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
    officeRegNumber: '11680-2024-00987',
    representativeName: '김도윤',
    subscriberName: '이현우',
    edition: {
      cadence: 'weekly',
      title: '12월 1주 강남·성수 중소형 빌딩 선별 매수세와 대출 조건 점검',
      headline: stdBriefing,
      marketTemp: '선별 매수',
      date: '2026-12-05',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-05',
      deals: [
        {
          title: '역삼역 도보 4분 코너 근생 빌딩',
          address: dealCore.address,
          price: dealCore.priceWon ?? 6_800_000_000,
          investmentPoint: dealCore.investmentPoint,
        },
      ],
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=pack-01',
    isAd: true,
  });

  const stdKakao = renderMagazineKakaoText({
    brokerName: '김도윤 대표중개사',
    officeName: '한성빌딩부동산중개법인',
    brokerContact: '02-555-2026',
    senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
    officeRegNumber: '11680-2024-00987',
    representativeName: '김도윤',
    subscriberName: '이현우',
    edition: {
      cadence: 'weekly',
      title: '12월 1주 강남·성수 중소형 빌딩 선별 매수세와 대출 조건 점검',
      headline: stdBriefing,
      marketTemp: '선별 매수',
      date: '2026-12-05',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-05',
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=pack-01',
    isAd: true,
  });

  // ── PACK-01: 주간 표준호 (8대 요소 전체) ──
  const pack01: CopyReviewScenarioPack = {
    packId: 'PACK-01',
    titleKo: '팩 1 · 주간 표준호 (4050 매수 대기자 · 선별 매수)',
    subtitleKo: '가장 많이 발송되는 주간 기본형 — 8대 구성 요소 전문 검수',
    targetAudienceKo: '강남·성수 50~100억대 첫 빌딩·사옥 검토 매수자 (40~50대)',
    cadenceLabelKo: '주간 정기호 (weekly · standard)',
    stanceAndVoiceKo: '중립(선별 매수) · 차분한 자산관리 자문(calm_advisor)',
    focusCheckKo: '전문용어 첫 등장 한글 병기가 자연스러운지, 5대 이슈 카드 2번째 문장이 매수자 실익을 짚어주는지 확인해 주세요.',
    slots: [
      {
        slotId: 'p1_headline',
        canonicalSlot: 'headline',
        labelKo: '① 커버 헤드라인 & 서브헤드라인',
        evaluationPromptKo: '고객이 카톡·메일에서 제목만 보고도 열어볼 만큼 권역과 핵심 주제가 선명합니까?',
        copyLines: [
          '[제목] 12월 1주 강남·성수 중소형 빌딩 선별 매수세와 대출 조건 점검',
          '[부제] 금리 동결기, 역세권 근생·사옥 매수자가 잔금 전 먼저 따져봐야 할 3가지 기준',
          '[시장 온도 배지] 🟨 선별 매수',
        ],
      },
      {
        slotId: 'p1_briefing',
        canonicalSlot: 'briefing',
        labelKo: '② 3줄 핵심 시장 브리핑 (ai_briefing)',
        evaluationPromptKo: '[1행 현장 분위기 → 2행 검증 지표 → 3행 행동 기준] 흐름이 현업 중개사 말투처럼 자연스럽습니까?',
        copyLines: stdBriefing.split('\n'),
      },
      {
        slotId: 'p1_issues',
        canonicalSlot: 'unit_issue_brief',
        labelKo: '③ Axios 5대 채널 단위 이슈 카드 (5장 전문)',
        evaluationPromptKo: '단순 뉴스 요약에 그치지 않고, 건물주·매수자에게 왜 중요한지(2번째 문장)가 설득력 있게 읽힙니까?',
        copyLines: rawFiveIssues.map(
          (it, idx) => `[카드 0${idx + 1} · ${it.channelLabel}] ${it.title}\n   └ ${it.brief}`,
        ),
      },
      {
        slotId: 'p1_field_note',
        canonicalSlot: 'field_note',
        labelKo: '④ 중개사 현장 노트 (5칸 Q&A)',
        evaluationPromptKo: '현장에서 매수자·매도자를 직접 만나는 대표중개사의 체감 온도가 잘 살아 있습니까?',
        copyLines: [
          'Q. 이번 주 현장을 한 문장으로 요약하면? → "급매가 소진된 역세권 코너는 호가가 단단해졌고, 이면 노후 상가는 가격 조정이 이어집니다."',
          '• 매수자 반응: 대출 한도(담보인정비율)가 나오는 50억~70억대 사옥 겸용 물건에는 법인 실수요자가 빠르게 움직입니다.',
          '• 매도자 반응: 임대수익이 안정적인 건물주는 호가를 유지하나, 공실이 생긴 보유자는 협상에 열려 있습니다.',
          '• 중개사 한마디: 표시 수익률 숫자만 보지 마시고 기존 세입자 만기 일정과 외관 수선비 여유를 함께 보셔야 실패가 없습니다.',
        ],
      },
      {
        slotId: 'p1_deals',
        canonicalSlot: 'deal_bridge',
        labelKo: '⑤ 추천 매물 브릿지 코멘트 (2선)',
        evaluationPromptKo: '매물 카드가 뜬금없는 광고처럼 보이지 않고, 이번 호 시장 브리핑과 자연스럽게 이어집니까?',
        copyLines: [
          `[매물 1] 역삼역 도보 4분 코너 근생 (강남구 역삼동 · 68억)\n   └ ${dealCore.investmentPoint}`,
          `[매물 2] 교대역 도보 5분 메디컬 근생 (서초구 서초동 · 82억)\n   └ ${dealMedical.investmentPoint}`,
        ],
      },
      {
        slotId: 'p1_tax_poll',
        canonicalSlot: 'tax_poll_extra',
        labelKo: '⑥ 세무 클리닉 & 독자 참여 투표',
        evaluationPromptKo: '독자가 부담 없이 클릭해 매수·매도 의향을 드러낼 만한 투표 질문입니까?',
        copyLines: [
          '[세무 클리닉] 꼬마빌딩 법인 매수 vs 개인 매수, 2026년 대출·취득세 기준 무엇이 유리할까? → 법인은 이자 비용 처리와 부채 활용에 유리하나 과밀억제권역 중과 여부 사전 확인이 필수입니다. (일반 정보이며 세무 자문이 아닙니다.)',
          '[독자 투표] 내년 상반기 빌딩 시장, 가장 먼저 점검하고 싶은 주제는?',
          '   ① 50억~100억대 역세권 실수요 매물  ② 보유 건물 임대차 재계약·수선  ③ 증여·법인 전환 절세 점검',
        ],
      },
      {
        slotId: 'p1_delivery',
        canonicalSlot: 'mobile_hook_60',
        labelKo: '⑦ 카카오 알림톡 · 이메일 · OG 카드 전달문 전문',
        evaluationPromptKo: '실제 VIP 고객 휴대폰에 도착했을 때 첫 줄 훅부터 법정 표기까지 군더더기가 없습니까?',
        copyLines: [
          `[모바일 첫 60자 훅] ${buildMobileLead60CharHook({ headline: '12월 1주 강남·성수 중소형 빌딩 선별 매수세와 대출 조건 점검', briefing: stdBriefing })}`,
          `[이메일 제목] ${stdEmail.subject}`,
          `[카카오 알림톡 전문]\n${stdKakao.text}`,
        ],
      },
    ],
  };

  // ── PACK-02: 6070 은퇴 건물주 간편판 (팩 1과 1:1 대조) ──
  const simpleDealBridge = adaptBuildingToMagazineDeal({
    building: {
      id: '44444444-4444-4444-8444-444444444481',
      raw_address: '서울특별시 강남구 역삼동 736-12',
      area_signal: '역삼역 도보 4분',
      asset_type: '근린생활시설',
      price_band: '68억 원',
      status: 'public_signal_ready',
      layers: {
        depositWon: 400_000_000,
        monthlyRentWon: 24_000_000,
        noiCapRate: 4.35,
      },
    },
    imDoc: null,
    editionContext: { toneStance: 'neutral', marketTemp: '선별 매수', formatMode: 'simple' },
  });

  const pack02: CopyReviewScenarioPack = {
    packId: 'PACK-02',
    titleKo: '팩 2 · 6070 은퇴 건물주 간편판 (simple 모드 · 영문 약어 0건)',
    subtitleKo: '팩 1과 동일한 원천 소식을 60~70대 건물주 눈높이 우리말로 변환한 판본',
    targetAudienceKo: '상가·근생 빌딩 보유 60~70대 은퇴 자산가 (큰 글씨 모바일 열람)',
    cadenceLabelKo: '주간 간편호 (weekly · simple)',
    stanceAndVoiceKo: '선별 매수 · 정중하고 따뜻한 자문 서신체',
    focusCheckKo: '영문 약어(NOI, LTV, DSCR, CapEx)를 우리말로 풀었을 때 어색하거나 가벼워 보이지 않는지 팩 1과 비교해 주세요.',
    slots: [
      {
        slotId: 'p2_headline',
        canonicalSlot: 'headline',
        labelKo: '① 간편판 커버 헤드라인',
        evaluationPromptKo: '어르신 건물주가 한눈에 이해할 수 있으면서도 자산관리 소식지의 품격이 느껴집니까?',
        copyLines: [
          `[제목] ${humanizeBuyerCopy('역세권 알짜 상가빌딩 실수요 문의와 임대차·대출 점검 포인트')}`,
        ],
      },
      {
        slotId: 'p2_briefing',
        canonicalSlot: 'briefing',
        labelKo: '② 간편판 3줄 요약 브리핑 (영문 약어 0건)',
        evaluationPromptKo: '"세전 순임대수입", "대출 한도" 등 풀어쓴 표현이 6070 건물주에게 매끄럽게 읽힙니까?',
        copyLines: humanizeBuyerCopy(stdBriefing).split('\n'),
      },
      {
        slotId: 'p2_issues',
        canonicalSlot: 'unit_issue_brief',
        labelKo: '③ 간편판 주요 뉴스 3선 카드',
        evaluationPromptKo: '5장 대신 핵심 3장으로 줄이고 전문용어를 모두 없앤 호흡이 시니어 독자에게 적당합니까?',
        copyLines: rawFiveIssues.slice(0, 3).map(
          (it, idx) =>
            `[뉴스 0${idx + 1} · ${it.channelLabel}] ${humanizeBuyerCopy(it.title)}\n   └ ${humanizeBuyerCopy(it.brief)}`,
        ),
      },
      {
        slotId: 'p2_field_note',
        canonicalSlot: 'field_note',
        labelKo: '④ 중개사의 이번 주 한마디 (단일 큰 글씨 인용 카드)',
        evaluationPromptKo: '5칸 Q&A 대신 대표중개사의 짧은 인사 겸 한마디 카드가 부담 없이 신뢰를 줍니까?',
        copyLines: [
          '"요즘 현장에서는 지하철역 가까운 알짜 상가빌딩의 세입자 구성과 월세 안정성을 가장 먼저 살펴보십니다. 보유 건물의 재계약 조건이나 주변 시세가 궁금하시면 언제든 편히 전화 주시기 바랍니다."',
        ],
      },
      {
        slotId: 'p2_deals',
        canonicalSlot: 'deal_bridge',
        labelKo: '⑤ 간편판 추천 매물 브릿지 (우리말 전환)',
        evaluationPromptKo: '괄호 영문 표기 없이도 매물의 수익성과 안정성이 명확히 전달됩니까?',
        copyLines: [
          `[추천 매물] 역삼역 도보 4분 코너 근생 (강남구 역삼동 · 68억)\n   └ ${simpleDealBridge.investmentPoint}`,
        ],
      },
    ],
  };

  // ── PACK-03: 월간 데이터 심층 리포트 (통계 차트 2선 중심) ──
  const monthlyCharts = buildDefaultMonthlyGraphicPair('gbd', 'molit_bok');
  const pack03: CopyReviewScenarioPack = {
    packId: 'PACK-03',
    titleKo: '팩 3 · 월간 권역 통계 리포트 (법인 대표 · VIP 자산가용)',
    subtitleKo: '국토부·한국은행 통계 차트 2선 해설 및 데이터 기반 브리핑 검수',
    targetAudienceKo: '사옥 매입 검토 법인 대표 및 100억대 이상 빌딩 보유자',
    cadenceLabelKo: '월간 정기호 (monthly · standard)',
    stanceAndVoiceKo: '선별 매수 · 데이터·지표 근거 중심',
    focusCheckKo: '월간 통계 차트 2선의 해설 문장이 제목 동어반복 없이 실제 투자 의사결정에 도움을 주는지 확인해 주세요.',
    slots: [
      {
        slotId: 'p3_headline',
        canonicalSlot: 'headline',
        labelKo: '① 월간호 커버 헤드라인',
        evaluationPromptKo: '주간 소식지와 구별되는 월간 자산관리 리포트다운 무게감이 있습니까?',
        copyLines: [
          '[제목] 12월 강남·서초 상업용 빌딩 월간 실거래 및 공실·금리 분석 리포트',
          '[부제] 연말 법인 사옥 매수세 유입 구간과 권역별 임대수익률 스프레드 점검',
        ],
      },
      {
        slotId: 'p3_charts',
        canonicalSlot: 'chart_note',
        labelKo: '② 월간 핵심 통계 차트 2선 & 중개사 해석 노트',
        evaluationPromptKo: '차트 수치 요약과 중개사 1줄 해석(시사점)이 전문가 리포트 수준입니까?',
        copyLines: monthlyCharts.map(
          (ch, idx) =>
            `[통계 차트 0${idx + 1}] ${ch.title} (${ch.highlightMetric.label}: ${ch.highlightMetric.value} · ${ch.highlightMetric.deltaText})\n   └ [해석 노트] ${
              idx === 0
                ? '전월 대비 강남권 중소형 빌딩 실거래 단가가 하방 경직성을 보이며 역세권 코너 자산 위주로 선별 체결이 이어집니다.'
                : '기준금리 동결 이후 담보대출 금리 상단이 진정되면서 순영업소득(NOI) 방어력이 검증된 자산의 매수 검토가 늘고 있습니다.'
            }\n   └ [매수자 시사점] ${ch.buyerImplication}`,
        ),
      },
      {
        slotId: 'p3_briefing',
        canonicalSlot: 'briefing',
        labelKo: '③ 월간 종합 3줄 브리핑',
        evaluationPromptKo: '한 달간의 거래량·공실·금리 흐름을 압축한 요약으로 손색이 없습니까?',
        copyLines: [
          '• 11~12월 강남·서초 권역은 급매 소진 이후 우량 사옥·메디컬 빌딩 중심의 선별 거래 장세가 정착되었습니다.',
          '• 한국은행 기준금리 동결 속에 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.0~4.5% 구간 자산이 거래의 중심축을 이룹니다.',
          '• 연초 매수·매각을 계획하신다면 최근 3개월 인근 실거래 단가와 감정평가 예상액을 미리 대조해 두시기 바랍니다.',
        ],
      },
    ],
  };

  // ── PACK-04: 동일 입력 기조·문체 3종 블라인드 대조 (긍정 vs 중립 vs 보수) ──
  const bridgePositive = composeStoryToDealBridge({
    areaSignal: '역삼역 도보 4분',
    assetType: '근린생활시설',
    noiCapRate: 4.35,
    toneStance: 'positive',
    marketTemp: '적극 매수',
  });
  const bridgeNeutral = composeStoryToDealBridge({
    areaSignal: '역삼역 도보 4분',
    assetType: '근린생활시설',
    noiCapRate: 4.35,
    toneStance: 'neutral',
    marketTemp: '선별 매수',
  });
  const bridgeNegative = composeStoryToDealBridge({
    areaSignal: '역삼역 도보 4분',
    assetType: '근린생활시설',
    noiCapRate: 4.35,
    toneStance: 'negative',
    marketTemp: '관망',
  });

  const pack04: CopyReviewScenarioPack = {
    packId: 'PACK-04',
    titleKo: '팩 4 · 기조·문체 3종 반사실 대조 (긍정 vs 중립 vs 보수)',
    subtitleKo: '똑같은 뉴스·매물을 넣었을 때 중개사가 선택한 시각에 따라 카피가 제대로 갈리는지 대조',
    targetAudienceKo: '중개사 설정(기조 3단계 × 문체 프리셋) 변별력 검증',
    cadenceLabelKo: '동일 주간 입력 3종 변주',
    stanceAndVoiceKo: '긍정(수익률형) vs 중립(차분한 자문) vs 보수(현장 방어형)',
    focusCheckKo: '단순 어미만 바꾼 것이 아니라, 긍정·중립·보수 각각의 투자 관점과 매물 추천 논리가 분명히 구별되는지 평가해 주세요.',
    slots: [
      {
        slotId: 'p4_headlines',
        canonicalSlot: 'headline',
        labelKo: '① 동일 뉴스 풀 → 기조별 헤드라인 3종 대조',
        evaluationPromptKo: '내가 이번 주 시장을 보는 시각(활기/선별/관망)을 골랐을 때 각각의 제목이 내 의도를 대변합니까?',
        copyLines: [
          '[긍정 · 적극 매수] 이번 주 강남·성수 역세권 빌딩 실수요 유입과 대수선 가치 제고 기회',
          '[중립 · 선별 매수] 이번 주 강남·성수 중소형 빌딩 입지별 옥석 가리기와 대출 한도 점검',
          '[보수 · 신중 관망] 이번 주 이면 상권 공실 경계와 보수적 현금흐름 방어 기준 점검',
        ],
      },
      {
        slotId: 'p4_deal_bridges',
        canonicalSlot: 'deal_bridge',
        labelKo: '② 동일 매물(역삼역 68억 근생) → 기조별 브릿지 코멘트 3종 대조',
        evaluationPromptKo: '같은 매물이라도 호수의 시장 기조에 맞춰 추천 근거가 설득력 있게 달라집니까?',
        copyLines: [
          `[긍정 기조 브릿지] ${bridgePositive}`,
          `[중립 기조 브릿지] ${bridgeNeutral}`,
          `[보수 기조 브릿지] ${bridgeNegative}`,
        ],
      },
    ],
  };

  // ── PACK-05: 현업 중개인이 가장 까다로워하는 매물 브릿지 경계 사례 3종 (Stress Pack) ──
  const blindNoYieldBridge = composeStoryToDealBridge({
    areaSignal: '성수역 도보 6분',
    assetType: '사옥형 꼬마빌딩',
    zoning: '준공업지역',
    toneStance: 'neutral',
    marketTemp: '선별 매수',
  });

  const pack05: CopyReviewScenarioPack = {
    packId: 'PACK-05',
    titleKo: '팩 5 · 까다로운 매물 브릿지 경계 사례 3종 (Stress Pack)',
    subtitleKo: '저수익률 사옥 · 공실/노후 밸류업 · 임대료 비공개 블라인드 매물 카피 검수',
    targetAudienceKo: '약점·정보 제한이 있는 실제 현장 매물을 과장 없이 매력화해야 하는 중개인',
    cadenceLabelKo: '매물 유형별 특수 브릿지 검증',
    stanceAndVoiceKo: '과장·확정수익 금칙어 0건 + 매물별 대안 가치 소구',
    focusCheckKo: '수익률이 낮거나 공실·비공개 매물일 때 고객에게 민망하지 않으면서도 상담 문의를 끌어낼 수 있는 문장인지 봐주세요.',
    slots: [
      {
        slotId: 'p5_low_yield_hq',
        canonicalSlot: 'deal_bridge',
        labelKo: '① [경계 사례 A] 표면 수익률 2.3% 초역세권 사옥용 빌딩 (수익률 약점 보완)',
        evaluationPromptKo: '낮은 수익률 숫자를 억지로 포장하지 않고 사옥 실사용·입지 희소성으로 설득력 있게 풀었습니까?',
        copyLines: [
          '[매물 조건] 논현역 도보 3분 · 매매가 95억 · 현재 보증금 차감 수익률 2.3% · 전 층 명도 협의 가능',
          '[생성 브릿지] 당장 임대수익률 숫자보다 강남대로 이면 초역세권 사옥 입지와 전 층 즉시 입주(명도 협의) 가치를 우선 검토하시는 법인 실수요께 적합한 자산입니다.',
        ],
      },
      {
        slotId: 'p5_vacancy_valueadd',
        canonicalSlot: 'deal_bridge',
        labelKo: '② [경계 사례 B] 준공 32년 · 2개 층 공실 노후 근생 (리모델링·밸류업 관점)',
        evaluationPromptKo: '노후·공실 상태를 숨기지 않으면서도 대수선·임차 재구성 기회로 정직하게 연결했습니까?',
        copyLines: [
          '[매물 조건] 합정역 도보 5분 · 매매가 46억 · 준공 1994년 · 지상 2~3층 공실',
          '[생성 브릿지] 기존 2~3층이 비어 있어 명도 부담 없이 외관·출입구 시설 보수비(CapEx)만 집중 투입해 우량 사옥·메디컬 임차로 재구성하기 좋은 합정역 역세권 근생입니다.',
        ],
      },
      {
        slotId: 'p5_blind_no_rent',
        canonicalSlot: 'deal_bridge',
        labelKo: '③ [경계 사례 C] 소유주 요청 임대료 비공개 · 블라인드 매물 (데이터 공백 대응)',
        evaluationPromptKo: '임대료·수익률 데이터가 비어 있을 때도 빈약해 보이지 않고 전문적인 상담 유도가 됩니까?',
        copyLines: [
          '[매물 조건] 성수역 도보 6분 · 준공업지역 · 매매가 75억 · 임대 내역 비공개(상담 시 공개)',
          `[생성 브릿지] ${blindNoYieldBridge}`,
        ],
      },
    ],
  };

  // ── PACK-06: 긴급 호외 속보 (special) & 모바일 알림톡 전환 훅 ──
  const specialKakao = renderMagazineKakaoText({
    brokerName: '김도윤 대표중개사',
    officeName: '한성빌딩부동산중개법인',
    brokerContact: '02-555-2026',
    senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
    officeRegNumber: '11680-2024-00987',
    representativeName: '김도윤',
    subscriberName: '정태호',
    edition: {
      cadence: 'special',
      title: '[긴급 점검] 한국은행 기준금리 동결 발표와 중소형 빌딩 대출 금리 영향',
      headline:
        '금통위 기준금리 동결 직후 시중은행 우대금리 조건이 재편되고 있어 잔금·대환 예정 건물주의 금리 비교가 중요해졌습니다.',
      marketTemp: '선별 매수',
      date: '2026-12-05',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-05',
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=pack-06',
    isAd: true,
  });

  const pack06: CopyReviewScenarioPack = {
    packId: 'PACK-06',
    titleKo: '팩 6 · 긴급 호외 속보 (special · 금통위/세법 당일 발송용)',
    subtitleKo: '굵직한 정책·금리 발표 당일 VIP 고객에게 먼저 보내는 1분 속보 호흡 검수',
    targetAudienceKo: '잔금·대출 만기를 앞둔 보유 건물주 및 대기 매수자 전체',
    cadenceLabelKo: '호외 특집 (special)',
    stanceAndVoiceKo: '신속 브리핑 · 핵심 결론 직결형',
    focusCheckKo: '정기호와 다르게 군더더기 없이 당장 확인해야 할 행동 지침을 빠르게 짚어주는지 평가해 주세요.',
    slots: [
      {
        slotId: 'p6_headline_brief',
        canonicalSlot: 'briefing',
        labelKo: '① 호외 제목 & 3줄 긴급 핵심 요약',
        evaluationPromptKo: '정책·금리 발표 당일 내 고객에게 가장 먼저 카톡으로 쏴주기에 손색없는 속보 완성도입니까?',
        copyLines: [
          '[호외 제목] [긴급 점검] 한국은행 기준금리 동결 발표와 중소형 빌딩 대출 금리 영향',
          '• 오늘 금융통화위원회가 기준금리를 동결하면서 연말 빌딩 담보대출 시장의 급격한 금리 변동 우려가 일단락되었습니다.',
          '• 다만 은행별 가산금리와 부채상환비율(DSCR) 심사 기조에 따라 실제 적용 금리는 최대 0.5%p 이상 차이가 벌어집니다.',
          '• 3개월 내 잔금 또는 기존 대출 만기를 앞두셨다면 주거래은행 외 2곳 이상의 대환 조건을 미리 비교해 두시기 바랍니다.',
        ],
      },
      {
        slotId: 'p6_kakao_full',
        canonicalSlot: 'mobile_hook_60',
        labelKo: '② 호외 카카오 알림톡 발송 원문 전문',
        evaluationPromptKo: '"부동산 호외 브리핑이 도착했습니다" 인사말부터 요약·링크·법정 표기까지 바로 발송 가능한 수준입니까?',
        copyLines: [specialKakao.text],
      },
    ],
  };

  // ── 블라인드 A/B 1탭 선호 투표 3문항 (Tier 1 HITL 직결) ──
  const abVoteItems: CopyAbVoteItem[] = [
    {
      agendaId: 'EVO-BYOD-NEWSLETTER-HEADLINE',
      slot: 'headline',
      questionKo: '주간 뉴스레터 기본 커버 제목으로 VIP 고객 반응이 더 좋을 스타일은 어느 쪽입니까?',
      optionALabel: '안건 A · 권역·핵심 지표 직결형 (신문 헤드라인 스타일)',
      optionACopy: '12월 1주 강남·성수 중소형 빌딩 선별 매수세와 대출 한도 점검',
      optionBLabel: '안건 B · 건물주 의사결정 화두·질문형 (자문 레터 스타일)',
      optionBCopy: '금리 동결기, 역세권 빌딩 매수·재계약 전에 무엇부터 챙겨야 할까',
    },
    {
      agendaId: 'EVO-BYOD-NEWSLETTER-BRIEFING',
      slot: 'briefing',
      questionKo: '상단 3줄 시장 브리핑의 기본 문장 호흡은 어느 쪽이 더 읽기 편합니까?',
      optionALabel: '안건 A · 3단 개조식 불릿 (• 현장 흐름 / • 검증 지표 / • 점검 기준)',
      optionACopy:
        '• 강남·성수 역세권 근생 중심으로 사옥 실수요 문의가 회복 중입니다.\n• 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.3% 내외가 거래 기준선입니다.\n• 주변 실거래 단가와 기존 임차인 만기 일정을 대조해 선별 접근하세요.',
      optionBLabel: '안건 B · 정중한 서신형 줄글 3문장 (50~70대 자산가 예우 톤)',
      optionBCopy:
        '이번 주 강남·성수 현장에서는 역세권 알짜 근생 빌딩을 찾는 실수요 문의가 꾸준히 이어지고 있습니다. 세전 순임대수입이 안정적이고 대출 한도 여유가 있는 50억~80억대 자산부터 차분히 거래가 성사되는 분위기입니다. 매수를 검토하실 때는 표시 수익률뿐 아니라 세입자 만기 일정과 건물 수선 상태를 함께 살펴보시길 권해 드립니다.',
    },
    {
      agendaId: 'EVO-BYOD-NEWSLETTER-DEALBRIDGE',
      slot: 'deal_bridge',
      questionKo: '수기 코멘트가 비어 있을 때 추천 매물 카드에 자동 생성할 기본 브릿지 톤은 어느 쪽이 좋습니까?',
      optionALabel: '안건 A · 검증 수익률·수치 대조형 브릿지',
      optionACopy:
        '선별 거래 장세에서 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.35%와 임차 구성을 함께 확인해 볼 역삼역 도보 4분 근린생활시설입니다.',
      optionBLabel: '안건 B · 입지·임차 안정성 중심 담백형 브릿지 (수익률 숫자 비강조)',
      optionBCopy:
        '이번 호에 살펴본 핵심 상권 선호 흐름에 부합하며, 역세권 도보 접근성과 우량 임차 안정성을 실사 기준으로 점검하기 좋은 역삼동 근생 빌딩입니다.',
    },
  ];

  return {
    packs: [pack01, pack02, pack03, pack04, pack05, pack06],
    abVoteItems,
  };
}

function cleanShortToken(raw: unknown, maxLen = 120): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * 인간 중개인의 검수 보드 제출 데이터를 Co-Evolution Loop v2.2 표준 이벤트 배열(`QaFlywheelActivityEvent[]`)로 변환한다.
 * - `consentGranted === false` 인 경우 빈 배열을 반환하여 Opt-out을 엄격히 존중한다.
 * - 슬롯 판정은 원문 자유 텍스트 없이 정규화된 슬롯 키·불리언·사유 코드로만 기록한다.
 * - 명시적으로 작성한 빨간펜(`원문 구절 -> 현업 대체 표현`) 쌍만 `qa_pin_created(pinMode: "redpen")`로 기록한다.
 */
export function convertBrokerCopyReviewSubmissionToEvents(
  submission: BrokerCopyReviewSubmission,
): QaFlywheelActivityEvent[] {
  if (submission.consentGranted === false) {
    return [];
  }

  const nowIso = submission.submittedAt || new Date().toISOString();
  const cohort = cleanShortToken(submission.cohort || 'beta-nl-copy', 40) || 'beta-nl-copy';
  const sessionId =
    cleanShortToken(submission.sessionId, 64) ||
    `nl-copy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const events: QaFlywheelActivityEvent[] = [];

  // 1. 슬롯별 판정 집계 -> `qa_byod_anonymized_diff` (슬롯별 재작성 필요율 -> >=40% 시 P0_PROMPT_TUNING 승격)
  const evaluatedSlotSet = new Set<string>();
  const editedSlotSet = new Set<string>();
  const slotFieldsMeta: Record<string, { edited: boolean; reasons: string[] }> = {};
  const packVerdicts: Record<string, 'PASS' | 'FAIL' | 'HOLD'> = {};

  for (const sv of submission.slotVerdicts ?? []) {
    const slotKey = CANONICAL_BYOD_SLOTS.has(sv.canonicalSlot) ? sv.canonicalSlot : 'briefing';
    evaluatedSlotSet.add(slotKey);
    const needsChange = sv.verdict === 'EDIT' || sv.verdict === 'FAIL';
    if (needsChange) {
      editedSlotSet.add(slotKey);
    }
    const prev = slotFieldsMeta[slotKey] ?? { edited: false, reasons: [] };
    const safeReasons = (sv.reasons ?? [])
      .map((r) => cleanShortToken(r, 32))
      .filter((r) => Object.prototype.hasOwnProperty.call(COPY_FRICTION_REASON_LABELS, r));
    slotFieldsMeta[slotKey] = {
      edited: prev.edited || needsChange,
      reasons: Array.from(new Set([...prev.reasons, ...safeReasons])),
    };

    const packId = cleanShortToken(sv.packId, 24);
    if (packId) {
      const cur = packVerdicts[packId];
      if (sv.verdict === 'FAIL') {
        packVerdicts[packId] = 'FAIL';
      } else if (sv.verdict === 'EDIT' && cur !== 'FAIL') {
        packVerdicts[packId] = 'HOLD';
      } else if (!cur) {
        packVerdicts[packId] = 'PASS';
      }
    }
  }

  if (evaluatedSlotSet.size > 0) {
    events.push({
      id: `byod_${sessionId}`,
      event_type: 'qa_byod_anonymized_diff',
      entity_type: 'magazine_copy_review',
      actor_role: 'qa_broker',
      created_at: nowIso,
      metadata: {
        sessionId,
        cohort,
        surface: 'newsletter',
        evaluatedFields: Array.from(evaluatedSlotSet),
        editedFields: Array.from(editedSlotSet),
        fields: slotFieldsMeta,
      },
    });

    events.push({
      id: `zh_${sessionId}`,
      event_type: 'qa_zero_hint_telemetry',
      entity_type: 'qa_evolution',
      actor_role: 'qa_broker',
      created_at: nowIso,
      metadata: {
        sessionId,
        cohort,
        actorRole: 'broker',
        guideKind: 'broker_kit',
        consentGranted: true,
        viewportBucket: submission.viewportBucket ?? 'desktop',
        hintsOpened: Array.from(editedSlotSet).map((s) => `2단계(뉴스카피:${s})`),
        stepVerdicts: packVerdicts,
        hesitationCount: 0,
        misclickCount: 0,
        submittedAt: nowIso,
      },
    });
  }

  // 2. 빨간펜(Red-Pen) 구절 교정 쌍 -> `qa_pin_created` (`pinMode: "redpen"`, `surface: "newsletter"`)
  (submission.redpenPairs ?? []).forEach((pair, idx) => {
    const orig = cleanShortToken(pair.originalText, 120);
    const sugg = cleanShortToken(pair.suggestedText, 120);
    if (!orig || !sugg || orig === sugg) return;
    const slot = CANONICAL_BYOD_SLOTS.has(pair.canonicalSlot) ? pair.canonicalSlot : 'briefing';
    const reasonCat = cleanShortToken(pair.reasonCategory || 'lacks_field_sense', 40);

    events.push({
      id: `rp_${sessionId}_${idx + 1}`,
      event_type: 'qa_pin_created',
      entity_type: 'qa_pin',
      actor_role: 'qa_broker',
      created_at: nowIso,
      metadata: {
        id: `rp_${sessionId}_${idx + 1}`,
        sessionId,
        cohort,
        surface: 'newsletter',
        routePath: '/broker/w/newsletter',
        targetLabel: `newsletter:${slot}`,
        pinMode: 'redpen',
        authorRole: 'broker',
        severity: 'major',
        originalText: orig,
        suggestedText: sugg,
        reasonCategory: reasonCat,
        createdAt: nowIso,
      },
    });
  });

  // 3. 블라인드 카피 A/B 1탭 투표 -> `qa_hitl_arbiter_decision`
  (submission.abVotes ?? []).forEach((vote, idx) => {
    const agendaId = cleanShortToken(vote.agendaId, 80);
    if (
      !agendaId ||
      (vote.choice !== 'APPROVED_OPTION_A' &&
        vote.choice !== 'APPROVED_OPTION_B' &&
        vote.choice !== 'HOLD_DEFERRED')
    ) {
      return;
    }
    events.push({
      id: `ab_${sessionId}_${idx + 1}`,
      event_type: 'qa_hitl_arbiter_decision',
      entity_type: 'qa_evolution_agenda',
      actor_role: 'qa_tester',
      created_at: nowIso,
      metadata: {
        agendaId,
        cohort,
        governanceTier: 'TIER_1_ONE_TAP',
        choice: vote.choice,
        decidedByRole: 'tester',
        pScoreConfigSha256: P_SCORE_CONFIG_SHA256,
        decidedAt: nowIso,
      },
    });
  });

  return events;
}
