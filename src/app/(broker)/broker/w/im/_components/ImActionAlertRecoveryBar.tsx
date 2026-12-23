"use client";

import React from "react";

export interface ImActionAlertRecoveryBarProps {
  actionAlert: string | null;
  actionAlertCode?: string | null;
  missingRentRollCount?: number;
  likelyIntegratedCount?: number;
  likelyJeonseCount?: number;
  imGfaPyung?: number | null;
  targetAreaBand?: string | null;
  isRecovering?: boolean;
  onOpenStatutoryModal?: () => void;
  onConvertIncompleteToUnconfirmed?: () => void;
  onConvertIncompleteToMergedContract?: () => void;
  onConvertDepositOnlyToJeonse?: () => void;
  onJumpFirstMissingRentRoll?: () => void;
  onSyncDealCardArea?: () => void;
  onDetachAsNewIm?: () => void;
  onRefreshStaleHighlights?: () => void;
  onAutoMaskAndRetryPptx?: () => void;
}

/**
 * Actionable 422 recovery bar for the IM editor.
 * Keeps all Rule 74~76 integrity gates intact while offering 1-click honest remediation
 * without forcing brokers to abandon their active screen.
 */
export function ImActionAlertRecoveryBar({
  actionAlert,
  actionAlertCode,
  missingRentRollCount = 0,
  likelyIntegratedCount = 0,
  likelyJeonseCount = 0,
  imGfaPyung,
  targetAreaBand,
  isRecovering = false,
  onOpenStatutoryModal,
  onConvertIncompleteToUnconfirmed,
  onConvertIncompleteToMergedContract,
  onConvertDepositOnlyToJeonse,
  onJumpFirstMissingRentRoll,
  onSyncDealCardArea,
  onDetachAsNewIm,
  onRefreshStaleHighlights,
  onAutoMaskAndRetryPptx,
}: ImActionAlertRecoveryBarProps) {
  if (!actionAlert) return null;

  const isStatutory =
    actionAlertCode === "STATUTORY_DISCLOSURE_INCOMPLETE" ||
    /공인중개사법|개설등록번호|법정 정보/.test(actionAlert);
  const isRentRollIncomplete = actionAlertCode === "IM_RENTROLL_AMOUNTS_INCOMPLETE";
  const isAreaMismatch = actionAlertCode === "AREA_BAND_MISMATCH";
  const isStaleHighlights = actionAlertCode === "IM_STALE_HIGHLIGHT_NUMBERS";
  const isExportLeak = actionAlertCode === "EXPORT_LEAK_DETECTED";

  const roundedPyung =
    typeof imGfaPyung === "number" && Number.isFinite(imGfaPyung) && imGfaPyung > 0
      ? Math.round(imGfaPyung)
      : null;

  return (
    <div
      role="alert"
      tabIndex={-1}
      data-testid="im-action-alert-bar"
      data-alert-code={actionAlertCode ?? undefined}
      className="scroll-mt-4 p-3.5 rounded-lg bg-amber-50 border border-amber-300 ring-2 ring-amber-400/50 text-amber-950 text-sm font-bold space-y-2.5 focus:outline-none"
    >
      <div className="break-keep">⚠ {actionAlert}</div>

      {isStatutory && (
        <div className="flex flex-wrap items-center gap-2">
          {onOpenStatutoryModal && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-open-statutory-modal-btn"
              onClick={onOpenStatutoryModal}
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-extrabold transition cursor-pointer"
            >
              지금 바로 30초 입력하고 계속
            </button>
          )}
          <a
            href="/broker/profile"
            data-testid="im-statutory-profile-cta"
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] text-white text-sm font-bold transition"
          >
            프로필에서 법정 표시사항 입력하기 →
          </a>
        </div>
      )}

      {isRentRollIncomplete && (
        <div className="flex flex-wrap items-center gap-2">
          {likelyJeonseCount > 0 && onConvertDepositOnlyToJeonse && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-convert-jeonse-btn"
              onClick={onConvertDepositOnlyToJeonse}
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-extrabold transition cursor-pointer"
            >
              {`보증금만 있는 호실 ${likelyJeonseCount}개를 '전세(월세 0원)'로 전환하고 다시 발행`}
            </button>
          )}
          {onConvertIncompleteToMergedContract && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-convert-merged-btn"
              onClick={onConvertIncompleteToMergedContract}
              className={`inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md text-sm font-extrabold transition cursor-pointer disabled:opacity-60 ${
                likelyIntegratedCount > 0
                  ? "bg-[#1E40AF] hover:bg-[#1D4ED8] text-white"
                  : "border border-blue-400 bg-white hover:bg-blue-50 text-[#1E3A8A]"
              }`}
            >
              {`다른 호실 통합계약(금액 합산)으로 처리하고 다시 발행 (${Math.max(1, missingRentRollCount)}개)`}
            </button>
          )}
          {onConvertIncompleteToUnconfirmed && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-convert-unconfirmed-btn"
              onClick={onConvertIncompleteToUnconfirmed}
              className={`inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md text-sm font-extrabold transition cursor-pointer disabled:opacity-60 ${
                likelyIntegratedCount > 0
                  ? "border border-amber-400 bg-white hover:bg-amber-100/70 text-amber-950"
                  : "bg-[#1E40AF] hover:bg-[#1D4ED8] text-white"
              }`}
            >
              {`금액 빈 호실 ${Math.max(1, missingRentRollCount)}개를 '미확인'으로 전환하고 다시 발행`}
            </button>
          )}
          {onJumpFirstMissingRentRoll && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-jump-first-missing-btn"
              onClick={onJumpFirstMissingRentRoll}
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md border border-amber-400 bg-white hover:bg-amber-100/70 text-amber-950 text-sm font-bold transition cursor-pointer"
            >
              첫 빈칸 호실로 이동
            </button>
          )}
        </div>
      )}

      {isAreaMismatch && (
        <div className="flex flex-wrap items-center gap-2">
          {onSyncDealCardArea && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-sync-dealcard-area-btn"
              onClick={onSyncDealCardArea}
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-sm font-extrabold transition cursor-pointer"
            >
              {roundedPyung && targetAreaBand
                ? `딜카드 면적 구간만 IM 기준(${roundedPyung}평 · ${targetAreaBand})으로 맞추기`
                : "딜카드 면적 구간만 IM 기준으로 맞추기"}
            </button>
          )}
          {onDetachAsNewIm && (
            <button
              type="button"
              disabled={isRecovering}
              data-testid="im-422-detach-new-im-btn"
              onClick={onDetachAsNewIm}
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md border border-amber-400 bg-white hover:bg-amber-100/70 text-amber-950 text-sm font-bold transition cursor-pointer"
            >
              딜카드 연결 유지 없이 새 제안서로 분리 (기존 카드 보존)
            </button>
          )}
          <span className="w-full text-sm font-medium text-amber-900 break-keep">
            안내: 딜카드 제목과 건물 용도는 그대로 보존되며, 면적 구간만 변경됩니다. 주소가 잘못 조회됐다면 1단계에서 번지를 다시 확인해 주세요.
          </span>
        </div>
      )}

      {isStaleHighlights && onRefreshStaleHighlights && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRecovering}
            data-testid="im-422-refresh-highlights-btn"
            onClick={onRefreshStaleHighlights}
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-md bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-extrabold transition cursor-pointer"
          >
            최신 매가·수익률 기준으로 핵심 장점 숫자 다시 맞추기
          </button>
        </div>
      )}

      {isExportLeak && onAutoMaskAndRetryPptx && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRecovering}
            data-testid="im-422-auto-mask-pptx-btn"
            onClick={onAutoMaskAndRetryPptx}
            className="inline-flex items-center justify-center min-h-[56px] px-5 py-2.5 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-base font-extrabold transition cursor-pointer"
          >
            비공개 지번·건물명 자동 가리고 발표자료 다시 받기
          </button>
        </div>
      )}
    </div>
  );
}
