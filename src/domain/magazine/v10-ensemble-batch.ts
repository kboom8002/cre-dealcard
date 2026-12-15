/**
 * @file src/domain/magazine/v10-ensemble-batch.ts
 * @description CRE DealCard v10 Layer A(Verified Issue Atoms) + Layer B(Verified Master Ensembles) 사전 배치 엔진.
 *
 * 목표:
 *  - 요청당 N회 반복 LLM 호출(O(N), 최대 243초)을 제거하고,
 *  - 증분 수집 직후 O(1) 배치로 5대 채널 이슈 원자 12~18건 × 6관점과 활성 권역별 마스터 앙상블을 사전 검증('verified') 적재한다.
 *  - `S0 = 0` & `L0 P0 = 0` 게이트를 통과한 행만 `verified`로 승격하며, 실패 시 기존 `verified` 앙상블을 보호한다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { callMagazineJson, sanitizeReaderText } from "@/lib/magazine/llm-guard";
import { createModuleLogger } from "@/lib/logger";
import {
  V9_POSITIVE_STYLEBOOK,
} from "@/ai/prompts/v9/stylebook";
import { V9_CRE_TAX_LEASE_FACTSHEET_SSOT } from "@/ai/prompts/v9/cre-tax-lease-factsheet";
import { V9_ACTION_ENDINGS } from "@/ai/prompts/v9/editorial-matrix";
import {
  buildV9SlotFreezeRepairPrompt,
} from "@/ai/prompts/v9/critic-prompts";
import { extractIssueClaimEnvelope } from "./claim-ir";
import { CHANNEL_FIXED_TONE } from "./issue-clustering";
import {
  ensureFactAtomsOnPool,
  buildSafeFactAtomFallbackBrief,
} from "./newsroom-engine";
import { loadStratifiedExternalNewsPoolFromDb } from "./external-news-loader";
import { filterPoolForExternalLlmInput } from "./publish-rights-gate";
import { evaluateCreNewsworthiness } from "./newsworthiness-gate";
import { enrichPoolWithEventDossiers } from "./event-dossier";
import { serializeMonthlyChartsForGrounding } from "./v10-realtime-assembler";
import { findVerbatimCopyOverlap } from "./fact-atoms";
import {
  applySingleFrozenSlotReplacement,
} from "./local-critic-loop";
import {
  checkV9SymmetricInvariants,
  summarizeInvariantSeverity,
  type V9EditionSnapshot,
} from "@/lib/qa/v9-symmetric-invariants";
import { lintNewsletterRecordV2 } from "@/lib/qa/live-pipeline-v2-linter";
import { resolveActiveBrokerRegions } from "@/domain/external/active-region-resolver";
import { STANDARD_REGION_SPECS } from "@/domain/external/collector-regions";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
import { previousMonthKst, todayKst } from "@/lib/magazine/kst";
import {
  buildDefaultMonthlyGraphicPair,
  hydrateMonthlyChartsFromRpcRows,
  mapPreferredRegionsToMonthlyKey,
  type RpcMonthlyTxStatRow,
} from "./monthly-stats-hydration";
import {
  buildMonthlyDashboard,
  deriveDashboardRowsFromIssues,
} from "./monthly-dashboard";
import type { NewsPoolItem, SpecificNewsChannelId } from "./news-channels";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "./types";
import {
  loadVerifiedIssueAtoms,
  upsertV10IssueAtoms,
  upsertV10MasterEnsembles,
  startV10BatchRun,
  finishV10BatchRun,
} from "./v10-ensemble-repository";
import {
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
  toPreferredRegionLabelsForV10Key,
  type V10ActionVariantMap,
  type V10AudienceRole,
  type V10EndingTagMap,
  type V10EnsembleCadence,
  type V10EnsembleRegionKey,
  type V10IssueAtomRecord,
  type V10MasterEnsembleRecord,
  type V10ToneStance,
} from "./v10-ensemble-types";

const log = createModuleLogger("v10-ensemble-batch");

const AUDIENCE_ROLES: readonly V10AudienceRole[] = ["buyer", "owner"];
const TONE_STANCES: readonly V10ToneStance[] = ["positive", "neutral", "negative"];
const ALL_CHANNELS: readonly SpecificNewsChannelId[] = [
  "real_estate",
  "economy_finance",
  "tax_wealth",
  "commercial_trend",
  "culture_lifestyle",
];

const atomChunkResponseSchema = z.object({
  atoms: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(4).max(80),
        factLine: z.string().min(8).max(200),
        actionVariants: z.object({
          buyer: z.object({
            positive: z.string().min(6).max(200),
            neutral: z.string().min(6).max(200),
            negative: z.string().min(6).max(200),
          }),
          owner: z.object({
            positive: z.string().min(6).max(200),
            neutral: z.string().min(6).max(200),
            negative: z.string().min(6).max(200),
          }),
        }),
      }),
    )
    .min(1),
});

const comboItemSchema = z.object({
  headline: z.string().min(6).max(80),
  alternativeHeadlines: z.array(z.string().min(6).max(80)).max(3).default([]),
  briefingBullets: z.array(z.string().min(8).max(160)).min(2).max(4),
});

const regionEnsemblesResponseSchema = z.object({
  combos: z.object({
    buyer_positive: comboItemSchema,
    buyer_neutral: comboItemSchema,
    buyer_negative: comboItemSchema,
    owner_positive: comboItemSchema,
    owner_neutral: comboItemSchema,
    owner_negative: comboItemSchema,
  }),
});

const slotRepairResponseSchema = z.object({
  slotId: z.string().min(1),
  text: z.string().min(4).max(220),
});

/** R4 핫픽스 반영: 결정론적 한국어 정서법·표현 안전 정제 */
export function cleanV10Orthography(text: string, audienceRole?: V10AudienceRole): string {
  let out = sanitizeReaderText(text)
    .replace(/쿠시먼앤드웨이크필드\s*코리아/g, "쿠시먼앤드웨이크필드")
    .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*통계에서/g, "$1 보도된 OECD 통계에서")
    .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*한국의/g, "$1 보도된 OECD 통계에서 한국의")
    .replace(/한국부동산원\s+R-ONE(?:의|\s*기준)?\s+((?:20\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
    .replace(/한국부동산원\s+(20\d\d년\s*[1-4]분기)\s+(오피스|중대형|상가)/g, "한국부동산원의 $1 $2")
    .replace(/(?<!한국부동산원\s)\bR-ONE(?:의|\s*기준)?\s+((?:20\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
    .replace(/담보\s*비중·고정·변동\s*금리/g, "대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리")
    .replace(/담보\s*비중/g, "대출 가능 금액과 담보인정비율(LTV)")
    .replace(/(?:대출\s*)?한도\s*\(\s*(?:LTV|대출\s*한도\s*비율)\s*\)/g, "대출 가능 금액과 담보인정비율(LTV)")
    .replace(/\bLTV와(?=\s|[.,]|$)/g, "담보인정비율(LTV)과")
    .replace(/대출\s*한도\s*비율와(?=\s|[.,]|$)/g, "대출 한도 비율과")
    .replace(
      /개정세법\s*전체(?:로)?\s*(?:2027~2031년\s*)?5년간?\s*세수(?:가)?\s*11조\s*7,?427억\s*원\s*순증,\s*(?:이\s*가운데\s*)?종부세\s*(약\s*)?10\.5조\s*원\s*증가를\s*추계했습니다\./g,
      "개정세법 전체 세수가 5년간 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
    )
    .replace(/개정세법\s*전체로(?=\s)/g, "개정세법으로")
    .replace(/,\s*말\s*기준금리/g, ", 월말 기준금리")
    .replace(/중대형상가/g, "중대형 상가")
    .replace(/11조7,427억\s*원/g, "11조 7,427억 원")
    .replace(/현장서(?=\s)/g, "현장에서")
    .replace(/,(?=[가-힣A-Za-z])/g, ", ");

  out = out
    .replace(/^(?:독자님|대표님|건물주님)(?:은|께서는)\s+/u, "")
    .replace(/확인할\s*필요가\s*있습니다\.?$/u, "확인해 두셔야 합니다.")
    .replace(/살펴볼\s*필요가\s*있습니다\.?$/u, "살펴두셔야 합니다.")
    .replace(/살펴볼\s*수\s*있습니다\.?$/u, "참고해 두셔야 합니다.")
    .replace(/검토할\s*필요가\s*있습니다\.?$/u, "검토해 두셔야 합니다.")
    .replace(/상의할\s*필요가\s*있습니다\.?$/u, "논의해 두셔야 합니다.")
    .replace(/해\s*보십시오\.?$/u, "해 보시길 권합니다.")
    .replace(/보십시오\.?$/u, "보실 때입니다.")
    .replace(/하십시오\.?$/u, "하셔야 합니다.")
    .replace(/([가-힣])십시오\.?$/u, "$1시길 권합니다.");

  if (audienceRole === "owner") {
    out = out
      .replace(/차환/g, "대환")
      .replace(/관심\s*건물/g, "보유 건물")
      .replace(/인수\s*대출/g, "기존 대출")
      .replace(/자기자본\s*비중/g, "고정·변동 선택과 일부 상환 여부");
  } else if (audienceRole === "buyer") {
    out = out
      .replace(/차환/g, "인수 대출")
      .replace(/보유\s*건물/g, "관심 건물")
      .replace(/재계약/g, "임대 조건 승계");
  }
  out = out.replace(/[ \t]+/g, " ").trim();
  if (out && /(?:다|요|죠)$/.test(out)) {
    out = `${out}.`;
  }
  return out;
}

function stripAdminRegionCodes(label?: string): string {
  if (!label) return "";
  return label
    .replace(/\(\d{5}\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function sanitizeMonthlyChartsForReader(charts: readonly MonthlyRegionalChart[]): MonthlyRegionalChart[] {
  return charts.map((c) => ({
    ...c,
    ...(c.authorityLabel ? { authorityLabel: stripAdminRegionCodes(c.authorityLabel) } : {}),
    ...(c.subtitle ? { subtitle: stripAdminRegionCodes(c.subtitle) } : {}),
  }));
}

function detectActionEndingTag(actionLine: string): string {
  const matched = V9_ACTION_ENDINGS.find((e) => e.detectRe.test(actionLine.trim()));
  return matched?.id ?? "E1";
}

function pickBalancedAtomCandidates(
  pool: readonly NewsPoolItem[],
  maxAtoms: number,
  cadence: V10EnsembleCadence,
): NewsPoolItem[] {
  const selected: NewsPoolItem[] = [];
  const usedIds = new Set<string>();
  const channelCounts = new Map<SpecificNewsChannelId, number>();
  const allowedChannels =
    cadence === "daily"
      ? ALL_CHANNELS.filter((ch) => ch !== "culture_lifestyle")
      : ALL_CHANNELS;

  for (let round = 0; round < 4 && selected.length < maxAtoms; round += 1) {
    for (const ch of allowedChannels) {
      if (selected.length >= maxAtoms) break;
      const cand = pool.find((item) => {
        const key = String(item.eventClusterId || item.id || item.title);
        if (usedIds.has(key)) return false;
        return item.channel === ch;
      });
      if (cand) {
        const key = String(cand.eventClusterId || cand.id || cand.title);
        usedIds.add(key);
        channelCounts.set(ch, (channelCounts.get(ch) ?? 0) + 1);
        selected.push(cand);
      }
    }
  }

  for (const item of pool) {
    if (selected.length >= maxAtoms) break;
    if (cadence === "daily" && item.channel === "culture_lifestyle") continue;
    const key = String(item.eventClusterId || item.id || item.title);
    if (usedIds.has(key)) continue;
    usedIds.add(key);
    selected.push(item);
  }
  return selected;
}

function validateAtomAllVariants(params: {
  cadence: V10EnsembleCadence;
  title: string;
  factLine: string;
  actionVariants: V10ActionVariantMap;
  channel: SpecificNewsChannelId;
  sources: string[];
  groundingContext: string;
  rawSummaryForCopyright: string;
  licenseKind: string;
}): { ok: boolean; s0Count: number; s1Count: number; messages: string[] } {
  const messages: string[] = [];
  let s0Count = 0;
  let s1Count = 0;

  if (
    params.licenseKind === "publisher_link_only" &&
    params.rawSummaryForCopyright &&
    findVerbatimCopyOverlap(params.rawSummaryForCopyright, params.factLine, 10) !== null
  ) {
    s0Count += 1;
    messages.push("COPYRIGHT_OVERLAP_10_WORDS");
  }

  for (const role of AUDIENCE_ROLES) {
    for (const stance of TONE_STANCES) {
      const actionLine = params.actionVariants[role][stance];
      const brief = `${params.factLine.trim()} ${actionLine.trim()}`.trim();
      if (!/(?:다|요|죠)[.!?]$/.test(params.factLine.trim()) || !/(?:다|요|죠)[.!?]$/.test(actionLine.trim())) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-09] 완결 종결어미('~습니다./~입니다.') 누락`);
      }
      if (/(?:확인할\s*필요가\s*있습니다|살펴볼\s*필요가\s*있습니다|살펴볼\s*수\s*있습니다|검토할\s*필요가\s*있습니다|상의할\s*필요가\s*있습니다)\.?$/.test(actionLine.trim())) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-14] 공허한 관료체 어미 사용`);
      }
      if (/보유세[^.\n]{0,16}3\.5%/.test(params.factLine) && !/12위/.test(params.factLine)) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-04] 부동산 보유세 비중(3.5%) 서술에 '38개국 중 12위' 순위 맥락 누락`);
      }
      if (/11조\s*7,?427억|11\.7조/.test(params.title) && !/전망|추계|예상/.test(params.title)) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-04] 세수 순증 제목에 전망·추계 한정어 누락`);
      }
      const snapshot: V9EditionSnapshot = {
        cadence: params.cadence === "special" ? "daily" : params.cadence,
        audienceRole: role,
        toneStance: stance,
        isXlarge: false,
        headline: "서울 상업용 빌딩 시장 핵심 쟁점",
        briefingBody: [
          "• 한국은행은 11월 기준금리를 연 3.25%로 정했습니다.",
          "• 한국부동산원 3분기 조사에서 서울 권역별 공실 편차가 확인됐습니다.",
          "• 세제와 금융 조건을 함께 살피는 기준이 중요해졌습니다.",
        ].join("\n"),
        unitIssues: [
          {
            id: "atom-check-0",
            channel: params.channel,
            memoTone: CHANNEL_FIXED_TONE[params.channel],
            title: params.title,
            brief,
            sources: params.sources,
          },
        ],
        groundingContext: params.groundingContext,
      };
      const violations = checkV9SymmetricInvariants(snapshot).filter(
        (v) => v.slotId.startsWith("issues[0]") || v.invariantId !== "INV-16",
      );
      for (const v of violations) {
        if (!v.slotId.startsWith("issues[0]") && v.slotId !== "headline" && !v.slotId.startsWith("briefing")) {
          continue;
        }
        if (v.slotId.startsWith("headline") || v.slotId.startsWith("briefing")) continue;
        if (v.severity === "S0") {
          s0Count += 1;
          messages.push(`[${role}/${stance}/${v.invariantId}] ${v.message}`);
        } else if (v.severity === "S1") {
          s1Count += 1;
        }
      }
    }
  }

  return { ok: s0Count === 0, s0Count, s1Count, messages: messages.slice(0, 6) };
}

/**
 * Layer A 배치: 5대 채널 상위 클러스터 12~15건을 1회성 Structured Output으로 6변주까지 사전 생성하고
 * `S0 = 0` + 저작권 방화벽 검증 통과분만 `verified`로 적재한다.
 */
export async function buildVerifiedIssueAtomsBatch(
  supabase: SupabaseClient,
  opts: {
    cadence: V10EnsembleCadence;
    periodKey?: string;
    maxAtoms?: number;
  },
): Promise<{
  periodKey: string;
  atomsVerified: number;
  atomsRejected: number;
  tokensUsed: number;
  warnings: string[];
}> {
  const cadence = opts.cadence;
  const periodKey = opts.periodKey ?? resolvePeriodKeyForCadence(cadence);
  const maxAtoms = Math.max(6, Math.min(opts.maxAtoms ?? 15, 18));
  const warnings: string[] = [];
  let tokensUsed = 0;

  const rawPool = await loadStratifiedExternalNewsPoolFromDb(supabase, {
    cadence: cadence === "special" ? "daily" : cadence,
    includeResearchReports: cadence !== "daily",
    includePublicDataStories: true,
    audienceRole: "buyer",
    limit: 48,
  });
  const withAtoms = ensureFactAtomsOnPool(rawPool);
  const rightsSafe = filterPoolForExternalLlmInput(
    withAtoms as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];
  const newsGatePassed = rightsSafe.filter(
    (item) => evaluateCreNewsworthiness(item, { cadence }).passed,
  );
  const dossierPool = enrichPoolWithEventDossiers(
    newsGatePassed.length > 0 ? newsGatePassed : rightsSafe,
  );

  const selected = pickBalancedAtomCandidates(dossierPool, maxAtoms, cadence);
  if (selected.length === 0) {
    return {
      periodKey,
      atomsVerified: 0,
      atomsRejected: 0,
      tokensUsed: 0,
      warnings: ["EMPTY_CANDIDATE_POOL"],
    };
  }

  const chunkSize = 4;
  const chunks: Array<{ offset: number; items: NewsPoolItem[] }> = [];
  for (let i = 0; i < selected.length; i += chunkSize) {
    chunks.push({ offset: i, items: selected.slice(i, i + chunkSize) });
  }

  const systemPrompt = `${V9_POSITIVE_STYLEBOOK}

[v10 Layer A 원자 생성 계약]
1. 각 입력 기사 id에 대해 title(30자 이하 체언형 경제지 제목, %·금액 통계 나열 지양), 불변 factLine(기관·시점·원문 수치 포함 1문장, 반드시 공백 포함 40~66자 이내 / 절대 70자 초과 금지), 그리고 독자×관점 6종 actionVariants를 아래 정확한 JSON 스키마로만 반환합니다.
   - 개정세법 기사는 factLine에 반드시 '5년간 세수 11조 7,427억 원 순증'과 '종부세 약 10.5조 원 증가'를 함께 쓰고('개정세법 전체로' 대신 '개정세법으로' 사용), title에 '전망/추계'를 포함하세요. CBRE 상권 매출 기사는 '강남대로 의료·미용 60%' 등 핵심 분석 수치를 포함하세요.
   - OECD 조세·보유세 기사에서 보유세 비중 '3.5%'를 언급하면 반드시 '38개국 중 12위'를 함께 쓰세요.
2. actionVariants.buyer.* 는 반드시 매수·사옥 검토자 관점('관심 건물·매입가·인수 대출·실사', '재계약'·'보유 건물'·'대환' 금지), actionVariants.owner.* 는 반드시 기존 건물주 관점('보유 건물·재계약·대환·보유세·매각 시점', '관심 건물'·'인수 대출'·'자기자본 비중' 금지)으로 작성하며, 각 actionLine은 35~68자 완결 경어체 1문장으로 반드시 '~습니다.' 또는 '~입니다.'로 끝내세요(절대 '~하십시오.'·'~보십시오.'·'~할 필요가 있습니다'·'~볼 수 있습니다' 및 문두 '독자님은/대표님은' 금지, '점검' 대신 '확인'·'검토'·'비교' 사용).
3. 절대 원문에 없는 수치·법인 수식('코리아')·법령일('6월 1일 전')·공제액('80억 원')을 추가하지 말고, '담보 비중'·'대출 한도(LTV)' 대신 '대출 가능 금액과 담보인정비율(LTV)'을 사용하세요.

${V9_CRE_TAX_LEASE_FACTSHEET_SSOT}

[필수 JSON 출력 스키마]
{
  "atoms": [
    {
      "id": "<입력 id 그대로>",
      "title": "...",
      "factLine": "...",
      "actionVariants": {
        "buyer": { "positive": "...", "neutral": "...", "negative": "..." },
        "owner": { "positive": "...", "neutral": "...", "negative": "..." }
      }
    }
  ]
}`;

  const processChunk = async ({
    offset: i,
    items: chunk,
  }: {
    offset: number;
    items: NewsPoolItem[];
  }) => {
    const chunkRecords: Array<Omit<V10IssueAtomRecord, "id">> = [];
    const chunkWarnings: string[] = [];
    let chunkTokens = 0;

    const claimEnvelopes = chunk.map((item, idx) =>
      extractIssueClaimEnvelope(item, String(item.id || `atom-${i + idx}`), i + idx),
    );
    const promptItems = chunk.map((item, idx) => ({
      id: String(item.id || item.eventClusterId || `atom-${i + idx}`),
      channel: item.channel ?? "real_estate",
      source: item.source || "업계 보도",
      publishedAt: item.publishedAt || "",
      licenseKind: item.licenseKind || "publisher_link_only",
      title: item.title,
      factSummary: sanitizeReaderText(item.summary || "").slice(0, 280),
      lockedClaims: claimEnvelopes[idx].lockedSummaryLines,
      scopeNotes: claimEnvelopes[idx].scopeGuardNotes,
    }));

    try {
      const { data, response } = await callMagazineJson(
        {
          label: `v10.batch.atoms.${cadence}.${i}`,
          tier: "terra",
          temperature: 0.2,
          maxTokens: 3600,
          timeoutMs: 120_000,
          systemPrompt,
          userPrompt: JSON.stringify({ cadence, items: promptItems }),
        },
        atomChunkResponseSchema,
      );
      chunkTokens += response.tokens;

      for (let k = 0; k < chunk.length; k += 1) {
        const srcItem = chunk[k];
        const itemChannel: SpecificNewsChannelId = ALL_CHANNELS.includes(
          srcItem.channel as SpecificNewsChannelId,
        )
          ? (srcItem.channel as SpecificNewsChannelId)
          : "real_estate";
        const expectedId = String(srcItem.id || srcItem.eventClusterId || `atom-${i + k}`);
        const gen =
          data.atoms.find((a) => a.id === expectedId) ?? data.atoms[k];
        if (!gen) continue;

        let factLine = cleanV10Orthography(gen.factLine);
        const licenseKind = srcItem.licenseKind ?? "publisher_link_only";
        if (
          licenseKind === "publisher_link_only" &&
          srcItem.summary &&
          findVerbatimCopyOverlap(srcItem.summary, factLine, 10) !== null
        ) {
          factLine = cleanV10Orthography(
            buildSafeFactAtomFallbackBrief(srcItem, "buyer").split(/(?<=[.!?])\s+/)[0] ||
              factLine,
          );
        }

        const title = cleanV10Orthography(gen.title).slice(0, 40);
        const actionVariants: V10ActionVariantMap = {
          buyer: {
            positive: cleanV10Orthography(gen.actionVariants.buyer.positive, "buyer"),
            neutral: cleanV10Orthography(gen.actionVariants.buyer.neutral, "buyer"),
            negative: cleanV10Orthography(gen.actionVariants.buyer.negative, "buyer"),
          },
          owner: {
            positive: cleanV10Orthography(gen.actionVariants.owner.positive, "owner"),
            neutral: cleanV10Orthography(gen.actionVariants.owner.neutral, "owner"),
            negative: cleanV10Orthography(gen.actionVariants.owner.negative, "owner"),
          },
        };

        const groundingContext = `${srcItem.title}\n${srcItem.summary ?? ""}\n${claimEnvelopes[k].lockedSummaryLines.join("\n")}`;
        const validation = validateAtomAllVariants({
          cadence,
          title,
          factLine,
          actionVariants,
          channel: itemChannel,
          sources: [srcItem.source || "업계 보도"],
          groundingContext,
          rawSummaryForCopyright: srcItem.summary ?? "",
          licenseKind,
        });

        const endingTags: V10EndingTagMap = {
          buyer: {
            positive: detectActionEndingTag(actionVariants.buyer.positive),
            neutral: detectActionEndingTag(actionVariants.buyer.neutral),
            negative: detectActionEndingTag(actionVariants.buyer.negative),
          },
          owner: {
            positive: detectActionEndingTag(actionVariants.owner.positive),
            neutral: detectActionEndingTag(actionVariants.owner.neutral),
            negative: detectActionEndingTag(actionVariants.owner.negative),
          },
        };

        if (!validation.ok) {
          chunkWarnings.push(`ATOM_REJECTED(${expectedId}): ${validation.messages.join("; ")}`);
        }

        chunkRecords.push({
          cadence,
          periodKey,
          eventClusterId: srcItem.eventClusterId || expectedId,
          channel: itemChannel,
          memoTone: CHANNEL_FIXED_TONE[itemChannel],
          regions: Array.isArray(srcItem.regions) && srcItem.regions.length > 0 ? srcItem.regions : ["all"],
          licenseKind,
          sources: [
            {
              source: srcItem.source || "업계 보도",
              url: srcItem.url ?? null,
              publishedAt: srcItem.publishedAt ?? null,
              licenseKind,
            },
          ],
          claimIr: { claims: claimEnvelopes[k].claims },
          title,
          factLine,
          actionVariants,
          endingTags,
          qualityStatus: validation.ok ? "verified" : "rejected",
          invariantSummary: {
            s0Count: validation.s0Count,
            s1Count: validation.s1Count,
            messages: validation.messages,
          },
          sourcePublishedAt: srcItem.publishedAt ?? null,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      chunkWarnings.push(`ATOM_CHUNK_${i}_ERROR: ${msg.slice(0, 140)}`);
      log.warn("[v10-batch] atom chunk failed", { i, error: msg });
    }

    return { chunkRecords, chunkWarnings, chunkTokens };
  };

  const records: Array<Omit<V10IssueAtomRecord, "id">> = [];
  for (let b = 0; b < chunks.length; b += 2) {
    const batch = chunks.slice(b, b + 2);
    const results = await Promise.all(batch.map(processChunk));
    for (const r of results) {
      tokensUsed += r.chunkTokens;
      warnings.push(...r.chunkWarnings);
      records.push(...r.chunkRecords);
    }
  }

  const upsertRes = await upsertV10IssueAtoms(supabase, records);
  if (upsertRes.migrationPending) {
    warnings.push("MIGRATION_PENDING:newsletter_issue_atoms");
  } else if (upsertRes.error) {
    warnings.push(`ATOM_UPSERT_ERROR: ${upsertRes.error}`);
  }

  const verifiedCount = records.filter((r) => r.qualityStatus === "verified").length;
  const rejectedCount = records.length - verifiedCount;
  return {
    periodKey,
    atomsVerified: verifiedCount,
    atomsRejected: rejectedCount,
    tokensUsed,
    warnings,
  };
}

function selectRegionAtoms(
  atoms: readonly V10IssueAtomRecord[],
  regionKey: V10EnsembleRegionKey,
  count: number,
  cadence: V10EnsembleCadence,
): V10IssueAtomRecord[] {
  const scored = [...atoms]
    .filter((a) => {
      if (cadence === "daily" && a.channel === "culture_lifestyle") return false;
      if (/보유세[^.\n]{0,16}3\.5%/.test(a.factLine) && !/12위/.test(a.factLine)) return false;
      return true;
    })
    .map((a) => {
    const regionMatch =
      regionKey !== "seoul_all" &&
      (a.regions.includes(regionKey) ||
        (regionKey === "mapo" && a.regions.includes("mapo_yongsan")) ||
        (regionKey === "songpa" && a.regions.includes("songpa_gangdong")) ||
        (regionKey === "bundang" && a.regions.includes("bundang_pangyo")));
    return { atom: a, score: regionMatch ? 100 : 10 };
  });
  scored.sort((a, b) => b.score - a.score);

  const chosen: V10IssueAtomRecord[] = [];
  const usedChannels = new Set<SpecificNewsChannelId>();
  for (const s of scored) {
    if (chosen.length >= count) break;
    if (usedChannels.has(s.atom.channel)) continue;
    usedChannels.add(s.atom.channel);
    chosen.push(s.atom);
  }
  return chosen;
}

async function loadMonthlyChartsForRegion(
  supabase: SupabaseClient,
  regionKey: V10EnsembleRegionKey,
  audienceRole: V10AudienceRole,
  targetYm: string,
): Promise<MonthlyRegionalChart[]> {
  const labels = toPreferredRegionLabelsForV10Key(regionKey);
  const monthlyRegionKey =
    regionKey === "seoul_all" ? "gbd" : mapPreferredRegionsToMonthlyKey(labels);

  const specKey =
    regionKey === "mapo"
      ? "mapo_yongsan"
      : regionKey === "songpa"
        ? "songpa_gangdong"
        : regionKey === "bundang"
          ? "bundang_pangyo"
          : regionKey === "west_gyeonggi"
            ? "seoul_other"
            : regionKey;
  const spec =
    specKey === "seoul_all"
      ? null
      : STANDARD_REGION_SPECS.find((s) => s.key === specKey) ?? null;

  try {
    const [rpcRes, snapRes] = await Promise.all([
      supabase.rpc("get_monthly_regional_tx_stats", {
        p_sigungu_codes: spec ? [...spec.sigunguCodes] : [],
        p_district_keywords: spec ? [...spec.districtNames] : [],
        p_months: 6,
        p_anchor_ym: targetYm,
      }),
      supabase
        .from("monthly_market_snapshots")
        .select("macro_series, rental_series")
        .eq("region_key", specKey === "seoul_all" ? "seoul_all" : specKey)
        .order("ym", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const rpcRows = Array.isArray(rpcRes.data)
      ? (rpcRes.data as RpcMonthlyTxStatRow[])
      : [];
    const snapObj = (snapRes.data ?? null) as {
      macro_series?: unknown;
      rental_series?: unknown;
    } | null;

    if (rpcRows.length > 0) {
      const charts = hydrateMonthlyChartsFromRpcRows({
        regionKey: monthlyRegionKey,
        yearMonth: targetYm,
        audienceRole,
        includeConstructionCostChart: false,
        rpcRows,
        bokLoanRates: Array.isArray(snapObj?.macro_series)
          ? (snapObj.macro_series as never[])
          : undefined,
        rentalRows: Array.isArray(snapObj?.rental_series)
          ? (snapObj.rental_series as never[])
          : undefined,
      });
      return sanitizeMonthlyChartsForReader(charts);
    }
  } catch {
    // fallback to default graphic pair
  }

  return sanitizeMonthlyChartsForReader(
    buildDefaultMonthlyGraphicPair(monthlyRegionKey, "molit_bok", audienceRole, {
      includeConstructionCostChart: false,
    }),
  );
}

/**
 * Layer B 배치: 활성 브로커 권역 + `seoul_all`에 대해 6조합(`buyer|owner × positive|neutral|negative`)
 * 마스터 앙상블을 단일 Structured Output LLM 호출(권역당 1회)로 생성하고 `S0 = 0 && L0 P0 = 0`만 `verified` 적재한다.
 */
export async function buildMasterEnsemblesBatch(
  supabase: SupabaseClient,
  opts: {
    cadence: V10EnsembleCadence;
    periodKey?: string;
    regionKeys?: readonly V10EnsembleRegionKey[];
    batchRunId?: string | null;
  },
): Promise<{
  periodKey: string;
  ensemblesVerified: number;
  ensemblesRejected: number;
  tokensUsed: number;
  warnings: string[];
}> {
  const cadence = opts.cadence;
  const periodKey = opts.periodKey ?? resolvePeriodKeyForCadence(cadence);
  const warnings: string[] = [];
  let tokensUsed = 0;

  let atoms = await loadVerifiedIssueAtoms(supabase, { cadence, periodKey, limit: 30 });
  if (atoms.length === 0) {
    atoms = await loadVerifiedIssueAtoms(supabase, { cadence, limit: 30 });
  }
  if (atoms.length === 0) {
    return {
      periodKey,
      ensemblesVerified: 0,
      ensemblesRejected: 0,
      tokensUsed: 0,
      warnings: ["NO_VERIFIED_ATOMS_AVAILABLE"],
    };
  }

  let targetRegions: V10EnsembleRegionKey[];
  if (opts.regionKeys && opts.regionKeys.length > 0) {
    targetRegions = Array.from(new Set([...opts.regionKeys, "seoul_all"]));
  } else {
    const active = await resolveActiveBrokerRegions(supabase, { minRegions: 3, maxRegions: 5 });
    targetRegions = Array.from(
      new Set([
        "seoul_all" as V10EnsembleRegionKey,
        ...active.regions.map((r) => normalizeV10EnsembleRegionKey([r.presetId])),
      ]),
    );
  }

  const issueCount = cadence === "daily" ? 3 : cadence === "monthly" ? 4 : 4;
  const targetYm = previousMonthKst();
  const toSave: Array<Omit<V10MasterEnsembleRecord, "id">> = [];

  const processRegion = async (regionKey: V10EnsembleRegionKey) => {
    const regionSave: Array<Omit<V10MasterEnsembleRecord, "id">> = [];
    const regionWarnings: string[] = [];
    let regionTokens = 0;

    const regionAtoms = selectRegionAtoms(atoms, regionKey, issueCount, cadence);
    if (regionAtoms.length === 0) {
      return { regionSave, regionWarnings, regionTokens };
    }

    const groundingContext = [
      ...regionAtoms.map(
        (a, i) =>
          `[이슈#${i + 1} (${a.channel})] ${a.title}\n사실: ${a.factLine}\n지역:${a.regions.join(",")}`,
      ),
    ].join("\n\n");

    const monthlyChartsBuyer =
      cadence === "monthly"
        ? await loadMonthlyChartsForRegion(supabase, regionKey, "buyer", targetYm)
        : [];
    const monthlyChartsOwner =
      cadence === "monthly"
        ? await loadMonthlyChartsForRegion(supabase, regionKey, "owner", targetYm)
        : [];
    const chartFacts =
      cadence === "monthly"
        ? monthlyChartsBuyer
            .map(
              (c) =>
                `[차트:${c.title}] ${c.highlightMetric?.label ?? ""}=${c.highlightMetric?.value ?? ""} (${c.highlightMetric?.deltaText ?? ""})`,
            )
            .join("\n")
        : "";
    const monthlyRegionLead =
      regionKey === "gbd"
        ? "강남·서초"
        : regionKey === "seongsu"
          ? "성수"
          : regionKey === "ybd"
            ? "여의도"
            : regionKey === "mapo"
              ? "마포·용산"
              : regionKey === "songpa"
                ? "송파·강동"
                : regionKey === "bundang"
                  ? "분당·판교"
                  : "서울";
    const monthlyBriefingContract =
      cadence === "monthly"
        ? `\n7. [월간호 브리핑 계약] briefingBullets[0]은 반드시 '${monthlyRegionLead} 통건물 거래는 ~'처럼 '강남·서초/성수/서울' 권역명+통건물 주어로 월간 수급 흐름을 씁니다('테헤란로'만 단독 표기 금지). [1]은 월간 금리·자금 추이, [2]는 표지 핵심 공실·세제 팩트로 작성하며, '이번 주'·'이달 안에' 같은 시점 오기를 절대 쓰지 마세요.`
        : "";

    const systemPrompt = `${V9_POSITIVE_STYLEBOOK}

[v10 Layer B 마스터 앙상블 6조합 일괄 생성 계약]
1. 입력된 확정 이슈 원자(factLine)와${cadence === "monthly" ? " 월간 차트 팩트만을" : " 사실만을"} 근거로, 6개 조합(buyer_positive, buyer_neutral, buyer_negative, owner_positive, owner_neutral, owner_negative)의 표지 headline과 브리핑 3줄(briefingBullets)을 작성합니다.
2. 표지(headline)는 14~26자(21px 고려 25자 이하) 체언형으로 작성하고, 표지에 쓴 % 수치와 비교 권역('성수 대비 홍대·합정' 등)은 반드시 입력된 이슈 원자 안에 근거가 있어야 합니다. negative 조합 표지에는 취약 지표나 대비(양호 A vs 취약 B)를 명시하세요.
3. briefingBullets는 정확히 3줄 완결 경어체(~습니다/~입니다, 각 30~54자)로 작성하며, 3줄이 서로 다른 이슈(1: 시장/수급, 2: 금리/금융, 3: 세제/입지/실행)를 다루어 중복을 피하세요.
4. owner_* 조합에는 매수 권유('매입가'·'관심 건물'·'인수 대출')를 쓰지 말고 보유 자산 운영·임대차·대환·매각 시점 관점으로 작성하세요.
5. '대출 한도(LTV)', '담보 비중', '차환'('대환' 사용), '코리아' 임의 법인 수식, '점검' 남발('확인'·'검토'·'비교' 우선), '~할 필요가 있습니다/~볼 수 있습니다' 공허 어미를 쓰지 마세요.
6. [문장 복붙 금지] briefingBullets[0..2]는 입력된 issue.title / issue.factLine 문장을 그대로 베껴 쓰지 마십시오(Jaccard 어휘 중복 50% 미만). 기관·수치는 유지하되, 서로 다른 문장 구조와 시장 흐름·체크 관점으로 34~54자 이내 1문장('~습니다./~입니다.')으로 새롭게 요약하세요.${monthlyBriefingContract}

[필수 JSON 출력 스키마 — 반드시 아래 6개 키를 모두 포함]
{
  "combos": {
    "buyer_positive": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "buyer_neutral": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "buyer_negative": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "owner_positive": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "owner_neutral": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "owner_negative": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] }
  }
}`;

    try {
      const { data, response } = await callMagazineJson(
        {
          label: `v10.batch.ensemble.${cadence}.${regionKey}`,
          tier: "terra",
          temperature: 0.25,
          maxTokens: 3800,
          timeoutMs: 120_000,
          systemPrompt,
          userPrompt: JSON.stringify({
            cadence,
            periodKey,
            regionKey,
            regionLabels: toPreferredRegionLabelsForV10Key(regionKey),
            issues: regionAtoms.map((a) => ({
              id: a.id,
              channel: a.channel,
              title: a.title,
              factLine: a.factLine,
              regions: a.regions,
            })),
            ...(chartFacts ? { monthlyCharts: chartFacts } : {}),
          }),
        },
        regionEnsemblesResponseSchema,
      );
      tokensUsed += response.tokens;

      for (const role of AUDIENCE_ROLES) {
        for (const stance of TONE_STANCES) {
          const comboKey = `${role}_${stance}` as keyof typeof data.combos;
          const combo = data.combos[comboKey];

          let headline = cleanV10Orthography(combo.headline, role);
          let briefingBullets = combo.briefingBullets
            .slice(0, 3)
            .map((b) => cleanV10Orthography(b.replace(/^[•\-\s]+/, ""), role));

          if (
            cadence === "monthly" &&
            briefingBullets[0] &&
            !/(?:영등포|여의도|성동|성수|송파|강동|분당|판교|강남|서초|마포|용산|서울)/.test(
              briefingBullets[0],
            )
          ) {
            briefingBullets[0] = `${monthlyRegionLead} ${briefingBullets[0]}`;
          }

          // 이 조합에 맞는 기본 이슈 스냅샷 구성(호 내 종결어미 중복 0건 유지)
          const usedEndings = new Set<string>();
          let unitIssuesSnapshot: AxiosUnitIssue[] = regionAtoms.map((a, idx) => {
            const rawAction = a.actionVariants[role][stance] || a.actionVariants.buyer.neutral;
            const cleanFact = cleanV10Orthography(a.factLine, role);
            const cleanAction = cleanV10Orthography(rawAction, role);
            const endingId = a.endingTags?.[role]?.[stance] ?? detectActionEndingTag(cleanAction);
            usedEndings.add(endingId);
            return {
              id: a.id || `atom-${idx}`,
              channel: a.channel,
              memoTone: a.memoTone,
              title: a.title,
              brief: `${cleanFact} ${cleanAction}`.trim(),
              sources: a.sources.map((s) => s.source).filter(Boolean),
              url: a.sources[0]?.url ?? undefined,
              publishedAtYmd: a.sourcePublishedAt?.slice(0, 10),
              eventClusterId: a.eventClusterId,
            };
          });

          // L0-NL-14 상투어('점검' <= 2, '관건' <= 1) 호 내 초과분 결정론적 치환
          const replaceExcessWord = (target: string, word: string, alt: string, remain: { count: number }): string => {
            if (remain.count <= 0) return target;
            return target.replace(new RegExp(word, "g"), () => {
              if (remain.count > 0) {
                remain.count -= 1;
                return alt;
              }
              return word;
            });
          };
          const fullEditionCopy = [headline, ...briefingBullets, ...unitIssuesSnapshot.map((u) => `${u.title} ${u.brief}`)].join(" ");
          const jeomgeomExcess = { count: Math.max(0, (fullEditionCopy.match(/점검/g) ?? []).length - 2) };
          if (jeomgeomExcess.count > 0) {
            unitIssuesSnapshot = unitIssuesSnapshot.map((u) => ({
              ...u,
              brief: replaceExcessWord(u.brief, "점검", "확인", jeomgeomExcess),
            }));
            briefingBullets = briefingBullets.map((b) => replaceExcessWord(b, "점검", "확인", jeomgeomExcess));
          }
          const gwanggeonExcess = { count: Math.max(0, (fullEditionCopy.match(/관건/g) ?? []).length - 1) };
          if (gwanggeonExcess.count > 0) {
            unitIssuesSnapshot = unitIssuesSnapshot.map((u) => ({
              ...u,
              brief: replaceExcessWord(u.brief, "관건", "핵심", gwanggeonExcess),
            }));
            briefingBullets = briefingBullets.map((b) => replaceExcessWord(b, "관건", "핵심", gwanggeonExcess));
          }

          const chartsForRole = role === "owner" ? monthlyChartsOwner : monthlyChartsBuyer;
          const roleChartGrounding =
            cadence === "monthly" ? serializeMonthlyChartsForGrounding(chartsForRole) : "";
          const persistedGroundingContext = [groundingContext, roleChartGrounding || chartFacts]
            .filter(Boolean)
            .join("\n");
          const monthlyDashboard =
            cadence === "monthly"
              ? (buildMonthlyDashboard({
                  flowSummary: `${toPreferredRegionLabelsForV10Key(regionKey)[0]} ${targetYm} 월간 시장 점검 요약입니다.`,
                  rowsByCategory: deriveDashboardRowsFromIssues({
                    issues: unitIssuesSnapshot.map((u) => ({
                      title: u.title,
                      brief: u.brief,
                      primaryCategory: u.channel,
                    })),
                    monthlyCharts: chartsForRole,
                  }),
                }) as unknown as Record<string, unknown>)
              : null;

          const makeSnapshot = (h: string, bullets: string[]): V9EditionSnapshot => ({
            cadence: cadence === "special" ? "daily" : cadence,
            audienceRole: role,
            toneStance: stance,
            isXlarge: false,
            preferredRegions: toPreferredRegionLabelsForV10Key(regionKey),
            headline: h,
            briefingBody: bullets.map((b) => `• ${b}`).join("\n"),
            unitIssues: unitIssuesSnapshot,
            groundingContext: persistedGroundingContext,
          });

          let invViolations = checkV9SymmetricInvariants(makeSnapshot(headline, briefingBullets));
          let sev = summarizeInvariantSeverity(invViolations);

          const runL0ForCandidate = (h: string, bullets: string[]) =>
            lintNewsletterRecordV2({
              id: `v10-${cadence}-${regionKey}-${comboKey}`,
              category: "newsletter",
              title: `${regionKey} ${cadence}`,
              subtitle: "",
              auditFocus: "",
              cadence: cadence === "special" ? "daily" : cadence,
              toneStance: stance,
              voicePreset: "calm_advisor",
              audienceRole: role,
              defaultFontScale: "normal",
              yearMonthLabel: targetYm,
              issueDate: todayKst(),
              monthlyRegion: "gbd",
              preferredRegions: toPreferredRegionLabelsForV10Key(regionKey),
              preferredChannels: unitIssuesSnapshot
                .map((u) => u.channel)
                .filter((c): c is SpecificNewsChannelId => Boolean(c)),
              brokerName: "빌딩파트너",
              brokerOffice: "빌딩파트너중개",
              brokerPhone: "02-0000-0000",
              rawCandidateArticles: regionAtoms.map((a, idx) => ({
                id: a.id || `atom-${idx}`,
                title: a.title,
                summary: "",
                channel: a.channel,
                source: a.sources[0]?.source || "업계 보도",
                url: a.sources[0]?.url ?? undefined,
                publishedAt: a.sourcePublishedAt ?? undefined,
                fetchOrigin: "supabase_db" as const,
              })),
              monthlyCharts: chartsForRole,
              headline: h,
              briefingBody: bullets.map((b) => `• ${b}`).join("\n"),
              unitIssues: unitIssuesSnapshot,
              selectedDeals: [],
              dealComments: {},
              clusterUsedFallback: false,
              modelSlug: response.model,
              latencyMs: response.latencyMs,
              warnings: [],
              oracles: [],
            });

          let l0Violations = runL0ForCandidate(headline, briefingBullets);
          let l0P0List = l0Violations.filter((v) => v.severity === "P0");

          // S0 또는 L0 P0가 headline 또는 briefing에 있으면 슬롯별로 지시사항을 통합해 최대 3슬롯 Slot-Freeze LUNA 단일 수선
          const rawHeaderFixes: Array<{ slotId: string; line: string }> = [
            ...invViolations
              .filter(
                (v) =>
                  v.severity === "S0" &&
                  (v.slotId === "headline" || /^briefing\[\d\]$/.test(v.slotId)),
              )
              .map((v) => ({
                slotId: v.slotId,
                line: `[${v.severity}/${v.invariantId}] ${v.fixInstruction}`,
              })),
            ...l0P0List
              .filter((v) => v.slotId === "headline" || /^briefing\[\d\]$/.test(v.slotId))
              .map((v) => ({
                slotId: v.slotId,
                line: `[P0/${v.ruleId}] ${v.message} 반드시 이슈 본문 문장을 그대로 반복하지 말고 36~52자 새 문장으로 작성하십시오.`,
              })),
          ];
          const groupedFixes = new Map<string, string[]>();
          for (const item of rawHeaderFixes) {
            const list = groupedFixes.get(item.slotId) ?? [];
            list.push(item.line);
            groupedFixes.set(item.slotId, list);
          }
          const headerFixTargets = Array.from(groupedFixes.entries())
            .slice(0, 3)
            .map(([slotId, instructions]) => ({ slotId, instructions }));

          for (const fix of headerFixTargets) {
            try {
              const repairPrompt = buildV9SlotFreezeRepairPrompt({
                slotId: fix.slotId,
                currentText:
                  fix.slotId === "headline"
                    ? headline
                    : briefingBullets[Number(fix.slotId.match(/\d/)?.[0] ?? 0)] ?? "",
                slotPlanDescription:
                  fix.slotId === "headline"
                    ? "표지 제목 16~26자 체언형, 본문 이슈 수치/권역 일치"
                    : "브리핑 완결 경어체 1문장 32~52자, 이슈 1문장과 단어 복붙 금지",
                allowedFacts: persistedGroundingContext.slice(0, 3200),
                fixInstructions: fix.instructions,
                usedNumbersInFrozenSlots: [],
                usedEndingsInFrozenSlots: [],
                lawFactSheet: V9_CRE_TAX_LEASE_FACTSHEET_SSOT,
              });
              const repairRes = await callMagazineJson(
                {
                  label: `v10.batch.repair.${regionKey}.${comboKey}.${fix.slotId}`,
                  tier: "luna",
                  temperature: 0.2,
                  maxTokens: 320,
                  timeoutMs: 25_000,
                  systemPrompt: repairPrompt.systemPrompt,
                  userPrompt: repairPrompt.userPrompt,
                },
                slotRepairResponseSchema,
              );
              tokensUsed += repairRes.response.tokens;
              const repaired = applySingleFrozenSlotReplacement(
                {
                  headline,
                  briefingBody: briefingBullets.map((b) => `• ${b}`).join("\n"),
                  unitIssues: unitIssuesSnapshot,
                },
                fix.slotId,
                cleanV10Orthography(repairRes.data.text, role),
              );
              const candidateBullets = repaired.briefingBody
                .split("\n")
                .map((l) => l.replace(/^[•\-\s]+/, "").trim())
                .filter(Boolean);
              if (
                cadence === "monthly" &&
                candidateBullets[0] &&
                !/(?:영등포|여의도|성동|성수|송파|강동|분당|판교|강남|서초|마포|용산|서울)/.test(
                  candidateBullets[0],
                )
              ) {
                candidateBullets[0] = `${monthlyRegionLead} ${candidateBullets[0]}`;
              }
              const candInv = checkV9SymmetricInvariants(
                makeSnapshot(repaired.headline, candidateBullets),
              );
              const candSev = summarizeInvariantSeverity(candInv);
              const candL0P0 = runL0ForCandidate(repaired.headline, candidateBullets).filter(
                (v) => v.severity === "P0",
              ).length;
              if (candSev.s0 + candL0P0 <= sev.s0 + l0P0List.length) {
                headline = repaired.headline;
                briefingBullets = candidateBullets;
                invViolations = candInv;
                sev = candSev;
                l0Violations = runL0ForCandidate(headline, briefingBullets);
                l0P0List = l0Violations.filter((v) => v.severity === "P0");
              }
            } catch {
              // keep previous snapshot
            }
          }

          const l0P0Count = l0P0List.length;
          const passed = sev.s0 === 0 && l0P0Count === 0;

          if (!passed) {
            const s0Details = invViolations
              .filter((v) => v.severity === "S0")
              .map((v) => `${v.slotId}:${v.invariantId}:${v.message.slice(0, 48)}`);
            const p0Details = l0P0List.map(
              (v) => `${v.slotId}:${v.ruleId}:${v.message.slice(0, 48)}`,
            );
            warnings.push(
              `ENSEMBLE_REJECTED(${regionKey}/${comboKey}): S0=${sev.s0}, P0=${l0P0Count} [${[...s0Details, ...p0Details].slice(0, 4).join(" / ")}]`,
            );
          }

          regionSave.push({
            cadence,
            periodKey,
            regionKey,
            audienceRole: role,
            toneStance: stance,
            headline,
            alternativeHeadlines: combo.alternativeHeadlines
              .map((h) => cleanV10Orthography(h, role))
              .slice(0, 2),
            briefingBullets,
            defaultAtomIds: regionAtoms.map((a) => a.id).filter(Boolean),
            unitIssuesSnapshot,
            monthlyCharts: cadence === "monthly" ? chartsForRole : null,
            monthlyDashboard,
            groundingContext: persistedGroundingContext,
            qualityStatus: passed ? "verified" : "rejected",
            s0Violations: sev.s0 + l0P0Count,
            s1Violations: sev.s1,
            batchRunId: opts.batchRunId ?? null,
            verifiedAt: passed ? new Date().toISOString() : null,
          });
        }
      }
      regionTokens += response.tokens;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      regionWarnings.push(`ENSEMBLE_REGION_${regionKey}_ERROR: ${msg.slice(0, 140)}`);
      log.warn("[v10-batch] region ensemble failed", { regionKey, error: msg });
    }
    return { regionSave, regionWarnings, regionTokens };
  };

  for (let r = 0; r < targetRegions.length; r += 2) {
    const batch = targetRegions.slice(r, r + 2);
    const results = await Promise.all(batch.map(processRegion));
    for (const res of results) {
      tokensUsed += res.regionTokens;
      warnings.push(...res.regionWarnings);
      toSave.push(...res.regionSave);
    }
  }

  const saveRes = await upsertV10MasterEnsembles(supabase, toSave);
  if (saveRes.migrationPending) {
    warnings.push("MIGRATION_PENDING:newsletter_master_ensembles");
  } else if (saveRes.error) {
    warnings.push(`ENSEMBLE_UPSERT_ERROR: ${saveRes.error}`);
  }

  const ensemblesVerified = toSave.filter((e) => e.qualityStatus === "verified").length;
  const ensemblesRejected = toSave.length - ensemblesVerified;
  return {
    periodKey,
    ensemblesVerified,
    ensemblesRejected,
    tokensUsed,
    warnings,
  };
}

/**
 * Layer A + Layer B 통합 실행 진입점 (Vercel Cron & 수동 시드 공용).
 */
export async function runV10EnsembleBatchPipeline(
  supabase: SupabaseClient,
  opts: {
    cadence: V10EnsembleCadence;
    periodKey?: string;
    regionKeys?: readonly V10EnsembleRegionKey[];
    maxAtoms?: number;
  },
): Promise<{
  runId: string | null;
  cadence: V10EnsembleCadence;
  periodKey: string;
  atomsVerified: number;
  atomsRejected: number;
  ensemblesVerified: number;
  ensemblesRejected: number;
  totalTokens: number;
  durationMs: number;
  warnings: string[];
}> {
  const startedAt = Date.now();
  const periodKey = opts.periodKey ?? resolvePeriodKeyForCadence(opts.cadence);
  const runId = await startV10BatchRun(supabase, opts.cadence, periodKey);

  try {
    const atomRes = await buildVerifiedIssueAtomsBatch(supabase, {
      cadence: opts.cadence,
      periodKey,
      maxAtoms: opts.maxAtoms,
    });
    const ensRes = await buildMasterEnsemblesBatch(supabase, {
      cadence: opts.cadence,
      periodKey,
      regionKeys: opts.regionKeys,
      batchRunId: runId,
    });

    const durationMs = Date.now() - startedAt;
    const totalTokens = atomRes.tokensUsed + ensRes.tokensUsed;
    const warnings = [...atomRes.warnings, ...ensRes.warnings];
    const status =
      ensRes.ensemblesVerified === 0 && atomRes.atomsVerified === 0
        ? "failed"
        : warnings.length > 0
          ? "partial"
          : "ok";

    await finishV10BatchRun(supabase, runId, {
      status,
      atomsVerified: atomRes.atomsVerified,
      atomsRejected: atomRes.atomsRejected,
      ensemblesVerified: ensRes.ensemblesVerified,
      ensemblesRejected: ensRes.ensemblesRejected,
      totalTokens,
      durationMs,
      warnings,
    });

    await recordCollectorHealth(supabase, {
      collectorName: `v10-ensemble-batch-${opts.cadence}`,
      status: status === "failed" ? "error" : status === "partial" ? "warn" : "ok",
      metrics: {
        periodKey,
        atomsVerified: atomRes.atomsVerified,
        atomsRejected: atomRes.atomsRejected,
        ensemblesVerified: ensRes.ensemblesVerified,
        ensemblesRejected: ensRes.ensemblesRejected,
        totalTokens,
      },
      warnings: warnings.slice(0, 10),
      durationMs,
    });

    return {
      runId,
      cadence: opts.cadence,
      periodKey,
      atomsVerified: atomRes.atomsVerified,
      atomsRejected: atomRes.atomsRejected,
      ensemblesVerified: ensRes.ensemblesVerified,
      ensemblesRejected: ensRes.ensemblesRejected,
      totalTokens,
      durationMs,
      warnings,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    await finishV10BatchRun(supabase, runId, {
      status: "failed",
      atomsVerified: 0,
      atomsRejected: 0,
      ensemblesVerified: 0,
      ensemblesRejected: 0,
      totalTokens: 0,
      durationMs,
      warnings: [msg.slice(0, 200)],
    });
    throw err;
  }
}
