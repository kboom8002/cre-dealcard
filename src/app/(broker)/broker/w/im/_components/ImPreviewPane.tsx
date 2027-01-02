"use client";

import React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { hasExistingRentRollData } from "@/components/workspace/RentRollGrid";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { formatKoreanCurrencyReadout } from "@/lib/rent-roll/tsv-parser";
import {
  computeRentFreeEffectiveYieldSummary,
  resolveCanonicalRentRollAmountState,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import {
  PreviewCausalityBar,
  PreviewConfidenceBanner,
  PreviewPregenerationCard,
  PreviewEditableUnit,
  PreviewInlineEditableText,
  type PreviewLifecycleState,
} from "@/components/workspace/preview-sync";
import { evaluateImConfidence } from "@/domain/editorial/grounding-confidence";
import { postFlywheelInlineSignal } from "@/lib/flywheel/client-signal";
import type { RevisionFeedbackTag } from "@/lib/flywheel/scrub-revision-diff";
import { m2ToPyeong } from "@/domain/building/im-core/facts/area";
import {
  LOCATION_SIGNAL_META,
  resolveClientLocationSignals,
  type BrokerCompRowForm,
  type LocationGradeKey,
  type LocationGradeValue,
} from "@/domain/building/mobile-im/broker-extras";
import {
  bracketYearDecadeLabel,
  collapseRepeatedBlindTenantPlaceholders,
  formatCanonicalBlindAreaBand,
  formatCanonicalBlindUnitPriceRangePerPy,
  formatImPublicTitle,
  maskBlindHighlightSpecProse,
  maskImAddressToDong,
  maskImTenantDisplay,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  scrubExactAreasInProse,
  type ImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import { computeExpectedRentComparison } from "../_lib/im-math-and-copy-helpers";
const KakaoStaticMap = dynamic(
  () =>
    import("@/app/(public)/im-lite/[buildingId]/components/kakao-static-map").then(
      (m) => m.KakaoStaticMap
    ),
  {
    ssr: false,
    loading: () => <div className="h-32 w-full animate-pulse bg-slate-100" />,
  }
);
import { ImDeckReadinessBar } from "./ImDeckReadinessBar";
import {
  UUID_REGEX,
  resolveKnownTestAssetUrl,
  resolveRenderablePhotoSrc,
  type BasicImSlideSummary,
  type ImAxiosHighlight,
  type ImListItem,
  type ImPhotoEntry,
} from "./im-workspace-types";
import { pickCanonicalCoverPhoto } from "@/lib/im-lite/canonical-im-fields";

export interface ImPostitStyle {
  bg: string;
  border: string;
  badgeBg: string;
  badgeText: string;
  label: string;
}

export interface ImPreviewTabSwitcherProps {
  previewTab: "mobile" | "pptx";
  onChangePreviewTab: (tab: "mobile" | "pptx") => void;
  slideCount?: number;
}

export function ImPreviewTabSwitcher({
  previewTab,
  onChangePreviewTab,
  slideCount,
}: ImPreviewTabSwitcherProps) {
  return (
    <div
      role="tablist"
      aria-label="IM 미리보기 방식"
      className="inline-flex rounded-[12px] ios-segmented-track bg-[#767680]/[0.11] border border-white/60 p-[3px] overflow-hidden shrink-0"
    >
      <button
        type="button"
        role="tab"
        data-testid="im-preview-tab-mobile"
        aria-selected={previewTab === "mobile"}
        onClick={() => onChangePreviewTab("mobile")}
        className={`min-h-[44px] px-2.5 py-1 text-sm font-semibold rounded-[8px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
          previewTab === "mobile"
            ? "ios-segmented-pill bg-white text-[#0055D4]"
            : "text-[#3A3A3C] hover:text-[#1D1D1F]"
        }`}
      >
        모바일 IM
      </button>
      <button
        type="button"
        role="tab"
        data-testid="im-preview-tab-pptx"
        title="발표자료 슬라이드 미리보기 및 PPTX 다운로드"
        aria-selected={previewTab === "pptx"}
        onClick={() => onChangePreviewTab("pptx")}
        className={`min-h-[44px] px-2.5 py-1 text-sm font-semibold rounded-[8px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
          previewTab === "pptx"
            ? "ios-segmented-pill bg-white text-[#0055D4]"
            : "text-[#3A3A3C] hover:text-[#1D1D1F]"
        }`}
      >
        {typeof slideCount === "number" ? `발표자료 ${slideCount}면` : "발표자료"}
      </button>
    </div>
  );
}

export interface ImPreviewPaneProps {
  currentItem: ImListItem | undefined;
  previewLifecycle: PreviewLifecycleState;
  previewTab: "mobile" | "pptx";
  isGenerating: boolean;
  isProvisioningSheet: boolean;
  activeUnitId?: string | null;
  onFocusEditorUnit: (unitId: string) => void;
  onQuickGenerate: () => void;
  onOpenFullscreen: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  cleanCoverTitle: string;
  address: string;
  askingPriceManwon: number;
  calculatedYield: number;
  postureKoreanLabel: string;
  photoEntries: ImPhotoEntry[];
  axiosHighlights: ImAxiosHighlight[];
  postitStyles: Record<"amber" | "sky" | "mint", ImPostitStyle>;
  gfaSqm: string;
  completionDate: string;
  landAreaSqm: string;
  zoning: string;
  rentRoll: RentRollRowItem[];
  expectedRentRoll?: RentRollRowItem[];
  totalDepositManwon: number;
  totalRentManwon: number;
  expectedDepositManwon?: number;
  expectedRentManwon?: number;
  expectedYieldPct?: number;
  compRows?: BrokerCompRowForm[];
  locationGrades?: Partial<Record<LocationGradeKey, LocationGradeValue>>;
  lat?: number;
  lng?: number;
  cadastralImageUrl?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parcels?: any[];
  brokerageName: string;
  brokerName: string;
  brokerPhone: string;
  handoverNote: string;
  activeSlideFilter: string;
  onChangeSlideFilter: (next: string) => void;
  basicImSlides: BasicImSlideSummary[];
  renderSlideCard: (slide: BasicImSlideSummary) => React.ReactNode;
  disclosurePolicy?: ImDisclosurePolicy;
  publishedTitle?: string | null;
  draftTitle?: string | null;
  fieldDiffs?: ReadonlyArray<{ label: string; liveValue: string; draftValue: string }>;
  onInlineChangeCoverTitle?: (nextTitle: string) => void;
  onInlineChangeHighlight?: (
    idx: number,
    patch: { headline?: string; brief?: string },
  ) => void;
}

export function ImPreviewPane({
  currentItem,
  previewLifecycle,
  previewTab,
  isGenerating,
  isProvisioningSheet,
  activeUnitId,
  onFocusEditorUnit,
  onQuickGenerate,
  onOpenFullscreen,
  cleanCoverTitle,
  address,
  askingPriceManwon,
  calculatedYield,
  postureKoreanLabel,
  photoEntries,
  axiosHighlights,
  postitStyles,
  gfaSqm,
  completionDate,
  landAreaSqm,
  zoning,
  rentRoll,
  expectedRentRoll = [],
  totalDepositManwon,
  totalRentManwon,
  expectedDepositManwon = 0,
  expectedRentManwon = 0,
  expectedYieldPct = 0,
  compRows = [],
  locationGrades = {},
  lat,
  lng,
  cadastralImageUrl,
  parcels = [],
  brokerageName,
  brokerName,
  brokerPhone,
  handoverNote,
  activeSlideFilter,
  onChangeSlideFilter,
  basicImSlides,
  renderSlideCard,
  disclosurePolicy,
  publishedTitle,
  draftTitle,
  fieldDiffs,
  onInlineChangeCoverTitle,
  onInlineChangeHighlight,
}: ImPreviewPaneProps) {
  const [imConfAcked, setImConfAcked] = React.useState(false);
  const imEntityKey = currentItem?.documentId || currentItem?.buildingId || currentItem?.id || "draft-im";
  const stripNarrativeLot = (raw: string) =>
    raw
      .replace(/([가-힣0-9]{1,10}(?:동|가|리))\s+(?:산\s*)?\d{1,4}(?:-\d{1,4})?(?:\s*번지)?/g, "$1")
      .replace(/\s{2,}/g, " ")
      .trim();
  const resolvedDisclosure = resolveImDisclosurePolicy(disclosurePolicy);
  const maskedPreviewAddress = maskImAddressToDong(address, resolvedDisclosure);
  const maskedCoverTitle = formatImPublicTitle(cleanCoverTitle, resolvedDisclosure);
  const expectedComparison = React.useMemo(
    () => computeExpectedRentComparison(rentRoll, expectedRentRoll),
    [rentRoll, expectedRentRoll]
  );
  const contractSummary = React.useMemo(
    () => summarizeRentRollContracts(rentRoll),
    [rentRoll]
  );
  const hasAnyRentRollAmounts =
    contractSummary.totalDepositManwon > 0 || contractSummary.totalMonthlyRentManwon > 0;
  const hasVacancyRow = React.useMemo(
    () =>
      rentRoll.some(
        (r) => r.status === "vacant" || /^공실$/.test(String(r.tenantName || "").trim()),
      ),
    [rentRoll],
  );
  const rentFreeSummary = React.useMemo(
    () =>
      computeRentFreeEffectiveYieldSummary(
        rentRoll,
        askingPriceManwon,
        totalDepositManwon,
      ),
    [rentRoll, askingPriceManwon, totalDepositManwon],
  );
  const hasRentFreeEffectiveDiff =
    rentFreeSummary.hasRentFree &&
    rentFreeSummary.effectiveYieldPct !== null &&
    calculatedYield > 0 &&
    Math.abs(rentFreeSummary.effectiveYieldPct - calculatedYield) >= 0.01;
  const yieldBasisQualifier = [
    "보증금 제외",
    hasVacancyRow ? "일부 공실" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const hasExpectedRentRoll = hasExistingRentRollData(expectedRentRoll);
  const [failedCadastralUrl, setFailedCadastralUrl] = React.useState<string | null>(null);
  const [cadastralRetryNonce, setCadastralRetryNonce] = React.useState(0);
  const effectiveCadastralUrl = resolvedDisclosure.hideAddressDetail
    ? undefined
    : cadastralImageUrl
      ? cadastralRetryNonce > 0
        ? `${cadastralImageUrl}${cadastralImageUrl.includes("?") ? "&" : "?"}retry=${cadastralRetryNonce}`
        : cadastralImageUrl
      : undefined;
  const hasVisibleCadastralImage = Boolean(
    effectiveCadastralUrl && failedCadastralUrl !== effectiveCadastralUrl
  );
  const hasComps = compRows.length > 0;
  const handoffBuildingId = currentItem?.buildingId?.trim() || "";
  const filledHighlights = axiosHighlights
    .map((hl, idx) => ({ hl, idx }))
    .filter(({ hl }) => Boolean((hl.headline || "").trim() || (hl.brief || "").trim()));
  const confirmedLocationSignals = React.useMemo(
    () =>
      resolveClientLocationSignals(locationGrades, maskedPreviewAddress).filter(
        (sig) => !/확인\s*필요/.test(String(sig.grade || "")),
      ),
    [locationGrades, maskedPreviewAddress],
  );

  // 순차 번호 동적 할당 (표지 미번호 -> 본문 01, 02, ... 미입력 섹션 자동 숨김)
  const visibleSectionOrder: string[] = [
    ...(filledHighlights.length > 0 ? ["02"] : []),
    "03",
    "04",
    "05",
    "06",
    ...(hasExpectedRentRoll ? ["06-2"] : []),
    "07",
    ...(hasComps ? ["08"] : []),
    "09",
    "10",
  ];
  const secNo = (id: string) => {
    const idx = visibleSectionOrder.indexOf(id);
    return idx >= 0 ? String(idx + 1).padStart(2, "0") : "";
  };
  const fullscreenLinkEl = (
    <a
      href={`/im-lite/${encodeURIComponent(currentItem?.buildingId || "bld-01")}${
        currentItem?.documentId
          ? `?doc=${encodeURIComponent(currentItem.documentId)}`
          : ""
      }`}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="im-open-fullscreen-link"
      title="중개인 본인 확인용 큰 화면 미리보기입니다. 고객 전달 시 [제안서(IM) 링크 복사] 버튼의 전용 공유 링크를 사용해 주세요."
      aria-disabled={
        isProvisioningSheet || previewLifecycle === "pre_generation"
      }
      onClick={onOpenFullscreen}
      className={`min-h-[44px] text-sm font-bold text-[#1D4ED8] hover:underline inline-flex items-center gap-1 px-2 whitespace-nowrap ${
        isProvisioningSheet
          ? "opacity-50 pointer-events-none"
          : previewLifecycle === "pre_generation"
          ? "opacity-50"
          : ""
      }`}
    >
      <span>큰 화면 ↗</span>
    </a>
  );
  const resolvedCoverPhoto = pickCanonicalCoverPhoto(photoEntries);
  const isCompactLiveDraft = previewLifecycle === "live_draft";
  const unconfirmedRentRollCount =
    contractSummary.unconfirmedUnitCount + contractSummary.unenteredOccupiedCount;
  const imConfEval =
    (onInlineChangeCoverTitle || onInlineChangeHighlight) &&
    previewLifecycle !== "pre_generation"
      ? evaluateImConfidence({
          ledgerLinked: Boolean(currentItem?.pnu || cadastralImageUrl),
          unconfirmedRentRollCount,
          askingPriceManwon,
          gfaSqm,
          acknowledged: imConfAcked,
        })
      : null;

  return (
    <div className="w-full min-w-0 max-w-sm mx-auto space-y-2.5 overflow-x-hidden" data-testid="im-preview-slot">
      {previewLifecycle === "pre_generation" ? (
        <PreviewPregenerationCard
          testId="im-preview-pregeneration-state"
          badge="생성 전 · 입력 대기"
          title="건물 주소와 희망 매매가를 입력하면 IM 미리보기가 만들어집니다"
          description="아직 입력된 매물 정보가 없어 빈 표 대신 안내를 보여 드립니다. 주소와 가격만 적어도 10개 섹션 미리보기가 즉시 열립니다."
          checklist={[
            {
              label: "1. 건물 주소 입력",
              done: Boolean(address.trim()),
              onClick: () => onFocusEditorUnit("im-unit-address"),
            },
            {
              label: "2. 희망 매매가 입력",
              done: (askingPriceManwon ?? 0) > 0,
              onClick: () => onFocusEditorUnit("im-unit-price"),
            },
          ]}
          primaryActionLabel="주소·가격 입력하러 가기"
          onPrimaryAction={() => onFocusEditorUnit("im-unit-address")}
        />
      ) : previewTab === "mobile" ? (
        <div
          data-testid="im-mobile-preview-frame"
          className="bg-[#F8FAFC] rounded-[16px] border-2 border-[#334155] p-3 pt-4 shadow-md flex flex-col"
        >
          <div data-testid="im-mobile-preview-scroll" className="space-y-4">
            {imConfEval?.attentionLabel && (
              <PreviewConfidenceBanner
                slotKey="im.summary"
                attentionLabel={imConfEval.attentionLabel}
                testId="im-confidence-banner"
                onAcknowledge={(_slotK, feedbackTag: RevisionFeedbackTag | undefined) => {
                  setImConfAcked(true);
                  postFlywheelInlineSignal({
                    surface: "im",
                    entityId: imEntityKey,
                    slotKey: "im.cover.title",
                    confidencePct: imConfEval.confidencePct,
                    reasons: imConfEval.reasons,
                    beforeText: maskedCoverTitle,
                    afterText: maskedCoverTitle,
                    feedbackTag: feedbackTag ?? null,
                    editOrigin: "confidence_ack",
                  });
                }}
              />
            )}
            {/* Section Cover */}
            <PreviewEditableUnit
              testId="im-mobile-section-01"
              unitId="im-unit-cover"
              label="표지"
              isActive={
                activeUnitId === "im-unit-cover" || activeUnitId === "im-unit-price"
              }
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded">
                  표지 · {postureKoreanLabel}
                </span>
              </div>
              {resolvedCoverPhoto && resolveRenderablePhotoSrc(resolvedCoverPhoto) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveRenderablePhotoSrc(resolvedCoverPhoto)}
                  alt="표지 대표 사진"
                  onError={(e) => {
                    const fallback = resolveKnownTestAssetUrl(resolvedCoverPhoto?.name);
                    if (
                      fallback &&
                      e.currentTarget.src !== window.location.origin + fallback
                    ) {
                      e.currentTarget.src = fallback;
                    } else {
                      e.currentTarget.style.display = "none";
                    }
                  }}
                  className="w-full h-36 object-cover rounded-lg border border-slate-200"
                />
              )}
              <h3
                data-single-line-title="true"
                title={maskedCoverTitle}
                className="text-lg font-extrabold text-[#0F172A] break-keep tabular-nums"
              >
                {onInlineChangeCoverTitle ? (
                  <PreviewInlineEditableText
                    as="div"
                    displayClassName="block w-full"
                    value={
                      (askingPriceManwon > 0
                        ? maskedCoverTitle.replace(/\s*\([^)]*?\d[\d,.]*\s*억[^)]*\)/g, "").trim()
                        : maskedCoverTitle) || ""
                    }
                    singleLine
                    maxLength={80}
                    placeholder="표지 제목을 입력해 주세요"
                    ariaLabel="제안서 표지 제목"
                    testId="im-inline-cover-title"
                    onCommit={(nextVal, m) => {
                      setImConfAcked(true);
                      onInlineChangeCoverTitle(nextVal);
                      postFlywheelInlineSignal({
                        surface: "im",
                        entityId: imEntityKey,
                        slotKey: "im.cover.title",
                        confidencePct: imConfEval?.confidencePct ?? 90,
                        reasons: imConfEval?.reasons ?? [],
                        beforeText: m.beforeBaseline,
                        afterText: nextVal,
                        editOrigin: "inline_preview",
                      });
                    }}
                  />
                ) : (
                  (askingPriceManwon > 0
                    ? maskedCoverTitle.replace(/\s*\([^)]*?\d[\d,.]*\s*억[^)]*\)/g, "").trim()
                    : maskedCoverTitle) || "표지 제목을 입력해 주세요"
                )}
              </h3>
              <p className="text-sm text-[#475569] break-keep">
                {(() => {
                  const baseCoverAddr = maskedPreviewAddress || "주소 미입력";
                  if (
                    !resolvedDisclosure.hideAddressDetail &&
                    Array.isArray(parcels) &&
                    parcels.length >= 2 &&
                    !/외\s*\d+\s*필지/.test(baseCoverAddr)
                  ) {
                    return `${baseCoverAddr} 외 ${parcels.length - 1}필지`;
                  }
                  return baseCoverAddr;
                })()}
              </p>
              <div className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-base font-bold tabular-nums">
                <span className="text-[#0F172A] whitespace-nowrap shrink-0">
                  {askingPriceManwon > 0
                    ? formatKoreanCurrencyReadout(askingPriceManwon).replace(
                        /^=\s*/,
                        ""
                      )
                    : "가격 미입력"}
                </span>
                <span className="text-[#065F46] text-sm font-bold break-keep tabular-nums">
                  {calculatedYield > 0 ? (
                    <>
                      <span className="whitespace-nowrap">
                        {`실투자 수익률 ${calculatedYield.toFixed(2)}%`}
                      </span>
                      {hasVacancyRow && (
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-sm font-semibold text-[#475569] whitespace-nowrap">
                          일부 공실
                        </span>
                      )}
                      {hasRentFreeEffectiveDiff && (
                        <span className="block text-[#475569] font-medium whitespace-nowrap">
                          {`${rentFreeSummary.yieldRowLabel || "렌트프리 반영 시"} ${rentFreeSummary.effectiveYieldPct!.toFixed(2)}%${
                            rentFreeSummary.hasMixedRecurrence && rentFreeSummary.steadyStateYieldPct != null
                              ? ` · 2년차부터 ${rentFreeSummary.steadyStateYieldPct.toFixed(2)}%`
                              : ""
                          }`}
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </div>
            </PreviewEditableUnit>

            {/* Section: Investment Highlights (Body 01 — auto-hidden when empty) */}
            {filledHighlights.length > 0 && (
              <PreviewEditableUnit
                testId="im-mobile-section-02"
                unitId="im-unit-highlights"
                label={`${secNo("02")} 투자 포인트`}
                isActive={activeUnitId === "im-unit-highlights"}
                onActivate={onFocusEditorUnit}
                className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded">
                    {secNo("02")} 투자 포인트
                  </span>
                </div>
                <div className="space-y-2 pt-0.5" data-testid="im-preview-axios-list">
                  {filledHighlights.map(({ hl, idx }) => {
                    const st = postitStyles[hl.tone] || postitStyles.amber;
                    const hlUnitId = `im-unit-highlight-${idx}`;
                    const rawHlHeadline = (hl.headline || "").trim();
                    const rawHlBrief = (hl.brief || "").trim();
                    const blindRewriteHighlight = (txt: string) => {
                      let out = txt;
                      if (resolvedDisclosure.hideAddressDetail) {
                        out = maskBlindHighlightSpecProse(
                          scrubExactAreasInProse(stripNarrativeLot(out)).replace(
                            /경의선\s*숲길\s*공원에\s*정면\s*접해/g,
                            "공원 인접",
                          ),
                        );
                      }
                      if (resolvedDisclosure.hideTenantNames && Array.isArray(rentRoll)) {
                        const names = Array.from(
                          new Set(
                            rentRoll
                              .map((r) => String(r.tenantName || "").trim())
                              .filter((n) => n.length >= 2 && !/^(?:공실|자가사용|자가|미확인|상호 비공개|임차업종|-)$/.test(n)),
                          ),
                        ).sort((a, b) => b.length - a.length);
                        for (const tName of names) {
                          out = replaceTenantBrandInKoreanProse(out, tName, "임차업종");
                        }
                        out = collapseRepeatedBlindTenantPlaceholders(out);
                      }
                      return out;
                    };
                    const cleanHeadline = blindRewriteHighlight(rawHlHeadline);
                    const cleanBrief = blindRewriteHighlight(rawHlBrief);
                    return (
                      <PreviewEditableUnit
                        key={idx}
                        testId={`im-preview-axios-item-${idx}`}
                        unitId={hlUnitId}
                        label={`핵심 장점 0${idx + 1}`}
                        isActive={activeUnitId === hlUnitId}
                        onActivate={onFocusEditorUnit}
                        className="rounded-lg"
                      >
                        <div
                          style={{ backgroundColor: st.bg, borderColor: st.border }}
                          className="rounded-lg border border-l-4 p-3 space-y-1"
                        >
                          <p
                            data-single-line-title="true"
                            title={cleanHeadline}
                            className="text-base font-extrabold text-slate-950 break-keep"
                          >
                            {onInlineChangeHighlight ? (
                              <PreviewInlineEditableText
                                value={cleanHeadline}
                                singleLine
                                maxLength={64}
                                placeholder={`핵심 장점 ${idx + 1}`}
                                ariaLabel={`투자 포인트 ${idx + 1} 제목`}
                                testId={`im-inline-highlight-title-${idx}`}
                                onCommit={(nextVal, m) => {
                                  const clean = stripNarrativeLot(nextVal);
                                  setImConfAcked(true);
                                  onInlineChangeHighlight(idx, { headline: clean });
                                  postFlywheelInlineSignal({
                                    surface: "im",
                                    entityId: imEntityKey,
                                    slotKey: `im.highlight.${idx}.title`,
                                    confidencePct: imConfEval?.confidencePct ?? 90,
                                    reasons: imConfEval?.reasons ?? [],
                                    beforeText: m.beforeBaseline,
                                    afterText: clean,
                                    editOrigin: "inline_preview",
                                  });
                                }}
                              />
                            ) : (
                              cleanHeadline || `핵심 장점 ${idx + 1}`
                            )}
                          </p>
                          {cleanBrief || onInlineChangeHighlight ? (
                            <div className="text-sm text-slate-700 leading-snug break-keep">
                              {onInlineChangeHighlight ? (
                                <PreviewInlineEditableText
                                  as="div"
                                  value={cleanBrief}
                                  maxLength={220}
                                  placeholder="투자 포인트 설명을 입력해 주세요"
                                  ariaLabel={`투자 포인트 ${idx + 1} 설명`}
                                  testId={`im-inline-highlight-brief-${idx}`}
                                  onCommit={(nextVal, m) => {
                                    const clean = stripNarrativeLot(nextVal);
                                    setImConfAcked(true);
                                    onInlineChangeHighlight(idx, { brief: clean });
                                    postFlywheelInlineSignal({
                                      surface: "im",
                                      entityId: imEntityKey,
                                      slotKey: `im.highlight.${idx}.body`,
                                      confidencePct: imConfEval?.confidencePct ?? 90,
                                      reasons: imConfEval?.reasons ?? [],
                                      beforeText: m.beforeBaseline,
                                      afterText: clean,
                                      editOrigin: "inline_preview",
                                    });
                                  }}
                                />
                              ) : (
                                cleanBrief
                              )}
                            </div>
                          ) : null}
                        </div>
                      </PreviewEditableUnit>
                    );
                  })}
                </div>
              </PreviewEditableUnit>
            )}

            {/* Section: Building Overview */}
            <PreviewEditableUnit
              testId="im-mobile-section-03"
              unitId="im-unit-building"
              label={`${secNo("03")} 건축물 개요`}
              isActive={activeUnitId === "im-unit-building"}
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                {secNo("03")} 건축물 개요
              </span>
              <div className="grid grid-cols-2 gap-2 text-sm">
                {!resolvedDisclosure.hideBuildingName &&
                  currentItem?.properBuildingName?.trim() &&
                  !/^(?:빌딩|근린생활시설|업무시설|단독주택|다가구주택|신축부지|나대지|미상|미확인|-)$/.test(
                    currentItem.properBuildingName.trim(),
                  ) && (
                    <div
                      data-testid="im-preview-overview-building-name"
                      className="col-span-2 p-2.5 bg-[#F8FAFC] rounded-md border border-[#CBD5E1]"
                    >
                      <span className="text-sm text-[#515154] block">건물명</span>
                      <strong className="text-[#1D1D1F] break-keep">
                        {currentItem.properBuildingName.trim()}
                      </strong>
                    </div>
                  )}
                <div className="p-2.5 bg-[#F8FAFC] rounded-md border border-[#CBD5E1]">
                  <span className="text-sm text-[#515154] block">연면적</span>
                  <strong className="text-[#1D1D1F]">
                    {gfaSqm
                      ? resolvedDisclosure.hideAddressDetail
                        ? formatCanonicalBlindAreaBand(gfaSqm)
                        : (() => {
                            const n = Number(String(gfaSqm || "").replace(/,/g, ""));
                            if (!Number.isFinite(n) || n <= 0) return `${gfaSqm}㎡`;
                            return `${n.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡ (${m2ToPyeong(n).toFixed(1)}평)`;
                          })()
                      : "확인 중"}
                  </strong>
                </div>
                <div className="p-2.5 bg-[#F8FAFC] rounded-md border border-[#CBD5E1]">
                  <span className="text-sm text-[#515154] block">사용승인일</span>
                  <strong className="text-[#1D1D1F]">
                    {completionDate
                      ? resolvedDisclosure.hideAddressDetail
                        ? bracketYearDecadeLabel(completionDate) || "확인 중"
                        : completionDate
                      : "확인 중"}
                  </strong>
                </div>
              </div>
            </PreviewEditableUnit>

            {/* Section: Location & Transit */}
            <PreviewEditableUnit
              testId="im-mobile-section-04"
              unitId="im-unit-location"
              label={`${secNo("04")} 입지 및 교통`}
              isActive={
                activeUnitId === "im-unit-location" ||
                activeUnitId === "im-unit-address"
              }
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                {secNo("04")} 입지 및 교통
              </span>
              <p className="text-sm font-semibold text-[#1D1D1F] break-keep">
                {(() => {
                  const baseAddr = maskedPreviewAddress || "주소 미입력";
                  if (
                    !resolvedDisclosure.hideAddressDetail &&
                    Array.isArray(parcels) &&
                    parcels.length >= 2 &&
                    baseAddr !== "주소 미입력" &&
                    !/외\s*\d+\s*필지/.test(baseAddr)
                  ) {
                    return `${baseAddr} 외 ${parcels.length - 1}필지`;
                  }
                  return baseAddr;
                })()}
              </p>
              {confirmedLocationSignals.length > 0 && (
                <div
                  data-testid="im-preview-location-signals"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5"
                >
                  {confirmedLocationSignals.map((sig) => {
                    const meta = LOCATION_SIGNAL_META[sig.grade];
                    return (
                      <div
                        key={sig.key}
                        style={{
                          backgroundColor: meta.cardBg,
                          borderColor: meta.cardBorder,
                        }}
                        className="rounded-md border px-2.5 py-2 flex flex-wrap items-center justify-between gap-1.5 min-w-0"
                      >
                        <span className="text-sm font-extrabold text-[#0F172A] break-keep min-w-0">
                          {sig.label}
                        </span>
                        <span
                          style={{
                            backgroundColor: meta.pillBg,
                            color: meta.pillText,
                          }}
                          className="text-sm font-extrabold px-2 py-0.5 rounded-[4px] whitespace-nowrap shrink-0"
                        >
                          {sig.grade}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
              {typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && (
                <div className="h-32 rounded-lg overflow-hidden border border-slate-200">
                  <KakaoStaticMap
                    lat={lat}
                    lng={lng}
                    name={maskedCoverTitle || maskedPreviewAddress || "본건"}
                    isBlind={resolvedDisclosure.hideAddressDetail}
                  />
                </div>
              )}
            </PreviewEditableUnit>

            {/* Section: Land & Zoning */}
            <PreviewEditableUnit
              testId="im-mobile-section-05"
              unitId="im-unit-land"
              label={`${secNo("05")} 토지 및 도시계획`}
              isActive={activeUnitId === "im-unit-land"}
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                  {secNo("05")} 토지 및 도시계획
                </span>
                {Array.isArray(parcels) && parcels.length > 1 && (
                  <span
                    data-testid="im-preview-multi-parcel-badge"
                    className="text-sm font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] px-2 py-0.5 rounded-[4px]"
                  >
                    총 {parcels.length}필지
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="p-2.5 bg-[#F8FAFC] rounded-md border border-[#CBD5E1]">
                  <span className="text-sm text-[#515154] block">대지면적</span>
                  <strong className="text-[#1D1D1F]">
                    {landAreaSqm
                      ? resolvedDisclosure.hideAddressDetail
                        ? formatCanonicalBlindAreaBand(landAreaSqm)
                        : (() => {
                            const n = Number(String(landAreaSqm || "").replace(/,/g, ""));
                            if (!Number.isFinite(n) || n <= 0) return `${landAreaSqm}㎡`;
                            return `${n.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡ (${m2ToPyeong(n).toFixed(1)}평)`;
                          })()
                      : "—"}
                  </strong>
                </div>
                <div className="p-2.5 bg-[#F8FAFC] rounded-md border border-[#CBD5E1]">
                  <span className="text-sm text-[#515154] block">용도지역</span>
                  <strong className="text-[#1D1D1F] block break-keep">
                    {zoning
                      ? currentItem?.ledgerConflictCandidate?.zoningDistrict &&
                        !/공부\s*대조/.test(String(zoning))
                        ? `${zoning} (메모 기준 · 공부 대조 확인 필요)`
                        : zoning
                      : "—"}
                  </strong>
                </div>
              </div>
              {!resolvedDisclosure.hideAddressDetail && Array.isArray(parcels) && parcels.length >= 2 && (
                <div
                  data-testid="im-preview-multiparcel-list"
                  className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-2 space-y-1 text-sm tabular-nums"
                >
                  <div className="font-bold text-[#334155]">구성 필지 ({parcels.length}필지)</div>
                  <div className="divide-y divide-slate-200">
                    {parcels.slice(0, 6).map((p: any, idx: number) => {
                      const pJibun = String(p?.jibun || p?.address || `필지 ${idx + 1}`).trim();
                      const pCat = String(p?.landCategory || p?.jimok || "대").trim();
                      const pArea = Number(p?.areaM2 ?? p?.areaSqm ?? p?.area_sqm ?? 0);
                      return (
                        <div key={p?.pnu || idx} className="flex items-center justify-between gap-2 py-1">
                          <span className="font-semibold text-[#0F172A] break-keep">
                            {pJibun} ({pCat})
                          </span>
                          <span className="font-mono font-bold text-[#334155] whitespace-nowrap">
                            {Number.isFinite(pArea) && pArea > 0
                              ? `${pArea.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
                              : "확인 중"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {effectiveCadastralUrl ? (
                <div className="pt-1">
                  {failedCadastralUrl === effectiveCadastralUrl ? (
                    <div
                      data-testid="im-preview-cadastral-error"
                      className="w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-4 text-center text-sm text-[#515154] space-y-2"
                    >
                      <p>지적도 타일을 일시적으로 불러오지 못했습니다.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setFailedCadastralUrl(null);
                          setCadastralRetryNonce((n) => n + 1);
                        }}
                        className="min-h-[44px] px-3 rounded-md border border-[#CBD5E1] bg-white text-sm font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer"
                      >
                        다시 불러오기
                      </button>
                    </div>
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={effectiveCadastralUrl}
                      alt="지적도 미리보기"
                      onError={() => setFailedCadastralUrl(effectiveCadastralUrl)}
                      className="w-full h-36 object-contain bg-[#F8F5EB] rounded-lg border border-slate-200"
                    />
                  )}
                </div>
              ) : !resolvedDisclosure.hideAddressDetail && !currentItem?.pnu ? (
                <div className="pt-1">
                  <div className="w-full rounded-md border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-3 text-center text-sm text-[#64748B]">
                    필지 지번 확인 후 지적도가 표시됩니다.
                  </div>
                </div>
              ) : null}
            </PreviewEditableUnit>

            {/* Section: Rent Roll preview */}
            <PreviewEditableUnit
              testId="im-mobile-section-06"
              unitId="im-unit-rentroll"
              label={`${secNo("06")} 층별 임대차 현황`}
              isActive={activeUnitId === "im-unit-rentroll"}
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded">
                  {secNo("06")} 층별 임대차 현황
                </span>
                <span className="text-sm font-bold text-[#065F46]">
                  {contractSummary.unconfirmedUnitCount > 0
                    ? `상태 확인 ${contractSummary.confirmedUnitCount}/${contractSummary.totalUnitCount}호실 (미확인 ${contractSummary.unconfirmedUnitCount}호실)`
                    : `총 ${rentRoll.length}개 호실`}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <table className="w-full text-sm text-left tabular-nums">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <tr>
                      <th className="py-1.5 px-2">층</th>
                      <th className="py-1.5 px-2">
                        {resolvedDisclosure.hideTenantNames ? "업종 (상호 비공개)" : "임차인·업종"}
                      </th>
                      <th className="py-1.5 px-2 text-right">보증금/월세(만)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...rentRoll]
                      .sort((a, b) => {
                        const rank = (raw: unknown): number => {
                          const s = String(raw ?? "").trim().toUpperCase();
                          if (!s || /합계|총계|소계/.test(s)) return -9999;
                          const bm = s.match(/^(?:B|지하\s*)(\d+)/);
                          if (bm) return -Number(bm[1]);
                          const neg = s.match(/^-(\d+)$/);
                          if (neg) return -Number(neg[1]);
                          if (/^(?:RF|옥상|루프탑)/.test(s)) return 900;
                          const ab = s.match(/^(\d+)\s*(?:F|층)?/);
                          if (ab) return Number(ab[1]);
                          return -500;
                        };
                        return rank(b.floor) - rank(a.floor);
                      })
                      .slice(0, 15)
                      .map((r, i) => {
                      const rowSt = resolveEffectiveRentRollStatus(r);
                      return (
                        <tr key={i}>
                          <td className="py-1.5 px-2 font-bold text-slate-900">
                            {r.floor}
                          </td>
                          <td className="py-1.5 px-2 text-slate-700">
                            {rowSt === "unconfirmed"
                              ? "미확인"
                              : rowSt === "free"
                                ? "무상임대"
                                : rowSt === "jeonse"
                                  ? `${maskImTenantDisplay(r, resolvedDisclosure)} (전세)`
                                  : rowSt === "merged_contract"
                                    ? `${maskImTenantDisplay(r, resolvedDisclosure)} (통합계약)`
                                    : maskImTenantDisplay(r, resolvedDisclosure)}
                            {(() => {
                              const n = String(r.note || "");
                              const endM = n.match(
                                /((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지|(?:20)?\d{2}[-.]\d{1,2}[-.]\d{1,2}\s*(?:까지|종료)?)/,
                              );
                              const mos = Number(r.rentFreeMonths ?? 0);
                              const hasRf = mos > 0 || /렌트\s*프리|무상\s*임대/.test(n);
                              if (!hasRf || rowSt === "vacant" || rowSt === "unconfirmed") return null;
                              const isOne = Boolean(endM) || /최초|첫해|일회성|1회성|1회/.test(n);
                              const isAnn = !isOne && /매년|(?:^|[\s(·,/])연\s*\d/.test(n);
                              const rfTxt = isAnn
                                ? `매년 ${mos}개월 RF`
                                : endM?.[1]
                                  ? `${mos > 0 ? `${mos}개월 ` : ""}RF(${endM[1].trim()} · 1회)`
                                  : isOne && mos > 0
                                    ? `첫해 ${mos}개월 RF`
                                    : mos > 0
                                      ? `RF ${mos}개월`
                                      : "RF 조건";
                              return (
                                <span className="ml-1 inline-block rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-sm font-semibold text-amber-950">
                                  {rfTxt}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-slate-900">
                            {rowSt === "unconfirmed"
                              ? "미확인"
                              : rowSt === "merged_contract"
                                ? "통합계약"
                                : rowSt === "free"
                                  ? "무상"
                                  : rowSt === "jeonse"
                                    ? (() => {
                                        const depSt = resolveCanonicalRentRollAmountState(r, "deposit");
                                        const depTxt =
                                          depSt === "value" || depSt === "explicitZero"
                                            ? (r.depositManwon ?? 0).toLocaleString()
                                            : "미입력";
                                        return `${depTxt} / 전세`;
                                      })()
                                    : (() => {
                                      const depSt = resolveCanonicalRentRollAmountState(r, "deposit");
                                      const rentSt = resolveCanonicalRentRollAmountState(r, "monthlyRent");
                                      if (depSt === "missing" && rentSt === "missing") return "미입력";
                                      const depTxt =
                                        depSt === "value" || depSt === "explicitZero"
                                          ? (r.depositManwon ?? 0).toLocaleString()
                                          : depSt === "invalid"
                                            ? "확인 필요"
                                            : "미입력";
                                      const rentTxt =
                                        rentSt === "value" || rentSt === "explicitZero"
                                          ? (r.monthlyRentManwon ?? 0).toLocaleString()
                                          : rentSt === "invalid"
                                            ? "확인 필요"
                                            : "미입력";
                                      return `${depTxt} / ${rentTxt}`;
                                    })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </PreviewEditableUnit>

            {/* Conditional Section: Expected Rent Roll */}
            {hasExpectedRentRoll && (
              <PreviewEditableUnit
                testId="im-mobile-section-06-expected"
                unitId="im-unit-rentroll"
                label={`${secNo("06-2")} 기대수익률 임대차 현황`}
                isActive={activeUnitId === "im-unit-rentroll"}
                onActivate={onFocusEditorUnit}
                className="bg-white rounded-xl p-3.5 border border-amber-300 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-amber-900 bg-amber-50 px-2.5 py-0.5 rounded border border-amber-200">
                    {secNo("06-2")} 기대수익률 임대차 현황
                  </span>
                  <span className="text-sm font-extrabold text-amber-800">
                    {expectedRentRoll.length}개 호실 가정
                  </span>
                </div>
                <div className="rounded-lg border border-amber-200 overflow-x-auto">
                  <table className="w-full text-sm text-left tabular-nums">
                    <thead className="bg-amber-50/70 border-b border-amber-200 text-amber-950 font-bold">
                      <tr>
                        <th className="py-1.5 px-2">층</th>
                        <th className="py-1.5 px-2">
                          {resolvedDisclosure.hideTenantNames ? "업종 (상호 비공개)" : "임차인·업종"}
                        </th>
                        <th className="py-1.5 px-2 text-right">보증금/월세(만)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100">
                      {expectedRentRoll.slice(0, 6).map((r, i) => {
                        const baseMatch = rentRoll.find((b) => b.floor === r.floor);
                        const changed =
                          baseMatch &&
                          (baseMatch.monthlyRentManwon !== r.monthlyRentManwon ||
                            baseMatch.depositManwon !== r.depositManwon ||
                            baseMatch.use !== r.use);
                        return (
                          <tr key={i} className={changed ? "bg-amber-50/40 italic" : ""}>
                            <td className="py-1.5 px-2 font-bold text-slate-900">{r.floor}</td>
                            <td className={`py-1.5 px-2 ${changed ? "text-amber-900 font-semibold" : "text-slate-700"}`}>
                              {maskImTenantDisplay(r, resolvedDisclosure)}
                            </td>
                            <td className={`py-1.5 px-2 text-right font-mono ${changed ? "text-amber-900 font-bold" : "text-slate-900"}`}>
                              {(r.depositManwon ?? 0).toLocaleString()} /{" "}
                              {(r.monthlyRentManwon ?? 0).toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </PreviewEditableUnit>
            )}

            {/* Section: Yield & Cash Flow */}
            <PreviewEditableUnit
              testId="im-mobile-section-07"
              unitId="im-unit-yield"
              label={`${secNo("07")} 수지 및 수익률 분석`}
              isActive={activeUnitId === "im-unit-yield"}
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                {secNo("07")} 수지 및 수익률 분석
              </span>
              <div className="p-3 bg-emerald-50/70 rounded-lg border border-emerald-200 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">현행 보증금 / 확인분 월합계</span>
                  <strong className="text-slate-900 tabular-nums text-right">
                    {contractSummary.confirmedUnitCount === 0 && totalDepositManwon === 0 && totalRentManwon === 0
                      ? (() => {
                          const depHint = (currentItem as { memoDepositHint?: { label?: string } } | undefined)?.memoDepositHint?.label;
                          return depHint ? `${depHint} / 미확인` : "미확인 / 미확인";
                        })()
                      : `${
                          totalDepositManwon > 0
                            ? formatKoreanCurrencyReadout(totalDepositManwon).replace(/^=\s*/, "")
                            : contractSummary.unconfirmedUnitCount > 0
                              ? `미확인 (${contractSummary.confirmedUnitCount}/${contractSummary.totalUnitCount} 확인)`
                              : "0원"
                        } / ${
                          totalRentManwon > 0
                            ? formatKoreanCurrencyReadout(totalRentManwon).replace(/^=\s*/, "")
                            : contractSummary.unconfirmedUnitCount > 0
                              ? "미확인"
                              : "0원"
                        }`}
                  </strong>
                </div>
                <div className="flex justify-between font-extrabold text-[#065F46] pt-1 border-t border-emerald-200/80">
                  <span>실투자 수익률</span>
                  <span>
                    {calculatedYield > 0
                      ? `${calculatedYield.toFixed(2)}%`
                      : "산출 대기 (임대 내역 확인 중)"}
                  </span>
                </div>
                {hasRentFreeEffectiveDiff && (
                  <>
                    <div
                      data-testid="im-preview-effective-rentfree-yield-row"
                      className="flex justify-between font-bold text-[#047857]"
                    >
                      <span>{rentFreeSummary.yieldRowLabel}</span>
                      <span className="tabular-nums whitespace-nowrap">
                        {rentFreeSummary.effectiveYieldPct!.toFixed(2)}%
                      </span>
                    </div>
                    {rentFreeSummary.hasMixedRecurrence &&
                      rentFreeSummary.steadyStateYieldPct != null && (
                        <div className="flex justify-between text-slate-700 font-semibold">
                          <span>2년차부터 (반복 렌트프리만 반영)</span>
                          <span className="tabular-nums whitespace-nowrap">
                            {rentFreeSummary.steadyStateYieldPct.toFixed(2)}%
                          </span>
                        </div>
                      )}
                  </>
                )}
                {(() => {
                  const grossYieldPct =
                    askingPriceManwon > 0 && totalRentManwon > 0
                      ? Math.round(((totalRentManwon * 12) / askingPriceManwon) * 100 * 100) / 100
                      : 0;
                  const landSqmNum = Number(String(landAreaSqm || "").replace(/,/g, ""));
                  const gfaSqmNum = Number(String(gfaSqm || "").replace(/,/g, ""));
                  const landPy2 =
                    Number.isFinite(landSqmNum) && landSqmNum > 0
                      ? Math.round(landSqmNum * 0.3025 * 100) / 100
                      : 0;
                  const gfaPy2 =
                    Number.isFinite(gfaSqmNum) && gfaSqmNum > 0
                      ? Math.round(gfaSqmNum * 0.3025 * 100) / 100
                      : 0;
                  const landPerPyMan =
                    askingPriceManwon > 0 && landPy2 > 0
                      ? Math.round(Math.round((askingPriceManwon * 10_000) / landPy2) / 10_000)
                      : 0;
                  const gfaPerPyMan =
                    askingPriceManwon > 0 && gfaPy2 > 0
                      ? Math.round(Math.round((askingPriceManwon * 10_000) / gfaPy2) / 10_000)
                      : 0;
                  const fmtPyPrice = (man: number) => `${man.toLocaleString("ko-KR")}만 원/평`;
                  return (
                    <>
                      {grossYieldPct > 0 && (
                        <div
                          data-testid="im-preview-gross-yield-row"
                          className="flex justify-between gap-2 text-slate-700"
                        >
                          <span>총수익률 (매매가 기준)</span>
                          <strong className="text-slate-900 tabular-nums whitespace-nowrap">
                            {grossYieldPct.toFixed(2)}%
                          </strong>
                        </div>
                      )}
                      {!resolvedDisclosure.hideAddressDetail && (landPerPyMan > 0 || gfaPerPyMan > 0) && (
                        <div
                          data-testid="im-preview-unit-prices-block"
                          className="space-y-1 pt-1 border-t border-emerald-200/60"
                        >
                          {landPerPyMan > 0 && (
                            <div className="flex justify-between gap-2 text-slate-700">
                              <span>토지 평당가</span>
                              <strong className="text-slate-900 tabular-nums whitespace-nowrap">
                                {fmtPyPrice(landPerPyMan)}
                              </strong>
                            </div>
                          )}
                          {gfaPerPyMan > 0 && (
                            <div className="flex justify-between gap-2 text-slate-700">
                              <span>연면적 평당가</span>
                              <strong className="text-slate-900 tabular-nums whitespace-nowrap">
                                {fmtPyPrice(gfaPerPyMan)}
                              </strong>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
                {askingPriceManwon > 0 && askingPriceManwon * 0.4 > 0 && (() => {
                  const fmtManKo = (rawMan: number) => {
                    const eqMan = Math.round(rawMan);
                    if (eqMan >= 10_000) {
                      const eok = Math.floor(eqMan / 10_000);
                      const rem = eqMan % 10_000;
                      return rem > 0
                        ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만 원`
                        : `${eok.toLocaleString("ko-KR")}억 원`;
                    }
                    return `${eqMan.toLocaleString("ko-KR")}만 원`;
                  };
                  const loan60ReqMan = Math.round(askingPriceManwon * 0.4);
                  const equityAfterDepMan = Math.max(0, loan60ReqMan - Math.round(totalDepositManwon || 0));
                  return (
                    <>
                      <div
                        data-testid="im-preview-equity-assumption-row"
                        className="flex justify-between gap-2 text-slate-700 pt-1 border-t border-emerald-200/60"
                      >
                        <span>대출 60% 가정 시 필요 자금</span>
                        <strong className="text-slate-900 tabular-nums whitespace-nowrap">
                          {fmtManKo(loan60ReqMan)}
                        </strong>
                      </div>
                      {totalDepositManwon > 0 && equityAfterDepMan > 0 && equityAfterDepMan !== loan60ReqMan && (
                        <div
                          data-testid="im-preview-equity-after-deposit-row"
                          className="flex justify-between gap-2 text-sm text-slate-600"
                        >
                          <span>보증금 승계 반영 실투입 자금</span>
                          <strong className="text-slate-800 tabular-nums whitespace-nowrap">
                            {fmtManKo(equityAfterDepMan)}
                          </strong>
                        </div>
                      )}
                    </>
                  );
                })()}
                {hasExpectedRentRoll && expectedYieldPct > 0 && (
                  <>
                    <div className="flex justify-between text-sm text-slate-600 pt-1 border-t border-emerald-200/60">
                      <span>갱신·정상화 가정 보증금 / 월세</span>
                      <strong>
                        {expectedDepositManwon.toLocaleString()}만 /{" "}
                        {expectedRentManwon.toLocaleString()}만
                      </strong>
                    </div>
                    <div className="flex justify-between font-extrabold text-[#B45309]">
                      <span>기대수익률</span>
                      <span>
                        {expectedYieldPct.toFixed(2)}%
                        {calculatedYield > 0 && expectedYieldPct > calculatedYield
                          ? ` (+${(expectedYieldPct - calculatedYield).toFixed(2)}%p)`
                          : ""}
                      </span>
                    </div>
                    {(expectedComparison.overallGrowthPct !== null ||
                      expectedComparison.adjustedGrowthPct !== null) && (
                      <div className="text-sm text-amber-950 font-semibold space-y-0.5 pt-0.5">
                        {expectedComparison.overallGrowthPct !== null && (
                          <div>
                            전체 월세: {expectedComparison.actualRentManwon.toLocaleString()}만 →{" "}
                            {expectedComparison.expectedRentManwon.toLocaleString()}만 (
                            {expectedComparison.overallGrowthPct >= 0 ? "+" : ""}
                            {expectedComparison.overallGrowthPct.toFixed(1)}%)
                          </div>
                        )}
                        {expectedComparison.adjustedGrowthPct !== null && (
                          <div>
                            조정 호실({expectedComparison.adjustedRowCount}건):{" "}
                            {expectedComparison.adjustedActualRentManwon.toLocaleString()}만 →{" "}
                            {expectedComparison.adjustedExpectedRentManwon.toLocaleString()}만 (
                            {expectedComparison.adjustedGrowthPct >= 0 ? "+" : ""}
                            {expectedComparison.adjustedGrowthPct.toFixed(1)}%)
                          </div>
                        )}
                      </div>
                    )}
                    <p className="text-sm text-[#64748B] break-keep">
                      ※ 임차인 재계약·수선비·보증금 확정 전 참고용 추정치 (증빙 필요)
                    </p>
                  </>
                )}
              </div>
            </PreviewEditableUnit>

            {/* Conditional Section: Comparable Transactions (only shown when >= 1 comp) */}
            {hasComps && (
              <PreviewEditableUnit
                testId="im-mobile-section-08"
                unitId="im-unit-comps"
                label={`${secNo("08")} 인근 실거래 비교`}
                isActive={activeUnitId === "im-unit-comps"}
                onActivate={onFocusEditorUnit}
                className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
              >
                <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                  {secNo("08")} 인근 실거래 비교 ({compRows.length}건)
                </span>
                <div className="space-y-1.5 text-sm">
                  {compRows.slice(0, 4).map((c, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 p-2 rounded-md bg-[#F8FAFC] border border-[#CBD5E1]"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#1D1D1F] truncate">{c.location || "인근 사례"}</div>
                        {c.note && <div className="text-[#515154] truncate">{c.note}</div>}
                      </div>
                      <div className="font-bold text-[#1D4ED8] shrink-0">
                        {c.price_eok ? `${c.price_eok}억` : ""}
                        {c.land_price_per_pyeong_manwon
                          ? ` · 평당 ${Number(c.land_price_per_pyeong_manwon).toLocaleString()}만`
                          : ""}
                      </div>
                    </div>
                  ))}
                </div>
              </PreviewEditableUnit>
            )}

            {/* Section: Photos */}
            <PreviewEditableUnit
              testId="im-mobile-section-09"
              unitId="im-unit-photos"
              label={`${secNo("09")} ${resolvedDisclosure.hideAddressDetail ? "현장 실사 안내" : "현장 사진"}`}
              isActive={activeUnitId === "im-unit-photos"}
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-2"
            >
              <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                {secNo("09")} {resolvedDisclosure.hideAddressDetail ? "현장 실사 안내" : "현장 사진"}
              </span>
              <p className="text-sm text-slate-700">
                {photoEntries.length > 0
                  ? `첨부 사진 ${photoEntries.length}장${hasVisibleCadastralImage ? " · 지적도 포함" : ""}`
                  : resolvedDisclosure.hideAddressDetail
                    ? "등록 사진 없음 · 동 중심 위치도 표시"
                    : "등록 사진 없음 · 현장 실사 안내로 대체"}
              </p>
              {photoEntries.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    {photoEntries.slice(0, 4).map((pe, idx) => {
                      const src = resolveRenderablePhotoSrc(pe);
                      if (!src) return null;
                      return (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={`${pe.id || pe.name}-${idx}`}
                          src={src}
                          alt={pe.caption?.trim() || "현장 사진"}
                          onError={(e) => {
                            const fallback = resolveKnownTestAssetUrl(pe.name);
                            if (
                              fallback &&
                              e.currentTarget.src !== window.location.origin + fallback
                            ) {
                              e.currentTarget.src = fallback;
                            } else {
                              e.currentTarget.style.display = "none";
                            }
                          }}
                          className="w-full h-20 object-cover rounded-lg border border-slate-200"
                        />
                      );
                    })}
                  </div>
                  {photoEntries.length > 0 && (
                    <div
                      data-testid="im-mobile-photos-overflow-indicator"
                      className="text-sm font-semibold text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <span>
                        총 {photoEntries.length}장 중 {Math.min(4, photoEntries.length)}장 미리보기
                      </span>
                      {photoEntries.length > 4 && (
                        <span className="font-bold text-[#1D4ED8] shrink-0">
                          +{photoEntries.length - 4}장 더보기
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </PreviewEditableUnit>

            {/* Section: Contact & Deal Terms */}
            <PreviewEditableUnit
              testId="im-mobile-section-10"
              unitId="im-unit-broker"
              label={`${secNo("10")} 거래 조건 및 담당 중개인`}
              isActive={activeUnitId === "im-unit-broker"}
              onActivate={onFocusEditorUnit}
              className="bg-white rounded-xl p-3.5 border border-[#CBD5E1] space-y-1.5"
            >
              <span className="text-sm font-bold text-[#515154] bg-slate-100 px-2.5 py-0.5 rounded inline-block">
                {secNo("10")} 거래 조건 및 담당 중개인
              </span>
              <p className="text-sm font-bold text-slate-900 break-keep">
                {[brokerageName, brokerName, brokerPhone].filter(Boolean).join(" · ") ||
                  "담당 공인중개사 안내"}
              </p>
              <p className="text-sm text-slate-600 break-keep">
                {handoverNote ||
                  (/사옥/.test(String(postureKoreanLabel || "")) &&
                  !rentRoll.some((r) => r.status === "occupied" || r.status === "jeonse")
                    ? "잔금 시 전층 명도 조건"
                    : /개발|신축|가치/.test(String(postureKoreanLabel || ""))
                      ? "현황 인도 조건 · 철거 및 인허가 일정 협의"
                      : "기존 임대차 계약 승계 조건")}
              </p>
            </PreviewEditableUnit>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="im-pptx-deck-preview">
          <div className="flex items-center justify-between gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 shadow-2xs">
            <label
              htmlFor="im-slide-filter-select"
              className="sr-only"
            >
              슬라이드
            </label>
            <select
              id="im-slide-filter-select"
              data-testid="im-slide-filter-select"
              aria-label="발표자료 슬라이드 선택"
              value={activeSlideFilter}
              onChange={(e) => onChangeSlideFilter(e.target.value)}
              className="min-h-[44px] flex-1 min-w-0 rounded border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-1 text-base sm:text-sm font-bold text-[#0F172A] cursor-pointer"
            >
              <option value="all">전체 {basicImSlides.length}면 보기</option>
              {basicImSlides.map((s, idx) => (
                <option key={s.id || s.no} value={s.no}>
                  {idx + 1} / {basicImSlides.length}면 · {s.title}
                </option>
              ))}
            </select>
            {fullscreenLinkEl}
          </div>

          <div className="space-y-3">
            {(activeSlideFilter === "all"
              ? basicImSlides
              : basicImSlides.filter((s) => s.no === activeSlideFilter)
            ).map((slide) => (
              <React.Fragment key={slide.id || slide.no}>{renderSlideCard(slide)}</React.Fragment>
            ))}
          </div>

          {previewLifecycle === "published_dirty" && (
            <div
              data-testid="im-pptx-published-dirty-banner"
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50/90 px-3 py-2 text-sm text-amber-950 space-y-1"
            >
              <div className="font-extrabold">
                수정 중인 초안 (기존 고객 공개본과 별도 · 반영 전)
              </div>
              {fieldDiffs && fieldDiffs.length > 0 && (
                <div className="space-y-0.5 text-sm">
                  {fieldDiffs.map((diff) => (
                    <div key={diff.label} data-testid="im-pptx-field-diff" className="break-keep">
                      <span className="font-bold">{diff.label}:</span>{" "}
                      <span className="font-semibold text-[#065F46]">
                        기존 고객본 {diff.liveValue}
                      </span>{" "}
                      <span aria-hidden="true">→</span>{" "}
                      <span className="font-extrabold text-[#92400E]">
                        수정 합계 {diff.draftValue}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 하단 비침습 슬림 동기화 상태바 및 중개사 전용 안내 (미리보기 상단 침습 완전 제거) */}
      <div
        data-testid="im-preview-bottom-bar"
        className={
          isCompactLiveDraft || previewTab === "pptx"
            ? "sr-only"
            : previewLifecycle === "published_dirty"
            ? "sticky bottom-0 z-20 bg-[#F5F5F7]/95 backdrop-blur-md pt-1"
            : ""
        }
      >
        <PreviewCausalityBar
          lifecycle={previewLifecycle}
          compactLiveDraft
          onResyncPublished={onQuickGenerate}
          resyncButtonLabel="고친 내용 고객 화면에 반영"
          isSyncing={isGenerating}
          publishedTitle={publishedTitle}
          draftTitle={draftTitle}
          fieldDiffs={fieldDiffs}
          auxActionSlot={!isCompactLiveDraft ? fullscreenLinkEl : undefined}
        />
      </div>

      {previewTab !== "pptx" && (
        <ImDeckReadinessBar
          address={address}
          askingPriceManwon={askingPriceManwon}
          gfaSqm={gfaSqm}
          landAreaSqm={landAreaSqm}
          hasRentRollRow={rentRoll.some(
            (r) =>
              (r.depositManwon || 0) > 0 ||
              (r.monthlyRentManwon || 0) > 0 ||
              r.status === "owner" ||
              r.status === "jeonse" ||
              Boolean(r.tenantName?.trim())
          )}
          hasVerifiedRentRollAmounts={
            rentRoll.length > 0 ? hasAnyRentRollAmounts && contractSummary.unconfirmedUnitCount === 0 : undefined
          }
          confirmedUnitCount={contractSummary.confirmedUnitCount}
          totalUnitCount={contractSummary.totalUnitCount}
          unconfirmedUnitCount={contractSummary.unconfirmedUnitCount}
          photoCount={photoEntries.length}
          onFocusEditorUnit={onFocusEditorUnit}
          trailingSlot={isCompactLiveDraft ? fullscreenLinkEl : undefined}
        />
      )}

      {previewLifecycle === "published_clean" && handoffBuildingId && (
        <div
          data-testid="im-cross-door-handoff"
          className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm shadow-2xs space-y-0.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5">
            <span className="font-bold text-[#334155] whitespace-nowrap">
              이어서 할 일 (나만 보여요):
            </span>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <Link
                href={`/broker/w/dealcards?buildingId=${encodeURIComponent(handoffBuildingId)}`}
                data-testid="im-handoff-dealcard-link"
                className="inline-flex min-h-[44px] items-center font-bold text-[#1D4ED8] hover:underline whitespace-nowrap"
              >
                딜카드 고치기 ›
              </Link>
              <Link
                href={`/broker/w/newsletter?addDealId=${encodeURIComponent(handoffBuildingId)}`}
                data-testid="im-handoff-newsletter-link"
                className="inline-flex min-h-[44px] items-center font-bold text-[#1D4ED8] hover:underline whitespace-nowrap"
              >
                부동산뉴스 넣기 ›
              </Link>
              <Link
                href={`/broker/w/inbox?buildingId=${encodeURIComponent(handoffBuildingId)}&intent=inquiries`}
                data-testid="im-handoff-inbox-link"
                className="inline-flex min-h-[44px] items-center font-bold text-[#1D4ED8] hover:underline whitespace-nowrap"
              >
                문의 고객 보기 ›
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
