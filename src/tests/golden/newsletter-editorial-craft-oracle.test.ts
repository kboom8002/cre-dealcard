/**
 * @file src/tests/golden/newsletter-editorial-craft-oracle.test.ts
 * @description 부동산 뉴스(매거진) 구성·카피 상용화 골든 오라클 (`V-NL-01` ~ `V-NL-06` / `R1-NL-COPY-01` ~ `R1-NL-COPY-08`)
 *   및 Co-Evolution Loop v2.2 이중 행위자(독자 × 중개인) 폐루프 통합 검증 스위트.
 *
 * 검증 범위 ($0 결정론 오프라인 실행):
 *  1. 12-카세트 반사실(Counterfactual) 매트릭스 (4 주기 × 3 기조) + 60대 건물주 간편판(`simple`):
 *     전 카세트 `R1-NL-COPY-01~08` 100점 통과 검증.
 *  2. 동일 뉴스·매물 풀 기조 변별력(`evaluateCounterfactualStanceDiscrimination`):
 *     `positive` / `neutral` / `negative` 전환 시 헤드라인·브리핑·매물 브릿지 실제 분화 검증.
 *  3. 4대 전달 표면(웹 · 이메일 · 카카오 알림톡 · OG) 전문용어 눈높이 풀이 및 첫 60자 모바일 훅 완결성 검증.
 *  4. `CRE-01` 수기 편집 비침해 불변식: 중개사가 수기 입력한 매물 코멘트는 1글자도 덮어쓰지 않고 보존.
 *  5. 이중 행위자 10대 페르소나(`NL-MG-01~06` + `NL-RD-01~04`), 양·음성 대조군(`PC/NC`),
 *     Zero-Content 슬롯별 수정률(`qa_byod_anonymized_diff`), `magazine-taskflow.ts` Tier 2 블라스트 반경 가드 검증.
 */

import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/script', () => ({ default: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/magazine/hanseong-cre/2026-12-04' }));
vi.mock('@/hooks/use-magazine-analytics', () => ({
  useMagazineAnalytics: () => ({
    trackSectionView: vi.fn(),
    trackSection: vi.fn(),
    trackClick: vi.fn(),
    trackInteraction: vi.fn(),
  }),
}));
vi.mock('@/components/magazine/LazyIslands', async () => {
  const roi = await import('@/components/magazine/RoiIsland');
  const fwd = await import('@/components/magazine/ForwardSection');
  return { LazyRoiCalculator: roi.default, LazyForwardSection: fwd.ForwardSection };
});

import { FORBIDDEN_SOLICITATION_PHRASES } from '@/ai/prompts/magazine-taskflow';
import { MagazineView } from '@/app/(magazine)/magazine/[brokerId]/[date]/magazine-view';
import { adaptBuildingToMagazineDeal } from '@/domain/magazine/deal-adapter';
import { composeStoryToDealBridge } from '@/domain/magazine/deal-bridge-composer';
import {
  EDITORIAL_FORBIDDEN_SOLICITATION_PHRASES,
  applyReaderGlossary,
  buildMobileLead60CharHook,
  detectUnglossedCreJargon,
  evaluateCounterfactualStanceDiscrimination,
  evaluateNewsletterEditorialCraft,
  glossStandardReaderCopy,
} from '@/domain/magazine/editorial-copy-contract';
import {
  expandCreTermsFirstOccurrence,
  renderMagazineEmail,
  renderMagazineKakaoText,
} from '@/domain/magazine/email-template';
import { clusterArticlesIntoFiveIssues, humanizeBuyerCopy } from '@/domain/magazine/issue-clustering';
import { buildDefaultMonthlyGraphicPair } from '@/domain/magazine/monthly-stats-hydration';
import { runNewsletterContentSuitabilityGate } from '@/domain/magazine/quality-gate';
import {
  buildNewsletterZeroContentByodDiff,
  normalizeContentForPublish,
} from '@/lib/magazine/edition-save';
import { buildImageModel } from '@/lib/magazine/og-image-data';
import {
  NEWSLETTER_DUAL_ACTOR_PERSONAS,
  NEWSLETTER_SEALED_HOLDOUT_IDS,
  buildNewsletterMetricsFromEdition,
  scoreNewsletterPpgtRun,
  validateNewsletterPersonaInvariants,
  verifyNewsletterCopyControlPairs,
} from '@/lib/qa/newsletter-ppgt-personas';
import { isSharedBlastRadiusFile } from '@/lib/qa/p-score-ssot';
import {
  buildNewsletterCopyReviewPacks,
  convertBrokerCopyReviewSubmissionToEvents,
} from '@/lib/qa/newsletter-copy-review-pack';
import { synthesizeSelfEvolvingLoopReport } from '@/lib/qa/self-evolving-loop';

