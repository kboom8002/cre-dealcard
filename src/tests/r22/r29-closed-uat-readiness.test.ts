import { afterEach, describe, expect, it, vi } from "vitest";
import {
  countNfcCodepoints,
  evaluateNewEditionApprovalContract,
} from "@/domain/magazine/r22-contracts";
import {
  buildAlternativeComboNotice,
  rankAlternativeEnsembleCombos,
} from "@/domain/magazine/v10-alternative-combos";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import { requestAiNewsClusterIssues } from "@/app/(broker)/broker/magazine-editor/_lib/edition-helpers";

describe("CREDEAL Closed UAT 준비: 미검증 조합 정책(옵션 3) · 단위 별칭", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("같은 독자 역할의 인접 관점부터 대체 조합을 제안하고, 요청 조합·미검증 조합은 제외한다", () => {
    const alts = rankAlternativeEnsembleCombos(
      { audienceRole: "owner", toneStance: "positive" },
      [
        { audienceRole: "owner", toneStance: "negative" },
        { audienceRole: "buyer", toneStance: "positive" },
        { audienceRole: "owner", toneStance: "neutral" },
        { audienceRole: "buyer", toneStance: "negative" },
      ],
    );
    expect(alts.map((a) => `${a.audienceRole}_${a.toneStance}`)).toEqual([
      "owner_neutral",
      "owner_negative",
      "buyer_positive",
    ]);
    expect(alts[0]?.label).toBe("건물주 · 중립");
    expect(alts.every((a) => !(a.audienceRole === "owner" && a.toneStance === "positive"))).toBe(true);
  });

  it("검증된 대체 조합이 없으면 빈 목록과 '원고를 그대로 두었다'는 안내를 낸다", () => {
    const alts = rankAlternativeEnsembleCombos({ audienceRole: "buyer", toneStance: "neutral" }, []);
    expect(alts).toHaveLength(0);
    const msg = buildAlternativeComboNotice({
      regionLabel: "송파·강동",
      cadenceLabel: "일간호",
      requested: { audienceRole: "buyer", toneStance: "neutral" },
      alternatives: alts,
    });
    expect(msg).toContain("원고를 그대로 두었으니");
    expect(msg).not.toMatch(/서울 공통|지난주|직전/);
  });

  it("검증본이 없다는 응답을 받으면 미검증 실시간 생성(ai-news-cluster)으로 넘어가지 않는다", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/broker/studio/assemble-edition") {
        return new Response(
          JSON.stringify({
            ok: true,
            assembled: false,
            reason: "NO_VERIFIED_ENSEMBLE",
            alternatives: [
              { audienceRole: "owner", toneStance: "neutral", label: "건물주 · 중립", sameAudience: true },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true, unitIssues: [{ id: "llm" }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await requestAiNewsClusterIssues({
      cadence: "daily",
      preferredRegions: ["송파·강동"],
      preferredChannels: ["real_estate"],
      dealTitles: [],
      newsPool: [],
      toneStance: "positive",
      audienceRole: "owner",
    });

    expect(res.blockedReason).toBe("NO_VERIFIED_ENSEMBLE");
    expect(res.unitIssues).toHaveLength(0);
    expect(res.alternatives?.[0]?.label).toBe("건물주 · 중립");
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["/api/broker/studio/assemble-edition"]);
  });

  it("'15.9조'는 원천의 '15조 9,000억 원'과 같은 금액으로 인정하고, 근거 없는 '16.2조'는 계속 차단한다", () => {
    const run = (title: string) =>
      checkV9SymmetricInvariants({
        cadence: "daily",
        audienceRole: "owner",
        toneStance: "positive",
        preferredRegions: ["분당·판교"],
        headline: "분당역세권 중대형 상가 0.60% 저공실",
        briefingBody: "• 분당역세권 중대형 상가 공실률은 경기 평균보다 11.37%p 낮습니다.",
        unitIssues: [
          {
            id: "press-1",
            title,
            brief:
              "한국경제 보도 내년 서울·분당 오피스 예상 거래액은 15조 9,000억 원(펀드 만기 49%)입니다. 만기 매물 출회 일정에 맞춰 자산 제고안을 보실 때입니다.",
            channel: "real_estate",
            memoTone: "sky",
          },
        ],
        groundingContext:
          "내년 서울·분당 오피스의 확인 및 잠재 매물을 기준으로 추산한 예상 거래액은 15조9000억원이다. 매각 추진 배경으로는 펀드 만기(49%)가 꼽힌다.",
      } as never).filter((v) => v.invariantId === "INV-01" && /조/.test(String(v.exactQuote)));

    expect(run("내년 서울·분당 오피스 거래 15.9조 전망")).toHaveLength(0);
    expect(run("내년 서울·분당 오피스 거래 16.2조 전망").length).toBeGreaterThan(0);
  });

  it("G0 면역: 미검증 만원 금액(4,512만 원), 복합 금액 분리(1억 원, 5975만 원), 부정 호 안심형 종결을 검출한다", () => {
    const gr01 = checkV9SymmetricInvariants({
      cadence: "daily",
      audienceRole: "buyer",
      toneStance: "positive",
      preferredRegions: ["강남·서초"],
      headline: "압구정 중대형 상가 공실 4.87% 양호",
      briefingBody: "• 강남 오피스의 올해 1~3분기 거래가는 3.3㎡당 평균 4,152만 원입니다.",
      unitIssues: [
        {
          id: "c-0",
          title: "강남업무권역 3.3㎡당 4,152만 원 최고",
          brief:
            "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,512만 원(서울 3,227만 원)입니다. 관심 건물 단가를 비교해 보실 때입니다.",
          channel: "real_estate",
          memoTone: "sky",
        },
      ],
      groundingContext:
        "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.",
    } as never);
    expect(gr01.some((v) => v.invariantId === "INV-01" && v.exactQuote?.includes("4,512만"))).toBe(true);

    const gr03 = checkV9SymmetricInvariants({
      cadence: "weekly",
      audienceRole: "buyer",
      toneStance: "neutral",
      preferredRegions: ["성수·서울숲"],
      headline: "성수 중대형 상가 공실 4.37%, 대지값 부담",
      briefingBody: "• 성수 중대형 상가 공실률은 서울 평균(9.90%)의 절반 이하입니다.",
      unitIssues: [
        {
          id: "c-0",
          title: "성수동1가 상업·업무용 대지 평당가",
          brief:
            "디비리츠 집계 최근 1년 성수동1가 상업·업무용 매매가 중앙값은 대지 3.3㎡당 1억 원, 5975만 원입니다. 인근 거래와 비교하실 때입니다.",
          channel: "real_estate",
          memoTone: "sky",
        },
      ],
      groundingContext:
        "디비리츠 집계 최근 1년 성수동1가 상업·업무용 매매가 중앙값은 대지 3.3㎡당 1억 5,975만 원입니다.",
    } as never);
    expect(gr03.some((v) => v.invariantId === "INV-01" && /1억\s*원,\s*5975만/.test(String(v.exactQuote)))).toBe(true);

    const gr04 = checkV9SymmetricInvariants({
      cadence: "weekly",
      audienceRole: "owner",
      toneStance: "negative",
      preferredRegions: ["송파·강동"],
      headline: "송파 최고 33층 계획과 상가 공실 부담",
      briefingBody: "• 2026년 3분기 잠실·송파 중대형 상가 공실률은 16.05%입니다.",
      unitIssues: [
        {
          id: "c-0",
          title: "한국 상속·증여세 비중 OECD 1위",
          brief:
            "OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 지금 수준이면 충분합니다.",
          channel: "tax_wealth",
          memoTone: "peach",
        },
      ],
      groundingContext:
        "OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.",
    } as never);
    expect(gr04.some((v) => v.invariantId === "INV-10" && v.exactQuote?.includes("충분합니다"))).toBe(true);
  });

  it("G1 스냅샷 폴백(field_broker/yield_focused)에서도 이슈 해설 96자 상한과 승인 계약을 지킨다", () => {
    const ensemble = {
      id: "ens-snapshot-budget-test",
      cadence: "daily" as const,
      periodKey: "2026-12-18",
      regionKey: "gbd" as const,
      audienceRole: "buyer" as const,
      toneStance: "positive" as const,
      headline: "압구정 상가 4.87% 저공실",
      alternativeHeadlines: ["강남·서초 핵심 상권 공실 점검"],
      briefingBullets: [
        "3분기 압구정 중대형 상가 공실률은 4.87%로 집계됐습니다.",
        "국고채 3년물 금리는 연 3.51% 수준에서 등락 중입니다.",
        "핵심 입지와 금융 조건을 함께 점검해 보시길 권합니다.",
      ],
      defaultAtomIds: [],
      unitIssuesSnapshot: [
        {
          id: "snap-1",
          channel: "real_estate" as const,
          memoTone: "sky" as const,
          title: "압구정 상가 공실 서울 평균 절반",
          brief:
            "한국부동산원에 따르면 올해 3분기 압구정 중대형 상가 공실률은 4.87%를 기록했습니다. 인근 조건을 비교해 보시길 권합니다.",
        },
        {
          id: "snap-2",
          channel: "economy_finance" as const,
          memoTone: "amber" as const,
          title: "국고채 3년물 금리 동향 점검",
          brief:
            "금융투자협회에 따르면 국고채 3년물 최종호가수익률은 연 3.51%를 기록했습니다. 조달 금리를 비교해 보시길 권합니다.",
        },
        {
          id: "snap-3",
          channel: "commercial_trend" as const,
          memoTone: "mint" as const,
          title: "강남·서초 통건물 거래 흐름",
          brief:
            "국토교통부 공개자료 집계 기준 최근 45일 강남·서초 통건물 신고는 18건입니다. 매도 호가를 점검해 보시길 권합니다.",
        },
      ],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext:
        "한국부동산원 3분기 압구정 중대형 상가 공실률 4.87%, 금융투자협회 국고채 3년물 연 3.51%, 국토교통부 공개자료 최근 45일 강남·서초 5억 이상 통건물 신고 18건.",
      qualityStatus: "verified" as const,
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: "2026-12-18T00:00:00Z",
    };

    for (const voicePreset of ["field_broker", "yield_focused"] as const) {
      const assembled = assembleBrokerEditionFromEnsemble({
        ensemble,
        atomPool: [],
        preferredRegions: ["강남·서초"],
        preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
        voicePreset,
        isXlarge: true,
      });
      expect(assembled.unitIssues).toHaveLength(3);
      for (const issue of assembled.unitIssues) {
        expect(countNfcCodepoints(issue.brief)).toBeLessThanOrEqual(96);
      }
      const approval = evaluateNewEditionApprovalContract({
        cadence: "daily",
        headline: assembled.headline,
        briefingLines: assembled.briefingBody
          .split(/\r?\n/)
          .map((l) => l.replace(/^[•\s]+/, "").trim())
          .filter(Boolean),
        unitIssues: assembled.unitIssues.map((u) => ({
          id: u.id,
          channel: u.channel,
          memoTone: u.memoTone,
          title: u.title,
          brief: u.brief,
        })),
        isXlarge: true,
        expectedRegionKey: "gbd",
        actualRegionKey: "gbd",
      });
      expect(approval.readyForApproval).toBe(true);
    }
  });
});
