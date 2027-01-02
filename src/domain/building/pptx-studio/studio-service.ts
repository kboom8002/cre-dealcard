import { createServiceClient } from '@/lib/supabase/service';
import { isRealProductionRuntime } from '@/lib/env';
import { stripHeavyBase64ForDb } from '@/lib/supabase/jsonb-diet';
import { m2ToPyeong as sqmToPyeong, pyeongToM2 } from '@/domain/building/im-core/facts/area';
import {
  getWorkspaceItemByAnyId,
  upsertWorkspaceItem,
} from '@/lib/workspace/workspace-repository';
import { randomUUID } from 'crypto';
import type { StudioStage } from './project/types';
import type { HeaderFooterConfig } from '../mobile-im/pptx/header-footer';
import { DEFAULT_HEADER_FOOTER } from '../mobile-im/pptx/header-footer';
import { parseStationName, formatStationLabel } from '../mobile-im/pptx/binder/station-name';
import {
  isEditorialEditionId,
  type EditorialEditionId,
} from '../mobile-im/pptx/pptx-theme';
import { normalizeLayoutProfile } from '../mobile-im/pptx/basic-im-layout-profile';
import {
  extractImDisclosurePolicyFromBody,
  formatBlindAreaBand,
  formatBlindOfficialLandPriceBand,
  formatCanonicalBlindAreaBand,
  formatImPublicTitle,
  maskBlindHighlightSpecProse,
  maskImAddressToDong,
  replaceTenantBrandInKoreanProse,
  scrubExactAreasInProse,
} from '../mobile-im/disclosure-policy';
import { collapseRepeatedBlindTenantPlaceholders } from '../mobile-im/pptx/apply-disclosure-policy';
import { stripTrailingKoreanParticle } from '@/lib/deal-card/memo-redaction-chips';
import { formatManwonKoConstitution } from '@/domain/editorial/cre-editorial-lexicon-ssot';
import { buildYieldSetFromBody } from '../mobile-im/yield-set';
import { projectImDisplaySnapshot } from '../mobile-im/im-snapshot-projector';
import {
  computeRentFreeEffectiveYieldSummary,
  summarizeRentRollContracts,
} from '@/lib/rent-roll/summarize-contracts';
import { walkMinutesOf } from '../mobile-im/pptx/location-poi-selector';
import { getRegionalLandPriceRateSeries } from '@/lib/external/rone-api';
import { hasUnresolvedLedgerMismatch } from '../mobile-im/canonical-im-render-model';

const STUDIO_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isStudioUuid = (val: unknown): val is string =>
  typeof val === 'string' && STUDIO_UUID_REGEX.test(val.trim());

export interface SaveProjectOptions {
  ownerId?: string;
  expectedLockVersion?: number;
  lockVersion?: number;
  expectedUpdatedAt?: string;
  /** Wave 14B (ChatGPT R9 T2-03): Passive Studio open/enrich must never mutate published IM docs or workspace_items */
  skipPublicDocSync?: boolean;
}

function isDbBackedStudioRuntime(): boolean {
  if (isRealProductionRuntime()) return true;
  if (process.env.DISABLE_MEMORY_STORE === '1') return true;
  if (process.env.REQUIRE_WORKSPACE_ITEMS_TABLE === '1') return true;
  if (Boolean((createServiceClient as unknown as { mock?: unknown })?.mock)) return true;
  const supaUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  if (
    supaUrl &&
    supaUrl !== 'https://mock.supabase.co' &&
    (process.env.NODE_ENV !== 'test' || process.env.VITEST_USE_LIVE_ENV === '1')
  ) {
    return true;
  }
  return false;
}

function allowStudioMemoryFallback(): boolean {
  return !isRealProductionRuntime() && process.env.DISABLE_MEMORY_STORE !== '1';
}

export interface PptxSlide {
  id: string;
  projectId: string;
  slideIndex: number;
  layoutType: string;
  category: 'body' | 'appendix';
  contentUnitIds: string[];
  slideOverrides: Record<string, unknown>;
  initialOverrides?: Record<string, unknown>;
  hidden?: boolean;
  title?: string;
  kicker?: string;
  dataKey?: string;
  createdAt: string;
}

