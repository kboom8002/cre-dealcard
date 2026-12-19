/**
 * src/domain/magazine/v11/fact-pack-builder.ts
 *
 * Builds server-owned FactPackV11 instances from live DB rows
 * (`external_news`, `external_transactions`, `market_macro_series`)
 * with exact raw-area BigInt won/py calculations, canonical SHA-256 packHash,
 * and strict temporal role separation (`lead` vs `context` vs `comparison`).
 */

import { computeFactPackHash } from "./gates-g01-g06";
import { leadIssues, wonPerPyFromSqm } from "./math-and-slots";
import type { FactPackV11, FactV11, RuleV11, SourceV11 } from "./types";

export interface RawNewsRow {
  id?: string | number;
  title?: string | null;
  summary?: string | null;
  content?: string | null;
  url?: string | null;
  source?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  regions?: string[] | null;
  event_cluster_id?: string | null;
  channel?: string | null;
}

export interface RawTransactionRow {
  id?: string | number;
  district?: string | null;
  dong?: string | null;
  address?: string | null;
  transaction_price?: number | string | null;
  building_area?: number | string | null;
  land_area?: number | string | null;
  transaction_date?: string | null;
  usage_type?: string | null;
  building_type?: string | null;
  cdeal_type?: string | null;
  share_dealing_type?: string | null;
  is_provisional?: boolean | null;
  sigungu_code?: string | null;
}

export interface RawMacroRow {
  id?: string | number;
  provider?: string | null;
  series_code?: string | null;
  region_key?: string | null;
  period_type?: string | null;
  period_label?: string | null;
  value?: number | string | null;
  unit?: string | null;
  is_provisional?: boolean | null;
  source_citation?: string | null;
  fetched_at?: string | null;
}

export interface BuildFactPackInput {
  id: string;
  mode: "live" | "fixture";
  cutoffIso: string;
  region: string;
  lowNews?: boolean;
  newsRows?: readonly RawNewsRow[];
  txRows?: readonly RawTransactionRow[];
  macroRows?: readonly RawMacroRow[];
  extraSources?: readonly SourceV11[];
  extraFacts?: readonly FactV11[];
  extraRules?: readonly RuleV11[];
}

