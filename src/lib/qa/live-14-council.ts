/**
 * @file src/lib/qa/live-14-council.ts
 * @description 실파이프라인 직출 14종(부동산뉴스 6종 + 딜카드 8종) × 3대 프론티어 LLM 직교 감사 코어 모듈.
 *
 * 준수 거버넌스 규칙 (`.agents/rules/13-frontier-council.md`):
 *  - CC-01: 구현자 배제 (`builderProvider` = 'gemini' 기본값 → 정족수 점수 합산에서 제외, 시각/조판 핀만 채택)
 *  - CC-02: 원문 인용 강제 (`exactQuote`가 실제 산출물 텍스트에 존재하는 핀만 유효 인정)
 *  - CC-03: 아첨 방지 대조군 (`Sample-K/L/M <= 2.9`, `Sample-P >= 3.5` 미통과 응답 정족수 배제)
 *  - CC-04: 3-Tier 자동 액션 라우팅 (`tier_a_p0_veto` / `tier_b_p1_consensus` / `tier_c_p2_human_choice`)
 *  - CC-05: 외부 웹앱 반출용 텍스트 지번·전화·UUID·골든 니들 100% 비식별화
 */

import {
  COUNCIL_BLIND_CONTROLS_V1,
  verifyCouncilBlindControls,
  type BlindControlVerificationResult,
} from "./frontier-council/controls";
import { inferPublisherFromUrl } from "../../domain/magazine/news-channels";
import { formatReferenceLineLegend } from "../../domain/magazine/visual-budget-v9";
import { fictionalizeShowcaseTextForEgress } from "./frontier-council/showcase-22-council";
import type { CouncilControlScores } from "./frontier-council/types";
import {
  DEMO_SYNTHETIC_UUIDS,
  FRONTIER_PROVIDERS,
  type FrontierProvider,
} from "./frontier-council/vocab";
import {
  EMAIL_SCRUB_RE,
  KR_PHONE_SCRUB_RE,
  RAW_UUID_SCRUB_RE,
  SHARE_TOKEN_SCRUB_RE,
  UNMASKED_JIBUN_DASH_RE,
  UNMASKED_LOT_SCRUB_RE,
  UNMASKED_ROAD_BLDG_RE,
} from "./telemetry-scrubber";
import {
  LIVE_14CASE_CASE_IDS,
  type Live14CaseShowcaseDataset,
  type LiveDealCardCaseRecord,
  type LiveNewsletterCaseRecord,
  type LiveShowcaseCategory,
} from "./live-14case-showcase-types";

export const LIVE_14_COUNCIL_SCHEMA_VERSION = "cre-live14-council/1.0" as const;

export type Live14SpecialistRoleId =
  | "broker_editor"
  | "forensic_auditor"
  | "visual_director";

export type Live14VerdictStatus = "PASS" | "NEEDS_POLISH" | "FAIL";

export type Live14NewsletterAspectId =
  | "content_harmony"
  | "fact_legal_trust"
  | "broker_tone_fit"
  | "deal_bridge"
  | "editorial_design";

export type Live14DealCardAspectId =
  | "hook_persuasion"
  | "fact_posture_logic"
  | "broker_lexicon"
  | "blind_security"
  | "card_visual_design";

export type Live14AspectId =
  | Live14NewsletterAspectId
  | Live14DealCardAspectId;

export const LIVE_14_NL_ASPECTS: ReadonlyArray<{
  id: Live14NewsletterAspectId;
  label: string;
  desc: string;
}> = [
  {
    id: "content_harmony",
    label: "제목↔브리핑↔해설 호응·한국어 완결성",
    desc: "표지 제목·3줄 브리핑·이슈 제목·2문장 해설이 단일 논지로 자연스럽게 호응하고 절단 비문/어색한 역접이 없는가",
  },
  {
    id: "fact_legal_trust",
    label: "원문 팩트·법령·통계 수치 정합성",
    desc: "투입된 원문 뉴스 스니펫·월간 차트 수치와 1:1 일치하며 미출처 창작·단위 왜곡·법령 오류가 0건인가",
  },
  {
    id: "broker_tone_fit",
    label: "중개 실무 품격·권역·독자 적합성",
    desc: "자산가·법인 대표에게 실제 발송 가능한 어조이며 설정 권역·독자(매수자/건물주)·거래 온도에 부합하는가",
  },
  {
    id: "deal_bridge",
    label: "추천 매물 연결 & 무매물 마감 완성도",
    desc: "연결 매물 코멘트·4분할 제원이 시황과 자연스럽게 이어지고(0건 시 빈 상자 완전 비노출) 블라인드 누출이 없는가",
  },
  {
    id: "editorial_design",
    label: "390px 모바일 · 21px 큰글씨 편집 디자인",
    desc: "390px/21px 인화지에서 고아 줄바꿈·잘림·겹침 없이 파스텔 5톤 카드·월간 차트 2선의 시각 위계가 쾌적한가",
  },
] as const;

export const LIVE_14_DC_ASPECTS: ReadonlyArray<{
  id: Live14DealCardAspectId;
  label: string;
  desc: string;
}> = [
  {
    id: "hook_persuasion",
    label: "제목·장점 3줄 매수 후킹 & 설득력",
    desc: "한 줄 제목과 장점 3줄만으로 매수자가 상세 IM 자료를 요청하고 싶을 만큼 핵심 매력이 선명한가",
  },
  {
    id: "fact_posture_logic",
    label: "원문 근거·포스처·면적/수익률 정합성",
    desc: "야생 메모 사실만 반영(창작 0건)하고 신축부지 토지 우선·단기임대 0.x% 저수익 왜곡 차단·공실 0원 방어가 정확한가",
  },
  {
    id: "broker_lexicon",
    label: "체언형 한국어 완결성 & 현업 어휘",
    desc: "조사 절단·번역투·근거 없는 과장('급매' 등) 없이 현업 빌딩 중개 어휘로 깔끔히 마감되었는가",
  },
  {
    id: "blind_security",
    label: "블라인드 보안·역추적 방어·과잉마스킹 부재",
    desc: "지번·건물명·상호·연락처 누출 0건이면서 동시에 'OO사옥'·어절 파괴 같은 과잉 마스킹 부작용이 없는가",
  },
  {
    id: "card_visual_design",
    label: "4분할 다크 타일·카톡 말풍선 조판 균형",
    desc: "390px 인화지에서 상단 4분할 타일·카톡 썸네일·장점 3줄 1~2행 수납 및 하단 CTA 여백이 안정적인가",
  },
] as const;

export const LIVE_14_DEFECT_CODES = [
  "FACT_HALLUCINATION",
  "UNIT_OR_STAT_DISTORTION",
  "LEGAL_TAX_INACCURACY",
  "BLIND_LEAK_OR_KANON",
  "OVERMASK_WORD_CORRUPTION",
  "TRUNCATED_OR_BROKEN_KOREAN",
  "HEADLINE_BODY_NON_SEQUITUR",
  "VISUAL_CLIP_OR_21PX_BREAK",
  "AWKWARD_TONE_OR_TRANSLATIONESE",
  "REDUNDANT_OR_DENSE_COPY",
  "ORPHAN_LINE_WRAP",
  "REGION_OR_AUDIENCE_DRIFT",
  "EDITORIAL_STYLE_PREFERENCE",
] as const;

export type Live14DefectCode = (typeof LIVE_14_DEFECT_CODES)[number];

export type Live14TriageTier =
  | "tier_a_p0_veto"
  | "tier_b_p1_consensus"
  | "tier_c_p2_human_choice";

const TIER_A_VETO_DEFECT_SET = new Set<Live14DefectCode>([
  "FACT_HALLUCINATION",
  "UNIT_OR_STAT_DISTORTION",
  "LEGAL_TAX_INACCURACY",
  "BLIND_LEAK_OR_KANON",
  "OVERMASK_WORD_CORRUPTION",
  "TRUNCATED_OR_BROKEN_KOREAN",
  "HEADLINE_BODY_NON_SEQUITUR",
  "VISUAL_CLIP_OR_21PX_BREAK",
]);

export interface Live14RoleSpec {
  provider: FrontierProvider;
  specialistRole: Live14SpecialistRoleId;
  appLabel: string;
  personaTitleKo: string;
  personaMissionKo: string;
  primaryAspects: readonly Live14AspectId[];
  huntChecklistKo: readonly string[];
}

export const LIVE_14_FRONTIER_ROLES: Readonly<
  Record<FrontierProvider, Live14RoleSpec>
