/**
 * @file src/lib/qa/showcase-multi-critique-schema.ts
 * @description v6.0 3인 패널(기획자 2인 + 현업 중개인 1인) 산출물·카피 다면 품평 스키마,
 *   산출물별 5대 평가 축, 카피 블록 추출기 및 합의·이견(Broker Veto 포함) 집계 엔진.
 *
 * 순수 TypeScript 모듈 (클라이언트·서버·Vitest 공용).
 */

import {
  OUTPUT_SHOWCASE_SCENARIOS,
  type ShowcaseCategory,
  type ShowcaseLiveEntry,
  type ShowcaseScenarioUnion,
} from "@/lib/qa/output-showcase-scenarios";

export type TriadReviewerId = "planner1" | "planner2" | "broker";
export type ShowcaseVerdictStatus = "PASS" | "NEEDS_POLISH" | "FAIL";

export interface TriadReviewerProfile {
  id: TriadReviewerId;
  label: string;
  shortLabel: string;
  badgeEmoji: string;
  roleSubtitle: string;
  focusGuide: string;
  sessionId: string;
  storageKey: string;
  nameStorageKey: string;
  pinAuthorRole: "tester" | "broker";
  chipActiveClass: string;
  chipIdleClass: string;
}

export const TRIAD_REVIEWER_PROFILES: ReadonlyArray<TriadReviewerProfile> = [
  {
    id: "planner1",
    label: "기획자 1 (UX·카피)",
    shortLabel: "기획자 1",
    badgeEmoji: "✍️",
    roleSubtitle: "첫인상 후킹 · 문장 호흡 · 전환 동선 · 모바일/큰글씨 가독성",
    focusGuide:
      "매수자(갑) 입장에서 카톡·모바일로 받았을 때 클릭하고 싶은지, AI·번역투 문장이나 답답한 배치가 없는지 집중 평가해 주세요.",
    sessionId: "qa-showcase-v6-planner1",
    storageKey: "cre_qa_showcase_v6_planner1",
    nameStorageKey: "cre_qa_showcase_v6_name_planner1",
    pinAuthorRole: "tester",
    chipActiveClass: "border-indigo-700 bg-indigo-700 text-white",
    chipIdleClass:
      "border-indigo-200 bg-indigo-50 text-indigo-950 hover:bg-indigo-100",
  },
  {
    id: "planner2",
    label: "기획자 2 (데이터·정합성)",
    shortLabel: "기획자 2",
    badgeEmoji: "📐",
    roleSubtitle: "수익률 산식·출처 정직성 · 블라인드 보호 수위 · 포스처 논리",
    focusGuide:
      "수치·단위·수익률 산식의 오해 소지, 지번·상호 비공개 수위, 모바일 웹과 PPTX 간 정보 일관성을 집중 점검해 주세요.",
    sessionId: "qa-showcase-v6-planner2",
    storageKey: "cre_qa_showcase_v6_planner2",
    nameStorageKey: "cre_qa_showcase_v6_name_planner2",
    pinAuthorRole: "tester",
    chipActiveClass: "border-sky-700 bg-sky-700 text-white",
    chipIdleClass: "border-sky-200 bg-sky-50 text-sky-950 hover:bg-sky-100",
  },
  {
    id: "broker",
    label: "현업 중개인 (도메인 권위)",
    shortLabel: "중개인",
    badgeEmoji: "👔",
    roleSubtitle: "현장 부동산 용어 · 50~70대 자산가 눈높이 · 실제 발송 품격",
    focusGuide:
      "실제 건물주·매수인에게 내 이름을 걸고 카톡이나 미팅 자리에서 바로 건넬 수 있는지, 현장에서 어색한 표현이 없는지 봐 주세요.",
    // 기존 /qa-showcase 및 /qa-broker/showcase 계약과 100% 호환 유지
    sessionId: "qa-output-showcase-broker",
    storageKey: "cre_qa_output_showcase_v1",
    nameStorageKey: "cre_qa_showcase_v6_name_broker",
    pinAuthorRole: "broker",
    chipActiveClass: "border-emerald-700 bg-emerald-700 text-white",
    chipIdleClass:
      "border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100",
  },
] as const;

export const TRIAD_REVIEWER_MAP: Record<TriadReviewerId, TriadReviewerProfile> = {
  planner1: TRIAD_REVIEWER_PROFILES[0],
  planner2: TRIAD_REVIEWER_PROFILES[1],
  broker: TRIAD_REVIEWER_PROFILES[2],
};

export const ALL_TRIAD_SESSION_IDS: ReadonlyArray<string> =
  TRIAD_REVIEWER_PROFILES.map((p) => p.sessionId);

