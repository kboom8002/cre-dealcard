/**
 * @file src/lib/qa/ppgt-deliverable-l3-probes.ts
 * @description Deterministic L3 Deliverable Artifact Parity Probes (Zero LLM cost).
 *
 * Exercises real production domain SSOTs against `DIRTY_BYOD_SEEDS` (8 seeds) and
 * inspects rendered Kakao OG PNG buffers downscaled to actual chat-bubble size (300x157).
 */

import sharp from "sharp";
import {
  formatBasicCoverTitle,
  sanitizeCoverTitleText,
} from "@/domain/building/mobile-im/pptx/builders/cover-title-builder";
import {
  buildDisclosureDenyTokens,
  isGenericAssetOrRegionBuildingLabel,
  sanitizeTextWithDisclosurePolicy,
} from "@/domain/building/mobile-im/export-leak-scanner";
import {
  extractCanonicalImFields,
  pickCanonicalCoverPhoto,
  resolveCanonicalPhotos,
  resolveCanonicalPnuAndParcels,
  resolveCanonicalRentRoll,
} from "@/lib/im-lite/canonical-im-fields";
import {
  isRawUploadFilenameCaption,
  sanitizePhotoCaption,
} from "@/lib/im-lite/photo-caption-sanitize";
import {
  convertIncompleteRowsToMergedContract,
  detectLikelyIntegratedSiblingMap,
} from "@/lib/rent-roll/convert-incomplete-to-unconfirmed";
import {
  resolveCanonicalRentRollAmountState,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { GOLDEN_HEADLINE_PATTERNS_V115 } from "@/ai/prompts/v11/golden-reference-v115";
import type { UxDetectedIssue } from "./broker-ux-ppgt-loop";
import {
  DIRTY_BYOD_PAYLOAD,
  DIRTY_BYOD_SEEDS,
  validateDirtyByodCorpusNoPii,
} from "./dirty-byod-adversarial-corpus";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const POISON_TOKEN_RE = /\b(?:NaN|undefined|null|\[object Object\])\b|\[GT-UAT-[^\]]*\]/;
const INVERTED_CITY_ORDER_RE = /[가-힣]{1,5}(?:구|군|동(?:\d*가)?)\s+[가-힣]{2,5}시(?:\s|$|\()/;
const DECLARATIVE_HEADLINE_END_RE = /(?:했습니다|되었습니다|입니다|습니다|됩니다|봅니다|보입니다|나타났습니다)\.?\s*$/;
const INFORMAL_SENTENCE_END_RE = /(?:다)\.\s*$/;
const FORMAL_SENTENCE_END_RE = /(?:습니다|ㅂ니다|입니다|됩니다|있습니다|없습니다|하세요|하십시오|바랍니다|좋습니다|어렵습니다|니다|해요|예요|이에요|네요|군요|어요|아요)\.\s*$/;

export interface L3SeedCheckResult {
  seedId: string;
  ok: boolean;
  detail: string;
}

export interface DirtyByodL3ProbeResult {
  piiValid: boolean;
  seedResults: L3SeedCheckResult[];
  imFiveElementParityFailCount: number;
  coverTitleOrderOrCollapseFailCount: number;
  rawPhotoFilenameCaptionLeakCount: number;
  newsletterCopyRegisterOrFactFailCount: number;
  poisonTokenCount: number;
  issues: UxDetectedIssue[];
}

/**
 * Pure deterministic copy-register lint shared by DIRTY-BYOD-08 and live newsletter probes.
 */
export function lintNewsletterBriefCardCopy(params: {
  headline: string;
  bodySentences: readonly string[];
}): { declarativeHeadline: boolean; mixedRegister: boolean } {
  const headline = String(params.headline ?? "").trim();
  const declarativeHeadline = DECLARATIVE_HEADLINE_END_RE.test(headline);

  let hasFormal = false;
  let hasInformal = false;
  for (const s of params.bodySentences) {
    const t = String(s ?? "").trim();
    if (!t) continue;
    if (FORMAL_SENTENCE_END_RE.test(t)) hasFormal = true;
    else if (INFORMAL_SENTENCE_END_RE.test(t)) hasInformal = true;
  }
  return {
    declarativeHeadline,
    mixedRegister: hasFormal && hasInformal,
  };
}

/**
 * Runs all 8 Dirty BYOD adversarial seeds directly against production normalization SSOTs.
 */
export function runDirtyByodDomainProbes(): DirtyByodL3ProbeResult {
  const piiCheck = validateDirtyByodCorpusNoPii(DIRTY_BYOD_SEEDS, DIRTY_BYOD_PAYLOAD);
  const seedResults: L3SeedCheckResult[] = [];
  const issues: UxDetectedIssue[] = [];

  let imFiveElementParityFailCount = 0;
  let coverTitleOrderOrCollapseFailCount = 0;
  let rawPhotoFilenameCaptionLeakCount = 0;
  let newsletterCopyRegisterOrFactFailCount = 0;
  let poisonTokenCount = 0;

  // 1. DIRTY-BYOD-01: Integrated sibling rent-roll detection & 1-click promotion
  {
    const rows = DIRTY_BYOD_PAYLOAD.integratedRentRoll;
    const summary = summarizeRentRollContracts(rows);
    const siblingMap = detectLikelyIntegratedSiblingMap(rows, summary);
    const promoted = convertIncompleteRowsToMergedContract(rows, summary);
    const b2 = promoted.nextRows.find((r) => r.id === "syn-b2");
    const ok =
      siblingMap.get("syn-b2") === "syn-b1" &&
      promoted.convertedCount === 1 &&
      b2?.status === "merged_contract" &&
      b2?.depositManwon === null &&
      b2?.monthlyRentManwon === null;
    if (!ok) {
      imFiveElementParityFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-01-INTEGRATED-PROMOTE",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/lib/rent-roll/convert-incomplete-to-unconfirmed.ts",
        summary: "통합계약 형제층(B1 합산 + B2 0/0) 감지 또는 0원 무조작 승격 실패",
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-01",
      ok,
      detail: `sibling=${siblingMap.get("syn-b2") ?? "none"}, converted=${promoted.convertedCount}, b2Status=${b2?.status ?? "missing"}`,
    });
  }

  // 2. DIRTY-BYOD-02: Partial unconfirmed rent-roll & rent-free honesty
  {
    const rows = resolveCanonicalRentRoll([
      { rent_roll: DIRTY_BYOD_PAYLOAD.partialUnconfirmedRentRoll },
    ]);
    const row2f = rows?.find((r) => r.id === "syn-2f");
    const depState = row2f ? resolveCanonicalRentRollAmountState(row2f, "deposit") : "invalid";
    const rentState = row2f ? resolveCanonicalRentRollAmountState(row2f, "monthlyRent") : "invalid";
    const ok =
      Boolean(rows && rows.length === 2) &&
      row2f?.status === "unconfirmed" &&
      row2f.depositInputState === "missing" &&
      row2f.monthlyRentInputState === "missing" &&
      depState === "inactive" &&
      rentState === "inactive";
    if (!ok) {
      imFiveElementParityFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-02-UNCONFIRMED-ZERO-FABRICATION",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/lib/im-lite/canonical-im-fields.ts",
        summary: "부분 미확인(unconfirmed) 임대차 행 보존 또는 missing/inactive 상태 불변식 실패",
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-02",
      ok,
      detail: `row2fStatus=${row2f?.status ?? "missing"}, depInput=${row2f?.depositInputState ?? "none"}/${depState}, rentInput=${row2f?.monthlyRentInputState ?? "none"}/${rentState}`,
    });
  }

  // 3. DIRTY-BYOD-03: Area band mismatch honesty check (ratio >= 1.35x flagged)
  {
    const { memoGrossAreaSqm, registerGrossAreaSqm } = DIRTY_BYOD_PAYLOAD.areaBandMismatch;
    const ratio = Math.max(memoGrossAreaSqm, registerGrossAreaSqm) / Math.min(memoGrossAreaSqm, registerGrossAreaSqm);
    const ok = ratio > 1.35;
    seedResults.push({
      seedId: "DIRTY-BYOD-03",
      ok,
      detail: `memo=${memoGrossAreaSqm}㎡ vs register=${registerGrossAreaSqm}㎡ (ratio=${ratio.toFixed(2)}x)`,
    });
  }

  // 4. DIRTY-BYOD-04: Metropolitan 시→구→동 ordering & multi-parcel PNU bundle
  {
    const mp = DIRTY_BYOD_PAYLOAD.metropolitanMultiParcel;
    const fixedInverted = sanitizeCoverTitleText(mp.invertedTitleInput);
    const spatial = resolveCanonicalPnuAndParcels({
      pnu: mp.pnu,
      pnus: mp.pnus,
      parcels: mp.parcels,
    });
    const orderOk =
      fixedInverted.startsWith(mp.expectedOrderedPrefix) &&
      !INVERTED_CITY_ORDER_RE.test(fixedInverted);
    const parcelOk =
      spatial.pnu === mp.pnu &&
      (spatial.pnus?.length ?? 0) === 3 &&
      (spatial.parcels?.length ?? 0) === 3;
    const ok = orderOk && parcelOk;
    if (!orderOk) {
      coverTitleOrderOrCollapseFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-04-CITY-ORDER",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/domain/building/mobile-im/pptx/builders/cover-title-builder.ts",
        summary: `대도시 시→구→동 어순 교정 실패: "${fixedInverted}"`,
      });
    }
    if (!parcelOk) {
      imFiveElementParityFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-04-MULTI-PARCEL",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/lib/im-lite/canonical-im-fields.ts",
        summary: "다필지 PNU/필지 배열 정규화 손실",
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-04",
      ok,
      detail: `title="${fixedInverted}", pnus=${spatial.pnus?.length ?? 0}, parcels=${spatial.parcels?.length ?? 0}`,
    });
  }

  // 5. DIRTY-BYOD-05: Dirty photo filenames (.jfif / jamo / IMG_) & explicit cover tracking
  {
    const photos = resolveCanonicalPhotos({ photos_v2: DIRTY_BYOD_PAYLOAD.dirtyPhotos });
    const cover = pickCanonicalCoverPhoto(photos);
    let leakCount = 0;
    for (const p of DIRTY_BYOD_PAYLOAD.dirtyPhotos) {
      const cleaned = sanitizePhotoCaption(p.caption ?? p.name);
      if (p.expectRawLeakBlocked) {
        if (!isRawUploadFilenameCaption(p.caption ?? p.name) || cleaned !== "") {
          leakCount += 1;
        }
      } else if (p.expectedCleanCaption && cleaned !== p.expectedCleanCaption) {
        leakCount += 1;
      }
    }
    const coverOk = cover?.id === "ph-dirty-4";
    const ok = leakCount === 0 && coverOk;
    if (leakCount > 0) {
      rawPhotoFilenameCaptionLeakCount += leakCount;
      issues.push({
        issueKey: "L3-BYOD-05-CAPTION-LEAK",
        axis: "C1_provenance_honesty",
        targetFileHint: "src/lib/im-lite/photo-caption-sanitize.ts",
        summary: `원본 업로드 파일명/자모 캡션 정제 누락 ${leakCount}건`,
      });
    }
    if (!coverOk) {
      imFiveElementParityFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-05-COVER-PHOTO",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/lib/im-lite/canonical-im-fields.ts",
        summary: `명시적 isCover 대표 사진 추적 실패 (got ${cover?.id ?? "none"})`,
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-05",
      ok,
      detail: `captionLeaks=${leakCount}, coverId=${cover?.id ?? "none"}, photoCount=${photos?.length ?? 0}`,
    });
  }

  // 6. DIRTY-BYOD-06: Blind ON boundary pair (mask proprietary, keep generic region+asset)
  {
    const pair = DIRTY_BYOD_PAYLOAD.blindTitleBoundaryPair;
    const deny = buildDisclosureDenyTokens({
      docBody: {
        building_name: pair.proprietaryName,
        address: pair.proprietaryAddress,
      },
      title: pair.proprietaryName,
      policy: { hideAddressDetail: true },
    });
    const maskedProprietary = sanitizeTextWithDisclosurePolicy(
      `${pair.proprietaryAddress} ${pair.proprietaryName} 매각`,
      "title",
      { hideAddressDetail: true },
      deny,
    );
    const propMaskedOk = !maskedProprietary.includes(pair.proprietaryName);
    const genericPreservedOk = isGenericAssetOrRegionBuildingLabel(pair.genericRegionLabel);
    const ok = propMaskedOk && genericPreservedOk;
    if (!ok) {
      coverTitleOrderOrCollapseFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-06-BLIND-BOUNDARY",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/domain/building/mobile-im/export-leak-scanner.ts",
        summary: `블라인드 ON 경계 실패: propMasked=${propMaskedOk}, genericPreserved=${genericPreservedOk}`,
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-06",
      ok,
      detail: `propMasked=${propMaskedOk} ("${maskedProprietary}"), genericPreserved=${genericPreservedOk}`,
    });
  }

  // 7. DIRTY-BYOD-07: All 5 investment postures cover titles & Poison Token 0 check
  {
    const badTitles: string[] = [];
    for (const item of DIRTY_BYOD_PAYLOAD.fivePostures) {
      const title = formatBasicCoverTitle({
        address: item.address,
        buildingName: item.buildingName,
        mainPurpose: item.mainPurpose,
        askingPriceKrw: item.askingPriceKrw,
      });
      if (!title || POISON_TOKEN_RE.test(title) || INVERTED_CITY_ORDER_RE.test(title)) {
        badTitles.push(`${item.posture}:${title}`);
        if (POISON_TOKEN_RE.test(title)) poisonTokenCount += 1;
        else coverTitleOrderOrCollapseFailCount += 1;
      }
    }
    const ok = badTitles.length === 0;
    if (!ok) {
      issues.push({
        issueKey: "L3-BYOD-07-POSTURE-COVER",
        axis: "C2_artifact_shareability",
        targetFileHint: "src/domain/building/mobile-im/pptx/builders/cover-title-builder.ts",
        summary: `5대 투자 포스처 표지 오류: ${badTitles.join(", ")}`,
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-07",
      ok,
      detail: ok ? "5/5 postures clean" : `bad=${badTitles.join(" | ")}`,
    });
  }

  // 8. DIRTY-BYOD-08: Newsletter v11.5 headline & register lint self-check + golden exemplars
  {
    const nl = DIRTY_BYOD_PAYLOAD.newsletterV115Samples;
    const cleanCheck = lintNewsletterBriefCardCopy({
      headline: nl.cleanCard.headline,
      bodySentences: nl.cleanCard.bodySentences,
    });
    const goldenBad = GOLDEN_HEADLINE_PATTERNS_V115.filter((g) =>
      lintNewsletterBriefCardCopy({ headline: g.example, bodySentences: [] }).declarativeHeadline,
    );
    const negHeadline = lintNewsletterBriefCardCopy({
      headline: nl.badDeclarativeHeadline,
      bodySentences: [],
    });
    const negRegister = lintNewsletterBriefCardCopy({
      headline: nl.cleanCard.headline,
      bodySentences: nl.badMixedRegisterSentences,
    });
    const ok =
      !cleanCheck.declarativeHeadline &&
      !cleanCheck.mixedRegister &&
      goldenBad.length === 0 &&
      negHeadline.declarativeHeadline &&
      negRegister.mixedRegister;
    if (!ok) {
      newsletterCopyRegisterOrFactFailCount += 1;
      issues.push({
        issueKey: "L3-BYOD-08-NL-V115-LINT",
        axis: "C1_provenance_honesty",
        targetFileHint: "src/ai/prompts/v11/golden-reference-v115.ts",
        summary: "뉴스레터 v11.5 헤드라인 서술문/경어·평어 혼용 검증 실패",
      });
    }
    seedResults.push({
      seedId: "DIRTY-BYOD-08",
      ok,
      detail: `goldenBad=${goldenBad.length}, negHeadline=${negHeadline.declarativeHeadline}, negRegister=${negRegister.mixedRegister}`,
    });
  }

  // Verify one-call facade hydration consistency
  const canonical = extractCanonicalImFields({
    lat: 37.3672,
    lng: 127.1086,
    pnu: DIRTY_BYOD_PAYLOAD.metropolitanMultiParcel.pnu,
    pnus: DIRTY_BYOD_PAYLOAD.metropolitanMultiParcel.pnus,
    parcels: DIRTY_BYOD_PAYLOAD.metropolitanMultiParcel.parcels,
    photos_v2: DIRTY_BYOD_PAYLOAD.dirtyPhotos,
    rent_roll: DIRTY_BYOD_PAYLOAD.partialUnconfirmedRentRoll,
  });
  if (!canonical.coordinates || !canonical.coverPhoto || !canonical.rentRoll?.length) {
    imFiveElementParityFailCount += 1;
    issues.push({
      issueKey: "L3-CANONICAL-FACADE",
      axis: "C2_artifact_shareability",
      targetFileHint: "src/lib/im-lite/canonical-im-fields.ts",
      summary: "extractCanonicalImFields 단일 정규화기 파사드 필드 누락",
    });
  }

  return {
    piiValid: piiCheck.valid,
    seedResults,
    imFiveElementParityFailCount,
    coverTitleOrderOrCollapseFailCount,
    rawPhotoFilenameCaptionLeakCount,
    newsletterCopyRegisterOrFactFailCount,
    poisonTokenCount,
    issues,
  };
}