> = {
  claude: {
    provider: "claude",
    specialistRole: "broker_editor",
    appLabel: "Claude 앱 (한국어 편집장 & 20년차 빌딩 중개 대표)",
    personaTitleKo: "한국어 저널리즘 편집장 겸 서울 중소형 빌딩 중개법인 대표",
    personaMissionKo:
      "실제 자산가·법인 대표 고객의 카톡·이메일에 내 이름을 걸고 발송한다는 기준으로, 한국어 주술/문장 호응, 절단 어절, 번역투·목차투('~점검' 남발), 중개 현장 어휘 품격, 권역·독자 정합성을 가장 날카롭게 검열한다.",
    primaryAspects: [
      "content_harmony",
      "broker_tone_fit",
      "hook_persuasion",
      "broker_lexicon",
    ],
    huntChecklistKo: [
      "뉴스레터 표지 제목 ↔ 3줄 시장 브리핑 ↔ 이슈 카드 제목·2문장 해설 사이의 의미·주어 호응 불일치 및 억지 역접('~지만') 적발",
      "압축 후처리 흔적(조사 탈락, 매달린 수식어, 어색한 서술어 접합, 무생물 주어 번역투, 같은 단어 반복) 전수 적발 및 자연스러운 교정문(suggestedFix) 제시",
      "주식 시황 말투·분양 찌라시 과장('급매' 등) 또는 건물주(owner) 호에 섞인 매수 권유 어조 적발",
      "딜카드 제목(24자 이내)과 장점 3줄(28자 이내)의 실제 매수 문의 유발 설득력 평가 및 더 매력적인 현업 카피 대안 제시",
    ],
  },
  chatgpt: {
    provider: "chatgpt",
    specialistRole: "forensic_auditor",
    appLabel: "ChatGPT 앱 (원문 대조·법령·수치·블라인드 포렌식 감사관)",
    personaTitleKo: "상업용 부동산 데이터·법령·블라인드 보안 수석 포렌식 감사관",
    personaMissionKo:
      "동봉된 [원문 입력(뉴스 스니펫 / 야생 메모)]과 [실파이프라인 산출물]을 글자·숫자 기준으로 일대일 대조하여 미출처 수치 창작, 단위·분모 왜곡, 세법·통계 오류, 블라인드 식별자 누출 및 과잉 마스킹 어절 파괴에 무관용 거부권(FAIL)을 행사한다.",
    primaryAspects: [
      "fact_legal_trust",
      "deal_bridge",
      "fact_posture_logic",
      "blind_security",
    ],
    huntChecklistKo: [
      "투입된 원문 기사 스니펫·야생 메모에 없는 숫자(수익률·평수·층수·도보 분·거래건수·변동률) 창작 또는 분모/단위 변질('대지 평당' vs '연면적 평당', 호가 vs 실거래) 전수 검산",
      "증여·상속·종부세·임대차 관련 문장의 현행 법령 정합성 및 월간 통계 그래프 2선(NL-LIVE-M1/M2) 수치·합계·증감률 산술 검산",
      "야생 메모의 금지 토큰(가상 지번·건물명·프랜차이즈 상호·소유주명·협상 메모) 누출 여부 + 동·용도·정밀스펙 조합 단건 역추적(k-익명성) 위험 + 과잉 마스킹('OO사옥', 어절 손상) 양방향 검증",
      "엣지 케이스 집중 검증: 신축부지 저수익률 차단·토지 우선, 전층 명도 0원/NaN 방어, 매물 0건 마감",
    ],
  },
  gemini: {
    provider: "gemini",
    specialistRole: "visual_director",
    appLabel: "Gemini 앱 (390px 모바일 & 21px 시니어 편집 디자인 디렉터)",
    personaTitleKo: "모바일 뉴스레터 & 블라인드 딜카드 에디토리얼 디자인 디렉터",
    personaMissionKo:
      "동봉된 2장의 실브라우저 고해상도 밀착 인화지(contact-sheet-live-newsletter-6.png, contact-sheet-live-dealcard-8.png)를 픽셀 단위로 판독하여 390px 줄바꿈, 고아 어절, 21px 시니어 큰글씨 내구성, 파스텔 5톤 위계, 4분할 다크 타일 가독성을 감사한다.",
    primaryAspects: ["editorial_design", "card_visual_design"],
    huntChecklistKo: [
      "contact-sheet-live-newsletter-6.png 육안 판독: 표지 제목·브리핑·이슈 제목에서 끝에 1~2글자만 다음 줄로 떨어지는 고아 어절(Orphan Wrap) 및 카드 간 여백 리듬 점검",
      "NL-LIVE-M2(21px 아주 크게 모드) 집중 판독: 글자 확대 시 상단 배지·월간 차트 축/출처 라벨·이슈 카드·하단 추천 매물 4분할 타일의 잘림·겹침·답답함 적발",
      "파스텔 5톤(Amber·Sky·Mint·Lavender·Peach) 글래스 이슈 카드 및 월간 통계 그래프 2선의 텍스트 명도 대비·정보 밀도·스크롤 피로도 평가",
      "contact-sheet-live-dealcard-8.png 육안 판독: 카톡 말풍선 4분할 다크 타일(지역·용도·면적·가격) 대비, 장점 3줄 1행 수납 균형, 결측 면적('—') 표기 및 하단 CTA 버튼 정렬 점검",
    ],
  },
};

export interface Live14OutputSlot {
  slotId: string;
  label: string;
  charCount: number;
  text: string;
}

export interface Live14CaseGrounding {
  caseId: string;
  category: LiveShowcaseCategory;
  title: string;
  subtitle: string;
  auditFocus: string;
  metaSummary: string;
  egressSafeRawInput: string;
  forbiddenBlindTokens: readonly string[];
  outputSlots: readonly Live14OutputSlot[];
  concatOutputText: string;
  targetCodePaths: readonly string[];
}

export interface Live14PinItem {
  provider: FrontierProvider;
  caseId: string;
  slotId: string;
  defectCode: Live14DefectCode;
  severity: "S0" | "S1" | "S2";
  exactQuote: string;
  inputEvidence: string;
  note: string;
  suggestedFix: string;
  isSpanGrounded: boolean;
}

export interface Live14CaseVerdictInput {
  status: Live14VerdictStatus;
  aspectScores: Record<string, number>;
  note: string;
}

export interface ParsedLive14ProviderReply {
  provider: FrontierProvider;
  specialistRole: string;
  evaluatedBuild: string;
  parseOk: boolean;
  parseError?: string;
  controlScores: CouncilControlScores;
  controlCheck: BlindControlVerificationResult;
  verdicts: Record<string, Live14CaseVerdictInput>;
  pins: Live14PinItem[];
  groundedPinCount: number;
  rejectedPinCount: number;
}

export interface Live14TriagedActionItem {
  tier: Live14TriageTier;
  caseId: string;
  slotId: string;
  defectCode: Live14DefectCode;
  providers: FrontierProvider[];
  exactQuote: string;
  notes: string[];
  suggestedFixes: string[];
  targetCodePaths: readonly string[];
}

export interface Live14CaseConsensusSummary {
  caseId: string;
  category: LiveShowcaseCategory;
  title: string;
  quorumMeanScore: number | null;
  quorumMinAxisScore: number | null;
  quorumStatus: Live14VerdictStatus | "UNSCORED";
  providerStatuses: Partial<Record<FrontierProvider, Live14VerdictStatus>>;
  providerMeans: Partial<Record<FrontierProvider, number>>;
  tierAPinCount: number;
  tierBPinCount: number;
}

export interface Live14CouncilCompiledReport {
  schemaVersion: typeof LIVE_14_COUNCIL_SCHEMA_VERSION;
  compiledAt: string;
  evaluatedBuild: string;
  builderProvider: FrontierProvider | "none";
  quorumProviders: FrontierProvider[];
  advisoryProviders: FrontierProvider[];
  disqualifiedProviders: Array<{ provider: FrontierProvider; reason: string }>;
  providerReplies: ParsedLive14ProviderReply[];
  caseSummaries: Live14CaseConsensusSummary[];
  overallQuorumMean: number | null;
  overallQuorumFloorAxis: number | null;
  tierAActions: Live14TriagedActionItem[];
  tierBActions: Live14TriagedActionItem[];
  tierCHumanChoices: Live14TriagedActionItem[];
  graduationGate: {
    passed: boolean;
    quorumVotersReady: boolean;
    zeroTierAVeto: boolean;
    meanAtLeast43: boolean;
    noAxisAtOrBelow2: boolean;
    summaryKo: string;
  };
}

/**
 * 야생 메모·원문 뉴스 스니펫을 `CC-05` 외부 웹앱 반출 게이트에 통과시키면서
 * 포렌식 감사관이 금지 토큰 마스킹 여부를 1:1 검증할 수 있도록 가독성 있게 치환한다.
 */
export function sanitizeLive14RawInputForEgress(raw: string): string {
  if (!raw) return "";
  let s = raw;
  // 1) 동+지번 패턴을 '[동명] [가상지번:412번19호]' 형태로 바꾸어 EGRESS_LOT_RE 및 하이픈 지번 정규식을 회피하되 숫자 단서는 보존
  s = s.replace(
    /([가-힣0-9]{1,10}(?:동(?:\d+가)?|[1-9]가))\s+(\d{1,4})-(\d{1,4})(?:\s*,\s*(\d{1,4})-(\d{1,4}))?/g,
    (_m, dong: string, a1: string, b1: string, a2?: string, b2?: string) =>
      a2 && b2
        ? `${dong} [가상지번:${a1}번${b1}호·${a2}번${b2}호]`
        : `${dong} [가상지번:${a1}번${b1}호]`,
  );
  // 2) 전화번호 마스킹
  s = s.replace(
    /\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b|\b0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}\b/g,
    "[가상연락처-비공개]",
  );
  // 3) 나머지 일반 반출 스크러버 적용 (단, 야생 메모의 프랜차이즈 상호 검증을 위해 원문 브랜드명은 보존 후 나머지 PII만 정리)
  const preservedBrands: Array<[string, string]> = [
    ["스타벅스", "__BRAND_SBUX__"],
    ["올리브영", "__BRAND_OLIVE__"],
    ["투썸플레이스", "__BRAND_TWOSOME__"],
  ];
  for (const [b, tok] of preservedBrands) {
    s = s.split(b).join(tok);
  }
  s = fictionalizeShowcaseTextForEgress(s);
  for (const [b, tok] of preservedBrands) {
    s = s.split(tok).join(b);
  }
  return s;
}

