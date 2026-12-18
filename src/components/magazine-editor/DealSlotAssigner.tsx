"use client";

import React from "react";
import { Building2 } from "lucide-react";
import { AiCommentRecommendButton } from "@/components/broker/studio/AiCommentRecommendButton";
import {
  EditorSectionCard,
  FieldGroupWell,
} from "@/components/workspace/EditorPrimitives";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import type { NewsletterToneStance } from "@/domain/magazine/news-channels";

export interface AssignableDealItem {
  id: string;
  title: string;
  address: string;
  price: string;
  yield: string;
  photoUrl: string | null;
  areaSignal?: string;
  assetType?: string;
  priceBand?: string;
  areaLabel?: string;
  hasIm?: boolean;
  isPendingMagazineDeal?: boolean;
  isLandDev?: boolean;
  landPricePerPyeongLabel?: string;
  /** 중개사 전용 관리명 — 브로커 선택 화면 배지 전용(공개 DTO 직렬화 제외) */
  managementName?: string;
}

export interface DealSlotAssignerProps {
  deals: AssignableDealItem[];
  selectedDealIds: string[];
  onToggleDeal: (dealId: string) => void;
  onRequestReplaceDeal?: (dealId: string) => void;
  dealComments?: Record<string, string>;
  onChangeDealComment?: (dealId: string, comment: string) => void;
  toneStance?: NewsletterToneStance;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  isLoading?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
}

export const MAX_NEWSLETTER_FEATURED_DEALS = 6;

function sanitizeCandidateDisplayTitle(rawTitle: string, publicPrice: string): string {
  const cleaned = (rawTitle || "").trim();
  if (!cleaned) return "추천 매물";
  // Strip internal raw price parentheticals like "(근생, 95억)" or trailing raw "58억" when public blind price/협의 is shown separately below
  const withoutPriceParen = cleaned.replace(
    /\s*\([^)]*?\d[\d,.]*\s*억[^)]*\)/g,
    "",
  );
  if (publicPrice && /협의|~/.test(publicPrice)) {
    return (
      withoutPriceParen
        .replace(/\s+\d[\d,.]*\s*억(?:\s*원)?(?=$|\s)/g, "")
        .trim() || cleaned
    );
  }
  return withoutPriceParen.trim() || cleaned;
}

