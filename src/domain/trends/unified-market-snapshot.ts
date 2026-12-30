/**
 * @file src/domain/trends/unified-market-snapshot.ts
 * @description CREDEAL 시장동향(Trends) · 뉴스레터 v11.5 · 4대 작업실 단일 SSOT 로더.
 *
 * 불변 원칙:
 * 1) `external_transactions`는 `sigungu_code` -> `raw_data.sigunguCode` -> `district` 3단계 폴백으로
 *    권역을 판별해 `sigungu_code IS NULL` 행을 절대 누락하지 않는다.
 * 2) `market_macro_series`는 `loadDiverseMacroSnapshot`을 재사용해 ASCII 정렬 함정으로
 *    일별 BOK 금리·분기 R-ONE 데이터가 마스킹되는 문제를 원천 차단한다.
 * 3) `reb_rone` 27개 서브마켓 시계열을 8대 전 권역(`gbd`, `seongsu`, `mapo`, `cbd`, `ybd`,
 *    `songpa`, `bundang`, `seoul_all`) `LiveRentalRow[]` + 서브마켓 격차 포인트로 변환한다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { assignCanonicalEventClusters, evaluateCreArticleEligibility } from "@/domain/editorial";
import {
  RONE_REGION_KO_LABEL_SSOT,
  RONE_SUBMARKET_KEYS_SSOT,
  SEMAS_DB_KEYS_BY_REGION,
  hasRoneSeriesBreakBetween,
  isValidPositiveRoneVacancy,
  matchCanonicalRegionsInText,
  normalizeToExtendedRegionScope,
  type CanonicalCreRegionKey,
} from "@/domain/market/region-keys";
import { R22_REGION_SCOPE_MAP, type R22CanonicalRegionKey } from "@/domain/magazine/r22-contracts";
import { loadDiverseMacroSnapshot } from "@/domain/magazine/v11/finance-series-loader";
import { formatKoreanWonShort, type RawMacroRow } from "@/domain/magazine/v11/fact-pack-builder";
import {
  aggregateLedgerWindow,
  DISTRICT_TO_SIGUNGU_MAP,
  resolveTxSigunguCode,
  type TrendRawTransaction,
} from "./tx-ledger";

export { DISTRICT_TO_SIGUNGU_MAP, resolveTxSigunguCode };

export interface LiveMacroRow {
  series_code: string;
  region_key?: string | null;
  period_type?: string | null;
  period_label: string;
  value: number;
  provider?: string | null;
  source_citation?: string | null;
}

export interface LiveRentalRow {
  region: string;
  quarter: string;
  vacancy_rate: number | null;
  rental_index: number | null;
  submarket_label?: string;
  series_code?: string;
}

export interface UnifiedRoneSubmarketPoint {
  regionKey: string;
  regionLabel: string;
  seriesCode: string;
  seriesLabel: string;
  periodLabel: string;
  value: number;
  previousValue: number | null;
  deltaPp: number | null;
  sourceUrl?: string | null;
}

export interface TrendMarketSignal {
  signalId: string;
  kind: "tx_surge" | "tx_price_shift" | "rate_move" | "vacancy_gap";
  regionKey: string;
  severity: "high" | "medium";
  headline: string;
  evidenceLine: string;
  factValue: string;
  periodLabel: string;
  sourceAgency: string;
}

export interface UnifiedRelatedNewsItem {
  id: string;
  title: string;
  source: string;
  url: string | null;
  summary: string;
  publishedAt: string;
  topic: string | null;
}

export interface UnifiedRegionalMarketSnapshot {
  regionKey: R22CanonicalRegionKey;
  transactions: TrendRawTransaction[];
  hasLiveTx: boolean;
  delayed: boolean;
  macroRows: LiveMacroRow[];
  ronePoints: UnifiedRoneSubmarketPoint[];
  rentalRows: LiveRentalRow[];
  seoulRentalRows: LiveRentalRow[];
  semasStoreCount: number | null;
  storyCount: number;
  relatedNews: UnifiedRelatedNewsItem[];
  signals: TrendMarketSignal[];
  asOfIso: string;
}

const RONE_REGION_KO_LABEL = RONE_REGION_KO_LABEL_SSOT;

const RONE_SUBMARKET_KEYS_BY_REGION: Readonly<Record<string, readonly string[]>> =
  RONE_SUBMARKET_KEYS_SSOT;

const RONE_SERIES_KO_LABEL: Readonly<Record<string, string>> = {
  RONE_OFFICE_VACANCY: "오피스 공실률",
  RONE_RETAIL_VACANCY: "중대형 상가 공실률",
  RONE_SMALL_RETAIL_VACANCY: "소규모 상가 공실률",
  RONE_OFFICE_RENT_INDEX: "오피스 임대가격지수",
  RONE_RETAIL_RENT_INDEX: "상가 임대가격지수",
};

const REGION_NEWS_RE: Readonly<Record<string, RegExp>> = {
  gbd: /(강남|서초|역삼|테헤란로|신사동|신사역|청담|압구정|방배|논현|도산대로|삼성동|대치|교대|양재|반포|도곡)/,
  seongsu: /(성수|뚝섬|서울숲|성동|왕십리|구의|동서울|광진|건대|자양|화양)/,
  ybd: /(여의도|영등포|당산|양평동|문래|선유도)/,
  mapo: /(마포|홍대|합정|서교|연남|동교|망원|공덕|상암|용산|한남|이태원|신용산|삼각지)/,
  cbd: /(종로|중구|광화문|서촌|북촌|명동|을지로|충무로|시청|종각|남대문|세운)/,
  songpa: /(송파|잠실|문정|강동|천호|방이|석촌|가락|고덕)/,
  bundang: /(분당|판교|백현|서현|정자|수내|삼평|야탑|성남)/,
};

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function toKstYmd(isoOrDate: string): string {
  const ms = Date.parse(isoOrDate);
  if (!Number.isFinite(ms)) {
    return new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  }
  return new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
}

function normalizeQuarterKey(raw: string): string {
  const clean = String(raw ?? "").trim();
  const m = clean.match(/(\d{4})[-Q\s]*([1-4])/i);
  if (m) return `${m[1]}-Q${m[2]}`;
  return clean;
}

/**
 * `market_macro_series`의 `reb_rone` 행들을 8대 전 권역 `LiveRentalRow[]` +
 * 서브마켓 격차 분석용 `UnifiedRoneSubmarketPoint[]`로 변환한다.
 */
