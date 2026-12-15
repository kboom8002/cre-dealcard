/**
 * @file src/tests/qa/v10-ensemble-batch-and-assembler.test.ts
 * @description CRE DealCard v10 공용 마스터 앙상블 배치(Layer A/B) + 1초 실시간 조합(Layer C) 검증 스위트.
 */

import { afterEach, describe, expect, it } from "vitest";
import {
  isV10EnsembleAssembleEnabled,
  isV10EnsembleBatchEnabled,
} from "@/lib/magazine/send-flags";
import {
  normalizeV10Cadence,
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
  type V10IssueAtomRecord,
  type V10MasterEnsembleRecord,
} from "@/domain/magazine/v10-ensemble-types";
import { cleanV10Orthography } from "@/domain/magazine/v10-ensemble-batch";
import {
  applyVoicePresetDeterministically,
  assembleBrokerEditionFromEnsemble,
} from "@/domain/magazine/v10-realtime-assembler";
import { assembleEditionRequestSchema } from "@/app/api/broker/studio/assemble-edition/route";
import { calculateCost } from "@/ai/cost-tracker";
import { evaluateCreNewsworthiness } from "@/domain/magazine/newsworthiness-gate";
import { V9_ACTION_ENDINGS } from "@/ai/prompts/v9/editorial-matrix";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";

