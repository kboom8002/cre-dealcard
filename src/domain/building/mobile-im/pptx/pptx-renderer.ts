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
  getPptxTheme,
  getPptxThemeAsync,
  applyBasicSkin,
  applyEditorialEdition,
  isEditorialEditionId,
  DEFAULT_PPTX_PRESET,
  type EditorialEditionId,
  type PptxThemeTokens,
  type ThemePresetDbReader,
} from './pptx-theme';
import { applyBasicBrand } from './brand-skin';
import { SLIDE_ARCHETYPE_REGISTRY, type ArchetypeInput } from './archetypes';
import { buildDeckSequence, buildProDeckSequence, type DeckSequenceInput, type SlideSpec, type IncomeArchetype } from './deck-sequencer';
import { BASIC_IM_EXCLUSION, BASIC_IM_ALLOWED } from './basic-im-contract';
import { bindSectionData } from './data-binder';
import { validateTextBudgets } from './text-budget';
import type { ProvenanceKind } from './imlib';
import type { InvestmentPosture } from '@/domain/ontology';
import { resolvePhotos } from '../photo-url-transformer';
import { planGallerySlides, GALLERY_EXCLUDE_CATEGORIES, type GallerySlideSpec } from './gallery-planner';
import {
  BROKER_IMAGE_CATEGORIES,
  applyBrokerLocation,
  applyBrokerRentRollPlan,
  buildBrokerExtrasDataMap,
  deriveBrokerAvailability,
  extractBrokerImages,
  readBrokerExtras,
  subjectLandPricePerPyeongManwon,
} from './broker-extras-slides';

import { M, CW, KR, NUM, C, setActiveTheme, withThemeIsolation, setDealRibbonText } from './imlib';
import { validateLayout } from './layout-validator';
import { validateYield, type Yield } from './yield-object';
import { buildYieldSetFromBody } from '../yield-set';
import { resolveAreaInputUnit } from '../rentroll-meta';
import { buildRentrollFactsNote } from './binder/rentroll-check-facts';
import { buildProEvictionData } from './binder/pro-eviction';
import { summarizeLeaseOccupancy, isNonLeasableLeaseRow, sumLeasedRentRoll } from '../lease-vacancy';
import { addFallbackContent, resetFallbackTracker, parseInlineMarkdown } from './pptx-markdown-fallback';
import { sqmToPyeong, formatPyeong } from '@/lib/utils/area-conversion';
import { collectBrokerMentionTexts } from './utils/broker-mention-texts';
import { resolvePhysicalSpecs } from '../resolve-physical-specs';
import { summarizeParcels, withParcelCountSuffix } from '../parcel-input';
import { resolveBrokerMemoFacts, resolveHotelOperating } from './binder/broker-memo-facts';
import { buildSummaryHighlights, extractSummaryFacts, isBoilerplateHighlight } from './summary-highlights';
import { resolveOverviewSpecs, buildOverviewSpecRows, isMissingSpecValue } from './spec-resolver';
import { brokerMemoTextOf, parseBuildingSpecMemoFacts } from './binder/broker-memo-facts';
import { normalizeAreaRowsPrecision } from './binder/area-precision';
import { resolveDisplayAreas, isRegisterTrustworthy } from './binder/display-areas';
import { verifiedLegalLimitsFromSsot } from './binder/legal-limits';
import { resolveDualLineAddress } from './address-display';
import { buildBasicLocationRightData } from './location-facts-builder';
import { buildBasicLandSlideData } from './archetypes/a27-land-use-plan';
import { getRegionalLandPriceRateSeries } from '@/lib/external/rone-api';
import { applyStudioThemeOverrides, applyStudioSlideOverrides } from './studio-overrides-applier';
import { splitFloorAndUnit } from '../floor-unit-resolver';
import { parseStationName, formatStationLabel } from './binder/station-name';
import { sortRentRollTopDown } from './archetypes/a24-rentroll-stacking';
import {
  IM_DISCLOSURE_POLICY_IMPL_VERSION,
  extractExplicitImDisclosurePolicyFromBody,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from '../disclosure-policy';
import { applyImDisclosurePolicyToDeck } from './apply-disclosure-policy';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('pptx-renderer');


export { resetFallbackTracker, addFallbackContent, parseInlineMarkdown };

const COVER_SIDO_PREFIX_RE = /^(?:서울특별시|서울시|서울|부산광역시|부산시|부산|대구광역시|대구시|대구|인천광역시|인천시|인천|광주광역시|광주시|광주|대전광역시|대전시|대전|울산광역시|울산시|울산|세종특별자치시|세종시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)\s+/;

function normalizeBasicCoverPurpose(rawPurpose?: string | null): string {
  const s = String(rawPurpose ?? '').trim();
  if (!s || s === '기타' || s === '미분류' || s === '미상' || s === '-') return '빌딩';
  if (/근린생활|근생/.test(s)) return '근생';
  if (/업무|오피스/.test(s)) return '오피스';
  if (/숙박|호텔|모텔/.test(s)) return '숙박';
  if (/판매|상가/.test(s)) return '상가';
  if (/의료|병원/.test(s)) return '의료';
  if (/교육|학원/.test(s)) return '교육';
  if (/지식산업/.test(s)) return '지산';
  return s.replace(/시설$/, '').trim() || '빌딩';
}

function formatBasicCoverPrice(krw?: number | null, manwon?: number | null): string {
  const won = (typeof krw === 'number' && Number.isFinite(krw) && krw > 0)
    ? krw
    : ((typeof manwon === 'number' && Number.isFinite(manwon) && manwon > 0) ? manwon * 10000 : 0);
  if (!won || !Number.isFinite(won)) return '';
  if (won >= 1_0000_0000) {
    const eok = won / 1_0000_0000;
    const rounded = Number(eok.toFixed(1));
    return `${rounded.toLocaleString('ko-KR', { maximumFractionDigits: Number.isInteger(rounded) ? 0 : 1 })}억`;
  }
  return `${Math.round(won / 10000).toLocaleString('en-US')}만`;
}

/**
 * 표지 제목 중복 행정구역 토큰·다중 공백 정규화기 (VIM-M01):
 * 예: "영등포구 양평동4가 영등포구 양평동  더레드빌딩 (오피스, 250억)"
 *  → "영등포구 양평동4가 더레드빌딩 (오피스, 250억)"
 */
export function sanitizeCoverTitleText(rawTitle?: string | null): string {
  const collapsed = String(rawTitle ?? '')
    .replace(COVER_SIDO_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return '';

  const trailingParenMatch = collapsed.match(/^(.*?)\s*(\([^()]+\))\s*$/);
  const headRaw = (trailingParenMatch ? trailingParenMatch[1] : collapsed).trim();
  const parenTail = trailingParenMatch ? trailingParenMatch[2].replace(/\s+/g, ' ').trim() : '';

  const tokens = headRaw.split(' ').filter(Boolean);
  const isSigungu = (t: string) => /^[가-힣]{1,5}(?:시|군|구)$/.test(t) && !/^(?:오피스|빌딩|상가|사옥)$/.test(t);
  const isDong = (t: string) => /^[가-힣0-9]{1,8}(?:읍|면|동(?:\d*가)?|리|\d+가)$/.test(t);
  const dongStemOf = (t: string) => t.replace(/\d+가$/, '');

  // Pre-scan for the most specific dong token per stem (e.g. prefer '양평동4가' over '양평동')
  const preferredDongByStem = new Map<string, string>();
  for (const tok of tokens) {
    if (!isDong(tok)) continue;
    const stem = dongStemOf(tok);
    const prev = preferredDongByStem.get(stem);
    if (!prev || (/\d+가$/.test(tok) && !/\d+가$/.test(prev)) || tok.length > prev.length) {
      preferredDongByStem.set(stem, tok);
    }
  }

  const seenSigungu = new Set<string>();
  const seenDongStem = new Set<string>();
  const deduped: string[] = [];

  for (const tok of tokens) {
    if (isSigungu(tok)) {
      if (seenSigungu.has(tok)) continue;
      seenSigungu.add(tok);
      deduped.push(tok);
      continue;
    }
    if (isDong(tok)) {
      const stem = dongStemOf(tok);
      if (seenDongStem.has(stem)) continue;
      seenDongStem.add(stem);
      deduped.push(preferredDongByStem.get(stem) ?? tok);
      continue;
    }
    deduped.push(tok);
  }

  const cleanHead = deduped.join(' ').replace(/\s+/g, ' ').trim();
  return parenTail ? `${cleanHead} ${parenTail}` : cleanHead;
}

/**
 * Basic IM 표지 제목 표준 공식:
 * `{시군구} {읍면동} {건물명|주용도 빌딩} ({용도}, {매매가})`
 */
export function formatBasicCoverTitle(params: {
  address?: string | null;
  buildingName?: string | null;
  mainPurpose?: string | null;
  askingPriceKrw?: number | null;
  askingPriceManwon?: number | null;
}): string {
  const addrRaw = String(params.address ?? '').trim().replace(COVER_SIDO_PREFIX_RE, '');
  const parenDongMatch = addrRaw.match(/\(([^)]*(?:동|읍|면|리|\d*가))\)/);
  const cleanedAddr = addrRaw.replace(/\([^)]*\)/g, ' ').trim();
  const tokens = cleanedAddr.split(/\s+/).filter(Boolean);

  const sigunguToken = tokens.find((t) => /(?:구|군)$/.test(t)) ?? tokens.find((t) => /시$/.test(t)) ?? '';
  const dongFromTokens = tokens.find((t) => /(?:동|읍|면|리|\d+가)$/.test(t)) ?? '';
  const dongToken = dongFromTokens || (parenDongMatch ? parenDongMatch[1].trim() : '');
  const locPrefix = [sigunguToken, dongToken].filter(Boolean).join(' ');

  const shortPurpose = normalizeBasicCoverPurpose(params.mainPurpose);
  const rawBldgNameCollapsed = String(params.buildingName ?? '')
    .replace(COVER_SIDO_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:좋은\s*선택지|추천\s*매물|급매물?)\s*$/i, '')
    .trim();
  // Strip leading region tokens from buildingName when they duplicate sigunguToken / dongToken (e.g. "영등포구 양평동 더레드빌딩")
  const dongStem = dongToken.replace(/\d+가$/, '');
  const rawNameTokens = rawBldgNameCollapsed.split(' ').filter(Boolean);
  while (rawNameTokens.length > 1) {
    const headTok = rawNameTokens[0];
    const headStem = headTok.replace(/\d+가$/, '');
    if (
      (sigunguToken && headTok === sigunguToken) ||
      (dongToken && (headTok === dongToken || (dongStem.length >= 2 && headStem === dongStem)))
    ) {
      rawNameTokens.shift();
    } else {
      break;
    }
  }
  const rawBldgName = rawNameTokens.join(' ').trim();
  const invalidBldgNames = new Set(['', '기타', '미분류', '미상', '-', '건물', '빌딩']);
  const buildingLabel = !invalidBldgNames.has(rawBldgName)
    ? rawBldgName.replace(/숙박\s*빌딩/g, '숙박시설')
    : shortPurpose === '빌딩'
      ? '상업용 빌딩'
      : shortPurpose === '숙박'
        ? '숙박시설'
        : shortPurpose.endsWith('빌딩')
          ? shortPurpose
          : `${shortPurpose} 빌딩`;

  const priceStr = formatBasicCoverPrice(params.askingPriceKrw, params.askingPriceManwon);
  const labelAlreadyHasPurpose =
    (/개발\s*부지/.test(buildingLabel) && shortPurpose === '빌딩') ||
    (Boolean(shortPurpose) &&
      new RegExp(shortPurpose.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(buildingLabel));
  const metaParts = [labelAlreadyHasPurpose ? '' : shortPurpose, priceStr].filter(Boolean);
  const head = [locPrefix, buildingLabel].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const assembled = metaParts.length > 0 ? `${head} (${metaParts.join(', ')})` : head;
  return sanitizeCoverTitleText(assembled);
}

export interface MobileImPptxInput {
  buildingId: string;
  preset?: string;
  /** Basic IM 시각 스킨(credeal_basic | minimal_clean | corporate_clean). preset 이 credeal_basic 일 때만 팔레트에 적용 */
  visualPreset?: string;
  /** Basic IM 브랜드 대표색(RRGGBB). 회사 기본 프리셋의 tokens.accent — visualPreset 이 credeal_basic(기본)일 때만 팔레트 파생에 사용 */
  brandAccent?: string;
  posture?: InvestmentPosture;
  grade?: 'A' | 'B' | 'C' | 'D';
  incomeArchetype?: IncomeArchetype;
  hasViolation?: boolean;
  hasJointCollateral?: boolean;
  docno?: string;
  doc: {
    title?: string;
    body: Record<string, any>;
    sections?: Array<{
      title: string;
      markdown: string;
      confidence?: string;
      boundary_note?: string;
      section_type?: string;
    }>;
  };
  building?: {
    area_signal?: string;
    asset_type?: string;
    price_band?: string;
    owner_id?: string;
    [key: string]: any;
  };
  broker?: {
    display_name?: string;
    representative_name?: string;
    company_name?: string;
    phone?: string;
    specialty?: string;
    email?: string;
    registration_no?: string;
    office_address?: string;
  };
  watermark?: {
    requesterName: string;
    phoneLast4: string;
    timestamp: string;
  };
  provenance?: Record<string, ProvenanceKind>;
  supabase?: ThemePresetDbReader;
  logoUrl?: string;  // Phase 4: 중개법인 로고 URL (Supabase Storage)
  /** V5 감사 §5.1 시정: 게이트 차단 시 경고 워터마크 표시 */
  publishBlocked?: boolean;
  publishBlockReasons?: string[];
  /** D37 C-3: 5종 발행 등급 */
  releaseTier?: import('../../im-core/release-tier').ReleaseTier;
  core?: any;
  /** Pro IM 발행 모드 (30+ 슬라이드, 5대 핵심 챕터) */
  isPro?: boolean;
  proMode?: boolean;
  /** 6종 SOTA 지면 편집 디자인+레이아웃 에디션 */
  editorialEdition?: EditorialEditionId;
  /** 입지도 랜드마크 풀 오프라인 픽스처 (렌더 경로 전용, LLM 프롬프트와 무관) */
  landmarkPoolFixture?: import('@/lib/external/landmark-pool').LandmarkPool | null;
  /** UX-05 공개 범위 정책 (live 라우트·명시 입력에서 전달, 미지정 시 pre-policy 오프라인 스냅샷 호환) */
  disclosurePolicy?: ImDisclosurePolicy;
  /** R2-G04 캐시 격리용 문서·리비전·권한 범위 식별자 */
  docId?: string;
  revisionKey?: string;
  grantScope?: string;
}

export interface PreparedSlideDeck {
  sequence: SlideSpec[];
  dataMap: Record<string, import('./data-binder').SectionData & Record<string, any>>;
  theme: PptxThemeTokens;
  docno: string;
  isBasicPreset: boolean;
  watermarkText?: string;
  blockedWarning?: string;
  warnings: string[];
  editorialEdition?: EditorialEditionId;
  dealRibbonText?: string;
  input: MobileImPptxInput;
}

