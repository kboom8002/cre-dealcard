import type { EditorUnitTarget } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import type { ListStatusTone } from "@/components/workspace/list/WorkspaceList";
import {
  resolveCard4AreaLabel,
  type Card4Data,
  type DealCardGenerationSource,
} from "@/lib/deal-card/card4-schema";
import { resolveCanonicalDealSummary } from "@/lib/deal-card/canonical-summary";
import {
  extractAddressQueryFromMemo,
  extractMemoStructuredFacts,
  formatBlindAreaBand,
  parseMemoIntoCard4,
  reconcileCard4WithLinkedIm,
  type LinkedImSpecSummary,
  type UnconvertedMemoItem,
} from "@/lib/deal-card/memo-pairing";
import { cleanBlindPoints } from "@/lib/deal-card/blind-guard";
import { evaluateDealCardReadiness } from "@/lib/deal-card/readiness";
import {
  deriveDealCardHeadline,
  isCompleteDealCardLine,
  normalizeDealCardCopy,
  repairDealCardLine,
  repairDealCardPoints,
  stripChipRepetition,
  stripUngroundedNumbers,
} from "@/lib/deal-card/copy-limits";
import { TERMS } from "@/lib/ux/lexicon";
import type { ExtractedPrivateEntities } from "@/lib/deal-card/private-entity-extractor";
import {
  applyLlmMemoFactsToDealCard,
  type LlmMemoStructuredFacts,
} from "@/lib/deal-card/llm-memo-facts-reconciler";

export interface BuildingListItem {
  id: string;
  title: string;
  region: string;
  use: string;
  priceBand: string;
  status: "draft" | "sent" | "archived";
  updatedAt: string;
  card4: Card4Data;
  /** 마지막으로 고객 공개 링크에 반영된 제목 스냅샷 (published_dirty 상태 비교용) */
  publishedHeadline?: string;
  /** 마지막으로 고객 공개 링크에 반영된 전체 Card4 스냅샷 (UX-04) */
  publishedCard4?: Card4Data | null;
  /** 중개사 전용 비공개 내부 관리명·매물 코드·정확 지번/PNU (공개 스냅샷에 절대 포함되지 않음, DEAL-13 / V-D01) */
  managementName?: string;
  internalCode?: string;
  exactAddress?: string;
  pnu?: string;
  /** 중개사가 직접 남긴 전달 기록 (복사/창 열기만으로는 자동 기록하지 않음, DEAL-01/DEAL-23) */
  deliveryLogs?: Array<{ loggedAt: string; channel?: string; recipientNote?: string }>;
  /** 중개사 전용 비공개 원본 메모 — 고객 카톡·공유 링크(/dc/[id])·썸네일에는 절대 노출되지 않음 */
  memoText?: string;
  /** 병렬 추출된 비공개 식별 엔티티 — 공개 차단 게이트(draft 전용, card4 미포함) */
  extractedPrivateEntities?: ExtractedPrivateEntities;
  pairedMemoId?: string;
  generationSource?: DealCardGenerationSource;
  /** 연결된 기본 IM ID 및 요약 스냅샷 (배치 요약 기반, 행별 추가 네트워크 조회 없음) */
  buildingId?: string;
  linkedImSummary?: LinkedImSpecSummary | null;
  photoUploadFailed?: boolean;
  /** 신규 생성 직후 아직 메모에서 딜카드 생성을 실행하기 전인 1단계 상태 */
  awaitingMemoGeneration?: boolean;
  ownerUserId?: string;
}

export type ScopedUnconvertedMemoItem = UnconvertedMemoItem & {
  ownerUserId?: string;
};

export interface BrokerProfileSummary {
  displayName?: string;
  company?: string;
  officeName?: string;
  officeAddress?: string;
  phone?: string;
  registrationNo?: string;
  officeRegNumber?: string;
  representativeName?: string;
  slug?: string;
  photoUrl?: string | null;
}

export type SimpleListEntry =
  | { kind: "dealcard"; key: string; item: BuildingListItem }
  | { kind: "memo"; key: string; memo: UnconvertedMemoItem };

export type DealCardPendingDeleteTarget =
  | { kind: "dealcard"; target: BuildingListItem }
  | { kind: "memo"; target: UnconvertedMemoItem };

export const SAMPLE_MEMO_TEXT =
  "마포구 서교동 395-166 대로변 코너 근생빌딩, 대지 127평 / 연면적 439평, 매매 희망가 95억, 합정역 도보 3분 코너 입지, 전층 우량 임차인 만실 운영 중";

