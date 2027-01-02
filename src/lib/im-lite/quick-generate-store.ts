import type { BasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { extractPureBuildingFacts, extractValuationFacts } from '@/domain/building/im-core/facts';
import { m2ToPyeong, pyeongToM2, SQM_RATIO } from '@/domain/building/im-core/facts/area';
import { isRealProductionRuntime } from '@/lib/env';
import { TEST_PARCEL_FIXTURES } from '@/lib/im-lite/test-parcel-fixtures';
import {
  computeCard4Hash,
  generateAiOgHeadline,
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardPosture,
} from '@/lib/deal-card/card4-schema';
import { formatPriceRange } from '@/lib/deal-card/price-band';
import { summarizeParcels } from '@/domain/building/mobile-im/parcel-input';
import type { RentRollMeta } from '@/domain/building/mobile-im/rentroll-meta';

export interface QuickImRentRollRow {
  floor: string;
  unit?: string;
  use: string;
  tenantName?: string;
  areaSqm?: number;
  exclusiveAreaSqm?: number;
  areaSqmIsProxy?: boolean;
  contractGroup?: string;
  legalBasis?: string;
  firstContractDate?: string;
  depositManwon: number;
  monthlyRentManwon: number;
  maintenanceManwon?: number;
  depositInputState?: 'entered' | 'missing';
  monthlyRentInputState?: 'entered' | 'missing';
  rentFreeMonths?: number;
  leaseExpiry?: string;
  note?: string;
  status: 'occupied' | 'vacant' | 'owner' | 'jeonse' | 'unconfirmed' | 'free' | 'merged_contract';
}

export interface SeedSpec {
  buildingId: string;
  documentId: string;
  address: string;
  buildingName: string;
  region: string;
  use: string;
  priceBand: string;
  askingPriceManwon: number;
  noiManwon?: number;
  noiKrw?: number;
  approvedAt?: string;
  posture: string;
  points: [string, string, string];
  gfaSqm: number;
  landAreaSqm: number;
  zoning: string;
  completionDate: string;
  floorsAbove: number;
  floorsBelow: number;
  bcrPct?: number;
  farPct?: number;
  parkingSpaces?: number;
  elevators?: number;
  pnu?: string;
  lat?: number;
  lng?: number;
  coordinates?: { lat: number; lng: number };
  officialLandPriceWonSqm?: number;
  officialLandPricePerSqm?: number;
  parcels?: any[];
  closingLine?: string;
  isSynthesized?: boolean;
  updatedAt?: string;
  mainPurpose?: string;
  structure?: string;
  ledgerApplied?: boolean;
  ledgerConflictCandidate?: Record<string, unknown> | null;
  handoverNote?: string;
  photos?: Array<Record<string, any>>;
  rentRoll: QuickImRentRollRow[];
}

export interface StoredQuickImRecord {
  buildingId: string;
  documentId: string;
  ownerId?: string;
  address: string;
  buildingName: string;
  askingPriceManwon: number;
  noiManwon?: number;
  noiKrw?: number;
  approvedAt?: string;
  posture: string;
  pnu?: string;
  lat?: number;
  lng?: number;
  coordinates?: { lat: number; lng: number };
  officialLandPriceWonSqm?: number;
  officialLandPricePerSqm?: number;
  parcels?: any[];
  closingLine?: string;
  floorsAbove?: number;
  floorsBelow?: number;
  card4: Card4Data;
  basicImDoc: BasicImDocument;
  rentRoll: QuickImRentRollRow[];
  rentRollMeta?: RentRollMeta;
  expectedRentRollMeta?: RentRollMeta;
  specs?: {
    gfaSqm?: number;
    landAreaSqm?: number;
    zoning?: string;
    completionDate?: string;
    handoverNote?: string;
    floorsAbove?: number;
    floorsBelow?: number;
    bcrPct?: number;
    farPct?: number;
    parkingSpaces?: number;
    elevators?: number;
    officialLandPriceWonSqm?: number;
    officialLandPricePerSqm?: number;
    parcels?: any[];
    closingLine?: string;
    mainPurpose?: string;
  };
  brokerProfile?: {
    displayName?: string;
    representativeName?: string;
    company?: string;
    phone?: string;
    officeAddress?: string;
    registrationNo?: string;
    licenseNo?: string;
    tagline?: string;
    slug?: string;
    photoUrl?: string;
    specialtyRegions?: string[];
    specialtyAssets?: string[];
    bio?: string | null;
  };
  docBody?: Record<string, any>;
  fullDocBody?: Record<string, any>;
  isRevoked?: boolean;
  preservePublishedSnapshot?: boolean;
  revokedTokens?: string[];
  correctionNotice?: {
    message: string;
    updatedAt: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredInboxState {
  revokedBuildings: Record<
    string,
    { revoked: boolean; revokedAt: string; shareToken?: string }
  >;
  correctionNotices: Record<
    string,
    { message: string; updatedAt: string }
  >;
  gateDecisions: Record<
    string,
    { status: 'approved' | 'rejected'; shareToken: string; updatedAt: string; buildingId?: string }
  >;
  callNotes: Record<
    string,
    Array<{ id: string; description: string; timestamp: string }>
  >;
  customClients: Array<{
    id: string;
    ownerId?: string;
    clientName: string;
    clientGrade: 'VIP' | '일반' | '잠재';
    clientPhone: string;
    clientEmail?: string | null;
    transactionalBasis?: 'im_request' | 'property_inquiry' | 'tour_booking' | 'broker_manual' | null;
    budget: string;
    preferredRegion: string;
    buildingId: string;
    buildingTitle: string;
    newsletterSubscribed?: boolean;
    createdAt: string;
  }>;
  deletedDealCardIds?: Record<string, boolean>;
  sentDealCardIds?: Record<string, boolean>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

const buildTestguideApiAssetPath = (folder: string, filename: string): string =>
  `/api/public/testguide-assets/images/${encodeURIComponent(folder)}/${encodeURIComponent(filename)}`;

const KNOWN_TEST_ASSET_PATHS: Record<string, string> = {
  '01_동교동_THEPARK_전면외관.jpg': buildTestguideApiAssetPath('01_동교동_THEPARK', '01_동교동_THEPARK_전면외관.jpg'),
  '02_동교동_THEPARK_1층출입구.jpg': buildTestguideApiAssetPath('01_동교동_THEPARK', '02_동교동_THEPARK_1층출입구.jpg'),
  '03_동교동_THEPARK_내부실내.png': buildTestguideApiAssetPath('01_동교동_THEPARK', '03_동교동_THEPARK_내부실내.png'),
  '04_동교동_THEPARK_루프탑테라스.webp': buildTestguideApiAssetPath('01_동교동_THEPARK', '04_동교동_THEPARK_루프탑테라스.webp'),
  '01_부천_동아빌딩_전면외관.jpg': buildTestguideApiAssetPath('02_부천_동아빌딩', '01_부천_동아빌딩_전면외관.jpg'),
  '02_부천_동아빌딩_1층로비출입구.jpg': buildTestguideApiAssetPath('02_부천_동아빌딩', '02_부천_동아빌딩_1층로비출입구.jpg'),
  '03_부천_동아빌딩_기준층내부실내.png': buildTestguideApiAssetPath('02_부천_동아빌딩', '03_부천_동아빌딩_기준층내부실내.png'),
  '04_부천_동아빌딩_주차장설비.webp': buildTestguideApiAssetPath('02_부천_동아빌딩', '04_부천_동아빌딩_주차장설비.webp'),
  '01_역삼동_여삼빌딩_전면외관.jpg': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '01_역삼동_여삼빌딩_전면외관.jpg'),
  '02_역삼동_여삼빌딩_메인로비.jpg': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '02_역삼동_여삼빌딩_메인로비.jpg'),
  '03_역삼동_여삼빌딩_오피스내부.png': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '03_역삼동_여삼빌딩_오피스내부.png'),
  '04_역삼동_여삼빌딩_지하주차장.webp': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '04_역삼동_여삼빌딩_지하주차장.webp'),
  '01_부천_골든타워_전면외관.jpg': buildTestguideApiAssetPath('02_부천_동아빌딩', '01_부천_동아빌딩_전면외관.jpg'),
  '02_부천_골든타워_1층로비.jpg': buildTestguideApiAssetPath('02_부천_동아빌딩', '02_부천_동아빌딩_1층로비출입구.jpg'),
  '03_부천_골든타워_학원내부.png': buildTestguideApiAssetPath('02_부천_동아빌딩', '03_부천_동아빌딩_기준층내부실내.png'),
  '04_부천_골든타워_주차설비.webp': buildTestguideApiAssetPath('02_부천_동아빌딩', '04_부천_동아빌딩_주차장설비.webp'),
  '01_역삼_제1역삼빌딩_전면외관.jpg': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '01_역삼동_여삼빌딩_전면외관.jpg'),
  '02_역삼_제1역삼빌딩_1층로비.jpg': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '02_역삼동_여삼빌딩_메인로비.jpg'),
  '03_역삼_제1역삼빌딩_기준층오피스.png': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '03_역삼동_여삼빌딩_오피스내부.png'),
  '04_역삼_제1역삼빌딩_기계식주차.webp': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '04_역삼동_여삼빌딩_지하주차장.webp'),
  // Legacy direct Supabase Storage testguide paths -> heal to resilient first-party route
  'testguide/deal1/01_exterior.jpg': buildTestguideApiAssetPath('01_동교동_THEPARK', '01_동교동_THEPARK_전면외관.jpg'),
  'testguide/deal1/02_entrance.jpg': buildTestguideApiAssetPath('01_동교동_THEPARK', '02_동교동_THEPARK_1층출입구.jpg'),
  'testguide/deal1/03_interior.png': buildTestguideApiAssetPath('01_동교동_THEPARK', '03_동교동_THEPARK_내부실내.png'),
  'testguide/deal1/04_rooftop.webp': buildTestguideApiAssetPath('01_동교동_THEPARK', '04_동교동_THEPARK_루프탑테라스.webp'),
  'testguide/deal2/01_exterior.jpg': buildTestguideApiAssetPath('02_부천_동아빌딩', '01_부천_동아빌딩_전면외관.jpg'),
  'testguide/deal2/02_lobby.jpg': buildTestguideApiAssetPath('02_부천_동아빌딩', '02_부천_동아빌딩_1층로비출입구.jpg'),
  'testguide/deal2/03_interior.png': buildTestguideApiAssetPath('02_부천_동아빌딩', '03_부천_동아빌딩_기준층내부실내.png'),
  'testguide/deal2/04_parking.webp': buildTestguideApiAssetPath('02_부천_동아빌딩', '04_부천_동아빌딩_주차장설비.webp'),
  'testguide/deal3/01_exterior.jpg': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '01_역삼동_여삼빌딩_전면외관.jpg'),
  'testguide/deal3/02_lobby.jpg': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '02_역삼동_여삼빌딩_메인로비.jpg'),
  'testguide/deal3/03_interior.png': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '03_역삼동_여삼빌딩_오피스내부.png'),
  'testguide/deal3/04_parking.webp': buildTestguideApiAssetPath('03_역삼동_여삼빌딩', '04_역삼동_여삼빌딩_지하주차장.webp'),
};

function stripDuplicateFileSuffix(filename: string): string {
  return filename.replace(/\s*\(\d+\)(?=\.[^.]+$)/, '').trim();
}

export function isRealUploadedPhotoUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || /testguide\/deal[123]\//.test(trimmed)) return false;
  return /^(https?:\/\/|data:image\/)/i.test(trimmed);
}

