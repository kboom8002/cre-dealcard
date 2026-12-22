// @vitest-environment jsdom
/**
 * @file src/tests/deal-card/reaudit-r2-g01.test.tsx
 * @description R2-G01-01..06 Verification Suite (F01):
 *   DealCard public area interval validation, PreSendConfirmationSheet UI gating,
 *   and server publish API triple-guard.
 */

import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { NextRequest } from 'next/server';
import r2Fixtures from '../../../docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/fixtures.json';
import {
  isPyungInBand,
  parseDealCardAreaSpec,
  reconcileAreaAgainstLinkedIm,
} from '@/lib/deal-card/area-band-reconcile';
import { reconcileCard4WithLinkedIm } from '@/lib/deal-card/memo-pairing';
import { PreSendConfirmationSheet } from '@/components/broker/deal-card/PreSendConfirmationSheet';
import { buildSanitizedDealCardPublicSnapshot } from '@/lib/deal-card/public-snapshot';
import { computeCard4Hash, type Card4Data } from '@/lib/deal-card/card4-schema';
import { projectPublicDealCardDisplay } from '@/lib/deal-card/readiness';
import { toPublicDealCard } from '@/domain/public-projection/deal-card';
import * as kakaoShareModule from '@/lib/kakao/share';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockRequireBroker = vi.fn();
const mockAssertBuildingOwner = vi.fn();
const mockAssertPublishable = vi.fn();
const mockGetWorkspaceItemByAnyId = vi.fn();
const mockUpdateWorkspaceItemState = vi.fn();
const mockUpsertWorkspaceItem = vi.fn();
const mockAssertLegacyOrDbOwnership = vi.fn();
const mockSupabaseFrom = vi.fn();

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
  }),
}));

vi.mock('@/lib/workspace/workspace-repository', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/workspace/workspace-repository')>();
  return {
    ...actual,
    getWorkspaceItemByAnyId: (...args: unknown[]) => mockGetWorkspaceItemByAnyId(...args),
    updateWorkspaceItemState: (...args: unknown[]) => mockUpdateWorkspaceItemState(...args),
    upsertWorkspaceItem: (...args: unknown[]) => mockUpsertWorkspaceItem(...args),
    assertLegacyOrDbOwnership: (...args: unknown[]) => mockAssertLegacyOrDbOwnership(...args),
  };
});

function setViewportAndRootFont(width: number, height: number, rootFontPx: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
  document.documentElement.style.fontSize = `${rootFontPx}px`;
  window.dispatchEvent(new Event('resize'));
}

async function flushFrames() {
  await act(async () => {
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    await Promise.resolve();
  });
}

