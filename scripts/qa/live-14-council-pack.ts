/**
 * @file scripts/qa/live-14-council-pack.ts
 * @description 실파이프라인 직출 14종(부동산뉴스 6종 + 딜카드 8종) × 3대 프론티어 LLM(Claude · ChatGPT · Gemini)
 *   멀티모달 직교 감사 팩 빌더 (`npm run qa:live14:council-pack`).
 *
 * 생성 산출물 (`.data/qa-council/live-14-pack/` — Git 비추적 Rule 84 준수):
 *   1. `contact-sheet-live-newsletter-6.png` (3×2 고해상도 2x Retina 모바일 390px 인화지 · NL-LIVE-M2 21px 포함)
 *   2. `contact-sheet-live-dealcard-8.png`   (4×2 고해상도 2x Retina 카톡 4분할 말풍선 + 수신 상세 카드 인화지)
 *   3. `live-14-evidence-bundle.md`          (Part 0 대조군 4종 + 14종 [원문 입력 ↔ 산출물 슬롯] 1:1 대조 번들)
 *   4. `prompt-claude.md`, `prompt-chatgpt.md`, `prompt-gemini.md` (직교 역할별 전용 프롬프트 3종)
 *   5. `live-14-grounding.json`, `pack-manifest.json`, `HOW_TO_RUN_3_APPS.md`
 *
 * 보안 게이트: `runFinalPackEgressAudit` (`CC-05` Zero-PII / Zero Golden-Property Needle Leak) 강제 통과.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { execSync } from "node:child_process";
import * as dotenv from "dotenv";
import { chromium } from "@playwright/test";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL =
    "https://offline-council-pack.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "offline-council-pack-anon-key";
}

import { POST_IT_TONE_META } from "../../src/domain/magazine/issue-clustering";
import { MONTHLY_REGION_PRESETS } from "../../src/domain/magazine/monthly-stats-charts";
import { inferPublisherFromUrl, NEWS_CHANNEL_MAP, type NewsChannelId } from "../../src/domain/magazine/news-channels";
import { fictionalizeShowcaseTextForEgress } from "../../src/lib/qa/frontier-council/showcase-22-council";
import { FRONTIER_PROVIDERS } from "../../src/lib/qa/frontier-council/vocab";
import {
  buildLive14EvidenceBundleMarkdown,
  buildLive14GroundingCatalog,
  buildLive14ProviderPrompt,
  LIVE_14_COUNCIL_SCHEMA_VERSION,
  LIVE_14_FRONTIER_ROLES,
} from "../../src/lib/qa/live-14-council";
import { LIVE_14CASE_SHOWCASE_DATASET } from "../../src/lib/qa/live-14case-showcase-snapshot";
import type {
  LiveDealCardCaseRecord,
  LiveNewsletterCaseRecord,
} from "../../src/lib/qa/live-14case-showcase-types";
import { composeContactSheetPng } from "./council-pack/contact-sheet";
import { runFinalPackEgressAudit } from "./council-pack/egress";

interface CliArgs {
  skipCapture: boolean;
  injectTestNeedle: string | null;
}

function parseArgs(argv: string[]): CliArgs {
  let skipCapture = false;
  let injectTestNeedle: string | null = null;
  for (const a of argv) {
    if (a === "--skip-capture") skipCapture = true;
    else if (a.startsWith("--inject-test-needle=")) {
      injectTestNeedle = a.slice("--inject-test-needle=".length);
    }
  }
  return { skipCapture, injectTestNeedle };
}

function esc(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function eg(raw: unknown): string {
  return esc(fictionalizeShowcaseTextForEgress(String(raw ?? "")));
}

function egHtml(raw: unknown): string {
  return eg(raw)
    .replace(
      /((?:대출\s*|수익률\s*)?(?:연\s*)?\d+(?:\.\d+)?(?:%포인트|%p|%)(?:대)?(?:[은는이가을를의로와과도만까지부터]+)?|v\d{4}-H\d|[가-힣A-Za-z0-9]+·[가-힣A-Za-z0-9]+(?:·[가-힣A-Za-z0-9]+)*)/g,
      '<span style="white-space:nowrap;">$1</span>',
    )
    .replace(/\s+\(가정치\)/g, "&nbsp;(가정치)");
}

function egBriefHtml(raw: unknown): string {
  return egHtml(raw)
    .replace(/(\S+)\s+(시|때|후|중|수|번째)(?=[\s.,]|$)/g, "$1&nbsp;$2")
    .replace(/(\S+)\s+(수 있습니다\.)/g, "$1&nbsp;$2")
    .replace(/(\S+)\s+([가-힣]{1,4}\.)(?=$)/g, "$1&nbsp;$2");
}

function resolveGitShortSha(): string {
  try {
    return execSync("git rev-parse --short=8 HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return "local";
  }
}

function wrapCellDocument(innerHtml: string, baseFontPx: number): string {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 12px;
      background: #0E0F14;
      font-family: "Pretendard Variable", Pretendard, "Malgun Gothic", -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    #capture-card {
      width: 390px;
      background: #FFFFFF;
      border-radius: 26px;
      border: 6px solid #1E293B;
      overflow: hidden;
      font-size: ${baseFontPx}px;
      line-height: 1.5;
      color: #0F172A;
      word-break: keep-all;
      overflow-wrap: anywhere;
    }
    .bezel-bar {
      background: #0F172A;
      color: #F8FAFC;
      padding: 8px 14px;
      font-size: 12px;
      font-weight: 800;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #334155;
    }
    .bezel-scale {
      background: #1E293B;
      color: #38BDF8;
      border: 1px solid #38BDF855;
      border-radius: 999px;
      padding: 2px 8px;
      font-size: 11px;
      font-weight: 800;
    }
    .screen-body {
      padding: 16px;
      background: #FFFFFF;
    }
  </style>
</head>
<body>
  ${innerHtml}
</body>
</html>`;
}

function buildNewsletterCellHtml(nl: LiveNewsletterCaseRecord): string {
  const isXlarge = nl.defaultFontScale === "xlarge";
  const basePx = isXlarge ? 21 : 15;
  const scaleTag = isXlarge ? "아주 크게 21px" : "표준 15px";

  const bullets = nl.briefingBody
    .split(/\n+/)
    .map((l) => l.replace(/^[•·\-*]\s*/, "").trim())
    .filter(Boolean);

  const regionShort =
    MONTHLY_REGION_PRESETS.find((p) => p.key === nl.monthlyRegion)?.shortLabel ||
    nl.monthlyRegion;

      const chartValFontSize = isXlarge ? "17px" : "0.74em";
      const chartLabelFontSize = isXlarge ? "17px" : "0.74em";
      const chartMetaFontSize = isXlarge ? "16.5px" : "0.78em";
      const barTrackPx = isXlarge ? 56 : 44;
      const chartScopeLabel =
        nl.monthlyCharts.some((c) => c.regionLabel === "서울 공통 참고치")
          ? `서울 공통 · ${regionShort} 기준`
          : `${regionShort} 기준`;
      const chartsHtml =
    nl.cadence === "monthly" && nl.monthlyCharts.length > 0
      ? `<div style="margin:14px 0;display:flex;flex-direction:column;gap:11px;">
          <div style="display:flex;${isXlarge ? "flex-direction:column;align-items:flex-start;gap:2px;" : "justify-content:space-between;align-items:center;"}">
            <strong style="font-size:0.95em;color:#0F172A;word-break:keep-all;">${nl.monthlyCharts.every((c) => c.sourceMode === "reference_benchmark") ? "이달의 주요 참고 지표 2선" : "이달의 주요 시장 통계 2선"}</strong>
            <span style="font-size:${chartMetaFontSize};font-weight:700;color:#475569;">${eg(chartScopeLabel)}</span>
          </div>
          ${nl.monthlyCharts
            .slice(0, 2)
            .map((ch, idx) => {
              const series = Array.isArray(ch.series) ? ch.series : [];
              const maxV = Math.max(
                1,
                ...series.map((s) => Number(s.primaryValue || 0)),
              );
              const accent = idx === 0 ? "#0284C7" : "#4F46E5";
              const bg =
                idx === 0
                  ? "linear-gradient(145deg,#F8FCFF 0%,#EAF5FF 100%)"
                  : "linear-gradient(145deg,#FCFAFF 0%,#F1EEFF 100%)";
              const metricParts = String(ch.highlightMetric?.value || "")
                .split(/\s+·\s+/)
                .filter(Boolean);
              const metricHtml =
                isXlarge && metricParts.length > 1
                  ? `<div style="display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;">${metricParts.map((p) => `<span style="white-space:nowrap;">${eg(p)}</span>`).join("")}</div>`
                  : egHtml(ch.highlightMetric?.value || "");
              const chartBarsHtml =
                isXlarge && series.length >= 4
                  ? `<div style="display:flex;flex-direction:column;gap:7px;">
                      ${series
                        .map((pt) => {
                          const pct = Math.max(
                            8,
                            Math.round((Number(pt.primaryValue || 0) / maxV) * 100),
                          );
                          return `<div style="display:grid;grid-template-columns:minmax(96px,auto) 1fr auto;align-items:center;gap:8px;">
                            <span style="font-size:17px;font-weight:700;color:#334155;white-space:nowrap;">${eg(pt.label)}</span>
                            <div style="height:14px;background:#E2E8F0;border-radius:6px;overflow:hidden;">
                              <div style="width:${pct}%;height:100%;background:${accent};border-radius:6px;opacity:0.9;"></div>
                            </div>
                            <span style="font-size:17px;font-weight:800;color:#0F172A;white-space:nowrap;">${eg(pt.displayPrimary || pt.primaryValue)}</span>
                          </div>`;
                        })
                        .join("")}
                    </div>`
                  : `<div style="display:grid;grid-template-columns:repeat(${Math.min(6, Math.max(2, series.length))},1fr);gap:6px;align-items:start;">
                      ${series
                        .map((pt) => {
                          const h = Math.max(
                            10,
                            Math.round((Number(pt.primaryValue || 0) / maxV) * barTrackPx),
                          );
                          return `<div style="text-align:center;">
                            <div style="font-size:${chartValFontSize};font-weight:800;color:#1E293B;margin-bottom:3px;white-space:nowrap;">${eg(pt.displayPrimary || pt.primaryValue)}</div>
                            <div style="height:${barTrackPx}px;display:flex;align-items:flex-end;justify-content:center;">
                              <div style="width:100%;height:${h}px;background:${accent};border-radius:5px 5px 2px 2px;opacity:0.88;"></div>
                            </div>
                            <div style="font-size:${chartLabelFontSize};font-weight:700;color:#334155;margin-top:4px;line-height:1.25;word-break:keep-all;">${eg(pt.label)}</div>
                          </div>`;
                        })
                        .join("")}
                    </div>`;
              return `<div style="border-radius:18px;border:1px solid ${accent}44;background:${bg};padding:13px;">
                <div style="font-size:${chartMetaFontSize};font-weight:800;color:${accent};margin-bottom:2px;">지표 0${idx + 1} · ${eg(ch.regionLabel)}</div>
                <div style="font-size:${chartMetaFontSize};font-weight:600;color:#475569;margin-bottom:6px;word-break:keep-all;">${egHtml(ch.authorityLabel)}</div>
                <div style="font-weight:800;font-size:0.95em;color:#0F172A;line-height:1.35;word-break:keep-all;text-wrap:balance;">${egHtml(ch.title)}</div>
                <div style="font-weight:900;font-size:${isXlarge ? "1.02em" : "1.08em"};color:${accent};margin:3px 0 10px;word-break:keep-all;">${metricHtml}<div style="font-size:${chartMetaFontSize};font-weight:700;color:#334155;margin-top:2px;">${egHtml(ch.highlightMetric?.deltaText || "")}</div></div>
                ${chartBarsHtml}
              </div>`;
            })
            .join("")}
        </div>`
      : "";

  const issuesHtml = nl.unitIssues
    .map((iss, idx) => {
      const meta = POST_IT_TONE_META[iss.memoTone] ?? POST_IT_TONE_META.amber;
      const chMeta =
        (iss.channel && NEWS_CHANNEL_MAP[iss.channel as NewsChannelId]) ||
        NEWS_CHANNEL_MAP.real_estate;
      const rawSrc = (iss.sources && iss.sources[0]) || "";
      const resolvedSrc = /^https?:\/\//i.test(rawSrc)
        ? inferPublisherFromUrl(rawSrc) || inferPublisherFromUrl(iss.url) || "경제·업계 보도"
        : rawSrc;
      const src = /^https?:\/\//i.test(resolvedSrc) ? "경제·업계 보도" : resolvedSrc;
      const cardBorderLeft =
        iss.memoTone === "peach" ? "#FDBA74" : meta.glassAccent;
      return `<div style="border-radius:16px;border:1px solid #CBD5E1;border-left:4px solid ${cardBorderLeft};background:#FFFFFF;padding:13px;margin-bottom:10px;box-shadow:0 1px 2px rgba(15,23,42,0.04);">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 6px;margin-bottom:6px;">
          <span style="display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:2px 9px;font-size:0.78em;font-weight:800;background:${meta.glassPillBg};border:1px solid ${meta.glassPillBorder};color:${meta.badgeText};">
            <span>${esc(chMeta.emoji)}</span><span>${eg(chMeta.shortLabel)} 0${idx + 1}</span>
          </span>
          ${src ? `<span style="font-size:0.76em;font-weight:700;color:#64748B;">${eg(src)}</span>` : ""}
        </div>
        <div style="font-size:1.0em;font-weight:800;color:#0F172A;line-height:1.38;margin-bottom:5px;word-break:keep-all;overflow-wrap:break-word;text-wrap:balance;">${egHtml(iss.title)}</div>
        ${iss.subtitle ? `<div style="font-size:0.85em;font-weight:700;color:${meta.badgeText};margin-bottom:4px;">${egHtml(iss.subtitle)}</div>` : ""}
        <div style="font-size:0.91em;color:#1E293B;line-height:1.55;word-break:keep-all;overflow-wrap:break-word;text-wrap:pretty;">${egBriefHtml(iss.brief)}</div>
      </div>`;
    })
    .join("");

  const dealsHtml =
    nl.selectedDeals.length > 0
      ? `<div style="margin-top:14px;border-top:1px solid #E2E8F0;padding-top:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:0.95em;color:#0F172A;">추천 매물</strong>
            <span style="font-size:0.8em;font-weight:700;color:#475569;">${nl.selectedDeals.length}건</span>
          </div>
          ${nl.selectedDeals
            .map(
              (d) => `<div style="border-radius:15px;border:2px solid #FCD34D;overflow:hidden;margin-bottom:9px;background:#FFFFFF;">
              <div style="display:grid;grid-template-columns:1fr 1fr;background:#0F172A;color:#F8FAFC;font-size:${isXlarge ? "18px" : "0.82em"};font-weight:800;text-align:center;word-break:keep-all;">
                <div style="padding:${isXlarge ? "9px 7px" : "7px 6px"};border-right:1px solid #334155;border-bottom:1px solid #334155;">${egHtml(d.areaSignal || d.address)}</div>
                <div style="padding:${isXlarge ? "9px 7px" : "7px 6px"};border-bottom:1px solid #334155;color:#38BDF8;">${egHtml(d.assetType || "근린생활시설")}</div>
                <div style="padding:${isXlarge ? "9px 7px" : "7px 6px"};border-right:1px solid #334155;color:#E2E8F0;">${egHtml(d.areaLabel || "규모 상세확인")}</div>
                <div style="padding:${isXlarge ? "9px 7px" : "7px 6px"};color:#FBBF24;">${egHtml(d.priceBand || d.price)}</div>
              </div>
              <div style="padding:9px 11px;background:#FFFBEB;display:flex;flex-direction:${isXlarge ? "column" : "row"};align-items:${isXlarge ? "stretch" : "center"};justify-content:space-between;gap:8px;">
                <div style="font-size:${isXlarge ? "0.9em" : "0.84em"};font-weight:800;color:#0F172A;flex:1;min-width:0;word-break:keep-all;text-wrap:pretty;">${egBriefHtml(nl.dealComments[d.id] || d.title)}</div>
                <span style="flex-shrink:0;${isXlarge ? "align-self:flex-end;" : ""}background:#F59E0B;color:#0F172A;font-size:${isXlarge ? "16.5px" : "0.74em"};font-weight:900;padding:${isXlarge ? "8px 13px" : "4px 9px"};border-radius:7px;">상세 자료 보기 →</span>
              </div>
            </div>`,
            )
            .join("")}
        </div>`
      : "";

  const inner = `<div id="capture-card">
    <div class="bezel-bar">
      <span>${esc(nl.id)} · ${eg(nl.cadence.toUpperCase())} (${eg(nl.toneStance)})</span>
      <span class="bezel-scale">${scaleTag}</span>
    </div>
    <div class="screen-body">
      <div style="border-bottom:1px solid #E2E8F0;padding-bottom:11px;margin-bottom:12px;">
        <div style="display:inline-block;border-radius:999px;background:#EFF6FF;border:1px solid #BFDBFE;color:#1E3A8A;font-size:0.76em;font-weight:800;padding:3px 9px;margin-bottom:7px;">(광고) ${eg(nl.yearMonthLabel)} 부동산뉴스</div>
        <h2 style="margin:0 0 5px;font-size:1.15em;font-weight:900;color:#0F172A;line-height:1.34;word-break:keep-all;overflow-wrap:break-word;text-wrap:balance;">${egHtml(nl.headline)}</h2>
        <div style="font-size:0.8em;font-weight:700;color:#475569;">발행인: ${eg(nl.brokerName)}</div>
      </div>
      ${chartsHtml}
      <div style="border-radius:13px;background:#F8FAFC;border:1px solid #E2E8F0;padding:11px 13px;margin-bottom:12px;">
        ${bullets
          .map(
            (b) =>
              `<div style="display:flex;gap:6px;margin-bottom:4px;font-size:0.91em;font-weight:600;color:#1E293B;word-break:keep-all;overflow-wrap:break-word;text-wrap:pretty;"><span style="color:#1D4ED8;font-weight:900;">•</span><span>${egBriefHtml(b)}</span></div>`,
          )
          .join("")}
      </div>
      ${issuesHtml}
      ${dealsHtml}
      <div style="margin-top:12px;border-radius:13px;background:#F8FAFC;border:1px solid #E2E8F0;padding:11px 13px;font-size:0.78em;color:#475569;">
        <div style="font-weight:800;color:#0F172A;">${eg(nl.brokerName)} · ${eg(nl.brokerOffice)}</div>
        <div style="margin-top:2px;">상담 문의: ${eg(nl.brokerOffice)} 대표 창구 · <span style="text-decoration:underline;font-weight:700;color:#334155;">무료 수신거부 바로가기</span></div>
      </div>
    </div>
  </div>`;

  return wrapCellDocument(inner, basePx);
}

