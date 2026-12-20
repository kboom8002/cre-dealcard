// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PhotoGallery } from '@/app/(public)/im-lite/[buildingId]/components/photo-gallery';
import {
  issueShareLinkToken,
  resolveShareTokenByShortCode,
  revokeShareLinkToken,
  verifyShareLinkToken,
} from '@/lib/security/share-link-tokens';
import { normalizeLeaseExpiryDisplay } from '@/domain/building/mobile-im/pptx/binder/rent-roll-table-builder';
import { sanitizeCoverPhotoBadgeCaption } from '@/lib/im-lite/photo-caption-sanitize';
import { sub as imSub, rows as imRows, C, setActiveTheme } from '@/domain/building/mobile-im/pptx/imlib';
import { getPptxTheme, applyEditorialEdition } from '@/domain/building/mobile-im/pptx/pptx-theme';
import { renderBuildingOverviewSlide } from '@/domain/building/mobile-im/pdf/slides/building-overview-slide';
import { renderGallerySlide } from '@/domain/building/mobile-im/pdf/slides/closing-and-extras-slides';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { SlidePreview } from '@/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlidePreview';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill: _fill, unoptimized: _u, priority: _p, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)} alt={String(rest.alt || '')} />;
  },
}));

describe('261220_v3 Sangdeok Wave 1~3 Regressions', () => {
  it('1) PhotoGallery renders 3 / 3 without "+1장 더보기" even when coordinates exist', () => {
    const photos = [
      { url: 'https://example.com/1.jpg', type: 'exterior', label: '외관 1', caption: '외관 1' },
      { url: 'https://example.com/2.jpg', type: 'interior', label: '내부 2', caption: '내부 2' },
      { url: 'https://example.com/3.jpg', type: 'interior', label: '내부 3', caption: '내부 3' },
    ];
    render(
      <PhotoGallery
        photos={photos as any}
        coordinates={{ lat: 37.556, lng: 126.925 }}
        blindName="마포구 동교동 근생"
      />
    );
    expect(screen.getByText('3 / 3')).toBeTruthy();
    expect(screen.queryByText(/장 더보기/)).toBeNull();
  });

  it('2) issueShareLinkToken emits shortCode/shortShareUrl and revokes cleanly', async () => {
    const issued = await issueShareLinkToken({
      buildingId: '389392ae-1111-2222-3333-444455556666',
      brokerId: 'broker-test-v3',
      kind: 'im',
      ttlDays: 7,
    });
    expect(issued.shortCode).toMatch(/^389392ae-[a-z0-9]{12}$/);
    expect(issued.shortShareUrl).toBe(`/s/${issued.shortCode}`);
    expect(`https://www.credeal.net${issued.shortShareUrl}`.length).toBeLessThanOrEqual(55);

    const resolved = await resolveShareTokenByShortCode(issued.shortCode);
    expect(resolved).not.toBeNull();
    expect(resolved?.token).toBe(issued.token);
    expect(resolved?.buildingId).toBe(issued.buildingId);
    expect(resolved?.kind).toBe('im');

    const beforeRevoke = await verifyShareLinkToken({
      token: resolved!.token,
      buildingId: issued.buildingId,
    });
    expect(beforeRevoke.valid).toBe(true);

    await revokeShareLinkToken({
      token: issued.token,
      buildingId: issued.buildingId,
      brokerId: 'broker-test-v3',
      scope: 'thread',
      isAdmin: true,
    });
    const afterRevoke = await verifyShareLinkToken({
      token: resolved!.token,
      buildingId: issued.buildingId,
    });
    expect(afterRevoke.valid).toBe(false);
    expect(afterRevoke.reason).toBe('revoked');
  });

  it('3) normalizeLeaseExpiryDisplay and sanitizeCoverPhotoBadgeCaption format cleanly', () => {
    expect(normalizeLeaseExpiryDisplay('27-10-05')).toBe('2027.10.05');
    expect(normalizeLeaseExpiryDisplay('2026-12-01')).toBe('2026.12.01');
    expect(normalizeLeaseExpiryDisplay('27-10')).toBe('2027.10');
    expect(normalizeLeaseExpiryDisplay('-')).toBe('-');
    expect(normalizeLeaseExpiryDisplay('')).toBe('-');

    expect(sanitizeCoverPhotoBadgeCaption('건물전경입니다')).toBe('건물전경');
    expect(sanitizeCoverPhotoBadgeCaption('외관 사진이에요.')).toBe('외관 사진');
    expect(sanitizeCoverPhotoBadgeCaption('IMG_9115.jpg')).toBe('');
  });

  it('4) imlib sub() uses vertical brass bar and rows() paints top border after C.tint rects', () => {
    setActiveTheme(applyEditorialEdition(getPptxTheme('golden_institutional'), 'institutional_standard'));
    const subOps: Array<{ kind: string; opts: Record<string, any> }> = [];
    const subSlide = {
      addShape: (kind: string, opts: Record<string, any>) => subOps.push({ kind, opts }),
      addText: () => {},
    } as any;
    imSub(subSlide, 0.5, 1.2, 4.0, '■ 물건 개요');
    expect(subOps.filter((o) => o.kind === 'line').length).toBe(0);
    const bar = subOps.find((o) => o.kind === 'rect');
    expect(bar).toBeTruthy();
    expect(bar!.opts.fill?.color).toBe(C.brass);
    expect(bar!.opts.w).toBeLessThan(0.1);

    const rowOps: Array<{ kind: string; opts: Record<string, any> }> = [];
    const rowSlide = {
      addShape: (kind: string, opts: Record<string, any>) => rowOps.push({ kind, opts }),
      addText: () => {},
    } as any;
    imRows(
      rowSlide,
      0.5,
      1.5,
      5.0,
      [
        ['소재지', '서울시 마포구 동교동'],
        ['대지면적', '165.3㎡'],
      ],
      { openTableStyle: true }
    );
    const lastTintRectIdx = rowOps.reduce(
      (acc, op, i) => (op.kind === 'rect' && op.opts.fill?.color === C.tint ? i : acc),
      -1
    );
    const topBorderLineIdx = rowOps.findIndex(
      (op) => op.kind === 'line' && op.opts.y === 1.5 && op.opts.w === 5.0
    );
    expect(lastTintRectIdx).toBeGreaterThanOrEqual(0);
    expect(topBorderLineIdx).toBeGreaterThan(lastTintRectIdx);
  });

  it('5) PDF overview puts price cards in left column and 3-photo gallery uses gal-hero-3', () => {
    const overviewHtml = renderBuildingOverviewSlide(
      2,
      'PROPERTY OVERVIEW',
      '물건 개요',
      {
        left: { sub: '건축물 개요', rows: [['소재지', '마포구 동교동']] },
        priceTable: { label: '매매 희망가', value: '77억 원' },
        priceTable2: { label: '평당 매매단가', value: '1억 5,400만 원' },
        photoUrl: 'https://example.com/front.jpg',
      },
      'DOC-1'
    );
    const leftBlock = overviewHtml.split('<div class="bldg-right">')[0] || '';
    const rightBlock = overviewHtml.split('<div class="bldg-right">')[1] || '';
    expect(leftBlock).toContain('bldg-price-cards');
    expect(rightBlock).not.toContain('bldg-price-cards');

    const galleryHtml = renderGallerySlide(
      7,
      'PROPERTY GALLERY',
      '현장 사진',
      {
        photos: [
          { url: 'https://example.com/p1.jpg', caption: '외관' },
          { url: 'https://example.com/p2.jpg', caption: '1층' },
          { url: 'https://example.com/p3.jpg', caption: '옥상' },
        ],
      },
      'DOC-1'
    );
    expect(galleryHtml).toContain('gal-hero-3');
    expect(galleryHtml).not.toContain('gal-2x2');
  });

  it('6) SlidePreview institutional_standard uses light cover, fixed 1280x720 stage, and blind badge', () => {
    render(
      <ThemeProvider initialEditorialEdition="institutional_standard">
        <SlidePreview
          slide={{
            id: 's1',
            slideIndex: 1,
            layoutType: 'A01_SPLIT',
            dataKey: 'cover',
            title: '마포구 동교동 근생빌딩',
            kicker: 'INVESTMENT MEMORANDUM',
            hidden: false,
            slideOverrides: {
              title: '마포구 동교동 근생빌딩',
              address: '서울특별시 마포구 동교동 123-45',
            },
          } as any}
          totalSlides={9}
          visibleSlideNumber={1}
          buildingContext={{ ssot_summary: { address: '서울특별시 마포구 동교동 123-45' } }}
          disclosurePolicy={{ hideAddressDetail: true, mode: 'blind' }}
        />
      </ThemeProvider>
    );
    const canvas = screen.getByTestId('studio-slide-canvas');
    expect(canvas.getAttribute('data-theme-lock')).toBe('light');
    expect(canvas.style.width).toBe('1280px');
    expect(canvas.style.height).toBe('720px');
    expect(canvas.style.transform).toContain('scale(');
    expect(screen.getByTestId('studio-blind-preview-badge').textContent).toContain('비공개 적용 미리보기');
    expect(canvas.textContent).not.toContain('123-45');
  });
});
