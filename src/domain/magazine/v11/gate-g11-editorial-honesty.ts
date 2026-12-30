/**
 * src/domain/magazine/v11/gate-g11-editorial-honesty.ts
 *
 * G11 Editorial Honesty & Readability Gate (v11.5 Unified).
 * Enforces the 4 deterministic rules that previously leaked through v10/legacy checks:
 *  1) G11_COVER_BODY_TOPIC_DRIFT: cover topic domain bucket must have evidence in cards
 *  2) G11_UNANCHORED_PERCENT_DENOMINATOR: every `%` must carry a nearby metric/denominator cue
 *  3) G11_RULE93_TAX_AND_PERIOD_HONESTY: commercial 별도합산 vs residential 종부세 separation,
 *     provisional/30-day lag marker on provisional charts, and no future month beyond cutoff
 *  4) G11_LEXICAL_DUP_AND_SPACING: stem duplication (`공실...고공실`, `역세권세권`),
 *     collapsed spacing (`송파중대형`, `상가공실`), trailing period `.` on cover/headlines
 */

import {
  AI_ABSTRACT_HEADLINE_ENDING_RE,
  BOILERPLATE_CAN_REFLECT_ENDING_RE,
  INLINE_MEDIA_OR_REPORTED_PASSIVE_RE,
  MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE,
  PROVINCIAL_NON_METRO_NEWS_RE,
  PUBLISHED_COPY_OFF_TOPIC_LEAK_RE,
  SELF_NEGATING_DISCLAIMER_RE,
  SUB_EOK_FORBIDDEN_RE,
  TEN_THOUSAND_EOK_FORBIDDEN_RE,
  UNCOMMA_4DIGIT_MONEY_RE,
  V10_ROBOTIC_BOILERPLATE_RE,
} from "@/domain/editorial";
import {
  PROVINCIAL_NON_METRO_RE,
  getRegionEntityPattern,
  normalizeV11RegionKey,
} from "./fact-pack-builder";
import { evaluateGateG12 } from "./gate-g12-temporal-locality";
import type { DraftV115, FactPackV11, GateEvaluationReport, GateFinding, GateSeverity } from "./types";

const COVER_TOPIC_BUCKETS: ReadonlyArray<{ key: string; label: string; re: RegExp }> = [
  { key: "tax", label: "세무·세수", re: /(?:세수|세금|종부세|재산세|상속세|증여세|양도세|취득세|세법|세부담|세\s*부담)/ },
  { key: "vacancy", label: "공실", re: /공실/ },
  { key: "rate", label: "금리·채권", re: /(?:금리|국고채|회사채|은행채|CD\s*\(?91일)/ },
  { key: "auction", label: "경매·공매", re: /(?:경매|공매|유찰|낙찰)/ },
];

const PERCENT_METRIC_CUE_RE =
  /(?:공실률|공실|용적률|건폐율|전용률|지분율?|자본환원율|공정률|분양률|가동률|수수료율?|배당률?|계약금|중도금|잔금|자기자본|에쿼티|차입금?|선순위|중순위|후순위|출자|보유|주주|의결권|찬성|반대|만기|유동화|비중|비율|상승률|하락률|변동률|성장률|증가|감소|상승|하락|올랐|내렸|완화|상향|차지|임차|금리|이자|국고채|회사채|대출|예금|수익률|캡레이트|연\s*\d|전월|전년|동기|대비|지난해|작년|전체|매출|건수|점유|낙찰가율|담보인정비율|LTV|임대율|세율|공제율|할인|인상|인하|포인트|%p|기준|중\s*\d|이상|이하|미만|초과|수준|가중평균|유찰률|회수율|집객력)/i;

const RESIDENTIAL_CRET_RE = /(?:1주택|다주택|공시가격\s*(?:9억|12억))/;
const COMMERCIAL_SEPARATE_SUM_RE = /별도합산/;
const SEPARATION_EXPLAIN_RE = /(?:구분|별도|주택분|주택과\s*달리|상업용[^.]{0,16}80억|80억\s*(?:원)?\s*공제)/;

const LEXICAL_DUP_PATTERNS: ReadonlyArray<{ codeLabel: string; re: RegExp }> = [
  { codeLabel: "공실...고공실", re: /공실[^.\n]{0,14}고공실/ },
  { codeLabel: "역세권세권", re: /역세권세권/ },
  { codeLabel: "동일 명사 인접 반복", re: /(?:^|\s)(빌딩|상가|오피스|공실|임대|금리|수익률)\s+\1(?=\s|$|[.,])/ },
];

const COLLAPSED_SPACING_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "권역+유형 연철", re: /(?:송파|강남|서초|성수|여의도|마포|분당|잠실)(?:중대형|소규모|오피스|상가)/ },
  { label: "상가공실", re: /상가공실/ },
  { label: "오피스공실", re: /오피스공실/ },
];

function worstSeverity(findings: readonly GateFinding[]): GateSeverity {
  if (findings.some((f) => f.severity === "BLOCK")) return "BLOCK";
  if (findings.some((f) => f.severity === "REVIEW")) return "REVIEW";
  return "PASS";
}