export interface PptxProject {
  id: string;
  dealId: string;
  ownerId?: string;
  packageId: string;
  version: number;
  title: string;
  themeId: string;
  editorialEdition?: EditorialEditionId;
  layoutProfile?: 'v2.0' | 'v2.5';
  visualPreset?: string;
  brandAccent?: string;
  coverStyle?: 'institutional_masses' | 'split' | 'hero_dark' | 'corporate_card' | 'obsidian_glow';
  layoutStyle?: 'classic' | 'modern' | 'executive' | 'minimal' | 'dramatic' | 'open_frame';
  headerFooter?: HeaderFooterConfig;
  buildingContext?: Record<string, any>;
  targetAudience: string;
  lockVersion: number;
  stage: StudioStage;
  slides: PptxSlide[];
  editorialApprovedBy?: string;
  editorialApprovedAt?: string;
  fileApprovedBy?: string;
  fileApprovedAt?: string;
  artifactFileHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectOptions {
  themeId?: string;
  targetAudience?: string;
  bodySlideCount?: number;
  customSlides?: Partial<PptxSlide>[];
}

export function buildCadastralMapUrl(docBody: Record<string, any> = {}): string {
  const ssot = docBody.ssot_summary ?? {};
  const enrichment = docBody.enrichment ?? {};
  const rawPnuCandidates = [
    ssot.pnu,
    docBody.pnu,
    enrichment.landUsePlan?.pnu,
    enrichment.buildingRegister?.mainPnu,
  ];
  const extraPnus = [
    ...(Array.isArray(docBody.pnus) ? docBody.pnus : []),
    ...(Array.isArray(ssot.pnus) ? ssot.pnus : []),
    ...(Array.isArray(docBody.parcels) ? docBody.parcels.map((p: any) => p?.pnu) : []),
  ];
  const normalizePnu = (v: unknown) => String(v ?? '').replace(/\D/g, '');
  const primaryPnu = rawPnuCandidates.map(normalizePnu).find((s) => /^\d{19}$/.test(s)) || '';
  const validExtras = extraPnus.map(normalizePnu).filter((s) => /^\d{19}$/.test(s));
  const uniquePnus = Array.from(new Set([primaryPnu, ...validExtras].filter(Boolean)));
  const effectivePrimary = primaryPnu || uniquePnus[0] || '';
  if (!effectivePrimary) return '';
  return `/api/public/map/cadastral?pnu=${encodeURIComponent(effectivePrimary)}&pnus=${encodeURIComponent(uniquePnus.join(','))}`;
}

export function buildBasicImSlideDefaults(
  buildingNameOrDocBody: string | Record<string, any>,
  docBodyArg: Record<string, any> = {},
  brokerInfo?: Record<string, any>
): Record<string, Record<string, any>> {
  const isFirstArgObj =
    typeof buildingNameOrDocBody === 'object' && buildingNameOrDocBody !== null;
  const docBody: Record<string, any> = isFirstArgObj
    ? buildingNameOrDocBody
    : docBodyArg || {};
  const buildingName: string = isFirstArgObj
    ? String(
        docBody.buildingName ||
          docBody.title ||
          docBody.heroTitle ||
          docBody.ssot_summary?.building_name ||
          '상업용 빌딩'
      ).trim()
    : String(buildingNameOrDocBody || '상업용 빌딩').trim();
  const ssot = docBody.ssot_summary ?? {};
  const enrichment = docBody.enrichment ?? {};
  const br = enrichment.buildingRegister ?? {};
  const poi = enrichment.locationPoi ?? {};
  const hero = docBody.heroCard ?? {};
  const brokerExtras = docBody.broker_extras ?? {};
  const fin = docBody.financials ?? {};

  const parseSafeNum = (val: unknown): number => {
    const n = Number(String(val ?? '').replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const askManwon =
    parseSafeNum(ssot.asking_price_manwon ?? docBody.asking_price_manwon ?? docBody.askingPriceManwon) ||
    Math.round(
      parseSafeNum(
        docBody.basicImDocument?.facts?.transaction?.askingPriceKrw ?? ssot.asking_price_krw,
      ) / 10000,
    );
  const askEokStr = askManwon > 0
    ? `${Number((askManwon / 10000).toFixed(2)).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억 원`
    : (hero.askingPriceBil && /\d/.test(String(hero.askingPriceBil))
        ? String(hero.askingPriceBil)
        : (ssot.price_band || ''));

  const dp = extractImDisclosurePolicyFromBody(docBody);
  const imSnapshot = projectImDisplaySnapshot(
    docBody,
    dp.hideAddressDetail || dp.hideBuildingName ? 'blind' : 'detailed',
  );
  const landSqm = imSnapshot.landArea.sqm;
  const landPyExact2 = imSnapshot.landArea.pyeongExact2;
  const landPy = imSnapshot.landArea.pyeongDisplay1;
  const grossSqm = imSnapshot.grossArea.sqm;
  const grossPy = imSnapshot.grossArea.pyeongDisplay1;
  const archSqm = Math.round(Number(br.archArea || ssot.arch_area_sqm || 0) * 100) / 100;
  const archPy = archSqm > 0 ? Number(sqmToPyeong(archSqm).toFixed(1)) : 0;

  // SSOT parity with im-snapshot-projector.ts / im-core/facts/land.ts:68 (2-decimal rounded pyeong)
  const unitPriceManwon =
    imSnapshot.unitPrice.landPerPyeongManwon > 0
      ? imSnapshot.unitPrice.landPerPyeongManwon
      : Number(ssot.price_per_pyeong || 0);

  const depositManwon = Number(ssot.total_deposit_manwon ?? 0);
  const monthlyRentKrw = Number(ssot.monthly_rent_total_krw ?? 0);
  const monthlyRentManwon = monthlyRentKrw > 0 ? Math.round(monthlyRentKrw / 10000) : 0;
  const annualRentManwon = monthlyRentManwon * 12;
  const netInvestManwon = askManwon - depositManwon;
  const calcCapRate = (netInvestManwon > 0 && annualRentManwon > 0)
    ? `${((annualRentManwon / netInvestManwon) * 100).toFixed(2)}%`
    : '';

  const pickPositiveRate = (...candidates: unknown[]): string => {
    for (const cand of candidates) {
      if (cand == null || cand === '') continue;
      const num = typeof cand === 'number' ? cand : parseFloat(String(cand).replace(/%/g, ''));
      if (Number.isFinite(num) && num > 0) {
        return `${num.toFixed(2)}%`;
      }
    }
    return '';
  };
  const ssotYieldSet = buildYieldSetFromBody(docBody);
  const rawLeasesForRf = docBody.floor_leases ?? docBody.rentRoll ?? docBody.rent_roll ?? ssot.floor_leases ?? [];
  const studioRfSummary = computeRentFreeEffectiveYieldSummary(
    Array.isArray(rawLeasesForRf) ? rawLeasesForRf : [],
    askManwon,
    depositManwon,
  );
  const nominalCapRateBase = pickPositiveRate(
    ssotYieldSet.grossYieldNetOfDeposit,
    fin.grossYieldOnEquity,
    calcCapRate,
    ssot.cap_rate_base,
    hero.capRateBase,
  );
  const hasStudioEffectiveRf =
    studioRfSummary.hasRentFree &&
    studioRfSummary.effectiveYieldPct !== null &&
    studioRfSummary.nominalYieldPct !== null &&
    Math.abs(studioRfSummary.effectiveYieldPct - studioRfSummary.nominalYieldPct) >= 0.01;
  // T2-02: Keep 실투자 수익률 (capRateBase) strictly nominal; surface RF-adjusted yield separately.
  const capRateBase = nominalCapRateBase;
  const rentFreeEffectiveYield = hasStudioEffectiveRf
    ? `${studioRfSummary.effectiveYieldPct!.toFixed(2)}%`
    : '';
  const rentFreeYieldLabel = hasStudioEffectiveRf ? studioRfSummary.yieldRowLabel : '';
  const rentFreeSteadyStateYield =
    hasStudioEffectiveRf &&
    studioRfSummary.hasMixedRecurrence &&
    studioRfSummary.steadyStateYieldPct != null &&
    Math.abs(studioRfSummary.steadyStateYieldPct - studioRfSummary.effectiveYieldPct!) >= 0.01
      ? `${studioRfSummary.steadyStateYieldPct.toFixed(2)}%`
      : '';

  const capRateStabilized = fin.stabilizedYield
    ? `${Number(fin.stabilizedYield).toFixed(2)}%`
    : imSnapshot.stabilizedYieldPct !== null
      ? `${imSnapshot.stabilizedYieldPct.toFixed(2)}%`
      : (ssot.cap_rate_stabilized || '');

  const above = br.floorsAbove ?? br.grndFlrCnt ?? ssot.floors_above ?? ssot.total_floors ?? '';
  const below = br.floorsBelow ?? br.ugrndFlrCnt ?? ssot.floors_below ?? '';
  const floorsStr = above
    ? (below ? `지하 ${below}층 / 지상 ${above}층` : `지상 ${above}층`)
    : '';

  const bcr = ssot.bcr_pct ?? br.bcRat;
  const far = ssot.far_pct ?? br.vlRat;
  const bcrFarStr = (bcr && far) ? `${Number(Number(bcr).toFixed(2))}% / ${Number(Number(far).toFixed(2))}%` : '';

  const parkElevStr = imSnapshot.parkingElevatorRow ? imSnapshot.parkingElevatorRow[1] : '';

  const nearestStation = poi.nearestStation;
  const hasVerifiedTransit = Boolean(nearestStation?.name || ssot.station_name || ssot.station_walk_min);
  const transitStr = nearestStation?.name
    ? `${(() => { const ps = parseStationName(nearestStation.name); return formatStationLabel(ps.name, ps.lines); })()} 도보 ${nearestStation.walkMinutes ?? walkMinutesOf(nearestStation.distanceM ?? 400)}분${nearestStation.distanceM ? ` (약 ${nearestStation.distanceM}m)` : ''}`
    : (ssot.station_name
      ? `${ssot.station_name} 도보 ${ssot.station_walk_min ?? 5}분`
      : (ssot.station_walk_min ? `지하철역 도보 ${ssot.station_walk_min}분 역세권` : '대중교통 확인 전 · 현장 실사 시 확인'));

  const rawAddressStr = ssot.road_address || ssot.address || docBody.resolved_address || docBody.address || '';
  const rawJibunStr = ssot.jibun_address || enrichment.landUsePlan?.jibunAddress || '';
  // ChatGPT T2-03 & Claude T2-07 (R8): Preserve multi-lot jibun & individual parcel 2-decimal areas across Studio slides 1·3·4·5
  const rawParcels: Array<Record<string, any>> = Array.isArray(docBody.parcels) && docBody.parcels.length > 0
    ? docBody.parcels
    : Array.isArray(ssot.parcels) && ssot.parcels.length > 0
      ? ssot.parcels
      : [];
  const multiParcelJibunList = rawParcels
    .map((p) => String(p?.jibun || p?.address || '').trim())
    .filter(Boolean);
  const multiParcelDetailSummary = rawParcels.length >= 2
    ? rawParcels
        .map((p) => {
          const jb = String(p?.jibun || p?.address || '').trim();
          const aSqm = Number(p?.areaM2 ?? p?.areaSqm ?? p?.area_sqm ?? 0);
          return jb
            ? aSqm > 0
              ? `${jb} (${aSqm.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡)`
              : jb
            : '';
        })
        .filter(Boolean)
        .join(' · ')
    : '';
  const detailedCoverAddress = (() => {
    const baseRoad = rawAddressStr.trim();
    const baseJibun = rawJibunStr.trim();
    if (multiParcelJibunList.length >= 2) {
      const lotsText = multiParcelJibunList.join(', ');
      // Claude T2-09 (R10): Never repeat the primary jibun in parentheses when it is already listed in lotsText
      const baseAlreadyInLots = multiParcelJibunList.some(
        (lot) => lot === baseRoad || lotsText.includes(baseRoad),
      );
      if (baseRoad && !baseAlreadyInLots && !baseRoad.includes(multiParcelJibunList[1])) {
        return `${lotsText} (${baseRoad})`;
      }
      return lotsText;
    }
    if (baseJibun && baseRoad && baseJibun !== baseRoad) {
      return `${baseJibun} (${baseRoad})`;
    }
    return baseJibun || baseRoad;
  })();
  const addressStr = dp.hideAddressDetail
    ? imSnapshot.addressDisplay || maskImAddressToDong(rawAddressStr || rawJibunStr, dp)
    : detailedCoverAddress;
  const jibunStr = dp.hideAddressDetail ? '' : (multiParcelJibunList.length >= 2 ? multiParcelJibunList.join(', ') : rawJibunStr);
  const publicBuildingName = dp.hideBuildingName
    ? formatImPublicTitle(buildingName, dp)
    : buildingName;
  const zoningStr = ssot.zoning || enrichment.landUsePlan?.zoningDistrict || enrichment.landUsePlan?.zoning || br.zoning || '';

  const axiosPoints: string[] = Array.isArray(docBody.axios_highlights)
    ? docBody.axios_highlights
        .flatMap((h: any) => {
          if (typeof h === 'string') return [h.trim()];
          const title = String(h?.headline || h?.title || '').trim();
          const brief = String(h?.brief || '').trim();
          const bullets = Array.isArray(h?.bullets)
            ? h.bullets.map((b: any) => String(b || '').trim()).filter(Boolean)
            : [];
          const combined = [title, brief || bullets.join(' · ')].filter(Boolean).join(' — ').trim();
          return combined ? [combined] : [];
        })
        .filter(Boolean)
    : [];
  const handoverNoteStr = String(ssot.handover_note || docBody.handover_note || '').trim();

  const invPoints: string[] = Array.isArray(brokerExtras.investment_points) && brokerExtras.investment_points.length > 0
    ? brokerExtras.investment_points
    : Array.isArray(hero.keyPoints) && hero.keyPoints.length > 0
    ? hero.keyPoints
    : axiosPoints.length > 0
    ? axiosPoints
    : handoverNoteStr
    ? [handoverNoteStr]
    : [];

  const rawLeases = docBody.floor_leases ?? docBody.rentRoll ?? docBody.rent_roll ?? ssot.floor_leases ?? [];
  const maskStudioProse = (raw: string): string => {
    let out = formatImPublicTitle(String(raw || ''), dp);
    if (dp.hideTenantNames && Array.isArray(rawLeases)) {
      const tokens: string[] = [];
      for (const r of rawLeases) {
        if (!r || typeof r !== 'object') continue;
        const rn = String((r as any).tenant_name ?? (r as any).tenantName ?? (r as any).tenant ?? '').trim();
        const stripped = rn.replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, '').trim();
        const core = stripTrailingKoreanParticle(stripped);
        for (const t of [rn, stripped, core]) {
          if (t.length >= 2 && !/^(?:공실|자가사용|자가|미확인|상호\s*비공개|임차업종|임대\s*중|전세|-)$/.test(t)) {
            tokens.push(t);
          }
        }
      }
      tokens.sort((a, b) => b.length - a.length);
      for (const tok of tokens) {
        out = replaceTenantBrandInKoreanProse(out, tok, '임차업종');
      }
      out = collapseRepeatedBlindTenantPlaceholders(out);
    }
    if (dp.hideAddressDetail) {
      out = maskBlindHighlightSpecProse(scrubExactAreasInProse(out));
    }
    return out;
  };
  const rawComps = docBody.manual_comps ?? brokerExtras.market_comps ?? enrichment.comparableTransactions ?? [];
  const rawPhotos = docBody.photos_v2 ?? docBody.photos ?? docBody.buildingPhotos ?? [];

  const lph = enrichment.landPriceHistory;
  const latestOfficialSqm = Number(
    lph?.latestPricePerSqm ||
      ssot.official_land_price_krw ||
      ssot.official_land_price_per_sqm ||
      docBody.official_land_price_krw ||
      docBody.official_land_price_per_sqm ||
      docBody.enrichment?.landPrice?.officialPricePerM2 ||
      0
  );
  const officialPriceStr = latestOfficialSqm > 0
    ? `${Math.round(latestOfficialSqm / 10000).toLocaleString()}만원/㎡ (약 ${Math.round(pyeongToM2(latestOfficialSqm) / 10000).toLocaleString()}만원/평)`
    : '';

  const cleanStudioBrokerCompany = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    const cleaned = val.replace(/\s*\(확인\s*중\)\s*/g, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '담당 중개법인' || cleaned === '전담 중개사무소') {
      return '';
    }
    return cleaned;
  };
  const factsBrokerOffice = docBody.basicImDocument?.facts?.brokerOffice;
  const factsBrokerCompany = cleanStudioBrokerCompany(
    typeof factsBrokerOffice === 'string'
      ? factsBrokerOffice
      : factsBrokerOffice?.name || factsBrokerOffice?.company || ''
  );
  const brokerCompany =
    cleanStudioBrokerCompany(brokerInfo?.company_name) ||
    cleanStudioBrokerCompany(docBody.brokerCompany) ||
    cleanStudioBrokerCompany(docBody.broker_contact?.brokerageName) ||
    cleanStudioBrokerCompany(docBody.broker_contact?.company) ||
    factsBrokerCompany ||
    cleanStudioBrokerCompany(docBody.broker?.company) ||
    cleanStudioBrokerCompany(docBody.broker?.office) ||
    '전담 중개사무소';
  const brokerName =
    brokerInfo?.display_name ||
    docBody.brokerName ||
    docBody.broker_contact?.brokerName ||
    docBody.broker_contact?.name ||
    (typeof factsBrokerOffice === 'object' ? factsBrokerOffice?.representative : '') ||
    docBody.broker?.name ||
    '';
  const brokerPhone =
    brokerInfo?.phone ||
    docBody.brokerPhone ||
    docBody.broker_contact?.brokerPhone ||
    docBody.broker_contact?.phone ||
    (typeof factsBrokerOffice === 'object' ? factsBrokerOffice?.phone : '') ||
    docBody.broker?.phone ||
    '';
  const brokerEmail = brokerInfo?.email || docBody.brokerEmail || '';
  const brokerRegNo =
    brokerInfo?.registration_no ||
    docBody.brokerRegNo ||
    docBody.broker_contact?.registrationNo ||
    docBody.broker_contact?.registration_no ||
    (typeof factsBrokerOffice === 'object' ? factsBrokerOffice?.registrationNo : '') ||
    '';
  const representativeName =
    brokerInfo?.representative_name ||
    brokerInfo?.representativeName ||
    docBody.representativeName ||
    docBody.brokerRepresentativeName ||
    docBody.broker_contact?.representative_name ||
    docBody.broker_contact?.representativeName ||
    docBody.broker_contact?.representative ||
    (typeof factsBrokerOffice === 'object'
      ? factsBrokerOffice?.representativeName ||
        factsBrokerOffice?.representative_name ||
        factsBrokerOffice?.representative
      : '') ||
    '';
  const officeAddress =
    brokerInfo?.office_address ||
    brokerInfo?.officeAddress ||
    docBody.officeAddress ||
    docBody.brokerOfficeAddress ||
    docBody.broker_contact?.office_address ||
    docBody.broker_contact?.officeAddress ||
    (typeof factsBrokerOffice === 'object'
      ? factsBrokerOffice?.officeAddress ||
        factsBrokerOffice?.office_address ||
        factsBrokerOffice?.address
      : '') ||
    docBody.broker?.office_address ||
    docBody.broker?.officeAddress ||
    '';
  const cadastralMapUrl = dp.hideAddressDetail
    ? ''
    : (enrichment.cadastralMapUrl || buildCadastralMapUrl(docBody));

  const fmtSqm2 = (v: number) =>
    v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const displayLandArea =
    landSqm > 0
      ? dp.hideAddressDetail
        ? formatCanonicalBlindAreaBand(landSqm)
        : `${fmtSqm2(landSqm)}㎡ (${landPyExact2.toFixed(2)}평)`
      : '';
  const displayGrossArea =
    grossSqm > 0
      ? dp.hideAddressDetail
        ? formatCanonicalBlindAreaBand(grossSqm)
        : `${fmtSqm2(grossSqm)}㎡ (${grossPy}평)`
      : '';
  const displayArchArea =
    archSqm > 0
      ? dp.hideAddressDetail
        ? formatCanonicalBlindAreaBand(archSqm)
        : `${fmtSqm2(archSqm)}㎡ (${archPy}평)`
      : '';
  const displayOfficialPrice =
    latestOfficialSqm > 0
      ? dp.hideAddressDetail
        ? formatBlindOfficialLandPriceBand(latestOfficialSqm)
        : officialPriceStr
      : '';

  // ChatGPT T2-05/08 & Claude T2-09/14 (R8): Honest unconfirmed occupancy, mgmt fee, non-duplicated Slide 2 lead, and R-ONE fallback
  const studioLeaseList = Array.isArray(rawLeases) ? rawLeases : [];
  const studioLeaseSummary = studioLeaseList.length > 0 ? summarizeRentRollContracts(studioLeaseList) : null;
  const studioUnconfirmedCount = studioLeaseSummary?.unconfirmedUnitCount ?? 0;
  const studioConfirmedCount = studioLeaseSummary?.confirmedUnitCount ?? 0;
  const studioTotalUnits = studioLeaseSummary?.totalUnitCount ?? studioLeaseList.length;
  const studioMgmtFeeManwon = (() => {
    const rowSum = studioLeaseList.reduce((acc: number, r: any) => {
      const m = Number(
        r?.mgmtFeeManwon ?? r?.mgmt_fee_manwon ?? r?.maintenanceFeeManwon ?? r?.maintenance_fee_manwon ?? 0,
      );
      return acc + (Number.isFinite(m) && m > 0 ? m : 0);
    }, 0);
    if (rowSum > 0) return Math.round(rowSum * 10) / 10;
    const est = Number(docBody.estimated_monthly_mgmt_fee_manwon ?? ssot.estimated_monthly_mgmt_fee_manwon ?? 0);
    return Number.isFinite(est) && est > 0 ? Math.round(est * 10) / 10 : 0;
  })();
  const studioOccupancyDisplay =
    studioUnconfirmedCount > 0
      ? `확인 ${studioConfirmedCount}/${studioTotalUnits}호실 (미확인 ${studioUnconfirmedCount})`
      : ssot.occupancy_pct != null
        ? `${Number(Number(ssot.occupancy_pct).toFixed(1))}%`
        : ssot.vacancy_pct != null
          ? `${Number((100 - Number(ssot.vacancy_pct)).toFixed(1))}%`
          : '확인 중';
  const studioVacancySignal =
    studioUnconfirmedCount > 0
      ? `확인 ${studioConfirmedCount}/${studioTotalUnits}호실 (미확인 ${studioUnconfirmedCount}호실)`
      : hero.vacancySignal ||
        ssot.vacancy_signal ||
        (ssot.vacancy_pct != null ? `공실률 ${Number(Number(ssot.vacancy_pct).toFixed(1))}%` : '임대 현황 확인 중');
  const studioConciseLead = (() => {
    const hookRaw = typeof hero.hookText === 'string' ? hero.hookText.trim() : '';
    if (hookRaw && hookRaw !== (invPoints[0] || '').trim()) return hookRaw;
    const summaryBits = [
      addressStr || publicBuildingName,
      askEokStr ? `매매 희망가 ${askEokStr}` : '',
      capRateBase ? `실투자 수익률 ${capRateBase}` : '',
      rentFreeEffectiveYield
        ? `${rentFreeYieldLabel || '렌트프리 반영 시'} ${rentFreeEffectiveYield}${rentFreeSteadyStateYield ? ` · 2년차부터 ${rentFreeSteadyStateYield}` : ''}`
        : '',
    ].filter(Boolean);
    return summaryBits.join(' · ') || handoverNoteStr || `${publicBuildingName} 매각 투자 요약`;
  })();
  const studioRoneSeries =
    enrichment.regionalLandPriceRates ??
    getRegionalLandPriceRateSeries({
      pnu: ssot.pnu || docBody.pnu || enrichment.landUsePlan?.pnu,
      address: rawJibunStr || rawAddressStr || ssot.area_signal,
    });

  return {
    cover: {
      title: formatImPublicTitle(
        String(docBody.title || publicBuildingName).replace(/기타\s*매각/g, '빌딩 매각'),
        dp,
      ),
      subtitle: docBody.subtitle || ssot.main_use || ssot.asset_type || '상업용 빌딩 매각 투자설명서',
      askingPrice: askEokStr,
      address: addressStr,
      ...(multiParcelDetailSummary && !dp.hideAddressDetail ? { parcelListSummary: multiParcelDetailSummary } : {}),
      landArea: displayLandArea,
      grossArea: displayGrossArea,
      date: new Date().toISOString().slice(0, 10),
      brokerCompany,
      representativeName,
      brokerName,
      brokerPhone,
      brokerRegNo,
      officeAddress,
    },
    highlights: {
      leadSentence: maskStudioProse(studioConciseLead),
      keyInvestmentPoint: maskStudioProse(invPoints[0] || hero.keyInvestmentPoint || `${transitStr} 입지 및 임대수익 구조`),
      investmentPoint2: maskStudioProse(invPoints[1] || (zoningStr ? `${zoningStr} · 대지 ${landPy ? `${landPy}평` : '-'} / 연면적 ${grossPy ? `${grossPy}평` : '-'}` : '')),
      investmentPoint3: maskStudioProse(invPoints[2] || handoverNoteStr || (capRateBase ? `연 수익률 ${capRateBase} (보증금 제외)${capRateStabilized ? ` → 기대 ${capRateStabilized}` : ''}` : '')),
      askingPrice: askEokStr,
      grossYield: capRateBase,
      capRateBase,
      ...(rentFreeEffectiveYield ? { rentFreeEffectiveYield, rentFreeYieldLabel } : {}),
      ...(rentFreeSteadyStateYield ? { rentFreeSteadyStateYield } : {}),
      stabilizedYield: capRateStabilized,
      vacancySignal: studioVacancySignal,
      ...(studioUnconfirmedCount > 0 ? { hasUnconfirmedUnits: true } : {}),
      landArea: displayLandArea,
      grossArea: displayGrossArea,
    },
    overview: {
      buildingName: dp.hideBuildingName
        ? publicBuildingName
        : (String(ssot.building_name || '').trim() || buildingName),
      address: addressStr,
      ...(multiParcelDetailSummary && !dp.hideAddressDetail ? { parcelListSummary: multiParcelDetailSummary } : {}),
      landArea: displayLandArea,
      grossArea: displayGrossArea,
      archArea: displayArchArea,
      floors: floorsStr,
      completionYear: (() => {
        const raw = String(
          ssot.completion_year ||
            ssot.completion_date ||
            docBody.basicImDocument?.propertyOverview?.completionDate ||
            br.useAprDay?.slice(0, 4) ||
            ''
        ).trim();
        return /^\d{4}$/.test(raw) ? `${raw}년` : raw;
      })(),
      zoning: zoningStr,
      bcrFar: bcrFarStr,
      parkingElevator: parkElevStr,
      mainUse: br.mainPurpose || br.mainPurpsCdNm || ssot.main_use || ssot.asset_type || '근린생활시설',
      structureType: br.structure || br.strctCdNm || ssot.structure_type || '',
      askingPrice: askEokStr,
      landUnitPrice:
        unitPriceManwon > 0
          ? dp.hideAddressDetail
            ? imSnapshot.unitPrice.landDisplay
            : `약 ${unitPriceManwon.toLocaleString()}만 원/평`
          : '',
      rightCallout: (() => {
        // ChatGPT T2-06 (R9): Slide 3 overview checklist shows physical & lease evidence instead of repeating Slide 2 highlights verbatim
        const checkLines = [
          zoningStr ? `• 용도지역·규모: ${zoningStr}${floorsStr ? ` · ${floorsStr}` : ''}` : '',
          parkElevStr ? `• 설비·주차: ${parkElevStr}` : '',
          studioVacancySignal ? `• 임대 현황: ${studioVacancySignal}` : '',
          studioMgmtFeeManwon > 0 ? `• 관리비: 월 ${studioMgmtFeeManwon.toLocaleString('ko-KR')}만 원 별도 (월세 미포함)` : '',
          handoverNoteStr ? `• 거래·인도 조건: ${handoverNoteStr}` : '',
        ].filter(Boolean);
        return checkLines.length > 0
          ? checkLines.join('\n')
          : (ssot.rights_analysis || '• 상세 임대차·물리 제원은 현장 실사 확인 필요');
      })(),
    },
    location: {
      address: addressStr,
      transitInfo: transitStr,
      roadInfo: (() => {
        const rawRoad = String(
          ssot.road_condition ||
            enrichment.landUsePlan?.roadCondition ||
            docBody.basicImDocument?.location?.roadAccess ||
            '',
        ).trim();
        if (rawRoad && !/확인\s*예정|확인\s*필요/.test(rawRoad)) return rawRoad;
        const rs = String(enrichment.landUsePlan?.roadSide || ssot.road_side || '').trim();
        if (rs) {
          if (/^광대/.test(rs)) return `대로변 (${rs})`;
          if (/중로각지/.test(rs)) return '중로에 접한 각지';
          if (/^중로/.test(rs)) return `중로 접면 (${rs})`;
          return rs;
        }
        return '접면도로 현황 공부 확인 예정';
      })(),
      areaInfo: ssot.area_signal ? `${ssot.area_signal} 입지 여건 (현장 확인)` : '인근 상권·배후 현황 확인 전',
      locationCallout:
        brokerExtras.location_note ||
        (hasVerifiedTransit
          ? `${transitStr} 접근 여건을 바탕으로 인근 배후 수요를 검토할 수 있는 입지입니다.`
          : '교통 접근성 및 배후 상권은 공적자료 및 현장 실사를 통해 확인이 필요합니다.'),
      mapImageUrl: docBody.mapImageUrl || '',
      coordinates: docBody.coordinates || ssot.coordinates || null,
    },
    land: {
      landArea: displayLandArea,
      ...(multiParcelDetailSummary && !dp.hideAddressDetail ? { parcelListSummary: multiParcelDetailSummary } : {}),
      landCategory: ssot.land_category || br.jimok || '대',
      zoningInfo: zoningStr,
      bcrFar: bcrFarStr,
      officialLandPrice: displayOfficialPrice,
      nationalLaw: (() => {
        const lup = enrichment.landUsePlan as Record<string, any> | undefined;
        const list: string[] = [
          ...(Array.isArray(lup?.nationalLawItems) ? lup.nationalLawItems : []),
          ...(Array.isArray(lup?.nationalLawRegulations) ? lup.nationalLawRegulations : []),
          ...(Array.isArray(lup?.zones) ? lup.zones : []),
          ...(Array.isArray(docBody.basicImDocument?.landUse?.nationalLawItems)
            ? docBody.basicImDocument.landUse.nationalLawItems
            : []),
        ]
          .map((s) => String(s || '').trim())
          .filter(Boolean);
        const deduped = Array.from(new Set(list));
        return deduped.length > 0 ? deduped.join(', ') : (zoningStr || '국토의 계획 및 이용에 관한 법률 지역·지구');
      })(),
      otherLaws: (() => {
        const lup = enrichment.landUsePlan as Record<string, any> | undefined;
        const list: string[] = [
          ...(Array.isArray(lup?.otherLawItems) ? lup.otherLawItems : []),
          ...(Array.isArray(lup?.otherLawRegulations) ? lup.otherLawRegulations : []),
          ...(Array.isArray(lup?.specialDistricts) ? lup.specialDistricts : []),
          ...(Array.isArray(lup?.regulations) ? lup.regulations : []),
          ...(Array.isArray(docBody.basicImDocument?.landUse?.otherLawItems)
            ? docBody.basicImDocument.landUse.otherLawItems
            : []),
        ]
          .map((s) => String(s || '').trim())
          .filter(Boolean);
        const deduped = Array.from(new Set(list));
        return deduped.length > 0
          ? deduped.join(', ')
          : '건축법 · 주차장법 · 하수도법 등 관계 법령 적용';
      })(),
      landCallout: brokerExtras.regulation_note || ssot.land_use_plan || '',
      cadastralMapImage: dp.hideAddressDetail
        ? ''
        : (typeof enrichment.cadastralMapImage === 'object'
          ? enrichment.cadastralMapImage?.base64 || ''
          : (enrichment.cadastralMapImage || '')),
      cadastralMapUrl,
    },
    rentroll: {
      monthlyRentTotal: monthlyRentManwon > 0 ? `${monthlyRentManwon.toLocaleString()}만 원/월` : '',
      ...(studioMgmtFeeManwon > 0
        ? { mgmtFeeTotal: `관리비 별도 ${studioMgmtFeeManwon.toLocaleString('ko-KR')}만 원/월` }
        : {}),
      depositTotal: depositManwon > 0 ? `${depositManwon.toLocaleString()}만 원` : '',
      occupancyRate: studioOccupancyDisplay,
      vacancySignal: studioVacancySignal,
      ...(studioUnconfirmedCount > 0 ? { hasUnconfirmedUnits: true } : {}),
      turnaroundStrategy: Array.isArray(brokerExtras.post_acquisition_plan)
        ? brokerExtras.post_acquisition_plan.join('\n')
        : (docBody.turnaround_plan?.summary || ''),
      stabilizedYieldTitle: capRateStabilized
        ? `매입 후 전략 — 전환 시 기대수익률 ${capRateStabilized}`
        : '층별 임대차 현황 및 가치 개선 포인트',
      rentrollNotes: docBody.rentroll_notes || '',
      tenantData: studioLeaseList,
    },
    yield: {
      askingPrice: askEokStr,
      totalDeposit: depositManwon > 0 ? `${(depositManwon / 10000).toFixed(2)}억 원 (${depositManwon.toLocaleString()}만 원)` : '',
      annualRent:
        annualRentManwon > 0
          ? `${formatManwonKoConstitution(annualRentManwon)}/년 (월 ${monthlyRentManwon.toLocaleString('ko-KR')}만 원)`
          : '',
      capRateBase,
      ...(rentFreeEffectiveYield ? { rentFreeEffectiveYield, rentFreeYieldLabel } : {}),
      ...(rentFreeSteadyStateYield ? { rentFreeSteadyStateYield } : {}),
      ...(studioRoneSeries ? { regionalLandPriceRates: studioRoneSeries } : {}),
      capRateStabilized,
      pricePerPyeong:
        unitPriceManwon > 0
          ? dp.hideAddressDetail
            ? imSnapshot.unitPrice.landDisplay
            : `${unitPriceManwon.toLocaleString()}만 원/평`
          : '',
      stabilizedAssumption: fin.stabilizedCaption || '',
      yieldNotes: '연 수익률 (보증금 제외) = 연 임대료 ÷ (매매 희망가 − 총 보증금)',
    },
    comps: {
      compsTitle: '인근 유사 매매·임대 실거래 비교 사례',
      targetLandPricePerPy:
        unitPriceManwon > 0
          ? dp.hideAddressDetail
            ? imSnapshot.unitPrice.landDisplay
            : `${unitPriceManwon.toLocaleString()}만 원/평`
          : '',
      compsNotes: brokerExtras.comps_note || '인근 동일 용도지역 내 최근 거래 사례 및 시장 호가 비교 (중개인 조사 및 국토교통부 실거래가 기준)',
      compsRows: Array.isArray(rawComps) ? rawComps : [],
    },
    gallery: {
      galleryTitle: '현장 실사 사진 및 내·외관 컨디션',
      galleryLayout: 'grid_4',
      photos: Array.isArray(rawPhotos) ? rawPhotos : [],
    },
    closing: {
      closingLine: formatImPublicTitle(
        brokerExtras.closing_line ||
          ssot.closing_line ||
          docBody.closingLine ||
          docBody.closing_line ||
          docBody.broker_contact?.closingLine ||
          `${publicBuildingName} 매입 검토 및 현장 실사 일정은 아래 담당 중개사무소에 문의해 주시기 바랍니다.`,
        dp,
      ),
      brokerCompany,
      representativeName,
      brokerName,
      brokerPhone,
      brokerEmail,
      brokerRegNo,
      officeAddress,
      disclaimer: docBody.disclaimer || '본 자료는 매수인의 투자 판단을 돕기 위한 참고자료로서 법적 효력이 없으며, 최종 계약 전 공적장부 및 현장 실사를 통해 제반 사항을 직접 확인하시기 바랍니다.',
    },
  };
}

export class PptxStudioService {
  private projects = new Map<string, PptxProject>();
  private inFlightWrites = new Set<string>();

