import { describe, expect, it } from 'vitest';
import {
  LIVE_LAND_SOURCE_LABEL,
  SYNTHETIC_LAND_SOURCE_LABEL,
  SYNTHETIC_SOURCE,
  resolveDataProvenance,
} from '@/domain/building/mobile-im/pptx/binder/data-provenance';

describe('W1 resolveDataProvenance — 합성/실조회 판정 SSOT', () => {
  it('실조회 데이터(합성 표식 없음)는 어떤 합성 플래그도 켜지 않는다', () => {
    const p = resolveDataProvenance(
      { landPriceHistory: { source: 'molit' }, landUsePlan: { zoningDistrict: '일반상업지역' }, buildingRegister: { platArea: 100 } },
      { enrichment: {} },
    );
    expect(p).toEqual({
      isSyntheticLandPrice: false,
      isSyntheticLandUse: false,
      isSyntheticLandSource: false,
      hasBuildingRegister: true,
      isSyntheticBuildingOverview: false,
    });
  });

  it('토지이용계획만 합성이어도 토지 출처는 합성으로 본다 (R16 IM-LIVE-06: 공시지가 이력 없음)', () => {
    const p = resolveDataProvenance({ landPriceHistory: null, landUsePlan: { source: SYNTHETIC_SOURCE } }, {});
    expect(p.isSyntheticLandPrice).toBe(false);
    expect(p.isSyntheticLandUse).toBe(true);
    expect(p.isSyntheticLandSource).toBe(true);
    expect(p.isSyntheticBuildingOverview).toBe(true);
  });

  it('공시지가 이력만 합성이어도 토지 출처는 합성으로 본다', () => {
    const p = resolveDataProvenance({ landPriceHistory: { source: SYNTHETIC_SOURCE } }, {});
    expect(p.isSyntheticLandPrice).toBe(true);
    expect(p.isSyntheticLandSource).toBe(true);
  });

  it('enrichment 에 없으면 body.enrichment 의 합성 표식으로 폴백한다', () => {
    const p = resolveDataProvenance(
      {},
      { enrichment: { landPriceHistory: { source: SYNTHETIC_SOURCE }, landUsePlan: { source: SYNTHETIC_SOURCE } } },
    );
    expect(p.isSyntheticLandPrice).toBe(true);
    expect(p.isSyntheticLandUse).toBe(true);
  });

  it('enrichment 의 공시지가 source 가 body 폴백보다 우선한다', () => {
    const p = resolveDataProvenance(
      { landPriceHistory: { source: 'molit' } },
      { enrichment: { landPriceHistory: { source: SYNTHETIC_SOURCE } } },
    );
    expect(p.isSyntheticLandPrice).toBe(false);
  });

  it('건축물대장이 연동되면 합성 토지 데이터여도 물건 개요는 합성으로 보지 않는다', () => {
    const p = resolveDataProvenance(
      { landUsePlan: { source: SYNTHETIC_SOURCE }, buildingRegister: { platArea: 100 } },
      {},
    );
    expect(p.isSyntheticLandSource).toBe(true);
    expect(p.hasBuildingRegister).toBe(true);
    expect(p.isSyntheticBuildingOverview).toBe(false);
  });

  it('null/undefined 입력에도 안전하다', () => {
    expect(resolveDataProvenance(null, undefined).isSyntheticLandSource).toBe(false);
    expect(resolveDataProvenance(undefined, null).hasBuildingRegister).toBe(false);
  });

  it('출처 라벨은 L0 H-10 이 구분하는 두 문구를 서로 다르게 유지한다', () => {
    expect(SYNTHETIC_LAND_SOURCE_LABEL).toContain('조회 전');
    expect(LIVE_LAND_SOURCE_LABEL).not.toContain('조회 전');
    expect(LIVE_LAND_SOURCE_LABEL).not.toContain('가상');
  });
});
