/**
 * src/domain/magazine/v11/gates-g07-g10.ts
 *
 * Legal, Statutory Brokerage Act (공인중개사법 제18조의2), Cross-surface Parity & Dispatch Gates G07~G10.
 *  - G07: Rights / copyright / facts-only rewrite & image licence gate
 *  - G08: Brokerage Act mandatory office + property disclosure gate (auto-strip incomplete ads + re-hash)
 *  - G09: Cross-surface (L1 Kakao · Web · Static Email · L3) value/unit/provisional/URL parity
 *  - G10: Fixture isolation in live mode, approval hash lock, consent & opt-out enforcement
 */

import { computeCanonicalSha256 } from "./math-and-slots";
import type {
  AdV115,
  EditionArtifactV115,
  GateEvaluationReport,
  GateFinding,
  GateSeverity,
} from "./types";

const PLACEHOLDER_VALUE_RE = /(미정|미상|추정|확인\s*중|CA\s*확인|협의|별도\s*문의|^[-–—?]+$|\bTBD\b|\bN\/A\b)/i;
const BAND_PRICE_RE = /(원대|억대|~|부터|이상|이하)/;

const REQUIRED_OFFICE_KEYS = [
  "name",
  "address",
  "phone",
  "registration",
  "broker",
] as const;

const REQUIRED_PROPERTY_KEYS = [
  "location",
  "kind",
  "transaction",
  "priceKRW",
] as const;

function isValidHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * 공인중개사법 제18조의2 필수 표시·광고 명시사항 검증.
 * 하나라도 누락·플레이스홀더·구간 추정치("760억 원대", "CA확인")면 위반 사유 목록 반환.
 */
export function getBrokerageActAdViolations(ad: AdV115, nowIso: string): string[] {
  const violations: string[] = [];

  // Validity window check
  const validMs = Date.parse(ad.validUntil);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(validMs) || (Number.isFinite(nowMs) && validMs < nowMs)) {
    violations.push("AD_EXPIRED");
  }

  for (const key of REQUIRED_OFFICE_KEYS) {
    const val = String(ad.office[key] ?? "").trim();
    if (!val || PLACEHOLDER_VALUE_RE.test(val)) {
      violations.push(`OFFICE_${key.toUpperCase()}_MISSING`);
    }
  }

  for (const key of REQUIRED_PROPERTY_KEYS) {
    const val = String(ad.property[key] ?? "").trim();
    if (!val || PLACEHOLDER_VALUE_RE.test(val)) {
      violations.push(`PROPERTY_${key.toUpperCase()}_MISSING`);
    }
  }

  // Confirmed price must be numeric KRW (not "760억 원대" band estimate)
  if (!/^\d+$/.test(ad.property.priceKRW.trim()) || BAND_PRICE_RE.test(ad.property.priceKRW)) {
    violations.push("PROPERTY_PRICE_NOT_CONFIRMED");
  }

  // Area map must contain at least one confirmed positive numeric area
  const areaEntries = Object.entries(ad.property.areaM2 ?? {});
  if (areaEntries.length === 0) {
    violations.push("PROPERTY_AREA_MISSING");
  } else {
    for (const [k, v] of areaEntries) {
      const clean = String(v ?? "").trim();
      if (!clean || PLACEHOLDER_VALUE_RE.test(clean) || !Number.isFinite(Number(clean)) || Number(clean) <= 0) {
        violations.push(`PROPERTY_AREA_${k.toUpperCase()}_INVALID`);
      }
    }
  }

  // Destination link must be a valid URL
  if (!ad.destination || !isValidHttpsUrl(ad.destination)) {
    violations.push("AD_DESTINATION_INVALID");
  }

  // Image rights guard if image attached
  if (ad.imageUrl && ad.imageRights !== "licensed") {
    violations.push("AD_IMAGE_UNLICENSED");
  }

  return violations;
}

/**
 * 불완전한 광고 블록을 자동 제거하고 빈 컨테이너 없이 재승인 해시(`renderHash`)를 산출한다. (T12)
 */
