import { test, expect, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  installR4IsolationGuards,
  measureContrastPair,
  scrubDomAndShot,
  setRootFontPx,
} from "./r4/fixtures-and-guards";

function assertR5IsolationEnv(): { outRoot: string; phase: "before" | "after" } {
  if (
    process.env.PROD_SMOKE === "1" ||
    (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL.trim().length > 0) ||
    process.env.PLAYWRIGHT_PROD_SERVER === "1"
  ) {
    throw new Error(
      "ISOLATION GUARD: PROD_SMOKE, PLAYWRIGHT_BASE_URL, and PLAYWRIGHT_PROD_SERVER must all be UNSET.",
    );
  }
  const rawOut = (process.env.R5H_OUT_DIR || "").trim();
  if (!rawOut) {
    throw new Error("R5H_OUT_DIR environment variable is required.");
  }
  const phase: "before" | "after" =
    (process.env.R5H_PHASE || "before").trim() === "after" ? "after" : "before";
  return { outRoot: path.resolve(process.cwd(), rawOut), phase };
}

const { outRoot, phase } = assertR5IsolationEnv();
const METRICS_FILE = path.join(outRoot, `${phase}-metrics.json`);

const CORE_CONDITIONS = [
  { key: "1440x900@17", width: 1440, height: 900, fontPx: 17 },
  { key: "1280x720@21", width: 1280, height: 720, fontPx: 21 },
  { key: "390x844@17", width: 390, height: 844, fontPx: 17 },
  { key: "390x844@21", width: 390, height: 844, fontPx: 21 },
  { key: "360x660@21", width: 360, height: 660, fontPx: 21 },
  { key: "360x800@21", width: 360, height: 800, fontPx: 21 },
  { key: "375x660@17", width: 375, height: 660, fontPx: 17 },
] as const;

const WIDE_CONDITIONS = [
  { key: "1024x768@17", width: 1024, height: 768, fontPx: 17 },
  { key: "1023x768@17", width: 1023, height: 768, fontPx: 17 },
] as const;

interface SampledGeometry {
  heroKind: string | null;
  doorBottoms: Record<string, number>;
  lastDoorBottomPx: number;
  trendsBottomPx: number;
  overflowPx: number;
  scrollHeight: number;
  miniItems: Array<{ id: string; visible: boolean; scrollWidth: number; clientWidth: number; truncated: boolean }>;
  undersizedTargets: Array<{ testId: string; tag: string; text: string; width: number; height: number }>;
  primaryTargets: Array<{ testId: string; height: number; width: number }>;
  resumeBtnHeight: number | null;
  filledBlueButtons: Array<{ testId: string; text: string }>;
  fontSizes: { h1: number | null; resumeH2: number | null; doorH3: number | null; doorP: number | null };
  recentPanelVisible: boolean;
  recentToggleVisible: boolean;
  recentListVisible: boolean;
  panelItems: Array<{ testId: string; href: string; visible: boolean; height: number }>;
  screenshot?: string;
}

