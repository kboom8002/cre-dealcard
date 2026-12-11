import {
  createSuccessEnvelope,
  type AgentInputEnvelope,
  type AgentOutputEnvelope,
  type MissingDataItem,
  type SourceRef,
} from "@/ai/envelope";
import {
  renderTf8Prompt,
  type MagazineCommentOutput,
  type MarketBriefingPolishOutput,
  type TaskFlow8PromptSpec,
} from "@/ai/schemas/magazine-taskflow";
import {
  getPreferredChannelLabels,
  normalizePreferredChannels,
  normalizePreferredRegions,
} from "@/domain/magazine/broker-preferences";
import {
  AXIOS_BRIEF_MAX_CHARS,
  AXIOS_TITLE_MAX_CHARS,
  ISSUE_CARD_COUNT,
  MARKET_BRIEFING_LINE_MAX_CHARS,
  POST_IT_TONES,
  charLength,
  extractArticleNumericEvidence,
  formatAxiosCardTitle,
  formatAxiosTwoLineBrief,
  condenseKoreanParagraph,
  formatMarketBriefingThreeBullets,
  formatSingleLineTitle,
} from "@/domain/magazine/issue-clustering";
import {
  TONE_STANCE_META,
  isCreRelevantArticle,
  normalizeNewsletterToneStance,
  resolveNewsChannel,
  type NewsPoolItem,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type { AxiosUnitIssue, PostItTone } from "@/domain/magazine/types";
import { findNumbersNotInContext } from "@/lib/magazine/ai-comment-schema";
import { sanitizeReaderText } from "@/lib/magazine/llm-guard";
import { stripUneditedFormatPlaceholders } from "@/lib/magazine/simple-format";

export const FORBIDDEN_SOLICITATION_PHRASES = [
  "100% 보장",
  "원금 보장",
  "수익 보장",
  "확정 수익",
  "무조건 상승",
  "반드시 오릅니다",
  "즉시 매수 권유",
  "절대 손해",
] as const;

export function stripForbiddenSolicitation(text: string): {
  cleaned: string;
  detected: string[];
} {
  let out = text;
  const detected: string[] = [];
  for (const phrase of FORBIDDEN_SOLICITATION_PHRASES) {
    if (out.includes(phrase)) {
      detected.push(phrase);
      out = out.split(phrase).join("면밀한 검토");
    }
  }
  return { cleaned: out, detected };
}

/**
 * M11 핀포인트 숫자 교정기:
 * 입력 FactBook(contextText)에 존재하지 않는 미출처 수치 주장(예: "전월 대비 18.4% 급증", "공실률 2.3%")이
 * 생성되었을 때 전체 텍스트를 폐기하지 않고 해당 수치 표현만 정성적 표현으로 핀포인트 치환한다.
 */
export function repairUngroundedNumbers(
  text: string,
  contextText: string,
): { repairedText: string; strippedNumbers: string[] } {
  const ungrounded = findNumbersNotInContext(text, contextText);
  if (ungrounded.length === 0) {
    return { repairedText: text, strippedNumbers: [] };
  }

  let out = text;
  const stripped: string[] = [];

  for (const numToken of ungrounded) {
    const escaped = numToken.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pctRegex = new RegExp(`${escaped}\\s*(?:%p|%|％|bp)`, "g");
    const priceRegex = new RegExp(
      `${escaped}\\s*(?:조\\s*원|조|억\\s*원|억|만\\s*원|만원|천\\s*만\\s*원|원)`,
      "g",
    );
    const countRegex = new RegExp(
      `${escaped}\\s*(?:평|㎡|건|배|개월|년|층|세대|호|점|명)`,
      "g",
    );

    let matched = false;
    // 근거 없는 가격·비율을 "합리적 수준"/"시장 평균 범위" 같은 미화 문구로 절대 치환·창작하지 않고 구절 자체를 제거한다
    const priceClauseRegex = new RegExp(`[^\\n,.;]*${priceRegex.source}[^\\n,.;]*[,.]?`, "g");
    const pctClauseRegex = new RegExp(`[^\\n,.;]*${pctRegex.source}[^\\n,.;]*[,.]?`, "g");
    if (priceRegex.test(out)) {
      out = out.replace(priceClauseRegex, "");
      matched = true;
    }
    if (pctRegex.test(out)) {
      out = out.replace(pctClauseRegex, "");
      matched = true;
    }
    if (countRegex.test(out)) {
      out = out.replace(countRegex, "");
      matched = true;
    }
    if (matched) {
      stripped.push(numToken);
    }
  }

  return {
    repairedText: out
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{2,}/g, "\n")
      .replace(/\s+([.,])/g, "$1")
      .trim(),
    strippedNumbers: stripped,
  };
}

export type NewsletterVoicePreset = "calm_advisor" | "field_broker" | "yield_focused";
export type { NewsletterToneStance };

const TONE_STANCE_PROMPT_RULES: Readonly<
  Record<
    NewsletterToneStance,
    {
      label: string;
      headlineRule: string;
      briefingRule: string;
      clusterSoWhatRule: string;
      dealCommentRule: string;
    }
  >
> = {
  positive: {
    label: TONE_STANCE_META.positive.label,
    headlineRule:
      "회복 신호·금리 안착·실수요 유입 흐름을 차분한 PB 레터 어조로 앞세우십시오(단, 원금 보장·무조건 상승·급등·대박 등 과장·단정 금지어는 절대 금지).",
    briefingRule:
      "1줄차에는 매수·답사 문의 회복 흐름을, 2줄차에는 실거래·금리·임대 안정 등 검증된 수치·근거를 배치하고, 3줄차에는 대지 가치와 임차 안정성이 확인된 매물 선별 기준을 명사형 개조식(줄당 44자 이내)으로 정리하십시오.",
    clusterSoWhatRule:
      "1문장은 원문 수치·사실을 왜곡 없이 그대로 적고, 2문장은 그 사실에서 직접 이어지는 대출이자 완화·임차 수요 변화 영향을 자연스럽게 설명하십시오.",
    dealCommentRule:
      "도로 접면·역세권 동선·임차 업종 안정성 등 검증된 물리 팩트와 현금흐름 매력을 과장 없이 담백하게 부각하십시오.",
  },
  neutral: {
    label: TONE_STANCE_META.neutral.label,
    headlineRule:
      "과열이나 위축 어느 한쪽으로 치우치지 않고 '옥석 가리기·선별 흐름·조건 비교' 관점의 차분한 제목으로 작성하십시오.",
    briefingRule:
      "1줄차에는 입지별 선별 흐름을, 2줄차에는 회복 지표와 유의할 변수를 균형 있게 담고, 3줄차에는 임차 안정성과 수익 구조 비교 기준을 명사형 개조식(줄당 44자 이내)으로 정리하십시오.",
    clusterSoWhatRule:
      "1문장은 원문 수치·사실을 그대로 적고, 2문장은 1문장의 사실이 상업용 부동산 시장이나 자금 계획에 주는 실질적 의미를 담백하게 서술하십시오.",
    dealCommentRule:
      "입지·도로·임차 현황 등 객관적인 강점과 안정성을 담백하게 짚어 비교 판단을 도우십시오.",
  },
  negative: {
    label: TONE_STANCE_META.negative.label,
    headlineRule:
      "공포 조장은 피하되 '관망세·공실 양극화·수익성 비교·보수적 접근·눈높이 현실화' 관점의 냉철한 전문가 제목으로 작성하십시오.",
    briefingRule:
      "1줄차에는 추격 매수를 자제하는 신중한 관망세와 까다로워진 눈높이를, 2줄차에는 공실·대출이자·세무·공사비 부담 등 리스크 수치·근거를 우선 배치하고, 3줄차에는 공실 방어력이 확인된 안전 매물 선별 기준을 명사형 개조식(줄당 44자 이내)으로 정리하십시오.",
    clusterSoWhatRule:
      "1문장은 원문 수치·사실을 왜곡 없이 그대로 적고, 2문장은 1문장 사실에서 직접 비롯되는 이자·공실·세금 부담 요인을 차분하게 서술하십시오.",
    dealCommentRule:
      "무조건 좋다는 과장 대신 '요즘처럼 시장이 까다롭고 관망세가 짙을수록 전 층 만실·장기 우량 임차·추가 수리비 부담 없음으로 하방 위험을 꽉 잡은 방어형·알짜 조건'이라는 역발상 신뢰 소구로 작성하십시오.",
  },
};

const VOICE_PRESET_GUIDANCE: Record<NewsletterVoicePreset, { label: string; tone: string }> = {
  calm_advisor: {
    label: "담백·신뢰형",
    tone: "차분하고 정중한 1:1 자산 자문 화법으로 군더더기 없이 신뢰감을 주는 어조",
  },
  field_broker: {
    label: "현장 밀착형",
    tone: "직접 임장하며 고객과 현장에서 대화를 나누듯 생생하고 발품이 느껴지는 어조",
  },
  yield_focused: {
    label: "실속·수익형",
    tone: "월세 흐름, 은행 이자 부담, 공실 방어 같은 실질 현금흐름 포인트를 또렷이 짚어주는 어조",
  },
};

