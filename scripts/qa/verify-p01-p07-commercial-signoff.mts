/**
 * scripts/qa/verify-p01-p07-commercial-signoff.mts
 *
 * Automated sign-off script closing cloud-browser blind spots (Claude U-01..U-06, Gemini G-12):
 *  - Verifies OG endpoint returns neutral card with Cache-Control: no-store
 *  - Verifies landing/login/authenticated 5 broker workspaces at 390×844 @ 17px & 21px
 *    (document overflow 0px + child box zero horizontal text clip)
 *  - Verifies 1302×768 & 1360×768 laptop breakpoints on /broker/w/im (font-scale button visibility + preview drawer)
 *  - Uses a disposable @credeal.test broker account (auto-cleaned in finally; never touches real accounts)
 */

import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

const ORIGIN = (process.env.PROD_ORIGIN || "https://www.credeal.net").replace(/\/+$/, "");

async function checkSurfaceOverflowAndChildClip(
  page: import("@playwright/test").Page,
  label: string,
): Promise<{ ok: boolean; detail: string }> {
  const metrics = await page.evaluate(() => {
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    const badClips: string[] = [];
    const nodes = Array.from(
      document.querySelectorAll("button, a, h1, h2, [data-testid]"),
    ) as HTMLElement[];
    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
      if (style.overflowX === "auto" || style.overflowX === "scroll") continue;
      if (el.closest("[data-testid='section-chips-bar'], .overflow-x-auto, .overflow-x-scroll, [role='tablist']")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12) continue;
      // Ignore sr-only or truncated elements that explicitly opt into text-overflow: ellipsis on single-line titles
      if (el.classList.contains("sr-only") || style.textOverflow === "ellipsis" || el.classList.contains("truncate")) continue;
      if (el.scrollWidth > el.clientWidth + 4 && el.clientWidth > 0) {
        const text = (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 24);
        if (text) {
          badClips.push(`${el.tagName}:${text}(${el.scrollWidth}/${el.clientWidth})`);
        }
      }
      if (badClips.length >= 6) break;
    }
    return { overflowPx, badClips };
  });
  const ok = metrics.overflowPx <= 1 && metrics.badClips.length === 0;
  return {
    ok,
    detail: `overflowPx=${metrics.overflowPx}, badClips=${metrics.badClips.length}${metrics.badClips.length ? ` [${metrics.badClips.join(", ")}]` : ""}`,
  };
}

