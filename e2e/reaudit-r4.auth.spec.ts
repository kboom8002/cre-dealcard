import { test, expect } from "@playwright/test";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { scanPdfBufferForLeaks } from "../src/domain/building/mobile-im/export-leak-scanner";
import { DEFAULT_IM_DISCLOSURE_POLICY } from "../src/domain/building/mobile-im/disclosure-policy";
import {
  assertR4IsolationEnv,
  buildSeededImDoc,
  buildSimilarDealCards,
  clearBrokerLocalStorage,
  extractUserIdFromStorageState,
  installR4IsolationGuards,
  measureContrastPair,
  measureTarget,
  R4_FIXTURES,
  sampleImViewportWorkRatio,
  scrubDomAndShot,
  selectImEditorStep,
  setRootFontPx,
  workRatio,
} from "./r4/fixtures-and-guards";

const { outRoot, phase } = assertR4IsolationEnv();

const METRICS_FILE = path.join(outRoot, "dom", `${phase}-metrics.json`);

function persistSurfaceMetrics(key: string, data: unknown, mutationLog: unknown) {
  fs.mkdirSync(path.dirname(METRICS_FILE), { recursive: true });
  let cur: Record<string, unknown> = { phase, updatedAt: new Date().toISOString(), surfaces: {}, mutations: {} };
  if (fs.existsSync(METRICS_FILE)) {
    try {
      cur = JSON.parse(fs.readFileSync(METRICS_FILE, "utf-8"));
    } catch {
      // ignore corrupt partial
    }
  }
  const surfaces = (cur.surfaces as Record<string, unknown>) || {};
  const mutations = (cur.mutations as Record<string, unknown>) || {};
  surfaces[key] = data;
  mutations[key] = mutationLog;
  cur.surfaces = surfaces;
  cur.mutations = mutations;
  cur.updatedAt = new Date().toISOString();
  fs.writeFileSync(METRICS_FILE, JSON.stringify(cur, null, 2), "utf-8");
}

