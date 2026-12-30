/**
 * @file src/domain/magazine/v10-realtime-assembler.ts
 * @description CRE DealCard v10 Layer C — 검증 완료 공용 마스터 앙상블과 이슈 원자를 바탕으로
 *              중개인 설정(권역·채널·독자·관점·말투·보유매물)을 < 1초(LLM 0회) 내에 실시간 조합한다.
 *              예외적으로 중개인 현장 메모 반영 / 단일 카드 교체가 요청된 경우에만 Slot-Freeze 경량 호출(luna)을 수행한다.
 */

import { z } from "zod";
import { callMagazineJson } from "@/lib/magazine/llm-guard";
import {
  buildV9SlotFreezeRepairPrompt,
} from "@/ai/prompts/v9/critic-prompts";
import { V9_CRE_TAX_LEASE_FACTSHEET_SSOT } from "@/ai/prompts/v9/cre-tax-lease-factsheet";
import { V9_ACTION_ENDINGS } from "@/ai/prompts/v9/editorial-matrix";
import { finalizeNewsletterDealCommentSSOT } from "./deal-bridge-composer";
import { CHANNEL_FIXED_TONE } from "./issue-clustering";
import { applySingleFrozenSlotReplacement } from "./local-critic-loop";
import {
  checkV9SymmetricInvariants,
  summarizeInvariantSeverity,
  type V9EditionSnapshot,
} from "@/lib/qa/v9-symmetric-invariants";
import { mapPreferredRegionsToStandardCodes } from "@/domain/external/collector-regions";
import type { BrokerStyleProfile } from "./broker-style-memory";
import type { MonthlyRegionalChart } from "./types";
import {
  applyKoreanOrphanNbspGuard,
  countNfcCodepoints,
  fitAdviceToRemainingBudget,
} from "./r22-contracts";
import {
  deriveDashboardRowsFromIssues,
  extractDashboardSourceRefs,
  type MonthlyDashboardRow,
} from "./monthly-dashboard";
import type { SpecificNewsChannelId } from "./news-channels";
import type { AxiosUnitIssue } from "./types";
import type {
  V10AssembledEdition,
  V10IssueAtomRecord,
  V10MasterEnsembleRecord,
  V10VoicePreset,
} from "./v10-ensemble-types";

interface VoiceEndingOption {
  endingId: string;
  phrase: string;
}

const POSITIVE_CALM_ADVISOR_BANK: readonly VoiceEndingOption[] = [
  { endingId: "E1", phrase: "적극 비교해 보시길 권합니다." },
  { endingId: "E2", phrase: "선제적으로 검토해 보실 때입니다." },
  { endingId: "E8", phrase: "정리해 두시면 유리합니다." },
  { endingId: "E5", phrase: "함께 살펴보시면 좋겠습니다." },
  { endingId: "E4", phrase: "먼저 챙겨 두셔야 합니다." },
];

const NEGATIVE_CALM_ADVISOR_BANK: readonly VoiceEndingOption[] = [
  { endingId: "E4", phrase: "면밀히 확인해 두셔야 합니다." },
  { endingId: "E6", phrase: "보수적으로 살피는 편이 안전합니다." },
  { endingId: "E2", phrase: "보수적으로 따져 보실 때입니다." },
  { endingId: "E1", phrase: "꼼꼼히 비교해 보시길 권합니다." },
  { endingId: "E3", phrase: "살피는 일이 먼저입니다." },
];

const VOICE_ENDING_BANK: Readonly<Record<V10VoicePreset, readonly VoiceEndingOption[]>> = {
  calm_advisor: [
    { endingId: "E4", phrase: "차분히 확인해 두셔야 합니다." },
    { endingId: "E6", phrase: "미리 살펴보시는 편이 안전합니다." },
    { endingId: "E2", phrase: "미리 따져 보실 때입니다." },
    { endingId: "E5", phrase: "사전에 확인해 보시면 좋겠습니다." },
    { endingId: "E7", phrase: "차분히 정리해 두셔도 충분합니다." },
  ],
  field_broker: [
    { endingId: "E1", phrase: "현장에서 먼저 챙겨 보시길 권합니다." },
    { endingId: "E3", phrase: "직접 확인하는 일이 먼저입니다." },
    { endingId: "E8", phrase: "미리 비교해 두시면 협의가 수월해집니다." },
    { endingId: "E2", phrase: "현장 자료부터 받아 보실 때입니다." },
    { endingId: "E7", phrase: "핵심 서류부터 확인하시면 됩니다." },
  ],
  yield_focused: [
    { endingId: "E2", phrase: "수익·이자 영향부터 계산하실 때입니다." },
    { endingId: "E4", phrase: "현금흐름 변수를 먼저 따져 두셔야 합니다." },
    { endingId: "E6", phrase: "원가·임대수익 균형을 살피는 편이 정확합니다." },
    { endingId: "E1", phrase: "순임대수입 변화를 견줘 보시길 권합니다." },
    { endingId: "E8", phrase: "수지 기준을 정해 두시면 판단이 쉬워집니다." },
  ],
};

// 반드시 동사 전체 어절(목적어·부사구 뒤 공백 경계 포함)만 안전하게 치환해 '검토차분히' 어절 접합을 원천 차단한다.
const COMPLETE_CLAUSE_TAIL_RE =
  /\s+(?:(?:함께|미리|사전에|차분히|먼저|다시|직접|신중히|보수적으로|면밀히)\s+)*(?:살펴\s*보|받아\s*보|챙겨\s*보|걸어\s*보|알아\s*보|찾아\s*보|짚어\s*보|확인\s*해?\s*보|점검\s*해?\s*보|비교\s*해?\s*보|상의\s*해?\s*보|가늠\s*해?\s*보|파악\s*해?\s*보|검토\s*해?\s*보|정리\s*해?\s*보|따져\s*보|견줘\s*보|살펴|살피|확인|점검|비교|상의|정리|검토|다듬|마련)(?:해|하|하는|어)?\s*(?:보시길\s*권합니다|시길\s*권합니다|보실\s*때입니다|실\s*때입니다|두셔야\s*합니다|보셔야\s*합니다|셔야\s*합니다|보시면\s*좋겠습니다|시면\s*좋겠습니다|두시면\s*(?:좋|유리)합니다|하시는\s*편이\s*(?:안전|정확|유리)합니다|시는\s*편이\s*(?:안전|정확|유리)합니다|해\s*두셔도\s*충분합니다|셔도\s*충분합니다|일이\s*먼저입니다|하시면\s*됩니다|시면\s*됩니다)\.?$/u;

