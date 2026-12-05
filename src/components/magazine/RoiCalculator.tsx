"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { GLOSSARY, formatManwonInt, formatPriceKo, formatSignedManwon } from "@/lib/magazine/view-helpers";
import {
  ROI_ASSUMPTIONS,
  ROI_DEFAULTS,
  TOTAL_FLOORS_MAX,
  TOTAL_FLOORS_MIN,
  clampInput,
  computeRoi,
  type RoiInputs,
} from "@/components/magazine/roi-calc";
import {
  BUYER_ENTITY_OPTIONS,
  computeRtiAndCorpTaxSim,
  type BuyerEntityKind,
} from "@/components/magazine/cre-financing-tax-sim";

export interface RoiCalculatorProps {
  /** 매물 기본 매입가 (원, optional prefill) */
  defaultPrice?: number;
  /** 매물 기본 보증금 합계 (원, optional prefill) */
  defaultDeposit?: number;
  /** 매물 기본 월세 합계 (원, optional prefill) */
  defaultMonthlyRent?: number;
  /** 매물 전체 층수 (optional prefill) */
  defaultTotalFloors?: number;
  accentColor?: string;
  /** 사용자가 입력 필드를 처음 조작할 때(필드별 1회) 호출 — 분석 trackClick 연결용 */
  onInteract?: (field: string) => void;
}

const pct = (v: number) => `${v.toFixed(2)}%`;
const mgmtPct = Math.round(ROI_ASSUMPTIONS.managementCostRate * 100);
const depositPct = Math.round(ROI_ASSUMPTIONS.depositReturnRate * 100);

/**
 * 한국어 금액 입력 파서 (U-F1-12: 억 단위 숫자 반환).
 * - '50' → 50
 * - '25억', '25.5억' → 25, 25.5
 * - '1억 5천', '1억 5천만', '1억 5,000만원' → 1.5
 * - '3,200,000,000' (1억 이상 원 단위 숫자) → 32
 * - '3,500만원' → 0.35
 */
export function parseKoreanEokInput(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    if (raw >= 100_000_000) return Math.round((raw / 100_000_000) * 100) / 100;
    if (raw >= 10_000) return Math.round((raw / 100_000_000) * 100) / 100;
    return raw;
  }
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/,/g, "").replace(/원/g, "").trim();
  if (!cleaned) return null;

  // '1억 5천', '25억', '25.5억', '1억 5000만' 등
  if (cleaned.includes("억")) {
    const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*억(?:\s*(\d+(?:\.\d+)?)\s*(천만|천|백만|백|만)?)?$/);
    if (!m) return null;
    let eok = Number(m[1]);
    if (!Number.isFinite(eok)) return null;
    if (m[2] !== undefined) {
      const sub = Number(m[2]);
      const unit = m[3] || "";
      if (Number.isFinite(sub)) {
        if (unit === "천" || unit === "천만") eok += sub * 0.1;
        else if (unit === "백" || unit === "백만") eok += sub * 0.01;
        else if (unit === "만" || sub >= 100) eok += sub / 10_000;
        else eok += sub * 0.1;
      }
    }
    return Math.round(eok * 100) / 100;
  }

  // '5천만', '5천' (억 없이 천만 단위)
  const cheonMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*천만?$/);
  if (cheonMatch) {
    return Math.round(Number(cheonMatch[1]) * 0.1 * 100) / 100;
  }

  // '3500만' (억 없이 만 단위)
  const manMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*만$/);
  if (manMatch) {
    return Math.round((Number(manMatch[1]) / 10_000) * 100) / 100;
  }

  // 순수 숫자 ('50', '25.5', '3200000000')
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  if (num >= 100_000_000) {
    return Math.round((num / 100_000_000) * 100) / 100;
  }
  if (num >= 10_000) {
    return Math.round((num / 100_000_000) * 100) / 100;
  }
  return Math.round(num * 100) / 100;
}

