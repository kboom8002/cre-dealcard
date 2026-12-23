import { describe, expect, it } from "vitest";
import { isDisqualifiedDealCardStrength } from "@/ai/prompts/broker-deal-card";
import { finalizeDealCardCopyLine } from "@/lib/deal-card/ai-copy-finalize";
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import {
  POSTURE_HEADLINE_POOL,
  stripUngroundedNumbers,
} from "@/lib/deal-card/copy-limits";
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from "@/lib/deal-card/memo-pairing";

const LIVE_0TO1_MEMO =
  "서울시 마포구 서교동 395-12 외 1필지 청림빌딩 / 매매 95억 / 대지 90평 연면적 280평 / 1층 스타벅스 보증금 1억 월세 600만 렌트프리 1개월 / 2층 올리브영 보증금 5천 월세 400만 / 3층 김원장 치과의원 전세 3억5천 / 4층 공실 / 소유주 010-9999-8888 급매";

const L9_P05_MEMO =
  "강남구 학동로 318 매매 168억 임대수익형 매각 학동역 도보 3분 만실";

describe("DealCard D2 Honesty — zero hallucinated facilities/location/use", () => {
  it("never infers 근린생활시설/근생 or 우량 on unmentioned live-0to1 memo", () => {
    const parsed = parseMemoIntoCard4(LIVE_0TO1_MEMO, {
      posture: "income",
      region: "",
      use: "",
      area: "",
      priceBand: "",
      headline: "",
      points: ["", "", ""],
    });
    const facts = extractMemoStructuredFacts(LIVE_0TO1_MEMO);

    expect(parsed.use).not.toContain("근생");
    expect(parsed.use).not.toBe("근린생활시설");
    expect(facts.anchorCategory ?? "").not.toContain("우량");
    expect(facts.hasElevator).toBeUndefined();
    expect(facts.parkingCount).toBeUndefined();
    expect(facts.subwayWalkMinutes).toBeUndefined();
    expect(facts.roadContact).toBeUndefined();
  });

  it("blocks unmentioned elevator, parking, corner, walk-min and orphan quantifiers", () => {
    const ctx0to1 = "마포구 서교동 임대형 빌딩 매매 95억 대지 90평 연면적 280평 4층 공실";
    expect(
      finalizeDealCardCopyLine("승강기 보유, 주차 10대 이상", {
        isHeadline: false,
        region: "마포구 서교동",
        use: "임대형 빌딩",
        factContext: ctx0to1,
        posture: "income",
      }).line,
    ).toBe("");
    expect(
      finalizeDealCardCopyLine("역 도보 6분, 코너 가시성 우수", {
        isHeadline: false,
        region: "마포구 서교동",
        use: "임대형 빌딩",
        factContext: ctx0to1,
        posture: "income",
      }).line,
    ).toBe("");
    expect(
      finalizeDealCardCopyLine("자주식 주차 이상, 승강기 보유", {
        isHeadline: false,
        region: "강남구",
        use: "임대형 빌딩",
        factContext: L9_P05_MEMO,
        posture: "income",
      }).line,
    ).toBe("");
    expect(
      isDisqualifiedDealCardStrength("자주식 주차 이상, 승강기 보유", L9_P05_MEMO),
    ).toBe(true);
    expect(
      isDisqualifiedDealCardStrength("안정적 월세 현금흐름", ctx0to1),
    ).toBe(true);
  });

  it("strips trailing quantifier words cleanly in stripUngroundedNumbers (no orphan 이상)", () => {
    const { cleaned, stripped } = stripUngroundedNumbers(
      "자주식 주차 10대 이상",
      "학동역 도보 3분 만실",
    );
    expect(stripped).toContain("10");
    expect(cleaned).not.toMatch(/주차\s*이상/);
    expect(cleaned).not.toMatch(/이상$/);
  });

  it("keeps POSTURE_HEADLINE_POOL free of ungrounded facility/use defaults and blind-safe", () => {
    const allHeadlines = [
      ...POSTURE_HEADLINE_POOL.income,
      ...POSTURE_HEADLINE_POOL.owner_occupied,
      ...POSTURE_HEADLINE_POOL.value_add,
    ];
    for (const h of allHeadlines) {
      expect(h).not.toMatch(/근생|자주식\s*주차|전층\s*명도\s*완료|대로변|코너|정방형/);
      expect(validateBlindPoints([h]).violations, `blind violation on "${h}"`).toEqual([]);
      expect(validateBlindPoints([h]).isValid, `blind invalid on "${h}"`).toBe(true);
    }
  });
});