export const SAMPLE_CARD4: Card4Data = {
  headline: "대로변 코너 만실 운영 매물",
  posture: "income",
  region: "마포구 서교동",
  use: "근린생활시설",
  area: "연면적 439평",
  gfaPyung: 439,
  landAreaPyung: 127,
  priceBand: "90~100억",
  points: [
    "합정역 도보 3분 코너",
    "우량 임차인 전층 만실",
    "안정적인 임대수익 구조",
  ],
  pointTones: ["amber", "sky", "mint"],
  provenance: {
    points: ["public", "broker", "ai"],
  },
  generationSource: "ai_memo",
  card4_version: 1,
};

export const EMPTY_CARD4: Card4Data = {
  headline: "",
  posture: "income",
  region: "",
  use: "",
  area: "",
  priceBand: "",
  points: ["", "", ""],
  pointTones: ["amber", "sky", "mint"],
  provenance: {
    points: ["broker", "broker", "broker"],
  },
  card4_version: 1,
};

export const INITIAL_BUILDINGS: BuildingListItem[] = [
  {
    id: "bld-01",
    title: "마포구 서교동 근린생활시설",
    region: "마포구 서교동",
    use: "근린생활시설",
    priceBand: "90~100억",
    status: "draft",
    updatedAt: "2026-11-01T09:00:00.000Z",
    card4: SAMPLE_CARD4,
    memoText: SAMPLE_MEMO_TEXT,
    generationSource: "ai_memo",
    awaitingMemoGeneration: false,
  },
];

export const INITIAL_IDS = new Set(INITIAL_BUILDINGS.map((b) => b.id));

/**
 * 상용/개발 런타임에서는 빈 계정에 체험 예시 딜카드(bld-01)를 자동 주입하지 않는다.
 * 기존 단위/통합 테스트 환경(NODE_ENV === "test")에서만 초기 샘플 시드를 허용한다.
 */
export function allowInitialDemoSeed(): boolean {
  return typeof process !== "undefined" && process.env?.NODE_ENV === "test";
}

export const DEALCARDS_STORAGE_KEY = "credeal-w-dealcards-v5";
export const UNCONVERTED_MEMO_STORAGE_KEY = "credeal-w-dealcards-memos-v1";

export const ORIGIN_GROUP_TABS = [
  { id: "all", label: "전체", chipLabel: "전체" },
  { id: "ai_memo", label: "✨AI생성", chipLabel: "AI생성" },
  { id: "unconverted_memo", label: "📝미생성", chipLabel: "미생성" },
  { id: "manual", label: "✍️직접", chipLabel: "직접" },
] as const;

export const POSTURE_FILTER_TABS = [
  { id: "all", label: "전체", chipLabel: "전체" },
  { id: "income", label: "임대수익", chipLabel: "임대수익" },
  { id: "owner_value", label: "사옥·개발", chipLabel: "사옥·개발" },
] as const;

export const ROUTING_TYPE_BADGE: Record<string, string> = {
  new_deal: "매물 메모",
  update_building: "매물 보강",
  general_note: "일반 메모",
  buyer_condition: "매수 조건",
  schedule_event: "일정 메모",
};

export const DEALCARD_PREVIEW_UNITS: Record<string, EditorUnitTarget> = {
  "dc-unit-memo": {
    unitId: "dc-unit-memo",
    label: "원본 매물 메모",
    editorSelector: '[data-testid="paired-memo-top-card"]',
    focusSelector: '[data-testid="dealcard-top-memo-textarea"]',
  },
  "dc-unit-posture": {
    unitId: "dc-unit-posture",
    label: "매물 유형",
    editorSelector: '[data-testid="card4-section-posture"]',
    focusSelector: '[data-testid="card4-posture-chip-income"]',
  },
  "dc-unit-region": {
    unitId: "dc-unit-region",
    label: "권역·동명",
    editorSelector: "#card4-region-input",
    focusSelector: "#card4-region-input",
  },
  "dc-unit-use": {
    unitId: "dc-unit-use",
    label: "건물 용도",
    editorSelector: "#card4-use-input",
    focusSelector: "#card4-use-input",
  },
  "dc-unit-area": {
    unitId: "dc-unit-area",
    label: "핵심 면적",
    editorSelector: "#card4-area-input",
    focusSelector: "#card4-area-input",
  },
  "dc-unit-price": {
    unitId: "dc-unit-price",
    label: "매각 가격대",
    editorSelector: "#card4-priceband-input",
    focusSelector: "#card4-priceband-input",
  },
  "dc-unit-headline": {
    unitId: "dc-unit-headline",
    label: "한 줄 제목",
    editorSelector: "#card4-headline-input",
    focusSelector: "#card4-headline-input",
  },
  "dc-unit-point-0": {
    unitId: "dc-unit-point-0",
    label: "핵심 장점 1",
    editorSelector: "#card4-point-input-0",
    focusSelector: "#card4-point-input-0",
  },
  "dc-unit-point-1": {
    unitId: "dc-unit-point-1",
    label: "핵심 장점 2",
    editorSelector: "#card4-point-input-1",
    focusSelector: "#card4-point-input-1",
  },
  "dc-unit-point-2": {
    unitId: "dc-unit-point-2",
    label: "핵심 장점 3",
    editorSelector: "#card4-point-input-2",
    focusSelector: "#card4-point-input-2",
  },
};

