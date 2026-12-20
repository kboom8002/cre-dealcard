/**
 * src/domain/magazine/license-kind.ts — 클라이언트/서버 공용 자산 권원 타입 & 순수 추론 헬퍼
 *
 * `publish-rights-gate.ts`가 `quality-gate` → `llm-guard` → `llm-client` → `record-replay(fs)`를
 * 참조하므로, 클라이언트 컴포넌트에서는 이 순수 모듈만 import해 브라우저 번들 `fs` 누수를 막는다.
 */

export type AssetLicenseKind =
  | 'public_stat_open'
  | 'gov_notice_fact'
  | 'kogl_type4_restricted'
  | 'publisher_contracted'
  | 'publisher_link_only'
  | 'synthetic_training'
  | 'curated_static_fallback';

function asStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function inferAssetLicenseKind(item: Record<string, unknown>): AssetLicenseKind | null {
  const explicit = asStr(item.licenseKind || item.license_kind || item.rightsKind);
  if (
    explicit === 'public_stat_open' ||
    explicit === 'gov_notice_fact' ||
    explicit === 'kogl_type4_restricted' ||
    explicit === 'publisher_contracted' ||
    explicit === 'publisher_link_only' ||
    explicit === 'synthetic_training' ||
    explicit === 'curated_static_fallback'
  ) {
    return explicit;
  }
  const sourceMode = asStr(item.sourceMode || item.source_mode);
  if (sourceMode === 'synthetic' || sourceMode === 'synthetic_training' || item.isSynthetic === true) {
    return 'synthetic_training';
  }
  const id = asStr(item.id);
  const kogl = asStr(item.koglType || item.kogl);
  if (kogl === '4' || kogl === 'KOGL-4' || kogl.includes('제4유형')) {
    return 'kogl_type4_restricted';
  }
  if (item.isCuratedFallback === true || id.startsWith('pool-') || /^curated-/i.test(id)) {
    return 'curated_static_fallback';
  }
  return null;
}
