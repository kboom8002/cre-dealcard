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

const RONE_REGION_KO_LABEL: Readonly<Record<string, string>> = {
  seoul: "서울 전체",
  gyeonggi: "경기 전체",
  gbd: "강남 권역",
  gbd_apgujeong: "압구정",
  gbd_cheongdam: "청담",
  gbd_teheran: "테헤란로",
  gbd_gangnamdaero: "강남대로",
  gbd_sinsa: "신사역",
  gbd_dosan: "도산대로",
  seongsu: "뚝섬(성수)",
  seongsu_wangsimni: "왕십리",
  mapo_yongsan: "홍대·합정(공덕)",
  mapo_yeonnam: "동교·연남",
  mapo_mangwon: "망원역",
  yongsan_station: "용산역",
  yongsan_itaewon: "이태원",
  cbd: "도심(CBD)",
  cbd_gwanghwamun: "광화문",
  cbd_euljiro: "을지로",
  cbd_myeongdong: "명동",
  ybd: "여의도(YBD)",
  ybd_yeongdeungpo: "영등포역",
  ybd_dangsan: "당산역",
  songpa_gangdong: "잠실·송파",
  gangdong_cheonho: "천호",
  bundang_pangyo: "판교·분당",
  bundang_station: "분당역세권",
};

const RONE_SUBMARKET_KEYS_BY_REGION: Readonly<Record<string, readonly string[]>> = {
  gbd: ["gbd", "gbd_cheongdam", "gbd_apgujeong", "gbd_teheran", "gbd_gangnamdaero", "gbd_sinsa", "gbd_dosan"],
  seongsu: ["seongsu", "seongsu_wangsimni"],
  mapo: ["mapo_yongsan", "mapo_yeonnam", "mapo_mangwon", "yongsan_station", "yongsan_itaewon"],
  cbd: ["cbd", "cbd_euljiro", "cbd_myeongdong", "cbd_gwanghwamun"],
  ybd: ["ybd", "ybd_yeongdeungpo", "ybd_dangsan"],
  songpa: ["songpa_gangdong", "gangdong_cheonho"],
  bundang: ["bundang_pangyo", "bundang_station"],
  seoul_all: ["seoul", "gbd", "cbd", "ybd", "mapo_yongsan", "songpa_gangdong"],
};

const RONE_SERIES_KO_LABEL: Readonly<Record<string, string>> = {
  RONE_OFFICE_VACANCY: "오피스 공실률",
  RONE_RETAIL_VACANCY: "중대형 상가 공실률",
  RONE_SMALL_RETAIL_VACANCY: "소규모 상가 공실률",
  RONE_OFFICE_RENT_INDEX: "오피스 임대가격지수",
  RONE_RETAIL_RENT_INDEX: "상가 임대가격지수",
};

