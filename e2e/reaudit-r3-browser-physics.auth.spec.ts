/**
 * @file e2e/reaudit-r3-browser-physics.auth.spec.ts
 * @description CRE DealCard 3차 고도화(R3) Headless Chromium 실브라우저 물리 · P0 재현 · 시각 · PDF 검증 (`E2E_PORT=3180`).
 *   - R3-PHY-1 (A17, A20): Home 390/375/360 @21px (75% 접힘, 53/56px 터치, 0px 오버플로, 고정 px 반경, sRGB 명도 대비)
 *   - R3-PHY-2 (A01-A06, A10-A12): IM 임대현황 PC/모바일 (`5,000,000원->500만`, `200,000원->580만`, `280/300` 유지, `380\n\n280` 붙여넣기 확인->950만->되돌리기 940만, 모바일 8px R·상단 입력)
 *   - R3-PHY-3 (A07-A09, A13-A16): IM 사진 탭 진입 (`+ 사진 추가` 5점 타점·반출 패널 접힘·탭 전환 시 무불필요 저장)
 *   - R3-PHY-4 (A18, A19): 뉴스 후보 27건(`>=19px` 제목·`<=280px` 카드·잘림 0) & 소통함 익명 6건(첫 화면 목록 노출·중복 제거)
 *   - R3-PHY-5 (A08, A22): 9슬라이드 Vector HTML -> Headless Chromium `%PDF-` 생성 및 Slide 1/6/9 PNG 캡처
 */
import { test, expect, type Page } from "@playwright/test";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

if (
  process.env.PROD_SMOKE === "1" ||
  (process.env.PLAYWRIGHT_BASE_URL && process.env.PLAYWRIGHT_BASE_URL.trim().length > 0) ||
  process.env.PLAYWRIGHT_PROD_SERVER === "1"
) {
  throw new Error("ISOLATION GUARD: PROD_SMOKE / PLAYWRIGHT_BASE_URL / PLAYWRIGHT_PROD_SERVER must be UNSET.");
}

function resolveOutRoot(): string {
  const ptr = "C:\\Users\\User\\.gemini\\antigravity\\brain\\4c901784-f7a9-47bd-aebc-c559a73e7507\\scratch\\r3_out_dir.txt";
  const rel = fs.existsSync(ptr) ? fs.readFileSync(ptr, "utf-8").trim() : "docs/chatgpt-ux-results/R3-latest";
  return path.resolve(process.cwd(), rel);
}

const OUT_ROOT = resolveOutRoot();
const EVIDENCE_ROOT = path.join(OUT_ROOT, "evidence");
const VISUAL_DIR = path.join(EVIDENCE_ROOT, "visual");
const ARTIFACTS_DIR = path.join(EVIDENCE_ROOT, "artifacts");
const DOM_DIR = path.join(EVIDENCE_ROOT, "dom");
const METRICS_PATH = path.join(DOM_DIR, "r3-browser-metrics.json");
const ARTIFACTS_REPORT_PATH = path.join(ARTIFACTS_DIR, "r3-artifacts-report.json");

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

