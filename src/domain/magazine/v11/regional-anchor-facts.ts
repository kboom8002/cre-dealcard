/**
 * src/domain/magazine/v11/regional-anchor-facts.ts
 *
 * Synthesizes up to 3 server-owned hyper-local public-data anchor facts per region & cadence
 * directly from live Supabase rows (`external_transactions`, `market_macro_series`),
 * strictly honoring Domain Constitution §3 (n<5 range) & §4 (settled_30d D-60~D-31 primary window,
 * D-29~D provisional lag tagging, 30억~300억 core target priority) & §5 (true period release date, never fetched_at).
 */

import { resolveCanonicalStatPeriodMeta } from "@/domain/editorial";
import {
  CANONICAL_REGION_DISPLAY_LABEL,
  RONE_REGION_KO_LABEL_SSOT,
  RONE_SUBMARKET_KEYS_SSOT,
  isValidPositiveRoneVacancy,
  type CanonicalCreRegionKey,
} from "@/domain/market/region-keys";
import { resolveTxSigunguCode } from "@/domain/trends/tx-ledger";
import {
  formatKoreanWonShort,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  type RawMacroRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { wonPerPyFromSqm } from "./math-and-slots";
import type { MyMoneyImpact } from "./my-money-calculator";
import type { FactV11, SourceV11 } from "./types";

const SERIES_TYPE_KO: Readonly<Record<string, string>> = {
  RONE_OFFICE_VACANCY: "오피스 공실률",
  RONE_RETAIL_VACANCY: "중대형 상가 공실률",
  RONE_SMALL_RETAIL_VACANCY: "소규모 상가 공실률",
};

const CORE_MIN_KRW = 3_000_000_000; // 30억 원
const CORE_MAX_KRW = 30_000_000_000; // 300억 원

function toIsoDate(raw: string | null | undefined, fallback: string): string {
  const clean = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return `${clean}T00:00:00.000Z`;
  const ms = Date.parse(clean);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function toKstYmdFromIso(iso: string): string {
  const ms = Date.parse(iso);
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safe + 9 * 3_600_000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function normalizeYmDash(label: string): string {
  const digits = String(label ?? "").replace(/[^0-9]/g, "");
  return digits.length >= 6 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}` : String(label ?? "").trim();
}

function summarizeLandUnitPrices(rows: readonly RawTransactionRow[]): string | null {
  const landPyWons: bigint[] = [];
  for (const r of rows) {
    const p = Number(r.transaction_price ?? 0);
    const landSqm = Number(r.land_area ?? 0);
    if (Number.isFinite(landSqm) && landSqm > 10 && p > 0) {
      landPyWons.push(wonPerPyFromSqm(BigInt(Math.round(p)), landSqm));
    }
  }
  const sorted = [...landPyWons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return `단일 사례 ${formatKoreanWonShort(sorted[0])}/평`;
  if (sorted.length < 5) {
    const lo = formatKoreanWonShort(sorted[0]);
    const hi = formatKoreanWonShort(sorted[sorted.length - 1]);
    return `범위 ${lo}~${hi}/평(${sorted.length}건)`;
  }
  const mid = Math.floor(sorted.length / 2);
  const medianWon =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / BigInt(2);
  return `중앙값 ${formatKoreanWonShort(medianWon)}/평(${sorted.length}건)`;
}

function pickRepresentativeCoreDeal(rows: readonly RawTransactionRow[]): RawTransactionRow {
  const coreRows = rows.filter((r) => {
    const p = Number(r.transaction_price ?? 0);
    return p >= CORE_MIN_KRW && p <= CORE_MAX_KRW;
  });
  const pool = coreRows.length > 0 ? coreRows : rows;
  // 코어 구간(30억~300억) 내에서는 최신·거래금액 상위 사례 선택 (2,615억 등 초고액 빌딩이 코어 매물을 밀어내지 않도록 분리)
  return [...pool].sort((a, b) => {
    const pa = Number(a.transaction_price ?? 0);
    const pb = Number(b.transaction_price ?? 0);
    return pb - pa || String(b.transaction_date ?? "").localeCompare(String(a.transaction_date ?? ""));
  })[0]!;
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
  const lookupCanon: CanonicalCreRegionKey =
    targetNorm === "all" || targetNorm === "other"
      ? "seoul_all"
      : (targetNorm as CanonicalCreRegionKey);
  const regionLabel =
    targetNorm === "all"
      ? CANONICAL_REGION_DISPLAY_LABEL.seoul_all
      : CANONICAL_REGION_DISPLAY_LABEL[lookupCanon] ?? input.regionKey;

  const cutoffYmd = toKstYmdFromIso(input.cutoffIso);
  // 헌법 §4: 확정 30일(D-60 ~ D-31) vs 잠정 최근 30일(D-29 ~ D)
  const settledStartYmd = shiftYmd(cutoffYmd, -60);
  const settledEndYmd = shiftYmd(cutoffYmd, -31);
  const flashStartYmd = shiftYmd(cutoffYmd, -29);

  // ── Anchor A: 권역 통건물 실거래 집계 (헌법 §4 확정 창 우선 + 30억~300억 대표 사례) ──
  const validTx = input.txRows.filter((tx) => {
    if (tx.cdeal_type === "O" || (tx.cdeal_type && String(tx.cdeal_type).trim() !== "")) return false;
    if (tx.share_dealing_type && /지분/.test(String(tx.share_dealing_type))) return false;
    if (/집합|구분|오피스텔|아파트/.test(`${tx.usage_type ?? ""} ${tx.building_type ?? ""}`)) return false;
    const price = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(price) || price <= 0) return false;
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > cutoffYmd) return false;
    if (targetNorm === "all") return true;
    const resolvedSigungu = resolveTxSigunguCode({
      sigungu_code: tx.sigungu_code,
      district: tx.district,
    });
    return resolveDistrictRegionKey(tx.district, resolvedSigungu || tx.sigungu_code, "other") === targetNorm;
  });

  const settledTx = validTx.filter((tx) => {
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    return d >= settledStartYmd && d <= settledEndYmd;
  });
  const olderConfirmedTx = validTx.filter((tx) => {
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    return d < settledStartYmd;
  });
  const flashProvisionalTx = validTx.filter((tx) => {
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    return d >= flashStartYmd && d <= cutoffYmd;
  });

  // 확정 창(settled_30d)이 있으면 확정 창을 정본으로 쓰고, 없으면 기확정 참고 이력(olderConfirmedTx), 그마저 없을 때만 잠정 신고분 보조 참고로 제시
  const txWindowKind: "settled" | "historical_ref" | "flash" =
    settledTx.length > 0
      ? "settled"
      : olderConfirmedTx.length > 0
        ? "historical_ref"
        : "flash";
  const useSettledPrimary = txWindowKind === "settled";
  const isConfirmedSet = txWindowKind !== "flash";
  const primarySet =
    txWindowKind === "settled"
      ? settledTx
      : txWindowKind === "historical_ref"
        ? olderConfirmedTx.slice(0, 20)
        : flashProvisionalTx;

  if (primarySet.length > 0) {
    const sorted = [...primarySet].sort((a, b) =>
      String(b.transaction_date ?? "").localeCompare(String(a.transaction_date ?? "")),
    );
    const latestDateStr = String(sorted[0]!.transaction_date ?? "").slice(0, 10);
    const earliestDateStr = String(sorted[sorted.length - 1]!.transaction_date ?? "").slice(0, 10);
    const totalWon = sorted.reduce(
      (acc, r) => acc + BigInt(Math.round(Number(r.transaction_price ?? 0))),
      BigInt(0),
    );
    const unitStatLabel = summarizeLandUnitPrices(sorted);
    const repDeal = pickRepresentativeCoreDeal(sorted);
    const repWon = BigInt(Math.round(Number(repDeal.transaction_price ?? 0)));
    const repLandSqm = Number(repDeal.land_area ?? 0);
    const repWpp =
      Number.isFinite(repLandSqm) && repLandSqm > 10 ? wonPerPyFromSqm(repWon, repLandSqm) : null;

    const txSourceId = `src-anchor-tx-${targetNorm}-${input.cadence}`;
    sources.push({
      id: txSourceId,
      url: "https://rt.molit.go.kr/",
      publisher: "국토교통부 실거래가 공개시스템",
      publishedAt: toIsoDate(latestDateStr, input.cutoffIso),
      fetchedAt: input.cutoffIso,
      locator:
        txWindowKind === "settled"
          ? `${regionLabel} 확정 30일 통건물 실거래 (${settledStartYmd}~${settledEndYmd})`
          : txWindowKind === "historical_ref"
            ? `${regionLabel} 확정 통건물 실거래 참고 비교 (${earliestDateStr}~${latestDateStr})`
            : `${regionLabel} 최근 30일 잠정 통건물 신고분 (${flashStartYmd}~${cutoffYmd}, 30일 신고기한 미경과)`,
      snapshotHash: `${txSourceId}:${txWindowKind}:${sorted.length}:${totalWon.toString()}`,
      rights: "facts-only",
      attribution: "국토교통부",
    });

    const windowCaption =
      txWindowKind === "settled"
        ? `확정 30일(${settledStartYmd}~${settledEndYmd}) 통건물 실거래 ${sorted.length}건 총 ${formatKoreanWonShort(totalWon)}`
        : txWindowKind === "historical_ref"
          ? `기확정 실거래 참고 비교(${earliestDateStr}~${latestDateStr}) 통건물 ${sorted.length}건 총 ${formatKoreanWonShort(totalWon)}`
          : `최근 30일 잠정 신고분 참고 비교(${earliestDateStr}~${latestDateStr}, 계약 후 30일 신고기한 내 잠정치) 통건물 ${sorted.length}건 총 ${formatKoreanWonShort(totalWon)}`;
    const unitSummary = unitStatLabel ? `, 대지 평당가 ${unitStatLabel}` : "";
    const flashNote =
      useSettledPrimary && flashProvisionalTx.length > 0
        ? ` (별도 최근 30일 잠정 신고 ${flashProvisionalTx.length}건 집계 중)`
        : "";
    const repBandTag =
      Number(repWon) >= CORE_MIN_KRW && Number(repWon) <= CORE_MAX_KRW
        ? "중소형 코어 사례"
        : "신고 사례";
    const repSummary = `${repBandTag}는 ${repDeal.district ?? ""} ${repDeal.dong ?? ""} ${repDeal.usage_type ?? "통건물"} ${formatKoreanWonShort(repWon)}${repWpp ? `(대지 평당 ${formatKoreanWonShort(repWpp)})` : ""}입니다.`;

    facts.push({
      id: `fact-anchor-tx-${targetNorm}-${input.cadence}`,
      sourceIds: [txSourceId],
      eventId: `ev-anchor-tx-${targetNorm}-${input.cadence}-${useSettledPrimary ? settledEndYmd : latestDateStr}`,
      region: targetNorm,
      place: String(repDeal.dong ?? regionLabel).trim(),
      asset: "regional_anchor_tx",
      stage: "contract",
      structure: "assetDeal",
      metric: `${regionLabel} ${windowCaption}${unitSummary}${flashNote}. ${repSummary}`,
      denominator: "국토교통부 통건물 실거래 대지 원시 면적(㎡) 및 건수 기준",
      sample:
        sorted.length === 1
          ? { kind: "case", n: 1, row: String(repDeal.id ?? "tx") }
          : {
              kind: "cases",
              n: sorted.length,
              rows: sorted.map((r, idx) => String(r.id ?? `tx-${idx}`)),
              cohort: `${regionLabel} 통건물`,
            },
      status: isConfirmedSet ? "final" : "provisional",
      eventAt: toIsoDate(latestDateStr, input.cutoffIso),
      firstPublicAt: toIsoDate(latestDateStr, input.cutoffIso),
      asOf: useSettledPrimary ? `${settledStartYmd}~${settledEndYmd}` : `${earliestDateStr}~${latestDateStr}`,
      amountKrw: totalWon.toString(),
      cause: null,
      // 헌법 §4: 잠정 거래나 오래된 참고 이력을 단독 헤드라인(lead)으로 올리지 않고 확정 30일 표본이 충분할 때만 lead 후보 허용
      comparisonMode: useSettledPrimary && sorted.length >= 3 ? "lead" : "context",
    });
  }

  // ── Anchor B: 권역 R-ONE 세부 상권 공실률 대조 (누락 상권 복원 + 0% 무표본 제외 + 실제 분기 기준일 사용) ──
  const subKeys = [
    ...(RONE_SUBMARKET_KEYS_SSOT[lookupCanon] ?? RONE_SUBMARKET_KEYS_SSOT.seoul_all),
    lookupCanon === "bundang" ? "gyeonggi" : "seoul",
  ];
  const roneRows = input.macroRows.filter((m) => {
    const sc = String(m.series_code ?? "");
    const val = Number(m.value);
    return (
      String(m.provider ?? "") === "reb_rone" &&
      Boolean(SERIES_TYPE_KO[sc]) &&
      subKeys.includes(String(m.region_key ?? "")) &&
      isValidPositiveRoneVacancy(sc, val)
    );
  });

  if (roneRows.length > 0) {
    const latestByKey = new Map<string, RawMacroRow>();
    for (const r of roneRows) {
      const k = `${r.series_code}|${r.region_key}`;
      const cur = latestByKey.get(k);
      if (!cur || String(r.period_label ?? "").localeCompare(String(cur.period_label ?? "")) > 0) {
        latestByKey.set(k, r);
      }
    }
    const picked = [...latestByKey.values()];
    const retailVac = picked
      .filter((r) => r.series_code === "RONE_RETAIL_VACANCY")
      .sort((a, b) => subKeys.indexOf(String(a.region_key)) - subKeys.indexOf(String(b.region_key)));
    const officeVac = picked
      .filter((r) => r.series_code === "RONE_OFFICE_VACANCY")
      .sort((a, b) => subKeys.indexOf(String(a.region_key)) - subKeys.indexOf(String(b.region_key)));
    const smallRetailVac = picked
      .filter((r) => r.series_code === "RONE_SMALL_RETAIL_VACANCY")
      .sort((a, b) => Number(b.value) - Number(a.value));

    const selectedRows = [
      ...officeVac.slice(0, 2),
      ...retailVac.slice(0, 2),
      ...smallRetailVac.slice(0, 2),
    ].slice(0, 4);

    const items = selectedRows.map((r) => {
      const rk = String(r.region_key ?? "");
      return {
        label: RONE_REGION_KO_LABEL_SSOT[rk] ?? rk,
        kind: SERIES_TYPE_KO[String(r.series_code ?? "")] ?? "공실률",
        seriesCode: String(r.series_code ?? ""),
        val: Number(r.value),
        period: String(r.period_label ?? "2026-Q3"),
      };
    });

    if (items.length >= 2) {
      const periodLabel = items[0]!.period;
      const statPeriod = resolveCanonicalStatPeriodMeta(periodLabel, input.cutoffIso);
      const roneSourceId = `src-anchor-rone-${targetNorm}`;
      sources.push({
        id: roneSourceId,
        url: "https://www.reb.or.kr/r-one/",
        publisher: `한국부동산원 R-ONE (${statPeriod.naturalPeriodKo} 기준)`,
        publishedAt: statPeriod.periodAsOfIso,
        fetchedAt: input.cutoffIso,
        locator: `${regionLabel} 상업용부동산 임대동향조사 (${statPeriod.naturalPeriodKo})`,
        snapshotHash: `${roneSourceId}:${periodLabel}:${items.map((i) => i.val).join(",")}`,
        rights: "facts-only",
        attribution: "한국부동산원",
      });

      const listStr = items.map((i) => `${i.label} ${i.kind} ${i.val.toFixed(2)}%`).join(" · ");
      // 동일 계열(seriesCode 일치) 내에서만 격차 계산 (중대형 vs 소규모 이종 분모 혼합 금지)
      let gapNote = "";
      for (const sc of ["RONE_OFFICE_VACANCY", "RONE_RETAIL_VACANCY", "RONE_SMALL_RETAIL_VACANCY"] as const) {
        const sameSeries = items.filter((i) => i.seriesCode === sc && i.label !== "서울 전체" && i.label !== "경기 전체");
        if (sameSeries.length >= 2) {
          const sortedByVal = [...sameSeries].sort((a, b) => b.val - a.val);
          const hi = sortedByVal[0]!;
          const lo = sortedByVal[sortedByVal.length - 1]!;
          const diff = hi.val - lo.val;
          if (diff >= 1.0) {
            gapNote = ` 동일 계열(${SERIES_TYPE_KO[sc]}) 내 ${hi.label}(${hi.val.toFixed(2)}%)과 ${lo.label}(${lo.val.toFixed(2)}%)의 공실률 격차는 ${diff.toFixed(2)}%p입니다.`;
            break;
          }
        }
      }

      facts.push({
        id: `fact-anchor-rone-${targetNorm}`,
        sourceIds: [roneSourceId],
        eventId: `ev-anchor-rone-${targetNorm}-${periodLabel.replace(/\s+/g, "")}`,
        region: targetNorm,
        place: regionLabel,
        asset: "regional_anchor_rone",
        stage: "observation",
        structure: "lease",
        metric: `${regionLabel} ${statPeriod.naturalPeriodKo} 한국부동산원 R-ONE 분기 통계 비교 상권 공실률: ${listStr}.${gapNote}`,
        denominator: "한국부동산원 표본 상권 동일 자산유형 공실률(%) 기준",
        sample: { kind: "series" },
        status: "final",
        eventAt: statPeriod.periodAsOfIso,
        firstPublicAt: statPeriod.periodAsOfIso,
        asOf: statPeriod.naturalPeriodKo,
        cause: null,
        comparisonMode: "context",
      });
    }
  }

  // ── Anchor C: BOK 일별 국고채 3년 + 기업대출금리(기준월 명시) + 기준금리(기준월 명시) ──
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
    const ktbDate = latestKtb ? String(latestKtb.period_label ?? "").slice(0, 10) : cutoffYmd;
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
      locator: `국고채(3년) ${ktbDate}${latestLoan ? ` · 기업대출(${latestLoan.ym})` : ""}${latestBase ? ` · 기준금리(${latestBase.ym})` : ""}`,
      snapshotHash: `${finSourceId}:${ktbVal ?? "na"}:${latestLoan?.val ?? "na"}`,
      rights: "facts-only",
      attribution: "한국은행",
    });

    const parts: string[] = [];
    if (ktbVal !== null) {
      parts.push(
        `국고채 3년물(${ktbDate}) 연 ${ktbVal.toFixed(3)}%${ktbDeltaBp !== null ? `(전일 대비 ${ktbDeltaBp >= 0 ? "+" : ""}${ktbDeltaBp.toFixed(1)}bp)` : ""}`,
      );
    }
    if (latestLoan) {
      parts.push(`예금은행 기업 신규대출 평균금리(${latestLoan.ym} 집계) 연 ${latestLoan.val.toFixed(2)}%`);
    }
    if (latestBase) {
      parts.push(`한국은행 기준금리(${latestBase.ym} 기준) 연 ${latestBase.val.toFixed(2)}%`);
    }
    const myMoneyPart = input.myMoneyImpact ? ` ${input.myMoneyImpact.summaryLine}` : "";

    facts.push({
      id: `fact-anchor-fin-${targetNorm}`,
      sourceIds: [finSourceId],
      eventId: `ev-anchor-fin-${targetNorm}-${ktbDate}`,
      region: "all", // 전국 공통 금리 맥락(권역 단독 사실로 오인 방지)
      place: "전국",
      asset: "regional_anchor_finance",
      stage: "observation",
      structure: "financing",
      metric: `전국 조달금리 기준: ${parts.join(", ")}.${myMoneyPart}`,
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
