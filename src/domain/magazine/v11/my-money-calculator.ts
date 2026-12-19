/**
 * src/domain/magazine/v11/my-money-calculator.ts
 *
 * Pure deterministic server-side CRE cashflow & rate-sensitivity calculator ("내 돈 환산").
 * Prevents LLM mental arithmetic errors by injecting exact pre-computed Korean figures.
 */

import { formatKoreanWonShort } from "./fact-pack-builder";
import { monthlyInterestWon } from "./math-and-slots";

export interface MyMoneyImpact {
  baseLoanRatePct: number;
  ltvRatio: number;
  per10EokMonthlyWon: number;
  per10EokMonthlyLabel: string;
  per10EokPlus25bpDeltaWon: number;
  per10EokPlus25bpDeltaLabel: string;
  per100EokMonthlyWon: number;
  per100EokMonthlyLabel: string;
  per100EokAnnualLabel: string;
  per100EokPlus25bpMonthlyDeltaLabel: string;
  per100EokPlus50bpMonthlyDeltaLabel: string;
  rti15MinMonthlyRentPer100EokLabel: string;
  summaryLine: string;
}

/**
 * Computes exact monthly/annual interest impact & RTI 1.5x minimum rent
 * for 10억 원 / 100억 원 acquisitions at the given LTV and annual rate.
 */
export function computeMyMoneyImpact(options: {
  annualRatePct: number;
  ltvRatio?: number;
  rtiTarget?: number;
}): MyMoneyImpact {
  const rate = Number.isFinite(options.annualRatePct) && options.annualRatePct > 0
    ? options.annualRatePct
    : 4.55;
  const ltv = options.ltvRatio ?? 0.6;
  const rti = options.rtiTarget ?? 1.5;

  const p10 = BigInt(1_000_000_000);
  const p100 = BigInt(10_000_000_000);

  const m10 = monthlyInterestWon(p10, ltv, rate);
  const m10Plus25 = monthlyInterestWon(p10, ltv, rate + 0.25);
  const m100 = monthlyInterestWon(p100, ltv, rate);
  const m100Plus25 = monthlyInterestWon(p100, ltv, rate + 0.25);
  const m100Plus50 = monthlyInterestWon(p100, ltv, rate + 0.5);
  const annual100 = m100 * BigInt(12);
  const rtiMinRent100 = BigInt(Math.round(Number(m100) * rti));

  const per10EokMonthlyLabel = formatKoreanWonShort(m10);
  const per10EokPlus25bpDeltaLabel = formatKoreanWonShort(m10Plus25 - m10);
  const per100EokMonthlyLabel = formatKoreanWonShort(m100);
  const per100EokAnnualLabel = formatKoreanWonShort(annual100);
  const per100EokPlus25bpMonthlyDeltaLabel = formatKoreanWonShort(m100Plus25 - m100);
  const per100EokPlus50bpMonthlyDeltaLabel = formatKoreanWonShort(m100Plus50 - m100);
  const rti15MinMonthlyRentPer100EokLabel = formatKoreanWonShort(rtiMinRent100);

  const ltvPct = Math.round(ltv * 100);
  const summaryLine =
    `매입가 100억 원(LTV ${ltvPct}%, 연 ${rate.toFixed(2)}% 기준) 시 월 이자 ${per100EokMonthlyLabel}(연 ${per100EokAnnualLabel})이며, ` +
    `금리가 0.25%p 오르면 월 ${per100EokPlus25bpMonthlyDeltaLabel}(10억 원당 월 ${per10EokPlus25bpDeltaLabel})가 추가됩니다. ` +
    `임대업이자상환비율(RTI ${rti}배) 기준 최소 월 임대수입은 약 ${rti15MinMonthlyRentPer100EokLabel}입니다.`;

  return {
    baseLoanRatePct: rate,
    ltvRatio: ltv,
    per10EokMonthlyWon: Number(m10),
    per10EokMonthlyLabel,
    per10EokPlus25bpDeltaWon: Number(m10Plus25 - m10),
    per10EokPlus25bpDeltaLabel,
    per100EokMonthlyWon: Number(m100),
    per100EokMonthlyLabel,
    per100EokAnnualLabel,
    per100EokPlus25bpMonthlyDeltaLabel,
    per100EokPlus50bpMonthlyDeltaLabel,
    rti15MinMonthlyRentPer100EokLabel,
    summaryLine,
  };
}
