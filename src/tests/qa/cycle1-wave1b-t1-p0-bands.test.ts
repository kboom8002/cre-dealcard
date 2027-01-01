import { describe, expect, it } from 'vitest';
import {
  ensureMemoLeaseConstraintsInPoints,
  parseMemoIntoCard4,
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import { formatAreaBandSqmSuffix } from '@/lib/deal-card/format-area-band';

describe('Cycle 1 Wave 1-B — T1 P0 deposit/rent totals & sqm band co-display', () => {
  it('prioritizes explicit deposit totals without double-counting jeonse or collapsing to 1억대', () => {
    const m1 = '현재 총 보증금 2억 2700만원(전세 1억 포함)\n월세 합계 1,817만원\n3층 전세 1억\n2층 렌트프리 1개월';
    expect(sumMemoDepositAndJeonseManwon(m1)).toBe(22700);
    const pts1 = ensureMemoLeaseConstraintsInPoints(m1, ['역세권', '주차 확보', '안내 가능']);
    expect(pts1[2]).toContain('보증금 2억대');
    expect(pts1[2]).toContain('렌트프리');
    expect(pts1[2]).not.toContain('1억대');
    expect(pts1[2]).not.toContain('무상임대');

    const m2 = '보증금 합계 3억 4600만원 (전세 1억 포함)\n월세 합계 967만원\n4층 전세 1억\n1층 렌트프리 2개월';
    expect(sumMemoDepositAndJeonseManwon(m2)).toBe(34600);
    const pts2 = ensureMemoLeaseConstraintsInPoints(m2, ['역세권', '주차 확보', '안내 가능']);
    expect(pts2[2]).toContain('보증금 3억대');
    expect(pts2[2]).not.toContain('1억대');

    const m3 = '현재 총 보증금 8730만원(전세 포함)\n월세 합계 237만원\n지하 전세 8천\n2층 렌트프리 1개월';
    expect(sumMemoDepositAndJeonseManwon(m3)).toBe(8730);
    const pts3 = ensureMemoLeaseConstraintsInPoints(m3, ['역세권', '주차 확보', '안내 가능']);
    expect(pts3[2]).toContain('보증금 1억 미만');
    expect(pts3[2]).not.toContain('1억대');
  });

  it('recognizes explicit monthly rent totals (clauseCount=1) and emits monthly rent band on income cards', () => {
    const r1 = sumMemoMonthlyRentManwon('마포구 역삼동 근생 / 월세 합 3,700만 / 2층 렌트프리 3개월');
    expect(r1.isExplicitTotal).toBe(true);
    expect(r1.totalMonthlyRentManwon).toBe(3700);

    const r2 = sumMemoMonthlyRentManwon('월세 합계 1,817만원');
    expect(r2.isExplicitTotal).toBe(true);
    expect(r2.totalMonthlyRentManwon).toBe(1817);

    const r3 = sumMemoMonthlyRentManwon('월세 합계 237만원');
    expect(r3.isExplicitTotal).toBe(true);
    expect(r3.totalMonthlyRentManwon).toBe(237);

    const card = parseMemoIntoCard4(
      [
        '서울 강남구 역삼동 근린생활시설 매매 215억',
        '연면적 520평',
        '월세 합 3,700만 / 보증금 합계 10억 5천만',
        '2층 렌트프리 3개월 / 3층 전세 6억 / 4층 공실',
      ].join('\n'),
    );
    expect(card.points.some((p) => p.includes('3,700만원대'))).toBe(true);
    expect(card.points.some((p) => p.includes('무상임대'))).toBe(false);
  });

  it('converts pyeong bands strictly via endpoints into enclosing sqm ranges', () => {
    expect(formatAreaBandSqmSuffix('50~100평')).toBe('약 165~335㎡');
    expect(formatAreaBandSqmSuffix('토지 50~100평')).toBe('약 165~335㎡');
    expect(formatAreaBandSqmSuffix('100~200평')).toBe('약 330~665㎡');
    expect(formatAreaBandSqmSuffix('500~600평')).toBe('약 1,650~1,985㎡');
    expect(formatAreaBandSqmSuffix('50평 미만')).toBe('약 170㎡ 미만');
    expect(formatAreaBandSqmSuffix('연면적 50평 이상 100평 미만')).toBe('약 165~335㎡');
    expect(formatAreaBandSqmSuffix('별도 문의')).toBeNull();
    expect(formatAreaBandSqmSuffix('약 165~335㎡')).toBeNull();
    // Exact area 182.73㎡ is mathematically enclosed inside [165, 335] without exposing 182.73
    expect(formatAreaBandSqmSuffix('50~100평')).not.toContain('182');
  });
});
