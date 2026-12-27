/**
 * @file scripts/qa/deliverable-visual-pack.mts
 * @description Track A-1: 4-Deliverable High-Res Visual & Real-PPTX Editorial Design Council Pack
 *              (`npm run qa:deliverables:visual-pack`).
 *
 * Strictly isolated disposable broker (`e2e-vis-a1-<ts>@credeal.test`, `CC-05` compliant,
 * 100% fictionalized deal data, zero real user PII, guaranteed `finally` purge with `residualRows === 0`).
 *
 * Outputs -> `.data/qa-deliverables-visual-pack/` (never committed, Rule 84):
 *   - sheet-V1-newsletter-reader.png   (6 cells: daily/weekly/monthly × desktop 1280 & mobile 390 17px/21px + charts/strip)
 *   - sheet-V2-dealcard-and-og.png     (6 cells: dc-A/dc-B × Kakao OG 800×400, 390×760 17px, 390×844 21px)
 *   - sheet-V3-web-im-3postures.png    (9 cells: im-A/im-B/im-DEV × cover/detail/senior 21px)
 *   - sheet-V4a-pptx-income.png        (all actual downloaded .pptx slides for im-A via PowerPoint COM -> PNG)
 *   - sheet-V4b-pptx-owner.png         (all actual downloaded .pptx slides for im-B via PowerPoint COM -> PNG)
 *   - sheet-V4c-pptx-dev.png           (all actual downloaded .pptx slides for im-DEV via PowerPoint COM -> PNG)
 *   - sheet-V4-real-pptx-overview.png  (9-cell overview: 3 key slides × 3 postures)
 *   - visual-metrics.json & evidence-visual.md
 *   - prompt-claude-editorial-art-director.md
 *   - prompt-chatgpt-broker-buyer-trust.md
 *   - prompt-gemini-multimodal-geometry.md
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import AdmZip from "adm-zip";
import dotenv from "dotenv";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { composeContactSheetPng } from "./council-pack/contact-sheet";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const ROOT = process.cwd();
const BASE = (process.env.CREDEAL_BASE_URL || "https://www.credeal.net").replace(/\/$/, "");
const OUT_DIR = path.resolve(ROOT, ".data/qa-deliverables-visual-pack");
const CELLS_DIR = path.join(OUT_DIR, "cells");
const PPTX_DIR = path.join(OUT_DIR, "pptx");
const SQM_PER_PY = 3.305785;

interface PairSpec {
  key: "A" | "B";
  label: string;
  memo: string;
  blindNeedles: string[];
  ownerPhone: string;
  im: {
    address: string;
    buildingName: string;
    gfaSqm: number;
    landAreaSqm: number;
    askingPriceManwon: number;
    investmentPosture: string;
    floorsAbove: number;
    floorsBelow: number;
    rentRoll: Array<Record<string, unknown>>;
  };
}

const PAIRS: readonly PairSpec[] = [
  {
    key: "A",
    label: "임대수익형 · 다층 임차 · 전세·렌트프리 혼합",
    memo:
      "서울 영등포구 당산동1가 72-1 금강빌딩 / 매매 98억 / 대지 145평 연면적 520평 / 지하1층~지상5층 / 1층 카페 보증금 1억 월세 650만 렌트프리 1개월 / 2층 학원 보증금 5천 월세 420만 / 3층 의원 전세 4억 / 4~5층 사무실 보증금 6천 월세 480만 / 당산역 도보 4분 / 소유주 010-7777-1212",
    blindNeedles: ["72-1", "금강빌딩", "010-7777-1212"],
    ownerPhone: "010-7777-1212",
    im: {
      address: "서울특별시 영등포구 당산동1가 72-1",
      buildingName: "금강빌딩",
      gfaSqm: Math.round(520 * SQM_PER_PY * 10) / 10,
      landAreaSqm: Math.round(145 * SQM_PER_PY * 10) / 10,
      askingPriceManwon: 980000,
      investmentPosture: "core_income",
      floorsAbove: 5,
      floorsBelow: 1,
      rentRoll: [
        { id: "a1", floor: "1F", unit: "1층", tenant: "카페", businessType: "카페", areaPyeong: 90, depositManwon: 10000, monthlyRentManwon: 650, rentFreeMonths: 1, status: "occupied" },
        { id: "a2", floor: "2F", unit: "2층", tenant: "학원", businessType: "학원", areaPyeong: 90, depositManwon: 5000, monthlyRentManwon: 420, status: "occupied" },
        { id: "a3", floor: "3F", unit: "3층", tenant: "의원", businessType: "의원", areaPyeong: 90, depositManwon: 40000, monthlyRentManwon: 0, status: "jeonse" },
        { id: "a4", floor: "4~5F", unit: "4~5층", tenant: "사무실", businessType: "사무실", areaPyeong: 180, depositManwon: 6000, monthlyRentManwon: 480, status: "occupied" },
      ],
    },
  },
  {
    key: "B",
    label: "사옥형 · 잔금 시 전층 명도",
    memo:
      "서울 강남구 역삼동 832-7 한빛타워 / 매매 230억 / 대지 210평 연면적 980평 / 지하2층~지상8층 / 잔금 시 전층 명도 / 사옥용 즉시 입주 가능 / 강남역 도보 6분 / 주차 12대 / 소유주 010-5555-3434",
    blindNeedles: ["832-7", "한빛타워", "010-5555-3434"],
    ownerPhone: "010-5555-3434",
    im: {
      address: "서울특별시 강남구 역삼동 832-7",
      buildingName: "한빛타워",
      gfaSqm: Math.round(980 * SQM_PER_PY * 10) / 10,
      landAreaSqm: Math.round(210 * SQM_PER_PY * 10) / 10,
      askingPriceManwon: 2300000,
      investmentPosture: "owner_occupier",
      floorsAbove: 8,
      floorsBelow: 2,
      rentRoll: [],
    },
  },
];

const DEV_IM = {
  label: "개발·밸류애드형 · 역세권 코너 신축부지",
  address: "서울특별시 마포구 대흥동 12-41",
  buildingName: "",
  gfaSqm: 198.3,
  landAreaSqm: Math.round(100 * SQM_PER_PY * 10) / 10,
  askingPriceManwon: 780000,
  investmentPosture: "development",
  floorsAbove: 2,
  floorsBelow: 0,
};

const PPTX_POISON_TOKENS = ["NaN", "undefined", "[object Object]", "TEST-PRIVATE-", "QA-SECRET-"];

interface VisualMetric {
  cellId: string;
  sheet: "V1" | "V2" | "V3";
  title: string;
  url: string;
  viewport: string;
  fontScale: string;
  overflowPx: number;
  boxOverflowCount: number;
  rootFontPx: number;
  sub14TextCount: number;
  minFontPx: number | null;
  brokenImageCount: number;
  blindLeakHits: string[];
  trustLineStickyOverlapPx?: number | null;
  trustLineBottomPx?: number | null;
  stickyCtaTopPx?: number | null;
  stickyCtaHeightPx?: number | null;
  doubleSeparatorHits?: number;
  duplicateWalkHits?: number;
  imDisclosedAddressOk?: boolean;
  imDisclosedOwnerPhoneOk?: boolean;
  cadastralState?: "image" | "editorial_fallback" | "absent";
  webImLocationGrades?: Record<string, string>;
}

interface PptxAuditResult {
  key: "income" | "owner" | "dev";
  label: string;
  filePath: string;
  bytes: number;
  pptxSlideCount: number;
  previewSlideCount: number | null;
  slideCountParityOk: boolean | null;
  locationGradeParityOk: boolean | null;
  rentFreeParityOk: boolean | null;
  pngCount: number;
  poisonTokens: string[];
  brokenGlyphs: string[];
  sheetFile: string;
}

interface BrokerSession {
  userId: string;
  email: string;
  slug: string;
  buildingIds: Set<string>;
  ctx: BrowserContext | null;
  page: Page | null;
}

async function waitSettled(page: Page, loops = 14): Promise<void> {
  for (let i = 0; i < loops; i++) {
    const busy = await page
      .evaluate(() => /불러오는 중|목록 확인 중|확인 중\.\.\./.test(document.body?.innerText || ""))
      .catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(550);
}

async function computePixelDiffRatio(pathA: string, pathB: string): Promise<number> {
  const [imgA, imgB] = await Promise.all([
    sharp(pathA).resize(390, 760, { fit: "fill" }).raw().toBuffer(),
    sharp(pathB).resize(390, 760, { fit: "fill" }).raw().toBuffer(),
  ]);
  const channels = Math.floor(imgA.length / (390 * 760));
  const pixels = 390 * 760;
  let diffPixels = 0;
  for (let i = 0; i < pixels; i++) {
    const off = i * channels;
    const dr = Math.abs((imgA[off] ?? 0) - (imgB[off] ?? 0));
    const dg = Math.abs((imgA[off + 1] ?? 0) - (imgB[off + 1] ?? 0));
    const db = Math.abs((imgA[off + 2] ?? 0) - (imgB[off + 2] ?? 0));
    if (dr + dg + db > 24) diffPixels += 1;
  }
  return Math.round((diffPixels / pixels) * 1000) / 10;
}

async function loadArchitecturalPhotoFixtureJpeg(
  fixturePngPath: string | null,
): Promise<Buffer | null> {
  if (!fixturePngPath) return null;
  if (fs.existsSync(fixturePngPath)) {
    return sharp(fixturePngPath)
      .resize({ width: 1200, height: 1600, fit: "cover" })
      .jpeg({ quality: 88 })
      .toBuffer();
  }
  return null;
}

async function loginContext(params: {
  browser: Browser;
  sb: SupabaseClient;
  email: string;
  viewport: { width: number; height: number };
}): Promise<{ ctx: BrowserContext; page: Page }> {
  const { data, error } = await params.sb.auth.admin.generateLink({
    type: "magiclink",
    email: params.email,
    options: { redirectTo: `${BASE}/auth/callback?next=/broker` },
  });
  if (error || !data?.properties?.hashed_token) {
    throw new Error(`generateLink failed: ${error?.message ?? "no token"}`);
  }
  const ctx = await params.browser.newContext({
    viewport: params.viewport,
    deviceScaleFactor: 2,
    locale: "ko-KR",
  });
  const page = await ctx.newPage();
  const verifyUrl = `${BASE}/auth/callback?token_hash=${encodeURIComponent(
    data.properties.hashed_token,
  )}&type=magiclink&next=/broker`;
  await page.goto(verifyUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
  await waitSettled(page);
  if (page.url().includes("/login")) {
    throw new Error(`login failed: redirected to ${page.url()}`);
  }
  return { ctx, page };
}

async function createBroker(
  sb: SupabaseClient,
  browser: Browser,
  tag: string,
  displayName: string,
): Promise<BrokerSession> {
  const ts = Date.now();
  const email = `e2e-vis-a1-${tag}-${ts}@credeal.test`;
  const { data, error } = await sb.auth.admin.createUser({
    email,
    password: `VisA1!${ts}Aa`,
    email_confirm: true,
    user_metadata: { role: "broker" },
  });
  if (error || !data?.user?.id) throw new Error(`createUser failed: ${error?.message ?? "no id"}`);
  const session: BrokerSession = {
    userId: data.user.id,
    email,
    slug: "",
    buildingIds: new Set(),
    ctx: null,
    page: null,
  };
  await sb
    .from("profiles")
    .upsert(
      { id: session.userId, role: "broker", display_name: displayName, company: "", phone: "" },
      { onConflict: "id" },
    );
  const { ctx, page } = await loginContext({
    browser,
    sb,
    email,
    viewport: { width: 1440, height: 900 },
  });
  session.ctx = ctx;
  session.page = page;
  const profPayload = {
    display_name: displayName,
    company: "가상골든빌딩중개법인",
    representative_name: displayName,
    office_reg_number: "11560-2026-99901",
    office_address: "서울특별시 영등포구 국제금융로 10",
    phone: "02-555-0101",
    tagline: "서울 중소형 빌딩 전담",
  };
  let res = await page.request.put(`${BASE}/api/broker/profile`, { data: profPayload });
  if (res.status() === 405) res = await page.request.patch(`${BASE}/api/broker/profile`, { data: profPayload });
  if (res.status() >= 400) await page.request.post(`${BASE}/api/broker/profile`, { data: profPayload });
  const { data: bp } = await sb
    .from("broker_profiles")
    .select("slug")
    .eq("user_id", session.userId)
    .maybeSingle();
  session.slug = (bp as { slug?: string } | null)?.slug || session.userId;
  console.log(`🆕 disposable broker ${tag}: ${email}`);
  return session;
}

async function cleanupUser(
  sb: SupabaseClient,
  userId: string,
  brokerSlug: string,
  buildingIds: Set<string>,
): Promise<number> {
  const bldArr = Array.from(buildingIds);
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
  } catch (err) {
    console.error("CLEANUP ERROR:", err);
  }
  const counts = await Promise.all([
    sb.from("workspace_items").select("id", { count: "exact", head: true }).eq("owner_id", userId),
    sb.from("building_ssot_lite").select("id", { count: "exact", head: true }).eq("owner_id", userId),
    sb.from("magazine_editions").select("id", { count: "exact", head: true }).eq("broker_user_id", userId),
    sb.from("broker_profiles").select("user_id", { count: "exact", head: true }).eq("user_id", userId),
    sb.from("profiles").select("id", { count: "exact", head: true }).eq("id", userId),
  ]);
  return counts.reduce((acc, c) => acc + (c.count ?? 0), 0);
}

async function applyReaderFontScale(page: Page, scale: "normal" | "xlarge"): Promise<void> {
  await page.evaluate((s) => {
    const magScale = s === "xlarge" ? "xlarge" : "base";
    try {
      window.localStorage.setItem("credeal-reader-font-scale-v1", s);
      window.localStorage.setItem("credeal-font-scale", s);
      window.localStorage.setItem("cre_mag_font_scale", magScale);
    } catch {
      // ignore
    }
    document.documentElement.dataset.fontScale = s;
    document.documentElement.setAttribute("data-reader-scale", magScale);
    if (s === "xlarge") {
      document.documentElement.style.fontSize = "21px";
    } else {
      document.documentElement.style.fontSize = "17px";
    }
    try {
      window.dispatchEvent(new CustomEvent("credeal:reader-font-scale-change", { detail: s }));
    } catch {
      // ignore
    }
  }, scale);
  await page.waitForTimeout(260);
}

async function probeDomVisualMetrics(
  page: Page,
  options: {
    checkBlindNeedles?: readonly string[];
    checkTrustLineOverlap?: boolean;
    checkWebImCtaOverlap?: "none" | "bottom";
    checkImDisclosure?: { addressLot: string; ownerPhone: string };
  },
): Promise<{
  overflowPx: number;
  boxOverflowCount: number;
  rootFontPx: number;
  sub14TextCount: number;
  minFontPx: number | null;
  brokenImageCount: number;
  blindLeakHits: string[];
  trustLineStickyOverlapPx: number | null;
  trustLineBottomPx: number | null;
  stickyCtaTopPx: number | null;
  stickyCtaHeightPx: number | null;
  doubleSeparatorHits: number;
  duplicateWalkHits: number;
  imDisclosedAddressOk?: boolean;
  imDisclosedOwnerPhoneOk?: boolean;
  cadastralState: "image" | "editorial_fallback" | "absent";
  webImLocationGrades?: Record<string, string>;
}> {
  return page.evaluate((opts) => {
    const overflowPx = Math.max(
      0,
      Math.round(document.documentElement.scrollWidth - window.innerWidth),
    );
    const rootFontPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

    // Box-level horizontal overflow probe (catches nested cards/tables overflowing their own border box)
    let boxOverflowCount = 0;
    const boxCandidates = Array.from(
      document.querySelectorAll<HTMLElement>(
        'dl, dd, section, header, footer, button, [data-testid*="statutory"], [data-testid*="trustline"], [data-testid*="cadastral-fallback"]',
      ),
    );
    for (const box of boxCandidates) {
      const cs = getComputedStyle(box);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
      if (box.closest(".sr-only")) continue;
      if (cs.overflowX === "auto" || cs.overflowX === "scroll" || cs.overflowX === "hidden") continue;
      if (cs.textOverflow === "ellipsis") continue;
      const rect = box.getBoundingClientRect();
      if (rect.width <= 4 || rect.height <= 4) continue;
      if (box.scrollWidth > box.clientWidth + 3) {
        boxOverflowCount += 1;
      }
    }

    let sub14TextCount = 0;
    let minFontPx: number | null = null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = (node.nodeValue || "").trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "noscript") continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
      if (el.closest(".sr-only")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const px = Number.parseFloat(cs.fontSize) || 16;
      if (minFontPx === null || px < minFontPx) minFontPx = Math.round(px * 10) / 10;
      if (px < 13.8) sub14TextCount += 1;
    }

    const imgs = Array.from(document.querySelectorAll("img"));
    const brokenImageCount = imgs.filter((img) => {
      const cs = getComputedStyle(img);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
      const rect = img.getBoundingClientRect();
      return rect.width > 8 && rect.height > 8 && img.complete && img.naturalWidth === 0;
    }).length;

    const bodyText = document.body?.innerText || "";
    const html = document.documentElement.innerHTML || "";
    const blindLeakHits = (opts.checkBlindNeedles ?? []).filter(
      (n) => bodyText.includes(n) || html.includes(n),
    );

    let trustLineStickyOverlapPx: number | null = null;
    let trustLineBottomPx: number | null = null;
    let stickyCtaTopPx: number | null = null;
    let stickyCtaHeightPx: number | null = null;
    if (opts.checkTrustLineOverlap) {
      const trustEl = document.querySelector<HTMLElement>('[data-testid="public-dealcard-trustline"]');
      const ctaEl = document.querySelector<HTMLElement>('[data-testid="public-dealcard-sticky-cta"]');
      if (trustEl && ctaEl) {
        const tRect = trustEl.getBoundingClientRect();
        const cRect = ctaEl.getBoundingClientRect();
        trustLineBottomPx = Math.round(tRect.bottom);
        stickyCtaTopPx = Math.round(cRect.top);
        stickyCtaHeightPx = Math.round(cRect.height);
        trustLineStickyOverlapPx = Math.max(0, Math.round(tRect.bottom - cRect.top));
      }
    } else if (opts.checkWebImCtaOverlap) {
      const ctaEl = document.querySelector<HTMLElement>('[data-testid="floating-action-bar"]');
      if (ctaEl) {
        const cRect = ctaEl.getBoundingClientRect();
        stickyCtaTopPx = Math.round(cRect.top);
        stickyCtaHeightPx = Math.round(cRect.height);
        if (opts.checkWebImCtaOverlap === "bottom") {
          const contactEl = document.querySelector<HTMLElement>('[data-testid="mobile-im-section-10_contact"]');
          if (contactEl) {
            const tRect = contactEl.getBoundingClientRect();
            trustLineBottomPx = Math.round(tRect.bottom);
            trustLineStickyOverlapPx = Math.max(0, Math.round(tRect.bottom - cRect.top));
          } else {
            trustLineStickyOverlapPx = 0;
          }
        } else {
          trustLineStickyOverlapPx = 0;
        }
      }
    }

    const webImLocationGrades: Record<string, string> = {};
    const locSec =
      document.querySelector<HTMLElement>('[data-testid="mobile-im-location-signal-grid"]') ||
      document.querySelector<HTMLElement>('[data-testid="mobile-im-section-04_location"]') ||
      document.body;
    if (locSec) {
      const locText = (locSec.innerText || "").replace(/\s+/g, " ");
      for (const axis of ["역세권 · 도보", "도로 · 광역망", "배후 · 상권수요", "권역 지가 · 시장"]) {
        const escaped = axis.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const m = locText.match(new RegExp(`${escaped}\\s*(우수|양호|보통)`));
        if (m?.[1]) webImLocationGrades[axis] = m[1];
      }
    }

    const doubleSeparatorHits = (bodyText.match(/\.\s*·\s*|·\s*·/g) || []).length;
    const duplicateWalkHits = (bodyText.match(/도보\s*\d+분\s*도보권/g) || []).length;

    let imDisclosedAddressOk: boolean | undefined;
    let imDisclosedOwnerPhoneOk: boolean | undefined;
    if (opts.checkImDisclosure) {
      imDisclosedAddressOk = bodyText.includes(opts.checkImDisclosure.addressLot);
      imDisclosedOwnerPhoneOk = bodyText.includes(opts.checkImDisclosure.ownerPhone);
    }

    let cadastralState: "image" | "editorial_fallback" | "absent" = "absent";
    if (document.querySelector('[data-testid="mobile-im-cadastral-fallback"]')) {
      cadastralState = "editorial_fallback";
    } else if (document.querySelector('[data-testid="mobile-im-cadastral-map"] img')) {
      cadastralState = "image";
    }

    return {
      overflowPx,
      boxOverflowCount,
      rootFontPx,
      sub14TextCount,
      minFontPx,
      brokenImageCount,
      blindLeakHits,
      trustLineStickyOverlapPx,
      trustLineBottomPx,
      stickyCtaTopPx,
      stickyCtaHeightPx,
      doubleSeparatorHits,
      duplicateWalkHits,
      imDisclosedAddressOk,
      imDisclosedOwnerPhoneOk,
      cadastralState,
      ...(Object.keys(webImLocationGrades).length > 0 ? { webImLocationGrades } : {}),
    };
  }, options);
}

async function createAndPublishDealcard(
  sb: SupabaseClient,
  s: BrokerSession,
  memo: string,
): Promise<{ row: any; buildingId: string; publicUrl: string }> {
  const page = s.page!;
  await page.goto(`${BASE}/broker/w/dealcards`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
  await waitSettled(page);
  const ta = page.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
  await ta.waitFor({ state: "visible", timeout: 15_000 });
  await ta.click();
  await ta.fill(memo);
  await page.waitForTimeout(500);
  const genBtn = page
    .locator('[data-testid="dealcard-generate-from-memo-btn"], button:has-text("메모로 딜카드 초안 만들기")')
    .first();
  if (await genBtn.isDisabled().catch(() => false)) {
    await ta.press("End");
    await page.keyboard.type(" ");
    await page.waitForTimeout(500);
  }
  await genBtn.click();
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || "";
        if (/만드는 중/.test(t)) return false;
        return Array.from(document.querySelectorAll("button")).some(
          (b) =>
            /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/.test((b.textContent || "").trim()) &&
            !b.hasAttribute("disabled"),
        );
      },
      { timeout: 60_000 },
    )
    .catch(() => {});
  await page.waitForFunction(() => !/저장 중/.test(document.body?.innerText || ""), { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(1800);

  const openAirlock = page.getByRole("button", { name: /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/ }).first();
  if (await openAirlock.isVisible().catch(() => false)) {
    await openAirlock.click();
    await page.waitForTimeout(900);
  }
  for (let i = 0; i < 2; i++) {
    const fix = page.locator('button:has-text("안전한 문구로 바꾸기"), button:has-text("다시 저장")').first();
    if (await fix.isVisible().catch(() => false)) {
      await fix.click().catch(() => {});
      await page.waitForTimeout(1200);
    }
  }
  const copyBtn = page.locator('[data-testid="presend-copy-btn"]:not([disabled])').first();
  if (await copyBtn.isVisible().catch(() => false)) {
    await copyBtn.click().catch(() => {});
    await page.locator('[data-testid="presend-published-url-box"]').first().waitFor({ state: "visible", timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(800);
  }

  const { data: row } = await sb
    .from("workspace_items")
    .select("id, building_id, legacy_id, title, published_at, draft_payload, published_snapshot")
    .eq("owner_id", s.userId)
    .eq("kind", "dealcard")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const r = row as any;
  const buildingId = String(r?.building_id || r?.legacy_id || r?.id || "");
  if (r?.building_id) s.buildingIds.add(r.building_id);
  const pub = (r?.published_snapshot || {}) as Record<string, unknown>;
  const draft = (r?.draft_payload || {}) as Record<string, unknown>;
  const publicUrl =
    (typeof pub.publicUrl === "string" && pub.publicUrl) ||
    (typeof draft.publicUrl === "string" && draft.publicUrl) ||
    `${BASE}/dc/${buildingId}`;
  return { row: r, buildingId, publicUrl };
}

async function createPublishedIm(
  sb: SupabaseClient,
  s: BrokerSession,
  input: Record<string, unknown>,
  fromDealcardId: string | null,
  fixturePhotoPath: string | null,
): Promise<{ buildingId: string; docId: string; shareToken: string; previewSlideCount: number | null }> {
  const page = s.page!;
  let buildingId = "";
  if (fromDealcardId) {
    const handoff = await page.request.post(`${BASE}/api/broker/workspace/im/from-dealcard`, {
      data: { dealcardId: fromDealcardId },
      timeout: 90_000,
    });
    const hj = (await handoff.json().catch(() => ({}))) as { buildingId?: string; im?: { buildingId?: string } };
    buildingId = hj?.buildingId || hj?.im?.buildingId || fromDealcardId;
    if (buildingId) s.buildingIds.add(buildingId);
  } else {
    const draft = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
      data: { ...input },
      timeout: 150_000,
    });
    const dj = (await draft.json().catch(() => ({}))) as { buildingId?: string };
    if (dj?.buildingId) {
      buildingId = dj.buildingId;
      s.buildingIds.add(buildingId);
    }
  }

  const jpeg = await loadArchitecturalPhotoFixtureJpeg(fixturePhotoPath);
  let photos: Array<{ url: string; caption: string }> = [];
  if (buildingId && jpeg) {
    const up = await page.request.post(`${BASE}/api/broker/im/upload-photo`, {
      multipart: { buildingId, file: { name: "exterior.jpg", mimeType: "image/jpeg", buffer: jpeg } },
    });
    const uj = (await up.json().catch(() => ({}))) as { url?: string };
    if (uj?.url) photos = [{ url: uj.url, caption: "건물 외관" }];
  }

  const qg = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
    data: {
      ...(buildingId ? { buildingId } : {}),
      ...input,
      publishStatus: "published",
      ...(photos.length ? { photos } : {}),
    },
    timeout: 150_000,
  });
  const qj = (await qg.json().catch(() => ({}))) as {
    buildingId?: string;
    docId?: string;
    documentId?: string;
    shareToken?: string;
    error?: string;
  };
  if (qg.status() >= 400) {
    throw new Error(`quick-generate failed (${qg.status()}): ${qj?.error || "unknown"}`);
  }
  if (qj?.buildingId) {
    buildingId = qj.buildingId;
    s.buildingIds.add(buildingId);
  }
  let shareToken = qj?.shareToken || "";
  if (!shareToken && buildingId) {
    const sl = await page.request.post(`${BASE}/api/broker/share-link`, {
      data: { buildingId, kind: "im" },
    });
    const slj = (await sl.json().catch(() => ({}))) as { token?: string; shareToken?: string };
    shareToken = slj?.token || slj?.shareToken || "";
  }

  const { data: docRow } = await sb
    .from("document_objects")
    .select("id")
    .eq("building_id", buildingId)
    .in("document_type", ["im_lite", "mobile_im"])
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const docId = String(qj?.docId || qj?.documentId || (docRow as { id?: string } | null)?.id || "");

  // Measure Web IM Workspace 발표자료 preview slide count
  let previewSlideCount: number | null = null;
  await page
    .goto(`${BASE}/broker/w/im?buildingId=${encodeURIComponent(buildingId)}`, {
      waitUntil: "networkidle",
      timeout: 45_000,
    })
    .catch(() => {});
  await waitSettled(page);
  const pptxTab = page.locator('[aria-label="IM 미리보기 방식"] button:has-text("발표자료")').first();
  if (await pptxTab.isVisible().catch(() => false)) {
    const tabText = (await pptxTab.innerText().catch(() => "")).trim();
    const m = tabText.match(/(\d+)\s*면/);
    if (m) previewSlideCount = Number(m[1]);
  }

  return { buildingId, docId, shareToken, previewSlideCount };
}

function writePrompts(outDir: string, generatedAt: string): void {
  const header = `# CREDEAL Track A — 산출물 4종 고해상도 지면·실PPTX 편집 아트디렉션 심의 의뢰
- 기준 시각: ${generatedAt}
- 카피·헌법 기준선 동결(Copy Freeze): 본 라운드는 **문장 생성 로직을 흔들지 않고**, 고객에게 실제로 전달되는 **지면 디자인·타이포그래피·여백 리듬·차트/지도/폴백·PPTX 대면 브리핑 완성도**만 심사합니다.
- 첨부 파일 (7장 + 계측 보고서):
  1. \`sheet-V1-newsletter-reader.png\` (부동산뉴스 독자 뷰 일간·주간·월간 × PC 1280 · 인앱 390×760 17px · 시니어 390×844 21px + 월간 차트/전광판)
  2. \`sheet-V2-dealcard-and-og.png\` (공개 블라인드 딜카드 dc-A·dc-B × 카톡 OG 800×400 · 인앱 17px · 시니어 21px)
  3. \`sheet-V3-web-im-3postures.png\` (승인 Web IM 3대 포스처 임대수익형·사옥형·개발형 × 표지/상세/시니어 21px)
  4. \`sheet-V4a-pptx-income.png\` (실제 다운로드 PPTX 전 슬라이드 — 임대수익형, PowerPoint COM 실렌더링 1920×1080)
  5. \`sheet-V4b-pptx-owner.png\` (실제 다운로드 PPTX 전 슬라이드 — 사옥형)
  6. \`sheet-V4c-pptx-dev.png\` (실제 다운로드 PPTX 전 슬라이드 — 개발형)
  7. \`sheet-V4-real-pptx-overview.png\` (3대 포스처 핵심 슬라이드 9면 요약판)
  8. \`evidence-visual.md\` (DOM 폰트·넘침·겹침·PPTX 면수 파리티 계측표)
- 도메인 헌법 §1 v1.1 참고: **딜카드(/dc)는 100% 블라인드, 승인 Web IM·PPTX Basic IM은 지번·건물명·지적도·소유주 연락처 기본 상세 공개**(선택형 숨기기 토글 제공)가 대표 승인 정본입니다.

반드시 순수 JSON 하나만 반환하세요 (스키마 \`cre-deliverable-art-direction/1.0\`):
\`\`\`json
{
  "schemaVersion": "cre-deliverable-art-direction/1.0",
  "provider": "claude|chatgpt|gemini",
  "scores5": {
    "V1_typographyAndHierarchy": 1.0,
    "V2_whitespaceAndDensityRhythm": 1.0,
    "V3_senior17_21pxGeometryZeroOverlap": 1.0,
    "V4_chartsMapsAndFallbackCraft": 1.0,
    "V5_pptxClientBriefingPolish": 1.0
  },
  "nonCompensatoryMin5": 1.0,
  "readyToAdvanceToTrackB": false,
  "topVisualFixes": [
    {
      "rank": 1,
      "surface": "V1|V2|V3|V4a|V4b|V4c",
      "cellOrSlide": "예: V2-2 / pptx-s06",
      "severity": "critical|major|minor",
      "issueKo": "실제 캡처 픽셀에서 관측된 시각 결함",
      "exactCssOrPptxFixKo": "구체적 여백·폰트·정렬·레이아웃 수정 지시"
    }
  ]
}
\`\`\`
`;

  fs.writeFileSync(
    path.join(outDir, "prompt-claude-editorial-art-director.md"),
    `${header}\n## 역할: 수석 편집 아트 디렉터 (Claude)\n- 중점 심사 축: 한국어 행간·자간·어절 줄바꿈(\`break-keep\`), 제목-본문-캡션 위계, 프라이빗 뱅킹/경제지 수준의 여백 리듬, 과도한 테두리·배지·박스 중첩 절제.\n- 특히 \`sheet-V1\` 뉴스레터 전광판/차트, \`sheet-V3\` Web IM 섹션 리듬, \`sheet-V4a~c\` 실PPTX 표·타이포 품격을 깐깐하게 평가하세요.\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(outDir, "prompt-chatgpt-broker-buyer-trust.md"),
    `${header}\n## 역할: 50~70대 자산가 & 22년차 전담 중개팀장 독해성 심사역 (ChatGPT)\n- 중점 심사 축: 카톡 인앱 첫 3초 스캔성, 매매가·수익률·법정 표시사항의 시각적 신뢰감, 고객 대면 미팅에서 \`PPTX\` 슬라이드를 노트북/태블릿으로 넘길 때의 설득력과 군더더기 부재.\n- 실제 고객에게 이 화면/파일을 그대로 보냈을 때 민망하거나 헷갈리는 지면 결함을 우선순위대로 지목하세요.\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(outDir, "prompt-gemini-multimodal-geometry.md"),
    `${header}\n## 역할: 멀티모달 픽셀·기하 검수관 (Gemini)\n- 중점 심사 축: \`17px\` 표준 vs \`21px\` 아주크게 확대 시 줄바꿈 붕괴·말줄임 잘림·박스 겹침(특히 하단 스티키 CTA vs 법정 표시사항)·차트 라벨 충돌·지적도/사진 종횡비 왜곡·PPTX 텍스트 박스 넘침 정밀 검출.\n- \`evidence-visual.md\`의 수치와 실제 픽셀을 교차 검증해 미세 기하 결함을 모두 보고하세요.\n`,
    "utf8",
  );
}

async function main(): Promise<void> {
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  fs.mkdirSync(CELLS_DIR, { recursive: true });
  fs.mkdirSync(PPTX_DIR, { recursive: true });

  const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const sessions: BrokerSession[] = [];
  const metrics: VisualMetric[] = [];
  const pptxAudits: PptxAuditResult[] = [];
  let browser: Browser | null = null;
  let exitWithError = false;

  try {
    // ── 1) Load latest verified neutral buyer ensembles for daily(gbd), weekly(mapo), monthly(songpa) ──
    const nlRows: Array<{ cadence: "daily" | "weekly" | "monthly"; region: string; row: any }> = [];
    for (const spec of [
      { cadence: "daily" as const, region: "gbd" },
      { cadence: "weekly" as const, region: "mapo" },
      { cadence: "monthly" as const, region: "songpa" },
    ]) {
      const { data } = await sb
        .from("newsletter_master_ensembles")
        .select("cadence, period_key, region_key, audience_role, tone_stance, headline, briefing_bullets, unit_issues_snapshot, monthly_charts, grounding_context, verified_at")
        .eq("cadence", spec.cadence)
        .eq("region_key", spec.region)
        .eq("audience_role", "buyer")
        .eq("tone_stance", "neutral")
        .eq("quality_status", "verified")
        .order("verified_at", { ascending: false })
        .limit(1);
      if (!data?.[0]) throw new Error(`Missing verified ensemble for ${spec.cadence}/${spec.region}`);
      nlRows.push({ cadence: spec.cadence, region: spec.region, row: data[0] });
    }

    browser = await chromium.launch({ headless: true });
    const brokerA = await createBroker(sb, browser, "a", "김도윤");
    sessions.push(brokerA);
    const brokerB = await createBroker(sb, browser, "b", "이서연");
    sessions.push(brokerB);

    // ── 2) V1: Publish live daily/weekly/monthly reader views on disposable brokerA & capture 6 cells ──
    const v1Cells: Record<string, string> = {};
    const publishAndOpenNlUrl = async (nl: { cadence: "daily" | "weekly" | "monthly"; region: string; row: any }): Promise<string> => {
      const page = brokerA.page!;
      let marketDataStrip: unknown = null;
      if (typeof nl.row.grounding_context === "string" && nl.row.grounding_context.trim().startsWith("{")) {
        try {
          const parsed = JSON.parse(nl.row.grounding_context);
          if (parsed?.marketDataStrip && Array.isArray(parsed.marketDataStrip.rows)) {
            marketDataStrip = parsed.marketDataStrip;
          }
        } catch {
          // ignore
        }
      }
      const draftRes = await page.request.post(`${BASE}/api/magazine/editions/draft`, {
        data: { edition_type: nl.cadence, format: "full" },
      });
      const draftJson = (await draftRes.json().catch(() => ({}))) as any;
      const editionId = String(draftJson?.edition?.id || draftJson?.id || "");
      if (!editionId) {
        throw new Error(
          `Failed to create newsletter draft for ${nl.cadence} (HTTP ${draftRes.status()}): ${JSON.stringify(draftJson).slice(0, 300)}`,
        );
      }

      const content = {
        kind: nl.cadence,
        cadence: nl.cadence,
        region_key: nl.region,
        headline: nl.row.headline,
        briefing: Array.isArray(nl.row.briefing_bullets) ? nl.row.briefing_bullets.join("\n") : "",
        briefing_bullets: Array.isArray(nl.row.briefing_bullets) ? nl.row.briefing_bullets : [],
        unit_issues: Array.isArray(nl.row.unit_issues_snapshot) ? nl.row.unit_issues_snapshot : [],
        unitIssues: Array.isArray(nl.row.unit_issues_snapshot) ? nl.row.unit_issues_snapshot : [],
        monthly_charts: Array.isArray(nl.row.monthly_charts) ? nl.row.monthly_charts : [],
        monthlyCharts: Array.isArray(nl.row.monthly_charts) ? nl.row.monthly_charts : [],
        marketDataStrip,
        market_data_strip: marketDataStrip,
        top_news: [],
        broker: {
          name: "김도윤",
          company: "가상골든빌딩중개법인",
          representativeName: "김도윤",
          officeRegNumber: "11560-2026-99901",
          officeAddress: "서울특별시 영등포구 국제금융로 10",
          phone: "02-555-0101",
        },
      };
      const patchRes = await page.request.patch(`${BASE}/api/magazine/editions`, {
        data: { id: editionId, title: nl.row.headline, content },
      });
      if (patchRes.status() >= 400) {
        const errText = await patchRes.text().catch(() => "");
        throw new Error(`Newsletter PATCH failed (${patchRes.status()}): ${errText.slice(0, 300)}`);
      }
      const pubRes = await page.request.post(`${BASE}/api/magazine/editions/${editionId}/publish`, {
        data: { skipEmail: true, dryRun: true },
      });
      const pubJson = (await pubRes.json().catch(() => ({}))) as any;
      if (pubRes.status() >= 400 || pubJson?.ok === false) {
        throw new Error(
          `Newsletter publish failed for ${nl.cadence} (HTTP ${pubRes.status()}): ${JSON.stringify(pubJson).slice(0, 300)}`,
        );
      }
      let issueDate = String(
        pubJson?.issue_date || pubJson?.issueDate || pubJson?.published_date || "",
      );
      if (!issueDate) {
        const { data: issueRow } = await sb
          .from("magazine_issues")
          .select("issue_date")
          .eq("broker_id", brokerA.slug)
          .order("issue_date", { ascending: false })
          .limit(1)
          .maybeSingle();
        issueDate = String((issueRow as { issue_date?: string } | null)?.issue_date || new Date().toISOString().slice(0, 10));
      }
      const targetUrl = `${BASE}/magazine/${brokerA.slug}/${issueDate}?_v=${Date.now()}`;
      console.log(`   ↳ published ${nl.cadence} (${nl.region}) -> ${targetUrl} (HTTP ${pubRes.status()})`);
      return targetUrl;
    };

    const incogDeskCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, locale: "ko-KR" });
    const incogDeskPage = await incogDeskCtx.newPage();
    const incogMobCtx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "ko-KR" });
    const incogMobPage = await incogMobCtx.newPage();

    const captureV1 = async (page: Page, cellId: string, title: string, fontScale: "normal" | "xlarge") => {
      const notPublished = await page
        .evaluate(() => /아직 발행되지 않은 매거진입니다/.test(document.body?.innerText || ""))
        .catch(() => false);
      if (notPublished) {
        throw new Error(`[${cellId}] rendered '아직 발행되지 않은 매거진입니다' instead of live edition`);
      }
      const outPath = path.join(CELLS_DIR, `${cellId}.png`);
      await page.screenshot({ path: outPath, fullPage: false });
      const m = await probeDomVisualMetrics(page, {});
      const vp = page.viewportSize()!;
      metrics.push({ cellId, sheet: "V1", title, url: page.url(), viewport: `${vp.width}x${vp.height}`, fontScale, ...m });
      console.log(`📸 [${cellId}] ${title} | overflow=${m.overflowPx}px sub14=${m.sub14TextCount} brokenImg=${m.brokenImageCount}`);
      return outPath;
    };

    // Daily (gbd)
    const dailyUrl = await publishAndOpenNlUrl(nlRows[0]!);
    await incogDeskPage.goto(dailyUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(incogDeskPage);
    if (await incogDeskPage.evaluate(() => /아직 발행되지 않은/.test(document.body?.innerText || ""))) {
      await incogDeskPage.waitForTimeout(1500);
      await incogDeskPage.reload({ waitUntil: "networkidle", timeout: 30_000 }).catch(() => {});
      await waitSettled(incogDeskPage);
    }
    await applyReaderFontScale(incogDeskPage, "normal");
    v1Cells.v1_1 = await captureV1(incogDeskPage, "V1-1-daily-desk-1280", "일간(강남·서초) PC 1280×900", "normal");
    await incogDeskPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await incogDeskPage.waitForTimeout(450);
    v1Cells.v1_6 = await captureV1(incogDeskPage, "V1-6-desk-footer-statutory", "PC 하단 법정표시·구독 카드", "normal");

    await incogMobPage.setViewportSize({ width: 390, height: 760 });
    await incogMobPage.goto(dailyUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(incogMobPage);
    await applyReaderFontScale(incogMobPage, "normal");
    v1Cells.v1_2 = await captureV1(incogMobPage, "V1-2-daily-kakao-390x760-17px", "일간 인앱 390×760 (17px)", "normal");

    // Weekly (mapo) @ 390×844 21px senior
    const weeklyUrl = await publishAndOpenNlUrl(nlRows[1]!);
    await incogMobPage.setViewportSize({ width: 390, height: 844 });
    await incogMobPage.goto(weeklyUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(incogMobPage);
    await applyReaderFontScale(incogMobPage, "xlarge");
    v1Cells.v1_3 = await captureV1(incogMobPage, "V1-3-weekly-senior-390x844-21px", "주간(마포) 시니어 390×844 (21px)", "xlarge");

    // Monthly (songpa) @ 390×760 17px top + scrolled charts/strip
    const monthlyUrl = await publishAndOpenNlUrl(nlRows[2]!);
    await incogMobPage.setViewportSize({ width: 390, height: 760 });
    await incogMobPage.goto(monthlyUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(incogMobPage);
    await applyReaderFontScale(incogMobPage, "normal");
    await incogMobPage.evaluate(() => window.scrollTo(0, 0));
    await incogMobPage.waitForTimeout(300);
    v1Cells.v1_4 = await captureV1(incogMobPage, "V1-4-monthly-cover-390x760-17px", "월간(송파) 표지 390×760 (17px)", "normal");

    await incogMobPage.evaluate(() => {
      const stripEl =
        document.querySelector('[data-testid="market-data-strip-v12"]') ||
        document.querySelector('[data-testid="market-data-strip-box"]');
      if (stripEl) {
        const y = stripEl.getBoundingClientRect().top + window.scrollY - 24;
        window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
      } else {
        const target = Math.max(
          850,
          Math.round((document.documentElement.scrollHeight - window.innerHeight) * 0.62),
        );
        window.scrollTo({ top: target, behavior: "instant" });
      }
    });
    await incogMobPage.waitForTimeout(550);
    v1Cells.v1_5 = await captureV1(incogMobPage, "V1-5-monthly-charts-strip-390x760", "월간 전광판·차트 390×760 (스크롤)", "normal");
    const v1Diff = await computePixelDiffRatio(v1Cells.v1_4, v1Cells.v1_5);
    console.log(`   ↳ V1-4 vs V1-5 pixelDiff = ${v1Diff}% (require >= 10%)`);
    if (v1Diff < 10) {
      throw new Error(`V1-5 monthly charts/strip scroll crop did not differ enough from V1-4 (${v1Diff}% < 10%)`);
    }

    // ── 3) Create Pair A & Pair B DealCards + Pair A/B/DEV IMs ──
    console.log("🃏 Creating Pair A & B dealcards...");
    const dcA = await createAndPublishDealcard(sb, brokerA, PAIRS[0]!.memo);
    const dcB = await createAndPublishDealcard(sb, brokerB, PAIRS[1]!.memo);

    // ── 4) V2: DealCard OG PNG + Mobile 390×760(17px) + 390×844(17/21px) + TrustLine Overlap Gate ──
    const v2Cells: Record<string, string> = {};
    const captureOgPng = async (buildingId: string, cellId: string): Promise<string> => {
      const ogUrl = `${BASE}/api/og/deal/${encodeURIComponent(buildingId)}/kakao-v2`;
      const res = await fetch(ogUrl, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`OG fetch failed (${res.status}): ${ogUrl}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const outPath = path.join(CELLS_DIR, `${cellId}.png`);
      await sharp(buf).png().toFile(outPath);
      console.log(`📸 [${cellId}] Kakao OG ${buf.byteLength}B (${ogUrl})`);
      return outPath;
    };

    const captureDealcard = async (
      publicUrl: string,
      cellId: string,
      title: string,
      vp: { width: number; height: number },
      fontScale: "normal" | "xlarge",
      needles: readonly string[],
      scrollBottom: boolean,
    ): Promise<string> => {
      await incogMobPage.setViewportSize(vp);
      await incogMobPage.goto(publicUrl, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
      await waitSettled(incogMobPage);
      await applyReaderFontScale(incogMobPage, fontScale);
      if (scrollBottom) {
        await incogMobPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await incogMobPage.waitForTimeout(350);
      }
      const outPath = path.join(CELLS_DIR, `${cellId}.png`);
      await incogMobPage.screenshot({ path: outPath, fullPage: false });
      const m = await probeDomVisualMetrics(incogMobPage, {
        checkBlindNeedles: needles,
        checkTrustLineOverlap: true,
      });
      metrics.push({ cellId, sheet: "V2", title, url: publicUrl, viewport: `${vp.width}x${vp.height}`, fontScale, ...m });
      console.log(
        `📸 [${cellId}] ${title} | overflow=${m.overflowPx}px overlap=${m.trustLineStickyOverlapPx}px (trustB=${m.trustLineBottomPx}, ctaT=${m.stickyCtaTopPx}) leaks=[${m.blindLeakHits.join(",")}]`,
      );
      return outPath;
    };

    v2Cells.v2_1 = await captureOgPng(dcA.buildingId, "V2-1-dcA-kakao-og");
    v2Cells.v2_2 = await captureDealcard(dcA.publicUrl, "V2-2-dcA-390x760-17px", "dc-A 인앱 390×760 (17px)", { width: 390, height: 760 }, "normal", PAIRS[0]!.blindNeedles, false);
    v2Cells.v2_3 = await captureDealcard(dcA.publicUrl, "V2-3-dcA-390x844-21px", "dc-A 시니어 390×844 (21px 하단)", { width: 390, height: 844 }, "xlarge", PAIRS[0]!.blindNeedles, true);
    v2Cells.v2_4 = await captureOgPng(dcB.buildingId, "V2-4-dcB-kakao-og");
    v2Cells.v2_5 = await captureDealcard(dcB.publicUrl, "V2-5-dcB-390x844-17px", "dc-B 표준 390×844 (17px 첫화면)", { width: 390, height: 844 }, "normal", PAIRS[1]!.blindNeedles, false);
    v2Cells.v2_6 = await captureDealcard(dcB.publicUrl, "V2-6-dcB-390x844-21px", "dc-B 시니어 390×844 (21px 하단)", { width: 390, height: 844 }, "xlarge", PAIRS[1]!.blindNeedles, true);

    // ── 5) Create & Publish IM-A (real photo), IM-B (real photo), IM-DEV (0-photo clean path) ──
    console.log("🏢 Creating IM-A (income), IM-B (owner), IM-DEV (development, 0 photos)...");
    const artifactFixtureDir = "C:/Users/User/.gemini/antigravity/brain/6f19b32f-36fc-4a86-a2e7-0c747e8a3e84";
    const imA = await createPublishedIm(
      sb,
      brokerA,
      PAIRS[0]!.im,
      dcA.buildingId,
      path.resolve(artifactFixtureDir, "im_fixture_income.png"),
    );
    const imB = await createPublishedIm(
      sb,
      brokerB,
      PAIRS[1]!.im,
      dcB.buildingId,
      path.resolve(artifactFixtureDir, "im_fixture_hq.png"),
    );
    const imDev = await createPublishedIm(sb, brokerA, DEV_IM, null, null);

    // ── 6) V3: Web IM 3 Postures × 3 Crops (9 cells) ──
    const v3Cells: string[] = [];
    const scrollToSectionId = async (page: Page, sectionId: string, fallbackRatio: number) => {
      await page.evaluate(
        ({ id, ratio }) => {
          const sec =
            document.getElementById(id) ||
            document.querySelector(`[data-section-id="${id}"]`) ||
            document.querySelector(`[data-testid="mobile-im-section-${id}"]`);
          if (sec) {
            const y = sec.getBoundingClientRect().top + window.scrollY - 88;
            window.scrollTo({ top: Math.max(0, y), behavior: "instant" });
          } else {
            window.scrollTo({ top: Math.round(document.body.scrollHeight * ratio), behavior: "instant" });
          }
        },
        { id: sectionId, ratio: fallbackRatio },
      );
      await page.waitForTimeout(550);
    };

    const captureImPosture = async (
      tag: string,
      info: { buildingId: string; shareToken: string },
      midSectionId: string,
      midLabel: string,
      thirdSectionId: string,
      thirdLabel: string,
      disclosure?: { addressLot: string; ownerPhone: string },
    ) => {
      const url = `${BASE}/im-lite/${encodeURIComponent(info.buildingId)}?token=${encodeURIComponent(info.shareToken)}`;
      await incogMobPage.setViewportSize({ width: 390, height: 844 });
      await incogMobPage.goto(url, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
      await waitSettled(incogMobPage);
      await applyReaderFontScale(incogMobPage, "normal");
      await incogMobPage.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await incogMobPage.waitForTimeout(400);

      const c1 = path.join(CELLS_DIR, `V3-${tag}1-cover-17px.png`);
      await incogMobPage.screenshot({ path: c1, fullPage: false });
      const m1 = await probeDomVisualMetrics(incogMobPage, { checkImDisclosure: disclosure, checkWebImCtaOverlap: "none" });
      metrics.push({ cellId: `V3-${tag}1`, sheet: "V3", title: `${tag} 표지·6-KPI (17px)`, url, viewport: "390x844", fontScale: "normal", ...m1 });
      console.log(`📸 [V3-${tag}1] overflow=${m1.overflowPx}px boxOv=${m1.boxOverflowCount} sub14=${m1.sub14TextCount} dblSep=${m1.doubleSeparatorHits} dupWalk=${m1.duplicateWalkHits} cad=${m1.cadastralState} addrOk=${m1.imDisclosedAddressOk} phoneOk=${m1.imDisclosedOwnerPhoneOk}`);

      await scrollToSectionId(incogMobPage, midSectionId, 0.45);
      const c2 = path.join(CELLS_DIR, `V3-${tag}2-${midSectionId}-17px.png`);
      await incogMobPage.screenshot({ path: c2, fullPage: false });
      const m2 = await probeDomVisualMetrics(incogMobPage, { checkWebImCtaOverlap: "none" });
      metrics.push({ cellId: `V3-${tag}2`, sheet: "V3", title: `${tag} ${midLabel} (17px)`, url, viewport: "390x844", fontScale: "normal", ...m2 });
      const diff12 = await computePixelDiffRatio(c1, c2);
      console.log(`📸 [V3-${tag}2] ${midLabel} | diffVsCover=${diff12}% overflow=${m2.overflowPx}px boxOv=${m2.boxOverflowCount}`);
      if (diff12 < 15) {
        throw new Error(`V3-${tag}2 (${midSectionId}) pixelDiff vs cover too low (${diff12}% < 15%)`);
      }

      await applyReaderFontScale(incogMobPage, "xlarge");
      if (thirdSectionId === "10_contact") {
        await incogMobPage.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
        await incogMobPage.waitForTimeout(450);
      } else {
        await scrollToSectionId(incogMobPage, thirdSectionId, 0.85);
      }
      const c3 = path.join(CELLS_DIR, `V3-${tag}3-${thirdSectionId}-21px.png`);
      await incogMobPage.screenshot({ path: c3, fullPage: false });
      const m3 = await probeDomVisualMetrics(incogMobPage, {
        checkWebImCtaOverlap: thirdSectionId === "10_contact" ? "bottom" : "none",
      });
      metrics.push({ cellId: `V3-${tag}3`, sheet: "V3", title: `${tag} ${thirdLabel} (21px 시니어)`, url, viewport: "390x844", fontScale: "xlarge", ...m3 });
      console.log(`📸 [V3-${tag}3] ${thirdLabel} (21px) | overflow=${m3.overflowPx}px boxOv=${m3.boxOverflowCount} overlap=${m3.trustLineStickyOverlapPx ?? 0}px sub14=${m3.sub14TextCount} cad=${m3.cadastralState}`);

      v3Cells.push(c1, c2, c3);
    };

    await captureImPosture("A", imA, "06_rentroll", "임대차·수익률", "05_land", "토지·지적도·법정", {
      addressLot: "72-1",
      ownerPhone: "010-7777-1212",
    });
    await captureImPosture("B", imB, "04_location", "입지·개요", "10_contact", "법정·연락처", {
      addressLot: "832-7",
      ownerPhone: "010-5555-3434",
    });
    await captureImPosture("D", imDev, "05_land", "토지·용적률 800%", "10_contact", "법정·연락처", {
      addressLot: "12-41",
      ownerPhone: "02-555-0101",
    });

    await incogDeskCtx.close();
    await incogMobCtx.close();

    // ── 7) V4: Download Real `.pptx` Binaries + ZIP Audit + PowerPoint COM -> 1920×1080 PNG ──
    console.log("📑 Downloading actual PPTX binaries for im-A, im-B, im-DEV...");
    const pptxSpecs = [
      { key: "income" as const, label: "임대수익형 (im-A)", session: brokerA, info: imA, sheetFile: "sheet-V4a-pptx-income.png" },
      { key: "owner" as const, label: "사옥형 (im-B)", session: brokerB, info: imB, sheetFile: "sheet-V4b-pptx-owner.png" },
      { key: "dev" as const, label: "개발형 (im-DEV)", session: brokerA, info: imDev, sheetFile: "sheet-V4c-pptx-dev.png" },
    ];
    const comJobs: Array<{ pptxPath: string; outDir: string; spec: (typeof pptxSpecs)[number] }> = [];

    for (const spec of pptxSpecs) {
      const q = new URLSearchParams({ direct: "1" });
      if (spec.info.docId) q.set("doc_id", spec.info.docId);
      const url = `${BASE}/api/public/im-lite/${encodeURIComponent(spec.info.buildingId)}/pptx?${q.toString()}`;
      const res = await spec.session.page!.request.get(url, { timeout: 120_000 });
      if (res.status() !== 200) {
        const errText = await res.text().catch(() => "");
        throw new Error(`PPTX download failed for ${spec.key} (${res.status()}): ${errText.slice(0, 300)}`);
      }
      const buf = await res.body();
      if (buf.length < 1000 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        throw new Error(`Downloaded PPTX is not a valid ZIP/PPTX for ${spec.key} (${buf.length}B)`);
      }
      const pptxPath = path.join(PPTX_DIR, `im-${spec.key}.pptx`);
      const outDir = path.join(PPTX_DIR, spec.key);
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(pptxPath, buf);
      comJobs.push({ pptxPath, outDir, spec });
    }

    const batchJsonPath = path.join(PPTX_DIR, "_batch.json");
    fs.writeFileSync(
      batchJsonPath,
      JSON.stringify(comJobs.map((j) => ({ pptxPath: j.pptxPath, outDir: j.outDir })), null, 2),
      "utf8",
    );

    console.log("🖥️  Rendering actual PPTX slides via PowerPoint COM -> PyMuPDF 1920×1080 PNG...");
    const psScript = path.resolve(ROOT, "scripts/qa/export-im-pptx-com.ps1");
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psScript, "-BatchJson", batchJsonPath, "-Width", "1920", "-Height", "1080"],
      { stdio: "inherit", timeout: 180_000 },
    );

    const webImGradesByPosture: Record<"income" | "owner" | "dev", Record<string, string>> = {
      income: metrics.find((m) => m.cellId === "V3-A1")?.webImLocationGrades ?? {},
      owner: metrics.find((m) => m.cellId === "V3-B1")?.webImLocationGrades ?? {},
      dev: metrics.find((m) => m.cellId === "V3-D1")?.webImLocationGrades ?? {},
    };

    const overviewSlides: string[] = [];
    for (const job of comJobs) {
      const zip = new AdmZip(job.pptxPath);
      const slideEntries = zip
        .getEntries()
        .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
        .sort((a, b) => a.entryName.localeCompare(b.entryName, undefined, { numeric: true }));
      const poisonTokens: string[] = [];
      const brokenGlyphs: string[] = [];
      let allDeckPlainText = "";
      for (const e of slideEntries) {
        const xml = e.getData().toString("utf8");
        const plain = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g))
          .map((m) => m[1])
          .join(" ")
          .replace(/\u00a0/g, " ")
          .replace(/\s+/g, " ");
        allDeckPlainText += ` ${plain}`;
        for (const t of PPTX_POISON_TOKENS) {
          if (xml.includes(t)) poisonTokens.push(`${e.entryName}:${t}`);
        }
        if (xml.includes("☒") || xml.includes("\ufffd")) {
          brokenGlyphs.push(e.entryName);
        }
      }

      const expectedGrades = webImGradesByPosture[job.spec.key];
      const pptxGrades: Record<string, string> = {};
      for (const axis of ["역세권 · 도보", "도로 · 광역망", "배후 · 상권수요", "권역 지가 · 시장"]) {
        const escaped = axis.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const gm = allDeckPlainText.match(new RegExp(`${escaped}\\s*(우수|양호|보통)`));
        if (gm?.[1]) pptxGrades[axis] = gm[1];
      }
      const gradeAxes = Object.keys(expectedGrades);
      const locationGradeParityOk =
        gradeAxes.length === 0
          ? null
          : gradeAxes.every((ax) => pptxGrades[ax] === expectedGrades[ax]);
      const rentFreeParityOk =
        job.spec.key === "income"
          ? allDeckPlainText.includes("렌트프리 1개월") &&
            allDeckPlainText.includes("렌트프리 반영 시")
          : null;

      const pngFiles = fs
        .readdirSync(job.outDir)
        .filter((f) => /^pptx-s\d+\.png$/i.test(f))
        .sort()
        .map((f) => path.join(job.outDir, f));

      await composeContactSheetPng({
        cells: pngFiles.map((pngPath) => ({ pngPath })),
        outFile: path.join(OUT_DIR, job.spec.sheetFile),
        columns: 3,
        cellWidth: 640,
        cellHeight: 360,
        gapPx: 14,
      });

      if (pngFiles.length > 0) overviewSlides.push(pngFiles[0]!);
      if (pngFiles.length > 2) overviewSlides.push(pngFiles[Math.floor(pngFiles.length / 2)]!);
      if (pngFiles.length > 1) overviewSlides.push(pngFiles[pngFiles.length - 1]!);

      const bytes = fs.statSync(job.pptxPath).size;
      const parityOk =
        job.spec.info.previewSlideCount === null
          ? null
          : job.spec.info.previewSlideCount === slideEntries.length;
      pptxAudits.push({
        key: job.spec.key,
        label: job.spec.label,
        filePath: path.relative(ROOT, job.pptxPath),
        bytes,
        pptxSlideCount: slideEntries.length,
        previewSlideCount: job.spec.info.previewSlideCount,
        slideCountParityOk: parityOk,
        locationGradeParityOk,
        rentFreeParityOk,
        pngCount: pngFiles.length,
        poisonTokens,
        brokenGlyphs,
        sheetFile: job.spec.sheetFile,
      });
      console.log(
        `📊 PPTX [${job.spec.key}] slides=${slideEntries.length} preview=${job.spec.info.previewSlideCount ?? "?"} parity=${parityOk} locGradeParity=${locationGradeParityOk} rentFreeParity=${rentFreeParityOk} pngs=${pngFiles.length} poison=[${poisonTokens.join(",")}] brokenGlyphs=[${brokenGlyphs.join(",")}]`,
      );
    }

    // ── 8) Compose all 4 main contact sheets ──
    await composeContactSheetPng({
      cells: [v1Cells.v1_1, v1Cells.v1_2, v1Cells.v1_3, v1Cells.v1_4, v1Cells.v1_5, v1Cells.v1_6].map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-V1-newsletter-reader.png"),
      columns: 3,
      cellWidth: 520,
      cellHeight: 760,
    });
    await composeContactSheetPng({
      cells: [v2Cells.v2_1, v2Cells.v2_2, v2Cells.v2_3, v2Cells.v2_4, v2Cells.v2_5, v2Cells.v2_6].map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-V2-dealcard-and-og.png"),
      columns: 3,
      cellWidth: 520,
      cellHeight: 780,
    });
    await composeContactSheetPng({
      cells: v3Cells.map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-V3-web-im-3postures.png"),
      columns: 3,
      cellWidth: 420,
      cellHeight: 844,
    });
    await composeContactSheetPng({
      cells: overviewSlides.map((pngPath) => ({ pngPath })),
      outFile: path.join(OUT_DIR, "sheet-V4-real-pptx-overview.png"),
      columns: 3,
      cellWidth: 640,
      cellHeight: 360,
    });

    const generatedAt = new Date().toISOString();
    fs.writeFileSync(
      path.join(OUT_DIR, "visual-metrics.json"),
      JSON.stringify({ schemaVersion: "cre-track-a-visual-pack/1.0", generatedAt, baseUrl: BASE, metrics, pptxAudits }, null, 2),
      "utf8",
    );

    const evidenceMd = [
      "# CREDEAL Track A-4 — 산출물 4종 지면·실PPTX 계측 보고서",
      `- 생성 시각: ${generatedAt}`,
      `- 실서버 기준: ${BASE}`,
      `- 데이터 격리: 100% 가상화 일회용 계정 (\`CC-05\` 준수, 종료 즉시 전량 삭제)`,
      "",
      "## 1. 웹 산출물 DOM·기하 계측표 (`V1 뉴스레터` · `V2 딜카드` · `V3 Web IM`)",
      "| Cell | Sheet | 설명 | Viewport | Scale | Overflow | BoxOv | MinFont | `<14px` | BrokenImg | Overlap | StickyH | DblSep | DupWalk | Cadastral | Leak |",
      "|:---|:---:|:---|:---|:---|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---|:---|",
      ...metrics.map(
        (m) =>
          `| \`${m.cellId}\` | ${m.sheet} | ${m.title} | ${m.viewport} | ${m.fontScale} | ${m.overflowPx}px | ${m.boxOverflowCount ?? 0} | ${m.minFontPx ?? "-"}px | ${m.sub14TextCount} | ${m.brokenImageCount} | ${m.trustLineStickyOverlapPx ?? 0}px | ${m.stickyCtaHeightPx ? `${m.stickyCtaHeightPx}px` : "-"} | ${m.doubleSeparatorHits ?? 0} | ${m.duplicateWalkHits ?? 0} | ${m.cadastralState ?? "-"} | ${m.blindLeakHits.join(",") || "-"} |`,
      ),
      "",
      "## 2. 실제 다운로드 PPTX 바이너리 · 슬라이드 수 · 입지등급 · 렌트프리 파리티",
      "| 포스처 | 파일 크기 | 실PPTX 면수 | 웹 미리보기 면수 | 면수 일치 | 입지등급 일치 | 렌트프리 일치 | PNG 수 | Poison | 깨진 글리프 | 시트 파일 |",
      "|:---|---:|---:|---:|:---:|:---:|:---:|---:|:---|:---|:---|",
      ...pptxAudits.map(
        (p) =>
          `| ${p.label} | ${Math.round(p.bytes / 1024).toLocaleString()}KB | ${p.pptxSlideCount} | ${p.previewSlideCount ?? "-"} | ${p.slideCountParityOk === null ? "-" : p.slideCountParityOk ? "PASS" : "MISMATCH"} | ${p.locationGradeParityOk === null ? "-" : p.locationGradeParityOk ? "PASS" : "MISMATCH"} | ${p.rentFreeParityOk === null ? "-" : p.rentFreeParityOk ? "PASS" : "MISMATCH"} | ${p.pngCount} | ${p.poisonTokens.join(",") || "0"} | ${p.brokenGlyphs.join(",") || "0"} | \`${p.sheetFile}\` |`,
      ),
      "",
    ].join("\n");
    fs.writeFileSync(path.join(OUT_DIR, "evidence-visual.md"), evidenceMd, "utf8");

    writePrompts(OUT_DIR, generatedAt);

    // ── 9) Summary & hard assertions ──
    const overflowHits = metrics.filter((m) => m.overflowPx > 0).length;
    const boxOverflowHits = metrics.filter((m) => (m.boxOverflowCount ?? 0) > 0).length;
    const blindLeaks = metrics.filter((m) => m.blindLeakHits.length > 0).length;
    const overlapHits = metrics.filter((m) => (m.trustLineStickyOverlapPx ?? 0) > 0).length;
    const webImStickyOver92Hits = metrics.filter(
      (m) => m.sheet === "V3" && typeof m.stickyCtaHeightPx === "number" && m.stickyCtaHeightPx > 92,
    ).length;
    const sub14Hits = metrics.filter((m) => m.sub14TextCount > 0).length;
    const pptxParityMismatches = pptxAudits.filter((p) => p.slideCountParityOk === false).length;
    const locationGradeParityMismatches = pptxAudits.filter((p) => p.locationGradeParityOk === false).length;
    const rentFreeParityMismatches = pptxAudits.filter((p) => p.rentFreeParityOk === false).length;

    console.log(
      `\n✅ Track A-4 Visual Council Pack ready -> ${OUT_DIR}\n   cells=${metrics.length} overflowHits=${overflowHits} boxOverflowHits=${boxOverflowHits} blindLeaks=${blindLeaks} overlapHits=${overlapHits} webImStickyOver92Hits=${webImStickyOver92Hits} sub14Hits=${sub14Hits} pptxParityMismatches=${pptxParityMismatches} locationGradeParityMismatches=${locationGradeParityMismatches} rentFreeParityMismatches=${rentFreeParityMismatches}`,
    );
    if (
      overflowHits > 0 ||
      boxOverflowHits > 0 ||
      blindLeaks > 0 ||
      overlapHits > 0 ||
      webImStickyOver92Hits > 0 ||
      sub14Hits > 0 ||
      pptxParityMismatches > 0 ||
      locationGradeParityMismatches > 0 ||
      rentFreeParityMismatches > 0
    ) {
      exitWithError = true;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    for (const s of sessions) {
      const residual = await cleanupUser(sb, s.userId, s.slug, s.buildingIds);
      console.log(`🧹 cleanup ${s.email}: residualRows=${residual}`);
      if (residual > 0) exitWithError = true;
    }
    if (exitWithError) process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
