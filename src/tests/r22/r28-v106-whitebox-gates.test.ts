import { describe, expect, it } from "vitest";
import {
  buildShortDeterministicAdvice,
  compressHeadlineToBudget,
  countNfcCodepoints,
} from "@/domain/magazine/r22-contracts";
import { applyVoicePresetDeterministically } from "@/domain/magazine/v10-realtime-assembler";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";

function coverViolations(headline: string) {
  return checkV9SymmetricInvariants({
    cadence: "monthly",
    audienceRole: "owner",
    toneStance: "neutral",
    preferredRegions: ["여의도·영등포"],
    headline,
    briefingBody: [
      "• 영등포구 5억 원 이상 통건물 10월 거래는 소표본 6건(전월 7건)입니다.",
      "• 10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%)입니다.",
      "• 3분기 영등포역 중대형 상가 공실률은 17.45%로 당산역보다 높습니다.",
    ].join("\n"),
    unitIssues: [
      {
        id: "chk-0",
        title: "영등포구 당산·영등포역 중대형 상가 공실",
        brief:
          "한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다. 유지비와 임대 조건 조정 폭을 따져 보시길 권합니다.",
        channel: "commercial_trend",
        memoTone: "mint",
      },
    ],
    groundingContext:
      "사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다.",
  } as never).filter(
    (v) => v.slotId === "headline" && v.invariantId === "INV-16" && v.severity === "S0" && /꼬리/.test(v.message),
  );
}

describe("CREDEAL v10.6 / R2.8: Round 6 프론티어 위원회 지적 폐쇄", () => {
  it("의미 없는 표지 꼬리('%의 운영 기준'·'권역 격차'·'서울과 격차')를 INV-16 S0로 차단한다", () => {
    expect(coverViolations("당산역 중대형 상가 공실 7.92%의 운영 기준").length).toBeGreaterThan(0);
    expect(coverViolations("청담 중대형 상가 공실 26.40%, 권역 격차").length).toBeGreaterThan(0);
    expect(coverViolations("성수 중대형 상가 공실 4.37%, 서울과 격차").length).toBeGreaterThan(0);
    expect(coverViolations("잠실·송파 중대형 상가 공실 16.05%, 방어").length).toBeGreaterThan(0);
    expect(coverViolations("청담 중대형 상가 공실 26.40%의 부담").length).toBeGreaterThan(0);
    expect(coverViolations("여의도 오피스 공실 1.19%, 서울 평균 하회")).toHaveLength(0);
  });

  it("단일 수치 격차 꼬리는 '집계'가 아니라 방향이 있는 판단어로 완결한다", () => {
    const high = compressHeadlineToBudget("잠실·송파 중대형 상가 공실 16.05%와 격차", 26);
    expect(high).toMatch(/16\.05% 고공실$/);
    expect(high).not.toMatch(/집계$/);
    const low = compressHeadlineToBudget("압구정 중대형 상가 공실 4.87%와 격차", 26);
    expect(low).toMatch(/4\.87% 양호$/);
    expect(countNfcCodepoints(high)).toBeLessThanOrEqual(26);
  });

  it("폴백 자문에 '세원' 같은 과세당국식 용어가 없고 150종 모두 32자 이내(63자 사실문 + 1 + 32 = 96)다", () => {
    const channels = ["real_estate", "commercial_trend", "economy_finance", "tax_wealth", "culture_lifestyle"];
    for (const role of ["buyer", "owner"] as const) {
      for (const stance of ["positive", "neutral", "negative"] as const) {
        for (const ch of channels) {
          for (let i = 0; i < 5; i += 1) {
            const advice = buildShortDeterministicAdvice(role, ch, i, stance);
            expect(advice).not.toMatch(/세원/);
            expect(countNfcCodepoints(advice)).toBeLessThanOrEqual(32);
          }
        }
      }
    }
  });

  it("목소리 어미 은행이 과세 근거를 '조율'하라는 권유로 바꾸지 않는다", () => {
    for (let idx = 0; idx < 5; idx += 1) {
      const out = applyVoicePresetDeterministically(
        "보유 빌딩 승계 분할과 감정평가 기준을 살피실 때입니다.",
        "calm_advisor",
        idx,
        new Set(["E2"]),
        "positive",
      );
      expect(out).not.toMatch(/조율해 두시면/);
    }
  });
});