const GOLD_BROKER = {
  id: 'hanseong-cre',
  name: '김도윤 대표중개사',
  slug: 'hanseong-cre',
  company: '한성빌딩부동산중개법인',
  officeAddress: '서울특별시 강남구 테헤란로 152, 8층',
  officeRegNumber: '11680-2024-00987',
  representativeName: '김도윤',
  phone: '02-555-2026',
  photoUrl: null,
  tagline: '강남·성수 중소형 빌딩 실거래·자산관리 자문',
  specialtyRegions: ['강남구', '성동구'],
  specialtyAssets: ['중소형빌딩', '근린생활시설'],
};

const SHARED_NEWS_POOL = [
  {
    id: 'ext-cf-01',
    channel: 'real_estate' as const,
    title: '강남·성수 역세권 근생 빌딩 실수요 거래량 완만한 회복',
    summary:
      '강남·성수 역세권 50억~100억대 근생 빌딩을 중심으로 사옥 겸용 실수요 거래가 전월 대비 늘어났습니다. 매수 검토 시 기존 임차인의 잔여 만기와 임대료 현실화 여지를 함께 점검하시면 유리합니다.',
    source: '한국경제',
    sentiment: 'bullish',
    importance_score: 9,
  },
  {
    id: 'ext-cf-02',
    channel: 'economy_finance' as const,
    title: '한은 기준금리 동결 속 시중은행 담보대출 우대금리 차별화',
    summary:
      '한국은행 기준금리 동결 이후 은행권 우량 담보대출 금리가 차주 신용과 담보인정비율(LTV)에 따라 분화되고 있습니다. 잔금 전 은행별 부채상환비율(DSCR) 심사 기준과 이자 부담을 미리 비교해야 합니다.',
    source: '매일경제',
    sentiment: 'neutral',
    importance_score: 9,
  },
  {
    id: 'ext-cf-03',
    channel: 'commercial_trend' as const,
    title: '피부과·약국 등 메디컬 테넌트 핵심 상권 장기 임차 선호 지속',
    summary:
      '경기를 덜 타는 병의원·약국 업종이 역세권 코너 건물로 꾸준히 유입되고 있습니다. 승강기 설치 여부와 1층 출입구 가시성을 확보하면 공실 위험을 낮추고 안정적인 월세 흐름을 지키기 좋습니다.',
    source: '서울경제',
    sentiment: 'bullish',
    importance_score: 8,
  },
  {
    id: 'ext-cf-04',
    channel: 'tax_wealth' as const,
    title: '상업용 빌딩 증여·상속 감정평가 확대에 따른 세액 점검 주의',
    summary:
      '고가 수익형 부동산에 대한 감정평가 기준이 정교해지면서 사전 평가액 산정이 중요해졌습니다. 보유 건물 승계를 준비 중이라면 개인·법인 명의 유불리와 대수선 증빙 영수증을 미리 확인하시기 바랍니다.',
    source: '조선비즈',
    sentiment: 'bearish',
    importance_score: 8,
  },
  {
    id: 'ext-cf-05',
    channel: 'culture_lifestyle' as const,
    title: '준공 30년 노후 근생 외관 리모델링 통한 우량 사옥 임차 유치',
    summary:
      '신축 공사비 부담이 이어지면서 골조가 튼튼한 노후 건물의 외벽·로비 수선이 대안으로 자리 잡았습니다. 시설 보수비(CapEx) 투입 대비 예상 임대료 상승 폭을 보수적으로 따져보시는 것이 안전합니다.',
    source: '헤럴드경제',
    sentiment: 'neutral',
    importance_score: 8,
  },
  {
    id: 'ext-cf-06',
    channel: 'real_estate' as const,
    title: '이면도로 노후 상가 공실 장기화 우려 속 입지별 옥석 가리기 심화',
    summary:
      '유동인구가 적은 이면 상권에서는 임차인 교체 기간이 길어지며 매도 호가 조정이 나타나고 있습니다. 보수적 관망기일수록 현금흐름 방어력과 우량 세입자 비중을 최우선으로 확인해야 합니다.',
    source: '이데일리',
    sentiment: 'bearish',
    importance_score: 8,
  },
];

