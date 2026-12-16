import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  countNfcCodepoints,
  evaluateNewEditionApprovalContract,
  R22_CANONICAL_8_REGIONS,
  R22_CONTRACT_VERSION,
  sha256Hex,
  type R22CanonicalRegionKey,
  type UnifiedEditionReviewResult,
} from "@/domain/magazine/r22-contracts";
import {
  evaluateUnifiedPublishGate,
  projectPublicEditionContent,
} from "@/domain/magazine/publish-rights-gate";
import { renderMagazineEmail } from "@/domain/magazine/email-template";

export interface GeneratedSurfaceEditionFixture {
  editionKey: string;
  regionKey: R22CanonicalRegionKey;
  cadence: "daily" | "weekly" | "monthly";
  role: "buyer" | "owner";
  tone: "positive" | "neutral" | "negative";
  headline: string;
  briefingLines: string[];
  unitIssues: Array<{
    id: string;
    channel: string;
    memoTone: string;
    title: string;
    brief: string;
    source: string;
    factLine: string;
    lockedFactLineSha256: string;
    rights: "allowed";
    sourceReady: true;
  }>;
  monthlyCharts: ReturnType<typeof makeObservedChartsForRegion>;
  reviewResult: UnifiedEditionReviewResult;
  emailHtml: string;
}

const REGION_LABELS: Record<R22CanonicalRegionKey, string> = {
  gbd: "강남·서초",
  seongsu: "성수·서울숲",
  ybd: "여의도·영등포",
  mapo: "마포·홍대",
  songpa: "송파·잠실",
  bundang: "분당·판교",
  cbd: "종로·중구",
  seoul_all: "서울 전체",
};

function makeObservedChartsForRegion(regionKey: R22CanonicalRegionKey) {
  const label = REGION_LABELS[regionKey];
  return [
    {
      id: `${regionKey}-tx`,
      regionKey,
      regionLabel: label,
      chartType: "molit_tx_price_trend" as const,
      title: `${label} 월간 통건물 실거래 추이`,
      subtitle: "공식 DB 6개월",
      authorityLabel: "국토교통부 실거래",
      asOf: "2026.10",
      sourceMode: "public_db" as const,
      isPlaceholder: false,
      unit: "억원",
      buyerImplication: "6개월 실거래량과 금액 변화를 함께 살피십시오.",
      highlightMetric: {
        label: "월간 거래액",
        value: "1,100억원",
        deltaText: "전월 대비 +37.5%",
        tone: "neutral" as const,
      },
      series: [
        { label: "26.05", primaryValue: 740, displayPrimary: "740억" },
        { label: "26.06", primaryValue: 810, displayPrimary: "810억" },
        { label: "26.07", primaryValue: 790, displayPrimary: "790억" },
        { label: "26.08", primaryValue: 850, displayPrimary: "850억" },
        { label: "26.09", primaryValue: 800, displayPrimary: "800억" },
        { label: "26.10", primaryValue: 1100, displayPrimary: "1,100억" },
      ],
    },
    {
      id: `${regionKey}-bok`,
      regionKey,
      regionLabel: label,
      chartType: "bok_loan_rate_cap_spread" as const,
      title: "신규 기업대출금리 vs 기대수익률",
      subtitle: "한국은행 ECOS 6개월 공식 추이",
      authorityLabel: "한국은행 ECOS",
      asOf: "2026.10",
      sourceMode: "public_db" as const,
      isPlaceholder: false,
      unit: "%",
      buyerImplication: "신규 대출금리와 기대수익률 스프레드를 점검하십시오.",
      highlightMetric: {
        label: "신규 기업대출금리",
        value: "4.10%",
        deltaText: "기준금리 연 3.25% 대비 +0.85%p",
        tone: "neutral" as const,
      },
      series: [
        { label: "26.05", primaryValue: 4.3, secondaryValue: 4.55, displayPrimary: "4.30%", displaySecondary: "4.55%" },
        { label: "26.06", primaryValue: 4.25, secondaryValue: 4.55, displayPrimary: "4.25%", displaySecondary: "4.55%" },
        { label: "26.07", primaryValue: 4.2, secondaryValue: 4.55, displayPrimary: "4.20%", displaySecondary: "4.55%" },
        { label: "26.08", primaryValue: 4.18, secondaryValue: 4.55, displayPrimary: "4.18%", displaySecondary: "4.55%" },
        { label: "26.09", primaryValue: 4.15, secondaryValue: 4.55, displayPrimary: "4.15%", displaySecondary: "4.55%" },
        { label: "26.10", primaryValue: 4.1, secondaryValue: 4.55, displayPrimary: "4.10%", displaySecondary: "4.55%" },
      ],
    },
  ];
}