export interface MobileImPptxOutput {
  buffer: Buffer;
  slideCount: number;
  fileSizeBytes: number;
  generatedAt: string;
  warnings: string[];
  /** D35 §4: 셀프 검증 감사 리포트 — 렌더 후 파서로 산출물 자체 검증 */
  auditReport?: {
    layoutViolations: string[];
    standardViolations: string[];
    totalViolations: number;
    imageCount: number;
    textCount: number;
    gateContext: Record<string, unknown>;
  };
}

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
    const directEditionCandidate =
      input.editorialEdition ??
      (isEditorialEditionId(input.visualPreset) ? input.visualPreset : undefined);
    const editionedBase: PptxThemeTokens = directEditionCandidate
      ? applyEditorialEdition(baseTheme, directEditionCandidate)
      : baseTheme;
    const theme: PptxThemeTokens = applyStudioThemeOverrides(editionedBase, input.doc?.body);

    const resolvedLogoUrl = input.logoUrl ?? theme.logoUrl;
    if (resolvedLogoUrl && !input.logoUrl) {
      input = { ...input, logoUrl: resolvedLogoUrl };
    }

    return await withThemeIsolation(theme, async () => {
      // ── 0. 사진 메타 도출 및 갤러리 플래닝 (v0.6.0) ──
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
      const coords = input.doc.body?.coordinates 
        ?? input.doc.body?.ssot_summary?.coordinates
        ?? (input.building?.lat && input.building?.lng ? { lat: Number(input.building.lat), lng: Number(input.building.lng) } : undefined);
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
      if (coords?.lat && coords?.lng && (!enrichment.cadastralMapImage || !enrichment.landPriceHistory || isMultiParcelDeck)) {
        try {
          const { enrichForBasicIm } = await import('./basic-im-enrichment');
          const pnu = input.doc.body?.ssot_summary?.pnu
            ?? input.doc.body?.pnu
            ?? input.building?.pnu;
          const pnus = input.doc.body?.ssot_summary?.pnus
            ?? input.doc.body?.pnus;
          const autoEnrichment = await enrichForBasicIm(coords, {
            pnu,
            pnus,
            address: candidateAddrForParcel || (input.doc.body?.ssot_summary?.address ?? input.building?.address),
            landAreaSqm: Number(input.doc.body?.ssot_summary?.land_area_sqm ?? input.building?.land_area_sqm ?? 0),
            posture,
            assetType: input.building?.asset_type ?? input.doc.body?.ssot_summary?.asset_type,
            landmarkPoolFixture: input.landmarkPoolFixture ?? null,
          });
          enrichment = {
            ...enrichment,
            ...autoEnrichment,
            cadastralMapImage: isMultiParcelDeck
              ? (autoEnrichment.cadastralMapImage || enrichment.cadastralMapImage)
              : (enrichment.cadastralMapImage || autoEnrichment.cadastralMapImage),
            landPriceHistory: enrichment.landPriceHistory || autoEnrichment.landPriceHistory,
            // auto 결과의 null 이 handler 단계의 유효 값을 덮어쓰지 않도록 보호
            locationPoi: autoEnrichment.locationPoi ?? enrichment.locationPoi,
            landUsePlan: enrichment.landUsePlan ?? autoEnrichment.landUsePlan,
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
          hasRentRoll: !!(
            input.doc.body?.floor_leases?.length 
            || input.doc.body?.ssot_summary?.monthly_rent_total_krw
            || input.doc.body?.ssot_summary?.total_deposit_manwon
            || input.doc.sections?.some((s: any) => s.section_type === 'lease_status')
          ),
          hasStackingPlan: !!(input.doc.body?.floor_leases?.length || input.doc.body?.stackingPlan?.length),
          // 명도 분석(추정): Pro·개발형 전용 — 명도 대상(임대 중 호실)이 있을 때만. Basic 시퀀서는 이 플래그를 읽지 않는다.
          hasEvictionEstimate: posture === 'development' && buildProEvictionData(input.doc.body) !== null,
          // D4/D8: 중개인 제공 정보 면 (body.broker_extras + photos_v2 문서 이미지) — 입력 없으면 모두 false
          ...deriveBrokerAvailability(input.doc.body),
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
      const isBasicForced = theme.presetId === 'credeal_basic';
      const isProDeck = !isBasicForced && (input.isPro || input.proMode || input.preset === 'credeal_pro' || (input.releaseTier as string) === 'pro');
      if (isBasicForced) {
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
      const docno = input.docno ?? '';

      // Basic IM 프리셋: 표지 건물 사진 차단 → 추상 기하학 커버 자동 적용 (basic-im-guide.md §2 #1)
      const isBasicPreset = theme.presetId === 'credeal_basic';

      // S9: Basic IM 프리셋 혼입 방지 가드 (basic-im-contract.ts §3)
      const deckDisclosurePolicy = input.disclosurePolicy
        ? resolveImDisclosurePolicy(input.disclosurePolicy)
        : extractExplicitImDisclosurePolicyFromBody(
            input.doc.body as Record<string, unknown> | undefined,
          );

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
          });
          if (formattedTitle) {
            dataMap['cover'].title = formattedTitle;
          }
        }
        if (!manuallyOverriddenCover && dataMap['cover'].title) {
          dataMap['cover'].title = sanitizeCoverTitleText(dataMap['cover'].title);
        }
        const rawCoverAsk = Number(ssotCover.asking_price_manwon);
        const safeCoverAsk = (Number.isFinite(rawCoverAsk) && rawCoverAsk > 0)
          ? `${Number((rawCoverAsk / 10000).toFixed(2)).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억 원`
          : (ssotCover.price_band && !String(ssotCover.price_band).includes('Infinity') ? ssotCover.price_band : '');
        dataMap['cover'].askingPrice = safeCoverAsk;
        const rawDocDate =
          input.doc.body?.approved_at ??
          input.doc.body?.as_of_date ??
          input.doc.body?.ssot_summary?.as_of_date ??
          input.doc.body?.generated_at ??
          (input.doc as any)?.updated_at ??
          (input.doc as any)?.created_at ??
          '2026-01-01T00:00:00.000Z';
        const parsedDocDate = new Date(rawDocDate);
        const safeDocDate = Number.isNaN(parsedDocDate.getTime())
          ? new Date('2026-01-01T00:00:00.000Z')
          : parsedDocDate;
        dataMap['cover'].documentDate = safeDocDate.toISOString().slice(0, 10).replace(/-/g, '.');
        (dataMap['cover'] as any).isBasicIm = true;
        (dataMap['cover'] as any).brokerPhone = input.broker?.phone ?? '';
        (dataMap['cover'] as any).brokerEmail = input.broker?.email ?? '';
        (dataMap['cover'] as any).registrationNo = input.broker?.registration_no ?? '';
        (dataMap['cover'] as any).officeAddress = input.broker?.office_address ?? '';
        (dataMap['cover'] as any).representativeName = input.broker?.representative_name ?? '';
      }

      // ── Basic IM 물건 개요 (building) 슬라이드 데이터 보강 ──
      // D07: LLM이 building 섹션을 생성하더라도 스펙이 불완전할 수 있으므로
      // enrichment/SSoT/건축물대장에서 11대 제원을 항상 구성하고 누락분을 병합
      if (isBasicPreset) {
        const ssot = input.doc.body?.ssot_summary ?? {};
        const bldg = input.building ?? {};
        const br = enrichment?.buildingRegister ?? {};
        const heroCard = input.doc.body?.heroCard ?? {};

        // 면적 포맷 헬퍼
        const fmtArea = (sqm: number | string | undefined) => {
          const v = Number(sqm);
          if (!v || isNaN(v) || !Number.isFinite(v) || v <= 0) return '-';
          return `${v.toLocaleString()}㎡ (${formatPyeong(v, 1)}평)`;
        };

        // D5: 대장(bcRat/vlRat/useAprDay/floorsAbove…) > 토지이용계획(용도지역·법정 상한) > ssot 폴백을 단일 리졸버로 처리
        const overviewSpecs = resolveOverviewSpecs(
          enrichment, ssot, heroCard, input.doc.body?.parcels,
          // 대장/SSoT 가 비어 있을 때만 중개인 메모 명시 층수·준공연도로 폴백 (● 중개인입력 라벨 병기)
          { building: bldg, core: input.core?.physical, memo: parseBuildingSpecMemoFacts(brokerMemoTextOf(input.doc.body, bldg)) },
        );
        const overviewSpecRows = buildOverviewSpecRows(overviewSpecs);
        const specHeadRows = overviewSpecRows
          .filter(([k]) => k !== '주용도' && k !== '주구조')
          .map(([k, v]) =>
            posture === 'development' && /^건폐율\s*\/\s*용적률/.test(k)
              ? [`기존 건물 ${k}`, v] as [string, string]
              : [k, v] as [string, string],
          );
        const specTailRows = overviewSpecRows.filter(([k]) => k === '주용도' || k === '주구조');

        const enrichedRows: [string, string][] = [
          ['소재지', (() => {
            if (dualAddrForDeck.twoLine) return dualAddrForDeck.twoLine;
            const addr = ssot.address || bldg.address || heroCard.address || '-';
            const cnt = Number(ssot.parcel_count ?? (Array.isArray(input.doc.body?.parcels) ? input.doc.body.parcels.length : 0));
            return addr === '-' ? addr : withParcelCountSuffix(String(addr), cnt);
          })()],
          ['대지면적', fmtArea(ssot.land_area_sqm || br.platArea || heroCard.landAreaM2 || bldg.land_area_sqm)],
          ['지목', ssot.land_category || br.jimok || '-'],
          ['건축면적', fmtArea(overviewSpecs.archArea)],
          [posture === 'development' ? '기존 연면적' : '연면적', fmtArea(ssot.total_gross_area_sqm || heroCard.totalGrossAreaSqm || bldg.total_area_sqm)],
          ...specHeadRows, // 용도지역 / 건폐율·용적률(현황+법정) / 사용승인일 / 층수 (알 수 없으면 행 생략)
          (() => {
            // D4: 건축물대장(br) 값 우선 → 기존 SSoT/hero/bldg 체인 → 중개인 입력(fallback). 전부 없으면 undefined → '-'
            const brokerSpecs = input.doc.body?.broker_physical_inputs;
            const resolvedSpecs = resolvePhysicalSpecs({
              register: {
                parkingCount: br.parkingCount || ssot.parking_count || ssot.parking_spaces || heroCard.parkingCount || bldg.parking_count || bldg.parking_spaces || br.parkingCnt,
                elevatorCount: br.elevatorCount || ssot.elevator_count || ssot.elevators || heroCard.elevatorCount || bldg.elevator_count || bldg.elevators || br.rideUseLiftCnt,
              },
              broker: { parkingCount: brokerSpecs?.parking_count, elevatorCount: brokerSpecs?.elevator_count },
            });
            const park = resolvedSpecs.parkingCount;
            const elev = resolvedSpecs.elevatorCount;
            if (!park && !elev) return ['주차 / 승강기', '-'] as [string, string]; // 둘 다 부재 → 행 제거 ('-대 / -대' 방지, Rule 37)
            if (park && elev) return ['주차 / 승강기', `${park}대 / ${elev}대`] as [string, string];
            if (park) return ['주차', `총 ${park}대`] as [string, string];
            return ['승강기', `${elev}대`] as [string, string];
          })(),
          ...specTailRows, // 주용도 / 주구조 (알 수 없으면 행 생략)
        ].filter(([, v]) => !isMissingSpecValue(v)) as [string, string][]; // 값이 없는 행 제거 ('-' / '확인 필요' 행은 출력하지 않음)

        const bldgLeftSubDefault = /미조회/.test(String(input.doc.body?.landUseConfirm?.otherLaws ?? ''))
          ? '건축물대장 기준 · 용도지역은 토지이용계획확인서 기준'
          : '건축물대장·토지이용계획확인서 기준';
        if (!dataMap['building']) {
          // LLM이 building 섹션을 생성하지 않은 경우: 전체 신규 생성
          dataMap['building'] = {
            title: '물건 개요',
            content: '',
            tables: [],
            metrics: {},
            left: {
              sub: bldgLeftSubDefault,
              rows: enrichedRows,
            },
          };
        } else if (dataMap['building'].left?.rows) {
          // LLM이 building 섹션을 생성한 경우: 누락 스펙 병합
          const specGroup = (k: string): string => {
            const c = String(k).replace(/\s+/g, '');
            // 제원 라벨이 아닌 서술형/정크 키(길거나 문장부호·마크다운 포함)는 제원 그룹으로 묶지 않는다
            // (예: '…사용승인 이후 리모델링…' 키가 '#준공' 그룹을 선점해 공부 사용승인일 행을 막던 문제)
            if (c.length > 20 || /[.,*•]/.test(c)) return c;
            if (/준공|사용승인|건축연도/.test(c)) return '#준공';
            if (/용도지역|지역\/지구|지역지구/.test(c)) return '#용도지역';
            if (/건폐율|용적률/.test(c)) return '#건폐용적';
            if (/층수|건축규모/.test(c)) return '#층수';
            if (/주차|승강기|엘리베이터/.test(c)) return '#주차승강기';
            if (/^주용도|^주요용도|^용도$/.test(c)) return '#주용도';
            if (/^주구조|^건물구조|^구조$/.test(c)) return '#주구조';
            return c;
          };
          // D5: LLM 표의 '-' / 공란 / '확인 필요' 행은 값이 없는 행이므로 제거 (실값 병합을 막거나 '-' 행으로 남지 않도록)
          const isManualUnverifiedRegister =
            ssot.building_register_source === 'manual' || !enrichment?.buildingRegister;
          dataMap['building'].left.rows = dataMap['building'].left.rows
            .filter((r: string[]) => {
              if (isMissingSpecValue(r?.[1])) return false;
              const grp = specGroup(String(r?.[0] ?? ''));
              // P-04: 6층 이상 건축물 또는 건축물대장 미매칭 상태에서 '승용 0대'가 포함된 구형 행은 제거하여 '주차: 총 N대'로 대체
              if (
                grp === '#주차승강기' &&
                /승용\s*0대/.test(String(r?.[1] ?? '')) &&
                ((overviewSpecs.floorsAbove ?? 0) >= 6 || isManualUnverifiedRegister)
              ) {
                return false;
              }
              return true;
            })
            .map((r: string[]) => {
              const grp = specGroup(String(r?.[0] ?? ''));
              const valStr = String(r?.[1] ?? '').trim();
              if (grp === '#준공' && /^\d{4}-01-01$/.test(valStr) && isManualUnverifiedRegister) {
                return [r[0], `${valStr.slice(0, 4)}년`];
              }
              return r;
            });
          // Rule 4: 제원 표에는 제원만 — LLM 이 '**자산 하이라이트**: • …' 같은 서술형 항목을 key-value 로 써서
          // 좌측 표에 하이라이트가 한 번 더(말줄임 포함) 렌더되던 문제 제거. 하이라이트는 우측 박스가 정본.
          // 그룹 병합 '이전'에 실행해야 서술형 행이 제원 그룹(예: #준공)을 선점해 공부 값을 막는 일이 없다.
          {
            const isNarrativeSpecRow = ([k, v]: string[]) => {
              const key = String(k ?? '').replace(/\s+/g, '');
              if (/하이라이트|투자포인트|핵심포인트|요약|특장점|강점|투자매력/.test(key)) return true;
              const val = String(v ?? '').trim();
              return val.startsWith('•') || (val.match(/•/g) ?? []).length >= 2;
            };
            dataMap['building'].left.rows = dataMap['building'].left.rows.filter((r: string[]) => !isNarrativeSpecRow(r));
          }
          // Rule 4: 같은 제원이 다른 라벨(예: 건축연도(사용승인일) vs 준공시점)로 이중 렌더되지 않도록 그룹 단위로 중복 제거
          // D5: 기존 값이 유효하면 LLM 값 유지, 없으면 공부(리졸버) 값 추가. 건폐율/용적률은 현황치 2개가 모두 있는 경우에만 LLM 행을 유지.
          const existingGroupRows = (g: string) =>
            ((dataMap['building'].left?.rows ?? []) as [string, string][]).filter(([k]) => specGroup(k) === g);
          for (const [key, val] of enrichedRows) {
            const g = specGroup(key);
            const existing = existingGroupRows(g);
            if (g === '#건폐용적' && existing.length > 0) {
              const joined = existing.map(([k, v]) => `${k}:${v}`).join('|').replace(/\s+/g, '');
              const llmComplete = (/건폐율/.test(joined) && /용적률/.test(joined)) || (existing.length === 1 && /\d\s*%?\s*\/\s*\d/.test(String(existing[0][1])));
              if (llmComplete) continue;
              // 불완전한 LLM 행(한쪽만 있는 경우)은 공부 값으로 교체
              dataMap['building'].left.rows = (dataMap['building'].left.rows as [string, string][]).filter(([k]) => specGroup(k) !== g);
            }
            // 주차/승강기: LLM 이 '승강기'·'주차 대수' 를 따로 쓰는 변형이 있어(실행마다 달라짐) 리졸버 행이 있으면 표준 라벨 1행으로 통일
            // 단, 이미 표준 라벨('주차 / 승강기') 1행에 명시적 '0대'가 기재된 경우('3대 / -' 축약 방지)는 기존 행을 보존한다.
            if (
              g === '#주차승강기' &&
              key === '주차 / 승강기' &&
              existing.length > 0 &&
              !(existing.length === 1 && existing[0][0] === '주차 / 승강기' && /0대/.test(String(existing[0][1])) && val.endsWith('/ -'))
            ) {
              dataMap['building'].left.rows = (dataMap['building'].left.rows as [string, string][]).filter(([k]) => specGroup(k) !== g);
            }
            if (existingGroupRows(g).length === 0) {
              dataMap['building'].left.rows.push([key, val]);
            }
          }
          // a04 가 right.rows 를 left 와 통합 렌더하므로, 값 없는 행/이미 left 에 있는 제원 그룹은 right 에서도 제거
          if (Array.isArray(dataMap['building'].right?.rows)) {
            const leftGroups = new Set((dataMap['building'].left.rows as [string, string][]).map(([k]) => specGroup(k)));
            dataMap['building'].right.rows = dataMap['building'].right.rows.filter((r: any) => {
              if (!Array.isArray(r) || r.length < 2) return true;
              if (isMissingSpecValue(r[1])) return false;
              const g = specGroup(String(r[0] ?? ''));
              return !(g.startsWith('#') && leftGroups.has(g));
            });
          }
          // (서술형 행 필터는 그룹 병합 이전으로 이동됨 — 위 참조)

          // 소재지는 SSoT 주소(다필지 표기 포함)를 정본으로 하고 항상 첫 행에 둔다 (LLM 이 도로명 주소 등으로 바꿔 쓰는 것 방지)
          {
            const rows: any[] = dataMap['building'].left.rows;
            const ssotAddr = enrichedRows.find(([k]) => k === '소재지')?.[1];
            const addrIdx = rows.findIndex((r: any[]) => String(r?.[0] ?? '').replace(/\s+/g, '') === '소재지');
            if (addrIdx >= 0) {
              if (ssotAddr && ssotAddr !== '-') rows[addrIdx] = [rows[addrIdx][0], ssotAddr];
              if (addrIdx > 0) rows.unshift(rows.splice(addrIdx, 1)[0]);
            }
          }
        } else {
          // left.rows가 없는 경우: enrichment rows로 대체
          dataMap['building'].left = {
            sub: bldgLeftSubDefault,
            rows: enrichedRows,
          };
        }
      }

      if (dataMap['building']) {
        const ssotBldg = input.doc.body?.ssot_summary ?? {};
        
        // Phase 2: 포스처별 표준 제원 보강 — 누락 필드 자동 추가
        if (dataMap['building'].left && Array.isArray(dataMap['building'].left.rows)) {
          const bldgRows = dataMap['building'].left.rows;
          const existingLabels = new Set(bldgRows.map((r: string[]) => r[0]));
          const ssotEx = input.doc.body?.ssot_summary ?? {};
          const bldg = input.building ?? {};

          // 건축면적
          if (!existingLabels.has('건축면적') && (ssotEx.arch_area_sqm || bldg.arch_area_sqm)) {
            const archM2 = Number(ssotEx.arch_area_sqm || bldg.arch_area_sqm);
            if (Number.isFinite(archM2) && archM2 > 0) {
              const archPy = (archM2 * 0.3025).toFixed(1);
              bldgRows.push(['건축면적', `${archM2.toLocaleString()}㎡ (${archPy}평)`]);
            }
          }

          // 건폐율/용적률 ('기존 건물 건폐율 / 용적률' 등 이미 존재하면 중복 삽입 방지)
          const hasBcrFarRow = Array.from(existingLabels).some((lbl) => /건폐율|용적률/.test(String(lbl)));
          if (!hasBcrFarRow) {
            const bcr = Number(ssotEx.bcr_pct ?? bldg.bcr_pct);
            const far = Number(ssotEx.far_pct ?? bldg.far_pct);
            if (Number.isFinite(bcr) && Number.isFinite(far) && bcr > 0 && far > 0) {
              let bcrFarStr = `${bcr}% / ${far}%`;
              // 법정 상한은 공식 출처일 때만 (legal-limits.ts — 용도지역명 추정치 숨김)
              const { bcrMax: maxBcr, farMax: maxFar } = verifiedLegalLimitsFromSsot(ssotEx);
              if (maxBcr && maxFar) {
                bcrFarStr += ` (법정 ${maxBcr}% / ${maxFar}%)`;
              }
              bldgRows.push(['건폐율 / 용적률', bcrFarStr]);
            }
          }

          // 지목
          if (!existingLabels.has('지목') && ssotEx.land_category) {
            bldgRows.push(['지목', String(ssotEx.land_category)]);
          }

          // 주차 상세
          if (!existingLabels.has('주차') && !existingLabels.has('주차대수') && ssotEx.parking_detail) {
            bldgRows.push(['주차', String(ssotEx.parking_detail)]);
          }

          // 도로조건
          if (!existingLabels.has('도로조건') && !existingLabels.has('접면도로') && (ssotEx.road_condition || bldg.road_condition)) {
            bldgRows.push(['도로조건', String(ssotEx.road_condition || bldg.road_condition)]);
          }

          // 신축·개발 포스처 중개인 개발 검토 제원은 공적장부 표(bldgRows)와 분리하여 devPlanRows로 적재
          const devSpec = input.doc.body?.developmentSpec;
          const devFeas = (input.doc.body?.dev_feasibility ?? devSpec ?? {}) as Record<string, any>;
          if (posture === 'development' && (devSpec || input.doc.body?.dev_feasibility)) {
            const devPlanRows: Array<[string, string]> = [];
            const devMaxFar = Number(devFeas.target_far_pct ?? devFeas.max_far_pct ?? devSpec?.maxFAR ?? devSpec?.maxFarPct);
            if (Number.isFinite(devMaxFar) && devMaxFar > 0) {
              devPlanRows.push(['검토 용적률 (미확정)', `약 ${devMaxFar.toLocaleString()}% (가정 · 인허가 미확정)`]);
            }
            const farBasis = String(devFeas.far_basis ?? '').trim();
            if (farBasis) {
              devPlanRows.push(['용적률 산정 근거', farBasis]);
            }
            const rawDevUse = String(devSpec?.use ?? devSpec?.targetUse ?? devFeas.target_use ?? '').trim();
            const DEV_USE_KO: Record<string, string> = {
              office: '업무시설(오피스)',
              officetel: '오피스텔',
              retail: '근린생활시설',
              mixed: '복합개발',
              residential: '주거시설',
              hotel: '숙박시설',
            };
            const devUseLabel = rawDevUse ? (DEV_USE_KO[rawDevUse.toLowerCase()] ?? rawDevUse) : '';
            if (devUseLabel) {
              devPlanRows.push(['계획 주용도', `${devUseLabel} (중개인 제공 · 미확정)`]);
            }
            const devTargetPy = Number(devFeas.target_gfa_pyeong ?? devSpec?.targetScalePyeong ?? devSpec?.targetScalePyung ?? bldg.layers?.planned_floor_area_pyung);
            if (Number.isFinite(devTargetPy) && devTargetPy > 0) {
              devPlanRows.push(['계획 신축규모', `지하 포함 약 ${devTargetPy.toLocaleString()}평 (중개인 제공 · 미확정)`]);
            }
            const existingOcc = String(devFeas.existing_occupancy ?? '').trim();
            if (existingOcc) {
              devPlanRows.push(['기존 건물 명도·점유', existingOcc]);
            }
            if (devPlanRows.length > 0) {
              dataMap['building'].devPlanRows = devPlanRows;
            }
          }

          if (posture === 'operating') {
            const op = resolveHotelOperating(input.doc.body, input.building);
            const opName = String(op.operator_name ?? '').trim();
            if (opName && !existingLabels.has('운영사')) {
              const modelSuffix =
                op.operating_model === 'management_contract'
                  ? ' (위탁운영)'
                  : op.operating_model === 'direct'
                  ? ' (직영)'
                  : op.operating_model === 'master_lease'
                  ? ' (마스터리스)'
                  : '';
              bldgRows.push(['운영사', `${opName}${modelSuffix}`]);
              existingLabels.add('운영사');
            }
          }
        }

        const rawAskManwon = Number(ssotBldg.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
        const askManwon = Number.isFinite(rawAskManwon) && rawAskManwon > 0 ? rawAskManwon : 0;
        const askFmt = (v: number) => {
          if (!Number.isFinite(v) || v <= 0) return '';
          if (v >= 10000) {
            const eok = Math.floor(v / 10000);
            const rem = Math.round(v % 10000);
            return rem > 0
              ? `${eok.toLocaleString()}억 ${rem.toLocaleString()}만 원`
              : `${eok.toLocaleString()}억 원`;
          }
          return `${Math.round(v).toLocaleString()}만 원`;
        };
        const rawHeroAsk = input.doc.body?.heroCard?.askingPriceDisplay ?? input.doc.body?.askingPrice ?? '';
        const safeHeroAsk = typeof rawHeroAsk === 'string' && !rawHeroAsk.includes('Infinity') && !rawHeroAsk.includes('NaN') ? rawHeroAsk : '';
        const askStr = askFmt(askManwon) || safeHeroAsk;

        // 매각가 테이블 (하단 별도 표)
        if (askStr) {
          dataMap['building'].priceTable = {
            label: '매매 희망가',
            value: `${askStr} (VAT 별도)`,
          };

          // 토지평당가 + 연면적평당가 병기 (VIM-M04 한국 중개인 1순위 검토 지표 · Rule 74 단일 면적 해석기 준수)
          const resolvedUnitAreas = resolveDisplayAreas({
            brokerLandSqm: Number(ssotBldg.land_area_sqm || input.building?.land_area_sqm) || null,
            brokerGfaSqm: Number(
              ssotBldg.total_gross_area_sqm
              || input.doc.body?.heroCard?.totalGrossAreaSqm
              || input.building?.total_area_sqm,
            ) || null,
            register: enrichment?.buildingRegister ?? null,
          });
          const rawLandPy = Number(ssotBldg.land_area_pyeong || 0);
          const landPy = resolvedUnitAreas.landSqm
            ? sqmToPyeong(resolvedUnitAreas.landSqm)
            : (Number.isFinite(rawLandPy) && rawLandPy > 0 ? rawLandPy : 0);
          const rawGfaPy = Number(ssotBldg.total_gross_area_pyeong || input.building?.total_area_pyeong || 0);
          const gfaPy = resolvedUnitAreas.gfaSqm
            ? sqmToPyeong(resolvedUnitAreas.gfaSqm)
            : (Number.isFinite(rawGfaPy) && rawGfaPy > 0 ? rawGfaPy : 0);

          const fmtPerPy = (manwonPerPy: number): string => {
            if (!Number.isFinite(manwonPerPy) || manwonPerPy <= 0) return '';
            const roundedMan = Math.round(manwonPerPy);
            if (roundedMan >= 10_000) {
              return `${(manwonPerPy / 10_000).toFixed(2)}억/평 (${roundedMan.toLocaleString()}만 원)`;
            }
            return `${roundedMan.toLocaleString()}만 원/평`;
          };

          if (Number.isFinite(askManwon) && askManwon > 0) {
            const ssotLandPerPy = subjectLandPricePerPyeongManwon(ssotBldg, input.doc.body);
            const unitPrice = ssotLandPerPy ?? (landPy > 0 ? Math.round(askManwon / landPy) : 0);
            const gfaUnitPrice = gfaPy > 0 ? Math.round(askManwon / gfaPy) : 0;
            // Rule 34 & Rule 75: 개발형(development)이거나 면적 결측으로 계산 불가할 때만 중개인 메모 토지평당가 오버라이드 허용.
            // 매각차익형(trading)·수익형·사옥형은 매매가÷대지면적(㎡ 정본) 단일 산식으로 A02·A04·A26·A27 전 구간 1원 단위까지 일치시킨다.
            const bldgPosture = String(
              input.posture || input.doc.body?.heroCard?.posture || input.doc.body?.posture || '',
            );
            const devFeasP2 = (input.doc.body?.dev_feasibility ?? input.doc.body?.developmentSpec ?? {}) as Record<string, any>;
            const devFarP2 = Number(devFeasP2.target_far_pct ?? devFeasP2.max_far_pct ?? devFeasP2.maxFAR ?? devFeasP2.maxFarPct ?? 0);
            const farPlanPy = bldgPosture === 'development' && landPy > 0 && devFarP2 > 0 ? landPy * (devFarP2 / 100) : 0;
            const farUnitPrice = farPlanPy > 0 ? Math.round(askManwon / farPlanPy) : 0;
            const rawMemoLandPrice = resolveBrokerMemoFacts(input.doc.body, input.building).development
              .landPricePerPyeongManwon;
            const statedLandPrice =
              bldgPosture === 'development' || unitPrice <= 0 ? rawMemoLandPrice : undefined;
            if (bldgPosture === 'development') {
              const devBaseLandText = statedLandPrice
                ? `토지 약 ${statedLandPrice.toLocaleString()}만 원/평 (중개인 제시)`
                : unitPrice > 0
                  ? `토지 ${fmtPerPy(unitPrice)}`
                  : '';
              const farUnitRounded = Math.round(farUnitPrice / 10) * 10;
              const farTail = farUnitRounded > 0 && farPlanPy > 0
                ? ` · 용적률 산정 연면적(약 ${Math.round(farPlanPy).toLocaleString('ko-KR')}평) 기준 약 ${farUnitRounded.toLocaleString('ko-KR')}만 원/평 (가정)`
                : '';
              if (devBaseLandText) {
                dataMap['building'].priceTable2 = {
                  label: farUnitPrice > 0 ? '평당 매매단가' : '토지평당가',
                  value: `${devBaseLandText}${farTail}`,
                };
              }
            } else if (statedLandPrice) {
              const gfaTail = gfaUnitPrice > 0 ? ` · 연면적 ${gfaUnitPrice.toLocaleString()}만 원/평` : '';
              dataMap['building'].priceTable2 = {
                label: gfaUnitPrice > 0 ? '평당 매매단가' : '토지평당가',
                value: `토지 약 ${statedLandPrice.toLocaleString()}만 원/평 (중개인 제시)${gfaTail}`,
              };
            } else if (unitPrice > 0 && gfaUnitPrice > 0) {
              dataMap['building'].priceTable2 = {
                label: '평당 매매단가',
                value: `토지 ${fmtPerPy(unitPrice)} · 연면적 ${gfaUnitPrice.toLocaleString()}만 원/평`,
              };
            } else if (unitPrice > 0) {
              dataMap['building'].priceTable2 = {
                label: '토지평당가',
                value: `약 ${fmtPerPy(unitPrice)}`,
              };
            } else if (gfaUnitPrice > 0) {
              dataMap['building'].priceTable2 = {
                label: '연면적평당가',
                value: `약 ${gfaUnitPrice.toLocaleString()}만 원/평`,
              };
            }
          }
        }
      }

      // ── 2-1. V-World / 공공 API 구조화 데이터 직접 바인딩 ──
      if (Object.keys(enrichment).length > 0) {
        const { bindFromExternalData } = await import('./data-binder');
        bindFromExternalData(enrichment, dataMap, input.doc.body);
      }

      if (!dataMap['location']) {
        const locAddress = input.doc.body?.ssot_summary?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address ?? '';
        const locRoad = input.doc.body?.ssot_summary?.road_condition ?? '';
        const locArea = input.building?.area_signal ?? input.doc.body?.ssot_summary?.area_signal ?? '';

        // G-04: locationPoi가 있으면 구체적 역명+도보시간 사용, 없으면 ssot/일반 폴백
        const poiData = enrichment?.locationPoi;
        let locTransit: string;
        if (poiData?.nearestStation?.name && !poiData._isFallback) {
          const parsedSt = parseStationName(poiData.nearestStation.name); const sName = formatStationLabel(parsedSt.name, parsedSt.lines);
          const wMin = poiData.nearestStation.walkMinutes ?? Math.max(1, Math.round((poiData.nearestStation.distanceM ?? 400) / 80));
          const dM = poiData.nearestStation.distanceM;
          locTransit = `${sName} 도보 ${wMin}분` + (dM ? ` (약 ${dM}m)` : '');
        } else {
          const locWalk = input.doc.body?.ssot_summary?.station_walk_min;
          locTransit = locWalk ? `지하철역 도보 ${locWalk}분 역세권` : '지하철 및 간선버스 인접';
        }

        const locRows: [string, string][] = [
          ['소재지', locAddress || '본건 소재지'],
          ['접면도로', locRoad],
          ['대중교통', locTransit],
          ['권역특성', `${locArea ? locArea + ' 주요 상업·업무 권역' : '본건 소재지 주변'}`],
        ];

        // G-04: 주요 랜드마크(역 제외) 행 추가
        if (poiData?.keySpots && !poiData._isFallback) {
          const landmarks = poiData.keySpots
            .filter((s: any) => s.category !== 'subway' && s.name && s.distanceM)
            .slice(0, 2);
          for (const lm of landmarks) {
            const lmWalk = Math.max(1, Math.round(lm.distanceM / 80));
            const catLabels: Record<string, string> = { hospital: '의료시설', university: '교육시설', shopping: '상업시설', landmark: '주요시설' };
            locRows.push([catLabels[lm.category] || '주요시설', `${lm.name} 도보 ${lmWalk}분 (약 ${lm.distanceM}m)`]);
          }
        }

        dataMap['location'] = {
          title: '입지 분석',
          kicker: 'Location',
          content: '',
          tables: [],
          metrics: {},
          left: {
            sub: locArea,
            source: '© 카카오맵 · 국토교통부 공간정보',
          },
          right: {
            sub: '광역 교통망 및 접근성',
            rows: locRows.slice(0, 6),
          },
        };
      }

      if (dataMap['location']) {
        dataMap['location'].coordinates = input.doc.body?.coordinates ?? null;
        dataMap['location'].mapImageUrl = input.doc.body?.mapImageUrl ?? null;
        dataMap['location'].address = input.doc.body?.ssot_summary?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address;
        dataMap['location'].areaSignal = input.building?.area_signal ?? input.doc.body?.ssot_summary?.area_signal ?? input.doc.body?.areaSignal;
        // POI 주요 스폿 (역, 상권 랜드마크) — 지도 마커 오버레이용
        const externalPoi = enrichment?.locationPoi ?? input.doc.body?.external_data?.locationPoi ?? input.doc.body?.enrichment?.locationPoi;
        dataMap['location'].poiSpots = externalPoi?.keySpots ?? input.doc.body?.poiSpots ?? [];
        // 입지 POI 정밀 선별(location-poi-selector)용: 실조회 후보 풀 + 포스처/자산유형
        dataMap['location'].poiCandidates = externalPoi?.candidateSpots ?? null;
        // 랜드마크 풀(렌더 경로 전용): enrichment 가 이미 풀을 갖고 있으면 재사용, 없으면 해석(캐시/픽스처/라이브). 실패 시 레거시 후보로 폴백.
        try {
          const locCoords = input.doc.body?.coordinates ?? input.doc.body?.ssot_summary?.coordinates;
          let lmPool = (enrichment as any)?.landmarkPool ?? null;
          if (!lmPool && locCoords?.lat && locCoords?.lng) {
            const { resolveLandmarkPool } = await import('@/lib/external/landmark-pool');
            lmPool = await resolveLandmarkPool(
              { lat: Number(locCoords.lat), lng: Number(locCoords.lng) },
              {
                posture,
                assetType: input.building?.asset_type ?? input.doc.body?.ssot_summary?.asset_type ?? null,
                fixture: input.landmarkPoolFixture ?? null,
              },
            );
          }
          if (lmPool?.candidates?.length) {
            dataMap['location'].poiCandidates = lmPool.candidates;
          }
        } catch (err) {
          log.warn('[pptx-renderer] landmark pool skipped (graceful)', err);
        }
        dataMap['location'].posture = posture;
        dataMap['location'].assetType = input.building?.asset_type ?? input.doc.body?.ssot_summary?.asset_type ?? null;
        // 중개인 실입력 원문(메모·입지 설명·소재지)에 언급된 대형 기관은 지도에서 누락하지 않는다 (렌더 전용 — LLM 프롬프트 무관)
        dataMap['location'].mentionTexts = collectBrokerMentionTexts(input.building, input.doc.body);

        // R5: 우측 입지 조건 구조화 행 및 입지 요약 콜아웃 자동 합성 (상투문 '주요 상업·업무 권역' 금지, 다중 호선 병합)
        const ssot = input.doc.body?.ssot_summary ?? {};
        const locAddress = dualAddrForDeck.singleLine || (input.doc.body?.ssot_summary?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address ?? '');
        const locRight = buildBasicLocationRightData({
          ssot,
          building: input.building ?? {},
          externalPoi,
          landmarkPool: enrichment?.landmarkPool ?? (dataMap['location'].poiCandidates ? { candidates: dataMap['location'].poiCandidates } : null),
          landUsePlan: enrichment?.landUsePlan,
          buildingRegister: enrichment?.buildingRegister,
          locationFacts: enrichment?.locationFacts,
          landPriceHistory:
            (enrichment as any)?.landPriceHistory ??
            (input.doc.body as any)?.enrichment?.landPriceHistory ??
            null,
          apartmentHouseholds:
            (enrichment as any)?.apartmentHouseholds ??
            (input.doc.body as any)?.enrichment?.apartmentHouseholds ??
            null,
          brokerExtras: readBrokerExtras(input.doc.body),
          twoLineAddress: dualAddrForDeck.singleLine || locAddress,
        });
        for (const w of locRight.warnings) warnings.push(w);

        if (!dataMap['location'].right) dataMap['location'].right = { sub: locRight.sub };
        dataMap['location'].right.locationGrades = locRight.locationGrades;
        if (locRight.rows.length >= 2) {
          dataMap['location'].right.sub = locRight.sub;
          dataMap['location'].right.rows = locRight.rows.slice(0, 6);
          if (dataMap['location'].left && /중개인\s*입력/.test(String(dataMap['location'].left.sub ?? ''))) {
            dataMap['location'].left.sub = locRight.sub;
          }
        } else {
          const locRows: Array<[string, string]> = [];
          if (locAddress) locRows.push(['소재지', locAddress]);
          const nearestSt = externalPoi?.nearestStation;
          if (nearestSt?.name) {
            locRows.push(['대중교통', `${nearestSt.name} 도보 ${nearestSt.walkMinutes ?? Math.round((nearestSt.distanceM ?? 400) / 80)}분 (약 ${nearestSt.distanceM ?? ''}m)`]);
          } else if (ssot.station_walk_min) {
            locRows.push(['대중교통', `지하철역 도보 ${ssot.station_walk_min}분 역세권`]);
          } else {
            locRows.push(['대중교통', '지하철 및 간선버스 인접']);
          }
          const road = ssot.road_condition ?? input.building?.road_condition;
          if (road) locRows.push(['도로·접근성', String(road)]);
          dataMap['location'].right.rows = locRows.slice(0, 6);
        }

        if (locRight.callout) {
          dataMap['location'].right.callout = locRight.callout;
          (dataMap['location'].right as any)._hasAutoLocationSummary = true;
        }
      }

      if (dataMap['commute']) {
        dataMap['commute'].coordinates = dataMap['location']?.coordinates ?? input.doc.body?.coordinates ?? null;
        dataMap['commute'].mapImageUrl = dataMap['location']?.mapImageUrl ?? input.doc.body?.mapImageUrl ?? null;
        dataMap['commute'].address = dataMap['location']?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address;
        dataMap['commute'].areaSignal = dataMap['location']?.areaSignal;
      }

      // 건물 개요 슬라이드에 외관 사진 우선 사용 (비사진 그래픽 제외 폴백용 후보 목록 포함)
      // 사진 0장일 때는 위성/지적 위치도를 자동 대체 이미지로 삽입
      if (dataMap['building']) {
        if (exteriorPhoto) {
          dataMap['building'].photoUrl = exteriorPhoto.url;
          dataMap['building'].candidatePhotoUrls = realPhotos.map(p => p.url);
        } else if (isBasicPreset) {
          const fallbackMapUrl =
            enrichment?.cadastralMapImage
            || input.doc.body?.cadastralImage
            || input.doc.body?.mapImageUrl
            || dataMap['location']?.left?.mapImageUrl
            || dataMap['land']?.cadastralImage
            || null;
          if (fallbackMapUrl) {
            dataMap['building'].photoUrl = fallbackMapUrl;
            dataMap['building'].allowMapFallbackPhoto = true;
            dataMap['building'].photoCaption = '지적·위성 위치도 (건물 사진 미등록 시 자동 대체)';
          }
        }
      }

      // Phase 4: SSoT 기반 토지 콜아웃 보강 — V-World 데이터 없이도 실데이터 표시
      if (dataMap['land'] && !dataMap['land'].right?.callouts?.length) {
        const ssot = input.doc.body?.ssot_summary ?? {};
        const bldg = input.building ?? {};
        dataMap['land'].ssot_summary = ssot;
        dataMap['land'].building = bldg;
      }

      // D45 M-6: 객체(CadastralMapResult) 유입 시 .base64 추출 방어
      const cadastralImgRaw = enrichment?.cadastralMapImage
        ?? input.doc.body?.cadastralMapImage
        ?? input.doc.body?.cadastralImage
        ?? input.doc.body?.enrichment?.cadastralMapImage;
      const cadastralImg = typeof cadastralImgRaw === 'object' && cadastralImgRaw !== null
        ? (cadastralImgRaw as any).base64 ?? null
        : cadastralImgRaw;
      
      if (cadastralImg) {
        if (dataMap['cadastralMap']) {
          dataMap['cadastralMap'].cadastralImage = cadastralImg;
          dataMap['cadastralMap'].mapImageUrl = cadastralImg;
        }
      }

      // ── D4/D8/R6: 중개인 제공 정보 + 토지이용계획확인원 양식 바인딩 (Basic IM 전용) ──
      if (isBasicPreset) {
        const brokerExtras = readBrokerExtras(input.doc.body);
        const brokerImages = extractBrokerImages(input.doc.body);
        const brokerMap = buildBrokerExtrasDataMap(input.doc.body, { ssot: input.doc.body?.ssot_summary ?? null, body: input.doc.body ?? null });
        for (const [k, v] of Object.entries(brokerMap)) dataMap[k] = v as any;
        const autoLocCallout = (dataMap['location']?.right as any)?._hasAutoLocationSummary
          ? dataMap['location']?.right?.callout
          : undefined;
        applyBrokerLocation(dataMap['location'], brokerExtras, brokerImages);
        if (autoLocCallout && dataMap['location']?.right) {
          dataMap['location'].right.callout = autoLocCallout;
        }
        applyBrokerRentRollPlan(dataMap['rentRoll'], brokerExtras);
        if (dataMap['rentRoll'] && Array.isArray((dataMap['rentRoll'] as any).brokerPostAcquisitionPlan) && (dataMap['rentRoll'] as any).brokerPostAcquisitionPlan.length > 0) {
          const rrYieldSet = buildYieldSetFromBody(input.doc.body as Record<string, any>);
          if (rrYieldSet.stabilized && rrYieldSet.stabilized.value > 0 && rrYieldSet.stabilized.kind !== 'reserve_excluded') {
            const asIsVal = rrYieldSet.grossYieldNetOfDeposit ?? 0;
            const stabVal = rrYieldSet.stabilized.value;
            const delta = stabVal - asIsVal;
            const deltaTag = asIsVal > 0 && delta > 0 ? ` (현행 ${asIsVal.toFixed(2)}% 대비 +${delta.toFixed(2)}%p)` : '';
            (dataMap['rentRoll'] as any).brokerPostAcquisitionTitle =
              `매입 후 전략 — 전환 시 안정화 기대수익률 ${stabVal.toFixed(2)}%${deltaTag} · 중개인입력`;
          }
        }
        if (deckDisclosurePolicy) {
          applyImDisclosurePolicyToDeck(
            dataMap as Record<string, unknown>,
            deckDisclosurePolicy,
            input.doc.body as Record<string, unknown> | undefined,
            input.building as Record<string, unknown> | undefined,
            input.broker as Record<string, unknown> | undefined,
          );
        }

      if (isBasicPreset) {
          dataMap['land'] = buildBasicLandSlideData({
            existingLandData: dataMap['land'],
            enrichment,
            ssot: input.doc.body?.ssot_summary ?? {},
            building: input.building ?? {},
            body: input.doc.body ?? {},
            cadastralImg,
          }) as any;
        }
        // 면적 행 표기 정밀도 통일: 평→㎡ 환산 잔여 소수(3,842.644㎡)는 소수 1자리로 (표시 전용, 값 불변)
        normalizeAreaRowsPrecision(dataMap, {
          totArea: Number(enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea) || null,
          platArea: Number(enrichment?.buildingRegister?.platArea) || null,
          archArea: Number(enrichment?.buildingRegister?.archArea) || null,
          gfaAuthoritative: isRegisterTrustworthy(enrichment?.buildingRegister),
        });
        // 면적 단일 해석기 경고(중개인 연면적 ≠ 대장) — 중개인 검토용
        {
          const ssotA = input.doc.body?.ssot_summary ?? {};
          const areaRes = resolveDisplayAreas({
            brokerLandSqm: Number(ssotA.land_area_sqm) || null,
            brokerGfaSqm: Number(ssotA.total_gross_area_sqm) || null,
            register: enrichment?.buildingRegister ?? null,
          });
          for (const w of areaRes.warnings) warnings.push(`[AREA-RECONCILE] ${w}`);
        }
        // 렌트롤 자동 합계 행 정밀도 정합(A24): 반올림된 행 합(1,441.2)이 대장 연면적(1,441.15)과 반올림 오차 이내면 대장값 표기
        const regTotArea = Number(enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea);
        if (dataMap['rentRoll'] && Number.isFinite(regTotArea) && regTotArea > 0) {
          (dataMap['rentRoll'] as any).registerTotalAreaSqm = regTotArea;
        }
        // R8: 건축물대장 층별개요 용도 카테고리 전달
        if (dataMap['rentRoll']) {
          if (Array.isArray(enrichment?.buildingRegister?.floors)) {
            (dataMap['rentRoll'] as any).buildingRegisterFloors = enrichment.buildingRegister.floors;
          }
          if (enrichment?.buildingRegister?.mainPurpose) {
            (dataMap['rentRoll'] as any).mainPurpose = enrichment.buildingRegister.mainPurpose;
          }
        }
        // 합계 행 'N개 호실' — 비임대 공용·설비 행(기계실·주차장 등)은 호실 수에서 제외 (점유 SSOT 와 동일 모집단)
        if (dataMap['rentRoll'] && Array.isArray(input.doc.body?.floor_leases)) {
          const nonLeasable = (input.doc.body.floor_leases as any[]).filter(r => r && isNonLeasableLeaseRow(r)).length;
          if (nonLeasable > 0) (dataMap['rentRoll'] as any).nonLeasableRowCount = nonLeasable;
        }
        // v1.5 §9.1 — 면적 표기 단위(G9)와 계산된 사실 각주(V06·V07~V09). 값이 없으면 키 자체를 달지 않는다
        if (dataMap['rentRoll']) {
          const rrData = dataMap['rentRoll'] as any;
          if (!rrData.areaInputUnit) rrData.areaInputUnit = resolveAreaInputUnit(input.doc.body?.rent_roll_meta);
          const factsNote = buildRentrollFactsNote(input.doc.body?.rentroll_checks);
          if (factsNote) rrData.rentrollFactsNote = factsNote;
          if (Array.isArray(input.doc.body?.floor_leases)) {
            const expCounts = new Map<string, number>();
            for (const fl of input.doc.body.floor_leases as any[]) {
              if (!fl || fl.is_vacant || isNonLeasableLeaseRow(fl)) continue;
              const rawExp = String(fl.expiryDate ?? fl.expiry_date ?? fl.contract_end ?? fl.lease_end ?? '').trim();
              const mYr = rawExp.match(/^(20\d{2})/);
              if (mYr) expCounts.set(mYr[1], (expCounts.get(mYr[1]) ?? 0) + 1);
            }
            if (expCounts.size > 0) {
              const distSummary = Array.from(expCounts.entries())
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([yr, cnt]) => `${yr}년 ${cnt}건`)
                .join(' · ');
              rrData.expiryDistributionNote = `만기 분포: ${distSummary}`;
              rrData.rentrollFactsNote = rrData.rentrollFactsNote
                ? `${rrData.rentrollFactsNote} · 만기 분포: ${distSummary}`
                : `만기 분포: ${distSummary}`;
            }
          }
          if (isBasicPreset && input.doc.body?.show_stacking_plan !== true) {
            rrData.hideStackingPlan = true;
          }
          if (posture === 'owner_occupied' && Array.isArray(input.doc.body?.floor_leases)) {
            const ownerOcc = summarizeLeaseOccupancy((input.doc.body.floor_leases as any[]).filter(Boolean));
            if (ownerOcc.leased === 0 && ownerOcc.vacant === 0) {
              rrData.kicker = 'OCCUPANCY & HANDOVER';
              rrData.title = '층별 점유 및 인도 현황';
              rrData.overrideHeaderTitle = true;
              rrData.isOwnerOccupiedOnly = true;
              rrData.summaryUnitCountLabel = '전 층 매도인 자가사용 (인도 협의)';
              const ooPark = Number(input.building?.parking_spaces ?? input.doc.body?.ssot_summary?.parking_spaces ?? 0);
              const ooElev = Number(input.building?.elevators ?? input.doc.body?.ssot_summary?.elevators ?? input.building?.elevator_count ?? input.doc.body?.ssot_summary?.elevator_count ?? 0);
              const ooFloorAbove = Number(input.building?.floors_above ?? input.doc.body?.ssot_summary?.floors_above ?? 0);
              const ooFloorBelow = Number(input.building?.floors_below ?? input.doc.body?.ssot_summary?.floors_below ?? 0);
              const ooParts = [
                ooPark > 0 ? `주차 ${ooPark}대` : '',
                ooElev > 0 ? `승강기 ${ooElev}대` : '',
                ooFloorAbove > 0 ? `${ooFloorBelow > 0 ? `지하 ${ooFloorBelow}층~` : ''}지상 ${ooFloorAbove}층` : '',
              ].filter(Boolean);
              if (ooParts.length > 0) rrData.ownerSpecSummary = ooParts.join(' · ');
            }
          }
        }

        // 기대수익률 임대차 현황 별도 슬라이드(6-2p) 바인딩 (단일 면적 단위 변환 준수, Rule 74)
        if (sequenceInput.hasExpectedRentRoll && Array.isArray(input.doc.body?.expected_rent_roll)) {
          const expRaw = input.doc.body.expected_rent_roll as any[];
          const rawExpMeta = (input.doc.body?.expected_rent_roll_meta ?? input.doc.body?.rent_roll_meta) as any;
          const expAreaUnit: 'sqm' | 'pyeong' =
            (dataMap['rentRoll'] as any)?.areaInputUnit === 'pyeong' ||
            resolveAreaInputUnit(rawExpMeta) === 'pyeong' ||
            rawExpMeta?.areaInputUnit === 'pyeong'
              ? 'pyeong'
              : 'sqm';
          const baselineRows = Array.isArray((dataMap['rentRoll'] as any)?.fullTableRowsForStacking)
            ? ((dataMap['rentRoll'] as any).fullTableRowsForStacking as any[][])
            : Array.isArray((dataMap['rentRoll'] as any)?.tableRows)
              ? ((dataMap['rentRoll'] as any).tableRows as any[][])
              : [];
          const hasPositiveArea = (v: unknown) => {
            const n = Number(String(v ?? '').replace(/,/g, ''));
            return Number.isFinite(n) && n > 0;
          };
          const formatSqmInTargetUnit = (rawSqm: unknown, alreadyConvertedFallback: unknown): string => {
            if (hasPositiveArea(rawSqm)) {
              const sqmVal = Number(String(rawSqm).replace(/,/g, ''));
              const valInUnit = expAreaUnit === 'pyeong' ? sqmToPyeong(sqmVal) : sqmVal;
              return valInUnit.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
            }
            if (hasPositiveArea(alreadyConvertedFallback)) {
              const n = Number(String(alreadyConvertedFallback).replace(/,/g, ''));
              return n.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
            }
            return '-';
          };
          const expRows = sortRentRollTopDown(
            expRaw.map((r: any, idx: number) => {
              if (Array.isArray(r)) return r;
              const rawFloor = String(r.floor ?? '-').trim();
              const rowUnitLabel = String(r.unitLabel ?? r.unit_label ?? r.unit ?? '').trim();
              const rowTenant = String(r.tenantName ?? r.tenant_name ?? r.tenant ?? '').trim();
              const floorHeadToken = rawFloor.split(/\s+/)[0] || rawFloor;
              const matchedBase =
                baselineRows.find((br) => {
                  if (!Array.isArray(br)) return false;
                  const bFloor = String(br[0] ?? '').trim();
                  return (
                    (bFloor === rawFloor || bFloor.startsWith(`${floorHeadToken} `)) &&
                    (!rowTenant || String(br[1] ?? '').trim() === rowTenant)
                  );
                }) ||
                baselineRows.find((br) => {
                  if (!Array.isArray(br)) return false;
                  const bFloor = String(br[0] ?? '').trim();
                  return bFloor === rawFloor || bFloor.startsWith(`${floorHeadToken} `);
                }) ||
                (expRaw.length === baselineRows.length ? baselineRows[idx] : undefined);
              const displayFloor =
                rowUnitLabel && !rawFloor.includes(rowUnitLabel)
                  ? `${rawFloor} ${rowUnitLabel}`.trim()
                  : matchedBase?.[0] &&
                      String(matchedBase[0]).startsWith(`${rawFloor} `) &&
                      !rawFloor.includes('호')
                    ? String(matchedBase[0])
                    : rawFloor;
              const rawLeaseSqm = r.leasableAreaSqm ?? r.areaSqm ?? r.area_sqm ?? r.area_m2 ?? '';
              const rawExclSqm = r.exclusiveAreaSqm ?? r.exclusive_area_sqm ?? '';
              const dep = Number(r.depositManwon ?? r.deposit_manwon ?? 0) || 0;
              const rent = Number(r.monthlyRentManwon ?? r.rent_manwon ?? r.monthlyRent ?? 0) || 0;
              const mgmt = Number(r.managementFeeManwon ?? r.mgmt_fee_manwon ?? 0) || 0;
              const totalM = mgmt > 0 ? rent + mgmt : rent;
              const tenantStr = String(r.tenantName ?? r.tenant_name ?? r.tenant ?? '공실 임대 예정').trim();
              let sectorStr = String(r.sector ?? r.use ?? r.purpose ?? '-').trim();
              if (tenantStr && sectorStr.startsWith(`${tenantStr} / `)) {
                sectorStr = sectorStr.slice(tenantStr.length + 3).trim() || '-';
              }
              return [
                displayFloor,
                tenantStr,
                sectorStr,
                formatSqmInTargetUnit(rawLeaseSqm, matchedBase?.[3]),
                formatSqmInTargetUnit(rawExclSqm, matchedBase?.[4]),
                dep > 0 ? dep.toLocaleString('en-US') : '-',
                rent > 0 ? rent.toLocaleString('en-US') : '-',
                mgmt > 0 ? mgmt.toLocaleString('en-US') : '-',
                totalM > 0 ? totalM.toLocaleString('en-US') : '-',
                String(r.expiryDate ?? r.expiry_date ?? '-'),
              ];
            }),
          );
          const unitColSuffix = expAreaUnit === 'pyeong' ? '평' : '㎡';
          const defaultHead = [
            '층',
            '임차인',
            '용도',
            `임대면적(${unitColSuffix})`,
            `전용면적(${unitColSuffix})`,
            '보증금(만원)',
            '월임대료(만원)',
            '관리비(만원)',
            '월합계(만원)',
            '만기일',
          ];
          const resolvedExpHead = (dataMap['rentRoll'] as any)?.tableHead ?? defaultHead;
          dataMap['expectedRentRoll'] = {
            kicker: 'Expected Rent Roll',
            title: '기대수익률 임대차 현황',
            content: '',
            metrics: {},
            tableHead: resolvedExpHead,
            tableRows: expRows,
            baselineRows,
            tables: [{ headers: resolvedExpHead, rows: expRows }],
            hideStackingPlan: true,
            areaInputUnit: expAreaUnit,
            commonNote: '현행 대비 전환·개선 가정에 따라 변경된 셀은 이탤릭·음영으로 표시됩니다. (공실 해소·리모델링 등)',
          };
        }
      }

      // 면책 조항과 provenance 배지 설명은 법적 고정 텍스트 (§10, §18)
      // 사용자 입력이 있으면 우선 적용, 없으면 기본값 사용
      const disclaimerText = input.doc.body?.disclaimer
        ?? input.doc.body?.closingDisclaimer
        ?? '본 자료는 투자 권유가 아니며, 기재된 정보의 정확성을 보증하지 않습니다.';

      dataMap['closing'] = {
        title: input.doc.body?.closingTitle ?? '표기 기준 및 면책',
        content: '',
        tables: [],
        metrics: {},
        posture,
        isBlind: Boolean(input.doc.body?.is_blind || input.doc.body?.blind),
        disclaimer: disclaimerText,
        footerText: [companyName, docno].filter(Boolean).join(' · '),
        logoUrl: input.logoUrl,
        badges: input.doc.body?.provenanceBadges ?? [
          // §10 provenance 배지 — 법적 고정 라벨
          { label: '✓ 공부확인', description: '등기부·대장 등 공적 장부 직접 확인', score: '1.00' },
          { label: '★ 전문가검증', description: '세무사·감정평가사 등 전문가 확인', score: '0.95' },
          { label: '▲ 매도인고지', description: '매도인이 구두 또는 서면으로 고지', score: '0.65' },
          { label: '● 중개인입력', description: '중개인 현장 조사 및 경험 기반 입력', score: '0.60' },
          { label: '◇ AI추정·가정', description: '시나리오 분석 및 AI 모델 추정', score: '0.30' },
        ],
      };

      // 실제 DB 값만 사용 — 부재 필드는 '' → A10이 해당 행 생략 (Rule 34/37: 더미 플레이스홀더 금지)
      if (input.broker) {
        dataMap['closing'].brokerContact = {
          name: input.broker?.display_name?.trim() || '',
          representativeName: input.broker?.representative_name?.trim() || '',
          phone: input.broker?.phone?.trim() || '',
          email: input.broker?.email?.trim() || '',
          company: input.broker?.company_name?.trim() || '',
          registrationNo: input.broker?.registration_no?.trim() || '',
          officeAddress: input.broker?.office_address?.trim() || '',
        };
      }

      // Basic IM: 클로징 타이틀 및 브로커 연락처 (basic-im-guide §2 #9) + D2: closing_line 보존
      if (isBasicPreset) {
        dataMap['closing'].title = '문의 및 유의사항';
        (dataMap['closing'] as any).isBasicIm = true;
        const closingLeases = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
        const closingOcc = closingLeases.length > 0 ? summarizeLeaseOccupancy(closingLeases.filter(Boolean)) : null;
        const isAllVacantClosing = Boolean(
          closingOcc &&
          closingOcc.leased === 0 &&
          closingOcc.vacant > 0 &&
          Number(input.doc.body?.ssot_summary?.monthly_rent_total_manwon ?? 0) === 0,
        );
        (dataMap['closing'] as any).isAllVacant = isAllVacantClosing;
        (dataMap['closing'] as any).closingLine = readBrokerExtras(input.doc.body)?.closing_line ?? '';
        // 실제 DB 값만 사용 — 부재 필드는 '' → A10이 해당 행 생략 (Rule 34/37: 더미 플레이스홀더 금지)
        dataMap['closing'].brokerContact = {
          name: input.broker?.display_name?.trim() || '',
          representativeName: input.broker?.representative_name?.trim() || '',
          phone: input.broker?.phone?.trim() || '',
          email: input.broker?.email?.trim() || '',
          company: input.broker?.company_name?.trim() || '',
          registrationNo: input.broker?.registration_no?.trim() || '',
          officeAddress: input.broker?.office_address?.trim() || '',
        };
      }

      // ── 갤러리 데이터 (v0.6.0: 동적 멀티 슬라이드 바인딩) ──
      if (gallerySpecs.length > 0) {
        gallerySpecs.forEach((spec) => {
          dataMap[spec.dataKey] = {
            kicker: spec.kicker,
            title: spec.title,
            content: '',
            tables: [],
            metrics: {},
            photos: spec.photos,
            photoUrls: spec.photos.map(p => p.url),
            layout: spec.layout,
            group: spec.group,
          };
        });
      }

      // 레거시 키 fallback (단일 gallery 호출 대응, 비표준 .wdp 필터링)
      const rawPhotoUrls = input.doc.body?.photo_urls ?? [];
      const rawPhotos = input.doc.body?.photos ?? [];
      const photoUrls = rawPhotoUrls.filter((u: string) => typeof u === 'string' && !u.toLowerCase().endsWith('.wdp'));
      const photos = rawPhotos.filter((p: any) => typeof p?.url === 'string' && !p.url.toLowerCase().endsWith('.wdp')
        && p.excluded !== true
        && !GALLERY_EXCLUDE_CATEGORIES.has(String(p.category || p.type || '').toLowerCase()));
      const galUrls = (gallerySpecs[0]?.photos.map(p => p.url) || (rawPhotos.length > 0 ? photos.map((p: any) => p.url) : photoUrls)).filter((u: string) => !u?.toLowerCase().endsWith('.wdp'));
      const galPhotos = (gallerySpecs[0]?.photos || photos).filter((p: any) => !p?.url?.toLowerCase().endsWith('.wdp'));
      dataMap['gallery'] = {
        title: (galPhotos.length === 0 && galUrls.length === 0) ? '현장 실사 안내' : (gallerySpecs[0]?.title || '현장 사진'),
        kicker: (galPhotos.length === 0 && galUrls.length === 0) ? 'SITE INSPECTION' : (gallerySpecs[0]?.kicker || 'GALLERY'),
        content: '',
        tables: [],
        metrics: {},
        photoUrls: galUrls,
        photos: galPhotos,
        layout: gallerySpecs[0]?.layout,
      };

      // Basic IM 전용: 투자수익률 산식 슬라이드 데이터 바인딩 (basic-im-guide.md §3.3)
      if (theme.presetId === 'credeal_basic') {
        // --- SSoT 우선 참조 (Phase 2-c) ---
        const fin = input.doc.body?.financials as Record<string, any> | undefined;
        const hasSsotYield = fin?.grossYieldOnEquity != null && Number.isFinite(fin.grossYieldOnEquity);

        // D10: 단일 YieldSet — 요약 슬라이드(heroCard.capRateBase)와 같은 body.financials / ssot / floor_leases 원천에서 읽는다.
        const yieldSet = buildYieldSetFromBody(input.doc.body as Record<string, any>);
        const ssot = input.doc.body?.ssot_summary ?? {};
        const askManwon = Number(ssot.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
        const rawDepositKrw =
          yieldSet.assumptions.depositKrw > 0
            ? yieldSet.assumptions.depositKrw
            : Number(ssot.total_deposit_manwon ?? ssot.deposit_total_manwon ?? 0) * 10_000;
        const rawMonthlyRentKrw = Number(
          ssot.monthly_rent_total_krw ??
            (ssot.monthly_rent_total_manwon != null ? Number(ssot.monthly_rent_total_manwon) * 10_000 : 0),
        );
        const effectiveAnnualRentKrw =
          yieldSet.annualRentKrw > 0
            ? yieldSet.annualRentKrw
            : (hasSsotYield && fin?.annualRentBil)
              ? fin.annualRentBil * 1_0000_0000
              : rawMonthlyRentKrw * 12;
        const leasesForYield = ((input.doc.body?.floor_leases || []) as Record<string, any>[]).filter(Boolean);
        const occForYield = leasesForYield.length > 0 ? summarizeLeaseOccupancy(leasesForYield) : null;
        let vacPct = Number(ssot.vacancy_pct ?? 0);
        if (vacPct === 0 && occForYield && occForYield.vacant > 0 && occForYield.vacancyPct != null) {
          vacPct = occForYield.vacancyPct;
        }
        const askKrw = askManwon * 10000;
        const denominator = askKrw - rawDepositKrw;
        const rawCapRateAsIs = (denominator > 0 && Number.isFinite(denominator) && Number.isFinite(effectiveAnnualRentKrw))
          ? (effectiveAnnualRentKrw / denominator * 100)
          : 0;
        const fallbackCapRateAsIs = Number.isFinite(rawCapRateAsIs) && rawCapRateAsIs > 0 ? rawCapRateAsIs : 0;

        const capRateAsIs = yieldSet.grossYieldNetOfDeposit ?? (hasSsotYield ? fin!.grossYieldOnEquity : fallbackCapRateAsIs);
        const capRateStabilized = yieldSet.stabilized?.value;

        dataMap['yieldFormula'] = {
          title: '투자수익률 분석',
          kicker: 'Yield',
          content: '',
          tables: [],
          metrics: {},
          annualRent: effectiveAnnualRentKrw,
          totalDeposit: rawDepositKrw,
          askingPrice: askKrw,
          vacancyPct: vacPct,
          leasedUnitCount: occForYield?.leased ?? (effectiveAnnualRentKrw > 0 ? 1 : 0),
          vacantUnitCount: occForYield?.vacant ?? 0,
          capRateAsIs,
          capRateStabilized,
          // D10: 목표임대료 계산이 실제로 뒷받침할 때만 캡션 존재 (공실충당 기준(참고)에는 캡션 없음)
          stabilizedAssumption: yieldSet.stabilized?.caption ?? undefined,
          yieldSet,
          // Phase C가 추가하는 중개인 입력(없을 수 있음) — 토지 평당가 서술에만 사용, 수익률 비교 근거로는 쓰지 않는다
          marketComps: Array.isArray((input.doc.body as any)?.broker_extras?.market_comps)
            ? (input.doc.body as any).broker_extras.market_comps
            : undefined,
          // Phase 2: 공시지가 10년 추이 (수익률 슬라이드 고도화)
          ...(() => {
            // 다필지: 대표 필지 단가 × 전체 면적 은 토지 비중을 왜곡하므로 기준을 명시/보정한다.
            const baseLph = enrichment?.landPriceHistory ?? input.doc.body?.enrichment?.landPriceHistory ?? null;
            const ps = summarizeParcels(input.doc.body?.parcels);
            const totalLand = Number(ssot.land_area_sqm ?? 0);
            if (!ps.isMulti || !baseLph) return { landPriceHistory: baseLph, landAreaSqm: totalLand };
            if (ps.weightedOfficialPricePerM2) {
              return {
                landPriceHistory: { ...baseLph, latestPricePerSqm: ps.weightedOfficialPricePerM2 },
                landAreaSqm: totalLand,
                landPriceBasis: 'weighted',
              };
            }
            // 전 필지 단가 미입력: 단가는 대표 필지 기준으로 표기하고, 전체 면적과 곱하는 토지 비중은 산출하지 않는다.
            return { landPriceHistory: baseLph, landAreaSqm: 0, landPriceBasis: 'representative' };
          })(),
          officialLandPricePerSqm:
            Number(
              enrichment?.landPrice?.officialPricePerM2 ||
                enrichment?.landUsePlan?.pblntfPclnd ||
                ssot.official_land_price_per_sqm ||
                (input.doc.body as any)?.official_land_price_per_sqm ||
                0,
            ) || undefined,
          grossFloorAreaSqm: resolveDisplayAreas({
            brokerLandSqm: Number(ssot.land_area_sqm) || null,
            brokerGfaSqm: Number(ssot.total_gross_area_sqm || input.building?.total_area_sqm) || null,
            register: enrichment?.buildingRegister ?? null,
          }).gfaSqm,
          areaSignal: input.building?.area_signal ?? ssot.area_signal ?? '',
          pnu: String(ssot.pnu ?? input.doc.body?.pnu ?? input.building?.pnu ?? ''),
          address: String(dualAddrForDeck.singleLine || ssot.address || input.building?.address || ''),
          regionalLandPriceRates: enrichment?.regionalLandPriceRates
            ?? input.doc.body?.enrichment?.regionalLandPriceRates
            ?? getRegionalLandPriceRateSeries({
              pnu: String(ssot.pnu ?? input.doc.body?.pnu ?? input.building?.pnu ?? ''),
              address: String(dualAddrForDeck.singleLine || ssot.address || input.building?.address || ''),
            }),
        };
      }

      // heroCard 데이터를 summary에 매핑
      const heroCard = input.doc.body?.heroCard ?? {};
      if (!dataMap['summary']) {
        dataMap['summary'] = {
          title: '핵심 투자 지표',
          content: '',
          tables: [],
          metrics: [],
          leadSentence: heroCard.hookText ?? '',
          callouts: [],
        };
      }
      dataMap['summary'].heroCard = heroCard;
      dataMap['summary'].ssot_summary = input.doc.body?.ssot_summary;
      dataMap['summary'].enrichment = enrichment;
      dataMap['summary'].station_name = input.doc.body?.ssot_summary?.station_name ?? (enrichment?.locationPoi?.nearestStation?.name);
      dataMap['summary'].station_walk_min = input.doc.body?.ssot_summary?.station_walk_min ?? (enrichment?.locationPoi?.nearestStation?.walkMinutes);
      dataMap['summary'].asking_price_manwon = input.doc.body?.ssot_summary?.asking_price_manwon ?? input.doc.body?.asking_price_manwon;
      dataMap['summary'].askingPrice = dataMap['cover']?.askingPrice ?? dataMap['building']?.priceTable?.value;

      // 2026-10-05: Basic IM 요약 — 실데이터 기반 리드 문장 / 3대 투자 포인트 / 물건 개요 하이라이트
      //   - 템플릿 상투 문구(premium-template-engine 폴백) 대체, 리드 == 포인트01 중복 제거 (Rule 4)
      //   - 데이터가 없는 항목은 만들지 않음 (Rule 34) — 부족분만 템플릿이 아닌 기존 포인트로 보충
      if (theme.presetId === 'credeal_basic') {
        const summaryFacts = extractSummaryFacts({
          posture,
          body: input.doc.body ?? {},
          building: input.building ?? {},
          enrichment: enrichment ?? {}, core: (input as any).core ?? null, specRows: (dataMap['building']?.left?.rows ?? []) as Array<[string, string]>,
        });
        const priorPoints: string[] = [
          ...(Array.isArray(dataMap['summary'].keyPoints) ? dataMap['summary'].keyPoints : []),
          ...(Array.isArray(heroCard.keyPoints) ? heroCard.keyPoints : []),
        ].map((p: unknown) => String(p ?? ''));
        const hl = buildSummaryHighlights(summaryFacts, priorPoints);
        if (summaryFacts.lease?.reconcileWarning) warnings.push(`[LEASE-RECONCILE] ${summaryFacts.lease.reconcileWarning}`);
        if (Array.isArray(hl.warnings)) warnings.push(...hl.warnings);
        if (hl.points.length > 0) dataMap['summary'].keyPoints = hl.points;
        const rawCustomAxios = Array.isArray(input.doc.body?.axios_highlights) && input.doc.body.axios_highlights.length > 0
          ? input.doc.body.axios_highlights
          : Array.isArray(input.doc.body?.axiosHighlights)
            ? input.doc.body.axiosHighlights
            : [];
        const customAxiosPoints = rawCustomAxios
          .map((h: any) => {
            if (typeof h === 'string') return h.trim();
            const head = String(h?.headline || '').trim();
            const brief = String(h?.brief || '').trim();
            if (!head && !brief) return '';
            if (!head) return brief;
            return brief && !head.includes(brief) ? `${head} — ${brief}` : head;
          })
          .filter(Boolean);
        if (customAxiosPoints.length > 0) {
          dataMap['summary'].keyPoints = customAxiosPoints.slice(0, 3);
          (dataMap['summary'] as any).hasExplicitBrokerAxiosPoints = true;
        }
        if (hl.lead) dataMap['summary'].leadSentence = hl.lead;
        else if (isBoilerplateHighlight(String(dataMap['summary'].leadSentence ?? ''))) dataMap['summary'].leadSentence = '';
        if (hl.hasBrokerInput) dataMap['summary'].hasBrokerInput = true;
        if (!isBasicPreset && dataMap['building'] && hl.shortHighlights.length > 0) {
          dataMap['building'].assetHighlights = hl.shortHighlights;
        }
        if (isBasicPreset && dataMap['building']) {
          dataMap['building'].suppressAssetHighlight = true;
        }
      }

      if (posture === 'owner_occupied' && (!dataMap['summary'].keyPoints || dataMap['summary'].keyPoints.length === 0)) {
        const areaSig = input.building?.area_signal ?? input.doc.body?.ssot_summary?.area_signal ?? '도심 업무권역';
        dataMap['summary'].keyPoints = [
          `사옥 가치: ${areaSig} 내 독립 사옥 확보를 통한 중장기 자산 가치 확보`,
          '비용 절감: 임차료 지출을 법인 자산 축적으로 전환하는 재무 타당성 분석',
          '기업 브랜딩: 사옥 단독 명칭 표기(간판 설치권) 및 기업 대외 신인도 제고',
        ];
      }

      // I-03 fix + FIX-RC5: dataMap['summary'].metrics나 heroCard.stats가 비어 있을 때만 SSoT/body/building에서 자동 구성
      const existingMetrics = dataMap['summary']?.metrics;
      if ((!existingMetrics || existingMetrics.length === 0) && (!heroCard.stats || heroCard.stats.length === 0)) {
        const ssot = input.doc.body?.ssot_summary ?? {};
        const bldg = input.building ?? {};
        const autoStats: Array<{label: string; value: string; unit?: string; sub?: string}> = [];
        // SSoT 우선 소스
        if (ssot.price_band) autoStats.push({ label: '매매 희망가', value: ssot.price_band });
        else if (ssot.asking_price_manwon) {
          const val = Number(ssot.asking_price_manwon);
          const formatted =
            val >= 10000
              ? `${Number((val / 10000).toFixed(val % 10000 === 0 ? 0 : 1)).toLocaleString('ko-KR', { maximumFractionDigits: val % 10000 === 0 ? 0 : 1 })}억원`
              : `${val.toLocaleString()}만원`;
          autoStats.push({ label: '매매 희망가', value: formatted });
        }
        const autoYs = buildYieldSetFromBody(input.doc.body as Record<string, any>);
        const asIsPct = autoYs.grossYieldNetOfDeposit;
        const stabilizedSub =
          autoYs.stabilized && autoYs.stabilized.kind !== 'reserve_excluded' && autoYs.stabilized.value > 0
            ? `가정 기대 ${autoYs.stabilized.value.toFixed(2)}% (증빙 필요)`
            : undefined;
        const gfaNumForTr = Number(ssot.total_gross_area_sqm ?? bldg.total_gross_area_sqm ?? 0);
        const trLeasesAll = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
        const trSummed = posture === 'trading' ? sumLeasedRentRoll(trLeasesAll.filter(Boolean)) : null;
        const trMonthlyRent = trSummed?.monthlyRentManwon ?? 0;
        const trActiveSqm = trLeasesAll
          .filter((r: any) => r && !r.is_vacant && String(r.lease_state ?? '') !== '공실')
          .reduce((s: number, r: any) => s + (Number(r.area_sqm) || 0), 0);
        const trPartialPct =
          posture === 'trading' && gfaNumForTr > 0 && trActiveSqm > 0 && trActiveSqm < gfaNumForTr * 0.85
            ? Math.round((trActiveSqm / gfaNumForTr) * 100)
            : 0;
        if (asIsPct != null && asIsPct > 0) {
          autoStats.push({
            label: '현행 임대수익률',
            value: `${asIsPct.toFixed(2)}%`,
            sub:
              stabilizedSub ??
              (posture === 'trading'
                ? (trMonthlyRent > 0 && trPartialPct > 0
                    ? `월 ${trMonthlyRent.toLocaleString('ko-KR')}만 · 면적임대 ${trPartialPct}% · 운영비 차감 전 · 미검증`
                    : trMonthlyRent > 0
                      ? `월 ${trMonthlyRent.toLocaleString('ko-KR')}만 · 운영비 차감 전 · 미검증`
                      : trPartialPct > 0
                        ? `면적임대 약 ${trPartialPct}% 기준 · 운영비 차감 전 · 미검증`
                        : '운영비 차감 전 · 중개인·미검증')
                : '운영비 차감 전 · 보증금 승계'),
          });
        } else if (autoYs.stabilized && autoYs.stabilized.kind !== 'reserve_excluded' && autoYs.stabilized.value > 0) {
          autoStats.push({
            label: `${autoYs.stabilized.label || '기대수익률'} (참고)`,
            value: `${autoYs.stabilized.value.toFixed(2)}%`,
            sub: '추정치 · 증빙 필요',
          });
        } else if (posture === 'income' || posture === 'trading') {
          const vacCheck = Number(ssot.vacancy_pct ?? 0);
          if (vacCheck >= 100) {
            autoStats.push({ label: '현행 임대수입', value: '없음 (전층 공실)' });
          }
        }
        const gfaNum = Number(ssot.total_gross_area_sqm ?? bldg.total_gross_area_sqm ?? enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea ?? 0);
        if (Number.isFinite(gfaNum) && gfaNum > 0 && posture !== 'development' && posture !== 'operating') {
          autoStats.push({ label: '연면적', value: `${Number(gfaNum.toFixed(1)).toLocaleString()}㎡` });
        } else if (posture !== 'development' && posture !== 'operating' && ssot.size_signal) {
          autoStats.push({ label: '연면적', value: ssot.size_signal });
        } else if (posture !== 'development' && posture !== 'operating' && bldg.total_area_pyeong) {
          autoStats.push({ label: '연면적', value: `${bldg.total_area_pyeong}평` });
        }
        const landNum = Number(ssot.land_area_sqm ?? ssot.plat_area_sqm ?? bldg.land_area_sqm ?? enrichment?.buildingRegister?.platArea ?? 0);
        if (Number.isFinite(landNum) && landNum > 0 && posture !== 'operating') {
          autoStats.push({ label: '대지면적', value: `${Number(landNum.toFixed(1)).toLocaleString()}㎡` });
        }
        if (posture === 'development') {
          const askForDev = Number(ssot.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
          if (askForDev > 0 && landNum > 0) {
            const devLandPyMan = Math.round(askForDev / sqmToPyeong(landNum));
            autoStats.push({
              label: '토지 평당 매매가',
              value: devLandPyMan >= 10_000 ? `${(devLandPyMan / 10_000).toFixed(2)}억/평` : `${devLandPyMan.toLocaleString('ko-KR')}만 원/평`,
            });
          }
          const parcelsArr = Array.isArray(input.doc.body?.parcels) ? input.doc.body.parcels : [];
          const zoningStr = String(ssot.zoning ?? bldg.zoning ?? ssot.use_zone ?? bldg.use_zone ?? '').trim();
          if (parcelsArr.length > 1 || zoningStr) {
            autoStats.push({
              label: '필지 · 용도지역',
              value: parcelsArr.length > 1 ? `${parcelsArr.length}필지 통합` : zoningStr,
              ...(parcelsArr.length > 1 && zoningStr ? { sub: zoningStr } : {}),
            });
          }
          const devFeas = (input.doc.body?.dev_feasibility ?? input.doc.body?.developmentSpec ?? {}) as Record<string, any>;
          const farTarget = Number(devFeas.target_far_pct ?? devFeas.max_far_pct ?? devFeas.maxFAR ?? 0);
          const farAreaPy = landNum > 0 && farTarget > 0 ? sqmToPyeong(landNum) * (farTarget / 100) : 0;
          const farBasisStr = String(devFeas.far_basis ?? '').trim();
          if (farTarget > 0) {
            autoStats.push({
              label: '검토 용적률 (미확정)',
              value: `약 ${farTarget}% (가정)`,
              sub: farBasisStr || (farAreaPy > 0 ? `사업성 가정 · 용적률 산정 약 ${Math.round(farAreaPy)}평 (미확정)` : '사업성 가정 · 인허가 미확정'),
            });
          }
          const targetGfaPy = Number(devFeas.target_gfa_pyeong ?? devFeas.targetScalePyeong ?? 0);
          const excludedPy = targetGfaPy > farAreaPy && farAreaPy > 0 ? targetGfaPy - farAreaPy : 0;
          if (targetGfaPy > 0) {
            autoStats.push({
              label: '검토 신축 연면적',
              value: `약 ${Math.round(targetGfaPy).toLocaleString('ko-KR')}평`,
              sub:
                excludedPy > 0 && farAreaPy > 0
                  ? `용적률 산정 약 ${Math.round(farAreaPy)}평 + 제외 약 ${Math.round(excludedPy)}평 (가정)`
                  : '지하층 포함 검토안 (가정)',
            });
          } else if (Number.isFinite(gfaNum) && gfaNum > 0) {
            autoStats.push({ label: '현황 연면적', value: `${Number(gfaNum.toFixed(1)).toLocaleString()}㎡` });
          }
        }
        if (posture === 'operating') {
          const hotel = resolveHotelOperating(input.doc.body, input.building);
          const scaleSubParts = [
            landNum > 0 ? `대지 ${formatPyeong(landNum, 1)}평` : '',
            gfaNum > 0 ? `연면적 ${formatPyeong(gfaNum, 1)}평` : '',
          ].filter(Boolean);
          if (Number(hotel.total_rooms) > 0) {
            autoStats.push({
              label: '총 객실 수',
              value: `${hotel.total_rooms}실`,
              ...(scaleSubParts.length > 0 ? { sub: scaleSubParts.join(' · ') } : {}),
            });
          }
          if (Number(hotel.adr_krw) > 0) {
            autoStats.push({
              label: 'ADR (판매객실 평균요금)',
              value: `${Number(hotel.adr_krw).toLocaleString('ko-KR')}원`,
              sub: '최근 12개월 평균 실적',
            });
          }
          if (hotel.occupancy_rate_pct != null && Number.isFinite(Number(hotel.occupancy_rate_pct))) {
            autoStats.push({
              label: 'OCC (가동률)',
              value: `${hotel.occupancy_rate_pct}%`,
              sub: Number(hotel.revpar_krw) > 0
                ? `RevPAR ${Number(hotel.revpar_krw).toLocaleString('ko-KR')}원 (ADR × OCC)`
                : '최근 12개월 평균',
            });
          }
          if (Number(hotel.annual_revenue_krw) > 0) {
            autoStats.push({
              label: '연 객실 매출 (추정)',
              value: `약 ${(Number(hotel.annual_revenue_krw) / 1e8).toFixed(1)}억원`,
              sub: '365일 객실 매출 환산 기준',
            });
          }
          if (Number(hotel.annual_gop_krw) > 0) {
            autoStats.push({
              label: '추정 영업이익',
              value: `약 ${(Number(hotel.annual_gop_krw) / 1e8).toFixed(1)}억원`,
              sub:
                hotel.gop_margin_pct != null && Number.isFinite(Number(hotel.gop_margin_pct))
                  ? `영업이익률 ${hotel.gop_margin_pct}% 적용 (수수료 확인 필요)`
                  : '영업이익률 적용 기준',
            });
          } else if (hotel.gop_margin_pct != null && Number.isFinite(Number(hotel.gop_margin_pct))) {
            autoStats.push({ label: '영업이익률', value: `${hotel.gop_margin_pct}%`, sub: '운영사 제시 기준' });
          } else if (hotel.operator_name) {
            autoStats.push({ label: '운영사', value: String(hotel.operator_name) });
          }
          if (dataMap['summary']) {
            dataMap['summary'].hasBrokerInput = true;
            dataMap['summary'].brokerProvenanceNote =
              '※ 객실·수익 지표는 운영사 제공 최근 12개월 자료(미검증) 기준이며, 영업이익률(위탁수수료 차감 여부·산출 범위)은 실사 시 확인합니다.';
          }
        }
        const askMan = Number(ssot.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
        const depMan = Math.round(autoYs.assumptions.depositKrw / 10_000);
        if (posture !== 'owner_occupied' && Number.isFinite(askMan) && askMan > 0 && depMan > 0 && askMan > depMan) {
          const eqMan = askMan - depMan;
          autoStats.push({
            label: '보증금 차감 매입가',
            value:
              eqMan >= 10000
                ? `${Number((eqMan / 10000).toFixed(1)).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억원`
                : `${eqMan.toLocaleString()}만원`,
          });
        }
        // G-02: 사옥형 점유 현황 — 공실률이 아닌 소유자 사용 여부 표시
        if (posture === 'owner_occupied') {
          const vacVal = Number(ssot.vacancy_pct ?? 0);
          autoStats.push({ label: '점유 현황', value: vacVal === 0 ? '매도인 자가사용' : `${vacVal}%` });
        } else if (posture !== 'operating' && posture !== 'development') {
          if (ssot.vacancy_signal) {
            autoStats.push({ label: '공실 현황', value: ssot.vacancy_signal });
          } else if (ssot.vacancy_pct != null) {
            const vacVal = Number(Number(ssot.vacancy_pct).toFixed(1));
            if (vacVal >= 100 && !autoStats.some((s) => s.label === '현행 임대수입')) {
              autoStats.push({ label: '공실 현황', value: '100% 공실' });
            } else if (vacVal < 100) {
              autoStats.push({ label: '공실 현황', value: `${vacVal}%` });
            }
          }
        }
        if (autoStats.length < 6 && posture === 'owner_occupied') {
          const parkSpaces = Number(bldg.parking_spaces ?? ssot.parking_spaces ?? bldg.parking_count ?? ssot.parking_count ?? 0);
          if (Number.isFinite(parkSpaces) && parkSpaces > 0) {
            autoStats.push({ label: '주차 대수', value: `${parkSpaces}대` });
          }
        }
        const askForLandUnit = Number(ssot.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
        if (autoStats.length < 6 && posture !== 'trading' && askForLandUnit > 0 && landNum > 0 && !autoStats.some((s) => s.label.includes('평당'))) {
          const landPyMan = Math.round(askForLandUnit / sqmToPyeong(landNum));
          autoStats.push({
            label: '토지 평당 매매가',
            value: landPyMan >= 10_000 ? `${(landPyMan / 10_000).toFixed(2)}억/평` : `${landPyMan.toLocaleString('ko-KR')}만 원/평`,
          });
        }
        if (posture === 'trading' && askForLandUnit > 0 && landNum > 0) {
          const landPyManTr = Math.round(askForLandUnit / sqmToPyeong(landNum));
          const compsGapTr = String((dataMap['brokerComps'] as any)?.summaryCards?.find?.((c: any) => c.label === '괴리율')?.value || '').trim();
          const trAskStat = autoStats.find((s) => s.label === '매매 희망가');
          const trLandAreaStat = autoStats.find((s) => s.label === '대지면적');
          const trGfaStat = autoStats.find((s) => s.label === '연면적');
          const trYieldStat = autoStats.find((s) => s.label.includes('수익률'));
          const trLandUnitStat = {
            label: '토지 평당 매매가',
            value: landPyManTr >= 10_000 ? `${(landPyManTr / 10_000).toFixed(2)}억/평` : `${landPyManTr.toLocaleString('ko-KR')}만 원/평`,
            sub: `${landPyManTr.toLocaleString('ko-KR')}만 원/평`,
          };
          const trCompsStat = compsGapTr
            ? {
                label: '인근 실거래 대비',
                value: compsGapTr,
                sub: '중개인·실거래 3건 평균(미검증)',
              }
            : null;
          const reorderedTr = [
            trAskStat,
            trLandUnitStat,
            trCompsStat,
            trLandAreaStat,
            trGfaStat,
            trYieldStat,
          ].filter((s): s is { label: string; value: string; unit?: string; sub?: string } => Boolean(s));
          if (reorderedTr.length >= 4) {
            autoStats.splice(0, autoStats.length, ...reorderedTr);
          }
        }
        const floorLeasesPost = Array.isArray(input.doc.body?.floor_leases)
          ? input.doc.body.floor_leases.filter(Boolean)
          : [];
        const leaseOccPost = floorLeasesPost.length > 0 ? summarizeLeaseOccupancy(floorLeasesPost) : null;
        const vacCheckPost = Number(ssot.vacancy_pct ?? 0);
        const isIncomeAllVacantPost =
          posture === 'income' &&
          (vacCheckPost >= 100 ||
            (leaseOccPost !== null && leaseOccPost.leased === 0 && leaseOccPost.vacant > 0));
        if (isIncomeAllVacantPost && gfaNum > 0) {
          const filteredVac = autoStats.filter((s) => s.label !== '주차 대수' && s.label !== '임대 현황');
          while (filteredVac.length >= 6) filteredVac.pop();
          if (filteredVac.length < 5 && bldg.built_year && !filteredVac.some((s) => s.label === '준공연도')) {
            filteredVac.push({ label: '준공연도', value: `${bldg.built_year}년` });
          }
          filteredVac.push({
            label: '임대 현황',
            value: `전 층 공실 · ${formatPyeong(gfaNum, 1)}평(${Math.round(gfaNum).toLocaleString('ko-KR')}㎡)`,
          });
          autoStats.splice(0, autoStats.length, ...filteredVac);
        }
        if (autoStats.length < 6 && bldg.built_year && !autoStats.some((s) => s.label === '준공연도')) {
          autoStats.push({ label: '준공연도', value: `${bldg.built_year}년` });
        }
        if (autoStats.length < 6 && !autoStats.some((s) => s.label === '주차 대수')) {
          const parkSpaces = Number(bldg.parking_spaces ?? ssot.parking_spaces ?? bldg.parking_count ?? ssot.parking_count ?? 0);
          if (Number.isFinite(parkSpaces) && parkSpaces > 0) {
            autoStats.push({ label: '주차 대수', value: `${parkSpaces}대` });
          }
        }
        if (autoStats.length < 6 && ssot.area_signal && !autoStats.some((s) => s.label === '소재지')) {
          autoStats.push({ label: '소재지', value: ssot.area_signal });
        } else if (autoStats.length < 6 && bldg.area_signal && !autoStats.some((s) => s.label === '소재지')) {
          autoStats.push({ label: '소재지', value: bldg.area_signal });
        }
        // FIX-RC5: building 테이블 폴백 소스 확대
        if (autoStats.length < 4) {
          if (bldg.built_year && !autoStats.some(s => s.label === '준공연도')) {
            autoStats.push({ label: '준공연도', value: `${bldg.built_year}년` });
          }
          if (bldg.floors_above && !autoStats.some(s => s.label === '규모')) {
            const floorStr = bldg.floors_below ? `B${bldg.floors_below}/F${bldg.floors_above}` : `${bldg.floors_above}층`;
            autoStats.push({ label: '규모', value: floorStr });
          }
          if (bldg.asset_type && !autoStats.some(s => s.label === '자산유형')) {
            autoStats.push({ label: '자산유형', value: bldg.asset_type });
          }
        }
        if (autoStats.length > 0) {
          dataMap['summary'].metrics = autoStats;
        }
      }

      // Deal Sheet Compact용 보완 검토 원장(상단 6대 KPI와 비중복 지표 구성)
      if (dataMap['summary']) {
        const ssotL = input.doc.body?.ssot_summary ?? {};
        const bldgL = input.building ?? {};
        const askL = Number(ssotL.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
        const landL = Number(ssotL.land_area_sqm ?? bldgL.land_area_sqm ?? 0);
        const gfaL = Number(ssotL.total_gross_area_sqm ?? bldgL.total_gross_area_sqm ?? 0);
        const compRows: Array<[string, string]> = [];
        if (posture === 'trading') {
          const autoYsComp = buildYieldSetFromBody(input.doc.body as Record<string, any>);
          const depManComp = Math.round(autoYsComp.assumptions.depositKrw / 10_000);
          if (askL > 0 && depManComp > 0 && askL > depManComp) {
            const eqManComp = askL - depManComp;
            compRows.push([
              '보증금 차감 매입가',
              eqManComp >= 10_000
                ? `${Number((eqManComp / 10_000).toFixed(1)).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억 원`
                : `${eqManComp.toLocaleString('ko-KR')}만 원`,
            ]);
          }
          if (askL > 0 && gfaL > 0) {
            const gpy = Math.round(askL / sqmToPyeong(gfaL));
            compRows.push(['연면적 평당 매매가', `${gpy.toLocaleString('ko-KR')}만 원/평`]);
          }
          const bcrVal = Number(ssotL.bcr_pct ?? bldgL.bcr_pct ?? 0);
          const farVal = Number(ssotL.far_pct ?? bldgL.far_pct ?? 0);
          if (bcrVal > 0 && farVal > 0) {
            compRows.push(['건폐율 / 용적률', `${bcrVal}% / ${farVal}%`]);
          }
          const yr = Number(ssotL.built_year ?? bldgL.built_year ?? 0);
          const flA = Number(ssotL.floors_above ?? bldgL.floors_above ?? 0);
          const flB = Number(ssotL.floors_below ?? bldgL.floors_below ?? 0);
          if (yr > 0 || flA > 0) {
            const scalePart = flA > 0 ? (flB > 0 ? `지하 ${flB}층 · 지상 ${flA}층` : `지상 ${flA}층`) : '';
            compRows.push(['준공 · 규모', [yr > 0 ? `${yr}년` : '', scalePart].filter(Boolean).join(' · ')]);
          }
          const leaseArrTr = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
          if (leaseArrTr.length > 0) {
            const activeTrRows = leaseArrTr.filter((r: any) => r && !r.is_vacant && String(r.lease_state ?? '') !== '공실');
            const occTr = summarizeLeaseOccupancy(leaseArrTr.filter(Boolean));
            if (occTr.leased > 0) {
              const summed = sumLeasedRentRoll(leaseArrTr.filter(Boolean));
              const leasedSqmTr = activeTrRows.reduce((s: number, r: any) => s + (Number(r.area_sqm) || 0), 0);
              const partialPctTr = gfaL > 0 && leasedSqmTr > 0 && leasedSqmTr < gfaL * 0.85
                ? Math.round((leasedSqmTr / gfaL) * 100)
                : 0;
              const leaseScopeStr = partialPctTr > 0
                ? `(임대 ${Math.round(leasedSqmTr).toLocaleString('ko-KR')}㎡·${partialPctTr}%)`
                : '';
              const depEokStr = summed.depositManwon >= 10000
                ? `${Number((summed.depositManwon / 10000).toFixed(2)).toLocaleString('ko-KR')}억 원`
                : `${summed.depositManwon.toLocaleString('ko-KR')}만 원`;
              compRows.push([
                '현행 임대차',
                `${occTr.leased}개 호실${leaseScopeStr} · 보증금 ${depEokStr} · 월 ${summed.monthlyRentManwon.toLocaleString('ko-KR')}만 원`,
              ]);
            }
          }
          const parkN = Number(bldgL.parking_spaces ?? ssotL.parking_spaces ?? 0);
          const elevN = Number(bldgL.elevators ?? ssotL.elevators ?? bldgL.elevator_count ?? ssotL.elevator_count ?? 0);
          if (parkN > 0 || elevN > 0) {
            const peVal = parkN > 0 && elevN > 0 ? `${parkN}대 / ${elevN}대` : parkN > 0 ? `${parkN}대` : `${elevN}대`;
            compRows.push(['주차 / 승강기', peVal]);
          }
        } else {
        if (askL > 0 && landL > 0) {
          const lpy = Math.round(askL / sqmToPyeong(landL));
          compRows.push([
            '토지 평당 매매가',
            lpy >= 10_000 ? `${(lpy / 10_000).toFixed(2)}억/평 (${lpy.toLocaleString('ko-KR')}만 원)` : `${lpy.toLocaleString('ko-KR')}만 원/평`,
          ]);
        }
        if (askL > 0 && gfaL > 0) {
          const gpy = Math.round(askL / sqmToPyeong(gfaL));
          compRows.push(['연면적 평당 매매가', `${gpy.toLocaleString('ko-KR')}만 원/평`]);
        }
        const bcrVal = Number(ssotL.bcr_pct ?? bldgL.bcr_pct ?? 0);
        const farVal = Number(ssotL.far_pct ?? bldgL.far_pct ?? 0);
        if (bcrVal > 0 && farVal > 0) {
          compRows.push(['건폐율 / 용적률', `${bcrVal}% / ${farVal}%`]);
        }
        const yr = Number(ssotL.built_year ?? bldgL.built_year ?? 0);
        const flA = Number(ssotL.floors_above ?? bldgL.floors_above ?? 0);
        const flB = Number(ssotL.floors_below ?? bldgL.floors_below ?? 0);
        if (yr > 0 || flA > 0) {
          const scalePart = flA > 0 ? (flB > 0 ? `지하 ${flB}층 · 지상 ${flA}층` : `지상 ${flA}층`) : '';
          compRows.push(['준공 · 규모', [yr > 0 ? `${yr}년` : '', scalePart].filter(Boolean).join(' · ')]);
        }
        const leaseArr = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
        if (leaseArr.length > 0) {
          const occS = summarizeLeaseOccupancy(leaseArr.filter(Boolean));
          if (occS.leased > 0) {
            const summed = sumLeasedRentRoll(leaseArr.filter(Boolean));
            const depEokStr = summed.depositManwon >= 10000
              ? `${Number((summed.depositManwon / 10000).toFixed(2)).toLocaleString('ko-KR')}억 원`
              : `${summed.depositManwon.toLocaleString('ko-KR')}만 원`;
            compRows.push([
              '현행 임대차',
              `${occS.leased}개 호실 · 보증금 ${depEokStr} · 월 ${summed.monthlyRentManwon.toLocaleString('ko-KR')}만 원`,
            ]);
          } else {
            compRows.push(['임대차 구성', `임차 ${occS.leased} / 공실 ${occS.vacant}개 호실`]);
          }
        }
        const compsGap = (dataMap['brokerComps'] as any)?.summaryCards?.find?.((c: any) => c.label === '괴리율')?.value;
        if (compsGap) {
          compRows.push(['인근 실거래 대비', `${String(compsGap)} (중개인·미검증)`]);
        } else if (bldgL.parking_spaces != null && Number(bldgL.parking_spaces) > 0) {
          compRows.push(['주차 대수', `${bldgL.parking_spaces}대`]);
        }
        }
        if (compRows.length > 0) {
          dataMap['summary'].complementaryLedgerRows = compRows.slice(0, 6);
        }
      }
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
      const slides: any[] = [];
      let bodyPageNum = 0;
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

      let computedRibbonText: string | undefined;
      if (theme.editorialEdition && theme.editorialEdition !== 'institutional_standard') {
        const sumMetrics: Array<{ label?: string; value?: string } | null> = Array.isArray(dataMap['summary']?.metrics)
          ? (dataMap['summary'].metrics as Array<{ label?: string; value?: string } | null>)
          : Array.isArray(dataMap['summary']?.heroCard?.stats)
            ? (dataMap['summary'].heroCard.stats as Array<{ label?: string; value?: string } | null>)
            : [];
        const findStatVal = (re: RegExp) =>
          sumMetrics.find((m) => re.test(String(m?.label || '')))?.value || '';
        const askDisp =
          dataMap['building']?.priceTable?.value ||
          findStatVal(/매매|희망가|매각/) ||
          dataMap['cover']?.priceBand ||
          '';
        const fallbackLandSqm = Number(input.doc.body?.ssot_summary?.land_area_sqm ?? input.building?.land_area_sqm ?? 0);
        const fallbackGfaSqm = Number(input.doc.body?.ssot_summary?.total_gross_area_sqm ?? input.building?.total_area_sqm ?? 0);
        const landDisp = findStatVal(/대지/) || (fallbackLandSqm > 0 ? `${Number(fallbackLandSqm.toFixed(1)).toLocaleString('ko-KR')}㎡` : '');
        const gfaDisp = findStatVal(/연면적/) || (fallbackGfaSqm > 0 ? `${Number(fallbackGfaSqm.toFixed(1)).toLocaleString('ko-KR')}㎡` : '');
        const yieldDisp = findStatVal(/수익률|Cap\s*Rate/i);
        const eqDisp = findStatVal(/보증금\s*차감|실투자금/);
        const compLedger: Array<[string, string]> = Array.isArray((dataMap['summary'] as any)?.complementaryLedgerRows)
          ? ((dataMap['summary'] as any).complementaryLedgerRows as Array<[string, string]>)
          : [];
        const rawLandPyUnit =
          findStatVal(/토지\s*평당/) ||
          compLedger.find(([k]) => /토지\s*평당/.test(String(k || '')))?.[1] ||
          '';
        const landPyUnitDisp = String(rawLandPyUnit).replace(/\s*\([^)]*\)/g, '').trim();
        const normAskDisp = String(askDisp).replace(/\s*\(VAT\s*별도\)\s*/g, '').replace(/\s+/g, '').trim();
        const normEqDisp = String(eqDisp).replace(/\s+/g, '').trim();
        const showCoverEq =
          posture !== 'owner_occupied' &&
          Boolean(eqDisp && eqDisp !== '-' && (!normAskDisp || normEqDisp !== normAskDisp));

        const thirdRibbonPart =
          posture === 'trading' && landPyUnitDisp
            ? `평당 ${landPyUnitDisp.replace(/\/평$/, '').trim()}`
            : yieldDisp && yieldDisp !== '-'
              ? `수익률 ${yieldDisp}`
              : gfaDisp
                ? `연면적 ${gfaDisp}`
                : '';
        const askRibbonPart = askDisp
          ? `매매 희망가 ${String(askDisp).replace(/\s*\(VAT\s*별도\)\s*/g, '').replace(/(\d)억원/g, '$1억 원').trim()}`
          : '';
        const subRibbonParts = [
          landDisp ? `대지 ${landDisp}` : '',
          thirdRibbonPart,
        ].filter(Boolean);
        if (askRibbonPart && subRibbonParts.length > 0) {
          computedRibbonText = `${askRibbonPart}\n${subRibbonParts.join(' · ')}`;
          setDealRibbonText(computedRibbonText);
        } else {
          const ribbonParts = [askRibbonPart, ...subRibbonParts].filter(Boolean);
          if (ribbonParts.length > 0) {
            computedRibbonText = ribbonParts.join(' · ');
            setDealRibbonText(computedRibbonText);
          }
        }

        if (dataMap['cover']) {
          const existingGfaSqm = Number(
            input.doc.body?.ssot_summary?.total_gross_area_sqm ??
            input.building?.total_area_sqm ??
            0,
          );
          const coverAreaLabel = posture === 'development' ? '대지 · 기존 연면적' : '대지 · 연면적';
          const coverGfaDisp =
            posture === 'development' && existingGfaSqm > 0
              ? `${existingGfaSqm.toLocaleString('ko-KR')}㎡`
              : gfaDisp;
          const fmtCoverMoney = (s: string) =>
            String(s)
              .replace(/\s*\(VAT\s*별도\)\s*/g, '')
              .replace(/(\d)억원/g, '$1억 원')
              .replace(/(\d)만원/g, '$1만 원')
              .trim();
          const coverEqDisp = eqDisp ? fmtCoverMoney(String(eqDisp)) : '';
          const trCoverThird =
            posture === 'trading' && landPyUnitDisp
              ? [{ label: '토지 평당 매매가', value: `${landPyUnitDisp.replace(/\/평$/, '').trim()}/평` }]
              : yieldDisp && yieldDisp !== '-'
                ? [{ label: '현행 임대수익률', value: yieldDisp }]
                : [];
          (dataMap['cover'] as any).coverSummaryItems = [
            ...(askDisp ? [{ label: '매매 희망가', value: fmtCoverMoney(String(askDisp)) }] : []),
            ...(showCoverEq && posture !== 'trading' ? [{ label: '보증금 차감 매입가', value: coverEqDisp }] : []),
            ...(landDisp || coverGfaDisp
              ? [{ label: coverAreaLabel, value: [landDisp, coverGfaDisp].filter(Boolean).join(' / ') }]
              : []),
            ...trCoverThird,
          ].slice(0, 3);
        }
      }
      if (deckDisclosurePolicy) {
        if (Boolean((input.disclosurePolicy as any)?.isBlind || input.doc.body?.is_blind || input.doc.body?.blind)) {
          if (dataMap['gallery']) (dataMap['gallery'] as any).isBlind = true;
          if (dataMap['yieldFormula']) (dataMap['yieldFormula'] as any).isBlind = true;
        }
        applyImDisclosurePolicyToDeck(
          dataMap as Record<string, unknown>,
          deckDisclosurePolicy,
          input.doc.body as Record<string, unknown> | undefined,
          input.building as Record<string, unknown> | undefined,
          input.broker as Record<string, unknown> | undefined,
        );
      }

      if (isBasicPreset) {
        normalizeAreaRowsPrecision(dataMap, {
          totArea: Number(enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea) || null,
          platArea: Number(enrichment?.buildingRegister?.platArea) || null,
          archArea: Number(enrichment?.buildingRegister?.archArea) || null,
          gfaAuthoritative: isRegisterTrustworthy(enrichment?.buildingRegister),
        });
        if (dataMap['rentRoll']) {
          const flsAll = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
          const regAbove = Number(
            enrichment?.buildingRegister?.grndFlrCnt ??
              input.doc.body?.ssot_summary?.floors_above ??
              input.building?.floors_above ??
              0,
          );
          if (regAbove > 0 && flsAll.length > 0) {
            let maxLeaseAbove = 0;
            for (const l of flsAll) {
              const resolved = splitFloorAndUnit(
                String(l?.floor ?? ''),
                l?.unit_label ?? l?.unit_number ?? l?.unit,
              );
              if (!resolved.isSubterranean && resolved.order > maxLeaseAbove && resolved.order < 90) {
                maxLeaseAbove = resolved.order;
              }
            }
            if (maxLeaseAbove > regAbove) {
              const conflictClause = `대장 지상 ${regAbove}층 · 임대현황 ${maxLeaseAbove}F 표기 대조 필요`;
              const prevNote = String((dataMap['rentRoll'] as any).rentrollFactsNote ?? '').trim();
              if (!prevNote.includes('대조 필요')) {
                (dataMap['rentRoll'] as any).rentrollFactsNote = prevNote
                  ? `${prevNote} · ${conflictClause}`
                  : conflictClause;
              }
            }
          }
        }
        if ((sequenceInput.rentRollSlideCount ?? 1) > 1 && dataMap['rentRoll'] && Array.isArray(dataMap['rentRoll'].tableRows)) {
          const baseRr = dataMap['rentRoll'] as any;
          const allRrRows = sortRentRollTopDown(
            (baseRr.tableRows as any[][]).filter(r => !/합계|총계|소계|Total|Summary/i.test(String(r?.[0] ?? '').trim())),
            () => false,
          );
          const fls = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
          const physFlCnt = new Set(fls.map((l: any) => splitFloorAndUnit(String(l?.floor ?? ''), l?.unit_label ?? l?.unit_number ?? l?.unit).floorKey)).size;
          const hasPlan = Array.isArray(baseRr.brokerPostAcquisitionPlan) && baseRr.brokerPostAcquisitionPlan.length > 0;
          const p1Cap = (physFlCnt >= 11 && allRrRows.length > physFlCnt && allRrRows.length > 11) ? 11 : (hasPlan ? 11 : 14);
          if (allRrRows.length > p1Cap) {
            const rrSlideCnt = sequenceInput.rentRollSlideCount ?? 2;
            const orphanTail = allRrRows.length - p1Cap;
            // Prevent 1~3 row orphan continuation slides on 2-page rent rolls by splitting evenly (e.g. 15 -> 8 + 7 instead of 14 + 1)
            const splitAt =
              rrSlideCnt === 2 && orphanTail >= 1 && orphanTail <= 3 && allRrRows.length >= 8
                ? Math.ceil(allRrRows.length / 2)
                : p1Cap;
            const p1Rows = allRrRows.slice(0, splitAt);
            const restRows = allRrRows.slice(splitAt);
            const savedPlan = baseRr.brokerPostAcquisitionPlan;
            const savedPlanTitle = baseRr.brokerPostAcquisitionTitle;
            dataMap['rentRoll'] = {
              ...baseRr,
              title: `층별 임대차 현황 (1/${rrSlideCnt})`,
              tableRows: p1Rows,
              tables: [{ headers: baseRr.tableHead ?? [], rows: p1Rows }],
              fullTableRowsForStacking: allRrRows,
              fullTableRowsForColumns: allRrRows,
              summaryRowLabel: '소계',
              summaryRowDisplayLabel: '소계 (다음 면 계속)',
              brokerPostAcquisitionPlan: undefined,
              ...(baseRr.expiryDistributionNote
                ? {
                    rentrollFactsNote: String(baseRr.rentrollFactsNote || '')
                      .replace(new RegExp(`(?:\\s*·\\s*)?${String(baseRr.expiryDistributionNote).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '')
                      .trim() || undefined,
                  }
                : {}),
            } as any;
            for (let p = 1; p < rrSlideCnt; p++) {
              const isLastPage = p === rrSlideCnt - 1;
              const sliceStart = (p - 1) * 18;
              const pageRows = isLastPage ? restRows.slice(sliceStart) : restRows.slice(sliceStart, sliceStart + 18);
              dataMap[`rentRoll_${p}`] = {
                ...baseRr,
                title: `층별 임대차 현황 (${p + 1}/${rrSlideCnt})`,
                tableRows: pageRows,
                tables: [{ headers: baseRr.tableHead ?? [], rows: pageRows }],
                hideStackingPlan: true,
                commonNote: undefined,
                fullTableRowsForColumns: allRrRows,
                fullTableRowsForSummary: isLastPage ? allRrRows : undefined,
                summaryRowLabel: isLastPage ? '합계' : '소계',
                brokerPostAcquisitionPlan: isLastPage ? savedPlan : undefined,
                brokerPostAcquisitionTitle: isLastPage ? savedPlanTitle : undefined,
              } as any;
            }
          }
        }
      }

      if (deckDisclosurePolicy) {
        applyImDisclosurePolicyToDeck(
          dataMap as Record<string, unknown>,
          deckDisclosurePolicy,
          input.doc.body as Record<string, unknown> | undefined,
          input.building as Record<string, unknown> | undefined,
          input.broker as Record<string, unknown> | undefined,
        );
      }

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

  async _renderInternal(input: MobileImPptxInput): Promise<MobileImPptxOutput> {
    if (process.env.DEPRECATE_LEGACY_WRITES === 'true') {
      throw new Error(
        'LEGACY_PPTX_RENDERER_DEPRECATED: 구형 MobileImPptxRenderer.render()는 폐기되었습니다. ' +
        'PPTX Studio API(/api/broker/pptx-studio/projects)를 통해 독립 프로젝트를 생성하십시오.'
      );
    }
    resetFallbackTracker();

    const prepared = await this.prepareDeck(input);
    const {
      sequence,
      dataMap,
      theme,
      docno,
      isBasicPreset,
      watermarkText,
      blockedWarning,
      warnings,
      dealRibbonText,
    } = prepared;
    input = prepared.input;

    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';

    return await withThemeIsolation(theme, async () => {
    try {
      if (dealRibbonText) setDealRibbonText(dealRibbonText);

      // ── 3. 아키타입별 슬라이드 생성 (Cover=무번호, 본문=01..N) ──
      const slides: any[] = [];
      let bodyPageNum = 0;

      for (const spec of sequence) {
        if (spec.suppress) continue;

        const slideData = dataMap[spec.dataKey];
        const isStaticSlide = ['cover', 'closing', 'gallery', 'summary', 'yieldFormula', 'stackingPlan', 'agenda', 'rentRoll', 'land', 'location'].includes(spec.dataKey)
          || spec.dataKey.startsWith('gallery_')
          || spec.dataKey.startsWith('rentRoll_')
          || spec.dataKey.includes('divider')
          || spec.archetype === 'A06'
          || spec.archetype === 'A14'
          || spec.archetype === 'A22'
          || spec.archetype === 'A23'
          || spec.archetype === 'A24'
          || spec.archetype === 'A25'
          || spec.archetype === 'A27';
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
            if (spec.archetype === 'A24' || spec.dataKey === 'rentRoll' || (isBasicPreset && ['A06', 'A14', 'A23', 'A24', 'A27'].includes(effectiveArchetype) && !archetypeInput.data?.suppressOnEmpty)) {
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
      const { canonicalizePptxZipTimestamps } = await import('./deterministic-zip');
      const buffer = await canonicalizePptxZipTimestamps(rawBuffer, canonicalZipIso);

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

  // 4. Land & Cadastral map
  const land = deck.dataMap['land'];
  if (land) {
    const cadSrc = land.cadastralImage || land.zoningMapImage || land.mapImageUrl || null;
    if (typeof cadSrc === 'string' && cadSrc.trim()) {
      const markerMeta = readMapMarkerMeta(cadSrc);
      if (markerMeta) land.resolvedCadastralMarkerMeta = markerMeta;
      const resolvedCad = await toInlineDataUri(cadSrc);
      if (resolvedCad) land.resolvedCadastralDataUri = resolvedCad;
    }
  }
}
