import { describe, expect, it } from 'vitest';
import { projectImDisplaySnapshot } from '@/domain/building/mobile-im/im-snapshot-projector';
import { buildBasicImSlideDefaults } from '@/domain/building/pptx-studio/studio-service';

describe('Cycle 1 Wave 4B-2 — Single IM display snapshot projector SSOT', () => {
  const sampleDoc = {
    address: '서울특별시 마포구 동교동 998-31, 998-32',
    asking_price_manwon: 2_150_000,
    parcels: [{ jibun: '998-31' }, { jibun: '998-32' }],
    ssot_summary: {
      address: '서울특별시 마포구 동교동 998-31, 998-32',
      asking_price_manwon: 2_150_000,
      land_area_sqm: 618.37,
      total_gross_area_sqm: 2146.58,
      total_deposit_manwon: 105_000,
      monthly_rent_total_krw: 36_000_000,
      completion_date: '2019-05-30',
      floors_above: 5,
      floors_below: 1,
      parking_count: 14,
      elevator_count: 1,
      parcel_count: 2,
      zoning: '제2종일반주거지역',
    },
    enrichment: {
      buildingRegister: {
        platArea: 618.37,
        totalArea: 2146.58,
        useAprDay: '20190530',
        floorsAbove: 5,
        floorsBelow: 1,
        bcRat: 55.2,
        vlRat: 220.4,
      },
      landUsePlan: {
        zoningDistrict: '제2종일반주거지역',
      },
    },
    floor_leases: [
      { floor: '1F', status: 'occupied', tenant: '카페', leasedAreaSqm: '-' },
      { floor: '2F', status: 'unconfirmed', tenant: '미확인', lease_state: '임대 여부 미확인', leasedAreaSqm: '-' },
      { floor: '3F', status: 'vacant', tenant: '공실', leasedAreaSqm: '-' },
    ],
    photos: [],
  };

  it('guarantees 0-won land unit price parity between snapshot projector and Studio service', () => {
    const snap = projectImDisplaySnapshot(sampleDoc, 'detailed');
    const studioDefaults = buildBasicImSlideDefaults('테스트 빌딩', sampleDoc);

    expect(snap.landArea.sqm).toBe(618.37);
    expect(snap.landArea.display).toBe('618.37㎡ (187.1평)');
    expect(snap.grossArea.display).toBe('2,146.58㎡ (649.3평)');
    expect(snap.unitPrice.landPerPyeongManwon).toBe(11_494);
    expect(String(studioDefaults.overview?.landUnitPrice || '')).toContain('11,494');
    expect(snap.occupancy.unconfirmedCount).toBe(1);
    expect(snap.occupancy.leasableCount).toBe(2);
    expect(snap.occupancy.vacancyPct).toBe(50);
    expect(snap.leasedAreaTotal).toEqual({ status: 'unconfirmed' });
    expect(snap.photoInventory).toEqual({ status: 'absent' });
    expect(snap.stabilizedYieldPct).toBeNull();
  });

  it('enforces blind masking, zero net unit price, decade approval, and clean dong address', () => {
    const blindSnap = projectImDisplaySnapshot(sampleDoc, 'blind');
    expect(blindSnap.disclosureScopeLabel).toBe('동 단위 비공개');
    expect(blindSnap.unitPrice.netLandPerPyeongManwon).toBeNull();
    expect(blindSnap.landArea.display).not.toContain('618.37');
    expect(blindSnap.grossArea.display).not.toContain('2,146.58');
    expect(blindSnap.approvalDateDisplay).toBe('2010년대 후반');
    expect(blindSnap.addressDisplay).not.toMatch(/998-31|998-32|,\s*외|\(\s*,/);
    expect(blindSnap.parkingElevatorRow).toEqual(['주차 / 승강기', '약 15대 내외 / 1대']);
  });
});