/**
 * 한국어 월세(만원 단위) 입력 파서.
 * - '2500', '2500만', '2500만원' → 2500 (만원)
 * - '1천5백', '1천5백만', '1천5백만원' → 1500 (만원)
 * - '1천만', '1천' → 1000 (만원)
 * - '5백만', '5백' → 500 (만원)
 * - '2천 5백' → 2500 (만원)
 * - '25,000,000' (원 단위) → 2500 (만원)
 */
export function parseKoreanManwonInput(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    if (raw >= 100_000) return Math.round(raw / 10_000);
    return Math.round(raw);
  }
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/,/g, "").replace(/원/g, "").trim();
  if (!cleaned) return null;

  // 1. 억 단위 포함 시 (예: '1억', '1억 2천')
  if (cleaned.includes("억")) {
    const eokParsed = parseKoreanEokInput(cleaned);
    if (eokParsed !== null) {
      return Math.round(eokParsed * 10_000);
    }
  }

  // 2. '만' 접미사 제거 후 한글 수사(천, 백, 십) 파싱
  const withoutMan = cleaned.replace(/만$/, "").trim();

  if (/[천백십]/.test(withoutMan)) {
    let totalMan = 0;
    let remaining = withoutMan;

    const cheonMatch = remaining.match(/(\d+(?:\.\d+)?)\s*천/);
    if (cheonMatch) {
      totalMan += Number(cheonMatch[1]) * 1000;
      remaining = remaining.replace(cheonMatch[0], "");
    } else if (remaining.includes("천")) {
      totalMan += 1000;
      remaining = remaining.replace("천", "");
    }

    const baekMatch = remaining.match(/(\d+(?:\.\d+)?)\s*백/);
    if (baekMatch) {
      totalMan += Number(baekMatch[1]) * 100;
      remaining = remaining.replace(baekMatch[0], "");
    } else if (remaining.includes("백")) {
      totalMan += 100;
      remaining = remaining.replace("백", "");
    }

    const sipMatch = remaining.match(/(\d+(?:\.\d+)?)\s*십/);
    if (sipMatch) {
      totalMan += Number(sipMatch[1]) * 10;
      remaining = remaining.replace(sipMatch[0], "");
    } else if (remaining.includes("십")) {
      totalMan += 10;
      remaining = remaining.replace("십", "");
    }

    const rest = remaining.trim();
    if (rest) {
      const restNum = Number(rest);
      if (Number.isFinite(restNum)) {
        totalMan += restNum;
      }
    }

    if (totalMan > 0) return Math.round(totalMan);
  }

  // 3. '1500만' 형식
  const manMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*만$/);
  if (manMatch) {
    const val = Number(manMatch[1]);
    return Number.isFinite(val) ? Math.round(val) : null;
  }

  // 4. 순수 숫자
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  if (num >= 100_000) {
    return Math.round(num / 10_000);
  }
  return Math.round(num);
}

