import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateUnifiedPublishGate,
  filterPoolForExternalLlmInput,
} from '@/domain/magazine/publish-rights-gate';
import { extractStructuredFactAtoms } from '@/domain/magazine/fact-atoms';
import { loadCadenceDigestContextFromDb } from '@/domain/magazine/external-news-loader';
import {
  buildSafeFactAtomFallbackBrief,
  ensureFactAtomsOnPool,
} from '@/domain/magazine/newsroom-engine';
import { aiCommentRequestSchema } from '@/lib/magazine/ai-comment-schema';
import { aiNewsClusterRequestSchema } from '@/app/api/broker/studio/ai-news-cluster/route';
import { normalizeMonthlyPairId } from '@/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types';
import { buildOgImageUrl } from '@/lib/magazine/share-urls';
import {
  extractPreferredCadenceFromProfile,
  hydrateEditionForOutboundEmail,
  loadSentTodaySubscriberIds,
  mergeHydratedEdition,
  renderFor,
  type RunContext,
} from '@/domain/magazine/send-batch';
import { evaluateGate } from '@/domain/magazine/send-gate';
import type { MagazineDbClient } from '@/domain/magazine/types';

function makeMockDb(tableRows: Record<string, unknown[]>): MagazineDbClient {
  return {
    from(table: string) {
      const rows = tableRows[table] ?? [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        in: () => chain,
        eq: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      return chain;
    },
  } as unknown as MagazineDbClient;
}

describe('Newsletter 5-Track Audit Remediation Regression Suite', () => {
  describe('Track 3: Copyright Firewall Fail-Closed & Verbatim Gate', () => {
    it('strips raw summary Fail-Closed when licenseKind is omitted on press articles', () => {
      const rawPressText =
        '서울 강남구 테헤란로 핵심 오피스 빌딩이 국내 대형 자산운용사에 약 2700억원 규모로 매각됐다고 복수의 업계 관계자가 밝혔다.';
      const filtered = filterPoolForExternalLlmInput([
        {
          id: 'unlabeled-press',
          title: '강남 오피스 매각 체결',
          summary: rawPressText,
          source: '한국경제',
          url: 'https://www.hankyung.com/article/20261214',
        },
      ]);
      expect(filtered).toHaveLength(1);
      expect(filtered[0].summary).toBe('');
      expect(filtered[0].llmFactOnly).toBe(true);
      expect((filtered[0] as Record<string, unknown>).licenseKind).toBe('publisher_link_only');
    });

    it('preserves structured Fact-Atoms for unlabeled press item and allows official .go.kr raw summary', () => {
      const atoms = extractStructuredFactAtoms({
        title: '서울시 논현동 20층 업무복합시설 수정가결',
        summary: '서울시 도시건축공동위원회가 논현동 20층 업무복합시설 지구단위계획을 수정가결했다.',
        source: '매일경제',
        url: 'https://www.mk.co.kr/news/1',
      });
      const filtered = filterPoolForExternalLlmInput([
        {
          id: 'press-with-atoms',
          title: '서울시 논현동 20층 업무복합시설 수정가결',
          summary: '원문 문장 그대로 복제되면 안 되는 기사 요약 텍스트입니다.',
          source: '매일경제',
          url: 'https://www.mk.co.kr/news/1',
          factAtoms: atoms,
        },
        {
          id: 'gov-official',
          title: '국토부 상업용 부동산 공시 보도자료',
          summary: '국토교통부는 전국 상업용 부동산 실거래 통계를 공개했습니다.',
          source: '국토교통부',
          url: 'https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=1',
        },
      ]);
      expect(filtered).toHaveLength(2);
      expect(filtered[0].summary).toContain('핵심사건=');
      expect(filtered[0].summary).not.toContain('원문 문장 그대로');
      expect(filtered[0].llmFactOnly).toBe(true);
      expect(filtered[1].summary).toContain('국토교통부는 전국 상업용 부동산');
      expect(filtered[1].llmFactOnly).toBeUndefined();
    });

    it('blocks publish (422) when generated issue copies 10+ consecutive tokens verbatim from press sourceExcerpts', () => {
      const verbatimSentence =
        '서울 강남구 수서동 로즈데일빌딩의 오피스 및 상가 부문이 약 2700억원 규모의 거래로 국내 자산운용사에 최종 매각됐다고 업계가 전했다';
      const gate = evaluateUnifiedPublishGate({
        cadence: 'weekly',
        content: {
          kind: 'weekly',
          headline: '강남권 오피스 거래 재개',
          briefing: '강남권 오피스 거래가 활발합니다.',
          unitIssues: [
            {
              id: 'issue-1',
              title: '수서 오피스 매각 완료',
              brief: `${verbatimSentence}. 매수자는 금리 조건을 확인해야 합니다.`,
              what: '독립 사실 메모 있음',
            },
          ],
        },
        sourceExcerpts: [
          {
            id: 'src-1',
            source: '매일경제',
            summary: verbatimSentence,
            licenseKind: 'publisher_link_only',
          },
        ],
      });
      expect(gate.passed).toBe(false);
      expect(gate.httpStatus).toBe(422);
      expect(gate.hardBlocks.some((b) => b.includes('직복제'))).toBe(true);
    });
  });

  describe('Track 2: Rollup Tables Un-Dead-Ending & Cron KST Alignment', () => {
    it('reads SQL RPC snake_case tx_series, macro_series, and rental_series from monthly_market_snapshots', async () => {
      const db = makeMockDb({
        monthly_market_snapshots: [
          {
            ym: '2026-10',
            region_key: 'ybd',
            is_provisional: false,
            tx_series: [
              { ym: '2026-11', tx_count: 2, gfa_median_manwon: 2600, is_provisional: true },
              { ym: '2026-10', tx_count: 6, gfa_median_manwon: 2528, is_provisional: false },
            ],
            macro_series: [
              { provider: 'bok_ecos', series_code: 'BOK_CORP_LOAN_NEW', period_label: '2026-10', value: 4.55 },
              { provider: 'bok_ecos', series_code: 'BOK_BASE_RATE', period_label: '2026-11', value: 3.25 },
            ],
            rental_series: [
              {
                provider: 'reb_rone',
                series_code: 'RONE_OFFICE_VACANCY',
                region_key: 'ybd',
                period_label: '2026 Q3',
                value: 1.19,
              },
            ],
            top_events: [{ eventClusterId: 'evt-ybd-1', coverageCount: 3 }],
          },
        ],
      });

      const ctx = await loadCadenceDigestContextFromDb(db, {
        cadence: 'monthly',
        preferredRegions: ['여의도·영등포'],
      });
      expect(ctx.summaryLines.some((l) => l.includes('2026-10') && l.includes('6건') && l.includes('2,528만 원'))).toBe(true);
      expect(ctx.summaryLines.some((l) => l.includes('4.55%') && l.includes('3.25%'))).toBe(true);
      expect(ctx.summaryLines.some((l) => l.includes('1.19%'))).toBe(true);
      expect(ctx.multiSourceClusterIds).toContain('evt-ybd-1');
    });

    it('reads weekly_market_digests tx_summary, research_highlights, and auction_summary', async () => {
      const db = makeMockDb({
        weekly_market_digests: [
          {
            week_label: 'W50-2026',
            region_key: 'gbd',
            tx_summary: { txCount14d: 11, medianGfaPriceManwonPerPyeong: 4820 },
            top_events: [{ eventClusterId: 'evt-gbd-2', coverageCount: 4 }],
            research_highlights: [{ institution: 'CBRE', title: '2026년 4분기 서울 오피스 시장 동향' }],
            auction_summary: [{ address: '서울 강남구 역삼동 근린시설', minimumBidEok: 145.5, discountPct: 20 }],
          },
        ],
      });

      const ctx = await loadCadenceDigestContextFromDb(db, {
        cadence: 'weekly',
        preferredRegions: ['강남·서초'],
      });
      expect(ctx.summaryLines.some((l) => l.includes('11건 체결') && l.includes('4,820만 원'))).toBe(true);
      expect(ctx.summaryLines.some((l) => l.includes('CBRE'))).toBe(true);
      expect(ctx.summaryLines.some((l) => l.includes('145.5억 원'))).toBe(true);
      expect(ctx.multiSourceClusterIds).toContain('evt-gbd-2');
    });

    it('schedules monthly-snapshot-rollup on exact KST 1st/15th/28th (0 0 1,15,28 * * UTC)', () => {
      const vercelCfg = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'),
      ) as { crons: Array<{ path: string; schedule: string }> };
      const monthlyCron = vercelCfg.crons.find((c) => c.path === '/api/cron/monthly-snapshot-rollup');
      expect(monthlyCron?.schedule).toBe('0 0 1,15,28 * *');
    });
  });

  describe('Track 1: Unified Newsroom Engine & Schema Parity', () => {
    it('builds copyright-safe fact-atom fallback without echoing raw press prose and respects audienceRole', () => {
      const rawPress =
        '언론사가 독창적으로 작성한 장문의 비유 표현이 포함된 기사 본문 원문 텍스트입니다.';
      const buyerBrief = buildSafeFactAtomFallbackBrief(
        {
          title: '강남권 오피스 10월 거래 2조3,000억 원 초과',
          summary: rawPress,
          source: '매일경제',
          licenseKind: 'publisher_link_only',
        },
        'buyer',
      );
      const ownerBrief = buildSafeFactAtomFallbackBrief(
        {
          title: '강남권 오피스 10월 거래 2조3,000억 원 초과',
          summary: rawPress,
          source: '매일경제',
          licenseKind: 'publisher_link_only',
        },
        'owner',
      );
      expect(buyerBrief).not.toContain('독창적으로 작성한 장문의 비유');
      expect(buyerBrief).toContain('매입');
      expect(ownerBrief).toContain('보유 건물');
    });

    it('preserves copyright metadata in ai-news-cluster schema and full DealBridge options in ai-comment schema', () => {
      const clusterParsed = aiNewsClusterRequestSchema.safeParse({
        cadence: 'weekly',
        audienceRole: 'owner',
        excludeEventClusterIds: ['evt-prev-1'],
        articles: [
          {
            title: '강남 오피스 거래 증가',
            summary: '요약',
            licenseKind: 'publisher_link_only',
            eventClusterId: 'evt-new-1',
            factAtoms: { version: 1, eventType: '실거래·시장 통계' },
          },
        ],
      });
      expect(clusterParsed.success).toBe(true);
      if (clusterParsed.success) {
        expect(clusterParsed.data.articles?.[0]?.licenseKind).toBe('publisher_link_only');
        expect(clusterParsed.data.articles?.[0]?.eventClusterId).toBe('evt-new-1');
        expect(clusterParsed.data.excludeEventClusterIds).toEqual(['evt-prev-1']);
      }

      const commentParsed = aiCommentRequestSchema.safeParse({
        comment: '여의도 오피스 연면적 1,850평',
        gfaPyung: 1850,
        isCaGatedPrimeAsset: true,
        audienceRole: 'owner',
        sourceContext: '지상층 임대, 지하층 미확인',
        maxChars: 90,
      });
      expect(commentParsed.success).toBe(true);
      if (commentParsed.success) {
        expect(commentParsed.data.gfaPyung).toBe(1850);
        expect(commentParsed.data.isCaGatedPrimeAsset).toBe(true);
        expect(commentParsed.data.audienceRole).toBe('owner');
        expect(commentParsed.data.maxChars).toBe(90);
      }

      const enriched = ensureFactAtomsOnPool([
        { id: '1', title: '논현동 20층 수정가결', summary: '서울시 위원회가 20층 계획을 수정가결했다.', source: '매일경제' },
      ]);
      expect(enriched[0].licenseKind).toBe('publisher_link_only');
      expect(enriched[0].factAtoms?.version).toBe(1);
      expect(enriched[0].eventClusterId).toBeTruthy();
    });
  });

  describe('Track 4: Monthly Email Hydration, reb_core3, OG edition & ConsentDate', () => {
    it('hydrates monthlyCharts series/readingGuide, monthlyDashboard, taxClinic, issueSerialNumber, publishedAtYmd, camelCase showMarketTempBadge', async () => {
      const db = makeMockDb({
        magazine_editions: [
          {
            title: '2026년 12월호',
            edition_type: 'monthly',
            market_temp: '관망',
            content: {
              headline: '영등포 통건물 연면적 평당가 2,528만 원',
              showMarketTempBadge: true,
              issueSerialNumber: 12,
              unitIssues: [
                {
                  title: '여의도 오피스 공실 1.19%',
                  brief: '서울 최저 수준입니다.',
                  source: '한국부동산원',
                  publishedAt: '2026-12-10T09:00:00+09:00',
                },
              ],
              monthlyCharts: [
                {
                  title: '영등포구 통건물 평당가',
                  chartType: 'molit_tx_median',
                  unit: '만원/평',
                  highlightMetric: { value: '2,528만원', label: '10월 중앙값', deltaText: '-3.1%' },
                  authorityLabel: '국토교통부 실거래가',
                  asOf: '2026-10 기준',
                  readingGuide: '최근 6개월 통건물 실거래 기준입니다.',
                  series: [
                    { label: '9월', value: 2610, secondaryLabel: '8건' },
                    { label: '10월', value: 2528, secondaryLabel: '6건' },
                  ],
                },
              ],
              monthlyDashboard: {
                checklistRows: [
                  { categoryLabel: '금리·금융', status: '주의', summaryText: '기업대출금리 4.55%', metricValue: '4.55%' },
                ],
              },
              tax_clinic: {
                title: '상속·증여세 체크',
                summary: '사전 증여 평가기간을 확인하세요.',
                checkPoints: ['평가기간 6개월 확인'],
              },
            },
          },
        ],
      });

      const hydrated = await hydrateEditionForOutboundEmail(db, '11111111-1111-4111-8111-111111111111');
      expect(hydrated.showMarketTempBadge).toBe(true);
      expect(hydrated.issueSerialNumber).toBe(12);
      expect(hydrated.topNews?.[0]?.publishedAtYmd).toBe('2026-12-10');
      expect(hydrated.monthlyCharts?.[0]?.readingGuide).toContain('6개월');
      expect(hydrated.monthlyCharts?.[0]?.series).toHaveLength(2);
      expect(hydrated.monthlyCharts?.[0]?.series?.[1]).toEqual({
        label: '10월',
        value: '2,528 만원/평',
        secondary: '6건',
      });
      expect(hydrated.monthlyDashboard?.checklistRows).toHaveLength(1);
      expect(hydrated.taxClinic?.title).toBe('상속·증여세 체크');

      const merged = mergeHydratedEdition(
        { title: '', headline: '', marketTemp: '', date: '2026-12-14', url: 'https://credeal.net/magazine/b/2026-12-14' },
        hydrated,
        { preferHydrated: true },
      );
      expect(merged.monthlyDashboard?.checklistRows).toHaveLength(1);
      expect(merged.taxClinic?.title).toBe('상속·증여세 체크');
      expect(merged.issueSerialNumber).toBe(12);
    });

    it('propagates marketing_consent_at into rendered email HTML and preserves reb_core3 & OG edition param', () => {
      expect(normalizeMonthlyPairId('reb_core3')).toBe('reb_core3');
      expect(
        buildOgImageUrl({
          baseUrl: 'https://credeal.net',
          slug: 'kim-broker',
          date: '2026-12-14',
          editionId: 'ed-uuid-123',
        }),
      ).toBe('https://credeal.net/api/og/magazine?brokerId=kim-broker&date=2026-12-14&edition=ed-uuid-123');

      const ctx: RunContext = {
        supabase: makeMockDb({}),
        broker: {
          slug: 'kim-broker',
          userId: 'u-1',
          senderName: '김중개',
          officeName: '강남빌딩중개법인',
          senderContact: '02-555-1234',
          senderAddress: '서울 강남구 테헤란로 1',
          officeRegNumber: '11680-2020-00001',
        },
        kind: 'weekly',
        editionKey: 'kim-broker:2026-12-14:monthly',
        editionId: '11111111-1111-4111-8111-111111111111',
        baseUrl: 'https://credeal.net',
        edition: {
          title: '2026년 12월호',
          headline: '강남권 오피스 결산',
          marketTemp: '관망',
          date: '2026-12-14',
          cadence: 'monthly',
          issueSerialNumber: 7,
          url: 'https://credeal.net/magazine/kim-broker/2026-12-14',
        },
        kakaoTemplateId: 'TPL_1',
      };
      const rendered = renderFor(
        ctx,
        {
          sub: {
            id: 'sub-1',
            subscriber_email: 'reader@example.com',
            subscriber_name: '홍길동',
            marketing_consent_at: '2026-11-20T09:00:00+09:00',
          },
          channel: 'email',
        },
        'https://credeal.net/unsubscribe?token=abc',
      );
      expect(rendered.body).toContain('2026년 11월 20일');
      expect(rendered.subject).toContain('제7호');
    });
  });

  describe('Track 5: Compliance P0 Send-Gate 3-Way Repair', () => {
    it('extracts preferredCadence and enforces CADENCE_DOWNGRADED & ALREADY_SENT_TODAY in evaluateGate', () => {
      process.env.MAGAZINE_SEND_ENABLED = 'true';
      expect(extractPreferredCadenceFromProfile({ preferredCadence: 'monthly' })).toBe('monthly');
      expect(extractPreferredCadenceFromProfile({ preferred_cadence: 'WEEKLY' })).toBe('weekly');
      expect(extractPreferredCadenceFromProfile({ preferredCadence: 'invalid' })).toBeNull();

      const baseRendered = {
        subject: '(광고) 주간 브리핑',
        body: '<p>본문</p>',
        hasAdLabel: true,
        hasUnsubscribeLink: true,
        senderName: '김중개',
        senderContact: '02-555-1234',
      };
      const baseSub = {
        id: 'sub-1',
        subscriber_email: 'buyer@example.com',
        channel: 'email',
        status: 'active',
        marketing_consent_at: '2026-10-01T09:00:00+09:00',
        confirm_status: 'confirmed',
      };
      const daytimeKst = new Date('2026-12-14T02:00:00Z'); // 11:00 KST

      // monthly-only subscriber blocked on daily & weekly, allowed on monthly
      expect(
        evaluateGate(
          {
            subscriber: { ...baseSub, preferred_cadence: 'monthly' },
            channel: 'email',
            editionKey: 'b:2026-12-14:daily',
            brokerId: 'b',
            kind: 'weekly',
            cadence: 'daily',
            rendered: baseRendered,
          },
          daytimeKst,
          true,
        )?.blocked,
      ).toBe('CADENCE_DOWNGRADED');

      expect(
        evaluateGate(
          {
            subscriber: { ...baseSub, preferred_cadence: 'monthly' },
            channel: 'email',
            editionKey: 'b:2026-12-14:monthly',
            brokerId: 'b',
            kind: 'weekly',
            cadence: 'monthly',
            rendered: baseRendered,
          },
          daytimeKst,
          true,
        ),
      ).toBeNull();

      // already sent another edition today KST -> ALREADY_SENT_TODAY
      expect(
        evaluateGate(
          {
            subscriber: { ...baseSub, sent_today_kst: true },
            channel: 'email',
            editionKey: 'b:2026-12-14:weekly',
            brokerId: 'b',
            kind: 'weekly',
            cadence: 'weekly',
            rendered: baseRendered,
          },
          daytimeKst,
          true,
        )?.blocked,
      ).toBe('ALREADY_SENT_TODAY');
    });

    it('loadSentTodaySubscriberIds flags different-edition sends today KST while excluding same editionId', async () => {
      const now = new Date('2026-12-14T05:00:00Z'); // 2026-12-14 14:00 KST
      const db = makeMockDb({
        magazine_dispatch_logs: [
          {
            subscriber_id: 'sub-other-edition',
            edition_id: 'ed-morning-daily',
            status: 'sent',
            created_at: '2026-12-14T08:30:00+09:00',
          },
          {
            subscriber_id: 'sub-same-edition',
            edition_id: 'ed-current-weekly',
            status: 'sent',
            created_at: '2026-12-14T10:00:00+09:00',
          },
          {
            subscriber_id: 'sub-yesterday',
            edition_id: 'ed-yesterday',
            status: 'sent',
            created_at: '2026-12-13T18:00:00+09:00',
          },
        ],
      });
      const sentSet = await loadSentTodaySubscriberIds(db, ['kim-broker'], now, 'ed-current-weekly');
      expect(sentSet.has('sub-other-edition')).toBe(true);
      expect(sentSet.has('sub-same-edition')).toBe(false);
      expect(sentSet.has('sub-yesterday')).toBe(false);
    });
  });
});