export function resolveKnownTestAssetUrl(nameOrUrl?: string | null): string | undefined {
  if (!nameOrUrl || typeof nameOrUrl !== 'string') return undefined;
  const trimmed = nameOrUrl.trim();
  if (KNOWN_TEST_ASSET_PATHS[trimmed]) return KNOWN_TEST_ASSET_PATHS[trimmed];
  const legacyMatch = trimmed.match(/testguide\/deal[123]\/[^?#\s]+/);
  if (legacyMatch && KNOWN_TEST_ASSET_PATHS[legacyMatch[0]]) {
    return KNOWN_TEST_ASSET_PATHS[legacyMatch[0]];
  }
  const rawBase = trimmed.split(/[\\/]/).pop() || '';
  let decodedBase = rawBase;
  try {
    decodedBase = decodeURIComponent(rawBase);
  } catch {
    // ignore malformed URI sequence
  }
  for (const candidate of [
    rawBase,
    stripDuplicateFileSuffix(rawBase),
    decodedBase,
    stripDuplicateFileSuffix(decodedBase),
  ]) {
    if (candidate && KNOWN_TEST_ASSET_PATHS[candidate]) {
      return KNOWN_TEST_ASSET_PATHS[candidate];
    }
  }
  return undefined;
}

function isVitestStoreEnabled(): boolean {
  return Boolean(process.env.VITEST) && process.env.DISABLE_MEMORY_STORE !== '1';
}

declare global {
  // eslint-disable-next-line no-var
  var __CRE_QUICK_IM_STORE__: Map<string, StoredQuickImRecord> | undefined;
}

function parseFloorCountsFromRentRoll(
  rentRoll: Array<{ floor?: string }>,
  explicitAbove?: unknown,
  explicitBelow?: unknown
): { floorsAbove: number; floorsBelow: number } {
  let maxAbove = 0;
  let maxBelow = 0;

  for (const r of rentRoll || []) {
    const rawFloor = String(r?.floor || '').trim();
    if (!rawFloor || /(주차|옥탑|기계식|루프탑|부대|관리)/.test(rawFloor)) continue;
    const segments = rawFloor.split(/[~,\s/]+/).filter(Boolean);
    for (const seg of segments) {
      const s = seg.trim().toUpperCase();
      if (!s) continue;
      const negMatch = s.match(/^-\s*(\d+)/);
      if (negMatch) {
        const n = parseInt(negMatch[1], 10);
        const fl = n >= 100 ? Math.floor(n / 100) : n;
        if (fl > 0 && fl < 20) maxBelow = Math.max(maxBelow, fl);
        continue;
      }
      const bMatch = s.match(/^(?:B|지하)\s*(\d+)?/i);
      if (bMatch && (s.startsWith('B') || s.startsWith('지하'))) {
        const n = bMatch[1] ? parseInt(bMatch[1], 10) : 1;
        const fl = n >= 100 ? Math.floor(n / 100) : n;
        if (fl > 0 && fl < 20) maxBelow = Math.max(maxBelow, fl);
        continue;
      }
      const aboveMatch = s.match(/(\d+)/);
      if (aboveMatch) {
        const n = parseInt(aboveMatch[1], 10);
        const fl = n >= 100 ? Math.floor(n / 100) : n;
        if (fl > 0 && fl < 100) maxAbove = Math.max(maxAbove, fl);
      }
    }
  }

  const numAbove = Number(explicitAbove);
  const numBelow = Number(explicitBelow);
  const floorsAbove = Number.isFinite(numAbove) && numAbove > 0 ? numAbove : maxAbove;
  const floorsBelow =
    Number.isFinite(numBelow) && numBelow > 0
      ? numBelow
      : maxBelow > 0
      ? maxBelow
      : 0;

  return { floorsAbove, floorsBelow };
}

function buildSeedRecord(params: SeedSpec): StoredQuickImRecord {
  const { floorsAbove, floorsBelow } = parseFloorCountsFromRentRoll(
    params.rentRoll,
    params.floorsAbove,
    params.floorsBelow
  );
  const occupiedRows = params.rentRoll.filter((r) => r.status !== 'vacant');
  const incomeGeneratingRows = params.rentRoll.filter(
    (r) => r.status !== 'vacant' && r.status !== 'owner'
  );
  const occupiedFloorsCount = params.rentRoll.length > 0 ? occupiedRows.length : 0;
  const totalDepositManwon = incomeGeneratingRows.reduce(
    (s, r) => s + (Number(r.depositManwon) || 0),
    0
  );
  const totalRentManwon = incomeGeneratingRows.reduce(
    (s, r) => s + (Number(r.monthlyRentManwon) || 0),
    0
  );
  const totalMonthlyMaintManwon = incomeGeneratingRows.reduce(
    (s, r) => s + (Number(r.maintenanceManwon) || 0),
    0
  );
  const vacancyCount = params.rentRoll.filter((r) => r.status === 'vacant').length;
  const vacancyRatePct =
    params.rentRoll.length > 0
      ? Number(((vacancyCount / params.rentRoll.length) * 100).toFixed(1))
      : 0;

  const officialLandPriceWonSqm =
    Number(params.officialLandPriceWonSqm ?? params.officialLandPricePerSqm) || 0;
  const resolvedCoords =
    params.coordinates ||
    (Number.isFinite(Number(params.lat)) &&
    Number.isFinite(Number(params.lng)) &&
    Number(params.lat) !== 0 &&
    Number(params.lng) !== 0
      ? { lat: Number(params.lat), lng: Number(params.lng) }
      : undefined);

  const isSeedId =
    params.buildingId === 'bld-01' ||
    params.buildingId === 'bld-02' ||
    params.buildingId === 'bld-03';
  const resolvedPhotos =
    Array.isArray(params.photos) && params.photos.length > 0
      ? params.photos.filter(
          (p: any) =>
            p &&
            typeof p.url === 'string' &&
            p.url.trim().length > 0 &&
            !p.url.startsWith('blob:')
        )
      : isSeedId
      ? [
          {
            url: '/test-images/01_exterior.jpg',
            caption: `${params.buildingName} 전면 외관`,
            role: 'cover',
            category: 'exterior',
            type: 'exterior',
            isHero: true,
          },
          {
            url: '/test-images/03_entrance.jpg',
            caption: '1층 주출입구 및 전면부',
            role: 'exterior',
            category: 'exterior',
            type: 'exterior',
          },
          {
            url: '/test-images/04_lobby.jpg',
            caption: '내부 로비 및 승강기 홀',
            role: 'interior',
            category: 'interior',
            type: 'interior',
          },
        ]
      : [];

  const rawFacts = {
    id: params.buildingId,
    address: params.address,
    building_name: /(?:제안서|투자설명서|매각\s*제안서|요약서|브리핑|\bIM)$/i.test(String(params.buildingName || '').trim())
      ? ''
      : params.buildingName,
    pnu: params.pnu,
    coordinates: resolvedCoords,
    sale_price_manwon: params.askingPriceManwon,
    deposit_total_manwon: totalDepositManwon,
    monthly_rent_total_manwon: totalRentManwon,
    vacancy_rate_pct: vacancyRatePct,
    gross_floor_area_sqm: params.gfaSqm,
    land_area_sqm: params.landAreaSqm,
    building_coverage_ratio_pct: params.bcrPct,
    floor_area_ratio_pct: params.farPct,
    parking_spaces: params.parkingSpaces,
    elevators: params.elevators,
    zoning: params.zoning,
    official_land_price_won_sqm: officialLandPriceWonSqm,
    completion_date: params.completionDate,
    floors_above: floorsAbove,
    floors_below: floorsBelow,
    main_usage: params.use,
    investment_posture: params.posture,
    points: params.points,
    rent_roll: params.rentRoll,
    photos: resolvedPhotos,
    comps: [],
  };

  const facts = extractPureBuildingFacts(rawFacts);
  const explicitNoiKrw =
    Number(params.noiKrw ?? (params.noiManwon != null ? Number(params.noiManwon) * 10_000 : 0)) || 0;
  if (explicitNoiKrw > 0) {
    facts.valuation = extractValuationFacts(
      facts.transaction.askingPriceKrw,
      facts.rent.depositTotalKrw,
      facts.rent.monthlyRentTotalKrw,
      facts.rent.maintenanceFeeMonthlyKrw,
      facts.transaction.expectedLoanKrw,
      4.5,
      { noiBaseKrw: explicitNoiKrw }
    );
  }
  const basicImDoc = buildBasicImDocument({
    buildingId: params.buildingId,
    documentId: params.documentId,
    versionNo: 1,
    facts,
  });

  const gfaPyung = params.gfaSqm > 0 ? Math.max(1, Math.round(m2ToPyeong(params.gfaSqm))) : 0;
  const landAreaPyung =
    params.landAreaSqm > 0 ? Math.max(1, Math.round(m2ToPyeong(params.landAreaSqm))) : 0;
  const mappedPosture: DealCardPosture =
    params.posture === 'value_add' || params.posture === 'development'
      ? 'value_add'
      : params.posture === 'owner_occupied' || params.posture === 'owner_occupier'
      ? 'owner_occupied'
      : 'income';

  const card4Base: Omit<Card4Data, 'card4_hash'> = {
    headline: generateAiOgHeadline({ posture: mappedPosture, points: params.points }),
    posture: mappedPosture,
    region: params.region,
    use: params.use,
    area: resolveCard4AreaLabel(
      { posture: mappedPosture, gfaPyung, landAreaPyung },
      { gfaPyung, landAreaPyung },
    ),
    gfaPyung,
    landAreaPyung,
    priceBand: params.priceBand,
    points: params.points,
    provenance: { points: ['public', 'broker', 'ai'] },
    card4_version: 1,
  };
  const card4: Card4Data = {
    ...card4Base,
    card4_hash: computeCard4Hash(card4Base),
  };

  const now = new Date().toISOString();
  const totalFloorsCount = Math.max(1, floorsAbove + floorsBelow);
  const perFloorAreaSqm =
    totalFloorsCount > 0 && params.gfaSqm > 0
      ? Math.round((params.gfaSqm / totalFloorsCount) * 10) / 10
      : 0;
  const perFloorAreaPy =
    perFloorAreaSqm > 0 ? Math.round(m2ToPyeong(perFloorAreaSqm) * 10) / 10 : 0;
  const normalizeStoreFloorKey = (rawStr: string): string => {
    const s = String(rawStr || '').trim();
    const uMatch = s.match(/^(B|지하\s*)?(\d{1,2})(\d{2})\s*호?$/i);
    if (uMatch) return `${uMatch[1] ? 'B' : ''}${parseInt(uMatch[2], 10)}F`;
    const bMatch = s.match(/^(?:B|지하)\s*(\d+)/i);
    if (bMatch) return `B${parseInt(bMatch[1], 10)}`;
    const fMatch = s.match(/^(\d+)\s*(?:F|층)?$/i);
    if (fMatch) return `${parseInt(fMatch[1], 10)}F`;
    return s.toUpperCase();
  };
  const floorUnitCounts = new Map<string, number>();
  params.rentRoll.forEach((r, idx) => {
    const isAux = /(주차|옥탑|기계식|루프탑|부대)/.test(
      `${r.floor || ''} ${r.unit || ''} ${r.use || ''}`
    );
    if (isAux) return;
    const fk = normalizeStoreFloorKey(String(r.floor || `${idx + 1}F`));
    floorUnitCounts.set(fk, (floorUnitCounts.get(fk) || 0) + 1);
  });
  const activeFloorCount =
    floorUnitCounts.size >= Math.max(2, floorsAbove)
      ? floorUnitCounts.size
      : Math.max(totalFloorsCount, floorUnitCounts.size || 1);
  const floorBudgetSqm = params.gfaSqm > 0 ? params.gfaSqm / activeFloorCount : perFloorAreaSqm;
  const mappedFloorLeases = params.rentRoll.map((r, idx) => {
    const isVac = r.status === 'vacant';
    const isOwn = r.status === 'owner';
    const explicitAreaSqm = Number(
      r.areaSqm ??
        (r as any).area_sqm ??
        (r as any).area_m2 ??
        r.exclusiveAreaSqm ??
        (r as any).exclusive_area_sqm ??
        0
    );
    const isAuxRow = /(주차|옥탑|기계식|루프탑|부대)/.test(
      `${r.floor || ''} ${r.unit || ''} ${r.use || ''}`
    );
    const fk = normalizeStoreFloorKey(String(r.floor || `${idx + 1}F`));
    const unitsOnFloor = Math.max(1, floorUnitCounts.get(fk) || 1);
    // P01 F-04: 중개인이 층별 면적을 입력하지 않은 경우 총 연면적을 층수로 균등 분할(예: 231.40㎡)하여
    // 가짜 임대면적·면적 기준 공실률(25.0%)을 만들어내지 않는다.
    const areaSqm = explicitAreaSqm > 0 ? explicitAreaSqm : 0;
    const areaPy = areaSqm > 0 ? Math.round(m2ToPyeong(areaSqm) * 10) / 10 : 0;
    const exclusiveAreaSqm =
      Number(r.exclusiveAreaSqm ?? (r as any).exclusive_area_sqm ?? 0) || undefined;
    const rawUse = String(r.use || '').trim();
    const slashParts = rawUse
      .split(/\s*\/\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const splitTenantType =
      slashParts.length >= 2 ? slashParts[0] : rawUse || '근린생활시설';
    const splitTenantName =
      slashParts.length >= 2
        ? slashParts[0] === slashParts[1]
          ? slashParts[0]
          : slashParts.slice(1).join(' / ')
        : undefined;
    const explicitTenantName = String(r.tenantName || (r as any).tenant_name || '').trim();
    const resolvedTenantName = isVac
      ? '공실'
      : isOwn
      ? explicitTenantName || splitTenantName || '자가사용'
      : explicitTenantName || splitTenantName || splitTenantType;
    const resolvedTenantType = isVac ? '공실' : splitTenantType;
    const contractGroupVal =
      String(r.contractGroup || (r as any).contract_group || '').trim() || undefined;
    const isProxyVal = Boolean(r.areaSqmIsProxy ?? (r as any).area_sqm_is_proxy);
    const legalBasisVal = r.legalBasis || (r as any).legal_basis;
    const firstContractVal =
      String(r.firstContractDate || (r as any).first_contract_date || '').trim() || undefined;
    const rfMonths = Number(
      (r as any).rentFreeMonthsPerYear ??
        r.rentFreeMonths ??
        (r as any).rent_free_months ??
        0,
    );
    const isJeonseRow = !isVac && !isOwn && r.status === 'jeonse';
    const isUnconfirmedRow = !isVac && !isOwn && !isJeonseRow && r.status === 'unconfirmed';
    return {
      floor: r.floor || `${idx + 1}F`,
      unit_label:
        r.unit && !/\s*(?:합계|전세|공실|입주\s*가능)$/.test(String(r.unit).trim())
          ? String(r.unit).trim()
          : '',
      tenant_name: resolvedTenantName,
      tenant_type: resolvedTenantType,
      use: resolvedTenantType,
      area_sqm: areaSqm,
      area_m2: areaSqm,
      area_pyeong: areaPy,
      ...(exclusiveAreaSqm ? { exclusive_area_sqm: exclusiveAreaSqm } : {}),
      ...(isProxyVal ? { area_sqm_is_proxy: true } : {}),
      ...(contractGroupVal ? { contract_group: contractGroupVal } : {}),
      ...(legalBasisVal ? { legal_basis: legalBasisVal } : {}),
      ...(firstContractVal ? { first_contract_date: firstContractVal } : {}),
      ...(Number.isFinite(rfMonths) && rfMonths > 0
        ? { rent_free_months: rfMonths, rentFreeMonths: rfMonths }
        : {}),
      deposit_manwon: isUnconfirmedRow ? null : isVac ? 0 : Number(r.depositManwon || 0),
      deposit_krw: isUnconfirmedRow ? null : isVac ? 0 : Number(r.depositManwon || 0) * 10000,
      rent_manwon: isUnconfirmedRow ? null : isVac || isJeonseRow ? 0 : Number(r.monthlyRentManwon || 0),
      rent_krw: isUnconfirmedRow ? null : isVac || isJeonseRow ? 0 : Number(r.monthlyRentManwon || 0) * 10000,
      ...(isUnconfirmedRow
        ? { deposit_input_state: 'missing', monthly_rent_input_state: 'missing' }
        : isJeonseRow
          ? { monthly_rent_input_state: 'entered' }
          : {}),
      mgmt_fee_manwon: isUnconfirmedRow ? null : isVac ? 0 : Number(r.maintenanceManwon || 0),
      lease_state: isVac
        ? '공실'
        : isOwn
        ? '자가사용'
        : r.status === 'jeonse'
        ? '전세'
        : r.status === 'unconfirmed'
        ? '미확인'
        : '임대중',
      status: isVac
        ? 'vacant'
        : isOwn
        ? 'owner'
        : r.status === 'jeonse'
        ? 'jeonse'
        : r.status === 'unconfirmed'
        ? 'unconfirmed'
        : 'occupied',
      is_vacant: isVac,
      lease_end: r.leaseExpiry || '-',
      ...(r.note ? { note: r.note, remark: r.note } : {}),
      source: 'broker',
    };
  });

  const exactEokNum = Math.round((params.askingPriceManwon / 10000) * 100) / 100;
  const exactEokDisplay = `${exactEokNum}억 원`;
  const useExplicitSpecs =
    params.isSynthesized ||
    params.bcrPct !== undefined ||
    params.farPct !== undefined ||
    params.parkingSpaces !== undefined ||
    params.elevators !== undefined;
  const bcrPct = useExplicitSpecs
    ? Number(params.bcrPct || 0)
    : params.landAreaSqm > 0 && perFloorAreaSqm > 0
    ? Math.min(
        59.8,
        Math.max(42.0, Math.round(((perFloorAreaSqm * 0.95) / Math.max(1, params.landAreaSqm)) * 1000) / 10)
      )
    : 0;
  const farPct = useExplicitSpecs
    ? Number(params.farPct || 0)
    : params.landAreaSqm > 0 && params.gfaSqm > 0
    ? Math.max(150.0, Math.round(((params.gfaSqm * 0.84) / Math.max(1, params.landAreaSqm)) * 1000) / 10)
    : 0;
  const parkingSpaces = useExplicitSpecs
    ? Number(params.parkingSpaces ?? 0)
    : params.gfaSqm > 0
    ? Math.max(4, Math.round(params.gfaSqm / 132))
    : 0;
  const elevators = useExplicitSpecs
    ? Number(params.elevators ?? 0)
    : floorsAbove >= 4
    ? 1
    : 0;
  const buildingRegisterSource =
    params.bcrPct || params.farPct ? 'api' : params.isSynthesized ? 'manual' : 'api';
  const parcelSummary = summarizeParcels(params.parcels);
  const resolvedLandCategory = parcelSummary.landCategoryLabel || '대';
  const resolvedAllPnus = Array.from(
    new Set([
      ...(params.pnu && /^\d{19}$/.test(params.pnu) ? [params.pnu] : []),
      ...parcelSummary.pnus,
    ])
  ).filter((p) => /^\d{19}$/.test(p));

  const ssotSummary = {
    address: params.address,
    raw_address: params.address,
    road_address: params.address,
    jibun_address: params.address,
    pnu: params.pnu,
    ...(resolvedAllPnus.length > 0
      ? { pnus: resolvedAllPnus, parcel_count: resolvedAllPnus.length }
      : {}),
    coordinates: resolvedCoords,
    lat: resolvedCoords?.lat ?? params.lat,
    lng: resolvedCoords?.lng ?? params.lng,
    building_name: /(?:제안서|투자설명서|매각\s*제안서|요약서|브리핑|\bIM)$/i.test(String(params.buildingName || '').trim())
      ? ''
      : params.buildingName,
    asset_type: params.use || '근린생활시설',
    area_signal: params.region,
    asking_price_manwon: params.askingPriceManwon,
    monthly_rent_total_manwon: totalRentManwon,
    monthly_rent_total_krw: totalRentManwon * 10000,
    total_deposit_manwon: totalDepositManwon,
    total_deposit_krw: totalDepositManwon * 10000,
    total_monthly_maint_manwon: totalMonthlyMaintManwon,
    maintenance_fee_monthly_krw: totalMonthlyMaintManwon * 10000,
    land_area_sqm: params.landAreaSqm,
    land_area_m2: params.landAreaSqm,
    total_gross_area_sqm: params.gfaSqm,
    total_gross_area_m2: params.gfaSqm,
    size_signal: `연면적 ${params.gfaSqm.toLocaleString()}㎡ (${facts.building.totalGrossAreaPyeong}평)`,
    zoning: params.zoning,
    land_category: resolvedLandCategory,
    jimok: resolvedLandCategory,
    completion_date: params.completionDate,
    floors_above: floorsAbove,
    floors_below: floorsBelow,
    occupied_floors_count: occupiedFloorsCount,
    bcr_pct: bcrPct,
    far_pct: farPct,
    parking_count: parkingSpaces,
    parking_total: parkingSpaces,
    elevator_count: elevators,
    main_usage: params.mainPurpose || params.use || '제1·2종 근린생활시설',
    structure: params.structure || '',
    official_land_price_per_sqm: officialLandPriceWonSqm,
    official_land_price_krw: officialLandPriceWonSqm,
    ...(params.parcels ? { parcels: params.parcels } : {}),
    ...(params.closingLine ? { closing_line: params.closingLine } : {}),
    vacancy_pct: vacancyRatePct,
    vacancy_rate_pct: vacancyRatePct,
    vacancy_signal: (() => {
      const confirmedLeaseRowCount = mappedFloorLeases.filter((fl: any) => {
        const st = String(fl?.status ?? '').trim().toLowerCase();
        const ls = String(fl?.lease_state ?? '').trim();
        if (st === 'unconfirmed' || ls === '미확인') return false;
        return st === 'occupied' || st === 'jeonse' || st === 'owner' || st === 'vacant' || /^(?:임대중|전세|자가|공실)/.test(ls);
      }).length;
      if (mappedFloorLeases.length === 0 || confirmedLeaseRowCount === 0) {
        const isOwnerLocal =
          params.posture === 'owner_occupier' || params.posture === 'owner_occupied';
        if (isOwnerLocal && /명도/.test(String(params.handoverNote || ''))) {
          return '전층 명도 예정 · 임대차 미확인';
        }
        return '임대 현황 확인 필요';
      }
      return vacancyRatePct === 0 ? '만실' : `공실률 ${vacancyRatePct}%`;
    })(),
    cap_rate_pct: basicImDoc.facts.valuation.capRatePct,
    gross_yield_pct: basicImDoc.facts.valuation.grossYieldPct,
    ...(explicitNoiKrw > 0
      ? {
          noi_krw: explicitNoiKrw,
          noi_manwon: Math.round((explicitNoiKrw / 10_000) * 100) / 100,
          net_yield_pct: basicImDoc.facts.valuation.capRatePct,
        }
      : {}),
    investment_posture:
      params.posture === 'owner_occupier' || params.posture === 'owner_occupied'
        ? 'owner_occupied'
        : params.posture === 'development' || params.posture === 'value_add'
        ? 'development'
        : 'income',
    building_register_source: buildingRegisterSource,
  };

  const rentTableLines = [
    '| 층 | 호수 | 임차인/업종 | 전용면적(평) | 보증금(만원) | 월임대료(만원) | 만기 | 비고 |',
    '|---|---|---|---|---|---|---|---|',
    ...mappedFloorLeases.map(
      (fl) =>
        `| ${fl.floor} | ${fl.unit_label} | ${fl.tenant_name} | ${fl.area_pyeong}평 | ${fl.deposit_manwon == null ? '미확인' : fl.deposit_manwon.toLocaleString()} | ${fl.rent_manwon == null ? '미확인' : fl.rent_manwon.toLocaleString()} | ${fl.lease_end} | ${fl.lease_state} |`
    ),
  ].join('\n');

  const classifyOverviewPointLabel = (text: string, idx: number): string => {
    const s = String(text || '');
    if (/만기\s*경과|단기\s*만기|리스크|위험|미확인|미합의|미협의|협의\s*필요|확인\s*필요|부담|미체결|미취득/.test(s)) {
      return '매수 전 확인 사항';
    }
    if (/주차|승강기|엘리베이터|외관|리모델링|준공|규모/.test(s)) return '건물 제원';
    if (/수익률|월세|임대료|보증금|렌트프리|전세|현금흐름/.test(s)) return '임대 수익';
    return idx === 0 ? '핵심 입지' : idx === 1 ? '임대 수익' : '자산 요약';
  };

  const pptxSections = [
    {
      section_type: 'property_overview',
      title: '물건 개요',
      markdown: [
        `| 항목 | 내용 |`,
        `|---|---|`,
        `| 소재지 | ${params.address} |`,
        `| 대지면적 | ${params.landAreaSqm > 0 ? `${params.landAreaSqm.toLocaleString()}㎡ (${facts.land.landAreaPyeong}평)` : '확인 중'} |`,
        `| 연면적 | ${params.gfaSqm > 0 ? `${params.gfaSqm.toLocaleString()}㎡ (${facts.building.totalGrossAreaPyeong}평)` : '확인 중'} |`,
        `| 용도지역 | ${params.zoning} |`,
        `| 건축규모 | ${floorsAbove <= 0 && floorsBelow <= 0 ? '확인 중' : floorsBelow > 0 ? `지하 ${floorsBelow}층 / 지상 ${floorsAbove}층` : `지상 ${floorsAbove}층`} |`,
        ...(bcrPct > 0 || farPct > 0
          ? [`| 건폐율 / 용적률 | ${bcrPct > 0 ? `${bcrPct}%` : '-'} / ${farPct > 0 ? `${farPct}%` : '-'} |`]
          : []),
        ...(params.completionDate && params.completionDate !== '-'
          ? [
              `| 사용승인일 | ${
                /^\d{4}-01-01$/.test(String(params.completionDate).trim())
                  ? `${String(params.completionDate).trim().slice(0, 4)}년`
                  : params.completionDate
              } |`,
            ]
          : []),
        ...(parkingSpaces > 0 || elevators > 0
          ? [
              parkingSpaces > 0 && elevators > 0
                ? `| 주차 / 승강기 | 총 ${parkingSpaces}대 / 승용 ${elevators}대 |`
                : parkingSpaces > 0
                  ? `| 주차 | 총 ${parkingSpaces}대 |`
                  : `| 승강기 | 승용 ${elevators}대 |`,
            ]
          : []),
        ``,
        `- **${classifyOverviewPointLabel(params.points[0], 0)}**: ${params.points[0]}`,
        `- **${classifyOverviewPointLabel(params.points[1], 1)}**: ${params.points[1]}`,
        `- **${classifyOverviewPointLabel(params.points[2], 2)}**: ${params.points[2]}`,
      ].join('\n'),
    },
    {
      section_type: 'location_access',
      title: '입지 및 교통 여건',
      markdown: [
        `- **소재지**: ${params.address}`,
        `- **대중교통 접근성**: 주요 지하철역 도보권 역세권 입지로 직장인 및 상권 유동인구 유입이 활발합니다.`,
        `- **도로 및 가시성**: 전면 도로 접면이 우수하여 차량 진출입과 상업적 가시성이 뛰어납니다.`,
        `- **배후 상권**: 업무·상업·주거 배후수요가 밀집된 핵심 권역으로 임차 수요가 견고합니다.`,
      ].join('\n'),
    },
    {
      section_type: 'site_analysis',
      title: '토지 및 공적 규제 현황',
      markdown: [
        `| 항목 | 내용 |`,
        `|---|---|`,
        `| 지번주소 | ${params.address} |`,
        `| 지목 / 대지면적 | ${resolvedLandCategory} / ${params.landAreaSqm > 0 ? `${params.landAreaSqm.toLocaleString()}㎡ (${facts.land.landAreaPyeong}평)` : '확인 중'} |`,
        `| 용도지역 | ${params.zoning} |`,
        `| 개별공시지가 | ${officialLandPriceWonSqm > 0 ? `㎡당 ${officialLandPriceWonSqm.toLocaleString()}원` : '국토교통부 개별공시지가 고시 기준'} |`,
      ].join('\n'),
    },
    {
      section_type: 'lease_status',
      title: '층별 임대차 현황 (렌트롤)',
      markdown: [
        `- **보증금 합계**: ${totalDepositManwon.toLocaleString()}만원`,
        `- **월 임대료 합계**: ${totalRentManwon.toLocaleString()}만원 (연간 ${(totalRentManwon * 12).toLocaleString()}만원)`,
        `- **임대 현황**: 총 ${mappedFloorLeases.length}개 호실 (${ssotSummary.vacancy_signal})`,
        ``,
        rentTableLines,
      ].join('\n'),
    },
    {
      section_type: 'income_analysis',
      title: '매매가 및 수익률 분석',
      markdown: [
        `| 항목 | 금액 / 지표 | 비고 |`,
        `|---|---|---|`,
        `| 매매 희망가 | ${exactEokDisplay} (${params.askingPriceManwon.toLocaleString()}만원) | 확정 매각 희망가 |`,
        `| 총 보증금 | ${totalDepositManwon.toLocaleString()}만원 | 인수 보증금 합계 |`,
        `| 실투자금 (보증금 차감) | ${Math.max(0, params.askingPriceManwon - totalDepositManwon).toLocaleString()}만원 | 레버리지 전 기준 |`,
        `| 월 임대수익 / 연 임대수익 | 월 ${totalRentManwon.toLocaleString()}만원 / 연 ${(totalRentManwon * 12).toLocaleString()}만원 | 관리비 별도 |`,
        `| 실투자 수익률 / 총수익률 | ${
          (params.posture === 'owner_occupier' || params.posture === 'owner_occupied') &&
          totalRentManwon === 0
            ? '산출 대기 (전층 명도 사옥) | 임대수익 미발생 · 실사용 사옥'
            : `연 ${basicImDoc.facts.valuation.grossYieldPct.toFixed(2)}% / Cap Rate ${basicImDoc.facts.valuation.capRatePct.toFixed(2)}% | 보증금 차감 총수익률 · NOI 기준`
        } |`,
      ].join('\n'),
    },
    {
      section_type: 'comparable_analysis',
      title: '인근 실거래 및 시세 비교',
      markdown: [
        `| 구분 | 산출 지표 | 단가 / 배율 | 기준 내역 |`,
        `|---|---|---|---|`,
        `| 본건 토지 단가 | 대지 ${facts.land.landAreaPyeong}평 기준 | 평당 ${Math.round(facts.transaction.pricePerPyeongLandWon / 10000).toLocaleString()}만원 | ${params.zoning} |`,
        `| 본건 건물 단가 | 연면적 ${facts.building.totalGrossAreaPyeong}평 기준 | 평당 ${Math.round(facts.transaction.pricePerPyeongGfaWon / 10000).toLocaleString()}만원 | ${floorsBelow > 0 ? `지상 ${floorsAbove}층 / 지하 ${floorsBelow}층` : `지상 ${floorsAbove}층`} |`,
        ...(officialLandPriceWonSqm > 0
          ? [
              `| 공시지가 대비 배율 | 개별공시지가 ${Math.round((officialLandPriceWonSqm * SQM_RATIO) / 10000).toLocaleString()}만원/평 | ${(
                facts.transaction.pricePerPyeongLandWon /
                Math.max(1, officialLandPriceWonSqm * SQM_RATIO)
              ).toFixed(2)}배 | 토지 호가 / 공시지가 비율 |`,
            ]
          : []),
      ].join('\n'),
    },
    {
      section_type: 'risk_check',
      title: '거래 조건 및 실사 체크포인트',
      markdown: [
        `- **명도 및 인도 조건**: ${
          params.handoverNote ||
          ((params.posture === 'owner_occupier' || params.posture === 'owner_occupied') &&
          !mappedFloorLeases.some((fl: any) => {
            const st = String(fl?.status ?? '').trim().toLowerCase();
            return st === 'occupied' || st === 'jeonse';
          })
            ? '전 층 명도 및 사옥 입주 일정 협의'
            : '현 임대차 승계 또는 잔금 일정 협의 가능')
        }`,
        `- **공적장부 정합성**: ${
          params.ledgerApplied === true
            ? '건축물대장 및 토지이용계획확인원 기준 면적·용도지역 정합 확인 완료'
            : '중개인 입력 기준 초안 (계약 전 건축물대장·토지이용계획확인원 원본 대조 권장)'
        }`,
        parkingSpaces > 0 && elevators > 0
          ? `- **시설 및 실사 체크**: 주차 ${parkingSpaces}대 · 승강기 ${elevators}대 설비 확보 (현장 실사 시 작동·정기검사 이력 점검)`
          : parkingSpaces > 0
            ? `- **시설 및 실사 체크**: 주차 ${parkingSpaces}대 확보 (현장 실사 시 내·외관 및 주요 설비 상태 점검)`
            : elevators > 0
              ? `- **시설 및 실사 체크**: 승강기 ${elevators}대 확보 (현장 실사 시 내·외관 및 주요 설비 상태 점검)`
              : `- **시설 및 실사 체크**: 현장 실사 시 내·외관 마감 및 전기·기계·소방 설비 관리 상태 점검 권장`,
      ].join('\n'),
    },
    {
      section_type: 'investment_thesis',
      title: '핵심 투자 포인트',
      markdown: [
        `- **입지 경쟁력**: ${params.points[0]}`,
        `- **현금흐름 안정성**: ${params.points[1]}`,
        `- **수익률 및 가치 상승**: ${params.points[2]}`,
      ].join('\n'),
    },
    {
      section_type: 'next_steps',
      title: '매입 절차 및 담당자 안내',
      markdown: [
        `- **1단계 (투자의향서 접수)**: 매입 조건 및 자금 일정 검토`,
        `- **2단계 (현장 실사 및 임대차 확인)**: 층별 임대차 계약서 및 시설 실사`,
        `- **3단계 (본계약 및 잔금)**: 매매계약 체결 및 소유권 이전 등기`,
      ].join('\n'),
    },
  ];

  const fullDocBody: Record<string, any> = {
    schemaVersion: '3.0',
    tier: 'basic',
    preset: 'credeal_basic',
    releaseTier: 'fact_om',
    buildingName: params.buildingName,
    resolved_address: params.address,
    pnu: params.pnu,
    ...(resolvedAllPnus.length > 0 ? { pnus: resolvedAllPnus } : {}),
    coordinates: resolvedCoords,
    lat: resolvedCoords?.lat ?? params.lat,
    lng: resolvedCoords?.lng ?? params.lng,
    official_land_price_per_sqm: officialLandPriceWonSqm,
    official_land_price_krw: officialLandPriceWonSqm,
    ...(params.parcels ? { parcels: params.parcels } : {}),
    ...(params.closingLine ? { closingLine: params.closingLine, closing_line: params.closingLine } : {}),
    investment_posture: ssotSummary.investment_posture,
    posture: ssotSummary.investment_posture,
    dataGrade: 'A',
    basicImDocument: basicImDoc,
    ...(params.approvedAt ? { approved_at: params.approvedAt } : {}),
    ...(explicitNoiKrw > 0
      ? {
          financials: {
            noiBaseKrw: explicitNoiKrw,
            capRate: { base: basicImDoc.facts.valuation.capRatePct },
            opexSource: 'user',
          },
        }
      : {}),
    card4,
    rent_roll: params.rentRoll,
    floor_leases: mappedFloorLeases,
    ssot_summary: ssotSummary,
    market_comps: [],
    heroCard: {
      assetType: params.use || '근린생활시설',
      areaSignal: params.region,
      address: params.address,
      askingPriceDisplay: exactEokDisplay,
      askingPriceBil: exactEokNum,
      capRateBase: basicImDoc.facts.valuation.capRatePct,
      posture: ssotSummary.investment_posture,
      landArea: params.landAreaSqm,
      landAreaM2: params.landAreaSqm,
      totalArea: params.gfaSqm,
      totalGrossAreaSqm: params.gfaSqm,
      zoningDistrict: params.zoning,
      parkingCount: parkingSpaces,
      elevatorCount: elevators,
      keyPoints: params.points,
    },
    photos_v2: resolvedPhotos,
    photos: resolvedPhotos,
    photo_urls: resolvedPhotos.map((p: any) => p.url),
    sections: pptxSections,
    generated_at: now,
    approved_at: now,
  };

  return {
    buildingId: params.buildingId,
    documentId: params.documentId,
    address: params.address,
    buildingName: params.buildingName,
    askingPriceManwon: params.askingPriceManwon,
    posture: params.posture,
    pnu: params.pnu,
    lat: resolvedCoords?.lat ?? params.lat,
    lng: resolvedCoords?.lng ?? params.lng,
    coordinates: resolvedCoords,
    officialLandPriceWonSqm,
    officialLandPricePerSqm: officialLandPriceWonSqm,
    ...(params.parcels ? { parcels: params.parcels } : {}),
    ...(params.closingLine ? { closingLine: params.closingLine } : {}),
    floorsAbove,
    floorsBelow,
    card4,
    basicImDoc,
    rentRoll: params.rentRoll,
    specs: {
      gfaSqm: params.gfaSqm,
      landAreaSqm: params.landAreaSqm,
      zoning: params.zoning,
      completionDate: params.completionDate,
      handoverNote: params.handoverNote,
      floorsAbove,
      floorsBelow,
      bcrPct,
      farPct,
      parkingSpaces,
      elevators,
      officialLandPriceWonSqm,
      officialLandPricePerSqm: officialLandPriceWonSqm,
      ...(params.parcels ? { parcels: params.parcels } : {}),
      ...(params.closingLine ? { closingLine: params.closingLine } : {}),
      ...(params.mainPurpose ? { mainPurpose: params.mainPurpose } : {}),
    },
    docBody: fullDocBody,
    fullDocBody,
    createdAt: now,
    updatedAt: params.updatedAt || now,
  };
}

export function getDefaultSeeds(): StoredQuickImRecord[] {
  if (isRealProductionRuntime() && !isVitestStoreEnabled()) {
    return [];
  }
  return [
    buildSeedRecord({
      buildingId: 'bld-01',
      documentId: 'im-doc-01',
      address: '서울특별시 영등포구 양평동4가 117',
      buildingName: '영등포구 양평동 근생빌딩',
      region: '영등포구 양평동',
      use: '근린생활시설',
      priceBand: '90~100억',
      askingPriceManwon: 955000,
      posture: 'core_income',
      pnu: '1156012800101170000',
      coordinates: { lat: 37.53767, lng: 126.89472 },
      points: ['역세권 도보 3분 코너', '우량 프랜차이즈 임대중', '연 수익률 4.39% 안정권'],
      gfaSqm: 1450.2,
      landAreaSqm: 420.5,
      zoning: '제3종일반주거지역',
      completionDate: '2018-06-15',
      floorsAbove: 6,
      floorsBelow: 1,
      rentRoll: [
        { floor: 'B1', unit: 'B101', use: '대형 스튜디오', depositManwon: 5000, monthlyRentManwon: 380, maintenanceManwon: 40, leaseExpiry: '2026-12', status: 'occupied' },
        { floor: '1F', unit: '101', use: '프랜차이즈 카페', depositManwon: 10000, monthlyRentManwon: 750, maintenanceManwon: 70, leaseExpiry: '2027-06', status: 'occupied' },
        { floor: '2F', unit: '201', use: '피부과 의원', depositManwon: 8000, monthlyRentManwon: 620, maintenanceManwon: 60, leaseExpiry: '2027-03', status: 'occupied' },
        { floor: '3F', unit: '301', use: 'IT 디자인 사옥', depositManwon: 5000, monthlyRentManwon: 520, maintenanceManwon: 50, leaseExpiry: '2026-09', status: 'occupied' },
        { floor: '4F~6F', unit: '전층', use: '글로벌 교육법인', depositManwon: 12000, monthlyRentManwon: 1080, maintenanceManwon: 100, leaseExpiry: '2028-02', status: 'occupied' },
      ],
    }),
    buildSeedRecord({
      buildingId: 'bld-02',
      documentId: 'im-doc-02',
      address: '서울시 강남구 신사동 540-12',
      buildingName: '강남구 신사동 상가주택',
      region: '강남구 신사동',
      use: '상가주택',
      priceBand: '140~150억',
      askingPriceManwon: 1450000,
      posture: 'value_add',
      pnu: '1168010700105400012',
      coordinates: { lat: 37.51912, lng: 127.02423 },
      points: ['도산대로 이면 가시성', '사옥 및 복합 용도 최적', '최근 인근 평당 1.8억 거래'],
      gfaSqm: 1120.0,
      landAreaSqm: 330.8,
      zoning: '제2종일반주거지역',
      completionDate: '2016-11-20',
      floorsAbove: 5,
      floorsBelow: 1,
      rentRoll: [
        { floor: '1F', unit: '101', use: '플래그십 쇼룸', depositManwon: 15000, monthlyRentManwon: 1200, maintenanceManwon: 100, leaseExpiry: '2027-08', status: 'occupied' },
        { floor: '2F', unit: '201', use: '뷰티 클리닉', depositManwon: 10000, monthlyRentManwon: 850, maintenanceManwon: 80, leaseExpiry: '2026-11', status: 'occupied' },
        { floor: '3F', unit: '301', use: '건축사사무소', depositManwon: 8000, monthlyRentManwon: 680, maintenanceManwon: 60, leaseExpiry: '2027-04', status: 'occupied' },
        { floor: '4F~5F', unit: '복층', use: '공실 (사옥 입주 가능)', depositManwon: 0, monthlyRentManwon: 0, maintenanceManwon: 0, leaseExpiry: '-', status: 'vacant' },
      ],
    }),
    buildSeedRecord({
      buildingId: 'bld-03',
      documentId: 'im-doc-03',
      address: '서울특별시 마포구 서교동 395-166',
      buildingName: '마포구 서교동 올근생',
      region: '마포구 서교동',
      use: '근린생활시설',
      priceBand: '60~70억',
      askingPriceManwon: 650000,
      posture: 'core_income',
      pnu: '1144012000103950166',
      coordinates: { lat: 37.55131, lng: 126.91709 },
      points: ['홍대 상권 유동인구 풍부', '전층 만실 공실 위험 낮음', '연 4.5% 임대수익형'],
      gfaSqm: 890.5,
      landAreaSqm: 265.0,
      zoning: '제2종일반주거지역',
      completionDate: '2019-04-10',
      floorsAbove: 5,
      floorsBelow: 1,
      rentRoll: [
        { floor: '1F', unit: '101', use: '베이커리 카페', depositManwon: 8000, monthlyRentManwon: 650, maintenanceManwon: 50, leaseExpiry: '2027-05', status: 'occupied' },
        { floor: '2F', unit: '201', use: '헤어 살롱', depositManwon: 5000, monthlyRentManwon: 450, maintenanceManwon: 40, leaseExpiry: '2026-10', status: 'occupied' },
        { floor: '3F~5F', unit: '전층', use: '미디어 프로덕션', depositManwon: 10000, monthlyRentManwon: 950, maintenanceManwon: 80, leaseExpiry: '2027-12', status: 'occupied' },
      ],
    }),
  ];
}

function getStoreMap(): Map<string, StoredQuickImRecord> {
  if (!isVitestStoreEnabled()) {
    return new Map<string, StoredQuickImRecord>();
  }
  if (!globalThis.__CRE_QUICK_IM_STORE__) {
    globalThis.__CRE_QUICK_IM_STORE__ = new Map<string, StoredQuickImRecord>();
    for (const seed of getDefaultSeeds()) {
      globalThis.__CRE_QUICK_IM_STORE__.set(seed.buildingId, seed);
      globalThis.__CRE_QUICK_IM_STORE__.set(seed.documentId, seed);
    }
  }
  return globalThis.__CRE_QUICK_IM_STORE__;
}

export function saveQuickImRecord(record: StoredQuickImRecord): void {
  if (!isVitestStoreEnabled()) return;
  const store = getStoreMap();
  if (!(record.preservePublishedSnapshot && store.has(record.buildingId))) {
    store.set(record.buildingId, record);
  }
  store.set(record.documentId, record);
}

export function deleteQuickImRecord(id: string): void {
  if (!id || !isVitestStoreEnabled()) return;
  const store = getStoreMap();
  const target = store.get(id);
  store.delete(id);
  if (target) {
    if (target.buildingId) store.delete(target.buildingId);
    if (target.documentId) store.delete(target.documentId);
  }
  for (const [key, val] of Array.from(store.entries())) {
    if (val?.buildingId === id || val?.documentId === id) {
      store.delete(key);
    }
  }
}

export function clearQuickImStoreForTest(): void {
  globalThis.__CRE_QUICK_IM_STORE__ = new Map<string, StoredQuickImRecord>();
  if (isVitestStoreEnabled()) {
    for (const seed of getDefaultSeeds()) {
      globalThis.__CRE_QUICK_IM_STORE__.set(seed.buildingId, seed);
      globalThis.__CRE_QUICK_IM_STORE__.set(seed.documentId, seed);
    }
  }
}

export function getQuickImRecord(idOrDocId: string): StoredQuickImRecord | null {
  if (!idOrDocId) return null;
  const store = getStoreMap();
  return store.get(idOrDocId) || null;
}

export function synthesizeQuickRecordFromImItem(
  buildingIdOrItem: string | Record<string, any>,
  imItemOrBrokerProfile?: Record<string, any> | null,
  brokerProfileOrOwnerId?: Record<string, any> | string | null,
  eventCreatedAt?: string | null,
  maybeOwnerId?: string | null
): StoredQuickImRecord {
  const isSingleObjectArg =
    typeof buildingIdOrItem === 'object' && buildingIdOrItem !== null;
  const imItem: Record<string, any> = isSingleObjectArg
    ? buildingIdOrItem
    : (imItemOrBrokerProfile as Record<string, any>) || {};
  const buildingId: string = isSingleObjectArg
    ? String(imItem.buildingId || imItem.id || '')
    : String(buildingIdOrItem || imItem.buildingId || imItem.id || '');
  const brokerProfile: Record<string, any> | null | undefined = isSingleObjectArg
    ? (imItemOrBrokerProfile as Record<string, any> | null | undefined)
    : (brokerProfileOrOwnerId as Record<string, any> | null | undefined);
  const isFourthArgTimestamp =
    typeof eventCreatedAt === 'string' && /^\d{4}-\d{2}/.test(eventCreatedAt);
  const ownerId: string | null | undefined = isSingleObjectArg
    ? (typeof brokerProfileOrOwnerId === 'string' && !/^\d{4}-\d{2}/.test(brokerProfileOrOwnerId)
        ? brokerProfileOrOwnerId
        : imItem.ownerId)
    : maybeOwnerId || imItem.ownerId || (!isFourthArgTimestamp ? eventCreatedAt : undefined);
  const resolvedEventCreatedAt: string | undefined = isSingleObjectArg
    ? (typeof brokerProfileOrOwnerId === 'string' && /^\d{4}-\d{2}/.test(brokerProfileOrOwnerId)
        ? brokerProfileOrOwnerId
        : undefined)
    : isFourthArgTimestamp
    ? eventCreatedAt || undefined
    : undefined;

  const ssot = (
    imItem.ssot_summary && typeof imItem.ssot_summary === 'object'
      ? imItem.ssot_summary
      : imItem.ssotSummary && typeof imItem.ssotSummary === 'object'
      ? imItem.ssotSummary
      : imItem.fullDocBody?.ssot_summary && typeof imItem.fullDocBody.ssot_summary === 'object'
      ? imItem.fullDocBody.ssot_summary
      : {}
  ) as Record<string, any>;
  const basicDoc = (
    imItem.basicImDocument ||
    imItem.basicImDoc ||
    imItem.fullDocBody?.basicImDocument ||
    imItem.fullDocBody?.basicImDoc
  ) as Record<string, any> | undefined;
  const basicFacts = (basicDoc?.facts && typeof basicDoc.facts === 'object'
    ? basicDoc.facts
    : undefined) as Record<string, any> | undefined;

  const address = String(
    imItem.address ||
      imItem.resolved_address ||
      imItem.roadAddress ||
      imItem.jibunAddress ||
      ssot.address ||
      ssot.road_address ||
      ssot.jibun_address ||
      ssot.raw_address ||
      basicFacts?.land?.roadAddress ||
      basicFacts?.land?.jibunAddress ||
      basicFacts?.building?.address ||
      ''
  ).trim();
  const title = String(
    imItem.title ||
      imItem.buildingName ||
      imItem.heroTitle ||
      basicFacts?.building?.buildingName ||
      basicFacts?.title ||
      ssot.building_name ||
      '상업용 근생빌딩'
  ).trim();
  const region = (() => {
    const tokens = address
      .replace(/^(?:서울특별시|서울시|서울|경기도|경기|인천광역시|인천|부산광역시|대구광역시|대전광역시|광주광역시|울산광역시)\s*/, '')
      .replace(/\([^)]*\)/g, ' ')
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !/^(?:산\s*)?\d/.test(t) && !/^외$/.test(t) && !/필지/.test(t));
    return tokens.slice(0, 2).join(' ') || String(ssot.area_signal || '').trim() || '서울시 핵심권역';
  })();

  const askingPriceManwon =
    Number(imItem.askingPriceManwon) ||
    Number(ssot.asking_price_manwon) ||
    (Number(ssot.asking_price) > 0 ? Math.round(Number(ssot.asking_price) / 10_000) : 0) ||
    Number(basicFacts?.transaction?.askingPriceManwon) ||
    (Number(basicFacts?.transaction?.askingPriceKrw ?? basicFacts?.transaction?.askingPriceWon) > 0
      ? Math.round(
          Number(basicFacts?.transaction?.askingPriceKrw ?? basicFacts?.transaction?.askingPriceWon) /
            10_000
        )
      : 0) ||
    (Number(imItem.heroCard?.askingPriceBil) > 0
      ? Math.round(Number(imItem.heroCard.askingPriceBil) * 10_000)
      : 0) ||
    0;

  const rawRentRoll =
    (Array.isArray(imItem.rentRoll) && imItem.rentRoll.length > 0 && imItem.rentRoll) ||
    (Array.isArray(imItem.rent_roll) && imItem.rent_roll.length > 0 && imItem.rent_roll) ||
    (Array.isArray(imItem.floor_leases) && imItem.floor_leases.length > 0 && imItem.floor_leases) ||
    (Array.isArray(imItem.floorLeases) && imItem.floorLeases.length > 0 && imItem.floorLeases) ||
    (Array.isArray(basicFacts?.rent?.rows) && basicFacts.rent.rows.length > 0 && basicFacts.rent.rows) ||
    (Array.isArray(imItem.fullDocBody?.rent_roll) &&
      imItem.fullDocBody.rent_roll.length > 0 &&
      imItem.fullDocBody.rent_roll) ||
    (Array.isArray(imItem.fullDocBody?.floor_leases) &&
      imItem.fullDocBody.floor_leases.length > 0 &&
      imItem.fullDocBody.floor_leases) ||
    [];
  const normalizedRentRoll: QuickImRentRollRow[] =
    rawRentRoll.length > 0
      ? rawRentRoll.map((r: any, idx: number) => {
          const rawSt = String(r.status || r.lease_state || r.occupancy_status || '').trim().toLowerCase();
          const isVac =
            rawSt === 'vacant' ||
            rawSt === '공실' ||
            r.is_vacant === true ||
            r.isVacant === true ||
            r.use === '공실';
          const isOwn =
            !isVac &&
            (rawSt === 'owner' ||
              rawSt === 'owner_use' ||
              rawSt === '자가사용' ||
              rawSt === '자가' ||
              r.use === '자가사용' ||
              r.use === '자가');
          const depositManwon =
            Number(
              r.depositManwon ??
                r.deposit_manwon ??
                (Number(r.deposit_krw) > 0 ? Math.round(Number(r.deposit_krw) / 10_000) : 0)
            ) || 0;
          const monthlyRentManwon =
            Number(
              r.monthlyRentManwon ??
                r.monthly_rent_manwon ??
                r.rent_manwon ??
                (Number(r.monthly_rent_krw) > 0 ? Math.round(Number(r.monthly_rent_krw) / 10_000) : 0)
            ) || 0;
          const maintenanceManwon =
            Number(
              r.maintenanceManwon ??
                r.mgmt_fee_manwon ??
                (Number(r.maintenance_krw ?? r.mgmt_fee_krw) > 0
                  ? Math.round(Number(r.maintenance_krw ?? r.mgmt_fee_krw) / 10_000)
                  : 0)
            ) || 0;
          const depositInputState: 'entered' | 'missing' | undefined =
            r.depositInputState === 'entered' || r.depositInputState === 'missing'
              ? r.depositInputState
              : undefined;
          const monthlyRentInputState: 'entered' | 'missing' | undefined =
            r.monthlyRentInputState === 'entered' || r.monthlyRentInputState === 'missing'
              ? r.monthlyRentInputState
              : undefined;
          const rowHintText = `${r.use || ''} ${r.usage || ''} ${r.tenant || ''} ${r.tenantName || ''} ${r.tenant_name || ''} ${r.note || ''}`;
          const isMergedContract =
            !isVac &&
            !isOwn &&
            (rawSt === 'merged_contract' ||
              rawSt === '통합계약' ||
              rawSt === '다른 호실 통합계약' ||
              r.lease_state === '통합계약' ||
              r.lease_state === '다른 호실 통합계약' ||
              /(?:통합\s*포함|금액\s*합산|합산\s*반영됨|다른\s*호실\s*통합)/.test(rowHintText));
          const isFree =
            !isVac &&
            !isOwn &&
            !isMergedContract &&
            (rawSt === 'free' || rawSt === '무상임대' || rawSt === '무상' || r.lease_state === '무상임대');
          const isJeonse =
            !isVac &&
            !isOwn &&
            !isMergedContract &&
            !isFree &&
            (rawSt === 'jeonse' ||
              rawSt === '전세' ||
              /전세/.test(rowHintText) ||
              (depositManwon > 0 && monthlyRentManwon === 0 && monthlyRentInputState === 'entered'));
          const isUnconfirmed =
            !isVac &&
            !isOwn &&
            !isMergedContract &&
            !isFree &&
            !isJeonse &&
            (rawSt === 'unconfirmed' ||
              rawSt === '미확인' ||
              (depositManwon === 0 &&
                monthlyRentManwon === 0 &&
                depositInputState !== 'entered' &&
                monthlyRentInputState !== 'entered'));
          const resolvedStatus: QuickImRentRollRow['status'] = isVac
            ? 'vacant'
            : isOwn
            ? 'owner'
            : isMergedContract
            ? 'merged_contract'
            : isFree
            ? 'free'
            : isJeonse
            ? 'jeonse'
            : isUnconfirmed
            ? 'unconfirmed'
            : 'occupied';
          const rawRfVal = Number(
            r.rentFreeMonthsPerYear ?? r.rentFreeMonths ?? r.rent_free_months ?? 0,
          );
          const rentFreeMonths =
            Number.isFinite(rawRfVal) && rawRfVal > 0 ? rawRfVal : undefined;
          const rawUseStr = String(
            r.use ||
              r.usage ||
              r.tenant_type ||
              r.industry ||
              r.tenant_name ||
              r.tenant ||
              (isVac ? '공실' : isOwn ? '자가사용' : isJeonse ? '전세' : isUnconfirmed ? '확인 중' : '근린생활시설')
          ).trim();
          const slashParts = rawUseStr
            .split(/\s*\/\s*/)
            .map((s) => s.trim())
            .filter(Boolean);
          const splitUse = slashParts.length >= 2 ? slashParts[0] : rawUseStr;
          const splitTenantName =
            slashParts.length >= 2
              ? slashParts[0] === slashParts[1]
                ? slashParts[0]
                : slashParts.slice(1).join(' / ')
              : undefined;
          const explicitTenantName =
            String(r.tenantName || r.tenant_name || r.tenant || splitTenantName || '').trim() ||
            undefined;
          const rawAreaSqm = Number(r.areaSqm ?? r.area_sqm ?? r.area_m2 ?? 0);
          const rawAreaPy = Number(r.areaPyeong ?? r.area_pyeong ?? 0);
          const areaSqm =
            rawAreaSqm > 0
              ? rawAreaSqm
              : rawAreaPy > 0
              ? Math.round(pyeongToM2(rawAreaPy) * 100) / 100
              : undefined;
          const rawExclSqm = Number(r.exclusiveAreaSqm ?? r.exclusive_area_sqm ?? 0);
          const exclusiveAreaSqm = rawExclSqm > 0 ? rawExclSqm : undefined;
          const isProxyVal = Boolean(r.areaSqmIsProxy ?? r.area_sqm_is_proxy);
          const contractGroupVal = String(r.contractGroup ?? r.contract_group ?? '').trim() || undefined;
          const legalBasisVal = r.legalBasis ?? r.legal_basis;
          const firstContractVal =
            String(r.firstContractDate ?? r.first_contract_date ?? '').trim() || undefined;
          const note = r.note !== undefined && String(r.note).trim().length > 0 ? String(r.note).trim() : undefined;
          return {
            floor: String(r.floor || `${idx + 1}F`),
            unit: String(r.unit || r.unit_label || ''),
            use: splitUse,
            ...(explicitTenantName ? { tenantName: explicitTenantName } : {}),
            ...(areaSqm ? { areaSqm } : {}),
            ...(exclusiveAreaSqm ? { exclusiveAreaSqm } : {}),
            ...(isProxyVal ? { areaSqmIsProxy: true } : {}),
            ...(contractGroupVal ? { contractGroup: contractGroupVal } : {}),
            ...(legalBasisVal ? { legalBasis: legalBasisVal } : {}),
            ...(firstContractVal ? { firstContractDate: firstContractVal } : {}),
            depositManwon,
            monthlyRentManwon,
            maintenanceManwon,
            ...(depositInputState ? { depositInputState } : isUnconfirmed ? { depositInputState: 'missing' as const } : {}),
            ...(monthlyRentInputState ? { monthlyRentInputState } : isUnconfirmed ? { monthlyRentInputState: 'missing' as const } : {}),
            ...(rentFreeMonths ? { rentFreeMonths } : {}),
            leaseExpiry: String(r.leaseExpiry || r.lease_end || ''),
            ...(note ? { note } : {}),
            status: resolvedStatus,
          };
        })
      : [];

  const gfaSqm =
    Number(String(imItem.gfaSqm ?? '').replace(/,/g, '')) ||
    Number(ssot.total_gross_area_sqm ?? ssot.total_gross_area_m2 ?? 0) ||
    Number(basicFacts?.building?.totalGrossAreaSqm ?? 0) ||
    Number(imItem.heroCard?.totalGrossAreaSqm ?? imItem.heroCard?.totalArea ?? 0) ||
    0;
  const landAreaSqm =
    Number(String(imItem.landAreaSqm ?? '').replace(/,/g, '')) ||
    Number(ssot.land_area_sqm ?? ssot.land_area_m2 ?? 0) ||
    Number(basicFacts?.land?.landAreaSqm ?? 0) ||
    Number(imItem.heroCard?.landAreaM2 ?? imItem.heroCard?.landArea ?? 0) ||
    0;

  const zoning = String(
    imItem.zoning ||
      ssot.zoning ||
      basicFacts?.land?.zoning ||
      imItem.heroCard?.zoningDistrict ||
      ''
  ).trim();
  const completionDate = String(
    imItem.completionDate ||
      ssot.completion_date ||
      basicFacts?.building?.completionYear ||
      ''
  ).trim();
  const posture = String(
    imItem.investmentPosture ||
      imItem.investment_posture ||
      imItem.posture ||
      ssot.investment_posture ||
      'core_income'
  ).trim();

  const knownGolden =
    address && !isRealProductionRuntime()
      ? TEST_PARCEL_FIXTURES.find((entry) => entry.match.test(address))?.info
      : undefined;

  const existingMem =
    getQuickImRecord(buildingId) ||
    (imItem.id ? getQuickImRecord(String(imItem.id)) : null);
  const sameExistingAddress =
    existingMem && (!address || !existingMem.address || existingMem.address === address);

  const rawPnu = String(imItem.pnu || ssot.pnu || basicFacts?.land?.pnu || '').trim();
  const resolvedPnu =
    rawPnu ||
    knownGolden?.pnu ||
    (sameExistingAddress ? existingMem?.pnu : undefined);

  const rawCoordLat = Number(imItem.coordinates?.lat ?? imItem.lat ?? ssot.coordinates?.lat);
  const rawCoordLng = Number(imItem.coordinates?.lng ?? imItem.lng ?? ssot.coordinates?.lng);
  const resolvedCoordinates =
    Number.isFinite(rawCoordLat) &&
    Number.isFinite(rawCoordLng) &&
    rawCoordLat !== 0 &&
    rawCoordLng !== 0
      ? { lat: rawCoordLat, lng: rawCoordLng }
      : (knownGolden ? { lat: knownGolden.lat, lng: knownGolden.lng } : undefined) ||
        (sameExistingAddress ? existingMem?.coordinates : undefined);

  const officialLandPriceWonSqm =
    Number(
      imItem.officialLandPriceWonSqm ??
        imItem.officialLandPricePerSqm ??
        ssot.official_land_price_per_sqm ??
        ssot.official_land_price_krw ??
        basicFacts?.land?.officialLandPricePerSqm
    ) ||
    knownGolden?.officialLandPriceWonSqm ||
    (sameExistingAddress ? existingMem?.officialLandPriceWonSqm : undefined) ||
    0;

  const rawHighlights = Array.isArray(imItem.axiosHighlights) ? imItem.axiosHighlights : [];
  const extractedPoints = rawHighlights
    .map((h: any) =>
      typeof h === 'string'
        ? h.trim()
        : [h?.headline, h?.brief].filter(Boolean).join(' — ').trim()
    )
    .filter(Boolean);
  const points: [string, string, string] = [
    extractedPoints[0] || `${region} 핵심 상권 가시성 우수`,
    extractedPoints[1] || '우량 임차인 안정적 임대수익 확보',
    extractedPoints[2] || `${zoning || '상업·업무 권역'} 토지 및 건물 가치 우수`,
  ];

  const rawPhotos = Array.isArray(imItem.photos) && imItem.photos.length > 0
    ? imItem.photos
    : Array.isArray(imItem.photos_v2) && imItem.photos_v2.length > 0
    ? imItem.photos_v2
    : Array.isArray(imItem.photo_urls) && imItem.photo_urls.length > 0
    ? imItem.photo_urls
    : [];
  const rawPhotoNames = Array.isArray(imItem.photoNames) ? imItem.photoNames : [];
  let resolvedPhotos =
    rawPhotos.length > 0
      ? rawPhotos
          .map((p: any, idx: number) => {
            const rawUrl = typeof p === 'string' ? p : p?.url || p?.dataUrl || p?.previewUrl;
            const rawUrlStr = typeof rawUrl === 'string' ? rawUrl.trim() : '';
            const isRealUploadedUrl = isRealUploadedPhotoUrl(rawUrlStr);
            const url = isRealUploadedUrl
              ? rawUrlStr
              : resolveKnownTestAssetUrl(p?.name || rawUrlStr) || rawUrlStr;
            if (
              !url ||
              typeof url !== 'string' ||
              url.trim().length === 0 ||
              url.startsWith('blob:') ||
              url.includes('/test-images/')
            ) {
              return null;
            }
            return {
              url,
              caption: p?.caption || p?.name || `${title} 현장 사진 ${idx + 1}`,
              role: idx === 0 ? 'cover' : (p?.role || 'general'),
              category: p?.category || (idx === 0 ? 'exterior' : 'general'),
              type: p?.type || p?.category || (idx === 0 ? 'exterior' : 'general'),
              isHero: idx === 0,
            };
          })
          .filter(Boolean)
      : rawPhotoNames
          .map((name: string, idx: number) => {
            const url = resolveKnownTestAssetUrl(name);
            if (!url || url.startsWith('blob:')) return null;
            return {
              url,
              caption: name.replace(/\.[^.]+$/, '').replace(/^[0-9]+[_-\s]*/, '').replace(/[_-]+/g, ' '),
              role: idx === 0 ? 'cover' : 'general',
              category: idx === 0 ? 'exterior' : 'general',
              type: idx === 0 ? 'exterior' : 'general',
              isHero: idx === 0,
            };
          })
          .filter(Boolean);

  if (resolvedPhotos.length === 0 && existingMem) {
    const existingRealPhotos = Array.isArray(existingMem?.fullDocBody?.photos)
      ? existingMem.fullDocBody.photos.filter(
          (p: any) =>
            p &&
            typeof p.url === 'string' &&
            p.url.trim().length > 0 &&
            !p.url.startsWith('/test-images/') &&
            !p.url.startsWith('blob:')
        )
      : [];
    if (existingRealPhotos.length > 0) {
      resolvedPhotos = existingRealPhotos;
    }
  }

  const { floorsAbove, floorsBelow } = parseFloorCountsFromRentRoll(
    normalizedRentRoll,
    imItem.floorsAbove,
    imItem.floorsBelow
  );

  const priceBand =
    askingPriceManwon > 0
      ? formatPriceRange(askingPriceManwon * 10000)
      : '가격 협의';

  const resolvedClosingLine =
    String(
      imItem.closingLine ||
        imItem.brokerExtras?.closingLine ||
        imItem.brokerExtrasForm?.closingLine ||
        ''
    ).trim() || undefined;

  const resolvedMainPurpose = String(
    imItem.mainPurpose || ssot.main_usage || ssot.asset_type || basicFacts?.building?.mainUsage || '근린생활시설'
  ).trim();
  const resolvedBcrPct =
    Number(imItem.bcrPct ?? ssot.bcr_pct ?? basicFacts?.building?.buildingCoveragePct ?? 0) || 0;
  const resolvedFarPct =
    Number(imItem.farPct ?? ssot.far_pct ?? basicFacts?.building?.floorAreaRatioPct ?? 0) || 0;
  const resolvedParkingSpaces =
    Number(
      imItem.parkingTotal ??
        imItem.parkingSpaces ??
        ssot.parking_count ??
        ssot.parking_total ??
        basicFacts?.building?.parkingCount ??
        0
    ) || 0;
  const resolvedElevators =
    Number(
      imItem.elevatorCount ??
        imItem.elevators ??
        ssot.elevator_count ??
        basicFacts?.building?.elevatorCount ??
        0
    ) || 0;
  const resolvedParcels = imItem.parcels || ssot.parcels || basicFacts?.land?.parcels;
  const resolvedHandoverNote = imItem.handoverNote ?? imItem.handover_note ?? ssot.handover_note;
  const resolvedNoiManwon =
    Number(
      imItem.noiManwon ??
        imItem.noi_manwon ??
        ssot.noi_manwon ??
        (Number(imItem.noiKrw ?? imItem.noi_krw ?? ssot.noi_krw ?? imItem.financials?.noiBaseKrw) > 0
          ? Number(imItem.noiKrw ?? imItem.noi_krw ?? ssot.noi_krw ?? imItem.financials?.noiBaseKrw) / 10_000
          : 0)
    ) || undefined;
  const resolvedApprovedAt =
    typeof (imItem.approvedAt || imItem.approved_at || ssot.approved_at) === 'string' &&
    String(imItem.approvedAt || imItem.approved_at || ssot.approved_at).trim()
      ? String(imItem.approvedAt || imItem.approved_at || ssot.approved_at).trim()
      : undefined;

  const rec = buildSeedRecord({
    buildingId,
    documentId: String(imItem.id || `im-doc-${buildingId}`),
    address,
    buildingName: title,
    region,
    use: resolvedMainPurpose,
    mainPurpose: imItem.mainPurpose
      ? String(imItem.mainPurpose)
      : ssot.main_usage
      ? String(ssot.main_usage)
      : undefined,
    priceBand,
    askingPriceManwon,
    ...(resolvedNoiManwon ? { noiManwon: resolvedNoiManwon } : {}),
    ...(resolvedApprovedAt ? { approvedAt: resolvedApprovedAt } : {}),
    posture,
    isSynthesized: true,
    bcrPct: resolvedBcrPct,
    farPct: resolvedFarPct,
    parkingSpaces: resolvedParkingSpaces,
    elevators: resolvedElevators,
    pnu: resolvedPnu || imItem.pnu,
    lat: resolvedCoordinates?.lat ?? imItem.lat,
    lng: resolvedCoordinates?.lng ?? imItem.lng,
    coordinates: resolvedCoordinates,
    officialLandPriceWonSqm,
    officialLandPricePerSqm:
      Number(imItem.officialLandPricePerSqm || 0) || officialLandPriceWonSqm,
    parcels: resolvedParcels,
    closingLine: resolvedClosingLine,
    points,
    gfaSqm,
    landAreaSqm,
    zoning,
    completionDate,
    floorsAbove: Number(
      imItem.floorsAbove ?? ssot.floors_above ?? basicFacts?.building?.floorsAbove ?? floorsAbove ?? 0
    ),
    floorsBelow: Number(
      imItem.floorsBelow ?? ssot.floors_below ?? basicFacts?.building?.floorsBelow ?? floorsBelow ?? 0
    ),
    rentRoll: normalizedRentRoll,
    ...(resolvedPhotos.length > 0 ? { photos: resolvedPhotos as any } : {}),
    ...(resolvedHandoverNote ? { handoverNote: resolvedHandoverNote } : {}),
  });

  if (imItem.status) {
    (rec as any).status = imItem.status;
  }
  if (imItem.hasUnpublishedEdits !== undefined) {
    (rec as any).hasUnpublishedEdits = Boolean(imItem.hasUnpublishedEdits);
  }

  const validItemUpdatedAt =
    typeof imItem.updatedAt === 'string' &&
    imItem.updatedAt.trim().length > 0 &&
    !/방금|전$/.test(imItem.updatedAt.trim())
      ? imItem.updatedAt.trim()
      : undefined;
  rec.updatedAt = resolvedEventCreatedAt || validItemUpdatedAt || rec.updatedAt;

  const cleanBrokerStr = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    const t = val.trim();
    if (
      !t ||
      t === '-' ||
      t === '담당 공인중개사' ||
      t === '전담 부동산중개법인' ||
      t === '크리딜 파트너 중개법인' ||
      t.includes('확인 중')
    ) {
      return '';
    }
    return t;
  };

  const docBrokerContact = (imItem.broker_contact || basicFacts?.brokerOffice || imItem.broker) as
    | Record<string, any>
    | undefined;
  const resolvedBrokerName =
    cleanBrokerStr(imItem.brokerName) ||
    cleanBrokerStr(brokerProfile?.displayName) ||
    cleanBrokerStr(brokerProfile?.display_name) ||
    cleanBrokerStr(docBrokerContact?.brokerName) ||
    cleanBrokerStr(docBrokerContact?.representative) ||
    cleanBrokerStr(docBrokerContact?.displayName) ||
    cleanBrokerStr(docBrokerContact?.name) ||
    '';
  const resolvedBrokerageName =
    cleanBrokerStr(imItem.brokerageName) ||
    cleanBrokerStr(brokerProfile?.company) ||
    cleanBrokerStr(docBrokerContact?.brokerageName) ||
    cleanBrokerStr(docBrokerContact?.company) ||
    cleanBrokerStr(docBrokerContact?.name) ||
    '';
  const resolvedBrokerPhone =
    cleanBrokerStr(imItem.brokerPhone) ||
    cleanBrokerStr(brokerProfile?.phone) ||
    cleanBrokerStr(docBrokerContact?.brokerPhone) ||
    cleanBrokerStr(docBrokerContact?.phone) ||
    '';
  const resolvedBrokerRegNo =
    cleanBrokerStr(imItem.brokerRegNo) ||
    cleanBrokerStr(brokerProfile?.registrationNo) ||
    cleanBrokerStr(docBrokerContact?.registrationNo) ||
    cleanBrokerStr(docBrokerContact?.registration_no) ||
    '';

  rec.ownerId = ownerId || undefined;
  rec.brokerProfile = {
    displayName: resolvedBrokerName,
    company: resolvedBrokerageName,
    phone: resolvedBrokerPhone,
    registrationNo: resolvedBrokerRegNo,
    slug: brokerProfile?.slug,
    photoUrl: brokerProfile?.photoUrl,
  };
  if (rec.basicImDoc?.facts) {
    rec.basicImDoc.facts.brokerOffice = {
      name: resolvedBrokerageName,
      representative: resolvedBrokerName,
      registrationNo: resolvedBrokerRegNo,
      phone: resolvedBrokerPhone,
    };
  }
  if (imItem.rentRollMeta ?? imItem.rent_roll_meta) {
    rec.rentRollMeta = imItem.rentRollMeta ?? imItem.rent_roll_meta;
  }
  if (imItem.expectedRentRollMeta ?? imItem.expected_rent_roll_meta) {
    rec.expectedRentRollMeta =
      imItem.expectedRentRollMeta ?? imItem.expected_rent_roll_meta;
  }
  if (rec.fullDocBody) {
    if (rec.rentRollMeta) {
      rec.fullDocBody.rent_roll_meta = rec.rentRollMeta;
    }
    if (rec.expectedRentRollMeta) {
      rec.fullDocBody.expected_rent_roll_meta = rec.expectedRentRollMeta;
    }
    if (rawHighlights.length > 0) {
      rec.fullDocBody.axios_highlights = rawHighlights;
    }
    rec.fullDocBody.broker_contact = {
      name: resolvedBrokerName,
      company: resolvedBrokerageName,
      phone: resolvedBrokerPhone,
      registration_no: resolvedBrokerRegNo,
      brokerName: resolvedBrokerName,
      brokerageName: resolvedBrokerageName,
      brokerPhone: resolvedBrokerPhone,
      registrationNo: resolvedBrokerRegNo,
      ...(resolvedClosingLine
        ? { closingLine: resolvedClosingLine, closing_line: resolvedClosingLine }
        : {}),
    };
    rec.docBody = rec.fullDocBody;
  }

  saveQuickImRecord(rec);
  return rec;
}

