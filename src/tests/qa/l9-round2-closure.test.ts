import { describe, expect, it } from 'vitest';
import { buildBrokerProfileMeta } from '@/lib/workspace/summary/types-and-helpers';
import { assertPublishable } from '@/lib/legal/publish-gate';
import { normalizeTerminology } from '@/domain/building/mobile-im/terminology-normalizer';
import { extractMemoExactAddressAndPrice } from '@/lib/deal-card/memo-pairing';
import { mergeExistingCompanionCard4 } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import { TERMS } from '@/lib/ux/lexicon';
import { sanitizeAssembledNewsletterOutput } from '@/app/api/broker/studio/ai-edition/route';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';

function createMockStatutorySupabase(opts: {
  profile: Record<string, unknown>;
  brokerProfile: Record<string, unknown>;
}) {
  return {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === 'profiles' ? opts.profile : opts.brokerProfile,
            error: null,
          }),
        }),
      }),
    }),
  };
}

describe('L9 Round 2 Final Closure Contracts (Wave 6)', () => {
  it('6A: buildBrokerProfileMeta and assertPublishable never substitute display_name for missing representative_name', async () => {
    const meta = buildBrokerProfileMeta(
      {
        display_name: '최성훈',
        company: '성훈성수법인중개',
        phone: '02-555-9104',
      },
      {
        office_address: '서울시 성동구 성수동2가 277',
        office_reg_number: '11200-2026-90104',
        representative_name: null,
      },
    );
    expect(meta?.displayName).toBe('최성훈');
    expect(meta?.representativeName).toBeUndefined();

    const sb = createMockStatutorySupabase({
      profile: {
        display_name: '최성훈',
        company: '성훈성수법인중개',
        phone: '02-555-9104',
      },
      brokerProfile: {
        office_address: '서울시 성동구 성수동2가 277',
        office_reg_number: '11200-2026-90104',
        representative_name: null,
        card_name: '최성훈',
      },
    });
    const res = await assertPublishable({
      supabase: sb,
      userId: 'u-p04',
      kind: 'dealcard',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('STATUTORY_DISCLOSURE_INCOMPLETE');
      expect(res.missingFields).toContain('representative_name');
    }
  });

  it('6B: normalizeTerminology keeps already-converted 3-digit pyeong untouched while converting standalone pyeong', () => {
    const alreadyConverted =
      '대지면적 522.31㎡ 약 158평 / 연면적 1,355.37㎡ 약 410평 규모입니다.';
    const out1 = normalizeTerminology(alreadyConverted).text;
    expect(out1).not.toContain('191.7㎡');
    expect(out1).not.toContain('33.1㎡');
    expect(out1).toContain('158평');
    expect(out1).toContain('410평');

    const standalone = '전용 158평 규모입니다.';
    const out2 = normalizeTerminology(standalone).text;
    expect(out2).toContain('158평(약 522.3㎡)');
  });

  it('6B: finalizeDealCardCopyLine blocks unverified 리모델링 완료 hallucination', () => {
    const out = finalizeDealCardCopyLine('외관 리모델링 수익 개선', {
      factContext: '영등포구 양평동4가 리모델링·수익개선 빌딩 105억',
      isHeadline: false,
      allowYieldInOutput: false,
      isLargeTrophyOffice: false,
      posture: 'value_add',
    });
    expect(out.line).not.toContain('리모델링 완료');
    expect(out.line).toContain('리모델링·수익 개선 여력');

    const doneOut = finalizeDealCardCopyLine('외관 리모델링 완료', {
      factContext: '2024년 외관 리모델링 완료 빌딩 105억',
      isHeadline: false,
      allowYieldInOutput: false,
      isLargeTrophyOffice: false,
      posture: 'value_add',
    });
    expect(doneOut.line).toContain('리모델링 완료');
  });

  it('6C: extractMemoExactAddressAndPrice extracts unprefixed 135억 while ignoring lease prices', () => {
    const exact1 = extractMemoExactAddressAndPrice(
      '강남구 신사동 541-12 가로수길 인근 사옥용 빌딩 135억 지하1~지상5층 잔금시 명도가능 신사역 도보6분 이사장 010-0000-0108',
    );
    expect(exact1.askingPriceManwon).toBe(1_350_000);

    const exact2 = extractMemoExactAddressAndPrice(
      '성수동 2가 277-1 보증금 1억 월세 650만 전세 14억 매매 245억',
    );
    expect(exact2.askingPriceManwon).toBe(2_450_000);

    const leaseOnly = extractMemoExactAddressAndPrice(
      '서교동 123-4 보증금 1억 전세 14억 월세 650만',
    );
    expect(leaseOnly.askingPriceManwon).toBeUndefined();
  });

  it('6C: mergeExistingCompanionCard4 preserves existing DealCard area band instead of overwriting with raw IM pyeong', () => {
    const merged = mergeExistingCompanionCard4({
      existingWs: {
        draftPayload: {
          card4: {
            region: '영등포구 양평동4가',
            use: '근린생활시설',
            area: '400평 이상 500평 미만',
            gfaPyung: 410,
            priceBand: '100억대',
            headline: '양평동4가 코너 상권형 근생',
            points: ['a', 'b', 'c'],
          },
        },
      } as any,
      generatedCard4: {
        region: '영등포구 양평동4가',
        use: '근린생활시설',
        area: '연면적 410평',
        gfaPyung: 410,
        priceBand: '100억대',
        headline: '자동 생성 제목',
        points: ['x', 'y', 'z'],
      } as any,
      newSpecificMainPurpose: '',
      cleanAddress: '서울 영등포구 양평동4가 117-3',
      resolvedTitle: '양평동4가 코너 상권형 근생',
      stripBlindIdentifiers: (raw) => raw,
    });
    expect(merged.area).toBe('400평 이상 500평 미만');
  });

  it('6D: TERMS.statusPublished is unified to 고객 공개 중', () => {
    expect(TERMS.statusPublished).toBe('고객 공개 중');
  });

  it('6D: sanitizeAssembledNewsletterOutput fixes Sejong filter, culture/tax misclassifications, and >28-char vs headline', () => {
    const out = sanitizeAssembledNewsletterOutput({
      headline: '뚝섬 중대형 상가 공실률 4.37% vs 서울 전체 공실률 9.90%',
      preferredRegions: ['여의도·영등포·당산'],
      unitIssues: [
        {
          id: 'i1',
          channel: 'commercial_trend',
          memoTone: 'neutral',
          title: '영등포역 상가 공실률 5.1%',
          brief: '영등포 상권 임대료 점검',
        },
        {
          id: 'i2',
          channel: 'commercial_trend',
          memoTone: 'neutral',
          title: '당산역 소규모 상가 회복',
          brief: '임대 수요 증가',
        },
        {
          id: 'i3',
          channel: 'tax_wealth',
          memoTone: 'neutral',
          title: '신논현 2,550억 원 건물 전액 현금 매입 구조',
          brief: '차입 없이 전액 현금으로 매입한 거래 구조입니다.',
        },
        {
          id: 'i4',
          channel: 'culture_lifestyle',
          memoTone: 'neutral',
          title: '세종 한솔동의 빈 상가 입점과 용도 제한',
          brief: '보도상 상가 공실률 13.7%',
        },
        {
          id: 'i5',
          channel: 'culture_lifestyle',
          memoTone: 'neutral',
          title: '마포 중대형 상가 공실률 7.2% 하락',
          brief: '상가 임대료와 공실률 비교입니다.',
        },
      ],
    });
    expect(out.headline).toBe('뚝섬 중대형 상가 공실률 4.37%');
    expect(out.unitIssues.some((u) => u.title?.includes('세종'))).toBe(false);
    const cashCard = out.unitIssues.find((u) => u.id === 'i3');
    expect(cashCard?.channel).toBe('real_estate');
    const retailCard = out.unitIssues.find((u) => u.id === 'i5');
    expect(retailCard?.channel).toBe('commercial_trend');
  });
});
