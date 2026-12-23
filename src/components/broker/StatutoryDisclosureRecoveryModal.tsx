"use client";

import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { BrokerHomeStatutoryStatus } from "@/domain/broker/home-aggregated";
import { computeBrokerStatutoryCompleteness } from "@/lib/legal/broker-statutory-disclosure";
import { QuickStatutorySetupCard } from "@/app/(broker)/broker/_components/QuickStatutorySetupCard";

const EMPTY_MISSING_LABELS: readonly string[] = [];
const PROFILE_FETCH_TIMEOUT_MS = 4000;

export interface StatutoryDisclosureRecoveryModalProps {
  isOpen: boolean;
  missingLabels?: readonly string[];
  initialValues?: Partial<BrokerHomeStatutoryStatus["initialValues"]>;
  onClose: () => void;
  onCompleted: () => void;
}

function buildStatutoryStatusFromPartial(
  partial?: Partial<BrokerHomeStatutoryStatus["initialValues"]>,
  missingOverride?: readonly string[],
): BrokerHomeStatutoryStatus {
  const initialValues = {
    displayName: (partial?.displayName || "").trim(),
    company: (partial?.company || "").trim(),
    representativeName: (partial?.representativeName || "").trim(),
    officeRegNumber: (partial?.officeRegNumber || "").trim(),
    officeAddress: (partial?.officeAddress || "").trim(),
    phone: (partial?.phone || "").trim(),
  };
  const completeness = computeBrokerStatutoryCompleteness({
    company: initialValues.company,
    office_address: initialValues.officeAddress,
    phone: initialValues.phone,
    office_reg_number: initialValues.officeRegNumber,
    representative_name: initialValues.representativeName,
    display_name: initialValues.displayName,
  });
  return {
    isComplete: completeness.isComplete,
    filledCount: completeness.filledCount,
    totalCount: completeness.totalCount,
    missingLabels:
      missingOverride && missingOverride.length > 0
        ? [...missingOverride]
        : completeness.missingLabels,
    initialValues,
  };
}

/**
 * Inline 30-second statutory disclosure recovery modal used when publish/share returns 422
 * STATUTORY_DISCLOSURE_INCOMPLETE. Reuses QuickStatutorySetupCard so validation and PUT /api/broker/profile
 * stay single-source.
 */
export function StatutoryDisclosureRecoveryModal({
  isOpen,
  missingLabels = EMPTY_MISSING_LABELS,
  initialValues: seedInitialValues,
  onClose,
  onCompleted,
}: StatutoryDisclosureRecoveryModalProps) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statutory, setStatutory] = useState<BrokerHomeStatutoryStatus | null>(null);
  const missingLabelsRef = useRef<readonly string[]>(missingLabels);
  const seedInitialValuesRef = useRef(seedInitialValues);
  missingLabelsRef.current = missingLabels;
  seedInitialValuesRef.current = seedInitialValues;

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
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, PROFILE_FETCH_TIMEOUT_MS);

    const hasSeed = Boolean(
      seedInitialValuesRef.current &&
        Object.values(seedInitialValuesRef.current).some((v) => String(v || "").trim()),
    );
    setLoadError(null);
    if (hasSeed) {
      setStatutory(
        buildStatutoryStatusFromPartial(seedInitialValuesRef.current, missingLabelsRef.current),
      );
      setLoading(false);
    } else {
      setLoading(true);
    }

    void (async () => {
      try {
        const res = await fetch("/api/broker/profile", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json().catch(() => ({}))) as {
          profile?: Record<string, unknown> | null;
          data?: Record<string, unknown> | null;
        };
        const raw = (json.profile ?? json.data ?? json) as Record<string, unknown>;
        const brokerSub = (
          raw.broker && typeof raw.broker === "object" ? raw.broker : {}
        ) as Record<string, unknown>;
        const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
        const fetchedValues = {
          displayName: str(raw.display_name),
          company: str(raw.company ?? raw.office_name ?? brokerSub.office_name),
          representativeName: str(
            raw.representative_name ?? brokerSub.representative_name,
          ),
          officeRegNumber: str(
            raw.office_reg_number ??
              brokerSub.office_reg_number ??
              raw.license_number ??
              brokerSub.license_number,
          ),
          officeAddress: str(raw.office_address ?? brokerSub.office_address),
          phone: str(raw.phone),
        };
        if (!cancelled) {
          setStatutory(
            buildStatutoryStatusFromPartial(fetchedValues, missingLabelsRef.current),
          );
        }
      } catch {
        if (!cancelled) {
          setLoadError("기존 프로필을 불러오지 못했습니다. 아래 칸에 직접 입력해 주세요.");
          setStatutory((prev) =>
            prev ??
            buildStatutoryStatusFromPartial(
              seedInitialValuesRef.current,
              missingLabelsRef.current,
            ),
          );
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isOpen]);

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
              사무소 법정 정보 확인 후 공개 링크 만들기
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
            submitLabel="✓ 저장하고 카드 확인으로 돌아가기"
            dismissLabel="닫기"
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
