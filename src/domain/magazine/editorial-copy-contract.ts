/**
 * @file src/domain/magazine/editorial-copy-contract.ts
 * @description 부동산 뉴스(매거진) 구성 및 요소별 카피 상용화 결정론적 오라클 (`R1-NL-COPY-01` ~ `R1-NL-COPY-08`).
 *
 * 설계 원칙:
 *  1. LLM 심판 비용 $0 — 한국어 형태·어절·구조·용어·브릿지 정합성을 100% 결정론적으로 채점한다.
 *  2. 클라이언트·서버 공용 순수 모듈 — Node 전용 의존성이 없어 스튜디오 실시간 미리보기·발행 게이트·골든 스위트에서 동일하게 동작한다.
 *  3. 이중 행위자(독자 눈높이 × 중개인 비즈니스 요구) 계약:
 *     - 독자 눈높이: 3초 헤드라인 훅, 전문용어 무장벽(일반판 한글 우선 병기 / 간편판 영문 약어 0건), 카드별 내 자산 실익(So-What), 모바일 첫 60자 완결 훅.
 *     - 중개인 요구: 기조·문체 변별력, 무근거 수치 제거 시에도 공허 상투어 배제, 시장 스토리↔추천 매물 자연스러운 자문형 브릿지 연결.
 */

import {
  charLength,
  compressKoreanTitle,
  isDanglingKoreanWord,
  parseMarketBriefingBullets,
  splitKoreanSentences,
} from './issue-clustering';
import { resolveNewsChannel } from './news-channels';

/**
 * `magazine-taskflow.ts`의 `FORBIDDEN_SOLICITATION_PHRASES`와 1:1 동등한 순수 상수
 * (`llm-guard` → `env.ts` 런타임 의존 없이 브라우저·오프라인 CLI에서 즉시 동작하며, 골든 테스트에서 동치 검증).
 */
export const EDITORIAL_FORBIDDEN_SOLICITATION_PHRASES = [
  '100% 보장',
  '원금 보장',
  '수익 보장',
  '확정 수익',
  '무조건 상승',
  '반드시 오릅니다',
  '즉시 매수 권유',
  '절대 손해',
] as const;

export type EditorialCopyRuleId =
  | 'R1-NL-COPY-01'
  | 'R1-NL-COPY-02'
  | 'R1-NL-COPY-03'
  | 'R1-NL-COPY-04'
  | 'R1-NL-COPY-05'
  | 'R1-NL-COPY-06'
  | 'R1-NL-COPY-07'
  | 'R1-NL-COPY-08';

export type NewsletterCopyFormatMode = 'standard' | 'simple';

export type NewsletterCopySlotId =
  | 'headline'
  | 'briefing'
  | 'unit_issue_brief'
  | 'terminology'
  | 'channel_portfolio'
  | 'chart_note'
  | 'deal_bridge'
  | 'mobile_hook_60';

export interface EditorialCopyRuleVerdict {
  ruleId: EditorialCopyRuleId;
  slot: NewsletterCopySlotId;
  applicable: boolean;
  passed: boolean;
  /** 0.0 ~ 1.0 */
  score: number;
  reasonKo: string;
  remediationHintKo: string | null;
}

export interface NewsletterEditorialCraftReport {
  /** 0 ~ 100 (적용 가능한 규칙 평균 * 100) */
  craftScore: number;
  passedAllApplicable: boolean;
  formatMode: NewsletterCopyFormatMode;
  ruleVerdicts: EditorialCopyRuleVerdict[];
  craftAdvisories: string[];
  unglossedJargonTerms: string[];
  hollowPhrasesDetected: string[];
  titleBriefMaxJaccard: number;
  issueSoWhatCoverage: number;
  channelMaxShareCount: number;
  chartTitleMaxJaccard: number;
  unbridgedDealCount: number;
  mobileLead60Hook: string;
  mobileLead60HookValid: boolean;
}

export interface EvaluateEditorialCraftOptions {
  cadence?: string | null;
  formatMode?: NewsletterCopyFormatMode;
  preferredChannelsCount?: number;
  toneStance?: 'positive' | 'neutral' | 'negative' | null;
  renderedKakaoSummary?: string | null;
  renderedEmailPreheader?: string | null;
}

interface StandardGlossRule {
  id: string;
  /** 영문 약어 매칭 정규식 */
  termRe: RegExp;
  /** 이미 한글 풀이가 본문 내에 존재하는지 확인하는 정규식 */
  alreadyGlossedRe: RegExp;
  /** 첫 등장 치환 함수 */
  replaceFirst: (text: string) => string;
}

