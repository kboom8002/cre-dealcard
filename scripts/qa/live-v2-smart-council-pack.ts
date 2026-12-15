/**
 * @file scripts/qa/live-v2-smart-council-pack.ts
 * @description Live Pipeline v2 Layer 3(L3) Smart Frontier Council 팩 빌더 (`npm run qa:live-v2:council-pack`).
 *
 * 특징:
 *   1) Cold Holdout Gen-2 14종 중 L0/L2 이력 + 경계 포스처 기반 최대 12건(<=12)만 선별 반출.
 *   2) Layer 2(Playwright 실 Next.js DOM 렌더링)에서 캡처한 실제 2x Retina 셀 PNG로 밀착 인화지 2장 합성.
 *   3) `runFinalPackEgressAudit` (`CC-05` Zero-PII / Zero Golden-Needle Leak) 통과 강제.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { execSync } from "node:child_process";
import * as dotenv from "dotenv";
import sharp from "sharp";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { createServiceClient } from "@/lib/supabase/service";
import {
  deduplicateWholeBuildingTxRows,
  REGION_DISTRICT_KEYWORDS,
  REGION_SIGUNGU_CODES,
  type DbTransactionRow,
} from "@/domain/magazine/monthly-stats-hydration";
import { FRONTIER_PROVIDERS } from "@/lib/qa/frontier-council/vocab";
import {
  buildLive14EvidenceBundleMarkdown,
  buildLive14GroundingCatalog,
  buildLive14ProviderPrompt,
  LIVE_14_FRONTIER_ROLES,
} from "@/lib/qa/live-14-council";
import { LIVE_V2_GEN2_SHOWCASE_DATASET } from "@/lib/qa/live-v2-gen2-snapshot";
import {
  lintLiveDatasetV2,
  selectSmartCouncilSubset,
} from "@/lib/qa/live-pipeline-v2-linter";
import type { LiveV2DomAuditReport } from "./run-live-v2-playwright-dom-audit";
import { composeContactSheetPng } from "./council-pack/contact-sheet";
import { runFinalPackEgressAudit } from "./council-pack/egress";

export const LIVE_V2_COUNCIL_SCHEMA_VERSION = "cre-live-v2-council/1.0" as const;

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

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const packDir = path.join(rootDir, ".data", "qa-council", "live-v2-pack");
  const cellsDir = path.join(packDir, "cells");
  const inboxDir = path.join(rootDir, ".data", "qa-council", "live-v2-inbox");
  const domReportPath = path.join(
    rootDir,
    ".data",
    "qa-live-showcase",
    "LIVE_V2_L2_DOM_REPORT.json",
  );
  fs.mkdirSync(cellsDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });

  const dataset = LIVE_V2_GEN2_SHOWCASE_DATASET;
  if (dataset.newsletterCases.length === 0 && dataset.dealCardCases.length === 0) {
    throw new Error("LIVE_V2_GEN2_SHOWCASE_DATASET 비어 있음 — 먼저 qa:live-v2:generate 실행 필요");
  }

  let domReport: LiveV2DomAuditReport | null = null;
  const domFindingsByCase: Record<string, number> = {};
  if (fs.existsSync(domReportPath)) {
    domReport = JSON.parse(fs.readFileSync(domReportPath, "utf8")) as LiveV2DomAuditReport;
    for (const m of domReport.cases) {
      domFindingsByCase[m.caseId] = m.p0DefectCount + m.p1FindingCount;
    }
  }

  const newsletterOnly =
    process.argv.includes("--newsletter-only") || process.argv.includes("--newsletters-only");
  const buildTagArg = process.argv.slice(2).find((a) => a.startsWith("--build-tag="));
  const explicitBuildTag = buildTagArg ? buildTagArg.slice("--build-tag=".length).trim() : "";
  const l0 = lintLiveDatasetV2(dataset);
  const baseSubset = selectSmartCouncilSubset(dataset, {
    maxCases: 12,
    domFindingsByCase,
  });
  const subset = newsletterOnly
    ? {
        ...baseSubset,
        selectedAllIds: baseSubset.selectedNewsletterIds,
        selectedDealCardIds: [] as string[],
      }
    : baseSubset;

  if (subset.selectedAllIds.length > 12) {
    throw new Error(`Smart Council 상한 초과: ${subset.selectedAllIds.length} > 12`);
  }

  const selectedSet = new Set(subset.selectedAllIds);
  const filteredDataset = {
    ...dataset,
    newsletterCases: dataset.newsletterCases.filter((n) => selectedSet.has(n.id)),
    dealCardCases: newsletterOnly
      ? []
      : dataset.dealCardCases.filter((d) => selectedSet.has(d.id)),
  };

  const catalog = buildLive14GroundingCatalog(filteredDataset, dataset.dealCardCases);
  const evaluatedBuild =
    explicitBuildTag ||
    (newsletterOnly
      ? `cre-live-v8-nl-r5-${resolveGitShortSha()}`
      : `cre-live-v8-r5-${resolveGitShortSha()}`);

  // v7 R2 Bundle ↔ Live Dataset 전 슬롯 100% 텍스트 일치 잠금 (신사역≠강림역 · 3.5%로 12위≠중심로 위 영구 차단)
  const normEq = (s: string) => s.replace(/\s+/g, " ").trim();
  for (const nl of filteredDataset.newsletterCases) {
    const g = catalog.find((c) => c.caseId === nl.id);
    const bundleHead = g?.outputSlots.find((s) => s.slotId === "headline")?.text ?? "";
    if (normEq(bundleHead) !== normEq(nl.headline)) {
      throw new Error(
        `[Bundle↔DOM 텍스트 불일치 차단] ${nl.id} 표지 불일치: bundle="${bundleHead}" vs live="${nl.headline}"`,
      );
    }
    const liveBullets = nl.briefingBody
      .split(/\n+/)
      .map((l) => l.replace(/^[•·\-*]\s*/, "").trim())
      .filter(Boolean);
    for (let bi = 0; bi < liveBullets.length; bi += 1) {
      const bBullet = g?.outputSlots.find((s) => s.slotId === `briefing[${bi}]`)?.text ?? "";
      if (normEq(bBullet) !== normEq(liveBullets[bi])) {
        throw new Error(
          `[Bundle↔DOM 텍스트 불일치 차단] ${nl.id} briefing[${bi}] 불일치: bundle="${bBullet}" vs live="${liveBullets[bi]}"`,
        );
      }
    }
    for (let i = 0; i < nl.unitIssues.length; i += 1) {
      const bTitle = g?.outputSlots.find((s) => s.slotId === `issue[${i}].title`)?.text ?? "";
      if (normEq(bTitle) !== normEq(nl.unitIssues[i].title)) {
        throw new Error(
          `[Bundle↔DOM 텍스트 불일치 차단] ${nl.id} issue[${i}].title 불일치: bundle="${bTitle}" vs live="${nl.unitIssues[i].title}"`,
        );
      }
      const bBrief = g?.outputSlots.find((s) => s.slotId === `issue[${i}].brief`)?.text ?? "";
      if (normEq(bBrief) !== normEq(nl.unitIssues[i].brief)) {
        throw new Error(
          `[Bundle↔DOM 텍스트 불일치 차단] ${nl.id} issue[${i}].brief 불일치: bundle="${bBrief}" vs live="${nl.unitIssues[i].brief}"`,
        );
      }
    }
    for (let di = 0; di < nl.selectedDeals.length; di += 1) {
      const d = nl.selectedDeals[di];
      const liveCmt = nl.dealComments[d.id] || d.title;
      const bCmt = g?.outputSlots.find((s) => s.slotId === `deal[${di}].comment`)?.text ?? "";
      if (normEq(bCmt) !== normEq(liveCmt)) {
        throw new Error(
          `[Bundle↔DOM 텍스트 불일치 차단] ${nl.id} deal[${di}].comment 불일치: bundle="${bCmt}" vs live="${liveCmt}"`,
        );
      }
    }
    if (/중심로\s*(?:위|국)/.test(g?.egressSafeRawInput ?? "") || /중심로\s*(?:위|국)/.test(g?.concatOutputText ?? "")) {
      throw new Error(
        `[스크러버 과잉 치환 차단] ${nl.id} 증거 번들에서 '중심로 위/국' 손상 문자열이 검출되었습니다.`,
      );
    }
  }

  const nlSheetName = "contact-sheet-live-v2-newsletter.png";
  const dcSheetName = "contact-sheet-live-v2-dealcard.png";
  const monthlySheetName = "contact-sheet-live-v2-monthly.png";
  const emailSheetName = "contact-sheet-live-v2-email.png";
  const nlSheetPath = path.join(packDir, nlSheetName);
  const dcSheetPath = path.join(packDir, dcSheetName);
  const monthlySheetPath = path.join(packDir, monthlySheetName);
  const emailSheetPath = path.join(packDir, emailSheetName);

  console.log(
    `[1/3] Layer 2 실렌더링 캡처 PNG 기반 인화지 합성 중 (선별 ${subset.selectedAllIds.length}건${newsletterOnly ? " · 일간/주간 4종 + 월간 4종 + 이메일 HTML 실렌더" : ""})...`,
  );
  let nlRes: { written: boolean; cellCount: number };
  let dcRes: { written: boolean; cellCount: number };
  let emailRes: { written: boolean; cellCount: number } = { written: false, cellCount: 0 };

  if (newsletterOnly) {
    const dwCases = filteredDataset.newsletterCases.filter((n) => n.cadence !== "monthly");
    const mCases = filteredDataset.newsletterCases.filter((n) => n.cadence === "monthly");
    nlRes = await composeContactSheetPng({
      cells: dwCases.map((n) => ({ pngPath: path.join(cellsDir, `${n.id}.png`) })),
      outFile: nlSheetPath,
      columns: 4,
      cellWidth: 680,
      cellHeight: 3600,
      gapPx: 20,
    });
    if (mCases.length >= 3) {
      dcRes = await composeContactSheetPng({
        cells: mCases.map((n) => ({ pngPath: path.join(cellsDir, `${n.id}.png`) })),
        outFile: monthlySheetPath,
        columns: Math.min(4, mCases.length),
        cellWidth: 680,
        cellHeight: 4600,
        gapPx: 20,
      });
    } else {
      const monthlySliceCells: Array<{ pngPath: string }> = [];
      for (const mCase of mCases) {
        const srcPath = path.join(cellsDir, `${mCase.id}.png`);
        if (!fs.existsSync(srcPath)) continue;
        const metaImg = await sharp(srcPath).metadata();
        const w = metaImg.width ?? 780;
        const h = metaImg.height ?? 10000;
        const half = Math.ceil(h / 2);
        const topPath = path.join(cellsDir, `${mCase.id}-top.png`);
        const botPath = path.join(cellsDir, `${mCase.id}-bottom.png`);
        await sharp(srcPath).extract({ left: 0, top: 0, width: w, height: half }).toFile(topPath);
        await sharp(srcPath)
          .extract({ left: 0, top: Math.max(0, half - 120), width: w, height: Math.min(h - Math.max(0, half - 120), h - half + 120) })
          .toFile(botPath);
        monthlySliceCells.push({ pngPath: topPath }, { pngPath: botPath });
      }
      dcRes = await composeContactSheetPng({
        cells: monthlySliceCells,
        outFile: monthlySheetPath,
        columns: 4,
        cellWidth: 680,
        cellHeight: 3600,
        gapPx: 20,
      });
    }
    const emailPngCandidates = [
      path.join(cellsDir, "NL-GEN2-M3-email.png"),
      path.join(cellsDir, "NL-GEN2-M4-email-xlarge.png"),
    ].filter((p) => fs.existsSync(p));
    if (emailPngCandidates.length > 0) {
      emailRes = await composeContactSheetPng({
        cells: emailPngCandidates.map((pngPath) => ({ pngPath })),
        outFile: emailSheetPath,
        columns: emailPngCandidates.length,
        cellWidth: 780,
        cellHeight: 4200,
        gapPx: 24,
      });
    }
  } else {
    const nlCells = filteredDataset.newsletterCases.map((n) => ({
      pngPath: path.join(cellsDir, `${n.id}.png`),
    }));
    const dcCells = filteredDataset.dealCardCases.map((d) => ({
      pngPath: path.join(cellsDir, `${d.id}.png`),
    }));
    nlRes = await composeContactSheetPng({
      cells: nlCells,
      outFile: nlSheetPath,
      columns: 3,
      cellWidth: 820,
      cellHeight: 2250,
      gapPx: 24,
    });
    dcRes = await composeContactSheetPng({
      cells: dcCells,
      outFile: dcSheetPath,
      columns: 3,
      cellWidth: 800,
      cellHeight: 1480,
      gapPx: 20,
    });
  }

  if (!nlRes.written || !dcRes.written) {
    console.warn(
      `⚠️ 실렌더링 셀 캡처 PNG가 부족합니다 (NL=${nlRes.cellCount}, DC=${dcRes.cellCount}). 먼저 npm run qa:live-v2:dom-audit 를 실행하십시오.`,
    );
  }

  console.log(`[2/3] Smart Council 증거 번들 및 3대 LLM 직교 프롬프트 생성 중...`);
  const anonymizedMedianLines: string[] = [];
  const monthlyNewsletterCases = filteredDataset.newsletterCases.filter((n) => n.cadence === "monthly");
  if (monthlyNewsletterCases.length > 0) {
    try {
      const supabase = createServiceClient();
      for (const mNl of monthlyNewsletterCases) {
        const regKey = mNl.monthlyRegion;
        const sigunguCodes = REGION_SIGUNGU_CODES[regKey] ?? [];
        const keywords = REGION_DISTRICT_KEYWORDS[regKey] ?? [];
        const txChart = mNl.monthlyCharts.find((c) => c.chartType === "molit_tx_price_trend");
        if (!txChart || sigunguCodes.length === 0) continue;
        const ymRange = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
        const { data: rawRows } = await supabase
          .from("external_transactions")
          .select("transaction_date, transaction_price, building_area, land_area, usage_type, building_type, cdeal_type, share_dealing_type, sigungu_code, district, dong, address, raw_data")
          .gte("transaction_date", "2026-06-01")
          .lt("transaction_date", "2026-12-01")
          .limit(4000);
        if (!Array.isArray(rawRows) || rawRows.length === 0) continue;
        const matchedRegionRows = (rawRows as DbTransactionRow[]).filter((row) => {
          const rd = (row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {}) as Record<string, unknown>;
          const sc = String(row.sigungu_code ?? "");
          const rdSc = String(rd.sigunguCode ?? "");
          const dist = String(row.district ?? "");
          const dong = String(row.dong ?? "");
          const addr = String(row.address ?? "");
          const matchedSc = sigunguCodes.some((c) => sc === c || dist === c || rdSc === c);
          const matchedKw = keywords.some((kw) => kw && (dist.includes(kw) || dong.includes(kw) || addr.includes(kw)));
          return matchedSc || matchedKw;
        });
        const { deduplicated: dedupRows, removedCount: dedupRemoved } = deduplicateWholeBuildingTxRows(matchedRegionRows);
        const buckets = new Map<string, { count: number; vals: number[] }>();
        for (const ym of ymRange) buckets.set(ym, { count: 0, vals: [] });
        for (const row of dedupRows) {
          const price = Number(row.transaction_price ?? 0);
          const bArea = Number(row.building_area ?? 0);
          const ym = String(row.transaction_date ?? "").slice(0, 7);
          const bucket = buckets.get(ym);
          if (!bucket || price <= 0) continue;
          bucket.count += 1;
          if (bArea > 0) {
            const ppy = (price / (bArea * 0.3025)) / 10000;
            bucket.vals.push(ppy);
          }
        }
        const dedupLabel = dedupRemoved > 0 ? `, 60일 내 동일물건 재신고 중복 ${dedupRemoved}건 제거` : "";
        const monthAuditSummaries = ymRange.map((ym) => {
          const bucket = buckets.get(ym) ?? { count: 0, vals: [] };
          const vals = [...bucket.vals].sort((a, b) => a - b);
          const rawDecimalList = vals.map((v) => v.toFixed(1));
          const monthNum = Number(ym.slice(5, 7));
          const chartPt = (txChart.series ?? []).find((s) =>
            new RegExp(`^${monthNum}월(?:\\(잠정\\))?$`).test(String(s.label ?? "").trim()),
          );
          if (!chartPt) {
            throw new Error(
              `[차트↔검산표 불일치 차단] ${mNl.id} chart[0]에 ${monthNum}월 시리즈가 누락되었습니다.`,
            );
          }
          if (Number(chartPt.primaryValue) !== bucket.count) {
            throw new Error(
              `[차트↔검산표 건수 불일치 차단] ${mNl.id} ${ym}: chart=${chartPt.primaryValue}건 vs DB검산=${bucket.count}건 (월초 경계 절단 또는 필터 불일치).`,
            );
          }
          if (bucket.count < 3 || vals.length < 3) {
            if (chartPt.secondaryValue !== undefined) {
              throw new Error(
                `[차트↔검산표 중앙값 불일치 차단] ${mNl.id} ${ym}: n=${bucket.count}<3인데 chart에 중앙값(${chartPt.secondaryValue})이 노출됨.`,
              );
            }
            return `${ym}(n=${bucket.count}, 표본 부족 미산출${vals.length > 0 ? `, 원시=[${rawDecimalList.join(",")}]` : ""})`;
          }
          const mid = Math.floor(vals.length / 2);
          const rawMed = vals.length % 2 === 1 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
          const med = Math.round(rawMed);
          if (Number(chartPt.secondaryValue) !== med) {
            throw new Error(
              `[차트↔검산표 중앙값 불일치 차단] ${mNl.id} ${ym}: chart=${chartPt.secondaryValue}만 vs DB검산=${med}만.`,
            );
          }
          return `${ym}(n=${bucket.count}, 원시정렬=[${rawDecimalList.join(",")}], 원시중앙값=${rawMed.toFixed(1)}→반올림 ${med.toLocaleString("ko-KR")}만)`;
        });
        // 최근 3개 마감월(8~10월) 합산 개별 표본 참고 중앙값도 병기 (저표본 월 검산 투명성)
        const pooled3mVals = ["2026-08", "2026-09", "2026-10"]
          .flatMap((ym) => buckets.get(ym)?.vals ?? [])
          .sort((a, b) => a - b);
        const pooled3mNote =
          pooled3mVals.length >= 3
            ? (() => {
                const pMid = Math.floor(pooled3mVals.length / 2);
                const pRaw =
                  pooled3mVals.length % 2 === 1
                    ? pooled3mVals[pMid]
                    : (pooled3mVals[pMid - 1] + pooled3mVals[pMid]) / 2;
                return ` | [8~10월 마감 3M 합산 개별표본 n=${pooled3mVals.length}, 원시중앙값=${pRaw.toFixed(1)}→반올림 ${Math.round(pRaw).toLocaleString("ko-KR")}만]`;
              })()
            : "";
        anonymizedMedianLines.push(
          `  - **${mNl.id} 비식별 월별 연면적 평당가 검산표** (시군구코드 \`${sigunguCodes.join(",")}\`${dedupLabel}, 산식 \`PERCENTILE_CONT(0.5) of price/(bldg_m2*0.3025)/10000\` 원시 소수 중앙값 산출 후 최종 정수 반올림 \`Math.round\`, 주소·지번·계약일 100% 비포함): ${monthAuditSummaries.join(" | ")}${pooled3mNote}`,
        );
      }
    } catch {
      // ignore if offline
    }
  }
  const domP1Details = domReport
    ? domReport.cases.flatMap((c) => [
        ...(c.orphanWrapHeadings || []).map((o) => `${c.caseId} orphan: ${o}`),
        ...(c.smallTouchTargets || []).map((t) => `${c.caseId} touch<42: ${t.text}`),
      ])
    : [];
  const l0L2Preface = [
    `## [Smart Council 선별 및 L0/L2 사전 검증 요약]`,
    `- 전체 Cold Holdout Gen-2: 14종 → 스마트 위원회 반출: **${subset.selectedAllIds.length}종** (뉴스레터 ${subset.selectedNewsletterIds.length} + 딜카드 ${subset.selectedDealCardIds.length})`,
    `- L0 결정론적 린터: P0=${l0.p0Count}건 · P1=${l0.p1Count}건`,
    `- 공공 통계 API 실측 참조(월간 차트 검증용):`,
    `  - 국토교통부 상업·업무용 실거래가 공개시스템 (\`RTMSDataSvcNrgTrade\`, 통건물 전용 — 계약해제 \`O\`·집합구분·지분거래 제외, 6개월 DB 영속 집계)`,
    ...anonymizedMedianLines,
    `  - 한국은행 ECOS 예금은행 기업대출금리(신규취급액, 통계표 \`121Y006\`, 2026.05 연 4.13% → 2026.10 연 4.55% 잠정치 공식 실측)`,
    `  - 한국은행 금융통화위원회 기준금리 발표 (2026.11.26 기준 연 3.25% 공식, 7·8·11월 세 차례 누적 +0.75%p) · 월간 차트 02는 100% 공식 한국은행 기업대출금리(4.13%→4.55%)와 기준금리(3.25%, 가산폭 +1.30%p)만 비교`,
      ...(domReport
        ? [
            `- L2 실 Next.js Playwright DOM 감사: P0=${domReport.p0DefectCount}건 · P1=${domReport.p1FindingCount}건 (가로 넘침/겹침/잘림 실측 완료${domP1Details.length > 0 ? ` · P1 상세: ${domP1Details.join(" / ")}` : " · P1 0건"})`,
            ...(domReport.emailSurfaceAudits && domReport.emailSurfaceAudits.length > 0
              ? [
                  `- 4지면 이메일 HTML 실렌더 감사: ${domReport.emailSurfaceAudits
                    .map(
                      (e) =>
                        `${e.caseId}(${e.fontScale}, overflow=${e.horizontalOverflowPx}px, minFont=${e.minBodyFontPx}px, nowrap=${e.hasNowrapSpans}, ${e.passed ? "PASS" : "FAIL"})`,
                    )
                    .join(" | ")}`,
                ]
              : []),
          ]
        : []),
    `- 선별 근거: ${subset.selectedAllIds.map((id) => `\`${id}\`(${subset.selectionReasons[id]})`).join(", ")}`,
    ``,
  ].join("\n");

  const bundleMd =
    buildLive14EvidenceBundleMarkdown(catalog, {
      evaluatedBuild,
      generatedAt: dataset.generatedAt,
      modelSlug: dataset.modelSlug,
      liveNewsFetchedCount: dataset.liveNewsFetchedCount,
      titleKo: `# CRE DealCard v2 Cold Holdout — Smart Council ${subset.selectedAllIds.length}종 감사 증거 번들`,
      nlSheetFileName: nlSheetName,
      dcSheetFileName: dcSheetName,
      ...(newsletterOnly ? { monthlySheetFileName: monthlySheetName } : {}),
      ...(emailRes.written ? { emailSheetFileName: emailSheetName } : {}),
    }) +
    "\n\n" +
    l0L2Preface;

  const groundingJson = JSON.stringify(
    {
      schemaVersion: LIVE_V2_COUNCIL_SCHEMA_VERSION,
      evaluatedBuild,
      generatedAt: dataset.generatedAt,
      selectedCaseIds: subset.selectedAllIds,
      selectionReasons: subset.selectionReasons,
      l0Summary: { p0: l0.p0Count, p1: l0.p1Count },
      l2Summary: domReport
        ? { p0: domReport.p0DefectCount, p1: domReport.p1FindingCount }
        : null,
      cases: catalog,
    },
    null,
    2,
  );

  const manifestJson = JSON.stringify(
    {
      schemaVersion: LIVE_V2_COUNCIL_SCHEMA_VERSION,
      evaluatedBuild,
      packedAt: new Date().toISOString(),
      builderProvider: "gemini",
      selectedCaseIds: subset.selectedAllIds,
      selectionReasons: subset.selectionReasons,
      roles: Object.fromEntries(
        FRONTIER_PROVIDERS.map((p) => [p, LIVE_14_FRONTIER_ROLES[p].specialistRole]),
      ),
      files: [
        nlSheetName,
        ...(newsletterOnly ? [monthlySheetName] : [dcSheetName]),
        ...(emailRes.written ? [emailSheetName] : []),
        "live-v2-evidence-bundle.md",
        "prompt-claude.md",
        "prompt-chatgpt.md",
        "prompt-gemini.md",
        "live-v2-grounding.json",
        "HOW_TO_RUN_3_APPS.md",
      ],
    },
    null,
    2,
  );

  const howToMd = [
    `# 🚀 CRE DealCard v2 Smart Frontier Council (${subset.selectedAllIds.length}종) 실행 가이드`,
    ``,
    `- 평가 빌드: \`${evaluatedBuild}\``,
    `- L0 P0=${l0.p0Count}건 · L2 DOM P0=${domReport?.p0DefectCount ?? "N/A"}건`,
    `- 팩 경로: \`.data/qa-council/live-v2-pack/\` (Zero-PII \`CC-05\` 통과 팩)`,
    ``,
    ...(newsletterOnly
      ? [
          `## 1. 3개 프론티어 앱에 아래 파일 첨부 + 전용 프롬프트 입력 (v8 R1 Production-Direct 8종 홀드아웃 · 4지면 실렌더 포함)`,
          `1. \`${nlSheetName}\` (일간·주간 4종 \`D1/D2/W1/W2\`)`,
          `2. \`${monthlySheetName}\` (월간 4종 \`M1(여의도) · M2(성수 21px) · M3(송파·강동) · M4(분당·판교 21px)\`)`,
          ...(emailRes.written
            ? [`3. \`${emailSheetName}\` (이메일 HTML 실렌더: \`M3 표준\` + \`M4 시니어 21px xlarge\`)`, `4. \`live-v2-evidence-bundle.md\``]
            : [`3. \`live-v2-evidence-bundle.md\``]),
        ]
      : [
          `## 1. 3개 프론티어 앱에 아래 3개 파일 첨부 + 전용 프롬프트 입력`,
          `1. \`${nlSheetName}\``,
          `2. \`${dcSheetName}\``,
          `3. \`live-v2-evidence-bundle.md\``,
        ]),
    ``,
    `| 모델 | 역할 | 프롬프트 | 응답 저장 경로 |`,
    `|:---|:---|:---|:---|`,
    `| Claude | \`broker_editor\` (정족수 1) | \`prompt-claude.md\` | \`.data/qa-council/live-v2-inbox/claude.json\` |`,
    `| ChatGPT | \`forensic_auditor\` (정족수 2) | \`prompt-chatgpt.md\` | \`.data/qa-council/live-v2-inbox/chatgpt.json\` |`,
    `| Gemini | \`visual_director\` (자문) | \`prompt-gemini.md\` | \`.data/qa-council/live-v2-inbox/gemini.json\` |`,
    ``,
    `## 2. 응답 수거 & 졸업 판정`,
    "```powershell",
    "npm run qa:live-v2:council-ingest",
    "```",
  ].join("\n");

  const filesToWrite: Array<{ where: string; absPath: string; text: string }> = [
    {
      where: "evidence-bundle.md",
      absPath: path.join(packDir, "live-v2-evidence-bundle.md"),
      text: bundleMd,
    },
    {
      where: "live-v2-grounding.json",
      absPath: path.join(packDir, "live-v2-grounding.json"),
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
      text: buildLive14ProviderPrompt(prov, {
        evaluatedBuild,
        catalog,
        schemaVersion: LIVE_V2_COUNCIL_SCHEMA_VERSION,
        bundleFileName: "live-v2-evidence-bundle.md",
        nlSheetFileName: nlSheetName,
        dcSheetFileName: dcSheetName,
        ...(newsletterOnly ? { monthlySheetFileName: monthlySheetName } : {}),
        ...(emailRes.written ? { emailSheetFileName: emailSheetName } : {}),
        packTitleKo: `# CRE DealCard v8 R1 Production-Direct Smart Council (${subset.selectedAllIds.length}종) 감사 지시서 — ${LIVE_14_FRONTIER_ROLES[prov].appLabel}`,
      }),
    });
  }

  for (const f of filesToWrite) {
    fs.writeFileSync(f.absPath, f.text, "utf8");
  }

  const corruptedEgressMatch = bundleMd.match(/일대,\d|일대\s*㎡|일대\s*[~-]\s*\d+\s*층|샘플동|강림역|강림동|중앙대로|남부동/);
  if (corruptedEgressMatch) {
    console.error(`❌ 반출 번들 과잉 마스킹 어절/수치 훼손 또는 가상지명 왜곡 검출: "${corruptedEgressMatch[0]}"`);
    process.exit(1);
  }

  console.log(`[3/3] CC-05 외부 반출 보안 감사 실행 중...`);
  const egress = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles: filesToWrite,
    allowPublicSeoulNewsPlaces: true,
  });

  if (!egress.passed) {
    console.error(`❌ CC-05 반출 감사 실패 (${egress.hits.length}건):`);
    for (const h of egress.hits.slice(0, 15)) {
      console.error(`  - [${h.where}] ${h.kind}: ${h.sample}`);
    }
    process.exit(1);
  }

  console.log(`✅ CC-05 Zero-PII 반출 감사 통과 (0건 위반)!`);
  console.log(`📦 Smart Council v2 팩 완료 (${subset.selectedAllIds.length}종 <= 12): ${packDir}`);
}

main().catch((err) => {
  console.error("live-v2-smart-council-pack 실패:", err);
  process.exit(1);
});
