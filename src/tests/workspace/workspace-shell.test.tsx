// @vitest-environment jsdom
/**
 * @file src/tests/workspace/workspace-shell.test.tsx
 * @description Milestone 3 Test Suite: 3-Column WorkspaceShell, Responsive Rail Collapse & Navigation
 *
 * Requirements:
 * 1. 3-Column Desktop Layout:
 *    - Column 1: ① 고르기 (listSlot) with customizable listTitle.
 *    - Column 2: ② 채우기 (editorSlot) with editorTitle and save status badge.
 *    - Column 3: ③ 확인하고 보내기 (previewSlot) with previewTitle and primaryActionSlot (56px).
 * 2. Responsive Rail Collapse:
 *    - Desktop rail collapse button toggles list column between full width and 72px rail.
 * 3. Mobile Push Navigation & 5-Tab Bottom Bar:
 *    - Below 1024px renders WorkspaceBottomNav with 5 core tabs (홈, 딜카드, IM, 뉴스레터, 소통함).
 *    - Responsive view switcher between list, editor, and preview on mobile screens.
 * 4. URL State Synchronization:
 *    - Reads active buildingId and tab from searchParams (?buildingId=&tab=).
 *
 * Authoritative Sources:
 * - docs/CREDEAL_무마찰UX_4대작업공간_개편_설계서.md §3.2, §3.7, WP-P2-02, WP-P2-03
 * - PROJECT.md (Milestone 3, Feature 27, 28)
 * - TEST_INFRA.md (§ Feature Inventory #8)
 */

import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';
import { FONT_SCALE_EVENT, FONT_SCALE_STORAGE_KEY } from '@/components/workspace/FontScaleToggle';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = vi.fn();
let mockPathname = '/broker/w/dealcards';
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

