import { generateFloorScaffolding, rankFloorTopDown } from "@/components/workspace/RentRollGrid";
import type { RentRollImportPayload } from "@/components/broker/rent-roll-importer";
import { toListTime } from "@/lib/workspace/list-date";
import { extractMemoExactAddressAndPrice } from "@/lib/deal-card/memo-pairing";
import type { RentRollRowItem, RentRollStatus } from "@/lib/rent-roll/tsv-parser";
import {
  formatKoreanCurrencyReadout,
  normalizeFloorName,
  parseManwonAmount,
} from "@/lib/rent-roll/tsv-parser";
import {
  computeRentFreeEffectiveYieldSummary,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { pyeongToM2 } from "@/domain/building/im-core/facts/area";
import type { BrokerExtrasFormState } from "@/domain/building/mobile-im/broker-extras";
import {
  formatImPublicTitle,
  maskBlindHighlightSpecProse,
  maskImAddressToDong,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import { collapseRepeatedBlindTenantPlaceholders } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import { stripTrailingKoreanParticle } from "@/lib/deal-card/memo-redaction-chips";
import { projectImDisplaySnapshot } from "@/domain/building/mobile-im/im-snapshot-projector";
import type { RentRollMeta } from "@/domain/building/mobile-im/rentroll-meta";
import type { EditorUnitTarget } from "@/components/workspace/preview-sync";
import type { ImFieldSourceMap, ImPublishedBaseline } from "../_lib/im-math-and-copy-helpers";

export type { RentRollRowItem, RentRollMeta, ImDisclosurePolicy };

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ImEditorTabKey =
  | "specs"
  | "rentroll"
  | "axios_brief"
  | "media_publish";

export type ImPostureFilterKey = "all" | "income" | "owner" | "value_dev";

export type ImHighlightFactTarget =
  | { kind: "current_yield" }
  | { kind: "cap_rate" }
  | { kind: "expected_yield" }
  | { kind: "total_rent" }
  | { kind: "expected_rent" }
  | { kind: "asking_price" }
  | { kind: "unit_rent"; floor?: string; unit?: string };

export interface ImHighlightFactBinding {
  token: string;
  target: ImHighlightFactTarget;
  boundValue?: number;
}

export interface ImHighlightStaleAcknowledgement {
  factRevision: string;
  basisLabel: string;
  acknowledgedAt: string;
  signature?: string;
}

export interface ImAxiosHighlight {
  id?: string;
  headline: string;
  brief: string;
  tone: "amber" | "sky" | "mint";
  bullets?: string[];
  factBindings?: ImHighlightFactBinding[];
  staleAcknowledgement?: ImHighlightStaleAcknowledgement;
}

export type ImPhotoSyncStatus =
  | "uploading"
  | "saved"
  | "inline_only"
  | "failed_budget"
  | "failed_upload";

export interface ImPhotoEntry {
  id?: string;
  name: string;
  url?: string;
  previewUrl?: string;
  dataUrl?: string;
  category?: string;
  caption?: string;
  isCover?: boolean;
  syncStatus?: ImPhotoSyncStatus;
  syncError?: string | null;
  fingerprint?: string;
}

export function getPhotoFileFingerprint(
  file: Pick<File, "name" | "size" | "lastModified">
): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export interface ImListItem {
  id: string;
  buildingId: string;
  canonicalId?: string;
  legacyId?: string;
  documentId?: string;
  draftDocumentId?: string;
  publishedBaseline?: ImPublishedBaseline;
  disclosurePolicy?: ImDisclosurePolicy;
  sellerContact?: { label: string; phone: string } | null;
  fieldSources?: ImFieldSourceMap;
  title: string;
  address: string;
  askingPriceManwon?: number;
  grossYieldPct: number;
  status: "draft" | "review" | "approved" | "published";
  versionLabel: string;
  updatedAt: string;
  updatedAtIso?: string;
  rentRoll?: RentRollRowItem[];
  expectedRentRoll?: RentRollRowItem[];
  rentRollMeta?: RentRollMeta;
  expectedRentRollMeta?: RentRollMeta;
  investmentPosture?: string;
  gfaSqm?: string;
  completionDate?: string;
  landAreaSqm?: string;
  zoning?: string;
  handoverNote?: string;
  pnu?: string;
  lat?: number;
  lng?: number;
  floorsAbove?: number;
  floorsBelow?: number;
  bcrPct?: number;
  farPct?: number;
  parkingTotal?: number;
  elevatorCount?: number;
  officialLandPricePerSqm?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parcels?: any[];
  closingLine?: string;
  mainPurpose?: string;
  photoNames?: string[];
  photos?: ImPhotoEntry[];
  brokerName?: string;
  brokerageName?: string;
  brokerPhone?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  brokerExtras?: Record<string, any>;
  brokerExtrasForm?: BrokerExtrasFormState;
  axiosHighlights?: ImAxiosHighlight[];
  ledgerApplied?: boolean;
  ledgerConflictCandidate?: {
    buildingName?: string;
    mainUsage?: string;
    mainPurpose?: string;
    zoningDistrict?: string;
    platAreaSqm?: number;
    landAreaSqm?: number;
    gfaSqm?: number;
    floorsAbove?: number;
    floorsBelow?: number;
    source?: string;
  } | null;
  properBuildingName?: string;
  isDirty?: boolean;
  hasUnpublishedEdits?: boolean;
  ownerUserId?: string;
  isSample?: boolean;
}

export interface BasicImSlideSummary {
  id?: string;
  no: string;
  title: string;
  summary: string;
  metric: string;
  unitId?: string;
}

export const IM_POSTURE_FILTER_TABS = [
  { id: "all", label: "전체" },
  { id: "income", label: "임대수익" },
  { id: "owner", label: "사옥용" },
  { id: "value_dev", label: "신축·개발" },
] as const;

export const DEFAULT_IM_AXIOS_HIGHLIGHTS: ImAxiosHighlight[] = [
  {
    id: "hl-1",
    headline: "역세권 도보 3분 코너 · 전 층 우량 임차인 만실 운영",
    brief:
      "지하철역 주동선 코너 입지로 유동인구 흡인력·상권 가시성 검증 · 1층 카페 및 상층부 오피스 장기 계약 기반 안정적 현금흐름 확보",
    tone: "amber",
  },
  {
    id: "hl-2",
    headline: "보증금 차감 순투자금 기준 연 4.2% · 현재 전 층 임대 중",
    brief:
      "보증금·월 임대료 구조 탄탄해 인수 즉시 안정적 임대 수익 확보 · 인근 유사 규모 근생빌딩 대비 합리적 임대료 수준으로 임차인 유지율 우수",
    tone: "sky",
  },
  {
    id: "hl-3",
    headline: "제3종일반주거지역 토지 가치 · 중장기 리모델링 여력",
    brief:
      "대지면적 420.5㎡ 반듯한 코너 토지 · 향후 외관 개선 및 업종 재구성 시 임대수익과 자산가치 동반 상승 기대",
    tone: "mint",
  },
];

export const BLANK_IM_HIGHLIGHTS: ImAxiosHighlight[] = [
  { id: "hl-1", headline: "", brief: "", tone: "amber", bullets: [] },
  { id: "hl-2", headline: "", brief: "", tone: "sky", bullets: [] },
  { id: "hl-3", headline: "", brief: "", tone: "mint", bullets: [] },
];

export const INITIAL_IM_LIST: ImListItem[] = [
  {
    id: "im-doc-01",
    buildingId: "bld-01",
    title: "마포구 서교동 꼬마빌딩",
    address: "서울특별시 마포구 서교동 395-166",
    pnu: "1144012000103950166",
    lat: 37.5503,
    lng: 126.9158,
    askingPriceManwon: 950000,
    grossYieldPct: 4.2,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: "2026-11-01T09:00:00.000Z",
    investmentPosture: "core_income",
    gfaSqm: "1450.2",
    completionDate: "2018-06-15",
    landAreaSqm: "420.5",
    zoning: "제3종일반주거지역",
    handoverNote: "잔금 시 전층 명도 조건 협의 완료",
    axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
    photoNames: [],
    isSample: true,
    rentRoll: [
      {
        id: "r-b1",
        floor: "B1",
        unit: "B101호",
        use: "스튜디오/창고",
        depositManwon: 5000,
        monthlyRentManwon: 320,
        maintenanceManwon: 30,
        leaseExpiry: "27.05",
        status: "occupied",
      },
      {
        id: "r-1f",
        floor: "1F",
        unit: "101호",
        use: "프랜차이즈 카페",
        depositManwon: 10000,
        monthlyRentManwon: 1300,
        maintenanceManwon: 50,
        leaseExpiry: "28.03",
        status: "occupied",
      },
      {
        id: "r-2f",
        floor: "2F",
        unit: "201호",
        use: "IT 오피스",
        depositManwon: 7000,
        monthlyRentManwon: 800,
        maintenanceManwon: 40,
        leaseExpiry: "27.11",
        status: "occupied",
      },
      {
        id: "r-3f",
        floor: "3F",
        unit: "301호",
        use: "디자인 사무실",
        depositManwon: 8000,
        monthlyRentManwon: 800,
        maintenanceManwon: 40,
        leaseExpiry: "28.02",
        status: "occupied",
      },
    ],
  },
];

export const INITIAL_IM_IDS = new Set(INITIAL_IM_LIST.map((it) => it.id));
export const SAMPLE_SEED_IDS = new Set([
  "im-doc-01",
  "im-doc-02",
  "im-doc-03",
  "bld-01",
  "bld-02",
  "bld-03",
]);
export const IM_STORAGE_KEY = "credeal-w-im-v4";

export function isSampleSeedImItem(
  item?: Pick<ImListItem, "id" | "buildingId" | "address" | "isSample"> | null
): boolean {
  if (!item) return false;
  if (item.isSample === true) return true;
  if (item.isSample === false) return false;
  const matchesId =
    SAMPLE_SEED_IDS.has(item.id || "") ||
    SAMPLE_SEED_IDS.has(item.buildingId || "");
  if (!matchesId) return false;
  const addr = item.address || "";
  return addr.includes("서교동") || addr.includes("양평동");
}

function getImSortTier(item: ImListItem): number {
  if (isSampleSeedImItem(item)) return 2;
  const isDraftOrUnpublished =
    item.status !== "published" ||
    Boolean(item.hasUnpublishedEdits) ||
    Boolean(item.isDirty);
  return isDraftOrUnpublished ? 0 : 1;
}

/**
 * Sorts IM workspace items deterministically:
 *  Tier 0: User drafts & unpublished edits (newest first)
 *  Tier 1: User clean published IMs (newest first)
 *  Tier 2: Sample seeds (always at bottom)
 */
export function sortImWorkspaceItems(items: ImListItem[]): ImListItem[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const tierDiff = getImSortTier(a.item) - getImSortTier(b.item);
      if (tierDiff !== 0) return tierDiff;
      const tb = toListTime(b.item.updatedAtIso || b.item.updatedAt) ?? 0;
      const ta = toListTime(a.item.updatedAtIso || a.item.updatedAt) ?? 0;
      if (tb !== ta) return tb - ta;
      return a.idx - b.idx;
    })
    .map(({ item }) => item);
}

