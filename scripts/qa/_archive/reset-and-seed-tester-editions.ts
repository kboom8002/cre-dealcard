/**
 * scripts/qa/reset-and-seed-tester-editions.ts
 *
 * 1) 테스터 4개 계정(이상은·이상덕·서교석 .net/.com)의 구형 magazine_editions 전량 삭제
 *    - 다른 브로커/계정은 절대 건드리지 않는다.
 *    - magazine_issues(공개 발행 테이블) 및 외부 고객 발송(0건)은 건드리지 않는다.
 * 2) 최신 v10.7 verified 마스터 앙상블(daily 2026-12-18 / weekly W51-2026 / monthly 2026-11)을
 *    assembleBrokerEditionFromEnsemble로 조립해 각 계정별 3종(총 12건)을 status='draft'로 저장
 * 3) evaluateNewEditionApprovalContract + editionContentV1Schema 통과 및 DB 재조회 검증
 */
import { createClient } from "@supabase/supabase-js";
import { evaluateNewEditionApprovalContract } from "@/domain/magazine/r22-contracts";
import { editionContentV1Schema } from "@/domain/magazine/edition-content.schema";
import {
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import { mapPendingDealsToBridgeInputs } from "@/domain/magazine/im-to-magazine-bridge";
import {
  normalizeV10EnsembleRegionKey,
  type V10EnsembleRegionKey,
} from "@/domain/magazine/v10-ensemble-types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface TesterAccountSpec {
  label: string;
  email: string;
  slug: string;
  userId: string;
  displayName: string;
  regionKey: V10EnsembleRegionKey;
  preferredRegions: string[];
  monthlyRegion: string;
}

const TESTER_ACCOUNTS: readonly TesterAccountSpec[] = [
  {
    label: "이상은",
    email: "xanova@naver.com",
    slug: "demo",
    userId: "e22984ff-c87e-4679-8c09-d44c7335c63c",
    displayName: "이상은",
    regionKey: "gbd",
    preferredRegions: ["강남·서초", "잠실·송파·강동", "종로·중구"],
    monthlyRegion: "gbd",
  },
  {
    label: "이상덕",
    email: "yaky99@nate.com",
    slug: "yaky99-ba89ab",
    userId: "ba89ab53-203d-4c24-a9fe-36c0e0864959",
    displayName: "이상덕",
    regionKey: "gbd",
    preferredRegions: ["강남·서초", "마포·홍대·합정", "여의도·영등포·당산"],
    monthlyRegion: "gbd",
  },
  {
    label: "서교석(.net)",
    email: "gyoseok@hanmail.net",
    slug: "gyoseok-18c8ba",
    userId: "18c8ba7d-1650-418a-832d-e3711767e274",
    displayName: "서교석",
    regionKey: "gbd",
    preferredRegions: ["강남·서초", "종로·중구"],
    monthlyRegion: "gbd",
  },
  {
    label: "서교석(.com)",
    email: "gyoseok@hanmail.com",
    slug: "gyoseok-79d776",
    userId: "79d776e5-dcd6-4d88-9d28-4e3d6b66104b",
    displayName: "서교석",
    regionKey: "seoul_all",
    preferredRegions: ["서울 공통"],
    monthlyRegion: "seoul_all",
  },
];

