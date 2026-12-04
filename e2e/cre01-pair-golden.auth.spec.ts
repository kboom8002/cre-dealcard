/**
 * @file e2e/cre01-pair-golden.auth.spec.ts
 * @description CRE-01 Golden-Run & Gap-Immunize Multi-Session Playwright E2E:
 *  - Run ID: CRE-01-RUN-02
 *  - Verifies Broker Session 1, Fresh Broker Session 2, and Cookie-less Buyer Session
 *    across Deal A ('가람'), Deal B ('누리'), and Holdout Deal C ('다온').
 */
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });

const AUTH_FILE = path.resolve(__dirname, ".auth/user.json");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVIDENCE_DIR =
  process.env.CRE01_EVIDENCE_DIR ||
  "C:/Users/User/.gemini/antigravity/brain/41084e67-408e-423c-955d-c4217056806a/evidence/cre01";

const POINTS_A: readonly [string, string, string] = [
  "1층은 상가로 사용",
  "2층은 사무공간으로 사용",
  "옥상 설비는 현장 확인 예정",
];

const POINTS_B: readonly [string, string, string] = [
  "동쪽 출입구",
  "서쪽 주차장",
  "공용 창고",
];

const POINTS_C_HOLDOUT: readonly [string, string, string] = [
  "전용 로비 진입",
  "자주식 주차 완비",
  "즉시 입주 협의",
];

async function hideDevOverlay(page: Page) {
  await page
    .addStyleTag({
      content:
        "nextjs-portal,[data-nextjs-toast],[data-nextjs-dev-tools-button]{display:none!important}",
    })
    .catch(() => {});
}

async function seedPublishedSyntheticDeal(
  ctx: BrowserContext,
  effectiveBaseUrl: string,
  prefix: string,
  card4: Record<string, unknown>,
  memoLabel: string
): Promise<{ id: string; initialPublishedVersion: number }> {
  const tempId = `bld-${prefix}-${Date.now()}`;
  const upRes = await ctx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
    data: {
      action: "upsert",
      buildingId: tempId,
      card4,
      memoText: `[PAIR-GOLDEN-SYNTHETIC] ${memoLabel}`,
      generationSource: "manual",
    },
  });
  expect(upRes.ok(), `seed upsert failed (${prefix}): ${upRes.status()}`).toBe(true);
  const upJson = await upRes.json();
  const canonicalId = [upJson?.canonicalBuildingId, upJson?.id, upJson?.buildingId]
    .map((v) => String(v || "").trim())
    .find((v) => UUID_RE.test(v));
  expect(canonicalId).toMatch(UUID_RE);

  const sentRes = await ctx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
    data: { action: "mark_sent", buildingId: canonicalId, card4 },
  });
  expect(sentRes.ok(), `seed mark_sent failed (${prefix}): ${sentRes.status()}`).toBe(true);
  const sentJson = await sentRes.json();
  return {
    id: canonicalId!,
    initialPublishedVersion: Number(sentJson?.version || 1),
  };
}

async function readOrderedPublicPoints(buyerPage: Page, expected: readonly [string, string, string]) {
  const bodyText = await buyerPage.locator("main, body").first().innerText();
  const indices = expected.map((pt) => bodyText.indexOf(pt));
  expect(indices[0], `Missing point[0]: ${expected[0]} in ${bodyText}`).toBeGreaterThanOrEqual(0);
  expect(indices[1], `Missing point[1]: ${expected[1]} in ${bodyText}`).toBeGreaterThan(indices[0]);
  expect(indices[2], `Missing point[2]: ${expected[2]} in ${bodyText}`).toBeGreaterThan(indices[1]);
  return bodyText;
}