/**
 * 코호트 슬러그(`?cohort=triad1` 등)를 정규화합니다.
 * 빈 문자열이거나 `"legacy"`이면 기본(레거시) 세션을 유지합니다.
 */
export function normalizeTriadCohort(raw?: string | null): string {
  const cleaned = (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 48);
  if (!cleaned || cleaned === "legacy") return "";
  return cleaned;
}

/**
 * 코호트별 격리된 3인 패널 세션·스토리지 프로필을 반환합니다.
 * `cohort`가 지정되면 `broker`의 `sessionId`는 `qa-output-showcase-broker-${cohort}`로
 * `/qa-broker/signoff?cohort=...`의 `resolveBrokerCohortSessionIds`와 정확히 일치합니다.
 */
export function resolveTriadReviewerProfiles(
  cohort?: string | null
): ReadonlyArray<TriadReviewerProfile> {
  const slug = normalizeTriadCohort(cohort);
  if (!slug) return TRIAD_REVIEWER_PROFILES;

  return TRIAD_REVIEWER_PROFILES.map((base) => ({
    ...base,
    sessionId: `${base.sessionId}-${slug}`,
    storageKey: `${base.storageKey}_${slug}`,
    nameStorageKey: `${base.nameStorageKey}_${slug}`,
  }));
}

export function resolveTriadReviewerMap(
  cohort?: string | null
): Record<TriadReviewerId, TriadReviewerProfile> {
  const list = resolveTriadReviewerProfiles(cohort);
  return {
    planner1: list[0],
    planner2: list[1],
    broker: list[2],
  };
}

/**
 * URL 쿼리(`?reviewer=...`)를 안전한 3인 역할 ID로 해석합니다.
 * 파라미터가 없을 때는 기존 계약 호환을 위해 `"broker"`를 기본값으로 반환합니다.
 */
export function resolveTriadReviewerId(
  raw?: string | null
): TriadReviewerId {
  const norm = (raw || "").trim().toLowerCase();
  if (norm === "planner1" || norm === "p1" || norm === "planner-1") {
    return "planner1";
  }
  if (norm === "planner2" || norm === "p2" || norm === "planner-2") {
    return "planner2";
  }
  return "broker";
}

export interface ShowcaseAspectAxis {
  id: string;
  shortLabel: string;
  title: string;
  question: string;
  lowAnchor: string;
  highAnchor: string;
}

export const SHOWCASE_ASPECT_RUBRICS: Record<
  ShowcaseCategory,
  ReadonlyArray<ShowcaseAspectAxis>
