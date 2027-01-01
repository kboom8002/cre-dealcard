/**
 * CRE DealCard Workspace Senior Design Tokens (WP-P2-01)
 *
 * Implements senior-friendly typography, high-contrast borders,
 * paper theme tokens, and touch target constraints for workspace components.
 * Reference: docs/CREDEAL_무마찰UX_4대작업공간_개편_설계서.md (§3.1)
 */

export const SENIOR_FONT_SCALE = {
  normal: 17,
  large: 19,
  xlarge: 21,
} as const;

export type SeniorFontScaleKey = keyof typeof SENIOR_FONT_SCALE;

export const SENIOR_TYPOGRAPHY = {
  /** Senior 3-level root body scale */
  scale: {
    normal: "17px",
    large: "19px",
    xlarge: "21px",
  },
  /** Standard readable body text */
  body: "17px",
  /** Secondary readable text */
  bodySecondary: "15px",
  /** Minimum caption size across all workspace components (banned <= 13px) */
  captionMin: "14px",
  /** Form inputs (prevents iOS Safari auto-zoom) */
  input: "18px",
  /** Column header / section title */
  columnTitle: "20px",
  /** Main screen title on desktop */
  screenTitle: "24px",
  /** Main screen title on mobile */
  screenTitleMobile: "22px",
  /** Prominent tabular financial numbers */
  keyNumber: "28px",
  keyNumberLarge: "32px",
} as const;

export const WORKSPACE_RADII = {
  sm: "4px",
  md: "8px",
  lg: "10px",
  xl: "12px",
  "2xl": "14px",
  "3xl": "16px",
} as const;

export const WORKSPACE_TOUCH_TARGETS = {
  /** Minimum interactive touch target (48x48px) */
  min: 48,
  minPx: "48px",
  /** Core interactive touch target (53x53px) */
  core: 53,
  corePx: "53px",
  /** Primary action button height */
  primaryAction: 56,
  primaryActionPx: "56px",
  /** Filter chip minimum height */
  filterChip: 40,
  filterChipPx: "40px",
  /** Item list row height */
  itemRow: 72,
  itemRowPx: "72px",
  /** Topbar height */
  topbar: 56,
  topbarPx: "56px",
  /** Mobile bottom navigation height */
  bottomNav: 64,
  bottomNavPx: "64px",
} as const;

export const HYPER_ESSENTIALISM_TOKENS = {
  canvasBg: "#E9EEF5",
  surfaceCard: "#FFFFFF",
  vaultSurface: "#F8FAFC",
  airlockStage: "#0F172A",
  primaryAction: "#1D4ED8",
  controlBorder: "#64748B",
  cardShadow:
    "0 6px 24px rgba(15, 23, 42, 0.045), 0 1px 2px rgba(15, 23, 42, 0.03)",
  defaultFontScale: "normal",
} as const;

export const WORKSPACE_COLORS = {
  canvas: "#E9EEF5",
  panel: "#F8FAFC",
  card: "#FFFFFF",
  text: "#0F172A",
  textBody: "#1D1D1F",
  textSecondary: "#334155",
  textSubtle: "#475569",
  /** High-contrast key metric inks (>= 9:1 against white) */
  keyNumber: "#0F172A",
  keyNumberNavy: "#122B40",
  keyNumberTeal: "#004D43",
  /** Control border with 4.76:1 contrast ratio against white */
  controlBorder: "#64748B",
  controlBorderHover: "#334155",
  /** Divider line color (divider use only, not for form inputs) */
  divider: "#CBD5E1",
  /** High-contrast focus ring */
  focusRing: "#1D4ED8",
  status: {
    /** Strictly for verified / completed states */
    success: {
      text: "#065F46",
      bg: "#D1FAE5",
      border: "#A7F3D0",
    },
    /** Pending / uncalculated states (strictly amber/slate, never green) */
    pending: {
      text: "#92400E",
      bg: "#FEF3C7",
      border: "#FDE68A",
    },
    warning: {
      text: "#92400E",
      bg: "#FEF3C7",
      border: "#FDE68A",
    },
    danger: {
      text: "#991B1B",
      bg: "#FEE2E2",
      border: "#FECACA",
    },
    ai: {
      text: "#5B21B6",
      bg: "#EDE9FE",
      border: "#DDD6FE",
    },
  },
} as const;

/**
 * Returns pixel font size for a given senior scale key.
 */
export function getSeniorFontSize(scale: SeniorFontScaleKey = "normal"): string {
  return `${SENIOR_FONT_SCALE[scale]}px`;
}

