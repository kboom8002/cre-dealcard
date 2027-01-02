/**
 * @file src/lib/im-lite/quick-generate/document-payload-and-persistence.ts
 * @description Rent-roll metadata parsing, full mobile_im document body assembly,
 * QuickImRecord construction, and document_objects + workspace_items + RAG persistence.
 */

import { NextResponse, after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { brokerExtrasToForm, type BrokerExtras } from '@/domain/building/mobile-im/broker-extras';
import { resolveImDisclosurePolicy } from '@/domain/building/mobile-im/disclosure-policy';
import { indexIMSections } from '@/domain/building/mobile-im/im-embedding-indexer';
import { evaluateRAGIndexingEligibility } from '@/domain/building/mobile-im/rag-hygiene';
import type { RentRollMeta } from '@/domain/building/mobile-im/rentroll-meta';
import { parseRentRollMeta } from '@/domain/building/mobile-im/rentroll-meta-parse';
import type { Card4Data } from '@/lib/deal-card/card4-schema';
import { buildSanitizedDealCardPublicSnapshot } from '@/lib/deal-card/public-snapshot';
import { assertPublishable } from '@/lib/legal/publish-gate';
import { buildSanitizedImPublicSnapshot } from '@/lib/workspace/summary/patch-upsert-im';
import {
  getWorkspaceItemByAnyId,
  upsertWorkspaceItem,
  WorkspaceRepositoryError,
  type WorkspaceItemRecord,
} from '@/lib/workspace/workspace-repository';
import {
  mergeExistingCompanionCard4,
  type MappedFloorLeaseRow,
  type QuickGeneratePhotoRecord,
  type QuickGenerateRentRollRow,
} from './card4-and-markdown-builder';
import { resolveCanonicalCoords } from '@/lib/im-lite/canonical-im-fields';
import type { QuickImRentRollRow } from '@/lib/im-lite/quick-generate-store';
import type { DbBrokerProfileSnapshot } from './existing-building-resolver';
import { filterPersistedPhotosForDb } from './photo-storage-offload';
import { formatCanonicalHighlightKeyPoints } from '@/lib/im-lite/axios-highlights-normalizer';
import {
  computeImLiveFactRevision,
  computeRentFreeAdjustedYieldPct,
  computeRentFreeAnnualDeductionFromRentRoll,
  detectStaleHighlightNumbers,
  type LiveImNumericFacts,
} from '@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers';
import {
  computeRentFreeEffectiveYieldSummary,
  getRentRollRowDepositManwon,
  getRentRollRowMonthlyRentManwon,
  resolveEffectiveRentRollStatus,
  shouldEnforceRentRollYieldCompleteness,
  summarizeRentRollContracts,
} from '@/lib/rent-roll/summarize-contracts';

export async function evaluateQuickGeneratePublishGate(params: {
  body: Record<string, any>;
  authUserId?: string;
  shouldPersistDb: boolean;
  persistedOwnerId: string;
  fullDocBody: any;
  resolvedDisplayNameVal: string;
  brokerOfficeObj: {
    name: string;
    representative: string;
    registrationNo: string;
    phone: string;
    officeAddress: string;
    address: string;
  };
}): Promise<
  | {
      ok: true;
      effectiveStatus: 'draft' | 'published';
      statutoryReady: boolean;
      sharedServiceSupabase: any;
      statutoryBrokerProfile: Record<string, any>;
    }
  | { ok: false; response: NextResponse }
> {
  const {
    body,
    authUserId,
    shouldPersistDb,
    persistedOwnerId,
    fullDocBody,
    resolvedDisplayNameVal,
    brokerOfficeObj,
  } = params;

  const preservePublished = body.preservePublishedSnapshot === true;
  const explicitPublishRequested =
    !preservePublished && (body.publishStatus === 'published' || body.status === 'published');
  const requestedStatus: 'draft' | 'published' =
    preservePublished || body.publishStatus === 'draft' || body.status === 'draft'
      ? 'draft'
      : 'published';
  if (fullDocBody && typeof fullDocBody === 'object') {
    // 헌법 §1 (v1.2): IM은 항상 지번 전체·상세 공개 단일 모드(소유주 연락처만 비공개)로 저장한다.
    const resolvedDisclosure = resolveImDisclosurePolicy(undefined);
    (fullDocBody as any).disclosurePolicy = resolvedDisclosure;
    (fullDocBody as any).disclosure_policy = resolvedDisclosure;
    if (preservePublished) {
      (fullDocBody as any).preservePublishedSnapshot = true;
    }
  }
  let effectiveStatus: 'draft' | 'published' = requestedStatus;
  let statutoryReady = false;
  let sharedServiceSupabase: any = null;

  const effectivePostureForGate = String(
    body.investmentPosture ??
      body.investment_posture ??
      body.posture ??
      (fullDocBody as any)?.investment_posture ??
      (fullDocBody as any)?.investmentPosture ??
      (fullDocBody as any)?.ssot_summary?.investment_posture ??
      '',
  ).trim();

  if (
    explicitPublishRequested &&
    !preservePublished &&
    shouldEnforceRentRollYieldCompleteness(effectivePostureForGate)
  ) {
    const rawRentRollCheck = Array.isArray((fullDocBody as any)?.rent_roll)
      ? (fullDocBody as any).rent_roll
      : Array.isArray(body.rentRoll)
        ? body.rentRoll
        : [];
    const rrCompleteness = summarizeRentRollContracts(rawRentRollCheck);
    if (rrCompleteness.activeLeaseContractCount > 0 && !rrCompleteness.isYieldComputable) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            ok: false,
            code: 'IM_RENTROLL_AMOUNTS_INCOMPLETE',
            error:
              '임대중 호실의 보증금 또는 월세가 비어 있어 확정 수익률이 포함된 고객 공개를 보류했습니다. 비공개 초안으로 저장됩니다.',
            missingDepositContractCount: rrCompleteness.missingDepositContractCount,
            missingRentContractCount: rrCompleteness.missingRentContractCount,
          },
          { status: 422 },
        ),
      };
    }
  }

  if (requestedStatus === 'published' && !preservePublished) {
    const rawHighlights = Array.isArray(body.axiosHighlights)
      ? body.axiosHighlights
      : Array.isArray(body.axios_highlights)
        ? body.axios_highlights
        : Array.isArray((fullDocBody as any)?.axiosHighlights)
          ? (fullDocBody as any).axiosHighlights
          : Array.isArray((fullDocBody as any)?.axios_highlights)
            ? (fullDocBody as any).axios_highlights
            : [];

    if (rawHighlights.length > 0) {
      const rawRentRoll = Array.isArray((fullDocBody as any)?.rent_roll)
        ? (fullDocBody as any).rent_roll
        : Array.isArray(body.rentRoll)
          ? body.rentRoll
          : [];
      const rawExpectedRoll = Array.isArray((fullDocBody as any)?.expected_rent_roll)
        ? (fullDocBody as any).expected_rent_roll
        : Array.isArray(body.expectedRentRoll)
          ? body.expectedRentRoll
          : [];

      const rrSummary = summarizeRentRollContracts(rawRentRoll);
      const expSummary = summarizeRentRollContracts(rawExpectedRoll);
      const docVal =
        (fullDocBody as any)?.basicImDocument?.facts?.valuation ??
        (fullDocBody as any)?.basicImDoc?.facts?.valuation ??
        {};
      const askingPriceManwon =
        Number(
          docVal.askingPriceManwon ??
            body.askingPriceManwon ??
            (fullDocBody as any)?.ssot_summary?.asking_price_manwon ??
            0,
        ) || 0;
      const totalDepositManwon =
        rrSummary.totalUnitCount > 0
          ? rrSummary.totalDepositManwon
          : Number((fullDocBody as any)?.ssot_summary?.total_deposit_manwon ?? 0) || 0;
      const totalRentManwon =
        rrSummary.totalUnitCount > 0
          ? rrSummary.totalMonthlyRentManwon
          : Number((fullDocBody as any)?.ssot_summary?.monthly_rent_total_manwon ?? 0) || 0;

      const calculatedYield =
        Number(docVal.grossYieldPct ?? (fullDocBody as any)?.heroCard?.grossYieldPct ?? 0) ||
        (askingPriceManwon > totalDepositManwon && totalRentManwon > 0
          ? ((totalRentManwon * 12) / (askingPriceManwon - totalDepositManwon)) * 100
          : 0);
      const capRatePct =
        Number(docVal.capRatePct ?? (fullDocBody as any)?.heroCard?.capRateBase ?? 0) ||
        (askingPriceManwon > 0 && totalRentManwon > 0
          ? ((totalRentManwon * 12 * 0.95) / askingPriceManwon) * 100
          : 0);
      const expectedYieldPct =
        rawExpectedRoll.length > 0 &&
        askingPriceManwon > expSummary.totalDepositManwon &&
        expSummary.totalMonthlyRentManwon > 0
          ? ((expSummary.totalMonthlyRentManwon * 12) /
              (askingPriceManwon - expSummary.totalDepositManwon)) *
            100
          : 0;

      const unitFacts = rawRentRoll
        .filter((r: any) => r && resolveEffectiveRentRollStatus(r) === 'occupied')
        .map((r: any) => ({
          floor: String(r.floor || '').trim(),
          unit: String(r.unit || r.unit_label || '').trim(),
          monthlyRentManwon: getRentRollRowMonthlyRentManwon(r),
          depositManwon: getRentRollRowDepositManwon(r),
        }));

      const rfSummaryForGate = computeRentFreeEffectiveYieldSummary(
        rawRentRoll,
        askingPriceManwon,
        totalDepositManwon,
      );
      const rentFreeAnnualDeductionManwon =
        rfSummaryForGate.firstYearDeductionManwon > 0
          ? rfSummaryForGate.firstYearDeductionManwon
          : computeRentFreeAnnualDeductionFromRentRoll(rawRentRoll);
      const rentFreeAdjustedYieldPct =
        rfSummaryForGate.effectiveYieldPct ??
        computeRentFreeAdjustedYieldPct({
          askingPriceManwon,
          totalDepositManwon,
          totalRentManwon,
          rentFreeAnnualDeductionManwon,
        });

      const baseLiveFacts: Omit<LiveImNumericFacts, 'factRevision'> = {
        askingPriceManwon,
        totalDepositManwon,
        totalRentManwon,
        calculatedYield,
        rentFreeAnnualDeductionManwon,
        rentFreeAdjustedYieldPct,
        rentFreeIsOneTimeOrFirstYear: rfSummaryForGate.isOneTimeOrFirstYear,
        rentFreeHasMixedRecurrence: rfSummaryForGate.hasMixedRecurrence,
        steadyStateYieldPct: rfSummaryForGate.steadyStateYieldPct ?? undefined,
        capRatePct,
        expectedYieldPct,
        expectedRentManwon: expSummary.totalMonthlyRentManwon,
        expectedDepositManwon: expSummary.totalDepositManwon,
        unitFacts,
        unconfirmedUnitCount: rrSummary.unconfirmedUnitCount,
      };
      const liveFacts: LiveImNumericFacts = {
        ...baseLiveFacts,
        factRevision: computeImLiveFactRevision(baseLiveFacts),
      };

      const conflicts = rawHighlights
        .map((hl: any, idx: number) => {
          if (!hl || typeof hl !== 'object') return null;
          const res = detectStaleHighlightNumbers(
            {
              headline: String(hl.headline || ''),
              brief: String(hl.brief || ''),
              staleAcknowledgement: hl.staleAcknowledgement,
            },
            liveFacts,
          );
          if (!res.unresolvedStale) return null;
          return {
            index: idx,
            id: typeof hl.id === 'string' && hl.id ? hl.id : `hl-${idx + 1}`,
            staleTokens: res.staleTokens,
          };
        })
        .filter(Boolean) as Array<{ index: number; id: string; staleTokens: string[] }>;

      if (conflicts.length > 0 && explicitPublishRequested) {
        return {
          ok: false,
          response: NextResponse.json(
            {
              ok: false,
              code: 'IM_STALE_HIGHLIGHT_NUMBERS',
              error:
                '핵심 장점 문구에 현재 임대차표·희망가와 다른 정정 전 수치가 남아 있어 발행할 수 없습니다.',
              conflicts,
              staleTokens: conflicts.flatMap((c) => c.staleTokens),
            },
            { status: 422 },
          ),
        };
      }
    }
  }

  if (requestedStatus === 'published' && authUserId) {
    if (shouldPersistDb) {
      try {
        const { createServiceClient } = await import('@/lib/supabase/service');
        sharedServiceSupabase = createServiceClient();
      } catch {
        sharedServiceSupabase = null;
      }
    }
    const statutoryGate = await assertPublishable({
      supabase: sharedServiceSupabase,
      userId: persistedOwnerId,
      kind: 'im',
      itemPayload: fullDocBody,
      brokerMetaOverride: {
        company: brokerOfficeObj.name || undefined,
        officeAddress: brokerOfficeObj.officeAddress || undefined,
        office_address: brokerOfficeObj.officeAddress || undefined,
        phone: brokerOfficeObj.phone || undefined,
        officeRegNumber: brokerOfficeObj.registrationNo || undefined,
        office_reg_number: brokerOfficeObj.registrationNo || undefined,
        representativeName: brokerOfficeObj.representative || undefined,
        representative_name: brokerOfficeObj.representative || undefined,
      },
    });
    statutoryReady = statutoryGate.ok;
    if (!statutoryGate.ok) {
      if (explicitPublishRequested) {
        return {
          ok: false,
          response: NextResponse.json(
            {
              ok: false,
              code: statutoryGate.code,
              error: statutoryGate.message,
              missingFields: statutoryGate.missingFields,
              missingLabels: statutoryGate.missingLabels,
            },
            { status: 422 },
          ),
        };
      }
      effectiveStatus = 'draft';
    }
  }

  const statutoryBrokerProfile = {
    ...brokerOfficeObj,
    company: brokerOfficeObj.name,
    officeName: brokerOfficeObj.name,
    office_name: brokerOfficeObj.name,
    office_address: brokerOfficeObj.officeAddress,
    officeRegNumber: brokerOfficeObj.registrationNo,
    office_reg_number: brokerOfficeObj.registrationNo,
    representativeName: brokerOfficeObj.representative,
    representative_name: brokerOfficeObj.representative,
    representative: brokerOfficeObj.representative,
    displayName: resolvedDisplayNameVal || brokerOfficeObj.representative,
  };

  return {
    ok: true,
    effectiveStatus,
    statutoryReady,
    sharedServiceSupabase,
    statutoryBrokerProfile,
  };
}