export function isDraftImUpsertEvent(meta: Record<string, any> | null | undefined): boolean {
  if (!meta || typeof meta !== 'object') return false;
  const imItem =
    meta.im_item && typeof meta.im_item === 'object' ? (meta.im_item as Record<string, any>) : {};
  return (
    meta.status === 'draft' ||
    imItem.status === 'draft' ||
    imItem.hasUnpublishedEdits === true ||
    meta.hasUnpublishedEdits === true
  );
}

export async function resolveOrSynthesizeQuickImRecord(
  buildingId: string,
  supabase?: any,
  docId?: string | null,
  opts?: { publishedOnly?: boolean; ownerId?: string }
): Promise<StoredQuickImRecord | null> {
  const publishedOnly = Boolean(opts?.publishedOnly);
  const ownerId = opts?.ownerId ? String(opts.ownerId).trim() : undefined;
  const rawMemory = isVitestStoreEnabled()
    ? (docId ? getQuickImRecord(docId) : null) || getQuickImRecord(buildingId)
    : null;
  const fromMemory =
    rawMemory && (!ownerId || !rawMemory.ownerId || rawMemory.ownerId === ownerId)
      ? rawMemory
      : null;

  let dbClient = supabase;
  if (!dbClient) {
    try {
      const { createServiceClient } = await import('@/lib/supabase/service');
      dbClient = createServiceClient();
    } catch {
      dbClient = null;
    }
  }

  if (dbClient && typeof dbClient.from === 'function') {
    let skipSharedDemoUnscopedLookup = false;
    try {
      const { getWorkspaceItemByAnyId, DEMO_SEED_LEGACY_IDS } = await import(
        '@/lib/workspace/workspace-repository'
      );
      const isSharedDemoSeed =
        DEMO_SEED_LEGACY_IDS.has(String(buildingId || '').trim()) ||
        (docId ? DEMO_SEED_LEGACY_IDS.has(String(docId).trim()) : false);
      skipSharedDemoUnscopedLookup = isSharedDemoSeed && !ownerId;

      const cleanBid = String(buildingId || '').trim();
      const altImBid = cleanBid
        ? cleanBid.startsWith('im-')
          ? cleanBid.slice(3)
          : `im-${cleanBid}`
        : '';
      const wsItem = skipSharedDemoUnscopedLookup
        ? null
        : (await getWorkspaceItemByAnyId(dbClient, cleanBid, 'im', ownerId).catch(() => null)) ||
          (altImBid
            ? await getWorkspaceItemByAnyId(dbClient, altImBid, 'im', ownerId).catch(() => null)
            : null) ||
          (docId ? await getWorkspaceItemByAnyId(dbClient, docId, 'im', ownerId).catch(() => null) : null) ||
          (await getWorkspaceItemByAnyId(dbClient, cleanBid, 'dealcard', ownerId).catch(() => null));
      if (wsItem) {
        if (wsItem.deletedAt || wsItem.status === 'archived') {
          return null;
        }
        if (publishedOnly && (wsItem.status === 'draft' || !wsItem.publishedSnapshot)) {
          return null;
        }
        const payloadSource = publishedOnly
          ? wsItem.publishedSnapshot || {}
          : wsItem.publishedSnapshot || wsItem.draftPayload || {};
        if (payloadSource.imItem || payloadSource.address || payloadSource.buildingName || payloadSource.title || payloadSource.ssot_summary) {
          const itemObj: Record<string, any> = {
            ...(payloadSource.imItem || payloadSource),
            id: wsItem.id,
            buildingId: wsItem.buildingId || wsItem.legacyId || wsItem.id,
            ownerId: wsItem.ownerId,
            address: payloadSource.address || payloadSource.resolved_address || wsItem.address,
            title: payloadSource.title || payloadSource.buildingName || wsItem.title,
          };
          const rec = synthesizeQuickRecordFromImItem(
            buildingId,
            itemObj,
            payloadSource.brokerProfile || null,
            wsItem.updatedAt,
            wsItem.ownerId
          );
          if (wsItem.revokedAt || wsItem.status === 'revoked') {
            rec.isRevoked = true;
          }
          if (wsItem.correctionNotice) {
            rec.correctionNotice = wsItem.correctionNotice;
          }
          return rec;
        }
      }
    } catch {
      // Non-blocking fallback to legacy activity_events
    }

    if (!skipSharedDemoUnscopedLookup) {
      try {
        let evQ: any = dbClient
          .from('activity_events')
          .select('actor_id, entity_id, event_type, metadata, created_at')
          .in('event_type', [
            'im_upserted',
            'im_deleted',
            'im_restored',
            'dealcard_upserted',
            'dealcard_deleted',
            'dealcard_restored',
          ]);
        if (ownerId && typeof evQ.eq === 'function') {
          evQ = evQ.eq('actor_id', ownerId);
        }
      const safeToken = /^[A-Za-z0-9_.:-]+$/.test(buildingId);
      if (typeof evQ.or === 'function' && safeToken) {
        if (isUuid(buildingId)) {
          evQ = evQ.or(
            `entity_id.eq.${buildingId},metadata->>building_id.eq.${buildingId},metadata->>im_id.eq.${buildingId},metadata->im_item->>id.eq.${buildingId},metadata->im_item->>buildingId.eq.${buildingId}`
          );
        } else {
          evQ = evQ.or(
            `metadata->>building_id.eq.${buildingId},metadata->>im_id.eq.${buildingId},metadata->im_item->>id.eq.${buildingId},metadata->im_item->>buildingId.eq.${buildingId}`
          );
        }
      }
      const { data: imEvents } = await evQ
        .order('created_at', { ascending: false })
        .limit(30);

      if (Array.isArray(imEvents)) {
        let pendingCard4Update: {
          card4: Card4Data;
          ownerId?: string;
          brokerProfile?: StoredQuickImRecord['brokerProfile'];
        } | null = null;

        for (const ev of imEvents) {
          const meta = (ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {}) as Record<string, any>;
          const evEntityId = String(ev.entity_id || '');
          const evBId = String(meta.building_id || '');
          const evImId = String(meta.im_id || meta.im_item?.id || '');
          const evItemBid = String(meta.im_item?.buildingId || '');
          if (
            evEntityId !== buildingId &&
            evBId !== buildingId &&
            evImId !== buildingId &&
            evItemBid !== buildingId &&
            (!docId || (evEntityId !== docId && evBId !== docId && evImId !== docId))
          ) {
            continue;
          }
          if (ev.event_type === 'im_deleted' || ev.event_type === 'dealcard_deleted') {
            if (!pendingCard4Update) {
              deleteQuickImRecord(buildingId);
              return null;
            }
            break;
          }
          if (
            (ev.event_type === 'dealcard_upserted' || ev.event_type === 'dealcard_restored') &&
            meta.card4 &&
            !pendingCard4Update
          ) {
            if (publishedOnly && meta.status === 'draft') {
              continue;
            }
            pendingCard4Update = {
              card4: meta.card4 as Card4Data,
              ownerId: ev.actor_id || undefined,
              brokerProfile: meta.broker_profile as StoredQuickImRecord['brokerProfile'] | undefined,
            };
            continue;
          }
          if ((ev.event_type === 'im_upserted' || ev.event_type === 'im_restored') && meta.im_item) {
            if (publishedOnly && ev.event_type === 'im_upserted' && isDraftImUpsertEvent(meta)) {
              continue;
            }
            const itemToSynthesize: Record<string, any> = {
              ...(meta.im_item as Record<string, any>),
            };
            if (ev.actor_id && !itemToSynthesize.ownerId) {
              itemToSynthesize.ownerId = ev.actor_id;
            }
            const hasExplicitPhotos =
              Array.isArray(itemToSynthesize.photos) && itemToSynthesize.photos.length > 0;
            if (!hasExplicitPhotos) {
              const targetBldUuid = isUuid(buildingId)
                ? buildingId
                : isUuid(evBId)
                ? evBId
                : isUuid(evItemBid)
                ? evItemBid
                : null;
              if (targetBldUuid) {
                try {
                  let docQuery: any = dbClient
                    .from('document_objects')
                    .select('id, status, photos:body->photos, photos_v2:body->photos_v2, photo_urls:body->photo_urls')
                    .eq('building_id', targetBldUuid)
                    .in('document_type', ['mobile_im', 'im_lite', 'im_lite_draft']);
                  if (publishedOnly && typeof docQuery?.in === 'function') {
                    docQuery = docQuery.in('status', ['published', 'broker_reviewed', 'shared_external']);
                  }
                  const { data: docRows } = await docQuery
                    .order('created_at', { ascending: false })
                    .limit(5);
                  if (Array.isArray(docRows)) {
                    for (const dr of docRows) {
                      const candPhotos = Array.isArray((dr as any).photos_v2) && (dr as any).photos_v2.length > 0
                        ? (dr as any).photos_v2
                        : Array.isArray((dr as any).photos) && (dr as any).photos.length > 0
                        ? (dr as any).photos
                        : Array.isArray((dr as any).photo_urls)
                        ? (dr as any).photo_urls.map((u: string) => ({ url: u }))
                        : [];
                      const realPhotos = candPhotos.filter((p: any) => {
                        const u = typeof p === 'string' ? p : String(p?.url || '');
                        return u.trim().length > 0 && !u.startsWith('/test-images/') && !u.startsWith('blob:');
                      });
                      if (realPhotos.length > 0) {
                        itemToSynthesize.photos = realPhotos;
                        break;
                      }
                    }
                  }
                } catch {
                  // Non-blocking
                }
              }
            }
            const synthesized = synthesizeQuickRecordFromImItem(
              buildingId,
              itemToSynthesize,
              meta.broker_profile as Record<string, any> | undefined,
              ev.created_at,
              ev.actor_id
            );
            if (pendingCard4Update) {
              return (
                updateQuickImCard4(buildingId, pendingCard4Update.card4, {
                  ownerId: pendingCard4Update.ownerId,
                  brokerProfile: pendingCard4Update.brokerProfile,
                }) || synthesized
              );
            }
            return synthesized;
          }
        }

        if (pendingCard4Update) {
          const updated = updateQuickImCard4(buildingId, pendingCard4Update.card4, {
            ownerId: pendingCard4Update.ownerId,
            brokerProfile: pendingCard4Update.brokerProfile,
          });
          if (updated) return updated;
        }
      }
      } catch {
        // Non-blocking fallback to in-memory seed
      }
    }
  }

  if (
    publishedOnly &&
    fromMemory &&
    ((fromMemory as any).status === 'draft' || (fromMemory as any).hasUnpublishedEdits === true)
  ) {
    return null;
  }

  return fromMemory;
}