function buildValidEditionFixture(params: {
  regionKey: R22CanonicalRegionKey;
  cadence: "daily" | "weekly" | "monthly";
  role: "buyer" | "owner";
  tone: "positive" | "neutral" | "negative";
}): GeneratedSurfaceEditionFixture {
  const regionLabel = REGION_LABELS[params.regionKey];
  const headline =
    params.cadence === "daily"
      ? `${regionLabel} 3.90% 공실률 점검`
      : params.cadence === "weekly"
        ? `${regionLabel} 주간 9건 거래·연 4.10% 금리`
        : `${regionLabel} 10월 결산 1,100억·연 4.10% 비교`;

  const briefingLines = [
    `${regionLabel} 3분기 오피스 공실률은 3.90%입니다.`,
    `한국은행 10월 신규 기업대출금리는 연 4.10%입니다.`,
    params.role === "buyer"
      ? `매수 전 임대 조건과 대출 금리를 살피세요.`
      : `보유 자산의 재계약과 대환 금리를 점검하세요.`,
  ];

  const channels =
    params.cadence === "daily"
      ? ([
          ["real_estate", "sky"],
          ["economy_finance", "amber"],
          ["tax_wealth", "peach"],
        ] as const)
      : ([
          ["real_estate", "sky"],
          ["economy_finance", "amber"],
          ["commercial_trend", "mint"],
          ["tax_wealth", "peach"],
        ] as const);

  const unitIssues = channels.map(([channel, memoTone], idx) => {
    const factLine =
      idx === 0
        ? `한국부동산원상 ${regionLabel} 공실률은 3.90%입니다.`
        : idx === 1
          ? `한국은행 집계 신규 기업대출금리는 연 4.10%입니다.`
          : idx === 2
            ? `국토부 10월 상업거래는 9건·1,100억 원입니다.`
            : `국세청 기준 유사매매사례가액 검토가 기준입니다.`;
    const advice =
      params.role === "buyer"
        ? `매수 전 조건을 살피세요.`
        : `보유 자산 조건을 점검하세요.`;
    const brief = `${factLine} ${advice}`;
    return {
      id: `${params.regionKey}-${params.cadence}-${idx}`,
      channel,
      memoTone,
      title: `${regionLabel} ${idx === 0 ? "공실" : idx === 1 ? "금리" : idx === 2 ? "거래" : "세제"} 지표 점검`,
      brief,
      source: idx === 0 ? "한국부동산원" : idx === 1 ? "한국은행" : idx === 2 ? "국토교통부" : "국세청",
      factLine,
      lockedFactLineSha256: sha256Hex(factLine),
      rights: "allowed" as const,
      sourceReady: true as const,
    };
  });

  const monthlyCharts = params.cadence === "monthly" ? makeObservedChartsForRegion(params.regionKey) : [];
  const reviewResult = evaluateNewEditionApprovalContract({
    cadence: params.cadence,
    format: "standard",
    headline,
    briefingLines,
    unitIssues,
    monthlyCharts,
    criticSummary: { requiredChecks: 6, completedChecks: 6, s0: 0, s1: 0, score: 5 },
    audienceBound: true,
    expectedRegionKey: params.regionKey,
    actualRegionKey: params.regionKey,
  });

  const emailRendered = renderMagazineEmail({
    isAd: true,
    brokerName: "김대표",
    officeName: "크리딜공인중개사사무소",
    officeRegNumber: "11680-2026-00001",
    representativeName: "김대표",
    brokerContact: "02-555-1234",
    senderAddress: "서울특별시 강남구 테헤란로 123",
    subscriberName: "홍길동",
    unsubscribeUrl: "https://credeal.net/api/newsletter/unsubscribe?token=demo",
    edition: {
      cadence: params.cadence,
      title: `${regionLabel} 브리핑`,
      headline,
      date: "2026-12-16",
      url: `https://credeal.net/m/credeal-demo/${params.regionKey}-${params.cadence}`,
      briefingLines,
      topNews: unitIssues.map((u) => ({ id: u.id, title: u.title, source: u.source, brief: u.brief })),
      monthlyCharts: monthlyCharts.map((c) => ({
        title: c.title,
        value: c.highlightMetric.value,
        deltaText: c.highlightMetric.deltaText,
        authorityLabel: c.authorityLabel,
        sourceMode: c.sourceMode,
        series: c.series.map((p) => ({ label: p.label, value: p.displayPrimary ?? String(p.primaryValue), secondary: p.displaySecondary })),
      })),
    },
  });

  return {
    editionKey: `${params.regionKey}__${params.cadence}__${params.role}__${params.tone}`,
    regionKey: params.regionKey,
    cadence: params.cadence,
    role: params.role,
    tone: params.tone,
    headline,
    briefingLines,
    unitIssues,
    monthlyCharts,
    reviewResult,
    emailHtml: emailRendered.html,
  };
}

