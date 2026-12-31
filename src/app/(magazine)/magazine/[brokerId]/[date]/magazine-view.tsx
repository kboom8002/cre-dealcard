/**
 * MagazineView — 매거진 뷰어 **Server Component 셸** (E-03 U-06)
 *
 * - 훅/'use client' 없음: 본문(표지·브리핑·현장노트·테마·매물·시장데이터 …)은 서버에서 HTML 로 렌더되고
 *   클라이언트 번들에는 상호작용 섬만 들어간다.
 *     · ViewerTrackProvider  — 분석(섹션 노출/체류) + `[data-track]` 클릭 위임
 *     · SubscribeCard (variant="minimal") — 하단 최소형 뉴스레터 신청 옵트인
 *     · DealInquirySheet                  — 매물 문의 바텀시트
 * - 섬에는 직렬화 가능한 최소 props 만 내려준다(함수·Set 금지). 클릭 추적은 `data-track*` 속성으로 위임한다.
 * - 에디터 미리보기(클라이언트 페이지)에서 import 해도 동작하도록 훅을 쓰지 않는다.
 * - M2-20(테마 LLM 중복 호출)은 뷰어가 읽기 전용 GET 이라 LLM 호출 자체가 없어 해당 없음(N/A).
 */
import React from "react";
import { Newspaper } from "lucide-react";
import { SubscribeCard } from "@/components/magazine/SubscribeCard";
import { SubscriberShareButton } from "@/components/magazine/SubscriberShareButton";
import { MonthlyGlassStatCard, formatStatRegionLabel } from "@/components/magazine/MonthlyGlassStatCard";
import { MarketDataStripBox } from "@/components/magazine/MarketDataStripBox";
import type { MarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";
import { KoreanSafeText } from "@/components/common/KoreanSafeText";
import { MonthlySecondaryChartToggle } from "@/components/magazine/MonthlySecondaryChartToggle";
import { ActionCardView } from "@/components/im/action-card-view";
import { PoweredByBadge } from "@/components/ui/PoweredByBadge";
import { EmptyState } from "@/components/ui/empty-state";
import { InitialAvatar } from "@/components/magazine/InitialAvatar";
import { resolveCanonicalPublisherDisplay } from "@/domain/magazine/news-channels";
import { TrackingNotice } from "@/components/magazine/TrackingNotice";
import { DealInquirySheet } from "@/components/magazine/DealInquirySheet";
import { ReaderFontScaleToggle } from "@/components/magazine/ReaderFontScaleToggle";
import { ViewerTrackProvider } from "@/components/magazine/viewer-track";
import { Section, RichBriefing } from "@/components/magazine/viewer-primitives";
import {
  FieldNoteSection,
  NewsSection,
  TaxClinicSection,
  BrokerProfileSection,
  BrokerStatutoryFooter,
} from "@/components/magazine/viewer-sections";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "@/domain/magazine/types";
import { resolveEditionPublicDateAndHeader } from "@/lib/magazine/edition-public-date";
import { isMagazineSendEnabled } from "@/lib/magazine/send-flags";
import {
  resolveCanonicalAreaLabel,
  resolveCanonicalAssetUse,
} from "@/lib/deal-card/canonical-summary";
import { formatPriceRange } from "@/lib/deal-card/price-band";
import { sanitizeStatutoryField } from "@/lib/legal/broker-statutory-disclosure";
import {
  buildMagazineTitle,
  cleanScoreText,
  formatPriceKo,
  formatReaderMarketStatusLabel,
  hasAnyViewerContent,
  hasScoreEvidence,
  isSectionEnabled,
  parseViewerTarget,
  pickTopNews,
  sanitizeDealAddress,
  taxVisibleForTarget,
} from "@/lib/magazine/view-helpers";

// ── Types ────────────────────────────────────────────────────────────
interface MagazineViewProps {
  data: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** 정규(canonical) slug — 분석·설문·공유·구독에 사용 */
  brokerId: string;
  /** 서버가 해석한 broker slug (없으면 null → slug 의존 버튼 숨김). T3-07 */
  brokerSlug?: string | null;
  date: string;
  /** 서버에서 formatKoreanDate 로 계산한 표시용 날짜 (hydration 일치) */
  dateLabel?: string;
  brokerVibe?: Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** 에디터 미리보기: 분석 비콘/설문/구독 제출 비활성 */
  preview?: boolean;
  /**
   * 독자 타깃(all|buyer|seller). 서버가 `searchParams.target` 을 읽어 내려준다 (hydration 불일치 제거).
   * 에디터 미리보기처럼 전달하지 않으면 'all'.
   */
  target?: string;
  /** 발송 링크(?sid=) 검증으로 확인된 기존 활성 구독자 여부 — true 시 하단 신청 폼 숨김 */
  isSubscribedViewer?: boolean;
  /** WP-P1-3: ?sid= 서명 검증을 통과한 활성 구독자에게만 표시되는 맞춤 권역 브리핑 */
  personalizedInsert?: string | null;
}

export type MagazineData = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const UUID_PREFIX_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

// ── Main Component ───────────────────────────────────────────────────
export function MagazineView({
  data, brokerId, brokerSlug = null, date, dateLabel: dateLabelProp, brokerVibe, preview = false, target: targetProp, isSubscribedViewer = false, personalizedInsert = null,
}: MagazineViewProps) {
  const broker = (data.broker as Record<string, any>) ?? {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const brokerName: string = typeof broker.name === "string" && broker.name.trim() ? broker.name : "중개사";
  const brokerCompany =
    sanitizeStatutoryField(broker.company, "officeName") ||
    sanitizeStatutoryField(broker.officeName, "officeName") ||
    sanitizeStatutoryField(brokerVibe?.company, "officeName") ||
    sanitizeStatutoryField(brokerVibe?.office_name, "officeName");
  const brokerOfficeAddress =
    sanitizeStatutoryField(broker.officeAddress, "address") ||
    sanitizeStatutoryField(broker.office_address, "address") ||
    sanitizeStatutoryField(brokerVibe?.office_address, "address") ||
    sanitizeStatutoryField(brokerVibe?.officeAddress, "address");
  const brokerOfficeRegNumber =
    sanitizeStatutoryField(broker.officeRegNumber, "regNo") ||
    sanitizeStatutoryField(broker.office_reg_number, "regNo") ||
    sanitizeStatutoryField(broker.registrationNo, "regNo") ||
    sanitizeStatutoryField(brokerVibe?.office_reg_number, "regNo") ||
    sanitizeStatutoryField(brokerVibe?.officeRegNumber, "regNo");
  const brokerRepresentativeName =
    sanitizeStatutoryField(broker.representativeName, "name") ||
    sanitizeStatutoryField(broker.representative_name, "name") ||
    sanitizeStatutoryField(brokerVibe?.representative_name, "name") ||
    sanitizeStatutoryField(brokerVibe?.representativeName, "name");
  const brokerPhone =
    sanitizeStatutoryField(broker.phone, "phone") ||
    sanitizeStatutoryField(brokerVibe?.phone, "phone");
  const rawMarketTemp =
    typeof data.market_temp === "string"
      ? data.market_temp.trim()
      : typeof data.marketTemp === "string"
        ? data.marketTemp.trim()
        : "";
  const showMarketTempBadge =
    (data.show_market_temp_badge === true || data.showMarketTempBadge === true) &&
    rawMarketTemp.length > 0;
  const dateLabel =
    dateLabelProp ??
    resolveEditionPublicDateAndHeader({
      cadence: data.cadence,
      editionType: data.kind ?? data.edition_type,
      editionLabel: data.edition_label ?? data.weekLabel,
      issueDate: data.issueDate,
      publishedAt: data.published_at ?? data.publishedAt,
      createdAt: data.created_at,
      urlDate: date,
    }).displayDateLabel;
  const target = targetProp !== undefined ? parseViewerTarget(targetProp) : parseViewerTarget(data.target_segment);
  const audienceRole: "buyer" | "owner" =
    target === "seller" || data.audienceRole === "owner" || data.audience_role === "owner"
      ? "owner"
      : "buyer";
  const scoreEvidence = hasScoreEvidence(data);
  const title = buildMagazineTitle(cleanScoreText(data.headline as string | null | undefined, scoreEvidence), broker.name);

  const briefingText = cleanScoreText((data.briefing as string | undefined) ?? "", scoreEvidence);
  const accent = (data.themeColor as string | undefined) || (data.theme_color as string | undefined) || "#059669";
  const coverImageUrl = data.cover_image_url as string | null | undefined;

  // ── Field note (v11.5: 브리핑과 공존 허용 · 빈 값일 때만 비노출 · content.brokerDeskComment 우선) ──
  const rawFieldNote = (data.field_note as Record<string, string> | null | undefined) ?? {};
  const fieldNote: Record<string, string> = Object.fromEntries(
    Object.entries(rawFieldNote).map(([k, v]) => [k, typeof v === "string" ? (cleanScoreText(v, scoreEvidence) as string) : v]),
  );
  if (typeof data.brokerDeskComment === "string" && data.brokerDeskComment.trim().length > 0) {
    fieldNote.comment = cleanScoreText(data.brokerDeskComment.trim(), scoreEvidence) as string;
  }
  const normBriefing = briefingText.replace(/\s+/g, " ").trim();
  const normFieldComment = String(fieldNote.comment ?? "").replace(/\s+/g, " ").trim();
  const hasOtherFieldNoteRows = !!(
    String(fieldNote.question ?? "").trim() ||
    String(fieldNote.buyerReaction ?? "").trim() ||
    String(fieldNote.sellerReaction ?? "").trim() ||
    String(fieldNote.marketJudgment ?? "").trim()
  );
  const isDuplicateSingleCommentNote =
    !hasOtherFieldNoteRows &&
    Boolean(normFieldComment) &&
    Boolean(normBriefing) &&
    (normBriefing === normFieldComment ||
      normBriefing.includes(normFieldComment) ||
      normFieldComment.includes(normBriefing));
  const hasFieldNote = !!(
    hasOtherFieldNoteRows ||
    (normFieldComment && !isDuplicateSingleCommentNote)
  );

  // ── Deals ──
  const featuredDeals: any[] = Array.isArray(data.featured_deals) ? data.featured_deals : Array.isArray(data.dealHighlights) ? data.dealHighlights : []; // eslint-disable-line @typescript-eslint/no-explicit-any

  // ── Cadence Kind & AXIOS Unit Issues ──
  const editionKind =
    typeof data.kind === "string"
      ? data.kind
      : typeof data.edition_type === "string"
      ? data.edition_type
      : typeof data.editionType === "string"
      ? data.editionType
      : "weekly";
  const unitIssues: AxiosUnitIssue[] = Array.isArray(data.unit_issues)
    ? data.unit_issues
    : Array.isArray(data.unitIssues)
    ? data.unitIssues
    : [];

  // ── Monthly Top-2 Charts (월간 전용 + 유효한 시계열이 있을 때만 노출) ──
  const rawMonthlyCharts = Array.isArray(data.monthlyCharts)
    ? data.monthlyCharts
    : Array.isArray(data.monthly_charts)
    ? data.monthly_charts
    : [];
  const validMonthlyCharts: MonthlyRegionalChart[] =
    editionKind === "monthly"
      ? (rawMonthlyCharts as MonthlyRegionalChart[])
          .filter(
            (c) =>
              c &&
              typeof c === "object" &&
              typeof c.title === "string" &&
              c.isPlaceholder !== true &&
              Array.isArray(c.series) &&
              c.series.length > 0,
          )
          .slice(0, 2)
          .map((c) => ({
            ...c,
            title: c.title
              .replace(/기업\s*신규\s*대출금리\s*vs\s*기준금리\s*비교/g, "기업 대출금리와 기준금리")
              .replace(/\s*\((?:0-?기점\s*비례축|\d+(?:\.\d+)?~\d+(?:\.\d+)?%?\s*축)\)/g, "")
              .trim(),
          }))
      : [];

  // ── News & Market Data Strip ──
  const topNews = pickTopNews(data);
  const hasNewsOrUnitIssues = topNews.length > 0 || unitIssues.length > 0;
  const rawMarketDataStrip = data.marketDataStrip ?? data.market_data_strip;
  const marketDataStrip: MarketDataStripV12 | null =
    rawMarketDataStrip &&
    typeof rawMarketDataStrip === "object" &&
    Array.isArray((rawMarketDataStrip as MarketDataStripV12).rows) &&
    (rawMarketDataStrip as MarketDataStripV12).rows.length > 0
      ? (rawMarketDataStrip as MarketDataStripV12)
      : null;
  const outlinkHeadlines = Array.isArray(data.outlinkHeadlines)
    ? data.outlinkHeadlines
    : Array.isArray(data.outlink_headlines)
      ? data.outlink_headlines
      : [];

  // ═══════════════════════════════════════════════════════════════════
  //  섹션 렌더러 (제목 + 시장브리핑 + 이슈 + 매물 + 연락처 + 뉴스레터 신청)
  // ═══════════════════════════════════════════════════════════════════

  const cadenceMastheadLabel = "부동산뉴스";

  const renderAiBriefing = () => (
    <Section>
      <div
        data-testid="viewer-market-briefing"
        className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-xs break-keep [overflow-wrap:anywhere] tabular-nums"
      >
        <div aria-hidden="true" className="h-1 w-full bg-[#0F172A]" />
        <div className="p-3.5 sm:p-5">
          <RichBriefing text={briefingText} />
        </div>
      </div>
    </Section>
  );

  const renderFieldNote = () => (
    <Section>
      <FieldNoteSection fieldNote={fieldNote} brokerName={brokerName} company={broker.company ?? null} />
    </Section>
  );

  const renderFeaturedDeals = () => (
    <Section>
      <div className="space-y-3">
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center rounded-lg bg-[#0F172A] px-2.5 py-0.5 text-sm font-extrabold text-amber-300">
                딜카드 추천 매물
              </span>
              {featuredDeals.length > 1 && (
                <span
                  data-deals-counter=""
                  data-deals-total={featuredDeals.length}
                  className="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-sm font-bold text-amber-950 tabular-nums"
                >
                  1 / {featuredDeals.length}
                </span>
              )}
            </div>
            {featuredDeals.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-carousel-dir="prev"
                  aria-label="이전 매물 보기"
                  className="inline-flex h-11 min-h-11 min-w-11 items-center justify-center rounded-xl border border-amber-300 bg-white px-2.5 text-sm font-bold text-amber-950 hover:bg-amber-50"
                >
                  ◀ 이전
                </button>
                <button
                  type="button"
                  data-carousel-dir="next"
                  aria-label="다음 매물 보기"
                  className="inline-flex h-11 min-h-11 min-w-11 items-center justify-center rounded-xl border border-amber-300 bg-white px-2.5 text-sm font-bold text-amber-950 hover:bg-amber-50"
                >
                  다음 ▶
                </button>
              </div>
            )}
          </div>
          <p className="mt-1.5 text-sm font-medium text-slate-700 break-keep [overflow-wrap:anywhere]">
            위 시장 흐름과 함께 살펴보실 수 있는 담당 중개사무소 추천 매물입니다.
          </p>
        </div>

        <ul
          data-deals-carousel=""
          className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2"
        >
          {featuredDeals.map((deal, i) => {
            const safeAddress = sanitizeDealAddress(deal.address);
            const rawPriceWon =
              typeof deal.priceWon === "number" && deal.priceWon > 0
                ? deal.priceWon
                : typeof deal.price === "number" && deal.price > 0
                ? deal.price
                : null;
            const explicitBand =
              typeof deal.priceBand === "string" && deal.priceBand.trim()
                ? deal.priceBand.trim()
                : typeof deal.price_band === "string" && deal.price_band.trim()
                ? deal.price_band.trim()
                : null;
            const rawPriceLabel =
              explicitBand ||
              (rawPriceWon ? formatPriceRange(rawPriceWon) : formatPriceKo(deal.price));
            const cleanedPriceLabel =
              typeof rawPriceLabel === "string"
                ? rawPriceLabel
                    .replace(/\s*\([^)]*(?:폴백|초단문|비공개\s*·)[^)]*\)/g, "")
                    .trim()
                : "";
            const priceDisplay =
              cleanedPriceLabel && cleanedPriceLabel !== "-" ? cleanedPriceLabel : "가격 협의";

            const quadArea =
              resolveCanonicalAreaLabel({
                posture: deal.posture,
                explicitAreaLabel: deal.areaLabel,
                gfaSqm:
                  deal.grossFloorAreaM2 ??
                  deal.gross_floor_area_m2 ??
                  deal.total_gross_area_sqm ??
                  deal.total_gross_area_m2,
                landSqm: deal.landAreaM2 ?? deal.land_area_m2 ?? deal.land_area_sqm,
                gfaPyeong: deal.grossFloorAreaPyeong ?? deal.gross_floor_area_pyeong,
                landPyeong: deal.landAreaPyeong ?? deal.land_area_pyeong,
              }) || "규모 상세확인";

            const quadRegion =
              (typeof deal.areaSignal === "string" && deal.areaSignal.trim()) ||
              safeAddress ||
              "서울 주요권역";
            const quadUse = resolveCanonicalAssetUse({
              mainPurpose: deal.mainPurpose ?? deal.main_purpose,
              assetType: deal.assetType ?? deal.asset_type,
              fallbackUse: "근린생활시설",
            });

            const rawInvestmentPoint =
              deal.headline ||
              deal.investmentPoint ||
              deal.point ||
              "핵심 상권 매물 · 딜카드에서 세부 특징 확인";
            const investmentPoint = String(rawInvestmentPoint)
              .replace(/,?\s*현장\s*안내\s*01[0-9][-\s0-9]*/g, "")
              .replace(/01[016789][-\s.]?\d{2,4}(?:[-\s.]?\d{2,4})?/g, "")
              .replace(/스타벅스/g, "대형 카페")
              .replace(/([가-힣0-9]+(?:동|가|읍|면|리))\s+\d+(?:-\d+)?(?:\s*외\s*\d+\s*필지)?/g, "$1 일대")
              .replace(/\s*\([^)]*(?:폴백|초단문)[^)]*\)/g, "")
              .replace(/\s+/g, " ")
              .replace(/^[,·\s]+|[,·\s]+$/g, "")
              .trim() || "핵심 상권 매물 · 딜카드에서 세부 특징 확인";

            const dealIdStr = String(deal.id ?? i);
            const isUuidDeal = UUID_PREFIX_RE.test(dealIdStr);
            const dealCardHref = isUuidDeal
              ? `/dc/${encodeURIComponent(dealIdStr)}`
              : `#deal-inquiry-${encodeURIComponent(dealIdStr)}`;

            const hasExplicitIm =
              deal.hasIm === true ||
              (typeof deal.imUrl === "string" && deal.imUrl.trim().length > 0);
            const inquiryProps = isUuidDeal
              ? {}
              : {
                  "data-deal-inquiry": "true",
                  "data-deal-id": String(deal.id ?? ""),
                  "data-deal-asset": quadUse,
                  "data-deal-address": safeAddress,
                  "data-deal-price": priceDisplay,
                  "data-deal-signal": quadRegion,
                  "data-deal-has-im": String(hasExplicitIm),
                  ...(typeof deal.imUrl === "string" && deal.imUrl.trim()
                    ? { "data-deal-im-url": deal.imUrl.trim() }
                    : {}),
                };

            return (
              <li
                key={i}
                className="block w-full shrink-0 snap-start overflow-hidden rounded-2xl border-2 border-amber-400/75 bg-white shadow-sm transition-all duration-300 hover:border-amber-500"
              >
                <a
                  href={dealCardHref}
                  target={isUuidDeal ? "_blank" : undefined}
                  rel={isUuidDeal ? "noopener noreferrer" : undefined}
                  {...inquiryProps}
                  data-testid="newsletter-dealcard-thumb"
                  data-track-click="featured_deal"
                  data-track="listing_click"
                  data-track-listing-id={deal.id}
                  data-track-from="featured"
                  className="block min-h-12"
                >
                  {/* 검은 바탕 2×2 딜카드 썸네일 그대로 노출 */}
                  <div
                    data-theme-lock="dark"
                    className="grid grid-cols-2 grid-rows-2 aspect-[1200/630] w-full bg-[#0F172A] text-white"
                  >
                    <div className="flex items-center justify-center border-b border-r border-slate-400/25 px-3 py-2 text-center">
                      <span className="line-clamp-2 text-base font-extrabold text-slate-50 leading-snug">
                        {quadRegion}
                      </span>
                    </div>
                    <div className="flex items-center justify-center border-b border-slate-400/25 px-3 py-2 text-center">
                      <span className="line-clamp-2 text-base font-extrabold text-sky-400 leading-snug">
                        {quadUse}
                      </span>
                    </div>
                    <div className="flex items-center justify-center border-r border-slate-400/25 px-3 py-2 text-center">
                      <span className="line-clamp-2 text-base font-extrabold text-slate-200 leading-snug tabular-nums">
                        {quadArea}
                      </span>
                    </div>
                    <div className="flex items-center justify-center px-3 py-2 text-center">
                      <span className="line-clamp-2 text-[17px] font-extrabold text-amber-400 leading-snug tabular-nums">
                        {priceDisplay}
                      </span>
                    </div>
                  </div>

                  {/* 하단 골드 포인트: 핵심 특징(2줄 완독) + 딜카드 이동 안내 */}
                  <div className="flex items-center justify-between gap-2 bg-amber-50/90 px-3.5 py-2.5 border-t border-amber-300">
                    <p className="nl-deal-comment min-w-0 flex-1 line-clamp-2 text-sm font-extrabold text-slate-900 leading-snug">
                      <KoreanSafeText text={investmentPoint} />
                    </p>
                    <span className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-sm font-extrabold text-slate-950">
                      딜카드 보기 ›
                    </span>
                  </div>
                </a>

                {deal.actionCard && (
                  <div className="border-t border-amber-200 px-3.5 pb-3 pt-2">
                    <ActionCardView actionCard={deal.actionCard} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </Section>
  );

  const specialties = [
    ...strArray(brokerVibe?.specialty_regions ?? broker.specialtyRegions),
    ...strArray(brokerVibe?.specialty_assets ?? broker.specialtyAssets),
  ];

  const sectionNode = (id: string): React.ReactNode => {
    switch (id) {
      case "market_data":
        return editionKind === "monthly" && (validMonthlyCharts.length > 0 || data.monthlyDashboard) ? (
          <Section>
            <div
              data-testid="monthly-regional-charts-section"
              className="space-y-3"
            >
              {validMonthlyCharts.length > 0 && (() => {
                const isLowSampleChart = (c: MonthlyRegionalChart): boolean => {
                  if (!String(c.chartType || "").startsWith("molit_")) return false;
                  const pts = Array.isArray(c.series) ? c.series : [];
                  if (pts.length < 4) return false;
                  const closed = pts.filter((pt) => !/잠정/.test(pt.label));
                  const hasLow = closed.some(
                    (pt) => pt.primaryValue < 3 || /부족|미산출/.test(pt.displaySecondary ?? ""),
                  );
                  if (!hasLow) return false;
                  const validClosed = closed.filter(
                    (pt) =>
                      pt.primaryValue >= 3 &&
                      !/부족|없음|미산출/.test(pt.displaySecondary ?? ""),
                  ).length;
                  return validClosed <= 2 || closed.length - validClosed >= 4;
                };
                const drawnGraphCount = validMonthlyCharts.filter((c) => !isLowSampleChart(c)).length;
                const firstIsLowSample = isLowSampleChart(validMonthlyCharts[0]!);
                const monthlyHeading = firstIsLowSample
                  ? "이달의 주요 시장 지표"
                  : drawnGraphCount === validMonthlyCharts.length
                    ? `이달의 주요 시장 그래프 ${validMonthlyCharts.length}선`
                    : drawnGraphCount > 0
                      ? `이달의 주요 시장 지표 · 그래프 ${drawnGraphCount}선`
                      : "이달의 주요 시장 지표 요약";
                return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      {monthlyHeading}
                    </h2>
                    <span className="text-sm font-semibold text-slate-700">
                      {formatStatRegionLabel(validMonthlyCharts[0]?.regionLabel) || "주요 권역"}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {validMonthlyCharts.map((chart, idx) => {
                      const cardEl = (
                        <MonthlyGlassStatCard
                          key={chart.id || idx}
                          index={idx}
                          chart={chart}
                          size="viewer"
                          audienceRole={audienceRole}
                          previousInsightText={idx > 0 ? validMonthlyCharts[idx - 1]?.buyerImplication : undefined}
                          cardTestId={`viewer-monthly-chart-card-${idx}`}
                          sourceTestId={`viewer-monthly-chart-source-${idx}`}
                        />
                      );
                      if (idx === 1 && !firstIsLowSample) {
                        const compactHint = chart.highlightMetric?.value
                          ? ` (${chart.highlightMetric.value})`
                          : "";
                        return (
                          <MonthlySecondaryChartToggle
                            key={chart.id || idx}
                            title={chart.title}
                            compactHint={compactHint}
                          >
                            {cardEl}
                          </MonthlySecondaryChartToggle>
                        );
                      }
                      return cardEl;
                    })}
                  </div>
                </>
                );
              })()}
              {data.monthlyDashboard && typeof data.monthlyDashboard === "object" && (() => {
                const rawChecklistRows = Array.isArray((data.monthlyDashboard as { checklistRows?: unknown }).checklistRows)
                  ? ((data.monthlyDashboard as {
                      checklistRows: Array<{
                        categoryCode: string;
                        categoryLabel: string;
                        status: string;
                        summaryText: string;
                        metricValue?: string;
                      }>;
                    }).checklistRows)
                  : [];
                const activeChecklistRows = rawChecklistRows.filter(
                  (row) => row.status !== "소식 없음" && !/확정\s*소식이\s*없었습니다/.test(String(row.summaryText || "")),
                );
                const upcomingSchedule = Array.isArray((data.monthlyDashboard as { upcomingSchedule?: unknown }).upcomingSchedule)
                  ? ((data.monthlyDashboard as {
                      upcomingSchedule: Array<{ id: string; dateYmd: string; title: string; certainty?: string }>;
                    }).upcomingSchedule)
                  : [];
                if (activeChecklistRows.length === 0 && upcomingSchedule.length === 0) {
                  return null;
                }
                return (
                  <div
                    data-testid="monthly-dashboard-checklist"
                    className="rounded-2xl border border-slate-300 bg-white p-4 space-y-3"
                  >
                    <h3 className="text-base font-extrabold text-slate-900">
                      이달의 분야별 점검
                    </h3>
                    {activeChecklistRows.length > 0 && (
                      <ul className="divide-y divide-slate-200 text-sm">
                        {activeChecklistRows.map((row) => {
                          const cleanLabel =
                            row.categoryLabel.match(/^\[([^\]]+)\]/)?.[1]?.trim() || row.categoryLabel;
                          const cleanSummaryText = String(row.summaryText || "")
                            .replace(/기업\s*신규\s*대출금리\s*vs\s*기준금리\s*비교/g, "기업 대출금리와 기준금리")
                            .replace(/\s*\((?:0-?기점\s*비례축|\d+(?:\.\d+)?~\d+(?:\.\d+)?%?\s*축)\)/g, "")
                            .trim();
                          return (
                            <li key={row.categoryCode} className="py-2 flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="font-extrabold text-slate-900">{cleanLabel}</span>
                                <p className="text-slate-700 text-sm mt-0.5">{cleanSummaryText}</p>
                              </div>
                              <span className="shrink-0 rounded-full border border-slate-300 bg-slate-50 px-2.5 py-0.5 text-sm font-bold text-slate-900">
                                {row.status}{row.metricValue ? ` · ${row.metricValue}` : ""}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {upcomingSchedule.length > 0 && (
                      <div className="border-t border-slate-200 pt-2">
                        <p className="text-sm font-extrabold text-slate-700 mb-1">앞으로의 일정</p>
                        <ul className="space-y-1 text-sm text-slate-700">
                          {upcomingSchedule.map((sch) => (
                            <li key={sch.id}>
                              • {sch.dateYmd}: {sch.title}
                              {sch.certainty === "expected" && !sch.title.includes("예상") ? " (예상)" : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </Section>
        ) : null;
      case "ai_briefing":
        return normBriefing ? renderAiBriefing() : null;
      case "field_note":
        return hasFieldNote ? renderFieldNote() : null;
      case "news_curation":
        return hasNewsOrUnitIssues || outlinkHeadlines.length > 0 || marketDataStrip ? (
          <Section>
            <div className="space-y-4">
              {(hasNewsOrUnitIssues || outlinkHeadlines.length > 0) && (
                <NewsSection
                  items={topNews}
                  unitIssues={unitIssues}
                  outlinkHeadlines={outlinkHeadlines}
                  cadence={editionKind}
                  audienceRole={audienceRole}
                />
              )}
              {marketDataStrip && <MarketDataStripBox strip={marketDataStrip} />}
            </div>
          </Section>
        ) : null;
      case "featured_deals":
        return featuredDeals.length > 0 ? renderFeaturedDeals() : null;
      case "tax_clinic":
        return data.tax_clinic && typeof data.tax_clinic === "object" && taxVisibleForTarget(target) ? (
          <Section>
            <TaxClinicSection
              taxClinic={data.tax_clinic as Record<string, unknown>}
              telHref={brokerPhone ? `tel:${brokerPhone.replace(/[^0-9+]/g, "")}` : null}
            />
          </Section>
        ) : null;
      case "broker_profile":
        return (
          <Section>
            <BrokerProfileSection
              name={brokerName}
              company={brokerCompany ?? null}
              photoUrl={broker.photoUrl ?? null}
              specialties={specialties}
              slug={brokerVibe?.slug ?? brokerSlug}
              dealCount={broker.totalDeals ?? 0}
              listingCount={broker.activeDeals ?? 0}
              phone={brokerPhone ?? null}
              officeAddress={brokerOfficeAddress ?? null}
              officeRegNumber={brokerOfficeRegNumber ?? null}
              representativeName={brokerRepresentativeName ?? null}
            />
          </Section>
        );
      case "subscribe_cta":
        if (isSubscribedViewer) {
          return (
            <Section>
              <SubscriberShareButton
                brokerId={brokerId}
                brokerName={brokerName}
                date={date}
                preview={preview}
              />
            </Section>
          );
        }
        return (
          <Section>
            <div className={preview ? "pointer-events-none select-none" : undefined} aria-hidden={preview || undefined}>
              <SubscribeCard
                brokerId={brokerId}
                source="magazine"
                accentColor={accent}
                variant="minimal"
                autoEmailEnabled={isMagazineSendEnabled()}
              />
            </div>
          </Section>
        );
      default:
        return null;
    }
  };

  // 통일 5단계 + 월간 상단 그래프 2선 + 세무(데이터 시 전 타깃 노출) + 최소 옵트인 구조
  const UNIFIED_VIEWER_ORDER: readonly string[] = [
    "market_data",
    "ai_briefing",
    "field_note",
    "news_curation",
    "featured_deals",
    "tax_clinic",
    "broker_profile",
    "subscribe_cta",
  ];
  const BUYER_VIEWER_ORDER: readonly string[] = [
    "market_data",
    "ai_briefing",
    "field_note",
    "featured_deals",
    "news_curation",
    "tax_clinic",
    "broker_profile",
    "subscribe_cta",
  ];
  const SELLER_VIEWER_ORDER: readonly string[] = [
    "market_data",
    "ai_briefing",
    "field_note",
    "news_curation",
    "featured_deals",
    "tax_clinic",
    "broker_profile",
    "subscribe_cta",
  ];
  const targetSectionOrder =
    target === "buyer"
      ? BUYER_VIEWER_ORDER
      : target === "seller"
      ? SELLER_VIEWER_ORDER
      : UNIFIED_VIEWER_ORDER;

  const order = targetSectionOrder.filter((id) => {
    if (
      id === "market_data" &&
      editionKind === "monthly" &&
      data.hideMonthlyCharts !== true &&
      (validMonthlyCharts.length > 0 || Boolean(data.monthlyDashboard))
    ) {
      return true;
    }
    return isSectionEnabled(data.sections, id);
  });
  const rendered = order
    .map((id) => ({ id, node: sectionNode(id) }))
    .filter((s): s is { id: string; node: React.ReactNode } => s.node !== null && s.node !== undefined);

  const renderedIdSet = new Set(rendered.map((r) => r.id));

  // 본문 섹션(구독·프로필 제외)이 하나도 그려지지 않으면 빈 상태
  const CHROME_ONLY = new Set(["subscribe_cta", "broker_profile"]);
  const isEmpty = !hasAnyViewerContent(data) || !rendered.some((s) => !CHROME_ONLY.has(s.id));
  const Wrapper = preview ? "div" : "main";

  // ═══════════════════════════════════════════════════════════════════
  //  RENDER
  // ═══════════════════════════════════════════════════════════════════
  return (
    <ViewerTrackProvider
      editionId={data.id ?? `${brokerId}-${date}`}
      brokerId={brokerId}
      preview={preview}
      className={
        preview
          ? "min-h-screen w-full bg-[#FAF9F5] text-slate-900"
          : "min-h-screen w-full bg-[#FAF9F5] lg:bg-[#EFECE6] lg:py-5 text-slate-900"
      }
      style={{ "--accent": accent, "--foreground": "#0F172A" } as React.CSSProperties}
    >
      <Wrapper
        id={preview ? undefined : "magazine-main"}
        data-magazine-viewer-root=""
        className={
          preview
            ? "mx-auto max-w-[440px] md:max-w-[620px] lg:max-w-[700px] px-4 lg:px-6 pb-12 break-keep [overflow-wrap:anywhere] tabular-nums lg:[--reader-font-size:18px] lg:[--reader-line-height:1.68]"
            : "mx-auto max-w-[440px] md:max-w-[620px] lg:max-w-[720px] px-4 lg:px-9 lg:pt-6 pb-12 lg:rounded-3xl lg:border lg:border-slate-300/85 lg:bg-[#FAF9F5] lg:shadow-xs break-keep [overflow-wrap:anywhere] tabular-nums lg:[--reader-font-size:18px] lg:[--reader-line-height:1.7]"
        }
      >
        <style>{`@media print { body, #magazine-main { background: #ffffff !important; color: #000000 !important; max-width: 100% !important; } .no-print { display: none !important; } a[href^="http"]::after { content: " (" attr(href) ")"; font-size: 11px; color: #334155; } }`}</style>

        {/* ── HERO / COVER (PB 웰스 레터 마스트헤드 · 발행주기 · 날짜 · 글자크기 일체형 유틸리티 바) ─────────────────── */}
        <header
          className={
            coverImageUrl
              ? "relative mb-3 [[data-font-scale=xlarge]_&]:mb-2 overflow-hidden rounded-2xl bg-slate-900 px-4 pb-3.5 pt-4 [[data-font-scale=xlarge]_&]:pb-2.5 [[data-font-scale=xlarge]_&]:pt-2.5 text-white"
              : "relative mb-2.5 [[data-font-scale=xlarge]_&]:mb-2 overflow-hidden border-b border-slate-200/90 bg-[#FAF9F5] px-1 pb-2.5 pt-3 [[data-font-scale=xlarge]_&]:pb-2 [[data-font-scale=xlarge]_&]:pt-2 text-slate-900"
          }
          data-section-id="cover"
        >
          {coverImageUrl && (
            <>
              {/* 표지는 첫 화면(LCP) — 우선 로드, 크기 명시로 레이아웃 이동 방지. 임의 외부 URL 이라 next/image 대신 <img>. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={coverImageUrl} alt="" width={440} height={320} decoding="async" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-slate-950/85" />
            </>
          )}

          {/* Editorial Masthead Bar (제호 + 간결 날짜 + 글자크기 토글 1줄 통합; 21px 시니어에서는 좌측 2단 적층으로 날짜 무절단 보장) */}
          <div className="relative mb-2 [[data-font-scale=xlarge]_&]:mb-1.5 flex items-center justify-between gap-3.5 border-b border-slate-300/70 pb-1.5 [[data-font-scale=xlarge]_&]:pb-1.5">
            <div className="flex items-center [[data-font-scale=xlarge]_&]:flex-col [[data-font-scale=xlarge]_&]:items-start gap-2.5 [[data-font-scale=xlarge]_&]:gap-0.5 min-w-0">
              <span
                className={
                  coverImageUrl
                    ? "inline-flex items-center rounded-md bg-white/15 px-2.5 [[data-font-scale=xlarge]_&]:px-2 py-0.5 text-sm [[data-font-scale=xlarge]_&]:text-[15px] font-extrabold text-amber-300 whitespace-nowrap shrink-0"
                    : "inline-flex items-center rounded-md bg-[#0F172A] px-2.5 [[data-font-scale=xlarge]_&]:px-2 py-0.5 text-sm [[data-font-scale=xlarge]_&]:text-[15px] font-extrabold text-white whitespace-nowrap shrink-0"
                }
              >
                {cadenceMastheadLabel}
              </span>
              <time
                dateTime={date}
                title={dateLabel}
                className={
                  coverImageUrl
                    ? "text-sm [[data-font-scale=xlarge]_&]:text-[15.5px] font-semibold text-slate-200 tabular-nums whitespace-nowrap shrink-0"
                    : "text-sm [[data-font-scale=xlarge]_&]:text-[15.5px] font-semibold text-slate-700 tabular-nums whitespace-nowrap shrink-0"
                }
              >
                {/^\d{4}-\d{2}-\d{2}$/.test(date) ? date.replace(/-/g, ".") : dateLabel}
              </time>
            </div>
            {!preview && <ReaderFontScaleToggle inline />}
          </div>

          {/* Clean Break-Keep Title + Market Stance */}
          <div className="relative">
            {showMarketTempBadge && (
              <p className="mb-1.5 flex flex-wrap items-center gap-2 text-sm">
                <span
                  data-testid="viewer-market-temp-badge"
                  className={
                    coverImageUrl
                      ? "inline-flex items-center rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-sm font-bold text-white"
                      : "inline-flex items-center rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-sm font-bold text-slate-800"
                  }
                >
                  시장 분위기: {formatReaderMarketStatusLabel(rawMarketTemp)}
                </span>
              </p>
            )}
            <h1
              data-single-line-title="true"
              title={title}
              className={
                coverImageUrl
                  ? "mb-2 [[data-font-scale=xlarge]_&]:mb-1.5 break-keep [overflow-wrap:anywhere] [text-wrap:balance] tabular-nums text-[max(21px,1.32rem)] [[data-font-scale=xlarge]_&]:text-[24.5px] sm:text-[max(25px,1.5rem)] lg:text-[32px] font-extrabold leading-[1.28] [[data-font-scale=xlarge]_&]:leading-[1.25] tracking-tight text-white"
                  : "mb-2 [[data-font-scale=xlarge]_&]:mb-1.5 break-keep [overflow-wrap:anywhere] [text-wrap:balance] tabular-nums text-[max(21px,1.32rem)] [[data-font-scale=xlarge]_&]:text-[24.5px] sm:text-[max(25px,1.5rem)] lg:text-[32px] font-extrabold leading-[1.28] [[data-font-scale=xlarge]_&]:leading-[1.25] tracking-tight text-[#0F172A]"
              }
            >
              {Array.isArray(data.coverTitleChunks) && data.coverTitleChunks.length > 0
                ? (data.coverTitleChunks as string[]).map((chunk, cIdx, arr) => (
                    <React.Fragment key={cIdx}>
                      <span className="inline-block">{chunk}</span>
                      {cIdx < arr.length - 1 ? " " : null}
                    </React.Fragment>
                  ))
                : <KoreanSafeText text={title} />}
            </h1>
            {typeof data.coverLead === "string" && data.coverLead.trim().length > 0 && (
              <p
                data-testid="viewer-cover-lead"
                className={
                  coverImageUrl
                    ? "-mt-2 mb-4 break-keep [text-wrap:pretty] text-[15px] leading-relaxed text-slate-200"
                    : "-mt-2 mb-4 break-keep [text-wrap:pretty] text-[15px] leading-relaxed text-slate-700"
                }
              >
                {data.coverLead}
              </p>
            )}
          </div>

          {/* Advisor Byline Row */}
          <div className="relative flex flex-wrap [[data-font-scale=xlarge]_&]:flex-col [[data-font-scale=xlarge]_&]:items-stretch items-center justify-between gap-2.5 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              {broker.photoUrl && /^https?:\/\//i.test(broker.photoUrl) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={broker.photoUrl}
                  alt={brokerName}
                  data-testid="viewer-broker-avatar-img"
                  className="h-10 w-10 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <InitialAvatar name={brokerName} size={40} decorative />
              )}
              <div className="min-w-0">
                <p className={coverImageUrl ? "text-sm font-extrabold text-white truncate" : "text-sm font-extrabold text-[#0F172A] truncate"}>
                  {brokerName}
                </p>
                {broker.company && (
                  <p className={coverImageUrl ? "text-sm text-slate-200 truncate" : "text-sm font-medium text-slate-700 truncate"}>
                    {broker.company}
                  </p>
                )}
              </div>
            </div>
            {!preview && (
              <div className="flex items-center gap-1.5 shrink-0 [[data-font-scale=xlarge]_&]:w-full">
                {brokerPhone ? (
                  <a
                    href={`tel:${brokerPhone.replace(/\D/g, "")}`}
                    data-testid="magazine-broker-call-btn"
                    className="inline-flex min-h-[56px] [[data-font-scale=xlarge]_&]:w-full items-center justify-center rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2.5 text-sm font-bold text-white whitespace-nowrap transition-colors"
                  >
                    전화 문의
                  </a>
                ) : (
                  <a
                    href="#section-subscribe_cta"
                    data-testid="magazine-broker-inquiry-link"
                    className="inline-flex min-h-[56px] [[data-font-scale=xlarge]_&]:w-full items-center justify-center rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-2.5 text-sm font-bold text-white whitespace-nowrap transition-colors"
                  >
                    이 소식 문의하기
                  </a>
                )}
              </div>
            )}
          </div>
        </header>

        {isSubscribedViewer && !preview && personalizedInsert && personalizedInsert.trim().length > 0 && (
          <aside
            data-testid="subscriber-personalized-insert"
            aria-label="구독자 맞춤 브리핑"
            className="mb-5 rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-slate-900"
          >
            <p className="mb-1 text-sm font-extrabold tracking-tight text-blue-900">
              맞춤 권역 브리핑
            </p>
            <p className="whitespace-pre-line text-[15px] font-medium leading-relaxed text-slate-900">
              {personalizedInsert}
            </p>
          </aside>
        )}

        {/* ── SECTIONS ──────────────────────────────────────────── */}
        {isEmpty ? (
          <div className="space-y-5">
            <EmptyState
              icon={<Newspaper className="h-8 w-8 text-slate-600" />}
              title="아직 게시된 내용이 없습니다"
              description="이번 호에는 표시할 콘텐츠가 없어요. 구독하시면 다음 호를 보내드립니다."
              className="border-slate-300 bg-white [&_p]:text-slate-800"
            />
            <div data-section-id="subscribe_cta">{sectionNode("subscribe_cta")}</div>
          </div>
        ) : (
          <div className="space-y-5">
            {rendered.map(({ id, node }) => (
              <div key={id} id={`section-${id}`} data-section-id={id}>{node}</div>
            ))}
          </div>
        )}

        {/* ── Footer: 단독·단일 보도 원문 바로가기(요약 0자) + 원문 근거 서랍(L3) + 법정 표시의무 + 추적·개인정보 고지 + 브랜딩 ── */}
        <footer className="mt-6 space-y-3">
          {!rendered.some((r) => r.id === "news_curation") &&
            Array.isArray(data.outlinkHeadlines) &&
            data.outlinkHeadlines.length > 0 && (
            <section
              data-testid="viewer-outlink-headlines"
              aria-label="함께 볼 주요 언론 보도"
              className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-slate-800"
            >
              <p className="mb-1.5 text-sm font-extrabold text-slate-900">
                함께 볼 주요 언론 보도
              </p>
              <ul className="divide-y divide-slate-100 text-sm">
                {(
                  data.outlinkHeadlines as Array<{
                    title: string;
                    publisher: string;
                    publishedAtYmd?: string;
                    url: string;
                  }>
                )
                  .filter((item) => item && item.title && /^https?:\/\//i.test(String(item.url ?? "")))
                  .slice(0, 3)
                  .map((item, idx) => (
                    <li key={`${item.url}-${idx}`}>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-track="news_click"
                        className="flex min-h-[44px] items-center justify-between gap-2 py-1.5 text-slate-800 hover:text-sky-900"
                      >
                        <span className="min-w-0 flex-1 font-medium leading-snug break-keep">
                          <span className="mr-1.5 font-extrabold text-slate-900">
                            [{resolveCanonicalPublisherDisplay(item.publisher, item.url) || item.publisher}]
                          </span>
                          {item.title}
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-sm font-bold text-sky-800">
                          원문 ↗
                        </span>
                      </a>
                    </li>
                  ))}
              </ul>
            </section>
          )}
          {Array.isArray(data.sourceRefs) && data.sourceRefs.length > 0 && (
            <details
              data-testid="viewer-l3-source-drawer"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-slate-700"
            >
              <summary className="flex min-h-[44px] cursor-pointer items-center justify-between text-sm font-bold text-slate-800">
                <span>원문 근거 및 출처 ({(data.sourceRefs as unknown[]).length}건)</span>
                <span aria-hidden="true" className="text-slate-600">▾</span>
              </summary>
              <ul className="mt-2 space-y-1.5 border-t border-slate-100 pt-2.5 text-sm leading-relaxed">
                {(data.sourceRefs as Array<{ code: string; publisher: string; publishedAtYmd: string; title: string; url?: string }>).map((ref) => (
                  <li key={ref.code}>
                    {ref.url && /^https?:\/\//i.test(ref.url) ? (
                      <a href={ref.url} target="_blank" rel="noopener noreferrer" className="text-sky-800 underline underline-offset-2">
                        {ref.publisher} ({ref.publishedAtYmd}) · {ref.title}
                      </a>
                    ) : (
                      <span>{ref.publisher} ({ref.publishedAtYmd}) · {ref.title}</span>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <BrokerStatutoryFooter
            company={brokerCompany}
            officeAddress={brokerOfficeAddress}
            officeRegNumber={brokerOfficeRegNumber}
            representativeName={brokerRepresentativeName}
            displayName={brokerName}
            phone={brokerPhone}
            hasFeaturedDeals={featuredDeals.length > 0}
          />
          {(!renderedIdSet.has("subscribe_cta") || isSubscribedViewer) && <TrackingNotice />}
          <div className="pt-1">
            <PoweredByBadge
              variant="subtle"
              context="magazine"
              brokerId={brokerId}
              hasVerifiedLedger={
                featuredDeals.length > 0 ||
                validMonthlyCharts.some((c) => c.sourceMode === "public_db")
              }
            />
          </div>
        </footer>
      </Wrapper>

      {!preview && (
        <DealInquirySheet
          brokerName={brokerName}
          brokerPhone={brokerPhone ?? null}
          brokerSlug={brokerVibe?.slug ?? brokerSlug ?? brokerId}
        />
      )}
    </ViewerTrackProvider>
  );
}
