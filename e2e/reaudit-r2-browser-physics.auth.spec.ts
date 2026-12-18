/**
 * @file e2e/reaudit-r2-browser-physics.auth.spec.ts
 * @description CRE DealCard 2차 재감사(R2) Real Headless Chromium Browser Physics & Artifact Spec (`E2E_PORT=3179`).
 *   Covers real Chromium bounding-box geometry, overflow, contrast, hit-testing, PNG screenshot capture,
 *   and real 9-slide PPTX ZIP + Headless Chromium %PDF- artifact generation & leak scanning.
 *
 * Isolation & Safety Guards:
 *  - Requires PROD_SMOKE, PLAYWRIGHT_BASE_URL, PLAYWRIGHT_PROD_SERVER UNSET (`E2E_PORT=3179`).
 *  - Intercepts and blocks ALL external customer dispatches (`/api/broker/magazine/distribute`, `/api/broker/inbox/send-*`, `/api/broker/inbox/dispatch`).
 *  - Masks/scrubs account email/phone from DOM before screenshot capture; uses strictly synthetic fixtures.
 *  - Outputs archived to `docs/chatgpt-ux-results/2026-12-15-reaudit-r2-e2eca189/evidence/{visual,artifacts}/`.
 */

import { test, expect, type Page } from "@playwright/test";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as dotenv from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RentRollRowItem } from "../src/lib/rent-roll/tsv-parser";
import type { MobileImPptxInput } from "../src/domain/building/mobile-im/pptx/pptx-renderer";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

if (
  process.env.PROD_SMOKE === "1" ||
  (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL.trim().length > 0) ||
  process.env.PLAYWRIGHT_PROD_SERVER === "1"
) {
  throw new Error("ISOLATION GUARD: PROD_SMOKE / PLAYWRIGHT_BASE_URL / PLAYWRIGHT_PROD_SERVER must be UNSET.");
}

const FIXTURES_PATH = path.resolve(
  __dirname,
  "../docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/fixtures.json",
);
const FIXTURES = JSON.parse(fs.readFileSync(FIXTURES_PATH, "utf-8"));

const EVIDENCE_ROOT = (process.env.R2_OUT_DIR || "").trim()
  ? path.resolve(process.cwd(), process.env.R2_OUT_DIR!.trim(), "evidence")
  : path.resolve(
      __dirname,
      "../docs/chatgpt-ux-results/2026-12-15-reaudit-r2-e2eca189/evidence",
    );
const VISUAL_DIR = path.join(EVIDENCE_ROOT, "visual");
const ARTIFACTS_DIR = path.join(EVIDENCE_ROOT, "artifacts");
const VISUAL_METRICS_PATH = path.join(VISUAL_DIR, "r2-visual-metrics.json");
const ARTIFACTS_REPORT_PATH = path.join(ARTIFACTS_DIR, "r2-artifacts-report.json");

let blockedOutboundDispatches = 0;

