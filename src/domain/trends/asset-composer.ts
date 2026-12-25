/**
 * @file src/domain/trends/asset-composer.ts
 * @description 시장동향(`TrendAnalysisDetail`) -> 4대 작업실 즉시 활용 에셋 변환기.
 *
 * - 뉴스레터 v11.5 완전 카드 (`AxiosUnitIssue` with `v115` 뷰모델)
 * - 자연어 브로커 현장 코멘트 (시스템 괄호 출처 태그 제거)
 * - 1클릭 카카오톡 3줄 PB 시황 브리프 (`pbKakaoBrief`, 블라인드 안전)
 * - 순수·결정적(Pure/Deterministic): 네트워크 호출 없음.
 */

import type { AxiosUnitIssue } from "@/domain/magazine/types";
import type { KpiTone, SourceRefLink } from "@/domain/magazine/v11/types";
import type { TrendAnalysisDetail } from "./types";

function mapToneToV115(tone: "positive" | "negative" | "neutral" | "warn"): KpiTone {
  if (tone === "positive") return "green";
  if (tone === "negative" || tone === "warn") return "red";
  return "neutral";
}

function resolveAgencyAndUrl(topicKey: TrendAnalysisDetail["topicKey"]): {
  publisher: string;
  url: string;
  datasetTitle: string;
} {
  if (topicKey === "bok_rates") {
    return {
      publisher: "한국은행 ECOS",
      url: "https://ecos.bok.or.kr/",
      datasetTitle: "한국은행 경제통계시스템 금리 통계",
    };
  }
  if (topicKey === "vacancy_compare" || topicKey === "rent_index") {
    return {
      publisher: "한국부동산원 R-ONE",
      url: "https://www.reb.or.kr/r-one/",
      datasetTitle: "상업용부동산 임대동향조사",
    };
  }
  return {
    publisher: "국토교통부 실거래가",
    url: "https://rt.molit.go.kr/",
    datasetTitle: "상업·업무용 부동산 실거래가 공개시스템",
  };
}

function formatReadablePeriod(periodLabel: string, asOf: string): string {
  const cleanPeriod = String(periodLabel ?? "").trim();
  if (cleanPeriod && cleanPeriod !== "집계 대기") return cleanPeriod;
  const ymd = String(asOf ?? "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return `${ymd.slice(0, 4)}년 ${Number(ymd.slice(5, 7))}월`;
  }
  return "최신";
}

export function buildNaturalTrendCitation(detail: TrendAnalysisDetail): string {
  const agency = resolveAgencyAndUrl(detail.topicKey).publisher;
  const period = formatReadablePeriod(detail.periodLabel, detail.asOf);
  return `${agency} ${period} 기준`;
}

/**
 * 뉴스레터 브리핑 하단·현장 메모에 바로 붙일 수 있는 자연어 1~2문장 코멘트.
 * 보기 흉한 `(기준: ... · 공공 실거래/시장 DB)` 시스템 괄호를 쓰지 않는다.
 */
export function composeTrendBrokerComment(detail: TrendAnalysisDetail): string {
  const citation = buildNaturalTrendCitation(detail);
  const fact = detail.previews.magazine.buyer.factLine.trim();
  const action = detail.previews.magazine.buyer.actionLine.trim();
  const body = fact.includes(citation.split(" ")[0]!) ? fact : `${citation} ${fact}`;
  return action ? `${body} ${action}` : body;
}

/**
 * 뉴스레터 v11.5 렌더러가 즉시 카드 1장으로 그릴 수 있는 완전한 `AxiosUnitIssue`.
 * 기존 리드 뉴스 카드 #0을 훼손하지 않고 별도 데이터 카드로 삽입·교체할 때 사용한다.
 */