function checkUnanchoredPercent(
  text: string,
  location: string,
  findings: GateFinding[],
): void {
  const re = /\d+(?:\.\d+)?\s*%/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    // Skip `%p` percentage-point deltas which are already qualified change units
    const afterChar = text[match.index + match[0].length] ?? "";
    if (afterChar === "p" || afterChar === "P") continue;
    const start = Math.max(0, match.index - 35);
    const end = Math.min(text.length, match.index + match[0].length + 35);
    const window = text.slice(start, end);
    // 동일 문장 내 다중 상권 열거(예: "중대형 상가 공실률은 홍대·합정 8.39%, 신촌 7.45%, 망원역 1.25%입니다") 허용
    let sentStart = match.index;
    while (sentStart > 0 && !/[.!?\n]/.test(text[sentStart - 1] ?? "")) {
      // 숫자 소수점(8.39)은 문장 경계가 아님
      sentStart -= 1;
    }
    if (sentStart > 0 && text[sentStart - 1] === "." && /\d/.test(text[sentStart - 2] ?? "") && /\d/.test(text[sentStart] ?? "")) {
      sentStart = Math.max(0, sentStart - 30);
    }
    const fullSentence =
      text
        .split(/(?<![0-9])[.!?\n]+/)
        .find((seg) => seg.includes(match![0])) ?? window;
    if (!PERCENT_METRIC_CUE_RE.test(window) && !PERCENT_METRIC_CUE_RE.test(fullSentence)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_UNANCHORED_PERCENT_DENOMINATOR",
        message: `백분율("${match[0]}") 주변에 분모 또는 지표명(공실률·비중·수익률·전년 대비 등)이 없습니다.`,
        location,
      });
    }
  }
}

function checkLexicalAndSpacing(
  text: string,
  location: string,
  isHeadline: boolean,
  findings: GateFinding[],
): void {
  for (const p of LEXICAL_DUP_PATTERNS) {
    if (p.re.test(text)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_LEXICAL_DUP_AND_SPACING",
        message: `동일 어근 중복 표현(${p.codeLabel})이 감지되었습니다.`,
        location,
      });
    }
  }
  for (const s of COLLAPSED_SPACING_PATTERNS) {
    if (s.re.test(text)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_LEXICAL_DUP_AND_SPACING",
        message: `띄어쓰기 누락 연철(${s.label})이 감지되었습니다.`,
        location,
      });
    }
  }
  if (isHeadline && /\.\s*$/.test(text.trim()) && !/\.\.\.\s*$/.test(text.trim())) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_LEXICAL_DUP_AND_SPACING",
      message: "표지 또는 카드 제목 끝의 마침표(.)는 제거해 명사·대조구로 마감해야 합니다.",
      location,
    });
  }
}

function checkKoreanMoneyFormat(
  text: string,
  location: string,
  findings: GateFinding[],
): void {
  if (!text) return;
  const subEokRe = new RegExp(SUB_EOK_FORBIDDEN_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = subEokRe.exec(text)) !== null) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_KOREAN_MONEY_FORMAT",
      message: `1억 원 미만 비관용 표기("${m[0]}")가 감지되었습니다. 만 원 단위(예: 5,400만 원/평)로 표기하세요.`,
      location,
    });
  }
  const multiEokDecRe = new RegExp(MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE.source, "g");
  while ((m = multiEokDecRe.exec(text)) !== null) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_KOREAN_MONEY_FORMAT",
      message: `10억 원 이상 소수점 억 표기("${m[0]}")는 헌법 §3 위반입니다(10억 미만만 소수 1자리 허용, 예: 91억 9,000만 원).`,
      location,
    });
  }
  const tenThousandEokRe = new RegExp(TEN_THOUSAND_EOK_FORBIDDEN_RE.source, "g");
  while ((m = tenThousandEokRe.exec(text)) !== null) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_KOREAN_MONEY_FORMAT",
      message: `10,000억 원 이상 금액("${m[0]}")은 조 단위로 표기해야 합니다(예: 1조 500억 원).`,
      location,
    });
  }
  const uncommaRe = new RegExp(UNCOMMA_4DIGIT_MONEY_RE.source, "g");
  while ((m = uncommaRe.exec(text)) !== null) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_KOREAN_MONEY_FORMAT",
      message: `천 단위 콤마가 누락된 금액("${m[0]}")이 감지되었습니다(예: 2,250억 원).`,
      location,
    });
  }
}

const DISJOINT_METRIC_FAMILIES: ReadonlyArray<{
  id: string;
  labelKo: string;
  nounRe: RegExp;
}> = [
  { id: "vacancy", labelKo: "공실률", nounRe: /공실률/ },
  {
    id: "sales_share",
    labelKo: "매출·결제 비중",
    nounRe: /(?:(?:외국인\s*)?(?:매출|결제|소비)\s*(?:비중|비율|몫)|매출[^\n.%]{0,16}\d+(?:\.\d+)?%\s*가?\s*(?:외국인|해외)|외국인\s*(?:카드\s*)?(?:매출|결제))/,
  },
  { id: "winning_bid_rate", labelKo: "낙찰가율", nounRe: /낙찰가율/ },
  { id: "interest_rate", labelKo: "금리", nounRe: /(?:기준|대출|국고채|회사채|조달)\s*금리/ },
  { id: "yield_cap", labelKo: "수익률·자본환원율", nounRe: /(?:실투자\s*|총|렌트프리\s*반영\s*|임대\s*)?수익률|자본환원율|캡레이트/ },
];

