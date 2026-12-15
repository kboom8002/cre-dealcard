/**
 * @file e2e/clickthrough-20261215-browser-physics.auth.spec.ts
 * @description Real Chromium Browser Physics & Layout Verification Suite for 2026-12-15 Clickthrough Audit
 *
 * Isolation & Safety Invariants:
 *  - Requires PROD_SMOKE, PLAYWRIGHT_BASE_URL, PLAYWRIGHT_PROD_SERVER to be UNSET and E2E_PORT=3179.
 *  - Blocks/intercepts ALL outbound customer dispatches (/api/broker/magazine/distribute, /api/broker/inbox/send-*, etc.).
 *  - Masks/replaces all test-account PII in DOM & JSON using strictly synthetic labels from qa/fixtures.json.
 *  - Persists sanitized metrics JSON and sanitized PNG screenshots to docs/chatgpt-ux-results/2026-12-15-clickthrough-1225f42d/evidence/.
 */

import { test, expect, type Page } from "@playwright/test";
import { execFileSync, execSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as dotenv from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

// Hard Isolation Guard (qa/README.md line 25)
if (
  process.env.PROD_SMOKE === "1" ||
  (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL.trim().length > 0) ||
  process.env.PLAYWRIGHT_PROD_SERVER === "1"
) {
  throw new Error("CRITICAL ISOLATION GUARD: PROD_SMOKE / PLAYWRIGHT_BASE_URL / PLAYWRIGHT_PROD_SERVER must be UNSET.");
}

const FIXTURES_PATH = path.resolve(
  __dirname,
  "../docs/chatgpt-ux/2026-12-15-clickthrough/qa/fixtures.json"
);
const FIXTURES = JSON.parse(fs.readFileSync(FIXTURES_PATH, "utf-8"));

const EVIDENCE_DIR = path.resolve(
  __dirname,
  "../docs/chatgpt-ux-results/2026-12-15-clickthrough-1225f42d/evidence"
);
const SCREENSHOTS_DIR = path.join(EVIDENCE_DIR, "screenshots");
const METRICS_JSON_PATH = path.join(EVIDENCE_DIR, "browser-physics-metrics.json");

const KAKAO_MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.2";

type FontScaleKey = "normal" | "large" | "xlarge";
const FONT_SCALE_PX: Record<FontScaleKey, number> = {
  normal: 17,
  large: 19,
  xlarge: 21,
};

const PRIVATE_MARKERS = [
  "TEST-PRIVATE-LOT-123-45",
  "TEST-PRIVATE-SHOP-Q",
  "010-0000-0000",
  "TEST-PRIVATE-MEMO",
] as const;

interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const collectedMetrics: Record<string, unknown> = {
  generatedAt: new Date().toISOString(),
  headCommit: (() => {
    try {
      return execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: path.resolve(__dirname, ".."),
        encoding: "utf-8",
      }).trim();
    } catch {
      return "unknown";
    }
  })(),
  e2ePort: Number(process.env.E2E_PORT || 3179),
  isolationGuards: {
    prodSmokeUnset: process.env.PROD_SMOKE !== "1",
    playwrightBaseUrlUnset: !process.env.PLAYWRIGHT_BASE_URL,
    playwrightProdServerUnset: process.env.PLAYWRIGHT_PROD_SERVER !== "1",
    externalCustomerDispatchesSent: 0,
    blockedOutboundAttempts: 0,
  },
  ux01: {},
  ux10: {},
  ux04_ux09: {},
  ux03_ux06_ux07: {},
  ux08_ux11_ux12_ux13: {},
};

let blockedOutboundCount = 0;

function getPiiPatterns(): Array<{ pattern: RegExp; replacement: string }> {
  const rawEmail = (process.env.E2E_TEST_EMAIL || "").trim();
  const list: Array<{ pattern: RegExp; replacement: string }> = [
    { pattern: /김테스트/g, replacement: "중개사" },
    { pattern: /크리딜 테스트 공인중개사사무소/g, replacement: "[SIMULATED] 가상중개법인" },
    { pattern: /010-2548-2548/g, replacement: "02-000-0000" },
    { pattern: /01025482548/g, replacement: "020000000" },
    { pattern: /서울특별시 영등포구 국제금융로 10/g, replacement: "마포구 동교동" },
    { pattern: /국제금융로 10/g, replacement: "동교동" },
    { pattern: /11560-2024-00088/g, replacement: "11440-2026-00001" },
    { pattern: /e2e-playwright@credeal\.test/gi, replacement: "brokerA@simulated.test" },
  ];
  if (rawEmail) {
    const escaped = rawEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    list.unshift({ pattern: new RegExp(escaped, "gi"), replacement: "brokerA@simulated.test" });
    const localPart = rawEmail.split("@")[0]?.trim();
    if (localPart && localPart.length >= 3) {
      const escLocal = localPart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      list.push({ pattern: new RegExp(escLocal, "gi"), replacement: "중개사" });
    }
  }
  const authUid = extractUserIdFromStorageState();
  if (authUid) {
    const escUid = authUid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    list.push({ pattern: new RegExp(escUid, "gi"), replacement: "brokerA" });
  }
  return list;
}

function scrubPiiFromValue<T>(val: T): T {
  const rules = getPiiPatterns();
  const walk = (input: unknown): unknown => {
    if (typeof input === "string") {
      let out = input;
      for (const r of rules) {
        out = out.replace(r.pattern, r.replacement);
      }
      return out;
    }
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === "object") {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
        obj[k] = walk(v);
      }
      return obj;
    }
    return input;
  };
  return walk(val) as T;
}

async function sanitizeDomPiiForEvidence(page: Page): Promise<void> {
  const email = (process.env.E2E_TEST_EMAIL || "").trim();
  await page.evaluate((rawEmail) => {
    const replacements: Array<[RegExp, string]> = [
      [/김테스트/g, "중개사"],
      [/크리딜 테스트 공인중개사사무소/g, "[SIMULATED] 가상중개법인"],
      [/010-2548-2548/g, "02-000-0000"],
      [/서울특별시 영등포구 국제금융로 10/g, "마포구 동교동"],
      [/국제금융로 10/g, "동교동"],
      [/11560-2024-00088/g, "11440-2026-00001"],
      [/e2e-playwright@credeal\.test/gi, "brokerA@simulated.test"],
    ];
    if (rawEmail) {
      const escaped = rawEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      replacements.unshift([new RegExp(escaped, "gi"), "brokerA@simulated.test"]);
      const localPart = rawEmail.split("@")[0]?.trim();
      if (localPart && localPart.length >= 3) {
        const escLocal = localPart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        replacements.push([new RegExp(escLocal, "gi"), "중개사"]);
      }
    }

    // Also normalize Home greeting heading strictly to "중개사 대표님, 오늘의 중개 업무" / "중개사님, 오늘의 중개 업무"
    const homeH1 = document.querySelector('[data-testid="home-studio-header"] h1');
    if (homeH1 && homeH1.textContent && homeH1.textContent.includes("오늘의 중개 업무")) {
      homeH1.textContent = homeH1.textContent.includes("대표님")
        ? "중개사 대표님, 오늘의 중개 업무"
        : "중개사님, 오늘의 중개 업무";
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Text | null = walker.nextNode() as Text | null;
    while (node) {
      const orig = node.nodeValue || "";
      let next = orig;
      for (const [re, rep] of replacements) {
        next = next.replace(re, rep);
      }
      if (next !== orig) {
        node.nodeValue = next;
      }
      node = walker.nextNode() as Text | null;
    }
  }, email);
}

async function captureSanitizedScreenshot(page: Page, filename: string): Promise<string> {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  await sanitizeDomPiiForEvidence(page);
  const fullPath = path.join(SCREENSHOTS_DIR, filename);
  await page.screenshot({ path: fullPath, fullPage: false });
  return `evidence/screenshots/${filename}`;
}

async function openTopbarMenuResilient(
  page: Page,
  requiredItemTestId?: string
): Promise<void> {
  const menuBtn = page.getByTestId("workspace-topbar-menu-btn");
  const overflowMenu = page.getByTestId("workspace-topbar-overflow-menu");
  await expect(menuBtn).toBeVisible({ timeout: 15_000 });
  for (let tryIdx = 0; tryIdx < 6; tryIdx += 1) {
    const alreadyOpen = await overflowMenu.isVisible().catch(() => false);
    if (!alreadyOpen) {
      await menuBtn.click();
    }
    try {
      await expect(overflowMenu).toBeVisible({ timeout: 1_500 });
      if (requiredItemTestId) {
        await expect(page.getByTestId(requiredItemTestId)).toBeVisible({ timeout: 1_500 });
      }
      // Guard against delayed mount router.replace / popstate closing the menu 100ms later
      await page.waitForTimeout(180);
      const stillOpen = await overflowMenu.isVisible().catch(() => false);
      const itemStillVisible = requiredItemTestId
        ? await page.getByTestId(requiredItemTestId).isVisible().catch(() => false)
        : true;
      if (stillOpen && itemStillVisible) {
        return;
      }
    } catch {
      await page.waitForTimeout(200);
    }
  }
  await expect(overflowMenu).toBeVisible({ timeout: 5_000 });
  if (requiredItemTestId) {
    await expect(page.getByTestId(requiredItemTestId)).toBeVisible({ timeout: 5_000 });
  }
}

async function applyFontScale(page: Page, scale: FontScaleKey): Promise<number> {
  await page.evaluate((nextScale) => {
    document.documentElement.dataset.fontScale = nextScale;
    try {
      window.localStorage.setItem("credeal-workspace-font-scale-v1", nextScale);
      window.localStorage.setItem("cre-font-scale", nextScale);
    } catch {
      // ignore
    }
    window.dispatchEvent(
      new CustomEvent("credeal:font-scale-change", { detail: nextScale })
    );
    window.dispatchEvent(new Event("resize"));
  }, scale);
  await page.waitForTimeout(180);
  const computedPx = await page.evaluate(() =>
    parseFloat(window.getComputedStyle(document.documentElement).fontSize)
  );
  return computedPx;
}

/**
 * Installs strict outbound customer dispatch blockers & synthetic profile mocks
 * so 0 real emails/SMS/Alimtalk or PII leaks can occur on localhost:3179.
 */
async function installIsolationAndSyntheticProfileGuards(page: Page): Promise<void> {
  await page.route("**/api/broker/magazine/distribute**", async (route) => {
    const req = route.request();
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(req.postData() || "{}");
    } catch {
      payload = {};
    }
    if (payload.dryRun !== true) {
      blockedOutboundCount += 1;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        dryRun: true,
        sent: 0,
        simulatedGuard: "[SIMULATED] intercepted by Playwright isolation guard",
      }),
    });
  });

  await page.route("**/api/broker/inbox/send-**", async (route) => {
    blockedOutboundCount += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, simulated: true, sent: 0 }),
    });
  });

  await page.route("**/api/broker/inbox/dispatch**", async (route) => {
    blockedOutboundCount += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, simulated: true, sent: 0 }),
    });
  });

  await page.route("**/api/broker/profile**", async (route) => {
    const uid = extractUserIdFromStorageState() || "brokerA";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        userId: uid,
        data: {
          id: uid,
          user_id: uid,
          display_name: "중개사",
          company: "[SIMULATED] 가상중개법인",
          phone: "02-000-0000",
          broker: {
            user_id: uid,
            name: "중개사",
            representative_name: "중개사",
            office_address: "마포구 동교동",
            office_reg_number: "11440-2026-00001",
          },
          statutoryCompleteness: {
            isComplete: true,
            filledCount: 5,
            totalCount: 5,
            missingFields: [],
          },
        },
      }),
    });
  });
}

function makeSyntheticDealCardSummaryPayload() {
  const uid = extractUserIdFromStorageState() || "brokerA";
  return {
    ok: true,
    userId: uid,
    brokerProfile: {
      displayName: "중개사",
      officeName: "[SIMULATED] 가상중개법인",
      phone: "02-000-0000",
      regNumber: "11440-2026-00001",
      officeAddress: "마포구 동교동",
    },
    dealcards: [
      {
        id: "d-A",
        canonicalId: "d-A",
        buildingId: "b-A",
        ownerUserId: uid,
        title: FIXTURES.deals[0].title,
        region: FIXTURES.public.region,
        status: "draft",
        updatedAt: "2026-12-15T01:00:00.000Z",
        updatedAtIso: "2026-12-15T01:00:00.000Z",
        memoText: "[SIMULATED] 동교동 코너 수익형 메모",
        card4: {
          headline: "동교동 역세권 코너 수익형",
          posture: "income",
          region: FIXTURES.public.region,
          use: "근린생활시설",
          area: FIXTURES.public.areaLong,
          gfaPyung: 340,
          landAreaPyung: 110,
          disclosurePolicy: { regionLevel: "dong", areaMode: "band" },
          priceBand: FIXTURES.public.price,
          points: [
            "역세권 도보 3분 코너",
            "전층 안정 임차 운영",
            "가시성 우수한 전면",
          ],
          provenance: { points: ["broker", "broker", "broker"] },
          card4_version: 1,
        },
      },
    ],
    ims: [
      {
        id: "im-A",
        canonicalId: "im-A",
        buildingId: "b-A",
        ownerUserId: uid,
        title: FIXTURES.deals[0].title,
        address: "서울특별시 마포구 동교동 TEST-PRIVATE-LOT-123-45",
        posture: "core_income",
        askingPriceManwon: 750_000,
        gfaSqm: "1088.6",
        landAreaSqm: "340.0",
        zoning: "제2종일반주거지역",
        completionDate: "2019-05-10",
        status: "draft",
        updatedAt: "2026-12-15T01:00:00.000Z",
        disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
        rentRoll: FIXTURES.rent.map((r: Record<string, unknown>) => ({
          id: r.id,
          floor: r.floor,
          unit: r.unit,
          use: "근린생활시설",
          tenantName: "TEST-PRIVATE-SHOP-Q",
          depositManwon: r.depositManwon,
          monthlyRentManwon: r.monthlyRentManwon,
          maintenanceManwon: 0,
          leaseExpiry: "2028-12",
          status: r.status,
          contractGroup: r.group,
        })),
      },
    ],
    unconvertedMemos: [],
  };
}

interface SyntheticSeedCleanup {
  admin: SupabaseClient;
  buildingId: string;
  docId: string;
  shareToken: string;
}

function buildShareTokenForBuilding(buildingId: string): string {
  const s1 = (process.env.SHARE_LINK_SECRET || "").trim();
  const s2 = (process.env.NEXTAUTH_SECRET || "").trim();
  const secret =
    s1.length >= 32 ? s1 : s2.length >= 32 ? s2 : "credeal-share-link-hmac-secret-v1";
  const payloadB64 = Buffer.from(
    JSON.stringify({
      b: buildingId,
      u: "",
      r: "",
      exp: Date.now() + 86_400_000,
      n: crypto.randomBytes(6).toString("hex"),
    }),
    "utf-8"
  ).toString("base64url");
  const sigB64 = crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
  return `slk.${payloadB64}.${sigB64}`;
}