export function hydrateCard4(card4: Card4Data): Card4Data {
  const normalized = normalizeDealCardCopy(card4, { fillHeadline: true });
  const summary = resolveCanonicalDealSummary({
    posture: normalized.posture,
    region: normalized.region,
    existingUse: normalized.use,
    explicitAreaLabel: normalized.area,
    gfaPyeong: normalized.gfaPyung,
    landPyeong: normalized.landAreaPyung,
    brokerHeadline: normalized.headline,
  });
  const nextArea =
    normalized.area === undefined
      ? summary.areaLabel || resolveCard4AreaLabel(normalized)
      : normalized.area;
  const nextUse = normalized.use?.trim() ? summary.use : normalized.use;
  if (nextArea !== normalized.area || nextUse !== normalized.use) {
    return {
      ...normalized,
      ...(nextArea ? { area: nextArea } : {}),
      use: nextUse,
    };
  }
  return normalized;
}

export function hydrateItem<
  T extends { card4: Card4Data; memoText?: string | null; awaitingMemoGeneration?: boolean }
>(item: T): T {
  let card4 = hydrateCard4(item.card4);
  if (!item.awaitingMemoGeneration && item.memoText?.trim()) {
    const missingRegion = !(card4.region || "").trim();
    const missingPrice = !(card4.priceBand || "").trim();
    const missingArea = !(card4.area || "").trim();
    const missingPoints = card4.points.every((p) => !(p || "").trim());
    if (missingRegion || missingPrice || missingArea || missingPoints) {
      const parsedFromMemo = parseMemoIntoCard4(item.memoText, card4);
      const summary = resolveCanonicalDealSummary({
        posture: card4.posture ?? parsedFromMemo.posture,
        region: card4.region || parsedFromMemo.region,
        mainPurpose: parsedFromMemo.use,
        existingUse: card4.use,
        explicitAreaLabel: parsedFromMemo.area,
        gfaPyeong: card4.gfaPyung ?? parsedFromMemo.gfaPyung,
        landPyeong: card4.landAreaPyung ?? parsedFromMemo.landAreaPyung,
        brokerHeadline: card4.headline || parsedFromMemo.headline,
      });
      const recoveredArea = missingArea
        ? summary.areaLabel || (parsedFromMemo.area || "").trim()
        : card4.area;
      const recoveredRegion = missingRegion
        ? (parsedFromMemo.region || "").trim()
        : card4.region;
      const recoveredPrice = missingPrice
        ? (parsedFromMemo.priceBand || "").trim()
        : card4.priceBand;
      const recoveredPoints =
        missingPoints && parsedFromMemo.points.some((p) => (p || "").trim().length > 0)
          ? parsedFromMemo.points
          : card4.points;
      const recoveredHeadline =
        !(card4.headline || "").trim() && (parsedFromMemo.headline || "").trim()
          ? parsedFromMemo.headline
          : card4.headline;
      const recoveredCandidates =
        (!card4.pointCandidates || card4.pointCandidates.length === 0) &&
        parsedFromMemo.pointCandidates &&
        parsedFromMemo.pointCandidates.length > 0
          ? parsedFromMemo.pointCandidates
          : card4.pointCandidates;
      card4 = {
        ...card4,
        ...(recoveredRegion ? { region: recoveredRegion } : {}),
        ...(card4.use?.trim() ? {} : { use: summary.use }),
        ...(recoveredArea ? { area: recoveredArea } : {}),
        ...(recoveredPrice ? { priceBand: recoveredPrice } : {}),
        points: recoveredPoints,
        ...(recoveredHeadline ? { headline: recoveredHeadline } : {}),
        ...(recoveredCandidates ? { pointCandidates: recoveredCandidates } : {}),
        ...(card4.gfaPyung === undefined && parsedFromMemo.gfaPyung !== undefined
          ? { gfaPyung: parsedFromMemo.gfaPyung }
          : {}),
        ...(card4.landAreaPyung === undefined && parsedFromMemo.landAreaPyung !== undefined
          ? { landAreaPyung: parsedFromMemo.landAreaPyung }
          : {}),
      };
    }
  }
  return card4 === item.card4 ? item : { ...item, card4 };
}