function extractMetricFamiliesForPctInText(sourceBlob: string, pctNumStr: string): Set<string> {
  const families = new Set<string>();
  if (!sourceBlob) return families;
  const escaped = pctNumStr.replace(/\./g, "\\.");
  const pctRe = new RegExp(`(?<!\\d)${escaped}\\s*%(?!p|P)`, "g");
  let m: RegExpExecArray | null;
  while ((m = pctRe.exec(sourceBlob)) !== null) {
    const window = sourceBlob.slice(Math.max(0, m.index - 42), Math.min(sourceBlob.length, m.index + m[0].length + 28));
    for (const fam of DISJOINT_METRIC_FAMILIES) {
      if (fam.nounRe.test(window)) {
        families.add(fam.id);
      }
    }
  }
  return families;
}

/**
 * R6 K5 지표명 왜곡 차단 (예: 원문 '외국인 매출 비중 33%'를 '홍대 공실률 33%'로 치환하는 환각 차단).
 */
function checkMetricNounFidelity(
  text: string,
  location: string,
  sourceCorpus: string,
  findings: GateFinding[],
): void {
  if (!text || !sourceCorpus) return;
  const pctRe = /(?<!\d)(\d+(?:\.\d+)?)\s*%(?!p|P)/g;
  let m: RegExpExecArray | null;
  while ((m = pctRe.exec(text)) !== null) {
    const pctNum = m[1]!;
    const clause = text.slice(Math.max(0, m.index - 28), Math.min(text.length, m.index + m[0].length + 18));
    const claimedFamilies = DISJOINT_METRIC_FAMILIES.filter((f) => f.nounRe.test(clause));
    if (claimedFamilies.length !== 1) continue;
    const claimed = claimedFamilies[0]!;
    const sourceFamilies = extractMetricFamiliesForPctInText(sourceCorpus, pctNum);
    if (sourceFamilies.size > 0 && !sourceFamilies.has(claimed.id)) {
      const actualLabels = DISJOINT_METRIC_FAMILIES.filter((f) => sourceFamilies.has(f.id))
        .map((f) => f.labelKo)
        .join("/");
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_METRIC_NOUN_SWAP",
        message: `수치 "${pctNum}%"의 원문 지표는 "${actualLabels}"인데 "${claimed.labelKo}"로 잘못 표기했습니다.`,
        location,
      });
    }
  }
}

const V10_BOILERPLATE_RE = V10_ROBOTIC_BOILERPLATE_RE;
const _LEGACY_AI_ABSTRACT_SKIP =
  /(?:의\s+)(?:간극|대조|시험|변수|잣대|비교선|간격|현장\s*검증)\s*$|(?:\.\.\.|…)\s*[^.…]{0,20}(?:의\s*)?(?:간극|대조|시험|변수|잣대|비교선|현장\s*검증)\s*$/;
const _LEGACY_INLINE_MEDIA_SKIP =
  /(?:사례가|것으로|내용이)\s*보도됐습니다|라고\s*(?:소개됐습니다|보도했습니다|전했습니다)|(?:조선비즈|뉴시스|연합뉴스|한국경제|매일경제|서울경제|이데일리|머니투데이|아시아경제|파이낸셜뉴스|헤럴드경제|중부일보|SR타임스|SRTIMES)(?:는|가|에\s*따르면|의\s*보도에\s*따르면)\s/;
const _LEGACY_DISCLAIMER_SKIP =
  /(?:담보대출\s*금리와는|빌딩\s*(?:담보)?대출과는|상업용\s*빌딩과는)\s*별개입니다|주택\s*사례이므로[^.]{0,24}적용할\s*수는?\s*없습니다|일반화할\s*수는?\s*없지만/;
const BOILERPLATE_CAN_REFLECT_RE = BOILERPLATE_CAN_REFLECT_ENDING_RE; const _LEGACY_REFLECT_SKIP =
  /(?:진입가|협상|매입가|매수가)(?:나\s*협상|과\s*협상)?에\s*반영할\s*수\s*있습니다\.?\s*$/;

function normalizeHeadlineForDupCheck(s: string): string {
  return String(s ?? "")
    .replace(/[\s·,.:;…\-—|'"“”‘’()[\]]+/g, "")
    .toLowerCase();
}

function checkRoboticProse(
  text: string,
  location: string,
  isZoneA: boolean,
  findings: GateFinding[],
): void {
  if (!text) return;
  if (V10_BOILERPLATE_RE.test(text)) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_ROBOTIC_PROSE",
      message: "구버전(v10) 기계적 상투 어미('차분히 확인해 두셔야 합니다')가 감지되었습니다. 구체적 서류·수치 기반 실무 조언으로 교체하세요.",
      location,
    });
  }
  if (isZoneA) {
    const sentences = text
      .split(/(?<=\.)\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8);
    if (sentences.length >= 3 && sentences.every((s) => /였습니다\.$/.test(s))) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_ROBOTIC_PROSE",
        message: "본문(zoneA)의 모든 문장이 '~였습니다.'로 끝나 통계 낭독조가 됩니다. 경제지 리포트 문체로 어미를 변주하세요.",
        location,
      });
    }
  }
}

