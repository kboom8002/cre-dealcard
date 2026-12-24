import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import { DEFAULT_NEWSLETTER_BLOCKS } from "@/components/magazine-editor/BlockSelectionGrid";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import {
  MONTHLY_REGION_PRESETS,
  type MonthlyRegionKey,
} from "@/domain/magazine/monthly-stats-charts";
import type { MonthlyChartPairId } from "@/domain/magazine/monthly-stats-hydration";
import { resolveUnitIssuesFromData } from "@/domain/magazine/issue-clustering";
import type { NewsletterToneStance, SpecificNewsChannelId } from "@/domain/magazine/news-channels";
import type {
  AxiosUnitIssue,
  EditionType,
  MarketTemperature,
  MonthlyRegionalChart,
} from "@/domain/magazine/types";
import { getSiteOrigin } from "@/lib/kakao/share";
import { toKstDate, todayKst } from "@/lib/magazine/kst";
import { resolvePublicBaseUrl } from "@/lib/magazine/share-urls";
import {
  getDefaultSectionsForCadence,
  parseCadenceAnchor,
  type NewsletterCadence,
} from "@/lib/magazine/newsletter-cadence";
import { formatPriceKo, sanitizeDealAddress } from "@/lib/magazine/view-helpers";
import { formatPriceRange } from "@/lib/deal-card/price-band";
import {
  resolveCanonicalAreaLabel,
  resolveCanonicalAssetUse,
  resolveCanonicalDealHeadline,
  sqmToRoundedPyeong,
  toPositiveNumber,
} from "@/lib/deal-card/canonical-summary";
import {
  getLastActiveBrokerUserId,
  normalizeWorkspaceUserId,
  scopedWorkspaceStorageKey,
} from "@/lib/workspace/storage-namespace";

export type EditorPrimaryTabKey =
  | "cover"
  | "field_note"
  | "monthly_stats"
  | "news"
  | "theme_deals";

export interface EditorPrimaryTabDef {
  key: EditorPrimaryTabKey;
  label: string;
}

/**
 * 하위 호환용: 기존 테스트(newsletter-v2-advancement)에서 import 하는 주기별 탭 헬퍼 유지
 */
export function getPrimaryTabsForCadence(cadence: EditionType): EditorPrimaryTabDef[] {
  if (cadence === "daily") {
    return [
      { key: "cover", label: "1. 제목" },
      { key: "news", label: "2. 내용" },
      { key: "theme_deals", label: "3. 보내기" },
    ];
  }
  if (cadence === "monthly") {
    return [
      { key: "cover", label: "1. 제목" },
      { key: "monthly_stats", label: "2. 통계" },
      { key: "news", label: "3. 내용" },
      { key: "theme_deals", label: "4. 보내기" },
    ];
  }
  return [
    { key: "cover", label: "1. 제목" },
    { key: "field_note", label: "2. 브리핑" },
    { key: "news", label: "3. 내용" },
    { key: "theme_deals", label: "4. 보내기" },
  ];
}

export type NewsletterStepKey = "title" | "content" | "send" | "history";

export function mapToneStanceToMarketTemp(
  tone: NewsletterToneStance,
): MarketTemperature {
  if (tone === "positive") return "적극 매수";
  if (tone === "negative") return "조정 대기";
  return "선별 매수";
}

export function mapMarketTempToToneStance(
  temp: MarketTemperature | null | undefined,
): NewsletterToneStance | null {
  if (temp === "적극 매수") return "positive";
  if (temp === "선별 매수" || temp === "관망") return "neutral";
  if (temp === "조정 대기" || temp === "위기 경계") return "negative";
  return null;
}

export interface SavedEditionSummary {
  id: string;
  slug: string;
  title: string;
  status: string;
  updatedAt: string | null;
  publishedAt: string | null;
  dealCount: number;
  hasBriefing: boolean;
  summary?: string;
  briefingTitle?: string;
  briefingBody?: string;
  marketTemp?: MarketTemperature | null;
  toneStance?: NewsletterToneStance;
  showMarketTempBadge?: boolean;
  monthlyRegion?: MonthlyRegionKey;
  monthlyPairId?: MonthlyChartPairId;
  monthlyCharts?: MonthlyRegionalChart[];
  selectedDealIds?: string[];
  dealComments?: Record<string, string>;
  unitIssues?: AxiosUnitIssue[];
  sections?: { id: string; enabled: boolean }[];
  targetSegment?: NewsletterTargetSegment;
  issueDate?: string;
  publicUrl?: string;
  cadence?: NewsletterCadence | "special";
  /** v11.5 스튜디오 중개사의 한마디 3-칩 프롬프트 */
  deskPrompt?: import("@/domain/magazine/v11/types").DeskPrompt | null;
  brokerDeskComment?: string;
  /** v11.5 서버 결정론 내 돈 환산(LTV 60% · RTI 1.5배) 요약 */
  myMoneyImpact?: import("@/domain/magazine/v11/my-money-calculator").MyMoneyImpact | null;
}

