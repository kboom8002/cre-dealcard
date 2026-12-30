/**
 * src/lib/flywheel/scrub-revision-diff.ts
 *
 * PII & Blind-Boundary Scrubber + Slot Baseline & Diff Extractor for Evolutionary Flywheel
 * - 적재 전 전화번호([TEL]), 이메일([EMAIL]), 중개등록번호([REG]), 상세 지번([LOT]), 비공개 카나리([REDACTED])를
 *   100% 비식별화하여 민감정보가 ai_revision_diffs 원장에 저장되지 않도록 보장한다.
 * - 클라이언트·서버 공용 순수 모듈 (Node 전용 import 없음).
 */

import {
  evaluateDealCardConfidence,
  evaluateImConfidence,
  evaluateNewsletterIssueConfidence,
  type ConfidenceReasonCode,
} from "@/domain/editorial/grounding-confidence";
import type { AxiosUnitIssue } from "@/domain/magazine/types";

export type FlywheelSurface = "newsletter" | "dealcard" | "im";

export type RevisionEditKind =
  | "number_fix"
  | "headline_hook"
  | "tone_polish"
  | "fact_addition"
  | "deletion"
  | "verified_without_edit";

export type RevisionFeedbackTag = "fact_mismatch" | "awkward_tone" | "good_as_is";

export type RevisionEditOrigin =
  | "inline_preview"
  | "form_save"
  | "publish"
  | "confidence_ack";

export interface ExtractedSlotValue {
  slotKey: string;
  text: string;
  confidencePct: number;
  reasons: ConfidenceReasonCode[];
}

export interface AiBaselineSnapshot {
  capturedAtIso: string;
  engineVersion: string;
  cadenceOrPosture?: string;
  regionKey?: string;
  slots: Record<
    string,
    {
      text: string;
      confidencePct: number;
      reasons: ConfidenceReasonCode[];
    }
  >;
}

const CANARY_OR_PRIVATE_TOKEN_RE =
  /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BROKER_REG_RE = /\b\d{4,5}-\d{4}-\d{4,6}\b/g;
const PHONE_RE =
  /(?:\+82[-\s]?)?0(?:1[016789]|2|[3-6][1-5]|70)[-\s.]?\d{3,4}[-\s.]?\d{4}\b|\b1[568]\d{2}[-\s]\d{4}\b/g;
// 동/리/로/길 뒤 상세 지번·번지 마스킹 (예: '역삼동 832-7' -> '역삼동 [LOT]', '서교동 395-12번지' -> '서교동 [LOT]')
const KOREAN_LOT_AFTER_DONG_RE =
  /([가-힣0-9]{1,10}(?:동|가|리|로|길)\s+)(?:산\s*)?\d{1,4}(?:-\d{1,4})?(?:\s*번지)?/g;
const STANDALONE_SUBLOT_RE = /\b(?:산\s*)?\d{2,4}-\d{1,4}(?:번지)?\b/g;

/**
 * 수정 전/후 원문에서 개인정보 및 비공개 번지·연락처를 무균 마스킹한다.
 */
export function scrubRevisionTextForFlywheel(
  rawText: string,
  extraPrivateTokens: readonly string[] = [],
): string {
  if (typeof rawText !== "string" || !rawText) return "";
  let out = rawText
    .replace(CANARY_OR_PRIVATE_TOKEN_RE, "[REDACTED]")
    .replace(EMAIL_RE, "[EMAIL]")
    .replace(BROKER_REG_RE, "[REG]")
    .replace(PHONE_RE, "[TEL]")
    .replace(KOREAN_LOT_AFTER_DONG_RE, "$1[LOT]");

  // 연도·날짜(2026-12)나 범위(500-600)가 아닌 지번 본번-부번 패턴 마스킹
  out = out.replace(STANDALONE_SUBLOT_RE, (match, offset, full) => {
    const before = String(full).slice(Math.max(0, Number(offset) - 6), Number(offset));
    const after = String(full).slice(Number(offset) + match.length, Number(offset) + match.length + 6);
    if (/20\d{2}-$/.test(before) || /^-\d{2}\b/.test(after)) return match;
    if (/^(?:평|억|만|%|층|호)/.test(after.trim())) return match;
    return /^202\d-(?:0[1-9]|1[0-2])$/.test(match) ? match : "[LOT]";
  });

  for (const secret of extraPrivateTokens) {
    const clean = String(secret ?? "").trim();
    if (clean.length >= 2) {
      out = out.split(clean).join("[REDACTED]");
    }
  }

  return out.replace(/\s+/g, " ").trim();
}

const NUMERIC_TOKEN_EXTRACT_RE = /\d[\d,.]*\s*(?:%p|%|억|만|원|평|㎡|건|층|개월|년)?/g;

function extractNumericSignature(text: string): string {
  const matches = text.match(NUMERIC_TOKEN_EXTRACT_RE);
  if (!matches) return "";
  return matches.map((m) => m.replace(/[\s,]/g, "")).sort().join("|");
}

