import { describe, expect, it } from "vitest";
import {
  buildRedactionChipsWithEntities,
  extractMemoRedactionChips,
  stripTrailingKoreanParticle,
} from "@/lib/deal-card/memo-redaction-chips";
import {
  extractPrivateEntitiesDeterministic,
  stripKoreanParticlesExtended,
} from "@/lib/deal-card/private-entity-extractor";
import {
  buildDealCardFactBook,
} from "@/domain/deal-card/fact-frame";
import {
  ensureMemoLeaseConstraintsInPoints,
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from "@/lib/deal-card/memo-pairing";
import { repairDealCardLine } from "@/lib/deal-card/copy-limits";
import { finalizeDealCardCopyLine } from "@/lib/deal-card/ai-copy-finalize";
import {
  detectStaleHighlightNumbers,
  refineHighlightTextWithLiveFacts,
  type LiveImNumericFacts,
} from "@/domain/building/mobile-im/highlight-number-parity";
import { projectImDisplaySnapshot } from "@/domain/building/mobile-im/im-snapshot-projector";
import {
  hasUnresolvedLedgerMismatch,
  resolveCanonicalImMgmtFeeManwon,
} from "@/domain/building/mobile-im/canonical-im-render-model";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { buildBasicLandSlideData } from "@/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan";
import { buildLeadSentence, extractSummaryFacts } from "@/domain/building/mobile-im/pptx/summary-highlights";
import { buildBasicLocationRightData } from "@/domain/building/mobile-im/pptx/location-facts-builder";
import { buildBasicImSlideDefaults } from "@/domain/building/pptx-studio/studio-service";

describe("Cycle 1 Wave 15–16 — R10 T1/T2 Closure Regression Suite", () => {
  // ── Wave 15: T1 DealCard ─────────────────────────────────────────────────

  it("ChatGPT T1-01 (P0) & Claude T1-05/08: protects 요가/치과 suffixes, captures ○○사옥 deterministically, dedupes substrings, and skips numberless road landmarks", () => {
    expect(stripTrailingKoreanParticle("가람빛요가")).toBe("가람빛요가");
    expect(stripKoreanParticlesExtended("가람빛요가")).toBe("가람빛요가");
    expect(stripTrailingKoreanParticle("온누리봄치과")).toBe("온누리봄치과");

    const memo =
      "서초동 9875-92 서초대로 9982 연무장길 9964 루미엘사옥\n" +
      "1층 온누리봄치과 보1억 월500, 2층 가람빛요가 보8천 월350\n" +
      "서초대로 코너 입지, 강남대로 접근";
    const baseChips = extractMemoRedactionChips(memo);
    const baseTokens = baseChips.map((c) => c.token);
    expect(baseTokens).toContain("가람빛요가");
    expect(baseTokens).not.toContain("가람빛요");
    expect(baseTokens).toContain("온누리봄치과");
    expect(baseTokens).not.toContain("온누리봄치");
    expect(baseTokens).toContain("루미엘사옥");

    const mergedChips = buildRedactionChipsWithEntities(memo, {
      tenants: ["온누리봄치", "가람빛요가"],
      buildingNames: ["누리빛스포츠", "누리빛스포츠센터", "루미엘사옥"],
      addresses: ["서초동 9875-92", "9875-92"],
      roadNames: ["서초대로", "강남대로", "테헤란로25길"],
    });
    const mergedTokens = mergedChips.map((c) => c.token);
    expect(mergedTokens).not.toContain("온누리봄치");
    expect(mergedTokens).not.toContain("누리빛스포츠");
    expect(mergedTokens).toContain("누리빛스포츠센터");
    expect(mergedTokens).not.toContain("서초대로");
    expect(mergedTokens).not.toContain("강남대로");
    expect(mergedTokens).toContain("테헤란로25길");
    expect(mergedTokens).toContain("서초동 9875-92");
    expect(mergedTokens).not.toContain("9875-92");

    const detEntities = extractPrivateEntitiesDeterministic(memo);
    expect(detEntities.roadNames).not.toContain("서초대로");
    expect(detEntities.roadNames).not.toContain("강남대로");
  });

  it("Claude T1-01: detects particle-attached '신축 인허가가 미확정' alongside eviction lawsuit so both Tier-3 facts survive", () => {
    const memo =
      "강남구 역삼동 신축부지 대지 150평 180억. 신축 인허가가 미확정, 2층 명도 소송 진행중. 일반상업지역 20m 도로";
    const fb = buildDealCardFactBook({
      posture: "value_add",
      memoText: memo,
      hasDisplayedMonthlyRent: false,
    });
    expect(fb.dealNote?.code).toBe("eviction_lawsuit");
    expect(fb.editorNotices.some((n) => n.code === "extra_tier3_permit_pending")).toBe(true);

    const pts = ensureMemoLeaseConstraintsInPoints(
      memo,
      ["일반상업지역·20m 도로", "대로변 코너 입지", "사업성 검토 가능"],
      { posture: "value_add", skipEvictionConstraint: true },
    );
    expect(pts[2]).toContain("인허가");
  });

  it("Claude T1-02/03/06: preserves rent-free end date, drops trailing clause cleanly on 28-char overflow, and parses '걸어서 6분'", () => {
    const rfLine = repairDealCardLine("계약 월세 합계 2천만원대·렌트프리(2028년 2월까지)", { max: 28 });
    expect(rfLine.length).toBeLessThanOrEqual(28);
    expect(rfLine).toMatch(/20?28년\s*2월까지/);

    const clauseDropped = repairDealCardLine("2층 렌트프리 2027년 9월까지·3층 절반 직접 입주 협의", { max: 28 });
    expect(clauseDropped.length).toBeLessThanOrEqual(28);
    expect(clauseDropped).not.toMatch(/절반\s*직접$/);
    expect(clauseDropped).toContain("2027년 9월까지");

    const walkFacts = extractMemoStructuredFacts("서초동 임대수익형 빌딩 교대역 걸어서 6분, 2011년 준공, 월세 1,400만원");
    expect(walkFacts.stationName).toBe("교대역");
    expect(walkFacts.subwayWalkMinutes).toBe(6);
    expect(walkFacts.completionYear).toBe(2011);
  });

  it("Claude T2-04 & ChatGPT T2-06: parses building-level management fee ('건물 전체 관리비 월 180 별도' / '월 124만원 별도')", () => {
    const f1 = extractMemoStructuredFacts("역삼동 임대수익형 155억. 건물 전체 관리비 월 180 별도");
    expect(f1.estimatedMonthlyMgmtFeeManwon).toBe(180);
    const f2 = extractMemoStructuredFacts("역삼동 77억. 건물 전체 관리비 월 124만원 별도, 월세에 미포함");
    expect(f2.estimatedMonthlyMgmtFeeManwon).toBe(124);
    expect(resolveCanonicalImMgmtFeeManwon({ memo: "건물 전체 관리비 월 180 별도" })).toBe(180);
  });

  it("Claude T2-03/01: explicit '임대수익형' + single-floor '5층 소유주 자가사용' remains income posture and never prints '단독 사옥용'", () => {
    const paired = parseMemoIntoCard4(
      "역삼동 임대수익형 빌딩 155억 연면적 310평 1층 보1억 월500 2층 보1억 월450 3층 보1억 월400 4층 전세 3억 5층 소유주 자가사용",
      {
        headline: "",
        points: ["", "", ""],
        region: "",
        use: "",
        area: "",
        priceBand: "",
        posture: "income",
      },
    );
    expect(paired.posture).toBe("income");

    const facts = extractSummaryFacts({
      posture: "owner_occupied",
      body: {
        ssot_summary: { area_signal: "역삼동", asset_type: "근린생활시설" },
        floor_leases: [
          { floor: "1F", status: "occupied", monthly_rent_manwon: 500, deposit_manwon: 10000 },
          { floor: "2F", status: "occupied", monthly_rent_manwon: 450, deposit_manwon: 10000 },
          { floor: "5F", status: "owner", lease_state: "자가사용" },
        ],
      },
      building: {},
      enrichment: {},
    });
    const lead = buildLeadSentence(facts);
    expect(lead).not.toContain("단독 사옥용");
    expect(lead).toContain("일부 층 임차 중");
  });

  // ── Wave 16A & 16B: T2 Proposal IM ───────────────────────────────────────

  it("ChatGPT T2-01/02 (P0): mixed rent-free Year 2+ steady-state yield (2.93%) is NOT flagged stale or overwritten to 3.00%", () => {
    const liveFacts: LiveImNumericFacts = {
      askingPriceManwon: 770000,
      totalDepositManwon: 42000,
      totalRentManwon: 1817,
      calculatedYield: 3.0,
      rentFreeAnnualDeductionManwon: 1737,
      rentFreeAdjustedYieldPct: 2.76,
      rentFreeHasMixedRecurrence: true,
      steadyStateYieldPct: 2.93,
    };
    const card = {
      headline: "계약 월세 1,817만 원 · 실투자 수익률 3.00%",
      brief:
        "실투자금 72억 8,000만 원 기준 실투자 수익률은 3.00%입니다. 1F 1회 2개월(2027년 2월 28일까지)·2F 연 1개월(첫해 1,737만 원 차감 · 2년차부터 연 497만 원) 렌트프리 반영 시 첫해 2.76%, 2년차부터 2.93%입니다.",
    };
    const res = detectStaleHighlightNumbers(card, liveFacts);
    expect(res.staleTokens).toEqual([]);
    expect(res.hasStale).toBe(false);

    const refined = refineHighlightTextWithLiveFacts(card, liveFacts);
    expect(refined.brief).toContain("2년차부터 2.93%");
    expect(refined.brief).not.toContain("2년차부터 3.00%");
  });

  it("ChatGPT T2-03/04/09 (P0/P1): multi-parcel memo-kept landAreaSqm (141.23㎡) beats conflicting ledger parcel sum (730.80㎡) in Studio/PPTX & suppresses '공적장부 확인'", () => {
    const docBody = {
      asking_price_manwon: 770000,
      ssot_summary: {
        address: "서울특별시 강남구 역삼동 832-3 외 1필지",
        land_area_sqm: 141.23,
        total_gross_area_sqm: 426.11,
        asking_price_manwon: 770000,
        parcel_count: 2,
      },
      parcels: [
        { jibun: "역삼동 832-3", pnu: "1168010100108320003", areaM2: 332.1 },
        { jibun: "역삼동 832-4", pnu: "1168010100108320004", areaM2: 398.7 },
      ],
      publicLedgerStatus: "mismatch_unresolved",
    };
    const snap = projectImDisplaySnapshot(docBody, "detailed");
    expect(snap.landArea.sqm).toBe(141.23);
    expect(snap.unitPrice.landPerPyeongManwon).toBe(18024);
    expect(hasUnresolvedLedgerMismatch(docBody)).toBe(true);

    const landSlide = buildBasicLandSlideData({
      ssot: docBody.ssot_summary,
      body: docBody,
      building: {},
      enrichment: {},
    });
    const areaRow = landSlide.overviewRows.find((r) => r[0] === "면적");
    expect(areaRow?.[1]).toContain("141.23㎡");
    expect(areaRow?.[1]).not.toContain("730.80");
  });

  it("ChatGPT T2-05 & Claude T2-08/09: preserves broker memo road width ('12m·6m 도로(중로각지)'), parses '역삼역 320m' walk time, and removes duplicate parenthetical jibun in Studio", () => {
    const locData = buildBasicLocationRightData({
      address: "서울특별시 강남구 역삼동 9871-12 외 1필지",
      ssot: { address: "서울특별시 강남구 역삼동 9871-12 외 1필지" },
      landUsePlan: { roadSide: "광대세각" },
      brokerExtras: {
        location_note: "역삼역 320m, 도보 약 6분 (중개사 제공)",
        road_contact_note: "12m·6m 도로(중로각지)",
      },
      building: {},
    });
    const transitRow = locData.rows.find((r) => r[0] === "대중교통");
    const roadRow = locData.rows.find((r) => r[0] === "도로·접근성");
    expect(transitRow?.[1]).toContain("역삼역");
    expect(transitRow?.[1]).toContain("6분");
    expect(roadRow?.[1]).toContain("12m·6m 도로(중로각지)");
    expect(roadRow?.[1]).not.toMatch(/^대로변\(광대세각\)/);

    const studioDefaults = buildBasicImSlideDefaults("역삼동 근생", {
      ssot_summary: { address: "역삼동 9871-12" },
      parcels: [
        { jibun: "역삼동 9871-12", areaM2: 140 },
        { jibun: "역삼동 9871-13", areaM2: 138.44 },
      ],
    });
    expect(studioDefaults.cover.address).toBe("역삼동 9871-12, 역삼동 9871-13");
    expect(studioDefaults.cover.address).not.toContain("(역삼동 9871-12)");
  });

  it("ChatGPT T2-08: owner self-use row is excluded from tenant lease contract count", () => {
    const summary = summarizeRentRollContracts([
      { floor: "B1", status: "jeonse", depositManwon: 20000, monthlyRentManwon: 0 },
      { floor: "1F", status: "occupied", depositManwon: 5000, monthlyRentManwon: 620 },
      { floor: "2F", status: "occupied", depositManwon: 5000, monthlyRentManwon: 497 },
      { floor: "3F", status: "occupied", depositManwon: 12000, monthlyRentManwon: 700 },
      { floor: "4F", status: "owner", depositManwon: 0, monthlyRentManwon: 0 },
      { floor: "5F", status: "unconfirmed" },
    ]);
    expect(summary.ownerUnitCount).toBe(1);
    expect(summary.unconfirmedUnitCount).toBe(1);
    expect(summary.confirmedContractCount).toBe(4);
    expect(summary.confirmedUnitCount).toBe(5);
  });

  it("Pillar 4 live catch (Wave 16E): preserves range-floor 2~3층 & end-date <= 28 chars, collapses repeated words, and softens ungrounded immediate use", () => {
    const ownerMemo =
      "성수동 912-34 사옥용 매각 140억. 1층 일부 공실, 2~3층 월세 임차중(렌트프리 28년 2월까지), 4층 전세 5억. 전층 명도 합의는 아직 안됨";
    const pts = ensureMemoLeaseConstraintsInPoints(
      ownerMemo,
      ["1층 일부 공실, 직접 사용 협의", "층고 4.2m·자주식 주차 10대 이상", "지하 1층 기계실"],
      { posture: "owner_occupied", skipEvictionConstraint: true },
    );
    const rfLine = pts.find((p) => p.includes("렌트프리")) ?? "";
    expect(rfLine).toContain("2~3층");
    expect(rfLine).toMatch(/20?28년\s*2월까지/);
    expect(Array.from(rfLine).length).toBeLessThanOrEqual(28);
    expect(repairDealCardLine(rfLine)).toMatch(/20?28년\s*2월까지/);

    const softened = finalizeDealCardCopyLine("1층 일부 공실, 직접 사용 가능", {
      isHeadline: false,
      region: "성수동",
      use: "사옥용 빌딩",
      factContext: ownerMemo,
      posture: "owner_occupied",
    });
    expect(softened.line).not.toContain("직접 사용 가능");
    expect(softened.line).toContain("직접 사용 협의");

    const dedupedRoad = finalizeDealCardCopyLine("양면 도로 양면 도로에 접한 코너 입지", {
      isHeadline: false,
      region: "역삼동",
      use: "신축부지",
      factContext: "역삼동 12m 도로와 6m 도로 코너 신축부지",
      posture: "value_add",
    });
    expect(dedupedRoad.line).not.toContain("양면 도로 양면 도로");
  });
});