export function createBlankImItem(options?: {
  id?: string;
  buildingId?: string;
  updatedAt?: string;
  ownerUserId?: string | null;
  brokerName?: string;
  brokerageName?: string;
  brokerPhone?: string;
}): ImListItem {
  const stamp = Date.now();
  const newId = options?.id || `im-doc-${stamp}`;
  const resolvedUpdatedAt = options?.updatedAt ?? new Date().toISOString();
  return {
    id: newId,
    buildingId: options?.buildingId || `bld-${stamp}`,
    ...(options?.ownerUserId ? { ownerUserId: options.ownerUserId } : {}),
    title: "",
    address: "",
    askingPriceManwon: 0,
    grossYieldPct: 0,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: resolvedUpdatedAt,
    ...(resolvedUpdatedAt ? { updatedAtIso: resolvedUpdatedAt } : {}),
    investmentPosture: "core_income",
    gfaSqm: "",
    completionDate: "",
    landAreaSqm: "",
    zoning: "",
    handoverNote: "",
    photoNames: [],
    rentRoll: [],
    axiosHighlights: BLANK_IM_HIGHLIGHTS.map((h) => ({ ...h })),
    brokerName: options?.brokerName || "",
    brokerageName: options?.brokerageName || "",
    brokerPhone: options?.brokerPhone || "",
    isDirty: false,
    hasUnpublishedEdits: false,
    isSample: false,
  };
}

export function normalizePostureForSelector(raw?: string): string {
  if (!raw || raw === "core_income") return "income";
  if (raw === "owner_occupier") return "owner_occupied";
  return raw;
}

export function parseAskingManwonFromPriceBand(band?: string): number {
  if (!band || typeof band !== "string") return 0;
  const nums = band.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length === 0) return 0;
  const parsed = nums.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (parsed.length === 0) return 0;
  const avg = parsed.length >= 2 ? (parsed[0] + parsed[1]) / 2 : parsed[0];
  return band.includes("억") ? Math.round(avg * 10000) : Math.round(avg);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildImItemFromDealCardRecord(dc: any): ImListItem | null {
  if (!dc || typeof dc !== "object") return null;
  const targetBid = String(dc.id || dc.buildingId || "").trim();
  if (!targetBid) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c4 = (dc.card4 && typeof dc.card4 === "object" ? dc.card4 : {}) as Record<
    string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    any
  >;
  const exact =
    typeof dc.memoText === "string" && dc.memoText.trim()
      ? extractMemoExactAddressAndPrice(dc.memoText)
      : {};
  const gfaPyung = Number(c4.gfaPyung || 0);
  const landPyung = Number(c4.landAreaPyung || 0);
  const postureRaw = String(c4.posture || "");
  const posture =
    postureRaw === "owner_occupied"
      ? "owner_occupier"
      : postureRaw === "value_add"
      ? "development"
      : "core_income";
  const rawTitle = String(dc.title || "").trim();
  const resolvedTitle =
    exact.buildingName && !rawTitle.includes(exact.buildingName)
      ? `${String(c4.region || dc.region || "").trim()} ${exact.buildingName}`.trim() ||
        rawTitle ||
        String(c4.headline || "새 IM")
      : rawTitle || String(c4.headline || c4.region || "새 IM");
  const tones = ["amber", "sky", "mint"] as const;
  const hasCardPoints =
    Array.isArray(c4.points) &&
    c4.points.some((p: unknown) => typeof p === "string" && p.trim().length > 0);
  const resolvedHighlights: ImAxiosHighlight[] = hasCardPoints
    ? ([0, 1, 2] as const).map((idx) => ({
        headline: typeof c4.points[idx] === "string" ? c4.points[idx].trim() : "",
        brief: "",
        tone: tones[idx],
        bullets: [],
      }))
    : BLANK_IM_HIGHLIGHTS;
  const nowIso = new Date().toISOString();
  return {
    id: `im-${targetBid}`,
    buildingId: targetBid,
    title: resolvedTitle,
    address: exact.exactAddress || String(dc.address || c4.region || dc.region || ""),
    askingPriceManwon:
      exact.askingPriceManwon ??
      parseAskingManwonFromPriceBand(String(c4.priceBand || dc.priceBand || "")),
    grossYieldPct: 0,
    status: dc.status === "sent" || dc.status === "published" ? "published" : "draft",
    versionLabel: dc.status === "sent" || dc.status === "published" ? "v1 공개 중 ★" : "작성 중",
    updatedAt: nowIso,
    updatedAtIso: nowIso,
    investmentPosture: posture,
    gfaSqm: exact.gfaSqm
      ? String(exact.gfaSqm)
      : gfaPyung > 0
      ? String(Math.round(pyeongToM2(gfaPyung) * 10) / 10)
      : "",
    completionDate: exact.completionYear ? String(exact.completionYear) : "",
    landAreaSqm: exact.landAreaSqm
      ? String(exact.landAreaSqm)
      : landPyung > 0
      ? String(Math.round(pyeongToM2(landPyung) * 10) / 10)
      : "",
    zoning: exact.zoning || "",
    ...(exact.floorsAbove !== undefined ? { floorsAbove: exact.floorsAbove } : {}),
    ...(exact.floorsBelow !== undefined ? { floorsBelow: exact.floorsBelow } : {}),
    ...(exact.parkingCount !== undefined ? { parkingTotal: exact.parkingCount } : {}),
    handoverNote: "",
    axiosHighlights: resolvedHighlights,
    photoNames: [],
    rentRoll: generateFloorScaffolding(
      exact.floorsAbove ?? 3,
      exact.floorsBelow ?? 1
    ),
    isSample: false,
  };
}

const buildTestguideAssetUrl = (folder: string, filename: string): string =>
  `/api/public/testguide-assets/images/${encodeURIComponent(folder)}/${encodeURIComponent(filename)}`;

const KNOWN_TEST_ASSET_URLS: Record<string, string> = {
  "01_동교동_THEPARK_전면외관.jpg": buildTestguideAssetUrl("01_동교동_THEPARK", "01_동교동_THEPARK_전면외관.jpg"),
  "02_동교동_THEPARK_1층출입구.jpg": buildTestguideAssetUrl("01_동교동_THEPARK", "02_동교동_THEPARK_1층출입구.jpg"),
  "03_동교동_THEPARK_내부실내.png": buildTestguideAssetUrl("01_동교동_THEPARK", "03_동교동_THEPARK_내부실내.png"),
  "04_동교동_THEPARK_루프탑테라스.webp": buildTestguideAssetUrl("01_동교동_THEPARK", "04_동교동_THEPARK_루프탑테라스.webp"),
  "01_부천_동아빌딩_전면외관.jpg": buildTestguideAssetUrl("02_부천_동아빌딩", "01_부천_동아빌딩_전면외관.jpg"),
  "02_부천_동아빌딩_1층로비출입구.jpg": buildTestguideAssetUrl("02_부천_동아빌딩", "02_부천_동아빌딩_1층로비출입구.jpg"),
  "03_부천_동아빌딩_기준층내부실내.png": buildTestguideAssetUrl("02_부천_동아빌딩", "03_부천_동아빌딩_기준층내부실내.png"),
  "04_부천_동아빌딩_주차장설비.webp": buildTestguideAssetUrl("02_부천_동아빌딩", "04_부천_동아빌딩_주차장설비.webp"),
  "01_역삼동_여삼빌딩_전면외관.jpg": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "01_역삼동_여삼빌딩_전면외관.jpg"),
  "02_역삼동_여삼빌딩_메인로비.jpg": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "02_역삼동_여삼빌딩_메인로비.jpg"),
  "03_역삼동_여삼빌딩_오피스내부.png": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "03_역삼동_여삼빌딩_오피스내부.png"),
  "04_역삼동_여삼빌딩_지하주차장.webp": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "04_역삼동_여삼빌딩_지하주차장.webp"),
  "testguide/deal1/01_exterior.jpg": buildTestguideAssetUrl("01_동교동_THEPARK", "01_동교동_THEPARK_전면외관.jpg"),
  "testguide/deal1/02_entrance.jpg": buildTestguideAssetUrl("01_동교동_THEPARK", "02_동교동_THEPARK_1층출입구.jpg"),
  "testguide/deal1/03_interior.png": buildTestguideAssetUrl("01_동교동_THEPARK", "03_동교동_THEPARK_내부실내.png"),
  "testguide/deal1/04_rooftop.webp": buildTestguideAssetUrl("01_동교동_THEPARK", "04_동교동_THEPARK_루프탑테라스.webp"),
  "testguide/deal2/01_exterior.jpg": buildTestguideAssetUrl("02_부천_동아빌딩", "01_부천_동아빌딩_전면외관.jpg"),
  "testguide/deal2/02_lobby.jpg": buildTestguideAssetUrl("02_부천_동아빌딩", "02_부천_동아빌딩_1층로비출입구.jpg"),
  "testguide/deal2/03_interior.png": buildTestguideAssetUrl("02_부천_동아빌딩", "03_부천_동아빌딩_기준층내부실내.png"),
  "testguide/deal2/04_parking.webp": buildTestguideAssetUrl("02_부천_동아빌딩", "04_부천_동아빌딩_주차장설비.webp"),
  "testguide/deal3/01_exterior.jpg": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "01_역삼동_여삼빌딩_전면외관.jpg"),
  "testguide/deal3/02_lobby.jpg": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "02_역삼동_여삼빌딩_메인로비.jpg"),
  "testguide/deal3/03_interior.png": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "03_역삼동_여삼빌딩_오피스내부.png"),
  "testguide/deal3/04_parking.webp": buildTestguideAssetUrl("03_역삼동_여삼빌딩", "04_역삼동_여삼빌딩_지하주차장.webp"),
};

function stripDuplicateBrowserSuffix(filename: string): string {
  return filename.replace(/\s*\(\d+\)(?=\.[^.]+$)/, "").trim();
}

