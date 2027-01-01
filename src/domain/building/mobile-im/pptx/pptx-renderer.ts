/**
 * @file pptx-renderer.ts
 * @description CREDEAL PPTX 렌더러 — 슬림 오케스트레이터
 *
 * 기존 17개 build*Slide 메서드를 전면 교체.
 * imlib.ts 컴포넌트 + 아키타입 레지스트리 + 덱 시퀀서로 동작.
 */
import PptxGenJS from 'pptxgenjs';
import { createHash } from 'crypto';
import {
  getPptxThemeAsync,
  applyBasicSkin,
  applyEditorialEdition,
  DEFAULT_PPTX_PRESET,
  type PptxThemeTokens,
} from './pptx-theme';
import { applyBasicBrand } from './brand-skin';
import { SLIDE_ARCHETYPE_REGISTRY, type ArchetypeInput } from './archetypes';
import { buildDeckSequence, buildProDeckSequence, type DeckSequenceInput, type SlideSpec } from './deck-sequencer';
import { BASIC_IM_EXCLUSION, BASIC_IM_ALLOWED } from './basic-im-contract';
import {
  buildImLayoutContext,
  resolveBasicImLayoutProfile,
  resolveEffectiveEditorialEdition,
} from './basic-im-layout-profile';
import { bindSectionData } from './data-binder';
import { validateTextBudgets } from './text-budget';
import type { InvestmentPosture } from '@/domain/ontology';
import { resolvePhotos } from '../photo-url-transformer';
import { planGallerySlides } from './gallery-planner';
import {
  BROKER_IMAGE_CATEGORIES,
  deriveBrokerAvailability,
  readBrokerExtras,
} from './broker-extras-slides';

import { withThemeIsolation, setDealRibbonText } from './imlib';
import { validateLayout } from './layout-validator';
import { validateYield, type Yield } from './yield-object';
import { buildProEvictionData } from './binder/pro-eviction';
import { addFallbackContent, resetFallbackTracker, parseInlineMarkdown } from './pptx-markdown-fallback';
import { brokerMemoTextOf } from './binder/broker-memo-facts';
import { resolveDualLineAddress } from './address-display';
import { sanitizeCoverTitleText, formatBasicCoverTitle } from './builders/cover-title-builder';
import { applyStudioThemeOverrides, applyStudioSlideOverrides } from './studio-overrides-applier';
import { splitFloorAndUnit } from '../floor-unit-resolver';
import { bindV25PostureViewModels } from './binder/v25-posture-binder';
import type { DeckBuildContext } from './binder/deck-build-context';
import { bindEditionRibbonAndRentRollFinish, applyDeckDisclosurePolicy } from './binder/finalize-deck-binder';
import { bindBuildingPhotoLandCalloutCadastral, bindBrokerExtrasLandAndRentRoll } from './binder/land-rentroll-binder';
import { bindBuildingStandardSpecsAndPrice } from './binder/building-standard-specs-binder';
import { bindBuildingOverviewBasicSpecs } from './binder/building-overview-binder';
import { bindLocationSections } from './binder/location-binder';
import { bindYieldFormulaSection, bindSummarySection } from './binder/yield-summary-binder';
import { bindClosingSection, bindGallerySections } from './binder/closing-gallery-binder';
import {
  IM_DISCLOSURE_POLICY_IMPL_VERSION,
  extractExplicitImDisclosurePolicyFromBody,
  resolveImDisclosurePolicy,
} from '../disclosure-policy';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('pptx-renderer');


export { resetFallbackTracker, addFallbackContent, parseInlineMarkdown, sanitizeCoverTitleText, formatBasicCoverTitle };

import type { MobileImPptxInput, PreparedSlideDeck, MobileImPptxOutput } from './pptx-renderer-types';
export type { MobileImPptxInput, PreparedSlideDeck, MobileImPptxOutput };

const MAX_CONCURRENT_PPTX_RENDERS =
  process.env.NODE_ENV === 'test'
    ? 8
    : Number(process.env.PPTX_MAX_CONCURRENT_RENDERS || 2);

let activePptxRenders = 0;
const pptxRenderWaitQueue: Array<() => void> = [];

function resolveMaxConcurrentPptxRenders(): number {
  const envOverride = process.env.PPTX_MAX_CONCURRENT_RENDERS;
  if (envOverride !== undefined && envOverride !== '') {
    const parsed = Number(envOverride);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return Math.floor(parsed);
    }
  }
  return Number.isFinite(MAX_CONCURRENT_PPTX_RENDERS) && MAX_CONCURRENT_PPTX_RENDERS >= 1
    ? Math.floor(MAX_CONCURRENT_PPTX_RENDERS)
    : 2;
}

export function getPptxRenderSemaphoreStats(): {
  active: number;
  queued: number;
  maxConcurrency: number;
} {
  return {
    active: activePptxRenders,
    queued: pptxRenderWaitQueue.length,
    maxConcurrency: resolveMaxConcurrentPptxRenders(),
  };
}

async function acquirePptxRenderSlot(): Promise<() => void> {
  const maxConcurrency = resolveMaxConcurrentPptxRenders();
  if (activePptxRenders < maxConcurrency) {
    activePptxRenders += 1;
  } else {
    await new Promise<void>((resolve) => {
      pptxRenderWaitQueue.push(resolve);
    });
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const currentLimit = resolveMaxConcurrentPptxRenders();
    if (activePptxRenders <= currentLimit && pptxRenderWaitQueue.length > 0) {
      const next = pptxRenderWaitQueue.shift()!;
      next();
    } else {
      activePptxRenders = Math.max(0, activePptxRenders - 1);
    }
  };
}

const MAX_APPROVED_PPTX_CACHE_ENTRIES = 24;
const approvedPptxBinaryCache = new Map<string, MobileImPptxOutput>();

export function computeApprovedRenderCacheKey(input: MobileImPptxInput): string | null {
  if (process.env.PPTX_DISABLE_BINARY_CACHE === '1') return null;
  if (process.env.DEPRECATE_LEGACY_WRITES === 'true') return null;
  if (input.grade === 'D') return null;
  if (input.watermark) return null;
  const body = (input.doc?.body ?? {}) as Record<string, any>;
  const approvedAt = typeof body.approved_at === 'string' ? body.approved_at.trim() : '';
  if (!approvedAt) return null;

  const ssot = (body.ssot_summary ?? {}) as Record<string, any>;
  const resolvedDisclosurePolicy = input.disclosurePolicy
    ? resolveImDisclosurePolicy(input.disclosurePolicy)
    : extractExplicitImDisclosurePolicyFromBody(body) ?? null;
  const docId =
    input.docId ??
    (input.doc as { id?: string } | undefined)?.id ??
    body.doc_id ??
    body.document_id ??
    null;
  const revisionKey =
    input.revisionKey ??
    body.revision_key ??
    body.revisionKey ??
    (input.doc as { updated_at?: string } | undefined)?.updated_at ??
    body.updated_at ??
    approvedAt;
  const grantScope =
    input.grantScope ??
    body.grant_scope ??
    body.grantScope ??
    (input.isPro ? 'pro_grant' : 'public_lite');

  const signaturePayload = {
    buildingId: input.buildingId ?? null,
    docId,
    revisionKey,
    grantScope,
    policyImplVersion: IM_DISCLOSURE_POLICY_IMPL_VERSION,
    isPro: Boolean(input.isPro),
    preset: input.preset ?? null,
    editorialEdition:
      input.editorialEdition ??
      body?._studioThemeOverrides?.editorialEdition ??
      body?.editorialEdition ??
      null,
    layoutProfile: resolveBasicImLayoutProfile(body),
    visualPreset: input.visualPreset ?? null,
    brandAccent: input.brandAccent ?? null,
    logoUrl: input.logoUrl ?? null,
    posture: input.posture ?? ssot.investment_posture ?? null,
    grade: input.grade ?? null,
    incomeArchetype: input.incomeArchetype ?? null,
    hasViolation: Boolean(input.hasViolation),
    hasJointCollateral: Boolean(input.hasJointCollateral),
    releaseTier: input.releaseTier ?? null,
    disclosurePolicy: resolvedDisclosurePolicy,
    docno: input.docno ?? body.docno ?? null,
    title: input.doc?.title ?? body.buildingName ?? null,
    approvedAt,
    asOfDate: body.as_of_date ?? ssot.as_of_date ?? null,
    selfAudit: process.env.PPTX_SELF_AUDIT === 'true',
    invariantMode: process.env.IM_INVARIANT_MODE ?? null,
    ssotCore: {
      askingPriceManwon: ssot.asking_price_manwon ?? null,
      askingPriceKrw: ssot.asking_price_krw ?? null,
      grossYieldPct: ssot.gross_yield_pct ?? ssot.gross_yield ?? null,
      capRatePct: ssot.cap_rate_pct ?? ssot.cap_rate ?? null,
      noiKrw: ssot.noi_krw ?? null,
      monthlyRentKrw: ssot.monthly_rent_total_krw ?? null,
      totalDepositManwon: ssot.total_deposit_manwon ?? null,
      gfaSqm: ssot.total_gross_area_sqm ?? null,
      landAreaSqm: ssot.land_area_sqm ?? null,
      address: ssot.address ?? input.building?.address ?? null,
      pnu: ssot.pnu ?? body.pnu ?? input.building?.pnu ?? null,
      pnus: ssot.pnus ?? body.pnus ?? null,
    },
    parcels: Array.isArray(body.parcels)
      ? body.parcels.map((p: any) => [p?.pnu ?? null, p?.jibun ?? null, p?.areaSqm ?? p?.area_sqm ?? null])
      : [],
    floorLeases: Array.isArray(body.floor_leases)
      ? body.floor_leases.map((f: any) => [
          f?.floor ?? null,
          f?.tenant_name ?? f?.tenantName ?? null,
          f?.deposit_manwon ?? f?.depositManwon ?? null,
          f?.monthly_rent_manwon ?? f?.monthlyRentManwon ?? null,
          f?.status ?? null,
        ])
      : [],
    photos: Array.isArray(body.photos_v2)
      ? body.photos_v2.map((p: any) => [p?.url ?? null, p?.role ?? null, p?.caption ?? null])
      : [],
    broker: input.broker ?? null,
    studioSlideOverrides: body._studioSlideOverrides ?? null,
    studioThemeOverrides: body._studioThemeOverrides ?? null,
  };

  return createHash('sha256').update(JSON.stringify(signaturePayload)).digest('hex');
}

