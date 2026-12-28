import type { AssignableDealItem } from "@/components/magazine-editor/DealSlotAssigner";
import type { NewsletterTargetSegment } from "@/components/broker/studio/SendListSummaryBar";
import type { EditorUnitTarget } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import {
  clusterArticlesIntoFiveIssues,
  formatSingleLineTitle,
} from "@/domain/magazine/issue-clustering";
import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import {
  buildDefaultMonthlyGraphicPair,
  type MonthlyChartPairId,
} from "@/domain/magazine/monthly-stats-hydration";
import type {
  NewsPoolItem,
  NewsletterToneStance,
  SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import type {
  AxiosUnitIssue,
  MarketTemperature,
  MonthlyRegionalChart,
} from "@/domain/magazine/types";
import type { V10AlternativeCombo } from "@/domain/magazine/v10-alternative-combos";
import type { OutlinkHeadlineV115 } from "@/domain/magazine/v11/types";
import { todayKst } from "@/lib/magazine/kst";
import {
  deriveCadenceIssueMeta,
  parseCadenceAnchor,
  type NewsletterCadence,
} from "@/lib/magazine/newsletter-cadence";
import {
  formatDistributeOutcomeBanner,
  type DistributeOutcomeCardData,
} from "../_components/distribute-result-helper";
import {
  buildApiErrorStatusBanner,
  buildDefaultEditorSections,
  isValidIsoDate,
  type NewsletterStepKey,
  type SavedEditionSummary,
  type StatusBannerState,
} from "../_components/magazine-workspace-types";

/**
 * 미리보기-에디터 양방향 포커스 동기화 대상 단위 맵을 생성한다.
 */
export function buildNewsletterEditorSyncUnits(params: {
  deals: readonly AssignableDealItem[];
  selectedDealIds: readonly string[];
  isSectionEnabled: (sectionId: string) => boolean;
  onEnableSection: (sectionId: string) => void;
  onExpandDeals?: () => void;
  onOpenStatTune: () => void;
  onShowBrokerProfileNotice: () => void;
}): Record<string, EditorUnitTarget<NewsletterStepKey>> {
  const {
    deals,
    selectedDealIds,
    isSectionEnabled,
    onEnableSection,
    onExpandDeals,
    onOpenStatTune,
    onShowBrokerProfileNotice,
  } = params;

  const ensureSection = (id: string) => {
    if (!isSectionEnabled(id)) onEnableSection(id);
  };

  const dealsSectionEnabled = isSectionEnabled("featured_deals");
  const firstSelectedDealInCatalog = selectedDealIds
    .map((selId) =>
      deals.find(
        (d) =>
          d.id === selId ||
          ((d as { buildingId?: string | null }).buildingId &&
            (d as { buildingId?: string | null }).buildingId === selId),
      ),
    )
    .find((d): d is AssignableDealItem => Boolean(d));

  const dealsFocusSelector =
    !dealsSectionEnabled || deals.length === 0
      ? "#deal-slot-assigner-heading"
      : firstSelectedDealInCatalog
        ? `#deal-checkbox-${firstSelectedDealInCatalog.id}`
        : `#deal-checkbox-${deals[0]!.id}`;

  const map: Record<string, EditorUnitTarget<NewsletterStepKey>> = {
    "nl-unit-ai-draft": {
      unitId: "nl-unit-ai-draft",
      label: "AI 초안 도우미",
      tab: "title",
      editorSelector: '[data-testid="magazine-quick-draft-card"]',
      focusSelector: '[data-testid="ai-draft-btn"]',
    },
    "nl-unit-issue-meta": {
      unitId: "nl-unit-issue-meta",
      label: "발행 호수 및 주기",
      tab: "title",
      editorSelector: '[data-testid="issue-metadata-form"]',
      focusSelector: "#newsletter-issue-schedule-toggle",
    },
    "nl-unit-cover": {
      unitId: "nl-unit-cover",
      label: "표지 제목",
      tab: "title",
      editorSelector: '[data-testid="issue-metadata-form"]',
      focusSelector: "#newsletter-headline-input",
    },
    "nl-unit-stats-0": {
      unitId: "nl-unit-stats-0",
      label: "주요 통계 그래픽 1번",
      tab: "content",
      onBeforeFocus: () => {
        ensureSection("market_data");
        onOpenStatTune();
      },
      editorSelector: '[data-testid="monthly-stats-authoring-card"]',
      focusSelector: "#monthly-stat-val-0",
    },
    "nl-unit-stats-1": {
      unitId: "nl-unit-stats-1",
      label: "주요 통계 그래픽 2번",
      tab: "content",
      onBeforeFocus: () => {
        ensureSection("market_data");
        onOpenStatTune();
      },
      editorSelector: '[data-testid="monthly-stats-authoring-card"]',
      focusSelector: "#monthly-stat-val-1",
    },
    "nl-unit-briefing": {
      unitId: "nl-unit-briefing",
      label: "시장 브리핑 글",
      tab: "content",
      onBeforeFocus: () => ensureSection("field_note"),
      editorSelector: '[data-testid="market-briefing-editor"]',
      focusSelector: "#newsletter-briefing-body",
    },
    "nl-unit-deals": {
      unitId: "nl-unit-deals",
      label: "추천 매물 고치기",
      tab: "content",
      onBeforeFocus: () => {
        if (isSectionEnabled("featured_deals")) {
          onExpandDeals?.();
        }
      },
      editorSelector: '[data-testid="deal-slot-assigner"]',
      focusSelector: dealsFocusSelector,
    },
    "nl-unit-send": {
      unitId: "nl-unit-send",
      label: "발송 대상 확인",
      tab: "send",
      editorSelector: '[data-testid="send-list-summary-bar"]',
    },
    "nl-unit-broker": {
      unitId: "nl-unit-broker",
      label: "담당 중개사 정보",
      editorSelector: '[data-testid="newsletter-status-banner"]',
      onCustomActivate: onShowBrokerProfileNotice,
    },
  };

  for (let idx = 0; idx < 5; idx++) {
    map[`nl-unit-issue-${idx}`] = {
      unitId: `nl-unit-issue-${idx}`,
      label: `핵심 이슈 ${idx + 1}번 카드`,
      tab: "content",
      onBeforeFocus: () => ensureSection("news_curation"),
      editorSelector: `[data-testid="axios-issue-card-editor-${idx}"]`,
      focusSelector: `#axios-issue-title-${idx}`,
    };
  }

  for (const deal of deals) {
    const isDealSelected = selectedDealIds.some(
      (selId) =>
        selId === deal.id ||
        ((deal as { buildingId?: string | null }).buildingId &&
          (deal as { buildingId?: string | null }).buildingId === selId),
    );
    const dealFocusSelector = !dealsSectionEnabled
      ? "#deal-slot-assigner-heading"
      : isDealSelected
        ? `#deal-comment-input-${deal.id}`
        : selectedDealIds.length >= 6
          ? `[data-testid="deal-slot-replace-trigger-${deal.id}"]`
          : `#deal-checkbox-${deal.id}`;

    map[`nl-unit-deal-${deal.id}`] = {
      unitId: `nl-unit-deal-${deal.id}`,
      label: `${deal.title} 추천글`,
      tab: "content",
      onBeforeFocus: () => {
        if (isSectionEnabled("featured_deals")) {
          onExpandDeals?.();
        }
      },
      editorSelector: `[data-testid="deal-slot-item-${deal.id}"]`,
      focusSelector: dealFocusSelector,
    };
  }

  return map;
}

export interface ClonedEditionState {
  anchor: { cadence: NewsletterCadence; year: number; month: number; dateStr: string };
  distinctSlug: string;
  clonedHeadline: string;
  clonedRegion: MonthlyRegionKey;
  clonedPair: MonthlyChartPairId;
  clonedCharts: MonthlyRegionalChart[];
  clonedIssueDateStr: string;
  clonedSelectedDealIds: string[];
  clonedDealComments: Record<string, string>;
  clonedUnitIssues: AxiosUnitIssue[];
  clonedSections: { id: string; enabled: boolean }[];
  clonedSegment: NewsletterTargetSegment;
}

/**
 * 기존 회차를 새 초안으로 복제할 때 사용할 초기 상태 묶음을 계산한다.
 */
export function buildClonedEditionState(
  ed: SavedEditionSummary,
  computeDistinctSlotSlug: (cadence: NewsletterCadence, baseSlug: string) => string | null,
): ClonedEditionState {
  const anchor = parseCadenceAnchor(
    ed.slug,
    ed.cadence === "special" ? "weekly" : ed.cadence,
  );
  const baseCloneSlug =
    ed.slug || deriveCadenceIssueMeta(anchor.cadence, anchor).slug;
  const distinctSlug =
    computeDistinctSlotSlug(anchor.cadence, baseCloneSlug) || `${baseCloneSlug}-copy`;
  const clonedHeadline = formatSingleLineTitle(
    `${ed.title || `${ed.slug} 뉴스레터`} 복사본`,
    80,
  );
  const clonedRegion: MonthlyRegionKey = ed.monthlyRegion ?? "gbd";
  const clonedPair: MonthlyChartPairId = ed.monthlyPairId ?? "molit_bok";
  const clonedCharts =
    ed.monthlyCharts && ed.monthlyCharts.length > 0
      ? [...ed.monthlyCharts]
      : buildDefaultMonthlyGraphicPair(clonedRegion, clonedPair);

  // A6-04: 월간/주간 복사 초안은 원본의 오래된 작성일(issueDate)을 물려받지 않고 오늘(KST)로 갱신한다.
  const clonedIssueDateStr =
    anchor.cadence === "monthly" || anchor.cadence === "weekly"
      ? todayKst()
      : isValidIsoDate(ed.issueDate)
        ? ed.issueDate
        : anchor.dateStr;

  return {
    anchor,
    distinctSlug,
    clonedHeadline,
    clonedRegion,
    clonedPair,
    clonedCharts,
    clonedIssueDateStr,
    clonedSelectedDealIds: Array.isArray(ed.selectedDealIds) ? [...ed.selectedDealIds] : [],
    clonedDealComments: ed.dealComments ? { ...ed.dealComments } : {},
    clonedUnitIssues: Array.isArray(ed.unitIssues) ? [...ed.unitIssues] : [],
    clonedSections: ed.sections
      ? [...ed.sections]
      : buildDefaultEditorSections(anchor.cadence),
    clonedSegment: ed.targetSegment ?? "all",
  };
}

/**
 * 서버에서 뉴스레터 회차를 삭제한다.
 */
export async function executeRemoteEditionDelete(
  editionId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const delRes = await fetch(
    `/api/magazine/editions?id=${encodeURIComponent(editionId)}`,
    { method: "DELETE" },
  ).then((r) => r, () => null);
  if (!delRes) {
    return { ok: false, message: "삭제에 실패했습니다. 네트워크 연결을 확인해 주세요." };
  }
  if (!delRes.ok && delRes.status !== 404) {
    return { ok: false, message: "뉴스레터 삭제에 실패했어요. 잠시 후 다시 시도해 주세요." };
  }
  return { ok: true };
}

/**
 * 삭제 되돌리기 시 서버에 호수를 복원한다.
 */
export async function executeRemoteEditionRestore(
  snapshot: SavedEditionSummary,
): Promise<string> {
  let restoredId = snapshot.id;
  try {
    const restoreCadence =
      snapshot.cadence === "special"
        ? "weekly"
        : (snapshot.cadence ?? "monthly");
    const restoreRes = await fetch("/api/magazine/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        editionType: snapshot.cadence ?? "monthly",
        issueAnchorDate: snapshot.issueDate || todayKst(),
        issueDate: snapshot.issueDate,
        slug: snapshot.slug,
        saveAsDraft: snapshot.status !== "published",
        status: snapshot.status === "published" ? "published" : "draft",
        headline: snapshot.title || `${snapshot.slug} 뉴스레터`,
        summary: snapshot.summary ?? "",
        briefingTitle: snapshot.briefingTitle ?? "",
        briefingBody: snapshot.briefingBody ?? "",
        marketTemp: snapshot.marketTemp ?? null,
        monthlyRegion: snapshot.monthlyRegion,
        monthlyPairId: snapshot.monthlyPairId,
        monthlyCharts: snapshot.monthlyCharts,
        featuredDealIds: snapshot.selectedDealIds ?? [],
        dealComments: snapshot.dealComments ?? {},
        unitIssues: snapshot.unitIssues ?? [],
        sections:
          snapshot.sections ?? buildDefaultEditorSections(restoreCadence),
        targetSegment: snapshot.targetSegment ?? "all",
      }),
    }).then(
      (r) => r,
      () => null,
    );
    if (restoreRes && restoreRes.ok) {
      const rJson = (await restoreRes.json().then(
        (v) => v,
        () => null,
      )) as Record<string, unknown> | null;
      if (typeof rJson?.id === "string" && rJson.id) {
        restoredId = rJson.id;
      }
    }
  } catch {
    // 네트워크 복원 실패 시에도 화면 목록은 즉시 되살린다
  }
  return restoredId;
}