> = {
  newsletter: [
    {
      id: "nl_hook",
      shortLabel: "제목·후킹력",
      title: "① 제목 · 28자 후킹력",
      question: "카톡·메일 목록 첫 줄에서 말줄임 전에 핵심 주제가 읽히고 열어보고 싶은가요?",
      lowAnchor: "안 열어봄·잘림",
      highAnchor: "즉시 클릭 유도",
    },
    {
      id: "nl_tone",
      shortLabel: "브리핑·문체",
      title: "② 브리핑 · 큐레이션 문체",
      question: "번역투·AI투·광고체 없이 50~70대 자산가·고객 눈높이에 자연스럽게 읽히나요?",
      lowAnchor: "어색·번역투",
      highAnchor: "현장 전문가 문체",
    },
    {
      id: "nl_data_trust",
      shortLabel: "지표·정직성",
      title: "③ 시장 지표 · 차트 신뢰도",
      question: "금리·자본환원율·표본수 근거가 투명하며 과장이나 산식 혼동 소지가 없나요?",
      lowAnchor: "근거 모호·혼동",
      highAnchor: "출처·산식 명쾌",
    },
    {
      id: "nl_deal_bridge",
      shortLabel: "매물연계·보호",
      title: "④ 추천 매물 카피 & 비공개 수위",
      question: "상세 지번·상호 노출 없이도 추천 매물의 매력과 문의 동기가 살아 있나요?",
      lowAnchor: "누출 위험·무매력",
      highAnchor: "보호·매력 균형",
    },
    {
      id: "nl_visual_ergo",
      shortLabel: "모바일·가독성",
      title: "⑤ 모바일 · 큰글씨(21px) 시각 완성도",
      question: "문단 호흡, 차트 배율, 하단 수신거부·중개사 명함 배치가 정돈되어 있나요?",
      lowAnchor: "답답함·깨짐",
      highAnchor: "한눈에 술술 읽힘",
    },
  ],
  dealcard: [
    {
      id: "dc_hook",
      shortLabel: "헤드라인·3포인트",
      title: "① 헤드라인 · 3줄 포인트 임팩트",
      question: "수익형·사옥형·개발형 매물의 핵심 매력이 3초 안에 또렷하게 전달되나요?",
      lowAnchor: "평범·산만함",
      highAnchor: "핵심 매력 각인",
    },
    {
      id: "dc_lexicon",
      shortLabel: "현장용어 적합성",
      title: "② 중개 현장 용어 · 어조 품격",
      question: "고객 카톡방에 올릴 때 민망한 과장 광고어나 어색한 표현이 없나요?",
      lowAnchor: "광고투·어색함",
      highAnchor: "현장 실무 어휘",
    },
    {
      id: "dc_spec_clarity",
      shortLabel: "제원·가격대 명확성",
      title: "③ 제원 · 가격대 표기 명확성",
      question: "평/㎡ 병기, 가격 밴드, 용도·수익률 안내가 오해 없이 한눈에 들어오나요?",
      lowAnchor: "모호·혼선 유발",
      highAnchor: "단위·수치 명쾌",
    },
    {
      id: "dc_blind_balance",
      shortLabel: "블라인드 적정성",
      title: "④ 블라인드 비공개 수위 적정성",
      question: "번지·상호·정확 호가는 안전하게 가리면서 매수 검토 가치는 충분한가요?",
      lowAnchor: "노출 위험/정보 부족",
      highAnchor: "안전·호기심 최적",
    },
    {
      id: "dc_kakao_cta",
      shortLabel: "카톡카드·전환력",
      title: "⑤ 카톡 OG 말풍선 · 상세 요청 전환력",
      question: "카톡 2×2 요약 카드 품격과 ‘상세 IM 요청’ 행동 유도력이 우수한가요?",
      lowAnchor: "반응 안 함",
      highAnchor: "바로 자료 요청",
    },
  ],
  im: [
    {
      id: "im_story_cover",
      shortLabel: "표지·요약 구조",
      title: "① 표지 · 핵심 요약(A01~02) 설득 구조",
      question: "표지 타이틀과 요약 슬라이드가 의사결정권자의 시선을 단번에 잡나요?",
      lowAnchor: "핵심 분산",
      highAnchor: "기관급 요약 장악력",
    },
    {
      id: "im_copy_dignity",
      shortLabel: "슬라이드 카피 품격",
      title: "② 슬라이드 헤드라인 · 캡션 품격",
      question: "각 장 상단 메시지와 캡션이 간결하며 변명·회피 문구나 중복이 없나요?",
      lowAnchor: "장황·회피 문구",
      highAnchor: "간결·품격 완성",
    },
    {
      id: "im_finance_fit",
      shortLabel: "재무·비교사례 신뢰",
      title: "③ 수익률 · 비교사례(A23~26) 도메인 신뢰",
      question: "수익률 산식, 사옥형 LTV·부대비용, 평당 비교사례 구성이 실무적으로 납득되나요?",
      lowAnchor: "산식 의심·부적합",
      highAnchor: "재무 논리 탄탄",
    },
    {
      id: "im_spatial_clarity",
      shortLabel: "렌트롤·지적도 밀도",
      title: "④ 임대차표 · 지적도/입지(A05~24) 가독성",
      question: "층별 임대현황·공실 표기·본건 필지 경계·교통 도해가 깨짐 없이 직관적인가요?",
      lowAnchor: "식별 어려움",
      highAnchor: "도해·표 한눈 파악",
    },
    {
      id: "im_meeting_ready",
      shortLabel: "모바일↔PPTX 완성도",
      title: "⑤ 모바일 ↔ PPTX 일관성 및 실무 제출 의향",
      question: "모바일 IM과 16:9 PPTX 수치가 일치하며 실제 고객 미팅에 바로 쓸 수준인가요?",
      lowAnchor: "재작업 필요",
      highAnchor: "즉시 미팅 투입 가능",
    },
  ],
};

/**
 * 시나리오별 주기·포스처에 맞춘 정밀 5대 평가 축을 반환합니다.
 * - 월간 뉴스레터(`NL-M1`, `NL-M2`): 상단 권역 시장 그래프 2선이 포함되므로 "③ 월간 시장 그래프 · 지표 신뢰도"로 표시
 * - 일간·주간 뉴스레터(`NL-D1~W2`): 차트 없이 짧은 브리핑 중심이므로 "③ 시장 브리핑 · 수치 신뢰도"로 정렬
 */