type CadenceKey = 'daily' | 'weekly' | 'monthly' | 'special';
type StanceKey = 'positive' | 'neutral' | 'negative';

function buildCounterfactualEdition(cadence: CadenceKey, stance: StanceKey): Record<string, unknown> {
  const cadenceLabelMap: Record<CadenceKey, string> = {
    daily: '오늘의 강남·성수 빌딩',
    weekly: '이번 주 강남·성수 중소형 빌딩',
    monthly: '11월 강남·성수 상업용 빌딩 월간',
    special: '금통위 특별 점검 강남권 빌딩',
  };
  const marketTempMap: Record<StanceKey, string> = {
    positive: '적극 매수',
    neutral: '선별 매수',
    negative: '관망',
  };

  const prefix = cadenceLabelMap[cadence];
  const headlineByStance: Record<StanceKey, string> = {
    positive: `${prefix} 실수요 회복세와 대수선 가치 제고 기회`,
    neutral: `${prefix} 입지별 옥석 가리기와 대출 한도 비교 점검`,
    negative: `${prefix} 이면 상권 공실 경계와 보수적 현금흐름 방어`,
  };

  const briefingByStance: Record<StanceKey, string> = {
    positive: [
      '• 역세권 우량 근생 빌딩을 중심으로 사옥·임대 겸용 매수 문의가 뚜렷이 살아나고 있습니다.',
      '• 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.3% 내외 자산의 실거래 체결이 이어집니다.',
      '• 외관 개선과 임대 재구성 여력이 있는 코너 자산을 선제적으로 비교 점검하시기 바랍니다.',
    ].join('\n'),
    neutral: [
      '• 금리 동결 기조 속에서 핵심 역세권과 이면 상권 간 매수 온도 차가 이어지고 있습니다.',
      '• 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.2%와 담보인정비율(LTV) 조건이 거래 성사를 가릅니다.',
      '• 추격 매수보다 주변 실거래 단가와 기존 임차인 만기 일정을 대조해 선별 접근하시기 바랍니다.',
    ].join('\n'),
    negative: [
      '• 대출 심사 선별 기조와 이면 상권 공실 부담으로 시장 전반에 신중한 관망세가 우세합니다.',
      '• 부채상환비율(DSCR) 여력과 순영업소득(NOI) 방어력이 검증된 자산만 제한적으로 거래됩니다.',
      '• 신규 매수 시 예상 공실 기간과 이자 비용을 보수적으로 반영해 현금흐름 안전마진을 확인하세요.',
    ].join('\n'),
  };

  const clusteredIssues = clusterArticlesIntoFiveIssues(SHARED_NEWS_POOL, {
    cadence,
    preferredRegions: ['강남', '성수'],
    toneStance: stance,
  });

  // clusterArticlesIntoFiveIssues 결과에 원문 2문장 실익 해설 결합 (W2 일간 <=3건 상한 준수)
  const tones = ['amber', 'sky', 'mint', 'lavender', 'peach'] as const;
  const maxIssuesForCadence = cadence === 'daily' ? 3 : 5;
  const unitIssues = SHARED_NEWS_POOL.slice(0, maxIssuesForCadence).map((src, idx) => ({
    id: clusteredIssues[idx]?.id ?? src.id,
    channel: src.channel,
    title: src.title,
    brief: src.summary,
    memoTone: clusteredIssues[idx]?.memoTone ?? tones[idx % tones.length],
    sources: [src.source],
    source: src.source,
  }));

  const adaptedDeal = adaptBuildingToMagazineDeal({
    building: {
      id: '44444444-4444-4444-8444-444444444499',
      raw_address: '서울특별시 강남구 역삼동 736-12',
      area_signal: '역삼역 도보 4분',
      asset_type: '근린생활시설',
      price_band: '68억 원',
      status: 'public_signal_ready',
      layers: {
        depositWon: 400_000_000,
        monthlyRentWon: 24_000_000,
        noiCapRate: 4.35,
        zoning: '제2종일반주거지역',
      },
    },
    imDoc: null,
    editionContext: {
      toneStance: stance,
      marketTemp: marketTempMap[stance],
      formatMode: 'standard',
    },
  });

  const monthlyCharts =
    cadence === 'monthly'
      ? buildDefaultMonthlyGraphicPair('gbd', 'molit_bok').map((ch, idx) => ({
          ...ch,
          brokerNote:
            idx === 0
              ? '전월 대비 역세권 소형 오피스 공실률이 안정세를 유지하며 임차 방어력이 확인됩니다.'
              : '기준금리 동결 이후 전월 대비 선별 실거래 비중이 완만히 늘어나는 흐름입니다.',
        }))
      : undefined;

  return {
    schemaVersion: 1,
    kind: cadence,
    format: 'standard',
    headline: headlineByStance[stance],
    briefing: briefingByStance[stance],
    market_temp: marketTempMap[stance],
    unitIssues,
    ...(monthlyCharts ? { monthlyCharts } : {}),
    featured_deals: [
      {
        id: adaptedDeal.id,
        title: '역삼역 코너 근생 빌딩',
        address: adaptedDeal.address,
        priceWon: adaptedDeal.priceWon,
        investmentPoint: adaptedDeal.investmentPoint,
        imUrl: adaptedDeal.imUrl,
      },
    ],
  };
}