export function composeTrendV115Card(detail: TrendAnalysisDetail): AxiosUnitIssue {
  const agency = resolveAgencyAndUrl(detail.topicKey);
  const publishedAtYmd = String(detail.asOf ?? "").slice(0, 10) || "2026-12-24";
  const kpiItems = detail.kpis.slice(0, 3).map((kpi) => {
    const compactText = kpi.deltaText
      ? `${kpi.label} ${kpi.value} (${kpi.deltaText.slice(0, 24)})`
      : `${kpi.label} ${kpi.value}`;
    return {
      text: compactText,
      tone: mapToneToV115(kpi.tone),
    };
  });

  if (kpiItems.length === 1) {
    kpiItems.push({
      text: `${agency.publisher} ${formatReadablePeriod(detail.periodLabel, detail.asOf)}`,
      tone: "blue",
    });
  }

  const chunk1 = detail.headline.length <= 24 ? detail.headline : `${detail.regionLabel} ${detail.topicLabel}`;
  const chunk2 =
    detail.headline.length <= 24
      ? `${detail.periodLabel} · ${detail.kpis[0]?.value ?? ""}`.trim()
      : detail.headline;

  const zoneABody = [
    detail.previews.magazine.buyer.factLine.trim(),
    detail.explanationBody.trim(),
  ]
    .filter(Boolean)
    .join(" ");

  const zoneBPoint = detail.previews.magazine.buyer.actionLine.trim() ||
    "유사 규모 실거래·공실·조달금리 조건을 개별 매물 실사와 대조해 보세요.";

  const sourceRefs: SourceRefLink[] = [
    {
      code: "S01",
      publisher: agency.publisher,
      publishedAtYmd,
      title: agency.datasetTitle,
      url: agency.url,
      rights: "facts-only",
    },
  ];

  const memoTone: AxiosUnitIssue["memoTone"] =
    detail.topicKey === "bok_rates"
      ? "amber"
      : detail.topicKey === "vacancy_compare"
        ? "mint"
        : "sky";

  return {
    id: `trend-${detail.topicKey}-${detail.regionKey}`,
    eventClusterId: `trend:${detail.regionKey}:${detail.topicKey}`,
    title: detail.headline,
    subtitle: kpiItems.map((k) => k.text).join(" · "),
    brief: `${zoneABody} ${zoneBPoint}`.trim(),
    canonicalBody: zoneABody,
    memoTone,
    channel: detail.previews.magazine.channel,
    sources: [`${agency.publisher} (${publishedAtYmd})`],
    url: agency.url,
    publishedAtYmd,
    v115: {
      headlineChunks: [chunk1, chunk2].filter(Boolean),
      kpiItems,
      zoneABody,
      zoneBPoint,
      pointLabel: "매수 포인트",
      sourceRefs,
    },
  };
}

function isUsableDetail(detail: TrendAnalysisDetail): boolean {
  if (detail.synthetic) return false;
  if (
    detail.availabilityState === "no_data" ||
    detail.availabilityState === "delayed" ||
    detail.availabilityState === "withheld"
  ) {
    return false;
  }
  const primary = String(detail.kpis[0]?.value ?? "").trim();
  if (/^(?:0원|산출\s*보류|신고\s*집계\s*중|자료\s*없음|수신\s*대기|수집\s*지연)/.test(primary)) {
    return false;
  }
  return true;
}

/**
 * 카카오톡 1클릭 복붙용 3줄 PB 시장 시황 브리프 (지번·연락처·PII 0건, 3/3 한국 CRE 합의 표준 v1.0).
 * - 절대 '1)'을 빠뜨리고 '2)'부터 시작하지 않는다(렌더링 직전 순차 번호 부여).
 * - 확정 30일 거래 0건(no_data) 권역에서는 확정 지표(공실·금리)를 먼저 두고 거래 없음은 한 줄로 정직하게 적는다.
 * - '평당가 1.4억/평' 중복 단위를 금지하고 대지/연면적 분모와 건수·금액 증감을 함께 밝힌다.
 */
