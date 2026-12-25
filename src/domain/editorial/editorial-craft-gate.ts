/**
 * @file src/domain/editorial/editorial-craft-gate.ts
 * @description 3-LLM(Claude · ChatGPT · Gemini) 3/3 합의 비보상(Non-Compensatory) 편집 품질 게이트 (Craft 4.0)
 *
 * 아키텍처:
 *  1) 권역 주권 3계층 판정기 (`home` 1.0 / `adjacent` 0.55 / `national` 0.45) + 다중 상권 기사 내 본권역 문장 추출
 *  2) Layer A 결정론 상투어·복붙·공문서 조어·이중 괄호 하드 블록 (`evaluateEditorialCraftHardBlocks`)
 *  3) Layer B 독립 반대 심사자 4축 루브릭 (`C1..C4`, `min(C1,C2,C3,C4) >= 4.0` 비보상 원칙, 인용 실재 검증)
 *  4) Layer C 1회 핀포인트 `gpt-6.2-sol` 결함 슬롯 퇴고 프롬프트 빌더 (`buildEditorialCraftRepairPrompts`)
 */

import { z } from "zod";
import {
  AI_ABSTRACT_HEADLINE_ENDING_RE,
  BOILERPLATE_CAN_REFLECT_ANYWHERE_RE,
  INLINE_MEDIA_OR_REPORTED_PASSIVE_RE,
  SELF_NEGATING_DISCLAIMER_RE,
  SUB_EOK_FORBIDDEN_RE,
  UNCOMMA_4DIGIT_MONEY_RE,
  V10_ROBOTIC_BOILERPLATE_RE,
} from "./cre-editorial-lexicon-ssot";

export type DeliverableCraftKind = "newsletter" | "trends" | "dealcard" | "im";

export type RegionSovereigntyStatus = "home" | "adjacent" | "national" | "other";

export interface RegionSovereigntySpec {
  readonly homeRe: RegExp;
  readonly adjacentRe: RegExp;
  readonly adjacentOnlyLeadGuardRe: RegExp;
  readonly displayLabel: string;
}

/**
 * 8대 수도권 권역별 본권역(`home`) vs 인접(`adjacent`) 지명 사전 (3/3 합의 표준).
 * - `mapo`: 본권역은 마포구(홍대·연남·망원·합정·상수·서교·동교·공덕·대흥·노고산·상암·신촌), 용산구(한남·이태원)는 인접 비교(`adjacent`).
 * - `bundang`: 본권역은 성남시 분당구(분당·판교·정자·서현·수내·야탑·궁내·백현·삼평), 강남구 수서·자곡·용인 수지는 인접 비교(`adjacent`).
 */
export const REGION_SOVEREIGNTY_SPECS: Readonly<Record<string, RegionSovereigntySpec>> = {
  gbd: {
    displayLabel: "강남·서초",
    homeRe:
      /(?:강남구|서초구|테헤란로|강남대로|도산대로|영동대로|논현로|언주로|역삼동?|청담동?|신사동?|논현동?|삼성동|대치동?|압구정|도곡동?|서초동?|반포동?|잠원동?|양재동?|방배동?|신논현역?|강남역|선릉역|역삼역|언주역|학동역|교대역)/u,
    adjacentRe: /(?:수서동?|수서역|자곡동|세곡동|율현동|과천|위례)/u,
    adjacentOnlyLeadGuardRe: /^(?:수서|자곡|세곡|과천)/u,
  },
  cbd: {
    displayLabel: "도심(종로·중구)",
    homeRe:
      /(?:종로구?|중구|을지로|광화문|명동|충무로|시청역?|서울역|남대문|서촌|통의동|익선동|종각|인사동|태평로|소공동|회현동|무교동|다동|수하동|관철동)/u,
    adjacentRe: /(?:용산구?|한강로|남영동|충정로|서대문)/u,
    adjacentOnlyLeadGuardRe: /^(?:용산|한남|이태원)/u,
  },
  ybd: {
    displayLabel: "여의도·영등포",
    homeRe:
      /(?:여의도동?|영등포구?|당산동?\d*가?|당산역|문래동?|양평동?\d*가?|선유도역?|샛강역|국회의사당역|신길동|대림동|영등포역)/u,
    adjacentRe: /(?:마포구?|공덕역?|구로구?|가산|목동|노량진)/u,
    adjacentOnlyLeadGuardRe: /^(?:마포|공덕|구로|가산|목동)/u,
  },
  seongsu: {
    displayLabel: "성수·성동",
    homeRe:
      /(?:성수동?\d*가?|성수역|뚝섬역?|서울숲역?|연무장길|성동구|왕십리|옥수동|금호동|행당동|마장동|용답동)/u,
    adjacentRe: /(?:광진구|건대입구|건대|자양동|화양동|구의동|군자동)/u,
    adjacentOnlyLeadGuardRe: /^(?:광진|건대|자양|화양|구의)/u,
  },
  mapo: {
    displayLabel: "마포·홍대",
    homeRe:
      /(?:마포구?|홍대입구?|홍대|합정동?|합정역|상수동?|상수역|연남동?|망원동?|망원역|서교동?|동교동?|공덕동?|공덕역|대흥동?|노고산동?|상암동?|아현동?|도화동|염리동|성산동|신촌역?|신촌|연트럴파크|경의선숲길|양화로)/u,
    adjacentRe: /(?:용산구?|한남동?|이태원동?|보광동|한강로|삼각지|신용산|후암동|서빙고)/u,
    adjacentOnlyLeadGuardRe: /(?:한남\s*상권|한남동|이태원|용산구|신용산)/u,
  },
  songpa: {
    displayLabel: "송파·잠실",
    homeRe:
      /(?:송파구?|잠실동?|잠실역|문정동?|문정역|가락동?|방이동?|석촌동?|신천동|삼전동|오금동|송파대로|올림픽로|위례)/u,
    adjacentRe: /(?:강동구|천호동?|천호역|길동|둔촌동|고덕동|상일동|명일동)/u,
    adjacentOnlyLeadGuardRe: /^(?:강동|천호|고덕|상일|둔촌)/u,
  },
  bundang: {
    displayLabel: "분당·판교",
    homeRe:
      /(?:성남시\s*분당구|분당구|분당역세권|판교·분당|판교역?|분당|판교|정자동?|정자역|서현동?|서현역|수내동?|수내역|야탑동?|야탑역|이매동|궁내동|백현동|삼평동|구미동|미금역|오리역|제[23]판교)/u,
    adjacentRe: /(?:수서역?|수서동|자곡동|세곡동|로즈데일|용인시?\s*수지|죽전|광교|수정구)/u,
    adjacentOnlyLeadGuardRe: /(?:수서\s*로즈데일|수서역|수서동|강남구\s*수서|용인\s*수지)/u,
  },
};

