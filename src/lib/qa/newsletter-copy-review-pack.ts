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
  applyReaderGlossary,
  buildMobileLead60CharHook,
  glossStandardReaderCopy,
} from '@/domain/magazine/editorial-copy-contract';
import {
  measureMobileSubjectFit,
  renderMagazineEmail,
  renderMagazineKakaoText,
} from '@/domain/magazine/email-template';
import { humanizeBuyerCopy } from '@/domain/magazine/issue-clustering';
import { buildMonthlyDashboard } from '@/domain/magazine/monthly-dashboard';
import { buildDefaultMonthlyGraphicPair } from '@/domain/magazine/monthly-stats-hydration';
import { buildSegmentTailoredPromptAndReply } from '@/domain/magazine/personalized-insert';
import { resolveToneDecision } from '@/domain/magazine/tone-signal-engine';
import { formatReaderMarketStatusLabel } from '@/domain/magazine/types';
import type { NewsletterByodSlotKey } from '@/lib/magazine/edition-save';
import { buildNewsletterKakaoGreeting } from '@/lib/magazine/kakao-greeting';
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
      channelLabel: '[C1 시세·거래] 부동산·빌딩 (한국경제)',
      title: '강남·성수 역세권 근생 빌딩 실수요 거래량 완만한 회복',
      brief:
        '강남·성수 50억~100억대 근생 빌딩을 중심으로 사옥 겸용 실수요 문의가 전달보다 늘어났습니다. 매수 검토 시 기존 임차인의 잔여 만기와 임대료 현실화 여지를 함께 확인하시면 유리합니다.',
    },
    {
      channelLabel: '[C2 금리·대출 · 필수] 경제·금리 (매일경제)',
      title: '한은 기준금리 3.25% 동결 속 담보대출 우대금리 차별화',
      brief: glossStandardReaderCopy(
        '한국은행 기준금리 동결 이후 은행권 우량 담보대출 금리가 차주 신용과 LTV에 따라 분화되고 있습니다. 잔금 전 은행별 DSCR 심사 기준과 이자 부담을 미리 비교해 현금흐름 여유를 확보해야 합니다.',
      ),
    },
    {
      channelLabel: '[C3 공실·상권 · 반대신호(V-53)] 상권·트렌드 (서울경제)',
      title: '이면 노후 상가 공실 장기화 주의 vs 역세권 메디컬 임차 집중',
      brief:
        '병의원·약국 업종이 역세권 코너 건물 1~3층에 집중되는 반면, 유동인구가 적은 이면 상가는 임대료 정체와 공실 부담(임대 가능 면적 기준)이 남아 있습니다. 승강기 유무와 1층 가시성, 실제 월세 수납 내역을 반드시 확인하세요.',
    },
    {
      channelLabel: '[C8 세제·승계] 절세·상속 (조선비즈)',
      title: '상업용 꼬마빌딩 증여·상속 사후 감정평가 기준 사전 점검 필수',
      brief:
        '2026년 6월 대법원 판례 이후 시가·기준시가 차이가 큰 수익형 빌딩(차이 5억원 이상 또는 10% 이상)은 과세관청 사후 감정평가 대상이 될 수 있습니다. 계약 전 개인·법인 명의 유불리와 과거 대수선 공사비 증빙을 미리 챙기시는 것이 안전합니다.',
    },
    {
      channelLabel: '[쉬어가기] 문화·공간 (헤럴드경제)',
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
    editionContext: { toneStance: 'neutral', marketTemp: '선별 거래', formatMode: 'standard' },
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
    editionContext: { toneStance: 'neutral', marketTemp: '선별 거래', formatMode: 'standard' },
  });

  const stdBriefing = glossStandardReaderCopy(
    [
      '• 금리 동결 이후 강남·성수 역세권 근생 빌딩을 중심으로 사옥·임대 겸용 실수요 문의가 회복되고 있습니다.',
      '• NOI 기준 Cap Rate 4.3% 내외와 LTV 한도 충족 여부가 실제 거래 성사를 가르고 있습니다.',
      '• 추격 매수보다 주변 실거래 단가와 기존 임차인 만기 일정을 대조해 선별 접근하시기 바랍니다.',
    ].join('\n'),
  );

  const readerLabelPositive = formatReaderMarketStatusLabel('적극 매수'); // '거래 활발'
  const readerLabelNeutral = formatReaderMarketStatusLabel('선별 매수'); // '선별 거래'
  const readerLabelNegative = formatReaderMarketStatusLabel('관망'); // '보합·관망'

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
      issueSerialNumber: 12,
      showMarketTempBadge: true,
      title: '12월 1주 강남·성수 중소형 빌딩 선별 거래와 대출 조건 점검',
      headline: stdBriefing,
      marketTemp: readerLabelNeutral,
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

  const stdSubjectFit = measureMobileSubjectFit('[자문 제12호] 강남·성수 빌딩 선별 거래 점검');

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
      title: '[자문 제12호] 12월 1주 강남·성수 중소형 빌딩 선별 거래와 대출 조건 점검',
      headline: stdBriefing,
      marketTemp: readerLabelNeutral,
      date: '2026-12-05',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-05',
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=pack-01',
    isAd: true,
  });

  const vipKakaoQuickShare = buildNewsletterKakaoGreeting({
    headline: '[자문 제12호] 강남·성수 역세권 근생 선별 거래 흐름과 사후 감정평가 점검',
    briefingBody: stdBriefing,
    publicUrl: 'https://credeal.kr/m/hanseong-261205',
    brokerName: '김도윤 대표중개사',
    brokerOffice: '한성빌딩부동산중개법인',
    brokerPhone: '02-555-2026',
    cadence: 'weekly',
    honorificPreset: 'ceo',
    recipientName: '이현우',
  });

  const purposePrompts = {
    rental: buildSegmentTailoredPromptAndReply({ tier: 'tier1_individual_30_100', purpose: 'rental_income' }),
    selfUse: buildSegmentTailoredPromptAndReply({ tier: 'tier2_corp_100_500', purpose: 'self_use' }),
  };

  // ── PACK-01: 주간 표준호 (8대 요소 전체 · WP-M1~M7 기준 반영) ──
  const pack01: CopyReviewScenarioPack = {
    packId: 'PACK-01',
    titleKo: '팩 1 · 주간 표준호 (4050 매수 대기자 · 선별 거래 · [자문 제12호])',
    subtitleKo: '가장 많이 발송되는 주간 기본형 — 중립 시장 라벨 · C1~C8 · 반대 신호 보존 · VIP 카톡팩 포함 검수',
    targetAudienceKo: '강남·성수 50~100억대 첫 빌딩·사옥 검토 매수자 (40~50대)',
    cadenceLabelKo: '주간 정기호 (weekly · standard)',
    stanceAndVoiceKo: `기본 중립(${readerLabelNeutral}) · 차분한 자산관리 자문(calm_advisor)`,
    focusCheckKo: '전문용어 첫 등장 한글 병기, 과장 은유 23종 0건, 5대 이슈 중 반대 신호(V-53) 보존 및 매수 목적별 회신 문구 자연스러움을 확인해 주세요.',
    slots: [
      {
        slotId: 'p1_headline',
        canonicalSlot: 'headline',
        labelKo: '① 커버 헤드라인 & [자문 제N호] 28자 모바일 노출 검증',
        evaluationPromptKo: '고객이 카톡·메일에서 28자 이내 핵심만 보고도 열어볼 만큼 권역·핵심 변수가 선명하며 금지 은유가 없습니까?',
        copyLines: [
          `[이메일 제목 · ${stdSubjectFit.length}자 / 28자 기준 fit=${stdSubjectFit.fitsFirstLine ? 'OK' : 'LONG'}] ${stdEmail.subject}`,
          '[부제] 금리 동결기, 역세권 근생·사옥 매수자가 잔금 전 먼저 따져봐야 할 3가지 기준',
          `[독자 시장 상태 배지 (명시 Opt-in 시)] ${readerLabelNeutral}`,
        ],
      },
      {
        slotId: 'p1_briefing',
        canonicalSlot: 'briefing',
        labelKo: '② 3줄 핵심 시장 브리핑 (ai_briefing)',
        evaluationPromptKo: '[1행 현장 흐름 → 2행 검증 지표 → 3행 행동 기준] 구조와 AI 문체 표지 배제(M-01~M-14)가 현업 중개사처럼 자연스럽습니까?',
        copyLines: stdBriefing.split('\n'),
      },
      {
        slotId: 'p1_issues',
        canonicalSlot: 'unit_issue_brief',
        labelKo: '③ C1~C8 분류 단위 이슈 카드 5선 (필수 소식 고정 + 반대 신호 보존)',
        evaluationPromptKo: '금리 필수 소식이 1~2번에 유지되고, 낙관 기사 틈에도 이면 상권 공실(반대 신호)이 균형 있게 실려 있습니까?',
        copyLines: rawFiveIssues.map(
          (it, idx) => `[카드 0${idx + 1} · ${it.channelLabel}] ${it.title}\n   └ ${it.brief}`,
        ),
      },
      {
        slotId: 'p1_field_note',
        canonicalSlot: 'field_note',
        labelKo: '④ 중개사 현장 노트 (사실·수치 근거 기반 Q&A)',
        evaluationPromptKo: '금지 은유 23종이나 무증빙 1인칭 취재 가장(T15) 없이 현장감이 살아 있습니까?',
        copyLines: [
          'Q. 이번 주 현장을 한 문장으로 요약하면? → "역세권 코너는 호가가 유지되고, 이면 노후 상가는 거래가 조정이 이어집니다."',
          '• 매수자 반응: 대출 한도(담보인정비율)가 나오는 50억~70억대 사옥 겸용 물건에는 법인 실수요자가 빠르게 움직입니다.',
          '• 매도자 반응: 임대수익이 안정적인 건물주는 호가를 유지하나, 공실이 생긴 보유자는 협상에 열려 있습니다.',
          '• 중개사 한마디: 표시 수익률 숫자만 보지 마시고 기존 세입자 만기 일정과 외관 수선비 여유를 함께 보셔야 실패가 없습니다.',
        ],
      },
      {
        slotId: 'p1_deals',
        canonicalSlot: 'deal_bridge',
        labelKo: '⑤ 추천 매물 브릿지 코멘트 (2선 · 기조 단정 앞머리 배제)',
        evaluationPromptKo: '근거 없는 단정 앞머리 없이 이번 호 시장 흐름과 매물 검증 지표(NOI·임차 구성)가 자연스럽게 이어집니까?',
        copyLines: [
          `[매물 1] 역삼역 도보 4분 코너 근생 (강남구 역삼동 · 68억)\n   └ ${dealCore.investmentPoint}`,
          `[매물 2] 교대역 도보 5분 메디컬 근생 (서초구 서초동 · 82억)\n   └ ${dealMedical.investmentPoint}`,
        ],
      },
      {
        slotId: 'p1_tax_poll',
        canonicalSlot: 'tax_poll_extra',
        labelKo: '⑥ 2026 세무·여신 클리닉 & 4대 매수 목적별 서류 회신 안내',
        evaluationPromptKo: '토지거래허가구역 LTV 40%, 2026.06 사후 감정평가(5억/10%), 2026.05 상임법 관리비 공개 및 목적별 1:1 회신 문구가 설득력 있습니까?',
        copyLines: [
          '[2026 세무·여신 클리닉 (?target=buyer/seller 모두 노출)]',
          '  • 토지거래허가구역 지정 지역 내 신규 취급 시 대출 담보인정비율(LTV) 최대 40% 제한 및 복합건물 주택분 법인 취득세 12~13.4% 중과 여부를 사전 확인해야 합니다.',
          '  • 2026년 6월 대법원 판례에 따라 시가·기준시가 차액 5억원 이상(또는 10%+) 자산은 사후 감정평가 대상이 될 수 있으며, 2026년 5월 시행 상임법 §19조의2 관리비 내역 공개 의무도 계약 전 점검 대상입니다. (일반 정보이며 세무 자문이 아닙니다.)',
          `[매수 목적별 단일 확인 서류 회신 — 임대소득형(Tier 1)] ${purposePrompts.rental.replyPrompt}`,
          `[매수 목적별 단일 확인 서류 회신 — 사옥실사용(Tier 2)] ${purposePrompts.selfUse.replyPrompt}`,
          '[독자 투표] 내년 상반기 빌딩 시장, 가장 먼저 점검하고 싶은 주제는? ① 50억~100억 역세권 실수요 매물 ② 임대차 재계약·수선 ③ 증여·사후 감정평가 대비',
        ],
      },
      {
        slotId: 'p1_delivery',
        canonicalSlot: 'mobile_hook_60',
        labelKo: '⑦ 1:1 VIP 카톡 복붙팩 · 알림톡 · 이메일(주기 하향 안내 포함)',
        evaluationPromptKo: 'VIP 1:1 카톡 인사말(호칭+/m/ 단축링크)부터 이메일 수신거부(완전 해지 vs 월 1회만 받기)까지 군더더기가 없습니까?',
        copyLines: [
          `[1:1 VIP 카톡 복붙팩 (ceo 프리셋 + /m/ 단축링크)]\n${vipKakaoQuickShare}`,
          `[모바일 첫 60자 훅] ${buildMobileLead60CharHook({ headline: '12월 1주 강남·성수 중소형 빌딩 선별 거래와 대출 조건 점검', briefing: stdBriefing })}`,
          `[이메일 제목] ${stdEmail.subject}`,
          '[이메일 수신설정] 완전 수신거부 또는 "월 1회 핵심 요약본만 받기" 주기 하향 선택 지원',
          `[카카오 브랜드메시지 전문]\n${stdKakao.text}`,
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
    editionContext: { toneStance: 'neutral', marketTemp: '선별 거래', formatMode: 'simple' },
  });

  const simpleBriefing = applyReaderGlossary(humanizeBuyerCopy(stdBriefing), 'simple');
  const pack02: CopyReviewScenarioPack = {
    packId: 'PACK-02',
    titleKo: '팩 2 · 6070 건물주 PB 3칸 자문체 & 간편판 (pb_advisory_6070 · simple)',
    subtitleKo: '영문 약어·전월 대비·과장 은어 0건 — [무슨 일 / 매수자에게는 / 확인할 것] 3칸 구조 & 큰 글씨(16→20px) 검수',
    targetAudienceKo: '상가·근생 빌딩 보유 60~70대 자산가 (30~100억 Tier 1 · 큰 글씨 모바일 & 1p 인쇄 브리프)',
    cadenceLabelKo: '주간 간편호 (weekly · simple · pb_advisory_6070)',
    stanceAndVoiceKo: `${readerLabelNeutral} · 정중하고 명료한 PB 자문 서신체`,
    focusCheckKo: '① 영문 약어와 금지 수식어·전월 대비를 우리말로 풀었을 때 품격이 유지되는지, ② [무슨 일→매수자에게는→확인할 것] 3칸 호흡이 편한지 봐주세요.',
    slots: [
      {
        slotId: 'p2_headline',
        canonicalSlot: 'headline',
        labelKo: '① 간편판 커버 헤드라인 & [글자 크게 보기 +] 뷰어 안내',
        evaluationPromptKo: '어르신 건물주가 한눈에 이해할 수 있으면서도 자산관리 소식지의 품격이 느껴집니까?',
        copyLines: [
          `[제목] ${applyReaderGlossary(humanizeBuyerCopy('역세권 우량 상가빌딩 실수요 문의와 임대차·대출 점검 포인트'), 'simple')}`,
          '[모바일 시니어 가독성] 웹 상단 [글자 크게 보기 +] (16→18→20px) + VIP 고객 1페이지 인쇄용 진단 브리프 연계',
        ],
      },
      {
        slotId: 'p2_briefing',
        canonicalSlot: 'briefing',
        labelKo: '② 간편판 3줄 요약 브리핑 (영문 약어 · "전월 대비" 0건)',
        evaluationPromptKo: '"세전 순임대수입", "대출 한도", "전달보다" 등 순한글 표현이 6070 건물주에게 자연스럽게 읽힙니까?',
        copyLines: simpleBriefing.split('\n'),
      },
      {
        slotId: 'p2_issues',
        canonicalSlot: 'unit_issue_brief',
        labelKo: '③ PB 3칸 자문 구조 ([무슨 일 / 매수자에게는 / 확인할 것]) 카드 3선',
        evaluationPromptKo: '사실과 원화 환산(예: 50억 대출 시 연 1,250만 원), 구체적 확인 대상(은행·세무사·수납표) 3칸 구분이 명쾌합니까?',
        copyLines: [
          '[카드 01 · 기준금리 (한국은행)]\n  • 무슨 일: 한국은행이 기준금리를 연 3.25%로 유지했습니다.\n  • 매수자에게는: 시중은행 대출금리가 0.25%p 움직일 때 50억 원을 빌리면 한 해 이자가 약 1,250만 원 달라집니다.\n  • 확인할 것: 잔금이나 갈아타기를 앞두셨다면 거래 은행과 타 은행 두 곳의 현재 금리와 한도를 비교해 보십시오.',
          ...rawFiveIssues.slice(0, 2).map(
            (it, idx) =>
              `[카드 0${idx + 2} · ${it.channelLabel}]\n  • 무슨 일: ${applyReaderGlossary(humanizeBuyerCopy(it.title), 'simple')}\n  • 매수자에게는: ${applyReaderGlossary(humanizeBuyerCopy(it.brief), 'simple')}`,
          ),
        ],
      },
      {
        slotId: 'p2_field_note',
        canonicalSlot: 'field_note',
        labelKo: '④ 중개사의 이번 주 한마디 (단일 큰 글씨 인용 카드)',
        evaluationPromptKo: '대표중개사의 짧은 인사 겸 한마디 카드가 과장 없이 신뢰를 줍니까?',
        copyLines: [
          '"요즘 현장에서는 지하철역 가까운 우량 상가빌딩의 세입자 구성과 월세 수납 안정성을 가장 먼저 살펴보십니다. 보유 건물의 재계약 조건이나 주변 실거래 시세가 궁금하시면 언제든 편히 전화 주시기 바랍니다."',
        ],
      },
      {
        slotId: 'p2_deals',
        canonicalSlot: 'deal_bridge',
        labelKo: '⑤ 간편판 추천 매물 브릿지 & 1p 비공개 진단 브리프 연결',
        evaluationPromptKo: '괄호 영문 표기 없이도 매물 수익성과 [1페이지 인쇄용 진단 브리프] 안내가 정중하게 읽힙니까?',
        copyLines: [
          `[추천 매물] 역삼역 도보 4분 코너 근생 (강남구 역삼동 · 68억)\n   └ ${applyReaderGlossary(simpleDealBridge.investmentPoint, 'simple')}`,
          '[말미 비압박 안내] 검토 중인 지번이 있으시면 세입자 월세 수납표 기준으로 1페이지 약식 진단표를 정리해 드립니다.',
        ],
      },
    ],
  };

  // ── PACK-03: 월간 데이터 심층 리포트 (통계 차트 · HTML 표 · 톤 불변 점검표) ──
  const monthlyCharts = buildDefaultMonthlyGraphicPair('gbd', 'molit_bok');
  const monthlyDashboard = buildMonthlyDashboard({
    flowSummary:
      '12월 강남·서초 상업용 빌딩 시장은 금리 고점 부담이 남은 가운데 핵심 역세권 사옥·메디컬 중심의 선별 거래가 이어졌습니다.',
    rowsByCategory: {
      C1: { status: '엇갈림', summaryText: '300억 이상 증가 vs 100~300억 관망 (해제·지분·보류 별도 분리)', metricValue: '890건' },
      C2: { status: '부담 커짐', summaryText: '기업대출(BECBLA02)과 전체 신규대출(BECBLA01) 분리 표기', metricValue: '연 4.6%' },
      C3: { status: '부담 줄어듦', summaryText: '강남권 오피스 공실률(임대 가능 면적 기준) 2%대 후반 방어', metricValue: '2.8%' },
      C8: { status: '지켜볼 것', summaryText: '2026.06 사후 감정평가 및 상임법 §19의2 관리비 공개 적용', metricValue: '5억/10%' },
    },
    upcomingSchedule: [
      { id: 'sch-1', title: '한국은행 금융통화위원회 통화정책방향 회의', dateYmd: '2026-12-18', certainty: 'confirmed', org: '한국은행' },
      { id: 'sch-2', title: '상가임대차법 관리비 공개 표준서식 안내', dateYmd: '2026-12-29', certainty: 'expected', org: '국토교통부' },
    ],
  });

  const pack03: CopyReviewScenarioPack = {
    packId: 'PACK-03',
    titleKo: '팩 3 · 월간 권역 통계 리포트 (법인 대표 · Tier 2 · HTML 표 & 톤 불변 점검표)',
    subtitleKo: '국토부 예산대별(30~500억) 자체 집계 · ECOS BECBLA01/02 분리 · 30일 신고 시차 주의문 · 전 분류 점검표 검수',
    targetAudienceKo: '사옥 매입 검토 법인 대표 및 100억~500억대 빌딩 보유자 (Tier 2)',
    cadenceLabelKo: '월간 정기호 (monthly · standard)',
    stanceAndVoiceKo: `${readerLabelNeutral} · 데이터·모집단·스냅샷 근거 중심`,
    focusCheckKo: '차트 아래 HTML 표(confirmed_zero vs 결측 구분)·30일 신고 시차 주의문·전 분류 점검표가 법인 의사결정에 실용적인지 확인해 주세요.',
    slots: [
      {
        slotId: 'p3_headline',
        canonicalSlot: 'headline',
        labelKo: '① 월간호 커버 헤드라인 & 영업일 마감 스냅샷(18:00 KST)',
        evaluationPromptKo: '주간 소식지와 구별되는 월간 자산관리 리포트다운 무게감이 있습니까?',
        copyLines: [
          '[제목] 12월 강남·서초 상업용 빌딩 월간 실거래 및 공실·금리 분석 리포트',
          '[부제] 영업일 18:00 마감 스냅샷 고정 · 100억~500억 법인 사옥 매수 구간 및 ECOS 금리 분리 점검',
        ],
      },
      {
        slotId: 'p3_charts',
        canonicalSlot: 'chart_note',
        labelKo: '② 월간 핵심 통계 차트 2선 · HTML 표 병기 & 30일 시차 주의문',
        evaluationPromptKo: '이미지 차단 환경에서도 차트 하단 HTML 수치표·30일 신고 시차 주의문·해설 노트가 명료하게 읽힙니까?',
        copyLines: [
          ...monthlyCharts.map(
            (ch, idx) =>
              `[통계 차트 0${idx + 1}] ${ch.title} (${ch.highlightMetric.label}: ${ch.highlightMetric.value} · ${ch.highlightMetric.deltaText})\n   └ [해석 노트] ${
                idx === 0
                  ? '전월 대비 강남권 중소형 빌딩 실거래 단가가 하방 경직성을 보이며 역세권 코너 자산 위주로 선별 체결이 이어집니다.'
                  : '예금은행 기업대출 금리(BECBLA02)와 전체 신규취급액 대출금리(BECBLA01)를 분리 확인해 순영업소득(NOI) 방어력을 따져야 합니다.'
              }\n   └ [매수자 시사점] ${ch.buyerImplication}\n   └ [하단 HTML 표 & 주의] 해제·지분제외 건수 분리 표기 | 주의: 최근 달은 실거래 신고 기한(계약 후 30일) 전이라 추후 건수가 늘어날 수 있습니다.`,
          ),
          '[톤 불변 전 분류 점검표 (MonthlyDashboard · @media print 지원)]',
          ...monthlyDashboard.checklistRows.slice(0, 4).map(
            (r) => `  • ${r.categoryLabel}: [${r.status}] ${r.metricValue ? `(${r.metricValue}) ` : ''}${r.summaryText}`,
          ),
        ],
      },
      {
        slotId: 'p3_briefing',
        canonicalSlot: 'briefing',
        labelKo: '③ 월간 종합 3줄 브리핑',
        evaluationPromptKo: '한 달간의 거래량·공실·금리 흐름을 압축한 요약으로 손색이 없습니까?',
        copyLines: [
          '• 11~12월 강남·서초 권역은 급매 소진 이후 우량 사옥·메디컬 빌딩 중심의 선별 거래 장세가 정착되었습니다.',
          '• 한국은행 기준금리 동결 속에 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.0~4.5% 구간 자산이 거래의 중심축을 이룹니다.',
          '• 연초 매수·매각을 계획하신다면 최근 3개월 인근 실거래 단가와 2026.06 사후 감정평가 기준을 미리 대조해 두시기 바랍니다.',
        ],
      },
    ],
  };

  // ── PACK-04: 사실 고정형 거래 온도 & 기조 3종 대조 (WP-M4) ──
  const toneHoldDecision = resolveToneDecision({
    intent: 'positive',
    signals: [{ id: 'sig-rate-up', indicator: 'base_rate', direction: 'up', temp: 'cool', mustCarry: true }],
    hasFeaturedDeals: true,
    narrowScopeTitle: '강남 역세권 코너 근생 실수요 문의 동향',
  });

  const bridgePositive = composeStoryToDealBridge({
    areaSignal: '역삼역 도보 4분',
    assetType: '근린생활시설',
    noiCapRate: 4.35,
    toneStance: 'positive',
    marketTemp: readerLabelPositive,
  });
  const bridgeNeutral = composeStoryToDealBridge({
    areaSignal: '역삼역 도보 4분',
    assetType: '근린생활시설',
    noiCapRate: 4.35,
    toneStance: 'neutral',
    marketTemp: readerLabelNeutral,
  });
  const bridgeNegative = composeStoryToDealBridge({
    areaSignal: '역삼역 도보 4분',
    assetType: '근린생활시설',
    noiCapRate: 4.35,
    toneStance: 'negative',
    marketTemp: readerLabelNegative,
  });

  const pack04: CopyReviewScenarioPack = {
    packId: 'PACK-04',
    titleKo: '팩 4 · 사실 고정형 거래 온도 & 기조 3종 대조 (중립 기본값 · 안전 강등 · tone.ack)',
    subtitleKo: '수치 왜곡 없이 편집 관점(긍정/중립/보수) 전환 시 변별력 및 하락장 긍정 톤 안전 강등(V-66) 검증',
    targetAudienceKo: '중개사 설정(기조 3단계 × 객관 신호 혼합 비율) 변별력·신뢰성 검증',
    cadenceLabelKo: '동일 주간 입력 3종 변주 + 안전 강등 가드',
    stanceAndVoiceKo: `${readerLabelPositive} vs ${readerLabelNeutral}(기본) vs ${readerLabelNegative}`,
    focusCheckKo: '독자 라벨이 권유어 없이 객관적이며, 하락 신호만 있을 때 중립으로 자동 낮추고 tone.ack 서명을 요구하는 장치가 합리적인지 봐주세요.',
    slots: [
      {
        slotId: 'p4_headlines',
        canonicalSlot: 'headline',
        labelKo: '① 동일 뉴스 풀 → 기조별 헤드라인 3종 & 안전 강등(no_warm_signal) 안내',
        evaluationPromptKo: '독자에게 "적극 매수"처럼 떠미는 표현 없이 상태만 짚어주며, 기조 전환과 안전 가드가 자연스럽습니까?',
        copyLines: [
          `[긍정 관점 · 독자 라벨 '${readerLabelPositive}'] 이번 주 강남·성수 역세권 빌딩 실수요 유입과 대수선 가치 검토`,
          `[중립 관점(기본) · 독자 라벨 '${readerLabelNeutral}'] 이번 주 강남·성수 중소형 빌딩 입지별 옥석 가리기와 대출 한도 점검`,
          `[보수 관점 · 독자 라벨 '${readerLabelNegative}'] 이번 주 이면 상권 공실 경계와 보수적 현금흐름 방어 기준 점검`,
          `[안전 강등 시뮬레이션] 하락 신호(cool=1) 상태에서 긍정 선택 시 → applied='${toneHoldDecision.applied}', limitedBy='${toneHoldDecision.limitedBy}', gap=${toneHoldDecision.gap}, requiresAck=${toneHoldDecision.requiresAck} (대안 제목: "${toneHoldDecision.suggestedNarrowTitle ?? '범위 축소 권고'}")`,
        ],
      },
      {
        slotId: 'p4_deal_bridges',
        canonicalSlot: 'deal_bridge',
        labelKo: '② 동일 매물(역삼역 68억 근생) → 기조별 브릿지 코멘트 3종 대조',
        evaluationPromptKo: '기조 단정 앞머리("수요 회복 기조 속에서") 없이도 각 관점의 매물 체크포인트가 분명히 구별됩니까?',
        copyLines: [
          `[긍정 관점 브릿지] ${bridgePositive}`,
          `[중립 관점 브릿지] ${bridgeNeutral}`,
          `[보수 관점 브릿지] ${bridgeNegative}`,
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
    marketTemp: '선별 거래',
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
      marketTemp: '선별 거래',
      date: '2026-12-05',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-05',
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=pack-06',
    isAd: true,
  });

  const pack06: CopyReviewScenarioPack = {
    packId: 'PACK-06',
    titleKo: '팩 6 · 긴급 호외 속보 (special) & 무소식 주간 정직 고지(R-CAD-04)',
    subtitleKo: '굵직한 정책·금리 발표 당일 1분 속보 호흡 및 확정 소식 0건 주간 정직 안내 검수',
    targetAudienceKo: '잔금·대출 만기를 앞둔 보유 건물주 및 대기 매수자 전체',
    cadenceLabelKo: '호외 특집 (special) · 무소식 주간 템플릿',
    stanceAndVoiceKo: '신속 브리핑 · 원화 이자 환산(CV-A1) · 과장 0건',
    focusCheckKo: '금리 변동 시 실제 연 이자 차이 원화 환산이 명확하며, 변동 소식이 없는 주간에 억지 기사를 채우지 않는 고지가 믿음직합니까?',
    slots: [
      {
        slotId: 'p6_headline_brief',
        canonicalSlot: 'briefing',
        labelKo: '① 호외 제목 · 원화 환산 브리핑 · 무소식 주간 정직 고지',
        evaluationPromptKo: '정책·금리 발표 당일 고객에게 바로 보낼 속보 완성도와 소식 없는 주의 정직한 안내 문구가 만족스럽습니까?',
        copyLines: [
          '[호외 제목] [자문 호외] 한국은행 기준금리 변동과 50억 대출 연 이자 영향',
          '• 오늘 금융통화위원회가 기준금리를 0.25%p 조정하면서 50억 원 대출 기준 연간 이자 부담이 약 1,250만 원 달라지는 구간에 들어섰습니다.',
          '• 다만 은행별 가산금리와 부채상환비율(DSCR) 심사 기조에 따라 실제 적용 금리는 0.5%p 이상 차이가 벌어집니다.',
          '• 3개월 내 잔금 또는 만기를 앞두셨다면 주거래은행 외 2곳의 대환 조건을 비교해 두시기 바랍니다.',
          '[참고 · 확정 소식 0건 주간 정직 고지 (R-CAD-04)] "이번 주에는 매수 판단을 바꿀 확정 소식이 없었습니다. 다음 주 금통위 및 실거래 집계 일정을 안내해 드립니다."',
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
      questionKo: '주간 뉴스레터 [자문 제N호] 커버 제목으로 VIP 고객 반응이 더 좋을 스타일은 어느 쪽입니까?',
      optionALabel: '안건 A · 권역·핵심 지표 직결형 (신문 헤드라인 스타일 · 28자 이내)',
      optionACopy: '[자문 제12호] 강남·성수 빌딩 선별 거래와 대출 한도 점검',
      optionBLabel: '안건 B · 건물주 의사결정 화두·질문형 (PB 자문 레터 스타일)',
      optionBCopy: '[자문 제12호] 금리 동결기, 빌딩 매수·재계약 무엇부터 볼까',
    },
    {
      agendaId: 'EVO-BYOD-NEWSLETTER-BRIEFING',
      slot: 'briefing',
      questionKo: '상단 시장 브리핑 및 핵심 소식 구성으로 6070 고객에게 더 읽기 편한 형식은 어느 쪽입니까?',
      optionALabel: '안건 A · 3단 개조식 불릿 (• 현장 흐름 / • 검증 지표 / • 점검 기준)',
      optionACopy:
        '• 강남·성수 역세권 근생 중심으로 사옥 실수요 문의가 회복 중입니다.\n• 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.3% 내외가 거래 기준선입니다.\n• 주변 실거래 단가와 기존 임차인 만기 일정을 대조해 선별 접근하세요.',
      optionBLabel: '안건 B · PB 3칸 자문 구조 ([무슨 일 → 매수자에게는 → 확인할 것])',
      optionBCopy:
        '무슨 일: 이번 주 강남·성수 현장에서는 역세권 우량 근생 빌딩을 찾는 실수요 문의가 전달보다 늘었습니다. 매수자에게는: 세전 순임대수입과 대출 한도 여유가 있는 50억~80억대 자산부터 차분히 거래가 성사되는 흐름입니다. 확인할 것: 세입자 만기 일정과 건물 수선 상태를 수납표와 함께 비교해 보십시오.',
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
