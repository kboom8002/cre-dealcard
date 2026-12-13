// @vitest-environment jsdom
/**
 * @file src/tests/unit/inbox/wave2-track-c-inbox-hardening.test.tsx
 * @description Wave 2 Track C (INBOX-01..22, D07, D08) comprehensive verification suite:
 *   - R06: Honest dispatch statuses (approved_issued, prepared, copied, copy_failed, simulated, sent, delivered, manual_delivered)
 *   - R10: Zero silent filter fallback (buildingId=0, editionId=0, todo strict pending_gate)
 *   - R11: Thread draft isolation (A->B->A), async AI reply race/overwrite guard, async call-note target capture
 *   - R12: Anonymous viewer honesty (no high_interest/hot, cleanMessage="", conversion basis + duplicate link, partial archive retry, D07 dwell/dedup)
 *   - R17: Empty/invalid email disables send only; anonymous newsletter toggle disabled
 *   - R20: Archive undo + includeArchived restore, mobile call-note shortcut, duplicate name disambiguation, confirmed callbacks, D08 matcher
 */
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  db: {
    building_ssot_lite: [] as Array<Record<string, any>>,
    workspace_items: [] as Array<Record<string, any>>,
    deals: [] as Array<Record<string, any>>,
    gate_requests: [] as Array<Record<string, any>>,
    activity_events: [] as Array<Record<string, any>>,
    broker_profiles: [] as Array<Record<string, any>>,
    broker_clients: [] as Array<Record<string, any>>,
    party: [] as Array<Record<string, any>>,
    buyer_condition: [] as Array<Record<string, any>>,
    track_event: [] as Array<Record<string, any>>,
  } as Record<string, Array<Record<string, any>>>,
  searchParamsStr: '',
  replaceMock: vi.fn(),
  copyTextMock: vi.fn(async () => true),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: h.replaceMock, prefetch: vi.fn() }),
  usePathname: () => '/broker/w/inbox',
  useSearchParams: () => new URLSearchParams(h.searchParamsStr),
}));

vi.mock('@/lib/ux/clipboard', () => ({
  copyText: (...args: unknown[]) => h.copyTextMock(...(args as [])),
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from(table: string) {
      const filters: Array<(row: Record<string, any>) => boolean> = [];
      let op: 'select' | 'insert' | 'update' = 'select';
      let payload: any = null;
      let limitVal: number | null = null;
      const run = () => {
        const rows = h.db[table] || [];
        if (op === 'insert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((item, idx) => {
            const row = {
              id: item.id || `00000000-0000-4000-8000-${String(rows.length + idx + 1).padStart(12, '0')}`,
              created_at: item.created_at || new Date().toISOString(),
              ...item,
            };
            rows.push(row);
            return row;
          });
          return { data: inserted, error: null, count: inserted.length };
        }
        if (op === 'update') {
          const matched = rows.filter((r) => filters.every((fn) => fn(r)));
          for (const r of matched) Object.assign(r, payload);
          return { data: matched, error: null, count: matched.length };
        }
        let matched = rows.filter((r) => filters.every((fn) => fn(r)));
        if (limitVal !== null) matched = matched.slice(0, limitVal);
        return { data: matched.map((r) => ({ ...r })), error: null, count: matched.length };
      };
      const chain: any = {
        select: () => chain,
        insert(p: any) {
          op = 'insert';
          payload = p;
          return chain;
        },
        update(p: any) {
          op = 'update';
          payload = p;
          return chain;
        },
        eq(col: string, val: any) {
          filters.push((r) => String(r[col] ?? '') === String(val ?? ''));
          return chain;
        },
        in(col: string, vals: any[]) {
          const s = new Set(vals.map(String));
          filters.push((r) => s.has(String(r[col] ?? '')));
          return chain;
        },
        order: () => chain,
        limit(n: number) {
          limitVal = n;
          return chain;
        },
        maybeSingle: async () => {
          const res = run();
          return { data: res.data[0] ?? null, error: null };
        },
        single: async () => {
          const res = run();
          return { data: res.data[0] ?? null, error: null };
        },
        then: (onFulfilled: any, onRejected?: any) =>
          Promise.resolve(run()).then(onFulfilled, onRejected),
      };
      return chain;
    },
  }),
}));

