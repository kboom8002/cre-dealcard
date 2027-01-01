import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveOverviewSpecs } from '@/domain/building/mobile-im/pptx/spec-resolver';
import {
  classifyLeaseRowTriState,
  formatParkingElevatorSpecRow,
  hasVerifiedBuildingRegisterData,
  resolveElevatorSpec,
  resolveLeasedAreaTotal,
  resolveLedgerVerificationState,
  resolvePhotoInventoryState,
  summarizeTriStateOccupancy,
} from '@/domain/building/tri-state-specs';
import {
  selectLeasableRentRollRows,
  selectVacantRentRollRows,
} from '@/domain/building/mobile-im/viewmodel/rentroll-caption-vm';

describe('Cycle 1 Wave 4A — Tri-state domain types SSOT', () => {
  it('resolves elevator specs without fabricating zero on unverified parcels', () => {
    // 1) Verified low-rise register omitting elevatorCount (fetchBuildingRegister behavior for 동교동 189-6)
    const verified0 = resolveElevatorSpec({
      buildingRegister: { totalArea: 426.11, useAprDay: '20190530', floorsAbove: 4 },
      ssotSummary: { parking_count: 3, elevator_count: 0 },
      floorsAbove: 4,
    });
    expect(verified0).toEqual({ status: 'confirmed', count: 0, source: 'ledger_ssot' });
    expect(
      formatParkingElevatorSpecRow({ parkingCount: 3, elevator: verified0, isBlind: false }),
    ).toEqual(['주차 / 승강기', '3대 / 승강기 없음']);
    expect(
      formatParkingElevatorSpecRow({ parkingCount: 3, elevator: verified0, isBlind: true }),
    ).toEqual(['주차 / 승강기', '5대 미만 / 승강기 없음']);

    // 2) Unverified fake parcel where ssot defaulted to 0
    const unverified = resolveElevatorSpec({
      buildingRegister: {},
      ssotSummary: { parking_count: 7, elevator_count: 0 },
      floorsAbove: 5,
    });
    expect(unverified).toEqual({ status: 'unconfirmed' });
    expect(
      formatParkingElevatorSpecRow({ parkingCount: 7, elevator: unverified, isBlind: false }),
    ).toEqual(['주차', '총 7대']);
    expect(
      formatParkingElevatorSpecRow({ parkingCount: 7, elevator: unverified, isBlind: true }),
    ).toEqual(['주차', '약 10대 내외']);

    // 3) Explicit broker 0
    const broker0 = resolveElevatorSpec({
      brokerPhysicalInputs: { elevator_count: 0 },
      ssotSummary: { parking_count: 7, elevator_count: 0 },
    });
    expect(broker0).toEqual({ status: 'confirmed', count: 0, source: 'broker' });

    // 4) Positive elevator count wins over omitted/0 elsewhere
    const pos = resolveElevatorSpec({
      buildingRegister: { totalArea: 900, rideUseElvtCnt: 0 },
      ssotSummary: { elevator_count: 1 },
    });
    expect(pos).toEqual({ status: 'confirmed', count: 1, source: 'ledger_ssot' });
    expect(hasVerifiedBuildingRegisterData({})).toBe(false);
    expect(hasVerifiedBuildingRegisterData({ bcRat: 59.81 })).toBe(true);
  });

  it('classifies ledger verification, photo inventory, and leased area totals honestly', () => {
    expect(
      resolveLedgerVerificationState({
        ledgerApplied: false,
        zoning: '제2종일반주거지역',
        hasLandUsePlan: true,
      }),
    ).toEqual({ status: 'unverified', reason: 'explicitly_unapplied' });

    expect(
      resolveLedgerVerificationState({
        zoning: '공적장부 확인 필요',
        hasLandUsePlan: false,
        hasOfficialLandPrice: false,
      }),
    ).toEqual({ status: 'unverified', reason: 'no_public_data' });

    expect(
      resolveLedgerVerificationState({
        hasBuildingRegister: true,
        zoning: '제2종일반주거지역',
        hasLandUsePlan: true,
        hasOfficialLandPrice: true,
      }),
    ).toEqual({
      status: 'verified',
      hasBuildingRegister: true,
      hasLandUsePlan: true,
      hasOfficialLandPrice: true,
      hasVerifiedComps: false,
    });

    expect(resolvePhotoInventoryState([])).toEqual({ status: 'absent' });
    expect(resolvePhotoInventoryState([{ url: 'https://cdn.example/a.jpg', excluded: true }])).toEqual({
      status: 'absent',
    });
    expect(resolvePhotoInventoryState([{ url: 'https://cdn.example/a.jpg' }])).toEqual({
      status: 'has_photos',
      count: 1,
    });

    expect(
      resolveLeasedAreaTotal([
        { floor: '1F', leasedAreaSqm: '-' },
        { floor: '2F', leasedAreaSqm: '미확인' },
      ]),
    ).toEqual({ status: 'unconfirmed' });

    expect(
      resolveLeasedAreaTotal([
        { floor: '1F', leasedAreaSqm: 65.96 },
        { floor: '2F', leasedAreaSqm: 78.96 },
      ]),
    ).toEqual({ status: 'confirmed', totalSqm: 144.92 });
  });

  it('excludes unconfirmed rows from occupancy denominators across helper and caption VM', () => {
    const objRows = [
      { floor: '1F', status: 'occupied', tenant: '카페' },
      { floor: '2F', status: 'jeonse', tenant: '주택' },
      { floor: '3F', status: 'unconfirmed', tenant: '미확인', lease_state: '임대 여부 미확인' },
      { floor: '4F', status: 'owner', tenant: '자가사용' },
    ];
    expect(classifyLeaseRowTriState(objRows[2])).toBe('unconfirmed');
    expect(summarizeTriStateOccupancy(objRows)).toEqual({
      totalRows: 4,
      leasableCount: 2,
      confirmedCount: 3,
      occupiedCount: 1,
      jeonseCount: 1,
      vacantCount: 0,
      ownerCount: 1,
      unconfirmedCount: 1,
      vacancyPct: 0,
    });

    expect(
      summarizeTriStateOccupancy([{ floor: '1F', lease_state: '임대 여부 미확인' }]).vacancyPct,
    ).toBeNull();

    const tableRows = [
      ['1F', '카페', '임대중'],
      ['2F', '미확인', '임대 여부 미확인'],
      ['3F', '공실', '공실'],
    ];
    expect(selectLeasableRentRollRows(tableRows)).toHaveLength(2);
    expect(selectVacantRentRollRows(tableRows)).toHaveLength(1);
  });

  it('preserves ssot.completion_date, hydrated broker_physical_inputs, and mergedEnrichment buildingRegister (IMP-031)', () => {
    const overview = resolveOverviewSpecs(
      {},
      { completion_date: '2019.05.30', land_area_sqm: 137.2, total_gross_area_sqm: 426.11 },
      {},
      undefined,
      { nowYear: 2027 },
    );
    expect(overview.useAprDay).toBe('2019.05.30');

    const elevFromHydratedBroker = resolveElevatorSpec({
      buildingRegister: null,
      brokerPhysicalInputs: { elevator_count: 0 },
      ssotSummary: { parking_count: 3, elevator_count: 0 },
      floorsAbove: 4,
    });
    expect(elevFromHydratedBroker).toEqual({ status: 'confirmed', count: 0, source: 'broker' });
    expect(
      formatParkingElevatorSpecRow({ parkingCount: 3, elevator: elevFromHydratedBroker, isBlind: false }),
    ).toEqual(['주차 / 승강기', '3대 / 승강기 없음']);

    const qgSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/api/broker/im-lite/quick-generate/route.ts'),
      'utf8',
    );
    expect(qgSrc).toContain('buildingRegister: trustedLiveBuildingRegister');
    expect(qgSrc).toContain('landUsePlan: liveLandUsePlan');

    const fetchImSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(public)/im-lite/[buildingId]/fetch-im-data.ts'),
      'utf8',
    );
    expect(fetchImSrc).toContain('(doc as any).broker_physical_inputs = quickRec.fullDocBody.broker_physical_inputs');
    expect(fetchImSrc).toContain('(mappedResult as any).broker_physical_inputs = document.body.broker_physical_inputs');
  });
});