export function updateQuickImCard4(
  idOrDocId: string,
  card4: Card4Data,
  opts?: {
    ownerId?: string;
    brokerProfile?: StoredQuickImRecord['brokerProfile'];
  }
): StoredQuickImRecord | null {
  const isValidCard4 =
    typeof card4?.region === 'string' &&
    typeof card4?.use === 'string' &&
    typeof card4?.priceBand === 'string' &&
    Array.isArray(card4?.points) &&
    (card4.region.trim().length > 0 ||
      card4.use.trim().length > 0 ||
      card4.priceBand.trim().length > 0 ||
      card4.points.some((p) => typeof p === 'string' && p.trim().length > 0));

  const existing = getQuickImRecord(idOrDocId);
  if (!existing) {
    if (!isValidCard4) {
      return null;
    }
    const now = new Date().toISOString();
    const pts: [string, string, string] = [
      card4.points[0] || '',
      card4.points[1] || '',
      card4.points[2] || '',
    ];
    const gfaSqm =
      typeof card4.gfaPyung === 'number' && card4.gfaPyung > 0
        ? Math.round(pyeongToM2(card4.gfaPyung) * 10) / 10
        : 0;
    const landAreaSqm =
      typeof card4.landAreaPyung === 'number' && card4.landAreaPyung > 0
        ? Math.round(pyeongToM2(card4.landAreaPyung) * 10) / 10
        : 0;
    const synthesized = buildSeedRecord({
      buildingId: idOrDocId,
      documentId: `im-doc-${idOrDocId}`,
      address: card4.region || '',
      buildingName: `${card4.region || ''} ${card4.use || ''}`.trim() || '상업용 매물',
      region: card4.region || '',
      use: card4.use || '근린생활시설',
      priceBand: card4.priceBand || '가격 협의',
      askingPriceManwon: 0,
      posture: card4.posture || 'income',
      points: pts,
      gfaSqm,
      landAreaSqm,
      zoning: '',
      completionDate: '',
      floorsAbove: 0,
      floorsBelow: 0,
      isSynthesized: true,
      updatedAt: now,
      rentRoll: [],
    });
    synthesized.card4 = card4;
    synthesized.ownerId = opts?.ownerId;
    synthesized.brokerProfile = opts?.brokerProfile;
    if (synthesized.fullDocBody) {
      synthesized.fullDocBody.card4 = card4;
      synthesized.fullDocBody.ssot_summary = {
        ...(synthesized.fullDocBody.ssot_summary || {}),
        area_signal: card4.region || synthesized.fullDocBody.ssot_summary?.area_signal,
        asset_type: card4.use || synthesized.fullDocBody.ssot_summary?.asset_type,
        price_band: card4.priceBand || synthesized.fullDocBody.ssot_summary?.price_band,
      };
      synthesized.docBody = synthesized.fullDocBody;
    }
    saveQuickImRecord(synthesized);
    return synthesized;
  }

  if (!isValidCard4) {
    return null;
  }

  const now = new Date().toISOString();
  const nextFullDocBody = existing.fullDocBody
    ? {
        ...existing.fullDocBody,
        card4,
        ssot_summary: {
          ...(existing.fullDocBody.ssot_summary || {}),
          area_signal: card4.region || existing.fullDocBody.ssot_summary?.area_signal,
          asset_type: card4.use || existing.fullDocBody.ssot_summary?.asset_type,
          price_band: card4.priceBand || existing.fullDocBody.ssot_summary?.price_band,
        },
      }
    : existing.fullDocBody;
  const updated: StoredQuickImRecord = {
    ...existing,
    buildingName: `${card4.region} ${card4.use}`.trim(),
    ownerId: opts?.ownerId || existing.ownerId,
    brokerProfile: opts?.brokerProfile || existing.brokerProfile,
    card4,
    fullDocBody: nextFullDocBody,
    docBody: nextFullDocBody || existing.docBody,
    updatedAt: now,
  };
  saveQuickImRecord(updated);
  return updated;
}