test.describe.serial("CRE-01 Golden-Run & Gap-Immunize (CRE-01-RUN-02)", () => {
  test.setTimeout(240_000);

  const cleanupIds: string[] = [];

  test.afterAll(async () => {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!sbUrl || !sbKey || cleanupIds.length === 0) return;
    const admin = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
    const uuids = cleanupIds.filter((id) => UUID_RE.test(id));
    if (uuids.length > 0) {
      await admin.from("activity_events").delete().in("entity_id", uuids);
      await admin.from("document_objects").delete().in("building_id", uuids);
      await admin.from("building_signal_cards").delete().in("building_id", uuids);
      await admin.from("workspace_items").delete().in("building_id", uuids);
      await admin.from("workspace_items").delete().in("id", uuids);
      await admin.from("building_ssot_lite").delete().in("id", uuids);
    }
  });

  test("verifies headline-only preservation, A->B async isolation, retry/reopen, pre/post publish anonymous buyer views & holdout deal C", async ({
    browser,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL || "http://localhost:3000";
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const brokerCtx1 = await browser.newContext({
      storageState: AUTH_FILE,
      viewport: { width: 1440, height: 900 },
      locale: "ko-KR",
      extraHTTPHeaders: { "x-playwright-test": "true" },
    });
    const buyerCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 390, height: 844 },
      locale: "ko-KR",
    });

    try {
      // Seed Deal A ('가람'), Deal B ('누리'), and Holdout Deal C ('다온')
      const dealA = await seedPublishedSyntheticDeal(
        brokerCtx1,
        effectiveBaseUrl,
        "cre01a",
        {
          posture: "income",
          region: "마포구 상암동",
          use: "업무시설",
          area: "연면적 320평",
          priceBand: "80~90억",
          headline: "가람 업무시설 소개",
          points: [...POINTS_A],
        },
        "가람 업무시설 소개 시험 매물 A"
      );
      cleanupIds.push(dealA.id);

      await new Promise((r) => setTimeout(r, 150));
      const dealB = await seedPublishedSyntheticDeal(
        brokerCtx1,
        effectiveBaseUrl,
        "cre01b",
        {
          posture: "income",
          region: "서초구 반포동",
          use: "근린생활시설",
          area: "연면적 210평",
          priceBand: "60~70억",
          headline: "누리 근린시설 소개",
          points: [...POINTS_B],
        },
        "누리 근린시설 소개 시험 매물 B"
      );
      cleanupIds.push(dealB.id);

      await new Promise((r) => setTimeout(r, 150));
      const dealC = await seedPublishedSyntheticDeal(
        brokerCtx1,
        effectiveBaseUrl,
        "cre01c",
        {
          posture: "owner_occupied",
          region: "성동구 성수동2가",
          use: "업무시설",
          area: "연면적 280평",
          priceBand: "90~100억",
          headline: "다온 사옥시설 소개",
          points: [...POINTS_C_HOLDOUT],
        },
        "다온 사옥시설 소개 보류 대조 매물 C"
      );
      cleanupIds.push(dealC.id);

      const brokerPage1 = await brokerCtx1.newPage();
      const buyerPage = await buyerCtx.newPage();

      // Deterministic recorded synthetic AI suggestion ('가람 업무시설 임대 현황') with 650ms delay
      let aiHeadlineRequestCount = 0;
      await brokerPage1.route("**/api/broker/deal-card/ai-copy", async (route) => {
        aiHeadlineRequestCount += 1;
        await new Promise((r) => setTimeout(r, 650));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            result: { headline: "가람 업무시설 임대 현황" },
          }),
        });
      });

      await brokerPage1.goto(`/broker/w/dealcards?buildingId=${dealA.id}`, {
        waitUntil: "load",
      });
      await hideDevOverlay(brokerPage1);

      // 1) Verify left list directly surfaces '가람 업무시설 소개' and '누리 근린시설 소개'
      const rowA = brokerPage1.getByTestId(`dealcard-item-${dealA.id}`);
      const rowB = brokerPage1.getByTestId(`dealcard-item-${dealB.id}`);
      await expect(rowA).toContainText("가람 업무시설 소개", { timeout: 20_000 });
      await expect(rowB).toContainText("누리 근린시설 소개");
      await expect(brokerPage1.locator("#card4-headline-input")).toHaveValue("가람 업무시설 소개");

      // 2) Rapid double-click on AI Headline on Deal A, then immediately switch to Deal B while pending!
      const aiBtn = brokerPage1.getByTestId("card4-ai-headline-btn");
      await aiBtn.evaluate((el: HTMLElement) => {
        el.click();
        el.click();
      });
      expect(aiHeadlineRequestCount).toBe(1);

      // Navigate to Deal B while Deal A's AI response is in flight
      await rowB.locator("button").first().click();
      await expect(brokerPage1.locator("#card4-headline-input")).toHaveValue("누리 근린시설 소개");

      // Wait for Deal A's delayed AI response + background save to finish while on Deal B
      await brokerPage1.waitForTimeout(950);

      // Verify Deal B was NOT overwritten and NO unscoped AI toast leaked onto Deal B's screen
      await expect(brokerPage1.locator("#card4-headline-input")).toHaveValue("누리 근린시설 소개");
      await expect(brokerPage1.locator("#card4-point-input-0")).toHaveValue(POINTS_B[0]);
      await expect(brokerPage1.locator("#card4-point-input-1")).toHaveValue(POINTS_B[1]);
      await expect(brokerPage1.locator("#card4-point-input-2")).toHaveValue(POINTS_B[2]);
      await expect(brokerPage1.locator("body")).not.toContainText("AI가 한 줄 제목을 작성했어요");
      await brokerPage1.screenshot({
        path: path.join(EVIDENCE_DIR, "01-broker-deal-b-untouched-during-delayed-ai.png"),
      });

      // 3) Return to Deal A -> AT THIS EXACT MOMENT (zero manual point re-entry!), verify headline & all 3 points in exact order!
      await rowA.locator("button").first().click();
      await expect(brokerPage1.locator("#card4-headline-input")).toHaveValue(
        "가람 업무시설 임대 현황"
      );
      await expect(brokerPage1.locator("#card4-point-input-0")).toHaveValue(POINTS_A[0]);
      await expect(brokerPage1.locator("#card4-point-input-1")).toHaveValue(POINTS_A[1]);
      await expect(brokerPage1.locator("#card4-point-input-2")).toHaveValue(POINTS_A[2]);

      // Verify published_dirty causality bar explicitly shows BOTH live customer title & pending draft title
      const causalityBar = brokerPage1.getByTestId("preview-causality-bar");
      await expect(causalityBar).toHaveAttribute("data-lifecycle", "published_dirty");
      await expect(causalityBar).toContainText("가람 업무시설 소개");
      await expect(causalityBar).toContainText("가람 업무시설 임대 현황");
      await brokerPage1.screenshot({
        path: path.join(EVIDENCE_DIR, "02-broker-deal-a-dirty-causality-clear.png"),
      });

      // 4) Simulate transient save failure (500) -> click retry button -> persisted (200)!
      const prepResetPromise = brokerPage1.waitForResponse(
        (res) =>
          res.url().includes("/api/broker/workspace/summary") &&
          res.request().method() === "PATCH" &&
          res.status() === 200,
        { timeout: 15_000 }
      );
      await brokerPage1.locator("#card4-headline-input").fill("가람 업무시설 소개");
      await prepResetPromise;

      let failOnce = true;
      await brokerPage1.route("**/api/broker/workspace/summary", async (route) => {
        if (route.request().method() === "PATCH" && failOnce) {
          failOnce = false;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, error: "일시적 네트워크 오류" }),
          });
          return;
        }
        await route.continue();
      });

      const failedPatchPromise = brokerPage1.waitForResponse(
        (res) =>
          res.url().includes("/api/broker/workspace/summary") &&
          res.request().method() === "PATCH" &&
          res.status() === 500,
        { timeout: 15_000 }
      );
      await brokerPage1.locator("#card4-headline-input").fill("가람 업무시설 임대 현황");
      await failedPatchPromise;

      const retryBtn = brokerPage1.getByTestId("workspace-save-retry-btn").locator("visible=true").first();
      await expect(retryBtn).toBeVisible({ timeout: 10_000 });
      const retrySavePromise = brokerPage1.waitForResponse(
        (res) =>
          res.url().includes("/api/broker/workspace/summary") &&
          res.request().method() === "PATCH" &&
          res.status() === 200,
        { timeout: 15_000 }
      );
      await retryBtn.click();
      await retrySavePromise;
      await brokerPage1.unroute("**/api/broker/workspace/summary");

      // 5) Reopen Deal A in a BRAND-NEW Broker Session 2 (clean localStorage, server-only hydration)
      const brokerCtx2 = await browser.newContext({
        storageState: AUTH_FILE,
        viewport: { width: 1440, height: 900 },
        locale: "ko-KR",
        extraHTTPHeaders: { "x-playwright-test": "true" },
      });
      const brokerPage2 = await brokerCtx2.newPage();
      await brokerPage2.addInitScript(() => {
        window.localStorage.clear();
      });
      await brokerPage2.goto(`/broker/w/dealcards?buildingId=${dealA.id}`, {
        waitUntil: "load",
      });
      await hideDevOverlay(brokerPage2);
      await expect(brokerPage2.locator("#card4-headline-input")).toHaveValue(
        "가람 업무시설 임대 현황",
        { timeout: 20_000 }
      );
      await expect(brokerPage2.locator("#card4-point-input-0")).toHaveValue(POINTS_A[0]);
      await expect(brokerPage2.locator("#card4-point-input-1")).toHaveValue(POINTS_A[1]);
      await expect(brokerPage2.locator("#card4-point-input-2")).toHaveValue(POINTS_A[2]);
      await expect(brokerPage2.getByTestId("preview-causality-bar")).toHaveAttribute(
        "data-lifecycle",
        "published_dirty"
      );
      await brokerCtx2.close();

      // 6) PRE-PUBLISH: Cookie-less Buyer Session opens /dc/<dealA.id> and /dc/<dealB.id>
      await buyerPage.goto(`${effectiveBaseUrl}/dc/${dealA.id}`, { waitUntil: "networkidle" });
      await hideDevOverlay(buyerPage);
      const prePubTextA = await readOrderedPublicPoints(buyerPage, POINTS_A);
      expect(prePubTextA).toContain("가람 업무시설 소개");
      expect(prePubTextA).not.toContain("가람 업무시설 임대 현황");
      expect(prePubTextA).toContain("80~90억");
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, "03-buyer-pre-publish-deal-a-old-title.png"),
      });

      await buyerPage.goto(`${effectiveBaseUrl}/dc/${dealB.id}`, { waitUntil: "networkidle" });
      await hideDevOverlay(buyerPage);
      const prePubTextB = await readOrderedPublicPoints(buyerPage, POINTS_B);
      expect(prePubTextB).toContain("누리 근린시설 소개");

      // 7) Counterexample M2: Parcel-leaking headline on mark_sent is rejected (422) and never pollutes public view
      const blockedRes = await brokerPage1.request.patch(
        `${effectiveBaseUrl}/api/broker/workspace/summary`,
        {
          data: {
            action: "mark_sent",
            buildingId: dealA.id,
            card4: {
              posture: "income",
              region: "마포구 상암동",
              use: "업무시설",
              area: "연면적 320평",
              priceBand: "80~90억",
              headline: "상암동 1605번지 가람빌딩",
              points: [...POINTS_A],
            },
          },
        }
      );
      expect(blockedRes.status()).toBe(422);

      // 8) Publish/Resync Deal A ('수정한 내용 고객 화면에 반영하기')
      const resyncResp = brokerPage1.waitForResponse(
        (res) =>
          res.url().includes("/api/broker/workspace/summary") &&
          res.request().method() === "PATCH" &&
          (res.request().postData() || "").includes('"action":"mark_sent"'),
        { timeout: 25_000 }
      );
      await brokerPage1.getByTestId("preview-causality-resync-btn").click();
      expect((await resyncResp).status()).toBe(200);
      await expect(brokerPage1.getByTestId("preview-causality-bar")).toHaveAttribute(
        "data-lifecycle",
        "published_clean",
        { timeout: 15_000 }
      );

      // 9) POST-PUBLISH: Cookie-less Buyer Session reloads /dc/<dealA.id> & /dc/<dealB.id>
      await buyerPage.goto(`${effectiveBaseUrl}/dc/${dealA.id}`, { waitUntil: "networkidle" });
      await hideDevOverlay(buyerPage);
      const postPubTextA = await readOrderedPublicPoints(buyerPage, POINTS_A);
      expect(postPubTextA).toContain("가람 업무시설 임대 현황");
      expect(postPubTextA).not.toContain("가람 업무시설 소개");
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, "04-buyer-post-publish-deal-a-new-title.png"),
      });

      await buyerPage.goto(`${effectiveBaseUrl}/dc/${dealB.id}`, { waitUntil: "networkidle" });
      await hideDevOverlay(buyerPage);
      const postPubTextB = await readOrderedPublicPoints(buyerPage, POINTS_B);
      expect(postPubTextB).toContain("누리 근린시설 소개");
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, "05-buyer-post-publish-deal-b-preserved.png"),
      });

      // 10) Holdout Deal C ('다온 사옥시설 소개' -> '다온 사옥시설 매각 안내') unseen generalization check
      const rowC = brokerPage1.getByTestId(`dealcard-item-${dealC.id}`);
      await rowC.locator("button").first().click();
      await expect(brokerPage1.locator("#card4-headline-input")).toHaveValue("다온 사옥시설 소개");
      await brokerPage1.locator("#card4-headline-input").fill("다온 사옥시설 매각 안내");
      await expect(brokerPage1.locator("#card4-point-input-0")).toHaveValue(POINTS_C_HOLDOUT[0]);
      await expect(brokerPage1.locator("#card4-point-input-1")).toHaveValue(POINTS_C_HOLDOUT[1]);
      await expect(brokerPage1.locator("#card4-point-input-2")).toHaveValue(POINTS_C_HOLDOUT[2]);
      await brokerPage1.getByTestId("preview-causality-resync-btn").click();
      await expect(brokerPage1.getByTestId("preview-causality-bar")).toHaveAttribute(
        "data-lifecycle",
        "published_clean",
        { timeout: 15_000 }
      );
      await buyerPage.goto(`${effectiveBaseUrl}/dc/${dealC.id}`, { waitUntil: "networkidle" });
      const postPubTextC = await readOrderedPublicPoints(buyerPage, POINTS_C_HOLDOUT);
      expect(postPubTextC).toContain("다온 사옥시설 매각 안내");
    } finally {
      await brokerCtx1.close();
      await buyerCtx.close();
    }
  });
});
