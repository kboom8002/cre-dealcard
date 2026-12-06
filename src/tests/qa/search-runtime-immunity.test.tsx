// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  searchParams: '',
  serviceClientFactory: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/search',
  useSearchParams: () => new URLSearchParams(hoisted.searchParams),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => hoisted.serviceClientFactory(),
}));

import SearchPage, { generateMetadata } from '@/app/(public)/search/page';
import { UnifiedSearchBar } from '@/components/search/UnifiedSearchBar';
import { buildClientErrorTelemetryPayload } from '@/lib/observability/error-reporter';

describe('OPS-ERR-0029 / OPS-ERR-17FC — /search Runtime & Hydration Immunity', () => {
  beforeEach(() => {
    hoisted.searchParams = '';
    hoisted.serviceClientFactory.mockReset();
    window.localStorage.clear();
  });

  it('survives repeated array searchParams (?q=a&q=b&page=1&page=2&type=unknown) without throwing TypeError', async () => {
    hoisted.serviceClientFactory.mockImplementation(() => {
      throw new Error('Server environment validation failed: SUPABASE_SERVICE_ROLE_KEY is required');
    });

    const meta = await generateMetadata({
      searchParams: Promise.resolve({
        q: ['강남 오피스', '역삼 근생'],
        type: ['unknown_tab', 'deal'],
      }),
    });
    expect(String(meta.title)).toContain('강남 오피스');

    const element = await SearchPage({
      searchParams: Promise.resolve({
        q: ['강남 오피스', '역삼 근생'],
        type: ['unknown_tab', 'deal'],
        region: ['gbd', 'ybd'],
        page: ['1', '2'],
      }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('통합 시맨틱 검색');
    expect(html).toContain('검색 결과가 존재하지 않습니다');
  });

  it('keeps UnifiedSearchBar initial markup identical even when localStorage has recent searches and ?q= has trailing whitespace', () => {
    window.localStorage.setItem('dealcard_recent_searches', JSON.stringify(['강남', '성수']));
    hoisted.searchParams = 'q=%20%EA%B0%95%EB%82%A8%20&type=deal';

    const withStorageHtml = renderToStaticMarkup(
      React.createElement(UnifiedSearchBar, { initialValue: '강남', type: 'deal' }),
    );
    window.localStorage.clear();
    hoisted.searchParams = 'q=%EA%B0%95%EB%82%A8&type=deal';
    const cleanHtml = renderToStaticMarkup(
      React.createElement(UnifiedSearchBar, { initialValue: '강남', type: 'deal' }),
    );

    expect(withStorageHtml).toBe(cleanHtml);
  });

  it('enriches client_error_reported metadata with sanitized error_name when provided while preserving legacy shape when omitted', () => {
    const legacy = buildClientErrorTelemetryPayload({
      refCode: 'ERR-0029',
      boundary: 'public',
      digest: null,
      path: '/search',
    });
    expect(legacy.metadata).toEqual({
      client_error_ref: 'ERR-0029',
      boundary: 'public',
      digest: null,
      path: '/search',
    });

    const enriched = buildClientErrorTelemetryPayload({
      refCode: 'ERR-0029',
      boundary: 'public',
      digest: null,
      path: '/search',
      errorName: 'ChunkLoadError',
    });
    expect(enriched.metadata.error_name).toBe('ChunkLoadError');
  });
});