export function stripIncompleteAdsAndReapprove(
  artifact: EditionArtifactV115,
): {
  artifact: EditionArtifactV115;
  removedSnapshotIds: string[];
  violationsByAd: Record<string, string[]>;
} {
  const kept: AdV115[] = [];
  const removedSnapshotIds: string[] = [];
  const violationsByAd: Record<string, string[]> = {};

  for (const ad of artifact.ads) {
    const violations = getBrokerageActAdViolations(ad, artifact.sendAt);
    if (violations.length > 0) {
      removedSnapshotIds.push(ad.snapshotId);
      violationsByAd[ad.snapshotId] = violations;
    } else {
      kept.push(ad);
    }
  }

  const nextDraft = artifact.draft;
  const nextArtifactBase = {
    ...artifact,
    ads: kept,
  };
  const nextRenderHash = computeCanonicalSha256({
    draft: nextDraft,
    packHash: artifact.pack.packHash,
    brokerNote: artifact.brokerNote,
    ads: kept.map((a) => a.snapshotId),
    channel: artifact.channel,
  });

  return {
    artifact: {
      ...nextArtifactBase,
      renderHash: nextRenderHash,
      approvalRef:
        removedSnapshotIds.length > 0
          ? `${artifact.approvalRef}:reapproved-${nextRenderHash.slice(0, 8)}`
          : artifact.approvalRef,
    },
    removedSnapshotIds,
    violationsByAd,
  };
}

export interface G09SurfaceSnapshot {
  /** 렌더된 이메일/웹/카톡 표면의 핵심 텍스트 (선택) */
  renderedHtml?: string;
  /** 기준 표면(웹)에서 추출한 핵심 수치 토큰 목록 */
  expectedNumericTokens?: string[];
  /** CTA 링크 목록 */
  ctaUrls?: string[];
  /** 잠정 데이터가 있는 월 라벨 (예: "11월") */
  provisionalLabels?: string[];
}

/**
 * Evaluate G07~G10 on an EditionArtifactV115.
 */