export function handleQuickGeneratePersistException(
  persistErr: unknown,
  strictPersist: boolean,
): NextResponse | null {
  if (persistErr instanceof WorkspaceRepositoryError) {
    if (persistErr.status >= 500) {
      console.error(
        '[quick-generate] workspace persistence error:',
        persistErr.code,
        persistErr.message,
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          persistErr.status >= 500
            ? '작업 공간 저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'
            : persistErr.message,
        code: persistErr.code,
      },
      { status: persistErr.status },
    );
  }
  console.error('[quick-generate] Supabase persistence exception:', persistErr);
  if (strictPersist) {
    return NextResponse.json(
      { ok: false, error: '데이터베이스 저장 중 오류가 발생했습니다.' },
      { status: 500 },
    );
  }
  return null;
}

export function parseQuickGenerateRentRollMetas(
  body: Record<string, any>,
  userId: string,
):
  | {
      ok: true;
      resolvedRentRollMeta?: RentRollMeta;
      resolvedExpectedRentRollMeta?: RentRollMeta;
    }
  | { ok: false; response: NextResponse } {
  const parsedRentRollMetaRes = parseRentRollMeta(body.rent_roll_meta ?? body.rentRollMeta);
  if (!parsedRentRollMetaRes.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: parsedRentRollMetaRes.error }, { status: 400 }),
    };
  }
  let resolvedRentRollMeta: RentRollMeta | undefined = parsedRentRollMetaRes.value;
  if (resolvedRentRollMeta?.area_unit_override) {
    resolvedRentRollMeta = {
      ...resolvedRentRollMeta,
      area_unit_override: {
        reason: resolvedRentRollMeta.area_unit_override.reason,
        by: userId,
        at: new Date().toISOString(),
      },
    };
  }

  const parsedExpectedRentRollMetaRes = parseRentRollMeta(
    body.expected_rent_roll_meta ?? body.expectedRentRollMeta,
  );
  if (!parsedExpectedRentRollMetaRes.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: parsedExpectedRentRollMetaRes.error }, { status: 400 }),
    };
  }
  let resolvedExpectedRentRollMeta: RentRollMeta | undefined = parsedExpectedRentRollMetaRes.value;
  if (resolvedExpectedRentRollMeta?.area_unit_override) {
    resolvedExpectedRentRollMeta = {
      ...resolvedExpectedRentRollMeta,
      area_unit_override: {
        reason: resolvedExpectedRentRollMeta.area_unit_override.reason,
        by: userId,
        at: new Date().toISOString(),
      },
    };
  }

  return { ok: true, resolvedRentRollMeta, resolvedExpectedRentRollMeta };
}

