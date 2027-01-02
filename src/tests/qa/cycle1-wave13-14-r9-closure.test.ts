/**
 * @file src/tests/qa/cycle1-wave13-14-r9-closure.test.ts
 * @description Regression suite sealing R9 dual-frontier audit findings (T1 & T2) + Pillars 1–3:
 *  - Wave 13A: Road address 대로 (`서초대로 9982`) after jibun, floor/shorthand exclusion (`지하1층`, `보7천`, `보3천`),
 *              bare monthly rent (`보 5천 / 월 420`), `사장님 박정호`, `아틀리에` protection, Pillar 1 `GET /summary` hydration.
 *  - Wave 13B: `dealNote` scope/posture preservation (`전층 명도 합의 전, 입주/착공 일정 확인`), ungrounded claim guards
 *              (`매도인 명도 조건`, `더블역세권`, `대지 단독 사옥 규모`), 2-digit RF end date (`28년 2월까지`), slot-2 legal lock.
 *  - Wave 14A: Pillar 3 `canonical-im-render-model` (mixed one-time + annual RF prose, mgmt fee, ledger mismatch, ×1.3 walk circle),
 *              PDF/PPTX cover & overview honesty (`중개사 제공 · 공적장부 확인 전`, no false `공부 확인`), Studio road/regulation sync.
 *  - Wave 14B: `stripLotNumberForPublicCopy` road-width protection (`역삼동 12m·6m 도로`), Studio AI L0 unverified-transit guard,
 *              `isOneTimeOrFirstYearRentFreeNote`, atomic point coherence.
 */
import { describe, it, expect } from 'vitest';
import {
  extractMemoRedactionChips,
  stripTrailingKoreanParticle,
} from '@/lib/deal-card/memo-redaction-chips';
import { extractPrivateEntitiesDeterministic } from '@/lib/deal-card/private-entity-extractor';
import {
  ensureMemoLeaseConstraintsInPoints,
  extractCompactVacancyPhrase,
  sumMemoMonthlyRentManwon,
  sumMemoDepositAndJeonseManwon,
} from '@/lib/deal-card/memo-pairing';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';
import {
  computeRentFreeEffectiveYieldSummary,
  resolveEffectiveRentRollStatus,
} from '@/lib/rent-roll/summarize-contracts';
import { detectStaleHighlightNumbers } from '@/domain/building/mobile-im/highlight-number-parity';
import { mergeWorkspaceDealCard } from '@/lib/workspace/summary/get-summary-mergers';
import {
  buildDealCardFactBook,
  resolveTier3DealNoteAndNotices,
  validateFourTruthMarkers,
} from '@/domain/deal-card/fact-frame';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import {
  buildCanonicalRentFreeProseClause,
  formatCanonicalWalkCircleLegend,
  hasUnresolvedLedgerMismatch,
  resolveCanonicalImMgmtFeeManwon,
} from '@/domain/building/mobile-im/canonical-im-render-model';
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { stripLotNumberForPublicCopy } from '@/domain/building/mobile-im/disclosure-policy';
import {
  auditStudioAiCopyL0,
  enforceStudioAiCopyL0,
} from '@/domain/building/mobile-im/studio-ai-l0-guard';
import { isOneTimeOrFirstYearRentFreeNote } from '@/lib/rent-roll/rent-free-guard';
import { renderCoverSlide } from '@/domain/building/mobile-im/pdf/slides/cover-slide';

