/**
 * src/domain/magazine/v11/regional-anchor-facts.ts
 *
 * Synthesizes up to 3 server-owned hyper-local public-data anchor facts per region & cadence
 * directly from live Supabase rows (`external_transactions`, `market_macro_series`):
 *  - Anchor A (`regional_anchor_tx`): Regional whole-building TX rollup + representative deal (G04 n<5 range rule)
 *  - Anchor B (`regional_anchor_rone`): Regional R-ONE submarket vacancy / rent-index contrast (Q3 stats comparison framing)
 *  - Anchor C (`regional_anchor_finance`): Daily KTB 3Y delta (bp) + corporate loan rate + server-computed myMoney impact
 *
 * Pure and deterministic: zero network calls, zero hardcoded mock numbers.
 */

import {
  formatKoreanWonShort,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  type RawMacroRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { wonPerPyFromSqm } from "./math-and-slots";
import type { MyMoneyImpact } from "./my-money-calculator";
import { resolveTxSigunguCode } from "@/domain/trends/tx-ledger";
import type { FactV11, SourceV11 } from "./types";

const REGION_DISPLAY_LABEL: Readonly<Record<string, string>> = {
  gbd: "강남·서초(GBD)",
  seongsu: "성수·성동·광진",
  mapo: "마포·홍대·용산",
  cbd: "종로·중구(CBD)",
  ybd: "여의도·영등포(YBD)",
  songpa: "송파·잠실·강동",
  bundang: "분당·판교",
  all: "서울 전체",
};

const RONE_SUBMARKET_KEYS: Readonly<Record<string, readonly string[]>> = {
  gbd: ["gbd_apgujeong", "gbd_cheongdam", "gbd_teheran", "gbd_gangnamdaero", "gbd", "seoul"],
  seongsu: ["seongsu", "seongsu_wangsimni", "seoul"],
  mapo: ["mapo_yongsan", "mapo_yeonnam", "mapo_mangwon", "yongsan_station", "yongsan_itaewon", "seoul"],
  cbd: ["cbd", "cbd_gwanghwamun", "cbd_euljiro", "cbd_myeongdong", "seoul"],
  ybd: ["ybd", "ybd_yeongdeungpo", "ybd_dangsan", "seoul"],
  songpa: ["songpa_gangdong", "gangdong_cheonho", "seoul"],
  bundang: ["bundang_pangyo", "bundang_station", "gyeonggi"],
  all: ["seoul", "gbd", "cbd", "ybd"],
};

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
  bundang_pangyo: "판교·분당역세권",
  bundang_station: "분당역세권",
};

const SERIES_TYPE_KO: Readonly<Record<string, string>> = {
  RONE_OFFICE_VACANCY: "오피스 공실률",
  RONE_RETAIL_VACANCY: "중대형 상가 공실률",
  RONE_SMALL_RETAIL_VACANCY: "소규모 상가 공실률",
};

