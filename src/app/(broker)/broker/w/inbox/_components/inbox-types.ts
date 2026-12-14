import type { ListStatusTone } from "@/components/workspace/list/WorkspaceList";
import { formatListDate, toListTime } from "@/lib/workspace/list-date";
import {
  formatKstDateYmd,
  parseKstCallbackDate,
} from "@/domain/inbox/callback-schedule";

export type InboxFilterType =
  | "all"
  | "registered"
  | "anonymous"
  | "todo"
  | "action_queue"
  | "views"
  | "viewed"
  | "vip"
  | "buyer"
  | "seller"
  | "newsletter"
  | "emailable"
  | "clients";

export type InboxEditorTabType = "todo" | "message" | "history";

export type InboxClientRole = "buyer" | "seller" | "tenant" | "partner";

export type InboxEmailDeliveryStatus = "ok" | "bounced" | "complained";

export type InboxAlimtalkTemplateId =
  | "TPL_INBOX_IM_APPROVED"
  | "TPL_INBOX_INQUIRY_REPLY"
  | "TPL_INBOX_TOUR_CONFIRMED"
  | "TPL_INBOX_CORRECTION_NOTICE";

export type InboxTransactionalBasis =
  | "im_request"
  | "property_inquiry"
  | "tour_booking"
  | "broker_manual";

export interface RecipientEvent {
  id: string;
  eventType: "open" | "dwell" | "gate_request" | "share";
  sourceEventType?: string;
  editionId?: string;
  description: string;
  timestamp: string;
  sectionName?: string;
}

export type InboxDispatchStatus =
  | "approved_issued"
  | "unconfirmed"
  | "sent"
  | "accepted"
  | "simulated"
  | "delivered"
  | "replied"
  | "manual_delivered"
  | "share_opened"
  | "bounced"
  | "complained"
  | "copied"
  | "copy_failed"
  | "prepared"
  | "imported"
  | "logged";

export interface InboxDispatchHistoryItem {
  id: string;
  eventType: string;
  channel: "email" | "kakao_copy" | "copy" | "newsletter" | "alimtalk" | "link" | "import" | "system";
  title: string;
  status: InboxDispatchStatus;
  createdAt: string;
  bounceReason?: string;
  shareUrl?: string;
  acceptedAt?: string;
  deliveredAt?: string;
  repliedAt?: string;
  providerEvidence?: string;
}

export interface InboxInquiryRecord {
  id: string;
  kind: "gate_request" | "property_inquiry";
  status: string;
  buildingId: string;
}

export interface InboxThreadItem {
  id: string;
  sourceKind?: "gate_request" | "property_inquiry";
  inquiryRecords?: InboxInquiryRecord[];
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  transactionalBasis?: InboxTransactionalBasis | null;
  hasTransactionalBasis?: boolean;
  clientCompany?: string;
  clientGrade: "VIP" | "일반" | "잠재";
  isVip?: boolean;
  clientRole?: InboxClientRole;
  preferredRegions?: string[];
  budgetManwon?: number | null;
  freeMemo?: string;
  emailDeliveryStatus?: InboxEmailDeliveryStatus;
  dispatchHistory?: InboxDispatchHistoryItem[];
  buildingTitle: string;
  buildingId: string;
  latestEvent: string;
  detail?: string;
  cleanMessage?: string;
  gateStatus?: "pending" | "approved" | "rejected" | "none";
  memo?: string;
  updatedAt: string;
  lastActivityAt?: string;
  openCount: number;
  dwellSeconds?: number;
  lastViewedAt?: string | null;
  isRead: boolean;
  status: "pending_gate" | "high_interest" | "active" | "revoked";
  shareToken: string;
  shareUrl?: string;
  events: RecipientEvent[];
  budget: string;
  preferredRegion: string;
  focusedSections?: string[];
  hasCorrectionNotice?: boolean;
  correctionMessage?: string;
  newsletterSubscribed?: boolean;
  newsletterStatus?: "active" | "pending" | "unsubscribed" | "none";
  crmClientId?: string;
  hasIm?: boolean;
  hasDealCard?: boolean;
  isArchived?: boolean;
  pendingArchiveRetry?: {
    linkedClientId: string;
    linkedClientName: string;
    buildingId: string;
  } | null;
  nextCallback?: {
    at: string;
    action?: "call" | "tour" | "send_material" | "";
    confirmed: boolean;
    status: "scheduled" | "completed" | "snoozed" | "cancelled";
  } | null;
}

export interface BrokerInventoryDeal {
  buildingId: string;
  title: string;
  region: string;
  priceBand: string;
  askingPriceManwon: number;
  capRatePct: number;
  hasIm?: boolean;
  hasDealCard?: boolean;
  address?: string;
  status?: string;
  isDeleted?: boolean;
}

export interface InboxWorkspacePageProps {
  initialThreads?: InboxThreadItem[];
}

export const INBOX_STORAGE_KEY_PREFIX = "credeal-w-inbox-v5";
export const INBOX_LEGACY_STORAGE_KEYS = [
  "credeal-w-inbox-v4",
  "credeal-w-inbox-v3",
  "credeal-w-inbox-v2",
];

export const ALIMTALK_EARLY_ACCESS_NOTICE =
  "Pro 알림톡 정식 연동 오픈 예정 — 이메일 발송 또는 카톡 인사말+링크 1초 복사를 바로 이용하실 수 있습니다";

export type KakaoOutreachPresetKind = "intro" | "followup_meeting" | "tour_guide";

export const KAKAO_OUTREACH_PRESET_OPTIONS: ReadonlyArray<{
  kind: KakaoOutreachPresetKind;
  label: string;
  shortLabel: string;
}> = [
  { kind: "intro", label: "첫 자료 전달", shortLabel: "첫 전달" },
  { kind: "followup_meeting", label: "검토 후 미팅 제안", shortLabel: "미팅 제안" },
  { kind: "tour_guide", label: "현장 방문 안내", shortLabel: "방문 안내" },
];

export interface PriorityContactSignal {
  isPriority: boolean;
  isContactable?: boolean;
  badgeLabel: string;
  detailLabel: string;
}

/**
 * 연락처(전화/이메일)가 없는 미등록 열람 스레드(`view_*`)인지 판별한다.
 */
export function isAnonymousViewerThread(
  thread: InboxThreadItem | null | undefined
): boolean {
  if (!thread) return false;
  return (
    thread.id.startsWith("view_") &&
    !isValidCallPhone(thread.clientPhone) &&
    !(thread.clientEmail || "").trim()
  );
}

export function hasReachableContact(
  thread: InboxThreadItem | null | undefined
): boolean {
  if (!thread || isAnonymousViewerThread(thread)) return false;
  return (
    isValidCallPhone(thread.clientPhone) ||
    Boolean((thread.clientEmail || "").trim() && (thread.clientEmail || "").includes("@"))
  );
}

/**
 * 확인된 문의·열람 요청 스레드인지 판별한다 (W05 SSOT).
 * 고객명·첫 문장·이메일 보유 여부로 문의를 추정하지 않는다.
 */
export function isConfirmedInquiryThread(
  thread: InboxThreadItem | null | undefined
): boolean {
  if (!thread || isAnonymousViewerThread(thread)) return false;
  if (Array.isArray(thread.inquiryRecords) && thread.inquiryRecords.length > 0) {
    return true;
  }
  if (thread.sourceKind === "gate_request" || thread.sourceKind === "property_inquiry") {
    return true;
  }
  if (
    thread.status === "pending_gate" ||
    thread.gateStatus === "pending" ||
    thread.gateStatus === "approved" ||
    thread.gateStatus === "rejected"
  ) {
    return true;
  }
  if (
    Array.isArray(thread.events) &&
    thread.events.some((ev) => ev?.eventType === "gate_request")
  ) {
    return true;
  }
  return false;
}

