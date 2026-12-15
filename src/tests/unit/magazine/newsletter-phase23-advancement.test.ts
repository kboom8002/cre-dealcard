import { describe, expect, it, vi } from 'vitest';
import {
  MONTHLY_REGION_PRESETS,
  normalizeMonthlyRegionKey,
} from '@/domain/magazine/monthly-stats-charts';
import {
  deduplicateWholeBuildingTxRows,
  hydrateMonthlyChartsFromRpcRows,
  REGION_SIGUNGU_CODES,
} from '@/domain/magazine/monthly-stats-hydration';
import { buildPublicDataCreStories } from '@/domain/magazine/public-data-stories';
import {
  inferPublisherFromUrl,
  OFFICIAL_PUBLIC_RSS_FEEDS,
  type NewsPoolItem,
} from '@/domain/magazine/news-channels';
import { parseRSSItems } from '@/domain/external/market-crawlers';
import { evaluateCreNewsworthiness } from '@/domain/magazine/newsworthiness-gate';
import {
  enrichPoolWithEventDossiers,
  synthesizeEventDossiers,
} from '@/domain/magazine/event-dossier';
import { filterPoolForExternalLlmInput } from '@/domain/magazine/publish-rights-gate';
import {
  createResendBatchCoalescer,
  sendEmailBatchProvider,
  type EmailSendInput,
} from '@/domain/magazine/send-providers';
import { finalizeNewsletterDealCommentSSOT } from '@/domain/magazine/deal-bridge-composer';
import {
  renderMagazineEmail,
  wrapKoreanUnitsNowrapHtml,
} from '@/domain/magazine/email-template';