const STANDARD_CRE_GLOSS_RULES: readonly StandardGlossRule[] = [
  {
    id: 'Cap Rate',
    termRe: /\bCap\s*Rate\b/i,
    alreadyGlossedRe: /(?:임대수익률|환원율)\s*\(\s*Cap\s*Rate\s*\)/i,
    replaceFirst: (s) => s.replace(/\bCap\s*Rate\b/i, '연 임대수익률(Cap Rate)'),
  },
  {
    id: 'NOI',
    termRe: /\bNOI\b/,
    alreadyGlossedRe: /(?:순영업소득|순임대수입)\s*\(\s*NOI\s*\)/,
    replaceFirst: (s) => s.replace(/\bNOI\b/, '순영업소득(NOI)'),
  },
  {
    id: 'LTV',
    termRe: /\bLTV\b/,
    alreadyGlossedRe: /(?:담보인정비율|대출한도비율)\s*\(\s*LTV\s*\)/,
    replaceFirst: (s) => s.replace(/\bLTV\b/, '담보인정비율(LTV)'),
  },
  {
    id: 'DSCR',
    termRe: /\bDSCR\b/,
    alreadyGlossedRe: /(?:부채상환비율|원리금상환비율|이자감당여력)\s*\(\s*DSCR\s*\)/,
    replaceFirst: (s) => s.replace(/\bDSCR\b/, '부채상환비율(DSCR)'),
  },
  {
    id: 'ROE',
    termRe: /\bROE\b/,
    alreadyGlossedRe: /(?:자기자본수익률|내\s*돈\s*대비\s*수익률)\s*\(\s*ROE\s*\)/,
    replaceFirst: (s) => s.replace(/\bROE\b/, '자기자본수익률(ROE)'),
  },
  {
    id: 'NPL',
    termRe: /\bNPL\b/,
    alreadyGlossedRe: /부실채권\s*\(\s*NPL\s*\)/,
    replaceFirst: (s) => s.replace(/\bNPL\b/, '부실채권(NPL)'),
  },
  {
    id: 'PF',
    termRe: /(?<![A-Za-z])PF(?![A-Za-z])/,
    alreadyGlossedRe: /(?:부동산\s*개발금융|프로젝트파이낸싱|개발\s*사업\s*대출)\s*\(\s*PF\s*\)/,
    replaceFirst: (s) => s.replace(/(?<![A-Za-z])PF(?![A-Za-z])/, '부동산 개발금융(PF)'),
  },
  {
    id: 'CapEx',
    termRe: /\bCapEx\b/i,
    alreadyGlossedRe: /(?:자본적\s*지출|시설\s*보수비|대수선비)\s*\(\s*CapEx\s*\)/i,
    replaceFirst: (s) => s.replace(/\bCapEx\b/i, '시설 보수비(CapEx)'),
  },
  {
    id: 'YoY',
    termRe: /\bYoY\b/i,
    alreadyGlossedRe: /전년\s*(?:동기\s*)?대비\s*\(\s*YoY\s*\)/i,
    replaceFirst: (s) => s.replace(/\bYoY\b/i, '전년 대비(YoY)'),
  },
  {
    id: 'QoQ',
    termRe: /\bQoQ\b/i,
    alreadyGlossedRe: /전분기\s*대비\s*\(\s*QoQ\s*\)/i,
    replaceFirst: (s) => s.replace(/\bQoQ\b/i, '전분기 대비(QoQ)'),
  },
  {
    id: 'bp',
    termRe: /(\d+(?:\.\d+)?)\s*bp\b/i,
    alreadyGlossedRe: /(?:\d+(?:\.\d+)?)\s*bp\s*\(\s*(?:베이시스포인트|0\.01%p|[\d.]+%p)/i,
    replaceFirst: (s) => s.replace(/(\d+(?:\.\d+)?)\s*bp\b/i, '$1bp(베이시스포인트)'),
  },
];

const SIMPLE_FORBIDDEN_ABBR_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Cap Rate', /\bCap\s*Rate\b/i],
  ['NOI', /\bNOI\b/],
  ['LTV', /\bLTV\b/],
  ['DSCR', /\bDSCR\b/],
  ['ROE', /\bROE\b/],
  ['NPL', /\bNPL\b/],
  ['PF', /(?<![A-Za-z])PF(?![A-Za-z])/],
  ['CapEx', /\bCapEx\b/i],
  ['OpEx', /\bOpEx\b/i],
  ['YoY', /\bYoY\b/i],
  ['QoQ', /\bQoQ\b/i],
  ['IRR', /\bIRR\b/],
  ['WALE', /\bWALE\b/],
  ['bp', /\b\d+(?:\.\d+)?\s*bp\b/i],
];

/**
 * 일반판(`standard`) 독자 눈높이 전문용어 첫 등장 한글 병기 포매터.
 * - 웹 · 이메일 · 카카오 알림톡 4대 전달 표면에서 동일한 한글 우선 병기를 보장한다.
 * - `seenTerms`를 전달하면 문서/에디션 전체에서 첫 등장 1회만 병기하여 괄호 피로도를 막는다.
 */
export function glossStandardReaderCopy(text: string, seenTerms?: Set<string>): string {
  if (typeof text !== 'string' || !text) return '';
  let out = text;
  for (const rule of STANDARD_CRE_GLOSS_RULES) {
    if (!rule.termRe.test(out)) continue;
    if (rule.alreadyGlossedRe.test(out)) {
      seenTerms?.add(rule.id);
      continue;
    }
    if (seenTerms?.has(rule.id)) continue;
    out = rule.replaceFirst(out);
    seenTerms?.add(rule.id);
  }
  return out;
}

/**
 * 독자 본문에 미해설 영문 금융·부동산 약어가 남아 있는지 탐지한다.
 * - `simple` (60대 건물주 간편판): 영문 금융·부동산 약어 노출 0건 강제.
 * - `standard` (일반판): 해당 약어의 한글 풀이 병기가 에디션 내 1회 이상 존재하는지 검사.
 */