export function listAllQuickImRecords(): StoredQuickImRecord[] {
  const store = getStoreMap();
  const uniqueByBuilding = new Map<string, StoredQuickImRecord>();
  for (const val of store.values()) {
    if (val?.buildingId) {
      uniqueByBuilding.set(val.buildingId, val);
    }
  }
  return Array.from(uniqueByBuilding.values());
}

declare global {
  // eslint-disable-next-line no-var
  var __CRE_INBOX_STATE_STORE__: StoredInboxState | undefined;
}

function createEmptyInboxState(): StoredInboxState {
  return {
    revokedBuildings: {},
    correctionNotices: {},
    gateDecisions: {},
    callNotes: {},
    customClients: [],
    deletedDealCardIds: {},
    sentDealCardIds: {},
  };
}

export function getInboxState(): StoredInboxState {
  if (!isVitestStoreEnabled()) {
    return createEmptyInboxState();
  }
  if (!globalThis.__CRE_INBOX_STATE_STORE__) {
    globalThis.__CRE_INBOX_STATE_STORE__ = createEmptyInboxState();
  }
  return globalThis.__CRE_INBOX_STATE_STORE__;
}

export function saveInboxState(state: StoredInboxState): void {
  if (!isVitestStoreEnabled()) return;
  globalThis.__CRE_INBOX_STATE_STORE__ = state;
}