/**
 * 이메일 구독자 일괄 발송 API 호출 및 결과 배너 파생을 수행한다.
 */
export async function dispatchEditionDistribution(params: {
  savedEditionId: string | null;
  savedIssueDate: string;
  cadence: NewsletterCadence;
  headline: string;
  briefingSnippet: string;
  marketTemp: MarketTemperature | null;
  targetSegment: NewsletterTargetSegment;
  effectiveSlotSlug: string;
  publicUrl: string;
  scheduleMorning?: boolean;
  clientRequestId?: string;
  isUuidLike: (val: string | null | undefined) => boolean;
}): Promise<{
  distAttempted: boolean;
  distStatus: number;
  distJson: Record<string, unknown> | null;
  outcome: DistributeOutcomeCardData | null;
}> {
  const {
    savedEditionId,
    savedIssueDate,
    cadence,
    headline,
    briefingSnippet,
    marketTemp,
    targetSegment,
    effectiveSlotSlug,
    publicUrl,
    scheduleMorning,
    clientRequestId,
    isUuidLike,
  } = params;

  let distAttempted = false;
  let distStatus = 0;
  let distJson: Record<string, unknown> | null = null;
  if (savedEditionId && isUuidLike(savedEditionId)) {
    distAttempted = true;
    try {
      const cleanBriefing = briefingSnippet.trim();
      const distRes = await fetch("/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editionId: savedEditionId,
          editionType: cadence,
          title: headline.trim(),
          ...(cleanBriefing ? { headline: cleanBriefing } : {}),
          market_temp: marketTemp ?? undefined,
          date: savedIssueDate,
          target: targetSegment,
          ...(scheduleMorning ? { scheduleMorning: true } : {}),
          ...(clientRequestId ? { clientRequestId } : {}),
        }),
      });
      distStatus = distRes.status;
      distJson = (await distRes.json().then(
        (v) => v,
        () => null,
      )) as Record<string, unknown> | null;
    } catch {
      distStatus = 500;
      distJson = { error: "발송 서버와의 연결에 실패했습니다. 잠시 후 다시 시도해 주세요." };
    }
  }

  let outcome = distAttempted
    ? formatDistributeOutcomeBanner(distJson, distStatus || 500, publicUrl)
    : null;

  const scheduledForIso =
    typeof distJson?.scheduledForIso === "string" && distJson.scheduledForIso.trim()
      ? distJson.scheduledForIso.trim()
      : null;
  if (outcome && scheduledForIso && distJson?.asyncQueued === true) {
    const kstLabel = formatScheduledKstLabel(scheduledForIso);
    const queuedCount = outcome.queued;
    const msg =
      queuedCount > 0
        ? `오전 08:30 예약 발송이 등록되었습니다. (${kstLabel} · 구독자 ${queuedCount.toLocaleString("ko-KR")}건 대기열 등록)`
        : `웹 발행을 완료했습니다. (${kstLabel} 오전 08:30 예약 발송 기준 등록 · 대기열 ${queuedCount}건)`;
    outcome = {
      ...outcome,
      title: `오전 08:30 예약 발송 확정 (${kstLabel})`,
      message: msg,
      scheduledForIso,
      channelLabel: "이메일",
    };
  }

  const sentCount = outcome?.sent ?? 0;
  const queuedCount = outcome?.queued ?? 0;
  const liveDispatchSucceeded =
    distAttempted &&
    distStatus >= 200 &&
    distStatus < 300 &&
    distJson?.success !== false &&
    distJson?.blocked !== "SEND_DISABLED" &&
    !outcome?.dryRun &&
    (sentCount > 0 || queuedCount > 0);

  if (liveDispatchSucceeded) {
    try {
      await fetch("/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_magazine",
          slug: effectiveSlotSlug,
          publicUrl,
          targetSegment,
          headline: headline.trim(),
        }),
      });
    } catch {
      // 활동 로그 실패 무시
    }
  }

  return { distAttempted, distStatus, distJson, outcome };
}

function formatScheduledKstLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "오전 08:30 (KST)";
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

/**
 * 발송 API + 카카오톡/링크 복사 결과를 종합해 최종 상태 배너를 산출한다.
 */
export function resolveSendCompletionBanner(params: {
  distStatus: number;
  distJson: Record<string, unknown> | null;
  outcome: DistributeOutcomeCardData | null;
  shareResult: "kakao" | "copied" | "failed" | "skipped";
  publicUrl: string;
}): StatusBannerState {
  const { distStatus, distJson, outcome, shareResult, publicUrl } = params;
  const sentCount = outcome?.sent ?? 0;
  const queuedCount = outcome?.queued ?? 0;
  const scheduledForIso =
    typeof distJson?.scheduledForIso === "string" && distJson.scheduledForIso.trim()
      ? distJson.scheduledForIso.trim()
      : null;

  if (distStatus === 422) {
    return buildApiErrorStatusBanner(
      distStatus,
      distJson,
      outcome?.message || "발송 요건을 충족하지 못했습니다.",
    );
  }
  if (scheduledForIso && distJson?.asyncQueued === true) {
    const kstLabel = formatScheduledKstLabel(scheduledForIso);
    return {
      tone: "success",
      message: `오전 08:30 예약 발송 등록 완료 (${kstLabel} KST · 대상 ${queuedCount.toLocaleString("ko-KR")}건 대기열 등록)`,
      ...(queuedCount === 0 ? { fallbackUrl: publicUrl } : {}),
    };
  }
  if (outcome) {
    return {
      tone: outcome.tone,
      message: outcome.message,
      ...(sentCount === 0 && queuedCount === 0 ? { fallbackUrl: publicUrl } : {}),
    };
  }
  if (shareResult === "kakao") {
    return {
      tone: "success",
      message:
        "뉴스레터 웹 공개 완료 · 카카오톡 공유 창에서 구독자를 선택해 전달해 주세요.",
    };
  }
  if (shareResult === "copied") {
    return {
      tone: "success",
      message:
        "뉴스레터 웹 공개 완료 · 공유 링크가 복사되었습니다. 카톡·문자에 붙여넣어 전달해 주세요.",
    };
  }
  return {
    tone: "warning",
    message:
      "뉴스레터 웹 공개는 완료되었으나 자동 복사에 실패했습니다. 아래 공개 링크를 직접 복사해 전달해 주세요.",
    fallbackUrl: publicUrl,
  };
}