export function resolveKnownTestAssetUrl(nameOrUrl?: string | null): string | undefined {
  if (!nameOrUrl || typeof nameOrUrl !== "string") return undefined;
  const trimmed = nameOrUrl.trim();
  if (KNOWN_TEST_ASSET_URLS[trimmed]) return KNOWN_TEST_ASSET_URLS[trimmed];
  const legacyMatch = trimmed.match(/testguide\/deal[123]\/[^?#\s]+/);
  if (legacyMatch && KNOWN_TEST_ASSET_URLS[legacyMatch[0]]) {
    return KNOWN_TEST_ASSET_URLS[legacyMatch[0]];
  }
  const rawBase = trimmed.split(/[\\/]/).pop() || "";
  let decodedBase = rawBase;
  try {
    decodedBase = decodeURIComponent(rawBase);
  } catch {
    // ignore malformed URI sequence
  }
  for (const candidate of [
    rawBase,
    stripDuplicateBrowserSuffix(rawBase),
    decodedBase,
    stripDuplicateBrowserSuffix(decodedBase),
  ]) {
    if (!candidate) continue;
    if (KNOWN_TEST_ASSET_URLS[candidate]) {
      return KNOWN_TEST_ASSET_URLS[candidate];
    }
    if (/^dangsan_\d{2}_[^/\\]+\.(jpe?g|png|webp)$/i.test(candidate)) {
      return buildTestguideAssetUrl("v2-case04", candidate);
    }
    if (/^jamwon_\d{2}_[^/\\]+\.(jpe?g|png|webp)$/i.test(candidate)) {
      return buildTestguideAssetUrl("v2-case03", candidate);
    }
    if (/^seocho_\d{2}_[^/\\]+\.(jpe?g|png|webp)$/i.test(candidate)) {
      return buildTestguideAssetUrl("broker-case02", candidate);
    }
  }
  return undefined;
}

export function isRealUploadedPhotoUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || /testguide\/deal[123]\//.test(trimmed)) return false;
  return /^(https?:\/\/|data:image\/)/i.test(trimmed);
}

export function resolveRenderablePhotoSrc(pe?: Partial<ImPhotoEntry> | null): string | undefined {
  if (!pe) return undefined;
  if (pe.dataUrl && pe.dataUrl.startsWith("data:")) return pe.dataUrl;
  if (isRealUploadedPhotoUrl(pe.url)) return pe.url;
  if (isRealUploadedPhotoUrl(pe.previewUrl)) return pe.previewUrl;
  const healedKnown =
    resolveKnownTestAssetUrl(pe.url) ||
    resolveKnownTestAssetUrl(pe.previewUrl) ||
    resolveKnownTestAssetUrl(pe.name);
  if (healedKnown) return healedKnown;
  return pe.previewUrl || pe.url || undefined;
}

const BROKER_PLACEHOLDERS = new Set([
  "",
  "-",
  "—",
  "담당 공인중개사",
  "담당 중개법인 (확인 중)",
  "담당 중개법인",
  "전담 중개사무소",
  "미등록",
]);

export function cleanBrokerPlaceholder(val?: string | null): string {
  if (!val || typeof val !== "string") return "";
  const t = val.trim();
  return BROKER_PLACEHOLDERS.has(t) ? "" : t;
}

export function formatPhoneHyphen(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return raw;
  if (digits.startsWith("02")) {
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    if (digits.length <= 9) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}`;
  }
  if (digits.length <= 3) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length <= 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
}

export function sanitizePhotoCaptionPrefix(raw: string): string {
  return String(raw || "")
    .replace(/\.[^.]+$/, "")
    .replace(
      /^(?:(?:v\d+|ver\d+|case\d+|deal\d+|img|dsc|pic|photo|shot)[_-\s]*\d*[_-\s]*|\d+[_-\s]*)+/i,
      ""
    )
    .replace(/^(외관|내부|전경|실내)[_-\s]+(?=(외관|내부|전경|실내))/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s*(세로형|가로형)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function inferPhotoCategoryFromFilename(
  filename: string,
  idx: number
): { category: string; caption: string } {
  void idx;
  const base = sanitizePhotoCaptionPrefix(filename);
  if (/외관|전경|파사드|exterior|facade|front/i.test(filename)) {
    return { category: "exterior", caption: base || "건물 전면 외관" };
  }
  if (/로비|승강기홀|lobby/i.test(filename)) {
    return { category: "lobby", caption: base || "1층 메인 로비" };
  }
  if (/출입구|입구|entrance/i.test(filename)) {
    return { category: "entrance", caption: base || "1층 주출입구" };
  }
  if (/주차|설비|기계식|parking/i.test(filename)) {
    return { category: "parking", caption: base || "주차장 및 설비 현황" };
  }
  if (/옥상|루프탑|테라스|rooftop|terrace/i.test(filename)) {
    return { category: "rooftop", caption: base || "옥상 및 루프탑 테라스" };
  }
  if (/도면|평면도|floor.*plan/i.test(filename)) {
    return { category: "floor_plan", caption: base || "층별 건축 평면도" };
  }
  if (/내부|실내|오피스|기준층|interior|office/i.test(filename)) {
    return { category: "interior", caption: base || "기준층 실내 전용 공간" };
  }
  return {
    category: "general",
    caption: base || "",
  };
}

export const MAX_SINGLE_INLINE_DATA_URL_CHARS = 350_000;
export const MAX_TOTAL_INLINE_DATA_URL_CHARS = 1_600_000;
const MULTIPART_DIRECT_CEILING_BYTES = 3_800_000;

export function isHeicLikeFile(file: Pick<File, "name" | "type">): boolean {
  const mime = (file.type || "").toLowerCase().trim();
  if (
    mime === "image/heic" ||
    mime === "image/heif" ||
    mime === "image/heic-sequence" ||
    mime === "image/heif-sequence"
  ) {
    return true;
  }
  return /\.(heic|heif)$/i.test(file.name || "");
}

export function isSafeInlineImageDataUrl(u?: string | null): u is string {
  if (!u || typeof u !== "string") return false;
  if (u.length > MAX_SINGLE_INLINE_DATA_URL_CHARS) return false;
  return /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(u);
}

function readAndCompressPhotoFile(
  file: File,
  maxDim = 1280,
  quality = 0.8
): Promise<string> {
  return new Promise((resolve) => {
    if (typeof FileReader === "undefined") {
      resolve("");
      return;
    }
    const isJsdomEnv =
      typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
    if (!isJsdomEnv && isHeicLikeFile(file)) {
      resolve("");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve("");
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === "string" ? reader.result : "";
      if (
        !rawDataUrl ||
        typeof window === "undefined" ||
        typeof document === "undefined" ||
        isJsdomEnv
      ) {
        resolve(isSafeInlineImageDataUrl(rawDataUrl) ? rawDataUrl : "");
        return;
      }
      let settled = false;
      let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
      const done = (val: string) => {
        if (settled) return;
        settled = true;
        if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
        resolve(isSafeInlineImageDataUrl(val) ? val : "");
      };
      fallbackTimer = setTimeout(() => done(rawDataUrl), 10000);
      const img = new window.Image();
      img.onerror = () => done("");
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width || 1280;
          const h = img.naturalHeight || img.height || 853;
          const scale = Math.min(1, maxDim / Math.max(1, w, h));
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            done(rawDataUrl);
            return;
          }
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          let compressed = canvas.toDataURL("image/jpeg", quality);
          if (compressed.length > MAX_SINGLE_INLINE_DATA_URL_CHARS) {
            compressed = canvas.toDataURL("image/jpeg", 0.62);
          }
          done(
            compressed && compressed.startsWith("data:image/")
              ? compressed
              : rawDataUrl
          );
        } catch {
          done(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadCompressedPhotoIfPossible(
  dataUrl: string,
  name: string,
  buildingId?: string
): Promise<string | null> {
  if (
    !dataUrl ||
    !dataUrl.startsWith("data:image/") ||
    typeof window === "undefined" ||
    typeof fetch !== "function" ||
    (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || ""))
  ) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch("/api/broker/im/upload-photo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl, name, buildingId }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      url?: string;
    } | null;
    if (
      json?.ok &&
      typeof json.url === "string" &&
      /^https?:\/\//i.test(json.url)
    ) {
      return json.url;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function uploadRawPhotoFileToServer(
  file: File,
  buildingId?: string
): Promise<{ url: string | null; errorMessage?: string }> {
  if (
    typeof window === "undefined" ||
    typeof fetch !== "function" ||
    (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || ""))
  ) {
    return { url: null };
  }

  if (file.size > MULTIPART_DIRECT_CEILING_BYTES) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const signRes = await fetch("/api/broker/im/upload-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_signed_upload",
          name: file.name,
          buildingId,
          byteLength: file.size,
        }),
        signal: controller.signal,
      });
      const signJson = (await signRes.json().catch(() => null)) as {
        ok?: boolean;
        signedUrl?: string;
        tempPath?: string;
        message?: string;
      } | null;
      if (signRes.ok && signJson?.ok && signJson.signedUrl && signJson.tempPath) {
        const putRes = await fetch(signJson.signedUrl, {
          method: "PUT",
          headers: {
            "Content-Type": file.type || "application/octet-stream",
          },
          body: file,
          signal: controller.signal,
        });
        if (putRes.ok) {
          const finRes = await fetch("/api/broker/im/upload-photo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "finalize_uploaded_raw",
              tempPath: signJson.tempPath,
              name: file.name,
              buildingId,
            }),
            signal: controller.signal,
          });
          const finJson = (await finRes.json().catch(() => null)) as {
            ok?: boolean;
            url?: string;
            message?: string;
          } | null;
          if (finRes.ok && finJson?.ok && typeof finJson.url === "string") {
            return { url: finJson.url };
          }
          return { url: null, errorMessage: finJson?.message };
        }
      } else if (signRes.status === 413) {
        return {
          url: null,
          errorMessage: signJson?.message || "파일 용량이 25MB 제한을 초과했습니다.",
        };
      }
    } catch {
      // Fall through to multipart attempt
    } finally {
      clearTimeout(timer);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("name", file.name);
    if (buildingId) fd.append("buildingId", buildingId);
    const res = await fetch("/api/broker/im/upload-photo", {
      method: "POST",
      body: fd,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      url?: string;
      message?: string;
    } | null;
    if (
      res.ok &&
      json?.ok &&
      typeof json.url === "string" &&
      /^https?:\/\//i.test(json.url)
    ) {
      return { url: json.url };
    }
    return {
      url: null,
      errorMessage:
        res.status === 413
          ? "사진 파일 용량이 너무 커서 업로드하지 못했습니다."
          : json?.message,
    };
  } catch {
    return { url: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function processAndUploadPhotoFile(
  file: File,
  buildingId?: string
): Promise<{ dataUrl: string; remoteUrl: string | null; errorMessage?: string }> {
  const dataUrl = await readAndCompressPhotoFile(file);
  if (dataUrl) {
    const remoteUrl = await uploadCompressedPhotoIfPossible(
      dataUrl,
      file.name,
      buildingId
    );
    if (remoteUrl) {
      return { dataUrl, remoteUrl };
    }
    const rawUp = await uploadRawPhotoFileToServer(file, buildingId);
    return { dataUrl, remoteUrl: rawUp.url, errorMessage: rawUp.errorMessage };
  }
  const rawUp = await uploadRawPhotoFileToServer(file, buildingId);
  return { dataUrl: "", remoteUrl: rawUp.url, errorMessage: rawUp.errorMessage };
}

export function isPersistablePhotoUrl(u?: string | null): u is string {
  if (!u || typeof u !== "string" || u.startsWith("blob:")) return false;
  if (u.startsWith("data:")) return isSafeInlineImageDataUrl(u);
  return true;
}

export interface UploadedPhotoBatchItem {
  id?: string;
  name: string;
  dataUrl: string;
  remoteUrl: string | null;
  errorMessage?: string;
}

export function applyUploadedPhotoBatchResult(
  list: ImPhotoEntry[],
  resolvedList: UploadedPhotoBatchItem[]
): { entries: ImPhotoEntry[]; failedNames: string[] } {
  const failedNames: string[] = [];
  const entries = list.map((pe) => {
    const matched = resolvedList.find((r) =>
      pe.id && r.id ? r.id === pe.id : r.name === pe.name
    );
    if (!matched) return pe;
    const existingHttpUrl =
      pe.url && !pe.url.startsWith("data:") && !pe.url.startsWith("blob:")
        ? isRealUploadedPhotoUrl(pe.url)
          ? pe.url
          : resolveKnownTestAssetUrl(pe.url) || pe.url
        : undefined;
    const knownAsset = resolveKnownTestAssetUrl(pe.name);
    const persistentRemoteUrl = matched.remoteUrl || existingHttpUrl || knownAsset;
    const validInlineDataUrl = isSafeInlineImageDataUrl(matched.dataUrl)
      ? matched.dataUrl
      : undefined;
    const preferredPersistentUrl = persistentRemoteUrl || validInlineDataUrl;
    if (!preferredPersistentUrl) {
      failedNames.push(pe.name);
      const isOverSingleLimit = Boolean(
        matched.dataUrl &&
          matched.dataUrl.startsWith("data:image/") &&
          matched.dataUrl.length > MAX_SINGLE_INLINE_DATA_URL_CHARS
      );
      return {
        ...pe,
        syncStatus: (isOverSingleLimit ? "failed_budget" : "failed_upload") as ImPhotoSyncStatus,
        syncError:
          matched.errorMessage ||
          (isOverSingleLimit
            ? "단일 사진 인라인 용량 한도(350KB)를 초과해 서버 업로드가 필요합니다."
            : "사진 변환 또는 서버 업로드에 실패했습니다."),
      } as ImPhotoEntry;
    }
    if (
      pe.previewUrl?.startsWith("blob:") &&
      (matched.remoteUrl || validInlineDataUrl) &&
      typeof URL !== "undefined" &&
      typeof URL.revokeObjectURL === "function"
    ) {
      try {
        URL.revokeObjectURL(pe.previewUrl);
      } catch {
        // ignore revoke error in restricted environments
      }
    }
    const keepInlineDataUrl =
      !matched.remoteUrl && !isRealUploadedPhotoUrl(existingHttpUrl);
    return {
      ...pe,
      dataUrl: keepInlineDataUrl ? validInlineDataUrl : undefined,
      previewUrl: matched.remoteUrl || validInlineDataUrl || pe.previewUrl,
      url: preferredPersistentUrl,
      syncStatus: (persistentRemoteUrl ? "saved" : "inline_only") as ImPhotoSyncStatus,
      syncError: null,
    } as ImPhotoEntry;
  });
  return { entries, failedNames };
}

export function reorderPhotoEntryList(
  list: ImPhotoEntry[],
  fromIdx: number,
  toIdx: number
): ImPhotoEntry[] | null {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= list.length ||
    toIdx >= list.length ||
    fromIdx === toIdx
  ) {
    return null;
  }
  const next = [...list];
  // Preserve implicit cover (idx === 0) when reordering so the cover badge follows the photo (Slide 14)
  if (!next.some((p) => p.isCover === true) && next.length > 0) {
    next[0] = { ...next[0], isCover: true };
  }
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function mapRentRollImportPayloadToRows(
  payload: Pick<RentRollImportPayload, "floorLeases">
): RentRollRowItem[] {
  if (!Array.isArray(payload.floorLeases) || payload.floorLeases.length === 0) {
    return [];
  }
  const stamp = Date.now();
  return payload.floorLeases
    .map((r, idx): RentRollRowItem => {
      const rawLeaseState = String(r.lease_state ?? "").trim();
      const rawNote = String(r.note ?? "").trim();
      const isVacantState = rawLeaseState === "공실" || Boolean(r.is_vacant);
      const isOwnerState = rawLeaseState === "자가사용" || rawLeaseState === "자가";
      const isFreeState = rawLeaseState === "무상임대" || rawLeaseState === "무상";
      const isMergedState =
        rawLeaseState === "통합계약" || rawLeaseState === "다른 호실 통합계약";
      const isUnconfirmedState =
        rawLeaseState === "미확인" ||
        rawLeaseState === "임대 여부 미확인" ||
        /현황\s*미확인|임대\s*여부\s*미확인/.test(rawNote);
      const isZeroOutStatus =
        isVacantState || isOwnerState || isFreeState || isUnconfirmedState;
      const dep = isZeroOutStatus ? 0 : Number(r.deposit_manwon ?? 0);
      const rent = isZeroOutStatus ? 0 : Number(r.rent_manwon ?? 0);
      const mgmt = isZeroOutStatus ? 0 : Number(r.mgmt_fee_manwon ?? 0);
      let tenantNameTrimmed = r.tenant_name?.trim() || undefined;
      let tenantTypeTrimmed = r.tenant_type?.trim() || undefined;
      if (
        tenantTypeTrimmed &&
        tenantTypeTrimmed.includes("/") &&
        (!tenantNameTrimmed || tenantNameTrimmed === tenantTypeTrimmed)
      ) {
        const slashParts = tenantTypeTrimmed
          .split(/\s*\/\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (slashParts.length >= 2) {
          tenantTypeTrimmed = slashParts[0];
          tenantNameTrimmed = slashParts.slice(1).join(" / ");
        }
      } else if (!tenantTypeTrimmed && tenantNameTrimmed && tenantNameTrimmed.includes("/")) {
        const slashParts = tenantNameTrimmed
          .split(/\s*\/\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (slashParts.length >= 2) {
          tenantTypeTrimmed = slashParts[0];
          tenantNameTrimmed = slashParts.slice(1).join(" / ");
        }
      }
      const hasImportEvidence =
        dep > 0 ||
        rent > 0 ||
        mgmt > 0 ||
        Boolean(tenantNameTrimmed && tenantNameTrimmed !== "-" && tenantNameTrimmed !== "미확인") ||
        Boolean(
          tenantTypeTrimmed &&
            tenantTypeTrimmed !== "-" &&
            tenantTypeTrimmed !== "미확인" &&
            tenantTypeTrimmed !== "근린생활시설" &&
            tenantTypeTrimmed !== "업무시설"
        ) ||
        Boolean(r.lease_end && r.lease_end.trim() && r.lease_end.trim() !== "-") ||
        Boolean(r.contract_group?.trim());

      const resolvedStatus: RentRollStatus = isOwnerState
        ? "owner"
        : isVacantState
          ? "vacant"
          : isFreeState
            ? "free"
            : isMergedState
              ? "merged_contract"
              : isUnconfirmedState
                ? "unconfirmed"
                : rawLeaseState === "임대중" || rawLeaseState === "임차중" || hasImportEvidence
                  ? "occupied"
                  : "unconfirmed";

      const useLabel =
        tenantTypeTrimmed ||
        (resolvedStatus === "vacant"
          ? "공실"
          : resolvedStatus === "unconfirmed"
            ? "미확인"
            : "근린생활시설");
      const isProxyArea =
        Boolean(r.area_sqm_is_proxy) ||
        (r.area_sqm == null && typeof r.exclusive_area_sqm === "number" && r.exclusive_area_sqm > 0);
      return {
        id: `r-xlsx-${stamp}-${idx}`,
        floor: normalizeFloorName(r.floor || `${idx + 1}F`),
        unit: r.unit_label || "",
        use: useLabel,
        tenantName: tenantNameTrimmed,
        areaSqm: r.area_sqm ?? r.exclusive_area_sqm,
        exclusiveAreaSqm: r.exclusive_area_sqm,
        ...(isProxyArea ? { areaSqmIsProxy: true } : {}),
        ...(r.contract_group?.trim() ? { contractGroup: r.contract_group.trim() } : {}),
        ...(r.legal_basis ? { legalBasis: r.legal_basis } : {}),
        ...(r.first_contract_date?.trim()
          ? { firstContractDate: r.first_contract_date.trim() }
          : {}),
        note: r.note,
        depositManwon: dep,
        monthlyRentManwon: rent,
        maintenanceManwon: mgmt,
        leaseExpiry: r.lease_end || "-",
        status: resolvedStatus,
      };
    })
    .sort((a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor));
}

export interface PhotoSyncDropItem {
  id?: string;
  name: string;
  reason: "failed_budget" | "failed_upload";
  message: string;
}

export interface SanitizePhotosDetailedResult {
  synced: ImPhotoEntry[];
  dropped: PhotoSyncDropItem[];
  failedEntries: ImPhotoEntry[];
  totalInlineChars: number;
  budgetLimit: number;
}

export interface BuildPhotosPayloadItem {
  url: string;
  name: string;
  caption?: string;
  category: string;
  role?: "cover";
  isHero: boolean;
}

export interface BuildPhotosPayloadDetailedResult {
  payload: BuildPhotosPayloadItem[] | undefined;
  synced: BuildPhotosPayloadItem[];
  dropped: PhotoSyncDropItem[];
  failedEntries: ImPhotoEntry[];
  totalInlineChars: number;
  budgetLimit: number;
}

export function sanitizePhotosForSyncDetailed(
  entries: ImPhotoEntry[]
): SanitizePhotosDetailedResult {
  let inlineBudgetUsed = 0;
  const synced: ImPhotoEntry[] = [];
  const dropped: PhotoSyncDropItem[] = [];
  const failedEntries: ImPhotoEntry[] = [];

  for (const pe of entries) {
    if (pe.syncStatus === "failed_upload") {
      const message = pe.syncError || "사진 변환 또는 서버 업로드에 실패했습니다.";
      dropped.push({ id: pe.id, name: pe.name, reason: "failed_upload", message });
      failedEntries.push({ ...pe, syncStatus: "failed_upload", syncError: message });
      continue;
    }

    const directRealRemoteUrl =
      pe.url && isRealUploadedPhotoUrl(pe.url) && !pe.url.startsWith("data:")
        ? pe.url
        : pe.previewUrl &&
            isRealUploadedPhotoUrl(pe.previewUrl) &&
            !pe.previewUrl.startsWith("data:")
          ? pe.previewUrl
          : undefined;
    const nonDataPersistentUrl =
      directRealRemoteUrl ||
      (pe.url && !pe.url.startsWith("data:") && !pe.url.startsWith("blob:")
        ? resolveKnownTestAssetUrl(pe.url) || pe.url
        : undefined) ||
      resolveKnownTestAssetUrl(pe.name);

    if (nonDataPersistentUrl && isPersistablePhotoUrl(nonDataPersistentUrl)) {
      const rawDataCandidate =
        !directRealRemoteUrl &&
        isSafeInlineImageDataUrl(pe.dataUrl) &&
        inlineBudgetUsed + pe.dataUrl.length <= MAX_TOTAL_INLINE_DATA_URL_CHARS
          ? pe.dataUrl
          : !directRealRemoteUrl &&
            isSafeInlineImageDataUrl(pe.url) &&
            inlineBudgetUsed + pe.url.length <= MAX_TOTAL_INLINE_DATA_URL_CHARS
          ? pe.url
          : undefined;
      if (rawDataCandidate) {
        inlineBudgetUsed += rawDataCandidate.length;
      }
      const rawPreview =
        nonDataPersistentUrl ||
        rawDataCandidate ||
        (isPersistablePhotoUrl(pe.previewUrl)
          ? isRealUploadedPhotoUrl(pe.previewUrl)
            ? pe.previewUrl
            : resolveKnownTestAssetUrl(pe.previewUrl) || pe.previewUrl
          : undefined);
      const safePreview =
        nonDataPersistentUrl ||
        (isPersistablePhotoUrl(rawPreview) && !rawPreview?.startsWith("data:"))
          ? rawPreview
          : undefined;
      synced.push({
        ...(pe.id ? { id: pe.id } : {}),
        name: pe.name,
        url: nonDataPersistentUrl,
        ...(safePreview && safePreview !== nonDataPersistentUrl
          ? { previewUrl: safePreview }
          : {}),
        ...(rawDataCandidate ? { dataUrl: rawDataCandidate } : {}),
        category: pe.category,
        caption: pe.caption,
        ...(pe.isCover ? { isCover: true } : {}),
        ...(pe.fingerprint ? { fingerprint: pe.fingerprint } : {}),
        ...(pe.syncStatus === "uploading"
          ? { syncStatus: "uploading" as const }
          : { syncStatus: "saved" as const }),
      });
      continue;
    }

    const rawDataCandidate =
      (pe.dataUrl && pe.dataUrl.startsWith("data:") ? pe.dataUrl : undefined) ||
      (pe.url && pe.url.startsWith("data:") ? pe.url : undefined) ||
      (pe.previewUrl && pe.previewUrl.startsWith("data:") ? pe.previewUrl : undefined);

    if (rawDataCandidate) {
      const candidateStr: string = rawDataCandidate;
      if (!isSafeInlineImageDataUrl(rawDataCandidate)) {
        const isOverSingleLimit =
          candidateStr.startsWith("data:image/") &&
          candidateStr.length > MAX_SINGLE_INLINE_DATA_URL_CHARS;
        const reason: "failed_budget" | "failed_upload" = isOverSingleLimit
          ? "failed_budget"
          : "failed_upload";
        const message = isOverSingleLimit
          ? "단일 사진 인라인 용량 한도(350KB)를 초과해 저장되지 않았습니다."
          : "지원되지 않는 이미지 형식이거나 변환에 실패했습니다.";
        dropped.push({ id: pe.id, name: pe.name, reason, message });
        failedEntries.push({ ...pe, syncStatus: reason, syncError: message });
        continue;
      }
      if (inlineBudgetUsed + rawDataCandidate.length > MAX_TOTAL_INLINE_DATA_URL_CHARS) {
        const message =
          "인라인 사진 저장 한도(1.6MB)를 초과해 저장되지 않았습니다. 재시도하거나 목록에서 제외해 주세요.";
        dropped.push({ id: pe.id, name: pe.name, reason: "failed_budget", message });
        failedEntries.push({ ...pe, syncStatus: "failed_budget", syncError: message });
        continue;
      }
      inlineBudgetUsed += rawDataCandidate.length;
      synced.push({
        ...(pe.id ? { id: pe.id } : {}),
        name: pe.name,
        url: rawDataCandidate,
        dataUrl: rawDataCandidate,
        category: pe.category,
        caption: pe.caption,
        ...(pe.isCover ? { isCover: true } : {}),
        ...(pe.fingerprint ? { fingerprint: pe.fingerprint } : {}),
        syncStatus:
          pe.syncStatus === "uploading" ? ("uploading" as const) : ("inline_only" as const),
      });
      continue;
    }

    if (pe.syncStatus === "uploading") {
      // Upload is still in progress (blob: preview only); omit from synced payload without marking failed yet.
      continue;
    }

    const message = pe.syncError || "사진 파일이 저장 가능한 URL로 변환되지 않았습니다.";
    dropped.push({ id: pe.id, name: pe.name, reason: "failed_upload", message });
    failedEntries.push({ ...pe, syncStatus: "failed_upload", syncError: message });
  }

  return {
    synced,
    dropped,
    failedEntries,
    totalInlineChars: inlineBudgetUsed,
    budgetLimit: MAX_TOTAL_INLINE_DATA_URL_CHARS,
  };
}

export function sanitizePhotosForSync(entries: ImPhotoEntry[]): ImPhotoEntry[] {
  return sanitizePhotosForSyncDetailed(entries).synced;
}

export function buildPhotosPayloadDetailed(
  sourceEntries: ImPhotoEntry[]
): BuildPhotosPayloadDetailedResult {
  let inlineBudgetUsed = 0;
  const synced: BuildPhotosPayloadItem[] = [];
  const dropped: PhotoSyncDropItem[] = [];
  const failedEntries: ImPhotoEntry[] = [];

  const explicitCoverSourceIdx = sourceEntries.findIndex((p) => p.isCover === true);
  let syncedExplicitCoverIdx = -1;

  sourceEntries.forEach((pe, idx) => {
    if (pe.syncStatus === "failed_upload") {
      const message = pe.syncError || "사진 변환 또는 서버 업로드에 실패했습니다.";
      dropped.push({ id: pe.id, name: pe.name, reason: "failed_upload", message });
      failedEntries.push({ ...pe, syncStatus: "failed_upload", syncError: message });
      return;
    }

    const directRealRemoteUrl =
      pe.url && isRealUploadedPhotoUrl(pe.url) && !pe.url.startsWith("data:")
        ? pe.url
        : pe.previewUrl &&
            isRealUploadedPhotoUrl(pe.previewUrl) &&
            !pe.previewUrl.startsWith("data:")
          ? pe.previewUrl
          : undefined;
    const nonDataUrl =
      directRealRemoteUrl ||
      (pe.url && !pe.url.startsWith("data:") && !pe.url.startsWith("blob:")
        ? resolveKnownTestAssetUrl(pe.url) || pe.url
        : undefined);
    const rawCandidate =
      nonDataUrl ||
      pe.dataUrl ||
      (isPersistablePhotoUrl(pe.previewUrl) ? pe.previewUrl : undefined) ||
      (isPersistablePhotoUrl(pe.url) ? pe.url : undefined) ||
      resolveKnownTestAssetUrl(pe.name);

    if (!isPersistablePhotoUrl(rawCandidate)) {
      if (pe.syncStatus === "uploading") return;
      const rawData =
        (pe.dataUrl && pe.dataUrl.startsWith("data:") ? pe.dataUrl : undefined) ||
        (pe.url && pe.url.startsWith("data:") ? pe.url : undefined);
      const isOverSingleLimit = Boolean(
        rawData &&
          rawData.startsWith("data:image/") &&
          rawData.length > MAX_SINGLE_INLINE_DATA_URL_CHARS
      );
      const reason: "failed_budget" | "failed_upload" = isOverSingleLimit
        ? "failed_budget"
        : "failed_upload";
      const message =
        pe.syncError ||
        (isOverSingleLimit
          ? "단일 사진 인라인 용량 한도(350KB)를 초과해 발행할 수 없습니다."
          : "저장되지 않은 사진이 있습니다.");
      dropped.push({ id: pe.id, name: pe.name, reason, message });
      failedEntries.push({ ...pe, syncStatus: reason, syncError: message });
      return;
    }

    if (rawCandidate.startsWith("data:")) {
      if (inlineBudgetUsed + rawCandidate.length > MAX_TOTAL_INLINE_DATA_URL_CHARS) {
        const message =
          "인라인 사진 저장 한도(1.6MB)를 초과해 발행에 포함되지 않았습니다.";
        dropped.push({ id: pe.id, name: pe.name, reason: "failed_budget", message });
        failedEntries.push({ ...pe, syncStatus: "failed_budget", syncError: message });
        return;
      }
      inlineBudgetUsed += rawCandidate.length;
    }

    if (idx === explicitCoverSourceIdx) {
      syncedExplicitCoverIdx = synced.length;
    }
    synced.push({
      url: rawCandidate,
      name: pe.name,
      caption: pe.caption,
      category: pe.category || (idx === 0 ? "exterior" : "general"),
      role: undefined,
      isHero: false,
    });
  });

  if (synced.length > 0) {
    const resolvedHeroIdx = syncedExplicitCoverIdx >= 0 ? syncedExplicitCoverIdx : 0;
    synced[resolvedHeroIdx] = {
      ...synced[resolvedHeroIdx],
      role: "cover",
      isHero: true,
    };
  }

  return {
    payload: synced.length > 0 ? synced : undefined,
    synced,
    dropped,
    failedEntries,
    totalInlineChars: inlineBudgetUsed,
    budgetLimit: MAX_TOTAL_INLINE_DATA_URL_CHARS,
  };
}

export function buildPhotosPayloadFromEntries(sourceEntries: ImPhotoEntry[]) {
  return buildPhotosPayloadDetailed(sourceEntries).payload;
}

export function parseKrwInputToManwon(raw: string): number {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return 0;

  if (/[억천백만]/.test(trimmed)) {
    const normalized = trimmed.replace(/([\d.]+)\s*백\s*만?/g, (_, n) => {
      const v = parseFloat(n);
      return Number.isFinite(v) ? `${v * 100}만` : "";
    });
    return Math.round(parseManwonAmount(normalized).manwon);
  }

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return 0;
  const krw = Number(digits);
  if (!Number.isFinite(krw) || krw <= 0) return 0;
  return Math.round(krw / 10_000);
}

export function buildBasicImSlides(params: {
  cleanCoverTitle: string;
  address: string;
  askingPriceManwon: number;
  postureKoreanLabel: string;
  axiosHighlights: ImAxiosHighlight[];
  calculatedYield: number;
  expectedYieldPct?: number;
  expectedRentRollLength?: number;
  compCount?: number;
  compLocations?: string[];
  gfaSqm: string;
  completionDate: string;
  rentRollLength: number;
  landAreaSqm: string;
  zoning: string;
  totalDepositManwon: number;
  totalRentManwon: number;
  photoEntries: ImPhotoEntry[];
  closingLine?: string;
  handoverNote: string;
  brokerageName: string;
  brokerName: string;
  brokerPhone: string;
  disclosurePolicy?: ImDisclosurePolicy;
  rentRoll?: RentRollRowItem[];
  isYieldComputable?: boolean;
  yieldBlockReason?: string | null;
}): BasicImSlideSummary[] {
  const {
    cleanCoverTitle,
    address,
    askingPriceManwon,
    postureKoreanLabel,
    axiosHighlights,
    calculatedYield,
    expectedYieldPct = 0,
    expectedRentRollLength = 0,
    compCount = 0,
    compLocations = [],
    gfaSqm,
    completionDate,
    rentRollLength,
    landAreaSqm,
    zoning,
    totalDepositManwon,
    totalRentManwon,
    photoEntries,
    closingLine,
    handoverNote,
    brokerageName,
    brokerName,
    brokerPhone,
    disclosurePolicy,
    rentRoll,
    isYieldComputable,
    yieldBlockReason,
  } = params;
  const resolvedSlidePolicy = resolveImDisclosurePolicy(disclosurePolicy);
  const maskedSlideAddress = maskImAddressToDong(address, resolvedSlidePolicy);
  const publicSlideCoverTitle = formatImPublicTitle(cleanCoverTitle, resolvedSlidePolicy);
  const rrSum = rentRoll ? summarizeRentRollContracts(rentRoll) : null;
  const effectiveYieldComputable =
    typeof isYieldComputable === "boolean"
      ? isYieldComputable
      : rrSum
        ? rrSum.isYieldComputable && askingPriceManwon > totalDepositManwon
        : true;
  const hasSlideVacancyRow =
    Array.isArray(rentRoll) &&
    rentRoll.some(
      (r) => r.status === "vacant" || /^공실$/.test(String(r.tenantName || "").trim()),
    );
  const slideYieldBasis = [
    hasSlideVacancyRow ? "일부 공실" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const slideRfSummary = rentRoll
    ? computeRentFreeEffectiveYieldSummary(
        rentRoll,
        askingPriceManwon,
        totalDepositManwon,
      )
    : null;
  const hasSlideRentFreeEffective = Boolean(
    slideRfSummary?.hasRentFree &&
      slideRfSummary.effectiveYieldPct !== null &&
      calculatedYield > 0 &&
      Math.abs(slideRfSummary.effectiveYieldPct - calculatedYield) >= 0.01,
  );
  const isOwnerOccupiedDeck = /사옥/.test(String(postureKoreanLabel || ""));
  const isDevelopmentDeck = /개발|신축|가치/.test(String(postureKoreanLabel || ""));
  const hasEnteredActiveLeases = Boolean(rrSum && rrSum.activeLeaseContractCount > 0);
  const omitEmptyLeaseAndYieldSlides =
    (isOwnerOccupiedDeck || isDevelopmentDeck) && !hasEnteredActiveLeases;
  // Claude T2-08 (R7): Match deck-sequencer.ts — owner_occupied omits Yield slide (07) unless expectedRentRoll exists (8 slides total)
  const omitYieldSlide =
    omitEmptyLeaseAndYieldSlides ||
    (isOwnerOccupiedDeck && expectedRentRollLength === 0);

  const formatSqmComma = (rawSqm: string): string => {
    const clean = String(rawSqm || "").replace(/,/g, "").trim();
    const num = Number(clean);
    return Number.isFinite(num) && num > 0
      ? `${num.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
      : "";
  };
  const isBlindSlidePreview = Boolean(
    resolvedSlidePolicy.hideAddressDetail || resolvedSlidePolicy.hideBuildingName,
  );
  const rawSlideGfaNum = Number(String(gfaSqm || "").replace(/,/g, ""));
  const rawSlideLandNum = Number(String(landAreaSqm || "").replace(/,/g, ""));
  const slideSnapshot = projectImDisplaySnapshot(
    {
      address,
      disclosurePolicy: resolvedSlidePolicy,
      ssot_summary: {
        address,
        asking_price_manwon: askingPriceManwon,
        land_area_sqm: Number.isFinite(rawSlideLandNum) && rawSlideLandNum > 0 ? rawSlideLandNum : 0,
        total_gross_area_sqm: Number.isFinite(rawSlideGfaNum) && rawSlideGfaNum > 0 ? rawSlideGfaNum : 0,
        completion_date: completionDate,
      },
    },
    isBlindSlidePreview ? "blind" : "detailed",
  );
  const formattedSlideGfa =
    slideSnapshot.grossArea.sqm > 0
      ? isBlindSlidePreview
        ? slideSnapshot.grossArea.display
        : formatSqmComma(gfaSqm)
      : "";
  const formattedSlideLand =
    slideSnapshot.landArea.sqm > 0
      ? isBlindSlidePreview
        ? slideSnapshot.landArea.display
        : formatSqmComma(landAreaSqm)
      : "";
  const displaySlideCompletion = isBlindSlidePreview
    ? slideSnapshot.approvalDateDisplay === "-"
      ? ""
      : slideSnapshot.approvalDateDisplay
    : completionDate;
  const cleanLandPyNum = isBlindSlidePreview
    ? 0
    : (() => {
        const num = Number(String(landAreaSqm || "").replace(/,/g, ""));
        if (!Number.isFinite(num) || num <= 0) return 0;
        const rawPy = num * 0.3025;
        return Math.abs(rawPy - Math.round(rawPy)) < 0.05 ? Math.round(rawPy) : Math.round(rawPy * 10) / 10;
      })();

  const yieldMetricText = !effectiveYieldComputable
    ? isOwnerOccupiedDeck
      ? handoverNote || "잔금 시 전층 명도 · 사옥 단독 사용"
      : isDevelopmentDeck
        ? zoning
          ? `${zoning} · 신축부지 검토`
          : cleanLandPyNum > 0
            ? `대지 ${cleanLandPyNum.toLocaleString("ko-KR")}평 · 신축부지 검토`
            : "신축 개발 검토"
        : yieldBlockReason || "수익률 계산 대기 (금액 확인 필요)"
    : hasSlideRentFreeEffective
      ? `실투자 수익률 ${calculatedYield.toFixed(2)}%${slideYieldBasis ? ` · ${slideYieldBasis}` : ""} · ${slideRfSummary!.yieldRowLabel} ${slideRfSummary!.effectiveYieldPct!.toFixed(2)}%`
      : expectedYieldPct > 0
        ? `실투자 수익률 ${calculatedYield.toFixed(2)}%${slideYieldBasis ? ` · ${slideYieldBasis}` : ""} → 기대 ${expectedYieldPct.toFixed(2)}%`
        : `실투자 수익률 ${calculatedYield.toFixed(2)}%${slideYieldBasis ? ` · ${slideYieldBasis}` : ""}`;
  const slide6DepositSummaryText =
    rrSum && rrSum.activeLeaseContractCount > 0 && rrSum.confirmedDepositContractCount === 0
      ? "보증금 미입력 · 계산 대기"
      : rrSum && rrSum.hasAnyMissingDeposit
        ? `확인된 보증금 ${
            formatKoreanCurrencyReadout(totalDepositManwon).replace(/^=\s*/, "") || "0원"
          } (${rrSum.confirmedDepositContractCount}/${rrSum.activeLeaseContractCount}건)`
        : `보증금 합계 ${
            formatKoreanCurrencyReadout(totalDepositManwon).replace(/^=\s*/, "") || "0원"
          }`;
  const slide6RentMetricText =
    rrSum && rrSum.activeLeaseContractCount > 0 && rrSum.confirmedRentContractCount === 0
      ? "월세 미입력 · 수익률 계산 대기"
      : rrSum && rrSum.hasAnyMissingRent
        ? `확인된 월세 ${
            formatKoreanCurrencyReadout(totalRentManwon).replace(/^=\s*/, "") || "0원"
          } (${rrSum.confirmedRentContractCount}/${rrSum.activeLeaseContractCount}건)`
        : `월 임대수익 ${
            formatKoreanCurrencyReadout(totalRentManwon).replace(/^=\s*/, "") || "0원"
          }`;

  const sanitizeSlide2Summary = (rawSummary: string): string => {
    if (!rawSummary) return rawSummary;
    if (!isBlindSlidePreview && !resolvedSlidePolicy.hideTenantNames) return rawSummary;
    let out = rawSummary;
    for (const row of rentRoll || []) {
      const rawName = String(row.tenantName || "").trim();
      if (!rawName || rawName.length < 2 || /^(?:공실|자가사용|미확인|전세|월세|보증금|무상|임대|임대중|-)$/.test(rawName)) continue;
      const strippedArea = rawName.replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, "").trim();
      const coreBrand = stripTrailingKoreanParticle(strippedArea);
      const useLabel = String(row.use || "").trim();
      const repl = useLabel && useLabel !== "-" && useLabel !== rawName && useLabel !== coreBrand ? useLabel : "임차업종";
      for (const tok of [rawName, strippedArea, coreBrand]) {
        if (tok.length >= 2 && !/^(?:공실|자가사용|미확인|전세|월세|보증금|무상|임대|임대중|-)$/.test(tok)) {
          out = replaceTenantBrandInKoreanProse(out, tok, repl);
        }
      }
    }
    out = out.replace(/임차인\s+[가-힣A-Za-z0-9]{2,20}/g, "임차업종");
    out = collapseRepeatedBlindTenantPlaceholders(out);
    if (isBlindSlidePreview) {
      out = maskBlindHighlightSpecProse(out);
    }
    return out;
  };

  const rawBodySlides: Array<Omit<BasicImSlideSummary, "no">> = [
    {
      id: "02",
      unitId: "im-unit-highlights",
      title: "요약",
      summary: sanitizeSlide2Summary(
        axiosHighlights[0]?.headline ||
          (askingPriceManwon > 0
            ? `희망 매매가 ${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}`
            : "희망 매매가 미입력"),
      ),
      metric: yieldMetricText,
    },
    {
      id: "03",
      unitId: "im-unit-building",
      title: "물건 개요",
      summary: [
        formattedSlideGfa ? `연면적 ${formattedSlideGfa}` : "연면적 확인 중",
        displaySlideCompletion ? `사용승인일 ${displaySlideCompletion}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      metric:
        rentRollLength > 0
          ? `${rentRollLength}개 층 구분`
          : isOwnerOccupiedDeck
            ? "전층 단독 사옥 구성"
            : isDevelopmentDeck
              ? "기존 건물 현황 · 신축 검토"
              : "건물 제원 요약",
    },
    {
      id: "04",
      unitId: "im-unit-location",
      title: "입지 정보",
      summary: maskedSlideAddress || "주소 미입력",
      metric: "교통 접근성 및 배후 상권",
    },
    {
      id: "05",
      unitId: "im-unit-land",
      title: "토지 정보",
      summary: `대지면적 ${formattedSlideLand || "확인 중"}`,
      metric:
        zoning ||
        (cleanLandPyNum > 0
          ? `약 ${cleanLandPyNum.toLocaleString("ko-KR")}평`
          : "토지 제원 확인 중"),
    },
    ...(omitEmptyLeaseAndYieldSlides
      ? []
      : [
          {
            id: "06",
            unitId: "im-unit-rentroll" as const,
            title: "층별 임대차 현황",
            summary: slide6DepositSummaryText,
            metric: slide6RentMetricText,
          },
        ]),
    ...(expectedRentRollLength > 0
      ? [
          {
            id: "06-2",
            unitId: "im-unit-rentroll" as const,
            title: "기대수익률 임대차 현황",
            summary: `정상화 가정 ${expectedRentRollLength}개 호실 기준`,
            metric:
              expectedYieldPct > 0
                ? `기대수익률 연 ${expectedYieldPct.toFixed(2)}%`
                : "조건 조정 반영",
          },
        ]
      : []),
    ...(omitYieldSlide
      ? []
      : [
          {
            id: "07",
            unitId: "im-unit-yield" as const,
            title: "수익률 분석",
            summary:
              askingPriceManwon > 0 && askingPriceManwon <= totalDepositManwon
                ? "매매가 ≤ 보증금 · 실투자금 분모 확인 필요"
                : `보증금 차감 실투자금 ${
                    formatKoreanCurrencyReadout(
                      Math.max(0, (askingPriceManwon || 0) - totalDepositManwon)
                    ).replace(/^=\s*/, "") || "0원"
                  }`,
            metric: !effectiveYieldComputable
              ? yieldBlockReason || "계산 대기"
              : hasSlideRentFreeEffective
                ? `실투자 ${calculatedYield.toFixed(2)}% · ${slideRfSummary!.yieldRowLabel} ${slideRfSummary!.effectiveYieldPct!.toFixed(2)}%`
                : expectedYieldPct > 0
                  ? `실투자 ${calculatedYield.toFixed(2)}% · 기대 ${expectedYieldPct.toFixed(2)}%`
                  : `실투자 ${calculatedYield.toFixed(2)}%`,
          },
        ]),
    ...(compCount > 0
      ? [
          {
            id: "08",
            unitId: "im-unit-comps",
            title: "인근 실거래 비교",
            summary: (() => {
              const parts = address.split(" ").filter(Boolean);
              const gu = parts.find((p) => /구$/.test(p)) || parts[1] || "";
              const dong = parts.find((p) => /동\d*가?$/.test(p)) || parts[2] || "";
              const validLocs = (compLocations || []).filter((l) => Boolean(l && l.trim()));
              const hasOtherDong =
                Boolean(dong) &&
                validLocs.length > 0 &&
                validLocs.some((l) => !l.includes(dong));
              if (hasOtherDong && gu) {
                return `${dong} 인근 ${gu} 실거래 ${compCount}건 비교`;
              }
              return `${[gu, dong].filter(Boolean).join(" ") || "인근"} 실거래 ${compCount}건 비교`;
            })(),
            metric:
              askingPriceManwon > 0
                ? `희망 매매가 ${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}`
                : "희망 매매가 미입력",
          },
        ]
      : []),
    ...(() => {
      const isUnclassifiedEntry = (pe: ImPhotoEntry) => {
        const cat = String(pe.category || "").toLowerCase().trim();
        return cat === "general" || cat === "unclassified" || cat === "";
      };
      const isExtEntry = (pe: ImPhotoEntry, idx: number) => {
        const cat = String(pe.category || "").toLowerCase();
        if (cat === "exterior" || cat === "surrounding") return true;
        if (!cat && idx === 0) return true;
        return false;
      };
      const extEntries = photoEntries.filter((p, idx) => isExtEntry(p, idx));
      const intEntries = photoEntries.filter(
        (p, idx) => !isExtEntry(p, idx) && !isUnclassifiedEntry(p)
      );
      const extCaptions = extEntries
        .map((p) => sanitizePhotoCaptionPrefix(p.caption || "").trim())
        .filter(Boolean);
      const intCaptions = intEntries
        .map((p) => sanitizePhotoCaptionPrefix(p.caption || "").trim())
        .filter(Boolean);
      const allCaptions = photoEntries
        .map((p) => sanitizePhotoCaptionPrefix(p.caption || "").trim())
        .filter(Boolean);
      if (extEntries.length >= 2 && intEntries.length >= 2) {
        return [
          {
            id: "09",
            unitId: "im-unit-photos",
            title: "외부·전경 사진",
            summary:
              extCaptions.length > 0
                ? `외부 사진 ${extEntries.length}장 (${extCaptions.join(", ")})`
                : `외부 사진 ${extEntries.length}장`,
            metric: `${extEntries.length}개 파일`,
          },
          {
            id: "09-2",
            unitId: "im-unit-photos",
            title: "내부·층별 사진",
            summary:
              intCaptions.length > 0
                ? `내부 사진 ${intEntries.length}장 (${intCaptions.join(", ")})`
                : `내부 사진 ${intEntries.length}장`,
            metric: `${intEntries.length}개 파일`,
          },
        ];
      }
      return [
        {
          id: "09",
          unitId: "im-unit-photos",
          title:
            photoEntries.length === 0
              ? "현장 실사 안내"
              : resolvedSlidePolicy.hideAddressDetail
                ? "현장 사진"
                : "현장 사진 및 지적도",
          summary:
            photoEntries.length > 0
              ? allCaptions.length > 0
                ? `첨부 사진 ${photoEntries.length}장 (${allCaptions.join(", ")})`
                : `첨부 사진 ${photoEntries.length}장`
              : "현장 실사 체크리스트 (사진 미등록)",
          metric:
            photoEntries.length > 0
              ? `사진 ${photoEntries.length}장`
              : resolvedSlidePolicy.hideAddressDetail
                ? "등록 사진 없음 (현장 실사 체크리스트 표시)"
                : "등록 사진 없음 (현장 실사 체크리스트 표시)",
        },
      ];
    })(),
    {
      id: "10",
      unitId: "im-unit-broker",
      title: "문의 및 유의사항",
      summary: (() => {
        const defaultHandoverByPosture = isOwnerOccupiedDeck
          ? "잔금 시 전층 명도 조건"
          : isDevelopmentDeck
            ? "현황 인도 조건 · 철거 및 인허가 일정 협의"
            : "기존 임대차 계약 승계 조건";
        const effectiveNote = handoverNote || defaultHandoverByPosture;
        return closingLine ? `${closingLine} · ${effectiveNote}` : effectiveNote;
      })(),
      metric:
        Array.from(
          new Set([brokerageName, brokerName, brokerPhone].map((v) => String(v || "").trim()).filter(Boolean))
        ).join(" · ") || "담당 공인중개사 안내",
    },
  ];

  const cleanRegionTokens = String(maskedSlideAddress || "")
    .replace(/^(?:서울특별시|서울시|서울|경기도|경기|부산광역시|부산|대구광역시|대구|인천광역시|인천|광주광역시|광주|대전광역시|대전|울산광역시|울산|세종특별자치시|세종)\s+/, "")
    .trim();
  const dongOnlyToken =
    cleanRegionTokens
      .split(/\s+/)
      .find((tok) => /[가-힣0-9]+(?:동(?:\d+가)?|읍|면|가)$/.test(tok)) ||
    cleanRegionTokens.split(/\s+/).pop() ||
    "";
  const titleAlreadyHasRegion = Boolean(
    publicSlideCoverTitle &&
      maskedSlideAddress &&
      (publicSlideCoverTitle.includes(maskedSlideAddress) ||
        (cleanRegionTokens.length >= 2 && publicSlideCoverTitle.includes(cleanRegionTokens)) ||
        (dongOnlyToken.length >= 2 && publicSlideCoverTitle.includes(dongOnlyToken)))
  );
  const coverSlide: BasicImSlideSummary = {
    id: "01",
    no: "표지",
    unitId: "im-unit-cover",
    title: "표지",
    summary: publicSlideCoverTitle || maskedSlideAddress || "매물 제안서",
    metric:
      askingPriceManwon > 0
        ? formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")
        : "가격 협의",
  };

  return [
    coverSlide,
    ...rawBodySlides.map((s, idx) => ({
      ...s,
      no: String(idx + 1).padStart(2, "0"),
    })),
  ];
}

export function buildFallbackImHighlights(params: {
  address: string;
  askingPriceManwon: number;
  calculatedYield: number;
  investmentPosture: string;
  gfaSqm: string;
  handoverNote: string;
  zoning: string;
  rentRollLength: number;
  confirmedUnitCount?: number;
  unconfirmedUnitCount?: number;
  totalRentManwon: number;
  totalDepositManwon: number;
}): ImAxiosHighlight[] {
  const regionPart = params.address.split(" ").slice(1, 3).join(" ") || "핵심 지역";
  const priceEok = ((params.askingPriceManwon || 0) / 10000).toFixed(1);
  const saneYield = params.calculatedYield > 0 && params.calculatedYield <= 25 ? params.calculatedYield : 0;
  const yieldStr = saneYield.toFixed(2);
  const normP = normalizePostureForSelector(params.investmentPosture);

  if (normP === "owner_occupied") {
    return [
      {
        id: "hl-1",
        headline: `${regionPart} 사옥 추천 · 가시성 우수한 단독 건물`,
        brief: `${regionPart} 주요 도로 인접 입지로 방문객 접근성과 출퇴근 여건 우수${
          params.gfaSqm ? ` · 연면적 ${params.gfaSqm}㎡ 규모 법인 사옥 활용 적합` : ""
        }`,
        tone: "amber",
      },
      {
        id: "hl-2",
        headline: `${params.handoverNote || "입주 일정 협의 가능"} · 사옥 이전 용이`,
        brief: `명도 및 입주 일정 협의 가능 · 계획적인 사옥 이전 및 자체 공간 구성 유리`,
        tone: "sky",
      },
      {
        id: "hl-3",
        headline: `${priceEok !== "0.0" && params.askingPriceManwon >= 10000 ? `매매가 ${priceEok}억 · ` : ""}${
          params.zoning || "우수 용도지역"
        } 토지 가치`,
        brief: `반듯한 대지 여건 구비 · 실사용 가치와 중장기 자산가치 보존 동시 유리`,
        tone: "mint",
        ...(params.askingPriceManwon > 0
          ? {
              factBindings: [
                {
                  token: `${priceEok}억`,
                  target: { kind: "asking_price" },
                  boundValue: params.askingPriceManwon,
                },
              ],
            }
          : {}),
      },
    ];
  }

  const unitScopeHeadline =
    typeof params.unconfirmedUnitCount === "number" && params.unconfirmedUnitCount > 0
      ? `${regionPart} 상권 · 확인된 ${params.confirmedUnitCount ?? params.rentRollLength}개 호실 임대 현황`
      : `${regionPart} 상권 · 총 ${params.rentRollLength}개 호실 임차 운영`;
  const unitScopeBriefPrefix =
    typeof params.unconfirmedUnitCount === "number" && params.unconfirmedUnitCount > 0
      ? `확인된 ${params.confirmedUnitCount ?? params.rentRollLength}개 호실 기준 (미확인 ${params.unconfirmedUnitCount}개 호실 별도)`
      : `총 ${params.rentRollLength}개 호실 안정 업종 입점 운영 중`;

  return [
    {
      id: "hl-1",
      headline: unitScopeHeadline,
      brief: `${unitScopeBriefPrefix}${
        params.totalRentManwon > 0
          ? ` · 확인분 월합계 ${params.totalRentManwon.toLocaleString()}만 원`
          : ""
      }`,
      tone: "amber",
      ...(params.totalRentManwon > 0
        ? {
            factBindings: [
              {
                token: `${params.totalRentManwon.toLocaleString()}만`,
                target: { kind: "total_rent" },
                boundValue: params.totalRentManwon,
              },
            ],
          }
        : {}),
    },
    {
      id: "hl-2",
      headline:
        saneYield > 0
          ? `순투자금 대비 연 ${yieldStr}% 임대 수익`
          : `안정적인 보증금·임대료 수익 구조`,
      brief:
        saneYield > 0
          ? `보증금 합계 ${params.totalDepositManwon.toLocaleString()}만 원 차감 실투자금 기준 연 ${yieldStr}% 수익률 형성`
          : `안정적인 임대차 구조 기반 꾸준한 임대 수익 기대`,
      tone: "sky",
      ...(saneYield > 0
        ? {
            factBindings: [
              {
                token: `${yieldStr}%`,
                target: { kind: "current_yield" },
                boundValue: saneYield,
              },
            ],
          }
        : {}),
    },
    {
      id: "hl-3",
      headline: `${params.zoning || "핵심 상권"} 토지 가치 및 가치 상승 여력`,
      brief: `향후 임대차 갱신 및 건물 관리 개선을 통한 추가 자산가치 상승 여력 확보`,
      tone: "mint",
    },
  ];
}


export function buildAddedPhotoEntries(
  files: File[],
  baseEntries: ImPhotoEntry[],
  forcedCategory?: "exterior" | "interior"
): ImPhotoEntry[] {
  const baseOffset = baseEntries.length;
  return files.map((f, idx) => {
    const inferred = inferPhotoCategoryFromFilename(f.name, baseOffset + idx);
    const resolvedCategory = forcedCategory || inferred.category;
    const knownUrl = resolveKnownTestAssetUrl(f.name);
    const blobUrl =
      !isHeicLikeFile(f) &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(f)
        : undefined;
    return {
      id: `photo-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      name: f.name,
      ...(blobUrl ? {} : knownUrl ? { url: knownUrl } : {}),
      category: resolvedCategory,
      // A08: never copy raw filename into customer-facing caption; keep empty until explicitly entered.
      caption: "",
      previewUrl: blobUrl || knownUrl,
      fingerprint: getPhotoFileFingerprint(f),
      syncStatus: (!blobUrl && knownUrl ? "saved" : "uploading") as ImPhotoSyncStatus,
      syncError: null,
    };
  });
}