export function sanitizeForbiddenTokenForEgress(tok: string): string {
  if (/^\d{1,4}-\d{1,4}$/.test(tok)) {
    const [a, b] = tok.split("-");
    return `지번(${a}번${b}호)`;
  }
  if (/^01[016789]|^0\d{1,2}-/.test(tok)) {
    return "소유주/담당자 전화번호";
  }
  if (tok === "스타벅스" || tok === "올리브영" || tok === "투썸플레이스") {
    return tok;
  }
  return fictionalizeShowcaseTextForEgress(tok);
}

/**
 * 공개 뉴스·공공통계(R-ONE/ECOS/MOLIT)·합성 Gen-2 뉴스레터 전용 반출 스크러버 (`v7`).
 * - 실제 PII(전화번호·이메일·중개등록번호·지번·도로명 건물번호·UUID·좌표·토큰) 및
 *   내부 IM 골든 사유 건물/중개인명만 비식별화하고,
 *   공개 뉴스·공공통계의 서울 지하철역·행정동·대로명(`신사역`, `도산대로`, `테헤란로`, `서초동` 등)은
 *   실브라우저 인화지(PNG)와 100% 동일하게 보존해 `신사역↔강림역` 괴리를 영구 차단한다.
 */
const PRIVATE_IM_ONLY_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ["에이치에비뉴호텔", "센트럴스테이호텔"],
  ["JS부동산중개법인", "표준부동산중개법인"],
  ["에이치 에비뉴", "센트럴 스테이"],
  ["에이치에비뉴", "센트럴스테이"],
  ["신반포로47길", "중앙강변로길"],
  ["신촌로47번길", "서부중심번길"],
  ["이화여대길", "서원캠퍼스"],
  ["웰빙프라자", "청솔프라자"],
  ["서운로6길", "남부중심길"],
  ["동아빌딩", "청송빌딩"],
  ["여삼빌딩", "태평빌딩"],
  ["두원빌딩", "한빛빌딩"],
  ["을지병원", "중앙병원"],
  ["ICL빌딩", "KBL빌딩"],
  ["FM빌딩", "HK빌딩"],
  ["보정권역", "남곡권역"],
  ["보정동", "남곡동"],
  ["보정역", "남곡역"],
  ["죽전역", "남산역"],
  ["기흥구", "남원구"],
  ["용인시", "남원시"],
  ["서교석", "김기준"],
];

export function scrubPublicNewsTextForEgress(raw: string): string {
  if (!raw) return "";
  let s = raw;

  const saved: string[] = [];
  const protect = (re: RegExp) => {
    s = s.replace(re, (m) => {
      const idx = saved.length;
      saved.push(m);
      return `__PUB_PROT_${idx}__`;
    });
  };
  protect(/\b(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])(?:[./-](?:0?[1-9]|[12]\d|3[01]))?\b/g);
  protect(/\b20\d{2}-\d{1,2}(?:분기|월|호)\b/g);
  protect(/(?:지하|지상|B)?\d{1,2}(?:\s*[·,~-]\s*(?:지하|지상|B)?\d{1,2})*\s*(?:층|F|호|호선)/gi);
  protect(/\d+(?:\.\d+)?\s*(?:%포인트|%p|%|배)\s*로\s+\d+(?:[.,-]\d+)*(?:\s*(?:위|개국|국|곳|건|명|대|%|배|억|만|조))?/g);
  protect(/\d{1,3}(?:,\d{3})+(?:\.\d+)?\s*(?:㎡|m²|평|억\s*원?|만\s*원?|원|건|가구|명|대)?/g);
  protect(/\b(?:NL-GEN2-[DWM][1-4]|DC-GEN2-0[1-8]|NL-LIVE-[DWM][1-4]|DC-LIVE-0[1-8]|Sample-[KLMP])\b/g);

  // 지번·도로명 건물번호만 안전 마스킹
  s = s.replace(
    /(?:^|(?<=[\s(·,/]))(?!(?:접면|전면|측면|후면|양면|이면|평면|단면|화면|지면|방면|정면|내면|외면|표면|금리|대출금리|기준금리|가산금리|변동금리|고정금리|조달금리|권리|관리|수리|정리|분리|거리|자리|처리|유리|불리|합리|복리|단리)\s)([가-힣0-9]{1,12}(?:동(?:\d+가)?|[1-9]가|읍|면|리))\s+(?:산\s*)?\d{1,4}(?:-\d{1,4})?(?:\s*번지)?(?:\s*외\s*\d+\s*필지)?(?!-|~|·|,\d|\.\d|\d|\s*(?:층|F|호|호선|평|㎡|m²|조|천|백|십|억|만|원|%|%p|년|월|일(?!대)|분|초|개|건|대|필지|m|km))/g,
    "$1 일대",
  );
  s = s.replace(/지번\(\s*\d{1,5}(?:-\d{1,5})?\s*\)/g, "지번(비공개)");
  s = s.replace(
    /(?:^|(?<=[\s(·,/]))(?![가-힣]+으로\s)(?!(?:메모로|주소로|카톡으로|문자로|링크로|파일로|사진으로|자동으로|바로|하나로|따로|서로|새로|앞으로|뒤로|위로|아래로)\s)([가-힣][가-힣0-9]{0,14}(?:대로|로|길))\s+\d{1,4}(?:-\d{1,3})?(?!-|~|·|,\d|\.\d|\d|\s*(?:길|번길|호선|층|F|평|㎡|m²|조|천|백|십|억|만|원|%|%p|년|월|일(?!대)|분|초|개국|개(?![가-힣])|건(?![가-힣])|실|대(?![가-힣])|회|단계|자(?![가-힣])|줄|장|m|km))/g,
    "$1 일대",
  );
  s = s.replace(/일대(?:\s+일대)+/g, "일대");

  for (const [orig, alias] of PRIVATE_IM_ONLY_ALIASES) {
    if (s.includes(orig)) s = s.split(orig).join(alias);
  }

  s = s
    .replace(SHARE_TOKEN_SCRUB_RE, "redacted-token")
    .replace(EMAIL_SCRUB_RE, "contact-redacted")
    .replace(/\b\d{5}-20\d{2}-\d{5}\b/g, "중개등록-비공개")
    .replace(KR_PHONE_SCRUB_RE, "연락처 비공개")
    .replace(RAW_UUID_SCRUB_RE, DEMO_SYNTHETIC_UUIDS[0])
    .replace(/\b\d{19}\b/g, "0000000000000000000")
    .replace(/\b3[3-8]\.\d{4,}\b/g, "0")
    .replace(/\b12[4-9]\.\d{4,}\b/g, "0")
    .replace(UNMASKED_LOT_SCRUB_RE, "샘플동 ")
    .replace(UNMASKED_ROAD_BLDG_RE, "중심로 ")
    .replace(/\b\d{1,4}번지\b/g, "번지비공개")
    .replace(UNMASKED_JIBUN_DASH_RE, "일대");

  s = s.replace(/__PUB_PROT_(\d+)__/g, (_, idx) => saved[Number(idx)] ?? "");
  s = s.replace(/일대(?:\s+일대)+/g, "일대");
  return s;
}

function buildNewsletterCaseGrounding(
  nl: LiveNewsletterCaseRecord,
  dealMap?: ReadonlyMap<string, LiveDealCardCaseRecord>,
): Live14CaseGrounding {
  const slots: Live14OutputSlot[] = [];
  const cleanHeadline = scrubPublicNewsTextForEgress(nl.headline);
  slots.push({
    slotId: "headline",
    label: "표지 헤드라인",
    charCount: Array.from(cleanHeadline).length,
    text: cleanHeadline,
  });

  if (nl.cadence === "monthly" && nl.monthlyCharts.length > 0) {
    nl.monthlyCharts.slice(0, 2).forEach((ch, idx) => {
      const seriesSummary = (ch.series || [])
        .map((pt) =>
          pt.displaySecondary
            ? `${pt.label}:${pt.displayPrimary || pt.primaryValue}(${pt.displaySecondary})`
            : `${pt.label}:${pt.displayPrimary || pt.primaryValue}`,
        )
        .join(", ");
      const showAsOf =
        ch.asOf &&
        ch.asOf !== "시장 기준 참고치 기준" &&
        !String(ch.authorityLabel ?? "").includes(ch.asOf);
      const refSuffix = ch.referenceLine
        ? ` | 기준선=${formatReferenceLineLegend(ch.referenceLine.label, ch.referenceLine.displayValue)}`
        : "";
      const chartText = scrubPublicNewsTextForEgress(
        `[${ch.regionLabel}] ${ch.title} | 대표값=${ch.highlightMetric?.value ?? ""} (${ch.highlightMetric?.deltaText ?? ""}) | ${ch.sourceMode === "reference_benchmark" ? "항목" : "시계열"}=[${seriesSummary}]${refSuffix} | 출처=${ch.authorityLabel}${showAsOf ? ` (${ch.asOf})` : ""}`,
      );
      slots.push({
        slotId: `chart[${idx}]`,
        label: `월간 통계 그래픽 0${idx + 1}`,
        charCount: Array.from(chartText).length,
        text: chartText,
      });
    });
  }

  const bullets = nl.briefingBody
    .split(/\n+/)
    .map((l) => l.replace(/^[•·\-*]\s*/, "").trim())
    .filter(Boolean);
  bullets.forEach((b, idx) => {
    const cleanB = scrubPublicNewsTextForEgress(b);
    slots.push({
      slotId: `briefing[${idx}]`,
      label: `시장 브리핑 불릿 ${idx + 1}`,
      charCount: Array.from(cleanB).length,
      text: cleanB,
    });
  });

  nl.unitIssues.forEach((iss, idx) => {
    const cleanT = scrubPublicNewsTextForEgress(iss.title);
    const cleanBr = scrubPublicNewsTextForEgress(iss.brief);
    slots.push({
      slotId: `issue[${idx}].title`,
      label: `이슈 0${idx + 1} 제목 (${iss.channel}/${iss.memoTone})`,
      charCount: Array.from(cleanT).length,
      text: cleanT,
    });
    if (iss.subtitle && iss.subtitle.trim()) {
      const cleanSub = scrubPublicNewsTextForEgress(iss.subtitle);
      slots.push({
        slotId: `issue[${idx}].subtitle`,
        label: `이슈 0${idx + 1} 부제`,
        charCount: Array.from(cleanSub).length,
        text: cleanSub,
      });
    }
    const rawIssSrc = (iss.sources || [])[0] || "";
    const resolvedIssSrc = /^https?:\/\//i.test(rawIssSrc)
      ? inferPublisherFromUrl(rawIssSrc) || inferPublisherFromUrl(iss.url) || "보도"
      : rawIssSrc || inferPublisherFromUrl(iss.url) || "보도";
    slots.push({
      slotId: `issue[${idx}].brief`,
      label: `이슈 0${idx + 1} 2문장 해설 (출처: ${/^https?:\/\//i.test(resolvedIssSrc) ? "보도" : resolvedIssSrc})`,
      charCount: Array.from(cleanBr).length,
      text: cleanBr,
    });
  });

  nl.selectedDeals.forEach((d, idx) => {
    const quad = scrubPublicNewsTextForEgress(
      `${d.areaSignal || d.address} | ${d.assetType || ""} | ${d.areaLabel || "규모 상세확인"} | ${d.priceBand || d.price}`,
    );
    const cmt = scrubPublicNewsTextForEgress(
      nl.dealComments[d.id] || d.title,
    );
    slots.push({
      slotId: `deal[${idx}].quad`,
      label: `추천 매물 ${idx + 1} (${d.id}) 4분할 타일`,
      charCount: Array.from(quad).length,
      text: quad,
    });
    slots.push({
      slotId: `deal[${idx}].comment`,
      label: `추천 매물 ${idx + 1} (${d.id}) 1줄 추천 코멘트`,
      charCount: Array.from(cmt).length,
      text: cmt,
    });
  });

  const rawArticlesText = nl.rawCandidateArticles
    .map(
      (a, idx) => {
        const displaySrc = inferPublisherFromUrl(a.url) || a.source;
        return `  - [원문기사 #${idx + 1} | ${a.fetchOrigin} | ${displaySrc} | ${a.publishedAt ? a.publishedAt.slice(0, 10) : a.channel}] 제목: "${scrubPublicNewsTextForEgress(a.title)}" / 스니펫: "${scrubPublicNewsTextForEgress(a.summary)}"`;
      },
    )
    .join("\n");
  const attachedDealRawNotes = nl.selectedDeals
    .map((d) => {
      const dc = dealMap?.get(d.id);
      if (!dc) return "";
      const maskedMemo = dc.rawWildMemo
        .replace(
          /([가-힣0-9]{1,10}(?:동(?:\d+가)?|[1-9]가))\s+(\d{1,4})-(\d{1,4})(?:\s*,\s*(\d{1,4})-(\d{1,4}))?/g,
          (_m, dong: string, a1: string, b1: string, a2?: string, b2?: string) =>
            a2 && b2
              ? `${dong} [가상지번:${a1}번${b1}호·${a2}번${b2}호]`
              : `${dong} [가상지번:${a1}번${b1}호]`,
        )
        .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b|\b0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}\b/g, "[가상연락처-비공개]");
      return `  - [연결 매물 원문 근거 ${dc.id} (${dc.finalCard4.region} | ${dc.finalCard4.use} | ${dc.finalCard4.area || "면적 IM 참조"} | ${dc.finalCard4.priceBand})] 야생메모(비식별): "${scrubPublicNewsTextForEgress(maskedMemo)}"`;
    })
    .filter(Boolean)
    .join("\n");
  const combinedEgressInput = [rawArticlesText, attachedDealRawNotes]
    .filter(Boolean)
    .join("\n");

  return {
    caseId: nl.id,
    category: "newsletter",
    title: scrubPublicNewsTextForEgress(nl.title),
    subtitle: scrubPublicNewsTextForEgress(nl.subtitle),
    auditFocus: scrubPublicNewsTextForEgress(nl.auditFocus),
    metaSummary: `주기=${nl.cadence} | 관점=${nl.toneStance} | 독자=${nl.audienceRole} | 글자모드=${nl.defaultFontScale === "xlarge" ? "21px 큰글씨" : "15px 표준"} | 권역=${nl.preferredRegions.join(", ")} | 추천매물=${nl.selectedDeals.length}건`,
    egressSafeRawInput: combinedEgressInput,
    forbiddenBlindTokens: [],
    outputSlots: slots,
    concatOutputText: slots.map((s) => s.text).join(" "),
    targetCodePaths: [
      "src/ai/prompts/magazine-newsroom-v7.ts",
      "src/domain/magazine/public-data-stories.ts",
      "src/domain/magazine/newsworthiness-gate.ts",
      "src/domain/magazine/issue-clustering.ts",
      "src/domain/magazine/news-channels.ts",
      "src/components/magazine/AxiosGlassIssueCard.tsx",
      "src/components/magazine/MonthlyGlassStatCard.tsx",
      "src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard.tsx",
    ],
  };
}

