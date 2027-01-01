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
  MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE,
  SELF_NEGATING_DISCLAIMER_RE,
  SUB_EOK_FORBIDDEN_RE,
  TEN_THOUSAND_EOK_FORBIDDEN_RE,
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
      /(?:강남구|서초구|테헤란로|강남대로|도산대로|영동대로|논현로|언주로|역삼동?|청담동?|신사동?|논현동?|삼성동|대치동?|압구정|도곡동?|개포동?|일원동?|수서동?|수서역(?:세권)?|자곡동?|세곡동?|서초동?|반포동?|잠원동?|양재동?|방배동?|신논현역?|강남역|선릉역|역삼역|언주역|학동역|교대역|고속터미널역?)/u,
    adjacentRe: /(?:과천시?|과천|위례|분당|판교)/u,
    adjacentOnlyLeadGuardRe: /^(?:과천|위례|분당|판교)/u,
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

/**
 * R6 3-LLM 교차 보정(실존 한국 CRE 기사 59선 오탐 0/59 · R5 48판 결함 98%+ 포착):
 * 1) `CRAFT_META_SOURCE_LEAK_RE`: 입력 재료·결손 폭로 ('제시된 발췌', '원문 미기재', '몫은 미제시', '보도엔 없었다', 'FactPack')
 * 2) `CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE`: 독자가 묻지 않은 자기방어 면책문 ('다만 ~가늠할 수 없습니다', '~뜻하지는 않습니다', '약정금리가 아닙니다', '~삼기에는 무리가 있습니다')
 * 3) `CRAFT_STATISTICIAN_HEADLINE_JARGON_RE`: 통계표 축 라벨·각주·합쇼체 제목 ('광역 표본 중앙값 웃돌아', '잠정 신고', '100억 매입 예시', '%p 차', '~는 이르다')
 */
export const CRAFT_META_SOURCE_LEAK_RE =
  /(?:제시된\s*(?:발췌|자료|근거|수치|내용)|발췌(?:문|본)?(?:만으로|에는|에서|상|\s*기준)|원문(?:에는?|상|에서는?)?\s*(?:명시|기재|언급|확인|제시|없)|원문\s*(?:미기재|미제시)|(?:제공된|입력)\s*자료|팩트\s?팩|FactPack|factId|sourceRefs|leadFactId|근거\s*JSON|잠긴\s*팩트|(?:미기재|미제시|명시되지\s*않|제시되지\s*않|기재되지\s*않|드러나지\s*않)|(?:인사\s*)?(?:보도|발표|집계|공시|자료)(?:에는|엔|에선|에서는|에도)\s*[^.!?…\n]{0,30}?(?:없었|없어|없다|없습니다|없고|빠졌|빠져|제시되지)|비교할\s*근거는?\s*부족|조사에\s*담겼습니다)/iu;

/** zoneA(순수 기사 본문) 안에 zoneB용 독자 행동 지침('검토할 때는 ~대조해야 합니다')이 섞여 기사 리드를 깨는 현상 차단 */
export const CRAFT_ZONEA_ADVICE_LEAK_RE =
  /(?:검토할\s*때는|매수할\s*때는|매입할\s*때는|재계약할\s*때는|협상할\s*때는)[^.!?\n]{0,60}?(?:대조해야|확인해야|살펴야|따져야|비교해야)\s*합니다/u;

export const CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE =
  /(?:(?:뜻|의미)하(?:지|진)(?:는|도)?\s*않|뜻은\s*아니|보여\s*주(?:지|진)(?:는|도)?\s*(?:않|못)|(?:설명|대표|증명|보장|정당화|뒷받침)하(?:지|진)(?:는|도)?\s*(?:않|못)|(?:설명|대표|증명)해\s*주(?:지|진)(?:는|도)?\s*않|(?:볼|읽을|단정할|판단할|가늠할|알|대입할|적용할|삼을|잡을|예단할|말할|특정할|비교할|산출할)\s*수(?:는|도)?\s*없|(?:보기|읽기|단정하기|판단하기|가늠하기|대표하기|적용하기|대입하기|정당화하기|삼기|예단하기|설명하기|굳히기|평가하기)(?:는|에는|엔|도)?\s*(?:어렵|이릅|이르다|무리)|(?:약정금리|체결가|확정가|매매가|거래가|거래가격|체결액|출자액|매각가|손익)(?:가|는|이|도|와는)?\s*(?:아닙니다|아니며|아니고|아닌\s*(?:별도|비교|전국))|(?:참고치|비교\s*기준|비교치|비교용)일\s*뿐|별도\s*비교치|비교용이며|와는?\s*별개|그대로\s*(?:적용|대입)(?:하면|하기|할|해서는)|다만\s+[^.!?\n]{4,85}?(?:없습니다|어렵습니다|않습니다|아닙니다|이릅니다)|확정된\s*것은\s*아닙니다)/u;

export const CRAFT_STATISTICIAN_HEADLINE_JARGON_RE =
  /(?:(?:강남|서초|종로|중구|여의도|영등포|성수|성동|광진|마포|홍대|용산|송파|잠실|강동|분당|판교|서울)(?:[·ㆍ\s][가-힣]+)?(?:판|호)\s*[,:…]|(?:건물주|매수자|독자)\s*서한|(?<!높이\s*|최고\s*|폭\s*|도로\s*|반경\s*)(?:약\s*)?\d+(?:\.\d+)?\s*m\b|(?:업무|주거|상업|숙박|문화)복합(?!시설|빌딩|건물|단지|개발|타워)|광역\s*표본|중앙값|표본|통건물|권역\s*(?:평균|단가|집계|비교)|잠정\s*(?:신고|계약|단가|대지|평당|집계)|에\s*잠정\s*신고$|확정\s*(?:거래|실거래|표본|집계|\d+\s*건)|%\s*(?:p|포인트)\s*(?:차|격차|높아|낮아)|매입\s*예시|\bRTI\b|\bLTV\b|담보인정비율|이자상환비율|가로\s*활성화|(?:매물\s*추산|거래\s*추산|상향\s*제시|공급\s*전망|거래\s*전망|상승\s*예고)$|(?:상회|하회)$|(?:이르다|이릅니다|못\s*해|따로\s*필요|미정|미확정|미제시|미기재|보도엔\s*없었다|추산이다|것으로\s*추산|합산에\s*그쳤다|먼저입니다)$|(?:습니다|입니다|합니다|됩니다|십시오)\.?$)/u;

/** 프롬프트 예시에서 전 권역에 복붙됐던 금지 상투 문장 */
const BANNED_CLONED_EXAMPLE_STEMS = [
  "임대차표에서월세입금이없는층이공실인지무상임대기간인지확인해보십시오",
  "검토중인매물의월세표에서은행제시월이자를빼면얼마가남는지먼저대조해보십시오",
] as const;

/** 타사 뉴스 기사의 비공개 계약서·자금수지표·양수대금 일정을 독자에게 요청하라고 지시하는 불가능 조언 차단 */
export const CRAFT_THIRD_PARTY_DOC_REQUEST_RE =
  /(?:(?:[가-힣A-Za-z0-9]{2,12}\s+)?(?:사옥|타워|부지|사업지)\s*(?:매매계약서|계약서|자금수지표|약정서)|공시상\s*(?:양도|양수)금액[^.!?\n]{0,20}(?:대조|요청|비교)|양수대금\s*(?:지급|조달)[^.!?\n]{0,24}(?:요청|대조|점검)|자금\s*집행\s*일정을?\s*요청|20\d{2}년\s*\d{1,2}월\s*\d{1,2}일\s*잔금\s*조건을?\s*요청)/u;