const SALIENT_STAT_TOKEN_RE =
  /\d+(?:,\d{3})*\.\d+\s*(?:%p|%|억\s*원?|만\s*원?)|\d{1,3}(?:,\d{3})+\s*(?:만\s*원|억\s*원)/g;

function extractSalientStatTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  if (!text) return tokens;
  SALIENT_STAT_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SALIENT_STAT_TOKEN_RE.exec(text)) !== null) {
    const normalized = m[0].replace(/\s+/g, "").replace(/원$/, "");
    tokens.add(normalized);
  }
  return tokens;
}

/**
 * Pure deterministic evaluator for G11 (Editorial Honesty & Readability).
 */
export function evaluateGateG11(
  draft: DraftV115,
  pack: FactPackV11,
): GateEvaluationReport {
  const findings: GateFinding[] = [];
  const cardStatuses: Record<string, GateSeverity> = {};

  const coverTitle = draft.cover.title.text.trim();
  const bodyBlobAllCards = draft.cards
    .map((c) => [c.headline.text, c.zoneA.text, ...c.kpiItems.map((k) => k.text)].join(" "))
    .join(" ");

  // 1) G11_COVER_BODY_TOPIC_DRIFT
  for (const bucket of COVER_TOPIC_BUCKETS) {
    if (bucket.re.test(coverTitle) && !bucket.re.test(bodyBlobAllCards)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_COVER_BODY_TOPIC_DRIFT",
        message: `표지 제목이 "${bucket.label}" 주제를 내세웠으나 본문 카드 어디에도 관련 근거가 없습니다.`,
        location: "draft.cover.title",
      });
    }
  }

  // 1b) G11_REGIONAL_LEAD_MISMATCH (P2: protect hyper-local regional sovereignty when FactPack has regional facts)
  const normDraftRegion = normalizeV11RegionKey(draft.region);
  const regionPattern = getRegionEntityPattern(normDraftRegion);
  const packHasRegionalFacts =
    pack.facts.length === 0 ||
    pack.facts.some((f) => normalizeV11RegionKey(f.region) === normDraftRegion);
  if (normDraftRegion !== "all" && normDraftRegion !== "other" && regionPattern) {
    if (PROVINCIAL_NON_METRO_RE.test(coverTitle) && !regionPattern.test(coverTitle)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_REGIONAL_LEAD_MISMATCH",
        message: `수도권 권역(${draft.region}) 호 표지가 비수도권 지방 지명을 단독 리드로 사용했습니다. 해당 권역명 또는 세부 상권명으로 표지를 재작성하세요.`,
        location: "draft.cover.title",
      });
    } else if (packHasRegionalFacts && !regionPattern.test(`${coverTitle} ${bodyBlobAllCards}`)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_REGIONAL_LEAD_MISMATCH",
        message: `권역(${draft.region}) 호의 표지와 본문 전체에 해당 권역 지명 또는 세부 상권명이 단 한 번도 등장하지 않습니다.`,
        location: "draft.cover.title",
      });
    }
  }

  // 1c) G11_PASSIVE_TEXTBOOK_BRIEFING (REVIEW signal — does not cause repair loop)
  const passiveEndingRe = /(?:필요성을\s*보여줍니다|살펴볼\s*지점입니다|구분해\s*읽을\s*필요가\s*있습니다|따져볼\s*수\s*있습니다)\.?$/;
  const passiveCount = draft.briefing.filter((b) => passiveEndingRe.test(b.text.trim())).length;
  if (passiveCount >= 2) {
    findings.push({
      gate: "G11",
      severity: "REVIEW",
      code: "G11_PASSIVE_TEXTBOOK_BRIEFING",
      message: `브리핑 3선 중 ${passiveCount}문장이 원론적 회피 어미로 끝납니다. 구체 수치·협상 기준(BLUF)으로 선제시하는 편이 좋습니다.`,
      location: "draft.briefing",
    });
  }

  // 2b) F-17: Flag unsupported composite district aggregate wording ("N개 상권 집계/평균")
  for (let i = 0; i < draft.cards.length; i += 1) {
    const bodyText = draft.cards[i]?.zoneA?.text ?? "";
    const aggHit = bodyText.match(/(\d+)\s*개\s*주요\s*상권[^\n.]{0,24}(?:집계|평균|감소|증가)/);
    if (aggHit) {
      findings.push({
        gate: "G11",
        severity: "REVIEW",
        code: "G11_UNVERIFIED_COMPOSITE_DISTRICT_SCOPE",
        message: `${i + 1}번 카드가 광역 수치를 "${aggHit[0]}"처럼 묶어 서술했습니다. 서울 전체와 개별 상권 수치를 원문 범위대로 분리하세요.`,
        location: `draft.cards[${i}].zoneA.body`,
      });
    }
  }

  // 2) Cover & briefing checks (percent denominator + lexical/spacing + Korean money format + 3/3 editorial standard)
  if (AI_ABSTRACT_HEADLINE_ENDING_RE.test(coverTitle)) {
    findings.push({
      gate: "G11",
      severity: "BLOCK",
      code: "G11_AI_ABSTRACT_HEADLINE_ENDING",
      message: `표지 제목("${coverTitle}")이 AI식 추상 명사구(간극/대조/시험/변수/현장 검증 등)로 끝납니다. 구체적 숫자와 손익 결과 또는 질문으로 다시 쓰세요.`,
      location: "draft.cover.title",
    });
  }
  const firstCardTitle = draft.cards[0]?.headline.text.trim() ?? "";
  if (coverTitle && firstCardTitle) {
    const normCover = normalizeHeadlineForDupCheck(coverTitle);
    const normCard1 = normalizeHeadlineForDupCheck(firstCardTitle);
    const coverLeadClause = coverTitle.split(/[,…·:]/)[0]?.replace(/\s+/g, "") ?? "";
    const card1LeadClause = firstCardTitle.split(/[,…·:]/)[0]?.replace(/\s+/g, "") ?? "";
    const hasIdenticalLeadClause =
      coverLeadClause.length >= 4 && coverLeadClause === card1LeadClause;
    const hasDualEllipsis = coverTitle.includes("…") && firstCardTitle.includes("…");
    if (
      (normCover.length >= 10 &&
        (normCover === normCard1 || normCover.includes(normCard1) || normCard1.includes(normCover))) ||
      hasIdenticalLeadClause ||
      hasDualEllipsis
    ) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_COVER_CARD1_HEADLINE_DUP",
        message: hasDualEllipsis
          ? `표지 제목("${coverTitle}")과 1번 카드 제목("${firstCardTitle}")이 모두 말줄임표(…) 경첩을 중복 사용했습니다. 하나는 쉼표나 직결 서술형으로 분리하세요.`
          : `표지 제목("${coverTitle}")과 1번 카드 제목("${firstCardTitle}")의 첫머리 구절이 중복됩니다. 표지와 1번 카드의 주어·구도를 분리하세요.`,
        location: "draft.cover.title",
      });
    }
  }

  // R6.2: 표지·카드 제목에 박은 모든 정량 수치(%, 억/만/조, 층, ㎡/평)는 반드시 본문(zoneA)에서 근거·분모와 함께 확인되어야 한다.
  const extractHeadlineQuantTokens = (headlineText: string): string[] => {
    const tokens: string[] = [];
    const re =
      /(?<![0-9.])(\d[\d,]*(?:\.\d+)?)\s*(?:(%p|%|㎡)(?![0-9A-Za-z])|(퍼센트|조(?:\s*원)?|억(?:\s*원)?|만\s*원|층|평)(?![0-9]|당|균|별|사|성|정))/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(headlineText)) !== null) {
      const num = m[1]!.replace(/,/g, "");
      const rawUnit = (m[2] ?? m[3] ?? "").replace(/\s+/g, "");
      const unit = rawUnit
        .replace("퍼센트", "%")
        .replace("조원", "조")
        .replace("억원", "억")
        .replace("만원", "만");
      tokens.push(`${num}${unit}`);
    }
    return [...new Set(tokens)];
  };
  const normalizeBodyForQuantMatch = (bodyText: string): string =>
    String(bodyText ?? "")
      .replace(/,/g, "")
      .replace(/퍼센트\s*포인트/g, "%p")
      .replace(/퍼센트/g, "%")
      .replace(/(\d+(?:\.\d+)?)\s*(조|억|만)\s*원/g, "$1$2")
      .replace(/(\d+(?:\.\d+)?)\s*(%p|%|조|억|만|층|㎡|평)/g, "$1$2");
  const hasQuantTokenInNormBody = (normBody: string, qt: string): boolean => {
    const escQt = qt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tailGuard = qt.endsWith("%") && !qt.endsWith("%p") ? "(?![0-9]|p)" : "(?![0-9])";
    return new RegExp(`(?<![0-9.])${escQt}${tailGuard}`).test(normBody);
  };
  const allZoneANorm = normalizeBodyForQuantMatch(draft.cards.map((c) => c.zoneA.text).join(" "));
  for (const qt of extractHeadlineQuantTokens(coverTitle)) {
    if (!hasQuantTokenInNormBody(allZoneANorm, qt)) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_HEADLINE_STAT_UNSUBSTANTIATED",
        message: `표지 제목("${coverTitle}")에 제시한 수치("${qt}")가 카드 본문(zoneA) 어디에도 설명되지 않았습니다. 제목에 쓴 숫자는 반드시 본문에서 분모·맥락과 함께 확인되어야 합니다.`,
        location: "draft.cover.title",
      });
    }
  }
  draft.cards.forEach((c, ci) => {
    const cardHead = c.headline.text.trim();
    const cardZoneANorm = normalizeBodyForQuantMatch(c.zoneA.text);
    for (const qt of extractHeadlineQuantTokens(cardHead)) {
      if (!hasQuantTokenInNormBody(cardZoneANorm, qt)) {
        findings.push({
          gate: "G11",
          severity: "BLOCK",
          code: "G11_HEADLINE_STAT_UNSUBSTANTIATED",
          message: `카드 ${ci + 1} 제목("${cardHead}")에 제시한 수치("${qt}")가 해당 카드 본문(zoneA)에 등장하지 않습니다.`,
          location: `draft.cards[${ci}].headline`,
        });
      }
    }
  });
  checkUnanchoredPercent(coverTitle, "draft.cover.title", findings);
  checkLexicalAndSpacing(coverTitle, "draft.cover.title", true, findings);
  checkKoreanMoneyFormat(coverTitle, "draft.cover.title", findings);
  checkKoreanMoneyFormat(draft.cover.lead.text, "draft.cover.lead", findings);
  checkKoreanMoneyFormat(draft.teaser.title.text, "draft.teaser.title", findings);
  draft.teaser.bullets.forEach((tb, idx) => {
    checkKoreanMoneyFormat(tb.text, `draft.teaser.bullets[${idx}]`, findings);
  });

  draft.briefing.forEach((b, idx) => {
    checkUnanchoredPercent(b.text, `draft.briefing[${idx}]`, findings);
    checkLexicalAndSpacing(b.text, `draft.briefing[${idx}]`, false, findings);
    checkKoreanMoneyFormat(b.text, `draft.briefing[${idx}]`, findings);
    checkRoboticProse(b.text, `draft.briefing[${idx}]`, false, findings);
  });

  // 2b) G11_NEWS_RATIO_FLOOR & G11_NON_STORY_CARD:
  //     R6 §0-1: 원장·산식 행(ev-tx-*, ev-anchor-*, regional_anchor_*, story_atom_tx_core)의 스토리 카드 승격 원천 차단
  const factMap = new Map(pack.facts.map((f) => [f.id, f]));
  const isPureJournalismFact = (f: FactPackV11["facts"][number]): boolean => {
    const asset = String(f.asset ?? "");
    if (
      f.structure === "macro" ||
      asset.startsWith("regional_anchor_") ||
      asset.startsWith("story_atom_") ||
      f.id.startsWith("fact-tx-") ||
      /^ev-(?:tx-|anchor-|story-)/.test(f.eventId)
    ) {
      return false;
    }
    const isProv =
      normalizeV11RegionKey(draft.region) !== "all" &&
      normalizeV11RegionKey(f.region) === "provincial";
    return !isProv;
  };
  const availableNewsEventIds = new Set(
    pack.facts.filter(isPureJournalismFact).map((f) => f.eventId),
  );
  if (availableNewsEventIds.size > 0 && draft.cards.length > 0) {
    const nonJournalismCardCount = draft.cards.filter((c) => {
      const leadFact = factMap.get(c.leadFactId);
      return !leadFact || !isPureJournalismFact(leadFact);
    }).length;
    const realNewsCardCount = draft.cards.length - nonJournalismCardCount;
    const requiredNews = Math.min(availableNewsEventIds.size, draft.cards.length);
    if (realNewsCardCount < requiredNews) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_NEWS_RATIO_FLOOR",
        message: `적격 취재·공시 기사가 ${availableNewsEventIds.size}건 존재하므로 비기사 통계·실거래 카드(${nonJournalismCardCount}장)로 대체할 수 없습니다(실제 기사 ${realNewsCardCount}/${requiredNews}장 필요).`,
        location: "draft.cards",
      });
    }
  }

  // 3) Future year/month check against pack.cutoff (Rule 93 period honesty)
  const cutoffDate = new Date(pack.cutoff);
  if (Number.isFinite(cutoffDate.getTime())) {
    const kst = new Date(cutoffDate.getTime() + 9 * 3_600_000);
    const cutoffYmInt = kst.getUTCFullYear() * 100 + (kst.getUTCMonth() + 1);
    const periodCheckBlob = [coverTitle, ...draft.briefing.map((b) => b.text)].join(" ");
    const ymRe = /(20\d{2})\s*년\s*(\d{1,2})\s*월(?:\s*(?:실적|집계|확정|거래|통계|기준))?/g;
    let ymMatch: RegExpExecArray | null;
    while ((ymMatch = ymRe.exec(periodCheckBlob)) !== null) {
      const y = Number(ymMatch[1]);
      const m = Number(ymMatch[2]);
      if (m >= 1 && m <= 12 && y * 100 + m > cutoffYmInt) {
        // Allow explicit forward-looking budgets/schedules (e.g. "2027년 1월 시행 예정", "거래 기준일 2027년 3월 31일")
        // while always blocking fabricated future statistical aggregates ("2027년 3월 확정 집계").
        const isFutureStatAggregate = /(?:실적|집계|확정|통계)$/.test(ymMatch[0]);
        const head = periodCheckBlob.slice(Math.max(0, ymMatch.index - 22), ymMatch.index);
        const tail = periodCheckBlob.slice(ymMatch.index, Math.min(periodCheckBlob.length, ymMatch.index + 24));
        const isForwardSchedule =
          !isFutureStatAggregate &&
          /(예정|시행|전망|계획|이후|부터|추계|마감|납부|완료|잔금|양수|양도|취득|기준일|준공|입주|인도|만기|결의|목표|지급)/.test(
            head + tail,
          );
        if (!isForwardSchedule) {
          findings.push({
            gate: "G11",
            severity: "BLOCK",
            code: "G11_RULE93_TAX_AND_PERIOD_HONESTY",
            message: `기준일(${kst.getUTCFullYear()}.${String(kst.getUTCMonth() + 1).padStart(2, "0")}) 이후의 미래 월("${ymMatch[0]}")을 확정 집계처럼 표기했습니다.`,
            location: "draft.cover/briefing",
          });
        }
      }
    }
  }

  // 4) Monthly provisional chart lag honesty
  if (draft.cadence === "monthly") {
    for (let ci = 0; ci < draft.charts.length; ci += 1) {
      const plot = draft.charts[ci];
      if (plot.isProvisional) {
        const capText = `${plot.title.text} ${plot.caption.text}`;
        if (!/(잠정|30일)/.test(capText)) {
          findings.push({
            gate: "G11",
            severity: "BLOCK",
            code: "G11_RULE93_TAX_AND_PERIOD_HONESTY",
            message: "잠정 실거래 차트에는 '잠정' 또는 '30일 신고 기한' 안내가 포함되어야 합니다.",
            location: `draft.charts[${ci}]`,
          });
        }
      }
    }
  }

  // 5) Per-card checks
  const fullPackMetricCorpus = pack.facts.map((f) => f.metric).join("\n");
  checkMetricNounFidelity(coverTitle, "draft.cover.title", fullPackMetricCorpus, findings);

  for (const card of draft.cards) {
    const cardFindings: GateFinding[] = [];
    const cardLeadFact = factMap.get(card.leadFactId);
    const cardLeadAsset = String(cardLeadFact?.asset ?? "");
    if (
      /^ev-(?:tx-|anchor-|story-tx-)/.test(card.eventId) ||
      card.leadFactId.startsWith("fact-tx-") ||
      cardLeadAsset.startsWith("regional_anchor_") ||
      cardLeadAsset === "story_atom_tx_core"
    ) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_NON_STORY_CARD",
        message: `취재 맥락 없는 단일 실거래·통계 원장·금리 산식 행("${card.eventId}")은 독립 스토리 카드로 발행할 수 없으며 권역 데이터 전광판(Market Data Strip)으로만 제공해야 합니다.`,
        location: `${card.id}.eventId`,
      });
    }
    checkMetricNounFidelity(card.headline.text, `${card.id}.headline`, fullPackMetricCorpus, cardFindings);
    checkMetricNounFidelity(card.zoneA.text, `${card.id}.zoneA`, fullPackMetricCorpus, cardFindings);
    card.kpiItems.forEach((k, ki) => {
      checkMetricNounFidelity(k.text, `${card.id}.kpiItems[${ki}]`, fullPackMetricCorpus, cardFindings);
    });
    if (AI_ABSTRACT_HEADLINE_ENDING_RE.test(card.headline.text.trim())) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_AI_ABSTRACT_HEADLINE_ENDING",
        message: `카드 제목("${card.headline.text}")이 추상 명사구(간극/대조/시험/변수/현장 검증 등)로 끝납니다. 숫자와 구체적 손익 결과로 종결하세요.`,
        location: `${card.id}.headline`,
      });
    }
    const proseBlob = `${card.zoneA.text} ${card.zoneB.text}`;
    if (INLINE_MEDIA_OR_REPORTED_PASSIVE_RE.test(proseBlob)) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_INLINE_MEDIA_OR_REPORTED_PASSIVE",
        message: `본문에 '~보도됐습니다' 전달투 또는 언론사명 직접 언급이 포함됐습니다. 사건·숫자를 첫 문장 주어로 바로 서술하세요(출처는 하단 sourceRefs에 자동 표기됨).`,
        location: `${card.id}.zoneA`,
      });
    }
    if (SELF_NEGATING_DISCLAIMER_RE.test(proseBlob)) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_SELF_NEGATING_DISCLAIMER",
        message: `상업용 빌딩과 무관함을 스스로 인정하는 변명 문구('별개입니다/적용할 수 없습니다/일반화할 수는 없지만')가 감지됐습니다. 해당 카드를 제거하거나 상업용 빌딩 직결 사실만 서술하세요.`,
        location: `${card.id}.zoneA`,
      });
    }
    const offTopicHit = `${card.headline.text} ${proseBlob} ${card.kpiItems.map((k) => k.text).join(" ")}`.match(
      PUBLISHED_COPY_OFF_TOPIC_LEAK_RE,
    );
    if (offTopicHit) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_OFF_TOPIC_COPY_LEAK",
        message: `본문에 한국 상업용 빌딩과 직접 관련이 없는 오프토픽 키워드("${offTopicHit[0]}")가 유입됐습니다. 해당 구절을 제거하고 국내 빌딩·임대차·조달금리 사실만 서술하세요.`,
        location: `${card.id}.zoneA`,
      });
    }
    if (BOILERPLATE_CAN_REFLECT_RE.test(card.zoneB.text.trim())) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_BOILERPLATE_CAN_REFLECT",
        message: `포인트(zoneB)가 만능 상투어('~에 반영할 수 있습니다')로 끝납니다. 임대차표·대출 제안서에서 바로 확인할 구체적 행동이나 질문 1문장으로 교체하세요.`,
        location: `${card.id}.zoneB`,
      });
    }
    checkUnanchoredPercent(card.headline.text, `${card.id}.headline`, cardFindings);
    checkUnanchoredPercent(card.zoneA.text, `${card.id}.zoneA`, cardFindings);
    checkLexicalAndSpacing(card.headline.text, `${card.id}.headline`, true, cardFindings);
    checkLexicalAndSpacing(card.zoneA.text, `${card.id}.zoneA`, false, cardFindings);
    checkLexicalAndSpacing(card.zoneB.text, `${card.id}.zoneB`, false, cardFindings);
    checkKoreanMoneyFormat(card.headline.text, `${card.id}.headline`, cardFindings);
    checkKoreanMoneyFormat(card.zoneA.text, `${card.id}.zoneA`, cardFindings);
    checkKoreanMoneyFormat(card.zoneB.text, `${card.id}.zoneB`, cardFindings);
    checkRoboticProse(card.zoneA.text, `${card.id}.zoneA`, true, cardFindings);
    checkRoboticProse(card.zoneB.text, `${card.id}.zoneB`, false, cardFindings);
    card.kpiItems.forEach((k, ki) => {
      checkKoreanMoneyFormat(k.text, `${card.id}.kpiItems[${ki}]`, cardFindings);
    });

    const cardBlob = `${card.headline.text} ${card.zoneA.text} ${card.zoneB.text}`;
    if (
      COMMERCIAL_SEPARATE_SUM_RE.test(cardBlob) &&
      RESIDENTIAL_CRET_RE.test(cardBlob) &&
      !SEPARATION_EXPLAIN_RE.test(cardBlob)
    ) {
      cardFindings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_RULE93_TAX_AND_PERIOD_HONESTY",
        message: "주택분 종부세 기준(1주택·다주택·9/12억 공시가격)과 상업용 별도합산(80억 공제)을 구분 없이 혼용했습니다.",
        location: card.id,
      });
    }

    cardStatuses[card.id] = worstSeverity(cardFindings);
    findings.push(...cardFindings);
  }

  // 6) Cross-slot salient stat echo guard (G11_CROSS_SLOT_STAT_ECHO)
  const slotEntries: Array<{ slot: string; kind: "cover" | "briefing" | "card_headline" | "card_body"; text: string }> = [
    { slot: "draft.cover.title", kind: "cover", text: coverTitle },
    ...draft.briefing.map((b, idx) => ({
      slot: `draft.briefing[${idx}]`,
      kind: "briefing" as const,
      text: b.text,
    })),
    ...draft.cards.map((c) => ({
      slot: `${c.id}.headline`,
      kind: "card_headline" as const,
      text: c.headline.text,
    })),
    ...draft.cards.map((c) => ({
      slot: `${c.id}.zoneA`,
      kind: "card_body" as const,
      text: c.zoneA.text,
    })),
  ];
  const statSlots = new Map<string, Array<{ slot: string; kind: string }>>();
  for (const entry of slotEntries) {
    for (const tok of extractSalientStatTokens(entry.text)) {
      const list = statSlots.get(tok) ?? [];
      list.push({ slot: entry.slot, kind: entry.kind });
      statSlots.set(tok, list);
    }
  }
  for (const [tok, hits] of statSlots.entries()) {
    const kinds = new Set(hits.map((h) => h.kind));
    if (hits.length >= 4) {
      findings.push({
        gate: "G11",
        severity: "BLOCK",
        code: "G11_CROSS_SLOT_STAT_ECHO",
        message: `동일 수치("${tok}")가 ${hits.length}개 슬롯(${hits.map((h) => h.slot).join(", ")})에서 반복됐습니다. 브리핑·표지의 중복 수치를 협상·대환·실사 판단 기준으로 교체하세요.`,
        location: "draft.briefing",
      });
    } else if (
      hits.length === 3 &&
      kinds.has("cover") &&
      kinds.has("briefing") &&
      kinds.has("card_headline")
    ) {
      findings.push({
        gate: "G11",
        severity: "REVIEW",
        code: "G11_CROSS_SLOT_STAT_ECHO",
        message: `동일 수치("${tok}")가 표지·브리핑·카드 제목 3곳에 모두 반복됐습니다. 브리핑에서는 해석·행동 기준으로 풀어 쓰는 편이 좋습니다.`,
        location: "draft.briefing",
      });
    }
  }

  // 7) Gate G12 (시점 경계 · 금리 기준월 선후 · 거짓 권역 포장 · 심의 단계 과장 차단)
  if (pack.facts.length > 0) {
    const g12 = evaluateGateG12(draft, pack);
    findings.push(...g12.findings);
    for (const [cid, sev] of Object.entries(g12.cardStatuses)) {
      const prev = cardStatuses[cid] ?? "PASS";
      cardStatuses[cid] = worstSeverity([
        { gate: "G11", severity: prev, code: "", message: "" },
        { gate: "G11", severity: sev, code: "", message: "" },
      ]);
    }
  }

  return {
    status: worstSeverity(findings),
    blockCount: findings.filter((f) => f.severity === "BLOCK").length,
    reviewCount: findings.filter((f) => f.severity === "REVIEW").length,
    findings,
    cardStatuses,
  };
}
