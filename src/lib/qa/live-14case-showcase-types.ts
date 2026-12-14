/**
 * @file src/lib/qa/live-14case-showcase-types.ts
 * @description 실파이프라인 직출 14종(부동산뉴스 6종 + 딜카드 8종) 산출물 감사 쇼케이스 타입 및 오라클 계약 SSOT.
 */
import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import type {
  AxiosUnitIssue,
  MonthlyRegionalChart,
} from "@/domain/magazine/types";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import type { NewsletterCadence } from "@/lib/magazine/newsletter-cadence";

export const QA_LIVE_14CASE_SHOWCASE_WORKBENCH_ID =
  "qa-live-14case-showcase-v1" as const;

export const LIVE_14CASE_CASE_IDS = [
  "NL-LIVE-D1",
  "NL-LIVE-D2",
  "NL-LIVE-W1",
  "NL-LIVE-W2",
  "NL-LIVE-M1",
  "NL-LIVE-M2",
  "DC-LIVE-01",
  "DC-LIVE-02",
  "DC-LIVE-03",
  "DC-LIVE-04",
  "DC-LIVE-05",
  "DC-LIVE-06",
  "DC-LIVE-07",
  "DC-LIVE-08",
] as const;

export type LiveShowcaseCategory = "newsletter" | "dealcard";
export type LiveShowcaseFontScale = "normal" | "large" | "xlarge";

export interface LiveOracleCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  severity: "S0" | "S1";
}

export interface LiveSourceArticleProvenance {
  id: string;
  title: string;
  summary: string;
  source: string;
  url?: string;
  publishedAt?: string;
  channel: string;
  fetchOrigin: "naver_api" | "google_rss" | "press_rss" | "supabase_db";
  clusterSources?: Array<{ source: string; url?: string }>;
}

export interface LiveDealCardCaseRecord {
  id: string;
  category: "dealcard";
  title: string;
  subtitle: string;
  auditFocus: string;
  rawWildMemo: string;
  forbiddenBlindTokens: string[];
  parsedBaselineCard4: Card4Data;
  finalCard4: Card4Data;
  pointCandidates: Array<{
    text: string;
    axis: string;
    recommended: boolean;
  }>;
  aiSource: "llm" | "fallback";
  modelSlug: string;
  latencyMs: number;
  warnings: string[];
  oracles: LiveOracleCheck[];
}

export interface LiveNewsletterCaseRecord {
  id: string;
  category: "newsletter";
  title: string;
  subtitle: string;
  auditFocus: string;
  cadence: Extract<NewsletterCadence, "daily" | "weekly" | "monthly">;
  toneStance: "positive" | "neutral" | "negative";
  voicePreset: "calm_advisor" | "field_broker" | "yield_focused";
  audienceRole: "buyer" | "owner";
  defaultFontScale: LiveShowcaseFontScale;
  yearMonthLabel: string;
  issueDate: string;
  monthlyRegion: MonthlyRegionKey;
  preferredRegions: string[];
  preferredChannels: string[];
  brokerName: string;
  brokerOffice: string;
  brokerPhone: string;
  rawCandidateArticles: LiveSourceArticleProvenance[];
  monthlyCharts: MonthlyRegionalChart[];
  headline: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
  selectedDeals: AssignableDealItem[];
  dealComments: Record<string, string>;
  clusterUsedFallback: boolean;
  modelSlug: string;
  latencyMs: number;
  warnings: string[];
  oracles: LiveOracleCheck[];
}

export type LiveShowcaseCaseUnion =
  | LiveNewsletterCaseRecord
  | LiveDealCardCaseRecord;

export interface Live14CaseShowcaseDataset {
  generatedAt: string;
  generatorCommand: string;
  modelSlug: string;
  liveNewsFetchedCount: number;
  naverApiCount: number;
  rssCount: number;
  dbPoolCount: number;
  newsletterCases: LiveNewsletterCaseRecord[];
  dealCardCases: LiveDealCardCaseRecord[];
}