export interface LocalNewsletterDraft {
  ownerUserId?: string;
  brokerId?: string;
  brokerSlug?: string;
  editionId?: string | null;
  slotSlug?: string;
  headline: string;
  summary: string;
  briefingTitle: string;
  briefingBody: string;
  issueYear: number;
  issueMonth: number;
  cadence: NewsletterCadence;
  issueDateStr: string;
  marketTemp: MarketTemperature | null;
  toneStance?: NewsletterToneStance;
  showMarketTempBadge?: boolean;
  monthlyRegion: MonthlyRegionKey;
  monthlyPairId?: MonthlyChartPairId;
  monthlyCharts?: MonthlyRegionalChart[];
  selectedDealIds: string[];
  dealComments: Record<string, string>;
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  unitIssues: AxiosUnitIssue[];
  sections: { id: string; enabled: boolean }[];
  targetSegment: NewsletterTargetSegment;
  publishedUrl?: string | null;
  serverPublished?: boolean;
  serverSavedDraft?: boolean;
  isExplicitNewSlot?: boolean;
  savedAt: string;
}

export interface StatusBannerState {
  tone: "success" | "error" | "info" | "warning";
  message: string;
  fallbackUrl?: string;
  profileCtaHref?: string;
  missingLabels?: string[];
}

export function getMissingBrokerProfileFields(
  brokerOffice?: string | null,
  brokerPhone?: string | null,
): Array<"상호명" | "연락처"> {
  const missing: Array<"상호명" | "연락처"> = [];
  if (!String(brokerOffice ?? "").trim()) missing.push("상호명");
  if (!String(brokerPhone ?? "").trim()) missing.push("연락처");
  return missing;
}

/**
 * API 에러 응답(특히 422 STATUTORY_DISCLOSURE_INCOMPLETE)에서 사용자 안내 배너 상태를 생성한다.
 */
export function buildApiErrorStatusBanner(
  status: number,
  json: unknown,
  fallbackMessage: string,
): StatusBannerState {
  const rec = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const errObj =
    rec.error && typeof rec.error === "object" ? (rec.error as Record<string, unknown>) : null;
  const code = typeof errObj?.code === "string" ? errObj.code : typeof rec.code === "string" ? rec.code : "";
  const rawMessage =
    typeof errObj?.message === "string"
      ? errObj.message
      : typeof rec.message === "string"
        ? rec.message
        : fallbackMessage;
  const rawMissing = Array.isArray(rec.missingLabels)
    ? rec.missingLabels
    : Array.isArray(errObj?.missingLabels)
      ? errObj.missingLabels
      : [];
  const missingLabels = rawMissing
    .filter((label): label is string => typeof label === "string" && label.trim().length > 0)
    .map((label) => label.trim());

  if (status === 422 && (code === "STATUTORY_DISCLOSURE_INCOMPLETE" || missingLabels.length > 0)) {
    const missingSuffix = missingLabels.length > 0 ? ` (미입력 항목: ${missingLabels.join(", ")})` : "";
    return {
      tone: "error",
      message: `${rawMessage || "법정 필수 중개사무소 정보가 미입력되어 발행을 완료할 수 없습니다."}${missingSuffix}`,
      profileCtaHref: "/broker/profile",
      missingLabels,
    };
  }

  return {
    tone: "error",
    message: rawMessage || fallbackMessage,
  };
}

export interface MagazineQueryAction {
  dealIds: string[];
  step?: NewsletterStepKey;
  insightsTab?: "subscribers" | "analytics";
}

/**
 * ?deals= / ?tab= / ?step= URL 쿼리 파라미터에서 초기 에디터 진입 액션을 해석한다.
 */
export function resolveMagazineQueryAction(
  searchParams: { get?: (key: string) => string | null } | null | undefined,
): MagazineQueryAction {
  const dealsParam = searchParams?.get?.("deals") || "";
  const tabParam = searchParams?.get?.("tab") || "";
  const stepParam = searchParams?.get?.("step") || "";
  const dealIds = dealsParam.split(",").map((s) => s.trim()).filter(Boolean);

  if (tabParam === "outreach" || tabParam === "subscribers") {
    return { dealIds, insightsTab: "subscribers" };
  }
  if (tabParam === "analytics") {
    return { dealIds, insightsTab: "analytics" };
  }
  if (tabParam === "theme_deals" || tabParam === "content" || stepParam === "deals" || stepParam === "content") {
    return { dealIds, step: "content" };
  }
  if (tabParam === "send" || tabParam === "publish" || stepParam === "publish" || stepParam === "send") {
    return { dealIds, step: "send" };
  }
  if (tabParam === "history" || stepParam === "history") {
    return { dealIds, step: "history" };
  }
  if (tabParam === "ai_assist" || tabParam === "cover" || tabParam === "title" || stepParam === "title") {
    return { dealIds, step: "title" };
  }
  return { dealIds, step: dealIds.length > 0 ? "content" : undefined };
}

