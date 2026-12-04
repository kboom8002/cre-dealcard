/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { MagazineView, type MagazineData } from '@/app/(magazine)/magazine/[brokerId]/[date]/magazine-view';

const BROKER_ID = '11111111-1111-4111-8111-111111111111';
const DEAL_1 = '22222222-2222-4222-8222-222222222201';
const DEAL_2 = '22222222-2222-4222-8222-222222222202';

const state = vi.hoisted(() => ({
  editions: [] as Array<Record<string, any>>,
  issues: [] as Array<Record<string, any>>,
}));

vi.mock('@/lib/magazine/authz', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/magazine/authz')>();
  return {
    ...actual,
    requireBrokerContext: async () => ({
      ctx: {
        userId: BROKER_ID,
        slug: 'step5-broker',
        displayName: '김테스트',
        brokerKeys: ['step5-broker', BROKER_ID],
      },
      error: null,
    }),
  };
});

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => {
    const makeChain = (table: string) => {
      let op = 'select';
      let payload: any = null;
      const filters: Array<[string, string, any]> = [];

      const resolveRows = () => {
        if (table === 'broker_profiles') {
          return {
            data: {
              user_id: BROKER_ID,
              slug: 'step5-broker',
              name: '김테스트',
              representative_name: '김테스트',
              office_address: '서울특별시 영등포구 국제금융로 10',
              office_reg_number: '11560-2024-00088',
              is_public: true,
            },
            error: null,
          };
        }
        if (table === 'profiles') {
          return {
            data: {
              id: BROKER_ID,
              display_name: '김테스트',
              company: '테스트공인중개사사무소',
              phone: '010-2548-2548',
            },
            error: null,
          };
        }
        if (table === 'building_ssot_lite') {
          return {
            data: [
              {
                id: DEAL_1,
                owner_id: BROKER_ID,
                raw_address: '서울특별시 강남구 역삼동 736-1',
                area_signal: '강남구 역삼동',
                asset_type: '근린생활시설',
                price_band: '90~100억',
                layers: { physical: { gross_floor_area_m2: 495 } },
              },
              {
                id: DEAL_2,
                owner_id: BROKER_ID,
                raw_address: '서울특별시 성동구 성수동2가 315-4',
                area_signal: '성동구 성수동2가',
                asset_type: '근린생활시설',
                price_band: '60~70억',
                layers: { physical: { gross_floor_area_m2: 495 } },
              },
            ],
            error: null,
          };
        }
        if (table === 'document_objects') {
          return {
            data: [
              {
                id: '33333333-3333-4333-8333-333333333301',
                owner_id: BROKER_ID,
                building_id: DEAL_1,
                title: '역삼 비공개실명빌딩 투자설명서',
                status: 'published',
                ssot_summary: { asking_price_manwon: 920_000, total_gross_area_sqm: 495 },
              },
              {
                id: '33333333-3333-4333-8333-333333333302',
                owner_id: BROKER_ID,
                building_id: DEAL_2,
                title: '성수 비공개실명빌딩 투자설명서',
                status: 'published',
                ssot_summary: { asking_price_manwon: 680_000, total_gross_area_sqm: 495 },
              },
            ],
            error: null,
          };
        }
        if (table === 'workspace_items') {
          return {
            data: [
              {
                id: `dc-${DEAL_1}`,
                broker_id: BROKER_ID,
                building_id: DEAL_1,
                item_type: 'dealcard',
                status: 'published',
                published_snapshot: {
                  card4: {
                    posture: 'income',
                    region: '강남구 역삼동',
                    use: '업무시설',
                    area: '연면적 150평',
                    priceBand: '90~100억',
                    headline: '역삼 코너 오피스 선별 매물 1호',
                    points: ['역삼역 도보권 코너 가시성 확보'],
                  },
                },
              },
              {
                id: `dc-${DEAL_2}`,
                broker_id: BROKER_ID,
                building_id: DEAL_2,
                item_type: 'dealcard',
                status: 'published',
                published_snapshot: {
                  card4: {
                    posture: 'income',
                    region: '성동구 성수동2가',
                    use: '근린생활시설',
                    area: '연면적 150평',
                    priceBand: '60~70억',
                    headline: '성수 리테일 근생 선별 매물 2호',
                    points: ['성수역 메인 상권 유동인구 밀집'],
                  },
                },
              },
            ],
            error: null,
          };
        }
        if (table === 'magazine_editions') {
          if (op === 'insert') {
            const row = {
              id: '44444444-4444-4444-8444-444444444401',
              broker_id: 'step5-broker',
              edition_type: payload?.edition_type || 'special',
              edition_label: payload?.edition_label || '호외',
              status: 'draft',
              content: payload?.content || {},
              created_at: '2026-12-04T00:00:00.000Z',
              ...payload,
            };
            state.editions.push(row);
            return { data: row, error: null };
          }
          if (op === 'update') {
            const target = state.editions[0] || {
              id: '44444444-4444-4444-8444-444444444401',
              broker_id: 'step5-broker',
            };
            Object.assign(target, payload);
            if (state.editions.length === 0) state.editions.push(target);
            return { data: target, error: null };
          }
          return { data: state.editions, error: null };
        }
        if (table === 'magazine_issues') {
          if (op === 'upsert') {
            state.issues.push(payload);
          }
          return { data: state.issues, error: null };
        }
        return { data: [], error: null };
      };

      const chain: Record<string, any> = {
        select: () => chain,
        insert: (p: any) => {
          op = 'insert';
          payload = p;
          return chain;
        },
        update: (p: any) => {
          op = 'update';
          payload = p;
          return chain;
        },
        upsert: (p: any) => {
          op = 'upsert';
          payload = p;
          return Promise.resolve(resolveRows());
        },
        eq: (k: string, v: any) => {
          filters.push(['eq', k, v]);
          return chain;
        },
        neq: () => chain,
        in: () => chain,
        or: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          const r = resolveRows();
          if (Array.isArray(r.data)) {
            return { data: r.data[0] ?? null, error: null };
          }
          return r;
        },
        single: async () => {
          const r = resolveRows();
          if (Array.isArray(r.data)) {
            return { data: r.data[0] ?? null, error: null };
          }
          return r;
        },
        then: (resolve: any) => resolve(resolveRows()),
      };
      return chain;
    };
    return {
      from: (table: string) => makeChain(table),
    };
  },
}));