export function composePbKakaoBrief(
  regionLabel: string,
  details: readonly TrendAnalysisDetail[],
): string {
  const usable = details.filter(isUsableDetail);
  const findUsable = (key: TrendAnalysisDetail["topicKey"]) =>
    usable.find((d) => d.topicKey === key);
  const findRaw = (key: TrendAnalysisDetail["topicKey"]) =>
    details.find((d) => d.topicKey === key);

  const txRaw = findRaw("tx_concentration");
  const tx = findUsable("tx_concentration");
  const py = findUsable("price_per_pyeong");
  const rate = findUsable("bok_rates");
  const vac = findUsable("vacancy_compare");

  const isConfirmedZeroTx =
    !tx &&
    txRaw &&
    !txRaw.synthetic &&
    txRaw.availabilityState === "no_data";

  const formatVacancyBody = (v: TrendAnalysisDetail): string => {
    const kpi1 = v.kpis[0];
    const kpi2 = v.kpis[1];
    const rawLbl = String(kpi1?.label ?? "");
    const assetMetric = rawLbl.includes("오피스")
      ? "오피스 공실률"
      : rawLbl.includes("소규모 상가")
        ? "소규모 상가 공실률"
        : rawLbl.includes("중대형 상가")
          ? "중대형 상가 공실률"
          : "공실률";
    return `${v.periodLabel} ${assetMetric} ${kpi1?.value ?? ""}${kpi1?.deltaText ? ` (${kpi1.deltaText})` : ""}${kpi2 && kpi2.label.includes("임대") ? ` · ${kpi2.label} ${kpi2.value}` : ""}`.trim();
  };

  const formatRateBody = (r: TrendAnalysisDetail): string => {
    const kpi1 = r.kpis[0];
    const kpi2 = r.kpis[1];
    const monthPrefix = r.periodLabel && r.periodLabel !== "집계 대기" ? `${r.periodLabel} ` : "";
    return `${monthPrefix}${kpi1?.label ?? "기업 신규 대출금리"} ${kpi1?.value ?? ""}${kpi2 ? ` · ${kpi2.label} ${kpi2.value}` : ""}`.trim();
  };

  const unnumberedLines: string[] = [];
  let leadSummaryLine = "";

  if (isConfirmedZeroTx) {
    // 무거래 권역(Claude·ChatGPT 2/3 합의 + 순차 재번호): 확정 공실 → 금리 → 확정 30일 거래 없음
    if (vac) {
      unnumberedLines.push(`[공실·임대] ${formatVacancyBody(vac)}`);
    }
    if (rate) {
      unnumberedLines.push(`[금리·자금] ${formatRateBody(rate)}`);
    }
    const prevHint =
      txRaw.kpis[0]?.deltaText &&
      /직전/.test(txRaw.kpis[0].deltaText) &&
      !/0건\s*·/.test(txRaw.kpis[0].deltaText)
        ? ` · ${txRaw.kpis[0].deltaText}`
        : "";
    unnumberedLines.push(
      `[거래] ${txRaw.periodLabel} 동안 집계된 통건물 거래 없음 (최근 30일 계약분은 법정 신고 기한 시차 미반영${prevHint})`,
    );
  } else {
    if (tx || py) {
      const parts: string[] = [];
      if (tx) {
        const amtVal = tx.kpis[0]?.value ?? "";
        const amtDeltaMatch = String(tx.kpis[0]?.deltaText ?? "").match(/\(([+-][\d,]+(?:억|만)\s*원)\)/);
        const cntVal = tx.kpis[1]?.value ?? "";
        const cntDeltaMatch = String(tx.kpis[1]?.deltaText ?? "").match(/대비\s*([+-]\d+건)/);
        const deltaChips = [
          amtDeltaMatch ? `직전 대비 ${amtDeltaMatch[1]}` : "",
          cntDeltaMatch ? `건수 ${cntDeltaMatch[1]}` : cntVal ? `${cntVal}` : "",
        ].filter(Boolean);
        parts.push(
          `${tx.periodLabel} 통건물 거래액 ${amtVal}${deltaChips.length > 0 ? `(${deltaChips.join(", ")})` : ""}`,
        );
        if (amtDeltaMatch && cntDeltaMatch) {
          const amtNeg = amtDeltaMatch[1].startsWith("-");
          const cntPos = cntDeltaMatch[1].startsWith("+") && cntDeltaMatch[1] !== "+0건";
          if (amtNeg && cntPos) {
            leadSummaryLine =
              "대형 거래 기저효과로 총액은 줄었으나 거래 건수는 소폭 늘며 체결이 이어졌습니다.";
          }
        }
      }
      if (py) {
        const pyLblRaw = String(py.kpis[0]?.label ?? "");
        const basisNoun = pyLblRaw.includes("대지") ? "대지 평당가" : "연면적 평당가";
        const cleanVal = String(py.kpis[0]?.value ?? "").trim();
        parts.push(`${basisNoun} ${cleanVal}`);
      }
      unnumberedLines.push(`[거래·가격] ${parts.join(" · ")}`);
    }
    if (rate) {
      unnumberedLines.push(`[금리·자금] ${formatRateBody(rate)}`);
    }
    if (vac) {
      unnumberedLines.push(`[공실·임대] ${formatVacancyBody(vac)}`);
    }
  }

  if (unnumberedLines.length === 0) {
    return `[${regionLabel} 상업용 빌딩 시황] 현재 공식 원천 데이터 집계 대기 중입니다. 확정 수치 수신 후 안내드리겠습니다.`;
  }

  const numberedLines = unnumberedLines.map((line, idx) => `${idx + 1}) ${line}`);

  return [
    `[${regionLabel} 상업용 빌딩 핵심 시황]`,
    ...(leadSummaryLine ? [leadSummaryLine] : []),
    ...numberedLines,
    `※ 출처: 국토교통부 실거래가·한국은행 ECOS·한국부동산원 R-ONE (개별 매물 조건에 따라 상이)`,
  ].join("\n");
}