export function getShowcaseAspectRubricsForScenario(
  scenario: ShowcaseScenarioUnion
): ReadonlyArray<ShowcaseAspectAxis> {
  const base = SHOWCASE_ASPECT_RUBRICS[scenario.category];
  if (scenario.category !== "newsletter") return base;

  const isMonthly = scenario.editionType === "monthly";
  return base.map((axis) => {
    if (axis.id !== "nl_data_trust") return axis;
    if (isMonthly) {
      return {
        ...axis,
        shortLabel: "차트·지표 신뢰",
        title: "③ 월간 시장 그래프 · 지표 신뢰도",
        question:
          "상단 권역 시장 그래프 2선과 금리·실거래 수치 출처가 투명하며 시장 체감과 부합하나요?",
      };
    }
    return {
      ...axis,
      shortLabel: "시황·수치 신뢰",
      title: "③ 시장 브리핑 · 수치 신뢰도",
      question:
        "금리·실거래·공실률 근거가 실제 시장 체감과 맞고 과장이나 억지 해석이 없나요?",
    };
  });
}

export type CopyCritiqueReasonCode =
  | "jargon_plain_korean"
  | "ai_translation_tone"
  | "number_formula_clarity"
  | "blind_exposure_balance"
  | "hook_persuasion_weak"
  | "length_linebreak_fit";

export interface CopyCritiqueReasonTag {
  code: CopyCritiqueReasonCode;
  label: string;
}

export const COPY_CRITIQUE_REASON_TAGS: ReadonlyArray<CopyCritiqueReasonTag> = [
  { code: "jargon_plain_korean", label: "현장용어·쉬운 한국어 교정" },
  { code: "ai_translation_tone", label: "AI투·번역투·광고투 제거" },
  { code: "number_formula_clarity", label: "수치·산식·단위 오해 방지" },
  { code: "blind_exposure_balance", label: "블라인드 비공개 수위 조정" },
  { code: "hook_persuasion_weak", label: "첫줄 후킹·전환 설득력 보강" },
  { code: "length_linebreak_fit", label: "길이·모바일/슬라이드 줄바꿈" },
] as const;

export interface ScenarioCopyBlock {
  id: string;
  slotLabel: string;
  text: string;
  contextHint?: string;
}

/**
 * 현재 선택된 산출물 시나리오에서 평가자가 1클릭으로 첨삭할 수 있는 핵심 카피 블록을 추출합니다.
 */
export function extractScenarioCopyBlocks(
  scenario: ShowcaseScenarioUnion,
  liveEntry?: ShowcaseLiveEntry | null
): ScenarioCopyBlock[] {
  const blocks: ScenarioCopyBlock[] = [];

  if (scenario.category === "newsletter") {
    blocks.push({
      id: `${scenario.id}-headline`,
      slotLabel: "뉴스레터 표지·발송 제목",
      text: liveEntry?.ogTitle || scenario.headlineTemplate,
      contextHint: `${scenario.cadenceLabel} · 시장온도 '${scenario.marketTemp}'`,
    });
    if (liveEntry?.ogDescription || scenario.ogDescription || scenario.subtitle) {
      blocks.push({
        id: `${scenario.id}-preheader`,
        slotLabel: "카톡 OG·프리헤더 요약",
        text:
          liveEntry?.ogDescription ||
          scenario.ogDescription ||
          scenario.subtitle,
      });
    }
    if (scenario.plainBriefingFallback) {
      blocks.push({
        id: `${scenario.id}-briefing`,
        slotLabel: "중개인 오프닝 브리핑 본문",
        text: scenario.plainBriefingFallback,
      });
    }
    scenario.unitIssues.slice(0, 4).forEach((issue, idx) => {
      blocks.push({
        id: `${scenario.id}-issue-${idx + 1}`,
        slotLabel: `뉴스 큐레이션 ${idx + 1} (${issue.topic})`,
        text: `${issue.title} — ${issue.brief}`,
      });
    });
    return blocks;
  }

  if (scenario.category === "dealcard") {
    blocks.push({
      id: `${scenario.id}-headline`,
      slotLabel: "공개 딜카드 헤드라인",
      text:
        liveEntry?.deliverableTitle ||
        scenario.deliverableTitle ||
        scenario.title,
      contextHint: `포스처: ${scenario.card4Posture}`,
    });
    if (liveEntry?.ogDescription || scenario.ogDescription || scenario.subtitle) {
      blocks.push({
        id: `${scenario.id}-og-desc`,
        slotLabel: "카톡 말풍선 서브카피",
        text:
          liveEntry?.ogDescription ||
          scenario.ogDescription ||
          scenario.subtitle,
      });
    }
    if (scenario.handoverNote) {
      blocks.push({
        id: `${scenario.id}-handover`,
        slotLabel: "명도·인수 조건 안내문",
        text: scenario.handoverNote,
      });
    }
    if (scenario.fastFillMemo) {
      blocks.push({
        id: `${scenario.id}-raw-memo`,
        slotLabel: "원본 중개사 메모 (블라인드 대조 기준)",
        text: scenario.fastFillMemo,
        contextHint:
          scenario.forbiddenPublicTokens.length > 0
            ? `금지 토큰: ${scenario.forbiddenPublicTokens.slice(0, 4).join(", ")}`
            : undefined,
      });
    }
    return blocks;
  }

  // category === "im"
  blocks.push({
    id: `${scenario.id}-cover-title`,
    slotLabel: "IM 표지·상단 제안서 제목",
    text:
      liveEntry?.deliverableTitle ||
      scenario.deliverableTitle ||
      scenario.title,
    contextHint: `${scenario.postureLabel} · ${scenario.askingPriceReadout}`,
  });
  blocks.push({
    id: `${scenario.id}-subtitle`,
    slotLabel: "핵심 포지셔닝 부제",
    text: scenario.subtitle,
  });
  const invPoints = scenario.brokerExtras?.investment_points || [];
  invPoints.forEach((pt, idx) => {
    blocks.push({
      id: `${scenario.id}-pt-${idx + 1}`,
      slotLabel: `핵심 투자 포인트 0${idx + 1}`,
      text: `${pt.headline} — ${pt.brief}`,
    });
  });
  if (scenario.brokerExtras?.location_note) {
    blocks.push({
      id: `${scenario.id}-loc-note`,
      slotLabel: "입지·상권 코멘트",
      text: scenario.brokerExtras.location_note,
    });
  }
  if (scenario.brokerExtras?.post_acquisition_plan) {
    blocks.push({
      id: `${scenario.id}-plan-note`,
      slotLabel: "인수 후 밸류애드·운용 플랜",
      text: scenario.brokerExtras.post_acquisition_plan,
    });
  }
  if (scenario.handoverNote) {
    blocks.push({
      id: `${scenario.id}-handover`,
      slotLabel: "명도·인수 조건 카피",
      text: scenario.handoverNote,
    });
  }
  if (scenario.brokerExtras?.closing_line) {
    blocks.push({
      id: `${scenario.id}-closing`,
      slotLabel: "마지막 장 클로징 문구",
      text: scenario.brokerExtras.closing_line,
    });
  }
  return blocks;
}

