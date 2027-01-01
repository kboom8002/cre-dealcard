/**
 * /s/[code]
 *
 * Short share URL entry point for KakaoTalk / SMS sharing (~47 chars, 1 line).
 * Resolves the short code to the full signed `slk.` token stored in `im_share_links`
 * and enforces identical HMAC / revocation / expiry checks via `fetchIMData`.
 */
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import React, { cache } from "react";
import { resolveShareTokenByShortCode } from "@/lib/security/share-link-tokens";
import { fetchIMData } from "@/app/(public)/im-lite/[buildingId]/fetch-im-data";
import { MobileIMViewer } from "@/app/(public)/im-lite/[buildingId]/mobile-im-viewer";
import type { PublicImDenyReason } from "@/lib/im-lite/im-public-guard";
import { getServerViewer } from "@/lib/server-viewer";
import { isOwnerOrAdmin } from "@/domain/public-projection/access";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { extractImDisclosurePolicyFromBody } from "@/domain/building/mobile-im/disclosure-policy";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ code: string }>;
}

const loadShortShareData = cache(async (code: string) => {
  const resolved = await resolveShareTokenByShortCode(code);
  if (!resolved) {
    return { resolved: null, data: null, denyReason: "invalid" as const, viewer: null };
  }
  if (resolved.kind === "dealcard") {
    return { resolved, data: null, denyReason: undefined, viewer: null };
  }
  const viewer = await getServerViewer();
  let denyReason: PublicImDenyReason | undefined;
  const data = await fetchIMData(resolved.buildingId, undefined, viewer, {
    token: resolved.token,
    enforceShareToken: true,
    onDeny: (reason) => {
      denyReason = reason;
    },
  });
  return { resolved, data, denyReason, viewer };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const { resolved, data } = await loadShortShareData(code);
  const siteUrl = getCanonicalSiteUrl();

  const commitSha =
    process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_COMMIT_SHA || "local";

  if (resolved?.kind === "dealcard") {
    const ogImageUrl = `${siteUrl}/api/og/deal/${resolved.buildingId}/kakao-v2?v=sz2`;
    return {
      title: { absolute: "비공개 매물 요약 딜카드 | 크리딜" },
      description: "담당 공인중개사가 전달한 비공개 상업용 부동산 매물 요약 브리핑입니다.",
      robots: { index: false, follow: false },
      other: { "credeal-commit": commitSha },
      openGraph: {
        title: "비공개 매물 요약 딜카드",
        description: "담당 공인중개사가 전달한 비공개 상업용 부동산 매물 요약 브리핑입니다.",
        type: "article",
        siteName: "크리딜 (CREDEAL)",
        url: `${siteUrl}/s/${encodeURIComponent(code)}`,
        images: [{ url: ogImageUrl, width: 1200, height: 630, alt: "비공개 매물 요약 딜카드" }],
      },
      twitter: {
        card: "summary_large_image",
        title: "비공개 매물 요약 딜카드",
        images: [ogImageUrl],
      },
    };
  }

  if (resolved && data && !(data as any).isRevoked) {
    const ogTitle = data.ogTitle || `${data.blindName} — ${data.priceBand} 투자설명서`;
    const ogDesc = data.ogDescription || `${data.areaSignal} · ${data.assetType} · 모바일 투자설명서`;
    const ogImageUrl = `${siteUrl}/api/og/deal/${resolved.buildingId}?type=im&v=sz3`;

    return {
      title: { absolute: `${ogTitle} | 크리딜` },
      description: ogDesc,
      robots: { index: false, follow: false },
      other: { "credeal-commit": commitSha },
      openGraph: {
        title: ogTitle,
        description: ogDesc,
        type: "article",
        siteName: "크리딜 (CREDEAL)",
        url: `${siteUrl}/s/${encodeURIComponent(code)}`,
        images: [{ url: ogImageUrl, width: 1200, height: 630, alt: ogTitle }],
      },
      twitter: {
        card: "summary_large_image",
        title: ogTitle,
        description: ogDesc,
        images: [ogImageUrl],
      },
    };
  }

  const fallbackTitle = "모바일 투자설명서 (IM) | 크리딜";
  const fallbackDesc =
    "승인 전용 모바일 투자설명서 (IM) — 담당 중개사 승인 후 열람하실 수 있습니다.";
  const fallbackOgImage = `${siteUrl}/og-default.png?v=2`;

  return {
    title: { absolute: fallbackTitle },
    description: fallbackDesc,
    robots: { index: false, follow: false },
    other: { "credeal-commit": commitSha },
    openGraph: {
      title: fallbackTitle,
      description: fallbackDesc,
      type: "article",
      siteName: "크리딜 (CREDEAL)",
      url: `${siteUrl}/s/${encodeURIComponent(code)}`,
      images: [{ url: fallbackOgImage, width: 1200, height: 630, alt: fallbackTitle }],
    },
    twitter: {
      card: "summary_large_image",
      title: fallbackTitle,
      description: fallbackDesc,
      images: [fallbackOgImage],
    },
  };
}

export default async function ShortShareRedirectOrViewerPage({ params }: Props) {
  const { code } = await params;
  const { resolved, data, denyReason, viewer } = await loadShortShareData(code);

  if (!resolved) {
    notFound();
  }

  if (resolved.kind === "dealcard") {
    redirect(
      `/dc/${encodeURIComponent(resolved.buildingId)}?token=${encodeURIComponent(resolved.token)}`
    );
  }

  if (!data) {
    return (
      <main
        className="min-h-screen bg-[#FAF9F6] text-stone-900 flex items-center justify-center px-4 py-12"
        data-testid={denyReason === "revoked" ? "revoked-im-screen" : "token-required-im-screen"}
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
              href={`/dc/${encodeURIComponent(resolved.buildingId)}`}
              className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-xl bg-stone-900 px-5 py-3 text-base font-bold text-white hover:bg-stone-800 transition-colors cursor-pointer"
            >
              ← 매물 요약 보기
            </a>
          </div>
        </div>
      </main>
    );
  }

  const resolvedOwnerId =
    (data as any).ownerId || (data as any).broker?.userId || null;
  const isBroker =
    Boolean((data as any).isOwner) ||
    isOwnerOrAdmin(viewer, typeof resolvedOwnerId === "string" ? resolvedOwnerId : null);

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
    : (() => {
        if (isBroker) return data;
        const dp = extractImDisclosurePolicyFromBody(data as unknown as Record<string, unknown>);
        return dp.hideAddressDetail || dp.hideTenantNames || dp.hideBuildingName || dp.hideOwnerContact
          ? deepScrubBlindImPayloadForPublic(data, resolved.buildingId, dp)
          : data;
      })();

  return (
    <MobileIMViewer
      document={safeDocument}
      buildingId={resolved.buildingId}
      isBroker={isBroker}
      shareToken={resolved.token}
    />
  );
}
