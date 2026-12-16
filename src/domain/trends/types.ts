/**
 * @file src/domain/trends/types.ts
 * @description CREDEAL R2.2 시장동향 공간(`/broker/w/trends`) 및 전달 계약(`p1.tx.v1`) 타입 SSOT.
 */

import type { R22CanonicalRegionKey } from "@/domain/magazine/r22-contracts";

export type TrendPopulation = "whole_ge5" | "whole_30_500";
export type TrendAnalysisState = "candidate" | "verified" | "withheld" | "superseded";
export type TrendAvailabilityState = "ready" | "no_data" | "delayed" | "withheld" | "revised";
export type TrendCompleteness = "complete" | "partial" | "missing" | "provisional";
export type TrendSourceRights = "derived_allowed" | "internal" | "unknown" | "blocked";
export type TrendAudienceRole = "buyer" | "owner";
export type TrendDestination = "magazine" | "im" | "dealcards" | "inbox";
export type TrendCadence = "daily" | "weekly" | "monthly";

export type TrendTopicKey =
  | "tx_concentration"
  | "price_per_pyeong"
  | "bok_rates"
  | "vacancy_compare"
  | "rent_index"
  | "urban_plan_permit"
  | "tax_policy"
  | "correction_provisional";

export type TrendTopicGroup =
  | "거래·가격"
  | "금리"
  | "임대·공급"
  | "지역 이슈";

export interface TrendSourceRef {
  id: string;
  upstreamId: string;
  version: string;
  knownAt: string;
  rights: TrendSourceRights;
  agency?: string;
  datasetName?: string;
  url?: string | null;
}

export interface TrendPeriodMetrics {
  start: string;
  endExclusive: string;
  count: number | null;
  totalKrw: number | null;
  largestKrw: number | null;
  completeness: TrendCompleteness;
}

export interface TrendComparisonResult {
  countDelta: number | null;
  totalDeltaKrw: number | null;
  totalDeltaBp: number | null;
  exLargestDeltaKrw: number | null;
}

export interface P1TxAnalysisContract {
  contractVersion: "p1.tx.v1";
  synthetic: boolean;
  analysisId: string;
  revision: number;
  asOf: string;
  reviewAfter: string;
  scope: {
    regionKey: string;
    codeSet: string[];
    label: string;
    regionVersion: string;
    population: TrendPopulation;
    asset: "whole_building";
    dateBasis: "contract";
  };
  sourceRefs: TrendSourceRef[];
  current: TrendPeriodMetrics;
  previous: TrendPeriodMetrics;
  result: TrendComparisonResult;
  state: TrendAnalysisState;
  reasonCodes: string[];
  question: string;
  caveat: string;
}

export interface TrendBarPoint {
  label: string;
  totalValue: number;
  baseValue: number;
  largestValue: number;
  displayTotal: string;
  displaySub?: string;
  tone?: "primary" | "muted" | "accent" | "warn";
}

export interface TrendTableRow {
  periodLabel: string;
  primaryText: string;
  secondaryText: string;
  tertiaryText?: string;
  sampleCount?: number | null;
}

export interface TrendRoleCopy {
  title: string;
  factLine: string;
  actionLine: string;
  brief: string;
  charCount: number;
}

export interface TrendDestinationPreviews {
  magazine: {
    eligibleCadences: readonly TrendCadence[];
    ineligibleReasons: Partial<Record<TrendCadence, string>>;
    channel: "real_estate" | "economy_finance" | "commercial_trend" | "tax_wealth";
    buyer: TrendRoleCopy;
    owner: TrendRoleCopy;
  };
  im: {
    marketNoteTitle: string;
    marketNoteBody: string;
    scopeLine: string;
  };
  dealcards: {
    privateChecklistTitle: string;
    privateChecklistMemo: string;
    publicLeakBlocked: true;
  };
  inbox: {
    buyer: string;
    owner: string;
    deliveryPolicy: "draft_only";
  };
}

