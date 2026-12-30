import { describe, expect, it } from "vitest";
import {
  applyWordJoinerGuard,
  buildFactPackFromRows,
  computeCanonicalSha256,
  computeFactPackHash,
  computeMyMoneyImpact,
  evaluateGatesG01ToG06,
  evaluateGatesG07ToG10,
  formatSmallSampleRangeOrMedian,
  inferStandardRegionFromText,
  installmentCap2026,
  leadIssues,
  normalizeKoreanNumberCommas,
  rankAndSelectTopics,
  renderKakaoL1TeaserV115,
  renderStaticEmailHtmlV115,
  stripIncompleteAdsAndReapprove,
  widths,
  wonPerPy,
  wonPerPyFromSqm,
  writeWholeEditionV115,
  type AdV115,
  type CardV115,
  type DraftV115,
  type EditionArtifactV115,
  type FactPackV11,
  type FactV11,
} from "../index";
import { evaluateGateG11 } from "../gate-g11-editorial-honesty";

const CUTOFF = "2026-12-19T00:00:00.000Z";

function makePack(
  overrides: Partial<Omit<FactPackV11, "packHash">> & { facts?: FactV11[] } = {},
): FactPackV11 {
  const base: Omit<FactPackV11, "packHash"> = {
    id: overrides.id ?? "pack-test-01",
    mode: overrides.mode ?? "live",
    cutoff: overrides.cutoff ?? CUTOFF,
    lowNews: overrides.lowNews ?? false,
    sources: overrides.sources ?? [
      {
        id: "src-1",
        url: "https://biz.chosun.com/real_estate/test",
        publisher: "조선비즈",
        publishedAt: "2026-12-18T00:00:00.000Z",
        fetchedAt: CUTOFF,
        locator: "방배삼익 상가 통매각 유찰",
        snapshotHash: "snap-1",
        rights: "facts-only",
        attribution: "조선비즈",
      },
    ],
    facts: overrides.facts ?? [
      {
        id: "f-lead",
        sourceIds: ["src-1"],
        eventId: "ev-bangbae",
        region: "gbd",
        place: "방배동",
        asset: "상가",
        stage: "public-bid",
        structure: "assetDeal",
        metric: "방배삼익 상가 14호 통매각 유찰",
        denominator: "최초 입찰 기준가",
        sample: { kind: "case", n: 1, row: "row-1" },
        status: "final",
        eventAt: "2026-12-17T00:00:00.000Z",
        firstPublicAt: "2026-12-18T00:00:00.000Z",
        asOf: "2026-12-17T00:00:00.000Z",
        quantity: { decimal: "22900000000", unit: "KRW" },
        comparisonMode: "lead",
      },
    ],
    rules: overrides.rules ?? [
      {
        id: "rule-cret-2026",
        sourceId: "src-1",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        effectiveTo: "2026-12-31T23:59:59.000Z",
        taxYear: 2026,
        scope: "2026 종부세 분납",
        deadline: "2026-12-15T14:59:59.000Z",
        calculatorVersion: "1.0",
      },
    ],
  };
  return { ...base, packHash: computeFactPackHash(base) };
}

function makeCard(overrides: Partial<CardV115> = {}): CardV115 {
  return {
    id: overrides.id ?? "c1",
    eventId: overrides.eventId ?? "ev-bangbae",
    leadFactId: overrides.leadFactId ?? "f-lead",
    channel: overrides.channel ?? "real_estate",
    memoTone: overrides.memoTone ?? "sky",
    headline: overrides.headline ?? {
      text: "방배 상가 229억 통매각 유찰… 가격 간격 재확인",
      slots: [],
      claims: [{ span: "방배 상가 229억 통매각 유찰", role: "news", factIds: ["f-lead"] }],
    },
    headlineChunks: overrides.headlineChunks ?? ["방배 상가 229억 통매각 유찰…", "가격 간격 재확인"],
    strip: overrides.strip ?? [],
    kpiItems: overrides.kpiItems ?? [{ text: "기준가 229억 원(일괄)", tone: "red", factIds: ["f-lead"] }],
    zoneA: overrides.zoneA ?? {
      text: "서초구 방배삼익 상가 14호 통매각이 12월 17일 개찰에서 응찰자 없이 유찰되었습니다.",
      slots: [],
      claims: [{ span: "서초구 방배삼익 상가 14호 통매각", role: "news", factIds: ["f-lead"] }],
    },
    zoneB: overrides.zoneB ?? {
      text: "일괄 매각 조건과 개별 호실 기준가를 함께 비교하시면 협상 범위를 좁히는 데 도움이 됩니다.",
      slots: [],
      claims: [{ span: "일괄 매각 조건", role: "opinion", factIds: ["f-lead"] }],
    },
    pointLabel: overrides.pointLabel ?? "매수 포인트",
    miniPriceBars: overrides.miniPriceBars,
    visual: overrides.visual,
    notes: overrides.notes ?? [],
    sourceRefs: overrides.sourceRefs ?? [
      {
        code: "S01",
        publisher: "조선비즈",
        publishedAtYmd: "2026-12-18",
        title: "방배삼익 상가 통매각 유찰",
        url: "https://biz.chosun.com/real_estate/test",
        rights: "facts-only",
      },
    ],
    images: overrides.images,
  };
}

