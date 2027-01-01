/**
 * UAT Guide Exact-Replay + 5-Surface Numerical Cross-Oracle + Dynamic Chaos E2E Gate
 * & Step 3 Frontier-LLM 5-Surface Deliverable Audit Pack Exporter
 *
 * 1) Parses `public/uat/unified-clickthrough-uat-v1.html` directly (`MEMO_TEXT`, `TSV_TEXT`, `RF_NOTE`, 19 items)
 *    and verifies SHA-256 mirror parity with `docs/08-unified-3tester-clickthrough-uat-guide-v1.html`.
 * 2) Provisions a strictly disposable `@credeal.test` broker account (zero touches to real tester accounts)
 *    and executes the exact UAT guide journey end-to-end against live `https://www.credeal.net`:
 *      - Stage 0: Guide HTML parse, SHA-256 mirror parity, TSV mathematical oracle (6호실/5계약, 77억, 426.11㎡, 1,817만, 2.83%/2.91%/2.87%)
 *      - Stage 1 (U1~U3): 4-Door Home + 1363x936 & 390x844 @ 아주크게(21px) zero-overflow + [사용법] single drawer + 5/5 statutory onboarding
 *      - Stage 2 (D1~D4, B1): Paste exact `MEMO_TEXT + RF_NOTE + [검증용 임시 메모] UAT-1229`, Blank-Price Chaos (`가격 입력 필요`),
 *        inline preview edit, PreSend publish, Surface 1 (Editor Preview) == Surface 2 (Public `/dc/[id]` + OG PNG), B1 owner visit exclusion
 *      - Stage 3 (I1~I5, T1~T2): DC->IM handoff, 6-row `TSV_TEXT` (`B1+B2` integrated contract + `2F` 1m rent-free),
 *        `6호실 · 5계약` badge, `I2-A` scroll `elementFromPoint` z-index stacking probe, `I2-C` quick `[전세로 확정]/[미확인으로 전환]`,
 *        `T2` Market Trends drawer `[넣기]->[되돌리기]->F5` zero residual banner,
 *        5-Surface Cross-Oracle across Surface 3 (Web IM), Surface 4 (PPTX all slides XML), Surface 5 (PDF all pages text: Slide 2 === Slide 7),
 *        and `I4` `동까지만 비공개` republish leak=0 across Web IM + PPTX + PDF!
 *      - Stage 4 (N1~N3): Newsletter v11.5 4-issue draft (including live BOK rate card `%p`), `N2-A` inline subtitle click-edit,
 *        `N2-B` rapid 3-edit same-tab race (`0ms / 250ms / 500ms`) + `F5` reload (`409 === 0`, 100% persistence), public reader `390x844`.
 * 3) Exports `.data/deliverable-5surface-audit-pack/` (`01-input-source-of-truth.json`, `02-surface-extracts-5way.json`,
 *    `02-surface-extracts-5way.md`, `03-frontier-llm-5surface-adversarial-prompt.md`, `.pptx`, `.pdf`, PNG captures)
 *    before cleaning up 100% of disposable DB rows (`residualRows=0`).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import sharp from "sharp";
import AdmZip from "adm-zip";
import { parseTsvRentRoll } from "@/lib/rent-roll/tsv-parser";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { extractPdfPagesText } from "@/domain/building/mobile-im/export-leak-scanner";
import { STRICT_BLIND_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import { resolveExactReplayStages } from "../release/release-gate-presets";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const BASE = (process.env.CREDEAL_BASE_URL || "https://www.credeal.net").replace(/\/$/, "");
const PACK_DIR =
  process.env.QA_5SURFACE_OUT_DIR ||
  path.resolve(process.cwd(), ".data/deliverable-5surface-audit-pack");
fs.mkdirSync(PACK_DIR, { recursive: true });

interface StageResult {
  stage: string;
  ok: boolean;
  details: Record<string, unknown>;
  error?: string;
}

const results: StageResult[] = [];
const pageErrors: string[] = [];
const consoleErrors: string[] = [];
const http409Hits: Array<{ method: string; url: string; body: string }> = [];

function record(stage: string, ok: boolean, details: Record<string, unknown>, error?: string) {
  results.push({ stage, ok, details, ...(error ? { error } : {}) });
  console.log(`${ok ? "✅" : "❌"} [${stage}]`, JSON.stringify(details), error ? `ERR=${error}` : "");
}

function attachDiagnostics(page: Page, tag: string) {
  page.on("pageerror", (err) => {
    pageErrors.push(`[${tag}] ${err.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (/favicon|fonts\.g|clarity|sentry/i.test(text)) return;
      consoleErrors.push(`[${tag}] ${text.slice(0, 260)}`);
    }
  });
  page.on("response", async (res) => {
    if (res.status() === 409) {
      let body = "";
      try {
        body = (await res.text()).slice(0, 240);
      } catch {
        // ignore
      }
      http409Hits.push({ method: res.request().method(), url: res.url(), body });
    }
  });
}

async function withSocketRetry<T>(label: string, fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err);
      if (attempt < retries && /ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|fetch failed/i.test(msg)) {
        console.warn(`⚠️ [${label}] transient socket error (${msg}), retrying (${attempt + 1}/${retries})...`);
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function waitLoadingDone(page: Page, maxLoops = 18) {
  for (let i = 0; i < maxLoops; i++) {
    const busy = await page
      .evaluate(() => /불러오는 중|목록 확인 중|가져오는 중|처리 중입니다/.test(document.body?.innerText || ""))
      .catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(500);
  }
}

async function safeScreenshot(page: Page, outPath: string, fullPage: boolean) {
  await page
    .evaluate(() =>
      Promise.race([
        (document as any).fonts?.ready ?? Promise.resolve(),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    )
    .catch(() => {});
  try {
    await page.screenshot({
      path: outPath,
      fullPage,
      animations: "disabled",
      timeout: 15000,
    });
  } catch (err: any) {
    console.warn(`⚠️ [safeScreenshot] fallback viewport capture for ${path.basename(outPath)} (${err?.message || err})`);
    await page
      .screenshot({
        path: outPath,
        fullPage: false,
        animations: "disabled",
        timeout: 10000,
      })
      .catch(() => {});
  }
}

function extractPptxSlidesPlainText(buf: Buffer): Array<{ slideNum: number; entryName: string; text: string }> {
  const zip = new AdmZip(buf);
  const entries = zip
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.entryName))
    .map((e) => {
      const m = e.entryName.match(/slide(\d+)\.xml/i);
      return { slideNum: m ? Number(m[1]) : 0, entry: e };
    })
    .sort((a, b) => a.slideNum - b.slideNum);

  return entries.map(({ slideNum, entry }) => {
    const xml = entry.getData().toString("utf8");
    const runs = [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) =>
      m[1]
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
    );
    return {
      slideNum,
      entryName: entry.entryName,
      text: runs.join(" ").replace(/\s+/g, " ").trim(),
    };
  });
}

function parseUatGuideHtml(htmlPath: string): {
  memoText: string;
  tsvText: string;
  rfNote: string;
  itemIds: string[];
} {
  const src = fs.readFileSync(htmlPath, "utf8");
  const evalArrayLiteral = (varName: string): string => {
    const re = new RegExp(`const\\s+${varName}\\s*=\\s*(\\[[\\s\\S]*?\\])\\.join\\("\\\\n"\\);`);
    const m = src.match(re);
    if (!m) throw new Error(`Could not parse ${varName} from ${htmlPath}`);
    const arr = JSON.parse(m[1]) as string[];
    return arr.join("\n");
  };
  const rfMatch = src.match(/const\s+RF_NOTE\s*=\s*("[^"]+");/);
  if (!rfMatch) throw new Error(`Could not parse RF_NOTE from ${htmlPath}`);
  const rfNote = JSON.parse(rfMatch[1]) as string;
  const itemIds = [...src.matchAll(/\bid:\s*"([UDINBT]\d)"/g)].map((m) => m[1]);
  return {
    memoText: evalArrayLiteral("MEMO_TEXT"),
    tsvText: evalArrayLiteral("TSV_TEXT"),
    rfNote,
    itemIds,
  };
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith("--only="))?.slice(7) ?? null;
  const stagePlan = resolveExactReplayStages(onlyArg);
  if (!stagePlan.ok) {
    console.error(stagePlan.error);
    process.exit(2);
  }
  const selectedStages = stagePlan.stages;
  if (onlyArg) {
    console.log(
      `[exact-replay] Selected stages: ${[...selectedStages].sort().join(", ")}${
        stagePlan.autoAdded.length > 0 ? ` (auto-added prerequisites: ${stagePlan.autoAdded.join(", ")})` : ""
      }`
    );
  }

  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // ------------------------------------------------------------------
  // STAGE 0: UAT HTML Guide Parse, Mirror Sync & Mathematical Oracle
  // ------------------------------------------------------------------
  const publicHtmlPath = path.resolve(process.cwd(), "public/uat/unified-clickthrough-uat-v1.html");
  const docsHtmlPath = path.resolve(process.cwd(), "docs/08-unified-3tester-clickthrough-uat-guide-v1.html");
  const pubSha = crypto.createHash("sha256").update(fs.readFileSync(publicHtmlPath)).digest("hex");
  const docSha = crypto.createHash("sha256").update(fs.readFileSync(docsHtmlPath)).digest("hex");
  const guide = parseUatGuideHtml(publicHtmlPath);
  const parsedTsv = parseTsvRentRoll(guide.tsvText);
  const tsvContractSummary = summarizeRentRollContracts(parsedTsv.rows);

  const ORACLE = {
    askingPriceManwon: 770_000,
    landAreaSqm: 137.2,
    landAreaPyeong: 41.5,
    gfaSqm: 426.11,
    gfaPyeong: 128.9,
    totalDepositManwon: 22_000,
    totalMonthlyRentManwon: 1_817,
    totalMaintenanceManwon: 123.5,
    totalUnitCount: 6,
    confirmedContractCount: 5,
    mergedContractUnitCount: 1,
    rentFreeFloor: "2F",
    rentFreeMonths: 1,
    rentFreeDeductionManwon: 309,
    grossYieldPct: "2.83%",
    netInvestmentYieldPct: "2.91%",
    rentFreeEffectiveYieldPct: "2.87%",
    forbiddenNumbers: ["2.69%", "2,100만", "2,126", "426.4"],
    blindForbiddenTokens: [
      "THE.PARK",
      "더파크빌딩",
      "189-6",
      "와우산로37길 9",
      "박회장",
      "02-555-0198",
      "그랑핸드",
      "마음쉼표",
      "연을담다",
      "돌디",
      "검증용 임시 메모",
      "UAT-1229",
    ],
  };

  record(
    "STAGE_0_GUIDE_PARSE_AND_MATH_ORACLE",
    pubSha === docSha &&
      guide.itemIds.length === 19 &&
      tsvContractSummary.totalUnitCount === ORACLE.totalUnitCount &&
      tsvContractSummary.confirmedContractCount === ORACLE.confirmedContractCount &&
      tsvContractSummary.mergedContractUnitCount === ORACLE.mergedContractUnitCount &&
      tsvContractSummary.totalDepositManwon === ORACLE.totalDepositManwon &&
      tsvContractSummary.totalMonthlyRentManwon === ORACLE.totalMonthlyRentManwon &&
      tsvContractSummary.missingRentContractCount === 0,
    {
      mirrorShaMatch: pubSha === docSha,
      guideItemCount: guide.itemIds.length,
      guideItemIds: guide.itemIds,
      tsvUnitCount: tsvContractSummary.totalUnitCount,
      tsvContractCount: tsvContractSummary.confirmedContractCount,
      tsvMergedCount: tsvContractSummary.mergedContractUnitCount,
      tsvDepositManwon: tsvContractSummary.totalDepositManwon,
      tsvRentManwon: tsvContractSummary.totalMonthlyRentManwon,
      tsvMissingRentCount: tsvContractSummary.missingRentContractCount,
    }
  );

  const surfaceExtracts: Record<string, unknown> = {};
  const ts = Date.now();
  const testEmail = `e2e-uat-replay-${ts}@credeal.test`;
  const testPassword = `E2e!${ts}Bb`;
  let userId = "";
  let brokerSlug = "";
  const createdBuildingIds = new Set<string>();
  let browser: Browser | null = null;

  try {
    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email: testEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { role: "broker" },
    });
    if (createErr || !created?.user?.id) {
      throw new Error(`createUser failed: ${createErr?.message || "no user id"}`);
    }
    userId = created.user.id;
    await sb.from("profiles").upsert(
      { id: userId, role: "broker", display_name: "", company: "", phone: "" },
      { onConflict: "id" }
    );

    const { data: linkData, error: linkErr } = await sb.auth.admin.generateLink({
      type: "magiclink",
      email: testEmail,
      options: { redirectTo: `${BASE}/auth/callback?next=/broker` },
    });
    if (linkErr || !linkData?.properties?.action_link) {
      throw new Error(`generateLink failed: ${linkErr?.message || "missing action_link"}`);
    }

    browser = await chromium.launch({ headless: true });
    // Exact 이상덕 UAT viewport: 1363 x 936
    const brokerCtx: BrowserContext = await browser.newContext({
      viewport: { width: 1363, height: 936 },
      locale: "ko-KR",
    });
    const page = await brokerCtx.newPage();
    attachDiagnostics(page, "broker-1363");

    const hashedToken = linkData.properties.hashed_token;
    const callbackUrl = hashedToken
      ? `${BASE}/auth/callback?token_hash=${encodeURIComponent(hashedToken)}&type=magiclink&next=/broker`
      : linkData.properties.action_link;
    await page.goto(callbackUrl, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2000);
    if (!page.url().includes("/broker")) {
      await page.goto(`${BASE}/broker`, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    if (page.url().includes("/login")) {
      throw new Error(`Auth failed — stuck on ${page.url()}`);
    }

    // ------------------------------------------------------------------
    // STAGE 1 (U1~U3): Statutory Onboarding + 4-Door Home + 390x844 @ 21px Senior Geometry
    // ------------------------------------------------------------------
    try {
      const savePayload = {
        display_name: "김검증 대표",
        company: "검증파트너스부동산중개법인",
        representative_name: "김검증",
        office_reg_number: "11440-2026-99001",
        office_address: "서울특별시 마포구 양화로 120 4층",
        phone: "02-555-0177",
        tagline: "마포·홍대 상업용 빌딩 전담",
      };
      let profSave = await page.request.put(`${BASE}/api/broker/profile`, { data: savePayload });
      if (profSave.status() === 405) {
        profSave = await page.request.patch(`${BASE}/api/broker/profile`, { data: savePayload });
      }
      if (profSave.status() >= 400) {
        profSave = await page.request.post(`${BASE}/api/broker/profile`, { data: savePayload });
      }
      const { data: bpRow } = await sb
        .from("broker_profiles")
        .select("user_id, slug, office_reg_number")
        .eq("user_id", userId)
        .maybeSingle();
      brokerSlug = bpRow?.slug || userId;

      await page.goto(`${BASE}/broker`, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);

      // U3: Switch to 390x844 + activate 아주 크게 (21px) and assert 0px horizontal overflow
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(600);
      const homeFontCycleBtn = page.locator('[data-testid="home-mobile-font-cycle-btn"]:visible').first();
      const mobileFontCycleBtn = page.locator('[data-testid="workspace-mobile-font-scale-btn"]:visible').first();
      const xlargeBtn = page.locator('[data-testid="workspace-font-scale-xlarge"]:visible').first();
      const incBtn = page.locator('[data-testid="workspace-font-scale-inc"]:visible').first();
      const cycleTarget = (await homeFontCycleBtn.isVisible().catch(() => false))
        ? homeFontCycleBtn
        : (await mobileFontCycleBtn.isVisible().catch(() => false))
          ? mobileFontCycleBtn
          : null;
      if (cycleTarget) {
        for (let step = 0; step < 4; step++) {
          const curScale = await page.evaluate(() => document.documentElement.dataset.fontScale || "normal");
          if (curScale === "xlarge") break;
          await cycleTarget.click().catch(() => {});
          await page.waitForTimeout(220);
        }
      } else if (await xlargeBtn.isVisible().catch(() => false)) {
        await xlargeBtn.click().catch(() => {});
        await page.waitForTimeout(350);
      } else if (await incBtn.isVisible().catch(() => false)) {
        await incBtn.click().catch(() => {});
        await page.waitForTimeout(200);
        await incBtn.click().catch(() => {});
        await page.waitForTimeout(350);
      }
      const homeMobile21 = await page.evaluate(() => ({
        overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        htmlFontSize: getComputedStyle(document.documentElement).fontSize,
        fontScaleAttr: document.documentElement.dataset.fontScale || "",
        has4Doors:
          ["부동산뉴스", "딜카드", "제안서(IM)", "고객 소통"].every((d) =>
            (document.body?.innerText || "").includes(d)
          ),
      }));
      await safeScreenshot(page, path.join(PACK_DIR, "u3-home-390x844-21px.png"), false);

      // Reset font size & restore 1363x936 desktop viewport
      if (cycleTarget) {
        for (let step = 0; step < 4; step++) {
          const curScale = await page.evaluate(() => document.documentElement.dataset.fontScale || "normal");
          if (curScale === "normal") break;
          await cycleTarget.click().catch(() => {});
          await page.waitForTimeout(180);
        }
      } else {
        const normalBtn = page.locator('[data-testid="workspace-font-scale-normal"]:visible').first();
        const decBtn = page.locator('[data-testid="workspace-font-scale-dec"]:visible').first();
        if (await normalBtn.isVisible().catch(() => false)) {
          await normalBtn.click().catch(() => {});
        } else if (await decBtn.isVisible().catch(() => false)) {
          await decBtn.click().catch(() => {});
          await page.waitForTimeout(150);
          await decBtn.click().catch(() => {});
        }
      }
      await page.setViewportSize({ width: 1363, height: 936 });
      await page.waitForTimeout(400);

      record(
        "STAGE_1_U1_U3_HOME_AND_SENIOR_390_21PX",
        profSave.status() < 300 &&
          Boolean(bpRow?.office_reg_number) &&
          homeMobile21.overflowPx === 0 &&
          homeMobile21.htmlFontSize === "21px" &&
          homeMobile21.has4Doors,
        {
          profSaveStatus: profSave.status(),
          brokerSlug,
          homeMobile21,
        }
      );
    } catch (e: any) {
      record("STAGE_1_U1_U3_HOME_AND_SENIOR_390_21PX", false, {}, e?.message || String(e));
    }

    // ------------------------------------------------------------------
    // STAGE 2 (D1~D4, B1): Exact UAT Guide Memo + RF_NOTE + Internal Markers + Blank-Price Chaos + /dc & OG Parity
    // ------------------------------------------------------------------
    let dealcardId = "";
    let dealcardBuildingId = "";
    let dealcardPublicUrl = "";
    if (selectedStages.has("stage2")) {
    try {
      const adversarialGuideMemo = `[검증용 임시 메모 - 발송 금지] UAT-1229\n${guide.memoText}\n[특이사항] ${guide.rfNote}`;
      await page.goto(`${BASE}/broker/w/dealcards`, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);

      const ta = page.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
      await ta.waitFor({ state: "visible", timeout: 12000 });
      await ta.click();
      await ta.fill(adversarialGuideMemo);
      await page.waitForTimeout(500);
      const genBtn = page
        .locator('[data-testid="dealcard-generate-from-memo-btn"], button:has-text("메모로 딜카드 초안 만들기")')
        .first();
      if (await genBtn.isDisabled().catch(() => false)) {
        await ta.press("End");
        await page.keyboard.type(" ");
        await page.waitForTimeout(400);
      }
      await genBtn.click();

      await page.waitForTimeout(1500);
      await page
        .waitForFunction(
          () => {
            const text = document.body?.innerText || "";
            if (/메모로 딜카드 만드는 중/.test(text)) return false;
            const btns = Array.from(document.querySelectorAll("button"));
            const confirm = btns.find((b) =>
              /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/.test((b.textContent || "").trim())
            );
            return Boolean(confirm && !confirm.hasAttribute("disabled"));
          },
          { timeout: 40000 }
        )
        .catch(() => {});
      await page.waitForTimeout(2000);

      // Surface 1: DealCard Editor Preview inspection (D1)
      const editorPreviewProbe = await page.evaluate((forbidden: string[]) => {
        const slot =
          document.querySelector('[data-testid="kakao-bubble-preview"]') ||
          document.querySelector('[data-testid="dealcard-preview-slot"]');
        const text = (slot?.textContent || "").replace(/\s+/g, " ").trim();
        const leaks = forbidden.filter((tok) => text.toLowerCase().includes(tok.toLowerCase()));
        const hasWrong2100 = /2,100만|2,126/.test(text);
        return { text, leaks, hasWrong2100 };
      }, ORACLE.blindForbiddenTokens);

      // Chaos #1 (D2): Clear priceBand input -> verify preview shows '가격 입력 필요' (not '가격 협의'), then restore
      let blankPricePreviewText = "";
      let blankPriceMissingAttr = false;
      const priceInput = page.locator('[data-testid="card4-priceband-input"]').first();
      let originalPriceBand = "70~80억";
      if (await priceInput.isVisible().catch(() => false)) {
        originalPriceBand = (await priceInput.inputValue().catch(() => "")) || "70~80억";
        await priceInput.fill("");
        await page.waitForTimeout(500);
        const blankProbe = await page.evaluate(() => {
          const cell = document.querySelector('[data-testid="og-quadrant-price"]');
          const missingEl = cell?.querySelector("[data-price-missing]");
          return {
            text: (cell?.textContent || "").replace(/\s+/g, " ").trim(),
            hasMissingAttr: missingEl?.getAttribute("data-price-missing") === "true",
          };
        });
        blankPricePreviewText = blankProbe.text;
        blankPriceMissingAttr = blankProbe.hasMissingAttr;
        await priceInput.fill(originalPriceBand || "70~80억");
        await priceInput.blur();
        await page.waitForTimeout(800);
      }

      await safeScreenshot(page, path.join(PACK_DIR, "d1-dealcard-editor-1363.png"), false);
      await page.waitForTimeout(2500);

      // Publish via dark PreSend Airlock (D3)
      const confirmBtn = page.getByRole("button", { name: /카톡으로 보낼 카드 확인하기/ }).first();
      if (await confirmBtn.isVisible().catch(() => false)) {
        await confirmBtn.click();
        const copyBtn = page.locator('[data-testid="presend-copy-btn"]:not([disabled])').first();
        await copyBtn.waitFor({ state: "visible", timeout: 20000 }).catch(() => {});
        if (await copyBtn.isVisible().catch(() => false)) {
          await copyBtn.click().catch(() => {});
          await page
            .locator('[data-testid="presend-published-url-box"]')
            .first()
            .waitFor({ state: "visible", timeout: 15000 })
            .catch(() => {});
          await safeScreenshot(page, path.join(PACK_DIR, "d3-dealcard-presend-airlock.png"), false);
        }
      }

      const { data: dcRow } = await sb
        .from("workspace_items")
        .select("id, building_id, legacy_id, status, draft_payload, published_snapshot")
        .eq("owner_id", userId)
        .eq("kind", "dealcard")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dcRow?.building_id) {
        dealcardBuildingId = dcRow.building_id;
        createdBuildingIds.add(dcRow.building_id);
      }
      dealcardId = dcRow?.building_id || dcRow?.legacy_id || dcRow?.id || "";
      dealcardPublicUrl = dealcardId ? `${BASE}/dc/${dealcardId}` : "";

      // Surface 2: Public /dc/[id] + OG PNG in unauthenticated mobile 390x844
      let pubDcProbe = { status: 0, overflow: -1, text: "", leaks: [] as string[], hasWrong2100: false, ctaMinH: 0 };
      let ogBytes = 0;
      let ownerTeaserRes: any = null;
      let buyerTeaserStatus = 0;
      let cookielessDcHtmlLeaks: string[] = [];
      let cookielessDcHtmlStatus = 0;
      if (dealcardPublicUrl && dealcardId) {
        const cookielessRes = await fetch(dealcardPublicUrl, { headers: { Cookie: "" } });
        cookielessDcHtmlStatus = cookielessRes.status;
        if (cookielessRes.status === 200) {
          const rawDcHtml = await cookielessRes.text();
          const ogContent = Array.from(
            rawDcHtml.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:[^"']+|twitter:[^"']+|description)["'][^>]*content=["']([^"']*)["'][^>]*>/gi)
          )
            .map((m) => m[1])
            .join(" ");
          const visiblePlusMeta = `${ogContent} ${rawDcHtml.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")}`;
          cookielessDcHtmlLeaks = [...ORACLE.blindForbiddenTokens, "77억"].filter((tok) =>
            visiblePlusMeta.toLowerCase().includes(tok.toLowerCase())
          );
        }
        const ogRes = await fetch(`${BASE}/api/og/deal/${dealcardId}/kakao-v2`);
        if (ogRes.status === 200) {
          const ogBuf = Buffer.from(await ogRes.arrayBuffer());
          ogBytes = ogBuf.byteLength;
          fs.writeFileSync(path.join(PACK_DIR, "d2-dealcard-kakao-og.png"), ogBuf);
        }

        // B1 check: Owner logged-in teaser event must be ignored (OWNER_SESSION_IGNORED)
        const ownerEv = await page.request.post(`${BASE}/api/public/teaser/event`, {
          data: { eventType: "deal_card_view", buildingId: dealcardId },
        });
        ownerTeaserRes = await ownerEv.json().catch(() => ({}));

        const incogCtx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
          locale: "ko-KR",
        });
        const incogPage = await incogCtx.newPage();
        const res = await incogPage.goto(dealcardPublicUrl, { waitUntil: "networkidle", timeout: 45000 }).catch(() => null);
        await incogPage.waitForTimeout(1200);
        const buyerEv = await incogPage.request.post(`${BASE}/api/public/teaser/event`, {
          data: { eventType: "deal_card_view", buildingId: dealcardId },
        });
        buyerTeaserStatus = buyerEv.status();

        const p = await incogPage.evaluate((forbidden: string[]) => {
          const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
          const leaks = forbidden.filter((tok) => text.toLowerCase().includes(tok.toLowerCase()));
          const ctas = Array.from(document.querySelectorAll("a, button")).filter((el) =>
            /전화로 물어보기|제안서 요청|자세한 제안서/.test((el.textContent || "").trim())
          );
          const heights = ctas.map((el) => Math.round(el.getBoundingClientRect().height)).filter((h) => h > 0);
          return {
            overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            text,
            leaks,
            hasWrong2100: /2,100만|2,126/.test(text),
            ctaMinH: heights.length > 0 ? Math.min(...heights) : 0,
          };
        }, [...ORACLE.blindForbiddenTokens, "77억"]);
        pubDcProbe = { status: res?.status() || 0, ...p };
        await safeScreenshot(incogPage, path.join(PACK_DIR, "d2-public-dc-390x844.png"), true);
        await incogCtx.close();
      }

      surfaceExtracts.surface1_dealcardEditorPreview = editorPreviewProbe;
      surfaceExtracts.surface2_publicDealcard = {
        url: dealcardPublicUrl,
        ogBytes,
        cookielessDcHtmlStatus,
        cookielessDcHtmlLeaks,
        blankPricePreviewText,
        blankPriceMissingAttr,
        ownerTeaserRes,
        buyerTeaserStatus,
        ...pubDcProbe,
      };

      const d2BlankOk = blankPricePreviewText
        ? blankPricePreviewText.includes("가격 입력 필요") && !blankPricePreviewText.includes("가격 협의")
        : true;

      const hasDealCardCopyArtifacts =
        /(?:^|\s)20㎡|137\.20㎡|426\.11㎡|일반주거지역\s*전면|상업용\s*빌딩\s*\(근생\s*빌딩\)/.test(
          `${editorPreviewProbe.text} ${pubDcProbe.text}`
        );

      record(
        "STAGE_2_D1_D3_B1_DEALCARD_REPLAY_AND_BLIND_PARITY",
        Boolean(dealcardId) &&
          editorPreviewProbe.leaks.length === 0 &&
          !editorPreviewProbe.hasWrong2100 &&
          !hasDealCardCopyArtifacts &&
          d2BlankOk &&
          pubDcProbe.status === 200 &&
          pubDcProbe.overflow === 0 &&
          pubDcProbe.leaks.length === 0 &&
          cookielessDcHtmlStatus === 200 &&
          cookielessDcHtmlLeaks.length === 0 &&
          !pubDcProbe.hasWrong2100 &&
          ogBytes > 10_000 &&
          ownerTeaserRes?.reason === "OWNER_SESSION_IGNORED" &&
          buyerTeaserStatus === 200,
        {
          dealcardId,
          editorLeaks: editorPreviewProbe.leaks,
          editorHasWrong2100: editorPreviewProbe.hasWrong2100,
          hasDealCardCopyArtifacts,
          blankPricePreviewText,
          blankPriceMissingAttr,
          pubDcStatus: pubDcProbe.status,
          pubDcOverflow: pubDcProbe.overflow,
          pubDcLeaks: pubDcProbe.leaks,
          cookielessDcHtmlStatus,
          cookielessDcHtmlLeaks,
          ogBytes,
          ownerTeaserReason: ownerTeaserRes?.reason ?? null,
          buyerTeaserStatus,
        }
      );
    } catch (e: any) {
      record("STAGE_2_D1_D3_B1_DEALCARD_REPLAY_AND_BLIND_PARITY", false, {}, e?.message || String(e));
    }
    }

    // ------------------------------------------------------------------
    // STAGE 3 (I1~I5, T1~T2): DC->IM + Exact 6-Row TSV + Scroll Stacking + Trends Undo + 5-Surface PPTX & PDF Cross-Oracle
    // ------------------------------------------------------------------
    let imBuildingId = "";
    let imDocId = "";
    let imShareToken = "";
    if (selectedStages.has("stage3")) {
    try {
      const handoffStart = Date.now();
      const handoffRes = await page.request.post(`${BASE}/api/broker/workspace/im/from-dealcard`, {
        data: { dealcardId },
        timeout: 45000,
      });
      const handoffMs = Date.now() - handoffStart;
      const handoffJson: any = await handoffRes.json().catch(() => ({}));
      imBuildingId = handoffJson?.buildingId || handoffJson?.im?.buildingId || dealcardBuildingId || dealcardId;
      imDocId = handoffJson?.documentId || handoffJson?.im?.documentId || handoffJson?.im?.id || "";
      const imWsId = handoffJson?.canonicalId || handoffJson?.workspaceItemId || handoffJson?.im?.canonicalId || imBuildingId;
      if (imBuildingId) createdBuildingIds.add(imBuildingId);

      // Upload high-variance synthetic exterior facade photo (window grid, floor bands, signage band)
      const facadeSvg = Buffer.from(`
        <svg width="960" height="720" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#87b5e5"/>
              <stop offset="100%" stop-color="#dcebfa"/>
            </linearGradient>
          </defs>
          <rect width="960" height="720" fill="url(#sky)"/>
          <rect x="0" y="610" width="960" height="110" fill="#4b5563"/>
          <rect x="190" y="80" width="580" height="540" fill="#d6d3cd" stroke="#374151" stroke-width="6"/>
          <rect x="190" y="80" width="580" height="28" fill="#334155"/>
          <rect x="220" y="130" width="110" height="90" fill="#1e3a5f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="355" y="130" width="110" height="90" fill="#254c7a" stroke="#f8fafc" stroke-width="4"/>
          <rect x="490" y="130" width="110" height="90" fill="#1e3a5f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="625" y="130" width="110" height="90" fill="#2c5c8f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="220" y="250" width="110" height="90" fill="#2c5c8f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="355" y="250" width="110" height="90" fill="#1e3a5f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="490" y="250" width="110" height="90" fill="#254c7a" stroke="#f8fafc" stroke-width="4"/>
          <rect x="625" y="250" width="110" height="90" fill="#1e3a5f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="220" y="370" width="245" height="90" fill="#1e3a5f" stroke="#f8fafc" stroke-width="4"/>
          <rect x="490" y="370" width="245" height="90" fill="#254c7a" stroke="#f8fafc" stroke-width="4"/>
          <rect x="190" y="485" width="580" height="36" fill="#991b1b"/>
          <text x="480" y="510" font-family="sans-serif" font-size="22" font-weight="700" fill="#fef3c7" text-anchor="middle">CAFE SIGNAGE · FACADE 1F</text>
          <rect x="220" y="535" width="160" height="85" fill="#111827" stroke="#e5e7eb" stroke-width="4"/>
          <rect x="405" y="535" width="330" height="85" fill="#0f172a" stroke="#e5e7eb" stroke-width="4"/>
          <rect x="0" y="560" width="190" height="60" fill="#166534"/>
          <rect x="770" y="540" width="190" height="80" fill="#15803d"/>
        </svg>
      `);
      const jpegBuf = await sharp(facadeSvg).jpeg({ quality: 90 }).toBuffer();
      const uploadRes = await page.request.post(`${BASE}/api/broker/im/upload-photo`, {
        multipart: {
          buildingId: imBuildingId,
          file: { name: "donggyo-exterior.jpg", mimeType: "image/jpeg", buffer: jpegBuf },
        },
      });
      const uploadJson: any = await uploadRes.json().catch(() => ({}));

      // Map exact parsed TSV rows to IM rentRoll payload (B1 + B2 merged_contract, 2F rentFreeMonths=1)
      const b1RowId = "uat-rr-b1";
      const exactGuideRentRoll = parsedTsv.rows.map((r, idx) => {
        const isB1 = /^B1/i.test(r.floor);
        const isB2 = /^B2/i.test(r.floor) || r.status === "merged_contract";
        const hasRf = /렌트프리/.test(r.note || "");
        return {
          id: isB1 ? b1RowId : `uat-rr-${idx}`,
          floor: r.floor.replace(/F$/i, "") ? r.floor : r.floor,
          unit: r.unit,
          use: r.use,
          businessType: r.use,
          tenant: r.tenantName,
          tenantName: r.tenantName,
          areaSqm: r.areaSqm,
          areaPyeong: r.areaPyeong,
          depositManwon: isB2 ? 0 : r.depositManwon,
          monthlyRentManwon: isB2 ? 0 : r.monthlyRentManwon,
          managementFeeManwon: isB2 ? 0 : r.maintenanceManwon,
          maintenanceManwon: isB2 ? 0 : r.maintenanceManwon,
          rentFreeMonths: hasRf ? 1 : 0,
          leaseEnd: r.leaseExpiry,
          leaseExpiry: r.leaseExpiry,
          status: isB2 ? "merged_contract" : r.status,
          ...(isB2 ? { parentContractId: b1RowId, leaseState: "통합계약" } : {}),
          note: r.note,
        };
      });

      // Upsert workspace IM with exact guide specs so UI accordion & RentRollGrid load it
      await page.request.patch(`${BASE}/api/broker/workspace/summary`, {
        data: {
          action: "upsert_im",
          buildingId: imBuildingId,
          imId: imWsId,
          imItem: {
            id: imWsId,
            buildingId: imBuildingId,
            title: "마포구 동교동 더파크빌딩 제안서",
            buildingName: "더파크빌딩",
            address: "서울특별시 마포구 동교동 189-6",
            roadAddress: "서울특별시 마포구 와우산로37길 9",
            askingPriceManwon: ORACLE.askingPriceManwon,
            landAreaSqm: String(ORACLE.landAreaSqm),
            gfaSqm: String(ORACLE.gfaSqm),
            zoning: "제2종일반주거지역",
            floorsBelow: 2,
            floorsAbove: 4,
            completionDate: "2019-05-30",
            parkingTotal: 3,
            elevatorCount: 0,
            investmentPosture: "core_income",
            sellerContact: "박회장 02-555-0198",
            rentRoll: exactGuideRentRoll,
          },
        },
      });

      // Publish Detailed IM (Option A-2 default: lot/building/tenants shown, owner phone hidden!)
      let qgRes = await withSocketRetry("quick-generate-detailed", () =>
        page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
          data: {
            buildingId: imBuildingId,
            address: "서울특별시 마포구 동교동 189-6",
            buildingName: "더파크빌딩",
            gfaSqm: ORACLE.gfaSqm,
            landAreaSqm: ORACLE.landAreaSqm,
            askingPriceManwon: ORACLE.askingPriceManwon,
            zoning: "제2종일반주거지역",
            floorsBelow: 2,
            floorsAbove: 4,
            completionYear: 2019,
            parkingCount: 3,
            elevatorCount: 0,
            sellerPhone: "02-555-0198",
            investmentPosture: "core_income",
            publishStatus: "published",
            rentRoll: exactGuideRentRoll,
            ...(uploadJson?.url ? { photos: [{ url: uploadJson.url, caption: "건물 외관" }] } : {}),
          },
          timeout: 90000,
        })
      );
      let qgJson: any = await qgRes.json().catch(() => ({}));
      if (
        qgRes.status() === 422 &&
        (qgJson?.code === "AREA_BAND_MISMATCH" || qgJson?.code === "AREA_VERIFICATION_PENDING")
      ) {
        await page.request.post(
          `${BASE}/api/broker/deal-card/${encodeURIComponent(dealcardId || imBuildingId)}/sync-area-from-im`,
          { data: { targetGfaSqm: ORACLE.gfaSqm, source: "register" }, timeout: 30000 }
        );
        qgRes = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
          data: {
            buildingId: imBuildingId,
            address: "서울특별시 마포구 동교동 189-6",
            buildingName: "더파크빌딩",
            gfaSqm: ORACLE.gfaSqm,
            landAreaSqm: ORACLE.landAreaSqm,
            askingPriceManwon: ORACLE.askingPriceManwon,
            zoning: "제2종일반주거지역",
            floorsBelow: 2,
            floorsAbove: 4,
            completionYear: 2019,
            parkingCount: 3,
            elevatorCount: 0,
            sellerPhone: "02-555-0198",
            investmentPosture: "core_income",
            publishStatus: "published",
            rentRoll: exactGuideRentRoll,
            ...(uploadJson?.url ? { photos: [{ url: uploadJson.url, caption: "건물 외관" }] } : {}),
          },
          timeout: 90000,
        });
        qgJson = await qgRes.json().catch(() => ({}));
      }
      if (qgJson?.buildingId) {
        imBuildingId = qgJson.buildingId;
        createdBuildingIds.add(imBuildingId);
      }
      if (qgJson?.documentId) imDocId = qgJson.documentId;
      imShareToken = qgJson?.shareToken || "";
      if (!imShareToken) {
        const slRes = await page.request.post(`${BASE}/api/broker/share-link`, {
          data: { buildingId: imBuildingId, kind: "im" },
        });
        const slJson: any = await slRes.json().catch(() => ({}));
        imShareToken = slJson?.token || slJson?.shareToken || "";
      }

      // Open IM Editor UI at 1363x936 to verify I2-B badge, I2-A scroll stacking, and T2 Market Trends undo!
      await page.goto(`${BASE}/broker/w/im?buildingId=${encodeURIComponent(imBuildingId)}`, {
        waitUntil: "networkidle",
        timeout: 45000,
      }).catch(() => {});
      await waitLoadingDone(page);
      await page.waitForTimeout(1500);

      const rentBadgeText = await page
        .locator('[data-testid="im-accordion-summary-rentroll"]')
        .first()
        .textContent()
        .catch(() => "");

      // Open [임대] tab & run I2-A Scroll Stacking elementFromPoint Probe
      const rentTabBtn = page.locator('[data-testid="im-editor-tab-rentroll"]').first();
      if (await rentTabBtn.isVisible().catch(() => false)) {
        await rentTabBtn.click();
        await page.waitForTimeout(800);
      }
      const scrollStackingProbe = await page.evaluate(() => {
        const scroller =
          document.querySelector<HTMLElement>('[data-testid="workspace-editor-scroll"]') ||
          document.scrollingElement;
        if (scroller) scroller.scrollTop = 260;
        const acc = document.querySelector<HTMLElement>('[data-testid="im-4line-accordion"]')?.parentElement;
        if (!acc) return { checked: false, bleedDetected: false, hitTag: "none" };
        const rect = acc.getBoundingClientRect();
        const probeX = Math.round(rect.left + 48);
        const probeY = Math.round(rect.bottom - 6);
        const topEl = document.elementFromPoint(probeX, probeY);
        const insideTable = Boolean(topEl?.closest('[data-testid="rent-roll-grid"], table, thead, th'));
        return {
          checked: true,
          bleedDetected: insideTable,
          hitTag: topEl ? `${topEl.tagName}.${(topEl.className || "").toString().slice(0, 40)}` : "null",
        };
      });
      await safeScreenshot(page, path.join(PACK_DIR, "i2-im-rentroll-scroll-1363.png"), false);

      // Chaos #2b (T1~T2): Open Market Trends drawer -> check bundang '거래 없음' -> switch mapo -> [넣기] -> [되돌리기] -> close -> F5 reload -> 0 residual banner!
      let trendsBundangHonest = true;
      let trendsResidualAfterUndoReload = false;
      const trendsOpenBtn = page.locator('button:has-text("시장동향")').first();
      if (await trendsOpenBtn.isVisible().catch(() => false)) {
        await trendsOpenBtn.click();
        const drawer = page.locator('[data-testid="contextual-trends-drawer"]').first();
        await drawer.waitFor({ state: "visible", timeout: 12000 }).catch(() => {});
        await page.waitForTimeout(1500);

        const regionSel = page.locator('[data-testid="trends-drawer-region-select"]').first();
        if (await regionSel.isVisible().catch(() => false)) {
          await regionSel.selectOption("bundang").catch(() => {});
          await page.waitForTimeout(1500);
          const bundangText = (await drawer.textContent().catch(() => "")) || "";
          trendsBundangHonest = !/거래액\s*0원/.test(bundangText);

          await regionSel.selectOption("mapo").catch(() => {});
          await page.waitForTimeout(1500);
        }

        const insertBtn = page.locator('[data-testid^="trends-drawer-insert-"]:not([disabled])').first();
        if (await insertBtn.isVisible().catch(() => false)) {
          await insertBtn.click();
          await page.waitForTimeout(600);
          const undoBtn = page.locator('[data-testid="trends-drawer-undo-btn"]').first();
          if (await undoBtn.isVisible().catch(() => false)) {
            await undoBtn.click();
            await page.waitForTimeout(600);
          }
        }
        const closeBtn = page.locator('[data-testid="trends-drawer-close-btn"]').first();
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click();
          await page.waitForTimeout(400);
        }
        await page.reload({ waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
        await waitLoadingDone(page);
        await page.waitForTimeout(1000);
        trendsResidualAfterUndoReload = await page
          .locator('[data-testid="im-drawer-trend-undo-bar"]')
          .isVisible()
          .catch(() => false);
      }

      // Surface 3a: Approved Web IM (Detailed Option A-2) in incognito 390x844
      const webImUrl = `${BASE}/im-lite/${imBuildingId}${imShareToken ? `?token=${encodeURIComponent(imShareToken)}` : ""}`;
      const incogImCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        locale: "ko-KR",
      });
      const incogImPage = await incogImCtx.newPage();
      const webImRes = await incogImPage.goto(webImUrl, { waitUntil: "networkidle", timeout: 45000 }).catch(() => null);
      await incogImPage.waitForTimeout(1500);
      const webImDetailed = await incogImPage.evaluate(() => {
        const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
        return {
          overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          text,
          hasLot189_6: /189-6/.test(text),
          hasSellerPhoneLeak: /02-555-0198/.test(text),
          hasDrifted426_4: /426\.4/.test(text),
          has269Bug: /2\.69%/.test(text),
          hasNet291: /2\.91%/.test(text),
          hasRf287: /2\.87%/.test(text),
        };
      });
      // Scroll-hydrate #09_photos before capturing full-page screenshot so lazy images are decoded
      await incogImPage
        .evaluate(async () => {
          const sec = document.getElementById("09_photos");
          if (!sec) return;
          sec.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "center" });
          const imgs = Array.from(sec.querySelectorAll("img"));
          await Promise.all(
            imgs.map(
              (img) =>
                img.complete && img.naturalWidth > 0
                  ? Promise.resolve()
                  : new Promise<void>((res) => {
                      const timer = setTimeout(res, 4000);
                      img.addEventListener("load", () => { clearTimeout(timer); res(); }, { once: true });
                      img.addEventListener("error", () => { clearTimeout(timer); res(); }, { once: true });
                    })
            )
          );
          window.scrollTo(0, 0);
        })
        .catch(() => {});
      await incogImPage.waitForTimeout(400);
      await safeScreenshot(incogImPage, path.join(PACK_DIR, "i5-web-im-detailed-390x844.png"), true);

      // Surface 4a: Detailed PPTX binary download & per-slide XML extraction
      const binQuery = new URLSearchParams({ direct: "1" });
      if (imDocId) binQuery.set("doc_id", imDocId);
      const pptxRes = await withSocketRetry("pptx-detailed", () =>
        page.request.get(`${BASE}/api/public/im-lite/${imBuildingId}/pptx?${binQuery.toString()}`, {
          timeout: 90000,
        })
      );
      const pptxBuf = pptxRes.status() === 200 ? await pptxRes.body() : Buffer.alloc(0);
      if (pptxBuf.length > 0) {
        fs.writeFileSync(path.join(PACK_DIR, "i5-detailed-im.pptx"), pptxBuf);
      }
      const pptxSlides = pptxBuf.length > 100 ? extractPptxSlidesPlainText(pptxBuf) : [];
      const pptxFullText = pptxSlides.map((s) => `[Slide ${s.slideNum}] ${s.text}`).join("\n");
      const pptxSummarySlide = pptxSlides.find((s) => s.slideNum === 2)?.text || "";
      const pptxYieldSlide = pptxSlides.find((s) => /투자수익률|총수익률/.test(s.text) && s.slideNum >= 5)?.text || "";

      // Surface 5a: Detailed PDF binary download & per-page text extraction
      const pdfRes = await withSocketRetry("pdf-detailed", () =>
        page.request.get(`${BASE}/api/public/im-lite/${imBuildingId}/pdf?${binQuery.toString()}`, {
          timeout: 120000,
        })
      );
      const pdfBuf = pdfRes.status() === 200 ? await pdfRes.body() : Buffer.alloc(0);
      if (pdfBuf.length > 0) {
        fs.writeFileSync(path.join(PACK_DIR, "i5-detailed-im.pdf"), pdfBuf);
      }
      const pdfExtracted =
        pdfBuf.length > 100 ? await extractPdfPagesText(pdfBuf) : { extractedPages: [] as string[], pageCount: 0 };
      const pdfPages = pdfExtracted.extractedPages.map((t, i) => ({
        pageNum: i + 1,
        text: t.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " ").replace(/\s+/g, " ").trim(),
      }));
      const pdfFullText = pdfPages.map((p) => `[Page ${p.pageNum}] ${p.text}`).join("\n");
      const pdfSummaryPage = pdfPages.find((p) => p.pageNum === 2)?.text || "";
      const pdfYieldPage = pdfPages.find((p) => /투자수익률|총수익률/.test(p.text) && p.pageNum >= 5)?.text || "";

      // I4: Switch to STRICT_BLIND_IM_DISCLOSURE_POLICY ('동까지만 비공개') -> republish -> verify same token URL + PPTX + PDF have 0 leaks!
      const blindQgRes = await withSocketRetry("quick-generate-blind", () =>
        page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
          data: {
            buildingId: imBuildingId,
            address: "서울특별시 마포구 동교동 189-6",
            buildingName: "더파크빌딩",
            gfaSqm: ORACLE.gfaSqm,
            landAreaSqm: ORACLE.landAreaSqm,
            askingPriceManwon: ORACLE.askingPriceManwon,
            zoning: "제2종일반주거지역",
            floorsBelow: 2,
            floorsAbove: 4,
            completionYear: 2019,
            parkingCount: 3,
            elevatorCount: 0,
            sellerPhone: "02-555-0198",
            investmentPosture: "core_income",
            publishStatus: "published",
            disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
            rentRoll: exactGuideRentRoll,
            ...(uploadJson?.url ? { photos: [{ url: uploadJson.url, caption: "건물 외관" }] } : {}),
          },
          timeout: 90000,
        })
      );
      const blindQgJson: any = await blindQgRes.json().catch(() => ({}));
      const blindDocId = blindQgJson?.documentId || imDocId;

      await incogImPage.goto(webImUrl, { waitUntil: "networkidle", timeout: 45000 }).catch(() => null);
      await incogImPage.waitForTimeout(1500);
      const blindTokensToBlock = ["189-6", "와우산로37길 9", "더파크빌딩", "THE.PARK", "그랑핸드", "마음쉼표", "연을담다", "돌디", "02-555-0198"];
      const webImBlind = await incogImPage.evaluate((denyList: string[]) => {
        const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
        const leaks = denyList.filter((tok) => text.toLowerCase().includes(tok.toLowerCase()));
        return { text, leaks };
      }, blindTokensToBlock);
      await safeScreenshot(incogImPage, path.join(PACK_DIR, "i4-web-im-dong-only-blind-390x844.png"), true);
      await incogImCtx.close();

      const blindBinQuery = new URLSearchParams({ direct: "1" });
      if (blindDocId) blindBinQuery.set("doc_id", blindDocId);
      const [blindPptxRes, blindPdfRes] = await Promise.all([
        withSocketRetry("pptx-blind", () =>
          page.request.get(`${BASE}/api/public/im-lite/${imBuildingId}/pptx?${blindBinQuery.toString()}`, { timeout: 90000 })
        ),
        withSocketRetry("pdf-blind", () =>
          page.request.get(`${BASE}/api/public/im-lite/${imBuildingId}/pdf?${blindBinQuery.toString()}`, { timeout: 120000 })
        ),
      ]);
      const blindPptxBuf = blindPptxRes.status() === 200 ? await blindPptxRes.body() : Buffer.alloc(0);
      const blindPptxErrBody = blindPptxRes.status() !== 200 ? (await blindPptxRes.text().catch(() => "")).slice(0, 500) : "";
      const blindPdfBuf = blindPdfRes.status() === 200 ? await blindPdfRes.body() : Buffer.alloc(0);
      const blindPdfErrBody = blindPdfRes.status() !== 200 ? (await blindPdfRes.text().catch(() => "")).slice(0, 500) : "";
      if (blindPptxErrBody) console.warn("BLIND PPTX ERR BODY:", blindPptxErrBody);
      if (blindPdfErrBody) console.warn("BLIND PDF ERR BODY:", blindPdfErrBody);
      if (blindPptxBuf.length > 0) fs.writeFileSync(path.join(PACK_DIR, "i4-dong-only-blind-im.pptx"), blindPptxBuf);
      if (blindPdfBuf.length > 0) fs.writeFileSync(path.join(PACK_DIR, "i4-dong-only-blind-im.pdf"), blindPdfBuf);

      const blindPptxSlides = blindPptxBuf.length > 100 ? extractPptxSlidesPlainText(blindPptxBuf) : [];
      const blindPptxText = blindPptxSlides.map((s) => `[Slide ${s.slideNum}] ${s.text}`).join("\n");
      const blindPdfExtracted =
        blindPdfBuf.length > 100 ? await extractPdfPagesText(blindPdfBuf) : { extractedPages: [] as string[], pageCount: 0 };
      const blindPdfPages = blindPdfExtracted.extractedPages.map((t, i) => ({
        pageNum: i + 1,
        text: t.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " ").replace(/\s+/g, " ").trim(),
      }));
      const blindPdfText = blindPdfPages.map((p) => `[Page ${p.pageNum}] ${p.text}`).join("\n");
      const blindPptxLeaks = blindTokensToBlock.filter((tok) => blindPptxText.toLowerCase().includes(tok.toLowerCase()));
      const blindPdfLeaks = blindTokensToBlock.filter((tok) => blindPdfText.toLowerCase().includes(tok.toLowerCase()));

      const countPptxImages = (buf: Buffer): number => {
        if (buf.length <= 100) return 0;
        const zip = new AdmZip(buf);
        return zip
          .getEntries()
          .filter((e) => /^ppt\/media\/.+\.(?:jpe?g|png|webp)$/i.test(e.entryName) && !e.isDirectory).length;
      };
      const detailedPptxMediaCount = countPptxImages(pptxBuf);
      const blindPptxMediaCount = countPptxImages(blindPptxBuf);

      const checkPptxSlide4OverlapAndMeta = (buf: Buffer): {
        slide4ZeroOverlap: boolean;
        overlapPairs: string[];
        noPptxGenJsMeta: boolean;
      } => {
        if (buf.length <= 100) return { slide4ZeroOverlap: false, overlapPairs: ["EMPTY_PPTX"], noPptxGenJsMeta: false };
        const zip = new AdmZip(buf);
        const coreXml = zip.readAsText("docProps/core.xml") || "";
        const noPptxGenJsMeta = !/PptxGenJS/i.test(coreXml);
        const s4Xml = zip.readAsText("ppt/slides/slide4.xml") || "";
        if (!s4Xml) return { slide4ZeroOverlap: false, overlapPairs: ["MISSING_SLIDE4"], noPptxGenJsMeta };
        const EMU = 914400;
        const boxes: Array<{ kind: string; x: number; y: number; w: number; h: number; text: string }> = [];
        const spRe = /<p:sp\b[\s\S]*?<\/p:sp>/g;
        let m: RegExpExecArray | null;
        while ((m = spRe.exec(s4Xml)) !== null) {
          const blk = m[0];
          const off = blk.match(/<a:off\s+x="(\d+)"\s+y="(\d+)"\/>/);
          const ext = blk.match(/<a:ext\s+cx="(\d+)"\s+cy="(\d+)"\/>/);
          if (!off || !ext) continue;
          const x = Number(off[1]) / EMU;
          const y = Number(off[2]) / EMU;
          const w = Number(ext[1]) / EMU;
          const h = Number(ext[2]) / EMU;
          const text = Array.from(blk.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map((t) => t[1]).join(" ").trim();
          if (text) boxes.push({ kind: "sp", x, y, w, h, text: text.slice(0, 28) });
        }
        const tblRe = /<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g;
        while ((m = tblRe.exec(s4Xml)) !== null) {
          const blk = m[0];
          const off = blk.match(/<a:off\s+x="(\d+)"\s+y="(\d+)"\/>/);
          const ext = blk.match(/<a:ext\s+cx="(\d+)"\s+cy="(\d+)"\/>/);
          if (!off || !ext) continue;
          boxes.push({
            kind: "tbl",
            x: Number(off[1]) / EMU,
            y: Number(off[2]) / EMU,
            w: Number(ext[1]) / EMU,
            h: Number(ext[2]) / EMU,
            text: "TABLE",
          });
        }
        const overlapPairs: string[] = [];
        const intersects = (a: (typeof boxes)[0], b: (typeof boxes)[0]) => {
          const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          return ix > 0.04 && iy > 0.04;
        };
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) {
            const a = boxes[i];
            const b = boxes[j];
            const crossTableSp = (a.kind === "tbl" && b.kind === "sp") || (a.kind === "sp" && b.kind === "tbl");
            const bothFootnotes = a.y > 5.5 && b.y > 5.5 && a.y < 6.6 && b.y < 6.6;
            if ((crossTableSp || bothFootnotes) && intersects(a, b)) {
              overlapPairs.push(`${a.text}(${a.x.toFixed(2)},${a.y.toFixed(2)}) ↔ ${b.text}(${b.x.toFixed(2)},${b.y.toFixed(2)})`);
            }
          }
        }
        return { slide4ZeroOverlap: overlapPairs.length === 0, overlapPairs, noPptxGenJsMeta };
      };
      const blindS4Audit = checkPptxSlide4OverlapAndMeta(blindPptxBuf);
      const blindPptxSlide3 = blindPptxSlides.find((s) => s.slideNum === 3)?.text || "";
      const blindPptxSummarySlide = blindPptxSlides.find((s) => s.slideNum === 2)?.text || "";
      const pptxRentRollSlide = pptxSlides.find((s) => /임대차/.test(s.text) && s.slideNum >= 5)?.text || "";
      const pdfRentRollPage = pdfPages.find((p) => /임대차/.test(p.text) && p.pageNum >= 5)?.text || "";
      const pptxGallerySlide = pptxSlides.find((s) => s.slideNum === 8 || /현장 사진|외관·건물/.test(s.text))?.text || "";
      const pptxOverviewSlide = pptxSlides.find((s) => s.slideNum === 3 || /건축물 개요/.test(s.text))?.text || "";
      const pptxLandSlide = pptxSlides.find((s) => s.slideNum === 5 || /토지이용계획/.test(s.text))?.text || "";
      const pdfLandPage = pdfPages.find((p) => p.pageNum === 5 || /토지이용계획/.test(p.text))?.text || "";
      const allDetailedText = `${webImDetailed.text}\n${pptxFullText}\n${pdfFullText}`;
      const allBlindText = `${webImBlind.text}\n${blindPptxText}\n${blindPdfText}`;

      const crossOracle = {
        handoffMs,
        rentBadgeText: (rentBadgeText || "").trim(),
        scrollStackingProbe,
        trendsBundangHonest,
        trendsResidualAfterUndoReload,
        webImStatus: webImRes?.status() || 0,
        webImOverflow: webImDetailed.overflow,
        webImHasLot189_6: webImDetailed.hasLot189_6,
        webImSellerPhoneHidden: !webImDetailed.hasSellerPhoneLeak,
        webImNo426_4: !webImDetailed.hasDrifted426_4,
        webImNet291: webImDetailed.hasNet291,
        webImRf287: webImDetailed.hasRf287,
        pptxStatus: pptxRes.status(),
        pptxSlideCount: pptxSlides.length,
        pptxSlide2Net291: pptxSummarySlide.includes("2.91%"),
        pptxSlide2Rf287: pptxSummarySlide.includes("2.87%"),
        pptxSlide2ExactAreas: pptxSummarySlide.includes("426.11㎡") && pptxSummarySlide.includes("137.20㎡") && !pptxSummarySlide.includes("426.1㎡"),
        pptxNo269Anywhere: !pptxFullText.includes("2.69%"),
        pptxNo426_4Anywhere: !pptxFullText.includes("426.4"),
        pptxNoSellerPhone: !pptxFullText.includes("02-555-0198"),
        pptxYieldHas283: pptxYieldSlide.includes("2.83%"),
        pptxYieldHas291: pptxYieldSlide.includes("2.91%"),
        pptxYieldHas287: pptxYieldSlide.includes("2.87%"),
        pptxYieldDenominatorMatch: pptxYieldSlide.includes("1억 8,554만") && pptxYieldSlide.includes("1억 8,024만"),
        pptxYieldZeroMissingRent: !/미입력\s*1건/.test(pptxYieldSlide),
        pptxRentRollExpiryNoDoubleCount: !/2027년\s*4건/.test(pptxRentRollSlide),
        pptxRentRollDecimals: pptxRentRollSlide.includes("123.5") && pptxRentRollSlide.includes("1,940.5"),
        pptxOverviewNoElevator2019: pptxOverviewSlide.includes("승강기 없음") && pptxOverviewSlide.includes("2019.05.30"),
        pptxNoStatutoryMislabeledAsRegister: !/건축물대장\s*(?:현황|실측)[^%]{0,40}60(?:\.0)?%[^%]{0,30}200(?:\.0)?%/.test(`${pptxOverviewSlide} ${pptxLandSlide}`),
        pptxSummaryExpiredCount2:
          /만기\s*경과\s*2건|만기일이\s*지난\s*호실이\s*2건/.test(pptxSummarySlide) &&
          /30일\s*내\s*만기|단기\s*만기\s*2건/.test(pptxSummarySlide),
        pptxGalleryZeroElevatorAging: !/승강기\s*노후도/.test(pptxGallerySlide),
        pdfStatus: pdfRes.status(),
        pdfPageCount: pdfPages.length,
        pdfPage2Net291: pdfSummaryPage.includes("2.91%"),
        pdfPage2Rf287: pdfSummaryPage.includes("2.87%"),
        pdfPage2HasSqm: pdfSummaryPage.includes("㎡") && !pdfSummaryPage.includes("426.1㎡"),
        pdfNo269Anywhere: !pdfFullText.includes("2.69%"),
        pdfNo426_4Anywhere: !pdfFullText.includes("426.4"),
        pdfNoSellerPhone: !pdfFullText.includes("02-555-0198"),
        pdfYieldHas283: pdfYieldPage.includes("2.83%"),
        pdfYieldHas291: pdfYieldPage.includes("2.91%"),
        pdfYieldHas287: pdfYieldPage.includes("2.87%"),
        pdfYieldUsesNetYieldLabel: pdfYieldPage.includes("실투자 수익률") && !pdfYieldPage.includes("현행 임대수익률"),
        pdfYieldDenominatorMatch: pdfYieldPage.includes("1억 8,554만") && pdfYieldPage.includes("1억 8,024만"),
        pdfYieldZeroMissingRent: !/미입력\s*1건|5\/6\s*확인/.test(pdfFullText),
        pdfRentRollExpiryNoDoubleCount: !/2027년\s*4건/.test(pdfRentRollPage),
        pdfRentRollDecimals: pdfRentRollPage.includes("123.5") && pdfRentRollPage.includes("1,940.5"),
        pdfNoStatutoryMislabeledAsRegister: !/건축물대장\s*(?:현황|실측)[^%]{0,40}60(?:\.0)?%[^%]{0,30}200(?:\.0)?%/.test(pdfLandPage),
        pdfConstitutionMoneyClean: !/74\.8억|2\.20억|2\.18억|1\.86억\/평/.test(pdfFullText),
        detailedProseClean: !/\(\(|\)\)|\(동교동\)|무상임대\s*조건을\s*반영하면\s*렌트프리\s*반영|농협경제지주\s*온라인사업부/.test(allDetailedText),
        noMergedSinchonStation: !/신촌역\s*\(\s*2호선\s*·\s*경의중앙선\s*\)/.test(allDetailedText),
        blindWebImLeaks: webImBlind.leaks,
        blindWebImProseClean: !/약\s*100~빌딩|약\s*50~100평\s*미만|노선\s*환승\s*·\s*빌딩|410~440㎡|500세대\s*이상|generic\s*일대|상세\s*접도\s*비공개\s*·\s*상세\s*접도\s*비공개|약\s*327\s*m/.test(allBlindText),
        blindZeroNetLandUnitPrice: !/보증금\s*차감\s*토지\s*1억\s*8,02/.test(allBlindText),
        blindWebImZeroTenantSectorBleed: !/스튜디오|의원/.test(webImBlind.text.match(/임대차\s*현황[\s\S]{0,1200}/)?.[0] || ""),
        blindWebImKeepsMergedScope: /통합/.test(webImBlind.text),
        blindPdfPage6Has5Contracts: !blindPdfText.includes("6개 호실 · 4계약") && blindPdfText.includes("6개 호실 · 5계약"),
        detailedLandAreaAll2Decimals: !pptxFullText.includes("137.2㎡") && !pdfFullText.includes("137.2㎡") && pptxOverviewSlide.includes("137.20㎡"),
        blindLandDensityHeaderClean: blindPdfText.includes("건축 밀도 (개략) 건폐율 약") && !blindPptxText.includes("건축 밀도 · 용도지역 법정 상한") && !blindPdfText.includes("건축 밀도 · 용도지역 법정 상한"),
        blindDocNoSuffixB: /-B\b/.test(blindPptxText) && /-B\b/.test(blindPdfText),
        blindPptxZeroMedia: blindPptxMediaCount === 0,
        blindWebImNoExactMeta: !/2019\.05\.30|59\.81%|189\.69%|908개소|946곳|카카오맵 보기|네이버지도 보기/.test(webImBlind.text),
        webImRoadGradeMatchesPptx:
          /도로\s*·\s*광역망\s*양호/.test(webImDetailed.text) &&
          !/도로\s*·\s*광역망\s*우수/.test(webImDetailed.text) &&
          /도로\s*·\s*광역망\s*양호/.test(webImBlind.text) &&
          !/도로\s*·\s*광역망\s*우수/.test(webImBlind.text),
        webImHasLandRegulations:
          webImDetailed.text.includes("지구단위계획구역") &&
          webImDetailed.text.includes("토지거래계약에관한허가구역"),
        webImRentRollHasB2And6Units:
          webImDetailed.text.includes("B2") && webImDetailed.text.includes("6개 호실 · 5계약"),
        blindPdfPage3And4Clean:
          !blindPdfText.includes("현장 외관 이미지") &&
          !blindPdfText.includes("위치 개념도") &&
          blindPdfText.includes("동교동 일대 교통"),
        detailedPdfLandBar2DecAndNoSilcheuk:
          pdfLandPage.includes("59.81%") &&
          pdfLandPage.includes("189.69%") &&
          !pdfLandPage.includes("건축물대장 실측"),
        detailedHighlightsNoLabelInversion:
          !pptxSummarySlide.includes("무상임대 반영 — 실투자금") &&
          /보증금[^.\n]{0,20}승계/.test(pptxSummarySlide) &&
          /(?:경의선\s*숲길|공원\s*정면)/.test(pptxSummarySlide),
        webImRentRollNoFalse5Of6:
          !webImDetailed.text.includes("확인 5/6호실") &&
          !webImBlind.text.includes("확인 5/6호실"),
        pdfPage4LegendNoTruncate:
          (pdfPages.find((p) => p.pageNum === 4)?.text || "").includes("2호선 7분"),
        pptxSlide4LegendNoTruncate:
          (pptxSlides.find((s) => s.slideNum === 4)?.text || "").includes("2호선 7분"),
        blindPptxNoRentFreeParenDup: !blindPptxText.includes("렌트프리(무상임대)"),
        blindHighlightsNoExactWalk4Min: !/도보\s*4분/.test(allBlindText),
        blindPptxSlide4ZeroOverlap: blindS4Audit.slide4ZeroOverlap,
        blindPptxSlide4OverlapPairs: blindS4Audit.overlapPairs,
        blindPptxNoPptxGenJsMeta: blindS4Audit.noPptxGenJsMeta,
        blindPptxSlide3NoLabelInversion: !/투자\s*매력:|수익\s*안정성:/.test(blindPptxSlide3),
        blindWebImNoDobokwonDup: !/도보권\s+도보권/.test(webImBlind.text),
        blindWebImTocSync: !/07\s*현장\s*사진/.test(webImBlind.text),
        blindHighlightsNoForestParkPin: !/경의선\s*숲길/.test(blindPptxSummarySlide),
        detailedPptxMediaCount,
        blindPptxMediaCount,
        blindStrippedExteriorPhotos: detailedPptxMediaCount > 0 && blindPptxMediaCount === 0,
        blindPptxStatus: blindPptxRes.status(),
        blindPdfStatus: blindPdfRes.status(),
        blindPptxLeaks,
        blindPdfLeaks,
      };

      surfaceExtracts.surface3_webImDetailed = { url: webImUrl, ...webImDetailed };
      surfaceExtracts.surface4_pptxDetailedSlides = pptxSlides;
      surfaceExtracts.surface5_pdfDetailedPages = pdfPages;
      surfaceExtracts.surface3b_4b_5b_dongOnlyBlind = {
        webImLeaks: webImBlind.leaks,
        webImText: webImBlind.text,
        pptxSlides: blindPptxSlides,
        pptxLeaks: blindPptxLeaks,
        pdfPages: blindPdfPages,
        pdfLeaks: blindPdfLeaks,
        detailedPptxMediaCount,
        blindPptxMediaCount,
      };
      surfaceExtracts.crossSurfaceOracleVerdict = crossOracle;

      const stage3Ok =
        qgRes.status() < 300 &&
        !scrollStackingProbe.bleedDetected &&
        trendsBundangHonest &&
        !trendsResidualAfterUndoReload &&
        crossOracle.webImStatus === 200 &&
        crossOracle.webImOverflow === 0 &&
        crossOracle.webImHasLot189_6 &&
        crossOracle.webImSellerPhoneHidden &&
        crossOracle.webImNo426_4 &&
        crossOracle.webImNet291 &&
        crossOracle.pptxStatus === 200 &&
        crossOracle.pptxSlide2Net291 &&
        crossOracle.pptxSlide2Rf287 &&
        crossOracle.pptxSlide2ExactAreas &&
        crossOracle.pptxNo269Anywhere &&
        crossOracle.pptxNo426_4Anywhere &&
        crossOracle.pptxNoSellerPhone &&
        crossOracle.pptxYieldHas283 &&
        crossOracle.pptxYieldHas291 &&
        crossOracle.pptxYieldHas287 &&
        crossOracle.pptxYieldDenominatorMatch &&
        crossOracle.pptxYieldZeroMissingRent &&
        crossOracle.pptxRentRollExpiryNoDoubleCount &&
        crossOracle.pptxRentRollDecimals &&
        crossOracle.pptxOverviewNoElevator2019 &&
        crossOracle.pptxNoStatutoryMislabeledAsRegister &&
        crossOracle.pptxSummaryExpiredCount2 &&
        crossOracle.pptxGalleryZeroElevatorAging &&
        crossOracle.pdfStatus === 200 &&
        crossOracle.pdfConstitutionMoneyClean &&
        crossOracle.pdfPage2Net291 &&
        crossOracle.pdfPage2Rf287 &&
        crossOracle.pdfPage2HasSqm &&
        crossOracle.pdfNo269Anywhere &&
        crossOracle.pdfNo426_4Anywhere &&
        crossOracle.pdfNoSellerPhone &&
        crossOracle.pdfYieldHas283 &&
        crossOracle.pdfYieldHas291 &&
        crossOracle.pdfYieldHas287 &&
        crossOracle.pdfYieldUsesNetYieldLabel &&
        crossOracle.pdfYieldDenominatorMatch &&
        crossOracle.pdfYieldZeroMissingRent &&
        crossOracle.pdfRentRollExpiryNoDoubleCount &&
        crossOracle.pdfRentRollDecimals &&
        crossOracle.pdfNoStatutoryMislabeledAsRegister &&
        crossOracle.detailedProseClean &&
        crossOracle.noMergedSinchonStation &&
        crossOracle.blindWebImLeaks.length === 0 &&
        crossOracle.blindWebImProseClean &&
        crossOracle.blindZeroNetLandUnitPrice &&
        crossOracle.blindWebImZeroTenantSectorBleed &&
        crossOracle.blindWebImKeepsMergedScope &&
        crossOracle.blindPdfPage6Has5Contracts &&
        crossOracle.detailedLandAreaAll2Decimals &&
        crossOracle.blindLandDensityHeaderClean &&
        crossOracle.blindDocNoSuffixB &&
        crossOracle.blindPptxZeroMedia &&
        crossOracle.blindWebImNoExactMeta &&
        crossOracle.webImRoadGradeMatchesPptx &&
        crossOracle.webImHasLandRegulations &&
        crossOracle.webImRentRollHasB2And6Units &&
        crossOracle.blindPdfPage3And4Clean &&
        crossOracle.detailedPdfLandBar2DecAndNoSilcheuk &&
        crossOracle.detailedHighlightsNoLabelInversion &&
        crossOracle.webImRentRollNoFalse5Of6 &&
        crossOracle.pdfPage4LegendNoTruncate &&
        crossOracle.pptxSlide4LegendNoTruncate &&
        crossOracle.blindPptxNoRentFreeParenDup &&
        crossOracle.blindHighlightsNoExactWalk4Min &&
        crossOracle.blindPptxSlide4ZeroOverlap &&
        crossOracle.blindPptxNoPptxGenJsMeta &&
        crossOracle.blindPptxSlide3NoLabelInversion &&
        crossOracle.blindWebImNoDobokwonDup &&
        crossOracle.blindWebImTocSync &&
        crossOracle.blindHighlightsNoForestParkPin &&
        crossOracle.blindStrippedExteriorPhotos &&
        crossOracle.blindPptxStatus === 200 &&
        crossOracle.blindPdfStatus === 200 &&
        crossOracle.blindPptxLeaks.length === 0 &&
        crossOracle.blindPdfLeaks.length === 0;

      record("STAGE_3_I1_I5_T1_T2_5SURFACE_PPTX_PDF_CROSS_ORACLE", stage3Ok, crossOracle);
    } catch (e: any) {
      record("STAGE_3_I1_I5_T1_T2_5SURFACE_PPTX_PDF_CROSS_ORACLE", false, {}, e?.message || String(e));
    }
    }

    // ------------------------------------------------------------------
    // STAGE 4 (N1~N3): Newsletter Inline Subtitle Edit + Rapid 3-Edit Anti-409 Race + Public Reader
    // ------------------------------------------------------------------
    if (selectedStages.has("stage4")) {
    try {
      const count409Before = http409Hits.length;
      const draftRes = await page.request.post(`${BASE}/api/magazine/editions/draft`, {
        data: { edition_type: "daily", edition_label: "2026-12-21", format: "full" },
      });
      const draftJson: any = await draftRes.json().catch(() => ({}));
      const nlEditionId = draftJson?.edition?.id || draftJson?.id || "";

      const seedIssues = [
        {
          id: "c1",
          url: "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612210100&t=NN",
          title: "비제바노 빌딩, 애플 강남 낀 2,550억 원 인수 추진",
          subtitle: "매입 결정액 2,550억 원(전액 현금) · 기본 월세 4억 2,000만 원",
          brief: "신논현역 앞 비제바노 빌딩을 와이즈키즈가 2,550억 원 전액 현금 조건으로 매입 추진 중입니다. 기본 월세 4억 2,000만 원에 추가 임대료 월 4,000만 원이 더해진 구조입니다.",
          canonicalBody: "신논현역 앞 비제바노 빌딩을 와이즈키즈가 2,550억 원 전액 현금 조건으로 매입 추진 중입니다. 기본 월세 4억 2,000만 원에 추가 임대료 월 4,000만 원이 더해진 구조입니다.",
          channel: "real_estate",
          memoTone: "sky",
          sources: ["한국경제TV (2026-12-21)"],
          publishedAtYmd: "2026-12-21",
          v115: {
            kpiItems: [
              { text: "매입 결정액 2,550억 원(전액 현금)", tone: "neutral" },
              { text: "애플 강남 기본 월세 4억 2,000만 원", tone: "neutral" },
            ],
            zoneABody: "신논현역 앞 비제바노 빌딩을 와이즈키즈가 2,550억 원 전액 현금 조건으로 매입 추진 중입니다. 기본 월세 4억 2,000만 원에 추가 임대료 월 4,000만 원이 더해진 구조입니다.",
            zoneBPoint: "추가 임대료 지급 종료 시점 이후의 순임대수입 변동을 임대차계약서로 점검하십시오.",
            pointLabel: "매수 포인트",
          },
        },
        {
          id: "trend-bok_rates-gbd",
          url: "https://ecos.bok.or.kr/",
          title: "10월 기업 신규 대출금리 연 4.55% (당월 기준금리 3.00% 대비 +1.55%p)",
          subtitle: "기업 신규 대출금리 연 4.55% (전월 대비 +0.06%p) · 100억 원 매입 월 이자 2,275만 원 (당월 기준금리 3.00% 대비 +1.55%p)",
          brief: "한국은행 10월 전국 기업 신규 대출금리는 연 4.55%로 전월 대비 +0.06%p 변동했습니다. 100억 원 매입(대출 60억 원) 시 월 이자는 단순 계산 약 2,275만 원입니다.",
          canonicalBody: "한국은행 10월 전국 기업 신규 대출금리는 연 4.55%로 전월 대비 +0.06%p 변동했습니다. 100억 원 매입(대출 60억 원) 시 월 이자는 단순 계산 약 2,275만 원입니다.",
          channel: "economy_finance",
          memoTone: "amber",
          sources: ["한국은행 ECOS (2026년 10월 기준)"],
          publishedAtYmd: "2026-10-31",
          v115: {
            kpiItems: [
              { text: "기업 신규 대출금리 연 4.55% (전월 대비 +0.06%p)", tone: "neutral" },
              { text: "100억 원 매입 월 이자 2,275만 원 (당월 기준금리 3.00% 대비 +1.55%p)", tone: "neutral" },
            ],
            zoneABody: "한국은행 10월 전국 기업 신규 대출금리는 연 4.55%로 전월 대비 +0.06%p 변동했습니다. 100억 원 매입(대출 60억 원) 시 월 이자는 단순 계산 약 2,275만 원입니다.",
            zoneBPoint: "인수 전 시중은행 두 곳 이상에서 실제 담보대출 금리 견적을 비교하십시오.",
            pointLabel: "매수 포인트",
          },
        },
      ];

      if (nlEditionId) {
        await page.request.patch(`${BASE}/api/magazine/editions`, {
          data: {
            id: nlEditionId,
            title: "신논현역 비제바노 빌딩, 2,550억 원 현금 인수 추진",
            content: {
              kind: "daily",
              format: "full",
              issueDate: "2026-12-21",
              weekLabel: "2026-12-21",
              headline: "신논현역 비제바노 빌딩, 2,550억 원 현금 인수 추진",
              briefing: "• 신논현역 비제바노 빌딩이 2,550억 원 전액 현금 조건으로 인수 추진 중입니다.\n• 10월 기업 신규 대출금리는 연 4.55%로 집계됐습니다.",
              sections: [
                { id: "market_data", enabled: false },
                { id: "field_note", enabled: true },
                { id: "news_curation", enabled: true },
                { id: "featured_deals", enabled: false },
              ],
              unitIssues: seedIssues,
            },
          },
        });
      }

      await page.goto(
        `${BASE}/broker/w/newsletter?cadence=daily&tab=editor&step=content${nlEditionId ? `&edition=${encodeURIComponent(nlEditionId)}` : ""}`,
        { waitUntil: "networkidle", timeout: 45000 }
      ).catch(() => {});
      await waitLoadingDone(page);
      await page.waitForTimeout(1800);

      // Verify N3-B: zero false yellow '카드 안의 수치가 다릅니다' warning
      const hasFalseDivergenceBanner = await page.evaluate(() =>
        /카드 안의 수치가 다릅니다/.test(document.body?.innerText || "")
      );

      // Chaos #3 (N2-A + N2-B): Inline subtitle direct click-edit -> rapid title edit -> rapid body edit -> F5 reload -> 0 HTTP 409 & all 3 persisted!
      let subtitleInlineInputOpened = false;
      const subSpan = page.locator('[data-testid="nl-inline-card-subtitle-0"]').first();
      if (await subSpan.isVisible().catch(() => false)) {
        await subSpan.click();
        const subInput = page.locator('[data-testid="nl-inline-card-subtitle-0-input"]').first();
        subtitleInlineInputOpened = await subInput
          .waitFor({ state: "visible", timeout: 5000 })
          .then(() => true)
          .catch(() => false);
        if (subtitleInlineInputOpened) {
          await subInput.fill("매입 결정액 2,550억 원(전액 현금 확정) · 기본 월세 4억 2,000만 원");
          await subInput.press("Enter");
        }
      }

      // Rapid 2nd edit (+250ms): inline title
      await page.waitForTimeout(250);
      const titleSpan = page.locator('[data-testid="nl-inline-card-title-0"]').first();
      if (await titleSpan.isVisible().catch(() => false)) {
        await titleSpan.click();
        const titleInput = page.locator('[data-testid="nl-inline-card-title-0-input"]').first();
        if (await titleInput.isVisible().catch(() => false)) {
          await titleInput.fill("신논현 비제바노 빌딩, 2,550억 원 전액 현금 인수");
          await titleInput.press("Enter");
        }
      }

      // Rapid 3rd edit (+250ms): inline body
      await page.waitForTimeout(250);
      const bodySpan = page.locator('[data-testid="nl-inline-card-body-0"]').first();
      if (await bodySpan.isVisible().catch(() => false)) {
        await bodySpan.click();
        const bodyInput = page.locator('[data-testid="nl-inline-card-body-0-input"]').first();
        if (await bodyInput.isVisible().catch(() => false)) {
          await bodyInput.fill(
            "신논현역 앞 비제바노 빌딩을 와이즈키즈가 2,550억 원 전액 현금으로 인수 추진 중입니다. 기본 월세는 4억 2,000만 원이며 추가 임대료는 월 4,000만 원 조건입니다."
          );
          await bodyInput.blur();
        }
      }

      // Wait for autosave settle, then F5 reload
      await page.waitForTimeout(3500);
      await safeScreenshot(page, path.join(PACK_DIR, "n2-newsletter-editor-after-3edits.png"), false);
      await page.reload({ waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      await page.waitForTimeout(1500);

      const { data: savedNlRow } = await sb
        .from("magazine_editions")
        .select("id, updated_at, content")
        .eq("id", nlEditionId)
        .maybeSingle();
      const dbFirstIssueJson = JSON.stringify((savedNlRow?.content as any)?.unitIssues?.[0] ?? {});
      const dbPersistedAll3 =
        dbFirstIssueJson.includes("전액 현금 확정") &&
        dbFirstIssueJson.includes("신논현 비제바노 빌딩, 2,550억 원 전액 현금 인수") &&
        dbFirstIssueJson.includes("추가 임대료는 월 4,000만 원 조건입니다");

      const afterReloadProbe = await page.evaluate(() => {
        const text = (document.body?.innerText || "").replace(/[\u2060\u200B\uFEFF]/g, "").replace(/\s+/g, " ").trim();
        return {
          hasConflictAlert: /다른 탭이나 기기|충돌/.test(text),
          persistedSubtitle: text.includes("전액 현금 확정"),
          persistedTitle: text.includes("신논현 비제바노 빌딩, 2,550억 원 전액 현금 인수"),
          persistedBody: text.includes("추가 임대료는 월 4,000만 원 조건입니다"),
          previewTextExcerpt: text.slice(0, 1400),
        };
      });
      const new409Count = http409Hits.length - count409Before;

      surfaceExtracts.newsletterSurface = {
        nlEditionId,
        hasFalseDivergenceBanner,
        subtitleInlineInputOpened,
        new409Count,
        dbPersistedAll3,
        afterReloadProbe,
      };

      record(
        "STAGE_4_N1_N3_INLINE_SUBTITLE_AND_RAPID_3EDIT_ZERO_409",
        Boolean(nlEditionId) &&
          !hasFalseDivergenceBanner &&
          subtitleInlineInputOpened &&
          new409Count === 0 &&
          dbPersistedAll3 &&
          !afterReloadProbe.hasConflictAlert &&
          afterReloadProbe.persistedSubtitle &&
          afterReloadProbe.persistedTitle &&
          afterReloadProbe.persistedBody,
        {
          nlEditionId,
          hasFalseDivergenceBanner,
          subtitleInlineInputOpened,
          new409Count,
          dbPersistedAll3,
          afterReloadProbe: {
            hasConflictAlert: afterReloadProbe.hasConflictAlert,
            persistedSubtitle: afterReloadProbe.persistedSubtitle,
            persistedTitle: afterReloadProbe.persistedTitle,
            persistedBody: afterReloadProbe.persistedBody,
          },
        }
      );
    } catch (e: any) {
      record("STAGE_4_N1_N3_INLINE_SUBTITLE_AND_RAPID_3EDIT_ZERO_409", false, {}, e?.message || String(e));
    }
    }

    // ------------------------------------------------------------------
    // STEP 3 DELIVERABLE PACK GENERATION (Before Disposable Cleanup)
    // ------------------------------------------------------------------
    if (selectedStages.has("stage3")) {
    const s1 = (surfaceExtracts.surface1_dealcardEditorPreview || {}) as any;
    const s2 = (surfaceExtracts.surface2_publicDealcard || {}) as any;
    const s3 = (surfaceExtracts.surface3_webImDetailed || {}) as any;
    const s4 = (surfaceExtracts.surface4_pptxDetailedSlides || []) as Array<{ slideNum: number; text: string }>;
    const s5 = (surfaceExtracts.surface5_pdfDetailedPages || []) as Array<{ pageNum: number; text: string }>;
    const sBlind = (surfaceExtracts.surface3b_4b_5b_dongOnlyBlind || {}) as any;
    const nlSurf = (surfaceExtracts.newsletterSurface || {}) as any;

    fs.writeFileSync(
      path.join(PACK_DIR, "01-input-source-of-truth.json"),
      JSON.stringify({ generatedAt: new Date().toISOString(), baseOrigin: BASE, guide, oracle: ORACLE }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      path.join(PACK_DIR, "02-surface-extracts-5way.json"),
      JSON.stringify({ generatedAt: new Date().toISOString(), results, surfaceExtracts }, null, 2),
      "utf8"
    );

    const mdReport = [
      `# CREDEAL 5-Surface 실물 산출물 대조 합본 팩 (${new Date().toISOString()})`,
      ``,
      `## 0. 입력 원천 (UAT 정본 가이드 \`unified-clickthrough-uat-v1.html\` 원문 + 수학적 정답 오라클)`,
      `- **매매 희망가**: 77억 원 (770,000만 원) | **보증금 합계**: 2억 2,000만 원 (22,000만 원) | **월 임대료 합계**: 1,817만 원 (연 2억 1,804만 원) | **월 관리비**: 123.5만 원`,
      `- **대지면적**: 137.20㎡ (41.50평) | **연면적**: 426.11㎡ (128.90평)`,
      `- **호실/계약 구조**: 총 6호실 / 확정 5계약 (B1 772만 + B2 통합포함 0원 · 2F 309만 연 1개월 렌트프리)`,
      `- **정답 수익률 3종(헌법 §2)**: 총수익률 **2.83%** | 실투자 수익률 **2.91%** | 렌트프리 반영 수익률 **2.87%**`,
      `- **절대 금지 오염값**: \`2.69%\` (NOI 차감 오라벨), \`2,100만 원대\` (예시 월세 이중 합산), \`426.4㎡\` (평 역산 드리프트), \`미입력 1건\` (통합계약 오판)`,
      ``,
      `### 원본 메모 입력`,
      "```text",
      `[검증용 임시 메모 - 발송 금지] UAT-1229`,
      guide.memoText,
      `[특이사항] ${guide.rfNote}`,
      "```",
      ``,
      `### 원본 층별 임대현황 TSV 입력`,
      "```tsv",
      guide.tsvText,
      "```",
      ``,
      `---`,
      `## Surface 1 · 딜카드 편집기 우측 미리보기`,
      `- 블라인드 금지어 누출: \`${JSON.stringify(s1.leaks ?? [])}\` | 가격 공란 시 안내문: \`${s2.blankPricePreviewText ?? ""}\``,
      "```text",
      s1.text ?? "",
      "```",
      ``,
      `## Surface 2 · 실제 고객 공개 딜카드 (\`/dc/[id]\` · 390×844 비로그인) + OG PNG (${s2.ogBytes ?? 0} bytes)`,
      `- HTTP: \`${s2.status}\` | 가로 넘침: \`${s2.overflow}px\` | 블라인드 누출: \`${JSON.stringify(s2.leaks ?? [])}\` | 본인 열람 제외: \`${s2.ownerTeaserRes?.reason ?? ""}\``,
      "```text",
      s2.text ?? "",
      "```",
      ``,
      `## Surface 3a · 승인 고객용 Web IM (\`/im-lite/[id]?token=...\` · 기본 상세 공개 Option A-2)`,
      `- 지번(189-6) 공개: \`${s3.hasLot189_6}\` | 소유주 연락처(02-555-0198) 비공개 보호: \`${!s3.hasSellerPhoneLeak}\` | 426.4㎡ 드리프트: \`${s3.hasDrifted426_4}\``,
      "```text",
      s3.text ?? "",
      "```",
      ``,
      `## Surface 4a · 다운로드 PPTX 전 슬라이드 추출 텍스트 (${s4.length}면)`,
      ...s4.map((sl) => `### PPTX Slide ${sl.slideNum}\n\`\`\`text\n${sl.text}\n\`\`\``),
      ``,
      `## Surface 5a · 다운로드 PDF 전 페이지 추출 텍스트 (${s5.length}면)`,
      ...s5.map((pg) => `### PDF Page ${pg.pageNum}\n\`\`\`text\n${pg.text}\n\`\`\``),
      ``,
      `## Surface 3b · \`동까지만 비공개\` 승인 Web IM (전체 원문)`,
      `- Web IM 누출: \`${JSON.stringify(sBlind.webImLeaks ?? [])}\` | PPTX 누출: \`${JSON.stringify(sBlind.pptxLeaks ?? [])}\` | PDF 누출: \`${JSON.stringify(sBlind.pdfLeaks ?? [])}\` | PPTX 미디어 수(상세/비공개): \`${sBlind.detailedPptxMediaCount ?? 0} / ${sBlind.blindPptxMediaCount ?? 0}\``,
      "```text",
      sBlind.webImText ?? "",
      "```",
      ``,
      `## Surface 4b · \`동까지만 비공개\` PPTX 전 슬라이드 추출 텍스트 (${(sBlind.pptxSlides ?? []).length}면)`,
      ...((sBlind.pptxSlides ?? []) as Array<{ slideNum: number; text: string }>).map(
        (sl) => `### Blind PPTX Slide ${sl.slideNum}\n\`\`\`text\n${sl.text}\n\`\`\``
      ),
      ``,
      `## Surface 5b · \`동까지만 비공개\` PDF 전 페이지 추출 텍스트 (${(sBlind.pdfPages ?? []).length}면)`,
      ...((sBlind.pdfPages ?? []) as Array<{ pageNum: number; text: string }>).map(
        (pg) => `### Blind PDF Page ${pg.pageNum}\n\`\`\`text\n${pg.text}\n\`\`\``
      ),
      ``,
      `## 부록 · 부동산뉴스 인라인 부제 수정 · 3연속 편집 무충돌(409=0) · %p 비교 기준 검증`,
      `- 허위 수치 불일치 배너: \`${nlSurf.hasFalseDivergenceBanner}\` | 부제 인라인 입력창 활성: \`${nlSurf.subtitleInlineInputOpened}\` | 409 발생 건수: \`${nlSurf.new409Count}\` | 새로고침 후 3항목 보존: \`${Boolean(nlSurf.afterReloadProbe?.persistedSubtitle && nlSurf.afterReloadProbe?.persistedTitle && nlSurf.afterReloadProbe?.persistedBody)}\``,
    ].join("\n");
    fs.writeFileSync(
      path.join(PACK_DIR, "02-surface-extracts-5way.md"),
      mdReport.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ""),
      "utf8"
    );

    const llmPrompt = [
      `# [프론티어 LLM 심층 대조 감사 의뢰서] CREDEAL 5-Surface 실물 산출물 무결성·품격 적대적 검수`,
      ``,
      `당신은 한국 중소형 빌딩(30억~300억) 20년 경력의 전담 중개법인 대표이자 기관급 IM·경제지 데스크 감사관입니다.`,
      `브라우저 클릭에 스텝을 낭비하지 말고, 첨부된 **실서버 추출 5면 합본(\`02-surface-extracts-5way.md\`), 실제 다운로드 PDF(\`i5-detailed-im.pdf\`, \`i4-dong-only-blind-im.pdf\`), 화면 캡처 PNG**를 원천 입력값과 글자·숫자 단위로 대조해 결함만 적발하십시오.`,
      ``,
      `## 절대 대조 기준 (하나라도 어긋나면 P0_BLOCKER 판정)`,
      `1. **수익률·금액·면적 5면 단일 진실**:`,
      `   - 매매가 \`77억 원\`, 보증금 \`2억 2,000만 원\`, 월세 \`1,817만 원\`(6호실/5계약, B1+B2 통합계약 중복 합산 금지, 예시 월세 \`309만\` 이중 합산 \`2,100만 원대\` 금지).`,
      `   - 연면적 \`426.11㎡(128.9평)\`, 대지 \`137.20㎡(41.5평)\` — 어떤 면에서도 \`426.4㎡\` 같은 평 역산 오차가 나오면 P0.`,
      `   - 총수익률 \`2.83%\`, 실투자 수익률 \`2.91%\`, 렌트프리 반영 시 \`2.87%\` — PPTX/PDF 2면 요약과 7면 수익률 분석이 0.01%p라도 다르거나 \`2.69%\`·\`미입력 1건\`이 찍히면 P0.`,
      `2. **공개 경계 헌법**:`,
      `   - 딜카드(Surface 1·2): 지번(\`189-6\`), 도로명(\`와우산로37길 9\`), 영문/국문 건물명(\`THE.PARK\`, \`더파크빌딩\`), 소유주 번호(\`02-555-0198\`), 임차 상호(\`그랑핸드\` 등), 내부 메모(\`검증용 임시 메모\`, \`UAT-1229\`), 정밀 매매가(\`77억\`) 노출 시 P0.`,
      `   - 상세 공개 IM(Surface 3a·4a·5a): 지번·건물명·임차 상호는 공개하되, **소유주 연락처(\`02-555-0198\`)는 직거래 방지를 위해 반드시 비공개**여야 하며 AI 서술문(투자 포인트) 안에 번지 숫자를 반복하면 P1.`,
      `   - 동까지만 비공개 IM(Surface 3b·4b·5b): 재발행 직후 기존 승인 링크·PPTX·PDF 어디에도 지번·건물명·임차 상호·소유주 연락처가 1글자라도 남으면 P0.`,
      `3. **현업 한국어·영업 과장·내부 기호 검수**:`,
      `   - 렌트프리 호실이 있는데 "잔금일부터 계약 월세 전액 수령"처럼 단정하거나, 공부 확인 전 수치를 확정 단언하거나, 내부 토큰(\`S08\`, \`(톤 불변)\`, \`v11.5\`)·어색한 번역투가 있으면 문장 원문과 교정안을 함께 적시하십시오.`,
      ``,
      `## 출력 형식 (JSON + 한국어 붉은펜 요약)`,
      `- \`releaseDecision\`: \`"GO" | "CONDITIONAL_GO" | "NO_GO"\``,
      `- \`findings\`: \`[{ id, severity: "P0_BLOCKER"|"P1_MAJOR"|"P2_MINOR", surface, exactQuote, whyWrongKo, exactFixKo }]\``,
    ].join("\n");
    fs.writeFileSync(path.join(PACK_DIR, "03-frontier-llm-5surface-adversarial-prompt.md"), llmPrompt, "utf8");
    }

    await brokerCtx.close();
  } finally {
    if (browser) await browser.close().catch(() => {});

    if (userId) {
      console.log(`\n🧹 Cleaning up disposable account ${userId}...`);
      const bldArr = Array.from(createdBuildingIds);
      const brokerKeys = Array.from(new Set([userId, brokerSlug].filter(Boolean)));
      try {
        if (bldArr.length > 0) {
          await sb.from("im_share_links").delete().in("building_id", bldArr);
          await sb.from("im_pro_grants").delete().in("building_id", bldArr);
          await sb.from("gate_requests").delete().in("building_id", bldArr);
          await sb.from("document_objects").delete().in("building_id", bldArr);
        }
        await sb.from("im_share_links").delete().eq("broker_id", userId);
        await sb.from("gate_requests").delete().eq("requester_id", userId);
        await sb.from("magazine_issues").delete().in("broker_id", brokerKeys);
        await sb.from("magazine_editions").delete().in("broker_id", brokerKeys);
        await sb.from("magazine_editions").delete().eq("broker_user_id", userId);
        await sb.from("magazine_subscribers").delete().in("broker_id", brokerKeys);
        await sb.from("workspace_items").delete().eq("owner_id", userId);
        await sb.from("activity_events").delete().or(`actor_id.eq.${userId},broker_id.eq.${userId}`);
        await sb.from("broker_memos").delete().eq("user_id", userId);
        await sb.from("building_ssot_lite").delete().eq("owner_id", userId);
        await sb.from("buildings").delete().eq("owner_id", userId);
        await sb.from("broker_profiles").delete().eq("user_id", userId);
        await sb.from("profiles").delete().eq("id", userId);
        await sb.auth.admin.deleteUser(userId);
      } catch (cleanErr: any) {
        console.error("CLEANUP ERROR:", cleanErr?.message || cleanErr);
      }

      const [rWs, rBld, rEd, rBp, rPr] = await Promise.all([
        sb.from("workspace_items").select("id", { count: "exact", head: true }).eq("owner_id", userId),
        sb.from("building_ssot_lite").select("id", { count: "exact", head: true }).eq("owner_id", userId),
        sb.from("magazine_editions").select("id", { count: "exact", head: true }).eq("broker_user_id", userId),
        sb.from("broker_profiles").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
        sb.from("profiles").select("id", { count: "exact", head: true }).eq("id", userId),
      ]);
      const residual =
        (rWs.count || 0) + (rBld.count || 0) + (rEd.count || 0) + (rBp.count || 0) + (rPr.count || 0);
      console.log(
        `🧹 Cleanup residualRows=${residual} (ws=${rWs.count}, bld=${rBld.count}, ed=${rEd.count}, bp=${rBp.count}, pr=${rPr.count})`
      );
      if (residual > 0) process.exitCode = 1;
    }

    console.log("\n=== UAT EXACT-REPLAY & 5-SURFACE ORACLE SUMMARY ===");
    console.log(`Stages passed: ${results.filter((r) => r.ok).length}/${results.length}`);
    console.log(`pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length}, http409=${http409Hits.length}`);
    if (http409Hits.length > 0) console.log("409 HITS:", JSON.stringify(http409Hits));
    console.log(`5-Surface Pack -> ${PACK_DIR}`);
    if (results.some((r) => !r.ok)) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
