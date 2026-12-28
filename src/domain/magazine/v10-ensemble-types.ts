/**
 * @file src/domain/magazine/v10-ensemble-types.ts
 * @description CRE DealCard v10 — 공용 마스터 앙상블 배치(Layer A/B) + 1초 실시간 조합(Layer C) 공용 타입 & 정규화 유틸.
 */

import { matchBrokerRegionPresetId } from "@/domain/external/active-region-resolver";
import { mapPreferredRegionsToStandardCodes } from "@/domain/external/collector-regions";
import { isoWeekLabel, previousMonthKst, todayKst } from "@/lib/magazine/kst";
import type { SpecificNewsChannelId } from "./news-channels";
import type { AxiosUnitIssue, MonthlyRegionalChart, PostItTone } from "./types";
import type { MarketDataStripV12 } from "./v11/market-data-strip";
import type { OutlinkHeadlineV115 } from "./v11/types";

export type V10EnsembleCadence = "daily" | "weekly" | "monthly" | "special";

export type V10EnsembleRegionKey =
  | "gbd"
  | "seongsu"
  | "mapo"
  | "cbd"
  | "ybd"
  | "songpa"
  | "bundang"
  | "west_gyeonggi"
  | "seoul_all";

export type V10AudienceRole = "buyer" | "owner";
export type V10ToneStance = "positive" | "neutral" | "negative";
export type V10VoicePreset = "calm_advisor" | "field_broker" | "yield_focused";
export type V10QualityStatus = "draft" | "verified" | "rejected";

export type V10ActionVariantMap = Record<
  V10AudienceRole,
  Record<V10ToneStance, string>
>;

export type V10EndingTagMap = Partial<
  Record<V10AudienceRole, Partial<Record<V10ToneStance, string>>>
>;

export interface V10IssueAtomSource {
  source: string;
  url?: string | null;
  publishedAt?: string | null;
  licenseKind?: string;
}

export interface V10IssueAtomRecord {
  id: string;
  cadence: V10EnsembleCadence;
  periodKey: string;
  eventClusterId: string;
  channel: SpecificNewsChannelId;
  memoTone: PostItTone;
  regions: string[];
  licenseKind: string;
  sources: V10IssueAtomSource[];
  claimIr: Record<string, unknown>;
  title: string;
  factLine: string;
  factLineSha256?: string;
  actionVariants: V10ActionVariantMap;
  endingTags: V10EndingTagMap;
  qualityStatus: V10QualityStatus;
  invariantSummary: Record<string, unknown>;
  sourcePublishedAt: string | null;
}

export interface V10MasterEnsembleRecord {
  id: string;
  cadence: V10EnsembleCadence;
  periodKey: string;
  regionKey: V10EnsembleRegionKey;
  audienceRole: V10AudienceRole;
  toneStance: V10ToneStance;
  headline: string;
  alternativeHeadlines: string[];
  briefingBullets: string[];
  defaultAtomIds: string[];
  unitIssuesSnapshot: AxiosUnitIssue[];
  monthlyCharts: MonthlyRegionalChart[] | null;
  monthlyDashboard: Record<string, unknown> | null;
  marketDataStrip?: MarketDataStripV12 | null;
  outlinkHeadlines?: OutlinkHeadlineV115[];
  groundingContext: string;
  qualityStatus: V10QualityStatus;
  s0Violations: number;
  s1Violations: number;
  batchRunId: string | null;
  verifiedAt: string | null;
}

export interface V10AssembledEdition {
  headline: string;
  alternativeHeadlines: string[];
  briefingTitle: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
  dealComments: Record<string, string>;
  monthlyCharts: MonthlyRegionalChart[];
  monthlyDashboard: Record<string, unknown> | null;
  marketDataStrip?: MarketDataStripV12 | null;
  outlinkHeadlines?: OutlinkHeadlineV115[];
  meta: {
    assembledFromEnsemble: true;
    ensembleId: string;
    periodKey: string;
    regionKey: V10EnsembleRegionKey;
    cadence: V10EnsembleCadence;
    audienceRole: V10AudienceRole;
    toneStance: V10ToneStance;
    voicePreset: V10VoicePreset;
    llmCalls: number;
    latencyMs: number;
    s0Violations: number;
    fallbackToDefaultIssues: boolean;
  };
}

