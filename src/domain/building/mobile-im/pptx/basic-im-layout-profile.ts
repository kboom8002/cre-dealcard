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
    const val = String(raw ?? '').trim();
    if (val === 'v2.5') return 'v2.5';
    if (val === 'v2.0') return 'v2.0';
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