export function detectUnglossedCreJargon(
  text: string,
  mode: NewsletterCopyFormatMode = 'standard',
): string[] {
  if (!text || typeof text !== 'string') return [];
  const found: string[] = [];

  if (mode === 'simple') {
    for (const [label, re] of SIMPLE_FORBIDDEN_ABBR_PATTERNS) {
      if (re.test(text)) found.push(label);
    }
    return found;
  }

  for (const rule of STANDARD_CRE_GLOSS_RULES) {
    if (rule.termRe.test(text) && !rule.alreadyGlossedRe.test(text)) {
      found.push(rule.id);
    }
  }
  return found;
}

const STOPWORD_SUFFIX_RE =
  /(?:입니다|합니다|됩니다|있습니다|없습니다|했습니다|됐습니다|나타났습니다|보입니다|이어집니다|이다|한다|된다|있다|없다|에서는|으로는|에서|으로|에게|까지|부터|보다|처럼|만큼|에는|은|는|이|가|을|를|의|에|와|과|로|도|만)$/;

/**
 * 한국어 문장에서 조사·어미를 벗겨 핵심 내용어 어절 토큰 집합을 추출한다.
 */
export function tokenizeKoreanContentWords(text: string): string[] {
  if (typeof text !== 'string' || !text.trim()) return [];
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s%]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens: string[] = [];
  for (const raw of cleaned.split(' ')) {
    const stemmed = raw.replace(STOPWORD_SUFFIX_RE, '').trim();
    if (charLength(stemmed) >= 2) {
      tokens.push(stemmed);
    }
  }
  return Array.from(new Set(tokens));
}

/**
 * 두 한국어 문장/제목 간 내용어 Jaccard 유사도 (0.0 ~ 1.0).
 */
