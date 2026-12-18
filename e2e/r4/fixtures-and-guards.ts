import { expect, type Page, type Locator } from "@playwright/test";
import * as fs from "node:fs";
import * as path from "node:path";
import { measureTarget, workRatio } from "../../docs/CREDeal_UX_R4/tools/measure.mjs";

export { measureTarget, workRatio };

export function assertR4IsolationEnv(): { outRoot: string; phase: "before" | "after" } {
  if (
    process.env.PROD_SMOKE === "1" ||
    (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL.trim().length > 0) ||
    process.env.PLAYWRIGHT_PROD_SERVER === "1"
  ) {
    throw new Error(
      "ISOLATION GUARD: PROD_SMOKE, PLAYWRIGHT_BASE_URL, and PLAYWRIGHT_PROD_SERVER must all be UNSET.",
    );
  }
  const rawOut = (process.env.R4_OUT_DIR || "").trim();
  if (!rawOut) {
    throw new Error("R4_OUT_DIR environment variable is required (path to docs/chatgpt-ux-results/R4-...).");
  }
  const phaseRaw = (process.env.R4_PHASE || "before").trim();
  const phase: "before" | "after" = phaseRaw === "after" ? "after" : "before";
  return {
    outRoot: path.resolve(process.cwd(), rawOut),
    phase,
  };
}

export const R4_FIXTURES = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "docs/CREDeal_UX_R4/qa/fixtures.json"), "utf-8"),
);

export const R4_TOKENS = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "docs/CREDeal_UX_R4/knowledge/tokens.json"), "utf-8"),
);

export function extractUserIdFromStorageState(): string {
  try {
    const authPath = path.resolve(process.cwd(), "e2e/.auth/user.json");
    if (!fs.existsSync(authPath)) return "r4-sim-broker";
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
    // fallback
  }
  return "r4-sim-broker";
}

export interface R4IsolationTracker {
  unexpectedMutations: number;
  summaryPatchCount: number;
  mutationLog: Array<{ method: string; url: string; handled: boolean }>;
}

export async function installR4IsolationGuards(page: Page): Promise<R4IsolationTracker> {
  const uid = extractUserIdFromStorageState();
  const tracker: R4IsolationTracker = {
    unexpectedMutations: 0,
    summaryPatchCount: 0,
    mutationLog: [],
  };

  // Block external telemetry/mail/supabase mutation endpoints immediately
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method().toUpperCase();

    if (
      url.includes("api.resend.com") ||
      url.includes("kapi.kakao.com") ||
      (url.includes("supabase.co/rest/") && method !== "GET" && method !== "HEAD") ||
      (url.includes("supabase.co/storage/") && method !== "GET" && method !== "HEAD")
    ) {
      tracker.unexpectedMutations += 1;
      tracker.mutationLog.push({ method, url, handled: false });
      await route.abort("blockedbyclient");
      return;
    }

    if (url.includes("/api/") && method !== "GET" && method !== "HEAD") {
      tracker.unexpectedMutations += 1;
      tracker.mutationLog.push({ method, url, handled: false });
      await route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "BLOCKED_BY_R4_ISOLATION_GUARD" }),
      });
      return;
    }

    await route.continue();
  });

  // Explicit mocked API endpoints (registered AFTER catch-all so they take precedence in Playwright)
  await page.route("**/api/broker/profile**", async (route) => {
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

  await page.route("**/api/broker/inbox/pending-count**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, count: 0 }),
    });
  });

  await page.route("**/api/broker/notifications**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, items: [], unreadCount: 0 }),
    });
  });

  await page.route("**/api/space-ai-handoffs**", async (route) => {
    if (route.request().method() !== "GET") {
      tracker.mutationLog.push({ method: route.request().method(), url: route.request().url(), handled: true });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, items: [] }),
    });
  });

  return tracker;
}