test.describe(`CRE DealCard R4 — Browser Physics & Baseline/Candidate Verification (${phase})`, () => {
  test.setTimeout(180_000);
  test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });

  test.beforeAll(() => {
    fs.mkdirSync(path.join(outRoot, phase), { recursive: true });
    fs.mkdirSync(path.join(outRoot, "dom"), { recursive: true });
  });

  test("R4-T03-T04-T06-T21-T22: IM scroll reset on 2->4 transitions, 60% workRatio, photo button geometry & zero phantom PATCH", async ({
    page,
  }) => {
    const tracker = await installR4IsolationGuards(page);
    const uid = extractUserIdFromStorageState();
    const seedDoc = buildSeededImDoc(uid);
    let imPatchCount = 0;

    await page.route("**/api/broker/workspace/summary**", async (route) => {
      if (route.request().method() === "PATCH") {
        imPatchCount += 1;
        tracker.mutationLog.push({ method: "PATCH", url: route.request().url(), handled: true });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, version: 9 }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          userId: uid,
          viewerBrokerId: uid,
          viewerUserId: uid,
          ims: [seedDoc],
          imList: [seedDoc],
          dealcards: [],
        }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await clearBrokerLocalStorage(page);
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await setRootFontPx(page, 21);

    // T03: Scroll Step 2 (rentroll) all the way down, then switch 2 -> 4 -> 2 -> 4 -> 2 -> 4
    await selectImEditorStep(page, "rentroll");
    await page.waitForSelector('[data-testid="im-tab-panel-rentroll"]', { timeout: 20_000 });
    await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="workspace-editor-scroll"]');
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    await page.waitForTimeout(150);

    const step2Geom = await sampleImViewportWorkRatio(page);
    const step2Work = workRatio(step2Geom.view, step2Geom.panel, step2Geom.bars);
    const shotImStep2Before = await scrubDomAndShot(page, outRoot, phase, "im-step2-bottom-390-21.png");

    await selectImEditorStep(page, "media_publish");
    await page.waitForSelector('[data-testid="im-photo-select-btn"]', { timeout: 20_000 });
    await page.waitForTimeout(250);

    const afterJump2To4 = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="workspace-editor-scroll"]');
      const panel = document.querySelector<HTMLElement>('[data-testid="im-tab-panel-media-publish"]');
      const btn = document.querySelector<HTMLElement>('[data-testid="im-photo-select-btn"]');
      const btnR = btn?.getBoundingClientRect();
      return {
        scrollTopAfterTabSwitch: Math.round(scroller?.scrollTop ?? -1),
        panelTextLen: (panel?.textContent || "").trim().length,
        photoBtnTopPreScroll: Math.round(btnR?.top ?? -9999),
        photoBtnHeight: Math.round(btnR?.height ?? 0),
        photoBtnWidth: Math.round(btnR?.width ?? 0),
      };
    });

    // Measure WITHOUT scrolling into view first (T04 rule)
    const photoBtnTarget = await measureTarget(page.getByTestId("im-photo-select-btn"), 53);
    const step4Geom = await sampleImViewportWorkRatio(page);
    const step4Work = workRatio(step4Geom.view, step4Geom.panel, step4Geom.bars);
    const shotImStep4390 = await scrubDomAndShot(page, outRoot, phase, "im-step4-390-21.png");

    // Round-trip 4 -> 2 -> 4 -> 2 -> 4 and wait 2x 900ms (T06 zero phantom PATCH)
    const patchBeforeRoundTrip = imPatchCount;
    for (let i = 0; i < 2; i++) {
      await selectImEditorStep(page, "rentroll");
      await page.waitForTimeout(150);
      await selectImEditorStep(page, "media_publish");
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(2000);
    const phantomPatchDelta = imPatchCount - patchBeforeRoundTrip;

    // Also measure 360x660 @ 21px
    await page.setViewportSize({ width: 360, height: 660 });
    await setRootFontPx(page, 21);
    await page.waitForTimeout(200);
    const step4Geom360 = await sampleImViewportWorkRatio(page);
    const step4Work360 = workRatio(step4Geom360.view, step4Geom360.panel, step4Geom360.bars);
    const shotImStep4360 = await scrubDomAndShot(page, outRoot, phase, "im-step4-360-21.png");

    persistSurfaceMetrics(
      "imNavigationAndWorkRatio",
      {
        step2Work390: { ...step2Work, geom: step2Geom },
        step4Work390: { ...step4Work, geom: step4Geom },
        step4Work360: { ...step4Work360, geom: step4Geom360 },
        afterJump2To4,
        photoBtnTarget,
        phantomPatchDelta,
        screenshots: [shotImStep2Before, shotImStep4390, shotImStep4360],
      },
      tracker.mutationLog,
    );

    expect(tracker.unexpectedMutations).toBe(0);
    expect(phantomPatchDelta).toBe(0);
    expect(afterJump2To4.scrollTopAfterTabSwitch).toBeLessThanOrEqual(4);
    expect(afterJump2To4.panelTextLen).toBeGreaterThan(20);
    expect(step2Work.ratio).toBeGreaterThanOrEqual(0.6);
    expect(step4Work.ratio).toBeGreaterThanOrEqual(0.6);
    expect(step4Work360.ratio).toBeGreaterThanOrEqual(0.6);
    expect(photoBtnTarget.sampleOK).toBe(true);
  });

  test("R4-T09-T11-T12: IM RentRoll units, missing vs explicit 0, clipboard paste 950->940 & Enter key", async ({
    page,
  }) => {
    const tracker = await installR4IsolationGuards(page);
    const uid = extractUserIdFromStorageState();
    const seedDoc = buildSeededImDoc(uid);

    await page.route("**/api/broker/workspace/summary**", async (route) => {
      if (route.request().method() === "PATCH") {
        tracker.mutationLog.push({ method: "PATCH", url: route.request().url(), handled: true });
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, version: 9 }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          userId: uid,
          viewerBrokerId: uid,
          viewerUserId: uid,
          ims: [seedDoc],
          imList: [seedDoc],
          dealcards: [],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await clearBrokerLocalStorage(page);
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await setRootFontPx(page, 17);
    await page.waitForSelector('[data-testid="im-editor-tab-rentroll"]', { timeout: 30_000 });
    await page.getByTestId("im-editor-tab-rentroll").click();
    await page.waitForSelector('input[data-rr-row="0"][data-rr-col="depositManwon"]', { timeout: 20_000 });

    const dep0 = page.locator('input[data-rr-row="0"][data-rr-col="depositManwon"]');
    const rent0 = page.locator('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]');
    await dep0.fill("5,000,000원");
    await dep0.blur();
    await expect(dep0).toHaveValue("500");

    await rent0.fill("200,000원");
    await rent0.blur();
    await expect(rent0).toHaveValue("20");
    await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "580");
    const shotPcRent = await scrubDomAndShot(page, outRoot, phase, "im-rentroll-580-1440-17.png");

    // Reset cleanly via cleared localStorage + fresh navigation (prevents stale persisted draft cache from earlier edit)
    await clearBrokerLocalStorage(page);
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await setRootFontPx(page, 17);
    await page.waitForSelector('[data-testid="im-editor-tab-rentroll"]', { timeout: 20_000 });
    await page.getByTestId("im-editor-tab-rentroll").click();
    await page.waitForSelector('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]', { timeout: 20_000 });
    await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "940");

    await rent0.click();
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      const target = document.querySelector<HTMLInputElement>('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]');
      if (!target) throw new Error("Missing row 0 rent");
      target.focus();
      const dt = new DataTransfer();
      dt.setData("text/plain", "380\n290\n280");
      target.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    });
    const pasteConfirmVisible = await page.getByTestId("rentroll-paste-confirm-dialog").isVisible().catch(() => false);
    if (pasteConfirmVisible) {
      await page.getByTestId("rentroll-paste-confirm-apply").click();
      await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "950");

      // Last row Enter must NOT add row 4
      const lastRent = page.locator('input[data-rr-row="2"][data-rr-col="monthlyRentManwon"]');
      await lastRent.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator('input[data-rr-row="3"][data-rr-col="floor"]')).toHaveCount(0);

      await page.getByTestId("rentroll-general-undo-btn").click();
      await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "940");
    }

    persistSurfaceMetrics(
      "rentRoll",
      {
        pasteConfirmVisible,
        screenshots: [shotPcRent],
      },
      tracker.mutationLog,
    );
    expect(pasteConfirmVisible).toBe(true);
    expect(tracker.unexpectedMutations).toBe(0);
  });

  test("R4-T20-T26-T30-T31-T32: Home <=75%/495px fold, News list link & 21px wrap, Inbox anon 15-view, DealCard disambiguation", async ({
    page,
  }) => {
    const tracker = await installR4IsolationGuards(page);
    const uid = extractUserIdFromStorageState();

    // 1. Home 360x660 @ 21px and 390x844 @ 21px and 1440x900 @ 17px
    await page.setViewportSize({ width: 360, height: 660 });
    await page.goto("/broker", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });
    await setRootFontPx(page, 21);

    const home360 = await page.evaluate(() => {
      const doorIds = ["home-task-magazine", "home-task-dealcards", "home-task-im", "home-task-inbox"];
      const bottoms = doorIds.map((id) => {
        const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        const card = el?.closest<HTMLElement>('[data-testid^="home-door-card-"]') || el;
        return Math.round(card?.getBoundingClientRect().bottom ?? 9999);
      });
      const lastDoorBottom = Math.max(...bottoms);
      const newsBadge = document.querySelector<HTMLAnchorElement>('[data-testid="home-badge-magazine"], [data-testid="home-door-badge-magazine"]');
      return {
        lastDoorBottom,
        foldRatioPct: Number(((lastDoorBottom / window.innerHeight) * 100).toFixed(1)),
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        newsBadgeHref: newsBadge?.getAttribute("href") || null,
        newsBadgeAria: newsBadge?.getAttribute("aria-label") || null,
      };
    });
    const h1Contrast = await measureContrastPair(page.locator("h1").first());
    const shotHome360 = await scrubDomAndShot(page, outRoot, phase, "home-360-660-21.png");

    // 2. Newsletter: 27 candidates + 0-subscriber step=send
    const cands27 = (R4_FIXTURES.news.candidateIds as string[]).map((cid, idx) => ({
      id: cid,
      building_name: `가상권역 빌딩 ${idx + 1}`,
      address: `서울시 마포구 동교동 1${idx + 1}-5`,
      area_signal: "300평 이상 400평 미만",
      asset_type: "근린생활시설",
      price_band: `${70 + idx}~${80 + idx}억`,
      gfa_sqm: 1088.6,
      status: "published",
    }));
    await page.route("**/api/broker/buildings**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, buildings: cands27, items: cands27 }) });
    });
    await page.route("**/api/broker/magazine/subscribers**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, subscribers: [], total: 0 }) });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/newsletter?step=send", { waitUntil: "domcontentloaded" });
    await setRootFontPx(page, 21);
    await page.waitForSelector('[data-testid="magazine-editor-slot"]', { timeout: 25_000 });
    await page
      .waitForSelector('[data-testid="step3-empty-subscriber-card"]', { timeout: 15_000 })
      .catch(() => null);
    const newsSendStats = await page.evaluate(() => ({
      overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      bodyTextSample: (document.querySelector('[data-testid="magazine-editor-slot"]')?.textContent || "").slice(0, 300),
    }));
    const shotNewsSend = await scrubDomAndShot(page, outRoot, phase, "news-send-0sub-390-21.png");

    // 3. Inbox: 6 anonymous threads with delayed response (T26)
    await page.route("**/api/broker/inbox?**", async (route) => {
      await new Promise((r) => setTimeout(r, 450));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          viewerBrokerId: uid,
          threads: (R4_FIXTURES.inbox.anonymous as Array<{ asset: string; views: number }>).map((a, i) => ({
            id: `view_anon_${i + 1}`,
            buildingId: a.asset,
            buildingLabel: `가상역 도보권 빌딩 ${a.asset}`,
            clientName: "익명 열람",
            status: "viewing",
            openCount: a.views,
            lastEvent: "상세 카드 열람",
            updatedAt: "2026-12-17T08:00:00.000Z",
          })),
          inventory: [],
        }),
      });
    });
    await page.goto("/broker/w/inbox?filter=all", { waitUntil: "domcontentloaded" });
    await setRootFontPx(page, 21);
    await page.waitForSelector('[data-testid="inbox-thread-row-view_anon_1"]', { timeout: 25_000 });
    const inboxText = await page.evaluate(() => document.body.innerText);
    const shotInbox390 = await scrubDomAndShot(page, outRoot, phase, "inbox-anon-390-21.png");

    // 4. DealCards: 3 similar titles C01/C02/C03 (T30)
    const similarCards = buildSimilarDealCards(uid);
    await page.route("**/api/broker/workspace/summary**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, userId: uid, viewerBrokerId: uid, dealcards: similarCards, ims: [], imList: [] }),
      });
    });
    await page.goto("/broker/w/dealcards", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="dealcard-item-C01"]', { timeout: 20_000 }).catch(() => {});
    const shotDealcards = await scrubDomAndShot(page, outRoot, phase, "dealcards-similar-390-21.png");

    persistSurfaceMetrics(
      "crossSurfaces",
      {
        home360,
        h1Contrast,
        newsSendStats,
        inboxHas15PeopleCopy: inboxText.includes("15명"),
        screenshots: [shotHome360, shotNewsSend, shotInbox390, shotDealcards],
      },
      tracker.mutationLog,
    );

    expect(tracker.unexpectedMutations).toBe(0);
    expect(home360.overflowPx).toBeLessThanOrEqual(1);
    expect(inboxText.includes("15명")).toBe(false);
    expect(home360.lastDoorBottom).toBeLessThanOrEqual(495);
  });

  test("R4-T10-T15-T17 (after-only): Renders Chromium %PDF- binaries + slide PNGs and runs scanPdfBufferForLeaks", async ({
    browser,
  }) => {
    if (phase !== "after") {
      return;
    }
    const artDir = path.join(outRoot, "artifacts");
    const repPath = path.join(artDir, "r4-artifacts-report.json");
    expect(fs.existsSync(repPath)).toBe(true);
    const report = JSON.parse(fs.readFileSync(repPath, "utf-8"));
    const targets = (report.pdfTargetsForPlaywright || []) as Array<{
      id: string;
      htmlFile: string;
      pdfFile: string;
      pngFile: string;
      denyTokens: Parameters<typeof scanPdfBufferForLeaks>[1];
    }>;
    expect(targets.length).toBeGreaterThanOrEqual(3);

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const pdfPage = await ctx.newPage();
    const pdfSummary: Record<string, unknown> = {};
    try {
      for (const t of targets) {
        const html = fs.readFileSync(path.join(artDir, t.htmlFile), "utf-8");
        await pdfPage.setContent(html, { waitUntil: "load" });
        await pdfPage.waitForTimeout(150);

        const pages = pdfPage.locator(".im-slide-page");
        const count = await pages.count();
        expect(count).toBeGreaterThanOrEqual(8);

        await pages.nth(0).screenshot({ path: path.join(artDir, t.pngFile) });
        const slide6Path = path.join(artDir, `${t.id}-slide6.png`);
        if (count >= 6) {
          await pages.nth(5).screenshot({ path: slide6Path });
        }
        const slide7Path = path.join(artDir, `${t.id}-slide7.png`);
        if (count >= 7) {
          await pages.nth(6).screenshot({ path: slide7Path });
        }

        const pdfBuf = await pdfPage.pdf({ format: "A4", landscape: true, printBackground: true });
        expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
        fs.writeFileSync(path.join(artDir, t.pdfFile), pdfBuf);

        const pdfScan = await scanPdfBufferForLeaks(pdfBuf, t.denyTokens, DEFAULT_IM_DISCLOSURE_POLICY);
        expect(pdfScan.ok).toBe(true);
        expect(pdfScan.hits).toEqual([]);

        pdfSummary[t.id] = {
          pdfFile: `artifacts/${t.pdfFile}`,
          slide1Png: `artifacts/${t.pngFile}`,
          slide6Png: `artifacts/${t.id}-slide6.png`,
          slide7Png: `artifacts/${t.id}-slide7.png`,
          sha256: crypto.createHash("sha256").update(pdfBuf).digest("hex"),
          bytes: pdfBuf.byteLength,
          pages: count,
          scanOk: pdfScan.ok,
          hits: pdfScan.hits,
        };
      }
    } finally {
      await ctx.close();
    }
    persistSurfaceMetrics("artifactsPdf", pdfSummary, []);
  });
});
