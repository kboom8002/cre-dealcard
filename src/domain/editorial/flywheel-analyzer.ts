/**
 * src/domain/editorial/flywheel-analyzer.ts
 *
 * Evolutionary Learning Flywheel Analyzer (Phase 3)
 * - `public.ai_revision_diffs` 원장에 축적된 비식별 (AI 초안 -> 중개인 수정본) 및 '< 80% 확인 권장' 응답을 집계해
 *   ① 확신도 루브릭 보정 매트릭스, ② 반복 삭제/교정 표현 클러스터, ③ 골든 회귀 승격 후보를 도출한다.
 * - 헌법 §8 준수: 헌법 조항이나 게이트를 자동 변경하지 않고 대표 승인용 다이제스트 리포트를 산출한다.
 */

import { CONFIDENCE_ATTENTION_THRESHOLD_PCT } from "./grounding-confidence";
import { scrubRevisionTextForFlywheel, type FlywheelSurface, type RevisionEditKind, type RevisionFeedbackTag } from "@/lib/flywheel/scrub-revision-diff";

export interface FlywheelDiffRecord {
  id?: string;
  broker_user_id: string;
  surface: FlywheelSurface;
  entity_id: string;
  slot_key: string;
  cadence_or_posture?: string | null;
  region_key?: string | null;
  confidence_pct: number;
  confidence_reasons?: readonly string[] | null;
  edit_kind: RevisionEditKind;
  feedback_tag?: RevisionFeedbackTag | null;
  before_text_scrubbed: string;
  after_text_scrubbed: string;
  char_delta: number;
  edit_distance_ratio: number;
  edit_origin: string;
  created_at?: string;
  updated_at?: string;
}

export interface ReasonCalibrationStat {
  reasonCode: string;
  totalCount: number;
  actionableCount: number;
  falseAlarmCount: number;
  falseAlarmRatePct: number;
  recommendation: "keep" | "relax_penalty" | "tighten_penalty";
}

export interface HighConfidenceBlindSpot {
  surface: FlywheelSurface;
  slotKeyPattern: string;
  editedCount: number;
  dominantEditKind: RevisionEditKind;
  sampleBeforeAfter: { before: string; after: string };
}

export interface RecurringDeletedTokenCluster {
  phrase: string;
  occurrences: number;
  surfaces: FlywheelSurface[];
  sampleBefore: string;
  sampleAfter: string;
}

export interface GoldenPromotionCandidate {
  candidateId: string;
  surface: FlywheelSurface;
  slotKey: string;
  editKind: RevisionEditKind;
  confidencePct: number;
  feedbackTag: RevisionFeedbackTag | null;
  editDistanceRatio: number;
  beforeTextScrubbed: string;
  afterTextScrubbed: string;
}

export interface FlywheelEvolutionDigest {
  generatedAtIso: string;
  totalRecords: number;
  bySurfaceCount: Record<FlywheelSurface, number>;
  byEditKindCount: Record<RevisionEditKind, number>;
  calibration: {
    thresholdPct: number;
    belowThresholdTotal: number;
    belowThresholdActionable: number;
    belowThresholdVerifiedNoEdit: number;
    belowThresholdPrecisionPct: number;
    belowThresholdFalseAlarmPct: number;
    aboveThresholdEditedBlindSpotsCount: number;
    byReasonCode: ReasonCalibrationStat[];
    highConfidenceBlindSpots: HighConfidenceBlindSpot[];
  };
  recurringDeletedPhrases: RecurringDeletedTokenCluster[];
  goldenPromotionCandidates: GoldenPromotionCandidate[];
}

function normalizeSlotPattern(slotKey: string): string {
  return slotKey.replace(/\.\d+(?=\.|$)/g, ".*");
}

const STOPWORD_TOKENS = new Set([
  "있는",
  "있습니다",
  "합니다",
  "입니다",
  "그리고",
  "또는",
  "기준",
  "경우",
  "수준",
  "관련",
]);

function extractKoreanContentBigrams(text: string): string[] {
  const words = text
    .replace(/\[(?:TEL|EMAIL|REG|LOT|REDACTED)\]/g, " ")
    .replace(/[^\p{L}\p{N}\s·%]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => Array.from(w).length >= 2 && !STOPWORD_TOKENS.has(w));
  const out: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    out.push(`${words[i]} ${words[i + 1]}`);
  }
  return out;
}