function makeDraft(pack: FactPackV11, cards: CardV115[], overrides: Partial<DraftV115> = {}): DraftV115 {
  return {
    cadence: overrides.cadence ?? "daily",
    packHash: pack.packHash,
    audience: overrides.audience ?? "buyer",
    region: overrides.region ?? "gbd",
    period: overrides.period ?? ["2026-12-18", "2026-12-19"],
    factTable: overrides.factTable ?? [],
    cover: overrides.cover ?? {
      title: { text: "방배 229억 유찰… 호가 간격 확대", slots: [], claims: [] },
      titleChunks: ["방배 229억 유찰…", "호가 간격 확대"],
      lead: { text: "강남권 주요 상가·금융 흐름을 정리해 드립니다.", slots: [], claims: [] },
    },
    briefing: overrides.briefing ?? [
      { text: "결론부터 말씀드리면 매도·매수 가격 간격이 뚜렷합니다.", slots: [], claims: [] },
      { text: "단일 사례만으로 권역 전체 하락을 단정하기 어렵습니다.", slots: [], claims: [] },
      { text: "자금 조달 가정은 최신 시장 지표로 다시 맞추는 편이 정확합니다.", slots: [], claims: [] },
    ],
    teaser: overrides.teaser ?? {
      title: { text: "방배 229억 유찰… 호가 간격 확대", slots: [], claims: [] },
      bullets: [
        { text: "호텔 전환 설비비와 객실료 흐름을 함께 점검했습니다.", slots: [], claims: [] },
        { text: "국고채 3년물 실제 종가를 반영해 이자 영향을 정리했습니다.", slots: [], claims: [] },
      ],
    },
    cards,
    charts: overrides.charts ?? [],
    l3: overrides.l3 ?? [],
    sourceRefs: overrides.sourceRefs ?? [],
    deskPrompt: overrides.deskPrompt,
  };
}

function makeValidAd(overrides: Partial<AdV115> = {}): AdV115 {
  return {
    snapshotId: overrides.snapshotId ?? "ad-1",
    mandateId: overrides.mandateId ?? "m-1",
    validUntil: overrides.validUntil ?? "2026-12-31T23:59:59.000Z",
    checkedAt: overrides.checkedAt ?? CUTOFF,
    office: overrides.office ?? {
      name: "테스트공인중개사사무소",
      address: "서울시 강남구 테헤란로 123",
      phone: "02-1234-5678",
      registration: "11680-2026-00001",
      broker: "홍길동",
    },
    property: overrides.property ?? {
      location: "서울시 강남구 역삼동",
      kind: "근린생활시설",
      transaction: "매매",
      priceKRW: "12000000000",
      areaM2: { land: "330.58", gfa: "991.74" },
      disclosures: { approvalDate: "2018-05-01" },
    },
    requiredFieldsRuleId: "brokerage-act-18-2",
    destination: overrides.destination ?? "https://credeal.net/deal/test-1",
    displayTitle: overrides.displayTitle ?? "역삼동 근린생활시설 매물",
  };
}