export function buildImSyncUnits(params: {
  askingPriceManwon: number;
  onOpenBrokerSection: () => void;
  onOpenCompsSection?: () => void;
}): Record<string, EditorUnitTarget<ImEditorTabKey>> {
  const { askingPriceManwon, onOpenBrokerSection, onOpenCompsSection } = params;
  return {
    "im-unit-cover": {
      unitId: "im-unit-cover",
      label: "01 표지 · 제목",
      tab: "specs",
      editorSelector: '[data-testid="im-cover-title-section"]',
      focusSelector: "#im-title-single-line-input",
    },
    "im-unit-address": {
      unitId: "im-unit-address",
      label: "건물 주소",
      tab: "specs",
      editorSelector: '[data-testid="im-address-section"]',
      focusSelector: "#im-address-input",
    },
    "im-unit-price": {
      unitId: "im-unit-price",
      label: "희망 매매가",
      tab: "specs",
      editorSelector: '[data-testid="im-price-section"]',
      focusSelector: "#im-price-won-input",
    },
    "im-unit-highlights": {
      unitId: "im-unit-highlights",
      label: "02 핵심 장점",
      tab: "axios_brief",
      editorSelector: '[data-testid="im-axios-postit-0"]',
      focusSelector: "#im-axios-point-title-0",
    },
    "im-unit-highlight-0": {
      unitId: "im-unit-highlight-0",
      label: "핵심 장점 01",
      tab: "axios_brief",
      editorSelector: '[data-testid="im-axios-postit-0"]',
      focusSelector: "#im-axios-point-title-0",
    },
    "im-unit-highlight-1": {
      unitId: "im-unit-highlight-1",
      label: "핵심 장점 02",
      tab: "axios_brief",
      editorSelector: '[data-testid="im-axios-postit-1"]',
      focusSelector: "#im-axios-point-title-1",
    },
    "im-unit-highlight-2": {
      unitId: "im-unit-highlight-2",
      label: "핵심 장점 03",
      tab: "axios_brief",
      editorSelector: '[data-testid="im-axios-postit-2"]',
      focusSelector: "#im-axios-point-title-2",
    },
    "im-unit-building": {
      unitId: "im-unit-building",
      label: "03 건축물 개요",
      tab: "specs",
      editorSelector: '[data-testid="im-building-specs-section"]',
      focusSelector: "#im-gfa-input",
    },
    "im-unit-location": {
      unitId: "im-unit-location",
      label: "04 입지 및 교통",
      tab: "specs",
      editorSelector: '[data-testid="im-address-section"]',
      focusSelector: "#im-address-input",
    },
    "im-unit-land": {
      unitId: "im-unit-land",
      label: "05 토지 및 도시계획",
      tab: "specs",
      editorSelector: '[data-testid="im-building-specs-section"]',
      focusSelector: "#im-land-area-input",
    },
    "im-unit-rentroll": {
      unitId: "im-unit-rentroll",
      label: "06 층별 임대차 상세",
      tab: "rentroll",
      editorSelector: '[data-testid="rent-roll-grid"], [data-testid="mobile-rent-roll-cards"]',
      focusSelector: 'input[data-rr-cell="0:floor"], [data-testid="mobile-rr-tenant-input"]',
    },
    "im-unit-yield": {
      unitId: "im-unit-yield",
      label: "07 수지 및 수익률 분석",
      tab: askingPriceManwon > 0 ? "rentroll" : "specs",
      editorSelector:
        askingPriceManwon > 0
          ? '[data-testid="rent-roll-grid"], [data-testid="mobile-rent-roll-cards"]'
          : '[data-testid="im-price-section"]',
      focusSelector:
        askingPriceManwon > 0
          ? 'input[data-rr-cell="0:monthlyRentManwon"], [data-testid="mobile-rr-deposit-input"]'
          : "#im-price-won-input",
    },
    "im-unit-comps": {
      unitId: "im-unit-comps",
      label: "08 인근 실거래 비교",
      tab: "rentroll",
      editorSelector: '[data-testid="im-comps-selector-section"]',
      focusSelector: '[data-testid="im-comps-toggle-btn"]',
      onBeforeFocus: onOpenCompsSection,
    },
    "im-unit-photos": {
      unitId: "im-unit-photos",
      label: "09 현장 사진 및 지적도",
      tab: "media_publish",
      editorSelector: '[data-testid="im-photo-dropzone"]',
      focusSelector: '[data-testid="im-photo-select-btn"]',
    },
    "im-unit-broker": {
      unitId: "im-unit-broker",
      label: "10 거래 조건 및 담당 중개인",
      tab: "axios_brief",
      editorSelector: '[data-testid="im-broker-handover-panel"]',
      focusSelector: "#im-handover-note-input",
      onBeforeFocus: onOpenBrokerSection,
    },
  };
}