export interface ShowcaseVerdictRecordV6 {
  status?: ShowcaseVerdictStatus;
  memo?: string;
  aspectScores?: Record<string, number>;
  aspectNotes?: Record<string, string>;
  reviewerId?: TriadReviewerId;
  reviewerName?: string;
  updatedAt: string;
}

export interface ShowcasePinItemV6 {
  id: string;
  sessionId: string;
  targetLabel: string;
  note: string;
  originalText?: string | null;
  suggestedText?: string | null;
  reasonCategory?: string | null;
  reviewerId?: string | null;
  reviewerName?: string | null;
  caseId?: string | null;
  aspectId?: string | null;
  authorRole?: string | null;
  pinMode?: string | null;
  createdAt: string;
}

export function computeAspectMetrics(
  record: { aspectScores?: Record<string, number> } | undefined,
  category: ShowcaseCategory
): {
  average: number | null;
  minScore: number | null;
  ratedCount: number;
  totalAxes: number;
} {
  const axes = SHOWCASE_ASPECT_RUBRICS[category];
  const scoresMap = record?.aspectScores || {};
  const vals: number[] = [];
  for (const ax of axes) {
    const v = scoresMap[ax.id];
    if (typeof v === "number" && v >= 1 && v <= 5) {
      vals.push(v);
    }
  }
  if (vals.length === 0) {
    return {
      average: null,
      minScore: null,
      ratedCount: 0,
      totalAxes: axes.length,
    };
  }
  const sum = vals.reduce((acc, n) => acc + n, 0);
  return {
    average: Math.round((sum / vals.length) * 10) / 10,
    minScore: Math.min(...vals),
    ratedCount: vals.length,
    totalAxes: axes.length,
  };
}

/**
 * 5대 축 점수가 입력되었을 때 권장 종합 판정을 제안합니다 (명시적 버튼 클릭 시 언제든 덮어쓰기 가능).
 */
export function deriveRecommendedStatusFromScores(
  record: { aspectScores?: Record<string, number> } | undefined,
  category: ShowcaseCategory
): ShowcaseVerdictStatus | undefined {
  const { average, minScore, ratedCount } = computeAspectMetrics(record, category);
  if (ratedCount === 0 || average === null || minScore === null) {
    return undefined;
  }
  if (minScore <= 2 || average < 3.0) {
    return "FAIL";
  }
  if (minScore === 3 || average < 4.2) {
    return "NEEDS_POLISH";
  }
  return "PASS";
}

export type TriadPriorityTier =
  | "P0_BROKER_VETO_OR_FAIL"
  | "P1_DISAGREEMENT_OR_LOW"
  | "P2_MINOR_POLISH"
  | "PASS_READY"
  | "UNREVIEWED";