  clearMemoryCache(): void {
    this.projects.clear();
    this.inFlightWrites.clear();
  }

  async createProject(
    dealId: string,
    packageId: string,
    title: string,
    themeId = 'institutional_dark_gold',
    options?: CreateProjectOptions
  ): Promise<PptxProject> {
    const projectId = randomUUID();
    const now = new Date().toISOString();

    const defaultSlidesSpec: Array<{
      layoutType: string;
      category: 'body' | 'appendix';
      title: string;
      kicker: string;
      dataKey: string;
      contentUnitIds: string[];
    }> = [
      { layoutType: 'A01_COVER', category: 'body', title, kicker: 'INVESTMENT MEMORANDUM', dataKey: 'cover', contentUnitIds: ['cover-title', 'cover-meta'] },
      { layoutType: 'A02_OVERVIEW', category: 'body', title: '투자 하이라이트 및 자산 개요', kicker: 'EXECUTIVE SUMMARY', dataKey: 'overview', contentUnitIds: ['spec-table', 'price-card'] },
      { layoutType: 'A04_SPLIT_VALUE', category: 'body', title: '입지 및 자산 가치 제안', kicker: 'VALUE PROPOSITION', dataKey: 'thesis', contentUnitIds: ['thesis-lead', 'thesis-cards'] },
      { layoutType: 'A07_THREE_BLOCK', category: 'body', title: '교통 및 권역 입지 분석', kicker: 'LOCATION ANALYSIS', dataKey: 'location', contentUnitIds: ['transport-card', 'infra-card', 'catchment-card'] },
      { layoutType: 'A08_RENTROLL', category: 'body', title: '층별 임대차 현황 상세', kicker: 'RENT ROLL OVERVIEW', dataKey: 'rentRoll', contentUnitIds: ['rent-table', 'wale-summary'] },
      { layoutType: 'A03_TABLE', category: 'body', title: '층별 면적 및 임대료 현황', kicker: 'TENANCY & CASH FLOW', dataKey: 'tenancy', contentUnitIds: ['floor-table', 'deposit-summary'] },
      { layoutType: 'A05_ASYMMETRIC_ALT', category: 'body', title: '인근 권역 실거래 비교 사례', kicker: 'MARKET COMPARABLES', dataKey: 'comparables', contentUnitIds: ['comp-lead', 'comp-metric-stack'] },
      { layoutType: 'A06_DIAGRAM', category: 'body', title: '자산 MD 구성 및 앵커 테넌트', kicker: 'MD PLANNING & ANCHORS', dataKey: 'mdPlan', contentUnitIds: ['diagram-center', 'diagram-nodes'] },
      { layoutType: 'A11_ROOM_SPEC', category: 'body', title: '기준층 공간 제원 및 전용율', kicker: 'FLOOR SPECIFICATIONS', dataKey: 'specs', contentUnitIds: ['space-grid-1', 'space-grid-2'] },
      { layoutType: 'A09_PROCESS', category: 'body', title: '매각 자문 및 우선협상 프로세스', kicker: 'TRANSACTION PROCESS', dataKey: 'process', contentUnitIds: ['step-pipeline', 'timeline-table'] },
      { layoutType: 'A14_GALLERY', category: 'body', title: '자산 내외부 주요 사진', kicker: 'PROPERTY GALLERY', dataKey: 'gallery', contentUnitIds: ['photo-grid-main', 'photo-grid-sub'] },
      { layoutType: 'A02_FINANCIAL', category: 'body', title: 'NOI 및 연 순수익률(Cap Rate) 분석', kicker: 'FINANCIAL ANALYSIS', dataKey: 'financials', contentUnitIds: ['noi-card', 'yield-chart'] },
      { layoutType: 'A07_ZONING', category: 'body', title: '용도지역 및 도시계획 조례 검토', kicker: 'LEGAL & ZONING', dataKey: 'zoning', contentUnitIds: ['zone-type', 'far-bcr', 'permit-note'] },
      { layoutType: 'A04_TENANCY', category: 'body', title: '주요 임차인 신용도 및 만기 구조', kicker: 'TENANT CREDIT & WALE', dataKey: 'tenantCredit', contentUnitIds: ['wale-chart', 'credit-rating'] },
      { layoutType: 'A08_EXPENSE', category: 'body', title: '운영비용(OPEX) 및 순영업소득 추정', kicker: 'OPEX & NET OPERATING INCOME', dataKey: 'opex', contentUnitIds: ['opex-breakdown', 'gop-card'] },
      { layoutType: 'A10_CLOSING', category: 'body', title: '자문단 정보 및 법적 면책 고지', kicker: 'DISCLAIMER & CONTACT', dataKey: 'closing', contentUnitIds: ['advisory-team', 'legal-disclaimer'] },
      { layoutType: 'A03_LAND_USE', category: 'appendix', title: '[부록] 토지이용계획 확인원 발췌', kicker: 'APPENDIX 01', dataKey: 'landUseAppendix', contentUnitIds: ['land-use-table'] },
      { layoutType: 'A03_BUILDING_REGISTER', category: 'appendix', title: '[부록] 일반건축물대장 총괄표', kicker: 'APPENDIX 02', dataKey: 'registerAppendix', contentUnitIds: ['register-table'] },
      { layoutType: 'A14_CADASTRAL', category: 'appendix', title: '[부록] 지적도 및 도시계획선 현황', kicker: 'APPENDIX 03', dataKey: 'cadastralAppendix', contentUnitIds: ['cadastral-map'] },
      { layoutType: 'A02_COMMERCIAL_DATA', category: 'appendix', title: '[부록] 상권 유동인구 및 배후세대 통계', kicker: 'APPENDIX 04', dataKey: 'commercialAppendix', contentUnitIds: ['commercial-stats'] },
    ];

    const initialSlides: PptxSlide[] = defaultSlidesSpec.map((spec, idx) => ({
      id: randomUUID(),
      projectId,
      slideIndex: idx + 1,
      layoutType: spec.layoutType,
      category: spec.category,
      title: spec.title,
      kicker: spec.kicker,
      dataKey: spec.dataKey,
      contentUnitIds: spec.contentUnitIds,
      slideOverrides: {},
      hidden: false,
      createdAt: now,
    }));

    const project: PptxProject = {
      id: projectId,
      dealId,
      packageId,
      version: 1,
      title,
      themeId: options?.themeId || themeId,
      targetAudience: options?.targetAudience || 'investor',
      lockVersion: 1,
      stage: 'S00_INIT',
      slides: initialSlides,
      createdAt: now,
      updatedAt: now,
    };

    await this.saveProject(project);
    return project;
  }

