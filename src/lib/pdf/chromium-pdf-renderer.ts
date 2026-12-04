/**
 * @file chromium-pdf-renderer.ts
 * @description Server-side Headless Chromium Vector PDF generator using puppeteer-core + @sparticuz/chromium.
 * Produces crisp 13.333in x 7.5in 16:9 vector PDFs with 100% selectable/searchable embedded Korean typography.
 */
import fs from 'fs';
import { createModuleLogger } from '@/lib/logger';

const log = createModuleLogger('chromium-pdf-renderer');

interface LaunchConfig {
  executablePath: string;
  args: string[];
  headless: true | 'shell';
}

function findFirstExistingPath(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function resolveChromiumLaunchConfig(): Promise<LaunchConfig> {
  const envPath = process.env.PDF_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    return {
      executablePath: envPath,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
      headless: true,
    };
  }

  if (process.platform === 'linux') {
    const chromiumMod = (await import('@sparticuz/chromium')).default;
    chromiumMod.setGraphicsMode = false;
    const execPath = await chromiumMod.executablePath();
    return {
      executablePath: execPath,
      args: [
        ...chromiumMod.args,
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--font-render-hinting=none',
      ],
      headless: 'shell',
    };
  }

  // Local dev/test (Windows / macOS): try Playwright's installed Chromium first, then Chrome/Edge binaries
  try {
    const pw = await import('playwright');
    const pwPath = pw?.chromium?.executablePath?.();
    if (pwPath && fs.existsSync(pwPath)) {
      return {
        executablePath: pwPath,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
        headless: true,
      };
    }
  } catch {
    // Playwright optional in production/trimmed test environments
  }

  const systemCandidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        ]
      : [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/usr/bin/google-chrome',
        ];

  const found = findFirstExistingPath(systemCandidates);
  if (!found) {
    throw new Error('CHROMIUM_EXECUTABLE_NOT_FOUND: PDF 생성을 위한 Chromium 실행 파일을 찾지 못했습니다.');
  }

  return {
    executablePath: found,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
    headless: true,
  };
}

export async function renderHtmlToVectorPdf(
  html: string,
  opts?: { timeoutMs?: number }
): Promise<Buffer> {
  const timeoutMs = opts?.timeoutMs ?? 30_000;
  const puppeteer = (await import('puppeteer-core')).default;
  const { executablePath, args, headless } = await resolveChromiumLaunchConfig();

  const launchArgs =
    headless === 'shell' ? await puppeteer.defaultArgs({ args, headless: 'shell' }) : args;

  const browser = await puppeteer.launch({
    executablePath,
    args: launchArgs,
    headless,
    defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 2 },
  });

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(timeoutMs);

    await page.setContent(html, {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });

    await page.evaluate(`(async () => {
      try {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
      } catch {}
      const imgs = Array.from(document.querySelectorAll('img'));
      await Promise.race([
        Promise.allSettled(
          imgs.map(
            (img) =>
              new Promise((resolve) => {
                if (img.complete) {
                  resolve();
                  return;
                }
                img.addEventListener('load', () => resolve(), { once: true });
                img.addEventListener('error', () => resolve(), { once: true });
              })
          )
        ),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
    })()`);

    const pdfUint8 = await page.pdf({
      width: '13.333in',
      height: '7.5in',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '0in', right: '0in', bottom: '0in', left: '0in' },
    });

    return Buffer.from(pdfUint8);
  } catch (err) {
    log.error({ err }, '[chromium-pdf] Failed generating vector PDF');
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}
