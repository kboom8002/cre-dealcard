/**
 * @file scripts/qa/council-pack/newsletter-render.ts
 * @description Renders the 3 Fictional Newsletter Editions (`monthly`, `daily`, `special`)
 *   into 390px mobile screenshots and `CouncilGroundTruthEntry` catalog entries.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Browser } from '@playwright/test';
import {
  scrubCouncilTextPreservingDates,
  type CouncilGroundTruthEntry,
  type NewsletterEdition,
} from '../../../src/lib/qa/frontier-council';
import { renderFictionalNewsletterHtmls } from '../council-fixtures/newsletter-fictional';

export interface RenderedNewsletterShot {
  edition: NewsletterEdition;
  pngPath: string;
}

export interface NewsletterRenderPackResult {
  shots: RenderedNewsletterShot[];
  catalogEntries: CouncilGroundTruthEntry[];
}

export async function renderCouncilNewsletterSurfaces(params: {
  browser: Browser;
  outDir: string;
}): Promise<NewsletterRenderPackResult> {
  fs.mkdirSync(params.outDir, { recursive: true });
  const editions = renderFictionalNewsletterHtmls();

  const ctx = await params.browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'ko-KR',
  });
  const shots: RenderedNewsletterShot[] = [];
  const catalogEntries: CouncilGroundTruthEntry[] = [];

  try {
    const page = await ctx.newPage();
    for (const ed of editions) {
      const htmlPath = path.join(params.outDir, `nl-${ed.edition}.html`);
      fs.writeFileSync(htmlPath, ed.html, 'utf8');

      await page.setContent(ed.html, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(100);
      const pngPath = path.join(params.outDir, `nl-${ed.edition}-390.png`);
      await page.screenshot({ path: pngPath, fullPage: false });
      shots.push({ edition: ed.edition, pngPath });

      for (const sec of ed.sections) {
        catalogEntries.push({
          surfaceKey: `nl:${ed.edition}:${sec.section}`,
          surfaceKind: 'newsletter',
          knownAnchors: sec.knownAnchors,
          visibleTextExcerpt: scrubCouncilTextPreservingDates(sec.excerpt, 1800),
        });
      }
    }
  } finally {
    await ctx.close();
  }

  return { shots, catalogEntries };
}
