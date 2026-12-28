/**
 * src/domain/magazine/v11/types.ts
 *
 * CRE DealCard Newsletter v11.5 Unified — Server-owned Data Contract
 * Merges ChatGPT v11.4-handoff (`edition-v11.4.ts`) strict temporal/sample/denominator/ad contracts
 * with Claude v11.5 (`fact_table` 8-column extraction, reverse-order whole-edition writing,
 * `.hl` balanced headline chunks, 3px left-bar KPI items, 2-Zone separation, and 3-chip Studio desk).
 *
 * Security invariant: Source, Fact, Rule, Ad, and approval hashes are server-owned.
 * Never trust them from an LLM writer response.
 */

import { z } from "zod";
import {
  marketDataStripSchema,
  type MarketDataStripRowV12,
  type MarketDataStripV12,
} from "./market-data-strip";

export type { MarketDataStripRowV12, MarketDataStripV12 };

export type Id = string;
export type NonEmpty<T> = readonly [T, ...T[]];
export type Three<T> = readonly [T, T, T];
export type Four<T> = readonly [T, T, T, T];

export type SourceRights = "facts-only" | "licensed" | "blocked";

export const sourceSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  publisher: z.string().min(1),
  publishedAt: z.string().min(1),
  fetchedAt: z.string().min(1),
  locator: z.string().min(1),
  snapshotHash: z.string().min(1),
  rights: z.enum(["facts-only", "licensed", "blocked"]),
  licenceRef: z.string().optional(),
  attribution: z.string().min(1),
});
export type SourceV11 = z.infer<typeof sourceSchema>;

export const sampleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("case"), n: z.literal(1), row: z.string().min(1) }),
  z.object({
    kind: z.union([z.literal("cases"), z.literal("median")]),
    n: z.number().int().nonnegative(),
    rows: z.array(z.string().min(1)).min(1),
    cohort: z.string().min(1),
  }),
  z.object({
    kind: z.literal("external"),
    n: z.number().int().nonnegative().nullable(),
    methodology: z.string().min(1),
  }),
  z.object({
    kind: z.union([
      z.literal("series"),
      z.literal("rule"),
      z.literal("event"),
      z.literal("scenario"),
    ]),
  }),
]);
export type SampleV11 = z.infer<typeof sampleSchema>;

export const FACT_STAGES = [
  "offer",
  "private-unsold",
  "court-bid",
  "public-bid",
  "award",
  "contract",
  "resolution",
  "committee",
  "closed",
  "observation",
  "forecast",
  "tax",
  "scenario",
] as const;
export type FactStage = (typeof FACT_STAGES)[number];

export const FACT_STRUCTURES = [
  "assetDeal",
  "shareDeal",
  "lease",
  "financing",
  "tax",
  "policy",
  "urbanPlan",
  "macro",
  "other",
] as const;
export type FactStructure = (typeof FACT_STRUCTURES)[number];

export const FACT_UNITS = [
  "KRW",
  "m2",
  "KRW/land-py",
  "KRW/gfa-py",
  "KRW/net-py/month",
  "pct",
  "pp",
  "bp",
  "count",
  "months",
  "m",
  "KRW/month",
  "KRW/year",
] as const;
export type FactUnit = (typeof FACT_UNITS)[number];

export const factSchema = z.object({
  id: z.string().min(1),
  sourceIds: z.array(z.string().min(1)).min(1),
  eventId: z.string().min(1),
  region: z.string().min(1),
  place: z.string().optional(),
  asset: z.string().min(1),
  stage: z.enum(FACT_STAGES),
  structure: z.enum(FACT_STRUCTURES).optional(),
  metric: z.string().min(1),
  denominator: z.string().min(1),
  sample: sampleSchema,
  status: z.enum(["provisional", "final", "cancelled"]),
  /** 실제 사건·거래·의결·관측일 (ISO UTC) */
  eventAt: z.string().min(1),
  /** 최초 공개일·공표일·보도일 (ISO UTC) */
  firstPublicAt: z.string().min(1),
  /** 법령·금리·고시 시행/적용일 (ISO UTC, 선택) */
  effectiveAt: z.string().optional(),
  asOf: z.string().min(1),
  period: z.tuple([z.string().min(1), z.string().min(1)]).optional(),
  contractAt: z.string().optional(),
  reportedAt: z.string().optional(),
  parties: z.enum(["third-party", "related-party", "association", "public", "unknown"]).optional(),
  cause: z.string().nullable().optional(),
  seriesId: z.string().optional(),
  /** 원시 기본 단위 10진 문자열 (표시용 반올림 금지) */
  quantity: z
    .object({
      decimal: z.string().min(1),
      unit: z.enum(FACT_UNITS),
    })
    .optional(),
  /** 원시 면적(㎡) — 평당가 산출은 서버가 micro-m2 BigInt로 수행 */
  rawAreaSqm: z.number().positive().optional(),
  /** 원시 거래·세액·금액(원, 정수 문자열) */
  amountKrw: z.string().regex(/^-?\d+$/).optional(),
  derived: z
    .object({
      formulaId: z.string().min(1),
      inputIds: z.array(z.string().min(1)).min(1),
    })
    .optional(),
  ruleId: z.string().optional(),
  /** 비교용 기준인지 신규 리드 후보인지 명시 */
  comparisonMode: z.enum(["lead", "context", "comparison"]).optional(),
});
export type FactV11 = z.infer<typeof factSchema>;

