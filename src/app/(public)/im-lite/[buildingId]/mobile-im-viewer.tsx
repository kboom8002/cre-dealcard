"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import "./print.css";
import type { MobileIMDocument, MobileIMSection } from "@/lib/demo/mobile-im-demo-data";
import {
  buildBasicImDocument,
  type BasicImDocument,
  type BasicImSection,
} from "@/domain/building/im-core/basic-im-document";
import {
  extractPureBuildingFacts,
  extractValuationFacts,
  type PureBuildingFacts,
} from "@/domain/building/im-core/facts";
import {
  resolveLeaseOccupancy,
  summarizeLeaseOccupancy,
  sumLeasedRentRoll,
} from "@/domain/building/mobile-im/lease-vacancy";
import {
  buildYieldSetFromBody,
  computeRentFreeEffectiveYield,
} from "@/domain/building/mobile-im/yield-set";
import {
  extractRentFreeEndDateLabel,
  RF_CUE_RE,
} from "@/lib/rent-roll/rent-free-guard";
import {
  LOCATION_SIGNAL_META,
  resolveClientLocationSignals,
} from "@/domain/building/mobile-im/broker-extras";
import {
  formatParkingElevatorSpecRow,
  resolveElevatorSpec,
  resolveLedgerVerificationState,
} from "@/domain/building/tri-state-specs";
import {
  hasUnresolvedLedgerMismatch,
  resolveCanonicalImMgmtFeeManwon,
} from "@/domain/building/mobile-im/canonical-im-render-model";
import { walkMinutesOf } from "@/domain/building/mobile-im/pptx/location-poi-selector";
import { FlatProfileCard } from "@/components/broker/flat-profile-card";
import { HeroCard } from "./hero-card";
import { DCFHeatmap } from "./dcf-heatmap";
import { LeverageChart } from "./leverage-chart";
import { StackingPlanView } from "@/components/im/stacking-plan-view";
import { useDealcardRealtimeSync } from "@/platform/im-pipeline/realtime/use-dealcard-realtime-sync";
import {
  KakaoStaticMap,
  PhotoGallery,
  SectionCard,
  FloatingActionBar,
  ShareButton,
} from "./components";
import { PhoneActionButton } from "@/components/common/PhoneActionButton";
import { AdvisorSignatureCard } from "@/components/legal/AdvisorSignatureCard";

const IMInquiryBottomSheet = dynamic(
  () =>
    import("./components/im-inquiry-bottom-sheet").then(
      (m) => m.IMInquiryBottomSheet
    ),
  { ssr: false, loading: () => null }
);
import {
  isInAppWebView,
  buildKakaoExternalOpenUrl,
  isExplicitKakaoChannelUrl,
} from "@/lib/ux/inapp-webview";
import { useMobileKeyboardSafeZone } from "@/lib/ux/use-mobile-keyboard-safe-zone";
import { copyText, COPY_FAILED_MESSAGE } from "@/lib/ux/clipboard";
import { toast } from "sonner";
import {
  BROKER_VIEWER_PLACEHOLDERS,
  sanitizeStatutoryField,
} from "@/lib/legal/broker-statutory-disclosure";
import { ReaderFontScaleToggle } from "@/components/ui/ReaderFontScaleToggle";
import { InAppBrowserBanner } from "@/components/public/InAppBrowserBanner";
import { formatPnuLotShortLabel } from "@/lib/address/multi-parcel-format";
import { resolveDualLineAddress } from "@/domain/building/mobile-im/pptx/address-display";
import {
  extractImDisclosurePolicyFromBody,
  formatBlindAreaBand,
  formatBlindOfficialLandPriceBand,
  formatCanonicalBlindAreaBand,
  formatCanonicalBlindUnitPriceRangePerPy,
  formatImPublicTitle,
  maskImAddressInProse,
  maskImAddressToDong,
  maskImTenantDisplay,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  maskBlindHighlightSpecProse,
  scrubExactAreasInProse,
  stripLotNumberForPublicCopy,
} from "@/domain/building/mobile-im/disclosure-policy";
import { collapseRepeatedBlindTenantPlaceholders } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import { isGenericAssetOrRegionBuildingLabel } from "@/domain/building/mobile-im/export-leak-scanner";
import { stripTrailingKoreanParticle } from "@/lib/deal-card/memo-redaction-chips";

export { isInAppWebView, buildKakaoExternalOpenUrl };

interface Props {
  document: (MobileIMDocument & { basicImDocument?: BasicImDocument }) | BasicImDocument | any | null;
  buildingId: string;
  ssotData?: Record<string, unknown>;
  docId?: string;
  isBroker?: boolean;
  shareToken?: string;
}

const CANONICAL_SECTION_CHIPS = [
  { id: "01_cover", label: "표지" },
  { id: "02_summary", label: "투자 포인트" },
  { id: "03_overview", label: "건축물 개요" },
  { id: "04_location", label: "입지 및 교통" },
  { id: "05_land", label: "토지·도시계획" },
  { id: "06_rentroll", label: "층별 임대차" },
  { id: "07_yield", label: "수익률" },
  { id: "08_comps", label: "인근 실거래" },
  { id: "09_photos", label: "현장 사진" },
  { id: "10_contact", label: "문의" },
] as const;

const VIEWER_CATEGORY_KO: Record<string, string> = {
  exterior: "외관",
  cover: "전면 외관",
  hero: "대표 외관",
  aerial: "항공·드론뷰",
  entrance: "주출입구",
  surroundings: "주변 환경",
  signage: "건물 간판",
  lobby: "메인 로비",
  corridor: "복도·공용부",
  elevator: "승강기 홀",
  interior: "실내 공간",
  tenant_space: "임차 공간",
  parking: "주차·설비",
  rooftop: "옥상·테라스",
  mechanical: "기계·설비",
  storage: "창고·부대시설",
  floor_plan: "평면도",
  floorplan: "평면도",
  map: "위치 지도",
  location_map: "위치 지도",
  cadastral: "지적도",
};