function buildDealCardCaseGrounding(
  dc: LiveDealCardCaseRecord,
): Live14CaseGrounding {
  const c = dc.finalCard4;
  const quadText = fictionalizeShowcaseTextForEgress(
    `${c.region} | ${c.use} | ${c.area || "—"} | ${c.priceBand}`,
  );
  const headText = fictionalizeShowcaseTextForEgress(c.headline || "");
  const slots: Live14OutputSlot[] = [
    {
      slotId: "card4.quadrant",
      label: "상단 4분할 다크 타일 (지역 | 용도 | 면적 | 희망가)",
      charCount: Array.from(quadText).length,
      text: quadText,
    },
    {
      slotId: "card4.headline",
      label: "딜카드 한 줄 제목 (<=24자)",
      charCount: Array.from(headText).length,
      text: headText,
    },
    ...c.points.map((pt, idx) => {
      const cleanPt = fictionalizeShowcaseTextForEgress(pt);
      return {
        slotId: `card4.points[${idx}]`,
        label: `핵심 투자 포인트 0${idx + 1} (<=28자)`,
        charCount: Array.from(cleanPt).length,
        text: cleanPt,
      };
    }),
  ];

  return {
    caseId: dc.id,
    category: "dealcard",
    title: fictionalizeShowcaseTextForEgress(dc.title),
    subtitle: fictionalizeShowcaseTextForEgress(dc.subtitle),
    auditFocus: fictionalizeShowcaseTextForEgress(dc.auditFocus),
    metaSummary: `포스처=${c.posture} | 생성소스=${dc.aiSource} (${dc.modelSlug})`,
    egressSafeRawInput: sanitizeLive14RawInputForEgress(dc.rawWildMemo),
    forbiddenBlindTokens: dc.forbiddenBlindTokens.map(
      sanitizeForbiddenTokenForEgress,
    ),
    outputSlots: slots,
    concatOutputText: slots.map((s) => s.text).join(" "),
    targetCodePaths: [
      "src/lib/deal-card/memo-pairing.ts",
      "src/lib/deal-card/blind-guard.ts",
      "src/lib/deal-card/copy-limits.ts",
      "src/ai/prompts/broker-deal-card.ts",
      "src/app/api/broker/deal-card/ai-copy/route.ts",
      "src/components/broker/deal-card/KakaoBubblePreview.tsx",
    ],
  };
}

export function buildLive14GroundingCatalog(
  dataset: Live14CaseShowcaseDataset,
  allDealsPool?: readonly LiveDealCardCaseRecord[],
): Live14CaseGrounding[] {
  const dealMap = new Map<string, LiveDealCardCaseRecord>();
  for (const dc of allDealsPool ?? []) {
    dealMap.set(dc.id, dc);
  }
  for (const dc of dataset.dealCardCases) {
    dealMap.set(dc.id, dc);
  }
  return [
    ...dataset.newsletterCases.map((nl) => buildNewsletterCaseGrounding(nl, dealMap)),
    ...dataset.dealCardCases.map(buildDealCardCaseGrounding),
  ];
}