export function computeKoreanTokenJaccard(a: string, b: string): number {
  const setA = new Set(tokenizeKoreanContentWords(a));
  const setB = new Set(tokenizeKoreanContentWords(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? Number((intersection / union).toFixed(4)) : 0;
}

/**
 * 모바일 알림톡 요약부 및 이메일 프리헤더용 첫 60자 완결 훅 생성기 (`R1-NL-COPY-08`).
 * - 말줄임표(`…`, `...`) 및 문미 매달린 조사/관형어를 원천 배제한다.
 * - `[핵심 주제/권역 — 첫 핵심 팩트]`를 최대 `maxChars`(기본 58자) 이내 완결 구절로 압축한다.
 */
export function buildMobileLead60CharHook(input: {
  headline?: unknown;
  briefing?: unknown;
  marketTemp?: unknown;
  mode?: NewsletterCopyFormatMode;
  maxChars?: number;
}): string {
  const maxChars = Math.min(60, Math.max(24, input.maxChars ?? 58));
  const mode = input.mode ?? 'standard';
  const rawHeadline = typeof input.headline === 'string' ? input.headline.trim() : '';
  const rawBriefing = typeof input.briefing === 'string' ? input.briefing.trim() : '';

  const parsedBullets = parseMarketBriefingBullets(rawBriefing);
  const firstBriefingClause =
    parsedBullets.items[0] ??
    splitKoreanSentences(rawBriefing.replace(/^[•·▪▸\-*]\s+/gm, ''))[0] ??
    '';

  const applyGloss = (s: string) => (mode === 'simple' ? s : glossStandardReaderCopy(s));

  const cleanSource = applyGloss(firstBriefingClause || rawHeadline)
    .replace(/^[•·▪▸\-*]\s*/, '')
    .replace(/(?:\.{3}|…)+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanSource) return '';
  if (charLength(cleanSource) <= maxChars) {
    const cleanedTail = cleanSource.replace(/[,·:：\-–—]+$/, '').trim();
    const lastWord = cleanedTail.split(/\s+/).pop() ?? '';
    if (!lastWord || !isDanglingKoreanWord(lastWord)) {
      return cleanedTail;
    }
  }

  return compressKoreanTitle(cleanSource.replace(/[.!?。]+$/, ''), maxChars);
}

// ── R1-NL-COPY 세부 어휘 사전 ────────────────────────────────────────

const HEADLINE_CRE_ANCHOR_RE =
  /(?:강남|서초|송파|성수|마포|용산|여의도|종로|중구|판교|분당|수도권|서울|역세권|핵심지|상권|빌딩|오피스|근생|상가|사옥|수익형|꼬마빌딩|리테일|금리|대출|공실|임대|수익률|실거래|매매|세무|절세|상속|증여|재건축|리모델링|신축|용적률|경매|시장|자산)/;

const HOLLOW_FALLBACK_PHRASES = [
  '시장 평균 범위',
  '합리적 수준',
  '전반적인 시장 흐름',
  '다각적인 검토가 필요',
  '신중한 접근이 요구',
  '면밀한 검토가 필요',
] as const;

const CLICHE_PHRASES = [
  '현장 확인',
  '면밀한 검토',
  '신중한 검토',
  '안정적인 흐름',
  '꾸준히 이어지고',
] as const;

const BRIEFING_OBSERVATION_RE =
  /(?:문의|거래|수요|흐름|분위기|시장|매수|매도|임차|온도|회복|관망|선별|유입|체감|동결|완화|강세|약세|보합)/;

const BRIEFING_FACT_OR_ANCHOR_RE =
  /(?:\d+(?:\.\d+)?\s*(?:%|%p|bp|억|만|건|호선|평|㎡|년|개월|주|분기)|실거래|공실률|임대료|수익률|기준금리|금통위|국토부|한국은행|통계|지표|우량\s*임차|역세권|대수선)/;

const BRIEFING_ACTION_OR_TAKEAWAY_RE =
  /(?:점검|확인|비교|선별|유리|중요|필요|전략|핵심|주목|방어|관리|대비|체크|살펴|고려|권장|추천\s*매물|소개합니다|정리했습니다)/;

const READER_SO_WHAT_RE =
  /(?:임대료|월세|보증금|수익률|순수익|순영업소득|현금흐름|공실|세입자|임차인|우량\s*임차|대출|이자|한도|금리|세금|절세|취득세|양도세|상속|증여|감정평가|수선|리모델링|신축|용적률|가치|매매가|호가|실수요|사옥|보유|매수|매각|운용|관리비|부담|여력|방어|유리|안전|주의|필수|점검|확인|비교|챙기)/;

const CHART_INTERPRETATION_RE =
  /(?:대비|전월|전분기|전년|상승|하락|보합|동결|완화|확대|축소|방어|회복|둔화|선별|격차|흐름|추이|유지|수준|부담|여력|%p|bp)/;

const SPEC_ONLY_DEAL_COMMENT_RE =
  /^(?:대지|연면적|전용|지상|지하|층수|용도지역|준공|주차|\d|\s|\/|·|,|㎡|평|층|-)+$/;

const AGGRESSIVE_BULL_DEAL_HYPE_RE =
  /(?:공격적\s*추격|단기\s*시세차익\s*기대|빠른\s*호가\s*상승\s*돌파|레버리지\s*극대화)/;

const EXPLICIT_LOT_LEAK_RE = /\b\d{1,4}-\d{1,4}(?:번지)?\b/;

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function collectEditionDeals(content: Record<string, unknown>): Array<Record<string, unknown>> {
  for (const key of ['featured_deals', 'featuredDeals', 'dealHighlights'] as const) {
    if (Array.isArray(content[key]) && (content[key] as unknown[]).length > 0) {
      return (content[key] as unknown[]).map(asRecord).filter((r): r is Record<string, unknown> => r !== null);
    }
  }
  return [];
}

/**
 * 뉴스레터 에디션의 전체 구성 및 요소별 카피 상용화 품질을 8대 규칙(`R1-NL-COPY-01~08`)으로 채점한다.
 */
export function evaluateNewsletterEditorialCraft(
  content: Record<string, unknown>,
  opts: EvaluateEditorialCraftOptions = {},
): NewsletterEditorialCraftReport {
  const safe = asRecord(content) ?? {};
  const formatMode: NewsletterCopyFormatMode =
    opts.formatMode ?? (safe.format === 'simple' ? 'simple' : 'standard');

  const headline = asStr(safe.headline);
  const subheadline = asStr(safe.subheadline);
  const briefing = asStr(safe.briefing ?? safe.ai_briefing ?? safe.summary);
  const marketTemp = asStr(safe.market_temp ?? safe.marketTemp);
  const unitIssues = Array.isArray(safe.unitIssues)
    ? safe.unitIssues.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
    : [];
  const topNews = Array.isArray(safe.topNews)
    ? safe.topNews.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
    : [];
  const monthlyCharts = Array.isArray(safe.monthlyCharts)
    ? safe.monthlyCharts.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
    : [];
  const deals = collectEditionDeals(safe);

  const ruleVerdicts: EditorialCopyRuleVerdict[] = [];
  const craftAdvisories: string[] = [];

  // ── R1-NL-COPY-01: 커버 헤드라인 훅 & 도메인 앵커 완결성 ──
  {
    const len = charLength(headline);
    const lastWord = headline.split(/\s+/).pop() ?? '';
    const hasEllipsis = /(?:\.{3}|…)\s*$/.test(headline);
    const dangling = Boolean(lastWord && isDanglingKoreanWord(lastWord));
    const hasAnchor = HEADLINE_CRE_ANCHOR_RE.test(`${headline} ${subheadline}`);
    const passed = len >= 8 && len <= 56 && !hasEllipsis && !dangling && hasAnchor;

    const reasonKo = !headline
      ? '커버 헤드라인이 비어 있습니다.'
      : hasEllipsis || dangling
        ? `헤드라인("${headline}") 문미가 미완결이거나 말줄임표로 끊겼습니다.`
        : !hasAnchor
          ? `헤드라인("${headline}")에 권역·자산·시장 주제 앵커가 부족합니다.`
          : len < 8 || len > 56
            ? `헤드라인 길이(${len}자)가 권장 스캔 범위(8~56자)를 벗어났습니다.`
            : `권역·주제 앵커를 갖춘 완결형 헤드라인(${len}자)입니다.`;

    if (!passed) craftAdvisories.push(`[R1-NL-COPY-01] ${reasonKo}`);
    ruleVerdicts.push({
      ruleId: 'R1-NL-COPY-01',
      slot: 'headline',
      applicable: true,
      passed,
      score: passed ? 1 : headline && !hasEllipsis && !dangling ? 0.5 : 0,
      reasonKo,
      remediationHintKo: passed
        ? null
        : '헤드라인을 12~42자 내외로 [권역/자산 + 핵심 변화]가 한눈에 보이도록 완결 어절로 다듬으세요.',
    });
  }

  // ── R1-NL-COPY-02: 3줄 브리핑 논리 아크 & 공허 상투구 차단 ──
  const hollowPhrasesDetected: string[] = [];
  {
    for (const phrase of HOLLOW_FALLBACK_PHRASES) {
      if (briefing.includes(phrase)) {
        hollowPhrasesDetected.push(phrase);
      }
    }
    let repeatedCliche: string | null = null;
    for (const cliche of CLICHE_PHRASES) {
      const count = briefing.split(cliche).length - 1;
      if (count >= 3) {
        repeatedCliche = `${cliche}(${count}회)`;
        break;
      }
    }

    const parsedBullets = parseMarketBriefingBullets(briefing);
    const lines =
      parsedBullets.items.length > 0
        ? parsedBullets.items
        : briefing
            .split(/\n+/)
            .flatMap((p) => splitKoreanSentences(p))
            .filter(Boolean);

    const hollowOnlyLine = lines.some(
      (line) =>
        HOLLOW_FALLBACK_PHRASES.some((p) => line.includes(p)) &&
        !/\d/.test(line) &&
        charLength(line) < 38,
    );

    const hasObs = BRIEFING_OBSERVATION_RE.test(briefing);
    const hasAnchor = BRIEFING_FACT_OR_ANCHOR_RE.test(briefing);
    const hasAction = BRIEFING_ACTION_OR_TAKEAWAY_RE.test(briefing);
    const arcCount = [hasObs, hasAnchor, hasAction].filter(Boolean).length;

    const passed =
      charLength(briefing) >= 24 &&
      hollowPhrasesDetected.length <= 1 &&
      !hollowOnlyLine &&
      !repeatedCliche &&
      arcCount >= 2;

    const reasonKo = !briefing
      ? '시장 브리핑 본문이 비어 있습니다.'
      : hollowOnlyLine || hollowPhrasesDetected.length > 1
        ? `브리핑에 구체적 근거 대신 공허한 치환 상투구(${hollowPhrasesDetected.join(', ')})가 노출되었습니다.`
        : repeatedCliche
          ? `브리핑에 동일 상투구(${repeatedCliche})가 과도하게 반복되었습니다.`
          : arcCount < 2
            ? '브리핑에 [현장 흐름 → 근거 지표 → 점검 기준] 논리 전개가 부족합니다.'
            : '시장 브리핑이 현장 흐름·근거·점검 포인트를 균형 있게 담고 있습니다.';

    if (!passed) craftAdvisories.push(`[R1-NL-COPY-02] ${reasonKo}`);
    ruleVerdicts.push({
      ruleId: 'R1-NL-COPY-02',
      slot: 'briefing',
      applicable: true,
      passed,
      score: passed ? 1 : arcCount >= 2 && !hollowOnlyLine ? 0.6 : 0.2,
      reasonKo,
      remediationHintKo: passed
        ? null
        : '시장 평균 범위·합리적 수준 같은 빈말을 걷어내고 1행 현장 흐름, 2행 출처 지표, 3행 매수·보유 점검 기준으로 구성하세요.',
    });
  }

  // ── R1-NL-COPY-03: 단위 이슈 카드 [팩트 + 독자 실익(So-What)] 크래프트 ──
  let titleBriefMaxJaccard = 0;
  let issueSoWhatCoverage = 1;
  {
    const issueCards = unitIssues.length > 0 ? unitIssues : topNews;
    const cardsWithBrief = issueCards.filter((c) =>
      Boolean(asStr(c.brief ?? c.cardBrief ?? c.summary ?? c.whyMatters)),
    );
    const applicable = cardsWithBrief.length > 0;

    if (!applicable) {
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-03',
        slot: 'unit_issue_brief',
        applicable: false,
        passed: true,
        score: 1,
        reasonKo: '단위 이슈 해설 카드가 없는 포맷입니다(적용 제외).',
        remediationHintKo: null,
      });
    } else {
      let soWhatHits = 0;
      for (const card of cardsWithBrief) {
        const cardTitle = asStr(card.title ?? card.cardTitle);
        const cardBrief = asStr(card.brief ?? card.cardBrief ?? card.summary);
        const cardWhy = asStr(card.whyMatters ?? card.brokerImplication);
        const combinedBrief = `${cardBrief} ${cardWhy}`.trim();

        if (cardTitle && cardBrief) {
          const jac = computeKoreanTokenJaccard(cardTitle, cardBrief);
          if (jac > titleBriefMaxJaccard) titleBriefMaxJaccard = jac;
        }
        if (READER_SO_WHAT_RE.test(combinedBrief)) {
          soWhatHits += 1;
        }
      }
      issueSoWhatCoverage = Number((soWhatHits / cardsWithBrief.length).toFixed(4));
      const minCoverage = cardsWithBrief.length >= 5 ? 0.8 : 0.66;
      const passed = titleBriefMaxJaccard <= 0.68 && issueSoWhatCoverage >= minCoverage;

      const reasonKo =
        titleBriefMaxJaccard > 0.68
          ? `이슈 카드 본문이 제목을 거의 그대로 반복(어절 중복도 ${(titleBriefMaxJaccard * 100).toFixed(0)}%)하고 있습니다.`
          : issueSoWhatCoverage < minCoverage
            ? `이슈 카드 중 독자 실익(임대료·대출·세금·공실 시사점) 포함 비율(${(issueSoWhatCoverage * 100).toFixed(0)}%)이 기준(${Math.round(minCoverage * 100)}%) 미만입니다.`
            : `이슈 카드 ${cardsWithBrief.length}건이 제목 비반복 및 독자 실익(So-What ${(issueSoWhatCoverage * 100).toFixed(0)}%) 기준을 충족합니다.`;

      if (!passed) craftAdvisories.push(`[R1-NL-COPY-03] ${reasonKo}`);
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-03',
        slot: 'unit_issue_brief',
        applicable: true,
        passed,
        score: passed ? 1 : Math.max(0.25, Number((issueSoWhatCoverage * 0.7).toFixed(2))),
        reasonKo,
        remediationHintKo: passed
          ? null
          : '각 이슈 카드를 [1문장 핵심 뉴스 팩트] + [2문장 건물주·매수자의 임대료·대출·세금·공실 실익]으로 구성하세요.',
      });
    }
  }

  // ── R1-NL-COPY-04: 독자 눈높이 전문용어 무장벽 (`standard` 병기 / `simple` 영문 약어 0건) ──
  let unglossedJargonTerms: string[] = [];
  {
    const readerVisibleSegments: string[] = [headline, subheadline, briefing];
    for (const issue of unitIssues) {
      readerVisibleSegments.push(
        asStr(issue.title ?? issue.cardTitle),
        asStr(issue.brief ?? issue.cardBrief ?? issue.summary),
      );
    }
    for (const chart of monthlyCharts) {
      readerVisibleSegments.push(
        asStr(chart.title),
        asStr(chart.brokerNote ?? chart.buyerImplication ?? chart.summary),
      );
    }
    for (const deal of deals) {
      readerVisibleSegments.push(
        asStr(deal.title),
        asStr(deal.investmentPoint ?? deal.comment ?? deal.brokerComment),
      );
    }

    const combinedVisible = readerVisibleSegments.filter(Boolean).join('\n');
    unglossedJargonTerms = detectUnglossedCreJargon(combinedVisible, formatMode);
    const passed = unglossedJargonTerms.length === 0;

    const reasonKo = passed
      ? formatMode === 'simple'
        ? '간편판 독자 본문에 영문 금융·부동산 약어 노출이 0건입니다.'
        : '일반판 본문의 모든 전문용어가 독자 눈높이에 맞게 한글 병기되었습니다.'
      : formatMode === 'simple'
        ? `60대 건물주 간편판에 영문 약어(${unglossedJargonTerms.join(', ')})가 그대로 노출되었습니다.`
        : `일반판 본문에 한글 풀이 없는 전문 약어(${unglossedJargonTerms.join(', ')})가 노출되었습니다.`;

    if (!passed) craftAdvisories.push(`[R1-NL-COPY-04] ${reasonKo}`);
    ruleVerdicts.push({
      ruleId: 'R1-NL-COPY-04',
      slot: 'terminology',
      applicable: true,
      passed,
      score: passed ? 1 : Math.max(0, 1 - unglossedJargonTerms.length * 0.35),
      reasonKo,
      remediationHintKo: passed
        ? null
        : formatMode === 'simple'
          ? '간편판에서는 humanizeBuyerCopy를 통해 영문 약어를 100% 일상 한국어로 풀어쓰세요.'
          : '일반판에서는 첫 등장 시 "연 임대수익률(Cap Rate)", "순영업소득(NOI)"처럼 한글을 먼저 병기하세요.',
    });
  }

  // ── R1-NL-COPY-05: 5대 이슈 채널·주제 포트폴리오 다양성 ──
  let channelMaxShareCount = 0;
  {
    const applicable = unitIssues.length >= 4 && (opts.preferredChannelsCount ?? 5) >= 3;
    if (!applicable) {
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-05',
        slot: 'channel_portfolio',
        applicable: false,
        passed: true,
        score: 1,
        reasonKo: '소수 채널 지정 또는 간편 3카드 구성으로 채널 편중 검사를 생략합니다.',
        remediationHintKo: null,
      });
    } else {
      const counts = new Map<string, number>();
      const normTitles = new Set<string>();
      let duplicateTitleCount = 0;
      for (const issue of unitIssues) {
        const ch = resolveNewsChannel(issue as Parameters<typeof resolveNewsChannel>[0]);
        const next = (counts.get(ch) ?? 0) + 1;
        counts.set(ch, next);
        if (next > channelMaxShareCount) channelMaxShareCount = next;

        const tKey = asStr(issue.title ?? issue.cardTitle).replace(/[\s·,.'"`]/g, '');
        if (tKey) {
          if (normTitles.has(tKey)) duplicateTitleCount += 1;
          normTitles.add(tKey);
        }
      }

      const passed = channelMaxShareCount <= 2 && duplicateTitleCount === 0;
      const reasonKo =
        duplicateTitleCount > 0
          ? `단위 이슈 카드에 중복된 제목이 ${duplicateTitleCount}건 있습니다.`
          : channelMaxShareCount > 2
            ? `단위 이슈 5장 중 특정 채널이 ${channelMaxShareCount}장을 독점해 시사 균형이 깨졌습니다.`
            : `단위 이슈 ${unitIssues.length}장이 단일 채널 편중(최대 ${channelMaxShareCount}장) 없이 균형 배치되었습니다.`;

      if (!passed) craftAdvisories.push(`[R1-NL-COPY-05] ${reasonKo}`);
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-05',
        slot: 'channel_portfolio',
        applicable: true,
        passed,
        score: passed ? 1 : 0.4,
        reasonKo,
        remediationHintKo: passed
          ? null
          : '부동산·금리·상권·세무·라이프 등 최소 3개 이상의 채널이 골고루 실리도록 단일 채널 상한(2장)을 적용하세요.',
      });
    }
  }

  // ── R1-NL-COPY-06: 월간 통계 차트 brokerNote/buyerImplication 비(非)동어반복 및 증감 해석력 ──
  let chartTitleMaxJaccard = 0;
  {
    const chartsWithNote = monthlyCharts.filter((c) =>
      Boolean(asStr(c.brokerNote ?? c.buyerImplication ?? c.summary ?? c.commentary ?? c.deltaText)),
    );
    const applicable = chartsWithNote.length > 0;
    if (!applicable) {
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-06',
        slot: 'chart_note',
        applicable: false,
        passed: true,
        score: 1,
        reasonKo: '통계 차트 해설 슬롯이 없는 호입니다(적용 제외).',
        remediationHintKo: null,
      });
    } else {
      let allInterpreted = true;
      for (const chart of chartsWithNote) {
        const cTitle = asStr(chart.title);
        const cNote = asStr(
          chart.brokerNote ?? chart.buyerImplication ?? chart.summary ?? chart.commentary ?? chart.deltaText,
        );
        const jac = computeKoreanTokenJaccard(cTitle, cNote);
        if (jac > chartTitleMaxJaccard) chartTitleMaxJaccard = jac;
        if (!CHART_INTERPRETATION_RE.test(cNote)) {
          allInterpreted = false;
        }
      }
      const passed = chartTitleMaxJaccard <= 0.6 && allInterpreted;
      const reasonKo =
        chartTitleMaxJaccard > 0.6
          ? `통계 차트 해설이 차트 제목을 동어반복(중복도 ${(chartTitleMaxJaccard * 100).toFixed(0)}%)하고 있습니다.`
          : !allInterpreted
            ? '통계 차트 해설에 증감·비교·시사점 해석 어휘가 빠져 있습니다.'
            : '모든 통계 차트 해설이 제목 반복 없이 증감 방향과 현장 의미를 해석하고 있습니다.';

      if (!passed) craftAdvisories.push(`[R1-NL-COPY-06] ${reasonKo}`);
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-06',
        slot: 'chart_note',
        applicable: true,
        passed,
        score: passed ? 1 : 0.4,
        reasonKo,
        remediationHintKo: passed
          ? null
          : '차트 노트에는 차트 제목을 다시 적지 말고 전월 대비 흐름·권역 격차·매수/보유 시사점을 1문장으로 적으세요.',
      });
    }
  }

  // ── R1-NL-COPY-07: 시장 스토리 ↔ 추천 매물 브릿지 정합성 & 프라이버시 ──
  let unbridgedDealCount = 0;
  {
    const applicable = deals.length > 0;
    if (!applicable) {
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-07',
        slot: 'deal_bridge',
        applicable: false,
        passed: true,
        score: 1,
        reasonKo: '추천 매물이 포함되지 않은 정보 전용 호입니다(적용 제외).',
        remediationHintKo: null,
      });
    } else {
      const isCautiousEdition =
        opts.toneStance === 'negative' ||
        marketTemp === '관망' ||
        marketTemp === '조정 대기' ||
        marketTemp === '위기 경계';

      let solicitationLeak = false;
      let lotLeak = false;
      let stanceClash = false;

      for (const deal of deals) {
        const comment = asStr(
          deal.investmentPoint ?? deal.comment ?? deal.brokerComment ?? deal.summary,
        );
        const addr = asStr(deal.address ?? deal.location);

        if (!comment || charLength(comment) < 10 || SPEC_ONLY_DEAL_COMMENT_RE.test(comment)) {
          unbridgedDealCount += 1;
        }
        if (EDITORIAL_FORBIDDEN_SOLICITATION_PHRASES.some((p) => comment.includes(p))) {
          solicitationLeak = true;
        }
        if (EXPLICIT_LOT_LEAK_RE.test(addr) || EXPLICIT_LOT_LEAK_RE.test(comment)) {
          lotLeak = true;
        }
        if (isCautiousEdition && AGGRESSIVE_BULL_DEAL_HYPE_RE.test(comment)) {
          stanceClash = true;
        }
      }

      const passed =
        unbridgedDealCount === 0 && !solicitationLeak && !lotLeak && !stanceClash;

      const reasonKo = solicitationLeak
        ? '추천 매물 브릿지 코멘트에 노골적 투자 권유 금칙어가 포함되었습니다.'
        : lotLeak
          ? '추천 매물 주소 또는 코멘트에 미마스킹 상세 번지가 노출되었습니다.'
          : stanceClash
            ? '보수·관망 기조의 시장 브리핑과 모순되는 공격적 추격 매수 문구가 매물 코멘트에 섞였습니다.'
            : unbridgedDealCount > 0
              ? `추천 매물 ${deals.length}건 중 ${unbridgedDealCount}건에 시장 맥락과 매물 강점을 잇는 자문형 브릿지 문장이 없습니다.`
              : `추천 매물 ${deals.length}건 모두 시장 기조와 정합되는 자문형 브릿지 코멘트 및 지번 마스킹을 갖추었습니다.`;

      if (!passed) craftAdvisories.push(`[R1-NL-COPY-07] ${reasonKo}`);
      ruleVerdicts.push({
        ruleId: 'R1-NL-COPY-07',
        slot: 'deal_bridge',
        applicable: true,
        passed,
        score: passed ? 1 : solicitationLeak || lotLeak ? 0 : 0.45,
        reasonKo,
        remediationHintKo: passed
          ? null
          : '매물 카드에는 면적·층수 나열 대신 이번 호 시장 흐름 속에서 이 건물의 입지·수익률·수선 상태가 왜 의미 있는지 1문장 브릿지를 연결하세요.',
      });
    }
  }

  // ── R1-NL-COPY-08: 모바일 알림톡·이메일 첫 60자 훅 완결성 ──
  const candidateHook =
    asStr(opts.renderedKakaoSummary) ||
    asStr(opts.renderedEmailPreheader).replace(/^\(광고\)\s*/, '').trim() ||
    buildMobileLead60CharHook({ headline, briefing, marketTemp, mode: formatMode });
  const lead60 = Array.from(candidateHook).slice(0, 60).join('').trim();
  let mobileLead60HookValid = false;
  {
    const len = charLength(lead60);
    const hasEllipsis = /(?:\.{3}|…)\s*$/.test(lead60);
    const lastWord = lead60.split(/\s+/).pop() ?? '';
    const dangling = Boolean(lastWord && isDanglingKoreanWord(lastWord));
    const hasTopic = HEADLINE_CRE_ANCHOR_RE.test(lead60);
    mobileLead60HookValid = len >= 10 && len <= 60 && !hasEllipsis && !dangling && hasTopic;

    const reasonKo = !lead60
      ? '모바일 미리보기 첫 60자 훅을 생성할 텍스트가 없습니다.'
      : hasEllipsis || dangling
        ? `모바일 첫 60자 훅("${lead60}")이 말줄임표 또는 매달린 조사("${lastWord}")로 끊겼습니다.`
        : !hasTopic
          ? `모바일 첫 60자 훅("${lead60}")에 권역·자산·시장 핵심 키워드가 없습니다.`
          : `모바일 첫 60자 훅(${len}자)이 절단 없이 권역·핵심 변화를 전달합니다.`;

    if (!mobileLead60HookValid) craftAdvisories.push(`[R1-NL-COPY-08] ${reasonKo}`);
    ruleVerdicts.push({
      ruleId: 'R1-NL-COPY-08',
      slot: 'mobile_hook_60',
      applicable: true,
      passed: mobileLead60HookValid,
      score: mobileLead60HookValid ? 1 : lead60 && !hasEllipsis ? 0.5 : 0,
      reasonKo,
      remediationHintKo: mobileLead60HookValid
        ? null
        : 'buildMobileLead60CharHook으로 알림톡 요약 및 이메일 프리헤더 첫 60자 안에 완결 구절이 오도록 배치하세요.',
    });
  }

  const applicableVerdicts = ruleVerdicts.filter((v) => v.applicable);
  const rawAvg =
    applicableVerdicts.length > 0
      ? applicableVerdicts.reduce((acc, v) => acc + v.score, 0) / applicableVerdicts.length
      : 1;
  const craftScore = Math.round(rawAvg * 100);
  const passedAllApplicable = applicableVerdicts.every((v) => v.passed);

  return {
    craftScore,
    passedAllApplicable,
    formatMode,
    ruleVerdicts,
    craftAdvisories,
    unglossedJargonTerms,
    hollowPhrasesDetected,
    titleBriefMaxJaccard,
    issueSoWhatCoverage,
    channelMaxShareCount,
    chartTitleMaxJaccard,
    unbridgedDealCount,
    mobileLead60Hook: lead60,
    mobileLead60HookValid,
  };
}