function sanitizePhotoText(raw?: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .normalize("NFC")
    .replace(/\.(?:jpe?g|png|webp|heic|gif|bmp)$/i, "")
    .replace(/^\d{1,3}[\s_-]+/, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeViewerGalleryPhoto(p: any, idx: number) {
  const rawUrlLower = String(p?.url || "").toLowerCase();
  const inferredUrlCat = rawUrlLower.includes("/api/public/map/cadastral") || rawUrlLower.includes("cadastral")
    ? "cadastral"
    : rawUrlLower.includes("/api/public/map/static") || rawUrlLower.includes("map.kakao.com") || rawUrlLower.includes("location_map")
    ? "location_map"
    : "";
  const rawCat = String(
    p?.category ||
      p?.type ||
      inferredUrlCat ||
      (idx === 0 ? "exterior" : "interior")
  )
    .trim()
    .toLowerCase();
  const rawLabelClean = sanitizePhotoText(p?.label);
  const labelKey = rawLabelClean.toLowerCase().replace(/[\s/-]+/g, "_");
  const badgeLabel =
    VIEWER_CATEGORY_KO[labelKey] ||
    (rawLabelClean && !/^[a-z0-9_ -]+$/i.test(rawLabelClean) ? rawLabelClean : "") ||
    VIEWER_CATEGORY_KO[rawCat] ||
    `현장 사진 ${idx + 1}`;

  const rawCapClean = sanitizePhotoText(p?.caption);
  const capKey = rawCapClean.toLowerCase().replace(/[\s/-]+/g, "_");
  const cleanCaption =
    rawCapClean && !VIEWER_CATEGORY_KO[capKey] && rawCapClean !== badgeLabel
      ? rawCapClean
      : undefined;

  return {
    url: p?.url,
    type: rawCat,
    label: badgeLabel,
    caption: cleanCaption,
    order: p?.order ?? idx,
  };
}

function cleanViewerBrokerField(
  val?: unknown,
  kind?: "name" | "regNo" | "officeName" | "address" | "phone"
): string {
  if (!val || typeof val !== "string") return "";
  const cleaned = val.replace(/\s*\(확인\s*중\)/g, "").trim();
  if (BROKER_VIEWER_PLACEHOLDERS.has(cleaned)) return "";
  return sanitizeStatutoryField(cleaned, kind) || "";
}

export function MobileIMViewer({
  document: initialDoc,
  buildingId,
  ssotData,
  docId,
  // WP-7.3D P2-4: broker UI must be opted-in by a server-verified owner check (default off).
  isBroker = false,
  shareToken,
}: Props) {
  // Version state: v1 <-> v2 (only active when real previousVersion history exists)
  const [selectedVersion, setSelectedVersion] = useState<"v1" | "v2">("v2");
  const [showDiffModal, setShowDiffModal] = useState<boolean>(false);
  const [showAllRentRows, setShowAllRentRows] = useState<boolean>(false);
  const [activeSectionId, setActiveSectionId] = useState<string>("01_cover");
  const [showInquiry, setShowInquiry] = useState<boolean>(false);
  const [isDownloadingPptx, setIsDownloadingPptx] = useState<boolean>(false);
  const [inAppWebView, setInAppWebView] = useState<boolean>(false);
  const [dismissedWebViewBanner, setDismissedWebViewBanner] = useState<boolean>(true);
  const { isKeyboardOpen } = useMobileKeyboardSafeZone();
  const shouldHideFooter = showInquiry || isKeyboardOpen;
  const [queryShareToken, setQueryShareToken] = useState<string | null>(null);
  const [cadastralImgFailed, setCadastralImgFailed] = useState<boolean>(false);
  const [coverImgFailed, setCoverImgFailed] = useState<boolean>(false);
  const mountedAtRef = useRef<number>(Date.now());
  const activeSectionRef = useRef<string>("01_cover");
  const dwellSentRef = useRef<boolean>(false);
  const sentInitialViewKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tok = new URLSearchParams(window.location.search).get("token")?.trim() || null;
    setQueryShareToken(tok);
  }, []);

  const effectiveShareToken =
    (typeof shareToken === "string" && shareToken.trim()) ||
    queryShareToken ||
    undefined;
  const isBrokerPreview = Boolean(isBroker && !effectiveShareToken);

  useEffect(() => {
    if (typeof navigator !== "undefined" && isInAppWebView(navigator.userAgent)) {
      setInAppWebView(true);
    }
  }, []);

  useEffect(() => {
    activeSectionRef.current = activeSectionId;
  }, [activeSectionId]);

  useEffect(() => {
    if (!buildingId) return;
    const resolvedToken =
      effectiveShareToken ||
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("token")?.trim() || undefined
        : undefined);
    // F-22: Never record the owning broker's own logged-in visits (even with ?token=...) as customer interest
    if (isBroker) return;

    const viewKey = `${buildingId}::${resolvedToken ?? ""}`;
    if (sentInitialViewKeyRef.current !== viewKey) {
      sentInitialViewKeyRef.current = viewKey;
      mountedAtRef.current = Date.now();
      dwellSentRef.current = false;

      const endpoint = `/api/public/im-lite/${encodeURIComponent(buildingId)}/view`;
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section_viewed: activeSectionRef.current,
          ...(resolvedToken ? { share_token: resolvedToken } : {}),
        }),
      }).catch(() => {});
    }

    const endpoint = `/api/public/im-lite/${encodeURIComponent(buildingId)}/view`;
    const sendDwell = () => {
      if (dwellSentRef.current) return;
      dwellSentRef.current = true;
      const dwellSeconds = Math.max(1, Math.round((Date.now() - mountedAtRef.current) / 1000));
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          dwell_seconds: dwellSeconds,
          section_viewed: activeSectionRef.current,
          ...(resolvedToken ? { share_token: resolvedToken } : {}),
        }),
      }).catch(() => {});
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        sendDwell();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", sendDwell);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", sendDwell);
    };
  }, [buildingId, isBroker, effectiveShareToken]);

  const resolvedPptxDownloadUrl = useMemo(() => {
    const effectiveToken = effectiveShareToken || "";
    const prebuiltUrl = (initialDoc as any)?.pptxDownloadUrl;
    if (typeof prebuiltUrl === "string" && prebuiltUrl.trim()) {
      return prebuiltUrl.trim();
    }
    const grantId = (initialDoc as any)?.grantId;
    if (typeof grantId === "string" && grantId.trim()) {
      return `/api/public/im-pro/${encodeURIComponent(grantId.trim())}/pptx${
        effectiveToken ? `?token=${encodeURIComponent(effectiveToken)}` : ""
      }`;
    }
    return `/api/public/im-lite/${encodeURIComponent(buildingId)}/pptx?direct=1${
      docId ? `&doc_id=${encodeURIComponent(docId)}` : ""
    }${effectiveToken ? `&token=${encodeURIComponent(effectiveToken)}` : ""}`;
  }, [initialDoc, buildingId, docId, effectiveShareToken]);

  const hasDirectPrebuiltPptxUrl = Boolean(
    (typeof (initialDoc as any)?.pptxDownloadUrl === "string" &&
      (initialDoc as any).pptxDownloadUrl.trim()) ||
      (typeof (initialDoc as any)?.grantId === "string" && (initialDoc as any).grantId.trim())
  );

  const handleOpenExternalBrowser = useCallback(async () => {
    const currentUrl = typeof window !== "undefined" ? window.location.href : "";
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const externalUrl = buildKakaoExternalOpenUrl(currentUrl, ua);
    if (externalUrl) {
      try {
        window.location.assign(externalUrl);
        return;
      } catch {
        // Fall through to copyText link fallback
      }
    }
    const ok = await copyText(currentUrl);
    if (ok) {
      toast.success("링크가 복사되었습니다. Safari 또는 Chrome 주소창에 붙여넣어 열어주세요.");
    } else {
      toast.error(COPY_FAILED_MESSAGE);
    }
  }, []);

  const handleCopyViewerLink = useCallback(async () => {
    const currentUrl = typeof window !== "undefined" ? window.location.href : "";
    const ok = await copyText(currentUrl);
    if (ok) {
      toast.success("링크가 복사되었습니다. 외부 브라우저 주소창에 붙여넣어 주세요.");
    } else {
      toast.error(COPY_FAILED_MESSAGE);
    }
  }, []);

  const handleMobilePptxDownload = useCallback(
    async (e: React.MouseEvent<HTMLAnchorElement>) => {
      e.preventDefault();
      if (isDownloadingPptx) return;

      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
      const inWebView = isInAppWebView(ua);

      if (inWebView) {
        setInAppWebView(true);
        setDismissedWebViewBanner(false);
        toast.info(
          "카카오톡 등 앱 내 브라우저에서는 파일 저장이 차단될 수 있습니다. 외부 브라우저(Safari/Chrome)로 열기를 이용해 주세요.",
          {
            action: {
              label: "외부 브라우저(Safari/Chrome)로 열기",
              onClick: () => {
                void handleOpenExternalBrowser();
              },
            },
          }
        );
        try {
          window.location.assign(resolvedPptxDownloadUrl);
        } catch {
          toast.error("다운로드 창을 열지 못했습니다. 상단 '외부 브라우저로 열기'를 눌러주세요.");
        }
        return;
      }

      if (hasDirectPrebuiltPptxUrl || /iPhone|iPad|iPod|Android/i.test(ua)) {
        try {
          window.location.assign(resolvedPptxDownloadUrl);
        } catch {
          toast.error("PPTX 파일 다운로드를 시작하지 못했습니다.");
        }
        return;
      }

      setIsDownloadingPptx(true);
      try {
        const res = await fetch(resolvedPptxDownloadUrl, { cache: "no-store" });
        if (!res.ok) {
          let errMsg = "PPTX 자료를 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.";
          try {
            const errJson = await res.json();
            if (typeof errJson?.reason === "string" && errJson.reason.trim()) {
              errMsg = errJson.reason.trim();
            } else if (typeof errJson?.error === "string" && errJson.error.trim()) {
              errMsg = errJson.error.trim();
            }
          } catch {
            // Non-JSON error body
          }
          toast.error(errMsg);
          return;
        }
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `IM_${buildingId}.pptx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      } catch {
        toast.error("PPTX 다운로드 중 네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      } finally {
        setIsDownloadingPptx(false);
      }
    },
    [
      buildingId,
      hasDirectPrebuiltPptxUrl,
      handleOpenExternalBrowser,
      isDownloadingPptx,
      resolvedPptxDownloadUrl,
    ]
  );

  // Base (v2) canonical BasicImDocument from real document/SSoT payload (Rule 26 & 34: zero hardcoded building fallbacks)
  const v2Doc = useMemo<BasicImDocument>(() => {
    if (initialDoc && initialDoc.basicImDocument && initialDoc.basicImDocument.facts) {
      return initialDoc.basicImDocument as BasicImDocument;
    }
    if (
      initialDoc &&
      "schemaVersion" in initialDoc &&
      initialDoc.schemaVersion === "3.0" &&
      initialDoc.facts
    ) {
      return initialDoc as BasicImDocument;
    }

    const layers = (ssotData?.layers as Record<string, any>) || {};
    const ssotSummary = (initialDoc as any)?.ssotSummary || (initialDoc as any)?.ssot_summary || {};
    const hero = initialDoc?.heroCard || {};
    const enrichment = initialDoc?.enrichment || {};
    const br = enrichment?.buildingRegister || {};
    const landEnrich = enrichment?.land || enrichment?.landUsePlan || {};

    const parsePriceManwon = (str?: string | null): number | undefined => {
      if (!str) return undefined;
      const m = String(str).replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*억/);
      if (m) return Math.round(parseFloat(m[1]) * 10000);
      return undefined;
    };

    const parsedSizeSqm = (() => {
      if (!initialDoc?.sizeSignal) return undefined;
      const m = String(initialDoc.sizeSignal)
        .replace(/,/g, "")
        .match(/(\d+(?:\.\d+)?)\s*(?:㎡|m2)/i);
      return m ? parseFloat(m[1]) : undefined;
    })();

    const baseAskingManwon =
      (ssotData as any)?.asking_price_manwon ??
      ssotSummary?.asking_price_manwon ??
      layers?.deal_terms?.asking_price_manwon ??
      parsePriceManwon(hero.askingPriceDisplay || initialDoc?.priceBand) ??
      0;

    // Extract explicit rent roll units if present (no fake 4-row synthesis)
    const legacyRentSec = Array.isArray(initialDoc?.sections)
      ? initialDoc.sections.find((s: any) =>
          ["06_rentroll", "03_financial", "03_lease", "lease_status", "rentroll"].includes(
            String(s?.sectionId || s?.section_type || s?.id || "")
          )
        )
      : undefined;
    const explicitUnits =
      initialDoc?.rentRoll ||
      initialDoc?.rent_roll ||
      (initialDoc as any)?.floor_leases ||
      initialDoc?.facts?.rent?.units ||
      layers?.rent_roll?.units ||
      layers?.lease_units ||
      legacyRentSec?.data?.rows ||
      legacyRentSec?.data?.units;

    const normalizedLeaseRows =
      Array.isArray(explicitUnits) && explicitUnits.length > 0
        ? explicitUnits.map((u: any, idx: number) => {
            const depMan =
              u?.depositManwon ??
              u?.deposit_manwon ??
              (u?.depositKrw !== undefined
                ? Math.round(Number(u.depositKrw) / 10000)
                : u?.deposit_krw !== undefined
                ? Math.round(Number(u.deposit_krw) / 10000)
                : 0);
            const rentMan =
              u?.monthlyRentManwon ??
              u?.rent_manwon ??
              (u?.rentKrw !== undefined
                ? Math.round(Number(u.rentKrw) / 10000)
                : u?.rent_krw !== undefined
                ? Math.round(Number(u.rent_krw) / 10000)
                : 0);
            const rawText = [
              u?.lease_state,
              u?.leaseState,
              u?.tenant_type,
              u?.tenantType,
              u?.use,
              u?.tenantName,
              u?.tenant_name,
              u?.tenant,
            ]
              .filter(Boolean)
              .join(" ");
            const hasFutureTransition = /입주\s*예정|전환\s*예정|명도\s*후\s*사옥|사옥\s*사용\s*가능/i.test(
              rawText
            );
            const hasPositiveRent = Number(rentMan) > 0;
            const explicitOwnerKeyword =
              !hasFutureTransition &&
              (u?.status === "owner" ||
                u?.lease_state === "자가사용" ||
                u?.lease_state === "자가" ||
                (!hasPositiveRent &&
                  /(?:^|[\s/()·])(?:자가사용|자가|사옥)(?:$|[\s/()·])/.test(rawText)));
            const explicitVacantKeyword =
              u?.status === "vacant" ||
              u?.is_vacant === true ||
              u?.lease_state === "공실" ||
              /(?:^|[\s/()·])공실(?:$|[\s/()·])/.test(rawText);
            const explicitJeonseKeyword =
              !explicitVacantKeyword &&
              !explicitOwnerKeyword &&
              (u?.status === "jeonse" ||
                u?.lease_state === "전세" ||
                /(?:^|[\s/()·])전세(?:$|[\s/()·])/.test(rawText) ||
                (u?.status !== "unconfirmed" &&
                  Number(depMan) > 0 &&
                  Number(rentMan) === 0 &&
                  /전세/.test(String(u?.note || u?.use || u?.tenant_name || ""))));
            const explicitUnconfirmed =
              !explicitVacantKeyword &&
              !explicitOwnerKeyword &&
              !explicitJeonseKeyword &&
              (u?.status === "unconfirmed" ||
                u?.lease_state === "미확인" ||
                (Number(depMan) <= 0 && Number(rentMan) <= 0));
            const rawExpiry = String(
              u?.leaseExpiry ?? u?.expiryDate ?? u?.expiry_date ?? u?.lease_end ?? ""
            ).trim();
            const normalizedCandidate = {
              ...u,
              floor: u?.floor || `${idx + 1}F`,
              lease_state: explicitVacantKeyword
                ? "공실"
                : explicitOwnerKeyword
                ? "자가사용"
                : explicitJeonseKeyword
                ? "전세"
                : explicitUnconfirmed
                ? "미확인"
                : u?.lease_state ?? u?.leaseState,
              tenant_name: u?.tenantName ?? u?.tenant_name ?? u?.use ?? "",
              tenant_type: u?.tenantType ?? u?.tenant_type ?? u?.use ?? "",
              use: u?.use ?? u?.tenantName ?? u?.tenant_name ?? "",
              deposit_manwon: Number(depMan) || 0,
              rent_manwon: Number(rentMan) || 0,
              monthly_rent_manwon: Number(rentMan) || 0,
              is_vacant: Boolean(explicitVacantKeyword),
              is_jeonse: Boolean(explicitJeonseKeyword),
              is_unconfirmed: Boolean(explicitUnconfirmed),
              lease_end: rawExpiry && rawExpiry !== "-" ? rawExpiry : "",
            };
            const occ = resolveLeaseOccupancy(normalizedCandidate);
            return {
              ...normalizedCandidate,
              resolvedOccupancy: occ,
              cleanExpiry: rawExpiry && rawExpiry !== "-" ? rawExpiry : "-",
            };
          })
        : null;

    const leasedSums = normalizedLeaseRows ? sumLeasedRentRoll(normalizedLeaseRows) : null;
    const leaseOccSummary = normalizedLeaseRows
      ? summarizeLeaseOccupancy(normalizedLeaseRows)
      : null;

    const monthlyRentManwon =
      leasedSums?.monthlyRentManwon ??
      ssotSummary?.monthly_rent_total_manwon ??
      (ssotSummary?.monthly_rent_total_krw
        ? Math.round(Number(ssotSummary.monthly_rent_total_krw) / 10000)
        : undefined) ??
      layers?.rent_roll?.monthly_rent_total_manwon ??
      (layers?.rent_roll?.monthly_rent_total_krw
        ? Math.round(Number(layers.rent_roll.monthly_rent_total_krw) / 10000)
        : undefined) ??
      0;

    const depositManwon =
      leasedSums?.depositManwon ??
      ssotSummary?.total_deposit_manwon ??
      (ssotSummary?.total_deposit_krw
        ? Math.round(Number(ssotSummary.total_deposit_krw) / 10000)
        : undefined) ??
      layers?.rent_roll?.total_deposit_manwon ??
      0;

    const synthesizedRentRoll = (() => {
      if (normalizedLeaseRows && normalizedLeaseRows.length > 0) {
        return normalizedLeaseRows.map((u: any) => {
          const isVacant = u.resolvedOccupancy === "공실";
          const isOwner = u.resolvedOccupancy === "자가사용";
          const isJeonse = u.is_jeonse === true || u.lease_state === "전세";
          const isUnconfirmed =
            !isVacant &&
            !isOwner &&
            !isJeonse &&
            (u.is_unconfirmed === true || u.lease_state === "미확인");
          const statutoryUse = [u.use, u.tenant_type, u.business_type, u.businessType]
            .map((v) => String(v ?? "").trim())
            .find((s) =>
              /(?:^[12]종\s*근생$|근린생활시설|업무시설|판매시설|교육연구시설|숙박시설|위락시설|의료시설|노유자시설|창고시설|공장)/.test(s),
            );
          const label =
            statutoryUse ||
            u.use ||
            [u.tenantName || u.tenant_name, u.tenant_type].filter(Boolean).join(" / ") ||
            u.tenant ||
            (isVacant
              ? "공실"
              : isOwner
              ? "자가사용"
              : isJeonse
              ? "전세"
              : isUnconfirmed
              ? "확인 중"
              : "임대중");
          const rawScope = String(
            u.contract_scope ?? u.contractScope ?? u.contract_group ?? u.contractGroup ?? ""
          ).trim();
          const rowNote = String(u.note ?? u.remark ?? u.remarks ?? "").trim();
          return {
            floor: u.floor,
            tenant_name: u.tenantName || u.tenant_name || u.tenant || label,
            use: label,
            ...(rawScope ? { contract_scope: rawScope } : {}),
            ...(rowNote ? { note: rowNote } : {}),
            area_sqm:
              Number(
                u.area_sqm ??
                  u.area_m2 ??
                  u.areaSqm ??
                  (u.area_pyeong
                    ? Number(u.area_pyeong) * 3.305785
                    : u.areaPyeong
                    ? Number(u.areaPyeong) * 3.305785
                    : 0)
              ) || undefined,
            deposit_manwon: u.deposit_manwon,
            rent_manwon: u.rent_manwon,
            lease_state: isVacant
              ? "공실"
              : isOwner
              ? "자가사용"
              : isJeonse
              ? "전세"
              : isUnconfirmed
              ? "미확인"
              : u.resolvedOccupancy,
            status: isVacant
              ? "vacant"
              : isOwner
              ? "owner"
              : isJeonse
              ? "jeonse"
              : isUnconfirmed
              ? "unconfirmed"
              : "occupied",
            expiry_date: u.cleanExpiry !== "-" ? u.cleanExpiry : undefined,
          };
        });
      }
      return [];
    })();

    const derivedFloorsAbove = (() => {
      if (!Array.isArray(explicitUnits) || explicitUnits.length === 0) return undefined;
      let maxAbove = 0;
      for (const u of explicitUnits) {
        const f = String(u?.floor || "").trim().toUpperCase();
        if (f.startsWith("B") || f.includes("지하")) continue;
        const m = f.match(/(\d+)/);
        if (m) maxAbove = Math.max(maxAbove, parseInt(m[1], 10));
      }
      return maxAbove > 0 ? maxAbove : undefined;
    })();

    const derivedFloorsBelow = (() => {
      if (!Array.isArray(explicitUnits) || explicitUnits.length === 0) return undefined;
      let maxBelow = 0;
      for (const u of explicitUnits) {
        const f = String(u?.floor || "").trim().toUpperCase();
        if (f.startsWith("B") || f.includes("지하")) {
          const m = f.match(/(\d+)/);
          maxBelow = Math.max(maxBelow, m ? parseInt(m[1], 10) : 1);
        }
      }
      return maxBelow;
    })();

    const topBrokerProfile = (initialDoc as any)?.brokerProfile;
    const ssotBrokerProfile = (ssotData as any)?.brokerProfile || (ssotData as any)?.broker;
    const brokerInfo = {
      name:
        cleanViewerBrokerField(initialDoc?.broker?.office, "officeName") ||
        cleanViewerBrokerField(initialDoc?.broker?.company, "officeName") ||
        cleanViewerBrokerField(initialDoc?.broker?.officeName, "officeName") ||
        cleanViewerBrokerField(topBrokerProfile?.company, "officeName") ||
        cleanViewerBrokerField(topBrokerProfile?.officeName, "officeName") ||
        cleanViewerBrokerField(ssotBrokerProfile?.company, "officeName") ||
        cleanViewerBrokerField(ssotBrokerProfile?.officeName, "officeName") ||
        "전담 중개사무소",
      representative:
        cleanViewerBrokerField(initialDoc?.broker?.representativeName, "name") ||
        cleanViewerBrokerField(initialDoc?.broker?.representative_name, "name") ||
        cleanViewerBrokerField(topBrokerProfile?.representativeName, "name") ||
        cleanViewerBrokerField(topBrokerProfile?.representative_name, "name") ||
        cleanViewerBrokerField(ssotBrokerProfile?.representativeName, "name") ||
        cleanViewerBrokerField(ssotBrokerProfile?.representative_name, "name") ||
        cleanViewerBrokerField((initialDoc as any)?.broker_contact?.representativeName, "name") ||
        cleanViewerBrokerField((initialDoc as any)?.broker_contact?.representative_name, "name") ||
        cleanViewerBrokerField((ssotData as any)?.representative_name, "name") ||
        cleanViewerBrokerField(initialDoc?.broker?.displayName, "name") ||
        cleanViewerBrokerField(initialDoc?.broker?.name, "name") ||
        cleanViewerBrokerField(topBrokerProfile?.displayName, "name") ||
        cleanViewerBrokerField(ssotBrokerProfile?.displayName, "name") ||
        "담당 공인중개사",
      registrationNo:
        cleanViewerBrokerField(initialDoc?.broker?.registrationNo, "regNo") ||
        cleanViewerBrokerField(initialDoc?.broker?.officeRegNumber, "regNo") ||
        cleanViewerBrokerField(initialDoc?.broker?.office_reg_number, "regNo") ||
        cleanViewerBrokerField(topBrokerProfile?.registrationNo, "regNo") ||
        cleanViewerBrokerField(topBrokerProfile?.officeRegNumber, "regNo") ||
        cleanViewerBrokerField(topBrokerProfile?.office_reg_number, "regNo") ||
        cleanViewerBrokerField(ssotBrokerProfile?.registrationNo, "regNo") ||
        cleanViewerBrokerField(ssotBrokerProfile?.officeRegNumber, "regNo") ||
        cleanViewerBrokerField(ssotBrokerProfile?.office_reg_number, "regNo") ||
        "-",
      address:
        cleanViewerBrokerField(initialDoc?.broker?.officeAddress, "address") ||
        cleanViewerBrokerField(initialDoc?.broker?.office_address, "address") ||
        cleanViewerBrokerField(initialDoc?.broker?.address, "address") ||
        cleanViewerBrokerField(topBrokerProfile?.officeAddress, "address") ||
        cleanViewerBrokerField(topBrokerProfile?.office_address, "address") ||
        cleanViewerBrokerField(ssotBrokerProfile?.officeAddress, "address") ||
        cleanViewerBrokerField(ssotBrokerProfile?.office_address, "address") ||
        undefined,
      phone:
        cleanViewerBrokerField(initialDoc?.broker?.phone, "phone") ||
        cleanViewerBrokerField(topBrokerProfile?.phone, "phone") ||
        cleanViewerBrokerField(ssotBrokerProfile?.phone, "phone") ||
        "-",
    };

    const v2Policy = extractImDisclosurePolicyFromBody(initialDoc as Record<string, unknown> | null);
    const rawFactsAddress =
      ssotSummary?.address ||
      enrichment?.meta?.address ||
      layers?.asset_identity?.address ||
      initialDoc?.areaSignal ||
      initialDoc?.blindName ||
      "서울시 핵심 권역";

    const rawFacts = {
      buildingId,
      title:
        initialDoc?.blindName ||
        initialDoc?.fullName ||
        `${initialDoc?.areaSignal || ""} ${initialDoc?.assetType || "상업용 자산"}`.trim(),
      address: v2Policy.hideAddressDetail
        ? maskImAddressToDong(rawFactsAddress, v2Policy)
        : rawFactsAddress,
      posture: (hero.posture || ssotSummary?.investment_posture || "core_income") as any,
      asking_price_manwon: baseAskingManwon,
      total_gross_area_sqm:
        ssotSummary?.total_gross_area_sqm ??
        ssotSummary?.total_gross_area_m2 ??
        hero.totalArea ??
        hero.totalGrossAreaM2 ??
        br.total_gross_area_sqm ??
        br.totalArea ??
        layers?.public_data?.total_gross_area_m2 ??
        parsedSizeSqm ??
        0,
      land_area_sqm:
        ssotSummary?.land_area_sqm ??
        ssotSummary?.land_area_m2 ??
        hero.landArea ??
        hero.landAreaM2 ??
        landEnrich.land_area_sqm ??
        landEnrich.landArea ??
        layers?.public_data?.land_area_m2 ??
        0,
      zoning:
        ssotSummary?.zoning ??
        hero.zoningDistrict ??
        hero.zoning ??
        landEnrich.zoning ??
        landEnrich.zoningDistrict ??
        layers?.public_data?.zoning ??
        "-",
      official_land_price_won_sqm:
        ssotSummary?.official_land_price_per_sqm ??
        landEnrich.official_land_price_per_sqm ??
        landEnrich.official_land_price_won_sqm ??
        landEnrich.officialLandPricePerSqm ??
        enrichment?.officialLandPrice?.pricePerSqm ??
        enrichment?.landPriceHistory?.latestPricePerSqm ??
        layers?.public_data?.official_land_price_won_sqm ??
        0,
      floors_above:
        ssotSummary?.floors_above ??
        br.floors_above ??
        br.floorsAbove ??
        br.grndFlrCnt ??
        layers?.public_data?.floors_above ??
        derivedFloorsAbove ??
        0,
      floors_below:
        ssotSummary?.floors_below ??
        br.floors_below ??
        br.floorsBelow ??
        br.ugrndFlrCnt ??
        layers?.public_data?.floors_below ??
        derivedFloorsBelow ??
        0,
      building_coverage_ratio_pct:
        ssotSummary?.bcr_pct ??
        br.building_coverage_ratio_pct ??
        br.buildingCoverageRatioPct ??
        br.bcRat ??
        layers?.public_data?.building_coverage_ratio_pct ??
        0,
      floor_area_ratio_pct:
        ssotSummary?.far_pct ??
        br.floor_area_ratio_pct ??
        br.floorAreaRatioPct ??
        br.vlRat ??
        layers?.public_data?.floor_area_ratio_pct ??
        0,
      parking_spaces:
        ssotSummary?.parking_count ??
        br.parking_spaces ??
        br.parkingSpaces ??
        br.totPkngCnt ??
        layers?.public_data?.parking_spaces ??
        0,
      elevators:
        ssotSummary?.elevator_count ??
        br.elevators ??
        br.rideUseElvtCnt ??
        layers?.public_data?.elevators ??
        0,
      main_usage:
        ssotSummary?.main_usage ??
        br.main_usage ??
        br.mainUsage ??
        br.mainPurpsCdNm ??
        layers?.public_data?.main_usage ??
        initialDoc?.assetType ??
        "-",
      structure:
        ssotSummary?.structure ??
        br.structure ??
        br.strctCdNm ??
        layers?.public_data?.structure ??
        "-",
      completion_date:
        ssotSummary?.completion_date ??
        br.completion_date ??
        br.completionDate ??
        br.useAprDay ??
        layers?.public_data?.completion_date ??
        "-",
      pnu:
        (initialDoc as any)?.pnu ??
        ssotSummary?.pnu ??
        enrichment?.pnu ??
        (ssotData as any)?.pnu ??
        undefined,
      enrichment,
      financials: initialDoc?.financials,
      heroCard: hero,
      ssot_summary: ssotSummary,
      monthly_rent_total_manwon: monthlyRentManwon,
      deposit_total_manwon: depositManwon,
      rent_roll: synthesizedRentRoll,
      comps:
        (initialDoc as any)?.comps ||
        (initialDoc as any)?.comparable_transactions ||
        (initialDoc as any)?.comparableTransactions ||
        (initialDoc as any)?.broker_extras?.market_comps ||
        undefined,
      points: Array.isArray(hero.keyPoints) ? hero.keyPoints : undefined,
      photos:
        Array.isArray((initialDoc as any)?.photos_v2) && (initialDoc as any).photos_v2.length > 0
          ? (initialDoc as any).photos_v2
          : Array.isArray(initialDoc?.photos) && initialDoc.photos.length > 0
          ? initialDoc.photos
          : Array.isArray((ssotData as any)?.photos_v2)
          ? (ssotData as any).photos_v2
          : Array.isArray((ssotData as any)?.photos)
          ? (ssotData as any).photos
          : undefined,
      brokerOffice: brokerInfo,
      broker_office: brokerInfo,
    };

    const facts = extractPureBuildingFacts(rawFacts);

    // Align occupancy with lease-vacancy SSoT (Rule 75: excluding self-use & non-leasable from vacancy denominator)
    if (leaseOccSummary && leaseOccSummary.total > 0) {
      const occPct =
        leaseOccSummary.vacancyPct != null
          ? Math.max(0, Math.round((100 - leaseOccSummary.vacancyPct) * 10) / 10)
          : facts.rent.occupancyRatePct;
      facts.rent = {
        ...facts.rent,
        unitCount: leaseOccSummary.total,
        occupiedCount: leaseOccSummary.leased + leaseOccSummary.ownerUse,
        ...(leaseOccSummary.ownerUse > 0 ? { ownerOccupiedCount: leaseOccSummary.ownerUse } : {}),
        vacantCount: leaseOccSummary.vacant,
        occupancyRatePct: occPct,
      };
    }

    // Align Cap Rate / NOI / Gross Yield with FinancialCalculator / YieldSet SSoT when claims exist
    if (
      initialDoc?.financials ||
      initialDoc?.heroCard ||
      ssotSummary?.noi_krw != null ||
      ssotSummary?.noi_manwon != null
    ) {
      const yieldSet = buildYieldSetFromBody({
        ...(initialDoc || {}),
        asking_price_manwon: baseAskingManwon || undefined,
        floor_leases: normalizedLeaseRows || (initialDoc as any)?.floor_leases,
        ssot_summary: {
          ...ssotSummary,
          asking_price_manwon: ssotSummary?.asking_price_manwon ?? (baseAskingManwon || undefined),
          total_deposit_manwon: ssotSummary?.total_deposit_manwon ?? depositManwon,
          monthly_rent_total_krw:
            ssotSummary?.monthly_rent_total_krw ?? monthlyRentManwon * 10000,
        },
      });
      const heroNoiKrw =
        typeof hero?.noiBaseBil === "number" && Number.isFinite(hero.noiBaseBil)
          ? Math.round(hero.noiBaseBil * 1e8)
          : null;
      const heroCapPct =
        typeof hero?.capRateBase === "number" && Number.isFinite(hero.capRateBase)
          ? hero.capRateBase
          : null;
      facts.valuation = extractValuationFacts(
        facts.transaction.askingPriceKrw,
        facts.rent.depositTotalKrw,
        facts.rent.monthlyRentTotalKrw,
        facts.rent.maintenanceFeeMonthlyKrw,
        facts.transaction.expectedLoanKrw,
        4.5,
        {
          noiBaseKrw: yieldSet.noiBaseKrw ?? heroNoiKrw,
          capRatePct: yieldSet.noiCapRate ?? heroCapPct,
          grossYieldPct: yieldSet.grossYieldNetOfDeposit,
          grossYieldOnPricePct: yieldSet.grossYieldOnPrice,
          cashOnCashPct:
            typeof initialDoc?.financials?.leveragedYield === "number"
              ? initialDoc.financials.leveragedYield
              : null,
        }
      );
    }

    return buildBasicImDocument(facts);
  }, [initialDoc, ssotData, buildingId]);

  // Real previous version document ONLY when document.previousVersion history exists (zero synthetic v1 math)
  const v1Doc = useMemo<BasicImDocument | null>(() => {
    const prev = (initialDoc as any)?.previousVersion;
    if (!prev || typeof prev !== "object") return null;
    if (prev.basicImDocument && prev.basicImDocument.facts) {
      return prev.basicImDocument as BasicImDocument;
    }
    if ("schemaVersion" in prev && prev.schemaVersion === "3.0" && prev.facts) {
      return prev as BasicImDocument;
    }
    if (prev.facts && prev.facts.transaction) {
      return buildBasicImDocument(prev.facts as PureBuildingFacts);
    }
    return buildBasicImDocument(extractPureBuildingFacts(prev));
  }, [initialDoc]);

  // Active document switches between v2 (latest) and real v1 (when previousVersion exists)
  const rawBasicDoc = selectedVersion === "v1" && v1Doc ? v1Doc : v2Doc;
  const hiddenSectionSet = useMemo(() => {
    const SECTION_VISIBILITY_ALIASES: Record<string, string[]> = {
      property_overview: ["03_overview", "overview"],
      overview: ["03_overview", "property_overview"],
      "03_overview": ["overview", "property_overview"],
      location_access: ["04_location", "location"],
      location: ["04_location", "location_access"],
      "04_location": ["location", "location_access"],
      site_analysis: ["05_land", "land"],
      land: ["05_land", "site_analysis"],
      "05_land": ["land", "site_analysis"],
      lease_status: ["06_rentroll", "rentroll"],
      rentroll: ["06_rentroll", "lease_status"],
      "06_rentroll": ["rentroll", "lease_status"],
      income_analysis: ["07_yield", "yield"],
      yield: ["07_yield", "income_analysis"],
      "07_yield": ["yield", "income_analysis"],
      comparable_analysis: ["08_comps", "comps"],
      comps: ["08_comps", "comparable_analysis"],
      "08_comps": ["comps", "comparable_analysis"],
      photos: ["09_photos"],
      "09_photos": ["photos"],
      next_steps: ["10_contact", "contact"],
      disclaimer: ["10_contact", "contact"],
      contact: ["10_contact", "next_steps", "disclaimer"],
      "10_contact": ["contact", "next_steps", "disclaimer"],
    };
    const rawList = [
      ...(Array.isArray(initialDoc?.hiddenSections) ? initialDoc.hiddenSections : []),
      ...(Array.isArray((initialDoc as Record<string, unknown> | null)?.hidden_sections)
        ? ((initialDoc as Record<string, unknown>).hidden_sections as unknown[])
        : []),
    ];
    const expanded = new Set<string>();
    for (const v of rawList) {
      if (typeof v !== "string" || !v.trim()) continue;
      const key = v.trim();
      expanded.add(key);
      for (const alias of SECTION_VISIBILITY_ALIASES[key] ?? []) {
        expanded.add(alias);
      }
    }
    return expanded;
  }, [initialDoc]);

  const basicDoc = useMemo<BasicImDocument>(() => {
    if (hiddenSectionSet.size === 0 || !Array.isArray(rawBasicDoc.sections)) {
      return rawBasicDoc;
    }
    return {
      ...rawBasicDoc,
      sections: rawBasicDoc.sections.filter(
        (sec) => !hiddenSectionSet.has(sec.id) && !hiddenSectionSet.has(sec.sectionType)
      ),
    };
  }, [rawBasicDoc, hiddenSectionSet]);

  const docHash = basicDoc.docHash;

  // Realtime updates
  useDealcardRealtimeSync(buildingId, {
    onContentMutated: () => {},
  });

  // [P0-SEC / SEC-7] PWA Service Worker scoped registration & root cleanup
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      const sw = navigator.serviceWorker;
      sw.getRegistrations()
        .then((regs) =>
          Promise.all(
            regs
              .filter((reg) => {
                const scriptURL = (reg.active || reg.waiting || reg.installing)?.scriptURL ?? "";
                return new URL(reg.scope).pathname === "/" && scriptURL.endsWith("/sw-im.js");
              })
              .map((reg) => reg.unregister()),
          ),
        )
        .catch(() => undefined)
        .then(() => sw.register("/sw-im.js", { scope: "/im-lite/" }))
        .catch((err) => {
          console.warn("[mobile-im-viewer]", err);
        });
    }
  }, []);

  // Track sections via IntersectionObserver
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const secId = entry.target.getAttribute("data-section-id");
            if (secId) {
              setActiveSectionId(secId);
            }
          }
        });
      },
      { threshold: 0.3 }
    );

    const sectionEls = document.querySelectorAll("[data-section-id]");
    sectionEls.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [basicDoc]);

  // Smooth scroll to section
  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const target = document.querySelector(`[data-section-id="${id}"]`);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Section data lookups from basicDoc
  const sectionsMap = useMemo(() => {
    const map = new Map<string, BasicImSection>();
    for (const sec of basicDoc.sections) {
      map.set(sec.id, sec);
      map.set(sec.sectionType, sec);
    }
    return map;
  }, [basicDoc]);

  const coverSec = sectionsMap.get("01_cover") || sectionsMap.get("cover");
  const summarySec = sectionsMap.get("02_summary") || sectionsMap.get("summary");
  const overviewSec = sectionsMap.get("03_overview") || sectionsMap.get("overview");
  const locationSec = sectionsMap.get("04_location") || sectionsMap.get("location");
  const landSec = sectionsMap.get("05_land") || sectionsMap.get("land");
  const rentrollSec = sectionsMap.get("06_rentroll") || sectionsMap.get("rentroll");
  const yieldSec = sectionsMap.get("07_yield") || sectionsMap.get("yield");
  const compsSec = sectionsMap.get("08_comps") || sectionsMap.get("comps");
  const photosSec = sectionsMap.get("09_photos") || sectionsMap.get("photos");
  const contactSec = sectionsMap.get("10_contact") || sectionsMap.get("contact");

  // [A1-02] Cover price & photo derivation
  const askingManwon =
    coverSec?.data?.askingPriceManwon ?? basicDoc.facts.transaction.askingPriceManwon ?? 0;
  const eok = askingManwon / 10000;
  const formattedEok = Number(eok.toFixed(1)).toLocaleString("ko-KR", {
    maximumFractionDigits: 1,
  });
  const priceLabel = `${formattedEok}억\u00A0원`;

  const coverPhotoUrl =
    coverSec?.data?.primaryPhotoUrl || basicDoc.facts.photos?.[0]?.url;
  const isSyntheticMapPhotoUrl = (rawUrl: unknown): boolean =>
    /\/api\/public\/map\/|map\.kakao\.com|vworld\.kr|maps\.googleapis\.com/i.test(String(rawUrl || ""));
  const hasRenderableCoverPhoto =
    Boolean(coverPhotoUrl) &&
    !coverImgFailed &&
    !isSyntheticMapPhotoUrl(coverPhotoUrl);
  useEffect(() => {
    setCoverImgFailed(false);
  }, [coverPhotoUrl]);

  // [A4-01] Rent roll rows derivation — 최고층 → 1층 → 지하층(PPTX·PDF 동일 정렬)
  const rawRentRows =
    rentrollSec?.data?.rows ||
    rentrollSec?.data?.units ||
    basicDoc.facts.rent.units ||
    [];
  const rentRows = useMemo(() => {
    if (!Array.isArray(rawRentRows)) return [];
    const filtered = isBrokerPreview
      ? rawRentRows
      : rawRentRows.filter((r: any) => {
          if (!r) return false;
          const rawSt = String(r.status || "").trim().toLowerCase();
          if (rawSt === "vacant" || rawSt === "owner" || rawSt === "jeonse" || rawSt === "unconfirmed") return true;
          const joinedMeta = `${String(r.tenantName || r.tenant_name || "")} ${String(r.note || r.remarks || "")} ${String(r.contract_scope || r.contractScope || "")} ${String(r.use || "")}`;
          const isMergedChildRow =
            rawSt === "merged_contract" ||
            /통합\s*포함|금액\s*합산|에\s*합산|〃/.test(joinedMeta);
          if (isMergedChildRow && String(r.floor || "").trim()) return true;
          const hasDep =
            (r.depositManwon !== undefined && r.depositManwon !== null && r.depositManwon !== "") ||
            (r.deposit_manwon !== undefined && r.deposit_manwon !== null && r.deposit_manwon !== "") ||
            (r.depositKrw !== undefined && r.depositKrw !== null && r.depositKrw !== "");
          const hasRent =
            (r.monthlyRentManwon !== undefined && r.monthlyRentManwon !== null && r.monthlyRentManwon !== "") ||
            (r.monthly_rent_manwon !== undefined && r.monthly_rent_manwon !== null && r.monthly_rent_manwon !== "") ||
            (r.rentKrw !== undefined && r.rentKrw !== null && r.rentKrw !== "");
          const depVal = Number(r.depositManwon ?? r.deposit_manwon ?? (Number(r.depositKrw) || 0) / 10000);
          const rentVal = Number(r.monthlyRentManwon ?? r.monthly_rent_manwon ?? (Number(r.rentKrw) || 0) / 10000);
          const hasEnteredZero =
            r.depositInputState === "entered" || r.monthlyRentInputState === "entered";
          if ((!hasDep && !hasRent) || (depVal <= 0 && rentVal <= 0 && !hasEnteredZero)) {
            return false;
          }
          return true;
        });
    if (filtered.length <= 1) return filtered;
    const rankFloor = (raw: unknown): number => {
      const s = String(raw ?? "").trim().toUpperCase();
      if (!s || /합계|총계|소계/.test(s)) return -9999;
      const b = s.match(/^(?:B|지하\s*)(\d+)/);
      if (b) return -Number(b[1]);
      const neg = s.match(/^-(\d+)$/);
      if (neg) return -Number(neg[1]);
      if (/^(?:RF|옥상|루프탑)/.test(s)) return 900;
      const ab = s.match(/^(\d+)\s*(?:F|층)?/);
      if (ab) return Number(ab[1]);
      return -500;
    };
    return [...filtered].sort(
      (a: any, b: any) => rankFloor(b?.floor) - rankFloor(a?.floor),
    );
  }, [rawRentRows, isBrokerPreview]);

  // [A4-05] Location, Land, Yield, Comps, Photos section data bindings
  const legacyLocationContent = useMemo(() => {
    if (!Array.isArray(initialDoc?.sections)) return undefined;
    const sec = initialDoc.sections.find((s: any) =>
      String(s?.type || s?.section_type || s?.sectionId || "").includes("location")
    );
    if (!sec?.content) return undefined;
    return String(sec.content)
      .split("\n")
      .map((line: string) =>
        line
          .replace(/^[#>*\-\s]+/, "")
          .replace(/#{1,6}\s*(?:입지\s*설명|교통\s*및\s*입지(?:\s*환경)?|물건\s*개요|토지\s*정보)\s*/g, "")
          .replace(/#{1,6}\s+/g, "")
          .replace(/\*\*/g, "")
          .trim(),
      )
      .filter(
        (line: string) =>
          line.length > 6 &&
          !line.startsWith("|") &&
          !/^소재지\s*[:：]/.test(line) &&
          !/^(?:입지\s*설명|교통\s*및\s*입지(?:\s*환경)?)$/.test(line),
      )
      .map((line: string) =>
        stripLotNumberForPublicCopy(line)
          .replace(/권역으로\s+([^.]+?)\s*형성된\s*권역입니다/g, "권역으로 $1 형성된 입지입니다"),
      )
      .slice(0, 3)
      .join(" · ");
  }, [initialDoc]);

  const memoTransportNote = String(
    (initialDoc as any)?.transportNote ||
      (initialDoc as any)?.ssotSummary?.transport_note ||
      (initialDoc as any)?.ssot_summary?.transport_note ||
      ""
  ).trim();
  const locationPoiList: string[] = Array.isArray(locationSec?.data?.poiList)
    ? locationSec.data.poiList
    : [];
  const stationPoiFallback =
    locationPoiList.find((p) => /(?:역|호선|선)\s*[^\n]*(?:m|도보)/.test(String(p || ""))) || "";
  const enrichedNearestStationFallback = (() => {
    const poiObj =
      (initialDoc as any)?.enrichment?.poi ||
      (initialDoc as any)?.body?.enrichment?.poi ||
      (initialDoc as any)?.poiData ||
      null;
    const ns = poiObj?.nearestStation;
    const stName = String(ns?.name || "").trim();
    const distM = Number(ns?.distanceM ?? 0);
    if (!stName) return "";
    // Merge lines from same-name nearby stations (e.g. 합정역 2호선 + 6호선 -> 합정역(2·6호선))
    const stationsArr: any[] = Array.isArray(poiObj?.stations) ? poiObj.stations : [];
    const baseName = stName.replace(/\s*\([^)]*\)|\s*\d+호선|\s*경의중앙선|\s*공항철도|\s*신분당선|\s*수인분당선/g, "").trim();
    const lineTokens = Array.from(
      new Set(
        [ns, ...stationsArr]
          .filter((s) => s && String(s.name || "").includes(baseName))
          .flatMap((s) => {
            const raw = `${String(s.name || "")} ${String(s.line || "")}`;
            return Array.from(raw.matchAll(/(\d+호선|신분당선|수인분당선|경의중앙선|공항철도|우이신설선|신림선)/g)).map(
              (m) => m[1],
            );
          }),
      ),
    );
    const mergedLineStr =
      lineTokens.length >= 2 && lineTokens.every((l) => /^\d+호선$/.test(l))
        ? `(${lineTokens.map((l) => l.replace(/호선$/, "")).join("·")}호선)`
        : lineTokens.length > 0
          ? `(${lineTokens.join("·")})`
          : "";
    const wMin =
      Number(ns?.walkMinutes) > 0
        ? Math.round(Number(ns.walkMinutes))
        : distM > 0
          ? walkMinutesOf(distM)
          : 0;
    const formattedName = mergedLineStr ? `${baseName}${mergedLineStr}` : stName;
    return wMin > 0
      ? `${formattedName} 도보 ${wMin}분${distM > 0 ? ` (약 ${Math.round(distM)}m)` : ""}`
      : formattedName;
  })();
  // ChatGPT T2-11 (R10): Treat '대중교통 확인 전' placeholder in stored section data as empty
  // so verified POI nearestStation (e.g. 강남역 538m · 도보 9분) or memoTransportNote takes precedence!
  const rawSectionTransport = String(locationSec?.data?.transportAccessibility || "").trim();
  const realSectionTransport =
    rawSectionTransport && !/대중교통\s*확인\s*전|현장\s*실사\s*시\s*확인/.test(rawSectionTransport)
      ? rawSectionTransport
      : "";
  const locationTransport =
    memoTransportNote ||
    realSectionTransport ||
    stationPoiFallback ||
    enrichedNearestStationFallback ||
    "대중교통 확인 전 · 현장 실사 시 확인";
  const locationRoad =
    (initialDoc as any)?.memoRoadContactNote ||
    (initialDoc as any)?.brokerExtras?.road_contact_note ||
    locationSec?.data?.roadConditions ||
    basicDoc.facts.land.roadConditions;

  const landAreaSqm = landSec?.data?.landAreaSqm ?? basicDoc.facts.land.landAreaSqm;
  const landAreaPyeong = landSec?.data?.landAreaPyeong ?? basicDoc.facts.land.landAreaPyeong;
  const landZoning = landSec?.data?.zoning || basicDoc.facts.land.zoning;
  const landTerrainShape =
    landSec?.data?.terrainShape || basicDoc.facts.land.terrainShape || "공적장부 확인 필요";
  const multiParcels: any[] = useMemo(() => {
    const raw =
      (initialDoc as any)?.parcels ||
      (initialDoc as any)?.ssotSummary?.parcels ||
      [];
    if (!Array.isArray(raw)) return [];
    // ChatGPT T2-03 (R10): When sub-parcel ledger areas conflict with adopted broker landAreaSqm,
    // strip conflicting per-parcel ledger areas so 332.10㎡ + 398.70㎡ never display under 141.23㎡.
    const adoptedLand = Number(landAreaSqm || 0);
    const sumSub = raw.reduce(
      (acc: number, p: any) => acc + (Number(p?.areaM2 ?? p?.areaSqm ?? p?.area_sqm ?? 0) || 0),
      0,
    );
    const hasSubConflict =
      raw.length >= 2 &&
      adoptedLand > 10 &&
      sumSub > 10 &&
      Math.abs(sumSub - adoptedLand) / Math.max(1, adoptedLand) >= 0.15;
    return raw.map((p: any) => {
      if (!p || typeof p !== "object") return p;
      if (hasSubConflict || p.areaConflictWithBrokerMemo) {
        const { areaM2: _a, areaSqm: _b, area_sqm: _c, ...rest } = p;
        return rest;
      }
      return p;
    });
  }, [initialDoc, landAreaSqm]);
  const landCategoryLabel =
    (initialDoc as any)?.ssotSummary?.land_category ||
    (initialDoc as any)?.ssotSummary?.jimok ||
    "대";
  const officialLandPriceWonSqm = Number(
    landSec?.data?.officialLandPriceWonSqm ?? basicDoc.facts.land.officialLandPriceWonSqm ?? 0
  );
  const officialLandPricePyeong = Number(
    landSec?.data?.officialLandPricePyeong ??
      basicDoc.facts.land.officialLandPricePyeong ??
      (officialLandPriceWonSqm > 0 ? Math.round(officialLandPriceWonSqm * 3.305785) : 0)
  );

  // SSoT Leased Rent-Roll & Occupancy summary (Rule 75: excluding 공실 and 사옥/자가사용 rows)
  const leasedRentRollSummary = useMemo(() => {
    if (!Array.isArray(rentRows) || rentRows.length === 0) return null;
    const normalized = rentRows.map((r: any) => {
      const rawText = [
        r?.lease_state,
        r?.leaseState,
        r?.tenant_type,
        r?.tenantType,
        r?.use,
        r?.tenantName,
        r?.tenant_name,
      ]
        .filter(Boolean)
        .join(" ");
      const hasFuture = /입주\s*예정|전환\s*예정|명도\s*후\s*사옥|사옥\s*사용\s*가능/i.test(rawText);
      const isVacant =
        r?.status === "vacant" ||
        r?.is_vacant === true ||
        r?.lease_state === "공실" ||
        /(?:^|[\s/()·])공실(?:$|[\s/()·])/.test(rawText);
      const depMan =
        r?.depositManwon !== undefined
          ? Number(r.depositManwon)
          : r?.deposit_manwon !== undefined
          ? Number(r.deposit_manwon)
          : Math.round((Number(r?.depositKrw) || 0) / 10000);
      const rentMan =
        r?.monthlyRentManwon !== undefined
          ? Number(r.monthlyRentManwon)
          : r?.rent_manwon !== undefined
          ? Number(r.rent_manwon)
          : Math.round((Number(r?.rentKrw) || 0) / 10000);
      const hasPositiveRent = Number(rentMan) > 0;
      const isOwner =
        !isVacant &&
        !hasFuture &&
        (r?.status === "owner" ||
          r?.lease_state === "자가사용" ||
          r?.lease_state === "자가" ||
          (!hasPositiveRent &&
            /(?:^|[\s/()·])(?:자가사용|자가|사옥)(?:$|[\s/()·])/.test(rawText)));
      return {
        ...r,
        lease_state: isVacant ? "공실" : isOwner ? "자가사용" : r?.lease_state,
        tenant_name: r?.tenantName ?? r?.tenant_name ?? r?.use ?? "",
        tenant_type: r?.tenantType ?? r?.tenant_type ?? r?.use ?? "",
        use: r?.use ?? r?.tenantName ?? r?.tenant_name ?? "",
        deposit_manwon: Number(depMan) || 0,
        rent_manwon: Number(rentMan) || 0,
        monthly_rent_manwon: Number(rentMan) || 0,
      };
    });
    return {
      sums: sumLeasedRentRoll(normalized),
      occupancy: summarizeLeaseOccupancy(normalized),
    };
  }, [rentRows]);

  const monthlyRentDisplayManwon =
    leasedRentRollSummary != null
      ? leasedRentRollSummary.sums.monthlyRentManwon
      : basicDoc.facts.rent.monthlyRentTotalManwon;

  const ssotYieldSet = useMemo(() => {
    const mergedSsotSummary = {
      ...(ssotData && typeof ssotData === "object" ? ssotData : {}),
      ...((initialDoc as any)?.ssot_summary || (initialDoc as any)?.ssotSummary || {}),
    } as Record<string, any>;
    const hasExplicitSsotNoi =
      mergedSsotSummary.noi_krw != null || mergedSsotSummary.noi_manwon != null;
    if (!initialDoc?.financials && !initialDoc?.heroCard && !hasExplicitSsotNoi) return null;
    return buildYieldSetFromBody({
      ...(initialDoc || {}),
      asking_price_manwon: askingManwon || undefined,
      ssot_summary: {
        ...mergedSsotSummary,
        asking_price_manwon: mergedSsotSummary?.asking_price_manwon ?? (askingManwon || undefined),
        total_deposit_manwon:
          mergedSsotSummary?.total_deposit_manwon ??
          (leasedRentRollSummary?.sums.depositManwon ?? basicDoc.facts.rent.depositTotalManwon),
        monthly_rent_total_krw:
          mergedSsotSummary?.monthly_rent_total_krw ?? monthlyRentDisplayManwon * 10000,
      },
    });
  }, [initialDoc, ssotData, askingManwon, leasedRentRollSummary, basicDoc.facts.rent.depositTotalManwon, monthlyRentDisplayManwon]);

  const annualRentKrw =
    leasedRentRollSummary != null
      ? leasedRentRollSummary.sums.monthlyRentManwon * 12 * 10000
      : yieldSec?.data?.annualRentKrw ?? basicDoc.facts.rent.annualRentKrw ?? 0;
  const netAnnualOperatingIncomeKrw =
    ssotYieldSet?.noiBaseKrw ??
    (typeof initialDoc?.heroCard?.noiBaseBil === "number"
      ? Math.round(initialDoc.heroCard.noiBaseBil * 1e8)
      : undefined) ??
    yieldSec?.data?.netAnnualOperatingIncomeKrw ??
    basicDoc.facts.valuation.netAnnualOperatingIncomeKrw ??
    0;
  const capRatePct =
    ssotYieldSet?.noiCapRate ??
    (typeof initialDoc?.heroCard?.capRateBase === "number"
      ? initialDoc.heroCard.capRateBase
      : undefined) ??
    yieldSec?.data?.capRatePct ??
    basicDoc.facts.valuation.capRatePct ??
    0;
  const estimatedEquityKrw =
    (typeof initialDoc?.financials?.equityRequired === "number"
      ? Math.round(initialDoc.financials.equityRequired * 1e8)
      : undefined) ??
    (typeof initialDoc?.heroCard?.equityRequiredBil === "number"
      ? Math.round(initialDoc.heroCard.equityRequiredBil * 1e8)
      : undefined) ??
    yieldSec?.data?.estimatedEquityKrw ??
    basicDoc.facts.transaction.estimatedEquityKrw;
  const occupancyRatePct =
    leasedRentRollSummary?.occupancy.vacancyPct != null
      ? Math.max(0, Math.round((100 - leasedRentRollSummary.occupancy.vacancyPct) * 10) / 10)
      : typeof initialDoc?.heroCard?.occPct === "number"
      ? initialDoc.heroCard.occPct
      : yieldSec?.data?.occupancyRatePct ?? basicDoc.facts.rent.occupancyRatePct;
  const pricePerPyeongLandWon = Number(
    yieldSec?.data?.pricePerPyeongLandWon ??
      basicDoc.facts.transaction.pricePerPyeongLandWon ??
      0
  );
  const pricePerPyeongGfaWon = Number(
    yieldSec?.data?.pricePerPyeongGfaWon ??
      basicDoc.facts.transaction.pricePerPyeongGfaWon ??
      0
  );

  const compsList: any[] = compsSec?.data?.comparableTransactions || [];
  const expectedRentRows = useMemo<any[]>(() => {
    const raw =
      (initialDoc as any)?.expected_rent_roll ??
      (initialDoc as any)?.expectedRentRoll ??
      (ssotData as any)?.expected_rent_roll ??
      [];
    return Array.isArray(raw) ? raw : [];
  }, [initialDoc, ssotData]);
  const cadastralImageUrl = useMemo(() => {
    const rawUrl =
      (initialDoc as any)?.enrichment?.cadastralMapImage ??
      (ssotData as any)?.enrichment?.cadastralMapImage ??
      (initialDoc as any)?.cadastralMapImage;
    const trimmed = typeof rawUrl === "string" && rawUrl.trim().length > 0 ? rawUrl.trim() : "";
    if (!trimmed) return "";
    const hideAddressFlag = extractImDisclosurePolicyFromBody(
      initialDoc as Record<string, unknown> | null,
    ).hideAddressDetail;
    // 공개 열람본(블라인드)에서는 URL 쿼리의 19자리 PNU(지번 노출) 대신 buildingId 프록시를 사용
    if (
      !isBrokerPreview &&
      hideAddressFlag &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(buildingId) &&
      trimmed.includes("/api/public/map/cadastral") &&
      /[?&]pnu=/i.test(trimmed)
    ) {
      return `/api/public/map/cadastral?buildingId=${encodeURIComponent(buildingId)}`;
    }
    return trimmed;
  }, [initialDoc, ssotData, isBrokerPreview, buildingId]);
  useEffect(() => {
    setCadastralImgFailed(false);
  }, [cadastralImageUrl]);
  const visibleChips = useMemo(() => {
    let bodyIdx = 0;
    return CANONICAL_SECTION_CHIPS.filter((c) => c.id !== "08_comps" || compsList.length > 0).map(
      (c) => {
        if (c.id === "01_cover") {
          return { id: c.id, no: "표지", label: "표지" };
        }
        bodyIdx += 1;
        const no = String(bodyIdx).padStart(2, "0");
        return { id: c.id, no, label: `${no} ${c.label}` };
      },
    );
  }, [compsList.length]);
  const sectionNoById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of visibleChips) map[c.id] = c.no;
    return map;
  }, [visibleChips]);
  const expectedYieldPct = useMemo(() => {
    const stabVal = ssotYieldSet?.stabilized?.value;
    if (typeof stabVal === "number" && Number.isFinite(stabVal) && stabVal > 0 && stabVal <= 25) {
      return stabVal;
    }
    if (expectedRentRows.length === 0 || askingManwon <= 0) return 0;
    let depMan = 0;
    let rentMan = 0;
    for (const r of expectedRentRows) {
      const statusRaw = String(r?.status ?? r?.lease_state ?? r?.leaseState ?? "")
        .trim()
        .toLowerCase();
      if (
        r?.isVacant ||
        r?.is_vacant ||
        statusRaw === "vacant" ||
        statusRaw === "owner" ||
        statusRaw === "공실" ||
        statusRaw === "자가사용" ||
        statusRaw === "자가"
      ) {
        continue;
      }
      const d = Number(r?.depositManwon ?? r?.deposit_manwon ?? (Number(r?.depositKrw ?? r?.deposit_krw) || 0) / 10000);
      const m = Number(
        r?.monthlyRentManwon ??
          r?.monthly_rent_manwon ??
          r?.rent_manwon ??
          r?.monthlyRent ??
          (Number(r?.rentKrw ?? r?.monthly_rent_krw ?? r?.rent_krw) || 0) / 10000
      );
      if (Number.isFinite(d) && d > 0) depMan += d;
      if (Number.isFinite(m) && m > 0) rentMan += m;
    }
    const denom = askingManwon - depMan;
    if (denom <= 0 || rentMan <= 0) return 0;
    const rawPct = ((rentMan * 12) / denom) * 100;
    return rawPct <= 25 ? Number(rawPct.toFixed(2)) : 0;
  }, [ssotYieldSet, expectedRentRows, askingManwon]);
  const verifiedLedgerBasis = useMemo(() => {
    const snap = (initialDoc as any)?.blindSnapshot ?? null;
    const pnuCandidates = [
      basicDoc.facts.land.pnu,
      (initialDoc as any)?.pnu,
      (initialDoc as any)?.ssotSummary?.pnu,
      (initialDoc as any)?.ssot_summary?.pnu,
      (initialDoc as any)?.enrichment?.pnu,
      (ssotData as any)?.pnu,
    ];
    const hasValidPnu =
      Boolean(snap?.hasValidPnu) ||
      pnuCandidates.some(
        (v) => typeof v === "string" && /^\d{19}$/.test(v.trim())
      );

    const brObj =
      (initialDoc as any)?.enrichment?.buildingRegister ||
      (initialDoc as any)?.buildingRegister ||
      (ssotData as any)?.enrichment?.buildingRegister;
    const hasBuildingRegister = Boolean(
      snap?.hasBuildingRegister ||
        (brObj &&
          typeof brObj === "object" &&
          (Number(brObj.totalArea || brObj.total_gross_area_sqm || 0) > 0 ||
            Number(brObj.grndFlrCnt || brObj.floors_above || 0) > 0 ||
            Boolean(brObj.mainPurpsCdNm || brObj.useAprDay))) ||
        (initialDoc as any)?.ssotSummary?.building_register_verified === true ||
        (initialDoc as any)?.ssot_summary?.building_register_verified === true
    );

    const hasOfficialLandPrice =
      officialLandPriceWonSqm > 0 ||
      Number((initialDoc as any)?.enrichment?.officialLandPrice?.pricePerSqm || 0) > 0 ||
      Number((initialDoc as any)?.enrichment?.landPriceHistory?.latestPricePerSqm || 0) > 0;

    const hasVerifiedComps = Array.isArray(compsList) && compsList.length > 0;

    const hasOnlyUnconfirmedRentRows =
      rentRows.length > 0 &&
      rentRows.every((r: any) => {
        const rawSt = String(r?.status || "").trim().toLowerCase();
        if (rawSt === "unconfirmed") return true;
        if (rawSt === "vacant" || rawSt === "owner" || rawSt === "jeonse") return false;
        const dep = Number(r?.depositManwon ?? r?.deposit_manwon ?? r?.depositKrw ?? 0);
        const rent = Number(r?.monthlyRentManwon ?? r?.monthly_rent_manwon ?? r?.rentKrw ?? 0);
        return dep <= 0 && rent <= 0;
      });
    const rawZoning = String(
      landSec?.data?.zoning || basicDoc.facts.land.zoning || ""
    ).trim();
    const ledgerState = resolveLedgerVerificationState({
      ledgerApplied:
        (initialDoc as any)?.ledgerApplied === false ||
        (initialDoc as any)?.body?.ledgerApplied === false ||
        (ssotData as any)?.ledgerApplied === false
          ? false
          : undefined,
      hasUnresolvedConflict: Boolean(
        (initialDoc as any)?.ledgerConflictCandidate ||
          (initialDoc as any)?.body?.ledgerConflictCandidate ||
          (ssotData as any)?.ledgerConflictCandidate,
      ),
      hasOnlyUnconfirmedRentRows,
      zoning: rawZoning,
      hasLandUsePlan: Boolean(
        snap?.hasLandUsePlan ||
          (initialDoc as any)?.enrichment?.landUsePlan ||
          (ssotData as any)?.enrichment?.landUsePlan,
      ),
      hasOfficialLandPrice,
      hasVerifiedComps,
      hasBuildingRegister,
    });
    if (ledgerState.status !== "verified") {
      return { verified: false, hasBuildingRegister, summary: "" };
    }
    const { hasLandUsePlan } = ledgerState;

    const sources: string[] = [];
    if (hasBuildingRegister) sources.push("건축물대장");
    if (hasValidPnu) sources.push("토지대장");
    if (hasLandUsePlan) sources.push("토지이용계획");
    if (hasOfficialLandPrice) sources.push("공시지가");
    if (hasVerifiedComps) sources.push("인근 실거래");

    const rawDateCandidates = [
      (initialDoc as any)?.approvedAt,
      (initialDoc as any)?.updatedAt,
      (initialDoc as any)?.updated_at,
      (initialDoc as any)?.generatedAt,
      (initialDoc as any)?.createdAt,
      (initialDoc as any)?.created_at,
      basicDoc.metadata.generatedAt,
    ];
    let formattedDate = "";
    for (const candidate of rawDateCandidates) {
      if (typeof candidate === "string" && candidate.trim()) {
        const trimmed = candidate.trim();
        const bare = trimmed.match(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$/);
        if (bare) {
          formattedDate = `${bare[1]}.${bare[2]}.${bare[3]}`;
          break;
        }
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) {
          const kst = new Date(parsed.getTime() + 9 * 3600_000);
          const yyyy = kst.getUTCFullYear();
          const mm = String(kst.getUTCMonth() + 1).padStart(2, "0");
          const dd = String(kst.getUTCDate()).padStart(2, "0");
          formattedDate = `${yyyy}.${mm}.${dd}`;
          break;
        }
      }
    }

    const sourceText = sources.length > 0 ? `${sources.join("·")} 대조` : "공적장부 대조";
    return {
      verified: true,
      hasBuildingRegister,
      hasVerifiedComps,
      summary: formattedDate ? `${sourceText} (${formattedDate} 기준)` : sourceText,
    };
  }, [basicDoc.facts.land.pnu, basicDoc.metadata.generatedAt, initialDoc, ssotData, officialLandPriceWonSqm, compsList]);
  const hasVerifiedPublicLedger = verifiedLedgerBasis.verified;
  const subjectLandPricePerPyeongWon = Number(
    compsSec?.data?.subjectLandPricePerPyeongWon ?? pricePerPyeongLandWon
  );
  const subjectGfaPricePerPyeongWon = Number(
    compsSec?.data?.subjectGfaPricePerPyeongWon ?? pricePerPyeongGfaWon
  );

  const rawSectionPhotos =
    photosSec?.data?.photos || basicDoc.facts.photos || initialDoc?.photos || [];
  const galleryPhotos = useMemo(() => {
    return (Array.isArray(rawSectionPhotos) ? rawSectionPhotos : [])
      .filter((p: any) => {
        const u = typeof p === "string" ? p : p?.url;
        return Boolean(u) && !isSyntheticMapPhotoUrl(u);
      })
      .map((p: any, idx: number) => normalizeViewerGalleryPhoto(p, idx));
  }, [rawSectionPhotos]);
  const handoverCondition =
    (basicDoc.facts.transaction as any)?.handoverCondition ||
    photosSec?.data?.handoverCondition ||
    "";

  const legacyCustomSections = useMemo<MobileIMSection[]>(() => {
    if (
      !initialDoc ||
      initialDoc.basicImDocument ||
      ("schemaVersion" in initialDoc && initialDoc.schemaVersion === "3.0") ||
      !Array.isArray(initialDoc.sections)
    ) {
      return [];
    }
    return (initialDoc.sections as MobileIMSection[]).filter(
      (s: any) =>
        s &&
        typeof s.sectionId === "string" &&
        !hiddenSectionSet.has(s.sectionId) &&
        !hiddenSectionSet.has(s.id) &&
        !hiddenSectionSet.has(s.section_type) &&
        !CANONICAL_SECTION_CHIPS.some((c) => c.id === s.sectionId),
    );
  }, [initialDoc, hiddenSectionSet]);

  const isIncomeSectionLocked = useMemo(
    () =>
      legacyCustomSections.some(
        (s) => (s.sectionId === "income_analysis" || s.sectionId === "04_finance") && Boolean(s.locked),
      ),
    [legacyCustomSections],
  );

  const [openLegacySections, setOpenLegacySections] = useState<Record<string, boolean>>(() => {
    const first = Array.isArray(initialDoc?.sections) ? initialDoc.sections[0]?.sectionId : undefined;
    return first ? { [first]: true, income_analysis: true } : { income_analysis: true };
  });

  // [A2-02] Sanitized per-field broker contact info (never let a placeholder in one layer shadow real profile fields)
  const contactBrokerObj = contactSec?.data?.brokerOffice;
  const factsBrokerObj = basicDoc.facts.brokerOffice as Record<string, any> | undefined;
  const initialBrokerProfile = (initialDoc as any)?.brokerProfile;
  const legacyBrokerContact = (initialDoc as any)?.broker_contact;
  const topBrokerObj = initialDoc?.broker;
  const ssotBrokerProfileObj =
    (ssotData as any)?.brokerProfile ||
    (ssotData as any)?.broker ||
    (ssotData as any)?.broker_office;

  const realBrokerOfficeName =
    cleanViewerBrokerField(contactBrokerObj?.name, "officeName") ||
    cleanViewerBrokerField(contactBrokerObj?.office, "officeName") ||
    cleanViewerBrokerField(contactBrokerObj?.company, "officeName") ||
    cleanViewerBrokerField(contactBrokerObj?.officeName, "officeName") ||
    cleanViewerBrokerField(factsBrokerObj?.name, "officeName") ||
    cleanViewerBrokerField(factsBrokerObj?.company, "officeName") ||
    cleanViewerBrokerField(initialBrokerProfile?.company, "officeName") ||
    cleanViewerBrokerField(initialBrokerProfile?.officeName, "officeName") ||
    cleanViewerBrokerField(initialBrokerProfile?.office_name, "officeName") ||
    cleanViewerBrokerField(legacyBrokerContact?.brokerageName, "officeName") ||
    cleanViewerBrokerField(topBrokerObj?.company, "officeName") ||
    cleanViewerBrokerField(topBrokerObj?.office, "officeName") ||
    cleanViewerBrokerField(topBrokerObj?.officeName, "officeName") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.company, "officeName") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.officeName, "officeName") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.name, "officeName") ||
    cleanViewerBrokerField((ssotData as any)?.broker_company, "officeName") ||
    cleanViewerBrokerField((ssotData as any)?.office_name, "officeName");
  const brokerOfficeName = realBrokerOfficeName || "전담 중개사무소";

  const realBrokerRepresentative =
    // Explicit statutory representativeName / representative_name / representative (never fall back to displayName)
    cleanViewerBrokerField(topBrokerObj?.representativeName, "name") ||
    cleanViewerBrokerField(topBrokerObj?.representative_name, "name") ||
    cleanViewerBrokerField(initialBrokerProfile?.representativeName, "name") ||
    cleanViewerBrokerField(initialBrokerProfile?.representative_name, "name") ||
    cleanViewerBrokerField(contactBrokerObj?.representativeName, "name") ||
    cleanViewerBrokerField(contactBrokerObj?.representative_name, "name") ||
    cleanViewerBrokerField(factsBrokerObj?.representativeName, "name") ||
    cleanViewerBrokerField(factsBrokerObj?.representative_name, "name") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.representativeName, "name") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.representative_name, "name") ||
    cleanViewerBrokerField(legacyBrokerContact?.representativeName, "name") ||
    cleanViewerBrokerField(legacyBrokerContact?.representative_name, "name") ||
    cleanViewerBrokerField((ssotData as any)?.representative_name, "name") ||
    cleanViewerBrokerField(contactBrokerObj?.representative, "name") ||
    cleanViewerBrokerField(factsBrokerObj?.representative, "name");
  const realBrokerAssignee =
    cleanViewerBrokerField(topBrokerObj?.displayName, "name") ||
    cleanViewerBrokerField(topBrokerObj?.name, "name") ||
    cleanViewerBrokerField(initialBrokerProfile?.displayName, "name") ||
    cleanViewerBrokerField(initialBrokerProfile?.display_name, "name") ||
    cleanViewerBrokerField(contactBrokerObj?.displayName, "name") ||
    cleanViewerBrokerField(contactBrokerObj?.brokerName, "name") ||
    cleanViewerBrokerField(legacyBrokerContact?.brokerName, "name") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.displayName, "name") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.display_name, "name");

  const realBrokerRegistrationNo =
    cleanViewerBrokerField(contactBrokerObj?.registrationNo, "regNo") ||
    cleanViewerBrokerField(contactBrokerObj?.officeRegNumber, "regNo") ||
    cleanViewerBrokerField(contactBrokerObj?.office_reg_number, "regNo") ||
    cleanViewerBrokerField(factsBrokerObj?.registrationNo, "regNo") ||
    cleanViewerBrokerField(factsBrokerObj?.officeRegNumber, "regNo") ||
    cleanViewerBrokerField(factsBrokerObj?.office_reg_number, "regNo") ||
    cleanViewerBrokerField(initialBrokerProfile?.registrationNo, "regNo") ||
    cleanViewerBrokerField(initialBrokerProfile?.officeRegNumber, "regNo") ||
    cleanViewerBrokerField(initialBrokerProfile?.office_reg_number, "regNo") ||
    cleanViewerBrokerField(legacyBrokerContact?.registrationNo, "regNo") ||
    cleanViewerBrokerField(legacyBrokerContact?.officeRegNumber, "regNo") ||
    cleanViewerBrokerField(topBrokerObj?.registrationNo, "regNo") ||
    cleanViewerBrokerField(topBrokerObj?.officeRegNumber, "regNo") ||
    cleanViewerBrokerField(topBrokerObj?.office_reg_number, "regNo") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.registrationNo, "regNo") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.officeRegNumber, "regNo") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.office_reg_number, "regNo") ||
    cleanViewerBrokerField((ssotData as any)?.office_reg_number, "regNo");
  const brokerRegistrationNo = realBrokerRegistrationNo || "-";

  const realBrokerOfficeAddress =
    cleanViewerBrokerField(contactBrokerObj?.officeAddress, "address") ||
    cleanViewerBrokerField(contactBrokerObj?.office_address, "address") ||
    cleanViewerBrokerField(contactBrokerObj?.address, "address") ||
    cleanViewerBrokerField(factsBrokerObj?.officeAddress, "address") ||
    cleanViewerBrokerField(factsBrokerObj?.office_address, "address") ||
    cleanViewerBrokerField(factsBrokerObj?.address, "address") ||
    cleanViewerBrokerField(initialBrokerProfile?.officeAddress, "address") ||
    cleanViewerBrokerField(initialBrokerProfile?.office_address, "address") ||
    cleanViewerBrokerField(initialBrokerProfile?.address, "address") ||
    cleanViewerBrokerField(legacyBrokerContact?.officeAddress, "address") ||
    cleanViewerBrokerField(legacyBrokerContact?.office_address, "address") ||
    cleanViewerBrokerField(legacyBrokerContact?.address, "address") ||
    cleanViewerBrokerField(topBrokerObj?.officeAddress, "address") ||
    cleanViewerBrokerField(topBrokerObj?.office_address, "address") ||
    cleanViewerBrokerField(topBrokerObj?.address, "address") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.officeAddress, "address") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.office_address, "address") ||
    cleanViewerBrokerField((ssotData as any)?.office_address, "address") ||
    cleanViewerBrokerField((ssotData as any)?.officeAddress, "address");

  const realBrokerPhone =
    cleanViewerBrokerField(contactBrokerObj?.phone, "phone") ||
    cleanViewerBrokerField(factsBrokerObj?.phone, "phone") ||
    cleanViewerBrokerField(initialBrokerProfile?.phone, "phone") ||
    cleanViewerBrokerField(legacyBrokerContact?.brokerPhone, "phone") ||
    cleanViewerBrokerField(topBrokerObj?.phone, "phone") ||
    cleanViewerBrokerField(ssotBrokerProfileObj?.phone, "phone") ||
    cleanViewerBrokerField((ssotData as any)?.broker_phone, "phone");
  const brokerPhone = realBrokerPhone || "-";
  const isMissingBrokerContact =
    !realBrokerOfficeName ||
    !realBrokerRepresentative ||
    !realBrokerPhone ||
    !realBrokerRegistrationNo ||
    !realBrokerOfficeAddress;
  const contactDisclaimer =
    contactSec?.data?.disclaimer ||
    initialDoc?.disclaimer ||
    "본 자료는 고객 검토용으로 작성되었으며 법적 구속력을 갖지 않습니다.";

  // [A2-05] Version diff delta in 억 원 (only meaningful when real v1Doc exists)
  const diffEok = v1Doc
    ? (
        ((v2Doc.facts.transaction.askingPriceManwon || 0) -
          (v1Doc.facts.transaction.askingPriceManwon || 0)) /
        10000
      ).toFixed(1)
    : "0.0";

  const realKakaoChannelUrl = useMemo(() => {
    const candidates = [
      (contactBrokerObj as any)?.kakaoChannelUrl,
      (contactBrokerObj as any)?.kakaoUrl,
      (initialBrokerProfile as any)?.kakaoChannelUrl,
      (initialBrokerProfile as any)?.kakaoUrl,
      (topBrokerObj as any)?.kakaoChannelUrl,
      (topBrokerObj as any)?.kakaoUrl,
      (topBrokerObj as any)?.kakao_url,
      (ssotBrokerProfileObj as any)?.kakaoChannelUrl,
      (ssotBrokerProfileObj as any)?.kakaoUrl,
      (initialDoc as any)?.kakaoChannelUrl,
      (initialDoc as any)?.kakaoUrl,
    ];
    for (const c of candidates) {
      if (isExplicitKakaoChannelUrl(c)) return c.trim();
    }
    return null;
  }, [
    contactBrokerObj,
    initialBrokerProfile,
    topBrokerObj,
    ssotBrokerProfileObj,
    initialDoc,
  ]);

  const isRevoked = Boolean((initialDoc as any)?.isRevoked);
  const correctionNotice = (initialDoc as any)?.correctionNotice as
    | { message: string; updatedAt?: string }
    | null
    | undefined;

  const viewerDualAddr = useMemo(() => {
    const ssotSummaryObj = (initialDoc as any)?.ssotSummary || (initialDoc as any)?.ssot_summary || {};
    const enrichObj = (initialDoc as any)?.enrichment || (ssotData as any)?.enrichment || {};
    const layersObj = (ssotData as any)?.layers || {};
    const rawPrimaryAddr =
      overviewSec?.data?.address ||
      coverSec?.data?.address ||
      basicDoc.facts.address ||
      basicDoc.metadata.address ||
      "";
    const roadCandidate =
      ssotSummaryObj?.road_address ||
      ssotSummaryObj?.roadAddress ||
      (initialDoc as any)?.roadAddress ||
      (initialDoc as any)?.road_address ||
      (ssotData as any)?.road_address ||
      enrichObj?.buildingRegister?.newPlatPlc ||
      rawPrimaryAddr;
    const jibunCandidate =
      ssotSummaryObj?.jibun_address ||
      ssotSummaryObj?.jibunAddress ||
      (initialDoc as any)?.jibunAddress ||
      (initialDoc as any)?.jibun_address ||
      (ssotData as any)?.jibun_address ||
      (ssotData as any)?.raw_address ||
      layersObj?.location?.raw_address ||
      layersObj?.location?.address ||
      enrichObj?.buildingRegister?.platPlc ||
      rawPrimaryAddr;
    const pnuCandidate =
      ssotSummaryObj?.pnu ||
      (initialDoc as any)?.pnu ||
      (ssotData as any)?.pnu ||
      layersObj?.location?.pnu ||
      layersObj?.location?.canonical_pnu ||
      enrichObj?.buildingRegister?.mainPnu;
    return resolveDualLineAddress({
      roadAddress: roadCandidate,
      jibunAddress: jibunCandidate,
      pnu: pnuCandidate,
      parcelCount: multiParcels.length >= 2 ? multiParcels.length : undefined,
      landUsePlan: enrichObj?.landUsePlan,
      buildingRegister: enrichObj?.buildingRegister,
    });
  }, [initialDoc, ssotData, overviewSec, coverSec, basicDoc, multiParcels.length]);

  const disclosurePolicy = useMemo(
    () => extractImDisclosurePolicyFromBody(initialDoc as Record<string, unknown> | null),
    [initialDoc]
  );
  const blindSnap = disclosurePolicy.hideAddressDetail
    ? ((initialDoc as any)?.blindSnapshot ?? null)
    : null;

  const rawCanonicalDisplayAddress =
    viewerDualAddr.singleLine ||
    overviewSec?.data?.address ||
    coverSec?.data?.address ||
    basicDoc.facts.address ||
    basicDoc.metadata.address;

  const canonicalDisplayAddress = disclosurePolicy.hideAddressDetail
    ? maskImAddressToDong(rawCanonicalDisplayAddress, disclosurePolicy)
    : rawCanonicalDisplayAddress;

  const rawMapAddressQuery =
    viewerDualAddr.fullJibunLine ||
    viewerDualAddr.roadLine ||
    rawCanonicalDisplayAddress ||
    "";

  const verifiedMapAddressQuery = disclosurePolicy.hideAddressDetail
    ? maskImAddressToDong(rawMapAddressQuery, disclosurePolicy)
    : rawMapAddressQuery;

  const resolvedDisplayPolicy = resolveImDisclosurePolicy(
    disclosurePolicy ?? (initialDoc as any)?.disclosurePolicy ?? (basicDoc as any)?.disclosurePolicy
  );
  const toCustomerSafeTitle = (raw?: string | null): string => {
    const src = String(raw || "").trim();
    const fallback = `${canonicalDisplayAddress || initialDoc?.areaSignal || ""} ${initialDoc?.assetType || "빌딩"}`.trim();
    if (!src) return fallback;
    const masked = formatImPublicTitle(
      maskImAddressToDong(src, resolvedDisplayPolicy),
      resolvedDisplayPolicy,
    ).replace(/빌딩(?:\s+빌딩)+/g, "빌딩");
    return !masked || masked === "빌딩" ? fallback : masked;
  };
  const headerDisplayTitle = toCustomerSafeTitle(basicDoc.metadata.title);
  const coverDisplayTitle = toCustomerSafeTitle(coverSec?.data?.title || basicDoc.metadata.title);

  if (isRevoked) {
    return (
      <div
        className="min-h-screen bg-[#F3F2EE] text-[#0F172A] flex items-center justify-center px-4 py-12"
        data-testid="revoked-im-screen"
      >
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#CBD5E1] p-6 sm:p-8 text-center space-y-4 shadow-md">
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#F1F5F9] text-[#334155] rounded-full font-extrabold text-sm">
            🔒 열람 기간 만료 · 최신 자료 안내
          </div>
          <h1 className="text-2xl font-black text-[#0F172A] leading-snug">
            매물 조건 업데이트로 이전 안내 링크의 열람이 종료되었습니다
          </h1>
          <p className="text-base text-[#475569] leading-relaxed">
            매매 조건 변경 또는 최신 자료 반영에 따라 기존 공유 링크는 더 이상 열람하실 수 없습니다. 최신 매물 제안서는 담당 공인중개사에게 편하게 요청해 주세요.
          </p>
          <div className="p-4 bg-[#FAF9F5] rounded-2xl border border-[#E2E8F0] text-left space-y-1 text-sm">
            <p className="font-bold text-[#0F172A]">
              담당: {realBrokerRepresentative || realBrokerAssignee || "담당 공인중개사"} ({brokerOfficeName})
            </p>
            {brokerPhone && brokerPhone !== "-" && (
              <p className="text-[#475569]">연락처: {brokerPhone}</p>
            )}
          </div>
          <PhoneActionButton
            phone={brokerPhone}
            variant="inline"
            callLabel="📞 담당 중개사에게 최신본 요청하기"
            callClassName="w-full sm:flex-1 min-h-[48px] px-4 bg-[#0F172A] text-white font-bold rounded-xl flex items-center justify-center gap-2 hover:bg-[#1E293B] cursor-pointer text-base"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#F3F2EE] text-[#0F172A] font-sans selection:bg-[#1D4ED8] selection:text-white pb-[calc(108px+env(safe-area-inset-bottom))] [[data-font-scale=xlarge]_&]:pb-[calc(116px+env(safe-area-inset-bottom))] scroll-pb-28 overflow-x-hidden"
      data-testid="mobile-im-viewer"
    >
      {/* ── Top Header Bar & Version Switcher ── */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-[#CBD5E1] shadow-xs no-print">
        <div className="max-w-2xl mx-auto px-3 sm:px-4 py-2 flex flex-nowrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {isBrokerPreview ? (
              <>
                <Link
                  href="/broker/w/im"
                  className="text-sm font-bold text-[#475569] hover:text-[#0F172A] flex items-center gap-0.5 shrink-0"
                >
                  ‹ IM
                </Link>
                <span className="text-[#CBD5E1] shrink-0">|</span>
              </>
            ) : (
              <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-2 py-0.5 rounded-lg border border-[#BFDBFE] shrink-0 whitespace-nowrap">
                제안서
              </span>
            )}
            <span className="text-[14.5px] sm:text-[15.5px] font-extrabold text-[#0F172A] whitespace-normal break-keep leading-snug line-clamp-2 tracking-tight min-w-0 flex-1">
              {String(headerDisplayTitle || "")
                .replace(/^서울특별시\s*/, "")
                .replace(/\s*\([^()]*억[^()]*\)\s*$/, "")
                .trim() || headerDisplayTitle}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ReaderFontScaleToggle variant="light" />

            {/* Version Switcher Dropdown (Broker Preview Only when real previousVersion exists) */}
            {isBrokerPreview ? (
              v1Doc ? (
                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full" data-testid="version-switcher-bar">
                  <select
                    value={selectedVersion}
                    onChange={(e) => setSelectedVersion(e.target.value as "v1" | "v2")}
                    className="min-h-[44px] px-2.5 py-1 text-[max(16px,1rem)] font-bold bg-[#FAF9F5] border border-[#64748B] rounded-lg text-[#0F172A] outline-none cursor-pointer max-w-full"
                    data-testid="version-switcher"
                  >
                    <option value="v1">v1 (이전 버전)</option>
                    <option value="v2">v2 (최신 공개본 ★)</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowDiffModal(true)}
                    className="min-h-[44px] px-2.5 py-1 text-sm font-bold text-[#92400E] bg-[#FEF3C7] border border-[#FDE68A] hover:bg-[#FDE68A] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    data-testid="version-diff-btn"
                  >
                    🔍 v1↔v2 비교
                  </button>
                </div>
              ) : null
            ) : null}
          </div>
        </div>

        {isBrokerPreview && (
          <div
            data-testid="mobile-im-broker-toolbar"
            className="bg-[#F8FAFC] border-t border-[#E2E8F0] px-3 sm:px-4 py-1.5 no-print"
          >
            <div className="max-w-2xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#1E293B] flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-full bg-[#1D4ED8]" aria-hidden="true" />
                중개사 미리보기 도구
              </span>
              <div className="flex items-center gap-1.5">
                <Link
                  href={`/broker/basic-im-studio/${encodeURIComponent(buildingId)}`}
                  data-testid="mobile-im-open-studio-btn"
                  className="min-h-[44px] px-3 py-1.5 bg-white border border-[#1D4ED8]/40 text-[#1D4ED8] font-bold rounded-lg inline-flex items-center justify-center gap-1 hover:bg-[#EFF6FF] transition-colors cursor-pointer text-sm whitespace-nowrap shrink-0"
                  title="10면 발표자료(PPT) 꾸미기"
                >
                  <span>📐 스튜디오</span>
                </Link>
                {resolvedPptxDownloadUrl && (
                  <a
                    href={resolvedPptxDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="mobile-im-download-pptx-btn"
                    aria-busy={isDownloadingPptx}
                    onClick={handleMobilePptxDownload}
                    className="min-h-[44px] px-3 py-1.5 bg-[#EFF6FF] border border-[#1D4ED8] text-[#1D4ED8] font-bold rounded-lg inline-flex items-center justify-center gap-1 hover:bg-[#DBEAFE] transition-colors cursor-pointer text-sm whitespace-nowrap shrink-0"
                    title="PPTX 매물 제안서 다운로드"
                  >
                    <span>{isDownloadingPptx ? "⏳ 생성 중" : "📥 PPTX"}</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[44px] px-3 py-1.5 bg-white border border-[#CBD5E1] text-[#0F172A] font-bold rounded-lg inline-flex items-center justify-center gap-1 hover:bg-[#F1F5F9] transition-colors cursor-pointer text-sm whitespace-nowrap shrink-0"
                  title="A4 인쇄 및 PDF 내보내기"
                >
                  <span>🖨️ 인쇄</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Sticky Top Section Navigation Chips (WP-P4b-01) ── */}
        <div className="relative bg-[#FAF9F5] border-t border-[#E2E8F0]">
          <div
            className="flex items-center gap-1.5 pl-3.5 pr-9 sm:px-4 py-2 overflow-x-auto scrollbar-none [mask-image:linear-gradient(to_right,#000_86%,transparent_100%)] sm:[mask-image:none]"
            data-testid="section-chips-bar"
            role="navigation"
            aria-label="IM 섹션 바로가기"
          >
            {visibleChips.map((chip) => {
              const isActive = activeSectionId === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => scrollToSection(chip.id)}
                  className={`min-h-[44px] px-3 py-1 rounded-full text-sm font-bold whitespace-nowrap border transition-all cursor-pointer ${
                    isActive
                      ? "bg-[#0F172A] text-white border-[#0F172A] shadow-xs"
                      : "bg-white text-[#475569] border-[#CBD5E1] hover:border-[#64748B]"
                  }`}
                  data-testid={`chip-${chip.id}`}
                >
                  {chip.id === "09_photos" && disclosurePolicy.hideAddressDetail
                    ? `${chip.no} 현장 실사 안내`
                    : chip.label}
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#FAF9F5] via-[#FAF9F5]/85 to-transparent sm:hidden"
          />
        </div>
      </header>

      {/* ── In-App WebView Escape Banner (Scrollable body, never bloats sticky footer height) ── */}
      {inAppWebView && dismissedWebViewBanner && (
        <div className="max-w-2xl mx-auto px-3.5 sm:px-4 pt-2 no-print">
          <InAppBrowserBanner compactCollapsible />
        </div>
      )}

      {/* ── Live Correction Notice Banner (Synced from Broker Inbox) ── */}
      {correctionNotice?.message && (
        <div
          className="bg-[#FEF3C7] border-b-2 border-[#F59E0B] px-4 py-3 text-[#92400E] shadow-xs"
          data-testid="im-correction-banner"
          role="status"
        >
          <div className="max-w-2xl mx-auto flex items-start gap-2.5">
            <span className="text-lg leading-none pt-0.5">⚠️</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm sm:text-base font-extrabold text-[#92400E]">
                매물 정보가 정정되었습니다
              </p>
              <p className="text-sm text-[#78350F] mt-0.5 leading-snug">
                {correctionNotice.message}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── Continuous 10-Section Scroll Content (WP-P4b-01 & WP-P4b-02) ── */}
      <main className="max-w-2xl mx-auto px-3.5 sm:px-4 pt-2.5 pb-24 sm:py-6 sm:pb-24 space-y-4 sm:space-y-5" data-testid="continuous-scroll-content">
        {/* Section 01: Cover (A01) */}
        <section
          id="01_cover"
          data-section-id="01_cover"
          data-testid="mobile-im-section-01_cover"
          data-doc-hash={docHash}
          className="bg-white rounded-xl border border-[#CBD5E1] p-3.5 sm:p-6 shadow-xs space-y-2.5"
        >
          {/* Cover photo or prestige dark slate box locked to dark theme */}
          <div
            data-theme-lock="dark"
            className="relative w-full min-h-[140px] sm:min-h-[168px] bg-[#0F172A] rounded-xl flex flex-col items-center justify-center text-white px-4 py-3 sm:py-5 text-center overflow-hidden tabular-nums"
          >
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-[#FBBF24] z-20" />
            {hasRenderableCoverPhoto && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={String(coverPhotoUrl)}
                  alt=""
                  aria-hidden="true"
                  onError={() => setCoverImgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#0F172A] via-[#0F172A]/82 to-[#0F172A]/68 pointer-events-none"
                />
              </>
            )}
            <div className="relative z-10 flex flex-col items-center justify-center max-w-full">
              <span className="inline-flex items-center rounded-md border border-amber-400/45 bg-slate-900/90 px-2.5 py-0.5 text-sm font-bold tracking-wider text-[#FBBF24] mb-2">
                매물 제안서
              </span>
              <h1 className="text-[22px] sm:text-3xl font-black leading-snug text-white break-keep text-balance [overflow-wrap:break-word] tabular-nums">
                {String(coverDisplayTitle || "")
                  .split(/(산?\d+-\d+)/)
                  .map((seg, idx) =>
                    /^산?\d+-\d+$/.test(seg) ? (
                      <span key={idx} className="whitespace-nowrap">
                        {seg}
                      </span>
                    ) : (
                      <span key={idx}>{seg}</span>
                    ),
                  )}
              </h1>
              {canonicalDisplayAddress &&
                !String(coverDisplayTitle || "").startsWith(String(canonicalDisplayAddress).trim()) && (
                  <p className="text-[0.9375rem] sm:text-base text-[#E2E8F0] mt-1 break-keep [overflow-wrap:break-word]">
                    {String(canonicalDisplayAddress)
                      .split(/(\s+산?\d+(?:-\d+)?(?=\s|$|·|\)))/)
                      .map((seg, idx) =>
                        /^\s+산?\d+(?:-\d+)?$/.test(seg) ? (
                          <span key={idx} className="whitespace-nowrap">
                            {`\u00A0${seg.trim()}`}
                          </span>
                        ) : (
                          <span key={idx}>{seg}</span>
                        ),
                      )}
                  </p>
                )}
            </div>
          </div>

          <div className="grid grid-cols-1 min-[360px]:grid-cols-[minmax(0,0.88fr)_minmax(0,1.12fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 sm:[[data-font-scale=xlarge]_&]:grid-cols-2 gap-2 pt-0.5">
            <div className="p-2.5 sm:p-3 bg-[#FAF9F5] rounded-xl border border-[#E2E8F0] min-w-0 flex flex-col justify-start gap-1">
              <span className="text-sm font-semibold text-[#475569] block">매매 희망가</span>
              <strong className="text-[22px] sm:text-[26px] font-black text-[#0F172A] tabular-nums whitespace-nowrap leading-tight">
                {priceLabel}
              </strong>
            </div>
            <div className="p-2.5 sm:p-3 bg-[#FAF9F5] rounded-xl border border-[#E2E8F0] min-w-0 flex flex-col justify-start gap-1">
              {(() => {
                const nominalCoverYield = Number(
                  coverSec?.data?.grossYieldPct ?? basicDoc.facts.valuation.grossYieldPct ?? 0,
                );
                const coverRf = computeRentFreeEffectiveYield({
                  floorLeases: rentRows,
                  askingPriceKrw: basicDoc.facts.transaction.askingPriceKrw,
                  depositKrw: basicDoc.facts.rent.depositTotalKrw,
                  nominalAnnualRentKrw: annualRentKrw,
                });
                const hasVacancyBadge =
                  (basicDoc.facts.rent.vacantCount ?? 0) > 0 ||
                  (basicDoc.facts.rent.occupancyRatePct > 0 &&
                    basicDoc.facts.rent.occupancyRatePct < 100);
                const useEffectiveCoverYield =
                  coverRf.hasRentFree &&
                  coverRf.effectiveYieldNetOfDeposit !== null &&
                  nominalCoverYield > 0 &&
                  Math.abs(coverRf.effectiveYieldNetOfDeposit - nominalCoverYield) >= 0.01;
                if (nominalCoverYield > 0) {
                  return (
                    <>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-sm font-semibold text-[#475569] whitespace-nowrap">
                          실투자 수익률
                        </span>
                        {hasVacancyBadge && (
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-sm font-bold text-[#334155] whitespace-nowrap leading-none">
                            일부 공실
                          </span>
                        )}
                      </div>
                      <strong className="text-[1.375rem] sm:text-[1.625rem] font-black text-[#065F46] tabular-nums whitespace-nowrap leading-tight">
                        {`${nominalCoverYield.toFixed(2)}%`}
                      </strong>
                      {useEffectiveCoverYield && (
                        <span className="mt-1.5 pt-1 border-t border-slate-200/90 block text-[0.9375rem] font-extrabold text-[#0F172A] tabular-nums leading-tight break-keep">
                          {`${coverRf.yieldRowLabel} `}
                          <span className="whitespace-nowrap">
                            {`${coverRf.effectiveYieldNetOfDeposit!.toFixed(2)}%`}
                          </span>
                          {coverRf.hasMixedRecurrence &&
                            coverRf.steadyStateYieldNetOfDeposit != null &&
                            Math.abs(
                              coverRf.steadyStateYieldNetOfDeposit -
                                coverRf.effectiveYieldNetOfDeposit!,
                            ) >= 0.01 && (
                              <span className="block text-sm font-bold text-[#334155] mt-0.5 whitespace-nowrap">
                                {`2년차부터 ${coverRf.steadyStateYieldNetOfDeposit.toFixed(2)}%`}
                              </span>
                            )}
                        </span>
                      )}
                    </>
                  );
                }
                const renderUnitPricePerPy = (manwon: number) => {
                  const v = Math.round(manwon);
                  if (v >= 10_000) {
                    const eok = Math.floor(v / 10_000);
                    const rem = v % 10_000;
                    return rem > 0 ? (
                      <>
                        {`${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만\u00A0`}
                        <span className="whitespace-nowrap">원/평</span>
                      </>
                    ) : (
                      <>
                        {`${eok.toLocaleString("ko-KR")}억\u00A0`}
                        <span className="whitespace-nowrap">원/평</span>
                      </>
                    );
                  }
                  return (
                    <>
                      {`${v.toLocaleString("ko-KR")}만\u00A0`}
                      <span className="whitespace-nowrap">원/평</span>
                    </>
                  );
                };
                const isDevViewer = /development/i.test(String(basicDoc.posture || ""));
                const askManForBlind = Math.round((Number(basicDoc.facts.transaction.askingPriceKrw) || 0) / 10_000);
                if (disclosurePolicy.hideAddressDetail) {
                  if (blindSnap?.landUnitDisplay && blindSnap.landUnitDisplay !== "-") {
                    return (
                      <>
                        <span className="text-sm font-semibold text-[#475569] block">대지 평당가</span>
                        <strong className="text-[18px] sm:text-[22px] font-black text-[#065F46] tabular-nums break-keep tracking-tight leading-tight">
                          {blindSnap.landUnitDisplay}
                        </strong>
                      </>
                    );
                  }
                  if (!isDevViewer && blindSnap?.gfaUnitDisplay && blindSnap.gfaUnitDisplay !== "-") {
                    return (
                      <>
                        <span className="text-sm font-semibold text-[#475569] block">연면적 평당가</span>
                        <strong className="text-[18px] sm:text-[22px] font-black text-[#065F46] tabular-nums break-keep tracking-tight leading-tight">
                          {blindSnap.gfaUnitDisplay}
                        </strong>
                      </>
                    );
                  }
                }
                if (pricePerPyeongLandWon > 0) {
                  return (
                    <>
                      <span className="text-sm font-semibold text-[#475569] block">대지 평당가</span>
                      <strong className="text-[18px] sm:text-[22px] font-black text-[#065F46] tabular-nums break-keep tracking-tight leading-tight">
                        {disclosurePolicy.hideAddressDetail
                          ? formatCanonicalBlindUnitPriceRangePerPy(
                              askManForBlind,
                              basicDoc.facts.land.landAreaSqm,
                            )
                          : renderUnitPricePerPy(Math.round(pricePerPyeongLandWon / 10000))}
                      </strong>
                    </>
                  );
                }
                if (pricePerPyeongGfaWon > 0 && !isDevViewer) {
                  return (
                    <>
                      <span className="text-sm font-semibold text-[#475569] block">연면적 평당가</span>
                      <strong className="text-[18px] sm:text-[22px] font-black text-[#065F46] tabular-nums break-keep tracking-tight leading-tight">
                        {disclosurePolicy.hideAddressDetail
                          ? formatCanonicalBlindUnitPriceRangePerPy(
                              askManForBlind,
                              basicDoc.facts.building.totalGrossAreaSqm,
                            )
                          : renderUnitPricePerPy(Math.round(pricePerPyeongGfaWon / 10000))}
                      </strong>
                    </>
                  );
                }
                return null;
              })()}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hasVerifiedPublicLedger && !hasUnresolvedLedgerMismatch(initialDoc as Record<string, any>) ? (
              <span
                className="text-sm font-bold text-[#065F46] break-keep"
                data-testid="public-ledger-verified-badge"
              >
                {verifiedLedgerBasis.summary
                  ? `✓ 공적장부 확인 · ${verifiedLedgerBasis.summary}`
                  : verifiedLedgerBasis.hasVerifiedComps
                  ? "✓ 공적장부 확인 · 토지·실거래 공부"
                  : "✓ 공적장부 확인 · 토지·건축물대장"}
              </span>
            ) : (
              <span
                className="text-sm font-medium text-[#64748B]"
                data-testid="public-ledger-pending-badge"
              >
                {hasUnresolvedLedgerMismatch(initialDoc as Record<string, any>)
                  ? "중개사 제공 · 공적장부 대조 전"
                  : "중개사 제공 · 공적장부 확인 전"}
              </span>
            )}
          </div>
          {hasVerifiedPublicLedger && verifiedLedgerBasis.summary && (
            <span
              data-testid="public-ledger-verified-basis"
              aria-label={verifiedLedgerBasis.summary}
              className="sr-only"
            />
          )}
          {(realBrokerOfficeName ||
            realBrokerRepresentative ||
            realBrokerAssignee ||
            realBrokerRegistrationNo ||
            realBrokerOfficeAddress ||
            realBrokerPhone) && (
            <dl
              data-testid="mobile-im-cover-statutory"
              className="rounded-xl bg-[#F8FAFC] px-3 py-2 text-sm text-[#334155] leading-snug break-keep [overflow-wrap:anywhere] tabular-nums space-y-1 [[data-font-scale=xlarge]_&]:space-y-2"
            >
              {(realBrokerOfficeName || realBrokerRepresentative || realBrokerAssignee) && (
                <div className="grid grid-cols-[4rem_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 items-baseline gap-x-2 gap-y-0.5">
                  <dt className="font-bold text-[#475569] whitespace-nowrap">사무소</dt>
                  <dd className="font-semibold text-[#0F172A] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    {realBrokerOfficeName && (
                      <span className="break-keep font-bold">{realBrokerOfficeName}</span>
                    )}
                    {(realBrokerRepresentative ||
                      (realBrokerAssignee && realBrokerAssignee !== realBrokerRepresentative)) && (
                      <span className="text-[#334155] whitespace-nowrap font-medium">
                        {[
                          realBrokerRepresentative ? `대표\u00A0${realBrokerRepresentative}` : "",
                          realBrokerAssignee && realBrokerAssignee !== realBrokerRepresentative
                            ? `담당\u00A0${realBrokerAssignee}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </dd>
                </div>
              )}
              {(realBrokerRegistrationNo || realBrokerPhone) && (
                <div className="grid grid-cols-[4rem_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 items-baseline gap-x-2 gap-y-0.5">
                  <dt className="font-bold text-[#475569] whitespace-nowrap">등록·전화</dt>
                  <dd className="font-semibold text-[#0F172A] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    {realBrokerRegistrationNo && (
                      <span className="whitespace-nowrap">{realBrokerRegistrationNo}</span>
                    )}
                    {realBrokerPhone && (
                      <span className="whitespace-nowrap text-[#1E293B]">{realBrokerPhone}</span>
                    )}
                  </dd>
                </div>
              )}
              {realBrokerOfficeAddress && (
                <div className="grid grid-cols-[4rem_minmax(0,1fr)] [[data-font-scale=xlarge]_&]:grid-cols-1 items-baseline gap-x-2 gap-y-0.5">
                  <dt className="font-bold text-[#475569] whitespace-nowrap">소재지</dt>
                  <dd className="font-medium text-[#1E293B] break-keep">
                    {realBrokerOfficeAddress.replace(/\s+(\d+(?:-\d+)?)$/, "\u00A0$1")}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </section>

        {/* Section 02: Summary Highlights (A02) */}
        <section
          id="02_summary"
          data-section-id="02_summary"
          data-testid="mobile-im-section-02_summary"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["02_summary"] ?? "01"} 투자 포인트
            </span>
            <span className="text-sm font-bold text-[#475569]">핵심 요약</span>
          </div>

          <div className="grid grid-cols-1 min-[440px]:grid-cols-2 sm:grid-cols-3 gap-3">
            {(summarySec?.data?.metrics || []).map((m: any, idx: number) => {
              const rawMetricVal =
                m.label === "매매 희망가" && askingManwon > 0 ? priceLabel : String(m.value ?? "");
              const displayMetricVal =
                !disclosurePolicy.hideAddressDetail && /면적/.test(String(m.label ?? ""))
                  ? rawMetricVal.replace(/(\d[\d,]*\.\d)(?=\s*㎡)/g, "$10")
                  : rawMetricVal;
              return (
                <div key={idx} className="p-3 bg-[#FAF9F5] rounded-md border border-[#E2E8F0] text-center min-w-0">
                  <span className="text-sm font-semibold text-[#64748B] block mb-0.5 break-keep">{m.label}</span>
                  <strong className="text-base font-extrabold text-[#0F172A] tabular-nums block whitespace-nowrap">
                    {displayMetricVal}
                  </strong>
                </div>
              );
            })}
          </div>

          <div className="p-4 bg-[#F8FAFC] rounded-md border border-[#E2E8F0] space-y-2">
            <h3 className="text-base font-bold text-[#0F172A]">투자 포인트</h3>
            <ul className="space-y-1.5 text-base text-[#334155]">
              {(summarySec?.data?.investmentPoints || [])
                .filter(
                  (pt: string) =>
                    !/확인\s*필요|확인\s*중|공적장부|검증\s*필요|추후\s*(?:확인|안내)/.test(String(pt || "")),
                )
                .map((pt: string, idx: number) => {
                  let outPt = String(pt || "");
                  if (disclosurePolicy.hideTenantNames) {
                    const leaseRows = Array.isArray((initialDoc as any)?.floor_leases)
                      ? (initialDoc as any).floor_leases
                      : Array.isArray((initialDoc as any)?.rentRoll)
                        ? (initialDoc as any).rentRoll
                        : Array.isArray((initialDoc as any)?.rent_roll)
                          ? (initialDoc as any).rent_roll
                          : Array.isArray(rentrollSec?.data?.rows)
                            ? rentrollSec.data.rows
                            : [];
                    const genericSectors = new Set<string>();
                    const tenantCandidates: Array<{ token: string; sector: string }> = [];
                    for (const row of leaseRows) {
                      if (!row || typeof row !== "object") continue;
                      const rawName = String(
                        (row as any).tenant_name ?? (row as any).tenantName ?? (row as any).tenant ?? "",
                      ).trim();
                      const rawUse = String(
                        (row as any).use ?? (row as any).tenant_type ?? (row as any).sector ?? "",
                      ).trim();
                      const safeSector =
                        rawUse &&
                        rawUse.length >= 2 &&
                        rawUse !== rawName &&
                        /^(?:카페|커피|베이커리|치과|내과|외과|피부과|정형외과|의원|병원|약국|소매|편의점|음식점|식당|학원|사무실|오피스|법무|세무|회계|스튜디오|미용실|은행|창고|근린생활시설|근생|상가|매장)$/.test(
                          rawUse,
                        )
                          ? rawUse
                          : "";
                      if (safeSector) genericSectors.add(safeSector);
                      const strippedArea = rawName
                        .replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, "")
                        .trim();
                      const coreBrand = stripTrailingKoreanParticle(strippedArea);
                      for (const tok of [rawName, strippedArea, coreBrand]) {
                        if (
                          tok.length >= 2 &&
                          !/^(?:공실|자가사용|자가|미확인|상호\s*비공개|임차업종|임대\s*중|전세|-)$/.test(tok)
                        ) {
                          tenantCandidates.push({ token: tok, sector: safeSector || "임차업종" });
                        }
                      }
                    }
                    if (/업종이\s*임대차\s*명부에\s*기재돼\s*있습니다/.test(outPt)) {
                      const secList = Array.from(genericSectors).slice(0, 3);
                      const totalTenants = new Set(tenantCandidates.map((t) => stripTrailingKoreanParticle(t.token))).size;
                      const summaryHead =
                        secList.length > 0
                          ? `${secList.join("·")}${totalTenants > secList.length ? ` 등 ${totalTenants}개` : ""} 임차인이`
                          : "복수 임차인이";
                      outPt = outPt.replace(
                        /[^,.!?]{1,120}?업종이\s*임대차\s*명부에\s*기재돼\s*있습니다/,
                        `${summaryHead} 임대차 명부에 기재돼 있습니다`,
                      );
                    }
                    const sortedTenants = tenantCandidates.sort((a, b) => b.token.length - a.token.length);
                    for (const { token, sector } of sortedTenants) {
                      outPt = replaceTenantBrandInKoreanProse(outPt, token, sector);
                    }
                    outPt = outPt.replace(
                      /(?:임차인\s+)(?!(?:협의|승계|모집|유치|교체|명도|구성|변경|확인|현황|계약|정보|모두|전원|대상|측|간|별))[가-힣A-Za-z0-9]{2,20}/g,
                      "임차업종",
                    );
                    outPt = collapseRepeatedBlindTenantPlaceholders(outPt);
                  }
                  if (disclosurePolicy.hideAddressDetail) {
                    outPt = maskBlindHighlightSpecProse(scrubExactAreasInProse(outPt));
                  }
                  outPt = maskImAddressInProse(outPt, disclosurePolicy);
                  return (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-[#1D4ED8] font-bold">✓</span>
                      <span>{outPt}</span>
                    </li>
                  );
                })}
            </ul>
          </div>
        </section>

        {/* Section 03: Building Overview (A04) */}
        <section
          id="03_overview"
          data-section-id="03_overview"
          data-testid="mobile-im-section-03_overview"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["03_overview"] ?? "02"} 건축물 기본 정보
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">건축물 개요</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-base">
            <div className="flex justify-between gap-3 p-2.5 border-b border-[#F1F5F9]">
              <span className="text-[#64748B] shrink-0">소재지</span>
              <span className="font-bold text-[#0F172A] text-right break-keep">
                {canonicalDisplayAddress}
              </span>
            </div>
            {(() => {
              if (disclosurePolicy.hideBuildingName) return null;
              const explicitProperName = String(
                (initialDoc as any)?.properBuildingName ||
                  (initialDoc as any)?.body?.properBuildingName ||
                  (ssotData as any)?.proper_building_name ||
                  (ssotData as any)?.building_name ||
                  (initialDoc as any)?.buildingName ||
                  (basicDoc.facts.building as any)?.buildingName ||
                  "",
              ).trim();
              if (
                !explicitProperName ||
                isGenericAssetOrRegionBuildingLabel(explicitProperName) ||
                /(?:제안서|투자설명서|매각\s*제안서|요약서|브리핑|\bIM)$/i.test(explicitProperName) ||
                /^(?:빌딩|근린생활시설|업무시설|단독주택|다가구주택|신축부지|나대지|미상|미확인|건물명 비공개|-)$/.test(
                  explicitProperName,
                )
              ) {
                return null;
              }
              return (
                <div
                  data-testid="mobile-im-overview-building-name-row"
                  className="flex justify-between gap-3 p-2.5 border-b border-[#F1F5F9]"
                >
                  <span className="text-[#64748B] shrink-0">건물명</span>
                  <span className="font-bold text-[#0F172A] text-right break-keep">
                    {explicitProperName}
                  </span>
                </div>
              );
            })()}
            {(() => {
              const explicitMainUse = String(
                (initialDoc as any)?.mainPurpose ||
                  (initialDoc as any)?.specs?.mainPurpose ||
                  (ssotData as any)?.main_purpose ||
                  "",
              ).trim();
              const mainUseVal = String(
                explicitMainUse ||
                  (verifiedLedgerBasis.hasBuildingRegister
                    ? overviewSec?.data?.mainUsage || basicDoc.facts.building.mainUsage || ""
                    : ""),
              ).trim();
              if (!mainUseVal || /확인\s*중|확인\s*필요|공적장부\s*확인\s*필요|^—$|^-$/.test(mainUseVal)) {
                return null;
              }
              return (
                <div className="flex justify-between p-2.5 border-b border-[#F1F5F9]">
                  <span className="text-[#64748B]">주용도</span>
                  <span className="font-bold text-[#0F172A]">{mainUseVal}</span>
                </div>
              );
            })()}
            {(Number(landAreaSqm) > 0 || Boolean(blindSnap?.landDisplay && blindSnap.landDisplay !== "-")) && (
              <div className="flex justify-between gap-2 p-2.5 border-b border-[#F1F5F9]">
                <span className="text-[#64748B] shrink-0">대지면적</span>
                <span className="font-bold text-[#0F172A] tabular-nums text-right">
                  {disclosurePolicy.hideAddressDetail
                    ? blindSnap?.landDisplay && blindSnap.landDisplay !== "-"
                      ? blindSnap.landDisplay
                      : formatCanonicalBlindAreaBand(landAreaSqm)
                    : (() => {
                        const rawLandPy = Number(landAreaPyeong || 0);
                        const snappedLandPy = Math.abs(rawLandPy - Math.round(rawLandPy)) < 0.05 ? Math.round(rawLandPy) : Math.round(rawLandPy * 10) / 10;
                        const sqmNum = Number(landAreaSqm);
                        const sqmStr = Number.isInteger(sqmNum)
                          ? sqmNum.toLocaleString("ko-KR")
                          : sqmNum.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                        return `${sqmStr}㎡ (${snappedLandPy.toLocaleString("ko-KR")}평)`;
                      })()}
                </span>
              </div>
            )}
            {landCategoryLabel && !/확인|미확인|^-$/.test(String(landCategoryLabel).trim()) && (
              <div className="flex justify-between p-2.5 border-b border-[#F1F5F9]">
                <span className="text-[#64748B]">지목</span>
                <span className="font-bold text-[#0F172A]">{landCategoryLabel}</span>
              </div>
            )}
            {landZoning && !/확인\s*(?:필요|중|예정)|미확인|^-$/.test(String(landZoning).trim()) && (
              <div className="flex justify-between gap-2 p-2.5 border-b border-[#F1F5F9]">
                <span className="text-[#64748B] shrink-0">용도지역</span>
                <span className="font-bold text-[#0F172A] text-right break-keep">{landZoning}</span>
              </div>
            )}
            {(Number(basicDoc.facts.building.totalGrossAreaSqm || 0) > 0 || Boolean(blindSnap?.grossDisplay && blindSnap.grossDisplay !== "-")) && (
              <div className="flex justify-between gap-2 p-2.5 border-b border-[#F1F5F9]">
                <span className="text-[#64748B] shrink-0">연면적</span>
                <span className="font-bold text-[#0F172A] tabular-nums text-right">
                  {disclosurePolicy.hideAddressDetail
                    ? blindSnap?.grossDisplay && blindSnap.grossDisplay !== "-"
                      ? blindSnap.grossDisplay
                      : formatCanonicalBlindAreaBand(basicDoc.facts.building.totalGrossAreaSqm)
                    : (() => {
                        const rawPy = Number(basicDoc.facts.building.totalGrossAreaPyeong || 0);
                        const snappedPy = Math.abs(rawPy - Math.round(rawPy)) < 0.05 ? Math.round(rawPy) : Math.round(rawPy * 10) / 10;
                        const sqmNum = Number(basicDoc.facts.building.totalGrossAreaSqm);
                        const sqmStr = Number.isInteger(sqmNum)
                          ? sqmNum.toLocaleString("ko-KR")
                          : sqmNum.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                        return `${sqmStr}㎡ (${snappedPy.toLocaleString("ko-KR")}평)`;
                      })()}
                </span>
              </div>
            )}
            {(() => {
              const rawApr = String(
                (initialDoc as any)?.ssotSummary?.completion_date ??
                  (initialDoc as any)?.enrichment?.buildingRegister?.useAprDay ??
                  basicDoc.facts.building.completionDate ??
                  ""
              ).trim();
              const d8 = rawApr.replace(/[^0-9]/g, "");
              const yearNum = d8.length >= 4 ? Number(d8.slice(0, 4)) : 0;
              const aprDisplay = disclosurePolicy.hideAddressDetail
                ? blindSnap?.approvalDateDisplay && blindSnap.approvalDateDisplay !== "-"
                  ? blindSnap.approvalDateDisplay
                  : yearNum >= 1900 && yearNum <= 2100
                    ? `${Math.floor(yearNum / 10) * 10}년대 ${
                        yearNum % 10 >= 7 ? "후반" : yearNum % 10 >= 4 ? "중반" : "초반"
                      }`
                    : ""
                : d8.length === 8
                  ? `${d8.slice(0, 4)}.${d8.slice(4, 6)}.${d8.slice(6, 8)}`
                  : d8.length === 4
                    ? `${d8}년`
                    : rawApr && rawApr !== "-" && !/확인|미상/.test(rawApr)
                      ? rawApr
                      : "";
              if (!aprDisplay) return null;
              return (
                <div className="flex justify-between p-2.5 border-b border-[#F1F5F9]">
                  <span className="text-[#64748B]">사용승인일</span>
                  <span className="font-bold text-[#0F172A] tabular-nums">{aprDisplay}</span>
                </div>
              );
            })()}
            {(basicDoc.facts.building.floorsAbove > 0 || basicDoc.facts.building.floorsBelow > 0) && (
              <div className="flex justify-between p-2.5 border-b border-[#F1F5F9]">
                <span className="text-[#64748B]">층수</span>
                <span className="font-bold text-[#0F172A] tabular-nums">
                  {basicDoc.facts.building.floorsBelow > 0
                    ? `지상 ${basicDoc.facts.building.floorsAbove}층 / 지하 ${basicDoc.facts.building.floorsBelow}층`
                    : `지상 ${basicDoc.facts.building.floorsAbove}층`}
                </span>
              </div>
            )}
            {(() => {
              const resolvedBcr =
                Number(basicDoc.facts.building.buildingCoverageRatioPct || 0) ||
                Number((initialDoc as any)?.ssotSummary?.bcr_pct || 0);
              const resolvedFar =
                Number(basicDoc.facts.building.floorAreaRatioPct || 0) ||
                Number((initialDoc as any)?.ssotSummary?.far_pct || 0);
              const resolvedParking =
                Number(basicDoc.facts.building.parkingSpaces || 0) ||
                Number(
                  (initialDoc as any)?.ssotSummary?.parking_total ??
                    (initialDoc as any)?.ssotSummary?.parking_count ??
                    0
                );
              const elevSpec = resolveElevatorSpec({
                buildingRegister: (initialDoc as any)?.enrichment?.buildingRegister,
                brokerPhysicalInputs:
                  (initialDoc as any)?.broker_physical_inputs ??
                  (initialDoc as any)?.body?.broker_physical_inputs,
                ssotSummary: (initialDoc as any)?.ssotSummary,
                heroCard: {
                  elevatorCount: basicDoc.facts.building.elevators,
                },
                ledgerApplied:
                  (initialDoc as any)?.ledgerApplied ??
                  (initialDoc as any)?.body?.ledgerApplied,
                floorsAbove:
                  Number(basicDoc.facts.building.floorsAbove || 0) ||
                  Number((initialDoc as any)?.ssotSummary?.floors_above || 0),
              });
              const computedParkElevRow = formatParkingElevatorSpecRow({
                parkingCount: resolvedParking,
                elevator: elevSpec,
                isBlind: Boolean(disclosurePolicy.hideAddressDetail),
              });
              const parkElevRow =
                disclosurePolicy.hideAddressDetail && Array.isArray(blindSnap?.parkingElevatorRow)
                  ? blindSnap.parkingElevatorRow
                  : computedParkElevRow;

              return (
                <>
                  {(resolvedBcr > 0 || resolvedFar > 0) && (
                    <div className="flex justify-between p-2.5 border-b border-[#F1F5F9]">
                      <span className="text-[#64748B]">
                        {(/development/i.test(String(basicDoc.posture || "")) ||
                          Boolean((initialDoc as any)?.ssotSummary?.bcr_far_is_statutory_limit) ||
                          (!verifiedLedgerBasis.hasBuildingRegister &&
                            Number.isInteger(resolvedBcr) &&
                            Number.isInteger(resolvedFar)))
                          ? "법정 건폐율 / 용적률 (상한)"
                          : "건폐율 / 용적률"}
                      </span>
                      <span className="font-bold text-[#0F172A] tabular-nums">
                        {disclosurePolicy.hideAddressDetail
                          ? `${resolvedBcr > 0 ? `약 ${Math.round(resolvedBcr / 10) * 10}%` : "-"} / ${resolvedFar > 0 ? `약 ${Math.round(resolvedFar / 10) * 10}%` : "-"}`
                          : `${resolvedBcr > 0 ? `${resolvedBcr}%` : "-"} / ${resolvedFar > 0 ? `${resolvedFar}%` : "-"}`}
                      </span>
                    </div>
                  )}
                  {parkElevRow && (
                    <div className="flex justify-between p-2.5 border-b border-[#F1F5F9]">
                      <span className="text-[#64748B]">{parkElevRow[0]}</span>
                      <span className="font-bold text-[#0F172A] tabular-nums">
                        {parkElevRow[1]}
                      </span>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </section>

        {/* Section 04: Location & Transit (A06) */}
        <section
          id="04_location"
          data-section-id="04_location"
          data-testid="mobile-im-section-04_location"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["04_location"] ?? "03"} 입지 및 교통
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">교통 및 입지 환경</h2>
          <div className="space-y-2.5 border-b border-[#E2E8F0] pb-3.5">
            <p className="text-base font-semibold text-[#0F172A] break-keep leading-relaxed">
              {(() => {
                const rawLocStr = String(locationTransport || "").includes(String(canonicalDisplayAddress || ""))
                  ? String(locationTransport || "")
                  : `${canonicalDisplayAddress} · ${locationTransport}`;
                return disclosurePolicy.hideAddressDetail
                  ? rawLocStr
                      .replace(/\s*\(\s*약\s*\d[\d,]*\s*m\s*\)/g, "")
                      .replace(/약\s*\d[\d,]*\s*m\s*(?=\(?\s*도보)/g, "")
                      .replace(/약\s*\d[\d,]*\s*m/g, "도보권")
                      .replace(/(도보\s*\d+분(?:\s*이내)?)\s+도보권/g, "$1")
                      .replace(/도보권(?:\s+도보권)+/g, "도보권")
                      .replace(/\s{2,}/g, " ")
                      .trim()
                  : rawLocStr;
              })()}
            </p>
            {locationRoad && (
              <p className="text-sm text-[#334155]">
                도로 여건: <strong className="text-[#0F172A]">{locationRoad}</strong>
              </p>
            )}
            {legacyLocationContent && (() => {
              const cleanedLocProseBase = formatImPublicTitle(
                maskImAddressInProse(legacyLocationContent, disclosurePolicy),
                resolvedDisplayPolicy
              )
                .replace(/#{1,6}\s*(?:입지\s*설명|규제·계획|투자\s*포인트|인근\s*시세\s*비교|매입\s*후\s*전략)\s*(?:\(\s*중개인\s*입력\s*\))?/g, "")
                .replace(/(?:^|\.\s*)(?:입지\s*설명|규제·계획)\s*\(\s*중개인\s*입력\s*\)/g, "")
                .replace(/\(\s*중개인\s*입력\s*\)/g, "")
                .replace(/\s*·?\s*주변\s*상가\s*곳(?:\s*내외)?/g, "")
                .replace(/\.\s*·\s*/g, ". ")
                .replace(/\s*·\s*·\s*/g, " · ")
                .replace(/(?:\s*·\s*)+$/g, "")
                .trim();
              const cleanedLocProse = disclosurePolicy.hideAddressDetail
                ? cleanedLocProseBase
                    .replace(/\s*\(\s*약\s*\d[\d,]*\s*m\s*\)/g, "")
                    .replace(/약\s*\d[\d,]*\s*m\s*(?=\(?\s*도보)/g, "")
                    .replace(/약\s*\d[\d,]*\s*m/g, "도보권")
                    .replace(/음식점·카페\s*([\d,]+)\s*(?:개소|곳)(?:가\s*밀집된\s*권역으로[^\n.]*)?/g, (_m, num) => {
                      const n = Number(String(num).replace(/,/g, ""));
                      const band = n > 0 ? Math.max(10, Math.floor(n / 10) * 10) : 0;
                      return band > 0
                        ? `주변에 음식점·카페 등 생활편의시설 약 ${band.toLocaleString("ko-KR")}곳이 분포해 있습니다`
                        : "주변에 음식점과 카페 등 생활편의시설이 모여 있습니다";
                    })
                    .replace(/(\d[\d,]*)\s*(?:개소|곳)/g, (_m, num) => {
                      const n = Number(String(num).replace(/,/g, ""));
                      if (!Number.isFinite(n) || n <= 0) return _m;
                      return `약 ${Math.max(10, Math.floor(n / 10) * 10).toLocaleString("ko-KR")}곳`;
                    })
                    .replace(/도보\s*(?:약\s*)?(\d+)\s*분(?:\s*이내)?/g, (_m, mins) => `도보 ${Math.ceil(Number(mins) / 5) * 5}분 이내`)
                    .replace(/(도보\s*\d+분(?:\s*이내)?)\s+도보권/g, "$1")
                    .replace(/도보권(?:\s+도보권)+/g, "도보권")
                    .replace(/\s{2,}/g, " ")
                    .trim()
                : cleanedLocProseBase;
              if (!cleanedLocProse) return null;
              return (
                <p className="text-sm text-[#475569] leading-relaxed break-keep">
                  {cleanedLocProse}
                </p>
              );
            })()}
            {locationPoiList.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {locationPoiList.map((poi, idx) => {
                  const isFacilityTag = /주차|승강기|엘리베이터|층|세대/.test(String(poi));
                  return (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-md bg-[#FAF9F5] border border-[#CBD5E1] text-sm font-semibold text-[#0F172A]"
                    >
                      {isFacilityTag ? poi : `📍 ${poi}`}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          {(() => {
            const prebuiltGrades = Array.isArray(
              initialDoc?.pptx_sections?.location?.right?.locationGrades
            )
              ? initialDoc.pptx_sections.location.right.locationGrades
              : null;
            const hasLocationDemandEvidence =
              locationPoiList.length > 0 ||
              /\d[\d,]*\s*(?:개소|곳|세대)/.test(String(legacyLocationContent || ""));
            const viewerSignals = (
              prebuiltGrades && prebuiltGrades.length === 4
                ? prebuiltGrades.map((g: any) => ({
                    key: String(g.key || ""),
                    label: String(g.label || ""),
                    grade: (g.grade || "확인 필요") as keyof typeof LOCATION_SIGNAL_META,
                    dots:
                      LOCATION_SIGNAL_META[
                        (g.grade || "확인 필요") as keyof typeof LOCATION_SIGNAL_META
                      ]?.dots || "",
                    basis: String(g.basis || ""),
                  }))
                : resolveClientLocationSignals(
                    initialDoc?.broker_extras?.location_grades ?? null,
                    canonicalDisplayAddress
                  ).map((s) => ({ ...s, basis: "" }))
            )
              .map((sig: any) => {
                if (
                  !prebuiltGrades &&
                  hasLocationDemandEvidence &&
                  sig.grade === "확인 필요" &&
                  (sig.key === "commercial" || /배후|상권/.test(String(sig.label || "")))
                ) {
                  return {
                    ...sig,
                    grade: "양호" as keyof typeof LOCATION_SIGNAL_META,
                    dots: LOCATION_SIGNAL_META["양호"]?.dots || "●●●○",
                  };
                }
                return sig;
              })
              .filter(
                (sig: any) =>
                  sig.grade !== "확인 필요" &&
                  !/미확보|확인\s*중|확인\s*필요/.test(String(sig.basis || "")),
              );
            if (viewerSignals.length === 0) return null;
            return (
              <div
                data-testid="mobile-im-location-signal-grid"
                className="grid grid-cols-2 [[data-font-scale=xlarge]_&]:grid-cols-1 sm:[[data-font-scale=xlarge]_&]:grid-cols-2 gap-2.5"
              >
                {viewerSignals.map((sig: any) => {
                  const meta =
                    LOCATION_SIGNAL_META[
                      sig.grade as keyof typeof LOCATION_SIGNAL_META
                    ] || LOCATION_SIGNAL_META["양호"];
                  return (
                    <div
                      key={sig.key || sig.label}
                      style={{
                        backgroundColor: meta.cardBg,
                        borderColor: meta.cardBorder,
                      }}
                      className="min-w-0 rounded-lg border p-3 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <span className="text-sm font-extrabold text-[#0F172A]">
                          {sig.label}
                        </span>
                        <span
                          style={{
                            backgroundColor: meta.pillBg,
                            color: meta.pillText,
                          }}
                          className="text-sm font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap"
                        >
                          {sig.grade} {meta.dots}
                        </span>
                      </div>
                      {sig.basis && (
                        <span className="text-sm font-semibold text-[#334155]">
                          {disclosurePolicy.hideAddressDetail
                            ? String(sig.basis)
                                .replace(/(?:폭\s*8m\s*미만\s*소로[^·]*·\s*)?세로한면\s*·?\s*(?:\([가-힣]\)|[가-힣])?/g, "상세 접도 비공개")
                                .replace(/폭\s*8m\s*미만\s*소로[^·]*/g, "상세 접도 비공개")
                                .replace(/주변\s*상가\s*([\d,]+)\s*곳/g, (_m, num) => {
                                  const n = Number(String(num).replace(/,/g, ""));
                                  const band = Math.max(10, Math.floor(n / 10) * 10);
                                  return `주변 상가 약 ${band.toLocaleString("ko-KR")}곳`;
                                })
                                .replace(/도보\s*(?:약\s*)?(\d+)\s*분(?:\s*이내)?/g, (_m, mins) => `도보 ${Math.ceil(Number(mins) / 5) * 5}분 이내`)
                                .replace(/[가-힣0-9]+(?:대로|로|길)\s*/g, (match) =>
                                  /^(?:도보|세로|소로|광역|간선)/.test(match) ? match : ""
                                )
                                .replace(/(상세 접도 비공개)(?:\s*·\s*\1)+/g, "$1")
                                .replace(/\s*·\s*·\s*/g, " · ")
                                .trim()
                            : sig.basis}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {disclosurePolicy.hideAddressDetail ? (
            <div
              data-testid="mobile-im-location-blind-card"
              className="rounded-lg border border-[#CBD5E1] bg-[#FAF9F5] p-5 space-y-1.5 text-center"
            >
              <span className="text-sm font-extrabold tracking-wider text-[#92400E] block">
                AREA ACCESS OVERVIEW
              </span>
              <strong className="text-base font-extrabold text-[#0F172A] block">
                {(() => {
                  const toks = String(canonicalDisplayAddress || "").split(/[\s,()]+/).filter(Boolean);
                  for (let i = toks.length - 1; i >= 0; i -= 1) {
                    if (/[가-힣0-9]+(?:동|가|읍|면)$/.test(toks[i])) return `${toks[i]} 일대 교통 · 접근성 안내`;
                  }
                  return "권역 교통 · 접근성 안내";
                })()}
              </strong>
              <p className="text-sm text-[#475569] leading-relaxed break-keep">
                정확한 위치와 상세 지도는 비밀유지계약 체결 후 별도 제공합니다.
              </p>
            </div>
          ) : Number.isFinite(Number(initialDoc?.coordinates?.lat)) &&
            Number.isFinite(Number(initialDoc?.coordinates?.lng)) &&
            Number(initialDoc?.coordinates?.lat) > 0 &&
            Number(initialDoc?.coordinates?.lng) > 0 ? (
              <div
                className="h-[200px] sm:h-[230px] rounded-md overflow-hidden border border-[#CBD5E1]"
                data-testid="mobile-im-location-map"
              >
                <KakaoStaticMap
                  lat={Number(initialDoc.coordinates.lat)}
                  lng={Number(initialDoc.coordinates.lng)}
                  name={coverDisplayTitle || canonicalDisplayAddress || "본건"}
                  addressQuery={verifiedMapAddressQuery}
                  isBlind={false}
                />
              </div>
            ) : null}
        </section>

        {/* Section 05: Land & Zoning (A27) */}
        <section
          id="05_land"
          data-section-id="05_land"
          data-testid="mobile-im-section-05_land"
          data-doc-hash={docHash}
          className="bg-white rounded-xl border border-[#CBD5E1] p-4 sm:p-6 shadow-xs space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["05_land"] ?? "04"} 토지 및 도시계획
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">토지 이용 계획</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-base">
            {(Number(landAreaSqm) > 0 || (disclosurePolicy.hideAddressDetail && (initialDoc as any)?.blindSnapshot?.landDisplay && (initialDoc as any)?.blindSnapshot?.landDisplay !== '-')) && (
              <div className="p-3 bg-[#FAF9F5] rounded-lg">
                <span className="text-sm font-semibold text-[#64748B] block">
                  {multiParcels.length >= 2 ? `대지면적 (${multiParcels.length}필지 합계)` : "대지면적"}
                </span>
                <strong className="text-base text-[#0F172A] tabular-nums">
                  {disclosurePolicy.hideAddressDetail
                    ? (initialDoc as any)?.blindSnapshot?.landDisplay && (initialDoc as any)?.blindSnapshot?.landDisplay !== '-'
                      ? (initialDoc as any).blindSnapshot.landDisplay
                      : formatCanonicalBlindAreaBand(landAreaSqm)
                    : (() => {
                        const rawLandPy = Number(landAreaPyeong || 0);
                        const snappedLandPy = Math.abs(rawLandPy - Math.round(rawLandPy)) < 0.05 ? Math.round(rawLandPy) : Math.round(rawLandPy * 10) / 10;
                        const sqmNum = Number(landAreaSqm);
                        const sqmStr = Number.isInteger(sqmNum)
                          ? sqmNum.toLocaleString("ko-KR")
                          : sqmNum.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                        return `${sqmStr}㎡ (${snappedLandPy.toLocaleString("ko-KR")}평)`;
                      })()}
                </strong>
              </div>
            )}
            <div className="p-3 bg-[#FAF9F5] rounded-lg">
              <span className="text-sm font-semibold text-[#64748B] block">용도지역</span>
              <strong className="text-base text-[#0F172A]">
                {(() => {
                  const cleanZ = String(landZoning || "").trim();
                  if (!cleanZ || /확인\s*(?:필요|중|예정)|미확인|^-$/.test(cleanZ)) {
                    return "공적장부 확인 필요";
                  }
                  const conflictObj =
                    (initialDoc as any)?.ledgerConflictCandidate ||
                    (initialDoc as any)?.body?.ledgerConflictCandidate ||
                    (ssotData as any)?.ledgerConflictCandidate;
                  const hasZoningConflict = Boolean(conflictObj?.zoningDistrict);
                  if (hasZoningConflict && !/공부\s*대조/.test(cleanZ)) {
                    return `${cleanZ} (메모 기준 · 공부 대조 확인 필요)`;
                  }
                  return cleanZ;
                })()}
              </strong>
            </div>
            {(multiParcels.length >= 2
              ? landCategoryLabel
              : landTerrainShape && !/확인\s*(?:필요|중|예정)|미확인|^-$/.test(String(landTerrainShape).trim())) && (
              <div className="p-3 bg-[#FAF9F5] rounded-lg">
                <span className="text-sm font-semibold text-[#64748B] block">
                  {multiParcels.length >= 2 ? "지목 구성" : "지형·형상"}
                </span>
                <strong className="text-base text-[#0F172A]">
                  {multiParcels.length >= 2 ? landCategoryLabel : landTerrainShape}
                </strong>
              </div>
            )}
            {officialLandPriceWonSqm > 0 && (
              <div className="p-3 bg-[#FAF9F5] rounded-lg">
                <span className="text-sm font-semibold text-[#64748B] block">
                  {multiParcels.length >= 2
                    ? multiParcels.every(
                        (p: any) =>
                          Number(p?.areaM2 ?? p?.areaSqm ?? p?.area_sqm ?? 0) > 0 &&
                          Number(p?.officialPricePerM2 ?? 0) > 0,
                      )
                      ? "개별공시지가 (가중평균)"
                      : "개별공시지가 (대표 필지)"
                    : "개별공시지가"}
                </span>
                <strong className="text-base text-[#0F172A] tabular-nums flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  {disclosurePolicy.hideAddressDetail ? (
                    formatBlindOfficialLandPriceBand(officialLandPriceWonSqm)
                  ) : (
                    <>
                      <span className="whitespace-nowrap">{`㎡당 ${officialLandPriceWonSqm.toLocaleString()}원`}</span>
                      <span className="whitespace-nowrap text-[#334155] font-bold">
                        {`(평당\u00A0약\u00A0${Math.round(officialLandPricePyeong / 10000).toLocaleString()}만원)`}
                      </span>
                    </>
                  )}
                </strong>
              </div>
            )}
          </div>

          {(() => {
            const rawConfirm =
              (initialDoc as any)?.landUseConfirm ||
              (initialDoc as any)?.body?.landUseConfirm ||
              (initialDoc as any)?.pptx_sections?.land?.landUseConfirm ||
              (ssotData as any)?.landUseConfirm;
            const lup =
              (initialDoc as any)?.enrichment?.landUsePlan ||
              (initialDoc as any)?.body?.enrichment?.landUsePlan ||
              (ssotData as any)?.enrichment?.landUsePlan ||
              {};
            const overlapArr: string[] = Array.isArray(lup?.zoningOverlap)
              ? lup.zoningOverlap.map((s: any) => String(s || "").trim()).filter(Boolean)
              : [];
            const splitRegTokens = (raw: unknown): string[] =>
              String(raw || "")
                .split(/[,·/\n]+/)
                .map((s) => s.replace(/<[^>]+>/g, "").trim())
                .filter(Boolean);
            const itemNames: string[] = [
              ...splitRegTokens(rawConfirm?.nationalLaw),
              ...splitRegTokens(rawConfirm?.otherLaws),
              ...splitRegTokens(lup?.otherLaws),
              ...splitRegTokens(lup?.zoningDistrict),
            ];
            for (const key of ["nationalItems", "otherItems", "localItems"] as const) {
              const list = rawConfirm?.[key];
              if (Array.isArray(list)) {
                for (const it of list) {
                  const nm = String(it?.name || "").trim();
                  if (nm) itemNames.push(nm);
                }
              }
            }
            const combined = Array.from(new Set([...overlapArr, ...itemNames]));
            const keyRegs = combined.filter((nm) =>
              /(지구단위계획|특정개발진흥|토지거래(?:계약에관한)?허가|가로구역|고도지구|경관지구|방화지구|정비구역|재개발|재건축)/.test(nm) &&
              !/^도시지역$/.test(nm),
            );
            const hasPermitZone = keyRegs.some((nm) => /토지거래(?:계약에관한)?허가/.test(nm));
            if (keyRegs.length === 0) return null;
            return (
              <div
                data-testid="mobile-im-land-regulations"
                className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-3 space-y-1.5 text-sm"
              >
                <span className="font-bold text-[#0F172A] block">주요 도시계획·규제 사항</span>
                <div className="flex flex-wrap gap-1.5">
                  {keyRegs.slice(0, 6).map((reg, i) => (
                    <span
                      key={i}
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-sm font-semibold break-keep ${
                        /토지거래(?:계약에관한)?허가/.test(reg)
                          ? "border-amber-300 bg-amber-50 text-amber-950"
                          : "border-[#CBD5E1] bg-white text-[#334155]"
                      }`}
                    >
                      {reg}
                    </span>
                  ))}
                </div>
                {hasPermitZone && (
                  <p className="text-sm text-[#64748B] leading-snug break-keep">
                    ※ 토지거래허가구역 포함 필지는 지목·용도(근린생활시설 등)·면적에 따라 허가 대상 여부가 달라질 수 있어 관할 구청 확인이 필요합니다.
                  </p>
                )}
              </div>
            );
          })()}

          {multiParcels.length >= 2 && disclosurePolicy.hideAddressDetail && (
            <div
              data-testid="mobile-im-multiparcel-blind-summary"
              className="rounded-md border border-[#CBD5E1] bg-[#FAF9F5] px-4 py-3 text-sm font-semibold text-[#334155] break-keep"
            >
              총 {multiParcels.length}필지 합산 기준 · 개별 필지 지번·면적·공시지가는 열람 승인 후 제공됩니다.
            </div>
          )}

          {multiParcels.length >= 2 && !disclosurePolicy.hideAddressDetail && (() => {
            const hasAnyParcelOfficialPrice = multiParcels.some(
              (p: any) => typeof p?.officialPricePerM2 === "number" && p.officialPricePerM2 > 0,
            );
            return (
            <div
              data-testid="mobile-im-multiparcel-table"
              className="rounded-md border border-[#CBD5E1]"
            >
              {/* Mobile stacked parcel cards (zero clipping at 390px @ 21px) */}
              <div className="sm:hidden divide-y divide-[#E2E8F0]">
                {multiParcels.map((p: any, idx: number) => {
                  const formattedLot =
                    typeof p?.pnu === "string" ? formatPnuLotShortLabel(p.pnu) : "";
                  const jibunText = disclosurePolicy.hideAddressDetail
                    ? `필지 ${idx + 1} (번지 비공개)`
                    : p?.jibun ||
                      (formattedLot ? `${formattedLot}번지` : `필지 ${idx + 1}`);
                  return (
                    <div key={p?.pnu || idx} className="p-3 space-y-1 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F172A] break-keep">{jibunText}</span>
                        <span className="text-[#475569] shrink-0">지목: {p?.landCategory || "-"}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                        <span className="font-semibold text-[#0F172A]">
                          면적:{" "}
                          {typeof p?.areaM2 === "number" && p.areaM2 > 0
                            ? `${Number(p.areaM2).toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
                            : "-"}
                        </span>
                        {hasAnyParcelOfficialPrice && (
                          <span className="text-[#334155]">
                            공시지가:{" "}
                            {typeof p?.officialPricePerM2 === "number" && p.officialPricePerM2 > 0
                              ? `${Math.round(p.officialPricePerM2).toLocaleString()}원/㎡`
                              : "-"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#FAF9F5] border-b border-[#CBD5E1] font-bold text-[#0F172A]">
                    <tr>
                      <th className="py-2 px-3">필지(지번)</th>
                      <th className="py-2 px-3">지목</th>
                      <th className="py-2 px-3 text-right">면적</th>
                      {hasAnyParcelOfficialPrice && (
                        <th className="py-2 px-3 text-right">공시지가(㎡)</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {multiParcels.map((p: any, idx: number) => {
                      const formattedLot =
                        typeof p?.pnu === "string" ? formatPnuLotShortLabel(p.pnu) : "";
                      const jibunText = disclosurePolicy.hideAddressDetail
                        ? `필지 ${idx + 1} (번지 비공개)`
                        : p?.jibun ||
                          (formattedLot ? `${formattedLot}번지` : `필지 ${idx + 1}`);
                      return (
                        <tr key={p?.pnu || idx}>
                          <td className="py-2 px-3 font-semibold text-[#0F172A]">{jibunText}</td>
                          <td className="py-2 px-3 text-[#334155]">{p?.landCategory || "-"}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#0F172A]">
                            {typeof p?.areaM2 === "number" && p.areaM2 > 0
                              ? `${Number(p.areaM2).toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
                              : "-"}
                          </td>
                          {hasAnyParcelOfficialPrice && (
                            <td className="py-2 px-3 text-right tabular-nums text-[#334155]">
                              {typeof p?.officialPricePerM2 === "number" && p.officialPricePerM2 > 0
                                ? `${Math.round(p.officialPricePerM2).toLocaleString()}원`
                                : "-"}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}

          {(disclosurePolicy.hideAddressDetail ? Boolean(cadastralImageUrl) : true) && (
            <div
              className="border-t border-[#E2E8F0] pt-3 space-y-2"
              data-testid="mobile-im-cadastral-map"
            >
              <div className="flex flex-col min-[420px]:flex-row [[data-font-scale=xlarge]_&]:flex-col min-[420px]:items-center min-[420px]:justify-between gap-1 text-sm font-semibold text-[#475569]">
                <span className="font-bold text-[#0F172A]">지적도 · 토지이용계획</span>
                <span className="whitespace-nowrap">
                  {disclosurePolicy.hideAddressDetail
                    ? "비공개 보호"
                    : !cadastralImageUrl || cadastralImgFailed
                      ? "공적장부 확인 안내"
                      : "토지이음 · V\u2011World"}
                </span>
              </div>
              {disclosurePolicy.hideAddressDetail ? (
                <div
                  data-testid="mobile-im-cadastral-blind-notice"
                  className="rounded-lg border border-slate-300 bg-[#FAF9F5] px-4 py-6 text-center text-sm font-semibold text-slate-700 break-keep"
                >
                  🔒 상세 번지와 원본 지적도는 역추적 방지를 위해 전용 열람 승인 후 제공됩니다.
                </div>
              ) : !cadastralImageUrl || cadastralImgFailed ? (
                <div
                  data-testid="mobile-im-cadastral-fallback"
                  className="rounded-xl bg-[#F8FAFC] px-3.5 py-3 space-y-2 text-left"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#0F172A] break-keep">
                      공적장부 필지 경계 확인 안내
                    </span>
                    <span className="inline-flex items-center rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-sm font-bold text-[#475569] whitespace-nowrap">
                      도면 원장 열람
                    </span>
                  </div>
                  <p className="text-sm text-[#475569] leading-relaxed break-keep">
                    공적장부 필지 경계 미조회 — 소재지 지번 기준 토지이음(eum.go.kr)·지적도 원문 대조 권장
                  </p>
                </div>
              ) : (
                <img
                  src={cadastralImageUrl}
                  alt=""
                  onError={() => setCadastralImgFailed(true)}
                  className="w-full max-h-[320px] object-contain rounded border border-[#E2E8F0] bg-white"
                />
              )}
            </div>
          )}
        </section>

        {/* Section 06: Rent Roll (A24) */}
        <section
          id="06_rentroll"
          data-section-id="06_rentroll"
          data-testid="mobile-im-section-06_rentroll"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          {rentRows.length > 10 && (
            <style>{`@media print { [data-rentroll-extra-row="true"] { display: table-row !important; } }`}</style>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["06_rentroll"] ?? "05"} 층별 임대차 현황
            </span>
            <span className="text-sm text-[#065F46] font-bold tabular-nums">
              {(() => {
                const formatRentHeaderManwon = (manwon: number): string => {
                  const rounded = Math.round(manwon);
                  if (!Number.isFinite(rounded) || rounded <= 0) return "0\u00A0원";
                  const eok = Math.floor(rounded / 10_000);
                  const rem = rounded % 10_000;
                  if (eok > 0) {
                    return rem > 0
                      ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만\u00A0원`
                      : `${eok.toLocaleString("ko-KR")}억\u00A0원`;
                  }
                  return `${rounded.toLocaleString("ko-KR")}만\u00A0원`;
                };
                const isMergedChildRow = (r: any): boolean => {
                  if (!r) return false;
                  const rawSt = String(r?.status || "").trim().toLowerCase();
                  const jm = `${String(r.tenantName || r.tenant_name || "")} ${String(r.note || r.remarks || "")} ${String(r.contract_scope || r.contractScope || "")} ${String(r.use || "")}`;
                  return rawSt === "merged_contract" || /통합\s*포함|금액\s*합산|에\s*합산|〃/.test(jm);
                };
                const confirmedCount = rentRows.filter((r: any) => {
                  if (isMergedChildRow(r)) return true;
                  const rawSt = String(r?.status || "").trim().toLowerCase();
                  if (rawSt === "unconfirmed") return false;
                  if (rawSt === "vacant" || rawSt === "owner" || rawSt === "jeonse" || rawSt === "occupied") {
                    const hasAmt =
                      Number(r?.depositManwon ?? r?.deposit_manwon ?? r?.depositKrw ?? 0) > 0 ||
                      Number(r?.monthlyRentManwon ?? r?.monthly_rent_manwon ?? r?.rentKrw ?? 0) > 0;
                    return rawSt === "vacant" || rawSt === "owner" || hasAmt;
                  }
                  return false;
                }).length;
                if (rentRows.length > 0 && confirmedCount === 0 && monthlyRentDisplayManwon <= 0) {
                  return "임대 내역 확인 중";
                }
                const vacantCount = rentRows.filter(
                  (r: any) => String(r?.status || "").trim().toLowerCase() === "vacant",
                ).length;
                const hasUnconfirmedRows = rentRows.some((r: any) => {
                  if (isMergedChildRow(r)) return false;
                  const rawSt = String(r?.status || "").trim().toLowerCase();
                  if (rawSt === "unconfirmed") return true;
                  if (rawSt === "vacant" || rawSt === "owner" || rawSt === "jeonse") return false;
                  const dep = Number(r?.depositManwon ?? r?.deposit_manwon ?? r?.depositKrw ?? 0);
                  const rent = Number(r?.monthlyRentManwon ?? r?.monthly_rent_manwon ?? r?.rentKrw ?? 0);
                  return dep <= 0 && rent <= 0;
                });
                const occPart =
                  !hasUnconfirmedRows && confirmedCount > 0
                    ? vacantCount > 0
                      ? ` · 공실 ${vacantCount}개 호실`
                      : " · 전 호실 임대중"
                    : hasUnconfirmedRows && confirmedCount > 0
                    ? ` · 확인 ${confirmedCount}/${rentRows.length}호실`
                    : "";
                return `계약 월세 합계: ${formatRentHeaderManwon(monthlyRentDisplayManwon)}${occPart}`;
              })()}
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">층별 임대차 현황</h2>

          {rentRows.length > 0 && (() => {
            const mergedChildCount = rentRows.filter((r: any) => {
              if (!r) return false;
              const st = String(r.status || "").trim().toLowerCase();
              const jm = `${String(r.tenantName || r.tenant_name || "")} ${String(r.note || r.remarks || "")} ${String(r.contract_scope || r.contractScope || "")} ${String(r.use || "")}`;
              return st === "merged_contract" || /통합\s*포함|금액\s*합산|에\s*합산|〃/.test(jm);
            }).length;
            const contractCount = Math.max(1, rentRows.length - mergedChildCount);
            const rowMgmtManwon = rentRows.reduce((acc: number, r: any) => {
              const fee =
                r?.maintenanceFeeKrw != null
                  ? Number(r.maintenanceFeeKrw) / 10000
                  : Number(r?.maintenanceManwon ?? r?.managementFeeManwon ?? r?.mgmt_fee_manwon ?? 0);
              return acc + (Number.isFinite(fee) && fee > 0 ? fee : 0);
            }, 0);
            const canonicalBodyMgmt = resolveCanonicalImMgmtFeeManwon(
              initialDoc as Record<string, any> | undefined,
            );
            const totalMgmtManwon =
              rowMgmtManwon > 0 ? rowMgmtManwon : canonicalBodyMgmt;
            return (
              <p className="text-sm font-semibold text-[#475569] tabular-nums -mt-2">
                {mergedChildCount > 0
                  ? `${rentRows.length}개 호실 · ${contractCount}계약 (통합계약 1건 금액 합산)`
                  : `${rentRows.length}개 호실`}
                {totalMgmtManwon > 0
                  ? ` · 관리비 월 ${Number(totalMgmtManwon.toFixed(1)).toLocaleString("ko-KR")}만 원 별도 (월세·수익률 미포함)`
                  : ""}
              </p>
            );
          })()}

          {(() => {
            const normalizeViewerRentRow = (r: any, idx: number) => {
              const floorLabel = r.floor || "-";
              const rawRowStatus = String(r.status || "").trim().toLowerCase();
              const hasExplicitDep =
                (r.depositManwon !== undefined && r.depositManwon !== null && r.depositManwon !== "") ||
                (r.deposit_manwon !== undefined && r.deposit_manwon !== null && r.deposit_manwon !== "") ||
                (r.depositKrw !== undefined && r.depositKrw !== null && r.depositKrw !== "");
              const hasExplicitRent =
                (r.monthlyRentManwon !== undefined && r.monthlyRentManwon !== null && r.monthlyRentManwon !== "") ||
                (r.monthly_rent_manwon !== undefined && r.monthly_rent_manwon !== null && r.monthly_rent_manwon !== "") ||
                (r.rentKrw !== undefined && r.rentKrw !== null && r.rentKrw !== "");
              const depManwon =
                r.depositManwon !== undefined && r.depositManwon !== null && r.depositManwon !== ""
                  ? Number(r.depositManwon)
                  : r.deposit_manwon !== undefined && r.deposit_manwon !== null && r.deposit_manwon !== ""
                  ? Number(r.deposit_manwon)
                  : Math.round((Number(r.depositKrw) || 0) / 10000);
              const rentManwon =
                r.monthlyRentManwon !== undefined
                  ? Number(r.monthlyRentManwon)
                  : Math.round((Number(r.rentKrw) || 0) / 10000);
              const isJeonseRow =
                rawRowStatus === "jeonse" ||
                (rawRowStatus !== "vacant" &&
                  rawRowStatus !== "owner" &&
                  rawRowStatus !== "unconfirmed" &&
                  (/전세/.test(String(r.note || r.use || r.unit || "")) ||
                    (depManwon > 0 && rentManwon === 0 && r.monthlyRentInputState === "entered")));
              const joinedMetaForRow = `${String(r.tenantName || r.tenant_name || "")} ${String(r.note || r.remarks || "")} ${String(r.contract_scope || r.contractScope || "")} ${String(r.use || "")}`;
              const isMergedChildRow =
                rawRowStatus === "merged_contract" ||
                /통합\s*포함|금액\s*합산|에\s*합산|〃/.test(joinedMetaForRow);
              const isUnconfirmedRow =
                !isMergedChildRow &&
                (rawRowStatus === "unconfirmed" ||
                  (!isJeonseRow &&
                    rawRowStatus !== "vacant" &&
                    rawRowStatus !== "owner" &&
                    ((!hasExplicitDep && !hasExplicitRent) ||
                      (depManwon === 0 &&
                        rentManwon === 0 &&
                        r.depositInputState !== "entered" &&
                        r.monthlyRentInputState !== "entered"))));
              const formatRowManwonKo = (manwon: number): string => {
                const rounded = Math.round(manwon);
                if (!Number.isFinite(rounded) || rounded <= 0) return "0\u00A0원";
                const eok = Math.floor(rounded / 10_000);
                const rem = rounded % 10_000;
                if (eok > 0) {
                  return rem > 0
                    ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만\u00A0원`
                    : `${eok.toLocaleString("ko-KR")}억\u00A0원`;
                }
                return `${rounded.toLocaleString("ko-KR")}만\u00A0원`;
              };
              const rawUseLabel = isUnconfirmedRow
                ? "미확인"
                : rawRowStatus === "vacant"
                ? "공실"
                : rawRowStatus === "owner"
                ? r.use && /입주|명도/.test(String(r.use))
                  ? String(r.use)
                  : "자가사용"
                : isJeonseRow
                ? maskImTenantDisplay(r, disclosurePolicy, "전세")
                : maskImTenantDisplay(r, disclosurePolicy, "임대 중");
              const mergedScopeTag = (() => {
                const noteTxt = `${String(r.contract_scope || r.contractScope || "")} ${String(r.contract_group || r.contractGroup || "")} ${String(r.note || "")} ${String(r.remarks || "")} ${String(r.tenantName || r.tenant_name || "")} ${String(r.unit || "")}`;
                if (/통합\s*계약|통합\s*포함|B\d+\s*[~·+]\s*B\d+\s*통합|금액\s*합산|merged_contract|\(합산\)/i.test(noteTxt)) {
                  const scopeMatch = noteTxt.match(/(B\d+\s*[·+~]\s*B\d+|지하\s*\d+층\s*[·+~]\s*\d+층)/i);
                  return scopeMatch ? `${scopeMatch[1].replace(/\s+/g, "")} 통합계약` : "통합계약";
                }
                return "";
              })();
              const baseUseLabel = String(rawUseLabel)
                .replace(/임대\s*\(메모\s*반영\)/g, "임대 중")
                .replace(/전세\s*\(메모\s*반영\)/g, "전세")
                .replace(/\s*\(메모\s*반영\)/g, "")
                .trim() || rawUseLabel;
              const useLabel =
                mergedScopeTag && !baseUseLabel.includes("통합")
                  ? `${baseUseLabel} (${mergedScopeTag})`
                  : baseUseLabel;
              const depCellText = isMergedChildRow
                ? "-"
                : isUnconfirmedRow
                  ? "미확인"
                  : rawRowStatus === "vacant" || (rawRowStatus === "owner" && depManwon === 0)
                    ? "-"
                    : !hasExplicitDep
                      ? "미확인"
                      : formatRowManwonKo(depManwon);
              const rentCellText = isMergedChildRow
                ? "B1에 금액합산"
                : isUnconfirmedRow
                  ? "미확인"
                  : rawRowStatus === "vacant" || (rawRowStatus === "owner" && rentManwon === 0)
                    ? "-"
                    : isJeonseRow
                      ? "전세"
                      : formatRowManwonKo(rentManwon);
              const rawUnitSqm = Number(r.areaSqm ?? r.area_sqm ?? r.leasedAreaSqm ?? 0);
              const unitAreaLabel =
                rawUnitSqm > 0
                  ? disclosurePolicy.hideAddressDetail
                    ? `약 ${Math.max(10, Math.round(rawUnitSqm / 10) * 10)}㎡`
                    : `${rawUnitSqm.toFixed(2)}㎡`
                  : "";
              const parkNoteMatch = !disclosurePolicy.hideAddressDetail
                ? String(r.note || r.remarks || "").match(/공원\s*기준\s*B?\d+F?(?:\s*\(합산\))?/)
                : null;
              const parkNoteLabel = parkNoteMatch ? parkNoteMatch[0] : "";
              const rawExpiry = String(
                r.leaseExpiry ?? r.expiryDate ?? r.expiry_date ?? r.lease_end ?? ""
              ).trim();
              const expiryLabel =
                !rawExpiry || rawExpiry === "-"
                  ? "-"
                  : rawExpiry.replace(/^20(\d{2})-(\d{2})$/, "$1.$2");
              const rfNoteStr = String(r.note || r.remarks || r.memo || "");
              const rfVal =
                typeof r.rentFreeMonths === "number" && r.rentFreeMonths > 0
                  ? r.rentFreeMonths
                  : (() => {
                      const m =
                        rfNoteStr.match(/(?:렌트프리|무상\s*(?:임대|기간))\s*(?:(?:최초|첫해|입주\s*첫해|매년|연|1회|일회성)\s*)?(\d+(?:\.\d+)?)\s*개월/) ||
                        rfNoteStr.match(/(?:(?:최초|첫해|입주\s*첫해|매년|연|1회|일회성)\s*)?(\d+(?:\.\d+)?)\s*개월\s*(?:렌트프리|무상\s*(?:임대|기간))/);
                      return m ? Number(m[1]) : 0;
                    })();
              const parsedRfEndDate = extractRentFreeEndDateLabel(rfNoteStr);
              const rfExplicitRec = String(r.rentFreeRecurrence ?? r.rent_free_recurrence ?? "").trim();
              const rfIsOneTime =
                rfExplicitRec === "first_year" ||
                rfExplicitRec === "one_time" ||
                Boolean(parsedRfEndDate) ||
                /최초|첫해|입주\s*첫해|일회성|1회성|1회|이번\s*한\s*번|한\s*번만/.test(rfNoteStr);
              const rfIsAnnual =
                !rfIsOneTime &&
                (rfExplicitRec === "annual" || /매년|(?:^|[\s(·,/])연\s*\d/.test(rfNoteStr));
              const rentFreeBadge =
                rfVal > 0
                  ? rfIsAnnual
                    ? `매년 ${rfVal}개월 렌트프리`
                    : rfIsOneTime
                      ? parsedRfEndDate
                        ? `렌트프리 ${rfVal}개월(${parsedRfEndDate} · 1회)`
                        : `첫해 ${rfVal}개월 렌트프리`
                      : `렌트프리 ${rfVal}개월`
                  : parsedRfEndDate && RF_CUE_RE.test(rfNoteStr)
                    ? `렌트프리(${parsedRfEndDate} · 1회)`
                    : "";
              const rowConditionNote = (() => {
                const rawNote = rfNoteStr.trim();
                if (!rawNote || rawNote === "-") return "";
                const cleaned = rawNote
                  .replace(/공원\s*기준\s*B?\d+F?(?:\s*\(합산\))?/g, "")
                  .replace(/\s{2,}/g, " ")
                  .trim();
                if (!cleaned) return "";
                if (/소송|연체|명도|퇴거|갱신|원상복구|특약|협의|해지|인도/.test(cleaned)) {
                  return cleaned;
                }
                if (!rentFreeBadge && cleaned.length <= 60 && !/^(?:전세|월세|공실|자가사용|임대중|미확인)$/.test(cleaned)) {
                  return cleaned;
                }
                return "";
              })();
              const isCollapsedOnScreen = idx >= 10 && !showAllRentRows;
              return {
                floorLabel,
                useLabel,
                depCellText,
                rentCellText,
                expiryLabel,
                rentFreeBadge,
                rowConditionNote,
                unitAreaLabel,
                parkNoteLabel,
                isCollapsedOnScreen,
              };
            };

            return (
              <div className="rounded-xl border border-[#CBD5E1] tabular-nums">
                {/* Mobile stacked rent-roll cards (zero horizontal clipping at 390px @ 21px) */}
                <div className="sm:hidden divide-y divide-[#E2E8F0]">
                  {rentRows.length === 0 ? (
                    <div className="py-8 text-center text-sm text-[#64748B]">
                      등록된 호실 임대차 정보가 없습니다.
                    </div>
                  ) : (
                    rentRows.map((r: any, idx: number) => {
                      const row = normalizeViewerRentRow(r, idx);
                      return (
                        <div
                          key={idx}
                          data-rentroll-extra-card={idx >= 10 ? "true" : undefined}
                          className={row.isCollapsedOnScreen ? "hidden p-3 space-y-1.5" : "p-3 space-y-1.5"}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-[#0F172A]">
                              {row.floorLabel}
                              {row.unitAreaLabel ? (
                                <span className="ml-1.5 font-semibold text-[#64748B] tabular-nums">{row.unitAreaLabel}</span>
                              ) : null}
                            </span>
                            <span className="text-sm font-semibold text-[#334155] break-keep">
                              {row.useLabel}
                              {row.parkNoteLabel ? ` · ${row.parkNoteLabel}` : ""}
                            </span>
                          </div>
                          {row.rentFreeBadge && (
                            <div>
                              <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-sm font-bold text-amber-950">
                                {row.rentFreeBadge}
                              </span>
                            </div>
                          )}
                          {row.rowConditionNote && (
                            <p className="text-sm font-semibold text-[#92400E] break-keep">
                              비고: {row.rowConditionNote}
                            </p>
                          )}
                          {row.useLabel === "공실" && row.depCellText === "-" && row.rentCellText === "-" ? null : row.rentCellText === "전세" ? (
                            <div className="flex items-baseline justify-between gap-2 pt-0.5 text-sm tabular-nums">
                              <span className="text-[#475569]">전세 보증금</span>
                              <strong className="text-[#0F172A]">{row.depCellText}</strong>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 items-baseline gap-2 pt-0.5 text-sm tabular-nums">
                              <span className="text-[#475569]">
                                보증금 <strong className="text-[#0F172A]">{row.depCellText}</strong>
                              </span>
                              <span className="text-[#475569] text-right">
                                월세 <strong className="text-[#0F172A]">{row.rentCellText}</strong>
                              </span>
                            </div>
                          )}
                          {row.expiryLabel !== "-" && (
                            <div className="text-sm text-[#64748B] tabular-nums">만기 {row.expiryLabel}</div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Tablet / Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="bg-[#FAF9F5] border-b border-[#CBD5E1] font-bold text-[#0F172A]">
                      <tr>
                        <th className="sticky left-0 z-10 bg-[#FAF9F5] py-2.5 px-2.5 sm:px-3 whitespace-nowrap">층</th>
                        <th className="py-2.5 px-2.5 sm:px-3">
                          {disclosurePolicy.hideTenantNames ? "업종 (상호 비공개)" : "임차인·업종"}
                        </th>
                        <th className="py-2.5 px-2.5 sm:px-3 text-right whitespace-nowrap">보증금</th>
                        <th className="py-2.5 px-2.5 sm:px-3 text-right whitespace-nowrap">월세</th>
                        <th className="py-2.5 px-2.5 sm:px-3 text-right whitespace-nowrap">만기</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {rentRows.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-sm text-[#64748B]">
                            등록된 호실 임대차 정보가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        rentRows.map((r: any, idx: number) => {
                          const row = normalizeViewerRentRow(r, idx);
                          return (
                            <tr
                              key={idx}
                              data-rentroll-extra-row={idx >= 10 ? "true" : undefined}
                              className={
                                row.isCollapsedOnScreen
                                  ? "hidden print:table-row hover:bg-[#F8FAFC]"
                                  : "hover:bg-[#F8FAFC]"
                              }
                            >
                              <td className="sticky left-0 z-10 bg-white py-2 px-2.5 sm:px-3 font-bold text-[#0F172A] whitespace-nowrap tabular-nums">
                                {row.floorLabel}
                                {row.unitAreaLabel ? (
                                  <span className="block text-sm font-medium text-[#64748B]">{row.unitAreaLabel}</span>
                                ) : null}
                              </td>
                              <td className="py-2 px-2.5 sm:px-3 text-[#334155] break-keep [overflow-wrap:anywhere]">
                                <span>
                                  {row.useLabel}
                                  {row.parkNoteLabel ? (
                                    <span className="ml-1 text-sm text-[#64748B]">({row.parkNoteLabel})</span>
                                  ) : null}
                                </span>
                                {row.rentFreeBadge && (
                                  <>
                                    {" "}
                                    <span className="ml-1 inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-sm font-bold text-amber-950 whitespace-nowrap">
                                      {row.rentFreeBadge}
                                    </span>
                                  </>
                                )}
                                {row.rowConditionNote && (
                                  <span className="block text-sm font-semibold text-[#92400E] mt-0.5 break-keep">
                                    비고: {row.rowConditionNote}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums font-semibold text-[#0F172A] whitespace-nowrap">
                                {row.depCellText}
                              </td>
                              <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                                {row.rentCellText.includes("전세") ? "— (전세)" : row.rentCellText}
                              </td>
                              <td className="py-2 px-2.5 sm:px-3 text-right tabular-nums text-[#475569] whitespace-nowrap">{row.expiryLabel}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {!disclosurePolicy.hideAddressDetail &&
            rentRows.some((r: any) =>
              /공원\s*기준/.test(
                `${String(r?.note || "")} ${String(r?.remark || "")} ${String(r?.memo || "")} ${String(r?.lease_state || "")}`
              )
            ) && (
              <p className="text-sm text-[#64748B]">
                ※ 공원기준: 경사지 단차에 따른 공원 출입 레벨 기준 층수(공부상 층수와 상이)
              </p>
            )}

          {rentRows.some((r: any) =>
            /관리비\s*별도|별도\(미확인\)/.test(
              `${String(r?.note || "")} ${String(r?.remark || "")} ${String(r?.memo || "")}`,
            ),
          ) && (
            <p
              data-testid="mobile-im-separate-mgmt-note"
              className="text-sm font-semibold text-[#475569] break-keep"
            >
              ※ 비고(공통): 관리비 별도(금액 미확인)
            </p>
          )}

          {(rentrollSec?.data?.rentFreeSummary ||
            basicDoc.facts.rent.rentFreeSummary ||
            rentRows.some(
              (r: any) =>
                Number(
                  r?.rentFreeMonths ??
                    r?.rent_free_months ??
                    r?.rentFreeMonthsPerYear ??
                    0,
                ) > 0 ||
                /렌트\s*프리|무상\s*임대|임대료\s*면제/.test(
                  `${String(r?.note || "")} ${String(r?.memo || "")} ${String(r?.remark || "")}`,
                ),
            )) && (() => {
            const rfCompare = computeRentFreeEffectiveYield({
              floorLeases: rentRows,
              askingPriceKrw: basicDoc.facts.transaction.askingPriceKrw,
              depositKrw: basicDoc.facts.rent.depositTotalKrw,
              nominalAnnualRentKrw: annualRentKrw,
            });
            const fmtAnnualMan = (man: number): string => {
              const rounded = Math.round(man);
              if (rounded >= 10_000) {
                const eok = Math.floor(rounded / 10_000);
                const rem = rounded % 10_000;
                return rem > 0
                  ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만\u00A0원`
                  : `${eok.toLocaleString("ko-KR")}억\u00A0원`;
              }
              return `${rounded.toLocaleString("ko-KR")}만\u00A0원`;
            };
            const nominalAnnualMan = Math.round((Number(annualRentKrw) || 0) / 10_000);
            const effAnnualMan =
              typeof rfCompare.effectiveAnnualRentKrw === "number"
                ? Math.round(rfCompare.effectiveAnnualRentKrw / 10_000)
                : nominalAnnualMan;
            const hasExactAnnualDiff =
              nominalAnnualMan > 0 && effAnnualMan > 0 && nominalAnnualMan > effAnnualMan;
            const steadyYieldNote =
              rfCompare.hasMixedRecurrence && rfCompare.steadyStateYieldNetOfDeposit != null
                ? ` · 2년차부터 ${rfCompare.steadyStateYieldNetOfDeposit.toFixed(2)}%`
                : "";
            return (
              <p
                data-testid="mobile-im-rentfree-note"
                className="rounded-lg border border-slate-200 border-l-[3px] border-l-[#0F172A] bg-[#F8FAFC] px-3.5 py-2 text-sm font-semibold text-[#0F172A] break-keep tabular-nums"
              >
                {hasExactAnnualDiff
                  ? `※ 연간 계약 월세 ${fmtAnnualMan(nominalAnnualMan)} → ${rfCompare.isOneTimeOrFirstYear ? "첫해 렌트프리 반영 시" : "렌트프리 반영 시"} ${fmtAnnualMan(effAnnualMan)}${rfCompare.effectiveYieldNetOfDeposit != null ? ` (${rfCompare.effectiveYieldNetOfDeposit.toFixed(2)}%)` : ""}${steadyYieldNote}`
                  : "※ 렌트프리 약정 기간을 반영하면 해당 기간 임대수입이 계약 월세 12개월분보다 줄어듭니다."}
              </p>
            );
          })()}

          {rentRows.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllRentRows((prev) => !prev)}
              data-testid="rentroll-toggle-btn"
              className="w-full min-h-[44px] py-2.5 px-4 rounded-md border border-[#CBD5E1] bg-[#FAF9F5] hover:bg-[#F1F5F9] text-sm font-bold text-[#1D4ED8] transition-colors cursor-pointer no-print"
            >
              {showAllRentRows
                ? "10개 호실만 접기"
                : `전체 ${rentRows.length}개 호실 모두 보기`}
            </button>
          )}

          {expectedRentRows.length > 0 && (
            <div
              className="pt-3 mt-3 border-t border-dashed border-[#CBD5E1] space-y-2"
              data-testid="mobile-im-expected-rentroll"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-[#0F172A]">기대수익률 임대차 현황</h3>
                {expectedYieldPct > 0 && (
                  <span className="text-sm font-bold text-[#92400E] bg-[#FEF3C7] px-2.5 py-0.5 rounded-full">
                    기대수익률 {expectedYieldPct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="overflow-x-auto rounded-md border border-[#FCD34D]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#FFFBEB] border-b border-[#FCD34D] font-bold text-[#0F172A]">
                    <tr>
                      <th className="py-2 px-2 sm:px-3 whitespace-nowrap">층</th>
                      <th className="py-2 px-2 sm:px-3">
                        {disclosurePolicy.hideTenantNames ? "업종 (상호 비공개)" : "임차인·업종"}
                      </th>
                      <th className="py-2 px-2 sm:px-3 text-right whitespace-nowrap">보증금(만)</th>
                      <th className="py-2 px-2 sm:px-3 text-right whitespace-nowrap">월세(만)</th>
                      <th className="py-2 px-2 sm:px-3 text-right whitespace-nowrap">비고/조건</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#FDE68A]">
                    {expectedRentRows.map((er: any, idx: number) => {
                      const base = rentRows[idx] ?? rentRows.find((br: any) => String(br?.floor ?? "").trim() === String(er?.floor ?? "").trim());
                      const floorLabel = String(er?.floor ?? "-").trim() || "-";
                      const useLabel = maskImTenantDisplay(er, disclosurePolicy, "-");
                      const baseUseLabel = base ? maskImTenantDisplay(base, disclosurePolicy, "") : "";
                      const depMan =
                        Number(
                          er?.depositManwon ??
                            er?.deposit_manwon ??
                            (Number(er?.depositKrw ?? er?.deposit_krw) || 0) / 10000
                        ) || 0;
                      const baseDep = base
                        ? Number(
                            base?.depositManwon ??
                              base?.deposit_manwon ??
                              (Number(base?.depositKrw ?? base?.deposit_krw) || 0) / 10000
                          ) || 0
                        : depMan;
                      const rentMan =
                        Number(
                          er?.monthlyRentManwon ??
                            er?.monthly_rent_manwon ??
                            er?.rent_manwon ??
                            er?.monthlyRent ??
                            (Number(er?.rentKrw ?? er?.monthly_rent_krw ?? er?.rent_krw) || 0) /
                              10000
                        ) || 0;
                      const baseRent = base
                        ? Number(
                            base?.monthlyRentManwon ??
                              base?.monthly_rent_manwon ??
                              base?.rent_manwon ??
                              (Number(base?.rentKrw ?? base?.monthly_rent_krw ?? base?.rent_krw) ||
                                0) / 10000
                          ) || 0
                        : rentMan;
                      const rawStatus = String(er?.status ?? "").trim();
                      const statusLabelKo =
                        rawStatus === "occupied"
                          ? "임대"
                          : rawStatus === "vacant"
                          ? "공실"
                          : rawStatus === "owner"
                          ? "자가사용"
                          : rawStatus;
                      const rawNote = String(er?.note ?? "").trim();
                      const translatedNote =
                        rawNote === "occupied"
                          ? "임대"
                          : rawNote === "vacant"
                          ? "공실"
                          : rawNote === "owner"
                          ? "자가사용"
                          : rawNote;
                      const noteLabel = translatedNote || statusLabelKo || "-";
                      const depChanged = Boolean(base) && Math.round(depMan) !== Math.round(baseDep);
                      const rentChanged = Boolean(base) && Math.round(rentMan) !== Math.round(baseRent);
                      const useChanged = Boolean(base) && useLabel !== baseUseLabel;
                      return (
                        <tr key={idx} className="hover:bg-[#FFFDF5]">
                          <td className="py-2 px-2 sm:px-3 font-bold text-[#0F172A] whitespace-nowrap">{floorLabel}</td>
                          <td className={`py-2 px-2 sm:px-3 break-keep ${useChanged ? "italic bg-[#FDF8EC] text-[#8E6A20] font-semibold" : "text-[#334155]"}`}>{useLabel}</td>
                          <td className={`py-2 px-2 sm:px-3 text-right tabular-nums whitespace-nowrap ${depChanged ? "italic bg-[#FDF8EC] text-[#8E6A20] font-semibold" : "font-semibold text-[#0F172A]"}`}>{depMan.toLocaleString()}</td>
                          <td className={`py-2 px-2 sm:px-3 text-right tabular-nums whitespace-nowrap ${rentChanged ? "italic bg-[#FDF8EC] text-[#8E6A20] font-bold" : "font-bold text-[#1D4ED8]"}`}>{rentMan.toLocaleString()}</td>
                          <td className="py-2 px-2 sm:px-3 text-right text-sm text-[#64748B] whitespace-nowrap">{noteLabel}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-[#8E6A20] italic">
                * 현행 대비 기대수익률 전환으로 변경된 항목은 이탤릭·음영으로 표시됩니다.
              </p>
            </div>
          )}
        </section>

        {/* Section 07: Cash Flow / Yield (A23) */}
        <section
          id="07_yield"
          data-section-id="07_yield"
          data-testid="mobile-im-section-07_yield"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["07_yield"] ?? "06"} 수지 및 수익률 분석
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">수익률 산출 내역</h2>
          {(() => {
            const fmtSectionMan = (man: number): string => {
              const rounded = Math.round(man);
              if (!Number.isFinite(rounded) || rounded <= 0) return "0\u00A0원";
              if (rounded >= 10_000) {
                const eokPart = Math.floor(rounded / 10_000);
                const remPart = rounded % 10_000;
                return remPart > 0
                  ? `${eokPart.toLocaleString("ko-KR")}억 ${remPart.toLocaleString("ko-KR")}만\u00A0원`
                  : `${eokPart.toLocaleString("ko-KR")}억\u00A0원`;
              }
              return `${rounded.toLocaleString("ko-KR")}만\u00A0원`;
            };
            const askingPriceKrwVal = Number(basicDoc.facts.transaction.askingPriceKrw || 0);
            const grossTotalYieldPct =
              annualRentKrw > 0 && askingPriceKrwVal > 0
                ? (annualRentKrw / askingPriceKrwVal) * 100
                : 0;
            return (
          <div className="p-4 bg-[#F0FDF4] rounded-md border border-[#BBF7D0] space-y-2">
            <div className="flex justify-between text-base">
              <span className="text-[#334155]">연간 총 임대수익</span>
              <strong className="text-[#0F172A] tabular-nums whitespace-nowrap">
                {fmtSectionMan(annualRentKrw / 10000)}
              </strong>
            </div>
            {(() => {
              const rawSsotDep = (ssotData as Record<string, any> | undefined)?.total_deposit_manwon ??
                (initialDoc as Record<string, any> | undefined)?.ssot_summary?.total_deposit_manwon;
              const unconfirmedRowCount = rentRows.filter((r: any) => {
                const st = String(r.status || "").toLowerCase();
                if (st === "unconfirmed" || st === "unknown") return true;
                if (st === "vacant" || st === "self_use" || st === "owner_occupied" || st === "free" || st === "merged_contract") return false;
                const depRaw = r.depositManwon ?? r.deposit_manwon;
                const rentRaw = r.monthlyRentManwon ?? r.monthly_rent_manwon;
                return (depRaw === undefined || depRaw === null || depRaw === "") &&
                  (rentRaw === undefined || rentRaw === null || rentRaw === "") &&
                  st !== "jeonse";
              }).length;
              const confirmedRowCount = Math.max(0, rentRows.length - unconfirmedRowCount);
              const hasConfirmedTotalDep =
                (rawSsotDep !== undefined && rawSsotDep !== null && rawSsotDep !== "" && Number.isFinite(Number(rawSsotDep))) ||
                (rentRows.length > 0 &&
                  rentRows.some(
                    (r: any) =>
                      (r.depositManwon !== undefined && r.depositManwon !== null && r.depositManwon !== "") ||
                      (r.deposit_manwon !== undefined && r.deposit_manwon !== null && r.deposit_manwon !== "")
                  ));
              const totalDepManwonVal =
                rawSsotDep !== undefined && rawSsotDep !== null && rawSsotDep !== ""
                  ? Number(rawSsotDep)
                  : Number(leasedRentRollSummary?.sums.depositManwon ?? basicDoc.facts.rent.depositTotalManwon ?? 0) || 0;
              const memoDepHint =
                ((initialDoc as Record<string, any> | undefined)?.body?.memo_deposit_hint?.label as string | undefined) ||
                "";
              // F-02 & F-04: Never show "0원" as building-wide total deposit when unconfirmed rows exist
              const totalDepLabel =
                (unconfirmedRowCount > 0 || rentRows.length === 0) && totalDepManwonVal === 0
                  ? memoDepHint || (unconfirmedRowCount > 0 ? `미확인 (확인 ${confirmedRowCount}/${rentRows.length}호실)` : "미확인")
                  : !hasConfirmedTotalDep
                    ? memoDepHint || "미확인"
                    : unconfirmedRowCount > 0
                      ? `${fmtSectionMan(totalDepManwonVal)} (${confirmedRowCount}/${rentRows.length}호실 확인 · 미확인 제외)`
                      : totalDepManwonVal === 0
                        ? "0\u00A0원"
                        : fmtSectionMan(totalDepManwonVal);
              return (
                <div className="flex justify-between gap-2 text-base" data-testid="mobile-im-deposit-summary-row">
                  <span className="text-[#334155]">임대보증금 총액</span>
                  <strong className="text-[#0F172A] tabular-nums text-right break-keep">{totalDepLabel}</strong>
                </div>
              );
            })()}
            {(() => {
              const askingKrwVal = Number(basicDoc.facts.transaction.askingPriceKrw || 0);
              const depKrwVal = Number(basicDoc.facts.rent.depositTotalKrw || 0);
              const netInvKrwVal = askingKrwVal > 0 && depKrwVal > 0 ? askingKrwVal - depKrwVal : 0;
              if (netInvKrwVal <= 0) return null;
              return (
                <div className="flex justify-between gap-3 text-base" data-testid="mobile-im-net-investment-row">
                  <span className="text-[#334155]">보증금 차감 매입가 (실투자금)</span>
                  <strong className="text-[#0F172A] tabular-nums text-right whitespace-nowrap">
                    {fmtSectionMan(netInvKrwVal / 10000)}
                  </strong>
                </div>
              );
            })()}
            {(() => {
              const displayCurrentYieldPct =
                Number(
                  coverSec?.data?.grossYieldPct ??
                    basicDoc.facts.valuation.grossYieldPct ??
                    0
                ) || capRatePct;
              const showGrossTotalSub =
                grossTotalYieldPct > 0 &&
                Math.abs(grossTotalYieldPct - displayCurrentYieldPct) >= 0.02;
              const rentFreeYieldSummary = computeRentFreeEffectiveYield({
                floorLeases: rentRows,
                askingPriceKrw: basicDoc.facts.transaction.askingPriceKrw,
                depositKrw: basicDoc.facts.rent.depositTotalKrw,
                nominalAnnualRentKrw: annualRentKrw,
              });
              const hasEffectiveRentFreeYield =
                rentFreeYieldSummary.hasRentFree &&
                rentFreeYieldSummary.effectiveYieldNetOfDeposit !== null &&
                displayCurrentYieldPct > 0 &&
                annualRentKrw > 0;
              return (
                <>
                  <div className="flex justify-between gap-3 text-base font-extrabold pt-2 border-t border-[#86EFAC]">
                    <span className="text-[#065F46]">
                      실투자 수익률
                      {(basicDoc.facts.rent.vacantCount ?? 0) > 0 ||
                      (basicDoc.facts.rent.occupancyRatePct > 0 &&
                        basicDoc.facts.rent.occupancyRatePct < 100)
                        ? " · 일부 공실"
                        : ""}
                    </span>
                    <span className="text-[#065F46] tabular-nums text-right whitespace-nowrap">
                      {displayCurrentYieldPct > 0 && annualRentKrw > 0
                        ? `${displayCurrentYieldPct.toFixed(2)}%`
                        : "산출 대기"}
                    </span>
                  </div>
                  {hasEffectiveRentFreeYield && (
                    <div
                      data-testid="mobile-im-effective-rentfree-yield-row"
                      className="flex justify-between gap-3 text-base font-bold text-[#047857]"
                    >
                      <span>{rentFreeYieldSummary.yieldRowLabel}</span>
                      <span className="tabular-nums text-right whitespace-nowrap">
                        {rentFreeYieldSummary.effectiveYieldNetOfDeposit!.toFixed(2)}%
                      </span>
                    </div>
                  )}
                  {hasEffectiveRentFreeYield &&
                    rentFreeYieldSummary.hasMixedRecurrence &&
                    rentFreeYieldSummary.steadyStateYieldNetOfDeposit != null &&
                    Math.abs(
                      rentFreeYieldSummary.steadyStateYieldNetOfDeposit -
                        rentFreeYieldSummary.effectiveYieldNetOfDeposit!,
                    ) >= 0.01 && (
                      <div
                        data-testid="mobile-im-steadystate-rentfree-yield-row"
                        className="flex justify-between gap-3 text-sm font-bold text-[#065F46]"
                      >
                        <span>2년차부터 (반복 렌트프리만 반영)</span>
                        <span className="tabular-nums text-right whitespace-nowrap">
                          {rentFreeYieldSummary.steadyStateYieldNetOfDeposit.toFixed(2)}%
                        </span>
                      </div>
                    )}
                  {showGrossTotalSub && (
                    <div className="flex justify-between text-sm text-[#475569]">
                      <span>총수익률</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">
                        {grossTotalYieldPct.toFixed(2)}%
                      </span>
                    </div>
                  )}
                </>
              );
            })()}
            {expectedYieldPct > 0 && (
              <div
                className="flex justify-between text-base font-extrabold pt-1 text-[#92400E]"
                data-testid="mobile-im-expected-yield-row"
              >
                <span>기대수익률 (전환·개선 가정)</span>
                <span className="tabular-nums">{expectedYieldPct.toFixed(2)}%</span>
              </div>
            )}
            {!isIncomeSectionLocked && (() => {
              const askingKrwNum = Number(basicDoc.facts.transaction.askingPriceKrw) || 0;
              const loan60ReqKrw =
                basicDoc.facts.transaction.loan60RequiredFundsKrw ??
                (askingKrwNum > 0 ? Math.round(askingKrwNum * 0.4) : 0);
              const depositKrwNum = Number(basicDoc.facts.rent.depositTotalKrw) || 0;
              const hasLoanRow = loan60ReqKrw > 0;
              const hasEqRow =
                depositKrwNum > 0 &&
                typeof estimatedEquityKrw === "number" &&
                estimatedEquityKrw > 0 &&
                estimatedEquityKrw !== loan60ReqKrw;
              if (!hasLoanRow && !hasEqRow) return null;
              return (
                <div className="mt-2 pt-2 border-t border-dashed border-[#CBD5E1] space-y-1.5 rounded bg-[#F8FAFC] px-3 py-2">
                  <p className="text-xs font-bold text-[#64748B]">
                    ※ 참고 · 대출 60% 가정 (이자·취득 부대비용 별도)
                  </p>
                  {hasLoanRow && (
                    <div className="flex justify-between gap-3 text-sm" data-testid="mobile-im-loan60-required-row">
                      <span className="text-[#475569]">대출 60% 가정 시 필요 자금</span>
                      <strong className="text-[#0F172A] tabular-nums text-right whitespace-nowrap">
                        {fmtSectionMan(loan60ReqKrw / 10000)}
                      </strong>
                    </div>
                  )}
                  {hasEqRow && (
                    <div className="flex justify-between gap-3 text-sm" data-testid="mobile-im-equity-after-deposit-row">
                      <span className="text-[#475569]">보증금 승계 반영 실투입 자금</span>
                      <strong className="text-[#334155] tabular-nums text-right whitespace-nowrap">
                        {fmtSectionMan(estimatedEquityKrw / 10000)}
                      </strong>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
            );
          })()}

          {(pricePerPyeongLandWon > 0 ||
            Boolean(blindSnap?.landUnitDisplay && blindSnap.landUnitDisplay !== "-") ||
            ((pricePerPyeongGfaWon > 0 || Boolean(blindSnap?.gfaUnitDisplay && blindSnap.gfaUnitDisplay !== "-")) &&
              !/development/i.test(String(basicDoc.posture || "")))) && (() => {
            const askManSection = Math.round((Number(basicDoc.facts.transaction.askingPriceKrw) || 0) / 10_000);
            const hasBlindLandUnit = Boolean(blindSnap?.landUnitDisplay && blindSnap.landUnitDisplay !== "-");
            const hasBlindGfaUnit = Boolean(blindSnap?.gfaUnitDisplay && blindSnap.gfaUnitDisplay !== "-");
            return (
            <div className="grid grid-cols-1 sm:grid-cols-2 [[data-font-scale=xlarge]_&]:grid-cols-1 gap-3 text-sm">
              {(pricePerPyeongLandWon > 0 || hasBlindLandUnit) && (
                <div className="p-3 bg-[#FAF9F5] rounded-md border border-[#E2E8F0]">
                  <span className="text-sm font-semibold text-[#64748B] block">대지 평당가</span>
                  <strong className="text-base text-[#0F172A] tabular-nums break-keep">
                    {disclosurePolicy.hideAddressDetail
                      ? hasBlindLandUnit
                        ? blindSnap.landUnitDisplay
                        : formatCanonicalBlindUnitPriceRangePerPy(
                            askManSection,
                            basicDoc.facts.land.landAreaSqm,
                          )
                      : (() => {
                          const v = Math.round(pricePerPyeongLandWon / 10000);
                          return v >= 10_000
                            ? `${Math.floor(v / 10_000).toLocaleString("ko-KR")}억 ${v % 10_000 > 0 ? `${(v % 10_000).toLocaleString("ko-KR")}만 ` : ""}원/평`
                            : `${v.toLocaleString("ko-KR")}만 원/평`;
                        })()}
                  </strong>
                </div>
              )}
              {(pricePerPyeongGfaWon > 0 || hasBlindGfaUnit) && !/development/i.test(String(basicDoc.posture || "")) && (
                <div className="p-3 bg-[#FAF9F5] rounded-md border border-[#E2E8F0]">
                  <span className="text-sm font-semibold text-[#64748B] block">연면적 평당가</span>
                  <strong className="text-base text-[#0F172A] tabular-nums break-keep">
                    {disclosurePolicy.hideAddressDetail
                      ? hasBlindGfaUnit
                        ? blindSnap.gfaUnitDisplay
                        : formatCanonicalBlindUnitPriceRangePerPy(
                            askManSection,
                            basicDoc.facts.building.totalGrossAreaSqm,
                          )
                      : (() => {
                          const v = Math.round(pricePerPyeongGfaWon / 10000);
                          return v >= 10_000
                            ? `${Math.floor(v / 10_000).toLocaleString("ko-KR")}억 ${v % 10_000 > 0 ? `${(v % 10_000).toLocaleString("ko-KR")}만 ` : ""}원/평`
                            : `${v.toLocaleString("ko-KR")}만 원/평`;
                        })()}
                  </strong>
                </div>
              )}
            </div>
            );
          })()}
        </section>

        {/* Section 08: Comps / Trade Area (A26) */}
        {compsList.length > 0 && (
        <section
          id="08_comps"
          data-section-id="08_comps"
          data-testid="mobile-im-section-08_comps"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["08_comps"] ?? "07"} 인근 실거래 비교
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">인근 시장 거래 시세</h2>

          {(subjectLandPricePerPyeongWon > 0 ||
            subjectGfaPricePerPyeongWon > 0 ||
            Boolean(blindSnap?.landUnitDisplay && blindSnap.landUnitDisplay !== "-") ||
            Boolean(blindSnap?.gfaUnitDisplay && blindSnap.gfaUnitDisplay !== "-")) && (() => {
            const askManComp = Math.round((Number(basicDoc.facts.transaction.askingPriceKrw) || 0) / 10_000);
            const hasBlindLandUnit = Boolean(blindSnap?.landUnitDisplay && blindSnap.landUnitDisplay !== "-");
            const hasBlindGfaUnit = Boolean(blindSnap?.gfaUnitDisplay && blindSnap.gfaUnitDisplay !== "-");
            return (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="p-3 bg-[#FAF9F5] rounded-md border border-[#E2E8F0]">
                <span className="text-sm font-semibold text-[#64748B] block">본건 토지 평당가</span>
                <strong className="text-base text-[#0F172A] tabular-nums break-keep">
                  {disclosurePolicy.hideAddressDetail
                    ? hasBlindLandUnit
                      ? blindSnap.landUnitDisplay
                      : formatCanonicalBlindUnitPriceRangePerPy(askManComp, basicDoc.facts.land.landAreaSqm)
                    : `${Math.round(subjectLandPricePerPyeongWon / 10000).toLocaleString()}\u00A0만원/평`}
                </strong>
              </div>
              <div className="p-3 bg-[#FAF9F5] rounded-md border border-[#E2E8F0]">
                <span className="text-sm font-semibold text-[#64748B] block">본건 연면적 평당가</span>
                <strong className="text-base text-[#0F172A] tabular-nums break-keep">
                  {disclosurePolicy.hideAddressDetail
                    ? hasBlindGfaUnit
                      ? blindSnap.gfaUnitDisplay
                      : formatCanonicalBlindUnitPriceRangePerPy(askManComp, basicDoc.facts.building.totalGrossAreaSqm)
                    : `${Math.round(subjectGfaPricePerPyeongWon / 10000).toLocaleString()}\u00A0만원/평`}
                </strong>
              </div>
            </div>
            );
          })()}

          <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FAF9F5] border-b border-[#CBD5E1] font-bold text-[#0F172A]">
                <tr>
                  <th className="py-2.5 px-3">거리/위치</th>
                  <th className="py-2.5 px-3">시기</th>
                  <th className="py-2.5 px-3">용도</th>
                  <th className="py-2.5 px-3 text-right">토지 평당가</th>
                  <th className="py-2.5 px-3 text-right">본건 대비</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {compsList.map((c: any, idx: number) => {
                  const compLandManwon = Math.round(
                    (Number(c.pricePerPyeongLandWon) || 0) / 10000
                  );
                  const diffPct = Number(c.comparisonDiffPct || 0);
                  return (
                    <tr key={idx} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-3 font-bold text-[#0F172A]">
                        {c.distance || c.name || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-[#475569]">
                        {c.dealDate || c.date || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-[#334155]">
                        {c.buildingUse || c.use || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#0F172A]">
                        {compLandManwon.toLocaleString()}만 원
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#1D4ED8]">
                        {diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rentRows.some((r: any) =>
            /관리비\s*별도|별도\(미확인\)/.test(
              `${String(r?.note || "")} ${String(r?.remark || "")} ${String(r?.memo || "")}`,
            ),
          ) && (
            <p
              data-testid="mobile-im-separate-mgmt-note"
              className="text-sm font-semibold text-[#475569] break-keep"
            >
              ※ 비고(공통): 관리비 별도(금액 미확인)
            </p>
          )}

          {(rentrollSec?.data?.rentFreeSummary ||
            basicDoc.facts.rent.rentFreeSummary ||
            rentRows.some(
              (r: any) =>
                Number(
                  r?.rentFreeMonths ??
                    r?.rent_free_months ??
                    r?.rentFreeMonthsPerYear ??
                    0,
                ) > 0 ||
                /렌트\s*프리|무상\s*임대|임대료\s*면제/.test(
                  `${String(r?.note || "")} ${String(r?.memo || "")} ${String(r?.remark || "")}`,
                ),
            )) && (() => {
            const rfCompare = computeRentFreeEffectiveYield({
              floorLeases: rentRows,
              askingPriceKrw: basicDoc.facts.transaction.askingPriceKrw,
              depositKrw: basicDoc.facts.rent.depositTotalKrw,
              nominalAnnualRentKrw: annualRentKrw,
            });
            const fmtAnnualMan = (man: number): string => {
              const rounded = Math.round(man);
              if (rounded >= 10_000) {
                const eok = Math.floor(rounded / 10_000);
                const rem = rounded % 10_000;
                return rem > 0
                  ? `${eok.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만\u00A0원`
                  : `${eok.toLocaleString("ko-KR")}억\u00A0원`;
              }
              return `${rounded.toLocaleString("ko-KR")}만\u00A0원`;
            };
            const nominalAnnualMan = Math.round((Number(annualRentKrw) || 0) / 10_000);
            const effAnnualMan =
              typeof rfCompare.effectiveAnnualRentKrw === "number"
                ? Math.round(rfCompare.effectiveAnnualRentKrw / 10_000)
                : nominalAnnualMan;
            const hasExactAnnualDiff =
              nominalAnnualMan > 0 && effAnnualMan > 0 && nominalAnnualMan > effAnnualMan;
            const steadyYieldNote =
              rfCompare.hasMixedRecurrence && rfCompare.steadyStateYieldNetOfDeposit != null
                ? ` · 2년차부터 ${rfCompare.steadyStateYieldNetOfDeposit.toFixed(2)}%`
                : "";
            return (
              <p
                data-testid="mobile-im-rentfree-note"
                className="rounded-lg border border-slate-200 border-l-[3px] border-l-[#0F172A] bg-[#F8FAFC] px-3.5 py-2 text-sm font-semibold text-[#0F172A] break-keep tabular-nums"
              >
                {hasExactAnnualDiff
                  ? `※ 연간 계약 월세 ${fmtAnnualMan(nominalAnnualMan)} → ${rfCompare.isOneTimeOrFirstYear ? "첫해 렌트프리 반영 시" : "렌트프리 반영 시"} ${fmtAnnualMan(effAnnualMan)}${rfCompare.effectiveYieldNetOfDeposit != null ? ` (${rfCompare.effectiveYieldNetOfDeposit.toFixed(2)}%)` : ""}${steadyYieldNote}`
                  : "※ 렌트프리 약정 기간을 반영하면 해당 기간 임대수입이 계약 월세 12개월분보다 줄어듭니다."}
              </p>
            );
          })()}
        </section>
        )}

        {/* Section 09: Deal Terms & Photos (A14) */}
        <section
          id="09_photos"
          data-section-id="09_photos"
          data-testid="mobile-im-section-09_photos"
          data-doc-hash={docHash}
          className="bg-white rounded-lg border border-[#CBD5E1] p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["09_photos"] ?? "07"} {disclosurePolicy.hideAddressDetail ? "현장 실사 안내" : "현장 사진"}
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">
            {disclosurePolicy.hideAddressDetail ? "현장 실사 안내" : "현장 사진"}
          </h2>
          {String(handoverCondition || "").trim() ? (
            <div className="p-4 bg-[#FAF9F5] rounded-md border border-[#E2E8F0] text-base text-[#334155]">
              매각 방식: {String(handoverCondition).trim()}
            </div>
          ) : null}

          {galleryPhotos.length > 0 ? (
            <div className="pt-2">
              <PhotoGallery
                photos={galleryPhotos as any}
                coordinates={initialDoc?.coordinates}
                blindName={basicDoc.metadata.title}
                addressQuery={verifiedMapAddressQuery}
              />
            </div>
          ) : (
            <p
              data-testid="mobile-im-photos-empty"
              className="rounded-md border border-dashed border-[#CBD5E1] bg-[#FAF9F5] px-4 py-5 text-center text-sm font-medium text-[#64748B]"
            >
              {disclosurePolicy.hideAddressDetail &&
              Boolean(
                (basicDoc.metadata as { hasPhotos?: boolean } | undefined)?.hasPhotos ||
                  (photosSec?.data as { hasPhotos?: boolean } | undefined)?.hasPhotos ||
                  (initialDoc as { hasPhotos?: boolean } | undefined)?.hasPhotos,
              )
                ? "외관 사진과 도면은 비공개 자료이며, 비밀유지계약 체결 후 담당 중개사가 제공 범위를 안내합니다."
                : "등록된 현장 사진이 없습니다 (현장 실사를 통해 외관 및 공용부 상태를 확인해 주세요)."}
            </p>
          )}
        </section>

        {/* Section 10: Contact & Disclaimer (A10) */}
        <section
          id="10_contact"
          data-section-id="10_contact"
          data-testid="mobile-im-section-10_contact"
          data-doc-hash={docHash}
          className="bg-white rounded-xl border border-[#CBD5E1] p-4 sm:p-6 shadow-xs space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-[#1D4ED8] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#BFDBFE]">
              {sectionNoById["10_contact"] ?? "08"} 담당 공인중개사
            </span>
          </div>

          <h2 className="text-xl font-extrabold text-[#0F172A]">담당 중개사무소</h2>
          {(() => {
            const handoverCond = String(
              (initialDoc as any)?.handoverNote ||
                (initialDoc as any)?.body?.handover_note ||
                (initialDoc as any)?.body?.ssot_summary?.handover_note ||
                (initialDoc as any)?.ssotSummary?.handover_note ||
                "",
            ).trim();
            if (!handoverCond || /^기존\s*임대차\s*계약\s*승계\s*조건$/.test(handoverCond)) {
              return null;
            }
            return (
              <div
                data-testid="mobile-im-contact-handover-condition"
                className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-sm font-semibold text-amber-950 break-keep"
              >
                <span className="font-extrabold text-amber-900 mr-1.5">거래·인도 조건</span>
                <span>{handoverCond}</span>
              </div>
            );
          })()}
          <AdvisorSignatureCard
            eyebrowLabel="중개사무소 법정 표시사항"
            brokerName={realBrokerAssignee || realBrokerRepresentative || brokerOfficeName || "담당 공인중개사"}
            brokerPhone={realBrokerPhone || undefined}
            officeName={realBrokerOfficeName || brokerOfficeName || undefined}
            officeAddress={realBrokerOfficeAddress || undefined}
            officeRegNumber={realBrokerRegistrationNo || undefined}
            representativeName={realBrokerRepresentative || undefined}
            isLicensed={Boolean(realBrokerRegistrationNo)}
            officeAddressTestId="mobile-im-broker-office-address"
            actionSlot={
              <PhoneActionButton
                phone={realBrokerPhone}
                variant="compact"
                showFormattedNumber={false}
                className="inline-flex flex-wrap items-center gap-1.5 max-w-full"
                callClassName="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 [[data-font-scale=xlarge]_&]:px-2 py-1.5 text-sm [[data-font-scale=xlarge]_&]:text-[15.5px] font-extrabold text-[#0F172A] hover:bg-slate-100 tabular-nums whitespace-nowrap"
                copyClassName="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-2.5 [[data-font-scale=xlarge]_&]:px-2 py-1 text-sm [[data-font-scale=xlarge]_&]:text-[15px] font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                renderCallContent={<span className="tabular-nums">📞 {realBrokerPhone}</span>}
                fallbackLabel={
                  <span className="text-[#64748B] font-semibold">문의 시 안내</span>
                }
                fallbackClassName="inline-flex items-center text-sm font-semibold text-[#64748B]"
              />
            }
            footerSlot={
              <>
                {!disclosurePolicy.hideOwnerContact &&
                  initialDoc?.sellerContact?.phone && (
                    <div
                      data-testid="mobile-im-seller-contact"
                      className="pt-2.5 border-t border-[#E2E8F0] text-sm text-[#334155] tabular-nums"
                    >
                      {(() => {
                        const rawSellerLbl = String(initialDoc.sellerContact.label || "").trim();
                        if (!rawSellerLbl || rawSellerLbl === "소유주") return "소유주";
                        return /^소유주/.test(rawSellerLbl) ? rawSellerLbl : `소유주 ${rawSellerLbl}`;
                      })()}{" "}·{" "}
                      <span className="font-semibold text-[#334155]">
                        {initialDoc.sellerContact.phone}
                      </span>
                    </div>
                  )}
                {isBrokerPreview && isMissingBrokerContact ? (
                  <div
                    data-testid="mobile-im-broker-profile-nudge"
                    className="pt-2.5 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-sm text-[#475569]"
                  >
                    <span>중개사무소 상호·소재지·등록번호·대표자·연락처를 입력하면 고객 열람본에 자동 반영됩니다.</span>
                    <Link
                      href="/broker/profile"
                      className="font-bold text-[#1D4ED8] hover:underline shrink-0"
                    >
                      내 프로필에서 설정하기 →
                    </Link>
                  </div>
                ) : null}
              </>
            }
          />

          <p className="text-[14.5px] [[data-font-scale=xlarge]_&]:text-[16.5px] text-[#475569] leading-relaxed pt-1.5">
            {String(contactDisclaimer || "").replace(/본\s*투자\s*검토\s*보고서는/g, "본 제안서는")}
          </p>
        </section>

        {/* Legacy / Pro IM Custom Sections & Gated Financial Charts */}
        {legacyCustomSections.length > 0 && (
          <div className="space-y-4" data-testid="mobile-im-legacy-custom-sections">
            {legacyCustomSections.map((sec, idx) => {
              const isOpen = Boolean(openLegacySections[sec.sectionId] ?? idx === 0);
              return (
                <div key={sec.sectionId || idx} className="space-y-3">
                  <SectionCard
                    section={sec}
                    index={idx}
                    isOpen={isOpen}
                    onToggle={() =>
                      setOpenLegacySections((prev) => ({
                        ...prev,
                        [sec.sectionId]: !isOpen,
                      }))
                    }
                  />
                  {!sec.locked && sec.sectionId === "income_analysis" && (
                    <>
                      {initialDoc?.financials && (
                        <LeverageChart
                          equityBil={Number(
                            initialDoc.financials.equityRequiredBil ??
                              initialDoc.financials.equityRequired ??
                              0,
                          )}
                          depositBil={Number(initialDoc.financials.totalDepositBil ?? 0)}
                          loanBil={Number(initialDoc.financials.loanAmountBil ?? 0)}
                          leveragedYieldPct={
                            initialDoc.financials.leveragedYieldPct ??
                            initialDoc.financials.leveragedYield ??
                            null
                          }
                        />
                      )}
                      {initialDoc?.dcf10Year &&
                        Array.isArray(initialDoc.dcf10Year.sensitivityMatrix) &&
                        initialDoc.dcf10Year.sensitivityMatrix.length > 0 && (
                          <DCFHeatmap
                            dcfOutputs={initialDoc.dcf10Year}
                            waccBase={Number(initialDoc?.financials?.waccPct ?? 5.5) / 100}
                          />
                        )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* ── Version Diff Modal (Only rendered when real previousVersion history exists) ── */}
      {showDiffModal && v1Doc && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 backdrop-blur-xs no-print"
          data-testid="version-diff-modal"
        >
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl border-2 border-[#CBD5E1]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <h3 className="text-lg font-extrabold text-[#0F172A]">
                🔍 IM 버전 차이 비교 (v1 ↔ v2)
              </h3>
              <button
                type="button"
                onClick={() => setShowDiffModal(false)}
                className="text-base font-bold text-[#64748B] hover:text-[#0F172A] p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-base">
              <p className="text-sm text-[#475569]">
                수정 및 변경된 항목은 <span className="bg-[#FEF08A] text-[#854D0E] font-bold px-1.5 py-0.5 rounded">노란색</span>으로 강조 표시됩니다.
              </p>

              <div className="rounded-2xl border border-[#CBD5E1] overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#FAF9F5] border-b border-[#CBD5E1] font-bold">
                    <tr>
                      <th className="p-3">항목</th>
                      <th className="p-3">v1 (이전 버전)</th>
                      <th className="p-3">v2 (현재본)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    <tr
                      className={
                        v1Doc.facts.transaction.askingPriceManwon !==
                        v2Doc.facts.transaction.askingPriceManwon
                          ? "bg-[#FEF9C3]"
                          : undefined
                      }
                    >
                      <td className="p-3 font-semibold">매매 희망가</td>
                      <td className="p-3">
                        {Number(
                          ((v1Doc.facts.transaction.askingPriceManwon || 0) / 10000).toFixed(1)
                        ).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}
                        억 원
                      </td>
                      <td className="p-3 font-bold text-[#1D4ED8]">
                        {Number(
                          ((v2Doc.facts.transaction.askingPriceManwon || 0) / 10000).toFixed(1)
                        ).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}
                        억 원 ({diffEok}억 변동)
                      </td>
                    </tr>
                    <tr
                      className={
                        v1Doc.facts.valuation.grossYieldPct !== v2Doc.facts.valuation.grossYieldPct
                          ? "bg-[#FEF9C3]"
                          : undefined
                      }
                    >
                      <td className="p-3 font-semibold">예상 수익률</td>
                      <td className="p-3">{v1Doc.facts.valuation.grossYieldPct.toFixed(2)}%</td>
                      <td className="p-3 font-bold text-[#065F46]">
                        {v2Doc.facts.valuation.grossYieldPct.toFixed(2)}%
                      </td>
                    </tr>
                    <tr
                      className={
                        v1Doc.facts.rent.monthlyRentTotalManwon !==
                        v2Doc.facts.rent.monthlyRentTotalManwon
                          ? "bg-[#FEF9C3]"
                          : undefined
                      }
                    >
                      <td className="p-3 font-semibold">월 임대수익</td>
                      <td className="p-3">
                        {v1Doc.facts.rent.monthlyRentTotalManwon.toLocaleString()}만 원
                      </td>
                      <td className="p-3 font-bold text-[#1D4ED8]">
                        {v2Doc.facts.rent.monthlyRentTotalManwon.toLocaleString()}만 원
                      </td>
                    </tr>
                    <tr>
                      <td className="p-3 font-semibold">연면적</td>
                      <td className="p-3">{v1Doc.facts.building.totalGrossAreaSqm.toLocaleString()}㎡</td>
                      <td className="p-3">{v2Doc.facts.building.totalGrossAreaSqm.toLocaleString()}㎡</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowDiffModal(false)}
                className="w-full min-h-[48px] bg-[#0F172A] text-white font-bold rounded-xl hover:bg-[#1E293B] cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Inquiry Bottom Sheet ([A4-07]) ── */}
      {showInquiry && (
        <IMInquiryBottomSheet
          buildingId={buildingId}
          docId={docId}
          brokerUserId={initialDoc?.broker?.userId || "system"}
          brokerName={realBrokerAssignee || realBrokerRepresentative || "담당 공인중개사"}
          blindName={(basicDoc.facts as any).buildingName || basicDoc.metadata.title}
          onClose={() => setShowInquiry(false)}
          {...({
            buildingName: (basicDoc.facts as any).buildingName || basicDoc.metadata.title,
            isOpen: showInquiry,
          } as any)}
        />
      )}

      {isDownloadingPptx && (
        <div
          role="status"
          aria-live="polite"
          data-testid="mobile-im-pptx-downloading-toast"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#0F172A] text-white text-sm font-extrabold shadow-xl whitespace-nowrap no-print"
        >
          📊 PPTX 자료 다운로드 중입니다...
        </div>
      )}

      {/* ── Fixed Bottom Action Bar (Safe-Area Aware · Single Primary #1D4ED8 + Secondary White Outline) ── */}
      <footer
        data-keyboard-hidden={shouldHideFooter ? "true" : "false"}
        className={`fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#CBD5E1] shadow-lg pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-all duration-200 no-print ${
          shouldHideFooter ? "translate-y-full opacity-0 pointer-events-none" : ""
        }`}
        data-testid="floating-action-bar"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3.5 inset-x-0 h-3.5 bg-gradient-to-t from-[#F3F2EE]/90 to-transparent"
        />
        {inAppWebView && !dismissedWebViewBanner && (
          <div
            data-testid="inapp-webview-banner"
            className="bg-[#FFFBEB] border-b border-[#FDE68A] px-3 py-1.5 text-[#92400E]"
          >
            <div className="max-w-2xl mx-auto flex flex-col gap-1 text-sm">
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-semibold leading-tight break-keep text-sm">
                  카톡 안에서는 저장이 안 될 수 있어요
                </span>
                <button
                  type="button"
                  aria-label="배너 닫기"
                  onClick={() => setDismissedWebViewBanner(true)}
                  className="min-h-[44px] min-w-[44px] -my-1.5 -mr-1.5 shrink-0 px-2 text-[#92400E] hover:text-[#78350F] font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-[1fr_auto] items-center gap-1.5">
                <button
                  type="button"
                  data-testid="open-external-browser-btn"
                  onClick={() => void handleOpenExternalBrowser()}
                  className="min-h-[44px] min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0F172A] text-white text-sm font-bold leading-tight hover:bg-[#1E293B] transition-colors cursor-pointer"
                >
                  다른 인터넷 창으로 열기
                </button>
                <button
                  type="button"
                  data-testid="copy-im-link-btn"
                  onClick={() => void handleCopyViewerLink()}
                  className="min-h-[44px] shrink-0 px-3 py-1.5 rounded-lg bg-white border border-[#F59E0B] text-[#92400E] text-sm font-bold hover:bg-[#FEF3C7] transition-colors whitespace-nowrap cursor-pointer"
                >
                  링크 복사
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-2 grid grid-cols-2 items-stretch gap-2">
          <PhoneActionButton
            phone={brokerPhone}
            variant="compact"
            showFormattedNumber={false}
            className="w-full min-w-0 flex items-stretch gap-1.5"
            callClassName="flex-1 min-w-0 min-h-[56px] px-3 [[data-font-scale=xlarge]_&]:px-2 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#1D4ED8] font-extrabold rounded-xl flex items-center justify-center gap-1 transition-colors cursor-pointer text-sm [[data-font-scale=xlarge]_&]:text-[16.5px] sm:text-base whitespace-nowrap shadow-xs"
            copyClassName="hidden sm:inline-flex min-h-[56px] shrink-0 items-center justify-center gap-1 px-2.5 py-2 bg-white hover:bg-slate-50 border border-[#CBD5E1] text-[#0F172A] font-bold rounded-xl transition-colors cursor-pointer text-sm whitespace-nowrap"
            renderCallContent={<span>전화로 물어보기</span>}
            fallbackLabel={<span>전화로 물어보기</span>}
            fallbackHref="#10_contact"
            fallbackClassName="flex-1 min-w-0 min-h-[56px] px-3 [[data-font-scale=xlarge]_&]:px-2 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white border border-[#1D4ED8] font-extrabold rounded-xl flex items-center justify-center gap-1 transition-colors cursor-pointer text-sm [[data-font-scale=xlarge]_&]:text-[16.5px] sm:text-base whitespace-nowrap shadow-xs"
          />
          {realKakaoChannelUrl ? (
            <a
              href={realKakaoChannelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-w-0 min-h-[56px] px-3 [[data-font-scale=xlarge]_&]:px-2 py-2 bg-white hover:bg-[#EFF6FF] text-[#1D4ED8] border-2 border-[#1D4ED8] font-extrabold rounded-xl flex items-center justify-center gap-1 transition-colors cursor-pointer text-sm [[data-font-scale=xlarge]_&]:text-[16.5px] sm:text-base whitespace-nowrap"
            >
              <span>카톡 상담</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setShowInquiry(true)}
              className="w-full min-w-0 min-h-[56px] px-3 [[data-font-scale=xlarge]_&]:px-2 py-2 bg-white hover:bg-[#EFF6FF] text-[#1D4ED8] border-2 border-[#1D4ED8] font-extrabold rounded-xl flex items-center justify-center gap-1 transition-colors cursor-pointer text-sm [[data-font-scale=xlarge]_&]:text-[16.5px] sm:text-base whitespace-nowrap leading-snug text-center"
            >
              <span>방문·간편 문의</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