describe('Newsletter Phase 2/3 Advancement (Packages A–D)', () => {
  describe('Package A — 7-Region Monthly Charts, Low-Sample 3M Supplement, and R-ONE QoQ Public Stories', () => {
    it('supports songpa_gangdong and bundang_pangyo natively without falling back to gbd', () => {
      expect(MONTHLY_REGION_PRESETS.map((p) => p.key)).toContain('songpa_gangdong');
      expect(MONTHLY_REGION_PRESETS.map((p) => p.key)).toContain('bundang_pangyo');
      expect(normalizeMonthlyRegionKey('잠실·송파·강동')).toBe('songpa_gangdong');
      expect(normalizeMonthlyRegionKey('분당·판교')).toBe('bundang_pangyo');
      expect(REGION_SIGUNGU_CODES.songpa_gangdong).toEqual(['11710', '11740']);
      expect(REGION_SIGUNGU_CODES.bundang_pangyo).toEqual(['41135']);
    });

    it('keeps low-sample single-month suppression while adding 3-month rolling reference in buyerImplication', () => {
      const charts = hydrateMonthlyChartsFromRpcRows({
        regionKey: 'songpa_gangdong',
        rpcRows: [
          { ym: '2026-07', tx_count: 5, gfa_sample_count: 5, land_sample_count: 5, gfa_median_manwon: 4800, land_median_manwon: 9500 },
          { ym: '2026-08', tx_count: 4, gfa_sample_count: 4, land_sample_count: 4, gfa_median_manwon: 5100, land_median_manwon: 9900 },
          { ym: '2026-09', tx_count: 3, gfa_sample_count: 3, land_sample_count: 3, gfa_median_manwon: 5000, land_median_manwon: 9700 },
          { ym: '2026-10', tx_count: 1, gfa_sample_count: 1, land_sample_count: 1, gfa_median_manwon: null, land_median_manwon: null },
        ],
      });
      const txChart = charts.find((c) => c.chartType === 'molit_tx_price_trend');
      expect(txChart).toBeDefined();
      expect(txChart?.regionKey).toBe('songpa_gangdong');
      const octPt = txChart?.series.find((s) => s.label.startsWith('10월'));
      expect(octPt?.secondaryValue).toBeUndefined();
      expect(octPt?.displaySecondary).toBe('표본 부족');
      expect(txChart?.buyerImplication).toContain('최근 3개월');
      expect(txChart?.buyerImplication).toContain('누적 거래는 8건');
      expect(txChart?.buyerImplication).not.toContain('5,050만 원/평');
      expect(REGION_SIGUNGU_CODES.seongsu).toEqual(['11200']);
    });

    it('enforces v8 R2 Tier-A guards: honest yield>=loan implication, negotiation leak strip, and sentence-safe email clipping', () => {
      const bbdCharts = hydrateMonthlyChartsFromRpcRows({
        regionKey: 'bundang_pangyo',
        audienceRole: 'owner',
        rpcRows: [
          { ym: '2026-10', tx_count: 1, gfa_sample_count: 1, land_sample_count: 1, gfa_median_manwon: null, land_median_manwon: null },
        ],
        bokLoanRates: [
          { ym: '2026-09', periodLabel: '2026.09', corporateLoanRatePct: 4.5 },
          { ym: '2026-10', periodLabel: '2026.10', corporateLoanRatePct: 4.55 },
        ],
      });
      const bokChart = bbdCharts.find((c) => c.chartType === 'bok_loan_rate_cap_spread');
      expect(bokChart?.buyerImplication).toContain('한국은행 기준금리');
      expect(bokChart?.buyerImplication).not.toContain('당사 참고 예시');
      expect(bokChart?.buyerImplication).not.toContain('충분히 감당');

      // v8 R4: 60일 롤링 동일 물건·동일 금액 실거래 중복 제거 (M3 36일 간격 / M4 29일 간격 재신고 검증)
      const dedupRes = deduplicateWholeBuildingTxRows([
        {
          sigungu_code: '41135',
          dong: '구미동',
          address: '성남시 분당구 구미동 2**',
          transaction_date: '2026-07-01',
          transaction_price: 6_500_000_000,
          building_area: 1347.96,
          land_area: 625.6,
          building_type: '일반',
        },
        {
          sigungu_code: '41135',
          dong: '구미동',
          address: '성남시 분당구 구미동 2**',
          transaction_date: '2026-07-30',
          transaction_price: 6_500_000_000,
          building_area: 1347.96,
          land_area: 625.6,
          building_type: '일반',
        },
      ]);
      expect(dedupRes.removedCount).toBe(1);
      expect(dedupRes.deduplicated).toHaveLength(1);
      expect(dedupRes.deduplicated[0].transaction_date).toBe('2026-07-30');

      const sanitizedDeal = finalizeNewsletterDealCommentSSOT(
        '천호동에서 지하철역까지 걸어서 갈 수 있는 근린생활시설입니다. 매매가 협의가 가능하며 세부 면적은 확인이 필요합니다.',
        {
          region: '강동구 천호동',
          sourceContext: '강동구 천호동 418-5 근생 꼬마빌딩 급매물건임다,, 천호역 도보권 매가 58억선 협의가능 (면적이나 임대내역은 건축물대장 확인 후 안내)',
          audienceRole: 'buyer',
        },
      );
      expect(sanitizedDeal).not.toContain('협의');
      expect(sanitizedDeal).toContain('건축물대장');
      expect(sanitizedDeal).toContain('임대차 자료');

      const email = renderMagazineEmail({
        brokerName: '판교밸리빌딩중개법인',
        brokerContact: '031-708-5540',
        unsubscribeUrl: 'https://www.credeal.net/api/magazine/unsubscribe?token=test',
        isAd: true,
        fontScale: 'xlarge',
        edition: {
          title: '분당·판교 상가·오피스 공실률 점검',
          headline: '• 10월 통건물 거래가 1건에 그쳤습니다.',
          date: '2026-12-14',
          cadence: 'monthly',
          url: 'https://www.credeal.net/magazine/demo/2026-12-14',
          monthlyCharts: [
            {
              title: '기업대출금리와 분당·판교 참고 수익률 비교',
              value: '연 4.55%',
              readingGuide: bokChart?.buyerImplication,
            },
          ],
          monthlyDashboard: {
            checklistRows: [
              { categoryLabel: '거래·가격', status: '엇갈림', summaryText: '분당구 통건물 10월 1건 체결.' },
              { categoryLabel: '세제', status: '소식 없음', summaryText: '이달에 기준을 바꿀 확정 소식이 없었습니다.' },
            ],
          },
        },
      });
      expect(email.html).not.toContain('…');
      expect(email.html).not.toContain('이달에 기준을 바꿀 확정 소식이 없었습니다');
      expect(email.html).not.toContain('[시세·거래]');
      expect(email.html).toContain('이달의 핵심 분야 요약');
    });

    it('generates CBD and Bundang/Pangyo R-ONE public stories with QoQ delta when 2+ quarters exist', async () => {
      const mockDb = {
        from: () => ({
          select: () => ({
            in: () => ({
              order: () => ({
                limit: async () => ({
                  data: [
                    { provider: 'reb_rone', series_code: 'RONE_RETAIL_VACANCY', region_key: 'seoul', period_label: '2026 Q3', value: 9.9, unit: '%' },
                    { provider: 'reb_rone', series_code: 'RONE_RETAIL_VACANCY', region_key: 'cbd', period_label: '2026 Q3', value: 8.4, unit: '%' },
                    { provider: 'reb_rone', series_code: 'RONE_RETAIL_VACANCY', region_key: 'cbd', period_label: '2026 Q2', value: 8.9, unit: '%' },
                    { provider: 'reb_rone', series_code: 'RONE_OFFICE_VACANCY', region_key: 'bundang_pangyo', period_label: '2026 Q3', value: 4.1, unit: '%' },
                    { provider: 'reb_rone', series_code: 'RONE_OFFICE_VACANCY', region_key: 'bundang_pangyo', period_label: '2026 Q2', value: 4.6, unit: '%' },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        }),
      };
      const stories = await buildPublicDataCreStories(mockDb as never, {
        preferredRegions: ['종로·중구', '분당·판교'],
        cadence: 'monthly',
      });
      expect(stories.some((s) => s.id.includes('cbd') && s.summary?.includes('-0.50%p'))).toBe(true);
      expect(stories.some((s) => s.id.includes('bbd') && s.summary?.includes('-0.50%p'))).toBe(true);
    });
  });

  describe('Package B — Central Ministry Feeds, Source Parsing, Culture Rubric, and Multi-Source EventDossier', () => {
    it('registers live central ministry KOGL-1 feeds and parses Google News <source url> tags', () => {
      expect(OFFICIAL_PUBLIC_RSS_FEEDS.some((f) => f.url.includes('korea.kr'))).toBe(true);
      expect(OFFICIAL_PUBLIC_RSS_FEEDS.some((f) => f.url.includes('bok.or.kr'))).toBe(true);
      const xml = `<rss><channel><item><title>국토부 역세권 용적률 완화 고시</title><link>https://news.google.com/rss/articles/abc</link><description>공식 보도자료</description><source url="https://www.korea.kr">대한민국 정책브리핑</source></item></channel></rss>`;
      const parsed = parseRSSItems(xml, 5);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].sourceUrl).toBe('https://www.korea.kr');
      expect(parsed[0].sourceName).toBe('대한민국 정책브리핑');
      expect(inferPublisherFromUrl('https://www.korea.kr/news/123')).toBe('대한민국 정책브리핑');
      expect(inferPublisherFromUrl('https://www.joseilbo.com/news/1')).toBe('조세일보');
      expect(inferPublisherFromUrl('https://news.einfomax.co.kr/news/1')).toBe('연합인포맥스');
    });

    it('applies dedicated 58-pt culture_lifestyle rubric while prioritizing <=48h daily freshness', () => {
      const nowMs = Date.parse('2026-12-14T09:00:00+09:00');
      const cultureItem: NewsPoolItem = {
        id: 'cult-1',
        title: '서울 성수동 복합문화공간 미술관 개관, 연면적 4,200㎡ 규모',
        summary: '성수동 랜드마크 건축 리모델링을 거쳐 연면적 4,200㎡ 복합문화공간이 문을 열었습니다.',
        channel: 'culture_lifestyle',
        publishedAt: '2026-12-13T09:00:00+09:00',
      };
      const cultureScore = evaluateCreNewsworthiness(cultureItem, {
        preferredRegions: ['성수·성동'],
        cadence: 'weekly',
        referenceNowMs: nowMs,
      });
      expect(cultureScore.passed).toBe(true);
      expect(cultureScore.total).toBeGreaterThanOrEqual(58);

      const freshDaily = evaluateCreNewsworthiness(
        {
          id: 'd-fresh',
          title: '강남구 오피스빌딩 거래액 2조3,000억 원 돌파',
          summary: '강남권 오피스 거래가 전월 대비 18% 늘었습니다.',
          channel: 'real_estate',
          publishedAt: '2026-12-13T10:00:00+09:00',
        },
        { preferredRegions: ['강남·서초'], cadence: 'daily', referenceNowMs: nowMs },
      );
      const staleDaily = evaluateCreNewsworthiness(
        {
          id: 'd-stale',
          title: '강남구 오피스빌딩 거래액 2조3,000억 원 돌파',
          summary: '강남권 오피스 거래가 전월 대비 18% 늘었습니다.',
          channel: 'real_estate',
          publishedAt: '2026-12-08T10:00:00+09:00',
        },
        { preferredRegions: ['강남·서초'], cadence: 'daily', referenceNowMs: nowMs },
      );
      expect(freshDaily.cadenceFreshness).toBeGreaterThan(staleDaily.cadenceFreshness);
    });

    it('synthesizes cross-verified EventDossier metrics across multiple publishers while staying copyright-safe', () => {
      const rawPool: NewsPoolItem[] = [
        {
          id: 'evt-a',
          eventClusterId: 'cluster-teheran-2700',
          title: '수서 로즈데일빌딩 오피스·상가 부문 2,700억 원 매각',
          summary: '언론사 A 원문 문장입니다. 수서 로즈데일빌딩 오피스·상가 부문이 2,700억 원에 매각 계약됐으며 연면적은 4만㎡ 규모입니다.',
          source: '한국경제',
          url: 'https://www.hankyung.com/article/1',
          channel: 'real_estate',
          licenseKind: 'publisher_link_only',
        },
        {
          id: 'evt-b',
          eventClusterId: 'cluster-teheran-2700',
          title: '로즈데일빌딩 2,700억 원 인수 마무리, 스틱운용 7년 만 엑시트',
          summary: '언론사 B 원문 문장입니다. 거래가 2,700억 원이며 취득 후 7년 만의 매각으로 평당가 2,400만 원 수준입니다.',
          source: '매일경제',
          url: 'https://www.mk.co.kr/news/2',
          channel: 'real_estate',
          licenseKind: 'publisher_link_only',
        },
      ];
      const dossiers = synthesizeEventDossiers(rawPool);
      expect(dossiers).toHaveLength(1);
      expect(dossiers[0].sourceCount).toBe(2);
      expect(dossiers[0].confirmedMetrics.some((m) => m.includes('2,700억'))).toBe(true);
      expect(dossiers[0].uniqueAngles.length).toBeGreaterThan(0);

      const enriched = enrichPoolWithEventDossiers(rawPool);
      const filtered = filterPoolForExternalLlmInput(
        enriched as unknown as Array<Record<string, unknown>>,
      );
      expect(filtered[0].llmFactOnly).toBe(true);
      expect(String(filtered[0].summary)).toContain('다중출처(2건');
      expect(String(filtered[0].summary)).not.toContain('언론사 A 원문 문장입니다');
    });
  });

  describe('Package D — Resend Batch API Coalescer, Numeric Nowrap, and Senior Email Mode', () => {
    it('coalesces 5 concurrent email sends into 1 single Resend batch API call', async () => {
      const batchCalls: number[] = [];
      const coalescer = createResendBatchCoalescer({
        maxBatchSize: 10,
        flushDelayMs: 15,
        batchSender: async (items) => {
          batchCalls.push(items.length);
          return items.map((_, i) => ({ ok: true, messageId: `batch-msg-${i}` }));
        },
      });
      const sample = (i: number): EmailSendInput => ({
        to: `user${i}@example.com`,
        subject: `(광고) 테스트 ${i}`,
        html: '<p>hello</p>',
      });
      const res = await Promise.all([0, 1, 2, 3, 4].map((i) => coalescer.send(sample(i))));
      expect(batchCalls).toEqual([5]);
      expect(res.every((r) => r.ok && r.messageId?.startsWith('batch-msg-'))).toBe(true);
    });

    it('falls back to singleFallback when batchTransport returns a non-429 batch error', async () => {
      const singleCalls: string[] = [];
      const results = await sendEmailBatchProvider(
        [
          { to: 'a@example.com', subject: '(광고) A', html: '<p>A</p>' },
          { to: 'b@example.com', subject: '(광고) B', html: '<p>B</p>' },
        ],
        {
          batchTransport: async () => ({ data: null, error: { message: 'validation_error', statusCode: 422 } }),
          singleFallback: async (item) => {
            singleCalls.push(item.to);
            return { ok: true, messageId: `single-${item.to}` };
          },
        },
      );
      expect(singleCalls).toEqual(['a@example.com', 'b@example.com']);
      expect(results.map((r) => r.messageId)).toEqual(['single-a@example.com', 'single-b@example.com']);
    });

    it('protects Korean numeric units with nowrap and enlarges fonts in xlarge senior email mode', () => {
      const wrapped = wrapKoreanUnitsNowrapHtml('강남 오피스 2,700억 원 · 기준금리 3.25% · 0.25%p 인상 · 1,289㎡');
      expect(wrapped).toContain('<span style="white-space:nowrap;">2,700억 원</span>');
      expect(wrapped).toContain('<span style="white-space:nowrap;">3.25%</span>');
      expect(wrapped).toContain('<span style="white-space:nowrap;">0.25%p</span>');
      expect(wrapped).toContain('<span style="white-space:nowrap;">1,289㎡</span>');

      const rendered = renderMagazineEmail({
        brokerName: '테스트부동산중개법인',
        brokerContact: '02-555-0000',
        unsubscribeUrl: 'https://credeal.net/api/public/magazine/unsubscribe?token=abc',
        isAd: true,
        fontScale: 'xlarge',
        edition: {
          title: '강남권 오피스 2,700억 원 매각 점검',
          headline: '• 강남 오피스 거래 2,700억 원 체결\n• 한은 기준금리 3.25% 동결',
          url: 'https://credeal.net/magazine/test/2026-12-14',
          date: '2026-12-14',
          cadence: 'monthly',
          topNews: [
            {
              title: '성수동 업무시설 1,289㎡ 조건부 가결',
              source: '서울시',
              brief: '용적률 560% 적용으로 지상 11층 신축이 통과됐습니다.',
            },
          ],
        },
      });
      expect(rendered.html).toContain('font-size:26px');
      expect(rendered.html).toContain('font-size:19px');
      expect(rendered.html).toContain('font-size:21px');
      expect(rendered.html).toContain('<span style="white-space:nowrap;">2,700억 원</span>');
    });
  });
});