/**
 * 기사·사실 텍스트의 본문 지명을 읽어 해당 권역 호에서의 주권 등급(`home` | `adjacent` | `national` | `other`)과
 * 랭킹 적합도 가중치(1.0 / 0.55 / 0.45 / 0.20)를 반환한다.
 */
export function classifyRegionSovereignty(params: {
  targetRegionKey: string;
  factRegionKey?: string | null;
  text: string;
}): {
  status: RegionSovereigntyStatus;
  weight: number;
  hasHomeMention: boolean;
  hasAdjacentMention: boolean;
} {
  const rk = String(params.targetRegionKey ?? "").trim().toLowerCase();
  if (!rk || rk === "all" || rk === "seoul_all") {
    return { status: "home", weight: 1.0, hasHomeMention: true, hasAdjacentMention: false };
  }
  const spec = REGION_SOVEREIGNTY_SPECS[rk];
  if (!spec) {
    return { status: "home", weight: 1.0, hasHomeMention: true, hasAdjacentMention: false };
  }

  const text = String(params.text ?? "");
  const factReg = String(params.factRegionKey ?? "").trim().toLowerCase();
  const hasHome = spec.homeRe.test(text);
  const hasAdj = spec.adjacentRe.test(text);

  // 주의: "제3판교 오피스 PF 경험이 있는 운용사가 수서 로즈데일빌딩 인수"처럼 첫 문장(주제 사건)이 인접 권역이고
  // 뒤쪽 배경 수식에만 본권역 단어가 스쳐 지나가는 경우를 가려낸다.
  const leadWindow = text.slice(0, 140);
  const leadHasHome = spec.homeRe.test(leadWindow);
  const leadHasAdjOnly = spec.adjacentRe.test(leadWindow) && !leadHasHome;

  if (leadHasHome) {
    return { status: "home", weight: 1.0, hasHomeMention: true, hasAdjacentMention: hasAdj };
  }
  if (hasHome && !leadHasAdjOnly) {
    return { status: "home", weight: 0.96, hasHomeMention: true, hasAdjacentMention: hasAdj };
  }
  if (hasAdj || leadHasAdjOnly) {
    return { status: "adjacent", weight: 0.55, hasHomeMention: hasHome, hasAdjacentMention: true };
  }
  if (factReg === "all" || /(?:한국은행|기준금리|전국|예금은행|국토교통부|한국부동산원|종합부동산세|세법)/.test(text)) {
    return { status: "national", weight: 0.45, hasHomeMention: false, hasAdjacentMention: false };
  }
  if (factReg === rk) {
    return { status: "home", weight: 0.88, hasHomeMention: false, hasAdjacentMention: false };
  }
  return { status: "other", weight: 0.2, hasHomeMention: false, hasAdjacentMention: false };
}

/**
 * 여러 상권을 동시에 다룬 기사(예: CBRE 강남·한남·성수·홍대 상권 분석)에서
 * 본권역(`home`) 지명과 숫자가 포함된 핵심 문장만 추출해 승격한다 (3/3 합의 표준).
 */
export function extractHomeRegionFragments(targetRegionKey: string, fullText: string, maxChars = 420): string {
  const rk = String(targetRegionKey ?? "").trim().toLowerCase();
  const spec = REGION_SOVEREIGNTY_SPECS[rk];
  if (!spec || !fullText) return "";

  const sentences = fullText
    .split(/(?<=[.!?다요])\s+|\n+/u)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 18);

  const hits = sentences.filter((s) => spec.homeRe.test(s));
  if (hits.length === 0) return "";
  return hits.join(" ").slice(0, maxChars).trim();
}

// ── Layer A: 결정론 상투어 · 복붙 · 공문서 조어 하드 블록 ─────────────────────────

export interface EditorialCraftDefect {
  code: string;
  slot: string;
  quote: string;
  reason: string;
  suggestedPattern: string;
}

/** 표지·카드 제목 끝 질문형 클리셰 차단 (`~는 어떨까 / 어떻게 볼까 / 살펴볼까 / 괜찮을까`) */
export const QUESTION_CLICHE_HEADLINE_RE =
  /(?:어떨까|어떻게\s*볼까|살펴볼까|괜찮을까|무엇일까|수\s*있을까|될까|할까)\s*[?？]*$|[?？]\s*$/u;

/** 브리핑 끝 인턴 업무보고 메타투 차단 (`~확인했습니다 / 정리했습니다 / 살펴봤습니다 / 분석했습니다`) */
export const META_REPORT_BRIEFING_RE =
  /(?:확인|정리|분석|점검|소개|살펴|알아)\s*(?:했|해\s*봤|하였|봤)습니다\.?\s*$/u;

