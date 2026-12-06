/**
 * @file src/app/api/public/qa-council/route.ts
 * @description RBAC-Gated API for the 3-Frontier LLM Council Co-Evolution Board (`/qa-council`).
 *   - Enforces `resolveQaKeyFromRequest` directly (since `src/proxy.ts` passes `/api/*` through).
 *   - Role Matrix:
 *       * Unauthenticated (when gate enforced): `404 Not Found` (`X-Robots-Tag: noindex, nofollow`)
 *       * `broker` (`QA_BROKER_ACCESS_KEY`): `GET ?mode=status` allowed; `prompts`, `loop_preview`,
 *         `calibration_preview`, `commit_verdict` -> `403 FORBIDDEN_COUNCIL_ROLE`
 *       * `tester` (`QA_TESTER_ACCESS_KEY`): `prompts`, `loop_preview`, `calibration_preview` allowed;
 *         `commit_verdict` -> `403 FORBIDDEN_COUNCIL_MASTER_ONLY`
 *       * `master` (`QA_ACCESS_KEY`): full access; `commit_verdict` requires `rationaleNote >= 4 chars`
 *         and ALWAYS re-compiles server-side (`compileCouncilConsensus`, ignoring any client-supplied `report`).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { isRealProductionRuntime } from "@/lib/env";
import { getClientIp } from "@/lib/magazine/public-guard";
import {
  getMemoryEvolutionEvents,
  pushMemoryEvolutionEvent,
} from "@/lib/qa/evolution-event-store";
import {
  COUNCIL_WEIGHTS_SHA256,
  DEFAULT_COUNCIL_GROUNDING_CATALOG,
  FRONTIER_COUNCIL_WEIGHTS,
  FRONTIER_PROVIDERS,
  buildCouncilCriticPrompt,
  buildCouncilImmunityStub,
  buildCouncilTruthSet,
  compileCouncilConsensus,
  evaluateCouncilAgainstHumanTruth,
  updateCouncilWeightsBounded,
  type CompactCouncilVerdict,
  type FrontierCouncilReport,
  type FrontierProvider,
} from "@/lib/qa/frontier-council";
import { P_SCORE_CONFIG_SHA256, P_SCORE_SSOT } from "@/lib/qa/p-score-ssot";
import type { QaFlywheelActivityEvent } from "@/lib/qa/redpen-flywheel-analyzer";
import {
  buildBuiltInEvolutionSeedEvents,
  renderEvolutionBriefMarkdown,
  scrubTelemetryString,
  synthesizeSelfEvolvingLoopReport,
} from "@/lib/qa/self-evolving-loop";
import { checkRateLimit } from "@/lib/rate-limiter";
import {
  getConfiguredQaSecrets,
  isPublicQaFlagEnabled,
  resolveQaKeyFromRequest,
  type QaKeyRole,
} from "@/lib/security/qa-gate";
import { createServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SINGLE_REPLY_CHARS = 200_000;

function isCouncilGateEnforced(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.CRE_ENFORCE_QA_GATE === "1" ||
    isPublicQaFlagEnabled()
  );
}

function createDenied404(): NextResponse {
  return NextResponse.json(
    { ok: false, error: "Not Found" },
    { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } },
  );
}

function createForbidden403(code: string, error: string): NextResponse {
  return NextResponse.json(
    { ok: false, code, error },
    { status: 403, headers: { "X-Robots-Tag": "noindex, nofollow" } },
  );
}

function tryCreateServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (!url || url.includes("mock.supabase.co") || url.includes("offline-")) {
    return null;
  }
  try {
    return createServiceClient();
  } catch {
    return null;
  }
}

function loadCommittedCouncilSnapshot(): FrontierCouncilReport | null {
  try {
    const snapPath = path.join(
      process.cwd(),
      "credeal",
      "ssot",
      "council",
      "council-latest.v1.json",
    );
    if (!fs.existsSync(snapPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(snapPath, "utf8")) as FrontierCouncilReport;
    return parsed?.schemaVersion === "cre-council-report/1.0" ? parsed : null;
  } catch {
    return null;
  }
}

async function loadMergedEvolutionEvents(): Promise<QaFlywheelActivityEvent[]> {
  const supabase = tryCreateServiceSupabase();
  const dbEvents: QaFlywheelActivityEvent[] = [];
  if (supabase) {
    try {
      const { data: rows } = await supabase
        .from("activity_events")
        .select("id, event_type, entity_type, actor_id, actor_role, created_at, metadata")
        .in("event_type", [
          "qa_zero_hint_telemetry",
          "qa_pin_created",
          "qa_byod_anonymized_diff",
          "qa_hitl_arbiter_decision",
          "qa_tier2_governance_audit",
          "qa_council_verdict",
          "client_error_reported",
          "system_error",
          "im_upserted",
        ])
        .order("created_at", { ascending: false })
        .limit(500);
      if (Array.isArray(rows)) {
        for (const r of [...rows].reverse()) {
          if (r && typeof r.event_type === "string") {
            dbEvents.push(r as QaFlywheelActivityEvent);
          }
        }
      }
    } catch {
      // Fall back to memory ring buffer cleanly
    }
  }

  const memEvents = getMemoryEvolutionEvents();
  const seen = new Set<string>();
  const merged: QaFlywheelActivityEvent[] = [];
  for (const ev of [...dbEvents, ...memEvents]) {
    const key = ev.id
      ? `id:${ev.id}`
      : `${ev.event_type}:${ev.created_at || ""}:${JSON.stringify(ev.metadata || {}).slice(0, 120)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(ev);
  }
  return merged;
}

function resolveRoleCapabilities(role: QaKeyRole, enforced: boolean): {
  canPreview: boolean;
  canCommit: boolean;
} {
  if (!enforced && role === "none") {
    return { canPreview: true, canCommit: true };
  }
  return {
    canPreview: role === "master" || role === "tester",
    canCommit: role === "master",
  };
}

export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV !== "test") {
    const allowedRate = await checkRateLimit(
      getClientIp(req) ?? "anonymous",
      "public_qa_council_get",
      60,
      60_000,
    );
    if (!allowedRate) {
      return NextResponse.json(
        { ok: false, error: "요청 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요." },
        { status: 429 },
      );
    }
  }

  const { role, allowed } = resolveQaKeyFromRequest(req);
  const enforced = isCouncilGateEnforced();
  if ((isRealProductionRuntime() || isPublicQaFlagEnabled()) && (!getConfiguredQaSecrets().anyConfigured || !allowed)) {
    return createDenied404();
  }
  if (enforced && !allowed) {
    return createDenied404();
  }

  const { canPreview, canCommit } = resolveRoleCapabilities(role, enforced);
  const mode = (req.nextUrl.searchParams.get("mode") || "status").trim();
  const cohort = (req.nextUrl.searchParams.get("cohort") || "beta-1").trim() || "beta-1";

  if (mode === "prompts") {
    if (!canPreview) {
      return createForbidden403(
        "FORBIDDEN_COUNCIL_ROLE",
        "프론티어 위원회 프롬프트 조회는 테스터(tester) 또는 마스터(master) 키가 필요합니다.",
      );
    }
    const snap = loadCommittedCouncilSnapshot();
    const prompts = Object.fromEntries(
      FRONTIER_PROVIDERS.map((prov) => [
        prov,
        buildCouncilCriticPrompt(prov, {
          buildStamp: snap?.buildStamp || "cre-workspace-local",
          packId: snap?.packId,
        }),
      ]),
    ) as Record<FrontierProvider, string>;

    return NextResponse.json({
      ok: true,
      keyRole: role,
      prompts,
      handoffFiles: [
        "contact-sheet-web.png",
        "contact-sheet-artifacts.png",
        "evidence-bundle.md",
      ],
    });
  }

  // Default: `mode=status`
  const merged = await loadMergedEvolutionEvents();
  const latestVerdictEvent = [...merged]
    .reverse()
    .find((ev) => ev.event_type === "qa_council_verdict");

  return NextResponse.json({
    ok: true,
    keyRole: role,
    cohort,
    canPreview,
    canCommit,
    policySha256: P_SCORE_CONFIG_SHA256,
    weightsSha256: COUNCIL_WEIGHTS_SHA256,
    snapshotReport: loadCommittedCouncilSnapshot(),
    latestVerdict: (latestVerdictEvent?.metadata as CompactCouncilVerdict | undefined) ?? null,
  });
}

function normalizeRawRepliesPayload(
  rawObj: unknown,
): { ok: true; replies: Partial<Record<FrontierProvider, string>> } | { ok: false; tooLargeProvider: string } {
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) {
    return { ok: true, replies: {} };
  }
  const rec = rawObj as Record<string, unknown>;
  const out: Partial<Record<FrontierProvider, string>> = {};
  for (const prov of FRONTIER_PROVIDERS) {
    const val = prov === "chatgpt" ? (rec.chatgpt ?? rec.openai) : rec[prov];
    if (typeof val === "string") {
      if (val.length > MAX_SINGLE_REPLY_CHARS) {
        return { ok: false, tooLargeProvider: prov };
      }
      out[prov] = val;
    }
  }
  return { ok: true, replies: out };
}

function normalizeBuilderOption(raw: unknown): FrontierProvider | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (v === "claude") return "claude";
  if (v === "chatgpt" || v === "openai") return "chatgpt";
  if (v === "gemini") return "gemini";
  return null;
}

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV !== "test") {
    const allowedRate = await checkRateLimit(
      getClientIp(req) ?? "anonymous",
      "public_qa_council_post",
      60,
      60_000,
    );
    if (!allowedRate) {
      return NextResponse.json(
        { ok: false, error: "요청 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요." },
        { status: 429 },
      );
    }
  }

  const { role, allowed } = resolveQaKeyFromRequest(req);
  const enforced = isCouncilGateEnforced();
  if ((isRealProductionRuntime() || isPublicQaFlagEnabled()) && (!getConfiguredQaSecrets().anyConfigured || !allowed)) {
    return createDenied404();
  }
  if (enforced && !allowed) {
    return createDenied404();
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "Invalid JSON object" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { canPreview, canCommit } = resolveRoleCapabilities(role, enforced);
  const mode = typeof body.mode === "string" ? body.mode.trim() : "";
  const cohort =
    typeof body.cohort === "string" && body.cohort.trim() ? body.cohort.trim().slice(0, 40) : "beta-1";

  if (!canPreview) {
    return createForbidden403(
      "FORBIDDEN_COUNCIL_ROLE",
      "프론티어 위원회 기능은 테스터(tester) 또는 마스터(master) 키가 필요합니다.",
    );
  }

  if (mode === "calibration_preview") {
    const merged = await loadMergedEvolutionEvents();
    const snap = loadCommittedCouncilSnapshot();
    const verdicts = merged
      .filter((e) => e.event_type === "qa_council_verdict" && e.metadata)
      .map((e) => e.metadata as unknown as CompactCouncilVerdict);
    const truth = buildCouncilTruthSet({
      events: merged,
      cohort,
      includeVerifiedAudit261204: true,
    });
    const evaluation = evaluateCouncilAgainstHumanTruth({
      reports: snap ? [snap] : [],
      verdicts,
      truth,
    });
    const weightUpdate = updateCouncilWeightsBounded(FRONTIER_COUNCIL_WEIGHTS, evaluation);
    const activeClusters =
      verdicts[verdicts.length - 1]?.consensusClusters ?? snap?.consensusClusters ?? [];
    const stubs = Object.fromEntries(
      activeClusters.map((c) => [c.clusterId, buildCouncilImmunityStub(c)]),
    );

    return NextResponse.json({
      ok: true,
      evaluation,
      weightUpdate,
      stubs,
    });
  }

  if (mode === "loop_preview" || mode === "commit_verdict") {
    if (mode === "commit_verdict" && !canCommit) {
      return createForbidden403(
        "FORBIDDEN_COUNCIL_MASTER_ONLY",
        "위원회 판정 커밋(qa_council_verdict)은 마스터(master) 키 전용입니다.",
      );
    }

    const normReplies = normalizeRawRepliesPayload(body.rawReplies);
    if (!normReplies.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: "PAYLOAD_TOO_LARGE",
          error: `${normReplies.tooLargeProvider} 응답 원문이 최대 허용 크기(200KB)를 초과했습니다.`,
        },
        { status: 413 },
      );
    }

    const rationaleNote =
      typeof body.rationaleNote === "string"
        ? scrubTelemetryString(body.rationaleNote, 180)
        : "";
    if (mode === "commit_verdict" && rationaleNote.length < 4) {
      return NextResponse.json(
        {
          ok: false,
          code: "COUNCIL_RATIONALE_REQUIRED",
          error: "마스터 판정 커밋 시 감사 사유(rationaleNote, 4자 이상) 입력이 필수입니다.",
        },
        { status: 400 },
      );
    }

    // Strictly re-compile server-side (ignore any client-sent `body.report`!)
    const builderProvider = normalizeBuilderOption(body.builderProvider ?? body.builder);
    const nowIso = new Date().toISOString();
    const compiledReport = compileCouncilConsensus({
      rawReplies: normReplies.replies,
      builderProvider,
      groundingCatalog: DEFAULT_COUNCIL_GROUNDING_CATALOG,
      mode: "webapp_feed",
      nowIso,
    });

    const providerGroundedPairs: Partial<Record<FrontierProvider, string[]>> = {};
    for (const prov of FRONTIER_PROVIDERS) {
      const st = compiledReport.providers[prov];
      if (!st.parseOk || st.role === "sycophantic_disqualified") continue;
      const pairs = new Set<string>();
      for (const c of [...compiledReport.consensusClusters, ...compiledReport.minorityObservations]) {
        if (c.agreeingProviders.includes(prov)) {
          pairs.add(`${c.surfaceKey}::${c.targetAxisId}`);
        }
      }
      providerGroundedPairs[prov] = [...pairs];
    }

    const verdictId = `cv_${Date.now().toString(36)}`;
    const compactVerdict: CompactCouncilVerdict = {
      schemaVersion: "cre-council-verdict/1.0",
      verdictId,
      cohort,
      committedAt: nowIso,
      committedByRole: "master",
      rationaleNote: rationaleNote || "loop_preview",
      packId: compiledReport.packId,
      policySha256: P_SCORE_CONFIG_SHA256,
      weightsSha256: COUNCIL_WEIGHTS_SHA256,
      builderExcluded: compiledReport.builderExcluded,
      eligibleCriticsCount: compiledReport.eligibleCriticsCount,
      requiredQuorum: compiledReport.requiredQuorum,
      disqualifiedProviders: compiledReport.totals.disqualifiedProviders,
      rejectedUnanchored: compiledReport.totals.rejectedUnanchored,
      rejectedNumeric: compiledReport.totals.rejectedNumeric,
      minorityCount: compiledReport.totals.minorityCount,
      consensusClusters: compiledReport.consensusClusters.slice(
        0,
        P_SCORE_SSOT.frontierCouncil.maxClustersPerVerdict,
      ),
      providerGroundedPairs,
    };

    const existingEvents = await loadMergedEvolutionEvents();
    const hasHumanSignals = existingEvents.some(
      (ev) =>
        ev.event_type === "qa_zero_hint_telemetry" ||
        ev.event_type === "qa_pin_created" ||
        ev.event_type === "qa_byod_anonymized_diff",
    );
    const baseEvents = hasHumanSignals
      ? existingEvents
      : [...buildBuiltInEvolutionSeedEvents(cohort), ...existingEvents];

    const syntheticEvent: QaFlywheelActivityEvent = {
      id: verdictId,
      event_type: "qa_council_verdict",
      entity_type: "qa_evolution",
      actor_role: "qa_master",
      created_at: nowIso,
      metadata: compactVerdict as unknown as Record<string, unknown>,
    };

    let savedToDb = false;
    if (mode === "commit_verdict") {
      pushMemoryEvolutionEvent(syntheticEvent);
      const supabase = tryCreateServiceSupabase();
      if (supabase) {
        try {
          const ins = await supabase.from("activity_events").insert({
            actor_id: null,
            actor_role: "qa_master",
            entity_type: "qa_evolution",
            event_type: "qa_council_verdict",
            entity_id: null,
            metadata: compactVerdict,
          });
          savedToDb = !ins.error;
        } catch {
          savedToDb = false;
        }
      }
    }

    const loopReport = synthesizeSelfEvolvingLoopReport({
      events: [...baseEvents, syntheticEvent],
      cohort,
      dataSource: hasHumanSignals ? "live_activity_events" : "seed_fixture",
    });
    const briefMarkdown = renderEvolutionBriefMarkdown(loopReport);

    return NextResponse.json({
      ok: true,
      mode,
      savedToDb,
      verdict: compactVerdict,
      councilReport: compiledReport,
      loopReport,
      briefMarkdown,
    });
  }

  return NextResponse.json({ ok: false, error: `Unsupported mode: ${mode}` }, { status: 400 });
}
