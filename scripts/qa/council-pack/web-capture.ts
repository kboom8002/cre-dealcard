/**
 * @file scripts/qa/council-pack/web-capture.ts
 * @description Captures tuning web routes (390x844 mobile initial + post-expand + keyboard focus,
 *   375x660 Kakao in-app public routes, and 1440x900 desktop 3-col preview) with live DOM PII masking.
 */

import * as path from 'node:path';
import type { Browser } from '@playwright/test';
import {
  DEMO_SYNTHETIC_UUIDS,
  normalizeWebRoutePattern,
  scrubCouncilTextPreservingDates,
  type CouncilGroundTruthEntry,
} from '../../../src/lib/qa/frontier-council';
import {
  assertTestSessionIsolation,
  installZeroWriteAndAssetMaskRoutes,
  maskLiveDomPiiInPlace,
  probeCouncilPageErgonomics,
} from './shared-probe';

export interface CapturedWebShot {
  label: string;
  surfaceKey: string;
  pngPath: string;
}

export interface WebCaptureResult {
  shots: CapturedWebShot[];
  catalogEntries: CouncilGroundTruthEntry[];
}

const KAKAO_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.6.0';

export const DEFAULT_COUNCIL_WEB_ROUTES = [
  '/broker/w/dealcards',
  '/broker/w/dealcards?tab=editor',
  '/broker/w/im',
  '/broker/w/inbox',
  '/broker/w/newsletter',
  '/broker',
  `/dc/${DEMO_SYNTHETIC_UUIDS[0]}`,
  `/im-lite/${DEMO_SYNTHETIC_UUIDS[0]}`,
] as const;

