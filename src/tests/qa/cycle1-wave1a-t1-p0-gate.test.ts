import { describe, expect, it } from 'vitest';
import {
  extractMemoRedactionChips,
  extractMemoTenantNames,
  stripTrailingKoreanParticle,
} from '@/lib/deal-card/memo-redaction-chips';
import {
  findExactLeaseAmountLeakages,
  findNarrowOrExactAreaLeakages,
} from '@/lib/deal-card/blind-guard';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';

const BASE_CARD = {
  headline: '마포구 서교동 근린생활시설',
  region: '마포구 서교동',
  use: '근린생활시설',
  area: '토지 50~100평',
  priceBand: '70~80억',
  disclosurePolicy: { regionLevel: 'dong' as const, areaMode: 'band' as const },
  landAreaPyung: 55.27,
  gfaPyung: 40.1,
  points: ['역 도보 5분 거리', '주차 공간 확보', '임대차 조건 협의 가능'],
};

describe('Cycle 1 Wave 1-A — T1 P0 blind gate & memo tenant/lease/area closure', () => {
  it('strips Korean particles without mutilating medical/retail noun suffixes', () => {
    expect(stripTrailingKoreanParticle('홍연분식이')).toBe('홍연분식');
    expect(stripTrailingKoreanParticle('소리울합주실에서')).toBe('소리울합주실');
    expect(stripTrailingKoreanParticle('달솜키친이')).toBe('달솜키친');
    expect(stripTrailingKoreanParticle('솔재온디자인은')).toBe('솔재온디자인');
    expect(stripTrailingKoreanParticle('별잎공방과는')).toBe('별잎공방');
    expect(stripTrailingKoreanParticle('서연치과는')).toBe('서연치과');
    expect(stripTrailingKoreanParticle('모닝브루커피가')).toBe('모닝브루커피');
    expect(stripTrailingKoreanParticle('한빛회계법인과')).toBe('한빛회계법인');
    expect(stripTrailingKoreanParticle('블루핀피트니스에서')).toBe('블루핀피트니스');
    expect(stripTrailingKoreanParticle('서연치과')).toBe('서연치과');
  });

  it('extracts all 10+ audit tenant brands from raw memos and excludes generic words', () => {
    const memo = [
      '1층 홍연분식이 월 210만원 영업 중',
      '지하는 소리울합주실에서 전세 8천만원',
      '임차인 달솜키친이 영업 중',
      '임차인 솔재온디자인은 첫해 2개월 렌트프리',
      '임차인 별잎공방과는 첫해 1개월 렌트프리 약정',
      '2F 서연치과는 보증금 1억 월 920만',
      '1F 모닝브루커피가 보증금 1억 월 500만',
      '3F 한빛회계법인과 보증금 1억 월 800만',
      '4F 블루핀피트니스에서 보증금 1억 월 700만',
      'B1~1F 그랑핸드 등 우량 임차인',
      '전층 브랜드사옥 및 스포츠센터 검토 가능',
    ].join('\n');

    const extracted = extractMemoTenantNames(memo);
    for (const brand of [
      '홍연분식',
      '소리울합주실',
      '달솜키친',
      '솔재온디자인',
      '별잎공방',
      '서연치과',
      '모닝브루커피',
      '한빛회계법인',
      '블루핀피트니스',
      '그랑핸드',
    ]) {
      expect(extracted, `expected tenant ${brand} to be extracted`).toContain(brand);
    }

    expect(extracted).not.toContain('브랜드사옥');
    expect(extracted).not.toContain('스포츠센터');

    const chips = extractMemoRedactionChips(memo);
    const tenantChipTokens = chips.filter((c) => c.kind === 'tenant').map((c) => c.token);
    expect(tenantChipTokens).toContain('홍연분식');
    expect(tenantChipTokens).toContain('소리울합주실');
    expect(tenantChipTokens).toContain('달솜키친');
    expect(tenantChipTokens).toContain('별잎공방');
  });

  it('blocks tenant leaks in evaluateDealCardPublishContent both with and without memoText', () => {
    const memo = '1층 홍연분식이 월 210만원 영업 중\n지하는 소리울합주실에서 전세 8천만원';
    const cases = [
      '1층 홍연분식이 영업 중',
      '지하 소리울합주실에서 전세 계약 유지',
      '임차인 달솜키친이 영업 중',
      '임차인 솔재온디자인은 장기 계약',
      '임차인 별잎공방과는 첫해 1개월 렌트프리 약정',
    ];

    for (const leakyPoint of cases) {
      const withMemo = evaluateDealCardPublishContent(
        { ...BASE_CARD, points: [leakyPoint, '주차 확보', '역세권 입지'] },
        { memoText: memo },
      );
      expect(withMemo.ok, `withMemo should block: ${leakyPoint}`).toBe(false);
      if (!withMemo.ok) expect(withMemo.code).toBe('BLIND_GUARD_VIOLATION');

      const withoutMemo = evaluateDealCardPublishContent({
        ...BASE_CARD,
        points: [leakyPoint, '주차 확보', '역세권 입지'],
      });
      expect(withoutMemo.ok, `withoutMemo should block: ${leakyPoint}`).toBe(false);
      if (!withoutMemo.ok) expect(withoutMemo.code).toBe('BLIND_GUARD_VIOLATION');
    }

    // Memo-derived brand repeated WITHOUT any particle/floor context must still be blocked when memoText is provided
    const bareBrandWithMemo = evaluateDealCardPublishContent(
      { ...BASE_CARD, points: ['홍연분식 장기 영업 중', '주차 확보', '역세권 입지'] },
      { memoText: memo },
    );
    expect(bareBrandWithMemo.ok).toBe(false);

    // Negative controls must PASS
    const safeRes = evaluateDealCardPublishContent({
      ...BASE_CARD,
      points: [
        '브랜드사옥 활용 검토 가능',
        '전층 우량 임차인 장기 계약',
        '1층 카페 월 300만원대 운영 중',
      ],
    });
    expect(safeRes).toEqual({ ok: true });
  });

  it('excludes road width ("도로 4m") from jibun redaction chips while keeping real addresses', () => {
    const chips = extractMemoRedactionChips(
      '서교동 998-21, 테헤란로 152 인근, 전면도로 6m, 도로 4m 접함',
    );
    const jibunTokens = chips.filter((c) => c.kind === 'jibun').map((c) => c.token);
    expect(jibunTokens.some((t) => t.includes('도로 4'))).toBe(false);
    expect(jibunTokens.some((t) => t.includes('전면도로 6'))).toBe(false);
    expect(jibunTokens.some((t) => t.includes('998-21'))).toBe(true);
    expect(jibunTokens.some((t) => t.includes('테헤란로 152'))).toBe(true);
  });

  it('blocks exact lease amounts in public copy while allowing banded forms', () => {
    for (const exact of [
      '월 210만원',
      '전세 8천만원',
      '현재 총 보증금 8730만원(전세 포함)',
      '월세 합계 237만원',
      '보증금 2억 2700만원',
    ]) {
      expect(findExactLeaseAmountLeakages(exact).length, `should flag: ${exact}`).toBeGreaterThan(0);
      const gate = evaluateDealCardPublishContent({
        ...BASE_CARD,
        points: [exact, '주차 확보', '협의 가능'],
      });
      expect(gate.ok, `gate should block: ${exact}`).toBe(false);
      if (!gate.ok) expect(gate.code).toBe('BLIND_GUARD_VIOLATION');
    }

    for (const banded of [
      '월 200만원대',
      '전세 1억 미만',
      '보증금 2억대',
      '월세 3,700만원대',
      '월세 3천만원대',
      '보증금 10억대',
    ]) {
      expect(findExactLeaseAmountLeakages(banded), `should allow: ${banded}`).toEqual([]);
    }
  });

  it('blocks exact sqm/pyeong and narrow area bands inside free-text copy while preserving card4.area contract', () => {
    expect(
      findNarrowOrExactAreaLeakages('대지 약 50평대, 연면적 약 40평대', {
        area: '토지 50~100평',
        areaMode: 'band',
      }).length,
    ).toBeGreaterThan(0);
    expect(
      findNarrowOrExactAreaLeakages('대지 182.73㎡, 연면적 132.56㎡', {
        area: '토지 50~100평',
        areaMode: 'band',
      }).length,
    ).toBeGreaterThan(0);
    expect(
      findNarrowOrExactAreaLeakages('약 165~335㎡', {
        area: '토지 50~100평',
        areaMode: 'band',
      }),
    ).toEqual([]);

    const narrowGate = evaluateDealCardPublishContent({
      ...BASE_CARD,
      points: ['대지 약 50평대, 연면적 약 40평대', '주차 확보', '협의 가능'],
    });
    expect(narrowGate.ok).toBe(false);
    if (!narrowGate.ok) expect(narrowGate.code).toBe('BLIND_GUARD_VIOLATION');

    const exactAreaFieldAllowed = evaluateDealCardPublishContent({
      headline: '역삼역 오피스 투자 매물',
      region: '강남구 역삼동',
      use: '업무시설',
      area: '연면적 420평',
      priceBand: '180~210억',
      points: ['역삼역 도보 2분', '전층 우량 임차인', '안정적 임대수익'],
    });
    expect(exactAreaFieldAllowed).toEqual({ ok: true });
  });
});
