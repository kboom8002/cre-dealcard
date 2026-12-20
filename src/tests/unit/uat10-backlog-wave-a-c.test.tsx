// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { SlidePreview } from '@/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlidePreview';
import {
  computeLocationFourGrades,
  buildBasicLocationRightData,
} from '@/domain/building/mobile-im/pptx/location-facts-builder';
import { bindBuildingOverviewBasicSpecs } from '@/domain/building/mobile-im/pptx/binder/building-overview-binder';
import { renderRentRollSlide } from '@/domain/building/mobile-im/pdf/slides/rentroll-slide';
import { formatReadableEditionTag } from '@/domain/broker/home-aggregated';
import { buildEightTrendAnalyses } from '@/domain/trends/analysis-engine';
import { MonthlyGlassStatCard } from '@/components/magazine/MonthlyGlassStatCard';

describe('UAT-10 Backlog Wave A ~ Wave C Regressions', () => {
  it('P1-1: computeLocationFourGrades & buildBasicLocationRightData distinguish unqueried POI vs fallback text vs default', () => {
    const unqueried = computeLocationFourGrades({
      mergedStations: [],
      hasPoiQueried: false,
    });
    const walkUnqueried = unqueried.find((g) => g.key === 'walk');
    expect(walkUnqueried?.grade).toBe('확인 필요');
    expect(walkUnqueried?.basis).toBe('역세권 거리 확인 중');

    const withFallback = computeLocationFourGrades({
      mergedStations: [],
      hasPoiQueried: false,
      fallbackTransportText: '강남역 도보 4분 거리 초역세권',
    });
    const walkFallback = withFallback.find((g) => g.key === 'walk');
    expect(walkFallback?.grade).toBe('우수');
    expect(walkFallback?.basis).toContain('강남역');

    const rightUnqueried = buildBasicLocationRightData({
      ssot: { address: '서울특별시 강남구 역삼동' },
    });
    const walkRightUnqueried = rightUnqueried.locationGrades?.find((g: any) => g.key === 'walk');
    expect(walkRightUnqueried?.grade).toBe('확인 필요');

    const queriedEmpty = computeLocationFourGrades({
      mergedStations: [],
      hasPoiQueried: true,
    });
    expect(queriedEmpty.find((g) => g.key === 'walk')?.grade).toBe('보완 필요');
  });

  it('P1-2: SlidePreview light cover renders 2-col photo split and masks building name in blind mode', () => {
    const slide = {
      id: 'cover-1',
      slideIndex: 1,
      dataKey: 'cover',
      kicker: '표지',
      title: '서울 강남구 역삼동 근생빌딩 매각 (THE.PARK빌딩)',
      slideOverrides: {
        title: '서울 강남구 역삼동 근생빌딩 매각 (THE.PARK빌딩)',
        address: '서울특별시 강남구 역삼동 123-45',
        askingPrice: '150억 원',
      },
    } as any;

    const { rerender } = render(
      <ThemeProvider>
        <SlidePreview
          slide={slide}
          totalSlides={10}
          buildingContext={{
            buildingName: 'THE.PARK빌딩',
            ssot_summary: {
              address: '서울특별시 강남구 역삼동 123-45',
              land_area_sqm: 330,
              gross_area_sqm: 1200,
              main_use: '제2종근린생활시설',
            },
            photos: [{ url: 'https://example.com/exterior.jpg', caption: '전면 외관' }],
          }}
        />
      </ThemeProvider>
    );

    expect(screen.getByTestId('studio-light-cover')).toBeTruthy();
    expect(screen.getByTestId('studio-cover-right-panel').querySelector('img')).toBeTruthy();
    expect(screen.getByTestId('studio-cover-title').textContent).toContain('THE.PARK빌딩');
    expect(screen.getByText(/전면 외관/)).toBeTruthy();

    rerender(
      <ThemeProvider>
        <SlidePreview
          slide={slide}
          totalSlides={10}
          disclosurePolicy={{ hideAddressDetail: true, mode: 'blind' }}
          buildingContext={{
            buildingName: 'THE.PARK빌딩',
            ssot_summary: {
              address: '서울특별시 강남구 역삼동 123-45',
              land_area_sqm: 330,
              gross_area_sqm: 1200,
            },
            photos: [{ url: 'https://example.com/exterior.jpg', caption: '전면 외관' }],
          }}
        />
      </ThemeProvider>
    );

    expect(screen.getByTestId('studio-cover-title').textContent).not.toContain('THE.PARK빌딩');
  });

  it('P2-1: formatReadableEditionTag formats ISO week, date, and month edition codes for humans', () => {
    expect(formatReadableEditionTag('W51-2026')).toBe('주간호');
    expect(formatReadableEditionTag('2026-12-19')).toBe('12월 19일 일간호');
    expect(formatReadableEditionTag('2026-12')).toBe('12월 월간호');
    expect(formatReadableEditionTag('2026년 12월 2주차 주간호')).toBe('2026년 12월 2주차 주간호');
    expect(formatReadableEditionTag('')).toBe('');
  });

  it('P2-2: bindBuildingOverviewBasicSpecs deduplicates parking and gross area rows', () => {
    const makeCtx = (posture: string) => ({
      input: {
        doc: { body: { ssot_summary: { address: '서울특별시 강남구 역삼동 100' } } },
        building: {},
      },
      posture,
      layoutCtx: { isV25: false },
      isBasicPreset: true,
      enrichment: {},
      dualAddrForDeck: '서울특별시 강남구 역삼동 100',
      dataMap: {
        building: {
          title: '물건 개요',
          left: {
            rows: [
              ['소재지', '서울특별시 강남구 역삼동 100'],
              ['주차', '3대'],
              ['주차 / 승강기', '0대 / 1대'],
              ['연면적', '1,000㎡ (302.5평)'],
              ['기존 연면적', '1,000㎡ (302.5평)'],
              ['대지면적', '300㎡ (90.8평)'],
              ['총 대지면적', '300㎡ (90.8평)'],
            ],
          },
        },
      },
    }) as any;

    const coreCtx = makeCtx('core_income');
    bindBuildingOverviewBasicSpecs(coreCtx);
    const coreRows: [string, string][] = coreCtx.dataMap.building.left.rows;
    const coreParking = coreRows.filter(([k]) => /주차|승강기/.test(k));
    expect(coreParking).toHaveLength(1);
    expect(coreParking[0][0]).toBe('주차 / 승강기');
    expect(coreParking[0][1]).toContain('0대');
    expect(coreRows.filter(([k]) => /연면적/.test(k))).toEqual([['연면적', '1,000㎡ (302.5평)']]);
    expect(coreRows.filter(([k]) => /대지면적/.test(k))).toEqual([['대지면적', '300㎡ (90.8평)']]);

    const devCtx = makeCtx('development');
    bindBuildingOverviewBasicSpecs(devCtx);
    const devRows: [string, string][] = devCtx.dataMap.building.left.rows;
    expect(devRows.filter(([k]) => /연면적/.test(k))).toEqual([['기존 연면적', '1,000㎡ (302.5평)']]);
  });

  it('P2-3: renderRentRollSlide bottom room summary tile matches footer sumRow[1] room count', () => {
    const html = renderRentRollSlide(
      6,
      'RENT ROLL',
      '임대차 현황',
      {
        tableHead: ['층', '호실/임차인', '전용면적(㎡)', '보증금(만원)', '월임대료(만원)', '비고'],
        tableRows: [
          ['1F', '카페 A', '80', '5,000', '350', ''],
          ['2F', '사무실 B', '100', '4,000', '280', ''],
          ['3F', '공실', '100', '0', '0', ''],
        ],
      },
      'DOC-TEST',
    );
    const footerMatch = html.match(/<tr class="rr-sum-row[^"]*">[\s\S]*?<td class="left">([^<]+)<\/td>/);
    expect(footerMatch).not.toBeNull();
    const expectedSumLabel = footerMatch![1].trim();
    expect(expectedSumLabel).toMatch(/호실/);
    expect(html).toContain(`확인 호실 현황</div>\n                <div style="font-family:var(--font-num);font-size:16px;font-weight:900;color:var(--ink);margin-top:2px;">${expectedSumLabel}</div>`);
  });

  it('P2-4: MonthlyGlassStatCard normalizes lowercase pulse region code gbd to GBD', () => {
    render(
      <MonthlyGlassStatCard
        index={0}
        chart={{
          id: 'chart-gbd',
          regionLabel: 'gbd',
          title: '강남·서초 월별 통건물 실거래 추이',
          subtitle: '2026년 10월 기준',
          unit: '억 원',
          sourceMode: 'public_db',
          points: [
            { label: '9월', value: 500 },
            { label: '10월', value: 650, highlight: true },
          ],
        } as any}
      />
    );
    expect(screen.getByText(/통계 01 · GBD/)).toBeTruthy();
    expect(screen.queryByText(/통계 01 · gbd/)).toBeNull();
  });

  it('P2-5: buildEightTrendAnalyses uses ex-largest total in magazine titles when excludeLargest is true', () => {
    const withLargest = buildEightTrendAnalyses({ regionKey: 'gbd', excludeLargest: false });
    const withoutLargest = buildEightTrendAnalyses({ regionKey: 'gbd', excludeLargest: true });
    const txWith = withLargest.find((d) => d.topicKey === 'tx_concentration')!;
    const txWithout = withoutLargest.find((d) => d.topicKey === 'tx_concentration')!;

    expect(txWith.previews.magazine.buyer.title).not.toContain('(최고가 제외)');
    expect(txWithout.previews.magazine.buyer.title).toContain('(최고가 제외)');
    expect(txWithout.previews.magazine.owner.title).toContain('(최고가 제외)');
    expect(txWithout.previews.magazine.buyer.title).not.toBe(txWith.previews.magazine.buyer.title);
  });

  it('P2-6: modal footer, inbox tabs, anon placeholder, agency width, and IM sidebar version tag guards', () => {
    const preSendSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/broker/deal-card/PreSendConfirmationSheet.tsx'),
      'utf8',
    );
    expect(preSendSrc).toContain('max-h-[90dvh] flex flex-col overflow-hidden');
    expect(preSendSrc).toContain('data-testid="presend-bottom-actions"');
    expect(preSendSrc).toContain('shrink-0 border-t border-slate-200 bg-white');

    const inboxTabsSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx'),
      'utf8',
    );
    expect(inboxTabsSrc).toContain('px-1.5 py-1 text-[13px] font-bold leading-snug whitespace-nowrap');

    const timelineSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/inbox/_components/InboxDispatchTimeline.tsx'),
      'utf8',
    );
    expect(timelineSrc).toContain('예: 열람 흐름 내부 참고 메모');

    const imCardSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/im/_components/ImSlideVisualCard.tsx'),
      'utf8',
    );
    expect(imCardSrc).toContain('max-w-[180px]');

    const imSidebarSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx'),
      'utf8',
    );
    expect(imSidebarSrc).toContain('buildSimpleRowMetaParts');
    expect(imSidebarSrc).toContain('whitespace-nowrap shrink-0');
  });
});
