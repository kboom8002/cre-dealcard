/**
 * src/components/magazine/MonthlyGlassStatCard.tsx
 *
 * 월간 뉴스레터 상단 주요 통계 그래픽 2선 — SOTA 루미너스 프로스티드 글래스 카드뉴스형 데이터 그래픽
 * (에디터 우측 실시간 미리보기 & 고객 공개 뷰어 공용 SSOT)
 *  - Apple Stocks · Toss Securities · Radix Color Scale(Step 1~3 표면 + Step 11~12 잉크) 기반:
 *    고명도 파스텔 오로라 메시 + 프로스티드 펄 글래스(backdrop-blur-xl) + #0F172A(15:1+) 초고대비 타이포그래피로
 *    라이트 워크스페이스(.broker-paper-theme)와 다크 뷰어(.dark) 어디서든 일관된 WCAG AAA 시인성 보장
 */
import React from "react";
import type { MonthlyRegionalChart } from "@/domain/magazine/types";
import { KoreanSafeText } from "@/components/common/KoreanSafeText";
import { formatReferenceLineLegend } from "@/domain/magazine/visual-budget-v9";
import { PULSE_REGION_LABELS_KO, type PulseRegionCode } from "@/lib/magazine/period-label";

const CANONICAL_STAT_REGION_LABELS_KO: Readonly<Record<string, string>> = {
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

export function formatStatRegionLabel(raw?: string | null): string {
  const cleaned = String(raw ?? "")
    .replace(/\s*\([A-Z]{2,4}\)/g, "")
    .trim();
  if (!cleaned) return "";
  const lower = cleaned.toLowerCase();
  if (lower in CANONICAL_STAT_REGION_LABELS_KO) {
    return CANONICAL_STAT_REGION_LABELS_KO[lower]!;
  }
  if (lower in PULSE_REGION_LABELS_KO) {
    return PULSE_REGION_LABELS_KO[lower as PulseRegionCode]
      .replace(/\s*\([^)]*\)/g, "")
      .trim() || lower.toUpperCase();
  }
  return cleaned;
}

export type MonthlyGlassStatSize = "preview" | "viewer";

export interface MonthlyGlassStatCardProps {
  index: number;
  chart: MonthlyRegionalChart;
  size?: MonthlyGlassStatSize;
  audienceRole?: "buyer" | "owner";
  previousInsightText?: string;
  cardTestId?: string;
  sourceTestId?: string;
}

const STAT_THEMES = [
  {
    glassBackground:
      "radial-gradient(125% 95% at 0% 0%, rgba(186, 230, 253, 0.72) 0%, rgba(255,255,255,0) 60%), radial-gradient(100% 90% at 100% 100%, rgba(199, 210, 254, 0.48) 0%, rgba(255,255,255,0) 62%), linear-gradient(145deg, #F8FCFF 0%, #EAF5FF 100%)",
    glassBorder: "rgba(2, 132, 199, 0.26)",
    glassGlow:
      "0 14px 30px -16px rgba(2, 132, 199, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.95)",
    accent: "#0284C7",
    pillBg: "rgba(224, 242, 254, 0.92)",
    pillBorder: "rgba(2, 132, 199, 0.30)",
    pillInk: "#0C4A6E",
    barActive: "linear-gradient(180deg, #0EA5E9 0%, #0284C7 100%)",
    barMuted: "linear-gradient(180deg, #93C5FD 0%, #60A5FA 100%)",
    focalLabelInk: "#0369A1",
  },
  {
    glassBackground:
      "radial-gradient(125% 95% at 100% 0%, rgba(221, 214, 254, 0.72) 0%, rgba(255,255,255,0) 60%), radial-gradient(100% 90% at 0% 100%, rgba(199, 210, 254, 0.50) 0%, rgba(255,255,255,0) 62%), linear-gradient(145deg, #FCFAFF 0%, #F1EEFF 100%)",
    glassBorder: "rgba(99, 102, 241, 0.26)",
    glassGlow:
      "0 14px 30px -16px rgba(99, 102, 241, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.95)",
    accent: "#4F46E5",
    pillBg: "rgba(238, 242, 255, 0.92)",
    pillBorder: "rgba(99, 102, 241, 0.30)",
    pillInk: "#312E81",
    barActive: "linear-gradient(180deg, #818CF8 0%, #4F46E5 100%)",
    barMuted: "linear-gradient(180deg, #C4B5FD 0%, #818CF8 100%)",
    focalLabelInk: "#4338CA",
  },
] as const;

const SOURCE_BADGE_LABEL: Record<string, string> = {
  public_db: "공공 통계 집계",
  reference_benchmark: "시장 기준 참고치",
  broker_custom: "중개사 직접 입력",
};

const TITLE_SHADOW = "0 1px 0 rgba(255, 255, 255, 0.88)";