export interface BuildingInboxScopeSummary {
  buildingId: string;
  scopedThreads: InboxThreadItem[];
  inquiryThreads: InboxThreadItem[];
  anonymousThreads: InboxThreadItem[];
  registeredThreads: InboxThreadItem[];
  inquiryCount: number;
  pendingInquiryCount: number;
  anonymousViewCount: number;
  anonymousRowCount: number;
  registeredClientCount: number;
  reachableContactCount: number;
}

/**
 * 매물별·보관 범위별 문의 건수, 익명 열람 횟수, 등록 고객 수, 연락 수단 확인 고객 수를 단일 규칙으로 집계한다 (W05 SSOT).
 */
export function summarizeBuildingInboxScope(
  threads: ReadonlyArray<InboxThreadItem>,
  options: { buildingId?: string | null; includeArchived?: boolean } = {}
): BuildingInboxScopeSummary {
  const cleanBuildingId = (options.buildingId || "").trim();
  const includeArchived = Boolean(options.includeArchived);

  const scopedThreads = threads.filter((t) => {
    if (!includeArchived && t.isArchived === true) return false;
    if (cleanBuildingId) {
      return Boolean(t.buildingId) && t.buildingId.trim() === cleanBuildingId;
    }
    return true;
  });

  const anonymousThreads = scopedThreads.filter(
    (t) => isAnonymousViewerThread(t) && t.status !== "pending_gate"
  );
  const registeredThreads = scopedThreads.filter(
    (t) => t.status === "pending_gate" || !isAnonymousViewerThread(t)
  );
  const inquiryThreads = scopedThreads.filter((t) => isConfirmedInquiryThread(t));

  const canonicalInquiryIds = new Set<string>();
  let pendingInquiryCount = 0;
  for (const t of inquiryThreads) {
    if (t.status === "pending_gate" || t.gateStatus === "pending") {
      pendingInquiryCount += 1;
    }
    const matchingRecords = Array.isArray(t.inquiryRecords)
      ? t.inquiryRecords.filter(
          (r) =>
            Boolean(r?.id) &&
            (!cleanBuildingId || !r.buildingId || r.buildingId.trim() === cleanBuildingId)
        )
      : [];
    if (matchingRecords.length > 0) {
      for (const rec of matchingRecords) {
        canonicalInquiryIds.add(String(rec.id).replace(/^srv-/, "").trim());
      }
    } else {
      canonicalInquiryIds.add(String(t.id).replace(/^srv-/, "").trim());
    }
  }

  const anonymousViewCount = anonymousThreads.reduce(
    (sum, t) => sum + Math.max(1, Number(t.openCount || 0)),
    0
  );

  const registeredIdSet = new Set<string>();
  const reachableIdSet = new Set<string>();
  for (const t of registeredThreads) {
    const regKey = (t.crmClientId || t.id).trim();
    if (!regKey) continue;
    registeredIdSet.add(regKey);
    if (hasReachableContact(t)) {
      reachableIdSet.add(regKey);
    }
  }

  return {
    buildingId: cleanBuildingId,
    scopedThreads,
    inquiryThreads,
    anonymousThreads,
    registeredThreads,
    inquiryCount: canonicalInquiryIds.size,
    pendingInquiryCount,
    anonymousViewCount,
    anonymousRowCount: anonymousThreads.length,
    registeredClientCount: registeredIdSet.size,
    reachableContactCount: reachableIdSet.size,
  };
}

/**
 * 동명이인 고객·유사 매물명을 구분하기 위한 보조 식별 문구(회사·연락처 끝 4자리·권역)를 반환한다 (INBOX-22).
 */
export function getInboxThreadDisambiguator(
  thread: InboxThreadItem,
  allThreads: ReadonlyArray<InboxThreadItem>
): string {
  const myTitle = getInboxThreadDisplayTitle(thread).trim().toLowerCase();
  if (!myTitle) return "";
  const duplicateCount = allThreads.filter(
    (other) => getInboxThreadDisplayTitle(other).trim().toLowerCase() === myTitle
  ).length;
  if (duplicateCount <= 1) return "";

  const isAnon = isAnonymousViewerThread(thread);
  const company = !isAnon ? (thread.clientCompany || "").trim() : "";
  const phoneDigits = (thread.clientPhone || "").replace(/\D/g, "");
  const last4 = phoneDigits.length >= 4 ? `끝자리 ${phoneDigits.slice(-4)}` : "";
  const region =
    (thread.preferredRegion || "").trim() ||
    (thread.preferredRegions && thread.preferredRegions[0] ? thread.preferredRegions[0].trim() : "");
  const cleanBld = stripInternalTestPrefix((thread.buildingTitle || "").trim());
  const bldHint =
    cleanBld && cleanBld.toLowerCase() !== myTitle && cleanBld !== "관심 매물 미지정"
      ? cleanBld
      : "";

  return [company, last4, region, bldHint].filter(Boolean).slice(0, 2).join(" · ");
}

/**
 * 명시적으로 확정된 다음 연락 약속(`callback_confirmed === true`, `status === "scheduled"`) 중
 * 오늘(KST 기준) 일정인지 판별한다 (W12 · C27).
 */
export function isCallbackDueTodayOrPast(
  thread: InboxThreadItem | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!thread || isAnonymousViewerThread(thread)) return false;
  if (!thread.nextCallback) return false;
  if (!thread.nextCallback.confirmed || thread.nextCallback.status !== "scheduled") return false;
  const cbDate = parseKstCallbackDate(thread.nextCallback.at);
  if (!cbDate) return false;
  return formatKstDateYmd(cbDate) === formatKstDateYmd(new Date(nowMs));
}

/**
 * '🔥 관심 높음만 보기' 토글과 목록 필터가 동일하게 사용하는 SSOT.
 * 익명 열람 스레드(`view_*`)는 절대 관심 높음으로 승격하지 않는다 (INBOX-01).
 */
export function isPriorityHotThread(
  thread: InboxThreadItem | null | undefined
): boolean {
  if (!thread || thread.status === "revoked") return false;
  if (isAnonymousViewerThread(thread)) return false;
  return (
    thread.status === "high_interest" ||
    thread.openCount >= 2 ||
    (thread.dwellSeconds ?? 0) >= 60
  );
}

const RAW_UUID_TITLE_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function stripInternalTestPrefix(raw: string): string {
  return raw.replace(/^\[(?:합성시험|테스트|TEST|QA)[^\]]*\]\s*/i, "").trim();
}

/**
 * 익명/미입력 열람자는 매물·자료명을 1순위 제목으로 노출해 목록 구분성을 높인다.
 */
export function getInboxThreadDisplayTitle(thread: InboxThreadItem): string {
  const cleanBuilding = stripInternalTestPrefix((thread.buildingTitle || "").trim());
  const hasMeaningfulBuilding =
    Boolean(cleanBuilding) &&
    !RAW_UUID_TITLE_RE.test(cleanBuilding) &&
    cleanBuilding !== "관심 매물 미지정" &&
    cleanBuilding !== "관심 매물";

  if (
    isAnonymousViewerThread(thread) ||
    thread.clientName === "익명 열람객" ||
    thread.clientName === "이름 미입력 고객"
  ) {
    if (hasMeaningfulBuilding) return cleanBuilding;
    if (thread.latestEvent?.includes("뉴스레터")) return "부동산뉴스";
    return thread.clientName;
  }
  return thread.clientName;
}

