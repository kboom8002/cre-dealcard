import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatMarketBriefingBulletLine } from '@/domain/magazine/issue-clustering';
import { inferPreferredRegionsFromOfficeAddress } from '@/domain/magazine/broker-preferences';
import { materializeDraftFromLlmOutput } from '@/domain/magazine/v11/whole-edition-writer';
import { mergeExistingCompanionCard4 } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import { coerceAxiosHighlightArray } from '@/lib/im-lite/axios-highlights-normalizer';
import {
  computeNonCompensatoryOverall5,
  validateL9AgentReport,
} from '@/lib/qa/l9-orthogonal-browser-uat';

const ROOT = process.cwd();

describe('L9(3^4) Full 9-Persona Consensus Remediation Contracts', () => {
  it('Wave 2: preserves decimal percentages (21.53%p) and avoids mid-sentence cutoff on polite briefings', () => {
    const line1 = formatMarketBriefingBulletLine(
      '21.53%p 공실률 격차가 청담·압구정 상권 사이에서 확인되었습니다.',
    );
    expect(line1).toContain('21.53%p');
    expect(line1).not.toMatch(/^•\s*53%p/);

    const longPolite =
      '국고채 금리 반등에 따라 중소형 빌딩 매입 시 연 4.55%와 대출 한도 비율을 함께 점검해야 합니다.';
    const line2 = formatMarketBriefingBulletLine(longPolite);
    expect(line2).toContain('대출 한도 비율을 함께 점검해야 합니다.');
    expect(line2).not.toMatch(/대출 한도 비율$/);
  });

  it('Wave 2: infers preferred region presets from broker office address', () => {
    expect(inferPreferredRegionsFromOfficeAddress('서울특별시 영등포구 여의대로 100')?.[0]).toMatch(
      /영등포|여의도/,
    );
    expect(inferPreferredRegionsFromOfficeAddress('서울 마포구 양화로 45')?.[0]).toMatch(
      /마포|홍대/,
    );
    expect(inferPreferredRegionsFromOfficeAddress('서울 성동구 성수동2가 277')?.[0]).toMatch(
      /성수|성동/,
    );
    expect(inferPreferredRegionsFromOfficeAddress('서울 강남구 테헤란로 152')?.[0]).toMatch(
      /강남/,
    );
    expect(inferPreferredRegionsFromOfficeAddress('')).toBeNull();
  });

  it('Wave 2: corrects misclassified culture_lifestyle channel for R-ONE vacancy cards', () => {
    const draft = materializeDraftFromLlmOutput(
      {
        factTable: [],
        cover: {
          title: '청담 상권 공실률 점검',
          titleChunks: ['청담 상권', '공실률 점검'],
          lead: '상가 공실률 지표 점검',
        },
        briefing: ['청담과 압구정 상가 공실률 격차를 확인했습니다.'],
        teaser: {
          title: '주간 상권 요약',
          bullets: ['공실률 격차 21.53%p 확인'],
        },
        cards: [
          {
            id: 'card-rone-1',
            eventId: 'evt-1',
            leadFactId: 'fact-rone-1',
            factIds: ['fact-rone-1'],
            channel: 'culture_lifestyle',
            memoTone: 'neutral',
            headline: '강남·청담 중대형 상가 공실률 비교',
            headlineChunks: ['강남·청담', '공실률 비교'],
            kpiItems: [{ text: '공실률 격차 21.53%p', factIds: ['fact-rone-1'] }],
            zoneA: '한국부동산원 중대형 상가 공실률 기준',
            zoneB: '현장 임대차 조건을 함께 확인하세요.',
            pointLabel: '매수 포인트',
          },
        ],
      } as any,
      {
        cadence: 'weekly',
        audience: 'buyer',
        region: '강남권',
        period: { label: '2026년 12월 4주차', startYmd: '2026-12-21', endYmd: '2026-12-27' },
        pack: {
          sources: [
            {
              id: 'src-1',
              publisher: '한국부동산원',
              publishedAt: '2026-12-20T00:00:00Z',
              locator: 'R-ONE',
              url: 'https://www.reb.or.kr',
              rights: 'public',
            },
          ],
          facts: [
            {
              id: 'fact-rone-1',
              asset: 'regional_anchor_rone',
              metric: '공실률',
              value: '21.53%p',
              sourceIds: ['src-1'],
            },
          ],
        } as any,
        charts: [],
      } as any,
    );
    expect(draft.cards[0]?.channel).toBe('commercial_trend');
  });

  it('Wave 1: mergeExistingCompanionCard4 preserves broker headline instead of replacing with 해당 건물', () => {
    const merged = mergeExistingCompanionCard4({
      existingWs: {
        draftPayload: {
          card4: {
            region: '강남구 역삼동',
            use: '근린생활시설',
            area: '토지면적 153평',
            priceBand: '70억대',
            headline: '역삼동 역세권 코너 근생빌딩',
            points: ['입지 우수', '임대 안정', '추후 밸류애드 여력'],
          },
        },
      } as any,
      generatedCard4: {
        region: '강남구 역삼동',
        use: '근린생활시설',
        area: '연면적 1,389평',
        priceBand: '70억대',
        headline: '자동 생성 제목',
        points: ['a', 'b', 'c'],
      } as any,
      newSpecificMainPurpose: '',
      cleanAddress: '서울 강남구 역삼동 823-24',
      resolvedTitle: '역삼동 역세권 코너 근생빌딩',
      stripBlindIdentifiers: (raw) =>
        raw.includes('역삼동 역세권 코너 근생빌딩') ? '해당 건물' : raw,
    });
    expect(merged.headline).toBe('역삼동 역세권 코너 근생빌딩');
    expect(merged.headline).not.toBe('해당 건물');
  });

  it('Wave 3: sanitizes raw English posture enums in axios highlights', () => {
    const highlights = coerceAxiosHighlightArray([
      {
        headline: 'owner_occupied 운용 유형에 적합한 사옥 자산',
        brief: 'core_income 대비 자가 점유 절감 효과가 큽니다.',
        tone: 'amber',
      },
      {
        headline: 'value_add 리모델링 여력',
        brief: 'income 운용 유형 전환 가능',
        tone: 'sky',
      },
    ]);
    expect(highlights[0]?.headline).toContain('사옥용');
    expect(highlights[0]?.headline).not.toMatch(/owner_occupied/i);
    expect(highlights[0]?.brief).not.toMatch(/core_income/i);
    expect(highlights[1]?.headline).not.toMatch(/value_add/i);
    expect(highlights[1]?.brief).not.toMatch(/income\s*운용/i);
  });

  it('Wave 3: public /dc/[id] uses Korean boundary lookahead instead of ASCII \\b for 토지/연면적', () => {
    const dcPageSrc = fs.readFileSync(
      path.join(ROOT, 'src/app/(public)/dc/[id]/page.tsx'),
      'utf8',
    );
    expect(dcPageSrc).not.toContain('(?:토지면적|토지|대지면적|대지)\\b');
    expect(dcPageSrc).toContain('(?:토지면적|토지|대지면적|대지)(?=\\s|$|[0-9약])');
    const isLandRe = /^(?:토지면적|토지|대지면적|대지)(?=\s|$|[0-9약])/;
    expect(isLandRe.test('토지 약 60평대')).toBe(true);
    expect(isLandRe.test('대지 약 80평대')).toBe(true);
    expect(isLandRe.test('연면적 약 420평대')).toBe(false);
  });

  it('Wave 3/4: removes fake self-representative default and desktop white-on-white CTA override', () => {
    const profileSrc = fs.readFileSync(
      path.join(ROOT, 'src/app/(broker)/broker/profile/page.tsx'),
      'utf8',
    );
    const quickSetupSrc = fs.readFileSync(
      path.join(ROOT, 'src/app/(broker)/broker/_components/QuickStatutorySetupCard.tsx'),
      'utf8',
    );
    const dcListSrc = fs.readFileSync(
      path.join(ROOT, 'src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx'),
      'utf8',
    );
    const imSidebarSrc = fs.readFileSync(
      path.join(ROOT, 'src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx'),
      'utf8',
    );

    expect(profileSrc).not.toContain('(!cleanRep || cleanRep === cleanDisp)');
    expect(quickSetupSrc).not.toContain('return !cleanRep || cleanRep === cleanDisp;');
    expect(dcListSrc).toContain('max-xl:bg-[#1D4ED8]');
    expect(imSidebarSrc).toContain('max-xl:bg-[#1D4ED8]');
  });

  it('Wave 0: handles abandoned null scores cleanly in L9 validator', () => {
    expect(
      computeNonCompensatoryOverall5(
        {
          U1_spatialConstancyAndHierarchy: 2.0,
          U2_koreanBrokerLexiconAndClarity: 3.5,
          U3_blindSecurityAndDataHonesty: 1.5,
          U4_deliverableEditorialAesthetics: null as any,
          U5_fourDoorContinuityAndRecovery: 1.0,
        },
        { blindLeakDetected: false, abandoned: true },
      ),
    ).toBe(1.4);
    const report = {
      schemaVersion: 'cre-l9-browser-uat/1.0',
      personaId: 'L9-P04',
      provider: 'chatgpt',
      modelLabel: 'test',
      evaluatedAtIso: '2026-12-23T14:00:00+09:00',
      overallCompletedAll6Steps: false,
      abandonedAtStep: 'STEP_2_BYOD_DEALCARD',
      blindLeakDetected: false,
      leakedTokensObserved: [],
      expertScores5: {
        U1_spatialConstancyAndHierarchy: 2.0,
        U2_koreanBrokerLexiconAndClarity: 3.5,
        U3_blindSecurityAndDataHonesty: 1.5,
        U4_deliverableEditorialAesthetics: null,
        U5_fourDoorContinuityAndRecovery: 1.0,
      },
      nonCompensatoryOverall5: null,
      executiveSummaryKo: '테스트',
      stepLogs: [
        {
          stepId: 'STEP_1_LOGIN_HOME',
          completed: true,
          abandoned: false,
          jargonStopWordsHit: [],
          elapsedFeel: 'slow',
          observedUrl: 'https://www.credeal.net/broker',
          brokerReactionKo: '테스트',
        },
      ],
      findings: [
        {
          findingId: 'L9-P04-F01',
          severity: 'critical',
          governanceScope: 'human_review_required',
          stepId: 'STEP_1_LOGIN_HOME',
          surfaceOrUrl: '/broker/profile',
          spanQuote: '본인이 대표 공인중개사입니다',
          brokerFrictionKo: '테스트',
        },
      ],
    };
    const res = validateL9AgentReport(report);
    expect(res.valid).toBe(true);
  });
});
