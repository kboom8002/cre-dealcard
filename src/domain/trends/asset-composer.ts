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
 * 카카오톡 1클릭 복붙용 3줄 PB 시장 시황 브리프 (지번·연락처·PII 0건).
 */
export function composePbKakaoBrief(
  regionLabel: string,
  details: readonly TrendAnalysisDetail[],
): string {
  const usable = details.filter(isUsableDetail);
  const find = (key: TrendAnalysisDetail["topicKey"]) => usable.find((d) => d.topicKey === key);

  const tx = find("tx_concentration");
  const py = find("price_per_pyeong");
  const rate = find("bok_rates");
  const vac = find("vacancy_compare");

  const lines: string[] = [];
  if (tx || py) {
    const parts: string[] = [];
    if (tx) parts.push(`거래 ${tx.kpis[0]?.value}(${tx.periodLabel})`);
    if (py) parts.push(`${py.kpis[0]?.label.replace(/^.*\s/, "")} ${py.kpis[0]?.value}`);
    lines.push(`1) [거래·가격] ${regionLabel} 통건물 ${parts.join(" · ")}`);
  }
  if (rate) {
    const kpi1 = rate.kpis[0];
    const kpi2 = rate.kpis[1];
    lines.push(
      `2) [금리·자금] ${kpi1?.label ?? "기업 신규 대출"} ${kpi1?.value ?? ""}${kpi2 ? ` · ${kpi2.label} ${kpi2.value}` : ""}`.trim(),
    );
  }
  if (vac) {
    const kpi1 = vac.kpis[0];
    const kpi2 = vac.kpis[1];
    lines.push(
      `3) [공실·임대] ${vac.periodLabel} ${kpi1?.value ?? ""}${kpi1?.deltaText ? ` (${kpi1.deltaText})` : ""}${kpi2 && kpi2.label.includes("임대") ? ` · ${kpi2.label} ${kpi2.value}` : ""}`.trim(),
    );
  }

  if (lines.length === 0) {
    return `[${regionLabel} 상업용 빌딩 시황] 현재 공식 원천 데이터 집계 대기 중입니다. 확정 수치 수신 후 안내드리겠습니다.`;
  }

  return [
    `[${regionLabel} 상업용 빌딩 핵심 시황]`,
    ...lines,
    `※ 출처: 국토부 실거래가·한국은행 ECOS·한국부동산원 R-ONE (개별 매물 조건과 상이할 수 있음)`,
  ].join("\n");
}
