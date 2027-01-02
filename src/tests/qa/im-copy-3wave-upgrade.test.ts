import { describe, expect, it } from 'vitest';
import {
  buildAuthoritativeImFactSheet,
  fetchDynamicImReferenceBlock,
  trimImHeadlineSafely,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import {
  compute3GramJaccard,
  detectMonotoneSentenceEndings,
  hasImFewShotCopyLeak,
  inspectImCopyStyle,
} from '@/domain/building/mobile-im/im-style-linter';
import { rerankImInvestmentPoints } from '@/domain/building/mobile-im/im-points-reranker';
import { evaluateImMultiSlotRubric } from '@/domain/building/mobile-im/im-copy-rubric';
import {
  delexicalizeImReferenceText,
  formatStaticImGoldenFewShotBlock,
  selectMatchedStaticImReferences,
} from '@/domain/building/mobile-im/im-golden-reference-selector';
import {
  GOLDEN_IM_EXAMPLES_BY_POSTURE,
  MOBILE_IM_NARRATIVE_CORE,
  applyLexiconProfile,
} from '@/domain/building/mobile-im/narrative-prompt';
import { auditImCopyLexicon } from '@/domain/building/mobile-im/im-copy-lexicon-ssot';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('IM Copy Pipeline 3-Wave Upgrade (Wave 1~3)', () => {
  describe('Wave 1: Studio 폴백 정직화 · narrative-prompt 헌법 정화 · FactFrame 공유 이식', () => {
    it('Studio ai-text 폴백에서 하락장 우상향 단정·(미검증) 노출·미확인 정형필지·공실리스크낮음 환각이 0건이다', () => {
      const routePath = path.resolve(
        process.cwd(),
        'src/app/api/broker/basic-im-studio/[id]/ai-text/route.ts',
      );
      const src = fs.readFileSync(routePath, 'utf8');
      expect(src).not.toContain('공시지가의 우상향 흐름을 보이고 있으며');
      expect(src).not.toContain('시장 호가(미검증)');
      expect(src).not.toContain('공실 리스크가 낮고');
      expect(src).not.toContain('내 정형화된 필지');
      expect(src).not.toContain('메디컬·클리닉 유치에 적합');
      expect(src).not.toContain('저평가된 기존 임대차 호실의');
    });

    it('narrative-prompt.ts가 도메인 헌법 v1.2 §2·§3 및 렉시콘 SSOT와 충돌하지 않는다', () => {
      expect(applyLexiconProfile('현행 수익률 4.1%')).toContain('실투자 수익률');
      expect(applyLexiconProfile('현행 수익률 4.1%')).not.toContain('Cap Rate');
      expect(MOBILE_IM_NARRATIVE_CORE).toContain("오직 '실투자 수익률'만 사용");
      expect(MOBILE_IM_NARRATIVE_CORE).not.toContain('입지 희소성');
      expect(MOBILE_IM_NARRATIVE_CORE).not.toContain('Value-Add');

      for (const [posture, ex] of Object.entries(GOLDEN_IM_EXAMPLES_BY_POSTURE)) {
        expect(ex, `${posture} example has Cap Rate`).not.toMatch(/연\s*순수익률|Cap\s*Rate/i);
        expect(ex, `${posture} example has over-10eok decimal`).not.toMatch(/(?<!\d)[1-9]\d+\.\d+\s*억/);
        expect(ex, `${posture} example fails lexicon`).not.toContain('하방 안정성');
        expect(auditImCopyLexicon(ex).ok, `${posture} lexicon hits`).toBe(true);
      }
    });

    it('buildAuthoritativeImFactSheet가 지명 격리·미검증 추정치 경고·7대 서브포스처·필수 제약을 산출한다', () => {
      const sheet = buildAuthoritativeImFactSheet({
        address: '서울특별시 강남구 신사동 590',
        title: '신사동 빌딩',
        posture: 'income',
        askingPriceManwon: 7_600_000,
        landAreaSqm: 1000,
        gfaSqm: 3300,
        memoHighlights:
          '을지병원 사거리 인근, 압구정역 도보 5분, 인근 실거래 대비 20% 저평가, 자주식 주차 22대',
      });
      expect(sheet.subPosture).toBe('trading_undervalued');
      expect(sheet.memoLandmarks?.some((l) => l.includes('병원 사거리'))).toBe(true);
      expect(sheet.factSheetPromptBlock).toContain('주변 지명(실제 임차 업종으로 오인 금지)');
      expect(sheet.factSheetPromptBlock).toContain('비교 실거래 5건 이상');

      const rfSheet = buildAuthoritativeImFactSheet({
        address: '서울특별시 서초구 서초동 1364-28',
        posture: 'owner_occupied',
        askingPriceManwon: 2_300_000,
        totalRentManwon: 0,
        vacantCount: 3,
        memoHighlights: '2·4·5층 공실 즉시 입주, 자가 전환 시 연 임차료 약 7.5억 절감, 손익분기 4.2년',
      });
      expect(rfSheet.subPosture).toBe('owner_immediate');
      expect(rfSheet.economicEstimates?.bepVerified).toBe(false);
      expect(rfSheet.mandatoryConstraints).toContain('partial_vacancy');
      expect(rfSheet.factSheetPromptBlock).toContain('손익분기 연수는 산식 근거가 미확인');
    });
  });

  describe('Wave 2: im-style-linter · 6후보 조합 리랭커 · 교차 3-gram 직교성', () => {
    it('im-style-linter가 괄호 미닫힘·(미검증) 노출·소제목 복창·동일 어미 3연속을 정확히 탐지한다', () => {
      const unclosed = inspectImCopyStyle({
        title: '일반상업지역·제3종일반주거지역 혼재(법정 용적률',
        body: '혼재 필지 구조입니다.',
      });
      expect(unclosed.hasHardBlock).toBe(true);
      expect(unclosed.hits.some((h) => h.id === 'IM-STYLE-04')).toBe(true);

      const directive = inspectImCopyStyle({
        body: '최근 매매 비교 사례 및 시장 호가(미검증)를 종합할 때 균형 잡힌 가격입니다.',
        isCommentary: true,
      });
      expect(directive.hasHardBlock).toBe(true);
      expect(directive.hits.some((h) => h.id === 'IM-STYLE-05')).toBe(true);

      const titleEcho = inspectImCopyStyle({
        title: '계약 월세 1,946만 원 구조',
        body: '계약 월세 1,946만 원이 매월 유입되는 안정적인 수익형 구조입니다.',
      });
      expect(titleEcho.hits.some((h) => h.id === 'IM-STYLE-01')).toBe(true);
      expect(trimImHeadlineSafely('기존 건물 연면적 1,120㎡')).toBe('기존 건물 연면적 1,120㎡');

      expect(
        detectMonotoneSentenceEndings([
          '역세권 접근성을 확보할 수 있습니다.',
          '임대수익을 기대할 수 있습니다.',
          '주차 공간을 활용할 수 있습니다.',
        ]),
      ).toBe(true);
      expect(
        detectMonotoneSentenceEndings([
          '역세권 접근성이 우수한 입지입니다.',
          '계약 월세 합계 1,946만 원이 유입되는 구조입니다.',
          '지하 1층 공실은 추가 임대로 활용할 수 있습니다.',
        ]),
      ).toBe(false);
    });

    it('6후보 조합 리랭커가 LLM 검증 예비 후보를 폴백보다 우선 승격하고 10자 복붙을 차단한다', () => {
      const fallbacks: [
        { title: string; body: string; source: 'fallback' },
        { title: string; body: string; source: 'fallback' },
        { title: string; body: string; source: 'fallback' },
      ] = [
        { title: '입지 여건 요약', body: '역세권 접근성을 갖춘 빌딩입니다.', source: 'fallback' },
        { title: '임대 현황 요약', body: '현행 임대차 계약이 유지 중인 구조입니다.', source: 'fallback' },
        { title: '건물 제원 요약', body: '주차와 승강기 제원을 갖춘 자산입니다.', source: 'fallback' },
      ];

      const llmPool = [
        {
          title: '강남역 도보 5분 · 코너 입지',
          body: '대로변 코너에 자리해 가시성과 임직원 통근 접근성이 모두 뛰어난 입지입니다.',
          source: 'llm' as const,
        },
        {
          title: '계약 월세 5,147만 원 · 지상 만실',
          body: '1층 대형 카페와 지상 오피스 10개 호실이 만실 운영 중인 안정적 수익 구조입니다.',
          source: 'llm' as const,
        },
        // 10자 복붙 오염 후보 (차단되어야 함)
        {
          title: '복사된 타매물 예시 제목',
          body: '타매물고유예시문장을그대로복사해붙여넣은문장입니다.',
          source: 'llm' as const,
        },
        // 4번째 LLM 검증 예비 후보 → 3번째 슬롯으로 승격되어야 함 (폴백으로 떨어지지 않음!)
        {
          title: '지하 1층 공실 · 추가 임대 여력',
          body: '현재 공실인 지하 1층은 신규 리테일 임차나 직영 공간으로 활용할 수 있습니다.',
          source: 'llm' as const,
        },
        {
          title: '주차 23대 · 승강기 1대 운영',
          body: '연면적 753평 규모 업무시설에 주차 23대와 승강기 1대를 갖춘 실용적 사양입니다.',
          source: 'llm' as const,
        },
      ];

      expect(
        hasImFewShotCopyLeak(
          '타매물고유예시문장을그대로복사해붙여넣은문장입니다.',
          ['타매물고유예시문장을그대로복사해붙여넣은문장입니다.'],
          10,
        ),
      ).toBe(true);

      const reranked = rerankImInvestmentPoints({
        candidates: llmPool,
        fallbackPoints: fallbacks,
        subPosture: 'income_leaseup',
        mandatoryConstraints: ['partial_vacancy'],
        injectedFewShotPhrases: ['타매물고유예시문장을그대로복사해붙여넣은문장입니다.'],
      });

      expect(reranked.top3.every((p) => p.source === 'llm')).toBe(true);
      expect(reranked.top3.some((p) => p.title.includes('지하 1층 공실'))).toBe(true);
      expect(reranked.top3.some((p) => p.body.includes('타매물고유예시'))).toBe(false);
      expect(reranked.reserves.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Wave 3: MMR 탈어휘화 레퍼런스 v2 & 7슬롯 2단 IM 루브릭', () => {
    it('delexicalizeImReferenceText와 MMR 선택이 고유 역명·금액을 탈어휘화하고 injectedPhrases를 반환한다', async () => {
      const delex = delexicalizeImReferenceText(
        '마포구 동교동 홍대입구역 도보 4분 실투자금 141억 8,000만 원 기준 실투자 수익률 2.35%',
      );
      expect(delex).toContain('{역명}');
      expect(delex).toContain('도보 {N}분');
      expect(delex).toContain('{금액}');
      expect(delex).toContain('{비율}%');
      expect(delex).not.toContain('홍대입구역');
      expect(delex).not.toContain('141억');

      const refs = selectMatchedStaticImReferences({
        posture: 'income',
        goldenPriceBand: 'B4',
        addressToExclude: '서울특별시 마포구 동교동 189-6',
        factHints: { hasRentFree: true, hasPartialVacancy: true },
        limit: 2,
      });
      expect(refs.length).toBe(2);
      expect(refs[0].refId).not.toBe(refs[1].refId);

      const block = formatStaticImGoldenFewShotBlock({
        posture: 'income',
        goldenPriceBand: 'B4',
        sectionType: 'investment_thesis',
        address: '서울특별시 마포구 동교동 189-6',
        factHints: { hasRentFree: true },
      });
      expect(block.formatted).toContain('{');
      expect(block.injectedPhrases.length).toBeGreaterThan(0);

      const dyn = await fetchDynamicImReferenceBlock({
        assetType: 'commercial_retail',
        priceBand: 'B4',
        posture: 'income',
        sectionType: 'investment_thesis',
        address: '서울특별시 마포구 동교동 189-6',
        includeStaticSsotInTest: true,
      });
      expect(dyn.injectedFewShotPhrases.length).toBeGreaterThan(0);
    });

    it('7슬롯 2단 루브릭이 모범 IM은 ≥85점 통과, 제약 누락은 74점 캡, 교차 복붙·헌법 위반은 0점 실격 처리한다', () => {
      const gold = evaluateImMultiSlotRubric({
        points: [
          {
            title: '선유도역 도보 1분 · 대로변 코너',
            body: '9호선 선유도역 초역세권 대로변 코너에 자리해 가시성과 임직원 출퇴근 접근성이 우수한 입지입니다.',
          },
          {
            title: '지상 오피스 만실 · 월 5,147만 원',
            body: '1층 대형 카페와 지상 10개 호실이 만실 운영 중이며 보증금 5억 3,700만 원 기준 실투자 수익률 2.52% 구조입니다.',
          },
          {
            title: '지하 1층 공실 · 추가 임대 여력',
            body: '현재 공실인 지하 1층(127평)은 신규 리테일 임차나 직영 공간으로 활용할 수 있습니다.',
          },
        ],
        slideNarratives: {
          location: '영등포구 양평동4가 선유도역세권 업무 밀집 권역으로 여의도·마곡 연계 교통망과 상주 직장인 배후 수요가 탄탄합니다.',
          land: '준공업지역 3필지 합산 대지에 건립된 건물로 개별공시지가 추이와 향후 중장기 토지 활용 가치를 함께 검토할 수 있습니다.',
        },
        mandatoryConstraints: ['partial_vacancy'],
      });
      expect(gold.stage1Passed).toBe(true);
      expect(gold.totalScore100).toBeGreaterThanOrEqual(85);
      expect(gold.decision).toBe('institutional_ready');

      // 필수 제약(렌트프리) 누락 → 총점 74점 상한 캡!
      const omittedRf = evaluateImMultiSlotRubric({
        points: [
          {
            title: '선유도역 도보 1분 · 대로변 코너',
            body: '9호선 선유도역 초역세권 대로변 코너에 자리해 가시성과 접근성이 우수한 입지입니다.',
          },
          {
            title: '지상 오피스 만실 · 월 5,147만 원',
            body: '1층 대형 카페와 지상 10개 호실이 만실 운영 중인 안정적인 수익형 구조입니다.',
          },
          {
            title: '주차 23대 · 승강기 1대 운영',
            body: '연면적 753평 업무시설에 주차 23대와 승강기 1대를 갖추어 이용이 원활합니다.',
          },
        ],
        mandatoryConstraints: ['rent_free'],
      });
      expect(omittedRf.stage1Passed).toBe(true);
      expect(omittedRf.missingMandatoryConstraints).toContain('rent_free');
      expect(omittedRf.totalScore100).toBeLessThanOrEqual(74);

      // Slide 2 문장을 Slide 4에 그대로 복붙(3-gram Jaccard > 0.65) → Stage 1 차단 0점!
      const dupText =
        '9호선 선유도역 초역세권 대로변 코너에 자리해 가시성과 임직원 출퇴근 접근성이 우수한 입지입니다.';
      expect(compute3GramJaccard(dupText, dupText)).toBe(1);
      const copiedSlide = evaluateImMultiSlotRubric({
        points: [
          { title: '선유도역 도보 1분', body: dupText },
          { title: '지상 오피스 만실', body: '1층 카페와 지상 10개 호실이 만실 운영 중입니다.' },
          { title: '주차 23대 운영', body: '주차 23대와 승강기 1대를 갖춘 실용적 사양입니다.' },
        ],
        slideNarratives: {
          location: `${dupText} 1층 카페와 지상 10개 호실이 만실 운영 중입니다. 주차 23대와 승강기 1대를 갖춘 실용적 사양입니다.`,
        },
      });
      expect(copiedSlide.stage1Passed).toBe(false);
      expect(copiedSlide.totalScore100).toBe(0);

      // 헌법 §2 금지 수익률('연 순수익률') → Stage 1 0점!
      const badYieldLabel = evaluateImMultiSlotRubric({
        points: [
          { title: '연 순수익률 4.2% 달성', body: '안정적인 수익이 발생하는 임대수익형 빌딩입니다.' },
          { title: '선유도역 도보 1분', body: '접근성이 우수한 대로변 코너 입지입니다.' },
          { title: '주차 23대 운영', body: '주차 23대와 승강기 1대를 갖춘 사양입니다.' },
        ],
      });
      expect(badYieldLabel.stage1Passed).toBe(false);
      expect(badYieldLabel.totalScore100).toBe(0);
    });
  });
});
