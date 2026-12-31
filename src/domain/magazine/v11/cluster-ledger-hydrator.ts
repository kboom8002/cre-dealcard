/**
 * @file src/domain/magazine/v11/cluster-ledger-hydrator.ts
 * @description V-CR-04 다매체 뉴스 클러스터 × 크리딜 1차 공공 원장(법정동 국토부 확정 실거래 · 상권 R-ONE 공실률 · 한은 기업대출금리 수지 역산) 카드 단위 교차 해부기.
 *
 * 저작권 및 도메인 헌법 원칙:
 *  - 기자의 해설 문장을 복제하는 대신, 클러스터가 가리키는 특정 법정동·자치구·상권의
 *    크리딜 자체 1차 공공 원장 및 결정론 금융 엔진 수치를 카드별 `FactV11`로 결합한다.
 *  - 헌법 §3: 표본 `n < 5`는 절대 중앙값이라 쓰지 않고 `단일 사례`(1건) 또는 `범위 A~B/평(n건)`으로만 표기한다.
 *  - 헌법 §4: 확정 창(`D-120 ~ D-31`, 30일 신고기한 경과 확정 거래)만 비교 기준선으로 쓰며, `D-29 ~ D-0` 잠정 거래를 섞지 않는다.
 *  - 헌법 §5: 원장 표본이 0건이면 억지 추정치 없이 해당 슬롯을 생략한다(`syntheticFallbackAllowed: false`).
 */

import { resolveCanonicalStatPeriodMeta } from "@/domain/editorial";
import {
  CANONICAL_REGION_DISPLAY_LABEL,
  RONE_REGION_KO_LABEL_SSOT,
  RONE_SUBMARKET_KEYS_SSOT,
  isValidPositiveRoneVacancy,
  type CanonicalCreRegionKey,
} from "@/domain/market/region-keys";
import {
  formatKoreanWonShort,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  type RawMacroRow,
  type RawTransactionRow,
} from "./fact-pack-builder";
import { wonPerPyFromSqm } from "./math-and-slots";
import { computeMyMoneyImpact } from "./my-money-calculator";
import type { FactV11, SourceV11 } from "./types";

export interface HydrateClusterWithLedgersInput {
  clusterId: string;
  regionKey: string;
  cutoffIso: string;
  textHint: string;
  txRows: readonly RawTransactionRow[];
  macroRows: readonly RawMacroRow[];
  corpLoanRatePct?: number | null;
}

export interface HydrateClusterWithLedgersResult {
  sources: SourceV11[];
  facts: FactV11[];
  matchedDong: string | null;
  matchedDistrict: string | null;
  summaryBlock: string;
}

const DONG_HINT_RE =
  /\b(역삼동|청담동|신사동|논현동|삼성동|대치동|압구정동|도곡동|수서동|서초동|반포동|잠원동|양재동|방배동|성수동\d가|성수동|구의동|자양동|화양동|왕십리동|옥수동|여의도동|당산동\d*가|당산동|문래동\d*가|문래동|양평동\d*가|양평동|영등포동|서교동|연남동|합정동|망원동|상수동|동교동|공덕동|상암동|대흥동|한남동|이태원동|을지로\d*가|명동\d*가|충무로\d*가|서소문동|회현동|관철동|종로\d*가|잠실동|문정동|방이동|가락동|석촌동|신천동|풍납동|천호동|길동|고덕동|정자동|서현동|수내동|삼평동|백현동|야탑동|궁내동|마곡동|가양동|발산동|등촌동|가산동|구로동|신도림동|독산동|봉천동|신림동|사당동|흑석동|노량진동|신촌동|창천동|성북동|돈암동|상계동|중계동|청량리동|제기동|송도동|청라동)\b/;

