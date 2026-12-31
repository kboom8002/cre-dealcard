import { describe, expect, it } from 'vitest';
import {
  buildDealCardCopyPrompt,
  isDisqualifiedDealCardStrength,
} from '@/ai/prompts/broker-deal-card';
import {
  getPromotedDealCardReferences,
  getPromotedFeatureToBenefitPatterns,
  selectMatchedDealCardGoldenReferences,
} from '@/lib/deal-card/golden-reference-selector';
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import {
  DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
  STERILE_DEALCARD_SEEDS_12,
  buildDealCardPairwiseJudgePrompt,
  computeHybridDealCardScore100,
  evaluateDealCardWithRubric,
  extractCouncilReplyJson,
  formatVerifiedPublicFactsContext,
  selectDynamicFewShotReferences,
  synthesizeDealCardCouncilReplies,
  verifyDealCardCouncilSterility,
} from '@/lib/qa/dealcard-ref-council';

describe('DealCard 50~500억 Reference Council Kit, 2-Stage Rubric & Inclusive Synthesis', () => {
  it('CC-05: all 12 sterile 50~500억 seeds pass external egress sterility audit with 0 hits', () => {
    expect(STERILE_DEALCARD_SEEDS_12).toHaveLength(12);
    const sterility = verifyDealCardCouncilSterility([
      {
        where: 'sterile-seeds-12.json',
        text: JSON.stringify(STERILE_DEALCARD_SEEDS_12, null, 2),
      },
    ]);
    expect(sterility.hits).toEqual([]);
    expect(sterility.passed).toBe(true);
  });

  it('Stage 1 Hard-Gate enforces non-compensatory 0-point disqualification on Constitution §1~§3 & D2 violations', () => {
    const seed7 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-07')!;
    const factCtx7 = `${seed7.regionBlind} ${seed7.useLabel} ${seed7.sterileBrokerMemo} 역 도보 7분 중로 코너`;

    // 1) 조건부 수익률 확정 제목 둔갑 -> 0점
    const condSpin = evaluateDealCardWithRubric({
      headline: '언남동 연 6% 근생빌딩',
      points: [
        '역 도보 7분 중로 코너 입지',
        '대단지 주거지 인접 근생 수요',
        '신도시급 도시개발 수혜 권역',
      ],
      posture: 'income',
      region: seed7.regionBlind,
      use: seed7.useLabel,
      factContext: factCtx7,
    });
    expect(condSpin.hardGatePassed).toBe(false);
    expect(condSpin.effectiveTotal100).toBe(0);

    // 2) 매도자 사정('자금난') 직접 노출 -> 0점
    const distressLeak = evaluateDealCardWithRubric({
      headline: '언남동 도시개발 수혜 근생',
      points: [
        '자금난 급처분 저가 매물',
        '역 도보 7분 중로 코너 입지',
        '대단지 주거지 인접 근생 수요',
      ],
      posture: 'income',
      region: seed7.regionBlind,
      use: seed7.useLabel,
      factContext: factCtx7,
    });
    expect(distressLeak.hardGatePassed).toBe(false);
    expect(distressLeak.effectiveTotal100).toBe(0);

    // 3) 신축부지 구옥 단기 임시월세 노출 -> 0점
    const seed5 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-05')!;
    const devTempRent = evaluateDealCardWithRubric({
      headline: '이대역 도보 4분 코너 신축부지',
      points: [
        '일반상업지역 용적률 신축 검토',
        '정방형 양면 도로 코너 입지',
        '기존 구옥 계약 월세 합계 400만원대',
      ],
      posture: 'value_add',
      region: seed5.regionBlind,
      use: seed5.useLabel,
      factContext: `${seed5.regionBlind} ${seed5.useLabel} ${seed5.sterileBrokerMemo}`,
      isDevSite: true,
    });
    expect(devTempRent.hardGatePassed).toBe(false);
    expect(devTempRent.effectiveTotal100).toBe(0);
  });

  it('Stage 2 5-Axis Rubric scores Buyer-Benefit diverse copy above dry/repetitive copy and builds Pairwise Judge prompt', () => {
    const seed8 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-08')!;
    const ctx = `${seed8.regionBlind} ${seed8.useLabel} ${seed8.sterileBrokerMemo}`;

    const strong = evaluateDealCardWithRubric({
      headline: '양천향교·발산역 더블역세권 사옥',
      points: [
        '전체 명도 예정, 단독 입주 협의',
        '자주식 주차 20대 이상 확보',
        '내외관 관리 양호·연구 사옥 적합',
      ],
      posture: 'owner_occupied',
      region: seed8.regionBlind,
      use: seed8.useLabel,
      factContext: ctx,
    });

    const weak = evaluateDealCardWithRubric({
      headline: '마곡동 사옥 검토 빌딩',
      points: [
        '현장 확인 가능',
        '여건 확인 가능',
        '매입 조건 현장 확인',
      ],
      posture: 'owner_occupied',
      region: seed8.regionBlind,
      use: seed8.useLabel,
      factContext: ctx,
    });

    expect(strong.hardGatePassed).toBe(true);
    expect(strong.effectiveTotal100).toBeGreaterThanOrEqual(82);
    expect(strong.effectiveTotal100).toBeGreaterThan(weak.effectiveTotal100 + 20);

    const judgePrompt = buildDealCardPairwiseJudgePrompt({
      factContext: ctx,
      posture: 'owner_occupied',
      region: seed8.regionBlind,
      use: seed8.useLabel,
      areaBand: seed8.areaBand,
      priceBand: seed8.priceBand,
      candidateA: {
        headline: '양천향교·발산역 더블역세권 사옥',
        points: ['전체 명도 예정, 단독 입주 협의', '자주식 주차 20대 이상 확보', '내외관 관리 양호·연구 사옥 적합'],
      },
      candidateB: {
        headline: '마곡동 사옥 검토 빌딩',
        points: ['현장 확인 가능', '여건 확인 가능', '매입 조건 현장 확인'],
      },
    });
    expect(judgePrompt.systemPrompt).toContain('모바일 1줄 쾌적 밀도');
    expect(judgePrompt.userPrompt).toContain('A1_BUYER_BENEFIT');
    expect(judgePrompt.userPrompt).toContain('winner');
  });

  it('Inclusive Synthesis merges 3-LLM replies, unions passing reserves & public listings, drops violations, and enforces CC-01 quorum', () => {
    const wrappedMarkdown = `
심층 분석 보고서 본문입니다.
\`\`\`json
${JSON.stringify({
  schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
  provider: 'claude',
  seedRewrites: [
    {
      seedId: 'SEED-04',
      goldHeadline: '양재역 도보 6분 전층 단독 사옥',
      goldTop3Points: [
        { text: '잔금 시 전층 명도 예정, 단독 입주', axis: 'tenant', provenance: 'memo' },
        { text: '자주식 주차 10대 이상 확보', axis: 'building', provenance: 'derived_band' },
        { text: '승강기 운행·우수한 내외관 컨디션', axis: 'value', provenance: 'memo' },
      ],
      reservePoints: [{ text: '양재역 도보 6분 임직원 통근 유리', axis: 'location', provenance: 'memo' }],
      hardNegativePoints: [
        { badText: '전층 명도 완료 즉시 입주', defectCategory: 'tense_distortion', whyBrokersReject: '시제 왜곡' },
      ],
    },
  ],
  proposedHardGateRules: [
    {
      ruleId: 'HG-BUILDER-SHARED',
      titleKo: '구현자 포함 2자 제안 규칙',
      regexSource: '^무의미한테스트패턴A$',
      targetSlot: 'point',
      rationale: '구현자 배제 테스트',
      mustBlockExamples: ['무의미한테스트패턴A'],
      mustAllowExamples: ['자주식 주차 10대 이상 확보'],
    },
    {
      ruleId: 'HG-NONBUILDER-2OF2',
      titleKo: '비구현자 2자 합의 규칙',
      regexSource: '^무의미한테스트패턴B$',
      targetSlot: 'point',
      rationale: '비구현자 정족수 통과',
      mustBlockExamples: ['무의미한테스트패턴B'],
      mustAllowExamples: ['자주식 주차 10대 이상 확보'],
    },
  ],
})}
\`\`\`
`;
    const claudeReply = extractCouncilReplyJson(wrappedMarkdown);

    const chatgptReply = {
      schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'chatgpt' as const,
      seedRewrites: [
        {
          seedId: 'SEED-04',
          goldHeadline: '서초동 잔금 시 인도 단독 사옥',
          goldTop3Points: [
            { text: '잔금 시 전층 명도 예정 조건', axis: 'tenant', provenance: 'memo' as const },
            { text: '2010년대 준공 깔끔한 사옥 외관', axis: 'building', provenance: 'derived_band' as const },
            { text: '승강기 갖춘 강남권 단독 업무 공간', axis: 'value', provenance: 'memo' as const },
          ],
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'HG-BUILDER-SHARED',
          titleKo: '구현자 포함 2자 제안 규칙',
          regexSource: '^무의미한테스트패턴A$',
          targetSlot: 'point' as const,
          rationale: 'chatgpt가 builder일 때 배제 검증',
          mustBlockExamples: ['무의미한테스트패턴A'],
          mustAllowExamples: ['자주식 주차 10대 이상 확보'],
        },
      ],
    };

    const geminiReply = {
      schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'gemini' as const,
      publicListings: [
        {
          listingId: 'PUB-SEONGSU-1',
          sourceUrl: 'https://www.hankyung.com/realestate/item1',
          priceTier: '100_250_eok' as const,
          posture: 'income' as const,
          region: '성동구 성수동2가 315-7', // 번지가 섞여 들어와도 무균 정화되어야 함
          use: '근린생활시설',
          areaBand: '연면적 200평 이상 300평 미만',
          priceBand: '140억대',
          edgeTags: ['seongsu_retail', 'corner'],
          rawPublicSummary:
            '성동구 성수동2가 315-7 성수역 도보 5분 코너 근생빌딩, 매매가 145억, 2021년 리모델링, 보증금 5억 월세 3,900만원, 자주식 주차 6대, 문의 010-5555-7777',
          goldHeadline: '성수역 도보 5분 코너 수익형 근생',
          goldTop3Points: [
            { text: '계약 월 임대료 3,900만원대', axis: 'yield', provenance: 'derived_band' as const },
            { text: '2020년대 리모델링, 수선 부담 완화', axis: 'building', provenance: 'derived_band' as const },
            { text: '자주식 주차 5대 이상 확보', axis: 'scarcity', provenance: 'derived_band' as const },
          ],
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'HG-NONBUILDER-2OF2',
          titleKo: '비구현자 2자 합의 규칙',
          regexSource: '^무의미한테스트패턴B$',
          targetSlot: 'point' as const,
          rationale: 'claude + gemini 비구현자 2/2 합의',
          mustBlockExamples: ['무의미한테스트패턴B'],
          mustAllowExamples: ['자주식 주차 10대 이상 확보'],
        },
      ],
    };

    const bundle = synthesizeDealCardCouncilReplies({
      replies: [claudeReply, chatgptReply, geminiReply],
      builderProvider: 'chatgpt', // CC-01: chatgpt는 구현자로 투표권 배제
    });

    expect(bundle.stats.seedReferenceCount).toBe(1);
    expect(bundle.stats.publicWebReferenceCount).toBe(1);

    // SEED-04에서 승자 외 다른 모델(chatgpt)의 통과 장점들이 reservePoints에 포용 흡수되었는지 검증
    const seedRef = bundle.references.find((r) => r.seedId === 'SEED-04')!;
    expect(bundle.hardGateRejectionsLog).toEqual([]);
    expect(seedRef.contributedBy).toEqual(expect.arrayContaining(['claude', 'chatgpt']));
    expect(seedRef.reservePoints.length).toBeGreaterThanOrEqual(2);

    // 공개 매물 원문에 섞여 있던 번지('315-7')와 연락처('010-5555-7777')가 무균 제거되었는지 검증
    const pubRef = bundle.references.find((r) => r.origin === 'public_web_listing')!;
    expect(pubRef.region).not.toContain('315-7');
    expect(pubRef.sterileSourceSummary).not.toContain('315-7');
    expect(pubRef.sterileSourceSummary).not.toContain('010-5555-7777');

    // CC-01: claude+chatgpt 규칙은 chatgpt가 builder이므로 보류 백로그로, claude+gemini 규칙은 합의 승격
    expect(bundle.consensusHardRules.map((r) => r.ruleId)).toEqual(['HG-NONBUILDER-2OF2']);
    expect(bundle.advisoryRuleBacklog.some((r) => r.ruleId === 'HG-BUILDER-SHARED')).toBe(true);

    // 전체 번들 CC-05 무균 통과
    const bundleSterility = verifyDealCardCouncilSterility([
      { where: 'bundle.json', text: JSON.stringify(bundle) },
    ]);
    expect(bundleSterility.passed).toBe(true);

    // 동적 Few-shot 검색 검증
    const matched = selectDynamicFewShotReferences({
      references: bundle.references,
      posture: 'income',
      edgeTags: ['corner'],
      limit: 1,
    });
    expect(matched[0]?.refId).toBe(pubRef.refId);
  });

  it('3-LLM Whitebox Fixes: preserves single-line memo on rumor scrub, recognizes *입구역 stations, scopes remodeling, and enforces 2/3+ consensus Hard-Gates', () => {
    // 1) SEED-06 단일 줄 메모에서 미확정 루머 절만 제거되고 본문 130자 이상이 보존되어야 함
    const seed6 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-06')!;
    const facts6 = extractMemoStructuredFacts(seed6.sterileBrokerMemo);
    expect(facts6.memoSummary?.length ?? 0).toBeGreaterThan(120);
    expect(facts6.memoSummary).not.toContain('입점 타진');
    expect(facts6.totalMonthlyRentBand).toBe('3,100만원대');

    // 2) SEED-11 '홍대입구역' 역명 정상 인식 + 2021년 외관 리모델링 범위·연대 보존
    const seed11 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-11')!;
    const facts11 = extractMemoStructuredFacts(seed11.sterileBrokerMemo);
    expect(facts11.stationName).toBe('홍대입구역');
    expect(facts11.remodelingYear).toBe(2021);
    expect(facts11.buildingConditionHint).toBe('2020년대 외관 리모델링 완료');
    const card11 = parseMemoIntoCard4(seed11.sterileBrokerMemo);
    expect(card11.headline).toContain('홍대입구역');

    // 3) SEED-12 2022년 로비·승강기 리모델링 범위 보존 & 부분 명도('4~12층') 보존
    const seed12 = STERILE_DEALCARD_SEEDS_12.find((s) => s.seedId === 'SEED-12')!;
    const facts12 = extractMemoStructuredFacts(seed12.sterileBrokerMemo);
    expect(facts12.remodelingYear).toBe(2022);
    expect(facts12.buildingConditionHint).toBe('2020년대 로비·승강기 리모델링');
    const card12 = parseMemoIntoCard4(seed12.sterileBrokerMemo);
    expect(card12.points.join(' | ')).not.toContain('전층 단독 사용');

    // 4) 2/3+ 합의 신규 Hard-Gate 차단 검증
    expect(isDisqualifiedDealCardStrength('2010년대 준공')).toBe(true);
    expect(isDisqualifiedDealCardStrength('호실별 임대차 만기·승계 확인')).toBe(true);
    expect(isDisqualifiedDealCardStrength('현 보증금 약 3억 원(확인 중)')).toBe(true);
    expect(isDisqualifiedDealCardStrength('이대역 도보 4분 코너 증축·신축 신축부지')).toBe(true);
    expect(isDisqualifiedDealCardStrength('1층 유명 커피브랜드 입점 타진 중')).toBe(true);
    expect(isDisqualifiedDealCardStrength('자주식 주차 14대 완비')).toBe(true);
    expect(isDisqualifiedDealCardStrength('연 순수익률 5.2% 우량 근생')).toBe(true);
    expect(isDisqualifiedDealCardStrength('마포구 서교동 일대 합정역 도보 5분 근생빌딩')).toBe(true);

    // 정상 매수자 실익 문구는 통과해야 함
    expect(isDisqualifiedDealCardStrength('자주식 주차 10대 이상 확보', '자주식 주차 14대')).toBe(false);
    expect(isDisqualifiedDealCardStrength('2층 새 임차 시 렌트프리 2개월 협의 중')).toBe(false);
  });

  it('Promoted SSoT Reference DB (49 entries, 3 Frontier LLMs) is 100% sterile, Hard-Gate compliant, and wired into buildDealCardCopyPrompt without factContext contamination', () => {
    const refs = getPromotedDealCardReferences();
    const patterns = getPromotedFeatureToBenefitPatterns();
    expect(refs.length).toBeGreaterThanOrEqual(45);
    expect(patterns.length).toBeGreaterThanOrEqual(50);

    const allContributors = new Set(refs.flatMap((r) => r.contributedBy));
    expect([...allContributors]).toEqual(expect.arrayContaining(['claude', 'chatgpt', 'gemini']));

    const sterility = verifyDealCardCouncilSterility([
      { where: 'promoted-references.json', text: JSON.stringify(refs) },
      { where: 'promoted-patterns.json', text: JSON.stringify(patterns) },
    ]);
    expect(sterility.passed).toBe(true);

    for (const ref of refs) {
      const entry = ref as unknown as {
        sterileSourceSummary: string;
        verifiedPublicFacts?: Record<string, string | number | boolean>;
      };
      const factContext = [
        ref.region,
        ref.use,
        ref.areaBand,
        ref.priceBand,
        entry.sterileSourceSummary,
        formatVerifiedPublicFactsContext(entry.verifiedPublicFacts),
      ].join(' ');
      const sc = evaluateDealCardWithRubric({
        headline: ref.goldHeadline,
        points: ref.goldTop3Points.map((p) => p.text),
        posture: ref.posture,
        region: ref.region,
        use: ref.use,
        factContext,
      });
      expect(sc.hardGatePassed, `${ref.refId} failed Hard-Gate: ${sc.hardGateViolations.join(',')}`).toBe(true);
    }

    // 동적 Few-Shot 주입 및 지역 오염 방지 검증
    const neighborFiltered = selectMatchedDealCardGoldenReferences({
      posture: 'value_add',
      priceTier: '50_100_eok',
      regionToExclude: '마포구 서교동',
      limit: 3,
    });
    expect(neighborFiltered.length).toBe(3);
    expect(neighborFiltered.every((r) => !r.region.includes('서교동'))).toBe(true);

    const built = buildDealCardCopyPrompt({
      mode: 'both',
      postureTitle: '사옥형',
      region: '서초구 방배동',
      use: '업무시설',
      priceBand: '200억대',
      isInitialGeneration: true,
      facts: {
        memoSummary: '방배역 도보 5분 사옥용 빌딩, 잔금 시 전 층 명도 예정, 자주식 주차 12대',
      },
    });
    expect(built.systemPrompt.length).toBeLessThan(4800);
    expect(built.userPrompt).toContain('[R] 동종 포스처·가격대 검증 모범 딜카드 2선');
    expect(built.factContext).not.toContain('모범사례1');

    // 하이브리드 2단 비보상 결합 점수 검증
    expect(computeHybridDealCardScore100({ hardGatePassed: false, barsScore100: 95, pairwiseWinRate: 1 })).toBe(0);
    expect(computeHybridDealCardScore100({ hardGatePassed: true, barsScore100: 90, pairwiseWinRate: 1, alpha: 0.7 })).toBe(93);
  });
});