export type Tf8Cadence = "daily" | "weekly" | "monthly" | "special";

const CADENCE_PROMPT_META: Record<
  Tf8Cadence,
  { label: string; period: string; bodyRange: string; headlineFlavor: string }
> = {
  daily: {
    label: "일간",
    period: "오늘",
    bodyRange: "60~135자 (정확히 3줄 명사형 개조식, 줄당 44자 이내)",
    headlineFlavor: "오늘 현장 답사·금리·매물 체감이 살아 있는 당일 속보형 제목",
  },
  weekly: {
    label: "주간",
    period: "이번 주",
    bodyRange: "60~135자 (정확히 3줄 명사형 개조식, 줄당 44자 이내)",
    headlineFlavor: "이번 주 핵심 매수·임차 실무 판단 기준을 짚는 주간 동향 제목",
  },
  monthly: {
    label: "월간",
    period: "이번 달",
    bodyRange: "60~135자 (정확히 3줄 명사형 개조식, 줄당 44자 이내)",
    headlineFlavor: "이달 권역 거래량·공실률·수익률 흐름을 아우르는 월간 결산 제목",
  },
  special: {
    label: "호외",
    period: "지금",
    bodyRange: "60~135자 (정확히 3줄 명사형 개조식, 줄당 44자 이내)",
    headlineFlavor: "지금 즉시 챙겨야 할 정책·시장 변화를 담은 호외 제목",
  },
};

function resolveCadence(raw: unknown, monthLabel?: string): Tf8Cadence {
  if (raw === "daily" || raw === "weekly" || raw === "monthly" || raw === "special") return raw;
  const label = monthLabel ?? "";
  if (/일간/.test(label)) return "daily";
  if (/주간|주차/.test(label)) return "weekly";
  return "monthly";
}

export interface Tf8DraftPromptInput {
  monthLabel: string;
  /** 발행 주기 (일간·주간·월간) — 미지정 시 monthLabel 문구로 추론 */
  cadence?: Tf8Cadence;
  regionFocus?: string;
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  dealTitles?: readonly string[];
  /** 선택된 추천 매물 요약(참고용 — 시장 브리핑/헤드라인에 매물 가격·가치평가를 섞지 않음) */
  dealSummaries?: readonly string[];
  /** 이슈 카드에서 뽑은 수치·사실 근거 요약 */
  newsEvidence?: readonly string[];
  newsTitles?: readonly string[];
  /** 확정된 본문 단위 이슈 목록 (Bottom-Up 1:1 매핑용) */
  selectedIssues?: ReadonlyArray<{
    id?: string;
    title: string;
    brief?: string;
    what?: string;
    source?: string;
    dealState?: "listing" | "contract" | "registered" | "market";
  }>;
  /** 독자 역할 (보유 건물주 vs 매수 검토자) */
  audienceRole?: "owner" | "buyer";
  /** 월간 통계 그래픽 대표 수치 요약 */
  monthlyStatsSummary?: string;
  /** 중개사 화법 프리셋 */
  voicePreset?: NewsletterVoicePreset;
  /** 거래 온도 프리셋 (axios_5card 기본값 'positive', pb_advisory_6070 기본값 'neutral') */
  toneStance?: NewsletterToneStance;
  editorialFormatPreset?: "axios_5card" | "pb_advisory_6070";
  currentHeadline?: string;
  currentBriefing?: string;
}

/** 공통 카피 하드 제약 (모든 뉴스레터 슬롯 공용) */
const COMMON_COPY_WARNINGS = [
  "[No-LLM-Numbers] [K] Knowledge FactBook에 없는 구체적 수치(공실률, 수익률, 매매가, 변동률, 거래건수, 금리, 날짜 등)를 절대 창작·추정·반올림하지 마십시오. FactBook 숫자는 단위까지 그대로 옮기십시오.",
  "[Unit-Denominator-Lock] 수치를 쓸 때는 원문의 기준 단위·모수·대상('평당 950만원'의 '평당', '감정가 대비 55~60%'의 '감정가 대비', '전년 대비 8.5%'의 '전년 대비', '연 4.2%'의 '연', 어느 지역/유형의 공실률인지)을 절대 빼먹지 마십시오.",
  "[No-Solicitation] '원금 보장', '확정 수익', '100% 보장', '무조건 상승', '반드시 오릅니다', '즉시 매수 권유', '절대 손해' 등 투자 권유·단정 표현을 절대 사용하지 마십시오.",
  "[No-Internal-Labels] '핵심 팩트:', '브로커 임플리케이션:', '추천 액션:', 'Why it matters:', 파이프('|'), 마크다운(#, **, -), 코드펜스, 이모지를 출력하지 마십시오.",
  "[No-Gossip] 연예인·정치인·사생활·자택 경매·아파트 집값/청약 등 상업용 부동산 본질과 무관한 소재는 이름뿐 아니라 그 인물·기사에서 나온 수치 주장도 모두 제외하십시오.",
  "[Playbook-AI-Markers-Ban] '~를 통해', '~로 인해', '~고 있습니다'(늘고 있습니다 등 진행형 남용), '거론됩니다', '살펴보겠습니다', '살펴봅니다', 단독 '주목', '크게 늘/줄', 문두 접속어('또한', '한편', '따라서', '아울러')를 출력하지 마십시오.",
  "[Counter-Signal-Preservation] 원문 자체에 하락·감소·약세·부담 증가·공실 위험 같은 반대 사실이 명시되어 있을 때는 축소·은폐하지 말고 그대로 보존하십시오. 단, 원문에 없는 반대 주제를 끌어와 인과가 맞지 않는 억지 역접('~지만')을 만들지 마십시오.",
  "[Deal-State-Accuracy] 원문에 '매각에 나왔다', '매물로 나왔다'(호가/매물)라고 되어 있는 건을 '매각 사례'나 '거래 완료'로 바꿔 쓰지 마십시오.",
  "[No-Truncation] 말줄임표('…', '...')로 끝내거나 조사·관형형으로 잘린 문장, '~있음./~됨.' 명사형 어미, 반말('~이다./~한다.') 또는 어절을 잘라 '입니다.'를 억지로 붙인 비문('~비용입니다.', '~향후 매각입니다.', '~변제안합니다.')을 절대 출력하지 마십시오. 모든 문장은 자연스러운 '~습니다/~입니다' 완결 존댓말 서술문으로 쓰십시오.",
  "[No-Internal-Dev-Memo] '큰글씨', '폴백', '초단문 메모', '시니어용', '60대/70대' 같은 내부 기획·개발 메모 어휘를 고객 노출 제목·본문에 절대 섞지 마십시오.",
  "[PB-Measured-Tone] '최적의 입지', '완벽한 컨디션', '대박', '합리적 수준' 같은 근거 없는 가치평가·상투어를 배제하십시오.",
] as const;