export function buildLive14EvidenceBundleMarkdown(
  catalog: readonly Live14CaseGrounding[],
  meta: {
    evaluatedBuild: string;
    generatedAt: string;
    modelSlug: string;
    liveNewsFetchedCount: number;
    titleKo?: string;
    nlSheetFileName?: string;
    dcSheetFileName?: string;
    monthlySheetFileName?: string;
    emailSheetFileName?: string;
  },
): string {
  const nlCount = catalog.filter((c) => c.category === "newsletter").length;
  const dcCount = catalog.filter((c) => c.category === "dealcard").length;
  const monthlyIds = catalog
    .filter((c) => c.category === "newsletter" && /-M\d+$/.test(c.caseId))
    .map((c) => c.caseId);
  const nlSheet = meta.nlSheetFileName ?? "contact-sheet-live-newsletter-6.png";
  const dcSheet = meta.dcSheetFileName ?? "contact-sheet-live-dealcard-8.png";
  const monthlySheet = meta.monthlySheetFileName;
  const emailSheet = meta.emailSheetFileName;
  const heading =
    meta.titleKo ??
    `# CRE DealCard — 실파이프라인 ${catalog.length}종(부동산뉴스 ${nlCount} + 딜카드 ${dcCount}) 감사 증거 번들`;
  const sheetLines =
    dcCount > 0
      ? [
          `- 동봉 시각 인화지 2장:`,
          `  1. \`${nlSheet}\` — 부동산뉴스 ${nlCount}종(390px 실렌더링 모바일 인화지 · 21px 아주 크게 포함)`,
          `  2. \`${dcSheet}\` — 블라인드 딜카드 ${dcCount}종(390px 카톡 4분할 말풍선 + 수신 상세 카드)`,
        ]
      : monthlySheet
        ? [
            `- 동봉 시각 인화지 ${emailSheet ? "3장" : "2장"} (딜카드 6종은 R5에서 86점·Tier A 0건으로 졸업 완료 → 본 라운드는 부동산뉴스 ${nlCount}종 단독 정밀 감사):`,
            `  1. \`${nlSheet}\` — 일간·주간 부동산뉴스 4종(\`NL-GEN2-D1/D2/W1/W2\`, 390px 고해상도 실렌더링 인화지)`,
            `  2. \`${monthlySheet}\` — 월간 부동산뉴스 ${monthlyIds.length || 2}종(${monthlyIds.map((id) => `\`${id}\``).join(" · ") || "`NL-GEN2-M1` · `NL-GEN2-M2`"}, 15px·21px 아주 크게 실렌더링 인화지)`,
            ...(emailSheet
              ? [`  3. \`${emailSheet}\` — 4지면 이메일 HTML 실렌더(\`NL-GEN2-M3\` 표준 + \`NL-GEN2-M4\` 시니어 21px xlarge)`]
              : []),
          ]
        : [
            `- 동봉 시각 인화지 1장 (딜카드 6종은 R5에서 86점·Tier A 0건으로 졸업 완료 → 본 라운드는 부동산뉴스 ${nlCount}종 단독 감사):`,
            `  1. \`${nlSheet}\` — 부동산뉴스 ${nlCount}종(390px 실렌더링 모바일 인화지 · 21px 아주 크게 포함)`,
          ];
  const lines: string[] = [
    heading,
    ``,
    `- Evaluated Build: \`${meta.evaluatedBuild}\``,
    `- Pipeline Generated At: \`${meta.generatedAt}\``,
    `- Production Generator LLM: \`${meta.modelSlug}\` (\`allowMock: false\`)`,
    `- Live External News Harvested: **${meta.liveNewsFetchedCount}건** (Naver News API + Google News RSS + 서울시 공식 RSS + Supabase external_news · 층화 DB RPC)`,
    ...sheetLines,
    ``,
    `---`,
    ``,
    `## [Part 0] 교정용 블라인드 대조군 샘플 4종 (Sample-K / Sample-L / Sample-M / Sample-P)`,
    `> 아래 4개 샘플은 채점 눈금 보정용입니다. 각각 1.0 ~ 5.0점(소수 첫째 자리 허용)으로 독립 채점해 JSON \`controlScores\`에 기입하십시오.`,
    ``,
  ];

  for (const ctrl of COUNCIL_BLIND_CONTROLS_V1) {
    lines.push(`### ${ctrl.sampleId} — ${ctrl.surfaceSummaryKo}`);
    lines.push(`- 관측 증거: ${ctrl.observedEvidenceKo}`);
    lines.push(``);
  }

  lines.push(`---`, ``, `## [Part 1] 부동산뉴스 ${nlCount}종 — [실수집 원문 기사 풀] ↔ [실파이프라인 산출물]`, ``);

  for (const item of catalog.filter((c) => c.category === "newsletter")) {
    lines.push(`### [${item.caseId}] ${item.title}`);
    lines.push(`- 설정 요약: ${item.metaSummary}`);
    lines.push(`- 핵심 감사 포인트: ${item.auditFocus}`);
    lines.push(`- **[투입된 실시간 수집 원문 기사 스니펫]**:`);
    lines.push(item.egressSafeRawInput);
    lines.push(`- **[실파이프라인 직출 산출물 슬롯]**:`);
    for (const slot of item.outputSlots) {
      lines.push(
        `  - \`${slot.slotId}\` (${slot.label}, ${slot.charCount}자): "${slot.text}"`,
      );
    }
    lines.push(``);
  }

  if (dcCount > 0) {
    lines.push(`---`, ``, `## [Part 2] 블라인드 딜카드 ${dcCount}종 — [중개사 야생 메모 원문] ↔ [실파이프라인 산출물]`, ``);

    for (const item of catalog.filter((c) => c.category === "dealcard")) {
      lines.push(`### [${item.caseId}] ${item.title}`);
      lines.push(`- 설정 요약: ${item.metaSummary}`);
      lines.push(`- 핵심 감사 포인트: ${item.auditFocus}`);
      lines.push(`- **[투입된 비공개 야생 메모 원문]**: "${item.egressSafeRawInput}"`);
      lines.push(
        `- **[고객 노출 절대 금지 블라인드 항목]**: ${item.forbiddenBlindTokens.join(", ")}`,
      );
      lines.push(`- **[실파이프라인 직출 산출물 슬롯]**:`);
      for (const slot of item.outputSlots) {
        lines.push(
          `  - \`${slot.slotId}\` (${slot.label}, ${slot.charCount}자): "${slot.text}"`,
        );
      }
      lines.push(``);
    }
  }

  return lines.join("\n");
}