/** 제안서(IM) 등기부·결재문서풍 하드코딩 상투어 차단 */
export const IM_BUREAUCRATIC_JARGON_RE =
  /포괄\s*승계|양면\s*접도\s*기반|대지면적\s*기준으로\s*검토|소재\s*[—–-]|수립\s*시\s*기존\s*건물\s*철거\s*검토|계약\s*보유\s*[—–-]/u;

/** 제안서(IM) 본문 완결 경어체(합쇼체 -ㅂ니다/-습니다) 서술어 검사 */
export const IM_POLITE_PREDICATE_ENDING_RE =
  /(?:합니다|입니다|습니다|됩니다|바랍니다|보입니다)\s*[.)]?\s*$/u;

export function hasImPolitePredicateEnding(raw: string): boolean {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return false;
  if (IM_POLITE_PREDICATE_ENDING_RE.test(trimmed)) return true;
  const m = trimmed.match(/([가-힣])니다\s*[.)!]?\s*$/u);
  if (!m?.[1]) return false;
  const code = m[1].charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false;
  // 한글 유니코드 종성 인덱스 17 = 'ㅂ' 받침 (-ㅂ니다 / -습니다 전체 포괄)
  return (code - 0xac00) % 28 === 17;
}

/** 헌법 §2 위반 수익률 명칭 차단 */
/** 헌법 §2 위반 수익률 명칭 차단 (Claude+ChatGPT 2/2 합의 확장) */
export const FORBIDDEN_IM_YIELD_LABEL_RE =
  /(?:명목|실수령|표면|연\s*순)\s*수익률|연\s*임대수익률|보증금\s*차감\s*총수익률|캡\s*레이트|배당(?:률|\s*수익)/iu;

/** 제안서(IM) 내부 파이프라인 토큰·작업 지시어 유출 차단 */
export const IM_INTERNAL_TOKEN_LEAK_RE =
  /\b(?:settled_30d|provisional_30d|no_data|strict_blind|detailed_a2)\b|헌법\s*§\d|(?:기간·부호\s*정합\s*)?표기\s*필수/iu;

/** 제안서(IM) 법정 상한 용적률을 건축 가능 규모로 단정 차단 (기축 대장 '현황 용적률 X%가 적용되어 있습니다 / 건축되어' 사실 서술은 허용) */
export const IM_FAR_LIMIT_OVERCLAIM_RE =
  /확인된\s*용적률|가중\s*평균\s*용적률\s*(?:약\s*)?\d{2,4}(?:\.\d+)?\s*%\s*(?:가|이|를|로)?\s*적용(?:\s*확정|되어|됩니다)|(?<!현황\s*)용적률\s*(?:상한\s*)?(?:약\s*)?\d{3,4}(?:\.\d+)?\s*%\s*(?:까지|로|를|을|의|가|이)?\s*(?:(?!상한|산정|확인|대조|검토)[^.\n]){0,14}(?:(?:신축|증축|개발|지을|올릴)[^.\n]{0,8}(?:가능|할\s*수\s*있|수\s*있|됩니다|되어|확정)|(?:건축|적용)\s*확정)/u;

/** 제안서(IM) 표본 5건 미만 중앙값·평균 대표값 단정 차단 (헌법 §3, Claude+ChatGPT 2/2 합의) */
export const IM_SMALL_SAMPLE_MEDIAN_RE =
  /(?<!\d)[1-4]\s*건(?!\s*(?:이상|미만))[^.\n]{0,34}(?:중앙값|중위값|평균)(?!\s*(?:대신|없이|이\s*아닌|이\s*아니라|을\s*내지|을\s*쓰지|을\s*제시하지))|(?:중앙값|중위값|평균(?:가|값)?)[^.\n]{0,24}(?:표본|거래|실거래)\s*(?<!\d)[1-4]\s*건/u;

/** 제안서(IM) 전세보증금 임의 전월세전환율 환산·합산 조작 차단 (Rule 106 & 헌법 §5, Claude+Gemini 합의) */
export const IM_JEONSE_CONVERSION_OVERCLAIM_RE =
  /전세[^.\n]{0,28}월세(?:로|를)?\s*(?:전환|환산|바꾸)[^.\n]{0,24}(?:\d[\d,]*\s*만\s*원|\d+(?:\.\d+)?\s*%)|전월세\s*전환율[^.\n]{0,45}(?:환산|합산|적용)/u;

/** 제안서(IM) 인근 실거래 비교 단가 분모 불일치(본건 연면적 평당가 vs 비교표본 대지 평당가 등) 차단 (Claude+ChatGPT 2/2 합의) */
export const IM_CROSS_DENOMINATOR_COMPS_RE =
  /본건\s*연면적\s*평당가[^.\n]{0,75}대지\s*평당가\s*(?:중앙값|범위)|본건\s*대지\s*평당가[^.\n]{0,75}연면적\s*평당가\s*(?:중앙값|범위)/u;

/** 제안서(IM) 공실 리스크 제로 단정 및 조건부 만실 고수익 실현 확정 표현 차단 (Claude 32종 상투어 합의) */
export const IM_VACANCY_ZERO_OR_CONDITIONAL_CERTAINTY_RE =
  /공실\s*(?:리스크|걱정|우려)(?:가|는|이)?\s*(?:전혀\s*)?(?:제로|0\b|없습니다)|만실\s*시\s*\d+(?:\.\d+)?\s*%\s*(?:이상의?\s*)?(?:고수익|수익(?:률)?)\s*(?:실현|확정|달성)/u;

/** 제안서(IM) 잘린 소제목·짝 없는 괄호 차단 */
export const IM_TRUNCATED_HEADLINE_RE =
  /^[^()]*\([^()]*$|^[^()]*\)[^()]*$|(?:[·,~]|\s및|\s와|\s과)\s*$/u;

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
  coverTitleChunks?: readonly string[];
  coverLead: string;
  briefing: readonly string[];
  teaserTitle?: string;
  teaserBullets?: readonly string[];
  cards: ReadonlyArray<{
    id?: string;
    headline: string;
    headlineChunks?: readonly string[];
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
  hasRentFree?: boolean;
  highlights: ReadonlyArray<{
    title: string;
    body: string;
  }>;
  slideNarratives?: ReadonlyArray<string | { slot?: string; text: string }>;
}

export type DeliverableCraftCheckInput =
  | NewsletterCraftCheckInput
  | TrendsCraftCheckInput
  | DealCardCraftCheckInput
  | ImCraftCheckInput;