function buildDealCardCellHtml(dc: LiveDealCardCaseRecord): string {
  const card = dc.finalCard4;
  const tones = ["amber", "sky", "mint"] as const;
  const inner = `<div id="capture-card">
    <div class="bezel-bar">
      <span>${esc(dc.id)} · ${eg(card.posture)}</span>
      <span class="bezel-scale">390px 카톡+상세</span>
    </div>
    <div class="screen-body">
      <div style="background:#BACEE0;border-radius:16px;padding:13px;margin-bottom:13px;">
        <div style="font-size:0.74em;font-weight:800;color:#1E293B;margin-bottom:6px;">💬 카카오톡 공유 말풍선 썸네일</div>
        <div style="background:#FFFFFF;border-radius:14px;overflow:hidden;box-shadow:0 2px 8px rgba(15,23,42,0.12);">
          <div style="display:grid;grid-template-columns:1fr 1fr;aspect-ratio:1.91/1;background:#0F172A;color:#FFFFFF;font-weight:900;font-size:0.92em;text-align:center;">
            <div style="display:flex;align-items:center;justify-content:center;padding:8px;border-right:1px solid #334155;border-bottom:1px solid #334155;">${eg(card.region)}</div>
            <div style="display:flex;align-items:center;justify-content:center;padding:8px;border-bottom:1px solid #334155;color:#38BDF8;">${eg(card.use)}</div>
            <div style="display:flex;align-items:center;justify-content:center;padding:8px;border-right:1px solid #334155;color:#F1F5F9;">${eg(card.area || "—")}</div>
            <div style="display:flex;align-items:center;justify-content:center;padding:8px;color:#FBBF24;">${eg(card.priceBand)}</div>
          </div>
          <div style="padding:10px 12px;">
            <div style="font-weight:900;color:#0F172A;font-size:0.96em;">${eg(card.headline || "")}</div>
            <div style="font-size:0.78em;color:#64748B;margin-top:2px;">블라인드 매물 요약본 · credeal.net</div>
          </div>
        </div>
      </div>

      <div style="border-radius:16px;border:1px solid #CBD5E1;padding:14px;background:#FFFFFF;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;">
          <span style="background:#EFF6FF;color:#1D4ED8;border-radius:999px;padding:2px 9px;font-size:0.75em;font-weight:800;">블라인드 매물 핵심 요약</span>
          <span style="font-size:0.76em;color:#64748B;font-weight:700;">${eg(card.region)}</span>
        </div>
        <h3 style="margin:0 0 11px;font-size:1.08em;font-weight:900;color:#0F172A;line-height:1.34;">${eg(card.headline || "")}</h3>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:13px;">
          ${card.points
            .map((pt, idx) => {
              const m = POST_IT_TONE_META[tones[idx % 3]];
              return `<div style="border-radius:12px;border:1px solid ${m.glassPillBorder};border-left:4px solid ${m.glassAccent};background:${m.glassPillBg};padding:9px 11px;font-weight:800;color:#0F172A;font-size:0.92em;">
                <span style="color:${m.badgeText};margin-right:6px;">0${idx + 1}</span>${eg(pt)}
              </div>`;
            })
            .join("")}
        </div>
        <div style="font-size:0.76em;color:#475569;background:#F8FAFC;border-radius:9px;padding:8px 10px;margin-bottom:11px;">🔒 상세 지번·상호는 중개사 승인 후 공개</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div style="min-height:44px;border-radius:10px;border:1px solid #CBD5E1;display:flex;align-items:center;justify-content:center;font-size:0.84em;font-weight:800;color:#0F172A;">📞 전화하기</div>
          <div style="min-height:44px;border-radius:10px;background:#2563EB;display:flex;align-items:center;justify-content:center;font-size:0.84em;font-weight:800;color:#FFFFFF;">📄 상세자료 요청</div>
        </div>
      </div>
    </div>
  </div>`;

  return wrapCellDocument(inner, 15);
}