function toIsoDate(raw: string | null | undefined, fallback: string): string {
  const clean = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return `${clean}T00:00:00.000Z`;
  const ms = Date.parse(clean);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function normalizeYmDash(label: string): string {
  const digits = String(label ?? "").replace(/[^0-9]/g, "");
  return digits.length >= 6 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}` : String(label ?? "").trim();
}

export function buildRegionalAnchorFacts(input: {
  regionKey: string;
  cadence: "daily" | "weekly" | "monthly";
  cutoffIso: string;
  txRows: readonly RawTransactionRow[];
  macroRows: readonly RawMacroRow[];
  myMoneyImpact: MyMoneyImpact | null;
}): { sources: SourceV11[]; facts: FactV11[] } {
  const sources: SourceV11[] = [];
  const facts: FactV11[] = [];
  const targetNorm = normalizeV11RegionKey(input.regionKey);
  const regionLabel = REGION_DISPLAY_LABEL[targetNorm] ?? input.regionKey;
  const cutoffMs = Date.parse(input.cutoffIso);

  // ── Anchor A: 권역 통건물 실거래 집계 (n<5 범위 표기 규칙 준수) ──
  const validTx = input.txRows.filter((tx) => {
    if (tx.cdeal_type === "O" || tx.share_dealing_type === "지분") return false;
    if (tx.usage_type === "집합" || tx.building_type === "집합") return false;
    const price = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(price) || price <= 0) return false;
    if (targetNorm === "all") return true;
    const resolvedSigungu = resolveTxSigunguCode({
      sigungu_code: tx.sigungu_code,
      district: tx.district,
    });
    return resolveDistrictRegionKey(tx.district, resolvedSigungu || tx.sigungu_code, "other") === targetNorm;
  });

  if (validTx.length > 0) {
    const sorted = [...validTx].sort((a, b) =>
      String(b.transaction_date ?? "").localeCompare(String(a.transaction_date ?? "")),
    );
    const windowLimit = input.cadence === "monthly" ? 60 : 20;
    const subset = sorted.slice(0, windowLimit);
    const latestDateStr = String(subset[0].transaction_date ?? "").slice(0, 10);
    const earliestDateStr = String(subset[subset.length - 1].transaction_date ?? "").slice(0, 10);
    const latestMs = Date.parse(toIsoDate(latestDateStr, input.cutoffIso));
    const ageDays = Number.isFinite(cutoffMs) && Number.isFinite(latestMs)
      ? (cutoffMs - latestMs) / 86_400_000
      : 0;
    const isStaleRef = ageDays >= 14;

    const totalWon = subset.reduce(
      (acc, r) => acc + BigInt(Math.round(Number(r.transaction_price ?? 0))),
      BigInt(0),
    );
    const landPyWons: bigint[] = [];
    let topDeal = subset[0];
    let topPrice = Number(subset[0].transaction_price ?? 0);
    for (const r of subset) {
      const p = Number(r.transaction_price ?? 0);
      if (p > topPrice) {
        topPrice = p;
        topDeal = r;
      }
      const landSqm = Number(r.land_area ?? 0);
      if (Number.isFinite(landSqm) && landSqm > 0 && p > 0) {
        landPyWons.push(wonPerPyFromSqm(BigInt(Math.round(p)), landSqm));
      }
    }

    const sortedLandPyWons = [...landPyWons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const unitStatLabel =
      sortedLandPyWons.length === 0
        ? null
        : sortedLandPyWons.length === 1
          ? `단일 사례 ${formatKoreanWonShort(sortedLandPyWons[0])}/평`
          : sortedLandPyWons.length < 5
            ? `범위 ${formatKoreanWonShort(sortedLandPyWons[0])}~${formatKoreanWonShort(sortedLandPyWons[sortedLandPyWons.length - 1])}/평(${sortedLandPyWons.length}건)`
            : (() => {
                const mid = Math.floor(sortedLandPyWons.length / 2);
                const medianWon =
                  sortedLandPyWons.length % 2 === 1
                    ? sortedLandPyWons[mid]
                    : (sortedLandPyWons[mid - 1] + sortedLandPyWons[mid]) / BigInt(2);
                return `중앙값 ${formatKoreanWonShort(medianWon)}/평(${sortedLandPyWons.length}건)`;
              })();
    const topWon = BigInt(Math.round(topPrice));
    const topLandSqm = Number(topDeal.land_area ?? 0);
    const topWpp =
      Number.isFinite(topLandSqm) && topLandSqm > 0
        ? wonPerPyFromSqm(topWon, topLandSqm)
        : null;

    const txSourceId = `src-anchor-tx-${targetNorm}-${input.cadence}`;
    sources.push({
      id: txSourceId,
      url: "https://rt.molit.go.kr/",
      publisher: "국토교통부 실거래가 공개시스템",
      publishedAt: toIsoDate(latestDateStr, input.cutoffIso),
      fetchedAt: input.cutoffIso,
      locator: `${regionLabel} 통건물 실거래 집계 (${earliestDateStr}~${latestDateStr})`,
      snapshotHash: `${txSourceId}:${subset.length}:${totalWon.toString()}`,
      rights: "facts-only",
      attribution: "국토교통부",
    });

    const framingTag = isStaleRef
      ? `최근 신고 집계 참고 비교(${earliestDateStr}~${latestDateStr})`
      : `최근 신고 집계(${earliestDateStr}~${latestDateStr}, 30일 신고기한 내 잠정 포함)`;
    const unitSummary = unitStatLabel ? `, 대지 평당가 ${unitStatLabel}` : "";
    const topSummary = `대표 사례는 ${topDeal.district ?? ""} ${topDeal.dong ?? ""} ${topDeal.usage_type ?? "통건물"} ${formatKoreanWonShort(topWon)}${topWpp ? `(대지 평당 ${formatKoreanWonShort(topWpp)})` : ""}입니다.`;

    facts.push({
      id: `fact-anchor-tx-${targetNorm}-${input.cadence}`,
      sourceIds: [txSourceId],
      eventId: `ev-anchor-tx-${targetNorm}-${input.cadence}-${latestDateStr}`,
      region: targetNorm,
      place: String(topDeal.dong ?? regionLabel).trim(),
      asset: "regional_anchor_tx",
      stage: "contract",
      structure: "assetDeal",
      metric: `${regionLabel} 통건물 실거래 ${subset.length}건 총 ${formatKoreanWonShort(totalWon)}${unitSummary} — ${framingTag}. ${topSummary}`,
      denominator: "대지 원시 면적(㎡) 및 통건물 실거래 건수 기준",
      sample:
        subset.length === 1
          ? { kind: "case", n: 1, row: String(topDeal.id ?? "tx") }
          : {
              kind: "cases",
              n: subset.length,
              rows: subset.map((r, idx) => String(r.id ?? `tx-${idx}`)),
              cohort: `${regionLabel} 통건물`,
            },
      status: isStaleRef ? "final" : "provisional",
      eventAt: toIsoDate(latestDateStr, input.cutoffIso),
      firstPublicAt: toIsoDate(latestDateStr, input.cutoffIso),
      asOf: latestDateStr,
      amountKrw: totalWon.toString(),
      cause: null,
      comparisonMode: !isStaleRef && topWon >= BigInt(10_000_000_000) ? "lead" : "context",
    });
  }

  // ── Anchor B: 권역 R-ONE 세부 상권 공실률 대조 (2026 Q3 공식 분기 통계) ──
  const subKeys = RONE_SUBMARKET_KEYS[targetNorm] ?? RONE_SUBMARKET_KEYS.all;
  const roneRows = input.macroRows.filter(
    (m) =>
      String(m.provider ?? "") === "reb_rone" &&
      Boolean(SERIES_TYPE_KO[String(m.series_code ?? "")]) &&
      subKeys.includes(String(m.region_key ?? "")) &&
      Number.isFinite(Number(m.value)),
  );
  if (roneRows.length > 0) {
    // Pick latest quarter per (series_code, region_key)
    const latestByKey = new Map<string, RawMacroRow>();
    for (const r of roneRows) {
      const k = `${r.series_code}|${r.region_key}`;
      const cur = latestByKey.get(k);
      if (!cur || String(r.period_label ?? "").localeCompare(String(cur.period_label ?? "")) > 0) {
        latestByKey.set(k, r);
      }
    }
    const picked = [...latestByKey.values()];
    // Prioritize retail/office vacancy contrast (same series_code pairs first, then office vs retail)
    const retailVac = picked
      .filter((r) => r.series_code === "RONE_RETAIL_VACANCY")
      .sort((a, b) => subKeys.indexOf(String(a.region_key)) - subKeys.indexOf(String(b.region_key)));
    const officeVac = picked
      .filter((r) => r.series_code === "RONE_OFFICE_VACANCY")
      .sort((a, b) => subKeys.indexOf(String(a.region_key)) - subKeys.indexOf(String(b.region_key)));

    const items: Array<{ label: string; kind: string; val: number; period: string }> = [];
    const selectedRows =
      input.cadence === "monthly"
        ? [...officeVac.slice(0, 2), ...retailVac.slice(0, 2), ...picked.filter((r) => r.series_code === "RONE_SMALL_RETAIL_VACANCY").slice(0, 1)]
        : [...retailVac.slice(0, 3), ...officeVac.slice(0, 2)];

    for (const r of selectedRows.slice(0, 4)) {
      const rk = String(r.region_key ?? "");
      items.push({
        label: RONE_REGION_KO_LABEL[rk] ?? rk,
        kind: SERIES_TYPE_KO[String(r.series_code ?? "")] ?? "공실률",
        val: Number(r.value),
        period: String(r.period_label ?? "2026 Q3"),
      });
    }

    if (items.length >= 2) {
      const periodLabel = items[0].period;
      const latestFetched = picked
        .map((r) => String(r.fetched_at ?? ""))
        .filter(Boolean)
        .sort()
        .reverse()[0];
      const roneSourceId = `src-anchor-rone-${targetNorm}`;
      sources.push({
        id: roneSourceId,
        url: "https://www.reb.or.kr/r-one/",
        publisher: "한국부동산원 R-ONE",
        publishedAt: toIsoDate(latestFetched, input.cutoffIso),
        fetchedAt: input.cutoffIso,
        locator: `${regionLabel} 상업용부동산 임대동향조사 (${periodLabel})`,
        snapshotHash: `${roneSourceId}:${periodLabel}:${items.map((i) => i.val).join(",")}`,
        rights: "facts-only",
        attribution: "한국부동산원",
      });

      const listStr = items.map((i) => `${i.label} ${i.kind} ${i.val.toFixed(2)}%`).join(" · ");
      const sameTypeRetail = items.filter((i) => i.kind === "중대형 상가 공실률");
      const gapNote =
        sameTypeRetail.length >= 2
          ? (() => {
              const vals = sameTypeRetail.map((i) => i.val);
              const hi = sameTypeRetail[vals.indexOf(Math.max(...vals))];
              const lo = sameTypeRetail[vals.indexOf(Math.min(...vals))];
              const diff = hi.val - lo.val;
              return diff >= 0.5
                ? ` 동일 유형(중대형 상가) 내 ${hi.label}과 ${lo.label}의 공실률 격차는 ${diff.toFixed(2)}%p입니다.`
                : "";
            })()
          : "";

      facts.push({
        id: `fact-anchor-rone-${targetNorm}`,
        sourceIds: [roneSourceId],
        eventId: `ev-anchor-rone-${targetNorm}-${periodLabel.replace(/\s+/g, "")}`,
        region: targetNorm,
        place: regionLabel,
        asset: "regional_anchor_rone",
        stage: "observation",
        structure: "lease",
        metric: `${regionLabel} 분기 통계 비교 참고(${periodLabel} 한국부동산원 R-ONE): ${listStr}.${gapNote}`,
        denominator: "한국부동산원 표본 상권 동일 자산유형 공실률(%) 기준",
        sample: { kind: "series" },
        status: "final",
        eventAt: toIsoDate(latestFetched, input.cutoffIso),
        firstPublicAt: toIsoDate(latestFetched, input.cutoffIso),
        asOf: periodLabel,
        cause: null,
        comparisonMode: "context",
      });
    }
  }

  // ── Anchor C: BOK 일별 국고채 3년 + 기업대출금리 + 내 돈 환산 ──
  const ktbDaily = input.macroRows
    .filter((m) => String(m.series_code ?? "") === "BOK_KTB_3Y_DAILY" && Number.isFinite(Number(m.value)))
    .sort((a, b) => String(b.period_label ?? "").localeCompare(String(a.period_label ?? "")));
  const loanMonthly = input.macroRows
    .filter((m) => String(m.series_code ?? "") === "BOK_CORP_LOAN_NEW" && Number.isFinite(Number(m.value)))
    .map((m) => ({ ym: normalizeYmDash(String(m.period_label ?? "")), val: Number(m.value) }))
    .filter((m) => /^\d{4}-\d{2}$/.test(m.ym))
    .sort((a, b) => b.ym.localeCompare(a.ym));
  const baseMonthly = input.macroRows
    .filter((m) => String(m.series_code ?? "") === "BOK_BASE_RATE" && Number.isFinite(Number(m.value)))
    .map((m) => ({ ym: normalizeYmDash(String(m.period_label ?? "")), val: Number(m.value) }))
    .filter((m) => /^\d{4}-\d{2}$/.test(m.ym))
    .sort((a, b) => b.ym.localeCompare(a.ym));

  if (ktbDaily.length > 0 || loanMonthly.length > 0) {
    const latestKtb = ktbDaily[0];
    const prevKtb = ktbDaily[1];
    const ktbDate = latestKtb ? String(latestKtb.period_label ?? "").slice(0, 10) : input.cutoffIso.slice(0, 10);
    const ktbVal = latestKtb ? Number(latestKtb.value) : null;
    const ktbDeltaBp =
      latestKtb && prevKtb ? Math.round((Number(latestKtb.value) - Number(prevKtb.value)) * 1000) / 10 : null;
    const latestLoan = loanMonthly[0];
    const latestBase = baseMonthly[0];

    const finSourceId = `src-anchor-fin-${targetNorm}-${ktbDate}`;
    sources.push({
      id: finSourceId,
      url: "https://ecos.bok.or.kr/",
      publisher: "한국은행 ECOS",
      publishedAt: toIsoDate(ktbDate, input.cutoffIso),
      fetchedAt: input.cutoffIso,
      locator: `국고채(3년) 일별(${ktbDate}) · 기업대출금리 · 기준금리`,
      snapshotHash: `${finSourceId}:${ktbVal ?? "na"}:${latestLoan?.val ?? "na"}`,
      rights: "facts-only",
      attribution: "한국은행",
    });

    const parts: string[] = [];
    if (ktbVal !== null) {
      parts.push(
        `국고채 3년물 일별 금리(${ktbDate}) 연 ${ktbVal.toFixed(3)}%${ktbDeltaBp !== null ? `(전일 대비 ${ktbDeltaBp >= 0 ? "+" : ""}${ktbDeltaBp.toFixed(1)}bp)` : ""}`,
      );
    }
    if (latestLoan) {
      parts.push(`예금은행 기업 신규대출 평균금리(${latestLoan.ym}) 연 ${latestLoan.val.toFixed(2)}%`);
    }
    if (latestBase) {
      parts.push(`한국은행 기준금리(${latestBase.ym}) 연 ${latestBase.val.toFixed(2)}%`);
    }
    const myMoneyPart = input.myMoneyImpact ? ` ${input.myMoneyImpact.summaryLine}` : "";

    facts.push({
      id: `fact-anchor-fin-${targetNorm}`,
      sourceIds: [finSourceId],
      eventId: `ev-anchor-fin-${targetNorm}-${ktbDate}`,
      region: targetNorm,
      place: regionLabel,
      asset: "regional_anchor_finance",
      stage: "observation",
      structure: "financing",
      metric: `${regionLabel} 매입·대환 조달 기준: ${parts.join(", ")}.${myMoneyPart}`,
      denominator: "한국은행 ECOS 공식 금리(%) 및 매입가 100억 원 LTV 60% 예시 기준",
      sample: { kind: "series" },
      status: "final",
      eventAt: toIsoDate(ktbDate, input.cutoffIso),
      firstPublicAt: toIsoDate(ktbDate, input.cutoffIso),
      asOf: ktbDate,
      cause: null,
      comparisonMode: ktbDeltaBp !== null && Math.abs(ktbDeltaBp) >= 5 ? "lead" : "context",
    });
  }

  return { sources, facts };
}