/** 프롬프트 예시에서 전 권역에 복붙됐던 금지 상투 문장 */
const BANNED_CLONED_EXAMPLE_STEMS = [
  "임대차표에서월세입금이없는층이공실인지무상임대기간인지확인해보십시오",
  "검토중인매물의월세표에서은행제시월이자를빼면얼마가남는지먼저대조해보십시오",
] as const;

/** 제안서(IM) 등기부·결재문서풍 하드코딩 상투어 차단 */
export const IM_BUREAUCRATIC_JARGON_RE =
  /포괄\s*승계|양면\s*접도\s*기반|대지면적\s*기준으로\s*검토|소재\s*[—–-]|수립\s*시\s*기존\s*건물\s*철거\s*검토|계약\s*보유\s*[—–-]/u;

/** 제안서(IM) 본문 완결 경어체 서술어 검사 */
export const IM_POLITE_PREDICATE_ENDING_RE =
  /(?:합니다|입니다|습니다|됩니다|바랍니다|보입니다)\s*[.)]?\s*$/u;

/** 헌법 §2 위반 수익률 명칭 차단 */
export const FORBIDDEN_IM_YIELD_LABEL_RE =
  /(?:명목|실수령)\s*수익률|연\s*임대수익률|보증금\s*차감\s*총수익률/u;

/** 딜카드 로봇 합성조어·중심 명사 절단 차단 */
export const DEALCARD_SYNTHETIC_COMPOUND_RE =
  /[가-힣]{2,}(?:분산|특화|집중|연계)\s*(?:임대형|수익형|사옥형)$|(?:^|\s)(?:업종분산|다층)\s*(?:임대형|수익형)$/u;

/** 시장동향 이중 괄호 숫자 덤프 차단 */
export const NESTED_PARENS_DUMP_RE = /\([^()]*\([^()]+\)[^()]*\)/u;

const REGION_STRIP_FOR_SIMILARITY_RE =
  /(?:강남|서초|역삼|청담|신사|논현|삼성|대치|반포|교대|양재|신논현|종로|중구|을지로|광화문|명동|여의도|영등포|당산|문래|양평|성수|성동|왕십리|뚝섬|서울숲|광진|마포|홍대|합정|상수|연남|망원|서교|동교|공덕|대흥|노고산|신촌|용산|한남|이태원|송파|잠실|문정|가락|방이|강동|분당역세권|판교·분당|분당|판교|정자|서현|수내|야탑|궁내|백현|수서)(?:구|동\d*가?|역|권역|상권)?/gu;

function normalizeHangulAlnum(s: string): string {
  return String(s ?? "")
    .normalize("NFKC")
    .replace(REGION_STRIP_FOR_SIMILARITY_RE, "")
    .replace(/[^가-힣a-zA-Z0-9]/g, "")
    .toLowerCase();
}

function charTrigramSet(norm: string): Set<string> {
  const out = new Set<string>();
  const chars = Array.from(norm);
  if (chars.length < 3) {
    if (norm) out.add(norm);
    return out;
  }
  for (let i = 0; i <= chars.length - 3; i += 1) {
    out.add(chars.slice(i, i + 3).join(""));
  }
  return out;
}

