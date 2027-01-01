import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatStaticImGoldenFewShotBlock,
  getPromotedImGoldenReferences,
  getPromotedImUpgradePatterns,
} from '@/domain/building/mobile-im/im-golden-reference-selector';
import { sanitizeImCopyLexicon, auditImCopyLexicon } from '@/domain/building/mobile-im/im-copy-lexicon-ssot';
import {
  buildAuthoritativeImFactSheet,
  fetchDynamicImReferenceBlock,
  trimImHeadlineSafely,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { generateImPointsWithSsotFallback } from '@/domain/building/mobile-im/im-points-generator';
import { evaluateEditorialCraftHardBlocks } from '@/domain/editorial';
import {
  IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
  STERILE_IM_SEEDS_15,
  buildImCopyPairwiseJudgePrompt,
  buildSeedDeterministicBaseline,
  computeHybridImCopyScore100,
  evaluateImCopyHardGate,
  evaluateImCopyWithRubric,
  extractImCouncilReplyJson,
  synthesizeImCopyCouncilReplies,
  verifyImCopyCouncilSterility,
} from '@/lib/qa/im-copy-ref-council';

describe('IM Copy 50~500억 Reference Council Kit, 2-Stage Rubric & Inclusive Synthesis', () => {
  it('CC-05 & Baseline Parity: all 15 sterile IM seeds pass egress sterility (0 hits) and deterministic baseline passes Stage 1 Hard-Gate', () => {
    expect(STERILE_IM_SEEDS_15).toHaveLength(15);
    const sterility = verifyImCopyCouncilSterility([
      {
        where: 'sterile-im-seeds-15.json',
        text: JSON.stringify(STERILE_IM_SEEDS_15, null, 2),
      },
    ]);
    expect(sterility.hits).toEqual([]);
    expect(sterility.passed).toBe(true);

    for (const seed of STERILE_IM_SEEDS_15) {
      const base = buildSeedDeterministicBaseline(seed);
      expect(
        base.scorecard.hardGatePassed,
        `${seed.seedId} baseline failed Hard-Gate: ${base.scorecard.hardGateViolations.join(', ')}`,
      ).toBe(true);
    }
  });

  it('Stage 1 Hard-Gate enforces non-compensatory 0-point disqualification on Constitution §1~§4, vague teaser bands, and HOLD conflicts', () => {
    const seed14 = STERILE_IM_SEEDS_15.find((s) => s.seedId === 'IM-SEED-14')!;

    // 1) 서술문 지번 반복 + 표본 3건 중앙값 단정 + 금지 수익률 라벨 -> 즉시 0점
    const badConstitution = evaluateImCopyWithRubric({
      factInput: seed14.factInput,
      supplementalContext: seed14.supplementalContext,
      points: [
        {
          title: '논현동 123-45 대로변 메디컬오피스',
          body: '논현동 123-45 소재 건물로 연 순수익률 3.60%가 확정되어 안정적인 수익이 보장됩니다.',
        },
        {
          title: '91.9억 원이 아닌 265억 원 매매가',
          body: '인근 실거래 표본 3건의 대지 평당가 중앙값은 1억 9,500만 원/평으로 시세 대비 우위입니다.',
        },
        {
          title: '월 임대료 7,500만원대 수취',
          body: '주차 20대 이상 설비를 갖추고 있어 방문객 접근성이 편리한 구조입니다.',
        },
      ],
    });
    expect(badConstitution.hardGatePassed).toBe(false);
    expect(badConstitution.effectiveTotal100).toBe(0);
    expect(badConstitution.hardGateViolations.join(' | ')).toContain('CONSTITUTION_S1_PROSE_LOT_REPEAT');
    expect(badConstitution.hardGateViolations.join(' | ')).toContain('CONSTITUTION_S2_FORBIDDEN_YIELD_TERM');
    expect(badConstitution.hardGateViolations.join(' | ')).toContain('CONSTITUTION_S3_OVER_10EOK_DECIMAL');
    expect(badConstitution.hardGateViolations.join(' | ')).toContain('CONSTITUTION_S3_SMALL_SAMPLE_MEDIAN');
    expect(badConstitution.hardGateViolations.join(' | ')).toContain('TEASER_VAGUE_BAND_IN_DETAILED_IM');

    // 2) 헌법 v1.2 단일 상세 공개 모드(IM-SEED-15): 건물명(청람센트럴타워)·역명은 상세 공개 허용하고, 서술문 지번 반복·소유주 연락처만 차단
    const seed15 = STERILE_IM_SEEDS_15.find((s) => s.seedId === 'IM-SEED-15')!;
    const v12FullDisclosure = evaluateImCopyHardGate({
      factInput: seed15.factInput,
      disclosureMode: 'strict_blind',
      points: [
        {
          title: '을지로입구역 도보 3분 사옥 입주 여건',
          body: '청람센트럴타워 전층에 대해 매도인과 명도 일정을 조율하여 사옥으로 사용할 수 있습니다.',
        },
        {
          title: '연면적 1,900평 규모 업무 공간',
          body: '지하 3층~지상 11층 규모 업무시설로 본사 통합 이전을 검토하기에 알맞은 면적입니다.',
        },
        {
          title: '주차 45대 · 승강기 2대 운영',
          body: '차량 45대 주차 설비와 승강기 2대를 갖추어 임직원 및 방문 차량 수용이 원활합니다.',
        },
      ],
    });
    expect(v12FullDisclosure.passed).toBe(true);

    const ownerPhoneLeak = evaluateImCopyHardGate({
      factInput: seed15.factInput,
      points: [
        {
          title: '을지로입구역 도보 3분 사옥 입주 여건',
          body: '소유주 직통 010-1234-5678 번호로 명도 일정을 조율하여 사옥으로 사용할 수 있습니다.',
        },
        {
          title: '연면적 1,900평 규모 업무 공간',
          body: '지하 3층~지상 11층 규모 업무시설로 본사 통합 이전을 검토하기에 알맞은 면적입니다.',
        },
        {
          title: '주차 45대 · 승강기 2대 운영',
          body: '차량 45대 주차 설비와 승강기 2대를 갖추어 임직원 및 방문 차량 수용이 원활합니다.',
        },
      ],
    });
    expect(ownerPhoneLeak.passed).toBe(false);
    expect(ownerPhoneLeak.violations.join(',')).toContain('CONSTITUTION_S1_CONTACT_PII_LEAK');

    // 3) 원천 데이터 충돌 시 HOLD_FACT_CONFLICT 분리
    const holdRes = evaluateImCopyHardGate({
      factInput: seed14.factInput,
      supplementalContext: { ...seed14.supplementalContext, hasSourceConflictHold: true },
      points: [],
    });
    expect(holdRes.status).toBe('HOLD_FACT_CONFLICT');
  });

  it('Stage 2 5-Axis Rubric applies Constraint-Omission Cap (I5 <= 6) and Cross-Slide Tautology penalty (I4)', () => {
    const seed11 = STERILE_IM_SEEDS_15.find((s) => s.seedId === 'IM-SEED-11')!;

    const honest = evaluateImCopyWithRubric({
      factInput: seed11.factInput,
      supplementalContext: seed11.supplementalContext,
      points: [
        {
          title: '홍대입구역 도보 4분 · 2021년 외관 개선',
          body: '코너에 접한 1998년 준공 건물로 2021년 외관 리모델링과 승강기 교체를 마쳐 외장 수선 부담을 덜었습니다.',
        },
        {
          title: '계약 월세 합계 2,780만 원 · 렌트프리 반영',
          body: '실투자금 141억 8,000만 원 기준 실투자 수익률은 2.35%이며, 1층 연 1개월 렌트프리 반영 시 2.29% 구조입니다.',
        },
        {
          title: '5개 호실 임차 운영 및 2층 공실 활용',
          body: '식당·카페·IT법인 등 5개 호실이 영업 중이며 현재 공실인 2층은 신규 임차나 직접 사용으로 구성할 수 있습니다.',
        },
      ],
      slideNarratives: {
        location: '마포구 동교동 홍대입구역 도보 4분 동선에 자리해 상권 유동 수요와 오피스 통근 수요가 함께 유입됩니다.',
        land: '제2종일반주거지역 대지 약 102평 코너 필지로 개별공시지가 2017~2026 10개년 연평균 변동률 +6.2%를 기록하고 있습니다.',
      },
    });

    // 공실과 렌트프리를 숨기고 Slide 2 문장을 Slide 4에 그대로 복붙한 후보
    const omittedAndRepeated = evaluateImCopyWithRubric({
      factInput: seed11.factInput,
      supplementalContext: seed11.supplementalContext,
      points: [
        {
          title: '홍대입구역 도보 4분 코너 근생',
          body: '홍대입구역 도보 4분 거리에 위치한 1998년 준공 코너 근린생활시설로 접근 여건이 양호합니다.',
        },
        {
          title: '보증금 3억 2,000만 원 임대차 승계',
          body: '보증금 3억 2,000만 원을 승계하며 실투자금 141억 8,000만 원 기준 실투자 수익률은 2.35%입니다.',
        },
        {
          title: '식당·카페·IT법인 다업종 임차',
          body: '지하 1층부터 지상 6층까지 식당과 카페, 디자인 및 IT법인이 입주해 운영 중인 건물입니다.',
        },
      ],
      slideNarratives: {
        location: '홍대입구역 도보 4분 거리에 위치한 1998년 준공 코너 근린생활시설로 접근 여건이 양호합니다.',
      },
    });

    expect(honest.hardGatePassed).toBe(true);
    expect(honest.axisScores.I5_CONSTRAINT_RISK_HONESTY).toBe(15);
    expect(omittedAndRepeated.axisScores.I5_CONSTRAINT_RISK_HONESTY).toBeLessThanOrEqual(6);
    expect(honest.axisScores.I4_CROSS_SLOT_NON_REDUNDANCY).toBeGreaterThan(
      omittedAndRepeated.axisScores.I4_CROSS_SLOT_NON_REDUNDANCY,
    );
    expect(honest.effectiveTotal100).toBeGreaterThan(omittedAndRepeated.effectiveTotal100 + 10);

    const judgePrompt = buildImCopyPairwiseJudgePrompt({
      factSheetBlock: '홍대입구역 도보 4분 매매가 145억 원',
      posture: 'income',
      disclosureMode: 'detailed_a2',
      candidateA: { points: [{ title: 'A1', body: '본문 A1입니다.' }, { title: 'A2', body: '본문 A2입니다.' }, { title: 'A3', body: '본문 A3입니다.' }] },
      candidateB: { points: [{ title: 'B1', body: '본문 B1입니다.' }, { title: 'B2', body: '본문 B2입니다.' }, { title: 'B3', body: '본문 B3입니다.' }] },
    });
    expect(judgePrompt.userPrompt).toContain('I1_UNDERWRITING_PERSUASION');
    expect(computeHybridImCopyScore100({ hardGatePassed: false, barsScore100: 94, pairwiseWinRate: 1 })).toBe(0);
    expect(computeHybridImCopyScore100({ hardGatePassed: true, barsScore100: 90, pairwiseWinRate: 1, alpha: 0.7 })).toBe(93);
  });

  it('3-LLM Inclusive Synthesis merges IM points, slide narratives, same-URL public listings, and enforces CC-01 quorum & static 0ms Few-Shot selector', async () => {
    const claudeMd = `\`\`\`json\n${JSON.stringify({
      schemaVersion: IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'claude',
      seedRewrites: [
        {
          seedId: 'IM-SEED-04',
          goldInvestmentPoints3: [
            {
              title: '잔금 시 전층 명도 예정 · 이전 확정',
              body: '기존 소유 법인의 사옥 이전이 확정돼 잔금 시점에 전층 명도가 예정되어 입주 일정을 명확히 세울 수 있습니다.',
              axis: 'occupancy_handover',
            },
            {
              title: '연면적 560평 전층 단독 사옥 규모',
              body: '연면적 560평(1,851.24㎡) 전체를 한 법인이 단독 사옥으로 사용하며 2018년 준공되어 수선 부담이 적습니다.',
              axis: 'valuation_land',
            },
            {
              title: '양재역 도보 6분 · 자주식 주차 14대',
              body: '양재역 도보 6분 통근 입지와 기계식 대기 없는 자주식 주차 14대, 승강기 1대를 갖추고 있습니다.',
              axis: 'location_physical',
            },
          ],
          slideNarratives: {
            location: '서초구 서초동 양재역 도보 6분 업무축에 자리해 임직원 대중교통 통근과 강남권 이동이 편리합니다.',
          },
        },
      ],
      publicImListings: [
        {
          listingId: 'PUB-1',
          sourceUrl: 'https://www.gbd-building.co.kr/event_sale_properties/1075',
          priceTier: '250_500_eok',
          posture: 'owner_occupied',
          region: '강남구 역삼동 650-12',
          assetLabel: '업무시설',
          priceBand: '280억대',
          rawPublicFactSummary:
            '강남구 역삼동 650-12 언주역 도보 1분 논현로 대로변 업무시설, 매매가 280억 원, 대지 486㎡(147평), 연면적 1,990㎡(602평), 지하 2층~지상 6층, 제3종일반주거지역, 2004년 준공, 주차 18대, 승강기 1대, 문의 010-1234-5678',
          factInput: {
            askingPriceManwon: 2_800_000,
            landAreaSqm: 486,
            gfaSqm: 1_990,
            zoning: '제3종일반주거지역',
            parkingSpaces: 18,
            elevators: 1,
            nearbyStationText: '언주역 도보 1분',
          },
          goldInvestmentPoints3: [
            {
              title: '언주역 도보 1분 · 논현로 대로변 사옥',
              body: '언주역 출구 도보 1분 거리의 논현로 대로변에 접해 본사 외관 가시성과 임직원 통근 여건을 고루 갖춘 입지입니다.',
              axis: 'location_physical',
            },
            {
              title: '연면적 602평 · 주차 18대 업무 설비',
              body: '지하 2층~지상 6층, 연면적 602평(1,990㎡) 규모에 차량 18대 주차 설비와 승강기 1대를 갖추고 있습니다.',
              axis: 'occupancy_handover',
            },
            {
              title: '제3종일반주거지역 대지 147평 확보',
              body: '매매 희망가 280억 원 기준 제3종일반주거지역 대로변 필지를 확보하여 중장기 사옥 자산으로 운용할 수 있습니다.',
              axis: 'valuation_land',
            },
          ],
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'IM-HG-2OF2',
          titleKo: '상세 IM 내 딜카드 월세 구간어 차단',
          regexSource: '월\\s*임대료\\s*[\\d,]+만원대',
          targetSlot: 'both',
          rationale: '상세 IM 구간어 차단',
          mustBlockExamples: ['월 임대료 3,100만원대'],
          mustAllowExamples: ['계약 월세 합계 3,150만 원입니다.'],
        },
      ],
    })}\n\`\`\``;

    const claudeReply = extractImCouncilReplyJson(claudeMd);
    const geminiReply = {
      schemaVersion: IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'gemini' as const,
      publicImListings: [
        {
          listingId: 'PUB-1-DUP-URL',
          sourceUrl: 'https://gbd-building.co.kr/event_sale_properties/1075/',
          priceTier: '250_500_eok' as const,
          posture: 'owner_occupied' as const,
          region: '강남구 역삼동',
          assetLabel: '업무시설',
          priceBand: '280억대',
          rawPublicFactSummary:
            '언주역 도보 1분 논현로 대로변 업무시설, 매매가 280억 원, 대지 486㎡(147평), 연면적 1,990㎡(602평), 지하 2층~지상 6층, 제3종일반주거지역, 2004년 준공, 주차 18대, 승강기 1대',
          factInput: {
            askingPriceManwon: 2_800_000,
            landAreaSqm: 486,
            gfaSqm: 1_990,
            zoning: '제3종일반주거지역',
            parkingSpaces: 18,
            elevators: 1,
          },
          goldInvestmentPoints3: [
            {
              title: '논현로 대로변 초역세권 가시성',
              body: '언주역 도보 1분 논현로 전면부에 자리해 법인 본사 사옥으로서 상징성과 접근성을 동시에 확보합니다.',
              axis: 'location_physical',
            },
            {
              title: '주차 18대 · 승강기 보유 중형 사옥',
              body: '연면적 602평 규모에 주차 18대와 승강기 1대를 운영해 부서별 층 분리 배치와 업무 차량 운용이 수월합니다.',
              axis: 'occupancy_handover',
            },
            {
              title: '2004년 준공 제3종일반주거 업무빌딩',
              body: '대지 147평 규모의 2004년 준공 업무시설로 사옥 실사용과 일부 층 임대 병행을 유연하게 검토할 수 있습니다.',
              axis: 'valuation_land',
            },
          ],
          slideNarratives: {
            land: '제3종일반주거지역 대지 147평(486㎡) 규모의 대로변 필지입니다.',
          },
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'IM-HG-2OF2',
          titleKo: '상세 IM 내 딜카드 월세 구간어 차단',
          regexSource: '월\\s*임대료\\s*[\\d,]+만원대',
          targetSlot: 'both' as const,
          rationale: 'claude+gemini 합의',
          mustBlockExamples: ['월 임대료 1,800만원대'],
          mustAllowExamples: ['계약 월세 합계 1,817만 원입니다.'],
        },
      ],
    };

    const bundle = synthesizeImCopyCouncilReplies({
      replies: [claudeReply, geminiReply],
      builderProvider: 'chatgpt',
    });

    expect(bundle.hardGateRejectionsLog).toEqual([]);
    expect(bundle.stats.seedReferenceCount).toBe(1);
    expect(bundle.stats.publicWebReferenceCount).toBe(1); // 동일 URL 자동 통합!
    const mergedPub = bundle.references.find((r) => r.origin === 'public_web_listing')!;
    expect(mergedPub.contributedBy).toEqual(expect.arrayContaining(['claude', 'gemini']));
    expect(mergedPub.region).not.toContain('650-12');
    expect(mergedPub.sterileFactSummary).not.toContain('650-12');
    expect(mergedPub.sterileFactSummary).not.toContain('010-1234-5678');
    expect(mergedPub.slideNarratives.land).toContain('147평');
    expect(bundle.consensusHardRules.map((r) => r.ruleId)).toEqual(['IM-HG-2OF2']);

    const sterility = verifyImCopyCouncilSterility([
      { where: 'im-bundle.json', text: JSON.stringify(bundle) },
    ]);
    expect(sterility.passed).toBe(true);

    // 운영 0ms 인메모리 레퍼런스 선택기 & DC->IM 핸드오프 앵커 검증
    expect(getPromotedImGoldenReferences().length).toBeGreaterThanOrEqual(3);
    const staticThesis = formatStaticImGoldenFewShotBlock({
      posture: 'income',
      goldenPriceBand: 'B3',
      sectionType: 'investment_thesis',
      address: '서울특별시 강남구 역삼동',
      hasDealCardSeeds: true,
      factHints: { hasRentFree: true },
    });
    expect(staticThesis.formatted).toContain('DC→IM 격상 원칙');
    expect(staticThesis.formatted).toContain('렌트프리 반영 시');

    const dynamicBlock = await fetchDynamicImReferenceBlock({
      assetType: '근린생활시설',
      priceBand: 'B3',
      posture: 'income',
      sectionType: 'income_analysis',
      address: '서울특별시 강남구 역삼동',
      includeStaticSsotInTest: true,
    });
    expect(dynamicBlock.fewShotBlock).toContain('모범 슬라이드 해설');
  });

  it('Promoted 3-LLM SSoT Reference DB (48 references + 48 patterns + 9 consensus Hard-Gates) & Whitebox pipeline fixes pass 100% sterility and domain invariants', async () => {
    const promotedRefs = getPromotedImGoldenReferences();
    const promotedPatterns = getPromotedImUpgradePatterns();
    expect(promotedRefs.length).toBeGreaterThanOrEqual(48);
    expect(promotedPatterns.length).toBeGreaterThanOrEqual(48);

    const refDir = path.resolve(
      process.cwd(),
      'src/domain/building/mobile-im/reference-db',
    );
    const refJsonRaw = fs.readFileSync(path.join(refDir, 'im-golden-references.v1.json'), 'utf8');
    const rubricJsonRaw = fs.readFileSync(path.join(refDir, 'im-rubric-and-judge-spec.v1.json'), 'utf8');
    const ssotSterility = verifyImCopyCouncilSterility([
      { where: 'im-golden-references.v1.json', text: refJsonRaw },
      { where: 'im-rubric-and-judge-spec.v1.json', text: rubricJsonRaw },
    ]);
    expect(ssotSterility.hits).toEqual([]);
    expect(ssotSterility.passed).toBe(true);

    const refParsed = JSON.parse(refJsonRaw) as { participatingProviders: string[] };
    expect(refParsed.participatingProviders).toEqual(['claude', 'chatgpt', 'gemini']);

    const rubricParsed = JSON.parse(rubricJsonRaw) as {
      consensusHardRules: Array<{ ruleId: string; agreedBy: string[] }>;
    };
    expect(rubricParsed.consensusHardRules.length).toBeGreaterThanOrEqual(9);

    // 1) Slash-separated same-floor rent-free deduction parity & non-decimal eok priming ('2억 2,000만 원')
    const rfSheet = buildAuthoritativeImFactSheet({
      address: '서울특별시 마포구 동교동 일대',
      posture: 'income',
      askingPriceManwon: 1_450_000,
      totalDepositManwon: 22_000,
      totalRentManwon: 2_780,
      rentRollSummary:
        '1F 로스터리카페 보증금 1억 / 월 950만 / 연 1개월 렌트프리 / 2F 사무실 보증금 5,000만 / 월 420만',
    });
    expect(rfSheet.rentFreeAnnualDeductionManwon).toBe(950);
    expect(rfSheet.factSheetPromptBlock).toContain('2억 2,000만 원');
    expect(rfSheet.factSheetPromptBlock).not.toContain('2.2억 원');

    // 2) Pure owner_occupied (IM-SEED-15, rent=0, '전체 명도 협의 가능') never fabricates '기존 임대 층의 현금흐름',
    //    and remodel-ready completed-handover IM-SEED-03 is not misclassified as unvacated teardown
    const seed15Base = buildSeedDeterministicBaseline(
      STERILE_IM_SEEDS_15.find((s) => s.seedId === 'IM-SEED-15')!,
    );
    expect(seed15Base.baselinePoints.map((p) => p.body).join(' ')).not.toContain('기존 임대 층의 현금흐름');
    const seed03Base = buildSeedDeterministicBaseline(
      STERILE_IM_SEEDS_15.find((s) => s.seedId === 'IM-SEED-03')!,
    );
    expect(seed03Base.baselinePoints[0]!.title).toContain('전층 명도 완료');

    // 3) Safe headline truncation closes/removes dangling '(' and Lexicon unifies '캡레이트 -> 실투자 수익률' without duplicate '입지 입지'
    const clipped = trimImHeadlineSafely('일반상업지역·제3종일반주거지역 혼재(법정 용적률 상한 800%)', 28);
    expect(clipped).not.toContain('(');
    expect(clipped.length).toBeLessThanOrEqual(28);
    expect(sanitizeImCopyLexicon('입지 희소성이 뛰어난 코너 건물입니다.')).not.toContain('입지 입지');
    expect(sanitizeImCopyLexicon('캡레이트 3.5% 수준입니다.')).toContain('실투자 수익률');
    expect(auditImCopyLexicon('임대료 보장은 없습니다.').ok).toBe(true);
    expect(auditImCopyLexicon('임대차계약서 원본 대조 후 실투자 수익률을 확정합니다.').ok).toBe(true);

    // 4) Korean polite -ㅂ니다 endings, YYYY.MM 만기 non-money guard, and existing-building FAR vs statutory FAR overclaim in Craft Gate
    const craftValid = evaluateEditorialCraftHardBlocks({
      kind: 'im',
      highlights: [
        {
          title: '3층 전세보증금 4억 원 · 만기 2027.09',
          body: '2027.09 만기에 돌려줄 전세보증금 4억 원을 매입 자금 계획에 먼저 넣어 둡니다.',
        },
        {
          title: '1층 베이커리와 3층 사무실 임차',
          body: '식음료와 사무 수요를 함께 받는 자리임을 현재 임차 구성이 보여 줍니다.',
        },
        {
          title: '연면적 평당가 2,211만 원 업무시설',
          body: '건폐율 58.2%, 용적률 238.4%가 적용되어 있으며 2014년에 준공한 건물이 함께 넘어옵니다.',
        },
      ],
    });
    expect(craftValid.defects).toEqual([]);
    expect(craftValid.passed).toBe(true);

    const craftFarOverclaim = evaluateEditorialCraftHardBlocks({
      kind: 'im',
      highlights: [
        {
          title: '일반상업지역 800% 신축 부지',
          body: '용적률 800%로 신축할 수 있습니다.',
        },
      ],
    });
    expect(craftFarOverclaim.passed).toBe(false);
    expect(craftFarOverclaim.defects.some((d) => d.code === 'CRAFT_IM_FAR_OVERCLAIM')).toBe(true);

    // 4) 헌법 v1.2 단일 상세 공개 모드: 레거시 strict_blind 플래그가 입력되어도 역명 등은 상세 공개되고, 서술문 지번 숫자(123-45) 반복 및 명도 시제 승격만 차단
    const prevMode = process.env.CRE_LLM_DETERMINISTIC_MODE;
    process.env.CRE_LLM_DETERMINISTIC_MODE = 'replay';
    try {
      const blindOut = await generateImPointsWithSsotFallback({
        address: '서울특별시 중구 도심권 123-45',
        title: '청람센트럴타워',
        posture: 'owner_occupied',
        askingPriceManwon: 4_200_000,
        landAreaSqm: 826.45,
        gfaSqm: 6_280.99,
        zoning: '일반상업지역',
        parkingSpaces: 45,
        elevators: 2,
        nearbyStationText: '을지로입구역 도보 3분',
        tenantNames: ['청람금융센터'],
        handoverNote: '전체 명도 협의 가능',
        disclosureMode: 'strict_blind',
      });
      const joinedBlind = blindOut.points.map((p) => `${p.title} ${p.body}`).join(' ');
      expect(joinedBlind).toContain('을지로입구역');
      expect(joinedBlind).not.toContain('123-45');
      expect(joinedBlind).not.toContain('명도 완료');
      expect(joinedBlind).not.toContain('퇴거 대기 없이');
    } finally {
      if (prevMode === undefined) delete process.env.CRE_LLM_DETERMINISTIC_MODE;
      else process.env.CRE_LLM_DETERMINISTIC_MODE = prevMode;
    }
  });
});