describe('Cycle 1 Wave 13–14 — R9 Closure & Pillars 1–3 Structural Invariants', () => {
  describe('Wave 13A: T1 P0 Redaction Chips, Bare Monthly Rent & Entity Hydration', () => {
    it('ChatGPT T1-01/02: catches 서초대로 9982 after jibun and excludes 지하1층/보7천/보3천 from tenant chips', () => {
      const memo = [
        '서초동 9875-92 서초대로 9982 별누리브랜드사옥',
        '지하1층 기계실, 4층 보7천 월290, 나머지 반은 라온설빛이 보3천 월180',
        '사장님 박정호 010-0000-0192',
      ].join('\n');
      const chips = extractMemoRedactionChips(memo);
      const chipTokens = chips.map((c) => c.token);
      expect(chipTokens.some((v) => /서초대로\s*9982/.test(v))).toBe(true);
      expect(chipTokens).not.toContain('지하1층');
      expect(chipTokens).not.toContain('보7천');
      expect(chipTokens).not.toContain('보3천');
      expect(chipTokens.some((v) => v.includes('라온설빛'))).toBe(true);

      const entities = extractPrivateEntitiesDeterministic(memo);
      expect([...entities.addresses, ...entities.roadNames].some((v) => /서초대로\s*9982/.test(v))).toBe(true);
      expect(entities.owners.some((v) => v.includes('박정호'))).toBe(true);
      expect(entities.tenants.some((v) => /^(?:지하1층|보7천|보3천)$/.test(v))).toBe(false);
    });

    it('Claude T1-01: parses bare monthly rent rows (보 5천 / 월 420) and protects 아틀리에/카페 trailing 에', () => {
      const memo = '1층 보 5천 / 월 420\n2층 보 4천 / 월 280\n3층 보 1억 / 월 950\n4층 보 3천 / 월 180';
      expect(sumMemoMonthlyRentManwon(memo).totalMonthlyRentManwon).toBe(1830);
      expect(sumMemoDepositAndJeonseManwon(memo)).toBe(22000);
      expect(stripTrailingKoreanParticle('아르테미스아틀리에')).toBe('아르테미스아틀리에');
      expect(stripTrailingKoreanParticle('라온카페')).toBe('라온카페');
    });

    it('Pillar 1: hydrates extractedPrivateEntities from draftPayload on GET /summary merge', () => {
      const dealcards: Array<Record<string, any>> = [];
      mergeWorkspaceDealCard(
        {
          id: 'ws-1',
          buildingId: 'bldg-1',
          title: '서초동 근생',
          status: 'published',
          version: 1,
          draftPayload: {
            card4: {
              region: '서초동',
              use: '근린생활시설',
              size: '연면적 400~500평',
              price: '110억대',
              headline: '서초동 코너 근생빌딩',
              points: ['장점 1', '장점 2', '장점 3'],
              posture: 'income',
            },
            extractedPrivateEntities: {
              roadAddresses: ['서초대로 9982'],
              owners: ['박정호'],
              tenants: ['라온설빛'],
              buildings: [],
              phones: [],
              jibuns: [],
            },
          },
          publishedSnapshot: {},
        } as any,
        dealcards,
      );
      expect(dealcards).toHaveLength(1);
      expect(dealcards[0]?.extractedPrivateEntities?.roadAddresses).toContain('서초대로 9982');
    });
  });

  describe('Wave 13B: T1 dealNote Scope/Posture, Ungrounded Claims, RF End-Date & Slot Lock', () => {
    it('ChatGPT T1-03 & Claude T1-05: preserves 전층 scope and posture tail in dealNote', () => {
      const baseEcon = {
        hasCompGapClaim: false,
        compGapVerified: false,
        hasRentSavingClaim: false,
        hasBepClaim: false,
        bepVerified: false,
      };
      const officeNote = resolveTier3DealNoteAndNotices({
        posture: 'owner_occupied',
        memoText: '전층 명도 합의는 아직 안됨',
        hasDisplayedMonthlyRent: false,
        economicEstimates: baseEcon,
      }).dealNote;
      const devNote = resolveTier3DealNoteAndNotices({
        posture: 'value_add',
        memoText: '전층 명도 합의는 아직 안됨',
        hasDisplayedMonthlyRent: false,
        economicEstimates: baseEcon,
      }).dealNote;
      expect(officeNote?.text).toBe('참고: 전층 명도 합의 전, 입주 일정 확인');
      expect(devNote?.text).toBe('참고: 전층 명도 합의 전, 착공 일정 확인');
    });

    it('ChatGPT T1-04/06/07 & Claude T1-02/03/04: preserves 28년 2월까지, blocks ungrounded claims & hides dev_evict tag', () => {
      const deduped = ensureMemoLeaseConstraintsInPoints(
        '1층 월세 900만, 2층 월세 400만(렌트프리 28년 2월까지), 3층 전세 2억, 보증금 합 3억 5천, 관리비 월 124 별도',
        ['보증금 3억대·전세 포함·일부 렌트프리', '월 임대료 1천만원대, 일부 렌트프리', '주차 8대·승강기 1대'],
        { posture: 'income', skipEvictionConstraint: true },
      );
      expect(deduped.join(' ')).toContain('2028년 2월까지');
      expect((deduped.join(' ').match(/렌트프리/g) || []).length).toBeLessThanOrEqual(1);

      const mgmtOnly = ensureMemoLeaseConstraintsInPoints(
        '1층 월세 900만, 2층 월세 400만, 관리비 월 124 별도',
        ['주차 8대·승강기 1대', '배후 상권 수요 형성', '입지·상권 여건 양호'],
        { posture: 'income', skipEvictionConstraint: true },
      );
      expect(mgmtOnly.join(' ')).toContain('관리비 별도');

      // Ungrounded claims blocked in ai-copy-finalize
      expect(
        finalizeDealCardCopyLine('매도인 명도 조건으로 즉시 입주 가능', {
          factContext: '전층 명도 합의는 아직 안됨',
        }),
      ).not.toContain('매도인 명도 조건');
      expect(
        finalizeDealCardCopyLine('성수역 6분 더블역세권 사옥', {
          factContext: '성수역 6분 단독 사옥',
        }),
      ).not.toContain('더블역세권');

      const factBook = buildDealCardFactBook({
        posture: 'owner_occupied',
        memoText: '성수역 6분, 전층 명도 합의는 아직 안됨',
      });
      expect(
        validateFourTruthMarkers('매도인 명도 조건 즉시 입주', factBook, '성수역 6분, 전층 명도 합의는 아직 안됨').ok,
      ).toBe(false);
      expect(
        validateFourTruthMarkers('성수역 더블역세권 사옥', factBook, '성수역 6분, 전층 명도 합의는 아직 안됨').ok,
      ).toBe(false);
      expect(validateFourTruthMarkers('대지 단독 사옥 규모', factBook, '성수역 6분').ok).toBe(false);

      const tags = getFieldStrengthTagsForPosture(
        'value_add',
        '전층 명도 합의도 아직 안됨, 25m 대로변',
      );
      expect(tags.some((t) => t.id === 'dev_evict')).toBe(false);
    });
  });

  describe('Wave 14A & 14B: Pillar 3 Canonical IM Render Model, Road Width & Studio L0 Guard', () => {
    it('ChatGPT T2-01 & Claude T2-01 (R9 P0): separates Year-1 one-time RF from Year-2+ annual RF in Highlight Point 03', () => {
      const refDate = new Date('2027-01-02T00:00:00Z');
      const mixed = buildCanonicalRentFreeProseClause({
        rentRollSummary:
          '1층 카페 월세 1,100만원 2027년 2월 28일 일회성 무상 종료 / 2층 병원 월세 900만원 매년 1개월 렌트프리',
        askingPriceManwon: 1_100_000,
        totalDepositManwon: 18_000,
        annualRentManwon: 24_000,
        referenceDate: refDate,
      });
      expect(mixed.hasMixedRecurrence).toBe(true);
      expect(mixed.proseSentence).toContain('첫해');
      expect(mixed.proseSentence).toContain('2년차부터');
      expect(mixed.proseSentence).not.toMatch(/1층\s*연\s*\d+개월/);

      const factInput = {
        address: '서울 강남구 역삼동 912-14',
        askingPriceManwon: 1_100_000,
        totalDepositManwon: 18_000,
        totalRentManwon: 2_000,
        rentRollSummary:
          '1층 카페 월세 1,100만원 2027년 2월 28일 일회성 무상 종료 / 2층 병원 월세 900만원 매년 1개월 렌트프리',
      };
      const sheet = buildAuthoritativeImFactSheet(factInput);
      const pts = buildDeterministicImPointsFallback(factInput, sheet);
      const joined = pts.map((p) => `${p.title} ${p.body}`).join(' ');
      expect(joined).toContain('첫해');
      expect(joined).toContain('2년차부터');
      expect(isOneTimeOrFirstYearRentFreeNote('2027년 2월 28일 일회성 무상 종료')).toBe(true);
      expect(isOneTimeOrFirstYearRentFreeNote('매년 1개월 렌트프리')).toBe(false);
    });

    it('Claude T2-02/04/09 & ChatGPT T2-07: ledger mismatch suppresses 공부 확인, resolves mgmt fee, uses ×1.3 walk circle', () => {
      expect(hasUnresolvedLedgerMismatch({ publicLedgerStatus: 'mismatch' })).toBe(true);
      expect(
        resolveCanonicalImMgmtFeeManwon({
          memo: '관리비 월 240만 원 별도',
          floorLeases: [{ floor: '1층', monthlyRentManwon: 1000 }],
        }),
      ).toBe(240);
      expect(formatCanonicalWalkCircleLegend(240).text).toBe('도보 4분 반경 (약 240m)');
      expect(formatCanonicalWalkCircleLegend(400).text).toBe('도보 7분 반경 (약 400m)');

      const coverHtml = renderCoverSlide(
        { title: '역삼동 빌딩 (110억)', askingPrice: '110억 원' },
        {
          editorialEdition: 'institutional_standard',
          theme: { coverStyle: 'institutional_masses' },
          docno: 'IM-TEST',
          input: {
            doc: {
              title: '역삼동 빌딩',
              body: { publicLedgerStatus: 'mismatch', enrichment: { buildingRegister: { bldNm: '오매칭' } } },
            },
          },
          dataMap: {},
        } as any,
      );
      expect(coverHtml).toContain('중개사 제공 · 공적장부 확인 전');
      expect(coverHtml).not.toContain('공적장부·임대차 기준');
    });

    it('ChatGPT T2-04 & T2-05: preserves 12m road width in stripLotNumberForPublicCopy and guards Studio AI unverified transit', () => {
      expect(stripLotNumberForPublicCopy('역삼동 12m·6m 도로 코너')).toBe('역삼동 12m·6m 도로 코너');
      expect(stripLotNumberForPublicCopy('역삼동 912-14 외 1필지 빌딩')).toBe('역삼동 빌딩');

      const badCopy = '대중교통 확인 전 · 현장 실사 시 확인 입지와 제3종일반주거지역의 핵심 입지 요건을 갖춘 빌딩입니다.';
      const audit = auditStudioAiCopyL0(badCopy, { hasUnverifiedTransit: true });
      expect(audit.p0Count).toBeGreaterThan(0);

      const repaired = enforceStudioAiCopyL0(badCopy, { hasUnverifiedTransit: true });
      expect(repaired.text).not.toContain('핵심 입지 요건');
      expect(repaired.text).not.toMatch(/대중교통\s*확인\s*전[^.\n]{0,18}입지/);
    });

    it('Wave 14C (Pillar 4 live benchmark catches): no polarity-inverting truncation, no orphan 규모의, 반은 공실 partial, owner_use status', () => {
      const truncated = repairDealCardLine('4층 렌트프리 2028년 2월까지, 전층 명도 합의 전');
      expect(truncated).not.toMatch(/명도\s*합의(?!\s*전)/);
      expect(truncated).toContain('2028년 2월까지');

      expect(repairDealCardLine('규모의 제3종일반주거지역')).toBe('제3종일반주거지역');
      expect(
        extractCompactVacancyPhrase('4층 반은 공실, 나머지 반은 라온설빛이 보7천 월180', 'income'),
      ).toContain('4층 일부 공실');
      expect(
        resolveEffectiveRentRollStatus({ floor: '3층', status: 'owner_use', depositManwon: 0, monthlyRentManwon: 0 }),
      ).toBe('owner');

      // Wave 14D: Post-truncation polarity guard & mixed RF steady-state 2.13% highlight parity
      const postTrunc = finalizeDealCardCopyLine('4층 렌트프리 2028년 2월까지, 전층 명도 합의 필요', {
        isHeadline: false,
        factContext: '4층 전세 5억(렌트프리 28년 2월까지), 전층 명도 합의는 아직 안됨',
      });
      expect(postTrunc.line).not.toMatch(/명도\s*합의(?!\s*전)/);

      const rfSum = computeRentFreeEffectiveYieldSummary(
        [
          { floor: '1층', status: 'occupied', depositManwon: 10000, monthlyRentManwon: 1100, note: '2027년 2월 28일 일회성 무상 종료' },
          { floor: '2층', status: 'occupied', depositManwon: 8000, monthlyRentManwon: 900, rentFreeMonthsPerYear: 1, note: '매년 1개월 렌트프리' },
        ],
        1_100_000,
        18_000,
      );
      const staleCheck = detectStaleHighlightNumbers(
        {
          headline: '보증금 1억 8,000만 원 · 월 임대료 2,000만 원',
          brief: `실투자금 108억 2,000만 원 기준 실투자 수익률은 2.22%입니다. 1층 1회 2개월(2027년 2월 28일까지)·2층 연 1개월 렌트프리 반영 시 첫해 ${rfSum.effectiveYieldPct?.toFixed(2)}%, 2년차부터 ${rfSum.steadyStateYieldPct?.toFixed(2)}%입니다.`,
        },
        {
          askingPriceManwon: 1_100_000,
          totalDepositManwon: 18_000,
          totalRentManwon: 2_000,
          calculatedYield: 2.22,
          rentFreeAnnualDeductionManwon: rfSum.firstYearDeductionManwon,
          rentFreeAdjustedYieldPct: rfSum.effectiveYieldPct ?? undefined,
          steadyStateYieldPct: rfSum.steadyStateYieldPct ?? undefined,
          rentFreeIsOneTimeOrFirstYear: rfSum.isOneTimeOrFirstYear,
          rentFreeHasMixedRecurrence: rfSum.hasMixedRecurrence,
        },
      );
      expect(staleCheck.unresolvedStale).toBe(false);
    });
  });
});