export function buildRentalRowsFromRoneMacro(
  regionKey: string,
  macroRows: readonly RawMacroRow[],
): {
  rentalRows: LiveRentalRow[];
  seoulRentalRows: LiveRentalRow[];
  ronePoints: UnifiedRoneSubmarketPoint[];
} {
  const roneRows = macroRows.filter((r) => {
    const sc = String(r.series_code ?? "");
    return sc.startsWith("RONE_") && Number.isFinite(Number(r.value));
  });

  if (roneRows.length === 0) {
    return { rentalRows: [], seoulRentalRows: [], ronePoints: [] };
  }

  // Group history by (series_code, region_key) sorted by quarter desc
  const grouped = new Map<string, Array<{ q: string; val: number }>>();
  for (const r of roneRows) {
    const sc = String(r.series_code ?? "").trim();
    const rk = String(r.region_key ?? "").trim();
    const q = normalizeQuarterKey(String(r.period_label ?? ""));
    const val = Number(r.value);
    if (!sc || !rk || !q || !Number.isFinite(val)) continue;
    if (sc.endsWith("_VACANCY") && !isValidPositiveRoneVacancy(sc, val)) continue;
    const key = `${sc}|${rk}`;
    const list = grouped.get(key) ?? [];
    if (!list.some((item) => item.q === q)) {
      list.push({ q, val });
    }
    grouped.set(key, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => b.q.localeCompare(a.q));
  }

  const pickSeries = (sc: string, rk: string) => grouped.get(`${sc}|${rk}`) ?? [];
  const normRegion = regionKey === "all" ? "seoul_all" : regionKey;
  const subKeys = RONE_SUBMARKET_KEYS_BY_REGION[normRegion] ?? [normRegion];
  const benchmarkKey = normRegion === "bundang" ? "gyeonggi" : "seoul";

  const vacancyPriority = [
    "RONE_OFFICE_VACANCY",
    "RONE_RETAIL_VACANCY",
    "RONE_SMALL_RETAIL_VACANCY",
  ] as const;

  const rentIndexPriority = [
    "RONE_OFFICE_RENT_INDEX",
    "RONE_RETAIL_RENT_INDEX",
  ] as const;

  const ronePoints: UnifiedRoneSubmarketPoint[] = [];
  for (const rk of subKeys) {
    for (const sc of [...vacancyPriority, ...rentIndexPriority]) {
      const series = pickSeries(sc, rk);
      if (series.length === 0) continue;
      const latest = series[0]!;
      const prev = series[1] ?? null;
      const seriesBreak = prev ? hasRoneSeriesBreakBetween(sc, latest.q, prev.q) : false;
      ronePoints.push({
        regionKey: rk,
        regionLabel: RONE_REGION_KO_LABEL[rk] ?? rk,
        seriesCode: sc,
        seriesLabel: RONE_SERIES_KO_LABEL[sc] ?? sc,
        periodLabel: latest.q,
        value: Number(latest.val.toFixed(2)),
        previousValue: prev && !seriesBreak ? Number(prev.val.toFixed(2)) : null,
        deltaPp: prev && !seriesBreak ? Number((latest.val - prev.val).toFixed(2)) : null,
        sourceUrl: "https://www.reb.or.kr/r-one/",
      });
    }
  }

  // Pick primary vacancy series for the target region so EVERY region (including mapo, songpa, bundang, seongsu, seoul_all) is populated
  let chosenVacancySeries: string | null = null;
  let chosenSubKey: string | null = null;
  for (const sc of vacancyPriority) {
    for (const rk of subKeys) {
      if (pickSeries(sc, rk).length > 0) {
        chosenVacancySeries = sc;
        chosenSubKey = rk;
        break;
      }
    }
    if (chosenVacancySeries) break;
  }

  // Fallback to office/retail rent index quarter if only rent index exists
  const indexSeriesCode =
    chosenVacancySeries === "RONE_OFFICE_VACANCY"
      ? "RONE_OFFICE_RENT_INDEX"
      : "RONE_RETAIL_RENT_INDEX";

  const rentalRows: LiveRentalRow[] = [];
  if (chosenVacancySeries && chosenSubKey) {
    const vacList = pickSeries(chosenVacancySeries, chosenSubKey);
    const idxList = pickSeries(indexSeriesCode, chosenSubKey);
    const fallbackIdxList =
      idxList.length > 0
        ? idxList
        : pickSeries(
            indexSeriesCode === "RONE_OFFICE_RENT_INDEX"
              ? "RONE_RETAIL_RENT_INDEX"
              : "RONE_OFFICE_RENT_INDEX",
            chosenSubKey,
          );
    const idxByQ = new Map(fallbackIdxList.map((x) => [x.q, x.val]));
    for (const pt of vacList) {
      rentalRows.push({
        region: normRegion,
        quarter: pt.q,
        vacancy_rate: Number(pt.val.toFixed(2)),
        rental_index: idxByQ.has(pt.q) ? Number(idxByQ.get(pt.q)!.toFixed(2)) : null,
        submarket_label: RONE_REGION_KO_LABEL[chosenSubKey] ?? chosenSubKey,
        series_code: chosenVacancySeries,
      });
    }
  }

  // Matching benchmark rows (seoul or gyeonggi for bundang) using same series code first
  const seoulRentalRows: LiveRentalRow[] = [];
  const benchCodeOrder = chosenVacancySeries
    ? [chosenVacancySeries, ...vacancyPriority.filter((c) => c !== chosenVacancySeries)]
    : [...vacancyPriority];
  const benchKeyOrder = benchmarkKey === "gyeonggi" ? ["gyeonggi", "seoul"] : ["seoul"];

  let benchFound = false;
  for (const bk of benchKeyOrder) {
    for (const sc of benchCodeOrder) {
      const bList = pickSeries(sc, bk);
      if (bList.length === 0) continue;
      const bIdxCode =
        sc === "RONE_OFFICE_VACANCY" ? "RONE_OFFICE_RENT_INDEX" : "RONE_RETAIL_RENT_INDEX";
      const bIdxByQ = new Map(pickSeries(bIdxCode, bk).map((x) => [x.q, x.val]));
      for (const pt of bList) {
        seoulRentalRows.push({
          region: bk,
          quarter: pt.q,
          vacancy_rate: Number(pt.val.toFixed(2)),
          rental_index: bIdxByQ.has(pt.q) ? Number(bIdxByQ.get(pt.q)!.toFixed(2)) : null,
          submarket_label: RONE_REGION_KO_LABEL[bk] ?? bk,
          series_code: sc,
        });
      }
      benchFound = true;
      break;
    }
    if (benchFound) break;
  }

  return { rentalRows, seoulRentalRows, ronePoints };
}

