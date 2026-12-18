import { describe, expect, it } from "vitest";
import { mergePreservedDraftContent } from "@/lib/magazine/edition-save";
import {
  mapPendingDealsToBridgeInputs,
  sanitizePendingDealText,
} from "@/domain/magazine/im-to-magazine-bridge";
import { finalizeNewsletterDealCommentSSOT } from "@/domain/magazine/deal-bridge-composer";
import { buildTf8BriefingPolishPrompt } from "@/ai/prompts/magazine-taskflow";
import { resolveNewsChannel } from "@/domain/magazine/news-channels";
import {
  selectRegionAtoms,
  type V10IssueAtomRecord,
} from "@/domain/magazine/v10-ensemble-batch";

function makeAtom(overrides: Partial<V10IssueAtomRecord> = {}): V10IssueAtomRecord {
  return {
    id: overrides.id ?? "atom-1",
    cadence: overrides.cadence ?? "daily",
    periodKey: overrides.periodKey ?? "2026-12-19",
    eventClusterId: overrides.eventClusterId ?? "evt_default_1",
    channel: overrides.channel ?? "real_estate",
    regions: overrides.regions ?? ["gbd"],
    title: overrides.title ?? "강남업무권역 3.3㎡당 4,152만 원 최고",
    factLine:
      overrides.factLine ??
      "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.",
    actionVariants: overrides.actionVariants ?? {
      buyer: {
        positive: "관심 건물 단가와 권역 거래 시세 차이를 견줄 기준입니다.",
        neutral: "관심 건물의 연면적 단가가 권역 시세에 맞는지 따져야 합니다.",
        negative: "고점 단가 부담만큼 실질 임대 수익률을 엄격히 따져야 합니다.",
      },
      owner: {
        positive: "권역 최고 시세를 근거로 보유 빌딩 임대가를 가늠할 기준입니다.",
        neutral: "최근 권역 거래 단가와 보유 빌딩 시세 간격을 견줘봐야 합니다.",
        negative: "거래 단가 양극화에 맞춰 매각·보유 전략을 다시 짜야 합니다.",
      },
    },
    sources: overrides.sources ?? [
      { source: "아주경제", url: "https://www.ajunews.com/view/1", publishedAt: "2026-12-18T06:00:00Z", licenseKind: "publisher_link_only" },
    ],
    sourcePublishedAt: overrides.sourcePublishedAt ?? "2026-12-18T06:00:00Z",
    licenseKind: overrides.licenseKind ?? "publisher_link_only",
    factLineSha256: overrides.factLineSha256 ?? "hash",
    l0ViolationCount: 0,
    l0P0Count: 0,
    qualityStatus: "verified",
  };
}