export interface TriadScenarioRow {
  caseId: string;
  category: ShowcaseCategory;
  title: string;
  postureOrCadenceLabel: string;
  byReviewer: Record<
    TriadReviewerId,
    {
      status?: ShowcaseVerdictStatus;
      average: number | null;
      minScore: number | null;
      ratedCount: number;
      memo?: string;
      aspectScores: Record<string, number>;
    }
  >;
  overallAverage: number | null;
  plannersAverage: number | null;
  brokerAverage: number | null;
  /** brokerAverage - plannersAverage (음수일수록 중개인이 기획자보다 엄격하게 평가) */
  deltaBrokerVsPlanners: number | null;
  brokerVeto: boolean;
  anyFail: boolean;
  decidedReviewerCount: number;
  pinCount: number;
  redpenCount: number;
  priorityTier: TriadPriorityTier;
}

export interface TriadCategorySummary {
  category: ShowcaseCategory;
  label: string;
  totalCases: number;
  axisAverages: Array<{
    axisId: string;
    shortLabel: string;
    plannerAvg: number | null;
    brokerAvg: number | null;
    overallAvg: number | null;
  }>;
}

export interface TriadComparisonReport {
  generatedAt: string;
  reviewerNames: Record<TriadReviewerId, string>;
  reviewerCompletedCounts: Record<TriadReviewerId, number>;
  rows: TriadScenarioRow[];
  categorySummaries: TriadCategorySummary[];
  countsByTier: Record<TriadPriorityTier, number>;
  totalPins: number;
  totalRedpens: number;
}

const PRIORITY_ORDER: Record<TriadPriorityTier, number> = {
  P0_BROKER_VETO_OR_FAIL: 0,
  P1_DISAGREEMENT_OR_LOW: 1,
  P2_MINOR_POLISH: 2,
  PASS_READY: 3,
  UNREVIEWED: 4,
};

function matchesPinScenario(pin: ShowcasePinItemV6, caseId: string): boolean {
  if (pin.caseId && pin.caseId.toUpperCase() === caseId.toUpperCase()) {
    return true;
  }
  const tl = (pin.targetLabel || "").toUpperCase();
  return tl === caseId.toUpperCase() || tl.startsWith(`${caseId.toUpperCase()} `);
}