/**
 * 시장동향 실데이터에서 정량 이상 징후(Signal) 최대 4종을 탐지해
 * 뉴스레터 v11.5 토픽 랭커 및 브리핑 헤드라인 연계에 제공한다.
 */
export function detectTrendMarketSignals(input: {
  regionKey: string;
  transactions: readonly TrendRawTransaction[];
  macroRows: readonly LiveMacroRow[];
  ronePoints: readonly UnifiedRoneSubmarketPoint[];
  asOfIso: string;
}): TrendMarketSignal[] {
  const signals: TrendMarketSignal[] = [];
  const regionKey = (input.regionKey === "all" ? "seoul_all" : input.regionKey) as R22CanonicalRegionKey;
  const scope = R22_REGION_SCOPE_MAP[regionKey] ?? R22_REGION_SCOPE_MAP.gbd;
  const regionLabel = scope.interestRegionLabel;
  const anchorYmd = toKstYmd(input.asOfIso);

  // 1) 확정 30일(D-60..D-31) vs 이전 30일(D-90..D-61) 거래 급증/급감 탐지
  // ChatGPT P03 Audit F-22: 확정 30일 창과 최근 30일 잠정 창(D-29~D-0)을 1일 누락 없이 연속 정렬
  const curStart = addDaysYmd(anchorYmd, -59);
  const curEnd = addDaysYmd(anchorYmd, -29);
  const prevStart = addDaysYmd(anchorYmd, -89);
  const prevEnd = curStart;
  const curAgg = aggregateLedgerWindow({
    rows: input.transactions,
    codeSet: scope.codeSet,
    population: "whole_ge5",
    start: curStart,
    endExclusive: curEnd,
    completeness: "complete",
  });
  const prevAgg = aggregateLedgerWindow({
    rows: input.transactions,
    codeSet: scope.codeSet,
    population: "whole_ge5",
    start: prevStart,
    endExclusive: prevEnd,
    completeness: "complete",
  });
  if (curAgg.count > 0 && prevAgg.totalKrw > 0) {
    const pct = ((curAgg.totalKrw - prevAgg.totalKrw) / prevAgg.totalKrw) * 100;
    if (Math.abs(pct) >= 20) {
      signals.push({
        signalId: `sig:${regionKey}:tx_surge:${curStart}`,
        kind: "tx_surge",
        regionKey,
        severity: Math.abs(pct) >= 40 ? "high" : "medium",
        headline: `${regionLabel} 통건물 확정 거래액 ${Math.round(pct) === 0 ? "변동 없음" : pct > 0 ? `+${Math.round(pct).toLocaleString("ko-KR")}%` : `${Math.round(pct).toLocaleString("ko-KR")}%`} 변동`,
        evidenceLine: `확정 30일(${curStart.slice(5)}~${addDaysYmd(curEnd, -1).slice(5)}) ${curAgg.count}건 · ${formatKoreanWonShort(BigInt(Math.round(curAgg.totalKrw)))}`,
        factValue: Math.abs(pct) < 0.05 ? "0.0%" : `${pct > 0 ? "+" : ""}${pct.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`,
        periodLabel: "확정 30일",
        sourceAgency: "국토교통부 실거래가",
      });
    }
  }

  // 2) 법인 매수 비중 또는 대지 평당가 신호
  if (curAgg.buyerKnownCount >= 3 && curAgg.corpBuyerRatioPct !== null) {
    signals.push({
      signalId: `sig:${regionKey}:corp_share:${curStart}`,
      kind: "tx_price_shift",
      regionKey,
      severity: curAgg.corpBuyerRatioPct >= 50 ? "high" : "medium",
      headline: `${regionLabel} 법인 매수 비중 ${curAgg.corpBuyerRatioPct}%`,
      evidenceLine: `매수주체 확인 ${curAgg.buyerKnownCount}건 중 법인 ${curAgg.corpBuyerCount}건`,
      factValue: `${curAgg.corpBuyerRatioPct}%`,
      periodLabel: "확정 30일",
      sourceAgency: "국토교통부 실거래가",
    });
  }

  // 3) 국고채 3년물 일별 금리 급변 탐지
  const ktbSeries = input.macroRows
    .filter((r) => ["BOK_KTB_3Y_DAILY", "BOK_KTB_3Y", "KTB_3Y"].includes(r.series_code))
    .sort((a, b) => String(b.period_label).localeCompare(String(a.period_label)));
  if (ktbSeries.length >= 2) {
    const latest = ktbSeries[0]!;
    const prev = ktbSeries[1]!;
    const diffBp = Math.round((Number(latest.value) - Number(prev.value)) * 100);
    if (Math.abs(diffBp) >= 1) {
      signals.push({
        signalId: `sig:${regionKey}:rate_move:${latest.period_label}`,
        kind: "rate_move",
        regionKey,
        severity: Math.abs(diffBp) >= 10 ? "high" : "medium",
        headline: `국고채 3년 연 ${Number(latest.value).toFixed(2)}% (${diffBp === 0 ? "보합" : diffBp > 0 ? `+${diffBp}bp` : `${diffBp}bp`})`,
        evidenceLine: `${prev.period_label}(${Number(prev.value).toFixed(2)}%) 대비 ${latest.period_label} 기준`,
        factValue: `연 ${Number(latest.value).toFixed(2)}%`,
        periodLabel: latest.period_label,
        sourceAgency: "한국은행 ECOS",
      });
    }
  }

  // 4) 동일 권역 내 서브마켓 공실률 격차 (>= 5%p, 동일 분기·세부 상권끼리만 비교)
  const vacPoints = input.ronePoints.filter((p) => p.seriesCode.endsWith("_VACANCY"));
  const bySeries = new Map<string, UnifiedRoneSubmarketPoint[]>();
  for (const p of vacPoints) {
    const arr = bySeries.get(p.seriesCode) ?? [];
    arr.push(p);
    bySeries.set(p.seriesCode, arr);
  }
  for (const [seriesCode, rawPts] of bySeries.entries()) {
    const topPeriod = [...rawPts].sort((a, b) => b.periodLabel.localeCompare(a.periodLabel))[0]?.periodLabel;
    const sameQuarterPts = topPeriod ? rawPts.filter((p) => p.periodLabel === topPeriod) : rawPts;
    const childPts = sameQuarterPts.filter((p) => p.regionKey !== regionKey);
    const pts = childPts.length >= 2 ? childPts : sameQuarterPts;
    if (pts.length < 2) continue;
    const sorted = [...pts].sort((a, b) => b.value - a.value);
    const high = sorted[0]!;
    const low = sorted[sorted.length - 1]!;
    const gap = Number((high.value - low.value).toFixed(2));
    if (gap >= 5) {
      const fmtSubLabel = (pt: UnifiedRoneSubmarketPoint) =>
        regionKey === "songpa" && pt.regionKey === "gangdong_cheonho"
          ? `인접 ${pt.regionLabel}`
          : pt.regionLabel;
      signals.push({
        signalId: `sig:${regionKey}:vac_gap:${seriesCode}:${high.periodLabel}`,
        kind: "vacancy_gap",
        regionKey,
        severity: gap >= 10 ? "high" : "medium",
        headline: `${high.seriesLabel} ${fmtSubLabel(high)} ${high.value.toFixed(1)}% vs ${fmtSubLabel(low)} ${low.value.toFixed(1)}%`,
        evidenceLine: `${high.seriesLabel} 기준 권역 내 ${gap.toFixed(1)}%p 격차(${high.periodLabel})`,
        factValue: `${gap.toFixed(1)}%p 격차`,
        periodLabel: high.periodLabel,
        sourceAgency: "한국부동산원 R-ONE",
      });
      break;
    }
  }

  return signals.slice(0, 4);
}