export function RoiCalculator({
  defaultPrice,
  defaultDeposit,
  defaultMonthlyRent,
  defaultTotalFloors,
  accentColor = "#1D4ED8",
  onInteract,
}: RoiCalculatorProps) {
  const [inputs, setInputs] = useState<RoiInputs>({
    ...ROI_DEFAULTS,
    purchasePrice: defaultPrice || ROI_DEFAULTS.purchasePrice,
    deposit: defaultDeposit !== undefined ? defaultDeposit : ROI_DEFAULTS.deposit,
    monthlyRent: defaultMonthlyRent !== undefined ? defaultMonthlyRent : ROI_DEFAULTS.monthlyRent,
    totalFloors: defaultTotalFloors || ROI_DEFAULTS.totalFloors,
  });
  const touched = useRef<Set<string>>(new Set());

  // 추천 매물 수지분석 바로가기(cre-prefill-roi) 이벤트 수신
  useEffect(() => {
    const handlePrefill = (e: Event) => {
      const customEvent = e as CustomEvent<{
        purchasePrice?: number;
        deposit?: number;
        monthlyRent?: number;
        totalFloors?: number;
      }>;
      if (!customEvent.detail) return;
      const { purchasePrice, deposit, monthlyRent, totalFloors } = customEvent.detail;
      setInputs((prev) => ({
        ...prev,
        ...(typeof purchasePrice === "number" && purchasePrice > 0 ? { purchasePrice } : {}),
        ...(typeof deposit === "number" && deposit >= 0 ? { deposit } : {}),
        ...(typeof monthlyRent === "number" && monthlyRent >= 0 ? { monthlyRent } : {}),
        ...(typeof totalFloors === "number" && totalFloors > 0
          ? {
              totalFloors,
              vacancyFloors: Math.min(prev.vacancyFloors, totalFloors),
            }
          : {}),
      }));
    };
    window.addEventListener("cre-prefill-roi", handlePrefill);
    return () => {
      window.removeEventListener("cre-prefill-roi", handlePrefill);
    };
  }, []);

  // 이벤트 핸들러에서만 호출된다(렌더 중 호출 금지 — react-hooks/refs). 계산 결과 불변.
  const update = <K extends keyof RoiInputs>(key: K, v: number) => {
    if (!touched.current.has(key)) {
      touched.current.add(key);
      onInteract?.(key);
    }
    setInputs((prev) => ({ ...prev, [key]: v }));
  };

  const setTotalFloors = (v: number) => {
    const total = Math.round(v);
    if (!touched.current.has("totalFloors")) {
      touched.current.add("totalFloors");
      onInteract?.("totalFloors");
    }
    setInputs((prev) => ({ ...prev, totalFloors: total, vacancyFloors: Math.min(prev.vacancyFloors, total) }));
  };

  // 계산 엔진은 roi-calc.ts(순수 함수) — 식 변경 금지
  const result = useMemo(() => computeRoi(inputs), [inputs]);
  const [buyerEntity, setBuyerEntity] = useState<BuyerEntityKind>("individual");
  const [isLandPermitZone, setIsLandPermitZone] = useState(false);
  const [residentialAreaRatioPct, setResidentialAreaRatioPct] = useState(0);
  const [rentFreeMonths, setRentFreeMonths] = useState(0);
  const rtiTaxSim = useMemo(
    () =>
      computeRtiAndCorpTaxSim({
        ...inputs,
        buyerEntity,
        isLandPermitZone,
        residentialAreaRatioPct,
        rentFreeMonths,
      }),
    [inputs, buyerEntity, isLandPermitZone, residentialAreaRatioPct, rentFreeMonths],
  );
  const { vacancyFloors, totalFloors } = inputs;

  // 색은 보조 — 모든 지표는 숫자/부호/라벨 텍스트로도 구분된다 (Daylight Paper 고대비 잉크)
  const capTone = result.capRate >= 4 ? { c: "#047857", t: "양호" } : result.capRate >= 3 ? { c: "#b45309", t: "보통" } : { c: "#be123c", t: "낮음" };
  const cashTone = result.cashOnCash >= 6 ? { c: "#047857", t: "양호" } : result.cashOnCash >= 3 ? { c: "#b45309", t: "보통" } : { c: "#be123c", t: "낮음" };
  const flowTone = result.monthlyCashFlow >= 0 ? { c: "#047857", t: "흑자" } : { c: "#be123c", t: "적자" };

  return (
    <div className="space-y-4">
      {/* 헤더: 제목은 바깥 SectionCard 가 이미 표시하므로(중복 방지) 시뮬레이션 배지만 둔다 */}
      <div className="flex items-center justify-end">
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-800">
          실시간 시뮬레이션
        </span>
      </div>

      {/* 총 층수 직접 입력 (T3-46) */}
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="roi-total-floors" className="inline-flex min-h-12 min-w-12 items-center text-sm font-semibold text-slate-700">
          전체 층수
        </label>
        <span className="flex items-center gap-1.5">
          <input
            id="roi-total-floors"
            type="number"
            inputMode="numeric"
            min={TOTAL_FLOORS_MIN}
            max={TOTAL_FLOORS_MAX}
            step={1}
            value={totalFloors}
            onChange={(e) => {
              const c = clampInput(Number(e.target.value), TOTAL_FLOORS_MIN, TOTAL_FLOORS_MAX);
              if (c !== null) setTotalFloors(c);
            }}
            className="min-h-12 w-20 rounded-lg border border-slate-300 bg-white px-2.5 text-right text-reader font-bold text-slate-900"
          />
          <span className="text-sm text-slate-700">층</span>
        </span>
      </div>

      {/* 입력 슬라이더 */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <SliderInput
          id="roi-price"
          label="매입가"
          value={inputs.purchasePrice}
          onChange={(v) => update("purchasePrice", v)}
          min={500_000_000}
          max={30_000_000_000}
          step={100_000_000}
          scale={100_000_000}
          unit="억"
          format={formatPriceKo}
          accent={accentColor}
          useKoreanEokParser
        />
        <SliderInput
          id="roi-ltv"
          label="대출비율 (LTV)"
          value={inputs.ltvRatio}
          onChange={(v) => update("ltvRatio", v)}
          min={0}
          max={80}
          step={5}
          scale={1}
          unit="%"
          format={(v) => `${v}%`}
          accent={accentColor}
        />
        <SliderInput
          id="roi-rate"
          label="대출금리"
          value={inputs.interestRate}
          onChange={(v) => update("interestRate", v)}
          min={2}
          max={8}
          step={0.1}
          scale={1}
          decimals={1}
          unit="%"
          format={(v) => `${v.toFixed(1)}%`}
          accent={accentColor}
        />
        <SliderInput
          id="roi-deposit"
          label="보증금 합계"
          value={inputs.deposit}
          onChange={(v) => update("deposit", v)}
          min={0}
          max={5_000_000_000}
          step={50_000_000}
          scale={100_000_000}
          unit="억"
          format={(v) => (v === 0 ? "0원" : formatPriceKo(v))}
          accent={accentColor}
          useKoreanEokParser
        />
        <SliderInput
          id="roi-rent"
          label="월세 합계"
          value={inputs.monthlyRent}
          onChange={(v) => update("monthlyRent", v)}
          min={0}
          max={100_000_000}
          step={500_000}
          scale={10_000}
          unit="만원"
          format={(v) => formatManwonInt(v)}
          accent={accentColor}
          useKoreanManwonParser
        />
        <SliderInput
          id="roi-vacancy"
          label={`공실 (전체 ${totalFloors}층)`}
          value={vacancyFloors}
          onChange={(v) => update("vacancyFloors", v)}
          min={0}
          max={totalFloors}
          step={1}
          scale={1}
          unit="층"
          format={(v) => `${v}층 공실`}
          danger={vacancyFloors > 0}
          accent={accentColor}
        />
      </div>

      {/* 결과 카드 — 360px 모바일 1+2 반응형 그리드: [label p] → [값 p] → [tone p] → [<p>sub</p>] → [한글 보조 span] */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" aria-live="polite">
        <ResultCard
          label="연 순수익률"
          sub="Cap Rate"
          helperKo="(연 임대수익률)"
          value={pct(result.capRate)}
          tone={capTone}
          prominent
        />
        <ResultCard
          label="자기자본수익률"
          sub="Cash-on-Cash"
          helperKo="(실투자금 대비)"
          value={pct(result.cashOnCash)}
          tone={cashTone}
        />
        <ResultCard
          label="월 순현금흐름"
          sub="Net Cash Flow"
          helperKo="(이자 공제 후)"
          value={formatSignedManwon(result.monthlyCashFlow)}
          tone={flowTone}
        />
      </div>

      {/* 용어 설명 (탭하면 펼침 — 48px 높이, keep-all) */}
      <div className="space-y-2">
        <span className="block text-sm font-semibold text-slate-700">용어 설명 (누르면 뜻이 펼쳐집니다):</span>
        <div className="flex flex-wrap items-start gap-2">
          <RoiGlossaryButton term="Cap Rate" />
          <RoiGlossaryButton term="Cash-on-Cash" />
          <RoiGlossaryButton term="NOI" />
        </div>
      </div>

      {/* 공실 경고 (아이콘 + 텍스트) */}
      {vacancyFloors > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-rose-900">
            <span className="font-bold">{vacancyFloors}개 층 공실 시</span> 가동률 {result.occupancyRate.toFixed(0)}%,
            Cap Rate {pct(result.capRate)}로 하락합니다.
            {result.monthlyCashFlow < 0 && (
              <span className="font-bold"> 월 {formatManwonInt(Math.abs(result.monthlyCashFlow))} 적자가 발생합니다.</span>
            )}
          </p>
        </div>
      )}

      {/* WP-P1-5: 개인 vs 법인 대출한도(RTI 1.5배)·취득세 중과 비교 */}
      <details
        className="group rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-1"
        data-testid="roi-rti-corp-tax-panel"
        onToggle={(e) => {
          if ((e.currentTarget as HTMLDetailsElement).open && !touched.current.has("rti_corp_tax")) {
            touched.current.add("rti_corp_tax");
            onInteract?.("rti_corp_tax");
          }
        }}
      >
        <summary className="flex min-h-12 cursor-pointer items-center justify-between text-sm font-bold text-slate-900 hover:text-blue-800">
          <span>개인 vs 법인 대출한도(RTI)·취득세 비교 ▾</span>
          <span className="rounded-md bg-white px-2 py-0.5 text-xs font-bold text-slate-700 border border-slate-200">
            RTI {rtiTaxSim.rtiRatio >= 99 ? "무차입" : `${rtiTaxSim.rtiRatio.toFixed(2)}배`}
          </span>
        </summary>
        <div className="mt-2 pb-3 space-y-3 text-sm text-slate-800">
          <div role="radiogroup" aria-label="매수 주체 선택" className="grid grid-cols-1 gap-2">
            {BUYER_ENTITY_OPTIONS.map((opt) => {
              const selected = buyerEntity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`roi-entity-${opt.id}`}
                  onClick={() => {
                    setBuyerEntity(opt.id);
                    if (!touched.current.has("rti_corp_tax")) {
                      touched.current.add("rti_corp_tax");
                    }
                    onInteract?.("rti_corp_tax");
                  }}
                  className={`min-h-[44px] rounded-lg border px-3 py-2 text-left transition cursor-pointer ${
                    selected
                      ? "border-blue-700 bg-blue-50 text-slate-950"
                      : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{opt.label}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-extrabold ${
                        opt.id === "corp_overcrowded_under5y"
                          ? "bg-rose-100 text-rose-900"
                          : "bg-emerald-100 text-emerald-900"
                      }`}
                    >
                      {opt.taxBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-700 leading-snug">{opt.description}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 rounded-lg border border-slate-200 bg-white p-2.5 text-sm">
            <label className="flex min-h-12 cursor-pointer items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                data-testid="roi-land-permit-toggle"
                checked={isLandPermitZone}
                onChange={(e) => setIsLandPermitZone(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              <span>토지거래허가구역 (LTV 40%)</span>
            </label>
            <label className="flex min-h-12 items-center justify-between gap-2 font-semibold text-slate-800">
              <span>주택 면적(%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={residentialAreaRatioPct}
                onChange={(e) => setResidentialAreaRatioPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                className="min-h-10 w-16 rounded border border-slate-300 px-2 text-right font-bold"
              />
            </label>
            <label className="flex min-h-12 items-center justify-between gap-2 font-semibold text-slate-800">
              <span>무상임대(개월)</span>
              <input
                type="number"
                min={0}
                max={12}
                value={rentFreeMonths}
                onChange={(e) => setRentFreeMonths(Math.min(12, Math.max(0, Number(e.target.value) || 0)))}
                className="min-h-10 w-16 rounded border border-slate-300 px-2 text-right font-bold"
              />
            </label>
          </div>

          <dl className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-3">
            <Row
              dt="개인 비주거용 RTI (1.50배 기준)"
              dd={
                <span
                  data-testid="roi-rti-verdict"
                  className={`font-extrabold ${rtiTaxSim.rtiPassed ? "text-emerald-800" : "text-rose-800"}`}
                >
                  {rtiTaxSim.rtiRatio >= 99
                    ? "무차입 (해당 없음)"
                    : `${rtiTaxSim.rtiRatio.toFixed(2)}배 (${rtiTaxSim.rtiPassed ? "기준 충족" : "한도 미달 주의"})`}
                </span>
              }
            />
            <Row
              dt="RTI 1.50배 기준 적정 대출 상한"
              dd={<span className="font-bold text-slate-900">{formatPriceKo(rtiTaxSim.maxLoanForRti150)}</span>}
            />
            {!rtiTaxSim.rtiPassed && rtiTaxSim.rtiShortfallEquityWon > 0 && (
              <Row
                dt="RTI 충족을 위한 추가 자기자본"
                dd={
                  <span className="font-bold text-rose-800">
                    +{formatPriceKo(rtiTaxSim.rtiShortfallEquityWon)}
                  </span>
                }
              />
            )}
            <Row
              dt={`예상 취득세 등 합계 (${rtiTaxSim.acquisitionTaxRatePct.toFixed(1)}%)`}
              dd={<span className="font-extrabold text-slate-900">{formatManwonInt(rtiTaxSim.acquisitionTaxWon)}</span>}
            />
            {rtiTaxSim.surchargeDeltaWon > 0 && (
              <Row
                dt="일반세율(4.6%) 대비 중과 추가액"
                dd={
                  <span className="font-extrabold text-rose-800" data-testid="roi-corp-surcharge-delta">
                    +{formatManwonInt(rtiTaxSim.surchargeDeltaWon)}
                  </span>
                }
              />
            )}
            <Row
              dt={`적용 LTV 상한(${rtiTaxSim.effectiveLtvCapPct}%) · 보증금 차감 실필요 자기자본`}
              dd={<span className="font-bold text-slate-900">{formatPriceKo(rtiTaxSim.actualRequiredEquityWon)}</span>}
            />
            {rtiTaxSim.mixedUseCorpTaxAlert && rtiTaxSim.mixedUseCorpAcqTaxWon !== undefined && (
              <Row
                dt="복합건물 법인 주택분 중과(12~13.4%) 주의 합계"
                dd={<span className="font-extrabold text-rose-800">{formatManwonInt(rtiTaxSim.mixedUseCorpAcqTaxWon)}</span>}
              />
            )}
            {rtiTaxSim.effectiveCapRatePct !== undefined && rentFreeMonths > 0 && (
              <Row
                dt="무상임대 반영 실효 Cap Rate"
                dd={<span className="font-bold text-indigo-800">{pct(rtiTaxSim.effectiveCapRatePct)} (명목 {pct(rtiTaxSim.nominalCapRatePct ?? 0)})</span>}
              />
            )}
          </dl>

          <p className="text-xs leading-relaxed text-slate-700" data-testid="roi-rti-tax-disclaimer">
            {rtiTaxSim.disclaimer}
          </p>
        </div>
      </details>

      {/* 상세 내역 */}
      <details className="group">
        <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-slate-700 hover:text-slate-900">
          상세 내역 펼치기 ▾
        </summary>
        <dl className="mt-1 space-y-1.5 text-sm text-slate-700">
          <Row dt="대출금" dd={formatPriceKo(result.loanAmount)} />
          <Row dt="자기자본" dd={formatPriceKo(result.equity)} />
          <Row
            dt="실질 임대수익률 (보증금 차감)"
            dd={<span className="font-bold text-emerald-800">{pct(result.netYieldOnDeposit)}</span>}
          />
          <Row dt="연 임대수입 (공실 반영)" dd={formatPriceKo(result.annualRent)} />
          <Row dt="연 대출이자" dd={formatPriceKo(result.annualInterest)} />
          <Row
            dt="NOI (순영업소득)"
            dd={<span className="font-bold text-slate-900">{formatManwonInt(result.noi)}</span>}
          />
        </dl>
      </details>

      {/* 면책 + 핵심 가정 (14px 이상 · 대비 4.5:1 이상, T3-27) */}
      <p className="text-sm leading-relaxed text-slate-700" data-testid="roi-disclaimer">
        ※ 참고용 시뮬레이션이며 투자 자문이 아닙니다. 핵심 가정: 관리비는 임대수입의 {mgmtPct}%, 보증금 운용이자는 연{" "}
        {depositPct}%로 계산하며, 취득세·양도세 등 세금과 원금 상환은 포함하지 않습니다.
      </p>
    </div>
  );
}

function RoiGlossaryButton({ term }: { term: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const description = GLOSSARY[term];
  if (!description) return null;

  return (
    <div className="inline-block">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${term} 설명 ${open ? "닫기" : "보기"}`}
        onClick={() => setOpen((v) => !v)}
        style={{ wordBreak: "keep-all" }}
        className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-[15px] font-semibold whitespace-nowrap text-indigo-800 underline decoration-dotted decoration-indigo-600/60 underline-offset-4 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        {term}
      </button>
      <span
        id={id}
        role="note"
        hidden={!open}
        className="mt-1.5 block rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-normal leading-relaxed text-slate-700"
      >
        <strong className="text-slate-900">{term}</strong> — {description}
      </span>
    </div>
  );
}

function Row({ dt, dd }: { dt: React.ReactNode; dd: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{dt}</dt>
      <dd>{dd}</dd>
    </div>
  );
}

// ── 슬라이더 + 직접 입력 + 48×48 미세조절 스테퍼 ──
function SliderInput({
  id, label, value, onChange, min, max, step, scale, unit, decimals = 0, format, danger, accent, useKoreanEokParser = false, useKoreanManwonParser = false,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  /** 표시 단위당 실제 값 (예: 억 → 100,000,000) */
  scale: number;
  unit: string;
  decimals?: number;
  format: (v: number) => string;
  danger?: boolean;
  accent: string;
  useKoreanEokParser?: boolean;
  useKoreanManwonParser?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const shown = draft ?? String(Number((value / scale).toFixed(decimals === 0 && scale > 1 ? 1 : decimals)));
  const fill = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;

  const commit = () => {
    if (draft === null) return;
    const rawTrimmed = draft.trim();
    if (!rawTrimmed) {
      setDraft(null);
      return;
    }

    if (useKoreanEokParser) {
      const parsedEok = parseKoreanEokInput(rawTrimmed);
      if (parsedEok === null) {
        setNotice("숫자 또는 '25억' 형식으로 입력해 주세요");
        setDraft(null);
        return;
      }
      const rawNum = Number(rawTrimmed.replace(/,/g, "").replace(/원/g, "").trim());
      const wasWonScale = Number.isFinite(rawNum) && rawNum >= 100_000_000;
      const targetWon = parsedEok * scale;
      const clamped = clampInput(targetWon, min, max);
      if (clamped !== null) {
        onChange(clamped);
        const minEok = min / scale;
        const maxEok = max / scale;
        if (targetWon < min) {
          setNotice(`입력하신 금액을 최소 기준인 ${minEok}억 원으로 맞추었습니다`);
        } else if (targetWon > max) {
          setNotice(`입력하신 금액을 최대 기준인 ${maxEok}억 원으로 맞추었습니다`);
        } else if (wasWonScale) {
          setNotice(`원 단위 입력(${parsedEok}억 원)으로 자동 변환했습니다`);
        } else {
          setNotice(null);
        }
      }
      setDraft(null);
      return;
    }

    if (useKoreanManwonParser) {
      const parsedManwon = parseKoreanManwonInput(rawTrimmed);
      if (parsedManwon === null) {
        setNotice("숫자 또는 '1천5백만' 형식으로 입력해 주세요");
        setDraft(null);
        return;
      }
      const rawNum = Number(rawTrimmed.replace(/,/g, "").replace(/원/g, "").trim());
      const wasWonScale = Number.isFinite(rawNum) && rawNum >= 100_000;
      const targetWon = parsedManwon * scale;
      const clamped = clampInput(targetWon, min, max);
      if (clamped !== null) {
        onChange(clamped);
        const minMan = min / scale;
        const maxMan = max / scale;
        if (targetWon < min) {
          setNotice(`입력하신 금액을 최소 기준인 ${minMan}만 원으로 맞추었습니다`);
        } else if (targetWon > max) {
          setNotice(`입력하신 금액을 최대 기준인 ${maxMan}만 원으로 맞추었습니다`);
        } else if (wasWonScale) {
          setNotice(`원 단위 입력(${parsedManwon}만 원)으로 자동 변환했습니다`);
        } else {
          setNotice(null);
        }
      }
      setDraft(null);
      return;
    }

    const cleaned = rawTrimmed.replace(/,/g, "").replace(/만원|만|원|%|층/g, "").trim();
    const n = Number(cleaned);
    if (!Number.isFinite(n)) {
      setDraft(null);
      return;
    }
    const rawScaled = unit === "만원" && n >= 100_000 ? n : n * scale;
    const c = clampInput(rawScaled, min, max);
    if (c !== null) {
      onChange(c);
      setNotice(null);
    }
    setDraft(null);
  };

  const stepBy = (delta: number) => {
    setDraft(null);
    setNotice(null);
    const nextRaw = value + delta;
    const rounded = decimals > 0 ? Number(nextRaw.toFixed(decimals)) : Math.round(nextRaw);
    const c = clampInput(rounded, min, max);
    if (c !== null) onChange(c);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${id}-range`} className="inline-flex min-h-12 min-w-12 items-center text-sm font-semibold text-slate-700">
          {label}
        </label>
        <span className="flex items-center gap-1">
          <input
            id={`${id}-num`}
            type="text"
            inputMode="decimal"
            aria-label={`${label} 직접 입력 (${unit})`}
            value={shown}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
            }}
            className={`min-h-12 w-20 rounded-lg border bg-white px-2 text-right text-reader font-bold ${
              danger ? "border-rose-400 text-rose-800" : "border-slate-300 text-slate-900"
            }`}
          />
          <span className="text-sm text-slate-700">{unit}</span>
        </span>
      </div>
      {notice && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[15px] font-medium leading-snug text-amber-900">
          {notice}
        </p>
      )}
      {/* 48px 터치 트랙 + 좌우 48×48px [−] [+] 미세조절 스테퍼 */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`${label} 감소`}
          onClick={() => stepBy(-step)}
          className="inline-flex h-12 min-h-12 w-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-title font-bold text-slate-800 hover:bg-slate-50 active:scale-95"
        >
          −
        </button>
        <div className="relative flex h-12 flex-1 items-center">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-slate-200">
            <div className="h-full rounded-full" style={{ width: `${fill}%`, background: danger ? "#be123c" : accent }} />
          </div>
          <input
            id={`${id}-range`}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-label={label}
            aria-valuetext={format(value)}
            onChange={(e) => {
              setDraft(null);
              setNotice(null);
              onChange(Number(e.target.value));
            }}
            className="relative z-10 h-12 w-full cursor-pointer appearance-none bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-indigo-700 [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-indigo-700"
          />
        </div>
        <button
          type="button"
          aria-label={`${label} 증가`}
          onClick={() => stepBy(step)}
          className="inline-flex h-12 min-h-12 w-12 min-w-12 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-title font-bold text-slate-800 hover:bg-slate-50 active:scale-95"
        >
          +
        </button>
      </div>
    </div>
  );
}

// ── 결과 카드 — 자식 순서 고정: [값 엘리먼트] → [tone 엘리먼트] → [<p>sub</p>] → [<span>한글 보조</span>] ──
function ResultCard({
  label, sub, helperKo, value, tone, prominent = false,
}: {
  label: string;
  sub: React.ReactNode;
  helperKo?: string;
  value: string;
  tone: { c: string; t: string };
  prominent?: boolean;
}) {
  return (
    <div
      className={`space-y-0.5 rounded-xl border p-2.5 text-center transition-all ${
        prominent
          ? "col-span-2 sm:col-span-1 border-emerald-200 bg-emerald-50/70 py-3"
          : "col-span-1 border-slate-200 bg-slate-50"
      }`}
    >
      <p className="text-sm text-slate-700">{label}</p>
      <p className={`font-black ${prominent ? "text-2xl sm:text-title" : "text-title"}`} style={{ color: tone.c }}>
        {value}
      </p>
      <p className="text-sm font-bold text-slate-800">{tone.t}</p>
      <p className="text-sm text-slate-700">{sub}</p>
      {helperKo && <span className="block text-sm text-slate-700">{helperKo}</span>}
    </div>
  );
}