export function sumRentRollMetric(
  rows: RentRollRowItem[],
  field: "monthlyRentManwon" | "depositManwon",
  legacyField: "rent_manwon" | "deposit_manwon"
): number {
  void legacyField;
  const summary = summarizeRentRollContracts(rows);
  return field === "monthlyRentManwon"
    ? summary.totalMonthlyRentManwon
    : summary.totalDepositManwon;
}

export function resolveImCadastralImageUrl(
  currentItem: ImListItem | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parcels?: any[]
): string | undefined {
  const hideDetail = resolveImDisclosurePolicy(currentItem?.disclosurePolicy).hideAddressDetail;
  const bldId = String(currentItem?.buildingId || "").trim();
  const hasUuidBldId =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bldId);
  if (hideDetail && hasUuidBldId) {
    return `/api/public/map/cadastral?buildingId=${encodeURIComponent(bldId)}`;
  }
  const explicitUrl = currentItem?.brokerExtras?.enrichment?.cadastralMapImage;
  if (typeof explicitUrl === "string" && explicitUrl.trim().length > 0) {
    if (hideDetail && /(?:[?&])(?:pnu|pnus)=/i.test(explicitUrl)) {
      return explicitUrl
        .replace(/([?&])(?:pnu|pnus|lat|lng)=[^&]*&?/gi, "$1")
        .replace(/[?&]+$/, "");
    }
    return explicitUrl.trim();
  }
  const effectiveParcels = parcels ?? currentItem?.parcels;
  const pnuList: string[] = [];
  const rawPrimaryPnu = String(
    currentItem?.pnu ||
      (Array.isArray(effectiveParcels) ? effectiveParcels[0]?.pnu : "") ||
      ""
  ).replace(/\D/g, "");
  if (/^\d{19}$/.test(rawPrimaryPnu)) pnuList.push(rawPrimaryPnu);
  if (Array.isArray(effectiveParcels)) {
    for (const pc of effectiveParcels) {
      const d = String(pc?.pnu || "").replace(/\D/g, "");
      if (/^\d{19}$/.test(d) && !pnuList.includes(d)) pnuList.push(d);
    }
  }
  if (pnuList.length === 0) return undefined;
  const qs = new URLSearchParams({ pnu: pnuList[0] });
  if (pnuList.length > 1) {
    qs.set("pnus", pnuList.slice(0, 10).join(","));
  }
  if (
    typeof currentItem?.lat === "number" &&
    typeof currentItem?.lng === "number" &&
    Number.isFinite(currentItem.lat) &&
    Number.isFinite(currentItem.lng) &&
    currentItem.lat >= 33 &&
    currentItem.lat <= 43 &&
    currentItem.lng >= 124 &&
    currentItem.lng <= 132
  ) {
    qs.set("lat", String(currentItem.lat));
    qs.set("lng", String(currentItem.lng));
  }
  return `/api/public/map/cadastral?${qs.toString()}`;
}