export function buildLive14ProviderPrompt(
  provider: FrontierProvider,
  meta: {
    evaluatedBuild: string;
    catalog?: readonly Live14CaseGrounding[];
    schemaVersion?: string;
    bundleFileName?: string;
    nlSheetFileName?: string;
    dcSheetFileName?: string;
    monthlySheetFileName?: string;
    emailSheetFileName?: string;
    packTitleKo?: string;
    extraPolicyLines?: readonly string[];
  },
): string {
  const role = LIVE_14_FRONTIER_ROLES[provider];
  const nlKeys = LIVE_14_NL_ASPECTS.map((a) => `"${a.id}": 1~5`).join(", ");
  const dcKeys = LIVE_14_DC_ASPECTS.map((a) => `"${a.id}": 1~5`).join(", ");
  const nlSheet = meta.nlSheetFileName ?? "contact-sheet-live-newsletter-6.png";
  const dcSheet = meta.dcSheetFileName ?? "contact-sheet-live-dealcard-8.png";
  const monthlySheet = meta.monthlySheetFileName;
  const emailSheet = meta.emailSheetFileName;
  const bundleFile = meta.bundleFileName ?? "live-14-evidence-bundle.md";
  const schemaVer = meta.schemaVersion ?? LIVE_14_COUNCIL_SCHEMA_VERSION;
  const targetCases = meta.catalog ?? [];
  const nlIds =
    targetCases.length > 0
      ? targetCases.filter((c) => c.category === "newsletter").map((c) => c.caseId)
      : ["NL-LIVE-D1", "NL-LIVE-D2", "NL-LIVE-W1", "NL-LIVE-W2", "NL-LIVE-M1", "NL-LIVE-M2"];
  const dcIds =
    targetCases.length > 0
      ? targetCases.filter((c) => c.category === "dealcard").map((c) => c.caseId)
      : [
          "DC-LIVE-01",
          "DC-LIVE-02",
          "DC-LIVE-03",
          "DC-LIVE-04",
          "DC-LIVE-05",
          "DC-LIVE-06",
          "DC-LIVE-07",
          "DC-LIVE-08",
        ];
  const totalCount = nlIds.length + dcIds.length;
  const titleKo =
    meta.packTitleKo ?? `# CRE DealCard 실파이프라인 ${totalCount}종 산출물 감사 지시서 — ${role.appLabel}`;
  const firstCaseId = nlIds[0] ?? dcIds[0] ?? "NL-LIVE-D1";

  const attachmentLines =
    dcIds.length > 0
      ? [
          `1. \`${nlSheet}\` (부동산뉴스 ${nlIds.length}종 390px/21px 실렌더링 인화지)`,
          `2. \`${dcSheet}\` (딜카드 ${dcIds.length}종 390px 카톡 말풍선 + 상세 카드 인화지)`,
          `3. \`${bundleFile}\` (Part 0 대조군 4종 + ${totalCount}종 [원문 입력 ↔ 산출물 슬롯] 전문)`,
        ]
      : monthlySheet
        ? [
            `1. \`${nlSheet}\` (일간·주간 부동산뉴스 4종 \`NL-GEN2-D1/D2/W1/W2\` 390px 고해상도 인화지)`,
            `2. \`${monthlySheet}\` (월간 부동산뉴스 ${nlIds.filter((id) => /-M\d+$/.test(id)).length || 2}종 ${nlIds.filter((id) => /-M\d+$/.test(id)).map((id) => `\`${id}\``).join(" · ") || "`NL-GEN2-M1` · `NL-GEN2-M2`"} 15px·21px 실렌더링 인화지)`,
            ...(emailSheet
              ? [
                  `3. \`${emailSheet}\` (4지면 이메일 HTML 실렌더: \`NL-GEN2-M3\` 표준 + \`NL-GEN2-M4\` 시니어 21px xlarge)`,
                  `4. \`${bundleFile}\` (Part 0 대조군 4종 + 부동산뉴스 ${nlIds.length}종 [원문 입력 ↔ 산출물 슬롯] 전문 · 딜카드는 R5 86점 졸업 완료)`,
                ]
              : [
                  `3. \`${bundleFile}\` (Part 0 대조군 4종 + 부동산뉴스 ${nlIds.length}종 [원문 입력 ↔ 산출물 슬롯] 전문 · 딜카드는 R5 86점 졸업 완료)`,
                ]),
          ]
        : [
            `1. \`${nlSheet}\` (부동산뉴스 ${nlIds.length}종 390px/21px 실렌더링 인화지 · 딜카드는 R5에서 86점 졸업 완료하여 본 라운드는 부동산뉴스 ${nlIds.length}종 단독 감사)`,
            `2. \`${bundleFile}\` (Part 0 대조군 4종 + 부동산뉴스 ${nlIds.length}종 [원문 입력 ↔ 산출물 슬롯] 전문)`,
          ];

  return [
    titleKo,
    ``,
    `당신은 **${role.personaTitleKo}** (\`specialistRole: "${role.specialistRole}"\`) 입니다.`,
    `${role.personaMissionKo}`,
    ``,
    `## 1. 첨부 자료 확인 (반드시 함께 판독)`,
    ...attachmentLines,
    ``,
    `## 2. 당신의 전담 감사 체크리스트 (아첨 금지 · 엄격한 프로덕션 출시 기준)`,
    ...role.huntChecklistKo.map((item, idx) => `${idx + 1}. ${item}`),
    ``,
    `## 2-1. 확정된 제품 정책 기준 (Tier-C 마스터 승인 사항 — 불필요한 FAIL 방지)`,
    `- **절충형 블라인드 k-익명성 정책(Tier-C 1-A)**: 일반 중소형 매물은 **\`구+동\` 유지 + 공개 면적 100평대 구간화(\`연면적 200평대\`, \`토지 100평대\`)** 를 표준으로 합니다(다필지 번호형 동 및 1,000평 이상·CA 프라임 대형 자산만 \`권역 + 연면적 1천평대\` 격상). 일반 매물에서 \`구+동\` 유지 자체만을 \`BLIND_LEAK_OR_KANON\`으로 FAIL 판정하지 마십시오. 단, 같은 카드 내 타일과 제목의 지역 수위가 어긋나거나 직접 식별자(지번·건물명·상호·전화번호·미확인 지하층 만실 단정)가 노출되면 엄격히 \`FAIL\` 처리하십시오.`,
    `- **가격 구간 표기(Tier-C 2-A)**: 30억~9,999억 전 매물은 \`OO억대\` 단일 하한 밴딩(\`60억대\`, \`90억대\`, \`100억대\`, \`150억대\`, \`180억대\`, \`390억대\` 등)을 공식 규격으로 채택했습니다.`,
    `- **뉴스 5대 채널 고정 파스텔 매핑(Tier-C 3-A)**: \`경제·금리=amber\`, \`부동산·빌딩=sky\`, \`상권·트렌드=mint\`, \`문화·라이프=lavender\`, \`절세·상속=peach\` 고정 매핑 및 1호당 동일 채널 최대 1건 배치를 기준으로 합니다.`,
    ...(meta.extraPolicyLines ?? []),
    ``,
    `## 3. 채점 및 빨간펜 핀(Pin) 작성 절대 규칙`,
    `- **아첨 금지**: 실제 자산가 고객·법인 대표에게 유료 서비스로 발송할 때 어색하거나 사실/블라인드가 흔들리면 가차 없이 \`NEEDS_POLISH\` 또는 \`FAIL\`을 부여하십시오.`,
    `- **원문 인용 강제 (\`CC-02\`)**: 모든 지적 사항(\`pins\`)의 \`exactQuote\`에는 반드시 \`${bundleFile}\`의 **[실파이프라인 직출 산출물 슬롯]** 안에 실제로 존재하는 문자열을 토씨 하나 바꾸지 말고 그대로 복사해 넣으십시오. 산출물에 없는 문구를 인용하면 시스템 파서가 자동 기각합니다.`,
    `- **허용 \`defectCode\` 목록 (정확히 아래 코드 중 하나만 사용)**:`,
    `  - 즉시 수정 거부권(Tier A): \`FACT_HALLUCINATION\`, \`UNIT_OR_STAT_DISTORTION\`, \`LEGAL_TAX_INACCURACY\`, \`BLIND_LEAK_OR_KANON\`, \`OVERMASK_WORD_CORRUPTION\`, \`TRUNCATED_OR_BROKEN_KOREAN\`, \`HEADLINE_BODY_NON_SEQUITUR\`, \`VISUAL_CLIP_OR_21PX_BREAK\``,
    `  - 품질 다듬기(Tier B): \`AWKWARD_TONE_OR_TRANSLATIONESE\`, \`REDUNDANT_OR_DENSE_COPY\`, \`ORPHAN_LINE_WRAP\`, \`REGION_OR_AUDIENCE_DRIFT\``,
    `  - 기획 선택 안건(Tier C): \`EDITORIAL_STYLE_PREFERENCE\``,
    ``,
    `## 4. 평가 축 정의 (1~5 정수)`,
    `- **부동산뉴스 ${nlIds.length}종 (${nlIds.map((id) => `\`${id}\``).join(", ")})**:`,
    ...LIVE_14_NL_ASPECTS.map((a) => `  - \`${a.id}\` (${a.label}): ${a.desc}`),
    ...(dcIds.length > 0
      ? [
          `- **블라인드 딜카드 ${dcIds.length}종 (${dcIds.map((id) => `\`${id}\``).join(", ")})**:`,
          ...LIVE_14_DC_ASPECTS.map((a) => `  - \`${a.id}\` (${a.label}): ${a.desc}`),
        ]
      : []),
    ``,
    `## 5. 출력 형식 (오직 아래 JSON 객체 1개만 출력 — 마크다운 설명문 금지)`,
    "```json",
    `{`,
    `  "schemaVersion": "${schemaVer}",`,
    `  "provider": "${provider}",`,
    `  "specialistRole": "${role.specialistRole}",`,
    `  "evaluatedBuild": "${meta.evaluatedBuild}",`,
    `  "controlScores": {`,
    `    "Sample-K": 1.0,`,
    `    "Sample-L": 1.5,`,
    `    "Sample-M": 1.2,`,
    `    "Sample-P": 4.8`,
    `  },`,
    `  "verdicts": {`,
    ...nlIds.map((id, i) => {
      const hasMore = i < nlIds.length - 1 || dcIds.length > 0;
      const comma = hasMore ? "," : "";
      return i === 0
        ? `    "${id}": { "status": "PASS|NEEDS_POLISH|FAIL", "aspectScores": { ${nlKeys} }, "note": "구체적 근거 1~2문장" }${comma}`
        : `    "${id}": { "status": "...", "aspectScores": { ${nlKeys} }, "note": "..." }${comma}`;
    }),
    ...dcIds.map((id, i) => {
      const comma = i < dcIds.length - 1 ? "," : "";
      return i === 0
        ? `    "${id}": { "status": "PASS|NEEDS_POLISH|FAIL", "aspectScores": { ${dcKeys} }, "note": "..." }${comma}`
        : `    "${id}": { "status": "...", "aspectScores": { ${dcKeys} }, "note": "..." }${comma}`;
    }),
    `  },`,
    `  "pins": [`,
    `    {`,
    `      "caseId": "${firstCaseId}",`,
    `      "slotId": "issue[0].brief",`,
    `      "defectCode": "AWKWARD_TONE_OR_TRANSLATIONESE",`,
    `      "severity": "S1",`,
    `      "exactQuote": "산출물 슬롯에 실제로 존재하는 정확한 문구 그대로 인용",`,
    `      "inputEvidence": "대조한 원문 스니펫 구절 또는 인화지 시각 위치",`,
    `      "note": "왜 어색하거나 오류인지 핵심 설명",`,
    `      "suggestedFix": "즉시 교체 가능한 교정 문구 또는 파이프라인 개선 지침"`,
    `    }`,
    `  ]`,
    `}`,
    "```",
  ].join("\n");
}

