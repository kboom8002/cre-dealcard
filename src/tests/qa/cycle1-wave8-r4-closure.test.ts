import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMemoRedactionChips } from '@/lib/deal-card/memo-redaction-chips';
import {
  buildRedactionChipsWithEntities,
  findExtractedEntityLeakages,
  mergePrivateEntities,
} from '@/lib/deal-card/private-entity-extractor';
import {
  applyLlmMemoFactsToDealCard,
  type LlmMemoStructuredFacts,
} from '@/lib/deal-card/llm-memo-facts-extractor';
import { parseMemoIntoCard4 } from '@/lib/deal-card/memo-pairing';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import {
  hasStaleFinancialHighlight,
  refreshStaleFinancialHighlights,
} from '@/domain/building/mobile-im/highlight-number-parity';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { normalizeLeaseOccupancyFields } from '@/domain/building/mobile-im/lease-vacancy';
import { normalizeTextParsedRentRoll } from '@/lib/rentroll/text-parse-normalize';
import { reconcileImMemoLlmWithRegex } from '@/lib/im-lite/llm-im-memo-extractor';
import { formatParkingElevatorSpecRow } from '@/domain/building/tri-state-specs';
import {
  formatNonInflatingBlindParking,
  maskBlindHighlightSpecProse,
} from '@/domain/building/mobile-im/disclosure-policy';
import { projectImDisplaySnapshot } from '@/domain/building/mobile-im/im-snapshot-projector';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import { renderLandSlide } from '@/domain/building/mobile-im/pdf/slides/land-slide';
import type { Card4Data } from '@/lib/deal-card/card4-schema';

const EMPTY_CARD4: Card4Data = {
  region: '마포구 서교동',
  use: '',
  priceBand: '70억대',
  points: ['', '', ''],
};

