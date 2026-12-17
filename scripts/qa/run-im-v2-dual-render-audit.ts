/**
 * @file scripts/qa/run-im-v2-dual-render-audit.ts
 * @description Layer 2 Dual-Channel Physical & Visual Render Auditor (`npm run qa:im-v2:dual-audit`).
 *
 *  - PDF/HTML Channel: Playwright Chromium (1280x720 @2x) 실측 DOM 바운딩박스·오버플로우·최소폰트·웹폰트 로드·이미지 검증 + pdf-s{NN}.png 캡처
 *  - PPTX Channel: PowerPoint.Application COM SaveAs(PDF) + PyMuPDF 1920x1080 pptx-s{NN}.png 추출 (미설치 환경 시 LibreOffice 폴백)
 *  - Dual Parity: 동일 슬라이드 PNG 간 diffImages 정규화 비교 리포트 (.data/qa-im-v2/IM_V2_L2_DUAL_REPORT.json/.md)
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { diffImages } from '@/domain/building/mobile-im/quality/image-diff';
import type { ImV2GeneratedCaseRecord, ImV2ShowcaseDataset } from './generate-im-v2-holdout-showcase';

export interface ImV2DualFinding {
  severity: 'P0' | 'P1';
  channel: 'html-dom' | 'pptx-render' | 'dual-parity';
  variantKey: string;
  slideIndex?: number;
  message: string;
}

export interface ImV2DualSlideParity {
  slideIndex: number;
  pptxPngPath: string;
  pdfPngPath: string;
  diffRatio: number;
}

export interface ImV2DualCaseResult {
  caseId: string;
  variantKey: string;
  editorialEdition: string;
  pptxEngine: 'powerpoint-com' | 'libreoffice-fallback';
  pdfSlidePngCount: number;
  pptxSlidePngCount: number;
  meanParityDiffRatio: number;
  minComputedFontPx: number;
  overflowSlideCount: number;
  brokenImageCount: number;
  loadedFontFamilies: string[];
  p0DefectCount: number;
  p1FindingCount: number;
  findings: ImV2DualFinding[];
  slides: ImV2DualSlideParity[];
}

export interface ImV2DualAuditReport {
  schemaVersion: 'cre-im-v2-l2-dual/1.0';
  auditedAt: string;
  pptxEngine: 'powerpoint-com' | 'libreoffice-fallback';
  totalVariants: number;
  p0DefectCount: number;
  p1FindingCount: number;
  passed: boolean;
  variants: ImV2DualCaseResult[];
}

function findSoffice(): string | null {
  const cands = [
    process.env.SOFFICE_PATH,
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/usr/bin/soffice',
    '/usr/local/bin/soffice',
  ].filter(Boolean) as string[];
  for (const c of cands) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function runPptxLibreOfficeFallback(pptxAbs: string, outDir: string): void {
  const soffice = findSoffice() ?? 'soffice';
  fs.mkdirSync(outDir, { recursive: true });
  const conv = spawnSync(
    soffice,
    ['--headless', '--convert-to', 'pdf', '--outdir', outDir, pptxAbs],
    { encoding: 'utf8', timeout: 120_000 },
  );
  if (conv.status !== 0) {
    throw new Error(`LibreOffice convert-to pdf 실패: ${conv.stderr || conv.stdout}`);
  }
  const stem = path.basename(pptxAbs, path.extname(pptxAbs));
  const pdfPath = path.join(outDir, `${stem}.pdf`);
  const pyCode = [
    'import fitz, os, sys',
    'doc = fitz.open(sys.argv[1])',
    'out_dir = sys.argv[2]',
    'for i, page in enumerate(doc):',
    '    zoom = 1920.0 / max(page.rect.width, 1.0)',
    '    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)',
    '    pix.save(os.path.join(out_dir, f"pptx-s{i+1:02d}.png"))',
  ].join('\n');
  const py = spawnSync('python', ['-c', pyCode, pdfPath, outDir], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (py.status !== 0) {
    throw new Error(`PyMuPDF render 실패: ${py.stderr || py.stdout}`);
  }
  if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
}

function listPngs(dir: string, prefix: 'pptx-s' | 'pdf-s'): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.png'))
    .sort()
    .map((f) => path.join(dir, f));
}

function renderReportMarkdown(report: ImV2DualAuditReport): string {
  const lines: string[] = [
    `# IM Co-Evolution v2 — Layer 2 Dual-Channel Render Audit`,
    ``,
    `- **Schema**: \`${report.schemaVersion}\``,
    `- **Audited At**: ${report.auditedAt}`,
    `- **PPTX Engine**: \`${report.pptxEngine}\``,
    `- **Variants**: ${report.totalVariants}`,
    `- **Summary**: **P0 = ${report.p0DefectCount}** · P1 = ${report.p1FindingCount} · Status = **${report.passed ? 'PASS' : 'FAIL'}**`,
    ``,
    `| Variant | Edition | Slides (PPTX/PDF) | Loaded Fonts | Overflow | BrokenImg | Mean Diff | P0 | P1 |`,
    `|:---|:---|:---:|:---|---:|---:|---:|---:|---:|`,
  ];
  for (const v of report.variants) {
    lines.push(
      `| ${v.variantKey} | ${v.editorialEdition} | ${v.pptxSlidePngCount}/${v.pdfSlidePngCount} | ${v.loadedFontFamilies.join(', ') || '-'} | ${v.overflowSlideCount} | ${v.brokenImageCount} | ${(v.meanParityDiffRatio * 100).toFixed(1)}% | ${v.p0DefectCount} | ${v.p1FindingCount} |`,
    );
  }
  const findings = report.variants.flatMap((v) => v.findings);
  lines.push(``, `## Findings (${findings.length})`);
  if (findings.length === 0) {
    lines.push(`- 0건 (All Dual-Channel physical & parity checks passed)`);
  } else {
    for (const f of findings) {
      lines.push(
        `- **[${f.severity}] [${f.channel}]** \`${f.variantKey}\`${f.slideIndex ? ` (slide ${f.slideIndex})` : ''}: ${f.message}`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

interface DomAuditSlideMetric {
  slideIndex: number;
  overflowH: number;
  overflowW: number;
  brokenImages: number;
  minFontPx: number;
  lowContrastCount: number;
  lowContrastSample: string;
}

interface DomAuditPayload {
  fontsLoaded: string[];
  slideMetrics: DomAuditSlideMetric[];
}

interface DualAuditCacheEntry {
  cacheVersion: 'im-dual-cache/1';
  pptxSha256: string;
  htmlSha256: string;
  pptxEngine: 'powerpoint-com' | 'libreoffice-fallback';
  pptxSlideCount: number;
  htmlSlideCount: number;
  domAudit: DomAuditPayload;
  slides: ImV2DualSlideParity[];
}

function readAuditCache(cachePath: string): DualAuditCacheEntry | null {
  try {
    if (!fs.existsSync(cachePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as DualAuditCacheEntry;
    return raw?.cacheVersion === 'im-dual-cache/1' ? raw : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const auditStartedAt = Date.now();
  const isV25 = process.argv.includes('--v25') || process.argv.includes('--profile=v2.5');
  const noCache = process.argv.includes('--no-cache') || process.argv.includes('--fresh');
  const rootDir = process.cwd();
  const baseDir = path.join(rootDir, '.data', isV25 ? 'qa-im-v25' : 'qa-im-v2');
  const datasetPath = path.join(baseDir, 'im-v2-dataset.json');
  if (!fs.existsSync(datasetPath)) {
    throw new Error(`${datasetPath} 없음 — 먼저 npm run qa:im-v2:generate 실행 필요`);
  }

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as ImV2ShowcaseDataset;
  const allRecords: ImV2GeneratedCaseRecord[] = [...dataset.cases, ...dataset.editionVariants];
  const rendersRoot = path.join(baseDir, 'renders');
  fs.mkdirSync(rendersRoot, { recursive: true });

  // ── 0. Compute Content-Hash Cache Status (PPTX & HTML) ─────────────────
  interface VariantCachePlan {
    rec: ImV2GeneratedCaseRecord;
    outDir: string;
    cachePath: string;
    cache: DualAuditCacheEntry | null;
    htmlSha256: string;
    pptxHit: boolean;
    htmlHit: boolean;
  }

  const plans: VariantCachePlan[] = allRecords.map((rec) => {
    const outDir = path.join(rendersRoot, rec.variantKey);
    fs.mkdirSync(outDir, { recursive: true });
    const cachePath = path.join(outDir, '_audit-cache.json');
    const cache = noCache ? null : readAuditCache(cachePath);
    const htmlAbs = path.resolve(rootDir, rec.htmlPath);
    const htmlSha256 =
      rec.htmlSha256 ??
      crypto.createHash('sha256').update(fs.readFileSync(htmlAbs, 'utf8'), 'utf8').digest('hex');

    const pptxHit =
      !noCache &&
      Boolean(cache) &&
      cache!.pptxSha256 === rec.pptxSha256 &&
      cache!.pptxEngine === 'powerpoint-com' &&
      listPngs(outDir, 'pptx-s').length === rec.pptxSlideCount;

    const htmlHit =
      !noCache &&
      Boolean(cache) &&
      cache!.htmlSha256 === htmlSha256 &&
      listPngs(outDir, 'pdf-s').length === rec.htmlSlideCount &&
      Boolean(cache!.domAudit && Array.isArray(cache!.domAudit.slideMetrics));

    if (!pptxHit) {
      for (const old of listPngs(outDir, 'pptx-s')) fs.unlinkSync(old);
    }
    if (!htmlHit) {
      for (const old of listPngs(outDir, 'pdf-s')) fs.unlinkSync(old);
    }

    return { rec, outDir, cachePath, cache, htmlSha256, pptxHit, htmlHit };
  });

  const pptxHitsCount = plans.filter((p) => p.pptxHit).length;
  const htmlHitsCount = plans.filter((p) => p.htmlHit).length;

  // ── 1. Batch Export PPTX Slides via PowerPoint COM (cache-miss only) ────
  const batchJobs = plans
    .filter((p) => !p.pptxHit)
    .map((p) => ({
      pptxPath: path.resolve(rootDir, p.rec.pptxPath),
      outDir: p.outDir,
    }));

  let batchPptxEngine: 'powerpoint-com' | 'libreoffice-fallback' = 'powerpoint-com';
  if (batchJobs.length > 0) {
    const batchJsonPath = path.join(baseDir, '_com-batch.json');
    fs.writeFileSync(batchJsonPath, JSON.stringify(batchJobs, null, 2), 'utf8');

    const comScript = path.resolve(rootDir, 'scripts', 'qa', 'export-im-pptx-com.ps1');
    if (process.platform === 'win32' && fs.existsSync(comScript)) {
      console.log(`[L2 Dual-Audit] PowerPoint COM 배치 렌더 시작 (${batchJobs.length}/${plans.length}개 덱)...`);
      const comRes = spawnSync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', comScript, '-BatchJson', batchJsonPath],
        { encoding: 'utf8', timeout: 1_200_000 },
      );
      if (comRes.status !== 0) {
        console.warn(`⚠️ PowerPoint COM 실패 — LibreOffice 폴백 전환:\n${comRes.stderr || comRes.stdout}`);
        batchPptxEngine = 'libreoffice-fallback';
        for (const j of batchJobs) {
          runPptxLibreOfficeFallback(j.pptxPath, j.outDir);
        }
      }
    } else {
      batchPptxEngine = 'libreoffice-fallback';
      for (const j of batchJobs) {
        runPptxLibreOfficeFallback(j.pptxPath, j.outDir);
      }
    }
    if (fs.existsSync(batchJsonPath)) fs.unlinkSync(batchJsonPath);
  } else {
    console.log(`[L2 Dual-Audit] PPTX PNG 캐시 100% 적중 (${pptxHitsCount}/${plans.length}) — PowerPoint COM 스킵`);
  }

  // ── 2. Playwright Chromium DOM Audit & PNG Capture (4-worker parallel on miss) ─
  const domAuditByKey = new Map<string, DomAuditPayload>();
  for (const p of plans) {
    if (p.htmlHit && p.cache) {
      domAuditByKey.set(p.rec.variantKey, p.cache.domAudit);
    }
  }

  const htmlMissPlans = plans.filter((p) => !p.htmlHit);
  if (htmlMissPlans.length > 0) {
    const workerCount = Math.min(4, htmlMissPlans.length);
    console.log(
      `[L2 Dual-Audit] Playwright Chromium DOM 실측 및 PNG 캡처 시작 (${htmlMissPlans.length}/${plans.length}개 덱, workers=${workerCount})...`,
    );
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 2,
      });

      const auditOneHtmlPlan = async (page: Awaited<ReturnType<typeof context.newPage>>, plan: VariantCachePlan) => {
        const htmlAbs = path.resolve(rootDir, plan.rec.htmlPath);
        await page.goto(pathToFileURL(htmlAbs).href, { waitUntil: 'load', timeout: 30_000 });
        await page.evaluate(async () => {
          await (document as any).fonts.ready;
        });

        const domAudit = (await page.evaluate(() => {
          const fontsLoaded: string[] = [];
          for (const f of Array.from((document as any).fonts || []) as any[]) {
            if (f.status === 'loaded' && !fontsLoaded.includes(f.family)) {
              fontsLoaded.push(String(f.family).replace(/['"]/g, ''));
            }
          }
          const pages = Array.from(document.querySelectorAll('.im-slide-page')) as HTMLElement[];
          const slideMetrics = pages.map((el, idx) => {
            const overflowH = el.scrollHeight - el.clientHeight;
            const overflowW = el.scrollWidth - el.clientWidth;
            const imgs = Array.from(el.querySelectorAll('img')) as HTMLImageElement[];
            const brokenImages = imgs.filter((img) => !img.complete || img.naturalWidth === 0).length;

            let minFontPx = 999;
            let lowContrastCount = 0;
            let lowContrastSample = '';
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let node: Node | null;
            const rgbaRe = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i;
            while ((node = walker.nextNode())) {
              if (!node.nodeValue || !node.nodeValue.trim()) continue;
              const parent = node.parentElement;
              if (!parent) continue;
              const st = getComputedStyle(parent);
              if (st.display === 'none' || st.visibility === 'hidden') continue;
              if (parent.closest('.wm-overlay')) continue;
              const fsPx = parseFloat(st.fontSize || '12');
              if (Number.isFinite(fsPx) && fsPx > 0) {
                minFontPx = Math.min(minFontPx, fsPx);
                if (fsPx <= 14.7) {
                  const fgMatch = (st.color || '').match(rgbaRe);
                  const fgAlpha = fgMatch && fgMatch[4] !== undefined ? Number(fgMatch[4]) : 1;
                  if (fgMatch && fgAlpha > 0.5) {
                    let bgR = 255;
                    let bgG = 255;
                    let bgB = 255;
                    let cur: HTMLElement | null = parent;
                    while (cur) {
                      const bgMatch = (getComputedStyle(cur).backgroundColor || '').match(rgbaRe);
                      const bgAlpha = bgMatch && bgMatch[4] !== undefined ? Number(bgMatch[4]) : 1;
                      if (bgMatch && bgAlpha > 0.2) {
                        bgR = Number(bgMatch[1]);
                        bgG = Number(bgMatch[2]);
                        bgB = Number(bgMatch[3]);
                        break;
                      }
                      cur = cur.parentElement;
                    }
                    const fgS = [Number(fgMatch[1]) / 255, Number(fgMatch[2]) / 255, Number(fgMatch[3]) / 255];
                    const bgS = [bgR / 255, bgG / 255, bgB / 255];
                    const l1 =
                      0.2126 * (fgS[0] <= 0.03928 ? fgS[0] / 12.92 : Math.pow((fgS[0] + 0.055) / 1.055, 2.4)) +
                      0.7152 * (fgS[1] <= 0.03928 ? fgS[1] / 12.92 : Math.pow((fgS[1] + 0.055) / 1.055, 2.4)) +
                      0.0722 * (fgS[2] <= 0.03928 ? fgS[2] / 12.92 : Math.pow((fgS[2] + 0.055) / 1.055, 2.4));
                    const l2 =
                      0.2126 * (bgS[0] <= 0.03928 ? bgS[0] / 12.92 : Math.pow((bgS[0] + 0.055) / 1.055, 2.4)) +
                      0.7152 * (bgS[1] <= 0.03928 ? bgS[1] / 12.92 : Math.pow((bgS[1] + 0.055) / 1.055, 2.4)) +
                      0.0722 * (bgS[2] <= 0.03928 ? bgS[2] / 12.92 : Math.pow((bgS[2] + 0.055) / 1.055, 2.4));
                    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
                    if (ratio < 4.5) {
                      lowContrastCount++;
                      if (!lowContrastSample) {
                        lowContrastSample = `"${node.nodeValue.trim().slice(0, 24)}" (${ratio.toFixed(2)}:1 @ ${fsPx.toFixed(1)}px)`;
                      }
                    }
                  }
                }
              }
            }
            return {
              slideIndex: idx + 1,
              overflowH,
              overflowW,
              brokenImages,
              minFontPx: minFontPx === 999 ? 12 : Number(minFontPx.toFixed(1)),
              lowContrastCount,
              lowContrastSample,
            };
          });
          return { fontsLoaded, slideMetrics };
        })) as DomAuditPayload;

        const locators = page.locator('.im-slide-page');
        const domCount = await locators.count();
        for (let i = 0; i < domCount; i++) {
          const outPng = path.join(plan.outDir, `pdf-s${String(i + 1).padStart(2, '0')}.png`);
          await locators.nth(i).screenshot({ path: outPng });
        }
        domAuditByKey.set(plan.rec.variantKey, domAudit);
      };

      const pages = await Promise.all(Array.from({ length: workerCount }, () => context.newPage()));
      let cursor = 0;
      await Promise.all(
        pages.map(async (page) => {
          while (true) {
            const idx = cursor++;
            if (idx >= htmlMissPlans.length) break;
            await auditOneHtmlPlan(page, htmlMissPlans[idx]);
          }
          await page.close();
        }),
      );
    } finally {
      await browser.close();
    }
  } else {
    console.log(`[L2 Dual-Audit] HTML DOM/PNG 캐시 100% 적중 (${htmlHitsCount}/${plans.length}) — Chromium 스킵`);
  }

  // ── 3. Deterministic Finding Evaluation + Parallel Parity Diff ─────────
  const variantResults: ImV2DualCaseResult[] = [];
  for (const plan of plans) {
    const { rec, outDir, cachePath, cache, htmlSha256, pptxHit, htmlHit } = plan;
    const pptxEngine: 'powerpoint-com' | 'libreoffice-fallback' = pptxHit
      ? cache!.pptxEngine
      : batchPptxEngine;
    const domAudit = domAuditByKey.get(rec.variantKey)!;
    const findings: ImV2DualFinding[] = [];

    if (!domAudit.fontsLoaded.some((f) => f.includes('Pretendard'))) {
      findings.push({
        severity: 'P0',
        channel: 'html-dom',
        variantKey: rec.variantKey,
        message: `Chromium document.fonts에서 'Pretendard' 웹폰트 로드 확인 실패 (loaded=${domAudit.fontsLoaded.join(', ')})`,
      });
    }
    if (
      (rec.editorialEdition === 'heritage_comfort' || rec.editorialEdition === 'editorial_monograph') &&
      !domAudit.fontsLoaded.some((f) => f.includes('Gowun'))
    ) {
      findings.push({
        severity: 'P0',
        channel: 'html-dom',
        variantKey: rec.variantKey,
        message: `세리프 에디션(${rec.editorialEdition})에서 'Gowun Batang' 웹폰트 로드 실패`,
      });
    }

    let overflowSlideCount = 0;
    let brokenImageCount = 0;
    let minComputedFontPx = 999;

    for (const m of domAudit.slideMetrics) {
      minComputedFontPx = Math.min(minComputedFontPx, m.minFontPx);
      if (m.overflowH > 2 || m.overflowW > 2) {
        overflowSlideCount += 1;
        findings.push({
          severity: 'P0',
          channel: 'html-dom',
          variantKey: rec.variantKey,
          slideIndex: m.slideIndex,
          message: `DOM 오버플로우/클리핑 (overflowH=${m.overflowH}px, overflowW=${m.overflowW}px)`,
        });
      }
      if (m.brokenImages > 0) {
        brokenImageCount += m.brokenImages;
        findings.push({
          severity: 'P0',
          channel: 'html-dom',
          variantKey: rec.variantKey,
          slideIndex: m.slideIndex,
          message: `깨진 이미지 ${m.brokenImages}건 검출`,
        });
      }
      if (m.minFontPx < 8) {
        findings.push({
          severity: 'P0',
          channel: 'html-dom',
          variantKey: rec.variantKey,
          slideIndex: m.slideIndex,
          message: `초소형 텍스트(minFont=${m.minFontPx}px < 8px) 검출`,
        });
      } else if (m.minFontPx < 10) {
        findings.push({
          severity: 'P1',
          channel: 'html-dom',
          variantKey: rec.variantKey,
          slideIndex: m.slideIndex,
          message: `소형 캡션 텍스트(minFont=${m.minFontPx}px < 10px) 권고 하한 미달`,
        });
      }
      if (m.lowContrastCount > 0) {
        findings.push({
          severity: 'P1',
          channel: 'html-dom',
          variantKey: rec.variantKey,
          slideIndex: m.slideIndex,
          message: `소형 텍스트 명도 대비 4.5:1 미달 ${m.lowContrastCount}건 (${m.lowContrastSample})`,
        });
      }
    }

    const pptxPngs = listPngs(outDir, 'pptx-s');
    const pdfPngs = listPngs(outDir, 'pdf-s');
    if (pptxPngs.length === 0 || pdfPngs.length === 0 || pptxPngs.length !== pdfPngs.length) {
      findings.push({
        severity: 'P0',
        channel: 'dual-parity',
        variantKey: rec.variantKey,
        message: `실렌더 PNG 슬라이드 장수 불일치 (PPTX=${pptxPngs.length}, PDF=${pdfPngs.length})`,
      });
    }

    const pairCount = Math.min(pptxPngs.length, pdfPngs.length);
    const canReuseParity =
      pptxHit &&
      htmlHit &&
      cache !== null &&
      Array.isArray(cache.slides) &&
      cache.slides.length === pairCount &&
      cache.slides.every(
        (s) =>
          fs.existsSync(path.resolve(rootDir, s.pptxPngPath)) &&
          fs.existsSync(path.resolve(rootDir, s.pdfPngPath)),
      );

    const slideParities: ImV2DualSlideParity[] = canReuseParity
      ? cache!.slides
      : await Promise.all(
          Array.from({ length: pairCount }, async (_, i) => {
            const pBuf = fs.readFileSync(pptxPngs[i]);
            const hBuf = fs.readFileSync(pdfPngs[i]);
            const diff = await diffImages(pBuf, hBuf, {
              width: 640,
              height: 360,
              channelTolerance: 28,
            });
            return {
              slideIndex: i + 1,
              pptxPngPath: path.relative(rootDir, pptxPngs[i]).replace(/\\/g, '/'),
              pdfPngPath: path.relative(rootDir, pdfPngs[i]).replace(/\\/g, '/'),
              diffRatio: Number(diff.diffRatio.toFixed(4)),
            };
          }),
        );

    if (!pptxHit || !htmlHit || !canReuseParity) {
      const nextCache: DualAuditCacheEntry = {
        cacheVersion: 'im-dual-cache/1',
        pptxSha256: rec.pptxSha256,
        htmlSha256,
        pptxEngine,
        pptxSlideCount: pptxPngs.length,
        htmlSlideCount: pdfPngs.length,
        domAudit,
        slides: slideParities,
      };
      fs.writeFileSync(cachePath, JSON.stringify(nextCache), 'utf8');
    }

    const meanParityDiffRatio =
      slideParities.length > 0
        ? Number(
            (slideParities.reduce((s, x) => s + x.diffRatio, 0) / slideParities.length).toFixed(4),
          )
        : 1;

    variantResults.push({
      caseId: rec.caseId,
      variantKey: rec.variantKey,
      editorialEdition: rec.editorialEdition,
      pptxEngine,
      pdfSlidePngCount: pdfPngs.length,
      pptxSlidePngCount: pptxPngs.length,
      meanParityDiffRatio,
      minComputedFontPx: minComputedFontPx === 999 ? 12 : minComputedFontPx,
      overflowSlideCount,
      brokenImageCount,
      loadedFontFamilies: domAudit.fontsLoaded,
      p0DefectCount: findings.filter((f) => f.severity === 'P0').length,
      p1FindingCount: findings.filter((f) => f.severity === 'P1').length,
      findings,
      slides: slideParities,
    });
  }

  const reportPptxEngine: 'powerpoint-com' | 'libreoffice-fallback' = variantResults.some(
    (v) => v.pptxEngine === 'libreoffice-fallback',
  )
    ? 'libreoffice-fallback'
    : 'powerpoint-com';

  const p0DefectCount = variantResults.reduce((s, v) => s + v.p0DefectCount, 0);
  const p1FindingCount = variantResults.reduce((s, v) => s + v.p1FindingCount, 0);
  const report: ImV2DualAuditReport = {
    schemaVersion: 'cre-im-v2-l2-dual/1.0',
    auditedAt: new Date().toISOString(),
    pptxEngine: reportPptxEngine,
    totalVariants: variantResults.length,
    p0DefectCount,
    p1FindingCount,
    passed: p0DefectCount === 0,
    variants: variantResults,
  };

  const jsonPath = path.join(baseDir, 'IM_V2_L2_DUAL_REPORT.json');
  const mdPath = path.join(baseDir, 'IM_V2_L2_DUAL_REPORT.md');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(mdPath, renderReportMarkdown(report), 'utf8');

  const elapsedSec = ((Date.now() - auditStartedAt) / 1000).toFixed(1);
  console.log(
    `✅ L2 Dual-Audit 완료 (engine=${reportPptxEngine}, cacheHits=pptx ${pptxHitsCount}/${plans.length} | html ${htmlHitsCount}/${plans.length}, elapsed=${elapsedSec}s): variants=${report.totalVariants}, P0=${report.p0DefectCount}, P1=${report.p1FindingCount}`,
  );
  if (!report.passed) {
    for (const v of variantResults) {
      for (const f of v.findings.filter((x) => x.severity === 'P0')) {
        console.error(`  [P0] ${v.variantKey}: ${f.message}`);
      }
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ run-im-v2-dual-render-audit failed:', err);
  process.exit(1);
});
