/**
 * src/domain/magazine/v11/math-and-slots.ts
 *
 * Pure deterministic arithmetic, 0-origin bar widths, BigInt exact KRW/pyeong conversions,
 * 2026 comprehensive real estate tax installment cap calculation, Korean word-joiner guard,
 * and server-owned `{{slot}}` binding engine.
 */

import { createHash } from "node:crypto";
import type { FactV11, SlotBinding } from "./types";

const MICRO_M2_PER_SQM = 1_000_000n;
const PY_FACTOR_SCALED = 3_305_785n; // 1 평 = 3.305785 ㎡

/**
 * 0-기점 정밀 비례 가로 폭(%) 계산.
 * 임의 하한(예: 50~66%)을 두지 않으며 음수/NaN/빈 배열은 즉시 예외 처리한다.
 */
export function widths(values: readonly number[], ceiling?: number): number[] {
  if (!values.length || values.some((x) => !Number.isFinite(x) || x < 0)) {
    throw new Error("BAR_DOMAIN: values must be non-empty finite non-negative numbers");
  }
  const max = ceiling !== undefined && Number.isFinite(ceiling) && ceiling > 0
    ? Math.max(ceiling, ...values)
    : Math.max(...values);
  return values.map((x) => (max === 0 ? 0 : Math.round((x / max) * 10000) / 100));
}

/**
 * 원시 ㎡(백만분의 1 ㎡ 정수)와 원(BigInt)으로 정밀 평당가(원/평) half-up 산출.
 * 중간 반올림된 '평' 수치를 절대 입력으로 받지 않는다.
 */
export function wonPerPy(won: bigint, microM2: bigint): bigint {
  if (won < 0n || microM2 <= 0n) {
    throw new Error("AREA_OR_PRICE: won >= 0 and microM2 > 0 required");
  }
  return (won * PY_FACTOR_SCALED + microM2 / 2n) / microM2;
}

/** 원시 ㎡(number) → micro-m2(BigInt) 변환 후 정밀 평당가 산출 */
export function wonPerPyFromSqm(won: bigint, rawAreaSqm: number): bigint {
  if (!Number.isFinite(rawAreaSqm) || rawAreaSqm <= 0) {
    throw new Error("AREA_OR_PRICE: rawAreaSqm must be positive finite number");
  }
  const microM2 = BigInt(Math.round(rawAreaSqm * Number(MICRO_M2_PER_SQM)));
  return wonPerPy(won, microM2);
}

/**
 * 2026년 정기 고지 종합부동산세(농어촌특별세 포함) 분납 상한액(원).
 * - 300만 원 이하: 0원 (분납 불가)
 * - 300만 원 초과 ~ 600만 원 이하: 300만 원 초과분 (`totalWon - 3_000_000n`)
 * - 600만 원 초과: 세액의 절반 (`totalWon / 2n`)
 */
export function installmentCap2026(totalWon: bigint): bigint {
  if (totalWon < 0n) {
    throw new Error("NEGATIVE_TAX: tax must be non-negative");
  }
  if (totalWon <= 3_000_000n) return 0n;
  if (totalWon <= 6_000_000n) return totalWon - 3_000_000n;
  return totalWon / 2n;
}

/**
 * 리드(제목·KPI·메인 카드) 후보 적합성 검사.
 * - `BAD_PUBLIC_TIME`: 최초 공개일이 누락·비정상·기준시각 미래
 * - `CONTEXT_ONLY`: 14일 이상 경과 (본문 비교·배경 용도로만 허용)
 * - `OUTSIDE_72H`: 저뉴스일 기준 72시간(+1ms 포함) 초과
 * - `CANCELLED`: 해제 거래
 * - `BAD_SAMPLE`: 중앙값(median)인데 표본 5건 미만이거나 중복 행 포함
 */
export function leadIssues(f: FactV11, cutoff: string, lowNews = false): string[] {
  const cutoffMs = Date.parse(cutoff);
  const pubMs = Date.parse(f.firstPublicAt);
  const age = cutoffMs - pubMs;
  const issues: string[] = [];

  if (!Number.isFinite(cutoffMs) || !Number.isFinite(pubMs) || age < 0) {
    issues.push("BAD_PUBLIC_TIME");
  }
  if (Number.isFinite(age) && age >= 14 * 86_400_000) {
    issues.push("CONTEXT_ONLY");
  }
  if (lowNews && Number.isFinite(age) && age > 72 * 3_600_000) {
    issues.push("OUTSIDE_72H");
  }
  if (f.status === "cancelled") {
    issues.push("CANCELLED");
  }
  const s = f.sample;
  if (s.kind === "median" && (s.n < 5 || new Set(s.rows).size !== s.n)) {
    issues.push("BAD_SAMPLE");
  }
  return issues;
}

/**
 * 소표본(n < 5) 단가 배열을 중앙값 대신 범위 라벨(`1.67~2.05억/평`)로 변환한다.
 */