export const ruleSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  effectiveFrom: z.string().min(1),
  effectiveTo: z.string().optional(),
  taxYear: z.number().int(),
  scope: z.string().min(1),
  deadline: z.string().optional(),
  calculatorVersion: z.string().min(1),
});
export type RuleV11 = z.infer<typeof ruleSchema>;

export const factPackSchema = z.object({
  id: z.string().min(1),
  mode: z.enum(["live", "fixture"]),
  cutoff: z.string().min(1),
  lowNews: z.boolean().optional(),
  sources: z.array(sourceSchema),
  facts: z.array(factSchema),
  rules: z.array(ruleSchema),
  packHash: z.string().min(1),
});
export type FactPackV11 = z.infer<typeof factPackSchema>;

/** Claude v11.5 1단계: 8칸 사실 확인표 (실LLM null/누락 안전 허용) */
export const factTableRowSchema = z.object({
  factId: z.string().optional().default(""),
  id: z.string().optional(),
  what: z.string().nullable().optional().transform((v) => v ?? ""),
  value_unit: z.string().nullable().optional().transform((v) => v ?? ""),
  denominator: z.string().nullable().optional().transform((v) => v ?? ""),
  event_date: z.string().nullable().optional().transform((v) => v ?? ""),
  place: z.string().nullable().optional().transform((v) => v ?? ""),
  sample: z.string().nullable().optional().transform((v) => v ?? ""),
  parties: z.string().nullable().optional().transform((v) => v ?? ""),
  cause: z.string().nullable().optional().transform((v) => v ?? null),
  role: z.enum(["lead", "context", "comparison"]).catch("context"),
});
export type FactTableRow = z.infer<typeof factTableRowSchema>;

export const slotBindingSchema = z.object({
  key: z.string().min(1),
  factId: z.string().min(1),
  formatId: z.string().min(1),
  resolvedValue: z.string().optional(),
});
export type SlotBinding = z.infer<typeof slotBindingSchema>;

export const copyClaimSchema = z.object({
  span: z.string().min(1),
  role: z.enum(["news", "context", "comparison", "opinion", "scenario"]),
  factIds: z.array(z.string().min(1)).min(1),
});

export const copyBlockSchema = z.object({
  text: z.string().min(1),
  slots: z.array(slotBindingSchema).default([]),
  claims: z.array(copyClaimSchema).default([]),
});
export type CopyV11 = z.infer<typeof copyBlockSchema>;

const KPI_TONE_VALUES = ["red", "blue", "green", "neutral"] as const;
export const kpiToneSchema = z.preprocess((raw) => {
  const s = String(raw ?? "").trim().toLowerCase();
  if ((KPI_TONE_VALUES as readonly string[]).includes(s)) return s;
  if (/^(?:negative|danger|rose|warm|amber|orange|down|risk|warn)$/.test(s)) return "red";
  if (/^(?:cool|info|accent|sky|indigo|primary|navy)$/.test(s)) return "blue";
  if (/^(?:positive|good|mint|emerald|up|ok|safe)$/.test(s)) return "green";
  return "neutral";
}, z.enum(KPI_TONE_VALUES));
export type KpiTone = z.infer<typeof kpiToneSchema>;

const MEMO_TONE_VALUES = ["amber", "sky", "mint", "lavender", "peach"] as const;
export const memoToneSchema = z.preprocess((raw) => {
  const s = String(raw ?? "").trim().toLowerCase();
  if ((MEMO_TONE_VALUES as readonly string[]).includes(s)) return s;
  if (/^(?:warm|yellow|gold|orange)$/.test(s)) return "amber";
  if (/^(?:green|teal|emerald)$/.test(s)) return "mint";
  if (/^(?:purple|violet|indigo)$/.test(s)) return "lavender";
  if (/^(?:red|rose|coral|pink)$/.test(s)) return "peach";
  return "sky";
}, z.enum(MEMO_TONE_VALUES));
export type MemoTone = z.infer<typeof memoToneSchema>;