export function buildSafePublicUrl(params: {
  brokerSlug: string;
  issueDate?: string | null;
  fallbackAnchorDate?: string | null;
  editionId?: string | null;
  targetSegment?: NewsletterTargetSegment;
}): string | null {
  const cleanSlug = params.brokerSlug.trim();
  if (!cleanSlug || cleanSlug === "me" || isUuidLike(cleanSlug)) {
    return null;
  }
  const isoDate = isValidIsoDate(params.issueDate)
    ? params.issueDate.trim()
    : isValidIsoDate(params.fallbackAnchorDate)
      ? params.fallbackAnchorDate.trim()
      : todayKst();
  const qs = new URLSearchParams();
  if (params.editionId && params.editionId.trim()) {
    qs.set("edition", params.editionId.trim());
  }
  if (params.targetSegment && params.targetSegment !== "all") {
    qs.set("target", params.targetSegment);
  }
  const query = qs.toString();
  const baseOrigin = resolvePublicBaseUrl() ?? getSiteOrigin();
  return `${baseOrigin}/magazine/${encodeURIComponent(cleanSlug)}/${encodeURIComponent(isoDate)}${query ? `?${query}` : ""}`;
}

export const LEGACY_DRAFT_STORAGE_KEY = "cre-newsletter-local-draft-v2";
export const SLOT_DRAFT_PREFIX = "cre-newsletter-draft-v3:";
export const LAST_ACTIVE_SLOT_SESSION_KEY = "cre-newsletter-last-slot-v3";

export function isValidIsoDate(val: unknown): val is string {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

export function isoTimestampToKstDate(val: unknown): string | undefined {
  if (typeof val !== "string" || !val.trim()) return undefined;
  if (isValidIsoDate(val)) return val.trim();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? undefined : toKstDate(parsed);
}

export function isUuidLike(val: string | null | undefined): boolean {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

export function buildDefaultEditorSections(
  cadenceVal: NewsletterCadence = "monthly",
): { id: string; enabled: boolean }[] {
  const cadenceDefaults = getDefaultSectionsForCadence(cadenceVal);
  const defaultMap = new Map(cadenceDefaults.map((item) => [item.id, item.enabled]));
  return DEFAULT_NEWSLETTER_BLOCKS.map((b) => ({
    id: b.id,
    enabled: defaultMap.has(b.id) ? Boolean(defaultMap.get(b.id)) : b.id !== "market_data",
  }));
}

export function normalizeEditorSections(
  rawSections: unknown,
  cadenceVal: NewsletterCadence = "monthly",
): { id: string; enabled: boolean }[] | undefined {
  if (!Array.isArray(rawSections) || rawSections.length === 0) return undefined;
  const map = new Map<string, boolean>();
  for (const item of rawSections) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      if (typeof rec.id === "string" && typeof rec.enabled === "boolean") {
        map.set(rec.id, rec.enabled);
      }
    }
  }
  if (map.size === 0) return undefined;
  const fallbackMap = new Map(
    buildDefaultEditorSections(cadenceVal).map((item) => [item.id, item.enabled]),
  );
  return DEFAULT_NEWSLETTER_BLOCKS.map((b) => {
    if (b.id === "field_note") {
      if (map.has("field_note") || map.has("ai_briefing")) {
        return {
          id: b.id,
          enabled: Boolean(map.get("field_note")) || Boolean(map.get("ai_briefing")),
        };
      }
      return {
        id: b.id,
        enabled: Boolean(fallbackMap.get(b.id)),
      };
    }
    return {
      id: b.id,
      enabled: map.has(b.id) ? Boolean(map.get(b.id)) : Boolean(fallbackMap.get(b.id)),
    };
  });
}

export function normalizeTargetSegment(raw: unknown): NewsletterTargetSegment | undefined {
  if (raw === "all" || raw === "buyer" || raw === "seller") return raw;
  if (Array.isArray(raw) && raw.length > 0) {
    const first = raw[0];
    if (first === "all" || first === "buyer" || first === "seller") return first;
  }
  return undefined;
}

export function normalizeMonthlyRegion(raw: unknown): MonthlyRegionKey | undefined {
  if (typeof raw !== "string") return undefined;
  const found = MONTHLY_REGION_PRESETS.find((p) => p.key === raw.trim());
  return found ? found.key : undefined;
}

export function normalizeMonthlyPairId(raw: unknown): MonthlyChartPairId {
  if (
    raw === "molit_bok" ||
    raw === "molit_band" ||
    raw === "reb_molit" ||
    raw === "reb_core3" ||
    raw === "molit_kosis" ||
    raw === "reb_kosis"
  ) {
    return raw;
  }
  return "molit_bok";
}

export function normalizeSavedMonthlyCharts(
  raw: unknown,
): MonthlyRegionalChart[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const valid = raw.filter(
    (c): c is MonthlyRegionalChart =>
      Boolean(c) &&
      typeof c === "object" &&
      typeof (c as MonthlyRegionalChart).title === "string" &&
      Array.isArray((c as MonthlyRegionalChart).series) &&
      (c as MonthlyRegionalChart).series.length > 0 &&
      (c as MonthlyRegionalChart).isPlaceholder !== true,
  );
  return valid.length > 0 ? valid.slice(0, 2) : undefined;
}

