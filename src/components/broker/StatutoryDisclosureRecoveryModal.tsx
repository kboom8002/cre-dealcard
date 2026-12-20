"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { BrokerHomeStatutoryStatus } from "@/domain/broker/home-aggregated";
import { computeBrokerStatutoryCompleteness } from "@/lib/legal/broker-statutory-disclosure";
import { QuickStatutorySetupCard } from "@/app/(broker)/broker/_components/QuickStatutorySetupCard";

export interface StatutoryDisclosureRecoveryModalProps {
  isOpen: boolean;
  missingLabels?: readonly string[];
  onClose: () => void;
  onCompleted: () => void;
}

function buildEmptyStatutoryStatus(): BrokerHomeStatutoryStatus {
  const completeness = computeBrokerStatutoryCompleteness({});
  return {
    isComplete: completeness.isComplete,
    filledCount: completeness.filledCount,
    totalCount: completeness.totalCount,
    missingLabels: completeness.missingLabels,
    initialValues: {
      displayName: "",
      company: "",
      representativeName: "",
      officeRegNumber: "",
      officeAddress: "",
      phone: "",
    },
  };
}

/**
 * Inline 30-second statutory disclosure recovery modal used when publish/share returns 422
 * STATUTORY_DISCLOSURE_INCOMPLETE. Reuses QuickStatutorySetupCard so validation and PUT /api/broker/profile
 * stay single-source.
 */
export function StatutoryDisclosureRecoveryModal({
  isOpen,
  missingLabels = [],
  onClose,
  onCompleted,
}: StatutoryDisclosureRecoveryModalProps) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statutory, setStatutory] = useState<BrokerHomeStatutoryStatus | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void (async () => {
      try {
        const res = await fetch("/api/broker/profile", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json().catch(() => ({}))) as {
          profile?: Record<string, unknown> | null;
          data?: Record<string, unknown> | null;
        };
        const raw = (json.profile ?? json.data ?? json) as Record<string, unknown>;
        const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
        const initialValues = {
          displayName: str(raw.display_name),
          company: str(raw.company ?? raw.office_name),
          representativeName: str(raw.representative_name),
          officeRegNumber: str(raw.office_reg_number ?? raw.license_number),
          officeAddress: str(raw.office_address),
          phone: str(raw.phone),
        };
        const completeness = computeBrokerStatutoryCompleteness({
          company: initialValues.company,
          office_address: initialValues.officeAddress,
          phone: initialValues.phone,
          office_reg_number: initialValues.officeRegNumber,
          representative_name: initialValues.representativeName,
          display_name: initialValues.displayName,
        });
        if (!cancelled) {
          setStatutory({
            isComplete: completeness.isComplete,
            filledCount: completeness.filledCount,
            totalCount: completeness.totalCount,
            missingLabels:
              missingLabels.length > 0 ? [...missingLabels] : completeness.missingLabels,
            initialValues,
          });
        }
      } catch {
        if (!cancelled) {
          setLoadError("기존 프로필을 불러오지 못했습니다. 아래 칸에 직접 입력해 주세요.");
          setStatutory(buildEmptyStatutoryStatus());
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, missingLabels]);

  if (!isOpen) return null;

  return (
    <div
      data-testid="statutory-recovery-modal-backdrop"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="공인중개사법 표시·광고 법정 정보 입력"
        data-testid="statutory-recovery-modal"
        className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#CBD5E1] bg-white p-4 sm:p-5 shadow-2xl space-y-3"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] break-keep">
              법정 표시정보 30초 입력 후 바로 발행
            </h2>
            <p className="text-sm font-medium text-[#475569] break-keep">
              현재 작성 중인 화면을 떠나지 않고 저장한 뒤 바로 이어서 진행합니다.
            </p>
            {missingLabels.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1" data-testid="statutory-recovery-missing-badges">
                {missingLabels.map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-sm font-bold text-amber-950"
                  >
                    누락: {label}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            data-testid="statutory-recovery-modal-close-btn"
            aria-label="법정 정보 입력 창 닫기"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#334155] hover:bg-slate-50 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {loadError && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
            {loadError}
          </p>
        )}

        {loading || !statutory ? (
          <div className="py-10 text-center text-sm font-bold text-[#475569]">
            기존 프로필 정보를 불러오는 중입니다…
          </div>
        ) : (
          <QuickStatutorySetupCard
            statutory={statutory}
            onCompleted={() => {
              onClose();
              onCompleted();
            }}
            onDismiss={onClose}
          />
        )}
      </div>
    </div>
  );
}