/**
 * v10 Layer C: 사전 검증된 공용 마스터 앙상블 기반 1초 미만 실시간 조합 API를 호출한다.
 */
export async function requestV10AssembledEdition(params: {
  cadence: NewsletterCadence;
  preferredRegions: readonly string[];
  preferredChannels: readonly SpecificNewsChannelId[];
  toneStance?: NewsletterToneStance;
  audienceRole?: "buyer" | "owner";
  voicePreset?: "calm_advisor" | "field_broker" | "yield_focused";
  isXlarge?: boolean;
}): Promise<{
  assembled: boolean;
  headline?: string;
  alternativeHeadlines?: string[];
  briefingBody?: string;
  unitIssues?: AxiosUnitIssue[];
  monthlyCharts?: MonthlyRegionalChart[];
  marketDataStrip?: Record<string, unknown> | null;
  outlinkHeadlines?: OutlinkHeadlineV115[];
  reason?: string;
  alternatives?: V10AlternativeCombo[];
}> {
  try {
    const res = await fetch("/api/broker/studio/assemble-edition", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cadence: params.cadence,
        preferredRegions: [...params.preferredRegions],
        preferredChannels: [...params.preferredChannels],
        toneStance: params.toneStance ?? "neutral",
        audienceRole: params.audienceRole ?? "buyer",
        voicePreset: params.voicePreset ?? "calm_advisor",
        ...(params.isXlarge !== undefined ? { isXlarge: params.isXlarge } : {}),
      }),
    });
    const json = (await res.json().then(
      (v) => v,
      () => null,
    )) as {
      ok?: boolean;
      assembled?: boolean;
      reason?: string;
      alternatives?: V10AlternativeCombo[];
      edition?: {
        headline?: string;
        alternativeHeadlines?: string[];
        briefingBody?: string;
        unitIssues?: AxiosUnitIssue[];
        monthlyCharts?: MonthlyRegionalChart[];
        marketDataStrip?: Record<string, unknown> | null;
        outlinkHeadlines?: OutlinkHeadlineV115[];
      };
    } | null;
    if (res.ok && json?.ok && json.assembled && json.edition?.unitIssues?.length) {
      return {
        assembled: true,
        headline: json.edition.headline,
        alternativeHeadlines: Array.isArray(json.edition.alternativeHeadlines)
          ? json.edition.alternativeHeadlines
          : undefined,
        briefingBody: json.edition.briefingBody,
        unitIssues: json.edition.unitIssues,
        monthlyCharts: Array.isArray(json.edition.monthlyCharts)
          ? json.edition.monthlyCharts
          : undefined,
        ...(json.edition.marketDataStrip ? { marketDataStrip: json.edition.marketDataStrip } : {}),
        ...(Array.isArray(json.edition.outlinkHeadlines) && json.edition.outlinkHeadlines.length > 0
          ? { outlinkHeadlines: json.edition.outlinkHeadlines }
          : {}),
      };
    }
    if (res.ok && json?.ok && json.assembled === false && json.reason === "NO_VERIFIED_ENSEMBLE") {
      return {
        assembled: false,
        reason: json.reason,
        alternatives: Array.isArray(json.alternatives) ? json.alternatives : [],
      };
    }
  } catch {
    // 폴백 진행
  }
  return { assembled: false };
}