export function makeSlotStorageKey(
  editionIdVal: string | null | undefined,
  cadenceVal: NewsletterCadence | "special",
  slotSlug: string,
): string {
  if (editionIdVal && editionIdVal.trim()) {
    return `${SLOT_DRAFT_PREFIX}${editionIdVal.trim()}`;
  }
  return `${SLOT_DRAFT_PREFIX}${cadenceVal}:${slotSlug}`;
}

export function appendTargetSegmentToUrl(
  rawUrl: string | null | undefined,
  segment: NewsletterTargetSegment,
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  try {
    const isAbsolute = /^https?:\/\//i.test(trimmed);
    const parsed = new URL(trimmed, isAbsolute ? undefined : getSiteOrigin());
    if (segment !== "all") {
      parsed.searchParams.set("target", segment);
    } else if (parsed.searchParams.get("target") === "all") {
      parsed.searchParams.delete("target");
    }
    return isAbsolute ? parsed.toString() : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    if (segment === "all") return trimmed;
    const sep = trimmed.includes("?") ? "&" : "?";
    return `${trimmed}${sep}target=${encodeURIComponent(segment)}`;
  }
}

export function formatDealPriceLabel(rawWon: unknown, priceBand?: unknown): string {
  if (typeof priceBand === "string" && priceBand.includes("~") && priceBand.trim()) {
    return priceBand.trim();
  }
  const n = typeof rawWon === "number" ? rawWon : Number(rawWon);
  if (Number.isFinite(n) && n > 0) return formatPriceRange(n);
  if (typeof priceBand === "string" && priceBand.trim()) return priceBand.trim();
  return "-";
}

export function resolveNewsletterScopeUid(
  brokerIdVal?: string | null,
  brokerSlugVal?: string | null,
  fallbackUid?: string | null,
): string | null {
  return (
    normalizeWorkspaceUserId(brokerIdVal) ??
    normalizeWorkspaceUserId(fallbackUid) ??
    normalizeWorkspaceUserId(brokerSlugVal)
  );
}

export function readLastActiveSlotKey(scopeUid: string | null | undefined): string | null {
  if (typeof window === "undefined") return null;
  try {
    const uid = normalizeWorkspaceUserId(scopeUid);
    const scopedSessionKey = scopedWorkspaceStorageKey(
      LAST_ACTIVE_SLOT_SESSION_KEY,
      uid,
    );
    const scopedVal = window.sessionStorage.getItem(scopedSessionKey);
    if (scopedVal) return scopedVal;
    if (!uid) {
      return window.sessionStorage.getItem(LAST_ACTIVE_SLOT_SESSION_KEY);
    }
    return null;
  } catch {
    return null;
  }
}

export function writeLastActiveSlotKey(
  scopeUid: string | null | undefined,
  slotBaseKey: string,
): void {
  if (typeof window === "undefined") return;
  try {
    const uid = normalizeWorkspaceUserId(scopeUid);
    const scopedSessionKey = scopedWorkspaceStorageKey(
      LAST_ACTIVE_SLOT_SESSION_KEY,
      uid,
    );
    window.sessionStorage.setItem(scopedSessionKey, slotBaseKey);
    if (uid) {
      window.sessionStorage.removeItem(LAST_ACTIVE_SLOT_SESSION_KEY);
    } else if (!getLastActiveBrokerUserId()) {
      window.sessionStorage.setItem(LAST_ACTIVE_SLOT_SESSION_KEY, slotBaseKey);
    }
  } catch {
    // ignore sessionStorage errors
  }
}

export function clearLastActiveSlotKey(scopeUid: string | null | undefined): void {
  if (typeof window === "undefined") return;
  try {
    const uid = normalizeWorkspaceUserId(scopeUid);
    window.sessionStorage.removeItem(
      scopedWorkspaceStorageKey(LAST_ACTIVE_SLOT_SESSION_KEY, uid),
    );
    window.sessionStorage.removeItem(LAST_ACTIVE_SLOT_SESSION_KEY);
  } catch {
    // ignore sessionStorage errors
  }
}

export function isBrokerMismatch(
  draft: Record<string, unknown>,
  currentBrokerId: string,
  currentBrokerSlug: string,
  currentScopeUid?: string | null,
): boolean {
  const draftOwnerUid =
    typeof draft.ownerUserId === "string" ? draft.ownerUserId.trim() : "";
  const draftBrokerId = typeof draft.brokerId === "string" ? draft.brokerId.trim() : "";
  const draftBrokerSlug = typeof draft.brokerSlug === "string" ? draft.brokerSlug.trim() : "";
  const effectiveCurrentId = (currentBrokerId || currentScopeUid || "").trim();
  if (
    draftOwnerUid &&
    effectiveCurrentId &&
    draftOwnerUid !== effectiveCurrentId &&
    draftOwnerUid !== currentBrokerSlug
  ) {
    return true;
  }
  const idMismatch =
    Boolean(draftBrokerId && effectiveCurrentId) &&
    draftBrokerId !== effectiveCurrentId &&
    draftBrokerId !== currentBrokerSlug;
  const slugMismatch =
    Boolean(!draftBrokerId && draftBrokerSlug && currentBrokerSlug) &&
    draftBrokerSlug !== currentBrokerSlug &&
    draftBrokerSlug !== effectiveCurrentId;
  return idMismatch || slugMismatch;
}

