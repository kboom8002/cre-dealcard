import { describe, expect, it } from "vitest";
import { INITIAL_IM_LIST, sumRentRollMetric } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  getRentRollRowDepositManwon,
  getRentRollRowMaintenanceManwon,
  getRentRollRowMonthlyRentManwon,
  resolveRentRollRowAmountState,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { buildWholeEditionUserPromptV115 } from "@/ai/prompts/v11/whole-edition-prompt-v115";
import { resolveAppliedEditionFields } from "@/app/(broker)/broker/magazine-editor/_lib/edition-bootstrap";
import { stripInternalTestPrefix } from "@/lib/workspace/strip-internal-test-prefix";

describe("Wave A–D regressions", () => {
  it("Wave A: bld-01 sample rent-roll sums reconcile cleanly and literal 0 without inputState stays missing", () => {
    const sample = INITIAL_IM_LIST[0];
    expect(sample?.buildingId).toBe("bld-01");
    const rows = sample?.rentRoll ?? [];
    const summary = summarizeRentRollContracts(rows);
    expect(summary.totalDepositManwon).toBe(30000);
    expect(summary.totalMonthlyRentManwon).toBe(3220);
    expect(sumRentRollMetric(rows, "depositManwon", "deposit_manwon")).toBe(30000);
    expect(sumRentRollMetric(rows, "monthlyRentManwon", "rent_manwon")).toBe(3220);

    const legacyZeroRow = {
      floor: "1F",
      status: "occupied" as const,
      depositManwon: 0,
      monthlyRentManwon: 0,
    };
    expect(resolveRentRollRowAmountState(legacyZeroRow, "deposit")).toBe("missing");
    expect(resolveRentRollRowAmountState(legacyZeroRow, "monthlyRent")).toBe("missing");
  });

  it("Wave B: blank server briefingBody auto-derives 3 bullets from unitIssues without overwriting manual edits", () => {
    const baseEd = {
      id: "ed-test-1",
      title: "테스트 호",
      issueDate: "2026-12-19",
      status: "draft" as const,
      cadence: "weekly" as const,
      unitIssues: [
        { id: "1", title: "강남역 인근 80억 원 통건물 계약 체결", brief: "요약1", topicLabel: "실거래", color: "navy" },
        { id: "2", title: "국고채 3년물 연 3.5% 초반대 안정", brief: "요약2", topicLabel: "금리", color: "blue" },
        { id: "3", title: "서울 중대형 상가 공실률 소폭 조정", brief: "요약3", topicLabel: "공실", color: "emerald" },
      ],
    };

    const derived = resolveAppliedEditionFields(
      {
        ...baseEd,
        slug: "2026-W51",
        monthlyRegion: "gbd",
        monthlyPairId: "molit_bok",
        briefingBody: "",
      },
      "test-broker",
    );
    expect(derived.briefingBody.split("\n").filter(Boolean).length).toBe(3);
    expect(derived.briefingBody).toContain("강남역 인근 80억 원 통건물 계약 체결");

    const preserved = resolveAppliedEditionFields(
      {
        ...baseEd,
        slug: "2026-W51",
        monthlyRegion: "gbd",
        monthlyPairId: "molit_bok",
        briefingBody: "• 사용자가 직접 작성한 브리핑",
      },
      "test-broker",
    );
    expect(preserved.briefingBody).toBe("• 사용자가 직접 작성한 브리핑");
  });

  it("Wave B: 적극 매수 × field_broker prompt includes anti-hype G16 guardrails", () => {
    const prompt = buildWholeEditionUserPromptV115({
      audience: "buyer",
      marketTemp: "적극 매수",
      voicePreset: "field_broker",
      region: "gbd",
      cadence: "daily",
      periodFrom: "2026-12-18",
      periodTo: "2026-12-19",
      factPackSummaryJson: "{}",
    });
    expect(prompt).toContain("반드시/지금이 적기/확정 수익/저평가 확정");
    expect(prompt).toContain("근거 없는 매수 권유·단정 표현은 쓰지 마십시오");
    expect(prompt).toContain("훈계조(‘~하셔야 합니다’)");
  });

  it("Wave D: stripInternalTestPrefix removes [GT-UAT-*] and QA tags while preserving real titles", () => {
    expect(stripInternalTestPrefix("[GT-UAT-001] 동교동 THE.PARK빌딩")).toBe("동교동 THE.PARK빌딩");
    expect(stripInternalTestPrefix("[GT-UAT-06-VERIFY] 당산동5가 블라인드")).toBe("당산동5가 블라인드");
    expect(stripInternalTestPrefix("[UAT] 서교동 코너 상가")).toBe("서교동 코너 상가");
    expect(stripInternalTestPrefix("[QA-R4] 역삼동 꼬마빌딩")).toBe("역삼동 꼬마빌딩");
    expect(stripInternalTestPrefix("압구정 로데오 근생")).toBe("압구정 로데오 근생");
  });

  it("P1-2: snake_case rent_roll row helpers read deposit_manwon / rent_manwon / mgmt_fee_manwon without falling back to 0", () => {
    const legacySnakeRow = {
      floor: "5F",
      lease_state: "임대중",
      deposit_manwon: 1000,
      rent_manwon: 165,
      mgmt_fee_manwon: 20,
    };
    expect(getRentRollRowDepositManwon(legacySnakeRow)).toBe(1000);
    expect(getRentRollRowMonthlyRentManwon(legacySnakeRow)).toBe(165);
    expect(getRentRollRowMaintenanceManwon(legacySnakeRow)).toBe(20);
  });
});