describe("v11.5 Unified Math & Slot Helpers", () => {
  it("computes exact 0-origin bar widths", () => {
    expect(widths([21, 24, 20, 19, 23, 18])).toEqual([87.5, 100, 83.33, 79.17, 95.83, 75]);
    expect(() => widths([-1, 10])).toThrow("BAR_DOMAIN");
  });

  it("computes exact BigInt wonPerPy from micro-m2 without intermediate rounding", () => {
    expect(wonPerPy(BigInt(33_057_850_000), BigInt(330_578_500))).toBe(BigInt(330_578_500));
    expect(wonPerPyFromSqm(BigInt(10_000_000_000), 330.5785)).toBe(BigInt(100_000_000));
  });

  it("computes 2026 comprehensive real estate tax 2-bracket installment cap", () => {
    expect(installmentCap2026(BigInt(3_000_000))).toBe(BigInt(0));
    expect(installmentCap2026(BigInt(4_500_000))).toBe(BigInt(1_500_000));
    expect(installmentCap2026(BigInt(6_000_000))).toBe(BigInt(3_000_000));
    expect(installmentCap2026(BigInt(8_000_000))).toBe(BigInt(4_000_000));
  });

  it("formats small samples (n<5) as range instead of median", () => {
    const r4 = formatSmallSampleRangeOrMedian([1.67, 1.8, 1.9, 2.05]);
    expect(r4.kind).toBe("range");
    expect(r4.label).toContain("1.67~2.05");
    const r5 = formatSmallSampleRangeOrMedian([1.1, 1.2, 1.5, 1.8, 2.0]);
    expect(r5.kind).toBe("median");
  });

  it("guards Korean numeric units with U+2060 word joiner", () => {
    expect(applyWordJoinerGuard("기준가 229억원은")).toContain("\u2060");
  });
});

