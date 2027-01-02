import { describe, expect, it } from 'vitest';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import {
  ensureMemoLeaseConstraintsInPoints,
  extractCompactVacancyPhrase,
  extractMemoExactAddressAndPrice,
  extractMemoStructuredFacts,
} from '@/lib/deal-card/memo-pairing';
import {
  extractMemoRedactionChips,
  scanClientCard4BlindViolations,
} from '@/lib/deal-card/memo-redaction-chips';
import { findExtractedEntityLeakages } from '@/lib/deal-card/private-entity-extractor';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import {
  extractRentFreeDetail,
  parseFloorLeasesFromMemo,
} from '@/lib/rent-roll/memo-rent-roll-parser';
import { computeRentFreeEffectiveYieldSummary } from '@/lib/rent-roll/summarize-contracts';
import { computeRentFreeEffectiveYield } from '@/domain/building/mobile-im/yield-set';
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
} from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { computeLocationFourGrades } from '@/domain/building/mobile-im/pptx/location-facts-builder';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { formatLeaseAreaCompact } from '@/domain/building/mobile-im/pptx/binder/lease-area-format';
import { renderCoverSlide } from '@/domain/building/mobile-im/pdf/slides/cover-slide';
import { renderBuildingOverviewSlide } from '@/domain/building/mobile-im/pdf/slides/building-overview-slide';