export function evaluateGatesG07ToG10(
  artifact: EditionArtifactV115,
  surfaceCheck: G09SurfaceSnapshot = {},
): GateEvaluationReport {
  const findings: GateFinding[] = [];
  const cardStatuses: Record<string, GateSeverity> = {};

  // ── G07: Rights / Copyright / Image Licence ──
  const sourceMap = new Map(artifact.pack.sources.map((s) => [s.id, s]));
  for (const s of artifact.pack.sources) {
    if (s.rights === "blocked") {
      findings.push({
        gate: "G07",
        severity: "BLOCK",
        code: "G07_BLOCKED_SOURCE_RIGHTS",
        message: `저작권·사용권 차단 출처(${s.id})가 포함되어 있습니다.`,
        location: `pack.sources.${s.id}`,
      });
    }
  }
  for (const card of artifact.draft.cards) {
    let cardBlocked = false;
    if (card.images) {
      for (const img of card.images) {
        if (img.rights !== "licensed") {
          cardBlocked = true;
          findings.push({
            gate: "G07",
            severity: "BLOCK",
            code: "G07_UNLICENSED_IMAGE",
            message: `허가되지 않은 기사 이미지(${img.url})를 전재할 수 없습니다.`,
            location: `${card.id}.images`,
          });
        }
      }
    }
    const leadFact = artifact.pack.facts.find((f) => f.id === card.leadFactId);
    if (leadFact) {
      for (const sid of leadFact.sourceIds) {
        if (sourceMap.get(sid)?.rights === "blocked") {
          cardBlocked = true;
        }
      }
    }
    cardStatuses[card.id] = cardBlocked ? "BLOCK" : "PASS";
  }

  // ── G08: Brokerage Act statutory disclosure gate ──
  for (const ad of artifact.ads) {
    const violations = getBrokerageActAdViolations(ad, artifact.sendAt);
    if (violations.length > 0) {
      findings.push({
        gate: "G08",
        severity: "BLOCK",
        code: "G08_INCOMPLETE_STATUTORY_AD",
        message: `매물 광고(${ad.snapshotId})에 공인중개사법 제18조의2 필수 명시사항 누락/미확정이 있습니다: ${violations.join(", ")}`,
        location: `ads.${ad.snapshotId}`,
      });
    }
  }

  // ── G09: Cross-surface parity (Web · Email · Kakao · L3) ──
  if (surfaceCheck.renderedHtml !== undefined) {
    const html = surfaceCheck.renderedHtml;
    if (surfaceCheck.expectedNumericTokens) {
      for (const tok of surfaceCheck.expectedNumericTokens) {
        if (tok && !html.includes(tok)) {
          findings.push({
            gate: "G09",
            severity: "BLOCK",
            code: "G09_SURFACE_NUMERIC_DRIFT",
            message: `표면(${artifact.channel})에 기준 수치(${tok})가 누락됐거나 변형됐습니다.`,
            location: artifact.channel,
          });
        }
      }
    }
    if (surfaceCheck.ctaUrls) {
      for (const url of surfaceCheck.ctaUrls) {
        if (!url || !isValidHttpsUrl(url)) {
          findings.push({
            gate: "G09",
            severity: "BLOCK",
            code: "G09_INVALID_CTA_URL",
            message: `유효하지 않거나 빈 CTA 링크("${url}")가 포함됐습니다.`,
            location: artifact.channel,
          });
        }
      }
    }
    if (surfaceCheck.provisionalLabels) {
      for (const lbl of surfaceCheck.provisionalLabels) {
        // Must explicitly retain '잠정' marker in rendered output (T18)
        if (lbl && html.includes(lbl) && !html.includes("잠정")) {
          findings.push({
            gate: "G09",
            severity: "BLOCK",
            code: "G09_PROVISIONAL_SHOWN_AS_FINAL",
            message: `잠정 집계(${lbl})가 표면(${artifact.channel})에서 '잠정' 표시 없이 확정 데이터처럼 노출됐습니다.`,
            location: artifact.channel,
          });
        }
      }
    }
  }

  // ── G10: Fixture isolation, brokerNote approval hash, consent & opt-out ──
  if (
    artifact.targetEnvironment === "production" &&
    (artifact.pack.mode === "fixture" || artifact.pack.id.toLowerCase().includes("fixture"))
  ) {
    findings.push({
      gate: "G10",
      severity: "BLOCK",
      code: "G10_FIXTURE_IN_LIVE",
      message: "fixture 데이터가 운영 발송 환경에 섞여 있습니다.",
      location: "pack.mode",
    });
  }

  if (artifact.brokerNote) {
    const expectedNoteHash = computeCanonicalSha256({
      text: artifact.brokerNote.copy.text,
      approvedBy: artifact.brokerNote.approvedBy,
    });
    if (artifact.brokerNote.approvedHash !== expectedNoteHash) {
      findings.push({
        gate: "G10",
        severity: "BLOCK",
        code: "G10_BROKER_NOTE_TAMPERED",
        message: "승인된 중개사 코멘트가 승인 이후 변경되었습니다. 재승인이 필요합니다.",
        location: "brokerNote.approvedHash",
      });
    }
  }

  if (artifact.channel === "email" || artifact.channel === "kakao") {
    const d = artifact.delivery;
    if (!d) {
      if (artifact.targetEnvironment === "production") {
        findings.push({
          gate: "G10",
          severity: "BLOCK",
          code: "G10_MISSING_DELIVERY_META",
          message: "운영 발송 메타데이터(수신 동의·전송자·수신거부)가 없습니다.",
          location: "delivery",
        });
      }
    } else {
      if (d.unsubscribed || !d.consented) {
        findings.push({
          gate: "G10",
          severity: "BLOCK",
          code: "G10_NO_CONSENT_OR_UNSUBSCRIBED",
          message: "수신 거부했거나 수신 동의가 없는 대상에게는 발송할 수 없습니다.",
          location: "delivery",
        });
      }
      if (!d.sender.trim() || !isValidHttpsUrl(d.optOutUrl)) {
        findings.push({
          gate: "G10",
          severity: "BLOCK",
          code: "G10_MISSING_SENDER_OR_OPTOUT",
          message: "전송자 표기 또는 유효한 수신거부 URL이 누락됐습니다.",
          location: "delivery",
        });
      }
    }
  }

  const blockCount = findings.filter((f) => f.severity === "BLOCK").length;
  const reviewCount = findings.filter((f) => f.severity === "REVIEW").length;
  const status: GateSeverity = blockCount > 0 ? "BLOCK" : reviewCount > 0 ? "REVIEW" : "PASS";

  return {
    status,
    blockCount,
    reviewCount,
    findings,
    cardStatuses,
  };
}