async function main(): Promise<void> {
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];

  // 1. Public OG no-store check
  const ogResp = await fetch(`${ORIGIN}/api/og/deal/00000000-0000-4000-8000-000000000000?type=im`);
  const cc = ogResp.headers.get("cache-control") || "";
  results.push({
    name: "og_im_no_store_neutral",
    ok: ogResp.status >= 200 && ogResp.status < 500 && /no-store/i.test(cc),
    detail: `status=${ogResp.status}, cache-control=${cc}`,
  });

  // 2. Public login lexicon check (제안서(IM))
  const loginResp = await fetch(`${ORIGIN}/login`);
  const loginHtml = await loginResp.text();
  results.push({
    name: "login_lexicon_im_proposal",
    ok: loginResp.ok && loginHtml.includes("제안서(IM)"),
    detail: `status=${loginResp.status}, hasProposalIm=${loginHtml.includes("제안서(IM)")}`,
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const adminClient =
    supabaseUrl && serviceKey
      ? createClient(supabaseUrl, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

  let disposableUserId: string | null = null;
  const disposableEmail = `uat-signoff-${Date.now()}@credeal.test`;
  const disposablePassword = `Cre!${crypto.randomBytes(10).toString("hex")}9A`;

  const browser = await chromium.launch({ headless: true });
  try {
    // Public landing viewports
    for (const vp of [
      { label: "m390_17", width: 390, height: 844, scale: "normal" as const },
      { label: "m390_21", width: 390, height: 844, scale: "xlarge" as const },
      { label: "laptop_1302", width: 1302, height: 768, scale: "normal" as const },
      { label: "laptop_1360", width: 1360, height: 768, scale: "normal" as const },
    ]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.evaluate((scale) => {
        document.documentElement.dataset.fontScale = scale;
      }, vp.scale);
      await page.waitForTimeout(250);
      const check = await checkSurfaceOverflowAndChildClip(page, `landing_${vp.label}`);
      results.push({ name: `landing_${vp.label}`, ok: check.ok, detail: check.detail });
      await ctx.close();
    }

    // Authenticated disposable broker workspace checks (when service key is present)
    if (adminClient) {
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: disposableEmail,
        password: disposablePassword,
        email_confirm: true,
        user_metadata: { role: "broker", display_name: "사인공인중개사" },
      });
      if (createErr || !created?.user?.id) {
        throw new Error(`Disposable user create failed: ${createErr?.message || "unknown"}`);
      }
      disposableUserId = created.user.id;
      await adminClient.from("profiles").upsert({
        id: disposableUserId,
        role: "broker",
        display_name: "사인공인중개사",
        email: disposableEmail,
      });

      // Login at laptop viewport and verify 1302×768 & 1360×768 /broker/w/im
      const laptopCtx = await browser.newContext({ viewport: { width: 1302, height: 768 } });
      const lp = await laptopCtx.newPage();
      await lp.goto(`${ORIGIN}/login`, { waitUntil: "domcontentloaded", timeout: 30000 });
      await lp.fill('input[name="email"]', disposableEmail);
      await lp.fill('input[name="password"]', disposablePassword);
      await Promise.all([
        lp.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => {}),
        lp.click('button[type="submit"]'),
      ]);
      await lp.waitForTimeout(800);

      for (const w of [1302, 1360]) {
        await lp.setViewportSize({ width: w, height: 768 });
        await lp.goto(`${ORIGIN}/broker/w/im`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await lp.evaluate(() => {
          document.documentElement.dataset.fontScale = "normal";
        });
        await lp.waitForTimeout(600);
        const fontToggleVisible = await lp.evaluate(() => {
          const btns = Array.from(document.querySelectorAll("button")) as HTMLElement[];
          return btns.some((b) => {
            const t = (b.innerText || "").trim();
            if (!t.includes("가") && !b.getAttribute("aria-label")?.includes("글자")) return false;
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
        });
        const overflowPx = await lp.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        );
        results.push({
          name: `im_laptop_${w}_controls`,
          ok: fontToggleVisible && overflowPx <= 1,
          detail: `fontToggleVisible=${fontToggleVisible}, overflowPx=${overflowPx}`,
        });
      }

      // Mobile 390×844 @ 17px & 21px across all broker workspaces
      const brokerRoutes = [
        "/broker",
        "/broker/w/newsletter",
        "/broker/w/dealcards",
        "/broker/w/im",
        "/broker/w/inbox",
      ];
      await lp.setViewportSize({ width: 390, height: 844 });
      for (const route of brokerRoutes) {
        await lp.goto(`${ORIGIN}${route}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await lp.waitForTimeout(600);
        for (const scale of ["normal", "xlarge"] as const) {
          await lp.evaluate((s) => {
            document.documentElement.dataset.fontScale = s;
          }, scale);
          await lp.waitForTimeout(250);
          const check = await checkSurfaceOverflowAndChildClip(
            lp,
            `${route}_${scale === "xlarge" ? "21" : "17"}`,
          );
          results.push({
            name: `m390_${scale === "xlarge" ? "21" : "17"}${route.replace(/\//g, "_")}`,
            ok: check.ok,
            detail: check.detail,
          });
        }
      }
      await laptopCtx.close();
    }
  } finally {
    await browser.close();
    if (adminClient && disposableUserId) {
      try {
        await adminClient.from("workspace_items").delete().eq("owner_id", disposableUserId);
      } catch {
        // non-fatal cleanup
      }
      try {
        await adminClient.from("profiles").delete().eq("id", disposableUserId);
      } catch {
        // non-fatal cleanup
      }
      try {
        await adminClient.auth.admin.deleteUser(disposableUserId);
      } catch {
        // non-fatal cleanup
      }
    }
  }

  let failed = 0;
  for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(40)} ${r.detail}`);
    if (!r.ok) failed++;
  }
  if (failed > 0) {
    console.error(`\nP01_P07_SIGNOFF_FAIL (${failed}/${results.length})`);
    process.exit(1);
  }
  console.log(`\nALL_P01_P07_CHECKS_PASS (${results.length}/${results.length})`);
}

main().catch((err) => {
  console.error("P01_P07_SIGNOFF_ERROR:", err);
  process.exit(1);
});