/**
 * Ensures a font size string or number meets the minimum 14px caption rule.
 */
export function enforceMinCaptionSize(sizePx: number): number {
  return Math.max(14, sizePx);
}

/**
 * CRE DealCard v4 Precision Workbench Design Tokens (P-BRK-01 ~ P-BRK-07)
 * - 3-tier tonal surface depth: canvas (#F1F5F9) -> section card (#FFFFFF) -> field group well (#F8FAFC) -> input well (#FFFFFF + #64748B border)
 * - 4-tier low-R geometry: 10px card / 8px group / 6px button & input / 4px badge
 * - 3-tier action hierarchy: Tier 1 (#1D4ED8 Col 3) / Tier 2 (#1E293B Col 1&2 Core AI & Lookup) / Tier 3 (White Utility)
 */
export const WORKBENCH_V4 = {
  canvasBg: "bg-[#F1F5F9]",
  sectionCard:
    "rounded-[16px] border border-[#CBD5E1] bg-white shadow-[0_3px_12px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden",
  sectionHeader:
    "bg-white border-b border-slate-100 px-4 sm:px-5 py-3 sm:py-3.5 flex flex-wrap items-center justify-between gap-2",
  sectionTitle: "text-[1.0625rem] font-extrabold text-[#0F172A] tracking-[-0.015em]",
  fieldGroup:
    "space-y-2.5",
  fieldLabel: "block text-[0.9375rem] font-bold text-[#1E293B]",
  fieldHint: "text-sm font-normal text-[#475569]",
  inputWell:
    "w-full min-h-[46px] rounded-[10px] border border-[#64748B] bg-white px-3.5 py-2 text-base font-bold text-[#0F172A] placeholder:text-[0.9375rem] placeholder:font-normal placeholder:text-[#64748B] shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#334155] focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15 focus:outline-none transition-colors",
  textareaWell:
    "w-full rounded-[10px] border border-[#64748B] bg-white px-3.5 py-2.5 text-[0.95rem] font-semibold text-[#0F172A] placeholder:text-[0.9375rem] placeholder:font-normal placeholder:text-[#64748B] shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] leading-relaxed hover:border-[#334155] focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15 focus:outline-none transition-colors resize-y",
  tier1Send:
    "w-full min-h-[56px] rounded-[10px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold text-base shadow-xs transition-colors cursor-pointer disabled:opacity-50",
  tier2Action:
    "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-[#60A5FA] bg-[#EBF3FF] hover:bg-[#DBEAFE] hover:border-[#3B82F6] disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 disabled:opacity-100 disabled:cursor-not-allowed text-[#1D4ED8] px-4 py-2 text-sm font-extrabold shadow-[0_1px_3px_rgba(29,78,216,0.10)] transition-colors cursor-pointer whitespace-nowrap",
  aiAction:
    "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-[#6366F1] bg-[#EEF2FF] hover:bg-[#E0E7FF] hover:border-[#4338CA] disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 disabled:opacity-100 disabled:cursor-not-allowed text-[#312E81] px-3.5 py-2 text-sm font-extrabold shadow-2xs transition-colors cursor-pointer whitespace-nowrap",
  tier3Utility:
    "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#94A3B8] disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 disabled:opacity-100 disabled:cursor-not-allowed text-[#1E293B] px-3.5 py-1.5 text-sm font-bold shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors cursor-pointer whitespace-nowrap",
  choiceIdle:
    "border border-[#CBD5E1] bg-white text-[#334155] font-semibold hover:border-[#94A3B8] hover:bg-[#F8FAFC] rounded-[12px]",
  choiceActive:
    "border-2 border-[#2563EB] bg-[#F0F7FF] text-[#1E3A8A] font-extrabold shadow-[0_2px_8px_rgba(37,99,235,0.12)] rounded-[12px]",
  badgeNeutral:
    "inline-flex items-center rounded border border-[#CBD5E1] bg-slate-100 px-2 py-0.5 text-sm font-semibold text-[#334155]",
  badgeReady:
    "inline-flex items-center rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-sm font-semibold text-[#1E40AF]",
  badgeSent:
    "inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-sm font-semibold text-[#065F46]",
  badgePending:
    "inline-flex items-center rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-sm font-semibold text-[#92400E]",
  badgeWarn:
    "inline-flex items-center rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-sm font-semibold text-[#92400E]",
  badgeDanger:
    "inline-flex items-center rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-sm font-semibold text-[#991B1B]",
} as const;