async function sampleHomeGeometry(page: Page): Promise<SampledGeometry> {
  return page.evaluate(() => {
    const isVisible = (el: Element | null): el is HTMLElement => {
      if (!el || !(el instanceof HTMLElement)) return false;
      const s = window.getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    const doorCards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid^="home-door-card-"]'),
    );
    const doorBottoms: Record<string, number> = {};
    for (const card of doorCards) {
      const tid = card.getAttribute("data-testid") || "unknown";
      doorBottoms[tid] = Math.round(card.getBoundingClientRect().bottom);
    }
    const lastDoorBottomPx =
      Object.values(doorBottoms).length > 0 ? Math.max(...Object.values(doorBottoms)) : 9999;

    const trendsEl = document.querySelector<HTMLElement>('[data-testid="home-task-trends"]');
    const trendsBottomPx = trendsEl ? Math.round(trendsEl.getBoundingClientRect().bottom) : 9999;

    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);

    const miniItems = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid^="home-door-mini-"]'),
    ).map((el) => {
      const vis = isVisible(el);
      return {
        id: el.getAttribute("data-testid") || "",
        visible: vis,
        scrollWidth: Math.round(el.scrollWidth),
        clientWidth: Math.round(el.clientWidth),
        truncated: vis && el.scrollWidth > el.clientWidth + 1,
      };
    });

    const mainRoot = document.querySelector("main") || document.body;
    const interactive = Array.from(mainRoot.querySelectorAll<HTMLElement>("a, button")).filter((el) =>
      isVisible(el),
    );
    const undersizedTargets = interactive
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          testId: el.getAttribute("data-testid") || "",
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || "").trim().slice(0, 30),
          width: Number(r.width.toFixed(1)),
          height: Number(r.height.toFixed(1)),
        };
      })
      .filter((t) => t.width < 44 || t.height < 44);

    const primaryTargets = [
      ...Array.from(mainRoot.querySelectorAll<HTMLElement>('[data-testid^="home-task-"]')),
      ...Array.from(mainRoot.querySelectorAll<HTMLElement>('[data-testid="home-quick-new-memo-btn"]')),
    ]
      .filter((el) => isVisible(el))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          testId: el.getAttribute("data-testid") || "",
          height: Number(r.height.toFixed(1)),
          width: Number(r.width.toFixed(1)),
        };
      });

    const resumeBtnEl = mainRoot.querySelector<HTMLElement>('[data-testid="home-resume-primary-link"]');
    const resumeBtnHeight = resumeBtnEl && isVisible(resumeBtnEl)
      ? Number(resumeBtnEl.getBoundingClientRect().height.toFixed(1))
      : null;

    const filledBlueButtons = interactive
      .filter((el) => window.getComputedStyle(el).backgroundColor === "rgb(30, 64, 175)")
      .map((el) => ({
        testId: el.getAttribute("data-testid") || "",
        text: (el.textContent || "").trim().slice(0, 30),
      }));

    const h1 = mainRoot.querySelector("h1");
    const resumeH2 = mainRoot.querySelector('[data-testid="home-resume-bar"] h2');
    const doorH3 = mainRoot.querySelector('[data-testid^="home-door-card-"] h3');
    const doorPList = Array.from(
      mainRoot.querySelectorAll<HTMLElement>('[data-testid^="home-door-card-"] p'),
    ).filter((el) => isVisible(el));
    const doorP = doorPList[0] || null;

    const fontSizes = {
      h1: h1 ? parseFloat(window.getComputedStyle(h1).fontSize) : null,
      resumeH2: resumeH2 ? parseFloat(window.getComputedStyle(resumeH2).fontSize) : null,
      doorH3: doorH3 ? parseFloat(window.getComputedStyle(doorH3).fontSize) : null,
      doorP: doorP ? parseFloat(window.getComputedStyle(doorP).fontSize) : null,
    };

    const recentPanel = document.querySelector<HTMLElement>('[data-testid="home-recent-panel"]');
    const recentToggle = document.querySelector<HTMLElement>('[data-testid="home-recent-activities-toggle"]');
    const recentList = document.querySelector<HTMLElement>('[data-testid="home-recent-activities-list"]');
    const panelItems = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid^="home-recent-panel-item-"]'),
    ).map((el) => ({
      testId: el.getAttribute("data-testid") || "",
      href: el.getAttribute("href") || "",
      visible: isVisible(el),
      height: Number(el.getBoundingClientRect().height.toFixed(1)),
    }));

    const heroEl = document.querySelector<HTMLElement>('[data-testid="home-primary-hero"]');
    const scrollHeight = Math.round(document.documentElement.scrollHeight);

    return {
      heroKind: heroEl?.getAttribute("data-hero-kind") || null,
      doorBottoms,
      lastDoorBottomPx,
      trendsBottomPx,
      overflowPx,
      scrollHeight,
      miniItems,
      undersizedTargets,
      primaryTargets,
      resumeBtnHeight,
      filledBlueButtons,
      fontSizes,
      recentPanelVisible: isVisible(recentPanel),
      recentToggleVisible: isVisible(recentToggle),
      recentListVisible: isVisible(recentList),
      panelItems,
    };
  });
}

