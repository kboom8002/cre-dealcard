/**
 * @file src/app/api/broker/im-lite/quick-generate/route.ts
 * @description WP-P3-04: Quick-generate API endpoint creating building + v1 IM + Deal Card.
 *
 * Modularized orchestrator delegating pure domain synthesis & bounded IO helpers to
 * `@/lib/im-lite/quick-generate/*`.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('im-lite-quick-generate');
import crypto from 'crypto';
import { requireBroker } from '@/lib/auth-guard';
import { isRealProductionRuntime } from '@/lib/env';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { generateImPointsWithSsotFallback } from '@/domain/building/mobile-im/im-points-generator';
import { healCorruptedRegionLabel } from '@/domain/building/dealcard-publication/banding-engine';
import { type Card4Data } from '@/lib/deal-card/card4-schema';
import { extractSellerContactFromMemo, readSellerContactFromBody } from '@/lib/deal-card/seller-contact';
import {
  extractApplicableNoteRentFreeMonths,
  isOneTimeOrFirstYearRentFreeNote,
} from '@/lib/rent-roll/rent-free-guard';
import { computeRentFreeEffectiveYieldSummary } from '@/lib/rent-roll/summarize-contracts';
import {
  computeRentFreeAdjustedYieldPct,
  hasStaleFinancialHighlight,
  refreshStaleFinancialHighlights,
} from '@/domain/building/mobile-im/highlight-number-parity';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { reconcileAreaAgainstLinkedIm } from '@/lib/deal-card/area-band-reconcile';
import {
  saveQuickImRecord,
  isRealUploadedPhotoUrl as isRealUploadedUrl,
} from '@/lib/im-lite/quick-generate-store';
import { TEST_PARCEL_FIXTURES } from '@/lib/im-lite/test-parcel-fixtures';
import { getWorkspaceItemByAnyId } from '@/lib/workspace/workspace-repository';
import { splitMultiParcelAddress } from '@/lib/external/address-resolver';
import * as aiQuotaGuard from '@/lib/ai-quota-guard';
import { resolveQuickGeneratePostures } from '@/lib/im-lite/quick-generate/posture-normalizer';
import {
  UUID_REGEX,
  deriveBlindSafeRegion,
  sanitizeIncomingPnuAndCoords,
} from '@/lib/im-lite/quick-generate/poison-pnu-guard';
import {
  resolveBrokerProfileAndOffice,
  verifyAndResolveExistingBuildingContext,
} from '@/lib/im-lite/quick-generate/existing-building-resolver';
import {
  normalizeUserSubmittedPhotos,
  offloadLargeInlinePhotosToStorage,
} from '@/lib/im-lite/quick-generate/photo-storage-offload';
import { enrichParcelsAndSpatialContext } from '@/lib/im-lite/quick-generate/parcel-and-spatial-enricher';
import {
  buildMappedFloorLeasesAndVacancy,
  normalizeExpectedRentRollRows,
  resolveEffectiveBuildingSpecs,
  summarizeRentRollTotalsAndFloors,
  synthesizeRentRollFloorAreas,
} from '@/lib/im-lite/quick-generate/floor-area-synthesizer';
import {
  buildInitialCard4AndSizeSignal,
  buildPublicSanitizedCard4,
  buildSsotSummaryAndPptxSections,
  checkUnmaskedLotNumber,
  createBlindIdentifierStripper,
  formatExactEokDisplay,
  mergeExistingCompanionCard4,
  resolveBrokerCopyAndDefaultPoints,
  stripLotNumbersSafe,
} from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import {
  assembleQuickGenerateFullDocBody,
  buildQuickImRecordPayload,
  evaluateQuickGeneratePublishGate,
  handleQuickGeneratePersistException,
  parseQuickGenerateRentRollMetas,
  persistDocumentWorkspaceAndCompanionDealCard,
} from '@/lib/im-lite/quick-generate/document-payload-and-persistence';

export const maxDuration = 120;

const MAX_IDEMPOTENCY_CACHE_SIZE = 200;
const IDEMPOTENCY_CACHE = new Map<string, any>();

const CANARY_TOKEN_RE = /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi;

function collectCanaryTokens(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 6 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    const matches = value.match(CANARY_TOKEN_RE);
    if (matches) {
      for (const m of matches) out.add(m.toUpperCase());
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectCanaryTokens(entry, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'memoText' || k === 'managementName' || k === 'internalCode' || k === 'exactAddress' || k === 'pnu' || k === 'personas') {
        continue;
      }
      collectCanaryTokens(v, out, depth + 1);
    }
  }
}

function findQuickGeneratePhotoFailure(rawBody: Record<string, unknown>): string | null {
  if (rawBody.photoUploadFailed === true || rawBody.uploadFailed === true) {
    return '사진 업로드가 완료되지 않았습니다. 실패한 사진을 제거하거나 다시 올려 주세요.';
  }
  for (const key of ['photos', 'photo_urls', 'photoItems'] as const) {
    const list = rawBody[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item === 'string') {
        if (/^blob:/i.test(item.trim())) {
          return '임시 사진(blob:) 주소는 공개할 수 없습니다. 업로드를 완료해 주세요.';
        }
        continue;
      }
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const st = typeof rec.status === 'string' ? rec.status.toLowerCase() : '';
        if (
          rec.uploadFailed === true ||
          rec.failed === true ||
          st === 'failed' ||
          st === 'error' ||
          st === 'uploading' ||
          st === 'pending'
        ) {
          return '사진 업로드에 실패했거나 완료되지 않은 항목이 있습니다.';
        }
        const url = typeof rec.url === 'string' ? rec.url.trim() : typeof rec.src === 'string' ? rec.src.trim() : '';
        if (/^blob:/i.test(url)) {
          return '임시 사진(blob:) 주소는 공개할 수 없습니다. 업로드를 완료해 주세요.';
        }
      }
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  const userId = auth.user?.id || '';
  if (!userId) {
    return NextResponse.json({ ok: false, error: '인증이 필요합니다.' }, { status: 401 });
  }
  const isAdmin = auth.role === 'admin';

  const idempotencyKey =
    req.headers.get('idempotency-key') || req.headers.get('x-idempotency-key') || null;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '요청 본문이 올바른 JSON 형식이 아닙니다.' }, { status: 400 });
  }

  const rawIdempotencyKey =
    typeof (idempotencyKey || body?.idempotencyKey) === 'string'
      ? String(idempotencyKey || body.idempotencyKey).trim()
      : '';
  const scopedIdempotencyKey = rawIdempotencyKey ? `${userId}:${rawIdempotencyKey}` : '';
  if (scopedIdempotencyKey && IDEMPOTENCY_CACHE.has(scopedIdempotencyKey)) {
    return NextResponse.json(IDEMPOTENCY_CACHE.get(scopedIdempotencyKey), {
      status: 200,
      headers: { 'X-Cache-Lookup': 'HIT' },
    });
  }

  const {
    address,
    askingPriceManwon,
    rentRoll = [],
    expectedRentRoll: rawExpectedRentRoll = [],
    expected_rent_roll: rawExpectedRentRollSnake = [],
    title,
    buildingName,
    pnu: rawPnu,
    lat: rawLat,
    lng: rawLng,
    coordinates: rawCoordinates,
    landAreaSqm,
    handoverNote,
    brokerExtras,
    brokerName,
    brokerageName,
    brokerPhone,
  } = body;

  const { posture, legacyPosture, card4Posture } = resolveQuickGeneratePostures(
    body.posture,
    body.investmentPosture,
  );

  const metaRes = parseQuickGenerateRentRollMetas(body, userId);
  if (!metaRes.ok) return metaRes.response;
  const { resolvedRentRollMeta, resolvedExpectedRentRollMeta } = metaRes;

  if (!address || typeof address !== 'string' || address.trim().length === 0) {
    log.warn({ code: 'MISSING_ADDRESS' }, '[im-lite/quick-generate] 422');
    return NextResponse.json({ error: '주소를 입력해주세요.' }, { status: 422 });
  }

  const priceNum = Number(askingPriceManwon);
  const isExplicitNegotiable =
    priceNum === 0 &&
    (body.priceNegotiable === true ||
      /협의|비공개/.test(String(body.priceBand || body.title || body.buildingName || '')));
  if (isNaN(priceNum) || priceNum < 0 || (priceNum === 0 && !isExplicitNegotiable)) {
    log.warn({ code: 'INVALID_PRICE' }, '[im-lite/quick-generate] 422');
    return NextResponse.json(
      { error: '유효한 매각 희망가를 입력해주세요 (0보다 커야 합니다).' },
      { status: 422 },
    );
  }

  const quickGenQuotaErr = await aiQuotaGuard.enforceBrokerAiQuota(
    req,
    userId,
    'im_quick_generate',
    { perMinute: 20 },
  );
  if (quickGenQuotaErr) return quickGenQuotaErr;

  const cleanAddress = address.trim();
  const knownMatch = !isRealProductionRuntime()
    ? TEST_PARCEL_FIXTURES.find((entry) => entry.match.test(cleanAddress))?.info
    : undefined;

  const shouldPersistDb =
    (process.env.NODE_ENV !== 'test' && !process.env.VITEST) ||
    process.env.DISABLE_MEMORY_STORE === '1' ||
    process.env.REQUIRE_WORKSPACE_ITEMS_TABLE === '1';

  const requestedBuildingId =
    typeof body.buildingId === 'string' && UUID_REGEX.test(body.buildingId) ? body.buildingId : null;
  const rawLegacyCandidate =
    typeof body.legacyBuildingId === 'string' && body.legacyBuildingId.trim()
      ? body.legacyBuildingId.trim()
      : typeof body.buildingId === 'string' && body.buildingId.trim()
        ? body.buildingId.trim()
        : '';
  const legacyBuildingId =
    rawLegacyCandidate &&
    !UUID_REGEX.test(rawLegacyCandidate) &&
    !['bld-01', 'bld-02', 'bld-03', 'im-doc-01', 'im-doc-02', 'im-doc-03'].includes(rawLegacyCandidate)
      ? rawLegacyCandidate
      : null;
  const isExplicitDuplicate =
    Boolean(body.isClone || body.isDuplicate || body.duplicate || body.forceNewBuilding) ||
    (typeof rawLegacyCandidate === 'string' && /^bld-dup-/i.test(rawLegacyCandidate));

  const { sanitizedRawPnu, sanitizedRawCoords } = sanitizeIncomingPnuAndCoords({
    cleanAddress,
    rawPnu,
    rawCoordinates,
    rawLat,
    rawLng,
  });

  const existingResolution = await verifyAndResolveExistingBuildingContext({
    requestedBuildingId,
    legacyBuildingId,
    isExplicitDuplicate,
    shouldPersistDb,
    userId,
    isAdmin,
    cleanAddress,
    sanitizedRawPnu,
    sanitizedRawCoords,
    knownMatch,
  });
  if (!existingResolution.ok) return existingResolution.response;

  const {
    resolvedExistingBuildingId,
    existingOwnerId,
    existingPnu,
    existingAllPnus,
    existingCoords,
    existingRoadAddress,
    existingJibunAddress,
    existingEnrichment,
    existingSsot,
    existingRealPhotos,
    existingFloorLeases,
  } = existingResolution.state;
  let { preLookupSupabase, preResolvedDealCardWs } = existingResolution.state;

  const buildingId = resolvedExistingBuildingId || crypto.randomUUID();
  const documentId = crypto.randomUUID();

  if (!resolvedExistingBuildingId) {
    let enforceFeatureQuotaFn: typeof aiQuotaGuard.enforceFeatureQuota | undefined;
    try {
      enforceFeatureQuotaFn = aiQuotaGuard.enforceFeatureQuota;
    } catch {
      enforceFeatureQuotaFn = undefined;
    }
    if (typeof enforceFeatureQuotaFn === 'function') {
      const featureQuotaErr = await enforceFeatureQuotaFn(userId, 'im_generation');
      if (featureQuotaErr) return featureQuotaErr;
    }
  }

  let linkedDealCardLookupFailed = false;
  const explicitLinkedTargetId = resolvedExistingBuildingId || requestedBuildingId || legacyBuildingId;
  if (explicitLinkedTargetId && !preResolvedDealCardWs) {
    try {
      if (!preLookupSupabase) {
        const { createServiceClient } = await import('@/lib/supabase/service');
        preLookupSupabase = createServiceClient();
      }
      if (preLookupSupabase && typeof preLookupSupabase.from === 'function') {
        const ownerScope = isAdmin ? undefined : existingOwnerId || userId;
        try {
          preResolvedDealCardWs =
            (await getWorkspaceItemByAnyId(preLookupSupabase, explicitLinkedTargetId, 'dealcard', ownerScope)) ||
            (legacyBuildingId && legacyBuildingId !== explicitLinkedTargetId
              ? await getWorkspaceItemByAnyId(preLookupSupabase, legacyBuildingId, 'dealcard', ownerScope)
              : null);
        } catch {
          linkedDealCardLookupFailed = true;
        }
      }
    } catch {
      linkedDealCardLookupFailed = true;
    }
  }

  const {
    primaryAddress: cleanPrimaryAddr,
    secondaryLots: parsedSecondaryLots,
    hasExplicitMultiLotHint,
  } = splitMultiParcelAddress(cleanAddress);
  const derivedRegion = deriveBlindSafeRegion(cleanPrimaryAddr);

  const { safeRentRoll, totalDepositManwon, totalMonthlyRentManwon, totalMaintManwon, maxFloorAbove, maxFloorBelow } =
    summarizeRentRollTotalsAndFloors(rentRoll);

  const specs = resolveEffectiveBuildingSpecs({
    body,
    knownMatch,
    existingEnrichment,
    existingSsot,
    maxFloorAbove,
    maxFloorBelow,
  });
  const {
    effectiveFloorsAbove,
    effectiveFloorsBelow,
    effectiveGfaSqm,
    totalFloorsCount,
    perFloorAreaSqm,
    rawBcrPct,
    rawFarPct,
    parkingSpaces,
    elevators,
    rawOfficialLandPrice,
    officialLandPriceWonSqm,
  } = specs;
  let { effectiveZoning, effectiveCompletionDate, bcrPct, farPct } = specs;

  const earlyDcDraft = (preResolvedDealCardWs?.draftPayload as Record<string, unknown> | null) ?? null;
  const linkedMemoText =
    [
      (body as Record<string, unknown>)?.memoText,
      (body as Record<string, unknown>)?.label,
      earlyDcDraft?.memoText,
      earlyDcDraft?.memo,
      earlyDcDraft?.rawMemo,
      earlyDcDraft?.pairedMemoText,
    ]
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .find(Boolean) || '';

  const fallbackImTitle = (() => {
    const p = String(posture || '').trim().toLowerCase();
    if (p === 'development') {
      const hasSt = /역세권|초역세권|역\s*도보/.test(linkedMemoText);
      const hasCr = /코너|각지/.test(linkedMemoText);
      if (hasSt && hasCr) return `${derivedRegion} 역세권 코너 신축부지`;
      if (hasCr) return `${derivedRegion} 코너 신축부지`;
      if (hasSt) return `${derivedRegion} 역세권 신축부지`;
      return `${derivedRegion} 신축부지`;
    }
    if (p === 'owner_occupied' || p === 'owner_occupier') {
      return `${derivedRegion} 단독 사옥 빌딩`;
    }
    return `${derivedRegion} 근생빌딩`;
  })();
  const resolvedTitle =
    (typeof title === 'string' && title.trim()) ||
    (typeof buildingName === 'string' && buildingName.trim()) ||
    fallbackImTitle;
  const effectiveMonthlyRentManwon = totalMonthlyRentManwon > 0 ? totalMonthlyRentManwon : 0;
  const effectiveDepositManwon = totalDepositManwon > 0 ? totalDepositManwon : 0;

  const memoParkingFallback = (() => {
    const pm = linkedMemoText.match(/주차\s*(?:[:：]?\s*)?(?:약\s*)?(?:자주식\s*|기계식\s*)?(\d{1,3})\s*대/);
    return pm ? Number(pm[1]) : 0;
  })();
  const effectiveParkingSpaces = parkingSpaces > 0 ? parkingSpaces : memoParkingFallback;
  const effectiveHandoverNote =
    (typeof handoverNote === 'string' && handoverNote.trim().replace(/전\s+층/g, '전층')) ||
    (/잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(linkedMemoText)
      ? '잔금 시 전층 명도'
      : /전\s*층\s*명도\s*완료/.test(linkedMemoText)
        ? '전층 명도 완료'
        : handoverNote);

  const {
    parsedExtras,
    closingLine,
    defaultPoints,
    memoStationName,
    memoStationWalkMin,
  } = resolveBrokerCopyAndDefaultPoints({
    body,
    posture,
    linkedMemoText,
    brokerExtras,
    existingSsot,
    safeRentRoll,
    derivedRegion,
    totalMonthlyRentManwon,
    effectiveMonthlyRentManwon,
    effectiveDepositManwon,
    effectiveLandSqm: specs.effectiveLandSqm,
    effectiveGfaSqm,
    effectiveFloorsAbove,
    effectiveFloorsBelow,
    parkingSpaces: effectiveParkingSpaces,
    handoverNote: effectiveHandoverNote,
    priceNum,
  });

  const { dbBrokerProfile, resolvedDisplayNameVal, brokerOfficeObj } =
    await resolveBrokerProfileAndOffice({
      authUserId: auth.user?.id,
      body,
      brokerName,
      brokerageName,
      brokerPhone,
    });

  const userSubmittedPhotos = normalizeUserSubmittedPhotos(body.photos, {
    checkRealUploadedUrl: isRealUploadedUrl,
  });
  let defaultPhotos =
    userSubmittedPhotos.length > 0 ? userSubmittedPhotos : existingRealPhotos.length > 0 ? existingRealPhotos : [];

  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  defaultPhotos = await offloadLargeInlinePhotosToStorage({ photos: defaultPhotos, userId, buildingId, isTestEnv });

  let resolvedPnu = sanitizedRawPnu || knownMatch?.pnu || existingPnu || '';
  let resolvedCoords = sanitizedRawCoords
    ? sanitizedRawCoords
    : knownMatch
      ? { lat: knownMatch.lat, lng: knownMatch.lng }
      : existingCoords
        ? existingCoords
        : undefined;
  let resolvedRoadAddress = knownMatch?.roadAddress || existingRoadAddress || '';
  let resolvedJibunAddress = knownMatch?.jibunAddress || existingJibunAddress || '';

  const hasRoadToken = (s: string) => /[가-힣0-9]+(?:로|길)\s+\d+/.test(s);
  if (
    !isTestEnv &&
    cleanPrimaryAddr &&
    (!resolvedPnu || !resolvedCoords || !hasRoadToken(resolvedRoadAddress))
  ) {
    try {
      const { resolveAddress } = await import('@/lib/external/address-resolver');
      const liveGeo = await Promise.race([
        resolveAddress(cleanPrimaryAddr),
        new Promise<null>((r) => setTimeout(() => r(null), 4500)),
      ]);
      if (liveGeo) {
        if (!resolvedPnu && liveGeo.pnu) resolvedPnu = liveGeo.pnu;
        if (!resolvedCoords && liveGeo.lat && liveGeo.lng) {
          resolvedCoords = { lat: liveGeo.lat, lng: liveGeo.lng };
        }
        if (!hasRoadToken(resolvedRoadAddress) && liveGeo.roadAddress) {
          resolvedRoadAddress = liveGeo.roadAddress;
        }
        if (!resolvedJibunAddress && liveGeo.jibunAddress) {
          resolvedJibunAddress = String(liveGeo.jibunAddress)
            .replace(/^(.+?\d+(?:-\d+)?(?:\s*번지)?)(?:\s+[가-힣A-Za-z0-9()·\s]+)$/, '$1')
            .trim();
        }
      }
    } catch {
      // Non-blocking address resolution fallback
    }
  }
  if (!resolvedRoadAddress) resolvedRoadAddress = cleanAddress;
  if (!resolvedJibunAddress) resolvedJibunAddress = cleanAddress;

  const {
    resolvedAllPnus,
    effectiveLandSqm,
    effectiveOfficialLandPriceWonSqm,
    resolvedLandCategory,
    resolvedParcels,
    defaultComps,
    liveLocationPoi,
    liveLandUsePlan,
    liveBuildingRegister,
    liveDbComps,
    effectiveCompsForDoc,
  } = await enrichParcelsAndSpatialContext({
    body,
    cleanAddress,
    derivedRegion,
    resolvedPnu,
    resolvedCoords,
    resolvedJibunAddress,
    existingAllPnus,
    existingSsot,
    existingEnrichment,
    parsedSecondaryLots,
    hasExplicitMultiLotHint,
    landAreaSqmInput: landAreaSqm,
    initialEffectiveLandSqm: specs.effectiveLandSqm,
    rawOfficialLandPrice,
    officialLandPriceWonSqm,
    priceNum,
    parsedExtras,
  });

  // V-World 토지이용계획(용도지역·법정 건폐율/용적률 상한) 및 건축물대장(Policy 1-A 정합 시에만) 반영
  let bcrFarIsStatutoryLimit = false;
  let bcrMaxPct = 0;
  let farMaxPct = 0;
  if (liveLandUsePlan) {
    if (
      (!effectiveZoning || /확인/.test(effectiveZoning) || effectiveZoning === '-') &&
      typeof liveLandUsePlan.zoningDistrict === 'string' &&
      liveLandUsePlan.zoningDistrict.trim()
    ) {
      effectiveZoning = liveLandUsePlan.zoningDistrict.trim();
    }
    if (typeof liveLandUsePlan.buildingCoverageMax === 'number' && liveLandUsePlan.buildingCoverageMax > 0) {
      bcrMaxPct = Number(liveLandUsePlan.buildingCoverageMax);
    }
    if (typeof liveLandUsePlan.floorAreaRatioMax === 'number' && liveLandUsePlan.floorAreaRatioMax > 0) {
      farMaxPct = Number(liveLandUsePlan.floorAreaRatioMax);
    }
  }
  const hasExplicitInputBcrFar = rawBcrPct > 0 || rawFarPct > 0;
  let hasRegisterBcrFar = false;
  let trustedLiveBuildingRegister: Record<string, any> | null = null;
  if (liveBuildingRegister && !String(posture || '').toLowerCase().includes('development')) {
    const regTotalArea = Number(liveBuildingRegister.totalArea ?? 0);
    const regFloorsAbove = Number(liveBuildingRegister.floorsAbove ?? 0);
    const hasGfaConflict =
      effectiveGfaSqm > 0 &&
      regTotalArea > 0 &&
      Math.abs(regTotalArea - effectiveGfaSqm) / Math.max(1, effectiveGfaSqm) >= 0.3;
    const hasFloorConflict =
      effectiveFloorsAbove > 0 &&
      regFloorsAbove > 0 &&
      Math.abs(regFloorsAbove - effectiveFloorsAbove) >= 2;
    if (!hasGfaConflict && !hasFloorConflict) {
      trustedLiveBuildingRegister = liveBuildingRegister;
      if (!effectiveCompletionDate && typeof liveBuildingRegister.useAprDay === 'string') {
        const d = liveBuildingRegister.useAprDay.replace(/[^0-9]/g, '');
        if (d.length >= 8) {
          effectiveCompletionDate = `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;
        } else if (d.length >= 6) {
          effectiveCompletionDate = `${d.slice(0, 4)}.${d.slice(4, 6)}`;
        }
      }
      if (bcrPct <= 0 && Number(liveBuildingRegister.bcRat ?? 0) > 0) {
        bcrPct = Number(liveBuildingRegister.bcRat);
        hasRegisterBcrFar = true;
      }
      if (farPct <= 0 && Number(liveBuildingRegister.vlRat ?? 0) > 0) {
        farPct = Number(liveBuildingRegister.vlRat);
        hasRegisterBcrFar = true;
      }
    }
  }
  if (liveLandUsePlan) {
    const isDevPosture = String(posture || '').toLowerCase().includes('development');
    if (bcrPct <= 0 && bcrMaxPct > 0) {
      bcrPct = bcrMaxPct;
      if (!hasExplicitInputBcrFar && !hasRegisterBcrFar) bcrFarIsStatutoryLimit = true;
    } else if (isDevPosture && bcrMaxPct > 0) {
      bcrPct = bcrMaxPct;
      if (!hasExplicitInputBcrFar) bcrFarIsStatutoryLimit = true;
    }
    if (farPct <= 0 && farMaxPct > 0) {
      farPct = farMaxPct;
      if (!hasExplicitInputBcrFar && !hasRegisterBcrFar) bcrFarIsStatutoryLimit = true;
    } else if (isDevPosture && farMaxPct > 0) {
      farPct = farMaxPct;
      if (!hasExplicitInputBcrFar) bcrFarIsStatutoryLimit = true;
    }
  }

  const canonicalStationWalkNote =
    memoStationName && memoStationWalkMin
      ? `${memoStationName} 도보 ${memoStationWalkMin}분`
      : liveLocationPoi?.nearestStation?.name
        ? `${liveLocationPoi.nearestStation.name}${
            liveLocationPoi.nearestStation.walkMinutes
              ? ` 도보 약 ${liveLocationPoi.nearestStation.walkMinutes}분`
              : ''
          }`
        : memoStationName || '';

  const safeRentRollWithAreas = synthesizeRentRollFloorAreas({
    safeRentRoll,
    existingFloorLeases,
    effectiveFloorsAbove,
    totalFloorsCount,
    effectiveGfaSqm,
    perFloorAreaSqm,
  });

  // 3-LLM 3/3 합의: quick-generate의 하드코딩 우회로를 철거하고 gpt-6.2-sol 단일 IM 수석팀장 생성기(generateImPointsWithSsotFallback)로 통합
  // 중개인이 직접 상세 본문(brief)까지 수동 편집해 제출한 경우에만 수동 편집본을 우선 보존한다.
  let activeDefaultPoints: [string, string, string] = defaultPoints;
  let generatedReserveHighlights: Array<{ title: string; body: string }> = [];
  const rawSubmittedAxios = Array.isArray(body.axiosHighlights)
    ? body.axiosHighlights
    : Array.isArray(body.axios_highlights)
      ? body.axios_highlights
      : null;
  const rfSummaryForParity = computeRentFreeEffectiveYieldSummary(
    safeRentRollWithAreas,
    priceNum > 0 ? priceNum : 0,
    effectiveDepositManwon > 0 ? effectiveDepositManwon : 0,
  );
  const rfDeductionSumForParity =
    rfSummaryForParity.firstYearDeductionManwon > 0
      ? rfSummaryForParity.firstYearDeductionManwon
      : safeRentRollWithAreas.reduce((acc: number, r: any) => {
          const rent = Number(r?.monthlyRentManwon ?? r?.rent_manwon ?? 0);
          const rfM = Number(r?.rentFreeMonthsPerYear ?? r?.rentFreeMonths ?? r?.rent_free_months ?? 0);
          if (rent > 0 && rfM > 0 && rfM < 12) return acc + rent * rfM;
          const noteMonths = extractApplicableNoteRentFreeMonths(
            String(r?.note ?? ''),
            String(r?.floor ?? ''),
          );
          if (rent > 0 && noteMonths > 0 && noteMonths < 12) return acc + rent * noteMonths;
          return acc;
        }, 0);
  const liveFactsForHighlightParity = {
    askingPriceManwon: priceNum > 0 ? priceNum : 0,
    totalDepositManwon: effectiveDepositManwon > 0 ? effectiveDepositManwon : 0,
    totalRentManwon: effectiveMonthlyRentManwon > 0 ? effectiveMonthlyRentManwon : 0,
    calculatedYield:
      priceNum > effectiveDepositManwon && effectiveMonthlyRentManwon > 0
        ? ((effectiveMonthlyRentManwon * 12) / (priceNum - effectiveDepositManwon)) * 100
        : 0,
    gfaSqm: effectiveGfaSqm > 0 ? effectiveGfaSqm : undefined,
    landAreaSqm: effectiveLandSqm > 0 ? effectiveLandSqm : undefined,
    rentFreeAnnualDeductionManwon: rfDeductionSumForParity > 0 ? rfDeductionSumForParity : undefined,
    rentFreeAdjustedYieldPct:
      rfSummaryForParity.effectiveYieldPct ??
      computeRentFreeAdjustedYieldPct({
        askingPriceManwon: priceNum,
        totalDepositManwon: effectiveDepositManwon,
        totalRentManwon: effectiveMonthlyRentManwon,
        rentFreeAnnualDeductionManwon: rfDeductionSumForParity,
      }),
    rentFreeIsOneTimeOrFirstYear: rfSummaryForParity.isOneTimeOrFirstYear,
    rentFreeHasMixedRecurrence: rfSummaryForParity.hasMixedRecurrence,
    steadyStateYieldPct: rfSummaryForParity.steadyStateYieldPct ?? undefined,
  };
  const submittedAxiosObjects = Array.isArray(rawSubmittedAxios)
    ? rawSubmittedAxios
        .filter((h: any) => h && typeof h === 'object')
        .map((h: any) => ({
          headline: String(h.headline ?? ''),
          brief: String(h.brief ?? ''),
          ...(h.tone ? { tone: h.tone } : {}),
        }))
    : [];
  const hasStaleSubmittedFinancial =
    submittedAxiosObjects.length > 0 &&
    hasStaleFinancialHighlight(submittedAxiosObjects, liveFactsForHighlightParity);

  const hasAnyRichSubmittedBrief =
    submittedAxiosObjects.length > 0 &&
    submittedAxiosObjects.some((h) => h.brief.trim().length >= 20);
  const hasAllSubmittedHeadlinesAndBriefs =
    submittedAxiosObjects.length >= 3 &&
    submittedAxiosObjects.every((h) => h.headline.trim().length >= 4 && h.brief.trim().length >= 12);
  // Wave 14B (Claude R9 T2-08): Never silently wipe out confirmed DealCard / broker-edited
  // highlights on "제안서(IM) 완성 · 저장" after refreshStaleFinancialHighlights already aligned numbers!
  const hasManualRichAxios = hasAnyRichSubmittedBrief || hasAllSubmittedHeadlinesAndBriefs;
  const hasManualCustomInvestmentPoints =
    (Array.isArray(body.investmentPoints) &&
      body.investmentPoints.some((p: unknown) => typeof p === 'string' && /\s+—\s+/.test(p))) ||
    (Array.isArray(parsedExtras?.investment_points) && parsedExtras.investment_points.length > 0);

  if (hasStaleSubmittedFinancial && submittedAxiosObjects.length > 0) {
    const refreshed = refreshStaleFinancialHighlights(
      submittedAxiosObjects,
      liveFactsForHighlightParity,
    );
    body.axiosHighlights = refreshed;
    delete body.axios_highlights;
    activeDefaultPoints = refreshed.slice(0, 3).map((pt) =>
      pt.brief ? `${pt.headline} — ${pt.brief}` : pt.headline,
    ) as [string, string, string];
  } else if (hasManualRichAxios && submittedAxiosObjects.length >= 3) {
    activeDefaultPoints = submittedAxiosObjects.slice(0, 3).map((pt) =>
      pt.brief ? `${pt.headline} — ${pt.brief}` : pt.headline,
    ) as [string, string, string];
  }

  if (!isTestEnv && !hasManualRichAxios && !hasManualCustomInvestmentPoints) {
    try {
      const seedHints = Array.isArray(rawSubmittedAxios)
        ? rawSubmittedAxios
            .map((h: any) => (typeof h === 'string' ? h : String(h?.headline ?? '')).trim())
            .filter(Boolean)
            .slice(0, 3)
        : Array.isArray(body.investmentPoints)
          ? body.investmentPoints
              .map((p: unknown) => String(p ?? '').trim())
              .filter(Boolean)
              .slice(0, 3)
          : [];
      const stationHint =
        memoStationName && memoStationWalkMin
          ? `${memoStationName} 도보 ${memoStationWalkMin}분`
          : liveLocationPoi?.nearestStation?.name
            ? `${liveLocationPoi.nearestStation.name}${
                liveLocationPoi.nearestStation.walkMinutes
                  ? ` 도보 ${liveLocationPoi.nearestStation.walkMinutes}분`
                  : ''
              }`
            : memoStationName || undefined;
      const rentRollLinesSummary = safeRentRollWithAreas
        .map((r: any) => {
          const fl = String(r?.floor ?? '').trim();
          const useName = String(r?.tenant ?? r?.tenantName ?? r?.tenant_name ?? r?.businessType ?? '').trim();
          const dep = Number(r?.depositManwon ?? r?.deposit_manwon ?? 0);
          const rent = Number(r?.monthlyRentManwon ?? r?.rent_manwon ?? 0);
          const end = String(
            r?.leaseExpiry ?? r?.expiryDate ?? r?.expiry_date ?? r?.leaseEnd ?? r?.lease_end ?? ''
          ).trim();
          const note = String(r?.note ?? r?.status ?? r?.lease_state ?? '').trim();
          const isMergedChild =
            /merged_contract|통합\s*포함|금액\s*합산|〃/.test(`${note} ${useName}`);
          const rfM = Number(r?.rentFreeMonthsPerYear ?? r?.rentFreeMonths ?? r?.rent_free_months ?? 0);
          const isOneTimeRfRow =
            isOneTimeOrFirstYearRentFreeNote(note) ||
            String(r?.rentFreeRecurrence ?? r?.rent_free_recurrence ?? '').toLowerCase() === 'one_time' ||
            String(r?.rentFreeRecurrence ?? r?.rent_free_recurrence ?? '').toLowerCase() === 'first_year';
          const rfSummaryToken = isOneTimeRfRow
            ? /렌트프리|무상/.test(note)
              ? note
              : rfM > 0
                ? `1회 ${rfM}개월 렌트프리`
                : ''
            : rfM > 0
              ? `연 ${rfM}개월 렌트프리`
              : /렌트프리|무상/.test(note)
                ? note
                : '';
          return [
            fl,
            useName,
            dep > 0 ? `보증금 ${dep.toLocaleString()}만원` : '',
            rent > 0 ? `월세 ${rent.toLocaleString()}만원` : /전세|jeonse/i.test(note) ? '전세' : '',
            rfSummaryToken,
            isMergedChild ? '[통합포함]' : end ? `만기 ${end}` : '',
          ]
            .filter(Boolean)
            .join(' ');
        })
        .filter(Boolean)
        .join(' / ');
      const rfDeductionSum = safeRentRollWithAreas.reduce((acc: number, r: any) => {
        const rent = Number(r?.monthlyRentManwon ?? r?.rent_manwon ?? 0);
        const rfM = Number(r?.rentFreeMonthsPerYear ?? r?.rentFreeMonths ?? r?.rent_free_months ?? 0);
        if (rent > 0 && rfM > 0 && rfM < 12) return acc + rent * rfM;
        const noteMonths = extractApplicableNoteRentFreeMonths(
          String(r?.note ?? ''),
          String(r?.floor ?? ''),
        );
        if (rent > 0 && noteMonths > 0 && noteMonths < 12) return acc + rent * noteMonths;
        return acc;
      }, 0);

      const solImPoints = await generateImPointsWithSsotFallback(
        {
          address: cleanAddress,
          title: resolvedTitle,
          posture,
          askingPriceManwon: priceNum > 0 ? priceNum : undefined,
          gfaSqm: effectiveGfaSqm > 0 ? effectiveGfaSqm : undefined,
          landAreaSqm: effectiveLandSqm > 0 ? effectiveLandSqm : undefined,
          zoning: effectiveZoning || undefined,
          completionDate: effectiveCompletionDate || undefined,
          rentRollSummary: rentRollLinesSummary || linkedMemoText.slice(0, 800) || undefined,
          memoHighlights: linkedMemoText
            ? linkedMemoText
                .replace(/(?:0\d{1,2})[-.\s]\d{3,4}[-.\s]\d{4}/g, '')
                .replace(/(?:박회장|김회장|이회장|정회장|최회장)\s*/g, '')
                .slice(0, 700)
            : undefined,
          totalDepositManwon: effectiveDepositManwon > 0 ? effectiveDepositManwon : undefined,
          totalRentManwon: effectiveMonthlyRentManwon > 0 ? effectiveMonthlyRentManwon : undefined,
          floorsAbove: effectiveFloorsAbove > 0 ? effectiveFloorsAbove : undefined,
          floorsBelow: effectiveFloorsBelow >= 0 ? effectiveFloorsBelow : undefined,
          bcrPct: bcrPct > 0 ? bcrPct : undefined,
          farPct: farPct > 0 ? farPct : undefined,
          parkingSpaces: effectiveParkingSpaces > 0 ? effectiveParkingSpaces : undefined,
          elevators: elevators > 0 ? elevators : undefined,
          officialLandPriceWonSqm:
            effectiveOfficialLandPriceWonSqm > 0 ? effectiveOfficialLandPriceWonSqm : undefined,
          handoverNote: effectiveHandoverNote ? String(effectiveHandoverNote) : undefined,
          parcelsCount: Array.isArray(resolvedParcels) ? resolvedParcels.length : undefined,
          landCategoryLabel: resolvedLandCategory || undefined,
          nearbyStationText: stationHint,
          rentFreeAnnualDeductionManwon: rfDeductionSum > 0 ? rfDeductionSum : undefined,
          hasCornerRoad: /코너|각지|양면/.test(`${linkedMemoText} ${body.label ?? ''}`),
          seedHeadlines: seedHints.length > 0 ? seedHints : undefined,
        },
        { timeoutMs: 12_000 },
      );

      if (solImPoints.points.length >= 3) {
        activeDefaultPoints = [
          `${solImPoints.points[0]!.title} — ${solImPoints.points[0]!.body}`,
          `${solImPoints.points[1]!.title} — ${solImPoints.points[1]!.body}`,
          `${solImPoints.points[2]!.title} — ${solImPoints.points[2]!.body}`,
        ];
        // 빈 brief로 넘어온 딜카드 승계 배열을 gpt-6.2-sol 완결 해설 배열로 교체
        body.axiosHighlights = solImPoints.points.slice(0, 3).map((pt, idx) => ({
          headline: pt.title,
          brief: pt.body,
          tone: idx === 1 ? 'sky' : idx === 2 ? 'mint' : 'amber',
          source: 'ai_generated',
        }));
        delete body.axios_highlights;
      }
      if (Array.isArray(solImPoints.reservePoints) && solImPoints.reservePoints.length > 0) {
        generatedReserveHighlights = solImPoints.reservePoints
          .filter((pt) => Boolean(pt?.title?.trim() || pt?.body?.trim()))
          .map((pt) => ({
            title: String(pt.title || '').trim(),
            body: String(pt.body || '').trim(),
          }));
      }
    } catch {
      // 비치명적 장애 시 activeDefaultPoints(완결 경어체 결정론 폴백) 유지
    }
  }

  const explicitProperBuildingName = String(
    body.properBuildingName || body.proper_building_name || body.internalBuildingName || '',
  ).trim();
  const facts = extractPureBuildingFacts({
    id: buildingId,
    title: resolvedTitle,
    building_name: explicitProperBuildingName || resolvedTitle,
    address: cleanAddress,
    road_address: resolvedRoadAddress,
    pnu: resolvedPnu,
    posture,
    asking_price_manwon: priceNum,
    land_area_sqm: effectiveLandSqm,
    gross_floor_area_sqm: effectiveGfaSqm,
    total_gross_area_sqm: effectiveGfaSqm,
    zoning: effectiveZoning,
    official_land_price_won_sqm: effectiveOfficialLandPriceWonSqm,
    floors_above: effectiveFloorsAbove,
    floors_below: effectiveFloorsBelow,
    building_coverage_ratio_pct: bcrPct,
    floor_area_ratio_pct: farPct,
    parking_spaces: effectiveParkingSpaces,
    elevators,
    completion_date: effectiveCompletionDate,
    monthly_rent_total_manwon: effectiveMonthlyRentManwon,
    deposit_total_manwon: effectiveDepositManwon,
    rent_roll: safeRentRollWithAreas,
    points: activeDefaultPoints,
    ...(canonicalStationWalkNote ? { station_walk_note: canonicalStationWalkNote } : {}),
    ...(effectiveHandoverNote ? { handover_note: String(effectiveHandoverNote) } : {}),
    photos: defaultPhotos,
    comps: effectiveCompsForDoc,
    brokerOffice: brokerOfficeObj,
  });
  const basicImDoc = buildBasicImDocument(facts);

  const { card4, canonicalUse, resolvedSizeSignal, rawMainPurposeInput, newSpecificMainPurpose } =
    buildInitialCard4AndSizeSignal({
      body,
      posture,
      card4Posture,
      derivedRegion,
      priceNum,
      defaultPoints: activeDefaultPoints,
      grossYieldPct: basicImDoc.facts.valuation.grossYieldPct,
      totalGrossAreaPyeong: facts.building.totalGrossAreaPyeong,
      landAreaPyeong: facts.land.landAreaPyeong,
      effectiveGfaSqm,
      effectiveLandSqm,
      knownMatch,
      existingSsot,
      preResolvedDealCardWs,
    });

  const { mappedFloorLeases, vacancyPct } = buildMappedFloorLeasesAndVacancy({
    safeRentRollWithAreas,
    existingFloorLeases,
  });
  const { exactEokNum, exactEokDisplay } = formatExactEokDisplay(priceNum);

  const { ssotSummary, pptxSections, normalizedAxiosHighlights } = buildSsotSummaryAndPptxSections({
    body,
    cleanAddress,
    resolvedRoadAddress,
    resolvedJibunAddress,
    resolvedPnu,
    resolvedAllPnus,
    resolvedCoords,
    resolvedTitle,
    canonicalUse,
    derivedRegion,
    priceNum,
    exactEokDisplay,
    effectiveMonthlyRentManwon,
    effectiveDepositManwon,
    totalMaintManwon,
    effectiveLandSqm,
    effectiveGfaSqm,
    resolvedSizeSignal,
    effectiveZoning,
    resolvedLandCategory,
    effectiveCompletionDate,
    effectiveFloorsAbove,
    effectiveFloorsBelow,
    rawBcrPct,
    bcrPct,
    rawFarPct,
    farPct,
    bcrMaxPct,
    farMaxPct,
    bcrFarIsStatutoryLimit,
    parkingSpaces: effectiveParkingSpaces,
    elevators,
    rawMainPurposeInput,
    effectiveOfficialLandPriceWonSqm,
    resolvedParcels,
    vacancyPct,
    capRatePct: basicImDoc.facts.valuation.capRatePct,
    grossYieldPct: basicImDoc.facts.valuation.grossYieldPct,
    handoverNote: effectiveHandoverNote,
    closingLine,
    legacyPosture,
    existingSsot,
    existingEnrichment,
    facts,
    mappedFloorLeases,
    defaultPoints: activeDefaultPoints,
    liveLocationPoi,
    memoStationName,
    memoStationWalkMin,
    defaultComps,
    liveDbComps,
    parsedExtras,
  });
  if (memoStationName && !ssotSummary.station_name) {
    ssotSummary.station_name = memoStationName;
  }
  if (memoStationWalkMin && !ssotSummary.station_walk_min) {
    ssotSummary.station_walk_min = memoStationWalkMin;
  }

  const nowIso = new Date().toISOString();
  const mergedEnrichment =
    existingEnrichment || liveLocationPoi || liveLandUsePlan || trustedLiveBuildingRegister
      ? {
          ...(existingEnrichment || {}),
          ...(liveLocationPoi ? { locationPoi: liveLocationPoi } : {}),
          ...(liveLandUsePlan ? { landUsePlan: liveLandUsePlan } : {}),
          ...(trustedLiveBuildingRegister ? { buildingRegister: trustedLiveBuildingRegister } : {}),
        }
      : undefined;

  const normalizedExpectedRentRoll = normalizeExpectedRentRollRows({
    rawExpectedRentRoll,
    rawExpectedRentRollSnake,
    safeRentRollWithAreas,
  });

  const fullDocBody = assembleQuickGenerateFullDocBody({
    resolvedTitle,
    cleanAddress,
    resolvedPnu,
    resolvedAllPnus,
    resolvedCoords,
    legacyPosture,
    basicImDoc,
    card4,
    safeRentRollWithAreas,
    mappedFloorLeases,
    resolvedRentRollMeta,
    resolvedExpectedRentRollMeta,
    normalizedExpectedRentRoll,
    ssotSummary,
    mergedEnrichment,
    normalizedAxiosHighlights,
    handoverNote: effectiveHandoverNote,
    canonicalUse,
    derivedRegion,
    exactEokDisplay,
    exactEokNum,
    effectiveLandSqm,
    effectiveGfaSqm,
    effectiveZoning,
    parkingSpaces: effectiveParkingSpaces,
    elevators,
    defaultPoints,
    defaultPhotos,
    pptxSections,
    resolvedParcels,
    closingLine,
    parsedExtras,
    memoDepositHint:
      (body.memoDepositHint ?? body.memo_deposit_hint ?? (existingSsot as any)?.memo_deposit_hint ?? null) as
        | { manwon?: number; label?: string }
        | null,
    estimatedMonthlyMgmtFeeManwon:
      typeof (body.estimatedMonthlyMgmtFeeManwon ?? body.estimated_monthly_mgmt_fee_manwon) === 'number'
        ? Number(body.estimatedMonthlyMgmtFeeManwon ?? body.estimated_monthly_mgmt_fee_manwon)
        : null,
    resolvedDisplayNameVal,
    brokerOfficeObj,
    nowIso,
  });

  const rawExplicitReqElev = body.elevators ?? body.elevatorCount;
  if (
    rawExplicitReqElev !== undefined &&
    rawExplicitReqElev !== null &&
    String(rawExplicitReqElev).trim() !== '' &&
    Number.isFinite(Number(rawExplicitReqElev))
  ) {
    const existingBrokerPhys = (
      (fullDocBody as Record<string, unknown>).broker_physical_inputs ?? {}
    ) as Record<string, unknown>;
    (fullDocBody as Record<string, unknown>).broker_physical_inputs = {
      ...existingBrokerPhys,
      elevator_count: Number(rawExplicitReqElev),
    };
  }
  // R10 (Claude T2-08 & ChatGPT T2-03/05/09): Persist memo transport/road notes & ledger conflict status onto fullDocBody
  const fullDocRec = fullDocBody as Record<string, any>;
  if (typeof body.transportNote === 'string' && body.transportNote.trim()) {
    fullDocRec.transportNote = body.transportNote.trim();
  }
  if (typeof body.memoRoadContactNote === 'string' && body.memoRoadContactNote.trim()) {
    fullDocRec.memoRoadContactNote = body.memoRoadContactNote.trim();
    fullDocRec.broker_extras = {
      ...(fullDocRec.broker_extras && typeof fullDocRec.broker_extras === 'object'
        ? fullDocRec.broker_extras
        : {}),
      road_contact_note: body.memoRoadContactNote.trim(),
    };
  }
  if (body.ledgerMismatchWarning === true) {
    fullDocRec.ledgerMismatchWarning = true;
  }
  if (typeof body.publicLedgerStatus === 'string' && body.publicLedgerStatus.trim()) {
    fullDocRec.publicLedgerStatus = body.publicLedgerStatus.trim();
  }
  if (body.ledgerConflictCandidate && typeof body.ledgerConflictCandidate === 'object') {
    fullDocRec.ledgerConflictCandidate = body.ledgerConflictCandidate;
  }

  const persistedOwnerId = existingOwnerId || userId;

  // 헌법 §1 (v1.1): IM 기본 공개용 sellerContact를 요청/기존문서/연결 딜카드/메모 순으로 보존·추출한다.
  {
    const dcDraft = (preResolvedDealCardWs?.draftPayload as Record<string, unknown> | null) ?? null;
    const memoCandidate = [
      (body as Record<string, unknown>)?.memoText,
      dcDraft?.memoText,
      dcDraft?.memo,
      dcDraft?.rawMemo,
      dcDraft?.pairedMemoText,
    ]
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .find(Boolean) || '';
    const brokerPhones = [
      typeof brokerOfficeObj?.phone === 'string' ? brokerOfficeObj.phone : null,
    ].filter((p): p is string => Boolean(p && p.trim()));

    let resolvedSellerContact =
      readSellerContactFromBody(body as Record<string, unknown>) ??
      readSellerContactFromBody(existingSsot as Record<string, unknown>) ??
      readSellerContactFromBody(dcDraft) ??
      extractSellerContactFromMemo(memoCandidate, brokerPhones);

    if (!resolvedSellerContact && preLookupSupabase && buildingId) {
      const existingImWs = await getWorkspaceItemByAnyId(
        preLookupSupabase,
        buildingId,
        'im',
        isAdmin ? undefined : persistedOwnerId,
      ).catch(() => null);
      resolvedSellerContact = readSellerContactFromBody(
        (existingImWs?.draftPayload as Record<string, unknown> | null) ?? null,
      );
    }

    if (resolvedSellerContact) {
      (fullDocBody as Record<string, unknown>).sellerContact = resolvedSellerContact;
    }
  }

  // R4-05: Pre-flight fail-closed gates on explicit publish BEFORE statutory/rentroll gates
  // or any memory/DB write, ensuring clear '수정 필요' / '재확인 대기' outcomes.
  const explicitPublishPreCheck =
    body.preservePublishedSnapshot !== true &&
    (body.publishStatus === 'published' || body.status === 'published');
  if (explicitPublishPreCheck) {
    const prePhotoFailReason = findQuickGeneratePhotoFailure(body as Record<string, unknown>);
    if (prePhotoFailReason) {
      log.warn({ code: 'PHOTO_UPLOAD_FAILED', phase: 'precheck' }, '[im-lite/quick-generate] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/im?buildingId=${encodeURIComponent(buildingId)}&focus=photos`,
          code: 'PHOTO_UPLOAD_FAILED',
          error: prePhotoFailReason,
        },
        { status: 422 },
      );
    }

    const preCanarySet = new Set<string>();
    collectCanaryTokens(
      {
        title: body.title,
        heroTitle: body.heroTitle,
        closingLine: body.closingLine,
        points: body.points,
        photos: body.photos,
        sections: fullDocBody.sections,
        card4,
      },
      preCanarySet,
    );
    if (preCanarySet.size > 0) {
      const markers = Array.from(preCanarySet);
      log.warn({ code: 'BLIND_VIOLATION', phase: 'precheck', markerCount: markers.length }, '[im-lite/quick-generate] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/im?buildingId=${encodeURIComponent(buildingId)}&focus=copy`,
          code: 'BLIND_VIOLATION',
          markers,
          error: `비공개 식별 표식(${markers.join(', ')})이 포함되어 공개 발행할 수 없습니다.`,
        },
        { status: 422 },
      );
    }

    if (linkedDealCardLookupFailed) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '재확인 대기',
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(buildingId)}?focus=dc-unit-area`,
          code: 'LINKED_DEALCARD_LOOKUP_FAILED',
          error: '연결된 딜카드 확인에 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
        },
        { status: 503 },
      );
    }

    if (preResolvedDealCardWs?.publishedAt) {
      const preLinkedCard4 =
        ((preResolvedDealCardWs.draftPayload as Record<string, unknown> | null)?.card4 as
          | Partial<Card4Data>
          | undefined) ??
        ((preResolvedDealCardWs.publishedSnapshot as Record<string, unknown> | null)?.card4 as
          | Partial<Card4Data>
          | undefined);
      if (preLinkedCard4) {
        const preLinkedReconcile = reconcileAreaAgainstLinkedIm(
          preLinkedCard4 as Card4Data,
          {
            buildingId,
            ownerId: persistedOwnerId,
            hasVerifiedBuildingId: true,
            gfaSqm: effectiveGfaSqm,
            landAreaSqm: effectiveLandSqm,
          },
          {
            cardBuildingId: preResolvedDealCardWs.buildingId || buildingId,
            cardOwnerId: preResolvedDealCardWs.ownerId,
            imOwnerId: persistedOwnerId,
            imBuildingIdVerified: true,
            imTargetStatus: 'linked',
          },
        );
        if (preLinkedReconcile.blocked || preLinkedReconcile.verificationPending) {
          log.warn(
            {
              code: preLinkedReconcile.verificationPending ? 'AREA_VERIFICATION_PENDING' : 'AREA_BAND_MISMATCH',
              phase: 'precheck',
            },
            '[im-lite/quick-generate] 422',
          );
          return NextResponse.json(
            {
              ok: false,
              gateOutcome: preLinkedReconcile.verificationPending ? '재확인 대기' : '수정 필요',
              editTargetPath: `/broker/w/dealcards/${encodeURIComponent(preResolvedDealCardWs.id)}?focus=dc-unit-area`,
              code: preLinkedReconcile.verificationPending
                ? 'AREA_VERIFICATION_PENDING'
                : 'AREA_BAND_MISMATCH',
              error:
                preLinkedReconcile.brokerComparisonLabel ||
                preLinkedReconcile.reason ||
                '연결된 딜카드와 IM 면적이 일치하지 않아 공개할 수 없습니다.',
              areaResult: preLinkedReconcile,
            },
            { status: 422 },
          );
        }
      }
    }
  }

  const gateRes = await evaluateQuickGeneratePublishGate({
    body,
    authUserId: auth.user?.id,
    shouldPersistDb,
    persistedOwnerId,
    fullDocBody,
    resolvedDisplayNameVal,
    brokerOfficeObj,
  });
  if (!gateRes.ok) return gateRes.response;
  const { effectiveStatus, statutoryReady, sharedServiceSupabase, statutoryBrokerProfile } = gateRes;

  // P0-2: Blind-guard sanitize companion DealCard before any public snapshot persistence
  const stripBlindIdentifiers = createBlindIdentifierStripper({
    derivedRegion,
    buildingNameCandidates: [
      buildingName,
      title,
      body.heroTitle,
      body.rawBuildingName,
      existingSsot?.building_name,
      (knownMatch as { buildingName?: string } | null)?.buildingName,
    ],
    safeRentRoll,
    mappedFloorLeases,
  });

  const requestedRegionRaw =
    typeof body.region === 'string' && body.region.trim() ? body.region.trim() : card4.region;
  const cleanedRegionCandidate = healCorruptedRegionLabel(
    stripLotNumbersSafe(stripBlindIdentifiers(requestedRegionRaw, '', ''))
      .replace(/(?:OO번지|OO-OO|인근)/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
    [cleanAddress, derivedRegion, resolvedTitle],
  );
  const hasUnmaskedLotNumber = checkUnmaskedLotNumber(cleanedRegionCandidate);
  const safePublicRegion =
    !cleanedRegionCandidate || hasUnmaskedLotNumber ? derivedRegion : cleanedRegionCandidate.slice(0, 14);

  const baseCard4ForPublic = buildPublicSanitizedCard4({
    body,
    card4,
    cleanAddress,
    priceNum,
    safePublicRegion,
    stripBlindIdentifiers,
  });

  let card4ForPublic: Card4Data = mergeExistingCompanionCard4({
    existingWs: preResolvedDealCardWs,
    generatedCard4: baseCard4ForPublic,
    newSpecificMainPurpose,
    cleanAddress,
    resolvedTitle,
    stripBlindIdentifiers,
  });

  const dealCardContentGate = evaluateDealCardPublishContent(card4ForPublic);
  const companionAreaReconcile = reconcileAreaAgainstLinkedIm(
    card4ForPublic,
    {
      buildingId,
      ownerId: persistedOwnerId,
      hasVerifiedBuildingId: true,
      gfaSqm: effectiveGfaSqm,
      landAreaSqm: effectiveLandSqm,
    },
    {
      cardBuildingId: buildingId,
      cardOwnerId: persistedOwnerId,
      imOwnerId: persistedOwnerId,
      imBuildingIdVerified: true,
      imTargetStatus: 'linked',
    },
  );

  // R4-05: When explicit publish is requested, enforce fail-closed photo, canary,
  // linked-dealcard lookup, and area reconciliation gates BEFORE mutating memory or DB.
  if (effectiveStatus === 'published') {
    const photoFailReason = findQuickGeneratePhotoFailure(body as Record<string, unknown>);
    if (photoFailReason) {
      log.warn({ code: 'PHOTO_UPLOAD_FAILED', phase: 'publish' }, '[im-lite/quick-generate] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/im?buildingId=${encodeURIComponent(buildingId)}&focus=photos`,
          code: 'PHOTO_UPLOAD_FAILED',
          error: photoFailReason,
        },
        { status: 422 },
      );
    }

    const canarySet = new Set<string>();
    collectCanaryTokens(card4ForPublic, canarySet);
    collectCanaryTokens(
      {
        title: body.title,
        heroTitle: body.heroTitle,
        closingLine: body.closingLine,
        points: body.points,
        photos: body.photos,
        sections: fullDocBody.sections,
      },
      canarySet,
    );
    if (canarySet.size > 0) {
      const markers = Array.from(canarySet);
      log.warn({ code: 'BLIND_VIOLATION', phase: 'publish', markerCount: markers.length }, '[im-lite/quick-generate] 422');
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          editTargetPath: `/broker/w/im?buildingId=${encodeURIComponent(buildingId)}&focus=copy`,
          code: 'BLIND_VIOLATION',
          markers,
          error: `비공개 식별 표식(${markers.join(', ')})이 포함되어 공개 발행할 수 없습니다.`,
        },
        { status: 422 },
      );
    }

    if (linkedDealCardLookupFailed) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '재확인 대기',
          editTargetPath: `/broker/w/dealcards/${encodeURIComponent(buildingId)}?focus=dc-unit-area`,
          code: 'LINKED_DEALCARD_LOOKUP_FAILED',
          error: '연결된 딜카드 확인에 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
        },
        { status: 503 },
      );
    }

    if (preResolvedDealCardWs?.publishedAt) {
      if (companionAreaReconcile.blocked || companionAreaReconcile.verificationPending) {
        log.warn(
          {
            code: companionAreaReconcile.verificationPending ? 'AREA_VERIFICATION_PENDING' : 'AREA_BAND_MISMATCH',
            phase: 'publish',
          },
          '[im-lite/quick-generate] 422',
        );
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: companionAreaReconcile.verificationPending ? '재확인 대기' : '수정 필요',
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(preResolvedDealCardWs.id)}?focus=dc-unit-area`,
            code: companionAreaReconcile.verificationPending
              ? 'AREA_VERIFICATION_PENDING'
              : 'AREA_BAND_MISMATCH',
            error:
              companionAreaReconcile.brokerComparisonLabel ||
              companionAreaReconcile.reason ||
              '연결된 딜카드와 IM 면적이 일치하지 않아 공개할 수 없습니다.',
            areaResult: companionAreaReconcile,
          },
          { status: 422 },
        );
      }
    }
  }

  const canPublishCompanionDealCard =
    effectiveStatus === 'published' &&
    statutoryReady &&
    dealCardContentGate.ok &&
    !companionAreaReconcile.blocked &&
    !companionAreaReconcile.verificationPending;
  fullDocBody.card4 = card4ForPublic;

  const completenessScore =
    (cleanAddress ? 15 : 0) +
    (priceNum > 0 || isExplicitNegotiable ? 15 : 0) +
    (effectiveLandSqm > 0 ? 15 : 0) +
    (effectiveGfaSqm > 0 ? 15 : 0) +
    (effectiveZoning ? 10 : 0) +
    (safeRentRollWithAreas.length > 0 ? 15 : 0) +
    (defaultPhotos.length > 0 ? 10 : 0) +
    (resolvedPnu ? 5 : 0);

  if (shouldPersistDb) {
    const strictPersist =
      isRealProductionRuntime() || process.env.REQUIRE_WORKSPACE_ITEMS_TABLE === '1';
    try {
      let supabase = sharedServiceSupabase;
      if (!supabase) {
        const { createServiceClient } = await import('@/lib/supabase/service');
        supabase = createServiceClient();
      }
      if (supabase && typeof supabase.from === 'function') {
        const buildSsotPayload = (includeIndexPnu: boolean) => ({
          id: buildingId,
          owner_id: persistedOwnerId,
          created_by_role: 'broker' as const,
          input_type: 'manual_form' as const,
          raw_input: cleanAddress,
          raw_address: cleanAddress,
          area_signal: card4ForPublic.region,
          asset_type: card4ForPublic.use,
          price_band: card4ForPublic.priceBand,
          size_signal: resolvedSizeSignal,
          vacancy_signal: ssotSummary.vacancy_signal,
          status: (effectiveStatus === 'published' ? 'public_signal_ready' : 'draft') as
            | 'public_signal_ready'
            | 'draft',
          layers: {
            completeness_score: completenessScore,
            location: {
              address: cleanAddress,
              raw_address: cleanAddress,
              ...(includeIndexPnu && resolvedPnu
                ? { pnu: resolvedPnu }
                : resolvedPnu
                  ? { canonical_pnu: resolvedPnu }
                  : {}),
            },
            coordinates: resolvedCoords,
            physical: {
              total_floor_area_sqm: effectiveGfaSqm,
              land_area_sqm: effectiveLandSqm,
              zoning: effectiveZoning,
            },
            lease_summary: {
              asking_price_manwon: priceNum,
              total_deposit_manwon: effectiveDepositManwon,
              monthly_rent_total_krw: effectiveMonthlyRentManwon * 10000,
              vacancy_pct: vacancyPct,
            },
          },
        });

        let { error: bErr } = await supabase.from('building_ssot_lite').upsert(buildSsotPayload(true));
        if (bErr) {
          const retryRes = await supabase.from('building_ssot_lite').upsert(buildSsotPayload(false));
          bErr = retryRes.error;
        }
        if (bErr) {
          console.error('[quick-generate] building_ssot_lite upsert error:', bErr.message);
          if (strictPersist) {
            return NextResponse.json(
              { ok: false, error: '매물 기본 정보 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
              { status: 500 },
            );
          }
        }

        let linkedExistingLegacyDealCard = false;
        if (legacyBuildingId && persistedOwnerId) {
          try {
            const linkQuery = supabase
              .from('workspace_items')
              .update({ building_id: buildingId, updated_at: new Date().toISOString() })
              .eq('owner_id', persistedOwnerId)
              .eq('kind', 'dealcard')
              .eq('legacy_id', legacyBuildingId)
              .is('deleted_at', null);
            const linkRes =
              typeof (linkQuery as { select?: (cols: string) => PromiseLike<{ data?: unknown }> })?.select === 'function'
                ? await (linkQuery as { select: (cols: string) => PromiseLike<{ data?: unknown }> }).select('id')
                : await linkQuery;
            const linkedRows = (linkRes as { data?: unknown } | null)?.data;
            if (Array.isArray(linkedRows) && linkedRows.length > 0) {
              linkedExistingLegacyDealCard = true;
            }
          } catch {
            // Non-blocking legacy DealCard back-link sync
          }
        }

        const persistRes = await persistDocumentWorkspaceAndCompanionDealCard({
          supabase,
          strictPersist,
          authUserId: auth.user?.id,
          persistedOwnerId,
          isAdmin,
          buildingId,
          documentId,
          legacyBuildingId,
          linkedExistingLegacyDealCard,
          preResolvedDealCardWs,
          effectiveStatus,
          canPublishCompanionDealCard,
          resolvedTitle,
          cleanAddress,
          priceNum,
          effectiveGfaSqm,
          effectiveLandSqm,
          effectiveZoning,
          effectiveCompletionDate,
          effectiveFloorsAbove,
          effectiveFloorsBelow,
          bcrPct,
          farPct,
          basicImDoc,
          safeRentRollWithAreas,
          mappedFloorLeases,
          resolvedRentRollMeta,
          resolvedExpectedRentRollMeta,
          normalizedExpectedRentRoll,
          parsedExtras,
          brokerExtrasFormInput: body.brokerExtrasForm,
          pptxSections,
          ssotSummary,
          defaultPhotos,
          fullDocBody,
          card4,
          card4ForPublic,
          newSpecificMainPurpose,
          stripBlindIdentifiers,
          statutoryBrokerProfile,
          resolvedPnu,
          posture,
        });
        if (persistRes.errorResponse) return persistRes.errorResponse;
        card4ForPublic = persistRes.updatedCard4ForPublic;
      }
    } catch (persistErr) {
      const errResp = handleQuickGeneratePersistException(persistErr, strictPersist);
      if (errResp) return errResp;
    }
  }

  saveQuickImRecord(
    buildQuickImRecordPayload({
      buildingId,
      documentId,
      persistedOwnerId,
      cleanAddress,
      resolvedTitle,
      priceNum,
      posture,
      resolvedPnu,
      resolvedCoords,
      effectiveOfficialLandPriceWonSqm,
      resolvedParcels,
      effectiveFloorsAbove,
      effectiveFloorsBelow,
      card4ForPublic,
      basicImDoc,
      safeRentRollWithAreas,
      resolvedRentRollMeta,
      resolvedExpectedRentRollMeta,
      effectiveGfaSqm,
      effectiveLandSqm,
      effectiveZoning,
      effectiveCompletionDate,
      handoverNote,
      bcrPct,
      farPct,
      parkingSpaces,
      elevators,
      closingLine,
      mainPurposeInput: body.mainPurpose,
      resolvedDisplayNameVal,
      brokerOfficeObj,
      dbBrokerProfile,
      fullDocBody,
      nowIso,
    }),
  );

  const responsePayload = {
    success: true,
    gateOutcome: '허용' as const,
    buildingId,
    documentId,
    docHash: basicImDoc.docHash,
    card4: card4ForPublic,
    basicImDocument: basicImDoc,
    ...(resolvedPnu ? { pnu: resolvedPnu } : {}),
    ...(resolvedCoords &&
    Number.isFinite(resolvedCoords.lat) &&
    Number.isFinite(resolvedCoords.lng)
      ? { lat: resolvedCoords.lat, lng: resolvedCoords.lng }
      : {}),
    ...(Array.isArray(resolvedParcels) && resolvedParcels.length > 0
      ? { parcels: resolvedParcels }
      : {}),
    ...(Array.isArray(normalizedAxiosHighlights) && normalizedAxiosHighlights.length > 0
      ? { axiosHighlights: normalizedAxiosHighlights }
      : {}),
    ...(generatedReserveHighlights.length > 0
      ? { reserveHighlights: generatedReserveHighlights }
      : {}),
    publishStatus: effectiveStatus,
    status: 'succeeded',
    created_at: nowIso,
  };

  if (scopedIdempotencyKey) {
    while (IDEMPOTENCY_CACHE.size >= MAX_IDEMPOTENCY_CACHE_SIZE) {
      const oldestKey = IDEMPOTENCY_CACHE.keys().next().value;
      if (oldestKey === undefined) break;
      IDEMPOTENCY_CACHE.delete(oldestKey);
    }
    IDEMPOTENCY_CACHE.set(scopedIdempotencyKey, responsePayload);
  }

  return NextResponse.json(responsePayload, { status: 201 });
}
