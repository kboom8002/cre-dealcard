"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  KakaoBubblePreview,
  type DealCardPreviewViewFilter,
} from "@/components/broker/deal-card/KakaoBubblePreview";
import { PreviewCausalityBar } from "@/components/workspace/preview-sync/PreviewCausalityBar";
import { PreviewPregenerationCard } from "@/components/workspace/preview-sync/PreviewPregenerationCard";
import type { PreviewLifecycleState } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import { sanitizeBrokerPhone } from "@/lib/deal-card/blind-guard";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import type { LinkedImSpecSummary, UnconvertedMemoItem } from "@/lib/deal-card/memo-pairing";
import type { DealCardFieldDiff } from "@/lib/deal-card/readiness";
import { TERMS } from "@/lib/ux/lexicon";
import type { BrokerProfileSummary } from "./dealcards-types";

export interface DealCardPreviewColumnProps {
  lifecycle: PreviewLifecycleState;
  liveUrl: string | null;
  isPreGeneration: boolean;
  hasMemoText?: boolean;
  isTargetMissing?: boolean;
  effectiveCard4: Card4Data;
  publishedCard4?: Card4Data | null;
  publishedHeadline?: string | null;
  fieldDiffs?: DealCardFieldDiff[];
  justResynced?: boolean;
  onCopyResyncedSummary?: () => void;
  linkedImSummary?: LinkedImSpecSummary | null;
  dealId?: string;
  brokerProfile: BrokerProfileSummary | null;
  activeUnitId: string | null;
  selectedMemoOnly: UnconvertedMemoItem | null;
  publishError?: { message: string; code?: string } | null;
  viewFilter?: DealCardPreviewViewFilter;
  onViewFilterChange?: (next: DealCardPreviewViewFilter) => void;
  hideModeTabs?: boolean;
  imTargetHref?: string;
  imTargetStatus?: "linked" | "ambiguous" | "none";
  onOpenImTarget?: (href: string) => void;
  onCreateLinkedIm?: () => void;
  isCreatingIm?: boolean;
  onStartInput: () => void;
  onResyncPublished: () => void;
  onSkipMemoManual: () => void;
  onFillSample: () => void;
  onActivateUnit: (unitId: string) => void;
  onEnsureCanonicalId?: () => Promise<string | null>;
  onInlineChangeHeadline?: (nextHeadline: string) => void;
  onInlineChangePoint?: (pointIdx: 0 | 1 | 2, nextPoint: string) => void;
}