export function buildImPostitStyles(normalizedPosture: string): Record<
  "amber" | "sky" | "mint",
  {
    bg: string;
    border: string;
    badgeBg: string;
    badgeText: string;
    label: string;
  }
> {
  const highlight2CategoryLabel =
    normalizedPosture === "owner_occupied"
      ? "장점 02 · 사옥 활용·입주"
      : normalizedPosture === "development" ||
        normalizedPosture === "trading" ||
        normalizedPosture === "operating"
      ? "장점 02 · 개발·토지 가치"
      : "장점 02 · 수익률";

  return {
    amber: {
      bg: "rgba(255, 149, 0, 0.085)",
      border: "rgba(255, 149, 0, 0.28)",
      badgeBg: "rgba(255, 149, 0, 0.14)",
      badgeText: "#8A4B00",
      label: "장점 01 · 입지·임차",
    },
    sky: {
      bg: "rgba(0, 122, 255, 0.08)",
      border: "rgba(0, 122, 255, 0.25)",
      badgeBg: "rgba(0, 122, 255, 0.14)",
      badgeText: "#0040DD",
      label: highlight2CategoryLabel,
    },
    mint: {
      bg: "rgba(40, 205, 65, 0.085)",
      border: "rgba(40, 205, 65, 0.28)",
      badgeBg: "rgba(40, 205, 65, 0.14)",
      badgeText: "#116B22",
      label: "장점 03 · 건물·토지 가치",
    },
  };
}
