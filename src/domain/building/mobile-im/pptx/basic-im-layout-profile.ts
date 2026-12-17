/**
 * @file basic-im-layout-profile.ts
 * @description Basic IM 레이아웃 프로파일 ('v2.0' 합의 기본 vs 'v2.5' 포스처 심화) 격리 SSOT.
 *
 * 불변식 I-2:
 *  - 프로파일 지정이 없는 기존 문서와 Core Golden 8종은 항상 'v2.0'으로 해석해 시퀀스를 변경하지 않는다.
 *  - 'v2.5' 포스처 심화 아키타입은 명시적으로 'v2.5' 프로파일이 활성화된 경우에만 활성화한다.
 */

import { isEditorialEditionId, type EditorialEditionId } from './pptx-theme';

export type BasicImLayoutProfile = 'v2.0' | 'v2.5';

/** 임의 입력을 프로파일로 정규화한다. 'v2.0'/'v2.5' 가 아니면 undefined. */
export function normalizeLayoutProfile(raw: unknown): BasicImLayoutProfile | undefined {
  const val = String(raw ?? '').trim();
  return val === 'v2.5' || val === 'v2.0' ? val : undefined;
}

/**
 * 렌더 한 번 동안 고정되는 레이아웃 컨텍스트 (W3).
 * `isV25` 불리언을 여기저기 다시 계산하지 않고 한 번 만든 값을 전달한다.
 * `isV25` 는 Basic 프리셋에서만 참이다 (Pro 덱은 v2.5 포스처 심화 대상이 아님).
 */
export interface ImLayoutContext {
  readonly layoutProfile: BasicImLayoutProfile;
  readonly isV25: boolean;
}

export function buildImLayoutContext(
  layoutProfile: BasicImLayoutProfile | undefined,
  isBasicPreset: boolean,
): ImLayoutContext {
  const profile: BasicImLayoutProfile = layoutProfile ?? 'v2.0';
  return { layoutProfile: profile, isV25: isBasicPreset && profile === 'v2.5' };
}

/**
 * body 에 프로파일을 명시한 사본을 돌려준다. 정식 위치는 `broker_extras.layout_profile`.
 * 호출부가 키 이름(`layoutProfile` vs `layout_profile`)을 직접 쓰다 오타로 프로파일이 무시되는
 * 사고(R17 번들 SSOT 불일치)를 막기 위해, 쓰기는 이 함수로만 한다.
 */
export function withLayoutProfile<T extends Record<string, any>>(
  body: T,
  profile: BasicImLayoutProfile,
): T & { broker_extras: Record<string, any> & { layout_profile: BasicImLayoutProfile } } {
  return {
    ...body,
    broker_extras: { ...(body?.broker_extras ?? {}), layout_profile: profile },
  };
}

export type CanonicalBasicImPosture =
  | 'income'
  | 'owner_occupied'
  | 'development'
  | 'trading'
  | 'operating';

export const V25_POSTURE_DEFAULT_EDITION: Record<CanonicalBasicImPosture, EditorialEditionId> = {
  income: 'institutional_standard',
  owner_occupied: 'heritage_comfort',
  development: 'swiss_minimal_modern',
  trading: 'deal_sheet_compact',
  operating: 'editorial_monograph',
};

export function normalizePostureForLayoutProfile(posture?: string | null): CanonicalBasicImPosture {
  const raw = String(posture ?? '').trim().toLowerCase();
  if (raw === 'owner_occupier' || raw === 'owner') return 'owner_occupied';
  if (raw === 'core_income' || raw === 'value_add') return 'income';
  if (
    raw === 'income' ||
    raw === 'owner_occupied' ||
    raw === 'development' ||
    raw === 'trading' ||
    raw === 'operating'
  ) {
    return raw;
  }
  return 'income';
}

export function resolveBasicImLayoutProfile(
  docBody?: Record<string, any> | null,
  explicit?: BasicImLayoutProfile | string | null,
): BasicImLayoutProfile {
  const candidates = [
    explicit,
    docBody?.broker_extras?.layout_profile,
    docBody?.basic_im_layout_profile,
    docBody?.layout_profile,
  ];
  for (const raw of candidates) {
    const profile = normalizeLayoutProfile(raw);
    if (profile) return profile;
  }
  return 'v2.0';
}

export function resolveV25DefaultEditorialEdition(posture?: string | null): EditorialEditionId {
  return V25_POSTURE_DEFAULT_EDITION[normalizePostureForLayoutProfile(posture)];
}

export function resolveDefaultLayoutProfileForNewDoc(
  posture?: string | null,
): BasicImLayoutProfile {
  return normalizePostureForLayoutProfile(posture) === 'income' ? 'v2.0' : 'v2.5';
}

export function resolveEffectiveEditorialEdition(params: {
  layoutProfile: BasicImLayoutProfile;
  posture?: string | null;
  explicitEdition?: unknown;
  studioThemeEdition?: unknown;
  bodyEdition?: unknown;
  visualPreset?: unknown;
}): EditorialEditionId | undefined {
  const explicitCandidates = [
    params.explicitEdition,
    params.studioThemeEdition,
    params.bodyEdition,
    isEditorialEditionId(params.visualPreset) ? params.visualPreset : undefined,
  ];
  for (const candidate of explicitCandidates) {
    if (isEditorialEditionId(candidate)) {
      return candidate;
    }
  }
  if (params.layoutProfile === 'v2.5') {
    return resolveV25DefaultEditorialEdition(params.posture);
  }
  return undefined;
}