describe('Cycle 1 Wave 8 (IMP-043..048) — R4 Closure + Case B Structural Upgrade', () => {
  describe('T1 — Entity Extraction, UI Chip SSOT, and Strict JSON Facts Reconciler', () => {
    it('extracts corporate-prefix tenants, spaced proper facilities, owners, and blocks leaks', () => {
      const memo =
        '3~5층은 ㈜누리온텍이 쓰고 있고, 1층은 모루베이커리에서 영업 중. 건물주 이영숙, 한결브랜드사옥, 별하온 스포츠센터. 4층 절반은 보증금 1억.';
      const chips = extractMemoRedactionChips(memo);
      const byToken = new Map(chips.map((c) => [c.token, c.kind]));
      expect(byToken.get('절반')).toBeUndefined();
      expect(byToken.get('이영숙')).toBe('owner');
      expect(byToken.get('한결브랜드사옥')).toBe('building');
      expect(chips.some((c) => c.kind === 'building' && c.token.includes('별하온'))).toBe(true);

      const merged = mergePrivateEntities(memo, {
        tenants: ['달빛아틀리에'],
      });
      expect(merged.tenants).toEqual(expect.arrayContaining(['누리온텍', '모루베이커리', '달빛아틀리에']));
      expect(merged.tenants).not.toContain('절반');

      const uiChips = buildRedactionChipsWithEntities(memo, merged);
      expect(uiChips.some((c) => c.kind === 'tenant' && c.token === '달빛아틀리에')).toBe(true);

      const leaks = findExtractedEntityLeakages(
        [{ text: '1층 모루베이커리에서 운영, 누리온텍이 사용', pointIndex: 0 }],
        merged,
      );
      expect(leaks.length).toBeGreaterThanOrEqual(2);
    });

    it('applies LLM structured facts with fail-closed grounding guards', () => {
      const memo =
        '망원동 2필지 대지 163.8평 용적률 200% 철거 예정, 보증금 총 8억 3,500만, 2층 58평 공실, 매년 렌트프리 2개월, 성수역 5분';
      const base: Card4Data = {
        ...EMPTY_CARD4,
        posture: 'owner_occupied',
        use: '사옥형 빌딩',
        headline: '성수역 도보 5분 빌딩',
        points: [
          '2층 일부 공실, 직접 입주 협의',
          '보증금 6억대·전세 포함·일부 렌트프리 2개월',
          '업종 기반 배후 상권',
        ],
      };
      const llmFacts: LlmMemoStructuredFacts = {
        posture: 'value_add',
        use: '신축·개발 부지',
        askingPriceManwon: 770_000,
        landAreaSqm: null,
        landAreaPyeong: 163.8,
        gfaSqm: null,
        gfaPyeong: null,
        explicitTotalDepositManwon: 83_500,
        explicitTotalMonthlyRentManwon: null,
        currentMonthlyRentManwon: null,
        hasJeonse: true,
        rentFree: { months: 2, recurrence: 'annual', scope: 'partial', endDateText: null },
        vacancies: [{ floor: '2층', scope: 'full_floor' }],
        constraints: {
          evictionUnagreed: false,
          demolitionPlanned: true,
          demolitionUnconfirmed: false,
          buyerEvictionBurden: false,
          tenantSuccessionNote: null,
          handoverNote: null,
        },
        station: { name: '성수역', minutes: 5, hasExplicitWalkWord: false },
      };

      const reconciled = applyLlmMemoFactsToDealCard({
        slotMapped: base,
        llmFacts,
        rawMemoText: memo,
      });

      expect(reconciled.posture).toBe('value_add');
      expect(reconciled.use).toBe('신축·개발 부지');
      expect(reconciled.landAreaPyung).toBe(163.8);
      expect(reconciled.headline).toBe('성수역 5분 빌딩');
      expect(reconciled.points.join(' ')).toContain('보증금 8억대');
      expect(reconciled.points.join(' ')).toContain('매년 2개월');
      expect(reconciled.points.join(' ')).not.toContain('일부 공실');
      expect(reconciled.points.join(' ')).toContain('철거 예정');
    });

    it('drops empty currency bands, abstract filler, and keeps dev site use out of income fallback', () => {
      const emptyBand = finalizeDealCardCopyLine('렌트프리 종료 후 월 임대료 원대', {
        isHeadline: false,
        factContext: '월세 780만원',
      });
      expect(emptyBand.line).toBe('');

      const abstractFiller = finalizeDealCardCopyLine('식음료·생활편의 업종 임차 구성', {
        isHeadline: false,
        factContext: '1층 카페',
      });
      expect(abstractFiller.line).toBe('');

      const devParsed = parseMemoIntoCard4(
        '성동구 성수동 철거 예정 신축 개발용 부지, 1층 카페 영업 중, 매매가 90억, 대지 150평',
        EMPTY_CARD4,
      );
      expect(devParsed.use).toBe('신축부지');
    });
  });

  describe('T2 — Stale Highlight Refresh, Unconfirmed First-Class State, and Case B LLM Reconciler', () => {
    it('detects and refreshes stale financial highlights after rent-roll edits', () => {
      const stale = [
        {
          headline: '보증금 7,000만 원 · 월 임대료 0원',
          brief: '레버리지 전 실투자금은 76억 3,000만 원이며 산출 대기 상태입니다.',
          tone: 'amber',
        },
      ];
      const liveSummary = {
        askingPriceManwon: 770_000,
        totalDepositManwon: 22_000,
        totalRentManwon: 1_817,
        calculatedYield: 2.91,
        capRatePct: 2.83,
        expectedYieldPct: 0,
        expectedRentManwon: 0,
        expectedDepositManwon: 0,
        rentFreeAnnualDeductionManwon: 2_734,
        rentFreeAdjustedYieldPct: 2.55,
      };
      expect(hasStaleFinancialHighlight(stale, liveSummary)).toBe(true);
      const refreshed = refreshStaleFinancialHighlights(stale, liveSummary);
      const joined = refreshed.map((h) => `${h.headline} ${h.brief}`).join(' ');
      expect(joined).toContain('2억 2,000만 원');
      expect(joined).toContain('1,817만 원');
      expect(joined).not.toContain('산출 대기');
    });

    it('splits period-delimited clauses cleanly without leaking building specs into tenant names', () => {
      const parsed = parseFloorLeasesFromMemo(
        '1층 카페 보 5,000만 월 350만. 2009년 준공 지상5층 주차 3대 매매가 77억.',
      );
      const badRow = parsed.rows.find((r) => /2009|준공|주차|매매가/.test(`${r.floor} ${r.tenantName || ''}`));
      expect(badRow).toBeUndefined();
    });

    it('preserves 미확인 lease_state as first-class state and reconciles LLM multi-parcel output', () => {
      const norm = normalizeLeaseOccupancyFields({
        floor: '4F',
        lease_state: '미확인',
        is_vacant: true,
        tenant_name: '임대 여부 미확인',
        deposit_manwon: 0,
        rent_manwon: 0,
      });
      expect(norm.lease_state).toBe('미확인');
      expect(norm.is_vacant).toBe(false);

      const textRoll = normalizeTextParsedRentRoll({
        floorLeases: [
          { floor: '1F', lease_state: '임대중', deposit_manwon: 10_000, rent_manwon: 800, is_vacant: false },
          { floor: '4F', lease_state: '미확인', deposit_manwon: 0, rent_manwon: 0, is_vacant: false },
        ],
        monthlyRent: 0,
        totalDeposit: 0,
        mgmtFeeTotal: 0,
        vacancyPct: 0,
      });
      expect(textRoll.floorLeases.find((r) => r.floor === '4F')?.lease_state).toBe('미확인');
      expect(textRoll.monthlyRent).toBe(800);
      expect(textRoll.vacancyPct).toBe(0);

      const reconciled = reconcileImMemoLlmWithRegex({
        llm: {
          parcels: [
            { jibun: '동교동 987-81', areaSqm: 150.31, landCategory: '대', officialPricePerM2: null },
            { jibun: '동교동 987-82', areaSqm: 97.62, landCategory: '대', officialPricePerM2: null },
          ],
          totalLandAreaSqm: 247.93,
          totalGfaSqm: 500,
          askingPriceManwon: 800_000,
          floorsAbove: null,
          floorsBelow: null,
          parkingCount: 3,
          elevatorCount: null,
          completionYear: 2019,
          zoning: '제2종일반주거지역',
          buildingName: null,
          floorLeases: [
            {
              floor: '4F',
              lease_state: '미확인',
              is_vacant: false,
              deposit_manwon: 0,
              rent_manwon: 0,
            },
          ],
        },
        regexExtracted: {},
        regexLeases: {
          rows: [
            {
              id: 'rx-1',
              floor: '1F',
              unit: '',
              use: '카페',
              depositManwon: 10_000,
              monthlyRentManwon: 800,
              maintenanceManwon: 0,
              leaseExpiry: '',
              status: 'occupied',
            },
          ],
          totalDepositManwon: 10_000,
          totalMonthlyRentManwon: 800,
          hasJeonse: false,
          hasRentFree: false,
        },
      });
      expect(reconciled.parcels).toHaveLength(2);
      expect(reconciled.parcels[0].areaM2).toBe(150.31);
      expect(reconciled.parcels[1].areaM2).toBe(97.62);
      expect(reconciled.floorsAbove).toBeUndefined();
      expect(reconciled.floorsBelow).toBeUndefined();
      expect(reconciled.leases.rows.find((r) => r.floor === '4F')?.status).toBe('unconfirmed');
      expect(reconciled.leases.rows.find((r) => r.floor === '1F')?.status).toBe('occupied');
    });
  });

  describe('T2 — Non-Inflating Blind Parking, ImDisplaySnapshot Parity, and PDF/UI Guards', () => {
    it('uses non-inflating lower bounds for blind parking and masks 차량 N대 수용 prose', () => {
      expect(formatNonInflatingBlindParking(3)).toBe('5대 미만');
      expect(formatNonInflatingBlindParking(7)).toBe('5대 이상');
      expect(formatNonInflatingBlindParking(12)).toBe('10대 이상');
      expect(
        formatParkingElevatorSpecRow({
          parkingCount: 12,
          elevator: { status: 'confirmed', count: 1, source: 'broker' },
          isBlind: true,
        }),
      ).toEqual(['주차 / 승강기', '10대 이상 / 1대']);

      const masked = maskBlindHighlightSpecProse(
        '2019년 준공이며 차량 3대를 수용하는 구성입니다. 주차 12대 확보.',
      );
      expect(masked).toContain('2010년대 후반 사용승인');
      expect(masked).toContain('차량 5대 미만');
      expect(masked).toContain('주차 10대 이상');
      expect(masked).not.toContain('차량 3대');
      expect(masked).not.toContain('주차 12대');
    });

    it('keeps blind Slide 2/3 asking price & unit price range aligned with ImDisplaySnapshot', () => {
      const docBody = {
        address: '서울특별시 마포구 서교동 998-1',
        asking_price_manwon: 965_000,
        parcels: [
          { jibun: '서교동 998-1', areaM2: 120, officialPricePerM2: 10_000_000 },
          { jibun: '서교동 998-2', areaM2: 80 },
        ],
        ssot_summary: {
          address: '서울특별시 마포구 서교동 998-1',
          asking_price_manwon: 965_000,
          land_area_sqm: 200,
          total_gross_area_sqm: 600,
          parking_count: 7,
          completion_year: 2019,
        },
        disclosure_policy: {
          hideAddressDetail: true,
          hideTenantNames: true,
          hideBuildingName: true,
          hideOwnerContact: true,
        },
      };
      const snap = projectImDisplaySnapshot(docBody, 'blind');
      expect(snap.askingPriceManwon).toBe(965_000);
      expect(snap.officialLandPriceLabel).toBe('개별공시지가 (대표 필지)');

      const dataMap: Record<string, unknown> = {
        summary: {
          metrics: [
            { label: '매매 희망가', value: '96억 5,000만 원', sub: '' },
            { label: '토지 평당가', value: '15,950만 원/평', sub: '' },
          ],
          keyPoints: ['차량 3대를 수용하는 구성입니다.'],
        },
        building: {
          priceTable: { label: '매매가', value: '96억 5,000만 원' },
          priceTable2: { label: '평당가', value: '15,950만 원/평' },
          left: { rows: [['주차', '7대']] },
        },
      };
      applyImDisclosurePolicyToDeck(
        dataMap,
        docBody.disclosure_policy,
        docBody,
      );
      const maskedSum = dataMap.summary as any;
      const maskedBldg = dataMap.building as any;
      expect(maskedSum.metrics[1].value).toBe(snap.unitPrice.landDisplay);
      expect(maskedBldg.priceTable2.value).toContain(snap.unitPrice.landDisplay);
      expect(maskedBldg.left.rows[0][1]).toBe('주차 5대 이상');
      expect(maskedSum.keyPoints[0]).toContain('차량 5대 미만');
    });

    it('renders preformatted areaText on vector PDF land slide and uses honest photo=0 title', () => {
      const html = renderLandSlide(
        5,
        '토지',
        '토지 현황',
        {
          isBlind: false,
          overviewRows: [['소재지', '마포구 동교동 987-81']],
          parcelRows: [
            { jibun: '동교동 987-81', jimok: '대', areaText: '150.31㎡' },
            { jibun: '동교동 987-82', jimok: '대', areaText: '97.62㎡' },
          ],
        },
        'DOC-1',
      );
      expect(html).toContain('150.31㎡');
      expect(html).toContain('97.62㎡');

      const wsTypesSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/app/(broker)/broker/w/im/_components/im-workspace-types.ts'),
        'utf8',
      );
      expect(wsTypesSrc).toContain('현장 실사 체크리스트 (사진 미등록)');

      const imPreviewSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx'),
        'utf8',
      );
      expect(imPreviewSrc).toContain('maskBlindHighlightSpecProse(');
    });
  });
});
