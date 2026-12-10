"use client";

import React, { useEffect, useRef } from "react";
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
import type { UnconvertedMemoItem } from "@/lib/deal-card/memo-pairing";
import { TERMS } from "@/lib/ux/lexicon";
import type { BrokerProfileSummary } from "./dealcards-types";

export interface DealCardPreviewColumnProps {
  lifecycle: PreviewLifecycleState;
  liveUrl: string | null;
  isPreGeneration: boolean;
  effectiveCard4: Card4Data;
  publishedHeadline?: string | null;
  dealId?: string;
  brokerProfile: BrokerProfileSummary | null;
  activeUnitId: string | null;
  selectedMemoOnly: UnconvertedMemoItem | null;
  publishError?: { message: string; code?: string } | null;
  viewFilter?: DealCardPreviewViewFilter;
  onViewFilterChange?: (next: DealCardPreviewViewFilter) => void;
  hideModeTabs?: boolean;
  onStartInput: () => void;
  onResyncPublished: () => void;
  onSkipMemoManual: () => void;
  onFillSample: () => void;
  onActivateUnit: (unitId: string) => void;
  onEnsureCanonicalId?: () => Promise<string | null>;
}

export function DealCardPreviewColumn({
  lifecycle,
  liveUrl,
  isPreGeneration,
  effectiveCard4,
  publishedHeadline,
  dealId,
  brokerProfile,
  activeUnitId,
  selectedMemoOnly,
  publishError,
  viewFilter,
  onViewFilterChange,
  hideModeTabs = false,
  onStartInput,
  onResyncPublished,
  onSkipMemoManual,
  onFillSample,
  onActivateUnit,
  onEnsureCanonicalId,
}: DealCardPreviewColumnProps) {
  const attemptedPromoIdsRef = useRef<Set<string>>(new Set());
  const onEnsureCanonicalIdRef = useRef(onEnsureCanonicalId);
  onEnsureCanonicalIdRef.current = onEnsureCanonicalId;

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

  return (
    <div className="space-y-3" data-testid="dealcard-preview-slot">
      <div
        onClickCapture={(e) => {
          void handleLivePreviewClickCapture(e);
        }}
        className={
          lifecycle === "published_dirty"
            ? "sticky -top-3 z-20 -mx-3 -mt-3 bg-[#F5F5F7] px-3 pt-2.5 pb-2 shadow-[0_6px_12px_-8px_rgba(15,23,42,0.18)]"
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
          onResyncPublished={onResyncPublished}
          resyncButtonLabel="수정한 내용 고객 화면에 반영하기"
          liveUrl={liveUrl}
          liveUrlLabel="고객 화면 열기 ↗"
          liveLinkTestId="dealcard-live-link"
        />
      </div>

      {lifecycle === "published_clean" && normalizedDealId && (
        <div
          data-testid="dealcard-cross-door-handoff"
          className="rounded-2xl border border-slate-200/90 bg-white/80 p-3.5 backdrop-blur-sm space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-[#515154]">
              다음 단계로 바로 이어서 진행할 수 있어요
            </p>
            <span
              data-testid="dealcard-published-clean-badge"
              className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-extrabold text-emerald-900"
            >
              {TERMS.statusReflectedOnCustomer}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/broker/w/newsletter?addDealId=${encodeURIComponent(normalizedDealId)}`}
              data-testid="dealcard-handoff-newsletter-link"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white/90 px-3 py-2 text-sm font-bold text-[#1D1D1F] transition hover:bg-slate-50"
            >
              📰 이번 호 부동산뉴스 추천 매물에 추가 →
            </Link>
            <Link
              href={`/broker/w/im?buildingId=${encodeURIComponent(normalizedDealId)}`}
              data-testid="dealcard-handoff-im-link"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white/90 px-3 py-2 text-sm font-bold text-[#1D1D1F] transition hover:bg-slate-50"
            >
              📊 이 딜카드로 제안서(IM) 만들기 →
            </Link>
          </div>
        </div>
      )}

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
          title="입력하시면 고객용 카톡 카드가 여기에 표시됩니다"
          description="메모로 생성하거나 직접 4칸을 채우면 블라인드 처리된 미리보기가 바로 나타납니다."
          checklist={[
            {
              label: "권역·동명 및 매물 용도",
              done: Boolean(effectiveCard4.region?.trim() && effectiveCard4.use?.trim()),
              onClick: onSkipMemoManual,
              actionLabel: "지역·용도 적기 ›",
            },
            {
              label: "희망 가격대 및 핵심 장점",
              done: Boolean(
                effectiveCard4.priceBand?.trim() &&
                  effectiveCard4.points.some((p) => Boolean(p?.trim()))
              ),
              onClick: onSkipMemoManual,
              actionLabel: "가격·장점 적기 ›",
            },
          ]}
        />
      ) : (
        <KakaoBubblePreview
          card4={effectiveCard4}
          dealId={dealId}
          brokerName={brokerProfile?.displayName}
          brokerSpecialty={brokerProfile?.company}
          brokerPhone={sanitizeBrokerPhone(brokerProfile?.phone)}
          activeUnitId={activeDealCardUnitIdCompat(activeUnitId)}
          onActivateUnit={onActivateUnit}
          viewFilter={viewFilter}
          onViewFilterChange={onViewFilterChange}
          hideModeTabs={hideModeTabs}
          lifecycle={lifecycle}
        />
      )}
    </div>
  );
}

function activeDealCardUnitIdCompat(unitId: string | null): string | null {
  return unitId;
}
