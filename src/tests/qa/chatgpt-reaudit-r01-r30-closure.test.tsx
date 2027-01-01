import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatDateYmdKst,
  hasSafeTenantMatchBoundary,
  replaceTenantBrandInKoreanProse,
} from "@/domain/building/mobile-im/disclosure-policy";
import {
  scanHtmlForLeaks,
  sanitizeTextWithDisclosurePolicy,
  type DisclosureDenyTokens,
} from "@/domain/building/mobile-im/export-leak-scanner";
import { buildSsotSummaryAndPptxSections } from "@/lib/im-lite/quick-generate/card4-and-markdown-builder";
import { applyBrokerRentRollPlan } from "@/domain/building/mobile-im/pptx/broker-extras-slides";
import { parseFloorLeasesFromMemo } from "@/lib/rent-roll/memo-rent-roll-parser";
import { extractMemoRedactionChips } from "@/lib/deal-card/memo-redaction-chips";
import { repairDealCardLine } from "@/lib/deal-card/copy-limits";
import { parseMemoIntoCard4 } from "@/lib/deal-card/memo-pairing";
import {
  bindRentRollTable,
  resolveTenantAndUse,
} from "@/domain/building/mobile-im/pptx/binder/rent-roll-table-builder";
import { buildBasicImDocument } from "@/domain/building/im-core/basic-im-document";
import { extractPureBuildingFacts } from "@/domain/building/im-core/facts";
import { hydrateClusterWithPrimaryLedgers } from "@/domain/magazine/v11/cluster-ledger-hydrator";
import {
  hostMatchesDomain,
  inferPublisherFromUrl,
  resolveCanonicalPublisherDisplay,
} from "@/domain/magazine/news-channels";
import { normalizeKoreanPublisherDisplay } from "@/domain/magazine/v11/fact-pack-builder";
import { composePbKakaoBrief } from "@/domain/trends/asset-composer";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { getFieldStrengthTagsForPosture } from "@/lib/deal-card/field-strength-tags";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { buildGalleryFallbackViewModel } from "@/domain/building/mobile-im/viewmodel";
import { renderGallerySlide } from "@/domain/building/mobile-im/pdf/slides/closing-and-extras-slides";
import { computeRentFreeAnnualDeductionFromRentRoll } from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import { computeRentFreeEffectiveYield } from "@/domain/building/mobile-im/yield-set";

const ROOT = process.cwd();

afterEach(() => {
  vi.useRealTimers();
});

