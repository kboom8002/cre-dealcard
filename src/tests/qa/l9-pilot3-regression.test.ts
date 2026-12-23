import { describe, expect, it } from 'vitest';
import {
  extractMemoExactAddressAndPrice,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { hasCustomerVisibleCard4Diff } from '@/app/(broker)/broker/w/dealcards/_components/dealcards-types';
import { polishImCopyWithLexiconSync } from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { buildBrokerActionQueue } from '@/domain/inbox/action-queue';

describe('L9 Pilot 3 (Claude L9-P01 · ChatGPT L9-P05 · Gemini L9-P09) Regression Suite', () => {
  it('[L9-P01] extracts private parcel lot, asking price, and summary lease without dropping to 0/unconfirmed', () => {
    const memo =
      '역삼동 823-24 청송빌딩 급매 78억 보3억 월2150만 역삼역 4분 코너 승강기있음 건물주 박사장 010-0000-0101 면적은 대장확인요';

    const exact = extractMemoExactAddressAndPrice(memo);
    expect(exact.exactAddress).toContain('823-24');
    expect(exact.askingPriceManwon).toBe(780_000);

    const leaseSummary = parseFloorLeasesFromMemo(memo);
    expect(leaseSummary.rows.length).toBe(1);
    expect(leaseSummary.rows[0].depositManwon).toBe(30_000);
    expect(leaseSummary.rows[0].monthlyRentManwon).toBe(2_150);
    expect(leaseSummary.totalDepositManwon).toBe(30_000);
    expect(leaseSummary.totalMonthlyRentManwon).toBe(2_150);

    // Public blind DealCard must NEVER leak sensitive tokens
    const card4 = parseMemoIntoCard4(memo);
    const pubText = [card4.region, card4.use, card4.priceBand, card4.headline, ...card4.points].join(' | ');
    expect(pubText).not.toContain('823-24');
    expect(pubText).not.toContain('청송빌딩');
    expect(pubText).not.toContain('010-0000-0101');
  });

  it('[L9-P05] prevents road-name "학동로" from becoming fake legal dong "강남구 학동" and blocks "자주식 주차 이상"', () => {
    const memo = [
      '서울 강남구 학동로 224 논현더클래스빌딩 임대수익형 매각',
      '소유주 메모 대지 115평 / 연면적 390평 (공시지가 호가 대비 78% 수준, 대장 면적 대조 요망)',
      '매매가 168억 / 보증금 7억 / 월임대료 4,900만 (만실, 연 수익률 3.6%)',
      '학동역 도보 3분 대로변 / 건물주 한원장 010-0000-0105',
    ].join('\n');

    const exact = extractMemoExactAddressAndPrice(memo);
    expect(exact.exactAddress).toContain('학동로 224');
    expect(exact.askingPriceManwon).toBe(1_680_000);

    const card4 = parseMemoIntoCard4(memo);
    expect(card4.region).not.toContain('강남구 학동');
    const pubText = [card4.region, card4.use, card4.priceBand, card4.headline, ...card4.points].join(' | ');
    expect(pubText).not.toContain('학동로 224');
    expect(pubText).not.toContain('논현더클래스빌딩');
    expect(pubText).not.toContain('010-0000-0105');
    expect(pubText).not.toMatch(/자주식\s*주차\s*이상/);
    expect(card4.headline).not.toContain('자주식주차');
  });

  it('[L9-P09] preserves multi-floor monthly/jeonse/rent-free leases and eliminates "역세권세권" duplication', () => {
    const memo = [
      '영등포구 당산동4가 32-1 외 1필지 (32-2 대 54평) 역세권 임대수익형 근생빌딩',
      '대지 합계 134평 / 연면적 385평 / 지하1~지상6층',
      '매매가 108억 / 1~3층 보증금 3억 월세 1,950만(연 1개월 렌트프리), 4~5층 전세 7억, 6층 보증금 5,000만 월세 320만',
      '당산역 도보 3분 대로변 / 소유주 이원장 010-0000-0109',
    ].join('\n');

    const leases = parseFloorLeasesFromMemo(memo);
    expect(leases.rows).toHaveLength(3);
    expect(leases.hasJeonse).toBe(true);
    expect(leases.hasRentFree).toBe(true);
    expect(leases.rows.some((r) => r.floor === '1F~3F' && r.monthlyRentManwon === 1950 && r.rentFreeMonths === 1)).toBe(true);
    expect(leases.rows.some((r) => r.floor === '4F~5F' && r.status === 'jeonse' && r.depositManwon === 70000 && r.monthlyRentManwon === 0)).toBe(true);
    expect(leases.rows.some((r) => r.floor === '6F' && r.depositManwon === 5000 && r.monthlyRentManwon === 320)).toBe(true);

    const card4 = parseMemoIntoCard4(memo);
    const pubText = [card4.region, card4.use, card4.priceBand, card4.headline, ...card4.points].join(' | ');
    expect(pubText).not.toContain('32-1');
    expect(pubText).not.toContain('32-2');
    expect(pubText).not.toContain('010-0000-0109');
    expect(pubText).not.toContain('역세권세권');
    expect(repairDealCardLine('당산동4가 역세권세권 월세형 근생')).toBe('당산동4가 역세권 월세형 근생');
    expect(pubText).toContain('전세');
    expect(pubText).toContain('렌트프리');
  });

  it('[P-Score #1] ignores JSONB key order & internal metadata in published vs draft comparison', () => {
    const published = {
      headline: '역삼동 코너 수익형 빌딩',
      posture: 'income' as const,
      region: '강남구 역삼동',
      use: '근린생활시설',
      area: '연면적 300평 이상 400평 미만',
      priceBand: '70~80억',
      points: ['역삼역 도보 4분 코너', '월 임대료 2,100만원대', '임대차 조건 확인'] as [string, string, string],
      card4_version: 1,
      generationSource: 'ai_memo' as const,
    };
    const reorderedDraft = {
      points: ['역삼역 도보 4분 코너', '월 임대료 2,100만원대', '임대차 조건 확인'] as [string, string, string],
      priceBand: '70~80억',
      area: '연면적 300평 이상 400평 미만',
      use: '근린생활시설',
      region: '강남구 역삼동',
      posture: 'income' as const,
      headline: '역삼동 코너 수익형 빌딩',
      card4_version: 2,
      provenance: { points: ['human', 'ai', 'ai'] as ['human', 'ai', 'ai'] },
    };

    expect(hasCustomerVisibleCard4Diff(published, reorderedDraft, published.headline)).toBe(false);
    expect(
      hasCustomerVisibleCard4Diff(
        published,
        { ...reorderedDraft, priceBand: '80~90억' },
        published.headline,
      ),
    ).toBe(true);
  });

  it('[Cluster 4 & Inbox] scrubs "인컴형 투자 포스처 부합" and clears actionQueue count after approval with isRead=true', () => {
    const cleaned = polishImCopyWithLexiconSync('인컴형 투자 포스처 부합 · 월 2,100만원대 임대수익');
    expect(cleaned).not.toContain('포스처');
    expect(cleaned).toContain('임대수익형');

    const queue = buildBrokerActionQueue({
      threads: [
        {
          id: 'th-1',
          buildingId: 'b-1',
          buildingTitle: '당산동 빌딩',
          clientName: '김투자',
          clientPhone: '010-1234-5678',
          status: 'active',
          gateStatus: 'approved',
          isRead: true,
          openCount: 1,
          cleanMessage: '제안서 요청드립니다.',
          sourceKind: 'property_inquiry',
          dispatchHistory: [
            {
              id: 'd-1',
              eventType: 'gate_request_approved',
              channel: 'kakao',
              title: 'IM 승인',
              status: 'approved_issued',
              createdAt: new Date().toISOString(),
            },
          ],
          events: [],
          lastActivityAt: new Date().toISOString(),
        } as any,
      ],
    });
    expect(queue).toHaveLength(0);
  });
});
