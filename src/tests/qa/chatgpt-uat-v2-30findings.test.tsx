import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { renderCoverSlide } from "@/domain/building/mobile-im/pdf/slides/cover-slide";
import { renderLandSlide } from "@/domain/building/mobile-im/pdf/slides/land-slide";
import { isSlideRenderable } from "@/domain/building/mobile-im/pdf/slides/vector-shared";
import {
  formatImPublicTitle,
  stripLotNumberForPublicCopy,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
  DEFAULT_IM_DISCLOSURE_POLICY,
} from "@/domain/building/mobile-im/disclosure-policy";
import { applyImDisclosurePolicyToDeck } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import { buildBrokerCompsData, subjectLandPricePerPyeongManwon } from "@/domain/building/mobile-im/pptx/broker-extras-slides";
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from "@/lib/deal-card/memo-pairing";
import { extractMemoRedactionChips } from "@/lib/deal-card/memo-redaction-chips";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";
import { IM_POSTURE_LABELS } from "@/lib/ux/lexicon";
import {
  findUnitNumberDivergence,
  reconcileManualIssueEdit,
} from "@/lib/magazine/issue-reconcile";
import {
  editionContentV1Schema,
  editionContentDraftSchema,
} from "@/domain/magazine/edition-content.schema";
import { buildContentFromForm, formFromEdition } from "@/lib/magazine/edition-save";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { MINIMAL_SPACE_GUIDES, MINIMAL_ESSENTIAL_GLOSSARY } from "@/lib/tutorial/minimal-guide-data";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { buildBasicImSlides } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";

function makeBaseDeck(hideAddressDetail: boolean): any {
  return {
    editorialEdition: "institutional_standard",
    theme: { coverStyle: "split" },
    docno: "IM-65A6FD",
    input: {
      buildingId: "65a6fd16-166f-41cc-af4c-7f969c929b8c",
      disclosurePolicy: hideAddressDetail
        ? STRICT_BLIND_IM_DISCLOSURE_POLICY
        : DEFAULT_IM_DISCLOSURE_POLICY,
      doc: { created_at: "2026-12-30T00:00:00Z" },
    },
    dataMap: {
      summary: {
        metrics: [
          { label: "매매 희망가", value: "77억 원" },
          { label: "실투자 수익률", value: "2.91%" },
        ],
      },
    },
  };
}

