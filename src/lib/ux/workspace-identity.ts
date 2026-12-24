/**
 * @file src/lib/ux/workspace-identity.ts
 * @description CRE DealCard 4대 핵심 서비스 명칭·순서·아이덴티티 컬러 SSOT.
 *
 * 중개인 확정 순서 (영업 퍼널 순 × 무지개 파스텔 톤: 빨 → 주 → 초 → 파):
 *  ① 부동산뉴스 (빨/로즈 파스텔 #E11D48 / #FFE4E6)
 *  ② 딜카드     (주/오렌지 파스텔 #EA580C / #FFEDD5)
 *  ③ 제안서(IM) (초/에메랄드 파스텔 #059669 / #DCFCE7)
 *  ④ 고객 소통  (파/블루 파스텔 #1D4ED8 / #DBEAFE)
 */

export type WorkspaceServiceId = "magazine" | "dealcards" | "im" | "inbox" | "trends";

export interface WorkspaceIdentitySpec {
  id: WorkspaceServiceId;
  order: 1 | 2 | 3 | 4 | 5;
  label: string;
  shortMobileLabel: string;
  topbarLabel: string;
  icon: string;
  href: string;
  accentHex: string;
  softHex: string;
  borderHex: string;
  bgClass: string;
  softBgClass: string;
  textClass: string;
  borderClass: string;
  activePillClass: string;
  bottomTabActiveClass: string;
  bottomTabBarClass: string;
  doorGlowClass: string;
  doorAccentBgClass: string;
  doorBadgeHighlightClass: string;
}

export const WORKSPACE_IDENTITY_ORDER: readonly Exclude<WorkspaceServiceId, "trends">[] = [
  "magazine",
  "dealcards",
  "im",
  "inbox",
] as const;

export const MOBILE_BOTTOM_NAV_SERVICE_IDS: readonly Exclude<WorkspaceServiceId, "trends">[] = [
  "magazine",
  "dealcards",
  "im",
  "inbox",
] as const;

export const WORKSPACE_IDENTITY: Readonly<
  Record<WorkspaceServiceId, WorkspaceIdentitySpec>
