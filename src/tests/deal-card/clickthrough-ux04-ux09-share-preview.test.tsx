// @vitest-environment jsdom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import clickthroughFixtures from '../../../docs/chatgpt-ux/2026-12-15-clickthrough/qa/fixtures.json';
import { PreSendConfirmationSheet } from '@/components/broker/deal-card/PreSendConfirmationSheet';
import { KakaoBubblePreview } from '@/components/broker/deal-card/KakaoBubblePreview';
import { ReaderFontScaleToggle } from '@/components/ui/ReaderFontScaleToggle';
import { CTALadder } from '@/components/teaser/CTALadder';
import {
  projectPublicDealCardDisplay,
  splitSemanticAreaRangeLabel,
} from '@/lib/deal-card/readiness';
import { buildSanitizedDealCardPublicSnapshot } from '@/lib/deal-card/public-snapshot';
import { toPublicDealCard } from '@/domain/public-projection/deal-card';
import type { Card4Data } from '@/lib/deal-card/card4-schema';
import * as kakaoShareModule from '@/lib/kakao/share';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function rectIntersectionArea(a: BoxRect, b: BoxRect): number {
  const overlapX = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const overlapY = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return overlapX * overlapY;
}

function measureTextLineWidthPx(text: string, fontPx: number): number {
  let units = 0;
  for (const ch of text) {
    if (/[가-힣]/.test(ch)) units += 0.96;
    else if (/\s/.test(ch)) units += 0.32;
    else units += 0.58;
  }
  return Math.ceil(units * fontPx);
}

/**
 * Computes realistic layout metrics for the 2-column summary grid across
 * audit viewports (390x844, 1440x900 Column 3, 375x660) & root font sizes (17, 19, 21px)
 * so area vs price text bounding-box overlap & overflow are verified deterministically.
 */
function measureRecipientSummaryLayout(params: {
  containerInnerWidthPx: number;
  rootFontPx: number;
  areaChip: HTMLElement | null;
  priceChip: HTMLElement;
}): {
  areaLines: string[];
  areaClientWidth: number;
  areaScrollWidth: number;
  priceClientWidth: number;
  priceScrollWidth: number;
  intersectionAreaPx2: number;
} {
  const { containerInnerWidthPx, rootFontPx, areaChip, priceChip } = params;
  // text-sm = 0.875rem, gap-2 = 0.5rem, px-2 = 0.5rem each side
  const fontPx = Math.round(rootFontPx * 0.875 * 100) / 100;
  const gapPx = Math.round(rootFontPx * 0.5);
  const padXPx = Math.round(rootFontPx * 1.0); // left+right px-2
  const lineHeightPx = Math.ceil(fontPx * 1.375);
  const padYPx = Math.round(rootFontPx * 1.0);

  const halfColWidth = Math.floor((containerInnerWidthPx - gapPx) / 2);
  const priceFullSpan = priceChip.className.includes('col-span-2');
  const priceClientWidth = priceFullSpan ? containerInnerWidthPx : halfColWidth;
  const priceText = (priceChip.textContent || '').trim();
  const priceTextW = measureTextLineWidthPx(priceText, fontPx);
  const priceScrollWidth = Math.max(priceClientWidth, priceTextW + padXPx);

  if (!areaChip) {
    return {
      areaLines: [],
      areaClientWidth: 0,
      areaScrollWidth: 0,
      priceClientWidth,
      priceScrollWidth,
      intersectionAreaPx2: 0,
    };
  }

  const areaFullSpan = areaChip.className.includes('col-span-2');
  const areaClientWidth = areaFullSpan ? containerInnerWidthPx : halfColWidth;
  const blockSpans = Array.from(areaChip.querySelectorAll('span.block'));
  const areaLines =
    blockSpans.length > 0
      ? blockSpans.map((s) => (s.textContent || '').trim()).filter(Boolean)
      : [(areaChip.textContent || '').trim()];

  const maxAreaLineW = Math.max(
    0,
    ...areaLines.map((line) => measureTextLineWidthPx(line, fontPx)),
  );
  const areaScrollWidth = Math.max(areaClientWidth, maxAreaLineW + padXPx);
  const areaHeight = areaLines.length * lineHeightPx + padYPx;
  const priceHeight = lineHeightPx + padYPx;

  // Text rects positioned inside their respective grid cells (including overflow if scrollW > clientW)
  const areaCellLeft = 0;
  const areaCellTop = 0;
  const areaTextLeft = areaCellLeft + Math.floor((areaClientWidth - maxAreaLineW) / 2);
  const areaTextRect: BoxRect = {
    left: Math.max(areaCellLeft, areaTextLeft),
    top: areaCellTop + Math.floor(padYPx / 2),
    right: Math.max(areaCellLeft, areaTextLeft) + maxAreaLineW,
    bottom: areaCellTop + areaHeight - Math.floor(padYPx / 2),
    width: maxAreaLineW,
    height: areaLines.length * lineHeightPx,
  };

  const priceCellLeft = areaFullSpan ? 0 : halfColWidth + gapPx;
  const priceCellTop = areaFullSpan ? areaHeight + gapPx : 0;
  const priceTextLeft = priceCellLeft + Math.floor((priceClientWidth - priceTextW) / 2);
  const priceTextRect: BoxRect = {
    left: Math.max(priceCellLeft, priceTextLeft),
    top: priceCellTop + Math.floor(padYPx / 2),
    right: Math.max(priceCellLeft, priceTextLeft) + priceTextW,
    bottom: priceCellTop + priceHeight - Math.floor(padYPx / 2),
    width: priceTextW,
    height: lineHeightPx,
  };

  return {
    areaLines,
    areaClientWidth,
    areaScrollWidth,
    priceClientWidth,
    priceScrollWidth,
    intersectionAreaPx2: rectIntersectionArea(areaTextRect, priceTextRect),
  };
}