export function buildTf8DraftPrompt(
  input: Tf8DraftPromptInput,
  envelope?: Partial<AgentInputEnvelope<Tf8DraftPromptInput>>,
): {
  spec: TaskFlow8PromptSpec;
  systemPrompt: string;
  userPrompt: string;
  factBookContext: string;
} {
  const regions = normalizePreferredRegions([
    ...(input.preferredRegions ?? []),
    ...(input.regionFocus ? [input.regionFocus] : []),
  ]);
  const channels = normalizePreferredChannels(input.preferredChannels);
  const channelLabels = getPreferredChannelLabels(channels);
  const deals = (input.dealTitles ?? []).map((d) => d.trim()).filter(Boolean);
  const dealSummaries = (input.dealSummaries ?? []).map((d) => d.trim()).filter(Boolean);
  const news = (input.newsTitles ?? []).map((n) => n.trim()).filter(Boolean);
  const newsEvidence = (input.newsEvidence ?? []).map((n) => n.trim()).filter(Boolean);
  const cadence = resolveCadence(input.cadence, input.monthLabel);
  const cad = CADENCE_PROMPT_META[cadence];
  const voice = VOICE_PRESET_GUIDANCE[input.voicePreset ?? "calm_advisor"] ?? VOICE_PRESET_GUIDANCE.calm_advisor;
  const isPbAdvisory = input.editorialFormatPreset === "pb_advisory_6070";
  const audienceRole: "owner" | "buyer" = input.audienceRole ?? (isPbAdvisory ? "owner" : "buyer");
  const audienceLabelKo = audienceRole === "owner" ? "건물 보유·임대 관리 건물주님" : "상업용 빌딩 매수·사옥 검토 대표님";
  const selectedIssues = (input.selectedIssues ?? []).filter((x) => Boolean(x?.title?.trim()));
  const expectedBriefLines = Math.max(1, Math.min(3, selectedIssues.length || Math.min(3, news.length || 1)));
  const stanceKey = normalizeNewsletterToneStance(
    input.toneStance,
    isPbAdvisory ? "neutral" : "positive",
  );
  const stance = TONE_STANCE_PROMPT_RULES[stanceKey];

  const knowledgeLines = [
    `- 발행 호수/시기: ${input.monthLabel}`,
    `- 발행 주기: ${cad.label} 뉴스레터 (기간 표현은 '${cad.period}'을 사용)`,
    `- 독자 역할: ${audienceRole === "owner" ? "owner (건물주·임대인 관점 — 나이 호칭 금지)" : "buyer (매수 검토자 관점)"}`,
    `- 목표 거래 온도: ${stance.label}`,
    `- 선택 화법: ${voice.label} (${voice.tone})`,
    regions.length > 0 ? `- 주력 권역: ${regions.join(", ")}` : "- 주력 권역: 서울·수도권 주요 상권",
    `- 관심 분야: ${channelLabels.join(", ")}`,
    ...(selectedIssues.length > 0
      ? selectedIssues.slice(0, 3).map((iss, idx) =>
          `- 본문 확정 기사 #${idx + 1}: ${iss.title} | ${iss.what || iss.brief || ""} (${iss.source ?? "언론 보도"})`,
        )
      : newsEvidence.length > 0
        ? [`- 핵심 뉴스 수치·근거 Fact: ${newsEvidence.slice(0, 5).join(" | ")}`]
        : news.length > 0
          ? [`- 핵심 뉴스 헤드라인 Fact: ${news.slice(0, 5).join(" | ")}`]
          : []),
    input.monthlyStatsSummary ? `- 권역 시황 통계 Fact: ${input.monthlyStatsSummary.trim()}` : "",
    input.currentHeadline ? `- 중개사 작성 제목 메모: ${input.currentHeadline}` : "",
    input.currentBriefing ? `- 중개사 작성 본문 메모: ${input.currentBriefing}` : "",
  ].filter(Boolean);

  const factBookContext = knowledgeLines.join("\n");

  const spec: TaskFlow8PromptSpec = {
    slotKey: "magazine_draft_tf8",
    version: "6.0",
    task: `한국 상업용 빌딩 공인중개사가 ${audienceLabelKo}에게 보내는 ${cad.label} 뉴스레터(${input.monthLabel})의 저널리즘 표지 제목(headline, 본문 대표 기사·통계 사실+숫자 1개 이상 포함, 18~26자)과 본문 기사와 1:1로 대응하는 ${expectedBriefLines}줄 시장 요약(briefingBody, 각 줄 '~습니다' 완결문)을 JSON으로 작성합니다.`,
    audience: `${audienceLabelKo}. ${voice.label}(${voice.tone}) 관점을 살리되 나이/세대를 직접 지칭하지 마십시오.`,
    warnings: [
      ...COMMON_COPY_WARNINGS,
      `[Bottom-Up-1to1-Strict] 반드시 확정 본문 기사를 먼저 읽고 아래에서 위로(Bottom-Up) 작성하십시오:\n  1) briefingBody는 본문 확정 기사의 개수·순서와 1:1로 일치하는 ${expectedBriefLines}줄 뷸렛 목록(\`• ... \`)으로 씁니다.\n  2) 각 줄은 반드시 '~습니다./~입니다.' 완결 서술문(60자 이하, 할 일 목록형 명사 종결 금지)으로 해당 기사의 사실+수치를 요약합니다.\n  3) headline은 본문 1번 기사(또는 월간 대표 통계)의 핵심 사실과 숫자 1개를 포함한 간결한 저널리즘 표지 제목(18~26자 권장, 체언형 또는 사실 중심 제목)으로 씁니다. '살펴봅니다', 본문에 없는 지역·층수·수치는 절대 쓰지 마십시오(V-26).`,
      "[Field-Broker-Cover-Headline] 표지 제목은 3인칭 자기호칭이나 '이번 달 12월호는 ~다룹니다/짚습니다', '이번 주 소식은 ~입니다', '오늘 ~은 ~입니다' 같은 메타 소개문, 브리핑 문두의 '오늘 살필/이번 주 살필' 같은 군더더기 수식어를 절대 쓰지 말고, 핵심 시장 사실과 선별 매수와 보유 점검 관점이 한눈에 읽히는 저널리즘 헤드라인으로 작성하십시오.",
      "[No-Own-Listing-In-Briefing] 시장 요약(briefingBody)과 제목(headline)에 중개사의 추천 매물 가격·수익률·'합리적 수준' 같은 매물 가치평가를 절대 넣지 마십시오. 매물은 별도 추천 매물 칸에서만 다룹니다.",
      `[Cadence-Headline-Identity] 발행 주기(${cad.label})의 기준 표현('${cad.period}')을 시황 맥락에 반영하되 기계적인 호수 자기소개('12월호는', '2주차 소식은')는 금지하고, 제목과 본문의 권역명을 정확히 일치시키십시오.`,
      `[Tone-Temperature-Framing] 현재 설정된 거래 온도는 [${stance.label}] 입니다. 수치는 왜곡하지 않되 (${stance.headlineRule}) 기준으로 작성하십시오.`,
      `[Audience-Framing] ${audienceRole === "owner" ? "독자가 기존 건물 보유자이므로 '매수 조건 점검/추천 매물 매입' 대신 보유 건물 임대수입·대출 이자·세금·수리 관점으로 씁니다." : "독자가 매수·사옥 검토자이므로 조달 조건·수익 구조·임차 안정성 확인 기준으로 씁니다."}`,
      "[Char-Budget] headline은 모바일·PC 1줄에 깔끔히 들어가는 18~26자 권장(최대 28자 이하, 공백 포함), briefingBody는 줄당 42자 이하 간결한 완결문. summary와 briefingTitle은 빈 문자열(\"\")로 두십시오.",
    ],
    outputContract: [
      "반드시 아래 JSON 객체만 반환하십시오 (추가 설명·코드펜스 금지):",
      "{",
      '  "headline": "18~26자 — 본문 대표 기사·통계의 핵심 사실과 숫자 1개를 담은 간결한 저널리즘 표지 제목 (메타 자기소개 금지)",',
      '  "summary": "",',
      '  "briefingTitle": "",',
      `  "briefingBody": "본문 기사와 1:1 순서로 맞춘 ${expectedBriefLines}줄 \`• ...습니다.\` 완결 문장 목록"`,
      "}",
    ].join("\n"),
    situation: [
      `발송 대상 가시성: ${envelope?.targetVisibility ?? "public_named"}`,
      `발행 주기: ${cad.label} (${input.monthLabel})`,
      `독자 역할: ${audienceLabelKo}`,
      `확정 기사 ${expectedBriefLines}건을 왜곡·추측 없이 사실+수치 중심으로 요약하십시오.`,
    ].join("\n"),
    knowledge: factBookContext,
    logicChain: [
      "[K] FactBook의 '본문 확정 기사 #1..N'과 '권역 시황 통계 Fact'에서만 사실·숫자·주체를 추출합니다.",
      "briefingBody: 각 확정 기사 순서 그대로 1줄씩 완결 서술문('• ...습니다.')으로 씁니다.",
      "headline: 1번 기사(또는 대표 통계)의 핵심 사실+숫자 1개를 담아 18~26자 간결한 저널리즘 표지 제목(메타 호수 소개 금지)으로 씁니다.",
      "[V] 제목의 모든 숫자와 지역이 본문 FactBook에 있는지, 자사 매물 홍보·AI 상투어가 0건인지 점검합니다.",
    ],
    examples: [
      "✅ headline (22자): \"서울 오피스 거래 2.8조 회복, 대형 빌딩 쏠림\"",
      "✅ headline (23자): \"기준금리 연 3.25%와 서울 노후 빌딩 거래 69%\"",
      "✅ briefingBody:\n\"• 한국은행이 기준금리를 연 3.25%로 0.25%p 올렸습니다.\\n• 성수 1~2층 상가 임대 문의가 이어졌으나 지역 공실 격차는 큽니다.\"",
      "❌ headline: \"이번 달 12월호는 금리 인상과 이자를 짚습니다\" (호수 자기소개 메타 문장 금지)",
      "❌ headline: \"이번 주 강남·서초 금리와 매수 조건 살펴봅니다\" (숫자 없음 · '살펴봅니다' 금지)",
      "❌ briefingBody: \"• 추천 매물 합리적 수준 점검 권장\" (매물 혼입 · 명사형 개조식 금지)",
    ],
    selfCheck: [
      `headline이 호수 자기소개('12월호는 ~다룹니다' 등) 없이 본문 FactBook에 있는 사실·숫자 1개 이상을 담은 18~26자 완결 제목인가?`,
      `briefingBody 줄 수(${expectedBriefLines}줄)와 순서가 본문 확정 기사와 1:1 일치하는가?`,
      "자사 매물('합리적 수준' 등), '살펴봅니다', 단독 '주목', '늘고 있습니다', 문두 '또한'이 0건인가?",
      `기간 표현이 '${cad.period}'으로 일관된가?`,
    ],
    fallbackRepair:
      "M11 핀포인트 디버거 규칙: FactBook에 없는 숫자가 감지되면 미화 치환('합리적 수준' 등) 대신 해당 구절을 제거하고, 필요 시 본문 1번 기사 기반으로 재생성합니다.",
  };

  const { systemPrompt, userPrompt } = renderTf8Prompt(spec);
  return { spec, systemPrompt, userPrompt, factBookContext };
}

