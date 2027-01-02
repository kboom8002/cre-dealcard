"use client";

import React, { useEffect, useState } from "react";
import { trackTeaserCta } from "./TeaserEventTracker";
import { ContactGateModal } from "./ContactGateModal";
import { toast } from "sonner";
import { useBottomSlot } from "@/components/ui/use-bottom-slot";
import { TERMS } from "@/lib/ux/lexicon";
import { copyText, COPY_FAILED_MESSAGE } from "@/lib/ux/clipboard";
import { formatKrPhoneInput } from "@/lib/format/phone";
import {
  PhoneActionButton,
  isValidKrPhone,
  sanitizePhoneDigits,
} from "@/components/common/PhoneActionButton";
import { useMobileKeyboardSafeZone } from "@/lib/ux/use-mobile-keyboard-safe-zone";

interface CTALadderProps {
  buildingId: string;
  teaserConfigId: string;
  brokerPhone?: string;
  requireNda?: boolean;
  hasImDoc?: boolean;
  isPptxApproved?: boolean;
  pptxDownloadUrl?: string;
}

function readSafeLocalStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function CTALadder({
  buildingId,
  teaserConfigId,
  brokerPhone,
  hasImDoc = true,
}: CTALadderProps) {
  const [showContactModal, setShowContactModal] = useState(false);
  const [requestConfirmed, setRequestConfirmed] = useState(false);
  const [serverCookieVerified, setServerCookieVerified] = useState(false);
  const { isKeyboardOpen } = useMobileKeyboardSafeZone();
  useBottomSlot(`cta-ladder-${buildingId}`);

  useEffect(() => {
    let cancelled = false;
    if (readSafeLocalStorage(`contact_verified_${buildingId}`) === "true") {
      setRequestConfirmed(true);
    }
    fetch(`/api/gate-requests?buildingId=${encodeURIComponent(buildingId)}`, {
      credentials: "same-origin",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { verified?: boolean } | null) => {
        if (!cancelled && json?.verified === true) {
          setServerCookieVerified(true);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [buildingId]);

  const fp = readSafeLocalStorage("visitorFp") || "anon";
  const cleanPhone = sanitizePhoneDigits(brokerPhone);
  const hasValidPhone = isValidKrPhone(brokerPhone);
  const isVerified = requestConfirmed || serverCookieVerified;
  const isCtaHidden = showContactModal || isKeyboardOpen;

  const handleCallPhoneUnavailable = () => {
    trackTeaserCta(teaserConfigId, fp, "cta_click", { action: "phone_call" });
    toast.info(
      hasImDoc
        ? "전화번호가 등록되지 않았습니다. IM 요청하기를 이용해 주세요."
        : "전화번호가 등록되지 않았습니다. 상세 자료 요청을 이용해 주세요."
    );
  };

  const handleProImRequest = () => {
    trackTeaserCta(teaserConfigId, fp, "cta_click", {
      action: hasImDoc ? "pro_im_request" : "detail_doc_request",
    });
    setShowContactModal(true);
  };

  return (
    <>
      {isVerified && (
        <p
          role="status"
          data-testid="public-dealcard-request-receipt"
          className="mt-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-center text-[max(15px,0.875rem)] font-bold text-emerald-900 break-keep"
        >
          자료 요청을 접수했어요. 담당 중개사가 확인할 예정입니다.
        </p>
      )}

      {/* Strictly Two Equal 1:1 Buttons placed in natural document flow immediately after TrustLine so statutory info is NEVER occluded at any viewport height (390x760 or 390x844); stays side-by-side at 21px xlarge so sticky height <= 92px */}
      <div
        data-testid="public-dealcard-sticky-cta"
        data-keyboard-hidden={isCtaHidden ? "true" : "false"}
        className={`sticky bottom-0 z-40 mt-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-[#F3F2EE]/95 backdrop-blur-xs transition-all duration-200 grid grid-cols-[1.12fr_1fr] gap-2 ${
          isCtaHidden ? "opacity-0 pointer-events-none translate-y-full" : ""
        }`}
      >
        {hasValidPhone ? (
          <PhoneActionButton
            phone={brokerPhone}
            variant="compact"
            showCopyButton={false}
            callTestId="public-dealcard-call-btn"
            onCallClick={() =>
              trackTeaserCta(teaserConfigId, fp, "cta_click", {
                action: "phone_call",
              })
            }
            className="flex w-full min-w-0"
            callClassName="w-full min-h-[56px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#1D4ED8] text-[max(15px,0.875rem)] [[data-font-scale=xlarge]_&]:text-[16.5px] font-extrabold leading-tight py-2 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 text-center shadow-sm active:scale-95 cursor-pointer whitespace-nowrap"
            renderCallContent={<span>전화로 물어보기</span>}
          />
        ) : (
          <button
            type="button"
            onClick={handleCallPhoneUnavailable}
            data-testid="public-dealcard-call-btn"
            className="min-h-[56px] w-full min-w-0 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#1D4ED8] text-[max(15px,0.875rem)] [[data-font-scale=xlarge]_&]:text-[16.5px] font-extrabold leading-tight py-2 px-2 rounded-xl transition-all flex items-center justify-center gap-1.5 text-center shadow-sm active:scale-95 cursor-pointer whitespace-nowrap"
          >
            <span>전화로 물어보기</span>
          </button>
        )}

        {isVerified ? (
          <button
            type="button"
            onClick={() => setShowContactModal(true)}
            data-testid="public-dealcard-im-request-btn"
            data-cta-action="상세 자료 요청 접수됨"
            className="min-h-[56px] w-full min-w-0 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-[max(15px,0.875rem)] [[data-font-scale=xlarge]_&]:text-[16.5px] font-extrabold leading-tight py-2 px-2 rounded-xl transition-all flex items-center justify-center gap-1 text-center active:scale-95 cursor-pointer whitespace-nowrap"
          >
            <span>요청 접수됨</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleProImRequest}
            data-testid="public-dealcard-im-request-btn"
            data-cta-action={hasImDoc ? "상세 IM 신청하기" : "담당 중개사에게 상세 자료 요청"}
            className="min-h-[56px] w-full min-w-0 bg-white hover:bg-blue-50 text-[#1D4ED8] border-2 border-[#1D4ED8] text-[max(15px,0.875rem)] [[data-font-scale=xlarge]_&]:text-[16.5px] font-extrabold leading-tight py-2 px-2 rounded-xl transition-all shadow-xs flex items-center justify-center gap-1 text-center active:scale-95 cursor-pointer whitespace-nowrap"
          >
            <span>제안서 요청</span>
          </button>
        )}
      </div>

      {hasValidPhone && (() => {
        const phoneDigits = cleanPhone.replace(/\D/g, "");
        const isMobilePhone = /^01[016789]\d{7,8}$/.test(phoneDigits);
        return (
        <div
          data-testid="public-dealcard-micro-actions"
          className={`grid gap-2 pt-1 ${isMobilePhone ? "grid-cols-2" : "grid-cols-1"}`}
        >
          {isMobilePhone && (
          <a
            href={`sms:${cleanPhone}`}
            data-testid="public-dealcard-sms-link"
            onClick={() =>
              trackTeaserCta(teaserConfigId, fp, "cta_click", {
                action: "sms_inquiry",
              })
            }
            className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-[14px] [[data-font-scale=xlarge]_&]:text-[15.5px] font-bold text-[#334155] flex items-center justify-center gap-1.5 text-center transition cursor-pointer"
          >
            <span>문자 문의 남기기</span>
          </a>
          )}
          <button
            type="button"
            data-testid="public-dealcard-copy-phone-btn"
            onClick={async () => {
              trackTeaserCta(teaserConfigId, fp, "cta_click", {
                action: "copy_phone",
              });
              const formatted = formatKrPhoneInput(cleanPhone);
              const ok = await copyText(formatted);
              if (ok) {
                toast.success(`담당 중개사 연락처(${formatted})를 복사했습니다.`);
              } else {
                toast.error(COPY_FAILED_MESSAGE);
              }
            }}
            className="min-h-[44px] rounded-xl border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-[14px] [[data-font-scale=xlarge]_&]:text-[15.5px] font-bold text-[#334155] flex items-center justify-center gap-1.5 text-center transition cursor-pointer"
          >
            <span>연락처 복사</span>
          </button>
        </div>
        );
      })()}

      {/* Lightweight Contact Gate Modal */}
      <ContactGateModal
        isOpen={showContactModal}
        onClose={() => {
          if (readSafeLocalStorage(`contact_verified_${buildingId}`) === "true") {
            setRequestConfirmed(true);
          }
          setShowContactModal(false);
        }}
        buildingId={buildingId}
        hasImDoc={hasImDoc}
        brokerPhone={brokerPhone}
        initialConfirmed={isVerified}
        onSubmitted={() => setRequestConfirmed(true)}
        onSuccess={() => {
          setRequestConfirmed(true);
          setShowContactModal(false);
        }}
      />
    </>
  );
}
