"use client";

import React from "react";
import { Calendar } from "lucide-react";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import type { NewsletterToneStance } from "@/domain/magazine/news-channels";
import type { MarketTemperature } from "@/domain/magazine/types";
import { MARKET_TEMP_CONFIG } from "@/domain/magazine/types";
import {
  formatSingleLineTitle,
  sanitizeLiveSingleLineInput,
} from "@/domain/magazine/issue-clustering";
import { kstParts } from "@/lib/magazine/kst";
import {
  NEWSLETTER_CADENCE_META,
  buildNewsletterTitlePresets,
  deriveCadenceIssueMeta,
  type NewsletterCadence,
} from "@/lib/magazine/newsletter-cadence";

export interface AutoIssueMetadata {
  year: number;
  month: number;
  yearMonthLabel: string;
  slug: string;
  issueNumber: number;
}

/**
 * NL-14: 발행 호수와 주소 이름 입력칸을 기본 화면에서 숨기고,
 * 선택한 연·월(예: 2026년 11월)로부터 자동 생성한다.
 */
export function deriveAutoIssueMeta(
  year: number,
  month: number,
  baseYear = 2024,
): AutoIssueMetadata {
  const needsNow = !Number.isFinite(year) || year < 2020 || !Number.isFinite(month);
  const nowKst = needsNow ? kstParts() : null;
  const safeYear =
    Number.isFinite(year) && year >= 2020 ? Math.floor(year) : (nowKst?.year ?? 2026);
  const safeMonth = Number.isFinite(month)
    ? Math.max(1, Math.min(12, Math.floor(month)))
    : (nowKst?.month ?? 1);
  const mm = String(safeMonth).padStart(2, "0");
  const slug = `${safeYear}-${mm}`;
  const yearMonthLabel = `${safeYear}년 ${safeMonth}월호`;
  const issueNumber = Math.max(1, (safeYear - baseYear) * 12 + safeMonth);
  return {
    year: safeYear,
    month: safeMonth,
    yearMonthLabel,
    slug,
    issueNumber,
  };
}

export function parseYearMonthFromSlug(
  editionLabel?: string | null,
  fallbackDate?: Date,
): { year: number; month: number } {
  if (typeof editionLabel === "string") {
    const match = editionLabel.trim().match(/^(\d{4})-(\d{2})/);
    if (match) {
      return {
        year: Number(match[1]),
        month: Math.max(1, Math.min(12, Number(match[2]))),
      };
    }
  }
  const parts = kstParts(fallbackDate ?? new Date());
  return {
    year: parts.year,
    month: parts.month,
  };
}

export interface IssueMetadataFormProps {
  stepNumber?: number;
  year?: number;
  month?: number;
  onChangeYearMonth?: (meta: AutoIssueMetadata) => void;
  headline: string;
  onChangeHeadline: (value: string) => void;
  summary?: string;
  onChangeSummary?: (value: string) => void;
  brokerName?: string;
  marketTemp?: MarketTemperature | null;
  onChangeMarketTemp?: (value: MarketTemperature | null) => void;
  /** 발행 주기 (일간·주간·월간). 미지정 시 월간 */
  cadence?: NewsletterCadence;
  onChangeCadence?: (next: NewsletterCadence) => void;
  /** 일간·주간 기준 날짜 (KST YYYY-MM-DD) */
  issueDate?: string;
  onChangeIssueDate?: (next: string) => void;
  /** 거래 온도 프리셋 (전달 시 제목 추천 칩을 온도에 맞춰 반환) */
  toneStance?: NewsletterToneStance;
  /** 선택된 이슈·권역 근거 (과장된 추천 제목 억제용) */
  selectedIssues?: ReadonlyArray<{ title: string; sentiment?: string }>;
  regionFocus?: string;
  /** 표지에 시장 분위기 배지 표시 여부 */
  showMarketTempBadge?: boolean;
  onChangeShowMarketTempBadge?: (next: boolean) => void;
  /** true일 때 정형 4종 추천 제목 칩을 숨기고 AI 대안 제목만 접이식으로 표시 */
  hideStaticPresets?: boolean;
  /** AI 초안과 함께 생성된 대안 제목 목록 (최대 2개) */
  aiAlternativeHeadlines?: string[];
  /** 상단 요약 바가 주기·날짜 설정을 관리할 때 내부 날짜 카드 숨김 */
  hideScheduleCard?: boolean;
  /** 상단 요약 바/설정이 시장 분위기 카드를 관리할 때 내부 분위기 카드 숨김 */
  hideMoodCard?: boolean;
}