/**
 * v10 실시간 앙상블 조합을 우선 시도하고, 미가용 시 AI 핵심 이슈 5선 재구성 API → 결정론적 클러스터링 순으로 폴백한다.
 */
export async function requestAiNewsClusterIssues(params: {
  cadence: NewsletterCadence;
  preferredRegions: readonly string[];
  preferredChannels: readonly SpecificNewsChannelId[];
  dealTitles: string[];
  newsPool: readonly NewsPoolItem[];
  toneStance?: NewsletterToneStance;
  audienceRole?: "buyer" | "owner";
  voicePreset?: "calm_advisor" | "field_broker" | "yield_focused";
  isXlarge?: boolean;
}): Promise<{
  unitIssues: AxiosUnitIssue[];
  isAi: boolean;
  headline?: string;
  alternativeHeadlines?: string[];
  briefingBody?: string;
  monthlyCharts?: MonthlyRegionalChart[];
  marketDataStrip?: Record<string, unknown> | null;
  outlinkHeadlines?: OutlinkHeadlineV115[];
  /** 미검증 조합 정책(옵션 3): 검증본이 없어 원고를 바꾸지 않았을 때 설정된다. */
  blockedReason?: "NO_VERIFIED_ENSEMBLE";
  alternatives?: V10AlternativeCombo[];
}> {
  const toneStance = params.toneStance ?? "neutral";
  const audienceRole = params.audienceRole ?? "buyer";

  const v10Fast = await requestV10AssembledEdition({
    cadence: params.cadence,
    preferredRegions: params.preferredRegions,
    preferredChannels: params.preferredChannels,
    toneStance,
    audienceRole,
    voicePreset: params.voicePreset,
    isXlarge: params.isXlarge,
  });
  if (v10Fast.assembled && v10Fast.unitIssues && v10Fast.unitIssues.length > 0) {
    return {
      unitIssues: v10Fast.unitIssues,
      isAi: true,
      ...(v10Fast.headline ? { headline: v10Fast.headline } : {}),
      ...(v10Fast.alternativeHeadlines ? { alternativeHeadlines: v10Fast.alternativeHeadlines } : {}),
      ...(v10Fast.briefingBody ? { briefingBody: v10Fast.briefingBody } : {}),
      ...(v10Fast.monthlyCharts?.length ? { monthlyCharts: v10Fast.monthlyCharts } : {}),
      ...(v10Fast.marketDataStrip ? { marketDataStrip: v10Fast.marketDataStrip } : {}),
      ...(v10Fast.outlinkHeadlines?.length ? { outlinkHeadlines: v10Fast.outlinkHeadlines } : {}),
    };
  }
  // 검증 파이프라인이 켜져 있는데 요청 조합만 검증본이 없으면, 미검증 실시간 생성·규칙 클러스터로 대체하지 않고
  // 같은 권역·같은 기간에 검증된 다른 관점 조합을 제안한다.
  if (v10Fast.reason === "NO_VERIFIED_ENSEMBLE") {
    return {
      unitIssues: [],
      isAi: false,
      blockedReason: "NO_VERIFIED_ENSEMBLE",
      alternatives: v10Fast.alternatives ?? [],
    };
  }

  try {
    const res = await fetch("/api/broker/studio/ai-news-cluster", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cadence: params.cadence,
        preferredRegions: [...params.preferredRegions],
        preferredChannels: [...params.preferredChannels],
        dealTitles: params.dealTitles,
        toneStance,
        audienceRole,
        ...(params.isXlarge !== undefined ? { isXlarge: params.isXlarge } : {}),
        articles: params.newsPool.slice(0, 30),
      }),
    });
    const json = (await res.json().then(
      (v) => v,
      () => null,
    )) as { ok: true; unitIssues: AxiosUnitIssue[] } | null;
    if (res.ok && json?.ok && Array.isArray(json.unitIssues) && json.unitIssues.length > 0) {
      return { unitIssues: json.unitIssues, isAi: true };
    }
  } catch {
    // 결정론적 폴백 진행
  }

  const fallback = clusterArticlesIntoFiveIssues(params.newsPool, {
    cadence: params.cadence,
    preferredRegions: params.preferredRegions,
    preferredChannels: params.preferredChannels,
    dealKeywords: params.dealTitles,
    toneStance,
    audienceRole,
  });
  return { unitIssues: fallback, isAi: false };
}