function makeChainQuery(rows: unknown[], error: unknown = null) {
  const result = { data: rows, error };
  const singleResult = { data: rows[0] ?? null, error };
  const node: Record<string, unknown> = {
    select: () => node,
    eq: () => node,
    neq: () => node,
    in: () => node,
    is: () => node,
    order: () => node,
    limit: () => node,
    update: () => node,
    insert: () => Promise.resolve({ data: null, error: null }),
    maybeSingle: () => Promise.resolve(singleResult),
    single: () => Promise.resolve(singleResult),
    then: (onFulfilled: (val: unknown) => unknown, onRejected?: (err: unknown) => unknown) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return node;
}

describe('G01 Reaudit R2 (F01) — Area Interval Validation, PreSend Top Gating & Server Triple-Guard', () => {
  let container: HTMLDivElement;
  let root: Root;
  let clipboardBuffer = '';
  let writeTextMock: ReturnType<typeof vi.fn>;

  const f01 = r2Fixtures.scenarios.F01;
  const baseBandCard4: Card4Data = {
    headline: '동교동 역세권 코너 근생',
    posture: 'income',
    region: r2Fixtures.base.public.region,
    use: '근린생활시설',
    area: r2Fixtures.base.public.areaLong, // "연면적 300평 이상 400평 미만"
    disclosurePolicy: { regionLevel: 'dong', areaMode: 'band' },
    priceBand: r2Fixtures.base.public.price,
    points: ['역세권 도보 3분 코너', '전층 안정 임차 운영', '가시성 우수한 전면'],
    provenance: { points: ['broker', 'broker', 'broker'] },
    card4_version: 2,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    clipboardBuffer = '';
    writeTextMock = vi.fn(async (txt: string) => {
      clipboardBuffer = txt;
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockRequireBroker.mockResolvedValue({
      user: { id: '11111111-1111-4111-8111-111111111111' },
      role: 'broker',
      error: null,
    });
    mockAssertBuildingOwner.mockResolvedValue({
      ok: true,
      status: 200,
      row: { id: '22222222-2222-4222-8222-222222222222', owner_id: '11111111-1111-4111-8111-111111111111' },
    });
    mockAssertPublishable.mockResolvedValue({
      ok: true,
      statutory: {
        company: '가상중개법인',
        officeAddress: '서울 마포구 동교동',
        phone: '02-0000-0000',
        officeRegNumber: '11440-2026-00001',
        representativeName: '홍길동',
      },
    });
    mockUpdateWorkspaceItemState.mockResolvedValue({ item: { id: 'ws-1', version: 3 }, tableAvailable: true });
    mockUpsertWorkspaceItem.mockResolvedValue({ item: { id: 'ws-1', version: 3 }, tableAvailable: true });
    mockAssertLegacyOrDbOwnership.mockResolvedValue({ ownerId: '11111111-1111-4111-8111-111111111111', existingItem: null });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.documentElement.style.fontSize = '';
    vi.restoreAllMocks();
  });

  it('[R2-G01-01] enforces [300, 400) half-open bounds across all 16 combinations (299/300/320/350/399/399.99/400/436 x 390/1440) + unrounded 299.999/399.999 and suggests public band without leaking exact IM pyung', async () => {
    const parsedBand = parseDealCardAreaSpec('연면적 300평 이상 400평 미만', 'band');
    expect(parsedBand.kind).toBe('band');
    if (parsedBand.kind === 'band') {
      expect(parsedBand.lowerPyung).toBe(300);
      expect(parsedBand.upperPyung).toBe(400);
      expect(parsedBand.lowerInclusive).toBe(true);
      expect(parsedBand.upperExclusive).toBe(true);
    }

    // Also validate "N평 미만" and "N평 이상"
    const under50 = parseDealCardAreaSpec('연면적 50평 미만', 'band');
    expect(under50.kind).toBe('band');
    if (under50.kind === 'band') {
      expect(isPyungInBand(49.999, under50)).toBe(true);
      expect(isPyungInBand(50, under50)).toBe(false);
    }
    const over1000 = parseDealCardAreaSpec('연면적 1,000평 이상', 'band');
    expect(over1000.kind).toBe('band');
    if (over1000.kind === 'band') {
      expect(isPyungInBand(999.999, over1000)).toBe(false);
      expect(isPyungInBand(1000, over1000)).toBe(true);
    }

    const matrixResults: Array<{
      width: number;
      pyung: number;
      expectedAllowed: boolean;
      actualAllowed: boolean;
    }> = [];

    for (const width of f01.widths) {
      setViewportAndRootFont(width, 900, 17);
      for (const entry of f01.values) {
        const sqm = entry.value / 0.3025;
        const res = reconcileCard4WithLinkedIm(
          baseBandCard4,
          {
            buildingId: 'b-A',
            ownerId: 'brokerA',
            hasVerifiedBuildingId: true,
            gfaSqm: sqm,
          },
          {
            cardBuildingId: 'b-A',
            cardOwnerId: 'brokerA',
            imBuildingIdVerified: true,
          },
        );
        const actualAllowed = !res.hasMismatch && !res.verificationPending;
        matrixResults.push({
          width,
          pyung: entry.value,
          expectedAllowed: entry.allowed,
          actualAllowed,
        });
        expect(actualAllowed, `width=${width}, pyung=${entry.value}`).toBe(entry.allowed);
      }
    }
    expect(matrixResults).toHaveLength(16);

    // Extra decimal boundary cases from fixtures.scenarios.F01.more: [299.999, 399.999]
    const lowBorder = reconcileAreaAgainstLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 299.999 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(lowBorder.hasMismatch).toBe(true);

    const highBorder = reconcileAreaAgainstLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 399.999 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(highBorder.hasMismatch).toBe(false);

    // 436평 correction suggestion must propose public band ("연면적 400평 이상 500평 미만"), NEVER leaking "436평"
    const recon436 = reconcileCard4WithLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 436 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(recon436.hasMismatch).toBe(true);
    expect(recon436.reconciledCard4.area).toBe('연면적 400평 이상 500평 미만');
    expect(recon436.reconciledCard4.area).not.toContain('436');
    expect(recon436.reconciledCard4.gfaPyung).toBeUndefined();
  });

  it('[R2-G01-02] handles ㎡ units, never mixes 대지 vs 연면적, holds unknown/mismatched sources & ambiguous strings, and never treats 별도 문의 as conflict', () => {
    // 1. ㎡ exact boundary without pre-rounding: 1322.314㎡ * 0.3025 = 399.999985 < 400 (allowed)
    const sqmJustUnder400 = reconcileAreaAgainstLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 1322.314 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(sqmJustUnder400.hasMismatch).toBe(false);

    // 1322.3145㎡ * 0.3025 = 400.000136 >= 400 (mismatch)
    const sqmOver400 = reconcileAreaAgainstLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 1322.3145 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(sqmOver400.hasMismatch).toBe(true);

    // 2. Card specifies 대지 [300, 400) and IM has land=350평 & gfa=436평 -> must compare ONLY against land (matched!)
    const landCard: Card4Data = {
      ...baseBandCard4,
      posture: 'value_add',
      area: '대지 300평 이상 400평 미만',
    };
    const landMatched = reconcileAreaAgainstLinkedIm(
      landCard,
      {
        buildingId: 'b-A',
        ownerId: 'brokerA',
        gfaSqm: 436 / 0.3025,
        landAreaSqm: 350 / 0.3025,
      },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(landMatched.hasMismatch).toBe(false);
    expect(landMatched.expectedAreaKind).toBe('land');

    // Card specifies 대지 [300, 400) while IM only has gfa=350평 (missing landAreaSqm) -> must NOT mix gfa into land -> verification_pending!
    const landMissingImLand = reconcileAreaAgainstLinkedIm(
      landCard,
      {
        buildingId: 'b-A',
        ownerId: 'brokerA',
        gfaSqm: 350 / 0.3025,
        landAreaSqm: null,
      },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(landMissingImLand.verificationPending).toBe(true);
    expect(landMissingImLand.blocked).toBe(true);

    // 3. Mismatched buildingId or cross-owner or IM lookup failure -> verification_pending, never compare
    const wrongBuilding = reconcileAreaAgainstLinkedIm(
      baseBandCard4,
      { buildingId: 'b-B', ownerId: 'brokerA', gfaSqm: 350 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(wrongBuilding.verificationPending).toBe(true);
    expect(wrongBuilding.blocked).toBe(true);

    const wrongOwner = reconcileAreaAgainstLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerB', gfaSqm: 350 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(wrongOwner.verificationPending).toBe(true);
    expect(wrongOwner.blocked).toBe(true);

    const lookupFail = reconcileAreaAgainstLinkedIm(baseBandCard4, null, {
      cardBuildingId: 'b-A',
      imLookupFailed: true,
    });
    expect(lookupFail.verificationPending).toBe(true);
    expect(lookupFail.blocked).toBe(true);

    // 4. Ambiguous area strings ("약 300평", "300평대") -> verification_pending
    for (const ambLabel of ['약 300평', '연면적 300평대', '알수없는표기']) {
      const ambRes = reconcileAreaAgainstLinkedIm(
        { ...baseBandCard4, area: ambLabel, disclosurePolicy: { regionLevel: 'dong', areaMode: 'exact' } },
        { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 350 / 0.3025 },
        { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
      );
      expect(ambRes.verificationPending, ambLabel).toBe(true);
      expect(ambRes.blocked, ambLabel).toBe(true);
    }

    // 5. "별도 문의" / areaMode: 'hidden' -> skipped_hidden, NEVER flagged as numeric conflict
    const hiddenRes = reconcileAreaAgainstLinkedIm(
      {
        ...baseBandCard4,
        area: '별도 문의',
        disclosurePolicy: { regionLevel: 'dong', areaMode: 'hidden' },
      },
      { buildingId: 'b-A', ownerId: 'brokerA', gfaSqm: 436 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA' },
    );
    expect(hiddenRes.status).toBe('skipped_hidden');
    expect(hiddenRes.hasMismatch).toBe(false);
    expect(hiddenRes.verificationPending).toBe(false);
    expect(hiddenRes.blocked).toBe(false);
  });

  it('[R2-G01-03] opens PreSendConfirmationSheet at scrollTop=0 with title focus and top-of-modal conflict banner & 면적 확인하기 (>=53px) across 390x844@21px and 375x400, jumping to dc-unit-area without leaking exact IM pyung to customer blocks', async () => {
    const recon436 = reconcileCard4WithLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', hasVerifiedBuildingId: true, gfaSqm: 436 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA', imBuildingIdVerified: true },
    );
    expect(recon436.hasMismatch).toBe(true);

    const viewports = [
      { w: 390, h: 844, fontPx: 21 },
      { w: 375, h: 400, fontPx: 17 },
    ];

    for (const vp of viewports) {
      setViewportAndRootFont(vp.w, vp.h, vp.fontPx);
      const jumped: Array<{ unitId: string; label?: string }> = [];
      const onClose = vi.fn();

      // Open -> close -> re-enter (2 attempts)
      for (const openIdx of [1, 2]) {
        await act(async () => {
          root.render(
            <div>
              <input id="card4-area-input" data-testid="mock-area-input" defaultValue="" />
              <PreSendConfirmationSheet
                isOpen={true}
                onClose={onClose}
                card4={baseBandCard4}
                dealId="d-A"
                isSaved={true}
                imReconciliation={recon436}
                currentPublishedSnapshotSummary={{
                  isPublished: true,
                  version: 1,
                  area: '연면적 300평 이상 400평 미만',
                  priceBand: '70~80억',
                  hasUnpublishedEdits: true,
                }}
                onFlushSave={vi.fn(async () => true)}
                onJumpToField={(unitId, label) => {
                  jumped.push({ unitId, label });
                  (document.querySelector('#card4-area-input') as HTMLInputElement)?.focus();
                }}
              />
            </div>,
          );
        });
        await flushFrames();

        const sheet = container.querySelector('[data-testid="presend-confirmation-sheet"]') as HTMLElement;
        const dialog = sheet.querySelector('.max-h-\\[90dvh\\]') as HTMLDivElement;
        const titleEl = container.querySelector('#presend-modal-title') as HTMLElement;
        const statusBanner = container.querySelector('[data-testid="presend-publish-status-banner"]') as HTMLElement;
        const conflictAlert = container.querySelector('[data-testid="presend-im-area-conflict-alert"]') as HTMLElement;
        const bubbleBlock = container.querySelector('[data-testid="presend-block-bubble"]') as HTMLElement;
        const summaryBlock = container.querySelector('[data-testid="presend-block-summary"]') as HTMLElement;
        const jumpBtn = container.querySelector('[data-testid="presend-jump-im-area-btn"]') as HTMLButtonElement;

        expect(Math.abs(dialog.scrollTop)).toBeLessThanOrEqual(1);
        expect(document.activeElement).toBe(titleEl);
        expect(statusBanner).not.toBeNull();
        expect(statusBanner.textContent).toContain('현재 고객에게 보이는 판');
        expect(conflictAlert).not.toBeNull();
        expect(conflictAlert.textContent).toContain('면적이 서로 달라요. 카드와 제안서를 확인해 주세요.');
        expect(conflictAlert.textContent).toContain('불일치가 사라질 때까지 고객용 공개와 복사를 보류합니다.');
        expect(jumpBtn).not.toBeNull();
        expect(jumpBtn.textContent).toContain('면적 확인하기');
        expect(jumpBtn.className).toContain('min-h-[53px]');

        // Conflict alert MUST sit above the bubble preview in DOM order (visible immediately at top!)
        const positionMask = conflictAlert.compareDocumentPosition(bubbleBlock);
        expect(Boolean(positionMask & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

        // Broker-only comparison readout contains 436, NEVER present in customer bubble or summary blocks
        expect(conflictAlert.textContent).toContain('436');
        expect(bubbleBlock.textContent).not.toContain('436');
        expect(summaryBlock.textContent).not.toContain('436');

        if (openIdx === 1) {
          // Click '면적 확인하기' -> closes modal & focuses #card4-area-input via dc-unit-area
          await act(async () => {
            jumpBtn.click();
          });
          expect(onClose).toHaveBeenCalledTimes(1);
          expect(jumped).toEqual([{ unitId: 'dc-unit-area', label: '면적' }]);
          expect(document.activeElement).toBe(container.querySelector('#card4-area-input'));

          // Close render before re-entry
          await act(async () => {
            root.render(
              <div>
                <input id="card4-area-input" data-testid="mock-area-input" defaultValue="" />
                <PreSendConfirmationSheet
                  isOpen={false}
                  onClose={onClose}
                  card4={baseBandCard4}
                  dealId="d-A"
                  isSaved={true}
                  imReconciliation={recon436}
                  onFlushSave={vi.fn(async () => true)}
                />
              </div>,
            );
          });
        }
      }
    }
  });

  it('[R2-G01-04] blocks all 3 outbound channels (kakao, summary+link, link-only) across 390 and 1440 at 436평 with 0 publish, clipboard, or Kakao SDK calls', async () => {
    const shareKakaoSpy = vi.spyOn(kakaoShareModule, 'shareKakaoFeed').mockResolvedValue('kakao');
    const onSendToClient = vi.fn().mockResolvedValue(true);
    const onCopyLink = vi.fn().mockResolvedValue(true);
    const recon436 = reconcileCard4WithLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', hasVerifiedBuildingId: true, gfaSqm: 436 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA', imBuildingIdVerified: true },
    );

    let attempts = 0;
    for (const width of f01.widths) {
      setViewportAndRootFont(width, 900, 17);
      await act(async () => {
        root.render(
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            card4={baseBandCard4}
            dealId="d-A"
            isSaved={true}
            imReconciliation={recon436}
            onFlushSave={vi.fn(async () => true)}
            onSendToClient={onSendToClient}
            onCopyLink={onCopyLink}
          />,
        );
      });

      const kakaoBtn = container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement;
      const summaryBtn = container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement;
      const linkBtn = container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement;

      expect(kakaoBtn.disabled).toBe(true);
      expect(summaryBtn.disabled).toBe(true);
      expect(linkBtn.disabled).toBe(true);

      await act(async () => {
        kakaoBtn.click();
        summaryBtn.click();
        linkBtn.click();
      });
      attempts += 3;
    }

    expect(attempts).toBe(6);
    expect(onSendToClient).toHaveBeenCalledTimes(0);
    expect(onCopyLink).toHaveBeenCalledTimes(0);
    expect(writeTextMock).toHaveBeenCalledTimes(0);
    expect(shareKakaoSpy).toHaveBeenCalledTimes(0);
  });

  it('[R2-G01-05] server publish routes reject stale revision (409 VERSION_CONFLICT) and linked-IM area mismatch (422 AREA_BAND_MISMATCH) while preserving existing published edition and draft', async () => {
    const ownerUuid = '11111111-1111-4111-8111-111111111111';
    const bldUuid = '22222222-2222-4222-8222-222222222222';
    const publishedSnapV1: Card4Data = {
      ...baseBandCard4,
      headline: '기존 공개 v1 정상본',
      area: '연면적 300평 이상 400평 미만',
      card4_version: 1,
    };
    const draftCardV2: Card4Data = {
      ...baseBandCard4,
      headline: '다른 탭에서 바꾼 v2 초안',
      area: '연면적 300평 이상 400평 미만',
      disclosurePolicy: { regionLevel: 'dong', areaMode: 'band' },
      card4_version: 2,
    };
    draftCardV2.card4_hash = computeCard4Hash({
      ...draftCardV2,
      publicArea: projectPublicDealCardDisplay(draftCardV2).area,
      publicRegion: projectPublicDealCardDisplay(draftCardV2).region,
    });

    const existingWsRecord = {
      id: 'ws-deal-1',
      ownerId: ownerUuid,
      kind: 'dealcard' as const,
      legacyId: null,
      buildingId: bldUuid,
      status: 'sent' as const,
      title: '기존 공개 v1 정상본',
      address: '마포구 동교동',
      priceBand: '70~80억',
      draftPayload: { card4: draftCardV2 },
      publishedSnapshot: { card4: publishedSnapV1 },
      correctionNotice: null,
      version: 2,
      docHash: draftCardV2.card4_hash,
      publishedAt: '2026-12-15T00:00:00.000Z',
      revokedAt: null,
      deletedAt: null,
      createdAt: '2026-12-15T00:00:00.000Z',
      updatedAt: '2026-12-15T01:00:00.000Z',
    };

    mockGetWorkspaceItemByAnyId.mockResolvedValue(existingWsRecord);
    // Linked IM has 436평 (outside [300, 400))
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'workspace_items') {
        return makeChainQuery([
          {
            id: 'im-1',
            owner_id: ownerUuid,
            building_id: bldUuid,
            kind: 'im',
            status: 'published',
            deleted_at: null,
            draft_payload: { imItem: { gfaSqm: 436 / 0.3025, landAreaSqm: 145 / 0.3025 } },
          },
        ]);
      }
      if (table === 'building_ssot_lite') {
        return makeChainQuery([{ id: bldUuid, owner_id: ownerUuid, layers: {} }]);
      }
      return makeChainQuery([]);
    });

    const { PATCH: summaryPATCH } = await import('@/app/api/broker/workspace/summary/route');
    const { POST: publishPost } = await import('@/app/api/broker/dealcards/[id]/publish/route');
    const { POST: teaserPublishPost } = await import('@/app/api/broker/deal/[id]/teaser/publish/route');
    const { PATCH: dealCardPatch } = await import('@/app/api/broker/deal-card/[id]/route');

    // 1. Stale revision (Tab 1 submits expectedVersion=1 when server is already v2) across all routes -> 409 VERSION_CONFLICT
    const staleSummaryRes = await summaryPATCH(
      new NextRequest('http://localhost:3000/api/broker/workspace/summary', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'mark_sent',
          buildingId: bldUuid,
          card4: publishedSnapV1,
          expectedVersion: 1,
        }),
      }),
    );
    expect(staleSummaryRes.status).toBe(409);
    expect((await staleSummaryRes.json()).code).toBe('VERSION_CONFLICT');

    const stalePublishRes = await publishPost(
      new NextRequest(`http://localhost:3000/api/broker/dealcards/${bldUuid}/publish`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: 1, card4: publishedSnapV1 }),
      }),
      { params: Promise.resolve({ id: bldUuid }) },
    );
    expect(stalePublishRes.status).toBe(409);
    expect((await stalePublishRes.json()).code).toBe('VERSION_CONFLICT');

    const staleTeaserRes = await teaserPublishPost(
      new NextRequest(`http://localhost:3000/api/broker/deal/${bldUuid}/teaser/publish`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: 1 }),
      }),
      { params: Promise.resolve({ id: bldUuid }) },
    );
    expect(staleTeaserRes.status).toBe(409);
    expect((await staleTeaserRes.json()).code).toBe('VERSION_CONFLICT');

    const staleDealCardPatchRes = await dealCardPatch(
      new NextRequest(`http://localhost:3000/api/broker/deal-card/${bldUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'sent',
          expectedVersion: 1,
          card4: publishedSnapV1,
        }),
      }),
      { params: Promise.resolve({ id: bldUuid }) },
    );
    expect(staleDealCardPatchRes.status).toBe(409);

    // 2. Latest revision v2, but linked IM is 436평 (outside [300, 400)) -> 422 AREA_BAND_MISMATCH across all publish routes!
    const mismatchMarkSent = await summaryPATCH(
      new NextRequest('http://localhost:3000/api/broker/workspace/summary', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'mark_sent',
          buildingId: bldUuid,
          card4: draftCardV2,
          expectedVersion: 2,
          expectedCard4Hash: draftCardV2.card4_hash,
        }),
      }),
    );
    expect(mismatchMarkSent.status).toBe(422);
    expect((await mismatchMarkSent.json()).code).toBe('AREA_BAND_MISMATCH');

    const mismatchUpsertSent = await summaryPATCH(
      new NextRequest('http://localhost:3000/api/broker/workspace/summary', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'upsert',
          buildingId: bldUuid,
          status: 'sent',
          card4: draftCardV2,
          expectedVersion: 2,
        }),
      }),
    );
    expect(mismatchUpsertSent.status).toBe(422);
    expect((await mismatchUpsertSent.json()).code).toBe('AREA_BAND_MISMATCH');

    const mismatchPublishPost = await publishPost(
      new NextRequest(`http://localhost:3000/api/broker/dealcards/${bldUuid}/publish`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: 2, card4: draftCardV2 }),
      }),
      { params: Promise.resolve({ id: bldUuid }) },
    );
    expect(mismatchPublishPost.status).toBe(422);
    expect((await mismatchPublishPost.json()).code).toBe('AREA_BAND_MISMATCH');

    const mismatchTeaserPost = await teaserPublishPost(
      new NextRequest(`http://localhost:3000/api/broker/deal/${bldUuid}/teaser/publish`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: 2, card4: draftCardV2 }),
      }),
      { params: Promise.resolve({ id: bldUuid }) },
    );
    expect(mismatchTeaserPost.status).toBe(422);
    expect((await mismatchTeaserPost.json()).code).toBe('AREA_BAND_MISMATCH');

    const mismatchDealCardPatch = await dealCardPatch(
      new NextRequest(`http://localhost:3000/api/broker/deal-card/${bldUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'sent',
          expectedVersion: 2,
          card4: draftCardV2,
        }),
      }),
      { params: Promise.resolve({ id: bldUuid }) },
    );
    expect(mismatchDealCardPatch.status).toBe(422);
    expect((await mismatchDealCardPatch.json()).code).toBe('AREA_BAND_MISMATCH');

    // Neither publishedSnapshot nor draftPayload was overwritten by any rejected call
    expect(mockUpdateWorkspaceItemState).toHaveBeenCalledTimes(0);
    expect(mockUpsertWorkspaceItem).toHaveBeenCalledTimes(0);
    expect(existingWsRecord.publishedSnapshot.card4.headline).toBe('기존 공개 v1 정상본');
    expect(existingWsRecord.draftPayload.card4.headline).toBe('다른 탭에서 바꾼 v2 초안');
  });

  it('[R2-G01-06] once reconciled to 350평 within [300, 400), allows all 3 outbound paths and exposes identical approved public band with 0 exact private values', async () => {
    const shareKakaoSpy = vi.spyOn(kakaoShareModule, 'shareKakaoFeed').mockResolvedValue('kakao');
    const onPublish = vi.fn().mockResolvedValue(true);

    // Linked IM updated to 350평 (within [300, 400) band)
    const recon350 = reconcileCard4WithLinkedIm(
      baseBandCard4,
      { buildingId: 'b-A', ownerId: 'brokerA', hasVerifiedBuildingId: true, gfaSqm: 350 / 0.3025 },
      { cardBuildingId: 'b-A', cardOwnerId: 'brokerA', imBuildingIdVerified: true },
    );
    expect(recon350.hasMismatch).toBe(false);
    expect(recon350.verificationPending).toBe(false);

    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={baseBandCard4}
          dealId="d-A"
          isSaved={true}
          imReconciliation={recon350}
          onFlushSave={vi.fn(async () => true)}
          onSendToClient={onPublish}
          onCopyLink={onPublish}
        />,
      );
    });

    expect(container.querySelector('[data-testid="presend-im-area-conflict-alert"]')).toBeNull();
    const kakaoBtn = container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement;
    const summaryBtn = container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement;
    const linkBtn = container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement;

    expect(kakaoBtn.disabled).toBe(false);
    expect(summaryBtn.disabled).toBe(false);
    expect(linkBtn.disabled).toBe(false);

    await act(async () => {
      kakaoBtn.click();
    });
    const kakaoPayload = shareKakaoSpy.mock.calls[0][0];

    await act(async () => {
      summaryBtn.click();
    });
    const summaryText = clipboardBuffer;

    await act(async () => {
      linkBtn.click();
    });
    const linkText = clipboardBuffer;

    const publicSnap = buildSanitizedDealCardPublicSnapshot({ card4: baseBandCard4 })!;
    const publicDto = toPublicDealCard({
      id: 'd-A',
      building: { id: 'b-A', layers: { card4: publicSnap.card4 } },
      signalCard: null,
      teaserDoc: { body: { card4: publicSnap.card4 } },
      brokerProfile: null,
      hasImDoc: false,
      isPptxApproved: false,
      pptxDownloadUrl: '/api/public/im-lite/b-A/pptx',
    });

    const expectedBand = '연면적 300평 이상 400평 미만';
    expect(kakaoPayload.fallbackText).toContain(expectedBand);
    expect(summaryText).toContain(expectedBand);
    expect(publicDto.hero.bandedArea).toBe(expectedBand);
    expect(linkText).toMatch(/\/dc\/d-A(?:\?r=v\d+)?$/);

    const combinedPublic = [
      kakaoPayload.fallbackText,
      summaryText,
      JSON.stringify(publicSnap),
      JSON.stringify(publicDto),
    ].join('\n');
    expect(combinedPublic).not.toContain('350');
    expect(combinedPublic).not.toContain('436');
  });
});