export function setBuildingRevokedState(
  buildingId: string,
  revoked: boolean,
  shareToken?: string
): StoredInboxState {
  const state = getInboxState();
  const now = new Date().toISOString();
  state.revokedBuildings[buildingId] = {
    revoked,
    revokedAt: now,
    shareToken,
  };
  saveInboxState(state);

  const quickRec = getQuickImRecord(buildingId);
  if (quickRec) {
    saveQuickImRecord({
      ...quickRec,
      isRevoked: revoked,
      updatedAt: now,
    });
  }
  return state;
}

export function setBuildingCorrectionNotice(
  buildingId: string,
  message: string | null
): StoredInboxState {
  const state = getInboxState();
  const now = new Date().toISOString();
  if (message) {
    state.correctionNotices[buildingId] = { message, updatedAt: now };
  } else {
    delete state.correctionNotices[buildingId];
  }
  saveInboxState(state);

  const quickRec = getQuickImRecord(buildingId);
  if (quickRec) {
    saveQuickImRecord({
      ...quickRec,
      correctionNotice: message ? { message, updatedAt: now } : null,
      updatedAt: now,
    });
  }
  return state;
}

export function recordGateDecision(
  threadOrRequestId: string,
  status: 'approved' | 'rejected' | 'pending',
  shareToken: string,
  buildingId?: string
): StoredInboxState {
  const state = getInboxState();
  if (status === 'pending') {
    delete state.gateDecisions[threadOrRequestId];
    if (buildingId) delete state.gateDecisions[buildingId];
  } else {
    state.gateDecisions[threadOrRequestId] = {
      status,
      shareToken,
      updatedAt: new Date().toISOString(),
      buildingId,
    };
  }
  saveInboxState(state);
  return state;
}

