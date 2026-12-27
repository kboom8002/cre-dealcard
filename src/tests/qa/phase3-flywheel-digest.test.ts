import { describe, expect, it } from "vitest";
import {
  analyzeFlywheelEvolution,
  formatFlywheelDigestMarkdown,
  type FlywheelDiffRecord,
} from "@/domain/editorial/flywheel-analyzer";

describe("Phase 3 — Evolutionary Flywheel Digest & Calibration Matrix", () => {
  it("V-P3-01: computes < 80% precision/false-alarm calibration, high-confidence blind spots, recurring deleted phrases, and golden candidates", () => {
    const sampleRecords: FlywheelDiffRecord[] = [
      // 1) < 80% rumor card that broker actually fixed (actionable true positive)
      {
        broker_user_id: "u1",
        surface: "newsletter",
        entity_id: "ed-1",
        slot_key: "card.0.body",
        confidence_pct: 74,
        confidence_reasons: ["single_source_hedged_claim"],
        edit_kind: "number_fix",
        feedback_tag: "fact_mismatch",
        before_text_scrubbed: "매각가는 약 1,100억 원 수준으로 알려졌다. 기대감이 커지고 있습니다.",
        after_text_scrubbed: "공시에 따르면 매각가는 1,250억 원으로 확정됐다.",
        char_delta: -6,
        edit_distance_ratio: 0.42,
        edit_origin: "publish",
      },
      // 2) Another record deleting the same cliché bigram "기대감이 커지고"
      {
        broker_user_id: "u2",
        surface: "newsletter",
        entity_id: "ed-2",
        slot_key: "card.1.body",
        confidence_pct: 76,
        confidence_reasons: ["short_snippet_source"],
        edit_kind: "tone_polish",
        feedback_tag: "awkward_tone",
        before_text_scrubbed: "역세권 규제 완화로 기대감이 커지고 있습니다.",
        after_text_scrubbed: "역세권 용적률 상향 심의가 통과됐습니다.",
        char_delta: -3,
        edit_distance_ratio: 0.51,
        edit_origin: "inline_preview",
      },
      // 3) Three false-alarm < 80% region_fallback_supplement records verified without edit -> recommends relax_penalty
      ...[1, 2, 3].map(
        (n): FlywheelDiffRecord => ({
          broker_user_id: `u${n}`,
          surface: "newsletter",
          entity_id: `ed-fa-${n}`,
          slot_key: "card.2.body",
          confidence_pct: 78,
          confidence_reasons: ["region_fallback_supplement"],
          edit_kind: "verified_without_edit",
          feedback_tag: "good_as_is",
          before_text_scrubbed: "한국은행 기준금리가 연 2.75%로 동결됐습니다.",
          after_text_scrubbed: "한국은행 기준금리가 연 2.75%로 동결됐습니다.",
          char_delta: 0,
          edit_distance_ratio: 0,
          edit_origin: "publish",
        }),
      ),
      // 4) >= 80% high-confidence blind spot (IM highlight edited heavily)
      {
        broker_user_id: "u1",
        surface: "im",
        entity_id: "im-1",
        slot_key: "im.highlight.0.body",
        confidence_pct: 92,
        confidence_reasons: [],
        edit_kind: "tone_polish",
        feedback_tag: null,
        before_text_scrubbed: "잔금일부터 임대수익 전액 수령이 가능합니다.",
        after_text_scrubbed: "2층 렌트프리 1개월 조건을 반영해 초기 현금흐름을 산정했습니다.",
        char_delta: 13,
        edit_distance_ratio: 0.68,
        edit_origin: "publish",
      },
    ];

    const digest = analyzeFlywheelEvolution(sampleRecords, "2026-12-27T11:00:00.000Z");

    expect(digest.totalRecords).toBe(6);
    expect(digest.calibration.belowThresholdTotal).toBe(5);
    expect(digest.calibration.belowThresholdActionable).toBe(2);
    expect(digest.calibration.belowThresholdVerifiedNoEdit).toBe(3);
    expect(digest.calibration.belowThresholdPrecisionPct).toBe(40);
    expect(digest.calibration.aboveThresholdEditedBlindSpotsCount).toBe(1);

    const regionStat = digest.calibration.byReasonCode.find(
      (r) => r.reasonCode === "region_fallback_supplement",
    );
    expect(regionStat?.recommendation).toBe("relax_penalty");

    expect(digest.calibration.highConfidenceBlindSpots[0]?.slotKeyPattern).toBe(
      "im.highlight.*.body",
    );
    expect(
      digest.recurringDeletedPhrases.some((c) => c.phrase.includes("기대감이")),
    ).toBe(true);
    expect(digest.goldenPromotionCandidates.length).toBeGreaterThanOrEqual(3);

    const md = formatFlywheelDigestMarkdown(digest);
    expect(md).toContain("확신도(< 80%) 보정 매트릭스");
    expect(md).toContain("FLYWHEEL-GOLD-01");
  });
});