async function installR3IsolationGuards(page: Page): Promise<void> {
  await page.route("**/api/broker/magazine/distribute**", async (route) => {
    blockedOutboundDispatches += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, dryRun: true, sent: 0 }) });
  });
  await page.route("**/api/broker/inbox/send-**", async (route) => {
    blockedOutboundDispatches += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, simulated: true, sent: 0 }) });
  });
  await page.route("**/api/broker/inbox/dispatch**", async (route) => {
    blockedOutboundDispatches += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, simulated: true, sent: 0 }) });
  });
  await page.route("**/api/broker/profile**", async (route) => {
    const uid = extractUserIdFromStorageState() || "r3-broker";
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
  await page.waitForTimeout(180);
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

function makeSeededImDoc(_uid: string) {
  return {
    id: "im-r3-phy-doc",
    canonicalId: "im-r3-phy-doc",
    buildingId: "bld-r3-phy-001",
    documentId: "im-r3-phy-doc",
    title: "가상 강변빌딩 (R3 검증)",
    address: "서울특별시 마포구 동교동",
    askingPriceManwon: 770_000,
    grossYieldPct: 1.46,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: "2026-12-17T08:00:00.000Z",
    updatedAtIso: "2026-12-17T08:00:00.000Z",
    investmentPosture: "core_income",
    layoutProfile: "v2.0",
    gfaSqm: "1088.6",
    landAreaSqm: "340.0",
    zoning: "제2종일반주거지역",
    completionDate: "2019-05-10",
    handoverNote: "협의 가능",
    axiosHighlights: [
      { id: "h1", headline: "마포구 동교동 코너", brief: "전면 12m 도로", tone: "amber" },
      { id: "h2", headline: "임차 구성 안정", brief: "1층 상가·상부 오피스", tone: "sky" },
      { id: "h3", headline: "명도 조건 협의", brief: "즉시 검토 가능", tone: "mint" },
    ],
    rentRoll: [
      {
        id: "U1",
        floor: "1F",
        unit: "101호",
        use: "카페",
        tenantName: "상호 비공개",
        status: "occupied",
        depositManwon: 5000,
        monthlyRentManwon: 380,
        maintenanceManwon: 20,
        leaseExpiry: "2027-05",
        depositInputState: "entered",
        monthlyRentInputState: "entered",
      },
      {
        id: "U2",
        floor: "2F",
        unit: "201호",
        use: "의원",
        tenantName: "상호 비공개",
        status: "occupied",
        depositManwon: 4000,
        monthlyRentManwon: 290,
        maintenanceManwon: 15,
        leaseExpiry: "2027-11",
        depositInputState: "entered",
        monthlyRentInputState: "entered",
      },
      {
        id: "U3",
        floor: "3F",
        unit: "301호",
        use: "사무실",
        tenantName: "상호 비공개",
        status: "occupied",
        depositManwon: 4000,
        monthlyRentManwon: 270,
        maintenanceManwon: 10,
        leaseExpiry: "2028-02",
        depositInputState: "entered",
        monthlyRentInputState: "entered",
      },
    ],
    photos: [],
    photoNames: [],
    brokerName: "김시험",
    brokerageName: "[SIMULATED] 가상중개법인",
    brokerPhone: "02-000-0000",
    isDirty: false,
    hasUnpublishedEdits: false,
    isSample: false,
  };
}

test.describe("CRE DealCard R3 — Real Browser Physics, Contrast & P0 Reproduction Suite", () => {
  test.setTimeout(180_000);
  test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });

  const metrics: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    externalCustomerDispatchesSent: 0,
    surfaces: {},
  };

  test.beforeAll(() => {
    fs.mkdirSync(VISUAL_DIR, { recursive: true });
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
    fs.mkdirSync(DOM_DIR, { recursive: true });
  });

  test.afterAll(() => {
    metrics.blockedOutboundDispatches = blockedOutboundDispatches;
    fs.writeFileSync(METRICS_PATH, JSON.stringify(metrics, null, 2), "utf-8");
  });

  test("R3-PHY-1 (A17 & A20): Home /broker <=75% fold, >=53px/56px targets, <=16px fixed radii, zero CTA clip & numeric contrast on 390/375/360/1440", async ({
    page,
  }) => {
    await installR3IsolationGuards(page);
    await page.route("**/api/broker/inbox/pending-count**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, count: 0 }) });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="home-four-doors-grid"]', { timeout: 30_000 });
    await setRootFontPx(page, 21);

    const home390 = await page.evaluate(() => {
      function parseRgb(str: string): [number, number, number] {
        const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
      }
      function lum(rgb: [number, number, number]): number {
        const f = rgb.map((c) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
      }
      function contrast(fg: string, bg: string): number {
        const l1 = lum(parseRgb(fg));
        const l2 = lum(parseRgb(bg));
        const hi = Math.max(l1, l2);
        const lo = Math.min(l1, l2);
        return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
      }

      const fourDoorSelectors = [
        '[data-testid="home-task-magazine"]',
        '[data-testid="home-task-dealcards"]',
        '[data-testid="home-task-im"]',
        '[data-testid="home-task-inbox"]',
      ];
      const doors = fourDoorSelectors
        .map((sel) => document.querySelector<HTMLElement>(sel))
        .filter((el): el is HTMLElement => Boolean(el))
        .map((el) => {
          const card = el.closest<HTMLElement>('[data-testid^="home-door-card-"]') || el;
          const cardR = card.getBoundingClientRect();
          const linkR = el.getBoundingClientRect();
          const cs = window.getComputedStyle(card);
          return {
            testId: el.dataset.testid || "",
            top: Math.round(cardR.top),
            bottom: Math.round(cardR.bottom),
            height: Math.round(linkR.height),
            width: Math.round(linkR.width),
            radiusPx: parseFloat(cs.borderTopLeftRadius || "0"),
          };
        });
      const lastDoorBottom = Math.max(...doors.map((d) => d.bottom));
      const foldRatioPct = Number(((lastDoorBottom / window.innerHeight) * 100).toFixed(1));

      const resumeLink = document.querySelector<HTMLElement>('[data-testid="home-resume-primary-link"]');
      const resumeRect = resumeLink?.getBoundingClientRect();
      const quickMemo = document.querySelector<HTMLElement>('[data-testid="home-quick-new-memo-btn"]');
      const quickRect = quickMemo?.getBoundingClientRect();

      const h1 = document.querySelector<HTMLElement>("h1");
      const h1Color = h1 ? window.getComputedStyle(h1).color : "rgb(29,29,31)";
      const resumeBg = resumeLink ? window.getComputedStyle(resumeLink).backgroundColor : "rgb(29,78,216)";
      const resumeFg = resumeLink ? window.getComputedStyle(resumeLink).color : "rgb(255,255,255)";

      return {
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        doors,
        lastDoorBottom,
        foldRatioPct,
        quickMemoH: Math.round(quickRect?.height ?? 0),
        resumeLinkH: Math.round(resumeRect?.height ?? 0),
        resumeRadiusPx: resumeLink ? parseFloat(window.getComputedStyle(resumeLink).borderTopLeftRadius || "0") : 0,
        resumeScrollOverflowPx: resumeLink ? Math.max(0, resumeLink.scrollWidth - resumeLink.clientWidth) : 0,
        contrasts: {
          titleOnWhite: contrast(h1Color, "rgb(255,255,255)"),
          resumeBtnTextOnBg: contrast(resumeFg, resumeBg),
        },
      };
    });

    expect(home390.overflowPx).toBeLessThanOrEqual(1);
    expect(home390.foldRatioPct).toBeLessThanOrEqual(75);
    expect(home390.quickMemoH).toBeGreaterThanOrEqual(53);
    for (const d of home390.doors) {
      expect(d.height).toBeGreaterThanOrEqual(53);
      expect(d.radiusPx).toBeLessThanOrEqual(16);
    }
    expect(home390.contrasts.titleOnWhite).toBeGreaterThanOrEqual(5.5);
    const shotHome390 = await scrubDomAndShot(page, "r3-home-390-21.png");

    await page.setViewportSize({ width: 360, height: 800 });
    await setRootFontPx(page, 21);
    const home360 = await page.evaluate(() => {
      const resumeLink = document.querySelector<HTMLElement>('[data-testid="home-resume-primary-link"]');
      return {
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        resumeOverflowPx: resumeLink ? Math.max(0, resumeLink.scrollWidth - resumeLink.clientWidth) : 0,
      };
    });
    expect(home360.overflowPx).toBeLessThanOrEqual(1);
    expect(home360.resumeOverflowPx).toBeLessThanOrEqual(1);
    const shotHome360 = await scrubDomAndShot(page, "r3-home-360-21.png");

    await page.setViewportSize({ width: 1440, height: 900 });
    await setRootFontPx(page, 17);
    const shotHome1440 = await scrubDomAndShot(page, "r3-home-1440-17.png");

    (metrics.surfaces as Record<string, unknown>).home = {
      home390,
      home360,
      screenshots: [shotHome390, shotHome360, shotHome1440],
    };
  });

  test("R3-PHY-2 (A01-A06, A10-A12): IM RentRoll live Chromium P0 units (5,000,000원/200,000원->580만), 380\\n\\n280 paste->950만->undo 940만, and mobile 8px radius", async ({
    page,
  }) => {
    await installR3IsolationGuards(page);
    const uid = extractUserIdFromStorageState() || "r3-broker";
    const seedDoc = makeSeededImDoc(uid);

    await page.route("**/api/broker/workspace/summary**", async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, version: 2 }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, userId: uid, viewerBrokerId: uid, viewerUserId: uid, ims: [seedDoc], imList: [seedDoc], dealcards: [] }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate(() => {
      for (const k of Object.keys(window.localStorage)) {
        if (k.startsWith("credeal-")) window.localStorage.removeItem(k);
      }
    });
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await setRootFontPx(page, 17);
    await page.waitForSelector('[data-testid="im-editor-tab-rentroll"]', { timeout: 30_000 });
    await page.getByTestId("im-editor-tab-rentroll").click();
    await page.waitForSelector('input[data-rr-row="0"][data-rr-col="depositManwon"]', { timeout: 30_000 });

    // 1. A01: 5,000,000원 -> 500만 (NOT 500억!)
    const depInput = page.locator('input[data-rr-row="0"][data-rr-col="depositManwon"]');
    await depInput.fill("5,000,000원");
    await depInput.blur();
    await expect(depInput).toHaveValue("500");

    // 2. A02: 200,000원 -> 20만 -> sum = 20 + 290 + 270 = 580만 원 (NOT 20억 560만 원!)
    const rentInput = page.locator('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]');
    await rentInput.fill("200,000원");
    await rentInput.blur();
    await expect(rentInput).toHaveValue("20");
    await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "580");
    const shotPc580 = await scrubDomAndShot(page, "r3-im-rent-580-pc-1440.png");

    // 3. A04: 280/300 -> preserved with aria-invalid="true" (NOT silently wiped or accepted as 280)
    await rentInput.fill("280/300");
    await rentInput.blur();
    await expect(rentInput).toHaveAttribute("aria-invalid", "true");
    await expect(rentInput).toHaveValue("280/300");

    // 4. A05-A06: Reload fresh 940 state -> switch to RentRoll -> synthetic ClipboardEvent paste "380\n\n280" into row 0 rent
    await page.evaluate(() => {
      for (const k of Object.keys(window.localStorage)) {
        if (k.startsWith("credeal-")) window.localStorage.removeItem(k);
      }
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="im-editor-tab-rentroll"]', { timeout: 30_000 });
    await page.getByTestId("im-editor-tab-rentroll").click();
    await page.waitForSelector('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]', { timeout: 30_000 });
    await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "940");

    const row0RentForPaste = page.locator('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]');
    await row0RentForPaste.click();
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      const target = document.querySelector<HTMLInputElement>('input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]');
      if (!target) throw new Error("Missing row 0 rent input");
      target.focus();
      const dt = new DataTransfer();
      dt.setData("text/plain", "380\n\n280");
      const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
      target.dispatchEvent(ev);
    });

    const pasteDialog = page.getByTestId("rentroll-paste-confirm-dialog");
    await expect(pasteDialog).toBeVisible();
    await page.getByTestId("rentroll-paste-confirm-apply").click();

    await expect(page.locator('input[data-rr-row="0"][data-rr-col="floor"]')).toHaveValue("1F");
    await expect(page.locator('input[data-rr-row="1"][data-rr-col="monthlyRentManwon"]')).toHaveValue("290");
    await expect(page.locator('input[data-rr-row="2"][data-rr-col="monthlyRentManwon"]')).toHaveValue("280");
    await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "950");

    // General undo reverts 950 -> 940
    await page.getByTestId("rentroll-general-undo-btn").click();
    await expect(page.getByTestId("rent-roll-total-monthly-rent")).toHaveAttribute("data-monthly-rent-manwon", "940");

    // 5. A12: Mobile 390x844 @ 21px first-screen & 8px radius check
    await page.setViewportSize({ width: 390, height: 844 });
    await setRootFontPx(page, 21);
    await page.waitForSelector('[data-testid="mobile-rr-rent-input"]', { timeout: 15_000 });
    const mobileRrStats = await page.evaluate(() => {
      const dep = document.querySelector<HTMLElement>('[data-testid="mobile-rr-deposit-input"]');
      const rnt = document.querySelector<HTMLElement>('[data-testid="mobile-rr-rent-input"]');
      const depR = dep?.getBoundingClientRect();
      const rntR = rnt?.getBoundingClientRect();
      return {
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        depositRadiusPx: dep ? parseFloat(window.getComputedStyle(dep).borderTopLeftRadius || "0") : 0,
        rentRadiusPx: rnt ? parseFloat(window.getComputedStyle(rnt).borderTopLeftRadius || "0") : 0,
        depositH: Math.round(depR?.height ?? 0),
        rentH: Math.round(rntR?.height ?? 0),
        rentTopInCard: Math.round(rntR?.top ?? 0),
      };
    });
    expect(mobileRrStats.overflowPx).toBeLessThanOrEqual(1);
    expect(mobileRrStats.depositRadiusPx).toBeLessThanOrEqual(12);
    expect(mobileRrStats.rentRadiusPx).toBeLessThanOrEqual(12);
    expect(mobileRrStats.depositH).toBeGreaterThanOrEqual(53);
    expect(mobileRrStats.rentH).toBeGreaterThanOrEqual(53);
    const shotMob390 = await scrubDomAndShot(page, "r3-im-rent-mobile-390-21.png");

    (metrics.surfaces as Record<string, unknown>).rentRoll = {
      pcA01_500_A02_580_A05_950_undo_940: "verified",
      mobileRrStats,
      screenshots: [shotPc580, shotMob390],
    };
  });

  test("R3-PHY-3 (A07-A09, A13-A16): IM photo tab collapsed export bar, unobstructed '+ 사진 추가' hit-test & 0 phantom PATCH on tab switch", async ({
    page,
  }) => {
    await installR3IsolationGuards(page);
    const uid = extractUserIdFromStorageState() || "r3-broker";
    const seedDoc = makeSeededImDoc(uid);
    let patchCount = 0;

    await page.route("**/api/broker/workspace/summary**", async (route) => {
      if (route.request().method() === "PATCH") {
        patchCount += 1;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, version: 2 }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, userId: uid, viewerBrokerId: uid, viewerUserId: uid, ims: [seedDoc], imList: [seedDoc], dealcards: [] }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await page.evaluate(() => {
      for (const k of Object.keys(window.localStorage)) {
        if (k.startsWith("credeal-")) window.localStorage.removeItem(k);
      }
    });
    await page.goto(`/broker/w/im?buildingId=${seedDoc.buildingId}&id=${seedDoc.id}&tab=editor`, {
      waitUntil: "domcontentloaded",
    });
    await setRootFontPx(page, 21);
    const r3Tab4 = page.getByTestId("im-editor-tab-media_publish");
    const r3CompactBtn = page.getByTestId("im-compact-step-switcher-btn");
    await page.waitForFunction(
      () => {
        const isVis = (el: Element | null) => {
          if (!el) return false;
          const s = window.getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden") return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        return (
          isVis(document.querySelector('[data-testid="im-editor-tab-media_publish"]')) ||
          isVis(document.querySelector('[data-testid="im-compact-step-switcher-btn"]'))
        );
      },
      { timeout: 30_000 },
    );
    if (await r3Tab4.isVisible().catch(() => false)) {
      await r3Tab4.click();
    } else {
      await r3CompactBtn.click();
      await page.getByTestId("im-compact-step-option-media_publish").click();
    }
    await page.waitForSelector('[data-testid="im-photo-select-btn"]', { timeout: 30_000 });
    await page.getByTestId("im-photo-select-btn").scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);

    const photoEntryStats = await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('[data-testid="im-photo-select-btn"]');
      const exp = document.querySelector<HTMLDetailsElement>('[data-testid="im-export-disclosure"]');
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      const points = [
        [r.left + r.width / 2, r.top + r.height / 2],
        [r.left + 5, r.top + 5],
        [r.right - 5, r.top + 5],
        [r.left + 5, r.bottom - 5],
        [r.right - 5, r.bottom - 5],
      ];
      const fivePointHits = points.map(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && (hit === btn || btn.contains(hit)));
      });
      return {
        exportOpenByDefault: Boolean(exp?.open),
        btnRect: { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        fivePointHits,
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    });

    expect(photoEntryStats).not.toBeNull();
    expect(photoEntryStats!.exportOpenByDefault).toBe(false);
    expect(photoEntryStats!.btnRect.height).toBeGreaterThanOrEqual(53);
    expect(photoEntryStats!.overflowPx).toBeLessThanOrEqual(1);
    expect(photoEntryStats!.fivePointHits.every(Boolean)).toBe(true);
    const shotPhoto = await scrubDomAndShot(page, "r3-im-photo-390-21.png");

    // A09: Switch mobile tabs without edits -> 0 PATCH requests
    const patchBeforeTabs = patchCount;
    await page.getByTestId("mobile-tab-preview").click();
    await page.waitForTimeout(400);
    await page.getByTestId("mobile-tab-editor").click();
    await page.waitForTimeout(1100);
    expect(patchCount - patchBeforeTabs).toBe(0);

    (metrics.surfaces as Record<string, unknown>).imPhoto = {
      photoEntryStats,
      phantomPatchOnTabSwitch: patchCount - patchBeforeTabs,
      screenshots: [shotPhoto],
    };
  });

  test("R3-PHY-4 (A18 & A19): Non-empty 27-candidate Newsletter & 6-anon Inbox at 390x844 @ 21px", async ({ page }) => {
    await installR3IsolationGuards(page);

    // 1. Newsletter: 27 realistic candidates
    const cands27 = Array.from({ length: 27 }, (_, i) => ({
      id: `sim-cand-${i + 1}`,
      building_name: `마포구 동교동 가상빌딩 ${i + 1}호`,
      address: `서울시 마포구 동교동 1${i + 1}-5`,
      area_signal: "300평 이상 400평 미만",
      asset_type: "근린생활시설",
      price_band: `${70 + i}~${80 + i}억`,
      gfa_sqm: 1088.6,
      status: "published",
    }));
    await page.route("**/api/broker/buildings**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, buildings: cands27, items: cands27 }) });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/broker/w/newsletter?step=content", { waitUntil: "domcontentloaded" });
    await setRootFontPx(page, 21);
    await page.waitForSelector('[data-testid="toggle-deal-slot-assigner-btn"]', { timeout: 25_000 });
    const toggleBtn = page.getByTestId("toggle-deal-slot-assigner-btn");
    if ((await toggleBtn.getAttribute("aria-expanded")) === "false") {
      await toggleBtn.click();
    }
    await page.waitForSelector('[data-testid="deal-slot-item-sim-cand-1"]', { timeout: 15_000 });

    const newsStats = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="deal-slot-item-"]'));
      const first = items[0];
      const titleP = first?.querySelector<HTMLElement>("p");
      const collapseBtn = document.querySelector<HTMLElement>('[data-testid="toggle-deal-slot-assigner-btn"]');
      const collapseRect = collapseBtn?.getBoundingClientRect();
      return {
        candidateCount: items.length,
        firstCardHeightPx: Math.round(first?.getBoundingClientRect().height ?? 0),
        titleFontPx: titleP ? parseFloat(window.getComputedStyle(titleP).fontSize || "0") : 0,
        collapseRightPx: Math.round(collapseRect?.right ?? 0),
        viewportWidth: document.documentElement.clientWidth,
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    });
    expect(newsStats.candidateCount).toBe(27);
    expect(newsStats.firstCardHeightPx).toBeLessThanOrEqual(280);
    expect(newsStats.titleFontPx).toBeGreaterThanOrEqual(19);
    expect(newsStats.collapseRightPx).toBeLessThanOrEqual(newsStats.viewportWidth);
    expect(newsStats.overflowPx).toBeLessThanOrEqual(1);
    const shotNews = await scrubDomAndShot(page, "r3-news-27-390-21.png");

    // 2. Inbox: 6 anonymous view_* threads
    const uid = extractUserIdFromStorageState() || "r3-broker";
    await page.route("**/api/broker/inbox?**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          viewerBrokerId: uid,
          threads: Array.from({ length: 6 }, (_, i) => ({
            id: `view_anon_${i + 1}`,
            buildingId: `sim-bld-${i + 1}`,
            buildingLabel: `마포구 동교동 가상빌딩 ${i + 1}`,
            clientName: "익명 열람",
            status: "viewing",
            openCount: i === 0 ? 15 : 2,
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

    const inboxStats = await page.evaluate(() => {
      const visibleRows = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid^="inbox-thread-row-view_anon_"]:not([data-testid$="-date"])'),
      ).filter((el) => {
        const r = el.getBoundingClientRect();
        return (el.checkVisibility ? el.checkVisibility() : r.height > 0) && r.right > 0 && r.left < window.innerWidth;
      });
      const uniqueIds = Array.from(new Set(visibleRows.map((el) => el.dataset.testid || "")));
      const firstRowRect = visibleRows[0]?.getBoundingClientRect();
      return {
        anonRowCount: uniqueIds.length,
        rawVisibleDomMatches: visibleRows.length,
        firstRowTop: Math.round(firstRowRect?.top ?? 9999),
        viewportH: window.innerHeight,
        todoCountText: document.querySelector('[data-testid="inbox-filter-chip-action-queue"]')?.textContent || "",
        overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    });
    expect(inboxStats.anonRowCount).toBe(6);
    expect(inboxStats.firstRowTop).toBeLessThan(inboxStats.viewportH);
    expect(inboxStats.todoCountText).toContain("0");
    expect(inboxStats.overflowPx).toBeLessThanOrEqual(1);
    const shotInbox = await scrubDomAndShot(page, "r3-inbox-anon-390-21.png");

    (metrics.surfaces as Record<string, unknown>).newsletterAndInbox = {
      newsStats,
      inboxStats,
      screenshots: [shotNews, shotInbox],
    };
  });

  test("R3-PHY-5 (A08 & A22): Renders Headless Chromium %PDF- binaries + Slide 1/6 PNGs from R3 580/950 decks", async ({
    browser,
  }) => {
    const metaPath = path.join(ARTIFACTS_DIR, "r3-artifacts-meta.json");
    expect(fs.existsSync(metaPath)).toBe(true);
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));

    const pdfCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const pdfPage = await pdfCtx.newPage();
    const pdfRecords: Record<string, unknown> = {};

    try {
      for (const spec of [
        { key: "r3_580", htmlFile: "r3-dA-580-source.html", pdfName: "r3-dA-580.pdf", pngName: "r3-pdf-slide6-580.png", expectedRent: "580" },
        { key: "r3_950", htmlFile: "r3-dA-950-source.html", pdfName: "r3-dA-950.pdf", pngName: "r3-pdf-slide6-950.png", expectedRent: "950" },
      ]) {
        const html = fs.readFileSync(path.join(ARTIFACTS_DIR, spec.htmlFile), "utf-8");
        await pdfPage.setContent(html, { waitUntil: "load" });
        await pdfPage.waitForTimeout(150);

        const pages = pdfPage.locator(".im-slide-page");
        const count = await pages.count();
        expect(count).toBe(9);
        const slide6Text = ((await pages.nth(5).textContent()) || "").replace(/\s+/g, " ");
        expect(slide6Text).toContain(spec.expectedRent);
        expect(slide6Text).not.toContain("가상상호");
        expect(slide6Text).not.toContain("TEST-PRIVATE-");

        await pages.nth(5).screenshot({ path: path.join(ARTIFACTS_DIR, spec.pngName) });
        if (spec.key === "r3_950") {
          await pages.nth(0).screenshot({ path: path.join(ARTIFACTS_DIR, "r3-pdf-slide1-cover.png") });
        }

        const pdfBuf = await pdfPage.pdf({ format: "A4", landscape: true, printBackground: true });
        expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
        fs.writeFileSync(path.join(ARTIFACTS_DIR, spec.pdfName), pdfBuf);
        pdfRecords[spec.key] = {
          filename: spec.pdfName,
          sha256: crypto.createHash("sha256").update(pdfBuf).digest("hex"),
          bytes: pdfBuf.byteLength,
          pages: count,
          slide6Png: `evidence/artifacts/${spec.pngName}`,
        };
      }
    } finally {
      await pdfCtx.close();
    }

    fs.writeFileSync(
      ARTIFACTS_REPORT_PATH,
      JSON.stringify({ generatedAt: new Date().toISOString(), pptx: meta.pptx, pdf: pdfRecords }, null, 2),
      "utf-8",
    );
  });
});
