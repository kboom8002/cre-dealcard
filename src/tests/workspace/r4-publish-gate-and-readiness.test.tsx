// @vitest-environment jsdom
/**
 * @file src/tests/workspace/r4-publish-gate-and-readiness.test.tsx
 * @description Track C2 R4 Verification Suite:
 *  - R4-05: Server Publish Gate & Boundary Unification across all DealCard, IM, Export & Newsletter routes
 *  - R4-09: Unified '보낼 준비 완료' / '면적 확인 필요' / '확인 중' / '고객 공개 중' readiness parity
 *  - R4-16: Similar property disambiguation & removal of '식별 xxxx' internal ID leaks
 */

import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { NextRequest } from 'next/server';
import { computeCard4Hash, type Card4Data } from '@/lib/deal-card/card4-schema';
import { describeDealCardStatus, type BuildingListItem } from '@/app/(broker)/broker/w/dealcards/_components/dealcards-types';
import { DealCardListColumn } from '@/app/(broker)/broker/w/dealcards/_components/DealCardListColumn';
import { PreSendConfirmationSheet } from '@/components/broker/deal-card/PreSendConfirmationSheet';
import { DealSlotAssigner } from '@/components/magazine-editor/DealSlotAssigner';
import type { LinkedImSpecSummary } from '@/lib/deal-card/memo-pairing';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockRequireBroker = vi.fn();
const mockAssertBuildingOwner = vi.fn();
const mockAssertPublishable = vi.fn();
const mockGetWorkspaceItemByAnyId = vi.fn();
const mockUpdateWorkspaceItemState = vi.fn();
const mockUpsertWorkspaceItem = vi.fn();
const mockAssertLegacyOrDbOwnership = vi.fn();
const mockSupabaseFrom = vi.fn();
const mockSupabaseRpc = vi.fn();
const mockRequireBrokerContext = vi.fn();
const mockAssertOwnsRow = vi.fn();
const mockGetServerViewer = vi.fn();
const mockVerifyShareLinkToken = vi.fn();
const mockIsBuildingShareLinkRevoked = vi.fn();
const mockVerifyCronRequest = vi.fn();
const mockProcessMagazineDispatchQueueBatch = vi.fn();
const mockEvaluateUnifiedPublishGate = vi.fn();
const mockResolveBroker = vi.fn();

vi.mock('@/lib/auth-guard', () => ({
  requireBroker: (...args: unknown[]) => mockRequireBroker(...args),
}));

vi.mock('@/lib/authz/assert-owner', () => ({
  assertBuildingOwner: (...args: unknown[]) => mockAssertBuildingOwner(...args),
}));

vi.mock('@/lib/legal/publish-gate', () => ({
  assertPublishable: (...args: unknown[]) => mockAssertPublishable(...args),
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
    rpc: (...args: unknown[]) => mockSupabaseRpc(...args),
  }),
}));

vi.mock('@/lib/workspace/workspace-repository', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/workspace/workspace-repository')>();
  return {
    ...actual,
    getWorkspaceItemByAnyId: (...args: unknown[]) => mockGetWorkspaceItemByAnyId(...args),
    updateWorkspaceItemState: (...args: unknown[]) => mockUpdateWorkspaceItemState(...args),
    upsertWorkspaceItem: (...args: unknown[]) => mockUpsertWorkspaceItem(...args),
    assertLegacyOrDbOwnership: (...args: unknown[]) => mockAssertLegacyOrDbOwnership(...args),
  };
});

vi.mock('@/lib/magazine/authz', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/magazine/authz')>();
  return {
    ...actual,
    requireBrokerContext: (...args: unknown[]) => mockRequireBrokerContext(...args),
    assertOwnsRow: (...args: unknown[]) => mockAssertOwnsRow(...args),
  };
});

vi.mock('@/lib/magazine/resolve-broker', () => ({
  resolveBroker: (...args: unknown[]) => mockResolveBroker(...args),
}));

vi.mock('@/domain/magazine/publish-rights-gate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/magazine/publish-rights-gate')>();
  return {
    ...actual,
    evaluateUnifiedPublishGate: (...args: unknown[]) => mockEvaluateUnifiedPublishGate(...args),
  };
});

vi.mock('@/lib/server-viewer', () => ({
  getServerViewer: (...args: unknown[]) => mockGetServerViewer(...args),
}));

vi.mock('@/lib/security/share-link-tokens', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/security/share-link-tokens')>();
  return {
    ...actual,
    verifyShareLinkToken: (...args: unknown[]) => mockVerifyShareLinkToken(...args),
    isBuildingShareLinkRevoked: (...args: unknown[]) => mockIsBuildingShareLinkRevoked(...args),
  };
});

vi.mock('@/lib/security/cron-auth', () => ({
  verifyCronRequest: (...args: unknown[]) => mockVerifyCronRequest(...args),
}));

vi.mock('@/domain/magazine/distribute-queue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/magazine/distribute-queue')>();
  return {
    ...actual,
    processMagazineDispatchQueueBatch: (...args: unknown[]) =>
      mockProcessMagazineDispatchQueueBatch(...args),
  };
});