/**
 * 카톡 프리셋 전환 시 2열 본문 입력창에 즉시 반영할 깔끔한 2문장 초안을 생성한다.
 */
export function buildKakaoPresetDraftBody(
  kind: KakaoOutreachPresetKind,
  params: { clientName?: string; buildingTitle?: string }
): string {
  const rawName = String(params.clientName ?? "")
    .trim()
    .replace(/님$/, "");
  const nameLabel =
    !rawName || rawName === "익명 열람객" || rawName === "이름 미입력 고객"
      ? "고객님"
      : `${rawName}님`;
  const buildingLabel =
    String(params.buildingTitle ?? "").trim() || "검토 매물";

  if (kind === "followup_meeting") {
    return `${nameLabel}, 안녕하세요. 보내드린 [${buildingLabel}] 자료는 잘 살펴보셨는지요.\n궁금하실 만한 임대현황과 수익 세부 내역을 정리해 두었으니, 편하신 시간에 차 한잔 나누며 직접 브리핑해 드리겠습니다.`;
  }
  if (kind === "tour_guide") {
    return `${nameLabel}, 안녕하세요. [${buildingLabel}] 현장 동선과 층별 구성을 직접 보실 수 있도록 방문 일정을 안내드립니다.\n원하시는 요일과 시간대를 알려주시면 건물 내·외부를 편히 보실 수 있게 미리 준비하겠습니다.`;
  }
  return `${nameLabel}, 안녕하세요. 관심 가져주신 [${buildingLabel}] 상세 자료와 임대 현황을 보내드립니다.\n살펴보시면서 궁금하신 점이나 현장 확인이 필요하시면 편하게 말씀해 주세요.`;
}

/**
 * 열람 요청 대기 중이거나 2회 이상 열람·60초 이상 체류한 고객에게
 * '먼저 연락할 타이밍' 신호를 계산한다.
 */
export function computePriorityContactSignal(
  thread: InboxThreadItem | null | undefined
): PriorityContactSignal | null {
  if (!thread || thread.status === "revoked") return null;
  if (thread.gateStatus === "pending") {
    return {
      isPriority: true,
      badgeLabel: "🔔 자료 요청 대기",
      detailLabel: "고객이 상세 자료 열람을 요청했습니다 — 지금 승인·전달해 주세요",
    };
  }
  const dwell = Math.max(0, Number(thread.dwellSeconds ?? 0));
  if (thread.openCount >= 2 || dwell >= 60) {
    const dwellText = dwell > 0 ? ` · 체류 ${dwell}초` : "";
    const hasContact =
      !isAnonymousViewerThread(thread) &&
      (isValidCallPhone(thread.clientPhone) || Boolean((thread.clientEmail || "").trim()));
    if (!hasContact) {
      return {
        isPriority: true,
        isContactable: false,
        badgeLabel: "🔥 반복 열람 신호",
        detailLabel: `열람 ${thread.openCount}회${dwellText} — 연락처 미등록 열람자입니다 (문의 접수 시 자동 연결)`,
      };
    }
    return {
      isPriority: true,
      isContactable: true,
      badgeLabel: "🔥 집중 열람 · 먼저 연락",
      detailLabel: `열람 ${thread.openCount}회${dwellText} — 검토 온도가 높아 안부 연락 적기입니다`,
    };
  }
  return null;
}

/**
 * 선임 중개사가 고객에게 카톡·문자로 바로 붙여넣는 3가지 상황별 인사말을 생성한다.
 * 서버가 발급한 개인별 추적 링크(?sid=...)를 그대로 보존한다.
 */
export function buildKakaoOutreachPreset(
  kind: KakaoOutreachPresetKind,
  params: {
    clientName?: string;
    buildingTitle?: string;
    shareUrl: string;
    headline?: string;
    brief?: string;
  }
): string {
  const cleanedRaw = String(params.clientName ?? "")
    .trim()
    .replace(/님$/, "");
  const rawName = /^(?:익명\s*열람객|미확인\s*열람객|열람객|이름\s*미입력\s*고객)$/i.test(
    cleanedRaw
  )
    ? ""
    : cleanedRaw;
  const nameLabel = rawName ? `${rawName}님` : "고객님";
  const buildingLabel = String(params.buildingTitle ?? "").trim() || "검토 매물";
  const urlLine = String(params.shareUrl ?? "").trim();
  const headlineLine = String(params.headline ?? "").trim();
  const briefLine = String(params.brief ?? "").trim();

  if (briefLine) {
    const hasGreeting =
      /^(?:안녕하세요|고객님\s*[,!.]?)/.test(briefLine) ||
      briefLine.includes("안녕하세요") ||
      (Boolean(rawName) && briefLine.includes(rawName));
    const urlHeading =
      kind === "followup_meeting"
        ? "▼ 자료 다시 보기"
        : kind === "tour_guide"
          ? "▼ 위치·제원 요약 보기"
          : "▼ 자료 바로 보기";
    return [
      ...(hasGreeting ? [] : [`${nameLabel}, 안녕하세요. [${buildingLabel}] 안내드립니다.`]),
      ...(headlineLine ? [headlineLine] : []),
      briefLine,
      `${urlHeading}\n${urlLine}`,
    ].join("\n\n");
  }

  if (kind === "followup_meeting") {
    return [
      `${nameLabel}, 안녕하세요. 보내드린 [${buildingLabel}] 자료는 잘 살펴보셨는지요.`,
      "궁금하실 만한 임대현황과 수익 세부 내역을 간단히 정리해 두었습니다.",
      `▼ 자료 다시 보기\n${urlLine}`,
      "편하신 시간에 차 한잔 나누며 상세 내용을 직접 브리핑해 드리겠습니다.",
    ].join("\n\n");
  }

  if (kind === "tour_guide") {
    return [
      `${nameLabel}, 안녕하세요. [${buildingLabel}] 현장 동선과 층별 구성을 직접 보실 수 있도록 방문 일정을 안내드립니다.`,
      `▼ 위치·제원 요약 보기\n${urlLine}`,
      "원하시는 요일과 시간대를 알려주시면 건물 내·외부를 편히 보실 수 있게 미리 준비하겠습니다.",
    ].join("\n\n");
  }

  return [
    `${nameLabel}, 안녕하세요. 검토 요청하신 [${buildingLabel}] 요약 자료를 보내드립니다.`,
    ...(headlineLine ? [headlineLine] : []),
    `▼ 자료 바로 보기\n${urlLine}`,
    "살펴보시고 궁금하신 점이나 현장 확인이 필요하시면 편히 답장 주십시오.",
  ].join("\n\n");
}

export function formatPhoneKo(raw: string): string {
  if (raw.includes("@")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("01")) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    if (digits.startsWith("02")) {
      return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 9 && digits.startsWith("02")) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }
  return raw;
}

export function isValidCallPhone(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("@")) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8;
}

export function sanitizeClientPhone(raw: unknown): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (
    !trimmed ||
    trimmed.includes("@") ||
    trimmed === "010-0000-0000" ||
    trimmed === "01000000000"
  ) {
    return "";
  }
  return formatPhoneKo(trimmed);
}

export function parsePreferredRegionsList(
  raw: string | string[] | null | undefined
): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter((item) => item.length > 0)
      )
    );
  }
  if (typeof raw !== "string" || !raw.trim()) return [];
  return Array.from(
    new Set(
      raw
        .split(/[,/]+/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
    )
  );
}