async function sampleContrastPairs(page: Page) {
  const pairs: Record<string, { fgStr: string; bgStr: string; ratio: number }> = {};
  const prefixLoc = page.getByTestId("home-resume-kind-prefix");
  if (await prefixLoc.isVisible().catch(() => false)) {
    pairs.resumePrefix = await measureContrastPair(prefixLoc);
  }
  const memoLoc = page.getByTestId("home-quick-new-memo-btn");
  if (await memoLoc.isVisible().catch(() => false)) {
    pairs.memoBtn = await measureContrastPair(memoLoc);
  }
  const trendsBtnText = page.locator('[data-testid="home-task-trends"] span', {
    hasText: "동향 보기",
  }).first();
  if (await trendsBtnText.isVisible().catch(() => false)) {
    pairs.trendsBtn = await measureContrastPair(trendsBtnText);
  }
  const shortcutsLoc = page.getByTestId("home-shortcuts-toggle-btn");
  if (await shortcutsLoc.isVisible().catch(() => false)) {
    pairs.shortcutsBtn = await measureContrastPair(shortcutsLoc);
  }
  const profileLoc = page.getByTestId("home-profile-settings-btn");
  if (await profileLoc.isVisible().catch(() => false)) {
    pairs.profileBtn = await measureContrastPair(profileLoc);
  }
  const chipLoc = page.getByTestId("home-resume-identity-chip");
  if (await chipLoc.isVisible().catch(() => false)) {
    const svgLoc = chipLoc.locator("svg").first();
    pairs.identityChip = await measureContrastPair(svgLoc);
  }
  return pairs;
}

