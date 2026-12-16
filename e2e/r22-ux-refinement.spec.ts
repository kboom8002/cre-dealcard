import { test, expect, type Page } from "@playwright/test";
import * as dotenv from "dotenv";
import * as fs from "node:fs";
import * as path from "node:path";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

const AUTH_STATE_PATH = path.resolve(__dirname, ".auth/user.json");
if (fs.existsSync(AUTH_STATE_PATH)) {
  test.use({ storageState: AUTH_STATE_PATH });
}

const STAGE = (process.env.REFINEMENT_STAGE || "before").trim();
const OUT_DIR = path.resolve(
  `docs/credeal-phase1-r22-results/2026-12-16-r22-run1/ux-refinement/${STAGE}`,
);

async function ensureAuth(page: Page) {
  await page.goto("/broker", { waitUntil: "domcontentloaded", timeout: 45_000 });
  if (page.url().includes("/login")) {
    const email = process.env.E2E_TEST_EMAIL;
    const password = process.env.E2E_TEST_PASSWORD;
    if (!email || !password) throw new Error("Missing E2E credentials");
    await page.locator("#email").waitFor({ state: "visible", timeout: 30_000 });
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "로그인" }).click();
    await page.waitForURL("**/broker**", { timeout: 45_000 });
  }
}

async function collectDomTelemetry(page: Page) {
  return page.evaluate(() => {
    const htmlOverflowPx =
      document.documentElement.scrollWidth - document.documentElement.clientWidth;

    const topbarLinks = Array.from(
      document.querySelectorAll<HTMLElement>('[aria-label="작업공간 메뉴"] a'),
    ).filter((el) => el.getBoundingClientRect().width > 0);

    let topbarOverlaps = 0;
    let topbarWrappedCount = 0;
    for (let i = 0; i < topbarLinks.length; i += 1) {
      const a = topbarLinks[i]!.getBoundingClientRect();
      if (a.height > 54) topbarWrappedCount += 1;
      for (let j = i + 1; j < topbarLinks.length; j += 1) {
        const b = topbarLinks[j]!.getBoundingClientRect();
        const interX = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const interY = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        if (interX > 2 && interY > 2) topbarOverlaps += 1;
      }
    }

    const visibleInteractives = Array.from(
      document.querySelectorAll<HTMLElement>("a, button, [role='tab'], summary, select"),
    ).filter((el) => {
      if (el.closest(".sr-only")) return false;
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.top <= window.innerHeight;
    });

    const smallTargets = visibleInteractives
      .filter((el) => el.getBoundingClientRect().height < 40)
      .slice(0, 12)
      .map((el) => ({
        tag: el.tagName,
        testId: el.getAttribute("data-testid") || "",
        text: (el.textContent || "").trim().slice(0, 24),
        h: Math.round(el.getBoundingClientRect().height),
      }));

    return {
      htmlOverflowPx,
      topbarOverlaps,
      topbarWrappedCount,
      smallTargetCount: smallTargets.length,
      smallTargets,
      visibleInteractiveCount: visibleInteractives.length,
    };
  });
}

