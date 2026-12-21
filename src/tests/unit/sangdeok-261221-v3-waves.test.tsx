// @vitest-environment jsdom
import fs from 'fs';
import path from 'path';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  bandExistingAreaLabel,
  resolvePublicDealCardArea,
} from '@/lib/deal-card/readiness';
import { KakaoBubblePreview } from '@/components/broker/deal-card/KakaoBubblePreview';

describe('Sangdeok 261221 v3 Audit Remediation (Wave 0~3)', () => {
  it('p.4~5: WorkspaceShell isolates tablet preview drawer from mobile inert lock & syncs history cleanly', () => {
    const shellSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/workspace/WorkspaceShell.tsx'),
      'utf8',
    );
    expect(shellSrc).toContain('window.innerWidth < 1024 || window.innerWidth >= 1280');
    expect(shellSrc).toContain('window.innerWidth >= 1280 || window.innerWidth < 1024');
    expect(shellSrc).toContain('if (liveTab && liveTab !== "list") return;');
    expect(shellSrc).toContain(
      'inert={(isPreviewDrawerOpen && viewportMetrics.width >= 1024 && viewportMetrics.width < 1280) || undefined}',
    );
    // Ensure handleMobileBackToList clears isPreviewDrawerOpen
    const backIdx = shellSrc.indexOf('const handleMobileBackToList = useCallback');
    const backBody = shellSrc.slice(backIdx, backIdx + 400);
    expect(backBody).toContain('setIsPreviewDrawerOpen(false);');
  });

  it('p.9~10: globals.css protects custom solid hex buttons (bg-[#214FD0] etc.) from black text override', () => {
    const cssSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');
    const trendsSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/trends/_components/TrendsWorkspaceClient.tsx'),
      'utf8',
    );
    for (const hex of ['#214FD0', '#075E51', '#881337', '#991B1B', '#D70015', '#B45309', '#D97706']) {
      expect(cssSrc).toContain(hex.slice(1));
    }
    expect(cssSrc).toContain('[data-solid-button="true"]');
    expect(trendsSrc).toContain('data-solid-button="true"');
  });

  it('p.7: InboxEditorColumn stacks dedicated share URL vertically on mobile instead of flex-1 squeeze', () => {
    const inboxSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx'),
      'utf8',
    );
    expect(inboxSrc).toContain('data-testid="inbox-approved-share-url-row"');
    expect(inboxSrc).toContain('flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5');
    expect(inboxSrc).toContain('grid grid-cols-2 sm:flex sm:shrink-0 items-center gap-2');
    expect(inboxSrc).not.toContain('min-w-0 flex-1 select-all break-all font-mono');
  });

  it('p.3 & p.18: Area banding SSOT unifies 436평 -> 연면적 약 420평대 across preview/modal/dc and unifies dark 2x2 bubble', () => {
    expect(bandExistingAreaLabel('연면적 436평', 'income')).toBe('연면적 약 420평대');
    expect(
      resolvePublicDealCardArea({
        posture: 'income',
        area: '연면적 436평',
        gfaPyung: 436,
      }),
    ).toBe('연면적 약 420평대');
    expect(
      resolvePublicDealCardArea({
        posture: 'income',
        area: '연면적 436평',
        disclosurePolicy: { regionLevel: 'dong', areaMode: 'exact' },
      }),
    ).toBe('연면적 436평');

    const dcProjSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/domain/public-projection/deal-card.ts'),
      'utf8',
    );
    expect(dcProjSrc).toContain("from '@/lib/deal-card/readiness'");
    expect(dcProjSrc).toContain('bandExistingAreaLabel(c4Area, normalizedCard4Posture)');

    const ogSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/api/og/deal/[id]/kakao-v2/route.tsx'),
      'utf8',
    );
    expect(ogSrc).toContain("fontSize: '58px'");

    const preSendSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/broker/deal-card/PreSendConfirmationSheet.tsx'),
      'utf8',
    );
    expect(preSendSrc).toContain('?r=${revToken}');
    expect(preSendSrc).toContain('?v=sz4');

    render(
      <KakaoBubblePreview
        card4={{
          posture: 'income',
          region: '마포구 동교동',
          use: '근생·임대 빌딩',
          area: '연면적 436평',
          gfaPyung: 436,
          priceBand: '70억대',
          points: ['1층 카페 입점', '역세권 코너', '안정적 임대 구조'],
          headline: '동교동 생활밀착 임차형 근생',
        } as any}
      />,
    );
    const bubble = screen.getByTestId('og-quadrant-preview');
    expect(bubble.getAttribute('data-theme-lock')).toBe('dark');
    expect(bubble.textContent).toContain('연면적 약 420평대');
    expect(bubble.textContent).toContain('지역');
    expect(bubble.textContent).toContain('용도');
    expect(bubble.textContent).toContain('면적');
    expect(bubble.textContent).toContain('가격');
    expect(bubble.textContent).toContain('70억대');
  });

  it('p.2: /broker uses instant shell + async /api/broker/home-summary + sessionStorage SWR', () => {
    const apiSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/api/broker/home-summary/route.ts'),
      'utf8',
    );
    expect(apiSrc).toContain('getAggregatedBrokerHomeData');
    expect(apiSrc).toContain('private, no-store');

    const instantSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/_components/BrokerHomeInstantShell.tsx'),
      'utf8',
    );
    expect(instantSrc).toContain('sessionStorage');
    expect(instantSrc).toContain('/api/broker/home-summary');
  });

  it('p.6 & p.8: IM mobile jump triggers nonce/guide banner and profile accordion uses overflowAnchor none', () => {
    const mobileRrSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/workspace/MobileRentRollCards.tsx'),
      'utf8',
    );
    expect(mobileRrSrc).toContain('data-testid="mobile-rr-jump-guide-banner"');
    expect(mobileRrSrc).toContain('scrollIntoView({ behavior: "smooth", block: "start" })');

    const imPageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/im/page.tsx'),
      'utf8',
    );
    expect(imPageSrc).toContain('setRentRollJumpRequest({');

    const profileSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/profile/page.tsx'),
      'utf8',
    );
    expect(profileSrc).toContain("overflowAnchor: 'none'");
    expect(profileSrc).toContain('profile-optional-toggle-bar');
  });
});