export function buildSeededImDoc(uid: string) {
  const units = (R4_FIXTURES.im.units as Array<{ key: string; floor: string; unit: string; depositMan: number; rentMan: number; leaseId: string; status: string }>).map(
    (u, idx) => ({
      id: u.key,
      floor: u.floor,
      unit: `${u.unit}호`,
      use: idx === 0 ? "카페" : idx === 1 ? "의원" : "사무실",
      tenantName: "상호 비공개",
      status: u.status,
      contractGroupId: u.leaseId,
      depositManwon: u.depositMan,
      monthlyRentManwon: u.rentMan,
      maintenanceManwon: idx === 0 ? 20 : idx === 1 ? 15 : 10,
      leaseExpiry: "2028-02",
      depositInputState: "entered",
      monthlyRentInputState: "entered",
    }),
  );

  return {
    id: "I01",
    canonicalId: "I01",
    buildingId: "C02",
    documentId: "I01",
    title: "가상역 도보권 빌딩 (85억)",
    address: "서울특별시 마포구 동교동",
    askingPriceManwon: R4_FIXTURES.im.priceMan,
    grossYieldPct: 1.46,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: "2026-12-17T06:00:00.000Z",
    updatedAtIso: "2026-12-17T06:00:00.000Z",
    investmentPosture: "core_income",
    layoutProfile: "v2.0",
    gfaSqm: "1090.9", // ~330평 (matches C02 300~400)
    landAreaSqm: "340.0",
    zoning: "제2종일반주거지역",
    completionDate: "2019-05-10",
    handoverNote: "협의 가능",
    axiosHighlights: [
      { id: "h1", headline: "가상역 도보 3분 코너", brief: "전면 12m 도로", tone: "amber" },
      { id: "h2", headline: "임차 구성 안정", brief: "1층 근생·상층 업무", tone: "sky" },
      { id: "h3", headline: "명도 협의 가능", brief: "즉시 검토 가능", tone: "mint" },
    ],
    rentRoll: units,
    photos: [],
    photoNames: [],
    brokerName: "김시험",
    brokerageName: "[SIMULATED] 가상중개법인",
    brokerPhone: "02-000-0000",
    ownerId: uid,
    isDirty: false,
    hasUnpublishedEdits: false,
    isSample: false,
  };
}

export function buildSimilarDealCards(uid: string) {
  const simList = R4_FIXTURES.cards.similar as Array<{
    id: string;
    internal: string;
    bandPyeong: [number, number];
    imPyeong: number;
    im: string;
    askEok: number;
  }>;

  return simList.map((s) => ({
    id: s.id,
    buildingId: s.id,
    ownerId: uid,
    userId: uid,
    title: R4_FIXTURES.cards.sameTitle,
    headline: R4_FIXTURES.cards.sameTitle,
    region: "마포구 동교동",
    district: "마포구 동교동",
    use: "근린생활시설",
    assetType: "근린생활시설",
    priceBand: `${s.askEok}억`,
    askingPriceManwon: s.askEok * 10_000,
    areaBandPyeong: `${s.bandPyeong[0]}평 이상 ${s.bandPyeong[1]}평 미만`,
    areaRangeLabel: `${s.bandPyeong[0]}평 이상 ${s.bandPyeong[1]}평 미만`,
    managementName: s.internal,
    privateName: s.internal,
    linkedImId: s.im,
    linkedImGfaSqm: Number((s.imPyeong * 3.305785).toFixed(1)),
    linkedImGfaPyeong: s.imPyeong,
    status: "draft",
    updatedAt: "2026-12-17T06:00:00.000Z",
    isSample: false,
    card4: {
      headline: R4_FIXTURES.cards.sameTitle,
      posture: "income",
      region: "마포구 동교동",
      use: "근린생활시설",
      area: `연면적 ${s.bandPyeong[0]}평 이상 ${s.bandPyeong[1]}평 미만`,
      gfaPyung: s.bandPyeong[0] + 10,
      priceBand: `${s.askEok}억`,
      points: [
        "가상역 도보 3분 코너",
        "우량 임차인 전층 구성",
        "명도 조건 협의 가능",
      ],
      pointTones: ["amber", "sky", "mint"],
      provenance: {
        points: ["public", "broker", "ai"],
      },
      card4_version: 1,
    },
  }));
}

export async function setRootFontPx(page: Page, px: number): Promise<number> {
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
  await page.waitForTimeout(180);
  return page.evaluate(() => parseFloat(window.getComputedStyle(document.documentElement).fontSize));
}

