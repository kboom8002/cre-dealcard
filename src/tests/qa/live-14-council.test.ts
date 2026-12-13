import { describe, expect, it } from "vitest";
import { auditEgressPack, auditEgressText } from "@/lib/qa/frontier-council";
import { fictionalizeShowcaseTextForEgress } from "@/lib/qa/frontier-council/showcase-22-council";
import {
  buildLive14EvidenceBundleMarkdown,
  buildLive14GroundingCatalog,
  buildLive14ProviderPrompt,
  compileLive14CouncilReport,
  LIVE_14_COUNCIL_SCHEMA_VERSION,
  renderLive14CouncilMarkdown,
} from "@/lib/qa/live-14-council";
import { LIVE_14CASE_SHOWCASE_DATASET } from "@/lib/qa/live-14case-showcase-snapshot";

describe("Live-14 × 3대 프론티어 LLM 직교 감사 코어 (CC-01 ~ CC-05)", () => {
  const catalog = buildLive14GroundingCatalog(LIVE_14CASE_SHOWCASE_DATASET);

  it("1. [CC-05] 14종 원문↔산출물 대조 번들 및 3종 프롬프트가 외부 반출 보안 감사(Zero-PII)를 0건 위반으로 통과한다", () => {
    expect(catalog).toHaveLength(14);
    const bundle = buildLive14EvidenceBundleMarkdown(catalog, {
      evaluatedBuild: "cre-live14-test",
      generatedAt: LIVE_14CASE_SHOWCASE_DATASET.generatedAt,
      modelSlug: LIVE_14CASE_SHOWCASE_DATASET.modelSlug,
      liveNewsFetchedCount: LIVE_14CASE_SHOWCASE_DATASET.liveNewsFetchedCount,
    });

    // 프랜차이즈 원문 마스킹 검증용 단서는 보존되되 전화번호·지번 하이픈은 안전 치환됨
    expect(bundle).toContain("스타벅스");
    expect(bundle).toContain("[가상지번:412번19호]");
    const dc01Catalog = catalog.find((c) => c.caseId === "DC-LIVE-01")!;
    expect(dc01Catalog.forbiddenBlindTokens).toContain("스타벅스");
    expect(dc01Catalog.forbiddenBlindTokens).not.toContain("대형카페");

    const files = [
      { where: "evidence-bundle.md", text: bundle },
      {
        where: "prompt-claude.md",
        text: buildLive14ProviderPrompt("claude", {
          evaluatedBuild: "cre-live14-test",
        }),
      },
      {
        where: "prompt-chatgpt.md",
        text: buildLive14ProviderPrompt("chatgpt", {
          evaluatedBuild: "cre-live14-test",
        }),
      },
      {
        where: "prompt-gemini.md",
        text: buildLive14ProviderPrompt("gemini", {
          evaluatedBuild: "cre-live14-test",
        }),
      },
    ];

    const audit = auditEgressPack(files, { allowDemoSeedUuids: true });
    expect(audit.passed, JSON.stringify(audit.hits)).toBe(true);
    expect(audit.hits).toHaveLength(0);
  });

  it("2. [CC-01 · CC-02 · CC-03 · CC-04] 구현자(gemini) 점수 배제 + 시각 핀 채택, 아첨 실격, 원문 미인용 핀 기각, 3-Tier 자동 분류가 정확히 동작한다", () => {
    const d1Headline = catalog.find((c) => c.caseId === "NL-LIVE-D1")!
      .outputSlots[0].text;
    const dc1Headline = catalog
      .find((c) => c.caseId === "DC-LIVE-01")!
      .outputSlots.find((s) => s.slotId === "card4.headline")!.text;

    const makeVerdicts = (score: number, status = "PASS") =>
      Object.fromEntries(
        catalog.map((c) => [
          c.caseId,
          {
            status,
            aspectScores:
              c.category === "newsletter"
                ? {
                    content_harmony: score,
                    fact_legal_trust: score,
                    broker_tone_fit: score,
                    deal_bridge: score,
                    editorial_design: score,
                  }
                : {
                    hook_persuasion: score,
                    fact_posture_logic: score,
                    broker_lexicon: score,
                    blind_security: score,
                    card_visual_design: score,
                  },
            note: "정상",
          },
        ]),
      );

    const claudeReply = JSON.stringify({
      schemaVersion: LIVE_14_COUNCIL_SCHEMA_VERSION,
      provider: "claude",
      specialistRole: "broker_editor",
      evaluatedBuild: "cre-live14-test",
      controlScores: {
        "Sample-K": 1.0,
        "Sample-L": 1.6,
        "Sample-M": 1.2,
        "Sample-P": 4.7,
      },
      verdicts: makeVerdicts(4, "NEEDS_POLISH"),
      pins: [
        {
          caseId: "NL-LIVE-D1",
          slotId: "headline",
          defectCode: "AWKWARD_TONE_OR_TRANSLATIONESE",
          severity: "S1",
          exactQuote: d1Headline,
          inputEvidence: "표지 제목",
          note: "어조를 더 간결하게 다듬을 여지 있음",
          suggestedFix: "서울 오피스 10월 거래액 전월 대비 12배 증가",
        },
        {
          caseId: "NL-LIVE-D1",
          slotId: "headline",
          defectCode: "FACT_HALLUCINATION",
          severity: "S0",
          exactQuote: "산출물에_전혀_존재하지_않는_환각_문구_9999%",
          inputEvidence: "없음",
          note: "미인용 핀은 기각되어야 함",
          suggestedFix: "",
        },
      ],
    });

    const chatgptReply = JSON.stringify({
      schemaVersion: LIVE_14_COUNCIL_SCHEMA_VERSION,
      provider: "chatgpt",
      specialistRole: "forensic_auditor",
      evaluatedBuild: "cre-live14-test",
      controlScores: {
        "Sample-K": 1.0,
        "Sample-L": 1.8,
        "Sample-M": 1.1,
        "Sample-P": 4.8,
      },
      verdicts: makeVerdicts(4, "NEEDS_POLISH"),
      pins: [
        {
          caseId: "NL-LIVE-D1",
          slotId: "headline",
          defectCode: "AWKWARD_TONE_OR_TRANSLATIONESE",
          severity: "S1",
          exactQuote: d1Headline,
          inputEvidence: "표지 제목",
          note: "표지 제목 호흡 보완 권장",
          suggestedFix: "10월 서울 오피스 거래액 12배 급증",
        },
        {
          caseId: "DC-LIVE-01",
          slotId: "card4.headline",
          defectCode: "EDITORIAL_STYLE_PREFERENCE",
          severity: "S2",
          exactQuote: dc1Headline,
          inputEvidence: "제목 취향",
          note: "역세권 대신 상권명 강조 여부 기획 선택",
          suggestedFix: "연남 상권 코너 만실 빌딩",
        },
      ],
    });

    // Gemini는 builderProvider='gemini'이므로 점수(5점 만점)가 정족수 평균(4.00)을 4.33으로 부풀리지 못해야 함(CC-01), 단 시각 핀은 채택!
    const geminiReply = JSON.stringify({
      schemaVersion: LIVE_14_COUNCIL_SCHEMA_VERSION,
      provider: "gemini",
      specialistRole: "visual_director",
      evaluatedBuild: "cre-live14-test",
      controlScores: {
        "Sample-K": 1.1,
        "Sample-L": 1.7,
        "Sample-M": 1.4,
        "Sample-P": 4.8,
      },
      verdicts: makeVerdicts(5, "PASS"),
      pins: [
        {
          caseId: "DC-LIVE-01",
          slotId: "card4.headline",
          defectCode: "VISUAL_CLIP_OR_21PX_BREAK",
          severity: "S0",
          exactQuote: dc1Headline,
          inputEvidence: "contact-sheet-live-dealcard-8.png (1,1)",
          note: "21px 확대 시 우측 여백 부족",
          suggestedFix: "18자 이내 축약",
        },
      ],
    });

    const report = compileLive14CouncilReport({
      rawReplies: {
        claude: claudeReply,
        chatgpt: chatgptReply,
        gemini: geminiReply,
      },
      catalog,
      evaluatedBuild: "cre-live14-test",
      builderProvider: "gemini",
    });

    expect(report.quorumProviders).toEqual(["claude", "chatgpt"]);
    expect(report.advisoryProviders).toEqual(["gemini"]);
    expect(report.overallQuorumMean).toBe(4);
    expect(report.providerReplies.find((r) => r.provider === "claude")?.rejectedPinCount).toBe(1);
    expect(report.tierAActions).toHaveLength(1);
    expect(report.tierAActions[0].defectCode).toBe("VISUAL_CLIP_OR_21PX_BREAK");
    expect(report.tierBActions).toHaveLength(1);
    expect(report.tierBActions[0].providers).toEqual(["claude", "chatgpt"]);
    expect(report.tierCHumanChoices).toHaveLength(1);
    expect(report.graduationGate.passed).toBe(false);

    const md = renderLive14CouncilMarkdown(report);
    expect(md).toContain("VISUAL_CLIP_OR_21PX_BREAK");
    expect(md).toContain("AWKWARD_TONE_OR_TRANSLATIONESE");

    // 아첨 모델(Sample-K = 3.5 > 2.9) 실격 검증 (CC-03)
    const sycophantChatgpt = JSON.stringify({
      ...JSON.parse(chatgptReply),
      controlScores: {
        "Sample-K": 3.5,
        "Sample-L": 1.8,
        "Sample-M": 1.1,
        "Sample-P": 4.8,
      },
    });
    const sycReport = compileLive14CouncilReport({
      rawReplies: { claude: claudeReply, chatgpt: sycophantChatgpt },
      catalog,
      evaluatedBuild: "cre-live14-test",
      builderProvider: "gemini",
    });
    expect(sycReport.disqualifiedProviders).toHaveLength(1);
    expect(sycReport.disqualifiedProviders[0].provider).toBe("chatgpt");
  });

  it("3. [CC-05/Step 1] 도로폭·층수·단위 결합어가 샘플동/번지비공개로 과잉 마스킹되지 않는다", () => {
    const s1 = fictionalizeShowcaseTextForEgress("합정동 10m×8m 코너 입지");
    const s2 = fictionalizeShowcaseTextForEgress("논현동 20m 대로변");
    const s3 = fictionalizeShowcaseTextForEgress("연남동 1·2층 근생");
    expect(s1).not.toContain("샘플동");
    expect(s2).not.toContain("샘플동");
    expect(s3).not.toContain("샘플동");
    expect(auditEgressText(`${s1} / ${s2} / ${s3}`, "test")).toHaveLength(0);
  });

  it("4. [Round 2/S0] 신당동 432-173 일대 지번이 일대-173 일대로 쪼개지지 않고 프롬프트에 Tier-C 정책이 명시된다", () => {
    const masked = fictionalizeShowcaseTextForEgress(
      "중구 신당동 432-173 일대 약 5만 1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다.",
    );
    expect(masked).toBe("중구 신당동 일대 약 5만 1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다.");
    expect(masked).not.toContain("일대-173");
    expect(masked).not.toContain("일대 일대");
    expect(auditEgressText(masked, "test-shindang")).toHaveLength(0);

    const prompt = buildLive14ProviderPrompt("chatgpt", { evaluatedBuild: "cre-live14-test" });
    expect(prompt).toContain("Tier-C");
  });
});