describe('Cycle 1 Wave 10 — R6 Closure (T1 DealCard + T2 IM)', () => {
  describe('Wave 10A: T1 DealCard P1 & P2 Closure', () => {
    it('ChatGPT T1-01: strips "전 층" before monthly rent when memo has vacancy or jeonse', () => {
      const ctx = '1층 월세 635만원 렌트프리 1개월, 2층 전세 2억, 3~5층 공실';
      const res = finalizeDealCardCopyLine('전 층 계약 월 임대료 600만원대, 일부 렌트프리', {
        isHeadline: false,
        factContext: ctx,
        posture: 'owner_occupied',
      });
      expect(res.line).not.toContain('전 층');
      expect(res.line).toContain('계약 월 임대료 600만원대');

      const facts = extractMemoStructuredFacts(
        '1층 카페 월세 500만, 2층 사무실 월세 300만, 3층 공실',
      );
      expect(facts.memoSummary ?? '').not.toContain('전 층 계약 월세 합계');
    });

    it('ChatGPT T1-02: preserves same-floor split occupancy ("앞쪽 임차, 뒤쪽 공실") as partial vacancy', () => {
      const memo = '1층 앞쪽 월세 임차·렌트프리 2개월, 뒤쪽 공실, 2층 전세 1억';
      const vac = extractCompactVacancyPhrase(memo, 'value_add');
      expect(vac).toBe('1층 일부 공실, 현황 확인 필요');
    });

    it('ChatGPT T1-03/04/05 & Claude T1-06: accurate redaction chips without 앞쪽/직접/소유주/010/이라고 noise', () => {
      const memo = [
        '1층 앞쪽 별숲제과는 보증금 2,400만 월세 180만',
        '2층 해든스튜디오의 보증금 3천 월세 200만, 3층 새봄공방도 전세 1억',
        '해온누리 스포츠센터 건물, 라온뷰티 사옥이라고, 청운빌딩이라고 함',
        '소유주 직접 연락 010-9912-3456 소유자 확인',
      ].join('\n');
      const chips = extractMemoRedactionChips(memo);
      const tokens = chips.map((c) => c.token);
      expect(tokens).toContain('별숲제과');
      expect(tokens).toContain('해든스튜디오');
      expect(tokens).toContain('새봄공방');
      expect(tokens).toContain('해온누리 스포츠센터');
      expect(tokens).toContain('010-9912-3456');
      expect(tokens).not.toContain('앞쪽');
      expect(tokens).not.toContain('010');
      expect(tokens).not.toContain('직접');
      expect(tokens).not.toContain('소유주');
      expect(tokens).not.toContain('소유자');
      expect(tokens.some((t) => t.endsWith('이라고'))).toBe(false);
    });

    it('Claude T1-01 & T1-04: eliminates duplicate points, replaces ambiguous "명도 확인", and blocks duplicate publish', () => {
      const memo =
        '성수동 912-8 외 1필지, 준공업지역 용적률 400%, 기존 건물 철거 예정, 명도 협의 안 됨 매수인이 해야 함, 건축허가 안 받음, 토지거래허가 확인 필요, 3층 공실';
      const pts = ensureMemoLeaseConstraintsInPoints(
        memo,
        [
          '기존 건물 철거 예정·명도 확인',
          '기존 건물 철거 예정·명도 확인',
          '배후 상권 수요 형성',
        ],
        { posture: 'value_add' },
      );
      const uniq = new Set(pts.map((p) => p.replace(/\s+/g, '')));
      expect(uniq.size).toBe(3);
      expect(pts.join(' ')).not.toMatch(/명도\s*확인(?!\s*필요)/);
      expect(pts.join(' ')).toMatch(/명도\s*미협의·매수인\s*부담|건축허가|토지거래허가|3층\s*공실/);

      const gate = evaluateDealCardPublishContent({
        region: '성동구 성수동',
        use: '신축부지',
        area: '100~200평',
        priceBand: '100억대',
        headline: '성수동 준공업지역 신축부지',
        points: ['기존 건물 철거 예정·명도 협의 필요', '기존 건물 철거 예정·명도 협의 필요', '3층 공실, 현황 확인 필요'],
      });
      expect(gate.ok).toBe(false);
      if (!gate.ok) {
        expect(gate.code).toBe('DUPLICATE_DEALCARD_POINTS');
      }
    });

    it('Claude T1-02: detects "6층은 공실" even when other floors mention 만실', () => {
      const memo = '지상 1~5층 만실, 지상 6층은 공실, 7층 잔금 후 퇴거';
      expect(extractCompactVacancyPhrase(memo, 'owner_occupied')).toBe('6층 공실, 직접 입주 협의');
    });

    it('Claude T1-03: preserves separate jeonse ("전세 별도") and prevents duplicate rent+RF points', () => {
      const memo =
        '1~3층 월세 합계 2,400만(1층 렌트프리 3개월), 보증금 합계 2억 3천(전세 별도), 4층 전세 5억';
      const pts = ensureMemoLeaseConstraintsInPoints(
        memo,
        [
          '계약 월 임대료 2천만원대, 일부 렌트프리 3개월',
          '역세권 배후 상권 입지',
          '계약 월세 합계 2천만원대, 일부 렌트프리',
        ],
        { posture: 'income' },
      );
      expect(pts.some((p) => p.includes('보증금 2억대·전세 5억대 별도'))).toBe(true);
      const rentSlots = pts.filter((p) => /월세|월\s*임대료/.test(p) && !/전세/.test(p));
      expect(rentSlots.length).toBe(1);
    });

    it('Claude T1-05 & T1-09: blocks multi-parcel "단일 필지", scopes 1F anchor, guards strength tags, cleans orphan "도로"', () => {
      const singleParcelLine = finalizeDealCardCopyLine('대지 단일 개발 필지', {
        isHeadline: false,
        factContext: '성수동 912-8 외 1필지 신축부지',
        posture: 'value_add',
      });
      expect(singleParcelLine.line).toBe('');

      const facts = extractMemoStructuredFacts('1층 베이커리 임차 중, 사옥형 빌딩');
      expect(facts.anchorCategory).toBe('카페·식음료');
      expect(facts.anchorCategory).not.toContain('생활편의');

      const tags = getFieldStrengthTagsForPosture(
        'owner_occupied',
        '1층 베이커리 임차 승계, 잔금 후 3개월 내 2~5층 퇴거',
      );
      expect(tags.map((t) => t.id)).not.toContain('own_movein');
      expect(tags.map((t) => t.id)).not.toContain('own_sign');

      const headlineRes = finalizeDealCardCopyLine('성수동 준공업지역 8m 도로 신축부지', {
        isHeadline: true,
        region: '성동구 성수동',
        factContext: '성수동 준공업지역 8m 도로 신축부지',
        posture: 'value_add',
      });
      expect(headlineRes.line).not.toMatch(/\s도로\s신축부지/);
    });

    it('Claude T1-07 & T1-13: client scanner catches inline tenant + duplicate points with accurate Korean josa', () => {
      const violations = scanClientCard4BlindViolations({
        region: '마포구 서교동',
        headline: '서교동 근생 빌딩',
        points: ['2층 한결인쇄에서 전세 사용 중', '역세권 입지', '역세권 입지'],
        memoText: '2층 한결인쇄에서 전세 1억 사용 중',
      });
      expect(violations.some((v) => v.keyword === '한결인쇄' && v.reason.includes('(한결인쇄)가'))).toBe(true);
      expect(violations.some((v) => v.reason.includes('중복'))).toBe(true);

      const serverLeak = findExtractedEntityLeakages(
        [{ text: '청운빌딩 매각', pointIndex: 0 }],
        {
          tenants: [],
          buildingNames: ['청운빌딩'],
          addresses: [],
          ownerContacts: [],
          owners: [],
          roadNames: [],
          exactAmounts: [],
        },
      );
      expect(serverLeak[0]?.reason).toContain('(청운빌딩)이');
    });
  });

  describe('Wave 10B & 10C: T2 IM P0/P1/P2 Closure & Locked Invariants', () => {
    it('ChatGPT T2-01 & Claude T2-03: preserves first-year / end-date rent-free without fabricating "연 N개월"', () => {
      const detail = extractRentFreeDetail('1층 최초 2개월 렌트프리(27년 4월까지)');
      expect(detail.months).toBe(2);
      expect(detail.endDateLabel).toBe('27년 4월까지');
      expect(detail.recurrence).toBe('first_year');
      expect(detail.isOneTime).toBe(true);

      const leases = parseFloorLeasesFromMemo(
        '1층 카페 보증금 1억 월세 700만 최초 2개월 렌트프리(27년 4월까지)\n2층 사무실 보증금 5천 월세 400만',
      );
      const summary = computeRentFreeEffectiveYieldSummary(leases.rows, 770_000, 15_000);
      expect(summary.isOneTimeOrFirstYear).toBe(true);
      expect(summary.yieldRowLabel).toBe('첫해 렌트프리 반영 시');

      const yieldSetRf = computeRentFreeEffectiveYield({
        floorLeases: leases.rows,
        askingPriceKrw: 7_700_000_000,
        depositKrw: 150_000_000,
      });
      expect(yieldSetRf.yieldRowLabel).toBe('첫해 렌트프리 반영 시');
      expect(yieldSetRf.endDateLabel).toBe('27년 4월까지');

      const factInput = {
        address: '서울 영등포구 당산동3가 912-8',
        askingPriceManwon: 770_000,
        landAreaSqm: 137.2,
        gfaSqm: 141.23,
        totalDepositManwon: 15_000,
        totalRentManwon: 1_100,
        rentFreeAnnualDeductionManwon: 1_400,
        rentRollSummary: '1층 카페 월세 700만 최초 2개월 렌트프리(27년 4월까지) / 2층 사무실 월세 400만',
      };
      const sheet = buildAuthoritativeImFactSheet(factInput);
      // Locked invariant: 2-decimal canonical pyeong SSOT (137.20㎡ -> 41.50평 -> 18,554만/평)
      expect(sheet.landPricePerPyeongManwon).toBe(18554);
      expect(sheet.gfaPricePerPyeongManwon).toBe(18024);

      const fallback = buildDeterministicImPointsFallback(factInput, sheet);
      const joined = fallback.map((p) => `${p.title} ${p.body}`).join(' ');
      expect(joined).toContain('27년 4월까지');
      expect(joined).not.toContain('연 2개월');
    });

    it('ChatGPT T2-06: filters generic occupancy tokens ("임대 중", "전세", "미확인") from tenant narratives', () => {
      const sheet = buildAuthoritativeImFactSheet({
        address: '서울 강남구 역삼동 100-1',
        askingPriceManwon: 500_000,
        gfaSqm: 500,
        tenantNames: ['임대 중', '전세', '미확인', '임차 중'],
      });
      expect(sheet.verifiedTenantNames).toEqual([]);
      const pts = buildDeterministicImPointsFallback(
        { address: '서울 강남구 역삼동 100-1', askingPriceManwon: 500_000, gfaSqm: 500 },
        sheet,
      );
      expect(pts.map((p) => p.body).join(' ')).not.toContain('임대 중 업종');
    });

    it('ChatGPT T2-07 & Claude T2-01: unverified location/transit defaults to honest 확인 전 (no 간선도로·버스 연계 보통)', () => {
      const grades = computeLocationFourGrades({ mergedStations: [], hasPoiQueried: true });
      const transit = grades.find((g) => g.key === 'transit');
      expect(transit?.grade).toBe('확인 필요');
      expect(transit?.basis).not.toContain('간선도로·버스 연계');

      const facts = extractPureBuildingFacts({
        buildingId: 'test-bldg',
        address: '서울 영등포구 당산동3가 912-8',
        askingPriceManwon: 770_000,
        landAreaSqm: 137.2,
        totalGrossAreaSqm: 141.23,
      });
      const doc = buildBasicImDocument(facts);
      const locSec = doc.sections.find((s) => s.id === '04_location');
      expect(locSec?.data?.transportAccessibility).toBe('대중교통 확인 전 · 현장 실사 시 확인');
    });

    it('Claude T2-02: parses "관리비 별도" without amount as 별도(미확인) note rather than silent 0', () => {
      const parsed = parseFloorLeasesFromMemo('1층 카페 보증금 1억 월세 500만 관리비 별도');
      expect(parsed.rows[0]?.note).toContain('관리비 별도(미확인)');
    });

    it('Claude T2-04 & ChatGPT T2-08: unverified PDF cover & overview use honest 중개사 제공 and 미등록 copy', () => {
      const coverHtml = renderCoverSlide(
        { title: '당산동3가 빌딩 (77억)', askingPrice: '77억 원' },
        {
          editorialEdition: 'institutional_standard',
          theme: { coverStyle: 'institutional_masses' },
          docno: 'IM-TEST',
          input: { doc: { title: '당산동3가 빌딩' }, enrichment: {} },
          dataMap: {},
        } as any,
      );
      expect(coverHtml).toContain('중개사 제공 · 공적장부 확인 전');
      expect(coverHtml).not.toContain('공적장부·임대차 기준');
      expect(coverHtml).not.toContain('등록 후 자동 반영');

      const ovHtml = renderBuildingOverviewSlide(
        2,
        'OVERVIEW',
        '물건 개요',
        { left: { rows: [] } },
        'IM-TEST',
      );
      expect(ovHtml).toContain('외관 사진 미등록 (현장 확인)');
      expect(ovHtml).not.toContain('외관 사진 등록 대기');
    });

    it('Claude T2-09 & T2-10: preserves YYYY-MM completionDate, roadAddress, and 2-decimal vacant compact area', () => {
      const exact = extractMemoExactAddressAndPrice(
        '영등포구 당산동3가 912-8 외 1필지 (당산로38길 17) 2013년 9월 준공 매매가 77억',
      );
      expect(exact.completionDate).toBe('2013-09');
      expect(exact.roadAddress).toContain('당산로38길 17');

      expect(formatLeaseAreaCompact(304.13, 'sqm')).toBe('304.13㎡');
    });
  });
});