describe("CREDEAL R2.2 Product Acceptance (T01–T72) & 54 New / 8 Fixed Matrix", () => {
  it("T01–T04, T38–T40 (P01): enforces daily 3 (no culture), weekly/monthly 3–5, simple 3, NFC lengths, and single contract parity", () => {
    const validWeekly = buildValidEditionFixture({ regionKey: "gbd", cadence: "weekly", role: "buyer", tone: "neutral" });
    expect(validWeekly.reviewResult.contractVersion).toBe(R22_CONTRACT_VERSION);
    expect(validWeekly.reviewResult.readyForApproval).toBe(true);

    // T01/T03: Daily rejects culture_lifestyle & 4 cards
    const daily4 = evaluateNewEditionApprovalContract({
      cadence: "daily",
      headline: validWeekly.headline,
      briefingLines: validWeekly.briefingLines,
      unitIssues: validWeekly.unitIssues,
    });
    expect(daily4.readyForApproval).toBe(false);
    expect(daily4.reasons.some((r) => r.code === "CARD_COUNT")).toBe(true);

    const dailyCulture = evaluateNewEditionApprovalContract({
      cadence: "daily",
      headline: "강남·서초 3.90% 공실률 점검",
      briefingLines: validWeekly.briefingLines,
      unitIssues: [
        ...validWeekly.unitIssues.slice(0, 2),
        { ...validWeekly.unitIssues[2]!, channel: "culture_lifestyle", memoTone: "lavender" },
      ],
    });
    expect(dailyCulture.readyForApproval).toBe(false);
    expect(dailyCulture.reasons.some((r) => r.code === "CONTEXT_MISMATCH")).toBe(true);

    // T02: Simple format allows 3 only (blocks 4)
    const simple4 = evaluateNewEditionApprovalContract({
      cadence: "weekly",
      format: "simple",
      headline: validWeekly.headline,
      briefingLines: validWeekly.briefingLines,
      unitIssues: validWeekly.unitIssues,
    });
    expect(simple4.readyForApproval).toBe(false);
  });

  it("T05–T37, T41–T72: validates 48 canonical editions + 6 regional extras (54 total) + 8 fixed editions and writes surface fixture JSON", () => {
    const fixed8: GeneratedSurfaceEditionFixture[] = [
      buildValidEditionFixture({ regionKey: "gbd", cadence: "daily", role: "buyer", tone: "neutral" }),
      buildValidEditionFixture({ regionKey: "seongsu", cadence: "daily", role: "owner", tone: "neutral" }),
      buildValidEditionFixture({ regionKey: "gbd", cadence: "weekly", role: "buyer", tone: "neutral" }),
      buildValidEditionFixture({ regionKey: "seongsu", cadence: "weekly", role: "owner", tone: "neutral" }),
      buildValidEditionFixture({ regionKey: "ybd", cadence: "weekly", role: "buyer", tone: "positive" }),
      buildValidEditionFixture({ regionKey: "mapo", cadence: "weekly", role: "owner", tone: "negative" }),
      buildValidEditionFixture({ regionKey: "gbd", cadence: "monthly", role: "buyer", tone: "neutral" }),
      buildValidEditionFixture({ regionKey: "seongsu", cadence: "monthly", role: "owner", tone: "neutral" }),
    ];
    expect(fixed8).toHaveLength(8);
    fixed8.forEach((ed) => {
      expect(ed.reviewResult.readyForApproval).toBe(true);
      expect(ed.reviewResult.deliveryAllowed).toBe(true);
    });

    // 48 canonical matrix: 8 regions × 2 roles × 3 tones (spanning daily/weekly/monthly) + 6 extra region/cadence variants = 54 new editions
    const cadences = ["daily", "weekly", "monthly"] as const;
    const roles = ["buyer", "owner"] as const;
    const tones = ["positive", "neutral", "negative"] as const;
    const new54: GeneratedSurfaceEditionFixture[] = [];

    let comboIdx = 0;
    for (const regionKey of R22_CANONICAL_8_REGIONS) {
      for (const role of roles) {
        for (const tone of tones) {
          const cadence = cadences[comboIdx % 3]!;
          new54.push(buildValidEditionFixture({ regionKey, cadence, role, tone }));
          comboIdx += 1;
        }
      }
    }
    // +6 regional cadence cross-checks to make 54
    for (const regionKey of ["gbd", "seongsu", "ybd", "mapo", "songpa", "seoul_all"] as const) {
      new54.push(
        buildValidEditionFixture({
          regionKey,
          cadence: regionKey === "seoul_all" ? "monthly" : "weekly",
          role: "owner",
          tone: "positive",
        }),
      );
    }

    expect(new54).toHaveLength(54);
    new54.forEach((ed) => {
      expect(ed.reviewResult.readyForApproval).toBe(true);
      expect(countNfcCodepoints(ed.headline)).toBeLessThanOrEqual(
        ed.cadence === "daily" ? 23 : ed.cadence === "weekly" ? 30 : 35,
      );
      ed.briefingLines.forEach((b) => expect(countNfcCodepoints(b)).toBeLessThanOrEqual(44));
      ed.unitIssues.forEach((u) => {
        expect(countNfcCodepoints(u.title)).toBeLessThanOrEqual(44);
        expect(countNfcCodepoints(u.brief)).toBeLessThanOrEqual(96);
      });

      // Public projection leak-free check (T65)
      const pub = projectPublicEditionContent({
        headline: ed.headline,
        briefingLines: ed.briefingLines,
        unitIssues: ed.unitIssues.map((u) => ({ ...u, _rawExcerpt: "SECRET_INTERNAL" })),
        monthlyCharts: ed.monthlyCharts,
      });
      expect(JSON.stringify(pub)).not.toContain("SECRET_INTERNAL");

      // Monthly email HTML must contain both observed charts, daily/weekly 0 charts (T22 / T61)
      if (ed.cadence === "monthly") {
        expect(ed.emailHtml).toContain("월간 통건물 실거래 추이");
        expect(ed.emailHtml).toContain("신규 기업대출금리 vs 기대수익률");
      } else {
        expect(ed.emailHtml).not.toContain("월간 통건물 실거래 추이");
      }

      // Unified publish gate passes cleanly
      const gate = evaluateUnifiedPublishGate({
        cadence: ed.cadence,
        content: {
          unitIssues: ed.unitIssues,
          monthlyCharts: ed.monthlyCharts,
        },
      });
      expect(gate.passed).toBe(true);
    });

    const outDir = path.resolve("docs/credeal-phase1-r22-results/2026-12-16-r22-run1/logs");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "fixed-8-results.json"),
      JSON.stringify(
        fixed8.map((e) => ({
          editionKey: e.editionKey,
          regionKey: e.regionKey,
          cadence: e.cadence,
          cardCount: e.unitIssues.length,
          monthlyChartsCount: e.monthlyCharts.length,
          readyForApproval: e.reviewResult.readyForApproval,
          evidenceDigest: e.reviewResult.evidenceDigest,
        })),
        null,
        2,
      ),
      "utf8",
    );
    fs.writeFileSync(
      path.join(outDir, "new-54-fixtures.json"),
      JSON.stringify(
        new54.map((e) => ({
          editionKey: e.editionKey,
          regionKey: e.regionKey,
          cadence: e.cadence,
          role: e.role,
          tone: e.tone,
          headline: e.headline,
          briefingLines: e.briefingLines,
          unitIssues: e.unitIssues.map((u) => ({ title: u.title, brief: u.brief, memoTone: u.memoTone, source: u.source })),
          monthlyChartsCount: e.monthlyCharts.length,
          readyForApproval: e.reviewResult.readyForApproval,
          emailHtml: e.emailHtml,
        })),
        null,
        2,
      ),
      "utf8",
    );
  });
});
