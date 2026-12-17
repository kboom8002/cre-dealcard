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
import type { MonthlyRegionalChart } from "./types";
import { fitAdviceToRemainingBudget } from "./r22-contracts";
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
  { endingId: "E8", phrase: "조율해 두시면 유리합니다." },
  { endingId: "E5", phrase: "함께 살펴보시면 좋겠습니다." },
  { endingId: "E4", phrase: "먼저 챙겨 두셔야 합니다." },
];

const NEGATIVE_CALM_ADVISOR_BANK: readonly VoiceEndingOption[] = [
  { endingId: "E4", phrase: "면밀히 확인해 두셔야 합니다." },
  { endingId: "E6", phrase: "보수적으로 살피는 편이 안전합니다." },
  { endingId: "E2", phrase: "보수적으로 따져 보실 때입니다." },
  { endingId: "E1", phrase: "꼼꼼히 비교해 보시길 권합니다." },
  { endingId: "E3", phrase: "완충 여력부터 살피는 일이 먼저입니다." },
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

/**
 * `factLine`을 바이트 단위로 동결한 상태에서 `actionLine`의 종결 어조만 브로커 말투(`voicePreset`)에 맞춰 결정론 변환한다.
 * - 단어 경계 전체 술부만 교체하여 어절 접합('검토차분히') 및 재적용 훼손을 차단한다.
 * - 호 안에서 종결어미(E1~E8)가 4연속/중복되지 않도록 `usedEndingIds`를 추적한다.
 */
export function applyVoicePresetDeterministically(
  rawActionLine: string,
  voicePreset: V10VoicePreset,
  slotIndex: number,
  usedEndingIds: Set<string>,
  stance?: "positive" | "neutral" | "negative",
): string {
  const clean = stripRedundantTimeAdverbs(String(rawActionLine ?? "").replace(/\s+/g, " ").trim());
  if (!clean) return "";

  const currentEndingId = detectEndingIdFromText(clean);
  if (
    stance === "positive" &&
    voicePreset === "calm_advisor" &&
    currentEndingId !== "UNRECOGNIZED" &&
    !usedEndingIds.has(currentEndingId) &&
    !/편이\s*안전합니다|피하셔야\s*합니다|차분히\s*확인해\s*두셔야/.test(clean)
  ) {
    usedEndingIds.add(currentEndingId);
    return /[다요죠][.!?]$/.test(clean) ? clean : `${clean.replace(/[.!?]+$/, "")}.`;
  }

  const bank =
    stance === "positive" && voicePreset === "calm_advisor"
      ? POSITIVE_CALM_ADVISOR_BANK
      : stance === "negative" && voicePreset === "calm_advisor"
        ? NEGATIVE_CALM_ADVISOR_BANK
        : (VOICE_ENDING_BANK[voicePreset] ?? VOICE_ENDING_BANK.calm_advisor);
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

function scoreAtomForBroker(
  atom: V10IssueAtomRecord,
  targetStdRegions: readonly string[],
  preferredChannels: readonly SpecificNewsChannelId[],
  isFirstAnchor: boolean,
): number {
  let score = isFirstAnchor ? 10_000 : 0;
  if (
    targetStdRegions.length > 0 &&
    atom.regions.some((r) => targetStdRegions.includes(r))
  ) {
    score += 300;
  }
  const chIdx = preferredChannels.indexOf(atom.channel);
  if (chIdx >= 0) {
    score += 120 - chIdx * 10;
  }
  if (atom.licenseKind === "public_stat_open" || atom.licenseKind === "gov_notice_fact") {
    score += 40;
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
 * 순수 메모리 결정론 조립 (LLM 호출 0회, <30ms):
 * 1) `verified` 마스터 앙상블을 기반으로 표지 앵커 이슈(1번 슬롯)는 보호하고, 나머지 이슈는 브로커 권역·채널 설정에 맞춰 재선별
 * 2) 불변 `factLine` + `actionVariants[audienceRole][toneStance]` + `voicePreset` 어조 결합
 * 3) 중개인 추천 매물 0~3건 `finalizeNewsletterDealCommentSSOT` 결정론 결합
 * 4) `checkV9SymmetricInvariants` 최종 동기 검사 (`S0 > 0`이면 기본 스냅샷 이슈로 자동 복원)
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
      );
      const sb = scoreAtomForBroker(
        b,
        stdRegions,
        preferredChannels,
        anchorAtomIds.has(b.id),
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
    );
    const compactedAction = input.isXlarge
      ? compactActionForXlarge(atom.factLine, rawStyledAction)
      : rawStyledAction;
    const bankFallback = (VOICE_ENDING_BANK[voicePreset] ?? VOICE_ENDING_BANK.calm_advisor).map(
      (b) => `해당 조건을 ${b.phrase}`,
    );
    const budgeted = fitAdviceToRemainingBudget({
      factLine: atom.factLine,
      preferredAdvice: compactedAction,
      fallbackAdvices: [baseAction, ...bankFallback],
      maxTotalChars: 96,
    });
    return {
      id: atom.id || `v10-atom-${idx}`,
      channel: atom.channel,
      memoTone: CHANNEL_FIXED_TONE[atom.channel] ?? atom.memoTone,
      title: atom.title,
      brief: budgeted.brief,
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

    unitIssues = selectedAtoms.map((atom, idx) =>
      buildStyledIssueFromAtom(atom, idx, usedEndingIds),
    );
  }

  const filteredSnapshot = ensemble.unitIssuesSnapshot.filter(
    (u) => ensemble.cadence !== "daily" || u.channel !== "culture_lifestyle",
  );
  let fallbackToDefaultIssues = false;
  if (unitIssues.length === 0) {
    fallbackToDefaultIssues = true;
    const usedEndingIds = new Set<string>();
    unitIssues = filteredSnapshot.slice(0, desiredCount).map((u, idx) => {
      const { factLine, actionLine } = splitIssueFactAction(u.brief);
      const rawStyledAction = applyVoicePresetDeterministically(
        actionLine,
        voicePreset,
        idx,
        usedEndingIds,
        ensemble.toneStance,
      );
      const styledAction = input.isXlarge
        ? compactActionForXlarge(factLine, rawStyledAction)
        : rawStyledAction;
      return {
      ...u,
      memoTone:
        (u.channel && CHANNEL_FIXED_TONE[u.channel as SpecificNewsChannelId]) ||
        u.memoTone,
      brief: styledAction ? `${factLine} ${styledAction}`.trim() : u.brief,
    };
    });
  }

  const briefingBody = ensemble.briefingBullets
    .slice(0, 3)
    .map((b) => `• ${b.replace(/^[•\-\s]+/, "").trim()}`)
    .join("\n");

  const chartGrounding =
    ensemble.cadence === "monthly"
      ? serializeMonthlyChartsForGrounding(ensemble.monthlyCharts)
      : "";

  const runS0Check = (issuesToCheck: readonly AxiosUnitIssue[]) => {
    // 절대 생성된 이슈 본문을 groundingContext에 추가(자기참조 INV-01 무력화)하지 않는다.
    const snap: V9EditionSnapshot = {
      cadence: ensemble.cadence === "special" ? "daily" : ensemble.cadence,
      audienceRole: ensemble.audienceRole,
      toneStance: ensemble.toneStance,
      isXlarge: Boolean(input.isXlarge),
      preferredRegions: input.preferredRegions,
      headline: ensemble.headline,
      briefingBody,
      unitIssues: [...issuesToCheck],
      groundingContext: [ensemble.groundingContext, chartGrounding]
        .filter(Boolean)
        .join("\n"),
    };
    return summarizeInvariantSeverity(checkV9SymmetricInvariants(snap)).s0;
  };

  let s0Count = runS0Check(unitIssues);
  if (s0Count > 0 && !fallbackToDefaultIssues && filteredSnapshot.length > 0) {
    fallbackToDefaultIssues = true;
    const usedEndingIds = new Set<string>();
    unitIssues = filteredSnapshot.slice(0, desiredCount).map((u, idx) => {
      const { factLine, actionLine } = splitIssueFactAction(u.brief);
      const rawStyledAction = applyVoicePresetDeterministically(
        actionLine,
        voicePreset,
        idx,
        usedEndingIds,
        ensemble.toneStance,
      );
      const styledAction = input.isXlarge
        ? compactActionForXlarge(factLine, rawStyledAction)
        : rawStyledAction;
      return {
      ...u,
      memoTone:
        (u.channel && CHANNEL_FIXED_TONE[u.channel as SpecificNewsChannelId]) ||
        u.memoTone,
      brief: styledAction ? `${factLine} ${styledAction}`.trim() : u.brief,
    };
    });
    s0Count = runS0Check(unitIssues);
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
      s0Count = runS0Check(unitIssues);
    }
  }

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
    headline: ensemble.headline,
    alternativeHeadlines: (ensemble.alternativeHeadlines ?? []).slice(0, 2),
    briefingTitle: "",
    briefingBody,
    unitIssues,
    dealComments,
    monthlyCharts: ensemble.cadence === "monthly" ? (ensemble.monthlyCharts ?? []) : [],
    monthlyDashboard: ensemble.cadence === "monthly" ? ensemble.monthlyDashboard : null,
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
