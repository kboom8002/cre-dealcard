#!/usr/bin/env npx tsx
/**
 * @file scripts/qa/run-empirical-uat-ppgt.ts
 * @description 5-Axis MECE Evolutionary PPGT Runner for the 4 Empirical Archetypes:
 *   - EMP-QA-IOS    (390x844, 16px & 21px xlarge, 5-space stateful traversal + chrome/back/popover physics)
 *   - EMP-BRK-BYOD  (Dirty BYOD 8-seed domain + L3 deliverable parity + IM preview/map/cadastral probe)
 *   - EMP-DAY0-NEW  (0-item Day-0 progressive disclosure & zero empty dead-ends)
 *   - EMP-RCV-KAKAO (Kakao In-App 390x760 xlarge /dc & /im-lite + OG 300x157 thumbnail readability)
 *
 * Guarantees (Rules 84, 98, 101–104):
 * - Zero paid LLM calls (deterministic R1 + R2 + P-Score only).
 * - Strict sandbox isolation: asserts `e2e-playwright@credeal.test` for ALL auth flows,
 *   and aborts/intercepts any mutating POST/PATCH/PUT/DELETE requests after auth completes.
 * - Lazy-image settle scroll before measuring `brokenImgCount` (captures exact `brokenImgSrcs`).
 * - Every metric that reduces R1/R2 emits a concrete `UxDetectedIssue` so `rankedBacklog` is honest.
 * - Strictly separates Observed vs Unobserved verification boundaries (never prints fake 5.00 for unprobed runs).
 */

import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  type BrokerUxDomProbeMetrics,
  type UxDetectedIssue,
} from "../../src/lib/qa/broker-ux-ppgt-loop";
import {
  EMP_UAT_ARCHETYPES,
  rankEmpiricalDefectBacklog,
  scoreEmpiricalArchetypeRun,
  validateEmpiricalArchetypes,
  verifyEmpiricalExtendedNegativeControls,
  verifyEmpiricalNegativeControls,
  type EmpiricalArchetypeScoreResult,
} from "../../src/lib/qa/empirical-uat-ppgt-archetypes";
import {
  DIRTY_BYOD_SEEDS,
  validateDirtyByodCorpusNoPii,
} from "../../src/lib/qa/dirty-byod-adversarial-corpus";
import {
  probeKakaoOgThumbnailBuffer,
  runDirtyByodDomainProbes,
  type KakaoOgProbeResult,
} from "../../src/lib/qa/ppgt-deliverable-l3-probes";

const ROOT_DIR = process.cwd();
const SANDBOX_EMAIL = "e2e-playwright@credeal.test";
const KAKAO_MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.2";
const DEV_ARTIFACT_LEAK_RE = /\[GT-UAT-[^\]]*\]|\bv11\.5\b|UAT\s*한\s*줄\s*피드백|\bTODO_DEV\b/;
const POISON_TOKEN_RE = /\b(?:NaN|undefined|\[object Object\])\b/;
const BANNED_LEXICON_RE = /60대\s*자산가님|부자\s*고객님/;
const LOCAL_PORT = Number(process.env.PPGT_EMP_PORT || 3133);

interface CliOptions {
  mode: "fast" | "full";
  baseUrlOverride: string | null;
}

function parseCliOptions(): CliOptions {
  const args = process.argv.slice(2);
  let mode: "fast" | "full" = "full";
  let baseUrlOverride: string | null = null;
  for (const a of args) {
    if (a === "--mode=fast") mode = "fast";
    else if (a === "--mode=full") mode = "full";
    else if (a.startsWith("--base-url=")) baseUrlOverride = a.slice("--base-url=".length).replace(/\/+$/, "");
  }
  return { mode, baseUrlOverride };
}