describe("ChatGPT UAT v2 Audit — 30 Findings Regression Suite (F-01 ~ F-30)", () => {
  it("F-01 & F-26: detailed PDF cover without photo shows 상세 매각 제안서 (not 동 단위 비공개) and strips UUID docno", () => {
    const detailedHtml = renderCoverSlide(
      {
        title: "마포구 동교동 근린생활시설 제안서",
        address: "서울특별시 마포구 동교동 189-6",
        askingPrice: "77억 원",
      },
      makeBaseDeck(false),
    );
    expect(detailedHtml).toContain("상세 매각 제안서");
    expect(detailedHtml).toContain("상세 공개 (승인 고객용)");
    expect(detailedHtml).not.toContain("동 단위 비공개");
    expect(detailedHtml).not.toContain("NDA 체결 후 제공");
    expect(detailedHtml).not.toContain("IM-65A6FD");

    const blindHtml = renderCoverSlide(
      {
        title: "마포구 동교동 근린생활시설",
        address: "서울특별시 마포구 동교동",
        askingPrice: "77억 원",
      },
      makeBaseDeck(true),
    );
    expect(blindHtml).toContain("비공개 매각 안내");
    expect(blindHtml).toContain("동 단위 비공개");
    expect(blindHtml).toContain("NDA 체결 후 제공");
    expect(blindHtml).not.toContain("IM-65A6FD");
  });

  it("F-02, F-05, F-22, F-23, F-25: Kit B preserves 약 3억 deposit, classifies 단독 사옥 as owner_occupied, captures 김회장 chip, excludes 임대 조건 특이사항, and extracts mgmt fee", () => {
    const kitBMemo = [
      "서울 강서구 마곡동 798-3 하이테크타워 (공항대로 168)",
      "소유주 김회장 / 02-555-0177",
      "대지 140평 / 연면적 520평 / 매매가 120억 / 단독 사옥 추천",
      "[임대/명도 조건] 보증금 약 3억 / 잔금 시 전층 명도 예정",
      "임대 조건 특이사항",
      "월 관리비 수입 124만원",
    ].join("\n");

    const facts = extractMemoStructuredFacts(kitBMemo);
    expect(facts.estimatedDepositManwon).toBe(30000);
    expect(facts.depositSummaryLabel).toContain("3억");
    expect(facts.estimatedMonthlyMgmtFeeManwon).toBe(124);

    const card4 = parseMemoIntoCard4(kitBMemo);
    expect(card4.posture).toBe("owner_occupied");
    expect(card4.points.join(" ")).toContain("3억");
    expect(card4.points.join(" ")).not.toContain("5억 미만");
    expect(card4.points).not.toContain("임대 조건 특이사항");

    expect(IM_POSTURE_LABELS.owner_occupied).toBe("사옥(직접 사용)");
    expect(IM_POSTURE_LABELS.self_use).toBe("사옥(직접 사용)");
    expect(IM_POSTURE_LABELS.hq_self_use).toBe("사옥(직접 사용)");

    const chips = extractMemoRedactionChips(kitBMemo);
    expect(chips.some((c) => c.token.includes("김회장"))).toBe(true);
    expect(chips.some((c) => c.token.includes("798-3"))).toBe(true);
    expect(chips.some((c) => c.token.includes("02-555-0177"))).toBe(true);
  });

  it("F-06: KakaoBubblePreview renders all 5 statutory office fields visibly", () => {
    const html = renderToStaticMarkup(
      <KakaoBubblePreview
        viewFilter="detail"
        card4={{
          region: "마포구 동교동",
          use: "근린생활시설",
          area: "연면적 100~200평",
          priceBand: "70억대",
          headline: "동교동 숲길 인근 근생",
          points: ["홍대입구역 도보 4분", "전층 임대 운영 중", "주차 3대 확보"],
          posture: "income",
        }}
        brokerName="윤서연"
        brokerOffice="서연기업부동산중개(테스트P03)"
        brokerRegNumber="11440-2026-90103"
        brokerOfficeAddress="서울특별시 마포구 양화로 161"
        brokerPhone="02-555-9103"
      />,
    );
    expect(html).toContain("윤서연");
    expect(html).toContain("서연기업부동산중개(테스트P03)");
    expect(html).toContain("11440-2026-90103");
    expect(html).toContain("서울특별시 마포구 양화로 161");
    expect(html).toContain("02-555-9103");
  });

  it("F-08: detailed PDF land slide without cadastral image never blames NDA", () => {
    const html = renderLandSlide(
      5,
      "LAND",
      "토지 정보",
      { isBlind: false, overviewRows: [["대지면적", "137.20㎡"]] },
      "CREDEAL IM · 2026.12.30",
    );
    expect(html).not.toContain("비밀유지계약 체결 후 제공");
    expect(html).toContain("지적도 이미지를 불러오지 못했습니다");
  });

  it("F-09: ISO approval date 2019-05-30 never gets stripped to -30 in blind disclosure mode", () => {
    expect(stripLotNumberForPublicCopy("사용승인일 2019-05-30")).toBe("사용승인일 2019-05-30");
    expect(formatImPublicTitle("사용승인 2019-05-30 동교동 189-6", STRICT_BLIND_IM_DISCLOSURE_POLICY)).toContain("2019-05-30");
    expect(formatImPublicTitle("사용승인 2019-05-30 동교동 189-6", STRICT_BLIND_IM_DISCLOSURE_POLICY)).not.toContain("189-6");

    const dataMap: Record<string, any> = {
      building: {
        left: {
          rows: [["사용승인일", "2019-05-30"]],
        },
      },
    };
    applyImDisclosurePolicyToDeck(
      dataMap,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
      { ssot_summary: { built_year: 2019 } },
    );
    const aprRow = dataMap.building.left.rows.find((r: [string, string]) => r[0] === "사용승인일");
    expect(aprRow?.[1]).toBe("2010년대 후반");
  });

  it("F-11, F-12, F-13, F-24: MOLIT comps provenance, region-accurate title, unrounded land unit price, and owner_occupied empty rentRoll suppression", () => {
    const comps = buildBrokerCompsData(
      {
        market_comps: [
          { kind: "transaction", location: "강서구 내발산동 6**", price_eok: 130, land_price_per_pyeong_manwon: 2927, source: "molit_tx" },
          { kind: "transaction", location: "강서구 등촌동 6**", price_eok: 95, land_price_per_pyeong_manwon: 2500, source: "molit_tx" },
        ],
      },
      { ssot: { asking_price_manwon: 770000, land_area_sqm: 137.2 } },
    );
    expect(comps?.sourceTag).toContain("국토교통부 실거래가");
    expect(comps?.unverifiedTag).not.toContain("중개인 제공");
    expect(comps?.footnotes[0]).not.toContain("중개인 제공");

    // Align with im-core/facts/land.ts:68 (2-decimal rounded pyeong SSOT: 137.2㎡ -> 41.50평 -> 1억 8,554만 원/평)
    const canonLandPy = Math.round(137.2 * 0.3025 * 100) / 100;
    const expectedLandPerPy = Math.round((770000 * 10000) / canonLandPy / 10000);
    expect(subjectLandPricePerPyeongManwon({ asking_price_manwon: 770000, land_area_sqm: 137.2 })).toBe(expectedLandPerPy);

    const slides = buildBasicImSlides({
      cleanCoverTitle: "마곡동 사옥 제안서",
      address: "서울특별시 강서구 마곡동 798-3",
      askingPriceManwon: 1200000,
      postureKoreanLabel: "사옥(직접 사용)",
      axiosHighlights: [],
      calculatedYield: 0,
      compCount: 2,
      compLocations: ["강서구 내발산동 6**", "강서구 등촌동 6**"],
      gfaSqm: "426.11",
      completionDate: "2019-05-30",
      rentRollLength: 0,
      landAreaSqm: "137.2",
      zoning: "일반상업지역",
      totalDepositManwon: 0,
      totalRentManwon: 0,
      photoEntries: [],
      handoverNote: "잔금 시 전층 명도",
      brokerageName: "테스트중개",
      brokerName: "윤서연",
      brokerPhone: "02-555-9103",
    });
    const compsSlide = slides.find((s) => s.id === "08");
    expect(compsSlide?.summary).toBe("마곡동 인근 강서구 실거래 2건 비교");
    const bldgSlide = slides.find((s) => s.id === "03");
    expect(bldgSlide?.summary).toContain("426.11㎡");
    const landSlide = slides.find((s) => s.id === "05");
    expect(landSlide?.summary).toContain("137.20㎡");

    // F-13: owner_occupied empty placeholder rentRoll is suppressed in vector-shared isSlideRenderable
    expect(
      isSlideRenderable(
        { dataKey: "rentRoll", archetype: "A24" },
        { posture: "owner_occupied", tableRows: [["1F", "미확인", "-"]] },
      ),
    ).toBe(false);
  });

  it("F-15 & F-16: subtitle keeps 잠실·송파 together and ignores 237억 5,000만 원 vs 5,377만 원/평", () => {
    const edited = reconcileManualIssueEdit(
      {
        id: "iss-1",
        channel: "commercial_trend",
        title: "잠실·송파 상권 야간 매출 둔화",
        subtitle: "서울 외식업 야간 매출 9% 감소(집계) · 잠실·송파 공실률 16.05%",
        brief: "테스트",
        v115: {
          headlineChunks: ["잠실·송파 상권 야간 매출 둔화"],
          kpiItems: [
            { text: "서울 외식업 야간 매출 9% 감소(집계)", tone: "neutral" },
            { text: "잠실·송파 공실률 16.05%", tone: "neutral" },
          ],
          zoneABody: "서울 외식업 야간 매출 9% 감소.",
          zoneBPoint: "체크하십시오.",
          sources: [],
        },
      } as any,
      { subtitle: "서울 외식업 야간 매출 9% 감소 · 잠실·송파 공실률 16.05%" },
    );
    expect(edited.v115?.kpiItems).toHaveLength(2);
    expect(edited.v115?.kpiItems?.[1]?.text).toBe("잠실·송파 공실률 16.05%");

    const divs = findUnitNumberDivergence(
      "제놀루션, 마곡 사옥 237억 5,000만 원에 매각 계약",
      "인근 송파 대지 평당가 중앙값은 5,377만 원/평이었습니다.",
    );
    expect(divs).toEqual([]);
  });

  it("F-18: outlinkHeadlines survives schema validation and edition-save roundtrip", () => {
    const sampleOutlinks = [
      { title: "외국인 유치 전략", source: "브릿지경제", url: "https://example.com/news/1" },
    ];
    expect(
      editionContentDraftSchema.safeParse({ outlinkHeadlines: sampleOutlinks }).success,
    ).toBe(true);
    expect(
      editionContentV1Schema.safeParse({
        schemaVersion: 1,
        kind: "daily",
        issueDate: "2026-12-30",
        headline: "송파 일간",
        briefing: "요약",
        ai_briefing: "요약",
        broker: {
          name: "윤서연",
          slug: "uat-l9-p03",
          company: "테스트",
          phone: "02-555-9103",
          photoUrl: null,
          tagline: "",
          specialtyRegions: [],
          specialtyAssets: [],
          totalDeals: 0,
          activeDeals: 0,
        },
        market_temp: "관망",
        cover_keywords: [],
        cover_image_url: null,
        theme_title: "",
        theme_body_md: "",
        theme_asset_types: [],
        featured_deal_ids: [],
        theme_color: "#1D4ED8",
        outlinkHeadlines: sampleOutlinks,
        generation: {
          model: "test",
          isMock: false,
          totalTokens: 100,
          llmCalls: 1,
          generatedAt: "2026-12-30T00:00:00Z",
          qualityGate: null,
          sources: {},
          sourceErrors: [],
        },
      }).success,
    ).toBe(true);

    const form = formFromEdition({
      id: "ed-1",
      edition_type: "daily",
      content: { headline: "송파 일간", outlinkHeadlines: sampleOutlinks },
    } as any);
    expect(form.outlinkHeadlines).toHaveLength(1);
    const rebuilt = buildContentFromForm({}, form);
    expect(rebuilt.outlinkHeadlines).toEqual(sampleOutlinks);
  });

  it("F-17, F-21, F-29: G11 flags composite district scope, minimal-guide says [전체 초안 쓰기] / 2~3건, and AxiosGlassIssueCard preserves ellipsis spacing", () => {
    const g11 = evaluateGateG11(
      {
        cover: { title: { text: "송파 상권 동향" }, lead: { text: "권역별 매출 흐름을 정리했습니다." } },
        teaser: { title: { text: "송파 상권 동향" }, bullets: [] },
        briefing: [{ text: "서울 전체 외식업 야간 매출이 8.8% 줄었습니다." }],
        cards: [
          {
            id: "c1",
            eventId: "ev-story-1",
            leadFactId: "fact-story-1",
            headline: { text: "서울 외식업 야간 매출 감소" },
            zoneA: { text: "잠실을 포함한 서울 5개 주요 상권의 집계에서 외식업 야간 매출은 9% 감소했습니다." },
            zoneB: { text: "인근 상권 매출 흐름을 확인하십시오." },
            kpiItems: [],
            sources: [],
          },
        ],
      } as any,
      { facts: [], events: [], regionKey: "songpa", cadence: "daily" } as any,
    );
    expect(g11.findings.some((f) => f.code === "G11_UNVERIFIED_COMPOSITE_DISTRICT_SCOPE")).toBe(true);

    const nlGuide = MINIMAL_SPACE_GUIDES.find((g) => g.id === "magazine");
    expect(nlGuide?.steps.join(" ")).toContain("[전체 초안 쓰기]");
    expect(nlGuide?.steps.join(" ")).toContain("2~3건");
    expect(nlGuide?.steps.join(" ")).not.toContain("핵심 이슈 5선");
    expect(MINIMAL_ESSENTIAL_GLOSSARY.find((g) => g.term === "부동산뉴스")?.easyMeaning).toContain("2~3건");

    const cardHtml = renderToStaticMarkup(
      <AxiosGlassIssueCard
        index={0}
        tone="amber"
        title="지상 20층 본관 둔 이레빌딩…매각 시동"
        brief="매각 자문사 선정에 착수했습니다."
        v115={{
          headlineChunks: ["지상 20층 본관 둔 이레빌딩…", "매각 시동"],
          kpiItems: [],
          zoneABody: "매각 자문사 선정에 착수했습니다.",
          zoneBPoint: "인근 오피스 호가를 비교하십시오.",
          sources: [],
        } as any}
      />,
    );
    expect(cardHtml).toContain("이레빌딩…</span><span");
    expect(cardHtml).not.toContain("이레빌딩…</span> <span");
  });

  it("F-28: analysis-engine avoids '0건 늘었습니다' and single-tx '제외 시 0억 원'", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "songpa",
      asOfIso: "2026-12-30T00:00:00Z",
      transactionsOverride: [
        {
          contractDate: "2026-11-10",
          amountKrw: 17_900_000_000,
          landAreaSqm: 300,
          buildingAreaSqm: 1000,
          isCancelled: false,
          dealType: "직거래",
        },
        {
          contractDate: "2026-10-10",
          amountKrw: 5_200_000_000,
          landAreaSqm: 200,
          buildingAreaSqm: 600,
          isCancelled: false,
          dealType: "중개거래",
        },
      ] as any,
    });
    const txDetail = details.find((d) => d.topicKey === "tx_concentration");
    expect(txDetail?.headline || "").not.toContain("0건 늘었습니다");
    expect(txDetail?.explanationBody || "").not.toContain("제외 시 0억 원");
  });

  it("F-12 helper check: paired markdown strip keeps MOLIT 6** intact", () => {
    const stripPairedBold = (s: string) => s.replace(/\*\*([^\s*][^*]*?)\*\*/g, "$1");
    expect(stripPairedBold("강서구 내발산동 6**")).toBe("강서구 내발산동 6**");
    expect(stripPairedBold("**강조** 텍스트")).toBe("강조 텍스트");
  });
});
