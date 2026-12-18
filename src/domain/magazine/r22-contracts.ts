/**
 * @file src/domain/magazine/r22-contracts.ts
 * @description CREDEAL R2.2 공통 계약 — 원천·시각·권역·주기·편집·월간차트·승인·전달 단일 규격.
 *
 * - Unicode NFC 코드포인트 기반 정밀 글자 수 검증(절단/폰트축소 금지)
 * - 일간 3장, 주간·월간 기본 4장(일반판 3~5장), 간편판 3장
 * - 표지 길이: 일간 12~23자, 주간 12~30자, 월간 12~35자
 * - 브리핑: 3줄 × 44자 이내, 카드 제목 44자 이내, 해설 96자 이내 완결 2문장(불변 사실문 + 예산 맞춤 조언)
 * - 월간 전용 서로 다른 실측 그래픽 2개(참고치·단일지표·빈시계열 차단)
 * - CycleId / PeriodKey 분리 및 7대 권역 + 서울 공통(48고유 조합/주기) 검증
 */

import { createHash } from "node:crypto";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "./types";

export const R22_CONTRACT_VERSION = "p1.assembly.r2" as const;

export const R22_COPY_BUDGET = {
  coverMinNfc: 12,
  coverMaxNfc: {
    daily: 23,
    weekly: 26,
    monthly: 26,
    special: 23,
  },
  briefingMaxNfc: 44,
  briefingTargetMinNfc: 24,
  briefingTargetMaxNfc: 40,
  cardTitleMaxNfc: 44,
  cardTitleTargetMaxNfc: 24,
  cardFactTargetMinNfc: 28,
  cardFactTargetMaxNfc: 52,
  cardActionTargetMinNfc: 20,
  cardActionTargetMaxNfc: 38,
  cardShortActionTargetMinNfc: 16,
  cardShortActionTargetMaxNfc: 28,
  cardBriefMaxNfc: 96,
  maxExactNumberRepeats: 2,
} as const;

export type SourceUsagePurpose =
  | "discovery"
  | "store"
  | "extract"
  | "sendToModel"
  | "quote"
  | "derive"
  | "display";

export type EditionLifecycleStatus =
  | "pre_generation"
  | "draft"
  | "checking"
  | "needs_review"
  | "ready_for_approval"
  | "approved"
  | "published";

export type R22ReviewReasonCode =
  | "UNBOUND_CLAIM"
  | "CONTEXT_MISMATCH"
  | "PARTIAL_SOURCE"
  | "CHART_PAIR_INCOMPLETE"
  | "ANCHOR_MISSING"
  | "CHECK_INCOMPLETE"
  | "REVISION_CONFLICT"
  | "APPROVAL_STALE"
  | "CARD_COUNT"
  | "COPY_OVERFLOW"
  | "RIGHTS_BLOCKED"
  | "NO_ELIGIBLE_SOURCE"
  | "CHANNEL_DUPLICATE"
  | "BRIEFING_FORMAT";

export interface R22ReviewReason {
  code: R22ReviewReasonCode;
  slotId?: string;
  message: string;
  required?: number;
  available?: number;
  actionHint?: string;
}

export interface UnifiedEditionReviewResult {
  contractVersion: typeof R22_CONTRACT_VERSION;
  status: EditionLifecycleStatus;
  readyForApproval: boolean;
  deliveryAllowed: boolean;
  reasons: R22ReviewReason[];
  draftVersion: number;
  approvalVersion?: string | null;
  evidenceDigest: string;
  message: string;
}

export const R22_CANONICAL_8_REGIONS = [
  "gbd",
  "seongsu",
  "ybd",
  "mapo",
  "songpa",
  "bundang",
  "cbd",
  "seoul_all",
] as const;

export type R22CanonicalRegionKey = (typeof R22_CANONICAL_8_REGIONS)[number];

export interface RegionScopeSpec {
  interestRegionLabel: string;
  regionKey: R22CanonicalRegionKey | "unsupported";
  codeSet: readonly string[];
  scopeLabel: string;
  scopeVersion: string;
  assetScope: "whole_building" | "retail" | "office" | "mixed" | "na";
  population: "whole_ge5" | "whole_30_500";
}

export const SEOUL_25_SIGUNGU_CODES: readonly string[] = [
  "11110", "11140", "11170", "11200", "11215",
  "11230", "11260", "11290", "11305", "11320",
  "11350", "11380", "11410", "11440", "11470",
  "11500", "11530", "11545", "11560", "11590",
  "11620", "11650", "11680", "11710", "11740",
] as const;