export async function loadUnifiedRegionalMarketSnapshot(
  supabase: SupabaseClient,
  regionKeyInput: R22CanonicalRegionKey | string,
): Promise<UnifiedRegionalMarketSnapshot> {
  const regionKey = (
    regionKeyInput in R22_REGION_SCOPE_MAP ? regionKeyInput : "gbd"
  ) as R22CanonicalRegionKey;
  const codeSet = new Set(R22_REGION_SCOPE_MAP[regionKey].codeSet);
  const asOfIso = new Date().toISOString();
  const todayKstYmd = toKstYmd(asOfIso);
  const txLookbackYmd = addDaysYmd(todayKstYmd, -120);
  const newsLookbackYmd = addDaysYmd(todayKstYmd, -14);

  try {
    const [txRes, diverseMacro, roneHistoryRes, storyCountRes, newsRes] = await Promise.all([
      supabase
        .from("external_transactions")
        .select(
          "id, sigungu_code, district, dong, usage_type, building_type, transaction_date, transaction_price, building_area, land_area, cdeal_type, share_dealing_type, raw_data",
        )
        .gte("transaction_date", txLookbackYmd)
        .order("transaction_date", { ascending: false })
        .limit(1500),
      loadDiverseMacroSnapshot(supabase).catch(() => null),
      supabase
        .from("market_macro_series")
        .select("provider, series_code, region_key, period_type, period_label, value, unit, source_citation")
        .in("provider", ["reb_rone", "semas"])
        .order("period_label", { ascending: false })
        .limit(400),
      supabase
        .from("external_news")
        .select("id", { count: "exact", head: true })
        .gte("published_at", newsLookbackYmd),
      supabase
        .from("external_news")
        .select("id, title, source, url, summary, content, topic, regions, importance_score, published_at, created_at, event_cluster_id")
        .gte("published_at", newsLookbackYmd)
        .order("published_at", { ascending: false })
        .limit(160),
    ]);

    const allTxRaw = Array.isArray(txRes.data) ? (txRes.data as TrendRawTransaction[]) : [];
    const filteredTx = allTxRaw
      .map((row) => {
        const resolved = resolveTxSigunguCode(row);
        return resolved && !row.sigungu_code ? { ...row, sigungu_code: resolved } : row;
      })
      .filter((row) => {
        if (regionKey === "seoul_all") {
          const code = resolveTxSigunguCode(row);
          return !code || code.startsWith("11");
        }
        return codeSet.has(resolveTxSigunguCode(row));
      });

    // Combine BOK diverse history (avoids ASCII sort trap) + R-ONE/SEMAS history
    const combinedRawMacro: RawMacroRow[] = [];
    const seenMacro = new Set<string>();
    const pushMacro = (r: RawMacroRow) => {
      const k = `${r.series_code ?? ""}|${r.region_key ?? ""}|${r.period_label ?? ""}`;
      if (seenMacro.has(k)) return;
      seenMacro.add(k);
      combinedRawMacro.push(r);
    };
    for (const r of diverseMacro?.historyRows ?? diverseMacro?.rows ?? []) pushMacro(r);
    for (const r of (roneHistoryRes.data ?? []) as RawMacroRow[]) pushMacro(r);

    const macroRows: LiveMacroRow[] = combinedRawMacro
      .filter((r) => Number.isFinite(Number(r.value)))
      .map((r) => ({
        series_code: String(r.series_code ?? ""),
        region_key: r.region_key ? String(r.region_key) : null,
        period_type: r.period_type ? String(r.period_type) : null,
        period_label: String(r.period_label ?? ""),
        value: Number(r.value),
        provider: r.provider ? String(r.provider) : null,
        source_citation: r.source_citation ? String(r.source_citation) : null,
      }));

    const { rentalRows, seoulRentalRows, ronePoints } = buildRentalRowsFromRoneMacro(
      regionKey,
      combinedRawMacro,
    );

    const semasKeys =
      SEMAS_DB_KEYS_BY_REGION[(regionKey as CanonicalCreRegionKey) ?? "seoul_all"] ?? [regionKey];
    const matchedSemasRows = combinedRawMacro.filter(
      (r) =>
        r.series_code === "SEMAS_STORE_COUNT" &&
        semasKeys.includes(String(r.region_key ?? "")),
    );
    const latestSemasByRegion = new Map<string, number>();
    for (const sr of matchedSemasRows) {
      const rk = String(sr.region_key ?? "");
      const v = Number(sr.value);
      if (!latestSemasByRegion.has(rk) && Number.isFinite(v) && v > 0) {
        latestSemasByRegion.set(rk, Math.round(v));
      }
    }
    const semasStoreCount =
      latestSemasByRegion.size > 0
        ? [...latestSemasByRegion.values()].reduce((acc, v) => acc + v, 0)
        : null;

    const newsCandidates = assignCanonicalEventClusters(
      (newsRes.data ?? []) as Array<{
        id?: string | number;
        title?: string | null;
        source?: string | null;
        url?: string | null;
        summary?: string | null;
        topic?: string | null;
        regions?: string[] | null;
        published_at?: string | null;
        created_at?: string | null;
        event_cluster_id?: string | null;
        content?: string | null;
      }>,
    );

    const cleanedNews = newsCandidates.filter(
      (n) =>
        evaluateCreArticleEligibility(n, {
          targetRegionKey: regionKey,
          requireHighSignal: true,
          blockProvincialForMetro: true,
        }).eligible,
    );

    // 동일 사건(event_cluster_id) 중복 제거 후 권역 정확 매칭 우선 정렬
    const seenClusters = new Set<string>();
    const dedupedNews = cleanedNews.filter((n) => {
      const cid = String(n.event_cluster_id ?? n.id ?? "");
      if (cid && seenClusters.has(cid)) return false;
      if (cid) seenClusters.add(cid);
      return true;
    });

    const normalizeNewsSourceKo = (
      raw: string | null | undefined,
      articleUrl?: string | null,
    ): string => {
      const s = String(raw ?? "").trim();
      const key = s.toUpperCase().replace(/\s+/g, "");
      const map: Record<string, string> = {
        BREAKNEWS: "브레이크뉴스",
        FNNEWS: "파이낸셜뉴스",
        HANKYUNG: "한국경제",
        MK: "매일경제",
        SEDAILY: "서울경제",
        EDAILY: "이데일리",
        ASIAE: "아시아경제",
        CHOSUNBIZ: "조선비즈",
        HERALDK: "헤럴드경제",
        HERALDCORP: "헤럴드경제",
        NEWSIS: "뉴시스",
        YONHAP: "연합뉴스",
        YNA: "연합뉴스",
        STRAIGHTNEWS: "스트레이트뉴스",
        HANSBIZ: "한스경제",
        SHINAILBO: "신아일보",
        MT: "머니투데이",
        NEWS1: "뉴스1",
        DEALSITE: "딜사이트",
        BIZWATCH: "비즈워치",
        DNEWS: "대한경제",
        CSTIMES: "컨슈머타임스",
        NEWSTOF: "뉴스톱",
        WIKILEAKSKR: "위키리크스한국",
      };
      if (map[key]) return map[key]!;
      const isGenericLabel = !s || /경제[·ㆍ\s]*업계\s*보도|언론\s*보도|^NAVER$/i.test(s);
      if (isGenericLabel && articleUrl) {
        try {
          const host = new URL(articleUrl).hostname.toLowerCase().replace(/^www\./, "");
          const domainMap: ReadonlyArray<[RegExp, string]> = [
            [/hankyung\.com/, "한국경제"],
            [/mk\.co\.kr/, "매일경제"],
            [/sedaily\.com/, "서울경제"],
            [/edaily\.co\.kr/, "이데일리"],
            [/mt\.co\.kr/, "머니투데이"],
            [/fnnews\.com/, "파이낸셜뉴스"],
            [/asiae\.co\.kr/, "아시아경제"],
            [/chosun\.com|chosunbiz\.com/, "조선비즈"],
            [/heraldcorp\.com|heraldk\.com/, "헤럴드경제"],
            [/yna\.co\.kr/, "연합뉴스"],
            [/newsis\.com/, "뉴시스"],
            [/news1\.kr/, "뉴스1"],
            [/dealsite\.co\.kr/, "딜사이트"],
            [/bizwatch\.co\.kr/, "비즈워치"],
            [/dnews\.co\.kr/, "대한경제"],
            [/sbs\.co\.kr/, "SBS Biz"],
            [/segye\.com/, "세계일보"],
            [/hani\.co\.kr/, "한겨레"],
            [/joins\.com|joongang\.co\.kr/, "중앙일보"],
            [/donga\.com/, "동아일보"],
            [/kmib\.co\.kr/, "국민일보"],
            [/munhwa\.com/, "문화일보"],
            [/cstimes\.com/, "컨슈머타임스"],
            [/newstof\.com/, "뉴스톱"],
            [/wikileaks-kr\.org/, "위키리크스한국"],
            [/breaknews\.com/, "브레이크뉴스"],
            [/hansbiz\.co\.kr/, "한스경제"],
            [/shinailbo\.co\.kr/, "신아일보"],
            [/straightnews\.co\.kr/, "스트레이트뉴스"],
            [/pinpointnews\.co\.kr/, "핀포인트뉴스"],
            [/ajunews\.com/, "아주경제"],
            [/etoday\.co\.kr/, "이투데이"],
            [/Seoul\.go\.kr/i, "서울시"],
            [/molit\.go\.kr/i, "국토교통부"],
            [/bok\.or\.kr/i, "한국은행"],
          ];
          for (const [re, koName] of domainMap) {
            if (re.test(host)) return koName;
          }
        } catch {
          // ignore malformed URL
        }
      }
      return s || "언론 보도";
    };

    const scoredNews = dedupedNews
      .map((n) => {
        const normTags = Array.isArray(n.regions)
          ? n.regions.map((r) => normalizeToExtendedRegionScope(r))
          : [];
        const bestLead = String(n.content ?? "").trim() || String(n.summary ?? "").trim();
        const textScopes = matchCanonicalRegionsInText(n.title, bestLead);
        if (
          regionKey !== "seoul_all" &&
          (textScopes.includes("seoul_other") || textScopes.includes("provincial")) &&
          !textScopes.includes(regionKey as CanonicalCreRegionKey)
        ) {
          return { n, score: 0 };
        }
        const specificTextScopes = textScopes.filter(
          (s) => s !== "all" && s !== "seoul_all" && s !== "seoul_other" && s !== "provincial",
        );
        // 제목·리드 역피라미드에서 특정 세부 권역이 확정된 경우 구형 DB 다중 태그보다 텍스트 권역 주권을 우선한다.
        const directMatch =
          specificTextScopes.length > 0
            ? (specificTextScopes as string[]).includes(regionKey)
            : (normTags as string[]).includes(regionKey);
        const broadMatch =
          specificTextScopes.length === 0 &&
          (normTags.includes("seoul_all") ||
            normTags.includes("all") ||
            textScopes.includes("seoul_all") ||
            textScopes.includes("all"));
        const score = directMatch ? 2 : broadMatch ? 1 : 0;
        return { n, score };
      })
      .filter((x) => (regionKey === "seoul_all" ? x.score >= 1 : x.score === 2))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ n }) => ({
        id: String(n.id ?? ""),
        title: String(n.title ?? "").trim(),
        source: normalizeNewsSourceKo(n.source, n.url),
        url: n.url ? String(n.url) : null,
        summary: String(n.summary ?? "").trim().slice(0, 140),
        publishedAt: String(n.published_at ?? n.created_at ?? asOfIso).slice(0, 10),
        topic: n.topic ? String(n.topic) : null,
      }));

    const signals = detectTrendMarketSignals({
      regionKey,
      transactions: filteredTx,
      macroRows,
      ronePoints,
      asOfIso,
    });

    return {
      regionKey,
      transactions: filteredTx,
      hasLiveTx: filteredTx.length > 0,
      delayed: Boolean(txRes.error),
      macroRows,
      ronePoints,
      rentalRows,
      seoulRentalRows,
      semasStoreCount,
      storyCount: storyCountRes.count ?? 0,
      relatedNews: scoredNews,
      signals,
      asOfIso,
    };
  } catch {
    return {
      regionKey,
      transactions: [],
      hasLiveTx: false,
      delayed: true,
      macroRows: [],
      ronePoints: [],
      rentalRows: [],
      seoulRentalRows: [],
      semasStoreCount: null,
      storyCount: 0,
      relatedNews: [],
      signals: [],
      asOfIso,
    };
  }
}
