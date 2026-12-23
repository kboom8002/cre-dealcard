// @vitest-environment jsdom
/**
 * @file src/tests/qa/l9-round3-closure.test.ts
 * @description Wave 7 Regression Suite for L9 Round 3 Spot Confirmation (P04 · P02 · P08)
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import { parseMemoIntoCard4 } from '@/lib/deal-card/memo-pairing';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { buildBasicLandSlideData } from '@/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

describe('Wave 7 Round 3 Closure (P04 · P02 · P08)', () => {
  it('P04-F01: StatutoryDisclosureRecoveryModal fetches /api/broker/profile at most once even without missingLabels prop and removes 발행 stop-word', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        profile: {
          display_name: '최성훈',
          company: '성수법인중개',
          office_reg_number: '11200-2026-00001',
          office_address: '서울시 성동구 성수동2가',
          phone: '02-555-9104',
          representative_name: '',
        },
      }),
    });
    vi.stubGlobal('fetch', fetchSpy);

    const { StatutoryDisclosureRecoveryModal } = await import(
      '@/components/broker/StatutoryDisclosureRecoveryModal'
    );
    render(
      React.createElement(StatutoryDisclosureRecoveryModal, {
        isOpen: true,
        onClose: () => {},
        onCompleted: () => {},
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('home-quick-statutory-setup-card')).toBeTruthy();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const modalText = screen.getByTestId('statutory-recovery-modal').textContent || '';
    expect(modalText).not.toContain('발행');
    expect(modalText).toContain('사무소 법정 정보 확인 후 공개 링크 만들기');

    vi.unstubAllGlobals();
  });

  it('P02-F01/F02/F05: parseFloorLeasesFromMemo + extractPureBuildingFacts + buildBasicImDocument preserves vacant, jeonse, unconfirmed, and rent-free honestly', () => {
    const memo =
      '영등포구 양평동4가 117-3 외 1필지 (117-4 대 68평) 1층(38평) 공실 / 2~3층 보 1.5억 월 880만(연 1개월 렌트프리) / 4~5층 전세 9억';
    const parsed = parseFloorLeasesFromMemo(memo);
    expect(parsed.hasJeonse).toBe(true);
    expect(parsed.hasRentFree).toBe(true);
    expect(parsed.rentFreeMonths).toBe(1);
    expect(parsed.rows.find((r) => r.floor === '1F')?.status).toBe('vacant');
    expect(parsed.rows.find((r) => r.floor === '4F~5F')?.status).toBe('jeonse');

    const facts = extractPureBuildingFacts({
      title: '양평동4가 근생',
      address: '서울 영등포구 양평동4가',
      rent_roll: [
        ...parsed.rows,
        {
          floor: 'B1',
          use: '미확인',
          depositManwon: 0,
          monthlyRentManwon: 0,
          status: 'unconfirmed',
          note: '대장 면적 기반 · 확인 중',
        },
      ],
    });
    expect(facts.rent.units.find((u) => u.floor === '1F')?.status).toBe('vacant');
    expect(facts.rent.units.find((u) => u.floor === '4F~5F')?.status).toBe('jeonse');
    expect(facts.rent.units.find((u) => u.floor === 'B1')?.status).toBe('unconfirmed');
    expect(facts.rent.unconfirmedCount).toBe(1);
    expect(facts.rent.rentFreeSummary).toContain('렌트프리');

    const doc = buildBasicImDocument(facts);
    const rrSec = doc.sections.find((s) => s.id === '06_rentroll');
    const summarySec = doc.sections.find((s) => s.id === '02_summary');
    const b1Row = (rrSec?.data?.rows as any[]).find((r) => r.floor === 'B1');
    const f45Row = (rrSec?.data?.rows as any[]).find((r) => r.floor === '4F~5F');
    const f1Row = (rrSec?.data?.rows as any[]).find((r) => r.floor === '1F');
    expect(b1Row.status).toBe('unconfirmed');
    expect(b1Row.depositManwon).toBeNull();
    expect(f45Row.status).toBe('jeonse');
    expect(f45Row.monthlyRentManwon).toBe(0);
    expect(f1Row.status).toBe('vacant');
    expect(JSON.stringify(summarySec?.data || {})).not.toContain('임대율 100%');
  });

  it('P02-F07: extractPureBuildingFacts excludes synthetic map/cadastral URLs from facts.photos', () => {
    const facts = extractPureBuildingFacts({
      title: '양평동4가 빌딩',
      address: '서울 영등포구 양평동4가',
      photos: [
        { url: '/api/public/map/static?lat=37.53&lng=126.89' },
        { url: '/api/public/map/cadastral?pnu=1156011700101170003' },
      ],
    });
    expect(facts.photos).toHaveLength(0);
  });

  it('P02-F03: buildBasicLandSlideData masks multi-parcel lot numbers under blind disclosure policy', () => {
    const landData = buildBasicLandSlideData({
      body: {
        is_blind: true,
        disclosure_policy: { mode: 'blind', hideAddressDetail: true },
        parcels: [
          { jibun: '양평동4가 117-3', landCategory: '대', areaM2: 300 },
          { jibun: '양평동4가 117-4', landCategory: '대', areaM2: 224.8 },
        ],
      },
    });
    const jibuns = (landData.parcelRows as Array<{ jibun: string }>).map((r) => r.jibun);
    expect(jibuns).toEqual(['필지 1', '필지 2']);
    expect(JSON.stringify(landData.parcelRows)).not.toContain('117-3');
    expect(JSON.stringify(landData.parcelRows)).not.toContain('117-4');
  });

  it('P02-F10 & P08-F04: vacancy hides 만실 chip, remodel+vacancy classifies value_add, and standalone 잔금시 normalizes cleanly', () => {
    const tags = getFieldStrengthTagsForPosture('income', '1층 공실 리모델링 수익 개선');
    expect(tags.some((t) => t.id === 'inc_full')).toBe(false);

    const card4 = parseMemoIntoCard4(
      '영등포구 양평동4가 117-3 근생 리모델링 대상 1층 공실 수익 개선 매매 85억',
    );
    expect(card4.posture).toBe('value_add');

    expect(repairDealCardLine('신사동 잔금시 사옥형 빌딩')).toContain('잔금시 명도');
  });

  it('P08-F01/F05/F06 & P04-F07: static guards confirm no 발행 leak in NewsletterPreviewCard, secondary outline on Step 1 NewsletterPreviewSlot, buildingId cadastral proxy, and Home door subtitle', () => {
    const nlCardSrc = readFileSync(
      join(process.cwd(), 'src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard.tsx'),
      'utf8',
    );
    expect(nlCardSrc).not.toContain('중개사무소 발행 부동산뉴스');
    expect(nlCardSrc).toContain('중개사무소에서 보내드리는 부동산뉴스');

    const nlSlotSrc = readFileSync(
      join(process.cwd(), 'src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot.tsx'),
      'utf8',
    );
    expect(nlSlotSrc).toContain('activeStep !== "send"');
    expect(nlSlotSrc).toContain('border-2 border-[#1E293B]');

    const viewerSrc = readFileSync(
      join(process.cwd(), 'src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx'),
      'utf8',
    );
    expect(viewerSrc).toContain('/api/public/map/cadastral?buildingId=');
    expect(viewerSrc).toContain('mobile-im-rentfree-note');
    expect(viewerSrc).toContain('mobile-im-photos-empty');

    const homeDoorsSrc = readFileSync(
      join(process.cwd(), 'src/app/(broker)/broker/_components/BrokerHome4Doors.tsx'),
      'utf8',
    );
    expect(homeDoorsSrc).toContain('dealcards: "주소 가린 카드"');

    const homeAggSrc = readFileSync(
      join(process.cwd(), 'src/domain/broker/home-aggregated.ts'),
      'utf8',
    );
    expect(homeAggSrc).not.toContain('? "발행됨" : "작업 중"');
    expect(homeAggSrc).toContain('? "고객 공개 중" : "작업 중"');
  });
});
