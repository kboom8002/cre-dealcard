import { describe, expect, it } from "vitest";
import { findUnitNumberDivergence } from "@/lib/magazine/issue-reconcile";
import { computeEffectiveMonthlyRentManwon } from "@/lib/rent-roll/tsv-parser";
import { buildWholeEditionUserPromptV115 } from "@/ai/prompts/v11/whole-edition-prompt-v115";
import { runNewsletterContentSuitabilityGate } from "@/domain/magazine/quality-gate";

describe("261219 Sangdeok audit Wave 0-1 & rent-free regressions", () => {
  it("RC-06: does not false-positive on 5년 vs 2031년 or benchmark comparisons", () => {
    expect(
      findUnitNumberDivergence(
        "개정세법 5년 세수·종부세 추계",
        "국회예산정책처는 2027~2031년 세수 11조 7,427억 원 순증을 추계했습니다.",
      ),
    ).toEqual([]);

    expect(
      findUnitNumberDivergence(
        "강남업무권역 3.3㎡당 4,152만 원 최고",
        "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.",
      ),
    ).toEqual([]);

    // C11: before/after policy rate transitions must not trigger mismatch warning
    expect(
      findUnitNumberDivergence(
        "일본 정책금리 1.5%, 연 3회 인상은 37년 만",
        "인상 전 일본 정책금리 1.25%에서 1.5%로 올렸습니다.",
      ),
    ).toEqual([]);

    // Genuine mismatch must still be caught
    const real = findUnitNumberDivergence(
      "방배 상가 229억 통매각 유찰",
      "개찰 기준가는 199억 원으로 확인되었습니다.",
    );
    expect(real.length).toBeGreaterThan(0);
  });

  it("IM Rent-Free: computes deterministic effective monthly rent", () => {
    const eff = computeEffectiveMonthlyRentManwon({
      monthlyRentManwon: 380,
      leaseTermMonths: 24,
      rentFreeMonths: 2,
    });
    expect(eff).not.toBeNull();
    expect(eff?.effectiveMonthlyManwon).toBe(348.3);
    expect(eff?.annualSavingsManwon).toBe(380.4);

    expect(
      computeEffectiveMonthlyRentManwon({
        monthlyRentManwon: 380,
        leaseTermMonths: 24,
        rentFreeMonths: 0,
      }),
    ).toBeNull();
  });

  it("v11.5 customization: includes 5-level marketTemp and 3-style voicePreset without losing honorific lock", () => {
    const prompt = buildWholeEditionUserPromptV115({
      audience: "buyer",
      marketTemp: "적극 매수",
      voicePreset: "yield_focused",
      region: "gbd",
      cadence: "weekly",
      periodFrom: "2026-12-12",
      periodTo: "2026-12-19",
      factPackSummaryJson: "[]",
    });
    expect(prompt).toContain("적극 매수");
    expect(prompt).toContain("yield_focused");
    expect(prompt).toContain("근거 없는 수익률 창작 금지");
    expect(prompt).toContain("반대 근거 1줄 병기");
  });

  it("RC-01: allows v11.5 weekly 4-card edition without legacy simple(3) V-NL-COUNT block", () => {
    const mkIssue = (idx: number) => ({
      id: `c${idx}`,
      title: `테스트 이슈 ${idx}`,
      brief: `강남권 상업용 시장 동향 확인 수치 ${idx}건입니다.`,
      channel: "real_estate",
      sources: [{ publisher: "한국경제", url: "https://www.hankyung.com/article/1", title: "테스트" }],
    });
    const res = runNewsletterContentSuitabilityGate(
      {
        title: "테스트 이슈 1",
        content: {
          engineVersion: "v11.5",
          format: "simple",
          headline: "테스트 이슈 1",
          briefing: "강남권 상업용 시장 동향 확인 수치 1건입니다.",
          unitIssues: [mkIssue(1), mkIssue(2), mkIssue(3), mkIssue(4)],
        },
      },
      { cadence: "weekly" },
    );
    expect(res.hardViolations.some((v) => v.includes("V-NL-COUNT"))).toBe(false);
  });
});