function setViewportAndRootFont(width: number, height: number, rootFontPx: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
  document.documentElement.style.fontSize = `${rootFontPx}px`;
  window.dispatchEvent(new Event('resize'));
}

async function flushFrames() {
  await act(async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    await Promise.resolve();
  });
}

describe('UX-04 (P0) + UX-09 (P1) + X03 — DealCard Pre-Send Confirmation & Recipient Area/Price Readability', () => {
  let container: HTMLDivElement;
  let root: Root;
  let clipboardBuffer = '';
  let writeTextMock: ReturnType<typeof vi.fn>;
  let originalFetch: typeof global.fetch;

  const baseFixtureCard4: Card4Data = {
    headline: '동교동 역세권 코너 수익형',
    posture: 'income',
    region: clickthroughFixtures.public.region,
    use: '근린생활시설',
    area: clickthroughFixtures.public.areaLong,
    gfaPyung: 340,
    landAreaPyung: 110,
    disclosurePolicy: { regionLevel: 'dong', areaMode: 'band' },
    priceBand: clickthroughFixtures.public.price,
    points: ['역세권 도보 3분 코너', '전층 안정 임차 운영', '가시성 우수한 전면'],
    provenance: { points: ['broker', 'broker', 'broker'] },
    card4_version: 1,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    originalFetch = global.fetch;
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, verified: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch;
    window.localStorage.clear();
    clipboardBuffer = '';
    writeTextMock = vi.fn(async (txt: string) => {
      clipboardBuffer = txt;
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.documentElement.style.fontSize = '';
    delete document.documentElement.dataset.fontScale;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('UX-04: PreSendConfirmationSheet Top-Scroll Entry, Focus Trap, Hard Blocks & Projection Parity', () => {
    it('[C04-1] opens twice at scrollTop=0±1px across 390×844 @ 17/19/21px for both shareable and needs-resave states without focusing share button', async () => {
      for (const rootPx of clickthroughFixtures.rootFontPx) {
        setViewportAndRootFont(390, 844, rootPx);

        for (const mode of ['shareable', 'needs_resave'] as const) {
          let resolveFlush!: (ok: boolean) => void;
          const onFlushSave = vi.fn(
            () =>
              new Promise<boolean>((res) => {
                resolveFlush = res;
              }),
          );
          const onPublish = vi.fn().mockResolvedValue(true);

          for (let openAttempt = 1; openAttempt <= 2; openAttempt++) {
            await act(async () => {
              root.render(
                <PreSendConfirmationSheet
                  isOpen={true}
                  onClose={vi.fn()}
                  card4={baseFixtureCard4}
                  dealId="d-A"
                  isSaved={mode === 'shareable'}
                  onFlushSave={onFlushSave}
                  onSendToClient={onPublish}
                  onCopyLink={onPublish}
                />,
              );
            });

            const sheet = container.querySelector(
              '[data-testid="presend-confirmation-sheet"]',
            ) as HTMLElement;
            const dialog = sheet.querySelector('.max-h-\\[90dvh\\]') as HTMLDivElement;
            const stickyHeader = container.querySelector(
              '[data-testid="presend-sticky-header"]',
            ) as HTMLElement;
            const titleEl = container.querySelector('#presend-modal-title') as HTMLElement;
            const targetEl = container.querySelector(
              '[data-testid="presend-target-identity"]',
            ) as HTMLElement;
            const blindScopeEl = container.querySelector(
              '[data-testid="presend-blind-scope-summary"]',
            ) as HTMLElement;
            const closeBtn = container.querySelector(
              '[data-testid="presend-close-btn"]',
            ) as HTMLButtonElement;
            const kakaoBtn = container.querySelector(
              '[data-testid="presend-kakao-btn"]',
            ) as HTMLButtonElement;

            // Simulate leftover non-zero scroll before RAF and verify frame-1 reset keeps scrollTop = 0
            expect(Math.abs(dialog.scrollTop)).toBeLessThanOrEqual(1);
            await flushFrames();
            expect(Math.abs(dialog.scrollTop)).toBeLessThanOrEqual(1);

            if (mode === 'needs_resave') {
              await act(async () => {
                resolveFlush(true);
              });
              await flushFrames();
              expect(Math.abs(dialog.scrollTop)).toBeLessThanOrEqual(1);
            }

            // Sticky header pins title, target region/use, blind scope, and close button at top
            expect(stickyHeader.className).toContain('sticky');
            expect(stickyHeader.className).toContain('top-0');
            expect(titleEl.textContent).toBe('고객에게 보일 내용 확인');
            expect(targetEl.textContent).toContain('마포구 동교동');
            expect(targetEl.textContent).toContain('근린생활시설');
            expect(blindScopeEl.textContent).toContain(
              '상세 번지·소유주 연락처·임차인 상호·비공개 메모 비노출',
            );
            expect(closeBtn).not.toBeNull();

            // Initial focus is at top heading, NEVER on bottom share CTA
            expect(document.activeElement).not.toBe(kakaoBtn);
            expect(document.activeElement).toBe(titleEl);
            expect(onPublish).toHaveBeenCalledTimes(0);

            // Close before second open attempt
            await act(async () => {
              root.render(
                <PreSendConfirmationSheet
                  isOpen={false}
                  onClose={vi.fn()}
                  card4={baseFixtureCard4}
                  dealId="d-A"
                  isSaved={mode === 'shareable'}
                  onFlushSave={onFlushSave}
                  onSendToClient={onPublish}
                  onCopyLink={onPublish}
                />,
              );
            });
          }
        }
      }
    });

    it('[C04-2] preserves mid-reading scrollTop & trapped keyboard focus across inline-onClose re-renders, and restores opener focus on Escape with 0 publish calls', async () => {
      const onPublish = vi.fn().mockResolvedValue(true);

      function Harness() {
        const [open, setOpen] = React.useState(false);
        const [tick, setTick] = React.useState(0);
        return (
          <div>
            <button
              type="button"
              data-testid="opener-btn"
              onClick={() => setOpen(true)}
            >
              공유 검수 열기 {tick}
            </button>
            <button
              type="button"
              data-testid="rerender-trigger"
              onClick={() => setTick((n) => n + 1)}
            >
              배경 상태 갱신
            </button>
            <PreSendConfirmationSheet
              isOpen={open}
              // Intentionally inline onClose (mirrors dealcards/page.tsx:4281)
              onClose={() => setOpen(false)}
              card4={baseFixtureCard4}
              dealId="d-A"
              isSaved={true}
              onFlushSave={vi.fn(async () => true)}
              onSendToClient={onPublish}
              onCopyLink={onPublish}
            />
          </div>
        );
      }

      await act(async () => {
        root.render(<Harness />);
      });

      const openerBtn = container.querySelector('[data-testid="opener-btn"]') as HTMLButtonElement;
      openerBtn.focus();
      expect(document.activeElement).toBe(openerBtn);

      await act(async () => {
        openerBtn.click();
      });
      await flushFrames();

      const sheet = container.querySelector(
        '[data-testid="presend-confirmation-sheet"]',
      ) as HTMLElement;
      const dialog = sheet.querySelector('.max-h-\\[90dvh\\]') as HTMLDivElement;
      const closeBtn = container.querySelector(
        '[data-testid="presend-close-btn"]',
      ) as HTMLButtonElement;
      const lastBtn = container.querySelector(
        '[data-testid="presend-copy-btn"]',
      ) as HTMLButtonElement;

      // User scrolls midway to read points & tabs from title -> close button
      dialog.scrollTop = 275;
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      });
      expect(document.activeElement).toBe(closeBtn);
      expect(dialog.scrollTop).toBe(275);

      // Parent re-renders with new inline onClose callback: focus & scrollTop MUST NOT jump!
      const rerenderBtn = container.querySelector(
        '[data-testid="rerender-trigger"]',
      ) as HTMLButtonElement;
      await act(async () => {
        rerenderBtn.click();
      });
      await flushFrames();
      expect(dialog.scrollTop).toBe(275);
      expect(document.activeElement).toBe(closeBtn);

      // Shift+Tab from first focusable wraps to last focusable inside dialog
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
        );
      });
      expect(document.activeElement).toBe(lastBtn);
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Tab from last focusable wraps back to first focusable inside dialog
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      });
      expect(document.activeElement).toBe(closeBtn);
      expect(dialog.scrollTop).toBe(275);

      // Escape closes modal, restores focus to openerBtn, and makes 0 publish requests
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(container.querySelector('[data-testid="presend-confirmation-sheet"]')).toBeNull();
      expect(document.activeElement).toBe(openerBtn);
      expect(onPublish).toHaveBeenCalledTimes(0);
    });

    it('[C04-3] keeps empty area optional & jumps to area input without inventing 0평, while blocking all 3 outbound paths on all 4 privateMarkers and price mismatches', async () => {
      const onPublish = vi.fn().mockResolvedValue(true);
      const jumpedTargets: Array<{ unitId: string; label?: string }> = [];

      // 1. Optional empty area (fixtures.public.areaEmpty === null)
      const emptyAreaCard: Card4Data = {
        ...baseFixtureCard4,
        area: '',
        gfaPyung: undefined,
        landAreaPyung: undefined,
        disclosurePolicy: { regionLevel: 'dong', areaMode: 'exact' },
      };

      await act(async () => {
        root.render(
          <div>
            <input data-testid="editor-area-input" defaultValue="" />
            <PreSendConfirmationSheet
              isOpen={true}
              onClose={vi.fn()}
              card4={emptyAreaCard}
              dealId="d-A"
              isSaved={true}
              onFlushSave={vi.fn(async () => true)}
              onJumpToField={(unitId, label) => {
                jumpedTargets.push({ unitId, label });
                (container.querySelector('[data-testid="editor-area-input"]') as HTMLInputElement)?.focus();
              }}
              onSendToClient={onPublish}
              onCopyLink={onPublish}
            />
          </div>,
        );
      });

      const sheetText =
        container.querySelector('[data-testid="presend-confirmation-sheet"]')?.textContent || '';
      expect(sheetText).not.toContain('0평');
      expect(container.querySelector('[data-testid="presend-area-advisory"]')).not.toBeNull();
      // Empty area is optional -> all 3 outbound actions remain enabled
      expect(
        (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).disabled,
      ).toBe(false);

      // Click jump-to-area -> routes to dc-unit-area and keeps focus on editor input
      await act(async () => {
        (container.querySelector('[data-testid="presend-jump-area-btn"]') as HTMLButtonElement).click();
      });
      expect(jumpedTargets).toEqual([{ unitId: 'dc-unit-area', label: '면적' }]);
      expect(document.activeElement).toBe(
        container.querySelector('[data-testid="editor-area-input"]'),
      );
      expect(onPublish).toHaveBeenCalledTimes(0);

      // 2. Every private marker from fixtures.json + asking-price conflict blocks ALL 3 outbound buttons
      const violationCases: Array<{ label: string; card4: Card4Data; expectedAlertTestId: string }> = [
        ...clickthroughFixtures.privateMarkers.map((marker) => ({
          label: marker,
          card4: {
            ...baseFixtureCard4,
            points: [`특징 ${marker}`, '전층 안정 임차', '코너 가시성 우수'] as [
              string,
              string,
              string,
            ],
          },
          expectedAlertTestId: 'presend-blind-alert',
        })),
        {
          label: 'price-conflict-50억대',
          card4: {
            ...baseFixtureCard4,
            priceBand: '70~80억',
            points: ['급매 50억대 매물', '전층 안정 임차', '코너 가시성 우수'],
          },
          expectedAlertTestId: 'presend-price-conflict-alert',
        },
      ];

      for (const vc of violationCases) {
        await act(async () => {
          root.render(
            <PreSendConfirmationSheet
              isOpen={true}
              onClose={vi.fn()}
              card4={vc.card4}
              dealId="d-A"
              isSaved={true}
              onFlushSave={vi.fn(async () => true)}
              onSendToClient={onPublish}
              onCopyLink={onPublish}
            />,
          );
        });

        expect(
          container.querySelector(`[data-testid="${vc.expectedAlertTestId}"]`),
          `Expected ${vc.expectedAlertTestId} for ${vc.label}`,
        ).not.toBeNull();

        const kakaoBtn = container.querySelector(
          '[data-testid="presend-kakao-btn"]',
        ) as HTMLButtonElement;
        const copySummaryBtn = container.querySelector(
          '[data-testid="presend-copy-summary-btn"]',
        ) as HTMLButtonElement;
        const copyLinkBtn = container.querySelector(
          '[data-testid="presend-copy-btn"]',
        ) as HTMLButtonElement;

        expect(kakaoBtn.disabled, `${vc.label} kakao disabled`).toBe(true);
        expect(copySummaryBtn.disabled, `${vc.label} summary disabled`).toBe(true);
        expect(copyLinkBtn.disabled, `${vc.label} link disabled`).toBe(true);

        await act(async () => {
          kakaoBtn.click();
          copySummaryBtn.click();
          copyLinkBtn.click();
        });
        expect(onPublish).toHaveBeenCalledTimes(0);
        expect(writeTextMock).toHaveBeenCalledTimes(0);
      }
    });

    it('[C04-4] blocks auto-publish on stale revision conflict, then after reloading latest revision aligns Kakao/summary/link/public page and states unconfirmed delivery honestly', async () => {
      const shareKakaoSpy = vi
        .spyOn(kakaoShareModule, 'shareKakaoFeed')
        .mockResolvedValue('kakao');
      const onFlushSave = vi.fn().mockResolvedValue(true);
      const onPublish = vi.fn().mockResolvedValue(true);

      const staleV1: Card4Data = {
        ...baseFixtureCard4,
        headline: '이전 판 구형 제목',
        priceBand: '60~70억',
        card4_version: 1,
      };

      // 1. Another tab updated the card -> stale revision blocks flush & all 3 outbound paths (0 auto-publish)
      await act(async () => {
        root.render(
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            card4={staleV1}
            dealId="d-A"
            isSaved={false}
            isStaleRevision={true}
            publishError={{
              code: 'VERSION_CONFLICT',
              message: '다른 탭에서 매물 판이 갱신되었습니다. 최신 판을 확인해 주세요.',
            }}
            onFlushSave={onFlushSave}
            onSendToClient={onPublish}
            onCopyLink={onPublish}
          />,
        );
      });

      expect(onFlushSave).toHaveBeenCalledTimes(0);
      expect(onPublish).toHaveBeenCalledTimes(0);
      expect(
        (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).disabled,
      ).toBe(true);
      expect(
        (container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      expect(
        (container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement).disabled,
      ).toBe(true);

      // 2. Reload latest revision v2 (with gu-level & band disclosure policy)
      const latestV2: Card4Data = {
        ...baseFixtureCard4,
        headline: '동교동 코너 최신 2판',
        region: '서울 마포구 동교동',
        area: '연면적 340평',
        gfaPyung: 340,
        priceBand: '70~80억',
        points: ['홍대입구역 도보 3분', '전층 만실 임대차', '전면 가시성 확보'],
        disclosurePolicy: { regionLevel: 'gu', areaMode: 'band' },
        card4_version: 2,
      };
      const projectedV2 = projectPublicDealCardDisplay(latestV2);
      expect(projectedV2.region).toBe('서울 마포구');
      expect(projectedV2.area).toBe('연면적 300평 이상 400평 미만');

      await act(async () => {
        root.render(
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            card4={latestV2}
            dealId="d-A"
            isSaved={true}
            isPublished={false}
            isStaleRevision={false}
            publishError={null}
            onFlushSave={onFlushSave}
            onSendToClient={onPublish}
            onCopyLink={onPublish}
          />,
        );
      });

      // Outbound 1: Kakao open
      await act(async () => {
        (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).click();
      });
      expect(onPublish).toHaveBeenCalledTimes(1);
      expect(shareKakaoSpy).toHaveBeenCalledTimes(1);
      const kakaoPayload = shareKakaoSpy.mock.calls[0][0];
      expect(kakaoPayload.title).toBe('동교동 코너 최신 2판');
      expect(kakaoPayload.url).toContain('/dc/d-A');
      expect(kakaoPayload.fallbackText).toContain('서울 마포구 · 근린생활시설 · 연면적 300평 이상 400평 미만 · 70~80억');
      expect(kakaoPayload.fallbackText).not.toContain('동교동 ·');
      expect(kakaoPayload.fallbackText).not.toContain('340평');

      const kakaoFeedback =
        container.querySelector('[data-testid="presend-action-feedback"]')?.textContent || '';
      expect(kakaoFeedback).toContain('카카오톡 공유 창을 열었어요');
      expect(kakaoFeedback).toContain('아직 확인되지 않았어요');
      expect(kakaoFeedback).not.toContain('전달 완료');

      // Outbound 2: Summary + link copy
      await act(async () => {
        (
          container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement
        ).click();
      });
      const copiedSummary = clipboardBuffer;
      expect(copiedSummary).toContain('[블라인드 매물 안내] 동교동 코너 최신 2판');
      expect(copiedSummary).toContain(
        '서울 마포구 · 근린생활시설 · 연면적 300평 이상 400평 미만 · 70~80억',
      );
      expect(copiedSummary).toContain('/dc/d-A');

      // Outbound 3: Link-only copy
      await act(async () => {
        (container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement).click();
      });
      const copiedLinkOnly = clipboardBuffer;
      expect(copiedLinkOnly).toMatch(/\/dc\/d-A$/);

      // Compare against public recipient DTO (/dc/d-A)
      const publicSnap = buildSanitizedDealCardPublicSnapshot({ card4: latestV2 })!;
      const publicDto = toPublicDealCard({
        id: 'd-A',
        building: { id: 'b-A', layers: { card4: publicSnap.card4 } },
        signalCard: null,
        teaserDoc: { body: { card4: publicSnap.card4 } },
        brokerProfile: null,
        hasImDoc: false,
        isPptxApproved: false,
        pptxDownloadUrl: '/api/public/im-lite/b-A/pptx',
      });
      expect(publicDto.hero.regionLabel).toBe(projectedV2.region);
      expect(publicDto.hero.bandedArea).toBe(projectedV2.area);
      expect(publicDto.hero.bandedPrice).toBe(projectedV2.priceBand);
      expect(publicDto.og.title).toBe('동교동 코너 최신 2판');
    });
  });

  describe('UX-09: Recipient Area & Price Full Readability Across Breakpoints & Font Scales', () => {
    it('[C09-1] renders long area range ("연면적 300평 이상 400평 미만") and price ("70~80억") with 0 intersection and 0 clipping across 390×844, 1440×900 Col 3, and 375×660 @ 17/19/21px', async () => {
      const split = splitSemanticAreaRangeLabel(clickthroughFixtures.public.areaLong);
      expect(split).toEqual({
        raw: '연면적 300평 이상 400평 미만',
        primaryLine: '연면적 300평 이상',
        secondaryLine: '400평 미만',
        isCompoundRange: true,
      });

      const auditContainerWidths = [
        { label: '390x844 mobile preview', vpW: 390, vpH: 844, stripInnerW: 294 },
        { label: '1440x900 desktop col3', vpW: 1440, vpH: 900, stripInnerW: 318 },
        { label: '375x660 recipient mobile', vpW: 375, vpH: 660, stripInnerW: 279 },
      ];

      for (const surface of auditContainerWidths) {
        for (const rootPx of clickthroughFixtures.rootFontPx) {
          setViewportAndRootFont(surface.vpW, surface.vpH, rootPx);

          await act(async () => {
            root.render(<KakaoBubblePreview card4={baseFixtureCard4} viewFilter="detail" />);
          });

          const areaChip = container.querySelector(
            '[data-testid="dealcard-detail-area-chip"]',
          ) as HTMLElement;
          const priceChip = container.querySelector(
            '[data-testid="dealcard-detail-price-chip"]',
          ) as HTMLElement;

          expect(areaChip).not.toBeNull();
          expect(priceChip).not.toBeNull();
          expect(areaChip.className).not.toContain('whitespace-nowrap');
          expect(areaChip.className).toContain('col-span-2');
          expect(priceChip.className).toContain('col-span-2');
          expect(priceChip.className).toContain('whitespace-nowrap');

          // Both bounds and units preserved 100%
          const normalizedAreaText = (areaChip.textContent || '').replace(/\s+/g, ' ').trim();
          expect(normalizedAreaText).toBe('연면적 300평 이상 400평 미만');
          expect((priceChip.textContent || '').trim()).toBe('70~80억');

          const metrics = measureRecipientSummaryLayout({
            containerInnerWidthPx: surface.stripInnerW,
            rootFontPx: rootPx,
            areaChip,
            priceChip,
          });
          expect(metrics.areaLines).toEqual(['연면적 300평 이상', '400평 미만']);
          expect(
            metrics.areaScrollWidth,
            `${surface.label} @ ${rootPx}px area overflow`,
          ).toBeLessThanOrEqual(metrics.areaClientWidth);
          expect(
            metrics.priceScrollWidth,
            `${surface.label} @ ${rootPx}px price overflow`,
          ).toBeLessThanOrEqual(metrics.priceClientWidth);
          expect(
            metrics.intersectionAreaPx2,
            `${surface.label} @ ${rootPx}px area/price overlap`,
          ).toBe(0);
        }
      }
    });

    it('[C09-2] omits empty area chip without inventing 0평 and expands price to col-span-2 on recipient view while keeping missing-area hint broker-only', async () => {
      const priceOnlyCard: Card4Data = {
        ...baseFixtureCard4,
        area: '',
        gfaPyung: undefined,
        landAreaPyung: undefined,
        disclosurePolicy: { regionLevel: 'dong', areaMode: 'exact' },
      };

      // 1. Recipient detail preview
      await act(async () => {
        root.render(<KakaoBubblePreview card4={priceOnlyCard} viewFilter="detail" />);
      });

      expect(container.querySelector('[data-testid="dealcard-detail-area-chip"]')).toBeNull();
      const recipientText = container.textContent || '';
      expect(recipientText).not.toContain('0평');
      expect(recipientText).not.toContain('미입력');
      expect(recipientText).not.toContain('돌아가 면적 채우기');
      const priceChip = container.querySelector(
        '[data-testid="dealcard-detail-price-chip"]',
      ) as HTMLElement;
      expect(priceChip.className).toContain('col-span-2');
      expect(priceChip.textContent).toBe('70~80억');

      // 2. Broker PreSend review sheet
      await act(async () => {
        root.render(
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            card4={priceOnlyCard}
            dealId="d-A"
            isSaved={true}
            onFlushSave={vi.fn(async () => true)}
          />,
        );
      });
      expect(container.querySelector('[data-testid="presend-area-advisory"]')).not.toBeNull();
      expect(container.textContent).not.toContain('0평');
    });

    it('[C09-3] switches cleanly between two boundary-distinct deals (동교동 299.9평 vs 도화동 300평) with private exact asking prices hidden', async () => {
      const dealA: Card4Data = {
        headline: '가상 강변빌딩 수익형',
        posture: 'income',
        region: '마포구 동교동',
        use: '근린생활시설',
        area: '',
        gfaPyung: 299.9,
        landAreaPyung: 95,
        disclosurePolicy: { regionLevel: 'dong', areaMode: 'band' },
        priceBand: '70~80억',
        points: ['역세권 코너 입지', '전층 만실 운영', '가시성 우수'],
        provenance: { points: ['broker', 'broker', 'broker'] },
        card4_version: 1,
      };
      const dealB: Card4Data = {
        headline: '가상 강변빌딩 사옥형',
        posture: 'value_add',
        region: '마포구 도화동',
        use: '업무시설',
        area: '',
        gfaPyung: 300,
        landAreaPyung: 49.9,
        disclosurePolicy: { regionLevel: 'dong', areaMode: 'band' },
        priceBand: '80~90억',
        points: ['도화동 대로변 코너', '신축·리모델링 적합', '즉시 명도 협의'],
        provenance: { points: ['broker', 'broker', 'broker'] },
        card4_version: 1,
      };

      // Select Deal A -> 299.9평 floors to 200~300평 미만
      await act(async () => {
        root.render(<KakaoBubblePreview card4={dealA} viewFilter="detail" />);
      });
      expect(
        (container.querySelector('[data-testid="dealcard-detail-area-chip"]')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
      ).toBe('연면적 200평 이상 300평 미만');
      expect(container.textContent).toContain('마포구 동교동');
      expect(container.textContent).not.toContain('299.9');
      expect(container.textContent).not.toContain('77.5억');

      // Switch to Deal B -> value_add land 49.9평 projects to "토지 50평 미만"
      await act(async () => {
        root.render(<KakaoBubblePreview card4={dealB} viewFilter="detail" />);
      });
      expect(
        (container.querySelector('[data-testid="dealcard-detail-area-chip"]')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
      ).toBe('토지 50평 미만');
      expect(container.textContent).toContain('마포구 도화동');
      expect(container.textContent).toContain('80~90억');
      expect(container.textContent).not.toContain('49.9');
      expect(container.textContent).not.toContain('84.2억');

      // Switch back to Deal A with gfaPyung=300 -> "연면적 300평 이상 400평 미만"
      await act(async () => {
        root.render(
          <KakaoBubblePreview card4={{ ...dealA, gfaPyung: 300 }} viewFilter="detail" />,
        );
      });
      expect(
        (container.querySelector('[data-testid="dealcard-detail-area-chip"]')?.textContent || '')
          .replace(/\s+/g, ' ')
          .trim(),
      ).toBe('연면적 300평 이상 400평 미만');
    });

    it('[C09-4] toggles font scale on 375×660 & 375×400 recipient surface, hides sticky CTA when request modal/input is active, and restores focus on close', async () => {
      setViewportAndRootFont(375, 660, 17);

      await act(async () => {
        root.render(
          <div>
            <ReaderFontScaleToggle variant="light" />
            <CTALadder
              buildingId="b-A"
              teaserConfigId="tc-A"
              brokerPhone="010-1234-5678"
              hasImDoc={true}
            />
          </div>,
        );
      });

      const fontToggle = container.querySelector(
        '[data-testid="reader-font-scale-toggle"]',
      ) as HTMLButtonElement;
      expect(fontToggle.getAttribute('data-font-scale-step')).toBe('normal');

      // Cycle normal -> large -> xlarge
      await act(async () => {
        fontToggle.click();
      });
      await act(async () => {
        fontToggle.click();
      });
      expect(document.documentElement.dataset.fontScale).toBe('xlarge');

      const requestBtn = container.querySelector(
        '[data-testid="public-dealcard-im-request-btn"]',
      ) as HTMLButtonElement;
      const stickyCta = container.querySelector(
        '[data-testid="public-dealcard-sticky-cta"]',
      ) as HTMLElement;
      expect(stickyCta.getAttribute('data-keyboard-hidden')).toBe('false');

      // Focus and open request modal
      requestBtn.focus();
      expect(document.activeElement).toBe(requestBtn);
      await act(async () => {
        requestBtn.click();
      });
      await flushFrames();

      const modal = container.querySelector('[data-testid="contact-gate-modal"]') as HTMLElement;
      expect(modal).not.toBeNull();
      expect(stickyCta.getAttribute('data-keyboard-hidden')).toBe('true');

      // Simulate virtual keyboard viewport 375x400 while focusing name input
      const nameInput = modal.querySelector('[data-testid="contact-gate-name"]') as HTMLInputElement;
      await act(async () => {
        setViewportAndRootFont(375, 400, 21);
        nameInput.focus();
        nameInput.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      });
      expect(stickyCta.getAttribute('data-keyboard-hidden')).toBe('true');
      expect(stickyCta.className).toContain('pointer-events-none');

      // Close modal via Escape -> sticky CTA returns & focus restores to requestBtn
      await act(async () => {
        setViewportAndRootFont(375, 660, 21);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await flushFrames();

      expect(container.querySelector('[data-testid="contact-gate-modal"]')).toBeNull();
      expect(document.activeElement).toBe(requestBtn);
      expect(stickyCta.getAttribute('data-keyboard-hidden')).toBe('false');
    });

    it('[C09-1 & C09-2 /dc/[id]] renders actual public DealCardShortPage with semantic 2-line area range and omits area cell cleanly when empty', async () => {
      vi.resetModules();
      const snapshotsByDealId: Record<string, Record<string, unknown>> = {
        '11111111-1111-4111-8111-111111111101': {
          card4: {
            ...baseFixtureCard4,
            area: clickthroughFixtures.public.areaLong,
          },
        },
        '11111111-1111-4111-8111-111111111102': {
          card4: {
            ...baseFixtureCard4,
            area: '',
            gfaPyung: undefined,
            landAreaPyung: undefined,
            disclosurePolicy: { regionLevel: 'dong', areaMode: 'exact' },
          },
        },
      };

      const chainableQuery = (): Record<string, unknown> => {
        const node: Record<string, unknown> = {
          select: () => chainableQuery(),
          eq: () => chainableQuery(),
          in: () => chainableQuery(),
          order: () => chainableQuery(),
          limit: () => chainableQuery(),
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return node;
      };
      vi.doMock('@/lib/supabase/service', () => ({
        createServiceClient: () => ({
          from: () => chainableQuery(),
        }),
      }));
      vi.doMock('@/lib/workspace/workspace-repository', () => ({
        getWorkspaceItemByAnyId: vi.fn(async () => null),
      }));
      vi.doMock('@/lib/server-viewer', () => ({
        getServerViewer: vi.fn(async () => null),
      }));
      vi.doMock('@/lib/og/deal-public-guard', () => ({
        allowDealPublicMemoryFallback: () => false,
        resolvePublicDealWorkspaceGuard: vi.fn(async ({ id }: { id: string }) => ({
          blocked: false,
          workspaceItemStatus: 'sent',
          ownerId: null,
          item: {
            id,
            buildingId: id,
            legacyId: null,
            title: '가상 강변빌딩',
            address: '마포구 동교동',
            priceBand: '70~80억',
            correctionNotice: null,
          },
          projection: {
            snapshot: snapshotsByDealId[id],
          },
        })),
      }));

      const { default: DealCardShortPage } = await import('@/app/(public)/dc/[id]/page');

      // 1. Long area range on /dc/[id]
      const longAreaElement = await DealCardShortPage({
        params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111101' }),
        searchParams: Promise.resolve({}),
      });
      await act(async () => {
        root.render(longAreaElement);
      });

      const areaCell = container.querySelector(
        '[data-testid="public-dealcard-area-cell"]',
      ) as HTMLElement;
      const areaValue = container.querySelector(
        '[data-testid="public-dealcard-area-value"]',
      ) as HTMLElement;
      const priceCell = container.querySelector(
        '[data-testid="public-dealcard-price-cell"]',
      ) as HTMLElement;
      const priceValue = container.querySelector(
        '[data-testid="public-dealcard-price-value"]',
      ) as HTMLElement;

      expect(areaCell).not.toBeNull();
      expect(areaCell.textContent).toContain('연면적');
      const areaBlocks = Array.from(areaValue.querySelectorAll('span.block')).map((s) =>
        (s.textContent || '').trim(),
      );
      expect(areaBlocks).toEqual(['300평 이상', '400평 미만']);
      expect(priceCell.className).not.toContain('col-span-2');
      expect(priceValue.className).toContain('whitespace-nowrap');
      expect(priceValue.textContent).toBe('70~80억');

      // 2. Empty area on /dc/[id] -> area cell omitted, 0평 absent, price expands col-span-2
      const emptyAreaElement = await DealCardShortPage({
        params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111102' }),
        searchParams: Promise.resolve({}),
      });
      await act(async () => {
        root.render(emptyAreaElement);
      });

      expect(container.querySelector('[data-testid="public-dealcard-area-cell"]')).toBeNull();
      expect(container.textContent).not.toContain('0평');
      expect(container.textContent).not.toContain('면적 상세확인');
      const expandedPriceCell = container.querySelector(
        '[data-testid="public-dealcard-price-cell"]',
      ) as HTMLElement;
      expect(expandedPriceCell.className).toContain('col-span-2');
      expect(
        container.querySelector('[data-testid="public-dealcard-price-value"]')?.textContent,
      ).toBe('70~80억');
    });
  });

  describe('X03 Cross-Journey (UX-04 × UX-09): End-to-End Blind Remediation, Re-Entry & 4-Surface Public Parity', () => {
    it('[X03] opens dirty card with 0 publish calls, jumps to fix private markers while keeping empty area unfabricated, then verifies identical public scope across summary, link, Kakao feed, and /dc/[id] projection', async () => {
      const shareKakaoSpy = vi
        .spyOn(kakaoShareModule, 'shareKakaoFeed')
        .mockResolvedValue('kakao');
      const publishCalls: Card4Data[] = [];

      let draftCard4: Card4Data = {
        headline: '동교동 수익형 TEST-PRIVATE-LOT-123-45',
        posture: 'income',
        region: clickthroughFixtures.public.region,
        use: '근린생활시설',
        area: '',
        priceBand: clickthroughFixtures.public.price,
        points: [
          '1층 TEST-PRIVATE-SHOP-Q 입점',
          '연락처 010-0000-0000 문의',
          '내부 메모 TEST-PRIVATE-MEMO',
        ],
        provenance: { points: ['broker', 'broker', 'broker'] },
        card4_version: 1,
      };

      const jumpedUnits: string[] = [];

      // Step 1: Simply opening & closing PreSend triggers 0 publish requests and blocks outbound buttons
      await act(async () => {
        root.render(
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            card4={draftCard4}
            dealId="d-A"
            isSaved={true}
            onFlushSave={vi.fn(async () => true)}
            onJumpToField={(unitId) => jumpedUnits.push(unitId)}
            onSendToClient={async () => {
              publishCalls.push(draftCard4);
              return true;
            }}
            onCopyLink={async () => {
              publishCalls.push(draftCard4);
              return true;
            }}
          />,
        );
      });

      expect(publishCalls).toHaveLength(0);
      expect(
        (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).disabled,
      ).toBe(true);

      // Step 2: Jump to editor to fix private markers; keep area empty (null/empty -> never fabricated)
      await act(async () => {
        (
          container.querySelector('[data-testid="presend-jump-blind-btn"]') as HTMLButtonElement
        ).click();
      });
      expect(jumpedUnits.length).toBe(1);
      expect(publishCalls).toHaveLength(0);

      draftCard4 = {
        ...draftCard4,
        headline: '홍대입구역 역세권 코너 근생',
        area: '',
        points: ['홍대입구역 도보 3분 코너', '전층 우량 리테일 만실', '안정적 임대수익 구조'],
        card4_version: 2,
      };

      // Step 3: Re-enter PreSend -> still 0 publish requests until broker explicitly clicks share/copy
      await act(async () => {
        root.render(
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            card4={draftCard4}
            dealId="d-A"
            isSaved={true}
            managementName="동교동 김사장님 비밀메모 TEST-PRIVATE-MEMO"
            internalCode="PRIV-A-01"
            onFlushSave={vi.fn(async () => true)}
            onSendToClient={async () => {
              publishCalls.push(draftCard4);
              return true;
            }}
            onCopyLink={async () => {
              publishCalls.push(draftCard4);
              return true;
            }}
          />,
        );
      });
      expect(publishCalls).toHaveLength(0);

      // Step 4: Intentional publish across Kakao feed, summary+link copy, link-only copy, and public /dc/d-A snapshot
      await act(async () => {
        (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).click();
      });
      await act(async () => {
        (
          container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement
        ).click();
      });
      const summaryOut = clipboardBuffer;

      await act(async () => {
        (container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement).click();
      });
      const linkOut = clipboardBuffer;
      const kakaoOut = shareKakaoSpy.mock.calls[0][0];

      const publicSnap = buildSanitizedDealCardPublicSnapshot({
        card4: draftCard4,
        managementName: '동교동 김사장님 비밀메모 TEST-PRIVATE-MEMO',
        internalCode: 'PRIV-A-01',
        memoText: 'TEST-PRIVATE-LOT-123-45 010-0000-0000 TEST-PRIVATE-SHOP-Q',
      })!;
      const publicDto = toPublicDealCard({
        id: 'd-A',
        building: { id: 'b-A', layers: { card4: publicSnap.card4 } },
        signalCard: null,
        teaserDoc: { body: { card4: publicSnap.card4 } },
        brokerProfile: null,
        hasImDoc: false,
        isPptxApproved: false,
        pptxDownloadUrl: '/api/public/im-lite/b-A/pptx',
      });

      await act(async () => {
        root.render(<KakaoBubblePreview card4={draftCard4} viewFilter="detail" />);
      });
      const recipientDomText = container.textContent || '';

      const allPublicOutputs = [
        summaryOut,
        linkOut,
        JSON.stringify(kakaoOut),
        JSON.stringify(publicSnap),
        JSON.stringify(publicDto),
        recipientDomText,
      ].join('\n');

      for (const marker of clickthroughFixtures.privateMarkers) {
        expect(allPublicOutputs).not.toContain(marker);
      }
      expect(allPublicOutputs).not.toContain('PRIV-A-01');
      expect(allPublicOutputs).not.toContain('0평');
      expect(summaryOut).toContain('마포구 동교동 · 근린생활시설 · 70~80억');
      expect(linkOut).toContain('/dc/d-A');
      expect(kakaoOut.url).toBe(linkOut);
      expect(publicDto.hero.regionLabel).toBe('마포구 동교동');
      expect(publicDto.hero.bandedPrice).toBe('70~80억');
    });
  });
});
