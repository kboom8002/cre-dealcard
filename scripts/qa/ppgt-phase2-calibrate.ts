/**
 * scripts/qa/ppgt-phase2-calibrate.ts
 *
 * Wave 2 Track 7 CLI — 실수신 UAT 관측 JSON 또는 DB 읽기 전용 텔레메트리를 읽어
 * PPGT-Loop Phase 2 베이지안 사후 보정 원장(`docs/qa/ppgt-calibration-ledger.json`)을 생성한다.
 *
 * - DB 쓰기/외부 발송 0건 (strictly read-only DB query + local JSON ledger output).
 * - 사용 예시:
 *   npx tsx --env-file=.env.local scripts/qa/ppgt-phase2-calibrate.ts --pull-db --broker gyoseok-18c8ba
 *   npx tsx scripts/qa/ppgt-phase2-calibrate.ts --input path/to/uat-observations.json
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  FIVE_SPACE_UAT_PRIOR_PERSONAS,
  mapClosedUatSurveyRowToObservations,
  runPpgtPhase2Calibration,
  type UatObservationRecord,
} from "@/domain/qa/ppgt-phase2-calibrator";

function readArg(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return null;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function pullReadOnlyDbObservations(brokerSlug: string): Promise<UatObservationRecord[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for --pull-db");
  }
  const supabase = createClient(url, key);
  const { data: bp } = await supabase
    .from("broker_profiles")
    .select("user_id, slug")
    .eq("slug", brokerSlug)
    .maybeSingle();

  const userId = bp?.user_id ? String(bp.user_id) : null;
  const brokerKeys = Array.from(new Set([brokerSlug, userId].filter((v): v is string => Boolean(v))));
  if (brokerKeys.length === 0) return [];

  const observations: UatObservationRecord[] = [];
  // Only count genuine broker self-authored/published or explicit BYOD diff events (NOT qa auto-seed drafts)
  if (userId) {
    const { data: diffEvents } = await supabase
      .from("activity_events")
      .select("id, entity_id, metadata, created_at")
      .eq("actor_id", userId)
      .eq("event_type", "qa_byod_anonymized_diff")
      .order("created_at", { ascending: false })
      .limit(50);

    for (const ev of (diffEvents ?? []) as Array<Record<string, unknown>>) {
      const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<
        string,
        unknown
      >;
      const evaluated = Array.isArray(meta.evaluatedFields) ? meta.evaluatedFields.length : 0;
      const edited = Array.isArray(meta.editedFields) ? meta.editedFields.length : 0;
      const diffRatio = evaluated > 0 ? edited / evaluated : null;
      observations.push({
        observationId: `byod-${String(ev.id ?? "")}`,
        brokerSlug,
        editionId: typeof ev.entity_id === "string" ? ev.entity_id : undefined,
        cadence: "weekly",
        editDiffRatio: diffRatio,
        sampleWeight: 1.0,
        observedAt:
          typeof ev.created_at === "string" ? ev.created_at : new Date().toISOString(),
      });
    }
  }

  const { data: analyticsRows } = await supabase
    .from("magazine_analytics")
    .select("id, edition_id, event_type, created_at")
    .in("broker_id", brokerKeys)
    .in("event_type", ["open", "read", "deal_inquiry", "reply"])
    .order("created_at", { ascending: false })
    .limit(100);

  for (const ar of (analyticsRows ?? []) as Array<Record<string, unknown>>) {
    const evType = String(ar.event_type ?? "");
    observations.push({
      observationId: `analytics-${String(ar.id ?? "")}`,
      brokerSlug,
      editionId: typeof ar.edition_id === "string" ? ar.edition_id : undefined,
      cadence: "weekly",
      opened: evType === "open" || evType === "read",
      replied: evType === "deal_inquiry" || evType === "reply",
      sampleWeight: 0.75,
      observedAt: typeof ar.created_at === "string" ? ar.created_at : new Date().toISOString(),
    });
  }

  // Closed UAT 피드백 HTML(POST /api/public/surveys, step_index=91) 결과 반영 (읽기 전용)
  const { data: surveyRows } = await supabase
    .from("poc_surveys")
    .select("id, step_index, answers, completed_at")
    .eq("step_index", 91)
    .order("completed_at", { ascending: false })
    .limit(100);

  for (const sr of (surveyRows ?? []) as Array<Record<string, unknown>>) {
    const mapped = mapClosedUatSurveyRowToObservations(sr, brokerSlug);
    for (const obs of mapped) {
      if (!obs.brokerSlug || obs.brokerSlug === brokerSlug) {
        observations.push(obs);
      }
    }
  }

  return observations;
}

async function main() {
  const inputPath = readArg("--input");
  const outPath = readArg("--out") ?? path.join(process.cwd(), "docs", "qa", "ppgt-calibration-ledger.json");
  const brokerSlug = readArg("--broker") ?? "gyoseok-18c8ba";
  const pullDb = hasFlag("--pull-db");
  const fiveSpace = hasFlag("--five-space");

  let observations: UatObservationRecord[] = [];
  if (inputPath) {
    const resolved = path.resolve(process.cwd(), inputPath);
    const raw = fs.readFileSync(resolved, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error(`Expected JSON array in ${resolved}`);
    }
    observations = parsed as UatObservationRecord[];
  } else if (pullDb) {
    observations = await pullReadOnlyDbObservations(brokerSlug);
  }

  const ledger = runPpgtPhase2Calibration({
    observations,
    brokerScope: [brokerSlug],
    ...(fiveSpace ? { priorPersonas: FIVE_SPACE_UAT_PRIOR_PERSONAS } : {}),
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");

  console.log(
    JSON.stringify(
      {
        ok: true,
        outPath,
        overallStatus: ledger.overallStatus,
        effectiveSampleSizeNEff: ledger.effectiveSampleSizeNEff,
        observationCount: ledger.observationCount,
        personas: ledger.personas.map((p) => ({
          id: p.personaId,
          status: p.status,
          muS: p.priorMeanMuS,
          muD: p.empiricalMeanMuD,
          muCal: p.calibratedMeanMuCal,
          nEff: p.effectiveSampleSizeNEff,
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error("[ppgt-phase2-calibrate] FAILED:", err);
  process.exit(1);
});