describe('부동산 뉴스(매거진) 구성·카피 상용화 골든 스위트 & 공진화 루프 v2.2', () => {
  it('1. [12-Cassette Counterfactual Matrix] 4대 주기 × 3대 기조 전 조합이 R1-NL-COPY-01~08 100점을 통과한다', () => {
    const cadences: readonly CadenceKey[] = ['daily', 'weekly', 'monthly', 'special'];
    const stances: readonly StanceKey[] = ['positive', 'neutral', 'negative'];

    for (const cadence of cadences) {
      for (const stance of stances) {
        const edition = buildCounterfactualEdition(cadence, stance);
        const suit = runNewsletterContentSuitabilityGate(edition, {
          cadence,
          formatMode: 'standard',
          toneStance: stance,
        });

        expect(suit.passed, `${cadence}/${stance} suitability: ${suit.reviewWarnings.join('; ')}`).toBe(true);
        expect(
          suit.editorialCraft.passedAllApplicable,
          `${cadence}/${stance} craft advisories: ${suit.editorialCraft.craftAdvisories.join('; ')}`,
        ).toBe(true);
        expect(suit.editorialCraft.craftScore).toBe(100);
        expect(suit.editorialCraft.unglossedJargonTerms).toEqual([]);
        expect(suit.editorialCraft.unbridgedDealCount).toBe(0);
        expect(suit.editorialCraft.mobileLead60HookValid).toBe(true);
      }
    }
  });

  it('2. [Counterfactual Discrimination] 동일 뉴스·매물 입력에서 긍정·중립·보수 기조 전환 시 헤드라인·브리핑·매물 브릿지가 뚜렷이 구별된다', () => {
    const positive = buildCounterfactualEdition('weekly', 'positive');
    const neutral = buildCounterfactualEdition('weekly', 'neutral');
    const negative = buildCounterfactualEdition('weekly', 'negative');

    const disc = evaluateCounterfactualStanceDiscrimination({ positive, neutral, negative });
    expect(disc.passed).toBe(true);
    expect(disc.minHeadlineDissimilarity).toBeGreaterThanOrEqual(0.35);
    expect(disc.minBriefingDissimilarity).toBeGreaterThanOrEqual(0.35);
    expect(disc.distinctDealBridges).toBe(true);
  });

  it('3. [Eye-Level Jargon & 4-Surface Parity] 일반판 한글 병기 멱등성 · 60대 간편판 영문 약어 0건 · 4대 전달 표면 첫 60자 훅 무절단을 보장한다', () => {
    const rawJargonSample =
      '성수동 근생은 NOI와 LTV, DSCR 점검이 필수이며 기준금리 25bp 인하 시 Cap Rate와 YoY, QoQ 흐름이 달라집니다.';

    // 3-1. 일반판 한글 우선 병기 및 2회 호출 멱등성
    const glossedOnce = glossStandardReaderCopy(rawJargonSample);
    const glossedTwice = glossStandardReaderCopy(glossedOnce);
    expect(glossedOnce).toBe(glossedTwice);
    expect(expandCreTermsFirstOccurrence(rawJargonSample)).toBe(glossedOnce);
    expect(detectUnglossedCreJargon(glossedOnce, 'standard')).toEqual([]);
    expect(glossedOnce).toContain('순영업소득(NOI)');
    expect(glossedOnce).toContain('담보인정비율(LTV)');
    expect(glossedOnce).toContain('부채상환비율(DSCR)');
    expect(glossedOnce).toContain('25bp(베이시스포인트)');
    expect(glossedOnce).toContain('연 임대수익률(Cap Rate)');
    expect(glossedOnce).toContain('전년 대비(YoY)');
    expect(glossedOnce).toContain('전분기 대비(QoQ)');

    // 3-2. 60대 건물주 간편판(simple) 영문 약어 노출 0건 + 숫자(25) 무변형 보존
    const simpleHumanized = humanizeBuyerCopy(glossedOnce);
    expect(detectUnglossedCreJargon(simpleHumanized, 'simple')).toEqual([]);
    expect(simpleHumanized).toContain('세전 순임대수입');
    expect(simpleHumanized).toContain('대출 한도 비율');
    expect(simpleHumanized).toContain('이자 감당 여력');
    expect(simpleHumanized).toContain('25베이시스포인트');

    // 3-3. 웹 · 이메일 · 카카오 알림톡 · OG 4대 표면 동시 검증
    const edition = buildCounterfactualEdition('weekly', 'neutral');
    const viewerHtml = renderToStaticMarkup(
      React.createElement(MagazineView, {
        data: { broker: GOLD_BROKER, ...edition },
        brokerId: GOLD_BROKER.id,
        brokerSlug: GOLD_BROKER.slug,
        date: '2026-12-04',
        dateLabel: '2026년 12월 4일 (금)',
      } as React.ComponentProps<typeof MagazineView>),
    );
    const email = renderMagazineEmail({
      brokerName: GOLD_BROKER.name,
      officeName: GOLD_BROKER.company,
      brokerContact: GOLD_BROKER.phone,
      senderAddress: GOLD_BROKER.officeAddress,
      officeRegNumber: GOLD_BROKER.officeRegNumber,
      representativeName: GOLD_BROKER.representativeName,
      subscriberName: '최건물주',
      edition: {
        cadence: 'weekly',
        title: String(edition.headline),
        headline: rawJargonSample,
        marketTemp: '선별 매수',
        date: '2026-12-04',
        url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-04',
        deals: [
          {
            title: '역삼역 코너 근생 빌딩',
            address: '서울특별시 강남구 역삼동 736-12',
            price: 6_800_000_000,
            investmentPoint: '선별 장세에서 DSCR과 LTV 여력을 함께 점검해 볼 자산입니다.',
          },
        ],
      },
      unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=craft-oracle',
      isAd: true,
    });
    const kakao = renderMagazineKakaoText({
      brokerName: GOLD_BROKER.name,
      officeName: GOLD_BROKER.company,
      brokerContact: GOLD_BROKER.phone,
      senderAddress: GOLD_BROKER.officeAddress,
      officeRegNumber: GOLD_BROKER.officeRegNumber,
      representativeName: GOLD_BROKER.representativeName,
      subscriberName: '최건물주',
      edition: {
        cadence: 'weekly',
        title: String(edition.headline),
        headline: rawJargonSample,
        marketTemp: '선별 매수',
        date: '2026-12-04',
        url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-04',
      },
      unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=craft-oracle',
      isAd: true,
    });
    const og = buildImageModel(
      edition,
      { name: GOLD_BROKER.name, company: GOLD_BROKER.company, phone: GOLD_BROKER.phone },
      '2026-12-04',
    );

    expect(viewerHtml).toContain('이번 주 강남·성수 중소형 빌딩');
    expect(email.html).toContain('부채상환비율(DSCR)');
    expect(email.html).toContain('담보인정비율(LTV)');
    expect(kakao.text).toContain('순영업소득(NOI)');
    expect(og).not.toBeNull();

    // 상세 번지(736-12) 4대 표면 전체 노출 0건
    expect(viewerHtml).not.toContain('736-12');
    expect(email.html).not.toContain('736-12');
    expect(kakao.text).not.toContain('736-12');
    expect(JSON.stringify(og)).not.toContain('736-12');

    const hook60 = buildMobileLead60CharHook({
      headline: edition.headline,
      briefing: edition.briefing,
      maxChars: 58,
    });
    expect(Array.from(hook60).length).toBeLessThanOrEqual(58);
    expect(hook60.endsWith('…')).toBe(false);
  });

  it('4. [CRE-01 Manual Edit Preservation] 중개사 수기 매물 코멘트는 1글자도 덮어쓰지 않고 공란·스펙 매물만 자문형 브릿지로 보강한다', () => {
    const manualPoint = '1층 약국 5년 장기 계약 완료 및 2층 정형외과 입점 확정으로 공실 걱정이 적습니다.';
    const preserved = composeStoryToDealBridge({
      brokerCustomComment: manualPoint,
      areaSignal: '역삼역',
      assetType: '근린생활시설',
      grossYieldNetOfDeposit: 4.8,
      toneStance: 'negative',
    });
    expect(preserved).toBe(manualPoint);

    const specOnlyBridged = composeStoryToDealBridge({
      existingInvestmentPoint: '대지 95평 / 연면적 280평 / 지상 5층',
      areaSignal: '성수역',
      assetType: '꼬마빌딩',
      grossYieldNetOfDeposit: 4.4,
      toneStance: 'positive',
    });
    expect(specOnlyBridged).not.toBe('대지 95평 / 연면적 280평 / 지상 5층');
    expect(specOnlyBridged).toContain('성수역');
    expect(specOnlyBridged).toContain('4.4%');

    // normalizeContentForPublish 통과 후에도 수기 매물 코멘트 그대로 보존
    const pub = normalizeContentForPublish({
      content: {
        ...buildCounterfactualEdition('weekly', 'neutral'),
        featured_deals: [
          {
            id: '44444444-4444-4444-8444-444444444401',
            title: '역삼동 수기 포인트 빌딩',
            address: '서울특별시 강남구 역삼동 736-1',
            investmentPoint: manualPoint,
          },
        ],
      },
      broker: {
        name: GOLD_BROKER.name,
        slug: GOLD_BROKER.slug,
        company: GOLD_BROKER.company,
        phone: GOLD_BROKER.phone,
        photoUrl: null,
        tagline: GOLD_BROKER.tagline,
        specialtyRegions: GOLD_BROKER.specialtyRegions,
        specialtyAssets: GOLD_BROKER.specialtyAssets,
      },
      kind: 'weekly',
      issueDate: '2026-12-04',
      nowIso: '2026-12-04T09:00:00.000Z',
    });
    expect(pub.ok).toBe(true);
    if (pub.ok) {
      const savedDeals = pub.content.featured_deals as Array<Record<string, unknown>>;
      expect(savedDeals[0].investmentPoint).toBe(manualPoint);
      expect(String(savedDeals[0].address)).not.toContain('736-1');
    }
  });

  it('5. [Co-Evolution Loop v2.2 Closed-Loop] 10대 페르소나 · 양음성 대조군 · 무원문 BYOD 슬롯 수정률 · magazine-taskflow Tier 2 가드가 정합 작동한다', () => {
    // 5-1. 10대 이중 행위자 페르소나 불변식 & 봉인 홀드아웃 확인
    expect(NEWSLETTER_DUAL_ACTOR_PERSONAS).toHaveLength(10);
    const inv = validateNewsletterPersonaInvariants(NEWSLETTER_DUAL_ACTOR_PERSONAS);
    expect(inv.violations).toEqual([]);
    expect(inv.valid).toBe(true);

    const goldWeekly = buildCounterfactualEdition('weekly', 'neutral');
    for (const holdoutId of NEWSLETTER_SEALED_HOLDOUT_IDS) {
      const formatMode = holdoutId === 'NL-RD-02' ? 'simple' : 'standard';
      const holdoutEdition =
        formatMode === 'simple'
          ? {
              ...goldWeekly,
              format: 'simple',
              headline: applyReaderGlossary(humanizeBuyerCopy(String(goldWeekly.headline)), 'simple'),
              briefing: applyReaderGlossary(humanizeBuyerCopy(String(goldWeekly.briefing)), 'simple'),
              unitIssues: (goldWeekly.unitIssues as Array<Record<string, unknown>>)
                .slice(0, 3)
                .map((u) => ({
                  ...u,
                  title: applyReaderGlossary(humanizeBuyerCopy(String(u.title)), 'simple'),
                  brief: applyReaderGlossary(humanizeBuyerCopy(String(u.brief)), 'simple'),
                })),
              featured_deals: (goldWeekly.featured_deals as Array<Record<string, unknown>>).map(
                (d) => ({
                  ...d,
                  // W5 계약: 간편판(simple)에서는 매물 제목의 '근생' 등 축약어도 순화
                  title: applyReaderGlossary(humanizeBuyerCopy(String(d.title)), 'simple'),
                  investmentPoint: humanizeBuyerCopy(String(d.investmentPoint)),
                }),
              ),
            }
          : goldWeekly;

      const m = buildNewsletterMetricsFromEdition(holdoutId, holdoutEdition, {
        cadence: 'weekly',
        formatMode,
      });
      const scored = scoreNewsletterPpgtRun(m);
      expect(scored.floorRisk).toBe(false);
      expect(scored.weightedOverall).toBeGreaterThanOrEqual(4.5);
    }

    // 5-2. 카피 양·음성 대조군 100% 분리
    const pairs = verifyNewsletterCopyControlPairs();
    expect(pairs.failures).toEqual([]);
    expect(pairs.passed).toBe(true);

    // 5-3. Zero-Content BYOD 슬롯 수정률 추출기 (원문 0바이트 검증)
    const baseline = buildCounterfactualEdition('weekly', 'neutral');
    const brokerEdited = {
      ...baseline,
      briefing:
        '• 이번 주 테헤란로 이면 빌딩은 급매 소진 이후 호가가 단단해졌습니다.\n• 보증금 차감 연 임대수익률 4.5% 이상 매물에 법인 사옥 수요가 몰립니다.\n• 잔금 대출 한도와 명도 일정을 계약 전 반드시 서면으로 확정하시기 바랍니다.',
    };
    const byod = buildNewsletterZeroContentByodDiff(baseline, brokerEdited);
    expect(byod.surface).toBe('newsletter');
    expect(byod.editedFields).toEqual(['briefing']);
    expect(byod.fields.headline?.edited).toBe(false);
    expect(byod.fields.briefing?.edited).toBe(true);
    expect(JSON.stringify(byod)).not.toContain('테헤란로 이면 빌딩은 급매 소진');

    // 5-4. 프롬프트 해시 잠금 파일 블라스트 반경 가드 & 금칙어 SSOT 동치 검증
    expect(EDITORIAL_FORBIDDEN_SOLICITATION_PHRASES).toEqual(FORBIDDEN_SOLICITATION_PHRASES);
    expect(isSharedBlastRadiusFile('src/ai/prompts/magazine-taskflow.ts')).toBe(true);
    expect(isSharedBlastRadiusFile('src/domain/magazine/deal-bridge-composer.ts')).toBe(false);

    const loopReport = synthesizeSelfEvolvingLoopReport({
      cohort: 'nl-copy-v22',
      dataSource: 'seed_fixture',
      events: [
        {
          event_type: 'qa_byod_anonymized_diff',
          metadata: {
            sessionId: 's1',
            cohort: 'nl-copy-v22',
            surface: 'newsletter',
            evaluatedFields: ['headline', 'briefing', 'deal_bridge'],
            editedFields: ['briefing', 'deal_bridge'],
          },
        },
        {
          event_type: 'qa_byod_anonymized_diff',
          metadata: {
            sessionId: 's2',
            cohort: 'nl-copy-v22',
            surface: 'newsletter',
            evaluatedFields: ['headline', 'briefing', 'deal_bridge'],
            editedFields: ['briefing', 'deal_bridge'],
          },
        },
        {
          event_type: 'qa_byod_anonymized_diff',
          metadata: {
            sessionId: 's3',
            cohort: 'nl-copy-v22',
            surface: 'newsletter',
            evaluatedFields: ['headline', 'briefing', 'deal_bridge'],
            editedFields: ['headline'],
          },
        },
      ],
    });

    expect(loopReport.safetyGuards.passed).toBe(true);
    const briefingCard = loopReport.agendas.find(
      (a) => a.agendaId === 'EVO-BYOD-NEWSLETTER-BRIEFING',
    );
    const dealBridgeCard = loopReport.agendas.find(
      (a) => a.agendaId === 'EVO-BYOD-NEWSLETTER-DEALBRIDGE',
    );
    expect(briefingCard?.governanceTier).toBe('TIER_1_ONE_TAP');
    expect(briefingCard?.hitlOptions?.optionALabel).toContain('3단 개조식 압축');
    expect(dealBridgeCard?.governanceTier).toBe('TIER_1_ONE_TAP');
    expect(dealBridgeCard?.targetFiles).toContain('src/domain/magazine/deal-bridge-composer.ts');
  });

  it('6. [Human Broker Red-Pen Review Board -> Co-Evolution Loop] 6대 시나리오 키트 미러링 및 빨간펜·신호등·A/B 피드백이 루프 안건으로 직결된다', () => {
    const { packs, abVoteItems } = buildNewsletterCopyReviewPacks();
    expect(packs).toHaveLength(6);
    expect(abVoteItems).toHaveLength(3);

    const coveredSlots = new Set(packs.flatMap((p) => p.slots.map((s) => s.canonicalSlot)));
    for (const requiredSlot of [
      'headline',
      'briefing',
      'unit_issue_brief',
      'chart_note',
      'field_note',
      'deal_bridge',
      'tax_poll_extra',
      'mobile_hook_60',
    ] as const) {
      expect(coveredSlots.has(requiredSlot), `missing slot ${requiredSlot}`).toBe(true);
    }

    // HTML 키트 바이트 단위 미러링 검증 (docs/ <-> credeal/ssot/qa-kits/)
    const docsKit = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/04-newsletter-copy-redpen-kit-v2.html'),
      'utf8',
    );
    const ssotKit = fs.readFileSync(
      path.resolve(process.cwd(), 'credeal/ssot/qa-kits/04-newsletter-copy-redpen-kit-v2.html'),
      'utf8',
    );
    expect(docsKit).toBe(ssotKit);
    expect(docsKit).toContain('newsletter_copy_review_batch');

    // Opt-out 준수 검증
    expect(
      convertBrokerCopyReviewSubmissionToEvents({
        consentGranted: false,
        slotVerdicts: [{ slotId: 'p1_headline', packId: 'PACK-01', canonicalSlot: 'headline', verdict: 'FAIL' }],
      }),
    ).toEqual([]);

    // 중개인 2인 검수 시뮬레이션 -> 빨간펜 용어 승격 + 슬롯 재수정률(>=40%) + A/B 투표 반영 검증
    const broker1Events = convertBrokerCopyReviewSubmissionToEvents({
      sessionId: 'brk-rev-1',
      cohort: 'beta-nl-copy',
      consentGranted: true,
      slotVerdicts: [
        { slotId: 'p1_headline', packId: 'PACK-01', canonicalSlot: 'headline', verdict: 'PASS' },
        {
          slotId: 'p1_deals',
          packId: 'PACK-01',
          canonicalSlot: 'deal_bridge',
          verdict: 'EDIT',
          reasons: ['lacks_field_sense'],
        },
      ],
      redpenPairs: [
        {
          packId: 'PACK-01',
          canonicalSlot: 'deal_bridge',
          originalText: '임차 구성을 함께 확인해 볼',
          suggestedText: '세입자 만기와 월세 조건을 꼼꼼히 따져볼',
          reasonCategory: 'lacks_field_sense',
        },
      ],
      abVotes: [{ agendaId: 'EVO-BYOD-NEWSLETTER-DEALBRIDGE', choice: 'APPROVED_OPTION_B' }],
    });

    const broker2Events = convertBrokerCopyReviewSubmissionToEvents({
      sessionId: 'brk-rev-2',
      cohort: 'beta-nl-copy',
      consentGranted: true,
      slotVerdicts: [
        { slotId: 'p1_headline', packId: 'PACK-01', canonicalSlot: 'headline', verdict: 'PASS' },
        {
          slotId: 'p5_low_yield_hq',
          packId: 'PACK-05',
          canonicalSlot: 'deal_bridge',
          verdict: 'EDIT',
          reasons: ['ai_stiff_tone'],
        },
      ],
      redpenPairs: [
        {
          packId: 'PACK-05',
          canonicalSlot: 'deal_bridge',
          originalText: '임차 구성을 함께 확인해 볼',
          suggestedText: '세입자 만기와 월세 조건을 꼼꼼히 따져볼',
          reasonCategory: 'ai_stiff_tone',
        },
      ],
    });

    const report = synthesizeSelfEvolvingLoopReport({
      cohort: 'beta-nl-copy',
      dataSource: 'seed_fixture',
      events: [...broker1Events, ...broker2Events],
    });

    expect(report.safetyGuards.passed).toBe(true);
    expect(report.telemetrySummary.redpenPromotionCandidates).toBeGreaterThanOrEqual(1);
    expect(report.telemetrySummary.p0PromptTuningFields).toBeGreaterThanOrEqual(1);

    const dealAgenda = report.agendas.find(
      (a) => a.agendaId === 'EVO-BYOD-NEWSLETTER-DEALBRIDGE',
    );
    expect(dealAgenda?.appliedDecision?.choice).toBe('APPROVED_OPTION_B');
    expect(dealAgenda?.readyForExecution).toBe(true);
  });
});
