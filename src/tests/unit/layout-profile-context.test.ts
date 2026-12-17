import { describe, expect, it } from 'vitest';
import {
  buildImLayoutContext,
  normalizeLayoutProfile,
  resolveBasicImLayoutProfile,
  withLayoutProfile,
} from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { extractSummaryFacts } from '@/domain/building/mobile-im/pptx/summary-highlights';

describe('W3 layout profile — 정규화 · 컨텍스트 · 쓰기 헬퍼', () => {
  it('normalizeLayoutProfile: v2.0/v2.5 만 통과시키고 나머지는 undefined', () => {
    expect(normalizeLayoutProfile('v2.5')).toBe('v2.5');
    expect(normalizeLayoutProfile(' v2.0 ')).toBe('v2.0');
    expect(normalizeLayoutProfile('v3')).toBeUndefined();
    expect(normalizeLayoutProfile(null)).toBeUndefined();
    expect(normalizeLayoutProfile(undefined)).toBeUndefined();
  });

  it('resolveBasicImLayoutProfile: 우선순위 broker_extras > basic_im_layout_profile > layout_profile, 기본 v2.0 (기존 동작 보존)', () => {
    expect(resolveBasicImLayoutProfile(undefined)).toBe('v2.0');
    expect(resolveBasicImLayoutProfile({})).toBe('v2.0');
    expect(resolveBasicImLayoutProfile({ layout_profile: 'v2.5' })).toBe('v2.5');
    expect(resolveBasicImLayoutProfile({ basic_im_layout_profile: 'v2.5', layout_profile: 'v2.0' })).toBe('v2.5');
    expect(
      resolveBasicImLayoutProfile({ broker_extras: { layout_profile: 'v2.0' }, basic_im_layout_profile: 'v2.5' }),
    ).toBe('v2.0');
    expect(resolveBasicImLayoutProfile({ broker_extras: { layout_profile: 'bogus' }, layout_profile: 'v2.5' })).toBe('v2.5');
    expect(resolveBasicImLayoutProfile({}, 'v2.5')).toBe('v2.5');
  });

  it('buildImLayoutContext: isV25 는 Basic 프리셋 + v2.5 일 때만 참', () => {
    expect(buildImLayoutContext('v2.5', true)).toEqual({ layoutProfile: 'v2.5', isV25: true });
    expect(buildImLayoutContext('v2.5', false)).toEqual({ layoutProfile: 'v2.5', isV25: false });
    expect(buildImLayoutContext('v2.0', true)).toEqual({ layoutProfile: 'v2.0', isV25: false });
    expect(buildImLayoutContext(undefined, true)).toEqual({ layoutProfile: 'v2.0', isV25: false });
  });

  it('withLayoutProfile: 정식 위치(broker_extras.layout_profile)에 쓰고 기존 broker_extras 와 원본을 보존한다', () => {
    const body = { a: 1, broker_extras: { investment_points: ['x'] } };
    const out = withLayoutProfile(body, 'v2.5');
    expect(out.broker_extras).toEqual({ investment_points: ['x'], layout_profile: 'v2.5' });
    expect(out.a).toBe(1);
    expect(body.broker_extras).toEqual({ investment_points: ['x'] }); // 원본 불변
    expect(resolveBasicImLayoutProfile(out)).toBe('v2.5');
    expect(resolveBasicImLayoutProfile(withLayoutProfile({}, 'v2.0'))).toBe('v2.0');
  });

  it('회귀: R17 번들 SSOT 불일치 — 잘못된 camelCase 키는 프로파일로 인식되지 않고, withLayoutProfile 은 인식된다', () => {
    const base = {
      ssot_summary: { land_area_sqm: 480 },
      enrichment: { landPriceHistory: { source: 'synthetic_sample', cagrPct: 4.3, history: [{}, {}, {}, {}, {}] } },
    };
    const wrongKey = extractSummaryFacts({ posture: 'income', body: { ...base, layoutProfile: 'v2.5' } as any });
    expect(wrongKey.isV25).toBe(false); // 오타 키는 조용히 v2.0 으로 처리된다는 사실의 문서화
    const right = extractSummaryFacts({ posture: 'income', body: withLayoutProfile(base, 'v2.5') as any });
    expect(right.isV25).toBe(true);
  });
});
