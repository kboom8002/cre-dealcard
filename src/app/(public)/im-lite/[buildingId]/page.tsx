/**
 * /im-lite/[buildingId]
 *
 * Public mobile-first IM Lite (7-section) viewer.
 * Accessible without login. Demo buildings show rich content.
 * Based on im-ai-methodology.md §2 Mobile IM 7-section spec.
 *
 * Data is fetched directly from Supabase (not self-fetch) to avoid
 * Vercel serverless deadlock issues.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import React, { cache, Suspense } from "react";
import { QaFeedbackPinWidget } from "@/components/workspace/QaFeedbackPinWidget";
import { DEMO_BUILDING_IDS } from "@/lib/demo/mobile-im-demo-data";
import { MobileIMViewer } from "./mobile-im-viewer";
import { fetchIMData } from "./fetch-im-data";
import { getServerViewer } from "@/lib/server-viewer";
import { isOwnerOrAdmin } from "@/domain/public-projection/access";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import {
  extractImDisclosurePolicyFromBody,
  formatImPublicTitle,
  maskImAddressToDong,
} from "@/domain/building/mobile-im/disclosure-policy";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { createServiceClient } from "@/lib/supabase/service";
import { PUBLIC_WORKSPACE_ITEM_STATUSES } from "@/domain/public-projection/visibility";

interface Props {
  params: Promise<{ buildingId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

// P0-SEC: React cache() — generateMetadata 와 page 가 같은 요청에서 한 번만 조회
// (fetchIMData 내부 broker_profiles upsert / readWithMigration 부수효과 중복 방지).
// 요청자(viewer)를 전달해 비공개 상태 문서(?doc=)는 소유자/admin 에게만 미리보기 허용.
import type { PublicImDenyReason } from "@/lib/im-lite/im-public-guard";

const loadIMData = cache(
  async (buildingId: string, docId: string | undefined, token?: string) => {
    const viewer = await getServerViewer();
    let denyReason: PublicImDenyReason | undefined;
    const data = await fetchIMData(buildingId, docId, viewer, {
      token,
      enforceShareToken: true,
      onDeny: (reason) => {
        denyReason = reason;
      },
    });
    return { data, denyReason, viewer };
  }
);

// Allow dynamic (non-demo) building IDs to be server-rendered at runtime
export const dynamicParams = true;
export const dynamic = 'force-dynamic';

export async function generateStaticParams() {
  return DEMO_BUILDING_IDS.map((id) => ({ buildingId: id }));
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { buildingId } = await params;
  const sp = await searchParams;
  const docId = typeof sp.doc === "string" ? sp.doc : undefined;
  const token = typeof sp.token === "string" ? sp.token : undefined;

  const { data, denyReason } = await loadIMData(buildingId, docId, token);
  const siteUrl = getCanonicalSiteUrl();

  if (data && !(data as any).isRevoked) {
    const dp = extractImDisclosurePolicyFromBody(data as unknown as Record<string, unknown>);
    const safeAreaLabel = (maskImAddressToDong(data.areaSignal || "핵심 권역", dp) || "핵심 권역").trim();
    const safeAssetLabel = (data.assetType || "빌딩").trim();
    const genericTitleRe = /^(?:상업용|근생|근생·임대|임대형|임대수익형|사옥형|개발형|밸류애드|꼬마|중소형|신축|리모델링)\s*빌딩$/;
    const rawCandidate = formatImPublicTitle((data.ogTitle || "").trim(), dp);
    const rawBlind = formatImPublicTitle((data.blindName || "").trim(), dp);
    const hideBuildingName = Boolean(dp.hideBuildingName);
    const looksLikePrivateName = (text: string) => {
      if (!hideBuildingName) return false;
      if (!text) return true;
      const tokens = text.split(/\s+/);
      return tokens.some(
        (tok) =>
          /(?:빌딩|타워|프라자|플라자|스퀘어|오피스텔|맨션|하우스|팰리스|아르누보)$/.test(tok) &&
          !genericTitleRe.test(tok) &&
          !/^(?:근생|임대|사옥|개발|꼬마|상업용|중소형|신축|해당)빌딩$/.test(tok) &&
          tok.length >= 4
      );
    };
    const isPrivateFullNameLeak = (text: string) =>
      hideBuildingName &&
      Boolean(
        data.fullName &&
          data.fullName.trim().length >= 3 &&
          !genericTitleRe.test(data.fullName.trim()) &&
          text.includes(data.fullName.trim()) &&
          looksLikePrivateName(data.fullName.trim())
      );
    const safeBlindName =
      !hideBuildingName && (data.fullName || rawBlind)
        ? (rawCandidate || rawBlind || data.fullName || `${safeAreaLabel} ${safeAssetLabel}`).trim()
        : !rawBlind || looksLikePrivateName(rawBlind) || isPrivateFullNameLeak(rawBlind)
          ? `${safeAreaLabel} ${safeAssetLabel}`.trim()
          : rawBlind;
    const ogTitleRaw =
      rawCandidate && !looksLikePrivateName(rawCandidate) && !isPrivateFullNameLeak(rawCandidate)
        ? rawCandidate
        : `${safeBlindName} — ${data.priceBand} 매물 제안서`;
    const ogTitle = formatImPublicTitle(maskImAddressToDong(ogTitleRaw, dp), dp).replace(/빌딩(?:\s+빌딩)+/g, "빌딩");
    const ogDesc = formatImPublicTitle(
      data.ogDescription || `${safeAreaLabel} · ${safeAssetLabel} · 모바일 매물 제안서`,
      dp,
    );
    const ogImageUrl = `${siteUrl}/api/og/deal/${buildingId}?type=im`;

    const commitSha =
      process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_COMMIT_SHA || 'local';
    return {
      title: { absolute: `${ogTitle} | 크리딜` },
      description: ogDesc,
      robots: { index: false, follow: false },
      other: { 'credeal-commit': commitSha },
      openGraph: {
        title: ogTitle,
        description: ogDesc,
        type: "article",
        siteName: "크리딜 (CREDEAL)",
        url: `${siteUrl}/im-lite/${buildingId}`,
        images: [
          {
            url: ogImageUrl,
            width: 1200,
            height: 630,
            alt: ogTitle,
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description: ogDesc,
        images: [ogImageUrl],
      },
    };
  }

  const fallbackTitle = "모바일 매물 제안서 | 크리딜";
  const fallbackDesc =
    "승인 전용 모바일 매물 제안서 — 담당 중개사 승인 후 열람하실 수 있습니다.";
  // ChatGPT P03 Audit F-01: 무토큰(승인 전) IM은 OG 이미지에도 매물 정보(지역·제목·가격대·장점)를 절대 노출하지 않는다.
  const fallbackOgImage =
    denyReason === "token_required"
      ? `${siteUrl}/og-default.png?v=3`
      : `${siteUrl}/og-default.png?v=2`;

  const commitSha =
    process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_COMMIT_SHA || 'local';
  return {
    title: { absolute: fallbackTitle },
    description: fallbackDesc,
    robots: { index: false, follow: false },
    other: { 'credeal-commit': commitSha },
    openGraph: {
      title: fallbackTitle,
      description: fallbackDesc,
      type: "article",
      siteName: "크리딜 (CREDEAL)",
      url: `${siteUrl}/im-lite/${buildingId}`,
      images: [
        {
          url: fallbackOgImage,
          width: 1200,
          height: 630,
          alt: fallbackTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fallbackTitle,
      description: fallbackDesc,
      images: [fallbackOgImage],
    },
  };
}

export default async function MobileIMLitePage({ params, searchParams }: Props) {
  const { buildingId } = await params;
  const sp = await searchParams;
  const docId = typeof sp.doc === "string" ? sp.doc : undefined;
  const token = typeof sp.token === "string" ? sp.token : undefined;

  const { data, denyReason, viewer } = await loadIMData(buildingId, docId, token);

  if (!data) {
    if (token || denyReason === "revoked") {
      return (
        <main
          className="min-h-screen bg-[#FAF9F6] text-stone-900 flex items-center justify-center px-4 py-12"
          data-testid="revoked-im-screen"
        >
          <div className="max-w-md w-full min-w-0 bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 text-center space-y-4 shadow-sm">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-stone-100 text-stone-700 border border-stone-200 rounded-full font-bold text-sm">
              열람 종료 안내
            </div>
            <h1 className="text-xl font-extrabold text-stone-900 leading-snug break-keep">
              📋 매물 조건 업데이트 또는 거래 진행에 따라 열람이 종료된 링크입니다
            </h1>
            <p className="text-base text-stone-600 leading-relaxed break-keep">
              최신 매물 상태나 수정된 자료가 필요하시면 담당 공인중개사에게 문의해 주세요.
            </p>
            <div className="pt-1">
              <a
                href={`/dc/${buildingId}`}
                className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-xl bg-stone-900 px-5 py-3 text-base font-bold text-white hover:bg-stone-800 transition-colors cursor-pointer"
              >
                ← 매물 요약 보기
              </a>
            </div>
          </div>
        </main>
      );
    }

    if (denyReason === "token_required") {
      const isAuthenticatedViewer = Boolean(
        viewer?.userId || (viewer as { id?: string | null } | null)?.id
      );
      let hasPublishedDealCard = false;
      try {
        const supabase = createServiceClient();
        const { data: dcRow } = await supabase
          .from("workspace_items")
          .select("id, status")
          .eq("building_id", buildingId)
          .eq("kind", "dealcard")
          .in("status", [...PUBLIC_WORKSPACE_ITEM_STATUSES])
          .limit(1)
          .maybeSingle();
        hasPublishedDealCard = Boolean(dcRow?.id);
      } catch {
        hasPublishedDealCard = false;
      }
      return (
        <main
          className="min-h-screen bg-[#FAF9F6] text-stone-900 flex items-center justify-center px-4 py-12"
          data-testid="token-required-im-screen"
        >
          <div className="max-w-md w-full min-w-0 bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 text-center space-y-4 shadow-sm">
            <div
              data-testid="public-ledger-gate-badge"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-full font-bold text-sm"
            >
              전용 열람 링크 필요 · 보호 자료
            </div>
            <h1 className="text-xl font-extrabold text-stone-900 leading-snug break-keep">
              🔒 담당 중개인이 승인한 전용 링크로만 열람할 수 있습니다
            </h1>
            <p className="text-base text-stone-600 leading-relaxed break-keep">
              상세 매물 제안서는 비공개 매물 보호를 위해 승인된 고객에게만 열립니다. 담당 중개사에게 열람을 요청해 주세요.
            </p>
            {isAuthenticatedViewer && (
              <p className="text-sm text-stone-600 leading-relaxed break-keep">
                중개인 미리보기: 작업실의 [링크 복사] 버튼으로 생성된 전용 공유 주소를 사용해 확인해 주세요.
              </p>
            )}
            <div className="pt-1">
              {hasPublishedDealCard ? (
                <a
                  href={`/dc/${buildingId}`}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-xl bg-stone-900 px-5 py-3 text-base font-bold text-white hover:bg-stone-800 transition-colors cursor-pointer"
                >
                  ← 매물 요약에서 열람 요청하기
                </a>
              ) : (
                <p className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-xl bg-stone-100 px-5 py-3 text-sm font-semibold text-stone-700 break-keep">
                  담당 공인중개사에게 전용 열람 링크를 요청해 주세요.
                </p>
              )}
            </div>
          </div>
        </main>
      );
    }

    const isAuthenticatedViewer = Boolean(
      viewer?.userId || (viewer as { id?: string | null } | null)?.id
    );

    return (
      <main
        className="min-h-screen bg-[#FAF9F6] text-stone-900 flex items-center justify-center px-4 py-12"
        data-testid="im-notfound-screen"
      >
        <div className="max-w-md w-full min-w-0 bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <p className="text-sm font-bold text-stone-600">
            매물 제안서 준비 안내
          </p>
          <h1 className="text-xl font-extrabold text-stone-900 leading-snug break-keep">
            상세 매물 제안서를 준비하고 있어요
          </h1>
          <p className="text-base text-stone-600 leading-relaxed break-keep">
            담당 공인중개사가 최신 임대차 및 수익 자료를 검수하고 있습니다. 매물 요약 화면에서 간편 문의를 남겨주시면 준비되는 대로 우선 안내해 드립니다.
          </p>
          <div className="pt-1 space-y-2">
            <a
              href={`/dc/${buildingId}`}
              className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-xl bg-stone-900 px-5 py-3 text-base font-bold text-white hover:bg-stone-800 transition-colors cursor-pointer"
            >
              ← 매물 요약 보기
            </a>
            {isAuthenticatedViewer && (
              <div>
                <a
                  href="/broker/w/im"
                  className="inline-flex min-h-[44px] items-center justify-center text-sm font-medium text-stone-500 hover:text-stone-800 underline underline-offset-4"
                >
                  IM 작업공간으로 이동
                </a>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }

  // WP-7.3D P2-4: broker UI is enabled ONLY for the server-verified owner/admin of this IM.
  // `?mode=broker` is no longer honoured on its own (any visitor could flip the broker UI on).
  const resolvedOwnerId =
    (data as any).ownerId || (data as any).broker?.userId || null;
  const isBroker =
    Boolean((data as any).isOwner) ||
    isOwnerOrAdmin(viewer, typeof resolvedOwnerId === "string" ? resolvedOwnerId : null);

  const docPolicy = extractImDisclosurePolicyFromBody(
    data as unknown as Record<string, unknown>,
  );
  const safeDocument = (data as any).isRevoked
    ? ({
        ...data,
        priceBand: "비공개",
        sections: [],
        rentRoll: [],
        floor_leases: [],
        basicImDocument: undefined,
        ssotSummary: undefined,
        heroCard: undefined,
      } as any)
    : deepScrubBlindImPayloadForPublic(
        structuredClone(data),
        buildingId,
        docPolicy,
      );

  const showPublicQaPin = sp.qa === "1";

  return (
    <>
      <MobileIMViewer
        document={safeDocument}
        buildingId={buildingId}
        docId={docId}
        isBroker={isBroker}
        shareToken={token}
      />
      {showPublicQaPin && (
        <Suspense fallback={null}>
          <QaFeedbackPinWidget workspace="public-im" requireExplicitQueryParam />
        </Suspense>
      )}
    </>
  );
}