  async createBasicImProject(
    buildingId: string,
    buildingName: string,
    docBody: Record<string, any>,
    brokerInfo?: Record<string, any>,
    ownerId?: string
  ): Promise<PptxProject> {
    const projectId = randomUUID();
    const now = new Date().toISOString();
    const cleanBuildingName = String(buildingName || 'CRE 빌딩').replace(/\s*Basic\s*IM$/i, '').trim();
    const title = `${cleanBuildingName} Basic IM`;

    const defaultsByKey = buildBasicImSlideDefaults(cleanBuildingName, docBody || {}, brokerInfo);
    const savedSlideOverrides =
      docBody?.studioOverrides && typeof docBody.studioOverrides === 'object'
        ? (docBody.studioOverrides as Record<string, Record<string, unknown>>)
        : {};
    const hasComps = Array.isArray(defaultsByKey.comps?.compsRows) && defaultsByKey.comps.compsRows.length > 0;

    // Canonical 10-Slide Basic IM Studio Sequence (Rule 47 + Optional Market Comps)
    const basicImSlides: Array<{
      layoutType: string;
      category: 'body';
      title: string;
      kicker: string;
      dataKey: string;
      defaultHidden?: boolean;
    }> = [
      { layoutType: 'A01_COVER', category: 'body', title: cleanBuildingName, kicker: 'INVESTMENT MEMORANDUM', dataKey: 'cover' },
      { layoutType: 'A02_STAT_GRID', category: 'body', title: '투자 핵심 요약', kicker: 'KEY HIGHLIGHTS', dataKey: 'highlights' },
      { layoutType: 'A04_ASYMMETRIC', category: 'body', title: '물건 개요 및 건축물 제원', kicker: 'PROPERTY OVERVIEW', dataKey: 'overview' },
      { layoutType: 'A06_DIAGRAM', category: 'body', title: '입지 및 교통·상권 분석', kicker: 'LOCATION ANALYSIS', dataKey: 'location' },
      { layoutType: 'A27_LAND_USE_PLAN', category: 'body', title: '토지 정보 및 공법 규제', kicker: 'LAND & ZONING', dataKey: 'land' },
      { layoutType: 'A24_RENTROLL_STACKING', category: 'body', title: '층별 임대차 현황', kicker: 'RENT ROLL & STACKING', dataKey: 'rentroll' },
      { layoutType: 'A23_YIELD_FORMULA', category: 'body', title: '투자수익률 및 공시지가 분석', kicker: 'YIELD ANALYSIS', dataKey: 'yield' },
      { layoutType: 'A26_BROKER_EXTRAS', category: 'body', title: '인근 시세 비교 분석', kicker: 'MARKET COMPARABLES', dataKey: 'comps', defaultHidden: !hasComps },
      { layoutType: 'A14_GALLERY', category: 'body', title: '현장 사진 갤러리', kicker: 'PROPERTY GALLERY', dataKey: 'gallery' },
      { layoutType: 'A10_CLOSING', category: 'body', title: '문의 및 유의사항', kicker: 'DISCLAIMER & CONTACT', dataKey: 'closing' },
    ];

    const slides: PptxSlide[] = basicImSlides.map((spec, idx) => {
      const initial = defaultsByKey[spec.dataKey] ? { ...defaultsByKey[spec.dataKey] } : {};
      const persistedOv = savedSlideOverrides[spec.dataKey] || {};
      return {
        id: randomUUID(),
        projectId,
        slideIndex: idx + 1,
        layoutType: spec.layoutType,
        category: spec.category,
        title: spec.title,
        kicker: spec.kicker,
        dataKey: spec.dataKey,
        contentUnitIds: [],
        slideOverrides: { ...initial, ...persistedOv },
        initialOverrides: { ...initial },
        hidden: Boolean(spec.defaultHidden),
        createdAt: now,
      };
    });

    const savedThemeOverrides =
      docBody?._studioThemeOverrides && typeof docBody._studioThemeOverrides === 'object'
        ? (docBody._studioThemeOverrides as Record<string, unknown>)
        : {};
    const initialEdition = isEditorialEditionId(savedThemeOverrides.editorialEdition)
      ? savedThemeOverrides.editorialEdition
      : isEditorialEditionId(docBody?.editorialEdition)
        ? docBody.editorialEdition
        : undefined;
    const initialLayoutProfile = normalizeLayoutProfile(
      docBody?.broker_extras?.layout_profile ??
        docBody?.basic_im_layout_profile ??
        docBody?.layout_profile,
    );

    const project: PptxProject = {
      id: projectId,
      dealId: buildingId,
      ...(ownerId ? { ownerId } : {}),
      packageId: `basic-im-${Date.now()}`,
      version: 1,
      title,
      themeId: 'credeal_basic',
      ...(initialEdition ? { editorialEdition: initialEdition } : {}),
      ...(initialLayoutProfile ? { layoutProfile: initialLayoutProfile } : {}),
      visualPreset: docBody?.preset || 'credeal_basic',
      coverStyle: 'institutional_masses',
      layoutStyle: 'classic',
      headerFooter: {
        ...DEFAULT_HEADER_FOOTER,
        companyName: defaultsByKey.cover?.brokerCompany || DEFAULT_HEADER_FOOTER.companyName,
      },
      buildingContext: {
        ...docBody,
        buildingName: cleanBuildingName,
        ssot_summary: docBody?.ssot_summary ?? {},
        heroCard: docBody?.heroCard ?? {},
        financials: docBody?.financials ?? {},
        floor_leases: docBody?.floor_leases ?? docBody?.rentRoll ?? docBody?.rent_roll ?? [],
        manual_comps: docBody?.manual_comps ?? docBody?.broker_extras?.market_comps ?? [],
        broker_extras: docBody?.broker_extras ?? {},
        photos: docBody?.photos_v2 ?? docBody?.photos ?? docBody?.buildingPhotos ?? [],
        enrichment: {
          ...(docBody?.enrichment ?? {}),
          locationPoi: docBody?.enrichment?.locationPoi ?? null,
          landUsePlan: docBody?.enrichment?.landUsePlan ?? null,
          buildingRegister: docBody?.enrichment?.buildingRegister ?? null,
          landPriceHistory: docBody?.enrichment?.landPriceHistory ?? null,
          cadastralMapImage: typeof docBody?.enrichment?.cadastralMapImage === 'object'
            ? docBody?.enrichment?.cadastralMapImage?.base64 ?? null
            : (docBody?.enrichment?.cadastralMapImage ?? null),
          cadastralMapUrl: docBody?.enrichment?.cadastralMapUrl ?? (buildCadastralMapUrl(docBody) || null),
        },
        broker: brokerInfo ?? null,
      },
      targetAudience: 'investor',
      lockVersion: 1,
      stage: 'S00_INIT',
      slides,
      createdAt: now,
      updatedAt: now,
    };

    await this.saveProject(project, { ownerId, skipPublicDocSync: true });
    return project;
  }