/**
 * 월간 통계 차트 2종 중 특정 카드의 수치/해설 필드를 중개인 직접 편집 상태로 갱신한다.
 */
export function applyMonthlyChartFieldPatch(
  prev: readonly MonthlyRegionalChart[],
  chartIndex: number,
  patch: { highlightValue?: string; buyerImplication?: string },
  monthlyRegion: MonthlyRegionKey,
  monthlyPairId: MonthlyChartPairId,
): MonthlyRegionalChart[] {
  const base =
    prev.length >= 2
      ? prev
      : buildDefaultMonthlyGraphicPair(monthlyRegion, monthlyPairId);
  return base.map((item, idx) => {
    if (idx !== chartIndex) return item;
    return {
      ...item,
      sourceMode: "broker_custom" as const,
      isPlaceholder: false,
      highlightMetric:
        patch.highlightValue !== undefined
          ? {
              label: item.highlightMetric?.label ?? "핵심 지표",
              value: patch.highlightValue,
              deltaText: item.highlightMetric?.deltaText ?? "",
              tone: item.highlightMetric?.tone ?? "neutral",
            }
          : item.highlightMetric,
      buyerImplication:
        patch.buyerImplication !== undefined
          ? patch.buyerImplication
          : item.buyerImplication,
    };
  });
}

