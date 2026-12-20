import React, { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { QaFeedbackPinWidget } from "@/components/workspace/QaFeedbackPinWidget";
import { createServiceClient } from "@/lib/supabase/service";
import { formatKoreanDate } from "@/lib/magazine/kst";
import { resolveEditionPublicDateAndHeader } from "@/lib/magazine/edition-public-date";
import {
  canonicalBrokerSlug,
  classifyIssueDate,
  findIssueForDate,
  findLatestIssueDate,
  isPrefetchOrScannerRequest,
  maskPublicAddresses,
  resolvePublicBroker,
  resolvePublicBrokerStatutoryProfile,
  resolvePublicDisplayName,
  type MagazineContent,
} from "@/lib/magazine/public-page-data";
import { isUnpublishedContent } from "@/lib/magazine/get-published-issue";
import { isMagazineTrackingEnabled } from "@/lib/magazine/send-flags";
import { verifySidToken } from "@/domain/magazine/sid-token";
import { isUuid } from "@/lib/magazine/slug";
import { buildMagazineTitle, parseViewerTarget } from "@/lib/magazine/view-helpers";
import { UnpublishedNotice, type UnpublishedReason } from "@/components/magazine/UnpublishedNotice";
import { PreviewReceiver } from "@/components/magazine/PreviewReceiver";
import { buildPreviewSrc } from "@/lib/magazine/preview-bridge";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import { MagazineView, type MagazineData } from "./magazine-view";

interface PageProps {
  params: Promise<{ brokerId: string; date: string }>;
  /** ?target= 은 서버에서 읽어 내려준다 — 클라이언트가 location 을 읽으면 hydration 불일치 (U-05). `preview`/`edition` 은 에디터 iframe 미리보기. */
  searchParams: Promise<{ target?: string | string[]; preview?: string | string[]; edition?: string | string[]; qa?: string | string[]; sid?: string | string[] }>;
}

/** 에디터 iframe 미리보기 쿼리(`?preview=1&edition=`) 해석 — 배열이면 첫 값 */
function readPreviewParams(sp: { preview?: string | string[]; edition?: string | string[] }): { preview: boolean; edition: string | null } {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return { preview: first(sp.preview) === "1", edition: first(sp.edition) || null };
}

const BROKER_COLUMNS =
  "user_id, slug, name, office_address, office_reg_number, representative_name, vibe_vector, vibe_vti, vibe_complement, vibe_template_id, vibe_valence, vibe_trust, vibe_analyzed_at, logo_company_url, logo_partner_url, specialty_regions, specialty_assets, bio";

type PageState =
  | { kind: "no-broker" }
  | { kind: "redirect"; slug: string }
  | { kind: "unpublished"; reason: UnpublishedReason; brokerSlug: string; latestDate: string | null }
  | { kind: "ok"; data: MagazineContent; brokerSlug: string | null; brokerVibe: Record<string, unknown> };

/** metadata 와 page 가 같은 요청 안에서 1회만 조회하도록 캐시. DB 오류는 삼키지 않고 throw. */
const loadPage = cache(async (brokerParam: string, date: string, editionId?: string | null): Promise<PageState> => {
  const supabase = createServiceClient();
  const broker = await resolvePublicBroker(supabase, brokerParam, BROKER_COLUMNS);
  if (!broker) return { kind: "no-broker" };

  const canonical = canonicalBrokerSlug(brokerParam, broker);
  if (canonical) return { kind: "redirect", slug: canonical };

  const linkKey = broker.slug ?? broker.user_id;

  const unpublished = async (reason: UnpublishedReason): Promise<PageState> => {
    // 안내 화면의 '최신호' 링크용 — 이 조회가 실패해도 안내 자체는 보여준다(링크만 생략, 오류는 기록).
    let latestDate: string | null = null;
    try {
      latestDate = await findLatestIssueDate(supabase, broker);
    } catch (err) {
      console.error("[magazine/viewer] latest issue lookup failed", err);
    }
    return { kind: "unpublished", reason, brokerSlug: linkKey, latestDate };
  };

  const state = classifyIssueDate(date);
  if (state.kind !== "ok") return unpublished(state.kind);

  // T3-08: 정확한 날짜의 발행본만. 다른 날짜의 최신본으로 폴백하지 않는다.
  const issue = await findIssueForDate(supabase, broker, state.date, editionId ?? undefined);
  if (!issue) return unpublished("missing");
  // 초안/검수대기 표시가 남은 콘텐츠는 공개하지 않는다.
  if (isUnpublishedContent(issue)) return unpublished("draft");

  // 중개사 이름 SSOT: 발행 스냅샷(data.broker.name)이 아니라 구독 페이지와 같은 공개 표시명을 쓴다.
  const [displayName, statutoryProfile] = await Promise.all([
    resolvePublicDisplayName(supabase, broker),
    resolvePublicBrokerStatutoryProfile(supabase, broker),
  ]);
  const masked = maskPublicAddresses(issue);
  const snapshotBroker = (masked.broker && typeof masked.broker === "object" ? masked.broker : {}) as Record<string, unknown>;
  const statutoryPatch: Record<string, unknown> = {
    ...(statutoryProfile.company ? { company: statutoryProfile.company } : {}),
    ...(statutoryProfile.phone ? { phone: statutoryProfile.phone } : {}),
    ...(statutoryProfile.officeAddress ? { officeAddress: statutoryProfile.officeAddress } : {}),
    ...(statutoryProfile.officeRegNumber ? { officeRegNumber: statutoryProfile.officeRegNumber } : {}),
    ...(statutoryProfile.representativeName ? { representativeName: statutoryProfile.representativeName } : {}),
    ...(statutoryProfile.photoUrl ? { photoUrl: statutoryProfile.photoUrl } : {}),
  };
  const data: MagazineContent = displayName
    ? { ...masked, broker: { ...snapshotBroker, name: displayName, ...statutoryPatch } }
    : Object.keys(statutoryPatch).length > 0
      ? { ...masked, broker: { ...snapshotBroker, ...statutoryPatch } }
      : masked;

  return {
    kind: "ok",
    data,
    brokerSlug: broker.slug,
    brokerVibe: {
      ...broker,
      ...(statutoryProfile.company ? { company: statutoryProfile.company } : {}),
      ...(statutoryProfile.phone ? { phone: statutoryProfile.phone } : {}),
      ...(statutoryProfile.officeAddress ? { office_address: statutoryProfile.officeAddress } : {}),
      ...(statutoryProfile.officeRegNumber ? { office_reg_number: statutoryProfile.officeRegNumber } : {}),
      ...(statutoryProfile.representativeName ? { representative_name: statutoryProfile.representativeName } : {}),
    },
  };
});

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { brokerId, date } = await params;
  const sp = await searchParams;
  if (readPreviewParams(await searchParams).preview) {
    return { title: "CRE 매거진 미리보기", robots: { index: false, follow: false } };
  }
  const { edition } = readPreviewParams(sp);
  const state = await loadPage(brokerId, date, edition);

  if (state.kind !== "ok") {
    return {
      title: "CRE 매거진",
      robots: { index: false, follow: false },
    };
  }

  const data = state.data;
  const broker = (data.broker ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const slug = state.brokerSlug ?? brokerId;
  // 표지 h1 과 동일한 제목 (T1-16). 매거진 레이아웃 title.template 가 "| 크리딜 (CREDEAL)" 을 붙인다.
  const title = buildMagazineTitle(data.headline, broker.name);
  const rawKind = (data.kind ?? (data as Record<string, unknown>).edition_type) as string | undefined;
  const { displayDateLabel, cadence } = resolveEditionPublicDateAndHeader({
    cadence: (data as Record<string, unknown>).cadence,
    editionType: rawKind,
    editionLabel:
      (data as Record<string, unknown>).edition_label ??
      (data as Record<string, unknown>).weekLabel,
    issueDate: (data as Record<string, unknown>).issueDate,
    publishedAt:
      (data as Record<string, unknown>).published_at ??
      (data as Record<string, unknown>).publishedAt,
    createdAt: (data as Record<string, unknown>).created_at,
    urlDate: date,
  });
  const cadenceKo = cadence === "daily" ? "일간" : cadence === "weekly" ? "주간" : "월간";
  const showBadge =
    (data as Record<string, unknown>).show_market_temp_badge === true ||
    (data as Record<string, unknown>).showMarketTempBadge === true;
  const rawTemp =
    typeof data.market_temp === "string" && data.market_temp.trim()
      ? data.market_temp.trim()
      : typeof (data as Record<string, unknown>).marketTemp === "string" &&
          ((data as Record<string, unknown>).marketTemp as string).trim()
        ? ((data as Record<string, unknown>).marketTemp as string).trim()
        : "";
  const marketTempLabel = showBadge && rawTemp ? ` · 시장 분위기: ${rawTemp}` : "";
  const description = `${broker.name ?? "중개사"} 중개사의 ${displayDateLabel} ${cadenceKo} 빌딩·상업용 부동산 브리핑${marketTempLabel}`;
  const resolvedEditionId =
    edition ??
    (typeof data.id === "string" && data.id.trim() ? data.id.trim() : null);
  const ogImageUrl = resolvedEditionId
    ? `/api/og/magazine?brokerId=${encodeURIComponent(slug)}&date=${encodeURIComponent(date)}&edition=${encodeURIComponent(resolvedEditionId)}`
    : `/api/og/magazine?brokerId=${encodeURIComponent(slug)}&date=${encodeURIComponent(date)}`;
  const canonical = `${getCanonicalSiteUrl()}/magazine/${slug}/${date}`;

  return {
    title,
    description,
    alternates: { canonical },
    keywords: [
      "꼬마빌딩 매거진",
      "CRE 매거진",
      "부동산 시장 브리핑",
      ...(broker.name ? [broker.name as string] : []),
      ...((broker.specialtyRegions as string[] | undefined) ?? []),
      "크리딜",
      "CREDEAL",
    ],
    openGraph: {
      title,
      description,
      siteName: "CRE 매거진",
      type: "article",
      url: canonical,
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }],
      publishedTime: date,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

// 주의: `searchParams` 를 읽으므로 이 페이지는 동적 렌더링이다 (이전의 `revalidate = 1800` ISR 제거).
export default async function MagazinePage({ params, searchParams }: PageProps) {
  const { brokerId, date } = await params;
  const sp = await searchParams;
  const { preview: isPreview, edition } = readPreviewParams(sp);
  const state = await loadPage(brokerId, date, edition);

  if (state.kind === "no-broker") notFound();
  // uuid 로 접근했고 slug 가 있으면 정규 URL(slug)로 308 (I-02) — 미리보기·QA 쿼리는 유지
  if (state.kind === "redirect") {
    if (isPreview) {
      permanentRedirect(buildPreviewSrc(state.slug, date, edition));
    }
    const qs = new URLSearchParams();
    if (edition) qs.set("edition", edition);
    const rawTarget = Array.isArray(sp.target) ? sp.target[0] : sp.target;
    if (rawTarget) qs.set("target", rawTarget);
    const rawQa = Array.isArray(sp.qa) ? sp.qa[0] : sp.qa;
    if (rawQa) qs.set("qa", rawQa);
    const rawSidRedirect = Array.isArray(sp.sid) ? sp.sid[0] : sp.sid;
    if (rawSidRedirect) qs.set("sid", rawSidRedirect);
    const suffix = qs.toString();
    permanentRedirect(`/magazine/${state.slug}/${date}${suffix ? `?${suffix}` : ""}`);
  }

  // 에디터 미리보기(iframe, ?preview=1&edition=): 서버는 공개 데이터를 일절 바꾸지 않는다.
  // 초안 content 는 같은 origin 의 부모(에디터) 프레임이 postMessage 로 보낼 때만 렌더된다(PreviewReceiver) —
  // 따라서 URL 만 아는 제3자에게는 초안이 노출되지 않는다. 날짜 형식이 잘못된 경우만 기존 안내 화면.
  if (isPreview && !(state.kind === "unpublished" && state.reason === "invalid")) {
    const slug = state.brokerSlug;
    const previewDateLabel =
      state.kind === "ok"
        ? resolveEditionPublicDateAndHeader({
            cadence: (state.data as Record<string, unknown>).cadence,
            editionType:
              state.data.kind ?? (state.data as Record<string, unknown>).edition_type,
            editionLabel:
              (state.data as Record<string, unknown>).edition_label ??
              (state.data as Record<string, unknown>).weekLabel,
            issueDate: (state.data as Record<string, unknown>).issueDate,
            publishedAt:
              (state.data as Record<string, unknown>).published_at ??
              (state.data as Record<string, unknown>).publishedAt,
            createdAt: (state.data as Record<string, unknown>).created_at,
            urlDate: date,
          }).displayDateLabel
        : formatKoreanDate(date);
    return (
      <PreviewReceiver
        editionId={edition}
        brokerId={slug ?? brokerId}
        brokerSlug={slug}
        date={date}
        dateLabel={previewDateLabel}
        target={sp.target !== undefined ? parseViewerTarget(sp.target) : undefined}
      />
    );
  }

  if (state.kind === "unpublished") {
    return (
      <UnpublishedNotice
        reason={state.reason}
        brokerSlug={state.brokerSlug}
        date={date}
        latestDate={state.latestDate}
      />
    );
  }

  // 날짜·카던스·발행일 표시는 서버(KST)에서 계산 — hydration 불일치 제거 (T3-40, A6-05)
  const { displayDateLabel: dateLabel } = resolveEditionPublicDateAndHeader({
    cadence: (state.data as Record<string, unknown>).cadence,
    editionType:
      state.data.kind ?? (state.data as Record<string, unknown>).edition_type,
    editionLabel:
      (state.data as Record<string, unknown>).edition_label ??
      (state.data as Record<string, unknown>).weekLabel,
    issueDate: (state.data as Record<string, unknown>).issueDate,
    publishedAt:
      (state.data as Record<string, unknown>).published_at ??
      (state.data as Record<string, unknown>).publishedAt,
    createdAt: (state.data as Record<string, unknown>).created_at,
    urlDate: date,
  });
  const rawQa = Array.isArray(sp.qa) ? sp.qa[0] : sp.qa;
  const showPublicQaPin = rawQa === "1" && !isPreview;
  const rawSid = ((Array.isArray(sp.sid) ? sp.sid[0] : sp.sid) || "").trim();
  const brokerUserId =
    typeof state.brokerVibe?.user_id === "string"
      ? state.brokerVibe.user_id.trim()
      : "";
  const sidBrokerKeys = Array.from(
    new Set(
      [state.brokerSlug, brokerUserId, brokerId].filter(
        (k): k is string => typeof k === "string" && k.length > 0
      )
    )
  );
  let isSubscribedViewer = false;
  let personalizedInsert: string | null = null;
  if (!isPreview && rawSid && isUuid(brokerUserId)) {
    const verifiedSid = verifySidToken(rawSid);
    if (verifiedSid.ok && sidBrokerKeys.includes(verifiedSid.brokerKey)) {
      try {
        const svc = createServiceClient();
        let subRes = await svc
          .from("magazine_subscribers")
          .select("id, status, interest_profile")
          .eq("id", verifiedSid.subscriberId)
          .in("broker_id", sidBrokerKeys)
          .maybeSingle();
        if (subRes.error) {
          subRes = await svc
            .from("magazine_subscribers")
            .select("id, status")
            .eq("id", verifiedSid.subscriberId)
            .in("broker_id", sidBrokerKeys)
            .maybeSingle();
        }
        const sub = subRes.data as { id: string; status: string; interest_profile?: unknown } | null;
        if (sub && sub.status !== "unsubscribed") {
          isSubscribedViewer = true;
          try {
            const {
              extractSubscriberInterestTags,
              generatePersonalizedInsert,
              isPersonalizedInsertEnabled,
            } = await import("@/domain/magazine/personalized-insert");
            if (isPersonalizedInsertEnabled() && sub.interest_profile) {
              const tags = extractSubscriberInterestTags(sub.interest_profile);
              const rawIssues = Array.isArray((state.data as Record<string, unknown>).unitIssues)
                ? ((state.data as Record<string, unknown>).unitIssues as Array<Record<string, unknown>>)
                : Array.isArray((state.data as Record<string, unknown>).topNews)
                  ? ((state.data as Record<string, unknown>).topNews as Array<Record<string, unknown>>)
                  : [];
              const newsItems = rawIssues
                .map((n) => ({
                  title: typeof n?.title === "string" ? n.title : "",
                  source: typeof n?.source === "string" ? n.source : undefined,
                }))
                .filter((n) => n.title.trim().length > 0);
              if (tags && newsItems.length > 0) {
                const insertText = await generatePersonalizedInsert(
                  tags,
                  {
                    theme_title: String((state.data as Record<string, unknown>).headline ?? ""),
                  },
                  newsItems,
                );
                if (insertText.trim()) {
                  personalizedInsert = insertText.trim();
                }
              }
            }
          } catch {
            // Non-blocking personalized insert lookup
          }
          if (isMagazineTrackingEnabled()) {
            let reqHeaders: Awaited<ReturnType<typeof headers>> | null = null;
            try {
              reqHeaders = await headers();
            } catch {
              reqHeaders = null;
            }
            if (!isPrefetchOrScannerRequest(reqHeaders)) {
              const resolvedEditionUuid =
                typeof state.data.id === "string" && isUuid(state.data.id) ? state.data.id : null;
              await svc.from("activity_events").insert({
                actor_id: brokerUserId,
                actor_role: "system",
                event_type: "magazine_view",
                entity_type: "building_ssot_lite",
                entity_id: brokerUserId,
                metadata: {
                  broker_id: brokerUserId,
                  viewer_role: "subscriber",
                  recipient_id: verifiedSid.subscriberId,
                  subscriber_id: verifiedSid.subscriberId,
                  issue_date: date,
                  ...(resolvedEditionUuid ? { edition_id: resolvedEditionUuid } : {}),
                  source: "sid_link",
                },
                created_at: new Date().toISOString(),
              });
            }
          }
        }
      } catch {
        // Non-blocking magazine view tracking
      }
    }
  }

  return (
    <>
      <MagazineView
        data={state.data as MagazineData}
        brokerId={state.brokerSlug ?? brokerId}
        brokerSlug={state.brokerSlug}
        date={date}
        dateLabel={dateLabel}
        brokerVibe={state.brokerVibe}
        target={sp.target !== undefined ? parseViewerTarget(sp.target) : undefined}
        isSubscribedViewer={isSubscribedViewer}
        personalizedInsert={personalizedInsert}
      />
      {showPublicQaPin && (
        <React.Suspense fallback={null}>
          <QaFeedbackPinWidget workspace="public-newsletter" requireExplicitQueryParam />
        </React.Suspense>
      )}
    </>
  );
}
