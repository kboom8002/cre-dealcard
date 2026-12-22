/**
 * @file src/tests/golden/seogyoseok-72h-regression.test.ts
 * @description 서교석 중개인(JS부동산중개법인) 72시간 실사용 리뷰 5대 지적사항 전수 골든 회귀 테스트
 *
 * 1. 딜카드 장점: 비장점(저수익 경고·단순 층수/용도지역 제원·미검증 외장)·번역투·음절 절단·부정어 반전·OO사옥 0건 보장
 * 2. 딜카드 지번 요청 및 공공데이터 보강: 희소 메모 감지 + 지번 기반 공공데이터 장점 합성(지번/PNU 비노출 + Rule 77 준수)
 * 3. 뉴스레터 표지 헤드라인: 3인칭 자칭·관료적 상투구("선별 매수와 보유 점검") 차단 및 현장 1인칭 중개인 문체 강제
 * 4. 뉴스레터 이슈 카드("비티의 인사이트 노트" 벤치마크): 단일 사건(1 Card = 1 Event) 클러스터링, "~커짐입니다"/"~중개입니다" 근절, 제목+부제+3줄 팩트 불릿
 * 5. IM 및 전사 AI 카피 품질: 용어사전 오치환("임대가능면적 전부 계약 중시") 제거, 어간 절단("공실이 없") 방지, 저수익 자산 토지가치 피벗, 미검증 설비 문구 제거
 */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/external/address-resolver', () => ({
  resolveAddress: vi.fn(async (q: string) => ({
    pnu: '1168010100108230010',
    sigunguCd: '11680',
    bjdongCd: '10100',
    platGbCd: '0',
    bun: '0823',
    ji: '0010',
    roadAddress: '서울특별시 강남구 테헤란로 152',
    jibunAddress: q,
    lat: 37.5006,
    lng: 127.0364,
  })),
}));

vi.mock('@/lib/external/building-register-api', () => ({
  fetchBuildingRegister: vi.fn(async () => ({
    platArea: 330.58,
    totalArea: 991.74,
    bcRat: 54.2,
    vlRat: 248.5,
    grndFlrCnt: 5,
    ugrndFlrCnt: 1,
    mainPurpose: '제2종근린생활시설',
    useAprDay: '20210514',
    elevatorCount: 1,
    selfParkingCount: 6,
    mechanicalParkingCount: 0,
    parkingCount: 6,
    hasViolation: false,
  })),
  fetchBuildingRecap: vi.fn(async () => null),
}));

vi.mock('@/lib/external/land-use-api', () => ({
  fetchLandUsePlan: vi.fn(async () => ({
    zoningDistrict: '제3종일반주거지역',
    roadAccess: '광대소각',
    landShape: '정방형',
    landArea: 330.58,
    // V-World inferred_zoning — Rule 77: 공식 조회가 아니므로 잔여 용적률 %p 주장 금지
    limitsSource: 'inferred_zoning',
  })),
}));

vi.mock('@/lib/external/land-price-api', () => ({
  fetchLandPrice: vi.fn(async () => ({
    pricePerSqm: 16_500_000, // 대지 약 54.5억 / 호가 65억 대비 ~84%
    landArea: 330.58,
    baseYear: 2025,
  })),
}));

vi.mock('@/lib/external/kakao-map-api', () => ({
  fetchLocationPoi: vi.fn(async () => ({
    nearestStation: {
      name: '역삼역',
      distanceM: 280,
      walkMinutes: 4,
    },
    candidateSpots: [
      { name: '역삼역 2호선', category: 'subway', distanceM: 280 },
      { name: '강남역 2호선', category: 'subway', distanceM: 720 },
    ],
  })),
}));

import {
  DEAL_CARD_COPY_TF8_SPEC,
  buildDealCardCopyPrompt,
  isDisqualifiedDealCardStrength,
  rewriteDealCardBlindPlaceholders,
} from '@/ai/prompts/broker-deal-card';
import {
  buildTf8AxiosClusterPrompt,
  buildTf8DraftPrompt,
} from '@/ai/prompts/magazine-taskflow';
import { AxiosGlassIssueCard } from '@/components/magazine/AxiosGlassIssueCard';
import { CrePromptRegistry } from '@/domain/building/mobile-im/cre-prompt-registry';
import { buildNarrativeUserPrompt } from '@/domain/building/mobile-im/narrative-prompt';
import {
  normalizeTerminology,
  normalizeTerminologyAsync,
} from '@/domain/building/mobile-im/terminology-normalizer';
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
  enforceNominalBulletStyle,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { clusterArticlesIntoFiveIssues } from '@/domain/magazine/issue-clustering';
