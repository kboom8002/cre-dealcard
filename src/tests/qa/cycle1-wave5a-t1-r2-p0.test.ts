import { describe, expect, it } from 'vitest';
import {
  extractMemoExactAddressAndPrice,
  parseMemoIntoCard4,
  sumMemoDepositAndJeonseManwon,
} from '@/lib/deal-card/memo-pairing';
import { cleanBlindPoints, validateBlindPoints } from '@/lib/deal-card/blind-guard';
import {
  extractMemoRedactionChips,
  stripTrailingKoreanParticle,
} from '@/lib/deal-card/memo-redaction-chips';
import { extractPrivateEntitiesDeterministic } from '@/lib/deal-card/private-entity-extractor';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';

describe('Cycle 1 Wave 5A — T1 Round-2 P0 Blockers & Entity Redaction', () => {
  it('Claude T1-01: parses "대지 합 154.6평 기존 연면적 231평" as land 154.6py (100~200평 토지), not GFA 231py', () => {
    const memo = '서울시 마포구 서교동 998-21, 매매가 50억, 신축부지, 대지 합 154.6평 기존 연면적 231평';
    const card = parseMemoIntoCard4(memo);
    expect(card.landAreaPyung).toBe(155);
    expect(card.area).toContain('토지');
    expect(card.area).toContain('100평 이상 200평 미만');
    expect(card.area).not.toContain('200평 이상');
    const exact = extractMemoExactAddressAndPrice(memo);
    expect(exact.landAreaSqm).toBeCloseTo(154.6 * 3.305785, 0);
  });

  it('Claude T1-02: sums deposit+jeonse accurately, preserves banded ranges, and blocks inconsistent jeonse band on publish', () => {
    const memo = '1층 보1억/월700, 2층 전세 6억, 보증금 합 7억(전세 포함)';
    expect(sumMemoDepositAndJeonseManwon(memo)).toBe(70000);
    // Already-banded "보증금 합 5~10억" never collapses to its lower bound (5억) or <1억;
    // Step A skips the range and Step C accurately sums 1억 + 6억 = 7억 (70000).
    const cleaned = cleanBlindPoints([memo])[0] || '';
    expect(cleaned).not.toContain('1억 미만');
    expect(sumMemoDepositAndJeonseManwon(cleaned)).toBe(70000);
    // Standalone banded string must never parse as an exact deposit sum
    expect(sumMemoDepositAndJeonseManwon('보증금 합 5~10억(전세 포함)')).toBe(0);

    const blocked = evaluateDealCardPublishContent(
      {
        region: '역삼동',
        use: '사옥용',
        area: '연면적 200~300평',
        priceBand: '80~90억',
        headline: '역삼동 사옥용 빌딩 매매',
        points: ['1층 근생 임차 중', '주차 5대 이상 확보', '보증금 1억 미만·전세 포함·일부 렌트프리'],
      },
      { memoText: memo },
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe('BLIND_GUARD_VIOLATION');
      expect(blocked.error).toContain('보증금 구간 상한');
    }

    const allowed = evaluateDealCardPublishContent(
      {
        region: '역삼동',
        use: '사옥용',
        area: '연면적 200~300평',
        priceBand: '80~90억',
        headline: '역삼동 사옥용 빌딩 매매',
        points: ['1층 근생 임차 중', '주차 5대 이상 확보', '보증금 7억대·전세 포함·일부 렌트프리'],
      },
      { memoText: memo },
    );
    expect(allowed.ok).toBe(true);
  });

  it('Claude T1-03: detects lodging/existing building names such as "금화장여관 건물 있음"', () => {
    const memo = '연남동 신축부지, 금화장여관 건물 있음, 철거 예정';
    const chips = extractMemoRedactionChips(memo);
    expect(chips.some((c) => c.kind === 'building' && c.token.includes('금화장여관'))).toBe(true);
    const entities = extractPrivateEntitiesDeterministic(memo);
    expect(entities.buildingNames.some((b) => b.includes('금화장여관'))).toBe(true);
    const v = validateBlindPoints(['금화장여관 철거 후 신축 가능한 부지']);
    expect(v.isValid).toBe(false);
    const gate = evaluateDealCardPublishContent(
      {
        region: '연남동',
        use: '신축부지',
        area: '토지 100~200평',
        priceBand: '60~70억',
        headline: '연남동 신축부지 매매',
        points: ['토지 활용 검토', '금화장여관 철거 후 신축 가능한 부지', '도로 조건 확인 필요'],
      },
      { memoText: memo },
    );
    expect(gate.ok).toBe(false);
  });

  it('Claude T1-04: blocks and strips numbered sub-street alleys ("테헤란로25길 인근") while preserving bare avenues', () => {
    const alleyCheck = validateBlindPoints(['테헤란로25길 인근 근생 입지']);
    expect(alleyCheck.isValid).toBe(false);
    expect(alleyCheck.violations.some((v) => v.keyword?.includes('테헤란로25길'))).toBe(true);

    const cleanedAlley = cleanBlindPoints(['테헤란로25길 37 근생 입지'])[0] || '';
    expect(cleanedAlley).not.toContain('테헤란로25길');
    expect(cleanedAlley).not.toContain('37');

    const cleanedBare = cleanBlindPoints(['테헤란로25길 인근 근생 입지'])[0] || '';
    expect(cleanedBare).not.toContain('테헤란로25길');
    expect(cleanedBare).toContain('근생 입지');

    const avenueCheck = validateBlindPoints(['테헤란로 업무권역 빌딩']);
    expect(avenueCheck.isValid).toBe(true);
  });

  it('Claude T1-11 & ChatGPT T1-06: prevents "연락처: 책임", labels owners as "소유주", strips "의", ignores "좌측"', () => {
    const memo = '명도는 매도인 책임, 건물주 박정호, 1층 좌측 임차인 여울핀상회, 달빛필라테스의 계약 조건';
    const chips = extractMemoRedactionChips(memo);
    expect(chips.some((c) => c.token === '책임')).toBe(false);
    expect(chips.some((c) => c.kind === 'phone' && c.token === '박정호')).toBe(false);
    expect(chips.some((c) => c.kind === 'owner' && c.kindLabel === '소유주' && c.token === '박정호')).toBe(true);
    expect(chips.some((c) => c.kind === 'tenant' && c.token === '좌측')).toBe(false);
    expect(chips.some((c) => c.kind === 'tenant' && c.token === '여울핀상회')).toBe(true);
    expect(stripTrailingKoreanParticle('달빛필라테스의')).toBe('달빛필라테스');
  });

  it('Claude T1-08 (gate) & ChatGPT T2-06: blocks dangling "용적률 이하" and parses Korean approval date before label', () => {
    const gate = evaluateDealCardPublishContent({
      region: '서교동',
      use: '신축부지',
      area: '토지 100~200평',
      priceBand: '50~60억',
      headline: '서교동 신축부지 매매',
      points: ['제2종일반주거지역 용적률 이하', '명도 협의 진행', '도로 폭 확인 필요'],
    });
    expect(gate.ok).toBe(false);

    const exact = extractMemoExactAddressAndPrice('마포구 동교동 987-81, 2019년 5월 30일 사용승인, 대지 150.31㎡');
    expect(exact.completionDate).toBe('2019-05-30');
    expect(exact.completionYear).toBe(2019);
  });
});