function normalizeSurfaceForZeroSlopScan(raw: string): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function checkNewsletterZeroSlopSlot(
  rawText: string,
  slot: string,
  isHeadlineSlot: boolean,
  defects: EditorialCraftDefect[],
): void {
  const s = normalizeSurfaceForZeroSlopScan(rawText);
  if (!s) return;
  if (CRAFT_META_SOURCE_LEAK_RE.test(s)) {
    const hit = s.match(CRAFT_META_SOURCE_LEAK_RE)?.[0] ?? s.slice(0, 36);
    defects.push({
      code: "CRAFT_META_SOURCE_LEAK",
      slot,
      quote: hit,
      reason: "독자 문장에 입력 자료·발췌·결손('제시된 발췌', '원문 미기재', '미제시', '보도엔 없었다')을 폭로하는 메타 표현이 노출되었습니다.",
      suggestedPattern: "없는 항목은 '없다'고도 쓰지 말고 해당 구절·문장을 삭제해 확인된 사건과 숫자로만 서술(침묵 규칙)",
    });
  }
  if (CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE.test(s)) {
    const hit = s.match(CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE)?.[0] ?? s.slice(0, 48);
    defects.push({
      code: "CRAFT_DEFENSIVE_CYA_DISCLAIMER",
      slot,
      quote: hit,
      reason: "독자가 묻지 않은 오해를 미리 방어하는 LLM 면책문('다만 ~알 수 없습니다', '~뜻하지는 않습니다', '약정금리가 아닙니다', '~무리가 있습니다')이 포함되었습니다.",
      suggestedPattern: "방어적 부정 문장을 통째로 삭제(2문장으로 끝내도 됨)하고, 추산·심의 단계는 숫자 옆 2~4어절 표지로만 압축",
    });
  }
  if (slot.endsWith(".zoneA") && CRAFT_ZONEA_ADVICE_LEAK_RE.test(s)) {
    const hit = s.match(CRAFT_ZONEA_ADVICE_LEAK_RE)?.[0] ?? s.slice(0, 48);
    defects.push({
      code: "CRAFT_ZONEA_ADVICE_LEAK",
      slot,
      quote: hit,
      reason: "순수 기사 본문(zoneA) 안에 독자 행동 지침('검토할 때는 ~대조해야 합니다')이 섞여 기사 리드의 완결성을 해쳤습니다.",
      suggestedPattern: "독자 행동 조언은 zoneB로만 보내고, zoneA는 100% 시장 사건·수치·원인 서술로만 마감",
    });
  }
  if (/과반(?:을|이)?\s*넘/u.test(s)) {
    const hit = s.match(/과반(?:을|이)?\s*넘[었는어다습가-힣]*/u)?.[0] ?? "과반을 넘";
    defects.push({
      code: "CRAFT_PLEONASM_GWABAN",
      slot,
      quote: hit,
      reason: "'과반'에 이미 '절반을 넘는다'는 뜻이 들어 있어 '과반을 넘다'는 한국어 겹말입니다.",
      suggestedPattern: "'절반을 넘었다', '62.0%를 차지했다', 또는 '과반을 차지했다'로 표기",
    });
  }
  if (/심의한\s*안건\s*\d+\s*건을?\s*모두\s*(?:수정)?가결/u.test(s)) {
    const hit = s.match(/심의한\s*안건\s*\d+\s*건을?\s*모두\s*(?:수정)?가결/u)?.[0] ?? s.slice(0, 32);
    defects.push({
      code: "CRAFT_ADMIN_AGENDA_COUNT_FILLER",
      slot,
      quote: hit,
      reason: "독자의 투자 판단과 무관한 위원회 전체 안건 수('심의한 안건 9건을 모두 수정가결') 행정 사족이 들어갔습니다.",
      suggestedPattern: "행정 안건 총수 대신 해당 사업지의 연면적·용적률·공공기여·준공 목표 등 핵심 사업 수치를 서술",
    });
  }
  if (slot.endsWith(".zoneA") && /\([^()\n]{12,60}\s*기준\)\s*[.。]/u.test(s)) {
    const hit = s.match(/\([^()\n]{12,60}\s*기준\)\s*[.。]/u)?.[0] ?? s.slice(-40);
    defects.push({
      code: "CRAFT_INLINE_PAREN_FOOTNOTE",
      slot,
      quote: hit,
      reason: "기사 문장 끝에 긴 괄호 각주('(... 실적·면적 기준).')가 붙어 신문 문장 호흡을 해쳤습니다.",
      suggestedPattern: "괄호 각주 대신 '롯데물산 집계 기준 2025년 오피스 공실률은 0%대였습니다'처럼 자연스러운 본문 주어·관형절로 풀어서 서술",
    });
  }
  if (slot.endsWith(".zoneB") && /실거래[·ㆍ\s]*호가\s*대조표에서/u.test(s)) {
    const hit = s.match(/실거래[·ㆍ\s]*호가\s*대조표에서/u)?.[0] ?? "실거래·호가 대조표에서";
    defects.push({
      code: "CRAFT_UNPROVIDED_TABLE_REFERENCE",
      slot,
      quote: hit,
      reason: "독자가 갖고 있지 않은 '실거래·호가 대조표에서' 확인하라고 지시해 바로 실행하기 어렵습니다.",
      suggestedPattern: "'중개인에게 인근 유사 규모 실거래 내역을 요청해 ~을 비교하십시오' 또는 실제 공적 서류(지구단위계획 결정도서·임대차계약서)를 지정",
    });
  }
  if (slot.endsWith(".zoneB") && CRAFT_THIRD_PARTY_DOC_REQUEST_RE.test(s)) {
    const hit = s.match(CRAFT_THIRD_PARTY_DOC_REQUEST_RE)?.[0] ?? s.slice(0, 36);
    defects.push({
      code: "CRAFT_THIRD_PARTY_DOC_REQUEST",
      slot,
      quote: hit,
      reason: "뉴스 속 타사의 비공개 계약서·자금수지표·양수대금 일정을 독자에게 요청·대조하라고 지시해 실제로 실행할 수 없습니다.",
      suggestedPattern: "검토 중인 매물이나 보유 자산의 임대차계약서·대출 제안서·건축물대장·등기부·자금계획표 등 독자가 직접 확보 가능한 서류로 교체",
    });
  }
  if (
    slot.endsWith(".zoneB") &&
    /매출\s*연동\s*임대(?:료|차)/u.test(s) &&
    !/(?:조항|특약|조건|방식)이\s*있(?:다면|는\s*경우)/u.test(s)
  ) {
    const hit = s.match(/[^.!?]{0,20}매출\s*연동\s*임대(?:료|차)[^.!?]{0,20}/u)?.[0] ?? "매출 연동 임대료";
    defects.push({
      code: "CRAFT_UNQUALIFIED_TURNOVER_RENT",
      slot,
      quote: hit,
      reason: "30억~300억 일반 상가·근생 빌딩은 확정 보증금·고정 월세가 대부분인데 단서 없이 백화점·쇼핑몰식 '매출 연동 임대료'를 전제했습니다.",
      suggestedPattern: "1~2층 리테일 업종의 고정 월세 부담 능력·외국인 유입 동선을 점검하거나, 반드시 '매출 연동 특약이 있는 매장이라면' 단서를 명시",
    });
  }
  if (isHeadlineSlot && CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test(s)) {
    const hit = s.match(CRAFT_STATISTICIAN_HEADLINE_JARGON_RE)?.[0] ?? s.slice(0, 36);
    defects.push({
      code: "CRAFT_STATISTICIAN_HEADLINE_JARGON",
      slot,
      quote: hit,
      reason: "표지 또는 카드 제목에 통계표 원장 용어·결손 고백·합쇼체('중앙값', '표본', '통건물', '잠정 신고', '매입 예시', '%p 차', '~습니다')가 들어갔습니다.",
      suggestedPattern: "[고유명 지역·주체]…[핵심 숫자 1~2개 + 능동 동사/명사 결론]의 한국 경제지 1면 제목(14~34자)으로 재작성",
    });
  }
}