import type { NewsPoolItem } from '@/domain/magazine/news-channels';
import { cleanBlindPoints } from '@/lib/deal-card/blind-guard';
import {
  deriveDealCardHeadlineCandidates,
  repairDealCardLine,
} from '@/lib/deal-card/copy-limits';
import {
  countVerifiedStrengthSignals,
  extractAddressQueryFromMemo,
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import {
  enrichDealCardPublicFacts,
  shouldPromptAddressEnrichment,
} from '@/lib/deal-card/public-fact-enricher';
import {
  buildSsotSummaryAndPptxSections,
  resolveBrokerCopyAndDefaultPoints,
} from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import { evaluateCreCopyQuality } from '@/lib/qa/cre-copy-quality-oracle';

describe('서교석 중개인 72h 리뷰 전수 회귀 검증 (DealCard · Newsletter · IM)', () => {
  describe('1. 딜카드 장점 선별 · 현장 어휘 · 절단/반전/OO사옥 0건', () => {
    it('비장점(저수익 경고·단순 스펙·미검증 외장·번역투)을 즉시 탈락시키고 진성 장점만 통과시킨다', () => {
      const memo = '강남구 역삼동 근생빌딩 매매 65억 보증금 2억 월세 1400만 역삼역 도보 4분 코너 전층 근생 만실';

      const badCandidates = [
        '권역 평균 대비 저수익',
        '수익형 재검토 필요',
        '연 2.6% 임대수익 확보',
        '지하1층·지상6층 규모',
        '제2종일반주거지역 소재',
        '전면 통창·석재 마감',
        '향후 처분 유연성 확보',
        '오피스 임차 수요 흡수',
      ];
      for (const bad of badCandidates) {
        expect(isDisqualifiedDealCardStrength(bad, memo), `Should reject: ${bad}`).toBe(true);
      }

      const goodCandidates = [
        '역삼역 도보 4분 초역세권',
        '양면 도로 접한 코너 가시성',
        '전층 우량 근생 만실 운영',
      ];
      for (const good of goodCandidates) {
        expect(isDisqualifiedDealCardStrength(good, memo), `Should keep: ${good}`).toBe(false);
      }

      const oracle = evaluateCreCopyQuality(goodCandidates, {
        deliverable: 'deal_card',
        verifiedContext: memo,
      });
      expect(oracle.ok).toBe(true);
      expect(oracle.violations).toHaveLength(0);
    });

    it('글자 수 압축 시 음절 절단("출퇴근 편", "명도 협")과 부정어 탈락("추가 수선비 [없음]")이 절대 발생하지 않는다', () => {
      const l1 = repairDealCardLine('강남역 도보 3분 거리에 위치하여 임차인 출퇴근 편리함', { max: 22 });
      const l2 = repairDealCardLine('매도인 직접 사용 중으로 잔금 시 전층 명도 협의 가능', { max: 22 });
      const l3 = repairDealCardLine('최근 내외관 전체 리모델링 완료로 추가 수선비 없음', { max: 22 });

      expect(l1).not.toMatch(/편$/);
      expect(l2).not.toMatch(/협$/);
      expect(l3).not.toMatch(/추가\s*수선비$/);

      const oracle = evaluateCreCopyQuality([l1, l2, l3], { deliverable: 'deal_card' });
      expect(oracle.ok, JSON.stringify(oracle.violations)).toBe(true);

      // 지역명+사옥("역삼 사옥")은 오탐 마스킹 금지, 실제 고유 건물명 마스킹 잔재("OO사옥")는 "사옥형 빌딩"(다수 임차 오해 방지)으로 자연 치환
      expect(cleanBlindPoints(['역삼 사옥 즉시 입주 가능'])).toEqual(['역삼 사옥 즉시 입주 가능']);
      expect(rewriteDealCardBlindPlaceholders('OO사옥 통임대 완료')).toBe('사옥형 빌딩 통임대 완료');
    });

    it('저수익(2.66%) 도심 매물에서는 헤드라인·프롬프트 모두 저수익률을 전면에 노출하거나 권역 평균과 비교하지 않는다', () => {
      const headlines = deriveDealCardHeadlineCandidates({
        posture: 'income',
        points: ['연 2.66% 임대수익', '역삼역 도보 4분 코너', '전층 근생 만실 운영'],
      });
      expect(headlines.join(' ')).not.toContain('2.66%');
      expect(headlines.join(' ')).not.toContain('2.7%');

      const prompt = buildDealCardCopyPrompt({
        mode: 'points',
        postureTitle: '임대수익형',
        region: '강남구 역삼동',
        use: '근린생활시설',
        priceBand: '65억',
        facts: {
          yieldPct: 2.66,
          regionalBenchmarkYieldPct: 3.8,
          memoSummary: '역삼동 코너 근생빌딩 65억 월 1400만',
        },
      });
      expect(DEAL_CARD_COPY_TF8_SPEC.version).toBe('2.1');
      expect(prompt.userPrompt).not.toContain('인근 권역 평균 수익률(%)=');
      expect(prompt.userPrompt).toContain('현행 수익률은 장점 소구 대상이 아니므로');
    });
  });

  describe('2. 딜카드 희소 메모 감지 및 지번 기반 공공데이터 장점 보강', () => {
    it('장점 단서와 지번이 모두 부족한 메모를 감지하고, 지번이 있으면 공공데이터 장점을 블라인드 안전하게 합성한다', async () => {
      const sparseMemo = '역삼동 급매 65억 컨디션 좋음 연락 요망';
      expect(extractAddressQueryFromMemo(sparseMemo)).toBeNull();
      const verifiedSignals = countVerifiedStrengthSignals(extractMemoStructuredFacts(sparseMemo));
      expect(verifiedSignals).toBeLessThan(2);
      expect(
        shouldPromptAddressEnrichment({
          memoText: sparseMemo,
          privateAddressQuery: '',
          verifiedFactCount: verifiedSignals,
        }),
      ).toBe(true);

      const addressMemo = '서울 강남구 역삼동 823-10 급매 65억 보증금 2억 월세 1400만';
      const extractedAddr = extractAddressQueryFromMemo(addressMemo);
      expect(extractedAddr).toBe('서울 강남구 역삼동 823-10');

      const enriched = await enrichDealCardPublicFacts({
        addressQuery: extractedAddr!,
        askingPriceKrw: 6_500_000_000,
      });

      expect(enriched.matched).toBe(true);
      expect(enriched.verifiedCandidates.length).toBeGreaterThanOrEqual(4);
      expect(enriched.sourceBadges).toEqual(
        expect.arrayContaining(['건축물대장', '토지이용계획', '개별공시지가', '역세권POI']),
      );

      // 고객 노출 후보 문구에 지번(823-10), 도로명 상세번지(152), PNU(11680...) 절대 비노출 + Rule 77 미검증 용적률 %p 금지
      const candidateLines = enriched.verifiedCandidates.map((c) => c.text);
      const joinedCandidates = candidateLines.join(' | ');
      expect(joinedCandidates).not.toContain('823-10');
      expect(joinedCandidates).not.toContain('1168010100108230010');
      expect(joinedCandidates).not.toContain('테헤란로 152');
      expect(joinedCandidates).not.toMatch(/용적률\s*여유|\d+%p/);

      const parsedCard = parseMemoIntoCard4(`${addressMemo}\n${candidateLines.join('\n')}`);
      const cardOracle = evaluateCreCopyQuality(
        [parsedCard.headline ?? '', ...(parsedCard.points ?? []).map((p) => p ?? '')],
        {
          deliverable: 'deal_card',
          verifiedContext: `${addressMemo}\n${candidateLines.join('\n')} 승강기 있음 자주식 주차 6대`,
        },
      );
      expect(cardOracle.ok, JSON.stringify(cardOracle.violations)).toBe(true);
    });
  });

  describe('3 & 4. 뉴스레터 표지 제목 · 단일 사건 클러스터링 · 저널리즘 카드("비티의 인사이트 노트" 벤치마크)', () => {
    it('표지 제목 프롬프트가 3인칭 자칭과 관료적 상투구를 차단하고 1인칭 현장 중개인 어조를 강제한다', () => {
      const draftPrompt = buildTf8DraftPrompt({
        monthLabel: '2026년 12월 1주',
        regionFocus: '강남·서초',
        cadence: 'weekly',
        dealSummaries: ['강남구 역삼동 · 근생빌딩 · 65억 (역삼역 도보 4분 코너)'],
        newsTitles: ['한은 기준금리 연 3.25%로 0.25%p 인상', '강남권 중소형 빌딩 1분기 거래량 18% 증가'],
      });

      expect(draftPrompt.systemPrompt).toContain('[Field-Broker-Cover-Headline]');
      expect(draftPrompt.systemPrompt).toContain('조달 점검');
      expect(draftPrompt.systemPrompt).toContain('3인칭 자기호칭');
    });

    it('서로 다른 사건을 합치지 않고(1 Card = 1 Event), 비문 종결("~커짐입니다") 없이 제목+부제+3줄 팩트 불릿을 생성·렌더링한다', () => {
      const realArticles: Array<NewsPoolItem & { publishedAt?: string }> = [
        {
          id: 'real-rate-1',
          title: '반도체 호황·물가 부담 속 한은 기준금리 3.25%로 인상',
          summary:
            '1줄: 핵심 팩트: 한국은행이 기준금리를 연 3.00%에서 3.25%로 0.25%포인트 인상함 | 2줄: 브로커 임플리케이션: 대출 금리 부담 커짐 | 추천 액션: 매물 확인 후 중개',
          topic: '금리·매크로',
          source: '한국경제',
          publishedAt: '2026-12-02',
        },
        {
          id: 'real-rate-2',
          title: '시중은행 기업 시설자금 대출 금리 연 4.6%대 재진입',
          summary:
            '5대 시중은행 중소법인 시설자금 평균 금리가 전월 대비 0.18%포인트 오른 연 4.62%로 집계됨. 고정금리 혼합형 선택 비중도 64%로 늘어남.',
          topic: '금리·매크로',
          source: '매일경제',
          publishedAt: '2026-12-02',
        },
        {
          id: 'real-policy-1',
          title: '국토부 도심 노후 상업지역 용적률 완화 시행령 입법예고',
          summary:
            '준공 30년 이상 도심 근생·업무시설 리모델링 시 공개공지 확보 조건으로 용적률을 법정 상한의 120%까지 허용하는 개정안이 예고됨.',
          topic: '정책·세제·규제',
          source: '서울경제',
          publishedAt: '2026-12-01',
        },
        {
          id: 'real-supply-1',
          title: '강남 GBD 프라임 오피스 공실률 1.8% 기록·임대료 상승 지속',
          summary:
            '테헤란로 권역 대형 오피스 평균 공실률이 1.8%로 낮아짐. IT·바이오 임차 수요 유입으로 명목 임대료는 전년 대비 6.4% 상승함.',
          topic: '공급·인프라·개발',
          source: '머니투데이',
          publishedAt: '2026-12-01',
        },
        {
          id: 'real-tx-1',
          title: '서울 50억~150억 꼬마빌딩 법인 매수 비중 58% 돌파',
          summary:
            '올해 서울 중소형 빌딩 실거래 412건 중 법인 매수 건수가 239건으로 58.0%를 차지함. 사옥 실사용 목적 매입이 거래 회복을 견인함.',
          topic: '실거래·매매동향',
          source: '한국경제',
          publishedAt: '2026-12-01',
        },
        {
          id: 'curated-fallback-1',
          title: '정적 큐레이션 샘플 타이틀',
          summary: '정적 큐레이션 샘플 요약입니다.',
          topic: '금리·매크로',
          source: '큐레이션',
        },
      ];

      const issues = clusterArticlesIntoFiveIssues(realArticles);
      expect(issues).toHaveLength(5);

      for (const issue of issues) {
        // 1) 정적 curated-* 템플릿이 실제 기사를 밀어내지 못함
        expect(issue.sources ?? []).not.toContain('큐레이션');
        // 2) 서로 다른 기사를 같은 토픽이라는 이유만으로 합치지 않음 (1 Card = 1 Concrete News Event)
        expect(issue.articleCount).toBe(1);
        // 3) v11.5 비중복 원칙: 명시 cardSubtitle 미주입 시 중복 부제 자동 합성을 생략하고, 원문 문장 수에 맞춰 무날조 팩트 불릿(1~3개)으로 전달
        if (issue.subtitle) {
          expect(issue.subtitle).not.toBe(issue.title);
        }
        expect(Array.isArray(issue.bullets) && issue.bullets.length >= 1).toBe(true);

        const oracle = evaluateCreCopyQuality(
          [issue.title, issue.subtitle ?? '', ...(issue.bullets ?? []), issue.brief],
          { deliverable: 'newsletter' },
        );
        expect(oracle.ok, JSON.stringify(oracle.violations)).toBe(true);
      }

      // TF8 클러스터 프롬프트도 단일 사건 + subtitle + bullets 계약을 명시
      const clusterPrompt = buildTf8AxiosClusterPrompt({
        cadenceLabel: '2026년 12월 1주',
        preferredRegions: ['강남·서초'],
        cadence: 'weekly',
        candidateIssues: issues,
        sourceArticles: realArticles.filter((a) => !String(a.id || '').startsWith('curated-')),
      });
      expect(clusterPrompt.systemPrompt).toContain('subtitle');
      expect(clusterPrompt.systemPrompt).toContain('bullets');

      // 카드 UI 렌더링: [채널명 01] 배지 + 제목 + 부제 + 불릿 정상 노출
      const html = renderToStaticMarkup(
        React.createElement(AxiosGlassIssueCard, {
          index: 0,
          tone: issues[0].memoTone,
          title: issues[0].title,
          subtitle: issues[0].subtitle,
          bullets: issues[0].bullets,
          brief: issues[0].brief,
          channelLabel: '경제·금리',
        }),
      );
      expect(html).toContain('01');
      expect(html).toContain(issues[0].title);
      if (issues[0].subtitle) {
        expect(html).toContain(issues[0].subtitle);
      }
    });
  });

  describe('5. IM(모바일/PPTX) 한국어 프롬프트 · 용어사전 · 어간 보존 · 미검증 설비 차단', () => {
    it('용어사전 정규화가 현장 표준어(만실·초역세권·역세권·평당가)를 파괴하지 않는다', async () => {
      const sample = '강남역 초역세권 입지로 만실 시 안정적 수익과 토지 평당가 경쟁력을 확보했습니다.';
      const syncOut = normalizeTerminology(sample).text;
      const asyncOut = (await normalizeTerminologyAsync(sample)).text;

      for (const out of [syncOut, asyncOut]) {
        expect(out).toContain('초역세권');
        expect(out).toContain('만실 시');
        expect(out).toContain('평당가');
        expect(out).not.toContain('임대가능면적 전부 계약 중시');
        expect(out).not.toContain('역세권(도보 5분 이내)');
      }
    });

    it('개조식 변환기가 "공실이 없습니다"를 "공실이 없"으로 자르지 않고, 저수익 자산은 토지·입지 가치로 피벗한다', () => {
      const b1 = enforceNominalBulletStyle('전층 장기 임대가 완료되어 공실이 없습니다.');
      const b2 = enforceNominalBulletStyle('대로변 코너 접면으로 가시성이 돋보입니다.');
      expect(b1).toMatch(/공실\s*없음$/);
      expect(b2).toMatch(/가시성\s*우수$/);

      const lowYieldInput = {
        address: '서울특별시 강남구 역삼동 823-10',
        title: '역삼 코너 빌딩',
        posture: 'core_income',
        askingPriceManwon: 650_000,
        landAreaSqm: 330.58,
        gfaSqm: 991.74,
        totalDepositManwon: 20_000,
        totalRentManwon: 1_400,
        calculatedYieldPct: 2.66,
      };
      const factSheet = buildAuthoritativeImFactSheet(lowYieldInput);
      const fallbackPts = buildDeterministicImPointsFallback(lowYieldInput, factSheet);
      const joined = fallbackPts.map((p) => `${p.title} ${p.body}`).join('\n');
      expect(joined).not.toContain('2.66% 수익형');

      const oracle = evaluateCreCopyQuality(
        fallbackPts.flatMap((p) => [p.title, p.body]),
        { deliverable: 'im', verifiedContext: factSheet.factSheetPromptBlock },
      );
      expect(oracle.ok, JSON.stringify(oracle.violations)).toBe(true);
    });

    it('CrePromptRegistry 한국어화 및 quick-generate 미검증 승강기·주차 문구 차단이 작동한다', () => {
      const reg = CrePromptRegistry.getInstance();
      const writerV1 = reg.getActivePrompt('writer_system', 'fixed-seed-1');
      const secIncome = reg.getActivePrompt('section_income_analysis');
      expect(writerV1?.systemPrompt).not.toContain('You are a highly professional');
      expect(secIncome?.systemPrompt).not.toContain('Strictly use markdown tables');

      // narrative-prompt 슬라이싱: location_access 시 poi 유지, investment_thesis 시 floor_leases 유지
      const locPrompt = buildNarrativeUserPrompt(
        'location_access',
        { asset_identity: { asset_type: '근생빌딩' } },
        { poi: { nearestStation: { name: '역삼역' } } } as any,
        {} as any,
      );
      expect(locPrompt).toContain('역삼역');

      const thesisPrompt = buildNarrativeUserPrompt(
        'investment_thesis',
        { asset_identity: { asset_type: '근생빌딩' } },
        null,
        { floor_leases: [{ floor: '1F', tenant_name: '메디컬약국', monthly_rent: 650 }] } as any,
      );
      expect(thesisPrompt).toContain('메디컬약국');

      // quick-generate: 주차·승강기 0대 및 저수익(2.66%)일 때 미검증 설비 양호 단정과 저수익형 문구 미출력
      const extras = resolveBrokerCopyAndDefaultPoints({
        body: {},
        brokerExtras: undefined,
        safeRentRoll: [],
        derivedRegion: '강남구 역삼동',
        totalMonthlyRentManwon: 1400,
        effectiveMonthlyRentManwon: 1400,
        effectiveDepositManwon: 20_000,
        effectiveLandSqm: 330.58,
        priceNum: 650_000,
      });
      expect(extras.defaultPoints.join(' | ')).not.toContain('수익형 자산');

      const { pptxSections } = buildSsotSummaryAndPptxSections({
        body: {},
        cleanAddress: '서울 강남구 역삼동',
        resolvedRoadAddress: '서울 강남구 테헤란로',
        resolvedJibunAddress: '서울 강남구 역삼동',
        resolvedPnu: '1168010100108230010',
        resolvedAllPnus: ['1168010100108230010'],
        resolvedTitle: '역삼 근생빌딩',
        canonicalUse: '근린생활시설',
        derivedRegion: '강남구 역삼동',
        priceNum: 650_000,
        exactEokDisplay: '65억 원',
        effectiveMonthlyRentManwon: 1_400,
        effectiveDepositManwon: 20_000,
        totalMaintManwon: 0,
        effectiveLandSqm: 330.58,
        effectiveGfaSqm: 991.74,
        resolvedSizeSignal: '연면적 300평',
        effectiveZoning: '제3종일반주거지역',
        resolvedLandCategory: '대',
        effectiveCompletionDate: '2021-05-14',
        effectiveFloorsAbove: 5,
        effectiveFloorsBelow: 1,
        rawBcrPct: 54.2,
        bcrPct: 54.2,
        rawFarPct: 248.5,
        farPct: 248.5,
        parkingSpaces: 0,
        elevators: 0,
        rawMainPurposeInput: '근린생활시설',
        effectiveOfficialLandPriceWonSqm: 16_500_000,
        resolvedParcels: undefined,
        vacancyPct: 0,
        capRatePct: 2.35,
        grossYieldPct: 2.66,
        handoverNote: '',
        closingLine: '',
        legacyPosture: 'income',
        facts: {
          land: { landAreaPyeong: 100 },
          building: { totalGrossAreaPyeong: 300 },
          transaction: {
            pricePerPyeongLandWon: 65_000_000,
            pricePerPyeongGfaWon: 21_666_667,
          },
        },
        mappedFloorLeases: [],
        defaultPoints: extras.defaultPoints,
        liveLocationPoi: null,
        defaultComps: [],
        liveDbComps: [],
      });

      const allMd = pptxSections.map((s) => s.markdown).join('\n');
      expect(allMd).not.toContain('승강기·주차 설비 상태 양호');

      const mdOracle = evaluateCreCopyQuality(allMd, {
        deliverable: 'im',
        verifiedContext: '역삼동 근생빌딩 매매 65억 월세 1400만',
      });
      expect(mdOracle.ok, JSON.stringify(mdOracle.violations)).toBe(true);
    });
  });
});
