import { describe, expect, it } from 'vitest';
import {
  extractMemoExactAddressAndPrice,
  sumMemoMonthlyRentManwon,
  sumMemoDepositExcludingJeonseManwon,
  ensureMemoLeaseConstraintsInPoints,
} from '@/lib/deal-card/memo-pairing';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { cleanBlindPoints } from '@/lib/deal-card/blind-guard';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import { extractMemoRedactionChips } from '@/lib/deal-card/memo-redaction-chips';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { computeRentFreeEffectiveYieldSummary } from '@/lib/rent-roll/summarize-contracts';
import { reconcileImMemoLlmWithRegex } from '@/lib/im-lite/llm-im-memo-extractor';
import { resolveBrokerCopyAndDefaultPoints } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import {
  hasStaleFinancialHighlight,
  refreshStaleFinancialHighlights,
} from '@/domain/building/mobile-im/highlight-number-parity';
import { synthesizeLandUseConfirmFromSnapshot } from '@/lib/external/land-use-api';
import { splitHighlightHierarchy } from '@/domain/building/mobile-im/pptx/archetypes/a02-stat-grid';
import { buildLeadSentence } from '@/domain/building/mobile-im/pptx/summary-highlights';
import { renderRentRollSlide } from '@/domain/building/mobile-im/pdf/slides/rentroll-slide';
import { buildBasicImSlides } from '@/app/(broker)/broker/w/im/_components/im-workspace-types';

