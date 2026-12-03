"use client";

import type { HeroCardData } from "@/domain/building/mobile-im/types";
import { formatPyeong } from "@/lib/utils/area-conversion";

interface HeroCardProps {
  data: HeroCardData;
}

/** 숫자를 소수점 1자리까지 포맷 */
function fmt(v: number | null | undefined, suffix = ""): string {
  if (v === null || v === undefined) return "—";
  return `${v.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}${suffix}`;
}

/** 평당 가격(만원/평 또는 원/평)을 한국 부동산 관행 단위(만/억 원/평)로 포맷 */
function fmtPricePerPyeong(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return "—";
  // v >= 100,000 이면 원/평 단위, v < 100,000 이면 이미 만원/평 단위 (예: 4500 = 4,500만원/평)
  const man = v >= 100_000 ? Math.round(v / 10_000) : Math.round(v);
  if (man >= 10_000) {
    const eok = Math.floor(man / 10_000);
    const remMan = man % 10_000;
    return remMan > 0
      ? `약 ${eok}억 ${remMan.toLocaleString("ko-KR")}만 원/평`
      : `약 ${eok}억 원/평`;
  }
  return `약 ${man.toLocaleString("ko-KR")}만 원/평`;
}

/** SSoT 완성도 점수 → 색상 */
function readinessColor(score: number): string {
  if (score >= 80) return "text-[#065F46]";
  if (score >= 50) return "text-[#92400E]";
  return "text-[#991B1B]";
}

/** SSoT 완성도 라벨 */
function readinessLabel(score: number): string {
  if (score >= 80) return "투자 검토 가능";
  if (score >= 50) return "보충 자료 필요";
  return "데이터 수집 중";
}