> = {
  magazine: {
    id: "magazine",
    order: 1,
    label: "부동산뉴스",
    shortMobileLabel: "뉴스",
    topbarLabel: "부동산뉴스",
    icon: "📰",
    href: "/broker/w/newsletter",
    accentHex: "#E11D48",
    softHex: "#FFF1F2",
    borderHex: "#FDA4AF",
    bgClass: "bg-rose-600",
    softBgClass: "bg-rose-50",
    textClass: "text-rose-700",
    borderClass: "border-rose-300",
    activePillClass:
      "bg-[#FFE4E6] text-[#9F1239] border border-[#FDA4AF] shadow-2xs",
    bottomTabActiveClass:
      "bg-rose-500/14 text-[#BE123C] font-semibold",
    bottomTabBarClass: "bg-[#E11D48]",
    doorGlowClass: "from-[#F43F5E]/[0.09] via-transparent to-transparent",
    doorAccentBgClass:
      "bg-[#FFE4E6] text-[#9F1239] border border-[#FDA4AF] shadow-2xs",
    doorBadgeHighlightClass:
      "bg-[#F43F5E]/12 text-[#9F1239] border-[#F43F5E]/28 hover:bg-[#F43F5E]/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]",
  },
  dealcards: {
    id: "dealcards",
    order: 2,
    label: "딜카드",
    shortMobileLabel: "딜카드",
    topbarLabel: "딜카드",
    icon: "📄",
    href: "/broker/w/dealcards",
    accentHex: "#EA580C",
    softHex: "#FFF7ED",
    borderHex: "#FDBA74",
    bgClass: "bg-orange-600",
    softBgClass: "bg-orange-50",
    textClass: "text-orange-700",
    borderClass: "border-orange-300",
    activePillClass:
      "bg-[#FFEDD5] text-[#9A3412] border border-[#FDBA74] shadow-2xs",
    bottomTabActiveClass:
      "bg-orange-500/14 text-[#C2410C] font-semibold",
    bottomTabBarClass: "bg-[#EA580C]",
    doorGlowClass: "from-[#F97316]/[0.10] via-transparent to-transparent",
    doorAccentBgClass:
      "bg-[#FFEDD5] text-[#9A3412] border border-[#FDBA74] shadow-2xs",
    doorBadgeHighlightClass:
      "bg-[#F97316]/14 text-[#9A3412] border-[#F97316]/30 hover:bg-[#F97316]/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]",
  },
  im: {
    id: "im",
    order: 3,
    label: "제안서(IM)",
    shortMobileLabel: "제안서",
    topbarLabel: "제안서(IM)",
    icon: "📊",
    href: "/broker/w/im",
    accentHex: "#059669",
    softHex: "#ECFDF5",
    borderHex: "#86EFAC",
    bgClass: "bg-emerald-700",
    softBgClass: "bg-emerald-50",
    textClass: "text-emerald-700",
    borderClass: "border-emerald-300",
    activePillClass:
      "bg-[#DCFCE7] text-[#166534] border border-[#86EFAC] shadow-2xs",
    bottomTabActiveClass:
      "bg-emerald-600/12 text-[#047857] font-semibold",
    bottomTabBarClass: "bg-[#059669]",
    doorGlowClass: "from-[#10B981]/[0.09] via-transparent to-transparent",
    doorAccentBgClass:
      "bg-[#DCFCE7] text-[#166534] border border-[#86EFAC] shadow-2xs",
    doorBadgeHighlightClass:
      "bg-[#10B981]/12 text-[#166534] border-[#10B981]/28 hover:bg-[#10B981]/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]",
  },
  inbox: {
    id: "inbox",
    order: 4,
    label: "고객 소통",
    shortMobileLabel: "고객",
    topbarLabel: "고객 소통",
    icon: "💬",
    href: "/broker/w/inbox",
    accentHex: "#1D4ED8",
    softHex: "#EFF6FF",
    borderHex: "#93C5FD",
    bgClass: "bg-blue-700",
    softBgClass: "bg-blue-50",
    textClass: "text-blue-700",
    borderClass: "border-blue-300",
    activePillClass:
      "bg-[#DBEAFE] text-[#1E40AF] border border-[#93C5FD] shadow-2xs",
    bottomTabActiveClass:
      "bg-blue-600/12 text-[#1D4ED8] font-semibold",
    bottomTabBarClass: "bg-[#1D4ED8]",
    doorGlowClass: "from-[#2563EB]/[0.09] via-transparent to-transparent",
    doorAccentBgClass:
      "bg-[#DBEAFE] text-[#1E40AF] border border-[#93C5FD] shadow-2xs",
    doorBadgeHighlightClass:
      "bg-[#2563EB]/12 text-[#1E3A8A] border-[#2563EB]/26 hover:bg-[#2563EB]/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]",
  },
  trends: {
    id: "trends",
    order: 5,
    label: "시장동향",
    shortMobileLabel: "시황",
    topbarLabel: "시장동향",
    icon: "📈",
    href: "/broker/w/trends",
    accentHex: "#5D40BE",
    softHex: "#F1EEFF",
    borderHex: "#CFBEF6",
    bgClass: "bg-[#5D40BE]",
    softBgClass: "bg-[#F1EEFF]",
    textClass: "text-[#5032A9]",
    borderClass: "border-[#CFBEF6]",
    activePillClass:
      "bg-[#F1EEFF] text-[#5032A9] border border-[#CFBEF6] shadow-2xs",
    bottomTabActiveClass:
      "bg-[#5D40BE]/12 text-[#5D40BE] font-semibold",
    bottomTabBarClass: "bg-[#5D40BE]",
    doorGlowClass: "from-[#5D40BE]/[0.09] via-transparent to-transparent",
    doorAccentBgClass:
      "bg-[#F1EEFF] text-[#5032A9] border border-[#CFBEF6] shadow-2xs",
    doorBadgeHighlightClass:
      "bg-[#5D40BE]/12 text-[#5032A9] border-[#5D40BE]/26 hover:bg-[#5D40BE]/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)]",
  },
} as const;