export function buildTriadComparisonReport(params: {
  recordsByReviewer: Partial<
    Record<TriadReviewerId, Record<string, ShowcaseVerdictRecordV6>>
  >;
  reviewerNames?: Partial<Record<TriadReviewerId, string>>;
  pins?: ShowcasePinItemV6[];
}): TriadComparisonReport {
  const { recordsByReviewer, reviewerNames = {}, pins = [] } = params;
  const resolvedNames: Record<TriadReviewerId, string> = {
    planner1: reviewerNames.planner1?.trim() || "기획자 1",
    planner2: reviewerNames.planner2?.trim() || "기획자 2",
    broker: reviewerNames.broker?.trim() || "중개인",
  };

  const reviewerCompletedCounts: Record<TriadReviewerId, number> = {
    planner1: 0,
    planner2: 0,
    broker: 0,
  };

  const countsByTier: Record<TriadPriorityTier, number> = {
    P0_BROKER_VETO_OR_FAIL: 0,
    P1_DISAGREEMENT_OR_LOW: 0,
    P2_MINOR_POLISH: 0,
    PASS_READY: 0,
    UNREVIEWED: 0,
  };

  const rows: TriadScenarioRow[] = OUTPUT_SHOWCASE_SCENARIOS.map((sc) => {
    const postureOrCadenceLabel =
      sc.category === "newsletter"
        ? sc.cadenceLabel
        : sc.category === "dealcard"
        ? sc.card4Posture
        : sc.postureLabel;

    const byReviewer = {} as TriadScenarioRow["byReviewer"];
    let decidedReviewerCount = 0;

    for (const rid of ["planner1", "planner2", "broker"] as const) {
      const rec = recordsByReviewer[rid]?.[sc.id];
      const metrics = computeAspectMetrics(rec, sc.category);
      const effectiveStatus =
        rec?.status || deriveRecommendedStatusFromScores(rec, sc.category);
      if (effectiveStatus || metrics.ratedCount > 0) {
        decidedReviewerCount += 1;
        reviewerCompletedCounts[rid] += 1;
      }
      byReviewer[rid] = {
        status: effectiveStatus,
        average: metrics.average,
        minScore: metrics.minScore,
        ratedCount: metrics.ratedCount,
        memo: rec?.memo,
        aspectScores: rec?.aspectScores ? { ...rec.aspectScores } : {},
      };
    }

    const plannerAvgs = [
      byReviewer.planner1.average,
      byReviewer.planner2.average,
    ].filter((v): v is number => typeof v === "number");
    const plannersAverage =
      plannerAvgs.length > 0
        ? Math.round(
            (plannerAvgs.reduce((a, b) => a + b, 0) / plannerAvgs.length) * 10
          ) / 10
        : null;
    const brokerAverage = byReviewer.broker.average;

    const allAvgs = [
      byReviewer.planner1.average,
      byReviewer.planner2.average,
      byReviewer.broker.average,
    ].filter((v): v is number => typeof v === "number");
    const overallAverage =
      allAvgs.length > 0
        ? Math.round((allAvgs.reduce((a, b) => a + b, 0) / allAvgs.length) * 10) /
          10
        : null;

    const deltaBrokerVsPlanners =
      brokerAverage !== null && plannersAverage !== null
        ? Math.round((brokerAverage - plannersAverage) * 10) / 10
        : null;

    const brokerVeto =
      byReviewer.broker.status === "FAIL" ||
      (byReviewer.broker.minScore !== null && byReviewer.broker.minScore <= 2);

    const anyFail = (["planner1", "planner2", "broker"] as const).some(
      (rid) => byReviewer[rid].status === "FAIL"
    );
    const polishReviewers = (["planner1", "planner2", "broker"] as const).filter(
      (rid) => byReviewer[rid].status === "NEEDS_POLISH"
    ).length;

    const casePins = pins.filter((p) => matchesPinScenario(p, sc.id));
    const redpenCount = casePins.filter(
      (p) => p.pinMode === "redpen" || Boolean(p.originalText || p.suggestedText)
    ).length;

    let priorityTier: TriadPriorityTier = "UNREVIEWED";
    if (decidedReviewerCount === 0 && casePins.length === 0) {
      priorityTier = "UNREVIEWED";
    } else if (brokerVeto || anyFail) {
      priorityTier = "P0_BROKER_VETO_OR_FAIL";
    } else if (
      (deltaBrokerVsPlanners !== null && Math.abs(deltaBrokerVsPlanners) >= 1.2) ||
      (overallAverage !== null && overallAverage < 3.8) ||
      polishReviewers >= 2
    ) {
      priorityTier = "P1_DISAGREEMENT_OR_LOW";
    } else if (polishReviewers >= 1 || casePins.length > 0) {
      priorityTier = "P2_MINOR_POLISH";
    } else {
      priorityTier = "PASS_READY";
    }

    countsByTier[priorityTier] += 1;

    return {
      caseId: sc.id,
      category: sc.category,
      title: sc.title,
      postureOrCadenceLabel,
      byReviewer,
      overallAverage,
      plannersAverage,
      brokerAverage,
      deltaBrokerVsPlanners,
      brokerVeto,
      anyFail,
      decidedReviewerCount,
      pinCount: casePins.length,
      redpenCount,
      priorityTier,
    };
  });

  rows.sort((a, b) => {
    const tierDiff =
      PRIORITY_ORDER[a.priorityTier] - PRIORITY_ORDER[b.priorityTier];
    if (tierDiff !== 0) return tierDiff;
    const aScore = a.overallAverage ?? 99;
    const bScore = b.overallAverage ?? 99;
    if (aScore !== bScore) return aScore - bScore;
    return a.caseId.localeCompare(b.caseId);
  });

  const categoryMeta: Array<{ category: ShowcaseCategory; label: string }> = [
    { category: "newsletter", label: "뉴스레터 6종" },
    { category: "dealcard", label: "딜카드 8종" },
    { category: "im", label: "모바일·PPTX IM 8종" },
  ];

  const categorySummaries: TriadCategorySummary[] = categoryMeta.map((cm) => {
    const catCases = OUTPUT_SHOWCASE_SCENARIOS.filter(
      (s) => s.category === cm.category
    );
    const axes = SHOWCASE_ASPECT_RUBRICS[cm.category];
    const axisAverages = axes.map((ax) => {
      const pVals: number[] = [];
      const bVals: number[] = [];
      for (const sc of catCases) {
        const p1 = recordsByReviewer.planner1?.[sc.id]?.aspectScores?.[ax.id];
        const p2 = recordsByReviewer.planner2?.[sc.id]?.aspectScores?.[ax.id];
        const br = recordsByReviewer.broker?.[sc.id]?.aspectScores?.[ax.id];
        if (typeof p1 === "number" && p1 >= 1 && p1 <= 5) pVals.push(p1);
        if (typeof p2 === "number" && p2 >= 1 && p2 <= 5) pVals.push(p2);
        if (typeof br === "number" && br >= 1 && br <= 5) bVals.push(br);
      }
      const all = [...pVals, ...bVals];
      return {
        axisId: ax.id,
        shortLabel: ax.shortLabel,
        plannerAvg:
          pVals.length > 0
            ? Math.round((pVals.reduce((a, b) => a + b, 0) / pVals.length) * 10) /
              10
            : null,
        brokerAvg:
          bVals.length > 0
            ? Math.round((bVals.reduce((a, b) => a + b, 0) / bVals.length) * 10) /
              10
            : null,
        overallAvg:
          all.length > 0
            ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 10) / 10
            : null,
      };
    });

    return {
      category: cm.category,
      label: cm.label,
      totalCases: catCases.length,
      axisAverages,
    };
  });

  const totalRedpens = pins.filter(
    (p) => p.pinMode === "redpen" || Boolean(p.originalText || p.suggestedText)
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    reviewerNames: resolvedNames,
    reviewerCompletedCounts,
    rows,
    categorySummaries,
    countsByTier,
    totalPins: pins.length,
    totalRedpens,
  };
}