export function DealSlotAssigner({
  deals,
  selectedDealIds,
  onToggleDeal,
  onRequestReplaceDeal,
  dealComments = {},
  onChangeDealComment,
  toneStance = "positive",
  defaultExpanded = true,
  expanded,
  onToggleExpanded,
  isLoading = false,
  loadError = null,
  onRetryLoad,
}: DealSlotAssignerProps) {
  const [internalExpanded, setInternalExpanded] = React.useState<boolean>(
    () => defaultExpanded || selectedDealIds.length > 0,
  );
  React.useEffect(() => {
    if (selectedDealIds.length > 0) setInternalExpanded(true);
  }, [selectedDealIds.length]);
  const isExpanded = expanded !== undefined ? expanded : internalExpanded;
  const handleToggleExpand = () => {
    if (onToggleExpanded) onToggleExpanded();
    else setInternalExpanded((prev) => !prev);
  };
  const isAtMaxLimit = selectedDealIds.length >= MAX_NEWSLETTER_FEATURED_DEALS;
  const titleCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of deals) {
      const displayPublicPrice = d.priceBand || d.price;
      const sanitized = sanitizeCandidateDisplayTitle(d.title, displayPublicPrice);
      counts.set(sanitized, (counts.get(sanitized) ?? 0) + 1);
    }
    return counts;
  }, [deals]);
  const orderedDeals = React.useMemo(() => {
    const picked: AssignableDealItem[] = [];
    const pickedIds = new Set<string>();
    for (const selId of selectedDealIds) {
      const found = deals.find(
        (d) =>
          d.id === selId ||
          ((d as { buildingId?: string | null }).buildingId &&
            (d as { buildingId?: string | null }).buildingId === selId),
      );
      if (found && !pickedIds.has(found.id)) {
        picked.push(found);
        pickedIds.add(found.id);
      }
    }
    const rest = deals.filter((d) => !pickedIds.has(d.id));
    return [...picked, ...rest];
  }, [deals, selectedDealIds]);

  const pendingFocusRestoreIdRef = React.useRef<string | null>(null);

  return (
    <EditorSectionCard
      data-testid="deal-slot-assigner"
      ariaLabel="뉴스레터 추천 매물 고르기"
      className="border-slate-200 bg-white text-slate-900"
      title={
        <span
          id="deal-slot-assigner-heading"
          data-testid="deal-slot-assigner-heading"
          tabIndex={-1}
          className="inline-flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
        >
          <Building2 className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
          <span>추천 매물 고르기</span>
        </span>
      }
      headerAction={
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <span
            data-testid="deal-slot-selected-count"
            className="rounded border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-sm font-bold text-slate-900 tabular-nums"
          >
            선택 {selectedDealIds.length}/{MAX_NEWSLETTER_FEATURED_DEALS}
          </span>
          {deals.length > 0 && (
            <button
              type="button"
              data-testid="toggle-deal-slot-assigner-btn"
              aria-expanded={isExpanded}
              onClick={handleToggleExpand}
              className="min-h-[44px] max-w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              {isExpanded ? "목록 접기 ▴" : "매물 선택 펼치기 ▾"}
            </button>
          )}
        </div>
      }
      bodyClassName={isExpanded || deals.length === 0 ? "p-3 sm:p-4 space-y-2.5" : "hidden"}
    >
      {deals.length === 0 ? (
        isLoading ? (
          <div
            data-testid="deal-slot-loading-state"
            role="status"
            className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center space-y-1"
          >
            <p className="text-base font-bold text-[#1D1D1F]">
              등록된 매물을 불러오는 중...
            </p>
            <p className="text-sm font-medium text-[#475569]">
              매물 목록이 확인되면 바로 선택해 넣을 수 있습니다.
            </p>
          </div>
        ) : loadError ? (
          <div
            data-testid="deal-slot-error-state"
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 p-5 text-center space-y-2"
          >
            <p className="text-base font-bold text-[#92400E] break-keep">{loadError}</p>
            {onRetryLoad && (
              <button
                type="button"
                data-testid="deal-slot-retry-load-btn"
                onClick={onRetryLoad}
                className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-amber-400 bg-white px-4 py-2 text-sm font-bold text-[#92400E] hover:bg-amber-100 cursor-pointer"
              >
                다시 불러오기
              </button>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center space-y-1">
            <p className="text-base font-bold text-[#1D1D1F]">
              아직 등록된 매물이 없습니다
            </p>
            <p className="text-sm font-medium text-[#475569]">
              매물 카드 작업공간에서 매물을 등록하면 이곳에서 바로 선택해 넣을 수 있습니다.
            </p>
          </div>
        )
      ) : (
        <ul className="space-y-2">
          {orderedDeals.map((deal) => {
            const isSelected = selectedDealIds.includes(deal.id);
            const isDisabledByCap = !isSelected && isAtMaxLimit;
            const currentComment = dealComments[deal.id] ?? "";
            const commentInputId = `deal-comment-input-${deal.id}`;
            const displayPublicPrice = deal.priceBand || deal.price;
            const cleanDisplayTitle = sanitizeCandidateDisplayTitle(
              deal.title,
              displayPublicPrice,
            );
            const isDuplicateTitle = (titleCounts.get(cleanDisplayTitle) ?? 0) > 1;
            const safeRegionClue =
              (deal.areaSignal && deal.areaSignal.trim()) ||
              (deal.address && deal.address !== "주소 미입력" ? deal.address.trim() : "");
            const safeAreaClue = (deal.areaLabel || "").trim();
            const safePriceClue =
              displayPublicPrice && displayPublicPrice !== "-" ? displayPublicPrice.trim() : "";
            const brokerMgmtName = (deal.managementName || "").trim();
            const distinguishingClues = [
              safeRegionClue,
              safeAreaClue,
              safePriceClue,
              brokerMgmtName,
            ].filter(Boolean);
            const checkboxAriaLabel = `${cleanDisplayTitle}${
              distinguishingClues.length > 0 ? ` (${distinguishingClues.join(" · ")})` : ""
            } 매물 선택`;
            const fallbackSeed = [cleanDisplayTitle, deal.address, displayPublicPrice, deal.yield]
              .filter((v) => v && v !== "-")
              .join(" · ");
            const duplicateClueText =
              safeAreaClue ||
              safeRegionClue ||
              (safePriceClue ? `희망가 ${safePriceClue}` : "매물 비교");
            const showAddressInSummary =
              Boolean(deal.address) &&
              (!isDuplicateTitle || duplicateClueText !== deal.address);
            const showAreaInSummary =
              Boolean(deal.areaLabel) &&
              (!isDuplicateTitle || duplicateClueText !== deal.areaLabel);
            const showPriceInSummary =
              !isDuplicateTitle || duplicateClueText !== `희망가 ${safePriceClue}`;
            const summaryLine = [
              showAddressInSummary ? deal.address : "",
              showAreaInSummary ? deal.areaLabel : "",
              showPriceInSummary ? `희망가 ${displayPublicPrice}` : "",
              deal.yield && deal.yield !== "-"
                ? `연 수익률 ${deal.yield}`
                : deal.landPricePerPyeongLabel || "",
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <li
                key={deal.id}
                data-testid={`deal-slot-item-${deal.id}`}
                className={`rounded-lg border p-2.5 sm:p-3 transition-all space-y-2 ${
                  isSelected
                    ? WORKBENCH_V4.choiceActive
                    : isDisabledByCap
                      ? "border-slate-200 bg-slate-50/70 opacity-75"
                      : "border-slate-200 bg-white hover:bg-[#F8FAFC]"
                }`}
              >
                <label
                  htmlFor={`deal-checkbox-${deal.id}`}
                  className={`flex min-h-[48px] w-full flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
                    isDisabledByCap ? "cursor-not-allowed" : "cursor-pointer"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
                    <input
                      id={`deal-checkbox-${deal.id}`}
                      type="checkbox"
                      checked={isSelected}
                      disabled={isDisabledByCap}
                      onChange={() => {
                        pendingFocusRestoreIdRef.current = deal.id;
                        onToggleDeal(deal.id);
                        if (typeof window !== "undefined") {
                          window.requestAnimationFrame(() => {
                            const targetId = pendingFocusRestoreIdRef.current;
                            if (targetId && typeof document !== "undefined") {
                              const el = document.getElementById(`deal-checkbox-${targetId}`);
                              if (el && document.activeElement !== el) {
                                el.focus({ preventScroll: true });
                              }
                            }
                            pendingFocusRestoreIdRef.current = null;
                          });
                        }
                      }}
                      aria-label={checkboxAriaLabel}
                      className="mt-1 h-5 w-5 shrink-0 rounded border-[#64748B] text-[#1D4ED8] focus:ring-[#1D4ED8] disabled:cursor-not-allowed sm:mt-0"
                    />
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#CBD5E1] bg-[#F1F5F9] sm:h-11 sm:w-11">
                      {deal.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={deal.photoUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Building2
                          className="h-5 w-5 text-[#475569]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="break-keep text-base font-bold leading-snug text-slate-900">
                          {cleanDisplayTitle}
                        </p>
                        {isDuplicateTitle && (
                          <span
                            data-testid={`deal-duplicate-clue-${deal.id}`}
                            className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-sm font-bold text-amber-950 leading-tight"
                          >
                            {duplicateClueText}
                          </span>
                        )}
                        {deal.isPendingMagazineDeal && (
                          <span
                            data-testid={`deal-im-pending-badge-${deal.id}`}
                            className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-sm font-bold text-[#3730A3] leading-tight"
                          >
                            IM 대기
                          </span>
                        )}
                        {brokerMgmtName && (
                          <span
                            data-testid={`deal-broker-mgmt-badge-${deal.id}`}
                            className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-sm font-semibold text-[#1E40AF] leading-tight"
                          >
                            {brokerMgmtName}
                          </span>
                        )}
                      </div>
                      <p className="break-keep text-sm font-medium leading-snug text-[#475569]">
                        {summaryLine}
                      </p>
                    </div>
                  </div>

                  <span
                    aria-hidden="true"
                    className={`self-end sm:self-center shrink-0 inline-flex min-h-[44px] items-center rounded-md border px-2.5 py-1 text-sm font-bold transition ${
                      isSelected
                        ? "border-[#1E293B] bg-[#1E293B] text-white"
                        : isDisabledByCap
                          ? "border-slate-200 bg-slate-100 text-slate-500"
                          : "border-[#CBD5E1] bg-white text-[#1D1D1F]"
                    }`}
                  >
                    {isSelected ? "✓ 선택됨" : isDisabledByCap ? `${MAX_NEWSLETTER_FEATURED_DEALS}건 한도` : "+ 담기"}
                  </span>
                </label>

                {isDisabledByCap && onRequestReplaceDeal && (
                  <div className="flex items-center justify-end pt-1">
                    <button
                      type="button"
                      data-testid={`deal-slot-replace-trigger-${deal.id}`}
                      onClick={() => onRequestReplaceDeal(deal.id)}
                      className="inline-flex min-h-[44px] items-center rounded-md border border-[#1D4ED8] bg-white px-3 py-1.5 text-sm font-bold text-[#1E3A8A] hover:bg-blue-50 cursor-pointer"
                    >
                      기존 6개 중 1개와 바꾸기
                    </button>
                  </div>
                )}

                {isSelected && onChangeDealComment && (
                  <FieldGroupWell
                    label="이 매물 한 줄 추천글"
                    htmlFor={commentInputId}
                    headerAction={
                      <AiCommentRecommendButton
                        currentValue={currentComment}
                        fallbackContext={fallbackSeed}
                        toneStance={toneStance}
                        dealContext={{
                          title: deal.title,
                          region: deal.areaSignal || deal.address,
                          posture:
                            (deal as { posture?: string }).posture || deal.assetType,
                          priceBand: deal.priceBand || (deal.price !== "-" ? deal.price : undefined),
                          area: deal.areaLabel,
                          points: Array.isArray((deal as { points?: string[] }).points)
                            ? (deal as { points?: string[] }).points
                            : undefined,
                        }}
                        onChangeValue={(next) => onChangeDealComment(deal.id, next)}
                        label="AI로 추천글 쓰기"
                        ariaLabel={`${deal.title} AI로 추천글 쓰기`}
                      />
                    }
                  >
                    <input
                      id={commentInputId}
                      type="text"
                      data-v4-input="true"
                      value={currentComment}
                      onChange={(e) => onChangeDealComment(deal.id, e.target.value)}
                      placeholder="예: 역세권 도보 3분 코너 건물로 임차 수요가 꾸준합니다."
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </FieldGroupWell>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </EditorSectionCard>
  );
}
