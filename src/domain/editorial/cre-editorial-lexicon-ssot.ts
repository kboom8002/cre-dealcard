/**
 * @file src/domain/editorial/cre-editorial-lexicon-ssot.ts
 * @description 4대 산출물(부동산뉴스·시장동향·딜카드·제안서 IM) 공용 한국 CRE 편집·어휘·화폐·상투어 차단 단일 SSoT
 *              (헌법 §2·§3·§6·§7 및 Rule 117~120).
 */

import { YIELD_LABELS } from "@/domain/building/mobile-im/yield-set";

export { YIELD_LABELS };

/**
 * 헌법 §2 및 Rule 119:
 * - 딜카드·제안서(IM) 자체 매물 수익률은 `YIELD_LABELS`(`총수익률`, `실투자 수익률`) 및 `렌트프리 반영 수익률` 3종만 허용.
 * - 부동산뉴스에서 외부 언론·리서치 원문에 등장하는 영문 `Cap Rate` 약어를 독자용으로 첫 등장 풀이할 때만
 *   혼동 없는 감정평가 표준 역어 `자본환원율(Cap Rate)`을 사용한다.
 */
export const CAP_RATE_EDITORIAL_GLOSS = "자본환원율(Cap Rate)" as const;
export const CAP_RATE_PLAIN_KO = "자본환원율" as const;

/** 중개사 작업실 UI 노출 금지 외래어·내부 시스템 용어 (헌법 §7 · 초에센셜리즘 어휘 규범) */
export const WORKSPACE_FORBIDDEN_UI_JARGON = [
  "발행",
  "포스처",
  "필터",
  "블라인드",
  "렌더링",
  "파이프라인",
  "파리티",
  "앙상블",
] as const;

/** 헌법 §3: 1억 원 미만 `0.xx억` 비관용 표기 금지 정규식 */
export const SUB_EOK_FORBIDDEN_RE = /(?<![\d,.])0\.\d+\s*억(?:\s*원)?(?:\s*\/\s*평)?/;

/** 헌법 §3: 10억 원 이상 `91.9억` · `411.3억` · `9,221.1억` 소수점 억 표기 금지 정규식 (`10억 미만만 소수 1자리`) */
export const MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE =
  /(?<![\d,.])(?:\d{1,3}(?:,\d{3})+|\d{2,4})\.\d+\s*억(?:\s*원)?(?:\s*\/\s*평)?/;

/** 헌법 §3: 1조 원(10,000억 원) 이상을 `10,500억` · `12,265억`으로 표기 금지 (`1조 500억 원` 변환 필수) */
export const TEN_THOUSAND_EOK_FORBIDDEN_RE =
  /(?<![\d,.])(?:\d{2,3},\d{3}|\d{5,})(?:\.\d+)?\s*억(?:\s*원)?/;

/** 헌법 §3: 4자리 이상 억/만/조 단위의 천 단위 쉼표 누락 금지 정규식 ('2027.09 만기', '2026 조례' 등 비화폐 오탐 제외) */
export const UNCOMMA_4DIGIT_MONEY_RE =
  /(?<![\d,.])(?!(?:19|20)\d{2}\.(?:0?[1-9]|1[0-2])\s)\d{4,}(?:\.\d+)?\s*(?:억(?!제|측)|만(?!기|실|료|점|족|큼|약|일|남|나|든|들|능)|조(?=\s*(?:원|\d)))(?:\s*원)?(?:\s*\/\s*평)?/;

/** 구버전(v10) 기계적 상투 어미 차단 */
export const V10_ROBOTIC_BOILERPLATE_RE = /(?:해당\s*조건을\s*)?차분히\s*확인해\s*두셔야\s*합니다/;

/** 3/3 합의 표준: 표지·카드 제목 끝 AI식 추상 명사 종결 차단 (`…의 간극/대조/시험/변수/잣대/비교선/간격/현장 검증`) */
export const AI_ABSTRACT_HEADLINE_ENDING_RE =
  /(?:의\s+)(?:간극|대조|시험|변수|잣대|비교선|간격|현장\s*검증)\s*[.!?…]*$|(?:\.\.\.|…)\s*[^.…]{0,20}(?:의\s*)?(?:간극|대조|시험|변수|잣대|비교선|간격|현장\s*검증)\s*[.!?…]*$/u;

/** 3/3 합의 표준: 본문 내 `~보도됐습니다` 전달투 및 언론사 주어 호명 차단 (출처는 sourceRefs 칩에 표기) */
export const INLINE_MEDIA_OR_REPORTED_PASSIVE_RE =
  /(?:(?:사례가|것으로|내용이)\s*)?보도됐습니다|소개됐습니다|라고\s*(?:보도했습니다|전했습니다)|(?:조선비즈|뉴시스|연합뉴스|한국경제|매일경제|서울경제|이데일리|머니투데이|아시아경제|파이낸셜뉴스|헤럴드경제|뉴스1|중부일보|SR타임스|SRTIMES)(?:는|가|에\s*따르면|의\s*보도에\s*따르면)/u;

/** 3/3 합의 표준: 비관련 기사를 억지로 가져온 뒤 붙이는 자가부정 면피 문구 차단 */
export const SELF_NEGATING_DISCLAIMER_RE =
  /(?:(?:담보대출\s*금리와는|빌딩\s*(?:담보)?대출과는|상업용\s*빌딩과는)\s*)?별개입니다|주택\s*사례이므로[^.]{0,24}적용할\s*수는?\s*없습니다|일반화할\s*수는?\s*없지만/u;

