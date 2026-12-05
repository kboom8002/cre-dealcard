// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NewsletterSendStepPanel } from '@/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel';
import { MagazineView } from '@/app/(magazine)/magazine/[brokerId]/[date]/magazine-view';
import { RoiCalculator } from '@/components/magazine/RoiCalculator';
import { buildSeniorBriefingTemplate } from '@/components/magazine-editor/analytics/CallBriefingModal';

vi.mock('@/components/workspace/inbox/ContactBulkImportModal', () => ({
  ContactBulkImportModal: () => null,
}));

describe('Phase 0 ~ Phase 1 Studio & Viewer UI Integration', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
  });

  it('WP-P0-4: renders VIP 1:1 Kakao quick-share pack with honorific chips, /m/ short link toggle, and lot masking', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root!.render(
        <NewsletterSendStepPanel
          headline="강남구 역삼동 736-12 꼬마빌딩 주간 브리핑"
          briefingBody="역삼동 736-12 인근 선순위 금리 안정세와 우량 임차 수요 회복 흐름"
          selectedDealCount={2}
          enabledNewsCount={5}
          briefingEnabled={true}
          dealsEnabled={true}
          newsEnabled={true}
          targetSegment="all"
          onChangeTargetSegment={vi.fn()}
          subscriberCount={0}
          highInterestCount={0}
          sending={false}
          isPublished={true}
          publicUrl="https://credeal.net/magazine/gangnam-prime/2026-W50"
          brokerName="김정훈 대표"
          brokerOffice="강남프라임중개법인"
          brokerPhone="02-555-0199"
          cadence="weekly"
          onJumpToStep={vi.fn()}
          onNotifyEditorFocus={vi.fn()}
          onBulkSubscribersImported={vi.fn()}
          onKakaoShare={vi.fn()}
          onCopyLink={vi.fn()}
          onBackToContent={vi.fn()}
          onSendSelected={vi.fn()}
        />,
      );
    });

    const pack = container.querySelector('[data-testid="vip-kakao-quick-pack"]');
    expect(pack).not.toBeNull();

    const previewPre = container.querySelector('[data-testid="vip-kakao-preview-text"]');
    expect(previewPre?.textContent).toContain('대표님');
    expect(previewPre?.textContent).toContain('https://credeal.net/m/2026-W50');
    expect(previewPre?.textContent).not.toContain('736-12');

    const directorChip = container.querySelector('[data-testid="vip-honorific-chip-director"]') as HTMLButtonElement;
    act(() => {
      directorChip.click();
    });
    expect(previewPre?.textContent).toContain('원장님');
  });

  it('WP-P1-5: renders RTI 1.5x & corporate surcharge comparison in RoiCalculator and fires onInteract("rti_corp_tax")', () => {
    const onInteract = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root!.render(<RoiCalculator defaultPrice={3_000_000_000} onInteract={onInteract} />);
    });

    const panel = container.querySelector('[data-testid="roi-rti-corp-tax-panel"]');
    expect(panel).not.toBeNull();

    const corpBtn = container.querySelector(
      '[data-testid="roi-entity-corp_overcrowded_under5y"]',
    ) as HTMLButtonElement;
    expect(corpBtn).not.toBeNull();

    act(() => {
      corpBtn.click();
    });

    expect(onInteract).toHaveBeenCalledWith('rti_corp_tax');
    const surcharge = container.querySelector('[data-testid="roi-corp-surcharge-delta"]');
    expect(surcharge?.textContent).toContain('14,400만원');
  });

  it('WP-P1-3: exposes personalizedInsert strictly to verified ?sid= subscribers and hides for anonymous or preview', () => {
    const sampleData = {
      id: '11111111-1111-4111-8111-111111111111',
      kind: 'weekly',
      headline: '강남·서초 주간 브리핑',
      briefing: '역삼권 오피스 임대 수요 견조',
      broker: { name: '김정훈', company: '강남프라임' },
    };

    const anonHtml = renderToStaticMarkup(
      <MagazineView
        data={sampleData}
        brokerId="gangnam-prime"
        brokerSlug="gangnam-prime"
        date="2026-12-07"
        isSubscribedViewer={false}
        personalizedInsert="강남권 관심 고객 전용 인사이트입니다."
      />,
    );
    expect(anonHtml).not.toContain('subscriber-personalized-insert');
    expect(anonHtml).not.toContain('강남권 관심 고객 전용 인사이트입니다.');

    const verifiedHtml = renderToStaticMarkup(
      <MagazineView
        data={sampleData}
        brokerId="gangnam-prime"
        brokerSlug="gangnam-prime"
        date="2026-12-07"
        isSubscribedViewer={true}
        personalizedInsert="강남권 관심 고객 전용 인사이트입니다."
      />,
    );
    expect(verifiedHtml).toContain('subscriber-personalized-insert');
    expect(verifiedHtml).toContain('강남권 관심 고객 전용 인사이트입니다.');
  });

  it('WP-P1-5: CallBriefingModal script includes masked viewedDealTitles and ROI simulator flag deterministically', () => {
    const script = buildSeniorBriefingTemplate(
      {
        subscriber_name: '박영호',
        buyerTemperature: '🔥 적극검토',
        totalViews: 4,
        recentSections: ['featured_deals'],
        viewedDealTitles: ['역삼동 736-12 코너 근생빌딩'],
        simulatedRoi: true,
      },
      '김정훈 대표중개사',
    );

    expect(script).toContain('박영호 고객님');
    expect(script).toContain('수지·취득세 시뮬레이터');
    expect(script).not.toContain('736-12');
  });
});