export function HeroCard({ data }: HeroCardProps) {
  // 포스처별 메트릭 존재 여부 판단
  const hasMetrics = (() => {
    if (data.posture === "development") {
      return data.landPricePerPyeong != null || data.zoning != null || !!data.askingPriceDisplay || data.devProfitMarginPct != null;
    }
    if (data.posture === "owner_occupied") {
      // 0/NaN 은 "값 없음" — 양수만 존재로 취급 (0㎡ 히어로 노출 방지)
      return (typeof data.totalGrossAreaM2 === "number" && Number.isFinite(data.totalGrossAreaM2) && data.totalGrossAreaM2 > 0) || !!data.askingPriceDisplay || data.equityRequiredBil !== null || data.ownVsLeaseSavingsBil !== null;
    }
    if (data.posture === "operating") {
      return data.gopMarginPct != null || data.adr != null || data.occPct != null || data.revpar != null || data.capRateBase !== null;
    }
    if (data.posture === "trading") {
      return data.pricePerPyeong != null || data.marketDiscountPct != null || !!data.askingPriceDisplay || data.targetHprPct != null;
    }
    // income, undefined
    return (
      data.capRateBase !== null ||
      data.noiBaseBil !== null ||
      data.equityRequiredBil !== null ||
      data.leveragedYieldPct !== null
    );
  })();

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-xs">
      {/* Gradient top border */}
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#1D4ED8] via-[#2563EB] to-[#065F46]" />

      <div className="px-5 pt-5 pb-4">
        {/* Header: Asset type + area */}
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="inline-flex items-center gap-1 rounded-md bg-[#EFF6FF] px-2.5 py-1 text-sm font-bold text-[#1D4ED8] ring-1 ring-inset ring-[#BFDBFE]">
            {data.assetType || "상업용 자산"}
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-[#FAF9F5] border border-[#E2E8F0] px-2.5 py-1 text-sm font-semibold text-[#475569]">
            <span aria-hidden="true">📍</span> {data.areaSignal || "핵심 권역"}
          </span>
          {data.askingPriceDisplay && (
            <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-[#ECFDF5] px-2.5 py-1 text-sm font-bold text-[#065F46] ring-1 ring-inset ring-[#A7F3D0]">
              <span aria-hidden="true">💰</span> {data.askingPriceDisplay}
            </span>
          )}
        </div>

        {/* 2×2 Metric Grid */}
        {hasMetrics && (
          <div className="grid grid-cols-2 gap-3 mb-4">
            {data.posture === "development" ? (
              <>
                <MetricCell
                  label="토지 평당가"
                  value={fmtPricePerPyeong(data.landPricePerPyeong)}
                  highlight={false}
                />
                <MetricCell
                  label="용도지역"
                  value={data.zoning || "—"}
                  highlight={false}
                />
                <MetricCell
                  label="토지/매각 희망가"
                  value={data.askingPriceDisplay || "미정"}
                  highlight={!!data.askingPriceDisplay}
                />
                <MetricCell
                  label="개발이익률"
                  value={fmt(data.devProfitMarginPct, "%")}
                  highlight={data.devProfitMarginPct != null && data.devProfitMarginPct > 0}
                />
              </>
            ) : data.posture === "owner_occupied" ? (
              <>
                <MetricCell
                  label="건축 연면적"
                  value={data.totalGrossAreaM2 ? `${data.totalGrossAreaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}㎡ (${formatPyeong(data.totalGrossAreaM2, 1)}평)` : "—"}
                  highlight={false}
                />
                <MetricCell
                  label="매각 희망가"
                  value={data.askingPriceDisplay || "—"}
                  highlight={true}
                />
                <MetricCell
                  label="자기자본 소요"
                  value={fmt(data.equityRequiredBil, "억")}
                  highlight={false}
                />
                <MetricCell
                  label="자가/임차 절감액"
                  value={fmt(data.ownVsLeaseSavingsBil, "억")}
                  highlight={data.ownVsLeaseSavingsBil != null && data.ownVsLeaseSavingsBil > 0}
                />
              </>
            ) : data.posture === "operating" ? (
              <>
                <MetricCell
                  label="GOP 마진"
                  value={fmt(data.gopMarginPct, "%")}
                  highlight={data.gopMarginPct != null && data.gopMarginPct >= 30}
                />
                <MetricCell
                  label="객단가(ADR)"
                  value={data.adr ? `${data.adr.toLocaleString()}원` : "—"}
                  highlight={false}
                />
                <MetricCell
                  label="가동률(OCC)"
                  value={fmt(data.occPct, "%")}
                  highlight={data.occPct != null && data.occPct >= 70}
                />
                <MetricCell
                  label="RevPAR"
                  value={data.revpar ? `${data.revpar.toLocaleString()}원` : "—"}
                  highlight={false}
                />
              </>
            ) : data.posture === "trading" ? (
              <>
                <MetricCell
                  label="평당 매매가"
                  value={fmtPricePerPyeong(data.pricePerPyeong)}
                  highlight={false}
                />
                <MetricCell
                  label="시세 할인율"
                  value={fmt(data.marketDiscountPct, "%")}
                  highlight={data.marketDiscountPct != null && data.marketDiscountPct > 0}
                />
                <MetricCell
                  label="매각 희망가"
                  value={data.askingPriceDisplay || "—"}
                  highlight={true}
                />
                <MetricCell
                  label="목표 수익률(HPR)"
                  value={fmt(data.targetHprPct, "%")}
                  highlight={false}
                />
              </>
            ) : (
              <>
                <MetricCell
                  label="매각 희망가"
                  value={data.askingPriceDisplay || "—"}
                  highlight={true}
                />
                <MetricCell
                  label="실투자금 (취득비용 포함)"
                  value={fmt(data.equityRequiredBil, "억")}
                  highlight={false}
                />
                <MetricCell
                  label="Cap Rate (NOI÷매매가)"
                  value={fmt(data.capRateBase, "%")}
                  highlight={data.capRateBase !== null && data.capRateBase >= 3.5}
                />
                <MetricCell
                  label={data.hasLoan ? "자기자본수익률 ((NOI−이자)÷순투자금)" : "자기자본수익률 (NOI÷순투자금)"}
                  value={fmt(data.leveragedYieldPct, "%")}
                  highlight={data.leveragedYieldPct !== null && data.leveragedYieldPct >= 5}
                />
              </>
            )}
          </div>
        )}

        {/* Investment Point */}
        {data.keyPoints && data.keyPoints.length > 0 ? (
          <div className="mb-2 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] px-4 py-3">
            <p className="text-sm font-bold text-[#1D4ED8] mb-2"><span aria-hidden="true">💡</span> 3대 핵심 투자 포인트</p>
            <ul className="space-y-1.5 text-sm text-[#0F172A] leading-relaxed">
              {data.keyPoints.map((pt, idx) => {
                const emParts = String(pt).split(/\s+—\s+/);
                const headPart = emParts[0]?.trim() || "";
                const briefPart = emParts.length > 1 ? emParts.slice(1).join(" — ").trim() : "";
                return (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="text-[#1D4ED8] font-bold text-sm mt-0.5 shrink-0">0{idx + 1}</span>
                    {briefPart ? (
                      <div className="min-w-0">
                        <span className="font-bold text-[#0F172A]">{headPart}</span>
                        <p className="text-xs sm:text-sm text-[#334155] mt-0.5 leading-snug">{briefPart}</p>
                      </div>
                    ) : (
                      <span className="font-medium">{pt}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="mb-2 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] px-4 py-3">
            <p className="text-sm font-bold text-[#1D4ED8] mb-1"><span aria-hidden="true">💡</span> 핵심 투자 포인트</p>
            <p className="text-sm sm:text-base font-medium text-[#0F172A] leading-relaxed">
              {data.keyInvestmentPoint}
            </p>
          </div>
        )}

        {/* Key Risk */}
        {data.keyRisk && (
          <div className="mb-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-4 py-3">
            <p className="text-sm font-bold text-[#991B1B] mb-1"><span aria-hidden="true">⚠️</span> 핵심 리스크 및 점검 사항</p>
            <p className="text-sm sm:text-base font-medium text-[#7F1D1D] leading-relaxed">
              {data.keyRisk}
            </p>
          </div>
        )}

        {/* Bottom row: NPV badge + readiness */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* NPV Badge */}
          {data.dcf10YearNpvBil !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-bold ${
                data.dcf10YearNpvBil >= 0
                  ? "bg-[#ECFDF5] text-[#065F46] ring-1 ring-inset ring-[#A7F3D0]"
                  : "bg-[#FEF2F2] text-[#991B1B] ring-1 ring-inset ring-[#FECACA]"
              }`}
            >
              {data.dcf10YearNpvBil >= 0 ? <span aria-hidden="true">📈</span> : <span aria-hidden="true">📉</span>} 10Y NPV{" "}
              {fmt(data.dcf10YearNpvBil, "억")}
            </span>
          )}

          {/* Readiness Score */}
          <div className="ml-auto flex items-center gap-2">
            <div 
              className="w-16 h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden"
              role="progressbar"
              aria-valuenow={data.readinessScore}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full transition-all ${
                  data.readinessScore >= 80
                    ? "bg-emerald-600"
                    : data.readinessScore >= 50
                    ? "bg-amber-500"
                    : "bg-red-600"
                }`}
                style={{ width: `${Math.min(data.readinessScore, 100)}%` }}
              />
            </div>
            <span className={`text-sm font-bold ${readinessColor(data.readinessScore)}`}>
              {readinessLabel(data.readinessScore)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Single metric cell inside the 2×2 grid */
function MetricCell({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string;
  highlight: boolean;
}) {
  const isLongValue = value.length > 10;
  return (
    <div className="rounded-xl bg-[#FAF9F5] border border-[#E2E8F0] px-3.5 py-3 shadow-2xs min-h-0 h-auto flex flex-col justify-between">
      <p className="text-sm font-semibold text-[#64748B] mb-1 leading-snug">{label}</p>
      <p
        className={`${
          isLongValue ? "text-base sm:text-xl" : "text-xl sm:text-2xl"
        } font-black tracking-tight tabular-nums leading-snug break-keep ${
          highlight ? "text-[#065F46]" : "text-[#0F172A]"
        }`}
      >
        {value}
      </p>
    </div>
  );
}