export function isSampleDealCardItem(
  item: BuildingListItem | null | undefined,
  syncedServerIds?: ReadonlySet<string>
): boolean {
  if (!item || item.id !== "bld-01") return false;
  if (syncedServerIds?.has("bld-01")) return false;
  if (item.status === "sent") return false;
  if ((item.card4.card4_version || 1) > 1) return false;
  const regionText = `${item.card4.region || ""} ${item.title || ""}`;
  return regionText.includes("서교동") || regionText.includes("양평동");
}

const CANARY_STATUS_RE = /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/i;

export interface DescribeDealCardStatusOptions {
  linkedImSummary?: LinkedImSpecSummary | null;
  isLinkedImLoading?: boolean;
  photoUploadFailed?: boolean;
}

/**
 * Compares only customer-visible DealCard fields to prevent false-positive
 * "고객은 아직 고치기 전 카드를 보고 있어요" banners caused by JSONB key ordering
 * or internal metadata (`generationSource`, `provenance`, `card4_version`, `pairedMemoId`).
 */
export function hasCustomerVisibleCard4Diff(
  publishedCard4: Partial<Card4Data> | null | undefined,
  draftCard4: Partial<Card4Data> | null | undefined,
  publishedHeadline?: string | null,
): boolean {
  const cleanStr = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
  const draftHeadline = cleanStr(draftCard4?.headline);
  if (publishedHeadline && cleanStr(publishedHeadline) !== draftHeadline) {
    return true;
  }
  if (!publishedCard4 || !draftCard4) return false;
  if (cleanStr(publishedCard4.headline) !== draftHeadline) return true;
  if (cleanStr(publishedCard4.posture) !== cleanStr(draftCard4.posture)) return true;
  if (cleanStr(publishedCard4.region) !== cleanStr(draftCard4.region)) return true;
  if (cleanStr(publishedCard4.use) !== cleanStr(draftCard4.use)) return true;
  if (cleanStr(publishedCard4.area) !== cleanStr(draftCard4.area)) return true;
  if (cleanStr(publishedCard4.priceBand) !== cleanStr(draftCard4.priceBand)) return true;
  const pPts = Array.isArray(publishedCard4.points) ? publishedCard4.points : [];
  const dPts = Array.isArray(draftCard4.points) ? draftCard4.points : [];
  for (let i = 0; i < 3; i++) {
    if (cleanStr(pPts[i]) !== cleanStr(dPts[i])) return true;
  }
  if (cleanStr(publishedCard4.dealNote) !== cleanStr(draftCard4.dealNote)) return true;
  const pPol = publishedCard4.disclosurePolicy;
  const dPol = draftCard4.disclosurePolicy;
  if (pPol || dPol) {
    if (cleanStr(pPol?.regionLevel) !== cleanStr(dPol?.regionLevel)) return true;
    if (cleanStr(pPol?.areaMode) !== cleanStr(dPol?.areaMode)) return true;
  }
  return false;
}