export function assembleQuickGenerateFullDocBody(params: {
  resolvedTitle: string;
  cleanAddress: string;
  resolvedPnu: string;
  resolvedAllPnus: string[];
  resolvedCoords?: { lat: number; lng: number };
  legacyPosture: string;
  basicImDoc: any;
  card4: Card4Data;
  safeRentRollWithAreas: ReadonlyArray<QuickGenerateRentRollRow>;
  mappedFloorLeases: MappedFloorLeaseRow[];
  resolvedRentRollMeta?: RentRollMeta;
  resolvedExpectedRentRollMeta?: RentRollMeta;
  normalizedExpectedRentRoll: ReadonlyArray<QuickGenerateRentRollRow>;
  ssotSummary: Record<string, any>;
  mergedEnrichment?: Record<string, any>;
  normalizedAxiosHighlights?: Array<{ headline: string; brief: string; tone: string }>;
  handoverNote: unknown;
  canonicalUse: string;
  derivedRegion: string;
  exactEokDisplay: string;
  exactEokNum: number;
  effectiveLandSqm: number;
  effectiveGfaSqm: number;
  effectiveZoning: string;
  parkingSpaces: number;
  elevators: number;
  defaultPoints: [string, string, string];
  defaultPhotos: ReadonlyArray<QuickGeneratePhotoRecord>;
  pptxSections: Array<{ section_type: string; title: string; markdown: string }>;
  resolvedParcels: any;
  closingLine: string;
  parsedExtras?: BrokerExtras;
  memoDepositHint?: { manwon?: number; label?: string } | null;
  estimatedMonthlyMgmtFeeManwon?: number | null;
  resolvedDisplayNameVal: string;
  brokerOfficeObj: {
    name: string;
    representative: string;
    registrationNo: string;
    phone: string;
    officeAddress: string;
    address: string;
  };
  nowIso: string;
}) {
  const {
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
    handoverNote,
    canonicalUse,
    derivedRegion,
    exactEokDisplay,
    exactEokNum,
    effectiveLandSqm,
    effectiveGfaSqm,
    effectiveZoning,
    parkingSpaces,
    elevators,
    defaultPoints,
    defaultPhotos,
    pptxSections,
    resolvedParcels,
    closingLine,
    parsedExtras,
    memoDepositHint,
    estimatedMonthlyMgmtFeeManwon,
    resolvedDisplayNameVal,
    brokerOfficeObj,
    nowIso,
  } = params;

  return {
    schemaVersion: '3.0',
    tier: 'basic',
    preset: 'credeal_basic',
    releaseTier: 'fact_om',
    buildingName: resolvedTitle,
    resolved_address: cleanAddress,
    pnu: resolvedPnu,
    ...(resolvedAllPnus.length > 0 ? { pnus: resolvedAllPnus } : {}),
    coordinates: resolvedCoords,
    investment_posture: legacyPosture,
    posture: legacyPosture,
    dataGrade: 'A',
    basicImDocument: basicImDoc,
    card4,
    rent_roll: safeRentRollWithAreas,
    floor_leases: mappedFloorLeases,
    ...(resolvedRentRollMeta ? { rent_roll_meta: resolvedRentRollMeta } : {}),
    ...(resolvedExpectedRentRollMeta
      ? { expected_rent_roll_meta: resolvedExpectedRentRollMeta }
      : {}),
    ...(normalizedExpectedRentRoll.length > 0
      ? { expected_rent_roll: normalizedExpectedRentRoll }
      : {}),
    ssot_summary: ssotSummary,
    ...(mergedEnrichment ? { enrichment: mergedEnrichment } : {}),
    ...(normalizedAxiosHighlights
      ? {
          axios_highlights: normalizedAxiosHighlights,
          axiosHighlights: normalizedAxiosHighlights,
        }
      : {}),
    ...(handoverNote
      ? { handover_note: String(handoverNote), handoverNote: String(handoverNote) }
      : {}),
    heroCard: {
      assetType: canonicalUse,
      areaSignal: derivedRegion,
      address: cleanAddress,
      askingPriceDisplay: exactEokDisplay,
      askingPriceBil: exactEokNum,
      capRateBase: basicImDoc.facts.valuation.capRatePct,
      grossYieldPct: basicImDoc.facts.valuation.grossYieldPct,
      posture: legacyPosture,
      landArea: effectiveLandSqm,
      landAreaM2: effectiveLandSqm,
      totalArea: effectiveGfaSqm,
      totalGrossAreaSqm: effectiveGfaSqm,
      zoningDistrict: effectiveZoning,
      parkingCount: parkingSpaces,
      elevatorCount: elevators,
      keyPoints: (() => {
        const formatted = formatCanonicalHighlightKeyPoints(normalizedAxiosHighlights);
        return formatted.length > 0 ? formatted : defaultPoints;
      })(),
    },
    photos_v2: defaultPhotos,
    photos: defaultPhotos,
    photo_urls: defaultPhotos.map((p: any) => p.url),
    sections: pptxSections,
    ...(resolvedParcels ? { parcels: resolvedParcels } : {}),
    ...(closingLine ? { closingLine, closing_line: closingLine } : {}),
    ...(parsedExtras ? { broker_extras: parsedExtras } : {}),
    ...(memoDepositHint && typeof memoDepositHint === 'object' && memoDepositHint.label
      ? { memo_deposit_hint: memoDepositHint, memoDepositHint }
      : {}),
    ...(typeof estimatedMonthlyMgmtFeeManwon === 'number' &&
    Number.isFinite(estimatedMonthlyMgmtFeeManwon) &&
    estimatedMonthlyMgmtFeeManwon > 0
      ? {
          estimated_monthly_mgmt_fee_manwon: estimatedMonthlyMgmtFeeManwon,
          estimatedMonthlyMgmtFeeManwon,
        }
      : {}),
    broker_contact: {
      name: resolvedDisplayNameVal || brokerOfficeObj.representative,
      company: brokerOfficeObj.name,
      phone: brokerOfficeObj.phone,
      officeAddress: brokerOfficeObj.officeAddress,
      office_address: brokerOfficeObj.officeAddress,
      registration_no: brokerOfficeObj.registrationNo,
      brokerName: resolvedDisplayNameVal || brokerOfficeObj.representative,
      representativeName: brokerOfficeObj.representative,
      representative_name: brokerOfficeObj.representative,
      representative: brokerOfficeObj.representative,
      brokerageName: brokerOfficeObj.name,
      brokerPhone: brokerOfficeObj.phone,
      registrationNo: brokerOfficeObj.registrationNo,
      ...(closingLine ? { closingLine, closing_line: closingLine } : {}),
    },
    generated_at: nowIso,
    approved_at: nowIso,
  };
}

