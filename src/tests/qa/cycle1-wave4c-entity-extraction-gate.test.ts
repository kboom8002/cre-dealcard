import { describe, expect, it } from 'vitest';
import {
  extractPrivateEntitiesDeterministic,
  findExtractedEntityLeakages,
  mergePrivateEntities,
  stripKoreanParticlesExtended,
} from '@/lib/deal-card/private-entity-extractor';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';

describe('Cycle 1 Wave 4C — Strict JSON entity extraction + deterministic fail-closed gate', () => {
  it('strips 20+ Korean particles while protecting medical and retail suffixes', () => {
    expect(stripKoreanParticlesExtended('홍연분식으로부터')).toBe('홍연분식');
    expect(stripKoreanParticlesExtended('별잎공방측에서')).toBe('별잎공방');
    expect(stripKoreanParticlesExtended('달솜키친측이')).toBe('달솜키친');
    expect(stripKoreanParticlesExtended('소리울합주실이랑')).toBe('소리울합주실');
    expect(stripKoreanParticlesExtended('별잎공방과는')).toBe('별잎공방');
    expect(stripKoreanParticlesExtended('서연치과는')).toBe('서연치과');
    expect(stripKoreanParticlesExtended('하늘내과에서')).toBe('하늘내과');
  });

  it('blocks novel LLM-extracted entities fail-closed even when regex cannot infer them', () => {
    const merged = mergePrivateEntities('마포구 서교동 근생빌딩 매매 80억', {
      tenants: ['아르테미스아틀리에'],
      buildingNames: ['루미에르하우스'],
      exactAmounts: ['월 275만원'],
    });
    const res = evaluateDealCardPublishContent(
      {
        region: '마포구 서교동',
        use: '임대형 빌딩',
        priceBand: '80억대',
        headline: '서교동 임대수익형 근생빌딩',
        points: ['아르테미스아틀리에측에서 장기 임차', '루미에르하우스 인근', '안정 수익 구조'],
      },
      {
        memoText: '마포구 서교동 근생빌딩 매매 80억',
        extractedPrivateEntities: merged,
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('BLIND_GUARD_VIOLATION');
      const leakedKeywords = (res.violations ?? []).map((v) => v.keyword);
      expect(leakedKeywords).toContain('아르테미스아틀리에');
      expect(leakedKeywords).toContain('루미에르하우스');
    }

    const leaks = findExtractedEntityLeakages(
      [{ text: '월 275만원 영업 중', pointIndex: 0 }],
      merged,
    );
    expect(leaks).toHaveLength(1);
    expect(leaks[0].keyword).toBe('월 275만원');
  });

  it('never falsely flags generic CRE nouns or road widths', () => {
    const det = extractPrivateEntitiesDeterministic(
      '마포구 서교동 브랜드사옥 스포츠센터 제2종일반주거지역 도로 4m 매매 90억',
    );
    expect(det.tenants).not.toContain('브랜드사옥');
    expect(det.tenants).not.toContain('스포츠센터');
    expect(det.addresses.some((a) => /도로\s*4/.test(a))).toBe(false);

    const okRes = evaluateDealCardPublishContent({
      region: '마포구 서교동',
      use: '사옥용 빌딩',
      priceBand: '90억대',
      headline: '서교동 2종일반주거 사옥용 빌딩',
      points: ['브랜드사옥 활용 검토 가능', '스포츠센터 등 배후 상권', '도로 4m 접면 확인'],
    });
    expect(okRes).toEqual({ ok: true });
  });
});