function assertTestSessionIsolation(authPath: string): { ok: boolean; reason?: string; email?: string } {
  if (!fs.existsSync(authPath)) {
    return { ok: false, reason: `missing_auth_state:${authPath}` };
  }
  try {
    const raw = fs.readFileSync(authPath, "utf8");
    const parsed = JSON.parse(raw) as {
      cookies?: Array<{ name: string; value: string }>;
    };
    const serialized = JSON.stringify(parsed);
    let decodedEmail: string | null = null;
    for (const cookie of parsed.cookies ?? []) {
      if (!cookie.name.includes("auth-token")) continue;
      const val = cookie.value.startsWith("base64-") ? cookie.value.slice("base64-".length) : cookie.value;
      try {
        const text = Buffer.from(val, "base64").toString("utf8");
        const m = text.match(/"email"\s*:\s*"([^"]+)"/);
        if (m) decodedEmail = m[1];
      } catch {
        // ignore chunked cookie piece
      }
    }
    if (!decodedEmail && serialized.includes(SANDBOX_EMAIL)) {
      decodedEmail = SANDBOX_EMAIL;
    }
    if (decodedEmail && decodedEmail !== SANDBOX_EMAIL) {
      return { ok: false, reason: `sandbox_violation_email:${decodedEmail}`, email: decodedEmail };
    }
    return { ok: true, email: decodedEmail ?? SANDBOX_EMAIL };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

async function loginSandboxInMemory(page: Page, baseUrl: string): Promise<{ ok: boolean; reason?: string }> {
  const email = (process.env.E2E_TEST_EMAIL ?? "").trim();
  const password = process.env.E2E_TEST_PASSWORD ?? "";
  if (!email || !password) {
    return { ok: false, reason: "missing_E2E_TEST_EMAIL_or_PASSWORD" };
  }
  if (email !== SANDBOX_EMAIL) {
    throw new Error(`[PPGT-EMP-SANDBOX-VIOLATION] Refusing non-sandbox login email: ${email}`);
  }
  try {
    await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle", timeout: 30_000 });
    await page.locator("#email").waitFor({ state: "visible", timeout: 20_000 });
    await page.waitForTimeout(400);
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "로그인" }).click();
    await page.waitForURL("**/broker**", { timeout: 30_000 });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

async function resolvePublicSeedUrls(): Promise<{ dcPath: string; imPath: string; dealId: string }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return { dcPath: "", imPath: "", dealId: "" };
  }
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let dcPath = "";
  let imPath = "";
  let dealId = "";

  const { data: dcDoc } = await admin
    .from("document_objects")
    .select("building_id")
    .eq("status", "published")
    .eq("document_type", "blind_teaser")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (dcDoc?.building_id) {
    dealId = String(dcDoc.building_id).trim();
    dcPath = `/dc/${dealId}`;
  }

  const { data: linkRow } = await admin
    .from("im_share_links")
    .select("building_id, token")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (linkRow?.building_id && linkRow?.token) {
    imPath = `/im-lite/${linkRow.building_id}?token=${encodeURIComponent(String(linkRow.token))}`;
  }

  return { dcPath, imPath, dealId };
}

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms`);
}

async function installReadOnlyGuard(context: BrowserContext, counter: { blocked: number }) {
  await context.route("**/*", (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const url = req.url();
    const isMutating = method === "POST" || method === "PATCH" || method === "PUT" || method === "DELETE";
    const isApi = url.includes("/api/") && !url.includes("/api/public/map/");
    if (isMutating && isApi) {
      counter.blocked += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, sandboxedReadOnly: true }),
      });
    }
    return route.continue();
  });
}

async function scrollAndSettleImages(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const maxY = Math.min(document.documentElement.scrollHeight, 5000);
    const step = 650;
    for (let y = 0; y <= maxY; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 140));
    }
    window.scrollTo(0, 0);
    // Force lazy images to load & await pending loads up to 2s
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("img"));
    for (const img of imgs) {
      if (img.loading === "lazy") img.loading = "eager";
    }
    await Promise.race([
      Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.addEventListener("load", () => resolve(), { once: true });
                img.addEventListener("error", () => resolve(), { once: true });
              }),
        ),
      ),
      new Promise((r) => setTimeout(r, 8000)),
    ]);
  });
}

async function probeMobilePageSnapshot(page: Page, vpW: number, vpH: number) {
  return page.evaluate(
    ({ width, height }) => {
      const docEl = document.documentElement;
      const horizontalOverflowPx = Math.max(0, Math.round(docEl.scrollWidth - window.innerWidth));
      const textBody = (document.body?.innerText ?? "").slice(0, 15000);

      let sub44ButtonsCount = 0;
      const sub44Samples: string[] = [];
      let clippedButtonsCount = 0;
      const clippedSamples: string[] = [];
      const buttons = Array.from(document.querySelectorAll<HTMLElement>("button, a[role='button'], [role='tab']"));
      for (const el of buttons) {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.top >= height || r.bottom <= 0) continue;
        if (r.width < 20 && r.height < 20) continue;
        const label = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24) || el.tagName;
        const isSplitter = width >= 768 && ((r.width <= 20 && r.height >= 200) || /너비\s*조절/.test(label));
        if (!isSplitter && (r.height < 36 || r.width < 36)) {
          sub44ButtonsCount += 1;
          if (sub44Samples.length < 5) sub44Samples.push(`${label}(${Math.round(r.width)}x${Math.round(r.height)})`);
        }
        let inHorizontalScroller = false;
        let cur: HTMLElement | null = el.parentElement;
        while (cur && cur !== document.body) {
          const cst = window.getComputedStyle(cur);
          if ((cst.overflowX === "auto" || cst.overflowX === "scroll") && cur.scrollWidth > cur.clientWidth + 4) {
            inHorizontalScroller = true;
            break;
          }
          cur = cur.parentElement;
        }
        if (!inHorizontalScroller && (r.right > width + 4 || r.left < -4)) {
          clippedButtonsCount += 1;
          if (clippedSamples.length < 5) clippedSamples.push(`${label}(r=${Math.round(r.right)})`);
        }
      }

      let popoverClippedCount = 0;
      const popovers = Array.from(document.querySelectorAll<HTMLElement>("[role='menu'], [role='dialog'], [data-radix-popper-content-wrapper]"));
      for (const pop of popovers) {
        const style = window.getComputedStyle(pop);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const r = pop.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > width + 4 || r.left < -4) popoverClippedCount += 1;
      }

      let nestedMobileScrollCount = 0;
      const scrollables = Array.from(document.querySelectorAll<HTMLElement>("main *"));
      for (const el of scrollables) {
        if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") continue;
        const st = window.getComputedStyle(el);
        if ((st.overflowY === "auto" || st.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 80) {
          const r = el.getBoundingClientRect();
          if (r.height > 120 && r.height < height - 100 && r.width > width * 0.7) {
            nestedMobileScrollCount += 1;
          }
        }
      }

      let brokenImgCount = 0;
      const brokenImgSrcs: string[] = [];
      let loadedMapImgCount = 0;
      for (const img of Array.from(document.querySelectorAll<HTMLImageElement>("img"))) {
        const st = window.getComputedStyle(img);
        if (st.display === "none" || st.visibility === "hidden") continue;
        const src = img.getAttribute("src") || "";
        if (!src || src.startsWith("data:image/svg")) continue;
        if (!img.complete || img.naturalWidth === 0) {
          brokenImgCount += 1;
          if (brokenImgSrcs.length < 8) brokenImgSrcs.push(src.slice(0, 140));
        }
        if (src.includes("/api/public/map/") && img.complete && img.naturalWidth > 0) {
          loadedMapImgCount += 1;
        }
      }

      const topHeader = document.querySelector<HTMLElement>("header");
      const headerBg = topHeader ? window.getComputedStyle(topHeader).backgroundColor : "";
      const iosSafeAreaMissing = Boolean(
        topHeader && (headerBg === "transparent" || headerBg === "rgba(0, 0, 0, 0)"),
      );

      const headings = Array.from(document.querySelectorAll("h1, h2"))
        .map((h) => (h.textContent ?? "").trim())
        .filter(Boolean)
        .slice(0, 6);

      const isLoginWall = window.location.pathname.startsWith("/login");
      const hasReturnPath = Boolean(document.querySelector("nav, header a, button[aria-label*='목록'], button[aria-label*='뒤로']"));

      return {
        horizontalOverflowPx,
        sub44ButtonsCount,
        sub44Samples,
        clippedButtonsCount,
        clippedSamples,
        popoverClippedCount,
        nestedMobileScrollCount: Math.min(nestedMobileScrollCount, 3),
        brokenImgCount,
        brokenImgSrcs,
        loadedMapImgCount,
        iosSafeAreaMissing,
        headings,
        textBody,
        isLoginWall,
        hasReturnPath,
      };
    },
    { width: vpW, height: vpH },
  );
}

function makeCleanBaseMetrics(route: string, viewport: string, fontScale: string): BrokerUxDomProbeMetrics {
  return {
    personaId: "BRK-UX-08",
    arm: "B_treatment",
    route,
    viewport,
    fontScale,
    taskCompleted: true,
    blockingModalDetected: false,
    aboveFoldActionGroups: 5,
    duplicateCtaCount: 0,
    rawEmptyListNoiseCount: 0,
    decorativeBadgeClutterCount: 0,
    col3PreviewTopYPx: null,
    horizontalOverflowPx: 0,
    clippedButtonsCount: 0,
    sub44ButtonsCount: 0,
    lowContrastCount: 0,
    brokenImgCount: 0,
    consoleErrorCount: 0,
    http5xxCount: 0,
    hasClearReturnOrNavPath: true,
    hasHonestProvenanceOrSaveSignal: true,
    poisonTokenCount: 0,
    bannedLexiconCount: 0,
    previewArtifactValid: true,
    boundaryViolationCount: 0,
    safetyReassuranceVisible: true,
    keyboardSafeZoneVerified: true,
    mutatingRequestsIntercepted: 0,
    observedHeadings: [],
    observedButtons: [],
    observedBadges: [],
    detectedIssues: [],
  };
}

function emitSnapIssues(
  issues: UxDetectedIssue[],
  tag: string,
  route: string,
  snap: Awaited<ReturnType<typeof probeMobilePageSnapshot>>,
) {
  const keyBase = `${tag}-${route.replace(/\W+/g, "-")}`;
  if (snap.horizontalOverflowPx > 2) {
    issues.push({
      issueKey: `${keyBase}-OVERFLOW`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 가로 넘침 ${snap.horizontalOverflowPx}px`,
    });
  }
  if (snap.sub44ButtonsCount > 0) {
    issues.push({
      issueKey: `${keyBase}-SUB36-TARGET`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 소형 터치 타깃(<36px) ${snap.sub44ButtonsCount}건: ${snap.sub44Samples.join(", ")}`,
    });
  }
  if (snap.clippedButtonsCount > 0) {
    issues.push({
      issueKey: `${keyBase}-CLIPPED-BTN`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 버튼 잘림 ${snap.clippedButtonsCount}건: ${snap.clippedSamples.join(", ")}`,
    });
  }
  if (snap.popoverClippedCount > 0) {
    issues.push({
      issueKey: `${keyBase}-POPOVER-CLIP`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 팝오버/메뉴 뷰포트 밖 잘림 ${snap.popoverClippedCount}건`,
    });
  }
  if (snap.nestedMobileScrollCount > 0) {
    issues.push({
      issueKey: `${keyBase}-NESTED-SCROLL`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 모바일 이중 스크롤 컨테이너 ${snap.nestedMobileScrollCount}건`,
    });
  }
  if (snap.iosSafeAreaMissing) {
    issues.push({
      issueKey: `${keyBase}-HEADER-TRANSPARENT`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 상단 헤더 배경 투명(safe-area 비침 위험)`,
    });
  }
  if (snap.brokenImgCount > 0) {
    issues.push({
      issueKey: `${keyBase}-BROKEN-IMG`,
      axis: "U2_visual_ergonomics",
      targetFileHint: route,
      summary: `${route} [${tag}] 깨진 이미지 ${snap.brokenImgCount}건: ${snap.brokenImgSrcs.slice(0, 3).join(" | ")}`,
    });
  }
  if (DEV_ARTIFACT_LEAK_RE.test(snap.textBody)) {
    issues.push({
      issueKey: `${keyBase}-DEV-LEAK`,
      axis: "C1_provenance_honesty",
      targetFileHint: route,
      summary: `${route} [${tag}] 개발/검수 표기 노출 감지`,
    });
  }
  if (POISON_TOKEN_RE.test(snap.textBody)) {
    issues.push({
      issueKey: `${keyBase}-POISON`,
      axis: "C1_provenance_honesty",
      targetFileHint: route,
      summary: `${route} [${tag}] NaN/undefined 독성 토큰 노출 감지`,
    });
  }
  if (BANNED_LEXICON_RE.test(snap.textBody)) {
    issues.push({
      issueKey: `${keyBase}-RULE1-LEXICON`,
      axis: "C1_provenance_honesty",
      targetFileHint: route,
      summary: `${route} [${tag}] 노골적 연령/자산 호명(Rule 1 위반) 감지`,
    });
  }
}

async function runLiveOgProbe(
  baseUrl: string,
  dealId: string,
): Promise<{ probed: boolean; url: string; result?: KakaoOgProbeResult; error?: string }> {
  if (!dealId) return { probed: false, url: "", error: "no_published_deal_id" };
  const url = `${baseUrl}/api/og/deal/${dealId}/kakao-v2`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      return { probed: true, url, error: `HTTP ${res.status}` };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const result = await probeKakaoOgThumbnailBuffer(buf);
    return { probed: true, url, result };
  } catch (err) {
    return { probed: true, url, error: err instanceof Error ? err.message : String(err) };
  }
}

async function main() {
  const opts = parseCliOptions();
  const startedAt = new Date().toISOString();
  console.log(`[PPGT-EMP] Starting Evolutionary PPGT 5-Axis MECE Audit (mode=${opts.mode})`);

  const archCheck = validateEmpiricalArchetypes();
  if (!archCheck.valid) {
    console.error("[PPGT-EMP-FAIL] Archetype invariants failed:", archCheck.violations);
    process.exit(1);
  }
  const piiCheck = validateDirtyByodCorpusNoPii();
  if (!piiCheck.valid) {
    console.error("[PPGT-EMP-FAIL] Dirty BYOD corpus PII check failed:", piiCheck.violations);
    process.exit(1);
  }

  const ncBase = verifyEmpiricalNegativeControls();
  const ncExt = verifyEmpiricalExtendedNegativeControls();
  if (!ncBase.passed || !ncExt.passed) {
    console.error("[PPGT-EMP-FAIL] Negative controls failed:", [...ncBase.failures, ...ncExt.failures]);
    process.exit(1);
  }
  console.log(
    `[PPGT-EMP] Negative controls PASSED: base=${ncBase.controls.length}/2, extended=${ncExt.controls.length}/5`,
  );

  const l3Domain = runDirtyByodDomainProbes();
  const l3PassCount = l3Domain.seedResults.filter((s) => s.ok).length;
  console.log(`[PPGT-EMP] Dirty BYOD L3 domain probes: ${l3PassCount}/${DIRTY_BYOD_SEEDS.length} PASS`);
  for (const s of l3Domain.seedResults) {
    console.log(`  - ${s.seedId}: ${s.ok ? "PASS" : "FAIL"} (${s.detail})`);
  }

  let baseUrl = opts.baseUrlOverride || "https://www.credeal.net";
  let localServer: ChildProcess | null = null;
  if (!opts.baseUrlOverride && fs.existsSync(path.join(ROOT_DIR, ".next", "BUILD_ID"))) {
    baseUrl = `http://localhost:${LOCAL_PORT}`;
    localServer = spawn(
      process.execPath,
      [path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(LOCAL_PORT)],
      { cwd: ROOT_DIR, stdio: ["ignore", "ignore", "pipe"] },
    );
    await waitForServer(`${baseUrl}/login`);
  }

  const seeds = await resolvePublicSeedUrls();
  const ogProbe = await runLiveOgProbe(baseUrl, seeds.dealId);
  const ogFailCount = ogProbe.probed && (!ogProbe.result || !ogProbe.result.ok) ? 1 : 0;
  console.log(
    `[PPGT-EMP] Kakao OG probe (${ogProbe.url || "N/A"}): ${
      !ogProbe.probed
        ? "SKIPPED"
        : ogProbe.result?.ok
          ? `PASS (${ogProbe.result.width}x${ogProbe.result.height}, ${Math.round(ogProbe.result.byteLength / 1024)}KB, stdev=${ogProbe.result.thumbnailLumaStdDev})`
          : `FAIL (${ogProbe.error || ogProbe.result?.reasons.join(", ")})`
    }`,
  );

  const authPath = path.join(ROOT_DIR, "e2e", ".auth", "user.json");
  const authIsolation = assertTestSessionIsolation(authPath);
  const observedScope: string[] = [
    "DIRTY_BYOD_SEEDS 8/8 domain SSOT probes",
    "Negative controls NC-EMP-01..05 (L1/L2/L3 non-compensatory floor cap <= 2.85)",
  ];
  const unobservedScope: string[] = [
    "실제 iPhone iOS Safari / 카카오톡 네이티브 앱 웹뷰 캐시 및 소프트 키보드 애니메이션 체감 (수동 실기기 확인 필요)",
    "R3 반아첨 LLM 심판 (--with-llm-judge, 유료 토큰 0원 정책으로 본 실행에서 생략)",
  ];

  const scores: Array<EmpiricalArchetypeScoreResult & { browserProbed: boolean }> = [];
  const issuesByArchetype: Array<{ archetypeId: EmpiricalArchetypeScoreResult["archetypeId"]; issues: UxDetectedIssue[] }> = [];
  const browserMetricsSummary: Record<string, Record<string, unknown>> = {};

  if (ogProbe.probed && ogProbe.result) {
    observedScope.push(`Kakao OG live PNG buffer downscaled to 300x157 (${ogProbe.url})`);
  } else {
    unobservedScope.push(`Kakao OG live PNG probe (${ogProbe.error || "skipped"})`);
  }

  try {
    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    if (opts.mode === "full") {
      browser = await chromium.launch({ headless: true });
    }

    // Prepare authenticated sandbox context if mode=full
    let authCtx: BrowserContext | null = null;
    let authReady = false;
    let authReason = "fast_mode";
    const authGuardCounter = { blocked: 0 };

    if (browser) {
      try {
        authCtx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          ...(authIsolation.ok ? { storageState: authPath } : {}),
          isMobile: true,
          hasTouch: true,
        });
        const checkPage = await authCtx.newPage();
        await checkPage.goto(`${baseUrl}/broker/w/newsletter`, { waitUntil: "domcontentloaded", timeout: 25_000 });
        await checkPage.waitForTimeout(800);
        if (checkPage.url().includes("/login")) {
          const loginRes = await loginSandboxInMemory(checkPage, baseUrl);
          if (loginRes.ok) {
            authReady = true;
            authReason = "in_memory_sandbox_login";
            console.log(`[PPGT-EMP] In-memory sandbox login PASSED (${SANDBOX_EMAIL}) on ${baseUrl}`);
          } else {
            authReason = loginRes.reason || "login_failed";
            console.warn(`[PPGT-EMP] Sandbox login unavailable: ${authReason}`);
          }
        } else {
          authReady = true;
          authReason = "storage_state_valid";
        }
        await checkPage.close();
        if (authReady) {
          await installReadOnlyGuard(authCtx, authGuardCounter);
        }
      } catch (err) {
        authReason = err instanceof Error ? err.message : String(err);
      }
    }

    // 1. EMP-QA-IOS (5 spaces x {16px, 21px xlarge})
    {
      const arch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-QA-IOS")!;
      const m = makeCleanBaseMetrics("/broker/w/newsletter", "390x844", "16px+21px");
      const issues: UxDetectedIssue[] = [];
      let browserProbed = false;

      if (authCtx && authReady) {
        const page = await authCtx.newPage();
        let consoleErr = 0;
        let http5xx = 0;
        const consoleSamples: string[] = [];
        const notFoundUrls: string[] = [];
        page.on("console", (msg) => {
          if (msg.type() === "error") {
            consoleErr += 1;
            if (consoleSamples.length < 4) consoleSamples.push(msg.text().slice(0, 120));
          }
        });
        page.on("response", (res) => {
          if (res.status() >= 500) http5xx += 1;
          if (res.status() === 404 && notFoundUrls.length < 8) {
            notFoundUrls.push(res.url().slice(0, 140));
          }
        });

        try {
          const routes = [
            "/broker/w/newsletter",
            "/broker/w/dealcards",
            "/broker/w/im",
            "/broker/w/inbox",
            "/broker/w/trends",
          ];
          const routeDetails: Array<Record<string, unknown>> = [];
          for (const scale of [
            { label: "16px", px: "16px" },
            { label: "21px", px: "21px" },
          ]) {
            for (const r of routes) {
              await page.goto(`${baseUrl}${r}`, { waitUntil: "domcontentloaded", timeout: 25_000 });
              await page.waitForTimeout(1000);
              await page.evaluate((fontPx) => {
                document.documentElement.style.fontSize = fontPx;
              }, scale.px);
              await page.waitForTimeout(200);
              await scrollAndSettleImages(page);
              const snap = await probeMobilePageSnapshot(page, 390, 844);
              if (snap.isLoginWall) continue;
              browserProbed = true;
              m.horizontalOverflowPx = Math.max(m.horizontalOverflowPx, snap.horizontalOverflowPx);
              m.sub44ButtonsCount += snap.sub44ButtonsCount;
              m.clippedButtonsCount += snap.clippedButtonsCount;
              m.popoverClippedCount = (m.popoverClippedCount ?? 0) + snap.popoverClippedCount;
              m.nestedMobileScrollCount = (m.nestedMobileScrollCount ?? 0) + snap.nestedMobileScrollCount;
              m.brokenImgCount += snap.brokenImgCount;
              if (snap.iosSafeAreaMissing) m.iosSafeAreaMissing = true;
              if (DEV_ARTIFACT_LEAK_RE.test(snap.textBody)) {
                m.devArtifactLeakCount = (m.devArtifactLeakCount ?? 0) + 1;
              }
              if (POISON_TOKEN_RE.test(snap.textBody)) {
                m.poisonTokenCount += 1;
              }
              emitSnapIssues(issues, `IOS-${scale.label}`, r, snap);
              routeDetails.push({
                scale: scale.label,
                route: r,
                overflowPx: snap.horizontalOverflowPx,
                sub36Targets: snap.sub44ButtonsCount,
                sub44Samples: snap.sub44Samples,
                clipped: snap.clippedButtonsCount,
                nestedScroll: snap.nestedMobileScrollCount,
                brokenImg: snap.brokenImgCount,
                brokenImgSrcs: snap.brokenImgSrcs,
                headerTransparent: snap.iosSafeAreaMissing,
              });
            }
          }
          m.consoleErrorCount = consoleErr;
          m.http5xxCount = http5xx;
          m.mutatingRequestsIntercepted = authGuardCounter.blocked;
          if (consoleErr > 0) {
            issues.push({
              issueKey: "IOS-CONSOLE-ERRORS",
              axis: "U3_flow_resilience",
              targetFileHint: "/broker/w/*",
              summary: `5대 공간 순회 콘솔 에러 ${consoleErr}건: ${notFoundUrls.length > 0 ? `404=${notFoundUrls.join(" | ")}` : consoleSamples.join(" | ")}`,
            });
          }
          if (http5xx > 0) {
            issues.push({
              issueKey: "IOS-HTTP-5XX",
              axis: "U3_flow_resilience",
              targetFileHint: "/api/*",
              summary: `5대 공간 순회 HTTP 5xx ${http5xx}건`,
            });
          }
          browserMetricsSummary["EMP-QA-IOS"] = {
            baseUrl,
            authReason,
            browserProbed,
            routes: routeDetails,
            consoleErrors: consoleErr,
            http5xx,
            blockedMutations: authGuardCounter.blocked,
          };
          if (browserProbed) {
            observedScope.push(
              `EMP-QA-IOS 390x844 (16px + 21px xlarge) 5대 공간 실브라우저 순회 (${baseUrl}, 쓰기 차단 ${authGuardCounter.blocked}건)`,
            );
          } else {
            unobservedScope.push(`EMP-QA-IOS 실브라우저 순회 미완 (${authReason})`);
          }
        } finally {
          await page.close();
        }
      } else {
        unobservedScope.push(`EMP-QA-IOS 실브라우저 순회 미실행 (${authReason})`);
      }

      scores.push({ ...scoreEmpiricalArchetypeRun(arch, m), browserProbed });
      issuesByArchetype.push({ archetypeId: arch.id, issues });
    }

    // 2. EMP-BRK-BYOD (Dirty BYOD 8-seed L3 domain SSOT)
    {
      const arch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-BRK-BYOD")!;
      const m = makeCleanBaseMetrics("/broker/w/im", "390x844", "normal");
      m.imFiveElementParityFailCount = l3Domain.imFiveElementParityFailCount;
      m.coverTitleOrderOrCollapseFailCount = l3Domain.coverTitleOrderOrCollapseFailCount;
      m.rawPhotoFilenameCaptionLeakCount = l3Domain.rawPhotoFilenameCaptionLeakCount;
      m.newsletterCopyRegisterOrFactFailCount = l3Domain.newsletterCopyRegisterOrFactFailCount;
      m.poisonTokenCount = l3Domain.poisonTokenCount;
      scores.push({ ...scoreEmpiricalArchetypeRun(arch, m), browserProbed: true });
      issuesByArchetype.push({ archetypeId: arch.id, issues: l3Domain.issues });
    }

    // 3. EMP-DAY0-NEW (5 spaces + home across desktop 1440x860 & mobile 390x844 std/xlarge)
    {
      const arch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-DAY0-NEW")!;
      const m = makeCleanBaseMetrics("/broker/w/dealcards?fresh=1", "1440x860", "normal");
      const issues: UxDetectedIssue[] = [];
      let browserProbed = false;

      if (authCtx && authReady) {
        const page = await authCtx.newPage();
        try {
          const day0Routes = [
            "/broker",
            "/broker/w/dealcards?fresh=1",
            "/broker/w/im?fresh=1",
            "/broker/w/newsletter?fresh=1",
            "/broker/w/inbox",
            "/broker/w/trends",
          ];
          const viewports = [
            { tag: "DAY0-1440", width: 1440, height: 860, fontScale: "normal" as const },
            { tag: "DAY0-390-STD", width: 390, height: 844, fontScale: "normal" as const },
            { tag: "DAY0-390-XL", width: 390, height: 844, fontScale: "xlarge" as const },
          ];
          const day0Details: Array<Record<string, unknown>> = [];
          for (const vp of viewports) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            for (const r of day0Routes) {
              await page.goto(`${baseUrl}${r}`, { waitUntil: "domcontentloaded", timeout: 25_000 });
              await page.evaluate((fs) => {
                if (fs === "xlarge") {
                  document.documentElement.dataset.fontScale = "xlarge";
                  document.documentElement.style.fontSize = "21px";
                } else {
                  delete document.documentElement.dataset.fontScale;
                  document.documentElement.style.fontSize = "";
                }
              }, vp.fontScale);
              await page.waitForTimeout(700);
              const snap = await probeMobilePageSnapshot(page, vp.width, vp.height);
              if (snap.isLoginWall) continue;
              browserProbed = true;
              m.horizontalOverflowPx = Math.max(m.horizontalOverflowPx, snap.horizontalOverflowPx);
              if (DEV_ARTIFACT_LEAK_RE.test(snap.textBody)) {
                m.devArtifactLeakCount = (m.devArtifactLeakCount ?? 0) + 1;
              }
              if (POISON_TOKEN_RE.test(snap.textBody)) {
                m.poisonTokenCount += 1;
              }
              emitSnapIssues(issues, vp.tag, r, snap);
              day0Details.push({
                viewport: vp.tag,
                route: r,
                overflowPx: snap.horizontalOverflowPx,
                headings: snap.headings,
                sub36Targets: snap.sub44ButtonsCount,
              });
            }
          }
          browserMetricsSummary["EMP-DAY0-NEW"] = {
            baseUrl,
            browserProbed,
            routes: day0Details,
          };
          if (browserProbed) {
            observedScope.push(
              `EMP-DAY0-NEW 5대 공간+홈 × (1440x860, 390x844 표준/아주크게) 빈 상태 진입 (${baseUrl})`,
            );
          } else {
            unobservedScope.push(`EMP-DAY0-NEW 실브라우저 진입 미완 (${authReason})`);
          }
        } finally {
          await page.close();
        }
      } else {
        unobservedScope.push(`EMP-DAY0-NEW 실브라우저 진입 미실행 (${authReason})`);
      }

      scores.push({ ...scoreEmpiricalArchetypeRun(arch, m), browserProbed });
      issuesByArchetype.push({ archetypeId: arch.id, issues });
    }

    if (authCtx) await authCtx.close();

    // 4. EMP-RCV-KAKAO (Public /dc & /im-lite + Kakao OG 300x157 thumbnail)
    {
      const arch = EMP_UAT_ARCHETYPES.find((a) => a.id === "EMP-RCV-KAKAO")!;
      const m = makeCleanBaseMetrics(seeds.dcPath || "/dc/seed", "390x760", "xlarge");
      const issues: UxDetectedIssue[] = [];
      let browserProbed = false;
      m.kakaoOgThumbnailReadabilityFailCount = ogFailCount;
      if (ogFailCount > 0) {
        issues.push({
          issueKey: "L3-KAKAO-OG-THUMBNAIL",
          axis: "C2_artifact_shareability",
          targetFileHint: "src/app/api/og/deal/[id]/kakao-v2/route.tsx",
          summary: `카카오 OG 300x157 썸네일 검증 실패: ${ogProbe.error || ogProbe.result?.reasons.join(", ")}`,
        });
      }

      if (browser && (seeds.dcPath || seeds.imPath)) {
        const counter = { blocked: 0 };
        const ctx = await browser.newContext({
          viewport: { width: 390, height: 760 },
          userAgent: KAKAO_MOBILE_UA,
          isMobile: true,
          hasTouch: true,
        });
        await installReadOnlyGuard(ctx, counter);
        const page = await ctx.newPage();
        const details: Array<Record<string, unknown>> = [];
        try {
          for (const target of [seeds.dcPath, seeds.imPath].filter(Boolean)) {
            await page.goto(`${baseUrl}${target}`, { waitUntil: "domcontentloaded", timeout: 25_000 });
            await page.waitForTimeout(1200);
            await scrollAndSettleImages(page);
            const snap = await probeMobilePageSnapshot(page, 390, 760);
            browserProbed = true;
            m.horizontalOverflowPx = Math.max(m.horizontalOverflowPx, snap.horizontalOverflowPx);
            m.brokenImgCount += snap.brokenImgCount;
            m.sub44ButtonsCount += snap.sub44ButtonsCount;
            m.clippedButtonsCount += snap.clippedButtonsCount;
            if (snap.isLoginWall && target.startsWith("/dc/")) {
              m.blockingModalDetected = true;
              issues.push({
                issueKey: "RCV-DC-LOGIN-WALL",
                axis: "U1_first10s_clarity",
                targetFileHint: "src/app/(public)/dc/[id]/page.tsx",
                summary: "공개 딜카드(/dc) 진입 시 로그인 벽 감지",
              });
            }
            if (DEV_ARTIFACT_LEAK_RE.test(snap.textBody)) {
              m.devArtifactLeakCount = (m.devArtifactLeakCount ?? 0) + 1;
            }
            if (BANNED_LEXICON_RE.test(snap.textBody)) {
              m.bannedLexiconCount += 1;
            }
            if (POISON_TOKEN_RE.test(snap.textBody)) {
              m.poisonTokenCount += 1;
            }
            emitSnapIssues(issues, "KAKAO-390", target.split("?")[0], snap);
            details.push({
              path: target.split("?")[0],
              overflowPx: snap.horizontalOverflowPx,
              sub36Targets: snap.sub44ButtonsCount,
              sub44Samples: snap.sub44Samples,
              clipped: snap.clippedButtonsCount,
              brokenImg: snap.brokenImgCount,
              brokenImgSrcs: snap.brokenImgSrcs,
              loadedMapImgs: snap.loadedMapImgCount,
              isLoginWall: snap.isLoginWall,
            });
          }
          browserMetricsSummary["EMP-RCV-KAKAO"] = { baseUrl, browserProbed, details };
          observedScope.push(
            `EMP-RCV-KAKAO 카톡 인앱 390x760 공개 /dc & /im-lite 실브라우저 점검 (${baseUrl}, 스크롤+lazy 이미지 대기 후)`,
          );
        } finally {
          await ctx.close();
        }
      } else {
        unobservedScope.push("EMP-RCV-KAKAO 실브라우저 /dc & /im-lite 점검 (fast 모드 또는 공개 시드 미조회)");
      }

      scores.push({ ...scoreEmpiricalArchetypeRun(arch, m), browserProbed });
      issuesByArchetype.push({ archetypeId: arch.id, issues });
    }

    if (browser) await browser.close();
  } finally {
    if (localServer) localServer.kill();
  }

  const rankedBacklog = rankEmpiricalDefectBacklog(scores, issuesByArchetype);
  const report = {
    schemaVersion: "ppgt-empirical-uat-report/1.1",
    generatedAt: startedAt,
    mode: opts.mode,
    baseUrl,
    negativeControls: {
      basePassed: ncBase.passed,
      extendedPassed: ncExt.passed,
      extendedControls: ncExt.controls,
    },
    dirtyByodDomainProbes: l3Domain,
    kakaoOgProbe: ogProbe,
    browserMetricsSummary,
    archetypeScores: scores,
    rankedBacklog,
    observedScope,
    unobservedScope,
  };

  const outJsonPath = path.join(ROOT_DIR, "docs", "qa", "ppgt-empirical-uat-report.json");
  const outMdPath = path.join(ROOT_DIR, "docs", "qa", "PPGT_EMPIRICAL_UAT_REPORT.md");
  fs.mkdirSync(path.dirname(outJsonPath), { recursive: true });
  fs.writeFileSync(outJsonPath, JSON.stringify(report, null, 2), "utf8");

  const mdLines: string[] = [
    "# 진화적 PPGT 4대 실측 아키타입 감사 리포트",
    "",
    `- 생성 시각: ${startedAt}`,
    `- 실행 모드: \`${opts.mode}\` / 대상: \`${baseUrl}\` (LLM 유료 토큰 0원 결정론 루프)`,
    `- 음성 대조군: 기본 ${ncBase.controls.length}/2 ${ncBase.passed ? "PASS" : "FAIL"} · 확장 ${ncExt.controls.length}/5 ${ncExt.passed ? "PASS" : "FAIL"}`,
    `- Dirty BYOD 8시드 L3 도메인 프로브: ${l3PassCount}/${DIRTY_BYOD_SEEDS.length} PASS`,
    `- 카카오 OG 300×157 썸네일: ${!ogProbe.probed ? "SKIPPED" : ogProbe.result?.ok ? `PASS (${ogProbe.result.width}x${ogProbe.result.height}, ${Math.round(ogProbe.result.byteLength / 1024)}KB, stdev=${ogProbe.result.thumbnailLumaStdDev})` : `FAIL (${ogProbe.error || ogProbe.result?.reasons.join(", ")})`}`,
    "",
    "## 1. 4대 실측 아키타입 R2 점수표 (`[SIMULATED]`)",
    "",
    "| 아키타입 | 관측 여부 | R2 총점 | 과락 위험 | 사유 | 요약 |",
    "| :--- | :---: | :---: | :---: | :--- | :--- |",
    ...scores.map((s) =>
      s.browserProbed
        ? `| \`${s.archetypeId}\` | PROBED | **${s.r2Overall.toFixed(2)}** | ${s.floorRisk ? "YES" : "NO"} | ${s.floorReasons.join(", ") || "-"} | ${s.simulatedSummary} |`
        : `| \`${s.archetypeId}\` | UNPROBED | - | - | no-auth/fast | 미관측 (가짜 5.00 미표기, Rule 104) |`,
    ),
    "",
    "## 2. Dirty BYOD 8대 적대적 시드 검증 결과",
    "",
    "| 시드 | 결과 | 상세 |",
    "| :--- | :---: | :--- |",
    ...l3Domain.seedResults.map((s) => `| \`${s.seedId}\` | ${s.ok ? "PASS" : "FAIL"} | ${s.detail} |`),
    "",
    "## 3. P-Score 결함 우선순위 백로그",
    "",
    ...(rankedBacklog.length === 0
      ? ["- 검출된 잠재 결함 0건."]
      : [
          "| 등급 | P-Score | 이슈 | 축 | 대상 파일 힌트 | 설명 |",
          "| :--- | :---: | :--- | :--- | :--- | :--- |",
          ...rankedBacklog.map(
            (b) =>
              `| \`${b.tier}\` | **${b.pScore.toFixed(2)}** | \`${b.issueKey}\` | \`${b.axis}\` | \`${b.targetFileHint}\` | ${b.summary} |`,
          ),
        ]),
    "",
    "## 4. 관측 완료 vs 미관측 경계 (`Rule 104`)",
    "",
    "### 관측 완료 (자동 검증됨)",
    ...observedScope.map((o) => `- ${o}`),
    "",
    "### 미관측 / 수동 확인 필요",
    ...unobservedScope.map((u) => `- ${u}`),
    "",
  ];
  fs.writeFileSync(outMdPath, mdLines.join("\n"), "utf8");

  console.log(`[PPGT-EMP] Wrote ${path.relative(ROOT_DIR, outJsonPath)} and ${path.relative(ROOT_DIR, outMdPath)}`);
  console.log(`[PPGT-EMP] Ranked defects: ${rankedBacklog.length}`);
  for (const b of rankedBacklog.slice(0, 15)) {
    console.log(`  [${b.tier}] P=${b.pScore} ${b.issueKey}: ${b.summary}`);
  }
}

main().catch((err) => {
  console.error("[PPGT-EMP-FATAL]", err);
  process.exit(1);
});