describe("v11.5 Forensic Gates G01~G06 (T01~T10, T15~T17)", () => {
  it("T01: blocks auction bid miscast as 분양가 대비", () => {
    const pack = makePack();
    const card = makeCard({
      zoneA: {
        text: "길동 상가 15호가 분양가 대비 36% 인하 후 미매각되었습니다.",
        slots: [],
        claims: [{ span: "분양가 대비 36%", role: "news", factIds: ["f-lead"] }],
      },
    });
    const report = evaluateGatesG01ToG06(makeDraft(pack, [card]), pack);
    expect(report.status).toBe("BLOCK");
    expect(report.findings.some((f) => f.code === "G01_MISLABELED_BID_AS_PRESALE")).toBe(true);
  });

  it("T02: blocks wrong treasury yield 3.510% when ledger is 3.543%", () => {
    const pack = makePack({
      facts: [
        {
          id: "f-ktb",
          sourceIds: ["src-1"],
          eventId: "ev-ktb",
          region: "national",
          asset: "rate",
          stage: "observation",
          metric: "국고채 3년물 18일 종가",
          denominator: "연 수익률",
          sample: { kind: "series" },
          status: "final",
          eventAt: "2026-12-18T07:00:00.000Z",
          firstPublicAt: "2026-12-18T08:00:00.000Z",
          asOf: "2026-12-18T07:00:00.000Z",
          quantity: { decimal: "3.543", unit: "pct" },
        },
      ],
    });
    const card = makeCard({
      leadFactId: "f-ktb",
      zoneA: {
        text: "국고채 3년물 금리가 18일 연 3.510%로 마감했습니다.",
        slots: [],
        claims: [{ span: "국고채 3년물 금리가 18일 연 3.510%", role: "news", factIds: ["f-ktb"] }],
      },
    });
    const report = evaluateGatesG01ToG06(makeDraft(pack, [card]), pack);
    expect(report.status).toBe("BLOCK");
    expect(report.findings.some((f) => f.code === "G02_RATE_VALUE_MISMATCH")).toBe(true);
  });

  it("T03: blocks multiplying count-based 41% share by 15.9조 KRW", () => {
    const pack = makePack();
    const card = makeCard({
      zoneA: {
        text: "건수 기준 사옥 41% × 15.9조 원 규모가 출회됩니다.",
        slots: [],
        claims: [{ span: "사옥 41%", role: "news", factIds: ["f-lead"] }],
      },
    });
    const report = evaluateGatesG01ToG06(makeDraft(pack, [card]), pack);
    expect(report.status).toBe("BLOCK");
    expect(report.findings.some((f) => f.code === "G04_COUNT_SHARE_TIMES_AMOUNT")).toBe(true);
  });

  it("T04: blocks past Feb deal framed as Dec new completion", () => {
    const pack = makePack({
      facts: [
        {
          id: "f-old",
          sourceIds: ["src-1"],
          eventId: "ev-hanwell",
          region: "gbd",
          asset: "office",
          stage: "closed",
          metric: "한웰 빌딩 거래",
          denominator: "총액",
          sample: { kind: "case", n: 1, row: "h-1" },
          status: "final",
          eventAt: "2026-02-10T00:00:00.000Z",
          firstPublicAt: "2026-12-18T00:00:00.000Z",
          asOf: "2026-02-10T00:00:00.000Z",
        },
      ],
    });
    const card = makeCard({
      leadFactId: "f-old",
      zoneA: {
        text: "12월 신규 완료된 대형 오피스 거래입니다.",
        slots: [],
        claims: [{ span: "12월 신규 완료", role: "news", factIds: ["f-old"] }],
      },
    });
    const report = evaluateGatesG01ToG06(makeDraft(pack, [card]), pack);
    expect(report.findings.some((f) => f.code === "G05_PAST_DEAL_AS_CURRENT")).toBe(true);
  });

  it("T05 & T06: blocks tiny sample catch-up and n<5 median bar; passes range bar", () => {
    const pack = makePack();
    const badCard = makeCard({
      zoneA: {
        text: "신사 2건이 성수 26건을 추격하고 있습니다.",
        slots: [],
        claims: [{ span: "신사 2건", role: "news", factIds: ["f-lead"] }],
      },
      miniPriceBars: [
        { label: "3종 일반주거 중앙값", displayValue: "1.85억/평", numericValue: 1.85, sampleCount: 4, isRange: false, tone: "accent" },
      ],
    });
    const badReport = evaluateGatesG01ToG06(makeDraft(pack, [badCard]), pack);
    expect(badReport.findings.some((f) => f.code === "G04_SMALL_SAMPLE_TREND_COMPARISON")).toBe(true);
    expect(badReport.findings.some((f) => f.code === "G04_MINI_BAR_SMALL_MEDIAN")).toBe(true);

    const goodCard = makeCard({
      miniPriceBars: [
        { label: "3종 일반주거 (4건 범위)", displayValue: "1.67~2.05억/평", numericValue: 1.86, sampleCount: 4, isRange: true, rangeLabel: "1.67~2.05억/평 (4건 범위)", tone: "accent" },
      ],
    });
    expect(evaluateGatesG01ToG06(makeDraft(pack, [goodCard]), pack).status).toBe("PASS");
  });

  it("T07 & T16: enforces 14d reference-only & 72h low-news cutoff boundaries", () => {
    const oldFact: FactV11 = {
      id: "f-rone",
      sourceIds: ["src-1"],
      eventId: "ev-rone",
      region: "gbd",
      asset: "상가",
      stage: "observation",
      metric: "3분기 공실률",
      denominator: "임대가능면적",
      sample: { kind: "external", n: null, methodology: "R-ONE" },
      status: "final",
      eventAt: "2026-09-30T00:00:00.000Z",
      firstPublicAt: "2026-10-29T00:00:00.000Z",
      asOf: "2026-09-30T00:00:00.000Z",
    };
    const pack = makePack({ facts: [oldFact] });
    const bad = makeCard({ leadFactId: "f-rone", zoneA: { text: "오늘 발생한 공실 급등입니다.", slots: [], claims: [{ span: "오늘 발생", role: "news", factIds: ["f-rone"] }] } });
    expect(evaluateGatesG01ToG06(makeDraft(pack, [bad]), pack).findings.some((f) => f.code === "G03_STALE_AS_NEW_LEAD")).toBe(true);

    const good = makeCard({
      leadFactId: "f-rone",
      headline: { text: "3분기 공실률 참고 수치 비교", slots: [], claims: [{ span: "3분기 공실률", role: "context", factIds: ["f-rone"] }] },
      kpiItems: [{ text: "3분기 참고", tone: "neutral", factIds: ["f-rone"] }],
      zoneA: { text: "3분기 통계 참고 수치로, 권역 공실률을 비교했습니다.", slots: [], claims: [{ span: "3분기 통계 참고", role: "context", factIds: ["f-rone"] }] },
      zoneB: { text: "권역별 임대료 수준과 함께 비교해 보시기 바랍니다.", slots: [], claims: [{ span: "임대료 수준", role: "opinion", factIds: ["f-rone"] }] },
    });
    expect(evaluateGatesG01ToG06(makeDraft(pack, [good]), pack).status).toBe("PASS");

    const exact72h = { ...oldFact, firstPublicAt: new Date(Date.parse(CUTOFF) - 72 * 3_600_000).toISOString() };
    const over72h = { ...oldFact, firstPublicAt: new Date(Date.parse(CUTOFF) - 72 * 3_600_000 - 1).toISOString() };
    expect(leadIssues(exact72h, CUTOFF, true)).not.toContain("OUTSIDE_72H");
    expect(leadIssues(over72h, CUTOFF, true)).toContain("OUTSIDE_72H");
  });

  it("T08 & T09: blocks post-Dec15 installment apply advice & 500만원 cap overflow on 800만원 tax", () => {
    const pack = makePack({
      facts: [
        {
          id: "f-tax",
          sourceIds: ["src-1"],
          eventId: "ev-tax",
          region: "national",
          asset: "tax",
          stage: "tax",
          metric: "종부세",
          denominator: "원화 세액",
          sample: { kind: "rule" },
          status: "final",
          eventAt: "2026-12-18T00:00:00.000Z",
          firstPublicAt: "2026-12-18T00:00:00.000Z",
          asOf: "2026-12-18T00:00:00.000Z",
          ruleId: "rule-cret-2026",
        },
      ],
    });
    const card = makeCard({
      leadFactId: "f-tax",
      zoneA: {
        text: "종부세 800만 원에서 500만 원을 분납할 수 있습니다.",
        slots: [],
        claims: [{ span: "분납", role: "news", factIds: ["f-tax"] }],
      },
      zoneB: {
        text: "지금 분납 신청을 서두르시기 바랍니다.",
        slots: [],
        claims: [{ span: "분납 신청", role: "opinion", factIds: ["f-tax"] }],
      },
    });
    const report = evaluateGatesG01ToG06(makeDraft(pack, [card]), pack, { sendAt: CUTOFF });
    expect(report.findings.some((f) => f.code === "G03_EXPIRED_DEADLINE_ADVICE")).toBe(true);
    expect(report.findings.some((f) => f.code === "G06_INSTALLMENT_EXCEEDS_CAP_2026")).toBe(true);
  });

  it("T10 & T17: blocks 11.7조 appraisal mixing and 1.5->2.5개월 free rent delta error", () => {
    const pack = makePack();
    const card = makeCard({
      zoneA: {
        text: "국세청 비주거 감정평가 과세 사업으로 11.7조 원이 걷힙니다. 무상기간이 1.5→2.5개월로 2.5개월 증가했습니다.",
        slots: [],
        claims: [{ span: "감정평가 과세 사업", role: "news", factIds: ["f-lead"] }],
      },
    });
    const report = evaluateGatesG01ToG06(makeDraft(pack, [card]), pack);
    expect(report.findings.some((f) => f.code === "G01_UNRELATED_TAX_REVENUE_MIX")).toBe(true);
    expect(report.findings.some((f) => f.code === "G02_FREE_RENT_DELTA_CONFUSION")).toBe(true);
  });

  it("T15: allows long polite honorific prose reusing grounded numbers without false positive", () => {
    const pack = makePack();
    const card = makeCard({
      headline: {
        text: "방배 상가 229억 원 통매각 유찰… 기준가 229억 원 재검토",
        slots: [],
        claims: [{ span: "방배 상가 229억 원 통매각 유찰", role: "news", factIds: ["f-lead"] }],
      },
      zoneA: {
        text: "서초구 방배삼익 상가 14호 통매각이 12월 17일 개찰에서 응찰자 없이 유찰되었습니다. 기준가 229억 원 조건과 개별 호실 기준가를 차분히 비교해 본 결과 매도 측과 매수 측의 기대 가격 간격이 적지 않은 것으로 확인되었습니다.",
        slots: [],
        claims: [{ span: "기준가 229억 원", role: "news", factIds: ["f-lead"] }],
      },
    });
    expect(evaluateGatesG01ToG06(makeDraft(pack, [card]), pack).status).toBe("PASS");
  });
});