/**
 * 축적된 수정 원장 레코드 배열로부터 진화 다이제스트를 결정론 산출한다.
 */
export function analyzeFlywheelEvolution(
  records: readonly FlywheelDiffRecord[],
  nowIso = new Date().toISOString(),
): FlywheelEvolutionDigest {
  const bySurfaceCount: Record<FlywheelSurface, number> = {
    newsletter: 0,
    dealcard: 0,
    im: 0,
  };
  const byEditKindCount: Record<RevisionEditKind, number> = {
    number_fix: 0,
    headline_hook: 0,
    tone_polish: 0,
    fact_addition: 0,
    deletion: 0,
    verified_without_edit: 0,
  };

  let belowTotal = 0;
  let belowActionable = 0;
  let belowNoEdit = 0;
  let aboveEditedCount = 0;

  const reasonStatsMap = new Map<
    string,
    { total: number; actionable: number; falseAlarm: number }
  >();
  const blindSpotMap = new Map<
    string,
    {
      surface: FlywheelSurface;
      slotKeyPattern: string;
      count: number;
      kindCounts: Map<RevisionEditKind, number>;
      sample: { before: string; after: string };
    }
  >();
  const deletedPhraseMap = new Map<
    string,
    {
      entities: Set<string>;
      surfaces: Set<FlywheelSurface>;
      sampleBefore: string;
      sampleAfter: string;
    }
  >();

  for (const r of records) {
    bySurfaceCount[r.surface] = (bySurfaceCount[r.surface] ?? 0) + 1;
    byEditKindCount[r.edit_kind] = (byEditKindCount[r.edit_kind] ?? 0) + 1;

    const wasEdited = r.edit_kind !== "verified_without_edit";
    const flaggedNegativeFeedback =
      r.feedback_tag === "fact_mismatch" || r.feedback_tag === "awkward_tone";
    const isActionable = wasEdited || flaggedNegativeFeedback;

    if (r.confidence_pct < CONFIDENCE_ATTENTION_THRESHOLD_PCT) {
      belowTotal += 1;
      if (isActionable) belowActionable += 1;
      else belowNoEdit += 1;

      for (const reason of r.confidence_reasons ?? []) {
        if (!reason) continue;
        const entry = reasonStatsMap.get(reason) ?? {
          total: 0,
          actionable: 0,
          falseAlarm: 0,
        };
        entry.total += 1;
        if (isActionable) entry.actionable += 1;
        else entry.falseAlarm += 1;
        reasonStatsMap.set(reason, entry);
      }
    } else if (wasEdited && Number(r.edit_distance_ratio) >= 0.08) {
      aboveEditedCount += 1;
      const pattern = normalizeSlotPattern(r.slot_key);
      const mapKey = `${r.surface}::${pattern}`;
      const existing = blindSpotMap.get(mapKey);
      const cleanBefore = scrubRevisionTextForFlywheel(r.before_text_scrubbed);
      const cleanAfter = scrubRevisionTextForFlywheel(r.after_text_scrubbed);
      if (!existing) {
        const kc = new Map<RevisionEditKind, number>();
        kc.set(r.edit_kind, 1);
        blindSpotMap.set(mapKey, {
          surface: r.surface,
          slotKeyPattern: pattern,
          count: 1,
          kindCounts: kc,
          sample: { before: cleanBefore, after: cleanAfter },
        });
      } else {
        existing.count += 1;
        existing.kindCounts.set(
          r.edit_kind,
          (existing.kindCounts.get(r.edit_kind) ?? 0) + 1,
        );
      }
    }

    // 반복 삭제 어구(2어절 바이그램) 추출
    if (wasEdited && r.before_text_scrubbed && r.after_text_scrubbed) {
      const beforeBigrams = extractKoreanContentBigrams(r.before_text_scrubbed);
      const afterNormalized = r.after_text_scrubbed.replace(/\s+/g, " ");
      const seenInRecord = new Set<string>();
      for (const bg of beforeBigrams) {
        if (seenInRecord.has(bg)) continue;
        seenInRecord.add(bg);
        if (!afterNormalized.includes(bg)) {
          const cur = deletedPhraseMap.get(bg) ?? {
            entities: new Set<string>(),
            surfaces: new Set<FlywheelSurface>(),
            sampleBefore: scrubRevisionTextForFlywheel(r.before_text_scrubbed),
            sampleAfter: scrubRevisionTextForFlywheel(r.after_text_scrubbed),
          };
          cur.entities.add(`${r.surface}:${r.entity_id}`);
          cur.surfaces.add(r.surface);
          deletedPhraseMap.set(bg, cur);
        }
      }
    }
  }

  const precisionPct =
    belowTotal > 0 ? Math.round((belowActionable / belowTotal) * 1000) / 10 : 100;
  const falseAlarmPct =
    belowTotal > 0 ? Math.round((belowNoEdit / belowTotal) * 1000) / 10 : 0;

  const byReasonCode: ReasonCalibrationStat[] = Array.from(reasonStatsMap.entries())
    .map(([reasonCode, st]) => {
      const faRate = Math.round((st.falseAlarm / Math.max(1, st.total)) * 1000) / 10;
      const recommendation: ReasonCalibrationStat["recommendation"] =
        st.total >= 3 && faRate >= 70
          ? "relax_penalty"
          : st.total >= 3 && faRate <= 15
            ? "tighten_penalty"
            : "keep";
      return {
        reasonCode,
        totalCount: st.total,
        actionableCount: st.actionable,
        falseAlarmCount: st.falseAlarm,
        falseAlarmRatePct: faRate,
        recommendation,
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount);

  const highConfidenceBlindSpots: HighConfidenceBlindSpot[] = Array.from(
    blindSpotMap.values(),
  )
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((b) => {
      let dominant: RevisionEditKind = "tone_polish";
      let maxK = -1;
      for (const [k, cnt] of b.kindCounts.entries()) {
        if (cnt > maxK) {
          maxK = cnt;
          dominant = k;
        }
      }
      return {
        surface: b.surface,
        slotKeyPattern: b.slotKeyPattern,
        editedCount: b.count,
        dominantEditKind: dominant,
        sampleBeforeAfter: b.sample,
      };
    });

  const recurringDeletedPhrases: RecurringDeletedTokenCluster[] = Array.from(
    deletedPhraseMap.entries(),
  )
    .filter(([, v]) => v.entities.size >= 2)
    .sort((a, b) => b[1].entities.size - a[1].entities.size)
    .slice(0, 12)
    .map(([phrase, v]) => ({
      phrase,
      occurrences: v.entities.size,
      surfaces: Array.from(v.surfaces),
      sampleBefore: v.sampleBefore,
      sampleAfter: v.sampleAfter,
    }));

  const priorityScore = (r: FlywheelDiffRecord): number => {
    const kindWeight =
      r.edit_kind === "number_fix"
        ? 40
        : r.edit_kind === "headline_hook"
          ? 32
          : r.edit_kind === "fact_addition"
            ? 28
            : 20;
    const tagBonus =
      r.feedback_tag === "fact_mismatch"
        ? 25
        : r.feedback_tag === "awkward_tone"
          ? 15
          : 0;
    const originBonus = r.edit_origin === "publish" ? 15 : 5;
    return kindWeight + tagBonus + originBonus;
  };

  const goldenPromotionCandidates: GoldenPromotionCandidate[] = records
    .filter(
      (r) =>
        r.edit_kind !== "verified_without_edit" &&
        r.edit_kind !== "deletion" &&
        Number(r.edit_distance_ratio) >= 0.06 &&
        Number(r.edit_distance_ratio) <= 0.88 &&
        r.after_text_scrubbed.trim().length >= 8,
    )
    .sort((a, b) => priorityScore(b) - priorityScore(a))
    .slice(0, 15)
    .map((r, idx) => ({
      candidateId: `FLYWHEEL-GOLD-${String(idx + 1).padStart(2, "0")}`,
      surface: r.surface,
      slotKey: r.slot_key,
      editKind: r.edit_kind,
      confidencePct: r.confidence_pct,
      feedbackTag: r.feedback_tag ?? null,
      editDistanceRatio: Number(r.edit_distance_ratio),
      beforeTextScrubbed: scrubRevisionTextForFlywheel(r.before_text_scrubbed),
      afterTextScrubbed: scrubRevisionTextForFlywheel(r.after_text_scrubbed),
    }));

  return {
    generatedAtIso: nowIso,
    totalRecords: records.length,
    bySurfaceCount,
    byEditKindCount,
    calibration: {
      thresholdPct: CONFIDENCE_ATTENTION_THRESHOLD_PCT,
      belowThresholdTotal: belowTotal,
      belowThresholdActionable: belowActionable,
      belowThresholdVerifiedNoEdit: belowNoEdit,
      belowThresholdPrecisionPct: precisionPct,
      belowThresholdFalseAlarmPct: falseAlarmPct,
      aboveThresholdEditedBlindSpotsCount: aboveEditedCount,
      byReasonCode,
      highConfidenceBlindSpots,
    },
    recurringDeletedPhrases,
    goldenPromotionCandidates,
  };
}

/**
 * 대표(오너) 검토용 한국어 진화 다이제스트 마크다운 리포트를 생성한다.
 */
export function formatFlywheelDigestMarkdown(digest: FlywheelEvolutionDigest): string {
  const lines: string[] = [
    `# CREDEAL 진화 플라이휠 다이제스트 (${digest.generatedAtIso.slice(0, 10)})`,
    "",
    `- **총 수집 레코드**: ${digest.totalRecords}건 (부동산뉴스 ${digest.bySurfaceCount.newsletter} · 딜카드 ${digest.bySurfaceCount.dealcard} · 제안서 IM ${digest.bySurfaceCount.im})`,
    `- **편집 유형 분포**: 수치 정정 ${digest.byEditKindCount.number_fix} · 제목 교체 ${digest.byEditKindCount.headline_hook} · 문체 다듬기 ${digest.byEditKindCount.tone_polish} · 사실 보완 ${digest.byEditKindCount.fact_addition} · 삭제 ${digest.byEditKindCount.deletion} · <80% 무수정 확인 ${digest.byEditKindCount.verified_without_edit}`,
    "",
    `## 1. 확신도(< ${digest.calibration.thresholdPct}%) 보정 매트릭스`,
    `- \`< ${digest.calibration.thresholdPct}%\` 경고 총 ${digest.calibration.belowThresholdTotal}건 중 실질 교정·지적 **${digest.calibration.belowThresholdActionable}건** (정밀도 **${digest.calibration.belowThresholdPrecisionPct}%** / 과민 경고율 **${digest.calibration.belowThresholdFalseAlarmPct}%**)`,
    `- \`>= ${digest.calibration.thresholdPct}%\` 고확신 구간 미탐 수정 건수: **${digest.calibration.aboveThresholdEditedBlindSpotsCount}건**`,
    "",
  ];

  if (digest.calibration.byReasonCode.length > 0) {
    lines.push("| 사유 코드 | 발동 건수 | 실질 교정 | 과민 경고율 | 가중치 권고 |");
    lines.push("|:---|---:|---:|---:|:---|");
    for (const r of digest.calibration.byReasonCode) {
      lines.push(
        `| \`${r.reasonCode}\` | ${r.totalCount} | ${r.actionableCount} | ${r.falseAlarmRatePct}% | \`${r.recommendation}\` |`,
      );
    }
    lines.push("");
  }

  lines.push("## 2. 반복 삭제·교정된 AI 어구 클러스터 (편집 SSoT 후보)");
  if (digest.recurringDeletedPhrases.length === 0) {
    lines.push("- 아직 2회 이상 반복 삭제된 공통 어구 클러스터가 없습니다.");
  } else {
    for (const c of digest.recurringDeletedPhrases) {
      lines.push(
        `- **"${c.phrase}"** (${c.occurrences}건 · ${c.surfaces.join(", ")}) — 예: \`${c.sampleBefore}\` → \`${c.sampleAfter}\``,
      );
    }
  }
  lines.push("");

  lines.push("## 3. 골든 회귀 픽스처 승격 후보 (헌법 §8 대표 승인 대상)");
  if (digest.goldenPromotionCandidates.length === 0) {
    lines.push("- 승격 후보가 아직 없습니다.");
  } else {
    for (const g of digest.goldenPromotionCandidates.slice(0, 10)) {
      lines.push(
        `- **[${g.candidateId}]** \`${g.surface} :: ${g.slotKey}\` (\`${g.editKind}\`, 확신도 ${g.confidencePct}%)\n  - Before: ${g.beforeTextScrubbed}\n  - After: ${g.afterTextScrubbed}`,
      );
    }
  }
  lines.push("");

  return lines.join("\n");
}