const STATION_OR_AREA_TO_DONG: ReadonlyArray<{ re: RegExp; dong: string; district: string }> = [
  { re: /고속터미널역?|반포/, dong: "반포동", district: "서초구" },
  { re: /수서역(?:세권)?|수서/, dong: "수서동", district: "강남구" },
  { re: /청담|도산대로/, dong: "청담동", district: "강남구" },
  { re: /테헤란로|역삼|강남역/, dong: "역삼동", district: "강남구" },
  { re: /신사역?|가로수길/, dong: "신사동", district: "강남구" },
  { re: /삼성역?|코엑스/, dong: "삼성동", district: "강남구" },
  { re: /성수|서울숲|뚝섬|연무장길/, dong: "성수동", district: "성동구" },
  { re: /홍대|서교/, dong: "서교동", district: "마포구" },
  { re: /연남/, dong: "연남동", district: "마포구" },
  { re: /망원/, dong: "망원동", district: "마포구" },
  { re: /합정/, dong: "합정동", district: "마포구" },
  { re: /한남/, dong: "한남동", district: "용산구" },
  { re: /여의도/, dong: "여의도동", district: "영등포구" },
  { re: /당산/, dong: "당산동", district: "영등포구" },
  { re: /문래/, dong: "문래동", district: "영등포구" },
  { re: /잠실/, dong: "잠실동", district: "송파구" },
  { re: /문정/, dong: "문정동", district: "송파구" },
  { re: /방이|송리단길/, dong: "방이동", district: "송파구" },
  { re: /판교|삼평/, dong: "삼평동", district: "분당구" },
  { re: /정자/, dong: "정자동", district: "분당구" },
  { re: /서현/, dong: "서현동", district: "분당구" },
  { re: /마곡/, dong: "마곡동", district: "강서구" },
  { re: /가산디지털|가산/, dong: "가산동", district: "금천구" },
  { re: /구로디지털|구로/, dong: "구로동", district: "구로구" },
  { re: /송도/, dong: "송도동", district: "연수구" },
];

const EXTERNAL_CITY_HINT_RE =
  /(?:인천|부산|대구|대전|광주광역시|울산|세종|제주|수원|용인|화성|평택|고양|일산|파주|김포|광명|안양|부천|과천|하남|남양주|의정부|청주|천안|창원)/;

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

function extractTargetDongAndDistrict(text: string): { dong: string | null; district: string | null } {
  const directDong = text.match(DONG_HINT_RE)?.[1] ?? null;
  const directDist = text.match(/([가-힣]{2,4}구)/)?.[1] ?? null;
  if (directDong) {
    return { dong: directDong, district: directDist };
  }
  for (const entry of STATION_OR_AREA_TO_DONG) {
    if (entry.re.test(text)) {
      return { dong: entry.dong, district: directDist ?? entry.district };
    }
  }
  return { dong: null, district: directDist };
}

function formatUnitPriceDistribution(wons: readonly bigint[]): {
  label: string;
  sampleKind: "case" | "cases" | "median";
  representativeWon: bigint;
} | null {
  if (wons.length === 0) return null;
  const sorted = [...wons].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sorted.length === 1) {
    return {
      label: `단일 사례 ${formatKoreanWonShort(sorted[0]!)}/평(1건)`,
      sampleKind: "case",
      representativeWon: sorted[0]!,
    };
  }
  if (sorted.length < 5) {
    return {
      label: `범위 ${formatKoreanWonShort(sorted[0]!)}~${formatKoreanWonShort(sorted[sorted.length - 1]!)}/평(${sorted.length}건)`,
      sampleKind: "cases",
      representativeWon: sorted[Math.floor(sorted.length / 2)]!,
    };
  }
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid]!
      : (sorted[mid - 1]! + sorted[mid]!) / BigInt(2);
  return {
    label: `중앙값 ${formatKoreanWonShort(median)}/평(${sorted.length}건)`,
    sampleKind: "median",
    representativeWon: median,
  };
}