export interface Tf8AxiosClusterPromptInput {
  cadenceLabel?: string;
  /** 발행 주기 (일간·주간·월간) */
  cadence?: Tf8Cadence;
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  dealTitles?: readonly string[];
  /** 목표 출력 카드 수 (기본: candidateIssues 길이 또는 ISSUE_CARD_COUNT) */
  targetIssueCount?: number;
  /** 독자 역할 */
  audienceRole?: "owner" | "buyer";
  /** 거래 온도 프리셋 (기본값: 'positive' 긍정적) */
  toneStance?: NewsletterToneStance;
  candidateIssues: readonly AxiosUnitIssue[];
  /** 후보 원문 기사(제목·요약 전문) — 있으면 압축 전 원문을 근거로 재작성 */
  sourceArticles?: readonly NewsPoolItem[];
}

export function buildTf8AxiosClusterPrompt(
  input: Tf8AxiosClusterPromptInput,
): {
  spec: TaskFlow8PromptSpec;
  systemPrompt: string;
  userPrompt: string;
  factBookContext: string;
} {
  const regions = normalizePreferredRegions(input.preferredRegions);
  const channels = normalizePreferredChannels(input.preferredChannels);
  const channelLabels = getPreferredChannelLabels(channels);
  const cadence = resolveCadence(input.cadence, input.cadenceLabel);
  const cad = CADENCE_PROMPT_META[cadence];
  const audienceRole = input.audienceRole ?? "buyer";
  const targetCount = Math.max(
    1,
    Math.min(
      ISSUE_CARD_COUNT,
      input.targetIssueCount ?? (input.candidateIssues.length || ISSUE_CARD_COUNT),
    ),
  );
  const stanceKey = normalizeNewsletterToneStance(input.toneStance, "positive");
  const stance = TONE_STANCE_PROMPT_RULES[stanceKey];
  const sourceById = new Map(
    (input.sourceArticles ?? []).map((a) => [String(a.id ?? a.title).trim(), a] as const),
  );

  const candidateLines = input.candidateIssues.slice(0, targetCount).map((issue, idx) => {
    const src = sourceById.get(String(issue.id).trim());
    const rawTitle = src?.title?.trim() || issue.title;
    const rawSummary = (src?.summary ?? issue.brief ?? "").replace(/\s+/g, " ").trim().slice(0, 650);
    const numericEvidence = extractArticleNumericEvidence({ title: rawTitle, summary: rawSummary });
    return [
      `[후보 #${idx + 1}] id="${issue.id}" | 채널=${issue.channel ?? "real_estate"}`,
      `  원문제목: ${rawTitle}`,
      `  원문요약: ${rawSummary}`,
      numericEvidence.length > 0
        ? `  검증된 원문 수치·근거(최우선 반영): ${numericEvidence.join(" | ")}`
        : "  검증된 원문 수치·근거: (원문 수치 없음 — 기관명·시점·구역 등 객관 근거 우선 기술, 숫자 창작 금지)",
      `  현재 카드 초안: 제목="${issue.title}"(${charLength(issue.title)}자) / 해설="${issue.brief}"(${charLength(issue.brief)}자)`,
    ].join("\n");
  });
  const factBookContext = [
    `발행 주기: ${cad.label} 뉴스레터${input.cadenceLabel ? ` (${input.cadenceLabel})` : ""}`,
    `목표 거래 온도: ${stance.label}`,
    regions.length > 0 ? `중개사 주력 권역: ${regions.join(", ")}` : "중개사 주력 권역: 서울·수도권 핵심 권역",
    `중개사 선택 관심 분야: ${channelLabels.join(", ")}`,
    ...(input.dealTitles && input.dealTitles.length > 0
      ? [`보유 추천 매물: ${input.dealTitles.join(" | ")}`]
      : []),
    ...candidateLines,
  ].join("\n");

  const spec: TaskFlow8PromptSpec = {
    slotKey: "magazine_axios_cluster_tf8",
    version: "5.0",
    task: `클러스터링된 ${targetCount}개 상업용 부동산·자산관리 이슈 후보를 ${audienceRole === "owner" ? "건물 보유 건물주" : "빌딩 매수·사옥 검토자"}용 ${cad.label} 뉴스레터 카드(제목 ${AXIOS_TITLE_MAX_CHARS}자 이내 + 원문 수치·반대 신호를 반영한 2문장 해설 ${AXIOS_BRIEF_MAX_CHARS}자 이내)로 정밀 재작성합니다.`,
    audience:
      audienceRole === "owner"
        ? "건물을 보유·관리 중인 건물주 독자. 임대료·대출 이자·수선·세무 실무 영향을 3초 만에 이해하셔야 합니다."
        : "모바일로 소식지를 읽으시는 건물 매수·사옥 검토자 독자. 원문의 정확한 수치·기관 근거와 반대 신호를 3초 만에 이해하셔야 합니다.",
    warnings: [
      ...COMMON_COPY_WARNINGS,
      "[Data-Evidence-First] 각 후보의 '검증된 원문 수치·근거'에 숫자(금리·거래량·공실률·평당가·세율·시점 등)나 기관·정책 근거가 있으면 반드시 title 앞부분과 brief 첫 문장의 핵심 사실로 최우선 기술하십시오. 반대로 원문에 숫자가 아예 없는 기사는 기관명·시행 시기·대상 구역 등 객관적 근거만 먼저 쓰고, 절대 숫자를 지어내지 마십시오.",
      `[Tone-Temperature-Framing] 현재 설정된 거래 온도는 [${stance.label}] 입니다. ${stance.clusterSoWhatRule}`,
      "[70s-Buyer-Plain-Korean] 한자식 압축 조어나 금융 외래어를 절대 그대로 쓰지 말고 쉬운 일상어로 풀어쓰십시오: '금리 스프레드→은행 대출금리 차이', '조달 금리→대출 이자', '자기자본수익률(ROE)→내 돈 대비 실제 수익률', '표면 수익률→단순 연 월세 수익률', '밸류애드→건물 수리·세입자 개선', '리파이낸싱→기존 대출 갈아타기', '레버리지→대출 활용', '명도 여건→기존 세입자 퇴거 협의', '플래그십→대표 매장', '아트테크→미술품 전시·절세', '프롭테크→디지털 건물 관리'.",
      "[No-Broker-Coaching] 중개사에게 지시하는 내부 말투('소구가 가능합니다', '성사율을 높입니다', '브리핑에 활용하세요', '안내하세요', '확인 후 중개')를 절대 쓰지 말고, 뉴스 데스크 기자처럼 검증된 사실 중심으로 쓰십시오.",
      `[${AXIOS_TITLE_MAX_CHARS}-Char Card Title] [Card-News 2-Line Title] 각 title은 공백 포함 20~40자 권장(최대 ${AXIOS_TITLE_MAX_CHARS}자)의 완결된 경제·부동산 뉴스 헤드라인으로 작성합니다. 막연한 보고서 목차투('~변곡점 점검', '~트렌드 점검', '~시장 흐름 재편')는 절대 금지하며, 주체와 핵심 수치·변화가 한눈에 읽히고 앞뒤 절의 문법 호응이 완결된 제목을 쓰십시오(말줄임표 '…' 금지).`,
      "[Single-Thesis-Harmony] 카드 1장에는 오직 하나의 중심 주제만 담고 title과 brief가 1:1로 긴밀히 호응해야 합니다:\n  1) title의 핵심 주어·사건과 brief 1문장의 주어·사건을 반드시 일치시키십시오. 스니펫의 무관한 두 조각을 '~했고 ~짚었습니다' 식으로 한 문장에 이어 붙이지 마십시오.\n  2) 영어식 무생물 추상 주어 번역투('보험사 자산관리는 ~ 방식을 제시했습니다', '보고서는 ~ 짚었습니다')를 금지하고 자연스러운 한국어 주술 호응으로 쓰십시오.\n  3) brief 2문장은 1문장의 사실에서 직접 이어지는 실질적 영향 1가지만 서술하십시오. 인과가 맞지 않는 억지 역접('예금 금리는 올랐지만 부동산 대출 규제는 부담')이나 상투적 훈계('빌딩 보유자는 ~ 따져봐야 합니다')를 절대 덧붙이지 마십시오.",
      `[${AXIOS_BRIEF_MAX_CHARS}-Char Detailed Brief] 각 brief는 공백 포함 52~92자 권장(최대 ${AXIOS_BRIEF_MAX_CHARS}자)의 완결 존댓말 평서문('~합니다./~입니다.') 1~2문장으로 작성합니다. 2문장이 96자를 넘기거나 억지스러우면 밀도 높은 완결 1~2문장으로 처음부터 간결하게 쓰십시오.`,
      "[Grounding] 1카드 = 1단일 뉴스 이벤트 원칙에 따라 각 후보의 원문제목·원문요약·검증된 수치·근거에 있는 사실만 사용하고, 후보 id·채널을 바꾸지 마십시오. 카드 간 주제가 서로 겹치지 않게 하십시오.",
    ],
    outputContract: [
      `반드시 아래 JSON 형식으로 정확히 ${targetCount}개(unitIssues 배열 길이 ${targetCount})를 반환하십시오 (추가 설명·코드펜스·subtitle/bullets 필드 생성 금지 — 오직 완결된 title과 brief 2단 구조만 출력):`,
      "{",
      '  "unitIssues": [',
      `    { "id": "후보 id 그대로", "title": "주체+핵심 수치·변화가 명확한 완결 뉴스 제목(20~40자 권장, 최대 ${AXIOS_TITLE_MAX_CHARS}자, '~점검' 목차투 및 말줄임표 금지)", "brief": "title과 주어가 1:1 호응하는 원문 핵심 사실 1문장 + 직접 이어지는 실질 영향 1문장(52~92자 권장, 최대 ${AXIOS_BRIEF_MAX_CHARS}자, ~합니다./~입니다.로 종결)", "channel": "real_estate|economy_finance|tax_wealth|culture_lifestyle|commercial_trend", "sentiment": "bullish|bearish|neutral" }`,
      "  ]",
      "}",
    ].join("\n"),
    situation: `${cad.label} 뉴스레터 독자(${cad.period} 소식)에게, 중개사의 주력 권역(${regions.join(", ") || "주요 상권"})과 관심 분야(${channelLabels.join(", ")}) 관점에서 제목과 본문이 한 호흡으로 매끄럽게 읽히는 2단 뉴스 브리핑 카드를 제공합니다.`,
    knowledge: factBookContext,
    logicChain: [
      "각 단일 뉴스 후보의 '원문제목'과 '원문요약'에서 가장 핵심이 되는 단일 사건 1개(발표 주체·숫자·변화)만 고릅니다(부수적 조각은 버림).",
      `title: 선택한 단일 사건의 주체와 변화를 앞뒤 문법 호응이 완벽한 뉴스 헤드라인(20~40자, 최대 ${AXIOS_TITLE_MAX_CHARS}자, '~점검' 금지)으로 씁니다.`,
      `brief: 1문장에서 title의 핵심 사실을 구체적 수치·근거와 함께 풀어쓰고, 2문장에서 그 사실이 주는 직접적인 시장·자금 영향만 합쳐 52~92자(최대 ${AXIOS_BRIEF_MAX_CHARS}자, '~합니다/~입니다' 완결)로 씁니다.`,
      `[V] title과 brief의 주어·핵심 어휘가 정확히 호응하는지, 억지 역접('~지만')·무생물 번역투·미출처 숫자가 0건인지 검증한 뒤 JSON만 출력합니다.`,
    ],
    examples: [
      "✅ title (29자): \"시중은행 빌딩 담보대출 금리 연초 대비 0.5%p 하락\"",
      "✅ brief (82자): \"시중은행 빌딩 담보대출 금리가 연초보다 0.5%p 낮아진 연 4.1%대를 기록했습니다. 이자 부담이 줄면서 역세권 수익형 빌딩의 순수익 여건이 한결 나아졌습니다.\"",
      "✅ title (31자): \"강남 소형 오피스 공실률 2.6%·임대료 4.2% 상승\"",
      "✅ brief (80자): \"강남권 소형 오피스 공실률이 2.6%로 낮아지고 평균 임대료는 전년 대비 4.2% 올랐습니다. 사옥과 전문직 임차 수요가 뒷받침되며 임대 안정성이 이어집니다.\"",
      "❌ title (목차투·호응 불일치): \"연 3% 이상 예금 비중 확대, 은행권 금리 변곡점 점검\" ('~점검' 금지 · 두 조각 짜깁기 금지)",
      "❌ title (변화 결론 누락): \"10월 서울 사무용 빌딩 거래액\" (증가·하락·발간·확대 등 핵심 결론이 빠진 단순 주어/항목명 금지)",
      "❌ brief (억지 역접·번역투): \"보험사 자산관리는 방식을 제시했습니다. 빌딩 보유자는 세금 구성을 따져봐야 합니다.\" (무생물 주어 번역투 및 억지 훈계 접합 금지)",
    ],
    selfCheck: [
      `5개 title 모두 공백 포함 24~40자 권장(최대 ${AXIOS_TITLE_MAX_CHARS}자)이며 '~해선', '~할 수' 같은 잘림과 어려운 약어가 0건인가?`,
      `5개 brief 모두 공백 포함 64~92자 권장(최대 ${AXIOS_BRIEF_MAX_CHARS}자)이며, 원문에 수치·근거가 있을 때 1문장에 최우선 기술하고 2문장에 매수자 시사점을 '~합니다/~입니다'로 완결했는가?`,
      "중개사 내부 코칭 말투('소구가 가능', '성사율', '브리핑에 활용')·개조식('~음.', '~됨.')·말줄임표·이모지가 0건인가?",
      "원문에 없는 숫자가 0건이고, 가십·비부동산 소재가 0건인가?",
      "후보 id 5개가 모두 그대로 있고 주제가 서로 겹치지 않는가?",
    ],
    fallbackRepair:
      `M11 핀포인트 블록 교정: 어려운 전문용어는 humanizeBuyerCopy로 즉시 쉬운 우리말로 바꾸고, 개별 카드가 ${AXIOS_TITLE_MAX_CHARS}/${AXIOS_BRIEF_MAX_CHARS}자 예산을 넘거나 라벨이 누출되면 해당 카드만 formatAxiosCardTitle / formatAxiosTwoLineBrief로 교정합니다.`,
  };

  const { systemPrompt, userPrompt } = renderTf8Prompt(spec);
  return { spec, systemPrompt, userPrompt, factBookContext };
}

