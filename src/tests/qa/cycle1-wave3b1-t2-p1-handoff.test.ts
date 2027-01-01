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

  it('guards building-overview-binder against cover-title 건물명 and unverified zero elevators', () => {
    const binderSrc = readSrc(
      'src/domain/building/mobile-im/pptx/binder/building-overview-binder.ts',
    );
    expect(binderSrc).toContain('제안서|투자설명서|매각\\s*제안서');
    expect(binderSrc).toContain('rawExplicitBldgName === docTitleTrimmed');
    expect(binderSrc).toContain('br.elevatorCount === 0 || brokerSpecs?.elevator_count === 0');
  });
});
