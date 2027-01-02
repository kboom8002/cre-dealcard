import { describe, expect, it } from 'vitest';
import {
  buildDealCardFactBook,
  checkCombinatorialReidentificationRisk,
  extractConfirmedOnSiteTenantCategories,
  isYieldEligibleForDealCard,
  resolveDealCardSubPosture,
  stripSurroundingLandmarksForTenantExtraction,
  validateFourTruthMarkers,
  verifyEconomicEstimatesInMemo,
} from '@/domain/deal-card/fact-frame';
import {
  compressBrokerSalesLine,
  inspectDealCardStyleAntiPatterns,
} from '@/domain/deal-card/style-linter';
import {
  hasFewShotCopyLeak,
  rerankDealCardCombo,
} from '@/domain/deal-card/combo-reranker';
import { evaluateDealCardSalesPitchRubric } from '@/domain/deal-card/sales-pitch-rubric';
import {
  buildDealCardFewShotBundle,
  delexicalizeReferenceLine,
  selectMatchedDealCardGoldenReferences,
} from '@/lib/deal-card/golden-reference-selector';
import { extractMemoStructuredFacts } from '@/lib/deal-card/memo-pairing';
import { isPointRedundantWithHeadline } from '@/lib/deal-card/ai-copy-finalize';
import { toPublicDealCard } from '@/domain/public-projection/deal-card';
import robots from '@/app/robots';