describe('STEP-05 Invariant-Build: Newsletter Published DealCard Order, Headline & Use Hydration', () => {
  beforeEach(() => {
    state.editions = [];
    state.issues = [];
  });

  it('[STEP-05-NL] hydrates published DealCard card4.headline & card4.use in exact order without leaking real buildingName or lot numbers', async () => {
    const { POST: postMagazineIssues } = await import('@/app/api/magazine/issues/route');
    const req = new NextRequest('http://localhost:3000/api/magazine/issues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        editionType: 'special',
        createDistinctIfPublished: true,
        issueDate: '2024-01-03',
        status: 'published',
        headline: '[합성시험-STEP05] 강남·성수 선별 매물 레터',
        briefingBody: '역삼 오피스 및 성수 리테일 상권 점검 브리핑입니다.',
        featuredDealIds: [DEAL_1, DEAL_2],
        featuredDeals: [],
        sections: [
          { id: 'ai_briefing', enabled: true },
          { id: 'featured_deals', enabled: true },
          { id: 'broker_profile', enabled: true },
        ],
      }),
    });

    const res = await postMagazineIssues(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);

    const content = json.content as MagazineData;
    const { container } = render(
      <MagazineView
        data={content}
        brokerId="step5-broker"
        brokerSlug="step5-broker"
        date="2024-01-03"
      />
    );

    const thumbs = container.querySelectorAll('a[data-testid="newsletter-dealcard-thumb"]');
    expect(thumbs.length).toBe(2);
    expect(thumbs[0].getAttribute('href')).toBe(`/dc/${DEAL_1}`);
    expect(thumbs[1].getAttribute('href')).toBe(`/dc/${DEAL_2}`);

    const thumb0Text = thumbs[0].textContent || '';
    const thumb1Text = thumbs[1].textContent || '';

    // Must preserve published DealCard card4.use ('업무시설' vs '근린생활시설') and card4.headline!
    expect(thumb0Text).toContain('업무시설');
    expect(thumb0Text).toContain('역삼 코너 오피스 선별 매물 1호');
    expect(thumb1Text).toContain('근린생활시설');
    expect(thumb1Text).toContain('성수 리테일 근생 선별 매물 2호');

    // Blind privacy: real buildingName and lot numbers must NOT leak!
    const fullText = container.textContent || '';
    expect(fullText).not.toContain('비공개실명빌딩');
    expect(fullText).not.toContain('736-1');
    expect(fullText).not.toContain('315-4');
  });
});