export function mapServerEditionRowToSummary(
  row: Record<string, unknown>,
  currentBrokerSlug: string,
  buildPublicUrl: (params: {
    brokerSlug: string;
    issueDate?: string | null;
    fallbackAnchorDate?: string | null;
    editionId?: string | null;
    targetSegment?: NewsletterTargetSegment;
  }) => string | null,
): SavedEditionSummary {
  const content =
    row.content && typeof row.content === "object"
      ? (row.content as Record<string, unknown>)
      : {};
  const fieldNote =
    row.field_note && typeof row.field_note === "object"
      ? (row.field_note as Record<string, unknown>)
      : {};
  const rawDealIds = Array.isArray(row.featured_deal_ids)
    ? row.featured_deal_ids
    : Array.isArray(content.featured_deal_ids)
      ? content.featured_deal_ids
      : [];
  const dealIds = rawDealIds.map((d) => String(d ?? "").trim()).filter(Boolean);
  const rawComments =
    content.deal_comments && typeof content.deal_comments === "object"
      ? (content.deal_comments as Record<string, unknown>)
      : {};
  const dealCommentsMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawComments)) {
    if (typeof v === "string") dealCommentsMap[k] = v;
  }
  const isRowPublished = row.status === "published";
  const publishedKstDate = isoTimestampToKstDate(row.published_at);
  const rawIssueDate = isRowPublished
    ? publishedKstDate ??
      (isValidIsoDate(content.issueDate)
        ? content.issueDate.trim()
        : isValidIsoDate(content.issue_date)
          ? content.issue_date.trim()
          : isoTimestampToKstDate(row.created_at) ?? "")
    : isValidIsoDate(content.issueDate)
      ? content.issueDate.trim()
      : isValidIsoDate(content.issue_date)
        ? content.issue_date.trim()
        : publishedKstDate ??
          isoTimestampToKstDate(row.created_at) ??
          "";
  const rowId = String(row.id ?? "");
  const rowSlug = String(row.edition_label ?? "");
  const parsedCadence =
    row.edition_type === "special"
      ? "special"
      : parseCadenceAnchor(
          rowSlug,
          typeof row.edition_type === "string" ? row.edition_type : null,
        ).cadence;
  const extractedTargetSegment =
    normalizeTargetSegment(
      row.target_segments ?? content.target_segment ?? content.targetSegment,
    ) ?? "all";
  const extractedSections = normalizeEditorSections(
    content.sections,
    parsedCadence === "special" ? "weekly" : parsedCadence,
  );
  const extractedMonthlyRegion = normalizeMonthlyRegion(
    content.monthlyRegion ?? content.monthly_region,
  );
  const extractedMonthlyPairId = normalizeMonthlyPairId(
    content.monthlyPairId ?? content.monthly_pair_id,
  );
  const extractedMonthlyCharts = normalizeSavedMonthlyCharts(
    content.monthlyCharts ?? content.monthly_charts,
  );
  const computedPublicUrl =
    buildPublicUrl({
      brokerSlug: currentBrokerSlug,
      issueDate: rawIssueDate,
      editionId: rowId,
      targetSegment: extractedTargetSegment,
    }) ?? undefined;

  const extractedBriefing = String(
    content.briefing_body_md ??
      row.theme_body_md ??
      fieldNote.comment ??
      content.theme_body_md ??
      content.briefing ??
      "",
  ).trim();
  const rawSummaryCandidate = String(
    content.summary ?? content.briefing ?? content.ai_briefing ?? "",
  ).trim();
  const extractedSummary =
    rawSummaryCandidate && rawSummaryCandidate !== extractedBriefing
      ? rawSummaryCandidate
      : "";
  const extractedThemeTitle = String(
    row.theme_title ?? content.briefing_title ?? content.theme_title ?? "",
  ).trim();
  const extractedUnitIssues = resolveUnitIssuesFromData(content, {
    fallbackFromTopNews: true,
  });
  const restoredMarketTemp =
    typeof row.market_temp === "string"
      ? (row.market_temp as MarketTemperature)
      : typeof content.market_temp === "string"
        ? (content.market_temp as MarketTemperature)
        : null;
  const rawToneStance = content.tone_stance ?? content.toneStance;
  const extractedToneStance: NewsletterToneStance =
    rawToneStance === "positive" ||
    rawToneStance === "neutral" ||
    rawToneStance === "negative"
      ? rawToneStance
      : mapMarketTempToToneStance(restoredMarketTemp) ?? "neutral";
  const extractedShowMarketTempBadge =
    content.show_market_temp_badge === true || content.showMarketTempBadge === true;

  const rawDeskPrompt = content.deskPrompt as { question?: unknown; chips?: unknown } | null | undefined;
  const extractedDeskPrompt =
    rawDeskPrompt &&
    typeof rawDeskPrompt.question === "string" &&
    Array.isArray(rawDeskPrompt.chips) &&
    rawDeskPrompt.chips.length === 3 &&
    rawDeskPrompt.chips.every((c) => typeof c === "string")
      ? {
          question: rawDeskPrompt.question,
          chips: [rawDeskPrompt.chips[0], rawDeskPrompt.chips[1], rawDeskPrompt.chips[2]] as [string, string, string],
        }
      : null;
  const extractedBrokerDeskComment =
    typeof content.brokerDeskComment === "string" ? content.brokerDeskComment : "";
  const rawMyMoney = content.myMoneyImpact;
  const extractedMyMoneyImpact =
    rawMyMoney &&
    typeof rawMyMoney === "object" &&
    typeof (rawMyMoney as Record<string, unknown>).per10EokMonthlyLabel === "string" &&
    typeof (rawMyMoney as Record<string, unknown>).per100EokMonthlyLabel === "string"
      ? (rawMyMoney as import("@/domain/magazine/v11/my-money-calculator").MyMoneyImpact)
      : null;

  return {
    id: rowId,
    slug: rowSlug,
    title: String(row.title ?? content.headline ?? "").trim(),
    status: String(row.status ?? "draft"),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    publishedAt: typeof row.published_at === "string" ? row.published_at : null,
    dealCount: dealIds.length,
    hasBriefing: Boolean(extractedBriefing || extractedSummary),
    summary: extractedSummary,
    briefingTitle: extractedThemeTitle,
    briefingBody: extractedBriefing,
    deskPrompt: extractedDeskPrompt,
    brokerDeskComment: extractedBrokerDeskComment,
    myMoneyImpact: extractedMyMoneyImpact,
    marketTemp: restoredMarketTemp,
    toneStance: extractedToneStance,
    showMarketTempBadge: extractedShowMarketTempBadge,
    monthlyRegion: extractedMonthlyRegion,
    monthlyPairId: extractedMonthlyPairId,
    monthlyCharts: extractedMonthlyCharts,
    selectedDealIds: dealIds,
    dealComments: dealCommentsMap,
    unitIssues: extractedUnitIssues,
    sections: extractedSections,
    targetSegment: extractedTargetSegment,
    issueDate: rawIssueDate || undefined,
    publicUrl: computedPublicUrl,
    cadence: parsedCadence,
  };
}

