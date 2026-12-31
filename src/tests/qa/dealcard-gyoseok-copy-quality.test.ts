import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import { deriveDealCardHeadlineCandidates } from '@/lib/deal-card/copy-limits';
import { dealCardAiCopyRequestSchema } from '@/lib/deal-card/ai-copy-schema';
import {
  buildDealCardCopyPrompt,
  isDisqualifiedDealCardStrength,
} from '@/ai/prompts/broker-deal-card';
import {
  finalizeDealCardCopyLine,
  selectNonRedundantDealCardPoints,
} from '@/lib/deal-card/ai-copy-finalize';
import { runHybridMemoGenerationWithMeta } from '@/app/(broker)/broker/w/dealcards/_components/dealcards-types';
import type { Card4Data } from '@/lib/deal-card/card4-schema';

const BOJEONG_FULL_MEMO = `용인시 기흥구 보정동 1323-2
대지 440㎡
연면적 1,230.5㎡
B1 ~ 5F 근생 빌딩
매매가 28억원(건물분 부가세 별도)
보증금 약 3억, 월세 약 850만원(부가세 별도)
만실시 기대수익률 6% 이상 가능
주거지 인접 근린생활시설 수요 양호
플렛폼시티 신도시급 도시개발사업 수혜 지역
자금난으로 인해 저가 매입 기회`;

const MAGOK_FULL_MEMO = `마곡 R&D단지 빌딩 매각
마곡동 781-10
매각가 200억
대지면적 281평
연면적 1440평
B2~7F
자주식 주차 24대
도보권 지하철 2개(양천향교역, 발산역)
반듯한 건물모양, 양호한 관리상태
전체 명도 예정
신규 사옥 및 연구용 건물로 적합
연구시설 40%이상 의무 사용`;

const EMPTY_CARD4: Card4Data = {
  headline: '',
  posture: 'income',
  region: '',
  use: '',
  priceBand: '',
  points: ['', '', ''],
  pointTones: ['amber', 'sky', 'mint'],
  provenance: { points: ['ai', 'ai', 'ai'] },
  card4_version: 1,
};