export async function captureCouncilWebSurfaces(params: {
  browser: Browser;
  baseUrl: string;
  rootDir: string;
  shotsDir: string;
  routes?: readonly string[];
}): Promise<WebCaptureResult> {
  const routes = params.routes ?? DEFAULT_COUNCIL_WEB_ROUTES;
  const authPath = path.join(params.rootDir, 'e2e', '.auth', 'user.json');
  const hasAuthState = assertTestSessionIsolation(authPath);

  const mobileCtx = await params.browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'ko-KR',
    ...(hasAuthState ? { storageState: authPath } : {}),
  });
  await installZeroWriteAndAssetMaskRoutes(mobileCtx);

  const kakaoCtx = await params.browser.newContext({
    viewport: { width: 375, height: 660 },
    isMobile: true,
    hasTouch: true,
    userAgent: KAKAO_MOBILE_UA,
    locale: 'ko-KR',
  });
  await installZeroWriteAndAssetMaskRoutes(kakaoCtx);

  const desktopCtx = await params.browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ko-KR',
    ...(hasAuthState ? { storageState: authPath } : {}),
  });
  await installZeroWriteAndAssetMaskRoutes(desktopCtx);

  const shots: CapturedWebShot[] = [];
  const catalogEntries: CouncilGroundTruthEntry[] = [];

  try {
    const mobilePage = await mobileCtx.newPage();
    const kakaoPage = await kakaoCtx.newPage();
    const desktopPage = await desktopCtx.newPage();

    for (let idx = 0; idx < routes.length; idx += 1) {
      const route = routes[idx];
      const surfaceKey = normalizeWebRoutePattern(route) || route;
      const isPublic = route.startsWith('/dc/') || route.startsWith('/im-lite/');
      const activeMobilePage = isPublic ? kakaoPage : mobilePage;

      await activeMobilePage.goto(`${params.baseUrl}${route}`, {
        waitUntil: 'domcontentloaded',
        timeout: 25_000,
      });
      await activeMobilePage.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
      await activeMobilePage
        .waitForFunction(
          `!document.body.innerText.includes('작업 공간 로딩 중') && !document.body.innerText.includes('편집실을 불러오는 중')`,
          undefined,
          { timeout: 5_000 },
        )
        .catch(() => {});
      await activeMobilePage.waitForTimeout(450);
      await maskLiveDomPiiInPlace(activeMobilePage);

      const initialProbe = await probeCouncilPageErgonomics(activeMobilePage);
      const slug = surfaceKey.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `r${idx}`;

      const initShotPath = path.join(params.shotsDir, `web_${idx}_mobile_${slug}.png`);
      await activeMobilePage.screenshot({ path: initShotPath, fullPage: false });
      shots.push({ label: `${surfaceKey} (mobile)`, surfaceKey, pngPath: initShotPath });

      let postExpandOverflowPx: number | undefined;
      let postExpandZeroGapDetails: string[] = [];

      if (initialProbe.closedDetailsCount > 0) {
        postExpandZeroGapDetails = (await activeMobilePage.evaluate(`(() => {
          const zeroGaps = [];
          document.querySelectorAll('details:not([open])').forEach((d) => {
            d.open = true;
            const sum = d.querySelector('summary');
            const next = sum ? sum.nextElementSibling : null;
            if (sum && next) {
              const gap = Math.round(next.getBoundingClientRect().top - sum.getBoundingClientRect().bottom);
              if (gap < 4) {
                zeroGaps.push(((sum.innerText || '').trim().slice(0, 24) || 'details') + '(gap=' + gap + 'px)');
              }
            }
          });
          return zeroGaps.slice(0, 6);
        })()`)) as string[];
        await activeMobilePage.waitForTimeout(160);
        await maskLiveDomPiiInPlace(activeMobilePage);
        const expProbe = await probeCouncilPageErgonomics(activeMobilePage);
        postExpandOverflowPx = expProbe.ergonomics.overflowPx;

        const expShotPath = path.join(params.shotsDir, `web_${idx}_expanded_${slug}.png`);
        await activeMobilePage.screenshot({ path: expShotPath, fullPage: false });
        shots.push({ label: `${surfaceKey} (expanded)`, surfaceKey, pngPath: expShotPath });
      }

      if (surfaceKey.includes('tab=editor')) {
        const firstInput = activeMobilePage.locator('input:visible, textarea:visible').first();
        if ((await firstInput.count()) > 0) {
          await firstInput.focus().catch(() => {});
          await activeMobilePage.waitForTimeout(150);
          const kbShotPath = path.join(params.shotsDir, `web_${idx}_keyboard_${slug}.png`);
          await activeMobilePage.screenshot({ path: kbShotPath, fullPage: false });
          shots.push({ label: `${surfaceKey} (keyboard)`, surfaceKey, pngPath: kbShotPath });
        }
      }

      if (!isPublic && surfaceKey === '/broker/w/dealcards') {
        await desktopPage.goto(`${params.baseUrl}${route}`, {
          waitUntil: 'domcontentloaded',
          timeout: 25_000,
        });
        await desktopPage.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
        await desktopPage.waitForTimeout(450);
        await maskLiveDomPiiInPlace(desktopPage);
        const deskShotPath = path.join(params.shotsDir, `web_${idx}_desktop1440_${slug}.png`);
        await desktopPage.screenshot({ path: deskShotPath, fullPage: false });
        shots.push({ label: `${surfaceKey} (1440px)`, surfaceKey, pngPath: deskShotPath });
      }

      catalogEntries.push({
        surfaceKey,
        surfaceKind: 'web',
        routePath: route,
        knownAnchors: initialProbe.knownAnchors,
        interactiveLinks: initialProbe.interactiveLinks.map((lk) => ({
          label: scrubCouncilTextPreservingDates(lk.label, 80),
          hrefOrRole: scrubCouncilTextPreservingDates(lk.hrefOrRole, 120),
        })),
        visibleTextExcerpt: scrubCouncilTextPreservingDates(
          initialProbe.visibleTextExcerpt,
          2800,
        ),
        ergonomics: {
          ...initialProbe.ergonomics,
          postExpandOverflowPx,
          postExpandZeroGapDetails,
        },
      });
    }
  } finally {
    await mobileCtx.close();
    await kakaoCtx.close();
    await desktopCtx.close();
  }

  return { shots, catalogEntries };
}