export interface Tf8CommentPromptInput {
  comment: string;
  dealTitle?: string;
  regionFocus?: string;
  posture?: string;
  priceBand?: string;
  area?: string;
  points?: readonly string[];
  attemptSeed?: number;
  toneStance?: NewsletterToneStance;
}

const COMMENT_ANGLES = [
  {
    key: "scarcity_location",
    label: "희소성·입지 강조",
    instruction: "이 권역과 가격대에서 왜 이 입지·도로·매물 조건이 귀한지 현장 관점에서 짚어 주십시오.",
  },
  {
    key: "cashflow_stability",
    label: "임차·수익 안정성 강조",
    instruction: "매수 후 공실 부담·임차 구성·유지 관리 측면에서 왜 마음이 놓이는지 실질적으로 설명하십시오.",
  },
  {
    key: "usage_exit",
    label: "활용성·장기 가치 강조",
    instruction: "사옥 활용이나 리모델링·향후 임차 수요 측면에서 어떤 실익이 있는지 설득력 있게 설명하십시오.",
  },
] as const;

export function buildTf8CommentPrompt(input: Tf8CommentPromptInput): {
  spec: TaskFlow8PromptSpec;
  systemPrompt: string;
  userPrompt: string;
  factBookContext: string;
} {
  const points = (input.points ?? []).map((p) => p.trim()).filter(Boolean).slice(0, 3);
  const angle = COMMENT_ANGLES[Math.abs(input.attemptSeed ?? 0) % COMMENT_ANGLES.length];
  const stanceKey = normalizeNewsletterToneStance(input.toneStance, "positive");
  const stance = TONE_STANCE_PROMPT_RULES[stanceKey];

  const factBookContext = [
    `중개사 입력 메모: ${input.comment.trim()}`,
    `목표 거래 온도: ${stance.label}`,
    input.dealTitle ? `대상 매물명: ${input.dealTitle.trim()}` : "",
    input.regionFocus ? `주력 권역/지역: ${input.regionFocus.trim()}` : "",
    input.posture ? `매물 유형: ${input.posture.trim()}` : "",
    input.priceBand ? `가격대: ${input.priceBand.trim()}` : "",
    input.area ? `면적: ${input.area.trim()}` : "",
    points.length > 0 ? `매물 핵심 장점: ${points.join(" / ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const spec: TaskFlow8PromptSpec = {
    slotKey: "magazine_comment_tf8",
    version: "3.0",
    task: "한국 소형부동산(꼬마빌딩·근생) 공인중개사가 뉴스레터 매물 카드 아래에 붙이는 '현장 한마디(추천 코멘트)'를 2문장(60~140자)의 설득력 있는 한국어 존댓말로 작성합니다.",
    audience: "상업용 빌딩 매수 검토 고객 및 법인·건물주 구독자. 과장 없이 20년 베테랑 중개사가 직접 임장해 보고 꼭 집어주는 듯한 담백하고 신뢰감 있는 말투('~합니다/~입니다')를 선호합니다.",
    warnings: [
      "[No-LLM-Numbers] [K] FactBook(메모·매물 스펙·장점)에 없는 가격·수익률·면적·층수·도보 분 등 숫자를 절대 추가하지 마십시오. FactBook에 있는 수치만 그대로 활용하십시오.",
      "[No-Solicitation] '원금 보장', '확정 수익', '100% 보장', '무조건 상승' 등 과장·단정 표현을 금지합니다.",
      "[No-Tautology] 단순 메모 번역 투('양호합니다. 문의 주세요.')를 피하고, FactBook의 입지·도로·임차·활용 근거와 매수자 실익을 자연스럽게 연결하십시오.",
      `[Tone-Temperature-Framing] 목표 거래 온도(${stance.label}): ${stance.dealCommentRule}`,
      "[Concise] 인사말이나 따옴표, 마크다운 기호 없이 추천 코멘트 본문 2문장(60~140자, 최대 150자)만 출력하십시오.",
    ],
    outputContract: "순수 한국어 추천 코멘트 문자열 (60~140자, 2문장, 따옴표나 마크다운 없이 본문만 반환)",
    situation: `뉴스레터 추천 매물 카드 하단 '중개사 한마디' 슬롯입니다. 이번 생성 강조 각도: [${angle.label}] — ${angle.instruction}\n거래 온도 지침([${stance.label}]): ${stance.dealCommentRule}`,
    knowledge: factBookContext,
    logicChain: [
      "FactBook에서 매물의 지역·가격대·유형·핵심 장점(있는 수치 포함)을 확인합니다.",
      `[${angle.label}] 각도로 첫 문장에 매물의 핵심 매력이나 희소성을 짚고, 둘째 문장에 매수자 실익(임차 안정·직접 입주·향후 활용)을 자연스럽게 연결합니다.`,
      "전문용어·미출처 숫자·금지어가 없는지 확인하고 60~140자 본문만 출력합니다.",
    ],
    examples: [
      "✅ (희소성): \"역삼역 도보 3분권에서 8m 코너를 낀 80~90억대 올근생은 최근 보기 드문 조건입니다. 전 층 공실 없이 운영 중이라 매수 직후 관리 부담이 적습니다.\"",
      "✅ (수익안정): \"1층 우량 근생 업종을 포함해 전 층 임대가 맞춰져 있어 월세 흐름이 탄탄합니다. 올리모델링까지 마친 건물이라 추가 수리 걱정 없이 운영하시기 좋습니다.\"",
      "✅ (사옥활용): \"대로변 간판 노출과 자주식 주차 여건이 돋보여 법인 사옥으로 첫손에 꼽을 만합니다. 상층부 즉시 입주가 가능해 이전 일정을 맞추기도 수월합니다.\"",
      "❌ (단순 번역 투): \"역삼동 코너 빌딩으로 접근성이 양호하며 안정적입니다. 많은 관심 부탁드립니다.\"",
    ],
    fallbackRepair: "미출처 숫자가 감지되면 repairUngroundedNumbers로 해당 숫자 구절만 교정합니다.",
  };

  const { systemPrompt, userPrompt } = renderTf8Prompt(spec);
  return { spec, systemPrompt, userPrompt, factBookContext };
}

export interface DraftBlockShape {
  headline: string;
  summary: string;
  briefingTitle: string;
  briefingBody: string;
}

/**
 * M11 핀포인트 초안 블록 디버거 & AI Core Envelope 래퍼
 */
export function repairDraftOutputBlock(
  rawCandidate: Partial<DraftBlockShape>,
  factBookContext: string,
  opts: {
    monthLabel: string;
    preferredRegions?: readonly string[];
  },
): {
  result: DraftBlockShape;
  warnings: string[];
  envelope: AgentOutputEnvelope<DraftBlockShape>;
} {
  const warnings: string[] = [];
  const protectedDetected: string[] = [];
  const missingData: MissingDataItem[] = [];

  const regionLabel =
    opts.preferredRegions && opts.preferredRegions.length > 0
      ? opts.preferredRegions[0]
      : "주요 상권";

  const cleanField = (
    raw: unknown,
    maxLen: number,
    fallback: string,
    multiline = false,
    kind: "title" | "text" = "text",
  ): string => {
    const base = typeof raw === "string" ? sanitizeReaderText(raw) : "";
    const strippedPlaceholder = stripUneditedFormatPlaceholders(base);
    const { cleaned, detected } = stripForbiddenSolicitation(strippedPlaceholder);
    if (detected.length > 0) {
      protectedDetected.push(...detected);
    }
    const normalized = multiline
      ? cleaned.trim()
      : cleaned.replace(/\s+/g, " ").trim();
    if (!normalized) return fallback;

    const { repairedText, strippedNumbers } = repairUngroundedNumbers(
      normalized,
      factBookContext,
    );
    if (strippedNumbers.length > 0) {
      warnings.push(
        `입력 컨텍스트에 없는 수치(${strippedNumbers.join(", ")})를 핀포인트 교정했습니다.`,
      );
    }

    const finalStr = multiline ? repairedText.trim() : repairedText.replace(/\s+/g, " ").trim();
    if (charLength(finalStr) <= maxLen) return finalStr;

    // 하드 슬라이스 금지: 제목류는 어절 경계 압축, 문장류는 문장 단위 축약 + 완결 서술어 보강
    const repaired =
      kind === "title"
        ? formatSingleLineTitle(finalStr, maxLen)
        : condenseKoreanParagraph(finalStr, maxLen, { preserveParagraphs: multiline });
    warnings.push(`글자 수 한도(${maxLen}자)를 넘어 완결된 문장으로 축약했습니다.`);
    return repaired || fallback;
  };

  const rawHeadlineCleaned = cleanField(
    rawCandidate.headline,
    45,
    formatSingleLineTitle(`${opts.monthLabel} ${regionLabel} 빌딩 시장 브리핑`, 45),
    false,
    "title",
  );
  const headline = formatSingleLineTitle(
    rawHeadlineCleaned
      .replace(/^(?:이번\s*달\s*\d+월호는|이번\s*주\s*(?:\d+월\s*\d+주차\s*)?소식은|오늘\s*뉴스레터는)\s*/g, "")
      .replace(/(?:을|를)\s*(?:다룹니다|짚습니다|전합니다|살펴봅니다)\.?$/g, " 동향")
      .replace(/\s+/g, " ")
      .trim(),
    45,
  ) || rawHeadlineCleaned;
  const summary = rawCandidate.summary
    ? cleanField(rawCandidate.summary, 80, "")
    : "";
  const briefingTitle = rawCandidate.briefingTitle
    ? cleanField(rawCandidate.briefingTitle, 30, "", false, "title")
    : "";
  const defaultFallbackBullets = [
    `• ${regionLabel} 역세권 코너 근생 중심 실수요 매수 문의 지속`,
    `• 임차 계약 안정성과 담보대출 금리 조건 병행 검토 흐름`,
    `• 공적장부·임대 현황 검증된 선별 매물 비교 점검 권장`,
  ].join("\n");
  const rawBriefingBody = cleanField(
    rawCandidate.briefingBody,
    500,
    defaultFallbackBullets,
    true,
  );
  const briefingBody =
    formatMarketBriefingThreeBullets(rawBriefingBody, MARKET_BRIEFING_LINE_MAX_CHARS) ||
    formatMarketBriefingThreeBullets(defaultFallbackBullets, MARKET_BRIEFING_LINE_MAX_CHARS);

  const result: DraftBlockShape = {
    headline,
    summary,
    briefingTitle,
    briefingBody,
  };

  const sourceRefs: SourceRef[] = [
    { type: "memo", label: opts.monthLabel },
    ...(opts.preferredRegions ?? []).map((r) => ({
      type: "manual" as const,
      label: `권역:${r}`,
    })),
  ];

  const envelope = createSuccessEnvelope<DraftBlockShape>(result, {
    missing_data: missingData,
    warnings,
    protected_fields_detected: Array.from(new Set(protectedDetected)),
    boundary_note:
      "본 뉴스레터 초안은 AI 코어(TF8) 기반으로 작성되었으며, 발송 전 공인중개사의 최종 확인이 필요합니다.",
    confidence: "memo_based_inference",
    source_refs: sourceRefs,
  });

  return { result, warnings, envelope };
}

/**
 * M11 핀포인트 AXIOS 5대 이슈 클러스터 교정기 & AI Core Envelope 래퍼
 * - 개별 카드의 제목(카드뉴스 헤드라인, <= 36자) 및 해설(AXIOS 부제형 요약, <= 48자)을 보장 (하드 슬라이스·말줄임 금지)
 * - LLM이 카드 순서를 바꿔도 후보 id 기준으로 근거(폴백) 카드를 매칭하고, 중복 id는 폴백으로 교체
 * - 가십/노이즈 기사 혼입 시 결정론적 클러스터 폴백 카드로 핀포인트 교체
 */
export function repairAxiosClusterOutputBlock(
  rawIssues: readonly Partial<AxiosUnitIssue>[],
  fallbackIssues: readonly AxiosUnitIssue[],
  factBookContext: string,
): {
  unitIssues: AxiosUnitIssue[];
  warnings: string[];
  envelope: AgentOutputEnvelope<AxiosUnitIssue[]>;
} {
  const warnings: string[] = [];
  const protectedDetected: string[] = [];
  const repaired: AxiosUnitIssue[] = [];
  const usedIds = new Set<string>();
  const normalizeFallback = (f: AxiosUnitIssue | undefined, idx: number): AxiosUnitIssue | undefined => {
    if (!f) return f;
    const t = formatAxiosCardTitle(f.title) || f.title;
    return { ...f, title: t, brief: formatAxiosTwoLineBrief(f.brief, { title: t, channel: f.channel as SpecificNewsChannelId | undefined }), memoTone: POST_IT_TONES[idx % POST_IT_TONES.length] };
  };

  const targetCount = Math.max(
    1,
    Math.min(
      ISSUE_CARD_COUNT,
      fallbackIssues.length > 0 ? fallbackIssues.length : rawIssues.length || ISSUE_CARD_COUNT,
    ),
  );

  for (let idx = 0; idx < targetCount; idx++) {
    const candidate = rawIssues[idx];
    const candidateId = typeof candidate?.id === "string" ? candidate.id.trim() : "";
    const byId = candidateId ? fallbackIssues.find((f) => f.id === candidateId) : undefined;
    const fb = normalizeFallback(byId ?? fallbackIssues[idx] ?? fallbackIssues[0], idx);
    const memoTone: PostItTone = POST_IT_TONES[idx % POST_IT_TONES.length];
    const duplicateId = Boolean(candidateId) && usedIds.has(candidateId);

    if (
      !candidate ||
      duplicateId ||
      typeof candidate.title !== "string" ||
      !isCreRelevantArticle({
        title: candidate.title,
        summary: typeof candidate.brief === "string" ? candidate.brief : "",
      })
    ) {
      if (candidate?.title) {
        warnings.push(`이슈 #${idx + 1}: 비부동산/노이즈 항목을 감지하여 기본 클러스터로 핀포인트 교체했습니다.`);
      }
      const fbId = fb?.id && !usedIds.has(fb.id) ? fb.id : `issue-${idx + 1}`;
      usedIds.add(fbId);
      repaired.push({
        ...(fb as AxiosUnitIssue),
        id: fbId,
        memoTone,
      });
      continue;
    }

    const { cleaned: rawTitleClean, detected: titleDetected } = stripForbiddenSolicitation(
      candidate.title,
    );
    const { cleaned: rawBriefClean, detected: briefDetected } = stripForbiddenSolicitation(
      typeof candidate.brief === "string" ? candidate.brief : fb?.brief ?? "",
    );
    protectedDetected.push(...titleDetected, ...briefDetected);

    const { repairedText: groundedTitle, strippedNumbers: titleStripped } =
      repairUngroundedNumbers(rawTitleClean, `${factBookContext} ${fb?.title ?? ""}`);
    const { repairedText: groundedBrief, strippedNumbers: briefStripped } =
      repairUngroundedNumbers(rawBriefClean, `${factBookContext} ${fb?.brief ?? ""}`);

    if (titleStripped.length > 0 || briefStripped.length > 0) {
      warnings.push(
        `이슈 #${idx + 1}: 원문에 없는 수치(${[...titleStripped, ...briefStripped].join(", ")})를 핀포인트 교정했습니다.`,
      );
    }

    const channel = resolveNewsChannel({
      channel: candidate.channel ?? fb?.channel,
      topic: candidate.topic ?? fb?.topic,
      title: groundedTitle,
      summary: groundedBrief,
    });

    const candidateFormattedTitle = formatAxiosCardTitle(groundedTitle);
    const isBareSubjectOnly =
      Boolean(candidateFormattedTitle) &&
      charLength(candidateFormattedTitle) <= 20 &&
      /(?:거래액|거래량|공실률|수익률|금리|임대료|세수)$/.test(candidateFormattedTitle.trim()) &&
      !/(?:증가|하락|상승|감소|돌파|확대|인상|인하|동결|발간|방문|최고|최저|악화|회복|뛰어|늘어|줄어|\d+\s*(?:%|배|건|원|억|조))/.test(
        candidateFormattedTitle,
      );
    const title =
      (!isBareSubjectOnly && candidateFormattedTitle) ||
      fb?.title ||
      candidateFormattedTitle ||
      `핵심 부동산 이슈 #${idx + 1}`;
    const brief = formatAxiosTwoLineBrief(groundedBrief, {
      title,
      channel,
      maxTotalChars: AXIOS_BRIEF_MAX_CHARS,
    });

    if (charLength(groundedTitle) > AXIOS_TITLE_MAX_CHARS || charLength(groundedBrief) > AXIOS_BRIEF_MAX_CHARS) {
      warnings.push(
        `이슈 #${idx + 1}: 카드 글자 수 예산(제목 ${AXIOS_TITLE_MAX_CHARS}자·해설 ${AXIOS_BRIEF_MAX_CHARS}자)을 넘어 완결된 문장으로 압축했습니다.`,
      );
    }

    // 2단 구조(완결 제목 + 2문장 해설) 기본 일원화: AI 생성 단계에서는 어색한 중간 부제(subtitle)·불릿을 자동 주입하지 않는다
    const finalId = candidate.id || fb?.id || `issue-${idx + 1}`;
    usedIds.add(finalId);
    repaired.push({
      id: finalId,
      title,
      brief,
      memoTone,
      channel,
      topic: candidate.topic || fb?.topic || channel,
      sentiment:
        candidate.sentiment === "bullish" || candidate.sentiment === "bearish"
          ? candidate.sentiment
          : fb?.sentiment ?? "neutral",
      sources:
        Array.isArray(candidate.sources) && candidate.sources.length > 0
          ? candidate.sources
          : fb?.sources ?? [],
      ...(fb?.url ? { url: fb.url } : {}),
      ...(fb?.publishedAt ? { publishedAt: fb.publishedAt } : {}),
      ...(fb?.publishedAtYmd ? { publishedAtYmd: fb.publishedAtYmd } : {}),
      ...(fb?.mustCarry || candidate.mustCarry ? { mustCarry: true } : {}),
      articleCount: fb?.articleCount ?? 1,
    });
  }

  const envelope = createSuccessEnvelope<AxiosUnitIssue[]>(repaired, {
    warnings,
    protected_fields_detected: Array.from(new Set(protectedDetected)),
    boundary_note:
      "본 5대 핵심 이슈는 중개사 설정 권역·관심 분야 기반으로 AI 클러스터링 및 팩트 검증(TF8·M11)을 거쳤습니다.",
    confidence: "memo_based_inference",
    source_refs: [{ type: "api", label: "magazine-axios-cluster-tf8" }],
  });

  return { unitIssues: repaired, warnings, envelope };
}