export function parseBudgetManwonValue(
  raw: string | number | null | undefined
): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (typeof raw !== "string" || !raw.trim()) return null;
  const cleaned = raw.replace(/,/g, "").trim();

  // Range e.g. "100~130억" -> take upper target in 만원
  const rangeEokMatch = cleaned.match(
    /(\d+(?:\.\d+)?)\s*[~\-]\s*(\d+(?:\.\d+)?)\s*억/
  );
  if (rangeEokMatch) {
    const upper = Number(rangeEokMatch[2]);
    if (Number.isFinite(upper) && upper > 0) return Math.round(upper * 10_000);
  }

  // "85억 5000만" or "60억"
  const eokMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*억(?:\s*(\d+(?:\.\d+)?)\s*만?)?/);
  if (eokMatch) {
    const eok = Number(eokMatch[1]);
    const man = eokMatch[2] ? Number(eokMatch[2]) : 0;
    if (Number.isFinite(eok) && eok > 0) {
      return Math.round(eok * 10_000 + (Number.isFinite(man) ? man : 0));
    }
  }

  // "5000만원" or "5000만"
  const manMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*만(?:원)?$/);
  if (manMatch) {
    const man = Number(manMatch[1]);
    return Number.isFinite(man) && man > 0 ? Math.round(man) : null;
  }

  // Pure numeric 만원 e.g. "480000"
  if (/^\d+$/.test(cleaned)) {
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
  }

  return null;
}

export function formatClientRoleLabel(role?: InboxClientRole): string {
  if (role === "seller") return "매도";
  if (role === "tenant") return "임차";
  if (role === "partner") return "공동중개";
  return "매수";
}

export function formatDispatchChannelLabel(
  channel: InboxDispatchHistoryItem["channel"] | string
): string {
  if (channel === "email") return "이메일";
  if (channel === "kakao_copy" || channel === "copy") return "카톡 복사";
  if (channel === "newsletter") return "뉴스레터";
  if (channel === "alimtalk") return "알림톡";
  if (channel === "import") return "연락처 등록";
  if (channel === "link") return "전용 링크";
  if (channel === "system") return "시스템";
  return "발송";
}

function formatShortDispatchTs(raw?: string): string {
  if (!raw || !raw.trim()) return "";
  const formatted = formatListDate(raw.trim());
  return formatted && formatted !== "-" ? formatted : "";
}

export function formatDispatchStatusBadge(
  status: InboxDispatchHistoryItem["status"] | string,
  meta?: {
    acceptedAt?: string;
    deliveredAt?: string;
    repliedAt?: string;
    createdAt?: string;
  }
): { label: string; cls: string } {
  if (status === "approved_issued" || status === "unconfirmed") {
    return {
      label: "링크 발급 · 전달 미확인",
      cls: "border border-emerald-200 bg-emerald-50 text-emerald-900",
    };
  }
  if (status === "share_opened") {
    return {
      label: "공유 창 열림 · 전달 미확인",
      cls: "border border-amber-200 bg-amber-50 text-amber-950",
    };
  }
  if (status === "bounced") {
    return {
      label: "⚠️ 이메일 반송됨",
      cls: "border border-rose-300 bg-rose-100 text-rose-900",
    };
  }
  if (status === "complained") {
    return {
      label: "수신차단",
      cls: "border border-amber-300 bg-amber-100 text-amber-950",
    };
  }
  if (status === "replied") {
    const ts = formatShortDispatchTs(meta?.repliedAt);
    return {
      label: ts ? `회신 확인 · ${ts}` : "회신 확인",
      cls: "border border-emerald-300 bg-emerald-100 text-emerald-950",
    };
  }
  if (status === "delivered") {
    const ts = formatShortDispatchTs(meta?.deliveredAt);
    return {
      label: ts ? `도달 확인 · ${ts}` : "도달 확인",
      cls: "border border-emerald-200 bg-emerald-100 text-emerald-900",
    };
  }
  if (status === "manual_delivered") {
    return {
      label: "직접 전달 기록 · 작성자 입력",
      cls: "border border-teal-200 bg-teal-50 text-teal-900",
    };
  }
  if (status === "simulated") {
    return {
      label: "시험 발송 · 실제 발송 0",
      cls: "border border-amber-300 bg-amber-50 text-amber-950",
    };
  }
  if (status === "copied") {
    return {
      label: "복사 완료 · 직접 보내세요",
      cls: "border border-sky-200 bg-sky-50 text-sky-900",
    };
  }
  if (status === "copy_failed") {
    return {
      label: "복사 실패 · 다시 시도",
      cls: "border border-amber-300 bg-amber-50 text-amber-950",
    };
  }
  if (status === "prepared") {
    return {
      label: "문구 준비됨 · 전달 미확인",
      cls: "border border-indigo-200 bg-indigo-50 text-indigo-900",
    };
  }
  if (status === "imported") {
    return {
      label: "연락처 등록됨",
      cls: "border border-teal-200 bg-teal-50 text-teal-900",
    };
  }
  if (status === "logged") {
    return {
      label: "기록됨",
      cls: "border border-slate-200 bg-slate-50 text-slate-700",
    };
  }
  if (status === "sent" || status === "accepted") {
    const ts = formatShortDispatchTs(meta?.acceptedAt);
    return {
      label: ts ? `발송 접수 · ${ts}` : "발송 접수",
      cls: "border border-blue-200 bg-blue-50 text-blue-900",
    };
  }
  return {
    label: "기록됨",
    cls: "border border-slate-200 bg-slate-100 text-slate-800",
  };
}

export function parseRawGateReason(raw: unknown): {
  requesterName?: string;
  requesterPhone?: string;
  requesterEmail?: string;
  requesterCompany?: string;
  cleanMessage?: string;
} {
  if (typeof raw !== "string" || !raw.trim()) return {};
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const rawParsedEmail =
        typeof parsed.email === "string"
          ? parsed.email
          : typeof parsed.requester_email === "string"
          ? parsed.requester_email
          : typeof parsed.requesterEmail === "string"
          ? parsed.requesterEmail
          : "";
      const requesterEmail = rawParsedEmail.trim().includes("@")
        ? rawParsedEmail.trim()
        : undefined;
      return {
        requesterName:
          typeof parsed.name === "string"
            ? parsed.name.trim()
            : typeof parsed.requesterName === "string"
            ? parsed.requesterName.trim()
            : undefined,
        requesterPhone: sanitizeClientPhone(
          parsed.phone || parsed.contact || parsed.requesterPhone
        ),
        requesterEmail,
        requesterCompany:
          typeof parsed.company === "string"
            ? parsed.company.trim()
            : typeof parsed.organization === "string"
            ? parsed.organization.trim()
            : undefined,
        cleanMessage:
          typeof parsed.message === "string"
            ? parsed.message.trim()
            : typeof parsed.reason === "string"
            ? parsed.reason.trim()
            : undefined,
      };
    } catch {
      return { cleanMessage: trimmed };
    }
  }
  const bracketMatch = trimmed.match(
    /^\[신청자:\s*([^/\]\n]+?)(?:\s*\/\s*연락처:\s*([^\]\n]+?))?\]\s*(.*)$/
  );
  if (bracketMatch) {
    return {
      requesterName: bracketMatch[1]?.trim() || undefined,
      requesterPhone: sanitizeClientPhone(bracketMatch[2]),
      cleanMessage: bracketMatch[3]?.trim() || "IM 열람을 요청했습니다.",
    };
  }
  const marketMatch = trimmed.match(
    /성함\/기업명:\s*([^,\n]+?)(?:,\s*연락처:\s*([^\n]+))?$/
  );
  if (marketMatch) {
    return {
      requesterName: marketMatch[1]?.trim() || undefined,
      requesterPhone: sanitizeClientPhone(marketMatch[2]),
      cleanMessage: "IM 열람을 요청했습니다.",
    };
  }
  return { cleanMessage: trimmed };
}