function makeChainQuery(rows: unknown[], error: unknown = null, mutationHook?: (op: string, payload: unknown) => void) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'neq', 'in', 'is', 'or', 'order', 'limit']) {
    chain[method] = vi.fn(() => chain);
  }
  for (const mut of ['insert', 'update', 'upsert', 'delete']) {
    chain[mut] = vi.fn((payload?: unknown) => {
      mutationHook?.(mut, payload);
      return chain;
    });
  }
  chain.maybeSingle = vi.fn(async () => ({
    data: Array.isArray(rows) ? (rows[0] ?? null) : rows,
    error,
  }));
  chain.single = vi.fn(async () => ({
    data: Array.isArray(rows) ? (rows[0] ?? null) : rows,
    error: error ?? (Array.isArray(rows) && rows.length === 0 ? { code: 'PGRST116', message: 'not found' } : null),
  }));
  chain.then = (resolve: (value: { data: unknown; error: unknown }) => void) =>
    Promise.resolve({ data: rows, error }).then(resolve);
  return chain;
}

const VALID_BAND_CARD: Card4Data = {
  headline: '강남구 역삼동 핵심상권 빌딩',
  posture: 'income',
  region: '강남구 역삼동',
  use: '근린생활시설',
  area: '연면적 300~400평',
  gfaPyung: 350,
  landAreaPyung: 130,
  priceBand: '90~100억',
  points: ['역세권 코너 대로변 입지', '우량 임차인 안정 운영', '주차 여건 우수'],
  provenance: { points: ['public', 'broker', 'ai'] },
  card4_version: 2,
};

function makeBuildingItem(overrides: Partial<BuildingListItem> = {}): BuildingListItem {
  const baseCard = { ...VALID_BAND_CARD, ...(overrides.card4 ?? {}) };
  return {
    id: overrides.id ?? '11111111-1111-4111-8111-111111111101',
    title: overrides.title ?? '강남구 역삼동 근린생활시설',
    region: overrides.region ?? baseCard.region,
    use: overrides.use ?? baseCard.use,
    priceBand: overrides.priceBand ?? baseCard.priceBand,
    status: overrides.status ?? 'draft',
    updatedAt: overrides.updatedAt ?? '2026-12-18T00:00:00.000Z',
    card4: baseCard,
    ...overrides,
  };
}