describe('DealCard Seo Gyoseok Copy Quality & 7 Root-Cause Regression Suite', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // RC-3: Conditional "만실시" & approximate monthly rent "월세 약 850만원" & new selling-point facts
  it('RC-3: parses approximate summary rent, avoids false "만실" occupancy, scrubs seller distress, and extracts catalyst/demand hints', () => {
    const rentSum = sumMemoMonthlyRentManwon('보증금 약 3억, 월세 약 850만원(부가세 별도)');
    expect(rentSum.totalMonthlyRentManwon).toBe(850);

    const facts = extractMemoStructuredFacts(BOJEONG_FULL_MEMO);
    expect(facts.yieldPct).toBeUndefined();
    expect(facts.occupancyStatus).toBeUndefined();
    expect(facts.totalMonthlyRentManwon).toBe(850);
    expect(facts.conditionalYieldHint).toContain('만실 시 기대수익률');
    expect(facts.developmentCatalyst).toContain('플랫폼시티');
    expect(facts.catchmentDemandHint).toContain('주거지 인접');
    expect(facts.priceCompetitiveness).toBeTruthy();
    expect(facts.priceCompetitiveness).not.toMatch(/자금난|급처분/);

    const magokFacts = extractMemoStructuredFacts(MAGOK_FULL_MEMO);
    expect(magokFacts.multiStationHint).toContain('양천향교·발산역');
    expect(magokFacts.buildingConditionHint).toBeTruthy();
    expect(magokFacts.usageSuitabilityHint).toBeTruthy();
  });

  // RC-3: Conditional yield blocked from headline candidates
  it('RC-3: deriveDealCardHeadlineCandidates never promotes conditional "만실시 기대수익률 6%" to a bare headline', () => {
    const cands = deriveDealCardHeadlineCandidates({
      posture: 'income',
      region: '기흥구 보정동',
      use: '근린생활시설',
      points: ['주거지 인접 근생 수요 양호', '플랫폼시티 도시개발 수혜'],
      memo: BOJEONG_FULL_MEMO,
    });
    expect(cands.some((c) => /연\s*6%/.test(c))).toBe(false);
  });

  // RC-2: Fallback parser blocks bare floor+use & sale headers and promotes real selling points
  it('RC-2: parseMemoIntoCard4 ranks real selling points above raw spec/header lines for Bojeong & Magok', () => {
    const bojeong = parseMemoIntoCard4(BOJEONG_FULL_MEMO);
    const bJoin = bojeong.points.join(' | ');
    expect(bJoin).not.toMatch(/B1\s*~\s*5F\s*근생\s*빌딩/);
    expect(bJoin).not.toMatch(/5억\s*미만/);
    expect(bJoin).not.toMatch(/자금난|급처분/);
    expect(bJoin).not.toMatch(/현\s*보증금\s*약\s*3억/);
    expect(bJoin).toMatch(/플랫폼시티|주거지\s*인접|합리적\s*매입|기대수익률/);

    const magok = parseMemoIntoCard4(MAGOK_FULL_MEMO);
    const mJoin = magok.points.join(' | ');
    expect(mJoin).not.toMatch(/마곡\s*R&D단지\s*빌딩\s*매각/);
    expect(mJoin).not.toMatch(/^마곡동\s*인근$/);
    expect(mJoin).toMatch(/주차|양천향교|발산역|전층\s*단독|사옥|명도/);

    expect(isDisqualifiedDealCardStrength('B1 ~ 5F 근생 빌딩', BOJEONG_FULL_MEMO)).toBe(true);
    expect(isDisqualifiedDealCardStrength('마곡 R&D단지 빌딩 매각', MAGOK_FULL_MEMO)).toBe(true);
    expect(isDisqualifiedDealCardStrength('지하 2층~지상 7층 전층 단독 사용', MAGOK_FULL_MEMO)).toBe(false);
  });

  // RC-4: 1,000-char memo summary & new schema fields pass Zod validation
  it('RC-4: dealCardAiCopyRequestSchema accepts 1,000-char memoSummary and new structured selling-point fields', () => {
    const parsed = dealCardAiCopyRequestSchema.safeParse({
      mode: 'both',
      posture: 'income',
      region: '기흥구 보정동',
      isInitialGeneration: true,
      facts: {
        memoSummary: '가'.repeat(1050),
        estimatedDepositManwon: 30000,
        depositSummaryLabel: '현 보증금 약 3억 원(확인 중)',
        estimatedMonthlyMgmtFeeManwon: 120,
        conditionalYieldHint: '만실 시 기대수익률 연 6%대(조건부)',
        multiStationHint: '양천향교·발산역 더블역세권',
        developmentCatalyst: '플랫폼시티 도시개발 수혜 권역',
        priceCompetitiveness: '시세 대비 합리적 매입 단가·기회',
        buildingConditionHint: '건물 내·외관 관리 상태 양호',
        usageSuitabilityHint: '기업 전층 단독 사옥 활용 적합',
        catchmentDemandHint: '주거지 인접 탄탄한 근생 수요',
      },
    });
    expect(parsed.success).toBe(true);
  });

  // RC-5 & RC-6: Slim prompt, non-anchoring on initial generation, typo fix, verified public facts
  it('RC-5/RC-6: prompt omits parser draft on initial generation, fixes headline limit typo, and grounds verifiedPublicFacts', () => {
    const prompt = buildDealCardCopyPrompt({
      mode: 'both',
      postureTitle: '임대수익형',
      region: '기흥구 보정동',
      use: '근린생활시설',
      currentHeadline: '보정동 연 6% 근생',
      currentPoints: ['B1 ~ 5F 근생 빌딩'],
      isInitialGeneration: true,
      avoidHeadlines: ['이전 제목 예시'],
      facts: extractMemoStructuredFacts(BOJEONG_FULL_MEMO) as unknown as Record<string, string | number | boolean | undefined>,
      verifiedPublicFacts: {
        subwayWalkMinutes: 7,
        roadContact: '중로 코너 입지',
      },
    });

    expect(prompt.systemPrompt.length).toBeLessThan(4800);
    expect(prompt.userPrompt).not.toContain('중개사 현재 제목');
    expect(prompt.userPrompt).not.toContain('보정동 연 6% 근생');
    expect(prompt.userPrompt).toContain('새 24자 제목');
    expect(prompt.userPrompt).toContain('공적장부·실측 POI 검증 보강');
    expect(prompt.userPrompt).toContain('역 도보(분)=7');

    // Grounded against full factContext -> kept
    const kept = finalizeDealCardCopyLine('역 도보 7분·중로 코너 입지', {
      isHeadline: false,
      region: '기흥구 보정동',
      use: '근린생활시설',
      factContext: prompt.factContext,
      posture: 'income',
    });
    expect(kept.strippedNumbers).toEqual([]);
    expect(kept.line).toContain('7분');

    // Without verifiedPublicFacts -> still strictly isolated (D2 honesty)
    const memoOnlyPrompt = buildDealCardCopyPrompt({
      mode: 'both',
      postureTitle: '임대수익형',
      region: '기흥구 보정동',
      use: '근린생활시설',
      isInitialGeneration: true,
      facts: extractMemoStructuredFacts(BOJEONG_FULL_MEMO) as unknown as Record<string, string | number | boolean | undefined>,
    });
    const stripped = finalizeDealCardCopyLine('역 도보 7분·중로 코너 입지', {
      isHeadline: false,
      region: '기흥구 보정동',
      use: '근린생활시설',
      factContext: memoOnlyPrompt.factContext,
      posture: 'income',
    });
    expect(stripped.strippedNumbers.length).toBeGreaterThan(0);
  });

  // RC-7: selectNonRedundantDealCardPoints preserves LLM preferredRec ordering
  it('RC-7: selectNonRedundantDealCardPoints preserves LLM preferredRec ordering in Pass 1', () => {
    const pool = [
      { text: '플랫폼시티 도시개발 수혜 권역', axis: 'value' as const, preferredRec: true },
      { text: '주거지 인접 근생 수요 양호', axis: 'location' as const, preferredRec: true },
      { text: '시세 대비 합리적 매입 단가', axis: 'yield' as const, preferredRec: true },
      { text: '자주식 주차 8대 확보', axis: 'building' as const, preferredRec: false },
    ];
    const { recommendedList } = selectNonRedundantDealCardPoints(pool, '보정동 도시개발 수혜 근생');
    expect(recommendedList.map((r) => r.text)).toEqual([
      '플랫폼시티 도시개발 수혜 권역',
      '주거지 인접 근생 수요 양호',
      '시세 대비 합리적 매입 단가',
    ]);
  });

  // RC-1: runHybridMemoGenerationWithMeta sends isInitialGeneration=true, applies pointProvenance, and reports fallback honestly
  it('RC-1: runHybridMemoGenerationWithMeta sends isInitialGeneration=true, applies pointProvenance, and reports fallback source', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          source: 'llm',
          result: {
            headline: '보정동 도시개발 수혜 근생빌딩',
            points: ['플랫폼시티 도시개발 수혜 권역', '역 도보 7분 중로 코너', '주거지 인접 근생 수요 양호'],
            pointProvenance: ['ai', 'public', 'ai'],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const resOk = await runHybridMemoGenerationWithMeta(BOJEONG_FULL_MEMO, EMPTY_CARD4);
    expect(resOk.source).toBe('llm');
    expect(resOk.card4.provenance?.points).toEqual(['ai', 'public', 'ai']);
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body ?? '{}'));
    expect(sentBody.isInitialGeneration).toBe(true);
    expect(sentBody.currentHeadline).toBe('');
    expect(sentBody.currentPoints).toEqual([]);

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const resAbort = await runHybridMemoGenerationWithMeta(BOJEONG_FULL_MEMO, EMPTY_CARD4);
    expect(resAbort.source).toBe('fallback');
    expect(resAbort.fallbackReason).toBe('timeout');
  });
});
