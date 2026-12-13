// @vitest-environment jsdom
/**
 * useEditionAutosave — 저장 실패 후 복구 (골든 Part1 9-5 / 9-5b 회귀)
 *  - 실패 → 내용을 저장본과 같게 되돌리면 '저장 실패' 가 풀린다(무한 루프 없이)
 *  - 실패 → 다시 시도 성공 → '저장됨'
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { useEditionAutosave, type UseEditionAutosaveResult } from '@/components/magazine-editor/useEditionAutosave';
import { AUTOSAVE_DEBOUNCE_MS } from '@/lib/magazine/edition-save';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let latest: UseEditionAutosaveResult | null = null;
let renders = 0;

function Harness({ signature }: { signature: string }) {
  renders += 1;
  latest = useEditionAutosave({
    editionId: 'ed-1',
    ready: true,
    enabled: true,
    signature,
    getPayload: () => ({}) as never,
    initialUpdatedAt: '2026-01-01T00:00:00Z',
  });
  return null;
}

describe('useEditionAutosave — 실패 복구', () => {
  let root: Root;
  let el: HTMLElement;
  let patchResults: Array<{ ok: boolean; status: number }>;
  let patchCalls: number;

  beforeEach(() => {
    vi.useFakeTimers();
    latest = null;
    renders = 0;
    patchCalls = 0;
    patchResults = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        patchCalls += 1;
        const r = patchResults.shift() ?? { ok: true, status: 200 };
        return {
          ok: r.ok,
          status: r.status,
          json: async () => (r.ok ? { edition: { updated_at: `2026-01-01T00:00:0${patchCalls}Z` } } : { error: { code: 'internal' } }),
        } as unknown as Response;
      }),
    );
    el = document.createElement('div');
    document.body.appendChild(el);
    root = createRoot(el);
  });

  afterEach(() => {
    act(() => root.unmount());
    el.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function render(sig: string) {
    await act(async () => {
      root.render(React.createElement(Harness, { signature: sig }));
    });
  }
  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('실패 후 되돌려도 error 는 유지(다시 시도 버튼 유지) — 재시도하면 요청 없이 풀린다', async () => {
    await render('A'); // 기준선
    patchResults.push({ ok: false, status: 500 });
    await render('B');
    await advance(AUTOSAVE_DEBOUNCE_MS + 50);
    expect(latest?.status).toBe('error');
    expect(patchCalls).toBe(1);

    const before = renders;
    await render('A'); // 저장본과 같게 되돌림
    expect(latest?.status).toBe('error'); // 골든: 다시 시도 버튼이 남아 있어야 한다
    await advance(100);
    expect(renders - before).toBeLessThan(8); // 무한 렌더 루프 없음
    await act(async () => {
      await latest!.saveNow();
    });
    expect(latest?.status).toBe('saved');
    expect(latest?.errorKind).toBeNull();
    expect(latest?.errorMessage).toBeNull();
    expect(patchCalls).toBe(1);
  });

  it('변경 직후(dirty) 저장본과 같게 되돌리면 dirty 가 풀린다', async () => {
    await render('A');
    await render('B');
    expect(latest?.status).toBe('dirty');
    await render('A');
    expect(latest?.status).toBe('saved');
    expect(patchCalls).toBe(0);
  });

  it('실패 후 다시 시도하면 저장되고 saved 가 된다', async () => {
    await render('A');
    patchResults.push({ ok: false, status: 500 });
    await render('B');
    await advance(AUTOSAVE_DEBOUNCE_MS + 50);
    expect(latest?.status).toBe('error');

    await act(async () => {
      await latest!.saveNow();
    });
    expect(patchCalls).toBe(2);
    expect(latest?.status).toBe('saved');
    expect(latest?.errorKind).toBeNull();
  });

  it('되돌린 뒤 error 상태에서 다시 시도해도 저장 요청 없이 saved', async () => {
    await render('A');
    patchResults.push({ ok: false, status: 500 });
    await render('B');
    await advance(AUTOSAVE_DEBOUNCE_MS + 50);
    expect(latest?.status).toBe('error');
    await render('A');
    await act(async () => {
      await latest!.saveNow();
    });
    expect(patchCalls).toBe(1);
    expect(latest?.status).toBe('saved');
  });
});


describe('W03 Draft Isolation, Generation Guards, Stale In-Flight & 409 Conflict Recovery', () => {
  let root: Root | null = null;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('W03 Case 1: 후보 기사/차트 갱신만 있고 userEditGeneration이 증가하지 않으면 3s·30s·포커스 후에도 저장 호출 0건', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ edition: { updated_at: '2026-12-13T10:00:00Z' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const { useNewsletterServerDraftSync } = await import(
      '@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterServerDraftSync'
    );

    let latestStatus = 'idle';
    let latestGen = 0;

    function SyncHarness({
      headline,
      unitCount,
      userEditGeneration,
      hasUserEdited,
    }: {
      headline: string;
      unitCount: number;
      userEditGeneration: number;
      hasUserEdited: boolean;
    }) {
      const sync = useNewsletterServerDraftSync({
        hydrated: true,
        hasUserEdited,
        userEditGeneration,
        editionId: '11111111-1111-4111-8111-111111111111',
        brokerId: 'broker-1',
        isPublished: false,
        cadence: 'weekly',
        effectiveSlotSlug: 'weekly-2026-12-13',
        issueDateStr: '2026-12-13',
        headline,
        summary: '',
        briefingTitle: '',
        briefingBody: '초기 원고',
        regionFocus: '강남구',
        marketTemp: null,
        toneStance: 'neutral',
        showMarketTempBadge: false,
        monthlyRegion: 'gangnam',
        monthlyPairId: 'tx_count_price',
        monthlyCharts: [],
        selectedDealIds: [],
        dealComments: {},
        unitIssues: Array.from({ length: unitCount }, (_, i) => ({
          id: `iss-${i}`,
          title: `이슈 ${i + 1}`,
          brief: '요약 본문',
          channel: 'molit' as const,
          memoTone: 'amber' as const,
        })),
        preferredRegions: ['강남구'],
        preferredChannels: ['molit'],
        sections: [],
        targetSegment: 'all',
        initialUpdatedAt: '2026-12-13T09:00:00Z',
      });
      latestStatus = sync.status;
      latestGen = userEditGeneration;
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <SyncHarness headline="서버 제목" unitCount={1} userEditGeneration={0} hasUserEdited={false} />,
      );
    });

    // 백그라운드 후보/통계 갱신 시그니처 변화 (userEditGeneration=0 유지)
    await act(async () => {
      root!.render(
        <SyncHarness headline="서버 제목" unitCount={2} userEditGeneration={0} hasUserEdited={false} />,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(35_000);
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(['idle', 'saved']).toContain(latestStatus);

    // 명시적 사용자 편집(userEditGeneration=1) 후에만 저장, 이후 후보만 바뀌어도(gen=1 유지) 추가 저장 없음
    await act(async () => {
      root!.render(
        <SyncHarness headline="사용자가 수정한 제목" unitCount={2} userEditGeneration={1} hasUserEdited />,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 100);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(latestGen).toBe(1);

    await act(async () => {
      root!.render(
        <SyncHarness headline="사용자가 수정한 제목" unitCount={3} userEditGeneration={1} hasUserEdited />,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(35_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('W03 Case 2: W1 뉴스·AI·차트 요청 중 M1으로 전환하면 늦게 도착한 W1 응답을 폐기한다', async () => {
    let resolveDelayedNews!: (res: Response) => void;
    const delayedNewsPromise = new Promise<Response>((resolve) => {
      resolveDelayedNews = resolve;
    });
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/broker/magazine/monthly-stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              liveDbAvailable: true,
              txCompletenessStatus: 'complete',
              charts: [
                {
                  id: 'm1-chart',
                  title: '강남구 월간 매매',
                  region: '강남구',
                  metric: '매매건수',
                  highlightValue: '42건',
                  buyerImplication: 'M1 실측 데이터',
                  series: [{ label: '11월', value: 42 }],
                  sourceLabel: '국토부 실거래가',
                  sourceMode: 'live_db',
                  completenessStatus: 'complete',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return delayedNewsPromise;
    });
    vi.stubGlobal('fetch', fetchMock);

    const { useNewsletterCurationAndCharts } = await import(
      '@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterCurationAndCharts'
    );

    const editionGenRef = { current: 1 };
    const userEditGenRef = { current: 0 };
    let unitIssuesState: Array<{ id: string; title: string; brief: string; channel: 'molit'; memoTone: 'amber' }> = [
      { id: 'm1-issue', title: 'M1 기존 원고 이슈', brief: '보존 대상', channel: 'molit', memoTone: 'amber' },
    ];
    let newsPoolState: Array<{ id: string }> = [];
    let latestHandleRefresh!: (channel: 'molit', opts?: { backgroundMount?: boolean }) => Promise<void>;

    function CurationHarness({ editionId, cadence }: { editionId: string; cadence: 'weekly' | 'monthly' }) {
      const [unitIssues, setUnitIssues] = React.useState(unitIssuesState);
      const [newsPool, setNewsPool] = React.useState<any[]>([]);
      const [monthlyCharts, setMonthlyCharts] = React.useState<any[]>([]);
      const [, setMonthlyRegion] = React.useState<'gangnam'>('gangnam');
      const [, setMonthlyPairId] = React.useState<'tx_count_price'>('tx_count_price');
      const [, setMonthlyLiveDbAvailable] = React.useState(true);
      const [selectedDealIds, setSelectedDealIds] = React.useState<string[]>([]);
      const [, setDealComments] = React.useState<Record<string, string>>({});
      const [, setSections] = React.useState([{ id: 'news_curation', enabled: true }]);
      const [preferredRegions, setPreferredRegions] = React.useState(['강남구']);
      const [preferredChannels, setPreferredChannels] = React.useState<any[]>(['molit']);
      const [, setRegionFocus] = React.useState('강남구');
      const [, setPrevSnapshot] = React.useState<any>(null);
      const [savingPrefs, setSavingPrefs] = React.useState(false);
      const [isAi, setIsAi] = React.useState(false);
      const [, setSubs] = React.useState(0);
      const [, setHigh] = React.useState(0);
      const [, setBanner] = React.useState<any>(null);

      unitIssuesState = unitIssues;
      newsPoolState = newsPool;

      const hook = useNewsletterCurationAndCharts({
        editionId,
        editionGenerationRef: editionGenRef,
        userEditGenerationRef: userEditGenRef,
        cadence,
        issueYear: 2026,
        issueMonth: 12,
        monthlyRegion: 'gangnam',
        setMonthlyRegion,
        monthlyPairId: 'tx_count_price',
        setMonthlyPairId,
        monthlyCharts,
        setMonthlyCharts,
        setMonthlyLiveDbAvailable,
        deals: [],
        selectedDealIds,
        setSelectedDealIds,
        setDealComments,
        setSections,
        preferredRegions,
        setPreferredRegions,
        preferredChannels,
        setPreferredChannels,
        setRegionFocus,
        newsPool,
        setNewsPool,
        unitIssues: unitIssues as any,
        setUnitIssues: setUnitIssues as any,
        previousIssuesSnapshot: null,
        setPreviousIssuesSnapshot: setPrevSnapshot,
        savingPrefs,
        setSavingPrefs,
        isAiClustering: isAi,
        setIsAiClustering: setIsAi,
        toneStance: 'neutral',
        setSubscriberCount: setSubs,
        setHighInterestCount: setHigh,
        setStatusBanner: setBanner,
        persistLocalDraft: vi.fn(),
      });
      latestHandleRefresh = hook.handleRefreshLiveChannel;
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(<CurationHarness editionId="ed-w1" cadence="weekly" />);
    });

    // W1 뉴스 수집 시작
    const inflight = latestHandleRefresh('molit', { backgroundMount: true });

    // 응답 전 M1 월간호로 전환
    editionGenRef.current = 2;
    await act(async () => {
      root!.render(<CurationHarness editionId="ed-m1" cadence="monthly" />);
    });

    // 늦게 도착한 W1 응답 resolve
    await act(async () => {
      resolveDelayedNews(
        new Response(
          JSON.stringify({
            ok: true,
            items: [
              {
                id: 'w1-stale-news',
                title: 'W1 낡은 뉴스',
                summary: 'M1에 섞이면 안 되는 기사',
                channel: 'molit',
                region: '강남구',
                publishedAt: '2026-12-10T09:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      await inflight;
    });

    expect(newsPoolState.some((n) => n.id === 'w1-stale-news')).toBe(false);
    expect(unitIssuesState.map((u) => u.title)).toEqual(['M1 기존 원고 이슈']);
  });

  it('W03 Case 3~5: 저장 중 추가 타이핑(B) 유지·409 비교용 currentEdition 보존·expected_updated_at 병합 저장 및 배너 전파', async () => {
    let resolveFirstSave!: (res: Response) => void;
    const firstSavePromise = new Promise<Response>((resolve) => {
      resolveFirstSave = resolve;
    });
    const fetchCalls: Array<{ body: Record<string, unknown> }> = [];
    let callIdx = 0;

    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      fetchCalls.push({ body: parsed });
      callIdx += 1;
      if (callIdx === 1) {
        return firstSavePromise;
      }
      if (callIdx === 2) {
        return new Response(
          JSON.stringify({
            error: { code: 'EDIT_CONFLICT', message: '다른 탭에서 먼저 수정됨' },
            currentUpdatedAt: 'T1',
            currentEdition: {
              id: 'ed-w03',
              title: '서버 최신 T1 원고',
              status: 'draft',
              updated_at: 'T1',
              content: { briefing_body_md: '서버 T1 본문' },
              field_note: null,
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ edition: { updated_at: 'T2' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    let resultRef!: UseEditionAutosaveResult;

    function AutosaveHarness({
      text,
      editGen,
    }: {
      text: string;
      editGen: number;
    }) {
      resultRef = useEditionAutosave({
        editionId: 'ed-w03',
        ready: true,
        enabled: true,
        signature: text,
        userEditGeneration: editGen,
        initialUpdatedAt: 'T0',
        getPayload: () => ({ title: text }),
      });
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(<AutosaveHarness text="초기 A" editGen={0} />);
    });

    // A 입력 후 디바운스 실행 → 첫 번째 PATCH 비행 중
    await act(async () => {
      root!.render(<AutosaveHarness text="수정 A" editGen={1} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 50);
    });
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.body.expected_updated_at).toBe('T0');

    // 첫 번째 PATCH 비행 중 사용자가 B 타이핑
    await act(async () => {
      root!.render(<AutosaveHarness text="추가 수정 B" editGen={2} />);
    });

    // A 응답 도착 → B가 남아있으므로 saved 로 덮지 않고 dirty 유지
    await act(async () => {
      resolveFirstSave(
        new Response(JSON.stringify({ edition: { updated_at: 'T0-A' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    expect(resultRef.status).toBe('dirty');

    // B 디바운스 실행 → 다른 탭이 T1 저장한 409 EDIT_CONFLICT 발생
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 50);
    });
    expect(fetchCalls).toHaveLength(2);
    expect(resultRef.status).toBe('conflict');
    expect(resultRef.conflictInfo?.currentUpdatedAt).toBe('T1');
    expect(resultRef.conflictInfo?.currentEdition?.title).toBe('서버 최신 T1 원고');

    // 충돌 후 60초가 지나도 자동 재시도·덮어쓰기 호출 0건
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(fetchCalls).toHaveLength(2);

    // 사용자가 명시적 병합 저장 호출 → expected_updated_at: 'T1' 전달 후 1회 저장 완료
    let mergeOk = false;
    await act(async () => {
      mergeOk = await resultRef.saveWithExpectedUpdatedAt('T1');
    });
    expect(mergeOk).toBe(true);
    expect(fetchCalls).toHaveLength(3);
    expect(fetchCalls[2]?.body.expected_updated_at).toBe('T1');
    expect(resultRef.status).toBe('saved');
  });

  it('W03 Case 5b: useNewsletterServerDraftSync가 500·401·PUBLISHED_LOCKED 상태 배너를 누락 없이 전파한다', async () => {
    const { useNewsletterServerDraftSync } = await import(
      '@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterServerDraftSync'
    );

    const statusCodes = [500, 401, 403];
    let idx = 0;
    const fetchMock = vi.fn(async () => {
      const status = statusCodes[idx++] ?? 500;
      const body =
        status === 403
          ? { error: { code: 'PUBLISHED_LOCKED', message: '이미 발행된 호입니다.' } }
          : { error: { code: status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR', message: '오류' } };
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const banners: string[] = [];
    const statuses: string[] = [];
    let latestSyncStatus = 'idle';
    let saveNowFn!: () => Promise<boolean>;

    function BannerHarness({ gen }: { gen: number }) {
      const sync = useNewsletterServerDraftSync({
        hydrated: true,
        hasUserEdited: true,
        userEditGeneration: gen,
        editionId: '22222222-2222-4222-8222-222222222222',
        brokerId: 'broker-1',
        isPublished: false,
        cadence: 'weekly',
        effectiveSlotSlug: 'weekly-2026-12-13',
        issueDateStr: '2026-12-13',
        headline: '제목',
        summary: '',
        briefingTitle: '',
        briefingBody: `본문 ${gen}`,
        regionFocus: '강남구',
        marketTemp: null,
        toneStance: 'neutral',
        showMarketTempBadge: false,
        monthlyRegion: 'gangnam',
        monthlyPairId: 'tx_count_price',
        monthlyCharts: [],
        selectedDealIds: [],
        dealComments: {},
        unitIssues: [],
        preferredRegions: ['강남구'],
        preferredChannels: ['molit'],
        sections: [],
        targetSegment: 'all',
        initialUpdatedAt: 'T0',
        onSavingStatus: (st) => statuses.push(st),
        onStatusBanner: (b) => {
          if (b?.message) banners.push(b.message);
        },
      });
      latestSyncStatus = sync.status;
      saveNowFn = sync.saveNow;
      return null;
    }

    root = createRoot(container);
    await act(async () => {
      root!.render(<BannerHarness gen={0} />);
    });
    await act(async () => {
      root!.render(<BannerHarness gen={1} />);
    });
    await act(async () => {
      await saveNowFn();
    });
    await act(async () => {
      root!.render(<BannerHarness gen={2} />);
    });
    await act(async () => {
      await saveNowFn();
    });
    await act(async () => {
      root!.render(<BannerHarness gen={3} />);
    });
    await act(async () => {
      await saveNowFn();
    });

    expect(banners.some((m) => m.includes('임시 저장됨') || m.includes('서버에 다시 저장'))).toBe(true);
    expect(banners.some((m) => m.includes('로그인') || m.includes('권한'))).toBe(true);
    expect(latestSyncStatus).toBe('locked');
    expect(statuses).toContain('error');
    expect(banners.some((m) => m.includes('이미 공개'))).toBe(true);
  });
});