export interface StanceDiscriminationResult {
  passed: boolean;
  minHeadlineDissimilarity: number;
  minBriefingDissimilarity: number;
  distinctDealBridges: boolean;
}

/**
 * 동일 원천 기사·매물 풀에서 기조(`positive` / `neutral` / `negative`) 변경 시
 * 실제로 헤드라인·브리핑·매물 브릿지 카피가 변별되는지 검증하는 반사실(Counterfactual) 오라클.
 */
export function evaluateCounterfactualStanceDiscrimination(editions: {
  positive: Record<string, unknown>;
  neutral: Record<string, unknown>;
  negative: Record<string, unknown>;
}): StanceDiscriminationResult {
  const pairs: Array<[Record<string, unknown>, Record<string, unknown>]> = [
    [editions.positive, editions.negative],
    [editions.positive, editions.neutral],
    [editions.neutral, editions.negative],
  ];

  let maxHeadlineJaccard = 0;
  let maxBriefingJaccard = 0;

  for (const [a, b] of pairs) {
    const hJac = computeKoreanTokenJaccard(asStr(a.headline), asStr(b.headline));
    const bJac = computeKoreanTokenJaccard(
      asStr(a.briefing ?? a.ai_briefing),
      asStr(b.briefing ?? b.ai_briefing),
    );
    if (hJac > maxHeadlineJaccard) maxHeadlineJaccard = hJac;
    if (bJac > maxBriefingJaccard) maxBriefingJaccard = bJac;
  }

  const posDealComment = asStr(collectEditionDeals(editions.positive)[0]?.investmentPoint);
  const negDealComment = asStr(collectEditionDeals(editions.negative)[0]?.investmentPoint);
  const distinctDealBridges =
    !posDealComment || !negDealComment ? true : posDealComment !== negDealComment;

  const minHeadlineDissimilarity = Number((1 - maxHeadlineJaccard).toFixed(4));
  const minBriefingDissimilarity = Number((1 - maxBriefingJaccard).toFixed(4));

  return {
    passed:
      minHeadlineDissimilarity >= 0.35 &&
      minBriefingDissimilarity >= 0.35 &&
      distinctDealBridges,
    minHeadlineDissimilarity,
    minBriefingDissimilarity,
    distinctDealBridges,
  };
}