export function DealCardPreviewColumn({
  lifecycle,
  liveUrl,
  isPreGeneration,
  hasMemoText = false,
  isTargetMissing = false,
  effectiveCard4,
  publishedCard4 = null,
  publishedHeadline,
  fieldDiffs,
  justResynced = false,
  onCopyResyncedSummary,
  linkedImSummary = null,
  dealId,
  brokerProfile,
  activeUnitId,
  selectedMemoOnly,
  publishError,
  viewFilter,
  onViewFilterChange,
  hideModeTabs = false,
  imTargetHref,
  imTargetStatus,
  onOpenImTarget,
  onCreateLinkedIm,
  isCreatingIm = false,
  onStartInput,
  onResyncPublished,
  onSkipMemoManual,
  onFillSample,
  onActivateUnit,
  onEnsureCanonicalId,
  onInlineChangeHeadline,
  onInlineChangePoint,
}: DealCardPreviewColumnProps) {
  const attemptedPromoIdsRef = useRef<Set<string>>(new Set());
  const onEnsureCanonicalIdRef = useRef(onEnsureCanonicalId);
  onEnsureCanonicalIdRef.current = onEnsureCanonicalId;
  const [previewVersionMode, setPreviewVersionMode] = useState<"draft" | "live">("draft");

  useEffect(() => {
    if (lifecycle !== "published_dirty" || !publishedCard4) {
      setPreviewVersionMode("draft");
    }
  }, [lifecycle, publishedCard4, dealId]);

  useEffect(() => {
    if (!liveUrl || isPreGeneration || !dealId || !dealId.startsWith("bld-")) return;
    if (attemptedPromoIdsRef.current.has(dealId)) return;
    const ensureFn = onEnsureCanonicalIdRef.current;
    if (!ensureFn) return;
    attemptedPromoIdsRef.current.add(dealId);
    void ensureFn().catch(() => {});
  }, [liveUrl, isPreGeneration, dealId]);

  const normalizedDealId = dealId?.trim() || "";

  const handleLivePreviewClickCapture = async (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const liveAnchor = target?.closest?.('[data-testid="dealcard-live-link"]') as HTMLAnchorElement | null;
    if (!liveAnchor || !normalizedDealId || !normalizedDealId.startsWith("bld-") || !onEnsureCanonicalId) return;
    e.preventDefault();
    const promotedId = (await onEnsureCanonicalId().catch(() => null)) || normalizedDealId;
    const nextUrl = `/dc/${encodeURIComponent(promotedId)}`;
    if (typeof window !== "undefined") {
      window.open(nextUrl, "_blank", "noopener,noreferrer");
    }
  };

  if (isTargetMissing) {
    return (
      <div
        data-testid="dealcard-preview-missing-state"
        className="rounded-2xl border border-slate-200 bg-white p-5 text-center space-y-2"
      >
        <p className="text-sm font-bold text-slate-800">
          선택된 매물을 찾을 수 없어 미리보기를 표시하지 않았습니다
        </p>
        <p className="text-sm text-slate-600">
          목록에서 다른 매물을 고르거나 새 매물 메모를 작성해 주세요.
        </p>
      </div>
    );
  }

  const displayedCard4 =
    lifecycle === "published_dirty" && previewVersionMode === "live" && publishedCard4
      ? publishedCard4
      : effectiveCard4;

  return (
    <div className="space-y-3" data-testid="dealcard-preview-slot">
      {publishError && (
        <div
          role="alert"
          data-testid="dealcard-publish-error-banner"
          className="rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900 space-y-2.5"
        >
          <p className="text-sm font-bold leading-relaxed">
            ⚠ {publishError.message}
          </p>
          {publishError.code === "STATUTORY_DISCLOSURE_INCOMPLETE" && (
            <Link
              href="/broker/profile"
              data-testid="dealcard-publish-error-profile-link"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-red-700 px-4 py-2 text-sm font-extrabold text-white transition hover:bg-red-800"
            >
              중개사 프로필 완성하기 →
            </Link>
          )}
        </div>
      )}

      {isPreGeneration ? (
        <PreviewPregenerationCard
          testId="dealcard-pregeneration-card"
          badge=""
          title={
            hasMemoText
              ? "[메모로 딜카드 초안 만들기]를 눌러 주세요"
              : "메모로 초안을 만들면 카톡 카드가 표시됩니다"
          }
          description={
            hasMemoText
              ? "번지·연락처를 가린 초안만 생성됩니다."
              : "지역·용도·면적·가격 4칸 기준 주소 보호 카드"
          }
          checklist={[
            {
              label: "지역 · 매물 용도",
              done: Boolean(effectiveCard4.region?.trim() && effectiveCard4.use?.trim()),
            },
            {
              label: "면적 · 희망 가격대",
              done: Boolean(
                effectiveCard4.area?.trim() && effectiveCard4.priceBand?.trim()
              ),
            },
          ]}
        />
      ) : (
        <KakaoBubblePreview
          card4={displayedCard4}
          dealId={dealId}
          brokerName={brokerProfile?.representativeName || brokerProfile?.displayName}
          brokerOffice={brokerProfile?.officeName || brokerProfile?.company}
          brokerRegNumber={brokerProfile?.officeRegNumber || brokerProfile?.registrationNo}
          brokerOfficeAddress={brokerProfile?.officeAddress}
          brokerSpecialty={(() => {
            const office = (brokerProfile?.officeName || brokerProfile?.company || "").trim();
            const rawComp = (brokerProfile?.company || "").trim();
            return rawComp && rawComp !== office ? rawComp : "상업용 부동산 중개";
          })()}
          brokerPhone={sanitizeBrokerPhone(brokerProfile?.phone)}
          activeUnitId={activeDealCardUnitIdCompat(activeUnitId)}
          onActivateUnit={onActivateUnit}
          viewFilter={viewFilter}
          onViewFilterChange={onViewFilterChange}
          hideModeTabs={hideModeTabs}
          lifecycle={previewVersionMode === "live" ? "published_clean" : lifecycle}
          onInlineChangeHeadline={
            previewVersionMode === "live" ? undefined : onInlineChangeHeadline
          }
          onInlineChangePoint={
            previewVersionMode === "live" ? undefined : onInlineChangePoint
          }
        />
      )}

      {/* 하단 비침습 슬림 동기화 상태바 (미리보기 상단 침습 원천 제거) */}
      <div
        data-testid="dealcard-preview-bottom-bar"
        onClickCapture={(e) => {
          void handleLivePreviewClickCapture(e);
        }}
        className={
          lifecycle === "published_dirty"
            ? "sticky bottom-0 z-20 pt-1 bg-[#F5F5F7]/95 backdrop-blur-xs"
            : lifecycle === "live_draft"
            ? "sr-only"
            : ""
        }
      >
        <PreviewCausalityBar
          lifecycle={lifecycle}
          compactLiveDraft
          publishedTitle={publishedHeadline}
          draftTitle={effectiveCard4.headline}
          fieldDiffs={fieldDiffs}
          channelScopeNote="반영 시 고객 링크 화면(/dc/...)에 즉시 적용됩니다."
          onResyncPublished={onResyncPublished}
          resyncButtonLabel="수정한 내용 고객 화면에 반영하기"
          liveUrl={liveUrl}
          liveUrlLabel="고객 화면 열기 ↗"
          liveLinkTestId="dealcard-live-link"
          extraControlsSlot={
            lifecycle === "published_dirty" && publishedCard4 ? (
              <div
                data-testid="dealcard-preview-version-toggle"
                role="tablist"
                aria-label="초안과 고객 링크 화면 전환"
                className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 border border-amber-300"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewVersionMode === "draft"}
                  data-testid="dealcard-preview-mode-draft"
                  onClick={() => setPreviewVersionMode("draft")}
                  className={`min-h-[44px] px-2.5 py-1 rounded-lg text-sm font-bold cursor-pointer transition ${
                    previewVersionMode === "draft"
                      ? "bg-amber-900 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  수정 중인 초안
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewVersionMode === "live"}
                  data-testid="dealcard-preview-mode-live"
                  onClick={() => setPreviewVersionMode("live")}
                  className={`min-h-[44px] px-2.5 py-1 rounded-lg text-sm font-bold cursor-pointer transition ${
                    previewVersionMode === "live"
                      ? "bg-emerald-700 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  지금 고객 링크 화면
                </button>
              </div>
            ) : undefined
          }
        />
      </div>

      {lifecycle === "published_clean" && justResynced && onCopyResyncedSummary && (
        <div
          data-testid="dealcard-post-resync-copy-bar"
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-sm font-bold text-emerald-950">
            링크 화면 반영 완료 · 카톡에도 바뀐 내용을 보내시겠어요?
          </span>
          <button
            type="button"
            data-testid="dealcard-post-resync-copy-btn"
            onClick={onCopyResyncedSummary}
            className="min-h-[44px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-extrabold cursor-pointer shrink-0"
          >
            새 요약문 다시 복사
          </button>
        </div>
      )}

      {/* 브로커 전용 다음 작업 (고객 미리보기 프레임 바깥 분리, DEAL-19) */}
      {lifecycle === "published_clean" && normalizedDealId && (
        <div
          data-testid="dealcard-cross-door-handoff"
          className="rounded-[12px] border border-[#CBD5E1] bg-white p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-extrabold text-[#1D1D1F]">
              내 다음 작업 (고객에게 보이지 않음)
            </p>
            <span
              data-testid="dealcard-published-clean-badge"
              className="inline-flex items-center rounded-[4px] border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-sm font-extrabold text-emerald-900"
            >
              공개 중 · 링크로 열람
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(() => {
              const resolvedImHref =
                imTargetHref || `/broker/w/im?buildingId=${encodeURIComponent(normalizedDealId)}`;
              const resolvedImStatus =
                imTargetStatus ?? (linkedImSummary ? "linked" : "none");
              const handoffImLabel = isCreatingIm
                ? "공부·장점 불러오는 중…"
                : resolvedImStatus === "linked"
                  ? "이 매물 제안서(IM) 열기 →"
                  : resolvedImStatus === "ambiguous"
                    ? "제안서(IM) 버전 선택 →"
                    : "이 매물로 제안서(IM) 만들기 →";
              return (
                <Link
                  href={resolvedImHref}
                  data-testid="dealcard-handoff-im-link"
                  aria-disabled={isCreatingIm ? "true" : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                      return;
                    }
                    if (isCreatingIm) {
                      e.preventDefault();
                      return;
                    }
                    if (resolvedImStatus === "none" && onCreateLinkedIm) {
                      e.preventDefault();
                      onCreateLinkedIm();
                      return;
                    }
                    if (!onOpenImTarget) return;
                    e.preventDefault();
                    onOpenImTarget(resolvedImHref);
                  }}
                  className={`inline-flex min-h-[48px] w-full items-center justify-center rounded-[10px] border border-[#1E293B] bg-[#1E293B] hover:bg-[#0F172A] px-3 py-2 text-sm font-extrabold text-white transition text-center break-keep ${
                    isCreatingIm ? "opacity-60 pointer-events-none" : ""
                  }`}
                >
                  {handoffImLabel}
                </Link>
              );
            })()}
            <Link
              href={`/broker/w/newsletter?addDealId=${encodeURIComponent(normalizedDealId)}`}
              data-testid="dealcard-handoff-newsletter-link"
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-[8px] border border-[#64748B] bg-white px-3 py-2 text-sm font-bold text-[#1D1D1F] transition hover:bg-slate-50 text-center break-keep"
            >
              이번 호 부동산뉴스 초안에 담기 →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function activeDealCardUnitIdCompat(unitId: string | null): string | null {
  return unitId;
}