describe("v11.5 Gates G07~G10 & Renderers (T11~T14, T18)", () => {
  function makeArtifact(overrides: Partial<EditionArtifactV115> = {}): EditionArtifactV115 {
    const pack = overrides.pack ?? makePack();
    const draft = overrides.draft ?? makeDraft(pack, [makeCard()]);
    return {
      schemaVersion: "cre-edition/11.5",
      draft,
      pack,
      brokerNote: overrides.brokerNote ?? null,
      ads: overrides.ads ?? [makeValidAd()],
      sendAt: overrides.sendAt ?? CUTOFF,
      channel: overrides.channel ?? "email",
      delivery: overrides.delivery ?? {
        advertising: true,
        permissionRef: "perm-1",
        sender: "테스트중개사",
        optOutUrl: "https://credeal.net/unsub?t=1",
        consented: true,
        unsubscribed: false,
      },
      renderHash: overrides.renderHash ?? "hash-1",
      approvalRef: overrides.approvalRef ?? "appr-1",
      targetEnvironment: overrides.targetEnvironment ?? "production",
    };
  }

  it("T11: blocks unlicensed image reproduction", () => {
    const pack = makePack();
    const draft = makeDraft(pack, [
      makeCard({ images: [{ url: "https://news.example/img.jpg", rights: "blocked" }] }),
    ]);
    const report = evaluateGatesG07ToG10(makeArtifact({ pack, draft }));
    expect(report.findings.some((f) => f.code === "G07_UNLICENSED_IMAGE")).toBe(true);
  });

  it("T12: strips incomplete CA ad and re-hashes cleanly", () => {
    const incompleteAd = makeValidAd({
      snapshotId: "ad-ca",
      property: {
        location: "여의도권",
        kind: "오피스",
        transaction: "매매",
        priceKRW: "760억 원대",
        areaM2: { gfa: "CA확인" },
        disclosures: {},
      },
    });
    const res = stripIncompleteAdsAndReapprove(makeArtifact({ ads: [incompleteAd] }));
    expect(res.removedSnapshotIds).toEqual(["ad-ca"]);
    expect(res.artifact.ads).toHaveLength(0);
    expect(res.artifact.approvalRef).toContain("reapproved-");
    expect(evaluateGatesG07ToG10(res.artifact).status).toBe("PASS");
  });

  it("T13 & T18: blocks surface numeric drift, empty CTA, and missing 잠정 tag", () => {
    const art = makeArtifact();
    const report = evaluateGatesG07ToG10(art, {
      renderedHtml: "<html><body>11월 거래 18건</body></html>",
      expectedNumericTokens: ["229억"],
      ctaUrls: [""],
      provisionalLabels: ["11월"],
    });
    expect(report.findings.some((f) => f.code === "G09_SURFACE_NUMERIC_DRIFT")).toBe(true);
    expect(report.findings.some((f) => f.code === "G09_INVALID_CTA_URL")).toBe(true);
    expect(report.findings.some((f) => f.code === "G09_PROVISIONAL_SHOWN_AS_FINAL")).toBe(true);
  });

  it("T14: blocks fixture pack in production, tampered brokerNote, and unsubscribed recipient", () => {
    const fixturePack = makePack({ mode: "fixture" });
    const draft = makeDraft(fixturePack, [makeCard()]);
    const tamperedNote = {
      copy: { text: "변경된 코멘트", slots: [], claims: [] },
      approvedBy: "broker-1",
      approvedHash: computeCanonicalSha256({ text: "원래 코멘트", approvedBy: "broker-1" }),
    };
    const report = evaluateGatesG07ToG10(
      makeArtifact({
        pack: fixturePack,
        draft,
        brokerNote: tamperedNote,
        delivery: {
          advertising: true,
          permissionRef: "perm-1",
          sender: "발신자",
          optOutUrl: "https://credeal.net/unsub",
          consented: false,
          unsubscribed: true,
        },
      }),
    );
    expect(report.findings.some((f) => f.code === "G10_FIXTURE_IN_LIVE")).toBe(true);
    expect(report.findings.some((f) => f.code === "G10_BROKER_NOTE_TAMPERED")).toBe(true);
    expect(report.findings.some((f) => f.code === "G10_NO_CONSENT_OR_UNSUBSCRIBED")).toBe(true);
  });

  it("renders pure static table email (zero <details>) and Kakao L1 teaser", () => {
    const art = makeArtifact();
    const html = renderStaticEmailHtmlV115(art, { fontScale: "xlarge", webViewUrl: "https://credeal.net/magazine/demo/2026-12-19" });
    expect(html).toContain("<table");
    expect(html).not.toContain("<details");
    expect(html).toContain("font-size:21px");
    expect(html).toContain("229억");

    const kakao = renderKakaoL1TeaserV115(art, "https://credeal.net/magazine/demo/2026-12-19");
    expect(kakao).toContain("방배 229억 유찰");
    expect(kakao).toContain("https://credeal.net/magazine/demo/2026-12-19");
  });
});