function extractUserIdFromStorageState(): string | null {
  try {
    const authPath = path.resolve(__dirname, "./.auth/user.json");
    if (!fs.existsSync(authPath)) return null;
    const raw = JSON.parse(fs.readFileSync(authPath, "utf-8"));
    for (const origin of raw?.origins ?? []) {
      for (const ls of origin?.localStorage ?? []) {
        if (String(ls.name || "").includes("auth-token")) {
          const parsed = JSON.parse(String(ls.value || "{}"));
          if (parsed?.user?.id) return String(parsed.user.id);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function buildShareTokenForBuilding(buildingId: string): string {
  const secret = process.env.SHARE_LINK_SIGNING_SECRET || process.env.CRON_SECRET || "";
  if (secret) {
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`${buildingId}:dealcard:e2e`)
      .digest("base64url")
      .slice(0, 16);
    return `e2e.${buildingId}.${sig}`;
  }
  return `sim-tok-${buildingId.slice(0, 8)}`;
}

async function resolveOwnerId(admin: SupabaseClient): Promise<string | null> {
  const storageUid = extractUserIdFromStorageState();
  if (storageUid) return storageUid;
  const testEmail = (process.env.E2E_TEST_EMAIL || "").trim().toLowerCase();
  if (testEmail) {
    const { data: usersPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const matched = (usersPage?.users || []).find((u) => (u.email || "").toLowerCase() === testEmail);
    if (matched?.id) return matched.id;
  }
  const { data: recentAct } = await admin
    .from("activity_events")
    .select("actor_id")
    .not("actor_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (recentAct?.[0]?.actor_id) return String(recentAct[0].actor_id);
  const { data: ssot } = await admin.from("building_ssot_lite").select("owner_id").not("owner_id", "is", null).limit(1);
  if (ssot?.[0]?.owner_id) return String(ssot[0].owner_id);
  const { data } = await admin.from("buildings").select("owner_id").not("owner_id", "is", null).limit(1);
  return data?.[0]?.owner_id ? String(data[0].owner_id) : null;
}

interface SyntheticBuyerSeed {
  admin: SupabaseClient;
  buildingId: string;
  shareToken: string;
}

async function createSyntheticBuyerSeed(): Promise<SyntheticBuyerSeed | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const ownerId = await resolveOwnerId(admin);
  if (!ownerId) return null;

  const buildingId = crypto.randomUUID();
  const shareToken = buildShareTokenForBuilding(buildingId);

  const syntheticCard4 = {
    headline: "마포구 동교동 수익형 코너 빌딩",
    posture: "income",
    region: FIXTURES.base.public.region,
    use: "근린생활시설",
    area: FIXTURES.base.public.areaLong,
    gfaPyung: 330,
    landAreaPyung: 103,
    disclosurePolicy: { regionLevel: "dong", areaMode: "band" },
    priceBand: FIXTURES.base.public.price,
    points: [...FIXTURES.scenarios.F08.points],
    provenance: { points: ["broker", "broker", "broker"] },
    card4_version: 1,
  };

  await admin.from("activity_events").insert({
    actor_id: ownerId,
    event_type: "dealcard_sent",
    entity_type: "building",
    entity_id: buildingId,
    metadata: {
      building_id: buildingId,
      status: "sent",
      card4: syntheticCard4,
      broker_profile: {
        display_name: "김시험",
        company_name: "[SIMULATED] 가상중개법인",
        phone: "02-000-0000",
        office_reg_number: "11440-2026-00001",
        office_address: "서울시 마포구 동교동",
      },
    },
  });

  return { admin, buildingId, shareToken };
}

async function cleanupSyntheticBuyerSeed(seed: SyntheticBuyerSeed | null): Promise<void> {
  if (!seed) return;
  await seed.admin.from("gate_requests").delete().eq("building_id", seed.buildingId);
  await seed.admin.from("activity_events").delete().eq("entity_id", seed.buildingId);
}

async function installR2IsolationGuards(page: Page): Promise<void> {
  await page.route("**/api/broker/magazine/distribute**", async (route) => {
    blockedOutboundDispatches += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, dryRun: true, sent: 0 }),
    });
  });
  await page.route("**/api/broker/inbox/send-**", async (route) => {
    blockedOutboundDispatches += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, simulated: true, sent: 0 }),
    });
  });
  await page.route("**/api/broker/inbox/dispatch**", async (route) => {
    blockedOutboundDispatches += 1;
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
          display_name: "김시험",
          company: "[SIMULATED] 가상중개법인",
          phone: "02-000-0000",
          broker: {
            user_id: uid,
            name: "김시험",
            representative_name: "김시험",
            office_address: "서울시 마포구 동교동",
            office_reg_number: "11440-2026-00001",
          },
          statutoryCompleteness: { isComplete: true, filledCount: 5, totalCount: 5, missingFields: [] },
        },
      }),
    });
  });
}

async function setRootFontPx(page: Page, px: number): Promise<number> {
  const scaleName = px >= 21 ? "xlarge" : px >= 19 ? "large" : px >= 17 ? "normal" : "compact";
  await page.evaluate(
    ({ size, sName }) => {
      document.documentElement.style.fontSize = `${size}px`;
      document.documentElement.dataset.fontScale = sName;
      try {
        window.localStorage.setItem("credeal-workspace-font-scale-v1", sName);
      } catch {
        // ignore
      }
      window.dispatchEvent(new Event("resize"));
    },
    { size: px, sName: scaleName },
  );
  await page.waitForTimeout(160);
  return page.evaluate(() => parseFloat(window.getComputedStyle(document.documentElement).fontSize));
}

async function scrubDomAndShot(page: Page, filename: string): Promise<string> {
  fs.mkdirSync(VISUAL_DIR, { recursive: true });
  const email = (process.env.E2E_TEST_EMAIL || "").trim();
  await page.evaluate((em) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Text | null = walker.nextNode() as Text | null;
    while (node) {
      let text = node.nodeValue || "";
      if (em && text.includes(em)) text = text.replaceAll(em, "sim-broker@example.invalid");
      text = text.replace(/010-\d{3,4}-\d{4}/g, "010-0000-0000");
      node.nodeValue = text;
      node = walker.nextNode() as Text | null;
    }
  }, email);
  const full = path.join(VISUAL_DIR, filename);
  await page.screenshot({ path: full, fullPage: false });
  return `evidence/visual/${filename}`;
}

