import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('CRE-03 Invariant-Build Regression Suite: Inquiry Deduplication & Per-Recipient Approval/Revocation Isolation', () => {
  beforeEach(() => {
    vi.resetModules();
    (globalThis as any).__CRE_SHARE_LINK_TOKEN_STORE__ = undefined;
  });

  it('[CRE-03-F01] deduplicates rapid duplicate inquiry submissions from Buyer A while assigning a distinct inquiry_id to Buyer B', async () => {
    const buildingId = '11111111-2222-4333-8444-555555555503';
    const brokerId = '22222222-3333-4444-8555-666666666603';
    const inquiryRows: Array<Record<string, any>> = [];
    const activityEvents: Array<Record<string, any>> = [];

    vi.doMock('@/lib/notifications/in-app', () => ({
      createNotification: vi.fn(async () => true),
    }));
    vi.doMock('@/lib/inbox/upsert-broker-client', () => ({
      upsertBrokerClientFromInbound: vi.fn(async () => null),
    }));
    vi.doMock('@/lib/workspace/workspace-repository', () => ({
      getPublicWorkspaceProjection: vi.fn(async () => ({
        found: true,
        revoked: false,
        deleted: false,
        ownerId: brokerId,
        projection: { buildingId, title: '[합성시험-CRE03] 당산동 신규문의 격리검증 빌딩' },
      })),
    }));
    vi.doMock('@/lib/supabase/service', () => ({
      createServiceClient: () => ({
        from: (table: string) => {
          const filters: Array<[string, any]> = [];
          let inFilter: { col: string; vals: any[] } | null = null;
          let pendingInsert: any = null;
          let pendingUpdate: any = null;
          const matchRows = (rows: Array<Record<string, any>>) =>
            rows.filter((r) => {
              const eqOk = filters.every(([c, v]) => r[c] === v);
              const inOk = !inFilter || inFilter.vals.includes(r[inFilter.col]);
              return eqOk && inOk;
            });

          const chain: Record<string, any> = {
            select: () => chain,
            eq: (col: string, val: any) => {
              filters.push([col, val]);
              return chain;
            },
            in: (col: string, vals: any[]) => {
              inFilter = { col, vals };
              return chain;
            },
            or: () => chain,
            order: () => chain,
            limit: () => chain,
            insert: (payload: any) => {
              pendingInsert = Array.isArray(payload) ? payload[0] : payload;
              if (table === 'activity_events') {
                activityEvents.push({
                  id: `ev-${activityEvents.length + 1}`,
                  ...pendingInsert,
                  created_at: new Date().toISOString(),
                });
                return Promise.resolve({ data: pendingInsert, error: null });
              }
              return chain;
            },
            update: (payload: any) => {
              pendingUpdate = payload;
              return chain;
            },
            single: async () => {
              if (table === 'im_inquiry_requests' && pendingInsert) {
                const newRow = {
                  id: `00000000-0000-4000-8000-${String(inquiryRows.length + 1).padStart(12, '0')}`,
                  status: 'pending',
                  ...pendingInsert,
                  created_at: new Date().toISOString(),
                };
                inquiryRows.push(newRow);
                return { data: { id: newRow.id }, error: null };
              }
              return { data: null, error: null };
            },
            maybeSingle: async () => {
              if (table === 'building_ssot_lite') {
                return {
                  data: {
                    id: buildingId,
                    owner_id: brokerId,
                    status: 'active',
                    area_signal: '영등포구 당산동1가',
                    asset_type: '업무시설',
                    raw_address: '서울특별시 영등포구 당산동1가 72-1',
                  },
                  error: null,
                };
              }
              if (table === 'im_inquiry_requests') {
                const matched = matchRows(inquiryRows);
                return { data: matched[0] ?? null, error: null };
              }
              return { data: null, error: null };
            },
            then: (resolve: any) => {
              if (pendingUpdate && table === 'im_inquiry_requests') {
                for (const row of matchRows(inquiryRows)) {
                  Object.assign(row, pendingUpdate);
                }
                return resolve({ data: matchRows(inquiryRows), error: null });
              }
              if (table === 'im_inquiry_requests') {
                return resolve({ data: matchRows(inquiryRows), error: null });
              }
              if (table === 'activity_events') {
                return resolve({ data: activityEvents, error: null });
              }
              return resolve({ data: [], error: null });
            },
          };
          return chain;
        },
      }),
    }));

    const { POST } = await import('@/app/api/public/im-inquiry/route');

    // Buyer A submits inquiry #1
    const resA1 = await POST(
      new NextRequest('http://localhost:3000/api/public/im-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          building_id: buildingId,
          requester_name: '테스트문의자_갑',
          requester_phone: '010-0000-9101',
          requester_email: 'buyer-a@example.invalid',
          company: '가람홀딩스(시험용)',
          message: '상세 IM 자료 요청드립니다.',
          privacy_agreed: true,
        }),
      })
    );
    expect(resA1.status).toBe(200);
    const jsonA1 = await resA1.json();

    // Buyer A rapid double-submit (formatted without hyphens) -> must be deduplicated!
    const resA2 = await POST(
      new NextRequest('http://localhost:3000/api/public/im-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          building_id: buildingId,
          requester_name: '테스트문의자_갑',
          requester_phone: '01000009101',
          requester_email: 'buyer-a@example.invalid',
          company: '가람홀딩스(시험용)',
          message: '상세 IM 자료 요청드립니다. (재클릭)',
          privacy_agreed: true,
        }),
      })
    );
    expect(resA2.status).toBe(200);
    const jsonA2 = await resA2.json();
    expect(jsonA2.inquiry_id).toBe(jsonA1.inquiry_id);
    expect(inquiryRows).toHaveLength(1);
    expect(activityEvents.filter((e) => e.event_type === 'gate_request_created')).toHaveLength(1);

    // Buyer B submits inquiry -> must get a DISTINCT inquiry_id!
    const resB = await POST(
      new NextRequest('http://localhost:3000/api/public/im-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          building_id: buildingId,
          requester_name: '테스트문의자_을',
          requester_phone: '010-0000-9102',
          requester_email: 'buyer-b@example.invalid',
          company: '누리인베스트(시험용)',
          message: '검토용 IM 요청합니다.',
          privacy_agreed: true,
        }),
      })
    );
    expect(resB.status).toBe(200);
    const jsonB = await resB.json();
    expect(jsonB.inquiry_id).not.toBe(jsonA1.inquiry_id);
    expect(inquiryRows).toHaveLength(2);
    expect(activityEvents.filter((e) => e.event_type === 'gate_request_created')).toHaveLength(2);

    vi.doUnmock('@/lib/supabase/service');
    vi.doUnmock('@/lib/workspace/workspace-repository');
    vi.doUnmock('@/lib/inbox/upsert-broker-client');
    vi.doUnmock('@/lib/notifications/in-app');
  });

  it('[CRE-03-F03] revoking ONLY Buyer A via handleLinkRevokeAction leaves Buyer B valid share link open while blocking Buyer A and expired tokens', async () => {
    const buildingId = '11111111-2222-4333-8444-555555555503';
    const brokerId = '22222222-3333-4444-8555-666666666603';
    const shareLinks: Array<Record<string, any>> = [];
    const activityEvents: Array<Record<string, any>> = [];

    vi.doMock('@/lib/supabase/service', () => ({
      createServiceClient: () => ({
        from: (table: string) => {
          const filters: Array<[string, any]> = [];
          let inFilter: { col: string; vals: any[] } | null = null;
          let pendingUpdate: any = null;
          const matchRows = (rows: Array<Record<string, any>>) =>
            rows.filter((r) => {
              const eqOk = filters.every(([c, v]) => r[c] === v);
              const inOk = !inFilter || inFilter.vals.includes(r[inFilter.col]);
              return eqOk && inOk;
            });

          const chain: Record<string, any> = {
            select: () => chain,
            eq: (col: string, val: any) => {
              filters.push([col, val]);
              return chain;
            },
            in: (col: string, vals: any[]) => {
              inFilter = { col, vals };
              return chain;
            },
            is: () => chain,
            or: () => chain,
            order: () => chain,
            limit: () => chain,
            insert: async (payload: any) => {
              const row = Array.isArray(payload) ? payload[0] : payload;
              if (table === 'im_share_links') shareLinks.push({ ...row });
              if (table === 'activity_events') {
                activityEvents.unshift({
                  ...row,
                  created_at: new Date().toISOString(),
                });
              }
              return { data: row, error: null };
            },
            upsert: async (payload: any) => {
              const row = Array.isArray(payload) ? payload[0] : payload;
              if (table === 'im_share_links') {
                const idx = shareLinks.findIndex((s) => s.token === row.token);
                if (idx >= 0) shareLinks[idx] = { ...shareLinks[idx], ...row };
                else shareLinks.push({ ...row });
              }
              return { data: row, error: null };
            },
            update: (payload: any) => {
              pendingUpdate = payload;
              if (table === 'im_share_links') {
                // Defer until filters are collected in then/maybeSingle
              }
              return chain;
            },
            maybeSingle: async () => {
              if (table === 'building_ssot_lite') {
                return { data: { id: buildingId, owner_id: brokerId }, error: null };
              }
              if (table === 'im_share_links') {
                const matched = matchRows(shareLinks);
                return { data: matched[0] ?? null, error: null };
              }
              return { data: null, error: null };
            },
            then: (resolve: any) => {
              if (pendingUpdate && table === 'im_share_links') {
                for (const row of matchRows(shareLinks)) {
                  Object.assign(row, pendingUpdate);
                }
                pendingUpdate = null;
                return resolve({ data: matchRows(shareLinks), error: null });
              }
              if (table === 'activity_events') {
                return resolve({ data: matchRows(activityEvents), error: null });
              }
              if (table === 'im_share_links') {
                return resolve({ data: matchRows(shareLinks), error: null });
              }
              return resolve({ data: [], error: null });
            },
          };
          return chain;
        },
      }),
    }));

    const {
      issueShareLinkToken,
      verifyShareLinkToken,
      isBuildingShareLinkRevoked,
    } = await import('@/lib/security/share-link-tokens');
    const { handleLinkRevokeAction } = await import('@/lib/inbox/inbox-actions-governance');

    // Approve both Buyer A and Buyer B with distinct recipient tokens
    const issuedA = await issueShareLinkToken({
      buildingId,
      brokerId,
      recipientId: 'srv-00000000-0000-4000-8000-000000000001',
      ttlDays: 7,
    });
    const issuedB = await issueShareLinkToken({
      buildingId,
      brokerId,
      recipientId: 'srv-00000000-0000-4000-8000-000000000002',
      ttlDays: 7,
    });
    expect(issuedA.token).not.toBe(issuedB.token);
    expect((await verifyShareLinkToken({ token: issuedA.token, buildingId })).valid).toBe(true);
    expect((await verifyShareLinkToken({ token: issuedB.token, buildingId })).valid).toBe(true);

    // Revoke ONLY Buyer A via handleLinkRevokeAction (default per-recipient lock when shareToken is provided!)
    const revokeRes = await handleLinkRevokeAction({
      action: 'revoke_link',
      userId: brokerId,
      isAdmin: false,
      threadId: 'srv-00000000-0000-4000-8000-000000000001',
      shareToken: issuedA.token,
      buildingId,
      body: {
        action: 'revoke_link',
        threadId: 'srv-00000000-0000-4000-8000-000000000001',
        shareToken: issuedA.token,
        buildingId,
      },
    });
    expect(revokeRes.status).toBe(200);

    // Buyer A MUST be blocked ('revoked'), while Buyer B MUST remain valid and building MUST NOT be globally locked!
    const checkA = await verifyShareLinkToken({ token: issuedA.token, buildingId });
    expect(checkA.valid).toBe(false);
    expect(checkA.reason).toBe('revoked');

    const checkB = await verifyShareLinkToken({ token: issuedB.token, buildingId });
    expect(checkB.valid).toBe(true);
    expect(isBuildingShareLinkRevoked(buildingId)).toBe(false);

    // Also verify expired token is strictly rejected
    const expiredIssued = await issueShareLinkToken({
      buildingId,
      brokerId,
      recipientId: 'srv-expired-buyer',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const checkExp = await verifyShareLinkToken({ token: expiredIssued.token, buildingId });
    expect(checkExp.valid).toBe(false);
    expect(checkExp.reason).toBe('expired');

    vi.doUnmock('@/lib/supabase/service');
  });
});
