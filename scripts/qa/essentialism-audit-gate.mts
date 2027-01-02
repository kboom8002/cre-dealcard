/**
 * @file scripts/qa/essentialism-audit-gate.mts
 * @description Wave E4 Hyper-Essentialism Governance & Live 390px·21px Audit Gate.
 *
 * Usage:
 *   npm run qa:essentialism:audit       # Fast offline 14/14 static contract gate (zero network)
 *   npm run qa:essentialism:audit:live  # Static 14/14 + Live Playwright 1440x900 / 390x844@17px / 390x844@21px
 *                                       #   probe + 3 contact sheets + 3-LLM Round 2 pack (disposable account only)
 */

import * as fs from "node:fs";
import * as path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { composeContactSheetPng } from "./council-pack/contact-sheet";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

interface LiveSurfaceMetric {
  id: string;
  group: "desktop_1440" | "mobile_390_17px" | "mobile_390_21px";
  label: string;
  url: string;
  viewport: { width: number; height: number };
  fontScale: "normal" | "xlarge";
  screenshotFile: string;
  overflowPx: number;
  rootFontSizePx: number;
  bluePrimaryCtaCount: number;
  primaryCtaMinHeightPx: number | null;
  firstActionY: number | null;
  smallTargetCount: number;
  forbiddenWordHits: string[];
  visibleCharCountNoSpace: number;
  drawerOpened?: boolean;
  error?: string;
}

const ROOT = process.cwd();
const FORBIDDEN_UI_WORDS = ["포스처", "필터", "발행", "티저", "게이트", "트랙"] as const;
const DIRECTIONAL_WORDS = ["왼쪽", "오른쪽", "좌측", "우측"] as const;
const SUB_14PX_CLASS_RE = /\btext-(?:xs|\[(?:10|11|12|13)px\])\b/g;