export interface Tf8BriefingPolishPromptInput {
  draftText: string;
  contextText?: string;
  cadence?: Tf8Cadence;
  regionFocus?: string;
  toneStance?: NewsletterToneStance;
}

/**
 * 1~3줄 거친 중개인 메모 → 일반 매수자·건물주 눈높이의 3줄 명사형 개조식(줄당 44자 이내) 순수 시장 브리핑 윤문 프롬프트
 */
export function buildTf8BriefingPolishPrompt(
  input: Tf8BriefingPolishPromptInput,
): {
  spec: TaskFlow8PromptSpec;
  systemPrompt: string;
  userPrompt: string;
  factBookContext: string;
} {
  const cad = CADENCE_PROMPT_META[input.cadence ?? "monthly"];
  const stanceKey = normalizeNewsletterToneStance(input.toneStance, "positive");
  const stance = TONE_STANCE_PROMPT_RULES[stanceKey];
  const draft = input.draftText.trim();
  const extraContext = input.contextText?.trim() ?? "";

  const factBookContext = [
    `목표 거래 온도: ${stance.label}`,
    draft ? `중개사 입력 초안(1~3줄 메모):\n${draft}` : "",
    extraContext && extraContext !== draft ? `참고 맥락(발행 호수·주력 권역·주요 이슈): ${extraContext}` : "",
    input.regionFocus ? `주력 권역: ${input.regionFocus.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const spec: TaskFlow8PromptSpec = {
    slotKey: "magazine_briefing_polish_tf8",
    version: "3.0",
    task: `중개사가 적은 짧은 메모를 바탕으로, 건물 매수자·건물주가 3초 만에 훑어보기 편한 ${cad.label} 3줄 명사형 개조식 시장 브리핑(각 줄 '• ' 시작 · 줄당 44자 이내 · 항목별 줄바꿈)으로 간결하게 다듬습니다.`,
    audience:
      "모바일로 소식지를 받아보는 빌딩 매수자·건물주. 한눈에 들어오는 쉬운 우리말과 명사형 종결('~지속', '~선호', '~점검 권장' 등)의 깔끔한 3줄 뷸렛 개조식을 선호합니다.",
    warnings: [
      ...COMMON_COPY_WARNINGS,
      "[70s-Buyer-Plain-Korean] '스프레드', '레버리지', '자기자본수익률', '밸류애드', '리파이낸싱' 등 어려운 금융·영문 전문용어를 쉬운 일상 우리말로 풀어쓰십시오.",
      "[Strict-3-Bullet-44-Char-Noun-Ending] 반드시 줄바꿈(\\n) 기준 정확히 3줄 개조식 뷸렛 목록으로만 출력하십시오. 각 줄은 '• '로 시작하고(앞에 '현장 분위기 :' 같은 라벨 금지), 서술형('~합니다/~입니다/~다') 대신 명사형('~지속', '~선호', '~완화', '~점검 권장' 등, 마침표 없음)으로 끝내며, 줄당 본문 길이는 44자 이내로 작성하십시오. 단, 줄 끝만 명사형으로 맺고 문장 중간의 조사('~을/를 위한', '~이/가 검증된')와 수치 앞 단위('평당', '감정가 대비', '연')는 생략하지 마십시오. '■ 소제목', 하이픈(-), 마크다운 강조(**), '감정평가 세금' 같은 어색한 축약어를 절대 넣지 마십시오.",
      `[Tone-Temperature-Framing] 현재 설정된 거래 온도는 [${stance.label}] 입니다. ${stance.briefingRule}`,
      `[Cadence-Consistency] ${cad.label} 뉴스레터이므로 '${cad.period}' 흐름에 자연스럽게 맞추십시오.`,
    ],
    outputContract:
      "소제목·따옴표·마크다운·앞 라벨 없이 '• 첫째 줄 명사형 요약\\n• 둘째 줄 명사형 요약\\n• 셋째 줄 명사형 요약' 형식의 3줄 개조식(줄당 44자 이내)만 출력.",
    situation: `${cad.label} 뉴스레터 상단 '시장 브리핑' 영역에 들어가는 중개인 3줄 개조식 브리핑입니다.`,
    knowledge: factBookContext || "상업용 빌딩 시장의 전반적인 매수·임대 흐름",
    logicChain: [
      "중개사 초안의 핵심 뜻(입지, 금리 분위기, 매수·세입자 흐름, 체크포인트)과 입력된 숫자만 그대로 추출합니다.",
      "줄바꿈(\\n)으로 나눈 정확히 3줄 '• 명사형 개조식'(줄당 본문 44자 이내, 마침표·앞 라벨 없음)으로 정리합니다.",
      "줄 수(3줄), 줄당 글자 수(<=44자), 명사형 종결, 미출처 숫자 0건, 소제목/마크다운 0건을 검증한 뒤 본문만 출력합니다.",
    ],
    fallbackRepair:
      "M11 핀포인트 윤문 교정: 미출처 숫자 제거 후 formatMarketBriefingThreeBullets(text, 44)로 3줄·줄당 44자 이내 명사형 개조식을 보장합니다.",
  };

  const { systemPrompt, userPrompt } = renderTf8Prompt(spec);
  return { spec, systemPrompt, userPrompt, factBookContext };
}

/**
 * M11 핀포인트 3줄·44자 명사형 개조식 시장 브리핑 윤문 교정기
 */
export function repairBriefingPolishOutputBlock(
  rawText: string,
  inputContext: string,
): {
  comment: string;
  warnings: string[];
  envelope: AgentOutputEnvelope<MarketBriefingPolishOutput>;
} {
  const warnings: string[] = [];
  const base = sanitizeReaderText(rawText)
    .replace(/^[""'']+|[""'']+$/g, "")
    .trim();
  const { cleaned, detected } = stripForbiddenSolicitation(base);
  const { repairedText, strippedNumbers } = repairUngroundedNumbers(cleaned, inputContext);
  if (strippedNumbers.length > 0) {
    warnings.push("입력에 없는 숫자가 감지되어 핀포인트 교정되었습니다.");
  }

  const normalized = formatMarketBriefingThreeBullets(
    repairedText,
    MARKET_BRIEFING_LINE_MAX_CHARS,
  );
  const fallbackPlain = formatMarketBriefingThreeBullets(
    sanitizeReaderText(inputContext),
    MARKET_BRIEFING_LINE_MAX_CHARS,
  );
  const finalComment = normalized || fallbackPlain;

  const output: MarketBriefingPolishOutput = {
    comment: finalComment,
  };

  const envelope = createSuccessEnvelope<MarketBriefingPolishOutput>(output, {
    warnings,
    protected_fields_detected: detected,
    boundary_note: "AI가 3줄·줄당 44자 이내 명사형 개조식으로 다듬은 시장 브리핑입니다.",
    confidence: "memo_based_inference",
    source_refs: [{ type: "memo", label: "broker-market-briefing" }],
  });

  return { comment: output.comment, warnings, envelope };
}

/**
 * M11 핀포인트 매물 추천 코멘트 교정기 & AI Core Envelope 래퍼
 */
export function repairCommentOutputBlock(
  rawText: string,
  inputContext: string,
): {
  comment: string;
  warnings: string[];
  envelope: AgentOutputEnvelope<MagazineCommentOutput>;
} {
  const warnings: string[] = [];
  const sanitized = sanitizeReaderText(rawText)
    .replace(/^[""'']+|[""'']+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const { cleaned, detected } = stripForbiddenSolicitation(sanitized);
  const { repairedText, strippedNumbers } = repairUngroundedNumbers(cleaned, inputContext);

  if (strippedNumbers.length > 0) {
    warnings.push("입력에 없는 숫자가 감지되어 핀포인트 교정되었습니다.");
  }

  let finalComment = repairedText.replace(/…|\.{2,}/g, "").trim();
  if (finalComment.length > 150) {
    finalComment = condenseKoreanParagraph(finalComment, 150);
  }

  const output: MagazineCommentOutput = {
    comment: finalComment || sanitizeReaderText(inputContext).slice(0, 120),
  };

  const envelope = createSuccessEnvelope<MagazineCommentOutput>(output, {
    warnings,
    protected_fields_detected: detected,
    boundary_note: "AI가 다듬은 매물 추천 코멘트입니다.",
    confidence: "memo_based_inference",
    source_refs: [{ type: "memo", label: "broker-deal-comment" }],
  });

  return { comment: output.comment, warnings, envelope };
}

// ── M5.3 국소 핀포인트 재작성 & 무소식 주간 정직 고지 템플릿 ──

export function buildPinpointElementRewritePrompt(input: {
  elementPath: string;
  badText: string;
  ruleId: string;
  rewriteExamples: Array<{ before: string; after: string | null; why?: string }>;
}): { systemPrompt: string; userPrompt: string } {
  const examples = input.rewriteExamples
    .slice(0, 3)
    .map(
      (ex, i) =>
        `예시 ${i + 1}) 수정 전: "${ex.before}" → 수정 후: "${ex.after ?? "(삭제)"}"${ex.why ? ` (사유: ${ex.why})` : ""}`,
    )
    .join("\n");

  return {
    systemPrompt:
      "당신은 한국 경제부 데스크 교열 에디터입니다. 통과한 다른 카드나 문장은 건드리지 말고, 지정된 단일 요소 1개만 규칙 위반 없이 담백한 존댓말 평서문으로 교정하세요. 새 숫자 창작은 절대 금지합니다.",
    userPrompt: [
      `교정 대상 경로: ${input.elementPath}`,
      `위반 규칙: ${input.ruleId}`,
      `원문: "${input.badText}"`,
      examples ? `참고 교정 사례:\n${examples}` : "",
      `위 원문만 규칙에 맞게 다듬어 한 문단으로 반환하세요.`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

export function buildZeroNewsWeeklyNotice(nextScheduleText?: string): {
  headline: string;
  briefing: string;
  zeroNewsNotice: string;
} {
  const scheduleLine = nextScheduleText?.trim()
    ? `다음 주요 일정: ${nextScheduleText.trim()}`
    : "주요 금리·세법·실거래 지표가 공표되는 대로 바로 정리해 보내드리겠습니다.";
  return {
    headline: "이번 주에는 매수 판단을 바꿀 확정 소식이 없었습니다",
    zeroNewsNotice: `이번 주에는 매수 판단을 바꿀 확정 소식이 없었습니다. ${scheduleLine}`,
    briefing: [
      "• 이번 주에는 매수·대출·세금 조건을 바꾸는 신규 확정 발표가 없었습니다.",
      `• ${scheduleLine}`,
      "• 기존 보유 건물 및 검토 매물의 등기·임대차 조건은 변화 없이 유지됩니다.",
    ].join("\n"),
  };
}