export const R22_REGION_SCOPE_MAP: Readonly<Record<R22CanonicalRegionKey, RegionScopeSpec>> = {
  gbd: {
    interestRegionLabel: "강남·서초",
    regionKey: "gbd",
    codeSet: ["11680", "11650"],
    scopeLabel: "서울특별시 강남구·서초구",
    scopeVersion: "r22.1-gbd",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  seongsu: {
    interestRegionLabel: "성수·서울숲",
    regionKey: "seongsu",
    codeSet: ["11200"],
    scopeLabel: "서울특별시 성동구(성수·서울숲·왕십리)",
    scopeVersion: "r22.1-seongsu",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  ybd: {
    interestRegionLabel: "여의도·영등포",
    regionKey: "ybd",
    codeSet: ["11560"],
    scopeLabel: "서울특별시 영등포구(여의도·당산)",
    scopeVersion: "r22.1-ybd",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  mapo: {
    interestRegionLabel: "마포·홍대",
    regionKey: "mapo",
    codeSet: ["11440"],
    scopeLabel: "서울특별시 마포구(홍대·합정·서교)",
    scopeVersion: "r22.1-mapo",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  songpa: {
    interestRegionLabel: "송파·잠실·문정",
    regionKey: "songpa",
    codeSet: ["11710"],
    scopeLabel: "서울특별시 송파구(잠실·문정·풍납)",
    scopeVersion: "r22.1-songpa",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  bundang: {
    interestRegionLabel: "분당·판교",
    regionKey: "bundang",
    codeSet: ["41135"],
    scopeLabel: "경기도 성남시 분당구(분당·판교)",
    scopeVersion: "r22.1-bundang",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  cbd: {
    interestRegionLabel: "종로·중구(도심)",
    regionKey: "cbd",
    codeSet: ["11110", "11140"],
    scopeLabel: "서울특별시 종로구·중구",
    scopeVersion: "r22.1-cbd",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
  seoul_all: {
    interestRegionLabel: "서울 전체",
    regionKey: "seoul_all",
    codeSet: SEOUL_25_SIGUNGU_CODES,
    scopeLabel: "서울특별시 25개 자치구 전체(분당구 41135 제외)",
    scopeVersion: "r22.1-seoul25",
    assetScope: "whole_building",
    population: "whole_ge5",
  },
};

/**
 * Unicode NFC 정규화 후 코드포인트 단위 문자 수를 반환한다.
 */
export function countNfcCodepoints(text: string | null | undefined): number {
  const clean = String(text ?? "").normalize("NFC").replace(/\r\n?/g, "\n").trim();
  return Array.from(clean).length;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(String(text ?? "").normalize("NFC"), "utf8").digest("hex");
}

export function splitIntoCompleteSentences(text: string): string[] {
  const clean = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 96자 계약에 맞는 완결 2문장을 구성한다.
 * - 사실문(`factLine`)은 바이트/문자 단위로 불변 보존한다(임의 절단 금지).
 * - 남은 글자 예산(`96 - countNfcCodepoints(factLine) - 1`)에 맞는 조언 문장 후보를 선택한다.
 */
export function fitAdviceToRemainingBudget(params: {
  factLine: string;
  preferredAdvice: string;
  fallbackAdvices?: readonly string[];
  maxTotalChars?: number;
}): {
  ok: boolean;
  factLine: string;
  actionLine: string;
  brief: string;
  totalChars: number;
  factChars: number;
  remainingBudget: number;
  overflowChars: number;
} {
  const maxTotal = params.maxTotalChars ?? 96;
  const factLine = String(params.factLine ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  const factChars = countNfcCodepoints(factLine);
  const remainingBudget = maxTotal - factChars - 1;
  const candidates = [params.preferredAdvice, ...(params.fallbackAdvices ?? [])]
    .map((c) => String(c ?? "").normalize("NFC").replace(/\s+/g, " ").trim())
    .filter((c) => c.length > 0 && /[다요죠][.!?]$/u.test(c));

  for (const cand of candidates) {
    const candChars = countNfcCodepoints(cand);
    if (candChars <= remainingBudget) {
      const brief = `${factLine} ${cand}`.trim();
      const totalChars = countNfcCodepoints(brief);
      if (totalChars <= maxTotal) {
        return {
          ok: true,
          factLine,
          actionLine: cand,
          brief,
          totalChars,
          factChars,
          remainingBudget,
          overflowChars: 0,
        };
      }
    }
  }

  const fallbackAction = candidates[0] ?? String(params.preferredAdvice ?? "").normalize("NFC").trim();
  const brief = fallbackAction ? `${factLine} ${fallbackAction}`.trim() : factLine;
  const totalChars = countNfcCodepoints(brief);
  return {
    ok: false,
    factLine,
    actionLine: fallbackAction,
    brief,
    totalChars,
    factChars,
    remainingBudget,
    overflowChars: Math.max(0, totalChars - maxTotal),
  };
}

export function fixInv07AssetTypeInText(
  text: string,
  assetHint?: "오피스" | "중대형 상가" | "상가",
): string {
  const clean = text
    .normalize("NFC")
    .replace(/,\s*서울\s+9\.90%/g, ", 서울 중대형 상가 평균 9.90%")
    .replace(/,\s*경기\s+11\.97%/g, ", 경기 중대형 상가 평균 11.97%")
    .replace(/,\s*전국\s+14\.68%/g, ", 전국 중대형 상가 평균 14.68%")
    .replace(/,\s*서울\s+5\.38%/g, ", 서울 오피스 평균 5.38%")
    .replace(/경기\s*상가\s*평균(?=(?:은|이|도|과|와|보다|을|를|\s|\()*(?:11\.97%|\(11\.97%\)))/g, "경기 중대형 상가 평균");
  if (!/서울\s*평균/.test(clean)) return clean;
  if (/(?:오피스|상가)\s*서울\s*평균|서울\s*(?:오피스|중대형\s*상가|소규모\s*상가|상가)\s*평균/.test(clean)) {
    return clean;
  }
  const hasRetailWord = /중대형\s*상가|소규모\s*상가|상가\s*공실|상가/.test(clean);
  const hasOfficeWord = /오피스/.test(clean);
  return clean.replace(/서울\s*평균(\s*[^\s.,!?]{0,6}\s*\d+\.\d+%)?/g, (full, tail) => {
    const tailStr = String(tail ?? "");
    let inferred: "오피스" | "중대형 상가" | "상가";
    if (assetHint) {
      inferred = assetHint;
    } else if (/9\.90%/.test(tailStr)) {
      inferred = "상가";
    } else if (/5\.38%/.test(tailStr)) {
      inferred = "오피스";
    } else if (hasRetailWord && !hasOfficeWord) {
      inferred = "상가";
    } else if (hasOfficeWord && !hasRetailWord) {
      inferred = "오피스";
    } else if (/9\.90%/.test(clean) && !/5\.38%/.test(clean)) {
      inferred = "상가";
    } else if (/5\.38%/.test(clean) && !/9\.90%/.test(clean)) {
      inferred = "오피스";
    } else if (/뚝섬|성수|청담|압구정|신촌|천호|망원|홍대/.test(clean)) {
      inferred = "상가";
    } else {
      inferred = "오피스";
    }
    return full.replace(/서울\s*평균/, `서울 ${inferred} 평균`);
  });
}

/**
 * 결정론적 표지 제목 예산 압축기 (`headline <= maxNfc`, `R22_COPY_BUDGET`).
 * - 공문서식 '2026년 3분기' 접두 및 '%·' 접합(`INV-15`, `INV-16`)을 선제 교정한다.
 */
export function compressHeadlineToBudget(headline: string, maxNfc: number): string {
  let s = String(headline ?? "")
    .normalize("NFC")
    .replace(/^(?:20\d{2}|'\d{2}|\d{2})년\s*[1-4]분기\s*/u, "")
    .replace(/^(?:한국부동산원|부동산원|한국은행|국회예산정책처|부동산플래닛|CBRE(?:\s*코리아)?)\s*[,:]?\s*/u, "")
    .replace(/[,·\s]*(?:\(\s*)?(?:참고값|참고치)(?:\s*\))?/gu, "")
    .replace(/(\d+층)\s+안(?=\s|수정|조건부|가결|$)/gu, "$1 계획안")
    .replace(/(11월\s*)?(?:한은\s*)?기준금리(?:를|가|는)?\s*(?:연\s*)?3\.25%\s*인상/g, "$1기준금리 연 3.25% 상향")
    .replace(/11월\s*(?:연\s*)?3\.25%\s*인상/g, "11월 기준금리 연 3.25% 상향")
    .replace(/(?<!테크노밸리)판교\s*오피스(?=\s*(?:공실(?:률)?\s*)?4\.10%)/g, "판교테크노밸리 오피스")
    .replace(/(?<!중대형\s)(?<!소규모\s)상가(?=\s*(?:공실(?:률)?\s*)?(?:4\.87|26\.40|4\.37|16\.05|0\.60|17\.45|7\.92|9\.90|11\.97)%)/g, "중대형 상가")
    .replace(/↑/g, " 상승")
    .replace(/↓/g, " 하락")
    .replace(/%포인트/g, "%p")
    .replace(/…|\.{2,}/g, ", ")
    .replace(/(?<![0-9]),(?=[0-9])/g, ", ")
    .replace(/,(?=[가-힣A-Za-z])/g, ", ")
    .replace(/([가-힣])(\d+(?:\.\d+)?%)/g, "$1 $2")
    .replace(/(\d+(?:\.\d+)?%)·(?=[가-힣])/g, "$1, ")
    .replace(/(\d+\.\d+%)\s+(\d+\.\d+%)/g, "$1·$2")
    .replace(/(중대형\s*상가|소규모\s*상가|상가|오피스)\s+(\d+(?:\.\d+)?%)\s*공실(?:률)?/g, "$1 공실 $2")
    .replace(/(중대형\s*상가|소규모\s*상가|상가|오피스)\s+(저공실|고공실)\s+(\d+(?:\.\d+)?%)/g, "$1 공실 $3 $2")
    .replace(/([가-힣·()]{2,})\s+(\d+\.\d+%)\s+공실(?:률)?$/u, "$1 공실 $2")
    .replace(/(\d+\.\d+%)\s*주목$/u, (_m, pctStr: string) => {
      const num = parseFloat(pctStr);
      if (Number.isFinite(num)) return num <= 5 ? `${pctStr} 양호` : num >= 9 ? `${pctStr} 고공실` : `${pctStr} 보합`;
      return pctStr;
    })
    .replace(/^([가-힣·()]+)\s+대비\s+(?=[가-힣])/u, (m, lhs: string) => (/\d/.test(lhs) ? m : ""))
    .replace(/^(?:오피스|중대형\s*상가|상가)\s*격차,\s*/u, "")
    .replace(/(\d+(?:\.\d+)?%)(?:(?:\s*(?:와|과))?\s*격차)$/u, (_m, pctStr: string, offset, full: string) => {
      const pcts = full.slice(0, offset + pctStr.length).match(/\d+(?:\.\d+)?%/g) ?? [];
      if (pcts.length >= 2) return `${pctStr} 격차`;
      const num = parseFloat(pctStr);
      if (Number.isFinite(num)) return num <= 5 ? `${pctStr} 양호` : num >= 9 ? `${pctStr} 고공실` : `${pctStr} 보합`;
      return `${pctStr} 보합`;
    })
    .replace(/(?:,\s*(?:격차|주의|부담|양호|선별|입지별|권역별|상권별|업종별|세\s*부담)|(?:와|과)\s*(?:운영|관리|선별))$/u, (_m, offset, full: string) => {
      const pcts = full.slice(0, offset).match(/\d+(?:\.\d+)?%/g) ?? [];
      if (pcts.length >= 2) return " 격차";
      const num = pcts.length === 1 ? parseFloat(pcts[0] ?? "") : NaN;
      if (Number.isFinite(num)) return num <= 5 ? " 양호" : num >= 9 ? " 고공실" : " 보합";
      return "";
    })
    .replace(
      /,\s*(?:분당은\s*선별|유지\s*부담|대출\s*부담|조달\s*부담|(?:상가|오피스|금리|임대|세제)\s*(?:부담|주의|우려|강세|약세)|[가-힣·()]+\s*(?:중대형\s*)?(?:상가|오피스|통건물)(?:\s*(?:부담|주의))?)$/u,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();

  const steps: Array<(input: string) => string> = [
    (t) => t.replace(/2026년\s*([1-4]분기|(?:1[0-2]|[1-9])월)/g, "$1").replace(/202\d년\s*/g, ""),
    (t) => t.replace(/한국부동산원\s*(?:R-ONE\s*)?|한국은행\s*(?:ECOS\s*)?/g, ""),
    (t) => t.replace(/공실률/g, "공실"),
    (t) => t.replace(/신규\s*기업대출금리/g, "기업대출금리").replace(/예금은행\s*/g, ""),
    (t) => t.replace(/상업용\s*빌딩/g, "빌딩").replace(/오피스빌딩/g, "오피스"),
    (t) => t.replace(/전년\s*동기\s*대비/g, "전년비").replace(/전월\s*대비/g, "전월비"),
    (t) => t.replace(/통건물\s*실거래\s*/g, "통건물 "),
    (t) => t.replace(/3\.3㎡당/g, "평당"),
    (t) => t.replace(/서울\s*(?:오피스|중대형\s*상가|상가)\s*평균/g, "서울 평균"),
    (t) => t.replace(/경기\s*(?:중대형\s*상가|상가)\s*평균/g, "경기 평균"),
    (t) => t.replace(/기준금리\s*인상/g, "금리 인상").replace(/금리\s*부담\s*확대/g, "금리 부담"),
    (t) => t.replace(/공실\s*격차\s*확대/g, "공실 격차").replace(/대형\s*거래\s*집중/g, "대형 거래"),
    (t) => t.replace(/매입·?보유\s*전략/g, "전략").replace(/임대차·?자금\s*전략/g, "전략").replace(/선별\s*접근\s*필요/g, "선별 접근"),
    (t) => t.replace(/(?<![0-9]),\s*|,(?![0-9])\s*/g, ", ").replace(/\s+대비\s+/g, " vs "),
    (t) => t.replace(/\s*vs\s*절반/g, " 절반").replace(/,\s*서울 평균 절반/g, ", 절반").replace(/,\s*서울 절반/g, ", 절반"),
    (t) => {
      const stripped = t.replace(/\s*(?:격차|부담|현황|추이|전망)\s*$/u, "").trim();
      return /\d+(?:\.\d+)?\s*(?:%p|%)$/.test(stripped) ? t : stripped;
    },
  ];

  for (const fn of steps) {
    if (countNfcCodepoints(s) <= maxNfc) break;
    const next = fn(s).replace(/\s+/g, " ").trim();
    if (
      countNfcCodepoints(next) >= R22_COPY_BUDGET.coverMinNfc &&
      !/\d+(?:\.\d+)?\s*(?:%p|%)$/.test(next)
    ) {
      s = next;
    }
  }

  if (countNfcCodepoints(s) > maxNfc && s.includes(", ")) {
    const lastCommaIdx = s.lastIndexOf(", ");
    if (lastCommaIdx > 0) {
      const prefix = s.slice(0, lastCommaIdx).trim();
      const totalPcts = (s.match(/\d+(?:\.\d+)?%/g) ?? []).length;
      const prefixPcts = prefix.match(/\d+(?:\.\d+)?%/g) ?? [];
      if (
        countNfcCodepoints(prefix) >= R22_COPY_BUDGET.coverMinNfc &&
        countNfcCodepoints(prefix) <= maxNfc &&
        !/\d+(?:\.\d+)?\s*(?:%p|%)$/.test(prefix) &&
        !/[0-9]$/.test(prefix) &&
        (totalPcts === 0 || prefixPcts.length >= 1)
      ) {
        s = prefix;
      } else if (/\d+(?:\.\d+)?%$/.test(prefix) && prefixPcts.length === 1) {
        const pNum = parseFloat(prefixPcts[0] ?? "");
        const shortTail = Number.isFinite(pNum) && pNum <= 5 ? " 양호" : Number.isFinite(pNum) && pNum >= 9 ? " 주의" : " 집계";
        if (countNfcCodepoints(`${prefix}${shortTail}`) <= maxNfc) {
          s = `${prefix}${shortTail}`;
        }
      }
    }
  }

  const withoutDanglingCommaNoun = s
    .replace(
      /,\s*(?:오피스|상가|통건물|공실|금리|세제|대출|거래|비교|분석|(?:상가|오피스|금리|임대|세제)\s*(?:부담|주의|우려|강세|약세))$/u,
      "",
    )
    .trim();
  if (
    withoutDanglingCommaNoun !== s &&
    countNfcCodepoints(withoutDanglingCommaNoun) >= R22_COPY_BUDGET.coverMinNfc &&
    !/\d+(?:\.\d+)?\s*(?:%p|%)$/.test(withoutDanglingCommaNoun)
  ) {
    s = withoutDanglingCommaNoun;
  }

  return s;
}

/**
 * 결정론적 브리핑 1줄 압축 및 `INV-07` 자동 수선기 (`<= 44 NFC`, `EG-01`).
 * - LLM 재호출 없이 기관 보일러플레이트·장황한 어미를 정리해 핵심 수치·주어·시점을 보존한 완결 1문장으로 맞춘다.
 */
export function compressBriefingBulletToBudget(
  bullet: string,
  maxNfc: number = R22_COPY_BUDGET.briefingMaxNfc,
  contextHints?: { assetType?: "오피스" | "중대형 상가" | "상가" },
): string {
  let s = String(bullet ?? "")
    .normalize("NFC")
    .replace(/^[•\-\s]+/u, "")
    .replace(/↑/g, " 상승")
    .replace(/↓/g, " 하락")
    .replace(/%포인트/g, "%p")
    .replace(/…|\.{2,}/g, ", ")
    .replace(/(?<![0-9]),(?=[0-9])/g, ", ")
    .replace(/,(?=[가-힣A-Za-z])/g, ", ")
    .replace(/성수\s+뚝섬/g, "성수(뚝섬)")
    .replace(/([가-힣])(\d+(?:\.\d+)?%)/g, "$1 $2")
    .replace(/([가-힣])해보시길/g, "$1해 보시길")
    .replace(/(?<![0-9'])26년\s*([1-4]분기|(?:1[0-2]|[1-9])월)/g, "2026년 $1")
    .replace(/^예정처\s+(?!(?:는|가|의|에)(?:\s|$))/u, "예정처는 ")
    .replace(/^국토(?:교통)?부의\s+(?=[가-힣·()]+\s*(?:5억|통건물))/u, "국토부 집계 ")
    .replace(/^국토(?:교통)?부\s+(?!(?:는|가|의|에|에서|집계|공개자료|실거래)(?:\s|$|[가-힣]{0,2}(?:\s|$)))/u, "국토부에 따르면 ")
    .replace(/기업대출(?=\s*(?:\(잠정\)|잠정)\s*(?:연\s*)?\d)/g, "기업대출금리")
    .replace(/(11월(?:\s*26일)?\s*(?:한은\s*)?)?기준금리(?:는|가|를)?\s*(?:연\s*)?3\.25%\s*인상/g, "$1기준금리 0.25%p 인상(연 3.25%)")
    .replace(/11월\s*(?:연\s*)?3\.25%\s*인상/g, "11월 기준금리 0.25%p 인상(연 3.25%)")
    .replace(
      /((?:기업대출(?:금리)?|기준금리|국고채\s*\d+년물|회사채[^%\n]{0,10})(?:\(잠정\)|\s+잠정)?[은는이가]?\s*)(?!연\s)(\d+\.\d+%)(?!p|포인트)/g,
      "$1연 $2",
    )
    .replace(
      /(?:한은|한국은행)(?:의|\s*ECOS의?)?\s*((?:20\d{2}년\s*)?(?:\d{1,2}월\s*)?)예금은행\s*((?:신규\s*)?기업대출금리)/g,
      "$1예금은행 $2",
    )
    .replace(
      /(?:한은|한국은행)(?:의)?\s*((?:20\d{2}년\s*)?(?:\d{1,2}월\s*)?(?:신규\s*)?기업대출금리)/g,
      "예금은행의 $1",
    )
    .replace(/([다요죠])[.!?]*\s+입니다\.?$/u, "$1.")
    .replace(/공실은(?=\s+[가-힣0-9(])/g, "공실률은")
    .replace(/([가-힣])해야/g, "$1해야")
    .replace(/\s+/g, " ")
    .trim();

  s = fixInv07AssetTypeInText(s, contextHints?.assetType);

  const ensureCompleteSentence = (txt: string): string => {
    const clean = txt
      .replace(/([다요죠])[.!?]*\s+입니다\.?$/u, "$1.")
      .replace(/[.!?,\s]+$/u, "")
      .trim();
    if (!clean) return "";
    if (/[다요죠]$/.test(clean)) return `${clean}.`;
    return `${clean}입니다.`;
  };

  const steps: Array<(input: string) => string> = [
    (t) => t.replace(/한국부동산원\s*R-ONE(?:의|\s*기준|\s*집계|\s*조사)?(?:에서)?\s*/g, ""),
    (t) => t.replace(/한국부동산원(?:의|\s*기준|\s*집계|\s*조사)?(?:에서)?\s*/g, ""),
    (t) => t.replace(/한국은행\s*ECOS(?:에\s*따르면|\s*기준|\s*공식\s*통계)?(?:에서)?\s*/g, ""),
    (t) =>
      t.replace(
        /국토교통부\s*실거래(?:가\s*공개시스템|공개자료)\s*(?:자체\s*집계\s*)?(?:기준\s*)?/g,
        "국토부 공개자료 ",
      ),
    (t) =>
      t
        .replace(/국회예산정책처(?:\([^)]*\))?(?:에\s*따르면|\s*는)\s*/g, "예정처는 ")
        .replace(/국회예산정책처(?:\([^)]*\))?(?=\s)/g, "예정처"),
    (t) =>
      t
        .replace(/2027~2031년\s*5년간/g, "5년간")
        .replace(/개정세법\s*전체\s*세수가/g, "개정세법으로 세수")
        .replace(/세수가\s+/g, "세수 ")
        .replace(/순증하고,?\s*종부세는/g, "순증, 종부세")
        .replace(/증가할\s*것으로\s*추계했습니다/g, "증가를 추계했습니다"),
    (t) =>
      t
        .replace(/OECD\s*세입통계(?:\([^)]*\))?\s*(?:에서)?/g, "OECD 통계 ")
        .replace(/OECD\s+에서/g, "OECD 통계에서")
        .replace(/2024년\s*기준\s*OECD/g, "2024년 OECD")
        .replace(/상속·증여세\s*비중은/g, "상속·증여세는"),
    (t) => t.replace(/(?:발표에\s*따르면|조사\s*결과|집계\s*결과|공식\s*통계\s*기준)\s*/g, ""),
    (t) => t.replace(/서울특별시\s*/g, "서울 "),
    (t) =>
      t
        .replace(/(?:2026|26)년\s*([1-4]분기)/g, "$1")
        .replace(/(?:2026|26)년\s*((?:1[0-2]|[1-9])월)/g, "$1"),
    (t) => t.replace(/의\s+([1-4]분기)\s+/g, " $1 "),
    (t) => t.replace(/예금은행\s+신규\s+/g, "신규 ").replace(/조사를\s+기준으로\s*/g, ""),
    (t) => t.replace(/상업용\s*빌딩\s*/g, "빌딩 ").replace(/전년\s*동기\s*대비/g, "전년비").replace(/전월\s*대비/g, "전월비").replace(/전분기\s*대비/g, "전분기비"),
    (t) => t.replace(/\(신고기한 내 변동 가능\)/g, ""),
    (t) => t.replace(/\s*(?:를|을)\s*(?:기록했습니다|보였습니다)\.?$/u, "입니다."),
    (t) => t.replace(/\s*(?:로|으로)\s*(?:집계|나타났|확인됐)습니다\.?$/u, "입니다."),
    (t) => t.replace(/수준을\s*유지했습니다\.?$/u, "수준입니다."),
    (t) => t.replace(/대비해\s+/g, "대비 ").replace(/기준으로\s+/g, "기준 "),
    (t) => t.replace(/보도에는\s+(.+)$/u, "보도에서 $1"),
    (t) => t.replace(/임대동향조사에서\s*/g, ""),
    (t) => t.replace(/로\s*(?:올랐|상승했|인상됐)습니다\.?$/u, "입니다.").replace(/기준금리는\s+/g, "기준금리 "),
    (t) => t.replace(/\s*(?:으로|로)\s*(?:집계|조사)됐습니다\.?$/u, "입니다."),
    (t) => t.replace(/한국부동산원의?\s+/g, "").replace(/예금은행의?\s+/g, "은행 "),
    (t) => t.replace(/,\s*11월\s*인상\s*전\s*수치입니다\.?$/u, "입니다.").replace(/,\s*참고(?:값|치)입니다\.?$/u, "입니다."),
    (t) =>
      t
        .replace(/기업대출금리는\s+잠정/g, "기업대출금리 잠정")
        .replace(/기준금리는\s+연/g, "기준금리 연")
        .replace(/상가의\s+/g, "상가 ")
        .replace(/오피스의\s+/g, "오피스 "),
    (t) => t.replace(/\s+[1-4]분기\s+/g, " "),
  ];

  for (const fn of steps) {
    if (countNfcCodepoints(s) <= maxNfc) break;
    const cand = ensureCompleteSentence(fixInv07AssetTypeInText(fn(s).replace(/\s+/g, " ").trim(), contextHints?.assetType));
    if (cand.length >= 14) s = cand;
  }

  return ensureCompleteSentence(s);
}

/**
 * 390px 모바일·21px 큰글씨 모드에서 문장 끝 1어절 고아 줄바꿈('입니다.', '권합니다.' 단독 4행) 방지용 NBSP 결합기.
 * 일반 공백 1칸을 NBSP(`\u00A0`) 1칸으로 치환하므로 NFC 글자 수(`countNfcCodepoints`)가 늘지 않는다.
 */
export function applyKoreanOrphanNbspGuard(text: string): string {
  return String(text ?? "")
    .normalize("NFC")
    .replace(
      /\s+([^\s\u00A0]{0,16}(?:[가-힣]{1,6}니다|[가-힣]{1,5}(?:세요|까요|어요|아요|지요|네요)|달\s*새)[.!?]?)$/u,
      "\u00A0$1",
    );
}

const SHORT_ADVICE_BY_CHANNEL: Readonly<
  Record<
    "buyer" | "owner",
    Readonly<Record<string, readonly string[]>>
  >
> = {
  buyer: {
    real_estate: [
      "관심 건물 실사 자료와 매입가를 확인해 두셔야 합니다.",
      "인근 통건물 실거래가와 승계 조건을 살피실 때입니다.",
      "관심 건물의 임대 현황과 공실을 살펴보시길 권합니다.",
      "건축물대장과 임대차 조건을 살피는 편이 안전합니다.",
      "연면적·대지 단가 기준을 세워 보시면 좋겠습니다.",
    ],
    commercial_trend: [
      "관심 건물 1층 공실과 업종 구성을 확인해 두셔야 합니다.",
      "블록별 임차 수요와 실질 임대료를 살피실 때입니다.",
      "임차 조건과 렌트프리 관행을 비교해 보시길 권합니다.",
      "입점 업종 매출 체력과 만기를 살피는 편이 안전합니다.",
      "배후 동선과 공실 추이를 확인해 보시면 좋겠습니다.",
    ],
    economy_finance: [
      "인수 대출 금리와 이자 부담을 계산해 두셔야 합니다.",
      "고정·변동 금리와 자기자본 비중을 따지실 때입니다.",
      "은행별 대출 한도와 금리를 비교해 보시길 권합니다.",
      "금리 변동을 반영해 수지를 살피는 편이 안전합니다.",
      "순임대수입 대비 이자 기준을 세워 보시면 좋겠습니다.",
    ],
    tax_wealth: [
      "관심 건물 부속토지 과세를 확인해 두셔야 합니다.",
      "관심 건물 부속토지 보유세를 살피실 때입니다.",
      "관심 건물 토지 보유세와 수지를 보시길 권합니다.",
      "관심 건물 부속토지 과세를 살피는 편이 안전합니다.",
      "관심 건물 부속토지 보유세를 살피시면 좋겠습니다.",
    ],
    culture_lifestyle: [
      "앵커 유입과 상권 파급력을 확인해 두셔야 합니다.",
      "집객 동선이 관심 건물로 이어지는지 보실 때입니다.",
      "저층부 업종 재편과 리모델링을 따져 보시길 권합니다.",
      "집객 시설 일정과 유동 변화를 살피는 편이 안전합니다.",
      "외관 개선에 따른 임대 여력을 살피시면 좋겠습니다.",
    ],
  },
  owner: {
    real_estate: [
      "만기 임차인 재계약 조건과 시세를 확인해 두셔야 합니다.",
      "보유 건물 공실 위험과 만기 일정을 살피실 때입니다.",
      "인근 실거래 단가와 자산 가치를 비교해 보시길 권합니다.",
      "임대차 갱신 조건과 유지비를 살피는 편이 안전합니다.",
      "인근 공급 일정과 임차 수요를 살펴보시면 좋겠습니다.",
    ],
    commercial_trend: [
      "만기 임차인 갱신 의향과 임대료를 확인해 두셔야 합니다.",
      "우량 업종 유치 조건과 공실 손익을 살피실 때입니다.",
      "유지비와 임대 조건 조정 폭을 따져 보시길 권합니다.",
      "보유 건물 상권의 업종 흐름을 살피는 편이 안전합니다.",
      "장기 임차 유지를 위한 조건을 맞추시면 좋겠습니다.",
    ],
    economy_finance: [
      "기존 대출 대환 금리와 고정 비중을 확인해 두셔야 합니다.",
      "만기 연장 일정과 상환 여력을 미리 따지실 때입니다.",
      "조달금리 차이와 일부 상환을 비교해 보시길 권합니다.",
      "대환 수수료와 가산금리를 살피는 편이 안전합니다.",
      "순임대수입 대비 이자 추이를 살펴보시면 좋겠습니다.",
    ],
    tax_wealth: [
      "보유·승계 기준과 세 부담을 확인해 두셔야 합니다.",
      "보유·승계별 빌딩 평가 기준을 살피실 때입니다.",
      "보유·승계별 과세와 세후 수지를 보시길 권합니다.",
      "보유·승계 과세 기준을 살피는 편이 안전합니다.",
      "보유·승계별 세후 현금흐름을 살펴보시면 좋겠습니다.",
    ],
    culture_lifestyle: [
      "집객 변화에 맞춰 저층부 업종을 확인해 두셔야 합니다.",
      "보유 건물 외관 개선과 재계약 조건을 살피실 때입니다.",
      "문화·상업 거점과 연계한 임차 유치를 보시길 권합니다.",
      "체류형 업종 수요와 관리비를 살피는 편이 안전합니다.",
      "유동 변화에 맞춘 임차 구성을 준비하시면 좋겠습니다.",
    ],
  },
};

const POSITIVE_SHORT_ADVICE_BY_CHANNEL: Readonly<
  Record<
    "buyer" | "owner",
    Readonly<Record<string, readonly string[]>>
  >
> = {
  buyer: {
    real_estate: [
      "우량 입지 실거래가와 협상 폭을 넓혀 보실 때입니다.",
      "관심 건물 승계 조건과 수익률을 맞춰 보시길 권합니다.",
      "입지별 수급 차이를 활용해 매입 후보를 추리셔야 합니다.",
      "임차 수요가 탄탄한 매물부터 선별하시면 좋겠습니다.",
      "우량 매물 후보를 추려 두시면 협상이 수월해집니다.",
    ],
    commercial_trend: [
      "공실 편차를 활용해 임대·매입 협상력을 높일 때입니다.",
      "수요가 탄탄한 블록의 임대 여력을 보시길 권합니다.",
      "우량 업종 동선 위주로 관심 건물을 추리셔야 합니다.",
      "임대 개선 여지가 큰 매물을 살펴보시면 좋겠습니다.",
      "저공실 블록 기준을 정해 두시면 선별이 쉬워집니다.",
    ],
    economy_finance: [
      "은행별 우대 금리와 인수 대출 조건을 비교하실 때입니다.",
      "유리한 대출 조건으로 매입 구조를 짜 보시길 권합니다.",
      "목표 수익률이 확보되는 금리 조건을 선점하셔야 합니다.",
      "금리 흐름에 맞춰 잔금 조달 조건을 맞추시면 좋겠습니다.",
      "인수 금리 견적을 비교해 두시면 협상이 수월해집니다.",
    ],
    tax_wealth: [
      "관심 건물 부속토지 세후 수익을 보실 때입니다.",
      "관심 건물 부속토지 세후 수지를 보시길 권합니다.",
      "관심 건물 부속토지 보유세를 챙기셔야 합니다.",
      "관심 건물 부속토지 명의 구성을 보시면 좋겠습니다.",
      "부속토지 과세를 확인해 두시면 판단이 쉬워집니다.",
    ],
    culture_lifestyle: [
      "앵커 유입에 따른 관심 건물 저층부 가치를 보실 때입니다.",
      "집객 확장에 맞춘 업종 재편 여력을 보시길 권합니다.",
      "거점 인접 매물의 리모델링 효과를 챙기셔야 합니다.",
      "유동 증가 수혜 블록의 기회를 살펴보시면 좋겠습니다.",
      "동선 수혜 입지를 추려 두시면 선별이 쉬워집니다.",
    ],
  },
  owner: {
    real_estate: [
      "탄탄한 수요에 맞춰 만기 재계약 조건을 맞추실 때입니다.",
      "실거래 흐름과 보유 건물 가치를 비교해 보시길 권합니다.",
      "우량 임차인 장기 유치 조건을 다듬어 두셔야 합니다.",
      "개발 수혜를 반영해 가치 제고안을 짜 보시면 좋겠습니다.",
      "재계약 기준을 미리 정해 두시면 협의가 수월해집니다.",
    ],
    commercial_trend: [
      "낮은 공실 여건을 활용해 재계약 조건을 맞추실 때입니다.",
      "우량 업종 수요에 맞춰 저층부 조건을 보시길 권합니다.",
      "상권 체력을 바탕으로 장기 임차 구성을 다지셔야 합니다.",
      "업종 고도화로 보유 건물 수익을 키워 보시면 좋겠습니다.",
      "임차 구성을 정비해 두시면 수익 관리가 수월해집니다.",
    ],
    economy_finance: [
      "대환 우대 조건과 이자 절감을 보실 때입니다.",
      "대환 우대 조건과 이자 여지를 보시길 권합니다.",
      "만기 전 유리한 고정·변동 대환 기준을 챙기셔야 합니다.",
      "이자 절감분을 건물 가치 개선에 써 보시면 좋겠습니다.",
      "대환 견적을 미리 받아 두시면 조건 조율이 쉬워집니다.",
    ],
    tax_wealth: [
      "보유·승계 기준과 평가 전략을 보실 때입니다.",
      "보유·승계 과세와 세후 수지를 보시길 권합니다.",
      "중장기 보유·승계별 절세 방안을 챙기셔야 합니다.",
      "단계별 보유·승계 세후 구조를 보시면 좋겠습니다.",
      "보유·승계 기준을 정해 두시면 판단이 쉬워집니다.",
    ],
    culture_lifestyle: [
      "집객 호재를 활용해 저층부 브랜드 유치를 보실 때입니다.",
      "외관 개선과 연계해 임대 경쟁력을 높여 보시길 권합니다.",
      "유동 유입에 맞춰 재계약 업종 구성을 정비하셔야 합니다.",
      "체류형 업종 유치로 임대 가치를 키워 보시면 좋겠습니다.",
      "저층부 유치 조건을 정해 두시면 협의가 수월해집니다.",
    ],
  },
};

const NEGATIVE_SHORT_ADVICE_BY_CHANNEL: Readonly<
  Record<
    "buyer" | "owner",
    Readonly<Record<string, readonly string[]>>
  >
> = {
  buyer: {
    real_estate: [
      "관심 건물의 공실과 임대 조건을 확인하셔야 합니다.",
      "인근 실거래 단가와 매입가를 보수적으로 따지실 때입니다.",
      "임대차 내역과 명도 변수를 살피는 편이 안전합니다.",
      "현장 공실 기간과 관리비 부담을 비교해 보시길 권합니다.",
      "관심 건물 공실과 임대차 내역 확인이 먼저입니다.",
    ],
    commercial_trend: [
      "관심 건물 1층 공실과 렌트프리 부담을 확인하셔야 합니다.",
      "상권별 수요 편차를 감안해 임대료를 따지실 때입니다.",
      "입점 업종 매출 체력과 만기를 살피는 편이 안전합니다.",
      "블록별 실질 임대료와 공실 추이를 비교해 보시길 권합니다.",
      "관심 건물 저층부 공실과 업종 확인이 먼저입니다.",
    ],
    economy_finance: [
      "금리 변동을 감안해 인수 대출 완충력을 확인하셔야 합니다.",
      "고정·변동 금리와 자기자본 비중을 따지실 때입니다.",
      "잔금 전 대출 한도와 가산금리를 살피는 편이 안전합니다.",
      "순임대수입 대비 월 이자 한도를 계산해 보시길 권합니다.",
      "인수 대출 이자와 현금흐름 완충력 확인이 먼저입니다.",
    ],
    tax_wealth: [
      "관심 건물 부속토지 과세 구분을 확인하셔야 합니다.",
      "관심 건물 부속토지 보유세와 수지를 따지실 때입니다.",
      "관심 건물 부속토지 과세를 살피는 편이 안전합니다.",
      "세무사와 부속토지 보유세를 점검해 보시길 권합니다.",
      "관심 건물 부속토지 보유세 확인이 먼저입니다.",
    ],
    culture_lifestyle: [
      "집객 동선이 관심 건물까지 이어지는지 확인하셔야 합니다.",
      "개보수 원가와 임대료 회수 기간을 따지실 때입니다.",
      "유행 업종보다 장기 임차 안정성을 살피는 편이 안전합니다.",
      "주변 상권 재편과 공실 위험을 비교해 보시길 권합니다.",
      "관심 건물 주변 유동과 공실 위험 확인이 먼저입니다.",
    ],
  },
  owner: {
    real_estate: [
      "만기 임차인 갱신 일정과 공실 여력을 확인하셔야 합니다.",
      "인근 공급·정비에 따른 동선 변화를 따지실 때입니다.",
      "임대차 만기 분산과 유지비 부담을 살피는 편이 안전합니다.",
      "재계약 조건과 대체 임차 수요를 점검해 보시길 권합니다.",
      "만기 임차인 일정과 공실 완충력 확인이 먼저입니다.",
    ],
    commercial_trend: [
      "만기 임차인 갱신 의향과 실질 임대료를 확인하셔야 합니다.",
      "공실 방어를 위한 임대 조건 조정 폭을 따지실 때입니다.",
      "저층부 업종의 영업 지속성을 살피는 편이 안전합니다.",
      "임차인 유지를 위한 관리·임대 조건을 보시길 권합니다.",
      "저층부 공실 위험과 임차인 갱신 확인이 먼저입니다.",
    ],
    economy_finance: [
      "기존 대출의 만기 대환 금리와 비중을 확인하셔야 합니다.",
      "이자 부담에 대비해 상환·대환 일정을 따지실 때입니다.",
      "만기 전 수수료와 가산금리 차이를 살피는 편이 안전합니다.",
      "순임대수입 대비 이자 완충력을 점검해 보시길 권합니다.",
      "만기 도래 대출의 대환 조건 확인이 먼저입니다.",
    ],
    tax_wealth: [
      "세무사와 보유·승계 과세 기준을 확인하셔야 합니다.",
      "보유·승계 구분과 세 부담을 따지실 때입니다.",
      "세무사와 보유·승계 기준을 살피는 편이 안전합니다.",
      "공시지가와 보유·승계 세 부담을 점검해 보시길 권합니다.",
      "보유·승계 과세 기준과 세액 확인이 먼저입니다.",
    ],
    culture_lifestyle: [
      "동선 변화에 따른 저층부 임차 이탈을 확인하셔야 합니다.",
      "시설 보수비 대비 임대 유지 효과를 따지실 때입니다.",
      "체류형 업종 비중과 공실 방어력을 살피는 편이 안전합니다.",
      "개발 기간 중 임차인 유지 방안을 점검해 보시길 권합니다.",
      "주변 동선 변화와 임차인 이탈 점검이 먼저입니다.",
    ],
  },
};

/**
 * R2.2 96자 계약 준수 및 채널·관점(positive 기회 / neutral 균형 / negative 보수 점검) 정합을 보장하는 짧은 결정론적 자문 폴백 문장을 생성한다.
 */
export function buildShortDeterministicAdvice(
  role: "buyer" | "owner",
  channel: string,
  endingIndex: number,
  stance?: "positive" | "neutral" | "negative",
): string {
  const table =
    stance === "positive"
      ? POSITIVE_SHORT_ADVICE_BY_CHANNEL
      : stance === "negative"
        ? NEGATIVE_SHORT_ADVICE_BY_CHANNEL
        : SHORT_ADVICE_BY_CHANNEL;
  const byRole = table[role] ?? table.buyer;
  const list = byRole[channel] ?? byRole.real_estate;
  return list[Math.abs(endingIndex) % list.length];
}

/**
 * KST 예정 실행 시각과 자료 기준 기간으로 회차 식별자(`cycleId`)와 실행 슬롯 키를 생성한다.
 * 같은 달 1·15·28일 실행이 동일 `periodKey`를 공유하더라도 서로 다른 `cycleId`로 구분된다.
 */
export function buildR22CyclePlanKey(params: {
  cadence: "daily" | "weekly" | "monthly";
  periodKey: string;
  scheduledDateKst: string; // YYYY-MM-DD
  phase: "all" | "ensembles";
  regions: readonly string[];
}): { cycleId: string; slotIdempotencyKey: string; sortedRegions: R22CanonicalRegionKey[] } {
  const allowed = new Set<string>(R22_CANONICAL_8_REGIONS);
  const cleaned = params.regions.map((r) => String(r).trim()).filter(Boolean);
  if (cleaned.length === 0) {
    throw new Error("EMPTY_EXPLICIT_REGIONS");
  }
  for (const r of cleaned) {
    if (!allowed.has(r)) {
      throw new Error(`UNSUPPORTED_REGION:${r}`);
    }
  }
  if (params.phase !== "all" && params.phase !== "ensembles") {
    throw new Error(`INVALID_PHASE:${String(params.phase)}`);
  }
  const sortedRegions = Array.from(new Set(cleaned)).sort() as R22CanonicalRegionKey[];
  const cycleId = `${params.cadence}/${params.periodKey}/${params.scheduledDateKst}`;
  const slotIdempotencyKey = JSON.stringify([cycleId, params.phase, sortedRegions]);
  return { cycleId, slotIdempotencyKey, sortedRegions };
}

/**
 * 발행 시점까지 변조되지 않은 사실문·근거·차트·승인 상태인지 단일 계약으로 판정한다.
 */
export interface R22EditionContractInput {
  cadence: "daily" | "weekly" | "monthly" | "special";
  format?: "standard" | "simple";
  headline: string;
  briefingLines: readonly string[];
  unitIssues: ReadonlyArray<{
    id?: string;
    channel?: string;
    memoTone?: string;
    title: string;
    brief: string;
    source?: string;
    sources?: readonly string[];
    evidence?: string;
    claimIds?: readonly string[];
    factLine?: string;
    lockedFactLineSha256?: string;
    rights?: "allowed" | "unknown" | "blocked";
    sourceReady?: boolean;
    manualConflict?: boolean;
    scopeMismatch?: boolean;
  }>;
  monthlyCharts?: readonly MonthlyRegionalChart[];
  draftVersion?: number;
  synthetic?: boolean;
  isLegacyArchiveReadOnly?: boolean;
  isXlarge?: boolean;
  criticSummary?: {
    requiredChecks: number;
    completedChecks: number;
    s0: number;
    s1: number;
    score?: number | null;
  };
  audienceBound?: boolean;
  asOfIso?: string;
  reviewAfterIso?: string;
  expectedRegionKey?: string;
  actualRegionKey?: string;
  expectedPeriodKey?: string;
  actualPeriodKey?: string;
}

const CHANNEL_TONE_SSOT: Readonly<Record<string, string>> = {
  economy_finance: "amber",
  real_estate: "sky",
  commercial_trend: "mint",
  culture_lifestyle: "lavender",
  tax_wealth: "peach",
};

export function evaluateNewEditionApprovalContract(
  input: R22EditionContractInput,
): UnifiedEditionReviewResult {
  const reasons: R22ReviewReason[] = [];
  const format = input.format ?? "standard";
  const effectiveCadence = input.cadence === "special" ? "daily" : input.cadence;
  const maxCards = effectiveCadence === "daily" || format === "simple" ? 3 : 5;
  const minCards = 3;

  if (input.synthetic) {
    reasons.push({
      code: "UNBOUND_CLAIM",
      message: "합성·예시 원고는 고객에게 발행할 수 없습니다.",
    });
  }

  if (
    input.expectedRegionKey &&
    input.actualRegionKey &&
    input.expectedRegionKey !== input.actualRegionKey
  ) {
    reasons.push({
      code: "CONTEXT_MISMATCH",
      message: `요청 권역(${input.expectedRegionKey})과 실제 근거 권역(${input.actualRegionKey})이 다릅니다.`,
    });
  }

  if (
    input.expectedPeriodKey &&
    input.actualPeriodKey &&
    input.expectedPeriodKey !== input.actualPeriodKey
  ) {
    reasons.push({
      code: "CONTEXT_MISMATCH",
      message: `요청 기간(${input.expectedPeriodKey})과 실제 자료 기간(${input.actualPeriodKey})이 다릅니다.`,
    });
  }

  if (input.asOfIso && input.reviewAfterIso && input.reviewAfterIso <= input.asOfIso) {
    reasons.push({
      code: "APPROVAL_STALE",
      message: "자료 재검토 기한이 경과해 최신 원천 확인이 필요합니다.",
    });
  }

  // 1) 표지 길이
  const hLen = countNfcCodepoints(input.headline);
  const hMax = effectiveCadence === "daily" ? 23 : effectiveCadence === "weekly" ? 30 : 35;
  if (hLen < 12 || hLen > hMax) {
    reasons.push({
      code: "COPY_OVERFLOW",
      slotId: "headline",
      message: `표지 제목은 12~${hMax}자여야 합니다 (현재 ${hLen}자).`,
      required: hMax,
      available: hLen,
    });
  }

  // 2) 시장 브리핑 3줄 × 44자
  if (input.briefingLines.length !== 3) {
    reasons.push({
      code: "BRIEFING_FORMAT",
      slotId: "briefing",
      message: `시장 브리핑은 정확히 3줄이어야 합니다 (현재 ${input.briefingLines.length}줄).`,
      required: 3,
      available: input.briefingLines.length,
    });
  }
  input.briefingLines.forEach((rawLine, idx) => {
    const clean = String(rawLine ?? "").replace(/^[•\-\s]+/, "").normalize("NFC").trim();
    const len = countNfcCodepoints(clean);
    if (!clean || len > 44 || !/[다요죠][.!?]$/u.test(clean)) {
      reasons.push({
        code: len > 44 ? "COPY_OVERFLOW" : "BRIEFING_FORMAT",
        slotId: `briefing[${idx}]`,
        message: `브리핑 ${idx + 1}번 줄은 44자 이내의 완결 문장이어야 합니다 (현재 ${len}자).`,
        required: 44,
        available: len,
      });
    }
  });

  // 3) 카드 수 & 채널 & 개별 카드 규격
  const cards = input.unitIssues;
  if (cards.length < minCards || cards.length > maxCards) {
    reasons.push({
      code: "CARD_COUNT",
      slotId: "unitIssues",
      message: `${effectiveCadence}(${format}) 뉴스 카드는 ${minCards}~${maxCards}장이어야 합니다 (현재 ${cards.length}장).`,
      required: minCards,
      available: cards.length,
    });
  }

  const seenChannels = new Set<string>();
  cards.forEach((card, idx) => {
    const slotId = card.id || `issue[${idx}]`;
    const ch = card.channel ?? "";
    if (ch) {
      if (seenChannels.has(ch)) {
        reasons.push({
          code: "CHANNEL_DUPLICATE",
          slotId,
          message: `같은 호 안에서 채널(${ch})이 중복됐습니다.`,
        });
      }
      seenChannels.add(ch);
      if (effectiveCadence === "daily" && ch === "culture_lifestyle") {
        reasons.push({
          code: "CONTEXT_MISMATCH",
          slotId,
          message: "일간호에는 문화·생활 채널을 편성할 수 없습니다.",
        });
      }
      if (card.memoTone && CHANNEL_TONE_SSOT[ch] && card.memoTone !== CHANNEL_TONE_SSOT[ch]) {
        reasons.push({
          code: "CONTEXT_MISMATCH",
          slotId,
          message: `채널(${ch}) 고정 파스텔 톤(${CHANNEL_TONE_SSOT[ch]})과 일치하지 않습니다.`,
        });
      }
    }

    const titleLen = countNfcCodepoints(card.title);
    if (!card.title.trim() || titleLen > 44) {
      reasons.push({
        code: "COPY_OVERFLOW",
        slotId: `${slotId}.title`,
        message: `카드 제목은 44자 이내여야 합니다 (현재 ${titleLen}자).`,
        required: 44,
        available: titleLen,
      });
    }

    const briefLen = countNfcCodepoints(card.brief);
    const sentences = splitIntoCompleteSentences(card.brief);
    if (briefLen > 96) {
      reasons.push({
        code: "COPY_OVERFLOW",
        slotId: `${slotId}.brief`,
        message: `해설이 ${briefLen - 96}자 깁니다 (최대 96자, 현재 ${briefLen}자). 사실은 두고 조언 문장을 줄여 주세요.`,
        required: 96,
        available: briefLen,
        actionHint: "긴 문장을 96자 이내 2문장으로 교체",
      });
    }
    if (sentences.length !== 2 || !/[다요죠][.!?]$/u.test(card.brief.trim())) {
      reasons.push({
        code: "COPY_OVERFLOW",
        slotId: `${slotId}.brief`,
        message: `해설은 사실문·조언문 2문장으로 완결돼야 합니다 (현재 ${sentences.length}문장).`,
      });
    }

    if (card.lockedFactLineSha256) {
      const actualFact = sentences[0] ?? card.factLine ?? "";
      if (sha256Hex(actualFact) !== card.lockedFactLineSha256) {
        reasons.push({
          code: "UNBOUND_CLAIM",
          slotId: `${slotId}.fact`,
          message: "원천 검증된 사실문 바이트 지문이 변경되어 재검증이 필요합니다.",
        });
      }
    }

    if (card.rights === "blocked" || card.rights === "unknown") {
      reasons.push({
        code: "RIGHTS_BLOCKED",
        slotId,
        message: "원천 사용 권한이 확인되지 않은 기사는 발행할 수 없습니다.",
      });
    }
    if (card.sourceReady === false) {
      reasons.push({
        code: "PARTIAL_SOURCE",
        slotId,
        message: "원천 근거 자료가 아직 준비되지 않았습니다.",
      });
    }
    if (card.scopeMismatch) {
      reasons.push({
        code: "CONTEXT_MISMATCH",
        slotId,
        message: "카드 권역 또는 기간이 호 설정과 다릅니다.",
      });
    }
    if (card.manualConflict) {
      reasons.push({
        code: "REVISION_CONFLICT",
        slotId,
        message: "직접 수정한 문구와 신규 분석 사이에 충돌이 있습니다.",
      });
    }
  });

  // 4) 월간 실측 그래픽 2개 엄격 검사 (일간·주간은 0개)
  const charts = input.monthlyCharts ?? [];
  if (effectiveCadence === "monthly") {
    const validObserved = charts.filter(
      (c) =>
        c &&
        !c.isPlaceholder &&
        c.sourceMode === "public_db" &&
        Boolean(c.authorityLabel && c.authorityLabel.trim()) &&
        Array.isArray(c.series) &&
        c.series.length >= 2 &&
        c.series.every((pt) => Number.isFinite(pt.primaryValue)),
    );
    const distinctChartTypes = new Set(validObserved.map((c) => c.chartType));
    if (charts.length !== 2 || validObserved.length !== 2 || distinctChartTypes.size !== 2) {
      reasons.push({
        code: "CHART_PAIR_INCOMPLETE",
        slotId: "chart:pair",
        message: `월간호는 서로 다른 검증된 실측 그래픽 2개가 필수입니다 (유효 실측 ${validObserved.length}/2개).`,
        required: 2,
        available: validObserved.length,
        actionHint: "실측 두 지표를 다시 확인하거나 자료 도착 후 승인을 재개하세요.",
      });
    }
    if (input.expectedRegionKey) {
      const canonicalChartScope = (rk: string): string => {
        const v = rk.trim().toLowerCase();
        if (v === "mapo" || v === "mapo_yongsan") return "mapo_yongsan";
        if (v === "songpa" || v === "songpa_gangdong") return "songpa_gangdong";
        if (v === "bundang" || v === "bundang_pangyo") return "bundang_pangyo";
        return v;
      };
      const expectedMonthlyKey = canonicalChartScope(String(input.expectedRegionKey));
      for (const c of charts) {
        if (
          c.chartType === "molit_tx_price_trend" &&
          typeof c.regionKey === "string" &&
          c.regionKey.trim() &&
          canonicalChartScope(c.regionKey) !== expectedMonthlyKey
        ) {
          reasons.push({
            code: "CONTEXT_MISMATCH",
            slotId: "chart:region",
            message: `월간 실거래 차트의 권역(${c.regionKey})이 요청 권역(${expectedMonthlyKey})과 다릅니다.`,
          });
        }
      }
    }
  } else if (charts.length > 0) {
    reasons.push({
      code: "CHART_PAIR_INCOMPLETE",
      slotId: "chart:cadence",
      message: "일간·주간 뉴스레터에는 월간 통계 그래픽을 포함할 수 없습니다.",
      required: 0,
      available: charts.length,
    });
  }

  // 5) 비평기·불변식 검사
  if (input.criticSummary) {
    const cs = input.criticSummary;
    if (cs.completedChecks < cs.requiredChecks || cs.score === null) {
      reasons.push({
        code: "CHECK_INCOMPLETE",
        slotId: "critic",
        message: "필수 비평 검사가 완료되지 않아 승인할 수 없습니다.",
        required: cs.requiredChecks,
        available: cs.completedChecks,
      });
    }
    if (cs.s0 > 0 || cs.s1 > 0) {
      reasons.push({
        code: "UNBOUND_CLAIM",
        slotId: "invariants",
        message: `미해결 필수 검증 결함이 남아 있습니다 (S0=${cs.s0}, S1=${cs.s1}).`,
      });
    }
  }

  if (input.audienceBound === false) {
    reasons.push({
      code: "APPROVAL_STALE",
      slotId: "audience",
      message: "승인 시점과 발송 대상 집합이 일치하지 않습니다.",
    });
  }

  const evidenceDigest = sha256Hex(
    JSON.stringify({
      cadence: input.cadence,
      format,
      headline: input.headline,
      briefingLines: input.briefingLines,
      cards: cards.map((c) => ({
        title: c.title,
        brief: c.brief,
        claimIds: c.claimIds ?? [],
      })),
      charts: charts.map((c) => ({
        id: c.id,
        chartType: c.chartType,
        sourceMode: c.sourceMode,
        points: c.series?.map((p) => [p.label, p.primaryValue, p.secondaryValue ?? null]) ?? [],
      })),
    }),
  ).slice(0, 24);

  const hasBlock = reasons.length > 0;
  const status: EditionLifecycleStatus =
    cards.length === 0
      ? "pre_generation"
      : hasBlock
        ? reasons.some((r) => r.code === "CHECK_INCOMPLETE")
          ? "checking"
          : "needs_review"
        : "ready_for_approval";

  return {
    contractVersion: R22_CONTRACT_VERSION,
    status,
    readyForApproval: !hasBlock,
    deliveryAllowed: !hasBlock && !input.synthetic,
    reasons,
    draftVersion: input.draftVersion ?? 1,
    evidenceDigest,
    message: !hasBlock
      ? "모든 근거·분량·차트 기준을 충족해 승인 및 발송이 가능합니다."
      : reasons[0].message,
  };
}