describe('Cycle 1 Wave 11 (R7 Full Closure — T1/T2 P0 & P1 Permanent Regression Suite)', () => {
  it('T1 P0 (ChatGPT T1-01): isolates management fee from monthly rent sum and hard-blocks 1,900만원대 leak on 1,817만원 memo', () => {
    const memo =
      '강남구 논현동 998-1 임대수익형, 매매가 77억, 보증금 총 2억 2,000만(전세 포함), 월세 1,817만원, 관리비 월 124만원 별도, 1층 렌트프리 2개월 잔여.';
    expect(sumMemoMonthlyRentManwon(memo).totalMonthlyRentManwon).toBe(1817);

    const blocked = evaluateDealCardPublishContent(
      {
        headline: '논현동 수익형 빌딩',
        points: [
          '월 임대료 1,900만원대·일부 공실',
          '보증금 2억대·전세 포함·일부 렌트프리 2개월',
          '승강기 보유',
        ],
        area: '연면적 100~200평',
      },
      { memoText: memo },
    );
    expect(blocked.ok).toBe(false);
    expect(
      (blocked.violations ?? []).some((v) => /월\s*임대료|월세/.test(`${v.keyword} ${v.reason}`)),
    ).toBe(true);

    const allowed = evaluateDealCardPublishContent(
      {
        headline: '논현동 수익형 빌딩',
        points: [
          '월 임대료 1,800만원대·일부 공실',
          '보증금 2억대·전세 포함·일부 렌트프리 2개월',
          '승강기 보유',
        ],
        area: '연면적 100~200평',
      },
      { memoText: memo },
    );
    expect(allowed.ok).toBe(true);
  });

  it('T1 P1 (Claude T1-01~04, ChatGPT T1-02~06): preserves multi-floor vacancy, separate jeonse, litigation/permit constraints, and strips ungrounded 생활편의', () => {
    const ownerMemo =
      '강남구 역삼동 998-2 사옥형 180억. 1층 카페 보증금 3억 2천, 2층 통공실, 3층 부분공실, 4층 전세 2억 별도, 5~8층 소유주 직접 사용, 명도 소송 중, 렌트프리 3개월 잔여.';
    expect(sumMemoDepositExcludingJeonseManwon(ownerMemo)).toBe(32000);

    const constrainedOwner = ensureMemoLeaseConstraintsInPoints(
      ownerMemo,
      ['자주식 주차 5대 이상 확보', '식음료·생활편의 업종 입점', '강남권 배후 입지'],
      { posture: 'owner_occupied' },
    );
    const joinedOwner = constrainedOwner.join(' | ');
    expect(joinedOwner).toContain('2층 전체·3층 일부 공실');
    expect(joinedOwner).toMatch(/소송/);
    expect(joinedOwner).toContain('보증금 3억대·전세 2억대 별도');

    const devMemo =
      '마포구 서교동 998-3 신축 개발용 110억, 대지 150평, 철거 후 신축 검토 중, 건축심의 접수 전, 인허가 미확정, 임차인 명도 미확정, 렌트프리 3개월 잔여.';
    const constrainedDev = ensureMemoLeaseConstraintsInPoints(
      devMemo,
      ['신축 개발 검토 부지', '자주식 주차 5대 이상 확보', '상권 입지'],
      { posture: 'value_add' },
    );
    const joinedDev = constrainedDev.join(' | ');
    expect(joinedDev).toMatch(/인허가\s*미확정|건축심의/);
    expect(joinedDev).toMatch(/3개월/);

    const finalized = finalizeDealCardCopyLine('식음료·생활편의 업종 입점', {
      factContext: '1층 다온별제과 영업 중',
      memoText: '1층 다온별제과 영업 중',
      posture: 'income',
    });
    expect(finalized.line).not.toContain('생활편의');
  });

  it('T1 P2 (Claude T1-06~11): preserves date in blind-guard, 태권도/owner chips, excludes B1 스포츠센터, and hides unagreed eviction tag', () => {
    const cleaned = cleanBlindPoints(['렌트프리 27년 3월까지 적용', '보증금 2억대']);
    expect(cleaned[0]).toBe('렌트프리 27년 3월까지 적용');
    expect(cleaned[0]).not.toContain('인근');

    const chipMemo =
      '소유자 이정숙 소유. B1 스포츠센터 공실. 1층 청솔결헬스 월 300만, 2층 마루당구장 월 250만, 3층 별하태권도 보 5천/월 200만, 명도 소송 중.';
    const chips = extractMemoRedactionChips(chipMemo);
    const vals = chips.map((c) => c.token);
    expect(vals).toContain('별하태권도');
    expect(vals).not.toContain('별하태권');
    expect(vals).toContain('청솔결헬스');
    expect(vals).toContain('마루당구장');
    expect(vals).toContain('이정숙');
    expect(vals.some((v) => /B1\s*스포츠센터/.test(v))).toBe(false);

    const tags = getFieldStrengthTagsForPosture('owner_occupied', { memoText: chipMemo });
    expect(tags.some((t) => /희망\s*층\s*명도/.test(t.text))).toBe(false);
  });

  it('T2 P0 (Claude T2-01 & T2-05): parses end-date-only 1-time rent-free and prevents brand name truncation (포레결짐)', () => {
    const memo =
      '1층 52평 포레결짐 보 3,000/월 420만, 렌트프리 2027년 3월 31일까지 1회성\n2층 48평 블루오션치과 보 5,000/월 500만';
    const parsed = parseFloorLeasesFromMemo(memo);
    const row1 = parsed.rows.find((r) => r.floor === '1F');
    expect(row1).toBeDefined();
    expect(row1?.tenantName).toBe('포레결짐');
    expect(row1?.rentFreeMonths).toBeGreaterThanOrEqual(1);
    expect(row1?.note || '').toContain('2027년 3월 31일까지');
    expect(row1?.note || '').toContain('1회');

    // Simulate an LLM response that truncated '포레결짐' -> '포레결' and dropped rent-free
    const reconciled = reconcileImMemoLlmWithRegex({
      memoText: memo,
      llm: {
        address: '서울 마포구 서교동 998-1',
        buildingName: null,
        posture: 'income',
        askingPriceManwon: 800000,
        totalLandAreaSqm: 150,
        gfaSqm: 400,
        zoning: '제2종일반주거지역',
        completionDate: null,
        floorsAbove: 2,
        floorsBelow: 0,
        parkingSpaces: null,
        elevators: null,
        handoverNote: null,
        parcels: [],
        floorLeases: [
          {
            floor: '1F',
            unit: null,
            lease_state: '임대중',
            is_vacant: false,
            tenant_name: '포레결',
            tenant_type: '헬스',
            area_sqm: 171.9,
            deposit_manwon: 3000,
            rent_manwon: 420,
            mgmt_fee_manwon: null,
            rent_free_months: null,
            rent_free_recurrence: null,
            rent_free_end_date: null,
            lease_expiry: null,
            note: null,
          },
        ],
      } as any,
      regexExtracted: extractMemoExactAddressAndPrice('서울 마포구 서교동 998-1 매매가 80억 대지 150㎡ 연면적 400㎡ 제2종일반주거지역'),
      regexLeases: parsed,
    });
    const out1 = reconciled.leases.rows.find((r) => r.floor === '1F');
    expect(out1?.tenantName).toBe('포레결짐');
    expect(out1?.rentFreeMonths).toBeGreaterThanOrEqual(1);
    expect(out1?.note || '').toContain('2027년 3월 31일까지');
  });

  it('T2 P0 (ChatGPT T2-01/02 & Claude T2-02): distinguishes mixed 1-time + annual rent-free into 1st-year vs 2nd-year steady-state yield and repairs mislabeled highlights', () => {
    const rows = [
      {
        floor: '1F',
        tenantName: '약국',
        depositManwon: 10000,
        monthlyRentManwon: 800,
        rentFreeMonths: 2,
        rentFreeRecurrence: 'one_time',
        note: '렌트프리 2개월(2027-02-28 종료)',
      },
      {
        floor: '2F',
        tenantName: '치과',
        depositManwon: 10000,
        monthlyRentManwon: 600,
        rentFreeMonths: 1,
        rentFreeRecurrence: 'annual',
        note: '매년 1개월 렌트프리',
      },
    ];
    const summary = computeRentFreeEffectiveYieldSummary(rows, 1000000, 20000);
    expect(summary.hasRentFree).toBe(true);
    expect(summary.isOneTimeOrFirstYear).toBe(true);
    expect(summary.hasMixedRecurrence).toBe(true);
    expect(summary.yieldRowLabel).toBe('첫해 렌트프리 반영 시');
    expect(summary.firstYearDeductionManwon).toBe(2200);
    expect(summary.steadyStateAnnualDeductionManwon).toBe(600);
    expect(summary.effectiveYieldPct).toBeCloseTo(1.49, 2);
    expect(summary.steadyStateYieldPct).toBeCloseTo(1.65, 2);

    const copyRes = resolveBrokerCopyAndDefaultPoints({
      body: {},
      posture: 'core_income',
      brokerExtras: undefined,
      derivedRegion: '강남구 역삼동',
      totalMonthlyRentManwon: 1400,
      effectiveMonthlyRentManwon: 1400,
      effectiveDepositManwon: 20000,
      effectiveLandSqm: 200,
      effectiveGfaSqm: 600,
      priceNum: 1000000,
      safeRentRoll: rows,
    });
    expect(copyRes.defaultPoints[1]).toContain('첫해 2,200만 원 차감');
    expect(copyRes.defaultPoints[1]).toContain('첫해 렌트프리 반영 시 1.49%');
    expect(copyRes.defaultPoints[1]).toContain('2년차부터 1.65%');
    expect(copyRes.defaultPoints[1]).not.toContain('연 2,200만 원 차감');

    const staleInput = [
      {
        headline: '보증금 2억 · 월세 1,400만 원',
        brief: '1F 연 2개월·2F 연 1개월 렌트프리(연 2,200만 원 차감) 반영 시 1.49%입니다.',
      },
    ];
    const facts = {
      askingPriceManwon: 1000000,
      totalDepositManwon: 20000,
      totalRentManwon: 1400,
      calculatedYield: 1.71,
      rentFreeAnnualDeductionManwon: 2200,
      rentFreeAdjustedYieldPct: 1.49,
      rentFreeIsOneTimeOrFirstYear: true,
      rentFreeHasMixedRecurrence: true,
      steadyStateYieldPct: 1.65,
    };
    expect(hasStaleFinancialHighlight(staleInput, facts)).toBe(true);
    const refreshed = refreshStaleFinancialHighlights(staleInput, facts);
    expect(refreshed[0].brief).toContain('첫해 2,200만 원 차감');
    expect(refreshed[0].brief).not.toContain('연 2,200만 원 차감');
  });

  it('T2 P1 (ChatGPT T2-04 & Claude T2-08/10/11/12/16): blocks unverified 도시지역, fixes Slide 2 dash split, hybrid owner lead, 8-slide owner deck, and PDF rent-free cards + 자가 unit count', () => {
    const landUse = synthesizeLandUseConfirmFromSnapshot(
      undefined,
      { zoning: '공적장부 확인 필요' },
      undefined,
    );
    expect(landUse.nationalLaw).toBe('공적장부 확인 필요');
    expect(landUse.nationalLaw).not.toContain('도시지역');

    const split = splitHighlightHierarchy(
      '약국 · 치과 · 필라테스 층별 임차 — 층별 우량 업종이 입점해 있습니다.',
    );
    expect(split.head).toBe('약국 · 치과 · 필라테스 층별 임차');

    const hybridLead = buildLeadSentence({
      posture: 'owner_occupied',
      areaSignal: '서울 강남구 역삼동',
      assetType: '',
      lease: { totalUnits: 5, leasedUnits: 3, vacantUnits: 1, ownerUseUnits: 1 },
    });
    expect(hybridLead).not.toContain('단독 사옥용 업무시설');
    expect(hybridLead).toContain('일부 층 임차 중');

    const ownerSlides = buildBasicImSlides({
      cleanCoverTitle: '역삼동 사옥 제안서',
      address: '서울 강남구 역삼동 998-1',
      askingPriceManwon: 2100000,
      postureKoreanLabel: '사옥용',
      calculatedYield: 0,
      totalRentManwon: 0,
      totalDepositManwon: 0,
      axiosHighlights: [],
      gfaSqm: '600',
      completionDate: '2020-05',
      rentRollLength: 2,
      landAreaSqm: '200',
      zoning: '제3종일반주거지역',
      handoverNote: '잔금 시 협의',
      brokerageName: '테스트중개',
      brokerName: '홍길동',
      brokerPhone: '02-555-0000',
      rentRoll: [
        { id: 'r1', floor: '1F', unit: '', use: '카페', tenantName: '카페', status: 'occupied', depositManwon: 5000, monthlyRentManwon: 400, maintenanceManwon: 0, leaseExpiry: '' },
        { id: 'r2', floor: '2F', unit: '', use: '자가사용', tenantName: '자가사용', status: 'owner', depositManwon: 0, monthlyRentManwon: 0, maintenanceManwon: 0, leaseExpiry: '' },
      ],
      expectedRentRollLength: 0,
      photoEntries: [],
    });
    expect(ownerSlides.length).toBe(8);
    expect(ownerSlides.some((s) => s.id === '07')).toBe(false);

    const pdfHtml = renderRentRollSlide(
      6,
      'RENT ROLL',
      '층별 임대차 현황',
      {
        tableHead: ['층', '임차인', '용도', '임대면적(㎡)', '보증금', '월임대료', '관리비', '월합계', '만기일', '비고'],
        tableRows: [
          ['1F', '카페', '카페', '100.00', '5,000', '400', '50', '450', '2028.05', ''],
          ['2F', '치과', '치과', '100.00', '5,000', '500', '50', '550', '2028.06', ''],
          ['3F', '법무법인', '사무실', '100.00', '20,000', '0 (전세)', '30', '30', '2028.07', '전세'],
          ['4F', '공실', '공실', '100.00', '-', '-', '-', '-', '-', ''],
          ['5F', '자가사용', '사옥', '100.00', '-', '-', '-', '-', '-', '자가사용'],
        ],
        leaseConditionCards: [
          {
            title: '무상임대(렌트프리) 조건 확인',
            body: '1층 1회 2개월(2027년 3월 31일까지) 렌트프리 (첫해 일회성 800만 원 차감 반영)',
          },
        ],
      },
      'TEST-01',
    );
    expect(pdfHtml).toContain('5개 호실(임대 3·공실 1·자가 1)');
    expect(pdfHtml).toContain('무상임대(렌트프리) 조건 확인');
    expect(pdfHtml).toContain('첫해 일회성 800만 원 차감 반영');
  });
});