  /**
   * 기존 프로젝트가 있더라도 최신 IM 문서(docBody)의 실데이터/빌딩 컨텍스트를 보강하고,
   * 누락된 슬라이드(예: comps)나 빈 초기값을 채워 넣습니다 (사용자 편집값은 보존).
   */
  async enrichProjectFromDocBody(
    project: PptxProject,
    docBody: Record<string, any>,
    buildingName?: string,
    brokerInfo?: Record<string, any>,
    ownerId?: string
  ): Promise<PptxProject> {
    if (!docBody || Object.keys(docBody).length === 0) return project;
    const cleanName = String(buildingName || project.title || 'CRE 빌딩')
      .replace(/기타\s*매각/g, '빌딩 매각')
      .replace(/소재\s*기타/g, '소재 상업용 빌딩')
      .replace(/\s*Basic\s*IM$/i, '')
      .trim();
    project.title = `${cleanName} Basic IM`;
    const defaultsByKey = buildBasicImSlideDefaults(cleanName, docBody, brokerInfo);

    // Ensure comps slide exists if project was created with 9 slides
    const hasCompsSlide = project.slides.some(s => s.dataKey === 'comps' || s.dataKey === 'brokerComps');
    if (!hasCompsSlide && project.themeId === 'credeal_basic') {
      const hasCompsData = Array.isArray(defaultsByKey.comps?.compsRows) && defaultsByKey.comps.compsRows.length > 0;
      const compsSlide: PptxSlide = {
        id: randomUUID(),
        projectId: project.id,
        slideIndex: project.slides.length,
        layoutType: 'A26_BROKER_EXTRAS',
        category: 'body',
        title: '인근 시세 비교 분석',
        kicker: 'MARKET COMPARABLES',
        dataKey: 'comps',
        contentUnitIds: [],
        slideOverrides: { ...(defaultsByKey.comps || {}) },
        initialOverrides: { ...(defaultsByKey.comps || {}) },
        hidden: !hasCompsData,
        createdAt: new Date().toISOString(),
      };
      const closingIdx = project.slides.findIndex(s => s.dataKey === 'closing');
      if (closingIdx >= 0) {
        project.slides.splice(closingIdx, 0, compsSlide);
      } else {
        project.slides.push(compsSlide);
      }
      project.slides.forEach((s, idx) => { s.slideIndex = idx + 1; });
    }

    for (const slide of project.slides) {
      const key = slide.dataKey || '';
      const def = defaultsByKey[key];
      if (slide.title) {
        slide.title = slide.title.replace(/기타\s*매각/g, '빌딩 매각').replace(/소재\s*기타/g, '소재 상업용 빌딩');
      }
      if (def) {
        const oldInitial = (slide.initialOverrides || {}) as Record<string, unknown>;
        const hasOldInitial = Object.keys(oldInitial).length > 0;
        slide.initialOverrides = { ...def };
        const cleanedExisting: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(slide.slideOverrides || {})) {
          if (v !== undefined && v !== null && v !== '') {
            if (hasOldInitial && k in oldInitial && JSON.stringify(oldInitial[k]) === JSON.stringify(v)) {
              // 사용자가 수정하지 않은 구버전 초기 추출값은 최신 def 값으로 자동 갱신되도록 건너뜀
              continue;
            }
            cleanedExisting[k] = typeof v === 'string'
              ? v
                  .replace(/기타\s*매각/g, '빌딩 매각')
                  .replace(/소재\s*기타/g, '소재 상업용 빌딩')
                  .replace(/([가-힣A-Za-z0-9]+역)\s+([가-힣0-9]+(?:선|라인))역/g, '$1($2)')
                  .replace(/(\d[\d,]*)\.(\d{2})\d+(\s*㎡)/g, '$1.$2$3')
              : v;
          }
        }
        slide.slideOverrides = {
          ...def,
          ...cleanedExisting,
        };
      }
    }

