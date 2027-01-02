import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { hasCustomerVisibleCard4Diff } from '@/app/(broker)/broker/w/dealcards/_components/dealcards-types';
import { computeDealCardFieldDiffs } from '@/lib/deal-card/readiness';
import { extractMemoRedactionChips, extractMemoTenantNames } from '@/lib/deal-card/memo-redaction-chips';
import { resolveTier3DealNoteAndNotices } from '@/domain/deal-card/fact-frame';
import { applyLlmMemoFactsToDealCard } from '@/lib/deal-card/llm-memo-facts-reconciler';
import {
  deriveDealCardHeadlineCandidates,
  stripUngroundedNumbers,
} from '@/lib/deal-card/copy-limits';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import {
  ensureMemoLeaseConstraintsInPoints,
  extractCompactVacancyPhrase,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import {
  extractRentFreeEndDateLabel,
  inferRemainingRentFreeMonthsFromEndDate,
} from '@/lib/rent-roll/rent-free-guard';
import { computeRentFreeEffectiveYieldSummary } from '@/lib/rent-roll/summarize-contracts';
import { computeRentFreeEffectiveYield } from '@/domain/building/mobile-im/yield-set';
import { walkMinutesOf } from '@/domain/building/mobile-im/pptx/location-poi-selector';
import { buildBasicImSlideDefaults } from '@/domain/building/pptx-studio/studio-service';
import { auditStudioAiCopyL0 } from '@/domain/building/mobile-im/studio-ai-l0-guard';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

describe('Cycle 1 Wave 12 — R8 Audit Full Closure (T1 DealCard + T2 IM + Studio)', () => {
  describe('Wave 12A: T1 DealCard R8 Closure', () => {
    it('T1-01/02: preserves dealNote on mark_sent publish and includes dealNote in customer-visible diff checks', () => {
      const lifecycleSrc = readSrc('src/lib/workspace/summary/patch-lifecycle.ts');
      expect(lifecycleSrc).toContain('resolvedSentDealNote');
      expect(lifecycleSrc).toContain('sourceSentCard4.dealNote');

      const draft = {
        headline: '강남구 역세권 근생 빌딩',
        posture: 'income' as const,
        region: '강남구 논현동',
        use: '근린생활시설',
        area: '연면적 200~300평',
        priceBand: '120억대',
        points: ['월세 1,900만원대', '3층 일부 공실', '주차 5대 이상'] as [string, string, string],
        dealNote: '참고: 일부 층 명도 소송 진행 중',
      };
      const publishedWithoutNote = { ...draft, dealNote: undefined };

      expect(hasCustomerVisibleCard4Diff(publishedWithoutNote, draft)).toBe(true);
      expect(hasCustomerVisibleCard4Diff(draft, draft)).toBe(false);
      const diffs = computeDealCardFieldDiffs(publishedWithoutNote, draft);
      expect(diffs.some((d) => d.label === '거래 참고 조건')).toBe(true);
    });

    it('T1-02/01/10: detects colloquial tenant phrasing and suppresses generic/owner false positives', () => {
      const memo = [
        '3층은 반만 공실(38평) 나머지 반은 유어핏랩이 보3천/월240 사용 중',
        '4~7층 오르빗코리아에서 본사로 쓰는중',
        '나머지는 태양종합상사가 창고로 사용',
        '1층 솔담별약국이 영업 중이고 2층은 모아결의원에 임대',
        '6층 주인 사용중, 1~3층 임차인들하고 전층 명도 합의는 아직 안됨',
      ].join('\n');
      const tenants = extractMemoTenantNames(memo);
      expect(tenants).toContain('유어핏랩');
      expect(tenants).toContain('오르빗코리아');
      expect(tenants).toContain('태양종합상사');
      expect(tenants).toContain('모아결의원');

      const chips = extractMemoRedactionChips(memo);
      const chipTokens = chips.map((c) => c.token);
      expect(chipTokens).not.toContain('사용중');
      expect(chipTokens).not.toContain('주인');
      expect(chipTokens).not.toContain('반만');
      expect(chipTokens).not.toContain('임차인들');
      expect(chipTokens).not.toContain('들하고');
    });

    it('T1-03/04/05: colloquial unagreed eviction, isolated 1F lawsuit, 반만 공실, and non-inverted headline fallback', () => {
      const colloquialRes = resolveTier3DealNoteAndNotices({
        posture: 'owner_occupied',
        memoText: '1~3층 임차인들하고 전층 명도 합의는 아직 안됨',
      });
      expect(colloquialRes.dealNote?.code).toBe('eviction_unagreed');

      const lawsuitOnlyRes = resolveTier3DealNoteAndNotices({
        posture: 'value_add',
        memoText: '1층 명도 소송 진행 중, 2·3층 2027년 만기 예정',
      });
      expect(lawsuitOnlyRes.dealNote?.code).toBe('eviction_lawsuit');
      expect(
        lawsuitOnlyRes.editorNotices.some((n) => n.code === 'extra_tier3_eviction_unagreed'),
      ).toBe(false);

      const heads = deriveDealCardHeadlineCandidates({
        posture: 'owner_occupied',
        region: '성동구 성수동',
        use: '사옥형 빌딩',
        points: ['자주식 주차 8대 확보', '승강기 보유', '전층 명도 협의 전·일정 확인'],
        memo: '전층 명도 미합의, 6층 명도 소송 진행 중',
      });
      expect(heads.every((h) => !/전층\s*명도\s*가능/.test(h))).toBe(true);

      const vac = extractCompactVacancyPhrase(
        '3층은 반만 공실(38평) 나머지 반은 유어핏랩이 보3천 사용 중',
        'owner_occupied',
      );
      expect(vac).toContain('3층 일부 공실');

      const reconciled = applyLlmMemoFactsToDealCard({
        slotMapped: {
          headline: '성수동 신축부지',
          posture: 'value_add',
          region: '성동구 성수동',
          use: '신축·개발 부지',
          area: '토지 100~200평',
          priceBand: '90억대',
          points: ['준공업지역·전면 20m 도로', '역 도보권 입지', '건축허가 취득 전·인허가 확인'],
          dealNote: '참고: 명도 협의 전, 입주 일정 확인',
          dealNoteCode: 'eviction_unagreed',
        },
        llmFacts: {
          posture: 'value_add',
          use: '신축·개발 부지',
          askingPriceManwon: 900000,
          landAreaSqm: 400,
          landAreaPyeong: 121,
          gfaSqm: null,
          gfaPyeong: null,
          explicitTotalDepositManwon: null,
          explicitTotalMonthlyRentManwon: null,
          currentMonthlyRentManwon: null,
          hasJeonse: false,
          rentFree: null,
          vacancies: [],
          constraints: {
            evictionUnagreed: true,
            demolitionPlanned: true,
            demolitionUnconfirmed: false,
            buyerEvictionBurden: false,
            tenantSuccessionNote: null,
            handoverNote: null,
          },
          station: null,
        },
        rawMemoText: '신축 인허가 미확정(건축허가 미취득). 전층 명도 미합의. 철거 후 신축 검토.',
      });
      expect(reconciled.points.join(' ')).not.toContain('신축 용이');
      expect(reconciled.points.join(' ')).toContain('건축허가');
    });

    it('T1-06/07/08/09/11: strips medical building name from usage, blocks orphan 원대/앵커, keeps 2-digit years, and keeps income/dev essentials', () => {
      const parsed = parseMemoIntoCard4(
        '강남구 논현동 한빛메디컬빌딩 120억 연면적 250평 1층 베이커리 2층 치과 3층 필라테스 4층 세무회계 5층 스튜디오',
      );
      expect(parsed.use).not.toBe('메디컬빌딩');

      const orphanWon = finalizeDealCardCopyLine('1층 카페 800만원대 임대료', {
        isHeadline: false,
        region: '강남구 논현동',
        use: '근린생활시설',
        factContext: '1층 카페 보1억/월850',
        posture: 'income',
      });
      expect(orphanWon.line).toBe('');

      const anchorJargon = finalizeDealCardCopyLine('강남구 카페 앵커, 층별 임대빌딩', {
        isHeadline: true,
        region: '강남구 논현동',
        use: '근린생활시설',
        factContext: '1층 베이커리 임대 중',
        posture: 'income',
      });
      expect(anchorJargon.line).toBe('');

      const keepYear = stripUngroundedNumbers('5층 전세 2028년 2월까지 계약', '5층 전세 28년 2월까지');
      expect(keepYear.cleaned).toContain('2028년 2월까지');

      const incomePts = ensureMemoLeaseConstraintsInPoints(
        '계약 월세 1,970만원, 보증금 총 2억 9,000만원(전세 포함), 관리비 180만원 별도, 1층 명도 소송 중',
        ['학동역 도보권 입지', '3층 일부 공실', '임대 조건 확인 가능'],
        { posture: 'income', skipEvictionConstraint: true },
      );
      expect(incomePts.join(' ')).toMatch(/1,900만원대/);
      expect(incomePts.join(' ')).toMatch(/2억대/);
      expect(incomePts.join(' ')).not.toContain('소송');

      const devPts = ensureMemoLeaseConstraintsInPoints(
        '준공업지역, 전면 20m 도로 접면, 1층 명도 소송 중',
        ['기존 건물 활용 검토', '3층 공실, 추가 임대 여력', '입지 여건 확인 가능'],
        { posture: 'value_add', skipEvictionConstraint: true },
      );
      expect(devPts.join(' ')).toContain('준공업지역');
      expect(devPts.join(' ')).toContain('20m 도로');
    });
  });

  describe('Wave 12B & 12C: T2 IM + Studio R8 Closure', () => {
    it('T2-01/02: computes remaining months for end-date-only one-time rent-free and distinguishes Year-1 vs Year-2+ yield', () => {
      const refDate = new Date('2027-01-02T03:00:00Z');
      const months = inferRemainingRentFreeMonthsFromEndDate(
        '2027년 2월 28일 일회성 무상 종료',
        refDate,
      );
      expect(months).toBe(2);
      expect(extractRentFreeEndDateLabel('2027년 2월 28일 일회성 무상 종료')).toBe('2027년 2월 28일까지');

      const rows = [
        { floor: 'B1', status: 'occupied', depositManwon: 5000, monthlyRentManwon: 300, rentFreeMonths: 1, note: '매년 1개월 무상' },
        { floor: '1F', status: 'occupied', depositManwon: 10000, monthlyRentManwon: 800, note: '2027년 2월 28일 일회성 무상 종료' },
        { floor: '2F', status: 'occupied', depositManwon: 7000, monthlyRentManwon: 717 },
      ];
      const summary = computeRentFreeEffectiveYieldSummary(rows, 770000, 22000);
      expect(summary.hasMixedRecurrence).toBe(true);
      expect(summary.yieldRowLabel).toBe('첫해 렌트프리 반영 시');
      expect(summary.steadyStateYieldPct).toBeCloseTo(2.87, 2);
      expect(summary.effectiveYieldPct!).toBeLessThan(summary.steadyStateYieldPct!);

      const yieldSetRf = computeRentFreeEffectiveYield({
        floorLeases: rows,
        askingPriceKrw: 7_700_000_000,
        depositKrw: 220_000_000,
      });
      expect(yieldSetRf.hasMixedRecurrence).toBe(true);
      expect(yieldSetRf.steadyStateYieldNetOfDeposit).toBeCloseTo(2.87, 2);
      expect(yieldSetRf.effectiveYieldNetOfDeposit!).toBeLessThan(yieldSetRf.steadyStateYieldNetOfDeposit!);
    });

    it('T2-03/08/10: unifies walkMinutesOf with x1.3 detour factor, avoids 대로변 for 중로각지, and prevents 합… truncation', () => {
      expect(walkMinutesOf(449)).toBe(8);
      const locSrc = readSrc('src/domain/building/mobile-im/pptx/location-facts-builder.ts');
      expect(locSrc).toContain('중로에 접한 각지');
      expect(locSrc).not.toContain("/^(광대|중로)/.test(roadSide) ? '대로변'");

      const a24Src = readSrc('src/domain/building/mobile-im/pptx/archetypes/a24-rentroll-stacking.ts');
      expect(a24Src).toContain('isSummary && cIdx === 0 && fitted.truncated');
    });

    it('T2-03/05/06/08/09 (Studio): preserves multi-lot parcels, unconfirmed occupancy, honest transit, mgmt fee, steady-state yield, and R-ONE data', () => {
      const defaults = buildBasicImSlideDefaults('역삼동 다필지 빌딩', {
        address: '서울특별시 강남구 역삼동 9987-61',
        parcels: [
          { jibun: '서울 강남구 역삼동 9987-61', areaM2: 100.0 },
          { jibun: '서울 강남구 역삼동 9987-62', areaM2: 37.2 },
        ],
        ssot_summary: {
          asking_price_manwon: 770000,
          total_deposit_manwon: 22000,
          monthly_rent_total_krw: 18_170_000,
          land_area_sqm: 137.2,
          gross_floor_area_sqm: 426.11,
          address: '서울특별시 강남구 역삼동 9987-61',
          jibun_address: '서울 강남구 역삼동 9987-61',
        },
        estimated_monthly_mgmt_fee_manwon: 124,
        floor_leases: [
          { floor: 'B1', tenant_name: '누리별결공방', status: 'occupied', deposit_manwon: 5000, monthly_rent_manwon: 300, rent_free_months: 1, note: '매년 1개월 무상' },
          { floor: '1F', tenant_name: '해온별카페', status: 'occupied', deposit_manwon: 10000, monthly_rent_manwon: 800, note: '2027년 2월 28일 일회성 무상 종료' },
          { floor: '2F', tenant_name: '다솜결의원', status: 'occupied', deposit_manwon: 7000, monthly_rent_manwon: 717 },
          { floor: '4F', tenant_name: '미확인', status: 'unconfirmed' },
        ],
      });

      expect(defaults.cover.address).toContain('9987-62');
      expect(defaults.land.parcelListSummary).toContain('9987-62');
      expect(defaults.land.parcelListSummary).toContain('37.20㎡');
      expect(defaults.rentroll.occupancyRate).toContain('미확인');
      expect(defaults.rentroll.occupancyRate).not.toContain('100%');
      expect(defaults.rentroll.mgmtFeeTotal).toContain('124');
      expect(defaults.location.transitInfo).not.toContain('주요 간선도로 및 대중교통 인접');
      expect(defaults.location.locationCallout).not.toContain('중심 배후 오피스·주거 수요 입지');
      expect(defaults.yield.rentFreeYieldLabel).toBe('첫해 렌트프리 반영 시');
      expect(defaults.yield.rentFreeSteadyStateYield).toBe('2.87%');
      expect(defaults.yield.regionalLandPriceRates?.points?.length ?? 0).toBeGreaterThanOrEqual(2);

      const unconfAudit = auditStudioAiCopyL0('임차 가동률 100% 만실 운영 중입니다.', {
        hasUnconfirmedUnits: true,
      });
      expect(unconfAudit.p0Count).toBeGreaterThan(0);

      const transitAudit = auditStudioAiCopyL0('주요 간선도로 및 대중교통 인접 입지입니다.', {
        hasUnverifiedTransit: true,
      });
      expect(transitAudit.p0Count).toBeGreaterThan(0);
    });
  });
});
