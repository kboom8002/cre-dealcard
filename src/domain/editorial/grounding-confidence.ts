/**
 * src/domain/editorial/grounding-confidence.ts
 *
 * Calibrated, Deterministic Evidence-Grounding Confidence SSoT (< 80% Attention Threshold)
 * - LLM 자기보고 확신도(과신 편향)를 배제하고 원천·교차검증·정합성 근거만으로 0~100 정수를 산출한다.
 * - 80점 이상(또는 중개인 확인 완료) 슬롯은 attentionLabel = null (0 배지 · 0 소음 · 헌법 §7 준수).
 * - 80점 미만 미확인 슬롯만 중개인 작업실 미리보기에 현업 어휘('확인 권장 · 사유')를 노출하며,
 *   고객 공개 경로(/magazine, /dc, /im-lite, PPTX)에는 절대 전달·노출하지 않는다(헌법 §1 · Rule 86).
 */

import type { AxiosUnitIssue } from "@/domain/magazine/types";
import { findUnitNumberDivergence } from "@/lib/magazine/issue-reconcile";

export const CONFIDENCE_ATTENTION_THRESHOLD_PCT = 80 as const;

export type ConfidenceReasonCode =
  | "curated_fallback"
  | "cross_slot_number_divergence"
  | "manual_unverified_source"
  | "dealcard_missing_core_spec"
  | "single_source_hedged_claim"
  | "im_unverified_ledger_or_rentroll"
  | "short_snippet_source"
  | "region_fallback_supplement";

export const CONFIDENCE_REASON_BROKER_LABELS: Readonly<
  Record<ConfidenceReasonCode, string>
> = {
  curated_fallback: "확인 권장 · 참고 예시 문구",
  cross_slot_number_divergence: "확인 권장 · 카드 내 수치 불일치",
  manual_unverified_source: "확인 권장 · 출처 미확인",
  dealcard_missing_core_spec: "확인 권장 · 메모 수치 일부 미기재",
  single_source_hedged_claim: "확인 권장 · 단독 보도 추정치",
  im_unverified_ledger_or_rentroll: "확인 권장 · 공부·임대 내역 대조 전",
  short_snippet_source: "확인 권장 · 요약본 기반",
  region_fallback_supplement: "확인 권장 · 타 권역·전국 보충",
} as const;

export interface SlotConfidenceEvaluation {
  slotKey: string;
  confidencePct: number;
  reasons: ConfidenceReasonCode[];
  needsAttention: boolean;
  /** 80% 미만 & 미확인일 때만 현업 한국어 라벨 반환, 그 외 항상 null */
  attentionLabel: string | null;
}

const HEDGED_OR_UNCONFIRMED_CLAIM_RE =
  /(?:알려졌다|전해졌다|전해진다|추산된다|추산됐다|추정된다|거론된다|거론되고\s*있다|관측된다|잠정\s*집계|가칭|미정)/;

const GENERIC_NON_PUBLISHER_SOURCE_RE =
  /^(?:참고\s*예시|시장\s*브리핑|AI\s*클러스터링\s*종합|수기|직접\s*입력)$/i;

export interface EvaluateNewsletterIssueConfidenceOptions {
  slotKey?: string;
  acknowledgedSlotKeys?: ReadonlySet<string> | readonly string[];
  /** 권역 호에서 타 권역·전국 보충 여부 (Pass 1 sovereignty !== 'home') */
  isRegionFallbackSupplement?: boolean;
}

function isSlotAcknowledged(
  slotKey: string,
  ack?: ReadonlySet<string> | readonly string[],
): boolean {
  if (!ack) return false;
  if (Array.isArray(ack)) return ack.includes(slotKey);
  return (ack as ReadonlySet<string>).has(slotKey);
}

/**
 * 부동산뉴스 개별 이슈 카드의 근거 확신도(0~100)를 산출한다.
 */
