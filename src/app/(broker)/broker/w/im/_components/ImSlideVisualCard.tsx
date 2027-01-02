"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatKoreanCurrencyReadout,
  type RentRollRowItem,
} from "@/lib/rent-roll/tsv-parser";
import {
  computeRentFreeEffectiveYieldSummary,
  resolveEffectiveRentRollStatus,
  resolveRentRollRowAmountState,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import {
  LOCATION_SIGNAL_META,
  resolveClientLocationSignals,
  type LocationGradeKey,
  type LocationGradeValue,
} from "@/domain/building/mobile-im/broker-extras";
import {
  formatCanonicalBlindAreaBand,
  maskBlindHighlightSpecProse,
  maskImTenantDisplay,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  scrubExactAreasInProse,
  type ImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import {
  resolveRenderablePhotoSrc,
  type BasicImSlideSummary,
  type ImAxiosHighlight,
  type ImPhotoEntry,
} from "./im-workspace-types";
import { pickCanonicalCoverPhoto } from "@/lib/im-lite/canonical-im-fields";
import { collapseRepeatedBlindTenantPlaceholders } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import { stripTrailingKoreanParticle } from "@/lib/deal-card/memo-redaction-chips";

const SLIDE_NO_TO_UNIT_ID: Record<string, string> = {
  "01": "im-unit-cover",
  "02": "im-unit-highlights",
  "03": "im-unit-building",
  "04": "im-unit-location",
  "05": "im-unit-land",
  "06": "im-unit-rentroll",
  "07": "im-unit-yield",
  "08": "im-unit-comps",
  "09": "im-unit-photos",
  "10": "im-unit-broker",
};

const SLIDE6_PREVIEW_ROW_LIMIT = 4;

export function resolveSlideDisplayNumber(slideNo: string): number | string {
  if (slideNo === "표지") {
    return 1;
  }
  const numericNo = Number(slideNo);
  return Number.isFinite(numericNo) ? numericNo + 1 : slideNo;
}

export function formatSlidePageLabel(slideNo: string, totalSlides: number): string {
  const displayNo = resolveSlideDisplayNumber(slideNo);
  return `${displayNo} / ${totalSlides}면`;
}

export function formatManwonTotalWithEokHint(manwon: number): string {
  const rounded = Math.round((Number(manwon) || 0) * 10) / 10;
  if (rounded <= 0) return "0만 원";
  if (rounded >= 10_000) {
    const readout = formatKoreanCurrencyReadout(rounded).replace(/^=\s*/, "").trim();
    if (readout) {
      return readout.endsWith("원") ? readout : `${readout} 원`;
    }
  }
  return `${rounded.toLocaleString("ko-KR")}만 원`;
}

function formatSlide6PreviewTenantLabel(
  row: RentRollRowItem,
  policy: ImDisclosurePolicy
): string {
  const rowSt = resolveEffectiveRentRollStatus(row);
  if (rowSt === "unconfirmed") return "미확인";
  if (rowSt === "free") return "무상임대";
  if (rowSt === "merged_contract") {
    return `${maskImTenantDisplay(row, policy, "임대")} (통합계약)`;
  }
  return maskImTenantDisplay(row, policy, "임대");
}

function formatCompactDepositOrRentKo(manwon: number): string {
  const v = Math.round(Number(manwon) || 0);
  if (v <= 0) return "0만";
  if (v >= 10_000) {
    const eok = Math.floor(v / 10_000);
    const rem = v % 10_000;
    return rem > 0
      ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만`
      : `${eok.toLocaleString("ko-KR")}억`;
  }
  return `${v.toLocaleString("ko-KR")}만`;
}

function formatSlide6PreviewAmountLabel(row: RentRollRowItem): string {
  const rowSt = resolveEffectiveRentRollStatus(row);
  if (rowSt === "unconfirmed") return "미확인";
  if (rowSt === "merged_contract") return "통합계약";
  if (rowSt === "free") return "무상";
  if (rowSt === "vacant") return "공실";
  if (rowSt === "owner") return "자가";
  if (rowSt === "jeonse") {
    const depVal =
      resolveRentRollRowAmountState(row, "deposit") === "entered"
        ? formatCompactDepositOrRentKo(row.depositManwon ?? 0)
        : "미입력";
    return `전세 ${depVal}`;
  }
  const depState = resolveRentRollRowAmountState(row, "deposit");
  const rentState = resolveRentRollRowAmountState(row, "monthlyRent");
  if (depState !== "entered" && rentState !== "entered") {
    return "금액 미입력";
  }
  const depVal = row.depositManwon ?? 0;
  const depText =
    depState === "entered"
      ? depVal >= 10_000
        ? formatCompactDepositOrRentKo(depVal)
        : `${depVal.toLocaleString("ko-KR")}`
      : "미입력";
  const rentText =
    rentState === "entered"
      ? `${(row.monthlyRentManwon ?? 0).toLocaleString("ko-KR")}만`
      : "미입력";
  return `${depText}/${rentText}`;
}

function formatSlide6ModalDepositCell(row: RentRollRowItem): string {
  const rowSt = resolveEffectiveRentRollStatus(row);
  if (rowSt === "unconfirmed") return "미확인";
  if (rowSt === "merged_contract") return "통합계약";
  if (rowSt === "free") return "무상";
  if (rowSt === "vacant" || rowSt === "owner") return "—";
  if (resolveRentRollRowAmountState(row, "deposit") !== "entered") return "미입력";
  return `${(row.depositManwon ?? 0).toLocaleString("ko-KR")}만 원`;
}

function formatSlide6ModalRentCell(row: RentRollRowItem): string {
  const rowSt = resolveEffectiveRentRollStatus(row);
  if (rowSt === "unconfirmed") return "미확인";
  if (rowSt === "merged_contract") return "통합계약";
  if (rowSt === "free") return "무상";
  if (rowSt === "vacant" || rowSt === "owner") return "—";
  if (resolveRentRollRowAmountState(row, "monthlyRent") !== "entered") return "미입력";
  return `${(row.monthlyRentManwon ?? 0).toLocaleString("ko-KR")}만 원`;
}

interface ImSlide06RentRollFooterProps {
  slide: BasicImSlideSummary;
  displaySlideNo: number | string;
  slidePageLabel: string;
  rentRoll: RentRollRowItem[];
  disclosurePolicy?: ImDisclosurePolicy;
  publishedRentManwon?: number | null;
  isPublishedDirty?: boolean;
}

function ImSlide06RentRollFooter({
  slide,
  displaySlideNo,
  slidePageLabel,
  rentRoll,
  disclosurePolicy,
  publishedRentManwon,
  isPublishedDirty,
}: ImSlide06RentRollFooterProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isNarrowModal, setIsNarrowModal] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );
  const viewAllBtnRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const modalBodyRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const savedWindowScrollYRef = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncViewport = () => {
      setIsNarrowModal(window.innerWidth < 640);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  const resolvedDisclosure = resolveImDisclosurePolicy(disclosurePolicy);
  const contractSummary = summarizeRentRollContracts(rentRoll);
  const showPublishedBaselineDiff =
    Boolean(isPublishedDirty) &&
    typeof publishedRentManwon === "number" &&
    Math.abs(publishedRentManwon - contractSummary.totalMonthlyRentManwon) >= 1;
  const hasOmittedRows = rentRoll.length > SLIDE6_PREVIEW_ROW_LIMIT;
  const displayedCount = Math.min(SLIDE6_PREVIEW_ROW_LIMIT, rentRoll.length);
  const isAllDepositMissing =
    contractSummary.activeLeaseContractCount > 0 && contractSummary.confirmedDepositContractCount === 0;
  const isAllRentMissing =
    contractSummary.activeLeaseContractCount > 0 && contractSummary.confirmedRentContractCount === 0;
  const depositTotalLabel = isAllDepositMissing
    ? "미입력 (계산 대기)"
    : contractSummary.hasAnyMissingDeposit
      ? `확인분 ${formatManwonTotalWithEokHint(contractSummary.totalDepositManwon)} (${contractSummary.confirmedDepositContractCount}/${contractSummary.activeLeaseContractCount}건)`
      : formatManwonTotalWithEokHint(contractSummary.totalDepositManwon);
  const rentTotalLabel = isAllRentMissing
    ? "월세 미입력 · 수익률 계산 대기"
    : contractSummary.hasAnyMissingRent
      ? `확인분 ${formatManwonTotalWithEokHint(contractSummary.totalMonthlyRentManwon)} (${contractSummary.confirmedRentContractCount}/${contractSummary.activeLeaseContractCount}건)`
      : formatManwonTotalWithEokHint(contractSummary.totalMonthlyRentManwon);

  const closeModal = () => {
    setIsModalOpen(false);
    if (typeof window !== "undefined") {
      window.scrollTo?.(window.scrollX, savedWindowScrollYRef.current);
    }
    viewAllBtnRef.current?.focus({ preventScroll: true });
  };

  const openModal = () => {
    if (typeof window !== "undefined") {
      savedWindowScrollYRef.current = window.scrollY;
    }
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (!isModalOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        viewAllBtnRef.current?.focus({ preventScroll: true });
      }
      return;
    }

    wasOpenRef.current = true;
    if (modalBodyRef.current) {
      modalBodyRef.current.scrollTop = 0;
    }
    closeBtnRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeModal();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          e.stopImmediatePropagation();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          e.stopImmediatePropagation();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [isModalOpen]);

  const modalNode =
    isModalOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="im-slide6-full-table-title"
            data-testid="im-slide6-full-table-modal"
            className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) {
                closeModal();
              }
            }}
          >
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden text-[#0F172A]">
              <div className="px-4 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      data-testid="im-slide6-modal-slide-indicator"
                      className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-300 text-sm font-mono font-bold text-[#334155]"
                    >
                      {slidePageLabel}
                    </span>
                    <span className="text-sm font-semibold text-[#475569]">
                      {resolvedDisclosure.hideTenantNames
                        ? "상호 비공개 기준"
                        : "상호 공개 기준"}
                    </span>
                  </div>
                  <h3
                    id="im-slide6-full-table-title"
                    className="text-base font-extrabold text-[#0F172A] break-keep"
                  >
                    {displaySlideNo}면 · {slide.title} · 전체 {rentRoll.length}호실 검산
                  </h3>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  data-testid="im-slide6-modal-close-btn"
                  aria-label={`${displaySlideNo}면으로 돌아가기 (전체 표 닫기)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeModal();
                  }}
                  className="min-h-[48px] min-w-[48px] px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-extrabold cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                >
                  {displaySlideNo}면으로 돌아가기
                </button>
              </div>

              <div
                ref={modalBodyRef}
                data-testid="im-slide6-modal-body"
                className="min-h-0 flex-1 overflow-y-auto p-4 pb-6 space-y-3"
              >
                <div
                  data-testid="im-slide6-modal-totals"
                  className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-sm"
                >
                  <span className="font-bold text-[#334155]">
                    전체 {rentRoll.length}호실 · 집계 계약{" "}
                    {contractSummary.confirmedContractCount}건
                    {contractSummary.unconfirmedUnitCount > 0
                      ? ` (미확인 ${contractSummary.unconfirmedUnitCount}호실 제외)`
                      : ""}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-extrabold tabular-nums">
                    <span className="text-[#0F172A]">
                      보증금 합계 {depositTotalLabel}
                    </span>
                    <span className="text-[#065F46]">
                      월세 합계 {rentTotalLabel}
                    </span>
                  </div>
                  {showPublishedBaselineDiff && typeof publishedRentManwon === "number" && (
                    <div
                      data-testid="im-slide6-modal-published-comparison"
                      className="w-full text-sm font-bold text-[#92400E]"
                    >
                      기존 고객본 월세 {publishedRentManwon.toLocaleString("ko-KR")}만 원 (미반영)
                    </div>
                  )}
                </div>

                {isNarrowModal ? (
                  <div
                    data-testid="im-slide6-modal-mobile-list"
                    className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden"
                  >
                    {rentRoll.map((r, idx) => (
                      <div
                        key={r.id || `${r.floor}-${idx}`}
                        data-testid={`im-slide6-modal-row-${idx}`}
                        data-row-id={r.id || undefined}
                        className="px-3.5 py-2.5 space-y-1"
                      >
                        <div
                          data-testid={`im-slide6-modal-row-primary-${idx}`}
                          className="flex items-baseline justify-between gap-2"
                        >
                          <span className="font-extrabold text-[#0F172A] break-keep min-w-0">
                            {r.floor}
                            {r.unit ? ` · ${r.unit}` : ""}
                          </span>
                          <span className="font-mono tabular-nums font-extrabold text-[#065F46] whitespace-nowrap shrink-0">
                            월세 {formatSlide6ModalRentCell(r)}
                          </span>
                        </div>
                        <div
                          data-testid={`im-slide6-modal-row-secondary-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm text-[#334155]"
                        >
                          <span className="break-keep min-w-0">
                            {formatSlide6PreviewTenantLabel(r, resolvedDisclosure)}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-[#0F172A] whitespace-nowrap shrink-0">
                            보증금 {formatSlide6ModalDepositCell(r)}
                          </span>
                        </div>
                      </div>
                    ))}
                    <div
                      data-testid="im-slide6-modal-tfoot"
                      className="bg-slate-50 border-t-2 border-slate-300 px-3.5 py-2.5 space-y-1 font-extrabold text-[#0F172A]"
                    >
                      <div className="text-sm">전체 {rentRoll.length}호실 합계</div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono tabular-nums text-sm">
                        <span>보증금 {depositTotalLabel}</span>
                        <span className="text-[#065F46]">월세 {rentTotalLabel}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table
                      data-testid="im-slide6-modal-table"
                      className="w-full text-sm text-left border-collapse"
                    >
                      <thead className="bg-slate-50 border-b border-slate-200 text-[#334155] font-bold">
                        <tr>
                          <th className="py-2.5 px-3 whitespace-nowrap">층 · 호실</th>
                          <th className="py-2.5 px-3">
                            {resolvedDisclosure.hideTenantNames
                              ? "임차 현황 (상호 비공개)"
                              : "임차인 · 업종"}
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            보증금
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            월세
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {rentRoll.map((r, idx) => (
                          <tr
                            key={r.id || `${r.floor}-${idx}`}
                            data-testid={`im-slide6-modal-row-${idx}`}
                            data-row-id={r.id || undefined}
                          >
                            <td className="py-2 px-3 font-bold text-[#0F172A] whitespace-nowrap">
                              {r.floor}
                              {r.unit ? ` · ${r.unit}` : ""}
                            </td>
                            <td className="py-2 px-3 text-[#334155] break-keep">
                              {formatSlide6PreviewTenantLabel(r, resolvedDisclosure)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                              {formatSlide6ModalDepositCell(r)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                              {formatSlide6ModalRentCell(r)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot
                        data-testid="im-slide6-modal-tfoot"
                        className="bg-slate-50 border-t-2 border-slate-300 font-extrabold text-[#0F172A]"
                      >
                        <tr>
                          <td colSpan={2} className="py-2.5 px-3">
                            전체 {rentRoll.length}호실 합계
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {depositTotalLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#065F46] whitespace-nowrap">
                            {rentTotalLabel}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <div
        data-testid="im-slide6-summary-footer"
        className="px-3 py-2 bg-[#F8FAFC] border-t border-slate-200 flex flex-col gap-1.5 text-sm text-[#0F172A]"
      >
        {hasOmittedRows && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80">
            <span
              data-testid="im-slide6-omission-summary"
              className="text-sm font-bold text-[#334155] break-keep"
            >
              {rentRoll.length}호실 전체 합계 · {displayedCount}호실 표시
            </span>
            <button
              ref={viewAllBtnRef}
              type="button"
              data-testid="im-slide6-view-all-btn"
              aria-haspopup="dialog"
              aria-expanded={isModalOpen}
              onClick={(e) => {
                e.stopPropagation();
                openModal();
              }}
              className="min-h-[48px] px-3.5 py-2 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#93C5FD] text-sm font-extrabold inline-flex items-center justify-center cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              {rentRoll.length}호실 모두 보기
            </button>
          </div>
        )}
        <div
          data-testid="im-slide6-totals-readout"
          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 tabular-nums"
        >
          <span className="font-bold text-[#0F172A] break-keep">
            보증금 합계 {depositTotalLabel}
          </span>
          <span className="font-extrabold text-[#065F46] break-keep">
            월세 합계 {rentTotalLabel}
          </span>
        </div>
        {showPublishedBaselineDiff && typeof publishedRentManwon === "number" && (
          <div
            data-testid="im-slide6-published-comparison"
            className="text-sm font-bold text-[#92400E] bg-amber-50 border border-amber-200 rounded-md px-2 py-1 break-keep"
          >
            수정 합계 {contractSummary.totalMonthlyRentManwon.toLocaleString("ko-KR")}만 원 · 기존 고객본 {publishedRentManwon.toLocaleString("ko-KR")}만 원 (미반영)
          </div>
        )}
        {contractSummary.unconfirmedUnitCount > 0 && (
          <div className="text-sm font-semibold text-[#475569] break-keep">
            확인 {contractSummary.confirmedUnitCount}/
            {contractSummary.totalUnitCount}호실 기준 (미확인{" "}
            {contractSummary.unconfirmedUnitCount}호실 제외)
          </div>
        )}
        {(contractSummary.hasAnyMissingDeposit || contractSummary.hasAnyMissingRent) && (
          <div
            data-testid="im-slide6-pending-yield-notice"
            className="text-sm font-bold text-[#92400E] break-keep"
          >
            미입력 금액이 있어 전체 수익률은 계산 대기 상태입니다
          </div>
        )}
      </div>
      {modalNode}
    </>
  );
}

export interface ImSlideVisualCardProps {
  slide: BasicImSlideSummary;
  totalSlides?: number;
  activeUnitId?: string | null;
  onFocusUnit: (unitId: string) => void;
  onCloseFullscreenIfOpen?: () => void;
  postureKoreanLabel: string;
  axiosHighlights: ImAxiosHighlight[];
  rentRoll: RentRollRowItem[];
  photoEntries: ImPhotoEntry[];
  zoning: string;
  gfaSqm: string;
  landAreaSqm?: string;
  askingPriceManwon?: number;
  totalDepositManwon?: number;
  calculatedYield?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parcels?: any[];
  totalRentManwon: number;
  brokerageName: string;
  address?: string;
  lat?: number;
  lng?: number;
  cadastralImageUrl?: string;
  locationGrades?: Partial<Record<LocationGradeKey, LocationGradeValue>>;
  disclosurePolicy?: ImDisclosurePolicy;
  publishedRentManwon?: number | null;
  isPublishedDirty?: boolean;
}

export function ImSlideVisualCard({
  slide,
  totalSlides = 10,
  activeUnitId,
  onFocusUnit,
  onCloseFullscreenIfOpen,
  postureKoreanLabel,
  axiosHighlights,
  rentRoll,
  photoEntries,
  zoning,
  gfaSqm,
  landAreaSqm = "",
  askingPriceManwon = 0,
  totalDepositManwon = 0,
  calculatedYield = 0,
  parcels = [],
  totalRentManwon,
  brokerageName,
  address,
  lat,
  lng,
  cadastralImageUrl,
  locationGrades,
  disclosurePolicy,
  publishedRentManwon,
  isPublishedDirty,
}: ImSlideVisualCardProps) {
  const [mapImgFailed, setMapImgFailed] = useState(false);
  const [cadastralImgFailed, setCadastralImgFailed] = useState(false);
  const semanticId = slide.id || slide.no;
  const slideUnitId =
    slide.unitId || SLIDE_NO_TO_UNIT_ID[semanticId] || "im-unit-cover";
  const isSlideActive =
    activeUnitId === slideUnitId ||
    (semanticId === "02" &&
      Boolean(activeUnitId?.startsWith("im-unit-highlight-")));
  const coverPhotoEntry = pickCanonicalCoverPhoto(photoEntries);
  const coverSrc = coverPhotoEntry
    ? resolveRenderablePhotoSrc(coverPhotoEntry)
    : undefined;
  const hasValidCoords =
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat !== 0 &&
    lng !== 0;
  const slide04MapUrl = hasValidCoords
    ? `/api/public/map/static?lat=${lat}&lng=${lng}&w=480&h=200&level=4`
    : undefined;
  const locationSignals =
    semanticId === "04"
      ? resolveClientLocationSignals(locationGrades, address)
      : [];
  const resolvedDisclosure = resolveImDisclosurePolicy(disclosurePolicy);
  const rentSummary = summarizeRentRollContracts(rentRoll);
  const isRentTotalConfirmed =
    rentSummary.activeLeaseContractCount === 0 || rentSummary.confirmedRentContractCount > 0;
  const displaySlideNo = resolveSlideDisplayNumber(slide.no);
  const slidePageLabel = formatSlidePageLabel(slide.no, totalSlides);
  const isRentRollSlide = semanticId === "06";
  const hasRentRollFooter = isRentRollSlide && rentRoll.length > 0;

  const borderRingClass = isSlideActive
    ? "border-[#007AFF] ring-2 ring-[#007AFF]"
    : "border-slate-300 hover:border-[#007AFF]";

  const isCoverSlide = semanticId === "01" || slide.no === "표지";
  const numericGfaSqm = Number(String(gfaSqm || "").replace(/,/g, ""));
  const numericLandSqm = Number(String(landAreaSqm || "").replace(/,/g, ""));
  const canonicalLandPy2 =
    Number.isFinite(numericLandSqm) && numericLandSqm > 0
      ? Math.round(numericLandSqm * 0.3025 * 100) / 100
      : 0;
  const canonicalGfaPy2 =
    Number.isFinite(numericGfaSqm) && numericGfaSqm > 0
      ? Math.round(numericGfaSqm * 0.3025 * 100) / 100
      : 0;
  const slide7LandPerPyMan =
    askingPriceManwon > 0 && canonicalLandPy2 > 0
      ? Math.round(Math.round((askingPriceManwon * 10_000) / canonicalLandPy2) / 10_000)
      : 0;
  const slide7GfaPerPyMan =
    askingPriceManwon > 0 && canonicalGfaPy2 > 0
      ? Math.round(Math.round((askingPriceManwon * 10_000) / canonicalGfaPy2) / 10_000)
      : 0;
  const slide7GrossYieldPct =
    askingPriceManwon > 0 && totalRentManwon > 0
      ? Math.round(((totalRentManwon * 12) / askingPriceManwon) * 100 * 100) / 100
      : 0;
  const slide7RfSummary =
    semanticId === "07"
      ? computeRentFreeEffectiveYieldSummary(
          rentRoll,
          askingPriceManwon,
          totalDepositManwon,
        )
      : null;
  const slide7HasRfDiff = Boolean(
    slide7RfSummary?.hasRentFree &&
      slide7RfSummary.effectiveYieldPct !== null &&
      calculatedYield > 0 &&
      Math.abs(slide7RfSummary.effectiveYieldPct - calculatedYield) >= 0.01,
  );
  const coverAddressWithMultiParcel = (() => {
    const raw = String(address || "").trim();
    if (!raw) return "";
    if (
      !resolvedDisclosure.hideAddressDetail &&
      Array.isArray(parcels) &&
      parcels.length >= 2 &&
      !/외\s*\d+\s*필지/.test(raw)
    ) {
      return `${raw} 외 ${parcels.length - 1}필지`;
    }
    return raw;
  })();
  const formattedGfaLabel =
    Number.isFinite(numericGfaSqm) && numericGfaSqm > 0
      ? resolvedDisclosure.hideAddressDetail
        ? formatCanonicalBlindAreaBand(numericGfaSqm)
        : `${numericGfaSqm.toLocaleString("ko-KR")}㎡ (약 ${Math.round(numericGfaSqm * 0.3025).toLocaleString("ko-KR")}평)`
      : gfaSqm
        ? resolvedDisclosure.hideAddressDetail
          ? "면적 비공개"
          : `${gfaSqm}㎡`
        : "건축물대장 기준";

  const slideFrameEl = (
    <div
      role="button"
      tabIndex={0}
      data-testid={`im-slide-preview-${semanticId}`}
      data-preview-unit-id={slideUnitId}
      data-preview-active={isSlideActive ? "true" : "false"}
      aria-label={`${displaySlideNo}면 ${slide.title} 편집하기`}
      onClick={() => {
        onCloseFullscreenIfOpen?.();
        onFocusUnit(slideUnitId);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onCloseFullscreenIfOpen?.();
          onFocusUnit(slideUnitId);
        }
      }}
      title="클릭하면 해당 편집 칸으로 이동합니다"
      data-theme-lock={isCoverSlide ? "dark" : undefined}
      className={`group/slide relative ${semanticId === "02" || semanticId === "07" ? "min-h-[188px]" : "aspect-video"} w-full ${
        isCoverSlide
          ? "bg-[#0F172A] text-white"
          : "bg-white hover:bg-[#FAF9F5] text-[#0F172A]"
      } overflow-hidden flex flex-col justify-between cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8] ${
        hasRentRollFooter
          ? ""
          : `rounded-xl border shadow-sm ${borderRingClass}`
      }`}
    >
      {isCoverSlide ? (
        <div className="shrink-0">
          <div aria-hidden="true" className="h-1 w-full bg-[#D4A853]" />
          <div className="px-3.5 pt-2 pb-1 flex items-center justify-between gap-2">
            <span className="inline-flex items-center rounded bg-white/10 border border-white/15 px-2 py-0.5 text-sm font-bold text-[#FDE68A]">
              {postureKoreanLabel}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                data-testid={`im-slide-active-pill-${semanticId}`}
                aria-hidden="true"
                className={`pointer-events-none items-center px-2 py-0.5 rounded-full text-sm font-bold transition-opacity whitespace-nowrap shrink-0 ${
                  isSlideActive
                    ? "inline-flex opacity-100 bg-[#0055D4] text-white border border-[#93C5FD]/50"
                    : "sr-only group-hover/slide:not-sr-only group-hover/slide:inline-flex group-focus-visible/slide:not-sr-only group-focus-visible/slide:inline-flex bg-white/95 text-[#0040DD] border border-[#007AFF]/45"
                }`}
              >
                {isSlideActive ? `${displaySlideNo}면 편집 중` : `${displaySlideNo}면 수정`}
              </span>
              <span className="text-sm text-slate-300 font-mono shrink-0">
                {slidePageLabel}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#F8FAFC] border-b border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true" className="inline-block h-3.5 w-1 rounded-full bg-[#0F172A] shrink-0" />
            <span className="text-sm font-extrabold text-[#0F172A] whitespace-normal break-keep leading-snug min-w-0">
              {slide.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              data-testid={`im-slide-active-pill-${semanticId}`}
              aria-hidden="true"
              className={`pointer-events-none items-center px-2 py-0.5 rounded-full text-sm font-bold transition-opacity whitespace-nowrap shrink-0 ${
                isSlideActive
                  ? "inline-flex opacity-100 bg-[#0055D4] text-white border border-[#93C5FD]/50"
                  : "sr-only group-hover/slide:not-sr-only group-hover/slide:inline-flex group-focus-visible/slide:not-sr-only group-focus-visible/slide:inline-flex bg-white text-[#0040DD] border border-[#007AFF]/45"
              }`}
            >
              {isSlideActive ? `${displaySlideNo}면 편집 중` : `${displaySlideNo}면 수정`}
            </span>
            <span className="text-sm text-slate-500 font-mono shrink-0">
              {slidePageLabel}
            </span>
          </div>
        </div>
      )}

      <div
        className={`px-3.5 flex-1 min-h-0 flex flex-col overflow-hidden ${
          isRentRollSlide
            ? "py-1 justify-start gap-1"
            : "py-2 justify-center gap-1.5"
        }`}
      >
        {isCoverSlide ? (
          <div className="grid grid-cols-5 gap-2.5 items-center h-full min-h-0">
            <div className={`${coverSrc ? "col-span-3" : "col-span-5"} space-y-1.5 min-w-0`}>
              <p
                data-single-line-title="true"
                title={slide.summary}
                className="text-base font-extrabold text-white leading-snug break-keep"
              >
                {slide.summary}
              </p>
              {coverAddressWithMultiParcel && !resolvedDisclosure.hideAddressDetail && (
                <p className="text-sm font-medium text-slate-300 leading-tight break-keep">
                  {coverAddressWithMultiParcel
                    .split(/(\s+산?\d+(?:-\d+)?(?=\s|$|·|\)))/)
                    .map((seg, i) =>
                      /^\s+산?\d+(?:-\d+)?$/.test(seg) ? (
                        <React.Fragment key={i}>
                          {" "}
                          <span className="whitespace-nowrap">{seg.trim()}</span>
                        </React.Fragment>
                      ) : (
                        <React.Fragment key={i}>{seg}</React.Fragment>
                      ),
                    )}
                </p>
              )}
            </div>
            {coverSrc && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={coverSrc}
                alt="표지 슬라이드 사진"
                className="col-span-2 w-full h-20 object-cover rounded-lg border border-slate-700"
              />
            )}
          </div>
        ) : semanticId === "02" ? (
          <div className="space-y-1">
            <p
              data-single-line-title="true"
              title={slide.summary}
              className="sr-only"
            >
              {slide.summary}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 pb-0.5 tabular-nums">
              <div className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 whitespace-normal break-keep leading-snug min-w-0 text-sm font-extrabold text-[#0F172A]">
                {slide.metric || postureKoreanLabel}
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 whitespace-normal break-keep leading-snug min-w-0 text-sm font-bold text-slate-700">
                {numericGfaSqm > 0
                  ? resolvedDisclosure.hideAddressDetail
                    ? formatCanonicalBlindAreaBand(numericGfaSqm)
                    : `연면적 ${(Math.round(numericGfaSqm * 0.3025 * 10) / 10).toLocaleString("ko-KR")}평`
                  : postureKoreanLabel}
              </div>
              <div className="rounded border border-emerald-200 bg-emerald-50/70 px-1.5 py-0.5 whitespace-normal break-keep leading-snug min-w-0 text-sm font-extrabold text-[#065F46]">
                {totalRentManwon > 0 ? `월 ${formatManwonTotalWithEokHint(totalRentManwon)}` : "수익 요약"}
              </div>
            </div>
            {(() => {
              const maskSlide2Text = (txt: string): string => {
                let out = txt;
                if (resolvedDisclosure.hideAddressDetail) {
                  out = scrubExactAreasInProse(out);
                }
                if (resolvedDisclosure.hideTenantNames && Array.isArray(rentRoll)) {
                  const names = Array.from(
                    new Set(
                      rentRoll
                        .flatMap((r) => {
                          const raw = String(r.tenantName || "").trim();
                          const stripped = raw
                            .replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, "")
                            .trim();
                          const core = stripTrailingKoreanParticle(stripped);
                          return [raw, stripped, core];
                        })
                        .filter((n) => n.length >= 2 && !/^(?:공실|자가사용|자가|미확인|상호\s*비공개|임차업종|임대\s*중|전세|월세|보증금|무상임대|무상|임대|-)$/.test(n)),
                    ),
                  ).sort((a, b) => b.length - a.length);
                  for (const tName of names) {
                    out = replaceTenantBrandInKoreanProse(out, tName, "임차업종");
                  }
                  out = collapseRepeatedBlindTenantPlaceholders(out);
                }
                if (resolvedDisclosure.hideAddressDetail) {
                  out = maskBlindHighlightSpecProse(out);
                }
                return out;
              };
              const filled = axiosHighlights
                .slice(0, 3)
                .map((hl, idx) => ({ hl, idx }))
                .filter(({ hl }) =>
                  Boolean((hl.headline || "").trim() || (hl.brief || "").trim())
                );
              if (filled.length === 0) {
                return (
                  <div className="space-y-1 tabular-nums">
                    <p className="text-sm font-extrabold text-[#0F172A] leading-snug break-keep">
                      {maskSlide2Text(slide.summary)}
                    </p>
                    <span className="inline-block px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-sm font-semibold text-slate-700 whitespace-normal break-keep leading-snug max-w-full">
                      {[
                        gfaSqm
                          ? resolvedDisclosure.hideAddressDetail
                            ? `연면적 ${formatCanonicalBlindAreaBand(numericGfaSqm)}`
                            : `연면적 ${gfaSqm}㎡`
                          : "",
                        totalRentManwon > 0 ? `월세 ${totalRentManwon.toLocaleString()}만 원` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || postureKoreanLabel}
                    </span>
                  </div>
                );
              }
              return filled.map(({ hl, idx }) => (
                <div
                  key={idx}
                  className="flex items-start gap-1.5 px-2 py-1 rounded bg-slate-50 border-l-4 border-[#007AFF] text-sm font-semibold text-slate-800 whitespace-normal break-keep leading-snug min-w-0"
                >
                  <span className="text-[#0040DD] font-extrabold shrink-0">
                    0{idx + 1}
                  </span>
                  <span className="min-w-0 whitespace-normal break-keep leading-snug">
                    {maskSlide2Text(
                      (hl.headline || "").trim() ||
                        (hl.brief || "").trim() ||
                        `핵심 장점 ${idx + 1}`,
                    )}
                  </span>
                </div>
              ));
            })()}
          </div>
        ) : isRentRollSlide ? (
          rentRoll.length === 0 ? (
            <div
              data-testid="im-slide6-empty-notice"
              className="px-2.5 py-1.5 rounded bg-slate-50 border border-dashed border-slate-300 text-sm font-semibold text-[#334155] leading-snug break-keep"
            >
              등록된 임대 호실이 없습니다 · 클릭하거나 Enter를 눌러 임대차 현황
              입력하기
            </div>
          ) : (
            <div
              data-testid="im-slide6-rows-preview"
              className="rounded border border-slate-200 bg-slate-50/80 px-2 py-0.5 space-y-0.5 text-sm leading-[1.15]"
            >
              {rentRoll
                .slice(0, SLIDE6_PREVIEW_ROW_LIMIT)
                .map((r, idx) => (
                  <div
                    key={r.id || idx}
                    data-testid={`im-slide6-preview-row-${idx}`}
                    className="flex items-baseline justify-between gap-2 min-w-0"
                  >
                    <span className="font-bold text-slate-800 whitespace-normal break-keep leading-snug min-w-0">
                      {r.floor} ·{" "}
                      {formatSlide6PreviewTenantLabel(r, resolvedDisclosure)}
                    </span>
                    <span className="font-mono text-slate-700 shrink-0 tabular-nums text-right">
                      {formatSlide6PreviewAmountLabel(r)}
                    </span>
                  </div>
                ))}
            </div>
          )
        ) : (semanticId === "09" || semanticId === "09-2") &&
          photoEntries.length > 0 ? (
          <div className="space-y-1">
            <p
              data-single-line-title="true"
              title={slide.summary}
              className="text-sm font-bold text-[#0F172A] truncate"
            >
              {slide.summary}
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {(semanticId === "09-2"
                ? photoEntries.filter(
                    (p) =>
                      String(p.category || "").toLowerCase() !== "exterior"
                  )
                : photoEntries
              )
                .slice(0, 3)
                .map((pe, idx) => {
                  const pSrc = resolveRenderablePhotoSrc(pe);
                  return pSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={idx}
                      src={pSrc}
                      alt={pe.caption?.trim() || "현장 사진"}
                      className="w-full h-10 object-cover rounded border border-slate-200"
                    />
                  ) : null;
                })}
            </div>
          </div>
        ) : semanticId === "04" && slide04MapUrl && !mapImgFailed ? (
          <div className="grid grid-cols-5 gap-2 items-center h-full min-h-0">
            <div className="col-span-3 space-y-1 min-w-0">
              <p
                data-single-line-title="true"
                title={slide.summary}
                className="text-sm font-extrabold text-[#0F172A] leading-tight break-keep"
              >
                {slide.summary}
              </p>
              {locationSignals.length === 4 && (
                <div
                  data-testid="im-slide-location-signals"
                  className="grid grid-cols-2 gap-1"
                >
                  {locationSignals
                    .filter((sig) => !/확인\s*필요/.test(String(sig.grade || "")))
                    .map((sig) => {
                    const meta = LOCATION_SIGNAL_META[sig.grade];
                    return (
                      <div
                        key={sig.key}
                        style={{
                          backgroundColor: meta.cardBg,
                          borderColor: meta.cardBorder,
                        }}
                        className="rounded border px-1 py-0.5 flex items-center justify-between gap-0.5 text-sm"
                      >
                        <span className="font-bold text-[#0F172A] truncate">
                          {sig.label}
                        </span>
                        <span
                          style={{
                            backgroundColor: meta.pillBg,
                            color: meta.pillText,
                          }}
                          className="font-extrabold px-1 rounded-full shrink-0"
                        >
                          {sig.grade}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={slide04MapUrl}
              alt="입지 지도 미리보기"
              data-testid="im-slide-04-map-img"
              onError={() => setMapImgFailed(true)}
              className="col-span-2 w-full h-16 object-cover rounded-lg border border-slate-200 bg-slate-100"
            />
          </div>
        ) : semanticId === "03" ? (
          <div className="grid grid-cols-2 gap-1.5 tabular-nums">
            <div className={`${zoning?.trim() ? "" : "col-span-2"} rounded-lg border border-slate-200 bg-slate-50/90 px-2.5 py-1.5`}>
              <span className="block text-sm font-semibold text-slate-500 leading-tight">연면적</span>
              <span
                data-single-line-title="true"
                title={slide.summary}
                className="block text-sm font-extrabold text-[#0F172A] leading-snug break-keep"
              >
                {formattedGfaLabel}
              </span>
            </div>
            {zoning?.trim() ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/90 px-2.5 py-1.5">
                <span className="block text-sm font-semibold text-slate-500 leading-tight">용도지역</span>
                <span className="block text-sm font-extrabold text-[#0F172A] leading-snug break-keep">
                  {zoning.trim()}
                </span>
              </div>
            ) : null}
            <div className="col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-slate-600 break-keep">{slide.summary}</span>
              <span className="font-bold text-[#0F172A] shrink-0">
                {rentRoll.length > 0 ? `임대 구성 ${rentRoll.length}개 층·호실` : postureKoreanLabel}
              </span>
            </div>
          </div>
        ) : semanticId === "05" ? (
          <div className={
            !resolvedDisclosure.hideAddressDetail && cadastralImageUrl && !cadastralImgFailed
              ? "grid grid-cols-5 gap-2 items-center h-full min-h-0"
              : "space-y-1 min-w-0"
          }>
            <div className={
              !resolvedDisclosure.hideAddressDetail && cadastralImageUrl && !cadastralImgFailed
                ? "col-span-3 space-y-1 min-w-0"
                : "space-y-1 min-w-0"
            }>
              <p
                data-single-line-title="true"
                title={slide.summary}
                className="text-sm font-extrabold text-[#0F172A] leading-tight break-keep"
              >
                {slide.summary}
              </p>
              <div className="flex flex-wrap items-center gap-1">
                {zoning && (
                  <span className="inline-block px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-sm font-semibold text-slate-800 break-keep leading-tight">
                    용도지역: {zoning}
                  </span>
                )}
                {Array.isArray(parcels) && parcels.length >= 2 && (
                  <span className="inline-block px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#BFDBFE] text-sm font-bold text-[#1D4ED8] leading-tight">
                    총 {parcels.length}필지
                  </span>
                )}
              </div>
              {!resolvedDisclosure.hideAddressDetail && Array.isArray(parcels) && parcels.length >= 2 && (
                <div
                  data-testid="im-slide-05-multiparcel-list"
                  className="text-sm font-semibold text-slate-700 space-y-0.5 tabular-nums"
                >
                  {parcels.slice(0, 3).map((p: any, idx: number) => {
                    const pJibun = String(p?.jibun || p?.address || `필지 ${idx + 1}`).trim();
                    const pArea = Number(p?.areaM2 ?? p?.areaSqm ?? p?.area_sqm ?? 0);
                    return (
                      <div key={p?.pnu || idx} className="flex items-center justify-between gap-2">
                        <span className="truncate">{pJibun}</span>
                        <span className="font-mono shrink-0">
                          {Number.isFinite(pArea) && pArea > 0
                            ? `${pArea.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
                            : "확인 중"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {!resolvedDisclosure.hideAddressDetail && cadastralImageUrl && !cadastralImgFailed && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={cadastralImageUrl}
                alt="지적도 슬라이드 미리보기"
                data-testid="im-slide-05-cadastral-img"
                onError={() => setCadastralImgFailed(true)}
                className="col-span-2 w-full h-16 object-contain rounded-lg border border-slate-200 bg-[#F8F5EB]"
              />
            )}
          </div>
        ) : semanticId === "07" ? (
          <div data-testid="im-slide-07-metrics" className="space-y-1 tabular-nums">
            <div className="flex flex-wrap items-center gap-1.5">
              {calculatedYield > 0 && (
                <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-sm font-extrabold text-[#065F46]">
                  실투자 {calculatedYield.toFixed(2)}%
                </span>
              )}
              {slide7GrossYieldPct > 0 && (
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-sm font-bold text-slate-800">
                  총수익률 {slide7GrossYieldPct.toFixed(2)}%
                </span>
              )}
              {slide7HasRfDiff && slide7RfSummary && (
                <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-sm font-bold text-amber-900">
                  {slide7RfSummary.yieldRowLabel} {slide7RfSummary.effectiveYieldPct!.toFixed(2)}%
                </span>
              )}
              {slide7HasRfDiff && slide7RfSummary?.steadyStateYieldPct && slide7RfSummary.steadyStateYieldPct > 0 && (
                <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sm font-bold text-sky-900">
                  2년차부터 {slide7RfSummary.steadyStateYieldPct.toFixed(2)}%
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-semibold text-slate-800 break-keep">
                {!isRentTotalConfirmed
                  ? "월세 미입력 · 계산 대기"
                  : rentSummary.hasAnyMissingRent
                    ? `확인월세 ${totalRentManwon.toLocaleString()}만원 (${rentSummary.confirmedRentContractCount}/${rentSummary.activeLeaseContractCount}건)`
                    : `월임대료 ${totalRentManwon.toLocaleString()}만원`}
              </span>
              {!resolvedDisclosure.hideAddressDetail && slide7LandPerPyMan > 0 && (
                <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                  토지 {slide7LandPerPyMan.toLocaleString("ko-KR")}만/평
                </span>
              )}
              {!resolvedDisclosure.hideAddressDetail && slide7GfaPerPyMan > 0 && (
                <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                  연면적 {slide7GfaPerPyMan.toLocaleString("ko-KR")}만/평
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <p
              data-single-line-title="true"
              title={slide.summary}
              className="text-base font-extrabold text-[#0F172A] leading-snug line-clamp-2 break-keep"
            >
              {slide.summary}
            </p>
            {((semanticId === "05" && Boolean(zoning)) || semanticId === "07") && (
              <div className="flex items-center gap-1.5 pt-0.5">
                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-sm font-semibold text-slate-800 break-keep">
                  {semanticId === "05"
                    ? `용도지역: ${zoning}`
                    : !isRentTotalConfirmed
                    ? "월세 미입력 · 계산 대기"
                    : rentSummary.hasAnyMissingRent
                    ? `확인월세 ${totalRentManwon.toLocaleString()}만원 (${rentSummary.confirmedRentContractCount}/${rentSummary.activeLeaseContractCount}건)`
                    : `월임대료 ${totalRentManwon.toLocaleString()}만원`}
                </span>
              </div>
            )}
            {semanticId === "04" && locationSignals.length === 4 && (
              <div
                data-testid="im-slide-location-signals"
                className="grid grid-cols-2 gap-1 pt-0.5"
              >
                {locationSignals
                  .filter((sig) => !/확인\s*필요/.test(String(sig.grade || "")))
                  .map((sig) => {
                  const meta = LOCATION_SIGNAL_META[sig.grade];
                  return (
                    <div
                      key={sig.key}
                      style={{
                        backgroundColor: meta.cardBg,
                        borderColor: meta.cardBorder,
                      }}
                      className="rounded border px-1.5 py-0.5 flex items-center justify-between gap-1 text-sm"
                    >
                      <span className="font-bold text-[#0F172A] truncate">
                        {sig.label}
                      </span>
                      <span
                        style={{
                          backgroundColor: meta.pillBg,
                          color: meta.pillText,
                        }}
                        className="font-extrabold px-1.5 rounded-full shrink-0"
                      >
                        {sig.grade}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {!hasRentRollFooter && (
        <div
          className={`px-3.5 py-1 border-t flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-sm shrink-0 ${
            isCoverSlide
              ? "bg-slate-900/90 border-slate-800 text-slate-200"
              : "bg-slate-50/80 border-slate-200"
          }`}
        >
          <span className={`${isCoverSlide ? "text-[#FDE68A]" : "text-[#065F46]"} font-extrabold break-keep`}>
            {slide.metric}
          </span>
          <span className={`${isCoverSlide ? "text-slate-300" : "text-slate-600"} text-sm text-right break-keep`}>
            {brokerageName || "전담 중개사무소"}
          </span>
        </div>
      )}
    </div>
  );

  if (!hasRentRollFooter) {
    return slideFrameEl;
  }

  return (
    <div
      data-testid="im-slide6-card"
      className={`w-full rounded-xl border bg-white text-[#0F172A] shadow-sm overflow-hidden transition-all ${borderRingClass}`}
    >
      {slideFrameEl}
      <ImSlide06RentRollFooter
        slide={slide}
        displaySlideNo={displaySlideNo}
        slidePageLabel={slidePageLabel}
        rentRoll={rentRoll}
        disclosurePolicy={disclosurePolicy}
        publishedRentManwon={publishedRentManwon}
        isPublishedDirty={isPublishedDirty}
      />
    </div>
  );
}