    const syncedLayoutProfile = normalizeLayoutProfile(
      docBody?.broker_extras?.layout_profile ??
        docBody?.basic_im_layout_profile ??
        docBody?.layout_profile,
    );
    if (!project.layoutProfile && syncedLayoutProfile) {
      project.layoutProfile = syncedLayoutProfile;
    }

    project.buildingContext = {
      ...(project.buildingContext ?? {}),
      ...docBody,
      buildingName: cleanName,
      ssot_summary: docBody?.ssot_summary ?? project.buildingContext?.ssot_summary ?? {},
      heroCard: docBody?.heroCard ?? project.buildingContext?.heroCard ?? {},
      financials: docBody?.financials ?? project.buildingContext?.financials ?? {},
      floor_leases: docBody?.floor_leases ?? docBody?.rentRoll ?? docBody?.rent_roll ?? project.buildingContext?.floor_leases ?? [],
      manual_comps: docBody?.manual_comps ?? docBody?.broker_extras?.market_comps ?? project.buildingContext?.manual_comps ?? [],
      broker_extras: {
        ...(project.buildingContext?.broker_extras && typeof project.buildingContext.broker_extras === 'object'
          ? project.buildingContext.broker_extras
          : {}),
        ...(docBody?.broker_extras && typeof docBody.broker_extras === 'object'
          ? docBody.broker_extras
          : {}),
        ...(project.layoutProfile ? { layout_profile: project.layoutProfile } : {}),
      },
      photos: docBody?.photos_v2 ?? docBody?.photos ?? docBody?.buildingPhotos ?? project.buildingContext?.photos ?? [],
      enrichment: {
        ...(project.buildingContext?.enrichment ?? {}),
        ...(docBody?.enrichment ?? {}),
        locationPoi: docBody?.enrichment?.locationPoi ?? project.buildingContext?.enrichment?.locationPoi ?? null,
        landUsePlan: docBody?.enrichment?.landUsePlan ?? project.buildingContext?.enrichment?.landUsePlan ?? null,
        landUseRegulations: docBody?.enrichment?.landUseRegulations ?? project.buildingContext?.enrichment?.landUseRegulations ?? null,
        landmarkPool: docBody?.enrichment?.landmarkPool ?? project.buildingContext?.enrichment?.landmarkPool ?? null,
        buildingRegister: docBody?.enrichment?.buildingRegister ?? project.buildingContext?.enrichment?.buildingRegister ?? null,
        landPriceHistory: docBody?.enrichment?.landPriceHistory ?? project.buildingContext?.enrichment?.landPriceHistory ?? null,
        cadastralMapImage: typeof docBody?.enrichment?.cadastralMapImage === 'object'
          ? docBody?.enrichment?.cadastralMapImage?.base64 ?? null
          : (docBody?.enrichment?.cadastralMapImage ?? project.buildingContext?.enrichment?.cadastralMapImage ?? null),
        cadastralMapUrl:
          docBody?.enrichment?.cadastralMapUrl ??
          project.buildingContext?.enrichment?.cadastralMapUrl ??
          (buildCadastralMapUrl(docBody) || null),
      },
      broker: brokerInfo ?? project.buildingContext?.broker ?? null,
    };

    if (!project.headerFooter) {
      project.headerFooter = {
        ...DEFAULT_HEADER_FOOTER,
        companyName: defaultsByKey.cover?.brokerCompany || DEFAULT_HEADER_FOOTER.companyName,
      };
    }

    await this.saveProject(project, { ownerId, skipPublicDocSync: true });
    return project;
  }

  async getProject(projectId: string): Promise<PptxProject> {
    const memoryProject = this.projects.get(projectId);
    if (!isDbBackedStudioRuntime() && memoryProject) {
      return memoryProject;
    }
    if (this.inFlightWrites.has(projectId) && memoryProject) {
      return memoryProject;
    }

    try {
      const supabase = createServiceClient();
      const { data } = await supabase
        .from('document_objects')
        .select('body')
        .eq('id', projectId)
        .in('document_type', ['snapshot', 'owner_prep_memo', 'building_snapshot_draft', 'im_lite_draft', 'mobile_im'])
        .maybeSingle();

      if (data?.body && Array.isArray((data.body as any)?.slides)) {
        const dbProject = data.body as unknown as PptxProject;
        if (
          this.inFlightWrites.has(projectId) &&
          memoryProject &&
          (memoryProject.lockVersion ?? 0) > (dbProject.lockVersion ?? 0)
        ) {
          return memoryProject;
        }
        if (allowStudioMemoryFallback()) {
          if (memoryProject) {
            Object.assign(memoryProject, dbProject);
            return memoryProject;
          }
          this.projects.set(projectId, dbProject);
        }
        return dbProject;
      }
    } catch {
      if (allowStudioMemoryFallback() && memoryProject) {
        return memoryProject;
      }
    }

    if (allowStudioMemoryFallback() && memoryProject) {
      return memoryProject;
    }
    throw new Error(`PPTX_PROJECT_NOT_FOUND: Project ${projectId} does not exist`);
  }