export function renderTriadSummaryMarkdown(
  report: TriadComparisonReport,
  pins: ShowcasePinItemV6[] = []
): string {
  const lines: string[] = [];
  lines.push("# CRE DealCard · 3인 다면 품평(기획자 2 + 중개인 1) 종합 리포트");
  lines.push("");
  lines.push(`- 생성 시각: ${report.generatedAt}`);
  lines.push(
    `- 참여 현황: ${report.reviewerNames.planner1}(${report.reviewerCompletedCounts.planner1}/22) · ${report.reviewerNames.planner2}(${report.reviewerCompletedCounts.planner2}/22) · ${report.reviewerNames.broker}(${report.reviewerCompletedCounts.broker}/22)`
  );
  lines.push(
    `- 우선순위 집계: P0 직권수선/FAIL ${report.countsByTier.P0_BROKER_VETO_OR_FAIL}건 · P1 이견/저점 ${report.countsByTier.P1_DISAGREEMENT_OR_LOW}건 · P2 문구다듬기 ${report.countsByTier.P2_MINOR_POLISH}건 · PASS 확정 ${report.countsByTier.PASS_READY}건`
  );
  lines.push(
    `- 등록된 의견 핀: 총 ${report.totalPins}건 (카피 빨간펜 ${report.totalRedpens}건)`
  );
  lines.push("");

  lines.push("## 1. 산출물별 3인 판정 및 점수 편차 매트릭스");
  lines.push("");
  lines.push(
    "| 우선순위 | ID | 산출물 | 기획자 1 | 기획자 2 | 중개인 | 편차(중-기) | 첨삭핀 |"
  );
  lines.push("|:---|:---|:---|:---|:---|:---|:---|:---|");

  const fmtCell = (c: TriadScenarioRow["byReviewer"]["broker"]) => {
    const st = c.status || "-";
    const avg = c.average !== null ? ` (${c.average.toFixed(1)})` : "";
    return `${st}${avg}`;
  };

  for (const r of report.rows) {
    const tierBadge =
      r.priorityTier === "P0_BROKER_VETO_OR_FAIL"
        ? r.brokerVeto
          ? "🚨 P0(중개인직권)"
          : "🚫 P0(FAIL)"
        : r.priorityTier === "P1_DISAGREEMENT_OR_LOW"
        ? "⚠️ P1(이견·보완)"
        : r.priorityTier === "P2_MINOR_POLISH"
        ? "🛠️ P2(다듬기)"
        : r.priorityTier === "PASS_READY"
        ? "✅ PASS"
        : "⏳ 미검수";
    const deltaStr =
      r.deltaBrokerVsPlanners !== null
        ? `${r.deltaBrokerVsPlanners > 0 ? "+" : ""}${r.deltaBrokerVsPlanners.toFixed(1)}`
        : "-";
    lines.push(
      `| ${tierBadge} | \`${r.caseId}\` | ${r.title} | ${fmtCell(
        r.byReviewer.planner1
      )} | ${fmtCell(r.byReviewer.planner2)} | ${fmtCell(
        r.byReviewer.broker
      )} | ${deltaStr} | ${r.pinCount}건 |`
    );
  }

  if (pins.length > 0) {
    lines.push("");
    lines.push("## 2. 주요 카피 빨간펜 및 화면 의견");
    lines.push("");
    for (const p of pins.slice(0, 40)) {
      const who = p.reviewerName || p.reviewerId || p.authorRole || "평가자";
      const reason = p.reasonCategory ? ` [${p.reasonCategory}]` : "";
      lines.push(`- **${p.targetLabel}** (${who})${reason}: ${p.note}`);
      if (p.originalText || p.suggestedText) {
        lines.push(
          `  - 원문: "${p.originalText || "-"}" → 대안: "${p.suggestedText || "-"}"`
        );
      }
    }
  }

  return lines.join("\n");
}
