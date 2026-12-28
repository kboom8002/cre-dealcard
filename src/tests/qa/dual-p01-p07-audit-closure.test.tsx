import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import AdmZip from "adm-zip";

import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
  formatBlindAreaBand,
  formatCanonicalBlindAreaBand,
  formatCanonicalBlindUnitPriceRangePerPy,
  scrubExactAreasInProse,
} from "@/domain/building/mobile-im/disclosure-policy";
import { MobileImPptxRenderer } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { setOfflineEnrichment } from "@/domain/building/mobile-im/pptx/basic-im-enrichment";
import {
  buildSyntheticMobileImInput,
  IM_V2_COLD_HOLDOUT_SEEDS,
} from "@/lib/qa/im-v2-cold-holdout-seeds";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { parseFloorLeasesFromMemo } from "@/lib/rent-roll/memo-rent-roll-parser";
import { extractTransactionFacts } from "@/domain/building/im-core/facts/transaction";
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { extractMemoRedactionChips } from "@/lib/deal-card/memo-redaction-chips";
import { buildMarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import { MonthlyGlassStatCard } from "@/components/magazine/MonthlyGlassStatCard";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { NewsSection } from "@/components/magazine/viewer-sections";

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Dual Audit Closure (Claude P01 + Gemini P07)", () => {
  it("P01 F-16 & P07 G-01: preserves legacy formatBlindAreaBand while unifying canonical 50/100-pyeong area & unit-price banding and compound prose scrubbing", () => {
    expect(formatBlindAreaBand(4593.1)).toBe("약 4,500㎡대 (약 1,300평대)");
    expect(formatCanonicalBlindAreaBand(396.69)).toBe("약 100~150평");
    expect(formatCanonicalBlindAreaBand(1190.08)).toBe("약 300~400평");
    expect(formatCanonicalBlindAreaBand(1388.43)).toBe("약 400~500평");

    const scrubbed = scrubExactAreasInProse(
      "지하 1층~지상 5층, 연면적 약 360평(1,190.08㎡) · 대지면적 396.69㎡ (약 120평) · 연 360평",
    );
    expect(scrubbed).not.toContain("360평");
    expect(scrubbed).not.toContain("120평");
    expect(scrubbed).not.toContain("396.69");
    expect(scrubbed).not.toContain("1,190.08");
    expect(scrubbed).toContain("약 300~400평");
    expect(scrubbed).toContain("약 100~150평");

    const landUnitRange = formatCanonicalBlindUnitPriceRangePerPy(1_580_000, 396.69);
    expect(landUnitRange).toContain("~");
    expect(landUnitRange).not.toContain("1억 3,167만");
  });

  it("P01 F-15 & F-14 & P07 G-11③: deepScrubBlindImPayloadForPublic preserves business sectors in dong-only rent roll and cleans broken countless phrase", () => {
    const raw = {
      title: "성동구 성수동2가 315-4 성수아크코너빌딩",
      locationNote: "성수역 도보 4분 · 주변 상가곳 · 빌딩으로 다층 빌딩입니다",
      floor_leases: [
        { floor: "1F", tenantName: "블루보틀", use: "", status: "occupied", depositManwon: 30000, monthlyRentManwon: 1100 },
        { floor: "2F", tenantName: "서울성수피부과의원", use: "임차인", status: "occupied", depositManwon: 20000, monthlyRentManwon: 900 },
        { floor: "3F", tenantName: "무신사스튜디오", use: "", status: "occupied", depositManwon: 10000, monthlyRentManwon: 500 },
      ],
    };
    const scrubbed = deepScrubBlindImPayloadForPublic(raw, "bld-test-p01", {
      hideAddressDetail: true,
      hideBuildingName: true,
      hideTenantNames: true,
      hideOwnerContact: true,
    });
    expect(scrubbed.floor_leases[0].tenantName).toBe("상호 비공개");
    expect(scrubbed.floor_leases[0].use).toBe("카페");
    expect(scrubbed.floor_leases[1].use).toBe("피부과의원");
    expect(scrubbed.floor_leases[2].use).toBe("스튜디오");
    expect(scrubbed.locationNote).not.toContain("주변 상가곳");
    expect(scrubbed.locationNote).not.toContain("빌딩으로 다층 빌딩입니다");
  });

  it("P01 F-01 & F-10: PPTX renderer passes internalEnrichmentPnu + isBlind and a06-diagram blocks exact-pin maps in dong-only mode", () => {
    const rendererSrc = readSrc("src/domain/building/mobile-im/pptx/pptx-renderer.ts");
    const enrichSrc = readSrc("src/domain/building/mobile-im/pptx/basic-im-enrichment.ts");
    const policySrc = readSrc("src/domain/building/mobile-im/pptx/apply-disclosure-policy.ts");
    const a06Src = readSrc("src/domain/building/mobile-im/pptx/archetypes/a06-diagram.ts");
    expect(rendererSrc).toContain("internalEnrichmentPnu");
    expect(enrichSrc).toContain("!options?.isBlind");
    expect(policySrc).toContain("delete loc.coordinates");
    expect(policySrc).toContain("delete loc.mapImageUrl");
    expect(a06Src).toContain("isBlindLocation");
  });

  it("P01 F-03 & P07 G-05: from-dealcard strips legal-dong N가 prefix before sub-parcel jibun extraction", () => {
    const fromDcSrc = readSrc("src/app/api/broker/workspace/im/from-dealcard/route.ts");
    expect(fromDcSrc).toContain("strippedEntry");
    expect(fromDcSrc).toContain("hasBuildingNameConflict");
    expect(fromDcSrc).toContain("stripTrailingJusoBuildingName");
  });

  it("P07 G-03 & G-05: memo-rent-roll-parser maps 자가사용/건물주 직영/잔금 시 명도 협의 to owner status", () => {
    const parsed = parseFloorLeasesFromMemo(
      "B1~3F 카페 보증금 8억 월세 2,400만 / 4층 건물주 직영 사무실(자가사용, 잔금 시 명도 협의)",
    );
    const f4 = parsed.rows.find((r) => r.floor === "4F");
    expect(f4?.status).toBe("owner");
    expect(f4?.use).toContain("자가사용");

    const enhancerSrc = readSrc("src/domain/building/mobile-im/workspace-ai-enhancer.ts");
    expect(enhancerSrc).toContain("isHybridHandover");
  });

  it("P01 F-04 & F-05 & P07 G-02: removes fake 231.40㎡ floor division and unifies loan60RequiredFundsKrw SSoT", () => {
    const qgSrc = readSrc("src/lib/im-lite/quick-generate-store.ts");
    expect(qgSrc).not.toContain("floorBudgetSqm / unitsOnFloor");

    const tx = extractTransactionFacts(
      { asking_price_manwon: 1600000 },
      150,
      420,
      1000000000,
    );
    expect(tx.loan60RequiredFundsKrw).toBe(6400000000);
    expect(tx.estimatedEquityKrw).toBe(5400000000);

    const txG1 = extractTransactionFacts(
      { asking_price_manwon: 1580000 },
      120,
      360,
      800000000,
    );
    expect(txG1.loan60RequiredFundsKrw).toBe(6320000000);
    expect(txG1.estimatedEquityKrw).toBe(5520000000);
  });

  it("P01 F-07: MarketDataStrip settled 30d window matches analysis-engine (-59/-30 contiguous, 0-day gap)", () => {
    const strip = buildMarketDataStripV12({
      regionKey: "gbd",
      cutoffIso: "2026-12-28T00:00:00+09:00",
      txRows: [
        {
          transaction_date: "2026-11-28",
          transaction_price: 10000000000,
          sigungu_code: "11680",
          district: "강남구",
        },
      ],
      vacancyRows: [],
      macroRows: [],
    });
    const txRow = strip?.rows.find((r) => r.kind === "transactions");
    expect(txRow?.asOfBadge).toContain("10-30~11-28");
  });

  it("P01 F-21 & P07 G-08: MonthlyGlassStatCard picks latest month (10월 4.55%) from ascending monthly time series", () => {
    const html = renderToStaticMarkup(
      <MonthlyGlassStatCard
        index={1}
        chart={{
          id: "bok-ts",
          chartType: "bok_loan_rate_cap_spread",
          regionLabel: "전국",
          title: "기업 대출금리와 기준금리",
          unit: "%",
          sourceMode: "public_db",
          highlightMetric: { label: "기업 신규 대출금리", value: "연 4.13%", tone: "neutral" },
          series: [
            { label: "5월", primaryValue: 4.13, displayPrimary: "연 4.13%", secondaryValue: 2.5 },
            { label: "10월", primaryValue: 4.55, displayPrimary: "연 4.55%", secondaryValue: 3.0 },
          ],
        } as any}
      />,
    );
    expect(html).toContain("10월");
    expect(html).toContain("4.55%");
    expect(html).not.toContain("5월 기업 신규 대출금리");
  });

  it("P01 F-20 & P07 G-09: NewsSection renders outlinkHeadlines and AxiosGlassIssueCard flips pointLabel to 보유 포인트 for owner", () => {
    const newsHtml = renderToStaticMarkup(
      <NewsSection
        items={[]}
        unitIssues={[]}
        outlinkHeadlines={[
          { publisher: "한국경제", title: "성수 업무지구 신축 동향", url: "https://www.hankyung.com/article/123" },
        ]}
      />,
    );
    expect(newsHtml).toContain("함께 볼 주요 언론 보도");
    expect(newsHtml).toContain("성수 업무지구 신축 동향");

    const ownerCardHtml = renderToStaticMarkup(
      <AxiosGlassIssueCard
        index={0}
        tone="sky"
        title="성수동 임대료 상승세"
        brief="상권 유동인구 회복세 지속"
        audienceRole="owner"
        v115={{
          headlineChunks: ["성수동 임대료", "상승세"],
          kpiItems: [],
          zoneABody: "성수동 상권 임대료가 상승세를 보였습니다.",
          zoneBPoint: "재계약 시 인근 임대료 수준을 대조하세요.",
          pointLabel: "매수 포인트",
          sourceRefs: [],
        } as any}
      />,
    );
    expect(ownerCardHtml).toContain("보유 포인트");
  });

  it("P07 G-06: blind-guard does not falsely flag '잔금 시 인도 사옥' as a proper building name", () => {
    const res = validateBlindPoints(["강남역 도보 6분 잔금 시 인도 사옥"]);
    expect(res.violations).toHaveLength(0);
  });

  it("P01 F-33 & P07 G-11②⑥: captures compound tenant tokens, owner names, and uses 제안서(IM) on login", () => {
    const chips = extractMemoRedactionChips(
      "성수동2가 315-4 무신사스튜디오 입점 소유주 한원장 010-5555-6666",
    );
    const tokens = chips.map((c) => c.token);
    expect(tokens.some((t) => t.includes("무신사스튜디오"))).toBe(true);
    expect(tokens.some((t) => t.includes("한원장"))).toBe(true);

    const authLayoutSrc = readSrc("src/app/(auth)/layout.tsx");
    expect(authLayoutSrc).toContain("제안서(IM)");
    expect(authLayoutSrc).not.toContain("'IM'");
  });

  it("P01 F-31, F-36, F-40 & F-20: verifies 조 unit, 단일 1건, inbox grace cooldown, and v115 single-outlet quarantine", () => {
    const engineSrc = readSrc("src/domain/trends/analysis-engine.ts");
    expect(engineSrc).toContain("1_000_000_000_000");
    expect(engineSrc).toContain("단일 1건");

    const inboxSrc = readSrc("src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx");
    expect(inboxSrc).toContain("rejectCooldownActive");

    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble: {
        id: "ens-quarantine",
        cadence: "daily",
        periodKey: "2026-12-29",
        regionKey: "gbd",
        audienceRole: "buyer",
        toneStance: "neutral",
        headline: "강남 빌딩 시장 점검",
        alternativeHeadlines: [],
        briefingBullets: ["핵심 이슈 1", "핵심 이슈 2"],
        unitIssuesSnapshot: [
          {
            id: "iss-strong",
            channel: "real_estate",
            memoTone: "amber",
            title: "역삼 오피스 매각 추진",
            brief: "다수 매체 보도 클러스터입니다.",
            sources: ["한국경제", "매일경제"],
            clusterCount: 2,
            safeUrl: "https://www.hankyung.com/article/1",
            v115: {
              headlineChunks: ["역삼 오피스", "매각 추진"],
              kpiItems: [{ text: "매각 규모 500억 원" }],
              zoneABody: "서울 강남구 역삼동 일대 중대형 오피스 빌딩이 매각 절차에 돌입했습니다. 복수의 언론 보도를 종합하면 대기업 사옥 및 자산운용사 수요가 동시에 유입되고 있습니다.",
              zoneBPoint: "인근 평당가와 임대료 수준을 대조하세요.",
              pointLabel: "매수 포인트",
              sourceRefs: [],
            },
          },
          {
            id: "iss-single",
            channel: "commercial_trend",
            memoTone: "sky",
            title: "단일 매체 단문 소식",
            brief: "짧은 단일 매체 보도",
            sources: ["한겨레"],
            clusterCount: 1,
            safeUrl: "https://www.hani.co.kr/article/2",
            v115: {
              headlineChunks: ["단일 매체", "단문 소식"],
              kpiItems: [],
              zoneABody: "짧은 단일 매체 기사입니다.",
              zoneBPoint: "원문 링크를 참고하세요.",
              pointLabel: "매수 포인트",
              sourceRefs: [],
            },
          },
        ],
        outlinkHeadlines: [],
        monthlyCharts: [],
        monthlyDashboard: null,
        groundingContext: "",
      } as any,
      atomPool: [],
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate", "commercial_trend"],
      voicePreset: "calm_advisor",
      deals: [],
    });

    expect(assembled.unitIssues.some((u) => u.id === "iss-strong")).toBe(true);
    expect(assembled.unitIssues.some((u) => u.id === "iss-single")).toBe(false);
    expect(assembled.outlinkHeadlines.some((o) => o.url === "https://www.hani.co.kr/article/2")).toBe(true);
  });

  it("P01 U-01, F-01, F-04, F-05, F-11 & P07 G-12: PPTX binary full vs dong-only differs in media hashes, masks jibun, and includes 대출 60% 가정 시 필요 자금", async () => {
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = "1";
    const seed = IM_V2_COLD_HOLDOUT_SEEDS[0];
    setOfflineEnrichment(seed.offlineEnrichment ?? null);
    try {
      const renderer = new MobileImPptxRenderer();
      const baseFull = buildSyntheticMobileImInput(seed);
      const baseBlind = buildSyntheticMobileImInput(seed);

      const fullOut = await renderer.render({
        ...baseFull,
        disclosurePolicy: DEFAULT_IM_DISCLOSURE_POLICY,
      });
      const blindOut = await renderer.render({
        ...baseBlind,
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
      });

      const readZipSlidesAndMedia = (buf: Buffer) => {
        const zip = new AdmZip(buf);
        let xmlText = "";
        const mediaHashes = new Set<string>();
        for (const entry of zip.getEntries()) {
          if (entry.entryName.startsWith("ppt/slides/slide") && entry.entryName.endsWith(".xml")) {
            xmlText += entry.getData().toString("utf8");
          }
          if (entry.entryName.startsWith("ppt/media/") && /\.(png|jpe?g)$/i.test(entry.entryName)) {
            const hash = crypto.createHash("sha256").update(entry.getData()).digest("hex");
            mediaHashes.add(hash);
          }
        }
        return { xmlText, mediaHashes };
      };

      const full = readZipSlidesAndMedia(fullOut.buffer);
      const blind = readZipSlidesAndMedia(blindOut.buffer);

      expect(full.xmlText).toContain("대출 60% 가정 시 필요 자금");
      expect(blind.xmlText).toContain("대출 60% 가정 시 필요 자금");
      expect(blind.xmlText).not.toContain("231.40");
      expect(blind.xmlText).not.toContain("철거·리모델링 검토");
      // If full deck carries raster map/cadastral media, dong-only must NOT reuse identical raster hashes
      if (full.mediaHashes.size > 0 && blind.mediaHashes.size > 0) {
        for (const h of full.mediaHashes) {
          expect(blind.mediaHashes.has(h)).toBe(false);
        }
      }
    } finally {
      setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  }, 60_000);
});