vi.mock('@/domain/identity/party-service', () => ({
  findOrCreateParty: vi.fn(async () => ({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' })),
  bindRecipientToParty: vi.fn(async () => {}),
}));

vi.mock('@/domain/identity/condition-engine', () => ({
  insertCondition: vi.fn(async () => {}),
}));

vi.mock('@/domain/identity/bind', () => ({
  bindViewerHistory: vi.fn(async () => {}),
}));

vi.mock('@/lib/inbox/upsert-broker-client', async (orig) => {
  const actual = await orig<typeof import('@/lib/inbox/upsert-broker-client')>();
  return {
    ...actual,
    upsertBrokerClientFromInbound: vi.fn(async () => ({ ok: true })),
  };
});

import InboxWorkspacePage, {
  type InboxThreadItem,
} from '@/app/(broker)/broker/w/inbox/page';
import {
  formatDispatchStatusBadge,
  getInboxStatusBadge,
  getInboxThreadDisambiguator,
  hasReachableContact,
  isCallbackDueTodayOrPast,
  isPriorityHotThread,
  matchesInboxThreadFilter,
  normalizeServerThread,
} from '@/app/(broker)/broker/w/inbox/_components/inbox-types';
import { toDispatchHistoryEntry } from '@/lib/inbox/inbox-helpers';
import { aggregateThreadViews, appendViewerThreads } from '@/lib/inbox/inbox-lead-threads';
import { attachDispatchAndFilterThreads } from '@/lib/inbox/inbox-client-threads';
import { matchBuyerWithDeal, MATCH_AUDIENCE_LABEL } from '@/domain/matching/explainable-matcher';
import { POST as viewPost } from '@/app/api/public/im-lite/[buildingId]/view/route';
import { POST as gateSubmitPost } from '@/app/api/public/gate/submit/route';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, val: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, val);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeThread(overrides: Partial<InboxThreadItem> = {}): InboxThreadItem {
  return {
    id: 'custom_1',
    clientName: '김대표',
    clientPhone: '010-1234-5678',
    clientEmail: 'kim@buyer.kr',
    clientCompany: '알파투자',
    clientGrade: '일반',
    clientRole: 'buyer',
    buildingTitle: '역삼역 코너 빌딩',
    buildingId: 'bld-yeoksam',
    latestEvent: '등록 고객',
    cleanMessage: '',
    gateStatus: 'none',
    updatedAt: '2026-12-13T06:00:00.000Z',
    openCount: 0,
    dwellSeconds: 0,
    isRead: true,
    status: 'active',
    shareToken: '',
    shareUrl: '',
    events: [],
    dispatchHistory: [],
    budget: '100억',
    preferredRegion: '강남구',
    ...overrides,
  };
}

describe('Wave 2 Track C: Inbox Comprehensive Hardening (INBOX-01..22, D07, D08)', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    window.localStorage.clear();
    h.searchParamsStr = '';
    h.replaceMock.mockReset();
    h.copyTextMock.mockReset().mockResolvedValue(true);
    for (const k of Object.keys(h.db)) h.db[k] = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 })
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('INBOX-01 & INBOX-02 & INBOX-04: excludes anonymous threads from hot/high_interest, strips fake inquiry copy, and counts reachable contacts', () => {
    const anon = normalizeServerThread({
      id: 'view_bld1_anon_fp1',
      clientName: '익명 열람객',
      buildingId: 'bld-1',
      buildingTitle: '선릉역 사옥',
      openCount: 5,
      dwellSeconds: 180,
      status: 'high_interest',
    });
    expect(anon.status).toBe('active');
    expect(anon.cleanMessage).toBe('');
    expect(isPriorityHotThread(anon)).toBe(false);
    expect(getInboxStatusBadge(anon).text).toBe('익명 열람 합계 5회 · 고객 미확인');
    expect(hasReachableContact(anon)).toBe(false);

    const nameOnly = makeThread({
      id: 'custom_name_only',
      clientPhone: '',
      clientEmail: '',
    });
    expect(hasReachableContact(nameOnly)).toBe(false);
    expect(hasReachableContact(makeThread())).toBe(true);
  });

  it('INBOX-07: todo filter strictly includes pending_gate only (excludes high_interest, openCount>=3, unread)', () => {
    const pending = makeThread({ id: 'g1', status: 'pending_gate', gateStatus: 'pending' });
    const hot = makeThread({ id: 'h1', status: 'high_interest', openCount: 5, isRead: false });
    const unread = makeThread({ id: 'u1', status: 'active', isRead: false, openCount: 0 });
    expect(matchesInboxThreadFilter(pending, 'todo', '')).toBe(true);
    expect(matchesInboxThreadFilter(hot, 'todo', '')).toBe(false);
    expect(matchesInboxThreadFilter(unread, 'todo', '')).toBe(false);

    const serverFiltered = attachDispatchAndFilterThreads({
      threads: [pending as any, hot as any, unread as any],
      rawDispatchAuditEvents: [],
      deliveryStatusById: new Map(),
      deliveryStatusByEmail: new Map(),
      filter: 'todo',
    });
    expect(serverFiltered.map((t) => t.id)).toEqual(['g1']);
  });

  it('INBOX-18 & INBOX-17: 0-match buildingId/editionId returns empty list + hides editor with zero fallback', async () => {
    h.searchParamsStr = 'buildingId=bld-missing-999';
    const unrelated = makeThread({ id: 'c1', clientName: '무관한 고객', buildingId: 'bld-other' });

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[unrelated]} />);
    });

    expect(container.querySelector('[data-testid="inbox-outbound-channel-bar"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-filtered-empty-state"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="inbox-editor-empty-state"]')?.textContent).not.toContain('무관한 고객');

    act(() => root.unmount());
    container.remove();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    h.searchParamsStr = 'filter=newsletter&editionId=ed-2026-12&editionLabel=12월호';
    const subscriberNoRead = makeThread({
      id: 'sub_1',
      clientName: '미열람 구독자',
      buildingId: '',
      newsletterSubscribed: true,
      openCount: 3, // unrelated openCount must NOT trigger edition match
      events: [{ id: 'ev-other', eventType: 'open', sourceEventType: 'magazine_view', editionId: 'ed-other', description: '다른 호', timestamp: '1일 전' }],
    });
    const subscriberRead = makeThread({
      id: 'sub_2',
      clientName: '12월호 열람자',
      buildingId: '',
      newsletterSubscribed: true,
      events: [{ id: 'ev-ed', eventType: 'open', sourceEventType: 'magazine_view', editionId: 'ed-2026-12', description: '12월호 열람', timestamp: '방금' }],
    });

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[subscriberNoRead]} />);
    });
    expect(container.querySelector('[data-testid="inbox-edition-zero-readers-notice"]')?.textContent).toContain('이 호 열람 확인 0건');
    expect(container.querySelector('[data-testid="inbox-show-all-subscribers-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="inbox-outbound-channel-bar"]')).toBeNull();

    act(() => root.unmount());
    container.remove();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[subscriberNoRead, subscriberRead]} />);
    });
    expect(container.querySelector('[data-testid="inbox-thread-row-sub_2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="inbox-thread-row-sub_1"]')).toBeNull();
  });

  it('INBOX-09, INBOX-10, INBOX-11: preserves drafts across A->B->A switches and guards AI reply & call note async races', async () => {
    const threadA = makeThread({ id: 'tA', clientName: '에이대표', buildingTitle: 'A빌딩', clientEmail: 'a@test.kr' });
    const threadB = makeThread({ id: 'tB', clientName: '비대표', buildingTitle: 'B빌딩', clientEmail: 'b@test.kr' });

    let resolveAiA!: (v: Response) => void;
    let resolveNoteA!: (v: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/broker/inbox/ai-reply')) {
        return await new Promise<Response>((r) => {
          resolveAiA = r;
        });
      }
      if (url.includes('/api/broker/inbox/actions') && init?.method === 'POST') {
        const b = JSON.parse(String(init.body || '{}'));
        if (b.action === 'log_call') {
          return await new Promise<Response>((r) => {
            resolveNoteA = r;
          });
        }
      }
      return new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 });
    });

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[threadA, threadB]} />);
    });

    // Type drafts on A
    const briefInput = container.querySelector('#inbox-kakao-brief-input') as HTMLTextAreaElement;
    const noteInput = container.querySelector('#inbox-call-note-input') as HTMLInputElement;
    await act(async () => {
      setInputValue(briefInput, 'A 고객 작성 중 문구');
      setInputValue(noteInput, 'A 고객 통화 메모');
    });

    // Switch A -> B -> A and verify drafts preserved
    await act(async () => {
      (container.querySelector('[data-testid="inbox-thread-row-tB"]') as HTMLElement).click();
    });
    expect((container.querySelector('#inbox-call-note-input') as HTMLInputElement).value).toBe('');

    await act(async () => {
      (container.querySelector('[data-testid="inbox-thread-row-tA"]') as HTMLElement).click();
    });
    expect((container.querySelector('#inbox-kakao-brief-input') as HTMLTextAreaElement).value).toBe('A 고객 작성 중 문구');
    expect((container.querySelector('#inbox-call-note-input') as HTMLInputElement).value).toBe('A 고객 통화 메모');

    // Trigger AI reply on A, then broker edits brief before AI returns -> must show candidate banner, not overwrite
    const aiBtn = container.querySelector('[data-testid="inbox-ai-reply-btn"]') as HTMLButtonElement;
    await act(async () => {
      aiBtn.click();
    });
    await act(async () => {
      setInputValue(container.querySelector('#inbox-kakao-brief-input') as HTMLTextAreaElement, '중개사가 직접 수정한 본문');
    });
    await act(async () => {
      resolveAiA(
        new Response(
          JSON.stringify({ ok: true, result: { headline: 'AI 제목', brief: 'AI 추천 본문' } }),
          { status: 200 }
        )
      );
    });
    expect((container.querySelector('#inbox-kakao-brief-input') as HTMLTextAreaElement).value).toBe('중개사가 직접 수정한 본문');
    expect(container.querySelector('[data-testid="inbox-ai-candidate-banner"]')?.textContent).toContain('AI 추천 도착 · 비교 후 적용');

    // Trigger call note save on A, switch to B (type B note) before HTTP completes -> A updates, B input stays intact
    await act(async () => {
      (container.querySelector('[data-testid="save-call-note-btn"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="inbox-thread-row-tB"]') as HTMLElement).click();
    });
    await act(async () => {
      setInputValue(container.querySelector('#inbox-call-note-input') as HTMLInputElement, 'B 고객 입력 유지');
    });
    await act(async () => {
      resolveNoteA(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    expect((container.querySelector('#inbox-call-note-input') as HTMLInputElement).value).toBe('B 고객 입력 유지');
  });

  it('INBOX-06: keeps anonymous row and retries ONLY archive_thread when upsert succeeds but archive fails', async () => {
    const anonThread = makeThread({
      id: 'view_bld1_anon_fp1',
      clientName: '익명 열람객',
      clientPhone: '',
      clientEmail: '',
      buildingId: 'bld-1',
      buildingTitle: '강남 빌딩',
      openCount: 4,
    });

    const actionCalls: string[] = [];
    let failArchive = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/broker/inbox/actions') && init?.method === 'POST') {
        const b = JSON.parse(String(init.body || '{}'));
        actionCalls.push(b.action);
        if (b.action === 'upsert_client') {
          return new Response(JSON.stringify({ ok: true, clientId: 'custom_created_1' }), { status: 200 });
        }
        if (b.action === 'archive_thread') {
          return failArchive
            ? new Response(JSON.stringify({ ok: false, error: '임시 오류' }), { status: 500 })
            : new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
      }
      return new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 });
    });

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[anonThread]} />);
    });
    await act(async () => {
      (container.querySelector('[data-testid="inbox-filter-chip-anonymous"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="inbox-convert-anon-btn"]') as HTMLButtonElement).click();
    });

    const dialog = document.body.querySelector('[data-testid="inbox-new-client-dialog"]')!;
    await act(async () => {
      setInputValue(dialog.querySelector('#new-client-name') as HTMLInputElement, '김전환 대표');
      setInputValue(dialog.querySelector('#new-client-basis') as HTMLSelectElement, 'property_inquiry');
    });
    await act(async () => {
      (dialog.querySelector('[data-testid="submit-new-client-btn"]') as HTMLButtonElement).click();
    });

    // Original anonymous row stays with retry banner; upsert_client was called ONCE
    expect(container.querySelector('[data-testid="inbox-anon-archive-retry-banner"]')?.textContent).toContain(
      '고객 등록됨 · 원래 기록 정리 필요'
    );
    expect(actionCalls.filter((a) => a === 'upsert_client')).toHaveLength(1);

    // Retry archive only -> succeeds without re-calling upsert_client
    failArchive = false;
    await act(async () => {
      (container.querySelector('[data-testid="inbox-retry-archive-only-btn"]') as HTMLButtonElement).click();
    });
    expect(actionCalls.filter((a) => a === 'upsert_client')).toHaveLength(1);
    expect(actionCalls.filter((a) => a === 'archive_thread').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('[data-testid="inbox-thread-row-view_bld1_anon_fp1"]')).toBeNull();
  });

  it('INBOX-13..16 & INBOX-19 & INBOX-22: honest copy failure retry, email disable guard, call-note shortcut, and duplicate disambiguation', async () => {
    h.copyTextMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const dup1 = makeThread({
      id: 'c_dup_1',
      clientName: '박대표',
      clientCompany: '한강캐피탈',
      clientPhone: '010-1111-1234',
      clientEmail: '',
    });
    const dup2 = makeThread({
      id: 'c_dup_2',
      clientName: '박대표',
      clientCompany: '서초파트너스',
      clientPhone: '010-2222-5678',
      clientEmail: 'park2@seocho.kr',
    });

    expect(getInboxThreadDisambiguator(dup1, [dup1, dup2])).toContain('한강캐피탈');
    expect(formatDispatchStatusBadge('approved_issued').label).toBe('승인됨 · 전용 링크 발급 · 전달 미확인');
    expect(formatDispatchStatusBadge('simulated').label).toBe('시험 발송 · 실제 발송 0');
    expect(formatDispatchStatusBadge('copy_failed').label).toBe('문구 준비됨 · 복사 실패');
    expect(
      toDispatchHistoryEntry({
        id: 'ev-sim',
        event_type: 'inbox_email_sent',
        created_at: '2026-12-13T00:00:00Z',
        metadata: { simulated: true, asset_kind: 'im' },
      }).status
    ).toBe('simulated');

    const sentActions: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/broker/inbox/actions') && init?.method === 'POST') {
        const b = JSON.parse(String(init.body || '{}'));
        sentActions.push(b.action);
        return new Response(
          JSON.stringify({ ok: true, messageText: '안내 문구 테스트', shareUrl: '/im-lite/bld-yeoksam?token=t1' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 });
    });

    const previewEvents: Array<Record<string, unknown>> = [];
    window.addEventListener('workspace:open-preview', ((e: CustomEvent) => {
      previewEvents.push(e.detail);
    }) as EventListener);

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[dup1, dup2]} />);
    });

    // INBOX-16: email send button disabled when email empty, copy button active
    const sendEmailBtn = container.querySelector('[data-testid="inbox-send-email-btn"]') as HTMLButtonElement;
    const copyBtn = container.querySelector('[data-testid="inbox-copy-bundle-btn"]') as HTMLButtonElement;
    expect(sendEmailBtn.disabled).toBe(true);
    expect(copyBtn.disabled).toBe(false);

    // INBOX-19: shortcut dispatches workspace:open-preview
    await act(async () => {
      (container.querySelector('[data-testid="inbox-editor-call-note-shortcut"]') as HTMLButtonElement).click();
    });
    expect(previewEvents[0]).toEqual({ includeMobile: true, focusSelector: '#inbox-call-note-input' });

    // INBOX-14: copyText fails -> shows retry button, does NOT call confirm_copy_bundle
    await act(async () => {
      copyBtn.click();
    });
    expect(container.querySelector('[data-testid="inbox-retry-copy-bundle-btn"]')).not.toBeNull();
    expect(sentActions).toContain('prepare_copy_bundle');
    expect(sentActions).not.toContain('confirm_copy_bundle');

    // Retry succeeds -> calls confirm_copy_bundle
    await act(async () => {
      (container.querySelector('[data-testid="inbox-retry-copy-bundle-btn"]') as HTMLButtonElement).click();
    });
    expect(sentActions).toContain('confirm_copy_bundle');
  });

  it('INBOX-08 & INBOX-20 & D07 & D08: explicit confirmed callback only, 1-visit dwell aggregation, gate deduplication, and budget/parking hold reasons', async () => {
    // 1) Plain memo without callbackAt creates NO scheduled callback; confirmed callback does
    expect(isCallbackDueTodayOrPast(makeThread({ nextCallback: undefined }))).toBe(false);
    expect(
      isCallbackDueTodayOrPast(
        makeThread({
          nextCallback: {
            at: new Date().toISOString(),
            action: 'call',
            confirmed: true,
            status: 'scheduled',
          },
        })
      )
    ).toBe(true);

    // 2) D07 view route tags event_phase: enter vs dwell; enter + dwell counts as 1 open
    const demoBldId = '5c0ca5e0-0001-4000-8000-000000000001';
    h.db.building_ssot_lite = [
      { id: demoBldId, owner_id: '22222222-2222-4222-8222-222222222222', status: 'published' },
    ];
    const demoReq1 = new NextRequest(`http://localhost/api/public/im-lite/${demoBldId}/view`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ section_viewed: '02_summary' }),
    });
    await viewPost(demoReq1, { params: Promise.resolve({ buildingId: demoBldId }) });
    const demoReq2 = new NextRequest(`http://localhost/api/public/im-lite/${demoBldId}/view`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dwell_seconds: 0 }),
    });
    await viewPost(demoReq2, { params: Promise.resolve({ buildingId: demoBldId }) });

    expect(h.db.activity_events.map((e) => e.metadata?.event_phase)).toEqual(['enter', 'dwell']);
    const agg = aggregateThreadViews(
      h.db.activity_events.map((e) => ({
        id: e.id,
        event_type: e.event_type,
        building_id: demoBldId,
        recipientId: 'rec-1',
        dwellSeconds: e.metadata?.dwell_seconds ?? 0,
        eventPhase: e.metadata?.event_phase,
        created_at: e.created_at,
      })),
      'rec-1',
      demoBldId,
      false
    );
    expect(agg.openCount).toBe(1);

    const anonThreads: any[] = [];
    appendViewerThreads({
      threads: anonThreads,
      seenThreadIds: new Set(),
      viewItems: h.db.activity_events.map((e) => ({
        id: e.id,
        event_type: e.event_type,
        building_id: demoBldId,
        viewerName: '익명 열람객',
        visitorFp: 'fp1',
        dwellSeconds: e.metadata?.dwell_seconds ?? 0,
        eventPhase: e.metadata?.event_phase,
        created_at: e.created_at,
      })),
      callNotesByThreadId: new Map(),
      revokedByThreadId: new Map(),
      decisionByThreadId: new Map(),
      issuedTokenByThreadId: new Map(),
      newsletterStateByKey: new Map(),
      shareLinks: [],
      inboxState: { revokedBuildings: {}, correctionNotices: {}, callNotes: {} },
      allOwnedBuildingIds: [demoBldId],
      deletedBuildingSet: new Set(),
      buildingTitleById: new Map([[demoBldId, '데모 빌딩']]),
      isThreadArchived: () => false,
    });
    expect(anonThreads[0].openCount).toBe(1);
    expect(anonThreads[0].status).toBe('active');
    expect(anonThreads[0].cleanMessage).toBe('');

    // 3) D07 repeated gate submit deduplication
    h.db.building_ssot_lite.push({
      id: '11111111-1111-4111-8111-111111111111',
      owner_id: '22222222-2222-4222-8222-222222222222',
      status: 'published',
    });
    const gatePayload = {
      dealId: '11111111-1111-4111-8111-111111111111',
      formData: {
        name: '중복확인',
        phone: '010-9999-8888',
        entityType: '법인',
        purpose: '실사용(사옥)',
        budgetBand: '100~200억',
        financing: '전액 자기자본',
        consent: true,
      },
    };
    const g1 = await gateSubmitPost(
      new NextRequest('http://localhost/api/public/gate/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(gatePayload),
      })
    );
    const g2 = await gateSubmitPost(
      new NextRequest('http://localhost/api/public/gate/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(gatePayload),
      })
    );
    const j1 = await g1.json();
    const j2 = await g2.json();
    expect(j1.gateRequestId).toBeTruthy();
    expect(j2.gateRequestId).toBe(j1.gateRequestId);
    expect(h.db.gate_requests).toHaveLength(1);

    // 4) D08 explainable-matcher: confirmed ceiling vs flex + distinct parking hold reason
    const flexRes = matchBuyerWithDeal(
      { maxBudgetKrw: 10_000_000_000, targetRegions: ['강남구'], requiresParking: true, minParkingSpaces: 5 },
      { dealId: 'd-flex', askingPriceKrw: 10_400_000_000, regionName: '강남구 역삼동', archetype: 'STABLE_INCOME', parkingSpaces: 2 }
    );
    expect(flexRes.outputLabel).toBe(MATCH_AUDIENCE_LABEL);
    expect(flexRes.withinConfirmedBudget).toBe(false);
    expect(flexRes.budgetFlexApplied).toBe(true);
    expect(flexRes.holdReasons.some((r) => r.code === 'budget')).toBe(true);
    expect(flexRes.holdReasons.some((r) => r.code === 'parking')).toBe(true);
    expect(flexRes.isHardFilterPassed).toBe(false);
  });
});