export class MobileImPptxRenderer {
  async prepareDeck(input: MobileImPptxInput): Promise<PreparedSlideDeck> {
    const warnings: string[] = [];
    if (input.grade === 'D') {
      throw new Error('[G30] D등급은 IM을 발행할 수 없습니다. 데이터를 보강해주세요.');
    }

    const resolvedTheme: PptxThemeTokens = await getPptxThemeAsync(
      input.preset ?? DEFAULT_PPTX_PRESET,
      input.supabase
    );
    const skinned: PptxThemeTokens = applyBasicSkin(resolvedTheme, input.visualPreset);
    const baseTheme: PptxThemeTokens = (!input.visualPreset || input.visualPreset === 'credeal_basic')
      ? applyBasicBrand(skinned, input.brandAccent)
      : skinned;
    const rawPosture = String(
      input.posture
        ?? input.doc.body?.posture
        ?? input.doc.body?.investment_posture
        ?? input.doc.body?.investmentPosture
        ?? input.doc.body?.ssot_summary?.investment_posture
        ?? input.building?.investment_posture
        ?? 'income'
    ).trim().toLowerCase();
    const mappedPosture =
      rawPosture === 'owner_occupier' || rawPosture === 'owner'
        ? 'owner_occupied'
        : rawPosture === 'core_income' || rawPosture === 'value_add'
        ? 'income'
        : rawPosture;
    const posture = (
      ['income', 'trading', 'owner_occupied', 'development', 'operating'].includes(mappedPosture)
        ? mappedPosture
        : 'income'
    ) as InvestmentPosture;
    const layoutProfile = resolveBasicImLayoutProfile(input.doc?.body);
    const effectiveEditionCandidate = resolveEffectiveEditorialEdition({
      layoutProfile,
      posture,
      explicitEdition: input.editorialEdition,
      studioThemeEdition: input.doc?.body?._studioThemeOverrides?.editorialEdition,
      bodyEdition: input.doc?.body?.editorialEdition,
      visualPreset: input.visualPreset,
    });
    const editionedBase: PptxThemeTokens = effectiveEditionCandidate
      ? applyEditorialEdition(baseTheme, effectiveEditionCandidate)
      : baseTheme;
    const theme: PptxThemeTokens = applyStudioThemeOverrides(editionedBase, input.doc?.body);

    const resolvedLogoUrl = input.logoUrl ?? theme.logoUrl;
    if (resolvedLogoUrl && !input.logoUrl) {
      input = { ...input, logoUrl: resolvedLogoUrl };
    }

    return await withThemeIsolation(theme, async () => {
      // ── 0. 사진 메타 도출 및 갤러리 플래닝 (v0.6.0) ──
      const sanitizeDeckPhotoCaption = (rawCap?: string | null): string => {
        const s = String(rawCap ?? '').trim();
        if (!s) return '';
        return s
          .replace(/\.[^.]+$/, '')
          .replace(/^(?:(?:v\d+|ver\d+|case\d+|deal\d+|img|dsc|pic|photo|shot)[_-\s]+\d*[_-\s]*)/i, '')
          .replace(/\s+/g, ' ')
          .trim();
      };
      const resolvedPhotos = resolvePhotos(input.doc.body, input.buildingId).map((p) => ({
        ...p,
        ...(p.caption ? { caption: sanitizeDeckPhotoCaption(p.caption) || p.caption } : {}),
      }));
      const gallerySpecs = planGallerySlides(resolvedPhotos, posture, theme.presetId);
      // D4: 위치도/지구단위계획도/도면은 문서 이미지 — 대표·외관 사진 후보에서 제외 (전용 면으로 렌더)
      const realPhotos = resolvedPhotos.filter(p => !BROKER_IMAGE_CATEGORIES.has(String(p.category || (p as any).type || '').toLowerCase()));
      // role 기반 이미지 선택 (사용자 지정 → isHero → 첫 번째)
      const heroPhoto = realPhotos.find(p => p.role === 'cover')
        || realPhotos.find(p => p.isHero)
        || realPhotos[0];
      const exteriorPhoto = (theme.presetId === 'credeal_basic'
        ? (realPhotos.find(p => p.isHero || p.role === 'cover') || realPhotos.find(p => p.role === 'exterior'))
        : (realPhotos.find(p => p.role === 'exterior') || realPhotos.find(p => p.isHero || p.role === 'cover')))
        || realPhotos.find(p => p.category === 'exterior' || p.type === 'exterior')
        || heroPhoto;

      // ── 1. 덱 시퀀스 결정 ──
      let enrichment = input.doc.body?.enrichment ?? {} as any;

      // D45: 좌표 있지만 지적도 또는 공시지가 미제공 시 자동 enrichment (프로덕션 폴백)
      let coords = input.doc.body?.coordinates 
        ?? input.doc.body?.ssot_summary?.coordinates
        ?? (input.building?.lat && input.building?.lng ? { lat: Number(input.building.lat), lng: Number(input.building.lng) } : undefined);
      const rawPnuForCentroid = String(
        input.internalEnrichmentPnu
        ?? input.doc.body?.ssot_summary?.pnu
        ?? input.doc.body?.pnu
        ?? input.building?.pnu
        ?? ''
      ).trim();
      if ((!coords?.lat || !coords?.lng) && /^\d{19}$/.test(rawPnuForCentroid)) {
        try {
          const { resolveCentroidByPnu } = await import('@/lib/external/vworld-pnu-centroid');
          const resolvedPt = await resolveCentroidByPnu(rawPnuForCentroid);
          if (resolvedPt) coords = resolvedPt;
        } catch {
          // non-fatal centroid lookup fallback
        }
      }
      // 다필지: handler 단계의 지적도는 대표 PNU 1개만 하이라이트하므로, 2필지 이상이면 전 필지 기준으로 재생성한다.
      const multiPnus: string[] = (input.doc.body?.ssot_summary?.pnus ?? input.doc.body?.pnus ?? []) as string[];
      const candidateAddrForParcel = String(
        input.doc.body?.ssot_summary?.jibun_address
        ?? input.doc.body?.jibun_address
        ?? input.doc.body?.ssot_summary?.address
        ?? input.building?.address
        ?? ''
      );
      const isMultiParcelDeck =
        (Array.isArray(multiPnus) && multiPnus.filter(Boolean).length > 1) ||
        /,|\s외\s*\d*\s*필지/.test(candidateAddrForParcel);
      const isBlindDeckForEnrich = Boolean(
        input.disclosurePolicy?.hideAddressDetail
        ?? extractExplicitImDisclosurePolicyFromBody(input.doc.body as Record<string, unknown> | undefined)?.hideAddressDetail,
      );
      const shouldFetchMissingRegister =
        !enrichment.buildingRegister &&
        !isBlindDeckForEnrich &&
        !input.doc.body?.ledgerConflictCandidate &&
        input.doc.body?.ledgerApplied !== false &&
        posture !== 'development';
      if (
        coords?.lat &&
        coords?.lng &&
        (!enrichment.cadastralMapImage ||
          !enrichment.landPriceHistory ||
          !enrichment.landUseRegulations ||
          shouldFetchMissingRegister ||
          (isMultiParcelDeck && !enrichment.landUseByParcel?.length))
      ) {
        try {
          const { enrichForBasicIm } = await import('./basic-im-enrichment');
          const pnu = input.internalEnrichmentPnu
            ?? input.doc.body?.ssot_summary?.pnu
            ?? input.doc.body?.pnu
            ?? input.building?.pnu;
          const pnus = input.internalEnrichmentPnus
            ?? input.doc.body?.ssot_summary?.pnus
            ?? input.doc.body?.pnus;
          const autoEnrichment = await enrichForBasicIm(coords, {
            pnu,
            pnus,
            address: candidateAddrForParcel || (input.doc.body?.ssot_summary?.address ?? input.building?.address),
            landAreaSqm: Number(input.doc.body?.ssot_summary?.land_area_sqm ?? input.building?.land_area_sqm ?? 0),
            posture,
            assetType: input.building?.asset_type ?? input.doc.body?.ssot_summary?.asset_type,
            landmarkPoolFixture: input.landmarkPoolFixture ?? null,
            isBlind: isBlindDeckForEnrich,
            fetchBuildingRegisterIfMissing: shouldFetchMissingRegister,
            expectedGfaSqm: Number(
              input.doc.body?.ssot_summary?.total_gross_area_sqm ??
                input.building?.total_area_sqm ??
                0,
            ) || undefined,
            expectedFloorsAbove: Number(
              input.doc.body?.ssot_summary?.floors_above ??
                input.building?.floors_above ??
                0,
            ) || undefined,
          });
          enrichment = {
            ...enrichment,
            ...autoEnrichment,
            buildingRegister: enrichment.buildingRegister ?? autoEnrichment.buildingRegister,
            cadastralMapImage: isMultiParcelDeck
              ? (autoEnrichment.cadastralMapImage || enrichment.cadastralMapImage)
              : (enrichment.cadastralMapImage || autoEnrichment.cadastralMapImage),
            landPriceHistory: enrichment.landPriceHistory || autoEnrichment.landPriceHistory,
            // auto 결과의 null 이 handler 단계의 유효 값을 덮어쓰지 않도록 보호
            locationPoi: autoEnrichment.locationPoi ?? enrichment.locationPoi,
            landUsePlan: enrichment.landUsePlan ?? autoEnrichment.landUsePlan,
            landUseRegulations: enrichment.landUseRegulations ?? autoEnrichment.landUseRegulations,
            landPrice: enrichment.landPrice ?? (autoEnrichment.landPriceHistory?.latestPricePerSqm ? { officialPricePerM2: autoEnrichment.landPriceHistory.latestPricePerSqm, baseYear: (autoEnrichment.landPriceHistory as any).latestYear } : undefined),
          };
        } catch (err) {
          // Graceful degradation: enrichment 실패 시 기존 데이터로 진행 (Rule 43)
          console.warn('[pptx-renderer] Auto-enrichment failed (graceful skip):', err);
        }
      }
      const externalData = input.doc.body?.external_data ?? {};
      const sequenceInput: DeckSequenceInput = {
        posture,
        grade: (input.grade ?? 'B') as 'A' | 'B' | 'C',
        incomeArchetype: input.incomeArchetype,
        layoutProfile,
        hasViolation: input.hasViolation,
        hasJointCollateral: input.hasJointCollateral,
        hasPhotos: realPhotos.length > 0,
        gallerySpecs,
        dataAvailability: {
          hasLandUsePlan: !!(enrichment.landUsePlan ?? externalData.hasPublicData ?? input.doc.body?.ssot_summary?.land_area_sqm),
          hasLandPrice: !!(enrichment.landPrice),
          hasBuildingRegister: !!(enrichment.buildingRegister ?? externalData.hasPublicData ?? input.doc.body?.ssot_summary?.total_gross_area_sqm ?? input.doc.body?.ssot_summary?.size_signal),
          hasRegistryData: !!(enrichment.registryData),
          hasComparables: (enrichment.comparableTransactions?.length ?? 0) > 0 || (input.doc.body?.manual_comps?.length ?? 0) > 0,
          hasCommercialDistrict: !!(enrichment.commercialDistrict),
          hasCadastralMap: !!(enrichment.cadastralMapImage),
          hasFloorPlan: false,
          hasRentRoll: posture === 'income'
            ? !!(
                input.doc.body?.floor_leases?.length
                || input.doc.body?.ssot_summary?.monthly_rent_total_krw
                || input.doc.body?.ssot_summary?.total_deposit_manwon
                || input.doc.sections?.some((s: any) => s.section_type === 'lease_status')
              )
            : !!(
                input.doc.body?.floor_leases?.length
                || Number(input.doc.body?.ssot_summary?.monthly_rent_total_krw ?? 0) > 0
                || Number(input.doc.body?.ssot_summary?.total_deposit_manwon ?? 0) > 0
              ),
          hasStackingPlan: !!(input.doc.body?.floor_leases?.length || input.doc.body?.stackingPlan?.length),
          // 명도 분석(추정): Pro·개발형 전용 — 명도 대상(임대 중 호실)이 있을 때만. Basic 시퀀서는 이 플래그를 읽지 않는다.
          hasEvictionEstimate: posture === 'development' && buildProEvictionData(input.doc.body) !== null,
          // D4/D8: 중개인 제공 정보 면 (body.broker_extras + photos_v2 문서 이미지) — 입력 없으면 모두 false
          ...deriveBrokerAvailability(input.doc.body),
          hasHqBenchmarkRent: (() => {
            const be = readBrokerExtras(input.doc.body) as Record<string, any> | null;
            return (
              Number(be?.hq_benchmark_rent_per_py_manwon ?? 0) > 0 ||
              Number(be?.hq_benchmark_monthly_rent_manwon ?? 0) > 0
            );
          })(),
        },
        // D37 C-3: ReleaseTier 전달 → tier 기반 면 제어 활성화
        releaseTier: input.releaseTier,
        // Basic IM 전용 슬라이드 편성 (A23 산식 등)
        preset: theme.presetId,
        isPro: input.isPro || input.proMode || (input.releaseTier as string) === 'pro',
        hasExpectedRentRoll: theme.presetId === 'credeal_basic'
          && Array.isArray(input.doc.body?.expected_rent_roll)
          && input.doc.body.expected_rent_roll.length > 0,
        rentRollSlideCount: (() => {
          if (theme.presetId !== 'credeal_basic') return 1;
          const fls = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
          if (fls.length === 0) return 1;
          const physFlCnt = new Set(fls.map((l: any) => splitFloorAndUnit(String(l?.floor ?? ''), l?.unit_label ?? l?.unit_number ?? l?.unit).floorKey)).size;
          const hasPlan = Boolean(readBrokerExtras(input.doc.body)?.post_acquisition_plan);
          const p1Cap = (physFlCnt >= 11 && fls.length > physFlCnt && fls.length > 11) ? 11 : (hasPlan ? 11 : 14);
          return fls.length > p1Cap ? Math.min(3, 1 + Math.ceil((fls.length - p1Cap) / 18)) : 1;
        })(),
      };

      // Basic IM preset이면 모든 포스처에서 Basic 시퀀스 강제 (trading/owner_occupied 포함)
      const isBasicPreset = theme.presetId === 'credeal_basic';
      const layoutCtx = buildImLayoutContext(layoutProfile, isBasicPreset);
      const isProDeck = !isBasicPreset && (input.isPro || input.proMode || input.preset === 'credeal_pro' || (input.releaseTier as string) === 'pro');
      if (isBasicPreset) {
        sequenceInput.isPro = false;
      }
      let sequence: SlideSpec[] = isProDeck
        ? buildProDeckSequence(sequenceInput)
        : buildDeckSequence(sequenceInput);

      if (sequence.length === 0) {
        throw new Error('덱 시퀀스가 비어 있습니다. posture/grade 설정을 확인하세요.');
      }

      // ── 2. 섹션 데이터 바인딩 ──
      // RENDER_PATH 환경변수에 따라 IMCore 직접 바인딩 또는 레거시 마크다운 파싱 분기
      const renderPath = process.env.RENDER_PATH ?? 'legacy_md';
      let dataMap: Record<string, import('./data-binder').SectionData>;

      if (renderPath === 'imcore' && input.core) {
        // Phase 2-3: IMCore 정형 객체 직접 바인딩 (마크다운 파싱 우회)
        const { bindFromIMCore } = await import('./data-binder');
        dataMap = bindFromIMCore(input.core, undefined, input.doc?.body);
      } else {
        // 레거시: 마크다운 파싱 기반 바인딩
        const normalizedDoc = {
          ...input.doc,
          body: {
            ...input.doc.body,
            preset:
              input.doc.body?.preset ||
              (theme.presetId === 'credeal_basic' ? 'credeal_basic' : input.preset),
          },
          sections: input.doc.sections ?? input.doc.body?.sections ?? [],
        };
        dataMap = bindSectionData(normalizedDoc, input.building, input.preset);
      }

      // cover/closing 데이터 보강
      const companyName = input.broker?.company_name ?? '';
      const rawDocno = input.docno ?? '';

      // Basic IM 프리셋: 표지 건물 사진 차단 → 추상 기하학 커버 자동 적용 (basic-im-guide.md §2 #1)

      // S9: Basic IM 프리셋 혼입 방지 가드 (basic-im-contract.ts §3)
      const deckDisclosurePolicy = input.disclosurePolicy
        ? resolveImDisclosurePolicy(input.disclosurePolicy)
        : extractExplicitImDisclosurePolicyFromBody(
            input.doc.body as Record<string, unknown> | undefined,
          );
      const isBlindDeckForDocno = Boolean(
        deckDisclosurePolicy?.hideAddressDetail ||
          deckDisclosurePolicy?.hideBuildingName ||
          input.doc.body?.is_blind ||
          input.doc.body?.blind,
      );
      const docno =
        rawDocno && isBlindDeckForDocno && !rawDocno.endsWith('-B')
          ? `${rawDocno}-B`
          : rawDocno;

      if (isBasicPreset) {
        const forbidden: Set<string> = new Set(BASIC_IM_EXCLUSION);
        const violations = sequence.filter(s => forbidden.has(s.archetype));
        if (violations.length > 0) {
          log.error(`[G-BASIC] Basic IM에 금지 아키타입 혼입: ${violations.map(v => v.archetype).join(', ')}`);
          // 금지 아키타입을 시퀀스에서 자동 제거 (하드 에러 대신 방어적 제거)
          sequence = sequence.filter(s => !forbidden.has(s.archetype));
        }
        // B8 Fix: Allowlist 기반 2차 방어 — 허용 목록에 없는 아키타입도 제거
        const allowlistViolations = sequence.filter(s => !BASIC_IM_ALLOWED.has(s.archetype as any));
        if (allowlistViolations.length > 0) {
          log.warn(`[G-BASIC] Basic IM Allowlist 위반 제거: ${allowlistViolations.map(v => v.archetype).join(', ')}`);
          sequence = sequence.filter(s => BASIC_IM_ALLOWED.has(s.archetype as any));
        }
      }

      const rawCoverTitle = String(input.doc.title ?? '').replace(/기타\s*매각/g, '빌딩 매각');
      const rawCoverAssetType = String(input.building?.asset_type ?? '').trim();
      const normalizedCoverAssetType = (rawCoverAssetType === '기타' || rawCoverAssetType === '미분류') ? '빌딩' : rawCoverAssetType;
      dataMap['cover'] = {
        title: rawCoverTitle,
        content: '',
        tables: [],
        metrics: {},
        subtitle: normalizedCoverAssetType,
        assetType: normalizedCoverAssetType,
        priceBand: input.building?.price_band ?? '',
        areaSignal: input.building?.area_signal ?? '',
        brokerName: input.broker?.display_name ?? '',
        representativeName: input.broker?.representative_name ?? '',
        companyName,
        brokerPhone: input.broker?.phone ?? '',
        brokerEmail: input.broker?.email ?? '',
        registrationNo: input.broker?.registration_no ?? '',
        officeAddress: input.broker?.office_address ?? '',
        tags: [normalizedCoverAssetType, input.building?.price_band].filter(Boolean) as string[],
        docno,
        logoUrl: input.logoUrl,
        coverImageUrl: (exteriorPhoto?.url
          ?? heroPhoto?.url
          ?? (isBasicPreset ? null : (input.doc.body?.photo_urls?.[0] ?? input.doc.body?.photos?.[0]?.url))
          ?? null),
        coverPhotoCaption: exteriorPhoto?.caption || heroPhoto?.caption || '',
      };

      // Basic IM 표지 바인딩 (R1: 미니멀 표지 + 결정론적 작성일 + 하단 브로커 브랜딩)
      const dualAddrForDeck = resolveDualLineAddress({
        roadAddress: input.doc.body?.ssot_summary?.road_address
          || input.doc.body?.ssot_summary?.address
          || input.doc.body?.resolved_address
          || input.building?.road_address
          || input.building?.address
          || input.doc.body?.heroCard?.address,
        jibunAddress: input.doc.body?.ssot_summary?.jibun_address
          || input.building?.jibun_address,
        pnu: input.doc.body?.ssot_summary?.pnu
          || input.doc.body?.pnu
          || input.building?.pnu
          || enrichment?.buildingRegister?.mainPnu,
        parcelCount: Number(
          input.doc.body?.ssot_summary?.parcel_count
          ?? (Array.isArray(input.doc.body?.parcels) ? input.doc.body.parcels.length : 0)
        ) || undefined,
        landUsePlan: enrichment?.landUsePlan,
        buildingRegister: enrichment?.buildingRegister,
        memoTexts: [
          brokerMemoTextOf(input.doc.body, input.building ?? {}),
          input.doc.body?.raw_text,
          input.doc.body?.broker_extras?.location_note,
          ...(Array.isArray(input.doc.body?.broker_extras?.investment_points) ? input.doc.body.broker_extras.investment_points : []),
        ],
      });

      // W4: 바인더 공유 컨텍스트 — 이 시점 이후 enrichment/dataMap 은 재할당되지 않는다 (ORDER-SENSITIVE)
      const buildCtx: DeckBuildContext = { input, theme, posture, layoutCtx, isBasicPreset, enrichment, dualAddrForDeck, dataMap, warnings };

      if (isBasicPreset) {
        const ssotCover = input.doc.body?.ssot_summary ?? {};
        dataMap['cover'].address = dualAddrForDeck.singleLine || ssotCover.address || input.doc.body?.resolved_address || '';
        const manuallyOverriddenCover = Boolean(input.doc.body?.manual_cover_title || input.doc.body?.cover_title_override);
        if (!manuallyOverriddenCover && (!rawCoverTitle || /기타|매각|Basic IM|^$/i.test(rawCoverTitle) || !/\d+\s*(?:억|만)/.test(rawCoverTitle))) {
          const rawBldgNm = String(ssotCover.building_name ?? input.doc.body?.building_name ?? input.building?.building_name ?? enrichment?.buildingRegister?.bldNm ?? '');
          const coverTitleSource = `${dataMap['cover'].address || ''} ${rawBldgNm}`;
          const devPurpose = /개발\s*부지/.test(coverTitleSource) ? '' : '신축부지';
          const formattedTitle = formatBasicCoverTitle({
            address: dataMap['cover'].address || input.building?.address || input.doc.body?.heroCard?.address,
            buildingName: ssotCover.building_name ?? input.doc.body?.building_name ?? input.building?.building_name ?? enrichment?.buildingRegister?.bldNm,
            mainPurpose: posture === 'development' ? devPurpose : (normalizedCoverAssetType || ssotCover.main_purpose || enrichment?.buildingRegister?.mainPurpose),
            askingPriceManwon: Number(ssotCover.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0) || undefined,
            institutionalCoverStyle: layoutCtx.layoutProfile === 'v2.5',
          });
          if (formattedTitle) {
            dataMap['cover'].title = formattedTitle;
          }
        }
        if (!manuallyOverriddenCover && dataMap['cover'].title) {
          dataMap['cover'].title = sanitizeCoverTitleText(dataMap['cover'].title);
        }
        const rawCoverAsk = Number(ssotCover.asking_price_manwon);
        const formatCoverAskKo = (manwon: number): string => {
          const v = Math.round(manwon);
          if (!Number.isFinite(v) || v <= 0) return '';
          if (v >= 10_000) {
            const eok = Math.floor(v / 10_000);
            const rem = v % 10_000;
            if (eok >= 10) {
              return rem > 0
                ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원`
                : `${eok.toLocaleString('ko-KR')}억 원`;
            }
            return rem > 0
              ? `${Number((v / 10_000).toFixed(1)).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억 원`
              : `${eok.toLocaleString('ko-KR')}억 원`;
          }
          return `${v.toLocaleString('ko-KR')}만 원`;
        };
        const safeCoverAsk = (Number.isFinite(rawCoverAsk) && rawCoverAsk > 0)
          ? formatCoverAskKo(rawCoverAsk)
          : (ssotCover.price_band && !String(ssotCover.price_band).includes('Infinity') ? ssotCover.price_band : '');
        dataMap['cover'].askingPrice = safeCoverAsk;
        (dataMap['cover'] as any).posture = posture;
        (dataMap['cover'] as any).cadastralImage = enrichment?.cadastralMapImage ?? input.doc.body?.cadastralImage ?? null;
        (dataMap['cover'] as any).ssot_summary = ssotCover;
        (dataMap['cover'] as any).zoning =
          (enrichment as any)?.landUsePlan?.zoningDistrict ??
          (enrichment as any)?.landUsePlan?.zoning ??
          ssotCover?.zoning ??
          '';
        const kstTodayIso = new Date(Date.now() + 9 * 3600_000).toISOString();
        const rawDocDate =
          input.doc.body?.approved_at ??
          input.doc.body?.as_of_date ??
          input.doc.body?.ssot_summary?.as_of_date ??
          input.doc.body?.generated_at ??
          (input.doc as any)?.updated_at ??
          (input.doc as any)?.created_at ??
          kstTodayIso;
        const rawDocStr = String(rawDocDate || '').trim();
        const bareDateMatch = rawDocStr.match(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$/);
        if (bareDateMatch) {
          dataMap['cover'].documentDate = `${bareDateMatch[1]}.${bareDateMatch[2]}.${bareDateMatch[3]}`;
        } else {
          const parsedDocDate = new Date(rawDocStr);
          const safeDocDate = Number.isNaN(parsedDocDate.getTime())
            ? new Date(Date.now())
            : parsedDocDate;
          dataMap['cover'].documentDate = new Date(safeDocDate.getTime() + 9 * 3600_000)
            .toISOString()
            .slice(0, 10)
            .replace(/-/g, '.');
        }
        (dataMap['cover'] as any).isBasicIm = true;
        (dataMap['cover'] as any).brokerPhone = input.broker?.phone ?? '';
        (dataMap['cover'] as any).brokerEmail = input.broker?.email ?? '';
        (dataMap['cover'] as any).registrationNo = input.broker?.registration_no ?? '';
        (dataMap['cover'] as any).officeAddress = input.broker?.office_address ?? '';
        (dataMap['cover'] as any).representativeName = input.broker?.representative_name ?? '';
      }

      // ORDER-SENSITIVE: building → location → buildingPhoto/cadastralImg → brokerExtras/land/rentRoll → closing/gallery → yield → summary → studio/ribbon/rentRollFinish → v2.5 posture → disclosure
      // B7-a Basic 물건 개요 11대 제원 구성·병합 (W4: binder/building-overview-binder)
      bindBuildingOverviewBasicSpecs(buildCtx);

      // B7-b 포스처별 표준 제원 보강 + 매각가 표 (W4: binder/building-standard-specs-binder)
      bindBuildingStandardSpecsAndPrice(buildCtx);

      // B8 입지·통근 슬라이드 데이터 (외부 데이터 직접 바인딩 → location → commute) (W4: binder/location-binder)
      await bindLocationSections(buildCtx);

      // B9 건물 외관 사진·토지 콜아웃·지적도 이미지 (cadastralImg 반환) (W4: binder/land-rentroll-binder)
      const cadastralImg = bindBuildingPhotoLandCalloutCadastral(buildCtx, exteriorPhoto, realPhotos);

      // B10 중개인 제공 정보·토지·렌트롤 바인딩 (Basic 전용) (W4: binder/land-rentroll-binder)
      bindBrokerExtrasLandAndRentRoll(buildCtx, cadastralImg, sequenceInput);

      // B11 클로징 슬라이드 데이터 (W4: binder/closing-gallery-binder)
      bindClosingSection(buildCtx, companyName, docno);

      // B12 갤러리 슬라이드 데이터 (W4: binder/closing-gallery-binder)
      bindGallerySections(buildCtx, gallerySpecs);

      // B13 수익률 산식 슬라이드 데이터 (Basic 전용) (W4: binder/yield-summary-binder)
      bindYieldFormulaSection(buildCtx);

      // B14 요약 슬라이드 데이터 (heroCard·하이라이트·자동 지표·보완 원장) (W4: binder/yield-summary-binder)
      bindSummarySection(buildCtx);
      // ── 2b. 공동담보 경고 블록 주입 (hasJointCollateral) ──
      if (input.hasJointCollateral && dataMap['risk']) {
        const riskData = dataMap['risk'];
        if (!riskData.blocks) riskData.blocks = [];
        riskData.blocks.push({
          label: '공동담보 설정',
          value: '근저당 공동담보 확인 필요',
          description: '본 물건에 타 부동산과의 공동담보(근저당)가 설정되어 있습니다.\n담보 해지 조건 및 말소 가능 여부를 법률 전문가와 사전 확인하시기 바랍니다.\n매매 시 담보 분리 또는 대환 절차가 필요할 수 있습니다.',
        });
      }

      // ── 3. 아키타입별 슬라이드 생성 (Cover=무번호, 본문=01..N) ──
      const wmPhone =
        input.watermark?.phoneLast4 && input.watermark.phoneLast4 !== '0000'
          ? input.watermark.phoneLast4
          : '';
      const watermarkText = input.watermark
        ? [input.watermark.requesterName, wmPhone, input.watermark.timestamp].filter(Boolean).join(' · ')
        : undefined;

      // V5 감사 §5.1 시정: 게이트 차단 시 경고 워터마크
      const blockedWarning = input.publishBlocked
        ? `⚠ 발행 차단 [${(input.publishBlockReasons ?? []).join(', ')}] — 내부 검토용`
        : undefined;

      // Basic IM Studio 오버라이드 (표시/숨김, 슬라이드 순서, 텍스트·수치 편집) 반영 — 일반 경로에는 무영향
      sequence = applyStudioSlideOverrides(sequence, dataMap, input.doc?.body);

      // B15 에디션 리본·표지 요약 + Basic 면적 정밀도·렌트롤 페이지네이션 (computedRibbonText 반환) (W4: binder/finalize-deck-binder)
      let computedRibbonText = bindEditionRibbonAndRentRollFinish(buildCtx, sequenceInput);

      // Wave C2a: layoutProfile === 'v2.5' 전용 포스처 심화 ViewModel 바인딩 (v2.0 덱에는 미부착)
      if (layoutCtx.isV25) {
        bindV25PostureViewModels({ input, enrichment, posture, sequenceInput, dataMap, dualAddrForDeck });
      }

      // B16 공시정책(블라인드) 적용 및 리본 텍스트 정리 (computedRibbonText 반환) (W4: binder/finalize-deck-binder)
      computedRibbonText = applyDeckDisclosurePolicy(buildCtx, deckDisclosurePolicy, computedRibbonText);

      const projectedInput = deckDisclosurePolicy
        ? {
            ...input,
            doc: {
              ...input.doc,
              title: dataMap['cover']?.title || input.doc.title,
            },
          }
        : input;

      return {
        sequence,
        dataMap: dataMap as PreparedSlideDeck['dataMap'],
        theme,
        docno,
        isBasicPreset,
        watermarkText,
        blockedWarning,
        warnings,
        editorialEdition: theme.editorialEdition,
        dealRibbonText: computedRibbonText,
        input: projectedInput,
      };
    });
  }

  async render(input: MobileImPptxInput): Promise<MobileImPptxOutput> {
    const cacheKey = computeApprovedRenderCacheKey(input);
    if (cacheKey) {
      const cached = approvedPptxBinaryCache.get(cacheKey);
      if (cached) {
        return {
          ...cached,
          buffer: Buffer.from(cached.buffer),
          warnings: [...cached.warnings],
        };
      }
    }

    const releaseSlot = await acquirePptxRenderSlot();
    try {
      const rendered = await this._renderInternal(input);
      if (cacheKey) {
        if (approvedPptxBinaryCache.size >= MAX_APPROVED_PPTX_CACHE_ENTRIES) {
          const oldestKey = approvedPptxBinaryCache.keys().next().value;
          if (oldestKey) approvedPptxBinaryCache.delete(oldestKey);
        }
        approvedPptxBinaryCache.set(cacheKey, {
          ...rendered,
          buffer: Buffer.from(rendered.buffer),
          warnings: [...rendered.warnings],
        });
      }
      return rendered;
    } finally {
      releaseSlot();
    }
  }

  async renderPreparedDeck(prepared: PreparedSlideDeck): Promise<MobileImPptxOutput> {
    const releaseSlot = await acquirePptxRenderSlot();
    try {
      resetFallbackTracker();
      return await this._renderFromPrepared(prepared);
    } finally {
      releaseSlot();
    }
  }

  async _renderInternal(input: MobileImPptxInput): Promise<MobileImPptxOutput> {
    resetFallbackTracker();
    const prepared = await this.prepareDeck(input);
    return this._renderFromPrepared(prepared);
  }

  private async _renderFromPrepared(prepared: PreparedSlideDeck): Promise<MobileImPptxOutput> {
    if (process.env.DEPRECATE_LEGACY_WRITES === 'true') {
      throw new Error(
        'LEGACY_PPTX_RENDERER_DEPRECATED: 구형 MobileImPptxRenderer.render()는 폐기되었습니다. ' +
        'PPTX Studio API(/api/broker/pptx-studio/projects)를 통해 독립 프로젝트를 생성하십시오.'
      );
    }

    const {
      sequence,
      dataMap,
      theme,
      docno,
      isBasicPreset,
      watermarkText,
      blockedWarning,
      dealRibbonText,
    } = prepared;
    const warnings = [...prepared.warnings];
    const input = prepared.input;

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    pres.title = String(dataMap?.cover?.title || input.doc.title || '투자설명서');
    pres.subject = '상업용 부동산 매각 투자설명서';
    pres.author = String(dataMap?.cover?.companyName || dataMap?.cover?.brokerName || 'CREDEAL');
    pres.company = String(dataMap?.cover?.companyName || 'CREDEAL');

    return await withThemeIsolation(theme, async () => {
    try {
      if (dealRibbonText) setDealRibbonText(dealRibbonText);

      // ── 3. 아키타입별 슬라이드 생성 (Cover=무번호, 본문=01..N) ──
      const slides: any[] = [];
      let bodyPageNum = 0;

      for (const spec of sequence) {
        if (spec.suppress) continue;

        const slideData = dataMap[spec.dataKey];
        const isStaticSlide = ['cover', 'closing', 'gallery', 'summary', 'yieldFormula', 'hqOccupancy', 'hqCostCompare', 'devParcel', 'tradingValueAdd', 'hotelOps', 'stackingPlan', 'agenda', 'land', 'location'].includes(spec.dataKey)
          || spec.dataKey.startsWith('gallery_')
          || spec.dataKey.includes('divider')
          || spec.archetype === 'A06'
          || spec.archetype === 'A14'
          || spec.archetype === 'A22'
          || spec.archetype === 'A23'
          || spec.archetype === 'A25'
          || spec.archetype === 'A27'
          || spec.archetype === 'A28'
          || spec.archetype === 'A29'
          || spec.archetype === 'A30';
        // F-13: Suppress empty rentRoll slide for owner_occupied when 0/N placeholder rows have no confirmed values
        const isRentRollSpec = spec.dataKey === 'rentRoll' || spec.dataKey.startsWith('rentRoll_') || spec.archetype === 'A24';
        if (isRentRollSpec && slideData) {
          const rrRows: unknown[] = Array.isArray(slideData.tableRows) ? slideData.tableRows : Array.isArray(slideData.rows) ? slideData.rows : [];
          const hasConfirmedValues =
            Boolean(slideData.hasConfirmedActiveLease) ||
            slideData.isSummaryOnly === true ||
            (rrRows.length > 0 && rrRows.some((r: any) => {
              const txt = Array.isArray(r) ? r.map((c) => String(c ?? '')).join(' ') : JSON.stringify(r ?? {});
              return /[1-9][\d,]*\s*(?:만|억)|공실|자가|전세|통합계약|무상/.test(txt) && !/^\s*(?:B?\d+F?)\s*[-—미확인\s]*$/.test(txt);
            }));
          if (Boolean(slideData.allUnconfirmedPlaceholder) || (slideData.posture === 'owner_occupied' && !hasConfirmedValues)) {
            warnings.push('[F-13 Parity] ' + spec.title + ' 슬라이드 억제: 사옥형 미확인 자리표시자 행만 존재하여 미리보기(8면)와 동기화합니다.');
            continue;
          }
        }
        const hasContent = slideData && (
          (slideData.content && slideData.content.trim().length > 0) ||
          (slideData.tables && slideData.tables.length > 0) ||
          (slideData.photos && slideData.photos.length > 0) ||
          (slideData.photoUrls && slideData.photoUrls.length > 0) ||
          // FIX-RC4: 빈 배열 []도 truthy이므로, 배열 길이를 명시적으로 검사
          ((slideData.left?.rows?.length ?? 0) > 0 || !!slideData.left?.sub) ||
          ((slideData.right?.stats?.length ?? 0) > 0 || (slideData.right?.callouts?.length ?? 0) > 0 || (slideData.right?.rows?.length ?? 0) > 0) ||
          ((slideData.overviewRows?.length ?? 0) > 0 || slideData.landUseConfirm != null) ||
          ((slideData.blocks?.length ?? 0) > 0) ||
          ((slideData.table1?.rows?.length ?? 0) > 0) ||
          ((slideData.tableRows?.length ?? 0) > 0) ||
          ((slideData.steps?.length ?? 0) > 0) ||
          // D38: 고도화 아키타입 전수 콘텐츠 검사 가드 (Silent Drop 방지)
          (slideData.stackingPlan && slideData.stackingPlan.length > 0) ||
          (slideData.capRateAsIs != null) ||
          ((slideData.kpiRows?.length ?? 0) > 0) ||
          ((slideData.statCards?.length ?? 0) > 0) ||
          (slideData.equityBreakdown != null) ||
          ((slideData.ltvScenarios?.length ?? 0) > 0) ||
          ((slideData.ownershipRows?.length ?? 0) > 0) ||
          ((slideData.roomTypes?.length ?? 0) > 0) ||
          ((slideData.checkItems?.length ?? 0) > 0) ||
          ((slideData.pillars?.length ?? 0) > 0) ||
          ((slideData.agendaItems?.length ?? 0) > 0) ||
          (slideData.romanNumeral != null) ||
          (slideData.mapImageUrl != null || slideData.coordinates != null || slideData.cadastralImage != null) ||
          (slideData.vm != null || slideData.v25IncomePanel != null || slideData.v25VacancySplit != null || slideData.v25HqCostCompare != null || slideData.v25TradingValueAdd != null) ||
          (Boolean(slideData.markdown && slideData.markdown.trim().length > 0))
        );

        if (!hasContent && !isStaticSlide) {
          warnings.push(`[Graceful Degradation] ${spec.title} 슬라이드 억제: 바인딩할 데이터(dataKey: ${spec.dataKey})가 충분하지 않습니다.`);
          continue;
        }

        const effectiveArchetype = (isBasicPreset && spec.dataKey === 'land') ? 'A27' : spec.archetype;
        const builder = SLIDE_ARCHETYPE_REGISTRY[effectiveArchetype] ?? SLIDE_ARCHETYPE_REGISTRY[spec.archetype];
        if (!builder) {
          warnings.push(`아키타입 ${effectiveArchetype} 빌더를 찾을 수 없습니다.`);
          continue;
        }

        const isCoverSlide = spec.dataKey === 'cover' || effectiveArchetype === 'A01';
        const currentSlideNum = isCoverSlide ? 0 : bodyPageNum + 1;

        const archetypeInput: ArchetypeInput = {
          pres,
          slideNum: currentSlideNum,
          docno,
          watermarkText: blockedWarning ?? (input.watermark ? watermarkText : undefined),
          data: {
            ...(dataMap[spec.dataKey] ?? {}),
            kicker: (dataMap[spec.dataKey]?.overrideHeaderTitle && dataMap[spec.dataKey]?.kicker)
              ? dataMap[spec.dataKey].kicker
              : spec.kicker,
            // cover/closing 외에는 정형 PPTX 슬라이드 표준 제목(spec.title)을 최종 권위로 사용 (Rule 6)
            title: ((['cover', 'closing'].includes(spec.dataKey) || dataMap[spec.dataKey]?.overrideHeaderTitle) && dataMap[spec.dataKey]?.title)
              ? dataMap[spec.dataKey]?.title
              : (spec.title || dataMap[spec.dataKey]?.title || '세부 정보'),
          },
          grade: (input.grade ?? 'B') as 'A' | 'B' | 'C',
          provenance: input.provenance ?? {},
        };

        try {
          const result = await Promise.resolve(builder(archetypeInput));
          // W-PPTX-6: 빌더가 suppress 신호를 반환하면 슬라이드 생략 (유령 백지 슬라이드 방지)
          // M4: Basic IM 9면 계약 준수 — A24/rentRoll 및 canonical 기본 슬라이드는 pop/drop 방지
          if (result.suppress) {
            if (spec.archetype === 'A24' || spec.dataKey === 'rentRoll' || (isBasicPreset && ['A06', 'A14', 'A23', 'A24', 'A27', 'A28', 'A29', 'A30'].includes(effectiveArchetype) && !archetypeInput.data?.suppressOnEmpty)) {
              log.warn(`[PPTX] [Suppress Prevented] ${effectiveArchetype}(${spec.dataKey}) — canonical basic slide preserved`);
            } else {
              log.info(`[PPTX] [Suppress] ${effectiveArchetype}(${spec.dataKey}) — data keys: ${Object.keys(archetypeInput.data).join(', ')}, tableRows: ${archetypeInput.data?.tableRows?.length ?? 'N/A'}, tables[0].rows: ${archetypeInput.data?.tables?.[0]?.rows?.length ?? 'N/A'}, stackingPlan: ${archetypeInput.data?.stackingPlan?.length ?? 'N/A'}`);
              if (Array.isArray((pres as unknown as { slides: PptxGenJS.Slide[] }).slides) && (pres as unknown as { slides: PptxGenJS.Slide[] }).slides.length > 0) {
                const lastIdx = (pres as unknown as { slides: PptxGenJS.Slide[] }).slides.length - 1;
                if ((pres as unknown as { slides: PptxGenJS.Slide[] }).slides[lastIdx] === result.slide) {
                  (pres as unknown as { slides: PptxGenJS.Slide[] }).slides.pop();
                }
              }
              warnings.push(...result.warnings);
              warnings.push(`[Suppress] ${effectiveArchetype}(${spec.title}) 슬라이드 억제`);
              continue;
            }
          }
          // W-PPTX-1: addFallbackContent가 false 반환 시 슬라이드 차단 (A03 BLOCK 등)
          const fallbackOk = addFallbackContent(result.slide, archetypeInput.data, theme, {
            archetype: spec.archetype,
            slideIndex: currentSlideNum,
            warnings,
          });
          if (!fallbackOk) {
            if (Array.isArray((pres as unknown as { slides: PptxGenJS.Slide[] }).slides) && (pres as unknown as { slides: PptxGenJS.Slide[] }).slides.length > 0) {
              const lastIdx = (pres as unknown as { slides: PptxGenJS.Slide[] }).slides.length - 1;
              if ((pres as unknown as { slides: PptxGenJS.Slide[] }).slides[lastIdx] === result.slide) {
                (pres as unknown as { slides: PptxGenJS.Slide[] }).slides.pop();
              }
            }
            warnings.push(`[BL-5 BLOCK] ${spec.archetype}(${spec.title}) 슬라이드 제거: 폴백 차단`);
            continue;
          }
          slides.push(result.slide);
          warnings.push(...result.warnings);
          if (!isCoverSlide) bodyPageNum++;
        } catch (err) {
          warnings.push(
            `슬라이드 ${spec.archetype}(${spec.title}) 생성 실패: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }

      if (slides.length === 0) {
        throw new Error('생성된 슬라이드가 없습니다.');
      }

      // ── 4. 텍스트 예산 검증 ──
      // 각 슬라이드의 텍스트 요소를 수집하여 검증
      const textItems: { type: string; text: string }[] = [];
      if (input.doc.title) {
        textItems.push({ type: 'slideTitle', text: input.doc.title });
      }
      const budgetWarnings = validateTextBudgets(textItems);
      warnings.push(...budgetWarnings);

      // ── 4b. 지면 물리 검증 (D33 BL-A: G31~G36 실행 경로 연결) ──
      const layoutResult = validateLayout(pres);
      if (layoutResult.violations.length > 0) {
        // G34(겹침)는 warn 수준이므로 throw 대상에서 제외, 나머지는 차단
        const blockingViolations = layoutResult.violations.filter(v => v.gate !== 'G34');
        if (blockingViolations.length > 0) {
          const msg = blockingViolations
            .map(v => `[${v.gate}] slide ${v.slideIndex}: ${v.message}`)
            .join('; ');
          throw new Error(`[LAYOUT_GATE] 지면 물리 위반 ${blockingViolations.length}건: ${msg}`);
        }
        // G34 warn만 있으면 경고에 추가
        for (const v of layoutResult.violations.filter(v => v.gate === 'G34')) {
          warnings.push(`[${v.gate}] slide ${v.slideIndex}: ${v.message}`);
        }
      }

      // ── 4c. 수익률 정합 검증 (D33 BL-C: G38) ──
      const yieldObj = (dataMap as Record<string, any>)._yield as Yield | undefined;
      if (yieldObj && !validateYield(yieldObj)) {
        throw new Error(`[G38] 수익률 정합 위반: basis='${yieldObj.basis}'인데 deductions가 비어있습니다. NOI를 주장하면서 공제 항목이 없으면 총임대료와 구분 불가합니다.`);
      }

      // ── 5. 출력 (승인 시각/기준일 기반 결정론적 OpenXML ZIP 타임스탬프 고정) ──
      const rawBuffer = (await pres.write({
        outputType: 'nodebuffer',
        compression: true,
      })) as Buffer;
      const canonicalZipIso =
        input.doc?.body?.approved_at ??
        input.doc?.body?.as_of_date ??
        input.doc?.body?.ssot_summary?.as_of_date ??
        input.doc?.body?.generated_at ??
        (input.doc as any)?.updated_at ??
        (input.doc as any)?.created_at ??
        '2026-01-01T00:00:00.000Z';
      const { canonicalizePptxZipWithReport } = await import('./deterministic-zip');
      const { buffer, fontEmbedResult } = await canonicalizePptxZipWithReport(
        rawBuffer,
        canonicalZipIso
      );

      // ── 6. 셀프 검증 (D35 §4: 렌더 후 산출물 자체 파싱 → 게이트 검증) ──
      let auditReport: MobileImPptxOutput['auditReport'];
      const shouldAudit = process.env.PPTX_SELF_AUDIT === 'true' || process.env.NODE_ENV === 'test';
      if (shouldAudit) {
        try {
          const { parsePptx } = await import('./pptx-parser');
          const { extractGateContext, generateAuditReport } = await import('./extract-gate-context');
          const parseResult = await parsePptx(buffer);
          const gateCtx = extractGateContext(parseResult.slides);
          const report = generateAuditReport(parseResult.slides, gateCtx);

          auditReport = {
            layoutViolations: report.layoutViolations,
            standardViolations: report.standardViolations,
            totalViolations: report.layoutViolations.length + report.standardViolations.length,
            imageCount: report.imageCount,
            textCount: report.textCount,
            gateContext: gateCtx as Record<string, unknown>,
          };

          // 감사 위반을 warnings에 추가
          for (const v of report.layoutViolations) {
            warnings.push(`[AUDIT] ${v}`);
          }
          for (const v of report.standardViolations) {
            warnings.push(`[AUDIT] ${v}`);
          }
        } catch (auditErr) {
          // 셀프 검증 실패는 렌더를 차단하지 않음 (graceful degradation)
          warnings.push(`[AUDIT] 셀프 검증 실패: ${auditErr instanceof Error ? auditErr.message : String(auditErr)}`);
        }
      }

      // ── 6b. H1 출력 불변식 감사 (D3) ──
      // 기본: warn 모드(렌더 비차단, warnings + 구조화 로그 텔레메트리).
      // IM_INVARIANT_MODE=block 이면 error 위반 시 렌더를 실패시켜 결함 산출물의 다운로드를 차단한다.
      let h1BlockMessage: string | null = null;
      try {
        const { auditPptxBufferInvariants } = await import('../quality/pptx-invariant-audit');
        const { resolveInvariantMode, summarizeViolations } = await import('../quality/invariant-telemetry');
        const h1 = await auditPptxBufferInvariants(buffer);
        for (const v of h1.violations) {
          warnings.push(`[H1:${v.id}] slide ${v.unit + 1}: ${v.sample}`);
        }
        const h1Errors = h1.violations.filter(v => v.severity === 'error');
        const mode = resolveInvariantMode();
        if (h1.violations.length > 0) {
          // 텔레메트리: 로그 집계 쿼리용 구조화 이벤트
          console.warn('[PPTX-H1] ' + JSON.stringify({ event: 'im_invariant_violation', mode, isPro: !!input.isPro, slideCount: h1.slideCount, ...summarizeViolations(h1.violations) }));
        }
        if (h1Errors.length > 0 && mode === 'block') {
          h1BlockMessage = `H1 출력 불변식 위반 ${h1Errors.length}건으로 PPTX 생성을 차단했습니다: ` + h1Errors.slice(0, 3).map(v => `${v.id}@slide${v.unit + 1}`).join(', ');
        }
      } catch (h1Err) {
        warnings.push(`[H1] 불변식 감사 실패: ${h1Err instanceof Error ? h1Err.message : String(h1Err)}`);
      }
      if (h1BlockMessage) throw new Error(h1BlockMessage);

      return {
        buffer,
        slideCount: slides.length,
        fileSizeBytes: buffer.length,
        generatedAt: new Date().toISOString(),
        warnings,
        ...(fontEmbedResult ? { fontEmbed: fontEmbedResult } : {}),
        auditReport,
      };
    } catch (error) {
      if (error instanceof Error && error.message.includes('D등급')) {
        throw error;
      }
      throw new Error(
        `PPTX 렌더링 실패 (프리셋: ${theme.presetName ?? input.preset}): ` +
          (error instanceof Error ? error.message : String(error))
      );
    }
    });
  }

  /**
   * Renders an institutional Pro IM deck (30+ slides across 5 core chapters).
   */
  async renderPro(input: MobileImPptxInput): Promise<MobileImPptxOutput> {
    return this.render({
      ...input,
      isPro: true,
      preset: input.preset || 'credeal_pro',
    });
  }
}

export async function generatePptx(input: MobileImPptxInput): Promise<MobileImPptxOutput> {
  return new MobileImPptxRenderer().render(input);
}

/**
 * PDF 단일 SSOT 렌더러용 이미지·지도 시각 자산 동기화 헬퍼:
 * - Slide 4 (location): PPTX A06과 동일한 Sharp 번호 마커+도보반경 PNG 및 범례 메타(overlayMeta) 생성
 * - Slide 5 (land): 지적도 PNG data URI 및 본건 마커 비율 좌표(markerMeta) 추출
 * - 사진(cover/building/gallery*): 상대 경로(/test-images 등)를 data URI로 인라인화해 Headless Chromium 오프라인 렌더 보장
 */
export async function resolveDeckVisualAssetsForPdf(deck: PreparedSlideDeck): Promise<void> {
  const { optimizeImageForPptx, generateStaticMapPlaceholder, fetchKakaoMapImage } = await import(
    './utils/image-optimizer'
  );
  const { readMapMarkerMeta } = await import('@/lib/external/map-overlay-meta');

  const toInlineDataUri = async (rawUrl?: string | null): Promise<string | null> => {
    const s = String(rawUrl ?? '').trim();
    if (!s) return null;
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(s)) return s;
    try {
      const opt = await optimizeImageForPptx(s, 1400, 86);
      if (opt?.base64) {
        return opt.base64.startsWith('data:') ? opt.base64 : `data:${opt.base64}`;
      }
    } catch {
      // keep raw URL fallback for HTTP(S) images if optimization fails
    }
    return /^https?:\/\//i.test(s) ? s : null;
  };

  // 1. Cover & Building photos
  const cover = deck.dataMap['cover'];
  if (cover?.coverImageUrl) {
    const resolved = await toInlineDataUri(cover.coverImageUrl);
    if (resolved) cover.resolvedCoverImageUri = resolved;
  }
  const bldg = deck.dataMap['building'];
  if (bldg?.photoUrl) {
    const resolved = await toInlineDataUri(bldg.photoUrl);
    if (resolved) bldg.resolvedPhotoUri = resolved;
  }

  // 2. Gallery photos (gallery, gallery_0, gallery_1, ...)
  for (const key of Object.keys(deck.dataMap)) {
    if (key !== 'gallery' && !key.startsWith('gallery_')) continue;
    const g = deck.dataMap[key];
    if (!g) continue;
    const rawList: any[] = Array.isArray(g.photos) && g.photos.length > 0
      ? g.photos
      : Array.isArray(g.photoUrls)
        ? g.photoUrls.map((url: string) => ({ url }))
        : [];
    if (rawList.length > 0) {
      const resolvedPhotos = await Promise.all(
        rawList.slice(0, 6).map(async (p: any) => {
          const rawUrl = typeof p === 'string' ? p : String(p?.url || '');
          const uri = await toInlineDataUri(rawUrl);
          return {
            ...(typeof p === 'object' && p ? p : { url: rawUrl }),
            resolvedUri: uri || rawUrl,
          };
        })
      );
      g.resolvedPhotos = resolvedPhotos;
    }
  }

  // 3. Location map (A06 exact parity with Sharp numbered POI + vector walk-circle PNG)
  const loc = deck.dataMap['location'];
  if (loc) {
    const locAny = loc as Record<string, any>;
    if (typeof locAny.brokerMapImage === 'string' && locAny.brokerMapImage.trim()) {
      const resolvedBrokerMap = await toInlineDataUri(locAny.brokerMapImage);
      if (resolvedBrokerMap) locAny.resolvedBrokerMapUri = resolvedBrokerMap;
    }
    const macroRaw = locAny.macroTransitImage;
    const rawMacroLabels = Array.isArray(locAny.macroTransitLabels)
      ? locAny.macroTransitLabels
      : typeof macroRaw === 'object' && macroRaw !== null && Array.isArray(macroRaw.labels)
        ? macroRaw.labels
        : null;
    const {
      resolveSafeMacroTransitDistrict,
      hasMismatchedYeouidoLabels,
    } = await import('./utils/safe-macro-transit-district');
    const safeLocDistrict = resolveSafeMacroTransitDistrict(
      String(loc.address || loc.areaSignal || ''),
      String(locAny.stationName || ''),
    );
    const isMismatchedMacro = hasMismatchedYeouidoLabels(rawMacroLabels, safeLocDistrict);
    const macroImgSrc = isMismatchedMacro
      ? null
      : typeof macroRaw === 'object' && macroRaw !== null
        ? (macroRaw.base64 ??
            macroRaw.data ??
            (Buffer.isBuffer(macroRaw) ? `data:image/png;base64,${macroRaw.toString('base64')}` : null))
        : typeof macroRaw === 'string'
          ? macroRaw
          : null;
    if (macroImgSrc) {
      const resolvedMacro = await toInlineDataUri(macroImgSrc);
      if (resolvedMacro) locAny.resolvedMacroTransitUri = resolvedMacro;
      if (rawMacroLabels && rawMacroLabels.length > 0) locAny.resolvedMacroTransitLabels = rawMacroLabels;
    }
    const coords = loc.coordinates ?? null;
    const rawSpots = Array.isArray(loc.poiSpots) ? loc.poiSpots : [];
    const poiSpots = rawSpots
      .filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng))
      .map((p) => ({
        name: String(p.name || '주변 지점'),
        lat: Number(p.lat),
        lng: Number(p.lng),
        category: (p.category ?? 'landmark') as 'subway' | 'landmark' | 'hospital' | 'university' | 'shopping' | 'public',
        ...(p.distanceM !== undefined ? { distanceM: p.distanceM } : {}),
      }));
    const areaOrAddress = loc.address || loc.areaSignal || loc.left?.sub || '서울';
    let mapRes: { base64: string; overlayMeta?: any } | null = null;
    if (coords?.lat && coords?.lng) {
      try {
        mapRes = await generateStaticMapPlaceholder(areaOrAddress, 1120, 840, coords, poiSpots, {
          posture: locAny.posture ?? null,
          assetType: locAny.assetType ?? null,
          candidates: Array.isArray(locAny.poiCandidates) ? locAny.poiCandidates : null,
          mentionTexts: Array.isArray(locAny.mentionTexts) ? locAny.mentionTexts : null,
        });
      } catch {
        mapRes = null;
      }
    }
    if (!mapRes && loc.mapImageUrl) {
      try {
        mapRes = await fetchKakaoMapImage(loc.mapImageUrl, 1120, 840);
      } catch {
        mapRes = null;
      }
    }
    if (!mapRes) {
      try {
        mapRes = await generateStaticMapPlaceholder(areaOrAddress, 1120, 840, null, poiSpots, {
          posture: locAny.posture ?? null,
          assetType: locAny.assetType ?? null,
        });
        if (mapRes) loc.isSyntheticMap = true;
      } catch {
        mapRes = null;
      }
    }
    if (mapRes?.base64) {
      loc.resolvedMapDataUri = mapRes.base64.startsWith('data:')
        ? mapRes.base64
        : `data:${mapRes.base64}`;
      if (mapRes.overlayMeta) {
        loc.resolvedOverlayMeta = mapRes.overlayMeta;
      }
    }
  }