/** 3/3 합의 표준: 포인트(zoneB) 끝 만능 회피 어미 차단 (`~에 반영할 수 있습니다`) */
export const BOILERPLATE_CAN_REFLECT_ENDING_RE =
  /(?:진입가|협상|매입가|매수가)(?:나\s*협상|과\s*협상)?에\s*반영할\s*수\s*있습니다\.?\s*$/u;

/** 산출물 본문 전체 스캔용 만능 회피 어미 정규식 */
export const BOILERPLATE_CAN_REFLECT_ANYWHERE_RE =
  /(?:진입가|협상|매입가|매수가)(?:나\s*협상|과\s*협상)?에\s*반영할\s*수\s*있습니다/u;

/** Basic IM(Web + PPTX) 요약 하이라이트 금지 만능 상투어 패턴 단일 SSoT */
export const IM_BOILERPLATE_PATTERNS: readonly RegExp[] = [
  /핵심\s*입지\s*및\s*교통\s*인프라\s*기반의\s*자산\s*가치가\s*형성/,
  /현행\s*임대차\s*현황\s*및\s*공실률\s*기반/,
  /현행\s*공법\s*여력을\s*활용한/,
  /시세차익\s*실현이\s*유력/,
  /자산\s*가치\s*완충\s*여력\s*확보/,
  /자본\s*이득이\s*유력/,
  /자가\s*소유\s*전환\s*시\s*연간\s*임대\s*비용\s*절감/,
  /잔여\s*용적률\s*활용\s*및\s*신축\s*개발을\s*통한\s*사업\s*수익\s*실현이\s*가능/,
  /분양\s*또는\s*통\s*매각을\s*통한\s*자본\s*회수\s*시나리오/,
  /직영\s*운영을\s*통한\s*영업이익\(GOP\)\s*기반의\s*실질\s*수익\s*창출/,
  /오퍼레이션\s*효율화\s*및\s*브랜드\s*가치\s*제고/,
  /단기\s*보유\s*후\s*리밸런싱을\s*통한/,
  /인근\s*시세\s*대비\s*합리적\s*매입가\s*확보\s*시/,
  /핵심\s*입지\s*자산$/,
  /안정적\s*임대수익\s*기반\s*투자\s*매물/,
  /대중교통\s*역세권\s*접근성\s*및\s*주변\s*상업\s*인프라\s*우수/,
  /주요\s*도로\s*인접\s*입지/,
  /사옥·가치개선\s*활용\s*검토\s*가능/,
] as const;

export function hasImBoilerplateCopy(text: string): boolean {
  const t = String(text ?? "").trim();
  if (!t) return true;
  return IM_BOILERPLATE_PATTERNS.some((re) => re.test(t));
}

/**
 * 헌법 §3 평당 단가 표준 포매터:
 * - 1억 원 이상: `1.4억 원/평` (10억 이상은 정수 `12억 원/평`)
 * - 1억 원 미만: `7,851만 원/평` (`0.79억/평` 영구 금지)
 */
export function formatCrePyUnitPriceFromKrw(krwPerPyeong: number | null | undefined): string {
  if (krwPerPyeong === null || krwPerPyeong === undefined || !Number.isFinite(krwPerPyeong) || krwPerPyeong <= 0) {
    return "보류";
  }
  if (krwPerPyeong >= 100_000_000) {
    const eok = krwPerPyeong / 100_000_000;
    return `${eok >= 10 ? Math.round(eok).toLocaleString("ko-KR") : eok.toFixed(1)}억 원/평`;
  }
  return `${Math.round(krwPerPyeong / 10_000).toLocaleString("ko-KR")}만 원/평`;
}

/**
 * 헌법 §3 만원 단위 한국어 화폐 단일 SSoT 포매터:
 * - 1억 원 미만: `5,200만 원` (`0.52억` 영구 금지)
 * - 1억~9,999억 9,999만 원: `12억 원` / `12억 3,500만 원` (소수점 억 금지, 천 단위 쉼표)
 * - 1조 원 이상: `1조 원` / `1조 500억 원` (`10,500억` 금지)
 */
export function formatManwonKoConstitution(manwon: number | null | undefined): string {
  if (manwon === null || manwon === undefined || !Number.isFinite(manwon) || manwon === 0) {
    return "";
  }
  const sign = manwon < 0 ? "-" : "";
  const abs = Math.round(Math.abs(manwon));
  if (abs === 0) return "";
  if (abs < 10_000) {
    return `${sign}${abs.toLocaleString("ko-KR")}만 원`;
  }
  if (abs < 100_000_000) {
    const eok = Math.floor(abs / 10_000);
    const rest = abs % 10_000;
    return rest === 0
      ? `${sign}${eok.toLocaleString("ko-KR")}억 원`
      : `${sign}${eok.toLocaleString("ko-KR")}억 ${rest.toLocaleString("ko-KR")}만 원`;
  }
  const jo = Math.floor(abs / 100_000_000);
  const remEok = Math.round((abs % 100_000_000) / 10_000);
  return remEok === 0
    ? `${sign}${jo.toLocaleString("ko-KR")}조 원`
    : `${sign}${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억 원`;
}