test(`Section 9 UI/UX Capture & Telemetry (${STAGE})`, async ({ page }) => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await ensureAuth(page);

  const captures: Array<{
    name: string;
    route: string;
    viewport: string;
    fontScale: string;
    metrics: Awaited<ReturnType<typeof collectDomTelemetry>>;
  }> = [];

  const captureShot = async (
    name: string,
    route: string,
    width: number,
    height: number,
    fontScale: "compact" | "normal" | "large" | "xlarge",
    waitSelector?: string,
  ) => {
    await page.setViewportSize({ width, height });
    if (!page.url().endsWith(route)) {
      await page.goto(route, { waitUntil: "domcontentloaded", timeout: 40_000 });
    }
    if (waitSelector) {
      await page.locator(waitSelector).first().waitFor({ state: "visible", timeout: 25_000 }).catch(() => null);
    }
    await page.evaluate((fsVal) => {
      document.documentElement.dataset.fontScale = fsVal;
    }, fontScale);
    await page.waitForTimeout(350);
    const metrics = await collectDomTelemetry(page);
    await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`), fullPage: false });
    captures.push({ name, route, viewport: `${width}x${height}`, fontScale, metrics });
  };

  // 1. Home captures
  await captureShot("home-1920x1080-15px", "/broker", 1920, 1080, "compact", '[data-testid="home-task-trends"]');
  await captureShot("home-1440x900-15px", "/broker", 1440, 900, "compact", '[data-testid="home-task-trends"]');
  await captureShot("home-1280x720-21px", "/broker", 1280, 720, "xlarge", '[data-testid="home-task-trends"]');
  await captureShot("home-390x844-15px", "/broker", 390, 844, "compact", '[data-testid="home-task-trends"]');
  await captureShot("home-390x844-21px", "/broker", 390, 844, "xlarge", '[data-testid="home-task-trends"]');
  await captureShot("home-360x800-21px", "/broker", 360, 800, "xlarge", '[data-testid="home-task-trends"]');

  // 2. Trends captures
  await captureShot("trends-1920x1080-15px", "/broker/w/trends", 1920, 1080, "compact", '[data-testid^="trend-item-"]');
  await captureShot("trends-1440x900-15px", "/broker/w/trends", 1440, 900, "compact", '[data-testid^="trend-item-"]');

  // Trends modal capture while 1440x900 desktop 3-column is active
  const applyBtn = page.locator('[data-testid="trends-primary-apply-btn"]:visible').first();
  await applyBtn.waitFor({ state: "visible", timeout: 8_000 }).catch(() => null);
  if (await applyBtn.isVisible().catch(() => false)) {
    await applyBtn.click();
    await page.locator('[data-testid="trends-review-modal"]').waitFor({ state: "visible", timeout: 5_000 }).catch(() => null);
    await page.waitForTimeout(250);
    const modalMetrics = await collectDomTelemetry(page);
    await page.screenshot({ path: path.join(OUT_DIR, "trends-modal-review-1440x900.png"), fullPage: false });
    captures.push({ name: "trends-modal-review-1440x900", route: "/broker/w/trends", viewport: "1440x900", fontScale: "compact", metrics: modalMetrics });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }

  await captureShot("trends-1366x768-17px", "/broker/w/trends", 1366, 768, "normal", '[data-testid^="trend-item-"]');
  await captureShot("trends-1280x720-21px", "/broker/w/trends", 1280, 720, "xlarge", '[data-testid^="trend-item-"]');
  await captureShot("trends-390x844-15px", "/broker/w/trends", 390, 844, "compact", '[data-testid="trends-center-analysis"]');
  await captureShot("trends-390x844-21px", "/broker/w/trends", 390, 844, "xlarge", '[data-testid="trends-center-analysis"]');

  const analysisTabBtn = page.locator('button:visible', { hasText: /^분석$/ }).first();
  if (await analysisTabBtn.isVisible().catch(() => false)) {
    await analysisTabBtn.click();
    await page.waitForTimeout(250);
    const mobileCenterMetrics = await collectDomTelemetry(page);
    await page.screenshot({ path: path.join(OUT_DIR, "trends-analysis-390x844-21px.png"), fullPage: false });
    captures.push({ name: "trends-analysis-390x844-21px", route: "/broker/w/trends", viewport: "390x844", fontScale: "xlarge", metrics: mobileCenterMetrics });
  }

  await captureShot("trends-360x800-21px", "/broker/w/trends", 360, 800, "xlarge", '[data-testid="trends-center-analysis"]');

  // 3. All 4 existing workspaces
  for (const [slug, route] of [
    ["newsletter", "/broker/w/newsletter"],
    ["dealcards", "/broker/w/dealcards"],
    ["im", "/broker/w/im"],
    ["inbox", "/broker/w/inbox"],
  ] as const) {
    await captureShot(`${slug}-1440x900-15px`, route, 1440, 900, "compact", '[data-testid="workspace-topbar"]');
    await captureShot(`${slug}-390x844-21px`, route, 390, 844, "xlarge", '[data-testid="workspace-topbar"]');
  }

  fs.writeFileSync(
    path.join(OUT_DIR, "metrics.json"),
    JSON.stringify(
      {
        stage: STAGE,
        capturedAt: new Date().toISOString(),
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        consoleErrors: consoleErrors.slice(0, 10),
        pageErrors,
        captures,
      },
      null,
      2,
    ),
    "utf8",
  );

  expect(pageErrors).toHaveLength(0);
});