function sampleAtoms(): V10IssueAtomRecord[] {
  return [
    {
      id: "11111111-1111-4111-8111-111111111111",
      cadence: "weekly",
      periodKey: "2026-W51",
      eventClusterId: "cl-vacancy-yeouido",
      channel: "real_estate",
      memoTone: "sky",
      regions: ["ybd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원", licenseKind: "public_stat_open" }],
      claimIr: {},
      title: "여의도 오피스 공실 1.19%, 서울 최저",
      factLine:
        "한국부동산원 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 오피스 평균(5.38%)을 크게 밑돌았습니다.",
      actionVariants: {
        buyer: {
          positive: "임대 수익이 안정적인 만큼 관심 건물의 임차인별 계약 만기와 임대료부터 살펴보시길 권합니다.",
          neutral: "관심 건물의 임차인별 계약 만기와 현행 임대료 자료부터 받아 보실 때입니다.",
          negative: "층별 계약 만기와 실제 관리비 구조를 먼저 점검해 두셔야 합니다.",
        },
        owner: {
          positive: "보유 건물 임차인의 갱신 의향과 주변 임대 시세를 미리 비교해 보시길 권합니다.",
          neutral: "보유 건물의 임차인별 계약 만기와 재계약 조건을 확인해 보실 때입니다.",
          negative: "공실 변동을 대비해 임차인별 계약 만기와 재계약 조건을 먼저 점검해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0 },
      sourcePublishedAt: "2026-12-14T00:00:00Z",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      cadence: "weekly",
      periodKey: "2026-W51",
      eventClusterId: "cl-bok-rate",
      channel: "economy_finance",
      memoTone: "amber",
      regions: ["all"],
      licenseKind: "gov_notice_fact",
      sources: [{ source: "한국은행", licenseKind: "gov_notice_fact" }],
      claimIr: {},
      title: "기준금리 연 3.25% 인상, 이자 비용 변수",
      factLine:
        "한국은행은 11월 26일 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
      actionVariants: {
        buyer: {
          positive: "은행 두 곳 이상에서 대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리를 함께 확인하시면 좋겠습니다.",
          neutral: "은행 두 곳 이상의 대출 가능 금액과 담보인정비율(LTV), 금리 확정 시점을 비교하는 일이 먼저입니다.",
          negative: "자기자본 비중과 대출 가능 금액, 고정·변동 금리 조건을 보수적으로 따져 두셔야 합니다.",
        },
        owner: {
          positive: "기존 대출 만기 전 여러 은행의 대환 조건과 금리를 비교해 보시길 권합니다.",
          neutral: "보유 대출 만기와 대환 조건을 미리 확인해 두실 때입니다.",
          negative: "금리 상승기를 대비해 대환 조건과 중도상환 수수료를 먼저 점검해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0 },
      sourcePublishedAt: "2026-12-14T00:00:00Z",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      cadence: "weekly",
      periodKey: "2026-W51",
      eventClusterId: "cl-nabo-tax",
      channel: "tax_wealth",
      memoTone: "peach",
      regions: ["all"],
      licenseKind: "gov_notice_fact",
      sources: [{ source: "국회예산정책처", licenseKind: "gov_notice_fact" }],
      claimIr: {},
      title: "개정세법, 5년간 종부세 10.5조 원 증가 추계",
      factLine:
        "국회예산정책처는 개정세법 전체로 5년간 세수가 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
      actionVariants: {
        buyer: {
          positive: "주택 중심 개편이지만 관심 건물 부속 토지에도 영향이 있는지 취득 전 세무사와 확인해 보시면 좋겠습니다.",
          neutral: "부속 토지 세 부담 변화 여부를 계약 전 세무사와 확인하시는 편이 안전합니다.",
          negative: "보수적 인수 계획에 부속 토지 세 부담 변화를 세무사와 미리 확인해 두셔야 합니다.",
        },
        owner: {
          positive: "보유 건물 부속 토지의 세 부담 변화를 세무사와 미리 점검해 보시면 좋겠습니다.",
          neutral: "보유 건물 부속 토지에 영향이 있는지 세무사와 확인하시는 편이 안전합니다.",
          negative: "내년 세 부담 변동을 감안해 부속 토지 세무 점검을 먼저 해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0 },
      sourcePublishedAt: "2026-12-14T00:00:00Z",
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      cadence: "weekly",
      periodKey: "2026-W51",
      eventClusterId: "cl-seongsu-retail",
      channel: "commercial_trend",
      memoTone: "mint",
      regions: ["seongsu"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원", licenseKind: "public_stat_open" }],
      claimIr: {},
      title: "성수 공실 4.37%, 서울 상가 평균 하회",
      factLine:
        "한국부동산원 3분기 조사에서 성수 중대형 상가 공실률은 4.37%로 서울 중대형 상가 평균(9.90%)을 크게 밑돌았습니다.",
      actionVariants: {
        buyer: {
          positive: "수요가 탄탄한 권역에서도 1층 임대료와 계약 만기 구성을 직접 살펴보시면 됩니다.",
          neutral: "인근 상권에서도 골목별 공실 차이가 크니 1층 점포 현황을 직접 걸어 보시길 권합니다.",
          negative: "저공실 상권이라도 높은 매입가 대비 임대료 여력을 꼼꼼히 따져 보셔야 합니다.",
        },
        owner: {
          positive: "보유 상가의 우량 임차인 장기 유지 조건을 다듬어 두시면 좋습니다.",
          neutral: "주변 임대료 눈높이와 보유 건물 임차 구성을 비교해 보실 때입니다.",
          negative: "재계약 시 업종 경쟁력과 임차인 유지 여건을 미리 점검해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0 },
      sourcePublishedAt: "2026-12-14T00:00:00Z",
    },
  ];
}

function sampleEnsemble(overrides: Partial<V10MasterEnsembleRecord> = {}): V10MasterEnsembleRecord {
  const atoms = sampleAtoms();
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    cadence: "weekly",
    periodKey: "2026-W51",
    regionKey: "ybd",
    audienceRole: "buyer",
    toneStance: "neutral",
    headline: "여의도 공실 1.19%, 변수는 오른 금리",
    alternativeHeadlines: ["여의도 오피스 1.19%, 금리 연 3.25%"],
    briefingBullets: [
      "한국부동산원 3분기 조사에서 여의도 오피스 공실률은 1.19%였습니다.",
      "한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
      "국회예산정책처는 개정세법 5년 세수 11조 7,427억 원 순증을 추계했습니다.",
    ],
    defaultAtomIds: atoms.map((a) => a.id),
    unitIssuesSnapshot: atoms.map((a) => ({
      id: a.id,
      channel: a.channel,
      memoTone: a.memoTone,
      title: a.title,
      brief: `${a.factLine} ${a.actionVariants.buyer.neutral}`,
      sources: a.sources.map((s) => s.source),
      eventClusterId: a.eventClusterId,
    })),
    monthlyCharts: null,
    monthlyDashboard: null,
    groundingContext: atoms.map((a) => `${a.title}\n${a.factLine}`).join("\n"),
    qualityStatus: "verified",
    s0Violations: 0,
    s1Violations: 0,
    batchRunId: null,
    verifiedAt: "2026-12-15T22:30:00Z",
    ...overrides,
  };
}

describe("v10 공용 마스터 앙상블 배치 + 1초 실시간 커스터마이즈", () => {
  const prevAssembleEnv = process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED;
  const prevBatchEnv = process.env.V10_ENSEMBLE_BATCH_ENABLED;

  afterEach(() => {
    if (prevAssembleEnv === undefined) delete process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED;
    else process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED = prevAssembleEnv;
    if (prevBatchEnv === undefined) delete process.env.V10_ENSEMBLE_BATCH_ENABLED;
    else process.env.V10_ENSEMBLE_BATCH_ENABLED = prevBatchEnv;
  });

  it("권역 키·주기 키·피처 플래그가 SSOT 규격에 맞게 정규화된다", () => {
    expect(normalizeV10EnsembleRegionKey(["강남·서초"])).toBe("gbd");
    expect(normalizeV10EnsembleRegionKey(["마포·홍대·합정"])).toBe("mapo");
    expect(normalizeV10EnsembleRegionKey(["mapo_yongsan"])).toBe("mapo");
    expect(normalizeV10EnsembleRegionKey(["성수동2가"])).toBe("seongsu");
    expect(normalizeV10EnsembleRegionKey(["분당·판교"])).toBe("bundang");
    expect(normalizeV10EnsembleRegionKey([])).toBe("seoul_all");

    expect(normalizeV10Cadence("daily")).toBe("daily");
    expect(normalizeV10Cadence("monthly")).toBe("monthly");
    expect(resolvePeriodKeyForCadence("daily", new Date("2026-12-15T15:00:00Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(resolvePeriodKeyForCadence("weekly", new Date("2026-12-15T15:00:00Z"))).toMatch(/^W\d{2}-\d{4}$/);
    expect(resolvePeriodKeyForCadence("monthly", new Date("2026-12-15T15:00:00Z"))).toMatch(/^\d{4}-\d{2}$/);

    // VITEST 기본 비활성 → 명시적 '1' 시 활성, '0' 시 비활성
    delete process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED;
    expect(isV10EnsembleAssembleEnabled()).toBe(false);
    process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED = "1";
    expect(isV10EnsembleAssembleEnabled()).toBe(true);
    process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED = "0";
    expect(isV10EnsembleAssembleEnabled()).toBe(false);
    expect(isV10EnsembleBatchEnabled()).toBe(true);
    process.env.V10_ENSEMBLE_BATCH_ENABLED = "false";
    expect(isV10EnsembleBatchEnabled()).toBe(false);
  });

  it("cleanV10Orthography는 R4 LTV·OECD·세수 비문 안전망 및 명령조·호칭을 결정론적으로 교정한다", () => {
    const fixed = cleanV10Orthography(
      "OECD가 12월 14일 발표한 한국의 비율입니다. 대출 한도(LTV), LTV와 금리입니다. 개정세법 전체 5년간 세수 11조 7,427억 원 순증, 종부세 약 10.5조 원 증가를 추계했습니다. 차환 조건입니다.",
      "owner",
    );
    expect(fixed).toContain("12월 14일 보도된 OECD 통계에서 한국의");
    expect(fixed).toContain("대출 가능 금액과 담보인정비율(LTV)");
    expect(fixed).toContain("담보인정비율(LTV)과");
    expect(fixed).toContain("개정세법 전체 세수가 5년간 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.");
    expect(fixed).toContain("대환 조건");
    expect(fixed).not.toContain("대출 한도(LTV)");
    expect(fixed).not.toContain("차환");

    const honorificFixed = cleanV10Orthography("독자님은 명동 건물을 살펴보십시오.");
    expect(honorificFixed).not.toContain("독자님은");
    expect(honorificFixed).toMatch(/다\.$/);

    const suggestFixed = cleanV10Orthography("대표님은 금리를 반영해 보십시오.");
    expect(suggestFixed).not.toContain("대표님은");
    expect(suggestFixed).toMatch(/다\.$/);

    const imperativeFixed = cleanV10Orthography("건물주님은 만기를 검토하십시오.", "owner");
    expect(imperativeFixed).not.toContain("건물주님은");
    expect(imperativeFixed).toMatch(/다\.$/);

    const noDupTax = cleanV10Orthography(
      "개정세법 전체로 5년간 세수가 11조 7,427억 원 순증하고 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
    );
    expect(noDupTax).toContain("개정세법으로 5년간 세수가");
    expect(noDupTax).not.toContain("세수가 5년간 세수가");
  });

  it("일간호(daily) 조합은 culture_lifestyle 원자를 원천 배제한다", () => {
    const baseAtoms = sampleAtoms();
    const ensemble = sampleEnsemble({
      cadence: "daily",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "positive",
    });
    const cultureAtom: V10IssueAtomRecord = {
      ...baseAtoms[0],
      id: "atom-culture-1",
      cadence: "daily",
      eventClusterId: "cl-culture-1",
      channel: "culture_lifestyle",
      memoTone: "lilac",
      regions: ["gbd"],
      title: "성수 팝업 전시 개막",
      factLine: "서울 성수동 복합문화공간에서 12월 20일까지 팝업 전시가 열립니다.",
    };
    const realEstateAtom: V10IssueAtomRecord = {
      ...baseAtoms[0],
      id: "atom-re-1",
      cadence: "daily",
      eventClusterId: "cl-re-1",
      channel: "real_estate",
      memoTone: "sky",
      regions: ["gbd"],
      title: "테헤란로 공실 3%대 유지",
      factLine: "한국부동산원의 3분기 기준 테헤란로 오피스 공실률은 3.90%입니다.",
    };

    const out = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: [cultureAtom, realEstateAtom],
      preferredRegions: ["강남·서초"],
      preferredChannels: ["culture_lifestyle", "real_estate"],
      voicePreset: "balanced",
      maxIssues: 3,
    });
    expect(out.unitIssues.some((u) => u.channel === "culture_lifestyle")).toBe(false);
    expect(out.unitIssues.some((u) => u.channel === "real_estate")).toBe(true);
  });

  it("applyVoicePresetDeterministically는 3종 말투를 구분하면서 호 내 종결어미 중복을 막는다", () => {
    const atoms = sampleAtoms();
    const styles: Record<string, string[]> = {};
    for (const preset of ["calm_advisor", "field_broker", "yield_focused"] as const) {
      const used = new Set<string>();
      styles[preset] = atoms.map((a, idx) =>
        applyVoicePresetDeterministically(a.actionVariants.buyer.neutral, preset, idx, used),
      );
      const endingIds = styles[preset].map(
        (line) => V9_ACTION_ENDINGS.find((e) => e.detectRe.test(line))?.id ?? line.slice(-6),
      );
      expect(new Set(endingIds).size).toBe(styles[preset].length);
    }
    expect(styles.calm_advisor[0]).not.toBe(styles.field_broker[0]);
    expect(styles.field_broker[0]).not.toBe(styles.yield_focused[0]);
  });

  it("assembleBrokerEditionFromEnsemble는 LLM 0회 · <100ms로 개인화 조합하고 S0=0 및 호가매물/앵커를 보장한다", () => {
    const atoms = sampleAtoms();
    const ens = sampleEnsemble({
      audienceRole: "owner",
      toneStance: "negative",
      headline: "여의도 공실 1.19%, 금리 부담 주의",
      briefingBullets: [
        "한국부동산원 3분기 조사에서 여의도 오피스 공실률은 1.19%였습니다.",
        "한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
        "국회예산정책처는 개정세법 전체로 5년 세수 11조 7,427억 원 순증을 추계했습니다.",
      ],
    });

    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble: ens,
      atomPool: atoms,
      preferredRegions: ["성수·왕십리", "여의도·영등포·당산"],
      preferredChannels: ["commercial_trend", "real_estate", "economy_finance", "tax_wealth"],
      voicePreset: "yield_focused",
      deals: [
        {
          id: "DC-GEN2-04",
          title: "서울숲권 코너 신축부지",
          region: "서울숲권",
          isDevSite: true,
          sourceContext: "준공업지역 용적률 400% 명도 협의 완료 매가 168억",
        },
      ],
    });

    expect(assembled.meta.assembledFromEnsemble).toBe(true);
    expect(assembled.meta.llmCalls).toBe(0);
    expect(assembled.meta.latencyMs).toBeLessThan(100);
    const s0List = checkV9SymmetricInvariants({
      cadence: "weekly",
      audienceRole: ens.audienceRole,
      toneStance: ens.toneStance,
      isXlarge: false,
      preferredRegions: ["성수·왕십리", "여의도·영등포·당산"],
      headline: assembled.headline,
      briefingBody: assembled.briefingBody,
      unitIssues: assembled.unitIssues,
      groundingContext: `${ens.groundingContext}\n${assembled.unitIssues.map((u) => u.brief).join("\n")}`,
    }).filter((v) => v.severity === "S0");
    expect(s0List).toEqual([]);
    expect(assembled.meta.s0Violations).toBe(0);
    // 표지 앵커(여의도 1.19%)는 채널 우선순위와 무관하게 본문에 유지되어야 함
    expect(assembled.unitIssues.some((u) => u.brief.includes("1.19%"))).toBe(true);
    // 채널 비중복
    expect(new Set(assembled.unitIssues.map((u) => u.channel)).size).toBe(
      assembled.unitIssues.length,
    );
    // M2 호가 매물 오표기 차단 보존
    expect(assembled.dealComments["DC-GEN2-04"]).toContain("매물로 나와 있습니다(호가 기준)");
    expect(assembled.dealComments["DC-GEN2-04"]).not.toContain("매각 사례");

    // 0건 매물 마감 시 dealComments 빈 객체
    const noDealAssembled = assembleBrokerEditionFromEnsemble({
      ensemble: ens,
      atomPool: atoms,
      deals: [],
    });
    expect(Object.keys(noDealAssembled.dealComments)).toHaveLength(0);
  });

  it("assembleEditionRequestSchema는 유효한 1초 조립 페이로드만 허용한다", () => {
    const okParsed = assembleEditionRequestSchema.safeParse({
      cadence: "weekly",
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate", "economy_finance", "tax_wealth"],
      audienceRole: "buyer",
      toneStance: "positive",
      voicePreset: "field_broker",
      deals: [{ id: "d1", title: "테헤란로 빌딩", region: "강남구 역삼동" }],
    });
    expect(okParsed.success).toBe(true);

    const badParsed = assembleEditionRequestSchema.safeParse({
      cadence: "yearly",
    });
    expect(badParsed.success).toBe(false);
  });

  it("evaluateCreNewsworthiness는 강원 영동·서울기술이야기·누구나 클래식·휴먼타운 2.0 저가치 기사를 차단한다", () => {
    const noiseSamples = [
      {
        title: "강원 영동 실물경제 동향 발표",
        summary: "한국은행 강원본부는 2026년 10월 영동지역 실물경제 동향을 발표했습니다.",
        channel: "economy_finance" as const,
      },
      {
        title: "서울 재개발·보행환경 개선 소식",
        summary: "서울시는 2026년 12월호 서울기술이야기에 재개발 소식을 담았습니다.",
        channel: "real_estate" as const,
      },
      {
        title: "누구나 클래식 행복동행석 신청",
        summary: "세종문화회관은 2027년 1월 대극장에서 누구나 클래식 공연을 진행합니다.",
        channel: "culture_lifestyle" as const,
      },
      {
        title: "망우동 특별건축구역 지정",
        summary: "서울시는 망우동 일대를 휴먼타운 2.0 특별건축구역으로 지정했습니다.",
        channel: "real_estate" as const,
      },
    ];
    for (const sample of noiseSamples) {
      const res = evaluateCreNewsworthiness(sample, { cadence: "monthly" });
      expect(res.passed).toBe(false);
    }
  });

  it("cleanV10Orthography는 지명 접두사·설명체 어미·가정 수익률을 교정하고 cost-tracker는 gpt-6-luna 단가를 계산한다", () => {
    expect(cleanV10Orthography("명동 관심 건물의 임대 조건을 참고합니다.", "buyer")).toBe(
      "관심 건물의 임대 조건을 참고해 보시길 권합니다.",
    );
    expect(cleanV10Orthography("수서 보유 건물의 매각 시점을 비교합니다.", "owner")).toBe(
      "보유 건물의 매각 시점을 비교해 보실 때입니다.",
    );
    expect(cleanV10Orthography("성수 오피스 가정 수익률 웃도는 금리")).toBe(
      "성수 오피스 당사 예시 수익률 웃도는 금리",
    );
    expect(calculateCost("gpt-6-luna", 800_000, 200_000)).toBeCloseTo(1.6, 6);
  });
});