export interface TrendAnalysisSummary {
  analysisId: string;
  revision: number;
  topicKey: TrendTopicKey;
  topicLabel: string;
  topicGroup: TrendTopicGroup;
  regionKey: R22CanonicalRegionKey | string;
  regionLabel: string;
  periodLabel: string;
  headline: string;
  subHeadline: string;
  shortTitle: string;
  asOf: string;
  state: TrendAnalysisState;
  availabilityState: TrendAvailabilityState;
  synthetic: boolean;
  provisional: boolean;
  revisedFrom?: string | null;
  bookmarked?: boolean;
  reasonCodes: string[];
}

export interface TrendAnalysisDetail extends TrendAnalysisSummary {
  contract: P1TxAnalysisContract;
  excludeLargestSupported: boolean;
  populationToggleSupported: boolean;
  activePopulation: TrendPopulation;
  excludeLargest: boolean;
  kpis: Array<{
    label: string;
    value: string;
    deltaText: string;
    tone: "positive" | "negative" | "neutral" | "warn";
  }>;
  chartTitle: string;
  unit: string;
  bars: TrendBarPoint[];
  tableColumns: string[];
  tableRows: TrendTableRow[];
  explanationHeading: string;
  explanationBody: string;
  formulaNote: string;
  exclusionNote: string;
  previews: TrendDestinationPreviews;
}

export type AnalysisRef = Readonly<{
  analysisId: string;
  analysisRevision: number;
}>;

export type WorkTarget =
  | {
      destination: "magazine";
      mode: "review_one";
      role: "buyer" | "owner";
      cadence?: TrendCadence;
      editionId: string;
      expectedDraftVersion: number;
      stableSlotId: string;
      beforeDigest: string;
    }
  | {
      destination: "im";
      mode: "market_note";
      imId?: string;
    }
  | {
      destination: "dealcards";
      mode: "private_check";
      buildingId?: string;
    }
  | {
      destination: "inbox";
      mode: "draft_only";
      threadId?: string;
      role?: "buyer" | "owner";
    };

export type TrendHandoff = AnalysisRef &
  WorkTarget & {
    requestId: string;
    contextId: string;
    population?: TrendPopulation;
    excludeLargest?: boolean;
    keepManualEdit?: boolean;
  };

export interface TrendContextRecord {
  contextId: string;
  brokerUserId: string;
  sourceWorkspace: TrendDestination | "home";
  draftId?: string | null;
  draftVersion?: number;
  stableSlotId?: string | null;
  cadence?: TrendCadence;
  beforeDigest?: string | null;
  beforeText?: string | null;
  analysisId?: string | null;
  regionKey?: string | null;
  returnPath: string;
  focusSelector?: string | null;
  scrollY?: number;
  createdAt: string;
  expiresAt: string;
  consumedAt?: string | null;
}

export interface TrendApplyResult {
  ok: boolean;
  status: 200 | 403 | 409 | 422;
  code:
    | "APPLIED"
    | "IDEMPOTENT_REPLAY"
    | "REVISION_CONFLICT"
    | "REQUEST_ID_MISMATCH"
    | "FORBIDDEN"
    | "WITHHELD_ANALYSIS"
    | "PUBLISHED_READ_ONLY"
    | "INELIGIBLE_CADENCE";
  message: string;
  requestId: string;
  appliedRevision?: number;
  appliedTarget?: TrendDestination;
  appliedContent?: {
    title: string;
    body: string;
    factLine?: string;
    actionLine?: string;
    beforeText?: string | null;
    scopeLine: string;
    requiresApprovalReset?: boolean;
    privateOnly?: boolean;
    draftOnly?: boolean;
  };
  conflictDetail?: {
    expectedRevision: number;
    latestRevision: number;
    latestHeadline: string;
    beforeText?: string | null;
    candidateText?: string | null;
  };
}