export function buildQuickImRecordPayload(params: {
  buildingId: string;
  documentId: string;
  persistedOwnerId: string;
  cleanAddress: string;
  resolvedTitle: string;
  priceNum: number;
  posture: string;
  resolvedPnu: string;
  resolvedCoords?: { lat: number; lng: number };
  effectiveOfficialLandPriceWonSqm: number;
  resolvedParcels: any;
  effectiveFloorsAbove: number;
  effectiveFloorsBelow: number;
  card4ForPublic: Card4Data;
  basicImDoc: any;
  safeRentRollWithAreas: ReadonlyArray<QuickGenerateRentRollRow>;
  resolvedRentRollMeta?: RentRollMeta;
  resolvedExpectedRentRollMeta?: RentRollMeta;
  effectiveGfaSqm: number;
  effectiveLandSqm: number;
  effectiveZoning: string;
  effectiveCompletionDate: string;
  handoverNote: unknown;
  bcrPct: number;
  farPct: number;
  parkingSpaces: number;
  elevators: number;
  closingLine: string;
  mainPurposeInput: unknown;
  resolvedDisplayNameVal: string;
  brokerOfficeObj: {
    name: string;
    representative: string;
    registrationNo: string;
    phone: string;
    officeAddress: string;
    address: string;
  };
  dbBrokerProfile: DbBrokerProfileSnapshot | null;
  fullDocBody: any;
  nowIso: string;
}) {
  const {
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
    mainPurposeInput,
    resolvedDisplayNameVal,
    brokerOfficeObj,
    dbBrokerProfile,
    fullDocBody,
    nowIso,
  } = params;

  return {
    buildingId,
    documentId,
    ownerId: persistedOwnerId,
    address: cleanAddress,
    buildingName: resolvedTitle,
    askingPriceManwon: priceNum,
    posture,
    pnu: resolvedPnu || undefined,
    coordinates: resolvedCoords,
    officialLandPriceWonSqm: effectiveOfficialLandPriceWonSqm,
    ...(resolvedParcels ? { parcels: resolvedParcels } : {}),
    floorsAbove: effectiveFloorsAbove,
    floorsBelow: effectiveFloorsBelow,
    card4: card4ForPublic,
    basicImDoc,
    rentRoll: safeRentRollWithAreas.map(
      (r): QuickImRentRollRow => ({
        ...(r as unknown as QuickImRentRollRow),
        floor: String(r.floor ?? ''),
        use: String(r.use ?? ''),
        depositManwon: Number(r.depositManwon ?? r.deposit_manwon ?? 0) || 0,
        monthlyRentManwon: Number(r.monthlyRentManwon ?? r.monthly_rent_manwon ?? r.rent_manwon ?? 0) || 0,
        status: (r.status ?? 'unconfirmed') as QuickImRentRollRow['status'],
      }),
    ),
    ...(resolvedRentRollMeta ? { rentRollMeta: resolvedRentRollMeta } : {}),
    ...(resolvedExpectedRentRollMeta ? { expectedRentRollMeta: resolvedExpectedRentRollMeta } : {}),
    specs: {
      gfaSqm: effectiveGfaSqm,
      landAreaSqm: effectiveLandSqm,
      zoning: effectiveZoning,
      completionDate: effectiveCompletionDate,
      handoverNote: handoverNote ? String(handoverNote) : undefined,
      floorsAbove: effectiveFloorsAbove,
      floorsBelow: effectiveFloorsBelow,
      officialLandPriceWonSqm: effectiveOfficialLandPriceWonSqm,
      bcrPct,
      farPct,
      parkingSpaces,
      elevators,
      ...(resolvedParcels ? { parcels: resolvedParcels } : {}),
      ...(closingLine ? { closingLine } : {}),
      ...(mainPurposeInput ? { mainPurpose: String(mainPurposeInput) } : {}),
    },
    brokerProfile: {
      displayName: resolvedDisplayNameVal || brokerOfficeObj.representative,
      representativeName: brokerOfficeObj.representative,
      officeAddress: brokerOfficeObj.officeAddress || undefined,
      company: brokerOfficeObj.name,
      phone: brokerOfficeObj.phone,
      registrationNo: brokerOfficeObj.registrationNo,
      licenseNo: dbBrokerProfile?.licenseNo,
      tagline: dbBrokerProfile?.tagline,
      slug: dbBrokerProfile?.slug,
      photoUrl: dbBrokerProfile?.photoUrl,
      specialtyRegions: dbBrokerProfile?.specialtyRegions,
      specialtyAssets: dbBrokerProfile?.specialtyAssets,
      bio: dbBrokerProfile?.bio,
    },
    ...(fullDocBody?.disclosurePolicy ? { disclosurePolicy: fullDocBody.disclosurePolicy } : {}),
    ...(fullDocBody?.preservePublishedSnapshot ? { preservePublishedSnapshot: true } : {}),
    fullDocBody,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function persistDocumentWorkspaceAndCompanionDealCard(params: {
  supabase: any;
  strictPersist: boolean;
  authUserId?: string;
  persistedOwnerId: string;
  isAdmin: boolean;
  buildingId: string;
  documentId: string;
  legacyBuildingId: string | null;
  linkedExistingLegacyDealCard: boolean;
  preResolvedDealCardWs: WorkspaceItemRecord | null;
  effectiveStatus: 'draft' | 'published';
  canPublishCompanionDealCard: boolean;
  resolvedTitle: string;
  cleanAddress: string;
  priceNum: number;
  effectiveGfaSqm: number;
  effectiveLandSqm: number;
  effectiveZoning: string;
  effectiveCompletionDate: string;
  effectiveFloorsAbove: number;
  effectiveFloorsBelow: number;
  bcrPct: number;
  farPct: number;
  basicImDoc: any;
  safeRentRollWithAreas: ReadonlyArray<QuickGenerateRentRollRow>;
  mappedFloorLeases: MappedFloorLeaseRow[];
  resolvedRentRollMeta?: RentRollMeta;
  resolvedExpectedRentRollMeta?: RentRollMeta;
  normalizedExpectedRentRoll: ReadonlyArray<QuickGenerateRentRollRow>;
  parsedExtras?: BrokerExtras;
  brokerExtrasFormInput: unknown;
  pptxSections: Array<{ section_type: string; title: string; markdown: string }>;
  ssotSummary: Record<string, any>;
  defaultPhotos: ReadonlyArray<QuickGeneratePhotoRecord>;
  fullDocBody: any;
  card4: Card4Data;
  card4ForPublic: Card4Data;
  newSpecificMainPurpose: string;
  stripBlindIdentifiers: (
    raw: string,
    buildingReplacement?: string,
    tenantReplacement?: string,
  ) => string;
  statutoryBrokerProfile: Record<string, any>;
  resolvedPnu: string;
  posture: string;
}): Promise<{ errorResponse?: NextResponse; updatedCard4ForPublic: Card4Data }> {
  const {
    supabase,
    strictPersist,
    authUserId,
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
    brokerExtrasFormInput,
    pptxSections,
    ssotSummary,
    defaultPhotos,
    fullDocBody,
    card4,
    newSpecificMainPurpose,
    stripBlindIdentifiers,
    statutoryBrokerProfile,
    resolvedPnu,
    posture,
  } = params;
  let card4ForPublic = params.card4ForPublic;

  const { stripHeavyBase64ForDb } = await import('@/lib/supabase/jsonb-diet');
  const dbDocBody = stripHeavyBase64ForDb({
    ...fullDocBody,
    cadastralMapImage: undefined,
  });
  const persistedPhotos = filterPersistedPhotosForDb(defaultPhotos);
  dbDocBody.photos = persistedPhotos;
  dbDocBody.photos_v2 = persistedPhotos;
  dbDocBody.photo_urls = persistedPhotos.map((p: any) => p.url);

  const { error: dErr } = await supabase.from('document_objects').insert({
    id: documentId,
    owner_id: authUserId || null,
    source_type: 'building_ssot_lite',
    source_id: buildingId,
    building_id: buildingId,
    document_type: 'mobile_im',
    visibility: 'public_blind',
    status: effectiveStatus,
    title: resolvedTitle,
    body: dbDocBody,
  });
  if (dErr) {
    console.error('[quick-generate] document_objects insert error:', dErr.message);
    if (strictPersist) {
      return {
        errorResponse: NextResponse.json(
          { ok: false, error: 'IM 문서 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
          { status: 500 },
        ),
        updatedCard4ForPublic: card4ForPublic,
      };
    }
  }

  const resolvedBrokerExtrasForm =
    brokerExtrasFormInput && typeof brokerExtrasFormInput === 'object'
      ? brokerExtrasFormInput
      : parsedExtras
        ? brokerExtrasToForm(parsedExtras)
        : undefined;

  const wsCanonicalCoords = resolveCanonicalCoords(fullDocBody, ssotSummary);
  const imWorkspacePayload: Record<string, any> = {
    ...dbDocBody,
    ...(dbDocBody?.axios_highlights || dbDocBody?.axiosHighlights
      ? {
          axios_highlights: dbDocBody.axios_highlights ?? dbDocBody.axiosHighlights,
          axiosHighlights: dbDocBody.axiosHighlights ?? dbDocBody.axios_highlights,
        }
      : {}),
    ...(resolvedPnu ? { pnu: resolvedPnu } : {}),
    ...(wsCanonicalCoords
      ? { lat: wsCanonicalCoords.lat, lng: wsCanonicalCoords.lng, coordinates: wsCanonicalCoords }
      : {}),
    title: resolvedTitle,
    address: cleanAddress,
    investmentPosture: posture,
    ...(dbDocBody?.handoverNote || dbDocBody?.handover_note
      ? {
          handoverNote: String(dbDocBody.handoverNote ?? dbDocBody.handover_note),
          handover_note: String(dbDocBody.handover_note ?? dbDocBody.handoverNote),
        }
      : {}),
    askingPriceManwon: priceNum,
    gfaSqm: effectiveGfaSqm,
    landAreaSqm: effectiveLandSqm,
    zoning: effectiveZoning,
    completionDate: effectiveCompletionDate,
    floorsAbove: effectiveFloorsAbove,
    floorsBelow: effectiveFloorsBelow,
    bcrPct,
    farPct,
    grossYieldPct: basicImDoc.facts.valuation.grossYieldPct,
    capRatePct: basicImDoc.facts.valuation.capRatePct,
    rentRoll: safeRentRollWithAreas,
    floor_leases: mappedFloorLeases,
    ...(resolvedRentRollMeta ? { rent_roll_meta: resolvedRentRollMeta } : {}),
    ...(resolvedExpectedRentRollMeta
      ? { expected_rent_roll_meta: resolvedExpectedRentRollMeta }
      : {}),
    ...(normalizedExpectedRentRoll.length > 0
      ? { expectedRentRoll: normalizedExpectedRentRoll }
      : {}),
    ...(parsedExtras ? { broker_extras: parsedExtras } : {}),
    ...(resolvedBrokerExtrasForm ? { brokerExtrasForm: resolvedBrokerExtrasForm } : {}),
    sections: pptxSections,
    basicImDocument: basicImDoc,
    ssot_summary: ssotSummary,
  };

  const ownerScopeForIm = isAdmin ? undefined : persistedOwnerId;
  const existingImWs =
    effectiveStatus === 'draft'
      ? await getWorkspaceItemByAnyId(supabase, buildingId, 'im', ownerScopeForIm).catch(
          () => null,
        )
      : null;
  const keepPublishedLive = existingImWs?.status === 'published';

  const savedImWs = await upsertWorkspaceItem(supabase, {
    id: keepPublishedLive && existingImWs?.id ? existingImWs.id : documentId,
    buildingId,
    ownerId: persistedOwnerId,
    isAdmin,
    kind: 'im',
    status: effectiveStatus === 'published' || keepPublishedLive ? 'published' : 'draft',
    title: keepPublishedLive && existingImWs?.title ? existingImWs.title : resolvedTitle,
    address: keepPublishedLive && existingImWs?.address ? existingImWs.address : cleanAddress,
    priceBand:
      keepPublishedLive && existingImWs?.priceBand ? existingImWs.priceBand : card4.priceBand,
    draftPayload: imWorkspacePayload,
    ...(effectiveStatus === 'published'
      ? { publishedSnapshot: buildSanitizedImPublicSnapshot(imWorkspacePayload) }
      : keepPublishedLive && existingImWs?.publishedSnapshot
        ? { publishedSnapshot: existingImWs.publishedSnapshot }
        : {}),
    docHash: basicImDoc.docHash,
  });

  // Self-heal any orphan legacy `im-${buildingId}` duplicate row for this building so
  // old camelCase payloads never shadow the newly generated IM (V3-01 & P-01).
  try {
    const legacyImAlias = `im-${buildingId}`;
    const cleanupIso = new Date().toISOString();
    const wsTbl = supabase.from('workspace_items');
    if (savedImWs.item?.id && typeof wsTbl?.update === 'function') {
      const cleanupQ = wsTbl
        .update({ status: 'archived', deleted_at: cleanupIso, updated_at: cleanupIso })
        ?.eq?.('owner_id', persistedOwnerId)
        ?.eq?.('kind', 'im')
        ?.eq?.('legacy_id', legacyImAlias)
        ?.neq?.('id', savedImWs.item.id);
      if (cleanupQ && typeof cleanupQ.then === 'function') {
        await cleanupQ;
      }
    }
  } catch {
    // Non-blocking cleanup
  }

  let existingDealCardWs: WorkspaceItemRecord | null = preResolvedDealCardWs;
  if (!existingDealCardWs) {
    const ownerScope = isAdmin ? undefined : persistedOwnerId;
    existingDealCardWs =
      (await getWorkspaceItemByAnyId(supabase, buildingId, 'dealcard', ownerScope).catch(
        () => null,
      )) ||
      (legacyBuildingId
        ? await getWorkspaceItemByAnyId(
            supabase,
            legacyBuildingId,
            'dealcard',
            ownerScope,
          ).catch(() => null)
        : null);
  }

  const companionDealCardAlreadyDeleted = Boolean(
    existingDealCardWs &&
      (existingDealCardWs.status === 'archived' || Boolean(existingDealCardWs.deletedAt)),
  );

  if ((!linkedExistingLegacyDealCard || existingDealCardWs) && !companionDealCardAlreadyDeleted) {
    const companionCard4 = existingDealCardWs
      ? mergeExistingCompanionCard4({
          existingWs: existingDealCardWs,
          generatedCard4: card4ForPublic,
          newSpecificMainPurpose,
          cleanAddress,
          resolvedTitle,
          stripBlindIdentifiers,
        })
      : card4ForPublic;
    if (existingDealCardWs) {
      card4ForPublic = companionCard4;
      fullDocBody.card4 = companionCard4;
    }
    const preservedStatus = existingDealCardWs
      ? existingDealCardWs.status === 'published' || existingDealCardWs.status === 'sent'
        ? ('sent' as const)
        : existingDealCardWs.status === 'archived'
          ? ('archived' as const)
          : ('draft' as const)
      : canPublishCompanionDealCard
        ? ('sent' as const)
        : ('draft' as const);
    const existingDraftObj =
      existingDealCardWs?.draftPayload && typeof existingDealCardWs.draftPayload === 'object'
        ? existingDealCardWs.draftPayload
        : {};
    const existingBrokerProfile =
      existingDealCardWs?.draftPayload &&
      typeof existingDealCardWs.draftPayload === 'object' &&
      (existingDealCardWs.draftPayload as Record<string, any>).brokerProfile &&
      typeof (existingDealCardWs.draftPayload as Record<string, any>).brokerProfile === 'object'
        ? ((existingDealCardWs.draftPayload as Record<string, any>).brokerProfile as Record<string, any>)
        : {};
    // L9-P01-F02: 기존 대표자명/법정 정보를 IM 저장 시 빈 값으로 덮어쓰지 않도록 보존
    const mergedBrokerProfile = {
      ...existingBrokerProfile,
      ...statutoryBrokerProfile,
      representativeName:
        statutoryBrokerProfile.representativeName ||
        existingBrokerProfile.representativeName ||
        existingBrokerProfile.representative_name ||
        '',
      representative_name:
        statutoryBrokerProfile.representative_name ||
        existingBrokerProfile.representative_name ||
        existingBrokerProfile.representativeName ||
        '',
      representative:
        statutoryBrokerProfile.representative ||
        existingBrokerProfile.representative ||
        existingBrokerProfile.representativeName ||
        '',
    };
    // L9-P01-F02 / P02-F05 / P03-F02: 이미 고객 공개된 딜카드는 IM 저장만으로 publishedSnapshot(제목/대표자/면적/배지)을
    // 말없이 교체하지 않고 기존 공개 스냅샷을 보존한다.
    const preserveExistingPublishedSnapshot = Boolean(
      existingDealCardWs &&
        preservedStatus === 'sent' &&
        existingDealCardWs.publishedSnapshot &&
        typeof existingDealCardWs.publishedSnapshot === 'object',
    );
    await upsertWorkspaceItem(supabase, {
      ...(existingDealCardWs?.id ? { id: existingDealCardWs.id } : {}),
      buildingId,
      ...(legacyBuildingId
        ? { legacyId: legacyBuildingId }
        : existingDealCardWs?.legacyId
          ? { legacyId: existingDealCardWs.legacyId }
          : {}),
      ownerId: persistedOwnerId,
      isAdmin,
      kind: 'dealcard',
      status: preservedStatus,
      title: existingDealCardWs?.title && preservedStatus === 'sent'
        ? existingDealCardWs.title
        : companionCard4.headline || `${companionCard4.region} ${companionCard4.use}`.trim(),
      address: companionCard4.region,
      priceBand: companionCard4.priceBand,
      draftPayload: {
        ...existingDraftObj,
        card4: companionCard4,
        brokerProfile: mergedBrokerProfile,
      },
      publishedSnapshot: existingDealCardWs
        ? preservedStatus === 'sent'
          ? preserveExistingPublishedSnapshot
            ? existingDealCardWs.publishedSnapshot
            : canPublishCompanionDealCard
              ? buildSanitizedDealCardPublicSnapshot({
                  card4: companionCard4,
                  brokerProfile: mergedBrokerProfile,
                })
              : (existingDealCardWs.publishedSnapshot ?? null)
          : null
        : canPublishCompanionDealCard
          ? buildSanitizedDealCardPublicSnapshot({
              card4: companionCard4,
              brokerProfile: mergedBrokerProfile,
            })
          : null,
      docHash: companionCard4.card4_hash,
    });
  }

  const { pruneSupersededDocumentObjects } = await import(
    '@/lib/supabase/prune-document-objects'
  );
  await pruneSupersededDocumentObjects(supabase, buildingId, 'mobile_im', 2);
  try {
    revalidatePath(`/im-lite/${buildingId}`);
  } catch {
    // Non-blocking outside Next.js request context (e.g. unit tests)
  }

  if (!dErr) {
    const fullMarkdownForRag = pptxSections.map((s) => `[${s.title}]\n${s.markdown}`).join('\n\n');
    const ragGate = evaluateRAGIndexingEligibility({
      id: documentId,
      buildingId,
      status: effectiveStatus,
      isBrokerApproved: effectiveStatus === 'published',
      content: fullMarkdownForRag,
      assetType: card4.use,
      regionCode: resolvedPnu ? resolvedPnu.slice(0, 5) : undefined,
    });
    if (ragGate.eligibleForIndexing) {
      try {
        after(async () => {
          try {
            await indexIMSections(supabase as any, buildingId, pptxSections as any, {
              status: effectiveStatus,
              brokerApproved: true,
              assetType: card4.use,
              address: cleanAddress,
              posture,
              documentId,
            });
          } catch {
            // Non-blocking vector store indexing
          }
        });
      } catch {
        // Safe fallback when invoked outside Next.js request async context
      }
    }
  }

  return { updatedCard4ForPublic: card4ForPublic };
}