function buildHowToRunMarkdown(evaluatedBuild: string): string {
  return [
    `# 🚀 실파이프라인 14종 × 3대 프론티어 LLM 직교 감사 실행 가이드`,
    ``,
    `- 평가 빌드 스탬프: \`${evaluatedBuild}\``,
    `- 팩 경로: \`.data/qa-council/live-14-pack/\` (Git 비추적 보안 폴더)`,
    ``,
    `## Step 1. 3개 LLM 앱에 아래 파일을 첨부하고 전용 프롬프트를 붙여넣기`,
    ``,
    `공통 첨부 파일 (3개 앱 모두 동일하게 3개 파일 드래그 앤 드롭):`,
    `1. \`contact-sheet-live-newsletter-6.png\``,
    `2. \`contact-sheet-live-dealcard-8.png\``,
    `3. \`live-14-evidence-bundle.md\``,
    ``,
    `| 대상 앱 | 부여 역할 | 붙여넣을 프롬프트 파일 | 응답 저장 위치 |`,
    `|:---|:---|:---|:---|`,
    `| **Claude** | 한국어 편집장 & 20년차 빌딩 중개 대표 (정족수 투표 1) | \`prompt-claude.md\` | \`.data/qa-council/live-14-inbox/claude.json\` |`,
    `| **ChatGPT** | 원문 대조·법령·수치·블라인드 포렌식 감사관 (정족수 투표 2) | \`prompt-chatgpt.md\` | \`.data/qa-council/live-14-inbox/chatgpt.json\` |`,
    `| **Gemini** | 390px 모바일 & 21px 시니어 편집 디자인 디렉터 (시각 자문) | \`prompt-gemini.md\` | \`.data/qa-council/live-14-inbox/gemini.json\` |`,
    ``,
    `## Step 2. 응답 수거 및 3-Tier 합의 리포트 컴파일`,
    `채팅창에 각 모델의 JSON 응답을 바로 붙여넣어 주시거나, \`.data/qa-council/live-14-inbox/\`에 저장한 뒤 아래 명령을 실행하세요:`,
    "```powershell",
    `npm run qa:live14:council-ingest`,
    "```",
    `- 출력 리포트: \`.data/qa-council/LIVE_14_COUNCIL_REPORT.md\` 및 \`live-14-council-latest.json\``,
  ].join("\n");
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const packDir = path.join(rootDir, ".data", "qa-council", "live-14-pack");
  const cellsDir = path.join(packDir, "cells");
  const inboxDir = path.join(rootDir, ".data", "qa-council", "live-14-inbox");
  fs.mkdirSync(cellsDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });

  const evaluatedBuild = `cre-live14-${resolveGitShortSha()}`;
  const dataset = LIVE_14CASE_SHOWCASE_DATASET;
  const catalog = buildLive14GroundingCatalog(dataset);

  let nlSheetPath = path.join(packDir, "contact-sheet-live-newsletter-6.png");
  let dcSheetPath = path.join(packDir, "contact-sheet-live-dealcard-8.png");

  if (!args.skipCapture) {
    console.log(`[1/3] Playwright 실브라우저로 14종(뉴스 6 + 딜카드 8) 2x Retina 인화지 캡처 중...`);
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({
        viewport: { width: 430, height: 1200 },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();

      const nlCells: Array<{ pngPath: string }> = [];
      for (const nl of dataset.newsletterCases) {
        const html = buildNewsletterCellHtml(nl);
        await page.setContent(html, { waitUntil: "load" });
        const pngPath = path.join(cellsDir, `${nl.id}.png`);
        await page.locator("#capture-card").screenshot({ path: pngPath });
        nlCells.push({ pngPath });
      }

      const dcCells: Array<{ pngPath: string }> = [];
      for (const dc of dataset.dealCardCases) {
        const html = buildDealCardCellHtml(dc);
        await page.setContent(html, { waitUntil: "load" });
        const pngPath = path.join(cellsDir, `${dc.id}.png`);
        await page.locator("#capture-card").screenshot({ path: pngPath });
        dcCells.push({ pngPath });
      }

      await composeContactSheetPng({
        cells: nlCells,
        outFile: nlSheetPath,
        columns: 3,
        cellWidth: 820,
        cellHeight: 2250,
        gapPx: 24,
      });
      await composeContactSheetPng({
        cells: dcCells,
        outFile: dcSheetPath,
        columns: 4,
        cellWidth: 800,
        cellHeight: 1480,
        gapPx: 20,
      });
      console.log(`  -> 인화지 2장 합성 완료:`);
      console.log(`     1) ${nlSheetPath}`);
      console.log(`     2) ${dcSheetPath}`);
    } finally {
      await browser.close();
    }
  }

  console.log(`[2/3] 원문↔산출물 대조 번들 및 3대 LLM 직교 프롬프트 생성 중...`);
  let bundleMd = buildLive14EvidenceBundleMarkdown(catalog, {
    evaluatedBuild,
    generatedAt: dataset.generatedAt,
    modelSlug: dataset.modelSlug,
    liveNewsFetchedCount: dataset.liveNewsFetchedCount,
  });
  if (args.injectTestNeedle) {
    bundleMd += `\n<!-- INJECTED_TEST_NEEDLE: ${args.injectTestNeedle} -->\n`;
  }

  const groundingJson = JSON.stringify(
    {
      schemaVersion: LIVE_14_COUNCIL_SCHEMA_VERSION,
      evaluatedBuild,
      generatedAt: dataset.generatedAt,
      cases: catalog,
    },
    null,
    2,
  );

  const manifestJson = JSON.stringify(
    {
      schemaVersion: LIVE_14_COUNCIL_SCHEMA_VERSION,
      evaluatedBuild,
      packedAt: new Date().toISOString(),
      builderProvider: "gemini",
      roles: Object.fromEntries(
        FRONTIER_PROVIDERS.map((p) => [
          p,
          LIVE_14_FRONTIER_ROLES[p].specialistRole,
        ]),
      ),
      files: [
        "contact-sheet-live-newsletter-6.png",
        "contact-sheet-live-dealcard-8.png",
        "live-14-evidence-bundle.md",
        "prompt-claude.md",
        "prompt-chatgpt.md",
        "prompt-gemini.md",
        "live-14-grounding.json",
        "HOW_TO_RUN_3_APPS.md",
      ],
    },
    null,
    2,
  );

  const howToMd = buildHowToRunMarkdown(evaluatedBuild);

  const filesToWrite: Array<{ where: string; absPath: string; text: string }> = [
    {
      where: "evidence-bundle.md",
      absPath: path.join(packDir, "live-14-evidence-bundle.md"),
      text: bundleMd,
    },
    {
      where: "live-14-grounding.json",
      absPath: path.join(packDir, "live-14-grounding.json"),
      text: groundingJson,
    },
    {
      where: "pack-manifest.json",
      absPath: path.join(packDir, "pack-manifest.json"),
      text: manifestJson,
    },
    {
      where: "HOW_TO_RUN_3_APPS.md",
      absPath: path.join(packDir, "HOW_TO_RUN_3_APPS.md"),
      text: howToMd,
    },
  ];

  for (const prov of FRONTIER_PROVIDERS) {
    filesToWrite.push({
      where: `prompt-${prov}.md`,
      absPath: path.join(packDir, `prompt-${prov}.md`),
      text: buildLive14ProviderPrompt(prov, { evaluatedBuild }),
    });
  }

  for (const f of filesToWrite) {
    fs.writeFileSync(f.absPath, f.text, "utf8");
  }

  console.log(`[3/3] CC-05 외부 반출 보안 감사(runFinalPackEgressAudit) 실행 중...`);
  const egress = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles: filesToWrite,
  });

  if (!egress.passed) {
    console.error(
      `❌ CC-05 반출 감사 실패 (${egress.hits.length}건)! EGRESS_AUDIT.md를 확인하세요:`,
    );
    for (const h of egress.hits.slice(0, 15)) {
      console.error(`  - [${h.where}] ${h.kind}: ${h.sample}`);
    }
    process.exit(1);
  }

  console.log(`✅ CC-05 Zero-PII 반출 감사 통과 (0건 위반)!`);
  console.log(`📦 감사 팩 완료: ${packDir}`);
}

main().catch((err) => {
  console.error("live-14-council-pack 실패:", err);
  process.exit(1);
});
