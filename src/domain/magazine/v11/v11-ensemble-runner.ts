/**
 * src/domain/magazine/v11/v11-ensemble-runner.ts
 *
 * Converts a verified `EditionArtifactV115` into backward-compatible `EditionContentV1`
 * payload + `unitIssues` so existing Studio, DB (`magazine_editions`), and Public Viewer
 * render `v11.5` seamlessly without breaking legacy v10 editions.
 */

import type { AxiosUnitIssue, MonthlyRegionalChart } from "../types";
import { widths } from "./math-and-slots";
import type { EditionArtifactV115, FactPackV11, PlotV11 } from "./types";

export function mapArtifactToUnitIssues(artifact: EditionArtifactV115): AxiosUnitIssue[] {
  return artifact.draft.cards.map((card) => ({
    id: card.id,
    eventClusterId: card.eventId,
    title: card.headline.text,
    subtitle: card.kpiItems.map((k) => k.text).join(" · "),
    brief: `${card.zoneA.text} ${card.zoneB.text}`.trim(),
    canonicalBody: card.zoneA.text,
    memoTone: card.memoTone,
    channel: card.channel ?? "real_estate",
    claimFactIds: card.headline.claims.flatMap((c) => c.factIds),
    sources: card.sourceRefs.map((r) => `${r.publisher} (${r.publishedAtYmd})`),
    url: card.sourceRefs[0]?.url,
    publishedAtYmd: card.sourceRefs[0]?.publishedAtYmd,
    v115: {
      headlineChunks: card.headlineChunks ?? [card.headline.text],
      kpiItems: card.kpiItems.map((k) => ({ text: k.text, tone: k.tone })),
      zoneABody: card.zoneA.text,
      zoneBPoint: card.zoneB.text,
      pointLabel: card.pointLabel,
      miniPriceBars: card.miniPriceBars,
      sourceRefs: card.sourceRefs,
    },
  }));
}

const CHART_REGION_LABEL_MAP: Readonly<Record<string, string>> = {
  gbd: "강남·서초",
  seongsu: "성수·광진",
  cbd: "종로·중구",
  ybd: "여의도·영등포",
  mapo: "마포·용산",
  songpa: "송파·강동",
  bundang: "분당·판교",
  seoul_all: "서울 전체",
  all: "서울 전체",
};

export function mapPlotsToMonthlyCharts(plots: readonly PlotV11[], regionKey: string): MonthlyRegionalChart[] {
  const regionLabel = CHART_REGION_LABEL_MAP[regionKey.toLowerCase()] ?? regionKey;
  return plots.slice(0, 2).map((p, idx) => {
    const first = p.series[0];
    const values = first?.values ?? [];
    const displayValues = first?.displayValues ?? values.map((v) => String(v));
    const provFlags = first?.isProvisional ?? [];
    const normalizedWidths =
      values.length > 0 && values.every((v) => Number.isFinite(v) && v >= 0)
        ? widths(values)
        : [];

    const isRateChart = idx !== 0 || /금리|loan|rate/i.test(String(p.id ?? p.title.text));
    const maxValForAxis =
      first.axisCeiling && first.axisCeiling > 0
        ? first.axisCeiling
        : Math.max(...values, 0.001);
    return {
      id: p.id ?? `v115-chart-${idx + 1}`,
      regionKey,
      regionLabel,
      chartType: idx === 0 ? "molit_tx_price_trend" : "bok_loan_rate_cap_spread",
      title: p.title.text.replace(/\s*\(0-?기점\s*비례축\)/g, ""),
      subtitle: p.caption.text,
      authorityLabel: p.authorityLabel ?? "공공 통계 집계",
      asOf: p.asOfLabel ?? "",
      unit: isRateChart ? "%" : "",
      highlightMetric: {
        label: idx === 0 ? "최근 월 통건물 거래" : "기업 신규 대출금리",
        value: isRateChart ? (displayValues[0] ?? "") : (displayValues[displayValues.length - 1] ?? ""),
        deltaText: provFlags[provFlags.length - 1] ? "잠정" : "",
        tone: "neutral",
      },
      // ChatGPT P03 Audit F-10: 막대 폭 비율(widthsPct, 예: 71.43%)을 금리 필드(secondaryValue)에 절대 넣지 않는다.
      series: values.map((v, i) => ({
        label: `${first.points[i] ?? i + 1}${provFlags[i] ? "(잠정)" : ""}`,
        primaryValue: v,
        displayPrimary: displayValues[i] ?? String(v),
        ...(isRateChart
          ? { barWidthPct: Math.max(0, Math.min(100, (v / maxValForAxis) * 100)) }
          : { secondaryValue: normalizedWidths[i] }),
      })),
      buyerImplication: p.caption.text,
      sourceMode: "public_db",
      isProvisional: Boolean(p.isProvisional),
    };
  });
}

export function attachV115FieldsToEditionContent(
  base: Record<string, unknown>,
  artifact: EditionArtifactV115,
  pack: FactPackV11,
): Record<string, unknown> {
  return {
    ...base,
    schemaVersion: 1,
    engineVersion: "v11.5",
    headline: artifact.draft.cover.title.text,
    coverTitleChunks: artifact.draft.cover.titleChunks ?? [artifact.draft.cover.title.text],
    coverLead: artifact.draft.cover.lead.text,
    briefing: artifact.draft.briefing.map((b) => `• ${b.text}`).join("\n"),
    ai_briefing: artifact.draft.briefing.map((b) => `• ${b.text}`).join("\n"),
    unitIssues: mapArtifactToUnitIssues(artifact),
    monthlyCharts:
      artifact.draft.cadence === "monthly" && artifact.draft.charts.length > 0
        ? mapPlotsToMonthlyCharts(artifact.draft.charts, artifact.draft.region)
        : base.monthlyCharts,
    marketDataStrip: artifact.draft.marketDataStrip ?? base.marketDataStrip ?? null,
    deskPrompt: artifact.draft.deskPrompt ?? null,
    sourceRefs: artifact.draft.sourceRefs,
    ...(artifact.draft.outlinkHeadlines && artifact.draft.outlinkHeadlines.length > 0
      ? { outlinkHeadlines: artifact.draft.outlinkHeadlines }
      : {}),
    v11ArtifactMeta: {
      schemaVersion: artifact.schemaVersion,
      packId: pack.id,
      packMode: pack.mode,
      packHash: pack.packHash,
      renderHash: artifact.renderHash,
      approvalRef: artifact.approvalRef,
    },
  };
}