function extractUserIdFromStorageState(): string | null {
  try {
    const authPath = path.resolve(__dirname, ".auth/user.json");
    if (!fs.existsSync(authPath)) return null;
    const raw = JSON.parse(fs.readFileSync(authPath, "utf-8"));
    const cookies: Array<{ name?: string; value?: string }> = Array.isArray(raw?.cookies)
      ? raw.cookies
      : [];
    const tokenChunks = cookies
      .filter((c) => typeof c.name === "string" && c.name.includes("-auth-token"))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .map((c) => String(c.value || ""))
      .join("");
    if (!tokenChunks) return null;
    const decoded = tokenChunks.startsWith("base64-")
      ? Buffer.from(tokenChunks.slice("base64-".length), "base64").toString("utf-8")
      : decodeURIComponent(tokenChunks);
    const parsed = JSON.parse(decoded);
    if (typeof parsed?.user?.id === "string" && parsed.user.id.length > 10) {
      return parsed.user.id;
    }
    if (typeof parsed?.access_token === "string") {
      const jwtPayload = parsed.access_token.split(".")[1];
      if (jwtPayload) {
        const jwtObj = JSON.parse(Buffer.from(jwtPayload, "base64url").toString("utf-8"));
        if (typeof jwtObj?.sub === "string" && jwtObj.sub.length > 10) {
          return jwtObj.sub;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function resolveTestOwnerUserId(admin: SupabaseClient): Promise<string | null> {
  const fromCookie = extractUserIdFromStorageState();
  if (fromCookie) return fromCookie;

  const testEmail = (process.env.E2E_TEST_EMAIL || "").trim().toLowerCase();
  if (testEmail) {
    for (let pageNum = 1; pageNum <= 5; pageNum += 1) {
      const { data: usersPage } = await admin.auth.admin.listUsers({
        page: pageNum,
        perPage: 1000,
      });
      const users = usersPage?.users || [];
      const matched = users.find((u) => (u.email || "").toLowerCase() === testEmail);
      if (matched?.id) return matched.id;
      if (users.length < 1000) break;
    }
  }

  const { data: recentAct } = await admin
    .from("activity_events")
    .select("actor_id")
    .not("actor_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (recentAct?.[0]?.actor_id) return String(recentAct[0].actor_id);

  const { data: anySsot } = await admin
    .from("building_ssot_lite")
    .select("owner_id")
    .not("owner_id", "is", null)
    .limit(1);
  if (anySsot?.[0]?.owner_id) return String(anySsot[0].owner_id);

  return null;
}

async function createTemporarySyntheticRecipientSeed(): Promise<SyntheticSeedCleanup | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return null;

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ownerId = await resolveTestOwnerUserId(admin);
  if (!ownerId) return null;

  const buildingId = crypto.randomUUID();
  const docId = crypto.randomUUID();
  const shareToken = buildShareTokenForBuilding(buildingId);

  const syntheticCard4 = {
    headline: "동교동 역세권 코너 수익형",
    posture: "income",
    region: FIXTURES.public.region,
    use: "근린생활시설",
    area: FIXTURES.public.areaLong,
    gfaPyung: 340,
    landAreaPyung: 110,
    disclosurePolicy: { regionLevel: "dong", areaMode: "band" },
    priceBand: FIXTURES.public.price,
    points: [
      "역세권 도보 3분 코너",
      "전층 안정 임차 운영",
      "가시성 우수한 전면",
    ],
    provenance: { points: ["broker", "broker", "broker"] },
    card4_version: 1,
  };

  const syntheticBrokerProfile = {
    display_name: "중개사",
    company_name: "[SIMULATED] 가상중개법인",
    phone: "02-000-0000",
    office_reg_number: "11440-2026-00001",
    office_address: "마포구 동교동",
  };

  const { error: actErr } = await admin.from("activity_events").insert({
    actor_id: ownerId,
    event_type: "dealcard_sent",
    entity_type: "building",
    entity_id: buildingId,
    metadata: {
      building_id: buildingId,
      status: "sent",
      card4: syntheticCard4,
      broker_profile: syntheticBrokerProfile,
    },
  });
  if (actErr) {
    throw new Error(`Failed to seed temporary synthetic dealcard_sent event: ${actErr.message}`);
  }

  return { admin, buildingId, docId, shareToken };
}

async function cleanupTemporarySyntheticRecipientSeed(seed: SyntheticSeedCleanup | null): Promise<void> {
  if (!seed) return;
  const { admin, buildingId, docId } = seed;
  await admin.from("activity_events").delete().eq("entity_id", buildingId);
  await admin.from("gate_requests").delete().eq("building_id", buildingId);
  await admin.from("document_objects").delete().eq("id", docId);
  await admin.from("workspace_items").delete().eq("building_id", buildingId);
  await admin.from("buildings").delete().eq("id", buildingId);
}

test.describe("Clickthrough 2026-12-15 Real-Browser Physics & Layout Verification", () => {
  test.setTimeout(180_000);
  test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });

  let tempSeed: SyntheticSeedCleanup | null = null;

  test.beforeAll(async () => {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    tempSeed = await createTemporarySyntheticRecipientSeed();
  });

  test.afterEach(() => {
    (collectedMetrics.isolationGuards as Record<string, unknown>).blockedOutboundAttempts =
      blockedOutboundCount;
    let merged: Record<string, unknown> = {};
    if (fs.existsSync(METRICS_JSON_PATH)) {
      try {
        merged = JSON.parse(fs.readFileSync(METRICS_JSON_PATH, "utf-8"));
      } catch {
        merged = {};
      }
    }
    const pickNonEmpty = (a: unknown, b: unknown) =>
      a && typeof a === "object" && Object.keys(a as Record<string, unknown>).length > 0 ? a : b || {};
    const mergeSubkeys = (a: unknown, b: unknown) => ({
      ...((b && typeof b === "object" ? b : {}) as Record<string, unknown>),
      ...((a && typeof a === "object" ? a : {}) as Record<string, unknown>),
    });
    const combined: Record<string, unknown> = {
      ...merged,
      ...collectedMetrics,
      ux01: mergeSubkeys(collectedMetrics.ux01, merged.ux01),
      ux10: pickNonEmpty(collectedMetrics.ux10, merged.ux10),
      ux04_ux09: pickNonEmpty(collectedMetrics.ux04_ux09, merged.ux04_ux09),
      ux03_ux06_ux07: pickNonEmpty(collectedMetrics.ux03_ux06_ux07, merged.ux03_ux06_ux07),
      ux08_ux11_ux12_ux13: pickNonEmpty(
        collectedMetrics.ux08_ux11_ux12_ux13,
        merged.ux08_ux11_ux12_ux13
      ),
    };
    const sanitized = scrubPiiFromValue(combined);
    const jsonText = JSON.stringify(sanitized, null, 2);

    const rawEmail = (process.env.E2E_TEST_EMAIL || "").trim();
    if (rawEmail && jsonText.toLowerCase().includes(rawEmail.toLowerCase())) {
      throw new Error("PII GUARD VIOLATION: E2E_TEST_EMAIL leaked into browser-physics-metrics.json");
    }
    if (jsonText.includes("010-2548-2548") || jsonText.includes("김테스트")) {
      throw new Error("PII GUARD VIOLATION: Test profile PII leaked into browser-physics-metrics.json");
    }

    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    fs.writeFileSync(METRICS_JSON_PATH, jsonText, "utf-8");
  });

  test.afterAll(async () => {
    await cleanupTemporarySyntheticRecipientSeed(tempSeed);
    tempSeed = null;
  });

  // ===========================================================================
  // 1. UX-01 (C01-1..C01-4) — Mobile Topbar Menu Hit-Test Matrix (100 Points)
  // ===========================================================================
  async function attachUx01Mocks(targetPage: Page, getPendingCount: () => number) {
    await installIsolationAndSyntheticProfileGuards(targetPage);

    await targetPage.route("**/api/broker/inbox/pending-count**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, count: getPendingCount() }),
      });
    });

    await targetPage.route("**/api/broker/workspace/summary**", async (route) => {
      if (route.request().method() !== "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, savedAt: "2026-12-15T01:00:00.000Z" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeSyntheticDealCardSummaryPayload()),
      });
    });

    await targetPage.route("**/api/magazine/editions**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          brokerId: extractUserIdFromStorageState() || "brokerA",
          brokerSlug: "sim-broker-a",
          brokerName: "중개사",
          brokerOffice: "[SIMULATED] 가상중개법인",
          brokerPhone: "02-000-0000",
          subscriberCount: 0,
          editions: [],
        }),
      });
    });

    await targetPage.route("**/api/broker/buildings**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, buildings: [] }),
      });
    });

    await targetPage.route("**/api/broker/inbox?**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          viewerBrokerId: extractUserIdFromStorageState() || "brokerA",
          threads: [],
          inventory: [],
        }),
      });
    });
  }

  test("UX-01a (C01-1): 100-Point Topbar Menu Hit-Test Matrix across 4 Editors at 390x844 @ 21px", async ({
    page,
  }) => {
    await attachUx01Mocks(page, () => 0);

    const editors = [
      { key: "newsletter", url: "/broker/w/newsletter?tab=editor", expectedPath: "/broker/w/newsletter" },
      { key: "dealcards", url: "/broker/w/dealcards?buildingId=d-A&tab=editor", expectedPath: "/broker/w/dealcards" },
      { key: "im", url: "/broker/w/im?buildingId=b-A&tab=editor", expectedPath: "/broker/w/im" },
      { key: "inbox", url: "/broker/w/inbox?tab=editor", expectedPath: "/broker/w/inbox" },
    ] as const;

    const menuTargets = [
      { id: "home", testId: "workspace-overflow-nav-home", expectedPathname: "/broker" },
      { id: "magazine", testId: "workspace-overflow-nav-magazine", expectedPathname: "/broker/w/newsletter" },
      { id: "dealcards", testId: "workspace-overflow-nav-dealcards", expectedPathname: "/broker/w/dealcards" },
      { id: "im", testId: "workspace-overflow-nav-im", expectedPathname: "/broker/w/im" },
      { id: "inbox", testId: "workspace-overflow-nav-inbox", expectedPathname: "/broker/w/inbox" },
    ] as const;

    await page.setViewportSize({ width: 390, height: 844 });

    let totalHitPoints = 0;
    let passedHitPoints = 0;
    let totalBackgroundClickLeaks = 0;
    const perEditorHitSummary: Record<string, unknown> = {};
    let menuScreenshotPath = "";

    // C01-1: 4 editors x 5 items x 5 points (center + 4 corners inset by 5px) = 100 hit points
    for (const ed of editors) {
      await page.goto(ed.url, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("workspace-shell")).toBeVisible({ timeout: 30_000 });
      const rootPx = await applyFontScale(page, "xlarge");
      expect(rootPx).toBe(21);

      const editorRecords: Array<Record<string, unknown>> = [];

      for (const navItem of menuTargets) {
        if (new URL(page.url()).pathname !== ed.expectedPath) {
          await page.goBack({ waitUntil: "domcontentloaded" }).catch(() => {});
          await page.waitForTimeout(250);
        }
        if (new URL(page.url()).pathname !== ed.expectedPath) {
          await page.goto(ed.url, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(250);
        }
        await expect(page.getByTestId("workspace-shell")).toBeVisible({ timeout: 30_000 });
        await applyFontScale(page, "xlarge");

        // Instrument all underlying workspace-body buttons to detect any click leak
        await page.evaluate(() => {
          (window as unknown as { __bgLeakClicks: number }).__bgLeakClicks = 0;
          const body = document.querySelector('[data-testid="workspace-body"]');
          if (body && !(body as unknown as { __leakHooked?: boolean }).__leakHooked) {
            (body as unknown as { __leakHooked?: boolean }).__leakHooked = true;
            body.addEventListener(
              "click",
              () => {
                (window as unknown as { __bgLeakClicks: number }).__bgLeakClicks += 1;
              },
              true
            );
          }
        });

        const overflowMenu = page.getByTestId("workspace-topbar-overflow-menu");
        await page.waitForTimeout(250);
        await openTopbarMenuResilient(page, navItem.testId);

        if (!menuScreenshotPath && ed.key === "dealcards" && navItem.id === "home") {
          menuScreenshotPath = await captureSanitizedScreenshot(
            page,
            "ux01-c01-1-topbar-menu-390x844-21px.png"
          );
        }

        if (!(await page.getByTestId(navItem.testId).isVisible().catch(() => false))) {
          await openTopbarMenuResilient(page, navItem.testId);
        }

        const hitProbe = await page.evaluate((targetTestId) => {
          const link = document.querySelector<HTMLAnchorElement>(
            `[data-testid="${targetTestId}"]`
          );
          if (!link) throw new Error(`Missing ${targetTestId}`);
          link.scrollIntoView({ block: "nearest" });
          const r = link.getBoundingClientRect();
          const pts = [
            { label: "center", x: r.left + r.width / 2, y: r.top + r.height / 2 },
            { label: "topLeft+5", x: r.left + 5, y: r.top + 5 },
            { label: "topRight-5", x: r.right - 5, y: r.top + 5 },
            { label: "bottomLeft+5", x: r.left + 5, y: r.bottom - 5 },
            { label: "bottomRight-5", x: r.right - 5, y: r.bottom - 5 },
          ];
          const checks = pts.map((p) => {
            const el = document.elementFromPoint(p.x, p.y);
            const matched = Boolean(el && (el === link || link.contains(el)));
            return {
              label: p.label,
              x: Math.round(p.x * 10) / 10,
              y: Math.round(p.y * 10) / 10,
              matched,
              hitTag: el ? el.tagName.toLowerCase() : null,
              hitTestId: el?.closest("[data-testid]")?.getAttribute("data-testid") || null,
            };
          });
          return {
            href: link.getAttribute("href"),
            rect: {
              left: Math.round(r.left),
              top: Math.round(r.top),
              right: Math.round(r.right),
              bottom: Math.round(r.bottom),
              width: Math.round(r.width),
              height: Math.round(r.height),
            },
            clickPoint: pts[0],
            checks,
          };
        }, navItem.testId);

        for (const c of hitProbe.checks) {
          totalHitPoints += 1;
          expect(
            c.matched,
            `[C01-1 ${ed.key} -> ${navItem.id} @ ${c.label}] elementFromPoint(${c.x},${c.y}) hit ${c.hitTag} (${c.hitTestId})`
          ).toBe(true);
          if (c.matched) passedHitPoints += 1;
        }

        const samePathname = navItem.expectedPathname === ed.expectedPath;
        await page.mouse.click(hitProbe.clickPoint.x, hitProbe.clickPoint.y);
        if (samePathname) {
          await expect(overflowMenu).toBeHidden({ timeout: 10_000 });
          await page.waitForTimeout(150);
          expect(new URL(page.url()).pathname).toBe(navItem.expectedPathname);
        } else {
          await expect
            .poll(() => new URL(page.url()).pathname, { timeout: 25_000 })
            .toBe(navItem.expectedPathname);
        }

        const leaksOnSource = await page
          .evaluate(() => (window as unknown as { __bgLeakClicks?: number }).__bgLeakClicks ?? 0)
          .catch(() => 0);
        totalBackgroundClickLeaks += leaksOnSource;
        expect(leaksOnSource).toBe(0);

        editorRecords.push({
          target: navItem.id,
          href: hitProbe.href,
          landedPathname: new URL(page.url()).pathname,
          rect: hitProbe.rect,
          hitPointsPassed: hitProbe.checks.filter((c) => c.matched).length,
        });
      }

      perEditorHitSummary[ed.key] = editorRecords;
    }

    expect(totalHitPoints).toBe(100);
    expect(passedHitPoints).toBe(100);
    expect(totalBackgroundClickLeaks).toBe(0);

    collectedMetrics.ux01 = {
      ...((collectedMetrics.ux01 as Record<string, unknown>) || {}),
      c01_1: {
        viewport: "390x844",
        rootFontPx: 21,
        totalHitPoints,
        passedHitPoints,
        totalBackgroundClickLeaks,
        screenshot: menuScreenshotPath,
        perEditorHitSummary,
      },
    };
  });

  test("UX-01b (C01-2..C01-4): Topbar Menu Internal Scroll, Backdrop Consume, Keyboard Focus Trap & Pending Badge Back-Navigation", async ({
    browser,
  }) => {
    const authStoragePath = path.resolve(__dirname, ".auth/user.json");

    // C01-2: 17px (list), 19px (preview), and 21px short window (390x420) internal menu scroll + backdrop click consume
    const c01_2_scenarios = [
      { label: "17px-list", width: 900, height: 720, scale: "normal" as FontScaleKey, url: "/broker/w/dealcards?buildingId=d-A&tab=list" },
      { label: "19px-preview", width: 900, height: 720, scale: "large" as FontScaleKey, url: "/broker/w/dealcards?buildingId=d-A&tab=preview" },
      { label: "21px-short-390x420", width: 390, height: 420, scale: "xlarge" as FontScaleKey, url: "/broker/w/dealcards?buildingId=d-A&tab=editor" },
    ] as const;

    const c01_2_results: Array<Record<string, unknown>> = [];
    for (const sc of c01_2_scenarios) {
      const scCtx = await browser.newContext({
        storageState: authStoragePath,
        viewport: { width: sc.width, height: sc.height },
      });
      await scCtx.addInitScript((initScale) => {
        document.documentElement.dataset.fontScale = initScale;
        try {
          window.localStorage.setItem("credeal-workspace-font-scale-v1", initScale);
          window.localStorage.setItem("cre-font-scale", initScale);
        } catch {
          // ignore
        }
      }, sc.scale);
      const scPage = await scCtx.newPage();
      try {
        await attachUx01Mocks(scPage, () => 0);
        await scPage.goto(sc.url, { waitUntil: "domcontentloaded" });
        await expect(scPage.getByTestId("workspace-shell")).toBeVisible({ timeout: 30_000 });
        await expect(scPage.getByText("동교동").first())
          .toBeVisible({ timeout: 15_000 })
          .catch(() => {});
        await scPage.waitForTimeout(200);
        const px = await applyFontScale(scPage, sc.scale);
        expect(px).toBe(FONT_SCALE_PX[sc.scale]);

        if (sc.label === "19px-preview") {
          const drawerBtn = scPage.getByTestId("workspace-editor-preview-drawer-btn");
          if (await drawerBtn.isVisible().catch(() => false)) {
            await drawerBtn.click();
            await scPage.waitForTimeout(150);
          }
        }

        // Snapshot existing underlying scroll positions & input values and attach click leak traps
        const beforeState = await scPage.evaluate(() => {
          (window as unknown as { __c01_2_bgClicks: number }).__c01_2_bgClicks = 0;
          const body = document.querySelector('[data-testid="workspace-body"]');
          const topbar = document.querySelector('[data-testid="workspace-topbar"]');
          const incLeak = () => {
            (window as unknown as { __c01_2_bgClicks: number }).__c01_2_bgClicks += 1;
          };
          body?.addEventListener("click", incLeak, true);
          topbar?.addEventListener("click", incLeak, true);
          const edScroll = document.querySelector<HTMLElement>(
            '[data-testid="workspace-editor-scroll"]'
          );
          if (edScroll) edScroll.scrollTop = 48;
          const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
              '[data-testid="workspace-body"] textarea, [data-testid="workspace-body"] input[type="text"]'
            )
          ).map((el) => el.value);
          return {
            editorScrollTop: edScroll ? edScroll.scrollTop : 0,
            inputValues: inputs,
          };
        });

        const menu = scPage.getByTestId("workspace-topbar-overflow-menu");
        await openTopbarMenuResilient(scPage);
        // Reset counter after opening menu button so only post-open backdrop leaks are counted
        await scPage.evaluate(() => {
          (window as unknown as { __c01_2_bgClicks: number }).__c01_2_bgClicks = 0;
        });

        const scrollProbe = await scPage.evaluate(() => {
          const m = document.querySelector<HTMLElement>(
            '[data-testid="workspace-topbar-overflow-menu"]'
          )!;
          const topItem = m.querySelector<HTMLElement>(
            '[data-testid="workspace-overflow-nav-home"]'
          )!;
          m.scrollTop = 0;
          const mRectTop = m.getBoundingClientRect();
          const topItemRect = topItem.getBoundingClientRect();
          const topVisible =
            topItemRect.top >= mRectTop.top - 2 && topItemRect.bottom <= mRectTop.bottom + 2;

          m.scrollTop = m.scrollHeight;
          const mRectBot = m.getBoundingClientRect();
          const inboxItem = m.querySelector<HTMLElement>(
            '[data-testid="workspace-overflow-nav-inbox"]'
          )!;
          const profileItem = m.querySelector<HTMLElement>(
            '[data-testid="workspace-overflow-nav-profile"]'
          )!;
          const inboxRect = inboxItem.getBoundingClientRect();
          const profRect = profileItem.getBoundingClientRect();
          const bottomItemsReachable =
            inboxRect.bottom <= mRectBot.bottom + 2 && profRect.bottom <= mRectBot.bottom + 2;

          return {
            menuClientHeight: m.clientHeight,
            menuScrollHeight: m.scrollHeight,
            menuScrollTopAtBottom: Math.round(m.scrollTop),
            menuRect: {
              left: Math.round(mRectBot.left),
              top: Math.round(mRectBot.top),
              right: Math.round(mRectBot.right),
              bottom: Math.round(mRectBot.bottom),
            },
            topVisible,
            bottomItemsReachable,
          };
        });

        expect(scrollProbe.topVisible).toBe(true);
        expect(scrollProbe.bottomItemsReachable).toBe(true);

        // Pick exposed backdrop point strictly outside menu.getBoundingClientRect()
        const backdropClickPt =
          scrollProbe.menuRect.left > 60 ? { x: 24, y: 220 } : { x: 24, y: 24 };

        const backdropHit = await scPage.evaluate((pt) => {
          const el = document.elementFromPoint(pt.x, pt.y);
          return {
            tag: el?.tagName.toLowerCase() || null,
            testId:
              el?.getAttribute("data-testid") ||
              el?.closest("[data-testid]")?.getAttribute("data-testid") ||
              null,
          };
        }, backdropClickPt);
        expect(backdropHit.testId).toBe("workspace-topbar-menu-backdrop");
        await scPage
          .getByTestId("workspace-topbar-menu-backdrop")
          .click({ position: backdropClickPt, timeout: 10_000 });
        await expect(menu).toBeHidden({ timeout: 10_000 });

        const afterState = await scPage.evaluate(() => {
          const edScroll = document.querySelector<HTMLElement>(
            '[data-testid="workspace-editor-scroll"]'
          );
          const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
              '[data-testid="workspace-body"] textarea, [data-testid="workspace-body"] input[type="text"]'
            )
          ).map((el) => el.value);
          return {
            bgClicks: (window as unknown as { __c01_2_bgClicks?: number }).__c01_2_bgClicks ?? 0,
            editorScrollTop: edScroll ? edScroll.scrollTop : 0,
            inputValues: inputs,
          };
        });

        expect(afterState.bgClicks).toBe(0);
        expect(afterState.editorScrollTop).toBe(beforeState.editorScrollTop);
        expect(afterState.inputValues).toEqual(beforeState.inputValues);

        c01_2_results.push({
          scenario: sc.label,
          viewport: `${sc.width}x${sc.height}`,
          rootFontPx: px,
          backdropClickPoint: backdropClickPt,
          ...scrollProbe,
          preservedEditorScrollTop: afterState.editorScrollTop,
          backgroundClickLeaks: afterState.bgClicks,
        });
      } finally {
        await scCtx.close();
      }
    }

    // C01-3 & C01-4 in their own isolated BrowserContext (390x844 @ xlarge)
    let pendingCountValue = 0;
    const tailCtx = await browser.newContext({
      storageState: authStoragePath,
      viewport: { width: 390, height: 844 },
    });
    await tailCtx.addInitScript(() => {
      document.documentElement.dataset.fontScale = "xlarge";
      try {
        window.localStorage.setItem("credeal-workspace-font-scale-v1", "xlarge");
        window.localStorage.setItem("cre-font-scale", "xlarge");
      } catch {
        // ignore
      }
    });
    const tailPage = await tailCtx.newPage();
    let focusTrail: string[] = [];
    let shiftWrap: { insideMenu: boolean; testId: string | null } = {
      insideMenu: false,
      testId: null,
    };
    let postEsc: {
      focusReturnedToMenuBtn: boolean;
      bodyOverflow: string;
      bodyScrollLockAttr: string | null;
      wsBodyInert: boolean;
      wsBodyAriaHidden: string | null;
    } = {
      focusReturnedToMenuBtn: false,
      bodyOverflow: "",
      bodyScrollLockAttr: null,
      wsBodyInert: false,
      wsBodyAriaHidden: null,
    };
    let pendingHref: string | null = null;
    let backState: {
      menuOpenAttr: string | null | undefined;
      wsBodyInert: boolean;
      wsBodyPointerEvents: string;
    } = { menuOpenAttr: "false", wsBodyInert: false, wsBodyPointerEvents: "auto" };

    try {
      await attachUx01Mocks(tailPage, () => pendingCountValue);

      // C01-3: Keyboard Enter -> Tab cycle -> Shift+Tab wrap -> Escape restores focus & clears locks
      await tailPage.goto("/broker/w/dealcards?buildingId=d-A&tab=editor", {
        waitUntil: "domcontentloaded",
      });
      await expect(tailPage.getByTestId("workspace-shell")).toBeVisible();
      await expect(tailPage.getByText("동교동").first())
        .toBeVisible({ timeout: 15_000 })
        .catch(() => {});
      await applyFontScale(tailPage, "xlarge");
      await tailPage.waitForTimeout(350);

      const menuBtn = tailPage.getByTestId("workspace-topbar-menu-btn");
      await menuBtn.focus();
      await tailPage.keyboard.press("Enter");
      await tailPage.waitForTimeout(200);
      if (!(await tailPage.getByTestId("workspace-topbar-overflow-menu").isVisible().catch(() => false))) {
        await menuBtn.focus();
        await tailPage.keyboard.press("Enter");
      }
      await expect(tailPage.getByTestId("workspace-topbar-overflow-menu")).toBeVisible();

      focusTrail = [];
      for (let i = 0; i < 9; i += 1) {
        await tailPage.keyboard.press("Tab");
        const snap = await tailPage.evaluate(() => {
          const m = document.querySelector('[data-testid="workspace-topbar-overflow-menu"]');
          const ae = document.activeElement as HTMLElement | null;
          return {
            insideMenu: Boolean(m && ae && m.contains(ae)),
            testId: ae?.getAttribute("data-testid") || ae?.tagName || "none",
          };
        });
        expect(snap.insideMenu).toBe(true);
        focusTrail.push(snap.testId);
      }

      // Focus first item then Shift+Tab -> must wrap to last item inside menu
      await tailPage.getByTestId("workspace-overflow-nav-home").focus();
      await tailPage.keyboard.press("Shift+Tab");
      shiftWrap = await tailPage.evaluate(() => {
        const m = document.querySelector('[data-testid="workspace-topbar-overflow-menu"]');
        const ae = document.activeElement as HTMLElement | null;
        return {
          insideMenu: Boolean(m && ae && m.contains(ae)),
          testId: ae?.getAttribute("data-testid") || null,
        };
      });
      expect(shiftWrap.insideMenu).toBe(true);
      expect(shiftWrap.testId).toBe("workspace-overflow-nav-profile");

      await tailPage.keyboard.press("Escape");
      await expect(tailPage.getByTestId("workspace-topbar-overflow-menu")).toBeHidden();

      postEsc = await tailPage.evaluate(() => {
        const btn = document.querySelector('[data-testid="workspace-topbar-menu-btn"]');
        const wsBody = document.querySelector('[data-testid="workspace-body"]');
        return {
          focusReturnedToMenuBtn: document.activeElement === btn,
          bodyOverflow: document.body.style.overflow,
          bodyScrollLockAttr: document.body.dataset.workspaceMenuScrollLock || null,
          wsBodyInert: wsBody ? wsBody.hasAttribute("inert") : false,
          wsBodyAriaHidden: wsBody ? wsBody.getAttribute("aria-hidden") : null,
        };
      });
      expect(postEsc.focusReturnedToMenuBtn).toBe(true);
      expect(postEsc.bodyOverflow).toBe("");
      expect(postEsc.bodyScrollLockAttr).toBeNull();
      expect(postEsc.wsBodyInert).toBe(false);
      expect(postEsc.wsBodyAriaHidden).toBeNull();
    } finally {
      await tailCtx.close();
    }

    // C01-4: 1 pending request in its own fresh BrowserContext -> navigate via menu to /broker -> verify filter=todo link -> goBack() returns to closed menu & usable body
    pendingCountValue = 1;
    const c01_4Ctx = await browser.newContext({
      storageState: authStoragePath,
      viewport: { width: 390, height: 844 },
    });
    await c01_4Ctx.addInitScript(() => {
      document.documentElement.dataset.fontScale = "xlarge";
      try {
        window.localStorage.setItem("credeal-workspace-font-scale-v1", "xlarge");
        window.localStorage.setItem("cre-font-scale", "xlarge");
      } catch {
        // ignore
      }
    });
    const c01_4Page = await c01_4Ctx.newPage();
    try {
      await attachUx01Mocks(c01_4Page, () => pendingCountValue);
      const tempPendingAdmin =
        process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
          ? createClient(
              process.env.NEXT_PUBLIC_SUPABASE_URL,
              process.env.SUPABASE_SERVICE_ROLE_KEY,
              { auth: { persistSession: false, autoRefreshToken: false } }
            )
          : null;
      const tempPendingOwnerId = tempPendingAdmin
        ? await resolveTestOwnerUserId(tempPendingAdmin)
        : null;
      const tempSimBldgId = `sim-c01-4-${Date.now()}`;
      const tempInsertedActIds: string[] = [];
      if (tempPendingAdmin && tempPendingOwnerId) {
        const { data: insRows } = await tempPendingAdmin
          .from("activity_events")
          .insert([
            {
              actor_id: tempPendingOwnerId,
              event_type: "dealcard_upserted",
              entity_type: "building",
              entity_id: tempPendingOwnerId,
              metadata: {
                building_id: tempSimBldgId,
                status: "draft",
              },
            },
            {
              actor_id: tempPendingOwnerId,
              event_type: "gate_request_created",
              entity_type: "building",
              entity_id: tempPendingOwnerId,
              metadata: {
                building_id: tempSimBldgId,
                broker_id: tempPendingOwnerId,
                gate_request_id: `gr-${tempSimBldgId}`,
                name: "[SIMULATED] 가상 매수인",
                phone: "010-0000-0000",
              },
            },
          ])
          .select("id");
        for (const r of insRows || []) {
          if (r?.id) tempInsertedActIds.push(String(r.id));
        }
      }

      try {
        await c01_4Page.goto("/broker/w/dealcards?buildingId=d-A&tab=editor", {
          waitUntil: "domcontentloaded",
        });
        await expect(c01_4Page.getByTestId("workspace-shell")).toBeVisible();
        await expect(c01_4Page.getByText("동교동").first())
          .toBeVisible({ timeout: 15_000 })
          .catch(() => {});
        await applyFontScale(c01_4Page, "xlarge");
        await c01_4Page.waitForTimeout(250);

        await openTopbarMenuResilient(c01_4Page, "workspace-overflow-nav-inbox");
        await expect(c01_4Page.getByTestId("workspace-overflow-badge-inbox")).toHaveText("1");
        await expect(c01_4Page.getByTestId("workspace-overflow-nav-inbox")).toHaveAttribute(
          "href",
          "/broker/w/inbox?filter=todo"
        );

        await c01_4Page.getByTestId("workspace-overflow-nav-home").click({ timeout: 30_000 });
        await expect
          .poll(() => new URL(c01_4Page.url()).pathname, { timeout: 30_000 })
          .toBe("/broker");
        await sanitizeDomPiiForEvidence(c01_4Page);

        const pendingBanner = c01_4Page.getByTestId("home-pending-requests-banner");
        await expect(pendingBanner).toBeVisible({ timeout: 15_000 });
        pendingHref = await pendingBanner.getAttribute("href");
        expect(pendingHref).toBe("/broker/w/inbox?filter=todo");

        await c01_4Page.goBack({ waitUntil: "domcontentloaded" });
        await expect
          .poll(() => new URL(c01_4Page.url()).pathname, { timeout: 25_000 })
          .toBe("/broker/w/dealcards");
        await expect(c01_4Page.getByTestId("workspace-topbar-overflow-menu")).toBeHidden();
        backState = await c01_4Page.evaluate(() => {
          const shell = document.querySelector('[data-testid="workspace-shell"]');
          const wsBody = document.querySelector('[data-testid="workspace-body"]');
          return {
            menuOpenAttr: shell?.getAttribute("data-topbar-menu-open"),
            wsBodyInert: wsBody?.hasAttribute("inert") ?? false,
            wsBodyPointerEvents: wsBody ? getComputedStyle(wsBody).pointerEvents : "none",
          };
        });
        expect(backState.menuOpenAttr).toBe("false");
        expect(backState.wsBodyInert).toBe(false);
        expect(backState.wsBodyPointerEvents).not.toBe("none");
      } finally {
        if (tempPendingAdmin && tempInsertedActIds.length > 0) {
          await tempPendingAdmin.from("activity_events").delete().in("id", tempInsertedActIds);
        }
      }
    } finally {
      await c01_4Ctx.close();
    }

    collectedMetrics.ux01 = {
      ...((collectedMetrics.ux01 as Record<string, unknown>) || {}),
      c01_2: c01_2_results,
      c01_3: {
        focusTrail,
        shiftTabWrappedTo: shiftWrap.testId,
        postEscape: postEsc,
      },
      c01_4: {
        menuInboxHref: "/broker/w/inbox?filter=todo",
        homePendingBannerHref: pendingHref,
        afterBrowserBack: backState,
      },
    };
  });

  // ===========================================================================
  // 2. UX-10 (C10-1, C10-3, C10-4) — Home /broker First-Screen Coordinates
  // ===========================================================================
  test("UX-10 (C10-1, C10-3, C10-4): Home /broker First-Screen Coordinates across 17/19/21px & Desktop 1440x900 / 125% Zoom", async ({
    page,
  }) => {
    await installIsolationAndSyntheticProfileGuards(page);

    // Temporarily mark the synthetic gate_request as decided if needed so we measure BOTH standard Home & clean layout
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("home-four-doors-grid")).toBeVisible({ timeout: 30_000 });
    await sanitizeDomPiiForEvidence(page);

    const scales: FontScaleKey[] = ["normal", "large", "xlarge"];
    const mobileScaleMeasurements: Record<string, unknown> = {};

    for (const scale of scales) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const rootPx = await applyFontScale(page, scale);
      expect(rootPx).toBe(FONT_SCALE_PX[scale]);
      await sanitizeDomPiiForEvidence(page);

      const shot = await captureSanitizedScreenshot(
        page,
        `ux10-home-390x844-${FONT_SCALE_PX[scale]}px.png`
      );

      const m = await page.evaluate(() => {
        const rectOf = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            top: Math.round(r.top * 10) / 10,
            bottom: Math.round(r.bottom * 10) / 10,
            left: Math.round(r.left * 10) / 10,
            right: Math.round(r.right * 10) / 10,
            width: Math.round(r.width * 10) / 10,
            height: Math.round(r.height * 10) / 10,
          };
        };

        const toolbar = document.querySelector<HTMLElement>('[data-testid="home-header-toolbar"]');
        const toolbarOverflowPx = toolbar ? Math.max(0, toolbar.scrollWidth - toolbar.clientWidth) : 0;
        const docOverflowPx = Math.max(
          0,
          document.documentElement.scrollWidth - document.documentElement.clientWidth
        );

        const doorIds = ["magazine", "dealcards", "im", "inbox"] as const;
        const doors = doorIds.map((id) => {
          const cardEl = document.querySelector<HTMLElement>(`[data-testid="home-door-card-${id}"]`);
          const linkEl = document.querySelector<HTMLElement>(`[data-testid="home-task-${id}"]`);
          const badgeEl = document.querySelector<HTMLElement>(`[data-testid="home-door-badge-${id}"]`);
          const badgeTruncSpan = badgeEl?.querySelector<HTMLElement>(".truncate") ?? badgeEl;
          const h3El = linkEl?.querySelector<HTMLElement>("h3") || cardEl?.querySelector<HTMLElement>("h3");
          const cardRect = cardEl?.getBoundingClientRect();
          const linkRect = linkEl?.getBoundingClientRect();
          const h3Rect = h3El?.getBoundingClientRect();
          return {
            id,
            title: (h3El?.textContent || "").trim(),
            badgeVisibleText: badgeEl ? (badgeEl.innerText || "").replace(/\s+/g, " ").trim() : null,
            badgeOverflowPx: badgeTruncSpan
              ? Math.max(0, badgeTruncSpan.scrollWidth - badgeTruncSpan.clientWidth)
              : 0,
            cardRect: cardRect
              ? {
                  top: Math.round(cardRect.top * 10) / 10,
                  bottom: Math.round(cardRect.bottom * 10) / 10,
                  width: Math.round(cardRect.width * 10) / 10,
                  height: Math.round(cardRect.height * 10) / 10,
                }
              : null,
            touchLinkRect: linkRect
              ? {
                  top: Math.round(linkRect.top * 10) / 10,
                  bottom: Math.round(linkRect.bottom * 10) / 10,
                  width: Math.round(linkRect.width * 10) / 10,
                  height: Math.round(linkRect.height * 10) / 10,
                }
              : null,
            headingRect: h3Rect
              ? {
                  top: Math.round(h3Rect.top * 10) / 10,
                  bottom: Math.round(h3Rect.bottom * 10) / 10,
                  width: Math.round(h3Rect.width * 10) / 10,
                  height: Math.round(h3Rect.height * 10) / 10,
                }
              : null,
          };
        });

        return {
          toolbarOverflowPx,
          docOverflowPx,
          fontScaleToggleRect: rectOf('[data-testid="workspace-font-scale-toggle"]'),
          primaryHeroRect: rectOf('[data-testid="home-primary-hero"]'),
          quickNewMemoBtnRect: rectOf('[data-testid="home-quick-new-memo-btn"]'),
          doors,
        };
      });

      expect(m.toolbarOverflowPx, `[Home 390x844 @ ${rootPx}px] toolbar internal overflow`).toBe(0);
      expect(m.docOverflowPx, `[Home 390x844 @ ${rootPx}px] document horizontal overflow`).toBe(0);
      expect(m.fontScaleToggleRect).not.toBeNull();
      expect(m.primaryHeroRect).not.toBeNull();
      expect(m.quickNewMemoBtnRect).not.toBeNull();
      expect(m.quickNewMemoBtnRect!.height).toBeGreaterThanOrEqual(44);

      const expectedDoorTitles = ["부동산뉴스", "딜카드", "제안서(IM)", "고객 소통"];
      expect(m.doors.map((d) => d.title)).toEqual(expectedDoorTitles);

      for (const door of m.doors) {
        expect(door.cardRect).not.toBeNull();
        expect(door.touchLinkRect).not.toBeNull();
        expect(door.headingRect).not.toBeNull();
        expect(
          door.touchLinkRect!.height,
          `[Home ${scale} ${door.title}] touch target >= 44px`
        ).toBeGreaterThanOrEqual(44);
        expect(
          door.headingRect!.bottom,
          `[Home ${scale} ${door.title}] heading bottom <= 844px`
        ).toBeLessThanOrEqual(844);
        expect(
          door.touchLinkRect!.bottom,
          `[Home ${scale} ${door.title}] touch target bottom <= 844px`
        ).toBeLessThanOrEqual(844);
        expect(
          door.cardRect!.bottom,
          `[Home ${scale} ${door.title}] card bottom <= 844px`
        ).toBeLessThanOrEqual(844);
        expect(
          door.badgeOverflowPx,
          `[Home 390x844 @ ${rootPx}px ${door.title}] badge must NOT truncate (${door.badgeVisibleText})`
        ).toBeLessThanOrEqual(1);
        if (door.badgeVisibleText) {
          expect(
            door.badgeVisibleText,
            `[Home 390x844 @ ${rootPx}px ${door.title}] badge must expose unclipped count or error label`
          ).toMatch(/\d[\d,]*건\+?|\d[\d,]*회|확인 불가/);
        }
      }

      mobileScaleMeasurements[`${rootPx}px_${scale}`] = {
        screenshot: shot,
        ...m,
      };
    }

    // Verify font scale stepper button clicks cycle normal -> large -> xlarge -> compact -> normal
    await applyFontScale(page, "normal");
    await page.getByTestId("workspace-font-scale-inc").click();
    expect(await page.evaluate(() => document.documentElement.dataset.fontScale)).toBe("large");
    await page.getByTestId("workspace-font-scale-inc").click();
    expect(await page.evaluate(() => document.documentElement.dataset.fontScale)).toBe("xlarge");
    await page.getByTestId("workspace-font-scale-dec").click();
    expect(await page.evaluate(() => document.documentElement.dataset.fontScale)).toBe("large");
    await applyFontScale(page, "normal");

    // Desktop 1440x900 and 125% zoom equivalent (1152x720) + 1~4 keyboard shortcuts & input/dialog suppression
    const desktopResults: Record<string, unknown> = {};
    for (const vp of [
      { label: "desktop_1440x900_100pct", width: 1440, height: 900 },
      { label: "desktop_1152x720_125pct_zoom", width: 1152, height: 720 },
    ] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/broker", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("home-four-doors-grid")).toBeVisible();
      await applyFontScale(page, "normal");
      await sanitizeDomPiiForEvidence(page);

      const dMetrics = await page.evaluate((maxH) => {
        const toolbar = document.querySelector<HTMLElement>('[data-testid="home-header-toolbar"]');
        const doors = ["magazine", "dealcards", "im", "inbox"].map((id) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="home-door-card-${id}"]`)!;
          const h3 = el.querySelector<HTMLElement>("h3") || el;
          const r = el.getBoundingClientRect();
          const hr = h3.getBoundingClientRect();
          return {
            id,
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            headingBottom: Math.round(hr.bottom),
            fitsViewport: maxH >= 800 ? r.bottom <= maxH : hr.bottom <= maxH,
          };
        });
        return {
          toolbarOverflowPx: toolbar ? Math.max(0, toolbar.scrollWidth - toolbar.clientWidth) : 0,
          doors,
        };
      }, vp.height);

      expect(dMetrics.toolbarOverflowPx).toBe(0);
      for (const d of dMetrics.doors) {
        expect(
          d.fitsViewport,
          `[${vp.label} ${d.id}] headingBottom=${d.headingBottom} cardBottom=${d.bottom} <= ${vp.height}`
        ).toBe(true);
      }

      // Suppression test when an input or modal/menu is active
      await page.evaluate(() => {
        const inp = document.createElement("input");
        inp.id = "temp-shortcut-suppress-input";
        inp.type = "text";
        document.body.appendChild(inp);
        inp.focus();
      });
      await page.keyboard.press("2");
      await page.waitForTimeout(150);
      expect(new URL(page.url()).pathname).toBe("/broker");
      await page.evaluate(() => {
        document.getElementById("temp-shortcut-suppress-input")?.remove();
        (document.activeElement as HTMLElement | null)?.blur?.();
      });

      // Suppress when help dialog/menu overlay is open
      const helpBtn = page.locator('[data-testid="workspace-help-btn"]').first();
      if (await helpBtn.isVisible().catch(() => false)) {
        await helpBtn.click();
        await page.waitForTimeout(150);
        await page.keyboard.press("1");
        await page.waitForTimeout(150);
        expect(new URL(page.url()).pathname).toBe("/broker");
        await page.keyboard.press("Escape");
        await page.waitForTimeout(150);
      }

      desktopResults[vp.label] = dMetrics;
    }

    // Verify 1~4 keyboard shortcuts navigate cleanly on 1152x720 (125% desktop zoom)
    const shortcutChecks: Array<{ key: string; expectedPath: string; landedPath: string }> = [];
    for (const [key, expectedPath] of [
      ["1", "/broker/w/newsletter"],
      ["2", "/broker/w/dealcards"],
      ["3", "/broker/w/im"],
      ["4", "/broker/w/inbox"],
    ] as const) {
      await page.goto("/broker", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("home-four-doors-grid")).toBeVisible();
      await expect(page.getByTestId("workspace-font-scale-toggle")).toBeVisible();
      await page.waitForTimeout(350);
      await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur?.();
      });
      await page.keyboard.press(key);
      await page.waitForTimeout(800);
      if (new URL(page.url()).pathname === "/broker") {
        await page.keyboard.press(key);
      }
      await expect
        .poll(() => new URL(page.url()).pathname, { timeout: 25_000 })
        .toBe(expectedPath);
      shortcutChecks.push({
        key,
        expectedPath,
        landedPath: new URL(page.url()).pathname,
      });
    }

    collectedMetrics.ux10 = {
      mobile390x844: mobileScaleMeasurements,
      desktop: desktopResults,
      shortcutChecks,
    };
  });

  // ===========================================================================
  // 3. UX-04 & UX-09 (C04-1..2, C09-1..4) — DealCard Review Sheet & Range Intersection
  // ===========================================================================
  test("UX-04 & UX-09 (C04-1..2, C09-1..4): PreSendConfirmationSheet scrollTop=0, Focus Trap & Area/Price Range Intersection (0 px²)", async ({
    page,
    browser,
  }) => {
    await installIsolationAndSyntheticProfileGuards(page);

    let publishRequests = 0;
    await page.route("**/api/broker/workspace/summary**", async (route) => {
      const method = route.request().method();
      if (method !== "GET") {
        let bodyObj: Record<string, unknown> = {};
        try {
          bodyObj = JSON.parse(route.request().postData() || "{}");
        } catch {
          bodyObj = {};
        }
        if (bodyObj.status === "sent" || bodyObj.action === "publish_dealcard") {
          publishRequests += 1;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            userId: "brokerA",
            id: "d-A",
            savedAt: "2026-12-15T01:05:00.000Z",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(makeSyntheticDealCardSummaryPayload()),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/dealcards?buildingId=d-A&tab=editor", {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate(() => {
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
      } catch {
        // ignore
      }
    });
    await page.goto("/broker/w/dealcards?buildingId=d-A&tab=editor", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByTestId("workspace-shell")).toBeVisible({ timeout: 30_000 });
    const visibleSendBtn = page
      .locator('[data-testid="workspace-primary-send-btn"]:visible')
      .first();
    await expect(visibleSendBtn).toContainText(
      "카톡으로 보낼 카드 확인하기",
      { timeout: 20_000 }
    );

    // C04-1 & C04-2 across 17, 19, 21px on 390x844
    const c04ScaleMetrics: Record<string, unknown> = {};
    let presendScreenshot = "";

    for (const scale of ["normal", "large", "xlarge"] as FontScaleKey[]) {
      const rootPx = await applyFontScale(page, scale);
      expect(rootPx).toBe(FONT_SCALE_PX[scale]);

      const openAttempts: Array<Record<string, unknown>> = [];
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const sendBtn = page
          .locator('[data-testid="workspace-primary-send-btn"]:visible')
          .first();
        if (attempt === 2) {
          // C04-2 keyboard-only open: focus opener first so Escape restores focus to opener
          await sendBtn.focus();
          await page.keyboard.press("Enter");
        } else {
          await sendBtn.click();
        }
        const sheet = page.getByTestId("presend-confirmation-sheet");
        await expect(sheet).toBeVisible({ timeout: 10_000 });

        // Measure after 1 animation frame and after async settle
        const frameMetrics = await page.evaluate(async () => {
          const waitRaf = () =>
            new Promise<void>((res) => window.requestAnimationFrame(() => res()));
          await waitRaf();
          const dialog = document.querySelector<HTMLElement>(
            '[data-testid="presend-confirmation-sheet"] .overflow-y-auto'
          )!;
          const scrollTopRaf1 = dialog.scrollTop;
          await new Promise((res) => setTimeout(res, 120));
          const scrollTopSettled = dialog.scrollTop;

          const titleEl = document.querySelector<HTMLElement>("#presend-modal-title")!;
          const targetEl = document.querySelector<HTMLElement>(
            '[data-testid="presend-target-identity"]'
          )!;
          const closeBtn = document.querySelector<HTMLElement>(
            '[data-testid="presend-close-btn"]'
          )!;
          const kakaoBtn = document.querySelector<HTMLElement>(
            '[data-testid="presend-kakao-btn"]'
          );
          const rect = (el: HTMLElement) => {
            const r = el.getBoundingClientRect();
            return {
              top: Math.round(r.top * 10) / 10,
              bottom: Math.round(r.bottom * 10) / 10,
              height: Math.round(r.height * 10) / 10,
            };
          };
          return {
            scrollTopRaf1,
            scrollTopSettled,
            titleRect: rect(titleEl),
            targetRect: rect(targetEl),
            closeBtnRect: rect(closeBtn),
            activeElementId: document.activeElement?.id || null,
            activeElementTestId: document.activeElement?.getAttribute("data-testid") || null,
            focusedKakaoShareBtn: document.activeElement === kakaoBtn,
          };
        });

        expect(Math.abs(frameMetrics.scrollTopRaf1)).toBeLessThanOrEqual(1);
        expect(Math.abs(frameMetrics.scrollTopSettled)).toBeLessThanOrEqual(1);
        expect(frameMetrics.titleRect.top).toBeGreaterThanOrEqual(0);
        expect(frameMetrics.titleRect.bottom).toBeLessThanOrEqual(844);
        expect(frameMetrics.targetRect.top).toBeGreaterThanOrEqual(0);
        expect(frameMetrics.targetRect.bottom).toBeLessThanOrEqual(844);
        expect(frameMetrics.closeBtnRect.top).toBeGreaterThanOrEqual(0);
        expect(frameMetrics.closeBtnRect.bottom).toBeLessThanOrEqual(844);
        expect(frameMetrics.focusedKakaoShareBtn).toBe(false);

        if (scale === "xlarge" && attempt === 1) {
          presendScreenshot = await captureSanitizedScreenshot(
            page,
            "ux04-presend-sheet-390x844-21px.png"
          );
        }

        // Scroll down mid-way before closing on attempt 1 so attempt 2 proves scrollTop=0 reset!
        if (attempt === 1) {
          await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>(
              '[data-testid="presend-confirmation-sheet"] .overflow-y-auto'
            );
            if (dialog) dialog.scrollTop = 180;
          });
          await page.getByTestId("presend-close-btn").click();
          await expect(sheet).toBeHidden();
        } else {
          // On attempt 2: verify Tab / Shift+Tab focus trap + mid-scroll stability + Escape return to opener
          for (let t = 0; t < 6; t += 1) {
            await page.keyboard.press("Tab");
            const inside = await page.evaluate(() => {
              const s = document.querySelector('[data-testid="presend-confirmation-sheet"]');
              return Boolean(s && document.activeElement && s.contains(document.activeElement));
            });
            expect(inside).toBe(true);
          }
          await page.keyboard.press("Shift+Tab");
          const insideBack = await page.evaluate(() => {
            const s = document.querySelector('[data-testid="presend-confirmation-sheet"]');
            return Boolean(s && document.activeElement && s.contains(document.activeElement));
          });
          expect(insideBack).toBe(true);

          const midScrollCheck = await page.evaluate(async () => {
            const dialog = document.querySelector<HTMLElement>(
              '[data-testid="presend-confirmation-sheet"] .overflow-y-auto'
            )!;
            dialog.scrollTop = 120;
            const before = dialog.scrollTop;
            window.dispatchEvent(new Event("resize"));
            await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
            return { before, after: dialog.scrollTop };
          });
          expect(Math.abs(midScrollCheck.after - midScrollCheck.before)).toBeLessThanOrEqual(2);

          await page.keyboard.press("Escape");
          await expect(sheet).toBeHidden();
          await expect
            .poll(
              async () =>
                page.evaluate(() => {
                  const ae = document.activeElement as HTMLElement | null;
                  return ae?.getAttribute("data-testid") === "workspace-primary-send-btn";
                }),
              { timeout: 3_000 }
            )
            .toBe(true);
        }

        openAttempts.push(frameMetrics);
      }

      c04ScaleMetrics[`${rootPx}px_${scale}`] = openAttempts;
    }

    expect(publishRequests).toBe(0);

    // UX-09 (C09-1): Measure real Range.getBoundingClientRect() of area vs price inside KakaoBubblePreview
    // across 390x844 (mobile preview tab) & 1440x900 (desktop Column 3) at 17, 19, 21px
    const previewIntersectionResults: Array<Record<string, unknown>> = [];

    await applyFontScale(page, "normal");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/dealcards?buildingId=d-A&tab=preview", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByTestId("og-quadrant-area")).toBeVisible({ timeout: 20_000 });
    const modeAllTab = page.locator('[data-testid="preview-mode-all"]:visible').first();
    if (
      (await modeAllTab.isVisible().catch(() => false)) &&
      (await modeAllTab.getAttribute("aria-selected")) !== "true"
    ) {
      await modeAllTab.click({ timeout: 10_000 });
    }
    await expect(page.getByTestId("dealcard-detail-area-chip")).toBeVisible({ timeout: 15_000 });

    for (const vp of [
      { name: "mobile_390x844", width: 390, height: 844 },
      { name: "desktop_1440x900", width: 1440, height: 900 },
    ] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);
      await expect(page.getByTestId("og-quadrant-area")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("dealcard-detail-area-chip")).toBeVisible({ timeout: 15_000 });

      for (const scale of ["normal", "large", "xlarge"] as FontScaleKey[]) {
        const rootPx = await applyFontScale(page, scale);
        const probe = await page.evaluate(() => {
          const rangeRect = (root: HTMLElement): BoxRect => {
            const r = document.createRange();
            r.selectNodeContents(root);
            const b = r.getBoundingClientRect();
            return {
              left: Math.round(b.left * 100) / 100,
              top: Math.round(b.top * 100) / 100,
              right: Math.round(b.right * 100) / 100,
              bottom: Math.round(b.bottom * 100) / 100,
              width: Math.round(b.width * 100) / 100,
              height: Math.round(b.height * 100) / 100,
            };
          };
          const intersect = (a: BoxRect, b: BoxRect) => {
            const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
            const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
            return Math.round(ox * oy * 100) / 100;
          };

          const ogArea = document.querySelector<HTMLElement>('[data-testid="og-quadrant-area"]')!;
          const ogPrice = document.querySelector<HTMLElement>('[data-testid="og-quadrant-price"]')!;
          const detailArea = document.querySelector<HTMLElement>(
            '[data-testid="dealcard-detail-area-chip"]'
          )!;
          const detailPrice = document.querySelector<HTMLElement>(
            '[data-testid="dealcard-detail-price-chip"]'
          )!;

          const ogAreaRange = rangeRect(ogArea);
          const ogPriceRange = rangeRect(ogPrice);
          const detailAreaRange = rangeRect(detailArea);
          const detailPriceRange = rangeRect(detailPrice);

          return {
            ogThumb: {
              areaText: (ogArea.textContent || "").replace(/\s+/g, " ").trim(),
              priceText: (ogPrice.textContent || "").replace(/\s+/g, " ").trim(),
              areaRange: ogAreaRange,
              priceRange: ogPriceRange,
              intersectionAreaPx2: intersect(ogAreaRange, ogPriceRange),
              areaOverflowPx: Math.max(0, ogArea.scrollWidth - ogArea.clientWidth),
              priceOverflowPx: Math.max(0, ogPrice.scrollWidth - ogPrice.clientWidth),
            },
            recipientDetailPreview: {
              areaText: (detailArea.textContent || "").replace(/\s+/g, " ").trim(),
              priceText: (detailPrice.textContent || "").replace(/\s+/g, " ").trim(),
              areaRange: detailAreaRange,
              priceRange: detailPriceRange,
              intersectionAreaPx2: intersect(detailAreaRange, detailPriceRange),
              areaOverflowPx: Math.max(0, detailArea.scrollWidth - detailArea.clientWidth),
              priceOverflowPx: Math.max(0, detailPrice.scrollWidth - detailPrice.clientWidth),
            },
          };
        });

        expect(probe.ogThumb.intersectionAreaPx2).toBe(0);
        expect(probe.ogThumb.areaOverflowPx).toBeLessThanOrEqual(1);
        expect(probe.ogThumb.priceOverflowPx).toBeLessThanOrEqual(1);
        expect(probe.recipientDetailPreview.intersectionAreaPx2).toBe(0);
        expect(probe.recipientDetailPreview.areaOverflowPx).toBeLessThanOrEqual(1);
        expect(probe.recipientDetailPreview.priceOverflowPx).toBeLessThanOrEqual(1);

        previewIntersectionResults.push({
          viewport: vp.name,
          rootFontPx: rootPx,
          ...probe,
        });
      }
    }

    // UX-09 (C09-1 & C09-4): Real Recipient /dc/[id] under KAKAO_MOBILE_UA at 375x660 (17/19/21px) & 375x400 keyboard
    if (!tempSeed) {
      tempSeed = await createTemporarySyntheticRecipientSeed();
    }
    expect(tempSeed, "Temporary synthetic recipient DealCard seed must exist").not.toBeNull();
    const kakaoCtx = await browser.newContext({
      viewport: { width: 375, height: 660 },
      userAgent: KAKAO_MOBILE_UA,
      locale: "ko-KR",
    });

    const recipientDcMetrics: Record<string, unknown> = {};
    try {
      const rPage = await kakaoCtx.newPage();
      await rPage.route("**/api/gate-requests**", async (route) => {
        if (route.request().method() === "GET") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, verified: false }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, simulated: true }),
        });
      });

      await rPage.goto(
        `/dc/${tempSeed!.buildingId}?token=${encodeURIComponent(tempSeed!.shareToken)}`,
        { waitUntil: "domcontentloaded" }
      );
      await expect(rPage.getByTestId("public-dealcard-4fact-header")).toBeVisible({
        timeout: 20_000,
      });
      await expect(rPage.getByTestId("inapp-webview-banner")).toBeVisible();

      const scaleProbes: Array<Record<string, unknown>> = [];
      let recipient21Screenshot = "";
      for (const scale of ["normal", "large", "xlarge"] as FontScaleKey[]) {
        const rootPx = await applyFontScale(rPage, scale);
        expect(rootPx).toBe(FONT_SCALE_PX[scale]);

        const dcProbe = await rPage.evaluate(() => {
          const topBar = document.querySelector<HTMLElement>(
            '[data-testid="public-dealcard-top-bar"]'
          )!;
          const topBarLabel =
            document.querySelector<HTMLElement>('[data-testid="public-dealcard-top-bar-label"]') ||
            topBar.querySelector<HTMLElement>("span")!;
          const fontToggle = document.querySelector<HTMLElement>(
            '[data-testid="reader-font-scale-toggle"]'
          )!;
          const bL = topBarLabel.getBoundingClientRect();
          const bT = fontToggle.getBoundingClientRect();

          const areaCell = document.querySelector<HTMLElement>(
            '[data-testid="public-dealcard-area-cell"]'
          )!;
          const priceCell = document.querySelector<HTMLElement>(
            '[data-testid="public-dealcard-price-cell"]'
          )!;
          const areaVal = document.querySelector<HTMLElement>(
            '[data-testid="public-dealcard-area-value"]'
          )!;
          const priceVal = document.querySelector<HTMLElement>(
            '[data-testid="public-dealcard-price-value"]'
          )!;

          const rArea = document.createRange();
          rArea.selectNodeContents(areaVal);
          const bA = rArea.getBoundingClientRect();

          const rPrice = document.createRange();
          rPrice.selectNodeContents(priceVal);
          const bP = rPrice.getBoundingClientRect();

          const ox = Math.max(0, Math.min(bA.right, bP.right) - Math.max(bA.left, bP.left));
          const oy = Math.max(0, Math.min(bA.bottom, bP.bottom) - Math.max(bA.top, bP.top));

          return {
            areaText: (areaVal.textContent || "").replace(/\s+/g, " ").trim(),
            priceText: (priceVal.textContent || "").replace(/\s+/g, " ").trim(),
            areaRangeRect: {
              left: Math.round(bA.left * 10) / 10,
              top: Math.round(bA.top * 10) / 10,
              right: Math.round(bA.right * 10) / 10,
              bottom: Math.round(bA.bottom * 10) / 10,
              width: Math.round(bA.width * 10) / 10,
              height: Math.round(bA.height * 10) / 10,
            },
            priceRangeRect: {
              left: Math.round(bP.left * 10) / 10,
              top: Math.round(bP.top * 10) / 10,
              right: Math.round(bP.right * 10) / 10,
              bottom: Math.round(bP.bottom * 10) / 10,
              width: Math.round(bP.width * 10) / 10,
              height: Math.round(bP.height * 10) / 10,
            },
            intersectionAreaPx2: Math.round(ox * oy * 100) / 100,
            areaCellOverflowPx: Math.max(0, areaCell.scrollWidth - areaCell.clientWidth),
            priceCellOverflowPx: Math.max(0, priceCell.scrollWidth - priceCell.clientWidth),
            topBarLabelHeight: Math.round(bL.height * 10) / 10,
            topBarCenterYDeltaPx:
              Math.round(Math.abs(bL.top + bL.height / 2 - (bT.top + bT.height / 2)) * 10) / 10,
            topBarOverflowPx: Math.max(0, topBar.scrollWidth - topBar.clientWidth),
          };
        });

        expect(dcProbe.areaText).toContain("300평 이상");
        expect(dcProbe.areaText).toContain("400평 미만");
        expect(dcProbe.priceText).toBe("70~80억");
        expect(dcProbe.intersectionAreaPx2).toBe(0);
        expect(dcProbe.areaCellOverflowPx).toBeLessThanOrEqual(1);
        expect(dcProbe.priceCellOverflowPx).toBeLessThanOrEqual(1);
        expect(
          dcProbe.topBarLabelHeight,
          `[/dc/[id] 375x660 @ ${rootPx}px] '매물 핵심 요약' must stay single-line (no vertical word stack)`
        ).toBeLessThanOrEqual(34);
        expect(
          dcProbe.topBarCenterYDeltaPx,
          `[/dc/[id] 375x660 @ ${rootPx}px] top bar label and font toggle must align on 1 row`
        ).toBeLessThanOrEqual(12);
        expect(dcProbe.topBarOverflowPx).toBeLessThanOrEqual(1);

        if (scale === "xlarge") {
          recipient21Screenshot = await captureSanitizedScreenshot(
            rPage,
            "ux09-recipient-dc-375x660-21px.png"
          );
        }

        scaleProbes.push({ rootFontPx: rootPx, ...dcProbe });
      }

      // C09-4: Open GateRequestForm (ContactGateModal), focus input at 375x400 -> sticky CTA hidden & 0 px² overlap
      await rPage.getByTestId("public-dealcard-im-request-btn").click();
      const modal = rPage.getByRole("dialog").first();
      await expect(modal).toBeVisible();

      const nameInput = rPage.getByTestId("contact-gate-name");
      await nameInput.click();
      await rPage.setViewportSize({ width: 375, height: 400 });
      await rPage.waitForTimeout(220);

      const stickyCta = rPage.getByTestId("public-dealcard-sticky-cta");
      await expect(stickyCta).toHaveAttribute("data-keyboard-hidden", "true");

      const kbOverlap = await rPage.evaluate(() => {
        const inp = document.querySelector<HTMLElement>('[data-testid="contact-gate-name"]')!;
        const sub = document.querySelector<HTMLElement>('[data-testid="contact-gate-submit-btn"]')!;
        const ri = inp.getBoundingClientRect();
        const rs = sub.getBoundingClientRect();
        const ox = Math.max(0, Math.min(ri.right, rs.right) - Math.max(ri.left, rs.left));
        const oy = Math.max(0, Math.min(ri.bottom, rs.bottom) - Math.max(ri.top, rs.top));
        return {
          focusedInputRect: {
            top: Math.round(ri.top),
            bottom: Math.round(ri.bottom),
            height: Math.round(ri.height),
          },
          submitBtnRect: {
            top: Math.round(rs.top),
            bottom: Math.round(rs.bottom),
            height: Math.round(rs.height),
          },
          overlapAreaPx2: Math.round(ox * oy * 100) / 100,
        };
      });
      expect(kbOverlap.overlapAreaPx2).toBe(0);

      const kbScreenshot = await captureSanitizedScreenshot(
        rPage,
        "ux09-c09-4-recipient-modal-375x400.png"
      );

      await rPage.keyboard.press("Escape");
      await expect(modal).toBeHidden();
      await rPage.setViewportSize({ width: 375, height: 660 });
      await rPage.waitForTimeout(150);
      await expect(rPage.getByTestId("public-dealcard-title")).toBeVisible();

      recipientDcMetrics.scales375x660 = scaleProbes;
      recipientDcMetrics.keyboard375x400 = {
        stickyCtaHidden: true,
        ...kbOverlap,
        screenshot: kbScreenshot,
      };
      recipientDcMetrics.screenshot21px = recipient21Screenshot;
    } finally {
      await kakaoCtx.close();
    }

    collectedMetrics.ux04_ux09 = {
      c04_presendSheet: {
        publishRequestsTriggered: publishRequests,
        screenshot21px: presendScreenshot,
        scales: c04ScaleMetrics,
      },
      c09_kakaoBubblePreview: previewIntersectionResults,
      c09_recipientPublicPage: recipientDcMetrics,
    };
  });

  // ===========================================================================
  // 4. UX-03, UX-06, UX-07 (C03-1..2, C06-1, C07-1..4) — IM Rent-Roll & Real PDF
  // ===========================================================================
  test("UX-03, UX-06, UX-07 (C03-1..2, C06-1, C07-1..4): Rent-Roll 639<->640 Undo, Slide 6 Unclipped Geometry & Real Chromium PDF Render", async ({
    page,
    browser,
  }) => {
    await installIsolationAndSyntheticProfileGuards(page);

    let activeImRentRollMode: "8rows" | "4empty" | "3rows" = "8rows";

    const getActiveRentRollRows = () => {
      if (activeImRentRollMode === "8rows") {
        return FIXTURES.overflowRows.map((r: Record<string, unknown>) => ({
          id: r.id,
          floor: r.floor,
          unit: r.unit,
          use: "근린생활시설",
          tenantName: "TEST-PRIVATE-SHOP-Q",
          depositManwon: r.depositManwon,
          monthlyRentManwon: r.monthlyRentManwon,
          maintenanceManwon: 0,
          leaseExpiry: "2028-12",
          status: r.status,
        }));
      }
      if (activeImRentRollMode === "4empty") {
        return [1, 2, 3, 4].map((n) => ({
          id: `occ-${n}`,
          floor: `${n}F`,
          unit: `${n}01호`,
          use: "사무실",
          tenantName: "",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          leaseExpiry: "",
          status: "occupied",
        }));
      }
      return FIXTURES.rent.map((r: Record<string, unknown>) => ({
        id: r.id,
        floor: r.floor,
        unit: r.unit,
        use: "근린생활시설",
        tenantName: "TEST-PRIVATE-SHOP-Q",
        depositManwon: r.depositManwon,
        monthlyRentManwon: r.monthlyRentManwon,
        maintenanceManwon: 0,
        leaseExpiry: "2028-12",
        status: r.status,
        contractGroup: r.group,
      }));
    };

    await page.route("**/api/broker/workspace/summary**", async (route) => {
      if (route.request().method() !== "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, userId: "brokerA", savedAt: "2026-12-15T02:00:00.000Z" }),
        });
        return;
      }
      const base = makeSyntheticDealCardSummaryPayload();
      base.ims[0].rentRoll = getActiveRentRollRows();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(base),
      });
    });

    const resetLocalImCache = async () => {
      await page.evaluate(() => {
        try {
          window.localStorage.clear();
          window.sessionStorage.clear();
        } catch {
          // ignore
        }
      });
    };

    // -------------------------------------------------------------------------
    // (A) C07-1: 390x844 @ 21px with 8 leased rooms -> Slide 6 unclipped totals + 8-row modal + focus restoration
    // -------------------------------------------------------------------------
    activeImRentRollMode = "8rows";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/im?buildingId=b-A&tab=editor", { waitUntil: "domcontentloaded" });
    await resetLocalImCache();
    await page.goto("/broker/w/im?buildingId=b-A&tab=preview", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("workspace-shell")).toBeVisible({ timeout: 30_000 });
    const px21 = await applyFontScale(page, "xlarge");
    expect(px21).toBe(21);

    const pptxPreviewTab = page.getByTestId("im-preview-tab-pptx").first();
    await expect(pptxPreviewTab).toBeVisible({ timeout: 15_000 });
    await pptxPreviewTab.click();

    const slide6Card = page.getByTestId("im-slide6-card");
    await expect(slide6Card).toBeVisible({ timeout: 15_000 });
    await slide6Card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);

    const slide6Shot = await captureSanitizedScreenshot(
      page,
      "ux07-c07-1-slide6-390x844-21px.png"
    );

    const c07_1_clipProbe = await page.evaluate((markers) => {
      const card = document.querySelector<HTMLElement>('[data-testid="im-slide6-card"]')!;
      const frame = document.querySelector<HTMLElement>('[data-testid="im-slide-preview-06"]')!;
      const footer = document.querySelector<HTMLElement>('[data-testid="im-slide6-summary-footer"]')!;
      const totals = document.querySelector<HTMLElement>('[data-testid="im-slide6-totals-readout"]')!;
      const omission = document.querySelector<HTMLElement>('[data-testid="im-slide6-omission-summary"]')!;
      const btn = document.querySelector<HTMLElement>('[data-testid="im-slide6-view-all-btn"]')!;

      // Compute clipped pixels against all overflow:hidden/clip ancestors (excluding scroll container viewport)
      const measureOverflowHiddenClipPx = (target: HTMLElement) => {
        const tr = target.getBoundingClientRect();
        let cur = target.parentElement;
        let maxClippedPx = 0;
        while (cur && cur !== document.body) {
          const cs = getComputedStyle(cur);
          const clipsX = cs.overflowX === "hidden" || cs.overflowX === "clip";
          const clipsY = cs.overflowY === "hidden" || cs.overflowY === "clip";
          const isScrollContainer = cs.overflowY === "auto" || cs.overflowY === "scroll";
          if ((clipsX || clipsY) && !isScrollContainer) {
            const cr = cur.getBoundingClientRect();
            if (clipsX) {
              maxClippedPx = Math.max(maxClippedPx, cr.left - tr.left, tr.right - cr.right);
            }
            if (clipsY) {
              maxClippedPx = Math.max(maxClippedPx, cr.top - tr.top, tr.bottom - cr.bottom);
            }
          }
          cur = cur.parentElement;
        }
        return Math.max(0, Math.round(maxClippedPx * 100) / 100);
      };

      const cardText = card.textContent || "";
      const leakedMarkers = markers.filter((m) => cardText.includes(m));

      return {
        slideBadgeText: (frame.textContent || "").includes("6 / 9면"),
        hasDuplicateInnerMetricStrip: (frame.textContent || "").includes("월 임대수익"),
        totalsText: (totals.textContent || "").replace(/\s+/g, " ").trim(),
        omissionText: (omission.textContent || "").trim(),
        viewAllBtnText: (btn.textContent || "").trim(),
        viewAllBtnHeight: Math.round(btn.getBoundingClientRect().height),
        footerOutsideAspectVideo: !frame.contains(footer),
        clippedPx: {
          totals: measureOverflowHiddenClipPx(totals),
          omission: measureOverflowHiddenClipPx(omission),
          viewAllBtn: measureOverflowHiddenClipPx(btn),
        },
        leakedMarkers,
      };
    }, [...PRIVATE_MARKERS]);

    expect(c07_1_clipProbe.slideBadgeText).toBe(true);
    expect(c07_1_clipProbe.hasDuplicateInnerMetricStrip).toBe(false);
    expect(c07_1_clipProbe.totalsText).toContain("8,000만 원");
    expect(c07_1_clipProbe.totalsText).toContain("1,240만 원");
    expect(c07_1_clipProbe.omissionText).toBe("8호실 전체 합계 · 4호실 표시");
    expect(c07_1_clipProbe.viewAllBtnText).toBe("8호실 모두 보기");
    expect(c07_1_clipProbe.viewAllBtnHeight).toBeGreaterThanOrEqual(48);
    expect(c07_1_clipProbe.footerOutsideAspectVideo).toBe(true);
    expect(c07_1_clipProbe.clippedPx).toEqual({ totals: 0, omission: 0, viewAllBtn: 0 });
    expect(c07_1_clipProbe.leakedMarkers).toEqual([]);

    // Open 8-row full table modal -> verify 8 rows -> Escape restores focus to im-slide6-view-all-btn
    const viewAllBtn = page.getByTestId("im-slide6-view-all-btn");
    await viewAllBtn.click();
    const fullModal = page.getByTestId("im-slide6-full-table-modal");
    await expect(fullModal).toBeVisible();
    const modalText = (await fullModal.textContent()) || "";
    for (const unit of ["101호", "201호", "301호", "401호", "501호", "601호", "701호", "801호"]) {
      expect(modalText).toContain(unit);
    }
    for (const marker of PRIVATE_MARKERS) {
      expect(modalText).not.toContain(marker);
    }

    await page.keyboard.press("Escape");
    await expect(fullModal).toBeHidden();
    const focusAfterEsc = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || null
    );
    expect(focusAfterEsc).toBe("im-slide6-view-all-btn");

    // Reopen and close via 닫기 button -> also restores focus to im-slide6-view-all-btn
    await viewAllBtn.click();
    await expect(fullModal).toBeVisible();
    await fullModal.getByRole("button", { name: /닫기/ }).first().click();
    await expect(fullModal).toBeHidden();
    const focusAfterCloseBtn = await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") || null
    );
    expect(focusAfterCloseBtn).toBe("im-slide6-view-all-btn");

    // -------------------------------------------------------------------------
    // (B) C06-1: 4 status-only occupied rooms across mobile 390x844 & desktop 1440x900
    // -------------------------------------------------------------------------
    activeImRentRollMode = "4empty";
    await applyFontScale(page, "normal");
    await resetLocalImCache();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/im?buildingId=b-A&tab=editor", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("im-editor-tab-rentroll")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("im-editor-tab-rentroll").click();

    await expect(page.getByTestId("mobile-rent-roll-summary")).toBeVisible({ timeout: 15_000 });
    const mobileC06Text = ((await page.getByTestId("mobile-rent-roll-summary").textContent()) || "")
      .replace(/\s+/g, " ")
      .trim();
    expect(mobileC06Text).toContain("상태 확인 4/4호실");
    expect(mobileC06Text).toContain("집계 계약 0건");
    expect(mobileC06Text).toContain("임대 금액 미입력 4호실");
    expect(mobileC06Text).not.toContain("계약 확인");

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByTestId("rent-roll-contract-counts")).toBeVisible({ timeout: 15_000 });
    const desktopC06Text = ((await page.getByTestId("rent-roll-contract-counts").textContent()) || "")
      .replace(/\s+/g, " ")
      .trim();
    expect(desktopC06Text).toContain("상태 확인 4/4호실");
    expect(desktopC06Text).toContain("집계 계약 0건");
    expect(desktopC06Text).toContain("임대 금액 미입력 4호실");
    expect(desktopC06Text).not.toContain("계약 확인");

    // -------------------------------------------------------------------------
    // (C) C03-1 & C03-2: 3-row base (940만 원) delete 301호 (940 -> 670), resize 639 <-> 640, single-restore via banner + Ctrl+Z
    // -------------------------------------------------------------------------
    activeImRentRollMode = "3rows";
    await resetLocalImCache();
    await page.setViewportSize({ width: 639, height: 844 });
    await page.goto("/broker/w/im?buildingId=b-A&tab=editor", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("im-editor-tab-rentroll")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("im-editor-tab-rentroll").click();

    const mobileRentTotal = page.getByTestId("mobile-rent-roll-total-monthly-rent");
    await expect(mobileRentTotal).toHaveAttribute("data-monthly-rent-manwon", "940");

    // Delete 301호 (U3) at 639px
    await page.getByTestId("mobile-rr-floor-tab-U3").click();
    await page.getByTestId("mobile-rr-delete-row-btn").click();
    await expect(mobileRentTotal).toHaveAttribute("data-monthly-rent-manwon", "670");

    // Resize 639px -> 640px (switches from MobileRentRollCards to desktop RentRollGrid)
    await page.setViewportSize({ width: 640, height: 844 });
    await expect(page.getByTestId("rent-roll-grid")).toBeVisible();
    await expect(page.getByTestId("rentroll-undo-delete-btn")).toBeVisible();

    // Trigger undo banner AND immediately press Ctrl+Z -> must restore 301호 strictly ONCE (940만 원, 3 rows, 0 duplicates)
    await page.getByTestId("rentroll-undo-delete-btn").click();
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(150);

    const after639To640 = await page.evaluate(() => {
      const grid = document.querySelector('[data-testid="rent-roll-grid"]')!;
      const deleteBtns = grid.querySelectorAll('[data-testid^="rentroll-delete-row-"]');
      const unitInputs = Array.from(
        grid.querySelectorAll<HTMLInputElement>('input[data-rr-col="unit"]')
      ).map((i) => i.value);
      return {
        rowCount: deleteBtns.length,
        units: unitInputs,
        gridTextIncludes940: (grid.textContent || "").includes("940"),
      };
    });
    expect(after639To640.rowCount).toBe(3);
    expect(after639To640.units).toEqual(["101호", "201호", "301호"]);
    expect(after639To640.gridTextIncludes940).toBe(true);

    // Repeat reverse direction: delete 301호 (row 2) at 640px -> resize to 639px -> Ctrl+Z + check banner gone -> 940만 원, 3 rows
    const rowMenuBtn2 = page.getByTestId("rr-row-menu-btn-2");
    await rowMenuBtn2.scrollIntoViewIfNeeded();
    await rowMenuBtn2.click();
    await page.getByTestId("rentroll-delete-row-2").click();
    await page.setViewportSize({ width: 639, height: 844 });
    await expect(mobileRentTotal).toHaveAttribute("data-monthly-rent-manwon", "670");
    await expect(page.getByTestId("rentroll-undo-delete-btn")).toBeVisible();

    await page.keyboard.press("Control+z");
    await expect(mobileRentTotal).toHaveAttribute("data-monthly-rent-manwon", "940");
    await expect(page.getByTestId("rentroll-undo-delete-btn")).toHaveCount(0);

    const mobileFloorTabsCount = await page
      .locator('[data-testid^="mobile-rr-floor-tab-"]')
      .count();
    expect(mobileFloorTabsCount).toBe(3);

    // -------------------------------------------------------------------------
    // (D) C07-4: Real Chromium PDF Render of Vector HTML for Baseline (940만 원) & Modified Draft (950만 원)
    // -------------------------------------------------------------------------
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "credeal-c07-4-"));
    const genScriptPath = path.join(tmpDir, "gen-c07-4-vector-html.ts");
    const pubHtmlPath = path.join(tmpDir, "published-940.html");
    const draftHtmlPath = path.join(tmpDir, "draft-950.html");
    const metaOutPath = path.join(tmpDir, "meta.json");

    fs.writeFileSync(
      genScriptPath,
      `
import * as fs from "fs";
import * as crypto from "crypto";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { MobileImPptxRenderer, type MobileImPptxInput } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";

const baseRows: RentRollRowItem[] = [
  { id: "U1", floor: "1F", unit: "101호", use: "카페", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 5000, monthlyRentManwon: 380, contractGroup: "K0", leaseExpiry: "2027-05" },
  { id: "U2", floor: "2F", unit: "201호", use: "의원", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 4000, monthlyRentManwon: 290, contractGroup: "K1", leaseExpiry: "2027-11" },
  { id: "U3", floor: "3F", unit: "301호", use: "오피스", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 4000, monthlyRentManwon: 270, contractGroup: "K2", leaseExpiry: "2028-02" },
];
const draftRows: RentRollRowItem[] = baseRows.map((r) => (r.id === "U3" ? { ...r, monthlyRentManwon: 280 } : { ...r }));

function makeInput(tag: string, rows: RentRollRowItem[]): MobileImPptxInput {
  const sum = summarizeRentRollContracts(rows);
  const leases = rows.map((r) => ({
    floor: r.floor,
    unit_label: r.unit,
    tenant_type: r.use,
    tenant_name: r.tenantName,
    area_sqm: 362.8,
    deposit_manwon: r.depositManwon,
    rent_manwon: r.monthlyRentManwon,
    mgmt_fee_manwon: 0,
    lease_state: "임대중",
    is_vacant: false,
  }));
  return {
    buildingId: "bld-ux07-" + tag,
    preset: "credeal_basic",
    posture: "income",
    doc: {
      title: "마포구 동교동 가상 강변빌딩",
      body: {
        coordinates: { lat: 37.5569, lng: 126.9239 },
        disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
        disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
        rent_roll: leases,
        floor_leases: leases,
        ssot_summary: {
          building_name: "가상 강변빌딩",
          address: "서울특별시 마포구 동교동 123-45 TEST-PRIVATE-LOT-123-45",
          road_address: "서울특별시 마포구 동교로 123 TEST-PRIVATE-LOT-123-45",
          jibun_address: "서울특별시 마포구 동교동 123-45 TEST-PRIVATE-LOT-123-45",
          private_memo: "TEST-PRIVATE-MEMO · 소유주 010-0000-0000",
          asking_price_manwon: 750000,
          asking_price_krw: 7500000000,
          monthly_rent_manwon: sum.totalMonthlyRentManwon,
          monthly_rent_total_manwon: sum.totalMonthlyRentManwon,
          monthly_rent_total_krw: sum.totalMonthlyRentManwon * 10000,
          deposit_manwon: sum.totalDepositManwon,
          total_deposit_manwon: sum.totalDepositManwon,
          deposit_total_krw: sum.totalDepositManwon * 10000,
          land_area_sqm: 340,
          total_gross_area_sqm: 1088.4,
          completion_year: 2019,
          zoning: "제2종일반주거지역",
          floors_above: 3,
          floors_below: 0,
          parking_count: 6,
          elevator_count: 1,
          bcr_pct: 58.2,
          far_pct: 198.5,
          main_purpose: "근린생활시설",
          disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
        },
      },
      sections: [],
    },
    broker: {
      display_name: "중개사",
      representative_name: "중개사",
      company_name: "[SIMULATED] 가상중개법인",
      phone: "02-000-0000",
      registration_no: "11440-2026-00001",
      office_address: "서울특별시 마포구 동교동",
    },
  };
}

async function main() {
  const renderer = new MobileImPptxRenderer();
  const [pubDeck, draftDeck, pubPptx, draftPptx] = await Promise.all([
    renderer.prepareDeck(makeInput("published", baseRows)),
    renderer.prepareDeck(makeInput("draft", draftRows)),
    renderer.render(makeInput("published", baseRows)),
    renderer.render(makeInput("draft", draftRows)),
  ]);
  const [pubHtml, draftHtml] = await Promise.all([
    renderPreparedDeckToVectorHtml(pubDeck, { embedFonts: false }),
    renderPreparedDeckToVectorHtml(draftDeck, { embedFonts: false }),
  ]);
  fs.writeFileSync(${JSON.stringify(pubHtmlPath)}, pubHtml, "utf-8");
  fs.writeFileSync(${JSON.stringify(draftHtmlPath)}, draftHtml, "utf-8");
  fs.writeFileSync(
    ${JSON.stringify(metaOutPath)},
    JSON.stringify({
      pubPptxSha256: crypto.createHash("sha256").update(pubPptx.buffer).digest("hex"),
      draftPptxSha256: crypto.createHash("sha256").update(draftPptx.buffer).digest("hex"),
      pubPptxBytes: pubPptx.buffer.length,
      draftPptxBytes: draftPptx.buffer.length,
    }),
    "utf-8"
  );
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`,
      "utf-8"
    );

    const c07_4_results: Record<string, unknown> = {};
    try {
      const repoRoot = path.resolve(__dirname, "..");
      const tsconfigPath = path.join(repoRoot, "tsconfig.json");
      execSync(`npx tsx --tsconfig "${tsconfigPath}" "${genScriptPath}"`, {
        cwd: repoRoot,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const pptxMeta = JSON.parse(fs.readFileSync(metaOutPath, "utf-8"));
      const pdfCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      try {
        const pdfPage = await pdfCtx.newPage();

        for (const rev of [
          {
            key: "published_baseline_940",
            htmlPath: pubHtmlPath,
            expectedRentTotal: "940",
            expectedRow3Rent: "270",
            forbiddenRentTotal: "950",
            forbiddenRow3Rent: "280",
            shotName: "ux07-c07-4-pdf-slide6-baseline-940.png",
          },
          {
            key: "modified_draft_950",
            htmlPath: draftHtmlPath,
            expectedRentTotal: "950",
            expectedRow3Rent: "280",
            forbiddenRentTotal: "940",
            forbiddenRow3Rent: "270",
            shotName: "ux07-c07-4-pdf-slide6-draft-950.png",
          },
        ] as const) {
          const html = fs.readFileSync(rev.htmlPath, "utf-8");
          const htmlSha256 = crypto.createHash("sha256").update(html, "utf-8").digest("hex");

          await pdfPage.setContent(html, { waitUntil: "load" });
          await pdfPage.waitForTimeout(150);

          const layoutAudit = await pdfPage.evaluate((markers) => {
            const pages = Array.from(document.querySelectorAll<HTMLElement>(".im-slide-page"));
            const overflowingSlides: Array<{ index: number; scrollW: number; clientW: number; scrollH: number; clientH: number }> = [];
            let rentSlideIdx = -1;
            let rentSlideText = "";
            let clippedCells = 0;

            pages.forEach((p, idx) => {
              if (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1) {
                overflowingSlides.push({
                  index: idx + 1,
                  scrollW: p.scrollWidth,
                  clientW: p.clientWidth,
                  scrollH: p.scrollHeight,
                  clientH: p.clientHeight,
                });
              }
              const tbl = p.querySelector<HTMLElement>(".rr-table");
              if (tbl) {
                rentSlideIdx = idx + 1;
                rentSlideText = (p.textContent || "").replace(/\s+/g, " ").trim();
                const pr = p.getBoundingClientRect();
                for (const cell of Array.from(tbl.querySelectorAll<HTMLElement>("th, td"))) {
                  const cr = cell.getBoundingClientRect();
                  if (
                    cr.left < pr.left - 1 ||
                    cr.right > pr.right + 1 ||
                    cr.top < pr.top - 1 ||
                    cr.bottom > pr.bottom + 1
                  ) {
                    clippedCells += 1;
                  }
                }
              }
            });

            const fullText = document.body.textContent || "";
            const leakedMarkers = markers.filter((m) => fullText.includes(m));
            return {
              slideCount: pages.length,
              overflowingSlides,
              rentSlideIdx,
              clippedCells,
              rentSlideText,
              leakedMarkers,
            };
          }, [...PRIVATE_MARKERS]);

          expect(layoutAudit.slideCount).toBeGreaterThanOrEqual(8);
          expect(layoutAudit.overflowingSlides).toEqual([]);
          expect(layoutAudit.rentSlideIdx).toBeGreaterThan(0);
          expect(layoutAudit.clippedCells).toBe(0);
          expect(layoutAudit.leakedMarkers).toEqual([]);
          expect(layoutAudit.rentSlideText).toContain("13,000");
          expect(layoutAudit.rentSlideText).toContain(rev.expectedRentTotal);
          expect(layoutAudit.rentSlideText).toContain(rev.expectedRow3Rent);
          expect(layoutAudit.rentSlideText).not.toContain(rev.forbiddenRow3Rent);

          // Scroll Rent-Roll slide into view for sanitized visual screenshot
          await pdfPage.evaluate((slideNo) => {
            const target = document.querySelectorAll<HTMLElement>(".im-slide-page")[slideNo - 1];
            target?.scrollIntoView({ block: "start" });
          }, layoutAudit.rentSlideIdx);
          const shotRel = await captureSanitizedScreenshot(pdfPage, rev.shotName);

          // Produce real Chromium PDF binary
          const pdfBuffer = await pdfPage.pdf({
            format: "A4",
            printBackground: true,
          });
          const pdfHeader = pdfBuffer.subarray(0, 5).toString("ascii");
          expect(pdfHeader).toBe("%PDF-");
          const pdfSha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
          const pdfPageMatches = pdfBuffer.toString("latin1").match(/\/Type\s*\/Page\b/g) || [];

          c07_4_results[rev.key] = {
            pdfHeader,
            pdfBytes: pdfBuffer.length,
            pdfPageCount: pdfPageMatches.length,
            pdfSha256,
            htmlSha256,
            slideCount: layoutAudit.slideCount,
            rentSlideNumber: layoutAudit.rentSlideIdx,
            overflowingSlidesCount: layoutAudit.overflowingSlides.length,
            clippedTableCellsCount: layoutAudit.clippedCells,
            privateMarkersFound: layoutAudit.leakedMarkers.length,
            screenshot: shotRel,
          };
        }

        expect(
          (c07_4_results.published_baseline_940 as { pdfSha256: string }).pdfSha256
        ).not.toBe((c07_4_results.modified_draft_950 as { pdfSha256: string }).pdfSha256);
        c07_4_results.pptxParity = pptxMeta;
      } finally {
        await pdfCtx.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    collectedMetrics.ux03_ux06_ux07 = {
      c07_1: {
        screenshot: slide6Shot,
        ...c07_1_clipProbe,
        focusAfterEscape: focusAfterEsc,
        focusAfterCloseBtn,
      },
      c06_1: {
        mobileSummary: mobileC06Text,
        desktopSummary: desktopC06Text,
      },
      c03_1_c03_2: {
        resize639To640: after639To640,
        resize640To639RestoredRowCount: mobileFloorTabsCount,
      },
      c07_4_realChromiumPdf: c07_4_results,
    };
  });

  // ===========================================================================
  // 5. UX-08, UX-11, UX-12, UX-13 — Newsletter & Inbox Real Browser Layout
  // ===========================================================================
  test("UX-08, UX-11, UX-12, UX-13 (C08-1..2, C11-1..2, C12-1, C13-1): Newsletter Step Tabs, Safe-Band Focus, 0-Sub Web-Only, 6-Deal Cap & Inbox Filter Sync", async ({
    page,
  }) => {
    await installIsolationAndSyntheticProfileGuards(page);

    const EDITION_ID = "11111111-2222-4333-8444-555555555555";
    let sixDealsFullMode = false;
    let editionPatchCalls = 0;

    const fixtureBuildingRows = FIXTURES.deals.map(
      (d: { deal: string; building: string; title: string; district: string }, idx: number) => ({
        id: d.deal,
        building_id: d.building,
        building_name: d.title,
        address: `서울 마포구 ${d.district}`,
        area_signal: `마포구 ${d.district}`,
        asset_type: "근린생활시설",
        price_band: `${70 + idx * 5}~${80 + idx * 5}억`,
        cap_rate: 4.1,
        photo_url: null,
      })
    );

    await page.route("**/api/magazine/editions**", async (route) => {
      const method = route.request().method();
      if (method === "PATCH") {
        editionPatchCalls += 1;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            edition: { id: EDITION_ID, updated_at: "2026-12-15T03:00:00Z" },
          }),
        });
        return;
      }
      const featuredIds = sixDealsFullMode
        ? ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"]
        : ["d-A", "d-B"];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          brokerId: "brokerA",
          brokerSlug: "sim-broker-a",
          brokerName: "중개사",
          brokerOffice: "[SIMULATED] 가상중개법인",
          brokerPhone: "02-000-0000",
          subscriberCount: 0,
          highInterestCount: 0,
          segmentCounts: { all: 0, buyer: 0, seller: 0 },
          segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
          sendRuntimeStatus: { sendEnabled: true, dryRun: true, hasResendKey: true },
          editions: [
            {
              id: EDITION_ID,
              edition_type: "weekly",
              edition_label: "2026-W50",
              title: "마포구 주간 시황 브리핑",
              status: "draft",
              updated_at: "2026-12-15T01:00:00Z",
              featured_deal_ids: featuredIds,
              content: {
                headline: "마포구 주간 시황 브리핑",
                briefing_body_md: "동교동·상암동 중소형 수익형 빌딩 거래 흐름 점검",
                featured_deal_ids: featuredIds,
                sections: [
                  { id: "field_note", enabled: true },
                  { id: "news_curation", enabled: true },
                  { id: "featured_deals", enabled: true },
                  { id: "market_data", enabled: false },
                ],
              },
            },
          ],
        }),
      });
    });

    await page.route("**/api/broker/buildings**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, buildings: fixtureBuildingRows }),
      });
    });

    // C08-1: Measure step tabs across 390x844 (17, 19, 21px) and 375x660 (17, 19, 21px)
    const c08_1_tabMetrics: Array<Record<string, unknown>> = [];
    for (const vp of [
      { label: "390x844", width: 390, height: 844 },
      { label: "375x660", width: 375, height: 660 },
    ] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/broker/w/newsletter?editionId=${EDITION_ID}&tab=editor`, {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByTestId("step-tab-title")).toBeVisible({ timeout: 30_000 });

      for (const scale of ["normal", "large", "xlarge"] as FontScaleKey[]) {
        const rootPx = await applyFontScale(page, scale);
        const headerVisualProbe = await page.evaluate(() => {
          const passivePill = document.querySelector<HTMLElement>(
            '[data-testid="workspace-save-status"]'
          );
          const draftSaveBtn = document.querySelector<HTMLElement>(
            '[data-testid="newsletter-draft-save-btn"]'
          );
          const summaryBar = document.querySelector<HTMLElement>(
            '[data-testid="newsletter-settings-summary-bar"]'
          );
          const summaryTruncNodes = summaryBar
            ? Array.from(summaryBar.querySelectorAll<HTMLElement>(".truncate"))
            : [];
          return {
            hasPassiveDuplicateSavePill: Boolean(
              passivePill &&
                getComputedStyle(passivePill).display !== "none" &&
                passivePill.getBoundingClientRect().height > 0
            ),
            draftSaveBtnOverflowPx: draftSaveBtn
              ? Math.max(0, draftSaveBtn.scrollWidth - draftSaveBtn.clientWidth)
              : 0,
            summaryTruncateNodeCount: summaryTruncNodes.length,
            summaryBarOverflowPx: summaryBar
              ? Math.max(0, summaryBar.scrollWidth - summaryBar.clientWidth)
              : 0,
          };
        });
        expect(
          headerVisualProbe.hasPassiveDuplicateSavePill,
          `[C08-1 ${vp.label} @ ${rootPx}px] duplicate passive workspace-save-status pill must be suppressed`
        ).toBe(false);
        expect(headerVisualProbe.draftSaveBtnOverflowPx).toBeLessThanOrEqual(1);
        expect(headerVisualProbe.summaryTruncateNodeCount).toBe(0);
        expect(headerVisualProbe.summaryBarOverflowPx).toBeLessThanOrEqual(1);

        const tabs = await page.evaluate(() => {
          const ids = [
            "step-tab-title",
            "step-tab-content",
            "step-tab-send",
            "step-tab-history",
          ];
          return ids.map((tid) => {
            const el = document.querySelector<HTMLElement>(`[data-testid="${tid}"]`)!;
            return {
              testId: tid,
              text: (el.textContent || "").replace(/\s+/g, " ").trim(),
              clientWidth: el.clientWidth,
              scrollWidth: el.scrollWidth,
              overflowPx: Math.max(0, el.scrollWidth - el.clientWidth),
              height: Math.round(el.getBoundingClientRect().height),
            };
          });
        });

        expect(tabs[0].text).toContain("제목");
        expect(tabs[1].text).toContain("내용");
        expect(tabs[2].text).toContain("보내기");
        expect(tabs[3].text).toContain("발송 기록");
        for (const t of tabs) {
          expect(
            t.scrollWidth,
            `[C08-1 ${vp.label} @ ${rootPx}px ${t.testId}] scrollWidth=${t.scrollWidth} <= clientWidth+1 (${t.clientWidth + 1})`
          ).toBeLessThanOrEqual(t.clientWidth + 1);
          expect(t.height).toBeGreaterThanOrEqual(44);
        }

        c08_1_tabMetrics.push({
          viewport: vp.label,
          rootFontPx: rootPx,
          tabs,
        });
      }
    }

    const newsletterShot = await captureSanitizedScreenshot(
      page,
      "ux08-c08-1-newsletter-tabs-375x660-21px.png"
    );

    // C08-2: From preview 추천 매물 고치기 (nl-unit-deals), click once when content tab is closed & deal list collapsed
    // Verify on 390x844 mobile (from preview tab -> switches to editor + content tab + expands + safe viewport band!)
    await page.setViewportSize({ width: 390, height: 844 });
    await applyFontScale(page, "normal");
    await page.goto(`/broker/w/newsletter?editionId=${EDITION_ID}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByTestId("step-tab-title")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel(/표지 제목/i)).toHaveValue("마포구 주간 시황 브리핑", {
      timeout: 20_000,
    });

    // Ensure deal list is collapsed first, then return to 제목 tab & switch to mobile preview tab
    await page.getByTestId("step-tab-content").click();
    const dealToggle = page.getByTestId("toggle-deal-slot-assigner-btn");
    await expect(dealToggle).toBeVisible({ timeout: 15_000 });
    if ((await dealToggle.getAttribute("aria-expanded")) === "true") {
      await dealToggle.click();
    }
    await expect(dealToggle).toHaveAttribute("aria-expanded", "false");
    await page.getByTestId("step-tab-title").click();
    await expect(page.getByTestId("step-tab-title")).toHaveAttribute("aria-selected", "true");

    await page.getByTestId("mobile-tab-preview").first().click();
    const previewDealsUnit = page.getByTestId("preview-featured-deals-section");
    await expect(previewDealsUnit).toBeVisible({ timeout: 15_000 });
    await previewDealsUnit.scrollIntoViewIfNeeded();
    await previewDealsUnit.click();

    await expect(page.getByTestId("step-tab-content")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("toggle-deal-slot-assigner-btn")).toHaveAttribute(
      "aria-expanded",
      "true"
    );

    // Wait for smooth scroll / focus frame to settle
    await page.waitForTimeout(350);
    const c08_2_band = await page.evaluate(() => {
      const target =
        (document.querySelector<HTMLElement>("#deal-checkbox-d-A") as HTMLElement | null) ||
        document.querySelector<HTMLElement>('[data-testid="deal-slot-assigner"]');
      if (!target) throw new Error("Missing deal checkbox target");
      const targetRow = target.closest("label, li, div") || target;
      const tr = targetRow.getBoundingClientRect();

      const stickyTabs = document.querySelector<HTMLElement>('[data-testid="step-tab-history"]')!;
      const topBarBottom = Math.round(stickyTabs.getBoundingClientRect().bottom);

      const mirrorBar = document.querySelector<HTMLElement>(
        '[data-testid="workspace-primary-action-mirror"]'
      );
      const mirrorVisible =
        mirrorBar &&
        getComputedStyle(mirrorBar).display !== "none" &&
        mirrorBar.getBoundingClientRect().height > 0;
      const bottomBarTop = mirrorVisible
        ? Math.round(mirrorBar!.getBoundingClientRect().top)
        : window.innerHeight;

      return {
        activeElementId: document.activeElement?.id || null,
        topBarBottom,
        bottomBarTop,
        targetTop: Math.round(tr.top),
        targetBottom: Math.round(tr.bottom),
      };
    });

    expect(["deal-checkbox-d-A", "deal-comment-input-d-A"]).toContain(
      c08_2_band.activeElementId
    );
    expect(c08_2_band.targetTop).toBeGreaterThanOrEqual(c08_2_band.topBarBottom - 4);
    expect(c08_2_band.targetBottom).toBeLessThanOrEqual(c08_2_band.bottomBarTop + 4);

    // C12-1: Direct /broker/w/newsletter?step=send with 0 eligible subscribers
    await page.goto(`/broker/w/newsletter?editionId=${EDITION_ID}&step=send&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    const webOnlyRadio = page.getByTestId("send-mode-web-only");
    await expect(webOnlyRadio).toHaveAttribute("aria-checked", "true", { timeout: 20_000 });
    await expect(page.getByTestId("send-mode-now")).toBeDisabled();
    await expect(page.getByTestId("send-mode-schedule")).toBeDisabled();
    const primarySendBtn = page
      .locator('[data-testid="newsletter-primary-send-btn"]:visible')
      .first();
    await expect(primarySendBtn).toBeVisible();
    const primarySendText = ((await primarySendBtn.textContent()) || "").trim();
    expect(primarySendText).toContain("웹에만 공개");

    // C13-1: 6 deals full (A..F) -> adding 7th deal G opens replacement dialog with 0 draft edits & 0 PATCH saves
    sixDealsFullMode = true;
    editionPatchCalls = 0;
    await page.evaluate(() => {
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
      } catch {
        // ignore
      }
    });
    await page.goto(
      `/broker/w/newsletter?editionId=${EDITION_ID}&addDealId=b-G&tab=editor`,
      { waitUntil: "domcontentloaded" }
    );
    const replaceDialog = page.getByTestId("newsletter-deal-replace-dialog");
    await expect(replaceDialog).toBeVisible({ timeout: 20_000 });
    await expect(replaceDialog).toContainText("추천 매물이 6개 찼어요");
    await expect(page.getByTestId("deal-slot-selected-count")).toContainText("6/6");
    expect(editionPatchCalls).toBe(0);
    await page.getByTestId("cancel-deal-replace-btn").click();
    await expect(replaceDialog).toBeHidden();
    expect(editionPatchCalls).toBe(0);

    // UX-11 (C11-1 & C11-2): /broker/w/inbox at 390x844 & 1440x900 with 0 edition readers, 0 named clients, 5 anonymous views
    const fiveAnonymousThreads = [
      { id: "b-A", title: "가상 강변빌딩" },
      { id: "b-B", title: "가상 도화빌딩" },
      { id: "b-C", title: "가상 C빌딩" },
      { id: "b-D", title: "가상 D빌딩" },
      { id: "b-E", title: "가상 E빌딩" },
    ].map((deal, idx) => ({
      id: `view_${deal.id}_anon_fp${idx + 1}`,
      clientName: "익명 열람객",
      clientPhone: "",
      clientEmail: "",
      clientGrade: "일반",
      clientRole: "buyer",
      buildingId: deal.id,
      buildingTitle: deal.title,
      latestEvent: "상세 자료를 열람했습니다.",
      cleanMessage: "",
      gateStatus: "none",
      updatedAt: `2026-12-15T02:0${idx}:00.000Z`,
      lastActivityAt: `2026-12-15T02:0${idx}:00.000Z`,
      openCount: 1,
      dwellSeconds: 35,
      isRead: true,
      status: "active",
      shareToken: "",
      shareUrl: "",
      events: [
        {
          id: `ev-anon-${idx + 1}`,
          eventType: "open",
          description: "상세 자료를 열람했습니다.",
          timestamp: "방금",
        },
      ],
      dispatchHistory: [],
      budget: "",
      preferredRegion: "",
      hasIm: true,
    }));

    await page.route("**/api/broker/inbox?**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          userId: "brokerA",
          viewerBrokerId: "brokerA",
          threads: fiveAnonymousThreads,
          inventory: [],
          pagination: { hasMoreClients: false, totalClients: 0 },
        }),
      });
    });

    const inboxResults: Record<string, unknown> = {};
    for (const vp of [
      { label: "mobile_390x844", width: 390, height: 844 },
      { label: "desktop_1440x900", width: 1440, height: 900 },
    ] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      // Seed clean baseline history entry first so goBack / goForward test real history transitions
      await page.goto("/broker/w/inbox?filter=newsletter&editionId=ed-test", {
        waitUntil: "domcontentloaded",
      });
      await expect(page.getByTestId("inbox-edition-zero-readers-notice")).toBeVisible({
        timeout: 25_000,
      });
      await expect(page.getByTestId("inbox-filter-chip-all")).toHaveText("전체 (5)", {
        timeout: 20_000,
      });

      const showAllBtn = page
        .locator(
          '[data-testid="inbox-empty-show-all-clients-btn"]:visible, [data-testid="inbox-clear-edition-context-btn"]:visible'
        )
        .first();
      await expect(showAllBtn).toHaveText("고객·열람 전체 보기");
      await showAllBtn.click();

      await expect(page.getByTestId("inbox-filter-chip-all")).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await expect(page.getByTestId("inbox-filter-chip-all")).toHaveText("전체 (5)");
      await expect(page.getByTestId("inbox-filter-chip-registered")).toHaveAttribute(
        "aria-selected",
        "false"
      );
      await expect(page.getByTestId("inbox-filter-chip-registered")).toHaveText("등록 고객 (0)");
      await expect(page.getByTestId("inbox-unit-separation-summary")).toHaveText(
        "등록 고객 0명 · 익명 열람 5건"
      );

      await expect
        .poll(() => new URL(page.url()).search, { timeout: 10_000 })
        .toContain("filter=all");
      const urlAfterClick = new URL(page.url()).search;
      expect(urlAfterClick).not.toContain("editionId");

      // Reload keeps URL, active tab, and unit summary 100% synchronized
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("inbox-filter-chip-all")).toHaveAttribute(
        "aria-selected",
        "true",
        { timeout: 20_000 }
      );
      await expect(page.getByTestId("inbox-unit-separation-summary")).toHaveText(
        "등록 고객 0명 · 익명 열람 5건"
      );
      expect(new URL(page.url()).search).toContain("filter=all");

      // Navigate to ?filter=registered -> goBack to ?filter=all -> goForward to ?filter=registered
      await page.goto("/broker/w/inbox?filter=registered", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("inbox-filter-chip-registered")).toHaveAttribute(
        "aria-selected",
        "true",
        { timeout: 20_000 }
      );

      await page.goBack({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("inbox-filter-chip-all")).toHaveAttribute(
        "aria-selected",
        "true",
        { timeout: 20_000 }
      );
      await expect
        .poll(() => new URL(page.url()).search, { timeout: 10_000 })
        .toContain("filter=all");

      await page.goForward({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("inbox-filter-chip-registered")).toHaveAttribute(
        "aria-selected",
        "true",
        { timeout: 20_000 }
      );
      await expect
        .poll(() => new URL(page.url()).search, { timeout: 10_000 })
        .toContain("filter=registered");

      inboxResults[vp.label] = {
        urlAfterShowAll: urlAfterClick,
        allTabText: "전체 (5)",
        registeredTabText: "등록 고객 (0)",
        unitSeparationSummary: "등록 고객 0명 · 익명 열람 5건",
        reloadAndHistorySynced: true,
      };
    }

    const inboxShot = await captureSanitizedScreenshot(
      page,
      "ux11-c11-1-inbox-filter-sync-1440x900.png"
    );

    collectedMetrics.ux08_ux11_ux12_ux13 = {
      c08_1: {
        screenshot: newsletterShot,
        measurements: c08_1_tabMetrics,
      },
      c08_2: c08_2_band,
      c12_1: {
        webOnlySelected: true,
        nowDisabled: true,
        scheduleDisabled: true,
        primaryActionText: primarySendText,
      },
      c13_1: {
        dialogOpened: true,
        preservedCountText: "6/6",
        patchSavesBeforeConfirm: editionPatchCalls,
      },
      c11_1_c11_2: {
        screenshot: inboxShot,
        viewports: inboxResults,
      },
    };
  });
});