describe('4-Party Unified DealCard Sales-Pitch Upgrade (Waves 1~3)', () => {
  describe('Wave 1: FactFrame · 지명/임차 격리 · 고위험 추정치 · 수익률 경계 · Hybrid-Replace', () => {
    it('CASE-02: "을지병원 사거리 인근"을 주변 지명으로 격리해 병원 입점 환각 0건 달성', () => {
      const memo =
        '강남구 신사동 을지병원 사거리 인근, 압구정역 도보 5분, 대지 300평대, 자주식 주차 22대, 인근 실거래 대비 20% 저렴';
      const stripped = stripSurroundingLandmarksForTenantExtraction(memo);
      expect(stripped.landmarks.some((l) => l.includes('병원 사거리 인근'))).toBe(true);

      const tenant = extractConfirmedOnSiteTenantCategories(memo);
      expect(tenant.categories).toEqual([]);
      expect(tenant.primaryAnchorCategory).toBeUndefined();

      const structured = extractMemoStructuredFacts(memo);
      expect(structured.anchorCategory).toBeUndefined();
    });

    it('지명과 실입점이 공존할 때 지명 병원은 버리고 1F 약국만 입점 업종으로 추출한다', () => {
      const memo = '을지병원 사거리 인근 코너, 1F 약국 보증금 1억 월 400만, 2F 사무실';
      const tenant = extractConfirmedOnSiteTenantCategories(memo);
      expect(tenant.landmarks.length).toBeGreaterThan(0);
      expect(tenant.primaryAnchorCategory).toBe('약국·근생');
      expect(tenant.categories).not.toContain('병의원·의료 업종');
    });

    it('헌법 §2: 반올림 전 3.499% 차단, 3.500%부터 자격 부여', () => {
      expect(isYieldEligibleForDealCard(3.499)).toBe(false);
      expect(isYieldEligibleForDealCard(3.49)).toBe(false);
      expect(isYieldEligibleForDealCard(3.5)).toBe(true);
      expect(isYieldEligibleForDealCard(4.3)).toBe(true);
      expect(isYieldEligibleForDealCard(21)).toBe(false);
    });

    it('CASE-02·CASE-03: 미검증 20% 저평가 및 4.2년 손익분기 산식 모순을 탐지하고 editorNotices로 격리', () => {
      const gapUnverified = verifyEconomicEstimatesInMemo({
        memoText: '인근 실거래 대비 20% 저평가 매물, 대지 300평',
        askingPriceKrw: 75_000_000_000,
      });
      expect(gapUnverified.hasCompGapClaim).toBe(true);
      expect(gapUnverified.compGapVerified).toBe(false);

      const gapVerified = verifyEconomicEstimatesInMemo({
        memoText: '인근 실거래 대비 20% 저평가, 비교 거래 8건 대지 평당 최근 12개월 기준',
        askingPriceKrw: 75_000_000_000,
      });
      expect(gapVerified.compGapVerified).toBe(true);

      // 200억 ÷ 7.5억 ≈ 26.7년 vs 4.2년 (산식 없음 → 미검증)
      const bepContradiction = verifyEconomicEstimatesInMemo({
        memoText: '자가 전환 시 연 임차료 약 7.5억 절감, 손익분기 4.2년',
        askingPriceKrw: 20_000_000_000,
      });
      expect(bepContradiction.hasRentSavingClaim).toBe(true);
      expect(bepContradiction.rentSavingEokBand).toBe('7억원대');
      expect(bepContradiction.hasBepClaim).toBe(true);
      expect(bepContradiction.bepVerified).toBe(false);

      const fb = buildDealCardFactBook({
        posture: 'owner_occupied',
        region: '서초구 양재동',
        priceBand: '200억대',
        askingPriceKrw: 20_000_000_000,
        memoText: '2·4·5층 공실 즉시 입주, 자가 전환 시 연 임차료 약 7.5억 절감, 손익분기 4.2년',
      });
      expect(fb.editorNotices.some((n) => n.code === 'bep_formula_unverified')).toBe(true);
    });

    it('3-Tier dealNote: 매도인 명도/위반건축물 없음은 null, 실제 소송·허가 미취득만 Tier-3 dealNote 생성', () => {
      const sellerHandoverFb = buildDealCardFactBook({
        posture: 'value_add',
        region: '강남구 신사동',
        memoText: '매도인 명도 조건(일부 완료, 잔여 협의 중), 다필지 신축부지, 위반건축물 없음',
      });
      expect(sellerHandoverFb.dealNote).toBeNull();
      expect(sellerHandoverFb.subPosture).toBe('dev_newbuild');

      const lawsuitFb = buildDealCardFactBook({
        posture: 'value_add',
        region: '강남구 역삼동',
        memoText: '일부 층 명도 소송 진행 중, 건축허가 미취득 신축부지',
      });
      expect(lawsuitFb.dealNote?.code).toBe('eviction_lawsuit');
      expect(lawsuitFb.dealNote?.text).toBe('참고: 일부 층 명도 소송 진행 중');
      // 2번째 Tier-3(permit_pending)은 editorNotices로 전달
      expect(lawsuitFb.editorNotices.some((n) => n.code === 'extra_tier3_permit_pending')).toBe(true);
    });

    it('4대 정직 표지어: 부분공실 전층만실·매도인명도 과장/오탐·단기만기 즉시명도 치환 차단', () => {
      const partialVacFb = buildDealCardFactBook({
        posture: 'income',
        memoText: '지상 2~10층 오피스 만실, 지하 1층 공실',
      });
      expect(validateFourTruthMarkers('전층 만실 운영', partialVacFb).ok).toBe(false);
      expect(validateFourTruthMarkers('지상 오피스 10개 호실 만실', partialVacFb).ok).toBe(true);

      const handoverFb = buildDealCardFactBook({
        posture: 'value_add',
        memoText: '매도인 명도 조건, 일부 완료 및 잔여 협의 중',
      });
      expect(validateFourTruthMarkers('전층 명도 완료·즉시 착공', handoverFb).ok).toBe(false);
      expect(validateFourTruthMarkers('전층 명도 미합의', handoverFb).ok).toBe(false);
      expect(validateFourTruthMarkers('매도인 명도 조건(일부 완료)', handoverFb).ok).toBe(true);

      const expiryMemo = '일부 호실 임대차 6개월 내 만기 도래 예정';
      const expiryFb = buildDealCardFactBook({ posture: 'income', memoText: expiryMemo });
      expect(validateFourTruthMarkers('만기 즉시 명도 가능', expiryFb, expiryMemo).ok).toBe(false);
      expect(validateFourTruthMarkers('만기 도래층 임대조건 재협의', expiryFb, expiryMemo).ok).toBe(true);
    });

    it('조합 재식별 위험 감지, PublicDealCard dealNote 투영, robots.txt /dc/ 차단', () => {
      const risk = checkCombinatorialReidentificationRisk({
        region: '영등포구 양평동',
        priceBand: '250억대',
        headline: '역 도보 1분 대로변 코너 업무빌딩',
        points: ['지상 10층 규모', '2010년대 준공 사옥급 업무시설', '주차 20대 이상 확보'],
      });
      expect(risk.riskLevel).toBe('high');
      expect(risk.recommendedGeneralizations).toContain('strip_floors');

      const pubDto = toPublicDealCard({
        id: 'test-dc-1',
        building: {
          id: 'test-dc-1',
          area_signal: '강남구 역삼동',
          asset_type: '근린생활시설',
          price_band: '100억대',
        },
        signalCard: {
          title: '강남 역세권 신축부지',
          area_signal: '강남구 역삼동',
          asset_type: '신축부지',
          price_band: '100억대',
          body: {
            card4: {
              region: '강남구 역삼동',
              use: '신축부지',
              priceBand: '100억대',
              headline: '강남 역세권 코너 신축부지',
              points: ['다필지 일괄 매입 규모', '대로변 코너 전면 노출', '트리플 역세권 도보 4분'],
              dealNote: '참고: 신축 건축허가 취득 전 단계',
              dealNoteCode: 'permit_pending',
            },
          },
        },
        teaserDoc: null,
        brokerProfile: { displayName: '홍길동', is_licensed: true },
        hasImDoc: false,
        isPptxApproved: false,
        pptxDownloadUrl: '',
      });
      expect(pubDto.dealNote).toBe('참고: 신축 건축허가 취득 전 단계');

      const robotsCfg = robots();
      const rulesArr = Array.isArray(robotsCfg.rules) ? robotsCfg.rules : [robotsCfg.rules];
      const wildcardRule = rulesArr.find((r) => r.userAgent === '*');
      const disallowList = Array.isArray(wildcardRule?.disallow)
        ? wildcardRule?.disallow
        : wildcardRule?.disallow
          ? [wildcardRule.disallow]
          : [];
      expect(disallowList).toContain('/dc/');
    });
  });

  describe('Wave 2: STYLE-01~10 린터 · 1+3 조합 리랭커 · 8자 복붙 차단 · 4렌즈 예비', () => {
    it('번역체·수혜자 장식·금지 외래어를 압축 교정하고 STYLE-10은 감점만 적용한다', () => {
      const c1 = compressBrokerSalesLine('임차인과 방문객 편의를 위한 주차 20대 이상');
      expect(c1.text).toBe('주차 20대 이상 확보');
      expect(c1.preservedModality).toBe(true);

      const c2 = compressBrokerSalesLine('인근 지하철역 2곳으로 나뉘는 출퇴근 동선');
      expect(c2.text).toBe('지하철 2개역 도보권 입지');

      const c3 = compressBrokerSalesLine('지하 1층 공실·추가 임대 가능성 보유');
      expect(c3.text).toContain('지하 1층 공실');
      expect(c3.text).not.toMatch(/보유$/);

      const c4 = compressBrokerSalesLine('외관·설비 개선형 밸류애드 근생');
      expect(c4.text).not.toContain('밸류애드');

      const c5 = compressBrokerSalesLine('주차 20대 이상, 주차 공간 확보');
      expect(c5.text).toBe('주차 20대 이상 확보');

      const oalpLint = inspectDealCardStyleAntiPatterns('공시지가 비중 60%대, 토지가치 중심');
      expect(oalpLint.hasHardBlock).toBe(false);
    });

    it('1+3 조합 리랭커가 preferredRec 순서보다 서브포스처 1순위 알파를 우선하고 미검증 추정치·8자 복붙을 차단한다', () => {
      const memo =
        '2·4·5층 공실 즉시 입주, 자가 전환 시 연 임차료 약 7.5억 절감, 손익분기 4.2년, 환승역 도보 5분, 자주식 주차 20대';
      const factBook = buildDealCardFactBook({
        posture: 'owner_occupied',
        region: '서초구 양재동',
        priceBand: '200억대',
        askingPriceKrw: 20_000_000_000,
        memoText: memo,
      });
      expect(
        resolveDealCardSubPosture({
          posture: 'owner_occupied',
          memoText: memo,
          askingPriceKrw: 20_000_000_000,
          economicEstimates: factBook.economicEstimates,
        }),
      ).toBe('owner_immediate');

      const pool = [
        // LLM이 preferredRec=true로 넣은 약한 일반 문구 및 미검증 4.2년 손익분기, 8자 복붙
        { text: '자가 전환 손익분기 4년대 추정', axis: 'yield' as const, preferredRec: true },
        { text: '입지·상권 여건 확인 가능', axis: 'location' as const, preferredRec: true },
        { text: '타매물고유문구그대로복사한예시', axis: 'scarcity' as const, preferredRec: true },
        // 실제 고신호 알파 후보들 (preferredRec=false여도 Top-3로 승격되어야 함)
        { text: '2·4·5층 공실, 잔금 후 바로 사용', axis: 'building' as const, preferredRec: false },
        { text: '자가 전환 시 임차료 연 7억대 절감 추정', axis: 'yield' as const, preferredRec: false },
        { text: '자주식 주차 20대 이상 확보', axis: 'building' as const, preferredRec: false },
        { text: '연면적 600평대 단독 사옥 규모', axis: 'scarcity' as const, preferredRec: false },
        { text: '환승역 도보 5분, 임직원 출퇴근 편리', axis: 'location' as const, preferredRec: false },
      ];

      expect(hasFewShotCopyLeak('타매물고유문구그대로복사한예시', ['타매물고유문구그대로복사한예시'], 8)).toBe(true);

      const reranked = rerankDealCardCombo({
        headlineCandidates: ['환승역 5분, 3개 층 즉시 입주 사옥'],
        candidatePool: pool,
        factBook,
        memoText: memo,
        chips: { region: '서초구 양재동', use: '사옥', area: '연면적 600평대', priceBand: '200억대' },
        injectedFewShotPhrases: ['타매물고유문구그대로복사한예시'],
        isRedundantWithHeadline: isPointRedundantWithHeadline,
      });

      const top3Texts = reranked.recommendedList.map((c) => c.text);
      expect(top3Texts).not.toContain('자가 전환 손익분기 4년대 추정');
      expect(top3Texts).not.toContain('타매물고유문구그대로복사한예시');
      expect(top3Texts).not.toContain('입지·상권 여건 확인 가능');
      expect(top3Texts.some((t) => t.includes('2·4·5층 공실'))).toBe(true);
      expect(top3Texts.some((t) => t.includes('7억대 절감'))).toBe(true);
      expect(reranked.scoredReserves.length).toBeGreaterThan(0);
    });
  });

  describe('Wave 3: MMR 탈어휘화 레퍼런스 v2 & 2단 세일즈 피치 루브릭', () => {
    it('탈어휘화 및 MMR 선택이 gold 등급 우선 + 고유 역명·숫자 자리표시자 치환을 수행한다', () => {
      const delex = delexicalizeReferenceLine('강남구 역삼동 선릉역 도보 4분 월 임대료 5,100만원대');
      expect(delex).toContain('{역명}');
      expect(delex).toContain('도보 {N}분');
      expect(delex).toContain('{월세구간}');
      expect(delex).not.toContain('선릉역');
      expect(delex).not.toContain('5,100');

      const refs = selectMatchedDealCardGoldenReferences({
        posture: 'income',
        priceTier: '100_250_eok',
        regionToExclude: '영등포구 당산동',
        edgeTags: ['partial_vacancy', 'low_yield_core_pivot'],
        limit: 2,
      });
      expect(refs.length).toBe(2);
      expect(refs[0].refId).not.toBe(refs[1].refId);

      const bundle = buildDealCardFewShotBundle({
        postureTitle: '임대수익형',
        region: '영등포구 당산동',
        use: '근린생활시설',
        priceBand: '100억대',
        facts: { memoSummary: '1F 약국 입점, 지하 1층 공실, 월세 1,900만원' },
      });
      expect(bundle.sectionText).toContain('문형골격');
      expect(bundle.sectionText).toContain('경계·실익 대조');
      expect(bundle.injectedPhrases.length).toBeGreaterThan(0);
    });

    it('2단 루브릭이 모범 카피는 VIP 통과(≥85), 함정 카드(금지 외래어·전층만실 과장·dealNote 누락)는 0점 실격 처리한다', () => {
      const memo = '선유도역 도보 1분, 1층 대형 카페, 지상 오피스 10개 호실 만실, 지하 1층 공실, 3필지, 월 5,100만원';
      const factBook = buildDealCardFactBook({
        posture: 'income',
        region: '영등포구 양평동',
        priceBand: '250억대',
        memoText: memo,
      });

      const goldScore = evaluateDealCardSalesPitchRubric({
        headline: '선유도역 도보 1분, 대형 카페 오피스',
        points: [
          '지상 오피스 10개 호실 만실 운영',
          '월 임대료 5천만원대, 지하층 제외',
          '지하 1층 공실, 추가 임대 여력',
        ],
        pointAxes: ['tenant', 'yield', 'value'],
        factBook,
        factContext: `${memo} 5천만원대`,
        memoText: memo,
        chips: { region: '영등포구 양평동', use: '업무시설', priceBand: '250억대' },
      });
      expect(goldScore.stage1Passed).toBe(true);
      expect(goldScore.totalScore100).toBeGreaterThanOrEqual(85);
      expect(goldScore.decision).toBe('vip_direct_send');

      // 함정 1: 부분 공실 매물에 "전층 만실" 표기 → 0점 실격
      const trapScope = evaluateDealCardSalesPitchRubric({
        headline: '선유도역 도보 1분 오피스 빌딩',
        points: ['전층 만실 운영', '월 임대료 5천만원대', '3필지 일괄 매입'],
        factBook,
        factContext: `${memo} 5천만원대`,
        memoText: memo,
      });
      expect(trapScope.stage1Passed).toBe(false);
      expect(trapScope.totalScore100).toBe(0);
      expect(trapScope.decision).toBe('regenerate_or_review');

      // 함정 2: 금지 외래어("업사이드") → 0점 실격
      const trapJargon = evaluateDealCardSalesPitchRubric({
        headline: '선유도역 도보 1분 오피스 빌딩',
        points: ['지상 오피스 10개 호실 만실', '월 임대료 5천만원대', '지하 1층 공실, 임대 업사이드'],
        factBook,
        factContext: `${memo} 5천만원대`,
        memoText: memo,
      });
      expect(trapJargon.stage1Passed).toBe(false);
      expect(trapJargon.totalScore100).toBe(0);

      // 함정 3: Tier-3 명도 소송 누락 → 0점 실격
      const lawsuitFb = buildDealCardFactBook({
        posture: 'value_add',
        memoText: '일부 층 명도 소송 진행 중, 다필지 코너 신축부지',
      });
      const trapMissingNote = evaluateDealCardSalesPitchRubric({
        headline: '강남권 다필지 코너 신축부지',
        points: ['다필지 일괄 매입 개발 규모', '대로변 코너 전면 노출', '트리플 역세권 도보 4분'],
        dealNote: null,
        factBook: lawsuitFb,
        factContext: '다필지 코너 신축부지 대로변 트리플 역세권 도보 4분',
      });
      expect(trapMissingNote.stage1Passed).toBe(false);
      expect(trapMissingNote.hardGateViolations.some((v) => v.includes('MISSING_TIER3_DISCLOSURE'))).toBe(true);
    });
  });
});