const YEAR_OPTIONS = [2025, 2026, 2027] as const;
const MONTH_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const MARKET_TEMP_LIST: readonly MarketTemperature[] = [
  "적극 매수",
  "선별 매수",
  "관망",
  "조정 대기",
  "위기 경계",
] as const;

export function IssueMetadataForm({
  stepNumber,
  year,
  month,
  onChangeYearMonth,
  headline,
  onChangeHeadline,
  summary: _summary = "",
  onChangeSummary: _onChangeSummary,
  brokerName,
  marketTemp = null,
  onChangeMarketTemp,
  cadence = "monthly",
  onChangeCadence: _onChangeCadence,
  issueDate,
  onChangeIssueDate,
  toneStance,
  selectedIssues,
  regionFocus,
  showMarketTempBadge = false,
  onChangeShowMarketTempBadge,
  hideStaticPresets = false,
  aiAlternativeHeadlines = [],
  hideScheduleCard = false,
  hideMoodCard = false,
}: IssueMetadataFormProps) {
  const [isMoodOpen, setIsMoodOpen] = React.useState<boolean>(() => Boolean(marketTemp));
  const [prevMarketTemp, setPrevMarketTemp] = React.useState<MarketTemperature | null>(marketTemp);
  if (marketTemp !== prevMarketTemp) {
    setPrevMarketTemp(marketTemp);
    if (marketTemp) {
      setIsMoodOpen(true);
    }
  }
  const [isScheduleOpen, setIsScheduleOpen] = React.useState<boolean>(false);
  const [clientNowKst, setClientNowKst] = React.useState<{
    year: number;
    month: number;
    dateStr: string;
  } | null>(null);
  React.useEffect(() => {
    const p = kstParts();
    const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
    setClientNowKst({
      year: p.year,
      month: p.month,
      dateStr: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    });
  }, []);
  const safeYear = typeof year === "number" ? year : (clientNowKst?.year ?? 2026);
  const safeMonth = typeof month === "number" ? month : (clientNowKst?.month ?? 1);
  const safeDateStr =
    issueDate ??
    clientNowKst?.dateStr ??
    `${safeYear}-${String(safeMonth).padStart(2, "0")}-01`;
  const autoMeta = deriveAutoIssueMeta(safeYear, safeMonth);
  const cadenceMeta = deriveCadenceIssueMeta(cadence, {
    year: safeYear,
    month: safeMonth,
    dateStr: safeDateStr,
  });
  const headlineTooLong = headline.trim().length > 45;
  const titlePresets = React.useMemo(
    () =>
      buildNewsletterTitlePresets(brokerName, cadence, safeMonth, toneStance, {
        selectedIssues,
        regionFocus,
      }),
    [brokerName, cadence, safeMonth, toneStance, selectedIssues, regionFocus],
  );

  const handleYearChange = (nextYear: number) => {
    const nextMeta = deriveAutoIssueMeta(nextYear, safeMonth);
    onChangeYearMonth?.(nextMeta);
  };

  const handleMonthChange = (nextMonth: number) => {
    const nextMeta = deriveAutoIssueMeta(safeYear, nextMonth);
    onChangeYearMonth?.(nextMeta);
  };

  return (
    <section
      data-testid="issue-metadata-form"
      aria-label="뉴스레터 표지 기본 정보"
      className={`${WORKBENCH_V4.sectionCard} text-[#1D1D1F]`}
    >
      <div className={WORKBENCH_V4.sectionHeader}>
        <label
          htmlFor="newsletter-headline-input"
          className={`flex items-center gap-2 ${WORKBENCH_V4.sectionTitle}`}
        >
          {stepNumber !== undefined && (
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EBF3FF] text-[#1D4ED8] border border-[#BFDBFE]/80 text-sm font-extrabold tabular-nums"
              aria-hidden="true"
            >
              {stepNumber}
            </span>
          )}
          <span>표지 제목</span>
        </label>
        {!hideScheduleCard && (
          <span
            data-testid="auto-issue-badge"
            className="rounded border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-sm font-bold text-[#334155]"
          >
            {cadence === "monthly"
              ? `${autoMeta.yearMonthLabel} · 제${autoMeta.issueNumber}호`
              : `${cadenceMeta.yearMonthLabel} · ${cadenceMeta.rangeLabel}`}
          </span>
        )}
      </div>

      <div className="p-4 sm:p-5 space-y-3.5">
        {/* 1. 표지 제목 (4중 테두리 제거 -> 단일 입력창) */}
        <div className="space-y-2.5">
          <div className="relative">
            <input
              id="newsletter-headline-input"
              type="text"
              data-v4-input="true"
              value={headline}
              onChange={(e) => onChangeHeadline(sanitizeLiveSingleLineInput(e.target.value, 60))}
              onBlur={() => {
                const edgeTrimmed = headline.trim();
                if (edgeTrimmed !== headline) {
                  onChangeHeadline(edgeTrimmed);
                }
              }}
              placeholder="예: 금리 인하 기대감 속 강남 중소형 빌딩 매수 흐름"
              className={`${WORKBENCH_V4.inputWell} min-h-[48px] whitespace-nowrap overflow-hidden text-ellipsis pl-3.5 pr-12 py-2.5`}
            />
            {headline.length > 0 && (
              <button
                type="button"
                data-testid="clear-headline-btn"
                aria-label="입력 지우기"
                title="입력 지우기"
                onClick={() => onChangeHeadline("")}
                className="absolute right-1 top-1/2 -translate-y-1/2 z-10 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-[#515154] hover:bg-slate-100 hover:text-[#1D1D1F] cursor-pointer"
              >
                <span aria-hidden="true" className="text-lg font-bold leading-none">
                  ×
                </span>
              </button>
            )}
          </div>
          {headlineTooLong && (
            <p
              role="status"
              data-testid="headline-length-hint"
              className="text-sm font-bold text-[#92400E]"
            >
              제목이 길어요 – 45자 이내로 줄이면 모바일에서 한눈에 들어옵니다
            </p>
          )}

          {/* 정형 추천 제목 칩 (standalone 하위 호환용) vs AI 대안 제목 2개 접이식 토글 */}
          {!hideStaticPresets ? (
            <div
              data-testid="newsletter-title-presets"
              className="pt-1 space-y-1.5"
            >
              <p className="text-sm font-bold text-[#334155]">
                추천 제목
              </p>
              <div className="flex flex-wrap gap-1.5">
                {titlePresets.map((preset, idx) => {
                  const selected = headline.trim() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`title-preset-chip-${idx}`}
                      onClick={() => onChangeHeadline(formatSingleLineTitle(preset, 50))}
                      className={`min-h-[44px] rounded-md border px-3 py-1.5 text-left text-sm font-bold transition-colors cursor-pointer ${
                        selected
                          ? "border-[#1E293B] bg-[#1E293B] text-white"
                          : "border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F1F5F9]"
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            aiAlternativeHeadlines.length > 0 && (
              <details
                data-testid="newsletter-ai-alt-titles"
                className="pt-1 text-sm"
              >
                <summary className="inline-flex min-h-[44px] items-center gap-1.5 font-bold text-[#1D4ED8] hover:underline cursor-pointer select-none">
                  <span>다른 제목 제안 ({aiAlternativeHeadlines.length}) ▾</span>
                </summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {aiAlternativeHeadlines.slice(0, 2).map((alt, idx) => {
                    const selected = headline.trim() === alt.trim();
                    return (
                      <button
                        key={`${alt}-${idx}`}
                        type="button"
                        data-testid={`ai-alt-title-${idx}`}
                        onClick={() => onChangeHeadline(formatSingleLineTitle(alt, 50))}
                        className={`min-h-[44px] rounded-md border px-3 py-1.5 text-left text-sm font-bold transition-colors cursor-pointer ${
                          selected
                            ? "border-[#1D4ED8] bg-blue-50 text-[#1E3A8A]"
                            : "border-[#CBD5E1] bg-white text-[#1D1D1F] hover:bg-[#F1F5F9]"
                        }`}
                      >
                        {alt}
                      </button>
                    );
                  })}
                </div>
              </details>
            )
          )}
        </div>

        {/* 2. 발행 호수 · 날짜 설정 */}
        {!hideScheduleCard && (
        <div className="rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="h-4 w-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
              <span className="text-sm font-bold text-[#1D1D1F]">
                이번 호:{" "}
                <span className="text-[#1D4ED8]">
                  {NEWSLETTER_CADENCE_META[cadence].label} ·{" "}
                  {cadence === "monthly" ? autoMeta.yearMonthLabel : cadenceMeta.yearMonthLabel}
                </span>
              </span>
            </div>
            <button
              type="button"
              id="newsletter-issue-schedule-toggle"
              data-testid="toggle-issue-schedule-btn"
              aria-expanded={isScheduleOpen}
              onClick={() => setIsScheduleOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-[#F1F5F9] transition cursor-pointer shrink-0"
            >
              <span>{isScheduleOpen ? "날짜 접기 ▴" : "날짜 바꾸기 ▾"}</span>
            </button>
          </div>
          <p data-testid="cadence-guidance-text" className="text-sm font-medium text-[#515154]">
            {cadence === "daily"
              ? "일간 브리핑 안내: 당일 시장 브리핑과 검증된 핵심 이슈를 짧고 빠르게 공개합니다."
              : cadence === "weekly"
                ? "주간 브리핑 안내: 월~일 한 주 핵심 이슈와 추천 매물을 정리해 정기 발송에 적합합니다."
                : "월간 부동산뉴스 안내: 월간 통계 2선과 핵심 이슈·추천 매물을 종합 리포트로 공개합니다."}
          </p>

          <div className={isScheduleOpen ? "space-y-3 pt-1" : "hidden"}>
            {cadence === "monthly" ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="newsletter-issue-year"
                    className="block text-sm font-bold text-[#334155] mb-1"
                  >
                    연도
                  </label>
                  <select
                    id="newsletter-issue-year"
                    data-v4-input="true"
                    value={autoMeta.year}
                    onChange={(e) => handleYearChange(Number(e.target.value))}
                    className="w-full min-h-[48px] rounded-md border border-[#94A3B8] bg-white px-3 py-2 text-base font-bold text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                  >
                    {YEAR_OPTIONS.map((y) => (
                      <option key={y} value={y}>
                        {y}년
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="newsletter-issue-month"
                    className="block text-sm font-bold text-[#334155] mb-1"
                  >
                    월
                  </label>
                  <select
                    id="newsletter-issue-month"
                    data-v4-input="true"
                    value={autoMeta.month}
                    onChange={(e) => handleMonthChange(Number(e.target.value))}
                    className="w-full min-h-[48px] rounded-md border border-[#94A3B8] bg-white px-3 py-2 text-base font-bold text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}월
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="newsletter-issue-date"
                  className="block text-sm font-bold text-[#334155] mb-1"
                >
                  날짜 선택
                </label>
                <input
                  id="newsletter-issue-date"
                  data-testid="newsletter-issue-date"
                  data-v4-input="true"
                  type="date"
                  value={cadenceMeta.cadence === "weekly" ? (issueDate ?? cadenceMeta.dateStr) : cadenceMeta.dateStr}
                  onChange={(e) => onChangeIssueDate?.(e.target.value)}
                  className="w-full min-h-[48px] rounded-md border border-[#94A3B8] bg-white px-3 py-2 text-base font-bold text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
                {cadence === "weekly" && (
                  <p className="mt-1 text-sm font-medium text-[#515154]">
                    {cadenceMeta.rangeLabel} (월~일) 한 주 소식을 담습니다.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
        )}

        {/* 3. 시장 분위기 배지 선택 */}
        {!hideMoodCard && onChangeMarketTemp && (
          <div className="rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="toggle-market-temp-btn"
                aria-expanded={isMoodOpen}
                onClick={() => setIsMoodOpen((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-[#F1F5F9] transition cursor-pointer"
              >
                <span>
                  {marketTemp
                    ? `표지 분위기 · ${marketTemp}`
                    : "표지 분위기 (선택)"}
                </span>
                <span aria-hidden="true">{isMoodOpen ? "▴" : "▾"}</span>
              </button>
              {marketTemp && (
                <button
                  type="button"
                  onClick={() => onChangeMarketTemp(null)}
                  className="min-h-[44px] rounded-md px-3 text-sm font-bold text-[#515154] hover:bg-white cursor-pointer"
                >
                  선택 해제
                </button>
              )}
            </div>
            <label
              htmlFor="newsletter-show-market-temp-badge"
              data-testid="show-market-temp-badge-label"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] cursor-pointer select-none hover:bg-[#F1F5F9]"
            >
              <input
                id="newsletter-show-market-temp-badge"
                data-testid="show-market-temp-badge-checkbox"
                type="checkbox"
                checked={Boolean(showMarketTempBadge)}
                onChange={(e) => onChangeShowMarketTempBadge?.(e.target.checked)}
                className="h-4 w-4 rounded border-[#94A3B8] accent-[#1D4ED8]"
              />
              <span>표지에 &apos;요즘 시장 분위기&apos; 한 줄 넣기</span>
            </label>
            <div className={isMoodOpen ? "pt-1" : "hidden"}>
              <div
                role="group"
                aria-label="이번 달 시장 분위기 선택"
                className="grid grid-cols-2 sm:grid-cols-5 gap-2"
              >
                {MARKET_TEMP_LIST.map((temp) => {
                  const cfg = MARKET_TEMP_CONFIG[temp];
                  const isSelected = marketTemp === temp;
                  return (
                    <button
                      key={temp}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onChangeMarketTemp(isSelected ? null : temp)}
                      className={`min-h-[44px] rounded-md border px-3 py-2 text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        isSelected
                          ? "border-[#1E293B] bg-[#1E293B] text-white"
                          : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                      }`}
                    >
                      <span aria-hidden="true">{cfg.emoji}</span>
                      <span>{temp}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