export const kpiItemSchema = z.object({
  text: z.string().min(1),
  tone: kpiToneSchema.default("neutral"),
  factIds: z.array(z.string().min(1)).default([]),
});
export type KpiItemV115 = z.infer<typeof kpiItemSchema>;

export const miniPriceBarSchema = z.object({
  label: z.string().min(1),
  displayValue: z.string().min(1),
  numericValue: z.number().nonnegative(),
  /** n < 5인 소표본은 중앙값 대신 범위로 표기 */
  sampleCount: z.number().int().nonnegative().optional(),
  isRange: z.boolean().optional(),
  rangeLabel: z.string().optional(),
  tone: z.enum(["accent", "warm", "cool", "muted"]).default("accent"),
});
export type MiniPriceBar = z.infer<typeof miniPriceBarSchema>;

export const plotSchema = z.object({
  id: z.string().min(1).optional(),
  kind: z.enum(["bars", "line", "range", "separate-panels", "kpi"]),
  title: copyBlockSchema,
  caption: copyBlockSchema,
  asOfLabel: z.string().optional(),
  isProvisional: z.boolean().optional(),
  authorityLabel: z.string().optional(),
  /** 0-기점 정밀 비례폭 계산이 보장된 포인트 배열 */
  series: z
    .array(
      z.object({
        label: copyBlockSchema,
        points: z.array(z.string().min(1)).min(1),
        values: z.array(z.number().nonnegative()).optional(),
        displayValues: z.array(z.string()).optional(),
        widthsPct: z.array(z.number().min(0).max(100)).optional(),
        axisCeiling: z.number().positive().optional(),
        isProvisional: z.array(z.boolean()).optional(),
      }),
    )
    .min(1),
  /** 월간 차트 02를 금융 카드 직상단에 페어링할 때 사용 */
  pairWithCardIndex: z.number().int().nonnegative().optional(),
});
export type PlotV11 = z.infer<typeof plotSchema>;

export const sourceRefLinkSchema = z.object({
  code: z.string().min(1), // 예: S01
  publisher: z.string().min(1),
  publishedAtYmd: z.string().min(1),
  title: z.string().min(1),
  url: z.string().min(1),
  rights: z.enum(["facts-only", "licensed", "blocked"]).default("facts-only"),
});
export type SourceRefLink = z.infer<typeof sourceRefLinkSchema>;

export const outlinkHeadlineSchema = z.object({
  title: z.string().min(1),
  publisher: z.string().min(1),
  publishedAtYmd: z.string().min(1),
  url: z.string().min(1),
  region: z.string().optional(),
});
export type OutlinkHeadlineV115 = z.infer<typeof outlinkHeadlineSchema>;

export const cardV115Schema = z.object({
  id: z.string().min(1),
  eventId: z.string().min(1),
  leadFactId: z.string().min(1),
  channel: z
    .enum([
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "commercial_trend",
      "culture_lifestyle",
    ])
    .optional(),
  memoTone: memoToneSchema.default("sky"),
  headline: copyBlockSchema,
  /** `<span class="hl">` 균형 줄바꿈용 의미 덩어리 배열 */
  headlineChunks: z.array(z.string().min(1)).min(1).max(3).optional(),
  strip: z.array(copyBlockSchema).default([]),
  kpiItems: z.array(kpiItemSchema).default([]),
  zoneA: copyBlockSchema,
  zoneB: copyBlockSchema,
  pointLabel: z.enum(["매수 포인트", "보유 포인트"]).default("매수 포인트"),
  miniPriceBars: z.array(miniPriceBarSchema).optional(),
  visual: plotSchema.optional(),
  notes: z.array(copyBlockSchema).default([]),
  sourceRefs: z.array(sourceRefLinkSchema).default([]),
  /** 이미지 포함 시 라이선스 검증용 (G07) */
  images: z
    .array(
      z.object({
        url: z.string().min(1),
        rights: z.enum(["facts-only", "licensed", "blocked"]),
        licenceRef: z.string().optional(),
      }),
    )
    .optional(),
});
export type CardV115 = z.infer<typeof cardV115Schema>;

export const deskPromptSchema = z.object({
  question: z.string().min(1),
  chips: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
});
export type DeskPrompt = z.infer<typeof deskPromptSchema>;