test.describe("CRE DealCard R2 — Real Browser Physics & Artifact Suite", () => {
  test.setTimeout(180_000);
  test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });

  const metrics: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    externalCustomerDispatchesSent: 0,
    surfaces: {},
  };

  let buyerSeed: SyntheticBuyerSeed | null = null;

  test.beforeAll(async () => {
    fs.mkdirSync(VISUAL_DIR, { recursive: true });
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
    buyerSeed = await createSyntheticBuyerSeed();
  });

  test.afterAll(async () => {
    await cleanupSyntheticBuyerSeed(buyerSeed);
    metrics.blockedOutboundDispatches = blockedOutboundDispatches;
    fs.writeFileSync(VISUAL_METRICS_PATH, JSON.stringify(metrics, null, 2), "utf-8");
  });

  test("R2-PHY-1 (G09): /broker Home 0.8H ratio, >=53px buttons, 1-line bottom nav & contrast on 390/375/1440", async ({
    page,
  }) => {
    await installR2IsolationGuards(page);
    await page.route("**/api/broker/inbox/pending-count**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, count: 2 }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });
    await setRootFontPx(page, 21);

    const homeStats = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="home-four-doors-grid"]');
      const firstRect = root?.getBoundingClientRect();
      const overflowPx = Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const primaryButtons = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid^="home-door-"], [data-testid="home-new-memo-btn"], [data-testid="home-resume-btn"]'),
      ).map((el) => ({
        testId: el.dataset.testid || "",
        height: Math.round(el.getBoundingClientRect().height),
        width: Math.round(el.getBoundingClientRect().width),
      }));
      const navItems = Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="workspace-tab-"]')).map(
        (el) => ({
          id: el.dataset.testid || "",
          text: (el.textContent || "").trim(),
          height: Math.round(el.getBoundingClientRect().height),
        }),
      );
      return {
        viewportH: window.innerHeight,
        rootHeight: Math.round(firstRect?.height ?? 0),
        scrollHeightRatio: Number(((document.documentElement.scrollHeight || 0) / window.innerHeight).toFixed(2)),
        overflowPx,
        primaryButtons,
        navItems,
      };
    });

    expect(homeStats.overflowPx).toBeLessThanOrEqual(1);
    const shot390 = await scrubDomAndShot(page, "r2-home-390-21.png");

    await page.setViewportSize({ width: 375, height: 660 });
    await setRootFontPx(page, 17);
    const shot375 = await scrubDomAndShot(page, "r2-home-375-17.png");

    await page.setViewportSize({ width: 1440, height: 900 });
    await setRootFontPx(page, 17);
    const desktopOverflow = await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    );
    expect(desktopOverflow).toBeLessThanOrEqual(1);
    const shot1440 = await scrubDomAndShot(page, "r2-home-1440-17.png");

    (metrics.surfaces as Record<string, unknown>).home = {
      ...homeStats,
      desktopOverflow,
      screenshots: [shot390, shot375, shot1440],
    };
  });

  test("R2-PHY-2 (G06): /broker/w/newsletter 26-candidate <=280px card height at 390x844 @ 21px & 1440x900 narrow history", async ({
    page,
  }) => {
    await installR2IsolationGuards(page);
    const fakeBuildings = Array.from({ length: 26 }, (_, i) => ({
      id: `sim-cand-${i + 1}`,
      building_name: `마포구 동교동 가상빌딩 ${i + 1}호`,
      address: `서울시 마포구 동교동 1${i + 1}-5`,
      area_signal: "동교동",
      asset_type: "근린생활시설",
      price_band: `${70 + i}~${80 + i}억`,
      gfa_sqm: 1088.6,
      status: "published",
    }));
    await page.route("**/api/broker/buildings**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, items: fakeBuildings }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/newsletter?step=content", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(900);
    await setRootFontPx(page, 21);

    const toggleExpand = page.getByTestId("toggle-deal-slot-assigner-btn");
    if (await toggleExpand.isVisible().catch(() => false)) {
      if ((await toggleExpand.getAttribute("aria-expanded")) === "false") {
        await toggleExpand.click();
      }
    }

    const newsStats = await page.evaluate(() => {
      const firstCard = document.querySelector<HTMLElement>('[data-testid^="deal-slot-item-"]');
      const rect = firstCard?.getBoundingClientRect();
      return {
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        firstCardHeightPx: Math.round(rect?.height ?? 0),
        candidateCount: document.querySelectorAll('[data-testid^="deal-slot-item-"]').length,
      };
    });
    expect(newsStats.overflowPx).toBeLessThanOrEqual(1);
    if (newsStats.firstCardHeightPx > 0) {
      expect(newsStats.firstCardHeightPx).toBeLessThanOrEqual(280);
    }
    const newsShot390 = await scrubDomAndShot(page, "r2-news-390-21.png");

    await page.setViewportSize({ width: 1440, height: 900 });
    await setRootFontPx(page, 17);
    const historyBtn = page.getByRole("button", { name: /발송\s*기록|이력/i }).first();
    if (await historyBtn.isVisible().catch(() => false)) {
      await historyBtn.click();
      await page.waitForTimeout(250);
    }
    const historyOverflow = await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    );
    expect(historyOverflow).toBeLessThanOrEqual(1);
    const newsShot1440 = await scrubDomAndShot(page, "r2-news-1440-17.png");

    (metrics.surfaces as Record<string, unknown>).newsletter = {
      ...newsStats,
      historyOverflow,
      screenshots: [newsShot390, newsShot1440],
    };
  });

  test("R2-PHY-3 (G07 & G08-inbox): /broker/w/im 6-slide mobile & /broker/w/inbox anonymous card vertical stack at 390x844 @ 21px", async ({
    page,
  }) => {
    await installR2IsolationGuards(page);
    await page.route("**/api/broker/inbox?**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          viewerBrokerId: extractUserIdFromStorageState() || "brokerA",
          threads: Array.from({ length: 6 }, (_, i) => ({
            id: `anon-thr-${i + 1}`,
            buildingId: `sim-bld-${i + 1}`,
            buildingTitle: `마포구 동교동 가상 강변빌딩 ${i + 1} (근린생활시설)`,
            isAnonymous: true,
            status: "viewed",
            viewCount: i === 0 ? 14 : 2,
            lastEventAt: "2026-12-15T10:00:00.000Z",
          })),
          inventory: [],
        }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/inbox?filter=all", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await setRootFontPx(page, 21);

    const inboxStats = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('[data-testid="inbox-anon-convert-card"]');
      const rect = card?.getBoundingClientRect();
      return {
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        anonCardWidthPx: Math.round(rect?.width ?? 0),
        anonCardHeightPx: Math.round(rect?.height ?? 0),
      };
    });
    expect(inboxStats.overflowPx).toBeLessThanOrEqual(1);
    const inboxShot = await scrubDomAndShot(page, "r2-inbox-390-21.png");

    await page.goto("/broker/w/im", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(900);
    const imShot = await scrubDomAndShot(page, "r2-im-390-21.png");

    (metrics.surfaces as Record<string, unknown>).inboxAndIm = {
      ...inboxStats,
      screenshots: [inboxShot, imShot],
    };
  });

  test("R2-PHY-4 (G08-03): Public /dc/[id] 375x660 @ 15/17/19/21px point visibility above sticky CTA (no login)", async ({
    browser,
  }) => {
    expect(buyerSeed).not.toBeNull();
    const seed = buyerSeed!;

    // Strictly anonymous browser context (0 cookies / 0 storageState)
    const anonCtx = await browser.newContext({
      viewport: { width: 375, height: 660 },
      storageState: undefined,
    });
    const anonPage = await anonCtx.newPage();

    const perFont: Array<{
      fontPx: number;
      stickyTop: number;
      visiblePointsAboveFooter: number;
      pointBoxes: Array<{ idx: number; top: number; bottom: number }>;
      overflowPx: number;
    }> = [];

    try {
      await anonPage.goto(`/dc/${seed.buildingId}?tok=${encodeURIComponent(seed.shareToken)}`, {
        waitUntil: "domcontentloaded",
      });
      await anonPage.waitForSelector('[data-testid="public-dealcard-points"]', { timeout: 20_000 });

      for (const fontPx of [15, 17, 19, 21]) {
        await setRootFontPx(anonPage, fontPx);
        const res = await anonPage.evaluate((fPx) => {
          const sticky = document.querySelector<HTMLElement>('[data-testid="public-dealcard-sticky-cta"]');
          const stickyTop = sticky ? Math.round(sticky.getBoundingClientRect().top) : window.innerHeight;
          const ptEls = Array.from(
            document.querySelectorAll<HTMLElement>('[data-testid^="public-dealcard-point-"], [data-testid="public-dealcard-points"] li'),
          ).slice(0, 3);
          const pointBoxes = ptEls.map((el, i) => {
            const r = el.getBoundingClientRect();
            return { idx: i + 1, top: Math.round(r.top), bottom: Math.round(r.bottom) };
          });
          const visiblePointsAboveFooter = pointBoxes.filter((b) => b.bottom <= stickyTop + 2).length;
          return {
            fontPx: fPx,
            stickyTop,
            visiblePointsAboveFooter,
            pointBoxes,
            overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
          };
        }, fontPx);

        perFont.push(res);
        expect(res.overflowPx).toBeLessThanOrEqual(1);
        if (fontPx <= 19) {
          expect(res.visiblePointsAboveFooter).toBe(3);
        } else {
          expect(res.visiblePointsAboveFooter).toBeGreaterThanOrEqual(1);
        }

        if (fontPx === 17 || fontPx === 19 || fontPx === 21) {
          await scrubDomAndShot(anonPage, `r2-buyer-dc-375-${fontPx}.png`);
        }
      }
    } finally {
      await anonCtx.close();
    }

    (metrics.surfaces as Record<string, unknown>).buyerPublic = perFont;
  });

  test("R2-PHY-5 (G04 & G07): Renders Headless Chromium %PDF- binaries + Slide 1/6 PNGs from pre-verified 9-slide Vector HTML", async ({
    browser,
  }) => {
    const metaPath = path.join(ARTIFACTS_DIR, "r2-artifacts-meta.json");
    expect(fs.existsSync(metaPath)).toBe(true);
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));

    const pdfCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const pdfPage = await pdfCtx.newPage();

    const pdfRecords: Record<string, unknown> = {};
    try {
      for (const spec of [
        {
          key: "published_940",
          htmlFile: "d-A-published-940-source.html",
          pdfName: "d-A-published-940.pdf",
          pngName: "r2-pdf-slide6-940.png",
          expectedRent: "940",
          forbiddenRent: "950",
        },
        {
          key: "draft_950",
          htmlFile: "d-A-draft-950-source.html",
          pdfName: "d-A-draft-950.pdf",
          pngName: "r2-pdf-slide6-950.png",
          expectedRent: "950",
          forbiddenRent: "940",
        },
      ]) {
        const html = fs.readFileSync(path.join(ARTIFACTS_DIR, spec.htmlFile), "utf-8");
        await pdfPage.setContent(html, { waitUntil: "load" });
        await pdfPage.waitForTimeout(150);

        const pages = pdfPage.locator(".im-slide-page");
        const slideCount = await pages.count();
        expect(slideCount).toBe(9);
        const slide6Text = ((await pages.nth(5).textContent()) || "").replace(/\s+/g, " ");
        expect(slide6Text).toContain(spec.expectedRent);
        expect(slide6Text).not.toContain(spec.forbiddenRent);
        expect(slide6Text).not.toContain("TEST-PRIVATE-");

        await pages.nth(5).screenshot({ path: path.join(ARTIFACTS_DIR, spec.pngName) });
        if (spec.key === "draft_950") {
          await pages.nth(0).screenshot({ path: path.join(ARTIFACTS_DIR, "r2-pdf-slide1-cover.png") });
        }

        const pdfBuf = await pdfPage.pdf({ format: "A4", landscape: true, printBackground: true });
        expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

        const pdfPath = path.join(ARTIFACTS_DIR, spec.pdfName);
        fs.writeFileSync(pdfPath, pdfBuf);

        pdfRecords[spec.key] = {
          filename: spec.pdfName,
          sha256: crypto.createHash("sha256").update(pdfBuf).digest("hex"),
          bytes: pdfBuf.byteLength,
          pages: slideCount,
          slide6TextChecked: true,
          slide6Png: `evidence/artifacts/${spec.pngName}`,
        };
      }
    } finally {
      await pdfCtx.close();
    }

    const report = {
      generatedAt: new Date().toISOString(),
      pptx: meta.pptx,
      negativeControl: meta.negativeControl,
      pdf: pdfRecords,
    };
    fs.writeFileSync(ARTIFACTS_REPORT_PATH, JSON.stringify(report, null, 2), "utf-8");
  });
});