describe("R35 Studio Autosave Merge, Deal Bridge Cleanup & Journalistic Cadence Selection", () => {
  it("mergePreservedDraftContent preserves server-assembled v10Meta, monthlyDashboard, dealHighlights, and ai_briefing section", () => {
    const existing = {
      v10Meta: { assembledFromEnsemble: true, cadence: "monthly" },
      monthlyDashboard: { flowSummary: "강남·서초 핵심 요약", checklistRows: [{ categoryCode: "C1" }] },
      dealHighlights: [{ id: "deal-1", title: "당산권역 · 근생빌딩" }],
      broker: { name: "이상은", slug: "demo" },
      generation: { model: "v10-master-ensemble" },
      alternativeHeadlines: ["대안 제목 1"],
      kind: "monthly",
      weekLabel: "2026-12",
      audience_role: "buyer",
      schemaVersion: 1,
      format: "simple",
      sections: [
        { id: "ai_briefing", enabled: true },
        { id: "field_note", enabled: true },
      ],
    };

    const incoming = {
      headline: "수정된 제목",
      briefing: "• 수정된 브리핑입니다.",
      sections: [
        { id: "field_note", enabled: true },
        { id: "market_data", enabled: true },
      ],
    };

    const merged = mergePreservedDraftContent(existing, incoming);
    expect(merged.headline).toBe("수정된 제목");
    expect(merged.v10Meta).toEqual(existing.v10Meta);
    expect(merged.monthlyDashboard).toEqual(existing.monthlyDashboard);
    expect(merged.dealHighlights).toEqual(existing.dealHighlights);
    expect(merged.broker).toEqual(existing.broker);
    expect(merged.generation).toEqual(existing.generation);
    expect(Array.isArray(merged.sections)).toBe(true);
    expect((merged.sections as Array<{ id: string }>)[0]?.id).toBe("ai_briefing");
  });

  it("sanitizePendingDealText & mapPendingDealsToBridgeInputs strip IM markdown, placeholders, duplicate titles, and bad region labels", () => {
    const dirtyPoint =
      "> 💡 종합 가치 제안: 당산권역 소재 [건물명 비공개] — 임대 수익 구조와 자산 가치 상승 시나리오를 분석합니다. 3대 핵심 투자 포인트 (Investment Highlights) • 원금 안전판 확보: 2·9호선 당산역 도보 5분";
    const cleaned = sanitizePendingDealText(dirtyPoint);
    expect(cleaned).not.toContain("> 💡");
    expect(cleaned).not.toContain("종합 가치 제안");
    expect(cleaned).not.toContain("[건물명 비공개]");
    expect(cleaned).not.toContain("3대 핵심 투자 포인트");
    expect(cleaned).toContain("당산권역 빌딩");

    const mapped = mapPendingDealsToBridgeInputs([
      {
        buildingId: "5f96a25d-7bde-4d25-a433-b12e4b65c4ae",
        assetType: "근생빌딩",
        blindName: "근생빌딩",
        priceBand: "115억 원",
        investmentPoint: dirtyPoint,
      },
      {
        buildingId: "ea1669cd-d9f1-4c07-8dfd-215b9612a1f9",
        assetType: "제1종근린생활시설",
        blindName: "강남구 신사동 · 제1종근린생활시설",
        priceBand: "760억 원",
        investmentPoint: "강남구 신사동 제1종근린생활시설 — 시세차익 매매 기회 (760억 원)",
      },
    ]);

    expect(mapped).toHaveLength(2);
    // Most recent item first (index 1)
    expect(mapped[0].region).toBe("강남구 신사동");
    expect(mapped[0].comment).toBe("강남구 신사동 제1종근린생활시설 — 시세차익 매매 기회 (760억 원)");
    // Dirty older item
    expect(mapped[1].region).toBe("당산권역");
    expect(mapped[1].region).not.toBe("근생빌딩");
    expect(mapped[1].title).toBe("당산권역 · 근생빌딩");
    expect(mapped[1].comment).not.toContain(">");
    expect(mapped[1].comment).not.toContain("[건물명 비공개]");

    const finalized = finalizeNewsletterDealCommentSSOT(dirtyPoint, {
      region: "당산권역",
      audienceRole: "buyer",
    });
    expect(finalized).not.toContain(">");
    expect(finalized).not.toContain("[건물명 비공개]");
  });

  it("buildTf8BriefingPolishPrompt enforces polite declarative complete sentences rather than nominal fragments", () => {
    const prompt = buildTf8BriefingPolishPrompt({
      draftText: "강남 오피스 3.3㎡당 4,152만 원 최고가 거래가 이어졌고 국고채 3년물 금리는 연 3.510%로 내렸습니다.",
      cadence: "daily",
      regionFocus: "강남·서초",
    });
    expect(prompt.systemPrompt).toContain("[Strict-3-Bullet-44-Char-Polite]");
    expect(prompt.systemPrompt).toContain("~입니다.");
    expect(prompt.systemPrompt).not.toContain("명사형('~지속', '~선호'");
  });

  it("resolveNewsChannel separates retail commercial-district articles into commercial_trend even when rawChannel is real_estate", () => {
    expect(
      resolveNewsChannel({
        channel: "real_estate",
        title: "서울 7대 상권 외국인 소비·매출 비중 분석",
        summary: "도심·강남 상권 외국인 매출 비중을 분석했다.",
      }),
    ).toBe("commercial_trend");
    expect(
      resolveNewsChannel({
        channel: "real_estate",
        title: "이마트, 계열사 부동산 1조 원대 매입",
        summary: "유통 계열사 자산 양수도를 결정했다.",
      }),
    ).toBe("real_estate");
  });

  it("selectRegionAtoms enforces press-first quotas, excludes stale 3Q R-ONE on daily, accepts 64c press leads, and deprioritizes prior-cadence clusters", () => {
    const refMs = Date.parse("2026-12-19T12:00:00+09:00");
    const longPress64 = makeAtom({
      id: "press-re-64",
      eventClusterId: "evt_press_re_64",
      channel: "real_estate",
      regions: ["gbd"],
      factLine: "올해 1~3분기 강남업무권역 오피스 평균 거래가는 평당 4,152만 원으로 서울에서 가장 높았습니다.",
      sourcePublishedAt: "2026-12-18T06:00:00Z",
    });
    const pressComm = makeAtom({
      id: "press-comm",
      eventClusterId: "evt_press_comm",
      channel: "commercial_trend",
      regions: ["gbd", "cbd"],
      title: "서울 7대 상권 매출 비중 분석",
      factLine: "CBRE코리아는 12월 15일 강남·서울 7대 상권 리테일 매출 분석을 발표했습니다.",
      sourcePublishedAt: "2026-12-18T01:00:00Z",
    });
    const pressFin = makeAtom({
      id: "press-fin",
      eventClusterId: "evt_press_fin",
      channel: "economy_finance",
      regions: ["all"],
      title: "국내 리츠 자산 10년 만에 4배",
      factLine: "국토교통부에 따르면 국내 리츠 자산규모는 9월 129조 8,152억 원으로 커졌습니다.",
      sourcePublishedAt: "2026-12-18T02:00:00Z",
    });
    const staleRone = makeAtom({
      id: "pub-rone-retail-gbd",
      eventClusterId: "pubstat:pub-rone-retail-gbd-2026 Q3",
      channel: "commercial_trend",
      regions: ["gbd"],
      title: "압구정·청담 중대형 상가 공실 격차",
      factLine: "한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.",
      sources: [{ source: "한국부동산원 R-ONE", url: null, publishedAt: "2026-10-29T11:00:00+09:00", licenseKind: "public_stat_open" }],
      sourcePublishedAt: "2026-10-29T11:00:00+09:00",
      licenseKind: "public_stat_open",
    });
    const ktbDaily = makeAtom({
      id: "pub-bok-daily-ktb3y-2026-12-18",
      eventClusterId: "pubstat:pub-bok-daily-ktb3y-2026-12-18",
      channel: "economy_finance",
      regions: ["all"],
      title: "국고채 3년물 금리 주간 하락",
      factLine: "한국은행 ECOS 기준 12월 18일 국고채 3년물은 연 3.510%로 전주 말보다 내렸습니다.",
      sources: [{ source: "한국은행 경제통계시스템(ECOS)", url: null, publishedAt: "2026-12-18T17:00:00+09:00", licenseKind: "public_stat_open" }],
      sourcePublishedAt: "2026-12-18T17:00:00+09:00",
      licenseKind: "public_stat_open",
    });
    const pressReAlt = makeAtom({
      id: "press-re-alt",
      eventClusterId: "evt_press_re_alt",
      channel: "real_estate",
      regions: ["gbd"],
      title: "논현동 20층 업무복합 수정가결",
      factLine: "서울시는 12월 10일 심의에서 논현동 20층 업무복합시설 안건을 수정가결했습니다.",
      sourcePublishedAt: "2026-12-10T06:00:00Z",
    });

    const dailyPicked = selectRegionAtoms(
      [staleRone, ktbDaily, longPress64, pressComm, pressFin],
      "gbd",
      3,
      "daily",
      "buyer",
      refMs,
    );
    expect(dailyPicked).toHaveLength(3);
    const dailyPressCount = dailyPicked.filter((a) => a.licenseKind !== "public_stat_open").length;
    expect(dailyPressCount).toBeGreaterThanOrEqual(2);
    expect(dailyPicked.some((a) => a.id === "press-re-64")).toBe(true);
    expect(dailyPicked.some((a) => a.id === "pub-rone-retail-gbd")).toBe(false);

    const weeklyPicked = selectRegionAtoms(
      [staleRone, ktbDaily, longPress64, pressReAlt, pressComm, pressFin],
      "gbd",
      4,
      "weekly",
      "buyer",
      refMs,
      new Set(["evt_press_re_64"]),
    );
    expect(weeklyPicked.some((a) => a.eventClusterId === "evt_press_re_alt")).toBe(true);
    expect(weeklyPicked.some((a) => a.eventClusterId === "evt_press_re_64")).toBe(false);
  });
});
