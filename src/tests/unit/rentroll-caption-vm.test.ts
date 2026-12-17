import { describe, expect, it } from 'vitest';
import {
  buildOccupancyCaption,
  filterRentrollFactsNote,
  findLeaseAreaColIdx,
  selectLeasableRentRollRows,
  selectVacantRentRollRows,
} from '@/domain/building/mobile-im/viewmodel/rentroll-caption-vm';

const HEAD = ['층', '임차인', '용도', '임대면적(㎡)', '전용면적(㎡)', '보증금', '월임대료', '관리비', '월합계', '만기일'];
const row = (floor: string, tenant: string, area: string) => [floor, tenant, '-', area, '-', '-', '-', '-', '-', '-'];

describe('W2 rentroll-caption-vm — PPTX/HTML 공용 임대 현황 캡션', () => {
  it('면적 열은 원본(투영 전) 헤더에서 찾는다 — R16 IM-LIVE-06 PPTX 인덱스 어긋남 회귀 방지', () => {
    expect(findLeaseAreaColIdx(HEAD)).toBe(3);
    // 용도 열이 빠진 '투영된' 헤더로 찾으면 인덱스가 2로 어긋난다 (이 함수는 원본을 받아야 함을 문서화)
    expect(findLeaseAreaColIdx(['층', '임차인', '임대면적(㎡)'])).toBe(2);
    expect(findLeaseAreaColIdx([], 3)).toBe(3);
    expect(findLeaseAreaColIdx([])).toBe(-1);
  });

  it('임대가능/공실 행 선택: 자가사용·비임대·기계실은 제외, 앞 3열의 공실만 공실로 본다', () => {
    const rows = [
      row('1층', '카페', '100'),
      row('2층', '공실', '100'),
      row('지하 2층', '기계실·주차장', '200'),
      row('3층', '매도인 자가사용', '100'),
    ];
    const leasable = selectLeasableRentRollRows(rows);
    expect(leasable).toHaveLength(2);
    expect(selectVacantRentRollRows(leasable)).toHaveLength(1);
  });

  it('공실이 없으면 빈 문자열', () => {
    const leasable = [row('1층', '카페', '100')];
    expect(buildOccupancyCaption({ leasableRows: leasable, vacantRows: [], leaseAreaColIdx: 3, isV25: true })).toBe('');
  });

  it('v2.5 + 그룹 공실 + 일부 임대: 면적 기준 공실률을 우선한다 (IM-LIVE-05 형)', () => {
    const leased = Array.from({ length: 8 }, (_, i) => row(`${i + 1}층`, `임차${i}`, i === 7 ? '185' : '90'));
    // 임대 면적 합: 90*7 + 185 = 815
    const vacant = [row('5~8층', '공실', '820'), row('9~12층', '공실', '805')];
    const leasable = [...leased, ...vacant];
    const caption = buildOccupancyCaption({
      leasableRows: leasable,
      vacantRows: selectVacantRentRollRows(leasable),
      leaseAreaColIdx: 3,
      isV25: true,
    });
    expect(caption).toBe(
      '임대 현황: 공실률(면적 기준) 66.6% · 공실 1,625㎡ / 임대가능 2,440㎡ (계약 8개 호실)',
    );
    expect(caption).not.toContain('호실 기준 20.0%');
  });

  it('v2.5 + 전 층 공실(그룹): 표상 연면적으로 표기하고 호실 기준 100.0%를 쓰지 않는다 (IM-LIVE-06 형)', () => {
    const vacant = [row('지하 1층', '공실', '220'), row('3~5층', '공실', '620')];
    const caption = buildOccupancyCaption({
      leasableRows: vacant,
      vacantRows: vacant,
      leaseAreaColIdx: 3,
      isV25: true,
    });
    expect(caption).toBe('임대 현황: 전 층 공실 · 표상 연면적 840㎡ (임대단위 구획 실사 확인)');
    expect(caption).not.toContain('호실 기준 100.0%');
  });

  it('v2.0 (isV25=false): 호실 기준과 면적 기준이 0.5%p 이상 다르면 둘 다 표기, 같으면 호실 기준만', () => {
    const differ = [row('1층', 'A', '100'), row('2층', 'B', '100'), row('3층', 'C', '100'), row('4층', '공실', '700')];
    expect(
      buildOccupancyCaption({ leasableRows: differ, vacantRows: selectVacantRentRollRows(differ), leaseAreaColIdx: 3, isV25: false }),
    ).toBe('임대 현황: 임대가능 4개 호실 중 공실 1건 (면적 기준 70.0% · 호실 기준 25.0%)');

    const same = [row('1층', 'A', '100'), row('2층', '공실', '100')];
    expect(
      buildOccupancyCaption({ leasableRows: same, vacantRows: selectVacantRentRollRows(same), leaseAreaColIdx: 3, isV25: false }),
    ).toBe('임대 현황: 임대가능 2개 호실 중 공실 1건 (호실 기준 50.0%)');
  });

  it('면적 열을 못 찾으면(<0) 호실 기준으로만 표기한다', () => {
    const rows = [row('1층', 'A', '100'), row('2층', '공실', '100')];
    expect(
      buildOccupancyCaption({ leasableRows: rows, vacantRows: selectVacantRentRollRows(rows), leaseAreaColIdx: -1, isV25: true }),
    ).toBe('임대 현황: 임대가능 2개 호실 중 공실 1건 (호실 기준 50.0%)');
  });

  it('filterRentrollFactsNote: 숫자형 만기 막대가 있을 때만 중복 `만기 분포:` 각주를 숨긴다', () => {
    const numeric = { mode: 'numeric', bars: [{}] };
    expect(filterRentrollFactsNote('만기 분포: 2027년 2건', numeric)).toBe('');
    expect(filterRentrollFactsNote('  만기 분포 : 2027년 2건 ', numeric)).toBe('');
    expect(filterRentrollFactsNote('계산된 사실 · 만기 분포: 2027년 2건', numeric)).toBe('계산된 사실 · 만기 분포: 2027년 2건');
    expect(filterRentrollFactsNote('만기 분포: 2027년 2건', { mode: 'verification', bars: [] })).toBe('만기 분포: 2027년 2건');
    expect(filterRentrollFactsNote('만기 분포: 2027년 2건', { mode: 'numeric', bars: [] })).toBe('만기 분포: 2027년 2건');
    expect(filterRentrollFactsNote('만기 분포: 2027년 2건', undefined)).toBe('만기 분포: 2027년 2건');
  });
});