export function evaluateNewsletterIssueConfidence(
  issue: Partial<AxiosUnitIssue> | null | undefined,
  opts: EvaluateNewsletterIssueConfidenceOptions = {},
): SlotConfidenceEvaluation {
  const slotKey = opts.slotKey ?? `card.${issue?.id ?? "0"}`;
  const acknowledged = isSlotAcknowledged(slotKey, opts.acknowledgedSlotKeys);

  if (!issue) {
    return {
      slotKey,
      confidencePct: 60,
      reasons: ["manual_unverified_source"],
      needsAttention: !acknowledged,
      attentionLabel: acknowledged
        ? null
        : CONFIDENCE_REASON_BROKER_LABELS.manual_unverified_source,
    };
  }

  const reasons: ConfidenceReasonCode[] = [];
  let score = 94;

  const idStr = typeof issue.id === "string" ? issue.id.trim() : "";
  const rawSources = Array.isArray(issue.sources)
    ? issue.sources.map((s) => String(s ?? "").trim()).filter(Boolean)
    : [];
  const validPublishers = rawSources.filter((s) => !GENERIC_NON_PUBLISHER_SOURCE_RE.test(s));
  const hasHttpUrl =
    (typeof issue.url === "string" && /^https?:\/\//i.test(issue.url.trim())) ||
    Boolean(
      issue.v115?.sourceRefs?.some(
        (ref) => typeof ref.url === "string" && /^https?:\/\//i.test(ref.url.trim()),
      ),
    );
  const isCurated =
    issue.isCuratedFallback === true ||
    /^curated-/i.test(idStr) ||
    rawSources.some((s) => /^참고\s*예시$/i.test(s));

  const titleText = String(issue.title ?? "").trim();
  const bodyText = String(issue.v115?.zoneABody ?? issue.brief ?? "").trim();
  const pointText = String(issue.v115?.zoneBPoint ?? "").trim();
  const primaryText = `${titleText} ${bodyText} ${pointText}`.trim();
  const secondaryText = [
    issue.subtitle ?? "",
    ...(issue.v115?.kpiItems?.map((k) => k.text) ?? []),
  ]
    .filter(Boolean)
    .join(" ");

  if (isCurated) {
    reasons.push("curated_fallback");
    score = Math.min(score, 45);
  }

  if (
    primaryText &&
    secondaryText &&
    findUnitNumberDivergence(primaryText, secondaryText).length > 0
  ) {
    reasons.push("cross_slot_number_divergence");
    score = Math.min(score, 55);
  }

  if (!isCurated && !hasHttpUrl && validPublishers.length === 0) {
    reasons.push("manual_unverified_source");
    score = Math.min(score, 60);
  }

  const effectiveSourceCount = Math.max(
    validPublishers.length,
    issue.v115?.sourceRefs?.length ?? 0,
    issue.articleCount ?? 0,
  );
  if (!isCurated && effectiveSourceCount <= 1 && HEDGED_OR_UNCONFIRMED_CLAIM_RE.test(primaryText)) {
    reasons.push("single_source_hedged_claim");
    score = Math.min(score, 74);
  }

  const bodyCharLen = Array.from(bodyText).length;
  if (!isCurated && bodyCharLen > 0 && bodyCharLen < 78) {
    reasons.push("short_snippet_source");
    score = Math.min(score, 76);
  }

  if (!isCurated && opts.isRegionFallbackSupplement) {
    reasons.push("region_fallback_supplement");
    score = Math.min(score, 78);
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const needsAttention = clamped < CONFIDENCE_ATTENTION_THRESHOLD_PCT && !acknowledged;
  const primaryReason = reasons[0];

  return {
    slotKey,
    confidencePct: clamped,
    reasons,
    needsAttention,
    attentionLabel:
      needsAttention && primaryReason
        ? CONFIDENCE_REASON_BROKER_LABELS[primaryReason]
        : null,
  };
}

/**
 * 딜카드 요약 슬롯의 근거 확신도(0~100)를 산출한다.
 */
export function evaluateDealCardConfidence(input: {
  slotKey?: string;
  headline?: string | null;
  price?: string | null;
  area?: string | null;
  points?: readonly string[] | null;
  acknowledged?: boolean;
}): SlotConfidenceEvaluation {
  const slotKey = input.slotKey ?? "dealcard.summary";
  const priceStr = String(input.price ?? "").trim();
  const areaStr = String(input.area ?? "").trim();
  const nonEmptyPoints = (input.points ?? []).filter((p) => String(p ?? "").trim().length >= 4);

  const missingPrice =
    !priceStr || priceStr === "-" || priceStr === "—" || /가격\s*협의|미정|확인\s*중|미입력|입력\s*필요/.test(priceStr);
  const missingArea =
    !areaStr || areaStr === "-" || areaStr === "—" || /규모\s*상세확인|면적\s*확인\s*중|미확인/.test(areaStr);

  const reasons: ConfidenceReasonCode[] = [];
  let score = 92;
  if (missingPrice || missingArea || nonEmptyPoints.length < 2) {
    reasons.push("dealcard_missing_core_spec");
    score = missingPrice ? 68 : 72;
  }

  const needsAttention = score < CONFIDENCE_ATTENTION_THRESHOLD_PCT && !input.acknowledged;
  const specificDealCardLabel = missingPrice
    ? "확인 권장 · 가격 미기재"
    : reasons[0]
      ? CONFIDENCE_REASON_BROKER_LABELS[reasons[0]]
      : null;
  return {
    slotKey,
    confidencePct: score,
    reasons,
    needsAttention,
    attentionLabel: needsAttention ? specificDealCardLabel : null,
  };
}

/**
 * 제안서(IM) 핵심 요약의 근거 확신도(0~100)를 산출한다.
 */
export function evaluateImConfidence(input: {
  slotKey?: string;
  ledgerLinked?: boolean;
  unconfirmedRentRollCount?: number;
  askingPriceManwon?: number;
  gfaSqm?: string | number | null;
  acknowledged?: boolean;
}): SlotConfidenceEvaluation {
  const slotKey = input.slotKey ?? "im.summary";
  const gfaNum = Number(String(input.gfaSqm ?? "").replace(/,/g, "").trim());
  const hasUnconfirmedRent = (input.unconfirmedRentRollCount ?? 0) > 0;
  const missingGfaWithoutLedger = !input.ledgerLinked && (!Number.isFinite(gfaNum) || gfaNum <= 0);
  const missingPrice =
    typeof input.askingPriceManwon === "number" && input.askingPriceManwon <= 0;

  const reasons: ConfidenceReasonCode[] = [];
  let score = 92;
  if (hasUnconfirmedRent || missingGfaWithoutLedger || missingPrice) {
    reasons.push("im_unverified_ledger_or_rentroll");
    score = 74;
  }

  const needsAttention = score < CONFIDENCE_ATTENTION_THRESHOLD_PCT && !input.acknowledged;
  return {
    slotKey,
    confidencePct: score,
    reasons,
    needsAttention,
    attentionLabel:
      needsAttention && reasons[0] ? CONFIDENCE_REASON_BROKER_LABELS[reasons[0]] : null,
  };
}