test.describe(`CRE DealCard R5-HOME Browser Verification (${phase})`, () => {
  test.setTimeout(180_000);
  test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });

  test("R5H H19~H24 & H27: Live /broker + resume-hero & empty snapshots inside live styles", async ({
    page,
  }) => {
    const tracker = await installR4IsolationGuards(page);
    const liveMetrics: Record<string, SampledGeometry> = {};
    const resumeHeroMetrics: Record<string, SampledGeometry> = {};
    const emptyMetrics: Record<string, SampledGeometry> = {};
    const liveContrast: Record<string, unknown> = {};
    const resumeHeroContrast: Record<string, unknown> = {};

    // 1. Live /broker across 7 core + 2 wide boundary conditions (measure BEFORE scrolling)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/broker", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });

    for (const cond of [...CORE_CONDITIONS, ...WIDE_CONDITIONS]) {
      await page.setViewportSize({ width: cond.width, height: cond.height });
      await setRootFontPx(page, cond.fontPx);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(120);

      const geom = await sampleHomeGeometry(page);
      const shotPath = await scrubDomAndShot(page, outRoot, phase, `resume-${cond.key}.png`);
      liveMetrics[cond.key] = { ...geom, screenshot: shotPath };

      if (cond.key === "1440x900@17" || cond.key === "390x844@21") {
        liveContrast[cond.key] = await sampleContrastPairs(page);
      }
    }

    // 2A. Empty snapshot across 7 core conditions inside live /broker CSS/fonts
    const emptyHtmlPath = path.join(outRoot, phase, "empty-snapshot.html");
    expect(fs.existsSync(emptyHtmlPath)).toBe(true);
    const emptyHtml = fs.readFileSync(emptyHtmlPath, "utf-8");

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/broker", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });
    await page.evaluate((html) => {
      const main = document.querySelector("main");
      if (!main) throw new Error("Missing <main>");
      main.innerHTML = html;
    }, emptyHtml);

    for (const cond of CORE_CONDITIONS) {
      await page.setViewportSize({ width: cond.width, height: cond.height });
      await setRootFontPx(page, cond.fontPx);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);

      const geom = await sampleHomeGeometry(page);
      const shotPath = await scrubDomAndShot(page, outRoot, phase, `empty-${cond.key}.png`);
      emptyMetrics[cond.key] = { ...geom, screenshot: shotPath };
    }

    // 2B. Resume-hero snapshot across 7 core + 2 wide boundary conditions inside live /broker CSS/fonts
    const resumeHeroHtmlPath = path.join(outRoot, phase, "resume-hero-snapshot.html");
    expect(fs.existsSync(resumeHeroHtmlPath)).toBe(true);
    const resumeHeroHtml = fs.readFileSync(resumeHeroHtmlPath, "utf-8");

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate((html) => {
      const main = document.querySelector("main");
      if (!main) throw new Error("Missing <main>");
      main.innerHTML = html;
    }, resumeHeroHtml);

    for (const cond of [...CORE_CONDITIONS, ...WIDE_CONDITIONS]) {
      await page.setViewportSize({ width: cond.width, height: cond.height });
      await setRootFontPx(page, cond.fontPx);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);

      const geom = await sampleHomeGeometry(page);
      const shotPath = await scrubDomAndShot(page, outRoot, phase, `resume-hero-${cond.key}.png`);
      resumeHeroMetrics[cond.key] = { ...geom, screenshot: shotPath };

      if (cond.key === "1440x900@17" || cond.key === "390x844@21") {
        resumeHeroContrast[cond.key] = await sampleContrastPairs(page);
      }
    }

    // 3. Interactive checks AFTER all pre-scroll measurements (live /broker 1024px click + 1023px toggle)
    const interactiveNav: Record<string, unknown> = {};
    if (phase === "after") {
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.goto("/broker", { waitUntil: "domcontentloaded" });
      await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });
      await setRootFontPx(page, 17);

      const firstPanelLink = page.locator('[data-testid^="home-recent-panel-item-"]').first();
      const panelVisible = await page.getByTestId("home-recent-panel").isVisible().catch(() => false);
      const targetHref = panelVisible ? await firstPanelLink.getAttribute("href") : null;
      if (panelVisible && targetHref) {
        await firstPanelLink.click();
        await page.waitForURL((u) => `${u.pathname}${u.search}`.includes(targetHref.split("?")[0]), {
          timeout: 15_000,
        });
        interactiveNav.panelClickedHref = targetHref;
        interactiveNav.panelNavigatedUrl = page.url();
      }

      await page.setViewportSize({ width: 1023, height: 768 });
      await page.goto("/broker", { waitUntil: "domcontentloaded" });
      await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });
      await setRootFontPx(page, 17);
      const toggleBtn = page.getByTestId("home-recent-activities-toggle");
      if (await toggleBtn.isVisible().catch(() => false)) {
        await toggleBtn.click();
        interactiveNav.toggleOpenedListVisible = await page
          .getByTestId("home-recent-activities-list")
          .isVisible()
          .catch(() => false);
      }
    }

    const payload = {
      phase,
      updatedAt: new Date().toISOString(),
      resume: liveMetrics,
      resumeHero: resumeHeroMetrics,
      empty: emptyMetrics,
      contrast: { live: liveContrast, resumeHero: resumeHeroContrast },
      interactiveNav,
    };
    fs.writeFileSync(METRICS_FILE, JSON.stringify(payload, null, 2), "utf-8");

    expect(tracker.unexpectedMutations).toBe(0);

    if (phase === "after") {
      const before = JSON.parse(fs.readFileSync(path.join(outRoot, "before-metrics.json"), "utf-8"));

      // Verify both Live (/broker) AND Resume-Hero snapshot across all 7 core conditions
      for (const cond of CORE_CONDITIONS) {
        const liveAfter = liveMetrics[cond.key];
        const liveBefore = before.resume[cond.key] as SampledGeometry;
        expect(liveAfter.lastDoorBottomPx).toBeLessThanOrEqual(liveBefore.lastDoorBottomPx);
        expect(liveAfter.trendsBottomPx).toBeLessThanOrEqual(liveBefore.trendsBottomPx);
        if (cond.key === "360x660@21") expect(liveAfter.lastDoorBottomPx).toBeLessThanOrEqual(495);
        if (cond.key === "390x844@21") expect(liveAfter.lastDoorBottomPx).toBeLessThanOrEqual(633);
        expect(liveAfter.undersizedTargets).toEqual([]);
        expect(liveAfter.overflowPx).toBe(0);
        for (const m of liveAfter.miniItems) if (m.visible) expect(m.truncated).toBe(false);
        expect(liveAfter.filledBlueButtons.length).toBe(
          liveAfter.heroKind === "resume" || liveAfter.heroKind === "quick_memo" ? 1 : 0,
        );

        const heroAfter = resumeHeroMetrics[cond.key];
        const heroBefore = before.resumeHero[cond.key] as SampledGeometry;
        expect(heroAfter.heroKind).toBe("resume");
        expect(heroAfter.lastDoorBottomPx).toBeLessThanOrEqual(heroBefore.lastDoorBottomPx);
        expect(heroAfter.trendsBottomPx).toBeLessThanOrEqual(heroBefore.trendsBottomPx);
        if (cond.key === "390x844@21") expect(heroAfter.lastDoorBottomPx).toBeLessThanOrEqual(633);
        expect(heroAfter.undersizedTargets).toEqual([]);
        for (const p of heroAfter.primaryTargets) expect(p.height).toBeGreaterThanOrEqual(53);
        expect(heroAfter.resumeBtnHeight).toBeGreaterThanOrEqual(56);
        expect(heroAfter.overflowPx).toBe(0);
        for (const m of heroAfter.miniItems) if (m.visible) expect(m.truncated).toBe(false);
        expect(heroAfter.filledBlueButtons.length).toBe(1);

        const emptyAfter = emptyMetrics[cond.key];
        const emptyBefore = before.empty[cond.key] as SampledGeometry;
        if (cond.width < 640) {
          expect(emptyAfter.lastDoorBottomPx).toBeLessThanOrEqual(emptyBefore.lastDoorBottomPx);
          expect(emptyAfter.trendsBottomPx).toBeLessThanOrEqual(emptyBefore.trendsBottomPx);
        }
        expect(emptyAfter.overflowPx).toBe(0);
        expect(emptyAfter.filledBlueButtons.length).toBe(1);
      }

      // H20: Computed font-size order on resumeHero & live >=640px
      for (const wideKey of ["1440x900@17", "1280x720@21"]) {
        const fsHero = resumeHeroMetrics[wideKey].fontSizes;
        expect(fsHero.h1!).toBeGreaterThanOrEqual(fsHero.resumeH2!);
        expect(fsHero.resumeH2!).toBeGreaterThan(fsHero.doorH3!);
        expect(fsHero.doorH3!).toBeGreaterThanOrEqual(fsHero.doorP!);
      }

      // H23: Contrast thresholds under .broker-paper-theme
      for (const cKey of ["1440x900@17", "390x844@21"]) {
        const pairs = resumeHeroContrast[cKey] as Record<string, { ratio: number }>;
        expect(pairs.resumePrefix.ratio).toBeGreaterThanOrEqual(7);
        expect(pairs.memoBtn.ratio).toBeGreaterThanOrEqual(5.5);
        expect(pairs.trendsBtn.ratio).toBeGreaterThanOrEqual(5.5);
        if (pairs.shortcutsBtn) expect(pairs.shortcutsBtn.ratio).toBeGreaterThanOrEqual(5.5);
        if (pairs.profileBtn) expect(pairs.profileBtn.ratio).toBeGreaterThanOrEqual(5.5);
        if (pairs.identityChip) expect(pairs.identityChip.ratio).toBeGreaterThanOrEqual(3);
      }

      // H27: Wide panel visibility boundary & real interaction
      for (const wideKey of ["1440x900@17", "1280x720@21", "1024x768@17"]) {
        const m = resumeHeroMetrics[wideKey];
        expect(m.recentPanelVisible).toBe(true);
        expect(m.recentToggleVisible).toBe(false);
        expect(m.recentListVisible).toBe(false);
        expect(m.overflowPx).toBe(0);
        for (const item of m.panelItems) {
          expect(item.visible).toBe(true);
          expect(item.height).toBeGreaterThanOrEqual(53);
        }
      }
      for (const narrowKey of ["1023x768@17", "390x844@17"]) {
        const m = resumeHeroMetrics[narrowKey];
        expect(m.recentPanelVisible).toBe(false);
        expect(m.recentToggleVisible).toBe(true);
      }
      expect(String(interactiveNav.panelNavigatedUrl)).toContain(
        String(interactiveNav.panelClickedHref).split("?")[0],
      );
      expect(interactiveNav.toggleOpenedListVisible).toBe(true);
    }
  });
});