  async findProjectByDealId(dealId: string, ownerId?: string): Promise<PptxProject | undefined> {
    const findInMemory = (): PptxProject | undefined => {
      for (const project of this.projects.values()) {
        if (
          project.dealId === dealId &&
          (!ownerId || !project.ownerId || project.ownerId === ownerId)
        ) {
          return project;
        }
      }
      return undefined;
    };

    if (!isDbBackedStudioRuntime()) {
      const mem = findInMemory();
      if (mem) return mem;
    }

    try {
      const supabase = createServiceClient();
      if (isStudioUuid(dealId)) {
        const { data: rows } = await supabase
          .from('document_objects')
          .select('body, owner_id')
          .eq('building_id', dealId)
          .in('document_type', ['snapshot', 'owner_prep_memo', 'building_snapshot_draft', 'im_lite_draft', 'mobile_im'])
          .order('created_at', { ascending: false })
          .limit(10);

        const match = (rows || []).find(
          r =>
            r?.body &&
            Array.isArray((r.body as any).slides) &&
            (!ownerId || !(r as any).owner_id || String((r as any).owner_id) === ownerId)
        );
        if (match?.body) {
          const proj = match.body as unknown as PptxProject;
          if (ownerId && !proj.ownerId) proj.ownerId = ownerId;
          if (allowStudioMemoryFallback()) {
            const existingMem = this.projects.get(proj.id);
            if (existingMem) {
              Object.assign(existingMem, proj);
              return existingMem;
            }
            this.projects.set(proj.id, proj);
          }
          return proj;
        }
      }
      try {
        const wsItem = await getWorkspaceItemByAnyId(supabase, dealId, 'im', ownerId);
        const snapProj = wsItem?.draftPayload?.studioProjectSnapshot as PptxProject | undefined;
        if (snapProj && Array.isArray(snapProj.slides) && snapProj.id) {
          const restored: PptxProject = {
            ...snapProj,
            dealId: snapProj.dealId || dealId,
            ownerId: snapProj.ownerId || wsItem?.ownerId || ownerId,
          };
          if (allowStudioMemoryFallback()) {
            const existingMem = this.projects.get(restored.id);
            if (existingMem) {
              Object.assign(existingMem, restored);
              return existingMem;
            }
            this.projects.set(restored.id, restored);
          }
          return restored;
        }
      } catch {
        // Ignore workspace_items lookup fallback error
      }
    } catch {
      // Ignore DB client fallback error in offline mode
    }

    if (allowStudioMemoryFallback()) {
      return findInMemory();
    }
    return undefined;
  }