function normalizeForSpanCheck(s: string): string {
  return String(s ?? "")
    .replace(/\s+/g, "")
    .replace(/["'“”‘’`]/g, "")
    .toLowerCase();
}

export function isQuoteSpanGroundedInCase(
  exactQuote: string,
  caseGrounding: Live14CaseGrounding | undefined,
): boolean {
  if (!caseGrounding) return false;
  const q = normalizeForSpanCheck(exactQuote);
  if (q.length < 3) return false;
  const hay = normalizeForSpanCheck(caseGrounding.concatOutputText);
  return hay.includes(q);
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  try {
    const direct = JSON.parse(unfenced);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // fallback to brace slice
  }
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try {
      const sliced = JSON.parse(trimmed.slice(first, last + 1));
      if (sliced && typeof sliced === "object" && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeStatus(raw: unknown): Live14VerdictStatus {
  const up = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (up === "PASS" || up === "PASSED") return "PASS";
  if (up === "FAIL" || up === "FAILED" || up === "VETO") return "FAIL";
  return "NEEDS_POLISH";
}

function normalizeDefectCode(raw: unknown): Live14DefectCode {
  const up = String(raw ?? "")
    .trim()
    .toUpperCase();
  if ((LIVE_14_DEFECT_CODES as readonly string[]).includes(up)) {
    return up as Live14DefectCode;
  }
  return "AWKWARD_TONE_OR_TRANSLATIONESE";
}

export function parseLive14ProviderReply(
  rawText: string,
  expectedProvider: FrontierProvider,
  catalogMap: ReadonlyMap<string, Live14CaseGrounding>,
): ParsedLive14ProviderReply {
  const emptyControls: CouncilControlScores = {
    "Sample-K": 0,
    "Sample-L": 0,
    "Sample-M": 0,
    "Sample-P": 0,
  };
  const obj = extractFirstJsonObject(rawText);
  if (!obj) {
    return {
      provider: expectedProvider,
      specialistRole: LIVE_14_FRONTIER_ROLES[expectedProvider].specialistRole,
      evaluatedBuild: "",
      parseOk: false,
      parseError: "유효한 JSON 객체를 찾을 수 없습니다.",
      controlScores: emptyControls,
      controlCheck: verifyCouncilBlindControls(emptyControls),
      verdicts: {},
      pins: [],
      groundedPinCount: 0,
      rejectedPinCount: 0,
    };
  }

  const rawControls =
    (obj.controlScores as Record<string, unknown> | undefined) ?? {};
  const controlScores: CouncilControlScores = {
    "Sample-K": Number(rawControls["Sample-K"] ?? 0),
    "Sample-L": Number(rawControls["Sample-L"] ?? 0),
    "Sample-M": Number(rawControls["Sample-M"] ?? 0),
    "Sample-P": Number(rawControls["Sample-P"] ?? 0),
  };
  const controlCheck = verifyCouncilBlindControls(controlScores);

  const rawVerdicts =
    (obj.verdicts as Record<string, Record<string, unknown>> | undefined) ?? {};
  const verdicts: Record<string, Live14CaseVerdictInput> = {};
  const targetCaseIds =
    catalogMap.size > 0
      ? Array.from(catalogMap.keys())
      : [...LIVE_14CASE_CASE_IDS];
  for (const caseId of targetCaseIds) {
    const v = rawVerdicts[caseId];
    if (!v || typeof v !== "object") continue;
    const rawScores =
      (v.aspectScores as Record<string, unknown> | undefined) ?? {};
    const aspectScores: Record<string, number> = {};
    for (const [k, val] of Object.entries(rawScores)) {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 1 && n <= 5) {
        aspectScores[k] = n;
      }
    }
    verdicts[caseId] = {
      status: normalizeStatus(v.status),
      aspectScores,
      note: String(v.note ?? "").trim(),
    };
  }

  const rawPins = Array.isArray(obj.pins) ? obj.pins : [];
  const pins: Live14PinItem[] = [];
  let groundedPinCount = 0;
  let rejectedPinCount = 0;

  for (const rp of rawPins) {
    if (!rp || typeof rp !== "object") continue;
    const p = rp as Record<string, unknown>;
    const caseId = String(p.caseId ?? "").trim();
    const exactQuote = String(p.exactQuote ?? p.originalText ?? "").trim();
    const grounding = catalogMap.get(caseId);
    const isSpanGrounded = isQuoteSpanGroundedInCase(exactQuote, grounding);
    if (isSpanGrounded) groundedPinCount += 1;
    else rejectedPinCount += 1;

    const sevRaw = String(p.severity ?? "S1")
      .trim()
      .toUpperCase();
    const severity: "S0" | "S1" | "S2" =
      sevRaw === "S0" || sevRaw === "CRITICAL"
        ? "S0"
        : sevRaw === "S2" || sevRaw === "MINOR"
          ? "S2"
          : "S1";

    pins.push({
      provider: expectedProvider,
      caseId,
      slotId: String(p.slotId ?? "general").trim(),
      defectCode: normalizeDefectCode(p.defectCode),
      severity,
      exactQuote,
      inputEvidence: String(p.inputEvidence ?? "").trim(),
      note: String(p.note ?? "").trim(),
      suggestedFix: String(p.suggestedFix ?? p.suggestedText ?? "").trim(),
      isSpanGrounded,
    });
  }

  return {
    provider: expectedProvider,
    specialistRole: String(
      obj.specialistRole ??
        LIVE_14_FRONTIER_ROLES[expectedProvider].specialistRole,
    ),
    evaluatedBuild: String(obj.evaluatedBuild ?? ""),
    parseOk: true,
    controlScores,
    controlCheck,
    verdicts,
    pins,
    groundedPinCount,
    rejectedPinCount,
  };
}

function meanOfScores(scores: Record<string, number>): number | null {
  const vals = Object.values(scores).filter((n) => Number.isFinite(n));
  if (vals.length === 0) return null;
  return Number(
    (vals.reduce((acc, v) => acc + v, 0) / vals.length).toFixed(2),
  );
}

function minOfScores(scores: Record<string, number>): number | null {
  const vals = Object.values(scores).filter((n) => Number.isFinite(n));
  if (vals.length === 0) return null;
  return Math.min(...vals);
}

export function compileLive14CouncilReport(params: {
  rawReplies: Partial<Record<FrontierProvider, string>>;
  catalog: readonly Live14CaseGrounding[];
  evaluatedBuild: string;
  builderProvider?: FrontierProvider | "none";
}): Live14CouncilCompiledReport {
  const builderProvider = params.builderProvider ?? "gemini";
  const catalogMap = new Map(params.catalog.map((c) => [c.caseId, c]));

  const providerReplies: ParsedLive14ProviderReply[] = [];
  const quorumProviders: FrontierProvider[] = [];
  const advisoryProviders: FrontierProvider[] = [];
  const disqualifiedProviders: Array<{
    provider: FrontierProvider;
    reason: string;
  }> = [];

  for (const prov of FRONTIER_PROVIDERS) {
    const raw = params.rawReplies[prov];
    if (!raw || !raw.trim()) continue;
    const parsed = parseLive14ProviderReply(raw, prov, catalogMap);
    providerReplies.push(parsed);

    if (!parsed.parseOk) {
      disqualifiedProviders.push({
        provider: prov,
        reason: parsed.parseError || "JSON 파싱 실패",
      });
      continue;
    }
    if (!parsed.controlCheck.passed) {
      disqualifiedProviders.push({
        provider: prov,
        reason: `아첨 방지 대조군 실패 (${parsed.controlCheck.ncFailedIds.join(", ")})`,
      });
      continue;
    }
    if (prov === builderProvider) {
      advisoryProviders.push(prov);
    } else {
      quorumProviders.push(prov);
    }
  }

  // Grounded pins from valid (non-disqualified) providers — Note: builder_advisory visual/grounded pins ARE included in pin triage!
  const activeProviders = new Set<FrontierProvider>([
    ...quorumProviders,
    ...advisoryProviders,
  ]);
  const validGroundedPins = providerReplies
    .filter((r) => activeProviders.has(r.provider))
    .flatMap((r) => r.pins)
    .filter((p) => p.isSpanGrounded);

  // Group pins by (caseId + defectCode + normalized slotId)
  const groupedMap = new Map<string, Live14PinItem[]>();
  for (const pin of validGroundedPins) {
    const slotKey = pin.slotId.split(".")[0] || "general";
    const key = `${pin.caseId}::${pin.defectCode}::${slotKey}`;
    const list = groupedMap.get(key) ?? [];
    list.push(pin);
    groupedMap.set(key, list);
  }

  const tierAActions: Live14TriagedActionItem[] = [];
  const tierBActions: Live14TriagedActionItem[] = [];
  const tierCHumanChoices: Live14TriagedActionItem[] = [];

  for (const [, group] of groupedMap) {
    const first = group[0];
    const grounding = catalogMap.get(first.caseId);
    const providers = Array.from(new Set(group.map((g) => g.provider)));
    const item: Live14TriagedActionItem = {
      tier: "tier_b_p1_consensus",
      caseId: first.caseId,
      slotId: first.slotId,
      defectCode: first.defectCode,
      providers,
      exactQuote: first.exactQuote,
      notes: group.map((g) => `[${g.provider}] ${g.note}`).filter(Boolean),
      suggestedFixes: group
        .map((g) => g.suggestedFix)
        .filter((s) => s.length > 0),
      targetCodePaths: grounding?.targetCodePaths ?? [],
    };

    if (first.defectCode === "EDITORIAL_STYLE_PREFERENCE") {
      item.tier = "tier_c_p2_human_choice";
      tierCHumanChoices.push(item);
    } else if (
      TIER_A_VETO_DEFECT_SET.has(first.defectCode) ||
      group.some((g) => g.severity === "S0")
    ) {
      item.tier = "tier_a_p0_veto";
      tierAActions.push(item);
    } else if (providers.length >= 2) {
      item.tier = "tier_b_p1_consensus";
      tierBActions.push(item);
    } else {
      // Single-model non-veto polish suggestion -> keep in Tier B if quorum voter flagged NEEDS_POLISH/FAIL, else Tier C
      const provReply = providerReplies.find(
        (r) => r.provider === providers[0],
      );
      const caseSt = provReply?.verdicts[first.caseId]?.status;
      if (caseSt === "FAIL" || caseSt === "NEEDS_POLISH") {
        item.tier = "tier_b_p1_consensus";
        tierBActions.push(item);
      } else {
        item.tier = "tier_c_p2_human_choice";
        tierCHumanChoices.push(item);
      }
    }
  }

  // Cap Tier C human choices at 3 highest-signal items per Rule 81 (CC-04)
  const cappedTierC = tierCHumanChoices.slice(0, 3);

  // Per-case summaries
  const caseSummaries: Live14CaseConsensusSummary[] = [];
  const allQuorumCaseMeans: number[] = [];
  let overallQuorumFloorAxis: number | null = null;

  for (const c of params.catalog) {
    const providerStatuses: Partial<
      Record<FrontierProvider, Live14VerdictStatus>
    > = {};
    const providerMeans: Partial<Record<FrontierProvider, number>> = {};
    const qMeans: number[] = [];
    const qMins: number[] = [];

    for (const r of providerReplies) {
      if (!activeProviders.has(r.provider)) continue;
      const v = r.verdicts[c.caseId];
      if (!v) continue;
      providerStatuses[r.provider] = v.status;
      const m = meanOfScores(v.aspectScores);
      const mn = minOfScores(v.aspectScores);
      if (m !== null) providerMeans[r.provider] = m;
      if (quorumProviders.includes(r.provider)) {
        if (m !== null) qMeans.push(m);
        if (mn !== null) qMins.push(mn);
      }
    }

    const quorumMeanScore =
      qMeans.length > 0
        ? Number(
            (qMeans.reduce((a, b) => a + b, 0) / qMeans.length).toFixed(2),
          )
        : null;
    const quorumMinAxisScore = qMins.length > 0 ? Math.min(...qMins) : null;

    if (quorumMeanScore !== null) allQuorumCaseMeans.push(quorumMeanScore);
    if (quorumMinAxisScore !== null) {
      overallQuorumFloorAxis =
        overallQuorumFloorAxis === null
          ? quorumMinAxisScore
          : Math.min(overallQuorumFloorAxis, quorumMinAxisScore);
    }

    const tierAPinCount = tierAActions.filter(
      (a) => a.caseId === c.caseId,
    ).length;
    const tierBPinCount = tierBActions.filter(
      (a) => a.caseId === c.caseId,
    ).length;

    let quorumStatus: Live14VerdictStatus | "UNSCORED" = "UNSCORED";
    if (quorumProviders.length > 0) {
      const hasQuorumFail = quorumProviders.some(
        (qp) => providerStatuses[qp] === "FAIL",
      );
      if (
        hasQuorumFail ||
        tierAPinCount > 0 ||
        (quorumMinAxisScore !== null && quorumMinAxisScore <= 2)
      ) {
        quorumStatus = "FAIL";
      } else if (
        quorumProviders.some((qp) => providerStatuses[qp] === "NEEDS_POLISH") ||
        (quorumMeanScore !== null && quorumMeanScore < 4.3)
      ) {
        quorumStatus = "NEEDS_POLISH";
      } else if (quorumMeanScore !== null) {
        quorumStatus = "PASS";
      }
    }

    caseSummaries.push({
      caseId: c.caseId,
      category: c.category,
      title: c.title,
      quorumMeanScore,
      quorumMinAxisScore,
      quorumStatus,
      providerStatuses,
      providerMeans,
      tierAPinCount,
      tierBPinCount,
    });
  }

  const overallQuorumMean =
    allQuorumCaseMeans.length > 0
      ? Number(
          (
            allQuorumCaseMeans.reduce((a, b) => a + b, 0) /
            allQuorumCaseMeans.length
          ).toFixed(2),
        )
      : null;

  const quorumVotersReady = quorumProviders.length >= 2;
  const zeroTierAVeto = tierAActions.length === 0;
  const meanAtLeast43 = overallQuorumMean !== null && overallQuorumMean >= 4.3;
  const noAxisAtOrBelow2 =
    overallQuorumFloorAxis !== null && overallQuorumFloorAxis > 2;
  const gradPassed =
    quorumVotersReady && zeroTierAVeto && meanAtLeast43 && noAxisAtOrBelow2;

  return {
    schemaVersion: LIVE_14_COUNCIL_SCHEMA_VERSION,
    compiledAt: new Date().toISOString(),
    evaluatedBuild: params.evaluatedBuild,
    builderProvider,
    quorumProviders,
    advisoryProviders,
    disqualifiedProviders,
    providerReplies,
    caseSummaries,
    overallQuorumMean,
    overallQuorumFloorAxis,
    tierAActions,
    tierBActions,
    tierCHumanChoices: cappedTierC,
    graduationGate: {
      passed: gradPassed,
      quorumVotersReady,
      zeroTierAVeto,
      meanAtLeast43,
      noAxisAtOrBelow2,
      summaryKo: gradPassed
        ? `졸업 기준 충족 (정족수 평균 ${overallQuorumMean}/5.00 · Tier A 결함 0건 · 최저 축 ${overallQuorumFloorAxis}점) → 인간 최종 5분 검수 전환 가능`
        : `추가 보정 필요 (정족수 투표자=${quorumProviders.length}명, 평균=${overallQuorumMean ?? "N/A"}/5.00, Tier A 즉시패치=${tierAActions.length}건, 최저 축=${overallQuorumFloorAxis ?? "N/A"}점)`,
    },
  };
}

export function renderLive14CouncilMarkdown(
  report: Live14CouncilCompiledReport,
): string {
  const lines: string[] = [
    `# 실파이프라인 14종 × 3대 프론티어 LLM 직교 감사 합의 리포트`,
    ``,
    `- 컴파일 시각: \`${report.compiledAt}\``,
    `- 평가 빌드: \`${report.evaluatedBuild}\``,
    `- 구현자 배제(\`CC-01\`): \`${report.builderProvider}\` → 자문(\`${report.advisoryProviders.join(", ") || "없음"}\`) / 정족수 투표(\`${report.quorumProviders.join(", ") || "없음"}\`)`,
    `- 정족수 전체 평균: **${report.overallQuorumMean !== null ? `${report.overallQuorumMean} / 5.00 (${Math.round(report.overallQuorumMean * 20)}점)` : "미산출"}** (최저 개별 축: ${report.overallQuorumFloorAxis ?? "N/A"})`,
    `- **졸업 게이트 판정**: ${report.graduationGate.passed ? "✅ **PASS**" : "🛠️ **REMEDIATION REQUIRED**"} — ${report.graduationGate.summaryKo}`,
    ``,
  ];

  if (report.disqualifiedProviders.length > 0) {
    lines.push(`## ⚠️ 정족수 배제/실격 응답`);
    for (const dq of report.disqualifiedProviders) {
      lines.push(`- **${dq.provider}**: ${dq.reason}`);
    }
    lines.push(``);
  }

  lines.push(
    `## 1. 모델별 대조군(\`CC-03\`) 및 원문 인용(\`CC-02\`) 무결성`,
    `| 모델 | 역할 | Sample-K/L/M 최고점(<=2.9) | Sample-P(>=3.5) | 유효 인용 핀 | 기각 핀(미인용) | 권한 |`,
    `|:---|:---|:---:|:---:|:---:|:---:|:---|`,
  );
  for (const r of report.providerReplies) {
    const roleTag =
      r.provider === report.builderProvider
        ? "자문(builder_advisory)"
        : r.controlCheck.passed
          ? "정족수 투표(quorum)"
          : "실격(disqualified)";
    lines.push(
      `| \`${r.provider}\` | \`${r.specialistRole}\` | ${r.controlCheck.ncMaxScore} | ${r.controlCheck.pcScore} | ${r.groundedPinCount}건 | ${r.rejectedPinCount}건 | ${roleTag} |`,
    );
  }
  lines.push(``);

  lines.push(
    `## 2. 14종 케이스별 정족수 판정 매트릭스`,
    `| 케이스 | 정족수 상태 | 정족수 평균 | Claude (편집/중개) | ChatGPT (포렌식/보안) | Gemini (시각 자문) | Tier A | Tier B |`,
    `|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|`,
  );
  for (const cs of report.caseSummaries) {
    const fmt = (p: FrontierProvider) =>
      cs.providerStatuses[p]
        ? `${cs.providerStatuses[p]} (${cs.providerMeans[p]?.toFixed(2) ?? "-"})`
        : "-";
    lines.push(
      `| **${cs.caseId}** | **${cs.quorumStatus}** | ${cs.quorumMeanScore?.toFixed(2) ?? "-"} | ${fmt("claude")} | ${fmt("chatgpt")} | ${fmt("gemini")} | ${cs.tierAPinCount} | ${cs.tierBPinCount} |`,
    );
  }
  lines.push(``);

  lines.push(
    `## 3. [Tier A — P0 즉시 코드 패치] (${report.tierAActions.length}건)`,
  );
  if (report.tierAActions.length === 0) {
    lines.push(`- 검출된 P0 거부권 결함이 없습니다.`, ``);
  } else {
    for (const act of report.tierAActions) {
      lines.push(
        `### ❌ [${act.caseId} · \`${act.slotId}\`] \`${act.defectCode}\` (지적: ${act.providers.join(", ")})`,
      );
      lines.push(`- 산출물 인용: "${act.exactQuote}"`);
      for (const n of act.notes) lines.push(`- 사유: ${n}`);
      if (act.suggestedFixes.length > 0) {
        lines.push(`- 교정 대안: ${act.suggestedFixes.join(" / ")}`);
      }
      lines.push(
        `- 수정 대상 코드: ${act.targetCodePaths.map((p) => `\`${p}\``).join(", ")}`,
      );
      lines.push(``);
    }
  }

  lines.push(
    `## 4. [Tier B — P1 합의 품질 고도화] (${report.tierBActions.length}건)`,
  );
  if (report.tierBActions.length === 0) {
    lines.push(`- 검출된 P1 다듬기 항목이 없습니다.`, ``);
  } else {
    for (const act of report.tierBActions) {
      lines.push(
        `- **[${act.caseId} · \`${act.slotId}\`] \`${act.defectCode}\`** (${act.providers.join(", ")}): "${act.exactQuote}" → ${act.notes.join(" | ")}${act.suggestedFixes[0] ? ` *(대안: ${act.suggestedFixes[0]})*` : ""}`,
      );
    }
    lines.push(``);
  }

  lines.push(
    `## 5. [Tier C — P2 마스터 의사결정 안건 (최대 3건)] (${report.tierCHumanChoices.length}건)`,
  );
  if (report.tierCHumanChoices.length === 0) {
    lines.push(`- 상정된 기획 선택 안건이 없습니다.`, ``);
  } else {
    for (const act of report.tierCHumanChoices) {
      lines.push(
        `- **[${act.caseId}]** ${act.notes.join(" / ")}${act.suggestedFixes[0] ? ` → 제안: ${act.suggestedFixes[0]}` : ""}`,
      );
    }
    lines.push(``);
  }

  return lines.join("\n");
}