const REGION_KEY_TO_LABELS: Readonly<Record<V10EnsembleRegionKey, readonly string[]>> = {
  gbd: ["강남·서초"],
  seongsu: ["성수·왕십리"],
  mapo: ["마포·홍대·합정"],
  cbd: ["종로·중구"],
  ybd: ["여의도·영등포·당산"],
  songpa: ["잠실·송파·강동"],
  bundang: ["분당·판교"],
  west_gyeonggi: ["부천·인천·경기서부"],
  seoul_all: ["서울 전체", "강남·서초", "성수·왕십리", "여의도·영등포·당산"],
};

const STANDARD_CODE_TO_V10_REGION: Readonly<Record<string, V10EnsembleRegionKey>> = {
  gbd: "gbd",
  seongsu: "seongsu",
  mapo_yongsan: "mapo",
  mapo: "mapo",
  cbd: "cbd",
  ybd: "ybd",
  songpa_gangdong: "songpa",
  songpa: "songpa",
  bundang_pangyo: "bundang",
  bundang: "bundang",
  west_gyeonggi: "west_gyeonggi",
  seoul_other: "seoul_all",
  seoul_all: "seoul_all",
};

/**
 * 브로커 선호 권역 배열·자유 텍스트를 v10 공용 앙상블의 단일 표준 `regionKey`로 정규화한다.
 */
export function normalizeV10EnsembleRegionKey(
  preferredRegions?: readonly string[] | null,
  regionFocus?: string | null,
): V10EnsembleRegionKey {
  const candidates: string[] = [];
  if (Array.isArray(preferredRegions)) {
    for (const r of preferredRegions) {
      if (typeof r === "string" && r.trim()) candidates.push(r.trim());
    }
  }
  if (typeof regionFocus === "string" && regionFocus.trim()) {
    candidates.push(regionFocus.trim());
  }

  for (const raw of candidates) {
    const direct = STANDARD_CODE_TO_V10_REGION[raw.toLowerCase()];
    if (direct) return direct;
    // '용산·한남·이태원' 및 '용인·수원'은 각각 cbd/bundang 프리셋으로 오매핑되지 않게 표준 권역 매퍼를 먼저 적용한다.
    if (/(?:용인|수지|기흥|광교|수원)/.test(raw) && !/(?:분당|판교|성남)/.test(raw)) {
      return "seoul_all";
    }
    const stdCodes = mapPreferredRegionsToStandardCodes([raw]);
    for (const code of stdCodes) {
      if (STANDARD_CODE_TO_V10_REGION[code]) {
        return STANDARD_CODE_TO_V10_REGION[code];
      }
    }
    const matchedPreset = matchBrokerRegionPresetId(raw);
    if (matchedPreset && STANDARD_CODE_TO_V10_REGION[matchedPreset]) {
      return STANDARD_CODE_TO_V10_REGION[matchedPreset];
    }
  }

  return "seoul_all";
}

export function toPreferredRegionLabelsForV10Key(regionKey: V10EnsembleRegionKey): string[] {
  return [...(REGION_KEY_TO_LABELS[regionKey] ?? REGION_KEY_TO_LABELS.seoul_all)];
}

export function normalizeV10Cadence(raw?: string | null): V10EnsembleCadence {
  const clean = String(raw ?? "").trim().toLowerCase();
  if (clean === "daily" || clean === "weekly" || clean === "monthly" || clean === "special") {
    return clean;
  }
  return "weekly";
}

export function resolvePeriodKeyForCadence(
  cadence: V10EnsembleCadence,
  nowDate: Date = new Date(),
  explicitTargetYm?: string | null,
): string {
  const kstToday = todayKst(nowDate);
  if (cadence === "daily" || cadence === "special") return kstToday;
  if (cadence === "weekly") return isoWeekLabel(kstToday);
  if (explicitTargetYm && /^\d{4}-\d{2}$/.test(explicitTargetYm)) {
    return explicitTargetYm;
  }
  return previousMonthKst(nowDate);
}

/**
 * 자료 기준 기간(`periodKey`)과 실행 회차(`cycleId`: 예정 한국 날짜 기반)를 분리한다.
 * 같은 월간 `2026-11` 자료라도 12월 1일·15일·28일 실행은 별도 cycleId로 구분된다.
 */
export function resolveCycleIdForCadence(
  cadence: V10EnsembleCadence,
  periodKey: string,
  scheduledDateKst: string = todayKst(),
): string {
  return `${cadence}/${periodKey}/${scheduledDateKst}`;
}