export function appendInboxCallNote(
  threadId: string,
  description: string,
  timestamp = '방금 전'
): StoredInboxState {
  const state = getInboxState();
  const existing = state.callNotes[threadId] || [];
  state.callNotes[threadId] = [
    { id: `note-${Date.now()}`, description, timestamp },
    ...existing,
  ];
  saveInboxState(state);
  return state;
}

export function upsertCustomInboxClient(client: {
  id?: string;
  ownerId?: string;
  clientName: string;
  clientGrade: 'VIP' | '일반' | '잠재';
  clientPhone: string;
  clientEmail?: string | null;
  transactionalBasis?: 'im_request' | 'property_inquiry' | 'tour_booking' | 'broker_manual' | null;
  budget: string;
  preferredRegion: string;
  buildingId: string;
  buildingTitle: string;
  newsletterSubscribed?: boolean;
}): StoredInboxState {
  const state = getInboxState();
  const id = client.id || `cli-${Date.now()}`;
  const existingIdx = state.customClients.findIndex((c) => c.id === id);
  const prev = existingIdx >= 0 ? state.customClients[existingIdx] : undefined;
  const entry = {
    id,
    ownerId: client.ownerId,
    clientName: client.clientName,
    clientGrade: client.clientGrade,
    clientPhone: client.clientPhone,
    clientEmail:
      client.clientEmail !== undefined
        ? (client.clientEmail?.trim() || null)
        : (prev?.clientEmail ?? null),
    transactionalBasis:
      client.transactionalBasis !== undefined
        ? client.transactionalBasis
        : (prev?.transactionalBasis ?? null),
    budget: client.budget,
    preferredRegion: client.preferredRegion,
    buildingId: client.buildingId,
    buildingTitle: client.buildingTitle,
    newsletterSubscribed: client.newsletterSubscribed ?? true,
    createdAt: prev?.createdAt ?? new Date().toISOString(),
  };
  if (existingIdx >= 0) {
    state.customClients[existingIdx] = entry;
  } else {
    state.customClients.unshift(entry);
  }
  saveInboxState(state);
  return state;
}

export function markDealCardDeleted(buildingId: string): void {
  if (!buildingId) return;
  const state = getInboxState();
  state.deletedDealCardIds = state.deletedDealCardIds || {};
  state.deletedDealCardIds[buildingId] = true;
  saveInboxState(state);
}

export function markDealCardRestored(buildingId: string): void {
  if (!buildingId) return;
  const state = getInboxState();
  if (state.deletedDealCardIds) {
    delete state.deletedDealCardIds[buildingId];
    saveInboxState(state);
  }
}

export function isDealCardDeleted(buildingId: string): boolean {
  if (!buildingId) return false;
  const state = getInboxState();
  return Boolean(state.deletedDealCardIds?.[buildingId]);
}

export function markDealCardSent(buildingId: string): void {
  if (!buildingId) return;
  const state = getInboxState();
  state.sentDealCardIds = state.sentDealCardIds || {};
  state.sentDealCardIds[buildingId] = true;
  saveInboxState(state);
}

export function isDealCardSent(buildingId: string): boolean {
  if (!buildingId) return false;
  const state = getInboxState();
  return Boolean(state.sentDealCardIds?.[buildingId]);
}
