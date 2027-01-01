import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMemoExactAddressAndPrice } from '@/lib/deal-card/memo-pairing';
import {
  buildOccupancyCaption,
  selectLeasableRentRollRows,
  selectVacantRentRollRows,
} from '@/domain/building/mobile-im/viewmodel/rentroll-caption-vm';
import { buildGalleryFallbackViewModel } from '@/domain/building/mobile-im/viewmodel/gallery-vm';
import { bindBuildingOverviewBasicSpecs } from '@/domain/building/mobile-im/pptx/binder/building-overview-binder';
import type { DeckBuildContext } from '@/domain/building/mobile-im/pptx/binder/deck-build-context';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Cycle 1 Wave 3-B1 — T2 P1 handoff, unconfirmed vacancy & gallery/buildingName honesty', () => {
  it('extracts multi-parcel lots, summed land area, elevator count, and full approval date', () => {
    const memo = [
      '서울 마포구 동교동 998-31, 998-32 매매 215억',
      '대지 402.15+216.22㎡',
      '사용승인일 2019년 5월 30일',
      '주차 7대 / 엘리베이터 1대',
    ].join('\n');
    const extracted = extractMemoExactAddressAndPrice(memo);
    expect(extracted.extraParcelLots).toEqual(['998-31', '998-32']);
    expect(extracted.landAreaSqm).toBeCloseTo(618.37, 2);
    expect(extracted.elevatorCount).toBe(1);
    expect(extracted.completionDate).toBe('2019-05-30');
    expect(extracted.completionYear).toBe(2019);

    const noElevMention = extractMemoExactAddressAndPrice('마포구 동교동 998-31 매매 77억 주차 7대');
    expect(noElevMention.elevatorCount).toBeUndefined();

    const explicitZeroElev = extractMemoExactAddressAndPrice('마포구 동교동 998-31 승강기 없음 주차 5대');
    expect(explicitZeroElev.elevatorCount).toBe(0);
  });

  it('excludes unconfirmed rows from both leasable and vacant counts so vacancy rate is never fabricated', () => {
    const rows = [
      ['1F', '카페', '임대중', '50', '10000', '500'],
      ['2F', '의원', '임대중', '60', '10000', '600'],
      ['3F', '미확인', '임대 여부 미확인', '-', '-', '-'],
      ['4F', '주택', '전세', '40', '10000', '0'],
      ['5F', '사무실', '임대중', '60', '8000', '400'],
    ];
    const leasable = selectLeasableRentRollRows(rows);
    const vacant = selectVacantRentRollRows(leasable);
    expect(leasable).toHaveLength(4);
    expect(vacant).toHaveLength(0);
    expect(
      buildOccupancyCaption({ leasableRows: leasable, vacantRows: vacant, leaseAreaColIdx: 3, isV25: false }),
    ).toBe('');
  });

  it('never promises NDA photo delivery when 0 photos were uploaded in blind mode', () => {
    const vm0 = buildGalleryFallbackViewModel({ isBlind: true, hasUploadedPhotos: false });
    expect(vm0.headline).not.toContain('비밀유지계약 체결 후 별도 제공합니다');
    expect(vm0.headline).toContain('등록되지 않았으며');

    const vmOwner0 = buildGalleryFallbackViewModel({
      isBlind: true,
      hasUploadedPhotos: false,
      posture: 'owner_occupied',
    });
    expect(vmOwner0.headline).not.toContain('비밀유지계약 체결 후 별도 제공');

    const vmHidden = buildGalleryFallbackViewModel({ isBlind: true, hasUploadedPhotos: true });
    expect(vmHidden.headline).toContain('비밀유지계약 체결 후 별도 제공합니다');
  });

  it('guards building-overview-binder against cover-title 건물명 and differentiates verified vs unverified zero elevators', () => {
    const binderSrc = readSrc(
      'src/domain/building/mobile-im/pptx/binder/building-overview-binder.ts',
    );
    expect(binderSrc).toContain('제안서|투자설명서|매각\\s*제안서');
    expect(binderSrc).toContain('rawExplicitBldgName === docTitleTrimmed');

    const runBinder = (opts: {
      enrichment: Record<string, unknown>;
      docBody: Record<string, unknown>;
      initialRows: [string, string][];
    }) => {
      const dataMap: Record<string, any> = {
        building: {
          title: '물건 개요',
          content: '',
          tables: [],
          metrics: {},
          left: { sub: '', rows: opts.initialRows.map(([k, v]) => [k, v]) },
        },
      };
      const ctx = {
        input: {
          doc: {
            id: 'doc-test',
            title: '테스트 제안서',
            body: opts.docBody,
          },
          building: {},
          core: { physical: {} },
        },
        theme: { presetId: 'credeal_basic' },
        posture: 'income',
        layoutCtx: { isV25: true },
        isBasicPreset: true,
        enrichment: opts.enrichment,
        dualAddrForDeck: { twoLine: '' },
        dataMap,
        warnings: [],
      } as unknown as DeckBuildContext;
      bindBuildingOverviewBasicSpecs(ctx);
      return dataMap.building.left.rows as [string, string][];
    };

    // 1) Verified real building register (<6F) with omitted elevatorCount (as returned by fetchBuildingRegister)
    const verifiedZeroRows = runBinder({
      enrichment: {
        buildingRegister: {
          totalArea: 426.11,
          platArea: 137.2,
          useAprDay: '20190530',
          floorsAbove: 4,
          floorsBelow: 2,
          bcRat: 59.81,
          vlRat: 189.69,
        },
      },
      docBody: {
        ssot_summary: { parking_count: 3, elevator_count: 0 },
      },
      initialRows: [['주차', '총 3대']],
    });
    expect(verifiedZeroRows).toContainEqual(['주차 / 승강기', '3대 / 승강기 없음']);
    expect(verifiedZeroRows.some(([, v]) => v.includes('2019.05.30'))).toBe(true);

    // 2) Unverified fake parcel with no buildingRegister and no explicit broker input
    const unverifiedRows = runBinder({
      enrichment: {},
      docBody: {
        ssot_summary: { parking_count: 7, elevator_count: 0 },
      },
      initialRows: [['주차', '총 7대']],
    });
    expect(unverifiedRows).toContainEqual(['주차', '총 7대']);
    expect(unverifiedRows.some(([, v]) => v.includes('승강기 없음'))).toBe(false);

    // 3) Unverified parcel with explicit broker_physical_inputs.elevator_count === 0
    const explicitZeroRows = runBinder({
      enrichment: {},
      docBody: {
        ssot_summary: { parking_count: 7, elevator_count: 0 },
        broker_physical_inputs: { elevator_count: 0 },
      },
      initialRows: [['주차', '총 7대']],
    });
    expect(explicitZeroRows).toContainEqual(['주차 / 승강기', '7대 / 승강기 없음']);
  });
});
