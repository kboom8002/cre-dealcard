/**
 * scripts/qa/seed-testers-v115-live-llm.ts
 *
 * Calls the REAL end-to-end `runV11LiveEditionGeneration` pipeline
 * (Live DB -> FactPack -> TopicRanker -> LLM writeWholeEditionV115 -> G01~G10)
 * for daily/weekly/monthly editions and updates the 4 tester accounts ONLY
 * (이상은, 이상덕, 서교석 .net/.com). Zero outbound customer sends.
 */
import { createClient } from "@supabase/supabase-js";
import { runV11LiveEditionGeneration } from "@/domain/magazine/v11/v11-live-batch";
import { editionContentV1Schema } from "@/domain/magazine/edition-content.schema";

const TESTER_ACCOUNTS = [
  { label: "이상은", slug: "demo", userId: "e22984ff-c87e-4679-8c09-d44c7335c63c", displayName: "이상은", regionKey: "gbd", preferredRegions: ["강남·서초", "잠실·송파·강동", "종로·중구"] },
  { label: "이상덕", slug: "yaky99-ba89ab", userId: "ba89ab53-203d-4c24-a9fe-36c0e0864959", displayName: "이상덕", regionKey: "gbd", preferredRegions: ["강남·서초", "마포·홍대·합정", "여의도·영등포·당산"] },
  { label: "서교석(.net)", slug: "gyoseok-18c8ba", userId: "18c8ba7d-1650-418a-832d-e3711767e274", displayName: "서교석", regionKey: "gbd", preferredRegions: ["강남·서초", "종로·중구"] },
  { label: "서교석(.com)", slug: "gyoseok-79d776", userId: "79d776e5-dcd6-4d88-9d28-4e3d6b66104b", displayName: "서교석", regionKey: "seoul_all", preferredRegions: ["서울 공통"] },
] as const;

const EDITIONS: ReadonlyArray<{ cadence: "daily" | "weekly" | "monthly"; label: string }> = [
  { cadence: "daily", label: "2026-12-19" },
  { cadence: "weekly", label: "W51-2026" },
  { cadence: "monthly", label: "2026-12" },
];

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env vars");
  const supabase = createClient(url, key);

  // Save immediately after each verified (regionKey, cadence) master finishes
  let updated = 0;
  const uniqueKeys = [
    ...new Set(TESTER_ACCOUNTS.flatMap((a) => EDITIONS.map((e) => `${a.regionKey}|${e.cadence}|${e.label}`))),
  ];

  const seenEventsByRegion = new Map<string, Set<string>>();

  for (const keyStr of uniqueKeys) {
    const [regionKey, cadence, label] = keyStr.split("|") as [string, "daily" | "weekly" | "monthly", string];
    if (!seenEventsByRegion.has(regionKey)) {
      seenEventsByRegion.set(regionKey, new Set<string>());
    }
    const excludeEventIds = seenEventsByRegion.get(regionKey)!;
    console.log(`GENERATING_LIVE_LLM: ${regionKey}/${cadence}/${label} (exclude=${excludeEventIds.size}) ...`);
    const res = await runV11LiveEditionGeneration({
      supabase,
      cadence,
      regionKey,
      audience: "buyer",
      periodKey: label,
      excludeEventIds,
    });
    for (const c of res.artifact.draft.cards) {
      excludeEventIds.add(c.eventId);
    }
    console.log(
      `GENERATED: ${regionKey}/${cadence} | status=${res.status} tokens=${res.totalTokens} repaired=${res.repaired} g16Blocks=${res.g01To06.blockCount} g710Blocks=${res.g07To10.blockCount} ms=${res.durationMs}`,
    );
    if (res.status !== "verified") {
      console.warn("FINDINGS_G16:", JSON.stringify(res.g01To06.findings.slice(0, 5)));
      console.warn("FINDINGS_G710:", JSON.stringify(res.g07To10.findings.slice(0, 5)));
      continue;
    }

    const targets = TESTER_ACCOUNTS.filter((a) => a.regionKey === regionKey);
    for (const acc of targets) {
      const { data: existing } = await supabase
        .from("magazine_editions")
        .select("id, content")
        .eq("broker_id", acc.slug)
        .eq("edition_type", cadence)
        .eq("edition_label", label)
        .maybeSingle();

      if (!existing) {
        console.warn(`MISSING_ROW: ${acc.slug}/${cadence}/${label}`);
        continue;
      }

      const prevContent = (existing.content && typeof existing.content === "object"
        ? (existing.content as Record<string, unknown>)
        : {}) as Record<string, unknown>;

      const nextContent: Record<string, unknown> = {
        ...prevContent,
        ...res.editionContentPatch,
        generation: {
          ...(prevContent.generation && typeof prevContent.generation === "object"
            ? (prevContent.generation as Record<string, unknown>)
            : {}),
          model: "v11.5-live-llm",
          isMock: false,
          totalTokens: res.totalTokens,
          llmCalls: res.repaired ? 2 : 1,
          generatedAt: new Date().toISOString(),
        },
      };

      const parsed = editionContentV1Schema.safeParse(nextContent);
      if (!parsed.success) {
        throw new Error(`Schema invalid for ${acc.slug}/${cadence}: ${parsed.error.issues.map((i) => `${i.path.join(".")}:${i.message}`).join(", ")}`);
      }

      const { error: updErr } = await supabase
        .from("magazine_editions")
        .update({
          title: res.artifact.draft.cover.title.text,
          content: nextContent,
        })
        .eq("id", existing.id);
      if (updErr) throw new Error(`Update failed: ${updErr.message}`);
      updated++;
      console.log(`UPDATED_LIVE_LLM: ${acc.label} (${acc.slug}) ${cadence}/${label}`);
    }
  }
  console.log(`DONE_LIVE_LLM: updated=${updated}, outboundCustomerMessagesSent=0`);
}

main().catch((err) => {
  console.error("LIVE_LLM_SEED_FAILED:", err);
  process.exit(1);
});