describe('M3 Workspace: 3-Column WorkspaceShell (WP-P2-02 & WP-P2-03)', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    mockPush.mockClear();
    mockPathname = '/broker/w/dealcards';
    mockSearchParams = new URLSearchParams();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete document.documentElement.dataset.fontScale;
    window.localStorage.removeItem(FONT_SCALE_STORAGE_KEY);
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true, writable: true });
  });

  it('renders standard 3-column layout headers and content slots', async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listTitle="① 매물 목록"
          editorTitle="② 4항목 작성"
          previewTitle="③ 카톡 말풍선 미리보기"
          listSlot={<div data-testid="test-list-slot">매물 목록 슬롯</div>}
          editorSlot={<div data-testid="test-editor-slot">편집기 슬롯</div>}
          previewSlot={<div data-testid="test-preview-slot">미리보기 슬롯</div>}
          primaryActionSlot={<button data-testid="test-primary-btn">💬 카톡 보내기</button>}
          saveStatus={<span>저장됨 · 방금</span>}
        />
      );
    });

    // Verify column titles
    expect(container.textContent).toContain('① 매물 목록');
    expect(container.textContent).toContain('② 4항목 작성');
    expect(container.textContent).toContain('③ 카톡 말풍선 미리보기');

    // Verify slots rendered
    expect(container.querySelector('[data-testid="test-list-slot"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="test-editor-slot"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="test-preview-slot"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="test-primary-btn"]')).not.toBeNull();
    expect(container.textContent).toContain('저장됨 · 방금');
  });

  it('toggles list column rail collapse on desktop', async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listSlot={<div data-testid="test-list">목록</div>}
          editorSlot={<div data-testid="test-editor">편집기</div>}
          previewSlot={<div data-testid="test-preview">미리보기</div>}
        />
      );
    });

    const collapseToggleBtn = container.querySelector('[data-testid="workspace-rail-toggle"]') as HTMLButtonElement;
    expect(collapseToggleBtn).not.toBeNull();
    expect(collapseToggleBtn.getAttribute('aria-label')).toBe('목록 접기 (레일)');

    // Click collapse button
    await act(async () => {
      collapseToggleBtn.click();
    });

    // After collapsing, button should have aria-label "목록 펼치기"
    expect(collapseToggleBtn.getAttribute('aria-label')).toBe('목록 펼치기');
  });

  it('renders 5-tab top navigation bar with current workspace active', async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          editorSlot={<div>에디터</div>}
        />
      );
    });

    expect(container.textContent).toContain('🏠 홈');
    expect(container.textContent).toContain('📄 딜카드');
    expect(container.textContent).toContain('📊 제안서(IM)');
    expect(container.textContent).toContain('📰 부동산뉴스');
    expect(container.textContent).toContain('💬 고객 소통');
  });

  it('supports custom previewDrawerLabel while keeping "미리보기" default', async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          editorSlot={<div>에디터</div>}
          previewSlot={<div>미리보기</div>}
        />
      );
    });
    const defaultDrawerBtn = container.querySelector(
      '[data-testid="workspace-editor-preview-drawer-btn"]'
    ) as HTMLButtonElement;
    expect(defaultDrawerBtn.textContent).toContain('미리보기 열기');

    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="inbox"
          previewDrawerLabel="자료 전달 · 링크 관리"
          mobileTabLabels={{ editor: '상담', preview: '자료 전달·관리' }}
          editorSlot={<div>에디터</div>}
          previewSlot={<div>미리보기</div>}
        />
      );
    });
    const customDrawerBtn = container.querySelector(
      '[data-testid="workspace-editor-preview-drawer-btn"]'
    ) as HTMLButtonElement;
    expect(customDrawerBtn.textContent).toContain('자료 전달 · 링크 관리 열기');

    await act(async () => {
      customDrawerBtn.click();
    });
    expect(customDrawerBtn.textContent).toContain('자료 전달 · 링크 관리 닫기');
  });

  it('renders mobile bottom navigation bar', async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          editorSlot={<div>에디터</div>}
        />
      );
    });

    const bottomNav = container.querySelector('nav[aria-label="모바일 하단 내비게이션"]');
    expect(bottomNav).not.toBeNull();
  });

  it('synchronizes activeBuildingId from URL searchParams', async () => {
    mockSearchParams = new URLSearchParams('buildingId=bld-selected-99&tab=preview');

    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listSlot={<div>목록</div>}
          editorSlot={<div>에디터</div>}
          previewSlot={<div>미리보기</div>}
        />
      );
    });

    const ariaLiveRegion = container.querySelector('[aria-live="polite"]');
    expect(ariaLiveRegion).not.toBeNull();
    expect(ariaLiveRegion?.textContent).toContain('bld-selected-99');
  });

  it('supports drag-and-drop resizing of Column 1, Column 2, and Column 3 widths', async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listSlot={<div>목록</div>}
          editorSlot={<div>에디터</div>}
          previewSlot={<div>미리보기</div>}
        />
      );
    });

    const leftResizer = container.querySelector('[data-testid="workspace-resizer-left"]') as HTMLElement;
    const rightResizer = container.querySelector('[data-testid="workspace-resizer-right"]') as HTMLElement;
    const listCol = container.querySelector('[data-testid="workspace-col-list"]') as HTMLElement;
    const previewCol = container.querySelector('[data-testid="workspace-col-preview"]') as HTMLElement;

    expect(leftResizer).not.toBeNull();
    expect(rightResizer).not.toBeNull();
    expect(listCol.getAttribute('data-col-width')).toBe('310');
    expect(previewCol.getAttribute('data-col-width')).toBe('390');

    // Drag left resizer +60px -> list column becomes 370px
    await act(async () => {
      leftResizer.dispatchEvent(new MouseEvent('mousedown', { clientX: 310, bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 370, bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(listCol.getAttribute('data-col-width')).toBe('370');

    // Drag right resizer -50px (moving left expands right column) -> preview column becomes 440px
    await act(async () => {
      rightResizer.dispatchEvent(new MouseEvent('mousedown', { clientX: 1000, bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 950, bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(previewCol.getAttribute('data-col-width')).toBe('440');
  });

  it('W07: collapses topbar to overflow menu on 1093px+xlarge and 375x400 compact height while preserving 390x844 normal controls', async () => {
    // 1. 390x844 normal fontScale -> tier 0, direct profile & mobile font scale buttons visible
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
    delete document.documentElement.dataset.fontScale;

    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          selectedBuildingId="bld-390"
          listSlot={<div>목록</div>}
          editorSlot={<div>에디터</div>}
          previewSlot={<div>미리보기</div>}
        />
      );
    });

    const topbarNormal = container.querySelector('[data-testid="workspace-topbar"]') as HTMLElement;
    expect(topbarNormal.getAttribute('data-collapse-tier')).toBe('0');
    expect(container.querySelector('[data-testid="workspace-nav-profile"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="workspace-mobile-font-scale-btn"]')).not.toBeNull();

    // 2. 1093x768 + xlarge -> tier 2 overflow menu, Esc restores focus to menu trigger
    Object.defineProperty(window, 'innerWidth', { value: 1093, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true, writable: true });
    document.documentElement.dataset.fontScale = 'xlarge';
    await act(async () => {
      window.dispatchEvent(new Event(FONT_SCALE_EVENT));
      window.dispatchEvent(new Event('resize'));
    });

    expect(container.querySelector('[data-testid="workspace-topbar"]')?.getAttribute('data-collapse-tier')).toBe('2');
    expect(container.querySelector('[data-testid="workspace-mobile-font-scale-btn"]')).not.toBeNull();
    const menuBtn = container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement;
    expect(menuBtn).not.toBeNull();

    await act(async () => {
      menuBtn.click();
    });
    expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(document.activeElement).toBe(menuBtn);

    // 3. 375x400 with primaryActionSlot -> compact editor layout + tier 2
    delete document.documentElement.dataset.fontScale;
    Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true, writable: true });
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          selectedBuildingId="bld-375"
          listSlot={<div>목록</div>}
          editorSlot={<div>에디터</div>}
          previewSlot={<div>미리보기</div>}
          primaryActionSlot={<button type="button">검토</button>}
        />
      );
      window.dispatchEvent(new Event(FONT_SCALE_EVENT));
      window.dispatchEvent(new Event('resize'));
    });

    expect(container.querySelector('[data-testid="workspace-topbar"]')?.getAttribute('data-collapse-tier')).toBe('2');
    expect(container.querySelector('[data-testid="workspace-mobile-font-scale-btn"]')).not.toBeNull();
  });

  describe('UX-01 (P0): Top-level overflow menu stacking, hit-targets, scroll lock & focus trap (C01-1..C01-4)', () => {
    it('C01-1: renders overflow menu outside <header> stacking context across all 4 editors at 390x844 @ 21px with 100/100 5-point hits and 0 background leaks', async () => {
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
      Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
      document.documentElement.dataset.fontScale = 'xlarge';

      const workspaces = [
        { id: 'magazine' as const, path: '/broker/w/newsletter', actionLabel: '지금 저장' },
        { id: 'dealcards' as const, path: '/broker/w/dealcards', actionLabel: '복제·삭제' },
        { id: 'im' as const, path: '/broker/w/im', actionLabel: '저장됨·복제 삭제' },
        { id: 'inbox' as const, path: '/broker/w/inbox', actionLabel: '목록에서 보관' },
      ];
      const expectedItems = [
        { id: 'home', href: '/broker', yTop: 91, yBottom: 141 },
        { id: 'magazine', href: '/broker/w/newsletter', yTop: 146, yBottom: 196 },
        { id: 'dealcards', href: '/broker/w/dealcards', yTop: 201, yBottom: 250 },
        { id: 'im', href: '/broker/w/im', yTop: 256, yBottom: 305 },
        { id: 'inbox', href: '/broker/w/inbox', yTop: 310, yBottom: 360 },
      ];

      // Stacking-context-aware hit-test oracle modelling CSS z-index + DOM paint order at 390x844 @ 21px
      const extractZIndex = (el: Element): number | null => {
        const cls = (el as HTMLElement).className || '';
        if (typeof cls !== 'string') return null;
        const arb = cls.match(/\bz-\[(\d+)\]/);
        if (arb) return Number(arb[1]);
        const std = cls.match(/\bz-(\d+)\b/);
        if (std) return Number(std[1]);
        return null;
      };

      const resolveStackingOrderScore = (target: Element, shellRoot: Element): number[] => {
        const chain: Element[] = [];
        let cur: Element | null = target;
        while (cur && cur !== shellRoot) {
          chain.unshift(cur);
          cur = cur.parentElement;
        }
        // Build lexicographic paint score [rootCtxZ, rootDomIdx, childCtxZ, childDomIdx, ...]
        const score: number[] = [];
        let parent: Element = shellRoot;
        for (const node of chain) {
          const z = extractZIndex(node);
          const siblings = Array.from(parent.children);
          const domIdx = siblings.indexOf(node);
          if (z !== null) {
            score.push(z, domIdx);
          }
          parent = node;
        }
        return score;
      };

      const comparePaintScore = (a: number[], b: number[]): number => {
        const len = Math.max(a.length, b.length);
        for (let i = 0; i < len; i += 2) {
          const az = a[i] ?? 0;
          const bz = b[i] ?? 0;
          if (az !== bz) return az - bz;
          const ad = a[i + 1] ?? 0;
          const bd = b[i + 1] ?? 0;
          if (ad !== bd) return ad - bd;
        }
        return 0;
      };

      let totalHitPointsVerified = 0;
      let backgroundActionCount = 0;

      for (const ws of workspaces) {
        mockPathname = ws.path;
        const onBgHeaderAction = vi.fn(() => {
          backgroundActionCount += 1;
        });
        const onBgPrimaryAction = vi.fn(() => {
          backgroundActionCount += 1;
        });

        await act(async () => {
          root.render(
            <WorkspaceShell
              workspace={ws.id}
              selectedBuildingId={`bld-${ws.id}`}
              navBadges={{ inbox: 0 }}
              listSlot={<div>목록</div>}
              editorHeaderActions={
                <button
                  type="button"
                  data-testid={`bg-header-action-${ws.id}`}
                  onClick={onBgHeaderAction}
                >
                  {ws.actionLabel}
                </button>
              }
              editorSlot={<div data-testid={`editor-body-${ws.id}`}>편집 본문</div>}
              previewSlot={<div>미리보기</div>}
              primaryActionSlot={
                <button
                  type="button"
                  data-testid={`bg-primary-cta-${ws.id}`}
                  onClick={onBgPrimaryAction}
                >
                  발송 검토
                </button>
              }
            />
          );
          window.dispatchEvent(new Event(FONT_SCALE_EVENT));
          window.dispatchEvent(new Event('resize'));
          await Promise.resolve();
        });

        const shell = container.querySelector('[data-testid="workspace-shell"]') as HTMLElement;
        const topbar = container.querySelector('[data-testid="workspace-topbar"]') as HTMLElement;
        expect(topbar.getAttribute('data-collapse-tier')).toBe('2');

        for (const item of expectedItems) {
          const menuBtn = container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement;
          expect(menuBtn).not.toBeNull();
          expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
          expect(menuBtn.getAttribute('aria-controls')).toBe('workspace-topbar-overflow-menu');

          await act(async () => {
            menuBtn.click();
          });

          const menu = container.querySelector('[data-testid="workspace-topbar-overflow-menu"]') as HTMLElement;
          const backdrop = container.querySelector('[data-testid="workspace-topbar-menu-backdrop"]') as HTMLElement;
          const editorCol = container.querySelector('[data-testid="workspace-col-editor"]') as HTMLElement;
          const editorHeader = editorCol.firstElementChild as HTMLElement;
          const workspaceBody = container.querySelector('[data-testid="workspace-body"]') as HTMLElement;

          expect(menu).not.toBeNull();
          expect(backdrop).not.toBeNull();
          // Critical invariant: overflow menu is NOT inside <header>'s z-30 stacking context
          expect(topbar.contains(menu)).toBe(false);
          expect(shell.contains(menu)).toBe(true);
          expect(workspaceBody.className).toContain('pointer-events-none');

          // Confirm only the active workspace item carries aria-current="page" and visible active indicator
          const activeItems = menu.querySelectorAll('[aria-current="page"]');
          expect(activeItems.length).toBe(1);
          expect((activeItems[0] as HTMLElement).getAttribute('data-testid')).toBe(
            `workspace-overflow-nav-${ws.id}`,
          );
          expect(menu.querySelector(`[data-testid="workspace-overflow-active-${ws.id}"]`)?.textContent).toContain('현재');

          const linkEl = menu.querySelector(
            `[data-testid="workspace-overflow-nav-${item.id}"]`,
          ) as HTMLAnchorElement;
          expect(linkEl).not.toBeNull();
          expect(linkEl.getAttribute('href')).toBe(item.href);

          // Geometry at 390x844 @ 21px: editorHeader spans y=[74..252], overlapping top 3 menu items y=[91..250]
          const itemRect = { left: 100, right: 372, top: item.yTop, bottom: item.yBottom };
          const editorHeaderRect = { left: 0, right: 390, top: 74, bottom: 252 };
          const backdropRect = { left: 0, right: 390, top: 0, bottom: 844 };

          const fivePoints = [
            { x: (itemRect.left + itemRect.right) / 2, y: (itemRect.top + itemRect.bottom) / 2 },
            { x: itemRect.left + 5, y: itemRect.top + 5 },
            { x: itemRect.right - 5, y: itemRect.top + 5 },
            { x: itemRect.left + 5, y: itemRect.bottom - 5 },
            { x: itemRect.right - 5, y: itemRect.bottom - 5 },
          ];

          for (const pt of fivePoints) {
            const candidates: Element[] = [];
            if (
              pt.x >= editorHeaderRect.left &&
              pt.x <= editorHeaderRect.right &&
              pt.y >= editorHeaderRect.top &&
              pt.y <= editorHeaderRect.bottom
            ) {
              candidates.push(editorHeader);
            }
            if (
              pt.x >= backdropRect.left &&
              pt.x <= backdropRect.right &&
              pt.y >= backdropRect.top &&
              pt.y <= backdropRect.bottom
            ) {
              candidates.push(backdrop);
            }
            if (
              pt.x >= itemRect.left &&
              pt.x <= itemRect.right &&
              pt.y >= itemRect.top &&
              pt.y <= itemRect.bottom
            ) {
              candidates.push(linkEl);
            }
            candidates.sort((a, b) =>
              comparePaintScore(
                resolveStackingOrderScore(a, shell),
                resolveStackingOrderScore(b, shell),
              ),
            );
            const topMost = candidates[candidates.length - 1];
            expect(linkEl === topMost || linkEl.contains(topMost)).toBe(true);
            totalHitPointsVerified += 1;
          }

          // Clicking the destination link closes the menu without triggering any background controls
          await act(async () => {
            linkEl.addEventListener('click', (ev) => ev.preventDefault(), { once: true });
            linkEl.click();
          });
          expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
          expect(onBgHeaderAction).not.toHaveBeenCalled();
          expect(onBgPrimaryAction).not.toHaveBeenCalled();
        }
      }

      expect(totalHitPointsVerified).toBe(100);
      expect(backgroundActionCount).toBe(0);
    });

    it('C01-2: scrolls internally in short 375x400 @ 21px and 17/19px views, preserves underlying scroll/input state, and consumes backdrop click with 0 background leaks', async () => {
      const onBackgroundClick = vi.fn();

      // Verify 19px (large, tablet tier 1) + 21px (xlarge, short 375x400 tier 2)
      const scenarios = [
        { width: 900, height: 720, scale: 'normal' as const, tab: 'list' },
        { width: 900, height: 720, scale: 'large' as const, tab: 'preview' },
        { width: 375, height: 400, scale: 'xlarge' as const, tab: 'editor' },
      ];

      for (const sc of scenarios) {
        Object.defineProperty(window, 'innerWidth', { value: sc.width, configurable: true, writable: true });
        Object.defineProperty(window, 'innerHeight', { value: sc.height, configurable: true, writable: true });
        document.documentElement.dataset.fontScale = sc.scale;
        mockSearchParams = new URLSearchParams(`buildingId=bld-c01-2&tab=${sc.tab}`);

        await act(async () => {
          root.render(
            <WorkspaceShell
              workspace="dealcards"
              selectedBuildingId="bld-c01-2"
              navBadges={{ inbox: 0 }}
              listSlot={
                <button type="button" data-testid="bg-list-btn" onClick={onBackgroundClick}>
                  목록 항목
                </button>
              }
              editorSlot={
                <div>
                  <input
                    data-testid="editor-draft-input"
                    defaultValue="역삼동 비공개 매물 메모 초안"
                  />
                  <button type="button" data-testid="bg-editor-btn" onClick={onBackgroundClick}>
                    배경 저장 버튼
                  </button>
                </div>
              }
              previewSlot={
                <button type="button" data-testid="bg-preview-btn" onClick={onBackgroundClick}>
                  미리보기 버튼
                </button>
              }
              primaryActionSlot={
                <button type="button" data-testid="bg-primary-btn" onClick={onBackgroundClick}>
                  카톡 공유
                </button>
              }
            />
          );
          window.dispatchEvent(new Event(FONT_SCALE_EVENT));
          window.dispatchEvent(new Event('resize'));
          await Promise.resolve();
        });

        const editorScroll = container.querySelector('[data-testid="workspace-editor-scroll"]') as HTMLElement;
        const previewScroll = container.querySelector('[data-testid="workspace-preview-scroll"]') as HTMLElement;
        const draftInput = container.querySelector('[data-testid="editor-draft-input"]') as HTMLInputElement;

        editorScroll.scrollTop = 320;
        previewScroll.scrollTop = 210;
        draftInput.value = `역삼동 메모-${sc.scale}`;

        const menuBtn = container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement;
        expect(menuBtn).not.toBeNull();

        await act(async () => {
          menuBtn.click();
        });

        const menu = container.querySelector('[data-testid="workspace-topbar-overflow-menu"]') as HTMLElement;
        const backdrop = container.querySelector('[data-testid="workspace-topbar-menu-backdrop"]') as HTMLElement;
        expect(menu).not.toBeNull();
        expect(backdrop).not.toBeNull();

        // Menu itself is scrollable and bounded to viewport height (with iOS safe-area-inset-top)
        expect(menu.className).toContain('max-h-[calc(100dvh-4.25rem-env(safe-area-inset-top,0px))]');
        expect(menu.className).toContain('overflow-y-auto');
        expect(menu.className).toContain('overscroll-contain');

        // All 5 destinations + profile/font/help controls exist and can be reached by scrolling inside menu
        expect(menu.querySelector('[data-testid="workspace-overflow-nav-home"]')).not.toBeNull();
        expect(menu.querySelector('[data-testid="workspace-overflow-nav-magazine"]')).not.toBeNull();
        expect(menu.querySelector('[data-testid="workspace-overflow-nav-dealcards"]')).not.toBeNull();
        expect(menu.querySelector('[data-testid="workspace-overflow-nav-im"]')).not.toBeNull();
        expect(menu.querySelector('[data-testid="workspace-overflow-nav-inbox"]')).not.toBeNull();
        expect(menu.querySelector('[data-testid="workspace-overflow-nav-profile"]')).not.toBeNull();

        const innerWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 });
        menu.dispatchEvent(innerWheel);
        expect(innerWheel.defaultPrevented).toBe(false);
        menu.scrollTop = 240;
        expect(menu.scrollTop).toBe(240);

        // Background wheel scroll is blocked while menu is open
        const bgWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 });
        editorScroll.dispatchEvent(bgWheel);
        expect(bgWheel.defaultPrevented).toBe(true);
        expect(editorScroll.style.overflowY).toBe('hidden');

        // Clicking backdrop closes menu and consumes event without leaking to background
        let backdropClickEvent!: MouseEvent;
        await act(async () => {
          backdropClickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
          backdrop.dispatchEvent(backdropClickEvent);
        });

        expect(backdropClickEvent.defaultPrevented).toBe(true);
        expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
        expect(onBackgroundClick).not.toHaveBeenCalled();

        // Document scroll positions, locks, and input values are intact
        expect(editorScroll.scrollTop).toBe(320);
        expect(previewScroll.scrollTop).toBe(210);
        expect(editorScroll.style.overflowY).toBe('');
        expect(document.body.style.overflow).toBe('');
        expect(draftInput.value).toBe(`역삼동 메모-${sc.scale}`);
      }
    });

    it('C01-3: opens via Enter, traps Tab and Shift+Tab inside menu, restores focus and clears scroll locks on Escape, and reopens cleanly', async () => {
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
      Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
      document.documentElement.dataset.fontScale = 'xlarge';

      await act(async () => {
        root.render(
          <WorkspaceShell
            workspace="dealcards"
            selectedBuildingId="bld-c01-3"
            navBadges={{ inbox: 0 }}
            listSlot={<button type="button">목록 버튼</button>}
            editorSlot={<input data-testid="outside-editor-input" defaultValue="편집 입력" />}
            previewSlot={<button type="button">미리보기 버튼</button>}
          />
        );
        window.dispatchEvent(new Event(FONT_SCALE_EVENT));
        window.dispatchEvent(new Event('resize'));
      });

      const menuBtn = container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement;
      expect(menuBtn).not.toBeNull();
      expect(menuBtn.getAttribute('aria-controls')).toBe('workspace-topbar-overflow-menu');
      expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

      act(() => {
        menuBtn.focus();
      });
      expect(document.activeElement).toBe(menuBtn);

      // 1. Enter opens menu and focuses first menu item (홈)
      await act(async () => {
        menuBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });

      const menu = container.querySelector('[data-testid="workspace-topbar-overflow-menu"]') as HTMLElement;
      expect(menu).not.toBeNull();
      expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
      expect(document.body.dataset.workspaceMenuScrollLock).toBe('true');

      const firstItem = menu.querySelector('[data-testid="workspace-overflow-nav-home"]') as HTMLElement;
      const lastItem = menu.querySelector('[data-testid="workspace-overflow-nav-profile"]') as HTMLElement;
      expect(document.activeElement).toBe(firstItem);

      // 2. Shift+Tab from first item wraps to last item inside menu (never escapes outside)
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
        );
      });
      expect(document.activeElement).toBe(lastItem);
      expect(menu.contains(document.activeElement)).toBe(true);

      // 3. Tab from last item wraps back to first item, and full Tab cycle stays strictly inside menu
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
        );
      });
      expect(document.activeElement).toBe(firstItem);

      for (let step = 0; step < 10; step += 1) {
        await act(async () => {
          document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
          );
        });
        expect(menu.contains(document.activeElement)).toBe(true);
      }

      // 4. Escape closes menu, restores focus to open button, and releases all scroll/pointer locks
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });

      expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
      expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(menuBtn);
      expect(document.body.dataset.workspaceMenuScrollLock).toBeUndefined();
      expect(document.body.style.overflow).toBe('');
      expect(
        (container.querySelector('[data-testid="workspace-editor-scroll"]') as HTMLElement).style.overflowY,
      ).toBe('');
      expect(
        (container.querySelector('[data-testid="workspace-body"]') as HTMLElement).hasAttribute('inert'),
      ).toBe(false);

      // 5. Reopen menu cleanly after Escape
      await act(async () => {
        menuBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
      const reopenedMenu = container.querySelector('[data-testid="workspace-topbar-overflow-menu"]') as HTMLElement;
      expect(reopenedMenu).not.toBeNull();
      expect(document.activeElement).toBe(
        reopenedMenu.querySelector('[data-testid="workspace-overflow-nav-home"]'),
      );
    });

    it('C01-4: links pending inbox badge to /broker/w/inbox?filter=todo and releases menu & locks on Home navigation, route change, popstate, and unmount', async () => {
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
      Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
      document.documentElement.dataset.fontScale = 'xlarge';

      const onEditorBtnClick = vi.fn();

      const renderShell = (pathnameValue: string) => {
        mockPathname = pathnameValue;
        return root.render(
          <WorkspaceShell
            workspace="dealcards"
            selectedBuildingId="bld-c01-4"
            navBadges={{ inbox: 1 }}
            listSlot={<div>목록</div>}
            editorSlot={
              <button type="button" data-testid="usable-body-btn" onClick={onEditorBtnClick}>
                본문 조작 버튼
              </button>
            }
            previewSlot={<div>미리보기</div>}
          />
        );
      };

      await act(async () => {
        renderShell('/broker/w/dealcards');
        window.dispatchEvent(new Event(FONT_SCALE_EVENT));
        window.dispatchEvent(new Event('resize'));
      });

      const menuBtn = container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement;
      await act(async () => {
        menuBtn.click();
      });

      const menu = container.querySelector('[data-testid="workspace-topbar-overflow-menu"]') as HTMLElement;
      const inboxLink = menu.querySelector('[data-testid="workspace-overflow-nav-inbox"]') as HTMLAnchorElement;
      const homeLink = menu.querySelector('[data-testid="workspace-overflow-nav-home"]') as HTMLAnchorElement;
      const inboxBadge = menu.querySelector('[data-testid="workspace-overflow-badge-inbox"]') as HTMLElement;

      expect(inboxLink.getAttribute('href')).toBe('/broker/w/inbox?filter=todo');
      expect(inboxBadge.textContent).toBe('1');
      expect(homeLink.getAttribute('href')).toBe('/broker');

      // Clicking Home closes menu and unlocks body immediately
      await act(async () => {
        homeLink.addEventListener('click', (ev) => ev.preventDefault(), { once: true });
        homeLink.click();
      });
      expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
      expect(document.body.style.overflow).toBe('');

      // Reopen menu, then simulate route change + browser Back (popstate): menu closes and body remains usable
      await act(async () => {
        menuBtn.click();
      });
      expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).not.toBeNull();
      expect(document.body.style.overflow).toBe('hidden');

      await act(async () => {
        mockSearchParams = new URLSearchParams('filter=todo');
        renderShell('/broker/w/inbox');
      });
      expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
      expect(document.body.style.overflow).toBe('');

      // Reopen and dispatch popstate (browser Back)
      const inboxMenuBtn = container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement;
      await act(async () => {
        inboxMenuBtn.click();
      });
      expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).not.toBeNull();

      await act(async () => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
      expect(document.body.style.overflow).toBe('');
      expect(
        (container.querySelector('[data-testid="workspace-body"]') as HTMLElement).className,
      ).not.toContain('pointer-events-none');

      const usableBtn = container.querySelector('[data-testid="usable-body-btn"]') as HTMLButtonElement;
      await act(async () => {
        usableBtn.click();
      });
      expect(onEditorBtnClick).toHaveBeenCalledTimes(1);

      // Reopen and unmount: guarantees zero residual body scroll lock
      await act(async () => {
        inboxMenuBtn.click();
      });
      expect(document.body.style.overflow).toBe('hidden');
      await act(async () => {
        root.unmount();
      });
      expect(document.body.style.overflow).toBe('');
      expect(document.body.dataset.workspaceMenuScrollLock).toBeUndefined();
      // Recreate root for afterEach unmount hook
      root = createRoot(container);
    });
  });
});