describe("TopicRanker & Reverse-Order Whole-Edition Writer", () => {
  it("deduplicates identical eventId and selects top candidates", () => {
    const pack = makePack();
    const f = pack.facts[0];
    const sel = rankAndSelectTopics(
      [
        { eventId: "ev-1", title: "저품질 중복", leadFact: f, channel: "real_estate", decisionImpact: 0.9, regionAudienceFit: 0.9, expectationGap: 0.8, freshness: 0.9, evidenceQuality: 0.4, novelty: 0.8, visualValue: 0.5 },
        { eventId: "ev-1", title: "원문 공시 대표", leadFact: f, channel: "real_estate", decisionImpact: 0.9, regionAudienceFit: 0.9, expectationGap: 0.8, freshness: 0.9, evidenceQuality: 0.95, novelty: 0.8, visualValue: 0.5 },
        { eventId: "ev-2", title: "금융 이슈", leadFact: f, channel: "economy_finance", decisionImpact: 0.8, regionAudienceFit: 0.8, expectationGap: 0.7, freshness: 0.8, evidenceQuality: 0.9, novelty: 0.7, visualValue: 0.6 },
      ],
      { targetCount: 2 },
    );
    expect(sel.selected.map((s) => s.title)).toEqual(["원문 공시 대표", "금융 이슈"]);
    expect(sel.rejected).toHaveLength(1);
  });

  it("repairs a G01~G06 BLOCK once via writeWholeEditionV115", async () => {
    const pack = makePack();
    let calls = 0;
    const result = await writeWholeEditionV115({
      cadence: "daily",
      audience: "buyer",
      region: "gbd",
      period: ["2026-12-18", "2026-12-19"],
      pack,
      llmCall: async () => {
        calls++;
        const isFirst = calls === 1;
        return {
          factTable: [],
          cards: [
            {
              id: "c1",
              eventId: "ev-bangbae",
              leadFactId: "f-lead",
              channel: "real_estate",
              memoTone: "sky",
              headline: "방배 상가 229억 통매각 유찰… 가격 간격 확인",
              kpiItems: [{ text: "기준가 229억", tone: "red", factIds: ["f-lead"] }],
              zoneA: isFirst
                ? "분양가 대비 36% 인하된 물건이 미매각되었습니다."
                : "최초 입찰 기준가 229억 원 통매각이 응찰자 없이 유찰되었습니다.",
              zoneB: "개별 호실 기준가와 함께 비교해 보시면 협상 범위를 잡기 수월합니다.",
              factIds: ["f-lead"],
            },
          ],
          cover: { title: "방배 229억 유찰… 호가 간격 확대", lead: "강남권 주요 흐름을 정리합니다." },
          briefing: ["결론부터 말씀드리면 눈높이 차이가 큽니다.", "단일 사례로 단정하기 어렵습니다.", "최신 지표로 다시 맞춰 보시기 바랍니다."],
          teaser: { title: "방배 229억 유찰… 호가 간격 확대", bullets: ["방배 상가 유찰 배경을 정리했습니다.", "협상 기준을 점검했습니다."] },
        };
      },
    });
    expect(calls).toBe(2);
    expect(result.repaired).toBe(true);
    expect(result.gateReport.status).toBe("PASS");
  });

  it("blocks raw won integers, empty KPI, duplicate card eventId, internal excuses, and missing monthly charts", () => {
    const pack = makePack();
    const c1 = makeCard({
      id: "c1",
      kpiItems: [],
      zoneA: {
        text: "회현동 2450000000원 거래는 발췌문에는 나오지 않으며 이번 호 기간 밖입니다.",
        slots: [],
        claims: [{ span: "회현동", role: "news", factIds: ["f-lead"] }],
      },
    });
    const c2 = makeCard({ id: "c2", eventId: "ev-bangbae", leadFactId: "f-lead" });
    const draft = makeDraft(pack, [c1, c2], {
      cadence: "monthly",
      cover: { title: { text: "회현동 2450000000원", slots: [], claims: [] }, lead: { text: "요약", slots: [], claims: [] } },
      charts: [],
    });
    const report = evaluateGatesG01ToG06(draft, pack);
    expect(report.findings.some((f) => f.code === "G04_MONTHLY_MISSING_CHARTS")).toBe(true);
    expect(report.findings.some((f) => f.code === "G02_RAW_WON_INTEGER")).toBe(true);
    expect(report.findings.some((f) => f.code === "G01_EMPTY_KPI_ITEMS")).toBe(true);
    expect(report.findings.some((f) => f.code === "G04_DUPLICATE_CARD_EVENT")).toBe(true);
    expect(report.findings.some((f) => f.code === "G03_INTERNAL_EXCUSE_LEAK")).toBe(true);
  });

  it("P2: normalizes Korean thousand commas and resolves raw URL publisher names", () => {
    expect(normalizeKoreanNumberCommas("약 3066억 원, 2026년 7506억 원")).toBe("약 3,066억 원, 2026년 7,506억 원");
    const pack = buildFactPackFromRows({
      id: "pack-p2",
      mode: "live",
      cutoffIso: CUTOFF,
      region: "gbd",
      newsRows: [
        { id: "1", title: "테스트", source: "https://www.newscenterkorea.com/", url: "https://news.google.com/rss/articles/abc", published_at: CUTOFF },
        { id: "2", title: "테스트2", source: "경제·업계 보도", url: "http://www.lkp.news/news/articleView.html?idxno=87204", published_at: CUTOFF },
      ],
    });
    expect(pack.sources.some((s) => s.publisher === "뉴스센터코리아")).toBe(true);
    expect(pack.sources.some((s) => s.publisher === "LKP뉴스")).toBe(true);
  });

  it("computes deterministic LTV 60% my-money impact and RTI 1.5x rent", () => {
    const impact = computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 });
    // 100억 * 0.6 = 60억; 60억 * 4.55% / 12 = 22,750,000원 (2,275만 원)
    expect(impact.per100EokMonthlyWon).toBe(22_750_000);
    expect(impact.per100EokMonthlyLabel).toBe("2,275만 원");
    expect(impact.per10EokMonthlyWon).toBe(2_275_000);
    // +0.25%p on 60억 / 12 = 1,250,000원 (125만 원)
    expect(impact.per100EokPlus25bpMonthlyDeltaLabel).toBe("125만 원");
    expect(impact.per10EokPlus25bpDeltaWon).toBe(125_000);
    // RTI 1.5x on 22,750,000 = 34,125,000 -> 3,413만 원
    expect(impact.rti15MinMonthlyRentPer100EokLabel).toBe("3,413만 원");
    expect(impact.summaryLine).toContain("LTV 60%");
    expect(impact.summaryLine).toContain("4.55%");
    expect(impact.summaryLine).toContain("월 13만 원)이 추가됩니다.");
  });

  it("tags hyper-local sub-regions and maps PPSS/한국경제 publishers", () => {
    expect(inferStandardRegionFromText("테헤란로 센터필드 리파이낸싱")).toBe("gbd");
    expect(inferStandardRegionFromText("동서울터미널 현대화 사업")).toBe("seongsu");
    expect(inferStandardRegionFromText("경복궁 서촌 한옥 상권 변화")).toBe("cbd");
    expect(inferStandardRegionFromText("판교 테크노밸리 오피스 공실")).toBe("bundang");
    expect(inferStandardRegionFromText("전국 기준금리 동결 전망")).toBeNull();

    const pack = buildFactPackFromRows({
      id: "pack-region-pub",
      mode: "live",
      cutoffIso: CUTOFF,
      region: "gbd",
      newsRows: [
        { id: "10", title: "서촌 상권 리포트", source: "https://ppss.kr/archives/1", url: "https://ppss.kr/archives/1", regions: ["all"], published_at: CUTOFF },
        { id: "11", title: "센터필드 오피스 투자", source: "https://www.hankyung.com/article/1", url: "https://www.hankyung.com/article/1", regions: ["all"], published_at: CUTOFF },
      ],
    });
    expect(pack.sources.some((s) => s.publisher === "PPSS")).toBe(true);
    expect(pack.sources.some((s) => s.publisher === "한국경제")).toBe(true);
    expect(pack.facts.some((f) => f.id === "fact-news-10" && f.region === "cbd")).toBe(true);
    expect(pack.facts.some((f) => f.id === "fact-news-11" && f.region === "gbd")).toBe(true);
  });

  it("evaluateGateG11 allows forward DART closing dates while blocking future statistical aggregates", () => {
    const pack = makePack();
    const okDraft = makeDraft(pack, [makeCard()], {
      briefing: [
        { text: "거래 기준일 2027년 3월 31일에 맞춰 잔금 일정과 전유부 사용 조건이 실사의 축으로 떠올랐습니다.", slots: [], claims: [] },
        { text: "에이스성수타워1 취득 완료일은 2027년 3월 31일로, 자금 집행 시점을 선명하게 잡았습니다.", slots: [], claims: [] },
      ],
    });
    const okReport = evaluateGateG11(okDraft, pack);
    expect(okReport.findings.filter((f) => f.code === "G11_RULE93_TAX_AND_PERIOD_HONESTY")).toEqual([]);

    const badDraft = makeDraft(pack, [makeCard()], {
      briefing: [
        { text: "강남권 2027년 3월 확정 집계 거래액은 5,000억 원으로 나타났습니다.", slots: [], claims: [] },
      ],
    });
    const badReport = evaluateGateG11(badDraft, pack);
    expect(badReport.findings.some((f) => f.code === "G11_RULE93_TAX_AND_PERIOD_HONESTY")).toBe(true);
  });
});
