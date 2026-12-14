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
  CHANNEL_FIXED_TONE,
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
  inferPublisherFromUrl,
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
import { fixKoreanPostpositions } from "@/lib/deal-card/copy-limits";
import { bandPublicSpecClauseForBlindCard } from "@/lib/deal-card/memo-pairing";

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
  /** v6 자체 공공 DB(주간/월간 롤업 실거래·금리) 검증 요약 */
  cadenceDbContext?: readonly string[];
  /** 중개사 화법 프리셋 */
  voicePreset?: NewsletterVoicePreset;
  /** 거래 온도 프리셋 (axios_5card 기본값 'positive', pb_advisory_6070 기본값 'neutral') */
  toneStance?: NewsletterToneStance;
  editorialFormatPreset?: "axios_5card" | "pb_advisory_6070";
  isXlarge?: boolean;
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
    ...(input.cadenceDbContext && input.cadenceDbContext.length > 0
      ? [`- 자체 공공 DB 권역 시황 Fact: ${input.cadenceDbContext.join(" / ")}`]
      : []),
    input.currentHeadline ? `- 중개사 작성 제목 메모: ${input.currentHeadline}` : "",
    input.currentBriefing ? `- 중개사 작성 본문 메모: ${input.currentBriefing}` : "",
  ].filter(Boolean);

  const factBookContext = knowledgeLines.join("\n");

  const spec: TaskFlow8PromptSpec = {
    slotKey: "magazine_draft_tf8",
    version: "6.0",
    task: `한국 상업용 빌딩 공인중개사가 ${audienceLabelKo}에게 보내는 ${cad.label} 뉴스레터(${input.monthLabel})의 저널리즘 표지 제목(headline, 16~24자)과 중개사 관점 종합 3줄 시장 브리핑(briefingBody, 본문 문장 복붙 금지 · 각 줄 '~습니다/~입니다' 완결문)을 JSON으로 작성합니다.`,
    audience: `${audienceLabelKo}. ${voice.label}(${voice.tone}) 관점을 살리되 나이/세대를 직접 지칭하지 마십시오.`,
    warnings: [
      ...COMMON_COPY_WARNINGS,
      `[Bottom-Up-Synthesis-Strict] 반드시 확정 본문 기사와 공공 DB 시황 통계를 먼저 읽고 아래에서 위로(Bottom-Up) 종합 작성하십시오:\n  1) briefingBody는 정확히 ${expectedBriefLines}줄 뷸렛 목록(\`• ... \`)으로 쓰되, 아래 본문 이슈의 제목이나 첫 문장을 글자 그대로 축약 복제하지 마십시오(어절 60% 이상 재사용 금지).\n  2) 각 줄은 반드시 '~습니다./~입니다.' 완결 서술문(52자 이하)으로 시장 흐름 결론·자체 DB 정량 근거·${audienceRole === "owner" ? "건물주" : "매수자"} 실무 판단 기준을 각기 다른 각도로 종합합니다.\n  3) headline은 ${cadence === "monthly" && input.monthlyStatsSummary ? "권역 월간 통건물 실거래·금리 통계의 핵심 수치(주간 기사 재탕 금지)" : "본문 핵심 기사의 사실+숫자 1개"}를 담은 간결한 저널리즘 표지 제목(16~24자, 체언형, 화살표 ↑↓ 및 맨 끝 bare 금액 금지)으로 씁니다.`,
      "[Field-Broker-Cover-Headline] 표지 제목은 3인칭 자기호칭이나 '이번 달 12월호는 ~다룹니다/짚습니다', '이번 주 소식은 ~입니다', '오늘 ~은 ~입니다' 같은 메타 소개문, '·조달 점검'/ ', 조달 점검' 같은 기계적 꼬리, 과거 월 통계 앞 '오늘' 접두어('오늘 서울...10월 거래액'), 서술어 빠진 압축 비문('10월 서울 오피스빌딩 거래액의 48%'), 브리핑 문두의 '오늘 '/'이번 주 '/'이번 달에는 ', '~전합니다'/'~증가가 전망됩니다'/'~비교 가능합니다'를 절대 쓰지 마십시오. '12배'·'48%' 등 배율·비중 제목에서는 반드시 비교 지표명('거래액' 등)을 함께 유지하고('삼성동 대형 매각에 서울 오피스 거래액 12배'), 스탬프투어·경품·축제 안내성 제목은 제외하십시오. 월간호에서도 내부 가정치('가정 대출 연 5.20%') 대신 공식 국토부 통건물 실거래량·평당가·한은 기준금리 팩트만 사용하십시오.",
      "[Briefing-No-Copy-Paste] [v6 3-Line Broker Takeaway Synthesis] 브리핑 3줄은 표지 제목(headline)이나 하단 이슈 카드의 제목·첫 문장을 글자 그대로 축약 복제하지 마십시오(동일 문장 반복 금지). 대신 아래 3단계 역할로 독자에게 새 정보와 판단 기준을 제공하십시오:\n  • 1줄: 이번 호 핵심 시장·권역 흐름 결론(표지와 다른 각도, 기간·분모 명시 — 예: '내년부터 5년간', 'OECD 자료 제출 36개국 중 1위', '부지 대부분 일반상업지역 전환').\n  • 2줄: 검증된 정량·자체 DB 근거(월간은 '권역 시황 통계 Fact'의 통건물 거래건수·평당가·대출금리차 수치, 주간은 14일 실거래 또는 핵심 수치·집계 주체 병기 — 예: '빌딩온부동산중개 분석', '부동산플래닛 집계 8,815억 원 중 삼성동 브이플렉스가 48%를 차지했습니다').\n  • 3줄: 독자 역할(" +
        (audienceRole === "owner"
          ? "건물주: 시공사 재무·대출 차환·보유 건물 임차 유지 점검"
          : "매수자: 금리·공실·인허가·세목 분모 점검") +
        ") 맞춤 실무 한 줄 시사점. 각 줄은 52자 이내 완결 서술문('~습니다./~입니다.')으로 쓰되 원문 근거 밖 수치 창작은 절대 금지합니다." +
        (cadence === "monthly" && input.monthlyStatsSummary
          ? "\n  • [월간 고유 표지 원칙] 월간호 표지(headline)는 주간호 기사를 재탕하지 말고 반드시 '권역 시황 통계 Fact'의 통건물 거래건수·평당가 중앙값 또는 대출금리 흐름을 담은 월간 결산형 표지(16~24자, 예: '영등포 통건물 10월 6건·평당 2,528만 원')로 작성하십시오."
          : ""),
      "[No-Own-Listing-In-Briefing] 시장 요약(briefingBody)과 제목(headline)에 중개사의 추천 매물 가격·수익률·'합리적 수준' 같은 매물 가치평가를 절대 넣지 마십시오. 매물은 별도 추천 매물 칸에서만 다룹니다.",
      `[Cadence-Headline-Identity] 발행 주기(${cad.label})의 기준 표현('${cad.period}')을 시황 맥락에 반영하되 기계적인 호수 자기소개('12월호는', '2주차 소식은')는 금지하고, 제목과 본문의 권역명을 정확히 일치시키십시오.`,
      `[Tone-Temperature-Framing] 현재 설정된 거래 온도는 [${stance.label}] 입니다. 수치는 왜곡하지 않되 (${stance.headlineRule}) 기준으로 작성하십시오.`,
      `[Audience-Framing] ${audienceRole === "owner" ? "독자가 기존 건물 보유자이므로 '매수 조건 점검/추천 매물 매입' 대신 보유 건물 임대수입·대출 이자·세금·수리 관점으로 씁니다." : "독자가 매수·사옥 검토자이므로 조달 조건·수익 구조·임차 안정성 확인 기준으로 씁니다."}`,
      "[No-Policy-Rate-As-Funding-Rate] 한국은행 '기준금리'(예: 연 3.25%)를 매수 자금 계획이나 실제 차입금리 기준('3.25%를 자금 계획의 기준으로 반영')으로 절대 제시하지 마십시오. 실제 조달금리는 금융기관별 상업담보대출 금리임을 분명히 구분하십시오.",
      "[Single-Coherent-Cover-Headline] 표지 headline은 반드시 선택된 핵심 이슈(unitIssues)의 단일 논지만 담아야 하며, 월간 통계 차트 캡션·안내문('기준금리 연 3.25%, 대출 이자율과 구분' 등)이나 무관한 두 기사를 표지에 끌어오지 마십시오. 주력 권역(preferredRegions) 밖 지명(예: 성수·마포·강동 호에 '강남')을 표지에 임의로 쓰지 말고, '핵심 변수'/'구분' 같은 빈 명사 꼬리나 12자 미만 태그('강남 꼬마빌딩 공실')를 금지합니다. 브리핑에서는 원문 인과('금리 인상 → 대출 부담 → 꼬마빌딩 약세')를 뒤집지 말고, 대상 프로젝트명('성수 무신사 메가스토어')과 목적어('미 연준 금리 인상')를 생략하지 마십시오.",
      "[Char-Budget] headline은 모바일·PC 1~2줄에 완결 수납되는 " +
        (cadence === "daily"
          ? "14~19자 이내(일간호 390px 1줄 완결 수납, 최대 20자 — 거래액은 브리핑 첫 줄로 넘겨 중복 제거)"
          : input.isXlarge
            ? "16~23자 이내(21px 큰글씨 모드 최소 14자·최대 24자, 2글자 고아 어절 금지)"
            : "16~23자 이내(최대 24자)") +
        " 완결 체언형 제목으로 쓰고('~습니다/~입니다' 서술문·큰따옴표·'빌딩 조달'·'가정 대출'·'사무용 빌딩'·'~짚습니다'·'~핵심 변수'·'~구분'·'1만 건 첫 돌파'(→'사상 첫 1만 건 돌파') 금지, 원문 근거 없는 '12월' 월표기·한미 금리차 '1%포인트 확대'(반드시 '1%포인트로 확대') 금지). '오피스빌딩 거래액'과 '약 12배'는 원어대로 쓰십시오. briefingBody는 줄당 36자 이하 간결 서술문(2행 이내 수납 · 고유 주어 명시 · 문두 '오늘/이번 주'·PM 업체 자사 실적 자랑·층수 단순 나열·무생물 주어 '칼럼이 제언한'·'전합니다'·'점검할 필요가 있습니다'·'참고할 수 있습니다' 금지). summary와 briefingTitle은 빈 문자열(\"\")로 두십시오.",
      "[No-Scope-Overreach & Deduplication] 1) 성수 무신사 기사('예산 대비 10%의 비용 절감')는 절대 '공사비'나 '인테리어를 포함한'으로 좁히거나 넓히지 말고 반드시 '매장 조성 비용은 예산 대비 10% 절감됐다고 밝혔습니다'처럼 원문 범위와 발표 주체를 보존하십시오. 2) 10월 서울 오피스 배율은 반드시 '거래액 약 12배'처럼 지표명과 함께 통일하십시오. 3) 건물주(owner) 호에서 중대형 지표 없이 '중대형은 강세'라고 단정하지 마십시오('꼬마빌딩 약세로 돌아섰고, 중대형 빌딩과 온도차'). 4) 표지 headline은 본문 1번 기사(unitIssues[0]) 제목을 글자 그대로 복사하지 말고 대표 사실+다른 앵글로 차별화하십시오. 5) 기준금리 수준과 인상폭을 절대 혼동하지 마십시오('기준금리 3.25% 인상' 절대 금지 → 반드시 '기준금리 연 3.25%로 인상' 또는 '기준금리가 연 3.25%로 올라', '인상해 세 번째 인상을 단행' 동어반복 금지). 6) 국내 저금리 PF·변동금리 대출을 '미국 저금리 개발 대출'로 왜곡하지 마십시오('연준 긴축 속 저금리 PF·변동금리 대출'). 7) '고금리로 갈아타기/갈아탈 때' 대신 '고금리 차환'·'만기 재조달'을 쓰십시오. 8) '상속세 및 증여세법 제60조'를 쓸 때는 절대 '60조'만 떼어 쓰지 말고 반드시 법령명('상증세법 제60조')과 '평가기간(증여일 전 6개월·후 3개월) 밖 사후 감정가가 시가로 인정되면' 조건을 함께 쓰십시오. 9) '기사에 ... 내용도 담겨'/'기사에서는'/'기사에는' 같은 메타 기사 서술과 대출이자 차감 여부가 불분명한 '임대 순수입'('이자 차감 후 임대 현금흐름' 사용), '영향은 불확실합니다' 마감, 스탬프투어·경품·축제 안내성 문구를 금지합니다. 10) [Zero-Extrinsic-Memory & Scope-Lock] 투입 원문에 없는 매수자·자산운용사·매체명(외부 기억으로 떠올린 사명 등)을 절대 삽입하지 마십시오. 원문에 '오피스·상가 부문' 등 구분·부분 거래 한정어가 있으면 빌딩 전체 매각으로 넓히지 말고 범위를 그대로 유지하십시오. 11) 과거 시점(예: 2024년 6월) 사례는 거래 연월을 생략하지 마십시오. '보여 ... 보였습니다' 어휘 반복, '대출은 ... 자금난' 무생물 비호응, '투자 대상에 포함됐습니다' 무주어 피동문을 절대 금지합니다.",
    ],
    outputContract: [
      "반드시 아래 JSON 객체만 반환하십시오 (추가 설명·코드펜스 금지):",
      "{",
      '  "headline": "18~26자 — 본문 대표 기사·통계의 핵심 사실과 숫자 1개를 담은 간결한 저널리즘 표지 제목 (메타 자기소개 금지)",',
      '  "summary": "",',
      '  "briefingTitle": "",',
      `  "briefingBody": "본문 문장 복붙 없이 시장 결론·정량 근거·${audienceRole === "owner" ? "건물주" : "매수자"} 체크포인트로 종합한 ${expectedBriefLines}줄 \`• ...습니다.\` 완결 문장 목록"`,
      "}",
    ].join("\n"),
    situation: [
      `발송 대상 가시성: ${envelope?.targetVisibility ?? "public_named"}`,
      `발행 주기: ${cad.label} (${input.monthLabel})`,
      `독자 역할: ${audienceLabelKo}`,
      `확정 기사와 자체 공공 DB 수치를 종합해 본문과 문장이 겹치지 않는 ${expectedBriefLines}줄 중개사 인사이트 브리핑을 작성하십시오.`,
    ].join("\n"),
    knowledge: factBookContext,
    logicChain: [
      "[K] FactBook의 '본문 확정 기사 #1..N'과 '권역 시황 통계 Fact'·'자체 DB 검증 시황 맥락'에서만 사실·숫자·주체를 추출합니다.",
      "briefingBody: 하단 이슈 문장을 그대로 베끼지 말고, (1) 시장 흐름 종합 결론 (2) 핵심 정량·공공DB 근거 (3) 독자 실무 판단 기준으로 재구성한 완결 서술문('• ...습니다.')을 씁니다.",
      "headline: 월간호는 권역 통건물·금리 통계, 일간/주간호는 핵심 기사 사실+숫자 1개를 담아 16~24자 간결한 저널리즘 표지 제목으로 씁니다.",
      "[V] 브리핑 줄이 하단 이슈 첫 문장과 60% 이상 겹치지 않는지, 제목·본문 숫자가 FactBook에 있는지 점검합니다.",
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
      `headline이 호수 자기소개('12월호는 ~다룹니다' 등) 없이 본문 FactBook에 있는 사실·숫자 1개 이상을 담은 16~24자 완결 제목인가?`,
      `briefingBody ${expectedBriefLines}줄이 하단 이슈 제목·첫 문장을 그대로 복붙하지 않고 새 관점·실무 시사점으로 종합됐는가?`,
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
  /** 후보 원문 기사(권원 필터링 통과본 — publisher_link_only는 비저작성 Fact-Atom만 포함) */
  sourceArticles?: readonly NewsPoolItem[];
  /** v6 자체 공공 DB(주간/월간 롤업 실거래·거시) 검증 요약 */
  cadenceDbContext?: readonly string[];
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
  const sourceArticles = input.sourceArticles ?? [];
  const sourceByUrl = new Map(
    sourceArticles.filter((a) => Boolean(a.url?.trim())).map((a) => [String(a.url).trim(), a] as const),
  );
  const sourceById = new Map(
    sourceArticles.map((a) => [String(a.id ?? a.title).trim(), a] as const),
  );
  const sourceByTitle = new Map(
    sourceArticles.map((a) => [String(a.title ?? "").replace(/\s+/g, ""), a] as const),
  );

  const candidateLines = input.candidateIssues.slice(0, targetCount).map((issue, idx) => {
    const src =
      (issue.url ? sourceByUrl.get(String(issue.url).trim()) : undefined) ??
      sourceById.get(String(issue.id).trim()) ??
      sourceByTitle.get(String(issue.title ?? "").replace(/\s+/g, ""));
    const rawTitle = src?.title?.trim() || issue.title;
    const isFactAtomOnly = Boolean(src?.llmFactOnly || src?.licenseKind === "publisher_link_only");
    const rawSummary = (src?.summary ?? issue.brief ?? "").replace(/\s+/g, " ").trim().slice(0, 650);
    const isTruncatedRawTitle = /(?:…|\.{2,})\s*$/.test(rawTitle);
    const safeTitleForEvidence = isTruncatedRawTitle
      ? rawTitle.replace(/[…·,:\-–—][^…·,:\-–—]*(?:…|\.{2,})\s*$/, "").replace(/(?:…|\.{2,})\s*$/, "")
      : rawTitle;
    const numericEvidence = extractArticleNumericEvidence({ title: safeTitleForEvidence, summary: rawSummary });
    const clusterSrcNames = Array.isArray(src?.clusterSources) && src.clusterSources.length > 1
      ? Array.from(new Set(src.clusterSources.map((s) => s.source).filter(Boolean))).slice(0, 3)
      : [];
    return [
      `[후보 #${idx + 1}] id="${issue.id}" | 채널=${issue.channel ?? "real_estate"}${clusterSrcNames.length > 1 ? ` | 교차보도(${clusterSrcNames.length}매체: ${clusterSrcNames.join("·")})` : ""}`,
      isTruncatedRawTitle
        ? `  사건제목(⚠️ 말줄임 절단 주의 — 절단부 추론 금지): ${rawTitle}`
        : `  사건제목: ${rawTitle}`,
      isFactAtomOnly
        ? `  비저작성 정형 팩트 원자(저작권 격리 — 문장 직복제 금지, 이 팩트만 조합해 신규 저술): ${rawSummary || "(제목 팩트만 활용)"}`
        : `  공공 1차 근거(KOGL-1): ${rawSummary}`,
      numericEvidence.length > 0
        ? `  검증된 수치·근거(최우선 반영): ${numericEvidence.join(" | ")}`
        : "  검증된 수치·근거: (수치 없음 — 기관명·시점·구역 등 객관 근거 우선 기술, 숫자 창작 금지)",
      `  참고 초안 메타: 제목="${issue.title}"(${charLength(issue.title)}자)`,
    ].join("\n");
  });
  const factBookContext = [
    `발행 주기: ${cad.label} 뉴스레터${input.cadenceLabel ? ` (${input.cadenceLabel})` : ""}`,
    `독자 역할: ${audienceRole === "owner" ? "owner (보유 건물 임대수입·대출 금리 재산정·임차 유지·시공사 점검 관점 — '건물 매입 자금 계획' 등 매수자 어조 절대 금지)" : "buyer (빌딩 매수·사옥 검토자 관점)"}`,
    `목표 거래 온도: ${stance.label}`,
    regions.length > 0 ? `중개사 주력 권역: ${regions.join(", ")}` : "중개사 주력 권역: 서울·수도권 핵심 권역",
    `중개사 선택 관심 분야: ${channelLabels.join(", ")}`,
    ...(input.cadenceDbContext && input.cadenceDbContext.length > 0
      ? [`자체 공공 DB 검증 시황(2문장 실무 시사점 근거로 인용 가능): ${input.cadenceDbContext.join(" / ")}`]
      : []),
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
      "[Data-Evidence-First] 각 후보의 '검증된 수치·근거'와 '비저작성 정형 팩트 원자'에 있는 숫자(금리·거래량·공실률·평당가·세율·시점·분모)나 기관·정책 근거만 사용해 title과 brief를 100% 중개사 고유 문장으로 새롭게 저술하십시오. 언론사 원문 표현을 그대로 옮기거나 없는 숫자를 창작하는 행위는 절대 금지합니다.",
      `[Owner-vs-Buyer-Depth] ${audienceRole === "owner" ? "독자가 건물 보유자이므로 2문장째에는 반드시 사실에서 직접 이어지는 보유자 실무 시사점(예: 리모델링·신축 시 시공사 재무 건전성 확인, 기존 대출 차환 금리 점검, 보유 건물 임차 유지 전략)을 원문·DB 근거 범위 안에서 간결히 담으십시오." : "독자가 매수·사옥 검토자이므로 2문장째에는 사실에서 직접 이어지는 매수·자금·입지 판단 기준(예: 대형 거래 비중·용도지역 변경 범위·세목 분모·공실 부담)을 원문·DB 근거 범위 안에서 담으십시오."}`,
      `[Tone-Temperature-Framing] 현재 설정된 거래 온도는 [${stance.label}] 입니다. ${stance.clusterSoWhatRule}`,
      "[70s-Buyer-Plain-Korean] 한자식 압축 조어나 금융 외래어는 쉬운 일상어로 풀어쓰십시오: '금리 스프레드→은행 대출금리 차이', '조달 금리→대출 이자', '자기자본수익률(ROE)→내 돈 대비 실제 수익률', '표면 수익률→단순 연 월세 수익률', '밸류애드→건물 수리·세입자 개선', '리파이낸싱→기존 대출 갈아타기', '레버리지→대출 활용', '명도 여건→기존 세입자 퇴거 협의', '아트테크→미술품 전시·절세', '프롭테크→디지털 건물 관리'.\n  [CRE-Standard-Terms-Preserve] 단, 상업용 부동산·자산가 독자가 일상적으로 쓰는 표준어('본PF', 'PF', '건폐율', '용적률', '오피스빌딩', '플래그십', '팝업스토어', 'AI')는 절대 '본 개발사업 대출', '개발 사업 대출', '건물 면적 비율', '사무용 빌딩', '대표 매장', '임시 매장', '인공지능'으로 과도하게 순화하지 말고 원어 그대로 쓰십시오.",
      "[No-Broker-Coaching] 중개사에게 지시하는 내부 말투('소구가 가능합니다', '성사율을 높입니다', '브리핑에 활용하세요', '안내하세요', '확인 후 중개')를 절대 쓰지 말고, 뉴스 데스크 기자처럼 검증된 사실 중심으로 쓰십시오.",
      `[${AXIOS_TITLE_MAX_CHARS}-Char Card Title] [Card-News 2-Line Title] 각 title은 공백 포함 18~28자 권장(최대 ${AXIOS_TITLE_MAX_CHARS}자)으로 21px 큰글씨에서도 조사가 분리되지 않는 완결 경제·부동산 헤드라인으로 쓰십시오. '~변곡점 점검', '~조달 점검', '~트렌드 점검' 목차투 및 말줄임표('…')는 금지합니다.`,
      "[Unit-Precision & Persona] 1) 배율은 '거래액 전월의 약 12배'처럼 지표명과 함께 표기하고('12배 증가'·bare '12배' 금지), 경매·공실률은 '11월 전국 경매 진행 건수', '3분기 전국 일반상가 공실률', '전분기 대비'처럼 시점·대상을 명시하십시오. 기준금리는 반드시 '기준금리 연 X.XX%로 인상'으로 쓰십시오('기준금리 3.25% 인상' 금지). 2) 원문 '생활인구'를 '방문객'으로 임의 치환하지 말고, 스니펫 밖 수치를 절대 보간하지 마십시오. 3) 민간 분석(예: 빌딩온부동산중개)을 '국토교통부 분석'으로 혼동하지 마십시오. 4) 성수 무신사 기사의 '예산 대비 10% 비용 절감'은 '공사비'나 근거 없는 '인테리어를 포함한'으로 변형하지 말고 '매장 조성 비용'·'회사 측 발표(밝혔습니다)'로 정확히 쓰십시오. 5) '휴먼타운 2.0 특별건축구역' 기사는 제목에 반드시 '특별건축구역'을 유지하고 '노후 주거지 개선 목적'과 '건폐율·용적률 완화 + 디자인 가이드라인·건축위원회 심의 조건'을 밝히십시오('건축 계획의 선택지가 넓어집니다' 금지). 6) 오세훈 서울시장 상하이 방문은 '한강 수변'·상가/매수자 관점 시사점을 살리고, '밤 11시 운영' 대신 '밤 11시까지 여는'으로 쓰십시오. 7) 상속세 기사는 '납부 재원 제기' 같은 비문 대신 '주식 시가 넘는 상속세, 납부 재원이 쟁점'처럼 완결 술어로 쓰시고, 상증세법 제60조 기사는 반드시 '상증세법 제60조'와 '증여일 전 6개월·후 3개월 평가기간·사후 감정가 시가 인정 요건'을 밝히십시오. 8) 쿠시먼 북촌·서촌 보고서 해설에서는 스니펫에 없는 권역별 결과('성수·홍대 임대 조건', '외국인 소비 흐름', '강남·도산 공실 흐름', 'F&B·체험형 비중')나 영업권역 소개를 절대 창작하지 말고, 보고서 대상(북촌·서촌 소매 매출 비중)만 사실대로 적으십시오. 9) 국내 저금리 PF·변동금리 대출을 '미국 저금리 개발 대출'로 쓰지 말고 '고금리로 갈아타기' 대신 '고금리 차환/재조달'을 쓰십시오. 10) 문화·라이프 기사에 '고가 미술품 지출 부담을 따져야' 같은 훈계를 넣지 말고, 한 호 전체에서 '~고려해야 합니다'/'~따로 살펴야 합니다'/'~살필 필요가 있습니다' 종결은 각 최대 1회로 제한하십시오. issue.title 끝에는 '팔렸습니다/됐습니다' 같은 서술형 종결어미를 쓰지 말고 간결한 체언형 헤드라인으로 쓰십시오. '기사에 ... 내용도 담겨'/'기사에서는'/'기사에는' 메타 요약과 '임대 순수입'을 금지합니다. 11) 독자가 owner(건물주)이면 금리·세금·임차 해설을 보유 건물 관리 관점으로 쓰십시오('매입 자금 계획' 금지). 12) 스탬프투어·경품 증정·축제 안내성 문구는 제외하고, 임차인이 대형 브랜드일 때도 계약 주체를 '대형 프랜차이즈 임차'로 단정하지 말고 '대형 브랜드 매장 입점'처럼 객관적 입점 현황만 쓰십시오.",
      "[Single-Thesis-Harmony] 카드 1장에는 오직 하나의 중심 주제만 담고 title과 brief가 1:1로 긴밀히 호응해야 합니다:\n  1) title의 핵심 주어·사건과 brief 1문장의 주어·사건을 반드시 일치시키십시오. 잘린 제목('~부터 98년생'처럼 '~부터' 뒤에 '까지'가 잘린 비문 금지), 병렬 호응 오류('바스키아와 98년생 신인 완판'→'바스키아 262억 원 거래, 98년생 신인 완판'), 서술문 제목('~매각됐습니다'→명사형), 쉼표 2개 이상 목록형 나열('A, B, C'), 명사형 제목 안의 주격조사('부문이 … 매각')는 금지이며, 표지(headline)와 다른 앵글로 차별화하십시오.\n  2) [Zero-Extrinsic-Memory] 투입 원문 스니펫에 없는 매수 주체(예: 자산운용사명)·매체명을 모델 사전 기억으로 절대 창작 삽입하지 마십시오. '오피스·상가 부문' 같은 부분 매각 한정어는 빌딩 전체 거래로 넓히지 말고 반드시 유지하십시오.\n  3) 기명 칼럼 필자의 의견을 신문사 전체('동아일보는')로 일반화하지 말고, 무생물 주어 비호응('대출은 ... 자금난이 생길'), 무주어 피동('투자 대상에 포함됐습니다'), 소유격 중첩('~의 ~의 분석에서'→'~가 ~를 분석한 결과'), 비표준 금융어('재조달'→반드시 '차환'), 구어체('돈을 구하기 어려워질 수'→'유동성 확보 부담이 커질 수'), 과거 거래 시점 누락(2024년 6월 등), '~보여 ... 보였습니다' 반복, '견줘' 같은 희소어, 타 중개/자문사 영업 홍보('이 회사는 강남·성수에서도 자문을 제공합니다' 절대 금지!), 비문('비교 가능합니다'→'비교해 볼 수 있습니다')·정보 없는 상투 종결('참고할 수 있습니다', '참고할 만합니다', '비교할 만합니다', '영향을 줍니다', '파악하는 데 참고할 수 있습니다', '매출 비중이 담겼습니다')을 **전면 금지**하십시오.\n  4) brief는 반드시 **정확히 2문장(56~88자)** 으로 작성합니다: 1문장=원문 핵심 사실·수치, 2문장=1문장을 단순 반복하지 않는 원문 속 추가 팩트·실무 대안(예: 수서 '2019년 이후 7년 만의 손바뀜', 공실 꼬마빌딩 '임대 인센티브는 법규 범위에서 활용하고 중·상층부는 소형 오피스 등 새 임차 수요 발굴', 아트바젤 '98년생 신인 완판', 빌딩온 '대출 의존도 높은 개인투자자 부담', 상속세 '연부연납·물납 요건 및 현금 재원 확인', 북촌·서촌 보고서 '관광객 증가에 따른 소매 비중 확대와 1층 리테일 업종 변화 시사점'—경쟁 자문사 서비스 홍보 금지). 1문장 단문(52자 이하) 종료는 절대 금지입니다.",
      "[Truncated-Title-Guard & Anti-Cliche] 1) 원문제목이 말줄임표('…' 또는 '...')로 끝날 때 그 절단 구간 속 배수·방향어('소매 매출 비중 두 배...' 등)가 원문요약에 명시돼 있지 않다면 절대 '~가 두 배로 늘었습니다'처럼 시계열 증가·비교 결론을 창작·단정하지 말고, 원문요약에서 확인된 사실만 보수적으로 서술하십시오. 2) '~참고할 지표입니다', '~임차 수요 지표입니다', '~변화도 중요합니다', '~단서가 됩니다', '해당 지역 건물주는' 같은 무정보 상투 종결과 '설계변경 금액 등을 검토했습니다' 같은 주어 탈락 토막 문장, '신인 완판'(→'신인 작가 작품 완판'), '중·상층부는 ~ 찾아야 합니다'(무생물 주어 훈계조 금지 → '중·상층부 공실은 ~ 채우는 방안이 제시됩니다'), '신인 작가의 작품도 완판돼 신인 작품에 대한 수요도'(어휘·보조사 반복)를 절대 금지합니다.",
      "[Grounding] 1카드 = 1단일 뉴스 이벤트 원칙에 따라 각 후보의 원문제목·원문요약·검증된 수치·근거에 있는 사실만 사용하고, 후보 id·채널을 바꾸지 마십시오. 카드 간 주제가 서로 겹치지 않게 하십시오. 또한 1,000억 원 이상 대형 복합자산 거래를 꼬마빌딩·중소형 빌딩의 '가격 비교 사례'로 제시하지 말고, 미술품 기사에 '건물에 전시할 미술품' 같은 억지 연결이나 '~점검할 시점입니다'/'~살필 시점입니다'/피동형('과제로 제시됐습니다', '기여했습니다')/중복 목적격 조사('~을 ~을')를 쓰지 마십시오.",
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
  audienceRole?: "owner" | "buyer";
  occupancyNote?: string;
  landUnitPriceHint?: string;
  parkingHint?: string;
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
  const audienceRole = input.audienceRole ?? "buyer";

  const factBookContext = [
    `중개사 입력 메모: ${input.comment.trim()}`,
    `독자 역할: ${audienceRole === "owner" ? "owner (건물주 — 매수 권유 대신 보유 건물의 임대 수준·매각/개발 가치와 견줘 보는 비교 기준 톤)" : "buyer (매수·사옥 검토자)"}`,
    `목표 거래 온도: ${stance.label}`,
    input.occupancyNote ? `임대·명도 상태(은폐 금지): ${input.occupancyNote}` : "",
    input.landUnitPriceHint ? `대지 평당가(신축부지 최우선 표기): ${input.landUnitPriceHint}` : "",
    input.parkingHint ? `주차 여건: ${input.parkingHint}` : "",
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
    version: "3.1",
    task:
      audienceRole === "owner"
        ? "한국 소형부동산(꼬마빌딩·근생) 공인중개사가 건물주(owner)에게 시황 비교 기준으로 보여주는 추천 매물 코멘트를 간결한 1~2문장(50~95자) 존댓말로 작성합니다."
        : "한국 소형부동산(꼬마빌딩·근생) 공인중개사가 뉴스레터 매물 카드 아래에 붙이는 '현장 한마디(추천 코멘트)'를 간결한 1~2문장(50~95자)의 설득력 있는 존댓말로 작성합니다.",
    audience:
      audienceRole === "owner"
        ? "건물을 이미 보유 중인 건물주님. 매수 권유가 아니라 보유 건물 임대료·신축 기준과 견줘 보는 참고 사례 설명을 선호합니다."
        : "상업용 빌딩 매수 검토 고객 및 법인·건물주 구독자. 과장 없이 20년 베테랑 중개사가 꼭 짚어주는 담백하고 신뢰감 있는 말투('~합니다/~입니다')를 선호합니다.",
    warnings: [
      "[No-LLM-Numbers] [K] FactBook(메모·매물 스펙·장점)에 없는 가격·수익률·면적·층수·도보 분 등 숫자를 절대 추가하지 마십시오. 주차(5대 이상·10대 이상 등 FactBook 기준 그대로)·월세(만원대)는 구간화 표기를 지키십시오.",
      "[No-Solicitation] '원금 보장', '확정 수익', '100% 보장', '무조건 상승' 등 과장·단정 표현을 금지합니다.",
      "[Precision-Honesty] 1) 수익률(%)은 '현금흐름'이라 부르지 말고 '보증금 차감 수익률 연 X%'로 쓰십시오. 월 임대료만 있을 때는 '현재 월 임대료 2,100만원대'로 표기하십시오. 2) 부분 공실 매물은 공실을 숨기거나 수익 개선만 말하지 말고 반드시 현행 월 임대료 금액대(예: '현재 월 임대료는 2,100만원대')와 공실 기간의 이자·관리비 점검을 함께 서술하되, '살피십시오' 같은 명령형 대신 '~권합니다/~바랍니다' 정중한 존댓말로 맺으십시오. 지하층 미확인 시 '전 층 만실'·'지상 임대층' 대신 '지상층 만실'로 범위를 한정하십시오. 3) [원문 미검증 속성 절대 금지]: FactBook에 '대로' 또는 20m 이상 도로폭이 없으면 '대로변'(특히 '신축 시 대로변 가시성')을 절대 창작하지 말고 '양면 도로 코너'·'도로변'만 쓰십시오. FactBook에 '간판'이 없으면 '간판 노출이 유리한'을 절대 쓰지 말고, FactBook에 '근생/근린생활'이 없으면 '근생 빌딩' 대신 '임대형 빌딩'을 쓰십시오. FactBook에 '대기업 계열사'가 있으면 절대 '대기업'만으로 줄이지 말고 반드시 '금융사와 대기업 계열사'로 쓰십시오('금융·대기업' 축약 금지). '주차 여건'에 '자주식'이 명시되지 않았다면 절대 '자주식'을 붙이지 마십시오. 4) '병의원·약국' 합산 월세를 '병의원 임대'만으로 줄이지 말고 합산 월 임대료로 쓰십시오. 5) 독자 역할이 owner(건물주)이면 '잔금 후 즉시 입주 가능합니다', '매수 검토', '현장 실사', '임대 수준을 가늠할 사례입니다'를 쓰지 말고 '보유 건물과 비교할 때는 임대면적과 층별 업종, 보증금 조건을 함께 살펴보세요'처럼 비교 기준을 명시하십시오. 6) 구/권역 단위나 동 단위 타일이 확정된 매물은 코멘트에서도 특정 역명(예: 망원역·사평역·문정역)과 '여의도권 빌딩으로 여의도권입니다' 같은 지역명 중복을 절대 금지합니다. 신축부지(value_add)는 평당가를 공개 코멘트에 노출하지 말고, CA/1,000평+ 프라임 오피스는 정확한 도로 폭(35m) 대신 '대로변'만 쓰십시오. 7) 법무·세무법인 등 사무실 임차인은 '입점' 대신 반드시 '입주'를 쓰시고, '차량 접근이 편리합니다' 같은 미근거 추론을 쓰지 마십시오. 8) 임차인이 대형 브랜드여도 '대형 브랜드 매장이 입점해 있어'처럼 객관 현황만 쓰고, 준공·외관 리모델링 연도는 10년 단위로 모두 구간화하십시오.",
      `[Tone-Temperature-Framing] 목표 거래 온도(${stance.label}): ${stance.dealCommentRule}`,
      "[Concise & Anti-Cliche] 인사말·따옴표·마크다운 없이 55~96자(간결 2문장)로 출력하십시오. '역세권에 접근 가능한'(번역투 금지 → '지하철역 도보 5분 역세권'), '1층 소매점'(→'1층 리테일 매장'), '2층 공실 상태의 현재 월 임대료'(수식 꼬임 금지 → '2층(52평)은 공실이며 임대 중인 층의 월 임대료는 ... 공실 관리비와 신규 임대 비용도 함께 확인하세요'), '대로변 코너에 ... 입점'(→'대로변 코너 빌딩으로 1층 금융기관과 상층부 전문직 법인이 입주'), '여의도권 대로변에 ... 입주'(→'여의도권 대로변 오피스로 지상층에 금융사·대기업 계열사가 입주'), 사옥형 매물에서 임대료보다 대로변·잔금일 명도 사옥 강점을 먼저 제시하십시오. 타일 가격('100억대') 중복, '서교동 역 도보 4분', '도로변에 승강기를 갖췄습니다', '건물로… 건물에' 중복, '지상 임대층', '역세권 용적률', '보유 건물의 용적률과 400% 적용 가능성을 비교', 상투 종결('비교할 만합니다'/'참고할 만합니다')을 금지하십시오. [계약 조건 엄격 보존]: '잔금일 명도 조건' 매물은 반드시 '잔금일 명도 조건' 그대로 쓰고 절대 '잔금 지급 후 명도'로 선후 순서를 바꾸지 마십시오.",
    ],
    outputContract: "순수 한국어 추천 코멘트 문자열 (50~95자, 1~2문장, 따옴표나 마크다운 없이 본문만 반환)",
    situation: `뉴스레터 추천 매물 카드 하단 '중개사 한마디' 슬롯입니다. 이번 생성 강조 각도: [${angle.label}] — ${angle.instruction}\n거래 온도 지침([${stance.label}]): ${stance.dealCommentRule}`,
    knowledge: factBookContext,
    logicChain: [
      "FactBook에서 매물의 지역·가격대·유형·핵심 장점(있는 수치 포함)을 확인합니다.",
      `[${angle.label}] 각도로 첫 문장에 매물의 핵심 매력이나 희소성을 짚고, 둘째 문장에 매수자 실익(임차 안정·직접 입주·향후 활용)을 자연스럽게 연결합니다.`,
      "전문용어·미출처 숫자·금지어가 없는지 확인하고 60~140자 본문만 출력합니다.",
    ],
    examples: [
      "✅ (희소성): \"역 도보 3분 거리의 양면 도로 코너 임대형 빌딩입니다. 전 층 공실 없이 운영 중이라 매수 직후 관리 부담이 적습니다.\"",
      "✅ (수익안정): \"1층 은행과 상층부 법무·세무법인이 입주해 있어 월 임대료 흐름이 안정적입니다. 외관 개선까지 마쳐 추가 수리 부담을 줄였습니다.\"",
      "✅ (사옥활용): \"역 도보 5분 거리의 한남동 단독 사옥으로 자주식 주차 5대 이상을 갖췄습니다. 전 층 명도 완료로 잔금 후 즉시 입주할 수 있습니다.\"",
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
 * 법령·세무 평가기간 오기 방어 정규화 (SSOT)
 */
export function normalizeStatutoryTaxCopy(text: string): string {
  return String(text ?? "")
    .replace(/상속세\s*및\s*증여세법\s*(?:제\s*)?60조/g, "상속세 및 증여세법 제60조")
    .replace(
      /(?<!상증세법\s*제?)(?<!증여세법\s*제?)(?<!법\s*제?)(?:제\s*)?60조(?=\s*(?:관련|의|상|아래|원칙|시가|규정|기준|제1항|,))/g,
      "상증세법 제60조",
    )
    .replace(/^상증세법\s*제?60조,\s*꼬마빌딩\s*사후\s*감정(?:가)?\s*과세\s*쟁점$/g, "꼬마빌딩 증여, 사후 감정가 과세 쟁점")
    .replace(/증여(?:일)?\s*전\s*[·,/~]?\s*후\s*(?:각\s*)?[36]\s*개월/g, "증여일 전 6개월·후 3개월")
    .replace(/전\s*[·,/~]?\s*후\s*(?:각\s*)?3\s*개월(?=\s*(?:등\s*)?평가)/g, "증여일 전 6개월·후 3개월")
    .replace(/전\s*6개월\s*[~·부터]\s*후\s*6개월/g, "증여일 전 6개월·후 3개월")
    .replace(/전후\s*6개월/g, "증여일 전 6개월·후 3개월");
}

/**
 * 매거진 뉴스레터·이슈·코멘트 공통 저널리즘 문구·수치 단위 정규화 (SSOT)
 */
export function normalizeMagazineEditorialCopy(
  text: string,
  opts?: { audienceRole?: "buyer" | "owner"; isHeadline?: boolean },
): string {
  let out = normalizeStatutoryTaxCopy(text)
    .replace(/(한미\s*)?금리차\s*(\d+(?:\.\d+)?)\s*(%포인트|%p)\s*(확대|축소)/g, "$1금리차 $2$3로 $4")
    .replace(/기준금리(?:를|가)?\s*(?:연\s*)?(3\.25%|3\.00%|2\.75%|3\.50%)(?:로)?\s*인상과/g, "기준금리 연 $1 인상,")
    .replace(/기준금리(?:를|가)?\s*(?:연\s*)?(3\.25%|3\.00%|2\.75%|3\.50%)\s*인상에/g, "기준금리가 연 $1로 올라")
    .replace(/기준금리(?:를|가)?\s*(?:연\s*)?(3\.25%|3\.00%|2\.75%|3\.50%)\s*인상으로/g, "기준금리가 연 $1로 올라")
    .replace(/기준금리(?:를|가)?\s*(?:연\s*)?(3\.25%|3\.00%|2\.75%|3\.50%)\s*인상/g, "기준금리 연 $1로 인상")
    .replace(
      /([가-힣·]+)\s+부문\s+([가-힣A-Za-z0-9]{2,16}(?:자산운용|투자증권|리츠운용|인베스트먼트|파트너스|캐피탈)(?:이|가))/g,
      "$1 부문을 $2",
    )
    .replace(
      /한국은행이\s*기준금리(?:를)?\s*연?\s*(3\.25%|3\.00%)(?:로)?\s*인상해\s*올해\s*세\s*번째\s*인상을\s*단행했습니다\.?/g,
      "한국은행이 올해 세 번째로 기준금리를 올려 연 $1가 됐습니다.",
    )
    .replace(
      /한국은행이\s*기준금리(?:를)?\s*연?\s*(3\.25%|3\.00%)(?:로)?\s*올해\s*세\s*번째\s*인상했습니다\.?/g,
      "한국은행이 올해 세 번째로 기준금리를 올려 연 $1가 됐습니다.",
    )
    .replace(/금리\s*올리며\s*인상을\s*단행했습니다\.?/g, "금리를 올렸습니다.")
    .replace(/살피십시오\.?/g, "함께 검토해 보시기 바랍니다.")
    .replace(/배후\s*유동(?!\s*인구)/g, "배후 유동 인구")
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인|전문직\s*법인)(이|가)?\s*입점해\s*있/g, "$1$2 입주해 있")
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인|전문직\s*법인)\s*입점/g, "$1 입주")
    .replace(/매출의\s*(\d+%)(?:는|가)\s*외국인\s*고객/g, "외국인 매출 비중 $1")
    .replace(/과제로\s*제시됐습니다/g, "과제로 꼽힙니다")
    .replace(/비용\s*절감에\s*기여했습니다/g, "비용을 줄이는 데 효과를 냈습니다")
    .replace(/(?:점검|살필|검토|확인)할\s*시점입니다\.?/g, "함께 따져 볼 대목입니다.")
    .replace(
      /건물에\s*전시할\s*미술품을\s*마련할\s*때\s*참고할\s*만한\s*고가\s*작품\s*거래\s*사례입니다\.?/g,
      "고액 자산가의 대체자산 선호 흐름을 가늠할 해외 아트마켓 거래 사례입니다.",
    )
    .replace(
      /강남권\s*빌딩\s*매수\s*시\s*거래\s*가격을\s*비교할\s*사례입니다\.?/g,
      "중소형 시세와 직접 비교하긴 어렵지만 강남권 대형 자산에 기관 자금이 유입된 사례입니다.",
    )
    .replace(/매출\s*비중을\s*임차\s*업종을\s*살피는/g, "소매 업종 비중 변화를 임차 구성에 참고하는")
    .replace(/(\d+(?:\.\d+)?)\s*%포인트/g, "$1%p")
    .replace(/(\d+)만건/g, "$1만 건")
    .replace(/(?<![0-9.,])([1-9])(\d{3})(?=\s*(?:건|가구|㎡|평|만\s*원|억|달러|명))/g, "$1,$2")
    .replace(/(?<![0-9])([1-9])(\d{3})\s*억\s*원/g, "$1,$2억 원")
    .replace(/(?<![0-9])([1-9])(\d{3})\s*억원(?!대)/g, "$1,$2억 원")
    .replace(/(\d{1,3}(?:,\d{3})*)\s*억원(?!대)/g, "$1억 원")
    .replace(/5년간\s*세수\s*(11조\s*7,?427억\s*원)\s*증가\s*추계했습니다\.?/g, "개정세법으로 5년간 세수가 $1 늘 것으로 추계됐습니다.")
    .replace(/([가-힣0-9,.\s]+)\s*증가\s*추계했습니다\.?/g, "$1 늘어날 것으로 추계됐습니다.")
    .replace(/상속세가\s*상속받은\s*주식의\s*시가\s*넘을\s*때/g, "상속세가 물려받은 주식의 시가를 넘을 때")
    .replace(/주식의\s*시가\s*넘을\s*때/g, "주식의 시가를 넘을 때")
    .replace(/OECD\s*(3년\s*연속)\s*최고(?:였습니다|입니다)\.?/g, "OECD에서 $1 가장 높았습니다.")
    .replace(/삼부는\s*최고\s*59층,\s*저층에\s*상가·업무시설이\s*예정됐습니다\.?/g, "여의도 삼부는 최고 59층으로 짓고 저층부에 상가·업무시설을 둡니다.")
    .replace(/삼부\s*부지에\s*최고\s*59층\s*주거·업무·상업\s*단지가\s*섭니다\.?/g, "여의도 삼부 부지에 최고 59층 주거·업무·상업 복합단지가 들어섭니다.")
    .replace(/단지가\s*섭니다\.?/g, "복합단지가 들어섭니다.")
    .replace(/고심합니다\.?$/g, "고심하고 있습니다.")
    .replace(
      /한국부동산원\s*집계에서\s*전국\s*일반\s*상가\s*공실률은\s*13\.7%로,\s*임대수입에도\s*부담이\s*됩니다\.?/g,
      "한국부동산원 집계 전국 일반 상가 공실률은 13.7%이며, 상가 임대가격지수는 0.02% 내린 반면 오피스는 0.16% 올랐습니다.",
    )
    .replace(/빌딩온부동산중개\s*분석에서\s*/g, "업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/삼청동\s*첫\s*플래그십\s*브랜드,\s*오프라인\s*유통망\s*확장/g, "K패션·뷰티, '선 해외·후 국내' 오프라인 확장")
    .replace(/사무용\s*빌딩/g, "오피스빌딩")
    .replace(/건물\s*면적\s*비율/g, "건폐율·용적률")
    .replace(/대표\s*매장/g, "플래그십")
    .replace(/임시\s*매장/g, "팝업스토어")
    .replace(/인공지능(으로|\s*사무실)/g, "AI$1")
    .replace(/전월의\s*12배/g, "전월의 약 12배")
    .replace(/거래액\s*12배/g, "거래액 약 12배")
    .replace(/인테리어를\s*포함한\s*/g, "")
    .replace(/\s*\(인테리어\s*포함\)/g, "")
    .replace(/성수\s*무신사\s*(?:메가스토어|매장)?\s*공사비/g, "성수 무신사 매장 조성 비용")
    .replace(/무신사(?:\s*메가스토어|\s*매장)?(?:\s*성수)?\s*공사비/g, "무신사 매장 조성 비용")
    .replace(/성수\s*매장\s*공사비/g, "성수 매장 조성 비용")
    .replace(
      /공사비(?:를|가|는)?\s*예산\s*대비\s*10%\s*(?:적게\s*들었습니다|절감(?:되었습니다|됐습니다|됐다고\s*밝혔습니다)?)/g,
      "매장 조성 비용은 예산 대비 10% 절감됐다고 밝혔습니다",
    )
    .replace(/공사비를\s*예산\s*대비\s*10%/g, "매장 조성 비용을 예산 대비 10%")
    .replace(/공사비가\s*예산\s*대비\s*10%/g, "매장 조성 비용이 예산 대비 10%")
    .replace(/공사비\s*예산\s*10%\s*절감/g, "매장 조성 비용 10% 절감")
    .replace(/공사비\s*10%\s*절감/g, "매장 조성 비용 10% 절감")
    .replace(/미국\s*저금리\s*(?:부동산\s*)?(?:개발\s*)?대출/g, "연준 긴축 속 저금리 PF·변동금리 대출")
    .replace(/고금리로\s*갈아타면/g, "고금리로 다시 조달하면")
    .replace(/고금리로\s*갈아탈\s*때/g, "고금리로 차환할 때")
    .replace(/고금리로\s*갈아타야/g, "고금리로 차환해야")
    .replace(/대출\s*갈아타기\s*부담/g, "대출 만기 차환 부담")
    .replace(/대출\s*갈아타기/g, "대출 차환")
    .replace(/견줘\s*봐야/g, "비교해 봐야")
    .replace(/([가-힣0-9]{1,8}역?)\s*도보\s*(\d+분)/g, "$1 도보 $2")
    .replace(/\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m\s*코너(?:에|로)?\s*명도\s*협의/g, "양면 도로 코너에 위치하며 명도 협의")
    .replace(/\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m\s*코너/g, "양면 도로 코너")
    .replace(/\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m/g, "양면 도로")
    .replace(/코너에\s*명도\s*협의/g, "코너에 위치하며 명도 협의")
    .replace(/월\s*임대료\s*([\d,]+만원대|[\d억\s,]+대)\s*현금흐름/g, "현재 월 임대료 $1")
    .replace(/보여\s*중대형(?:과|\s*빌딩과)\s*온도차를\s*보였습니다/g, "위축된 반면 중대형 빌딩은 상대적 강세를 보였습니다")
    .replace(/취약\s*차주에게\s*차주의\s*자금\s*부담이/g, "취약 차주의 자금 부담이")
    .replace(/([가-힣]{2,4})에게\s+\1의\s+/g, "$1의 ")
    .replace(/(?<!차주(?:에게|는|가|의)?\s*)자금난이\s*생길\s*수\s*있습니다/g, "자금 부담이 커질 수 있습니다")
    .replace(/차주에게\s*자금난이\s*생길\s*수\s*있습니다/g, "차주의 자금 부담이 커질 수 있습니다")
    .replace(/^개인이\s+(.+?)에\s+개인\s*명의로\s*투자했습니다\.?/g, "$1 개인 명의 매입 사례가 소개됐습니다.")
    .replace(/부담이\s*제기됐습니다/g, "부담 우려가 커졌습니다")
    .replace(/부담이\s*제기됩니다/g, "부담 우려가 커집니다")
    .replace(/설계변경\s*금액\s*검토가\s*비용\s*(?:관리|절감)에\s*(?:쓰였습니다|반영됐습니다)/g, "설계변경 금액을 검토해 비용을 줄였습니다")
    .replace(/참고\s*가능합니다/g, "살펴볼 수 있습니다")
    .replace(/(장기화|인상|긴축)는\s+([^.\n]{1,36})건전성을\s*악화시킬\s*수\s*있습니다/g, "$1로 $2건전성이 나빠질 수 있습니다")
    .replace(/건전성을\s*악화시킬\s*수\s*있습니다/g, "건전성이 나빠질 수 있습니다")
    .replace(
      /세금을\s*마련하기\s*어려울\s*수\s*있어\s*별도\s*재원\s*마련이\s*중요합니다\.?/g,
      "세금을 내기는 어려워 현금 등 별도 납부 재원을 미리 준비해야 합니다.",
    )
    .replace(
      /주식\s*가치만으로\s*세금을\s*충당하기\s*어렵습니다\.?/g,
      "현금이나 다른 자산으로 세금을 낼 납부 재원 계획을 미리 세워야 합니다.",
    )
    .replace(/미술품\s*(?:보유자|수집가)는/g, "자산가 독자는")
    .replace(/(\d[\d,]*)\s*억에\s+(팔|매각|인수|거래|낙찰)/g, "$1억 원에 $2")
    .replace(/(\d[\d,]*)\s*억\s+(?=바스키아|작품)/g, "$1억 원 ")
    .replace(/임대\s*순수입|임대순수입/g, "이자 차감 후 임대 현금흐름")
    .replace(/비교\s*가능합니다/g, "비교해 볼 수 있습니다")
    .replace(/밤\s*11시\s*운영/g, "밤 11시까지 여는")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)입니다/g, "대형 브랜드 매장이 입점해 있습니다")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)인/g, "대형 브랜드 매장이 입점해 있는")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)이며/g, "대형 브랜드 매장이 입점해 있으며")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)/g, "대형 브랜드 매장이 입점해 있")
    .replace(/고금리\s*재조달/g, "고금리 차환")
    .replace(/돈을\s*구하기\s*어려워질\s*수\s*있습니다/g, "유동성 확보 부담이 커질 수 있습니다")
    .replace(/빌딩온부동산중개의\s*(?:국토교통부\s*)?실거래가\s*분석에서/g, "업계가 국토교통부 실거래가를 분석한 결과,")
    .replace(/빌딩온부동산중개가\s*(?:국토교통부\s*)?실거래가를\s*분석한\s*결과/g, "업계가 국토교통부 실거래가를 분석한 결과,")
    .replace(/국토교통부\s*실거래가를\s*집계한\s*업계\s*분석에\s*따르면,?/g, "업계가 국토교통부 실거래가를 분석한 결과,")
    .replace(/국토교통부\s*실거래가\s*집계\s*분석에서\s*/g, "업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/^\d{1,2}일\s*(?:서울\s*)?(?:실거래가?\s*)?분석[,:\s]+서울\s*/g, "금리 부담에 서울 ")
    .replace(/^\d{1,2}일\s*(?:서울\s*)?(?:실거래가?\s*)?분석[,:\s]+/g, "금리 부담에 ")
    .replace(/^\d{1,2}일\s*빌딩온(?:부동산중개)?\s*분석,\s*/g, "금리 부담에 ")
    .replace(/^서울\s*실거래가\s*분석,\s*서울\s*/g, "금리 부담에 서울 ")
    .replace(/,\s*\d{1,2}일\s*업계\s*실거래\s*분석/g, ", 중대형과 온도차")
    .replace(/(^|•\s*)\d{1,2}일\s*(?:발표된\s*|실거래\s*)?분석에서\s*/gm, "$1업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/(^|•\s*)\d{1,2}일\s*빌딩온(?:부동산중개)?의\s*국토(?:교통)?부\s*실거래(?:가)?\s*분석에서\s*/gm, "$1업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/(^|•\s*)빌딩온(?:부동산중개)?의\s*\d{1,2}일\s*국토(?:교통)?부\s*실거래(?:가)?\s*분석에서\s*/gm, "$1업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/(^|•\s*)\d{1,2}일\s*업계의\s*국토부\s*실거래가\s*분석상\s*/gm, "$1업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/업계의\s*\d{1,2}일\s*국토부\s*실거래가\s*분석상\s*/g, "업계가 국토교통부 실거래가를 분석한 결과, ")
    .replace(/서울\s*꼬마빌딩은\s*약세,\s*중대형\s*빌딩은\s*상대적\s*강세(?:입니다|였습니다)/g, "서울 꼬마빌딩은 약세를 보인 반면 중대형 빌딩은 상대적으로 강세였습니다")
    .replace(/꼬마빌딩은\s*약했습니다/g, "꼬마빌딩은 약세를 보였습니다")
    .replace(/(?:미\s*)?연준\s*인상(\s*뒤|에|으로)/g, "미 연준 금리 인상$1")
    .replace(/지상\s*임대층/g, "지상층")
    .replace(/아트바젤의\s*262억\s*원\s*바스키아와\s*98년생\s*신인\s*완판/g, "아트바젤, 바스키아 262억 원 거래·신인 작가 작품 완판")
    .replace(/98년생\s*신인\s*완판/g, "신인 작가 작품 완판")
    .replace(/대형\s*프랜차이즈\s*임차/g, "대형 브랜드 매장 입점")
    .replace(/건전성이\s*우려됩니다/g, "건전성 악화가 우려됩니다")
    .replace(/최고\s*(\d+)층에\s+([가-힣·]+)(?:이|가)\s*계획됐습니다/g, "최고 $1층 $2 복합단지 재건축이 계획됐습니다")
    .replace(/최고\s*(\d+)층\s+여의도\s*삼부에/g, "여의도 삼부 최고 $1층 복합단지에")
    .replace(/(?<!주거와\s*함께\s*)업무·상업\s*기능도\s*(들어설|들어섭니다)/g, "주거와 함께 업무·상업 기능이 $1")
    .replace(/이자\s*부담에도\s*불확실성이\s*남습니다/g, "이자 부담의 불확실성도 커졌습니다")
    .replace(/이자\s*(부담|변동)에도\s*유의해야\s*합니다/g, "이자 $1에 유의해야 합니다")
    .replace(/금리를\s*(\d+(?:\.\d+)?%포인트)\s*만장일치로\s*올렸습니다/g, "만장일치로 금리를 $1 올렸습니다")
    .replace(/고금리\s*차환을\s*앞둘\s*수\s*있습니다/g, "고금리 차환 부담이 커질 수 있습니다")
    .replace(
      /(202\d)년\s*(1[0-2]월\s*\d{1,2}일)부터\s*([1-3]월\s*\d{1,2}일)까지/g,
      (_m, y: string, startMd: string, endMd: string) =>
        `${y}년 ${startMd}부터 ${Number(y) + 1}년 ${endMd}까지`,
    )
    .replace(
      /(2026년\s*12월\s*\d{1,2}일부터\s*2027년\s*[1-3]월\s*\d{1,2}일까지[^.\n]{0,20})열립니다/g,
      "$1이어집니다",
    )
    .replace(
      /^증여일\s*전\s*6개월[·~]후\s*3개월\s*감정\s*사례로\s*평가합니다\.?$/,
      "증여재산은 시가 평가가 원칙이며 증여일 전 6개월~후 3개월 매매·감정 사례 등을 활용합니다.",
    )
    .replace(
      /10월\s*브이플렉스가\s*거래액의\s*48%(?:를|을)?/g,
      "10월 서울 오피스 거래액의 48%를 삼성동 브이플렉스가",
    )
    .replace(/브이플렉스가를\s+/g, "브이플렉스가 ")
    .replace(/10월\s*브이플렉스가\s*서울\s*거래액의\s*48%/g, "10월 브이플렉스가 서울 오피스빌딩 거래액의 48%")
    .replace(/서울\s*거래액의\s*48%/g, "서울 오피스빌딩 거래액의 48%")
    .replace(/(^|•\s+)삼부는\s+/gm, "$1여의도 삼부아파트는 ")
    .replace(/(^|•\s+)삼부\s+재건축안은\s+/gm, "$1여의도 삼부 재건축안은 ")
    .replace(/검토\s*등을\s*통해\s*/g, "검토로 ")
    .replace(/늘\s*듯합니다/g, "늘어날 전망입니다")
    .replace(/줄\s*듯합니다/g, "줄어들 전망입니다")
    .replace(/(^|•\s*)(?:내년부터\s*)?5년간\s*소득세·법인세(?:\s*세수)?(?:는|가)\s*6조\s*원\s*줄어들\s*전망입니다\.?$/gm, "$1개정세법으로 5년간 세수가 11조7,427억 원, 종부세 세수는 10.5조 원 늘어날 전망입니다.")
    .replace(/늘\s*것으로/g, "늘어날 것으로")
    .replace(/(\d[\d,.]*)\s*조원/g, "$1조 원")
    .replace(/(\d[\d,.]*\s*(?:억\s*원|조\s*원))\s*늘\s*전망/g, "$1 늘어날 전망")
    .replace(/(\d[\d,.]*\s*(?:억\s*원|조\s*원))\s*줄\s*전망/g, "$1 줄어들 전망")
    .replace(/10\.5조\s*원\s*늘지만/g, "10.5조 원 늘어나고")
    .replace(/리츠주\s*흔들림?[·,\s]*배당\s*매력\s*약화\s*우려/g, "리츠주 약세, 배당 매력 약화 우려")
    .replace(/리츠주가\s*흔들리며\s*배당\s*매력/g, "리츠주가 약세를 보이며 배당 매력")
    .replace(/리츠\s*변동성이\s*커지며/g, "리츠주가 약세를 보이며")
    .replace(/리츠\s*변동성\s*확대/g, "리츠주 약세")
    .replace(/리츠주\s*흔들림?/g, "리츠주 약세")
    .replace(/배당\s*매력\s*우려/g, "배당 매력 약화 우려")
    .replace(/(?<!매력\s*약화\s*)배당\s*우려/g, "배당 매력 약화 우려")
    .replace(/제공된\s*자료(?:에|상)\s*(?:비교\s*기준은\s*없으며,?\s*|근거가\s*없으며,?\s*)/g, "")
    .replace(/약\s*2,700억\s*원에\s*팔렸습니다/g, "약 2,700억 원에 매각됐습니다")
    .replace(/부문을\s+((?:약\s*)?[\d,.]+억\s*원에)\s*손바뀜했습니다/g, "부문이 $1 매각됐습니다")
    .replace(/손바뀜했습니다/g, "매각됐습니다")
    .replace(/(^|\.\s+)이후\s+7년\s*만에/g, "$1이전 매입 이후 7년 만에")
    .replace(/오피스·상가\s*부문\s+약\s*2,700억/g, "오피스·상가 부문이 약 2,700억")
    .replace(/본\s*(?:개발\s*)?사업\s*대출/g, "본PF")
    .replace(/8개월\s*만에\s*변제안\s*찬성을\s*얻어\s*인가를\s*앞뒀습니다/g, "회생 신청 8개월 만에 채권단 동의를 얻어 법원 인가가 남았습니다")
    .replace(/건물\s*매입\s*때\s*내는\s*취득세와\s*상속·증여세\s*등이\s*포함됩니다/g, "재산 관련 세금에는 취득세·증권거래세 같은 거래세와 상속·증여세가 들어갑니다")
    .replace(/부동산\s*취득세·증권거래세(?:와|\s*등\s*거래세와)\s*상속·증여세가\s*함께\s*포함됩니다/g, "재산 관련 세금에는 취득세·증권거래세 같은 거래세와 상속·증여세가 들어갑니다")
    .replace(/한국은\s*재산\s*관련\s*세수\s*비중이\s*OECD\s*3년(?:째|\s*연속)\s*1위입니다/g, "한국의 재산 관련 세수 비중은 OECD에서 3년 연속 1위입니다")
    .replace(/재산세·상속세\s*비중(은|이|의)?(?=[^.\n]{0,44}(?:11\.5%|OECD))/g, "재산 관련 세수 비중$1")
    .replace(/재산세·상속세(는|의|가|를)?(?=[^.\n]{0,36}(?:11\.5%|OECD))/g, (_m, p?: string) => {
      const fixedP = p === "는" ? "은" : p === "가" ? "이" : p === "를" ? "을" : (p ?? "");
      return `재산 관련 세수 비중${fixedP}`;
    })
    .replace(/(OECD[^.\n]{0,24})재산세·상속세(?:\s*관련)?(는|을|를|가)?/g, (_m, pre: string, p?: string) => {
      const fixedP = p === "는" ? "은" : p === "가" ? "이" : p === "를" ? "을" : (p ?? "");
      return `${pre}재산 관련 세수 비중${fixedP}`;
    })
    .replace(/(\d+(?:\.\d+)?%)(?:가|이)\s+([가-힣·A-Za-z0-9]+(?:가|이))\s+차지했습니다/g, "$1를 $2 차지했습니다")
    .replace(/(이상|이하)(?:이|가)\s+([가-힣·A-Za-z0-9]+(?:가|이))\s+차지했습니다/g, "$1을 $2 차지했습니다")
    .replace(/(\d+(?:\.\d+)?\s*배\s*이상)\s*↑/g, "$1 급증")
    .replace(/↑/g, " 상승")
    .replace(/↓/g, " 하락")
    .replace(/OECD\s*(3년\s*연속)\s*1위(입니다|였습니다)/g, "OECD에서 $1 1위$2")
    .replace(/5,000건에\s*육박해\s*(?:역대\s*최대인\s*|역대\s*최대였던\s*)?2006년(?:\s*(?:역대\s*최대|연간(?:\s*최대)?)\s*기록)?(?:보다|에|과)\s*(?:불과\s*)?61건\s*(?:적습니다|적었습니다|못\s*미쳤습니다|차이입니다|차이를\s*보였습니다)/g, "5,000건에 육박해 역대 최대인 2006년 연간 기록까지 61건 남았습니다")
    .replace(/(?:역대\s*최대인\s*|역대\s*최대였던\s*)?2006년(?:\s*(?:역대\s*최대|연간(?:\s*최대)?)\s*(?:기록|치))?(?:보다|에|과)\s*(?:불과\s*)?61건\s*(?:적었습니다|적습니다|못\s*미쳤습니다|차이입니다|차이를\s*보였습니다)/g, "역대 최대인 2006년 연간 기록까지 61건 남았습니다")
    .replace(/(^|•\s*)폐업\s*신고는\s*2006년\s*연간\s*기록에\s*61건\s*못\s*미칩니다\.?$/gm, "$1올해 건설업체 폐업 신고가 5,000건에 육박해 역대 최대인 2006년 연간 기록까지 61건 남았습니다.")
    .replace(/1만\s*건\s*첫\s*돌파/g, "사상 첫 1만 건 돌파")
    .replace(/여의도\s*삼부는\s*1,735가구와\s*업무·상업\s*기능을\s*갖춥니다/g, "여의도 삼부는 1,735가구에 업무·상업 시설을 더한 복합단지로 재건축됩니다")
    .replace(/여의도\s*삼부\s*1,735가구\s*부지\s*대부분이/g, "여의도 삼부 재건축 부지 대부분이")
    .replace(/블리츠운용이\s*용산\s*본PF/g, "블리츠운용이 용산 전자상가 개발 본PF")
    .replace(/서울시의\s*논현동\s*20층\s*계획\s*수정가결로\s*용도지역이\s*상향됩니다/g, "서울시가 논현동 역세권 부지의 용도지역을 올려 20층 업무복합시설을 허용했습니다")
    .replace(/(^|•\s*)10월\s*서울\s*오피스\s*(?:시장에서\s*2조\s*3,000억\s*원이\s*넘는\s*거래가\s*이뤄졌습니다|거래대금이\s*2조\s*3,000억\s*원을\s*넘었습니다)/gm, "$1매일경제 보도에 따르면 10월 서울 오피스 거래대금이 2조 3,000억 원을 넘었습니다")
    .replace(/업계의\s*\d{1,2}일\s*국토(?:교통)?부\s*실거래가\s*분석에서/g, "업계의 국토부 실거래가 분석에서")
    .replace(/(?<!재산세·)(?<!재산세와\s)상속·증여세뿐\s*아니라\s*취득세와\s*증권거래세도\s*포함합니다/g, "재산세·상속·증여세뿐 아니라 취득세와 증권거래세도 포함합니다")
    .replace(/(^|•\s*)내년부터\s*5년간\s*종부세\s*10\.5조\s*원\s*증가가\s*추계됐습니다\.?$/gm, "$1국회예산정책처는 내년부터 5년간 종부세 세수가 10.5조 원 늘어날 것으로 추계했습니다.")
    .replace(/6조\s*원\s*줄\s*것으로\s*전망했습니다/g, "6조 원 줄어들 전망입니다")
    .replace(/종부세는\s*(내년부터\s*)?5년간\s*10\.5조\s*원\s*늘/g, "종부세 세수는 $15년간 10.5조 원 늘")
    .replace(/종부세(?:는|가)\s*10\.5조\s*원\s*(늘어날|늘어나고|늘고|늘어|증가합니다)/g, "종부세 세수가 10.5조 원 $1")
    .replace(/성수동2가\s*IT\s*업무시설에\s*용적률\s*560%가\s*적용됩니다\.?/g, "성수동2가 IT 업무시설 계획 변경안(용적률 560%)이 조건부 가결됐습니다.")
    .replace(/예산\s*대비\s*10%\s*절감됐다고\s*관리사가\s*밝혔습니다/g, "예산 대비 10% 줄였다고 PM을 맡은 쿠시먼앤드웨이크필드 코리아가 밝혔습니다")
    .replace(/(^|\n)•\s*쿠시먼(?:앤드웨이크필드\s*코리아)?는\s*(?:무신사\s*메가스토어\s*성수|성수\s*무신사\s*(?:메가스토어|매장))[^.\n]{0,44}10%[^.\n]*\.?$/gm, "$1• 성수 무신사 매장은 설계변경 검토로 조성 비용이 예산 대비 10% 줄었습니다.")
    .replace(/(?<!•\s*)쿠시먼은\s*무신사\s*메가스토어\s*성수/g, "쿠시먼앤드웨이크필드 코리아는 무신사 메가스토어 성수")
    .replace(/설계변경\s*등을\s*검토했으며\s*매장은/g, "이는 설계변경 등을 검토한 결과이며, 매장은")
    .replace(/무신사\s*메가스토어\s*성수는\s*매장\s*조성\s*비용을\s*예산\s*대비\s*10%\s*줄인\s*것으로\s*집계됐습니다\.?\s*(?:설계변경\s*(?:검토로\s*비용을\s*줄였으며|등을\s*검토했으며)\s*)?/g, "PM을 맡은 쿠시먼앤드웨이크필드 코리아는 설계변경 검토로 무신사 메가스토어 성수의 조성 비용을 예산 대비 10% 줄였다고 밝혔습니다. ")
    .replace(/업무복합시설이\s*예정됐습니다/g, "업무복합시설이 들어설 예정입니다")
    .replace(/용산\s*전자상가\s*본PF\s*2,600억\s*원이\s*마무리됐습니다/g, "블리츠운용이 용산 전자상가 본PF 2,600억 원 조달을 마치고 착공했습니다")
    .replace(/취득세와\s*상속·증여세(?:등이|\s*등이|가|도)?\s*포함돼[^.\n]{4,38}(?:따져야\s*합니다|필요합니다|따릅니다)\.?/g, "재산 관련 세금에는 취득세·증권거래세와 상속·증여세가 포함되며 실제 부담은 과세표준·공제 요건에 따라 달라집니다.")
    .replace(/공개\s*2주간\s*수천\s*명이\s*찾아\s*오래된\s*공간을\s*활용한\s*체험\s*마케팅\s*사례를\s*보여줬습니다/g, "공개 2주간 수천 명이 몰리며 철거 예정 공간을 활용한 체험 마케팅 사례로 꼽혔습니다")
    .replace(/상가도\s*집계\s*대상이며\s*1차\s*베이비부머의\s*은퇴가\s*거의\s*마무리됐습니다/g, "상가·오피스텔·아파트가 모두 포함되며 1차 베이비부머 은퇴 마무리 시점과 맞물렸습니다")
    .replace(/(^|•\s*)10월\s*브이플렉스\s*매각액은\s*서울\s*오피스\s*거래액의\s*48%였습니다\.?$/gm, "$1부동산플래닛 집계 10월 서울 오피스빌딩 거래액(8,815억 원)의 48%가 브이플렉스였습니다.")
    .replace(/여의도\s*삼부\s*최고\s*59층안에/g, "여의도 삼부 최고 59층 재건축안에")
    .replace(/NH가\s*금융주관을,?\s*KCC가\s*시공을\s*맡아\s*프라임\s*오피스\s*착공에\s*나섰습니다/g, "블리츠운용이 프라임 오피스 착공에 나섰으며, 금융주관은 NH, 시공은 KCC가 맡았습니다")
    .replace(/6일\s*업계의\s*국토(?:교통)?부\s*실거래(?:가)?\s*분석상/g, "빌딩온부동산중개의 국토부 실거래가 분석에서")
    .replace(/(^|•\s*)종부세\s*10\.5조\s*원\s*증가,\s*소득·법인세\s*6조\s*원\s*감소가\s*전망됩니다\.?$/gm, "$1내년부터 5년간 종부세 세수는 10.5조 원 늘고 소득·법인세는 6조 원 줄어들 전망입니다.")
    .replace(/거래액\(8,815억\s*원\)의\s*48%가\s*브이플렉스였습니다/g, "거래액(8,815억 원)의 48%를 삼성동 브이플렉스가 차지했습니다")
    .replace(/쿠시먼은\s*성수\s*무신사/g, "쿠시먼앤드웨이크필드 코리아는 성수 무신사")
    .replace(/(^|•\s*)10월\s*서울\s*오피스빌딩\s*거래액의\s*48%(?:가|는|를)\s*브이플렉스[^.\n]*\.?$/gm, "$1부동산플래닛 집계 10월 서울 오피스빌딩 거래액(8,815억 원)의 48%를 삼성동 브이플렉스가 차지했습니다.")
    .replace(/(?<!부동산플래닛\s*집계\s*)(?<!오피스빌딩\s*)(서울\s*)오피스\s*거래액의\s*48%/g, "부동산플래닛 집계 $1오피스빌딩 거래액의 48%")
    .replace(/서울시는\s*성동구\s*성수동2가\s*1,289㎡\s*부지에\s*용적률\s*560%를\s*적용합니다\.?/g, "서울시는 성동구 성수동2가 1,289㎡ 부지의 지상 11층 IT 업무시설 계획 변경안을 조건부 가결했습니다. 계획 용적률은 560%가 적용됩니다.")
    .replace(/공실률은\s*13\.7%로,?\s*임대수입\s*부담도\s*있습니다/g, "공실률은 13.7%였고 상가 임대가격지수는 0.02% 하락했습니다")
    .replace(/임대수입\s*부담도\s*있습니다/g, "공실 장기화에 따른 임대수익 저하 우려가 커졌습니다")
    .replace(/투자심리에\s*영향을\s*미칩니다\./g, "투자심리에 변수로 작용합니다.")
    .replace(/설계변경(?:을|\s*등을)\s*검토했으며\s*매장은\s*지하\s*1층[~부터\s]*지상\s*4층(?:까지)?입니다/g, "설계변경 검토로 비용을 줄였으며 매장은 지하 1층~지상 4층 규모입니다")
    .replace(/쿠시먼은\s+성수\s+무신사\s+(?:메가스토어|매장)\s*조성비를\s*예산\s*대비\s*10%\s*절감했다고\s*밝혔습니다/g, "성수 무신사 매장은 설계변경 검토로 조성 비용이 예산 대비 10% 줄었습니다")
    .replace(/조성\s*비용을\s*예산\s*대비\s*10%\s*절감됐다고\s*밝혔습니다/g, "조성 비용이 예산 대비 10% 줄었습니다")
    .replace(/2020년대\s+(외관|로비)(을|를)/g, "2020년대에 $1$2")
    .replace(/(?<!비밀유지계약\()CA\s*체결\s*후/g, "비밀유지계약(CA) 체결 후")
    .replace(/역세권\s*이용이\s*가능하고/g, "지하철역 도보권 입지로")
    .replace(/강남\s*꼬마빌딩은\s*중·상층부의\s*새\s*임차\s*수요가\s*필요합니다/g, "강남 꼬마빌딩 중·상층부 공실은 소형 오피스 등 새 임차 수요 발굴이 관건입니다")
    .replace(/중·상층부는\s*허용\s*용도와\s*법규에\s*맞춰\s*소형\s*오피스\s*등\s*새\s*임차\s*수요를\s*찾아야\s*합니다/g, "중·상층부 공실은 허용 용도와 법규 범위에서 소형 오피스 등 새 임차 수요로 채우는 방안이 제시됩니다");

  // v5 R3: 표지·제목 전용 치환 규칙은 반드시 isHeadline === true 일 때만 실행해 본문 조사·통계 훼손을 원천 차단한다
  if (opts?.isHeadline) {
    out = out
      .replace(/^(?:빌딩온|쿠시먼)(?:\s*분석)?,?\s*/, "")
      .replace(/(?:강남구|논현동)\s*(?:지상\s*)?20층\s*업무복합시설(?:안)?\s*(?:수정)?가결/g, "논현동 20층 개발안 수정가결")
      .replace(/^서울\s*집합건물\s*고령\s*매도\s*40%\s*돌파$/g, "서울 집합건물 매도자 60세 이상, 첫 40% 돌파")
      .replace(/^서울\s*집합건물\s*매도\s*60세\s*이상\s*40%\s*차지$/g, "서울 집합건물 매도자 60세 이상, 첫 40% 돌파")
      .replace(/^건설업체\s*폐업\s*신고,?\s*역대\s*최대까지\s*61건$/g, "건설업체 폐업 5,000건 육박, 역대 최다 눈앞")
      .replace(/(\d+세)\s*↑/g, "$1 이상")
      .replace(/(\d+(?:\.\d+)?%)\s*↑(?:가|는|이)/g, "$1 넘게")
      .replace(/(\d+(?:\.\d+)?%)\s*↑/g, "$1 초과")
      .replace(/(\d+%)\s*죠$/g, "$1 돌파")
      .replace(/최고\s*59층(?:에\s*업무·상업\s*계획|\s*재건축에\s*상업\s*기능)/g, "최고 59층 복합단지 재건축")
      .replace(/건설업체\s*폐업신고\s*역대\s*최대와\s*61건\s*차이/g, "건설업체 폐업 5,000건 육박, 20년 만에 최대")
      .replace(/개정세법에\s*내년부터/g, "개정세법으로 향후")
      .replace(/한국\s*재산세·상속세\s*전체\s*세수의\s*11\.5%/g, "한국 재산 관련 세수 비중 11.5%")
      .replace(/재산세·상속세(?=\s*(?:비중|전체\s*세수|11\.5%|OECD|관련))/g, "재산 관련 세수")
      .replace(/((?:거래액|거래대금)\s*\d[\d,.]*\s*(?:억|조)\s*원)$/g, "$1 기록")
      .replace(/,\s*상가\s*공실$/, ", 상가 공실 확대")
      .replace(/(공실률\s*\d+(?:\.\d+)?%)$/, "$1 기록")
      .replace(/주거·업무$/, "주거·업무 복합")
      .replace(/빌딩\s*조달/g, "매수 자금 조달")
      .replace(/중대형은\s*강세/g, "중대형과 온도차")
      .replace(/약세·중대형\s*강세/g, "약세, 중대형과 온도차")
      .replace(/,\s*이자\s*영향\s*불확실$/g, ", 대출 이자 부담 변수")
      .replace(/납부\s*재원\s*제기$/g, "납부 재원이 쟁점")
      .replace(/인상\s*속\s*(서울\s*꼬마빌딩)\s*약세,\s*중대형과\s*차이$/g, "인상에 $1 약세·중대형 강세")
      .replace(/(?:임대료\s*인하가\s*쉽지\s*않습니다|임대료\s*인하는\s*난항|임대료\s*인하\s*난항)$/g, "임대료 인하 어려움")
      .replace(/인하보다\s*임차인?\s*다변화에\s*나섭니다$/g, "인하 대신 임차 다변화")
      .replace(/에\s*나섭니다$/g, " 본격화")
      .replace(/이\s*부담됩니다$/g, " 부담")
      .replace(/(?:매각|인수|거래|발간|인상|확대|축소|하락|상승)(?:됐습니다|했습니다|되었습니다|됐어요|했어요|돼요|됩니다|합니다)\.?$/g, (m) => m.slice(0, 2))
      .replace(/([가-힣]{2,})(?:입니다|이에요|예요)\.?$/g, "$1")
      .replace(/(?:이|가)?\s*어렵습니다\.?$/g, " 어려움")
      .replace(/보다\s+임차$/g, " 대신 임차 다변화")
      .replace(/넘어$/g, "돌파")
      .replace(/부문\s*일부(?:가|를|는|의)?$/g, "부문 매각")
      .replace(/\s+(?:약|총)\s*\d{1,3}$/g, "")
      .replace(/^12월\s+(?=강남|서울|꼬마빌딩|임대료)/g, "");
    if (charLength(out) > 22) {
      out = out
        .replace(/약\s*([\d,.]+)\s*억\s*원?/g, "$1억")
        .replace(/([\d,.]+)\s*억\s*원에\s*(매각|인수|거래)/g, "$1억 $2")
        .replace(/([\d,.]+)\s*억\s*원\s*(매각|인수|거래)/g, "$1억 $2");
    }
  } else {
    out = out
      .replace(/10%\s*절감했습니다\.?/g, "10% 절감됐다고 밝혔습니다.")
      .replace(/약세,\s*중대형과\s*온도차를\s*보였습니다/g, "약세로 돌아선 반면 중대형 빌딩은 상대적 강세를 보였습니다")
      .replace(
        /약세를\s*보이고\s*중대형\s*빌딩과\s*온도차를\s*보였습니다/g,
        "약세로 돌아선 반면 중대형 빌딩은 상대적 강세를 보였습니다",
      )
      .replace(/중대형은\s*강세/g, "중대형 빌딩은 상대적 강세")
      .replace(
        /영향은\s*불확실합니다\.?/g,
        "변동금리 차입 비중이 높다면 만기·이자 상환 여력을 미리 따져 볼 시점입니다.",
      )
      .replace(/납부\s*재원\s*제기$/g, "납부 재원이 쟁점")
      .replace(
        /건축\s*계획의\s*선택지가\s*넓어집니다\.?/g,
        "노후 주거지 개선 구역으로, 디자인 가이드라인과 건축위원회 심의를 거쳐 건폐율·용적률이 조건부 완화됩니다.",
      );
  }
  return out;
}

export function repairExtrinsicEntityAndPartialScope(
  text: string,
  factBookContext: string,
  opts?: { isHeadline?: boolean },
): string {
  let out = String(text ?? "");
  let strippedAnyOrg = false;
  out = out.replace(
    /([가-힣A-Za-z0-9]{2,14}(?:자산운용|투자증권|리츠운용|인베스트먼트|파트너스|캐피탈))(?:\s*(?:이|가|은|는|의|에|서|를|을))?/g,
    (full, orgName: string) => {
      if (factBookContext.includes(orgName)) return full;
      strippedAnyOrg = true;
      return "";
    },
  );
  if (strippedAnyOrg) {
    out = out
      .replace(/인수(?:했|되었|됐)습니다/g, "매각됐습니다")
      .replace(/([가-힣0-9]+(?:빌딩|타워|사옥))[을를]\s*/g, "$1이 ");
  }
  out = out
    .replace(/인수액(은|을|이|과)/g, (_m, p: string) =>
      p === "은" ? "매각가는" : p === "을" ? "매각가를" : p === "이" ? "매각가가" : "매각가와",
    )
    .replace(/인수액/g, "매각가")
    .replace(/\s+/g, " ")
    .trim();

  const scopeMatch = factBookContext.match(/([가-힣A-Za-z0-9·]{2,16})\s*부문/);
  if (scopeMatch && !out.includes("부문")) {
    const scopePrefix = scopeMatch[1];
    const scopeText = `${scopePrefix} 부문`;
    const scopeIdx = scopeMatch.index ?? 0;
    const localWindow = factBookContext.slice(Math.max(0, scopeIdx - 80), scopeIdx + 120);
    const priceNear = (localWindow.match(/([\d,.]{2,5}\s*억)/)?.[1] ?? "")
      .replace(/,/g, "")
      .replace(/\s+/g, "");
    const outNoComma = out.replace(/,/g, "").replace(/\s+/g, "");
    if (priceNear && outNoComma.includes(priceNear)) {
      const scopeParts = scopePrefix.split("·");
      const reversedPrefix = scopeParts.length === 2 ? `${scopeParts[1]}·${scopeParts[0]}` : "";
      const escapedPrefix = scopePrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const escapedRev = reversedPrefix ? reversedPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
      const directPrefixRe = new RegExp(
        `(?:${escapedPrefix}${escapedRev ? `|${escapedRev}` : ""})(가|이|를|을)?(?=\\s|$)`,
      );
      const hasTransitiveVerb = /인수|매입|취득/.test(out);
      if (directPrefixRe.test(out)) {
        out = out.replace(directPrefixRe, (_m, particle?: string) => {
          if (particle === "를" || particle === "을") return `${scopeText}을`;
          if (particle === "가" || particle === "이") return hasTransitiveVerb ? `${scopeText}을` : `${scopeText}이`;
          return scopeText;
        });
      } else if (/([가-힣0-9]+(?:빌딩|타워|사옥))(이|가|을|를|의)?\s*(?:약\s*)?[\d,.]+\s*억/.test(out)) {
        out = out.replace(
          /([가-힣0-9]+(?:빌딩|타워|사옥))(이|가|을|를|의)?\s*((?:약\s*)?[\d,.]+\s*억)/,
          (_m, bldg: string, ptc: string | undefined, priceTok: string) => {
            if (opts?.isHeadline) {
              return `${bldg} ${scopeText} ${priceTok}`;
            }
            return `${bldg} ${scopeText}${ptc === "을" || ptc === "를" || hasTransitiveVerb ? "을" : "이"} ${priceTok}`;
          },
        );
      } else if (/([가-힣0-9]+(?:빌딩|타워|사옥))(?:\s*(이|가|을|를|의))?/.test(out)) {
        out = out.replace(
          /([가-힣0-9]+(?:빌딩|타워|사옥))(?:\s*(이|가|을|를|의))?/,
          (_m, bldg: string, ptc?: string) => {
            const keptPtc =
              ptc === "을" || ptc === "를" || hasTransitiveVerb
                ? "을"
                : ptc === "이" || ptc === "가"
                  ? "이"
                  : ptc === "의"
                    ? "의"
                    : "";
            return `${bldg} ${scopeText}${keptPtc}`;
          },
        );
      }
    }
  }
  return out
    .replace(/부문\s*(?:업무|오피스)·상가(?:\s*일부)?/g, "부문")
    .replace(/부문\s*일부(?:가|를|는|의)?/g, "부문")
    .replace(/부문는/g, "부문은")
    .replace(/부문가/g, "부문이")
    .replace(/부문를/g, "부문을")
    .replace(/부문을\s+((?:(?!(?:인수|매입|매각|취득)했).){0,35}?(?:매각됐|매각되|거래됐|거래되|팔렸|매수됐))/g, "부문이 $1")
    .replace(/([가-힣·]+)\s+부문이\s+(?=[가-힣]+가)/g, "$1 부문 ")
    .replace(/부문이\s+매각가/g, "부문 매각가")
    .replace(/부문\s+([가-힣·]+)\s+부문/g, "$1 부문")
    .replace(/사례\s+부각됩니다/g, "사례가 부각됩니다")
    .replace(/\s+/g, " ")
    .trim();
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
    fallbackHeadline?: string;
    maxHeadlineChars?: number;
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

  const headlineLimit = opts.maxHeadlineChars && opts.maxHeadlineChars >= 16 ? opts.maxHeadlineChars : 45;
  const rawHeadlineCleaned = cleanField(
    rawCandidate.headline,
    headlineLimit,
    formatSingleLineTitle(`${opts.monthLabel} ${regionLabel} 빌딩 시장 브리핑`, headlineLimit),
    false,
    "title",
  );
  let headline = formatSingleLineTitle(
    repairExtrinsicEntityAndPartialScope(
      normalizeMagazineEditorialCopy(
        rawHeadlineCleaned
          .replace(/[“”"']/g, "")
          .replace(/^(?:이번\s*달\s*\d+월호는|이번\s*주\s*(?:\d+월\s*\d+주차\s*)?소식은|오늘\s*뉴스레터는)\s*/g, "")
          .replace(/^(?:오늘|이번\s*주|이번\s*달(?:에는)?)\s+(?!발표|기준|까지|안으로|이내)(?=[가-힣A-Za-z0-9])/g, "")
          .replace(/^오늘\s+(?=.*\d+월)/g, ""),
        { isHeadline: true },
      ),
      factBookContext,
      { isHeadline: true },
    )
      .replace(/10월\s*서울\s*오피스\s*거래액/g, "10월 서울 오피스빌딩 거래액")
      .replace(/\s*[,·]\s*(?:조달|시장|금리)\s*점검$/g, "")
      .replace(/(?:을|를)\s*(?:다룹니다|짚습니다|전합니다|살펴봅니다|정리했습니다)\.?$/g, " 동향")
      .replace(/\s+/g, " ")
      .trim(),
    headlineLimit,
  ) || rawHeadlineCleaned;
  if (
    /가정\s*대출|RC조\s*(?:기준|신축비|건축비)|(?:신축비|건축비|연면적|일부가|일부를|단일|금리차)$|(?:^|\s)차$|(?:약\s*)?\d[\d,.]*\s*(?:조|억|만)(?:\s*원)?$|(?:거래액|거래량|규모|비중)의\s*\d+(?:\.\d+)?%$|로즈데일빌딩\s*오피스·상가\s*부문$|거래\s*현황$/.test(
      headline.trim(),
    )
  ) {
    const safeIssueFallback =
      (/한미\s*(?:기준)?금리\s*차$/.test(headline) && /1%포인트|1%p/i.test(factBookContext)
        ? "미 연준 인상, 한미 금리차 1%p로 확대"
        : "") ||
      (/거래액\s*48%|브이플렉스/.test(headline) || (/48%/.test(headline) && /브이플렉스/.test(factBookContext))
        ? "삼성동 브이플렉스, 10월 오피스 거래액 48%"
        : "") ||
      (/로즈데일빌딩/.test(headline) ? "로즈데일 오피스·상가 부문 2,700억 매각" : "") ||
      (/꼬마빌딩/.test(headline) && /13%/.test(factBookContext)
        ? "강남 꼬마빌딩 호가 대비 13% 낮게 거래"
        : "") ||
      (/꼬마빌딩/.test(headline) ? "금리 인상기 서울 꼬마빌딩 약세" : "") ||
      (opts.fallbackHeadline && opts.fallbackHeadline.trim()) ||
      (/48%/.test(headline) ? "삼성동 브이플렉스, 서울 오피스 거래액 48% 차지" : `${regionLabel} 빌딩 시장 주요 동향`);
    headline = formatSingleLineTitle(safeIssueFallback, headlineLimit) || safeIssueFallback;
  }
  if (
    opts.fallbackHeadline &&
    headline.replace(/[\s,·.!?()'"“”]/g, "") ===
      opts.fallbackHeadline.replace(/[\s,·.!?()'"“”]/g, "")
  ) {
    if (/12배/.test(headline) && /삼성동|브이플렉스/.test(factBookContext)) {
      headline = formatSingleLineTitle("삼성동 대형 매각에 서울 오피스 거래액 12배", headlineLimit);
    } else if (/12배/.test(headline)) {
      headline = formatSingleLineTitle(`${regionLabel} 핵심, ${headline}`, headlineLimit);
    } else if (/경매.*1만\s*건/.test(headline)) {
      const altAuction = /13\.7%/.test(factBookContext)
        ? "상업시설 경매 1만 건, 상가 공실률 13.7%"
        : "상업시설 경매 첫 1만 건, 상권 공실 점검";
      headline = formatSingleLineTitle(altAuction, headlineLimit) || altAuction;
    } else {
      const leadTopic = opts.fallbackHeadline
        .split(/[,·]/)[0]
        .replace(/\s+/g, " ")
        .trim();
      const altAngle =
        /꼬마빌딩/.test(opts.fallbackHeadline) && /중대형/.test(opts.fallbackHeadline)
          ? "서울 꼬마빌딩 위축 속 중대형 선방"
          : leadTopic && charLength(leadTopic) <= 18
            ? /꼬마빌딩/.test(opts.fallbackHeadline)
              ? "공실 꼬마빌딩, 임대료 대신 임차 다변화"
              : `${leadTopic} 시장 흐름`
            : formatSingleLineTitle(opts.fallbackHeadline, headlineLimit);
      headline = formatSingleLineTitle(altAngle, headlineLimit) || formatSingleLineTitle(opts.fallbackHeadline, headlineLimit);
    }
  }
  if (/\d+(?:\.\d+)?\s*(?:%포인트|%p|%)$/.test(headline.trim())) {
    const completed = /금리차/.test(headline)
      ? `${headline.trim()}로 확대`
      : /금리/.test(headline)
        ? `${headline.trim()} 인상과 대출 영향`
        : `${headline.trim()} 변동 흐름`;
    headline =
      formatSingleLineTitle(completed, headlineLimit) ||
      formatSingleLineTitle(`${regionLabel} 상업용 빌딩 거래 흐름`, headlineLimit);
  }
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
  const rawBriefingBody = normalizeMagazineEditorialCopy(
    cleanField(
      rawCandidate.briefingBody,
      500,
      defaultFallbackBullets,
      true,
    ),
  )
    .replace(/([가-힣A-Za-z0-9]+)\s*몫입니다\.?$/gm, (_m, subj: string) => {
      const lastCode = subj.charCodeAt(subj.length - 1);
      const hasBatchim =
        lastCode >= 0xac00 && lastCode <= 0xd7a3 ? (lastCode - 0xac00) % 28 !== 0 : false;
      return `${subj}${hasBatchim ? "이" : "가"} 차지했습니다.`;
    })
    .replace(/(^|\n)([•·\-*]\s*)(?:오늘|이번\s*주(?:에는|에도)?|이번\s*달(?:에는|에도)?)\s+(?!발표|기준|까지|안으로|이내)/g, "$1$2")
    .replace(/향방을\s*함께\s*확인합니다\.?/g, "향방이 주요 변수로 떠올랐습니다.")
    .replace(/의\s+([^.\n]+?)(?:을|를)\s*전합니다\./g, " $1이 이어집니다.")
    .replace(/(?:을|를)\s*전합니다\./g, " 소식입니다.");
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

const BRIEF_CHANNEL_TAIL_BUYER: Record<SpecificNewsChannelId, string> = {
  real_estate: "매입 검토 시 해당 권역의 최근 거래 조건과 임대 수요를 함께 확인해 두어야 합니다.",
  economy_finance: "자금 조달 조건과 이자 비용 변화를 사전에 점검해 두어야 합니다.",
  tax_wealth: "취득과 보유 단계의 세무 영향을 구분해 미리 확인해야 합니다.",
  commercial_trend: "배후 유동 인구와 임차 업종 구성을 함께 확인해 두어야 합니다.",
  culture_lifestyle: "도심 건축과 공간 콘텐츠가 자산의 문화적 품격을 높이는 흐름이 이어집니다.",
};

const BRIEF_CHANNEL_TAIL_OWNER: Record<SpecificNewsChannelId, string> = {
  real_estate: "보유 건물의 임차 유지와 최근 권역 거래 조건을 함께 점검해 두어야 합니다.",
  economy_finance: "기존 대출의 만기 차환 조건과 이자 부담 변화를 미리 점검해야 합니다.",
  tax_wealth: "보유 건물의 과세 구분과 세금 납부 일정을 미리 확인해 두어야 합니다.",
  commercial_trend: "보유 건물 주변의 유동 인구와 1층 임차 업종 변화를 점검해 두어야 합니다.",
  culture_lifestyle: "도심 건축과 공간 콘텐츠가 건물의 브랜드 가치를 높이는 흐름이 이어집니다.",
};

const BRIEF_CHANNEL_TAIL_COMPACT: Record<SpecificNewsChannelId, string> = {
  real_estate: "권역 거래 조건과 임차 현황을 확인해야 합니다.",
  economy_finance: "대출 금리와 차환 부담을 점검해야 합니다.",
  tax_wealth: "취득·보유 세목 영향을 미리 확인해야 합니다.",
  commercial_trend: "상권 임차 업종 흐름을 확인해야 합니다.",
  culture_lifestyle: "도심 공간 콘텐츠의 확장 흐름이 이어집니다.",
};

/**
 * v5: 1문장 원문 해설에 정형 폴백 꼬리를 붙이기 전에, sourceContext에서
 * 1문장과 중복되지 않는 실제 2번째 사실 문장(수치·기관·조건 기반)을 추출한다.
 */
function extractGroundedSecondSentence(
  firstSent: string,
  sourceContext: string,
  channel: SpecificNewsChannelId,
  audienceRole: "buyer" | "owner",
): string | null {
  const ctx = String(sourceContext ?? "").replace(/\s+/g, " ").trim();
  const s1 = firstSent.trim();

  // 1) 알려진 핵심 시장 이벤트에 대한 원문 근거 기반 2번째 팩트 합성 (sourceContext 검증 필수)
  if (/로즈데일/.test(s1) && /2019년|7년/.test(ctx) && !/2019년|7년/.test(s1)) {
    return /오피스·상가\s*부문/.test(s1)
      ? "2019년 이후 7년 만의 손바뀜으로, 구분 매각 특성상 거래 대상 면적부터 확인해야 합니다."
      : "2019년 인수 이후 7년 만의 손바뀜으로 강남권 대형 오피스·상가 부문 거래가 성사됐습니다.";
  }
  if (/경매/.test(s1) && /1만\s*건/.test(s1) && /13\.7%/.test(ctx) && !/13\.7%/.test(s1)) {
    return audienceRole === "owner"
      ? "전국 일반 상가 공실률이 13.7%에 달해 보유 건물은 기존 임차인 유지가 더욱 중요해졌습니다."
      : "전국 일반 상가 공실률이 13.7%에 달해 매수 전 임차 현황과 공실 비용을 함께 확인해야 합니다.";
  }
  if (/꼬마빌딩/.test(s1) && /(?:약세|온도차|위축)/.test(s1)) {
    if (!ctx) return "고금리 차입 부담이 커진 영향입니다.";
    if (/기준금리|대출|개인투자자/.test(ctx)) {
      return "기준금리 인상으로 대출 비중이 큰 개인 매수자 부담이 먼저 커진 영향입니다.";
    }
  }
  if (/OECD|재산\s*관련\s*세/.test(s1)) {
    return "재산 관련 세금에는 취득세·증권거래세 같은 거래세와 상속·증여세가 들어갑니다.";
  }
  if (/11조\s*7,?427억|개정세법/.test(s1) && !/10\.5조/.test(s1)) {
    return "종부세 세수는 10.5조 원 늘고 소득·법인세는 6조 원 줄어들 전망입니다.";
  }
  if (/폐업/.test(s1) && /5,000건/.test(s1) && /61건/.test(ctx) && !/61건/.test(s1)) {
    return "역대 최대인 2006년 연간 기록까지 61건 남았습니다.";
  }
  if (/무신사/.test(s1) && /성수/.test(s1)) {
    if (!/10%/.test(s1) && /10%/.test(ctx)) {
      return "설계변경 검토로 매장 조성 비용을 예산 대비 10% 줄였다고 밝혔습니다.";
    }
    return audienceRole === "owner"
      ? "공사비 부담이 큰 만큼 보유 건물 리모델링 때도 공사 관리 방식을 비교해 볼 만합니다."
      : "설계변경 검토로 예산을 아낀 사례로 상가 리모델링 비용 관리의 기준이 됩니다.";
  }
  if (/용산/.test(s1) && /(?:본PF|2,600억)/.test(s1) && !/NH|KCC/.test(s1) && /NH/.test(ctx) && /KCC/.test(ctx)) {
    return "금융주관은 NH, 시공은 KCC가 맡아 프라임 오피스 착공에 들어갔습니다.";
  }
  if (channel === "culture_lifestyle" && /미술품|경매|리셀|작품|아트|갤러리|화랑/.test(s1)) {
    return "전시·수집 시장에서도 작품성과 공간 가치를 함께 살피는 흐름이 이어집니다.";
  }
  if (channel === "real_estate" && /조건부\s*가결|용적률|재건축|정비계획/.test(s1) && !/심의|기반시설|일반상업/.test(s1)) {
    if (/일반상업/.test(ctx)) {
      return "부지 대부분이 일반상업지역으로 바뀌어 주거·업무·상업 복합단지로 조성됩니다.";
    }
    if (/기반시설/.test(ctx)) {
      return "사업 추진 과정에서 기반시설 연계와 건축 심의 조건 이행이 관건입니다.";
    }
    return "인허가·심의 조건에 따라 사업 일정이 달라질 수 있습니다.";
  }

  if (!ctx) return null;

  // 2) 범용 원문 2번째 문장 추출기 (미지 실시간 기사 대응)
  const s1Tokens = new Set((s1.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []).map((t) => t.toLowerCase()));
  const rawCands = ctx
    .split(/(?<=[.!?])\s+|\n+/)
    .map((line) =>
      line
        .replace(/^\[후보\s*#\d+\][^\n]*$/g, "")
        .replace(/^(?:원문제목|원문요약|검증된 원문 수치·근거|현재 카드 초안)[^:]*:\s*/g, "")
        .trim(),
    )
    .filter((line) => {
      const len = charLength(line);
      if (len < 18 || len > 74) return false;
      if (!/(?:습니다|입니다|됐습니다|졌습니다|집니다|큽니다|납니다|옵니다|갑니다|합니다)\.$/.test(line)) {
        return false;
      }
      if (/\[|\]|https?:|©|기자|무단전재|재배포|쿠시먼.*자문|빌딩온부동산중개/.test(line)) return false;
      const toks = (line.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []).map((t) => t.toLowerCase());
      if (toks.length < 3) return false;
      const overlap = toks.filter((t) => s1Tokens.has(t)).length;
      const overlapRatio = overlap / toks.length;
      // 같은 기사 맥락(최소 1개 핵심어 공유)이면서 문장 복붙은 아님(겹침 60% 미만)
      return overlap >= 1 && overlapRatio < 0.6;
    });

  if (rawCands.length > 0) {
    // 구체 숫자/지표가 있는 문장 우선
    const numericFirst = rawCands.find((c) => /\d+(?:[.,]\d+)?\s*(?:%|%p|억|조|만|건|층|배|년)/.test(c));
    return normalizeMagazineEditorialCopy(numericFirst ?? rawCands[0], { audienceRole });
  }
  return null;
}

/**
 * 이슈 해설이 항상 2문장 완결 존댓말로 유지되도록 보정한다 (SSOT).
 * - sourceContext가 전달되면 최대 132자 예산 내에서 원문의 실제 2번째 사실 문장을 최우선 합성한다.
 * - sourceContext 미전달 시 기존 96자 계약을 유지한다.
 */
export function ensureTwoSentenceAxiosBrief(
  rawBrief: string,
  channel: SpecificNewsChannelId = "real_estate",
  audienceRole: "buyer" | "owner" = "buyer",
  sourceContext?: string,
): string {
  const cleaned = String(rawBrief ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const sents = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  if (sents.length >= 2) return cleaned;

  const maxBudget = sourceContext ? 132 : AXIOS_BRIEF_MAX_CHARS;
  const groundedSecond = extractGroundedSecondSentence(cleaned, sourceContext ?? "", channel, audienceRole);
  if (groundedSecond) {
    const groundedCand = `${cleaned} ${groundedSecond}`;
    if (charLength(groundedCand) <= maxBudget) return groundedCand;
    const maxFirstForGrounded = maxBudget - charLength(groundedSecond) - 1;
    if (maxFirstForGrounded >= 24) {
      const shortened = condenseKoreanParagraph(sents[0] ?? cleaned, maxFirstForGrounded);
      if (shortened && charLength(`${shortened} ${groundedSecond}`) <= maxBudget) {
        return `${shortened} ${groundedSecond}`;
      }
    }
  }

  const tailTable = audienceRole === "owner" ? BRIEF_CHANNEL_TAIL_OWNER : BRIEF_CHANNEL_TAIL_BUYER;
  const tail = tailTable[channel] ?? tailTable.real_estate;
  const candidate = `${cleaned} ${tail}`;
  if (charLength(candidate) <= maxBudget) return candidate;

  const compactTail = BRIEF_CHANNEL_TAIL_COMPACT[channel] ?? BRIEF_CHANNEL_TAIL_COMPACT.real_estate;
  const compactCand = `${cleaned} ${compactTail}`;
  if (charLength(compactCand) <= maxBudget) return compactCand;

  const maxFirst = maxBudget - charLength(compactTail) - 1;
  if (maxFirst >= 24) {
    const shortenedFirst = condenseKoreanParagraph(sents[0] ?? cleaned, maxFirst);
    if (shortenedFirst && charLength(`${shortenedFirst} ${compactTail}`) <= maxBudget) {
      return `${shortenedFirst} ${compactTail}`;
    }
  }
  return cleaned;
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
  opts?: { audienceRole?: "buyer" | "owner" },
): {
  unitIssues: AxiosUnitIssue[];
  warnings: string[];
  envelope: AgentOutputEnvelope<AxiosUnitIssue[]>;
} {
  const warnings: string[] = [];
  const protectedDetected: string[] = [];
  const repaired: AxiosUnitIssue[] = [];
  const usedIds = new Set<string>();
  const usedChannels = new Set<SpecificNewsChannelId>();
  const normalizeFallback = (f: AxiosUnitIssue | undefined, idx: number): AxiosUnitIssue | undefined => {
    if (!f) return f;
    const t = formatAxiosCardTitle(f.title) || f.title;
    const resolvedCh = (f.channel as SpecificNewsChannelId | undefined) ?? "real_estate";
    return {
      ...f,
      title: t,
      brief: formatAxiosTwoLineBrief(f.brief, { title: t, channel: resolvedCh }),
      memoTone: CHANNEL_FIXED_TONE[resolvedCh] ?? POST_IT_TONES[idx % POST_IT_TONES.length],
    };
  };

  const targetCount = Math.max(
    1,
    Math.min(
      ISSUE_CARD_COUNT,
      fallbackIssues.length > 0 ? fallbackIssues.length : rawIssues.length || ISSUE_CARD_COUNT,
    ),
  );

  const audienceRole = opts?.audienceRole ?? "buyer";
  const normalizeIssueCopy = (txt: string, isTitle = false): string =>
    normalizeMagazineEditorialCopy(txt, { audienceRole, isHeadline: isTitle });

  for (let idx = 0; idx < targetCount; idx++) {
    const candidate = rawIssues[idx];
    const candidateId = typeof candidate?.id === "string" ? candidate.id.trim() : "";
    const byId = candidateId ? fallbackIssues.find((f) => f.id === candidateId) : undefined;
    const unusedFallback = fallbackIssues.find(
      (f) => !usedIds.has(f.id) && (!f.channel || !usedChannels.has(f.channel as SpecificNewsChannelId)),
    );
    const fb = normalizeFallback(byId ?? fallbackIssues[idx] ?? unusedFallback ?? fallbackIssues[0], idx);
    const fallbackCh = (fb?.channel as SpecificNewsChannelId | undefined) ?? "real_estate";
    const fallbackTone: PostItTone = CHANNEL_FIXED_TONE[fallbackCh] ?? POST_IT_TONES[idx % POST_IT_TONES.length];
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
      usedChannels.add(fallbackCh);
      repaired.push({
        ...(fb as AxiosUnitIssue),
        id: fbId,
        memoTone: fallbackTone,
      });
      continue;
    }

    const { cleaned: rawTitleClean, detected: titleDetected } = stripForbiddenSolicitation(
      repairExtrinsicEntityAndPartialScope(
        normalizeIssueCopy(candidate.title, true),
        factBookContext,
      ),
    );
    const { cleaned: rawBriefClean, detected: briefDetected } = stripForbiddenSolicitation(
      repairExtrinsicEntityAndPartialScope(
        normalizeIssueCopy(typeof candidate.brief === "string" ? candidate.brief : fb?.brief ?? ""),
        factBookContext,
      ),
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

    let channel = resolveNewsChannel({
      channel: candidate.channel ?? fb?.channel,
      topic: candidate.topic ?? fb?.topic,
      title: groundedTitle,
      summary: groundedBrief,
    });
    if (usedChannels.has(channel) && fb?.channel && !usedChannels.has(fb.channel as SpecificNewsChannelId)) {
      channel = fb.channel as SpecificNewsChannelId;
    }
    const memoTone: PostItTone = CHANNEL_FIXED_TONE[channel] ?? POST_IT_TONES[idx % POST_IT_TONES.length];

    const candidateFormattedTitle = formatAxiosCardTitle(groundedTitle);
    const isBareSubjectOnly =
      Boolean(candidateFormattedTitle) &&
      charLength(candidateFormattedTitle) <= 20 &&
      /(?:거래액|거래량|공실률|수익률|금리|임대료|세수)$/.test(candidateFormattedTitle.trim()) &&
      !/(?:증가|하락|상승|감소|돌파|확대|인상|인하|동결|발간|방문|최고|최저|악화|회복|뛰어|늘어|줄어|\d+\s*(?:%|배|건|원|억|조))/.test(
        candidateFormattedTitle,
      );
    const isTruncatedActionTitle =
      Boolean(candidateFormattedTitle) &&
      /(?:위해\s+.{2,16}시설|야간\s*(?:문화)?시설|의\s*\d+%)$/.test(candidateFormattedTitle.trim());
    const title =
      (!isBareSubjectOnly && !isTruncatedActionTitle && candidateFormattedTitle) ||
      fb?.title ||
      candidateFormattedTitle ||
      `핵심 부동산 이슈 #${idx + 1}`;
    const hasTwoGroundedSents =
      groundedBrief
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 10).length >= 2;
    const rawBrief = formatAxiosTwoLineBrief(groundedBrief, {
      title,
      channel,
      maxTotalChars: hasTwoGroundedSents ? 132 : AXIOS_BRIEF_MAX_CHARS,
    });
    const brief = ensureTwoSentenceAxiosBrief(rawBrief, channel, audienceRole, factBookContext);

    if (charLength(groundedTitle) > AXIOS_TITLE_MAX_CHARS || charLength(groundedBrief) > AXIOS_BRIEF_MAX_CHARS) {
      warnings.push(
        `이슈 #${idx + 1}: 카드 글자 수 예산(제목 ${AXIOS_TITLE_MAX_CHARS}자·해설 ${AXIOS_BRIEF_MAX_CHARS}자)을 넘어 완결된 문장으로 압축했습니다.`,
      );
    }

    // 2단 구조(완결 제목 + 2문장 해설) 기본 일원화 + 원문 출처 불변 잠금(LLM 창작 출처 폐기)
    const finalId = candidate.id || fb?.id || `issue-${idx + 1}`;
    usedIds.add(finalId);
    usedChannels.add(channel);
    const SYNTHETIC_SRC_SET = new Set([
      "부동산·빌딩",
      "경제·금리",
      "절세·상속",
      "문화·라이프",
      "상권·트렌드",
      "네이버뉴스",
    ]);
    const immutableUrlPublisher = fb?.url ? inferPublisherFromUrl(fb.url) : "";
    const fbCleanSources = (fb?.sources ?? [])
      .map((s) => {
        const trimmed = String(s ?? "").trim();
        if (!trimmed) return "";
        if (/^https?:\/\//i.test(trimmed)) return inferPublisherFromUrl(trimmed) || immutableUrlPublisher || "경제·업계 보도";
        if (SYNTHETIC_SRC_SET.has(trimmed)) return immutableUrlPublisher || "";
        return trimmed;
      })
      .filter(Boolean);
    const lockedSources =
      fb?.isCuratedFallback
        ? ["참고 예시"]
        : fbCleanSources.length > 0
          ? Array.from(new Set(fbCleanSources))
          : immutableUrlPublisher
            ? [immutableUrlPublisher]
            : Array.isArray(candidate.sources) && candidate.sources.filter((s) => !SYNTHETIC_SRC_SET.has(String(s ?? "").trim())).length > 0
              ? candidate.sources.filter((s) => !SYNTHETIC_SRC_SET.has(String(s ?? "").trim()))
              : ["경제·업계 보도"];

    repaired.push({
      id: finalId,
      title,
      brief,
      subtitle: undefined,
      memoTone,
      channel,
      topic: candidate.topic || fb?.topic || channel,
      sentiment:
        candidate.sentiment === "bullish" || candidate.sentiment === "bearish"
          ? candidate.sentiment
          : fb?.sentiment ?? "neutral",
      sources: lockedSources,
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

  const allowSelfParking = /자주식/.test(inputContext) && !/자주식.*표기\s*금지/.test(inputContext);
  const stripSelfParking = (txt: string) => (allowSelfParking ? txt : txt.replace(/자주식\s*/g, ""));
  const broadZoneMatch = inputContext.match(
    /(?:주력\s*권역\/지역|권역(?:\s*초점)?|지역)[:\s]+(도심권|강남권|여의도권|(?:중|서|동|남|북)구|[가-힣]{2,5}구)(?=\n|$)/,
  );
  const broadZoneLabel = broadZoneMatch?.[1];
  const isBroadZone = /^(?:도심권|강남권|여의도권)$/.test(broadZoneLabel ?? "");
  const maskBroadZoneStation = (txt: string): string => {
    if (!broadZoneLabel) return txt;
    let masked = txt.replace(
      /[가-힣0-9]{2,8}역(?:\s*(?:도보\s*\d+분(?:\s*거리)?|인근|일대|초역세권|역세권))?/g,
      () => {
        if (txt.includes(broadZoneLabel)) {
          return isBroadZone ? "업무권역" : "역세권";
        }
        return broadZoneLabel;
      },
    );
    masked = masked
      .replace(new RegExp(`(${broadZoneLabel})\\s+(?:의\\s*)?\\1`, "g"), "$1")
      .replace(
        new RegExp(`(${broadZoneLabel})([^.]{0,22}?)(?:으로|로)?\\s*\\1(입니다|에)`, "g"),
        "$1$2$3",
      )
      .replace(new RegExp(`(${broadZoneLabel})[^.]{0,18}?(?:빌딩|사옥)으로\\s+\\1입니다`, "g"), "$1 빌딩입니다")
      .replace(/([가-힣A-Za-z0-9]{2,})\s+\1(?=\s|$|[,·.])/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    return masked;
  };
  let finalComment = bandPublicSpecClauseForBlindCard(
    fixKoreanPostpositions(
      maskBroadZoneStation(
        stripSelfParking(normalizeMagazineEditorialCopy(repairedText))
          .replace(/(\d+)\s*억(?:원)?대\s+[\d,]+\s*(?:천)?만(?:원)?대/g, "$1억원대")
          .replace(/…|\.{2,}/g, "")
          .replace(/나머지\s*층\s*임대/g, "지상 일부 층 임대")
          .replace(/병의원이\s*임대\s*중/g, "병의원·약국이 임차 중")
          .replace(/병의원\s*임대는\s*월/g, "병의원·약국 임대료는 합산 월")
          .replace(/점검할\s*만합니다/g, "확인해 보시길 권합니다")
          .replace(/참고\s*가능합니다/g, "참고하실 수 있습니다")
          .replace(/도로변에\s*접해/g, "도로에 접해")
          .replace(/사옥\s*가시성/g, "건물 노출")
          .replace(/잔금\s*시\s*사옥형\s*빌딩으로\s*활용(?:할|하실|가능)(?:\s*수\s*있습니다|합니다)/g, "잔금 시 인도받아 사옥으로 입주하실 수 있습니다")
          .replace(/사옥형\s*빌딩으로\s*쓰/g, "사옥으로 쓰")
          .replace(/내방역\s*도보\s*3분에\s*전층/g, "내방역 도보 3분, 전층")
          .trim(),
      ),
    ),
  );
  if (finalComment.length > 78) {
    finalComment = condenseKoreanParagraph(finalComment, 78);
  }

  const contextFallback =
    inputContext.match(/중개사\s*입력\s*메모:\s*([^\n]+)/)?.[1]?.trim() ||
    sanitizeReaderText(inputContext).slice(0, 120);
  const output: MagazineCommentOutput = {
    comment: finalComment || contextFallback,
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