describe("ChatGPT UAT v2 Re-Audit (R-01..R-30) & Predictive Twins (PRED2-01..05)", () => {
  it("R-01 & PRED2-01: masks and detects Korean particle-attached tenant brand names", () => {
    expect(hasSafeTenantMatchBoundary("B1~1F 그랑핸드가 입점", 6, 4, "그랑핸드")).toBe(true);
    expect(hasSafeTenantMatchBoundary("스타벅스는 1층 운영 중", 0, 4, "스타벅스")).toBe(true);
    expect(hasSafeTenantMatchBoundary("그랑핸드의 매출이 상승", 0, 4, "그랑핸드")).toBe(true);
    expect(hasSafeTenantMatchBoundary("한그랑핸드 입점", 1, 4, "그랑핸드")).toBe(false);
    expect(hasSafeTenantMatchBoundary("그랑핸드메이드 매장", 0, 4, "그랑핸드")).toBe(false);

    const masked = replaceTenantBrandInKoreanProse(
      "B1~1F 그랑핸드가 입점해 있으며 스타벅스는 1층 운영 중",
      "그랑핸드",
      "임차업종",
    );
    expect(masked).not.toContain("그랑핸드");
    expect(masked).toContain("임차업종이 입점");

    const deny: DisclosureDenyTokens = {
      addressDetailTokens: [],
      buildingNameTokens: [],
      tenantNameTokens: ["그랑핸드", "스타벅스"],
      ownerPhoneTokens: [],
      privateMemoTokens: [],
      allowedBrokerTokens: [],
    };
    const sanitized = sanitizeTextWithDisclosurePolicy(
      "그랑핸드가 입점해 있고 스타벅스는 1층에 있습니다.",
      "prose",
      { hideAddressDetail: true, hideTenantNames: true, hideBuildingName: true },
      deny,
    );
    expect(sanitized).not.toContain("그랑핸드");
    expect(sanitized).not.toContain("스타벅스");

    const scanRes = scanHtmlForLeaks(
      "<p>그랑핸드메이드 아닌 그랑핸드가 입점해 있습니다.</p>",
      deny,
      { hideAddressDetail: true, hideTenantNames: true, hideBuildingName: true },
    );
    expect(scanRes.ok).toBe(false);
    expect(scanRes.hits.some((h) => h.category === "tenantName" && h.token === "그랑핸드")).toBe(true);
  });

  it("R-02, PRED2-02 & R-11: handles null unconfirmed floor leases without throwing across postures and avoids 지상 0층", () => {
    const nullRow = {
      floor: "2F",
      unit_label: "201호",
      tenant_name: "미확인",
      area_pyeong: 30,
      deposit_manwon: null,
      rent_manwon: null,
      mgmt_fee_manwon: null,
      lease_end: "-",
      lease_state: "미확인",
      status: "unconfirmed",
    };

    for (const legacyPosture of ["income", "owner_occupied", "development"]) {
      const res = buildSsotSummaryAndPptxSections({
        body: {},
        cleanAddress: "서울 마포구 동교동",
        resolvedRoadAddress: "",
        resolvedJibunAddress: "",
        resolvedPnu: "",
        resolvedAllPnus: [],
        resolvedCoords: null,
        resolvedTitle: "테스트 빌딩",
        canonicalUse: legacyPosture === "development" ? "신축부지" : "근린생활시설",
        derivedRegion: "마포구 동교동",
        priceNum: 500000,
        exactEokDisplay: "50억 원",
        effectiveMonthlyRentManwon: 0,
        effectiveDepositManwon: 0,
        totalMaintManwon: 0,
        effectiveLandSqm: 200,
        effectiveGfaSqm: 400,
        resolvedSizeSignal: "연면적 약 121평",
        effectiveZoning: "제2종일반주거지역",
        resolvedLandCategory: "대",
        effectiveCompletionDate: "",
        effectiveFloorsAbove: 0,
        effectiveFloorsBelow: 0,
        rawBcrPct: 0,
        bcrPct: 0,
        rawFarPct: 0,
        farPct: 0,
        parkingSpaces: 0,
        elevators: 0,
        rawMainPurposeInput: "",
        effectiveOfficialLandPriceWonSqm: 0,
        resolvedParcels: undefined,
        vacancyPct: 0,
        capRatePct: 0,
        grossYieldPct: 0,
        handoverNote: "",
        closingLine: "",
        legacyPosture,
        facts: {
          land: { landAreaPyeong: 60.5 },
          building: { totalGrossAreaPyeong: 121 },
          valuation: { grossYieldOnPricePct: 0, grossYieldPct: 0, capRatePct: 0 },
          transaction: {
            pricePerPyeongLandWon: 82_640_000,
            pricePerPyeongGfaWon: 41_320_000,
          },
        },
        mappedFloorLeases: [nullRow],
        defaultPoints: ["포인트1", "포인트2", "포인트3"],
        liveLocationPoi: null,
        defaultComps: [],
        liveDbComps: [],
      });
      const overviewMd = res.pptxSections.find((s) => s.section_type === "property_overview")?.markdown || "";
      const allMd = res.pptxSections.map((s) => s.markdown).join("\n");
      expect(overviewMd).not.toContain("지상 0층");
      expect(overviewMd).toContain("확인 중");
      expect(allMd).toContain("미확인");
    }

    // PRED2-02 twin: applyBrokerRentRollPlan must not crash on null deposit/rent
    const rrTarget: Record<string, any> = {};
    applyBrokerRentRollPlan(rrTarget, {
      post_acquisition_units: [
        {
          floor: "2F",
          action: "vacant_lease",
          deposit_manwon: null as any,
          rent_manwon: null as any,
        },
      ],
    });
    expect(rrTarget.brokerPostAcquisitionPlan?.[0]).toContain("임대료 미확인");
  });

  it("R-03: does not apply floor-scoped example rent-free to whole-building summary row", () => {
    const parsed = parseFloorLeasesFromMemo(
      "전층 임대 중 보증금 2억 2,000만 / 월세 1,817만 (예: 2층 월세 309만 원 적용 시 렌트프리 1개월 반영)",
    );
    expect(parsed.rows.length).toBeGreaterThanOrEqual(1);
    const summaryRow = parsed.rows.find((r) => r.floor === "전층 합계");
    expect(summaryRow).toBeDefined();
    expect(summaryRow?.rentFreeMonths).toBeUndefined();
    expect(summaryRow?.note).toContain("일부 층 렌트프리");
  });

  it("R-05: extracts non-dictionary tenant brand (그랑핸드) and bracketed owner name (김회장)", () => {
    const chips = extractMemoRedactionChips(
      "B1~1F 그랑핸드 등 우량 임차인 입점\n[소유주 비공개 메모] 김회장 / 010-0000-0177",
    );
    expect(chips.some((c) => c.kind === "tenant" && c.token === "그랑핸드")).toBe(true);
    expect(chips.some((c) => c.kind === "owner" && c.kindLabel === "소유주" && c.token === "김회장")).toBe(true);
  });

  it("R-06 & R-25: strips [입지] bracket tags and bands sub-eok deposit bullets on DealCard", () => {
    expect(repairDealCardLine("[입지] 홍대입구역 도보 4분")).toBe("홍대입구역 도보 4분");

    const extracted = parseMemoIntoCard4(
      "마포구 동교동 근린생활시설 77억\n보증금 2억 2,000만 월세 1,817만\n잔금 시 전층 명도 가능",
    );
    const joined = extracted.points.join(" | ");
    expect(joined).not.toContain("2억 2,000만 원");
    const handoverHits = extracted.points.filter((p) => /잔금\s*시\s*전층\s*(?:명도|인도)/.test(p));
    expect(handoverHits.length).toBeLessThanOrEqual(1);
  });

  it("R-09 & R-11: PPTX rent-roll emits 미확인 for unconfirmed rows and basicImDoc avoids 지상 0층", () => {
    const party = resolveTenantAndUse({ status: "unconfirmed", lease_state: "미확인" });
    expect(party.tenant).toBe("미확인");

    const result: Record<string, any> = {
      rentRoll: { headers: [], rows: [] },
    };
    bindRentRollTable(
      {
        body: {
          preset: "credeal_basic",
          floor_leases: [
            {
              floor: "2F",
              status: "unconfirmed",
              lease_state: "미확인",
              deposit_manwon: null,
              rent_manwon: null,
              mgmt_fee_manwon: null,
            },
          ],
        },
      },
      "",
      result,
    );
    const row = result.rentRoll.tableRows[0] as string[];
    expect(row[1]).toBe("미확인");
    expect(row.slice(5, 9)).toEqual(["미확인", "미확인", "미확인", "미확인"]);

    const facts = extractPureBuildingFacts({
      id: "b-0",
      address: "서울 마포구 동교동",
      asking_price_manwon: 500000,
      land_area_sqm: 150,
      total_gross_area_sqm: 300,
      floors_above: 0,
      floors_below: 0,
      ssot_summary: {
        floors_above: 0,
        floors_below: 0,
      },
    } as any);
    const doc = buildBasicImDocument(facts);
    expect(JSON.stringify(doc)).not.toContain("지상 0층");
  });

  it("R-14: marks Seoul-wide multi-district article as cross-region for bundang", () => {
    const hyd = hydrateClusterWithPrimaryLedgers({
      clusterId: "cl-seoul-night",
      regionKey: "bundang",
      textHint: "야간 외식 매출 9% 뚝…서울·잠실·여의도·홍대·광화문",
      cutoffIso: "2026-12-30T00:00:00.000Z",
      txRows: [
        {
          id: "tx-bundang-1",
          district: "성남시 분당구",
          dong: "정자동",
          transaction_price: 5_000_000_000,
          land_area: 200,
          building_area: 400,
          transaction_date: "2026-11-10",
        },
      ],
      macroRows: [
        {
          provider: "reb_rone",
          region_key: "bundang",
          region_label: "분당구",
          series_code: "RONE_SMALL_RETAIL_VACANCY",
          period_label: "2026-Q3",
          value: 0.6,
        } as any,
      ],
    });
    expect(hyd.facts).toHaveLength(0);
    expect(hyd.summaryBlock).toBe("");
  });

  it("R-15 & PRED2-03: boundary-safe hostMatchesDomain prevents metroseoul/investchosun collisions", () => {
    expect(hostMatchesDomain("www.metroseoul.co.kr", "seoul.co.kr")).toBe(false);
    expect(hostMatchesDomain("news.seoul.co.kr", "seoul.co.kr")).toBe(true);
    expect(inferPublisherFromUrl("https://www.metroseoul.co.kr/article/20261230500123")).toBe(
      "메트로신문",
    );
    expect(
      inferPublisherFromUrl("https://www.investchosun.com/site/data/html_dir/2026/12/30/123.html"),
    ).toBe("인베스트조선");
    expect(
      normalizeKoreanPublisherDisplay("", "https://www.metroseoul.co.kr/article/20261230500123"),
    ).toBe("메트로신문");
  });

  it("R-16: avoids seoul_all self-comparison and +0.00%p grammar bug", () => {
    const res = buildLiveTrendAnalyses({
      regionKey: "seoul_all",
      cadence: "weekly",
      transactions: [],
      rentalRows: [
        {
          region_key: "seoul_all",
          quarter: "2026-Q3",
          vacancy_rate: 5.38,
          series_code: "RONE_OFFICE_VACANCY",
          submarket_label: "서울 오피스",
        },
      ],
      macroPoints: [],
      allowSyntheticRates: false,
    } as any);
    const vac = res.find((r) => r.topicKey === "vacancy_compare");
    expect(vac?.headline || "").not.toContain("대비 +0.00%p");
    expect(vac?.kpis?.[0]?.deltaText || "").not.toContain("대비 +0.00%p");

    const brief = composePbKakaoBrief("서울", [
      {
        topicKey: "vacancy_compare",
        topicLabel: "상권 공실·임대",
        headline: "서울 오피스 공실률 5.38%",
        subHeadline: "",
        shortTitle: "공실률",
        periodLabel: "2026년 3분기",
        summary: "",
        availability: { state: "ready", reasonCodes: [] },
        kpis: [
          {
            label: "서울 오피스 공실률",
            value: "5.38%",
            deltaText: "서울 오피스 평균 5.38% 대비 +0.00%p",
            tone: "neutral",
          },
        ],
        bars: [],
        tableColumns: [],
        tableRows: [],
      } as any,
    ]);
    expect(brief).not.toContain("보다 0.00%p 높으며");
  });

  it("R-18 & PRED2-05: PublicBottomNav hides nav on /s/, /m/, /im/, /magazine/", () => {
    const navSrc = fs.readFileSync(
      path.join(ROOT, "src/components/layout/PublicBottomNav.tsx"),
      "utf8",
    );
    expect(navSrc).toContain('pathname.startsWith("/s/")');
    expect(navSrc).toContain('pathname.startsWith("/m/")');
    expect(navSrc).toContain('pathname.startsWith("/im/")');
    expect(navSrc).toContain('pathname.startsWith("/magazine/")');
  });

  it("R-22: excludes cond_elev when elevator is absent/0/무", () => {
    expect(
      getFieldStrengthTagsForPosture("income", "승강기(0대) / 주차 4대").some(
        (t) => t.id === "cond_elev",
      ),
    ).toBe(false);
    expect(
      getFieldStrengthTagsForPosture("income", "승강기 무").some(
        (t) => t.id === "cond_elev",
      ),
    ).toBe(false);
    expect(
      getFieldStrengthTagsForPosture("income", "대로변 코너", {
        elevatorCount: 0,
      }).some((t) => t.id === "cond_elev"),
    ).toBe(false);
  });

  it("R-24: uses KST date (not UTC) in PDF vector footer", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T23:30:00.000Z")); // 2026-12-31 08:30 KST
    const html = await renderPreparedDeckToVectorHtml(
      {
        editorialEdition: "institutional_standard",
        theme: {
          titleFont: "Pretendard",
          bodyFont: "Pretendard",
          numFont: "Inter",
          primary: "#0F172A",
          accent: "#1D4ED8",
        } as any,
        docno: "",
        sequence: [
          {
            dataKey: "cover",
            archetype: "A01",
            title: "테스트 표지",
          },
        ],
        dataMap: {
          cover: {
            title: "테스트 표지",
            subtitle: "부제",
          },
        },
        isBasicPreset: true,
        input: { doc: { body: {} } } as any,
      } as any,
      { embedFonts: false },
    );
    expect(html).not.toContain("2026.12.30");
    expect(html).toContain("2026.12.31");
  });

  it("PRED3-01: converts UTC created_at timestamp (00:00~08:59 KST) to KST date while preserving calendar YYYY-MM-DD", async () => {
    expect(formatDateYmdKst("2026-12-30T23:20:00.000Z")).toBe("2026.12.31");
    expect(formatDateYmdKst("2026-12-15")).toBe("2026.12.15");
    expect(formatDateYmdKst("2026-12-30T23:20:00.000Z", "-")).toBe("2026-12-31");
    const html = await renderPreparedDeckToVectorHtml(
      {
        editorialEdition: "institutional_standard",
        theme: {
          titleFont: "Pretendard",
          bodyFont: "Pretendard",
          numFont: "Inter",
          primary: "#0F172A",
          accent: "#1D4ED8",
        } as any,
        docno: "",
        sequence: [{ dataKey: "cover", archetype: "A01", title: "테스트 표지" }],
        dataMap: { cover: { title: "테스트 표지", subtitle: "부제" } },
        isBasicPreset: true,
        input: { doc: { created_at: "2026-12-30T23:20:00.000Z", body: {} } } as any,
      } as any,
      { embedFonts: false },
    );
    expect(html).not.toContain("2026.12.30");
    expect(html).toContain("2026.12.31");
  });

  it("R-30: a04-asymmetric-7-5 branches empty-photo checklist on posture", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/domain/building/mobile-im/pptx/archetypes/a04-asymmetric-7-5.ts"),
      "utf8",
    );
    expect(src).toContain("사옥 입주 실사 확인 항목");
    expect(src).toContain("isOwnerPostureR");
  });

  it("G02: owner-occupied empty-photo slide 8 renders 사옥 입주 실사 확인 항목 across VM, PDF, and PPTX binder/archetype", () => {
    const vm = buildGalleryFallbackViewModel({ posture: "owner_occupied", isBlind: false });
    expect(vm.slideTitle).toBe("사옥 입주 실사 확인 항목");
    expect(vm.cards).toHaveLength(4);
    const pdfHtml = renderGallerySlide(
      8,
      "GALLERY",
      "현장 사진",
      { posture: "owner_occupied", photos: [] },
      "DOC-G02",
    );
    expect(pdfHtml).toContain("사옥 입주 실사 확인 항목");
    expect(pdfHtml).not.toContain("현장 실사 안내");

    const a14Src = fs.readFileSync(
      path.join(ROOT, "src/domain/building/mobile-im/pptx/archetypes/a14-gallery.ts"),
      "utf8",
    );
    expect(a14Src).toContain("fbVm.slideTitle");
    expect(a14Src).not.toContain("L.head(slide, input.slideNum, 'SITE INSPECTION', '현장 실사 안내')");

    const binderSrc = fs.readFileSync(
      path.join(ROOT, "src/domain/building/mobile-im/pptx/binder/closing-gallery-binder.ts"),
      "utf8",
    );
    expect(binderSrc).toContain("buildGalleryFallbackViewModel({ posture }).slideTitle");
  });

  it("G03: whole-building summary with partial/deferred rent-free note never deducts 1 month rent", () => {
    const parsed = parseFloorLeasesFromMemo(
      "전층 임대 중 보증금 2억 2,000만 / 월세 1,817만 (예: 2층 월세 309만 원 적용 시 렌트프리 1개월 반영)",
    );
    expect(parsed.rows).toHaveLength(1);
    expect(
      computeRentFreeAnnualDeductionFromRentRoll(
        parsed.rows as unknown as readonly Record<string, unknown>[],
      ),
    ).toBe(0);
    const yRes = computeRentFreeEffectiveYield({
      floorLeases: parsed.rows,
      askingPriceKrw: 77_0000_0000,
      depositKrw: 2_2000_0000,
    });
    expect(yRes.hasRentFree).toBe(false);
    expect(yRes.effectiveYieldNetOfDeposit).toBeNull();

    // Explicit floor-level rent-free MUST still compute accurately (2.87%)
    const explicitRows = [
      { floor: "B1~B2", monthlyRentManwon: 772 },
      { floor: "1F", monthlyRentManwon: 245 },
      { floor: "2F", monthlyRentManwon: 309, rentFreeMonths: 1 },
      { floor: "3F", monthlyRentManwon: 231 },
      { floor: "4F", monthlyRentManwon: 260 },
    ];
    expect(computeRentFreeAnnualDeductionFromRentRoll(explicitRows)).toBe(309);
    const yExplicit = computeRentFreeEffectiveYield({
      floorLeases: explicitRows,
      askingPriceKrw: 77_0000_0000,
      depositKrw: 2_2000_0000,
    });
    expect(yExplicit.hasRentFree).toBe(true);
    expect(yExplicit.effectiveYieldNetOfDeposit).toBe(2.87);
  });

  it("G05: URL-authoritative publisher overrides stale wrong Korean source while preserving Google News redirect", () => {
    expect(
      normalizeKoreanPublisherDisplay("서울신문", "https://www.metroseoul.co.kr/article/20261230500945"),
    ).toBe("메트로신문");
    expect(
      resolveCanonicalPublisherDisplay("서울신문", "https://www.metroseoul.co.kr/article/20261230500945"),
    ).toBe("메트로신문");
    expect(
      resolveCanonicalPublisherDisplay(
        "서울신문",
        "https://news.google.com/rss/articles/CBMiTest?oc=5",
      ),
    ).toBe("서울신문");
  });
});