export function parseFilterParam(raw: string | null): InboxFilterType | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "registered") return "registered";
  if (normalized === "anonymous" || normalized === "anon") return "anonymous";
  if (normalized === "todo" || normalized === "im_requests") return "todo";
  if (normalized === "action_queue" || normalized === "today") return "action_queue";
  if (normalized === "viewing" || normalized === "views") return "views";
  if (normalized === "viewed") return "viewed";
  if (normalized === "vip") return "vip";
  if (normalized === "buyer") return "buyer";
  if (normalized === "seller") return "seller";
  if (normalized === "newsletter") return "newsletter";
  if (normalized === "emailable") return "emailable";
  if (normalized === "clients" || normalized === "subscribers") return "clients";
  if (normalized === "all") return "all";
  return null;
}

export function matchesInboxThreadFilter(
  thread: InboxThreadItem,
  filter: InboxFilterType,
  rawQuery: string
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (q) {
    const qDigits = q.replace(/\D/g, "");
    const isPhoneLikeQuery = /^[\d\s\-+()]+$/.test(q) && qDigits.length >= 2;
    const phoneDigits = thread.clientPhone.replace(/\D/g, "");
    const regionsText = (thread.preferredRegions || []).join(" ").toLowerCase();
    const callNotesText = [
      thread.memo || "",
      thread.freeMemo || "",
      thread.cleanMessage || "",
      thread.latestEvent || "",
      ...thread.events.map((ev) => ev.description || ""),
    ]
      .join(" ")
      .toLowerCase();

    const matched =
      thread.clientName.toLowerCase().includes(q) ||
      thread.clientPhone.toLowerCase().includes(q) ||
      (thread.clientEmail || "").toLowerCase().includes(q) ||
      ((isPhoneLikeQuery || qDigits.length >= 4) &&
        qDigits.length > 0 &&
        phoneDigits.includes(qDigits)) ||
      (thread.clientCompany || "").toLowerCase().includes(q) ||
      thread.buildingTitle.toLowerCase().includes(q) ||
      thread.preferredRegion.toLowerCase().includes(q) ||
      regionsText.includes(q) ||
      callNotesText.includes(q);

    if (!matched) return false;
  }

  if (filter === "registered") {
    return thread.status === "pending_gate" || !isAnonymousViewerThread(thread);
  }
  if (filter === "anonymous") {
    return isAnonymousViewerThread(thread) && thread.status !== "pending_gate";
  }
  if (filter === "todo") {
    return thread.status === "pending_gate" || thread.gateStatus === "pending";
  }
  if (filter === "action_queue") {
    return true;
  }
  if (filter === "views" || filter === "viewed") {
    return (
      thread.openCount > 0 ||
      (thread.dwellSeconds ?? 0) > 0 ||
      thread.status === "high_interest" ||
      thread.id.startsWith("view_")
    );
  }
  if (filter === "vip") {
    return thread.isVip === true || thread.clientGrade === "VIP";
  }
  if (filter === "buyer") {
    return (thread.clientRole || "buyer") === "buyer" && !thread.id.startsWith("view_");
  }
  if (filter === "seller") {
    return thread.clientRole === "seller";
  }
  if (filter === "newsletter") {
    return (
      !thread.id.startsWith("view_") &&
      (Boolean(thread.newsletterSubscribed) || thread.id.startsWith("sub_"))
    );
  }
  if (filter === "emailable") {
    const email = (thread.clientEmail || "").trim();
    return (
      email.length > 0 &&
      email.includes("@") &&
      thread.emailDeliveryStatus !== "bounced" &&
      thread.emailDeliveryStatus !== "complained"
    );
  }
  if (filter === "clients") {
    return (
      thread.id.startsWith("custom_") ||
      thread.id.startsWith("cli-") ||
      thread.id.startsWith("sub_")
    );
  }
  return true;
}