function readRel(relPath: string): string {
  const full = path.resolve(ROOT, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing file: ${relPath}`);
  }
  return fs.readFileSync(full, "utf8");
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");
}

function runStaticChecks(): CheckResult[] {
  const results: CheckResult[] = [];

  // 1. AD-01 Home 4-Doors & 3-State + 4-service identity
  try {
    const home = readRel("src/app/(broker)/broker/_components/BrokerHome4Doors.tsx");
    const identity = readRel("src/lib/ux/workspace-identity.ts");
    const has3State =
      home.includes("pending_approval") &&
      home.includes("resume_draft") &&
      home.includes("empty_first_memo");
    const noBottomNavInHome = !home.includes("WorkspaceBottomNav");
    const orderMatch = identity.match(/WORKSPACE_IDENTITY_ORDER[^=]*=\s*\[([\s\S]*?)\]/);
    const orderText = orderMatch?.[1] ?? "";
    const hasExactly4 =
      orderText.includes('"magazine"') &&
      orderText.includes('"dealcards"') &&
      orderText.includes('"im"') &&
      orderText.includes('"inbox"') &&
      !orderText.includes('"trends"');
    const ok = has3State && noBottomNavInHome && hasExactly4;
    results.push({
      name: "ad01_home_4doors_contract",
      passed: ok,
      detail: `has3State=${has3State}, noBottomNav=${noBottomNavInHome}, strictly4Services=${hasExactly4}`,
    });
  } catch (err) {
    results.push({ name: "ad01_home_4doors_contract", passed: false, detail: String(err) });
  }

  // 2. AD-02 / AD-08 Shell 1-Drawer events & 4-tab bottom nav
  try {
    const shell = readRel("src/components/workspace/WorkspaceShell.tsx");
    const bottomNav = readRel("src/components/workspace/WorkspaceBottomNav.tsx");
    const hasCollapseEv = shell.includes("WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT");
    const hasExpandEv = shell.includes("WORKSPACE_LEFT_RAIL_EXPANDED_EVENT");
    const hasHidePreview = shell.includes("hidePreviewColumn");
    const hasMin53 = bottomNav.includes("min-h-[53px]");
    const noTrendsTab = !/DEFAULT_WORKSPACE_TABS[\s\S]*?trends/.test(bottomNav);
    const ok = hasCollapseEv && hasExpandEv && hasHidePreview && hasMin53 && noTrendsTab;
    results.push({
      name: "ad02_ad08_shell_and_4tab_nav",
      passed: ok,
      detail: `collapseEv=${hasCollapseEv}, expandEv=${hasExpandEv}, hidePreview=${hasHidePreview}, minH53=${hasMin53}, noTrendsTab=${noTrendsTab}`,
    });
  } catch (err) {
    results.push({ name: "ad02_ad08_shell_and_4tab_nav", passed: false, detail: String(err) });
  }

  // 3. AD-04 / AD-05 Dark airlock, memo redaction chips, 10s cancelable approval grace bar
  try {
    const airlock = readRel("src/components/broker/deal-card/PreSendConfirmationSheet.tsx");
    const redaction = readRel("src/lib/deal-card/memo-redaction-chips.ts");
    const inboxEd = readRel("src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx");
    const hasDarkLock = airlock.includes('data-theme-lock="dark"') && airlock.includes("#0F172A");
    const hasRedactedChips = airlock.includes("presend-redacted-token-chips");
    const hasHonestKakao = airlock.includes("카톡에서 대상 선택해 전달");
    const usesValidateBlind = redaction.includes("validateBlindPoints");
    const hasGraceBar =
      inboxEd.includes("approve-grace-bar") &&
      inboxEd.includes("bg-[#1E293B]") &&
      inboxEd.includes('data-theme-lock="dark"');
    const ok = hasDarkLock && hasRedactedChips && hasHonestKakao && usesValidateBlind && hasGraceBar;
    results.push({
      name: "ad04_ad05_airlock_and_redaction",
      passed: ok,
      detail: `darkLock=${hasDarkLock}, redactedChips=${hasRedactedChips}, honestKakao=${hasHonestKakao}, blindSSOT=${usesValidateBlind}, graceBar=${hasGraceBar}`,
    });
  } catch (err) {
    results.push({ name: "ad04_ad05_airlock_and_redaction", passed: false, detail: String(err) });
  }

  // 4. AD-03 / AD-07 Collapsed rails, Trends drawer hygiene, IM 4-line accordion, 다시 올리기
  try {
    const dcPage = readRel("src/app/(broker)/broker/w/dealcards/page.tsx");
    const nlPage = readRel("src/app/(broker)/broker/magazine-editor/page.tsx");
    const imPage = readRel("src/app/(broker)/broker/w/im/page.tsx");
    const imPanels = readRel("src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx");
    const drawerRaw = readRel("src/components/workspace/ContextualMarketTrendsDrawer.tsx");
    const drawerCode = stripComments(drawerRaw);

    const dcCollapsed = /defaultRailCollapsed=\{[^}]*!==\s*"list"/.test(dcPage);
    const nlCollapsed = /defaultRailCollapsed=\{[^}]*!==\s*"list"/.test(nlPage);
    const imCollapsed = /defaultRailCollapsed=\{[^}]*!==\s*"list"/.test(imPage);
    const drawerApi = drawerCode.includes("/api/broker/trends");
    const drawerNoData = drawerCode.includes("자료 없음");
    const drawerForbidden = FORBIDDEN_UI_WORDS.filter((w) => drawerCode.includes(w));
    const drawerDirectional = DIRECTIONAL_WORDS.filter((w) => drawerCode.includes(w));
    const drawerSub14 = Array.from(drawerCode.matchAll(SUB_14PX_CLASS_RE)).map((m) => m[0]);
    const hasImAccordion = imPanels.includes("im-4line-accordion");
    const hasNlRepublish = nlPage.includes('"다시 올리기"');
    const hasImRepublish = imPage.includes('"다시 올리기"');

    const ok =
      dcCollapsed &&
      nlCollapsed &&
      imCollapsed &&
      drawerApi &&
      drawerNoData &&
      drawerForbidden.length === 0 &&
      drawerDirectional.length === 0 &&
      drawerSub14.length === 0 &&
      hasImAccordion &&
      hasNlRepublish &&
      hasImRepublish;

    results.push({
      name: "ad03_ad07_collapsed_rails_accordion_drawer",
      passed: ok,
      detail: `rails=(dc:${dcCollapsed},nl:${nlCollapsed},im:${imCollapsed}), api=${drawerApi}, noData=${drawerNoData}, forbidden=[${drawerForbidden.join(",")}], dir=[${drawerDirectional.join(",")}], sub14=[${drawerSub14.join(",")}], imAcc=${hasImAccordion}, republish=(nl:${hasNlRepublish},im:${hasImRepublish})`,
    });
  } catch (err) {
    results.push({
      name: "ad03_ad07_collapsed_rails_accordion_drawer",
      passed: false,
      detail: String(err),
    });
  }

  // 5. Rule 113: Zero <14px classes & zero coaching placeholders in Wave E1-E3 core files
  try {
    const coreFiles = [
      "src/app/(broker)/broker/_components/BrokerHome4Doors.tsx",
      "src/components/workspace/ContextualMarketTrendsDrawer.tsx",
      "src/components/broker/deal-card/PreSendConfirmationSheet.tsx",
      "src/components/broker/deal-card/PairedMemoTopCard.tsx",
    ];
    const sub14Hits: string[] = [];
    const coachingPlaceholders: string[] = [];

    for (const rel of coreFiles) {
      const code = stripComments(readRel(rel));
      const sub14 = Array.from(code.matchAll(SUB_14PX_CLASS_RE)).map((m) => m[0]);
      if (sub14.length > 0) {
        sub14Hits.push(`${path.basename(rel)}:${sub14.join(",")}`);
      }
      // Allow realistic memo example text on PairedMemoTopCard textarea
      if (rel.endsWith("PairedMemoTopCard.tsx")) continue;
      for (const m of code.matchAll(/placeholder="([^"]+)"/g)) {
        const val = m[1];
        if (/(?:하세요|주세요)\s*[.!]?$/.test(val) || val.length > 48) {
          coachingPlaceholders.push(`${path.basename(rel)}:"${val.slice(0, 32)}"`);
        }
      }
    }
    const ok = sub14Hits.length === 0 && coachingPlaceholders.length === 0;
    results.push({
      name: "rule113_zero_placeholder_instructions",
      passed: ok,
      detail: `sub14Hits=[${sub14Hits.join("; ")}], coachingPlaceholders=[${coachingPlaceholders.join("; ")}]`,
    });
  } catch (err) {
    results.push({
      name: "rule113_zero_placeholder_instructions",
      passed: false,
      detail: String(err),
    });
  }

  // 6. Rule 116: Governance doc exists and indexed in .agents/AGENTS.md
  try {
    const rule19 = readRel(".agents/rules/19-hyper-essentialism-governance.md");
    const index = readRel(".agents/AGENTS.md");
    const hasRules =
      rule19.includes("### 113.") &&
      rule19.includes("### 114.") &&
      rule19.includes("### 115.") &&
      rule19.includes("### 116.");
    const indexed = index.includes("19-hyper-essentialism-governance.md");
    const ok = hasRules && indexed;
    results.push({
      name: "rule116_governance_rule_present",
      passed: ok,
      detail: `hasRules113to116=${hasRules}, indexedInAgentsMd=${indexed}`,
    });
  } catch (err) {
    results.push({ name: "rule116_governance_rule_present", passed: false, detail: String(err) });
  }

  // 7. s07: No detached Supabase client methods (prevents `reading 'rest'` TypeError in prod crons/APIs)
  try {
    const detachedRe = /(?:const|let|var)\s+\w+\s*=\s*(?:supabase|sb|client|adminClient|serviceClient)\.(?:from|rpc|auth)\b(?!\s*\()/;
    const hits: string[] = [];
    const walkSrc = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "tests" || entry.name === "__tests__" || entry.name === "node_modules") continue;
          walkSrc(full);
        } else if (/\.(?:ts|tsx|mts)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
          const code = stripComments(fs.readFileSync(full, "utf8"));
          const lines = code.split(/\r?\n/);
          for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            if (detachedRe.test(line) && !line.includes(".bind(")) {
              hits.push(`${path.relative(ROOT, full)}:${i + 1}`);
            }
          }
        }
      }
    };
    walkSrc(path.resolve(ROOT, "src"));
    results.push({
      name: "s07_no_detached_supabase_methods",
      passed: hits.length === 0,
      detail: hits.length === 0 ? "hits=[]" : `hits=[${hits.slice(0, 8).join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s07_no_detached_supabase_methods", passed: false, detail: String(err) });
  }

  // 8. s08: No unguarded `vacancy === 0 ? '전층 만실'` in IM/PPTX renderers
  try {
    const a22 = stripComments(readRel("src/domain/building/mobile-im/pptx/archetypes/a22-stacking-plan.ts"));
    const hasGuard = a22.includes("allFloorsUnconfirmed");
    const unguardedHit = /vacancyVal\s*===\s*0\s*\?\s*['"]전층\s*만실/.test(a22) && !a22.includes("allFloorsUnconfirmed\n    ?");
    const ok = hasGuard && !unguardedHit;
    results.push({
      name: "s08_no_unguarded_zero_vacancy_mansil",
      passed: ok,
      detail: `hasAllFloorsUnconfirmedGuard=${hasGuard}, unguardedHit=${unguardedHit}`,
    });
  } catch (err) {
    results.push({ name: "s08_no_unguarded_zero_vacancy_mansil", passed: false, detail: String(err) });
  }

  // 9. s09: No raw `(/ 10000).toFixed(...)억` currency division in active IM/PPTX/PDF/export renderers
  try {
    const targets = [
      "src/domain/building/mobile-im/pptx/binder/posture-builders.ts",
      "src/domain/building/mobile-im/loan-simulation.ts",
      "src/app/api/public/im-lite/[buildingId]/export/route.ts",
      "src/app/(public)/im-lite/[buildingId]/fetch-im-data.ts",
      "src/domain/building/mobile-im/pdf/slides/yield-slide.ts",
      "src/app/(broker)/broker/w/im/page.tsx",
    ];
    const rawDivRe = /\/\s*10_?000\s*\)\.toFixed\([^)]+\)[^\n]{0,16}억/;
    const hits: string[] = [];
    for (const rel of targets) {
      const code = stripComments(readRel(rel));
      const lines = code.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (rawDivRe.test(lines[i])) {
          hits.push(`${path.basename(rel)}:${i + 1}`);
        }
      }
    }
    results.push({
      name: "s09_no_sub_eok_raw_division",
      passed: hits.length === 0,
      detail: hits.length === 0 ? "hits=[]" : `hits=[${hits.join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s09_no_sub_eok_raw_division", passed: false, detail: String(err) });
  }

  // 10. s10: No public IM `Cap Rate (` / `총임대...순영업(NOI)` / forced `기존 임대차계약 포괄 승계`
  try {
    const hero = stripComments(readRel("src/app/(public)/im-lite/[buildingId]/hero-card.tsx"));
    const exp = stripComments(readRel("src/app/api/public/im-lite/[buildingId]/export/route.ts"));
    const norm = stripComments(readRel("src/domain/building/mobile-im/terminology-normalizer.ts"));
    const hits: string[] = [];
    if (/Cap Rate\s*\(/.test(hero)) hits.push("hero-card:CapRate");
    if (/총임대.*순영업\(NOI\)/.test(exp)) hits.push("export:GrossAndNoi");
    if (norm.includes("기존 임대차계약 포괄 승계")) hits.push("terminology-normalizer:hardcoded_lease_handover");
    results.push({
      name: "s10_no_public_im_cap_rate_label",
      passed: hits.length === 0,
      detail: hits.length === 0 ? "hits=[]" : `hits=[${hits.join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s10_no_public_im_cap_rate_label", passed: false, detail: String(err) });
  }

  // 11. s11: No primary title/address single-line truncate/line-clamp-1 clip regressions (F-20 / PRED-08)
  try {
    const guardedRules: Array<{ rel: string; label: string; forbidden: RegExp }> = [
      {
        rel: "src/app/(broker)/broker/w/im/_components/ImFullscreenModal.tsx",
        label: "ImFullscreenModal:h3_truncate",
        forbidden: /<h3[^>]*\btruncate\b/,
      },
      {
        rel: "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
        label: "InboxEditorColumn:deal_title_truncate",
        forbidden: /className="[^"]*\btruncate\b[^"]*">\{deal\.title\}/,
      },
      {
        rel: "src/components/magazine/viewer-sections.tsx",
        label: "viewer-sections:tx_dong_truncate",
        forbidden: /max-w-\[140px\]\s+truncate[^>]*>\{tx\.dong/,
      },
      {
        rel: "src/components/magazine/viewer-sections.tsx",
        label: "viewer-sections:report_title_line_clamp_1",
        forbidden: /line-clamp-1[^>]*>\{r\.title\}/,
      },
      {
        rel: "src/app/(broker)/broker/magazine-editor/_components/EditionListSidebar.tsx",
        label: "EditionListSidebar:headline_truncate",
        forbidden: /className="[^"]*\b(?:truncate|line-clamp-1)\b[^"]*">\{[^}]*headline/,
      },
      {
        rel: "src/components/magazine-editor/EditionAirtableList.tsx",
        label: "EditionAirtableList:headline_truncate",
        forbidden: /className="[^"]*\b(?:truncate|line-clamp-1)\b[^"]*">\{[^}]*headline/,
      },
      {
        rel: "src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx",
        label: "ImListSidebar:title_truncate",
        forbidden: /className="[^"]*\btruncate\b[^"]*"\s*>\s*\{sanitizeImListTitle\(item\.title\)\}/,
      },
      {
        rel: "src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx",
        label: "mobile-im-viewer:header_title_truncate",
        forbidden: /className="text-\[14\.5px\][^"]*\btruncate\b[^"]*">\s*\{String\(headerDisplayTitle/,
      },
      {
        rel: "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
        label: "InboxEditorColumn:pending_gate_target_truncate",
        forbidden: /data-testid="inbox-pending-gate-target"\s+className="[^"]*\btruncate\b/,
      },
      {
        rel: "src/app/(broker)/broker/magazine-editor/_components/EditionListSidebar.tsx",
        label: "EditionListSidebar:current_issue_label_truncate",
        forbidden: /data-testid="current-issue-label"\s+className="[^"]*\btruncate\b/,
      },
    ];
    const hits: string[] = [];
    for (const rule of guardedRules) {
      const code = stripComments(readRel(rule.rel));
      if (rule.forbidden.test(code)) {
        hits.push(rule.label);
      }
    }
    results.push({
      name: "s11_no_primary_title_truncate_clip",
      passed: hits.length === 0,
      detail: hits.length === 0 ? "hits=[]" : `hits=[${hits.join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s11_no_primary_title_truncate_clip", passed: false, detail: String(err) });
  }

  // 12. s12: PublicBottomNav must hide on recipient & short-link routes (R-18 / PRED2-05)
  try {
    const navCode = stripComments(readRel("src/components/layout/PublicBottomNav.tsx"));
    const requiredPrefixes = ["/dc/", "/im-lite/", "/s/", "/m/", "/im/", "/magazine/"];
    const missing = requiredPrefixes.filter((p) => !navCode.includes(`pathname.startsWith("${p}")`));
    results.push({
      name: "s12_public_bottom_nav_hides_short_links",
      passed: missing.length === 0,
      detail: missing.length === 0 ? "missing=[]" : `missing=[${missing.join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s12_public_bottom_nav_hides_short_links", passed: false, detail: String(err) });
  }

  // 13. s13: No untyped `any[]` pockets in core IM/PPTX/PDF floor-lease & rent-roll paths (IMP-008)
  try {
    const imp008Targets = [
      "src/lib/im-lite/quick-generate/floor-area-synthesizer.ts",
      "src/lib/im-lite/quick-generate/document-payload-and-persistence.ts",
      "src/lib/im-lite/quick-generate/existing-building-resolver.ts",
      "src/lib/im-lite/quick-generate/photo-storage-offload.ts",
      "src/domain/building/mobile-im/pptx/binder/land-rentroll-binder.ts",
      "src/domain/building/mobile-im/pptx/binder/rent-roll-table-builder.ts",
      "src/domain/building/mobile-im/pptx/binder/premium-binders.ts",
      "src/domain/building/mobile-im/pptx/binder/yield-summary-binder.ts",
      "src/domain/building/mobile-im/broker-extras.ts",
      "src/domain/building/mobile-im/im-section-generator.ts",
      "src/domain/building/mobile-im/pdf/slides/rentroll-slide.ts",
    ];
    const anyArrayRe = /\bany\s*\[\s*\]/;
    const hits: string[] = [];
    for (const rel of imp008Targets) {
      const code = stripComments(readRel(rel));
      const lines = code.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (anyArrayRe.test(lines[i])) {
          hits.push(`${path.basename(rel)}:${i + 1}`);
        }
      }
    }
    results.push({
      name: "s13_no_untyped_floor_lease_any",
      passed: hits.length === 0,
      detail: hits.length === 0 ? "hits=[]" : `hits=[${hits.slice(0, 12).join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s13_no_untyped_floor_lease_any", passed: false, detail: String(err) });
  }

  // 14. s14: No raw UTC `.slice(0, 10)` in deliverable/cover/publish-date paths (PRED3-01 / IMP-006)
  try {
    const collectFiles = (relDir: string, exts: RegExp): string[] => {
      const fullDir = path.resolve(ROOT, relDir);
      if (!fs.existsSync(fullDir)) return [];
      const out: string[] = [];
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === "tests" || entry.name === "__tests__" || entry.name === "_archive") continue;
            walk(full);
          } else if (exts.test(entry.name) && !/\.test\./.test(entry.name)) {
            out.push(path.relative(ROOT, full).replace(/\\/g, "/"));
          }
        }
      };
      walk(fullDir);
      return out;
    };
    const deliverableFiles = Array.from(
      new Set([
        "src/domain/building/mobile-im/pdf/basic-im-vector-html.ts",
        "src/app/(broker)/broker/w/im/page.tsx",
        "src/components/magazine-editor/analytics/EditionComparisonTable.tsx",
        "src/components/dashboard/MorningIntelligence.tsx",
        ...collectFiles("src/domain/building/mobile-im/pdf/slides", /\.ts$/),
        ...collectFiles("src/domain/building/mobile-im/pptx/binder", /\.ts$/),
        ...collectFiles("src/app/(public)/im-lite", /\.(?:ts|tsx)$/),
        ...collectFiles("src/app/(public)/dc", /\.(?:ts|tsx)$/),
      ]),
    );
    const rawUtcSliceRe =
      /(?:new Date\(\s*\)\.toISOString\(\)|new Date\((?!.*(?:\+\s*9\s*\*|kst|KST|Date\.UTC))[^)]*\)\.toISOString\(\)|(?:created_at|published_at|issued_at|updated_at)\??)\.slice\(\s*0\s*,\s*10\s*\)/;
    const hits: string[] = [];
    for (const rel of deliverableFiles) {
      const code = stripComments(readRel(rel));
      const lines = code.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        if (rawUtcSliceRe.test(lines[i])) {
          hits.push(`${path.basename(rel)}:${i + 1}`);
        }
      }
    }
    results.push({
      name: "s14_no_raw_utc_slice_in_deliverables",
      passed: hits.length === 0,
      detail: hits.length === 0 ? "hits=[]" : `hits=[${hits.slice(0, 12).join(", ")}]`,
    });
  } catch (err) {
    results.push({ name: "s14_no_raw_utc_slice_in_deliverables", passed: false, detail: String(err) });
  }

  // 15. s15: Pillar 3 Single Source of Render (canonical-im-render-model) & x1.3 walk circle SSOT
  try {
    const consumers = [
      "src/domain/building/mobile-im/workspace-ai-enhancer.ts",
      "src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx",
      "src/domain/building/pptx-studio/studio-service.ts",
      "src/domain/building/mobile-im/pptx/binder/land-rentroll-binder.ts",
      "src/domain/building/mobile-im/pptx/binder/building-overview-binder.ts",
      "src/domain/building/mobile-im/pdf/slides/cover-slide.ts",
    ];
    const missingImport = consumers
      .filter((rel) => !readRel(rel).includes("canonical-im-render-model"))
      .map((rel) => path.basename(rel));
    const overlayCode = stripComments(
      readRel("src/domain/building/mobile-im/pptx/utils/location-map-overlay.ts"),
    );
    const hasWalkMinutesOf = overlayCode.includes("walkMinutesOf");
    const hasLegacyMul80 = /walkMinutes\s*\*\s*80|radiusM\s*=\s*minutes\s*\*\s*80/.test(overlayCode);
    const ok = missingImport.length === 0 && hasWalkMinutesOf && !hasLegacyMul80;
    results.push({
      name: "s15_canonical_im_render_model_and_walk_detour_ssot",
      passed: ok,
      detail: `missingImport=[${missingImport.join(", ")}], hasWalkMinutesOf=${hasWalkMinutesOf}, hasLegacyMul80=${hasLegacyMul80}`,
    });
  } catch (err) {
    results.push({
      name: "s15_canonical_im_render_model_and_walk_detour_ssot",
      passed: false,
      detail: String(err),
    });
  }

  return results;
}

async function waitPageSettled(page: Page): Promise<void> {
  for (let i = 0; i < 14; i++) {
    const busy = await page
      .evaluate(() => /불러오는 중|목록 확인 중|확인 중\.\.\./.test(document.body?.innerText || ""))
      .catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(500);
}

async function setFontScale(page: Page, baseUrl: string, scale: "normal" | "xlarge"): Promise<void> {
  await page.addInitScript((s) => {
    try {
      window.localStorage.setItem("credeal-workspace-font-scale-v1", s);
      window.localStorage.setItem("cre-font-scale", s);
    } catch {
      // ignore
    }
    if (document.documentElement) {
      document.documentElement.dataset.fontScale = s;
    }
  }, scale);
  if (page.url().startsWith(baseUrl)) {
    await page.evaluate((s) => {
      try {
        window.localStorage.setItem("credeal-workspace-font-scale-v1", s);
        window.localStorage.setItem("cre-font-scale", s);
      } catch {
        // ignore
      }
      document.documentElement.dataset.fontScale = s;
    }, scale);
  }
}

async function measureSurface(page: Page, forbiddenWords: readonly string[]) {
  return page.evaluate((words) => {
    const overflowPx = Math.max(
      0,
      Math.round(document.documentElement.scrollWidth - window.innerWidth),
    );
    const rootFontSizePx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

    const buttons = Array.from(document.querySelectorAll("button, a[role='button']"));
    const blueButtons = buttons.filter((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
      const bg = cs.backgroundColor.replace(/\s+/g, "");
      return bg === "rgb(29,78,216)" || bg === "rgb(30,64,175)";
    });
    const primaryHeights = blueButtons.map((el) => Math.round(el.getBoundingClientRect().height));
    const primaryCtaMinHeightPx = primaryHeights.length > 0 ? Math.min(...primaryHeights) : null;

    const mainRoot = document.querySelector("main") || document.body;
    const actionCandidates = Array.from(
      mainRoot.querySelectorAll("textarea, input[type='text'], input[type='search'], button, a[href]"),
    ).filter((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
    });
    const firstActionY =
      actionCandidates.length > 0
        ? Math.round(actionCandidates[0].getBoundingClientRect().top)
        : null;

    const smallTargetCount = Array.from(mainRoot.querySelectorAll("button, a[href]")).filter((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
      return rect.height > 0 && rect.height < 44;
    }).length;

    const bodyText = (document.body?.innerText || "").trim();
    const visibleCharCountNoSpace = bodyText.replace(/\s+/g, "").length;
    const forbiddenWordHits = words.filter((w) => bodyText.includes(w));

    return {
      overflowPx,
      rootFontSizePx,
      bluePrimaryCtaCount: blueButtons.length,
      primaryCtaMinHeightPx,
      firstActionY,
      smallTargetCount,
      forbiddenWordHits,
      visibleCharCountNoSpace,
    };
  }, forbiddenWords);
}

async function runLiveAudit(): Promise<number> {
  const baseUrl = (process.env.CREDEAL_BASE_URL || "https://www.credeal.net").replace(/\/$/, "");
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for --live audit");
  }

  const outDir = path.resolve(ROOT, ".data/qa-essentialism-e4");
  fs.mkdirSync(outDir, { recursive: true });

  const sb = createClient(sbUrl, sbKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ts = Date.now();
  const testEmail = `e2e-essentialism-${ts}@credeal.test`;
  const testPassword = `Ess!${ts}Aa`;
  let userId = "";
  let browser: Browser | null = null;
  const metrics: LiveSurfaceMetric[] = [];
  const pageErrors: string[] = [];

  try {
    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email: testEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { role: "broker" },
    });
    if (createErr || !created?.user?.id) {
      throw new Error(`createUser failed: ${createErr?.message || "no id"}`);
    }
    userId = created.user.id;
    console.log(`🆕 Disposable audit broker: ${testEmail} (${userId})`);

    await sb.from("profiles").upsert(
      {
        id: userId,
        role: "broker",
        display_name: "감산점검중개인",
        company: "점검중개사무소",
        phone: "02-555-0199",
      },
      { onConflict: "id" },
    );

    browser = await chromium.launch({ headless: true });

    const captureGroup = async (params: {
      group: LiveSurfaceMetric["group"];
      viewport: { width: number; height: number };
      fontScale: "normal" | "xlarge";
      routes: Array<{ id: string; label: string; route: string; openTrendsDrawer?: boolean }>;
      sheetFile: string;
      cellW: number;
      cellH: number;
    }) => {
      const { data: linkData, error: linkErr } = await sb.auth.admin.generateLink({
        type: "magiclink",
        email: testEmail,
        options: { redirectTo: `${baseUrl}/auth/callback?next=/broker` },
      });
      if (linkErr || !linkData?.properties?.hashed_token) {
        throw new Error(`generateLink failed for ${params.group}: ${linkErr?.message || "missing hashed_token"}`);
      }
      const callbackUrl = `${baseUrl}/auth/callback?token_hash=${encodeURIComponent(
        linkData.properties.hashed_token,
      )}&type=magiclink&next=/broker`;

      const ctx: BrowserContext = await browser!.newContext({
        viewport: params.viewport,
        locale: "ko-KR",
      });
      const page = await ctx.newPage();
      page.on("pageerror", (err) => pageErrors.push(`[${params.group}] ${err.message}`));
      await setFontScale(page, baseUrl, params.fontScale);

      // Establish authenticated session once per context
      await page.goto(callbackUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
      await waitPageSettled(page);
      if (page.url().includes("/login")) {
        throw new Error(`Auth failed for ${params.group}: ${page.url()}`);
      }

      const cells: Array<{ pngPath: string }> = [];
      for (const target of params.routes) {
        const targetUrl = `${baseUrl}${target.route}`;
        const screenshotPath = path.join(outDir, `${target.id}.png`);
        try {
          await page.goto(targetUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
          await waitPageSettled(page);
          await page.evaluate((s) => {
            document.documentElement.dataset.fontScale = s;
          }, params.fontScale);
          await page.waitForTimeout(250);

          let drawerOpened: boolean | undefined;
          if (target.openTrendsDrawer) {
            const btn = page.locator('[data-testid="im-open-trends-drawer-btn"]');
            const visible = await btn.isVisible().catch(() => false);
            if (visible) {
              await btn.click();
              await page
                .locator('[data-testid="contextual-trends-drawer"]')
                .waitFor({ state: "visible", timeout: 8_000 })
                .catch(() => {});
              await page.waitForTimeout(900);
              drawerOpened = await page
                .locator('[data-testid="contextual-trends-drawer"]')
                .isVisible()
                .catch(() => false);
            } else {
              drawerOpened = false;
            }
          }

          await page.screenshot({ path: screenshotPath, fullPage: false });
          cells.push({ pngPath: screenshotPath });

          const m = await measureSurface(page, FORBIDDEN_UI_WORDS);
          metrics.push({
            id: target.id,
            group: params.group,
            label: target.label,
            url: page.url(),
            viewport: params.viewport,
            fontScale: params.fontScale,
            screenshotFile: path.basename(screenshotPath),
            ...m,
            ...(target.openTrendsDrawer ? { drawerOpened } : {}),
          });
          console.log(
            `📸 [${target.id}] overflow=${m.overflowPx}px root=${m.rootFontSizePx}px blueCTA=${m.bluePrimaryCtaCount} minH=${m.primaryCtaMinHeightPx ?? "-"} firstY=${m.firstActionY ?? "-"} small=${m.smallTargetCount} forbidden=[${m.forbiddenWordHits.join(",")}]${
              target.openTrendsDrawer ? ` drawer=${drawerOpened}` : ""
            }`,
          );
        } catch (err) {
          metrics.push({
            id: target.id,
            group: params.group,
            label: target.label,
            url: targetUrl,
            viewport: params.viewport,
            fontScale: params.fontScale,
            screenshotFile: path.basename(screenshotPath),
            overflowPx: 0,
            rootFontSizePx: 0,
            bluePrimaryCtaCount: 0,
            primaryCtaMinHeightPx: null,
            firstActionY: null,
            smallTargetCount: 0,
            forbiddenWordHits: [],
            visibleCharCountNoSpace: 0,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      await composeContactSheetPng({
        cells,
        outFile: path.join(outDir, params.sheetFile),
        columns: 3,
        cellWidth: params.cellW,
        cellHeight: params.cellH,
      });

      await ctx.close();
    };

    const base5 = [
      { route: "/broker", label: "홈" },
      { route: "/broker/w/newsletter", label: "부동산뉴스" },
      { route: "/broker/w/dealcards", label: "딜카드" },
      { route: "/broker/w/im", label: "제안서(IM)" },
      { route: "/broker/w/inbox", label: "고객 소통" },
    ];

    await captureGroup({
      group: "desktop_1440",
      viewport: { width: 1440, height: 900 },
      fontScale: "normal",
      routes: [
        ...base5.map((r) => ({
          id: `d1440-${r.route.split("/").pop() || "home"}`,
          label: `PC 1440 · ${r.label}`,
          route: r.route,
        })),
        {
          id: "d1440-im-trends-drawer",
          label: "PC 1440 · IM + 시장동향 서랍",
          route: "/broker/w/im",
          openTrendsDrawer: true,
        },
      ],
      sheetFile: "sheet-1-desktop-1440-5spaces-and-drawer.png",
      cellW: 720,
      cellH: 450,
    });

    await captureGroup({
      group: "mobile_390_17px",
      viewport: { width: 390, height: 844 },
      fontScale: "normal",
      routes: base5.map((r) => ({
        id: `m390-17-${r.route.split("/").pop() || "home"}`,
        label: `모바일 17px · ${r.label}`,
        route: r.route,
      })),
      sheetFile: "sheet-2-mobile-390-17px.png",
      cellW: 390,
      cellH: 844,
    });

    await captureGroup({
      group: "mobile_390_21px",
      viewport: { width: 390, height: 844 },
      fontScale: "xlarge",
      routes: base5.map((r) => ({
        id: `m390-21-${r.route.split("/").pop() || "home"}`,
        label: `모바일 21px · ${r.label}`,
        route: r.route,
      })),
      sheetFile: "sheet-3-mobile-390-21px-senior.png",
      cellW: 390,
      cellH: 844,
    });

    const report = {
      schemaVersion: "cre-essentialism-e4-audit/1.0",
      evaluatedAt: new Date().toISOString(),
      baseUrl,
      pageErrors,
      metrics,
    };
    fs.writeFileSync(path.join(outDir, "audit-report.json"), JSON.stringify(report, null, 2), "utf8");

    const mdLines = [
      "# CREDEAL Wave E4 Hyper-Essentialism Live Evidence Bundle",
      `- Base URL: ${baseUrl}`,
      `- Evaluated At: ${report.evaluatedAt}`,
      `- Page Errors: ${pageErrors.length}`,
      "",
      "| ID | Surface | Viewport | Scale | Overflow | Root | Blue CTA | MinH | FirstY | Small<44 | Chars | Forbidden | Error |",
      "|:---|:---|:---|:---|---:|---:|---:|---:|---:|---:|---:|:---|:---|",
      ...metrics.map(
        (m) =>
          `| ${m.id} | ${m.label} | ${m.viewport.width}x${m.viewport.height} | ${m.fontScale} | ${m.overflowPx}px | ${m.rootFontSizePx}px | ${m.bluePrimaryCtaCount} | ${m.primaryCtaMinHeightPx ?? "-"} | ${m.firstActionY ?? "-"} | ${m.smallTargetCount} | ${m.visibleCharCountNoSpace} | ${m.forbiddenWordHits.join(",") || "-"} | ${m.error || (m.drawerOpened === false ? "drawer_not_opened" : "-")} |`,
      ),
    ];
    fs.writeFileSync(path.join(outDir, "evidence-bundle.md"), mdLines.join("\n") + "\n", "utf8");

    const promptLines = [
      "# CREDEAL Round 2 Hyper-Essentialism 시각·인지 재심의 요청",
      "",
      "첨부된 3장의 콘택트 시트(`sheet-1-desktop-1440-5spaces-and-drawer.png`, `sheet-2-mobile-390-17px.png`, `sheet-3-mobile-390-21px-senior.png`)와 `evidence-bundle.md`를 기준으로 5대 공간(홈·부동산뉴스·딜카드·제안서(IM)·고객 소통)을 감산(Hyper-Essentialism) 관점으로 재심의해 주세요.",
      "",
      "## 채점 기준 (각 1~5점, 비보상 최저점 기준)",
      "1. **고정 문구 절제 및 여백 비율** (설명 부제 0, 서교석 스케치 수준 단순성)",
      "2. **4대 공간 문법 일관성** (`1-Drawer-at-a-Time`, `시장동향` 서랍, `다시 올리기` 통일)",
      "3. **시니어 모바일 기하(`390×844 @ 17px/21px`)** (가로 넘침 0px, 첫 작업 시작 높이, 56px 단일 파란 버튼)",
      "4. **안전·정직성 UX** (먹칠 블라인드, 다크 에어락, 자료 없음 정직 표기, 금지어 0건)",
      "",
      "## 출력 형식",
      "- 공간별 점수(1~5점)와 **가장 먼저 덜어낼 군더더기 Top 5**(파일/화면/문구 인용 포함)를 간결한 표로 회신해 주세요.",
    ];
    fs.writeFileSync(path.join(outDir, "prompt-3llm-round2.md"), promptLines.join("\n") + "\n", "utf8");

    const hasOverflow = metrics.some((m) => m.overflowPx > 0);
    const hasForbidden = metrics.some((m) => m.forbiddenWordHits.length > 0);
    const hasSurfaceError = metrics.some((m) => Boolean(m.error));
    const failed = pageErrors.length > 0 || hasOverflow || hasForbidden || hasSurfaceError;
    console.log(
      `\n${failed ? "❌" : "✅"} Live audit complete: surfaces=${metrics.length}, pageErrors=${pageErrors.length}, overflowHits=${metrics.filter((m) => m.overflowPx > 0).length}, forbiddenHits=${metrics.filter((m) => m.forbiddenWordHits.length > 0).length}, errors=${metrics.filter((m) => Boolean(m.error)).length}`,
    );
    return failed ? 1 : 0;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (userId) {
      try {
        await sb.from("im_share_links").delete().eq("broker_id", userId);
        await sb.from("gate_requests").delete().eq("requester_id", userId);
        await sb.from("magazine_issues").delete().eq("broker_id", userId);
        await sb.from("magazine_editions").delete().eq("broker_user_id", userId);
        await sb.from("magazine_subscribers").delete().eq("broker_id", userId);
        await sb.from("workspace_items").delete().eq("owner_id", userId);
        await sb.from("activity_events").delete().or(`actor_id.eq.${userId},broker_id.eq.${userId}`);
        await sb.from("broker_memos").delete().eq("user_id", userId);
        await sb.from("building_ssot_lite").delete().eq("owner_id", userId);
        await sb.from("buildings").delete().eq("owner_id", userId);
        await sb.from("broker_profiles").delete().eq("user_id", userId);
        await sb.from("profiles").delete().eq("id", userId);
        await sb.auth.admin.deleteUser(userId);
      } catch (err) {
        console.error("CLEANUP ERROR:", err);
      }
      const [rWs, rBld, rEd, rBp, rPr] = await Promise.all([
        sb.from("workspace_items").select("id", { count: "exact", head: true }).eq("owner_id", userId),
        sb.from("building_ssot_lite").select("id", { count: "exact", head: true }).eq("owner_id", userId),
        sb.from("magazine_editions").select("id", { count: "exact", head: true }).eq("broker_user_id", userId),
        sb.from("broker_profiles").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
        sb.from("profiles").select("id", { count: "exact", head: true }).eq("id", userId),
      ]);
      const residual = (rWs.count || 0) + (rBld.count || 0) + (rEd.count || 0) + (rBp.count || 0) + (rPr.count || 0);
      console.log(`🧹 Cleanup residualRows=${residual} (ws=${rWs.count}, bld=${rBld.count}, ed=${rEd.count}, bp=${rBp.count}, pr=${rPr.count})`);
      if (residual > 0) {
        process.exitCode = 1;
      }
    }
  }
}

async function main() {
  const isLive = process.argv.includes("--live");
  console.log("=== qa:essentialism:audit ===");
  const staticResults = runStaticChecks();
  for (const r of staticResults) {
    console.log(`[${r.passed ? "PASS" : "FAIL"}] ${r.name}: ${r.detail}`);
  }
  const passedCount = staticResults.filter((r) => r.passed).length;
  if (passedCount !== staticResults.length) {
    console.error(`ESSENTIALISM_AUDIT_FAIL: ${passedCount}/${staticResults.length} static checks passed`);
    process.exit(1);
  }
  console.log(`ESSENTIALISM_AUDIT_PASS: ${passedCount}/${staticResults.length} static checks passed`);

  if (isLive) {
    const code = await runLiveAudit();
    if (code !== 0) {
      process.exit(code);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