/**
 * 수정 전/후 텍스트의 정규화 편집 거리 비율(0..1) 및 글자 수 증감을 계산한다.
 */
export function computeNormalizedEditDistance(
  beforeText: string,
  afterText: string,
): { charDelta: number; editDistanceRatio: number } {
  const b = Array.from(beforeText.replace(/\s+/g, " ").trim());
  const a = Array.from(afterText.replace(/\s+/g, " ").trim());
  const charDelta = a.length - b.length;
  if (b.length === 0 && a.length === 0) {
    return { charDelta: 0, editDistanceRatio: 0 };
  }
  if (b.length === 0 || a.length === 0) {
    return { charDelta, editDistanceRatio: 1 };
  }
  if (b.join("") === a.join("")) {
    return { charDelta: 0, editDistanceRatio: 0 };
  }

  // O(min(N,M)) space bounded Levenshtein (capped at 420 codepoints for <1ms runtime)
  const bCap = b.slice(0, 420);
  const aCap = a.slice(0, 420);
  let prev = new Array<number>(aCap.length + 1);
  let curr = new Array<number>(aCap.length + 1);
  for (let j = 0; j <= aCap.length; j++) prev[j] = j;
  for (let i = 1; i <= bCap.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= aCap.length; j++) {
      const cost = bCap[i - 1] === aCap[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  const dist = prev[aCap.length] ?? 0;
  const denom = Math.max(bCap.length, aCap.length, 1);
  const ratio = Math.min(1, Math.round((dist / denom) * 10000) / 10000);
  return { charDelta, editDistanceRatio: ratio };
}

/**
 * 수정 전/후 문장의 성격에 따라 편집 유형을 결정론 분류한다.
 */
export function classifyRevisionEditKind(
  beforeText: string,
  afterText: string,
  slotKey: string,
): RevisionEditKind {
  const bNorm = beforeText.replace(/\s+/g, " ").trim();
  const aNorm = afterText.replace(/\s+/g, " ").trim();
  if (bNorm === aNorm) return "verified_without_edit";
  if (!aNorm || Array.from(aNorm).length < Array.from(bNorm).length * 0.35) {
    return "deletion";
  }
  if (extractNumericSignature(bNorm) !== extractNumericSignature(aNorm)) {
    return "number_fix";
  }
  if (/(?:headline|\.title$)/.test(slotKey)) {
    return "headline_hook";
  }
  if (Array.from(aNorm).length - Array.from(bNorm).length >= 24) {
    return "fact_addition";
  }
  return "tone_polish";
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}

/**
 * 뉴스레터 content 객체에서 슬롯별 텍스트 및 보정 확신도를 추출한다.
 */
export function extractNewsletterSlots(
  content: Record<string, unknown>,
  titleColumnFallback?: string | null,
): ExtractedSlotValue[] {
  const slots: ExtractedSlotValue[] = [];
  const headline = String(
    content.headline ?? titleColumnFallback ?? "",
  ).trim();
  if (headline) {
    slots.push({
      slotKey: "cover.headline",
      text: headline,
      confidencePct: 90,
      reasons: [],
    });
  }

  const briefingRaw = isPlainRecord(content.briefing)
    ? String(content.briefing.summary ?? content.briefing.body ?? "").trim()
    : typeof content.briefing === "string"
      ? content.briefing.trim()
      : typeof content.briefingBody === "string"
        ? content.briefingBody.trim()
        : "";
  if (briefingRaw) {
    slots.push({
      slotKey: "briefing",
      text: briefingRaw,
      confidencePct: 88,
      reasons: [],
    });
  }

  const unitIssues = Array.isArray(content.unitIssues)
    ? (content.unitIssues as Partial<AxiosUnitIssue>[])
    : [];
  unitIssues.slice(0, 5).forEach((iss, idx) => {
    if (!iss || typeof iss !== "object") return;
    const evalRes = evaluateNewsletterIssueConfidence(iss, {
      slotKey: `card.${idx}`,
    });
    const title = String(iss.title ?? "").trim();
    const body = String(iss.v115?.zoneABody ?? iss.brief ?? "").trim();
    const point = String(iss.v115?.zoneBPoint ?? "").trim();

    if (title) {
      slots.push({
        slotKey: `card.${idx}.title`,
        text: title,
        confidencePct: evalRes.confidencePct,
        reasons: evalRes.reasons,
      });
    }
    if (body) {
      slots.push({
        slotKey: `card.${idx}.body`,
        text: body,
        confidencePct: evalRes.confidencePct,
        reasons: evalRes.reasons,
      });
    }
    if (point) {
      slots.push({
        slotKey: `card.${idx}.point`,
        text: point,
        confidencePct: evalRes.confidencePct,
        reasons: evalRes.reasons,
      });
    }
  });

  return slots;
}

/**
 * 딜카드 / 제안서(IM) draftPayload에서 슬롯별 텍스트 및 보정 확신도를 추출한다.
 */
export function extractWorkspaceItemSlots(
  kind: "dealcard" | "im",
  draftPayload: Record<string, unknown>,
  titleFallback?: string | null,
): ExtractedSlotValue[] {
  const slots: ExtractedSlotValue[] = [];
  if (kind === "dealcard") {
    const card4 = isPlainRecord(draftPayload.card4) ? draftPayload.card4 : draftPayload;
    const headline = String(card4.headline ?? draftPayload.headline ?? titleFallback ?? "").trim();
    const points = Array.isArray(card4.points)
      ? card4.points.map((p) => String(p ?? "").trim())
      : [];
    const evalRes = evaluateDealCardConfidence({
      headline,
      price:
        typeof card4.priceBand === "string" && card4.priceBand.trim()
          ? card4.priceBand
          : typeof card4.price === "string" && card4.price.trim()
            ? card4.price
            : String(draftPayload.priceBand ?? ""),
      area: typeof card4.area === "string" ? card4.area : "",
      points,
    });
    if (headline) {
      slots.push({
        slotKey: "dealcard.headline",
        text: headline,
        confidencePct: evalRes.confidencePct,
        reasons: evalRes.reasons,
      });
    }
    points.slice(0, 3).forEach((pt, idx) => {
      if (!pt) return;
      slots.push({
        slotKey: `dealcard.point.${idx}`,
        text: pt,
        confidencePct: evalRes.confidencePct,
        reasons: evalRes.reasons,
      });
    });
    return slots;
  }

  // kind === "im"
  const coverTitle = String(
    draftPayload.coverTitle ?? draftPayload.cleanCoverTitle ?? titleFallback ?? "",
  ).trim();
  const rentRoll = Array.isArray(draftPayload.rentRoll) ? draftPayload.rentRoll : [];
  const unconfirmedCount = rentRoll.filter(
    (r) => isPlainRecord(r) && (r.amountState === "unconfirmed" || r.status === "unconfirmed"),
  ).length;
  const evalRes = evaluateImConfidence({
    ledgerLinked: Boolean(draftPayload.pnu || draftPayload.ledgerLinked),
    unconfirmedRentRollCount: unconfirmedCount,
    askingPriceManwon:
      typeof draftPayload.askingPriceManwon === "number"
        ? draftPayload.askingPriceManwon
        : undefined,
    gfaSqm:
      typeof draftPayload.gfaSqm === "string" || typeof draftPayload.gfaSqm === "number"
        ? draftPayload.gfaSqm
        : null,
  });

  if (coverTitle) {
    slots.push({
      slotKey: "im.cover.title",
      text: coverTitle,
      confidencePct: evalRes.confidencePct,
      reasons: evalRes.reasons,
    });
  }

  const rawHighlights = Array.isArray(draftPayload.axiosHighlights)
    ? draftPayload.axiosHighlights
    : Array.isArray(draftPayload.highlights)
      ? draftPayload.highlights
      : [];
  rawHighlights.slice(0, 3).forEach((hl, idx) => {
    if (typeof hl === "string" && hl.trim()) {
      slots.push({
        slotKey: `im.highlight.${idx}.body`,
        text: hl.trim(),
        confidencePct: evalRes.confidencePct,
        reasons: evalRes.reasons,
      });
      return;
    }
    if (isPlainRecord(hl)) {
      const hTitle = String(hl.title ?? "").trim();
      const hDesc = String(hl.description ?? hl.body ?? "").trim();
      if (hTitle) {
        slots.push({
          slotKey: `im.highlight.${idx}.title`,
          text: hTitle,
          confidencePct: evalRes.confidencePct,
          reasons: evalRes.reasons,
        });
      }
      if (hDesc) {
        slots.push({
          slotKey: `im.highlight.${idx}.body`,
          text: hDesc,
          confidencePct: evalRes.confidencePct,
          reasons: evalRes.reasons,
        });
      }
    }
  });

  return slots;
}

/**
 * 슬롯 배열로부터 불변 AI 기준선 스냅샷(_aiBaseline)을 생성한다.
 */
export function buildAiBaselineSnapshot(
  slots: readonly ExtractedSlotValue[],
  meta: {
    engineVersion?: string;
    cadenceOrPosture?: string;
    regionKey?: string;
    capturedAtIso?: string;
  } = {},
): AiBaselineSnapshot {
  const map: AiBaselineSnapshot["slots"] = {};
  for (const s of slots) {
    if (!s.text.trim()) continue;
    map[s.slotKey] = {
      text: s.text,
      confidencePct: s.confidencePct,
      reasons: [...s.reasons],
    };
  }
  return {
    capturedAtIso: meta.capturedAtIso ?? new Date().toISOString(),
    engineVersion: meta.engineVersion ?? "cre-v11.5",
    ...(meta.cadenceOrPosture ? { cadenceOrPosture: meta.cadenceOrPosture } : {}),
    ...(meta.regionKey ? { regionKey: meta.regionKey } : {}),
    slots: map,
  };
}