export function describeDealCardStatus(
  item: BuildingListItem,
  opts?: DescribeDealCardStatusOptions,
) {
  const readiness = evaluateDealCardReadiness(item.card4, {
    awaitingMemoGeneration: item.awaitingMemoGeneration,
  });
  const itemBlind = readiness.blindResult;
  const isCardReady = readiness.isReady;
  const hasDeliveryLog = Boolean(item.deliveryLogs && item.deliveryLogs.length > 0);
  const resolvedLinkedIm =
    opts?.linkedImSummary !== undefined ? opts.linkedImSummary : item.linkedImSummary ?? null;
  const imReconciliation = resolvedLinkedIm
    ? reconcileCard4WithLinkedIm(item.card4, resolvedLinkedIm, {
        cardBuildingId: item.buildingId || resolvedLinkedIm.buildingId,
        cardOwnerId: item.ownerUserId ?? null,
        imOwnerId: resolvedLinkedIm.ownerId ?? item.ownerUserId ?? null,
        imBuildingIdVerified: resolvedLinkedIm.hasVerifiedBuildingId !== false,
        imTargetStatus: "linked",
      })
    : null;
  const hasCanary =
    CANARY_STATUS_RE.test(item.card4.headline || "") ||
    CANARY_STATUS_RE.test(item.card4.region || "") ||
    CANARY_STATUS_RE.test(item.card4.use || "") ||
    CANARY_STATUS_RE.test(item.card4.area || "") ||
    CANARY_STATUS_RE.test(item.card4.priceBand || "") ||
    (item.card4.points || []).some((p) => CANARY_STATUS_RE.test(p || ""));
  const hasPhotoFailure = Boolean(opts?.photoUploadFailed || item.photoUploadFailed);
  const hasConflict =
    !itemBlind.isValid ||
    !readiness.priceBandValid ||
    readiness.priceConflicts.length > 0 ||
    hasCanary ||
    hasPhotoFailure ||
    (!imReconciliation?.verificationPending && Boolean(imReconciliation?.blocked));
  const isVerificationPending = Boolean(
    opts?.isLinkedImLoading || imReconciliation?.verificationPending,
  );
  const hasPublishedDirty = Boolean(
    item.status === "sent" &&
      hasCustomerVisibleCard4Diff(
        item.publishedCard4,
        item.card4,
        item.publishedHeadline,
      ),
  );
  const draftWarningLabel =
    item.status === "sent" && hasConflict
      ? "수정본 면적 확인 필요"
      : item.status === "sent" && hasPublishedDirty
      ? "고객은 아직 고치기 전 카드를 보고 있어요"
      : null;

  const statusTitle = hasPhotoFailure
    ? "실패한 사진 업로드를 확인해 주세요"
    : !itemBlind.isValid || hasCanary
    ? "지번·건물명·호가 등 비공개 식별 정보를 확인해 주세요"
    : imReconciliation?.blocked
    ? imReconciliation.brokerComparisonLabel ||
      imReconciliation.reasons[0] ||
      "연결된 기본 IM과 면적을 확인해 주세요"
    : !readiness.priceBandValid || readiness.priceConflicts.length > 0
    ? readiness.priceBandReason || "블라인드 가격 구간을 확인해 주세요"
    : isVerificationPending
    ? "연결된 기본 IM 면적 정보를 확인하고 있습니다"
    : item.status === "sent"
    ? draftWarningLabel
      ? `고객 공개 중 · ${draftWarningLabel}`
      : hasDeliveryLog
      ? "고객 공개 중 · 중개사 전달 기록이 남아 있습니다"
      : "고객 공개 중 (복사나 카톡 창 열기만으로는 전달 기록이 남지 않습니다)"
    : isCardReady
    ? "필수 항목 입력 완료 — [카톡으로 보내기]로 고객에게 공개할 수 있습니다"
    : "지역·용도·가격대와 장점 1개 이상을 입력하면 '보낼 준비 완료'가 됩니다";

  const simpleStatus: { label: string; tone: ListStatusTone } =
    item.status === "sent"
      ? hasDeliveryLog && !draftWarningLabel
        ? { label: "전달 기록됨", tone: "sent" }
        : { label: "고객 공개 중", tone: "sent" }
      : hasConflict
      ? { label: "면적 확인 필요", tone: "warn" }
      : isVerificationPending
      ? { label: "확인 중", tone: "draft" }
      : isCardReady
      ? { label: "보낼 준비 완료", tone: "ready" }
      : { label: TERMS.statusDraft, tone: "draft" };

  const rowTitle =
    item.awaitingMemoGeneration && !item.region
      ? "새 메모 · 딜카드 작성 중"
      : item.title || "새 딜카드";
  return {
    itemBlind,
    isCardReady,
    readiness,
    imReconciliation,
    hasConflict,
    isVerificationPending,
    draftWarningLabel,
    statusTitle,
    simpleStatus,
    rowTitle,
  };
}

export function isBlankDealCardDraft(item: BuildingListItem | null | undefined): boolean {
  if (!item) return false;
  const hasTitle = Boolean(item.title?.trim() && item.title.trim() !== "새 딜카드");
  const hasTopFields = Boolean(
    item.region?.trim() ||
      item.use?.trim() ||
      item.priceBand?.trim() ||
      item.memoText?.trim()
  );
  const c4 = item.card4;
  const hasCard4Fields = Boolean(
    c4?.region?.trim() ||
      c4?.use?.trim() ||
      c4?.area?.trim() ||
      c4?.priceBand?.trim() ||
      c4?.headline?.trim() ||
      c4?.points?.some((p) => Boolean(p?.trim()))
  );
  return !hasTitle && !hasTopFields && !hasCard4Fields;
}

