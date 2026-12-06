/**
 * Repo Kit Acceptance Golden Suite: T01~T18 & editorial-factpack A1~A5, GAON 검증.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateUnifiedPublishGate,
  filterPoolForExternalLlmInput,
  projectPublicEditionContent,
} from '@/domain/magazine/publish-rights-gate';
import {
  classifyCreDealPriceBandKrw,
  computeEditorialConversion,
  formatExactKrw,
} from '@/domain/magazine/price-band-filter';
import {
  validateSubsetAndUnobservedInvariants,
  resolveToneDecision,
} from '@/domain/magazine/tone-signal-engine';
import {
  detectAreaVacancyToStoreCountConversion,
  validateLegalStageAndFreshness,
} from '@/domain/magazine/event-taxonomy-c1-c8';
import { assertBokSeriesLabelMatchesCode } from '@/lib/external/bok-ecos-api';
import {
  aggregateMolitPriceBandCounts,
  freezeMonthlyChartsSnapshot,
} from '@/domain/magazine/monthly-stats-hydration';
import { editionContentV1Schema } from '@/domain/magazine/edition-content.schema';
import { isWithinCutoffWindow } from '@/domain/magazine/business-cutoff-calendar';
import { computeMeaningfulReplyMetrics } from '@/domain/magazine/buyer-temperature';
import { evaluateGate } from '@/domain/magazine/send-gate';
import { renderMagazineEmail } from '@/domain/magazine/email-template';
import { issueUnsubToken, buildUnsubscribeUrl } from '@/domain/magazine/unsub-token';
import { validateDeduplicatedTransactionTotal } from '@/domain/magazine/quality-gate';
import { composeStoryToDealBridge } from '@/domain/magazine/deal-bridge-composer';

const FIXTURES_DIR = path.resolve(
  process.cwd(),
  'docs/CRE_DealCard_Newsletter_Upgrade_Repo_Kit_KO/docs/newsletter-upgrade/fixtures',
);

const acceptance = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'editorial-acceptance.json'), 'utf8'),
) as { cases: Array<{ id: string; input: Record<string, unknown> }> };
const factpack = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'editorial-factpack.json'), 'utf8'),
) as {
  events: Array<{ eventId: string; facts: Array<{ id: string; value: unknown }> }>;
  trainingScenario: { id: string; facts: Array<{ id: string; value: unknown }> };
};

const byId = new Map(acceptance.cases.map((c) => [c.id, c.input]));

describe('ChatGPT Repo Kit Editorial Acceptance T01~T18', () => {
  it('T01: 출처만 있고 권원 미확인 본문은 LLM 입력·발송에서 제외, 링크·독립 사실 메모만 유지', () => {
    const filtered = filterPoolForExternalLlmInput([
      { id: 'n-1', title: '매체 기사', summary: '기사 원문 전체...', licenseKind: 'publisher_link_only', url: 'https://news.example/1' },
    ]);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].summary).toBe('');
    expect(filtered[0].llmFactOnly).toBe(true);

    const gateBlocked = evaluateUnifiedPublishGate({
      content: {
        kind: 'weekly',
        headline: '주간 동향',
        briefing: '국토부 집계 10월 거래 890건입니다.',
        unitIssues: [{ id: 'n-1', title: '매체 기사', brief: '원문 본문 그대로 실음', licenseKind: 'publisher_link_only' }],
      },
      cadence: 'weekly',
    });
    expect(gateBlocked.passed).toBe(false);
    expect(gateBlocked.httpStatus).toBe(422);
    expect(gateBlocked.remediationHints[0]?.fieldPath).toContain('unitIssues[0]');
  });

  it('T02: KOGL-4 보도자료/사진은 LLM 입력 및 상업 발송 422 하드 차단', () => {
    const filtered = filterPoolForExternalLlmInput([
      { id: 'S08', title: '부산시 제4유형', summary: '사진·보도자료', licenseKind: 'kogl_type4_restricted' },
    ]);
    expect(filtered).toHaveLength(0);

    const gate = evaluateUnifiedPublishGate({
      content: {
        kind: 'weekly',
        headline: '부산 상권 통계',
        briefing: '부산시 보도자료입니다.',
        unitIssues: [{ id: 'S08', title: '부산시 제4유형', brief: '보도자료 각색문', licenseKind: 'kogl_type4_restricted' }],
      },
      cadence: 'weekly',
    });
    expect(gate.passed).toBe(false);
    expect(gate.httpStatus).toBe(422);
  });

  it('T03: 정적 폴백 전용·합성 훈련 데이터(synthetic_training)는 최신호 자동 발행 422 차단', () => {
    const fallbackGate = evaluateUnifiedPublishGate({
      content: {
        kind: 'daily',
        headline: '일간 동향',
        briefing: '강남권 근생 매물 10월 거래 12건입니다.',
        unitIssues: [{ id: 'pool-re-1', title: '폴백 예시', brief: '일반 예시 문장입니다.', licenseKind: 'curated_static_fallback' }],
      },
      cadence: 'daily',
    });
    expect(fallbackGate.passed).toBe(false);
    expect(fallbackGate.httpStatus).toBe(422);

    const synthGate = evaluateUnifiedPublishGate({
      content: {
        kind: 'weekly',
        headline: '가온구 훈련 예시',
        briefing: '가상 시연 데이터입니다.',
        unitIssues: [{ id: 'GAON', title: '가온구', brief: '가온구 거래 20건', licenseKind: 'synthetic_training' }],
      },
      cadence: 'weekly',
    });
    expect(synthGate.passed).toBe(false);
    expect(synthGate.httpStatus).toBe(422);
  });

  it('T04 (A1): 단일 거래 이자 포함 총액 30,171,491,599원 & 시세 상승 오표기 차단', () => {
    const t04 = byId.get('T04')!;
    const terms = t04.terms as { baseKrw: number; interestKrw: number };
    const okRes = validateDeduplicatedTransactionTotal({ baseKrw: terms.baseKrw, interestKrw: terms.interestKrw });
    expect(okRes.eventCount).toBe(1);
    expect(okRes.totalKrw).toBe(t04.expectedTotalKrw);
    expect(okRes.valid).toBe(true);

    const badRes = validateDeduplicatedTransactionTotal({
      baseKrw: terms.baseKrw,
      interestKrw: terms.interestKrw,
      claimedDeltaAsMarketRise: true,
    });
    expect(badRes.valid).toBe(false);
  });

  it('T05 (GAON): 전체(24→20)와 부분집합(5→8) 합산(28건) 및 미관측 F4 추론 차단', () => {
    const gaon = factpack.trainingScenario.facts;
    expect(gaon).toHaveLength(4);
    const badSumCheck = validateSubsetAndUnobservedInvariants({
      text: '전체와 역세권을 더한 총 28건이 거래됐고 비교 가격이 상승했습니다.',
      totalValue: 20,
      subsetValue: 8,
      unobservedTerms: ['비교 가격', '문의량'],
    });
    expect(badSumCheck.valid).toBe(false);
    expect(badSumCheck.violations.length).toBeGreaterThanOrEqual(2);
  });

  it('T06: 원(KRW) 정수 가격대 경계(30억~500억 포함, 비매매 금액 차단)', () => {
    const t06 = byId.get('T06')!;
    const amounts = t06.amountKRW as Array<number | null>;
    const expected = t06.expectedBands as string[];
    const actual = amounts.map((amt) => classifyCreDealPriceBandKrw(amt).band);
    expect(actual).toEqual(expected);

    // 대출원금/관광객 등 비매매 수치 차단
    expect(classifyCreDealPriceBandKrw(5_000_000_000, { metricKind: 'loan_principal' }).band).toBe('unknown');
    expect(classifyCreDealPriceBandKrw(4_441_778, { metricKind: 'visitors' }).band).toBe('unknown');
  });

  it('T07 (A2/A4): 면적 공실률→점포 개수 환산 차단 & 추진위 승인→착공 승격 차단', () => {
    expect(detectAreaVacancyToStoreCountConversion('화곡 상가 1층 공실률 18.9%로 100개 점포 개수 중 19개가 비었습니다.')).toBeTruthy();
    const legal = validateLegalStageAndFreshness({
      text: '화곡역세권 추진위 구성 승인 이후 곧 착공 확정 단계입니다.',
      legalStage: 'committee',
    });
    expect(legal.valid).toBe(false);
  });

  it('T08 (A5): BOK ECOS BECBLA01 vs BECBLA02 교차 라벨 거부 & 20억×0.07%p=140만원 환산', () => {
    expect(assertBokSeriesLabelMatchesCode('BECBLA02', '예금은행 신규취급액 전체 대출평균').valid).toBe(false);
    expect(assertBokSeriesLabelMatchesCode('BECBLA01', '예금은행 신규취급액 전체 대출평균').valid).toBe(true);

    const t08 = byId.get('T08')!;
    const conv = computeEditorialConversion({
      formula: 'interest_delta',
      principalKrw: Number(t08.principalKrw),
      deltaPp: Number(t08.deltaPp),
      years: Number(t08.years),
    });
    expect(conv.resultKrw).toBe(t08.expectedExtraInterestKrw);
    expect(formatExactKrw(conv.resultKrw)).toBe('140만 원');
  });

  it('T09: 계약 해제·지분·보류 분리 및 confirmed_zero vs missing 구분', () => {
    const confirmedZero = aggregateMolitPriceBandCounts(
      [
        { transaction_price: 5_000_000_000, is_cancelled: true },
        { transaction_price: 8_000_000_000, is_share_deal: true },
      ],
      { queryComplete: true },
    );
    expect(confirmedZero.completenessStatus).toBe('confirmed_zero');
    expect(confirmedZero.cancelledCount).toBe(1);
    expect(confirmedZero.shareDealExcludedCount).toBe(1);

    const missing = aggregateMolitPriceBandCounts([], { queryComplete: false, apiError: true });
    expect(missing.completenessStatus).toBe('missing');
  });

  it('T10: 구형/신규 chartType Zod 왕복 및 스냅샷 동결 불변성', () => {
    const parsed = editionContentV1Schema.safeParse({
      schemaVersion: 1,
      kind: 'monthly',
      issueDate: '2026-12-03',
      headline: '월간 리포트',
      briefing: '요약',
      ai_briefing: '요약',
      broker: {
        name: '김중개',
        slug: 'kim',
        company: '크리',
        phone: '010-1234-5678',
        photoUrl: null,
        tagline: '',
        specialtyRegions: [],
        specialtyAssets: [],
        totalDeals: 0,
        activeDeals: 0,
      },
      market_temp: '관망',
      cover_keywords: [],
      cover_image_url: null,
      theme_title: '',
      theme_body_md: '',
      theme_asset_types: [],
      featured_deal_ids: [],
      theme_color: '#059669',
      monthlyCharts: [
        {
          id: 'c1',
          regionKey: 'gbd',
          regionLabel: '강남·서초',
          chartType: 'molit_priceband_counts',
          title: '강남 구간별 거래',
          subtitle: '기준',
          authorityLabel: '국토부',
          asOf: '2026-11',
          unit: '건',
          highlightMetric: { label: '집계', value: '26건', deltaText: '-1건', tone: 'neutral' },
          series: [],
          buyerImplication: '참고',
          completenessStatus: 'confirmed_zero',
        },
      ],
      generation: {
        model: null,
        isMock: false,
        totalTokens: 0,
        llmCalls: 0,
        generatedAt: '2026-12-03T00:00:00Z',
        qualityGate: null,
        sources: {},
        sourceErrors: [],
      },
    });
    expect(parsed.success).toBe(true);

    const frozen = freezeMonthlyChartsSnapshot(
      parsed.success ? (parsed.data.monthlyCharts as never) : [],
      '2026-12-03T18:00:00+09:00',
    );
    expect(frozen[0].snapshotId).toBeTruthy();
    expect(frozen[0].cutoffKst).toBe('2026-12-03T18:00:00+09:00');
  });

  it('T11 & T12 & T17: 단일 게이트 공유, 멱등 발송, 구형 schemaVersion 호환', () => {
    const unresolvedContent = {
      schemaVersion: 1,
      kind: 'special',
      headline: '긴급 속보',
      briefing: '원금 보장 수익이 기대됩니다.',
    };
    expect(evaluateUnifiedPublishGate({ content: unresolvedContent, cadence: 'weekly' }).httpStatus).toBe(422);
    expect(evaluateUnifiedPublishGate({ content: unresolvedContent, cadence: 'special', isCorrection: true }).httpStatus).toBe(422);

    // T17 legacy compat without rightsDecisions allowed unless disallowed claim present
    const legacyOk = evaluateUnifiedPublishGate({
      content: { schemaVersion: 1, kind: 'weekly', headline: '지난호', briefing: '기준금리 3.25%입니다.' },
      cadence: 'weekly',
      legacyCompatibilityOnly: true,
    });
    expect(legacyOk.passed).toBe(true);
  });

  it('T13: 공개 프로젝션(projectPublicEditionContent)에서 내부 권리/검수 메타 완전 제거', () => {
    const projected = projectPublicEditionContent({
      headline: '주간 브리핑',
      rightsDecisions: [{ assetId: 'n1', licenseKind: 'publisher_contracted', contractRef: 'SECRET-99' }],
      rawSourceExcerpts: ['비공개 발췌'],
      internalReviewNotes: '내부 메모',
      editorUserId: 'user-1',
      tone: { applied: 'neutral', ack: { by: 'u1', at: '2026-12-01' } },
      unitIssues: [{ id: 'n1', title: '뉴스', brief: '내용', rawSourceExcerpt: '원문', contractRef: 'C1' }],
    });
    const rawStr = JSON.stringify(projected);
    expect(rawStr).not.toContain('rightsDecisions');
    expect(rawStr).not.toContain('SECRET-99');
    expect(rawStr).not.toContain('비공개 발췌');
    expect(rawStr).not.toContain('internalReviewNotes');
    expect(rawStr).not.toContain('editorUserId');
    expect(rawStr).not.toContain('"ack"');
  });

  it('T14 & T15: 이메일 HTML 표·대체 정보 및 수기 코멘트 보존 + 무증빙 현장 취재 422 차단', () => {
    const prevSecret = process.env.UNSUBSCRIBE_SECRET;
    process.env.UNSUBSCRIBE_SECRET = 'golden-test-secret-012345';
    const tok = issueUnsubToken({ subscriberId: '11111111-1111-4111-8111-111111111111', brokerId: 'kim' });
    const unsubUrl = buildUnsubscribeUrl('https://credeal.net', tok);
    const email = renderMagazineEmail({
      brokerName: '김중개',
      brokerContact: '02-1234-5678',
      edition: {
        title: '12월 월간호',
        headline: '12월 시장 요약입니다.',
        date: '2026-12-03',
        marketTemp: '선별 매수',
        url: 'https://credeal.net/magazine/kim/2026-12-03',
        issueSerialNumber: 12,
        monthlyCharts: [
          {
            title: '강남 거래량 추이',
            authorityLabel: '국토부',
            asOf: '2026-11',
            series: [{ label: '26.10', value: '26건' }],
          },
        ],
      },
      unsubscribeUrl: unsubUrl,
      isAd: true,
    });
    if (prevSecret === undefined) delete process.env.UNSUBSCRIBE_SECRET;
    else process.env.UNSUBSCRIBE_SECRET = prevSecret;

    expect(email.subject).toContain('[자문 제12호]');
    expect(email.html).toContain('<table role="table"');
    expect(email.html).toContain('계약 후 30일');

    // T15 manual comment preserved + unverified first-person interview blocked
    const manual = composeStoryToDealBridge({ brokerCustomComment: '취득세 견적서는 따로 확인해 보세요.' });
    expect(manual).toBe('취득세 견적서는 따로 확인해 보세요.');

    const onsiteBlock = evaluateUnifiedPublishGate({
      content: {
        kind: 'weekly',
        headline: '현장 소식',
        briefing: '인근 상인분을 직접 만나 들어보니 매수 문의가 없답니다.',
      },
      cadence: 'weekly',
    });
    expect(onsiteBlock.passed).toBe(false);
    expect(onsiteBlock.httpStatus).toBe(422);
  });

  it('T16: 한국 영업일 마감 경계 (17:59:59, 18:00:00 포함 / 18:00:01·익일 발표 제외)', () => {
    const t16 = byId.get('T16')!;
    const cutoff = String(t16.cutoffKst);
    const times = t16.times as string[];
    const expected = t16.expectedCurrentSlot as boolean[];
    const results = times.map((ts) =>
      isWithinCutoffWindow({
        availableAtKst: ts,
        prevCutoffExclusiveKst: '2026-11-26T18:00:00+09:00',
        currentCutoffInclusiveKst: cutoff,
      }),
    );
    expect(results).toEqual(expected);

    // 12월 4일 부산 발표(A3) 제외 + 시각 불명 당일 제외
    expect(
      isWithinCutoffWindow({
        availableAtKst: '2026-12-04T09:00:00+09:00',
        currentCutoffInclusiveKst: cutoff,
      }),
    ).toBe(false);
    expect(
      isWithinCutoffWindow({
        availableAtKst: '2026-12-03',
        currentCutoffInclusiveKst: cutoff,
        hasExplicitTime: false,
      }),
    ).toBe(false);

    // T16 sendGate ALREADY_SENT_TODAY guard
    process.env.MAGAZINE_SEND_ENABLED = 'true';
    const dupDayVerdict = evaluateGate(
      {
        subscriber: {
          id: 's1',
          subscriber_email: 'a@example.com',
          channel: 'email',
          status: 'active',
          marketing_consent_at: '2026-11-01T00:00:00Z',
          confirm_status: 'confirmed',
          sent_today_kst: true,
        },
        channel: 'email',
        editionKey: 'kim:2026-12-03:daily',
        brokerId: 'kim',
        kind: 'weekly',
        cadence: 'daily',
        rendered: {
          subject: '(광고) 제목',
          body: '(광고) 본문',
          hasAdLabel: true,
          hasUnsubscribeLink: true,
          senderName: '김중개',
          senderContact: '02-1234-5678',
        },
      },
      new Date('2026-12-03T10:00:00+09:00'),
      true,
    );
    delete process.env.MAGAZINE_SEND_ENABLED;
    expect(dupDayVerdict?.blocked).toBe('ALREADY_SENT_TODAY');
  });

  it('T18: 고유 수신자 기준 유효 회신율 계산 (10명 도달 · 3건 답장 [중복 포함] -> 2명 -> 20%)', () => {
    const t18 = byId.get('T18')!;
    const delivered = Array.from({ length: Number(t18.deliveredUnique) }, (_, i) => `recip-${i}`);
    const metrics = computeMeaningfulReplyMetrics({
      deliveredRecipientIds: delivered,
      meaningfulReplierIds: t18.meaningfulReplies as string[],
      offlineInquiryCount: 1,
    });
    expect(metrics.uniqueDelivered).toBe(10);
    expect(metrics.uniqueMeaningfulRepliers).toBe(2);
    expect(metrics.meaningfulReplyRatePct).toBe(t18.expectedRatePct);
    expect(metrics.totalWithOfflineCount).toBe(3);

    // tone ack gate verification (V-66)
    const gapTwo = resolveToneDecision({
      intent: 'positive',
      signals: [{ id: 's1', indicator: 'base_rate', direction: 'up', temp: 'cool', mustCarry: true }],
    });
    expect(gapTwo.applied).toBe('neutral');
    expect(gapTwo.limitedBy).toBe('no_warm_signal');
    expect(gapTwo.gap).toBe(2);
    expect(gapTwo.requiresAck).toBe(true);
  });
});
