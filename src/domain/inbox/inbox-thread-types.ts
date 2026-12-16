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
