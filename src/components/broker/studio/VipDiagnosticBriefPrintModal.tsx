"use client";

import React, { useMemo, useState } from "react";
import { Printer, X } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import {
  computeRtiAndCorpTaxSim,
  formatExactKrw,
  type BuyerEntityKind,
} from "@/components/magazine/cre-financing-tax-sim";
import { TAX_TOPICS } from "@/domain/magazine/tax-rules-2026";
import { ROI_DEFAULTS } from "@/components/magazine/roi-calc";

export interface VipDiagnosticBriefPrintModalProps {
  open: boolean;
  onClose: () => void;
  subscriberName: string;
  targetAddress?: string;
  purchasePriceWon?: number;
  monthlyRentWon?: number;
  depositWon?: number;
  brokerName?: string;
}

export function VipDiagnosticBriefPrintModal({
  open,
  onClose,
  subscriberName,
  targetAddress = "",
  purchasePriceWon = ROI_DEFAULTS.purchasePrice,
  monthlyRentWon = ROI_DEFAULTS.monthlyRent,
  depositWon = ROI_DEFAULTS.deposit,
  brokerName = "담당 공인중개사",
}: VipDiagnosticBriefPrintModalProps) {
  const [address, setAddress] = useState(targetAddress);
  const [priceEok, setPriceEok] = useState(Math.round(purchasePriceWon / 100_000_000));
  const [buyerEntity, setBuyerEntity] = useState<BuyerEntityKind>("individual");
  const [isLandPermitZone, setIsLandPermitZone] = useState(false);

  const sim = useMemo(
    () =>
      computeRtiAndCorpTaxSim({
        ...ROI_DEFAULTS,
        purchasePrice: Math.max(1, priceEok) * 100_000_000,
        deposit: depositWon,
        monthlyRent: monthlyRentWon,
        buyerEntity,
        isLandPermitZone,
      }),
    [priceEok, depositWon, monthlyRentWon, buyerEntity, isLandPermitZone],
  );

  const valuationTopic = TAX_TOPICS.find((t) => t.id === "inheritance-valuation");

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="VIP 1페이지 비공개 지번·세무 약식 진단서"
      description={`${subscriberName}님 대면 전달용 큰 글씨(15pt) 인쇄 양식`}
      size="lg"
    >
      <div
        data-testid="vip-diagnostic-brief-print-modal"
        className="space-y-4 text-[15px] leading-relaxed text-slate-900"
      >
        {/* 입력 컨트롤 (인쇄 시 숨김) */}
        <div className="print:hidden grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <label className="space-y-1 text-sm font-bold text-slate-800">
            <span>검토 지번 (대면 전달 전용)</span>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="예: 강남구 역삼동 인근 검토 필지"
              className="w-full min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            />
          </label>
          <label className="space-y-1 text-sm font-bold text-slate-800">
            <span>검토 매입가 (억 원)</span>
            <input
              type="number"
              min={10}
              max={1000}
              value={priceEok}
              onChange={(e) => setPriceEok(Math.max(10, Number(e.target.value) || 50))}
              className="w-full min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold"
            />
          </label>
          <label className="space-y-1 text-sm font-bold text-slate-800">
            <span>매수 주체</span>
            <select
              value={buyerEntity}
              onChange={(e) => setBuyerEntity(e.target.value as BuyerEntityKind)}
              className="w-full min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm"
            >
              <option value="individual">개인 매수 (4.6%)</option>
              <option value="corp_qualified">적격 법인 (4.6%)</option>
              <option value="corp_overcrowded_under5y">과밀 5년 미만 법인 (9.4%)</option>
            </select>
          </label>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 self-end pb-1.5 text-sm font-bold text-slate-800">
            <input
              type="checkbox"
              checked={isLandPermitZone}
              onChange={(e) => setIsLandPermitZone(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>토지거래허가구역 (LTV 40% 제한)</span>
          </label>
        </div>

        {/* 인쇄 본문 (15~16pt 큰 글씨) */}
        <article className="rounded-xl border-2 border-slate-800 bg-white p-5 space-y-3 text-[16px] leading-[1.65] text-slate-950">
          <header className="border-b-2 border-slate-800 pb-2 flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-[20px] font-extrabold text-slate-950">
                1:1 비공개 여신·세무 약식 진단 브리프
              </h3>
              <p className="text-[14px] font-semibold text-slate-700">
                수신: {subscriberName} 님 · 작성: {brokerName}
              </p>
            </div>
            <span className="text-[13px] font-bold text-slate-600">비공개 참고용</span>
          </header>

          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 border-b border-slate-200 pb-3">
            <div>
              <dt className="text-[14px] font-bold text-slate-600">검토 대상</dt>
              <dd className="font-extrabold">{address.trim() || "상담 요청 검토 매물"}</dd>
            </div>
            <div>
              <dt className="text-[14px] font-bold text-slate-600">검토 매입가</dt>
              <dd className="font-extrabold">{formatExactKrw(priceEok * 100_000_000)}</dd>
            </div>
            <div>
              <dt className="text-[14px] font-bold text-slate-600">유효 LTV 상한 · 보증금 차감 실필요 자기자본</dt>
              <dd className="font-extrabold">
                LTV {sim.effectiveLtvCapPct}% · 자기자본 약 {formatExactKrw(sim.actualRequiredEquityWon)}
              </dd>
            </div>
            <div>
              <dt className="text-[14px] font-bold text-slate-600">예상 취득세 ({sim.acquisitionTaxRatePct}%)</dt>
              <dd className="font-extrabold">{formatExactKrw(sim.acquisitionTaxWon)}</dd>
            </div>
          </dl>

          {valuationTopic && (
            <div className="space-y-1 text-[15px]">
              <p className="font-extrabold text-slate-950">2026 세무·평가 핵심 체크 ({valuationTopic.title})</p>
              <p className="text-slate-800">{valuationTopic.facts[valuationTopic.facts.length - 1]?.text}</p>
            </div>
          )}

          <p className="border-t border-slate-200 pt-2 text-[13px] text-slate-600">
            ※ 본 자료는 담당 공인중개사 대면 자문용 개략 참고치이며, 세무·대출 확정 한도는 세무사 및 거래 은행과 최종 확인하시기 바랍니다.
          </p>
        </article>

        <div className="print:hidden flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>닫기</span>
          </button>
          <button
            type="button"
            data-testid="vip-brief-print-btn"
            onClick={() => {
              if (typeof window !== "undefined" && typeof window.print === "function") {
                window.print();
              }
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>1페이지 PDF/인쇄 출력</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