const NEWS_OFF_TOPIC_RE =
  /(카드사|무이자\s*할부|가스라이팅|민법\s*개정|나랏빚|세종\s*이전|반도체\s*호황|원\/달러\s*환율|증시|코스피|비트코인|노사.*(?:합의|임금|협상|파업|교섭)|임금.*인상|단체협약|파업\s*철회|열차\s*운행)/;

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
      ronePoints.push({
        regionKey: rk,
        regionLabel: RONE_REGION_KO_LABEL[rk] ?? rk,
        seriesCode: sc,
        seriesLabel: RONE_SERIES_KO_LABEL[sc] ?? sc,
        periodLabel: latest.q,
        value: Number(latest.val.toFixed(2)),
        previousValue: prev ? Number(prev.val.toFixed(2)) : null,
        deltaPp: prev ? Number((latest.val - prev.val).toFixed(2)) : null,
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
  const curStart = addDaysYmd(anchorYmd, -60);
  const curEnd = addDaysYmd(anchorYmd, -30);
  const prevStart = addDaysYmd(anchorYmd, -90);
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
        headline: `${regionLabel} 통건물 확정 거래액 ${pct >= 0 ? `+${pct.toFixed(0)}%` : `${pct.toFixed(0)}%`} 변동`,
        evidenceLine: `확정 30일(${curStart.slice(5)}~${addDaysYmd(curEnd, -1).slice(5)}) ${curAgg.count}건 · ${formatKoreanWonShort(BigInt(Math.round(curAgg.totalKrw)))}`,
        factValue: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`,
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
        headline: `국고채 3년 연 ${Number(latest.value).toFixed(2)}% (${diffBp >= 0 ? `+${diffBp}` : diffBp}bp)`,
        evidenceLine: `${prev.period_label}(${Number(prev.value).toFixed(2)}%) 대비 ${latest.period_label} 기준`,
        factValue: `연 ${Number(latest.value).toFixed(2)}%`,
        periodLabel: latest.period_label,
        sourceAgency: "한국은행 ECOS",
      });
    }
  }

  // 4) 동일 권역 내 서브마켓 공실률 격차 (>= 5%p)
  const vacPoints = input.ronePoints.filter((p) => p.seriesCode.endsWith("_VACANCY"));
  const bySeries = new Map<string, UnifiedRoneSubmarketPoint[]>();
  for (const p of vacPoints) {
    const arr = bySeries.get(p.seriesCode) ?? [];
    arr.push(p);
    bySeries.set(p.seriesCode, arr);
  }
  for (const [seriesCode, pts] of bySeries.entries()) {
    if (pts.length < 2) continue;
    const sorted = [...pts].sort((a, b) => b.value - a.value);
    const high = sorted[0]!;
    const low = sorted[sorted.length - 1]!;
    const gap = Number((high.value - low.value).toFixed(2));
    if (gap >= 5) {
      signals.push({
        signalId: `sig:${regionKey}:vac_gap:${seriesCode}:${high.periodLabel}`,
        kind: "vacancy_gap",
        regionKey,
        severity: gap >= 10 ? "high" : "medium",
        headline: `${high.regionLabel} ${high.value.toFixed(1)}% vs ${low.regionLabel} ${low.value.toFixed(1)}%`,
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
        .select("id, title, source, url, summary, topic, regions, importance_score, published_at, created_at")
        .gte("published_at", newsLookbackYmd)
        .order("importance_score", { ascending: false })
        .limit(40),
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

    const semasRow = combinedRawMacro.find(
      (r) => r.series_code === "SEMAS_STORE_COUNT" && r.region_key === regionKey,
    );
    const semasStoreCount = semasRow && Number.isFinite(Number(semasRow.value))
      ? Math.round(Number(semasRow.value))
      : null;

    const regionPattern = REGION_NEWS_RE[regionKey];
    const newsCandidates = (newsRes.data ?? []) as Array<{
      id?: string | number;
      title?: string | null;
      source?: string | null;
      url?: string | null;
      summary?: string | null;
      topic?: string | null;
      regions?: string[] | null;
      published_at?: string | null;
      created_at?: string | null;
    }>;

    const cleanedNews = newsCandidates.filter((n) => {
      const text = `${n.title ?? ""} ${n.summary ?? ""}`.trim();
      if (!text) return false;
      if (NEWS_OFF_TOPIC_RE.test(text)) return false;
      return true;
    });

    const scoredNews = cleanedNews
      .map((n) => {
        const text = `${n.title ?? ""} ${n.summary ?? ""}`;
        const arrMatch = Array.isArray(n.regions) && n.regions.includes(regionKey);
        const textMatch = regionPattern ? regionPattern.test(text) : false;
        const score = arrMatch || textMatch ? 2 : Array.isArray(n.regions) && n.regions.includes("all") ? 1 : 0;
        return { n, score };
      })
      .filter((x) => (regionKey === "seoul_all" ? true : x.score >= 1))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ n }) => ({
        id: String(n.id ?? ""),
        title: String(n.title ?? "").trim(),
        source: String(n.source ?? "언론 보도").trim(),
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
