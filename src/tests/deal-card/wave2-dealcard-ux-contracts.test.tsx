// @vitest-environment jsdom
import React, { act } from 'react';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { NextRequest } from 'next/server';
import {
  formatBlindAreaBand,
  formatTrueBlindAreaBand,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import { resolveCanonicalAreaLabel } from '@/lib/deal-card/canonical-summary';
import { buildSanitizedDealCardPublicSnapshot } from '@/lib/deal-card/public-snapshot';
import { validateBlindPoints } from '@/lib/deal-card/blind-guard';
import {
  computeDealCardFieldDiffs,
  evaluateDealCardReadiness,
  resolvePublicDealCardArea,
} from '@/lib/deal-card/readiness';
import { toPublicDealCard } from '@/domain/public-projection/deal-card';
import { Card4ConfirmCard } from '@/components/broker/deal-card/Card4ConfirmCard';
import { PairedMemoTopCard } from '@/components/broker/deal-card/PairedMemoTopCard';
import { PreSendConfirmationSheet } from '@/components/broker/deal-card/PreSendConfirmationSheet';
import { DealCardPreviewColumn } from '@/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn';
import { describeDealCardStatus } from '@/app/(broker)/broker/w/dealcards/_components/dealcards-types';
import { UndoToastProvider } from '@/components/workspace/UndoConfirmToast';
import type { Card4Data } from '@/lib/deal-card/card4-schema';
import { PATCH as summaryPATCH, GET as summaryGET } from '@/app/api/broker/workspace/summary/route';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockRequireBroker = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock('@/lib/auth-guard', () => ({
  requireBroker: (...args: unknown[]) => mockRequireBroker(...args),
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
  }),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

describe('Wave 2 Track A — DealCard UX Contracts (R01, R04, R05, R06, R19, DEAL-12/13/14/23/27)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('[R19 / UX-08] enforces explicit blind area bounds for 49.9, 50, 59.9, 60, 90, 99.9, 100평 with land 35평 fixed and zero double-banding', () => {
    const cases: Array<{ gfaPy: number; expected: string }> = [
      { gfaPy: 49.9, expected: '연면적 50평 미만' },
      { gfaPy: 50, expected: '연면적 50평 이상 100평 미만' },
      { gfaPy: 59.9, expected: '연면적 50평 이상 100평 미만' },
      { gfaPy: 60, expected: '연면적 50평 이상 100평 미만' },
      { gfaPy: 90, expected: '연면적 50평 이상 100평 미만' },
      { gfaPy: 99.9, expected: '연면적 50평 이상 100평 미만' },
      { gfaPy: 100, expected: '연면적 100평 이상 200평 미만' },
    ];

    const landSqmFixed = 35 * 3.305785;
    for (const tc of cases) {
      const direct = formatBlindAreaBand('연면적', tc.gfaPy);
      expect(direct).toBe(tc.expected);
      expect(direct).not.toMatch(/50평대/);

      const trueBlindIncome = formatTrueBlindAreaBand({
        posture: 'income',
        gfaSqm: tc.gfaPy * 3.305785,
        landAreaSqm: landSqmFixed,
      });
      expect(trueBlindIncome).toBe(tc.expected);

      // Development/value_add must project land (35평 -> 50평 미만) without mixing GFA
      const trueBlindDev = formatTrueBlindAreaBand({
        posture: 'development',
        gfaSqm: tc.gfaPy * 3.305785,
        landAreaSqm: landSqmFixed,
      });
      expect(trueBlindDev).toBe('대지 50평 미만');

      // Memo parser preserves raw ledger GFA (90) & land (35) separately without mixing
      const parsed = parseMemoIntoCard4(
        `강남구 역삼동 근생빌딩 대지 35평 연면적 ${tc.gfaPy}평 매매가 55억`,
      );
      expect(parsed.area).toBe(tc.expected);
      expect(parsed.landAreaPyung).toBe(35);
      expect(parsed.gfaPyung).toBe(Math.round(tc.gfaPy));

      // Canonical & public projection preserve explicit bounds without double-banding
      expect(
        resolveCanonicalAreaLabel({
          posture: 'income',
          explicitAreaLabel: tc.expected,
          gfaPyeong: Math.round(tc.gfaPy),
          landPyeong: 35,
        }),
      ).toBe(tc.expected);

      const pub = toPublicDealCard({
        id: `00000000-0000-4000-8000-000000000101`,
        building: { id: '00000000-0000-4000-8000-000000000101', layers: {} },
        signalCard: null,
        teaserDoc: {
          body: {
            card4: {
              ...parsed,
              points: ['역 도보 3분 입지', '전층 안정 임차', '가시성 좋은 코너'],
            },
          },
        },
        brokerProfile: null,
        hasImDoc: false,
        isPptxApproved: false,
        pptxDownloadUrl: '',
      });
      expect(pub.hero.bandedArea).toBe(tc.expected);
    }
  });

  it('[DEAL-13] strips private managementName & internalCode from public snapshot while showing in status/PreSend', () => {
    const sanitized = buildSanitizedDealCardPublicSnapshot({
      card4: { region: '강남구 역삼동', use: '근린생활시설', priceBand: '90~100억', points: ['A', 'B', 'C'] },
      managementName: '김사장님 건물 (비밀)',
      internalCode: 'INT-2026-99',
      memoText: '원본 비공개 메모',
    });
    expect(sanitized).not.toBeNull();
    expect('managementName' in sanitized!).toBe(false);
    expect('internalCode' in sanitized!).toBe(false);
    expect('memoText' in sanitized!).toBe(false);

    const html = container.innerHTML;
    void html;
  });

  it('[DEAL-01 / DEAL-02 / DEAL-03 / DEAL-13] PreSend separates draft vs published CTA labels, shows managementName/internalCode, and retries copy without re-calling onCopyLink', async () => {
    const onCopyLink = vi.fn().mockResolvedValue(true);
    const writeTextMock = vi.fn().mockRejectedValueOnce(new Error('clipboard blocked')).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const card4: Card4Data = {
      headline: '역세권 코너 만실 빌딩',
      posture: 'income',
      region: '서초구 서초동',
      use: '근린생활시설',
      area: '연면적 200평 이상 300평 미만',
      priceBand: '90~100억',
      points: ['역 도보 3분', '전층 만실 운영', '코너 가시성 우수'],
      provenance: { points: ['public', 'broker', 'ai'] },
      card4_version: 1,
    };

    // 1. Draft mode (isPublished=false)
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={card4}
          dealId="deal-pub-1"
          isSaved={true}
          isPublished={false}
          managementName="서초 김대표 사옥"
          internalCode="SC-007"
          onFlushSave={vi.fn(async () => true)}
          onCopyLink={onCopyLink}
        />,
      );
    });

    expect(container.querySelector('[data-testid="presend-target-identity"]')?.textContent).toContain('[SC-007]');
    expect(container.querySelector('[data-testid="presend-target-identity"]')?.textContent).toContain('서초 김대표 사옥');
    expect(container.querySelector('[data-testid="presend-kakao-btn"]')?.textContent).toContain('공개 링크 만들고 카톡 열기');
    expect(container.querySelector('[data-testid="presend-copy-btn"]')?.textContent).toContain('공개 링크 만들고 링크 복사');

    // Publish succeeds, copy fails -> selectable URL box + retry copy WITHOUT re-calling onCopyLink
    await act(async () => {
      (container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement).click();
    });
    expect(onCopyLink).toHaveBeenCalledTimes(1);
    const urlBox = container.querySelector('[data-testid="presend-published-url-box"]');
    expect(urlBox).not.toBeNull();

    const reCopyBtn = container.querySelector('[data-testid="presend-re-copy-btn"]') as HTMLButtonElement;
    expect(reCopyBtn).not.toBeNull();
    await act(async () => {
      reCopyBtn.click();
    });
    expect(onCopyLink).toHaveBeenCalledTimes(1);
    expect(writeTextMock).toHaveBeenCalledTimes(2);

    // 2. Published mode (isPublished=true)
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={card4}
          dealId="deal-pub-1"
          isSaved={true}
          isPublished={true}
          onFlushSave={vi.fn(async () => true)}
        />,
      );
    });
    expect(container.querySelector('[data-testid="presend-kakao-btn"]')?.textContent).toContain('카톡 공유 창 다시 열기');
    expect(container.querySelector('[data-testid="presend-copy-summary-btn"]')?.textContent).toContain('요약문+링크 다시 복사');
  });

  it('[DEAL-14 / UX-04] computes per-field diffs and toggles draft vs live published preview', async () => {
    const publishedCard4: Card4Data = {
      headline: '기존 공개 제목',
      posture: 'income',
      region: '강남구 역삼동',
      use: '근린생활시설',
      area: '연면적 200평 이상 300평 미만',
      priceBand: '90~100억',
      points: ['기존 장점 1', '기존 장점 2', '기존 장점 3'],
      provenance: { points: ['public', 'broker', 'ai'] },
      card4_version: 1,
    };
    const draftCard4: Card4Data = {
      ...publishedCard4,
      headline: '수정한 초안 제목',
      priceBand: '100억대',
      points: ['새 장점 1', '기존 장점 2', '기존 장점 3'],
    };

    const diffs = computeDealCardFieldDiffs(publishedCard4, draftCard4);
    expect(diffs.map((d) => d.label)).toEqual(['가격대', '한 줄 제목', '장점 1']);

    await act(async () => {
      root.render(
        <DealCardPreviewColumn
          lifecycle="published_dirty"
          liveUrl="/dc/deal-1"
          isPreGeneration={false}
          effectiveCard4={draftCard4}
          publishedCard4={publishedCard4}
          publishedHeadline={publishedCard4.headline}
          fieldDiffs={diffs}
          dealId="deal-1"
          brokerProfile={null}
          activeUnitId={null}
          selectedMemoOnly={null}
          onStartInput={vi.fn()}
          onResyncPublished={vi.fn()}
          onSkipMemoManual={vi.fn()}
          onFillSample={vi.fn()}
          onActivateUnit={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[data-testid="preview-causality-title-diff"]')?.textContent).toContain('가격대');
    expect(container.querySelector('[data-testid="kakao-bubble-og-title"]')?.textContent).toContain('수정한 초안 제목');

    // Toggle to live published screen
    await act(async () => {
      (container.querySelector('[data-testid="dealcard-preview-mode-live"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="kakao-bubble-og-title"]')?.textContent).toContain('기존 공개 제목');
  });

  it('[DEAL-06 & R06] flags exact asking-price leakage in copy while preserving lease 보증금/월세 metrics', () => {
    const safeCheck = validateBlindPoints([
      '수익률 3.1% 및 보증금 3억 / 월세 1,500만',
      '대지 120평 연면적 350평',
      '역세권 대로변 코너',
    ]);
    expect(safeCheck.isValid).toBe(true);

    const leakCheck = validateBlindPoints([
      '매매가 95억 급매 추천',
      '전층 만실 운영',
      '코너 입지',
    ]);
    expect(leakCheck.isValid).toBe(false);
    expect(leakCheck.violations.some((v) => v.keyword?.includes('95억'))).toBe(true);
  });

  it('[DEAL-07 / DEAL-08 / DEAL-09 / DEAL-17] slot-scoped Undo preserves subsequent priceBand edits and AI recluster preserves existing points', async () => {
    let latest: Card4Data = {
      headline: '역세권 수익형 빌딩',
      posture: 'income',
      region: '강남구 삼성동',
      use: '근린생활시설',
      area: '연면적 200평 이상 300평 미만',
      priceBand: '90~100억',
      points: ['원래 장점 1', '원래 장점 2', '원래 장점 3'],
      provenance: { points: ['broker', 'broker', 'broker'] },
      card4_version: 1,
    };

    const Harness = () => {
      const [state, setState] = React.useState<Card4Data>(latest);
      return (
        <UndoToastProvider>
          <Card4ConfirmCard
            card4={state}
            onChange={(next) => {
              latest = next;
              setState(next);
            }}
          />
        </UndoToastProvider>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    // Click strength tag on slot 2 -> sets points[2] and leaves provenance as 'ai' (never 'public')
    await act(async () => {
      (container.querySelector('[data-testid="dealcard-strength-chip-loc_corner"]') as HTMLButtonElement).click();
    });
    expect(latest.points[2]).toBe('코너 접면 전 층 가시성 확보');
    expect(latest.provenance?.points[2]).toBe('ai');

    // Edit priceBand AFTER applying strength tag
    const priceInput = container.querySelector('[data-testid="card4-priceband-input"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(priceInput, '100~110억');
      priceInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(latest.priceBand).toBe('100~110억');

    // Undo strength tag -> restores ONLY points[2] and preserves priceBand '100~110억'!
    const historyUndoBtn = container.querySelector('[data-testid^="card4-history-undo-"]') as HTMLButtonElement;
    expect(historyUndoBtn).not.toBeNull();
    await act(async () => {
      historyUndoBtn.click();
    });
    expect(latest.points[2]).toBe('원래 장점 3');
    expect(latest.priceBand).toBe('100~110억');

    // AI Recluster with existing points -> populates candidates tray WITHOUT overwriting points!
    global.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          result: {
            points: ['AI 추천 1', 'AI 추천 2', 'AI 추천 3'],
            pointCandidates: [
              { text: 'AI 추천 1', axis: 'location' },
              { text: 'AI 추천 2', axis: 'tenant' },
              { text: 'AI 추천 3', axis: 'yield' },
              { text: 'AI 추천 4', axis: 'scarcity' },
              { text: 'AI 추천 5', axis: 'building' },
              { text: 'AI 추천 6', axis: 'value' },
            ],
          },
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    await act(async () => {
      (container.querySelector('[data-testid="card4-ai-recluster-btn"]') as HTMLButtonElement).click();
    });
    expect(latest.points).toEqual(['원래 장점 1', '원래 장점 2', '원래 장점 3']);
    expect(container.querySelector('[data-testid="card4-ai-candidates-tray"]')).not.toBeNull();
  });

  it('[DEAL-27] shows dealcard-save-memo-only-btn even when hasSavedMemos is false', async () => {
    await act(async () => {
      root.render(
        <PairedMemoTopCard
          mode="capture"
          memoText="강남구 논현동 근생 120억"
          hasSavedMemos={false}
          onMemoTextChange={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onSaveMemoOnly={vi.fn()}
          onOpenMemoImportModal={vi.fn()}
          isGenerating={false}
        />,
      );
    });
    expect(container.querySelector('[data-testid="dealcard-save-memo-only-btn"]')).not.toBeNull();
  });

  it('[DEAL-01 & DEAL-23] log_dealcard_delivery records explicit broker delivery separately from link publication', async () => {
    mockRequireBroker.mockResolvedValue({
      user: { id: 'broker-deliv-1' },
      role: 'broker',
      error: null,
    });
    const insertedEvents: Array<Record<string, unknown>> = [];
    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'activity_events') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                order: () => ({
                  limit: async () => ({ data: insertedEvents }),
                }),
              }),
            }),
          }),
          insert: async (row: Record<string, unknown>) => {
            insertedEvents.push({
              ...row,
              id: `ev-${insertedEvents.length + 1}`,
              created_at: new Date().toISOString(),
            });
            return { error: null };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null }),
            neq: () => ({
              order: () => ({
                limit: async () => ({ data: [] }),
              }),
            }),
          }),
          neq: () => ({
            order: () => ({
              limit: async () => ({ data: [] }),
            }),
          }),
        }),
      };
    });

    const res = await summaryPATCH(
      new NextRequest('http://localhost:3000/api/broker/workspace/summary', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'log_dealcard_delivery',
          buildingId: 'bld-deliv-1',
          channel: 'kakao',
          recipientNote: '박대표님 전달',
        }),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.deliveryLog?.recipientNote).toBe('박대표님 전달');

    // Status badge semantics: published without delivery log -> 발행됨, with delivery log -> 전달 기록됨
    const publishedStatus = describeDealCardStatus({
      id: 'bld-deliv-1',
      title: '강남구 역삼동 근생',
      region: '강남구 역삼동',
      use: '근린생활시설',
      priceBand: '90~100억',
      status: 'sent',
      updatedAt: new Date().toISOString(),
      card4: {
        headline: '역세권 만실 근생',
        posture: 'income',
        region: '강남구 역삼동',
        use: '근린생활시설',
        area: '연면적 200평 이상 300평 미만',
        priceBand: '90~100억',
        points: ['역 도보 3분', '만실 운영', '코너 입지'],
        provenance: { points: ['public', 'broker', 'ai'] },
        card4_version: 1,
      },
    });
    expect(publishedStatus.simpleStatus.label).toBe('고객 공개 중');

    const deliveredStatus = describeDealCardStatus({
      id: 'bld-deliv-1',
      title: '강남구 역삼동 근생',
      region: '강남구 역삼동',
      use: '근린생활시설',
      priceBand: '90~100억',
      status: 'sent',
      deliveryLogs: [{ loggedAt: new Date().toISOString(), recipientNote: '박대표님 전달' }],
      updatedAt: new Date().toISOString(),
      card4: {
        headline: '역세권 만실 근생',
        posture: 'income',
        region: '강남구 역삼동',
        use: '근린생활시설',
        area: '연면적 200평 이상 300평 미만',
        priceBand: '90~100억',
        points: ['역 도보 3분', '만실 운영', '코너 입지'],
        provenance: { points: ['public', 'broker', 'ai'] },
        card4_version: 1,
      },
    });
    expect(deliveredStatus.simpleStatus.label).toBe('전달 기록됨');

    // Missing target check in GET summary
    const getRes = await summaryGET(
      new NextRequest('http://localhost:3000/api/broker/workspace/summary?buildingId=nonexistent-999'),
    );
    const getJson = await getRes.json();
    expect(getJson.missingTarget).toEqual({
      kind: 'dealcard',
      id: 'nonexistent-999',
      reason: 'not_found',
    });
  });

  it('[DEAL-18] evaluateDealCardReadiness & resolvePublicDealCardArea match across policies', () => {
    const card4: Card4Data = {
      headline: '성수동 코너 빌딩',
      posture: 'value_add',
      region: '성동구 성수동',
      use: '신축부지',
      area: '토지 90평',
      gfaPyung: 210,
      landAreaPyung: 90,
      disclosurePolicy: { regionLevel: 'gu', areaMode: 'band' },
      priceBand: '100~110억',
      points: ['성수역 도보 5분', '코너 부지', '개발 여력 우수'],
      provenance: { points: ['public', 'broker', 'ai'] },
      card4_version: 1,
    };
    expect(resolvePublicDealCardArea(card4)).toBe('토지 50평 이상 100평 미만');
    expect(evaluateDealCardReadiness(card4).isReady).toBe(true);

    const hiddenCard: Card4Data = {
      ...card4,
      area: '',
      disclosurePolicy: { areaMode: 'hidden' },
    };
    expect(resolvePublicDealCardArea(hiddenCard)).toBe('별도 문의');
    expect(evaluateDealCardReadiness(hiddenCard).isReady).toBe(true);
  });

  it('[Guardrails] zero <14px classes, directional words, or 소식지 in upgraded DealCard UI files', () => {
    const files = [
      'src/app/(broker)/broker/w/dealcards/page.tsx',
      'src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx',
      'src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx',
      'src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx',
      'src/components/broker/deal-card/Card4ConfirmCard.tsx',
      'src/components/broker/deal-card/PairedMemoTopCard.tsx',
      'src/components/broker/deal-card/PreSendConfirmationSheet.tsx',
      'src/components/broker/deal-card/KakaoBubblePreview.tsx',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');
      expect(src.match(/\btext-xs\b|\btext-\[(?:9|10|11|12|13)px\]/g), `${rel} <14px`).toBeNull();
      expect(src.match(/소식지/g), `${rel} 소식지`).toBeNull();
      expect(src.match(/좌측|우측|오른쪽|왼쪽/g), `${rel} directional words`).toBeNull();
    }
  });
});
