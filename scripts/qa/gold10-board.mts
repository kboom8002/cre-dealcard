/**
 * scripts/qa/gold10-board.mts — 골든 10선 실물 품평 보드 생성기 (헌법 §6·§8, Phase 2)
 *
 * 사용법: npm run qa:gold10:board
 *
 * 구성 (운영 실데이터 · 실사용자 계정 데이터는 읽지 않음):
 *   #1~3  부동산뉴스: 운영 DB의 v11.5 verified·neutral 정본 앙상블(일간 gbd · 주간 mapo · 월간 최신 1건)
 *   #4~5  시장동향: 운영 DB 통합 스냅샷으로 계산한 서랍 4카드 + 카톡 3줄 브리프(gbd · songpa) + 실서버 서랍 캡처
 *   #6~7  딜카드: 일회용 @credeal.test 중개인 2명이 실서버 UI로 메모→딜카드→공개, 로그아웃 390×844로 /dc 캡처
 *   #8~10 제안서(IM): 위 딜카드 2건의 IM 전환 + 개발형 IM 1건, 로그아웃 390×844 Web IM + 1440 발표자료(PPTX) 미리보기 캡처
 *
 * 출력: .data/gold10/board-<YYYYMMDD-HHmm>/index.html (이미지 base64 내장, 오프라인 열람) + manifest.json
 * 종료 시 일회용 계정과 생성 데이터를 모두 삭제하고 잔여 행 0건을 확인한다(실패 시 exit 1).
 * 보드는 실데이터를 담으므로 커밋하지 않는다(.data/).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import dotenv from "dotenv";
import sharp from "sharp";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  AI_ABSTRACT_HEADLINE_ENDING_RE,
  BOILERPLATE_CAN_REFLECT_ANYWHERE_RE,
  INLINE_MEDIA_OR_REPORTED_PASSIVE_RE,
  MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE,
  SELF_NEGATING_DISCLAIMER_RE,
  SUB_EOK_FORBIDDEN_RE,
  hasImBoilerplateCopy,
} from "../../src/domain/editorial/cre-editorial-lexicon-ssot";
import {
  CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE,
  CRAFT_META_SOURCE_LEAK_RE,
  CRAFT_STATISTICIAN_HEADLINE_JARGON_RE,
} from "../../src/domain/editorial/editorial-craft-gate";
import { PUBLISHED_COPY_OFF_TOPIC_LEAK_RE } from "../../src/domain/editorial/cre-news-relevance-ssot";
import { buildCompactRegionalFactSheet, buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { composePbKakaoBrief } from "@/domain/trends/asset-composer";
import { loadUnifiedRegionalMarketSnapshot } from "@/domain/trends/unified-market-snapshot";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const BASE = (process.env.CREDEAL_BASE_URL || "https://www.credeal.net").replace(/\/$/, "");
const stamp = (() => {
  const d = new Date(Date.now() + 9 * 3_600_000);
  return d.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
})();
const OUT_DIR = path.resolve(process.cwd(), ".data/gold10", `board-${stamp}`);
const SQM_PER_PY = 3.305785;

type Perspective = "broker" | "reader" | "editor";

interface BoardImage {
  label: string;
  dataUri: string;
}

interface BoardItem {
  id: string;
  no: number;
  kind: "newsletter" | "trends" | "dealcard" | "im";
  title: string;
  subtitle: string;
  available: boolean;
  unavailableReason?: string;
  images: BoardImage[];
  textHtml: string;
  checks: Array<{ label: string; pass: boolean; detail: string }>;
  facts: Record<string, unknown>;
  texts: Record<string, string>;
}

interface PairSpec {
  key: "A" | "B";
  label: string;
  memo: string;
  blindNeedles: string[];
  permanentSecrets: string[];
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

const PAIRS: PairSpec[] = [
  {
    key: "A",
    label: "임대수익형 · 다층 임차 · 전세·렌트프리 혼합",
    memo:
      "서울 영등포구 당산동1가 72-1 금강빌딩 / 매매 98억 / 대지 145평 연면적 520평 / 지하1층~지상5층 / 1층 카페 보증금 1억 월세 650만 렌트프리 1개월 / 2층 학원 보증금 5천 월세 420만 / 3층 의원 전세 4억 / 4~5층 사무실 보증금 6천 월세 480만 / 당산역 도보 4분 / 소유주 010-7777-1212",
    blindNeedles: ["72-1", "금강빌딩", "010-7777-1212"],
    permanentSecrets: ["010-7777-1212"],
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
    permanentSecrets: ["010-5555-3434"],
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

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function toDataUri(buf: Buffer, maxWidth = 900): Promise<string> {
  const out = await sharp(buf).resize({ width: maxWidth, withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
  return `data:image/webp;base64,${out.toString("base64")}`;
}

async function waitSettled(page: Page, loops = 14): Promise<void> {
  for (let i = 0; i < loops; i++) {
    const busy = await page
      .evaluate(() => /불러오는 중|목록 확인 중|확인 중\.\.\.|만드는 중/.test(document.body?.innerText || ""))
      .catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(500);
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
  if (error || !data?.properties?.hashed_token) throw new Error(`generateLink failed: ${error?.message ?? "no token"}`);
  const ctx = await params.browser.newContext({ viewport: params.viewport, locale: "ko-KR" });
  const page = await ctx.newPage();
  await page.goto(
    `${BASE}/auth/callback?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=magiclink&next=/broker`,
    { waitUntil: "networkidle", timeout: 45_000 },
  ).catch(() => {});
  await waitSettled(page);
  if (page.url().includes("/login")) throw new Error(`login failed: ${page.url()}`);
  return { ctx, page };
}

async function captureMobilePublic(browser: Browser, url: string, label: string): Promise<{ images: BoardImage[]; bodyText: string; overflowPx: number; status: number }> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "ko-KR",
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  const resp = await page.goto(url, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => null);
  await waitSettled(page);
  await page.waitForTimeout(800);
  const first = await page.screenshot({ fullPage: false });
  const full = await page.screenshot({ fullPage: true });
  const meta = await page.evaluate(() => ({
    text: document.body?.innerText || "",
    html: document.documentElement.outerHTML,
    overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
  }));
  await ctx.close();
  const fullMeta = await sharp(full).metadata();
  const clipH = Math.min(fullMeta.height ?? 0, 844 * 2 * 4);
  const fullClipped = clipH > 0 ? await sharp(full).extract({ left: 0, top: 0, width: fullMeta.width ?? 780, height: clipH }).toBuffer() : full;
  return {
    images: [
      { label: `${label} · 첫 화면(390×844)`, dataUri: await toDataUri(first, 420) },
      { label: `${label} · 전체(최대 4화면)`, dataUri: await toDataUri(fullClipped, 420) },
    ],
    bodyText: `${meta.text}\n${meta.html}`,
    overflowPx: meta.overflowPx,
    status: resp?.status() ?? 0,
  };
}

function parsePriceBandEok(band: unknown): { min: number; max: number } | null {
  const s = String(band ?? "").replace(/,/g, "");
  const m = s.match(/(\d+(?:\.\d+)?)\s*(?:억)?\s*[~\-]\s*(\d+(?:\.\d+)?)\s*억/);
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  const one = s.match(/(\d+(?:\.\d+)?)\s*억\s*대/);
  if (one) {
    const v = Number(one[1]);
    const step = v >= 100 ? 100 : 10;
    return { min: v, max: v + step };
  }
  return null;
}

function renderNewsletterHtml(row: Record<string, any>): string {
  const bullets: string[] = Array.isArray(row.briefing_bullets) ? row.briefing_bullets : [];
  const issues: any[] = Array.isArray(row.unit_issues_snapshot) ? row.unit_issues_snapshot : [];
  let strip: { regionLabel?: string; rows?: Array<{ label: string; primaryValue: string; secondaryDetail?: string; asOfBadge: string; provisionalBadge?: string }>; sourceCaption?: string } | null = null;
  if (typeof row.grounding_context === "string" && row.grounding_context.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(row.grounding_context);
      if (parsed?.marketDataStrip && Array.isArray(parsed.marketDataStrip.rows)) {
        strip = parsed.marketDataStrip;
      }
    } catch {
      // ignore
    }
  }
  const cards = issues
    .map((iss, idx) => {
      const v = iss?.v115 ?? {};
      const chunks: string[] = Array.isArray(v.headlineChunks) ? v.headlineChunks : [iss?.title ?? ""];
      const kpis: any[] = Array.isArray(v.kpiItems) ? v.kpiItems : [];
      const refs: any[] = Array.isArray(v.sourceRefs) ? v.sourceRefs : [];
      return `<div class="nl-card"><div class="nl-card-no">카드 ${idx + 1}</div>
        <div class="nl-card-head">${esc(chunks.reduce((acc, c) => (!acc ? c : acc.endsWith("…") ? `${acc}${c}` : `${acc} ${c}`), ""))}</div>
        <div class="nl-kpis">${kpis.map((k) => `<span class="kpi kpi-${esc(k?.tone)}">${esc(k?.text)}</span>`).join("")}</div>
        <p class="nl-body">${esc(v.zoneABody ?? iss?.canonicalBody ?? iss?.brief ?? "")}</p>
        ${v.zoneBPoint ? `<p class="nl-point"><b>${esc(v.pointLabel ?? "포인트")}</b> ${esc(v.zoneBPoint)}</p>` : ""}
        <div class="nl-src">${refs.map((r) => `${esc(r?.publisher)} ${esc(r?.publishedAtYmd)}`).join(" · ")}</div></div>`;
    })
    .join("");
  const stripHtml = strip
    ? `<div class="nl-card" style="background:#F8FAFC;border-color:#CBD5E1;"><div class="nl-card-no">${esc(strip.regionLabel)} 실거래 · 공실 · 조달 기준선 (Data Strip)</div>
      ${(strip.rows ?? []).map((sr) => `<div style="padding:6px 0;border-bottom:1px solid #E2E8F0;font-size:14px;"><b>${esc(sr.label)}</b> <span style="color:#475569;font-size:13px;">[${esc(sr.asOfBadge)}]</span><br/><span>${esc(sr.primaryValue)}</span>${sr.secondaryDetail ? `<br/><span style="color:#475569;">${esc(sr.secondaryDetail)}</span>` : ""}${sr.provisionalBadge ? `<br/><span style="color:#92400E;">· ${esc(sr.provisionalBadge)}</span>` : ""}</div>`).join("")}
      <div class="nl-src" style="margin-top:6px;">${esc(strip.sourceCaption ?? "")}</div></div>`
    : "";
  return `<div class="nl"><h3 class="nl-headline">${esc(row.headline)}</h3>
    <ul class="nl-brief">${bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>${cards}${stripHtml}</div>`;
}

async function cleanupUser(sb: SupabaseClient, userId: string, brokerSlug: string, buildingIds: Set<string>): Promise<number> {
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

interface BrokerSession {
  userId: string;
  email: string;
  slug: string;
  buildingIds: Set<string>;
  ctx: BrowserContext | null;
  page: Page | null;
}

async function createBroker(sb: SupabaseClient, browser: Browser, tag: string, displayName: string): Promise<BrokerSession> {
  const ts = Date.now();
  const email = `e2e-gold10-${tag}-${ts}@credeal.test`;
  const { data, error } = await sb.auth.admin.createUser({
    email,
    password: `Gold10!${ts}Aa`,
    email_confirm: true,
    user_metadata: { role: "broker" },
  });
  if (error || !data?.user?.id) throw new Error(`createUser failed: ${error?.message ?? "no id"}`);
  const session: BrokerSession = { userId: data.user.id, email, slug: "", buildingIds: new Set(), ctx: null, page: null };
  await sb.from("profiles").upsert({ id: session.userId, role: "broker", display_name: displayName, company: "", phone: "" }, { onConflict: "id" });
  const { ctx, page } = await loginContext({ browser, sb, email, viewport: { width: 1440, height: 900 } });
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
  const { data: bp } = await sb.from("broker_profiles").select("slug").eq("user_id", session.userId).maybeSingle();
  session.slug = (bp as { slug?: string } | null)?.slug || session.userId;
  console.log(`🆕 disposable broker ${tag}: ${email}`);
  return session;
}

async function createAndPublishDealcard(sb: SupabaseClient, s: BrokerSession, memo: string): Promise<{ row: any; publicUrl: string; editorShot: BoardImage | null }> {
  const page = s.page!;
  await page.goto(`${BASE}/broker/w/dealcards`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
  await waitSettled(page);
  const ta = page.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
  await ta.waitFor({ state: "visible", timeout: 15_000 });
  await ta.click();
  await ta.fill(memo);
  await page.waitForTimeout(500);
  const genBtn = page.locator('[data-testid="dealcard-generate-from-memo-btn"], button:has-text("메모로 딜카드 초안 만들기")').first();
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
          (b) => /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/.test((b.textContent || "").trim()) && !b.hasAttribute("disabled"),
        );
      },
      { timeout: 60_000 },
    )
    .catch(() => {});
  await page.waitForFunction(() => !/저장 중/.test(document.body?.innerText || ""), { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const editorBuf = await page.screenshot({ fullPage: false });
  const editorShot: BoardImage = { label: "중개인 작업실(1440) · 메모 → 딜카드 초안", dataUri: await toDataUri(editorBuf, 900) };

  const openAirlock = page.getByRole("button", { name: /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/ }).first();
  if (await openAirlock.isVisible().catch(() => false)) {
    await openAirlock.click();
    await page.waitForTimeout(1000);
  }
  for (let i = 0; i < 2; i++) {
    const fix = page.locator('button:has-text("안전한 문구로 바꾸기"), button:has-text("다시 저장")').first();
    if (await fix.isVisible().catch(() => false)) {
      await fix.click().catch(() => {});
      await page.waitForTimeout(1400);
    }
  }
  const copyBtn = page.locator('[data-testid="presend-copy-btn"]:not([disabled])').first();
  if (await copyBtn.isVisible().catch(() => false)) {
    await copyBtn.click().catch(() => {});
    await page.locator('[data-testid="presend-published-url-box"]').first().waitFor({ state: "visible", timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1000);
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
  if (r?.building_id) s.buildingIds.add(r.building_id);
  const pub = (r?.published_snapshot || {}) as Record<string, unknown>;
  const draft = (r?.draft_payload || {}) as Record<string, unknown>;
  const publicUrl =
    (typeof pub.publicUrl === "string" && pub.publicUrl) ||
    (typeof draft.publicUrl === "string" && draft.publicUrl) ||
    `${BASE}/dc/${r?.building_id || r?.legacy_id || r?.id || ""}`;
  return { row: r, publicUrl, editorShot };
}

async function createImAndCapture(
  sb: SupabaseClient,
  browser: Browser,
  s: BrokerSession,
  input: Record<string, unknown>,
  fromDealcardId: string | null,
): Promise<{ buildingId: string; shareToken: string; row: any; webIm: Awaited<ReturnType<typeof captureMobilePublic>> | null; pptxShots: BoardImage[]; httpStatus: number; errorCode: string; errorMessage: string }> {
  const page = s.page!;
  let buildingId = "";
  if (fromDealcardId) {
    const handoff = await page.request.post(`${BASE}/api/broker/workspace/im/from-dealcard`, { data: { dealcardId: fromDealcardId }, timeout: 90_000 });
    const hj = (await handoff.json().catch(() => ({}))) as { buildingId?: string; im?: { buildingId?: string } };
    buildingId = hj?.buildingId || hj?.im?.buildingId || fromDealcardId;
    if (buildingId) s.buildingIds.add(buildingId);
  } else {
    // 딜카드 없이 만드는 IM: 중개인 화면과 같이 먼저 초안을 만들어 건물 ID를 받고, 사진을 올린 뒤 공개한다.
    const draft = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, { data: { ...input }, timeout: 150_000 });
    const dj = (await draft.json().catch(() => ({}))) as { buildingId?: string };
    if (dj?.buildingId) {
      buildingId = dj.buildingId;
      s.buildingIds.add(buildingId);
    }
  }
  const jpeg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 92, g: 110, b: 132 } } }).jpeg({ quality: 82 }).toBuffer();
  let photos: Array<{ url: string; caption: string }> = [];
  if (buildingId) {
    const up = await page.request.post(`${BASE}/api/broker/im/upload-photo`, {
      multipart: { buildingId, file: { name: "exterior.jpg", mimeType: "image/jpeg", buffer: jpeg } },
    });
    const uj = (await up.json().catch(() => ({}))) as { url?: string };
    if (uj?.url) photos = [{ url: uj.url, caption: "건물 외관" }];
  }
  const qg = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
    data: { ...(buildingId ? { buildingId } : {}), ...input, publishStatus: "published", ...(photos.length ? { photos } : {}) },
    timeout: 150_000,
  });
  const httpStatus = qg.status();
  const qj = (await qg.json().catch(() => ({}))) as { buildingId?: string; shareToken?: string; error?: string; code?: string; gateOutcome?: string };
  const errorCode = httpStatus >= 400 ? String(qj?.code ?? qj?.gateOutcome ?? "") : "";
  const errorMessage = httpStatus >= 400 ? String(qj?.error ?? "") : "";
  if (httpStatus >= 400) console.log(`   quick-generate ${httpStatus} ${errorCode}: ${errorMessage}`);
  if (qj?.buildingId) {
    buildingId = qj.buildingId;
    s.buildingIds.add(buildingId);
  }
  let shareToken = qj?.shareToken || "";
  if (!shareToken && buildingId) {
    const sl = await page.request.post(`${BASE}/api/broker/share-link`, { data: { buildingId, kind: "im" } });
    const slj = (await sl.json().catch(() => ({}))) as { token?: string; shareToken?: string };
    shareToken = slj?.token || slj?.shareToken || "";
  }
  const { data: row } = await sb
    .from("workspace_items")
    .select("id, building_id, title, published_at, published_snapshot, draft_payload")
    .eq("owner_id", s.userId)
    .eq("kind", "im")
    .eq("building_id", buildingId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let webIm: Awaited<ReturnType<typeof captureMobilePublic>> | null = null;
  const imPublished = httpStatus < 400 && Boolean((row as any)?.published_at);
  if (imPublished && buildingId && shareToken) {
    webIm = await captureMobilePublic(browser, `${BASE}/im-lite/${encodeURIComponent(buildingId)}?token=${encodeURIComponent(shareToken)}`, "Web IM 고객 화면");
  }

  const pptxShots: BoardImage[] = [];
  if (imPublished && buildingId) {
    await page.goto(`${BASE}/broker/w/im?buildingId=${encodeURIComponent(buildingId)}`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
    await waitSettled(page);
    const tab = page.locator('[aria-label="IM 미리보기 방식"] button:has-text("발표자료")').first();
    if (await tab.isVisible().catch(() => false)) {
      await tab.click();
      await page.waitForTimeout(1600);
      const col = page.locator('[data-testid="workspace-col-preview"]').first();
      const target = (await col.isVisible().catch(() => false)) ? col : page;
      pptxShots.push({ label: "발표자료(PPTX) 미리보기 · 상단", dataUri: await toDataUri(await target.screenshot(), 760) });
      for (const [scrollTop, label] of [[900, "중단"], [1900, "하단"]] as const) {
        await page.evaluate((top) => {
          const el =
            document.querySelector('[data-testid="workspace-col-preview"] .overflow-y-auto') ||
            document.querySelector('[data-testid="im-pptx-preview-scroll"]');
          if (el) (el as HTMLElement).scrollTop = top;
        }, scrollTop);
        await page.waitForTimeout(700);
        pptxShots.push({ label: `발표자료(PPTX) 미리보기 · ${label}`, dataUri: await toDataUri(await target.screenshot(), 760) });
      }
    }
  }
  return { buildingId, shareToken, row, webIm, pptxShots, httpStatus, errorCode, errorMessage };
}

function textChecks(text: string, needles: string[], mode: "absent" | "present"): Array<{ label: string; pass: boolean; detail: string }> {
  return needles.map((n) => {
    const found = text.includes(n);
    return {
      label: mode === "absent" ? `비노출: ${n}` : `노출: ${n}`,
      pass: mode === "absent" ? !found : found,
      detail: found ? "화면·HTML에서 발견" : "발견 안 됨",
    };
  });
}

async function main() {
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const items: BoardItem[] = [];
  const parity: Array<{ pair: string; field: string; dealcard: string; im: string; pass: boolean | null; note: string }> = [];
  const sessions: BrokerSession[] = [];
  let browser: Browser | null = null;
  let residualTotal = 0;

  try {
    // ── #1~3 부동산뉴스 ─────────────────────────────────────────
    const nlSpecs = [
      { no: 1, cadence: "daily", region: "gbd", label: "일간 · 강남·서초" },
      { no: 2, cadence: "weekly", region: "mapo", label: "주간 · 마포·홍대" },
      { no: 3, cadence: "monthly", region: null, label: "월간 · 최신 정본" },
    ] as const;
    for (const spec of nlSpecs) {
      let q = sb
        .from("newsletter_master_ensembles")
        .select("cadence, period_key, region_key, audience_role, tone_stance, headline, briefing_bullets, unit_issues_snapshot, grounding_context, verified_at")
        .eq("cadence", spec.cadence)
        .eq("tone_stance", "neutral")
        .eq("quality_status", "verified")
        .eq("audience_role", "buyer")
        .order("verified_at", { ascending: false })
        .limit(1);
      if (spec.region) q = q.eq("region_key", spec.region);
      const { data } = await q;
      const row = (data?.[0] ?? null) as Record<string, any> | null;
      const issues: any[] = Array.isArray(row?.unit_issues_snapshot) ? row!.unit_issues_snapshot : [];
      const allText = row ? [row.headline, ...(row.briefing_bullets ?? []), ...issues.map((i) => `${i?.v115?.zoneABody ?? ""} ${i?.v115?.zoneBPoint ?? ""} ${(i?.v115?.kpiItems ?? []).map((k: any) => k?.text).join(" ")}`)].join("\n") : "";
      items.push({
        id: `nl-${spec.cadence}`,
        no: spec.no,
        kind: "newsletter",
        title: `부동산뉴스 ${spec.label}`,
        subtitle: row ? `${row.region_key} · ${row.period_key} · 매수자 · 중립 · verified ${String(row.verified_at).slice(0, 16)}` : "",
        available: Boolean(row),
        unavailableReason: row ? undefined : "해당 조건의 verified 정본 앙상블이 없습니다.",
        images: [],
        textHtml: row ? renderNewsletterHtml(row) : "",
        checks: row
          ? [
              {
                label: "헌법 §3 금액 표기(0.xx억·10억 이상 소수점 억) 위반 0건",
                pass: !SUB_EOK_FORBIDDEN_RE.test(allText) && !MULTI_DIGIT_EOK_DECIMAL_FORBIDDEN_RE.test(allText),
                detail: "",
              },
              {
                label: "가변 적격 취재 카드 편성(1~4장, 비기사 CSV 0건)",
                pass:
                  issues.length >= 1 &&
                  issues.length <= 4 &&
                  issues.every((i) => !/^ev-(?:tx-|anchor-|story-tx-)/.test(String(i?.eventClusterId ?? ""))),
                detail: `${issues.length}장`,
              },
              { label: "비부동산 노사·임금·인사PR·서민중금리 기사 없음", pass: !PUBLISHED_COPY_OFF_TOPIC_LEAK_RE.test(allText), detail: "" },
              {
                label: "R6 제로-슬롭(메타 누출·방어 면책문·통계 캡션 제목·추상 종결) 0건",
                pass:
                  !CRAFT_META_SOURCE_LEAK_RE.test(allText) &&
                  !CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE.test(allText) &&
                  !CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test(String(row.headline ?? "").trim()) &&
                  issues.every((i) => !CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test(String(i?.title ?? "").trim())) &&
                  !INLINE_MEDIA_OR_REPORTED_PASSIVE_RE.test(allText) &&
                  !SELF_NEGATING_DISCLAIMER_RE.test(allText) &&
                  !BOILERPLATE_CAN_REFLECT_ANYWHERE_RE.test(allText) &&
                  !AI_ABSTRACT_HEADLINE_ENDING_RE.test(String(row.headline ?? "").trim()),
                detail: "",
              },
            ]
          : [],
        facts: row ? { cadence: row.cadence, region: row.region_key, period: row.period_key, cardCount: issues.length } : {},
        texts: row ? { headline: String(row.headline ?? ""), briefing: (row.briefing_bullets ?? []).join("\n"), cards: issues.map((i) => `${(i?.v115?.headlineChunks ?? [i?.title]).join(" ")}\n${i?.v115?.zoneABody ?? ""}\n${i?.v115?.zoneBPoint ?? ""}`).join("\n\n") } : {},
      });
      console.log(`📰 #${spec.no} newsletter ${spec.cadence}: ${row ? "ok" : "none"}`);
    }

    // ── #4~5 시장동향 (계산) ────────────────────────────────────
    const trendSpecs = [
      { no: 4, region: "gbd", label: "강남·서초 (거래 활발)" },
      { no: 5, region: "songpa", label: "송파 (확정 30일 0건·공실 대조)" },
    ] as const;
    const trendItems: Record<string, BoardItem> = {};
    for (const spec of trendSpecs) {
      const snap = await loadUnifiedRegionalMarketSnapshot(sb, spec.region);
      const details = buildLiveTrendAnalyses({
        regionKey: spec.region,
        windowMode: "settled_30d",
        asOfIso: snap.asOfIso,
        transactionsOverride: snap.hasLiveTx ? snap.transactions : undefined,
        delayedUpstream: snap.delayed && !snap.hasLiveTx,
        macroRows: snap.macroRows,
        rentalRows: snap.rentalRows,
        seoulRentalRows: snap.seoulRentalRows,
        ronePoints: snap.ronePoints,
        storyCount: snap.storyCount,
        syntheticFallbackAllowed: false,
      });
      const sheet = buildCompactRegionalFactSheet(details);
      const brief = composePbKakaoBrief(sheet.regionLabel, details);
      const isZeroTx = details.some((d) => d.topicKey === "tx_concentration" && d.availabilityState === "no_data");
      const visibleDrawerDetails = isZeroTx
        ? [
            ...details.filter((d) => d.topicKey === "vacancy_compare" || d.topicKey === "bok_rates"),
            ...details.filter((d) => d.topicKey === "tx_concentration"),
          ]
        : details;
      const cardsHtml = visibleDrawerDetails
        .map(
          (d) => `<div class="tr-card"><div class="tr-top"><b>${esc(d.topicLabel)}</b><span>${esc(d.periodLabel)}</span></div>
          <div class="tr-val">${esc(d.kpis[0]?.value)}</div><div class="tr-delta">${esc(d.kpis[0]?.deltaText)}</div>
          <div class="tr-head">${esc(d.headline)}</div><div class="tr-sub">${esc(d.subHeadline)}</div>
          <div class="tr-state">상태: ${esc(d.availabilityState)}</div></div>`,
        )
        .join("");
      const item: BoardItem = {
        id: `trends-${spec.region}`,
        no: spec.no,
        kind: "trends",
        title: `시장동향 ${spec.label}`,
        subtitle: `settled_30d · 기준 ${snap.asOfIso.slice(0, 10)} · 관련 뉴스 ${snap.relatedNews.length}건 · 신호 ${snap.signals.length}건`,
        available: true,
        images: [],
        textHtml: `<div class="tr-grid">${cardsHtml}</div><h4>카톡 3줄 시황 브리프</h4><pre class="brief">${esc(brief)}</pre>
          ${snap.relatedNews.length ? `<h4>이 권역 관련 뉴스</h4><ul>${snap.relatedNews.map((n) => `<li>${esc(n.title)} <small>(${esc(n.source)} ${esc(n.publishedAt)})</small></li>`).join("")}</ul>` : ""}`,
        checks: [
          { label: "0.xx억 표기 없음", pass: !details.some((d) => /(?<![\d,])0\.\d+\s*억/.test(`${d.headline} ${d.subHeadline} ${d.kpis.map((k) => k.value).join(" ")}`)), detail: "" },
          { label: "합성 수치 없음", pass: details.every((d) => !d.synthetic), detail: "" },
          { label: "브리프 1) 순차 번호 시작", pass: brief.includes("1) "), detail: "" },
          { label: "브리프에 전화번호 없음", pass: !/010-\d{4}-\d{4}/.test(brief), detail: "" },
        ],
        facts: Object.fromEntries(details.map((d) => [d.topicKey, { value: d.kpis[0]?.value, state: d.availabilityState, period: d.periodLabel }])),
        texts: { brief, headlines: details.map((d) => d.headline).join("\n") },
      };
      trendItems[spec.region] = item;
      items.push(item);
      console.log(`📈 #${spec.no} trends ${spec.region}: ${details.map((d) => d.availabilityState).join("/")}`);
    }

    // ── #6~10 딜카드·IM (일회용 테스트 계정, 실서버) ─────────────
    browser = await chromium.launch({ headless: true });

    // 시장동향 서랍 실서버 캡처 + 페어 A
    const brokerA = await createBroker(sb, browser, "a", "김도윤");
    sessions.push(brokerA);
    const brokerB = await createBroker(sb, browser, "b", "이서연");
    sessions.push(brokerB);

    {
      const page = brokerA.page!;
      await page.goto(`${BASE}/broker/magazine-editor`, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
      await waitSettled(page);
      const trigger = page.locator('[data-testid="newsletter-open-trends-drawer-btn"], button:has-text("시장동향")').first();
      if (await trigger.isVisible().catch(() => false)) {
        await trigger.click();
        await page.locator('[data-testid="contextual-trends-drawer"]').waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
        for (const region of ["gbd", "songpa"] as const) {
          await page.locator('[data-testid="trends-drawer-region-select"]').selectOption(region).catch(() => {});
          const minExpectedCards = region === "songpa" ? 3 : 4;
          await page
            .waitForFunction(
              (minC) =>
                !document.querySelector('[data-testid="trends-drawer-loading"]') &&
                document.querySelectorAll('[data-testid^="trends-drawer-card-"]').length >= minC,
              minExpectedCards,
              { timeout: 15_000 },
            )
            .catch(() => {});
          await page.waitForTimeout(600);
          const drawer = page.locator('[data-testid="contextual-trends-drawer"]').first();
          const buf = await drawer.screenshot().catch(() => page.screenshot());
          trendItems[region].images.push({ label: "실서버 시장동향 서랍(부동산뉴스 작업실)", dataUri: await toDataUri(buf, 460) });
        }
      }
    }

    const pairResults: Record<string, { dc: Awaited<ReturnType<typeof createAndPublishDealcard>>; dcPublic: Awaited<ReturnType<typeof captureMobilePublic>> | null; im: Awaited<ReturnType<typeof createImAndCapture>> }> = {};
    for (const [idx, pair] of PAIRS.entries()) {
      const s = pair.key === "A" ? brokerA : brokerB;
      console.log(`🃏 pair ${pair.key}: dealcard…`);
      const dc = await createAndPublishDealcard(sb, s, pair.memo);
      const dcPublic = dc.row?.published_at ? await captureMobilePublic(browser, dc.publicUrl, "딜카드 공개 링크") : null;
      console.log(`🏢 pair ${pair.key}: IM…`);
      const dcId = dc.row?.building_id || dc.row?.legacy_id || dc.row?.id || null;
      const im = await createImAndCapture(sb, browser, s, pair.im, dcId);
      pairResults[pair.key] = { dc, dcPublic, im };

      const card4 = (dc.row?.published_snapshot?.card4 ?? dc.row?.draft_payload?.card4 ?? {}) as Record<string, any>;
      const dcChecks = dcPublic
        ? [
            ...textChecks(dcPublic.bodyText, pair.blindNeedles, "absent"),
            { label: "가로 넘침 0px", pass: dcPublic.overflowPx === 0, detail: `${dcPublic.overflowPx}px` },
          ]
        : [{ label: "공개 완료", pass: false, detail: "딜카드 공개(published_at)가 확인되지 않음" }];
      items.push({
        id: `dc-${pair.key}`,
        no: 6 + idx,
        kind: "dealcard",
        title: `딜카드 ${pair.label}`,
        subtitle: `일회용 테스트 계정 · 원문 메모 → 실서버 AI 초안 → 다크 에어락 공개 · ${dc.publicUrl.replace(BASE, "")}`,
        available: Boolean(dc.row),
        unavailableReason: dc.row ? undefined : "딜카드 생성에 실패했습니다.",
        images: [...(dcPublic?.images ?? []), ...(dc.editorShot ? [dc.editorShot] : [])],
        textHtml: `<p class="memo"><b>원문 메모</b> ${esc(pair.memo)}</p>
          <p><b>한 줄 제목</b> ${esc(card4.headline)}</p><p><b>가격대</b> ${esc(card4.priceBand)} · <b>면적</b> ${esc(card4.area)} · <b>지역</b> ${esc(card4.region)}</p>
          <ol>${(Array.isArray(card4.points) ? card4.points : []).map((p: string) => `<li>${esc(p)}</li>`).join("")}</ol>`,
        checks: dcChecks,
        facts: { headline: card4.headline, priceBand: card4.priceBand, area: card4.area, gfaPyung: card4.gfaPyung, landAreaPyung: card4.landAreaPyung, region: card4.region, posture: card4.posture },
        texts: { headline: String(card4.headline ?? ""), points: (Array.isArray(card4.points) ? card4.points : []).join("\n") },
      });

      const snap = (im.row?.published_snapshot ?? {}) as Record<string, any>;
      const keyPoints: string[] = Array.isArray(snap?.heroCard?.keyPoints) ? snap.heroCard.keyPoints : [];
      const imText = im.webIm?.bodyText ?? "";
      const lotNo = pair.blindNeedles[0];
      const imPolicy = (snap?.disclosurePolicy ?? {}) as Record<string, unknown>;
      const imHideOwner = Boolean(imPolicy.hideOwnerContact ?? imPolicy.hideAddressDetail);
      const imChecks = im.webIm
        ? [
            ...(imHideOwner
              ? textChecks(imText, pair.permanentSecrets, "absent")
              : pair.permanentSecrets.map((s) => ({
                  label: `헌법 §1 v1.1 소유주 연락처 ${s} 공개`,
                  pass: imText.includes(s),
                  detail: imText.includes(s) ? "노출됨" : "미노출(sellerContact 추출/전달 확인 필요)",
                }))),
            { label: `헌법 §1 상세 공개: 지번 ${lotNo} 노출`, pass: imText.includes(lotNo), detail: imText.includes(lotNo) ? "노출됨" : "노출 안 됨(기본 상세 공개 위반 의심)" },
            { label: "가로 넘침 0px", pass: im.webIm.overflowPx === 0, detail: `${im.webIm.overflowPx}px` },
            { label: "Web IM 응답", pass: im.webIm.status > 0 && im.webIm.status < 400, detail: `HTTP ${im.webIm.status}` },
          ]
        : [{ label: "Web IM 공개", pass: false, detail: `quick-generate HTTP ${im.httpStatus} ${im.errorCode} ${im.errorMessage}`.trim() }];
      items.push({
        id: `im-${pair.key}`,
        no: 8 + idx,
        kind: "im",
        title: `제안서(IM) ${pair.label}`,
        subtitle: `딜카드 → IM 전환 · 투자 유형 ${pair.im.investmentPosture} · quick-generate HTTP ${im.httpStatus}`,
        available: Boolean(im.webIm),
        unavailableReason: im.webIm ? undefined : `IM 공개가 막혔습니다(HTTP ${im.httpStatus} ${im.errorCode}): ${im.errorMessage || "사유 없음"}`,
        images: [...(im.webIm?.images ?? []), ...im.pptxShots],
        textHtml: `<p><b>표지 제목</b> ${esc(snap.title)}</p><p><b>주소</b> ${esc(snap.address)}</p>
          <p><b>매매 희망가</b> ${esc(snap.askingPriceManwon ? `${(Number(snap.askingPriceManwon) / 10000).toLocaleString("ko-KR")}억 원` : "")} · <b>실투자 수익률</b> ${esc(snap.grossYieldPct ? `${snap.grossYieldPct}%` : "산출 대기")}</p>
          <ol>${keyPoints.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>`,
        checks: imChecks,
        facts: { title: snap.title, askingPriceManwon: snap.askingPriceManwon, gfaSqm: snap.gfaSqm, landAreaSqm: snap.landAreaSqm, netEquityYieldPct: snap.grossYieldPct, posture: snap.posture ?? snap.investment_posture },
        texts: { title: String(snap.title ?? ""), keyPoints: keyPoints.join("\n") },
      });

      // 동일 숫자 대조표
      const band = parsePriceBandEok(card4.priceBand);
      const imEok = snap.askingPriceManwon ? Number(snap.askingPriceManwon) / 10000 : null;
      parity.push({
        pair: pair.key,
        field: "매매가",
        dealcard: String(card4.priceBand ?? "-"),
        im: imEok !== null ? `${imEok.toLocaleString("ko-KR")}억 원` : "-",
        pass: band && imEok !== null ? imEok >= band.min && imEok <= band.max : null,
        note: "IM 매매가가 딜카드 가격대 안에 있어야 함",
      });
      const imGfaPy = snap.gfaSqm ? Number(snap.gfaSqm) / SQM_PER_PY : null;
      const dcGfaPy = Number(card4.gfaPyung ?? dc.row?.draft_payload?.card4?.gfaPyung ?? NaN);
      const dcGfaBand = String(card4.area ?? "");
      const gfaBandMatch = dcGfaBand.match(/(\d[\d,]*)평\s*이상\s*(\d[\d,]*)평\s*미만/);
      parity.push({
        pair: pair.key,
        field: "연면적(평)",
        dealcard: dcGfaBand || (Number.isFinite(dcGfaPy) ? `${dcGfaPy}평` : "-"),
        im: imGfaPy !== null ? `${Math.round(imGfaPy)}평` : "-",
        pass:
          imGfaPy !== null && gfaBandMatch
            ? Math.round(imGfaPy) >= Number(gfaBandMatch[1]!.replace(/,/g, "")) &&
              Math.round(imGfaPy) < Number(gfaBandMatch[2]!.replace(/,/g, ""))
            : Number.isFinite(dcGfaPy) && imGfaPy !== null
              ? Math.abs(imGfaPy - dcGfaPy) / Math.max(1, dcGfaPy) <= 0.03
              : null,
        note: gfaBandMatch ? "IM 연면적이 딜카드 면적 구간 안에 있어야 함" : "±3% 이내",
      });
      const imLandPy = snap.landAreaSqm ? Number(snap.landAreaSqm) / SQM_PER_PY : null;
      const dcLandPy = Number(card4.landAreaPyung ?? dc.row?.draft_payload?.card4?.landAreaPyung ?? NaN);
      const dcLandBand = String(card4.landAreaBand ?? "");
      const landBandMatch = dcLandBand.match(/(\d[\d,]*)평\s*이상\s*(\d[\d,]*)평\s*미만/);
      parity.push({
        pair: pair.key,
        field: "대지(평)",
        dealcard: dcLandBand || (Number.isFinite(dcLandPy) ? `${dcLandPy}평` : "-"),
        im: imLandPy !== null ? `${Math.round(imLandPy)}평` : "-",
        pass:
          imLandPy !== null && landBandMatch
            ? Math.round(imLandPy) >= Number(landBandMatch[1]!.replace(/,/g, "")) &&
              Math.round(imLandPy) < Number(landBandMatch[2]!.replace(/,/g, ""))
            : Number.isFinite(dcLandPy) && imLandPy !== null
              ? Math.abs(imLandPy - dcLandPy) / Math.max(1, dcGfaPy || dcLandPy) <= 0.03
              : null,
        note: landBandMatch ? "IM 대지면적이 딜카드 대지 구간 안에 있어야 함" : "±3% 이내",
      });
      parity.push({
        pair: pair.key,
        field: "공개 정책",
        dealcard: dcPublic ? (pair.blindNeedles.slice(0, 2).every((n) => !dcPublic.bodyText.includes(n)) ? "지번·건물명 가림" : "지번·건물명 노출") : "-",
        im: im.webIm ? (im.webIm.bodyText.includes(pair.blindNeedles[0]) ? "지번 공개" : "지번 가림") : "-",
        pass: dcPublic && im.webIm ? pair.blindNeedles.slice(0, 2).every((n) => !dcPublic.bodyText.includes(n)) && im.webIm.bodyText.includes(pair.blindNeedles[0]) : null,
        note: "헌법 §1: 딜카드 가림 · IM 공개",
      });
    }

    // #10 개발형 IM (딜카드 없이 단독)
    console.log("🏗️ dev IM…");
    const devIm = await createImAndCapture(sb, browser, brokerA, {
      address: DEV_IM.address,
      buildingName: DEV_IM.buildingName,
      memoText: DEV_IM.label,
      gfaSqm: DEV_IM.gfaSqm,
      landAreaSqm: DEV_IM.landAreaSqm,
      askingPriceManwon: DEV_IM.askingPriceManwon,
      investmentPosture: DEV_IM.investmentPosture,
      floorsAbove: DEV_IM.floorsAbove,
      floorsBelow: DEV_IM.floorsBelow,
      rentRoll: [],
    }, null);
    const devSnap = (devIm.row?.published_snapshot ?? {}) as Record<string, any>;
    const devPoints: string[] = Array.isArray(devSnap?.heroCard?.keyPoints) ? devSnap.heroCard.keyPoints : [];
    items.push({
      id: "im-DEV",
      no: 10,
      kind: "im",
      title: `제안서(IM) ${DEV_IM.label}`,
      subtitle: `단독 생성 · 투자 유형 development · quick-generate HTTP ${devIm.httpStatus}`,
      available: Boolean(devIm.webIm),
      unavailableReason: devIm.webIm ? undefined : `IM 공개가 막혔습니다(HTTP ${devIm.httpStatus} ${devIm.errorCode}): ${devIm.errorMessage || "사유 없음"}`,
      images: [...(devIm.webIm?.images ?? []), ...devIm.pptxShots],
      textHtml: `<p><b>표지 제목</b> ${esc(devSnap.title)}</p><p><b>주소</b> ${esc(devSnap.address)}</p>
        <p><b>매매가</b> ${esc(devSnap.askingPriceManwon ? `${(Number(devSnap.askingPriceManwon) / 10000).toLocaleString("ko-KR")}억 원` : "")}</p>
        <ol>${devPoints.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>`,
      checks: devIm.webIm
        ? [
            { label: "헌법 §1 상세 공개: 지번 12-41 노출", pass: devIm.webIm.bodyText.includes("12-41"), detail: "" },
            {
              label: "3/3 합의: 신축부지 표지 명명(근생빌딩 오표기 없음)",
              pass: String(devSnap.title ?? "").includes("신축부지") && !String(devSnap.title ?? "").includes("근생빌딩"),
              detail: String(devSnap.title ?? ""),
            },
            {
              label: "3/3 합의: 만능 상투어(주요 도로 인접/사옥·가치개선) 없음",
              pass: devPoints.every((pt) => !hasImBoilerplateCopy(pt)),
              detail: "",
            },
            { label: "가로 넘침 0px", pass: devIm.webIm.overflowPx === 0, detail: `${devIm.webIm.overflowPx}px` },
          ]
        : [{ label: "Web IM 공개", pass: false, detail: `HTTP ${devIm.httpStatus} ${devIm.errorCode} ${devIm.errorMessage}`.trim() }],
      facts: { title: devSnap.title, askingPriceManwon: devSnap.askingPriceManwon, landAreaSqm: devSnap.landAreaSqm, posture: devSnap.posture ?? devSnap.investment_posture },
      texts: { title: String(devSnap.title ?? ""), keyPoints: devPoints.join("\n") },
    });
  } finally {
    if (browser) await browser.close().catch(() => {});
    for (const s of sessions) {
      const residual = await cleanupUser(sb, s.userId, s.slug, s.buildingIds);
      residualTotal += residual;
      console.log(`🧹 cleanup ${s.email}: residualRows=${residual}`);
    }
  }

  items.sort((a, b) => a.no - b.no);
  fs.writeFileSync(
    path.join(OUT_DIR, "manifest.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, items: items.map(({ images, textHtml, ...rest }) => rest), parity }, null, 2),
  );
  fs.writeFileSync(path.join(OUT_DIR, "index.html"), renderBoardHtml(items, parity));
  const failedChecks = items.flatMap((i) => i.checks.filter((c) => !c.pass).map((c) => `#${i.no} ${c.label} (${c.detail})`));
  console.log(`\n✅ 보드: ${path.relative(process.cwd(), path.join(OUT_DIR, "index.html"))}`);
  console.log(`   사용 가능 ${items.filter((i) => i.available).length}/10 · 자동 점검 실패 ${failedChecks.length}건`);
  for (const f of failedChecks) console.log(`   - ${f}`);
  const parityFail = parity.filter((p) => p.pass === false);
  console.log(`   동일 숫자 대조 불일치 ${parityFail.length}건`);
  for (const p of parityFail) console.log(`   - 페어 ${p.pair} ${p.field}: 딜카드 ${p.dealcard} / IM ${p.im}`);
  if (residualTotal > 0) {
    console.error(`❌ 일회용 계정 잔여 행 ${residualTotal}건`);
    process.exit(1);
  }
  process.exit(0);
}

function loadRound4BeforeMap(): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>();
  const r4Path = path.resolve(process.cwd(), ".data/gold10/board-20261225-1858/manifest.json");
  if (!fs.existsSync(r4Path)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(r4Path, "utf8")) as {
      items?: Array<{ id?: string; texts?: Record<string, string> }>;
    };
    for (const it of raw.items ?? []) {
      if (it.id && it.texts) {
        map.set(it.id, it.texts);
      }
    }
  } catch {
    // non-fatal
  }
  return map;
}

function renderBeforeAfterCompareBox(item: BoardItem, beforeTexts: Record<string, string> | undefined): string {
  if (!beforeTexts || Object.keys(beforeTexts).length === 0) return "";
  const formatEntries = (rec: Record<string, string>) =>
    Object.entries(rec)
      .filter(([, v]) => String(v ?? "").trim().length > 0)
      .map(([k, v]) => `<div class="ba-kv"><span class="ba-k">${esc(k)}</span><div class="ba-v">${esc(v)}</div></div>`)
      .join("");
  return `<div class="ba-wrap">
    <div class="ba-title">⚡ Round 4 (Before · 대수술 전) ↔ Round 5 (After · 3-LLM 합의 + gpt-6.2-sol + Craft 4.0) 직관 대조</div>
    <div class="ba-grid">
      <div class="ba-col ba-before"><div class="ba-badge bad">Before (R4 · 18:58)</div>${formatEntries(beforeTexts)}</div>
      <div class="ba-col ba-after"><div class="ba-badge ok">After (R5 · sol + Craft 4.0)</div>${formatEntries(item.texts)}</div>
    </div>
  </div>`;
}

function renderBoardHtml(items: BoardItem[], parity: Array<{ pair: string; field: string; dealcard: string; im: string; pass: boolean | null; note: string }>): string {
  const beforeMap = loadRound4BeforeMap();
  const perspectives: Array<{ key: Perspective; label: string; q: string }> = [
    { key: "broker", label: "중개인", q: "내 이름으로 지금 고객에게 그대로 보낼 수 있나" },
    { key: "reader", label: "독자·투자자", q: "1분 안에 판단에 도움이 되나" },
    { key: "editor", label: "언론 편집자", q: "제목·리드·수치·출처·문체가 지면 수준인가" },
  ];
  const itemHtml = items
    .map((it) => {
      const compareHtml = renderBeforeAfterCompareBox(it, beforeMap.get(it.id));
      const checks = it.checks.length
        ? `<ul class="checks">${it.checks.map((c) => `<li class="${c.pass ? "ok" : "bad"}">${c.pass ? "✓" : "✗"} ${esc(c.label)}${c.detail ? ` <small>${esc(c.detail)}</small>` : ""}</li>`).join("")}</ul>`
        : "";
      const imgs = it.images.length
        ? `<div class="imgs">${it.images.map((im) => `<figure><img src="${im.dataUri}" alt="${esc(im.label)}" loading="lazy"><figcaption>${esc(im.label)}</figcaption></figure>`).join("")}</div>`
        : "";
      const scoring = it.available
        ? `<div class="score" data-item="${esc(it.id)}">
          ${perspectives
            .map(
              (p) => `<div class="axis"><div class="axis-l"><b>${p.label}</b><small>${p.q}</small></div><div class="axis-r">${[1, 2, 3, 4, 5]
                .map((n) => `<label><input type="radio" name="${esc(it.id)}-${p.key}" value="${n}">${n}</label>`)
                .join("")}</div></div>`,
            )
            .join("")}
          <div class="verdict"><b>판정</b>
            <label><input type="radio" name="${esc(it.id)}-verdict" value="send_as_is">그대로 보냄</label>
            <label><input type="radio" name="${esc(it.id)}-verdict" value="send_after_edit">고쳐서 보냄</label>
            <label><input type="radio" name="${esc(it.id)}-verdict" value="cannot_send">못 보냄</label></div>
          <textarea name="${esc(it.id)}-redpen" placeholder="예: 2번 카드 리드 문장 — 숫자만 나열, 왜 중요한지 없음"></textarea></div>`
        : `<p class="na">${esc(it.unavailableReason ?? "없음")}</p>`;
      return `<section class="item" id="${esc(it.id)}"><header><span class="no">#${it.no}</span><h2>${esc(it.title)}</h2><p class="sub">${esc(it.subtitle)}</p></header>
        ${compareHtml}
        <div class="body"><div class="left">${imgs}${it.textHtml}</div><div class="right">${checks}${scoring}</div></div></section>`;
    })
    .join("");
  const parityHtml = parity.length
    ? `<section class="item"><header><h2>동일 매물 숫자 대조표 (딜카드 ↔ IM)</h2><p class="sub">자동 판정. 불일치는 빨간색으로 표시하며 숨기지 않습니다.</p></header>
      <table class="parity"><thead><tr><th>페어</th><th>항목</th><th>딜카드</th><th>IM</th><th>판정</th><th>기준</th></tr></thead><tbody>
      ${parity.map((p) => `<tr class="${p.pass === false ? "bad" : p.pass ? "ok" : ""}"><td>${esc(p.pair)}</td><td>${esc(p.field)}</td><td>${esc(p.dealcard)}</td><td>${esc(p.im)}</td><td>${p.pass === null ? "판정 불가" : p.pass ? "일치" : "불일치"}</td><td>${esc(p.note)}</td></tr>`).join("")}
      </tbody></table></section>`
    : "";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>크리딜 골든 10선 품평 보드 ${esc(stamp)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#F1F5F9;color:#0F172A;font-size:15px;line-height:1.6}
.top{position:sticky;top:0;z-index:5;background:#0F172A;color:#fff;padding:12px 20px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.top h1{font-size:17px;margin:0 12px 0 0}.top button{min-height:40px;border:0;border-radius:8px;padding:0 14px;font-weight:700;cursor:pointer}
.top .primary{background:#1D4ED8;color:#fff}.top .ghost{background:#fff;color:#0F172A}.top .prog{font-size:14px;opacity:.85}
.guide{max-width:1280px;margin:16px auto;background:#fff;border:1px solid #CBD5E1;border-radius:12px;padding:14px 18px;font-size:14px}
.item{max-width:1280px;margin:16px auto;background:#fff;border:1px solid #CBD5E1;border-radius:14px;padding:18px}
.item header{border-bottom:1px solid #E2E8F0;margin-bottom:12px}.item h2{display:inline;font-size:18px;margin:0}.no{display:inline-block;background:#0F172A;color:#fff;border-radius:6px;padding:0 8px;margin-right:8px;font-weight:800}
.sub{color:#475569;font-size:14px;margin:4px 0 10px}.body{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:18px}
@media(max-width:980px){.body{grid-template-columns:1fr}}
.imgs{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px;margin-bottom:10px}.imgs figure{margin:0;flex:0 0 auto}.imgs img{max-height:620px;border:1px solid #CBD5E1;border-radius:8px;display:block}
figcaption{font-size:14px;color:#475569}.checks{list-style:none;padding:0;margin:0 0 12px}.checks li{font-size:14px;padding:2px 0}.checks .ok{color:#047857}.checks .bad{color:#B91C1C;font-weight:700}
.axis{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px dashed #E2E8F0}.axis-l small{display:block;color:#64748B;font-size:14px}.axis-r label{margin-left:6px;font-size:14px}
.verdict{padding:8px 0}.verdict label{display:block;font-size:15px}.score textarea{width:100%;min-height:110px;border:1px solid #CBD5E1;border-radius:8px;padding:8px;font:inherit;font-size:14px}
.na{color:#B91C1C;font-weight:700}.nl-headline{font-size:20px;margin:0 0 8px}.nl-brief{background:#F8FAFC;border-radius:8px;padding:10px 10px 10px 28px}
.nl-card{border:1px solid #E2E8F0;border-radius:10px;padding:12px;margin:10px 0}.nl-card-no{font-size:14px;color:#64748B}.nl-card-head{font-weight:800;font-size:17px}
.kpi{display:inline-block;border-radius:999px;padding:2px 10px;margin:4px 6px 4px 0;font-size:14px;background:#F1F5F9}.kpi-red{background:#FEE2E2}.kpi-blue{background:#DBEAFE}.kpi-green{background:#D1FAE5}
.nl-point{background:#EFF6FF;border-radius:8px;padding:8px}.nl-src{font-size:14px;color:#64748B}
.tr-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.tr-card{border:1px solid #E2E8F0;border-radius:10px;padding:10px}.tr-top{display:flex;justify-content:space-between;font-size:14px}
.tr-val{font-size:20px;font-weight:800}.tr-delta{color:#1D4ED8;font-size:14px}.tr-head{font-weight:700;margin-top:6px}.tr-sub,.tr-state{font-size:14px;color:#475569}
pre.brief{white-space:pre-wrap;background:#F8FAFC;border-radius:8px;padding:10px;font:inherit;font-size:14px}.memo{background:#FFFBEB;border-radius:8px;padding:8px;font-size:14px}
.ba-wrap{background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:12px;margin-bottom:14px}
.ba-title{font-weight:800;font-size:14px;color:#0F172A;margin-bottom:8px}
.ba-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:860px){.ba-grid{grid-template-columns:1fr}}
.ba-col{background:#fff;border:1px solid #E2E8F0;border-radius:8px;padding:10px;font-size:14px}
.ba-before{border-left:4px solid #DC2626}.ba-after{border-left:4px solid #1D4ED8}
.ba-badge{display:inline-block;font-size:12px;font-weight:800;padding:2px 8px;border-radius:999px;margin-bottom:6px}
.ba-badge.bad{background:#FEE2E2;color:#991B1B}.ba-badge.ok{background:#DBEAFE;color:#1E40AF}
.ba-kv{margin-top:6px}.ba-k{font-size:12px;font-weight:700;color:#64748B;text-transform:uppercase}.ba-v{white-space:pre-wrap;color:#0F172A;margin-top:2px}
table.parity{width:100%;border-collapse:collapse;font-size:14px}table.parity th,table.parity td{border:1px solid #E2E8F0;padding:6px 8px;text-align:left}tr.bad td{background:#FEE2E2;color:#991B1B;font-weight:700}tr.ok td{background:#F0FDF4}
</style></head><body>
<div class="top"><h1>크리딜 골든 10선 품평 보드</h1><span class="prog" id="prog"></span>
<button class="primary" id="dl">결과 JSON 내려받기</button><button class="ghost" id="reset">입력 초기화</button></div>
<div class="guide"><b>진행 방법</b> — 각 산출물을 실제 고객에게 보낸다고 생각하고 세 관점(중개인·독자·편집자)을 1~5점으로 매긴 뒤, <b>그대로 보냄 / 고쳐서 보냄 / 못 보냄</b> 중 하나를 고르세요.
고칠 점은 문장 단위로 붉은펜 칸에 적어 주세요. 입력은 이 브라우저에 자동 저장됩니다. 끝나면 <b>결과 JSON 내려받기</b>를 눌러 파일을 전달해 주세요.
<br><small>생성 ${esc(new Date().toISOString())} · 원천: ${esc(BASE)} · 딜카드·IM은 일회용 테스트 계정으로 실서버에서 만든 뒤 삭제했습니다(이미지는 보드에만 보존).</small></div>
${parityHtml}${itemHtml}
<script>
const KEY="credeal-gold10-${esc(stamp)}";
const ITEMS=${JSON.stringify(items.filter((i) => i.available).map((i) => i.id))};
function collect(){const out={board:"${esc(stamp)}",scoredAt:new Date().toISOString(),items:{}};for(const id of ITEMS){const g=n=>{const el=document.querySelector('input[name="'+id+'-'+n+'"]:checked');return el?el.value:null};const ta=document.querySelector('textarea[name="'+id+'-redpen"]');out.items[id]={broker:g("broker")?Number(g("broker")):null,reader:g("reader")?Number(g("reader")):null,editor:g("editor")?Number(g("editor")):null,verdict:g("verdict"),redpen:ta?ta.value:""}}return out}
function save(){localStorage.setItem(KEY,JSON.stringify(collect()));const d=collect();const done=Object.values(d.items).filter(x=>x.verdict).length;document.getElementById("prog").textContent="판정 "+done+"/"+ITEMS.length}
function load(){try{const d=JSON.parse(localStorage.getItem(KEY)||"null");if(!d)return;for(const [id,v] of Object.entries(d.items||{})){for(const k of ["broker","reader","editor","verdict"]){if(v[k]!=null){const el=document.querySelector('input[name="'+id+'-'+k+'"][value="'+v[k]+'"]');if(el)el.checked=true}}const ta=document.querySelector('textarea[name="'+id+'-redpen"]');if(ta&&v.redpen)ta.value=v.redpen}}catch(e){}}
document.addEventListener("change",save);document.addEventListener("input",save);
document.getElementById("dl").onclick=()=>{const blob=new Blob([JSON.stringify(collect(),null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="gold10-verdict-${esc(stamp)}.json";a.click()};
document.getElementById("reset").onclick=()=>{if(confirm("입력을 모두 지울까요?")){localStorage.removeItem(KEY);location.reload()}};
load();save();
</script></body></html>`;
}

main().catch((err) => {
  console.error("gold10-board crashed:", err);
  process.exit(1);
});