export function MonthlyGlassStatCard({
  index,
  chart,
  size = "viewer",
  audienceRole = "buyer",
  previousInsightText,
  cardTestId,
  sourceTestId,
}: MonthlyGlassStatCardProps) {
  const theme = STAT_THEMES[index % STAT_THEMES.length];
  const statNo = String(index + 1).padStart(2, "0");
  const series = Array.isArray(chart.series) ? chart.series : [];

  let maxPrimary = 1;
  for (const pt of series) {
    if (typeof pt.primaryValue === "number" && pt.primaryValue > maxPrimary) {
      maxPrimary = pt.primaryValue;
    }
  }

  const authority =
    chart.authorityLabel ||
    ((chart as unknown as Record<string, unknown>).agencySource as string) ||
    "시장 기준 통계";
  const isLiveBokRateSeries =
    chart.chartType === "bok_loan_rate_cap_spread" && chart.sourceMode === "public_db";
  const sourceBadge =
    isLiveBokRateSeries && chart.referenceLine && /당사\s*예시|참고/.test(chart.referenceLine.label)
      ? "공공 통계 · 참고 기준"
      : chart.sourceMode
        ? SOURCE_BADGE_LABEL[chart.sourceMode]
        : null;
  const colCount = Math.max(2, Math.min(6, series.length || 4));
  const isPreview = size === "preview";
  const isHorizontalComparison =
    chart.chartType === "bok_loan_rate_cap_spread" ||
    chart.chartType === "reference_cost_financing" ||
    chart.unit === "만원/평" ||
    (colCount === 4 && chart.unit === "%" && chart.sourceMode === "reference_benchmark");
  const hasOfficialInSeries = series.some((pt) =>
    /공식|한은/.test(pt.displaySecondary || ""),
  );
  const authorityLines = authority
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const tableSubtitle = chart.subtitle
    ? chart.subtitle.replace(/^막대:\s*월\s*거래건수\(건\)\s*·\s*하단(?: 수치)?:/, "표: 월별 거래건수(건) · 우측:")
    : "";

  // v9 Gemini Low-Sample Compact Mode: 실거래 월간 차트에서 유효 마감월(n>=3)이 2개월 이하(예: M4 5/6개월 표본 부족)면
  // 6행 빈 표 + 8줄 해설 박스를 접고 3개월 합산·참고 중앙값 컴팩트 요약 카드로 전환한다.
  const isMolitTxChart = String(chart.chartType).startsWith("molit_");
  const closedSeriesPoints = series.filter((pt) => !/잠정/.test(pt.label));
  const provisionalSeriesPoint = isMolitTxChart
    ? series.find((pt) => /잠정/.test(pt.label)) ?? null
    : null;
  const validClosedMonthsCount = isMolitTxChart
    ? closedSeriesPoints.filter(
        (pt) =>
          pt.primaryValue >= 3 &&
          !/부족|없음|미산출/.test(pt.displaySecondary ?? ""),
      ).length
    : series.length;
  const hasActualLowSampleMonth =
    isMolitTxChart &&
    closedSeriesPoints.some(
      (pt) => pt.primaryValue < 3 || /부족|미산출/.test(pt.displaySecondary ?? ""),
    );
  const isLowSampleCompact =
    isMolitTxChart &&
    series.length >= 4 &&
    hasActualLowSampleMonth &&
    (validClosedMonthsCount <= 2 || closedSeriesPoints.length - validClosedMonthsCount >= 4);
  const closedTotalDeals = isMolitTxChart
    ? closedSeriesPoints.reduce(
        (acc, pt) => acc + (Number.isFinite(pt.primaryValue) ? pt.primaryValue : 0),
        0,
      )
    : 0;
  const recent3mClosedPoints = closedSeriesPoints.slice(-3);
  const recent3mTotalDeals = recent3mClosedPoints.reduce(
    (acc, pt) => acc + (Number.isFinite(pt.primaryValue) ? pt.primaryValue : 0),
    0,
  );
  const refMedianMatch = String(chart.highlightMetric?.deltaText ?? "").match(
    /참고\s*중앙값\s*([\d,]+\s*만\s*원)/,
  );
  const compactRefMedianLabel = refMedianMatch ? refMedianMatch[1] : null;
  const compactInsightText = (() => {
    const raw = String(chart.buyerImplication ?? "").trim();
    if (!raw) return "";
    const firstSentence = raw.split(/(?<=[.!?])\s+/)[0] ?? raw;
    if (
      previousInsightText &&
      firstSentence.replace(/\s+/g, " ").trim() ===
        previousInsightText.split(/(?<=[.!?])\s+/)[0]?.replace(/\s+/g, " ").trim()
    ) {
      return "";
    }
    return firstSentence;
  })();
  const isNationalBokChart = chart.chartType === "bok_loan_rate_cap_spread";
  const effectiveRegionPillLabel = isNationalBokChart
    ? "전국"
    : formatStatRegionLabel(chart.regionLabel);
  const effectiveHighlightMetric = (() => {
    if (!chart.highlightMetric) return null;
    if (isNationalBokChart && series.length > 0) {
      // ChatGPT P03 Audit F-10 + P01 F-21 + P07 G-08:
      // 1) 월별 오름차순 시계열('5월'..'10월')이면 가장 최신월(series[series.length - 1])을 선택한다.
      // 2) 가로 비교 막대('기업 신규대출' vs '기준금리')이면 지표명으로 정확히 분리하고, 20% 초과 폭 비율은 금리로 표시하지 않는다.
      const isMonthlyTimeSeries = series.every((pt) =>
        /(?:^\d{1,2}월|20\d{2}[.-]\d{1,2})/.test(String(pt.label ?? "").trim()),
      );
      const loanPt = isMonthlyTimeSeries
        ? series[series.length - 1]!
        : (series.find((pt) => /기업\s*(?:신규\s*)?대출/.test(String(pt.label ?? ""))) ??
          series[series.length - 1]!);
      const basePt = isMonthlyTimeSeries
        ? undefined
        : (series.find((pt) => /최신\s*기준금리/.test(String(pt.label ?? ""))) ??
          series.find((pt) => /기준금리/.test(String(pt.label ?? ""))));
      const loanValNum = loanPt.primaryValue;
      const loanDisplay =
        loanPt.displayPrimary ||
        (typeof loanValNum === "number" && Number.isFinite(loanValNum)
          ? `연 ${loanValNum.toFixed(2)}%`
          : chart.highlightMetric.value);
      const rawSecondary =
        basePt && typeof basePt.primaryValue === "number" && Number.isFinite(basePt.primaryValue)
          ? basePt.primaryValue
          : typeof loanPt.secondaryValue === "number" && loanPt.secondaryValue <= 20
            ? loanPt.secondaryValue
            : typeof series[series.length - 1]?.secondaryValue === "number" &&
                (series[series.length - 1]!.secondaryValue as number) <= 20
              ? series[series.length - 1]!.secondaryValue
              : chart.referenceLine?.value;
      const baseRateNum =
        typeof rawSecondary === "number" && Number.isFinite(rawSecondary) && rawSecondary <= 20
          ? rawSecondary
          : undefined;
      const baseLabel = isMonthlyTimeSeries
        ? `${String(loanPt.label ?? "").replace(/\(잠정\)/g, "").trim()} 동월 기준금리`
        : basePt?.label
          ? String(basePt.label).replace(/\(잠정\)/g, "").trim()
          : "한국은행 기준금리";
      const baseRateDisplay =
        baseRateNum !== undefined
          ? `${/기준금리/.test(baseLabel) ? baseLabel : `한국은행 기준금리`} 연 ${baseRateNum.toFixed(2)}%`
          : chart.referenceLine?.displayValue
            ? `한국은행 기준금리 ${chart.referenceLine.displayValue}`
            : "";
      return {
        ...chart.highlightMetric,
        label: isMonthlyTimeSeries
          ? `${String(loanPt.label ?? "").trim()} 기업 신규 대출금리`
          : loanPt.label
            ? String(loanPt.label)
            : "기업 신규 대출금리",
        value: /^연\s/.test(loanDisplay) ? loanDisplay : `연 ${loanDisplay}`,
        deltaText: baseRateDisplay,
      };
    }
    return chart.highlightMetric;
  })();

  return (
    <div
      data-testid={cardTestId}
      data-card-style="glass"
      data-contrast-tier="wcag-aaa"
      data-source-mode={chart.sourceMode ?? "default"}
      data-low-sample={isLowSampleCompact ? "true" : undefined}
      data-valid-months={isMolitTxChart ? String(validClosedMonthsCount) : undefined}
      data-has-inline-table={!isHorizontalComparison && !isLowSampleCompact && series.length > 0 ? "true" : undefined}
      className="relative isolate overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xs"
      style={{
        borderLeftWidth: "4px",
        borderLeftColor: theme.accent,
        color: "#0F172A",
      }}
    >
      <div
        className={`monthly-stat-inner relative ${
          isPreview ? "space-y-2 p-3.5" : isLowSampleCompact ? "space-y-2 p-4" : "space-y-3 p-4 sm:p-5"
        }`}
      >
        {/* 1. 상단 1줄 메타 캡션 (과도한 이중 알약·글로우 제거) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-bold text-slate-600">
            <span
              className="monthly-stat-pill inline-flex items-center gap-1.5 font-extrabold tracking-[0.02em]"
              style={{ color: theme.pillInk }}
            >
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: theme.accent }}
              />
              <span className="whitespace-nowrap">
                {chart.sourceMode === "reference_benchmark" ? "참고" : "통계"} {statNo} ·{" "}
                {effectiveRegionPillLabel}
              </span>
            </span>
            {sourceBadge && (
              <span className="monthly-stat-source-badge text-[14px] font-semibold text-slate-500 whitespace-nowrap">
                · {sourceBadge}
              </span>
            )}
            {(chart.completenessStatus === "partial" || chart.completenessStatus === "missing") && (
              <span
                data-testid={cardTestId ? `${cardTestId}-completeness` : undefined}
                className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[14px] font-bold text-amber-950"
              >
                {chart.completenessStatus === "partial" ? "일부 구간 수집" : "표본 수집 미완료"}
              </span>
            )}
          </div>
        </div>

        {/* 2. 제목 & 대표 핵심 지표 */}
        <div className="flex flex-col gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3
              className={`monthly-stat-title break-keep text-balance font-extrabold leading-snug text-slate-900 ${
                isPreview ? "text-base" : isLowSampleCompact ? "text-base sm:text-[17px]" : "text-lg"
              }`}
              style={{
                color: "#0F172A",
                wordBreak: "keep-all",
              }}
            >
              {chart.title ? (
                <KoreanSafeText
                  text={(
                    chart.regionLabel && chart.title.startsWith(`${chart.regionLabel} `)
                      ? chart.title.slice(chart.regionLabel.length + 1)
                      : chart.title
                  )
                    .replace(/기업\s*신규\s*대출금리\s*vs\s*기준금리\s*비교/g, "기업 대출금리와 기준금리")
                    .replace(/\s*\((?:0-?기점\s*비례축|\d+(?:\.\d+)?~\d+(?:\.\d+)?%?\s*축)\)/g, "")
                    .replace(/\s+·\s+/g, "\u00A0· ")}
                />
              ) : null}
            </h3>
            {chart.subtitle && !isLowSampleCompact && (
              <>
                <p
                  className="monthly-stat-subtitle-chart break-keep text-sm font-medium"
                  style={{ color: "#334155" }}
                >
                  <KoreanSafeText
                    text={`${chart.subtitle}${chart.unit && !chart.subtitle.includes(`(${chart.unit})`) ? ` · 단위: ${chart.unit}` : ""}`}
                  />
                </p>
                {tableSubtitle && tableSubtitle !== chart.subtitle && (
                  <p
                    className="monthly-stat-subtitle-table hidden break-keep text-sm font-medium"
                    style={{ color: "#334155" }}
                  >
                    <KoreanSafeText text={tableSubtitle} />
                  </p>
                )}
              </>
            )}
          </div>

          {effectiveHighlightMetric && !isLowSampleCompact && (
            <div
              className="monthly-stat-summary-box shrink-0 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 flex flex-col gap-0.5 w-full"
            >
              <span
                className="block text-sm font-semibold break-keep"
                style={{ color: "#475569" }}
              >
                <KoreanSafeText
                  text={(() => {
                    const rawLbl = String(effectiveHighlightMetric.label ?? "").trim();
                    const rawTitle = String(chart.title ?? "").trim();
                    if (
                      rawTitle &&
                      rawLbl.length >= 10 &&
                      rawTitle.startsWith(rawLbl) &&
                      rawLbl.length < rawTitle.length
                    ) {
                      return isMolitTxChart ? "최근 월 통건물 거래" : "최신 기준 수치";
                    }
                    return rawLbl;
                  })()}
                />
              </span>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span
                  className="block text-xl font-extrabold tabular-nums break-keep"
                  style={{ color: "#0F172A" }}
                >
                  <KoreanSafeText text={effectiveHighlightMetric.value} />
                </span>
                {effectiveHighlightMetric.deltaText && (() => {
                  const deltaParts = effectiveHighlightMetric.deltaText
                    .split(/\s+·\s+/)
                    .map((p) => p.trim())
                    .filter(Boolean);
                  const deltaColor =
                    effectiveHighlightMetric.tone === "caution" ||
                    /(?:-\d+\s*건|감소)/.test(effectiveHighlightMetric.deltaText)
                      ? "#B91C1C"
                      : effectiveHighlightMetric.tone === "neutral"
                        ? "#475569"
                        : "#047857";
                  if (deltaParts.length >= 2) {
                    return (
                      <div className="monthly-stat-delta-list text-sm font-semibold break-keep" style={{ color: deltaColor }}>
                        {deltaParts.map((part, pIdx) => (
                          <span key={pIdx} className="monthly-stat-delta-item">
                            <KoreanSafeText text={part} />
                            {pIdx < deltaParts.length - 1 && (
                              <span className="monthly-stat-delta-sep"> · </span>
                            )}
                          </span>
                        ))}
                      </div>
                    );
                  }
                  return (
                    <span
                      className="block text-sm font-semibold break-keep"
                      style={{ color: deltaColor }}
                    >
                      <KoreanSafeText text={effectiveHighlightMetric.deltaText} />
                    </span>
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* 3. 막대 비교 그래픽 (저표본 모드는 중첩 박스 없이 헤어라인 수치표 + 단일 안내 캡션으로 간결히 표기) */}
        {series.length > 0 ? (
          isLowSampleCompact ? (
            <div
              data-testid="monthly-stat-low-sample-summary"
              className="space-y-1.5 pt-0.5"
            >
              <dl className="divide-y divide-slate-200 border-y border-slate-200 tabular-nums">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2">
                  <dt className="text-[14.5px] font-semibold text-slate-700">최근 마감월 확정 거래</dt>
                  <dd className="text-[17px] font-extrabold text-slate-950 text-right whitespace-nowrap">
                    {(() => {
                      const latestVal =
                        chart.highlightMetric?.value ||
                        `${closedSeriesPoints[closedSeriesPoints.length - 1]?.primaryValue ?? 0}건`;
                      return /^0\s*건$/.test(latestVal.trim())
                        ? "0건 (신고 확정분 없음)"
                        : latestVal;
                    })()}
                  </dd>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2">
                  <dt className="text-[14.5px] font-semibold text-slate-700">직전 3개월 확정 합산</dt>
                  <dd className="text-[16px] font-extrabold text-slate-900 text-right whitespace-nowrap">
                    {`${recent3mTotalDeals}건${compactRefMedianLabel ? ` · 참고 중앙 ${compactRefMedianLabel}` : ""}`}
                  </dd>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2">
                  <dt className="text-[14.5px] font-semibold text-slate-700">
                    {`확정 구간 누적 (${closedSeriesPoints.length}개월)`}
                  </dt>
                  <dd className="text-[15.5px] font-bold text-slate-800 text-right whitespace-nowrap">
                    {`${closedTotalDeals}건`}
                  </dd>
                </div>
                {provisionalSeriesPoint && (
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2 bg-slate-50/70 px-2 -mx-2 rounded">
                    <dt className="text-[14px] font-semibold text-slate-600">
                      당월 잠정 집계 (30일 신고 진행 중)
                    </dt>
                    <dd className="text-[15px] font-bold text-slate-700 text-right whitespace-nowrap">
                      {provisionalSeriesPoint.displayPrimary || `${provisionalSeriesPoint.primaryValue}건`}
                    </dd>
                  </div>
                )}
              </dl>
              {hasActualLowSampleMonth && (
                <p
                  data-testid="monthly-stat-low-sample-badge"
                  className="m-0 mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-[14px] font-medium text-amber-950 break-keep leading-snug"
                >
                  ※ 일부 월 확정 거래 3건 미만 구간(표본 부족) 포함으로 추세선을 생략하고 확정 건수만 표기합니다.
                </p>
              )}
            </div>
          ) : (
          <div
            className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-3 space-y-2.5"
          >
            {chart.referenceLine && !(isLiveBokRateSeries && Boolean(chart.highlightMetric)) && (() => {
              const isOfficialRef = /공식|한은|한국은행/.test(chart.referenceLine.label);
              return (
                <div
                  data-testid={cardTestId ? `${cardTestId}-ref-line` : undefined}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
                  style={
                    isOfficialRef
                      ? {
                          backgroundColor: "#ECFDF5",
                          borderColor: "#0F766E55",
                          color: "#0F766E",
                        }
                      : {
                          backgroundColor: theme.pillBg,
                          borderColor: theme.pillBorder,
                          color: theme.pillInk,
                          borderStyle: "dashed",
                        }
                  }
                >
                  <span className="text-sm font-extrabold break-keep">
                    <KoreanSafeText text={chart.referenceLine.label} />
                  </span>
                  <span className="text-sm font-black tabular-nums whitespace-nowrap">
                    {chart.referenceLine.displayValue}
                  </span>
                </div>
              );
            })()}
            {isHorizontalComparison ? (
              <div className="space-y-2.5 pt-1">
                {isLiveBokRateSeries && (
                  <p className="text-sm font-extrabold text-slate-700 break-keep">
                    <KoreanSafeText text="기업 신규 대출금리 월별 추이 (한국은행 ECOS 공식)" />
                  </p>
                )}
                {series.map((pt, idx) => {
                  // 막대 길이 왜곡(Truncated Axis) 원천 차단을 위해 모든 가로 막대는 반드시 0% 기점에서 산출한다
                  const domainMin = 0;
                  const domainMax = isLiveBokRateSeries
                    ? Math.max(5.5, Math.ceil((maxPrimary + 0.5) * 2) / 2)
                    : maxPrimary;
                  const rawPct = Math.round(
                    ((pt.primaryValue - domainMin) / Math.max(0.2, domainMax - domainMin)) * 100,
                  );
                  const barWidthPct = Math.max(0, Math.min(100, rawPct));
                  const effectiveRefValue = isLiveBokRateSeries
                    ? (typeof pt.secondaryValue === "number" ? pt.secondaryValue : null)
                    : chart.referenceLine?.value;
                  const refMarkerPct =
                    isLiveBokRateSeries && typeof effectiveRefValue === "number"
                      ? Math.max(
                          6,
                          Math.min(
                            96,
                            Math.round(
                              ((effectiveRefValue - domainMin) /
                                Math.max(0.2, domainMax - domainMin)) *
                                100,
                            ),
                          ),
                        )
                      : null;
                  const primaryText = pt.displayPrimary || String(pt.primaryValue);
                  const rawSecondaryText =
                    pt.displaySecondary ||
                    (pt.secondaryValue !== undefined ? String(pt.secondaryValue) : "");
                  const isOfficial = /공식|한은/.test(rawSecondaryText);
                  const isSimulated =
                    !isOfficial &&
                    (chart.sourceMode === "reference_benchmark" || /당사\s*예시|참고/.test(rawSecondaryText));
                  const showBadge = isOfficial || /관측/.test(rawSecondaryText) || (hasOfficialInSeries && isSimulated);
                  const badgeLabel = isOfficial ? "공식" : /관측/.test(rawSecondaryText) ? "관측" : "예시";
                  const isFocal =
                    isOfficial ||
                    pt.displaySecondary === "선택 권역" ||
                    pt.label.includes("수익률") ||
                    pt.label.includes("상업담보");

                  return (
                    <div
                      key={`${pt.label}-${idx}`}
                      data-testid="monthly-stat-bar"
                      className="space-y-1"
                    >
                      <div className="monthly-stat-bar-row flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="monthly-stat-bar-label font-bold text-sm break-keep whitespace-nowrap"
                            style={{ color: "#0F172A" }}
                          >
                            {pt.label}
                          </span>
                          {showBadge && (
                            <span
                              className="monthly-stat-bar-badge rounded-md border px-1.5 py-0.5 text-sm font-extrabold leading-none whitespace-nowrap"
                              style={
                                isOfficial
                                  ? {
                                      backgroundColor: "#ECFDF5",
                                      borderColor: "#0F766E55",
                                      color: "#0F766E",
                                    }
                                  : badgeLabel === "예시"
                                    ? {
                                        backgroundColor: "#F8FAFC",
                                        borderColor: "#94A3B866",
                                        color: "#475569",
                                      }
                                    : {
                                        backgroundColor: "#EEF2FF",
                                        borderColor: "#6366F144",
                                        color: "#3730A3",
                                      }
                              }
                            >
                              {badgeLabel}
                            </span>
                          )}
                        </div>
                        <span
                          className="monthly-stat-bar-value font-extrabold text-sm tabular-nums whitespace-nowrap shrink-0"
                          style={{ color: isOfficial ? "#0F766E" : isFocal ? theme.pillInk : "#0F172A" }}
                        >
                          {primaryText}
                        </span>
                      </div>
                      <div className="relative h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${barWidthPct}%`,
                            background: isOfficial
                              ? "#0F766E"
                              : hasOfficialInSeries && isSimulated
                                ? "repeating-linear-gradient(135deg, #64748B 0px, #64748B 6px, #94A3B8 6px, #94A3B8 12px)"
                                : isFocal
                                  ? theme.barActive
                                  : theme.barMuted,
                          }}
                        />
                        {refMarkerPct !== null && (
                          <span
                            aria-hidden="true"
                            title={
                              typeof pt.secondaryValue === "number"
                                ? `${pt.label} 동월 기준금리 연 ${pt.secondaryValue.toFixed(2)}%`
                                : chart.referenceLine?.label
                            }
                            className="pointer-events-none absolute inset-y-0 w-0.5 bg-indigo-900/75"
                            style={{ left: `${refMarkerPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
                {isLiveBokRateSeries && (() => {
                  const axisMax = Math.max(5.5, Math.ceil((maxPrimary + 0.5) * 2) / 2);
                  const legendText = chart.referenceLine
                    ? formatReferenceLineLegend(
                        /계단선/.test(chart.referenceLine.label)
                          ? "동월 기준금리"
                          : /기준금리/.test(chart.referenceLine.label)
                            ? "기준금리"
                            : chart.referenceLine.label,
                        chart.referenceLine.displayValue,
                      )
                    : null;
                  return (
                    <div className="pt-1 border-t border-slate-200/80 space-y-1">
                      <div
                        data-testid="monthly-stat-zero-axis"
                        className="flex w-full flex-nowrap items-center justify-between whitespace-nowrap text-sm font-semibold text-slate-500 tabular-nums"
                      >
                        <span className="shrink-0">0%</span>
                        <span className="shrink-0">{axisMax.toFixed(1)}%</span>
                      </div>
                      {legendText && (
                        <div
                          data-testid="monthly-stat-ref-legend"
                          className="monthly-stat-axis-ref flex items-center gap-1.5 text-sm font-semibold text-emerald-800/90 tabular-nums"
                        >
                          <span
                            aria-hidden="true"
                            className="inline-block h-0 min-w-[18px] w-4 shrink-0 border-t-2 border-dashed border-emerald-600"
                          />
                          <span className="break-keep">{legendText}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div
                className={`monthly-stat-bars-vertical grid items-end pt-2 ${
                  colCount >= 5
                    ? "grid-cols-6 gap-x-1 gap-y-2"
                    : colCount === 4
                      ? "grid-cols-4 gap-1.5"
                      : colCount === 3
                        ? "grid-cols-3 gap-2"
                        : "grid-cols-2 gap-2"
                }`}
                style={{
                  minHeight: isPreview ? "7.5rem" : "8.5rem",
                }}
              >
                <div className="monthly-stat-table-header hidden border-b border-slate-300 pb-1.5 text-sm font-extrabold text-slate-600">
                  <span>월</span>
                  <span>건수</span>
                  <span>평당 중앙값</span>
                </div>
                {series.map((pt, idx) => {
                  const rawPct = Math.round((pt.primaryValue / maxPrimary) * 100);
                  const barHeightPx = Math.max(
                    20,
                    Math.min(isPreview ? 58 : 68, Math.round(((isPreview ? 58 : 68) * Math.max(24, rawPct)) / 100)),
                  );
                  const isProvisionalBar = /잠정/.test(pt.label);
                  let lastClosedIdx = series.length - 1;
                  for (let k = series.length - 1; k >= 0; k -= 1) {
                    if (!/잠정/.test(series[k].label)) {
                      lastClosedIdx = k;
                      break;
                    }
                  }
                  const isFocal =
                    !isProvisionalBar &&
                    (pt.displaySecondary === "선택 권역" || idx === lastClosedIdx);
                  const primaryText = pt.displayPrimary || String(pt.primaryValue);
                  const rawSecondaryText =
                    pt.displaySecondary ||
                    (pt.secondaryValue !== undefined ? String(pt.secondaryValue) : "");
                  // 이미 발행·저장된 과거 데이터에 긴 접두어("연면적 평당가 중앙 ")가 남아있어도 막대 아래에선 숫자만 깔끔히 표기
                  // 6열 세로 막대에서는 상단 부제에 '(만원/평)' 단위가 명시돼 있으므로 끝 '만' 중복 표기 제거로 1행 정렬 보장
                  const compactLabel =
                    colCount >= 5 ? pt.label.replace(/\(잠정\)/g, "*").trim() : pt.label;
                  const isLowSampleSub = /표본\s*부족/.test(rawSecondaryText);
                  const secondaryText = isLowSampleSub
                    ? ""
                    : colCount >= 5
                      ? rawSecondaryText
                          .replace(/^(?:연면적|대지)\s*평당가\s*중앙\s*/g, "")
                          .replace(/만\s*원?$/g, "")
                          .trim()
                      : rawSecondaryText;

                  return (
                    <div
                      key={`${pt.label}-${idx}`}
                      data-testid="monthly-stat-bar"
                      className={`monthly-stat-vertical-item flex min-w-0 flex-col items-center justify-end gap-y-1 rounded-xl bg-slate-50/75 text-center ${
                        colCount >= 5 ? "px-0.5 py-1.5" : "px-1 py-2"
                      }`}
                    >
                      <span
                        className="monthly-stat-v-val max-w-full break-keep text-center font-extrabold tabular-nums leading-tight text-sm"
                        style={{ color: isProvisionalBar ? "#64748B" : isFocal ? theme.pillInk : "#0F172A" }}
                      >
                        {primaryText}
                      </span>
                      <div className="monthly-stat-v-track flex w-full items-end justify-center pt-0.5">
                        <div
                          className={`w-full rounded-t-lg transition-all ${
                            colCount >= 5 ? "max-w-[26px] sm:max-w-[36px]" : "max-w-[36px] sm:max-w-[44px]"
                          }`}
                          style={{
                            height: `${barHeightPx}px`,
                            background: isProvisionalBar
                              ? "repeating-linear-gradient(135deg, #CBD5E1 0px, #CBD5E1 4px, #E2E8F0 4px, #E2E8F0 8px)"
                              : isFocal
                                ? theme.barActive
                                : theme.barMuted,
                            border: isProvisionalBar ? "1px dashed #94A3B8" : undefined,
                            boxShadow: isFocal ? `0 4px 12px -2px ${theme.accent}55` : undefined,
                          }}
                        />
                      </div>
                      <span
                        title={pt.label}
                        className="monthly-stat-v-lbl mt-0.5 max-w-full whitespace-nowrap text-center font-bold leading-tight text-[14px]"
                        style={{ color: isProvisionalBar ? "#64748B" : "#1E293B" }}
                      >
                        {compactLabel}
                      </span>
                      {isLowSampleSub ? (
                        colCount >= 5 ? (
                          <span
                            data-testid="monthly-stat-low-sample-dot"
                            title="표본 부족 (월 3건 미만)"
                            aria-label="표본 부족 (월 3건 미만)"
                            className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-dashed border-slate-400 text-[14px] leading-none font-bold text-slate-500"
                          >
                            ○
                          </span>
                        ) : (
                          <span
                            title={rawSecondaryText}
                            className="monthly-stat-v-sub max-w-full whitespace-nowrap text-center font-bold tabular-nums leading-tight text-[14px] text-slate-500"
                          >
                            표본 부족
                          </span>
                        )
                      ) : secondaryText ? (
                        <span
                          title={rawSecondaryText}
                          className="monthly-stat-v-sub max-w-full whitespace-nowrap text-center font-bold tabular-nums leading-tight text-[14px] tracking-tight"
                          style={{ color: isProvisionalBar ? "#475569" : isFocal ? theme.focalLabelInk : "#374151" }}
                        >
                          {secondaryText}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
                {colCount >= 5 &&
                  series.some((pt) => /표본\s*부족/.test(pt.displaySecondary || "")) && (
                    <div
                      data-testid="monthly-stat-low-sample-legend"
                      className="col-span-full mt-1 flex items-center justify-end gap-1.5 text-[14px] font-semibold text-slate-500"
                    >
                      <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-dashed border-slate-400 text-[14px] leading-none">
                        ○
                      </span>
                      <span>표본 부족 (월 3건 미만 · 단월 중앙값 미산출)</span>
                    </div>
                  )}
              </div>
            )}
          </div>
          )
        ) : chart.completenessStatus === "missing" ? (
          <div
            data-testid="monthly-stat-missing-notice"
            className="rounded-2xl border border-amber-300 bg-amber-50/90 px-3.5 py-3 text-sm font-semibold text-amber-950"
          >
            이번 달 원천 조회가 완결되지 않아(결측) 0건으로 단정하지 않고 미집계 상태로 표시합니다.
          </div>
        ) : (
          <div
            className="rounded-2xl border px-3.5 py-3 text-sm font-medium"
            style={{
              backgroundColor: "rgba(255, 255, 255, 0.80)",
              borderColor: "rgba(15, 23, 42, 0.10)",
              color: "#334155",
            }}
          >
            {chart.placeholderNotice || chart.buyerImplication}
          </div>
        )}

        {/* M6.2 동일 수치 HTML 표 + 산출 기준(접이식) · 1줄 핵심 출처 상시 노출 (중첩 박스 제거, 상단 실선 구분) */}
        {series.length > 0 && (
          <div className="space-y-1.5 border-t border-slate-200 pt-2.5 text-sm text-slate-800">
            <div
              data-testid={sourceTestId}
              className="monthly-stat-footnote space-y-0.5 text-sm leading-snug text-slate-600 break-keep"
            >
              <p className="m-0">
                <KoreanSafeText
                  text={
                    authorityLines.length > 1
                      ? /^출처/.test(authorityLines[0])
                        ? authorityLines[0]
                        : `출처 · ${authorityLines[0]}`
                      : `출처: ${authority}${
                          chart.asOf &&
                          chart.asOf !== "시장 기준 참고치 기준" &&
                          !authority.includes(chart.asOf)
                            ? ` · ${chart.asOf}`
                            : ""
                        }`
                  }
                />
              </p>
              {!isLowSampleCompact &&
                String(chart.chartType).startsWith("molit_") &&
                series.some((pt) => /잠정/.test(pt.label)) && (
                <p className="m-0 text-[14px] text-slate-600">
                  <KoreanSafeText text="*잠정치(30일 신고 기한 집계 중)" />
                </p>
              )}
            </div>
            <details className="monthly-stat-details-toggle group">
              <summary className="cursor-pointer select-none font-bold text-slate-700 hover:text-slate-950">
                세부 수치·산출 기준 보기
              </summary>
              <div className="mt-2 space-y-2">
                <div className="overflow-x-auto">
                  <table role="table" data-testid="monthly-stat-data-table" className="w-full text-left border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th scope="col" className="py-1 pr-2 font-bold">기준</th>
                        <th scope="col" className="py-1 px-2 font-bold text-right">{chart.unit}</th>
                        {chart.secondaryUnit && (
                          <th scope="col" className="py-1 pl-2 font-bold text-right">{chart.secondaryUnit}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {series.map((pt, rIdx) => (
                        <tr key={`${pt.label}-tbl-${rIdx}`} className="border-b border-slate-100 last:border-0">
                          <td className="py-1 pr-2 font-semibold text-slate-900">{pt.label}</td>
                          <td className="py-1 px-2 text-right font-bold text-slate-900">
                            {pt.displayPrimary || `${pt.primaryValue}${chart.unit}`}
                          </td>
                          {chart.secondaryUnit && (
                            <td className="py-1 pl-2 text-right text-slate-700">
                              {pt.displaySecondary || (pt.secondaryValue !== undefined ? String(pt.secondaryValue) : "-")}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="space-y-1 border-t border-slate-100 pt-1.5 text-[14px] leading-snug text-slate-600 break-keep">
                  {authorityLines.slice(1).map((line, lIdx) => (
                    <p key={lIdx} className="m-0">
                      <KoreanSafeText text={/^참고/.test(line) ? line : `참고 · ${line}`} />
                    </p>
                  ))}
                  {hasOfficialInSeries && chart.sourceMode === "reference_benchmark" && (
                    <p className="m-0">
                      기준금리 외 항목은 총임대료 기준 당사 참고 예시(개별 매물 수익률과 별개)
                    </p>
                  )}
                  {String(chart.chartType).startsWith("molit_") && (
                    <p className="m-0">
                      주의: 최근 달(잠정)은 실거래 신고 기한(계약 후 30일) 전이라 추후 건수가 늘어날 수 있습니다.
                    </p>
                  )}
                </div>
              </div>
            </details>
          </div>
        )}

        {/* 4. 핵심 시사점 (저표본 컴팩트 카드에서는 8줄 과밀 방지를 위해 생략, 일반 차트는 1문장 압축) */}
        {compactInsightText && series.length > 0 && !isLowSampleCompact && !(isPreview && chart.sourceMode === "reference_benchmark") && (
          <div
            className="monthly-stat-check-box rounded-2xl border px-3 py-2 text-sm font-medium leading-relaxed break-keep"
            style={{
              backgroundColor: "rgba(236, 253, 245, 0.88)",
              borderColor: "rgba(5, 150, 105, 0.26)",
              color: "#064E3B",
            }}
          >
            <strong className="font-extrabold" style={{ color: "#065F46" }}>
              {audienceRole === "owner" ? "💡 건물주 체크포인트:" : "💡 매수자 체크포인트:"}
            </strong>{" "}
            <KoreanSafeText text={compactInsightText} />
          </div>
        )}

        {/* 5. 선택적 민간 리서치 참고 슬롯 (교보리얼코 / 메이트플러스 등) */}
        {chart.privateResearchNote && chart.privateResearchNote.trim() !== "" && (
          <div
            data-testid="monthly-stat-private-research"
            className="rounded-xl border px-3 py-2 text-sm font-semibold leading-relaxed break-keep"
            style={{
              backgroundColor: "rgba(248, 250, 252, 0.92)",
              borderColor: "rgba(15, 23, 42, 0.14)",
              color: "#334155",
            }}
          >
            <span className="font-extrabold text-[#1E3A8A]">
              [민간 리서치 참고
              {chart.privateResearchSource ? ` · ${chart.privateResearchSource}` : ""}]
            </span>{" "}
            {chart.privateResearchNote}
          </div>
        )}
      </div>
    </div>
  );
}