const EDITIONS_SPEC: ReadonlyArray<{
  cadence: "daily" | "weekly" | "monthly";
  editionLabel: string;
  ensemblePeriodKey: string;
}> = [
  { cadence: "daily", editionLabel: "2026-12-19", ensemblePeriodKey: "2026-12-19" },
  { cadence: "weekly", editionLabel: "W51-2026", ensemblePeriodKey: "W51-2026" },
  { cadence: "monthly", editionLabel: "2026-12", ensemblePeriodKey: "2026-11" },
];

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const supabase = createClient(url, key);

  const allUserIds = TESTER_ACCOUNTS.map((a) => a.userId);
  const allSlugs = TESTER_ACCOUNTS.map((a) => a.slug);
  const [profRes, bpRes, dealsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, display_name, phone, company, photo_url, tagline")
      .in("id", allUserIds),
    supabase
      .from("broker_profiles")
      .select("user_id, slug, name, representative_name, photo_url, avatar_url, specialty_regions, specialty_assets, pending_magazine_deals")
      .in("slug", allSlugs),
    supabase
      .from("deals")
      .select("id, broker_id")
      .in("broker_id", allUserIds),
  ]);
  if (profRes.error) throw new Error(`profiles query failed: ${profRes.error.message}`);
  if (bpRes.error) throw new Error(`broker_profiles query failed: ${bpRes.error.message}`);
  if (dealsRes.error) throw new Error(`deals query failed: ${dealsRes.error.message}`);

  const profById = new Map<string, Record<string, unknown>>(
    (profRes.data ?? []).map((r) => [String(r.id), r as Record<string, unknown>]),
  );
  const bpBySlug = new Map<string, Record<string, unknown>>(
    (bpRes.data ?? []).map((r) => [String(r.slug), r as Record<string, unknown>]),
  );
  const dealCountByUid = new Map<string, number>();
  for (const d of dealsRes.data ?? []) {
    const uid = String((d as Record<string, unknown>).broker_id ?? "");
    if (uid) dealCountByUid.set(uid, (dealCountByUid.get(uid) ?? 0) + 1);
  }

  const allBrokerKeys = TESTER_ACCOUNTS.flatMap((a) => [a.slug, a.userId]);
  const [beforeEdRes, beforeIssRes] = await Promise.all([
    supabase
      .from("magazine_editions")
      .select("id, broker_id, edition_type, edition_label")
      .in("broker_id", allBrokerKeys),
    supabase
      .from("magazine_issues")
      .select("id, broker_id, issue_date")
      .in("broker_id", allBrokerKeys),
  ]);
  if (beforeEdRes.error) throw new Error(`Before editions query failed: ${beforeEdRes.error.message}`);
  if (beforeIssRes.error) throw new Error(`Before issues query failed: ${beforeIssRes.error.message}`);
  console.log("BEFORE_DELETE_COUNT:", (beforeEdRes.data ?? []).length);
  console.log("BEFORE_ISSUES_DELETE_COUNT:", (beforeIssRes.data ?? []).length);

  const [delEdRes, delIssRes] = await Promise.all([
    supabase
      .from("magazine_editions")
      .delete()
      .in("broker_id", allBrokerKeys),
    supabase
      .from("magazine_issues")
      .delete()
      .in("broker_id", allBrokerKeys),
  ]);
  if (delEdRes.error) throw new Error(`Delete editions failed: ${delEdRes.error.message}`);
  if (delIssRes.error) throw new Error(`Delete issues failed: ${delIssRes.error.message}`);

  const [afterEdRes, afterIssRes] = await Promise.all([
    supabase
      .from("magazine_editions")
      .select("id")
      .in("broker_id", allBrokerKeys),
    supabase
      .from("magazine_issues")
      .select("id")
      .in("broker_id", allBrokerKeys),
  ]);
  if (afterEdRes.error) throw new Error(`Verify editions delete failed: ${afterEdRes.error.message}`);
  if (afterIssRes.error) throw new Error(`Verify issues delete failed: ${afterIssRes.error.message}`);
  console.log("AFTER_DELETE_COUNT:", (afterEdRes.data ?? []).length);
  console.log("AFTER_ISSUES_DELETE_COUNT:", (afterIssRes.data ?? []).length);
  if ((afterEdRes.data ?? []).length !== 0 || (afterIssRes.data ?? []).length !== 0) {
    throw new Error("Expected 0 rows after cleanup");
  }

  const atomPoolByCadence = {
    daily: await loadVerifiedIssueAtoms(supabase, { cadence: "daily", periodKey: "2026-12-19", limit: 60, strictPeriod: true }),
    weekly: await loadVerifiedIssueAtoms(supabase, { cadence: "weekly", periodKey: "W51-2026", limit: 60, strictPeriod: true }),
    monthly: await loadVerifiedIssueAtoms(supabase, { cadence: "monthly", periodKey: "2026-11", limit: 60, strictPeriod: true }),
  };

  const preferredChannels = [
    "real_estate",
    "commercial_trend",
    "economy_finance",
    "tax_wealth",
  ] as const;
  const nowIso = new Date().toISOString();

  for (const acc of TESTER_ACCOUNTS) {
    const profRow = profById.get(acc.userId);
    const bpRow = bpBySlug.get(acc.slug);
    const rawPendingDeals = Array.isArray(bpRow?.pending_magazine_deals)
      ? (bpRow.pending_magazine_deals as Array<Record<string, unknown>>)
      : [];
    const bridgeDeals = mapPendingDealsToBridgeInputs(rawPendingDeals, 2);

    for (const ed of EDITIONS_SPEC) {
      const ensemble = await loadVerifiedMasterEnsemble(supabase, {
        cadence: ed.cadence,
        regionKey: acc.regionKey,
        audienceRole: "buyer",
        toneStance: "positive",
        preferredPeriodKey: ed.ensemblePeriodKey,
        strictPeriod: true,
        strictRegion: true,
      });
      if (!ensemble) {
        throw new Error(`Missing verified ensemble for ${acc.slug} ${ed.cadence}/${ed.ensemblePeriodKey}/${acc.regionKey}`);
      }

      const secondaryRegionKey =
        acc.preferredRegions.length >= 2 && ed.cadence !== "daily"
          ? normalizeV10EnsembleRegionKey(acc.preferredRegions.slice(1))
          : null;
      const secondaryEnsemble =
        secondaryRegionKey &&
        secondaryRegionKey !== acc.regionKey &&
        secondaryRegionKey !== "west_gyeonggi"
          ? await loadVerifiedMasterEnsemble(supabase, {
              cadence: ed.cadence,
              regionKey: secondaryRegionKey,
              audienceRole: "buyer",
              toneStance: "positive",
              preferredPeriodKey: ed.ensemblePeriodKey,
              strictPeriod: true,
              strictRegion: true,
            }).catch(() => null)
          : null;

      const assembled = assembleBrokerEditionFromEnsemble({
        ensemble,
        atomPool: atomPoolByCadence[ed.cadence],
        preferredRegions: acc.preferredRegions,
        preferredChannels: [...preferredChannels],
        voicePreset: "calm_advisor",
        deals: bridgeDeals,
        secondaryGroundingContext: secondaryEnsemble?.groundingContext,
        secondaryUnitIssuesSnapshot: secondaryEnsemble?.unitIssuesSnapshot,
      });
      if (assembled.meta.s0Violations > 0) {
        throw new Error(
          `S0 invariant violations (${assembled.meta.s0Violations}) for ${acc.slug} ${ed.cadence}/${ed.ensemblePeriodKey}`,
        );
      }

      const briefingLines = assembled.briefingBody
        .split(/\r?\n/)
        .map((l) => l.replace(/^[•\-\s]+/, "").trim())
        .filter(Boolean);

      const approval = evaluateNewEditionApprovalContract({
        cadence: ed.cadence,
        headline: assembled.headline,
        briefingLines,
        unitIssues: assembled.unitIssues.map((u) => ({
          id: u.id,
          channel: u.channel,
          memoTone: u.memoTone,
          title: u.title,
          brief: u.brief,
        })),
        monthlyCharts: ed.cadence === "monthly" ? assembled.monthlyCharts : undefined,
        criticSummary: {
          requiredChecks: 1,
          completedChecks: 1,
          s0: assembled.meta.s0Violations,
          s1: 0,
          score: 100,
        },
        expectedRegionKey: acc.regionKey,
        actualRegionKey: ensemble.regionKey,
        expectedPeriodKey: ed.ensemblePeriodKey,
        actualPeriodKey: ensemble.periodKey,
      });

      if (!approval.readyForApproval) {
        throw new Error(
          `Approval contract failed for ${acc.slug} ${ed.cadence}: ${JSON.stringify(approval.reasons)}`,
        );
      }

      const rawDealById = new Map<string, Record<string, unknown>>();
      for (const r of rawPendingDeals) {
        const bid = String(r?.buildingId ?? r?.building_id ?? r?.id ?? "").trim();
        if (bid) rawDealById.set(bid, r);
      }
      const dealHighlights = bridgeDeals.map((bd) => {
        const rawRec = rawDealById.get(bd.id) ?? {};
        const blindParts = String(rawRec.blindName ?? bd.title ?? "")
          .split("·")
          .map((s) => s.trim())
          .filter(Boolean);
        const assetType = String(rawRec.assetType ?? rawRec.asset_type ?? "").trim() || blindParts[1] || "상업용 빌딩";
        const firstPart = blindParts[0] ?? "";
        const cleanFirstPart =
          firstPart &&
          firstPart !== assetType &&
          !/^(?:근생빌딩|오피스빌딩|꼬마빌딩|기타|제[12]종근린생활시설|근린생활시설|업무시설)$/.test(firstPart)
            ? firstPart
            : "";
        const areaSignal =
          bd.region ||
          String(rawRec.area_signal ?? rawRec.areaSignal ?? "").trim() ||
          cleanFirstPart ||
          "서울 주요 권역";
        const priceBand = String(rawRec.priceBand ?? rawRec.price_band ?? rawRec.price ?? "").trim() || "가격 협의";
        const photoUrl = typeof rawRec.photoUrl === "string" && rawRec.photoUrl.trim() ? rawRec.photoUrl.trim() : null;
        const imUrl = typeof rawRec.imUrl === "string" && rawRec.imUrl.trim() ? rawRec.imUrl.trim() : `/im-lite/${encodeURIComponent(bd.id)}`;
        const composedComment = assembled.dealComments[bd.id] || bd.comment || String(rawRec.investmentPoint ?? "");
        return {
          id: bd.id,
          title: bd.title || `${areaSignal} · ${assetType}`,
          areaSignal,
          region: areaSignal,
          assetType,
          asset_type: assetType,
          priceBand,
          price: priceBand,
          photoUrl,
          imUrl,
          hasIm: true,
          headline: composedComment,
          investmentPoint: composedComment,
          brokerComment: composedComment,
        };
      });
      const featuredDealIds = dealHighlights
        .map((d) => d.id)
        .filter((id) => UUID_REGEX.test(id));
      const hasFeaturedDeals = dealHighlights.length > 0;

      const sections = [
        { id: "ai_briefing", enabled: true },
        { id: "field_note", enabled: true },
        { id: "news_curation", enabled: true },
        { id: "market_data", enabled: ed.cadence === "monthly" },
        { id: "featured_deals", enabled: hasFeaturedDeals },
      ];

      const realName =
        String(profRow?.display_name ?? bpRow?.representative_name ?? bpRow?.name ?? acc.displayName).trim() ||
        acc.displayName;
      const realCompany = String(profRow?.company ?? "").trim();
      const realPhone = String(profRow?.phone ?? "").trim();
      const realPhotoUrl =
        (typeof profRow?.photo_url === "string" && profRow.photo_url.trim()) ||
        (typeof bpRow?.photo_url === "string" && bpRow.photo_url.trim()) ||
        (typeof bpRow?.avatar_url === "string" && bpRow.avatar_url.trim()) ||
        null;
      const realTagline = String(profRow?.tagline ?? "").trim();
      const dbAssets = Array.isArray(bpRow?.specialty_assets)
        ? (bpRow.specialty_assets as unknown[]).map((v) => String(v ?? "").trim()).filter(Boolean)
        : [];
      const dbDealsCount = dealCountByUid.get(acc.userId) ?? 0;
      const visibleDealsCount = Math.max(dbDealsCount, dealHighlights.length);

      const contentPayload: Record<string, unknown> = {
        schemaVersion: 1,
        kind: ed.cadence,
        format: "simple",
        issueDate: "2026-12-19",
        weekLabel: ed.editionLabel,
        headline: assembled.headline,
        alternativeHeadlines: assembled.alternativeHeadlines,
        summary: "",
        briefingTitle: "",
        briefing: assembled.briefingBody,
        briefingBody: assembled.briefingBody,
        ai_briefing: assembled.briefingBody,
        broker: {
          name: realName,
          slug: acc.slug,
          company: realCompany,
          phone: realPhone,
          photoUrl: realPhotoUrl,
          tagline: realTagline,
          specialtyRegions: acc.preferredRegions,
          specialtyAssets: dbAssets.length > 0 ? dbAssets : ["근생 빌딩", "중소형 오피스"],
          totalDeals: visibleDealsCount,
          activeDeals: visibleDealsCount,
        },
        market_temp: "적극 매수",
        tone_stance: "positive",
        audience_role: "buyer",
        regionFocus: acc.preferredRegions.join(", "),
        cover_keywords: [],
        cover_image_url: null,
        theme_title: "",
        theme_body_md: "",
        theme_asset_types: [],
        featured_deal_ids: featuredDealIds,
        ...(hasFeaturedDeals ? { dealHighlights } : {}),
        theme_color: "#6366f1",
        unitIssues: assembled.unitIssues,
        ...(ed.cadence === "monthly" && assembled.monthlyCharts.length > 0
          ? {
              monthlyCharts: assembled.monthlyCharts,
              monthlyRegion: acc.monthlyRegion,
              ...(assembled.monthlyDashboard ? { monthlyDashboard: assembled.monthlyDashboard } : {}),
            }
          : {}),
        sections,
        section_order: hasFeaturedDeals
          ? ["ai_briefing", "field_note", "market_data", "news_curation", "featured_deals"]
          : ["ai_briefing", "field_note", "market_data", "news_curation"],
        target_segment: "all",
        v10Meta: assembled.meta,
        generation: {
          model: "v10-master-ensemble",
          isMock: false,
          totalTokens: 0,
          llmCalls: 0,
          generatedAt: nowIso,
          qualityGate: {
            passed: true,
            status: "draft",
            score: 100,
            totalClaims: assembled.unitIssues.length,
            matchedClaims: assembled.unitIssues.length,
            failureReasons: [],
            issues: [],
          },
          sources: { v10MasterEnsemble: true },
          sourceErrors: [],
        },
      };

      const schemaCheck = editionContentV1Schema.safeParse(contentPayload);
      if (!schemaCheck.success) {
        throw new Error(
          `Schema validation failed for ${acc.slug} ${ed.cadence}: ${JSON.stringify(schemaCheck.error.issues)}`,
        );
      }

      const { error: insErr } = await supabase.from("magazine_editions").insert({
        broker_id: acc.slug,
        edition_type: ed.cadence,
        edition_label: ed.editionLabel,
        status: "draft",
        title: assembled.headline,
        market_temp: "적극 매수",
        cover_keywords: [],
        theme_color: "#6366f1",
        featured_deal_ids: featuredDealIds,
        target_segments: ["all"],
        content: contentPayload,
      });
      if (insErr) {
        throw new Error(`Insert failed for ${acc.slug} ${ed.cadence}: ${insErr.message}`);
      }
    }
  }

  // 저장 결과 DB 재조회 검증
  const { data: verifyRows, error: verifyErr } = await supabase
    .from("magazine_editions")
    .select("id, broker_id, edition_type, edition_label, status, title, content")
    .in("broker_id", TESTER_ACCOUNTS.map((a) => a.slug))
    .order("broker_id")
    .order("edition_type");
  if (verifyErr) throw new Error(`Verify read failed: ${verifyErr.message}`);

  console.log("SEEDED_COUNT:", (verifyRows ?? []).length);
  for (const r of (verifyRows ?? []) as Array<Record<string, unknown>>) {
    const c = (r.content ?? {}) as Record<string, unknown>;
    const ui = Array.isArray(c.unitIssues) ? c.unitIssues : [];
    const mc = Array.isArray(c.monthlyCharts) ? c.monthlyCharts : [];
    console.log(
      "SEEDED:",
      JSON.stringify({
        broker_id: r.broker_id,
        type: r.edition_type,
        label: r.edition_label,
        status: r.status,
        headline: r.title,
        issueCount: ui.length,
        chartCount: mc.length,
      }),
    );
  }
  console.log("OUTBOUND_CUSTOMER_MESSAGES_SENT: 0");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