export interface AssignableDealWithMetrics extends AssignableDealItem {
  buildingId?: string;
  posture?: string;
  isLandDev?: boolean;
  landPricePerPyeongLabel?: string;
  grossFloorAreaPyeong?: number;
  landAreaPyeong?: number;
  grossFloorAreaM2?: number;
  landAreaM2?: number;
}

function estimatePriceManwonForDeal(
  rawPrice: unknown,
  priceBand: string,
): number | null {
  const num =
    typeof rawPrice === "number"
      ? rawPrice
      : typeof rawPrice === "string"
        ? Number(rawPrice.replace(/,/g, "").trim())
        : NaN;
  if (Number.isFinite(num) && num > 0) {
    if (num >= 100_000_000) return Math.round(num / 10_000);
    if (num >= 10_000) return Math.round(num);
    return Math.round(num * 10_000);
  }
  const rangeMatch = (priceBand || "").match(/(\d+(?:\.\d+)?)\s*~\s*(\d+(?:\.\d+)?)\s*억/);
  if (rangeMatch) {
    const mid = (Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2;
    return Number.isFinite(mid) && mid > 0 ? Math.round(mid * 10_000) : null;
  }
  const singleMatch = (priceBand || "").match(/(\d+(?:\.\d+)?)\s*억/);
  if (singleMatch) {
    const val = Number(singleMatch[1]);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 10_000) : null;
  }
  return null;
}

const GENERIC_BLIND_BUILDING_WORDS =
  /(?:근생|근린|오피스|업무|사옥|수익|수익형|상가|메디컬|리테일|명도완료|리모델링|신축|코너|역세권|도보권|중소형|대형|통건물|복합)\s*빌딩$/;

const NON_PLACE_DONG_PREFIX = /^(?:부|유|공|변|자|행|아|기|연|합|작|가|활|출|이동)$/;

function extractKoreanDongToken(text: string): string | null {
  const re = /([가-힣]{1,8}동(?:\d+가)?)(?=$|[^가-힣0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text || "")) !== null) {
    const token = m[1];
    const stem = token.replace(/동(?:\d+가)?$/, "");
    if (stem && !NON_PLACE_DONG_PREFIX.test(stem)) {
      return token;
    }
  }
  return null;
}

function hasUnblindedBuildingNameOrDongMismatch(
  title: string,
  addrRegion: string,
): boolean {
  const cleanTitle = (title || "").trim();
  if (!cleanTitle) return false;
  const titleDong = extractKoreanDongToken(cleanTitle);
  const addrDong = extractKoreanDongToken(addrRegion);
  if (titleDong && addrDong && titleDong !== addrDong) {
    return true;
  }
  // English brand building names (e.g., "GREEN PK 빌딩", "THE PARK 빌딩")
  if (/[A-Za-z]{2,}[^()]*빌딩/.test(cleanTitle)) {
    return true;
  }
  // Proper Korean building names ending in "○○빌딩" (excluding generic blind descriptors like "근생빌딩", "오피스빌딩")
  if (/[가-힣]{2,6}빌딩(?=$|\s|\()/.test(cleanTitle) && !GENERIC_BLIND_BUILDING_WORDS.test(cleanTitle.replace(/\s*\([^)]*\)\s*$/, ""))) {
    return true;
  }
  return false;
}