function toIso(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T00:00:00.000Z`;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function isOfficialGovUrl(url: string): boolean {
  return /\.(go\.kr|or\.kr)(\/|$)/i.test(url);
}

/**
 * 2026년 기본 세법 규칙 SSOT (종부세 분납 2구간).
 */
export const DEFAULT_TAX_RULES_2026: readonly RuleV11[] = [
  {
    id: "rule-cret-2026-installment",
    sourceId: "src-nts-cret-2026",
    effectiveFrom: "2026-01-01T00:00:00.000Z",
    effectiveTo: "2026-12-31T23:59:59.000Z",
    taxYear: 2026,
    scope: "종합부동산세 정기분(농어촌특별세 포함) 분납 상한: 300만~600만 원은 300만 원 초과분, 600만 원 초과는 50%",
    deadline: "2026-12-15T14:59:59.000Z", // 2026-12-15 23:59:59 KST
    calculatorVersion: "installmentCap2026/1.0",
  },
];

export function buildFactPackFromRows(input: BuildFactPackInput): FactPackV11 {
  const sources: SourceV11[] = [...(input.extraSources ?? [])];
  const facts: FactV11[] = [...(input.extraFacts ?? [])];
  const rules: RuleV11[] = [...(input.extraRules ?? [])];

  if (!sources.some((s) => s.id === "src-nts-cret-2026")) {
    sources.push({
      id: "src-nts-cret-2026",
      url: "https://www.nts.go.kr/",
      publisher: "국세청",
      publishedAt: "2026-11-23T00:00:00.000Z",
      fetchedAt: input.cutoffIso,
      locator: "종합부동산세 정기분 납부·분납 안내",
      snapshotHash: "nts-cret-2026-rule",
      rights: "facts-only",
      attribution: "국세청",
    });
  }
  if (!rules.some((r) => r.id === "rule-cret-2026-installment")) {
    rules.push(...DEFAULT_TAX_RULES_2026);
  }

  const seenSourceIds = new Set(sources.map((s) => s.id));
  const addSource = (s: SourceV11) => {
    if (!seenSourceIds.has(s.id)) {
      seenSourceIds.add(s.id);
      sources.push(s);
    }
  };

  // 1) external_news -> Fact
  for (const row of input.newsRows ?? []) {
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    const url = String(row.url ?? "").trim() || "https://credeal.net";
    const pubIso = toIso(row.published_at ?? row.created_at, input.cutoffIso);
    const sid = `src-news-${String(row.id ?? facts.length)}`;
    const publisher = String(row.source ?? "").trim() || (isOfficialGovUrl(url) ? "공공 보도자료" : "언론 보도");

    addSource({
      id: sid,
      url,
      publisher,
      publishedAt: pubIso,
      fetchedAt: input.cutoffIso,
      locator: title.slice(0, 80),
      snapshotHash: `${sid}:${pubIso.slice(0, 10)}`,
      rights: "facts-only",
      attribution: publisher,
    });

    const fact: FactV11 = {
      id: `fact-news-${String(row.id ?? facts.length)}`,
      sourceIds: [sid],
      eventId: String(row.event_cluster_id || `ev-news-${row.id ?? facts.length}`),
      region: (Array.isArray(row.regions) && row.regions[0]) || input.region,
      asset: String(row.channel ?? "commercial"),
      stage: "observation",
      structure: "other",
      metric: title,
      denominator: "보도 사실 원문 기준",
      sample: { kind: "event" },
      status: "final",
      eventAt: pubIso,
      firstPublicAt: pubIso,
      asOf: pubIso,
      cause: null,
    };
    const issues = leadIssues(fact, input.cutoffIso, Boolean(input.lowNews));
    fact.comparisonMode = issues.length === 0 ? "lead" : "context";
    facts.push(fact);
  }

  // 2) external_transactions -> Fact (filter out cancelled & share deals strictly)
  for (const tx of input.txRows ?? []) {
    if (tx.cdeal_type === "O" || tx.share_dealing_type === "지분") continue;
    if (tx.usage_type === "집합" || tx.building_type === "집합") continue;
    const priceNum = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(priceNum) || priceNum <= 0) continue;

    const txDateIso = toIso(tx.transaction_date, input.cutoffIso);
    const won = BigInt(Math.round(priceNum));
    const landSqm = Number(tx.land_area ?? 0);
    const bldgSqm = Number(tx.building_area ?? 0);
    const hasLand = Number.isFinite(landSqm) && landSqm > 0;
    const landWonPerPy = hasLand ? wonPerPyFromSqm(won, landSqm) : null;
    const sid = `src-molit-${String(tx.id ?? facts.length)}`;

    addSource({
      id: sid,
      url: "https://rt.molit.go.kr/",
      publisher: "국토교통부 실거래가 공개시스템",
      publishedAt: txDateIso,
      fetchedAt: input.cutoffIso,
      locator: `${tx.district ?? ""} ${tx.dong ?? ""} ${tx.transaction_date ?? ""}`.trim(),
      snapshotHash: `${sid}:${tx.transaction_price}`,
      rights: "facts-only",
      attribution: "국토교통부",
    });

    const fact: FactV11 = {
      id: `fact-tx-${String(tx.id ?? facts.length)}`,
      sourceIds: [sid],
      eventId: `ev-tx-${String(tx.id ?? `${tx.dong}-${tx.transaction_date}-${tx.transaction_price}`)}`,
      region: String(tx.sigungu_code ?? tx.district ?? input.region),
      place: String(tx.dong ?? tx.district ?? "").trim() || undefined,
      asset: String(tx.usage_type ?? "일반건축물"),
      stage: "contract",
      structure: "assetDeal",
      metric: `${tx.district ?? ""} ${tx.dong ?? ""} 통건물 거래`.trim(),
      denominator: hasLand ? "대지 원시 면적(㎡) 기준" : "거래금액 원화 총액 기준",
      sample: { kind: "case", n: 1, row: String(tx.id ?? "tx") },
      status: tx.is_provisional ? "provisional" : "final",
      eventAt: txDateIso,
      firstPublicAt: txDateIso,
      contractAt: txDateIso,
      asOf: txDateIso,
      amountKrw: won.toString(),
      rawAreaSqm: hasLand ? landSqm : bldgSqm > 0 ? bldgSqm : undefined,
      quantity: landWonPerPy !== null
        ? { decimal: landWonPerPy.toString(), unit: "KRW/land-py" }
        : { decimal: won.toString(), unit: "KRW" },
      parties: "third-party",
      cause: null,
    };
    const issues = leadIssues(fact, input.cutoffIso, Boolean(input.lowNews));
    fact.comparisonMode = issues.length === 0 ? "lead" : "context";
    facts.push(fact);
  }

  // 3) market_macro_series -> Fact
  for (const m of input.macroRows ?? []) {
    const val = Number(m.value);
    if (!Number.isFinite(val)) continue;
    const provider = String(m.provider ?? "공공통계").trim();
    const seriesCode = String(m.series_code ?? "series").trim();
    const periodLabel = String(m.period_label ?? "").trim();
    const fetchedIso = toIso(m.fetched_at, input.cutoffIso);
    const sid = `src-macro-${provider}-${seriesCode}-${periodLabel}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    const citation = String(m.source_citation ?? provider).trim();

    addSource({
      id: sid,
      url: provider.toLowerCase().includes("bok")
        ? "https://ecos.bok.or.kr/"
        : provider.toLowerCase().includes("reb") || provider.toLowerCase().includes("r-one")
          ? "https://www.reb.or.kr/r-one/"
          : "https://kosis.kr/",
      publisher: citation,
      publishedAt: fetchedIso,
      fetchedAt: input.cutoffIso,
      locator: `${seriesCode} (${periodLabel})`,
      snapshotHash: `${sid}:${val}`,
      rights: "facts-only",
      attribution: citation,
    });

    facts.push({
      id: `fact-macro-${String(m.id ?? `${seriesCode}-${periodLabel}`)}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
      sourceIds: [sid],
      eventId: `ev-macro-${seriesCode}-${periodLabel}`,
      region: String(m.region_key ?? "national"),
      asset: "macro",
      stage: "observation",
      structure: "macro",
      metric: `${seriesCode} (${periodLabel})`,
      denominator: `${m.unit ?? "%"} 공식 집계`,
      sample: { kind: "series" },
      status: m.is_provisional ? "provisional" : "final",
      eventAt: fetchedIso,
      firstPublicAt: fetchedIso,
      asOf: periodLabel || fetchedIso,
      seriesId: seriesCode,
      quantity: {
        decimal: String(val),
        unit: m.unit === "bp" ? "bp" : m.unit === "%p" ? "pp" : m.unit === "건" ? "count" : "pct",
      },
      cause: null,
      comparisonMode: "context",
    });
  }

  const basePack = {
    id: input.id,
    mode: input.mode,
    cutoff: input.cutoffIso,
    lowNews: input.lowNews,
    sources,
    facts,
    rules,
  };
  return {
    ...basePack,
    packHash: computeFactPackHash(basePack),
  };
}
