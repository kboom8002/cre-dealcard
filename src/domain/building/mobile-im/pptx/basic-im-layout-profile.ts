/**
 * @file basic-im-layout-profile.ts
 * @description Basic IM 레이아웃 프로파일 ('v2.0' 합의 기본 vs 'v2.5' 포스처 심화) 격리 SSOT.
 *
 * 불변식 I-2:
 *  - 프로파일 지정이 없는 기존 문서와 Core Golden 8종은 항상 'v2.0'으로 해석해 시퀀스를 변경하지 않는다.
 *  - 'v2.5' 포스처 심화 아키타입은 명시적으로 'v2.5' 프로파일이 활성화된 경우에만 활성화한다.
 */

export type BasicImLayoutProfile = 'v2.0' | 'v2.5';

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