export function computePointTemplateJaccard(a: string, b: string): number {
  const setA = charTrigramSet(normalizeHangulAlnum(a));
  const setB = charTrigramSet(normalizeHangulAlnum(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const g of setA) {
    if (setB.has(g)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

export interface NewsletterCraftCheckInput {
  kind: "newsletter";
  regionKey: string;
  hasHomeRegionCandidate?: boolean;
  coverTitle: string;
  coverLead: string;
  briefing: readonly string[];
  cards: ReadonlyArray<{
    id?: string;
    headline: string;
    kpiItems?: readonly string[];
    zoneA: string;
    zoneB: string;
  }>;
}

export interface TrendsCraftCheckInput {
  kind: "trends";
  expectedRegionLabel?: string;
  allowTopDealBaseEffect?: boolean;
  cardHeadlines: readonly string[];
  pbKakaoBrief: string;
}

export interface DealCardCraftCheckInput {
  kind: "dealcard";
  factContext?: string;
  headline: string;
  points: readonly string[];
}

export interface ImCraftCheckInput {
  kind: "im";
  coverTitle?: string;
  highlights: ReadonlyArray<{
    title: string;
    body: string;
  }>;
}

export type DeliverableCraftCheckInput =
  | NewsletterCraftCheckInput
  | TrendsCraftCheckInput
  | DealCardCraftCheckInput
  | ImCraftCheckInput;

function checkCommonEditorialHygiene(text: string, slot: string, defects: EditorialCraftDefect[]): void {
  if (!text) return;
  if (SUB_EOK_FORBIDDEN_RE.test(text)) {
    const hit = text.match(SUB_EOK_FORBIDDEN_RE)?.[0] ?? text.slice(0, 24);
    defects.push({
      code: "CRAFT_SUB_EOK_DECIMAL",
      slot,
      quote: hit,
      reason: "1억 원 미만 금액·단가에 금지된 '0.xx억' 소수 표기가 사용되었습니다(헌법 §3).",
      suggestedPattern: "만 원 단위(예: 7,799만 원/평, 5,400만 원)로 표기",
    });
  }
  if (UNCOMMA_4DIGIT_MONEY_RE.test(text)) {
    const hit = text.match(UNCOMMA_4DIGIT_MONEY_RE)?.[0] ?? text.slice(0, 24);
    defects.push({
      code: "CRAFT_UNCOMMA_MONEY",
      slot,
      quote: hit,
      reason: "4자리 이상 억/만/조 금액에 천 단위 쉼표가 누락되었습니다(헌법 §3).",
      suggestedPattern: "천 단위 쉼표 적용(예: 2,850만 원, 4,869억 원)",
    });
  }
}

/**
 * Layer A: 네트워크·LLM 비용 $0로 즉시 실행되는 4대 산출물 결정론 문체·구조·상투어 차단기.
 */
export function evaluateEditorialCraftHardBlocks(
  input: DeliverableCraftCheckInput,
): { passed: boolean; defects: EditorialCraftDefect[] } {
  const defects: EditorialCraftDefect[] = [];

  if (input.kind === "newsletter") {
    const coverTitle = String(input.coverTitle ?? "").trim();
    checkCommonEditorialHygiene(coverTitle, "cover.title", defects);
    checkCommonEditorialHygiene(input.coverLead, "cover.lead", defects);

    if (QUESTION_CLICHE_HEADLINE_RE.test(coverTitle)) {
      defects.push({
        code: "CRAFT_QUESTION_HEADLINE_CLICHE",
        slot: "cover.title",
        quote: coverTitle,
        reason: "표지 제목이 답을 말하지 않는 의문문 클리셰('~어떨까 / 어떻게 볼까')로 끝납니다.",
        suggestedPattern: "사건의 핵심 숫자와 손익 결론을 단정하는 평서문·대조 명사구 제목(20~32자)",
      });
    }
    if (AI_ABSTRACT_HEADLINE_ENDING_RE.test(coverTitle)) {
      defects.push({
        code: "CRAFT_ABSTRACT_HEADLINE_ENDING",
        slot: "cover.title",
        quote: coverTitle,
        reason: "표지 제목 끝에 AI식 추상 명사('…의 간극/대조/변수')가 붙었습니다.",
        suggestedPattern: "구체적 손익·수급 변화 동사 또는 실물 결과로 종결",
      });
    }

    // 권역 주권 검사 (본권역 후보가 존재할 때 표지·1번 카드에 인접 구 단독 주어 침범 차단)
    const rk = String(input.regionKey ?? "").trim().toLowerCase();
    const spec = REGION_SOVEREIGNTY_SPECS[rk];
    if (spec && input.hasHomeRegionCandidate !== false && input.cards.length > 0) {
      const card0Text = `${input.cards[0]!.headline} ${input.cards[0]!.zoneA.slice(0, 120)}`;
      const coverAndCard0 = `${coverTitle} ${input.cards[0]!.headline}`;
      const hasHomeInLead = spec.homeRe.test(coverTitle) || spec.homeRe.test(card0Text);
      const hasAdjLeadIntrusion =
        spec.adjacentOnlyLeadGuardRe.test(coverAndCard0) && !spec.homeRe.test(coverAndCard0);
      if (hasAdjLeadIntrusion || (!hasHomeInLead && spec.adjacentRe.test(card0Text))) {
        defects.push({
          code: "CRAFT_REGION_SOVEREIGNTY_VIOLATION",
          slot: "cards[0].headline",
          quote: input.cards[0]!.headline,
          reason: `${spec.displayLabel} 호의 1면 표지·1번 카드 주어가 본권역이 아닌 인접 권역 사건으로 침범했습니다.`,
          suggestedPattern: `${spec.displayLabel} 본권역 사건·지표를 표지와 1번 카드 주어로 세우고 인접 권역은 비교절 또는 마지막 카드로 배치`,
        });
      }
    }

    input.briefing.forEach((b, idx) => {
      const line = String(b ?? "").trim();
      checkCommonEditorialHygiene(line, `briefing[${idx}]`, defects);
      if (META_REPORT_BRIEFING_RE.test(line)) {
        defects.push({
          code: "CRAFT_META_REPORT_BRIEFING",
          slot: `briefing[${idx}]`,
          quote: line,
          reason: "브리핑이 독자가 얻을 시장 변화가 아니라 작성자의 작업 보고('~확인했습니다/정리했습니다')로 끝납니다.",
          suggestedPattern: "'무엇이 얼마로 바뀌어 매수·보유 기준이 어떻게 달라졌는가'를 바로 서술",
        });
      }
    });

    let confirmImperativeCount = 0;
    const pointTails: Array<{ idx: number; tail: string; raw: string }> = [];

    input.cards.forEach((card, idx) => {
      const hl = String(card.headline ?? "").trim();
      const zA = String(card.zoneA ?? "").trim();
      const zB = String(card.zoneB ?? "").trim();

      checkCommonEditorialHygiene(hl, `cards[${idx}].headline`, defects);
      checkCommonEditorialHygiene(zA, `cards[${idx}].zoneA`, defects);
      checkCommonEditorialHygiene(zB, `cards[${idx}].zoneB`, defects);

      if (QUESTION_CLICHE_HEADLINE_RE.test(hl)) {
        defects.push({
          code: "CRAFT_QUESTION_HEADLINE_CLICHE",
          slot: `cards[${idx}].headline`,
          quote: hl,
          reason: "카드 제목이 의문형 클리셰로 끝나 핵심 사실이 드러나지 않습니다.",
          suggestedPattern: "[구체 지역·자산 + 핵심 수치] + [손익 결과·변화] 단정형 제목",
        });
      }
      if (INLINE_MEDIA_OR_REPORTED_PASSIVE_RE.test(zA) || SELF_NEGATING_DISCLAIMER_RE.test(zA)) {
        defects.push({
          code: "CRAFT_PASSIVE_OR_SELF_NEGATING_BODY",
          slot: `cards[${idx}].zoneA`,
          quote: zA.slice(0, 90),
          reason: "본문에 언론사 주어 전달투('~보도됐습니다') 또는 자가부정 면피 문구가 포함되었습니다.",
          suggestedPattern: "사건과 돈의 인과(매입가·대출·이자·임대료·공실)를 주어로 직진 서술",
        });
      }

      // 본문 3문장 연속 동일 서술어 종결 검사
      const sentences = zA
        .split(/(?<=[.!?])\s+/u)
        .map((s) => s.trim())
        .filter((s) => s.length >= 8);
      for (let si = 0; si <= sentences.length - 3; si += 1) {
        const e1 = sentences[si]!.slice(-5);
        const e2 = sentences[si + 1]!.slice(-5);
        const e3 = sentences[si + 2]!.slice(-5);
        if (e1 === e2 && e2 === e3 && /[가-힣]{3}\.$/.test(e1)) {
          defects.push({
            code: "CRAFT_MONOTONOUS_BODY_ENDINGS",
            slot: `cards[${idx}].zoneA`,
            quote: `${sentences[si + 1]} ${sentences[si + 2]}`.slice(0, 110),
            reason: `본문 3문장이 연속으로 동일한 어미("${e1}")로 끝나 기계적 낭독조가 발생했습니다.`,
            suggestedPattern: "사건 과거형·구조 현재형·수치 대조형으로 문장 호흡과 종결어미를 변주",
          });
          break;
        }
      }

      if (/확인해\s*보십시오\.?\s*$/u.test(zB)) {
        confirmImperativeCount += 1;
      }
      if (V10_ROBOTIC_BOILERPLATE_RE.test(zB) || BOILERPLATE_CAN_REFLECT_ANYWHERE_RE.test(zB)) {
        defects.push({
          code: "CRAFT_BOILERPLATE_POINT_ENDING",
          slot: `cards[${idx}].zoneB`,
          quote: zB,
          reason: "포인트에 금지된 만능 회피 상투어가 사용되었습니다.",
          suggestedPattern: "해당 카드의 실무 서류(자금수지표·렌트롤 입금내역·지구단위계획·관리규약) + 구체 행동 1가지로 종결",
        });
      }

      const cleanZBNoSpace = zB.replace(/[^가-힣a-zA-Z0-9]/g, "");
      if (BANNED_CLONED_EXAMPLE_STEMS.some((stem) => cleanZBNoSpace.includes(stem.slice(0, 22)))) {
        defects.push({
          code: "CRAFT_CLONED_PROMPT_EXAMPLE",
          slot: `cards[${idx}].zoneB`,
          quote: zB,
          reason: "과거 프롬프트 예시 문장을 권역만 바꿔 그대로 복제했습니다.",
          suggestedPattern: "이번 카드 고유 숫자와 확인 서류에서 직접 도출한 행동 문장으로 새로 작성",
        });
      }

      const tail6 = cleanZBNoSpace.slice(-7);
      if (tail6.length >= 6) {
        pointTails.push({ idx, tail: tail6, raw: zB });
      }
    });

    if (confirmImperativeCount >= 2) {
      const secondIdx = input.cards.findIndex((c, i) => i > 0 && /확인해\s*보십시오\.?\s*$/u.test(c.zoneB));
      const targetIdx = secondIdx >= 0 ? secondIdx : input.cards.length - 1;
      defects.push({
        code: "CRAFT_MONOTONOUS_POINT_ENDING",
        slot: `cards[${targetIdx}].zoneB`,
        quote: input.cards[targetIdx]?.zoneB ?? "",
        reason: "한 호 안에서 '확인해 보십시오' 종결이 2회 이상 반복되어 기계 복붙 인상을 줍니다.",
        suggestedPattern: "역산형('~역산해야 합니다') / 서류요청형('~요청하십시오') / 구분형('~가려내야 합니다') / 기준형('~기준입니다')으로 분산",
      });
    }

    for (let i = 0; i < pointTails.length; i += 1) {
      for (let j = i + 1; j < pointTails.length; j += 1) {
        if (pointTails[i]!.tail === pointTails[j]!.tail) {
          defects.push({
            code: "CRAFT_DUPLICATE_POINT_TAIL",
            slot: `cards[${pointTails[j]!.idx}].zoneB`,
            quote: pointTails[j]!.raw,
            reason: `카드 ${pointTails[i]!.idx + 1}번과 카드 ${pointTails[j]!.idx + 1}번 포인트의 끝맺음 구절("${pointTails[j]!.tail}")이 동일합니다.`,
            suggestedPattern: "한 호 안의 모든 카드는 서로 다른 6종 포인트 종결 기능(요청/역산/순서/질문/기준/경계)을 사용",
          });
        } else if (computePointTemplateJaccard(pointTails[i]!.raw, pointTails[j]!.raw) >= 0.6) {
          defects.push({
            code: "CRAFT_CLONED_POINT_TEMPLATE",
            slot: `cards[${pointTails[j]!.idx}].zoneB`,
            quote: pointTails[j]!.raw,
            reason: `지명을 제외한 포인트 문장 골격이 카드 ${pointTails[i]!.idx + 1}번과 거의 동일합니다.`,
            suggestedPattern: "이 카드의 사건·수치에서만 성립하는 고유 서류와 검토 행동으로 교체",
          });
        }
      }
    }
  } else if (input.kind === "trends") {
    const brief = String(input.pbKakaoBrief ?? "").trim();
    checkCommonEditorialHygiene(brief, "pbKakaoBrief", defects);

    if (NESTED_PARENS_DUMP_RE.test(brief)) {
      const hit = brief.match(NESTED_PARENS_DUMP_RE)?.[0] ?? brief.slice(0, 60);
      defects.push({
        code: "CRAFT_NESTED_PARENS",
        slot: "pbKakaoBrief",
        quote: hit,
        reason: "시황 브리프에 이중 괄호 숫자 덤프가 포함되어 카톡 전달 가독성을 해칩니다.",
        suggestedPattern: "'서울 평균 5.38%보다 0.23%p 높습니다'처럼 자연스러운 비교 문장으로 평탄화",
      });
    }
    if (!input.allowTopDealBaseEffect && /대형\s*거래\s*기저효과/u.test(brief)) {
      defects.push({
        code: "CRAFT_UNGROUNDED_CAUSE",
        slot: "pbKakaoBrief",
        quote: "대형 거래 기저효과",
        reason: "직전 창 최고가 거래 검증 없이 '대형 거래 기저효과' 원인을 단정했습니다(헌법 §5).",
        suggestedPattern: "'거래 총액은 줄었으나 계약 건수는 늘어 건당 거래 규모가 작아진 구간입니다'처럼 수학적으로 참인 사실만 서술",
      });
    }
    if (input.expectedRegionLabel && !brief.includes(input.expectedRegionLabel)) {
      defects.push({
        code: "CRAFT_TRENDS_REGION_MISMATCH",
        slot: "pbKakaoBrief",
        quote: brief.slice(0, 60),
        reason: `요청 권역("${input.expectedRegionLabel}") 라벨이 시황 브리프 헤더와 일치하지 않습니다.`,
        suggestedPattern: `[${input.expectedRegionLabel} ...] 헤더와 해당 권역 원장 수치만 사용`,
      });
    }
    input.cardHeadlines.forEach((h, idx) => {
      checkCommonEditorialHygiene(h, `cardHeadlines[${idx}]`, defects);
      if (/단가\s*표본\s*없음/u.test(h)) {
        defects.push({
          code: "CRAFT_TRENDS_TELEGRAPHIC_JARGON",
          slot: `cardHeadlines[${idx}]`,
          quote: h,
          reason: "'단가 표본 없음'은 시스템 로그풍 전보문입니다.",
          suggestedPattern: "'확정 거래 표본이 없어 대지 평당가는 산출 보류'처럼 자연스러운 현업 문구로 표기",
        });
      }
    });
  } else if (input.kind === "dealcard") {
    const hl = String(input.headline ?? "").trim();
    const ctx = String(input.factContext ?? "");
    checkCommonEditorialHygiene(hl, "headline", defects);

    if (DEALCARD_SYNTHETIC_COMPOUND_RE.test(hl)) {
      defects.push({
        code: "CRAFT_DEALCARD_SYNTHETIC_JARGON",
        slot: "headline",
        quote: hl,
        reason: "딜카드 제목이 현업에 없는 합성 조어이거나 중심 자산 명사('빌딩/사옥/신축부지')가 잘렸습니다.",
        suggestedPattern: "'당산역 도보 4분 다층 임대수익형 빌딩'처럼 입지 훅 + 자연스러운 핵심 매력 + 자산 명사로 완결",
      });
    }

    const hlParkingHit = hl.match(/주차\s*\d+\s*대(?:\s*이상)?/)?.[0];
    input.points.forEach((pt, idx) => {
      const p = String(pt ?? "").trim();
      checkCommonEditorialHygiene(p, `points[${idx}]`, defects);
      if (/방문(?:객)?\s*주차\s*여유/u.test(p) && !/방문/.test(ctx)) {
        defects.push({
          code: "CRAFT_DEALCARD_UNGROUNDED_PARKING_SPIN",
          slot: `points[${idx}]`,
          quote: p,
          reason: "총 주차 대수만으로 원문에 없는 '방문객 주차 여유'를 임의 단정했습니다.",
          suggestedPattern: "'주차 10대 이상 확보'처럼 검증된 공개 구간 사실로 깔끔하게 마감",
        });
      }
      if (hlParkingHit && p.includes(hlParkingHit)) {
        defects.push({
          code: "CRAFT_DEALCARD_CHIP_DUPLICATION",
          slot: `points[${idx}]`,
          quote: p,
          reason: `제목에 이미 쓰인 주차 문구("${hlParkingHit}")가 장점 줄에 그대로 중복되었습니다.`,
          suggestedPattern: "제목에는 가장 강력한 입지·명도·월세 훅을 두고 주차는 장점 줄 한 곳에만 배치",
        });
      }
    });
  } else if (input.kind === "im") {
    if (input.coverTitle) {
      checkCommonEditorialHygiene(input.coverTitle, "coverTitle", defects);
    }
    input.highlights.forEach((h, idx) => {
      const title = String(h.title ?? "").trim();
      const body = String(h.body ?? "").trim();
      checkCommonEditorialHygiene(title, `highlights[${idx}].title`, defects);
      checkCommonEditorialHygiene(body, `highlights[${idx}].body`, defects);

      if (IM_BUREAUCRATIC_JARGON_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(IM_BUREAUCRATIC_JARGON_RE)?.[0] ?? title;
        defects.push({
          code: "CRAFT_IM_BUREAUCRATIC_JARGON",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "승인 고객용 제안서(IM)에 등기부·결재문서풍 하드코딩 상투어('포괄 승계', '양면 접도 기반' 등)가 남았습니다.",
          suggestedPattern: "전담 수석 중개팀장이 고객 앞에서 설명하는 완결된 경어체 문장('~이어받습니다', '~두 면이 도로에 접해 있습니다')으로 서술",
        });
      }
      if (body.length > 0 && !IM_POLITE_PREDICATE_ENDING_RE.test(body)) {
        defects.push({
          code: "CRAFT_IM_INCOMPLETE_SENTENCE",
          slot: `highlights[${idx}].body`,
          quote: body.slice(-45),
          reason: "제안서(IM) 핵심 장점 본문이 명사 토막 개조식으로 끊겨 설득력과 가독성이 떨어집니다.",
          suggestedPattern: "'~입니다/~습니다'로 완결되는 2~3문장 전문가 경어체 해설로 작성",
        });
      }
      if (FORBIDDEN_IM_YIELD_LABEL_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(FORBIDDEN_IM_YIELD_LABEL_RE)?.[0] ?? "수익률 명칭";
        defects.push({
          code: "CRAFT_IM_FORBIDDEN_YIELD_LABEL",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "헌법 §2가 금지한 수익률 명칭('명목/실수령 수익률', '연 임대수익률', '보증금 차감 총수익률')이 노출되었습니다.",
          suggestedPattern: "'실투자 수익률 X%' 및 무상임대 존재 시 '렌트프리 반영 시 Y%'만 사용",
        });
      }
    });
  }

  return {
    passed: defects.length === 0,
    defects,
  };
}

// ── Layer B: 4축 비보상(Non-Compensatory) 독립 반대 심사자 (`min >= 4.0`) ──────────

export const CRAFT_JUDGE_RUBRIC_4AXES = [
  {
    axis: "C1_headlineHookAndSpecificity",
    weight: 0.3,
    score1Ko: "의문문 클리셰('~어떨까/볼까'), 추상 명사 종결, 또는 다른 매물·권역에 그대로 바꿔 끼워도 되는 무색무취한 제목",
    score3Ko: "지역과 수치는 있으나 '그래서 돈이나 입주 조건이 어떻게 달라지는가'가 한눈에 잡히지 않음",
    score5Ko: "첫 호흡에 사건·입지 훅과 금전적 반전·희소성이 선명해 50~70대 빌딩 자산가와 중개팀장이 즉시 클릭할 완성도",
  },
  {
    axis: "C2_causalDensityAndMoneyLogic",
    weight: 0.25,
    score1Ko: "단문 메모 나열이거나 무관한 전국 통계를 개별 건물의 원인으로 억지 접합함",
    score3Ko: "사실은 맞지만 매입가·대출·이자·월세·실투자금·분모 중 핵심 계산 고리 하나가 빠져 설득력이 약함",
    score5Ko: "잠긴 팩트 안에서 돈과 조건의 인과가 한 호흡의 계산으로 읽히며 추산·잠정·시제 한계까지 정직하고 명쾌함",
  },
  {
    axis: "C3_naturalKoreanRhythmAndZeroCliche",
    weight: 0.25,
    score1Ko: "프롬프트 예문 복붙, 카드 간 동일 종결 반복('~확인해 보십시오'), 공문서 한자 투('포괄 승계'), 로봇 조어('업종분산 임대형')",
    score3Ko: "문법 오류는 없으나 문장 길이와 어미가 단조롭고 보고서 냄새가 남음",
    score5Ko: "소리 내어 읽어도 막힘이 없고 문장 호흡과 포인트 끝맺음이 다채로우며 현업 수석팀장·경제지 1면 데스크의 품격이 살아 있음",
  },
  {
    axis: "C4_clientReadySendability",
    weight: 0.2,
    score1Ko: "번지수 오류(본권역 1면에 타 구 침범), 수익률 분모 혼동, 과장 추론 등으로 중개인이 고치지 않고는 발송 불가",
    score3Ko: "사실 오류는 없으나 일반론 조언이라 중개인이 카톡에서 부연 설명을 덧붙여야 함",
    score5Ko: "헌법 §1~§7을 100% 지키면서도 중개인이 단 한 글자 고치지 않고 VIP 고객 카톡방에 자부심 있게 즉시 전송 가능",
  },
] as const;

export const craftJudgeOutputSchema = z.object({
  scores: z.object({
    C1_headlineHookAndSpecificity: z.number().min(1).max(5),
    C2_causalDensityAndMoneyLogic: z.number().min(1).max(5),
    C3_naturalKoreanRhythmAndZeroCliche: z.number().min(1).max(5),
    C4_clientReadySendability: z.number().min(1).max(5),
  }),
  weakestEvidence: z
    .array(
      z.object({
        axis: z.enum([
          "C1_headlineHookAndSpecificity",
          "C2_causalDensityAndMoneyLogic",
          "C3_naturalKoreanRhythmAndZeroCliche",
          "C4_clientReadySendability",
        ]),
        slot: z.string().min(1),
        quote: z.string().min(1),
        reason: z.string().min(1),
        suggestedPattern: z.string().min(1),
      }),
    )
    .min(1)
    .max(8),
});

export type CraftJudgeOutput = z.infer<typeof craftJudgeOutputSchema>;

export const CRAFT_JUDGE_SYSTEM_PROMPT = `당신은 CREDEAL의 독립적인 반대 심사자(Adversarial Chief Copy Judge)입니다.
작성자나 이전 점수를 추측하지 말고, 좋은 인상을 점수로 후하게 주지 마십시오.
각 평가축(C1~C4)마다 원고 전체에서 **가장 약한 구절(weakest span)**을 먼저 찾아 반증 테스트를 수행하십시오:
1. 지역명이나 건물명만 바꿔도 다른 카드에 그대로 성립하는 만능 상투문인가?
2. 두 숫자의 주체·분모·기준 시점이 자연스럽게 맞물리는가, 아니면 무관한 통계가 끝에 겉돌며 붙었는가?
3. 소리 내어 읽었을 때 공문서 개조식, 인턴 보고투('~확인했습니다'), 의문형 클리셰('~어떨까'), 로봇 합성어가 걸리는가?
4. 30억~300억 빌딩을 거래하는 수석 중개팀장이 단 한 글자도 고치지 않고 VIP 고객 카톡에 바로 보낼 수 있는가?

채점 규칙:
- 각 축은 1.0 ~ 5.0 사이(0.5 단위)로 해당 축의 **최약 구절 기준**으로 채점합니다.
- weakestEvidence 배열에는 4개 축 각각의 최약 구절(slot 경로, 원고에 실제로 존재하는 연속 원문 quote — 생략부호 '...' 금지, 판정 이유 reason, 사실 추가 없는 문형 대안 suggestedPattern)을 기록합니다.
- 4.0 미만인 축은 무엇을 고쳐야 4.5 이상이 되는지 reason과 suggestedPattern에 명확히 적으십시오.
- 반드시 순수 JSON 객체 하나만 반환하십시오.

[4축 루브릭 기준]
${JSON.stringify(CRAFT_JUDGE_RUBRIC_4AXES, null, 2)}`;

export interface CraftGateVerdict {
  passed: boolean;
  minScore: number;
  weightedAverage: number;
  scores: CraftJudgeOutput["scores"] | null;
  failedAxes: string[];
  defects: EditorialCraftDefect[];
}

export function evaluateCraftJudgeVerdict(params: {
  deterministicDefects: readonly EditorialCraftDefect[];
  judgeOutput?: CraftJudgeOutput | null;
  serializedDraftForQuoteCheck?: string;
  passThreshold?: number;
}): CraftGateVerdict {
  const threshold = params.passThreshold ?? 4.0;
  const defects: EditorialCraftDefect[] = [...params.deterministicDefects];

  if (!params.judgeOutput) {
    return {
      passed: defects.length === 0,
      minScore: defects.length === 0 ? threshold : 2.0,
      weightedAverage: defects.length === 0 ? threshold : 2.0,
      scores: null,
      failedAxes: defects.length === 0 ? [] : ["DETERMINISTIC_HARD_BLOCK"],
      defects,
    };
  }

  const s = params.judgeOutput.scores;
  const entries = [
    ["C1_headlineHookAndSpecificity", s.C1_headlineHookAndSpecificity, 0.3],
    ["C2_causalDensityAndMoneyLogic", s.C2_causalDensityAndMoneyLogic, 0.25],
    ["C3_naturalKoreanRhythmAndZeroCliche", s.C3_naturalKoreanRhythmAndZeroCliche, 0.25],
    ["C4_clientReadySendability", s.C4_clientReadySendability, 0.2],
  ] as const;

  const minScore = Math.min(...entries.map(([, score]) => score));
  const weightedAverage =
    Math.round(entries.reduce((acc, [, score, w]) => acc + score * w, 0) * 100) / 100;
  const failedAxes = entries.filter(([, score]) => score < threshold).map(([axis]) => axis);

  const rawCorpus = params.serializedDraftForQuoteCheck ?? "";
  for (const ev of params.judgeOutput.weakestEvidence) {
    const axisScore = s[ev.axis];
    if (axisScore < threshold) {
      // Judge가 원고에 없는 구절을 환각 인용했는지 확인(원고 텍스트가 주어졌을 때 최소 6자 조각 일치 요구)
      const cleanQuote = ev.quote.trim();
      const probe = cleanQuote.slice(0, Math.min(12, cleanQuote.length));
      if (rawCorpus && probe.length >= 6 && !rawCorpus.includes(probe)) {
        continue;
      }
      defects.push({
        code: `JUDGE_${ev.axis}`,
        slot: ev.slot,
        quote: cleanQuote,
        reason: ev.reason,
        suggestedPattern: ev.suggestedPattern,
      });
    }
  }

  const passed = params.deterministicDefects.length === 0 && failedAxes.length === 0 && minScore >= threshold;

  return {
    passed,
    minScore,
    weightedAverage,
    scores: s,
    failedAxes,
    defects,
  };
}

// ── Layer C: 1-Shot `gpt-6.2-sol` 핀포인트 결함 퇴고 프롬프트 빌더 ───────────────────

export const CRAFT_REPAIR_SYSTEM_PROMPT = `당신은 CREDEAL 수석 편집장(gpt-6.2-sol)입니다.
입력된 초안은 팩트·블라인드 검증을 거쳤으나 편집 품질 심사(Craft 4.0 게이트)에서 반려되었습니다.
반드시 아래 원칙으로 **1회 정밀 퇴고**를 수행하십시오:
1. 합격한 슬롯과 잠긴 원천 팩트(LockedFacts)의 숫자·지명·당사자·기준일·수익률 분모·인도 시제('잔금 시 명도' 등)·공개 경계는 단 한 글자도 왜곡하거나 새로 창작하지 마십시오.
2. 결함 목록(defects)에 지목된 슬롯(slot)과 그에 직결된 제목·브리핑만 LockedFacts 범위 안에서 전면 개작하십시오.
3. 의문문 표지('~어떨까/볼까'), 인턴 보고투 브리핑('~확인했습니다/정리했습니다'), 카드 간 동일 포인트 종결('~확인해 보십시오' 반복), 공문서 한자 개조식('포괄 승계', '양면 접도 기반'), 로봇 조어('업종분산 임대형')를 완전히 제거하십시오.
4. 원래 초안과 동일한 JSON 스키마 전체를 순수 JSON으로 반환하십시오.`;

export function buildEditorialCraftRepairUserPrompt(params: {
  kind: DeliverableCraftKind;
  lockedFactsSummary: string;
  draftJson: string;
  defects: readonly EditorialCraftDefect[];
}): string {
  return [
    `[산출물 종류] ${params.kind}`,
    `\n[잠긴 원천 팩트 (여기 없는 숫자·지명·당사자·조건 추가 절대 금지)]\n${params.lockedFactsSummary}`,
    `\n[Craft 4.0 반려 결함 목록 — 아래 슬롯을 집중 개작하십시오]\n${JSON.stringify(params.defects, null, 2)}`,
    `\n[현재 초안 JSON]\n${params.draftJson}`,
    `\n위 결함을 모두 해소한 최종 JSON만 반환하십시오.`,
  ].join("\n");
}
