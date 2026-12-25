/**
 * @file src/domain/magazine/v11/story-atoms.ts
 * @description 데이터 저널리즘 스토리 아톰(`StoryAtomV12`) 합성기 (3-LLM 화이트박스 감사 3/3 합의 UP-04/UP-05/UP-07).
 *
 * 원칙 (헌법 §3·§4·§5 준수):
 *  - 언론 기사가 부족한 권역에서도 억지 거시 금리 복붙 대신, 검증된 1차 공공 데이터에서
 *    '보도할 가치가 있는 구체적 격차·변화·코어 거래 사건'만 스토리 카드로 승격한다.
 *  1) `story_atom_rone_spread`: 동일 분기·동일 계열(`RONE_*_VACANCY`) 내 세부 상권 공실률 격차가 `>= 5.0%p`인 경우
 *     (예: 마포 신촌·이대 22.35% vs 망원역 2.27% -> 20.08%p 격차; 강남 청담 vs 테헤란로; 송파 잠실 vs 천호)
 *  2) `story_atom_tx_core`: 확정 30일(`settled_30d`, D-60~D-31) 내 `30억~300억 원` 코어 통건물 실거래가 확인된 경우
 *     (2,615억·2,305억 등 초고액 랜드마크 제외, 최근 30일 잠정 거래는 단독 리드로 올리지 않음)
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
import type { FactV11, SourceV11 } from "./types";

const VACANCY_SERIES_META: ReadonlyArray<{
  code: "RONE_RETAIL_VACANCY" | "RONE_OFFICE_VACANCY" | "RONE_SMALL_RETAIL_VACANCY";
  labelKo: string;
}> = [
  { code: "RONE_OFFICE_VACANCY", labelKo: "오피스 공실률" },
  { code: "RONE_RETAIL_VACANCY", labelKo: "중대형 상가 공실률" },
  { code: "RONE_SMALL_RETAIL_VACANCY", labelKo: "소규모 상가 공실률" },
];

const CORE_MIN_KRW = 3_000_000_000; // 30억 원
const CORE_MAX_KRW = 30_000_000_000; // 300억 원
const MIN_VACANCY_SPREAD_PP = 5.0;

function toKstYmd(iso: string): string {
  const ms = Date.parse(iso);
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safe + 9 * 3_600_000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function buildRegionalDataStoryAtoms(input: {
  regionKey: string;
  cutoffIso: string;
  txRows: readonly RawTransactionRow[];
  macroRows: readonly RawMacroRow[];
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

  // ── 1) R-ONE 동질 계열 세부 상권 공실 격차 스토리 아톰 (격차 >= 5.0%p) ──
  const subKeys = RONE_SUBMARKET_KEYS_SSOT[lookupCanon] ?? [];
  if (subKeys.length >= 2) {
    let bestSpread: {
      seriesCode: string;
      seriesLabel: string;
      periodRaw: string;
      hiKey: string;
      hiLabel: string;
      hiVal: number;
      loKey: string;
      loLabel: string;
      loVal: number;
      diffPp: number;
    } | null = null;

    for (const meta of VACANCY_SERIES_META) {
      const latestBySub = new Map<string, { period: string; val: number }>();
      for (const m of input.macroRows) {
        if (String(m.provider ?? "") !== "reb_rone" || m.series_code !== meta.code) continue;
        const rk = String(m.region_key ?? "");
        if (!subKeys.includes(rk) || rk === "seoul" || rk === "gyeonggi" || rk === "national") continue;
        const val = Number(m.value);
        if (!isValidPositiveRoneVacancy(meta.code, val)) continue;
        const period = String(m.period_label ?? "").trim();
        const prev = latestBySub.get(rk);
        if (!prev || period.localeCompare(prev.period) > 0) {
          latestBySub.set(rk, { period, val });
        }
      }
      if (latestBySub.size < 2) continue;
      // 동일 분기끼리만 비교 (이종 분기 혼합 금지)
      const entries = [...latestBySub.entries()];
      const topQuarter = entries.map(([, v]) => v.period).sort().reverse()[0]!;
      const sameQuarter = entries.filter(([, v]) => v.period === topQuarter);
      if (sameQuarter.length < 2) continue;

      sameQuarter.sort((a, b) => b[1].val - a[1].val);
      const hi = sameQuarter[0]!;
      const lo = sameQuarter[sameQuarter.length - 1]!;
      const diffPp = Number((hi[1].val - lo[1].val).toFixed(2));
      if (diffPp >= MIN_VACANCY_SPREAD_PP && (!bestSpread || diffPp > bestSpread.diffPp)) {
        bestSpread = {
          seriesCode: meta.code,
          seriesLabel: meta.labelKo,
          periodRaw: topQuarter,
          hiKey: hi[0],
          hiLabel: RONE_REGION_KO_LABEL_SSOT[hi[0]] ?? hi[0],
          hiVal: hi[1].val,
          loKey: lo[0],
          loLabel: RONE_REGION_KO_LABEL_SSOT[lo[0]] ?? lo[0],
          loVal: lo[1].val,
          diffPp,
        };
      }
    }

    if (bestSpread) {
      const statPeriod = resolveCanonicalStatPeriodMeta(bestSpread.periodRaw, input.cutoffIso);
      const sid = `src-story-rone-spread-${targetNorm}-${bestSpread.seriesCode}`;
      sources.push({
        id: sid,
        url: "https://www.reb.or.kr/r-one/",
        publisher: `한국부동산원 R-ONE (${statPeriod.naturalPeriodKo} 기준)`,
        publishedAt: statPeriod.periodAsOfIso,
        fetchedAt: input.cutoffIso,
        locator: `${regionLabel} ${bestSpread.seriesLabel} 세부 상권 비교 (${statPeriod.naturalPeriodKo})`,
        snapshotHash: `${sid}:${bestSpread.periodRaw}:${bestSpread.hiVal}:${bestSpread.loVal}`,
        rights: "facts-only",
        attribution: "한국부동산원",
      });

      facts.push({
        id: `fact-story-rone-spread-${targetNorm}`,
        sourceIds: [sid],
        eventId: `ev-story-rone-spread-${targetNorm}-${bestSpread.seriesCode}-${bestSpread.periodRaw.replace(/\s+/g, "")}`,
        region: targetNorm,
        place: `${bestSpread.hiLabel}·${bestSpread.loLabel}`,
        asset: "story_atom_rone_spread",
        stage: "observation",
        structure: "lease",
        metric: `${statPeriod.naturalPeriodKo} 한국부동산원 R-ONE ${bestSpread.seriesLabel} 조사에서 같은 ${regionLabel} 안에서도 ${bestSpread.hiLabel}은 ${bestSpread.hiVal.toFixed(2)}%, ${bestSpread.loLabel}은 ${bestSpread.loVal.toFixed(2)}%로 ${bestSpread.diffPp.toFixed(2)}%p 격차가 확인됐습니다.`,
        denominator: `한국부동산원 ${statPeriod.naturalPeriodKo} 동일 계열(${bestSpread.seriesLabel}) 표본 상권 기준`,
        sample: { kind: "series" },
        status: "final",
        eventAt: statPeriod.periodAsOfIso,
        firstPublicAt: statPeriod.periodAsOfIso,
        asOf: statPeriod.naturalPeriodKo,
        cause: null,
        comparisonMode: "lead",
      });
    }
  }

  // ── 2) 확정 30일(settled_30d) 내 30억~300억 코어 통건물 주목 실거래 스토리 아톰 ──
  const cutoffYmd = toKstYmd(input.cutoffIso);
  const settledStartYmd = shiftYmd(cutoffYmd, -60);
  const settledEndYmd = shiftYmd(cutoffYmd, -31);

  const settledCoreTx = input.txRows.filter((tx) => {
    if (tx.cdeal_type === "O" || (tx.cdeal_type && String(tx.cdeal_type).trim() !== "")) return false;
    if (tx.share_dealing_type && /지분/.test(String(tx.share_dealing_type))) return false;
    if (/집합|구분|오피스텔|아파트/.test(`${tx.usage_type ?? ""} ${tx.building_type ?? ""}`)) return false;
    const price = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(price) || price < CORE_MIN_KRW || price > CORE_MAX_KRW) return false;
    const d = String(tx.transaction_date ?? "").slice(0, 10);
    if (d < settledStartYmd || d > settledEndYmd) return false;
    if (targetNorm === "all") return true;
    const resolvedSigungu = resolveTxSigunguCode({
      sigungu_code: tx.sigungu_code,
      district: tx.district,
    });
    return resolveDistrictRegionKey(tx.district, resolvedSigungu || tx.sigungu_code, "other") === targetNorm;
  });

  if (settledCoreTx.length > 0) {
    const withLand = settledCoreTx
      .map((tx) => {
        const won = BigInt(Math.round(Number(tx.transaction_price ?? 0)));
        const landSqm = Number(tx.land_area ?? 0);
        const wpp = Number.isFinite(landSqm) && landSqm > 10 ? wonPerPyFromSqm(won, landSqm) : null;
        return { tx, won, landSqm, wpp };
      })
      .sort((a, b) => {
        if (a.wpp !== null && b.wpp !== null && a.wpp !== b.wpp) {
          return b.wpp > a.wpp ? 1 : -1;
        }
        return b.won > a.won ? 1 : -1;
      });

    const pick = withLand[0]!;
    const txDate = String(pick.tx.transaction_date ?? settledEndYmd).slice(0, 10);
    const sid = `src-story-tx-core-${targetNorm}-${txDate}`;
    sources.push({
      id: sid,
      url: "https://rt.molit.go.kr/",
      publisher: "국토교통부 실거래가 공개시스템 (확정 30일 기준)",
      publishedAt: `${txDate}T00:00:00.000Z`,
      fetchedAt: input.cutoffIso,
      locator: `${regionLabel} 30억~300억 확정 통건물 실거래 (${settledStartYmd}~${settledEndYmd})`,
      snapshotHash: `${sid}:${settledCoreTx.length}:${pick.won.toString()}`,
      rights: "facts-only",
      attribution: "국토교통부",
    });

    const allWpp = withLand
      .map((x) => x.wpp)
      .filter((w): w is bigint => w !== null)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const cohortStat =
      allWpp.length === 0
        ? `확정 30일 코어 거래 ${settledCoreTx.length}건`
        : allWpp.length === 1
          ? `단일 1건 대지 평당 ${formatKoreanWonShort(allWpp[0]!)}`
          : allWpp.length < 5
            ? `${allWpp.length}건 대지 평당 범위 ${formatKoreanWonShort(allWpp[0]!)}~${formatKoreanWonShort(allWpp[allWpp.length - 1]!)}`
            : `표본 ${allWpp.length}건 대지 평당 중앙값 ${formatKoreanWonShort(allWpp[Math.floor(allWpp.length / 2)]!)}`;

    const landPart =
      pick.landSqm > 10
        ? `(대지 ${Math.round(pick.landSqm / 3.305785)}평${pick.wpp ? `, 평당 ${formatKoreanWonShort(pick.wpp)}` : ""})`
        : "";

    facts.push({
      id: `fact-story-tx-core-${targetNorm}`,
      sourceIds: [sid],
      eventId: `ev-story-tx-core-${targetNorm}-${settledEndYmd}`,
      region: targetNorm,
      place: String(pick.tx.dong ?? regionLabel).trim(),
      asset: "regional_anchor_tx_core",
      stage: "contract",
      structure: "assetDeal",
      metric: `${regionLabel} 확정 30일(${settledStartYmd}~${settledEndYmd}) 30억~300억 통건물 실거래에서 ${pick.tx.district ?? ""} ${pick.tx.dong ?? ""} ${pick.tx.usage_type ?? "통건물"}이 ${formatKoreanWonShort(pick.won)}${landPart}에 체결됐습니다(${cohortStat}).`,
      denominator: "국토교통부 확정 30일(계약 후 30일 경과) 30억~300억 통건물 대지면적 기준",
      sample:
        settledCoreTx.length === 1
          ? { kind: "case", n: 1, row: String(pick.tx.id ?? "tx") }
          : {
              kind: "cases",
              n: settledCoreTx.length,
              rows: settledCoreTx.map((r, i) => String(r.id ?? `tx-${i}`)),
              cohort: `${regionLabel} 30억~300억 통건물`,
            },
      status: "final",
      eventAt: `${txDate}T00:00:00.000Z`,
      firstPublicAt: `${txDate}T00:00:00.000Z`,
      asOf: `${settledStartYmd}~${settledEndYmd}`,
      amountKrw: pick.won.toString(),
      cause: null,
      // R6 K6: 단일 실거래 CSV 행은 전광판 및 관련 기사의 비교 근거로만 사용하며 독립 스토리 카드 승격을 금지한다.
      comparisonMode: "context",
    });
  }

  return { sources, facts };
}