export function hydrateClusterWithPrimaryLedgers(
  input: HydrateClusterWithLedgersInput,
): HydrateClusterWithLedgersResult {
  const sources: SourceV11[] = [];
  const facts: FactV11[] = [];
  const summaryLines: string[] = [];

  const normRegion = normalizeV11RegionKey(input.regionKey);
  const cutoffYmd = toKstYmd(input.cutoffIso);
  // 헌법 §4: 계약 후 30일 신고 시차를 제외한 확정 구간(D-120 ~ D-31, 확정 90일)만 비교 원장으로 사용
  const settledEndYmd = shiftYmd(cutoffYmd, -31);
  const settledStartYmd = shiftYmd(cutoffYmd, -120);
  const settledStartIso = `${settledStartYmd}T00:00:00.000Z`;
  const settledEndIso = `${settledEndYmd}T00:00:00.000Z`;

  const { dong: targetDong, district: targetDistrict } = extractTargetDongAndDistrict(input.textHint);

  // PRED-06: 기사가 지목하는 실제 입지(예: 마곡·강서구)가 구독 권역(예: 분당·판교)과 다른 경우
  // 타 권역 실거래·공실률 원장을 기사 문단에 교차 접합(cross-region splicing)하지 않는다(헌법 §5).
  const articleRegionKey = targetDistrict
    ? resolveDistrictRegionKey(targetDistrict, undefined, "other")
    : null;
  const hasExternalCityHint =
    !targetDistrict &&
    !targetDong &&
    EXTERNAL_CITY_HINT_RE.test(input.textHint) &&
    normRegion !== "all";
  const BUNDANG_SELF_HINT_RE =
    /(?:분당|판교|성남|정자동|서현동|수내동|삼평동|백현동|야탑동|궁내동|미금|모란|야탑)/;
  const SEOUL_WIDE_OR_SUBMARKET_HINT_RE =
    /(?:서울시?|강남|서초|잠실|여의도|홍대|광화문|명동|성수|마포|용산|종로|을지로|영등포|송파|강동|마곡|가산|구로)/;
  const hasSeoulMismatchForBundang =
    normRegion === "bundang" &&
    !BUNDANG_SELF_HINT_RE.test(input.textHint) &&
    SEOUL_WIDE_OR_SUBMARKET_HINT_RE.test(input.textHint);
  const isCrossRegionArticle =
    normRegion !== "all" &&
    (hasExternalCityHint ||
      hasSeoulMismatchForBundang ||
      (articleRegionKey !== null && articleRegionKey !== normRegion));

  // ── 1) 국토교통부 확정 실거래 원장 (법정동 우선 → 기사 자치구 → 동일 권역일 때만 구독 권역 폴백) ──
  const validSettledTx = input.txRows.filter((tx) => {
    if (tx.cdeal_type === "O" || tx.share_dealing_type === "지분") return false;
    if (tx.usage_type === "집합" || tx.building_type === "집합") return false;
    if (tx.is_provisional === true) return false;
    const price = Number(tx.transaction_price ?? 0);
    if (!Number.isFinite(price) || price <= 0) return false;
    const ymd = String(tx.transaction_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
    return ymd >= settledStartYmd && ymd <= settledEndYmd;
  });

  const dongMatchedTx = targetDong
    ? validSettledTx.filter((tx) => {
        const txDong = String(tx.dong ?? "").trim();
        const baseTarget = targetDong.replace(/\d+가$/, "");
        return txDong === targetDong || (baseTarget.length >= 2 && txDong.startsWith(baseTarget));
      })
    : [];

  const districtMatchedTx =
    dongMatchedTx.length === 0 && targetDistrict
      ? validSettledTx.filter((tx) => String(tx.district ?? "").includes(targetDistrict))
      : [];

  const regionMatchedTx =
    dongMatchedTx.length > 0
      ? dongMatchedTx
      : districtMatchedTx.length > 0
        ? districtMatchedTx
        : isCrossRegionArticle
          ? []
          : validSettledTx.filter((tx) => {
              const rk = resolveDistrictRegionKey(tx.district, tx.sigungu_code, "other");
              return normRegion === "all" || rk === normRegion;
            });

  if (regionMatchedTx.length > 0) {
    const scopeLabel =
      dongMatchedTx.length > 0 && targetDong
        ? targetDong
        : targetDistrict ||
          CANONICAL_REGION_DISPLAY_LABEL[
            (normRegion === "all" || normRegion === "other" ? "seoul_all" : normRegion) as CanonicalCreRegionKey
          ] ||
          "해당 권역";

    const landUnitWons: bigint[] = [];
    const gfaUnitWons: bigint[] = [];
    for (const tx of regionMatchedTx) {
      const p = BigInt(Math.round(Number(tx.transaction_price ?? 0)));
      const landSqm = Number(tx.land_area ?? 0);
      const bldgSqm = Number(tx.building_area ?? 0);
      if (Number.isFinite(landSqm) && landSqm > 10) {
        landUnitWons.push(wonPerPyFromSqm(p, landSqm));
      }
      if (Number.isFinite(bldgSqm) && bldgSqm > 20) {
        gfaUnitWons.push(wonPerPyFromSqm(p, bldgSqm));
      }
    }

    const landDist = formatUnitPriceDistribution(landUnitWons);
    const gfaDist = formatUnitPriceDistribution(gfaUnitWons);
    const chosenDist = landDist ?? gfaDist;
    const basisKo = landDist ? "대지 평당가" : "연면적 평당가";
    const unitCode = landDist ? ("KRW/land-py" as const) : ("KRW/gfa-py" as const);

    if (chosenDist) {
      const sid = `src-molit-hyd-${input.clusterId}`.replace(/[^a-zA-Z0-9_-]/g, "_");
      sources.push({
        id: sid,
        url: "https://rt.molit.go.kr/",
        publisher: "국토교통부 실거래가 공개시스템 (확정 신고 집계)",
        publishedAt: settledEndIso,
        fetchedAt: input.cutoffIso,
        locator: `${scopeLabel} 확정 실거래 (${settledStartYmd}~${settledEndYmd})`,
        snapshotHash: `${sid}:${regionMatchedTx.length}:${chosenDist.representativeWon.toString()}`,
        rights: "facts-only",
        attribution: "국토교통부",
      });

      const txMetricText =
        `국토교통부 확정 실거래 원장(${settledStartYmd}~${settledEndYmd}) 기준 ${scopeLabel} 통건물 거래 ${regionMatchedTx.length}건, ` +
        `${basisKo} ${chosenDist.label}` +
        (landDist && gfaDist ? ` (연면적 평당가 ${gfaDist.label})` : "");

      const rowIds = regionMatchedTx.slice(0, 5).map((r, i) => String(r.id ?? `tx-${i}`));
      facts.push({
        id: `fact-hyd-tx-${input.clusterId}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
        sourceIds: [sid],
        eventId: `ev-hyd-tx-${input.clusterId}`,
        region: normRegion,
        place: scopeLabel,
        asset: "regional_anchor_tx",
        stage: "closed",
        structure: "assetDeal",
        metric: txMetricText,
        denominator: `${scopeLabel} 일반·통건물 확정 실거래 ${basisKo}`,
        sample:
          chosenDist.sampleKind === "case"
            ? { kind: "case", n: 1, row: rowIds[0]! }
            : {
                kind: chosenDist.sampleKind,
                n: regionMatchedTx.length,
                rows: rowIds,
                cohort: `${scopeLabel} 통건물 확정 실거래`,
              },
        status: "final",
        eventAt: settledEndIso,
        firstPublicAt: settledEndIso,
        asOf: settledEndIso,
        period: [settledStartIso, settledEndIso],
        quantity: {
          decimal: chosenDist.representativeWon.toString(),
          unit: unitCode,
        },
        comparisonMode: "context",
      });
      summaryLines.push(txMetricText);
    }
  }

  // ── 2) 한국부동산원 R-ONE 상권·권역 공식 공실률 원장 (타 권역 기사에는 구독 권역 공실률 접합 금지) ──
  const roneTargetRegion =
    isCrossRegionArticle && articleRegionKey && articleRegionKey !== "other"
      ? articleRegionKey
      : isCrossRegionArticle
        ? null
        : normRegion;
  const canonLookup: CanonicalCreRegionKey | null = !roneTargetRegion
    ? null
    : roneTargetRegion === "all" || roneTargetRegion === "other"
      ? "seoul_all"
      : (roneTargetRegion as CanonicalCreRegionKey);
  const allowedSubKeys = canonLookup
    ? new Set<string>([
        ...(RONE_SUBMARKET_KEYS_SSOT[canonLookup] ?? []),
        roneTargetRegion!,
        roneTargetRegion === "gbd" ? "gangnam" : "",
        roneTargetRegion === "cbd" ? "jongno" : "",
        roneTargetRegion === "ybd" ? "yeouido" : "",
        roneTargetRegion === "mapo" ? "hongdae" : "",
        roneTargetRegion === "songpa" ? "jamsil" : "",
        roneTargetRegion === "bundang" ? "bundang" : "",
      ].filter(Boolean))
    : new Set<string>();

  const matchingVacancy =
    canonLookup === null
      ? undefined
      : [...input.macroRows]
          .filter((m) => {
            if (String(m.provider ?? "") !== "reb_rone") return false;
            const code = String(m.series_code ?? "");
            if (
              code !== "RONE_OFFICE_VACANCY" &&
              code !== "RONE_RETAIL_VACANCY" &&
              code !== "RONE_SMALL_RETAIL_VACANCY"
            ) {
              return false;
            }
            const val = Number(m.value);
            if (!isValidPositiveRoneVacancy(code, val)) return false;
            const rk = String(m.region_key ?? "");
            return allowedSubKeys.has(rk) || roneTargetRegion === "all";
          })
          .sort((a, b) => String(b.period_label ?? "").localeCompare(String(a.period_label ?? "")))[0];

  if (matchingVacancy) {
    const val = Number(matchingVacancy.value);
    const code = String(matchingVacancy.series_code ?? "RONE_OFFICE_VACANCY");
    const rk = String(matchingVacancy.region_key ?? normRegion);
    const periodMeta = resolveCanonicalStatPeriodMeta(
      String(matchingVacancy.period_label ?? ""),
      input.cutoffIso,
    );
    const seriesKo =
      code === "RONE_OFFICE_VACANCY"
        ? "오피스 공실률"
        : code === "RONE_SMALL_RETAIL_VACANCY"
          ? "소규모 상가 공실률"
          : "중대형 상가 공실률";
    const subLabel = RONE_REGION_KO_LABEL_SSOT[rk] ?? rk;
    const sid = `src-rone-hyd-${input.clusterId}-${rk}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    sources.push({
      id: sid,
      url: "https://www.reb.or.kr/r-one/",
      publisher: `한국부동산원 R-ONE (${periodMeta.naturalPeriodKo} 기준)`,
      publishedAt: periodMeta.periodAsOfIso,
      fetchedAt: input.cutoffIso,
      locator: `${subLabel} ${seriesKo} (${periodMeta.naturalPeriodKo})`,
      snapshotHash: `${sid}:${val}`,
      rights: "facts-only",
      attribution: "한국부동산원",
    });

    const vacText = `한국부동산원 R-ONE(${periodMeta.naturalPeriodKo} 기준) ${subLabel} ${seriesKo} ${val.toFixed(2)}%`;
    facts.push({
      id: `fact-hyd-rone-${input.clusterId}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
      sourceIds: [sid],
      eventId: `ev-hyd-rone-${input.clusterId}`,
      region: normRegion,
      place: subLabel,
      asset: "regional_anchor_vacancy",
      stage: "observation",
      structure: "macro",
      metric: vacText,
      denominator: `${subLabel} 표본 임대동향조사 ${seriesKo}`,
      sample: { kind: "series" },
      status: "final",
      eventAt: periodMeta.periodAsOfIso,
      firstPublicAt: periodMeta.periodAsOfIso,
      asOf: periodMeta.periodAsOfIso,
      seriesId: code,
      quantity: { decimal: val.toFixed(2), unit: "pct" },
      comparisonMode: "context",
    });
    summaryLines.push(vacText);
  }

  // ── 3) 한국은행 기업대출금리 기반 자체 LTV 60% · RTI 1.5배 수지 역산 ──
  if (typeof input.corpLoanRatePct === "number" && Number.isFinite(input.corpLoanRatePct) && input.corpLoanRatePct > 0) {
    const money = computeMyMoneyImpact({
      annualRatePct: input.corpLoanRatePct,
      ltvRatio: 0.6,
      rtiTarget: 1.5,
    });
    const sid = `src-bok-hyd-${input.clusterId}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    sources.push({
      id: sid,
      url: "https://ecos.bok.or.kr/",
      publisher: "한국은행 경제통계시스템(ECOS) · 크리딜 수지 분석",
      publishedAt: input.cutoffIso,
      fetchedAt: input.cutoffIso,
      locator: `기업 신규 대출금리 연 ${input.corpLoanRatePct.toFixed(2)}% 기준 LTV 60% 수지 역산`,
      snapshotHash: `${sid}:${input.corpLoanRatePct.toFixed(2)}`,
      rights: "facts-only",
      attribution: "한국은행",
    });

    const finText =
      `한국은행 기업대출금리 연 ${input.corpLoanRatePct.toFixed(2)}% 적용 시 100억 원 매입(LTV 60%) 월 이자 ${money.per100EokMonthlyLabel}` +
      `(금리 0.50%p 상승 시 월 +${money.per100EokPlus50bpMonthlyDeltaLabel}, RTI 1.5배 충족 월 임대료 ${money.rti15MinMonthlyRentPer100EokLabel})`;

    facts.push({
      id: `fact-hyd-fin-${input.clusterId}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
      sourceIds: [sid],
      eventId: `ev-hyd-fin-${input.clusterId}`,
      region: normRegion,
      asset: "regional_anchor_finance",
      stage: "scenario",
      structure: "financing",
      metric: finText,
      denominator: "매입가 100억 원 · LTV 60% 시뮬레이션 기준",
      sample: { kind: "scenario" },
      status: "final",
      eventAt: input.cutoffIso,
      firstPublicAt: input.cutoffIso,
      asOf: input.cutoffIso,
      quantity: { decimal: input.corpLoanRatePct.toFixed(2), unit: "pct" },
      comparisonMode: "context",
    });
    summaryLines.push(finText);
  }

  return {
    sources,
    facts,
    matchedDong: dongMatchedTx.length > 0 ? targetDong : null,
    matchedDistrict: targetDistrict,
    summaryBlock: summaryLines.join(" | "),
  };
}