/**
 * 딜카드 선택 목록 우선순위 티어:
 *  - Tier 0: 입력된 미발송 딜카드(준비 완료/내용 있는 초안) 또는 사용자가 방금 선택한 활성 카드
 *  - Tier 1: 발송 완료(보냄) 딜카드
 *  - Tier 2: 아직 내용이 없는 빈 '새 딜카드' / 메모 생성 전(awaitingMemoGeneration) 껍데기
 *  - Tier 3: 초기 체험용 순수 샘플(bld-01)
 */
export function computeDealCardListTier(
  it: BuildingListItem,
  opts?: { activeId?: string | null; userInteracted?: boolean }
): number {
  if (opts?.userInteracted && opts.activeId && it.id === opts.activeId) {
    return 0;
  }
  const isPureSample =
    INITIAL_IDS.has(it.id) &&
    (it.card4?.card4_version || 1) <= 1 &&
    it.status !== "sent";
  if (isPureSample) return 3;
  if (Boolean(it.awaitingMemoGeneration) || isBlankDealCardDraft(it)) {
    return 2;
  }
  return it.status === "sent" ? 1 : 0;
}

export interface HybridMemoGenerationResult {
  card4: Card4Data;
  source: "llm" | "fallback";
  fallbackReason?: "timeout" | "http_error" | "network_error" | "llm_fallback";
  warnings?: string[];
  editorNotices?: Array<{ code: string; text: string }>;
  extractedPrivateEntities?: ExtractedPrivateEntities;
}