export const draftV115Schema = z.object({
  cadence: z.enum(["daily", "weekly", "monthly"]),
  packHash: z.string().min(1),
  audience: z.enum(["buyer", "owner"]),
  region: z.string().min(1),
  period: z.tuple([z.string().min(1), z.string().min(1)]),
  factTable: z.array(factTableRowSchema).default([]),
  teaser: z.object({
    title: copyBlockSchema,
    bullets: z.array(copyBlockSchema),
  }),
  cover: z.object({
    title: copyBlockSchema,
    titleChunks: z.array(z.string().min(1)).min(1).max(3).optional(),
    lead: copyBlockSchema,
  }),
  briefing: z.array(copyBlockSchema).min(1).max(3),
  cards: z.array(cardV115Schema).min(1).max(4),
  charts: z.array(plotSchema).max(2),
  marketDataStrip: marketDataStripSchema.optional(),
  l3: z.array(copyBlockSchema).default([]),
  sourceRefs: z.array(sourceRefLinkSchema).default([]),
  outlinkHeadlines: z.array(outlinkHeadlineSchema).max(5).optional(),
  deskPrompt: deskPromptSchema.optional(),
});
export type DraftV115 = z.infer<typeof draftV115Schema>;

/** 공인중개사법 제18조의2 필수 표시·광고 명시사항 (G08) */
export const brokerageActAdSchema = z.object({
  snapshotId: z.string().min(1),
  mandateId: z.string().min(1),
  validUntil: z.string().min(1),
  checkedAt: z.string().min(1),
  office: z.object({
    name: z.string(),
    address: z.string(),
    phone: z.string(),
    registration: z.string(),
    broker: z.string(),
  }),
  property: z.object({
    location: z.string(),
    kind: z.string(),
    transaction: z.string(),
    priceKRW: z.string(),
    areaM2: z.record(z.string(), z.string()),
    disclosures: z.record(z.string(), z.string()),
  }),
  requiredFieldsRuleId: z.string().min(1),
  destination: z.string(),
  /** 카드 UI 표시용 정제 제목·요약 (허가된 필드만) */
  displayTitle: z.string().optional(),
  displaySummary: z.string().optional(),
  /** 선택적 이미지 권리 확인 */
  imageUrl: z.string().optional(),
  imageRights: z.enum(["licensed", "blocked"]).optional(),
});
export type AdV115 = z.infer<typeof brokerageActAdSchema>;

export const brokerNoteV115Schema = z.object({
  copy: copyBlockSchema,
  selectedChipIndex: z.number().int().min(0).max(2).optional(),
  approvedBy: z.string().min(1),
  approvedHash: z.string().min(1),
});
export type BrokerNoteV115 = z.infer<typeof brokerNoteV115Schema>;

export const deliveryMetaSchema = z.object({
  advertising: z.boolean(),
  permissionRef: z.string().min(1),
  sender: z.string().min(1),
  optOutUrl: z.string().min(1),
  consented: z.boolean().default(false),
  unsubscribed: z.boolean().default(false),
});
export type DeliveryMetaV115 = z.infer<typeof deliveryMetaSchema>;

export const editionArtifactV115Schema = z.object({
  schemaVersion: z.literal("cre-edition/11.5"),
  draft: draftV115Schema,
  pack: factPackSchema,
  brokerNote: brokerNoteV115Schema.nullable(),
  ads: z.array(brokerageActAdSchema),
  sendAt: z.string().min(1),
  channel: z.enum(["web", "kakao", "email"]),
  delivery: deliveryMetaSchema.optional(),
  renderHash: z.string().min(1),
  approvalRef: z.string().min(1),
  /** 발송 환경 모드 — live 발송은 pack.mode === 'live' 강제 */
  targetEnvironment: z.enum(["production", "staging", "preview"]).default("preview"),
});
export type EditionArtifactV115 = z.infer<typeof editionArtifactV115Schema>;

export type GateId =
  | "G01"
  | "G02"
  | "G03"
  | "G04"
  | "G05"
  | "G06"
  | "G07"
  | "G08"
  | "G09"
  | "G10"
  | "G11"
  | "G13";

export type GateSeverity = "PASS" | "REVIEW" | "BLOCK";

export interface GateFinding {
  gate: GateId;
  severity: GateSeverity;
  code: string;
  message: string;
  location?: string;
  factIds?: string[];
}

export interface GateEvaluationReport {
  status: GateSeverity;
  blockCount: number;
  reviewCount: number;
  findings: GateFinding[];
  cardStatuses: Record<string, GateSeverity>;
}

/** 스튜디오·웹뷰어 공용 v11.5 카드 렌더링 뷰 모델 */
export interface V115IssueCardViewModel {
  headlineChunks: string[];
  kpiItems: Array<{ text: string; tone: KpiTone }>;
  zoneABody: string;
  zoneBPoint: string;
  pointLabel: "매수 포인트" | "보유 포인트";
  miniPriceBars?: MiniPriceBar[];
  sourceRefs?: SourceRefLink[];
}
