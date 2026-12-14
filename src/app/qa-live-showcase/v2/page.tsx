"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { NewsletterPreviewCard } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";
import { expandRegionKeywords } from "@/domain/magazine/broker-preferences";
import { LIVE_V2_GEN2_SHOWCASE_DATASET } from "@/lib/qa/live-v2-gen2-snapshot";
import type {
  LiveDealCardCaseRecord,
  LiveNewsletterCaseRecord,
  LiveShowcaseFontScale,
} from "@/lib/qa/live-14case-showcase-types";

const FONT_SCALE_META: Record<
  LiveShowcaseFontScale,
  { label: string; px: string; wrapperStyle: React.CSSProperties }
> = {
  normal: {
    label: "표준 15px",
    px: "15px",
    wrapperStyle: { fontSize: "15px" },
  },
  large: {
    label: "큰글씨 18px",
    px: "18px",
    wrapperStyle: { fontSize: "18px" },
  },
  xlarge: {
    label: "아주 크게 21px",
    px: "21px",
    wrapperStyle: { fontSize: "21px" },
  },
};

function QaLiveShowcaseV2Inner() {
  const searchParams = useSearchParams();
  const initialCaseId = searchParams?.get("case") ?? "";
  const scaleParam = searchParams?.get("scale") as LiveShowcaseFontScale | null;
  const embedMode = searchParams?.get("embed") === "1";

  const allCases = useMemo<Array<LiveNewsletterCaseRecord | LiveDealCardCaseRecord>>(
    () => [
      ...LIVE_V2_GEN2_SHOWCASE_DATASET.newsletterCases,
      ...LIVE_V2_GEN2_SHOWCASE_DATASET.dealCardCases,
    ],
    [],
  );

  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialCaseId && allCases.some((c) => c.id === initialCaseId)) {
      return initialCaseId;
    }
    return allCases[0]?.id ?? "";
  });

  const activeCase = useMemo(
    () =>
      allCases.find((c) => c.id === (initialCaseId && embedMode ? initialCaseId : selectedId)) ??
      allCases[0] ??
      null,
    [allCases, initialCaseId, embedMode, selectedId],
  );

  const resolvedScale: LiveShowcaseFontScale =
    scaleParam && scaleParam in FONT_SCALE_META
      ? scaleParam
      : activeCase?.category === "newsletter"
        ? activeCase.defaultFontScale
        : "normal";

  const [manualScale, setManualScale] = useState<LiveShowcaseFontScale | null>(null);
  const effectiveScale = manualScale ?? resolvedScale;
  const scaleCfg = FONT_SCALE_META[effectiveScale];

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-font-scale", effectiveScale);
    }
  }, [effectiveScale]);

  if (!activeCase) {
    return (
      <main className="mx-auto max-w-3xl p-8 text-center text-slate-700">
        <h1 className="text-xl font-bold text-slate-900">
          Live Pipeline v2 Cold Holdout 데이터 없음
        </h1>
        <p className="mt-2 text-sm">
          <code>npm run qa:live-v2:generate</code> 를 먼저 실행해 Gen-2 스냅샷을 생성하십시오.
        </p>
      </main>
    );
  }

  const cardBody = (
    <div
      id="qa-v2-capture-root"
      data-case-id={activeCase.id}
      data-category={activeCase.category}
      data-magazine-viewer-root="true"
      data-font-scale={effectiveScale}
      data-reader-scale={effectiveScale}
      style={{
        width: "390px",
        maxWidth: "390px",
        margin: embedMode ? "0" : "0 auto",
      }}
      className="bg-slate-50 text-slate-950"
    >
      <div className="bg-slate-900 px-3.5 py-2 text-xs font-extrabold text-white flex items-center justify-between border-b border-slate-700">
        <span>
          {activeCase.id} ·{" "}
          {activeCase.category === "newsletter"
            ? `${activeCase.cadence.toUpperCase()} (${activeCase.audienceRole})`
            : activeCase.finalCard4.posture}
        </span>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-sky-300 border border-sky-400/30">
          {scaleCfg.label}
        </span>
      </div>
      <div className="p-3 bg-white">
        {activeCase.category === "newsletter" ? (
          <NewsletterPreviewCard
            previewLifecycle="published_clean"
            activeUnitId={null}
            onFocusEditorUnit={() => {}}
            yearMonthLabel={activeCase.yearMonthLabel}
            editionLabel={activeCase.yearMonthLabel}
            issueDate={activeCase.issueDate}
            publishedAt={activeCase.issueDate}
            marketTemp={null}
            showMarketTempBadge={false}
            headline={activeCase.headline}
            brokerName={activeCase.brokerName}
            brokerOffice={activeCase.brokerOffice}
            brokerPhone={activeCase.brokerPhone}
            brokerRegNumber={
              activeCase.brokerOffice.includes("센트럴")
                ? "제11560-2026-00819호"
                : activeCase.brokerOffice.includes("올림픽")
                  ? "제11710-2026-00531호"
                  : activeCase.brokerOffice.includes("판교")
                    ? "제41135-2026-00274호"
                    : "제11680-2026-00412호"
            }
            brokerOfficeAddress={
              activeCase.brokerOffice.includes("센트럴")
                ? "서울 영등포구 여의대로 108"
                : activeCase.brokerOffice.includes("올림픽")
                  ? "서울 송파구 올림픽로 300"
                  : activeCase.brokerOffice.includes("판교")
                    ? "경기 성남시 분당구 판교역로 235"
                    : "서울 강남구 테헤란로 152"
            }
            cadence={activeCase.cadence}
            monthlyRegion={activeCase.monthlyRegion}
            monthlyCharts={activeCase.monthlyCharts}
            formattedPreviewBriefing={activeCase.briefingBody}
            unitIssues={activeCase.unitIssues}
            selectedDeals={activeCase.selectedDeals}
            dealComments={activeCase.dealComments}
            audienceRole={activeCase.audienceRole}
            collapseSecondaryChart={false}
            scopeBadgeLabel={(() => {
              const kws = expandRegionKeywords(activeCase.preferredRegions ?? []);
              const issueHay = activeCase.unitIssues.map((u) => `${u.title} ${u.brief}`).join(" ");
              const hasLocal = kws.some((kw) => kw.length >= 2 && issueHay.includes(kw));
              return hasLocal ? null : "서울 공통 시황";
            })()}
            isSectionEnabled={(sectionId) => {
              if (sectionId === "featured_deals") {
                return activeCase.selectedDeals.length > 0;
              }
              if (sectionId === "market_data") {
                return activeCase.cadence === "monthly";
              }
              return true;
            }}
          />
        ) : (
          <KakaoBubblePreview
            card4={activeCase.finalCard4}
            dealId={activeCase.id}
            brokerName="박성호 대표 공인중개사"
            brokerOffice="에이펙스빌딩중개법인"
            brokerRegNumber="제11680-2026-00412호"
            brokerOfficeAddress="서울 강남구 테헤란로 152"
            brokerSpecialty="상업용 빌딩 매매·임대 자문"
            brokerPhone="02-501-4410"
            viewFilter="all"
            hideModeTabs={false}
            lifecycle="published_clean"
            caNotice={
              /CA|비밀유지|기밀/.test(activeCase.rawWildMemo)
                ? "※ 비밀유지약정(CA) 체결 후 상세 제안서(IM)가 제공됩니다."
                : null
            }
          />
        )}
      </div>
    </div>
  );

  if (embedMode) {
    return (
      <div className="min-h-screen bg-slate-950 flex justify-center items-start p-0">
        {cardBody}
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="rounded-2xl bg-slate-900 p-4 text-white flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-extrabold">
              CRE DealCard v2 Cold Holdout 14종 — 실렌더링 DOM 검증 뷰
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Generated: {LIVE_V2_GEN2_SHOWCASE_DATASET.generatedAt} · Model:{" "}
              {LIVE_V2_GEN2_SHOWCASE_DATASET.modelSlug}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(["normal", "large", "xlarge"] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                onClick={() => setManualScale(sc)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  effectiveScale === sc
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {FONT_SCALE_META[sc].label}
              </button>
            ))}
          </div>
        </header>

        <div className="flex flex-wrap gap-1.5">
          {allCases.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedId(c.id);
                setManualScale(null);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                activeCase.id === c.id
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              {c.id}
            </button>
          ))}
        </div>

        <div className="flex justify-center py-2">{cardBody}</div>
      </div>
    </main>
  );
}

export default function QaLiveShowcaseV2Page() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-slate-600">
          v2 Cold Holdout 뷰 불러오는 중…
        </div>
      }
    >
      <QaLiveShowcaseV2Inner />
    </Suspense>
  );
}