export async function runHybridMemoGenerationWithMeta(
  rawMemoText: string,
  baseCard4: Card4Data
): Promise<HybridMemoGenerationResult> {
  const slotMappedBase = parseMemoIntoCard4(rawMemoText, baseCard4);
  const slotMapped = slotMappedBase;
  const structuredFacts = extractMemoStructuredFacts(rawMemoText);
  const detectedAddressQuery = extractAddressQueryFromMemo(rawMemoText);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 28_000);
  try {
    const res = await fetch("/api/broker/deal-card/ai-copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        mode: "both",
        posture: slotMapped.posture || "income",
        region: slotMapped.region,
        use: slotMapped.use,
        area: slotMapped.area || "",
        priceBand: slotMapped.priceBand,
        isInitialGeneration: true,
        currentHeadline: "",
        currentPoints: [],
        ...(detectedAddressQuery ? { privateAddressQuery: detectedAddressQuery } : {}),
        ...(rawMemoText.trim() ? { privateMemoForEntityAudit: rawMemoText.trim().slice(0, 2400) } : {}),
        facts: {
          ...structuredFacts,
          ...(slotMapped.landAreaPyung ? { landPyeong: slotMapped.landAreaPyung } : {}),
          ...(slotMapped.gfaPyung ? { gfaPyeong: slotMapped.gfaPyung } : {}),
        },
      }),
    });

    if (!res.ok) {
      return { card4: slotMapped, source: "fallback", fallbackReason: "http_error" };
    }

    const aiJson = await res.json().catch(() => null);
    if (aiJson?.ok && aiJson?.result) {
      const enrichedMeta = aiJson.enrichedMeta as
        | {
            matched?: boolean;
            regionDongLabel?: string;
            mainUseLabel?: string;
            landPyeong?: number;
            gfaPyeong?: number;
          }
        | undefined;

      const resolvedRegion =
        slotMapped.region && slotMapped.region !== "서울 핵심 권역"
          ? slotMapped.region
          : enrichedMeta?.regionDongLabel || slotMapped.region;
      const neutralPostureUse =
        slotMapped.posture === "owner_occupied"
          ? "사옥형 빌딩"
          : slotMapped.posture === "value_add"
            ? /(?:신축|철거|개발|재건축|나대지)/.test(rawMemoText)
              ? "신축·개발 부지"
              : "상업용 빌딩"
            : "임대형 빌딩";
      const isGenericFallbackUse =
        !slotMapped.use ||
        /^(?:임대수익형\s*건물|임대형\s*빌딩|개발·리모델링\s*건물|사옥용\s*건물|상업용\s*빌딩)$/.test(
          slotMapped.use.trim(),
        );
      const resolvedUse =
        !isGenericFallbackUse
          ? slotMapped.use
          : slotMapped.posture !== "value_add" && enrichedMeta?.mainUseLabel
            ? enrichedMeta.mainUseLabel
            : slotMapped.use || neutralPostureUse;
      const memoDefersAreaToLedger =
        /(?:면적|대지|연면적)[^\n.]{0,12}(?:대장\s*확인|확인\s*요|미정|별도\s*문의)/.test(rawMemoText);
      const resolvedGfaPyung = slotMapped.gfaPyung ?? (memoDefersAreaToLedger ? undefined : enrichedMeta?.gfaPyeong);
      const resolvedLandPyung = slotMapped.landAreaPyung ?? (memoDefersAreaToLedger ? undefined : enrichedMeta?.landPyeong);
      const shouldUpgradeLandBandToGfaBand =
        slotMapped.posture !== "value_add" &&
        !slotMapped.gfaPyung &&
        !memoDefersAreaToLedger &&
        typeof resolvedGfaPyung === "number" &&
        resolvedGfaPyung > 0;
      const resolvedArea = shouldUpgradeLandBandToGfaBand
        ? formatBlindAreaBand("연면적", resolvedGfaPyung!)
        : slotMapped.area ||
          (memoDefersAreaToLedger
            ? ""
            : slotMapped.posture === "value_add" && resolvedLandPyung
              ? formatBlindAreaBand("토지", resolvedLandPyung)
              : resolvedGfaPyung
                ? formatBlindAreaBand("연면적", resolvedGfaPyung)
                : resolvedLandPyung
                  ? formatBlindAreaBand("토지", resolvedLandPyung)
                  : slotMapped.area);

      const factContext = [
        resolvedRegion,
        resolvedUse,
        resolvedArea,
        slotMapped.priceBand,
        structuredFacts.yieldPct ? `수익률 ${structuredFacts.yieldPct}%` : "",
        structuredFacts.memoSummary,
        cleanBlindPoints([rawMemoText])[0],
        ...slotMapped.points,
      ]
        .filter(Boolean)
        .join(" ");

      let nextPoints = slotMapped.points;
      if (Array.isArray(aiJson.result.points) && aiJson.result.points.length >= 3) {
        const serverPts = aiJson.result.points
          .slice(0, 3)
          .map((pt: string) => String(pt || "").trim());
        if (serverPts.every((p: string) => p.length > 0 && isCompleteDealCardLine(p))) {
          nextPoints = [serverPts[0], serverPts[1], serverPts[2]];
        } else {
          const sanitizedAiPts = serverPts.map((pt: string) => {
            const grounded = stripUngroundedNumbers(pt, factContext).cleaned;
            const masked = cleanBlindPoints([grounded])[0] || "";
            return repairDealCardLine(masked);
          });
          nextPoints = repairDealCardPoints(sanitizedAiPts, {
            fillEmpty: true,
            fallbacks: slotMapped.points,
          });
        }
      }

      const nextPointCandidates = Array.isArray(aiJson.result.pointCandidates)
        ? aiJson.result.pointCandidates
            .filter(
              (c: unknown): c is { text: string; axis?: string; recommended?: boolean; allowedSlots?: unknown } =>
                Boolean(c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string"),
            )
            .map((c: { text: string; axis?: string; allowedSlots?: unknown }) => {
              const validSlots = Array.isArray(c.allowedSlots)
                ? c.allowedSlots.filter((s): s is 0 | 1 | 2 => s === 0 || s === 1 || s === 2)
                : [];
              return {
                text: c.text.trim(),
                ...(c.axis ? { axis: c.axis as NonNullable<Card4Data["pointCandidates"]>[number]["axis"] } : {}),
                ...(validSlots.length > 0 ? { allowedSlots: validSlots } : {}),
              };
            })
            .slice(0, 8)
        : undefined;

      let nextHeadline = slotMapped.headline;
      if (typeof aiJson.result.headline === "string" && aiJson.result.headline.trim()) {
        const rawHeadline = aiJson.result.headline.trim();
        if (isCompleteDealCardLine(rawHeadline)) {
          nextHeadline = rawHeadline;
        } else {
          const groundedH = stripUngroundedNumbers(
            rawHeadline,
            factContext
          ).cleaned;
          const maskedH = cleanBlindPoints([groundedH])[0] || "";
          const noChipH = stripChipRepetition(maskedH, {
            region: resolvedRegion,
            use: resolvedUse,
          });
          const repairedH = repairDealCardLine(noChipH);
          if (isCompleteDealCardLine(repairedH)) {
            nextHeadline = repairedH;
          }
        }
      }

      const validProvSources = new Set(["public", "broker", "ai"]);
      const nextPointProvenance: ["public" | "broker" | "ai", "public" | "broker" | "ai", "public" | "broker" | "ai"] =
        Array.isArray(aiJson.result.pointProvenance) &&
        aiJson.result.pointProvenance.length === 3 &&
        aiJson.result.pointProvenance.every((p: unknown) => typeof p === "string" && validProvSources.has(p))
          ? [
              aiJson.result.pointProvenance[0] as "public" | "broker" | "ai",
              aiJson.result.pointProvenance[1] as "public" | "broker" | "ai",
              aiJson.result.pointProvenance[2] as "public" | "broker" | "ai",
            ]
          : ["ai", "ai", "ai"];

      const apiSource: "llm" | "fallback" = aiJson.source === "fallback" ? "fallback" : "llm";
      const warnings = Array.isArray(aiJson.warnings)
        ? aiJson.warnings.map((w: unknown) => String(w)).filter(Boolean)
        : undefined;
      const extractedPrivateEntities =
        aiJson.extractedPrivateEntities && typeof aiJson.extractedPrivateEntities === "object"
          ? (aiJson.extractedPrivateEntities as ExtractedPrivateEntities)
          : undefined;
      const extractedMemoFacts =
        aiJson.extractedMemoFacts && typeof aiJson.extractedMemoFacts === "object"
          ? (aiJson.extractedMemoFacts as LlmMemoStructuredFacts)
          : undefined;

      const nextDealNote =
        typeof aiJson.result.dealNote === "string" && aiJson.result.dealNote.trim().length > 0
          ? aiJson.result.dealNote.trim()
          : undefined;
      const nextDealNoteCode =
        typeof aiJson.result.dealNoteCode === "string" && aiJson.result.dealNoteCode.trim().length > 0
          ? aiJson.result.dealNoteCode.trim()
          : undefined;

      const assembledCard4: Card4Data = {
        ...slotMapped,
        region: resolvedRegion,
        use: resolvedUse,
        ...(resolvedArea !== undefined ? { area: resolvedArea } : {}),
        ...(resolvedGfaPyung !== undefined ? { gfaPyung: resolvedGfaPyung } : {}),
        ...(resolvedLandPyung !== undefined ? { landAreaPyung: resolvedLandPyung } : {}),
        headline:
          nextHeadline ||
          deriveDealCardHeadline({
            posture: slotMapped.posture || "income",
            points: nextPoints,
          }),
        points: nextPoints,
        ...(nextDealNote ? { dealNote: nextDealNote } : {}),
        ...(nextDealNoteCode ? { dealNoteCode: nextDealNoteCode } : {}),
        ...(nextPointCandidates && nextPointCandidates.length > 0
          ? { pointCandidates: nextPointCandidates }
          : {}),
        generationSource: "ai_memo",
        provenance: {
          points: nextPointProvenance,
        },
      };
      const reconciledCard4 = extractedMemoFacts
        ? applyLlmMemoFactsToDealCard({
            slotMapped: assembledCard4,
            llmFacts: extractedMemoFacts,
            rawMemoText,
          })
        : assembledCard4;

      const editorNotices = Array.isArray(aiJson.editorNotices)
        ? aiJson.editorNotices.filter(
            (n: unknown): n is { code: string; text: string } =>
              Boolean(
                n &&
                  typeof n === "object" &&
                  typeof (n as { code?: unknown }).code === "string" &&
                  typeof (n as { text?: unknown }).text === "string",
              ),
          )
        : undefined;

      return {
        card4: reconciledCard4,
        source: apiSource,
        ...(apiSource === "fallback" ? { fallbackReason: "llm_fallback" as const } : {}),
        ...(warnings && warnings.length > 0 ? { warnings } : {}),
        ...(editorNotices && editorNotices.length > 0 ? { editorNotices } : {}),
        ...(extractedPrivateEntities ? { extractedPrivateEntities } : {}),
      };
    }

    return { card4: slotMapped, source: "fallback", fallbackReason: "http_error" };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      card4: slotMapped,
      source: "fallback",
      fallbackReason: isAbort ? "timeout" : "network_error",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function runHybridMemoGenerationApi(
  rawMemoText: string,
  baseCard4: Card4Data
): Promise<Card4Data> {
  const { card4 } = await runHybridMemoGenerationWithMeta(rawMemoText, baseCard4);
  return card4;
}