export function normalizeServerThread(rawInput: unknown): InboxThreadItem {
  const raw = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const parsedReason = parseRawGateReason(
    raw?.detail || raw?.reason || raw?.gateReason || raw?.cleanMessage
  );
  const rawPhoneCandidate = String(
    raw?.clientPhone || raw?.requesterPhone || parsedReason.requesterPhone || ""
  ).trim();
  const phone = sanitizeClientPhone(rawPhoneCandidate);
  const rescuedEmailFromPhone = rawPhoneCandidate.includes("@") ? rawPhoneCandidate : "";
  const resolvedNormalizedEmail =
    typeof raw?.clientEmail === "string" && raw.clientEmail.trim()
      ? raw.clientEmail.trim()
      : typeof raw?.requester_email === "string" && raw.requester_email.trim()
      ? raw.requester_email.trim()
      : typeof raw?.requesterEmail === "string" && raw.requesterEmail.trim()
      ? raw.requesterEmail.trim()
      : typeof raw?.email === "string" && raw.email.trim()
      ? raw.email.trim()
      : parsedReason.requesterEmail || rescuedEmailFromPhone;
  const rawIdStr = String(raw?.id || "");
  const isAnonRaw =
    rawIdStr.startsWith("view_") && !isValidCallPhone(phone) && !resolvedNormalizedEmail;

  const rawStatus = String(raw?.status || "active");
  const mappedStatus: InboxThreadItem["status"] =
    rawStatus === "pending_gate"
      ? "pending_gate"
      : rawStatus === "revoked"
      ? "revoked"
      : !isAnonRaw &&
        (rawStatus === "hot_lead" || rawStatus === "high_interest" || Number(raw?.openCount) >= 3)
      ? "high_interest"
      : "active";

  const clientName =
    String(
      raw?.clientName ||
        raw?.requesterName ||
        parsedReason.requesterName ||
        "이름 미입력 고객"
    ).trim() || "이름 미입력 고객";
  const buildingTitle =
    String(raw?.buildingTitle || raw?.building_label || "관심 매물").trim() || "관심 매물";
  const buildingId = String(raw?.buildingId || raw?.building_id || "").trim();
  const hasIm: boolean | undefined =
    typeof raw?.hasIm === "boolean" ? raw.hasIm : undefined;
  const hasDealCard: boolean | undefined =
    typeof raw?.hasDealCard === "boolean" ? raw.hasDealCard : undefined;
  const openCountRaw = Math.max(0, Number(raw?.openCount ?? 0));
  const hasActualView = openCountRaw > 0 || rawIdStr.startsWith("view_");
  const rawCleanMessage = String(
    raw?.cleanMessage ?? parsedReason.cleanMessage ?? ""
  ).trim();
  const cleanMessage = isAnonRaw
    ? ""
    : rawCleanMessage === "상세 자료를 열람했습니다" ||
      rawCleanMessage === "상세 자료를 열람했습니다."
    ? ""
    : rawCleanMessage;

  const focusedSections = Array.isArray(raw?.focusedSections)
    ? raw.focusedSections.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
    : [];

  const events: RecipientEvent[] = Array.isArray(raw?.events)
    ? raw.events.map((evRaw: unknown, idx: number) => {
        const ev = (evRaw && typeof evRaw === "object" ? evRaw : {}) as Record<string, unknown>;
        return {
          id: String(ev?.id || `ev-${raw?.id || idx}-${idx}`),
          eventType:
            ev?.eventType === "gate_request" ||
            ev?.eventType === "dwell" ||
            ev?.eventType === "share"
              ? ev.eventType
              : "open",
          ...(typeof ev?.sourceEventType === "string" && ev.sourceEventType
            ? { sourceEventType: ev.sourceEventType }
            : {}),
          ...(typeof ev?.editionId === "string" && ev.editionId
            ? { editionId: ev.editionId }
            : {}),
          description:
            parseRawGateReason(ev?.description).cleanMessage ||
            String(ev?.description || "상세 자료를 열람했습니다."),
          timestamp: String(ev?.timestamp || "방금"),
          sectionName: typeof ev?.sectionName === "string" ? ev.sectionName : undefined,
        };
      })
    : mappedStatus === "pending_gate"
    ? [
        {
          id: `ev-${raw?.id || Date.now()}`,
          eventType: "gate_request",
          description: `IM 열람 요청: ${cleanMessage || "IM 열람을 요청했습니다."}`,
          timestamp: String(raw?.updatedAt || "방금"),
        },
      ]
    : hasActualView
    ? [
        {
          id: `ev-${raw?.id || Date.now()}`,
          eventType: "open",
          description: "상세 자료를 열람했습니다",
          timestamp: String(raw?.updatedAt || "방금"),
        },
      ]
    : [];

  const shareToken = String(raw?.shareToken || "").trim();
  const shareUrl =
    typeof raw?.shareUrl === "string"
      ? raw.shareUrl
      : buildingId
      ? hasIm === false
        ? `/dc/${encodeURIComponent(buildingId)}`
        : shareToken
        ? `/im-lite/${encodeURIComponent(buildingId)}?token=${encodeURIComponent(shareToken)}`
        : ""
      : "";

  const isVip =
    typeof raw?.isVip === "boolean" ? raw.isVip : raw?.clientGrade === "VIP";
  const clientGrade: InboxThreadItem["clientGrade"] =
    raw?.clientGrade === "VIP" || isVip
      ? "VIP"
      : raw?.clientGrade === "잠재"
      ? "잠재"
      : "일반";

  const clientRole: InboxClientRole =
    raw?.clientRole === "seller" ||
    raw?.clientRole === "tenant" ||
    raw?.clientRole === "partner"
      ? raw.clientRole
      : "buyer";

  const preferredRegions = Array.isArray(raw?.preferredRegions)
    ? parsePreferredRegionsList(raw.preferredRegions as string[])
    : parsePreferredRegionsList(typeof raw?.preferredRegion === "string" ? raw.preferredRegion : "");

  const preferredRegion =
    String(raw?.preferredRegion || "").trim() || preferredRegions.join(", ");

  const budget = String(raw?.budget || "").trim();
  const budgetManwon =
    typeof raw?.budgetManwon === "number" && Number.isFinite(raw.budgetManwon)
      ? raw.budgetManwon
      : parseBudgetManwonValue(budget);

  const freeMemo = typeof raw?.freeMemo === "string" ? raw.freeMemo : "";

  const emailDeliveryStatus: InboxEmailDeliveryStatus =
    raw?.emailDeliveryStatus === "bounced" || raw?.emailDeliveryStatus === "complained"
      ? raw.emailDeliveryStatus
      : "ok";

  const dispatchHistory: InboxDispatchHistoryItem[] = Array.isArray(raw?.dispatchHistory)
    ? raw.dispatchHistory.map((dRaw: unknown, idx: number) => {
        const d = (dRaw && typeof dRaw === "object" ? dRaw : {}) as Record<string, unknown>;
        return {
          id: String(d?.id || `disp-${raw?.id || idx}-${idx}`),
          eventType: String(d?.eventType || "inbox_outbound_copied"),
          channel:
            d?.channel === "email" ||
            d?.channel === "kakao_copy" ||
            d?.channel === "copy" ||
            d?.channel === "newsletter" ||
            d?.channel === "alimtalk" ||
            d?.channel === "link" ||
            d?.channel === "import" ||
            d?.channel === "system"
              ? d.channel
              : "kakao_copy",
          title: String(d?.title || buildingTitle),
          status:
            d?.status === "approved_issued" ||
            d?.status === "unconfirmed" ||
            d?.status === "accepted" ||
            d?.status === "simulated" ||
            d?.status === "manual_delivered" ||
            d?.status === "share_opened" ||
            d?.status === "copy_failed" ||
            d?.status === "bounced" ||
            d?.status === "complained" ||
            d?.status === "delivered" ||
            d?.status === "replied" ||
            d?.status === "copied" ||
            d?.status === "prepared" ||
            d?.status === "imported" ||
            d?.status === "logged"
              ? d.status
              : "sent",
          createdAt: String(d?.createdAt || "방금"),
          bounceReason: typeof d?.bounceReason === "string" ? d.bounceReason : undefined,
          ...(typeof d?.shareUrl === "string" && d.shareUrl.trim()
            ? { shareUrl: d.shareUrl.trim() }
            : {}),
          ...(typeof d?.acceptedAt === "string" && d.acceptedAt.trim()
            ? { acceptedAt: d.acceptedAt.trim() }
            : {}),
          ...(typeof d?.deliveredAt === "string" && d.deliveredAt.trim()
            ? { deliveredAt: d.deliveredAt.trim() }
            : {}),
          ...(typeof d?.repliedAt === "string" && d.repliedAt.trim()
            ? { repliedAt: d.repliedAt.trim() }
            : {}),
          ...(typeof d?.providerEvidence === "string" && d.providerEvidence.trim()
            ? { providerEvidence: d.providerEvidence.trim() }
            : {}),
        };
      })
    : [];

  const rawClientComp = raw?.clientCompany || raw?.requesterCompany || parsedReason.requesterCompany;
  const sourceKind =
    raw?.sourceKind === "gate_request" || raw?.sourceKind === "property_inquiry"
      ? raw.sourceKind
      : undefined;
  const inquiryRecords: InboxInquiryRecord[] | undefined = Array.isArray(raw?.inquiryRecords)
    ? raw.inquiryRecords
        .filter((r: unknown): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .map((r) => ({
          id: String(r.id || ""),
          kind: r.kind === "property_inquiry" ? ("property_inquiry" as const) : ("gate_request" as const),
          status: String(r.status || "submitted"),
          buildingId: String(r.buildingId || buildingId || ""),
        }))
        .filter((r) => Boolean(r.id))
    : undefined;

  return {
    id: String(raw?.id || `thread-${Date.now()}`),
    ...(sourceKind ? { sourceKind } : {}),
    ...(inquiryRecords && inquiryRecords.length > 0 ? { inquiryRecords } : {}),
    clientName,
    clientPhone: phone,
    clientEmail: resolvedNormalizedEmail,
    transactionalBasis:
      raw?.transactionalBasis === "im_request" ||
      raw?.transactionalBasis === "property_inquiry" ||
      raw?.transactionalBasis === "tour_booking" ||
      raw?.transactionalBasis === "broker_manual"
        ? raw.transactionalBasis
        : mappedStatus === "pending_gate"
        ? "im_request"
        : null,
    hasTransactionalBasis:
      typeof raw?.hasTransactionalBasis === "boolean"
        ? raw.hasTransactionalBasis
        : Boolean(raw?.transactionalBasis) || mappedStatus === "pending_gate",
    clientCompany: typeof rawClientComp === "string" && rawClientComp.trim() ? rawClientComp.trim() : undefined,
    clientGrade,
    isVip,
    clientRole,
    preferredRegions,
    budgetManwon,
    freeMemo,
    emailDeliveryStatus,
    dispatchHistory,
    buildingTitle,
    buildingId,
    latestEvent:
      String(raw?.latestEvent || "").trim() ||
      (mappedStatus === "pending_gate"
        ? `IM 열람 요청: ${cleanMessage || "IM 열람을 요청했습니다."}`
        : cleanMessage || (hasActualView ? "상세 자료를 열람했습니다." : "")),
    detail: String(raw?.detail || "").trim() || cleanMessage,
    cleanMessage,
    gateStatus:
      raw?.gateStatus === "pending" || mappedStatus === "pending_gate"
        ? "pending"
        : raw?.gateStatus === "approved"
        ? "approved"
        : raw?.gateStatus === "rejected"
        ? "rejected"
        : "none",
    memo: typeof raw?.memo === "string" ? raw.memo : undefined,
    updatedAt: String(raw?.updatedAt || "방금"),
    ...(typeof raw?.lastActivityAt === "string" && raw.lastActivityAt.trim()
      ? { lastActivityAt: raw.lastActivityAt.trim() }
      : {}),
    openCount: Math.max(0, Number(raw?.openCount ?? 0)),
    dwellSeconds: Math.max(0, Number(raw?.dwellSeconds ?? 0)),
    lastViewedAt: typeof raw?.lastViewedAt === "string" ? raw.lastViewedAt : null,
    isRead: Boolean(raw?.isRead),
    status: mappedStatus,
    shareToken,
    shareUrl,
    events,
    budget,
    preferredRegion,
    focusedSections,
    hasCorrectionNotice: Boolean(raw?.hasCorrectionNotice),
    correctionMessage:
      typeof raw?.correctionMessage === "string" ? raw.correctionMessage : undefined,
    newsletterSubscribed: Boolean(raw?.newsletterSubscribed),
    ...(raw?.newsletterStatus === "active" ||
    raw?.newsletterStatus === "pending" ||
    raw?.newsletterStatus === "unsubscribed" ||
    raw?.newsletterStatus === "none"
      ? { newsletterStatus: raw.newsletterStatus }
      : {}),
    ...(typeof raw?.crmClientId === "string" && raw.crmClientId
      ? { crmClientId: raw.crmClientId }
      : {}),
    ...(hasIm !== undefined ? { hasIm } : {}),
    ...(hasDealCard !== undefined ? { hasDealCard } : {}),
    ...(typeof raw?.isArchived === "boolean" ? { isArchived: raw.isArchived } : {}),
    ...(raw?.nextCallback && typeof raw.nextCallback === "object"
      ? { nextCallback: raw.nextCallback as InboxThreadItem["nextCallback"] }
      : {}),
  };
}

/** 목록 행 상태 배지 (간단히 · 자세히 보기 공통 문구) */
export function getInboxStatusBadge(item: InboxThreadItem): {
  text: string;
  cls: string;
  tone: ListStatusTone;
} {
  const isSubPendingConfirm =
    item.newsletterStatus === "pending" ||
    (item.id.startsWith("sub_") &&
      !item.newsletterSubscribed &&
      (item.cleanMessage || "").includes("수신 확인 대기"));
  if (item.status === "pending_gate") {
    return {
      text: "IM 요청 대기",
      cls: "bg-amber-100 text-amber-900 border border-amber-300",
      tone: "action",
    };
  }
  if (item.status === "revoked") {
    return {
      text: "링크 잠김",
      cls: "bg-rose-100 text-rose-800 border border-rose-200",
      tone: "warn",
    };
  }
  if (item.gateStatus === "rejected") {
    return {
      text: "요청 거절됨",
      cls: "bg-slate-200 text-slate-700 border border-slate-300",
      tone: "muted",
    };
  }
  if (isAnonymousViewerThread(item)) {
    return {
      text: `익명 열람 합계 ${item.openCount}회 · 고객 미확인`,
      cls: "bg-slate-100 text-slate-700 border border-slate-200",
      tone: "muted",
    };
  }
  if (item.status === "high_interest" || item.openCount >= 3) {
    return {
      text: "관심 높음",
      cls: "bg-blue-100 text-blue-900 border border-blue-200",
      tone: "ready",
    };
  }
  if (item.id.startsWith("sub_") || isSubPendingConfirm) {
    if (isSubPendingConfirm && !item.newsletterSubscribed) {
      return {
        text: "인증 대기",
        cls: "bg-amber-100 text-amber-900 border border-amber-300",
        tone: "action",
      };
    }
    if (item.newsletterSubscribed) {
      return {
        text: "수신 동의 완료",
        cls: "bg-emerald-100 text-emerald-900 border border-emerald-200",
        tone: "sent",
      };
    }
    return {
      text: "수신 거부",
      cls: "bg-slate-100 text-slate-700 border border-slate-200",
      tone: "muted",
    };
  }
  if (item.gateStatus === "approved" && item.openCount === 0) {
    return {
      text: "승인됨 · 미열람",
      cls: "bg-emerald-100 text-emerald-900 border border-emerald-200",
      tone: "sent",
    };
  }
  return {
    text: item.openCount > 0 ? `${item.openCount}회 열람` : "등록 고객",
    cls: "bg-slate-100 text-slate-700 border border-slate-200",
    tone: "draft",
  };
}

function extractRegionTokens(raw: string): string[] {
  const tokens: string[] = [];
  const parts = raw
    .split(/[\s,/·]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  for (const part of parts) {
    tokens.push(part);
    const stem = part.replace(/(?:특별시|광역시|특별자치시|구|시|동|역)$/, "");
    if (stem.length >= 2 && stem !== part) {
      tokens.push(stem);
    }
  }
  return Array.from(new Set(tokens));
}

function extractMessageBudgetManwon(raw: string): number | null {
  const match = raw.match(/(\d+(?:\.\d+)?(?:\s*[~\-]\s*\d+(?:\.\d+)?)?\s*억(?:\s*\d+(?:\.\d+)?\s*만?)?)/);
  if (!match) return null;
  return parseBudgetManwonValue(match[1]);
}

export function groupAnonymousInboxThreads(
  threads: InboxThreadItem[]
): InboxThreadItem[] {
  const groups = new Map<string, InboxThreadItem[]>();
  const rowGroupKeys = new Map<InboxThreadItem, string>();

  for (const t of threads) {
    if (!isAnonymousViewerThread(t) || t.status === "pending_gate" || t.gateStatus === "pending") {
      continue;
    }
    const buildingKey =
      (t.buildingId || "").trim().toLowerCase() ||
      stripInternalTestPrefix((t.buildingTitle || "").trim()).toLowerCase() ||
      t.id;
    const ms = toListTime(t.lastActivityAt || t.updatedAt);
    const dayKey =
      ms !== null
        ? new Date(ms + 9 * 3600_000).toISOString().slice(0, 10)
        : "unknown";
    const key = `${buildingKey}::${dayKey}`;
    rowGroupKeys.set(t, key);
    const bucket = groups.get(key) ?? [];
    bucket.push(t);
    groups.set(key, bucket);
  }

  const emittedKeys = new Set<string>();
  const result: InboxThreadItem[] = [];

  for (const t of threads) {
    const key = rowGroupKeys.get(t);
    if (!key) {
      result.push(t);
      continue;
    }
    if (emittedKeys.has(key)) continue;
    emittedKeys.add(key);

    const group = groups.get(key) || [t];
    if (group.length === 1) {
      result.push(group[0]);
      continue;
    }

    let primary = group[0];
    let bestTime = toListTime(primary.lastActivityAt || primary.updatedAt) ?? -Infinity;
    for (let i = 1; i < group.length; i++) {
      const candidate = group[i];
      const candTime = toListTime(candidate.lastActivityAt || candidate.updatedAt) ?? -Infinity;
      if (candTime > bestTime) {
        bestTime = candTime;
        primary = candidate;
      }
    }

    const totalOpens = group.reduce(
      (sum, item) => sum + Math.max(1, Number(item.openCount || 0)),
      0
    );
    const totalDwell = group.reduce(
      (sum, item) => sum + Math.max(0, Number(item.dwellSeconds || 0)),
      0
    );
    const seenEventIds = new Set<string>();
    const mergedEvents: RecipientEvent[] = [];
    for (const item of group) {
      for (const ev of item.events || []) {
        if (!ev?.id || seenEventIds.has(ev.id)) continue;
        seenEventIds.add(ev.id);
        mergedEvents.push(ev);
        if (mergedEvents.length >= 20) break;
      }
      if (mergedEvents.length >= 20) break;
    }

    const cleanTitle = stripInternalTestPrefix(primary.buildingTitle || "") || "매물";
    result.push({
      ...primary,
      openCount: totalOpens,
      dwellSeconds: totalDwell,
      events: mergedEvents,
      status: primary.status === "revoked" ? "revoked" : "active",
      latestEvent: `${cleanTitle} 자료를 총 ${totalOpens}회 열람했습니다 (같은 날 ${group.length}건 묶음)`,
    });
  }

  return result;
}

export function pickDefaultInboxThreadId(threads: InboxThreadItem[]): string {
  const pending = threads.find((t) => t.status === "pending_gate");
  if (pending) return pending.id;
  const contactHot = threads.find(
    (t) => !isAnonymousViewerThread(t) && isPriorityHotThread(t)
  );
  if (contactHot) return contactHot.id;
  const contact = threads.find((t) => !isAnonymousViewerThread(t));
  if (contact) return contact.id;
  return threads[0]?.id || "";
}

export function rankMatchingInventoryDeals(
  thread: Pick<
    InboxThreadItem,
    "buildingId" | "preferredRegion" | "preferredRegions" | "budget" | "cleanMessage" | "detail"
  >,
  inventory: BrokerInventoryDeal[],
  limit = 3
): BrokerInventoryDeal[] {
  if (!Array.isArray(inventory) || inventory.length === 0 || limit <= 0) return [];
  const attachedBuildingId = (thread.buildingId || "").trim();
  const explicitRegions = Array.from(
    new Set([
      ...parsePreferredRegionsList(thread.preferredRegions),
      ...parsePreferredRegionsList(thread.preferredRegion),
    ])
  ).flatMap(extractRegionTokens);

  const messageText = `${thread.cleanMessage || ""} ${thread.detail || ""}`.trim();
  const messageRegionMatches = messageText.match(/[가-힣]{2,}(?:구|동|역|시)/g) || [];
  const messageRegions = Array.from(new Set(messageRegionMatches.flatMap(extractRegionTokens)));

  const targetBudgetManwon =
    parseBudgetManwonValue(thread.budget) ?? extractMessageBudgetManwon(messageText);
  const budgetTokens = (thread.budget || "")
    .split(/[\s,~-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  return inventory
    .map((deal, idx) => ({ deal, idx }))
    .filter(({ deal }) => {
      const bid = (deal?.buildingId || "").trim();
      const title = (deal?.title || "").trim();
      if (!bid || (attachedBuildingId && bid === attachedBuildingId)) return false;
      if (!title || RAW_UUID_TITLE_RE.test(title) || title.includes("삭제")) return false;
      if (deal.isDeleted === true || deal.status === "deleted") return false;
      return true;
    })
    .map(({ deal, idx }) => {
      let score = 0;
      const cleanTitle = stripInternalTestPrefix(deal.title || "") || (deal.title || "");
      const haystack = `${deal.region || ""} ${deal.address || ""} ${cleanTitle}`.toLowerCase();

      for (const token of explicitRegions) {
        if (token && haystack.includes(token.toLowerCase())) {
          score += 30;
        }
      }
      for (const token of messageRegions) {
        if (token && haystack.includes(token.toLowerCase())) {
          score += 15;
        }
      }

      const dealPriceManwon =
        deal.askingPriceManwon > 0
          ? deal.askingPriceManwon
          : parseBudgetManwonValue(deal.priceBand) ?? 0;

      if (targetBudgetManwon && targetBudgetManwon > 0 && dealPriceManwon > 0) {
        const ratio = Math.abs(dealPriceManwon - targetBudgetManwon) / targetBudgetManwon;
        if (ratio <= 0.25) score += 25;
        else if (ratio <= 0.5) score += 12;
        else if (dealPriceManwon > targetBudgetManwon * 1.8) score -= 10;
      }

      for (const bTok of budgetTokens) {
        if ((deal.priceBand || "").includes(bTok) || cleanTitle.includes(bTok)) {
          score += 10;
        }
      }

      if (deal.hasIm) score += 8;
      if (deal.hasDealCard) score += 6;
      if (deal.status === "published" || deal.status === "sent") score += 6;
      if (deal.capRatePct > 0) score += 2;

      return { deal, cleanTitle, idx, score };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .filter((entry, _, __) => Boolean(entry))
    .reduce<BrokerInventoryDeal[]>(
      (() => {
        const seenBuildingIds = new Set<string>();
        const seenTitlePriceKeys = new Set<string>();
        return (acc, entry) => {
          if (acc.length >= limit) return acc;
          const bid = (entry.deal.buildingId || "").trim();
          const titlePriceKey = `${entry.cleanTitle.toLowerCase()}::${(entry.deal.priceBand || "").trim()}`;
          if ((bid && seenBuildingIds.has(bid)) || seenTitlePriceKeys.has(titlePriceKey)) {
            return acc;
          }
          if (bid) seenBuildingIds.add(bid);
          seenTitlePriceKeys.add(titlePriceKey);
          acc.push({ ...entry.deal, title: entry.cleanTitle });
          return acc;
        };
      })(),
      []
    );
}

export function buildRecommendedDealOutreach(
  deal: BrokerInventoryDeal,
  clientName?: string,
  origin?: string
): { headline: string; brief: string; url: string } {
  const cleanedRaw = String(clientName ?? "")
    .trim()
    .replace(/님$/, "");
  const isAnonName =
    !cleanedRaw ||
    /^(?:익명\s*열람객|미확인\s*열람객|열람객|이름\s*미입력\s*고객)$/i.test(cleanedRaw);
  const greetingName = isAnonName ? "고객님" : `${cleanedRaw}님`;
  const path = deal.hasIm
    ? `/im-lite/${encodeURIComponent(deal.buildingId)}`
    : `/dc/${encodeURIComponent(deal.buildingId)}`;
  const url = origin && /^https?:\/\//i.test(origin) ? `${origin}${path}` : path;
  const priceText = (deal.priceBand || "").trim();
  const headline = `[추천 매물] ${deal.title}${priceText ? ` · ${priceText}` : ""}`;
  const metaParts = [
    (deal.region || "").trim(),
    priceText,
    deal.capRatePct > 0 ? `연 ${deal.capRatePct.toFixed(1)}%` : "",
  ].filter(Boolean);
  const brief = [
    `${greetingName}, 말씀하신 조건에 맞는 [${deal.title}] 자료를 함께 안내드립니다.`,
    ...(metaParts.length > 0 ? [`요약: ${metaParts.join(" · ")}`] : []),
    `▼ 자료 바로 보기\n${url}`,
  ].join("\n");
  return { headline, brief, url };
}
