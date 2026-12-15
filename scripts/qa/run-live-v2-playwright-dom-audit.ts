/**
 * @file scripts/qa/run-live-v2-playwright-dom-audit.ts
 * @description Live Pipeline v2 Layer 2(L2):
 *   로컬 Next.js 프로덕션 빌드 서버(`next start`)를 기동하고 `/qa-live-showcase/v2` 에서
 *   실제 React 컴포넌트(<NewsletterPreviewCard />, <KakaoBubblePreview />)를 Playwright Chromium 으로 렌더링하여
 *   390px 모바일 + 21px(NL-GEN2-M2 xlarge) 바운딩 박스·넘침·잘림·겹침을 물리 감사하고
 *   L3 위원회 인화지용 2x Retina 셀 캡처 PNG를 저장한다.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import * as dotenv from "dotenv";
import { chromium } from "@playwright/test";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { LIVE_V2_GEN2_SHOWCASE_DATASET } from "@/lib/qa/live-v2-gen2-snapshot";
import type { LiveShowcaseFontScale } from "@/lib/qa/live-14case-showcase-types";
import { renderMagazineEmail } from "@/domain/magazine/email-template";
import { buildMonthlyDashboard, deriveDashboardRowsFromIssues } from "@/domain/magazine/monthly-dashboard";
import { runV9VisualDomAudit, type L2VisualDefect } from "./l2-visual-gates-v9";

export interface DomCaseAuditMetric {
  caseId: string;
  category: "newsletter" | "dealcard";
  fontScale: LiveShowcaseFontScale;
  viewport: string;
  horizontalOverflowPx: number;
  clippedElements: Array<{ tag: string; text: string; scrollW: number; clientW: number }>;
  overlappingPairs: Array<{ a: string; b: string; overlapArea: number }>;
  smallTouchTargets: Array<{ tag: string; text: string; heightPx: number }>;
  orphanWrapHeadings: string[];
  lineStartForbiddenTokens: string[];
  xlargeHeaderWraps: string[];
  xlargeSmallFonts: Array<{ tag: string; text: string; fontSizePx: number }>;
  hierarchyInversions: Array<{ title: string; titlePx: number; briefPx: number }>;
  truncatedDealComments: Array<{ text: string; scrollW: number; clientW: number; scrollH: number; clientH: number }>;
  v9VisualDefects?: L2VisualDefect[];
  p0DefectCount: number;
  p1FindingCount: number;
  screenshotPath: string;
}

export interface EmailSurfaceAuditMetric {
  caseId: string;
  fontScale: "normal" | "xlarge";
  subject: string;
  horizontalOverflowPx: number;
  minBodyFontPx: number;
  hasAdPrefix: boolean;
  hasUnsubscribeLink: boolean;
  hasNowrapSpans: boolean;
  v9VisualDefects?: L2VisualDefect[];
  passed: boolean;
  screenshotPath: string;
}

export interface LiveV2DomAuditReport {
  auditedAt: string;
  serverPort: number;
  totalCasesAudited: number;
  p0DefectCount: number;
  p1FindingCount: number;
  passed: boolean;
  cases: DomCaseAuditMetric[];
  desktopSanityChecks: Array<{
    caseId: string;
    horizontalOverflowPx: number;
    clippedCount: number;
  }>;
  emailSurfaceAudits?: EmailSurfaceAuditMetric[];
}

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, ".data", "qa-live-showcase");
const CELLS_DIR = path.join(ROOT, ".data", "qa-council", "live-v2-pack", "cells");
const REPORT_JSON_PATH = path.join(OUT_DIR, "LIVE_V2_L2_DOM_REPORT.json");
const REPORT_MD_PATH = path.join(OUT_DIR, "LIVE_V2_L2_DOM_REPORT.md");

async function waitForServerReady(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Next.js server failed to become ready at ${url} within ${timeoutMs}ms`);
}

function killProcessTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch {
    // ignore
  }
}

async function main(): Promise<void> {
  const dataset = LIVE_V2_GEN2_SHOWCASE_DATASET;
  const totalCases = dataset.newsletterCases.length + dataset.dealCardCases.length;
  if (totalCases === 0) {
    throw new Error(
      "LIVE_V2_GEN2_SHOWCASE_DATASET 가 비어 있습니다. 먼저 npm run qa:live-v2:generate 를 실행하십시오.",
    );
  }
  const baseUrlArg = process.argv.slice(2).find((a) => a.startsWith("--base-url="));
  const useDevServer = process.argv.includes("--dev");
  const newslettersOnly = process.argv.includes("--newsletters-only");
  const externalBaseUrl = baseUrlArg ? baseUrlArg.slice("--base-url=".length).replace(/\/+$/, "") : "";
  if (!externalBaseUrl && !useDevServer && !fs.existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
    throw new Error(".next 프로덕션 빌드가 없습니다. --dev 또는 --base-url 옵션을 사용하거나 먼저 빌드하십시오.");
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(CELLS_DIR, { recursive: true });

  const port = Number(process.env.QA_V2_DOM_PORT || 3099);
  const ephemeralQaKey = externalBaseUrl ? (process.env.QA_ACCESS_KEY || "") : `qa-v2-${randomUUID()}`;
  const baseUrl = externalBaseUrl || `http://127.0.0.1:${port}`;
  const qaParam = ephemeralQaKey ? `qaKey=${encodeURIComponent(ephemeralQaKey)}&` : "";
  const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

  let serverProc: ReturnType<typeof spawn> | null = null;
  const serverLogs: string[] = [];
  if (externalBaseUrl) {
    console.log(`[1/3] 원격 프로덕션 서버 대상 연결 확인 중 (${baseUrl})...`);
  } else {
    const nextCmd = useDevServer ? "dev" : "start";
    console.log(`[1/3] Next.js 서버 기동 중 (mode=${nextCmd}, port=${port})...`);
    serverProc = spawn(process.execPath, [nextBin, nextCmd, "-p", String(port)], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        ...(useDevServer ? {} : { NODE_ENV: "production" }),
        QA_ACCESS_KEY: ephemeralQaKey,
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    serverProc.stdout?.on("data", (d) => serverLogs.push(String(d)));
    serverProc.stderr?.on("data", (d) => serverLogs.push(String(d)));
  }

  try {
    const firstCase = dataset.newsletterCases[0] ?? dataset.dealCardCases[0];
    await waitForServerReady(
      `${baseUrl}/qa-live-showcase/v2?${qaParam}case=${firstCase.id}&embed=1`,
      useDevServer ? 90_000 : 45_000,
    );
    const orderedTargets: Array<{
      id: string;
      category: "newsletter" | "dealcard";
      scale: LiveShowcaseFontScale;
    }> = [
      ...dataset.newsletterCases.map((nl) => ({
        id: nl.id,
        category: "newsletter" as const,
        scale: nl.defaultFontScale,
      })),
      ...(newslettersOnly
        ? []
        : dataset.dealCardCases.map((dc) => ({
            id: dc.id,
            category: "dealcard" as const,
            scale: "normal" as const,
          }))),
    ];
    console.log(`[2/3] Playwright 실브라우저로 ${orderedTargets.length}종 실렌더링 바운딩 박스 감사 중...`);

    const browser = await chromium.launch({ headless: true });
    const caseMetrics: DomCaseAuditMetric[] = [];
    const desktopSanityChecks: Array<{
      caseId: string;
      horizontalOverflowPx: number;
      clippedCount: number;
    }> = [];
    const emailSurfaceAudits: EmailSurfaceAuditMetric[] = [];

    try {
      const mobileCtx = await browser.newContext({
        viewport: { width: 412, height: 900 },
        deviceScaleFactor: 2,
      });
      const page = await mobileCtx.newPage();

      for (const target of orderedTargets) {
        const url = `${baseUrl}/qa-live-showcase/v2?${qaParam}case=${encodeURIComponent(target.id)}&scale=${target.scale}&embed=1`;
        await page.goto(url, { waitUntil: "networkidle" });
        await page.locator("#qa-v2-capture-root").waitFor({ state: "visible", timeout: 15_000 });
        await page.evaluate(
          () =>
            document.fonts.ready.then(
              () => new Promise<void>((r) => requestAnimationFrame(() => r())),
            ),
        );

        const pngPath = path.join(CELLS_DIR, `${target.id}.png`);
        await page.locator("#qa-v2-capture-root").screenshot({ path: pngPath });

        const evalRes = await page.evaluate(() => {
          const root = document.getElementById("qa-v2-capture-root");
          if (!root) {
            return {
              horizontalOverflowPx: 999,
              clippedElements: [{ tag: "ROOT", text: "Missing root", scrollW: 0, clientW: 0 }],
              overlappingPairs: [],
              smallTouchTargets: [],
              orphanWrapHeadings: [],
              lineStartForbiddenTokens: [],
              xlargeHeaderWraps: [],
              xlargeSmallFonts: [],
              hierarchyInversions: [],
              truncatedDealComments: [],
            };
          }

          const rootRect = root.getBoundingClientRect();
          const horizontalOverflowPx = Math.max(
            0,
            Math.round(root.scrollWidth - root.clientWidth),
            Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
          );

          const clippedElements: Array<{
            tag: string;
            text: string;
            scrollW: number;
            clientW: number;
          }> = [];
          const leafBoxes: Array<{ label: string; rect: DOMRect; el: HTMLElement }> = [];

          const allEls = Array.from(root.querySelectorAll<HTMLElement>("*"));
          for (const el of allEls) {
            const style = window.getComputedStyle(el);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
              continue;
            }
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;

            if (rect.right > rootRect.right + 3) {
              const txt = (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 60);
              if (txt) {
                clippedElements.push({
                  tag: el.tagName,
                  text: txt,
                  scrollW: Math.round(rect.right - rootRect.left),
                  clientW: Math.round(rootRect.width),
                });
              }
            }

            if (
              (style.overflowX === "hidden" || style.textOverflow === "ellipsis") &&
              el.clientWidth > 10 &&
              el.scrollWidth > el.clientWidth + 4 &&
              el.childElementCount === 0
            ) {
              const txt = (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 60);
              if (txt) {
                clippedElements.push({
                  tag: el.tagName,
                  text: txt,
                  scrollW: Math.round(el.scrollWidth),
                  clientW: Math.round(el.clientWidth),
                });
              }
            }

            const isAuditedBadgeOrValueSpan =
              el.tagName === "SPAN" &&
              (el.classList.contains("axios-card-badge") ||
                el.classList.contains("axios-card-source") ||
                el.classList.contains("monthly-stat-pill") ||
                el.classList.contains("monthly-stat-bar-label") ||
                el.classList.contains("monthly-stat-bar-badge") ||
                el.classList.contains("monthly-stat-bar-value"));

            if (
              (el.innerText || "").trim().length > 0 &&
              !el.closest("details:not([open])") &&
              ((el.childElementCount === 0 && el.tagName !== "SPAN") || isAuditedBadgeOrValueSpan)
            ) {
              leafBoxes.push({
                label: `${el.tagName}${el.classList[0] ? `.${el.classList[0]}` : ""}:"${(el.innerText || "").trim().slice(0, 24)}"`,
                rect,
                el,
              });
            }
          }

          const overlappingPairs: Array<{ a: string; b: string; overlapArea: number }> = [];
          for (let i = 0; i < leafBoxes.length; i += 1) {
            for (let j = i + 1; j < leafBoxes.length; j += 1) {
              const A = leafBoxes[i];
              const B = leafBoxes[j];
              if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
              const ix = Math.max(0, Math.min(A.rect.right, B.rect.right) - Math.max(A.rect.left, B.rect.left));
              const iy = Math.max(0, Math.min(A.rect.bottom, B.rect.bottom) - Math.max(A.rect.top, B.rect.top));
              if (ix > 4 && iy > 4) {
                overlappingPairs.push({
                  a: A.label,
                  b: B.label,
                  overlapArea: Math.round(ix * iy),
                });
              }
            }
          }

          const smallTouchTargets: Array<{ tag: string; text: string; heightPx: number }> = [];
          for (const btn of Array.from(
            root.querySelectorAll<HTMLElement>("button[data-testid], [role='tab']"),
          )) {
            const r = btn.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && r.height < 42) {
              smallTouchTargets.push({
                tag: btn.tagName,
                text: (btn.innerText || "").trim().slice(0, 30),
                heightPx: Math.round(r.height),
              });
            }
          }

          const orphanWrapHeadings: string[] = [];
          const lineStartForbiddenTokens: string[] = [];
          const xlargeHeaderWraps: string[] = [];
          const orphanCandidates = Array.from(
            root.querySelectorAll<HTMLElement>(
              "h1, h2, h3, h4, [data-single-line-title='true'], [data-testid^='preview-postit-title-'], [data-testid^='preview-postit-brief-'], [data-testid='preview-featured-deals-section'] p, [data-testid='preview-market-briefing-bullets'] li, [data-testid='preview-market-briefing'] li",
            ),
          );
          const seenOrphanEls = new Set<HTMLElement>();
          for (const el of orphanCandidates) {
            if (seenOrphanEls.has(el)) continue;
            seenOrphanEls.add(el);
            const st = window.getComputedStyle(el);
            if (st.display === "none" || st.visibility === "hidden") continue;
            const txt = (el.innerText || "").trim().replace(/\s+/g, " ");
            if (!txt || txt.length < 8) continue;

            const textNodes: Text[] = [];
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let n = walker.nextNode();
            while (n) {
              const pEl = n.parentElement;
              const pStyle = pEl ? window.getComputedStyle(pEl) : null;
              if (
                (!pStyle || (pStyle.display !== "none" && pStyle.visibility !== "hidden")) &&
                (n.textContent || "").trim().length > 0
              ) {
                textNodes.push(n as Text);
              }
              n = walker.nextNode();
            }
            if (textNodes.length === 0) continue;

            const fullRange = document.createRange();
            const firstNode = textNodes[0];
            const lastNode = textNodes[textNodes.length - 1];
            const lastText = lastNode.textContent || "";
            fullRange.setStart(firstNode, 0);
            fullRange.setEnd(lastNode, lastText.length);
            const allRects = Array.from(fullRange.getClientRects()).filter(
              (r) => r.width > 0.5 && r.height > 0.5,
            );
            if (allRects.length < 2) continue;

            const lineTops: number[] = [];
            for (const r of allRects) {
              if (!lineTops.some((t) => Math.abs(t - r.top) <= 4)) {
                lineTops.push(r.top);
              }
            }
            lineTops.sort((a, b) => a - b);
            if (lineTops.length < 2) continue;

            const lastLineTop = lineTops[lineTops.length - 1];
            let tailChars = "";
            const charRange = document.createRange();
            outerScan: for (let ti = textNodes.length - 1; ti >= 0; ti -= 1) {
              const tNode = textNodes[ti];
              const s = tNode.textContent || "";
              for (let ci = s.length - 1; ci >= 0; ci -= 1) {
                charRange.setStart(tNode, ci);
                charRange.setEnd(tNode, ci + 1);
                const cRects = Array.from(charRange.getClientRects()).filter((r) => r.height > 0.5);
                if (cRects.length === 0) continue;
                const cTop = cRects[cRects.length - 1].top;
                if (cTop >= lastLineTop - 4) {
                  tailChars = s[ci] + tailChars;
                } else {
                  break outerScan;
                }
              }
            }

            const cleanTail = tailChars.replace(/[\s.,!?·)'"”’\]}%]+/g, "").trim();
            const tailWords = tailChars.trim().split(/\s+/).filter(Boolean);
            const isShortVerbOrphan =
              tailWords.length === 1 &&
              cleanTail.length >= 3 &&
              cleanTail.length <= 5 &&
              /(?:습니다|입니다|합니다|됩니다|남습니다|섭니다)$/.test(cleanTail);
            const isSuIsseumnidaOrphan = /^수\s+있습니다\.?$/.test(tailChars.trim());
            if ((cleanTail.length >= 1 && cleanTail.length <= 2) || isShortVerbOrphan || isSuIsseumnidaOrphan) {
              orphanWrapHeadings.push(`${txt.slice(0, 42)} (마지막줄 고아: "${tailChars.trim()}")`);
            }

            // 행두 금칙 검사 (P0): 둘째 줄 이상 첫머리가 '·', ',', '.', ')' 또는 '% 뒤 조사(로/은/는/이/가/을/를/에/의)'로 시작하면 P0
            const lineBuckets: string[] = lineTops.map(() => "");
            for (let ti = 0; ti < textNodes.length; ti += 1) {
              const tNode = textNodes[ti];
              const s = tNode.textContent || "";
              for (let ci = 0; ci < s.length; ci += 1) {
                charRange.setStart(tNode, ci);
                charRange.setEnd(tNode, ci + 1);
                const cRects = Array.from(charRange.getClientRects()).filter((r) => r.height > 0.5);
                if (cRects.length === 0) continue;
                const cTop = cRects[cRects.length - 1].top;
                let lineIdx = lineTops.findIndex((lt) => Math.abs(lt - cTop) <= 4);
                if (lineIdx < 0) {
                  let bestDiff = Infinity;
                  lineTops.forEach((lt, idx) => {
                    const d = Math.abs(lt - cTop);
                    if (d < bestDiff) {
                      bestDiff = d;
                      lineIdx = idx;
                    }
                  });
                }
                if (lineIdx >= 0) {
                  lineBuckets[lineIdx] += s[ci];
                }
              }
            }
            for (let li = 1; li < lineBuckets.length; li += 1) {
              const prevTrimEnd = lineBuckets[li - 1].trimEnd();
              const currTrimStart = lineBuckets[li].trimStart();
              if (!currTrimStart) continue;
              const startsWithForbiddenPunct = /^[·,.)%]/.test(currTrimStart);
              const splitAfterPercent =
                prevTrimEnd.endsWith("%") &&
                !/\s$/.test(lineBuckets[li - 1]) &&
                !/^\s/.test(lineBuckets[li]) &&
                /^[대로은는이가을를에의]/.test(currTrimStart);
              if (startsWithForbiddenPunct || splitAfterPercent) {
                lineStartForbiddenTokens.push(
                  `"${prevTrimEnd.slice(-10)}" / "${currTrimStart.slice(0, 12)}"`,
                );
              }
            }
          }

          const isXlargeScale = root.getAttribute("data-font-scale") === "xlarge";
          const xlargeSmallFonts: Array<{ tag: string; text: string; fontSizePx: number }> = [];
          if (isXlargeScale) {
            for (const card of Array.from(root.querySelectorAll<HTMLElement>("[data-testid^='preview-postit-card-']"))) {
              const badgeEl = card.querySelector<HTMLElement>(".axios-card-badge");
              const sourceEl = card.querySelector<HTMLElement>("[data-testid='axios-postit-source']");
              if (badgeEl && sourceEl) {
                const br = badgeEl.getBoundingClientRect();
                const sr = sourceEl.getBoundingClientRect();
                const ix = Math.max(0, Math.min(br.right, sr.right) - Math.max(br.left, sr.left));
                const iy = Math.max(0, Math.min(br.bottom, sr.bottom) - Math.max(br.top, sr.top));
                if (ix > 2 && iy > 2) {
                  xlargeHeaderWraps.push(
                    `겹침 "${(badgeEl.innerText || "").trim()}" ↔ "${(sourceEl.innerText || "").trim()}"`,
                  );
                }
              }
            }
            const xlargeScope = root.querySelector<HTMLElement>(":scope > div.p-3") ?? root;
            for (const el of Array.from(xlargeScope.querySelectorAll<HTMLElement>("*"))) {
              if (el.closest("details:not([open])") || el.closest("[aria-hidden='true']")) continue;
              if (el.classList.contains("monthly-stat-v-track")) continue;
              const rect = el.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) continue;
              const hasOwnText = Array.from(el.childNodes).some(
                (n) => n.nodeType === Node.TEXT_NODE && (n.textContent || "").trim().length > 0,
              );
              if (!hasOwnText && el.childElementCount > 0) continue;
              const txt = (el.innerText || "").trim();
              if (!txt) continue;
              const fs = parseFloat(window.getComputedStyle(el).fontSize || "0");
              if (fs > 0 && fs < 17.5 && xlargeSmallFonts.length < 15) {
                xlargeSmallFonts.push({
                  tag: `${el.tagName.toLowerCase()}.${Array.from(el.classList).slice(0, 2).join(".")}`,
                  text: txt.slice(0, 32),
                  fontSizePx: Math.round(fs * 10) / 10,
                });
              }
            }
            for (const rowEl of Array.from(
              xlargeScope.querySelectorAll<HTMLElement>(".monthly-stat-vertical-item"),
            )) {
              const r = rowEl.getBoundingClientRect();
              if (r.height > 76) {
                xlargeHeaderWraps.push(
                  `21px 표 행 과다 여백(${Math.round(r.height)}px > 76px): "${(rowEl.innerText || "").replace(/\s+/g, " ").trim().slice(0, 24)}"`,
                );
              }
            }
            for (const refEl of Array.from(root.querySelectorAll<HTMLElement>(".monthly-stat-axis-ref"))) {
              if (window.getComputedStyle(refEl).display === "none") {
                xlargeHeaderWraps.push(
                  `21px 차트 기준선 라벨 숨김(display:none): "${(refEl.textContent || "").trim()}"`,
                );
              }
            }
          }

          const hierarchyInversions: Array<{ title: string; titlePx: number; briefPx: number }> = [];
          for (const card of Array.from(root.querySelectorAll<HTMLElement>("[data-testid^='preview-postit-card-']"))) {
            const titleEl = card.querySelector<HTMLElement>("[data-testid^='preview-postit-title-']");
            const briefEl = card.querySelector<HTMLElement>("[data-testid^='preview-postit-brief-']");
            if (titleEl && briefEl) {
              const titlePx = parseFloat(window.getComputedStyle(titleEl).fontSize || "0");
              const briefPx = parseFloat(window.getComputedStyle(briefEl).fontSize || "0");
              if (titlePx > 0 && briefPx > 0 && titlePx < briefPx - 0.1) {
                hierarchyInversions.push({
                  title: (titleEl.innerText || "").trim().slice(0, 40),
                  titlePx: Math.round(titlePx * 10) / 10,
                  briefPx: Math.round(briefPx * 10) / 10,
                });
              }
            }
          }

          const truncatedDealComments: Array<{
            text: string;
            scrollW: number;
            clientW: number;
            scrollH: number;
            clientH: number;
          }> = [];
          for (const pEl of Array.from(
            root.querySelectorAll<HTMLElement>("[data-testid='preview-featured-deals-section'] p"),
          )) {
            const st = window.getComputedStyle(pEl);
            const hasClamp =
              st.webkitLineClamp && st.webkitLineClamp !== "none" && st.webkitLineClamp !== "unset";
            if (hasClamp || pEl.scrollHeight > pEl.clientHeight + 2 || pEl.scrollWidth > pEl.clientWidth + 3) {
              truncatedDealComments.push({
                text: (pEl.innerText || "").trim().slice(0, 50),
                scrollW: Math.round(pEl.scrollWidth),
                clientW: Math.round(pEl.clientWidth),
                scrollH: Math.round(pEl.scrollHeight),
                clientH: Math.round(pEl.clientHeight),
              });
            }
          }

          return {
            horizontalOverflowPx,
            clippedElements,
            overlappingPairs,
            smallTouchTargets,
            orphanWrapHeadings,
            lineStartForbiddenTokens,
            xlargeHeaderWraps,
            xlargeSmallFonts,
            hierarchyInversions,
            truncatedDealComments,
          };
        });

        const matchedNl = dataset.newsletterCases.find((n) => n.id === target.id);
        const v9VisualDefects =
          target.category === "newsletter" && matchedNl
            ? await runV9VisualDomAudit(page, {
                surface: target.scale === "xlarge" ? "web-21" : "web-15",
                cadence: matchedNl.cadence,
              })
            : [];
        const v9S1Count = v9VisualDefects.filter((d) => d.severity === "S1").length;
        const v9S2Count = v9VisualDefects.filter((d) => d.severity === "S2").length;

        const p0DefectCount =
          (evalRes.horizontalOverflowPx > 2 ? 1 : 0) +
          evalRes.clippedElements.length +
          evalRes.overlappingPairs.length +
          evalRes.lineStartForbiddenTokens.length +
          evalRes.xlargeHeaderWraps.length +
          evalRes.xlargeSmallFonts.length +
          evalRes.hierarchyInversions.length +
          evalRes.truncatedDealComments.length +
          v9S1Count;
        const p1FindingCount =
          evalRes.smallTouchTargets.length + evalRes.orphanWrapHeadings.length + v9S2Count;

        caseMetrics.push({
          caseId: target.id,
          category: target.category,
          fontScale: target.scale,
          viewport: "390px frame (412x900 @2x)",
          ...evalRes,
          v9VisualDefects,
          p0DefectCount,
          p1FindingCount,
          screenshotPath: path.relative(ROOT, pngPath).replace(/\\/g, "/"),
        });

        console.log(
          `  - ${target.id} (${target.scale}): overflow=${evalRes.horizontalOverflowPx}px clip=${evalRes.clippedElements.length} overlap=${evalRes.overlappingPairs.length} lineStartBad=${evalRes.lineStartForbiddenTokens.length} xlargeHdrWrap=${evalRes.xlargeHeaderWraps.length} xlargeSmall=${evalRes.xlargeSmallFonts.length} orphan=${evalRes.orphanWrapHeadings.length} v9Vis=${v9VisualDefects.length}`,
        );
        if (v9VisualDefects.length > 0) {
          for (const d of v9VisualDefects) {
            console.log(`      [${d.gateId}/${d.severity}] ${d.message} (${d.measuredValue})`);
          }
        }
      }

      // 4지면 이메일 HTML 실렌더링 감사 (표준 NL-GEN2-M3 + 시니어 21px xlarge NL-GEN2-M4)
      const emailTargets = dataset.newsletterCases.filter(
        (nl) => nl.id === "NL-GEN2-M3" || nl.id === "NL-GEN2-M4",
      );
      if (emailTargets.length > 0) {
        const emailCtx = await browser.newContext({
          viewport: { width: 412, height: 900 },
          deviceScaleFactor: 2,
        });
        const emailPage = await emailCtx.newPage();
        for (const nl of emailTargets) {
          const emailScale: "normal" | "xlarge" = nl.defaultFontScale === "xlarge" ? "xlarge" : "normal";
          const rendered = renderMagazineEmail({
            isAd: true,
            brokerName: nl.brokerName,
            officeName: nl.brokerOffice,
            brokerContact: nl.brokerPhone,
            officeRegNumber: nl.brokerOffice.includes("올림픽")
              ? "제11710-2026-00531호"
              : nl.brokerOffice.includes("판교")
                ? "제41135-2026-00274호"
                : "제11680-2026-00412호",
            senderAddress: nl.brokerOffice.includes("올림픽")
              ? "서울 송파구 올림픽로 300"
              : nl.brokerOffice.includes("판교")
                ? "경기 성남시 분당구 판교역로 235"
                : "서울 강남구 테헤란로 152",
            senderEmail: "briefing@credeal.net",
            consentDate: "2026-10-15",
            subscriberName: "김자산",
            unsubscribeUrl: "https://www.credeal.net/api/magazine/unsubscribe?token=demo-token",
            downgradeFrequencyUrl: "https://www.credeal.net/api/magazine/unsubscribe?token=demo-token&action=downgrade_monthly",
            fontScale: emailScale,
            edition: {
              title: nl.headline,
              headline: nl.briefingBody,
              date: nl.issueDate,
              cadence: nl.cadence,
              url: `https://www.credeal.net/magazine/demo-broker/${nl.issueDate}`,
              topNews: nl.unitIssues.map((u) => ({
                id: u.id,
                title: u.title,
                brief: u.brief,
                source: u.sources?.[0] ?? "공공·언론 보도",
                sources: u.sources,
                url: u.url,
                publishedAt: u.publishedAt,
              })),
              deals: nl.selectedDeals.map((d) => ({
                title: d.title,
                areaLabel: d.areaSignal || d.address,
                price: d.priceBand || d.price,
                yield: d.yield !== "-" ? d.yield : undefined,
                investmentPoint: nl.dealComments[d.id],
                dealUrl: `https://www.credeal.net/dc/${d.id}`,
              })),
              monthlyCharts: nl.monthlyCharts.map((c) => ({
                title: c.title,
                value: c.highlightMetric?.value,
                label: c.highlightMetric?.label,
                deltaText: c.highlightMetric?.deltaText,
                authorityLabel: c.authorityLabel,
                asOf: c.asOf,
                readingGuide: c.buyerImplication,
                sourceMode: c.sourceMode,
                series: (c.series || []).map((pt) => ({
                  label: pt.label,
                  value: pt.displayPrimary || String(pt.primaryValue),
                  secondary: pt.displaySecondary,
                })),
              })),
              monthlyDashboard: buildMonthlyDashboard({
                flowSummary: nl.briefingBody || nl.headline,
                rowsByCategory: deriveDashboardRowsFromIssues({
                  issues: nl.unitIssues,
                  monthlyCharts: nl.monthlyCharts,
                }),
              }),
            },
          });

          await emailPage.setContent(rendered.html, { waitUntil: "load" });
          const pngName = emailScale === "xlarge" ? `${nl.id}-email-xlarge.png` : `${nl.id}-email.png`;
          const emailPngPath = path.join(CELLS_DIR, pngName);
          await emailPage.screenshot({ path: emailPngPath, fullPage: true });
          const eMetrics = await emailPage.evaluate(() => {
            const overflowPx = Math.max(
              0,
              Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
            );
            const pSizes = Array.from(document.querySelectorAll<HTMLElement>("p, li"))
              .map((el) => parseFloat(window.getComputedStyle(el).fontSize || "0"))
              .filter((n) => Number.isFinite(n) && n > 0);
            const minBodyFontPx = pSizes.length > 0 ? Math.min(...pSizes) : 0;
            const nowrapCount = document.querySelectorAll('span[style*="white-space:nowrap"]').length;
            return { overflowPx, minBodyFontPx, nowrapCount };
          });
          const emailV9Defects = await runV9VisualDomAudit(emailPage, {
            surface: emailScale === "xlarge" ? "email-21" : "email-15",
            cadence: nl.cadence,
          });
          const hasAdPrefix = rendered.subject.startsWith("(광고)");
          const hasUnsubscribeLink = rendered.html.includes("수신거부");
          const hasNowrapSpans = eMetrics.nowrapCount > 0;
          const passed =
            eMetrics.overflowPx <= 2 &&
            hasAdPrefix &&
            hasUnsubscribeLink &&
            (emailScale !== "xlarge" || eMetrics.minBodyFontPx >= 18) &&
            emailV9Defects.filter((d) => d.severity === "S1").length === 0;
          if (emailV9Defects.length > 0) {
            for (const d of emailV9Defects) {
              console.log(`      [EMAIL ${nl.id} ${d.gateId}/${d.severity}] ${d.message} (${d.measuredValue})`);
            }
          }
          emailSurfaceAudits.push({
            caseId: nl.id,
            fontScale: emailScale,
            subject: rendered.subject,
            horizontalOverflowPx: eMetrics.overflowPx,
            minBodyFontPx: Math.round(eMetrics.minBodyFontPx * 10) / 10,
            hasAdPrefix,
            hasUnsubscribeLink,
            hasNowrapSpans,
            v9VisualDefects: emailV9Defects,
            passed,
            screenshotPath: path.relative(ROOT, emailPngPath).replace(/\\/g, "/"),
          });
          console.log(
            `  - [EMAIL] ${nl.id} (${emailScale}): overflow=${eMetrics.overflowPx}px minFont=${eMetrics.minBodyFontPx}px nowrap=${eMetrics.nowrapCount} pass=${passed}`,
          );
        }
        await emailCtx.close();
      }

      // Desktop sanity check on representative NL-GEN2-M2 (21px) & DC-GEN2-01
      const deskCtx = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        deviceScaleFactor: 1,
      });
      const deskPage = await deskCtx.newPage();
      const desktopTargetIds = newslettersOnly
        ? ["NL-GEN2-M2", "NL-GEN2-M4"].filter((id) => dataset.newsletterCases.some((n) => n.id === id))
        : ["NL-GEN2-M2", "DC-GEN2-01"];
      for (const sanityId of desktopTargetIds) {
        const sc = sanityId === "NL-GEN2-M2" || sanityId === "NL-GEN2-M4" ? "xlarge" : "normal";
        await deskPage.goto(
          `${baseUrl}/qa-live-showcase/v2?${qaParam}case=${sanityId}&scale=${sc}&embed=0`,
          { waitUntil: "networkidle" },
        );
        await deskPage.locator("#qa-v2-capture-root").waitFor({ state: "visible" });
        const dRes = await deskPage.evaluate(() => ({
          horizontalOverflowPx: Math.max(
            0,
            Math.round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
          ),
          clippedCount: Array.from(document.querySelectorAll<HTMLElement>("#qa-v2-capture-root *")).filter((el) => {
            const st = window.getComputedStyle(el);
            return (
              (st.overflowX === "hidden" || st.textOverflow === "ellipsis") &&
              el.childElementCount === 0 &&
              el.clientWidth > 10 &&
              el.scrollWidth > el.clientWidth + 4
            );
          }).length,
        }));
        desktopSanityChecks.push({ caseId: sanityId, ...dRes });
      }
      await deskCtx.close();
      await mobileCtx.close();
    } finally {
      await browser.close();
    }

    const emailFailCount = emailSurfaceAudits.filter((e) => !e.passed).length;
    const totalP0 = caseMetrics.reduce((a, b) => a + b.p0DefectCount, 0) + emailFailCount;
    const totalP1 = caseMetrics.reduce((a, b) => a + b.p1FindingCount, 0);
    const report: LiveV2DomAuditReport = {
      auditedAt: new Date().toISOString(),
      serverPort: port,
      totalCasesAudited: caseMetrics.length,
      p0DefectCount: totalP0,
      p1FindingCount: totalP1,
      passed: totalP0 === 0,
      cases: caseMetrics,
      desktopSanityChecks,
      emailSurfaceAudits,
    };

    fs.writeFileSync(REPORT_JSON_PATH, JSON.stringify(report, null, 2), "utf8");

    const mdLines: string[] = [
      `# Live Pipeline v2 Layer 2 (L2) Playwright DOM 물리 감사 리포트`,
      ``,
      `- 감사 시각: \`${report.auditedAt}\``,
      `- 대상 케이스: **${report.totalCasesAudited}건** (${externalBaseUrl ? `실 Vercel 프로덕션 \`${baseUrl}\`` : `실 Next.js 프로덕션 서버 \`:${port}\``} 렌더링)`,
      `- 종합 판정: **${report.passed ? "✅ PASS" : "❌ FAIL"}** (P0=${totalP0}건 · P1=${totalP1}건)`,
      ``,
      `| Case ID | Scale | Overflow(px) | Clipped | Overlap | Touch<42 | Orphan | Status |`,
      `|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|`,
      ...caseMetrics.map(
        (m) =>
          `| **${m.caseId}** | ${m.fontScale} | ${m.horizontalOverflowPx} | ${m.clippedElements.length} | ${m.overlappingPairs.length} | ${m.smallTouchTargets.length} | ${m.orphanWrapHeadings.length} | ${m.p0DefectCount === 0 ? "PASS" : "FAIL"} |`,
      ),
      ``,
    ];
    for (const m of caseMetrics.filter((x) => x.p0DefectCount > 0 || x.p1FindingCount > 0)) {
      mdLines.push(`### ${m.caseId} 상세 지적`);
      for (const c of m.clippedElements) mdLines.push(`- [CLIP] \`${c.tag}\` "${c.text}" (scrollW=${c.scrollW} > clientW=${c.clientW})`);
      for (const o of m.overlappingPairs) mdLines.push(`- [OVERLAP] ${o.a} ↔ ${o.b} (area=${o.overlapArea}px²)`);
      for (const ls of m.lineStartForbiddenTokens) mdLines.push(`- [LINE_START_FORBIDDEN P0] ${ls}`);
      for (const xw of m.xlargeHeaderWraps) mdLines.push(`- [XLARGE_HEADER_WRAP P0] ${xw}`);
      for (const xs of m.xlargeSmallFonts) {
        mdLines.push(`- [XLARGE_SMALL_FONT P0] \`${xs.tag}\` ${xs.fontSizePx}px "${xs.text}"`);
      }
      for (const h of m.hierarchyInversions) mdLines.push(`- [HIERARCHY P0] "${h.title}" title(${h.titlePx}px) < brief(${h.briefPx}px)`);
      for (const d of m.truncatedDealComments) mdLines.push(`- [DEAL_COMMENT_CLIP P0] "${d.text}" (${d.scrollW}x${d.scrollH} > ${d.clientW}x${d.clientH})`);
      for (const o of m.orphanWrapHeadings) mdLines.push(`- [ORPHAN P1] ${o}`);
      for (const t of m.smallTouchTargets) mdLines.push(`- [TOUCH P1] \`${t.tag}\` "${t.text}" (${t.heightPx}px)`);
    }
    fs.writeFileSync(REPORT_MD_PATH, mdLines.join("\n"), "utf8");

    console.log(`[3/3] L2 DOM 감사 완료: P0=${totalP0}건, P1=${totalP1}건 -> ${REPORT_MD_PATH}`);
    if (!report.passed) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("Server logs on error:\n", serverLogs.join("").slice(-2000));
    throw err;
  } finally {
    if (serverProc) killProcessTree(serverProc.pid);
  }
}

main().catch((err) => {
  console.error("run-live-v2-playwright-dom-audit 실패:", err);
  process.exit(1);
});