export async function scrubDomAndShot(
  page: Page,
  outRoot: string,
  phase: "before" | "after",
  filename: string,
): Promise<string> {
  const dir = path.join(outRoot, phase);
  fs.mkdirSync(dir, { recursive: true });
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
    // Hide Next.js dev-only build/route indicator overlay from visual audit frames
    document.querySelectorAll<HTMLElement>("nextjs-portal, #__next-build-indicator").forEach((el) => {
      el.style.display = "none";
    });
  }, email);
  const full = path.join(dir, filename);
  await page.screenshot({ path: full, fullPage: false });
  return `${phase}/${filename}`;
}

export async function sampleImViewportWorkRatio(page: Page) {
  return page.evaluate(() => {
    const v = window.visualViewport;
    const view = {
      top: v?.offsetTop ?? 0,
      bottom: (v?.offsetTop ?? 0) + (v?.height ?? window.innerHeight),
    };
    const scroller = document.querySelector<HTMLElement>('[data-testid="workspace-editor-scroll"]');
    const panelRect = scroller ? scroller.getBoundingClientRect() : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
    const panel = { top: panelRect.top, bottom: panelRect.bottom };

    // Generalized occluder collection: ALL visible fixed or sticky elements >=50% viewport width
    // that intersect panel vertically (including sticky step bars inside scroll containers).
    const bars: Array<{ top: number; bottom: number; testId: string; position: string }> = [];
    const seenKeys = new Set<string>();
    const allEls = Array.from(document.querySelectorAll<HTMLElement>("*"));
    for (const el of allEls) {
      if (el === scroller) continue;
      const s = window.getComputedStyle(el);
      if (s.position !== "fixed" && s.position !== "sticky") continue;
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width < window.innerWidth * 0.5) continue;
      const oTop = Math.max(r.top, panel.top);
      const oBot = Math.min(r.bottom, panel.bottom);
      if (oBot > oTop + 1) {
        const key = `${Math.round(oTop)}:${Math.round(oBot)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        bars.push({ top: oTop, bottom: oBot, testId: el.dataset.testid || el.tagName, position: s.position });
      }
    }
    return { view, panel, bars };
  });
}

export async function measureContrastPair(locator: Locator, fallbackBg = "rgb(255, 255, 255)") {
  return locator.evaluate((el, fbBg) => {
    function parseRgb(str: string): [number, number, number, number] {
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return [0, 0, 0, 1];
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    }
    function lum(rgb: [number, number, number]): number {
      const f = rgb.map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
    }
    const fgStr = window.getComputedStyle(el).color;
    let bgStr = fbBg;
    let cur: HTMLElement | null = el as HTMLElement;
    while (cur) {
      const bg = window.getComputedStyle(cur).backgroundColor;
      const rgba = parseRgb(bg);
      if (rgba[3] > 0.9) {
        bgStr = bg;
        break;
      }
      cur = cur.parentElement;
    }
    const fg = parseRgb(fgStr);
    const bg = parseRgb(bgStr);
    const l1 = lum([fg[0], fg[1], fg[2]]);
    const l2 = lum([bg[0], bg[1], bg[2]]);
    const ratio = Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
    return { fgStr, bgStr, ratio };
  }, fallbackBg);
}

export async function selectImEditorStep(
  page: Page,
  stepKey: "specs" | "rentroll" | "axios_brief" | "media_publish",
) {
  await page.waitForFunction(
    (key) => {
      const isVisible = (el: Element | null) => {
        if (!el) return false;
        const s = window.getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden") return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      return (
        isVisible(document.querySelector(`[data-testid="im-editor-tab-${key}"]`)) ||
        isVisible(document.querySelector('[data-testid="im-compact-step-switcher-btn"]'))
      );
    },
    stepKey,
    { timeout: 30_000 },
  );

  const tabBtn = page.getByTestId(`im-editor-tab-${stepKey}`);
  if (await tabBtn.isVisible().catch(() => false)) {
    await tabBtn.click();
    return;
  }

  const compactBtn = page.getByTestId("im-compact-step-switcher-btn");
  await expect(compactBtn).toBeVisible({ timeout: 10_000 });
  await compactBtn.click();
  const compactOpt = page.getByTestId(`im-compact-step-option-${stepKey}`);
  await expect(compactOpt).toBeVisible({ timeout: 10_000 });
  await compactOpt.click();
}

export async function clearBrokerLocalStorage(page: Page) {
  await page.evaluate(() => {
    for (const k of Object.keys(window.localStorage)) {
      if (k.startsWith("credeal-")) window.localStorage.removeItem(k);
    }
  });
}

export { expect };