export function mapBuildingRowsToAssignableDeals(
  rawList: unknown[],
): AssignableDealWithMetrics[] {
  const mapped = rawList
    .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
    .map((b, idx) => {
      const address = sanitizeDealAddress(String(b.address ?? b.dong ?? ""));
      const areaSignal = sanitizeDealAddress(
        String(b.area_signal ?? b.areaSignal ?? b.dong ?? address ?? ""),
      );
      const assetType = resolveCanonicalAssetUse({
        mainPurpose: b.main_purpose ?? b.mainPurpose,
        assetType: b.asset_type ?? b.assetType,
        fallbackUse: "근린생활시설",
      });
      const rawName = String(
        b.building_name ?? b.buildingName ?? b.name ?? b.title ?? "",
      ).trim();
      const regionForTitle = areaSignal || address;
      const safeRawName = hasUnblindedBuildingNameOrDongMismatch(rawName, regionForTitle)
        ? ""
        : rawName;
      const title =
        resolveCanonicalDealHeadline({
          brokerHeadline: safeRawName,
          region: regionForTitle,
          assetType,
        }) || `등록 매물 ${idx + 1}`;
      const priceBand = formatDealPriceLabel(
        b.sale_price ?? b.askingPriceWon ?? b.price,
        b.price_band ?? b.priceBand,
      );
      const layersObj =
        b.layers && typeof b.layers === "object"
          ? (b.layers as Record<string, unknown>)
          : {};
      const physicalLayer =
        layersObj.physical && typeof layersObj.physical === "object"
          ? (layersObj.physical as Record<string, unknown>)
          : {};
      const buildingLayer =
        layersObj.building && typeof layersObj.building === "object"
          ? (layersObj.building as Record<string, unknown>)
          : {};
      const postureRaw =
        b.investment_posture ??
        b.posture ??
        buildingLayer.investment_posture ??
        layersObj.posture;
      const posture =
        typeof postureRaw === "string" && postureRaw.trim()
          ? postureRaw.trim()
          : undefined;
      const gfaSqm =
        toPositiveNumber(b.gross_floor_area_m2) ??
        toPositiveNumber(b.grossFloorAreaM2) ??
        toPositiveNumber(b.total_gross_area_m2) ??
        toPositiveNumber(b.total_gross_area_sqm) ??
        toPositiveNumber(b.total_floor_area_sqm) ??
        toPositiveNumber(b.gfaSqm) ??
        toPositiveNumber(physicalLayer.gross_floor_area_m2) ??
        toPositiveNumber(physicalLayer.total_floor_area_sqm) ??
        undefined;
      const landSqm =
        toPositiveNumber(b.land_area_m2) ??
        toPositiveNumber(b.landAreaM2) ??
        toPositiveNumber(b.land_area_sqm) ??
        toPositiveNumber(b.landAreaSqm) ??
        toPositiveNumber(physicalLayer.land_area_m2) ??
        toPositiveNumber(physicalLayer.land_area_sqm) ??
        undefined;
      const gfaPyeong =
        toPositiveNumber(b.gross_floor_area_pyeong ?? b.grossFloorAreaPyeong) ??
        sqmToRoundedPyeong(gfaSqm) ??
        undefined;
      const landPyeong =
        toPositiveNumber(b.land_area_pyeong ?? b.landAreaPyeong) ??
        sqmToRoundedPyeong(landSqm) ??
        undefined;
      const areaLabel =
        resolveCanonicalAreaLabel({
          posture,
          explicitAreaLabel: b.area_label ?? b.areaLabel,
          gfaSqm,
          landSqm,
          gfaPyeong,
          landPyeong,
        }) || undefined;
      const hasIm =
        typeof b.has_im === "boolean"
          ? b.has_im
          : typeof b.hasIm === "boolean"
            ? b.hasIm
            : undefined;
      const isPendingMagazineDeal = Boolean(
        b.is_pending_magazine_deal ?? b.isPendingMagazineDeal,
      );
      const yieldNum =
        typeof b.grossYieldNetOfDeposit === "number" && b.grossYieldNetOfDeposit > 0
          ? b.grossYieldNetOfDeposit
          : typeof b.grossYieldPct === "number" && b.grossYieldPct > 0
            ? b.grossYieldPct
            : typeof b.cap_rate === "number"
              ? b.cap_rate
              : typeof b.capRatePct === "number"
                ? b.capRatePct
                : typeof b.yield === "number"
                  ? b.yield
                  : null;
      const isLandDev =
        posture === "land_dev" ||
        posture === "development" ||
        /(?:신축부지|개발부지|토지|나대지)/.test(`${title} ${assetType}`);
      const approxManwon = estimatePriceManwonForDeal(
        b.sale_price ?? b.askingPriceWon ?? b.price,
        priceBand,
      );
      const landPricePerPyeongLabel = isLandDev
        ? landPyeong && landPyeong > 0 && approxManwon && approxManwon > 0
          ? `대지 평당 약 ${Math.round(approxManwon / landPyeong).toLocaleString()}만 원`
          : landPyeong && landPyeong > 0
            ? `대지 약 ${Math.round(landPyeong).toLocaleString()}평`
            : "신축·개발 부지"
        : undefined;
      const effectiveYieldStr =
        isLandDev && (!yieldNum || yieldNum < 2.0)
          ? "-"
          : yieldNum && yieldNum > 0
            ? `${yieldNum.toFixed(2)}%`
            : "-";
      const rawId = String(b.id ?? `deal-${idx}`);
      const canonicalBid =
        typeof (b.building_id ?? b.buildingId) === "string" &&
        String(b.building_id ?? b.buildingId).trim()
          ? String(b.building_id ?? b.buildingId).trim()
          : rawId.startsWith("im-") && rawId.length > 3
            ? rawId.slice(3)
            : undefined;
      return {
        id: rawId,
        ...(canonicalBid ? { buildingId: canonicalBid } : {}),
        title,
        address: address || "주소 미입력",
        price: priceBand,
        priceBand,
        areaSignal: areaSignal || address || undefined,
        assetType,
        ...(posture ? { posture } : {}),
        ...(isLandDev ? { isLandDev: true } : {}),
        ...(landPricePerPyeongLabel ? { landPricePerPyeongLabel } : {}),
        ...(gfaPyeong !== undefined ? { grossFloorAreaPyeong: gfaPyeong } : {}),
        ...(landPyeong !== undefined ? { landAreaPyeong: landPyeong } : {}),
        ...(gfaSqm !== undefined ? { grossFloorAreaM2: gfaSqm } : {}),
        ...(landSqm !== undefined ? { landAreaM2: landSqm } : {}),
        ...(areaLabel ? { areaLabel } : {}),
        ...(hasIm !== undefined ? { hasIm } : {}),
        ...(isPendingMagazineDeal ? { isPendingMagazineDeal: true } : {}),
        yield: effectiveYieldStr,
        photoUrl:
          typeof b.photo_url === "string" && b.photo_url.trim() ? b.photo_url : null,
      };
    });

  const scoreCandidate = (item: AssignableDealWithMetrics): number => {
    let score = 0;
    const dong = extractKoreanDongToken(item.areaSignal || item.address);
    const isMechanical =
      !item.title ||
      (dong && item.title.startsWith(dong) && item.title.length <= dong.length + 10);
    if (!isMechanical) score += 4;
    if (item.yield && item.yield !== "-") score += 2;
    if (item.areaLabel) score += 1;
    if (item.photoUrl) score += 1;
    return score;
  };

  const deduped: AssignableDealWithMetrics[] = [];
  const indexByKey = new Map<string, number>();

  for (const item of mapped) {
    const dong = extractKoreanDongToken(item.areaSignal || item.address);
    const normPrice = (item.priceBand || item.price || "").trim();
    const keys: string[] = [];
    const normSelfId = item.id.startsWith("im-") ? item.id.slice(3) : item.id;
    keys.push(`id:${normSelfId}`);
    if (item.buildingId) {
      keys.push(`id:${item.buildingId.startsWith("im-") ? item.buildingId.slice(3) : item.buildingId}`);
    }
    if (dong && normPrice && normPrice !== "가격 협의" && normPrice !== "-") {
      keys.push(`prop:${dong}|${normPrice}`);
    }

    let existingIdx: number | undefined;
    for (const k of keys) {
      const found = indexByKey.get(k);
      if (found !== undefined) {
        existingIdx = found;
        break;
      }
    }

    if (existingIdx === undefined) {
      const nextIdx = deduped.length;
      deduped.push(item);
      for (const k of keys) indexByKey.set(k, nextIdx);
    } else {
      const prev = deduped[existingIdx];
      const preferIncoming = scoreCandidate(item) > scoreCandidate(prev);
      const primary = preferIncoming ? item : prev;
      const secondary = preferIncoming ? prev : item;
      const mergedIsLandDev = Boolean(primary.isLandDev || secondary.isLandDev);
      deduped[existingIdx] = {
        ...secondary,
        ...primary,
        ...(mergedIsLandDev ? { isLandDev: true } : {}),
        landPricePerPyeongLabel:
          primary.landPricePerPyeongLabel || secondary.landPricePerPyeongLabel,
        yield: mergedIsLandDev
          ? "-"
          : primary.yield !== "-"
            ? primary.yield
            : secondary.yield,
        photoUrl: primary.photoUrl || secondary.photoUrl,
        hasIm: Boolean(primary.hasIm || secondary.hasIm),
        ...(primary.isPendingMagazineDeal || secondary.isPendingMagazineDeal
          ? { isPendingMagazineDeal: true }
          : {}),
        buildingId: primary.buildingId || secondary.id,
      };
      for (const k of keys) indexByKey.set(k, existingIdx);
    }
  }

  return deduped;
}