function stripRedundantTimeAdverbs(text: string): string {
  let out = text;
  if (/앞서\s/.test(out)) {
    out = out.replace(/\s+(?:사전에|미리)(?=\s)/g, "");
  }
  if ((out.match(/(?:미리|사전에)/g) ?? []).length >= 2) {
    let seen = false;
    out = out.replace(/(?:미리|사전에)\s+/g, (m) => {
      if (!seen) {
        seen = true;
        return m;
      }
      return "";
    });
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

function detectEndingIdFromText(actionLine: string): string {
  const matched = V9_ACTION_ENDINGS.find((e) => e.detectRe.test(actionLine.trim()));
  return matched?.id ?? "UNRECOGNIZED";
}

function containsAvoidPhrase(text: string, avoidPhrases?: readonly string[]): boolean {
  if (!avoidPhrases || avoidPhrases.length === 0) return false;
  const normalized = text.replace(/\s+/g, " ").trim().toLowerCase();
  return avoidPhrases.some((raw) => {
    const clean = String(raw ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    return clean.length >= 2 && normalized.includes(clean);
  });
}

function buildChannelSafeActionFallbacks(
  role: "buyer" | "owner",
  channel: SpecificNewsChannelId | undefined,
  stance: "positive" | "neutral" | "negative",
  slotIndex: number,
): string[] {
  const isOwner = role === "owner";
  const bankByChannel: Record<string, readonly string[]> = {
    real_estate: isOwner
      ? [
          "보유 건물의 층별 임대 조건과 공실 현황을 비교해 보시길 권합니다.",
          "인근 거래 사례와 호가 흐름을 맞춰 두실 때입니다.",
          "만기 도래 임차인의 재계약 조건을 미리 가늠해 두셔야 합니다.",
        ]
      : [
          "매물의 실제 임대 현황과 주변 공실 격차를 견줘 보시길 권합니다.",
          "같은 권역 유사 면적 사례의 단가 범위를 먼저 비교해 보실 때입니다.",
          "임대수익과 공실 위험 조건을 차분히 대조해 두셔야 합니다.",
        ],
    economy_finance: isOwner
      ? [
          "기존 담보 대출의 만기 및 금리 조건을 먼저 살피는 편이 안전합니다.",
          "이자 비용 변화에 따른 보유 현금흐름을 계산해 보실 때입니다.",
          "변동·고정 금리 조건을 금융기관별로 비교해 두셔야 합니다.",
        ]
      : [
          "인수 대출 금리와 조달 가능 규모를 금융기관별로 견줘 보시길 권합니다.",
          "금리 변동 폭에 따른 순수익 여유분을 먼저 계산해 보실 때입니다.",
          "고정·변동 조건의 상환 부담 차이를 미리 대조해 두셔야 합니다.",
        ],
    tax_wealth: isOwner
      ? [
          "보유 자산의 부속토지 과세 구분과 절세 일정을 세무사와 상의해 보십시오.",
          "증여·상속 및 양도 시점별 세 부담 차이를 먼저 정리해 두실 때입니다.",
          "재산세·종부세 과세 대상 여부를 가늠해 두셔야 합니다.",
        ]
      : [
          "취득 후 보유 단계의 토지 합산 과세 여부를 세무사와 상의해 보십시오.",
          "법인·개인 명의별 취득 및 보유 세 부담 차이를 비교해 보실 때입니다.",
          "예상 세목과 자금 계획 반영 여부를 미리 정리해 두셔야 합니다.",
        ],
    commercial_trend: isOwner
      ? [
          "상권 유동 수요 변화에 맞춰 업종 구성과 임대 조건을 다듬어 보십시오.",
          "주변 상권 집객 흐름에 맞는 임차 유치 방안을 정리해 두실 때입니다.",
          "배후 수요 강점에 따른 적정 임대료 수준을 가늠해 두셔야 합니다.",
        ]
      : [
          "임차 업종별 매출 회복력과 배후 유동 수요를 현장에서 견줘 보십시오.",
          "유동인구 동선에 따른 1층과 상층부 임대 수요를 비교해 보실 때입니다.",
          "상권 경쟁력 지속 여부를 현장 실사로 확인해 두셔야 합니다.",
        ],
    urban_plan: isOwner
      ? [
          "고시 조건과 용적률 변경 일정이 보유 자산에 미치는 영향을 살펴보십시오.",
          "정비·개발 사업의 인허가 단계와 착공 여건을 구분해 보실 때입니다.",
          "인근 개발 완료 시점과 임차 수요 변화를 함께 가늠해 두셔야 합니다.",
        ]
      : [
          "계획 변경 조건부 가결 사항의 실제 인허가 일정을 먼저 살펴보십시오.",
          "정비 구역 지정과 실착공 시점의 시차를 자금 일정에 맞춰 보실 때입니다.",
          "기반시설 부담 조건과 허용 용적률을 공고문으로 확인해 두셔야 합니다.",
        ],
  };
  const fallbackDefault = isOwner
    ? [
        "보유 건물의 임대 조건과 운영 수지를 함께 비교해 보시길 권합니다.",
        "자산 가치 유지를 위한 수선·재계약 일정을 정리해 두실 때입니다.",
      ]
    : [
        "대상 물건의 입지와 수익 조건을 보수적으로 비교해 보시길 권합니다.",
        "인수 조건과 임대 안정성을 현장에서 먼저 대조해 두셔야 합니다.",
      ];
  const baseList = bankByChannel[channel ?? "real_estate"] ?? fallbackDefault;
  const shifted = baseList.map((_, i) => baseList[(slotIndex + i) % baseList.length]);
  if (stance === "negative") {
    return shifted.map((s) =>
      s.replace(/비교해 보시길 권합니다\.$/, "보수적으로 살피는 편이 안전합니다."),
    );
  }
  return shifted;
}

/**
 * `factLine`을 바이트 단위로 동결한 상태에서 `actionLine`의 종결 어조만 브로커 말투(`voicePreset`)에 맞춰 결정론 변환한다.
 * - 단어 경계 전체 술부만 교체하여 어절 접합('검토차분히') 및 재적용 훼손을 차단한다.
 * - 호 안에서 종결어미(E1~E8)가 4연속/중복되지 않도록 `usedEndingIds`를 추적한다.
 * - `avoidPhrases`가 주어지면 회피 문구가 포함된 어미를 건너뛴다.
 */
export function applyVoicePresetDeterministically(
  rawActionLine: string,
  voicePreset: V10VoicePreset,
  slotIndex: number,
  usedEndingIds: Set<string>,
  stance?: "positive" | "neutral" | "negative",
  avoidPhrases?: readonly string[],
): string {
  const clean = stripRedundantTimeAdverbs(String(rawActionLine ?? "").replace(/\s+/g, " ").trim());
  if (!clean) return "";

  const hasAvoidInClean = containsAvoidPhrase(clean, avoidPhrases);
  const currentEndingId = detectEndingIdFromText(clean);
  if (
    !hasAvoidInClean &&
    stance === "positive" &&
    voicePreset === "calm_advisor" &&
    currentEndingId !== "UNRECOGNIZED" &&
    !usedEndingIds.has(currentEndingId) &&
    !/편이\s*안전합니다|피하셔야\s*합니다|차분히\s*확인해\s*두셔야/.test(clean)
  ) {
    usedEndingIds.add(currentEndingId);
    return /[다요죠][.!?]$/.test(clean) ? clean : `${clean.replace(/[.!?]+$/, "")}.`;
  }

  const rawBank =
    stance === "positive" && voicePreset === "calm_advisor"
      ? POSITIVE_CALM_ADVISOR_BANK
      : stance === "negative" && voicePreset === "calm_advisor"
        ? NEGATIVE_CALM_ADVISOR_BANK
        : (VOICE_ENDING_BANK[voicePreset] ?? VOICE_ENDING_BANK.calm_advisor);
  const filteredBank =
    avoidPhrases && avoidPhrases.length > 0
      ? rawBank.filter((b) => !containsAvoidPhrase(b.phrase, avoidPhrases))
      : rawBank;
  const bank = filteredBank.length > 0 ? filteredBank : rawBank;
  let picked = bank[slotIndex % bank.length];
  if (usedEndingIds.has(picked.endingId)) {
    const unused = bank.find((b) => !usedEndingIds.has(b.endingId));
    if (unused) picked = unused;
  }

  if (COMPLETE_CLAUSE_TAIL_RE.test(clean)) {
    const stem = clean.replace(COMPLETE_CLAUSE_TAIL_RE, "").trim();
    // 앞 어절이 완전한 조사(을/를/에/서/와/과/로/부터/까지/도/만/은/는)로 끝날 때만 완전 술부를 결합한다.
    if (stem && /(?:[을를에서와과로도만은는]|부터|까지)$/.test(stem)) {
      usedEndingIds.add(picked.endingId);
      return `${stem} ${picked.phrase}`.replace(/\s{2,}/g, " ").trim();
    }
  }

  if (currentEndingId !== "UNRECOGNIZED") {
    usedEndingIds.add(currentEndingId);
  }
  return /[다요죠][.!?]$/.test(clean) ? clean : `${clean.replace(/[.!?]+$/, "")}.`;
}

export interface BrokerDealBridgeInput {
  id: string;
  title?: string | null;
  region?: string | null;
  address?: string | null;
  gfaPyung?: number | null;
  isCaGatedPrimeAsset?: boolean;
  isDevSite?: boolean;
  hasSelfParking?: boolean;
  hasCreditEvidence?: boolean;
  comment?: string | null;
  sourceContext?: string | null;
}

export interface AssembleEditionInput {
  ensemble: V10MasterEnsembleRecord;
  atomPool: readonly V10IssueAtomRecord[];
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  voicePreset?: V10VoicePreset;
  deals?: readonly BrokerDealBridgeInput[];
  isXlarge?: boolean;
  maxIssues?: number;
  /** 2순위 선호 권역(weekly/monthly 혼합 편성 시)의 검증 완료 마스터 앙상블 근거 원문 */
  secondaryGroundingContext?: string;
  /** 2순위 선호 권역의 검증 완료 마스터 앙상블 스냅샷 카드(폴백 경로 혼합 편성용) */
  secondaryUnitIssuesSnapshot?: readonly AxiosUnitIssue[];
  /** 주간/월간 1기사 이하 앙상블 보강용 타 권역·서울공통 검증 카드 스냅샷 */
  supplementalUnitIssuesSnapshots?: readonly AxiosUnitIssue[];
  /** BYOD 브로커 개인 문체 메모리 (avoidPhrases / recentHeadlines 반영, LLM=0) */
  styleProfile?: BrokerStyleProfile | null;
  /** 직전 발행 호에서 이미 다룬 사건 클러스터 ID (비앵커 슬롯 중복 억제) */
  recentEventClusterIds?: readonly string[];
}

export function serializeMonthlyChartsForGrounding(
  charts?: readonly MonthlyRegionalChart[] | null,
): string {
  if (!charts || charts.length === 0) return "";
  return charts
    .map((c) => {
      const pts = Array.isArray(c.series)
        ? c.series.map((p) => JSON.stringify(p)).join(" ")
        : "";
      const ref = c.referenceLine
        ? `${c.referenceLine.label ?? ""}${
            c.referenceLine.displayValue && !(c.referenceLine.label ?? "").includes(c.referenceLine.displayValue)
              ? `: ${c.referenceLine.displayValue}`
              : ""
          }`
        : "";
      return `[차트:${c.title}] ${c.subtitle ?? ""} ${c.highlightMetric?.label ?? ""}=${c.highlightMetric?.value ?? ""} (${c.highlightMetric?.deltaText ?? ""}) ${ref} ${pts}`;
    })
    .join("\n");
}

export function compactActionForXlarge(factLine: string, actionLine: string): string {
  const cleanFact = String(factLine ?? "").trim();
  let out = String(actionLine ?? "").replace(/\s+/g, " ").trim();
  if (!out || cleanFact.length + out.length <= 102) return out;

  out = out
    .replace(/여러\s*금융기관에서\s*/g, "금융기관별로 ")
    .replace(/(?:함께|미리|사전에|차분히|충분히|우선|먼저|현재|다시|꼼꼼히|철저히)\s+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (cleanFact.length + out.length > 102) {
    out = out
      .replace(/기존\s+임차인의\s*/g, "")
      .replace(/임차인의\s+계약\s*현황을/g, "계약 현황을")
      .replace(/보유\s+건물의\s*/g, "건물 ")
      .replace(/관심\s+건물의\s*/g, "매물 ")
      .replace(/자금\s*계획에\s*/g, "자금에 ")
      .replace(/주변\s+임대료\s*수준과\s*/g, "임대료와 ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }
  return out;
}

function splitIssueFactAction(brief: string): { factLine: string; actionLine: string } {
  const parts = String(brief ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    factLine: parts[0] ?? "",
    actionLine: parts.slice(1).join(" "),
  };
}

function buildCompactBriefingLineFromIssueFact(rawFact: string): string {
  const clean = String(rawFact ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  let out = clean
    .replace(/^한국부동산원의\s*2026년\s*/, "")
    .replace(/^한국부동산원의\s*/, "")
    .replace(/^2026년\s*(?=[1-4]분기)/, "");
  if (/중대형\s*상가/.test(out)) {
    out = out.replace(/(서울|경기)\s+중대형\s+상가\s+평균/g, "$1 평균");
  }
  if (countNfcCodepoints(out) > 44) {
    out = out.replace(/^올해\s+/, "");
  }
  if (countNfcCodepoints(out) > 44) {
    out = out.replace(/^매일경제는\s*|^한국경제는\s*|^매일일보는\s*|^뉴시스는\s*|^아시아경제는\s*|^뉴스1은\s*|^파이낸셜뉴스는\s*/, "");
  }
  return applyKoreanOrphanNbspGuard(out);
}

const CRE_SUBDISTRICT_TOKENS_RE =
  /압구정|청담|테헤란로|논현|도산대로|서초|성수|뚝섬|여의도|영등포역|당산역|마포|망원역|홍대|합정|서촌|명동|도심|종로|중구|잠실|송파|강동|분당역세권|판교테크노밸리/g;

function extractDistinctiveIssueTokens(title: string, brief: string): {
  nums: string[];
  places: string[];
} {
  const hay = `${title} ${brief}`;
  const pcts = hay.match(/\d+\.\d+%/g) ?? [];
  const prices =
    hay.match(/\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|억\s*원|조\s*원)(?!\s*(?:이상|미만|이하))/g) ?? [];
  const places = hay.match(CRE_SUBDISTRICT_TOKENS_RE) ?? [];
  return {
    nums: Array.from(new Set([...pcts, ...prices.map((p) => p.replace(/\s+/g, " ").trim())])),
    places: Array.from(new Set(places)),
  };
}

export function syncBriefingBulletsWithSecondaryBlend(params: {
  bullets: readonly string[];
  replaced?: { title: string; brief: string } | null;
  blended?: { title: string; brief: string } | null;
  isMonthly: boolean;
}): string[] {
  const { bullets, replaced, blended, isMonthly } = params;
  if (!replaced || !blended || bullets.length === 0) return [...bullets];
  const repTokens = extractDistinctiveIssueTokens(replaced.title, replaced.brief);
  const blTokens = extractDistinctiveIssueTokens(blended.title, blended.brief);
  const blNormNums = new Set(blTokens.nums.map((n) => n.replace(/\s+/g, "")));
  const blPlaces = new Set(blTokens.places);

  const replacedOnlyNums = repTokens.nums.filter((n) => !blNormNums.has(n.replace(/\s+/g, "")));
  const replacedOnlyPlaces = repTokens.places.filter((p) => !blPlaces.has(p));
  if (replacedOnlyNums.length === 0 && replacedOnlyPlaces.length === 0) {
    return [...bullets];
  }

  const blendedFact = splitIssueFactAction(blended.brief).factLine || blended.brief;
  const compactBullet = buildCompactBriefingLineFromIssueFact(blendedFact);
  if (!compactBullet || countNfcCodepoints(compactBullet) < 12 || countNfcCodepoints(compactBullet) > 44) {
    return [...bullets];
  }

  const protectedPrefix = isMonthly ? 2 : 0;
  let replacedAny = false;
  return bullets.map((rawLine, idx) => {
    if (replacedAny || idx < protectedPrefix) return rawLine;
    const plain = rawLine.replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
    const hitsNum = replacedOnlyNums.some((n) =>
      plain.replace(/\s+/g, "").includes(n.replace(/\s+/g, "")),
    );
    const hitsPlace = replacedOnlyPlaces.some((p) => plain.includes(p));
    if (!hitsNum && !hitsPlace) return rawLine;
    replacedAny = true;
    return compactBullet;
  });
}

export function dedupeTripleRepeatedHeadlinePriceInBriefing(params: {
  headline: string;
  bullets: readonly string[];
  unitIssues: readonly AxiosUnitIssue[];
  isMonthly: boolean;
}): string[] {
  const { headline, bullets, unitIssues, isMonthly } = params;
  const priceRe = /\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|억\s*원|조\s*원)(?!\s*(?:이상|미만|이하))/g;
  const headlinePrices = Array.from(new Set(headline.match(priceRe) ?? []));
  if (headlinePrices.length === 0) return [...bullets];

  const out = [...bullets];
  const startIdx = isMonthly ? 2 : 0;
  for (const hPrice of headlinePrices) {
    const normPrice = hPrice.replace(/\s+/g, "");
    const matchingBulletIdx = out.findIndex(
      (b, idx) => idx >= startIdx && b.replace(/\s+/g, "").includes(normPrice),
    );
    if (matchingBulletIdx < 0) continue;

    const matchingIssue = unitIssues.find((u) =>
      `${u.title} ${u.brief}`.replace(/\s+/g, "").includes(normPrice),
    );
    if (!matchingIssue) continue;

    const factLine = splitIssueFactAction(matchingIssue.brief).factLine || matchingIssue.brief;
    const parenMatch = factLine.match(
      /\((서울|전국|경기|수도권)\s+(\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|억\s*원|조\s*원))\)/,
    );
    let candidate = "";
    if (parenMatch) {
      const compScope = parenMatch[1];
      const compPrice = parenMatch[2].replace(/\s+/g, " ").trim();
      const periodMatch = factLine.match(/(\d~\d분기|\d{1,2}분기|\d{1,2}월)/);
      const periodPart = periodMatch ? `${periodMatch[1]} ` : "";
      if (/오피스\s*평균\s*거래가/.test(factLine) && /3\.3㎡당/.test(factLine)) {
        candidate = `${periodPart}${compScope} 오피스 평균 거래가는 3.3㎡당 ${compPrice}입니다.`;
      } else if (/평당가|3\.3㎡당/.test(factLine)) {
        candidate = `${periodPart}${compScope} 3.3㎡당 평균 거래가는 ${compPrice}입니다.`;
      } else {
        candidate = `${periodPart}${compScope} 평균 거래가는 ${compPrice}입니다.`;
      }
      candidate = applyKoreanOrphanNbspGuard(candidate.replace(/\s+/g, " ").trim());
    }

    if (!candidate || countNfcCodepoints(candidate) > 44 || candidate.replace(/\s+/g, "").includes(normPrice)) {
      // Fallback: pick another verified issue fact not yet mentioned in briefing bullets
      for (const altIssue of unitIssues) {
        if (altIssue.id === matchingIssue.id) continue;
        const altFact = buildCompactBriefingLineFromIssueFact(
          splitIssueFactAction(altIssue.brief).factLine || altIssue.brief,
        );
        if (
          altFact &&
          countNfcCodepoints(altFact) >= 12 &&
          countNfcCodepoints(altFact) <= 44 &&
          !altFact.replace(/\s+/g, "").includes(normPrice)
        ) {
          candidate = altFact;
          break;
        }
      }
    }

    if (
      candidate &&
      countNfcCodepoints(candidate) >= 12 &&
      countNfcCodepoints(candidate) <= 44 &&
      !candidate.replace(/\s+/g, "").includes(normPrice)
    ) {
      out[matchingBulletIdx] = candidate;
    }
  }
  return out;
}

export function syncMonthlyDashboardWithAssembledEdition(params: {
  baseDashboard: Record<string, unknown> | null;
  cadence: string;
  unitIssues: readonly AxiosUnitIssue[];
  atomPool: readonly V10IssueAtomRecord[];
  stdRegions: readonly string[];
  swap?: {
    replaced: { title: string; brief?: string };
    blended: { title: string; brief?: string; sources?: string[] };
  } | null;
}): Record<string, unknown> | null {
  const { baseDashboard, cadence, unitIssues, atomPool, stdRegions, swap } = params;
  if (cadence !== "monthly" || !baseDashboard || typeof baseDashboard !== "object") {
    return baseDashboard;
  }

  const rawRows = Array.isArray((baseDashboard as { checklistRows?: unknown }).checklistRows)
    ? ((baseDashboard as { checklistRows: MonthlyDashboardRow[] }).checklistRows ?? [])
    : [];
  if (rawRows.length === 0) return baseDashboard;

  let nextRows: MonthlyDashboardRow[] = rawRows.map((r) => ({ ...r }));

  if (swap?.replaced?.title && swap?.blended?.title) {
    const repTitle = swap.replaced.title.trim();
    const repHead = repTitle.slice(0, 10);
    nextRows = nextRows.map((row) => {
      if (
        row.status !== "소식 없음" &&
        (row.summaryText === repTitle ||
          (repHead.length >= 6 && row.summaryText.includes(repHead)))
      ) {
        return {
          ...row,
          summaryText: swap.blended.title.trim().slice(0, 90),
        };
      }
      return row;
    });
  }

  // V-61 톤 불변식 100% 보존: 선택된 이슈의 actionLine이 아닌 검증된 중립 factLine 풀만 사용
  const regionEligibleNeutralPool = atomPool.filter(
    (a) =>
      a.qualityStatus === "verified" &&
      (a.regions.includes("all") ||
        stdRegions.some((code) => atomMatchesStdRegion(a, code))),
  );
  const neutralPoolRows = deriveDashboardRowsFromIssues({
    issues: [],
    poolAtoms: regionEligibleNeutralPool.map((a) => ({
      title: a.title,
      factLine: a.factLine,
      channel: a.channel,
    })),
  });

  nextRows = nextRows.map((row) => {
    if (row.status !== "소식 없음") return row;
    const supp = neutralPoolRows[row.categoryCode];
    if (!supp) return row;
    return {
      ...row,
      status: supp.status,
      summaryText: supp.summaryText,
      ...(supp.metricValue ? { metricValue: supp.metricValue } : {}),
    };
  });

  const existingRefs = Array.isArray((baseDashboard as { sourceRefs?: unknown }).sourceRefs)
    ? ((baseDashboard as { sourceRefs: string[] }).sourceRefs ?? [])
    : [];
  const mergedRefs = extractDashboardSourceRefs({
    monthlyCharts: existingRefs.map((s) => ({ authorityLabel: s })),
    issues: unitIssues.map((u) => ({ sources: u.sources })),
    poolAtoms: regionEligibleNeutralPool,
  });

  return {
    ...baseDashboard,
    checklistRows: nextRows,
    sourceRefs: mergedRefs.length > 0 ? mergedRefs : existingRefs,
  };
}

function expandRegionCodeAliases(stdCode: string): readonly string[] {
  switch (stdCode) {
    case "mapo_yongsan":
    case "mapo":
      return ["mapo_yongsan", "mapo"];
    case "songpa_gangdong":
    case "songpa":
      return ["songpa_gangdong", "songpa", "gangdong"];
    case "bundang_pangyo":
    case "bundang":
      return ["bundang_pangyo", "bundang", "pangyo"];
    default:
      return [stdCode];
  }
}

function atomMatchesStdRegion(atom: V10IssueAtomRecord, stdCode: string): boolean {
  if (!stdCode) return false;
  const aliases = expandRegionCodeAliases(stdCode);
  return atom.regions.some((r) => aliases.includes(String(r).toLowerCase()));
}

function hasVerifiedSecondaryAtomGrounding(
  atom: V10IssueAtomRecord,
  secondaryGroundingContext?: string,
): boolean {
  if (secondaryGroundingContext && secondaryGroundingContext.trim().length > 0) {
    return true;
  }
  const hasSha = Boolean(atom.factLineSha256 && atom.factLineSha256.trim().length > 0);
  const claims = (atom.claimIr as { claims?: unknown } | undefined)?.claims;
  return hasSha && Array.isArray(claims) && claims.length > 0;
}

function scoreAtomForBroker(
  atom: V10IssueAtomRecord,
  targetStdRegions: readonly string[],
  preferredChannels: readonly SpecificNewsChannelId[],
  isFirstAnchor: boolean,
  recentClusterSet?: ReadonlySet<string>,
): number {
  let score = isFirstAnchor ? 10_000 : 0;
  if (targetStdRegions.length > 0) {
    const primaryStd = targetStdRegions[0];
    if (atomMatchesStdRegion(atom, primaryStd)) {
      score += 360;
    } else if (atom.regions.some((r) => targetStdRegions.some((t) => atomMatchesStdRegion({ ...atom, regions: [r] }, t)))) {
      score += 300;
    }
  }
  const chIdx = preferredChannels.indexOf(atom.channel);
  if (chIdx >= 0) {
    score += 120 - chIdx * 10;
  }
  if (atom.licenseKind === "public_stat_open" || atom.licenseKind === "gov_notice_fact") {
    score += 40;
  }
  if (!isFirstAnchor && recentClusterSet?.has(atom.eventClusterId)) {
    score -= 180;
  }
  return score;
}

function extractHeadlineAnchorTokens(headline: string): string[] {
  const pcts = headline.match(/\d+\.\d+%/g) ?? [];
  const regionHits =
    headline.match(
      /성수|뚝섬|청담|신사|압구정|망원|홍대|합정|천호|여의도|영등포|당산|테헤란로|논현|도산|잠실|송파|판교|분당역세권/g,
    ) ?? [];
  return Array.from(new Set([...pcts, ...regionHits]));
}

/**
 * v11.5 마스터 앙상블 판별기 (순수 함수):
 * - 스냅샷 카드에 `v115` 2-Zone 구조체가 하나라도 존재하거나
 * - `groundingContext` 메타 JSON에 `"engine":"v11.5"`가 기록돼 있으면 true.
 * true인 경우 v10 `newsletter_issue_atoms` 덮어쓰기·96자 절삭·기계적 어미 치환을 전면 우회한다.
 */
export function isV115MasterEnsemble(
  ensemble: Pick<V10MasterEnsembleRecord, "unitIssuesSnapshot" | "groundingContext"> | null | undefined,
): boolean {
  if (!ensemble) return false;
  if (
    Array.isArray(ensemble.unitIssuesSnapshot) &&
    ensemble.unitIssuesSnapshot.some((u) => Boolean(u && (u as AxiosUnitIssue).v115))
  ) {
    return true;
  }
  return String(ensemble.groundingContext ?? "").includes('"engine":"v11.5"');
}

function assembleV115CleanPassthrough(
  input: AssembleEditionInput,
  startedAt: number,
  voicePreset: V10VoicePreset,
  desiredCount: number,
  stdRegions: readonly string[],
): V10AssembledEdition {
  const { ensemble } = input;
  const rawBaseIssues: AxiosUnitIssue[] = (ensemble.unitIssuesSnapshot ?? [])
    .filter((u) => ensemble.cadence !== "daily" || u.channel !== "culture_lifestyle")
    .map((u) => ({
      ...u,
      memoTone:
        (u.channel && CHANNEL_FIXED_TONE[u.channel as SpecificNewsChannelId]) ||
        u.memoTone,
    }));

  // P01 F-20 & P07 G-09: 단일 매체·90자 미만 단문 카드를 본문 카드에서 하단 '함께 볼 주요 언론 보도' 아웃링크로 자동 격리
  // (단, 최소 1개의 대표 카드는 항상 본문에 남겨 호 전체가 비어 보이지 않도록 보호)
  const isWeakSingleOrShortCard = (u: AxiosUnitIssue): boolean => {
    const ext = u as AxiosUnitIssue & { clusterCount?: number };
    const bodyText = String(u.v115?.zoneABody ?? u.brief ?? "").trim();
    const isShortBody = bodyText.length > 0 && bodyText.length < 90;
    const distinctSources = new Set(
      (Array.isArray(u.sources) ? u.sources : [])
        .map((s) => String(s ?? "").trim())
        .filter(Boolean),
    );
    const hasPublicSynthesis = Boolean(
      (u.v115?.kpiItems && u.v115.kpiItems.length > 0) ||
        /한국은행|국토부|국토교통부|한국부동산원|서울시|통계청/.test(
          `${u.sources?.join(" ") ?? ""} ${bodyText}`,
        ),
    );
    const isSingleOutletOnly =
      distinctSources.size === 1 && !hasPublicSynthesis && !(ext.clusterCount && ext.clusterCount >= 2);
    return isShortBody || isSingleOutletOnly;
  };

  const strongIssues: AxiosUnitIssue[] = [];
  const quarantinedOutlinks: Array<{ title: string; publisher: string; publishedAtYmd: string; url: string }> = [];
  const fallbackYmd = /^\d{4}-\d{2}-\d{2}/.test(String(ensemble.periodKey ?? ""))
    ? String(ensemble.periodKey).slice(0, 10)
    : new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  for (const cand of rawBaseIssues) {
    const extCand = cand as AxiosUnitIssue & { safeUrl?: string; url?: string };
    const rawUrl = String(extCand.safeUrl ?? extCand.url ?? "").trim();
    const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : "";
    if (isWeakSingleOrShortCard(cand) && safeUrl) {
      quarantinedOutlinks.push({
        title: String(cand.title ?? "").trim(),
        publisher: String(cand.sources?.[0] ?? "주요 언론").trim(),
        publishedAtYmd: fallbackYmd,
        url: safeUrl,
      });
    } else {
      strongIssues.push(cand);
    }
  }
  const baseIssues: AxiosUnitIssue[] =
    strongIssues.length > 0
      ? strongIssues.slice(0, desiredCount)
      : rawBaseIssues.slice(0, Math.min(1, desiredCount));
  const mergedOutlinkHeadlines = (() => {
    const baseOutlinks = Array.isArray(ensemble.outlinkHeadlines) ? [...ensemble.outlinkHeadlines] : [];
    const seenUrls = new Set(baseOutlinks.map((o) => String(o.url ?? "").trim()));
    for (const q of quarantinedOutlinks) {
      if (!seenUrls.has(q.url)) {
        seenUrls.add(q.url);
        baseOutlinks.push(q);
      }
    }
    return baseOutlinks;
  })();

  // Optionally blend at most 1 non-lead v11.5 card from secondary region without touching copy
  const initialBaseCount = baseIssues.length;
  if (
    ensemble.cadence !== "daily" &&
    stdRegions.length >= 2 &&
    Array.isArray(input.secondaryUnitIssuesSnapshot) &&
    input.secondaryUnitIssuesSnapshot.length > 0 &&
    baseIssues.length >= 2
  ) {
    const existingEvents = new Set(baseIssues.map((u) => u.eventClusterId).filter(Boolean));
    const existingIds = new Set(baseIssues.map((u) => u.id));
    const existingChannelsExceptLast = new Set(
      baseIssues.slice(0, -1).map((u) => u.channel),
    );
    const secPick = input.secondaryUnitIssuesSnapshot.find(
      (cand) =>
        Boolean(cand?.v115) &&
        !existingIds.has(cand.id) &&
        !(cand.eventClusterId && existingEvents.has(cand.eventClusterId)) &&
        !existingChannelsExceptLast.has(cand.channel),
    );
    if (secPick) {
      baseIssues[baseIssues.length - 1] = {
        ...secPick,
        memoTone:
          (secPick.channel && CHANNEL_FIXED_TONE[secPick.channel as SpecificNewsChannelId]) ||
          secPick.memoTone,
      };
    }
  } else if (baseIssues.length < 2) {
    // 주간/월간(타 선호권역·서울공통) 및 일간(서울공통 전용, secondaryUnitIssuesSnapshot 제외) 1기사 이하 검증본 보충으로 2~3장 밀도를 확보한다.
    const suppPool: AxiosUnitIssue[] = [
      ...(ensemble.cadence !== "daily" && Array.isArray(input.secondaryUnitIssuesSnapshot)
        ? input.secondaryUnitIssuesSnapshot
        : []),
      ...(Array.isArray(input.supplementalUnitIssuesSnapshots) ? input.supplementalUnitIssuesSnapshots : []),
    ];
    if (suppPool.length > 0) {
      const targetCount = ensemble.cadence === "daily" ? 2 : Math.min(3, Math.max(2, desiredCount));
      const existingEvents = new Set(baseIssues.map((u) => u.eventClusterId).filter(Boolean));
      const existingIds = new Set(baseIssues.map((u) => u.id));
      const existingChannels = new Set(baseIssues.map((u) => u.channel));

      const tryAppend = (requireDistinctChannel: boolean) => {
        for (const cand of suppPool) {
          if (baseIssues.length >= targetCount) break;
          if (!cand?.v115) continue;
          if (existingIds.has(cand.id)) continue;
          if (cand.eventClusterId && existingEvents.has(cand.eventClusterId)) continue;
          if (requireDistinctChannel && cand.channel && existingChannels.has(cand.channel)) continue;
          baseIssues.push({
            ...cand,
            memoTone:
              (cand.channel && CHANNEL_FIXED_TONE[cand.channel as SpecificNewsChannelId]) ||
              cand.memoTone,
          });
          existingIds.add(cand.id);
          if (cand.eventClusterId) existingEvents.add(cand.eventClusterId);
          if (cand.channel) existingChannels.add(cand.channel);
        }
      };

      tryAppend(true);
      if (baseIssues.length < 2) tryAppend(false);
    }
  }

  const rawBriefingBullets = (ensemble.briefingBullets ?? [])
    .slice(0, 3)
    .map((b) => String(b).replace(/^[•\-\s]+/, "").trim())
    .filter((line) => line.length >= 2);
  const briefingLines = [...rawBriefingBullets];
  if (briefingLines.length < 2 && baseIssues.length > initialBaseCount) {
    for (const addedIssue of baseIssues.slice(initialBaseCount)) {
      if (briefingLines.length >= 3) break;
      const cleanTitle = String(addedIssue.title ?? "")
        .replace(/^[•\-\s]+/, "")
        .replace(/[.…]+$/g, "")
        .trim();
      if (!cleanTitle) continue;
      if (briefingLines.some((existing) => existing.includes(cleanTitle.slice(0, 10)))) continue;
      let line = cleanTitle;
      if (countNfcCodepoints(line) > 44) {
        const sliced = Array.from(line.normalize("NFC")).slice(0, 42).join("").trim();
        const lastSpace = sliced.lastIndexOf(" ");
        line = lastSpace >= 14 ? sliced.slice(0, lastSpace).trim() : sliced;
      }
      line = applyKoreanOrphanNbspGuard(line);
      if (line.length >= 4) {
        briefingLines.push(line);
      }
    }
  }
  const briefingBody = briefingLines
    .slice(0, 3)
    .map((b) => `• ${b}`)
    .join("\n");

  const dealComments: Record<string, string> = {};
  for (const deal of (input.deals ?? []).slice(0, 3)) {
    const raw =
      String(deal.comment ?? "").trim() ||
      `${deal.region ?? deal.address ?? "서울 주요권역"} ${deal.title ?? "빌딩"}입니다.`;
    dealComments[deal.id] = finalizeNewsletterDealCommentSSOT(raw, {
      region: deal.region ?? deal.address ?? undefined,
      gfaPyung: deal.gfaPyung ?? undefined,
      isCaGatedPrimeAsset: deal.isCaGatedPrimeAsset,
      isDevSite: deal.isDevSite,
      hasSelfParking: deal.hasSelfParking,
      hasCreditEvidence: deal.hasCreditEvidence,
      audienceRole: ensemble.audienceRole,
      sourceContext: deal.sourceContext ?? undefined,
    });
  }

  return {
    headline: ensemble.headline,
    alternativeHeadlines: (ensemble.alternativeHeadlines ?? []).slice(0, 2),
    briefingTitle: "",
    briefingBody,
    unitIssues: baseIssues,
    dealComments,
    monthlyCharts: ensemble.cadence === "monthly" ? (ensemble.monthlyCharts ?? []) : [],
    monthlyDashboard: ensemble.cadence === "monthly" ? ensemble.monthlyDashboard : null,
    marketDataStrip: ensemble.marketDataStrip ?? null,
    outlinkHeadlines: mergedOutlinkHeadlines,
    meta: {
      assembledFromEnsemble: true,
      ensembleId: ensemble.id,
      periodKey: ensemble.periodKey,
      regionKey: ensemble.regionKey,
      cadence: ensemble.cadence,
      audienceRole: ensemble.audienceRole,
      toneStance: ensemble.toneStance,
      voicePreset,
      llmCalls: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      s0Violations: 0,
      fallbackToDefaultIssues: false,
    },
  };
}

/**
 * 순수 메모리 결정론 조립 (LLM 호출 0회, <30ms):
 * 1) `v11.5` 검증본이면 레거시 `atomPool`/96자 절삭/기계적 어미를 전면 우회하고 원문을 무손실 패스스루
 * 2) 레거시 `v10` 검증본이면 기존 표지 앵커 보호 + `actionVariants` + `S0=0` 검사 유지
 */
export function assembleBrokerEditionFromEnsemble(
  input: AssembleEditionInput,
): V10AssembledEdition {
  const startedAt = Date.now();
  const { ensemble } = input;
  const voicePreset: V10VoicePreset = input.voicePreset ?? "calm_advisor";
  const preferredChannels: readonly SpecificNewsChannelId[] =
    Array.isArray(input.preferredChannels) && input.preferredChannels.length > 0
      ? input.preferredChannels
      : ["real_estate", "economy_finance", "tax_wealth", "commercial_trend"];
  const desiredCount = Math.max(
    1,
    Math.min(
      input.maxIssues ?? (ensemble.cadence === "daily" ? 3 : 4),
      ensemble.cadence === "daily" ? 3 : 5,
    ),
  );

  const stdRegions = mapPreferredRegionsToStandardCodes(input.preferredRegions);

  if (isV115MasterEnsemble(ensemble)) {
    return assembleV115CleanPassthrough(input, startedAt, voicePreset, desiredCount, stdRegions);
  }
  const headlineAnchors = extractHeadlineAnchorTokens(ensemble.headline);
  const atomById = new Map(input.atomPool.map((a) => [a.id, a]));

  // 표지 수치/권역 앵커와 연결된 원자를 1순위로 고정 보호
  const anchorAtomIds = new Set<string>();
  for (const defId of ensemble.defaultAtomIds) {
    const atom = atomById.get(defId);
    if (!atom) continue;
    const hay = `${atom.title} ${atom.factLine}`;
    if (headlineAnchors.some((tok) => hay.includes(tok))) {
      anchorAtomIds.add(defId);
    }
  }
  if (anchorAtomIds.size === 0 && ensemble.defaultAtomIds[0]) {
    anchorAtomIds.add(ensemble.defaultAtomIds[0]);
  }

  const avoidPhrases = input.styleProfile?.avoidPhrases ?? [];
  const recentClusterSet = new Set(
    (input.recentEventClusterIds ?? []).map((id) => String(id).trim()).filter(Boolean),
  );

  const rankedAtoms = [...input.atomPool]
    .filter(
      (a) =>
        a.qualityStatus === "verified" &&
        (ensemble.cadence !== "daily" || a.channel !== "culture_lifestyle"),
    )
    .sort((a, b) => {
      const sa = scoreAtomForBroker(
        a,
        stdRegions,
        preferredChannels,
        anchorAtomIds.has(a.id),
        recentClusterSet,
      );
      const sb = scoreAtomForBroker(
        b,
        stdRegions,
        preferredChannels,
        anchorAtomIds.has(b.id),
        recentClusterSet,
      );
      return sb - sa;
    });

  const buildStyledIssueFromAtom = (
    atom: V10IssueAtomRecord,
    idx: number,
    usedEndingIds: Set<string>,
  ): AxiosUnitIssue => {
    const baseAction =
      atom.actionVariants[ensemble.audienceRole]?.[ensemble.toneStance] ||
      atom.actionVariants.buyer.neutral ||
      "";
    const rawStyledAction = applyVoicePresetDeterministically(
      baseAction,
      voicePreset,
      idx,
      usedEndingIds,
      ensemble.toneStance,
      avoidPhrases,
    );
    const compactedAction = input.isXlarge
      ? compactActionForXlarge(atom.factLine, rawStyledAction)
      : rawStyledAction;
    const channelFallbacks = buildChannelSafeActionFallbacks(
      ensemble.audienceRole,
      atom.channel,
      ensemble.toneStance,
      idx,
    ).map((line) =>
      applyVoicePresetDeterministically(
        line,
        voicePreset,
        idx,
        new Set(usedEndingIds),
        ensemble.toneStance,
        avoidPhrases,
      ),
    );
    const bankFallback = (VOICE_ENDING_BANK[voicePreset] ?? VOICE_ENDING_BANK.calm_advisor)
      .filter((b) => !containsAvoidPhrase(b.phrase, avoidPhrases))
      .map((b) => `해당 조건을 ${b.phrase}`);
    const candidatePool = [compactedAction, ...channelFallbacks, baseAction, ...bankFallback];
    const cleanCandidates = candidatePool.filter(
      (c) => Boolean(c) && !containsAvoidPhrase(c, avoidPhrases),
    );
    const orderedCandidates = cleanCandidates.length > 0 ? cleanCandidates : candidatePool;
    const preferredAdvice = orderedCandidates[0] ?? compactedAction;
    const budgeted = fitAdviceToRemainingBudget({
      factLine: atom.factLine,
      preferredAdvice,
      fallbackAdvices: orderedCandidates.slice(1),
      maxTotalChars: 96,
    });
    const finalBrief = budgeted.brief.startsWith(atom.factLine)
      ? budgeted.brief
      : `${atom.factLine} ${budgeted.actionLine}`.trim();
    return {
      id: atom.id || `v10-atom-${idx}`,
      channel: atom.channel,
      memoTone: CHANNEL_FIXED_TONE[atom.channel] ?? atom.memoTone,
      title: atom.title,
      brief: finalBrief,
      sources: atom.sources.map((s) => s.source).filter(Boolean),
      url: atom.sources[0]?.url ?? undefined,
      publishedAtYmd: atom.sourcePublishedAt
        ? Number.isFinite(Date.parse(atom.sourcePublishedAt))
          ? new Date(Date.parse(atom.sourcePublishedAt) + 9 * 3_600_000)
              .toISOString()
              .slice(0, 10)
          : atom.sourcePublishedAt.slice(0, 10)
        : undefined,
      eventClusterId: atom.eventClusterId,
    };
  };

  let unitIssues: AxiosUnitIssue[] = [];
  let blendedSecondaryAtoms: V10IssueAtomRecord[] = [];
  let secondarySwapPair: {
    replaced: { id: string; title: string; brief: string };
    blended: { id: string; title: string; brief: string; sources?: string[] };
  } | null = null;
  if (rankedAtoms.length > 0) {
    const usedChannels = new Set<SpecificNewsChannelId>();
    const usedClusterIds = new Set<string>();
    const usedEndingIds = new Set<string>();
    const selectedAtoms: V10IssueAtomRecord[] = [];

    for (const atom of rankedAtoms) {
      if (selectedAtoms.length >= desiredCount) break;
      if (usedChannels.has(atom.channel)) continue;
      if (usedClusterIds.has(atom.eventClusterId)) continue;
      usedChannels.add(atom.channel);
      usedClusterIds.add(atom.eventClusterId);
      selectedAtoms.push(atom);
    }

    // 다중 권역 혼합 편성(weekly/monthly, preferredRegions >= 2):
    // 1번(표지 앵커) 슬롯은 1순위 권역에 고정하고, 비앵커 마지막 슬롯 1건만 2순위 권역 verified 원자로 배정한다.
    if (
      ensemble.cadence !== "daily" &&
      stdRegions.length >= 2 &&
      selectedAtoms.length >= 2
    ) {
      const primaryStd = stdRegions[0];
      const secondaryStd = stdRegions[1];
      const alreadyHasSecondary = selectedAtoms.some(
        (a, idx) =>
          idx > 0 &&
          atomMatchesStdRegion(a, secondaryStd) &&
          !atomMatchesStdRegion(a, primaryStd),
      );
      if (!alreadyHasSecondary) {
        const selectedIds = new Set(selectedAtoms.map((a) => a.id));
        const secondaryCandidates = rankedAtoms.filter(
          (a) =>
            !selectedIds.has(a.id) &&
            !anchorAtomIds.has(a.id) &&
            atomMatchesStdRegion(a, secondaryStd) &&
            !atomMatchesStdRegion(a, primaryStd) &&
            !usedClusterIds.has(a.eventClusterId) &&
            hasVerifiedSecondaryAtomGrounding(a, input.secondaryGroundingContext),
        );
        if (secondaryCandidates.length > 0) {
          // 기존 슬롯 중 마지막 비앵커 슬롯(또는 채널이 겹치지 않는 비앵커 슬롯)과 교체
          const swapTarget = secondaryCandidates.find((cand) => {
            if (!usedChannels.has(cand.channel)) return true;
            return selectedAtoms.some(
              (cur, idx) => idx > 0 && !anchorAtomIds.has(cur.id) && cur.channel === cand.channel,
            );
          });
          if (swapTarget) {
            let replaceIdx = selectedAtoms.findIndex(
              (cur, idx) => idx > 0 && !anchorAtomIds.has(cur.id) && cur.channel === swapTarget.channel,
            );
            if (replaceIdx < 0) {
              for (let i = selectedAtoms.length - 1; i >= 1; i -= 1) {
                if (!anchorAtomIds.has(selectedAtoms[i].id)) {
                  replaceIdx = i;
                  break;
                }
              }
            }
            if (replaceIdx >= 1) {
              const prevAtom = selectedAtoms[replaceIdx];
              selectedAtoms[replaceIdx] = swapTarget;
              blendedSecondaryAtoms = [swapTarget];
              secondarySwapPair = {
                replaced: {
                  id: prevAtom.id,
                  title: prevAtom.title,
                  brief: prevAtom.factLine,
                },
                blended: {
                  id: swapTarget.id,
                  title: swapTarget.title,
                  brief: swapTarget.factLine,
                  sources: swapTarget.sources.map((s) => s.source).filter(Boolean),
                },
              };
            }
          }
        }
      } else {
        blendedSecondaryAtoms = selectedAtoms.filter(
          (a, idx) =>
            idx > 0 &&
            atomMatchesStdRegion(a, secondaryStd) &&
            !atomMatchesStdRegion(a, primaryStd) &&
            hasVerifiedSecondaryAtomGrounding(a, input.secondaryGroundingContext),
        );
        if (blendedSecondaryAtoms.length > 0) {
          const blended = blendedSecondaryAtoms[0];
          const replacedDefault = ensemble.unitIssuesSnapshot.find(
            (u) => u.channel === blended.channel && u.id !== blended.id,
          );
          if (replacedDefault) {
            secondarySwapPair = {
              replaced: {
                id: replacedDefault.id,
                title: replacedDefault.title,
                brief: replacedDefault.brief,
              },
              blended: {
                id: blended.id,
                title: blended.title,
                brief: blended.factLine,
                sources: blended.sources.map((s) => s.source).filter(Boolean),
              },
            };
          }
        }
      }
    }

    unitIssues = selectedAtoms.map((atom, idx) =>
      buildStyledIssueFromAtom(atom, idx, usedEndingIds),
    );
  }

  const filteredSnapshot = ensemble.unitIssuesSnapshot.filter(
    (u) => ensemble.cadence !== "daily" || u.channel !== "culture_lifestyle",
  );
  const styleSnapshotIssueWithBudget = (
    u: AxiosUnitIssue,
    idx: number,
    usedEndingIds: Set<string>,
  ): AxiosUnitIssue => {
    const { factLine, actionLine } = splitIssueFactAction(u.brief);
    const rawStyledAction = applyVoicePresetDeterministically(
      actionLine,
      voicePreset,
      idx,
      usedEndingIds,
      ensemble.toneStance,
    );
    const xlargeAction = compactActionForXlarge(factLine, rawStyledAction);
    const styledAction = input.isXlarge ? xlargeAction : rawStyledAction;
    const bankFallback = (VOICE_ENDING_BANK[voicePreset] ?? VOICE_ENDING_BANK.calm_advisor).map(
      (b) => `해당 조건을 ${b.phrase}`,
    );
    const budgeted = fitAdviceToRemainingBudget({
      factLine,
      preferredAdvice: styledAction,
      fallbackAdvices: [xlargeAction, actionLine, ...bankFallback],
      maxTotalChars: 96,
    });
    return {
      ...u,
      memoTone:
        (u.channel && CHANNEL_FIXED_TONE[u.channel as SpecificNewsChannelId]) ||
        u.memoTone,
      brief: budgeted.ok && budgeted.brief ? budgeted.brief : u.brief,
    };
  };
  let fallbackToDefaultIssues = false;
  if (unitIssues.length === 0) {
    fallbackToDefaultIssues = true;
    const usedEndingIds = new Set<string>();
    unitIssues = filteredSnapshot
      .slice(0, desiredCount)
      .map((u, idx) => styleSnapshotIssueWithBudget(u, idx, usedEndingIds));
  }

  let briefingBullets = ensemble.briefingBullets
    .slice(0, 3)
    .map((b) => b.replace(/^[•\-\s]+/, "").trim());
  const formatBriefingBullets = (lines: readonly string[]): string =>
    lines.map((b) => `• ${b.replace(/^[•\-\s]+/, "").trim()}`).join("\n");
  let briefingBody = formatBriefingBullets(briefingBullets);

  const chartGrounding =
    ensemble.cadence === "monthly"
      ? serializeMonthlyChartsForGrounding(ensemble.monthlyCharts)
      : "";

  const secondaryVerifiedGrounding = [
    input.secondaryGroundingContext ?? "",
    ...blendedSecondaryAtoms
      .filter(
        (a) =>
          Boolean(a.factLineSha256 && a.factLineSha256.trim().length > 0) &&
          Array.isArray((a.claimIr as { claims?: unknown } | undefined)?.claims) &&
          ((a.claimIr as { claims?: unknown[] }).claims?.length ?? 0) > 0,
      )
      .map(
        (a) =>
          `[2순위권역검증:${a.id}] ${a.title}\n사실: ${a.factLine}\n지역:${a.regions.join(",")}`,
      ),
  ]
    .filter(Boolean)
    .join("\n");

  const runS0Check = (
    issuesToCheck: readonly AxiosUnitIssue[],
    includeSecondaryGrounding = true,
    headlineCandidate: string = ensemble.headline,
    briefingOverride?: string,
  ) => {
    // 절대 생성된 이슈 본문을 groundingContext에 추가(자기참조 INV-01 무력화)하지 않는다.
    const snap: V9EditionSnapshot = {
      cadence: ensemble.cadence === "special" ? "daily" : ensemble.cadence,
      audienceRole: ensemble.audienceRole,
      toneStance: ensemble.toneStance,
      isXlarge: Boolean(input.isXlarge),
      preferredRegions: input.preferredRegions,
      headline: headlineCandidate,
      briefingBody: briefingOverride ?? briefingBody,
      unitIssues: [...issuesToCheck],
      groundingContext: [
        ensemble.groundingContext,
        chartGrounding,
        includeSecondaryGrounding ? secondaryVerifiedGrounding : "",
      ]
        .filter(Boolean)
        .join("\n"),
    };
    return summarizeInvariantSeverity(checkV9SymmetricInvariants(snap)).s0;
  };

  let effectiveHeadline = ensemble.headline;
  const recentHeadlinesSet = new Set(
    (input.styleProfile?.recentHeadlines ?? []).map((h) => h.trim()).filter(Boolean),
  );
  if (
    recentHeadlinesSet.has(effectiveHeadline.trim()) &&
    Array.isArray(ensemble.alternativeHeadlines) &&
    ensemble.alternativeHeadlines.length > 0
  ) {
    const freshAlt = ensemble.alternativeHeadlines.find(
      (alt) => alt.trim().length > 0 && !recentHeadlinesSet.has(alt.trim()),
    );
    if (freshAlt && runS0Check(unitIssues, true, freshAlt) === 0) {
      effectiveHeadline = freshAlt;
    }
  }

  let s0Count = runS0Check(unitIssues, true, effectiveHeadline);
  if (s0Count > 0 && !fallbackToDefaultIssues && filteredSnapshot.length > 0) {
    fallbackToDefaultIssues = true;
    const usedEndingIds = new Set<string>();
    unitIssues = filteredSnapshot
      .slice(0, desiredCount)
      .map((u, idx) => styleSnapshotIssueWithBudget(u, idx, usedEndingIds));
    s0Count = runS0Check(unitIssues, false, effectiveHeadline);
    if (s0Count > 0) {
      unitIssues = filteredSnapshot.slice(0, desiredCount).map((u) => {
        const { factLine, actionLine } = splitIssueFactAction(u.brief);
        const xlargeAction = input.isXlarge
          ? compactActionForXlarge(factLine, actionLine)
          : actionLine;
        return {
          ...u,
          memoTone:
            (u.channel && CHANNEL_FIXED_TONE[u.channel as SpecificNewsChannelId]) ||
            u.memoTone,
          brief: xlargeAction ? `${factLine} ${xlargeAction}`.trim() : u.brief,
        };
      });
      s0Count = runS0Check(unitIssues, false, effectiveHeadline);
    }
  }

  // 폴백 후에도 다중 권역(weekly/monthly, preferredRegions >= 2)이고 2순위 검증 스냅샷 카드가 주어지면,
  // S0=0 및 채널 비중복을 유지하는 비앵커 슬롯 1건만 2순위 권역 검증 카드로 안전 혼합한다.
  if (
    s0Count === 0 &&
    ensemble.cadence !== "daily" &&
    stdRegions.length >= 2 &&
    input.secondaryGroundingContext &&
    Array.isArray(input.secondaryUnitIssuesSnapshot) &&
    input.secondaryUnitIssuesSnapshot.length > 0 &&
    unitIssues.length >= 2
  ) {
    const primaryStd = stdRegions[0];
    const secondaryStd = stdRegions[1];
    const existingIds = new Set(unitIssues.map((u) => u.id));
    const alreadyBlended = unitIssues.some((u, idx) => {
      if (idx === 0) return false;
      const matched = atomById.get(u.id);
      return Boolean(
        matched &&
          atomMatchesStdRegion(matched, secondaryStd) &&
          !atomMatchesStdRegion(matched, primaryStd),
      );
    });
    if (!alreadyBlended) {
      const candidates = input.secondaryUnitIssuesSnapshot.filter((secCard) => {
        if (existingIds.has(secCard.id)) return false;
        const matched = atomById.get(secCard.id);
        if (matched) {
          return (
            atomMatchesStdRegion(matched, secondaryStd) &&
            !atomMatchesStdRegion(matched, primaryStd)
          );
        }
        return true;
      });
      outer: for (const cand of candidates) {
        const candStyled = styleSnapshotIssueWithBudget(
          cand,
          unitIssues.length - 1,
          new Set<string>(),
        );
        for (let rIdx = unitIssues.length - 1; rIdx >= 1; rIdx -= 1) {
          const cur = unitIssues[rIdx];
          if (anchorAtomIds.has(cur.id)) continue;
          const swapped = [...unitIssues];
          swapped[rIdx] = candStyled;
          const chs = swapped.map((u) => u.channel);
          if (new Set(chs).size !== chs.length) continue;
          if (runS0Check(swapped, true, effectiveHeadline) === 0) {
            unitIssues = swapped;
            secondarySwapPair = {
              replaced: {
                id: cur.id,
                title: cur.title,
                brief: cur.brief,
              },
              blended: {
                id: candStyled.id,
                title: candStyled.title,
                brief: candStyled.brief,
                sources: candStyled.sources,
              },
            };
            break outer;
          }
        }
      }
    }
  }

  // 후처리 1: 2순위 권역 블렌딩으로 교체된 이슈가 있으면 상단 브리핑도 동일 권역/이슈로 동기화 (S0=0 & <=44 NFC 보장)
  if (secondarySwapPair) {
    const syncedBullets = syncBriefingBulletsWithSecondaryBlend({
      bullets: briefingBullets,
      replaced: secondarySwapPair.replaced,
      blended: secondarySwapPair.blended,
      isMonthly: ensemble.cadence === "monthly",
    });
    const candidateBody = formatBriefingBullets(syncedBullets);
    if (
      candidateBody !== briefingBody &&
      runS0Check(unitIssues, true, effectiveHeadline, candidateBody) === 0
    ) {
      briefingBullets = syncedBullets;
      briefingBody = candidateBody;
      s0Count = 0;
    }
  }

  // 후처리 2: 표지 + 브리핑 + 이슈 3중 금액 반복(예: 4,152만 원) 억제 (비교 기준 수치로 전환, S0=0 보장)
  const dedupedBullets = dedupeTripleRepeatedHeadlinePriceInBriefing({
    headline: effectiveHeadline,
    bullets: briefingBullets,
    unitIssues,
    isMonthly: ensemble.cadence === "monthly",
  });
  const dedupedBody = formatBriefingBullets(dedupedBullets);
  if (
    dedupedBody !== briefingBody &&
    runS0Check(unitIssues, true, effectiveHeadline, dedupedBody) === 0
  ) {
    briefingBullets = dedupedBullets;
    briefingBody = dedupedBody;
    s0Count = 0;
  }

  const syncedMonthlyDashboard = syncMonthlyDashboardWithAssembledEdition({
    baseDashboard: ensemble.cadence === "monthly" ? ensemble.monthlyDashboard : null,
    cadence: ensemble.cadence,
    unitIssues,
    atomPool: input.atomPool,
    stdRegions,
    swap: secondarySwapPair,
  });

  const dealComments: Record<string, string> = {};
  for (const deal of (input.deals ?? []).slice(0, 3)) {
    const raw = String(deal.comment ?? "").trim() || `${deal.region ?? deal.address ?? "서울 주요권역"} ${deal.title ?? "빌딩"}입니다.`;
    dealComments[deal.id] = finalizeNewsletterDealCommentSSOT(raw, {
      region: deal.region ?? deal.address ?? undefined,
      gfaPyung: deal.gfaPyung ?? undefined,
      isCaGatedPrimeAsset: deal.isCaGatedPrimeAsset,
      isDevSite: deal.isDevSite,
      hasSelfParking: deal.hasSelfParking,
      hasCreditEvidence: deal.hasCreditEvidence,
      audienceRole: ensemble.audienceRole,
      sourceContext: deal.sourceContext ?? undefined,
    });
  }

  return {
    headline: effectiveHeadline,
    alternativeHeadlines: (ensemble.alternativeHeadlines ?? []).slice(0, 2),
    briefingTitle: "",
    briefingBody,
    unitIssues,
    dealComments,
    monthlyCharts: ensemble.cadence === "monthly" ? (ensemble.monthlyCharts ?? []) : [],
    monthlyDashboard: syncedMonthlyDashboard,
    marketDataStrip: ensemble.marketDataStrip ?? null,
    outlinkHeadlines: ensemble.outlinkHeadlines ?? [],
    meta: {
      assembledFromEnsemble: true,
      ensembleId: ensemble.id,
      periodKey: ensemble.periodKey,
      regionKey: ensemble.regionKey,
      cadence: ensemble.cadence,
      audienceRole: ensemble.audienceRole,
      toneStance: ensemble.toneStance,
      voicePreset,
      llmCalls: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      s0Violations: s0Count,
      fallbackToDefaultIssues,
    },
  };
}

const customSlotResponseSchema = z.object({
  slotId: z.string().min(1),
  text: z.string().min(4).max(240),
});

/**
 * 예외 경로(<1.5초): 중개인이 특정 슬롯(`headline`, `briefing[0..2]`, `issues[i].actionLine`)에
 * 본인 현장 메모 반영이나 어조 수정을 명시 요청한 경우 Slot-Freeze 방식으로 단일 슬롯만 경량(luna) 재작성한다.
 */
export async function customizeSingleSlotWithSlotFreeze(params: {
  assembled: V10AssembledEdition;
  slotId: string;
  brokerInstruction: string;
  groundingContext: string;
  isXlarge?: boolean;
}): Promise<{ edition: V10AssembledEdition; tokensUsed: number; applied: boolean }> {
  const { assembled, slotId, brokerInstruction } = params;
  const mIssue = slotId.match(/^issues\[(\d+)\]\.(title|actionLine)$/);
  let currentText = "";
  if (slotId === "headline") currentText = assembled.headline;
  else if (/^briefing\[\d\]$/.test(slotId)) {
    const idx = Number(slotId.match(/\d/)?.[0] ?? 0);
    currentText =
      assembled.briefingBody
        .split("\n")
        [idx]?.replace(/^[•\-\s]+/, "")
        .trim() ?? "";
  } else if (mIssue) {
    const idx = Number(mIssue[1]);
    const issue = assembled.unitIssues[idx];
    if (issue) {
      currentText =
        mIssue[2] === "title"
          ? issue.title
          : splitIssueFactAction(issue.brief).actionLine;
    }
  }

  if (!currentText) {
    return { edition: assembled, tokensUsed: 0, applied: false };
  }

  const repairPrompt = buildV9SlotFreezeRepairPrompt({
    slotId,
    currentText,
    slotPlanDescription:
      "중개인 요청 사항을 반영하되, 허용 Fact에 없는 숫자·기관·법령일은 절대 추가하지 않고 완결 문장으로 작성",
    allowedFacts: params.groundingContext.slice(0, 2200),
    fixInstructions: [`[중개인 맞춤 요청] ${brokerInstruction.trim()}`],
    usedNumbersInFrozenSlots: [],
    usedEndingsInFrozenSlots: [],
    lawFactSheet: V9_CRE_TAX_LEASE_FACTSHEET_SSOT,
  });

  const { data, response } = await callMagazineJson(
    {
      label: `v10.slotfreeze.${slotId}`,
      tier: "luna",
      temperature: 0.2,
      maxTokens: 280,
      timeoutMs: 20_000,
      systemPrompt: repairPrompt.systemPrompt,
      userPrompt: repairPrompt.userPrompt,
    },
    customSlotResponseSchema,
  );

  const patched = applySingleFrozenSlotReplacement(
    {
      headline: assembled.headline,
      briefingBody: assembled.briefingBody,
      unitIssues: assembled.unitIssues,
    },
    slotId,
    data.text,
  );

  const snap: V9EditionSnapshot = {
    cadence: assembled.meta.cadence === "special" ? "daily" : assembled.meta.cadence,
    audienceRole: assembled.meta.audienceRole,
    toneStance: assembled.meta.toneStance,
    isXlarge: Boolean(params.isXlarge),
    headline: patched.headline,
    briefingBody: patched.briefingBody,
    unitIssues: patched.unitIssues,
    groundingContext: params.groundingContext,
  };
  const sev = summarizeInvariantSeverity(checkV9SymmetricInvariants(snap));
  if (sev.s0 > assembled.meta.s0Violations) {
    return { edition: assembled, tokensUsed: response.tokens, applied: false };
  }

  return {
    edition: {
      ...assembled,
      headline: patched.headline,
      briefingBody: patched.briefingBody,
      unitIssues: patched.unitIssues,
      meta: {
        ...assembled.meta,
        llmCalls: assembled.meta.llmCalls + 1,
        s0Violations: sev.s0,
      },
    },
    tokensUsed: response.tokens,
    applied: true,
  };
}