  async updateProjectTheme(
    projectId: string,
    themePatch: {
      themeId?: string;
      editorialEdition?: EditorialEditionId;
      layoutProfile?: 'v2.0' | 'v2.5';
      visualPreset?: string;
      brandAccent?: string;
      coverStyle?: PptxProject['coverStyle'];
      layoutStyle?: PptxProject['layoutStyle'];
      headerFooter?: Partial<HeaderFooterConfig>;
    },
    expectedLockVersion?: number,
    ownerId?: string,
    saveOpts?: { skipPublicDocSync?: boolean }
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Concurrent edit detected on project ${projectId} (expected ${expectedLockVersion}, actual ${project.lockVersion})`
      );
    }

    if (themePatch.themeId !== undefined) project.themeId = themePatch.themeId;
    if (themePatch.editorialEdition !== undefined && isEditorialEditionId(themePatch.editorialEdition)) {
      project.editorialEdition = themePatch.editorialEdition;
    }
    if (themePatch.layoutProfile === 'v2.0' || themePatch.layoutProfile === 'v2.5') {
      project.layoutProfile = themePatch.layoutProfile;
      project.buildingContext = {
        ...(project.buildingContext ?? {}),
        broker_extras: {
          ...((project.buildingContext?.broker_extras &&
            typeof project.buildingContext.broker_extras === 'object')
            ? project.buildingContext.broker_extras
            : {}),
          layout_profile: themePatch.layoutProfile,
        },
      };
    }
    if (themePatch.visualPreset !== undefined) project.visualPreset = themePatch.visualPreset;
    if (themePatch.brandAccent !== undefined) project.brandAccent = themePatch.brandAccent;
    if (themePatch.coverStyle !== undefined) project.coverStyle = themePatch.coverStyle;
    if (themePatch.layoutStyle !== undefined) project.layoutStyle = themePatch.layoutStyle;
    if (themePatch.headerFooter !== undefined) {
      project.headerFooter = {
        ...(project.headerFooter ?? DEFAULT_HEADER_FOOTER),
        ...themePatch.headerFooter,
      };
    }

    project.lockVersion += 1;
    project.version += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, {
        ownerId,
        expectedLockVersion,
        skipPublicDocSync: saveOpts?.skipPublicDocSync,
      });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async resetSlideOverrides(
    projectId: string,
    slideId: string,
    expectedLockVersion?: number,
    ownerId?: string
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Concurrent edit detected on project ${projectId} (expected ${expectedLockVersion}, actual ${project.lockVersion})`
      );
    }

    const slide = project.slides.find((s) => s.id === slideId);
    if (!slide) {
      throw new Error(`SLIDE_NOT_FOUND: Slide ${slideId} does not exist`);
    }

    slide.slideOverrides = slide.initialOverrides ? { ...slide.initialOverrides } : {};
    project.lockVersion += 1;
    project.version += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, { ownerId, expectedLockVersion });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async updateSlideLayout(
    projectId: string,
    slideIndex: number,
    layoutType: string,
    expectedLockVersion?: number,
    ownerId?: string
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Concurrent edit detected on project ${projectId} (expected ${expectedLockVersion}, actual ${project.lockVersion})`
      );
    }

    const slide = project.slides.find((s) => s.slideIndex === slideIndex);
    if (!slide) {
      throw new Error(`SLIDE_NOT_FOUND: Slide at index ${slideIndex} does not exist`);
    }

    slide.layoutType = layoutType;
    project.lockVersion += 1;
    project.version += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, { ownerId, expectedLockVersion });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async reorderSlides(
    projectId: string,
    orderedSlideIds: string[],
    expectedLockVersion?: number,
    ownerId?: string
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Concurrent edit detected on project ${projectId} (expected ${expectedLockVersion}, actual ${project.lockVersion})`
      );
    }

    const slideMap = new Map(project.slides.map((s) => [s.id, s]));
    const reordered: PptxSlide[] = [];

    for (const id of orderedSlideIds) {
      const slide = slideMap.get(id);
      if (slide) {
        reordered.push(slide);
        slideMap.delete(id);
      }
    }

    for (const remaining of slideMap.values()) {
      reordered.push(remaining);
    }

    reordered.forEach((slide, idx) => {
      slide.slideIndex = idx + 1;
    });

    project.slides = reordered;
    project.lockVersion += 1;
    project.version += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, { ownerId, expectedLockVersion });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async toggleSlideVisibility(
    projectId: string,
    slideId: string,
    hidden?: boolean,
    expectedLockVersion?: number,
    ownerId?: string
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Concurrent edit detected on project ${projectId} (expected ${expectedLockVersion}, actual ${project.lockVersion})`
      );
    }

    const slide = project.slides.find((s) => s.id === slideId);
    if (!slide) {
      throw new Error(`SLIDE_NOT_FOUND: Slide ${slideId} does not exist`);
    }

    // Protect cover and closing slides from being hidden
    if (slide.dataKey === 'cover' || slide.dataKey === 'closing') {
      slide.hidden = false;
    } else {
      slide.hidden = hidden !== undefined ? hidden : !slide.hidden;
    }

    project.lockVersion += 1;
    project.version += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, { ownerId, expectedLockVersion });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async patchSlideOverrides(
    projectId: string,
    slideId: string,
    overrides: Record<string, unknown>,
    expectedLockVersion?: number,
    ownerId?: string
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Concurrent edit detected on project ${projectId} (expected ${expectedLockVersion}, actual ${project.lockVersion})`
      );
    }

    const slide = project.slides.find((s) => s.id === slideId);
    if (!slide) {
      throw new Error(`SLIDE_NOT_FOUND: Slide ${slideId} does not exist`);
    }

    slide.slideOverrides = {
      ...slide.slideOverrides,
      ...overrides,
    };

    if (typeof overrides.title === 'string') {
      slide.title = overrides.title;
    }
    if (typeof overrides.kicker === 'string') {
      slide.kicker = overrides.kicker;
    }
    if (typeof overrides.layoutType === 'string') {
      slide.layoutType = overrides.layoutType;
    }
    if (typeof overrides.hidden === 'boolean' && slide.dataKey !== 'cover' && slide.dataKey !== 'closing') {
      slide.hidden = overrides.hidden;
    }

    project.lockVersion += 1;
    project.version += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, { ownerId, expectedLockVersion });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async advanceStage(
    projectId: string,
    nextStage: StudioStage,
    expectedLockVersion?: number,
    ownerId?: string
  ): Promise<PptxProject> {
    const project = await this.getProject(projectId);

    if (expectedLockVersion !== undefined && project.lockVersion !== expectedLockVersion) {
      throw new Error(
        `STALE_LOCK_ERROR: Lock mismatch advancing stage on project ${projectId}`
      );
    }

    project.stage = nextStage;
    project.lockVersion += 1;
    project.updatedAt = new Date().toISOString();

    this.inFlightWrites.add(project.id);
    try {
      await this.saveProject(project, { ownerId, expectedLockVersion });
    } finally {
      this.inFlightWrites.delete(project.id);
    }
    return project;
  }

  async saveProject(
    project: PptxProject,
    ownerIdOrOptions?: string | SaveProjectOptions,
    maybeOptions?: SaveProjectOptions
  ): Promise<void> {
    const opts: SaveProjectOptions =
      typeof ownerIdOrOptions === 'string'
        ? { ...(maybeOptions || {}), ownerId: ownerIdOrOptions }
        : ownerIdOrOptions ?? maybeOptions ?? {};
    const expectedLock = opts.expectedLockVersion ?? opts.lockVersion;
    const expectedUpdatedAt = opts.expectedUpdatedAt;

    const existingMem = this.projects.get(project.id);
    if (existingMem && existingMem !== project) {
      if (expectedLock !== undefined && existingMem.lockVersion !== expectedLock) {
        throw new Error(
          `STALE_LOCK_ERROR: Concurrent edit detected on project ${project.id} (expected ${expectedLock}, actual ${existingMem.lockVersion})`
        );
      }
      if (expectedUpdatedAt !== undefined && existingMem.updatedAt !== expectedUpdatedAt) {
        throw new Error(
          `STALE_LOCK_ERROR: Concurrent edit detected on project ${project.id} (expected updatedAt ${expectedUpdatedAt}, actual ${existingMem.updatedAt})`
        );
      }
    }

    if (isDbBackedStudioRuntime() && (expectedLock !== undefined || expectedUpdatedAt !== undefined)) {
      let supabaseForOcc: ReturnType<typeof createServiceClient> | null = null;
      try {
        supabaseForOcc = createServiceClient();
      } catch {
        supabaseForOcc = null;
      }
      if (supabaseForOcc) {
        const { data: currentDoc } = await supabaseForOcc
          .from('document_objects')
          .select('body, updated_at')
          .eq('id', project.id)
          .maybeSingle();

        if (currentDoc?.body && typeof currentDoc.body === 'object') {
          const dbLock = Number((currentDoc.body as any).lockVersion ?? 0);
          const dbBodyUpdatedAt =
            typeof (currentDoc.body as any).updatedAt === 'string'
              ? (currentDoc.body as any).updatedAt
              : undefined;
          const dbRowUpdatedAt =
            typeof (currentDoc as any).updated_at === 'string'
              ? (currentDoc as any).updated_at
              : undefined;

          if (expectedLock !== undefined && dbLock > 0 && dbLock !== expectedLock) {
            throw new Error(
              `STALE_LOCK_ERROR: Concurrent edit detected on project ${project.id} (expected ${expectedLock}, actual ${dbLock})`
            );
          }
          if (
            expectedUpdatedAt !== undefined &&
            ((dbBodyUpdatedAt &&
              dbBodyUpdatedAt !== expectedUpdatedAt &&
              dbRowUpdatedAt !== expectedUpdatedAt) ||
              (!dbBodyUpdatedAt && dbRowUpdatedAt && dbRowUpdatedAt !== expectedUpdatedAt))
          ) {
            throw new Error(
              `STALE_LOCK_ERROR: Concurrent edit detected on project ${project.id} (expected updatedAt ${expectedUpdatedAt}, actual ${dbBodyUpdatedAt || dbRowUpdatedAt})`
            );
          }
        }
      }
    }

    project.updatedAt = new Date().toISOString();
    const effectiveOwnerId = opts.ownerId || project.ownerId;
    if (effectiveOwnerId) {
      project.ownerId = effectiveOwnerId;
    }
    if (allowStudioMemoryFallback()) {
      this.projects.set(project.id, project);
    } else {
      this.projects.delete(project.id);
    }
    try {
      const supabase = createServiceClient();
      const { error } = await supabase.from('document_objects').upsert({
        id: project.id,
        building_id: isStudioUuid(project.dealId) ? project.dealId : null,
        ...(effectiveOwnerId && isStudioUuid(effectiveOwnerId)
          ? { owner_id: effectiveOwnerId }
          : {}),
        document_type: 'snapshot',
        source_type: 'manual',
        title: project.title,
        body: stripHeavyBase64ForDb(project) as any,
        status: 'draft',
        visibility: 'internal_only',
      });
      if (error) {
        console.warn('[studio-service] saveProject upsert to DB failed, maintaining in-memory project:', error.message);
      }

      const studioOverridesByKey: Record<string, Record<string, unknown>> = {};
      const studioSlideTitlesByKey: Record<string, { title?: string; kicker?: string; layoutType?: string }> = {};
      const studioHiddenDataKeys: string[] = [];
      const studioSlideOrder: string[] = [];
      for (const sl of project.slides || []) {
        if (sl.dataKey) {
          studioSlideOrder.push(sl.dataKey);
          studioSlideTitlesByKey[sl.dataKey] = {
            ...(sl.title ? { title: sl.title } : {}),
            ...(sl.kicker ? { kicker: sl.kicker } : {}),
            ...(sl.layoutType ? { layoutType: sl.layoutType } : {}),
          };
          if (sl.hidden) {
            studioHiddenDataKeys.push(sl.dataKey);
          }
        }
        if (sl.dataKey && sl.slideOverrides && Object.keys(sl.slideOverrides).length > 0) {
          studioOverridesByKey[sl.dataKey] = { ...sl.slideOverrides };
        }
      }
      const syncedThemeOverrides: Record<string, unknown> = {
        ...(project.editorialEdition ? { editorialEdition: project.editorialEdition } : {}),
        ...(project.visualPreset ? { visualPreset: project.visualPreset } : {}),
        ...(project.brandAccent ? { brandAccent: project.brandAccent } : {}),
        ...(project.coverStyle ? { coverStyle: project.coverStyle } : {}),
        ...(project.layoutStyle ? { layoutStyle: project.layoutStyle } : {}),
      };
      const coverOv = studioOverridesByKey.cover || {};
      const overviewOv = studioOverridesByKey.overview || {};
      const rrOv = studioOverridesByKey.rentroll || studioOverridesByKey.rentRoll || {};
      const syncedTitle = String(
        coverOv.title ||
          overviewOv.buildingName ||
          project.title?.replace(/\s*Basic\s*IM$/i, '') ||
          project.buildingContext?.buildingName ||
          '매물 IM'
      ).trim();
      const syncedAddress = String(
        coverOv.address ||
          overviewOv.address ||
          project.buildingContext?.ssot_summary?.address ||
          ''
      ).trim();

      // Wave 14B (ChatGPT R9 T2-03): Passive Studio open/enrich (`skipPublicDocSync: true`) and
      // already-published/approved `mobile_im` rows must NEVER be silently mutated by opening Studio or exporting.
      if (!opts.skipPublicDocSync && isStudioUuid(project.dealId)) {
        try {
          const { data: latestMobileIm } = await supabase
            .from('document_objects')
            .select('id, title, body, owner_id, broker_id, status')
            .eq('building_id', project.dealId)
            .eq('document_type', 'mobile_im')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          const isAlreadyPublishedMobileIm =
            latestMobileIm?.status === 'published' || latestMobileIm?.status === 'approved';
          const canSyncMobileIm =
            latestMobileIm &&
            !isAlreadyPublishedMobileIm &&
            (!effectiveOwnerId ||
              !latestMobileIm.owner_id ||
              String(latestMobileIm.owner_id) === effectiveOwnerId ||
              String(latestMobileIm.broker_id || '') === effectiveOwnerId);

          if (canSyncMobileIm) {
            const prevBody =
              latestMobileIm.body && typeof latestMobileIm.body === 'object'
                ? (latestMobileIm.body as Record<string, unknown>)
                : {};
            const prevSsot =
              prevBody.ssot_summary && typeof prevBody.ssot_summary === 'object'
                ? (prevBody.ssot_summary as Record<string, unknown>)
                : {};
            const nextMobileBody: Record<string, unknown> = {
              ...prevBody,
              ...(syncedTitle ? { title: syncedTitle } : {}),
              ...(syncedAddress
                ? {
                    address: syncedAddress,
                    resolved_address: syncedAddress,
                    ssot_summary: {
                      ...prevSsot,
                      address: syncedAddress,
                    },
                  }
                : {}),
              ...(Array.isArray(rrOv.tenantData) && rrOv.tenantData.length > 0
                ? { rentRoll: rrOv.tenantData, floor_leases: rrOv.tenantData }
                : {}),
              ...(Object.keys(syncedThemeOverrides).length > 0
                ? { _studioThemeOverrides: syncedThemeOverrides }
                : {}),
              ...(project.editorialEdition ? { editorialEdition: project.editorialEdition } : {}),
              ...(project.layoutProfile
                ? {
                    broker_extras: {
                      ...((prevBody.broker_extras && typeof prevBody.broker_extras === 'object')
                        ? (prevBody.broker_extras as Record<string, unknown>)
                        : {}),
                      layout_profile: project.layoutProfile,
                    },
                  }
                : {}),
              _studioSlideTitles: studioSlideTitlesByKey,
              _studioSlideOverrides: stripHeavyBase64ForDb(studioOverridesByKey),
              _studioHiddenDataKeys: studioHiddenDataKeys,
              _studioSlideOrder: studioSlideOrder,
              ...(project.headerFooter ? { _studioHeaderFooter: project.headerFooter } : {}),
            };
            await supabase
              .from('document_objects')
              .update({
                ...(syncedTitle ? { title: syncedTitle } : {}),
                body: stripHeavyBase64ForDb(nextMobileBody) as any,
              })
              .eq('id', latestMobileIm.id);
          }
        } catch (mobErr: any) {
          console.warn('[studio-service] mobile_im document_objects sync skipped:', mobErr?.message || mobErr);
        }
      }

      if (!opts.skipPublicDocSync && effectiveOwnerId && isStudioUuid(effectiveOwnerId) && project.dealId) {
        try {
          const existingWs = await getWorkspaceItemByAnyId(
            supabase,
            project.dealId,
            'im',
            effectiveOwnerId
          ).catch(() => null);

          const wsSyncedTitle = String(
            coverOv.title ||
              overviewOv.buildingName ||
              project.title?.replace(/\s*Basic\s*IM$/i, '') ||
              existingWs?.title ||
              '매물 IM'
          ).trim();
          const wsSyncedAddress = String(
            coverOv.address ||
              overviewOv.address ||
              existingWs?.address ||
              project.buildingContext?.ssot_summary?.address ||
              ''
          ).trim();

          const baseDraft =
            existingWs?.draftPayload && typeof existingWs.draftPayload === 'object'
              ? existingWs.draftPayload
              : (stripHeavyBase64ForDb(project.buildingContext || {}) as Record<string, unknown>);
          const nextDraftPayload: Record<string, unknown> = {
            ...baseDraft,
            title: wsSyncedTitle,
            ...(wsSyncedAddress ? { address: wsSyncedAddress } : {}),
            ...(Array.isArray(rrOv.tenantData) && rrOv.tenantData.length > 0
              ? { rentRoll: rrOv.tenantData, floor_leases: rrOv.tenantData }
              : {}),
            studioOverrides: stripHeavyBase64ForDb(studioOverridesByKey),
            studioProjectSnapshot: stripHeavyBase64ForDb({
              id: project.id,
              dealId: project.dealId,
              ownerId: effectiveOwnerId,
              packageId: project.packageId,
              version: project.version,
              title: project.title,
              themeId: project.themeId,
              editorialEdition: project.editorialEdition,
              layoutProfile: project.layoutProfile,
              visualPreset: project.visualPreset,
              brandAccent: project.brandAccent,
              coverStyle: project.coverStyle,
              layoutStyle: project.layoutStyle,
              headerFooter: project.headerFooter,
              targetAudience: project.targetAudience,
              lockVersion: project.lockVersion,
              stage: project.stage,
              slides: project.slides,
              createdAt: project.createdAt,
              updatedAt: project.updatedAt,
            }),
          };

          await upsertWorkspaceItem(supabase, {
            id: existingWs?.id,
            legacyId: !isStudioUuid(project.dealId) ? project.dealId : existingWs?.legacyId ?? null,
            buildingId: isStudioUuid(project.dealId) ? project.dealId : existingWs?.buildingId ?? null,
            ownerId: effectiveOwnerId,
            kind: 'im',
            status: existingWs?.status ?? 'draft',
            title: wsSyncedTitle,
            address: wsSyncedAddress,
            priceBand: existingWs?.priceBand ?? null,
            draftPayload: nextDraftPayload,
            publishedSnapshot: existingWs ? existingWs.publishedSnapshot : null,
          });
        } catch (wsErr: any) {
          console.warn('[studio-service] workspace_items sync skipped:', wsErr?.message || wsErr);
        }
      }
    } catch (err: any) {
      console.warn('[studio-service] saveProject DB client failed, maintaining in-memory project:', err?.message || err);
    }
  }
}

export const studioService = new PptxStudioService();
