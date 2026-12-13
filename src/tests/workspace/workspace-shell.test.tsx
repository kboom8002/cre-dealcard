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
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/broker/w/dealcards',
  useSearchParams: () => mockSearchParams,
}));

describe('M3 Workspace: 3-Column WorkspaceShell (WP-P2-02 & WP-P2-03)', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    mockPush.mockClear();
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
  });
});