export function formatSmallSampleRangeOrMedian(
  valuesEok: readonly number[],
  unitSuffix = "억/평",
): { kind: "case" | "range" | "median"; label: string; representative: number } {
  const clean = valuesEok.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (clean.length === 0) {
    throw new Error("EMPTY_SAMPLE");
  }
  const fmt = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
  if (clean.length === 1) {
    return { kind: "case", label: `${fmt(clean[0])}${unitSuffix} (1건)`, representative: clean[0] };
  }
  if (clean.length < 5) {
    const min = clean[0];
    const max = clean[clean.length - 1];
    const avg = clean.reduce((a, b) => a + b, 0) / clean.length;
    return {
      kind: "range",
      label: `${fmt(min)}~${fmt(max)}${unitSuffix} (${clean.length}건 범위)`,
      representative: Math.round(avg * 100) / 100,
    };
  }
  const mid = Math.floor(clean.length / 2);
  const median =
    clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  return {
    kind: "median",
    label: `${fmt(median)}${unitSuffix} (${clean.length}건 중앙값)`,
    representative: Math.round(median * 100) / 100,
  };
}

/**
 * 결정론적 SHA-256 해시 생성 (canonical JSON 직렬화).
 */
export function computeCanonicalSha256(value: unknown): string {
  const canonical = stableStringify(value);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/**
 * 숫자·단위와 조사/기호 사이 고아 줄바꿈 방지용 Word Joiner(`U+2060`) 삽입.
 * 문장 의미·단어 내용은 일절 변경하지 않는다.
 */
export function applyWordJoinerGuard(text: string): string {
  if (!text) return "";
  return text
    .replace(
      /(\d(?:[\d.,]*\d)?)(억\s*원?|만\s*원?|원|평|㎡|%|%p|bp|건|호|층|대|개월|년|월|일)(?=[은는이가을를에의로과와도만·,.)\]])/g,
      "$1\u2060$2\u2060",
    )
    .replace(/\u2060{2,}/g, "\u2060");
}

/**
 * 서버 측 `{{slot}}` 수치 바인딩.
 * FactPack의 정밀 `quantity.decimal`을 formatId 규칙에 따라 렌더링하여 템플릿에 주입한다.
 */
export function formatFactQuantity(fact: FactV11, formatId: string): string {
  if (!fact.quantity) {
    throw new Error(`MISSING_QUANTITY: fact ${fact.id} has no quantity`);
  }
  const dec = Number(fact.quantity.decimal);
  if (!Number.isFinite(dec)) {
    throw new Error(`INVALID_DECIMAL: fact ${fact.id} decimal=${fact.quantity.decimal}`);
  }
  switch (formatId) {
    case "pct_2dp":
      return `${dec.toFixed(2)}%`;
    case "pct_3dp":
      return `${dec.toFixed(3)}%`;
    case "pct_1dp":
      return `${dec.toFixed(1)}%`;
    case "pp_1dp":
      return `${dec >= 0 ? "+" : ""}${dec.toFixed(1)}%p`;
    case "pp_2dp":
      return `${dec >= 0 ? "+" : ""}${dec.toFixed(2)}%p`;
    case "bp_1dp":
      return `${dec >= 0 ? "+" : ""}${dec.toFixed(1)}bp`;
    case "bp_int":
      return `${dec >= 0 ? "+" : ""}${Math.round(dec)}bp`;
    case "eok_int":
      return `${Math.round(dec / 100_000_000).toLocaleString("ko-KR")}억 원`;
    case "eok_2dp":
      return `${(dec / 100_000_000).toFixed(2).replace(/\.00$/, "")}억 원`;
    case "man_py_int":
      return `${Math.round(dec / 10_000).toLocaleString("ko-KR")}만 원/평`;
    case "jo_1dp":
      return `${(dec / 1_000_000_000_000).toFixed(1)}조 원`;
    case "count_int":
      return `${Math.round(dec).toLocaleString("ko-KR")}건`;
    case "months_1dp":
      return `${Number.isInteger(dec) ? dec : dec.toFixed(1)}개월`;
    default:
      return String(fact.quantity.decimal);
  }
}

export function bindNumericSlots(
  template: string,
  slots: readonly SlotBinding[],
  factMap: ReadonlyMap<string, FactV11>,
): { text: string; boundSlots: SlotBinding[]; missingKeys: string[] } {
  let out = template;
  const boundSlots: SlotBinding[] = [];
  const missingKeys: string[] = [];

  for (const s of slots) {
    const fact = factMap.get(s.factId);
    if (!fact) {
      missingKeys.push(s.key);
      continue;
    }
    const resolvedValue = formatFactQuantity(fact, s.formatId);
    const token = `{{${s.key}}}`;
    out = out.split(token).join(resolvedValue);
    boundSlots.push({ ...s, resolvedValue });
  }

  const leftover = [...out.matchAll(/\{\{([a-zA-Z0-9_.-]+)\}\}/g)].map((m) => m[1]);
  for (const key of leftover) {
    if (!missingKeys.includes(key)) missingKeys.push(key);
  }

  return { text: out, boundSlots, missingKeys };
}

/**
 * 단순 금리 차(bp) 산출 — 반올림 오차 방지를 위해 bp 정수 또는 소수 1자리로 환산.
 */
export function rateSpreadBp(highPct: number, lowPct: number): number {
  return Math.round((highPct - lowPct) * 1000) / 10;
}

/**
 * 원리금/만기일시 월 이자 산출 (매입가·LTV·연금리 기준).
 */
export function monthlyInterestWon(priceWon: bigint, ltvRatio: number, annualRatePct: number): bigint {
  const ltvBps = BigInt(Math.round(ltvRatio * 10_000));
  const rateBps = BigInt(Math.round(annualRatePct * 100));
  const loanWon = (priceWon * ltvBps) / 10_000n;
  return (loanWon * rateBps) / 120_000n;
}
