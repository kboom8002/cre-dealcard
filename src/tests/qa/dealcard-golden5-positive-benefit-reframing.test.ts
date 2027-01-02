import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bandPublicSpecClauseForBlindCard,
  ensureMemoLeaseConstraintsInPoints,
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import {
  applyLlmMemoFactsToDealCard,
  formatSellerHandoverBenefitLine,
  hasExplicitNegativeEvictionInMemo,
  hasSellerResponsibleHandoverInMemo,
  isCompletionYearNewBuildOnlyMemo,
  type LlmMemoStructuredFacts,
} from '@/lib/deal-card/llm-memo-facts-reconciler';
import {
  finalizeDealCardCopyLine,
  isPointRedundantWithHeadline,
} from '@/lib/deal-card/ai-copy-finalize';

const ROOT = process.cwd();
const readGoldenMemo = (rel: string) =>
  fs.readFileSync(path.join(ROOT, rel), 'utf8').trim();

describe('DealCard Golden-5 Positive Benefit Reframing & 4-Point Remediation', () => {
  it('P1 (당산동5가 11-47): sums all 1F~5F English-floor rents (1,946만) & deposits (29,000만) instead of stopping at 1F (183만)', () => {
    const p1Memo = readGoldenMemo('docs/golden-test-data/p1-dangsan-income/r3-verified/memo.txt');
    const rentRes = sumMemoMonthlyRentManwon(p1Memo);
    expect(rentRes.totalMonthlyRentManwon).toBe(1946);

    const depTotal = sumMemoDepositAndJeonseManwon(p1Memo);
    expect(depTotal).toBe(29000);

    const facts = extractMemoStructuredFacts(p1Memo);
    expect(facts.totalMonthlyRentManwon).toBe(1946);
    expect(facts.totalMonthlyRentBand).toBe('1,900만원대');
  });

  it('P4 (잠원동 26-14, 16): converts seller-responsible handover into positive benefit, blocks false evictionUnagreed, and fixes "4분·논현역" multiStationHint', () => {
    const p4Memo = readGoldenMemo('docs/golden-test-data/p4-jamwon-dev/r3-verified/memo.txt');
    expect(hasExplicitNegativeEvictionInMemo(p4Memo)).toBe(false);
    expect(hasSellerResponsibleHandoverInMemo(p4Memo)).toBe(true);
    expect(formatSellerHandoverBenefitLine(p4Memo)).toBe('매도인 명도 조건(일부 완료)');

    const facts = extractMemoStructuredFacts(p4Memo);
    expect(facts.occupancyStatus).toBe('매도인 명도 조건(일부 완료)');
    expect(facts.multiStationHint).toBe('신사·논현역 트리플역세권');
    expect(facts.multiStationHint).not.toContain('4분');

    const slotMapped = parseMemoIntoCard4(p4Memo);
    const pollutedLlmFacts: LlmMemoStructuredFacts = {
      posture: 'value_add',
      use: '신축·개발 부지',
      askingPriceManwon: 242_000,
      landAreaSqm: null,
      landAreaPyeong: null,
      gfaSqm: null,
      gfaPyeong: null,
      explicitTotalDepositManwon: null,
      explicitTotalMonthlyRentManwon: null,
      currentMonthlyRentManwon: null,
      hasJeonse: false,
      rentFree: null,
      vacancies: [],
      constraints: {
        evictionUnagreed: true, // even if audit LLM mis-flags "협의 중"
        demolitionPlanned: false,
        demolitionUnconfirmed: false,
        buyerEvictionBurden: false,
        tenantSuccessionNote: null,
        handoverNote: '매도인 명도 조건 - 현재 임차인 명도 협의 중 및 완료 상태',
      },
      station: { name: '신사역', minutes: 4, hasExplicitWalkWord: true },
    };

    const reconciled = applyLlmMemoFactsToDealCard({
      slotMapped: {
        ...slotMapped,
        points: ['2종일반주거지역 신축 검토', '신사·논현역 트리플역세권', '다필지 통합 개발계획 검토 가능'],
      },
      llmFacts: pollutedLlmFacts,
      rawMemoText: p4Memo,
    });

    expect(reconciled.points.join(' | ')).not.toContain('미합의');
    expect(reconciled.points[0]).not.toContain('미합의');
    expect(reconciled.points.join(' | ')).toContain('매도인 명도 조건(일부 완료)');
  });

  it('P5 (양평동4가 117 6-line memo): treats standalone "2018년 신축" as completion year (income), never dev site or exact "토지 157평"', () => {
    const p5Memo = readGoldenMemo('docs/golden-test-data/p5-yangpyeong-income/r3-verified/memo.txt');
    expect(isCompletionYearNewBuildOnlyMemo(p5Memo)).toBe(true);

    const parsed = parseMemoIntoCard4(p5Memo);
    expect(parsed.posture).toBe('income');
    expect(parsed.use).not.toBe('개발·리모델링 건물');
    expect(parsed.area).not.toBe('토지 157평');

    const reconciled = applyLlmMemoFactsToDealCard({
      slotMapped: parsed,
      llmFacts: {
        posture: 'value_add',
        use: null,
        askingPriceManwon: 250_000,
        landAreaSqm: 518.7,
        landAreaPyeong: 157,
        gfaSqm: null,
        gfaPyeong: null,
        explicitTotalDepositManwon: null,
        explicitTotalMonthlyRentManwon: null,
        currentMonthlyRentManwon: null,
        hasJeonse: false,
        rentFree: null,
        vacancies: [],
        constraints: {
          evictionUnagreed: false,
          demolitionPlanned: false,
          demolitionUnconfirmed: false,
          buyerEvictionBurden: false,
          tenantSuccessionNote: null,
          handoverNote: null,
        },
        station: { name: '선유도역', minutes: 1, hasExplicitWalkWord: true },
      },
      rawMemoText: p5Memo,
    });

    expect(reconciled.posture).toBe('income');
    expect(reconciled.area).toBe('토지 100평 이상 200평 미만');
  });

  it('P5_FULL & Positive Reframing: upgrades bare partial vacancy to upside lease-up potential, blocks "총 대지 구성" stub, and places hard constraints in slot 3', () => {
    const upgradedPts = ensureMemoLeaseConstraintsInPoints(
      '선유도역 도보 1분, B1 공실, 1F~10F 만실, 월 임대료 합계 5,147만원',
      ['선유도역 도보 1분 초역세권', '계약 월 임대료 5천만원대', '지상층 만실·지하 1층 공실'],
      { posture: 'income' },
    );
    expect(upgradedPts[2]).toBe('지상 만실·지하1층 공실(임대 여력)');

    expect(bandPublicSpecClauseForBlindCard('총 3필지 대지 구성')).not.toBe('총 대지 구성');
    const stubFinalized = finalizeDealCardCopyLine('총 대지 구성', {
      isHeadline: false,
      factContext: '총 3필지 대지 157평',
      posture: 'income',
    });
    expect(stubFinalized.line).toBe('');

    expect(
      isPointRedundantWithHeadline('선유도역 도보 1분 준공업지역 빌딩', '선유도역 도보 1분 초역세권'),
    ).toBe(true);

    // Tier-3 genuine hard constraint stays in slot 3 (index 2), preserving primary strengths in slots 1 & 2
    const hardMemo = '성수동 사옥 매매 110억, 역세권 코너, 자주식 주차 12대, 전층 명도 미합의, 잔금일 전체 입주 불가';
    const hardPts = ensureMemoLeaseConstraintsInPoints(
      hardMemo,
      ['성수역 도보 4분 코너 입지', '자주식 주차 10대 이상 확보', '배후 업무 수요 형성'],
      { posture: 'owner_occupied' },
    );
    expect(hardPts[0]).toBe('성수역 도보 4분 코너 입지');
    expect(hardPts[1]).toBe('자주식 주차 10대 이상 확보');
    expect(hardPts[2]).toContain('명도 미합의');

    // P3 owner-occupied immediate entry is not duplicated with generic "공실 포함, 직접 입주 협의"
    const p3Memo = readGoldenMemo('docs/golden-test-data/p3-seocho-owner/r3-verified/memo.txt');
    const p3Pts = ensureMemoLeaseConstraintsInPoints(
      p3Memo,
      ['2·4·5층 사옥형 빌딩 즉시 입주 가능', '3호선·신분당선 역세권 도보권', '양면 도로 코너 입지'],
      { posture: 'owner_occupied' },
    );
    expect(p3Pts[2]).toBe('양면 도로 코너 입지');
    expect(p3Pts.join(' | ')).not.toContain('공실 포함, 직접 입주 협의');
  });
});