  // 4. Land & Cadastral map (F-08: align PDF resolution chain with PPTX a27-land-use-plan.ts)
  const land = deck.dataMap['land'];
  if (land && !land.isBlind) {
    const cadSrc =
      land.cadastralImage ||
      land.zoningMapImage ||
      deck.input.doc?.body?.cadastralImage ||
      land.enrichment?.cadastralMapImage ||
      land.mapImageUrl ||
      null;
    if (typeof cadSrc === 'string' && cadSrc.trim()) {
      const markerMeta = readMapMarkerMeta(cadSrc);
      if (markerMeta) land.resolvedCadastralMarkerMeta = markerMeta;
      const resolvedCad = await toInlineDataUri(cadSrc);
      if (resolvedCad) land.resolvedCadastralDataUri = resolvedCad;
    }
    if (!land.resolvedCadastralDataUri) {
      const fbCoords =
        land.coordinates ||
        land.body?.coordinates ||
        land.ssot?.coordinates ||
        (Number.isFinite(Number(deck.input.building?.lat ?? land.building?.lat)) &&
        Number.isFinite(Number(deck.input.building?.lng ?? land.building?.lng)) &&
        Number(deck.input.building?.lat ?? land.building?.lat) !== 0 &&
        Number(deck.input.building?.lng ?? land.building?.lng) !== 0
          ? {
              lat: Number(deck.input.building?.lat ?? land.building?.lat),
              lng: Number(deck.input.building?.lng ?? land.building?.lng),
            }
          : null);
      if (fbCoords && Number.isFinite(Number(fbCoords.lat)) && Number.isFinite(Number(fbCoords.lng))) {
        try {
          const kakaoKey = (process.env.KAKAO_REST_API_KEY || '').trim();
          if (kakaoKey) {
            const kakaoUrl = `https://dapi.kakao.com/v2/maps/staticmap?center=${Number(fbCoords.lng)},${Number(fbCoords.lat)}&size=180x135&level=2`;
            const kRes = await fetch(kakaoUrl, {
              headers: { Authorization: `KakaoAK ${kakaoKey}` },
              signal: AbortSignal.timeout(6000),
            });
            if (kRes.ok) {
              const kBuf = Buffer.from(await kRes.arrayBuffer());
              const sharpMod = (await import('sharp')).default;
              const ringSvg = Buffer.from(
                `<svg width="1120" height="840" viewBox="0 0 1120 840" xmlns="http://www.w3.org/2000/svg">` +
                  `<rect x="462" y="340" width="196" height="160" rx="8" fill="#DC2626" fill-opacity="0.10" stroke="#DC2626" stroke-width="3.5" stroke-dasharray="10,6"/>` +
                  `</svg>`,
              );
              const parcelBuf = await sharpMod(kBuf)
                .resize(1120, 840, { fit: 'fill' })
                .composite([{ input: ringSvg, left: 0, top: 0 }])
                .png()
                .toBuffer();
              land.resolvedCadastralDataUri = `data:image/png;base64,${parcelBuf.toString('base64')}`;
            }
          }
        } catch {
          // graceful fallback to non-NDA missing-image copy in land-slide.ts
        }
      }
    }
  }
}
