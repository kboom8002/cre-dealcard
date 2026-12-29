/**
 * Read-only Tester Real-Account Preflight Audit
 *
 * Scans active tester accounts (이상덕, 서교석, 이상은, xanova) in Supabase WITHOUT
 * mutating any row:
 *  - Statutory 5/5 completeness (company_name, representative_name, registration_number, office_address, phone)
 *  - Magazine editions: post-cutoff article URL/prose dates (N3-A), false/real unit divergences (N3-B), UAT temporary clones
 *  - Workspace items (DealCard & IM): internal/blind leaks (D1), incomplete or flattened merged_contract rent rolls (I5-B), GFA drift (I1), UAT temporary fixtures
 *  - Legacy document_objects: heroCard missing grossYieldPct / yieldBasis (I5-A), flattened merged_contract rows
 */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { extractArticleUrlYmd } from "@/domain/editorial/temporal-macro-gate";
import { findUnitNumberDivergence } from "@/lib/magazine/issue-reconcile";
import { checkSensitivePoint } from "@/lib/deal-card/blind-guard";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!sbUrl || !sbKey) {
  throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
}

const supabase = createClient(sbUrl, sbKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  const targetPatterns = [
    /yaky99/i,
    /sangdeok/i,
    /이상덕/,
    /gyoseok/i,
    /서교석/,
    /sangeun/i,
    /이상은/,
    /xanova/i,
  ];

  const [{ data: allBrokerProfiles }, { data: allProfiles }] = await Promise.all([
    supabase.from("broker_profiles").select("*"),
    supabase.from("profiles").select("*"),
  ]);

  const candidateUserIds = new Set<string>([
    "ba89ab53-203d-4c24-a9fe-36c0e0864959", // 이상덕 known ID
  ]);

  const profileByUserId = new Map<string, any>();
  for (const bp of allBrokerProfiles ?? []) {
    if (bp.user_id) profileByUserId.set(bp.user_id, bp);
    const hay = JSON.stringify(bp);
    if (targetPatterns.some((re) => re.test(hay)) && bp.user_id) {
      candidateUserIds.add(bp.user_id);
    }
  }
  for (const pr of allProfiles ?? []) {
    const hay = JSON.stringify(pr);
    if (targetPatterns.some((re) => re.test(hay)) && pr.id) {
      candidateUserIds.add(pr.id);
    }
  }

  // Also check owner of b6c476a5-5d4f-450e-9b08-dc1281582faf just in case
  const { data: b6Row } = await supabase
    .from("magazine_editions")
    .select("*")
    .eq("id", "b6c476a5-5d4f-450e-9b08-dc1281582faf")
    .maybeSingle();
  if (b6Row?.broker_user_id) candidateUserIds.add(b6Row.broker_user_id);
  if (b6Row?.owner_id) candidateUserIds.add(b6Row.owner_id);

  const matchedUsers: Array<{ id: string; email?: string; last_sign_in_at?: string; user_metadata?: any }> = [];
  for (const uid of candidateUserIds) {
    const { data, error } = await supabase.auth.admin.getUserById(uid);
    if (!error && data?.user) {
      matchedUsers.push(data.user);
    } else {
      matchedUsers.push({ id: uid, email: `(getUserById:${error?.message ?? "none"})` });
    }
  }

  // Check magazine_editions columns first using a 1-row sample
  const { data: sampleEd } = await supabase.from("magazine_editions").select("*").limit(1);
  const edCols = sampleEd && sampleEd[0] ? Object.keys(sampleEd[0]) : [];
  const ownerCol = edCols.includes("broker_user_id")
    ? "broker_user_id"
    : edCols.includes("owner_id")
      ? "owner_id"
      : null;

  const report: any[] = [];

  for (const u of matchedUsers) {
    const bp = profileByUserId.get(u.id) ?? null;
    const brokerIds = Array.from(
      new Set<string>([u.id, bp?.id, bp?.slug, `broker-${u.id.slice(0, 6)}`, `broker-${u.id.slice(0, 10)}`].filter(Boolean))
    );

    const orClauses = [`broker_id.in.(${brokerIds.join(",")})`];
    if (ownerCol) orClauses.push(`${ownerCol}.eq.${u.id}`);

    const { data: editionsByOwner, error: edErr } = await supabase
      .from("magazine_editions")
      .select("*")
      .or(orClauses.join(","))
      .order("updated_at", { ascending: false });
    if (edErr) {
      console.warn(`Edition query warning for ${u.email}:`, edErr.message);
    }

    const editionFindings: any[] = [];
    for (const ed of editionsByOwner ?? []) {
      const c = (ed.content ?? {}) as Record<string, any>;
      const unitIssues: any[] = Array.isArray(c.unitIssues)
        ? c.unitIssues
        : Array.isArray(c.issues)
          ? c.issues
          : [];
      const label = String(ed.edition_label ?? "");
      const isDailyYmd = /^\d{4}-\d{2}-\d{2}$/.test(label);
      const issuesDiag: any[] = [];

      for (const [idx, iss] of unitIssues.entries()) {
        const url = iss?.sourceUrl ?? iss?.url ?? null;
        const urlYmd = extractArticleUrlYmd(url);
        const postCutoff = Boolean(isDailyYmd && urlYmd && urlYmd > label);
        const sub = String(iss?.v115?.kpiItems?.join(" · ") || iss?.subtitle || "").trim();
        const body = String(iss?.zoneABody || iss?.brief || iss?.body || "").trim();
        const divs = sub && body ? findUnitNumberDivergence(sub, body) : [];
        const bodyDates = [
          ...`${sub} ${body}`.matchAll(/\b12\s*[월/.-]\s*(2[2-9]|3[01])\s*일?/g),
        ].map((m) => m[0]);
        const postCutoffProse = Boolean(isDailyYmd && label <= "2026-12-21" && bodyDates.length > 0);
        const isUatCloneText = /UAT|임시\s*복제/i.test(`${iss?.title ?? ""} ${body}`);

        if (postCutoff || divs.length > 0 || postCutoffProse || isUatCloneText) {
          issuesDiag.push({
            idx,
            title: iss?.title,
            url,
            urlYmd,
            postCutoff,
            postCutoffProse,
            bodyDates,
            divergences: divs,
            isUatCloneText,
          });
        }
      }

      const briefingText = `${c.briefing ?? ""} ${c.summary ?? ""} ${c.briefing_body_md ?? ""} ${JSON.stringify(c.ai_briefing ?? "")}`;
      const briefingLateDates = isDailyYmd && label <= "2026-12-21"
        ? [...briefingText.matchAll(/\b12\s*[월/.-]\s*(2[2-9]|3[01])\s*일?/g)].map((m) => m[0])
        : [];
      const isCloneTitle = /복사본|복제|UAT|시험/i.test(`${ed.title ?? ""} ${c.headline ?? ""}`);

      editionFindings.push({
        id: ed.id,
        broker_id: ed.broker_id,
        type: ed.edition_type,
        label: ed.edition_label,
        status: ed.status,
        title: ed.title ?? c.headline,
        created_at: ed.created_at,
        updated_at: ed.updated_at,
        issueCount: unitIssues.length,
        isCloneTitle,
        briefingLateDates,
        issuesDiag,
      });
    }

    const { data: wsItems, error: wsErr } = await supabase
      .from("workspace_items")
      .select("*")
      .eq("owner_id", u.id)
      .order("updated_at", { ascending: false });
    if (wsErr) {
      console.warn(`wsItems error for ${u.email}:`, wsErr.message);
    }

    const wsFindings: any[] = [];
    for (const w of wsItems ?? []) {
      const kind = String(w.kind ?? w.item_type ?? "");
      const dp = (w.draft_payload ?? {}) as Record<string, any>;
      const ps = (w.published_snapshot ?? {}) as Record<string, any>;
      const flags: string[] = [];

      if (kind === "dealcard" || kind === "deal_card") {
        const c4 = dp.card4 ?? ps.card4 ?? {};
        const lines = [c4.headline, ...(Array.isArray(c4.points) ? c4.points : [])].filter(Boolean);
        for (const ln of lines) {
          const v = checkSensitivePoint(String(ln), 0).filter((x) => x.severity === "error");
          if (v.length > 0) flags.push(`blind_violation:${v.map((x) => x.keyword).join(",")}`);
        }
        if (w.status === "published" || w.status === "sent") {
          const pubPrice = String(ps?.card4?.priceBand ?? c4?.priceBand ?? "").trim();
          if (!pubPrice) flags.push("published_blank_price");
        }
        if (/UAT|검증용|THE\.PARK|더파크빌딩|2,100만/i.test(JSON.stringify(dp))) {
          flags.push("sangdeok_uat_fixture_or_token");
        }
      } else if (kind === "im") {
        const rr = Array.isArray(dp.rentRoll) ? dp.rentRoll : [];
        if (rr.length > 0) {
          const sum = summarizeRentRollContracts(rr);
          if (!sum.isYieldComputable && sum.activeLeaseContractCount > 0) {
            flags.push(
              `incomplete_rentroll:missingRent=${sum.missingRentContractCount},missingDep=${sum.missingDepositContractCount}`
            );
          }
          for (const r of rr) {
            const noteStr = `${r.tenant ?? ""} ${r.tenantName ?? ""} ${r.note ?? ""}`;
            if (
              /통합/.test(noteStr) &&
              Number(r.depositManwon ?? r.deposit_manwon ?? 0) === 0 &&
              Number(r.monthlyRentManwon ?? r.monthly_rent_manwon ?? 0) === 0 &&
              r.status !== "merged_contract"
            ) {
              flags.push(`flattened_merged_contract:${r.floor}`);
            }
          }
        }
        if (/426\.4/.test(JSON.stringify(dp.axiosHighlights ?? []))) {
          flags.push("drifted_gfa_426.4");
        }
        if (/THE\.PARK|더파크빌딩|동교동\s*189-6|UAT/i.test(JSON.stringify(dp))) {
          flags.push("sangdeok_uat_fixture");
        }
      }

      wsFindings.push({
        id: w.id,
        item_type: kind,
        status: w.status,
        title: w.title || dp.title || dp.card4?.headline || "(untitled)",
        building_id: w.building_id,
        updated_at: w.updated_at,
        flags,
      });
    }

    const bIds = Array.from(new Set((wsItems ?? []).map((w) => w.building_id).filter(Boolean)));
    const docFindings: any[] = [];
    if (bIds.length > 0) {
      const { data: docs } = await supabase
        .from("document_objects")
        .select("id, building_id, status, updated_at, body")
        .in("building_id", bIds);
      for (const doc of docs ?? []) {
        const b = (doc.body ?? {}) as Record<string, any>;
        const dFlags: string[] = [];
        if (b.heroCard?.capRateBase && !b.heroCard?.grossYieldPct) {
          dFlags.push(`hero_missing_grossYieldPct(capRateBase=${b.heroCard.capRateBase})`);
        }
        if (b.heroCard?.capRateBase && !b.heroCard?.yieldBasis) {
          dFlags.push(`hero_missing_yieldBasis`);
        }
        const fl = Array.isArray(b.floor_leases) ? b.floor_leases : [];
        for (const r of fl) {
          const noteStr = `${r.tenant_name ?? ""} ${r.note ?? ""}`;
          if (
            /통합/.test(noteStr) &&
            Number(r.deposit_manwon ?? r.deposit ?? 0) === 0 &&
            Number(r.monthly_rent_manwon ?? r.monthly_rent ?? 0) === 0 &&
            r.status !== "merged_contract" &&
            r.lease_state !== "통합계약"
          ) {
            dFlags.push(`doc_flattened_merged:${r.floor}`);
          }
        }
        if (dFlags.length > 0) {
          docFindings.push({
            docId: doc.id,
            building_id: doc.building_id,
            status: doc.status,
            updated_at: doc.updated_at,
            dFlags,
          });
        }
      }
    }

    const homeSummary = await getAggregatedBrokerHomeData(supabase as any, u.id).catch(() => null);
    const statutoryComplete = Boolean(homeSummary?.statutory?.isComplete);
    const statutoryFields = homeSummary?.statutory ?? null;

    report.push({
      userId: u.id,
      email: u.email,
      lastSignInAt: u.last_sign_in_at,
      profileSlug: bp?.slug ?? null,
      displayName: bp?.display_name ?? bp?.name ?? u.user_metadata?.name ?? null,
      bpKeysSample: bp ? Object.keys(bp).filter((k) => bp[k] !== null && bp[k] !== "") : [],
      statutoryComplete,
      statutoryFields,
      editionCount: editionFindings.length,
      editionsWithIssues: editionFindings.filter(
        (e) => e.issuesDiag.length > 0 || e.isCloneTitle || e.briefingLateDates.length > 0
      ),
      allEditions: editionFindings,
      wsCount: wsFindings.length,
      wsWithFlags: wsFindings.filter((w) => w.flags.length > 0),
      allWs: wsFindings,
      docFindings,
    });
  }

  const outDir = path.resolve(process.cwd(), ".data/uat-preflight");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "tester-accounts-preflight-20261229.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
  console.log(`Saved preflight report -> ${outPath}`);

  for (const r of report) {
    console.log(
      `\n=== USER: ${r.email} (${r.displayName} / ${r.userId}) slug=${r.profileSlug} lastSignIn=${r.lastSignInAt} statutory=${r.statutoryComplete} ${JSON.stringify(r.statutoryFields)} ===`
    );
    console.log(`  Editions: ${r.editionCount} (flagged: ${r.editionsWithIssues.length})`);
    for (const e of r.allEditions) {
      console.log(
        `    - [ED] ${e.id} | ${e.type} | ${e.label} | ${e.status} | issues=${e.issueCount} | clone=${e.isCloneTitle} | lateBrief=${JSON.stringify(e.briefingLateDates)} | "${e.title}"`
      );
      for (const idg of e.issuesDiag) {
        console.log(
          `        * issue#${idg.idx}: postCutoff=${idg.postCutoff}(urlYmd=${idg.urlYmd}) proseDates=${JSON.stringify(idg.bodyDates)} divs=${idg.divergences.length} uatClone=${idg.isUatCloneText} title="${idg.title}"`
        );
      }
    }
    console.log(`  Workspace items: ${r.wsCount} (flagged: ${r.wsWithFlags.length})`);
    for (const w of r.allWs) {
      console.log(
        `    - [WS] ${w.id} | ${w.item_type} | ${w.status} | bld=${w.building_id} | "${w.title}" | flags=${JSON.stringify(w.flags)}`
      );
    }
    if (r.docFindings.length > 0) {
      console.log(`  Document object flags: ${r.docFindings.length}`);
      for (const d of r.docFindings) {
        console.log(`    - [DOC] ${d.docId} | bld=${d.building_id} | flags=${JSON.stringify(d.dFlags)}`);
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