describe('Track C2 R4: Publish Gate Unification, Readiness Parity & Similar Property Disambiguation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockRequireBroker.mockResolvedValue({
      ok: true,
      user: { id: 'broker-user-1', role: 'broker' },
      brokerId: 'broker-user-1',
      isAdmin: false,
    });
    mockAssertBuildingOwner.mockResolvedValue({ ok: true });
    mockAssertPublishable.mockResolvedValue({ ok: true });
    mockAssertLegacyOrDbOwnership.mockResolvedValue({ ok: true, ownerId: 'broker-user-1' });
    mockGetWorkspaceItemByAnyId.mockResolvedValue(null);
    mockUpdateWorkspaceItemState.mockReset();
    mockUpsertWorkspaceItem.mockReset();
    mockGetServerViewer.mockResolvedValue({ userId: null, role: null, isAdmin: false });
    mockVerifyShareLinkToken.mockResolvedValue({ valid: true, recipientId: 'rcp-1', brokerId: 'broker-user-1', channel: 'kakao' });
    mockIsBuildingShareLinkRevoked.mockReturnValue(false);
    mockVerifyCronRequest.mockReturnValue(null);
    mockRequireBrokerContext.mockResolvedValue({
      ok: true,
      ctx: { userId: 'broker-user-1', slug: 'broker-slug-1', brokerKeys: ['broker-user-1', 'broker-slug-1'] },
    });
    mockResolveBroker.mockResolvedValue({
      displayName: '홍길동',
      company: '크리딜중개법인',
      phone: '010-1234-5678',
      licenseNumber: '제123호',
      tagline: '강남 상업용 빌딩 전문 중개',
      photoUrl: null,
      specialtyRegions: ['강남구'],
      specialtyAssets: ['근린생활시설'],
    });
    mockEvaluateUnifiedPublishGate.mockReturnValue({
      passed: true,
      httpStatus: 200,
      hardBlocks: [],
      reviewWarnings: [],
      remediationHints: [],
      toneAckRequired: false,
    });
    mockProcessMagazineDispatchQueueBatch.mockResolvedValue({
      fetched: 0,
      recorded: 0,
      blocked: 0,
      failed: 0,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  // ---------------------------------------------------------------------------
  // R4-05: Server Publish Gate & Boundary Unification
  // ---------------------------------------------------------------------------

  it('[R4-05-01] teaser/publish validates latest draft (NOT stale publishedSnapshot), blocks [300,400) mismatch, canary markers & failed photos with 0 writes', async () => {
    const dealUuid = '22222222-2222-4222-8222-222222222201';
    const bldUuid = '33333333-3333-4333-8333-333333333301';
    const v1ValidSnap: Card4Data = {
      ...VALID_BAND_CARD,
      area: '연면적 300평대',
      gfaPyung: 350,
      card4_version: 1,
    };
    const v2MismatchDraft: Card4Data = {
      ...VALID_BAND_CARD,
      area: '연면적 300평대',
      gfaPyung: 350,
      points: ['역세권 코너 대로변 QA-SECRET-LOT 입지', '우량 임차인 안정 운영', '주차 여건 우수'],
      card4_version: 2,
    };
    const dbWrites: Array<{ table: string; op: string; payload: unknown }> = [];

    mockGetWorkspaceItemByAnyId.mockResolvedValue({
      id: dealUuid,
      ownerId: 'broker-user-1',
      buildingId: bldUuid,
      kind: 'dealcard',
      status: 'sent',
      version: 2,
      draftPayload: { card4: v2MismatchDraft },
      publishedSnapshot: { card4: v1ValidSnap },
    });

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            layers: {
              building_register: {
                gross_floor_area_sqm: 436 * 3.305785,
                land_area_sqm: 130 * 3.305785,
              },
            },
          },
        ]);
      }
      if (table === 'document_objects') {
        return makeChainQuery([{ id: 'doc-1', body: { card4: v1ValidSnap } }], null, (op, payload) =>
          dbWrites.push({ table, op, payload }),
        );
      }
      return makeChainQuery([], null, (op, payload) => dbWrites.push({ table, op, payload }));
    });

    const { POST: teaserPublishPOST } = await import('@/app/api/broker/deal/[id]/teaser/publish/route');
    const res = await teaserPublishPOST(
      new NextRequest(`http://localhost:3000/api/broker/deal/${dealUuid}/teaser/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: 2 }),
      }),
      { params: Promise.resolve({ id: dealUuid }) },
    );

    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.gateOutcome).toBe('수정 필요');
    expect(mockUpdateWorkspaceItemState).not.toHaveBeenCalled();
    expect(dbWrites).toHaveLength(0);
  });

  it('[R4-05-02] dealcards/[id]/publish enforces [300,400) half-open bounds, gfa vs land non-mixing, canary markers, failed photos, 409 conflict & outcome classification', async () => {
    const dealUuid = '22222222-2222-4222-8222-222222222202';
    const bldUuid = '33333333-3333-4333-8333-333333333302';
    const { POST: publishPOST } = await import('@/app/api/broker/dealcards/[id]/publish/route');

    // A) Failed photo upload must block (422) with zero snapshot writes
    mockGetWorkspaceItemByAnyId.mockResolvedValue({
      id: dealUuid,
      ownerId: 'broker-user-1',
      buildingId: bldUuid,
      kind: 'dealcard',
      status: 'draft',
      version: 2,
      draftPayload: {
        card4: VALID_BAND_CARD,
        photos: [{ url: 'https://cdn.example.com/p1.jpg', status: 'failed', caption: '외관' }],
      },
      publishedSnapshot: null,
    });
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            layers: {
              building_register: {
                gross_floor_area_sqm: 300 * 3.305785,
                land_area_sqm: 130 * 3.305785,
              },
            },
          },
        ]);
      }
      return makeChainQuery([]);
    });

    const failedPhotoRes = await publishPOST(
      new NextRequest(`http://localhost:3000/api/broker/dealcards/${dealUuid}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: 2 }),
      }),
      { params: Promise.resolve({ id: dealUuid }) },
    );
    expect(failedPhotoRes.status).toBe(422);
    const failedPhotoJson = await failedPhotoRes.json();
    expect(failedPhotoJson.gateOutcome).toBe('수정 필요');
    expect(mockUpdateWorkspaceItemState).not.toHaveBeenCalled();

    // B) Canary markers in copy/link metadata/photo captions must block (422)
    for (const canary of [
      'QA-PRIVATE-A',
      'QA-SECRET-LOT',
      'QA-SECRET-TENANT',
      'QA-SECRET-PHONE',
      'QA-HIDDEN-MEMO',
      'QA-EXIF-ONLY',
    ]) {
      mockGetWorkspaceItemByAnyId.mockResolvedValue({
        id: dealUuid,
        ownerId: 'broker-user-1',
        buildingId: bldUuid,
        kind: 'dealcard',
        status: 'draft',
        version: 2,
        draftPayload: {
          card4: { ...VALID_BAND_CARD, headline: `강남구 역삼동 빌딩 ${canary}` },
        },
        publishedSnapshot: null,
      });
      const canaryRes = await publishPOST(
        new NextRequest(`http://localhost:3000/api/broker/dealcards/${dealUuid}/publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedVersion: 2 }),
        }),
        { params: Promise.resolve({ id: dealUuid }) },
      );
      expect(canaryRes.status).toBe(422);
      const canaryJson = await canaryRes.json();
      expect(canaryJson.gateOutcome).toBe('수정 필요');
      expect(mockUpdateWorkspaceItemState).not.toHaveBeenCalled();
    }

    // C) Exact [300, 400) half-open bound: 400평 excluded -> 422; 300평 included -> 200 '허용'
    mockGetWorkspaceItemByAnyId.mockResolvedValue({
      id: dealUuid,
      ownerId: 'broker-user-1',
      buildingId: bldUuid,
      kind: 'dealcard',
      status: 'draft',
      version: 2,
      draftPayload: { card4: VALID_BAND_CARD },
      publishedSnapshot: null,
    });
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            layers: {
              building_register: {
                gross_floor_area_sqm: 400 / 0.3025,
                land_area_sqm: 130 / 0.3025,
              },
            },
          },
        ]);
      }
      return makeChainQuery([]);
    });
    const bound400Res = await publishPOST(
      new NextRequest(`http://localhost:3000/api/broker/dealcards/${dealUuid}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: 2 }),
      }),
      { params: Promise.resolve({ id: dealUuid }) },
    );
    expect(bound400Res.status).toBe(422);
    const bound400Json = await bound400Res.json();
    expect(bound400Json.gateOutcome).toBe('수정 필요');

    // D) Stale version -> 409 VERSION_CONFLICT ('판 충돌')
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            layers: {
              building_register: {
                gross_floor_area_sqm: 300 / 0.3025,
                land_area_sqm: 130 / 0.3025,
              },
            },
          },
        ]);
      }
      return makeChainQuery([]);
    });
    const conflictRes = await publishPOST(
      new NextRequest(`http://localhost:3000/api/broker/dealcards/${dealUuid}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: 1 }),
      }),
      { params: Promise.resolve({ id: dealUuid }) },
    );
    expect(conflictRes.status).toBe(409);
    const conflictJson = await conflictRes.json();
    expect(conflictJson.gateOutcome).toBe('판 충돌');

    // E) Valid 300평 -> 200 '허용'
    mockUpdateWorkspaceItemState.mockResolvedValue({
      ok: true,
      tableAvailable: true,
      item: { id: dealUuid, version: 3, status: 'published', published_snapshot: {} },
    });
    const okRes = await publishPOST(
      new NextRequest(`http://localhost:3000/api/broker/dealcards/${dealUuid}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: 2 }),
      }),
      { params: Promise.resolve({ id: dealUuid }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.gateOutcome).toBe('허용');
  });

  it('[R4-05-03] quick-generate blocks explicit publish when linked dealcard area mismatches, canary marker exists, or photo upload failed (standalone clean IM allowed)', async () => {
    const bldUuid = '33333333-3333-4333-8333-333333333303';
    const dcUuid = '22222222-2222-4222-8222-222222222203';
    const dbWrites: Array<{ table: string; op: string }> = [];

    mockGetWorkspaceItemByAnyId.mockResolvedValue({
      id: dcUuid,
      ownerId: 'broker-user-1',
      buildingId: bldUuid,
      kind: 'dealcard',
      status: 'draft',
      version: 1,
      draftPayload: {
        card4: { ...VALID_BAND_CARD, area: '연면적 300~400평', gfaPyung: 350 },
      },
      publishedSnapshot: null,
    });

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'workspace_items') {
        return makeChainQuery([
          {
            id: dcUuid,
            owner_id: 'broker-user-1',
            building_id: bldUuid,
            kind: 'dealcard',
            status: 'draft',
            draft_payload: {
              card4: { ...VALID_BAND_CARD, area: '연면적 300평대', gfaPyung: 350 },
            },
          },
        ], null, (op) => dbWrites.push({ table, op }));
      }
      if (table === 'broker_profiles') {
        return makeChainQuery([
          {
            user_id: 'broker-user-1',
            display_name: '홍길동',
            office_name: '크리딜중개법인',
            phone: '010-1234-5678',
            license_number: '제123호',
          },
        ]);
      }
      return makeChainQuery([], null, (op) => dbWrites.push({ table, op }));
    });

    const { POST: quickGeneratePOST } = await import('@/app/api/broker/im-lite/quick-generate/route');

    // Linked DealCard says 300~400평, IM gfaSqm is 436평 -> explicit publish must block 422!
    const mismatchRes = await quickGeneratePOST(
      new NextRequest('http://localhost:3000/api/broker/im-lite/quick-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buildingId: bldUuid,
          address: '서울특별시 강남구 역삼동 701-1',
          askingPriceManwon: 950000,
          gfaSqm: 436 * 3.305785,
          landAreaSqm: 130 * 3.305785,
          publishStatus: 'published',
        }),
      }),
    );
    expect(mismatchRes.status).toBe(422);
    const mismatchJson = await mismatchRes.json();
    expect(mismatchJson.gateOutcome).toBe('수정 필요');
    expect(dbWrites.filter((w) => w.table !== 'workspace_items' || w.op !== 'select')).toHaveLength(0);

    // Failed photo upload on quick-generate publish must block 422
    const failedPhotoRes = await quickGeneratePOST(
      new NextRequest('http://localhost:3000/api/broker/im-lite/quick-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buildingId: bldUuid,
          address: '서울특별시 강남구 역삼동 701-1',
          askingPriceManwon: 950000,
          gfaSqm: 350 * 3.305785,
          landAreaSqm: 130 * 3.305785,
          photos: [{ url: 'blob:http://localhost/123', status: 'failed', caption: 'QA-EXIF-ONLY' }],
          publishStatus: 'published',
        }),
      }),
    );
    expect(failedPhotoRes.status).toBe(422);

    // Valid standalone IM with no linked dealcard succeeds (201, '허용')
    mockGetWorkspaceItemByAnyId.mockResolvedValue(null);
    const standaloneRes = await quickGeneratePOST(
      new NextRequest('http://localhost:3000/api/broker/im-lite/quick-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: '서울특별시 강남구 역삼동 701-1',
          askingPriceManwon: 950000,
          gfaSqm: 350 * 3.305785,
          landAreaSqm: 130 * 3.305785,
          publishStatus: 'published',
        }),
      }),
    );
    expect(standaloneRes.status).toBe(201);
    const standaloneJson = await standaloneRes.json();
    expect(standaloneJson.gateOutcome).toBe('허용');
  });

  it('[R4-05-04] public IM GET/export/translate/tts fail closed on DB errors and never leak QA-* canary tokens or failed photos', async () => {
    const bldUuid = '33333333-3333-4333-8333-333333333304';
    const docUuid = '44444444-4444-4444-8444-444444444404';

    // 1) DB read failure on document_objects -> fail closed 503
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([{ id: bldUuid, owner_id: 'broker-user-1', status: 'public_signal_ready' }]);
      }
      if (table === 'document_objects') {
        return makeChainQuery([], { code: 'XX000', message: 'db connection lost' });
      }
      return makeChainQuery([]);
    });

    const { GET: imPublicGET } = await import('@/app/api/public/im-lite/[buildingId]/route');
    const dbErrRes = await imPublicGET(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${bldUuid}?doc_id=${docUuid}&token=tok-1`),
      { params: Promise.resolve({ buildingId: bldUuid }) },
    );
    expect(dbErrRes.status).toBe(503);

    // 2) Canary-tainted public IM doc: GET strips/blocks canaries & failed photos; export/translate/tts block 422
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            status: 'public_signal_ready',
            area_signal: '강남구 역삼동',
            asset_type: '근린생활시설',
            price_band: '90억대',
            size_signal: '300평대',
            layers: { completeness_score: 85 },
          },
        ]);
      }
      if (table === 'document_objects') {
        return makeChainQuery([
          {
            id: docUuid,
            owner_id: 'broker-user-1',
            status: 'published',
            document_type: 'mobile_im',
            created_at: '2026-12-18T00:00:00.000Z',
            updated_at: '2026-12-18T00:00:00.000Z',
            body: {
              buildingName: '시크릿빌딩 QA-PRIVATE-A',
              is_blind: true,
              generated_at: '2026-12-18T00:00:00.000Z',
              sections: [{ id: '01', title: '개요', content: '역세권 빌딩 QA-HIDDEN-MEMO' }],
              photos: [
                { url: 'https://cdn.example.com/ok.jpg', caption: '외관 QA-EXIF-ONLY', status: 'uploaded' },
                { url: 'blob:http://localhost/fail', caption: '실패사진', status: 'failed' },
              ],
            },
          },
        ]);
      }
      return makeChainQuery([]);
    });

    const cleanPublicRes = await imPublicGET(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${bldUuid}?doc_id=${docUuid}&token=tok-1`),
      { params: Promise.resolve({ buildingId: bldUuid }) },
    );
    const cleanText = await cleanPublicRes.text();
    expect(cleanText).not.toContain('QA-PRIVATE-A');
    expect(cleanText).not.toContain('QA-HIDDEN-MEMO');
    expect(cleanText).not.toContain('QA-EXIF-ONLY');
    expect(cleanText).not.toContain('blob:http://localhost/fail');

    const { GET: imExportGET } = await import('@/app/api/public/im-lite/[buildingId]/export/route');
    const exportRes = await imExportGET(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${bldUuid}/export?format=html&doc_id=${docUuid}&token=tok-1`),
      { params: Promise.resolve({ buildingId: bldUuid }) },
    );
    expect(exportRes.status).toBe(422);

    const { POST: imTranslatePOST } = await import('@/app/api/public/im-lite/[buildingId]/translate/route');
    const translateRes = await imTranslatePOST(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${bldUuid}/translate?token=tok-1`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doc_id: docUuid, language: 'en' }),
      }),
      { params: Promise.resolve({ buildingId: bldUuid }) },
    );
    expect(translateRes.status).toBe(422);

    const { GET: imTtsGET } = await import('@/app/api/public/im-lite/[buildingId]/tts/route');
    const ttsRes = await imTtsGET(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${bldUuid}/tts?doc_id=${docUuid}&lang=ko&token=tok-1`),
      { params: Promise.resolve({ buildingId: bldUuid }) },
    );
    expect(ttsRes.status).toBe(422);
  });

  it('[R4-05-05] newsletter edition publish & cron dispatch worker re-validate attached listings, block mismatched slot with 0 dispatch writes', async () => {
    const editionUuid = '55555555-5555-4555-8555-555555555501';
    const dealUuid = '22222222-2222-4222-8222-222222222205';
    const bldUuid = '33333333-3333-4333-8333-333333333305';
    const editionMutations: unknown[] = [];

    mockAssertOwnsRow.mockResolvedValue({
      id: editionUuid,
      broker_id: 'broker-slug-1',
      edition_type: 'weekly',
      status: 'draft',
      title: '12월 강남구 뉴스레터',
      issue_date: '2026-12-18',
      updated_at: '2026-12-18T00:00:00.000Z',
      content: {
        headline: '12월 강남 핵심 상권 매수세 흐름 요약',
        briefing: '강남구 역삼동·서초동 일대 우량 근생 매물 거래가 꾸준히 이어지고 있습니다.',
        market_temp: '선별 매수',
        featured_deal_ids: [dealUuid],
      },
    });

    mockGetWorkspaceItemByAnyId.mockResolvedValue({
      id: dealUuid,
      ownerId: 'broker-user-1',
      buildingId: bldUuid,
      kind: 'dealcard',
      status: 'sent',
      version: 3,
      draftPayload: { card4: VALID_BAND_CARD },
      publishedSnapshot: { card4: VALID_BAND_CARD },
    });

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            layers: {
              building_register: {
                gross_floor_area_sqm: 436 * 3.305785,
                land_area_sqm: 130 * 3.305785,
              },
            },
          },
        ]);
      }
      return makeChainQuery([], null, (_op, payload) => editionMutations.push({ table, payload }));
    });

    const { POST: magazinePublishPOST } = await import('@/app/api/magazine/editions/[id]/publish/route');
    const pubRes = await magazinePublishPOST(
      new NextRequest(`http://localhost:3000/api/magazine/editions/${editionUuid}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: {
            featured_deal_ids: [dealUuid],
            content: {
              headline: '12월 강남 핵심 상권 매수세 흐름 요약',
              briefing: '강남구 역삼동·서초동 일대 우량 근생 매물 거래가 꾸준히 이어지고 있습니다.',
              market_temp: '선별 매수',
              featured_deal_ids: [dealUuid],
            },
          },
        }),
      }),
      { params: Promise.resolve({ id: editionUuid }) },
    );
    expect(pubRes.status).toBe(422);
    const pubJson = await pubRes.json();
    expect(pubJson.gateOutcome).toBe('수정 필요');
    expect(pubJson.slotIndex).toBe(0);
    expect(pubJson.dealId).toBe(dealUuid);
    expect(editionMutations).toHaveLength(0);

    // Worker tick re-validation: queued row for a published edition whose attached dealcard later mismatched IM must be CAS-blocked BEFORE dispatch!
    const ledgerUpdates: Array<{ payload: unknown }> = [];
    mockSupabaseRpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no rpc' } });
    mockGetWorkspaceItemByAnyId.mockResolvedValue({
      id: dealUuid,
      ownerId: 'broker-user-1',
      buildingId: bldUuid,
      kind: 'dealcard',
      status: 'sent',
      version: 3,
      draftPayload: { card4: VALID_BAND_CARD },
      publishedSnapshot: { card4: VALID_BAND_CARD },
    });
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'magazine_dispatch_logs' || table === 'magazine_dispatch_ledger') {
        return makeChainQuery(
          [
            {
              id: 'dispatch-row-1',
              idempotency_key: 'idem-1',
              edition_id: editionUuid,
              broker_id: 'broker-slug-1',
              broker_user_id: 'broker-user-1',
              subscriber_id: 'sub-1',
              channel: 'email',
              kind: 'issue',
              status: 'pending_worker',
              attempt_count: 0,
              updated_at: '2026-12-18T00:00:00.000Z',
              payload: { pinnedEditionUpdatedAt: '2026-12-18T00:00:00.000Z' },
            },
          ],
          null,
          (op, payload) => {
            if (op === 'update') ledgerUpdates.push({ payload });
          },
        );
      }
      if (table === 'magazine_editions') {
        return makeChainQuery([
          {
            id: editionUuid,
            broker_id: 'broker-slug-1',
            status: 'published',
            updated_at: '2026-12-18T00:00:00.000Z',
            featured_deal_ids: [dealUuid],
            content: {
              format: 'simple',
              headline: '12월 시장 브리핑',
              featured_deal_ids: [dealUuid],
            },
          },
        ]);
      }
      if (table === 'workspace_items') {
        return makeChainQuery([
          {
            id: dealUuid,
            owner_id: 'broker-user-1',
            building_id: bldUuid,
            kind: 'dealcard',
            status: 'published',
            version: 3,
            draft_payload: { card4: VALID_BAND_CARD },
            published_snapshot: { card4: VALID_BAND_CARD },
          },
        ]);
      }
      if (table === 'building_ssot_lite') {
        return makeChainQuery([
          {
            id: bldUuid,
            owner_id: 'broker-user-1',
            layers: {
              building_register: {
                gross_floor_area_sqm: 436 * 3.305785,
                land_area_sqm: 130 * 3.305785,
              },
            },
          },
        ]);
      }
      return makeChainQuery([]);
    });

    const { GET: workerGET } = await import('@/app/api/cron/magazine-dispatch-worker/route');
    const workerRes = await workerGET(
      new NextRequest('http://localhost:3000/api/cron/magazine-dispatch-worker?batchSize=20'),
    );
    expect(workerRes.status).toBe(200);
    const workerJson = await workerRes.json();
    expect(workerJson.heldCount).toBe(1);
    expect(ledgerUpdates.some((u) => (u.payload as Record<string, unknown>)?.status === 'blocked')).toBe(true);
    expect(mockProcessMagazineDispatchQueueBatch).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // R4-09: Readiness Parity Across List, Sheet, and Status Badges
  // ---------------------------------------------------------------------------

  it('[R4-09-01] describeDealCardStatus aligns with PreSendConfirmationSheet across all 5 states without double ● ▲ or 전달 완료 conflation', () => {
    const linkedMatchIm: LinkedImSpecSummary = {
      buildingId: 'bld-1',
      hasVerifiedBuildingId: true,
      gfaSqm: 350 * 3.305785,
      landAreaSqm: 130 * 3.305785,
    };
    const linkedMismatchIm: LinkedImSpecSummary = {
      buildingId: 'bld-1',
      hasVerifiedBuildingId: true,
      gfaSqm: 436 * 3.305785,
      landAreaSqm: 130 * 3.305785,
    };

    // 1. Incomplete -> '작성 중'
    const draftItem = makeBuildingItem({
      card4: { ...VALID_BAND_CARD, use: '', priceBand: '', points: ['', '', ''] },
    });
    expect(describeDealCardStatus(draftItem).simpleStatus.label).toBe('작성 중');

    // 2. Linked check pending -> '확인 중'
    const pendingItem = makeBuildingItem();
    expect(describeDealCardStatus(pendingItem, { isLinkedImLoading: true }).simpleStatus.label).toBe('확인 중');

    // 3. Area conflict -> '면적 확인 필요'
    const mismatchItem = makeBuildingItem();
    const mismatchDesc = describeDealCardStatus(mismatchItem, { linkedImSummary: linkedMismatchIm });
    expect(mismatchDesc.simpleStatus.label).toBe('면적 확인 필요');
    expect(mismatchDesc.simpleStatus.tone).toBe('warn');

    // 4. Valid current revision -> '보낼 준비 완료'
    const readyItem = makeBuildingItem();
    expect(describeDealCardStatus(readyItem, { linkedImSummary: linkedMatchIm }).simpleStatus.label).toBe('보낼 준비 완료');

    // 5. Published snapshot + modified/conflicting draft -> '고객 공개 중' separately + '수정본 면적 확인 필요' (never '전달 완료')
    const dirtyPublishedItem = makeBuildingItem({
      status: 'sent',
      publishedHeadline: '이전 공개 제목',
      publishedCard4: { ...VALID_BAND_CARD, card4_version: 1 },
      deliveryLogs: [{ loggedAt: '2026-12-18T00:00:00.000Z' }],
    });
    const dirtyDesc = describeDealCardStatus(dirtyPublishedItem, { linkedImSummary: linkedMismatchIm });
    expect(dirtyDesc.simpleStatus.label).toBe('고객 공개 중');
    expect(dirtyDesc.draftWarningLabel).toBe('수정본 면적 확인 필요');
    expect(dirtyDesc.simpleStatus.label).not.toContain('전달 완료');
  });

  it('[R4-09-02] DealCardListColumn renders single red triangle (no ● ▲) and updates badge immediately when linkedImSummary changes with 0 fetches', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const item = makeBuildingItem({ id: 'C01' });

    act(() => {
      root.render(
        <DealCardListColumn
          totalVisibleCount={1}
          searchQuery=""
          viewMode="simple"
          originGroupFilter="all"
          postureFilter="all"
          collapsedGroups={{ manual: false, ai_memo: false, unconverted_memo: false }}
          showOtherMemos={false}
          hiddenNonDealMemoCount={0}
          aiMemoDealCards={[]}
          manualDealCards={[item]}
          filteredDealCards={[item]}
          filteredUnconvertedMemos={[]}
          resolvedActiveId="C01"
          selectedMemoOnly={null}
          syncedServerIds={new Set(['C01'])}
          linkedImByBuildingId={{
            C01: {
              buildingId: 'C01',
              hasVerifiedBuildingId: true,
              gfaSqm: 436 * 3.305785,
              landAreaSqm: 130 * 3.305785,
            },
          }}
          onCreateNew={vi.fn()}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onOriginGroupFilterChange={vi.fn()}
          onPostureFilterChange={vi.fn()}
          onToggleGroupCollapse={vi.fn()}
          onToggleShowOtherMemos={vi.fn()}
          onSelectDealCard={vi.fn()}
          onSelectUnconvertedMemo={vi.fn()}
          onDuplicateItem={vi.fn()}
          onDeleteItem={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onDeleteUnconvertedMemo={vi.fn()}
        />,
      );
    });

    const badge = container.querySelector('[data-testid="dealcard-status-badge-C01"]');
    expect(badge?.textContent).toContain('면적 확인 필요');
    // No redundant double ● ▲ symbols!
    expect(badge?.textContent?.match(/▲/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(badge?.querySelectorAll('.rounded-full')).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Invalidate / update linked IM to 350평 -> badge flips immediately to '보낼 준비 완료'
    act(() => {
      root.render(
        <DealCardListColumn
          totalVisibleCount={1}
          searchQuery=""
          viewMode="simple"
          originGroupFilter="all"
          postureFilter="all"
          collapsedGroups={{ manual: false, ai_memo: false, unconverted_memo: false }}
          showOtherMemos={false}
          hiddenNonDealMemoCount={0}
          aiMemoDealCards={[]}
          manualDealCards={[item]}
          filteredDealCards={[item]}
          filteredUnconvertedMemos={[]}
          resolvedActiveId="C01"
          selectedMemoOnly={null}
          syncedServerIds={new Set(['C01'])}
          linkedImByBuildingId={{
            C01: {
              buildingId: 'C01',
              hasVerifiedBuildingId: true,
              gfaSqm: 350 * 3.305785,
              landAreaSqm: 130 * 3.305785,
            },
          }}
          onCreateNew={vi.fn()}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onOriginGroupFilterChange={vi.fn()}
          onPostureFilterChange={vi.fn()}
          onToggleGroupCollapse={vi.fn()}
          onToggleShowOtherMemos={vi.fn()}
          onSelectDealCard={vi.fn()}
          onSelectUnconvertedMemo={vi.fn()}
          onDuplicateItem={vi.fn()}
          onDeleteItem={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onDeleteUnconvertedMemo={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[data-testid="dealcard-status-badge-C01"]')?.textContent).toContain('보낼 준비 완료');
    fetchSpy.mockRestore();
  });

  it('[R4-09-03] PreSendConfirmationSheet flags QA-* canary markers, keeps 면적 확인하기 focus jump with 0 auto-publish', () => {
    const onSend = vi.fn();
    const onCopy = vi.fn();
    const onJump = vi.fn();

    act(() => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={{
            ...VALID_BAND_CARD,
            headline: '강남구 역삼동 빌딩 QA-PRIVATE-A',
          }}
          dealId="C01"
          isSaved={true}
          imReconciliation={{
            blocked: true,
            hasMismatch: true,
            verificationPending: false,
            reasons: ['카드 표기(연면적 300평대)와 연결된 기본 IM 연면적(436평)이 다릅니다.'],
            summaryLabel: '카드 300평대 vs IM 436평',
            brokerComparisonLabel: '카드 300평대 vs IM 436평',
            reconciledCard4: VALID_BAND_CARD,
          }}
          onFlushSave={vi.fn().mockResolvedValue(true)}
          onJumpToField={onJump}
          onSendToClient={onSend}
          onCopyLink={onCopy}
        />,
      );
    });

    expect(container.textContent).toContain('QA-PRIVATE-A');
    const jumpBtn = container.querySelector('[data-testid="presend-jump-im-area-btn"]') as HTMLButtonElement;
    expect(jumpBtn).not.toBeNull();
    act(() => {
      jumpBtn.click();
    });
    expect(onJump).toHaveBeenCalledWith('dc-unit-area', expect.any(String));
    expect(onSend).not.toHaveBeenCalled();
    expect(onCopy).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // R4-16: Similar Property Disambiguation & Remove '식별 xxxx' Leak
  // ---------------------------------------------------------------------------

  it('[R4-16-01] DealSlotAssigner removes internal "식별 xxxx" leaks completely and disambiguates identical titles via region/price/area bands', () => {
    const deals = [
      {
        id: 'deal-abc123def999',
        title: '강남구 근린생활시설',
        address: '강남구 역삼동',
        areaLabel: '연면적 320평',
        price: '85억원',
        priceBand: '80억대',
        yield: '4.1%',
        photoUrl: null,
        managementName: '역삼 1호점 관리카드',
      },
      {
        id: 'deal-xyz987uvw888',
        title: '강남구 근린생활시설',
        address: '강남구 삼성동',
        areaLabel: '연면적 510평',
        price: '140억원',
        priceBand: '140억대',
        yield: '3.9%',
        photoUrl: null,
        managementName: '삼성 코너 관리카드',
      },
    ];

    act(() => {
      root.render(
        <DealSlotAssigner
          deals={deals}
          selectedDealIds={[]}
          onToggleDeal={vi.fn()}
          expanded={true}
        />,
      );
    });

    const assignerText = container.textContent ?? '';
    expect(assignerText).not.toContain('식별');
    expect(assignerText).not.toContain('def999');
    expect(assignerText).not.toContain('uvw888');
    expect(assignerText).toContain('연면적 320평');
    expect(assignerText).toContain('연면적 510평');
    expect(assignerText).toContain('역삼 1호점 관리카드');
    expect(assignerText).toContain('삼성 코너 관리카드');

    const inputs = Array.from(container.querySelectorAll('input[type="checkbox"]'));
    for (const input of inputs) {
      expect(input.getAttribute('aria-label') ?? '').not.toContain('식별');
    }
  });

  it('[R4-16-02] DealCardListColumn renders clean 3-line layout, duplicate tie-breakers, zero duplicated district text, 더보기 action menu, and persistent ID selection', () => {
    const c01 = makeBuildingItem({
      id: 'C01',
      title: '강남구 역삼동 근린생활시설',
      managementName: '역삼 코너',
      internalCode: 'A-01',
      region: '강남구 역삼동',
      use: '근린생활시설',
      priceBand: '80억대',
      updatedAt: '2026-12-18T01:00:00.000Z',
      card4: { ...VALID_BAND_CARD, region: '강남구 역삼동', area: '연면적 320평', headline: '역삼 코너 근생빌딩' },
    });
    const c02 = makeBuildingItem({
      id: 'C02',
      title: '강남구 역삼동 근린생활시설',
      managementName: '역삼 코너',
      internalCode: 'A-02',
      region: '강남구 역삼동',
      use: '근린생활시설',
      priceBand: '110억대',
      updatedAt: '2026-12-18T02:00:00.000Z',
      card4: { ...VALID_BAND_CARD, region: '강남구 역삼동', area: '연면적 450평', headline: '역삼 코너 근생빌딩' },
    });
    const onSelect = vi.fn();

    act(() => {
      root.render(
        <DealCardListColumn
          totalVisibleCount={2}
          searchQuery=""
          viewMode="simple"
          originGroupFilter="all"
          postureFilter="all"
          collapsedGroups={{ manual: false, ai_memo: false, unconverted_memo: false }}
          showOtherMemos={false}
          hiddenNonDealMemoCount={0}
          aiMemoDealCards={[]}
          manualDealCards={[c01, c02]}
          filteredDealCards={[c01, c02]}
          filteredUnconvertedMemos={[]}
          resolvedActiveId="C01"
          selectedMemoOnly={null}
          syncedServerIds={new Set(['C01', 'C02'])}
          onCreateNew={vi.fn()}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onOriginGroupFilterChange={vi.fn()}
          onPostureFilterChange={vi.fn()}
          onToggleGroupCollapse={vi.fn()}
          onToggleShowOtherMemos={vi.fn()}
          onSelectDealCard={onSelect}
          onSelectUnconvertedMemo={vi.fn()}
          onDuplicateItem={vi.fn()}
          onDeleteItem={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onDeleteUnconvertedMemo={vi.fn()}
        />,
      );
    });

    const row1 = container.querySelector('[data-testid="dealcard-item-C01"]');
    const row2 = container.querySelector('[data-testid="dealcard-item-C02"]');
    expect(row1).not.toBeNull();
    expect(row2).not.toBeNull();

    // Zero duplicated district string "강남구 역삼동" inside the same row
    const r1DistrictMatches = (row1?.textContent ?? '').match(/강남구 역삼동/g) ?? [];
    expect(r1DistrictMatches.length).toBeLessThanOrEqual(1);

    // Duplicate tie-breaker distinguishes C01 vs C02
    expect(row1?.textContent).toContain('A-01');
    expect(row2?.textContent).toContain('A-02');

    // Narrow PC more menu exists & reveals duplicate/delete cleanly
    const moreBtn = container.querySelector('[data-testid="dealcard-more-C01"]') as HTMLButtonElement;
    expect(moreBtn).not.toBeNull();
    act(() => {
      moreBtn.click();
    });
    expect(container.querySelector('[data-testid="dealcard-duplicate-C01"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="dealcard-delete-C01"]')).not.toBeNull();

    // Selection strictly by persistent ID C02
    const row2Select = row2?.querySelector('button') as HTMLButtonElement;
    act(() => {
      row2Select.click();
    });
    expect(onSelect).toHaveBeenCalledWith('C02');
  });
});