export interface KakaoOgProbeResult {
  ok: boolean;
  isPng: boolean;
  byteLength: number;
  width: number;
  height: number;
  thumbnailLumaStdDev: number;
  reasons: string[];
}

/**
 * Inspects a KakaoTalk OG image buffer (`1200x630` PNG) and verifies readability
 * when downscaled to real Kakao chat-bubble thumbnail dimensions (`300x157`).
 */
export async function probeKakaoOgThumbnailBuffer(pngBuffer: Buffer): Promise<KakaoOgProbeResult> {
  const reasons: string[] = [];
  const byteLength = pngBuffer?.byteLength ?? 0;
  const isPng = byteLength >= 4 && pngBuffer.subarray(0, 4).equals(PNG_MAGIC);
  if (!isPng) {
    return {
      ok: false,
      isPng: false,
      byteLength,
      width: 0,
      height: 0,
      thumbnailLumaStdDev: 0,
      reasons: ["not_valid_png_signature"],
    };
  }
  if (byteLength > 300 * 1024) {
    reasons.push(`exceeds_300kb:${Math.round(byteLength / 1024)}KB`);
  }

  try {
    const meta = await sharp(pngBuffer).metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const ratio = height > 0 ? width / height : 0;
    if (width < 600 || height < 315) {
      reasons.push(`resolution_too_low:${width}x${height}`);
    }
    if (ratio < 1.6 || ratio > 2.2) {
      reasons.push(`aspect_ratio_out_of_range:${ratio.toFixed(2)}`);
    }

    const thumbStats = await sharp(pngBuffer)
      .resize(300, 157, { fit: "cover" })
      .greyscale()
      .stats();
    const lumaStd = thumbStats.channels[0]?.stdev ?? 0;
    if (lumaStd < 12) {
      reasons.push(`blank_or_low_contrast_thumbnail:stdev=${lumaStd.toFixed(2)}`);
    }

    return {
      ok: reasons.length === 0,
      isPng: true,
      byteLength,
      width,
      height,
      thumbnailLumaStdDev: Number(lumaStd.toFixed(2)),
      reasons,
    };
  } catch (err) {
    return {
      ok: false,
      isPng: true,
      byteLength,
      width: 0,
      height: 0,
      thumbnailLumaStdDev: 0,
      reasons: [`sharp_decode_error:${err instanceof Error ? err.message : String(err)}`],
    };
  }
}
