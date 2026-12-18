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
import type { V10EnsembleRegionKey } from "@/domain/magazine/v10-ensemble-types";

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
  { cadence: "daily", editionLabel: "2026-12-18", ensemblePeriodKey: "2026-12-18" },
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

  const allBrokerKeys = TESTER_ACCOUNTS.flatMap((a) => [a.slug, a.userId]);
  const { data: beforeRows, error: beforeErr } = await supabase
    .from("magazine_editions")
    .select("id, broker_id, edition_type, edition_label")
    .in("broker_id", allBrokerKeys);
  if (beforeErr) throw new Error(`Before query failed: ${beforeErr.message}`);
  console.log("BEFORE_DELETE_COUNT:", (beforeRows ?? []).length);

  const { error: delErr } = await supabase
    .from("magazine_editions")
    .delete()
    .in("broker_id", allBrokerKeys);
  if (delErr) throw new Error(`Delete failed: ${delErr.message}`);

  const { data: afterDelRows, error: afterDelErr } = await supabase
    .from("magazine_editions")
    .select("id")
    .in("broker_id", allBrokerKeys);
  if (afterDelErr) throw new Error(`Verify delete failed: ${afterDelErr.message}`);
  console.log("AFTER_DELETE_COUNT:", (afterDelRows ?? []).length);
  if ((afterDelRows ?? []).length !== 0) {
    throw new Error("Expected 0 rows after cleanup");
  }

  const atomPoolByCadence = {
    daily: await loadVerifiedIssueAtoms(supabase, { cadence: "daily", periodKey: "2026-12-18", limit: 36, strictPeriod: true }),
    weekly: await loadVerifiedIssueAtoms(supabase, { cadence: "weekly", periodKey: "W51-2026", limit: 36, strictPeriod: true }),
    monthly: await loadVerifiedIssueAtoms(supabase, { cadence: "monthly", periodKey: "2026-11", limit: 36, strictPeriod: true }),
  };

  const preferredChannels = [
    "real_estate",
    "commercial_trend",
    "economy_finance",
    "tax_wealth",
  ] as const;
  const nowIso = new Date().toISOString();

  for (const acc of TESTER_ACCOUNTS) {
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

      const assembled = assembleBrokerEditionFromEnsemble({
        ensemble,
        atomPool: atomPoolByCadence[ed.cadence],
        preferredRegions: acc.preferredRegions,
        preferredChannels: [...preferredChannels],
        voicePreset: "calm_advisor",
      });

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

      const sections = [
        { id: "ai_briefing", enabled: true },
        { id: "field_note", enabled: true },
        { id: "news_curation", enabled: true },
        { id: "market_data", enabled: ed.cadence === "monthly" },
        { id: "featured_deals", enabled: false },
      ];

      const contentPayload: Record<string, unknown> = {
        schemaVersion: 1,
        kind: ed.cadence,
        format: "simple",
        issueDate: "2026-12-18",
        weekLabel: ed.editionLabel,
        headline: assembled.headline,
        alternativeHeadlines: assembled.alternativeHeadlines,
        summary: "",
        briefingTitle: "",
        briefing: assembled.briefingBody,
        briefingBody: assembled.briefingBody,
        ai_briefing: assembled.briefingBody,
        broker: {
          name: acc.displayName,
          slug: acc.slug,
          company: "크리딜파트너스공인중개사",
          phone: "",
          photoUrl: null,
          tagline: "",
          specialtyRegions: acc.preferredRegions,
          specialtyAssets: ["근생 빌딩", "중소형 오피스"],
          totalDeals: 0,
          activeDeals: 0,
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
        featured_deal_ids: [],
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
        section_order: ["ai_briefing", "field_note", "market_data", "news_curation"],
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
        featured_deal_ids: [],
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
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
