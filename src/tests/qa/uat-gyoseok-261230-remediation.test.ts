import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const hoisted = vi.hoisted(() => ({
  serviceClient: null as unknown,
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: vi.fn(() => hoisted.serviceClient),
}));

import {
  cleanBlindPoints,
  findExactAskingPriceLeakages,
  validateBlindPoints,
} from '@/lib/deal-card/blind-guard';
import {
  bandPublicSpecClauseForBlindCard,
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import { validateBlindPriceBand } from '@/lib/deal-card/price-band';
import { extractWorkspaceItemSlots } from '@/lib/flywheel/scrub-revision-diff';
import { resolveCanonicalAssetUse } from '@/lib/deal-card/canonical-summary';
import { consolidateRegisterFloorsForRentRoll } from '@/lib/rent-roll/ledger-floor-reconciler';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { extractValuationFacts } from '@/domain/building/im-core/facts/valuation';
import { buildSsotSummaryAndPptxSections } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import {
  formatDeduplicatedCompLocation,
  isComparablePriceInBand,
} from '@/lib/im-lite/quick-generate/parcel-and-spatial-enricher';
import { assembleBrokerEditionFromEnsemble } from '@/domain/magazine/v10-realtime-assembler';
import type { V10MasterEnsembleRecord } from '@/domain/magazine/v10-ensemble-types';
import { GET as consentReconfirmGet } from '@/app/api/cron/consent-reconfirm-2yr/route';

const MAGOK_MEMO = `마곡 R&D단지 빌딩 매각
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

const BOJEONG_MEMO = `용인시 기흥구 보정동 1323-2
대지 440㎡
연면적 1,230.5㎡
B1 ~ 5F 근생 빌딩
매매가 28억원(건물분 부가세 별도)
보증금 약 3억, 월세 약 850만원(부가세 별도)
만실시 기대수익률 6% 이상 가능
주거지 인접 근린생활시설 수요 양호`;

describe('UAT Seo Gyoseok 2026-12-30 Remediation Regression Suite', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...savedEnv };
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    hoisted.serviceClient = null;
  });

  // A-1: Magok 781-10 real memo -> 0 false-positive 422s, no bare "마곡동 인근", priceBand="200억대"
  it('A-1: Magok R&D memo passes blind-guard with 0 false positives, blocks proper names, and drops "마곡동 인근" filler', () => {
    const parsed = parseMemoIntoCard4(MAGOK_MEMO);
    expect(parsed.priceBand).toBe('200억대');
    expect(validateBlindPriceBand(parsed.priceBand).valid).toBe(true);

    const fieldsToCheck = [
      ...parsed.points,
      parsed.region || '',
      parsed.use || '',
      parsed.headline || '',
      parsed.area || '',
    ];
    const blindRes = validateBlindPoints(fieldsToCheck, {
      region: parsed.region,
      assetType: parsed.use,
    });
    expect(blindRes.violations).toEqual([]);
    expect(blindRes.isValid).toBe(true);
    expect(parsed.points.some((p) => p.trim() === '마곡동 인근')).toBe(false);

    // Generic R&D / district modifiers are allowed
    expect(
      validateBlindPoints(['마곡 R&D단지 빌딩', '마곡 연구용 사옥'], {
        region: '마곡동',
        assetType: '사옥형 빌딩',
      }).isValid,
    ).toBe(true);

    // Real proper building names remain strictly blocked (Constitution §1)
    expect(
      validateBlindPoints(['엘켐텍빌딩', '더파크빌딩'], {
        region: '마곡동',
        assetType: '사옥형 빌딩',
      }).isValid,
    ).toBe(false);
    // Exact single asking price remains blocked (BLIND_PRICE_BAND_INVALID)
    expect(validateBlindPriceBand('200억').valid).toBe(false);
  });

  // A-2: Bojeong-dong deposit "보증금 약 3억" and conditional yield "만실시 기대수익률 6% 이상 가능"
  it('A-2: preserves "보증금 약 3억" without turning into "5억 미만" and blocks bare conditional yield claims', () => {
    expect(findExactAskingPriceLeakages('보증금 약 3억')).toEqual([]);
    const cleaned = cleanBlindPoints(['보증금 약 3억, 월세 약 850만원']);
    expect(cleaned[0]).not.toContain('5억 미만');

    const banded = bandPublicSpecClauseForBlindCard('보증금 약 3억');
    expect(banded).not.toContain('5억 미만');
    expect(banded).toContain('3억대');

    const facts = extractMemoStructuredFacts(BOJEONG_MEMO);
    expect(facts.yieldPct).toBeUndefined();

    const bareYieldLine = finalizeDealCardCopyLine('보정동 연 6% 근생', {
      isHeadline: true,
      region: '기흥구 보정동',
      use: '근린생활시설',
      factContext: BOJEONG_MEMO,
    });
    expect(bareYieldLine.line).toBe('');

    const fillerPoint = finalizeDealCardCopyLine('마곡동 인근', {
      isHeadline: false,
      region: '마곡동',
      use: '사옥형 빌딩',
      factContext: MAGOK_MEMO,
    });
    expect(fillerPoint.line).toBe('');
  });

  // A-3: Confidence 68% false-positive bug (card4.priceBand omitted)
  it('A-3: extractWorkspaceItemSlots reads card4.priceBand so DealCards are not falsely scored 68%', () => {
    const slots = extractWorkspaceItemSlots('dealcard', {
      card4: {
        headline: '마곡동 전층 명도 예정 사옥형 빌딩',
        priceBand: '200억대',
        area: '연면적 1,000평 이상 2,000평 미만',
        points: [
          '자주식 주차 20대 이상',
          '전 층 명도 예정',
          '도보권 지하철 2개(양천향교·발산역)',
        ],
      },
    });
    expect(slots.length).toBeGreaterThanOrEqual(3);
    expect(slots[0].confidencePct).toBeGreaterThanOrEqual(85);
    expect(slots[0].reasons).not.toContain('dealcard_missing_core_spec');
  });

  // B-1: Owner-occupied IM self-contradictions + B1F preservation + negative CoC guard
  it('B-1: owner_occupied IM with all unconfirmed rows never prints "(만실)", "포괄 승계", "0.00%", negative CoC, or "근린생활시설"', () => {
    expect(
      resolveCanonicalAssetUse({ posture: 'owner_occupied' }),
    ).toBe('사옥형 빌딩');

    const scaffold = consolidateRegisterFloorsForRentRoll(
      [
        { floorNo: 2, floorType: '지상', areaSqm: 400, mainPurpose: '연구소' },
        { floorNo: 1, floorType: '지상', areaSqm: 350, mainPurpose: '업무시설' },
        { floorNo: 2, floorType: '지하', areaSqm: 200, mainPurpose: '기타공장' },
      ],
      2,
      2,
    );
    expect(scaffold.map((r) => r.floor)).toEqual(['2F', '1F', 'B1', 'B2']);

    const zeroRentVal = extractValuationFacts(
      20_000_000_000,
      0,
      0,
      0,
      12_000_000_000,
      4.5,
    );
    expect(zeroRentVal.cashOnCashPct).toBeUndefined();

    const mappedFloorLeases = scaffold.map((r) => ({
      floor: r.floor,
      unit_label: r.unit,
      tenant_name: '미확인',
      area_pyeong: 100,
      deposit_manwon: 0,
      rent_manwon: 0,
      lease_end: '-',
      lease_state: '미확인',
      status: 'unconfirmed',
    }));

    const pureFacts = extractPureBuildingFacts({
      id: 'magok-test',
      title: '마곡동 사옥형 빌딩',
      address: '서울 강서구 마곡동',
      posture: 'owner_occupied',
      asking_price_manwon: 2_000_000,
      land_area_sqm: 929,
      gross_floor_area_sqm: 4760,
      zoning: '준공업지역',
      monthly_rent_total_manwon: 0,
      deposit_total_manwon: 0,
      rent_roll: mappedFloorLeases,
    });

    const built = buildSsotSummaryAndPptxSections({
      body: { ledgerApplied: false },
      cleanAddress: '서울 강서구 마곡동',
      resolvedRoadAddress: '',
      resolvedJibunAddress: '서울 강서구 마곡동',
      resolvedPnu: '',
      resolvedAllPnus: [],
      resolvedCoords: undefined,
      resolvedTitle: '마곡동 사옥형 빌딩 제안서',
      canonicalUse: '사옥형 빌딩',
      derivedRegion: '마곡동',
      priceNum: 2_000_000,
      exactEokDisplay: '200억 원',
      effectiveMonthlyRentManwon: 0,
      effectiveDepositManwon: 0,
      totalMaintManwon: 0,
      effectiveLandSqm: 929,
      effectiveGfaSqm: 4760,
      resolvedSizeSignal: '연면적 4,760㎡ (1,440평)',
      effectiveZoning: '준공업지역',
      resolvedLandCategory: '대',
      effectiveCompletionDate: '',
      effectiveFloorsAbove: 7,
      effectiveFloorsBelow: 2,
      rawBcrPct: 0,
      bcrPct: 0,
      rawFarPct: 0,
      farPct: 0,
      bcrMaxPct: 0,
      farMaxPct: 0,
      bcrFarIsStatutoryLimit: false,
      parkingSpaces: 24,
      elevators: 1,
      rawMainPurposeInput: '업무시설',
      effectiveOfficialLandPriceWonSqm: 0,
      resolvedParcels: undefined,
      vacancyPct: 0,
      capRatePct: 0,
      grossYieldPct: 0,
      handoverNote: '',
      closingLine: undefined,
      legacyPosture: 'owner_occupied',
      existingSsot: undefined,
      existingEnrichment: undefined,
      facts: pureFacts,
      mappedFloorLeases,
      defaultPoints: ['전층 명도 예정', '자주식 주차 24대', '양천향교·발산역 도보권'],
      liveLocationPoi: null,
      memoStationName: '',
      memoStationWalkMin: 0,
      defaultComps: [],
      liveDbComps: [
        {
          location: formatDeduplicatedCompLocation('강서구', '마곡동', '강서구 마곡동 7**'),
          dealDate: '2026-07-20',
          buildingUse: '교육연구',
          transactionPriceManwon: 9_200,
          gfaPerPyManwon: 1_077,
        },
      ],
      parsedExtras: undefined,
    });

    expect(built.ssotSummary.asset_type).toBe('사옥형 빌딩');
    expect(built.ssotSummary.vacancy_signal).not.toContain('만실');
    const leaseSec = built.pptxSections.find((s) => s.section_type === 'lease_status');
    expect(leaseSec?.markdown).not.toContain('(만실)');
    const incomeSec = built.pptxSections.find((s) => s.section_type === 'income_analysis');
    expect(incomeSec?.markdown).toContain('산출 대기');
    expect(incomeSec?.markdown).not.toContain('0.00% / 0.00%');
    const riskSec = built.pptxSections.find((s) => s.section_type === 'risk_check');
    expect(riskSec?.markdown).not.toContain('포괄 승계');
    expect(riskSec?.markdown).not.toContain('현 임대차 승계');
    const compSec = built.pptxSections.find((s) => s.section_type === 'comparable_analysis');
    expect(compSec?.markdown).toContain('강서구 마곡동 7**');
    expect(compSec?.markdown).not.toContain('강서구 마곡동 강서구 마곡동');
    expect(compSec?.markdown).toContain('9,200만 원');
    expect(compSec?.markdown).not.toContain('0.92억');
  });

  // B-2: Comp deduplication & micro-comp outlier filtering
  it('B-2: deduplicates district/dong prefix and filters micro-outlier comps for >=10억 buildings', () => {
    expect(
      formatDeduplicatedCompLocation('강서구', '마곡동', '강서구 마곡동 7**'),
    ).toBe('강서구 마곡동 7**');
    expect(
      formatDeduplicatedCompLocation('강서구', '마곡동', '7**'),
    ).toBe('강서구 마곡동 7**');

    // 28억 (280,000 만원) subject rejects 0.92억 (9,200), 1억 (10,000), 1.51억 (15,100)
    expect(isComparablePriceInBand(9_200, 280_000)).toBe(false);
    expect(isComparablePriceInBand(10_000, 280_000)).toBe(false);
    expect(isComparablePriceInBand(15_100, 280_000)).toBe(false);
    expect(isComparablePriceInBand(210_000, 280_000)).toBe(true);

    // 200억 (2,000,000 만원) subject accepts 190억 & 230억
    expect(isComparablePriceInBand(1_900_000, 2_000_000)).toBe(true);
    expect(isComparablePriceInBand(2_300_000, 2_000_000)).toBe(true);
  });

  // C-1: Weekly thin 1-card / 1-bullet ensemble supplemented by verified sibling ensembles
  it('C-1: supplements thin 1-card weekly v11.5 ensemble with verified multi-region/seoul_all cards and bullets', () => {
    const baseCard = {
      id: 'evt-gbd-1',
      eventClusterId: 'clu-gbd-1',
      channel: 'real_estate' as const,
      memoTone: 'amber' as const,
      title: '신논현역 애플 강남 빌딩, 전액 현금 거래로 팔렸다',
      brief: '애플 강남이 입점한 신논현역 앞 빌딩이 2,550억 원에 전액 현금 거래로 매각 추진 중인 것으로 알려졌습니다. 대지 619평 규모로 인근 중소형 매물과는 비교군이 다릅니다.',
      sources: ['매일경제', '한국경제'],
      v115: {
        zoneABody: '애플 강남이 입점한 신논현역 앞 빌딩이 2,550억 원에 전액 현금 거래로 매각 추진 중인 것으로 알려졌습니다. 대지 619평 규모로 인근 중소형 매물과는 비교군이 다릅니다.',
        zoneBPoint: '대지 규모와 임차 안정성을 함께 비교해 보십시오.',
        kpiItems: [{ label: '거래 규모', value: '2,550억 원' }],
      },
    };
    const mapoSupp = {
      id: 'evt-mapo-1',
      eventClusterId: 'clu-mapo-1',
      channel: 'commercial_trend' as const,
      memoTone: 'mint' as const,
      title: '홍대 상권 매출 33%, 해외 발급 카드로 결제',
      brief: '홍대 상권의 외국인 카드 결제 비중이 33%로 집계되며 서울 주요 상권 가운데 높은 수준을 기록했습니다. 관광객 소비 회복이 1층 리테일 임차 수요를 뒷받침하고 있습니다.',
      sources: ['한국경제', '서울경제'],
      v115: {
        zoneABody: '홍대 상권의 외국인 카드 결제 비중이 33%로 집계되며 서울 주요 상권 가운데 높은 수준을 기록했습니다. 관광객 소비 회복이 1층 리테일 임차 수요를 뒷받침하고 있습니다.',
        zoneBPoint: '외국인 매출 비중이 높은 업종 구성을 함께 점검해 보십시오.',
        kpiItems: [{ label: '해외카드 비중', value: '33%' }],
      },
    };
    const seoulSupp = {
      id: 'evt-ybd-1',
      eventClusterId: 'clu-ybd-1',
      channel: 'economy_finance' as const,
      memoTone: 'sky' as const,
      title: '영등포 업무권역 대형 오피스, 리파이낸싱 수요 확대',
      brief: '영등포 업무권역 오피스 자산의 만기 도래 물량이 늘면서 시중은행과 보험사 간 리파이낸싱 금리 조건 경쟁이 이어지고 있습니다. 조달 금리 추이를 함께 살펴봐야 합니다.',
      sources: ['한국경제', '머니투데이'],
      v115: {
        zoneABody: '영등포 업무권역 오피스 자산의 만기 도래 물량이 늘면서 시중은행과 보험사 간 리파이낸싱 금리 조건 경쟁이 이어지고 있습니다. 조달 금리 추이를 함께 살펴봐야 합니다.',
        zoneBPoint: '담보대출 만기와 금리 조건을 먼저 비교해 보십시오.',
        kpiItems: [],
      },
    };

    const thinEnsemble: V10MasterEnsembleRecord = {
      id: 'ens-w53-gbd',
      cadence: 'weekly',
      periodKey: 'W53-2026',
      regionKey: 'gbd',
      audienceRole: 'buyer',
      toneStance: 'neutral',
      headline: '신논현역 애플 강남 빌딩, 전액 현금 거래로 팔렸다',
      alternativeHeadlines: [],
      briefingBullets: ['대지 619평 규모 신논현역 거래로 비교군이 갈립니다.'],
      defaultAtomIds: [],
      unitIssuesSnapshot: [baseCard as any],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext: '{"engine":"v11.5"}',
      qualityStatus: 'verified',
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: '2026-12-28T15:49:41.313Z',
    };

    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble: thinEnsemble,
      atomPool: [],
      preferredRegions: ['강남·서초', '마포·홍대'],
      supplementalUnitIssuesSnapshots: [mapoSupp as any, seoulSupp as any],
    });

    expect(assembled.unitIssues.length).toBeGreaterThanOrEqual(2);
    expect(assembled.unitIssues[0].id).toBe('evt-gbd-1');
    const briefingLines = assembled.briefingBody.split('\n').filter(Boolean);
    expect(briefingLines.length).toBeGreaterThanOrEqual(2);
    expect(assembled.meta.s0Violations).toBe(0);
  });

  // C-2: consent-reconfirm-2yr cron must NOT lose `this` on SupabaseClient.prototype.from
  it('C-2: consent-reconfirm-2yr keeps `this` bound on supabase.from (no "reading rest" 500)', async () => {
    process.env.CRON_SECRET = 'test-cron-secret-261230';

    class ClassBasedSupabaseClient {
      rest = {
        execute: () => ({ data: [], error: null }),
      };

      from(table: string) {
        // Mirrors @supabase/supabase-js: accessing `this.rest` throws if detached!
        const restClient = this.rest;
        if (!restClient) {
          throw new TypeError("Cannot read properties of undefined (reading 'rest')");
        }
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          lt: () => chain,
          or: () => chain,
          order: () => chain,
          range: () => Promise.resolve(table === 'magazine_cron_runs' ? { data: [], error: null } : restClient.execute()),
          limit: () => Promise.resolve(table === 'magazine_cron_runs' ? { data: [], error: null } : restClient.execute()),
          in: () => Promise.resolve({ data: [], error: null }),
          insert: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(restClient.execute()).then(resolve, reject),
        };
        return chain;
      }
    }

    hoisted.serviceClient = new ClassBasedSupabaseClient();

    const req = new NextRequest('https://www.credeal.net/api/cron/consent-reconfirm-2yr', {
      method: 'GET',
      headers: {
        authorization: 'Bearer test-cron-secret-261230',
      },
    });
    const res = await consentReconfirmGet(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
  });

  // D-1: daily thin-edition (1 card) supplements ONLY seoul_all; >=2-card daily stays strictly single-region
  it('D-1: daily edition with 1 card appends seoul_all supplemental to reach 2 cards + 2 bullets, while >=2-card daily does not append', () => {
    const baseCard = {
      id: 'evt-ybd-1',
      eventClusterId: 'ev-ybd-1',
      channel: '거래',
      title: '여의도 오피스 리파이낸싱 수요 확대',
      brief: '여의도 권역 오피스 담보대출 만기 도래 물량이 늘며 대주단 간 금리 조건 경쟁이 이어지고 있습니다.',
      sources: ['한국경제'],
      v115: {
        zoneABody: '여의도 권역 오피스 담보대출 만기 도래 물량이 늘며 대주단 간 금리 조건 경쟁이 이어지고 있습니다.',
        zoneBPoint: '만기 연장 시 금리 조건과 담보인정비율 변동을 확인해 보십시오.',
        kpiItems: [],
      },
    };
    const seoulSupp = {
      id: 'evt-seoul-1',
      eventClusterId: 'ev-seoul-1',
      channel: '금리',
      title: '시중은행 상업용 담보대출 금리 하락세 지속',
      brief: '서울 핵심 권역 빌딩 담보대출 금리가 전월 대비 소폭 내려가며 매수 검토 문의가 늘고 있습니다.',
      sources: ['머니투데이'],
      v115: {
        zoneABody: '서울 핵심 권역 빌딩 담보대출 금리가 전월 대비 소폭 내려가며 매수 검토 문의가 늘고 있습니다.',
        zoneBPoint: '자기자본 대비 이자 부담을 재산정해 보십시오.',
        kpiItems: [],
      },
    };
    const secondYbdCard = {
      id: 'evt-ybd-2',
      eventClusterId: 'ev-ybd-2',
      channel: '도시계획',
      title: '여의도 금융중심지 지구단위계획 재정비 추진',
      brief: '서울시가 여의도 금융중심지 일대 용적률 완화 기준을 포함한 지구단위계획 재정비를 검토하고 있습니다.',
      sources: ['매일경제'],
      v115: {
        zoneABody: '서울시가 여의도 금융중심지 일대 용적률 완화 기준을 포함한 지구단위계획 재정비를 검토하고 있습니다.',
        zoneBPoint: '필지별 허용 용적률 상한을 확인해 보십시오.',
        kpiItems: [],
      },
    };

    const thinDaily: V10MasterEnsembleRecord = {
      id: 'ens-daily-ybd-thin',
      cadence: 'daily',
      periodKey: '2026-12-30',
      regionKey: 'ybd',
      audienceRole: 'buyer',
      toneStance: 'neutral',
      headline: '여의도 오피스 리파이낸싱 수요 확대',
      alternativeHeadlines: [],
      briefingBullets: ['여의도 오피스 담보대출 만기 도래 물량이 늘고 있습니다.'],
      defaultAtomIds: [],
      unitIssuesSnapshot: [baseCard as any],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext: '{"engine":"v11.5"}',
      qualityStatus: 'verified',
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: '2026-12-30T00:00:00.000Z',
    };

    const assembledThin = assembleBrokerEditionFromEnsemble({
      ensemble: thinDaily,
      atomPool: [],
      preferredRegions: ['여의도·영등포'],
      supplementalUnitIssuesSnapshots: [seoulSupp as any],
    });
    expect(assembledThin.unitIssues).toHaveLength(2);
    expect(assembledThin.unitIssues.map((u) => u.id)).toEqual(['evt-ybd-1', 'evt-seoul-1']);
    expect(assembledThin.briefingBody.split('\n').filter(Boolean).length).toBeGreaterThanOrEqual(2);

    const normalDaily: V10MasterEnsembleRecord = {
      ...thinDaily,
      id: 'ens-daily-ybd-normal',
      unitIssuesSnapshot: [baseCard as any, secondYbdCard as any],
    };
    const assembledNormal = assembleBrokerEditionFromEnsemble({
      ensemble: normalDaily,
      atomPool: [],
      preferredRegions: ['여의도·영등포'],
      supplementalUnitIssuesSnapshots: [seoulSupp as any],
    });
    expect(assembledNormal.unitIssues).toHaveLength(2);
    expect(assembledNormal.unitIssues.map((u) => u.id)).toEqual(['evt-ybd-1', 'evt-ybd-2']);
  });
});
