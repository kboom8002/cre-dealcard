/**
 * @file data-provenance.ts
 * @description W1 — 데이터 출처(합성/조회 전/실조회) 판정과 출처 라벨의 단일 진실 원천(SSOT).
 *
 * 배경: 합성 판정이 pptx-renderer.ts 4곳에 서로 다른 조건식으로 복제돼 있었고,
 * 그 불일치가 R16 `IM-LIVE-06` 슬라이드 5 출처 오표기의 원인 계열이었다.
 * 이제 판정은 {@link resolveDataProvenance} 한 곳, 라벨 문자열은 아래 상수 한 곳에서만 만든다.
 * L0 `H-10` 가드도 같은 상수를 사용해 렌더 라벨과 검사 대상이 어긋나지 않게 한다.
 *
 * 순수 모듈: 다른 도메인 모듈을 import 하지 않는다(순환 의존 방지).
 */

/** 합성 예시 데이터를 나타내는 source 값 (QA 홀드아웃 시드 · 오프라인 렌더). */
export const SYNTHETIC_SOURCE = 'synthetic_sample';

/** 토지 슬라이드 출처 — 실제 공적장부를 조회해 확인한 경우의 기본 라벨. */
export const LIVE_LAND_SOURCE_LABEL = '출처: 토지이음(eum.go.kr) · V-World 공적장부';
/** 토지 슬라이드 출처 — 합성 예시(조회 전). */
export const SYNTHETIC_LAND_SOURCE_LABEL = '출처: 가상 토지정보 예시 (실제 토지이음·V-World 공부 조회 전)';
/** 물건 개요 좌측 부제 — 합성 예시(공부 대조 전). */
export const SYNTHETIC_BUILDING_SUB_LABEL = '제공 자료 기준 (공적장부 원문 대조 전)';
/** 물건 개요 외관 사진 캡션 — 합성 PNG 사용 시. */
export const SYNTHETIC_PHOTO_CAPTION = '외관 예시 이미지 (실사진 등록 전)';

export interface DataProvenance {
  /** 공시지가 이력이 합성 예시인가 (enrichment 우선, body.enrichment 폴백). */
  isSyntheticLandPrice: boolean;
  /** 토지이용계획이 합성 예시인가 (enrichment 또는 body.enrichment). */
  isSyntheticLandUse: boolean;
  /** 토지 슬라이드 출처를 '가상 예시'로 표기해야 하는가 (공시지가 또는 토지이용계획이 합성). */
  isSyntheticLandSource: boolean;
  /** 건축물대장이 연동돼 있는가. */
  hasBuildingRegister: boolean;
  /** 물건 개요(건물) 정보가 합성 예시인가 — 합성 토지 데이터이면서 건축물대장 미연동. */
  isSyntheticBuildingOverview: boolean;
}

type AnyRec = Record<string, any> | null | undefined;

/**
 * 렌더 입력(enrichment, doc.body)에서 데이터 출처 상태를 한 번에 판정한다.
 * @param enrichment BasicIm enrichment 결과 (offline 렌더 시 시드의 offlineEnrichment)
 * @param body       doc.body (영속화된 body.enrichment 폴백 용)
 */
export function resolveDataProvenance(enrichment: AnyRec, body: AnyRec): DataProvenance {
  const lphSource = enrichment?.landPriceHistory?.source ?? body?.enrichment?.landPriceHistory?.source;
  const isSyntheticLandPrice = lphSource === SYNTHETIC_SOURCE;
  const isSyntheticLandUse =
    enrichment?.landUsePlan?.source === SYNTHETIC_SOURCE ||
    body?.enrichment?.landUsePlan?.source === SYNTHETIC_SOURCE;
  const isSyntheticLandSource = isSyntheticLandPrice || isSyntheticLandUse;
  const hasBuildingRegister = Boolean(enrichment?.buildingRegister);
  return {
    isSyntheticLandPrice,
    isSyntheticLandUse,
    isSyntheticLandSource,
    hasBuildingRegister,
    isSyntheticBuildingOverview: isSyntheticLandSource && !hasBuildingRegister,
  };
}
