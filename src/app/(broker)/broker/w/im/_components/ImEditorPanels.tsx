"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Check, Loader2, RotateCw } from "lucide-react";
import { ImActionAlertRecoveryBar } from "./ImActionAlertRecoveryBar";
import {
  RentRollGrid,
  hasExistingRentRollData,
  type BuildingRegisterFloorItem,
} from "@/components/workspace/RentRollGrid";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { formatKoreanCurrencyReadout } from "@/lib/rent-roll/tsv-parser";
import { simulateJeonseToMonthlyConversion } from "@/lib/rent-roll/convert-incomplete-to-unconfirmed";
import type { RentRollImportPayload } from "@/components/broker/rent-roll-importer";

const RentRollUnifiedIntake = dynamic(
  () =>
    import("@/components/workspace/RentRollUnifiedIntake").then(
      (m) => m.RentRollUnifiedIntake
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-28 w-full animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
    ),
  }
);
const RentRollImporter = dynamic(
  () =>
    import("@/components/broker/rent-roll-importer").then(
      (m) => m.RentRollImporter
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-28 w-full animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
    ),
  }
);
import { TERMS } from "@/lib/ux/lexicon";
import {
  TrendIncomingBanner,
  useTrendIncomingApply,
  type StoredTrendApplyPayload,
} from "@/components/trends/TrendHandoffBridge";
import { m2ToPyeong } from "@/domain/building/im-core/facts/area";
import {
  EditorSectionCard,
  FieldGroupWell,
  GenerativeActionButton,
} from "@/components/workspace/EditorPrimitives";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import {
  appendSecondaryLotsToAddress,
  removeSecondaryLotFromAddress,
  splitMultiParcelAddressPure,
} from "@/lib/address/multi-parcel-format";
import {
  LOCATION_SIGNAL_AXES,
  LOCATION_SIGNAL_LEVELS,
  LOCATION_SIGNAL_META,
  type BrokerCompRowForm,
  type LocationGradeKey,
  type LocationGradeValue,
  type PrivateBrokerMemo,
} from "@/domain/building/mobile-im/broker-extras";
import {
  formatImDisclosureScopeLabel,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import {
  applySingleStaleHighlightItem,
  computeExpectedRentComparison,
  computeImLiveFactRevision,
  computeRentFreeAdjustedYieldPct,
  computeRentFreeAnnualDeductionFromRentRoll,
  detectStaleHighlightNumbers,
  extractBriefHeadlineClip,
  refineHighlightTextWithLiveFacts,
  type ImFieldSourceKey,
  type ImFieldSourceMap,
  type ImPublishedBaseline,
  type LiveImNumericFacts,
} from "../_lib/im-math-and-copy-helpers";
import {
  getRentRollRowDepositManwon,
  getRentRollRowMonthlyRentManwon,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import type { ImPostitStyle } from "./ImPreviewPane";
import {
  UUID_REGEX,
  formatPhoneHyphen,
  isSampleSeedImItem,
  resolveKnownTestAssetUrl,
  resolveRenderablePhotoSrc,
  type ImAxiosHighlight,
  type ImEditorTabKey,
  type ImListItem,
  type ImPhotoEntry,
} from "./im-workspace-types";

export interface ImEditorPanelsProps {
  currentItem: ImListItem | undefined;
  selectedId: string;
  activeEditorTab: ImEditorTabKey;
  onChangeEditorTab: (
    tab: ImEditorTabKey,
    reason?: "direct" | "next" | "error-jump"
  ) => void;
  useStreamlinedMobileChrome?: boolean;
  selectedItemActionsNode?: React.ReactNode;
  isProvisioningSheet: boolean;
  onOpenBottomSheet: () => void;
  isDownloadingPptx: boolean;
  isDownloadingPdf?: boolean;
  onDownloadPptx?: (e: React.MouseEvent<HTMLElement>) => void;
  onDownloadPdf?: (e: React.MouseEvent<HTMLElement>) => void;
  onOpenStudio?: (e: React.MouseEvent<HTMLElement>) => void;
  actionAlert: string | null;
  actionAlertCode?: string | null;
  missingRentRollCount?: number;
  likelyIntegratedCount?: number;
  likelyJeonseCount?: number;
  imGfaPyung?: number | null;
  targetAreaBand?: string | null;
  is422Recovering?: boolean;
  onOpenStatutoryModal?: () => void;
  onConvertIncompleteToUnconfirmed?: () => void;
  onConvertIncompleteToMergedContract?: () => void;
  onConvertDepositOnlyToJeonse?: () => void;
  onJumpFirstMissingRentRoll?: () => void;
  onSyncDealCardArea?: () => void;
  onDetachAsNewIm?: () => void;
  onRefreshStaleHighlights?: () => void;
  onAutoMaskAndRetryPptx?: () => void;
  onClearActionAlert: () => void;
  onNotifyEditorFocus: (unitId: string) => void;
  onCreateNew: () => void;

  // Step 1: Specs & Price
  normalizedPosture: string;
  onChangePosture: (postureId: string) => void;
  imTitle: string;
  onChangeTitle: (next: string) => void;
  ledgerBuildingNameHint?: string | null;
  address: string;
  onChangeAddress: (next: string) => void;
  pnu?: string;
  isLookingUpAddress: boolean;
  onLookupAddress: (overrideAddress?: string) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  parcels?: any[];
  buildingFloors?: BuildingRegisterFloorItem[];
  askingPriceManwon: number;
  priceBandStr: string;
  formattedWonDisplay: string;
  onWonFocus: () => void;
  onWonBlur: () => void;
  onWonPriceChange: (rawText: string) => void;
  isPriceCalcOpen: boolean;
  onTogglePriceCalc: () => void;
  onSetDirectAskingPriceManwon: (nextPrice: number) => void;
  priceEokPart: number;
  priceManwonRemainder: number;
  onSplitPriceChange: (eok: number, man: number) => void;
  gfaSqm: string;
  onChangeGfaSqm: (next: string) => void;
  landAreaSqm: string;
  onChangeLandAreaSqm: (next: string) => void;
  onSwapGfaAndLand: () => void;
  zoning: string;
  onChangeZoning: (next: string) => void;
  completionDate: string;
  onChangeCompletionDate: (next: string) => void;
  locationGrades?: Partial<Record<LocationGradeKey, LocationGradeValue>>;
  onChangeLocationGrades?: (
    next: Partial<Record<LocationGradeKey, LocationGradeValue>>
  ) => void;

  // Step 2: Rent Roll
  rentRoll: RentRollRowItem[];
  onChangeRentRoll: (rows: RentRollRowItem[]) => void;
  expectedRentRoll?: RentRollRowItem[];
  onChangeExpectedRentRoll?: (rows: RentRollRowItem[]) => void;
  onCopyActualToExpectedRentRoll?: () => void;
  totalDepositManwon: number;
  totalRentManwon: number;
  calculatedYield: number;
  isActualYieldComputable?: boolean;
  actualYieldPendingReason?: string | null;
  expectedDepositManwon?: number;
  expectedRentManwon?: number;
  expectedYieldPct?: number;
  isRentRollImportOpen: boolean;
  onToggleRentRollImport: () => void;
  onExcelRentRollImport: (payload: RentRollImportPayload) => void;
  onExpectedExcelRentRollImport?: (payload: RentRollImportPayload) => void;
  compRows?: BrokerCompRowForm[];
  onChangeCompRows?: (rows: BrokerCompRowForm[]) => void;

  // Step 3: Highlights & Broker Info
  axiosHighlights: ImAxiosHighlight[];
  onChangeAxiosHighlights: (next: ImAxiosHighlight[]) => void;
  postitStyles: Record<"amber" | "sky" | "mint", ImPostitStyle>;
  isAiPointsBusy: boolean;
  onReclusterImAxios: () => void;
  isBrokerSectionOpen: boolean;
  onToggleBrokerSection: () => void;
  onMarkBrokerSectionTouched: () => void;
  handoverNote: string;
  onChangeHandoverNote: (next: string) => void;
  brokerageName: string;
  onChangeBrokerageName: (next: string) => void;
  brokerName: string;
  onChangeBrokerName: (next: string) => void;
  brokerPhone: string;
  onChangeBrokerPhone: (next: string) => void;

  // Step 4: Photos & Publish
  photoEntries: ImPhotoEntry[];
  photoNames: string[];
  isDraggingPhotos: boolean;
  onSetDraggingPhotos: (dragging: boolean) => void;
  isCompressingPhotos: boolean;
  onFilesSelected: (files: File[], forcedCategory?: "exterior" | "interior") => void;
  onUpdatePhotoMeta?: (
    idx: number,
    patch: { caption?: string; category?: "exterior" | "interior" | "general" }
  ) => void;
  onReorderPhoto?: (fromIdx: number, toIdx: number) => void;
  onSelectCoverPhoto?: (idx: number) => void;
  onRemovePhotoAtIndex: (entry: ImPhotoEntry, idx: number) => void;
  onRetryPhotoAtIndex?: (entry: ImPhotoEntry, idx: number) => void;
  onExcludePhotoAtIndex?: (entry: ImPhotoEntry, idx: number) => void;
  photoDuplicateNotice?: string | null;
  onDismissPhotoDuplicateNotice?: () => void;
  lastDeletedPhotoUndo?: { entry: ImPhotoEntry; index: number } | null;
  onUndoDeletePhoto?: () => void;
  onDismissUndoDeletePhoto?: () => void;
  isGenerating: boolean;
  isShareLinkCopied?: boolean;
  generateButtonLabel: string;
  onQuickGenerate: () => void;
  onCopyShareLink?: () => void;

  // UX-04 / UX-05 / UX-08 / UX-09 / UX-11 / UX-12 / UX-14 extensions
  mainPurpose?: string;
  disclosurePolicy?: ImDisclosurePolicy;
  onChangeDisclosurePolicy?: (next: ImDisclosurePolicy) => void;
  fieldSources?: ImFieldSourceMap;
  rentRollSubTab?: "actual" | "expected";
  onChangeRentRollSubTab?: (next: "actual" | "expected") => void;
  activeRentRollRowId?: string | null;
  onActiveRentRollRowChange?: (rowId: string | null) => void;
  rentRollJumpRequest?: {
    rowId: string;
    field?: "deposit" | "monthlyRent";
    nonce: number;
    guideText?: string;
  } | null;
  resumeNotice?: string | null;
  onDismissResumeNotice?: () => void;
  postureMismatchWarning?: boolean;
  onDismissPostureMismatch?: () => void;
  onRegenerateSingleHighlight?: (idx: number) => void;
  onRevertSingleHighlight?: (idx: number) => void;
  canRevertHighlight?: (idx: number) => boolean;
  onApplyHighlightFix?: (idx: number, nextHighlight: ImAxiosHighlight) => void;
  onFocusHighlightCard?: (idx: number) => void;
  publishedBaseline?: ImPublishedBaseline;
  fieldDiffs?: ReadonlyArray<{ label: string; liveValue: string; draftValue: string }>;
  exportEditionScope?: "draft" | "published";
  onChangeExportEditionScope?: (scope: "draft" | "published") => void;
  onUnifiedRentRollImport?: (rows: RentRollRowItem[], sourceLabel?: string) => void;
  pendingLedgerFloorMerge?: {
    mergedRows: RentRollRowItem[];
    addedFloors: string[];
    missingFloors: string[];
    ledgerCount: number;
  } | null;
  onApplyLedgerFloorMerge?: () => void;
  onDismissLedgerFloorMerge?: () => void;
  areaDisplayUnit?: "sqm" | "pyeong";
  onChangeAreaDisplayUnit?: (next: "sqm" | "pyeong") => void;
  onRequestAddressLookupFromRentRoll?: () => void;
  // Wave C3: Layout profile, optional posture inputs & no-print broker private memo
  layoutProfile?: "v2.0" | "v2.5";
  onChangeLayoutProfile?: (next: "v2.0" | "v2.5") => void;
  v25Fields?: Record<string, string | boolean | undefined>;
  onChangeV25Fields?: (next: Record<string, string | boolean | undefined>) => void;
  targetRent?: string;
  onChangeTargetRent?: (next: string) => void;
  privateBrokerMemo?: PrivateBrokerMemo;
  onChangePrivateBrokerMemo?: (next: PrivateBrokerMemo) => void;
  externalTrendUndoNonce?: number;
}

export function ImEditorPanels({
  currentItem,
  selectedId,
  activeEditorTab,
  onChangeEditorTab,
  useStreamlinedMobileChrome = false,
  selectedItemActionsNode,
  isProvisioningSheet,
  onOpenBottomSheet,
  isDownloadingPptx,
  isDownloadingPdf = false,
  onDownloadPptx,
  onDownloadPdf,
  onOpenStudio,
  actionAlert,
  actionAlertCode,
  missingRentRollCount,
  likelyIntegratedCount,
  likelyJeonseCount,
  imGfaPyung,
  targetAreaBand,
  is422Recovering,
  onOpenStatutoryModal,
  onConvertIncompleteToUnconfirmed,
  onConvertIncompleteToMergedContract,
  onConvertDepositOnlyToJeonse,
  onJumpFirstMissingRentRoll,
  onSyncDealCardArea,
  onDetachAsNewIm,
  onRefreshStaleHighlights,
  onAutoMaskAndRetryPptx,
  onClearActionAlert,
  onNotifyEditorFocus,
  onCreateNew,
  normalizedPosture,
  onChangePosture,
  imTitle,
  onChangeTitle,
  ledgerBuildingNameHint,
  address,
  onChangeAddress,
  pnu,
  isLookingUpAddress,
  onLookupAddress,
  parcels,
  buildingFloors,
  askingPriceManwon,
  priceBandStr,
  formattedWonDisplay,
  onWonFocus,
  onWonBlur,
  onWonPriceChange,
  isPriceCalcOpen,
  onTogglePriceCalc,
  onSetDirectAskingPriceManwon,
  priceEokPart,
  priceManwonRemainder,
  onSplitPriceChange,
  gfaSqm,
  onChangeGfaSqm,
  landAreaSqm,
  onChangeLandAreaSqm,
  onSwapGfaAndLand,
  zoning,
  onChangeZoning,
  completionDate,
  onChangeCompletionDate,
  locationGrades = {},
  onChangeLocationGrades,
  rentRoll,
  onChangeRentRoll,
  expectedRentRoll = [],
  onChangeExpectedRentRoll,
  onCopyActualToExpectedRentRoll,
  totalDepositManwon,
  totalRentManwon,
  calculatedYield,
  isActualYieldComputable = true,
  actualYieldPendingReason = null,
  expectedDepositManwon,
  expectedRentManwon,
  expectedYieldPct,
  isRentRollImportOpen,
  onToggleRentRollImport,
  onExcelRentRollImport,
  onExpectedExcelRentRollImport,
  compRows = [],
  onChangeCompRows,
  axiosHighlights,
  onChangeAxiosHighlights,
  postitStyles,
  isAiPointsBusy,
  onReclusterImAxios,
  isBrokerSectionOpen,
  onToggleBrokerSection,
  onMarkBrokerSectionTouched,
  handoverNote,
  onChangeHandoverNote,
  brokerageName,
  onChangeBrokerageName,
  brokerName,
  onChangeBrokerName,
  brokerPhone,
  onChangeBrokerPhone,
  photoEntries,
  photoNames,
  isDraggingPhotos,
  onSetDraggingPhotos,
  isCompressingPhotos,
  onFilesSelected,
  onUpdatePhotoMeta,
  onReorderPhoto,
  onSelectCoverPhoto,
  onRemovePhotoAtIndex,
  onRetryPhotoAtIndex,
  onExcludePhotoAtIndex,
  photoDuplicateNotice = null,
  onDismissPhotoDuplicateNotice,
  lastDeletedPhotoUndo = null,
  onUndoDeletePhoto,
  onDismissUndoDeletePhoto,
  isGenerating,
  isShareLinkCopied = false,
  generateButtonLabel,
  onQuickGenerate,
  onCopyShareLink,
  mainPurpose,
  disclosurePolicy,
  onChangeDisclosurePolicy,
  fieldSources,
  rentRollSubTab: controlledRentRollSubTab,
  onChangeRentRollSubTab,
  activeRentRollRowId = null,
  onActiveRentRollRowChange,
  rentRollJumpRequest = null,
  resumeNotice = null,
  onDismissResumeNotice,
  postureMismatchWarning = false,
  onDismissPostureMismatch,
  onRegenerateSingleHighlight,
  onRevertSingleHighlight,
  canRevertHighlight,
  onApplyHighlightFix,
  onFocusHighlightCard,
  publishedBaseline,
  fieldDiffs = [],
  exportEditionScope = "draft",
  onChangeExportEditionScope,
  onUnifiedRentRollImport,
  pendingLedgerFloorMerge = null,
  onApplyLedgerFloorMerge,
  onDismissLedgerFloorMerge,
  areaDisplayUnit,
  onChangeAreaDisplayUnit,
  onRequestAddressLookupFromRentRoll,
  layoutProfile = "v2.0",
  onChangeLayoutProfile,
  v25Fields = {},
  onChangeV25Fields,
  targetRent = "",
  onChangeTargetRent,
  privateBrokerMemo,
  onChangePrivateBrokerMemo,
  externalTrendUndoNonce = 0,
}: ImEditorPanelsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const exteriorFileInputRef = useRef<HTMLInputElement>(null);
  const interiorFileInputRef = useRef<HTMLInputElement>(null);
  const [showMobileCameraCapture, setShowMobileCameraCapture] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncCam = () => {
      const isMobileView = window.innerWidth < 1024;
      const hasTouch =
        typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 0;
      const supportsCapture =
        typeof HTMLInputElement !== "undefined" &&
        ("capture" in HTMLInputElement.prototype || isMobileView);
      setShowMobileCameraCapture((isMobileView || hasTouch) && supportsCapture);
    };
    syncCam();
    window.addEventListener("resize", syncCam);
    return () => window.removeEventListener("resize", syncCam);
  }, []);
  const [internalRentRollSubTab, setInternalRentRollSubTab] = useState<"actual" | "expected">("actual");
  const rentRollSubTab = controlledRentRollSubTab ?? internalRentRollSubTab;
  const setRentRollSubTab = (next: "actual" | "expected") => {
    setInternalRentRollSubTab(next);
    onChangeRentRollSubTab?.(next);
  };
  const [historicalPromptOpenCardKey, setHistoricalPromptOpenCardKey] = useState<string | null>(null);
  const [historicalDraftByCardKey, setHistoricalDraftByCardKey] = useState<Record<string, string>>({});
  const [historicalBasisErrorCardKey, setHistoricalBasisErrorCardKey] = useState<string | null>(null);
  const [localRevertStackByCardKey, setLocalRevertStackByCardKey] = useState<
    Record<string, ImAxiosHighlight[]>
  >({});
  const resolvedDisclosure = resolveImDisclosurePolicy(disclosurePolicy);
  const [isDisclosureOpen, setIsDisclosureOpen] = useState<boolean>(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [isAddSubLotOpen, setIsAddSubLotOpen] = useState<boolean>(false);
  const [subLotDraft, setSubLotDraft] = useState<string>("");
  const [subLotHintError, setSubLotHintError] = useState<string | null>(null);
  const [manwonFocused, setManwonFocused] = useState<boolean>(false);
  const [expectedEmptyStepNotice, setExpectedEmptyStepNotice] = useState<boolean>(false);

  const allAxiosHighlightsEmpty = axiosHighlights.every(
    (h) => !(h.headline || "").trim() && !(h.brief || "").trim()
  );

  const parsedAddrLots = useMemo(
    () => splitMultiParcelAddressPure(address),
    [address]
  );

  const handleCommitSubLot = () => {
    if (!address.trim()) {
      setSubLotHintError("먼저 대표 주소(예: 서초구 잠원동 26-14)를 입력한 뒤 번지를 추가해 주세요.");
      return;
    }
    const { nextAddress, addedLots } = appendSecondaryLotsToAddress(address, subLotDraft);
    if (addedLots.length === 0) {
      setSubLotHintError("유효한 부속 번지 숫자(예: 26-16 또는 134, 125-2)를 입력해 주세요.");
      return;
    }
    setSubLotHintError(null);
    setSubLotDraft("");
    setIsAddSubLotOpen(false);
    onChangeAddress(nextAddress);
    onLookupAddress(nextAddress);
  };

  const handleRemoveSecondaryLot = (target: { lotLabel?: string; pnu?: string }) => {
    const nextAddr = removeSecondaryLotFromAddress(address, target);
    if (nextAddr.trim() === address.trim()) return;
    onChangeAddress(nextAddr);
    if (nextAddr.trim()) {
      onLookupAddress(nextAddr);
    }
  };
  const [isCompsSectionOpen, setIsCompsSectionOpen] = useState<boolean>(compRows.length > 0);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleFocusEditor = (ev: Event) => {
      const unitId = (ev as CustomEvent<{ unitId?: string }>).detail?.unitId;
      if (unitId === "im-unit-comps") {
        setIsCompsSectionOpen(true);
      }
    };
    window.addEventListener("workspace:focus-editor", handleFocusEditor);
    return () => window.removeEventListener("workspace:focus-editor", handleFocusEditor);
  }, []);
  const [isLoadingNearbyComps, setIsLoadingNearbyComps] = useState<boolean>(false);
  const [nearbyCompNotice, setNearbyCompNotice] = useState<string | null>(null);
  const [nearbyCompCandidates, setNearbyCompCandidates] = useState<
    Array<{
      id: string;
      location: string;
      dealDate: string;
      price_eok: number;
      land_area_pyeong?: number;
      gfa_pyeong?: number;
      land_price_per_pyeong_manwon?: number;
      building_use: string;
      note: string;
    }>
  >([]);
  const [dragZoneOver, setDragZoneOver] = useState<"exterior" | "interior" | null>(null);
  const [dragPhotoIdx, setDragPhotoIdx] = useState<number | null>(null);
  const [expandedPhotoKey, setExpandedPhotoKey] = useState<string | null>(null);
  const [brokenThumbMap, setBrokenThumbMap] = useState<Record<string, boolean>>({});
  const photoListContainerRef = useRef<HTMLDivElement | null>(null);
  const handledPhotoFocusNonceRef = useRef<number | null>(null);
  const [pendingPhotoFocus, setPendingPhotoFocus] = useState<{
    nonce: number;
    cardKey: string;
    action: "up" | "down" | "hero";
    fallbackIdx: number;
  } | null>(null);
  const photoOrderSignature = useMemo(
    () => photoEntries.map((p, i) => p.id || `${p.name}-${i}`).join("|"),
    [photoEntries]
  );

  useEffect(() => {
    const pending = pendingPhotoFocus;
    if (!pending || handledPhotoFocusNonceRef.current === pending.nonce) return;
    handledPhotoFocusNonceRef.current = pending.nonce;
    const container = photoListContainerRef.current;
    if (!container) return;
    const matchedIdx = photoEntries.findIndex(
      (p, i) => (p.id || `${p.name}-${i}`) === pending.cardKey
    );
    const targetIdx = matchedIdx >= 0 ? matchedIdx : pending.fallbackIdx;
    if (targetIdx < 0 || targetIdx >= photoEntries.length) return;
    const tryFocus = (selector: string): boolean => {
      const btn = container.querySelector<HTMLButtonElement>(selector);
      if (btn && !btn.disabled) {
        btn.focus();
        return document.activeElement === btn;
      }
      return false;
    };
    if (pending.action === "up") {
      if (
        !tryFocus(`[data-testid="im-photo-move-up-${targetIdx}"]`) &&
        !tryFocus(`[data-testid="im-photo-move-down-${targetIdx}"]`)
      ) {
        tryFocus(`[data-testid="im-photo-edit-toggle-${targetIdx}"]`);
      }
    } else if (pending.action === "down") {
      if (
        !tryFocus(`[data-testid="im-photo-move-down-${targetIdx}"]`) &&
        !tryFocus(`[data-testid="im-photo-move-up-${targetIdx}"]`)
      ) {
        tryFocus(`[data-testid="im-photo-edit-toggle-${targetIdx}"]`);
      }
    } else {
      if (!tryFocus(`[data-testid="im-photo-move-down-${targetIdx}"]`)) {
        tryFocus(`[data-testid="im-photo-edit-toggle-${targetIdx}"]`);
      }
    }
  }, [photoOrderSignature, photoEntries, pendingPhotoFocus]);
  const [isExpectedImportOpen, setIsExpectedImportOpen] = useState<boolean>(false);
  const [isLocationSignalOpen, setIsLocationSignalOpen] = useState<boolean>(
    () => Object.keys(locationGrades || {}).length > 0
  );
  const [isV25InputsOpen, setIsV25InputsOpen] = useState<boolean>(
    () =>
      Object.values(v25Fields || {}).some((v) =>
        typeof v === "boolean" ? true : typeof v === "string" ? v.trim().length > 0 : false
      ) || Boolean(targetRent?.trim())
  );
  const [isPrivateMemoOpen, setIsPrivateMemoOpen] = useState<boolean>(() =>
    Boolean(
      privateBrokerMemo?.sell_reason?.trim() ||
        privateBrokerMemo?.price_flexibility?.trim() ||
        privateBrokerMemo?.internal_note?.trim()
    )
  );
  const trendBridge = useTrendIncomingApply("im");
  const [imMarketNote, setImMarketNote] = useState<string>("");
  const [prevImMarketNote, setPrevImMarketNote] = useState<string | null>(null);
  const [trendAppliedDone, setTrendAppliedDone] = useState(false);

  const handleApplyTrendToIm = (payload: StoredTrendApplyPayload) => {
    setPrevImMarketNote(imMarketNote);
    const nextNote = `[${payload.appliedContent.title}] ${payload.appliedContent.body}`;
    setImMarketNote(nextNote);
    trendBridge.consumePending();
    setTrendAppliedDone(true);
  };

  const handleUndoTrendIm = () => {
    if (prevImMarketNote === null) return;
    setImMarketNote(prevImMarketNote);
    setPrevImMarketNote(null);
    setTrendAppliedDone(false);
    trendBridge.clearUndoSnapshot();
  };

  useEffect(() => {
    if (!externalTrendUndoNonce) return;
    setImMarketNote("");
    setPrevImMarketNote(null);
    setTrendAppliedDone(false);
    trendBridge.clearUndoSnapshot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalTrendUndoNonce]);

  const showSampleBanner = isSampleSeedImItem(
    currentItem ? { ...currentItem, address } : null
  );

  const actualContractSummary = useMemo(
    () => summarizeRentRollContracts(rentRoll),
    [rentRoll]
  );

  const expectedContractSummary = useMemo(
    () => summarizeRentRollContracts(expectedRentRoll),
    [expectedRentRoll]
  );

  const computedExpectedDeposit = useMemo(() => {
    if (typeof expectedDepositManwon === "number") return expectedDepositManwon;
    return expectedContractSummary.totalDepositManwon;
  }, [expectedDepositManwon, expectedContractSummary.totalDepositManwon]);

  const computedExpectedRent = useMemo(() => {
    if (typeof expectedRentManwon === "number") return expectedRentManwon;
    return expectedContractSummary.totalMonthlyRentManwon;
  }, [expectedRentManwon, expectedContractSummary.totalMonthlyRentManwon]);

  const hasExpectedData = hasExistingRentRollData(expectedRentRoll);

  const computedExpectedYield = useMemo(() => {
    if (typeof expectedYieldPct === "number") return expectedYieldPct;
    if (!askingPriceManwon || askingPriceManwon <= 0 || !hasExpectedData) return 0;
    const netInv = askingPriceManwon - computedExpectedDeposit;
    if (netInv <= 0 || computedExpectedRent <= 0) return 0;
    return ((computedExpectedRent * 12) / netInv) * 100;
  }, [
    expectedYieldPct,
    askingPriceManwon,
    hasExpectedData,
    computedExpectedDeposit,
    computedExpectedRent,
  ]);

  const expectedComparison = useMemo(
    () => computeExpectedRentComparison(rentRoll, expectedRentRoll),
    [rentRoll, expectedRentRoll]
  );

  const liveNumericFacts = useMemo<LiveImNumericFacts>(() => {
    const capRatePct =
      askingPriceManwon > 0 && totalRentManwon > 0
        ? ((totalRentManwon * 12 * 0.95) / askingPriceManwon) * 100
        : 0;
    const unitFacts = rentRoll
      .filter((r) => resolveEffectiveRentRollStatus(r) === "occupied")
      .map((r) => ({
        floor: String(r.floor || "").trim(),
        unit: String(r.unit || "").trim(),
        monthlyRentManwon: getRentRollRowMonthlyRentManwon(r),
        depositManwon: getRentRollRowDepositManwon(r),
      }));
    const rentFreeAnnualDeductionManwon = computeRentFreeAnnualDeductionFromRentRoll(
      rentRoll as unknown as ReadonlyArray<Record<string, unknown>>,
    );
    const rentFreeAdjustedYieldPct = computeRentFreeAdjustedYieldPct({
      askingPriceManwon,
      totalDepositManwon,
      totalRentManwon,
      rentFreeAnnualDeductionManwon,
    });
    const parsedGfaSqm = Number(String(gfaSqm || "").replace(/,/g, ""));
    const parsedLandSqm = Number(String(landAreaSqm || "").replace(/,/g, ""));
    const baseFacts: Omit<LiveImNumericFacts, "factRevision"> = {
      askingPriceManwon,
      totalDepositManwon,
      totalRentManwon,
      calculatedYield,
      ...(Number.isFinite(parsedGfaSqm) && parsedGfaSqm > 0 ? { gfaSqm: parsedGfaSqm } : {}),
      ...(Number.isFinite(parsedLandSqm) && parsedLandSqm > 0 ? { landAreaSqm: parsedLandSqm } : {}),
      rentFreeAnnualDeductionManwon,
      rentFreeAdjustedYieldPct,
      capRatePct,
      expectedYieldPct: computedExpectedYield,
      expectedRentManwon: computedExpectedRent,
      expectedDepositManwon: computedExpectedDeposit,
      unitFacts,
      unconfirmedUnitCount: actualContractSummary.unconfirmedUnitCount,
    };
    return {
      ...baseFacts,
      factRevision: computeImLiveFactRevision(baseFacts),
    };
  }, [
    askingPriceManwon,
    totalDepositManwon,
    totalRentManwon,
    calculatedYield,
    gfaSqm,
    landAreaSqm,
    computedExpectedYield,
    computedExpectedRent,
    computedExpectedDeposit,
    rentRoll,
    actualContractSummary.unconfirmedUnitCount,
  ]);

  const highlightStaleResults = useMemo(
    () => axiosHighlights.map((hl) => detectStaleHighlightNumbers(hl, liveNumericFacts)),
    [axiosHighlights, liveNumericFacts]
  );

  const firstStaleCardIdx = highlightStaleResults.findIndex((res) => res.unresolvedStale);
  const activeStaleHighlightCount = highlightStaleResults.filter(
    (res) => res.unresolvedStale
  ).length;

  const renderFieldSourceBadge = (key: ImFieldSourceKey) => {
    const src = fieldSources?.[key];
    if (src?.kind === "ledger") {
      return (
        <span
          data-testid={`im-field-source-${key}`}
          className="inline-flex items-center rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-sm font-bold text-[#047857]"
        >
          공부 자동 조회{src.fetchedAt ? ` · ${src.fetchedAt}` : ""}
        </span>
      );
    }
    if (src?.kind === "manual") {
      return (
        <span
          data-testid={`im-field-source-${key}`}
          className="inline-flex items-center rounded bg-slate-100 border border-[#CBD5E1] px-1.5 py-0.5 text-sm font-semibold text-[#475569]"
        >
          직접 입력
        </span>
      );
    }
    if (showSampleBanner || src?.kind === "sample") {
      return (
        <span
          data-testid={`im-field-source-${key}`}
          className="inline-flex items-center rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-sm font-bold text-[#B45309]"
        >
          예시값
        </span>
      );
    }
    return null;
  };

  return (
    <div
      className={`space-y-4 w-full ${
        useStreamlinedMobileChrome ? "pb-6" : "pb-28 xl:pb-6"
      } [&_input]:scroll-mb-28 [&_textarea]:scroll-mb-28 [&_select]:scroll-mb-28 [&_input]:scroll-mt-16 [&_textarea]:scroll-mt-16 [&_select]:scroll-mt-16`}
      data-testid="im-editor-slot"
    >
      <button
        type="button"
        data-testid="im-open-bottom-sheet-btn"
        disabled={isProvisioningSheet}
        onClick={onOpenBottomSheet}
        className="sr-only"
      >
        <span>{isProvisioningSheet ? "열고 있어요…" : "상세 입력 창 열기"}</span>
      </button>

      {isDownloadingPptx && (
        <div
          role="status"
          aria-live="polite"
          data-testid="im-pptx-downloading-banner"
          className="fixed bottom-24 right-5 z-50 px-4 py-3 rounded-lg bg-[#1E293B] text-white text-sm font-bold shadow-lg border border-slate-700 flex items-center gap-2"
        >
          <span>📊 PPTX 자료 다운로드 중입니다...</span>
        </div>
      )}

      {resumeNotice && (
        <div
          role="status"
          data-testid="im-resume-notice-banner"
          className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-sm font-bold text-[#1E3A8A] flex items-center justify-between gap-2"
        >
          <span>{resumeNotice}</span>
          {onDismissResumeNotice && (
            <button
              type="button"
              onClick={onDismissResumeNotice}
              className="min-h-[44px] px-2.5 text-sm font-bold text-[#1D4ED8] hover:underline cursor-pointer shrink-0"
            >
              닫기
            </button>
          )}
        </div>
      )}

      <ImActionAlertRecoveryBar
        actionAlert={actionAlert}
        actionAlertCode={actionAlertCode}
        missingRentRollCount={missingRentRollCount}
        likelyIntegratedCount={likelyIntegratedCount}
        likelyJeonseCount={likelyJeonseCount}
        imGfaPyung={imGfaPyung}
        targetAreaBand={targetAreaBand}
        isRecovering={is422Recovering}
        onOpenStatutoryModal={onOpenStatutoryModal}
        onConvertIncompleteToUnconfirmed={onConvertIncompleteToUnconfirmed}
        onConvertIncompleteToMergedContract={onConvertIncompleteToMergedContract}
        onConvertDepositOnlyToJeonse={onConvertDepositOnlyToJeonse}
        onJumpFirstMissingRentRoll={onJumpFirstMissingRentRoll}
        onSyncDealCardArea={onSyncDealCardArea}
        onDetachAsNewIm={onDetachAsNewIm}
        onRefreshStaleHighlights={onRefreshStaleHighlights}
        onAutoMaskAndRetryPptx={onAutoMaskAndRetryPptx}
      />

      {currentItem?.status === "published" && UUID_REGEX.test(currentItem.buildingId) && (
        <div
          data-testid="im-col2-published-url-bar"
          className="xl:hidden rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-0.5 flex flex-wrap items-center justify-between gap-2 text-sm"
        >
          <span className="font-bold text-emerald-900">✓ 고객 공개 중</span>
          <span className="sr-only">/im-lite/{currentItem.buildingId}</span>
          <a
            href={`/im-lite/${encodeURIComponent(currentItem.buildingId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center font-bold text-[#1D4ED8] underline whitespace-nowrap"
          >
            고객 공개 화면 보기 ↗
          </a>
        </div>
      )}

      {(trendBridge.pendingApply || (trendAppliedDone && trendBridge.undoSnapshot)) && (
        <TrendIncomingBanner
          payload={(trendBridge.pendingApply ?? trendBridge.undoSnapshot)!}
          appliedDone={trendAppliedDone}
          onApply={handleApplyTrendToIm}
          onDismiss={trendBridge.dismissPending}
          onUndo={prevImMarketNote !== null ? handleUndoTrendIm : undefined}
        />
      )}

      {imMarketNote && (
        <div
          data-testid="im-trend-market-note-card"
          className="rounded-xl border border-[#CFBEF6] bg-[#F1EEFF]/60 p-3 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-[#5032A9]">
              시장동향 근거 메모 (매매가·임대료·수익률과 분리)
            </span>
            <button
              type="button"
              onClick={() => {
                setPrevImMarketNote(imMarketNote);
                setImMarketNote("");
              }}
              className="min-h-[44px] inline-flex items-center px-2 text-sm font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              비우기
            </button>
          </div>
          <textarea
            rows={2}
            value={imMarketNote}
            onChange={(e) => setImMarketNote(e.target.value)}
            aria-label="시장동향 근거 메모"
            className="w-full rounded-lg border border-[#D8CEFA] bg-white px-2.5 py-2 text-sm text-[#1D1D1F] focus:outline-none focus:ring-2 focus:ring-[#6841E3]"
          />
        </div>
      )}

      {/* Top 4-Line Summary Accordion Navigator (AD-03) */}
      {(() => {
        const shortAddressToken = address
          .trim()
          .split(/\s+/)
          .filter((t) => t && !/^서울(?:특별시|시)?$/.test(t))
          .slice(0, 2)
          .join(" ");
        const priceToken =
          askingPriceManwon > 0
            ? `${Number((askingPriceManwon / 10000).toFixed(1)).toLocaleString("ko-KR")}억`
            : "";
        const specsSummary = [shortAddressToken, priceToken].filter(Boolean).join(" · ") || "입력 전";

        const rrSummary = summarizeRentRollContracts(rentRoll);
        const activeOrMergedUnits =
          rrSummary.occupiedUnitCount +
          rrSummary.jeonseUnitCount +
          rrSummary.ownerUnitCount +
          rrSummary.mergedContractUnitCount;
        const rentParts: string[] = [];
        if (activeOrMergedUnits > 0) {
          if (rrSummary.mergedContractUnitCount > 0 && rrSummary.confirmedContractCount > 0) {
            rentParts.push(`${rrSummary.totalUnitCount}호실`);
            rentParts.push(`${rrSummary.confirmedContractCount}계약`);
          } else if (rrSummary.totalUnitCount > activeOrMergedUnits) {
            rentParts.push(`${rrSummary.totalUnitCount}호실(${activeOrMergedUnits}실 임대)`);
          } else {
            rentParts.push(`${activeOrMergedUnits}실`);
          }
        }
        if (rrSummary.totalMonthlyRentManwon > 0) {
          rentParts.push(`월 ${Math.round(rrSummary.totalMonthlyRentManwon).toLocaleString("ko-KR")}만`);
        }
        if (rrSummary.jeonseUnitCount > 0 && rrSummary.jeonseDepositManwon > 0) {
          const jeonseEok = Number((rrSummary.jeonseDepositManwon / 10000).toFixed(1));
          rentParts.push(`전세 ${jeonseEok.toLocaleString("ko-KR")}억`);
        }
        const rentSummary = rentParts.join(" · ") || "입력 전";

        const filledHighlightsCount = axiosHighlights.filter((h) =>
          Boolean(h.headline?.trim() || h.brief?.trim())
        ).length;
        const highlightsSummary =
          filledHighlightsCount > 0 ? `${filledHighlightsCount}건` : "입력 전";

        const photoCount = Math.max(photoEntries.length, photoNames.length);
        const photoSummary = photoCount > 0 ? `${photoCount}장` : "없음";

        const accordionSteps: ReadonlyArray<{
          key: ImEditorTabKey;
          num: string;
          label: string;
          srLabel: string;
          summary: string;
          done: boolean;
        }> = [
          {
            key: "specs",
            num: "1",
            label: "주소",
            srLabel: "1단계 표지·기본정보",
            summary: specsSummary,
            done: Boolean(address.trim() && askingPriceManwon > 0),
          },
          {
            key: "rentroll",
            num: "2",
            label: "임대",
            srLabel: "2단계 층별 임대현황",
            summary: rentSummary,
            done: rentRoll.some(
              (r) =>
                (r.depositManwon || 0) > 0 ||
                (r.monthlyRentManwon || 0) > 0 ||
                r.status === "owner" ||
                r.status === "jeonse"
            ),
          },
          {
            key: "axios_brief",
            num: "3",
            label: "장점",
            srLabel: "3단계 장점 3가지",
            summary: highlightsSummary,
            done: axiosHighlights.filter((h) => h.headline.trim().length > 0).length >= 3,
          },
          {
            key: "media_publish",
            num: "4",
            label: "사진",
            srLabel: "4단계 사진·위치·만들기",
            summary: photoSummary,
            done: photoCount > 0,
          },
        ];

        return (
          <div
            data-testid="im-editor-primary-tabs"
            data-accordion="im-4line"
            role="tablist"
            aria-label="IM 작성 단계"
            className={`${
              useStreamlinedMobileChrome ? "hidden lg:block" : ""
            } sticky top-0 z-30 rounded-[16px] border border-slate-300/75 bg-white/95 backdrop-blur-sm p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.06)]`}
          >
            <div data-testid="im-4line-accordion" className="grid grid-cols-1 gap-1">
              {accordionSteps.map((step) => {
                const isActive = activeEditorTab === step.key;
                return (
                  <button
                    key={step.key}
                    type="button"
                    role="tab"
                    data-testid={`im-editor-tab-${step.key}`}
                    aria-selected={isActive}
                    aria-expanded={isActive}
                    onClick={() => {
                      onClearActionAlert();
                      onChangeEditorTab(step.key, "direct");
                    }}
                    className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-[11px] px-3 py-1.5 text-left transition-colors cursor-pointer ${
                      isActive
                        ? "border-[1.5px] border-[#60A5FA] bg-[#EFF6FF] text-[#1E3A8A] shadow-[0_1px_4px_rgba(37,99,235,0.10)]"
                        : "border border-transparent bg-transparent text-[#475569] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                          step.done
                            ? isActive
                              ? "bg-[#2563EB] text-white"
                              : "bg-emerald-50 text-[#059669]"
                            : isActive
                              ? "bg-[#2563EB] text-white"
                              : "bg-[#F1F5F9] text-[#64748B]"
                        }`}
                        aria-hidden="true"
                      >
                        {step.done ? "✓" : step.num}
                      </span>
                      <span className={`text-sm font-extrabold truncate ${isActive ? "text-[#1E3A8A]" : ""}`}>{step.label}</span>
                      <span className="sr-only">{step.srLabel}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span
                        data-testid={`im-accordion-summary-${step.key}`}
                        className={`text-sm font-semibold tabular-nums ${
                          isActive ? "text-[#1D4ED8]" : "text-[#64748B]"
                        }`}
                      >
                        {step.key === "axios_brief" && filledHighlightsCount > 0 ? (
                          <>
                            <span className="sr-only">장점 </span>
                            {step.summary}
                          </>
                        ) : step.key === "media_publish" && photoCount > 0 ? (
                          <>
                            <span className="sr-only">사진 </span>
                            {step.summary}
                          </>
                        ) : (
                          step.summary
                        )}
                      </span>
                      <span className={`text-sm font-bold ${isActive ? "text-[#2563EB]" : "text-[#94A3B8]"}`} aria-hidden="true">
                        {isActive ? "▴" : "▾"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ── TAB 1 PANEL: ① 기본정보 (주소 조회 → 공부 제원 → 희망 매매가 → 매물 유형·표지) ── */}
      <div
        data-testid="im-tab-panel-specs"
        className={activeEditorTab === "specs" ? "space-y-5 block" : "hidden"}
      >
        {(activeEditorTab === "specs" && selectedItemActionsNode) || showSampleBanner ? (
          <div className="space-y-2.5">
            {activeEditorTab === "specs" && selectedItemActionsNode ? (
              <div className="flex justify-end">{selectedItemActionsNode}</div>
            ) : null}
            {showSampleBanner && (
              <div
                data-testid="im-sample-seed-banner"
                className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div className="text-sm font-semibold text-amber-950">
                  💡 <strong>[체험 예시]</strong> 마포구 서교동 샘플 매물입니다.
                </div>
                <button
                  type="button"
                  data-testid="im-reset-sample-btn"
                  onClick={onCreateNew}
                  className="min-h-[44px] px-3.5 py-1.5 rounded-md bg-white hover:bg-amber-100 text-amber-950 border border-amber-400 text-sm font-bold transition cursor-pointer shrink-0 whitespace-nowrap"
                >
                  새 매물 입력
                </button>
              </div>
            )}
          </div>
        ) : null}

        {/* 카드 1: 주소 · 공개 범위 */}
        <EditorSectionCard
          stepNumber={1}
          title={
            <span
              tabIndex={-1}
              data-editor-step-heading="true"
              data-testid="im-step-heading-specs"
              className="focus:outline-none"
            >
              주소 · 공개 범위
            </span>
          }
          headerAction={renderFieldSourceBadge("address") || undefined}
          bodyClassName="p-4 sm:p-5 space-y-3"
        >
          <label htmlFor="im-address-input" className="sr-only">
            건물 주소
          </label>
          <div data-testid="im-address-section" className="space-y-2">
            <div onFocusCapture={() => onNotifyEditorFocus("im-unit-location")} className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                <textarea
                  id="im-address-input"
                  rows={2}
                  aria-label="건물 주소"
                  data-testid="im-address-input"
                  data-v4-input="true"
                  value={address}
                  title={address || undefined}
                  onChange={(e) => onChangeAddress(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      onLookupAddress();
                    }
                  }}
                  placeholder="예: 서초구 잠원동 26-14"
                  className="w-full sm:min-w-[200px] sm:flex-1 resize-none leading-snug min-h-[64px] sm:min-h-[46px] sm:h-[46px] rounded-[10px] border border-[#64748B] bg-white px-2.5 sm:px-3.5 py-2 text-[0.875rem] sm:text-base tracking-[-0.015em] font-bold text-[#0F172A] placeholder:text-[0.9375rem] placeholder:font-normal placeholder:text-[#64748B] shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#334155] focus:border-[#1D4ED8] focus:ring-4 focus:ring-[#1D4ED8]/15 focus:outline-none transition-colors break-keep"
                />
                <div className="grid grid-cols-[1fr_auto] gap-2 sm:contents">
                  <GenerativeActionButton
                    testId="im-address-lookup-btn"
                    variant="secondary"
                    busy={isLookingUpAddress}
                    busyLabel="불러오는 중…"
                    onClick={() => onLookupAddress()}
                  >
                    자동 채우기
                  </GenerativeActionButton>
                  <button
                    type="button"
                    data-testid="im-add-subparcel-toggle-btn"
                    onClick={() => {
                      setSubLotHintError(null);
                      setIsAddSubLotOpen((prev) => !prev);
                    }}
                    className={WORKBENCH_V4.tier3Utility}
                  >
                    {isAddSubLotOpen ? "닫기" : "+ 필지"}
                  </button>
                </div>
              </div>

              {isAddSubLotOpen && (
                <div
                  data-testid="im-add-subparcel-form"
                  className="rounded-md border border-[#CBD5E1] bg-white p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      data-testid="im-add-subparcel-input"
                      data-v4-input="true"
                      value={subLotDraft}
                      onChange={(e) => {
                        setSubLotDraft(e.target.value);
                        if (subLotHintError) setSubLotHintError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleCommitSubLot();
                        }
                      }}
                      placeholder="추가할 번지 입력 (예: 26-16 또는 134, 125-2)"
                      aria-label="추가할 부속 번지"
                      className={`min-w-[200px] flex-1 ${WORKBENCH_V4.inputWell}`}
                    />
                    <button
                      type="button"
                      data-testid="im-add-subparcel-submit-btn"
                      disabled={isLookingUpAddress}
                      onClick={handleCommitSubLot}
                      className={WORKBENCH_V4.tier2Action}
                    >
                      번지 추가·조회
                    </button>
                  </div>
                  {subLotHintError && (
                    <p role="alert" className="text-sm font-bold text-[#991B1B]">
                      {subLotHintError}
                    </p>
                  )}
                </div>
              )}

              {!(Array.isArray(parcels) && parcels.length >= 2) &&
                parsedAddrLots.secondaryLots.length > 0 && (
                  <div
                    data-testid="im-pending-subparcels-strip"
                    className="flex flex-wrap items-center gap-1.5 text-sm text-[#334155]"
                  >
                    <span className="font-bold">입력된 부속 번지:</span>
                    {parsedAddrLots.secondaryLots.map((lot) => (
                      <span
                        key={lot.label}
                        className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-sm font-semibold text-[#1D1D1F]"
                      >
                        <span>{lot.label}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveSecondaryLot({ lotLabel: lot.label })}
                          aria-label={`${lot.label} 번지 제외`}
                          className="ml-0.5 inline-flex min-h-[44px] min-w-[44px] h-[44px] w-[44px] items-center justify-center rounded text-[#515154] hover:bg-slate-100 hover:text-[#1D1D1F] cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

              {Array.isArray(parcels) && parcels.length >= 2 && (
                <div
                  data-testid="im-multiparcel-summary"
                  className="rounded-md border border-[#93C5FD] bg-white px-3 py-2 text-sm text-[#1E3A8A] space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      여러 필지 자동 합산 ({parcels.length}개 필지)
                    </span>
                    <span className="text-sm font-medium text-[#1D4ED8]">
                      합산 경계와 평균 공시지가가 자동 반영됩니다
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                    {parcels.map((p: any, idx: number) => {
                      const jibunLabel =
                        p?.jibun ||
                        (typeof p?.pnu === "string" && /^\d{19}$/.test(p.pnu)
                          ? `${parseInt(p.pnu.slice(11, 15), 10)}${
                              parseInt(p.pnu.slice(15, 19), 10) > 0
                                ? `-${parseInt(p.pnu.slice(15, 19), 10)}`
                                : ""
                            }`
                          : `필지 ${idx + 1}`);
                      const catLabel = p?.landCategory ? ` · ${p.landCategory}` : "";
                      const areaLabel =
                        typeof p?.areaM2 === "number" && p.areaM2 > 0
                          ? ` · ${Number(p.areaM2).toLocaleString()}㎡`
                          : "";
                      return (
                        <span
                          key={p?.pnu || idx}
                          className="inline-flex items-center gap-1 rounded bg-[#F8FAFC] border border-[#CBD5E1] px-2 py-0.5 text-sm font-semibold text-[#1D1D1F] tabular-nums"
                        >
                          <span>
                            {jibunLabel}
                            {catLabel}
                            {areaLabel}
                          </span>
                          {idx >= 1 && (
                            <button
                              type="button"
                              data-testid={`im-remove-subparcel-btn-${idx}`}
                              onClick={() =>
                                handleRemoveSecondaryLot({
                                  lotLabel: jibunLabel,
                                  pnu: typeof p?.pnu === "string" ? p.pnu : undefined,
                                })
                              }
                              aria-label={`${jibunLabel} 번지 제외`}
                              className="ml-0.5 inline-flex min-h-[44px] min-w-[44px] h-[44px] w-[44px] items-center justify-center rounded text-[#515154] hover:bg-blue-50 hover:text-[#991B1B] cursor-pointer"
                            >
                              ×
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

            </div>
          </div>
          {onChangeDisclosurePolicy && (
            <div
              data-testid="im-disclosure-policy-controls"
              className="pt-2.5 border-t border-slate-100 space-y-2 text-sm"
            >
              <button
                type="button"
                data-testid="im-disclosure-policy-toggle"
                aria-expanded={isDisclosureOpen}
                onClick={() => setIsDisclosureOpen((prev) => !prev)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[10px] border border-slate-200/80 bg-[#F8FAFC] hover:bg-slate-100 px-3.5 py-1.5 text-left cursor-pointer transition-colors"
              >
                <span className="font-bold text-[#334155]">
                  공개 범위: {formatImDisclosureScopeLabel(resolvedDisclosure)}
                </span>
                <span className="text-sm font-semibold text-[#475569] shrink-0" aria-hidden="true">
                  {isDisclosureOpen ? "▴" : "▾"}
                </span>
              </button>
              <div className={isDisclosureOpen ? "space-y-2 pt-1" : "hidden"}>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="im-disclosure-preset-full"
                    aria-pressed={
                      !resolvedDisclosure.hideAddressDetail &&
                      !resolvedDisclosure.hideBuildingName &&
                      !resolvedDisclosure.hideTenantNames
                    }
                    onClick={() =>
                      onChangeDisclosurePolicy({
                        hideAddressDetail: false,
                        hideTenantNames: false,
                        hideBuildingName: false,
                        hideOwnerContact: true,
                      })
                    }
                    className={`min-h-[44px] px-2.5 py-1.5 rounded-[8px] border text-sm font-bold cursor-pointer transition ${
                      !resolvedDisclosure.hideAddressDetail &&
                      !resolvedDisclosure.hideBuildingName &&
                      !resolvedDisclosure.hideTenantNames
                        ? "bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]"
                        : "bg-white border-[#CBD5E1] text-[#334155] hover:bg-slate-50"
                    }`}
                  >
                    상세 공개 (기본)
                  </button>
                  <button
                    type="button"
                    data-testid="im-disclosure-preset-dong-only"
                    aria-pressed={
                      Boolean(
                        resolvedDisclosure.hideAddressDetail &&
                          resolvedDisclosure.hideBuildingName &&
                          resolvedDisclosure.hideTenantNames &&
                          resolvedDisclosure.hideOwnerContact,
                      )
                    }
                    onClick={() =>
                      onChangeDisclosurePolicy({
                        hideAddressDetail: true,
                        hideTenantNames: true,
                        hideBuildingName: true,
                        hideOwnerContact: true,
                      })
                    }
                    className={`min-h-[44px] px-2.5 py-1.5 rounded-[8px] border text-sm font-bold cursor-pointer transition ${
                      resolvedDisclosure.hideAddressDetail &&
                      resolvedDisclosure.hideBuildingName &&
                      resolvedDisclosure.hideTenantNames &&
                      resolvedDisclosure.hideOwnerContact
                        ? "bg-slate-900 border-slate-900 text-white"
                        : "bg-white border-[#CBD5E1] text-[#334155] hover:bg-slate-50"
                    }`}
                  >
                    동까지만 비공개
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="im-disclosure-addr-toggle"
                    aria-pressed={!resolvedDisclosure.hideAddressDetail}
                    onClick={() => {
                      const nextHideAddr = !resolvedDisclosure.hideAddressDetail;
                      onChangeDisclosurePolicy(
                        nextHideAddr
                          ? {
                              hideAddressDetail: true,
                              hideTenantNames: true,
                              hideBuildingName: true,
                              hideOwnerContact: true,
                            }
                          : {
                              ...resolvedDisclosure,
                              hideAddressDetail: false,
                            },
                      );
                    }}
                    className={`min-h-[44px] px-2.5 py-1 rounded-[8px] border text-sm font-bold cursor-pointer transition ${
                      resolvedDisclosure.hideAddressDetail
                        ? "bg-white border-[#64748B] text-[#334155] hover:bg-slate-50"
                        : "bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]"
                    }`}
                  >
                    {resolvedDisclosure.hideAddressDetail ? "주소: 동까지만" : "주소: 상세 번지"}
                  </button>
                  <button
                    type="button"
                    data-testid="im-disclosure-tenant-toggle"
                    aria-pressed={!resolvedDisclosure.hideTenantNames}
                    onClick={() =>
                      onChangeDisclosurePolicy({
                        ...resolvedDisclosure,
                        hideTenantNames: !resolvedDisclosure.hideTenantNames,
                      })
                    }
                    className={`min-h-[44px] px-2.5 py-1 rounded-[8px] border text-sm font-bold cursor-pointer transition ${
                      resolvedDisclosure.hideTenantNames
                        ? "bg-white border-[#64748B] text-[#334155] hover:bg-slate-50"
                        : "bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]"
                    }`}
                  >
                    {resolvedDisclosure.hideTenantNames ? "임차상호: 비공개" : "임차상호: 공개"}
                  </button>
                  <button
                    type="button"
                    data-testid="im-disclosure-building-name-toggle"
                    aria-pressed={!resolvedDisclosure.hideBuildingName}
                    onClick={() =>
                      onChangeDisclosurePolicy({
                        ...resolvedDisclosure,
                        hideBuildingName: !resolvedDisclosure.hideBuildingName,
                      })
                    }
                    className={`min-h-[44px] px-2.5 py-1 rounded-[8px] border text-sm font-bold cursor-pointer transition ${
                      resolvedDisclosure.hideBuildingName
                        ? "bg-white border-[#64748B] text-[#334155] hover:bg-slate-50"
                        : "bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]"
                    }`}
                  >
                    {resolvedDisclosure.hideBuildingName ? "건물명: 비공개" : "건물명: 공개"}
                  </button>
                  <button
                    type="button"
                    data-testid="im-disclosure-owner-contact-toggle"
                    aria-pressed={!resolvedDisclosure.hideOwnerContact}
                    onClick={() =>
                      onChangeDisclosurePolicy({
                        ...resolvedDisclosure,
                        hideOwnerContact: !resolvedDisclosure.hideOwnerContact,
                      })
                    }
                    className={`min-h-[44px] px-2.5 py-1 rounded-[8px] border text-sm font-bold cursor-pointer transition ${
                      resolvedDisclosure.hideOwnerContact
                        ? "bg-white border-[#64748B] text-[#334155] hover:bg-slate-50"
                        : "bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]"
                    }`}
                  >
                    {resolvedDisclosure.hideOwnerContact ? "소유주 연락처: 비공개" : "소유주 연락처: 공개"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </EditorSectionCard>

        {/* 카드 2: 매물 유형 */}
        <EditorSectionCard
          stepNumber={2}
          title={TERMS.postureSectionTitle}
          meta={mainPurpose ? `· ${mainPurpose}` : zoning ? `· ${zoning}` : undefined}
          bodyClassName="p-4 sm:p-5 space-y-3"
        >
          <div
            data-testid="im-posture-selector-section"
            onFocusCapture={() => onNotifyEditorFocus("im-unit-cover")}
          >
            <div
              className="grid grid-cols-2 sm:grid-cols-5 gap-2"
              role="group"
              aria-label={TERMS.postureSectionTitle}
            >
              {(
                [
                  {
                    id: "core_income",
                    norm: "income",
                    title: "임대수익용",
                  },
                  {
                    id: "owner_occupier",
                    norm: "owner_occupied",
                    title: "사옥용",
                  },
                  {
                    id: "development",
                    norm: "development",
                    title: "신축·개발용",
                  },
                  {
                    id: "trading",
                    norm: "trading",
                    title: "리모델링·매각",
                  },
                  {
                    id: "operating",
                    norm: "operating",
                    title: "운영형·숙박",
                  },
                ] as const
              ).map((opt) => {
                const active = normalizedPosture === opt.norm;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangePosture(opt.id)}
                    className={`min-h-[48px] px-2.5 py-2 justify-center text-center transition cursor-pointer flex items-center gap-1.5 last:col-span-2 sm:last:col-span-1 ${
                      active ? WORKBENCH_V4.choiceActive : WORKBENCH_V4.choiceIdle
                    }`}
                  >
                    {active && (
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white"
                        aria-hidden="true"
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </span>
                    )}
                    <div className="text-[0.9375rem] font-bold break-keep whitespace-nowrap">
                      {opt.title}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {onChangeLayoutProfile && (
            <details
              data-testid="im-layout-profile-toggle"
              className="mt-1 rounded-[10px] border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-1"
            >
              <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 text-sm font-bold text-[#334155] list-none select-none">
                <span>
                  발표자료 구성 ({layoutProfile === "v2.5" ? "유형 맞춤" : "표준"})
                </span>
                <span aria-hidden="true">▾</span>
              </summary>
              <div className="pt-1.5 pb-2 flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0]">
                <div
                  className="inline-flex rounded-[8px] border border-[#64748B] bg-white p-0.5 shrink-0"
                  role="group"
                  aria-label="지면 구성 선택"
                >
                  {(
                    [
                      { id: "v2.0", label: "표준" },
                      { id: "v2.5", label: "유형 맞춤" },
                    ] as const
                  ).map((opt) => {
                    const active = layoutProfile === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`im-layout-profile-${opt.id === "v2.5" ? "v25" : "v20"}-btn`}
                        aria-pressed={active}
                        onClick={() => onChangeLayoutProfile(opt.id)}
                        className={`min-h-[44px] px-3 py-1.5 rounded text-sm font-bold transition cursor-pointer ${
                          active
                            ? "bg-[#0F172A] text-white"
                            : "bg-transparent text-[#334155] hover:bg-[#F1F5F9]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          )}
        </EditorSectionCard>

        {/* 카드 3: 희망 매매가 — 첫 화면 상단에서 즉시 확인·수정 */}
        <EditorSectionCard
          data-testid="im-price-section"
          stepNumber={3}
          title={
            <>
              희망 매매가
              {askingPriceManwon <= 0 && (
                <>
                  {" "}
                  <span className="text-[#991B1B] font-bold">(필수)</span>
                </>
              )}
            </>
          }
          headerAction={
            <div className="flex items-center gap-2">
              <span
                className="text-base font-extrabold text-[#1D4ED8] tabular-nums"
                data-testid="im-price-readout"
              >
                {askingPriceManwon > 0 ? formatKoreanCurrencyReadout(askingPriceManwon) : "아직 입력하지 않음"}
              </span>
              {askingPriceManwon > 0 && Number(String(landAreaSqm || "").replace(/,/g, "")) > 0 && (
                <span className="rounded bg-[#E2E8F0] px-2 py-0.5 text-sm font-bold text-[#1D1D1F] tabular-nums">
                  대지 평당{" "}
                  {(() => {
                    const sqm = Number(String(landAreaSqm || "").replace(/,/g, ""));
                    const canonPy = sqm > 0 ? Math.round(m2ToPyeong(sqm) * 100) / 100 : 0;
                    return canonPy > 0
                      ? Math.round(Math.round((askingPriceManwon * 10_000) / canonPy) / 10_000).toLocaleString()
                      : "0";
                  })()}
                  만 원
                </span>
              )}
            </div>
          }
          bodyClassName="p-4 space-y-3"
        >
          <div onFocusCapture={() => onNotifyEditorFocus("im-unit-price")}>
            <FieldGroupWell>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="im-price-eok-input"
                    className="text-sm font-bold text-[#1D1D1F] shrink-0"
                  >
                    억 단위
                  </label>
                  <input
                    id="im-price-eok-input"
                    type="number"
                    min={0}
                    data-testid="im-price-eok-input"
                    data-v4-input="true"
                    value={priceEokPart || ""}
                    onChange={(e) =>
                      onSplitPriceChange(Number(e.target.value), priceManwonRemainder)
                    }
                    placeholder="예: 77"
                    className="w-full min-h-[48px] px-3.5 text-lg font-bold tabular-nums rounded-md bg-white border border-[#64748B] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 outline-none"
                  />
                  <span className="text-sm font-bold text-[#1D1D1F] shrink-0">억 원</span>
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor="im-price-man-input"
                    className="text-sm font-bold text-[#1D1D1F] shrink-0"
                  >
                    만원 단위
                  </label>
                  <input
                    id="im-price-man-input"
                    type="number"
                    min={0}
                    max={9999}
                    data-testid="im-price-man-input"
                    data-v4-input="true"
                    value={
                      priceManwonRemainder > 0
                        ? priceManwonRemainder
                        : manwonFocused || priceEokPart <= 0
                        ? priceManwonRemainder || ""
                        : "0"
                    }
                    onFocus={(e) => {
                      setManwonFocused(true);
                      if (priceManwonRemainder > 0) {
                        e.currentTarget.select();
                      }
                    }}
                    onBlur={() => setManwonFocused(false)}
                    onChange={(e) =>
                      onSplitPriceChange(priceEokPart, Number(e.target.value))
                    }
                    placeholder={priceEokPart > 0 ? "0" : "0"}
                    className={`w-full min-h-[48px] px-3.5 text-lg font-bold tabular-nums rounded-md bg-white border focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 outline-none ${
                      priceEokPart > 0 && priceManwonRemainder === 0
                        ? "border-[#64748B] text-[#1D1D1F] placeholder:text-[#515154] placeholder:font-semibold"
                        : "border-[#64748B] text-[#1D1D1F]"
                    }`}
                  />
                  <span className="text-sm font-bold text-[#1D1D1F] shrink-0">만 원</span>
                </div>
              </div>

              {(() => {
                const landNum = Number(String(landAreaSqm || "").replace(/,/g, ""));
                const offWonSqm = Number(currentItem?.officialLandPricePerSqm || 0);
                const officialTotalManwon =
                  landNum > 0 && offWonSqm > 0 ? (landNum * offWonSqm) / 10_000 : 0;
                if (
                  officialTotalManwon > 0 &&
                  askingPriceManwon > 0 &&
                  askingPriceManwon < officialTotalManwon * 0.5
                ) {
                  return (
                    <div
                      data-testid="im-official-land-price-sanity-warning"
                      role="alert"
                      className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950 break-keep"
                    >
                      희망 매매가가 공시지가 총액의 50% 미만입니다. 선택된 지번·필지 면적이 맞는지 확인해 주세요.
                    </div>
                  );
                }
                return null;
              })()}
              {askingPriceManwon >= 1 && askingPriceManwon < 10_000 && (
                <div
                  data-testid="im-price-unit-warning"
                  className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-amber-950 font-bold"
                >
                  <span>
                    ⚠️ 현재{" "}
                    <strong>
                      {formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}
                    </strong>
                    입니다. 혹시 &lsquo;만원&rsquo; 단위로 입력하셨나요?
                  </span>
                  {askingPriceManwon * 10_000 <= 50_000_000 && (
                    <button
                      type="button"
                      data-testid="im-price-unit-fix-btn"
                      onClick={() =>
                        onSetDirectAskingPriceManwon(Math.round(askingPriceManwon * 10_000))
                      }
                      className="min-h-[44px] px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer shrink-0"
                    >
                      {formatKoreanCurrencyReadout(
                        Math.round(askingPriceManwon * 10_000)
                      ).replace(/^=\s*/, "")}
                      으로 변경
                    </button>
                  )}
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  data-testid="im-price-calculator-toggle"
                  aria-expanded={isPriceCalcOpen}
                  onClick={onTogglePriceCalc}
                  className={WORKBENCH_V4.tier3Utility}
                >
                  {isPriceCalcOpen ? "다른 입력 방법 닫기 ▴" : "원 단위 · 간편 금액으로 넣기 ▾"}
                </button>
              </div>

              <div
                data-testid="im-price-calculator-panel"
                className={
                  isPriceCalcOpen
                    ? "p-2.5 rounded-md bg-white border border-[#CBD5E1] space-y-2.5"
                    : "hidden"
                }
              >
                <div className="relative flex items-center gap-2">
                  <label
                    htmlFor="im-price-won-input"
                    className="text-sm font-semibold text-[#515154] shrink-0"
                  >
                    &lsquo;원&rsquo; 직접 입력
                  </label>
                  <input
                    id="im-price-won-input"
                    type="text"
                    inputMode="numeric"
                    data-testid="im-price-won-input"
                    data-v4-input="true"
                    value={formattedWonDisplay}
                    onFocus={onWonFocus}
                    onBlur={onWonBlur}
                    onChange={(e) => onWonPriceChange(e.target.value)}
                    placeholder="예: 7,700,000,000"
                    className="w-full min-h-[44px] px-3 text-sm font-bold tabular-nums rounded-md border border-[#64748B] bg-white focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 outline-none"
                  />
                  <span className="text-sm font-bold text-[#334155] shrink-0">원</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: "+100억", addManwon: 1000000 },
                    { label: "+10억", addManwon: 100000 },
                    { label: "+1억", addManwon: 10000 },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={() =>
                        onSetDirectAskingPriceManwon(
                          (askingPriceManwon || 0) + btn.addManwon
                        )
                      }
                      className="min-h-[44px] px-3 py-1 rounded-md bg-[#F8FAFC] hover:bg-blue-50 text-[#1D4ED8] border border-[#CBD5E1] text-sm font-bold cursor-pointer"
                    >
                      {btn.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => onSetDirectAskingPriceManwon(0)}
                    className={WORKBENCH_V4.tier3Utility}
                  >
                    0원 초기화
                  </button>
                </div>

                <div className="sr-only">
                  <input
                    id="im-asking-price-input"
                    type="number"
                    data-testid="im-asking-price-input"
                    value={askingPriceManwon || ""}
                    onChange={(e) =>
                      onSetDirectAskingPriceManwon(Number(e.target.value))
                    }
                    placeholder="총액(만원): 950000"
                    aria-label="희망 매매가 총액(만원 단위)"
                  />
                </div>
              </div>
            </FieldGroupWell>
          </div>
        </EditorSectionCard>

        {/* 카드 4: 건축물대장 면적 · 층수 (주소 조회 시 자동 채움) */}
        <EditorSectionCard stepNumber={4} title="건축물대장 면적 · 층수" bodyClassName="p-4">
          <div data-testid="im-building-specs-section" className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div onFocusCapture={() => onNotifyEditorFocus("im-unit-building")}>
                <div className="min-h-[26px] flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label htmlFor="im-gfa-input" className={WORKBENCH_V4.fieldLabel}>
                    연면적 (㎡)
                  </label>
                  <div className="flex items-center gap-1">
                    {renderFieldSourceBadge("gfaSqm")}
                    {Number(String(gfaSqm || "").replace(/,/g, "")) > 0 && (
                      <span
                        data-testid="im-gfa-pyeong-badge"
                        className="text-sm font-bold text-[#1D4ED8] bg-blue-50 border border-blue-200 px-2 py-0.5 rounded"
                      >
                        약{" "}
                        {Math.round(
                          m2ToPyeong(Number(String(gfaSqm || "").replace(/,/g, "")))
                        ).toLocaleString()}
                        평
                      </span>
                    )}
                  </div>
                </div>
                <input
                  id="im-gfa-input"
                  type="number"
                  data-testid="im-gfa-input"
                  data-v4-input="true"
                  value={gfaSqm}
                  onChange={(e) => onChangeGfaSqm(e.target.value)}
                  placeholder="예: 1450.2"
                  className={`w-full ${WORKBENCH_V4.inputWell}`}
                />
              </div>

              <div onFocusCapture={() => onNotifyEditorFocus("im-unit-land")}>
                <div className="min-h-[26px] flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label htmlFor="im-land-area-input" className={WORKBENCH_V4.fieldLabel}>
                    대지면적 (㎡)
                  </label>
                  <div className="flex items-center gap-1">
                    {renderFieldSourceBadge("landAreaSqm")}
                    {Number(String(landAreaSqm || "").replace(/,/g, "")) > 0 && (
                      <span
                        data-testid="im-land-pyeong-badge"
                        className="text-sm font-bold text-[#1D4ED8] bg-blue-50 border border-blue-200 px-2 py-0.5 rounded"
                      >
                        약{" "}
                        {Math.round(
                          m2ToPyeong(Number(String(landAreaSqm || "").replace(/,/g, "")))
                        ).toLocaleString()}
                        평
                      </span>
                    )}
                  </div>
                </div>
                <input
                  id="im-land-area-input"
                  type="number"
                  data-testid="im-land-area-input"
                  data-v4-input="true"
                  value={landAreaSqm}
                  onChange={(e) => onChangeLandAreaSqm(e.target.value)}
                  placeholder="예: 420.5"
                  className={`w-full ${WORKBENCH_V4.inputWell}`}
                />
              </div>

              <div onFocusCapture={() => onNotifyEditorFocus("im-unit-land")}>
                <div className="min-h-[26px] flex items-center justify-between mb-1">
                  <label htmlFor="im-zoning-input" className={WORKBENCH_V4.fieldLabel}>
                    용도지역
                  </label>
                  {renderFieldSourceBadge("zoning")}
                </div>
                <input
                  id="im-zoning-input"
                  type="text"
                  data-testid="im-zoning-input"
                  data-v4-input="true"
                  value={zoning}
                  onChange={(e) => onChangeZoning(e.target.value)}
                  placeholder="예: 제3종일반주거지역"
                  className={`w-full ${WORKBENCH_V4.inputWell}`}
                />
              </div>

              <div onFocusCapture={() => onNotifyEditorFocus("im-unit-building")}>
                <div className="min-h-[26px] flex items-center justify-between mb-1">
                  <label htmlFor="im-completion-date-input" className={WORKBENCH_V4.fieldLabel}>
                    준공일 (사용승인일)
                  </label>
                  {renderFieldSourceBadge("completionDate")}
                </div>
                <input
                  id="im-completion-date-input"
                  type="text"
                  data-testid="im-completion-date-input"
                  data-v4-input="true"
                  value={completionDate}
                  onChange={(e) => onChangeCompletionDate(e.target.value)}
                  placeholder="예: 2018-06-15"
                  className={`w-full ${WORKBENCH_V4.inputWell}`}
                />
              </div>
            </div>

            {Number(gfaSqm) > 0 &&
              Number(landAreaSqm) > 0 &&
              Number(gfaSqm) < Number(landAreaSqm) &&
              normalizedPosture !== "development" &&
              !/신축부지|개발부지|철거|단독주택/.test(`${imTitle} ${address} ${mainPurpose}`) &&
              !(() => {
                const flrAbove =
                  (currentItem?.floorsAbove && currentItem.floorsAbove > 0
                    ? currentItem.floorsAbove
                    : (buildingFloors ?? []).filter(
                        (f) => !/지하|B\d/i.test(String(f.flrGbCdNm || f.flrGb || f.floorName || "")),
                      ).length) || 0;
                return flrAbove > 0 && flrAbove <= 2;
              })() && (
                <div
                  data-testid="im-area-swap-warning"
                  className="p-3 rounded-md bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-sm text-amber-950 font-semibold"
                >
                  <span>
                    ⚠️ 연면적({gfaSqm}㎡)이 대지면적({landAreaSqm}㎡)보다 작습니다. 두 칸을 바꿀까요?
                  </span>
                  <button
                    type="button"
                    data-testid="im-area-swap-btn"
                    onClick={onSwapGfaAndLand}
                    className="min-h-[44px] px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer shrink-0"
                  >
                    ⇄ 연면적·대지면적 바꾸기
                  </button>
                </div>
              )}
          </div>
        </EditorSectionCard>

        {/* 카드 4: 표지 제목 */}
        <EditorSectionCard stepNumber={5} title="표지 제목" bodyClassName="p-4">
          <div
            data-testid="im-cover-title-section"
            onFocusCapture={() => onNotifyEditorFocus("im-unit-cover")}
          >
            <FieldGroupWell label="표지 제목 (선택)" htmlFor="im-title-single-line-input">
              <input
                id="im-title-single-line-input"
                type="text"
                data-testid="im-title-single-line-input"
                data-v4-input="true"
                value={imTitle}
                onChange={(e) => onChangeTitle(e.target.value)}
                placeholder="비워 두면 주소에 맞춰 자동 입력됩니다 (예: 마포구 서교동 근생빌딩)"
                className={`w-full ${WORKBENCH_V4.inputWell}`}
              />
              {ledgerBuildingNameHint && imTitle.trim() !== ledgerBuildingNameHint && (
                <div
                  data-testid="im-ledger-building-name-chip"
                  className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-amber-950">
                      ⚠ 건축물대장 명칭: {ledgerBuildingNameHint}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="im-apply-ledger-name-btn"
                    onClick={() => onChangeTitle(ledgerBuildingNameHint)}
                    className="shrink-0 min-h-[44px] rounded border border-slate-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    대장 명칭 적용
                  </button>
                </div>
              )}
              {currentItem?.ledgerConflictCandidate &&
                (currentItem.ledgerConflictCandidate.zoningDistrict ||
                  currentItem.ledgerConflictCandidate.buildingName ||
                  currentItem.ledgerConflictCandidate.mainUsage ||
                  currentItem.ledgerConflictCandidate.mainPurpose) && (
                  <div
                    data-testid="im-ledger-conflict-banner"
                    role="alert"
                    className="mt-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 space-y-2"
                  >
                    <p className="font-bold break-keep">
                      공적장부 값과 메모가 다릅니다 — 채택할 값을 선택하세요
                    </p>
                    <p className="text-sm text-amber-900 break-keep">
                      {[
                        currentItem.ledgerConflictCandidate.buildingName
                          ? `건물명: ${currentItem.ledgerConflictCandidate.buildingName}`
                          : "",
                        currentItem.ledgerConflictCandidate.zoningDistrict
                          ? `용도지역: ${currentItem.ledgerConflictCandidate.zoningDistrict}`
                          : "",
                        (currentItem.ledgerConflictCandidate.mainUsage ||
                          currentItem.ledgerConflictCandidate.mainPurpose)
                          ? `주용도: ${currentItem.ledgerConflictCandidate.mainUsage || currentItem.ledgerConflictCandidate.mainPurpose}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        data-testid="im-ledger-conflict-keep-memo-btn"
                        onClick={() => {
                          onNotifyEditorFocus("im-unit-cover");
                        }}
                        className="min-h-[44px] rounded-md border border-amber-400 bg-white px-3 py-1.5 text-sm font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
                      >
                        메모 값 유지
                      </button>
                      <button
                        type="button"
                        data-testid="im-ledger-conflict-apply-btn"
                        onClick={() => {
                          const cand = currentItem.ledgerConflictCandidate;
                          if (!cand) return;
                          if (cand.buildingName) onChangeTitle(cand.buildingName);
                          if (cand.zoningDistrict) onChangeZoning(cand.zoningDistrict);
                        }}
                        className="min-h-[44px] rounded-md bg-amber-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-amber-800 cursor-pointer"
                      >
                        공적장부 값 채택
                      </button>
                    </div>
                  </div>
                )}
            </FieldGroupWell>
          </div>
        </EditorSectionCard>

        {onChangeV25Fields && (
          <div
            data-testid="im-v25-posture-inputs"
            className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5"
          >
            <button
              type="button"
              data-testid="im-v25-posture-inputs-toggle"
              aria-expanded={isV25InputsOpen}
              onClick={() => setIsV25InputsOpen((p) => !p)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-sm font-bold text-[#1E293B] cursor-pointer"
            >
              <span>
                매물 유형별 추가 입력 (선택 · 입력 항목만 제안서에 반영)
              </span>
              <span className="text-sm font-semibold text-[#475569]">
                {isV25InputsOpen ? "접기 ▴" : "펼치기 ▾"}
              </span>
            </button>
            {isV25InputsOpen && (
              <div className="pt-3 pb-1 border-t border-[#E2E8F0] space-y-3">
                {normalizedPosture === "income" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="im-v25-vacancy-reason" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>공실 사유 (공실 시)</label>
                      <input
                        id="im-v25-vacancy-reason"
                        type="text"
                        value={String(v25Fields.vacancy_reason ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, vacancy_reason: e.target.value })
                        }
                        placeholder="예: 기존 임차인 계약 만료 후 원상복구 완료"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-vacancy-since" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>공실 시작 시점</label>
                      <input
                        id="im-v25-vacancy-since"
                        type="text"
                        value={String(v25Fields.vacancy_since ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, vacancy_since: e.target.value })
                        }
                        placeholder="예: 2026-06"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-monthly-mgmt-fee" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>월 공실 고정관리비 (원)</label>
                      <input
                        id="im-v25-monthly-mgmt-fee"
                        type="number"
                        min="0"
                        value={String(v25Fields.monthly_mgmt_fee_krw ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, monthly_mgmt_fee_krw: e.target.value })
                        }
                        placeholder="예: 1200000"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    {onChangeTargetRent && (
                      <div>
                        <label htmlFor="im-v25-income-target-rent" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>목표 평당 월 임대료 (만원/평)</label>
                        <input
                          id="im-v25-income-target-rent"
                          type="number"
                          min="0"
                          step="0.1"
                          value={targetRent}
                          onChange={(e) => onChangeTargetRent(e.target.value)}
                          placeholder="예: 12.5"
                          className={`w-full ${WORKBENCH_V4.inputWell}`}
                        />
                      </div>
                    )}
                  </div>
                )}

                {normalizedPosture === "owner_occupied" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="im-v25-hq-handover-note" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>인도·명도 협의 조건</label>
                      <input
                        id="im-v25-hq-handover-note"
                        type="text"
                        value={String(v25Fields.hq_handover_note ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, hq_handover_note: e.target.value })
                        }
                        placeholder="예: 잔금 후 60일 내 전 층 명도 협의 완료"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-hq-signage-note" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>간판·건물명 표기 가능 여부</label>
                      <input
                        id="im-v25-hq-signage-note"
                        type="text"
                        value={String(v25Fields.hq_signage_note ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, hq_signage_note: e.target.value })
                        }
                        placeholder="예: 전면 옥외간판·사옥명 변경 가능"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-hq-benchmark-rent" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>
                        인근 기준 임차료 (만원/평) · 입력 시 자가vs임차 비교 면 생성
                      </label>
                      <input
                        id="im-v25-hq-benchmark-rent"
                        type="number"
                        min="0"
                        step="0.1"
                        value={String(v25Fields.hq_benchmark_rent_per_py_manwon ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({
                            ...v25Fields,
                            hq_benchmark_rent_per_py_manwon: e.target.value,
                          })
                        }
                        placeholder="예: 11.5"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-hq-benchmark-source" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>비교 임차료 출처·기준</label>
                      <input
                        id="im-v25-hq-benchmark-source"
                        type="text"
                        value={String(v25Fields.hq_benchmark_source ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, hq_benchmark_source: e.target.value })
                        }
                        placeholder="예: 인근 A오피스 2026년 3분기 호가 기준"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                  </div>
                )}

                {normalizedPosture === "development" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="im-v25-planned-far" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>검토 용적률 (%)</label>
                      <input
                        id="im-v25-planned-far"
                        type="number"
                        min="0"
                        step="0.1"
                        value={String(v25Fields.planned_far_pct ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, planned_far_pct: e.target.value })
                        }
                        placeholder="예: 320"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-eviction-responsibility" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>명도 책임 주체</label>
                      <input
                        id="im-v25-eviction-responsibility"
                        type="text"
                        value={String(v25Fields.eviction_responsibility ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, eviction_responsibility: e.target.value })
                        }
                        placeholder="예: 매도인 책임 명도(잔금 전)"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-road-share-sqm" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>도로지분 면적 (㎡)</label>
                      <input
                        id="im-v25-road-share-sqm"
                        type="number"
                        min="0"
                        step="0.01"
                        value={String(v25Fields.road_share_sqm ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, road_share_sqm: e.target.value })
                        }
                        placeholder="예: 28.5"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 pt-5">
                      <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#1E293B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(v25Fields.prelim_design_attached)}
                          onChange={(e) =>
                            onChangeV25Fields({
                              ...v25Fields,
                              prelim_design_attached: e.target.checked,
                            })
                          }
                        />
                        <span>가설계 검토서 보유</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#1E293B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(v25Fields.bulk_sale_confirmed)}
                          onChange={(e) =>
                            onChangeV25Fields({
                              ...v25Fields,
                              bulk_sale_confirmed: e.target.checked,
                            })
                          }
                        />
                        <span>일괄 매각 합의</span>
                      </label>
                    </div>
                  </div>
                )}

                {normalizedPosture === "trading" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="im-v25-eviction-note" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>명도 가능 시점·조건</label>
                      <input
                        id="im-v25-eviction-note"
                        type="text"
                        value={String(v25Fields.eviction_note ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, eviction_note: e.target.value })
                        }
                        placeholder="예: 잔금 후 3개월 내 일부 층 명도 협의 가능"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    {onChangeTargetRent && (
                      <div>
                        <label htmlFor="im-v25-trading-target-rent" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>목표 평당 월 임대료 (만원/평)</label>
                        <input
                          id="im-v25-trading-target-rent"
                          type="number"
                          min="0"
                          step="0.1"
                          value={targetRent}
                          onChange={(e) => onChangeTargetRent(e.target.value)}
                          placeholder="예: 14.0"
                          className={`w-full ${WORKBENCH_V4.inputWell}`}
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#1E293B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(v25Fields.seismic_confirmed)}
                          onChange={(e) =>
                            onChangeV25Fields({
                              ...v25Fields,
                              seismic_confirmed: e.target.checked,
                            })
                          }
                        />
                        <span>내진설계 적용 확인 완료</span>
                      </label>
                    </div>
                  </div>
                )}

                {normalizedPosture === "operating" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="im-v25-lodging-license" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>숙박 인허가 종류</label>
                      <input
                        id="im-v25-lodging-license"
                        type="text"
                        value={String(v25Fields.lodging_license_type ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, lodging_license_type: e.target.value })
                        }
                        placeholder="예: 관광숙박업(관광호텔) / 일반숙박업"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-operating-structure" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>운영 구조</label>
                      <select
                        id="im-v25-operating-structure"
                        value={String(v25Fields.operating_structure ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, operating_structure: e.target.value })
                        }
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      >
                        <option value="">미확인</option>
                        <option value="직영">직영</option>
                        <option value="위탁">위탁 운영</option>
                        <option value="임대">마스터리스 · 임대</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="im-v25-management-contract" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>위탁·임대 계약 잔여기간</label>
                      <input
                        id="im-v25-management-contract"
                        type="text"
                        value={String(v25Fields.management_contract_remaining ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({
                            ...v25Fields,
                            management_contract_remaining: e.target.value,
                          })
                        }
                        placeholder="예: 2028.12 만료 (사전 통보 6개월)"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-ffe-employment" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>FF&amp;E · 고용 승계 메모</label>
                      <input
                        id="im-v25-ffe-employment"
                        type="text"
                        value={String(v25Fields.ffe_employment_note ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, ffe_employment_note: e.target.value })
                        }
                        placeholder="예: 시설·비품 일체 포함 / 현장 인력 별도 협의"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-hotel-ops-source" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>운영 실적 증빙 출처</label>
                      <input
                        id="im-v25-hotel-ops-source"
                        type="text"
                        value={String(v25Fields.hotel_ops_source ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, hotel_ops_source: e.target.value })
                        }
                        placeholder="예: 운영사 손익계산서 (PMS 집계)"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div>
                      <label htmlFor="im-v25-hotel-ops-period" className={`${WORKBENCH_V4.fieldLabel} mb-1`}>실적 산정 기간</label>
                      <input
                        id="im-v25-hotel-ops-period"
                        type="text"
                        value={String(v25Fields.hotel_ops_period ?? "")}
                        onChange={(e) =>
                          onChangeV25Fields({ ...v25Fields, hotel_ops_period: e.target.value })
                        }
                        placeholder="예: 최근 12개월 (2025.07~2026.06)"
                        className={`w-full ${WORKBENCH_V4.inputWell}`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#1E293B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(v25Fields.gop_definition_confirmed)}
                          onChange={(e) =>
                            onChangeV25Fields({
                              ...v25Fields,
                              gop_definition_confirmed: e.target.checked,
                            })
                          }
                        />
                        <span>영업총이익 산정 기준(본사 수수료·FF&amp;E 적립금 포함 여부) 확인됨</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div
          className={`pt-1 flex-wrap items-center justify-between gap-2 ${
            useStreamlinedMobileChrome ? "hidden lg:flex" : "flex"
          }`}
        >
          <span
            data-testid="im-step1-next-hint"
            className="text-sm font-semibold text-[#515154]"
          >
            {!address.trim() || askingPriceManwon <= 0
              ? "임대차표부터 먼저 입력할 수 있어요 · 공개 링크 만들기 전 주소와 희망 매매가가 필요합니다"
              : "✓ 기본 정보 입력이 완료되었습니다."}
          </span>
          <button
            type="button"
            data-testid="im-next-to-rentroll-btn"
            onClick={() => {
              onClearActionAlert();
              onChangeEditorTab("rentroll", "next");
            }}
            className="min-h-[48px] px-5 py-2.5 rounded-[10px] border-[1.5px] border-[#60A5FA] bg-[#EBF3FF] hover:bg-[#DBEAFE] hover:border-[#3B82F6] text-[#1D4ED8] text-base font-extrabold shadow-[0_1px_3px_rgba(29,78,216,0.10)] transition cursor-pointer"
          >
            다음 단계 (2단계 임대현황) →
          </button>
        </div>
      </div>

      {/* ── TAB 2 PANEL: ② 층별 임대 현황 ── */}
      <div
        data-testid="im-tab-panel-rentroll"
        className={activeEditorTab === "rentroll" ? "space-y-4 block" : "hidden"}
      >
        <EditorSectionCard
          title={
            <span
              tabIndex={-1}
              data-editor-step-heading="true"
              data-testid="im-step-heading-rentroll"
              className="focus:outline-none"
            >
              층별 임대차 현황
            </span>
          }
          headerAction={activeEditorTab === "rentroll" ? selectedItemActionsNode : undefined}
          bodyClassName="p-4 sm:p-5 space-y-5"
        >
          {/* Compact sub-tab segmented strip + 3-column KPI strip */}
          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="임대차 현황 구분"
              className="grid grid-cols-1 sm:grid-cols-2 gap-1 rounded-[12px] bg-[#E2E8F0] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={rentRollSubTab === "actual"}
                data-testid="im-rentroll-subtab-actual"
                onClick={() => setRentRollSubTab("actual")}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-[9px] text-sm transition-all cursor-pointer ${
                  rentRollSubTab === "actual"
                    ? "bg-white text-[#1D4ED8] font-extrabold shadow-[0_2px_6px_rgba(15,23,42,0.10)] ring-[1.5px] ring-[#2563EB]/35"
                    : "text-[#475569] font-semibold hover:text-[#0F172A] hover:bg-white/60"
                }`}
              >
                현재 임대 현황 (총 {rentRoll.length}개 호실)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rentRollSubTab === "expected"}
                data-testid="im-rentroll-subtab-expected"
                onClick={() => setRentRollSubTab("expected")}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-[9px] text-sm transition-all cursor-pointer ${
                  rentRollSubTab === "expected"
                    ? "bg-white text-[#1D4ED8] font-extrabold shadow-[0_2px_6px_rgba(15,23,42,0.10)] ring-[1.5px] ring-[#2563EB]/35"
                    : "text-[#475569] font-semibold hover:text-[#0F172A] hover:bg-white/60"
                }`}
              >
                갱신·정상화 가정 (예상{hasExpectedData ? ` · ${expectedRentRoll.length}개 호실` : " · 선택"})
              </button>
            </div>

            <div
              data-testid="im-rentroll-summary-badges"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              {(() => {
                const actualJeonseManwon = summarizeRentRollContracts(rentRoll).jeonseDepositManwon;
                const expectedJeonseManwon = summarizeRentRollContracts(
                  expectedRentRoll ?? []
                ).jeonseDepositManwon;
                return rentRollSubTab === "expected" ? (
                  <>
                    <div className="rounded-[12px] border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
                      <span className="block text-sm font-semibold text-[#64748B]">
                        {expectedJeonseManwon > 0 ? "총 보증금 (전세 포함)" : "보증금"}
                      </span>
                      <span className="block text-[17px] font-extrabold text-[#0F172A] tabular-nums">
                        {formatKoreanCurrencyReadout(computedExpectedDeposit).replace(
                          /^=\s*/,
                          ""
                        ) || "0원"}
                      </span>
                      {expectedJeonseManwon > 0 && (
                        <span className="block text-sm font-semibold text-[#64748B] tabular-nums">
                          전세{" "}
                          {formatKoreanCurrencyReadout(expectedJeonseManwon).replace(
                            /^=\s*/,
                            ""
                          )}{" "}
                          포함
                        </span>
                      )}
                    </div>
                    <div className="rounded-[12px] border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
                      <span className="block text-sm font-semibold text-[#64748B]">월세</span>
                      <span className="block text-[17px] font-extrabold text-[#0F172A] tabular-nums">
                        {formatKoreanCurrencyReadout(computedExpectedRent).replace(/^=\s*/, "") ||
                          "0원"}
                      </span>
                    </div>
                    <div className="rounded-[12px] border border-emerald-200 bg-emerald-50/75 p-3.5 space-y-1">
                      <span className="block text-sm font-semibold text-[#065F46]">기대수익률</span>
                      <span className="block text-[17px] font-extrabold text-[#047857] tabular-nums">
                        {computedExpectedYield.toFixed(2)}%
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-[12px] border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
                      <span className="block text-sm font-semibold text-[#64748B]">
                        {actualJeonseManwon > 0 ? "총 보증금 (전세 포함)" : "보증금"}
                      </span>
                      <span className="block text-[17px] font-extrabold text-[#0F172A] tabular-nums">
                        {formatKoreanCurrencyReadout(totalDepositManwon).replace(
                          /^=\s*/,
                          ""
                        ) || "0원"}
                      </span>
                      {actualJeonseManwon > 0 && (
                        <span className="block text-sm font-semibold text-[#64748B] tabular-nums">
                          전세{" "}
                          {formatKoreanCurrencyReadout(actualJeonseManwon).replace(
                            /^=\s*/,
                            ""
                          )}{" "}
                          포함
                        </span>
                      )}
                    </div>
                    <div className="rounded-[12px] border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
                      <span className="block text-sm font-semibold text-[#64748B]">월세</span>
                      <span className="block text-[17px] font-extrabold text-[#0F172A] tabular-nums">
                        {formatKoreanCurrencyReadout(totalRentManwon).replace(/^=\s*/, "") ||
                          "0원"}
                      </span>
                    </div>
                    <div className="rounded-[12px] border border-emerald-200 bg-emerald-50/75 p-3.5 space-y-1">
                      <span className="block text-sm font-semibold text-[#065F46]">실투자 수익률</span>
                      {isActualYieldComputable ? (
                        <span className="block text-[17px] font-extrabold text-[#047857] tabular-nums">
                          {calculatedYield.toFixed(2)}%
                        </span>
                      ) : (
                        <span className="block text-sm font-bold text-[#065F46] break-keep">
                          {actualYieldPendingReason || "계산 대기 (임대료 미입력)"}
                        </span>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {rentRollSubTab === "actual" ? (
            <>
              <div
                className={isRentRollImportOpen ? "block" : "hidden"}
                data-testid="im-rentroll-xlsx-importer"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const droppedFile = e.dataTransfer?.files?.[0];
                  if (!droppedFile) return;
                  const fileInput = e.currentTarget.querySelector(
                    'input[data-testid="rentroll-file-input"]'
                  ) as HTMLInputElement | null;
                  if (fileInput && typeof DataTransfer !== "undefined") {
                    const dt = new DataTransfer();
                    dt.items.add(droppedFile);
                    fileInput.files = dt.files;
                    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
                  }
                }}
              >
                <RentRollUnifiedIntake
                  key={currentItem?.id || selectedId}
                  existingRows={rentRoll}
                  hasExistingData={hasExistingRentRollData(rentRoll)}
                  onImport={(rows, label) => {
                    if (onUnifiedRentRollImport) {
                      onUnifiedRentRollImport(rows, label);
                    } else {
                      onChangeRentRoll(rows);
                    }
                    onToggleRentRollImport();
                  }}
                  onClose={onToggleRentRollImport}
                />
              </div>

              {pendingLedgerFloorMerge && (
                <div
                  data-testid="im-ledger-floor-merge-banner"
                  role="status"
                  className="rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm text-[#1E3A8A]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-bold break-keep">
                      건축물대장 층 구성({pendingLedgerFloorMerge.ledgerCount}개 층)과 현재 임대차표가 다릅니다.
                    </p>
                    <p className="text-sm font-medium text-[#1D4ED8] break-keep">
                      {pendingLedgerFloorMerge.addedFloors.length > 0
                        ? `추가 가능한 공부 층: ${pendingLedgerFloorMerge.addedFloors.join(", ")} (기존 입력된 보증금·월세는 유지됩니다)`
                        : "기존 입력된 보증금·월세는 유지하면서 층 구성을 맞출 수 있습니다."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onApplyLedgerFloorMerge && (
                      <button
                        type="button"
                        data-testid="im-ledger-floor-merge-apply-btn"
                        onClick={onApplyLedgerFloorMerge}
                        className="min-h-[44px] px-3 rounded-md bg-[#0F172A] hover:bg-[#1E293B] text-white text-sm font-bold cursor-pointer"
                      >
                        층 구성 맞추기
                      </button>
                    )}
                    {onDismissLedgerFloorMerge && (
                      <button
                        type="button"
                        data-testid="im-ledger-floor-merge-dismiss-btn"
                        onClick={onDismissLedgerFloorMerge}
                        className="min-h-[44px] px-3 rounded-md border border-blue-300 bg-white hover:bg-blue-100 text-sm font-bold text-[#1E3A8A] cursor-pointer"
                      >
                        유지하기
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div onFocusCapture={() => onNotifyEditorFocus("im-unit-rentroll")}>
                <RentRollGrid
                  rows={rentRoll}
                  onChange={onChangeRentRoll}
                  docScopeKey={`actual:${currentItem?.id || currentItem?.buildingId || selectedId || "draft"}`}
                  floorsAbove={currentItem?.floorsAbove}
                  floorsBelow={currentItem?.floorsBelow}
                  buildingFloors={buildingFloors}
                  askingPriceManwon={askingPriceManwon}
                  estimatedMonthlyMgmtFeeManwon={
                    typeof (currentItem as { estimatedMonthlyMgmtFeeManwon?: number } | null | undefined)
                      ?.estimatedMonthlyMgmtFeeManwon === "number"
                      ? (currentItem as { estimatedMonthlyMgmtFeeManwon?: number }).estimatedMonthlyMgmtFeeManwon
                      : undefined
                  }
                  activeRowId={activeRentRollRowId}
                  onActiveRowChange={onActiveRentRollRowChange}
                  jumpToRowRequest={rentRollJumpRequest}
                  disableAutoScaffold={!address?.trim() && (!buildingFloors || buildingFloors.length === 0)}
                  defaultCompactColumns={true}
                  compactIntakeToolbar={true}
                  areaDisplayUnit={areaDisplayUnit}
                  onChangeAreaDisplayUnit={onChangeAreaDisplayUnit}
                  onOpenUnifiedIntake={() => {
                    if (!isRentRollImportOpen) onToggleRentRollImport();
                  }}
                  onRequestAddressLookup={
                    onRequestAddressLookupFromRentRoll ?? (() => onChangeEditorTab("specs"))
                  }
                  extraToolbarAction={
                    <button
                      type="button"
                      data-testid="im-rentroll-import-toggle"
                      aria-expanded={isRentRollImportOpen}
                      onClick={onToggleRentRollImport}
                      className={WORKBENCH_V4.tier3Utility}
                    >
                      <span>
                        {isRentRollImportOpen ? "📥 입력창 접기 ▴" : "📥 받은 자료 넣기 (엑셀·사진·PDF·카톡) ▾"}
                      </span>
                    </button>
                  }
                />
              </div>
            </>
          ) : (
            <div className="space-y-3" data-testid="im-expected-rentroll-panel">
              <div className="rounded-md bg-[#F8FAFC] border border-[#CBD5E1] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[#334155]">
                <span className="font-medium break-keep">
                  갱신·정상화 가정을 입력하면 IM <strong>기대수익률 슬라이드</strong>가 추가됩니다. (분모: 매매가 − 보증금)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onCopyActualToExpectedRentRoll && (
                    <button
                      type="button"
                      data-testid="im-expected-rentroll-copy-btn"
                      onClick={onCopyActualToExpectedRentRoll}
                      className={
                        expectedRentRoll.length === 0
                          ? WORKBENCH_V4.tier2Action
                          : WORKBENCH_V4.tier3Utility
                      }
                    >
                      현행 현황에서 복사
                    </button>
                  )}
                  {expectedRentRoll.length > 0 && onChangeExpectedRentRoll && (
                    <button
                      type="button"
                      onClick={() => onChangeExpectedRentRoll([])}
                      className={WORKBENCH_V4.tier3Utility}
                    >
                      초기화
                    </button>
                  )}
                </div>
              </div>
              {(() => {
                const jeonseSummary = summarizeRentRollContracts(rentRoll);
                if (jeonseSummary.jeonseUnitCount <= 0 || !onChangeExpectedRentRoll) return null;
                return (
                  <div
                    data-testid="im-jeonse-conversion-bar"
                    className="rounded-md border border-sky-300 bg-sky-50/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm text-sky-950"
                  >
                    <span className="font-bold break-keep">
                      전세 {jeonseSummary.jeonseUnitCount}개 호실(전세금 합계{" "}
                      {jeonseSummary.jeonseDepositManwon.toLocaleString()}만 원)이 있습니다. 월세 전환 기대수익률을 바로 계산할 수 있어요.
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 font-bold">
                        <span>연 전환율</span>
                        <input
                          type="number"
                          step="0.1"
                          min="1"
                          max="20"
                          aria-label="전세 월세 전환율(%)"
                          data-testid="im-jeonse-conversion-rate-input"
                          defaultValue="5.5"
                          id="im-jeonse-rate-field"
                          className="w-18 min-h-[44px] rounded-md border border-[#64748B] bg-white px-2 py-1 text-right font-extrabold text-sm text-[#0F172A] tabular-nums"
                        />
                        <span>%</span>
                      </label>
                      <button
                        type="button"
                        data-testid="im-jeonse-simulate-btn"
                        onClick={() => {
                          const rateEl = document.getElementById(
                            "im-jeonse-rate-field"
                          ) as HTMLInputElement | null;
                          const rateVal = Number(rateEl?.value || 5.5) || 5.5;
                          const baseRows =
                            expectedRentRoll.length > 0 &&
                            expectedRentRoll.some((r) => r.status === "jeonse")
                              ? expectedRentRoll
                              : rentRoll;
                          const sim = simulateJeonseToMonthlyConversion(baseRows, rateVal);
                          onChangeExpectedRentRoll(sim.nextRows);
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-sm font-extrabold text-white transition cursor-pointer whitespace-nowrap"
                      >
                        {`전세 ${jeonseSummary.jeonseUnitCount}개 호실 월세 전환 시뮬레이션 채우기`}
                      </button>
                    </div>
                  </div>
                );
              })()}
              {hasExpectedData && (
                <div
                  data-testid="im-expected-comparison-card"
                  className="rounded-md border border-amber-300 bg-amber-50/70 px-3 py-2 space-y-1 text-sm text-amber-950"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>
                      보증금: {expectedComparison.expectedDepositManwon.toLocaleString()}만 원 (
                      {expectedComparison.depositChanged ? "보증금 변경 반영" : "보증금 기존 유지"})
                    </span>
                    <span>
                      분모(실투자금):{" "}
                      {formatKoreanCurrencyReadout(
                        Math.max(0, askingPriceManwon - expectedComparison.expectedDepositManwon)
                      ).replace(/^=\s*/, "") || "0원"}
                    </span>
                  </div>
                  {expectedComparison.overallGrowthPct !== null && (
                    <div className="font-semibold">
                      전체 월세 인상률: {expectedComparison.actualRentManwon.toLocaleString()}만 →{" "}
                      {expectedComparison.expectedRentManwon.toLocaleString()}만 (
                      {expectedComparison.overallGrowthPct >= 0 ? "+" : ""}
                      {expectedComparison.overallGrowthPct.toFixed(1)}%)
                    </div>
                  )}
                  {expectedComparison.adjustedGrowthPct !== null && (
                    <div className="font-semibold">
                      조정 대상 호실 합계 인상률 ({expectedComparison.adjustedRowCount}건):{" "}
                      {expectedComparison.adjustedActualRentManwon.toLocaleString()}만 →{" "}
                      {expectedComparison.adjustedExpectedRentManwon.toLocaleString()}만 (
                      {expectedComparison.adjustedGrowthPct >= 0 ? "+" : ""}
                      {expectedComparison.adjustedGrowthPct.toFixed(1)}%)
                    </div>
                  )}
                  <div className="text-sm font-medium text-[#78350F]">
                    ※ 임차인 재계약·수선비·보증금 확정 전 참고용 추정치 (증빙 필요)
                  </div>
                </div>
              )}
              {onExpectedExcelRentRollImport && (
                <div
                  className={isExpectedImportOpen ? "block" : "hidden"}
                  data-testid="im-expected-rentroll-xlsx-importer"
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const droppedFile = e.dataTransfer?.files?.[0];
                    if (!droppedFile) return;
                    const fileInput = e.currentTarget.querySelector(
                      'input[data-testid="rentroll-file-input"]'
                    ) as HTMLInputElement | null;
                    if (fileInput && typeof DataTransfer !== "undefined") {
                      const dt = new DataTransfer();
                      dt.items.add(droppedFile);
                      fileInput.files = dt.files;
                      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
                    }
                  }}
                >
                  <RentRollImporter
                    key={`expected-${currentItem?.id || selectedId}`}
                    hideTextMode
                    hasExistingData={hasExistingRentRollData(expectedRentRoll)}
                    askingPriceManwon={askingPriceManwon}
                    onImport={(payload) => {
                      onExpectedExcelRentRollImport(payload);
                      setIsExpectedImportOpen(false);
                    }}
                  />
                </div>
              )}
              <RentRollGrid
                rows={expectedRentRoll}
                onChange={(rows) => onChangeExpectedRentRoll?.(rows)}
                docScopeKey={`expected:${currentItem?.id || currentItem?.buildingId || selectedId || "draft"}`}
                floorsAbove={currentItem?.floorsAbove}
                floorsBelow={currentItem?.floorsBelow}
                buildingFloors={buildingFloors}
                askingPriceManwon={askingPriceManwon}
                activeRowId={activeRentRollRowId}
                onActiveRowChange={onActiveRentRollRowChange}
                disableAutoScaffold={true}
                defaultCompactColumns={true}
                compactIntakeToolbar={true}
                extraToolbarAction={
                  onExpectedExcelRentRollImport ? (
                    <button
                      type="button"
                      data-testid="im-expected-rentroll-import-toggle"
                      aria-expanded={isExpectedImportOpen}
                      onClick={() => setIsExpectedImportOpen((prev) => !prev)}
                      className={WORKBENCH_V4.tier3Utility}
                    >
                      <span>
                        {isExpectedImportOpen ? "📁 엑셀 접기 ▴" : "📁 엑셀 불러오기 ▾"}
                      </span>
                    </button>
                  ) : undefined
                }
              />
            </div>
          )}

          <div
            className={`pt-2 border-t border-[#E2E8F0] justify-end ${
              useStreamlinedMobileChrome ? "hidden lg:flex" : "flex"
            }`}
          >
            <button
              type="button"
              data-testid="im-next-to-axios-btn"
              onClick={() => {
                onClearActionAlert();
                onChangeEditorTab("axios_brief", "next");
                setExpectedEmptyStepNotice(!hasExpectedData);
              }}
              className="min-h-[48px] px-5 py-2.5 rounded-md bg-white hover:bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] text-base font-bold transition cursor-pointer"
            >
              다음 단계 (3단계 핵심장점) →
            </button>
          </div>
        </EditorSectionCard>
      </div>

      {/* ── TAB 3 PANEL: 3단계 핵심 장점·중개의견 ── */}
      <div
        data-testid="im-tab-panel-axios-brief"
        className={activeEditorTab === "axios_brief" ? "space-y-4 block" : "hidden"}
      >
        <EditorSectionCard
          title={
            <span className="inline-flex flex-wrap items-center gap-2">
              <span
                tabIndex={-1}
                data-editor-step-heading="true"
                data-testid="im-step-heading-axios_brief"
                className="focus:outline-none"
              >
                핵심 장점 3가지 · 담당 중개사 안내
              </span>
              {!allAxiosHighlightsEmpty && (
                <span className="text-sm font-bold px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[#1E3A8A]">
                  딜카드 장점 반영됨
                </span>
              )}
            </span>
          }
          headerAction={
            <div className="flex flex-wrap items-center gap-1.5">
              {activeEditorTab === "axios_brief" && selectedItemActionsNode}
              <GenerativeActionButton
                variant="secondary"
                testId="im-axios-ai-recluster-btn"
                busy={isAiPointsBusy}
                busyLabel={TERMS.aiWriting}
                onClick={onReclusterImAxios}
              >
                {TERMS.aiWriteButton}
              </GenerativeActionButton>
            </div>
          }
          bodyClassName="p-4 space-y-3.5"
        >
          {expectedEmptyStepNotice && !hasExpectedData && (
            <div
              data-testid="im-expected-empty-step-notice"
              role="status"
              className="rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm font-semibold text-[#1E3A8A]"
            >
              <span>✓ 현행 임대차 기준으로 3단계 핵심장점으로 이동했습니다.</span>
              <button
                type="button"
                data-testid="im-expected-empty-step-notice-dismiss"
                aria-label="안내 닫기"
                onClick={() => setExpectedEmptyStepNotice(false)}
                className="min-h-[44px] min-w-[44px] -my-1.5 -mr-1.5 inline-flex items-center justify-center rounded-md text-[#1D4ED8] hover:bg-blue-100 text-base font-bold cursor-pointer shrink-0 transition-colors"
              >
                ×
              </button>
            </div>
          )}

          {allAxiosHighlightsEmpty && (
            <FieldGroupWell testId="im-axios-empty-ai-banner">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-bold text-[#1D1D1F] leading-snug">
                  입력된 건물·수익률 정보로 핵심 장점 3가지를 바로 채울 수 있습니다
                </p>
                <GenerativeActionButton
                  testId="im-axios-empty-ai-btn"
                  busy={isAiPointsBusy}
                  busyLabel={TERMS.aiWriting}
                  size="lg"
                  onClick={onReclusterImAxios}
                >
                  건물·수익률 정보로 장점 3가지 자동 작성
                </GenerativeActionButton>
              </div>
            </FieldGroupWell>
          )}

          <div className="space-y-3">
            {axiosHighlights.map((item, idx) => {
              const cardKey = item.id || `hl-${idx}-${item.tone}`;
              const style = postitStyles[item.tone] || postitStyles.amber;
              const staleRes = highlightStaleResults[idx] || {
                hasStale: false,
                isAcknowledged: false,
                unresolvedStale: false,
                staleTokens: [],
                signature: "",
                items: [],
              };
              const showStaleWarning = staleRes.unresolvedStale;
              const showPostureMismatch = idx === 1 && postureMismatchWarning;
              const localStack = localRevertStackByCardKey[cardKey] || [];
              const hasAnyRevert = Boolean(canRevertHighlight?.(idx)) || localStack.length > 0;
              const applyWithHistory = (nextCard: ImAxiosHighlight) => {
                const stamped: ImAxiosHighlight = {
                  ...nextCard,
                  id: item.id || cardKey,
                };
                if (onApplyHighlightFix) {
                  onApplyHighlightFix(idx, stamped);
                } else {
                  setLocalRevertStackByCardKey((prev) => ({
                    ...prev,
                    [cardKey]: [...(prev[cardKey] || []), { ...item }],
                  }));
                  const next = axiosHighlights.map((h, i) => (i === idx ? stamped : h));
                  onChangeAxiosHighlights(next);
                }
              };
              const handleRevertCard = () => {
                if (canRevertHighlight?.(idx) && onRevertSingleHighlight) {
                  onRevertSingleHighlight(idx);
                  return;
                }
                if (localStack.length === 0) return;
                const prevCard = localStack[localStack.length - 1];
                setLocalRevertStackByCardKey((prev) => ({
                  ...prev,
                  [cardKey]: localStack.slice(0, -1),
                }));
                const next = axiosHighlights.map((h, i) => (i === idx ? prevCard : h));
                onChangeAxiosHighlights(next);
              };
              const handleSyncHeadlineFromBrief = () => {
                const firstSeg = extractBriefHeadlineClip(item.brief || "", 28);
                if (!firstSeg) return;
                const next = axiosHighlights.map((h, i) =>
                  i === idx ? { ...h, headline: firstSeg, staleAcknowledgement: undefined } : h
                );
                onChangeAxiosHighlights(next);
              };
              return (
                <div
                  key={cardKey}
                  data-testid={`im-axios-postit-${idx}`}
                  onFocusCapture={() => onNotifyEditorFocus(`im-unit-highlight-${idx}`)}
                  style={{ borderLeftColor: style.badgeText }}
                  className="rounded-lg border border-[#CBD5E1] border-l-[3px] bg-[#F8FAFC] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold px-2 py-0.5 rounded bg-[#E2E8F0] text-[#1D1D1F]">
                      {style.label}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onRegenerateSingleHighlight && (
                        <button
                          type="button"
                          data-testid={`im-axios-regen-card-${idx}`}
                          onClick={() => onRegenerateSingleHighlight(idx)}
                          className="min-h-[44px] px-2.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-bold text-[#1D4ED8] cursor-pointer"
                        >
                          이 카드만 다시 쓰기
                        </button>
                      )}
                      {hasAnyRevert && (
                        <button
                          type="button"
                          data-testid={`im-axios-revert-card-${idx}`}
                          onClick={handleRevertCard}
                          className="min-h-[44px] px-2.5 rounded-md border border-[#CBD5E1] bg-white hover:bg-slate-50 text-sm font-bold text-[#475569] cursor-pointer"
                        >
                          이전 문구로 되돌리기
                        </button>
                      )}
                      <span
                        data-testid={`im-axios-point-char-count-${idx}`}
                        className="text-sm font-semibold text-[#515154] tabular-nums"
                      >
                        {(item.brief || "").length}/300자
                      </span>
                    </div>
                  </div>

                  {showPostureMismatch && (
                    <div
                      data-testid="im-posture-mismatch-banner"
                      role="status"
                      className="rounded-md border border-blue-300 bg-blue-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[#1E3A8A]"
                    >
                      <span className="font-bold break-keep">
                        매물 유형이 변경되어 제목과 기존 문구가 다를 수 있습니다
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onDismissPostureMismatch && (
                          <button
                            type="button"
                            data-testid="im-posture-mismatch-keep-btn"
                            onClick={onDismissPostureMismatch}
                            className="min-h-[44px] px-3 rounded-md border border-blue-300 bg-white text-sm font-bold text-[#1E3A8A] hover:bg-blue-100 cursor-pointer"
                          >
                            유지
                          </button>
                        )}
                        {onRegenerateSingleHighlight && (
                          <button
                            type="button"
                            data-testid="im-posture-mismatch-rewrite-btn"
                            onClick={() => {
                              onRegenerateSingleHighlight(idx);
                              onDismissPostureMismatch?.();
                            }}
                            className="min-h-[44px] px-3 rounded-md bg-[#0F172A] hover:bg-[#1E293B] text-white text-sm font-bold cursor-pointer"
                          >
                            유형에 맞게 다시 쓰기
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {staleRes.isAcknowledged && item.staleAcknowledgement && (
                    <div
                      data-testid={`im-axios-historical-badge-${idx}`}
                      className="rounded-md border border-slate-300 bg-slate-100 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[#334155]"
                    >
                      <span className="font-bold break-keep">
                        과거 기준 표시됨 · {item.staleAcknowledgement.basisLabel}
                      </span>
                      <button
                        type="button"
                        data-testid={`im-axios-clear-historical-${idx}`}
                        onClick={() => {
                          const next = axiosHighlights.map((h, i) =>
                            i === idx ? { ...h, staleAcknowledgement: undefined } : h
                          );
                          onChangeAxiosHighlights(next);
                        }}
                        className="min-h-[44px] px-2.5 rounded-md border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
                      >
                        현재 기준 재검토
                      </button>
                    </div>
                  )}

                  {showStaleWarning && (
                    <div
                      data-testid={`im-axios-stale-warning-${idx}`}
                      role="alert"
                      className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2.5 space-y-2 text-sm text-amber-950"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold break-keep">
                          정정 전 수치({staleRes.staleTokens.join(", ")})가 포함되어 있습니다 · 문장 확인
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`im-axios-refine-stale-${idx}`}
                            onClick={() => {
                              const updated = refineHighlightTextWithLiveFacts(item, liveNumericFacts);
                              applyWithHistory(updated);
                            }}
                            className="min-h-[44px] px-3 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-sm font-bold cursor-pointer"
                          >
                            이 카드만 새 수치로 다듬기
                          </button>
                          <button
                            type="button"
                            data-testid={`im-axios-mark-historical-${idx}`}
                            onClick={() => {
                              setHistoricalBasisErrorCardKey(null);
                              setHistoricalPromptOpenCardKey((prev) =>
                                prev === cardKey ? null : cardKey
                              );
                            }}
                            className="min-h-[44px] px-3 rounded-md border border-amber-400 bg-white text-amber-950 hover:bg-amber-100 text-sm font-bold cursor-pointer"
                          >
                            과거 기준으로 표시
                          </button>
                        </div>
                      </div>

                      {staleRes.items.length > 0 && (
                        <div className="space-y-1 pt-1 border-t border-amber-200">
                          {staleRes.items.map((stItem, itemIdx) => (
                            <div
                              key={stItem.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded bg-white/80 px-2.5 py-1.5 border border-amber-200"
                            >
                              <span className="font-semibold text-amber-950 break-keep">
                                {stItem.targetLabel}:{" "}
                                <span className="line-through text-[#991B1B]">{stItem.token}</span>{" "}
                                → <strong className="text-[#047857]">{stItem.expectedDisplay}</strong>
                              </span>
                              <button
                                type="button"
                                data-testid={`im-axios-apply-item-${idx}-${itemIdx}`}
                                onClick={() => {
                                  const nextCard = applySingleStaleHighlightItem(item, stItem);
                                  applyWithHistory(nextCard);
                                }}
                                className="min-h-[44px] px-2.5 rounded-md border border-amber-400 bg-white hover:bg-amber-100 text-sm font-bold text-amber-950 cursor-pointer shrink-0"
                              >
                                {stItem.expectedDisplay} 적용
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {historicalPromptOpenCardKey === cardKey && (
                        <div
                          data-testid={`im-axios-historical-form-${idx}`}
                          className="rounded-md border border-amber-300 bg-white p-2.5 space-y-2"
                        >
                          <label
                            htmlFor={`im-axios-historical-basis-input-${idx}`}
                            className="block text-sm font-bold text-[#0F172A]"
                          >
                            기준 시점 또는 산식 라벨 (예: 2026.11 종전 임대차 기준)
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              id={`im-axios-historical-basis-input-${idx}`}
                              type="text"
                              data-testid={`im-axios-historical-basis-input-${idx}`}
                              value={historicalDraftByCardKey[cardKey] || ""}
                              onChange={(e) => {
                                setHistoricalDraftByCardKey((prev) => ({
                                  ...prev,
                                  [cardKey]: e.target.value,
                                }));
                                if (historicalBasisErrorCardKey === cardKey) {
                                  setHistoricalBasisErrorCardKey(null);
                                }
                              }}
                              placeholder="예: 2026.11 이전 공개본 기준"
                              className="min-w-[200px] flex-1 min-h-[44px] px-3 rounded-md border border-[#64748B] text-sm font-semibold text-[#0F172A]"
                            />
                            <button
                              type="button"
                              data-testid={`im-axios-historical-confirm-${idx}`}
                              onClick={() => {
                                const basis = (historicalDraftByCardKey[cardKey] || "").trim();
                                if (!basis) {
                                  setHistoricalBasisErrorCardKey(cardKey);
                                  return;
                                }
                                const next = axiosHighlights.map((h, i) =>
                                  i === idx
                                    ? {
                                        ...h,
                                        id: h.id || cardKey,
                                        staleAcknowledgement: {
                                          factRevision: liveNumericFacts.factRevision || "",
                                          basisLabel: basis,
                                          acknowledgedAt: new Date().toISOString(),
                                          signature: staleRes.signature,
                                        },
                                      }
                                    : h
                                );
                                onChangeAxiosHighlights(next);
                                setHistoricalPromptOpenCardKey(null);
                                setHistoricalBasisErrorCardKey(null);
                              }}
                              className="min-h-[44px] px-3 rounded-md bg-[#1E293B] hover:bg-slate-900 text-white text-sm font-bold cursor-pointer"
                            >
                              기준 확정
                            </button>
                          </div>
                          {historicalBasisErrorCardKey === cardKey && (
                            <p role="alert" className="text-sm font-bold text-[#991B1B]">
                              기준 시점이나 산식 라벨을 입력해 주세요.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor={`im-axios-point-title-${idx}`}
                      className={WORKBENCH_V4.fieldLabel}
                    >
                      요약 소제목
                    </label>
                    <input
                      id={`im-axios-point-title-${idx}`}
                      type="text"
                      maxLength={60}
                      data-testid={`im-axios-point-title-${idx}`}
                      data-v4-input="true"
                      value={item.headline}
                      onChange={(e) => {
                        const next = axiosHighlights.map((h, i) =>
                          i === idx
                            ? { ...h, headline: e.target.value, staleAcknowledgement: undefined }
                            : h
                        );
                        onChangeAxiosHighlights(next);
                      }}
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                      placeholder="예: 홍대입구역 도보 4분 역세권 코너"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`im-axios-point-brief-${idx}`}
                      className={WORKBENCH_V4.fieldLabel}
                    >
                      상세 설명
                    </label>
                    <textarea
                      id={`im-axios-point-brief-${idx}`}
                      rows={2}
                      maxLength={300}
                      data-testid={`im-axios-point-brief-${idx}`}
                      data-v4-input="true"
                      value={item.brief}
                      onChange={(e) => {
                        const next = axiosHighlights.map((h, i) =>
                          i === idx
                            ? {
                                ...h,
                                brief: e.target.value.slice(0, 300),
                                staleAcknowledgement: undefined,
                              }
                            : h
                        );
                        onChangeAxiosHighlights(next);
                      }}
                      className={`w-full ${WORKBENCH_V4.textareaWell}`}
                      placeholder="매수자가 주목할 핵심 근거를 간결하게 적어 주세요"
                    />
                    {item.brief?.trim() && (
                      <div className="flex justify-end pt-0.5">
                        <button
                          type="button"
                          onClick={handleSyncHeadlineFromBrief}
                          className="min-h-[44px] inline-flex items-center px-2.5 rounded-md text-sm font-bold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                        >
                          <RotateCw className="h-3.5 w-3.5 mr-1.5 shrink-0" aria-hidden="true" />
                          <span>본문 요약으로 소제목 맞춤</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <FieldGroupWell className="space-y-3">
            <button
              type="button"
              data-testid="im-broker-handover-toggle"
              aria-expanded={isBrokerSectionOpen}
              onClick={() => {
                onMarkBrokerSectionTouched();
                onToggleBrokerSection();
              }}
              className="min-h-[48px] w-full px-3.5 py-2.5 rounded-md bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] text-left text-sm font-bold text-[#1D1D1F] flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span>
                {isBrokerSectionOpen
                  ? "담당 중개사 · 명도 조건 접기 ▴"
                  : brokerName.trim() || brokerPhone.trim()
                  ? `담당 중개사 · 명도 조건 (${brokerName.trim() || "입력됨"}) · 수정 ▾`
                  : "담당 중개사 · 명도 조건 입력 ▾"}
              </span>
              {!isBrokerSectionOpen &&
                (brokerageName.trim() || brokerPhone.trim()) && (
                  <span className="text-sm font-semibold text-[#515154] truncate">
                    {[brokerageName.trim(), brokerPhone.trim()]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
            </button>

            <div
              data-testid="im-broker-handover-panel"
              onFocusCapture={() => {
                onMarkBrokerSectionTouched();
                onNotifyEditorFocus("im-unit-broker");
              }}
              className={isBrokerSectionOpen ? "space-y-3 pt-1" : "hidden"}
            >
              <div>
                <label
                  htmlFor="im-handover-note-input"
                  className={`${WORKBENCH_V4.fieldLabel} mb-1`}
                >
                  명도 및 인도 조건
                </label>
                <textarea
                  id="im-handover-note-input"
                  rows={2}
                  data-testid="im-handover-note-input"
                  data-v4-input="true"
                  value={handoverNote}
                  onChange={(e) => onChangeHandoverNote(e.target.value)}
                  placeholder="예: 현 임대차 승계 또는 잔금 시 명도 협의 가능"
                  className={`w-full ${WORKBENCH_V4.textareaWell}`}
                />
              </div>

              <div
                className="bg-white rounded-md border border-[#CBD5E1] p-3.5 space-y-3"
                data-testid="im-broker-info-card"
              >
                <div className="font-bold text-sm text-[#1D1D1F]">
                  담당 공인중개사 정보
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="im-brokerage-name-input"
                      className={`${WORKBENCH_V4.fieldLabel} mb-1`}
                    >
                      중개법인 / 사무소명
                    </label>
                    <input
                      id="im-brokerage-name-input"
                      type="text"
                      data-testid="im-brokerage-name-input"
                      data-v4-input="true"
                      value={brokerageName}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => onChangeBrokerageName(e.target.value)}
                      placeholder="예: 크리딜 부동산중개법인"
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="im-broker-name-input"
                      className={`${WORKBENCH_V4.fieldLabel} mb-1`}
                    >
                      담당 공인중개사 성명
                    </label>
                    <input
                      id="im-broker-name-input"
                      type="text"
                      data-testid="im-broker-name-input"
                      data-v4-input="true"
                      value={brokerName}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => onChangeBrokerName(e.target.value)}
                      placeholder="예: 김크리 대표공인중개사"
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="im-broker-phone-input"
                      className={`${WORKBENCH_V4.fieldLabel} mb-1`}
                    >
                      문의 연락처
                    </label>
                    <input
                      id="im-broker-phone-input"
                      type="tel"
                      data-testid="im-broker-phone-input"
                      data-v4-input="true"
                      value={brokerPhone}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) =>
                        onChangeBrokerPhone(formatPhoneHyphen(e.target.value))
                      }
                      placeholder="예: 010-2345-6789"
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </div>
                </div>
              </div>
            </div>
          </FieldGroupWell>

          {onChangePrivateBrokerMemo && (
            <div
              data-testid="im-private-broker-memo-card"
              className="rounded-lg border border-[#F59E0B] bg-[#FFFBEB] px-3.5 py-2.5 space-y-2"
            >
              <button
                type="button"
                data-testid="im-private-broker-memo-toggle"
                aria-expanded={isPrivateMemoOpen}
                onClick={() => setIsPrivateMemoOpen((p) => !p)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left cursor-pointer"
              >
                <span className="text-sm font-bold text-[#92400E]">
                  비공개 메모{" "}
                  <span className="font-semibold text-[#B45309]">
                    (공개 제외)
                  </span>
                </span>
                <span className="text-sm font-semibold text-[#92400E] shrink-0">
                  {isPrivateMemoOpen ? "접기 ▴" : "기록하기 ▾"}
                </span>
              </button>
              {isPrivateMemoOpen && (
                <div className="space-y-2.5 pt-2 border-t border-[#FDE68A]">
                  <div>
                    <label
                      htmlFor="im-private-memo-sell-reason"
                      className={`${WORKBENCH_V4.fieldLabel} mb-1 text-[#78350F]`}
                    >
                      매도 사유 (미팅용 내부 참고)
                    </label>
                    <input
                      id="im-private-memo-sell-reason"
                      data-testid="im-private-memo-sell-reason"
                      type="text"
                      value={privateBrokerMemo?.sell_reason ?? ""}
                      onChange={(e) =>
                        onChangePrivateBrokerMemo({
                          ...(privateBrokerMemo || {}),
                          sell_reason: e.target.value,
                        })
                      }
                      placeholder="예: 법인 사옥 이전 자금 마련 · 매도인 비공개 요청"
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="im-private-memo-price-flex"
                      className={`${WORKBENCH_V4.fieldLabel} mb-1 text-[#78350F]`}
                    >
                      가격 조정 여지 (구두 네고 가이드)
                    </label>
                    <input
                      id="im-private-memo-price-flex"
                      data-testid="im-private-memo-price-flex"
                      type="text"
                      value={privateBrokerMemo?.price_flexibility ?? ""}
                      onChange={(e) =>
                        onChangePrivateBrokerMemo({
                          ...(privateBrokerMemo || {}),
                          price_flexibility: e.target.value,
                        })
                      }
                      placeholder="예: 빠른 잔금 조건 시 약 2~3% 협의 의향"
                      className={`w-full ${WORKBENCH_V4.inputWell}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="im-private-memo-internal-note"
                      className={`${WORKBENCH_V4.fieldLabel} mb-1 text-[#78350F]`}
                    >
                      내부 비공개 메모
                    </label>
                    <textarea
                      id="im-private-memo-internal-note"
                      data-testid="im-private-memo-internal-note"
                      rows={2}
                      value={privateBrokerMemo?.internal_note ?? ""}
                      onChange={(e) =>
                        onChangePrivateBrokerMemo({
                          ...(privateBrokerMemo || {}),
                          internal_note: e.target.value,
                        })
                      }
                      placeholder="예: 매도인 직통 연락 시각, 미팅 전 확인 사항 (외부 반출 차단됨)"
                      className={`w-full ${WORKBENCH_V4.textareaWell}`}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {onChangeLocationGrades && (
            <div
              data-testid="im-location-signal-panel"
              className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="im-location-signal-toggle-btn"
                  aria-expanded={isLocationSignalOpen}
                  onClick={() => setIsLocationSignalOpen((prev) => !prev)}
                  className="flex min-h-[44px] flex-1 items-center justify-between gap-2 text-left py-1 cursor-pointer"
                >
                  <span className="text-sm font-bold text-[#1E293B]">
                    입지·상권 점수 직접 고치기{" "}
                    <span className="font-medium text-[#64748B]">
                      (
                      {Object.keys(locationGrades).length > 0
                        ? `${Object.keys(locationGrades).length}개 직접 지정됨`
                        : "지금은 자동 계산값"}
                      )
                    </span>
                  </span>
                  <span className="text-sm font-bold text-[#475569]">
                    {isLocationSignalOpen ? "접기 ▴" : "펼치기 ▾"}
                  </span>
                </button>
                {Object.keys(locationGrades).length > 0 && (
                  <button
                    type="button"
                    data-testid="im-location-signal-reset-btn"
                    onClick={() => onChangeLocationGrades({})}
                    className="min-h-[44px] px-2.5 py-1 rounded-md border border-[#CBD5E1] bg-white text-sm font-bold text-[#334155] hover:bg-slate-100 cursor-pointer"
                  >
                    자동 초기화
                  </button>
                )}
              </div>
              {isLocationSignalOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-[#E2E8F0]">
                  {LOCATION_SIGNAL_AXES.map((ax) => {
                    const currentVal = locationGrades[ax.key];
                    return (
                      <div
                        key={ax.key}
                        data-testid={`im-location-signal-axis-${ax.key}`}
                        className="rounded-md border border-[#E2E8F0] bg-white p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-sm font-extrabold text-[#1E293B]">
                            {ax.label}
                          </span>
                          <span className="text-sm font-semibold text-[#64748B]">
                            {currentVal ? `${currentVal} 지정됨` : "자동"}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            data-testid={`im-location-signal-btn-${ax.key}-auto`}
                            aria-pressed={!currentVal}
                            onClick={() => {
                              const next = { ...locationGrades };
                              delete next[ax.key];
                              onChangeLocationGrades(next);
                            }}
                            className={`min-h-[44px] px-2.5 py-1.5 rounded text-sm font-bold border transition cursor-pointer ${
                              !currentVal
                                ? "bg-[#1E293B] text-white border-[#1E293B]"
                                : "bg-slate-50 text-[#475569] border-[#CBD5E1] hover:bg-slate-100"
                            }`}
                          >
                            자동
                          </button>
                          {LOCATION_SIGNAL_LEVELS.map((lvl) => {
                            const isSelected = currentVal === lvl;
                            const meta = LOCATION_SIGNAL_META[lvl];
                            return (
                              <button
                                key={lvl}
                                type="button"
                                data-testid={`im-location-signal-btn-${ax.key}-${lvl}`}
                                aria-pressed={isSelected}
                                onClick={() =>
                                  onChangeLocationGrades({
                                    ...locationGrades,
                                    [ax.key]: lvl,
                                  })
                                }
                                style={
                                  isSelected
                                    ? {
                                        backgroundColor: meta.pillBg,
                                        color: meta.pillText,
                                        borderColor: meta.pillBg,
                                      }
                                    : undefined
                                }
                                className={`min-h-[44px] px-2.5 py-1.5 rounded text-sm font-bold border transition cursor-pointer ${
                                  isSelected
                                    ? ""
                                    : "bg-white text-[#1E293B] border-[#CBD5E1] hover:bg-slate-50"
                                }`}
                              >
                                {lvl}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div
            className={`pt-2 border-t border-[#E2E8F0] justify-end ${
              useStreamlinedMobileChrome ? "hidden lg:flex" : "flex"
            }`}
          >
            <button
              type="button"
              data-testid="im-next-to-media-btn"
              onClick={() => {
                onClearActionAlert();
                onChangeEditorTab("media_publish", "next");
              }}
              className="min-h-[48px] px-5 py-2.5 rounded-md bg-[#1E293B] hover:bg-[#1D1D1F] text-white text-base font-bold transition cursor-pointer"
            >
              다음 단계 (4단계 사진 넣고 완성) →
            </button>
          </div>
        </EditorSectionCard>
      </div>

      {/* ── TAB 4 PANEL: ④ 사진·지적도·발행 ── */}
      <div
        data-testid="im-tab-panel-media-publish"
        className={activeEditorTab === "media_publish" ? "space-y-4 block pb-8 md:pb-0" : "hidden"}
      >
        <EditorSectionCard
          title={
            <span
              tabIndex={-1}
              data-editor-step-heading="true"
              data-testid="im-step-heading-media_publish"
              className="focus:outline-none"
            >
              건물 사진 넣고 완성하기
            </span>
          }
          headerAction={activeEditorTab === "media_publish" ? selectedItemActionsNode : undefined}
          bodyClassName="p-3 sm:p-4 space-y-3"
        >
          {/* ONE crisp cool-slate dropzone box with primary photo add button at the VERY TOP before guidance */}
          <div
            data-testid="im-photo-dropzone"
            onFocusCapture={() => onNotifyEditorFocus("im-unit-photos")}
            onPaste={(e) => {
              const clipboardFiles: File[] = [];
              const items = Array.from(e.clipboardData?.items || []);
              items.forEach((it, idx) => {
                if (it.kind === "file" && it.type.startsWith("image/")) {
                  const blob = it.getAsFile();
                  if (blob) {
                    clipboardFiles.push(
                      new File([blob], `roadview_${Date.now()}_${idx}.png`, {
                        type: blob.type || "image/png",
                      })
                    );
                  }
                }
              });
              if (clipboardFiles.length === 0 && e.clipboardData?.files?.length) {
                Array.from(e.clipboardData.files).forEach((f, idx) => {
                  if (f.type.startsWith("image/")) {
                    clipboardFiles.push(
                      new File([f], `roadview_${Date.now()}_${idx}.png`, {
                        type: f.type || "image/png",
                      })
                    );
                  }
                });
              }
              if (clipboardFiles.length > 0) {
                e.preventDefault();
                onFilesSelected(clipboardFiles, "exterior");
                setPasteNotice(`로드뷰/외부 사진 ${clipboardFiles.length}장을 붙여넣었습니다.`);
                setTimeout(() => setPasteNotice(null), 4000);
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isDraggingPhotos) onSetDraggingPhotos(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSetDraggingPhotos(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSetDraggingPhotos(false);
              const droppedFiles = Array.from(e.dataTransfer?.files || []).filter(
                (f) =>
                  f.type.startsWith("image/") ||
                  /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)
              );
              if (droppedFiles.length > 0) {
                onFilesSelected(droppedFiles);
              }
            }}
            data-compressing={isCompressingPhotos ? "true" : "false"}
            className={`p-3 sm:p-4 rounded-lg border border-dashed space-y-2.5 transition-colors ${
              isDraggingPhotos
                ? "bg-blue-50 border-[#1D4ED8]"
                : "bg-[#F8FAFC] border-[#64748B]"
            }`}
          >
            <div className="space-y-2.5 min-w-0">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.heic,.heif,image/heic,image/heif"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) {
                    onFilesSelected(files);
                  }
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                data-testid="im-photo-select-btn"
                aria-label="사진 선택 (+ 사진 추가)"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[53px] px-4 py-2.5 rounded-[10px] border-2 border-[#1D4ED8] bg-white hover:bg-blue-50 text-[#1D4ED8] text-base font-bold shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              >
                + 사진 추가
              </button>

              {showMobileCameraCapture && (
                <>
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    data-testid="im-photo-camera-input"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        onFilesSelected(files);
                      }
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    data-testid="im-photo-camera-btn"
                    onClick={() => cameraInputRef.current?.click()}
                    className="w-full min-h-[48px] px-4 py-2 rounded-[10px] border border-[#64748B] bg-white hover:bg-slate-50 text-[#0F172A] text-sm font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    사진 찍기
                  </button>
                </>
              )}

              <div className="space-y-0.5 min-w-0 pt-0.5">
                <p className="hidden sm:block text-sm font-bold text-[#1D1D1F] break-keep">
                  사진을 끌어다 놓거나 붙여넣으세요 (Ctrl+V)
                </p>
                <p className="text-sm font-medium text-[#515154] break-keep">
                  0장일 때는 위성·지적 위치도가 자동 삽입됩니다
                </p>
              </div>
            </div>

            {pasteNotice && (
              <div
                data-testid="im-photo-paste-notice"
                className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm font-bold text-emerald-900"
              >
                ✓ {pasteNotice}
              </div>
            )}

            <details
              data-testid="im-photo-category-upload-disclosure"
              className="pt-1.5 border-t border-[#CBD5E1]/70 text-left"
            >
              <summary className="min-h-[44px] flex items-center justify-between cursor-pointer text-sm font-semibold text-[#515154] select-none">
                <span>유형 지정 추가 (외부·내부 바로 올리기)</span>
                <span aria-hidden="true">▾</span>
              </summary>
              <div className="pt-2 flex flex-wrap items-center gap-2">
                <div
                  data-testid="im-photo-dropzone-exterior"
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragZoneOver !== "exterior") setDragZoneOver("exterior");
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragZoneOver((prev) => (prev === "exterior" ? null : prev));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragZoneOver(null);
                    const droppedFiles = Array.from(e.dataTransfer?.files || []).filter(
                      (f) =>
                        f.type.startsWith("image/") ||
                        /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)
                    );
                    if (droppedFiles.length > 0) {
                      onFilesSelected(droppedFiles, "exterior");
                    }
                  }}
                  className={`rounded-md transition-colors ${
                    dragZoneOver === "exterior" ? "ring-2 ring-[#1D4ED8] bg-blue-50" : ""
                  }`}
                >
                  <input
                    ref={exteriorFileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.heic,.heif,image/heic,image/heif"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        onFilesSelected(files, "exterior");
                      }
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    data-testid="im-photo-select-exterior-btn"
                    onClick={() => exteriorFileInputRef.current?.click()}
                    className={WORKBENCH_V4.tier3Utility}
                  >
                    {dragZoneOver === "exterior"
                      ? "놓으면 외부 사진으로 추가"
                      : "+ 외부·전경 (1번=대표)"}
                  </button>
                </div>

                <div
                  data-testid="im-photo-dropzone-interior"
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dragZoneOver !== "interior") setDragZoneOver("interior");
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragZoneOver((prev) => (prev === "interior" ? null : prev));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragZoneOver(null);
                    const droppedFiles = Array.from(e.dataTransfer?.files || []).filter(
                      (f) =>
                        f.type.startsWith("image/") ||
                        /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name)
                    );
                    if (droppedFiles.length > 0) {
                      onFilesSelected(droppedFiles, "interior");
                    }
                  }}
                  className={`rounded-md transition-colors ${
                    dragZoneOver === "interior" ? "ring-2 ring-[#1D4ED8] bg-blue-50" : ""
                  }`}
                >
                  <input
                    ref={interiorFileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.heic,.heif,image/heic,image/heif"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        onFilesSelected(files, "interior");
                      }
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    data-testid="im-photo-select-interior-btn"
                    onClick={() => interiorFileInputRef.current?.click()}
                    className={WORKBENCH_V4.tier3Utility}
                  >
                    {dragZoneOver === "interior"
                      ? "놓으면 내부 사진으로 추가"
                      : "+ 내부·층별 사진"}
                  </button>
                </div>
              </div>
            </details>
          </div>

          {photoDuplicateNotice && (
            <div
              data-testid="im-photo-duplicate-notice"
              role="status"
              className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-bold text-[#1E3A8A] flex items-center justify-between gap-2"
            >
              <span>{photoDuplicateNotice}</span>
              {onDismissPhotoDuplicateNotice && (
                <button
                  type="button"
                  onClick={onDismissPhotoDuplicateNotice}
                  className="min-h-[44px] px-2 text-sm font-bold text-[#1D4ED8] hover:underline shrink-0 cursor-pointer"
                >
                  닫기
                </button>
              )}
            </div>
          )}

          {lastDeletedPhotoUndo && onUndoDeletePhoto && (
            <div
              data-testid="im-photo-undo-delete-banner"
              role="status"
              className="rounded-lg border border-slate-300 bg-[#F8FAFC] px-3 py-2 text-sm font-bold text-[#0F172A] flex items-center justify-between gap-2"
            >
              <span>사진을 삭제했어요</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="im-photo-undo-delete-btn"
                  onClick={onUndoDeletePhoto}
                  className="min-h-[44px] px-3 rounded-md border border-slate-400 bg-white text-[#0F172A] text-sm font-bold hover:bg-slate-50 cursor-pointer"
                >
                  되돌리기
                </button>
                {onDismissUndoDeletePhoto && (
                  <button
                    type="button"
                    onClick={onDismissUndoDeletePhoto}
                    className="min-h-[44px] px-2 text-sm font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                  >
                    닫기
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Photo gallery moved OUTSIDE the dashed dropzone */}
          {(photoEntries.length > 0 || photoNames.length > 0) && (() => {
            const resolvedPhotos: ImPhotoEntry[] =
              photoEntries.length > 0
                ? photoEntries
                : photoNames.map(
                    (n, idx): ImPhotoEntry => ({
                      id: `legacy-${idx}-${n}`,
                      name: n,
                      url: resolveKnownTestAssetUrl(n),
                      category: idx === 0 ? "exterior" : "interior",
                    })
                  );
            const isUnclassifiedEntry = (p: ImPhotoEntry) => {
              const c = String(p.category || "").toLowerCase().trim();
              return c === "general" || c === "unclassified" || c === "";
            };
            const isExteriorEntry = (p: ImPhotoEntry) => {
              const c = String(p.category || "").toLowerCase().trim();
              return c === "exterior" || c === "surrounding";
            };
            const explicitCoverIdx = resolvedPhotos.findIndex((p) => p.isCover === true);
            const coverIdx = explicitCoverIdx >= 0 ? explicitCoverIdx : 0;

            const firstTwelve = resolvedPhotos.slice(0, 12);
            const extCount12 = firstTwelve.filter(
              (p) => !isUnclassifiedEntry(p) && isExteriorEntry(p),
            ).length;
            const nonExtCount12 = firstTwelve.length - extCount12;
            const pptSlideCount = extCount12 >= 2 && nonExtCount12 >= 2 ? 2 : 1;

            const totalGeneralCount = resolvedPhotos.filter((p) =>
              isUnclassifiedEntry(p),
            ).length;
            const totalExtCount = resolvedPhotos.filter(
              (p) => !isUnclassifiedEntry(p) && isExteriorEntry(p),
            ).length;
            const totalIntCount = resolvedPhotos.length - totalExtCount - totalGeneralCount;
            const mobilePreviewShown = Math.min(4, resolvedPhotos.length);
            const mobileOverflowCount = Math.max(0, resolvedPhotos.length - 4);
            const pptxExcludedCount = Math.max(0, resolvedPhotos.length - 12);
            const failedPhotosCount = resolvedPhotos.filter(
              (p) => p.syncStatus === "failed_budget" || p.syncStatus === "failed_upload"
            ).length;

            return (
              <FieldGroupWell className="space-y-3">
                {failedPhotosCount > 0 && (
                  <div
                    data-testid="im-photo-sync-warning-banner"
                    role="alert"
                    className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-extrabold text-[#991B1B]"
                  >
                    원고 저장됨 · 사진 {failedPhotosCount}장 미저장 ({resolvedPhotos.length}장 중{" "}
                    {failedPhotosCount}장을 저장하지 못했습니다. 재시도 또는 제외 필요)
                  </div>
                )}

                <div
                  data-testid="im-photo-slide-allocation-banner"
                  className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-[#1D1D1F]"
                >
                  <span>
                    총 {resolvedPhotos.length}장 (외부 {totalExtCount} · 내부 {totalIntCount}
                    {totalGeneralCount > 0 ? ` · 미분류 ${totalGeneralCount}` : ""} · PPT {pptSlideCount}면)
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#475569]">
                    <span>
                      총 {resolvedPhotos.length}장 중 {mobilePreviewShown}장 미리보기
                      {mobileOverflowCount > 0
                        ? ` (미리보기 ${mobilePreviewShown}장 · +${mobileOverflowCount}장)`
                        : ""}
                    </span>
                    <span>·</span>
                    <span className={pptxExcludedCount > 0 ? "text-amber-900 font-bold" : ""}>
                      {pptxExcludedCount > 0
                        ? `PPTX 앞 12장 반영 · 제외 ${pptxExcludedCount}장`
                        : `PPTX ${resolvedPhotos.length}장 반영`}
                    </span>
                  </div>
                </div>

                <div ref={photoListContainerRef} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {resolvedPhotos.map((entry, idx, arr) => {
                    const name = entry.name;
                    const thumbSrc = resolveRenderablePhotoSrc(entry);
                    const isGeneral = isUnclassifiedEntry(entry);
                    const isExt = !isGeneral && isExteriorEntry(entry);
                    const isCover = idx === coverIdx;
                    const defaultCap = isGeneral
                      ? "미분류 사진"
                      : isExt
                      ? isCover
                        ? "전면 외관(대표)"
                        : `외관 전경 ${idx + 1}`
                      : `내부 공간 ${idx + 1}`;
                    const captionChips = isExt
                      ? [
                          "전면 외관(대표)",
                          "코너·측면 외관",
                          "주출입구",
                          "접면 도로·상권",
                          "주차장 외관",
                          "옥상·루프탑",
                        ]
                      : [
                          "1층 로비·출입구",
                          "승강기 홀",
                          "기준층 내부",
                          "1층 매장 내부",
                          "지층 매장 내부",
                          "공용부·화장실",
                        ];
                    const cardKey = entry.id || `${name}-${idx}`;
                    const isCardExpanded = expandedPhotoKey === cardKey;
                    const datalistId = `im-photo-cap-list-${idx}`;
                    const isFailed =
                      entry.syncStatus === "failed_budget" || entry.syncStatus === "failed_upload";
                    const isUploading = entry.syncStatus === "uploading";
                    const isHeicPhoto = /\.(heic|heif)$/i.test(name.trim());
                    const syncBadgeLabel = isUploading
                      ? isHeicPhoto
                        ? "아이폰 사진 변환 중"
                        : "업로드 중"
                      : isFailed
                      ? "미저장"
                      : null;

                    return (
                      <div
                        key={cardKey}
                        data-testid={`im-photo-card-${idx}`}
                        draggable={Boolean(onReorderPhoto)}
                        onDragStart={() => setDragPhotoIdx(idx)}
                        onDragOver={(e) => {
                          if (dragPhotoIdx !== null) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          if (dragPhotoIdx !== null && dragPhotoIdx !== idx) {
                            e.preventDefault();
                            e.stopPropagation();
                            onReorderPhoto?.(dragPhotoIdx, idx);
                          }
                          setDragPhotoIdx(null);
                        }}
                        onDragEnd={() => setDragPhotoIdx(null)}
                        className={`p-2.5 rounded-md bg-white border space-y-2 transition ${
                          isFailed
                            ? "border-rose-300 bg-rose-50/30"
                            : dragPhotoIdx === idx
                            ? "border-[#1D4ED8] ring-2 ring-[#1D4ED8]/20 opacity-75"
                            : "border-[#CBD5E1]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            {thumbSrc && !brokenThumbMap[`${cardKey}::${thumbSrc}`] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumbSrc}
                                alt={entry.caption?.trim() || defaultCap}
                                onError={(e) => {
                                  const fallback = resolveKnownTestAssetUrl(name);
                                  const origin =
                                    typeof window !== "undefined"
                                      ? window.location.origin
                                      : "";
                                  if (
                                    fallback &&
                                    e.currentTarget.src !== fallback &&
                                    e.currentTarget.src !== origin + fallback
                                  ) {
                                    e.currentTarget.src = fallback;
                                  } else {
                                    setBrokenThumbMap((prev) => ({
                                      ...prev,
                                      [`${cardKey}::${thumbSrc}`]: true,
                                    }));
                                  }
                                }}
                                className="w-12 h-12 rounded object-cover border border-[#CBD5E1] shrink-0"
                              />
                            ) : isUploading ? (
                              <div
                                data-testid={`im-photo-fallback-${idx}`}
                                data-uploading="true"
                                aria-label={isHeicPhoto ? "아이폰 사진 변환 중" : "사진 업로드 중"}
                                className="w-12 h-12 rounded bg-blue-50 border border-blue-200 flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-[#1D4ED8] animate-pulse shrink-0"
                              >
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                <span>{isHeicPhoto ? "변환" : "대기"}</span>
                              </div>
                            ) : (
                              <div
                                data-testid={`im-photo-fallback-${idx}`}
                                className="w-12 h-12 rounded bg-[#F1F5F9] border border-[#CBD5E1] flex items-center justify-center text-sm font-bold text-[#515154] shrink-0"
                              >
                                사진
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1">
                                {isCover && (
                                  <span
                                    data-testid="im-photo-cover-badge"
                                    className="inline-block max-w-full truncate text-xs sm:text-sm font-extrabold px-2 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300"
                                  >
                                    표지로 사용 중
                                  </span>
                                )}
                                <span
                                  data-testid={`im-photo-category-badge-${idx}`}
                                  className={`inline-block text-sm font-bold px-2 py-0.5 rounded whitespace-nowrap ${
                                    isGeneral
                                      ? "bg-amber-50 text-[#92400E] border border-amber-200"
                                      : isExt
                                      ? "bg-blue-50 text-[#1D4ED8]"
                                      : "bg-[#F1F5F9] text-[#334155]"
                                  }`}
                                >
                                  {isGeneral ? "미분류" : isExt ? "외부·전경" : "내부·층별"}
                                </span>
                                {syncBadgeLabel && (
                                  <span
                                    data-testid={`im-photo-sync-badge-${idx}`}
                                    className={`inline-block text-sm font-bold px-2 py-0.5 rounded whitespace-nowrap ${
                                      isFailed
                                        ? "bg-rose-100 text-[#991B1B]"
                                        : isUploading
                                        ? "bg-slate-100 text-[#475569]"
                                        : "bg-emerald-50 text-[#047857]"
                                    }`}
                                  >
                                    {syncBadgeLabel}
                                  </span>
                                )}
                              </div>
                              <div className="text-sm font-bold text-[#1D1D1F] truncate">
                                {entry.caption?.trim() || "고객용 캡션 미입력"}
                              </div>
                              <div className="sr-only">파일명(비공개): {name}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid={`im-photo-edit-toggle-${idx}`}
                            aria-expanded={isCardExpanded}
                            onClick={() =>
                              setExpandedPhotoKey((prev) => (prev === cardKey ? null : cardKey))
                            }
                            className="min-h-[44px] px-3 rounded-md border border-[#CBD5E1] bg-white text-sm font-bold text-[#1D1D1F] hover:bg-[#F8FAFC] cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {isCardExpanded ? "접기" : "편집"}
                          </button>
                        </div>

                        {isFailed && (
                          <div className="rounded-md border border-rose-200 bg-white px-2.5 py-2 space-y-1.5">
                            <p className="text-sm font-semibold text-[#991B1B] break-keep">
                              {entry.syncError || "사진을 저장하지 못했습니다."}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onRetryPhotoAtIndex && (
                                <button
                                  type="button"
                                  data-testid={`im-photo-retry-${idx}`}
                                  onClick={() => onRetryPhotoAtIndex(entry, idx)}
                                  className="min-h-[44px] px-3 rounded-md bg-[#0F172A] text-white text-sm font-bold hover:bg-[#1E293B] cursor-pointer"
                                >
                                  재시도
                                </button>
                              )}
                              <button
                                type="button"
                                data-testid={`im-photo-exclude-${idx}`}
                                onClick={() =>
                                  onExcludePhotoAtIndex
                                    ? onExcludePhotoAtIndex(entry, idx)
                                    : onRemovePhotoAtIndex(entry, idx)
                                }
                                className="min-h-[44px] px-3 rounded-md border border-rose-300 bg-white text-[#991B1B] text-sm font-bold hover:bg-rose-50 cursor-pointer"
                              >
                                목록에서 제외
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#F1F5F9]">
                          <div className="flex items-center gap-1 min-w-0">
                            {onReorderPhoto && (
                              <>
                                <button
                                  type="button"
                                  data-testid={`im-photo-move-up-${idx}`}
                                  disabled={idx === 0}
                                  onClick={() => {
                                    setPendingPhotoFocus((prev) => ({
                                      nonce: (prev?.nonce ?? 0) + 1,
                                      cardKey,
                                      action: "up",
                                      fallbackIdx: Math.max(0, idx - 1),
                                    }));
                                    onReorderPhoto(idx, idx - 1);
                                  }}
                                  aria-label={`${idx + 1}번 사진 위로 이동`}
                                  className="min-h-[44px] px-2.5 rounded-md text-[13px] leading-none font-bold border border-[#CBD5E1] text-[#334155] disabled:opacity-30 hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  위로
                                </button>
                                <button
                                  type="button"
                                  data-testid={`im-photo-move-down-${idx}`}
                                  disabled={idx >= arr.length - 1}
                                  onClick={() => {
                                    setPendingPhotoFocus((prev) => ({
                                      nonce: (prev?.nonce ?? 0) + 1,
                                      cardKey,
                                      action: "down",
                                      fallbackIdx: Math.min(arr.length - 1, idx + 1),
                                    }));
                                    onReorderPhoto(idx, idx + 1);
                                  }}
                                  aria-label={`${idx + 1}번 사진 아래로 이동`}
                                  className="min-h-[44px] px-2.5 rounded-md text-[13px] leading-none font-bold border border-[#CBD5E1] text-[#334155] disabled:opacity-30 hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  아래로
                                </button>
                              </>
                            )}
                          </div>
                          <div className="ml-auto flex items-center gap-1.5 shrink-0">
                            {(onReorderPhoto || onSelectCoverPhoto) && !isCover && (
                              <button
                                type="button"
                                data-testid={`im-photo-make-hero-${idx}`}
                                onClick={() => {
                                  setPendingPhotoFocus((prev) => ({
                                    nonce: (prev?.nonce ?? 0) + 1,
                                    cardKey,
                                    action: "hero",
                                    fallbackIdx: 0,
                                  }));
                                  if (onSelectCoverPhoto) {
                                    onSelectCoverPhoto(idx);
                                  } else {
                                    onReorderPhoto?.(idx, 0);
                                  }
                                }}
                                className="min-h-[44px] inline-flex items-center px-2.5 rounded-md text-[13px] leading-none font-bold border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                ★ 표지 지정
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onRemovePhotoAtIndex(entry, idx)}
                              className="min-h-[44px] px-2.5 text-[13px] leading-none text-[#991B1B] font-bold hover:bg-rose-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                              aria-label={`${entry.caption?.trim() || defaultCap} 삭제`}
                            >
                              삭제
                            </button>
                          </div>
                        </div>

                        {isCardExpanded && (
                          <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
                            {onUpdatePhotoMeta && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  data-testid={`im-photo-set-ext-${idx}`}
                                  onClick={() =>
                                    onUpdatePhotoMeta(idx, { category: "exterior" })
                                  }
                                  className={`min-h-[44px] inline-flex items-center px-2.5 rounded-md text-sm font-bold border cursor-pointer ${
                                    isExt
                                      ? "bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]"
                                      : "bg-white border-[#CBD5E1] text-[#334155] hover:bg-slate-50"
                                  }`}
                                >
                                  외부·전경
                                </button>
                                <button
                                  type="button"
                                  data-testid={`im-photo-set-int-${idx}`}
                                  onClick={() =>
                                    onUpdatePhotoMeta(idx, { category: "interior" })
                                  }
                                  className={`min-h-[44px] inline-flex items-center px-2.5 rounded-md text-sm font-bold border cursor-pointer ${
                                    !isExt && !isGeneral
                                      ? "bg-slate-100 border-[#334155] text-[#0F172A]"
                                      : "bg-white border-[#CBD5E1] text-[#334155] hover:bg-slate-50"
                                  }`}
                                >
                                  내부·층별
                                </button>
                              </div>
                            )}
                            <input
                              type="text"
                              list={datalistId}
                              aria-label={`${entry.caption?.trim() || defaultCap} 캡션`}
                              data-testid={`im-photo-caption-input-${idx}`}
                              data-v4-input="true"
                              value={entry.caption ?? ""}
                              placeholder={`${defaultCap} (선택 또는 직접 입력)`}
                              onChange={(e) =>
                                onUpdatePhotoMeta?.(idx, { caption: e.target.value })
                              }
                              className="w-full min-h-[44px] px-3 py-1 rounded-md border border-[#64748B] bg-white text-sm font-semibold text-[#1D1D1F] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 focus:outline-none"
                            />
                            <datalist id={datalistId}>
                              {captionChips.map((chipText) => (
                                <option key={chipText} value={chipText} />
                              ))}
                            </datalist>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </FieldGroupWell>
            );
          })()}

          {/* 선택: 인근 실거래 비교 (2단계 호실 입력 흐름 방해 제거 → 4단계 최종 검토 직전으로 이동, Slide 6 #5) */}
          <div
            data-testid="im-comps-selector-section"
            onFocusCapture={() => onNotifyEditorFocus("im-unit-comps")}
            className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] overflow-hidden"
          >
            <button
              type="button"
              data-testid="im-comps-toggle-btn"
              aria-expanded={isCompsSectionOpen}
              onClick={() => setIsCompsSectionOpen((prev) => !prev)}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#F1F5F9] transition cursor-pointer"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[#1D1D1F]">
                  인근 실거래 비교 (선택)
                </span>
                <span className="text-sm font-semibold px-2 py-0.5 rounded bg-white border border-[#CBD5E1] text-[#334155]">
                  {compRows.length > 0
                    ? `${compRows.length}건 반영`
                    : "고르지 않으면 고객 화면에서 빠져요"}
                </span>
              </div>
              <span className="text-sm font-bold text-[#1D4ED8]">
                {isCompsSectionOpen ? "접기 ▴" : "실거래 선택 · 추가 ▾"}
              </span>
            </button>

            {isCompsSectionOpen && (
              <div className="p-3.5 border-t border-[#CBD5E1] bg-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-[#515154] font-medium break-keep">
                    비교 사례를 추가하면 IM에 매각 비교 면이 자동 포함됩니다.
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="im-fetch-nearby-comps-btn"
                      disabled={isLoadingNearbyComps}
                      onClick={async () => {
                        setIsLoadingNearbyComps(true);
                        setNearbyCompNotice(null);
                        try {
                          const qs = new URLSearchParams();
                          if (pnu) qs.set("pnu", pnu);
                          if (address.trim()) qs.set("address", address.trim());
                          const res = await fetch(
                            `/api/broker/im-lite/nearby-comps?${qs.toString()}`
                          );
                          const data = await res.json().catch(() => null);
                          if (res.ok && Array.isArray(data?.items)) {
                            setNearbyCompCandidates(data.items);
                            if (data.items.length === 0) {
                              setNearbyCompNotice(
                                data.message ||
                                  "최근 3개월 내 조회된 인근 통건물 실거래가 없습니다."
                              );
                            }
                          } else {
                            setNearbyCompNotice("인근 실거래를 불러오지 못했습니다.");
                          }
                        } catch {
                          setNearbyCompNotice("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
                        } finally {
                          setIsLoadingNearbyComps(false);
                        }
                      }}
                      className={WORKBENCH_V4.tier2Action}
                    >
                      {isLoadingNearbyComps ? "조회 중…" : "🔍 공공 실거래 조회"}
                    </button>
                    <button
                      type="button"
                      data-testid="im-add-manual-comp-btn"
                      onClick={() => {
                        onChangeCompRows?.([
                          ...compRows,
                          {
                            kind: "transaction",
                            location: "",
                            price_eok: "",
                            land_price_per_pyeong_manwon: "",
                            note: "",
                            land_area_pyeong: "",
                            as_of: "",
                          },
                        ]);
                      }}
                      className={WORKBENCH_V4.tier3Utility}
                    >
                      + 직접 추가
                    </button>
                  </div>
                </div>

                {nearbyCompNotice && (
                  <div className="text-sm font-semibold text-amber-950 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    {nearbyCompNotice}
                  </div>
                )}

                {nearbyCompCandidates.length > 0 && (
                  <div className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-2.5 space-y-1.5 max-h-56 overflow-y-auto">
                    <div className="text-sm font-bold text-[#1D1D1F] px-1">
                      국토교통부 상업·업무용 실거래
                    </div>
                    {nearbyCompCandidates.map((cand, cIdx) => {
                      const checked = compRows.some(
                        (r) =>
                          r.location === cand.location &&
                          r.price_eok === String(cand.price_eok) &&
                          (r.as_of || "") === cand.dealDate
                      );
                      return (
                        <label
                          key={cand.id}
                          data-testid={`im-nearby-comp-checkbox-${cIdx}`}
                          className="flex min-h-[44px] items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-white border border-[#CBD5E1] hover:border-[#1D4ED8] cursor-pointer text-sm"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  onChangeCompRows?.([
                                    ...compRows,
                                    {
                                      kind: "transaction",
                                      location: cand.location,
                                      price_eok: String(cand.price_eok),
                                      land_price_per_pyeong_manwon: cand.land_price_per_pyeong_manwon
                                        ? String(cand.land_price_per_pyeong_manwon)
                                        : "",
                                      note: cand.note,
                                      land_area_pyeong: cand.land_area_pyeong
                                        ? String(cand.land_area_pyeong)
                                        : "",
                                      gfa_pyeong: cand.gfa_pyeong ? String(cand.gfa_pyeong) : "",
                                      as_of: cand.dealDate,
                                      selected: true,
                                    },
                                  ]);
                                } else {
                                  onChangeCompRows?.(
                                    compRows.filter(
                                      (r) =>
                                        !(
                                          r.location === cand.location &&
                                          r.price_eok === String(cand.price_eok) &&
                                          (r.as_of || "") === cand.dealDate
                                        )
                                    )
                                  );
                                }
                              }}
                              className="h-4 w-4 rounded accent-[#1D4ED8]"
                            />
                            <span className="font-bold text-[#1D1D1F] truncate">
                              {cand.location}
                            </span>
                            <span className="text-[#515154] shrink-0">{cand.dealDate}</span>
                          </div>
                          <div className="font-bold text-[#1D4ED8] shrink-0 tabular-nums">
                            {cand.price_eok}억
                            {cand.land_price_per_pyeong_manwon
                              ? ` (토지 평당 ${cand.land_price_per_pyeong_manwon.toLocaleString()}만)`
                              : ""}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                {compRows.length > 0 && (
                  <div className="space-y-2">
                    {compRows.map((row, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-2 sm:grid-cols-12 gap-2 sm:gap-1.5 items-center rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-2 text-sm"
                      >
                        <input
                          type="text"
                          data-v4-input="true"
                          placeholder="소재지 (예: 동교동 188-4)"
                          value={row.location}
                          onChange={(e) => {
                            const next = compRows.map((r, i) =>
                              i === idx ? { ...r, location: e.target.value } : r
                            );
                            onChangeCompRows?.(next);
                          }}
                          className="col-span-2 sm:col-span-4 min-h-[44px] px-2.5 rounded-md border border-[#64748B] bg-white font-semibold"
                        />
                        <input
                          type="text"
                          data-v4-input="true"
                          placeholder="거래가(억)"
                          value={row.price_eok}
                          onChange={(e) => {
                            const next = compRows.map((r, i) =>
                              i === idx ? { ...r, price_eok: e.target.value } : r
                            );
                            onChangeCompRows?.(next);
                          }}
                          className="col-span-1 sm:col-span-2 min-h-[44px] px-2.5 rounded-md border border-[#64748B] bg-white text-right font-bold"
                        />
                        <input
                          type="text"
                          data-v4-input="true"
                          placeholder="대지평당(만)"
                          value={row.land_price_per_pyeong_manwon}
                          onChange={(e) => {
                            const next = compRows.map((r, i) =>
                              i === idx
                                ? { ...r, land_price_per_pyeong_manwon: e.target.value }
                                : r
                            );
                            onChangeCompRows?.(next);
                          }}
                          className="col-span-1 sm:col-span-2 min-h-[44px] px-2.5 rounded-md border border-[#64748B] bg-white text-right font-semibold"
                        />
                        <input
                          type="text"
                          data-v4-input="true"
                          placeholder="거래일/비고"
                          value={row.note}
                          onChange={(e) => {
                            const next = compRows.map((r, i) =>
                              i === idx ? { ...r, note: e.target.value } : r
                            );
                            onChangeCompRows?.(next);
                          }}
                          className="col-span-2 sm:col-span-3 min-h-[44px] px-2.5 rounded-md border border-[#64748B] bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChangeCompRows?.(compRows.filter((_, i) => i !== idx))
                          }
                          aria-label="비교 사례 삭제"
                          className="col-span-2 sm:col-span-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md text-[#991B1B] hover:bg-rose-50 font-bold cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* UX-04: 공개 링크 만들기 전 최종 검토 · 판본 비교 요약 카드 */}
          <div
            data-testid="im-step4-publish-review-card"
            className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#0F172A]">
                공개 링크 만들기 전 최종 검토 · 변경 내역 확인
              </h3>
              <span className="rounded-[8px] border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-sm font-bold text-[#334155]">
                {currentItem?.status === "published"
                  ? currentItem.hasUnpublishedEdits || currentItem.isDirty
                    ? "수정 초안 미반영 상태"
                    : "고객 공개본과 일치"
                  : "신규 공개 대기 초안"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              <div className="rounded-md border border-[#E2E8F0] bg-white p-2.5 space-y-1">
                <div className="font-bold text-[#475569]">공개 범위 (4개 출력 동일)</div>
                <div className="font-extrabold text-[#0F172A]">
                  {formatImDisclosureScopeLabel(resolvedDisclosure)}
                </div>
              </div>
              <div className="rounded-md border border-[#E2E8F0] bg-white p-2.5 space-y-1">
                <div className="font-bold text-[#475569]">장점 문구 수치 검증</div>
                {activeStaleHighlightCount > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-extrabold text-[#B45309]">
                      정정 전 수치 포함 문장 {activeStaleHighlightCount}건 확인 필요
                    </span>
                    <button
                      type="button"
                      data-testid="im-step4-jump-stale-btn"
                      onClick={() => {
                        const targetIdx = firstStaleCardIdx >= 0 ? firstStaleCardIdx : 0;
                        if (onFocusHighlightCard) {
                          onFocusHighlightCard(targetIdx);
                        } else {
                          onChangeEditorTab("axios_brief", "error-jump");
                          onNotifyEditorFocus(`im-unit-highlight-${targetIdx}`);
                        }
                      }}
                      className="min-h-[44px] px-2 text-sm font-bold text-[#1D4ED8] underline cursor-pointer"
                    >
                      3단계에서 확인 →
                    </button>
                  </div>
                ) : (
                  <div className="font-extrabold text-[#047857]">
                    ✓ 핵심 장점 수치 일치
                  </div>
                )}
              </div>
            </div>

            {currentItem?.status === "published" && fieldDiffs.length > 0 && (
              <div
                data-testid="im-step4-version-diff-list"
                className="rounded-md border border-amber-300 bg-amber-50 p-3 space-y-1 text-sm text-amber-950"
              >
                <div className="font-extrabold">
                  현재 고객 공개본 vs 수정 초안 차이 ({fieldDiffs.length}건)
                </div>
                {fieldDiffs.map((d) => (
                  <div key={d.label} className="break-keep">
                    <span className="font-bold">{d.label}:</span> 고객 화면{" "}
                    <span className="font-semibold text-emerald-900">{d.liveValue}</span> → 초안{" "}
                    <span className="font-extrabold text-amber-950">{d.draftValue}</span>
                  </div>
                ))}
              </div>
            )}

            {currentItem?.status === "published" &&
              (currentItem.hasUnpublishedEdits || currentItem.isDirty) &&
              onChangeExportEditionScope && (
                <div
                  data-testid="im-step4-export-scope-selector"
                  className="rounded-md border border-[#CBD5E1] bg-white p-3 space-y-2 text-sm"
                >
                  <div className="font-bold text-[#1D1D1F]">
                    미리보기·PPTX/PDF 내보내기 기준 판본 선택
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="im-export-scope-draft-btn"
                      aria-pressed={exportEditionScope === "draft"}
                      onClick={() => onChangeExportEditionScope("draft")}
                      className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold cursor-pointer ${
                        exportEditionScope === "draft"
                          ? "bg-[#0F172A] text-white border-[#0F172A]"
                          : "bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50"
                      }`}
                    >
                      수정 초안 판으로 보기/받기
                    </button>
                    <button
                      type="button"
                      data-testid="im-export-scope-published-btn"
                      aria-pressed={exportEditionScope === "published"}
                      onClick={() => onChangeExportEditionScope("published")}
                      className={`min-h-[44px] px-3 py-1.5 rounded-md border text-sm font-bold cursor-pointer ${
                        exportEditionScope === "published"
                          ? "bg-[#047857] text-white border-[#047857]"
                          : "bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50"
                      }`}
                    >
                      현재 고객 공개본으로 받기
                    </button>
                  </div>
                </div>
              )}

            <div className="pt-2 border-t border-[#CBD5E1] space-y-2">
              <button
                type="button"
                data-testid="im-step4-quick-generate-btn"
                disabled={isGenerating}
                aria-busy={isGenerating}
                onClick={onQuickGenerate}
                className="xl:hidden w-full min-h-[56px] px-4 py-2.5 rounded-[10px] bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-base font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {generateButtonLabel}
              </button>
              {onCopyShareLink && (
                <button
                  type="button"
                  data-testid="im-step4-copy-share-link-btn"
                  disabled={isProvisioningSheet || isGenerating}
                  onClick={onCopyShareLink}
                  className="w-full min-h-[48px] px-3 py-2 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] cursor-pointer"
                >
                  {isShareLinkCopied ? "링크 복사됨" : "제안서(IM) 링크 복사"}
                </button>
              )}
              {(onDownloadPptx || onDownloadPdf || onOpenStudio) && (
                <details
                  data-testid="im-step4-export-disclosure"
                  className="rounded-[8px] border border-[#CBD5E1] bg-white"
                >
                  <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-3 py-1.5 text-sm font-bold text-[#334155] select-none hover:bg-slate-50">
                    <span>PPTX · PDF 발표자료 받기</span>
                    <span aria-hidden="true">▾</span>
                  </summary>
                  <div className="px-3 pb-3 pt-1.5 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      {onDownloadPptx && (
                        <button
                          type="button"
                          data-testid="im-step4-download-pptx-btn"
                          disabled={isProvisioningSheet || isDownloadingPptx || isDownloadingPdf}
                          onClick={onDownloadPptx}
                          className="min-h-[48px] px-3 py-2 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] cursor-pointer disabled:opacity-50"
                        >
                          {isDownloadingPptx ? "PPTX 중…" : "PPTX 받기"}
                        </button>
                      )}
                      {onDownloadPdf && (
                        <button
                          type="button"
                          data-testid="im-step4-download-pdf-btn"
                          disabled={isProvisioningSheet || isDownloadingPdf || isDownloadingPptx}
                          onClick={onDownloadPdf}
                          className="min-h-[48px] px-3 py-2 rounded-[8px] border border-[#64748B] bg-white hover:bg-slate-50 text-sm font-bold text-[#0F172A] cursor-pointer disabled:opacity-50"
                        >
                          {isDownloadingPdf ? "PDF 중…" : "PDF 저장"}
                        </button>
                      )}
                    </div>
                    {onOpenStudio && (
                      <button
                        type="button"
                        data-testid="im-step4-open-studio-btn"
                        disabled={isProvisioningSheet}
                        onClick={onOpenStudio}
                        className="hidden md:inline-flex items-center justify-center w-full min-h-[44px] px-3 py-1.5 rounded-[8px] border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-slate-100 text-sm font-semibold text-[#334155] cursor-pointer disabled:opacity-50"
                      >
                        발표자료 디자인 세부 편집
                      </button>
                    )}
                  </div>
                </details>
              )}
            </div>
          </div>
        </EditorSectionCard>
      </div>
    </div>
  );
}