function checkReassembledChunksZeroSlop(
  chunks: readonly string[] | undefined,
  primaryText: string,
  slot: string,
  defects: EditorialCraftDefect[],
): void {
  if (!chunks || chunks.length === 0) return;
  const joinedSpace = normalizeSurfaceForZeroSlopScan(chunks.join(" "));
  const joinedTight = normalizeSurfaceForZeroSlopScan(chunks.join(""));
  const normPrimary = normalizeSurfaceForZeroSlopScan(primaryText);
  if (joinedSpace && joinedSpace !== normPrimary) {
    checkNewsletterZeroSlopSlot(joinedSpace, `${slot}Chunks`, true, defects);
  }
  if (joinedTight && joinedTight !== normPrimary && joinedTight !== joinedSpace) {
    checkNewsletterZeroSlopSlot(joinedTight, `${slot}Chunks`, true, defects);
  }
}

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
  if (MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE.test(text)) {
    const hit = text.match(MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE)?.[0] ?? text.slice(0, 24);
    defects.push({
      code: "CRAFT_MULTI_EOK_DECIMAL",
      slot,
      quote: hit,
      reason: "10억 원 이상 금액에 소수점 억 표기가 사용되었습니다(헌법 §3: 10억 미만만 소수 1자리 허용).",
      suggestedPattern: "'91억 9,000만 원', '411억 3,000만 원' 또는 정수 억 단위로 표기",
    });
  }
  if (TEN_THOUSAND_EOK_FORBIDDEN_RE.test(text)) {
    const hit = text.match(TEN_THOUSAND_EOK_FORBIDDEN_RE)?.[0] ?? text.slice(0, 24);
    defects.push({
      code: "CRAFT_TEN_THOUSAND_EOK",
      slot,
      quote: hit,
      reason: "10,000억 원(1조 원) 이상 금액이 억 단위로 표기되었습니다(헌법 §3).",
      suggestedPattern: "'1조 500억 원'처럼 조 + 정수 억 단위로 표기",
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
    checkNewsletterZeroSlopSlot(coverTitle, "cover.title", true, defects);
    checkReassembledChunksZeroSlop(input.coverTitleChunks, coverTitle, "cover.title", defects);
    checkNewsletterZeroSlopSlot(input.coverLead, "cover.lead", false, defects);
    if (input.teaserTitle) {
      checkCommonEditorialHygiene(input.teaserTitle, "teaser.title", defects);
      checkNewsletterZeroSlopSlot(input.teaserTitle, "teaser.title", false, defects);
    }
    (input.teaserBullets ?? []).forEach((tb, ti) => {
      checkCommonEditorialHygiene(tb, `teaser.bullets[${ti}]`, defects);
      checkNewsletterZeroSlopSlot(tb, `teaser.bullets[${ti}]`, false, defects);
    });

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
    const WEAK_CAPTION_OR_TENTATIVE_TAIL_RE =
      /(?:(?:비중|거래액|매출)[^…,:]*%\s*기록|일괄\s*매각도?\s*검토|(?:공실률|비중|점유율)\s*\d+(?:\.\d+)?%(?:대)?|%\s*로\s*가장\s*많았다)$/;
    if (WEAK_CAPTION_OR_TENTATIVE_TAIL_RE.test(coverTitle)) {
      defects.push({
        code: "CRAFT_WEAK_CAPTION_HEADLINE_TAIL",
        slot: "cover.title",
        quote: coverTitle,
        reason: "표지 제목이 실적표 캡션('~% 기록')이나 곁가지 유보어('~일괄 매각도 검토')로 약하게 닫혔습니다.",
        suggestedPattern: "본사건 중심 능동 동사·명사 마감(예: '절반 넘었다', '두 동 한꺼번에 매물로')",
      });
    }
    input.cards.forEach((c, ci) => {
      const ch = String(c.headline ?? "").trim();
      if (WEAK_CAPTION_OR_TENTATIVE_TAIL_RE.test(ch)) {
        defects.push({
          code: "CRAFT_WEAK_CAPTION_HEADLINE_TAIL",
          slot: `cards[${ci}].headline`,
          quote: ch,
          reason: "카드 제목이 실적표 캡션('~% 기록')이나 곁가지 유보어('~일괄 매각도 검토')로 약하게 닫혔습니다.",
          suggestedPattern: "본사건 중심 능동 동사·명사 마감(예: '절반 넘었다', '준공 전 매물로')",
        });
      }
    });

    // R6.2: 표지 vs 1번 카드 첫머리 중복·이중 말줄임표 차단 + 제목 수치 본문 증명
    const extractQuantTokens = (s: string): string[] => {
      const out: string[] = [];
      const re =
        /(?<![0-9.])(\d[\d,]*(?:\.\d+)?)\s*(?:(%p|%|㎡)(?![0-9A-Za-z])|(퍼센트|조(?:\s*원)?|억(?:\s*원)?|만\s*원|층|평)(?![0-9]|당|균|별|사|성|정))/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(s)) !== null) {
        const num = m[1]!.replace(/,/g, "");
        const rawUnit = (m[2] ?? m[3] ?? "").replace(/\s+/g, "");
        const unit = rawUnit
          .replace("퍼센트", "%")
          .replace("조원", "조")
          .replace("억원", "억")
          .replace("만원", "만");
        out.push(`${num}${unit}`);
      }
      return [...new Set(out)];
    };
    const normQuantBody = (s: string): string =>
      String(s ?? "")
        .replace(/,/g, "")
        .replace(/퍼센트\s*포인트/g, "%p")
        .replace(/퍼센트/g, "%")
        .replace(/(\d+(?:\.\d+)?)\s*(조|억|만)\s*원/g, "$1$2")
        .replace(/(\d+(?:\.\d+)?)\s*(%p|%|조|억|만|층|㎡|평)/g, "$1$2");
    const hasQuantInBody = (normBody: string, qt: string): boolean => {
      const escQt = qt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const tailGuard = qt.endsWith("%") && !qt.endsWith("%p") ? "(?![0-9]|p)" : "(?![0-9])";
      return new RegExp(`(?<![0-9.])${escQt}${tailGuard}`).test(normBody);
    };

    if (input.cards.length > 0) {
      const c0Head = String(input.cards[0]!.headline ?? "").trim();
      const covLead = coverTitle.split(/[,…·:]/)[0]?.replace(/\s+/g, "") ?? "";
      const c0Lead = c0Head.split(/[,…·:]/)[0]?.replace(/\s+/g, "") ?? "";
      if (covLead.length >= 4 && covLead === c0Lead) {
        defects.push({
          code: "CRAFT_COVER_CARD1_PREFIX_ECHO",
          slot: "cover.title",
          quote: `${coverTitle} / ${c0Head}`,
          reason: "표지 제목과 1번 카드 제목이 동일한 첫머리 구절로 시작해 지면이 겹칩니다.",
          suggestedPattern: "표지와 1번 카드의 첫머리 주어·각도를 서로 다르게 구성",
        });
      }
      if (coverTitle.includes("…") && c0Head.includes("…")) {
        defects.push({
          code: "CRAFT_DUAL_ELLIPSIS_HEADLINE",
          slot: "cover.title",
          quote: `${coverTitle} / ${c0Head}`,
          reason: "표지 제목과 1번 카드 제목이 모두 말줄임표('…') 경첩을 연달아 사용해 지면이 단조롭습니다.",
          suggestedPattern: "표지 또는 카드 제목 중 최소 하나는 쉼표(,)나 직결 서술형으로 작성",
        });
      }
      const allBodiesNorm = normQuantBody(input.cards.map((c) => c.zoneA).join(" "));
      for (const qt of extractQuantTokens(coverTitle)) {
        if (!hasQuantInBody(allBodiesNorm, qt)) {
          defects.push({
            code: "CRAFT_HEADLINE_STAT_UNSUBSTANTIATED",
            slot: "cover.title",
            quote: qt,
            reason: `표지 제목에 쓴 수치('${qt}')가 카드 본문(zoneA)에서 분모·맥락과 함께 설명되지 않았습니다.`,
            suggestedPattern: "제목에 제시한 모든 숫자는 반드시 본문(zoneA)에 정확한 지표명·분모와 함께 수록",
          });
        }
      }
      input.cards.forEach((c, ci) => {
        const ch = String(c.headline ?? "").trim();
        const cbNorm = normQuantBody(c.zoneA);
        for (const qt of extractQuantTokens(ch)) {
          if (!hasQuantInBody(cbNorm, qt)) {
            defects.push({
              code: "CRAFT_HEADLINE_STAT_UNSUBSTANTIATED",
              slot: `cards[${ci}].headline`,
              quote: qt,
              reason: `카드 ${ci + 1} 제목의 수치('${qt}')가 본문(zoneA)에 등장하지 않습니다.`,
              suggestedPattern: "카드 제목의 핵심 수치를 zoneA 첫 문장에 분모와 함께 직결 서술",
            });
          }
        }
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
      checkNewsletterZeroSlopSlot(line, `briefing[${idx}]`, false, defects);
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
      checkNewsletterZeroSlopSlot(hl, `cards[${idx}].headline`, true, defects);
      checkReassembledChunksZeroSlop(card.headlineChunks, hl, `cards[${idx}].headline`, defects);
      checkNewsletterZeroSlopSlot(zA, `cards[${idx}].zoneA`, false, defects);
      checkNewsletterZeroSlopSlot(zB, `cards[${idx}].zoneB`, false, defects);
      (card.kpiItems ?? []).forEach((kpi, ki) => {
        const kt = String(kpi ?? "").trim();
        checkCommonEditorialHygiene(kt, `cards[${idx}].kpiItems[${ki}]`, defects);
        checkNewsletterZeroSlopSlot(kt, `cards[${idx}].kpiItems[${ki}]`, false, defects);
      });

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
      if (
        /(?:매각\s*희망가|희망\s*매각가)를?\s*(?:확인|대조|비교|올려|조회)|희망가를\s*대조표에\s*올려/u.test(zB) &&
        !/(?:매각\s*)?희망가/u.test(zA)
      ) {
        defects.push({
          code: "CRAFT_UNDISCLOSED_PRICE_ACTION",
          slot: `cards[${idx}].zoneB`,
          quote: zB,
          reason: "기사 본문(zoneA)에 공개된 매각 희망가가 없는데 독자에게 매각 희망가를 확인·대조하라고 지시해 실행할 수 없습니다.",
          suggestedPattern: "본문에 확인된 거론 평당가 구간·준공 전 선매각 일정·개별 대 일괄 매각 구조가 인근 중소형 빌딩 시세·수요에 미치는 영향을 점검하도록 서술",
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
      if (/인근\s+(?:업무|상업|사옥|임대|근생|수익)(?:용|형|수익형)?\s*(?:빌딩|건물|오피스|사옥)$/u.test(p)) {
        defects.push({
          code: "CRAFT_DEALCARD_NON_BENEFIT_HEADER",
          slot: `points[${idx}]`,
          quote: p,
          reason: "장점이 아니라 지역+용도만 적힌 매물 헤더 문구('~인근 업무용 빌딩')가 장점 줄에 들어갔습니다.",
          suggestedPattern: "'지하 2층~지상 8층 전 층 단독 사용'처럼 매수자에게 유리한 구체적 강점으로 교체",
        });
      }
      if (/[·,]\s*(?:연|월)\s*\d+\s*개월$/u.test(p)) {
        defects.push({
          code: "CRAFT_DEALCARD_TRUNCATED_CLAUSE",
          slot: `points[${idx}]`,
          quote: p,
          reason: "'·연 1개월'처럼 뒤의 핵심 명사('무상임대/렌트프리')가 잘려 뜻이 전달되지 않습니다.",
          suggestedPattern: "'전세 층 월세 전환 여력(일부 무상임대)'처럼 의미가 완결된 26자 이내 문구로 작성",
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
      if (body.length > 0 && !hasImPolitePredicateEnding(body)) {
        defects.push({
          code: "CRAFT_IM_INCOMPLETE_SENTENCE",
          slot: `highlights[${idx}].body`,
          quote: body.slice(-45),
          reason: "제안서(IM) 핵심 장점 본문이 명사 토막 개조식으로 끊겨 설득력과 가독성이 떨어집니다.",
          suggestedPattern: "'~입니다/~습니다'로 완결되는 2~3문장 전문가 경어체 해설로 작성",
        });
      }
      if (IM_TRUNCATED_HEADLINE_RE.test(title)) {
        defects.push({
          code: "CRAFT_IM_TRUNCATED_HEADLINE",
          slot: `highlights[${idx}].title`,
          quote: title,
          reason: "소제목이 괄호가 닫히지 않은 채 잘렸거나 연결어('·', '및', '와')로 끊겼습니다.",
          suggestedPattern: "공백 포함 10~26자 이내의 완결된 구절로 소제목을 닫아 작성",
        });
      }
      if (IM_INTERNAL_TOKEN_LEAK_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(IM_INTERNAL_TOKEN_LEAK_RE)?.[0] ?? "내부 토큰";
        defects.push({
          code: "CRAFT_IM_INTERNAL_TOKEN_LEAK",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "시스템 내부 식별자('settled_30d', '표기 필수', '헌법 §')가 고객용 제안서 문장에 노출되었습니다.",
          suggestedPattern: "'확정 30일 기준' 등 고객 눈높이의 자연어 한국어로만 서술",
        });
      }
      if (
        /하방을?\s*(?:탄탄히\s*|든든하게\s*)?(?:지지|받쳐|방어)|공시지가(?:가|로)\s*(?:시세|자산\s*가치|매매가)?[^.\n]{0,20}(?:지지|담보|보장)|바닥을?\s*보장|하방\s*경직성|(?:원금|시세)\s*안전판|안전\s*마진|자본\s*보존/u.test(
          `${title} ${body}`,
        )
      ) {
        defects.push({
          code: "CRAFT_IM_DOWNSIDE_OVERCLAIM",
          slot: `highlights[${idx}].body`,
          quote: body,
          reason: "공시지가 비율 등을 근거로 시세 하방·원금 안전판을 지지·보장한다고 과장 단정했습니다.",
          suggestedPattern: "용도지역·법정 용적률·대지 평당가 등 객관적 토지 개발 제원으로 담백하게 서술",
        });
      }
      if (IM_CROSS_DENOMINATOR_COMPS_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(IM_CROSS_DENOMINATOR_COMPS_RE)?.[0] ?? "단가 분모 불일치";
        defects.push({
          code: "CRAFT_IM_COMPS_DENOMINATOR_MISMATCH",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "본건 연면적 평당가와 비교표본 대지 평당가(또는 그 반대)를 교차 대조해 분모가 불일치합니다(헌법 §3).",
          suggestedPattern: "대지 평당가는 대지 평당가끼리, 연면적 평당가는 연면적 평당가끼리 동일 분모로 비교",
        });
      }
      if (IM_VACANCY_ZERO_OR_CONDITIONAL_CERTAINTY_RE.test(`${title} ${body}`)) {
        const hit =
          `${title} ${body}`.match(IM_VACANCY_ZERO_OR_CONDITIONAL_CERTAINTY_RE)?.[0] ?? "리스크 제로 단정";
        defects.push({
          code: "CRAFT_IM_UNGROUNDED_CERTAINTY",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "'공실 리스크 제로' 또는 '만실 시 고수익 실현 확정'처럼 미래 임대 위험 부재를 단정했습니다.",
          suggestedPattern: "현행 확정 임대차 현황과 공실 호실의 별도 임대 협의 가능성만 객관적으로 서술",
        });
      }
      if (IM_SMALL_SAMPLE_MEDIAN_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(IM_SMALL_SAMPLE_MEDIAN_RE)?.[0] ?? "표본 5건 미만 대표값";
        defects.push({
          code: "CRAFT_IM_SMALL_SAMPLE_MEDIAN",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "표본 5건 미만 실거래 통계에서 중앙값·평균을 대표값으로 단정했습니다(헌법 §3).",
          suggestedPattern: "표본 건수와 단가 범위(최소~최대)만 병기",
        });
      }
      if (IM_JEONSE_CONVERSION_OVERCLAIM_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(IM_JEONSE_CONVERSION_OVERCLAIM_RE)?.[0] ?? "전세 임의 월세 환산";
        defects.push({
          code: "CRAFT_IM_JEONSE_CONVERSION_OVERCLAIM",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "전세보증금을 임의 전환율로 월세·수익률에 환산해 반환 의무를 가렸습니다(Rule 106 · 헌법 §5).",
          suggestedPattern: "만기 시 전세보증금 반환 조건을 먼저 명시하고 월세 전환은 별도 협의 여지로만 서술",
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
      if (Array.from(body).length > 115) {
        defects.push({
          code: "CRAFT_IM_OVERLONG_FACT_DUMP",
          slot: `highlights[${idx}].body`,
          quote: `${body.slice(0, 48)}…`,
          reason: `제안서(IM) 투자 포인트 본문이 너무 깁니다(${Array.from(body).length}자 > 110자). 사실 나열 대신 핵심 장점 1문장(45~95자)으로 압축해야 합니다.`,
          suggestedPattern: "[핵심 수치 1~2개] + [매수자 실질 장점 결론] 1문장(45~95자)으로 단축",
        });
      }
      if (/(?:검토해야\s*합니다|수립이\s*필요합니다|반영해야\s*합니다)\s*[.)]?\s*$/u.test(body)) {
        defects.push({
          code: "CRAFT_IM_HOMEWORK_ENDING",
          slot: `highlights[${idx}].body`,
          quote: body.slice(-36),
          reason: "투자 포인트 카드가 매물 장점 대신 매수자에게 숙제를 떠넘기는 문장('~검토해야 합니다/~필요합니다')으로 끝났습니다.",
          suggestedPattern: "'~임차 구성입니다', '~수익을 더 높일 수 있습니다', '~신축 계획을 수립합니다'처럼 완결 설명문으로 마감",
        });
      }
      if (/지상\s*\d+\s*층[^.·—\n]{0,16}신축부지/u.test(title)) {
        defects.push({
          code: "CRAFT_IM_DEV_TEARDOWN_MISLABEL",
          slot: `highlights[${idx}].title`,
          quote: title,
          reason: "철거 대상 기존 건물의 층수·연면적을 '지상 N층 약 M평 신축부지'로 적어 부지 면적이나 신축 규모로 오독됩니다.",
          suggestedPattern: "'기존 지상 2층 건물(연면적 약 60평)'처럼 철거 대상 기존 건물 현황임을 명확히 표기",
        });
      }
      if (IM_FAR_LIMIT_OVERCLAIM_RE.test(`${title} ${body}`)) {
        const hit = `${title} ${body}`.match(IM_FAR_LIMIT_OVERCLAIM_RE)?.[0] ?? "확인된 용적률";
        defects.push({
          code: "CRAFT_IM_FAR_OVERCLAIM",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "용도지역의 법정 용적률 상한을 필지별 도로·일조·지구단위계획 검증 없이 건축 확정 규모로 단정했습니다.",
          suggestedPattern: "'일반상업지역(법정 용적률 상한 800%)'으로 표기하고 전면 도로 폭·지구단위계획 제한 대조 안내",
        });
      }
      if (/철거\s*부담이?\s*(?:비교적\s*)?(?:낮|적|없|가볍)/u.test(`${title} ${body}`)) {
        const hit =
          `${title} ${body}`.match(/철거\s*부담이?\s*(?:비교적\s*)?(?:낮|적|없|가볍)[가-힣]*/u)?.[0] ??
          "철거 부담";
        defects.push({
          code: "CRAFT_IM_DEMOLITION_COST_OVERCLAIM",
          slot: `highlights[${idx}].body`,
          quote: hit,
          reason: "철거 견적서 없이 기존 건물의 철거 비용·부담이 낮다고 임의 단정했습니다.",
          suggestedPattern: "기존 건물의 층수·연면적 사실만 적고 철거 견적과 명도 일정을 확인해 신축 계획을 세운다고 서술",
        });
      }
      if (
        input.hasRentFree &&
        /(?:잔금(?:일)?|소유권\s*이전)(?:부터|즉시|직후|과\s*동시에)[^.]{0,32}(?:월세|임대료)[^.]{0,24}(?:수령|수취|입금|들어옵)|(?:월세|임대료)[^.]{0,18}전액(?:을)?\s*(?:수령|수취|입금)(?!하(?:지|기)|어렵|않)/u.test(
          `${title} ${body}`,
        )
      ) {
        const hit =
          `${title} ${body}`.match(
            /(?:잔금(?:일)?|소유권\s*이전)(?:부터|즉시|직후|과\s*동시에)[^.]{0,32}(?:수령|수취|입금|들어옵)|(?:월세|임대료)[^.]{0,18}전액(?:을)?\s*(?:수령|수취|입금)/u,
          )?.[0] ?? title;
        defects.push({
          code: "CRAFT_IM_RENTFREE_RECEIPT_OVERCLAIM",
          slot: `highlights[${idx}].title`,
          quote: hit,
          reason: "무상임대(렌트프리) 조건이 포함된 매물인데 잔금일부터 계약 월세 전액을 수령한다고 단정했습니다.",
          suggestedPattern: "'계약 월세 합계 X원 · 렌트프리 N개월'로 표기하고 실투자 수익률과 렌트프리 반영 시 수익률을 함께 안내",
        });
      }
    });

    (input.slideNarratives ?? []).forEach((entry, sIdx) => {
      const slotName =
        typeof entry === "string"
          ? `slideNarratives[${sIdx}]`
          : `slideNarratives.${entry.slot || sIdx}`;
      const narrative = String(typeof entry === "string" ? entry : entry.text ?? "").trim();
      if (!narrative) return;
      checkCommonEditorialHygiene(narrative, slotName, defects);
      if (IM_BUREAUCRATIC_JARGON_RE.test(narrative)) {
        const hit = narrative.match(IM_BUREAUCRATIC_JARGON_RE)?.[0] ?? narrative.slice(0, 32);
        defects.push({
          code: "CRAFT_IM_BUREAUCRATIC_JARGON",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에 등기부·결재문서풍 상투어가 남았습니다.",
          suggestedPattern: "완결된 수석팀장 경어체 문장으로 서술",
        });
      }
      if (IM_INTERNAL_TOKEN_LEAK_RE.test(narrative)) {
        const hit = narrative.match(IM_INTERNAL_TOKEN_LEAK_RE)?.[0] ?? "내부 토큰";
        defects.push({
          code: "CRAFT_IM_INTERNAL_TOKEN_LEAK",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에 시스템 내부 식별자('settled_30d', '표기 필수', '헌법 §')가 노출되었습니다.",
          suggestedPattern: "자연어 한국어('확정 30일 기준')로만 표기",
        });
      }
      if (
        /하방을?\s*(?:탄탄히\s*|든든하게\s*)?(?:지지|받쳐|방어)|공시지가(?:가|로)\s*(?:시세|자산\s*가치|매매가)?[^.\n]{0,20}(?:지지|담보|보장)|바닥을?\s*보장|하방\s*경직성|(?:원금|시세)\s*안전판|안전\s*마진|자본\s*보존/u.test(
          narrative,
        )
      ) {
        defects.push({
          code: "CRAFT_IM_DOWNSIDE_OVERCLAIM",
          slot: slotName,
          quote: narrative.slice(0, 60),
          reason: "슬라이드 해설에서 공시지가 등을 근거로 시세 하방·안전마진을 지지·보장한다고 단정했습니다.",
          suggestedPattern: "객관적 공시지가 추이와 토지 제원만 서술",
        });
      }
      if (IM_CROSS_DENOMINATOR_COMPS_RE.test(narrative)) {
        const hit = narrative.match(IM_CROSS_DENOMINATOR_COMPS_RE)?.[0] ?? narrative.slice(0, 60);
        defects.push({
          code: "CRAFT_IM_COMPS_DENOMINATOR_MISMATCH",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에서 본건과 비교표본의 평당가 분모(대지 vs 연면적)를 섞어 비교했습니다(헌법 §3).",
          suggestedPattern: "동일 분모(대지 평당가 대 대지 평당가, 또는 연면적 평당가 대 연면적 평당가)로 비교",
        });
      }
      if (IM_VACANCY_ZERO_OR_CONDITIONAL_CERTAINTY_RE.test(narrative)) {
        const hit =
          narrative.match(IM_VACANCY_ZERO_OR_CONDITIONAL_CERTAINTY_RE)?.[0] ?? narrative.slice(0, 48);
        defects.push({
          code: "CRAFT_IM_UNGROUNDED_CERTAINTY",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에서 '공실 리스크 제로' 또는 조건부 수익 확정을 단정했습니다.",
          suggestedPattern: "현행 확정 수치와 임대 조건만 정직하게 서술",
        });
      }
      if (IM_FAR_LIMIT_OVERCLAIM_RE.test(narrative)) {
        const hit = narrative.match(IM_FAR_LIMIT_OVERCLAIM_RE)?.[0] ?? narrative.slice(0, 48);
        defects.push({
          code: "CRAFT_IM_FAR_OVERCLAIM",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에서 법정 용적률 상한을 인허가·건축 확정 규모로 단정했습니다.",
          suggestedPattern: "법정 상한임을 밝히고 도로 폭·지구단위계획·조례 대조 조건으로 서술",
        });
      }
      if (IM_SMALL_SAMPLE_MEDIAN_RE.test(narrative)) {
        const hit = narrative.match(IM_SMALL_SAMPLE_MEDIAN_RE)?.[0] ?? "표본 5건 미만 대표값";
        defects.push({
          code: "CRAFT_IM_SMALL_SAMPLE_MEDIAN",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에서 표본 5건 미만 실거래의 중앙값·평균을 단정했습니다(헌법 §3).",
          suggestedPattern: "표본 건수와 단가 범위만 제시",
        });
      }
      if (IM_JEONSE_CONVERSION_OVERCLAIM_RE.test(narrative)) {
        const hit = narrative.match(IM_JEONSE_CONVERSION_OVERCLAIM_RE)?.[0] ?? "전세 임의 월세 환산";
        defects.push({
          code: "CRAFT_IM_JEONSE_CONVERSION_OVERCLAIM",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에서 전세보증금을 임의 전환율로 월세·수익률에 환산했습니다(Rule 106 · 헌법 §5).",
          suggestedPattern: "전세보증금 반환 일정을 먼저 밝히고 임의 월세 환산 수치를 제거",
        });
      }
      if (FORBIDDEN_IM_YIELD_LABEL_RE.test(narrative)) {
        const hit = narrative.match(FORBIDDEN_IM_YIELD_LABEL_RE)?.[0] ?? "수익률 명칭";
        defects.push({
          code: "CRAFT_IM_FORBIDDEN_YIELD_LABEL",
          slot: slotName,
          quote: hit,
          reason: "슬라이드 해설에 헌법 §2 금지 수익률 명칭이 노출되었습니다.",
          suggestedPattern: "'실투자 수익률', '렌트프리 반영 시 X%', '산출 대기'만 사용",
        });
      }
    });
  }

  return {
    passed: defects.length === 0,
    defects,
  };
}

// ── Layer B: 4축 비보상(Non-Compensatory) 독립 반대 심사자 (`min >= 4.0`, 방어문·메타누출 즉시 <= 2.0 철퇴) ──

export const CRAFT_JUDGE_RUBRIC_4AXES = [
  {
    axis: "C1_headlineHookAndSpecificity",
    weight: 0.3,
    score1Ko:
      "통계표 캡션(중앙값·표본·통건물·권역·잠정 신고·매입 예시·%p 차), 결손 고백(미제시·미정·보도엔 없었다), 독자 당부(~는 이르다·대입 못 해), 의문형·합쇼체 종결, 또는 지명만 바꾸면 다른 카드에 붙는 제목",
    score3Ko: "고유명과 숫자는 있으나 낙차·대비·반전이 약해 '그래서 얼마가 어떻게 됐나'가 첫 호흡에 꽂히지 않음",
    score5Ko:
      "한경 집코노미·매경 부동산면 1면 제목 사이에 섞어도 구별되지 않음. 고유명 주어, 핵심 숫자 1~2개, 능동 동사·명사 종결, 확신 수준은 1~2어절 표지로 자연스럽게 녹아 있음",
  },
  {
    axis: "C2_causalDensityAndMoneyLogic",
    weight: 0.25,
    score1Ko:
      "입력 한계 고백('제시된 발췌', '원문 미기재', '제시되지 않아 알 수 없습니다')이나 자기방어 면책문('다만 ~가늠할 수 없습니다', '약정금리가 아닙니다', '~뜻하지는 않습니다')으로 문장을 채우거나 무관한 평균을 억지 접합함",
    score3Ko: "사실은 맞으나 매입가·대출·이자·월세·용적률 인과 연결이 단조로움",
    score5Ko:
      "방어적 변명문 0건! 누가·어디서·무엇을·얼마에로 직진해 돈과 조건의 순서로 맞물리며, 불확실성은 숫자 옆 2~4어절 취재 표지('업계 추산', '심의 통과')로만 깔끔하게 귀속하고 없는 정보는 침묵함(2문장 완결 허용)",
  },
  {
    axis: "C3_naturalKoreanRhythmAndZeroCliche",
    weight: 0.25,
    score1Ko:
      "방어 면책문, 재료 메타 발화, 카드 간 동일 포인트 종결('~확인해 보십시오' 반복), 공문서 한자 개조식('포괄 승계'), 로봇 조어('업종분산 임대형')",
    score3Ko: "문법 오류는 없으나 문장 호흡과 어미가 단조롭고 요약 보고서 냄새가 남음",
    score5Ko:
      "소리 내어 읽어도 막힘이 없고 문장마다 새 사실이 전진하며, 포인트(zoneB)의 확인 서류와 긍정 행동 끝맺음이 카드마다 다채로움",
  },
  {
    axis: "C4_clientReadySendability",
    weight: 0.2,
    score1Ko:
      "본권역 1면에 타 구·비기사(인사 PR·단일 CSV) 침범, 지표명 혼동(매출 비중→공실률), 수익률 분모 혼동, 헌법 §3 금액 표기 위반(0.xx억·10억 이상 소수), 또는 독자가 '뭐가 없다는 거냐'고 되물을 결손 문장",
    score3Ko: "사실 오류는 없으나 일반론 조언이라 중개인이 카톡에서 부연 설명을 덧붙여야 함",
    score5Ko:
      "헌법 §1~§7을 100% 지키면서 수석 중개팀장이 단 한 글자 고치지 않고 VIP 매수자·건물주 카톡방에 즉시 전송 가능",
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

export const CRAFT_JUDGE_SYSTEM_PROMPT = `당신은 한국경제·매일경제 부동산 데스크 출신의 CREDEAL 독립 반대 심사자(Adversarial Chief Copy Judge)입니다.
작성자나 이전 점수를 추측하지 말고, 호의로 점수를 후하게 주지 마십시오.

[최우선 즉시 실격(<= 2.0점 상한) 규칙 — 발견 시 해당 축 1.5~2.0점 이하 강제]
D1 재료·결손 메타 누출: '제시된 발췌', '원문 미기재', '미제시', '보도엔 없었다', '자료에는 빠져', '알 수 없습니다' 등 입력 재료나 데이터 부재를 독자에게 고백한 구절 → C2 <= 2.0, C3 <= 2.0, C4 <= 2.0.
D2 자기방어 면책문: '다만 ~가늠/특정/판단할 수 없습니다', '~뜻하지는 않습니다', '~보여주지는 않습니다', '이 건물의 약정금리가 아닙니다', '~삼기에는 무리가 있습니다 / 이릅니다', '참고치일 뿐입니다', '확정된 것은 아닙니다' 등 독자가 묻지 않은 오해를 방어하는 부정문 → C2 <= 2.0, C3 <= 2.0. (※ 방어적 변명문은 정직성 가산점이 아니라 중대 감점 사유입니다! 원고가 2문장으로 짧게 끝난 것이나 1~2장 편성은 절대 감점하지 마십시오.)
D3 통계표·결손 제목: 제목에 '중앙값·광역 표본·표본·통건물·잠정 신고·매입 예시·%p 차·RTI·LTV·미제시·미정·~는 이르다·대입 못 해' 또는 의문형·합쇼체가 있는 경우 → C1 <= 2.0.
D4 비기사 승격·지표 혼동·헌법 위반: 인사 PR이나 단일 실거래 CSV가 카드로 올라왔거나, 지표명이 뒤바뀌었거나(예: 외국인 매출 비중→공실률), 0.xx억·10억 이상 소수점 억 표기가 있는 경우 → C4 <= 1.5.

채점 규칙:
- 각 축(C1~C4)은 1.0 ~ 5.0 사이(0.5 단위)로 원고 전체에서 **가장 약한 구절(weakest span)** 기준으로 채점합니다.
- weakestEvidence 배열에는 4개 축 각각의 최약 구절(slot 경로, 원고에 실제로 존재하는 연속 원문 quote — 생략부호 '...' 금지, 판정 이유 reason, 사실 추가 없는 문형 대안 suggestedPattern)을 기록합니다.
- 방어 면책문·메타 누출에 대한 suggestedPattern은 언제나 '해당 방어 문장 삭제(2문장 완결) 또는 2~4어절 취재 표지로 축약'이어야 하며, 절대 한계 설명을 더 정교하게 쓰라고 제안하지 마십시오.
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
  requireJudgeOutput?: boolean;
}): CraftGateVerdict {
  const threshold = params.passThreshold ?? 4.0;
  const defects: EditorialCraftDefect[] = [...params.deterministicDefects];

  if (!params.judgeOutput) {
    if (params.requireJudgeOutput) {
      defects.push({
        code: "CRAFT_JUDGE_UNAVAILABLE",
        slot: "root",
        quote: "judge_output_null",
        reason: "독립 반대 심사자(Craft Judge) 응답이 누락되어 무심사 통과(Fail-Open)를 차단했습니다.",
        suggestedPattern: "심사 호출 재시도 후 비보상 기준 통과 필요",
      });
      return {
        passed: false,
        minScore: 0,
        weightedAverage: 0,
        scores: null,
        failedAxes: ["JUDGE_UNAVAILABLE"],
        defects,
      };
    }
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
입력된 초안은 팩트·블라인드 검증을 통과했으나 편집 품질 심사(Craft 4.0 게이트)에서 반려되었습니다.
반드시 아래 원칙으로 **1회 정밀 퇴고**를 수행하십시오:
1. 잠긴 원천 팩트(LockedFacts)의 숫자·지명·당사자·기준일·수익률 분모·인도 시제('잔금 시 명도' 등)·공개 경계는 단 한 글자도 바꾸거나 새로 창작하지 마십시오.
2. 결함이 방어 면책문('다만 ~알 수 없습니다', '~뜻하지는 않습니다', '약정금리가 아닙니다', '~무리가 있습니다')이나 재료 메타 누출('제시된 발췌', '원문 미기재', '미제시')이면 그 문장이나 구절을 **고쳐 쓰지 말고 과감히 삭제**하십시오! 지운 자리를 다른 한계 설명으로 채우지 마십시오(본문이 2문장으로 끝나도 됩니다).
3. 결함이 통계표·결손 제목이면 [고유명 지역·주체]…[핵심 숫자 1~2개 + 능동 동사/명사 결론]의 한국 경제지 1면 제목(14~34자)으로 새로 쓰십시오.
4. 의문문 표지('~어떨까/볼까'), 인턴 보고투 브리핑('~확인했습니다/정리했습니다'), 카드 간 동일 포인트 종결('~확인해 보십시오' 반복), 공문서 개조식('포괄 승계', '양면 접도 기반'), 0.xx억 및 10억 이상 소수점 억 표기('91.9억' → '91억 9,000만 원')를 완전히 제거하십시오.
5. 합격한 슬롯은 그대로 유지하고 원래 초안과 동일한 JSON 스키마 전체를 순수 JSON으로 반환하십시오.`;

export function buildEditorialCraftRepairUserPrompt(params: {
  kind: DeliverableCraftKind;
  lockedFactsSummary: string;
  draftJson: string;
  defects: readonly EditorialCraftDefect[];
}): string {
  return [
    `[산출물 종류] ${params.kind}`,
    `\n[잠긴 원천 팩트 (여기 없는 숫자·지명·당사자·조건 추가 절대 금지)]\n${params.lockedFactsSummary}`,
    `\n[Craft 4.0 반려 결함 목록 — 아래 슬롯을 집중 개작하십시오]\n${JSON.stringify(params.defects)}`,
    `\n[현재 초안 JSON]\n${params.draftJson}`,
    `\n위 결함을 모두 해소한 최종 JSON만 반환하십시오.`,
  ].join("\n");
}
