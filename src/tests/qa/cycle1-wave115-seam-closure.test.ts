import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { computeCard4Hash } from '@/lib/deal-card/card4-schema';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { toPublicDealCard } from '@/domain/public-projection/deal-card';

function readRepo(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Cycle 1 Wave 11.5 — T1/T2 Seam Closure (dealNote Persistence, 4-Surface Parity, Blind Gate, DC->IM Escalation)', () => {
  it('T1-Seam-01: computeCard4Hash stays identical without dealNote and changes deterministically when dealNote changes', () => {
    const base = {
      posture: 'value_add' as const,
      region: '서울 마포구 서교동',
      use: '신축·개발 부지',
      area: '토지 100~200평',
      priceBand: '110억대',
      headline: '서교동 2종일반주거 신축부지',
      points: [
        '다필지 일괄 매입, 대형 개발 규모',
        '대로변 코너 접면, 전면 노출 우수',
        '건축허가 취득 전·인허가 확인',
      ] as [string, string, string],
    };
    const hNoNote = computeCard4Hash(base);
    const hEmptyNote = computeCard4Hash({ ...base, dealNote: '' });
    const hWithNoteA = computeCard4Hash({ ...base, dealNote: '참고: 일부 층 명도 소송 진행 중' });
    const hWithNoteB = computeCard4Hash({ ...base, dealNote: '참고: 신축 건축허가 취득 전 단계' });

    expect(hEmptyNote).toBe(hNoNote);
    expect(hWithNoteA).not.toBe(hNoNote);
    expect(hWithNoteA).not.toBe(hWithNoteB);
  });

  it('T1-Seam-02: publish-content-gate runs blind-guard and extracted entity checks on card4.dealNote', () => {
    const memo = '서울 강남구 역삼동 998-21, 소유주 이정숙, 1층 홍연분식 월 210만원 영업 중, 명도 소송 중.';
    const leakedLot = evaluateDealCardPublishContent(
      {
        headline: '역삼동 근린생활시설 매각',
        region: '서울 강남구 역삼동',
        use: '임대형 빌딩',
        area: '연면적 100~200평',
        priceBand: '80억대',
        points: ['역삼권 업무 배후 입지', '주차 5대 이상 확보', '승강기 완비'],
        dealNote: '참고: 역삼동 998-21 명도 소송 진행 중',
      },
      { memoText: memo },
    );
    expect(leakedLot.ok).toBe(false);

    const leakedTenant = evaluateDealCardPublishContent(
      {
        headline: '역삼동 근린생활시설 매각',
        region: '서울 강남구 역삼동',
        use: '임대형 빌딩',
        area: '연면적 100~200평',
        priceBand: '80억대',
        points: ['역삼권 업무 배후 입지', '주차 5대 이상 확보', '승강기 완비'],
        dealNote: '참고: 홍연분식 명도 소송 진행 중',
      },
      { memoText: memo },
    );
    expect(leakedTenant.ok).toBe(false);

    const cleanNote = evaluateDealCardPublishContent(
      {
        headline: '역삼동 근린생활시설 매각',
        region: '서울 강남구 역삼동',
        use: '임대형 빌딩',
        area: '연면적 100~200평',
        priceBand: '80억대',
        points: ['역삼권 업무 배후 입지', '주차 5대 이상 확보', '승강기 완비'],
        dealNote: '참고: 일부 층 명도 소송 진행 중',
      },
      { memoText: memo },
    );
    expect(cleanNote.ok).toBe(true);
  });

  it('T1-Seam-03: toPublicDealCard projects dealNote to both dto.dealNote and dto.og.description without duplication', () => {
    const dto = toPublicDealCard({
      id: 'dc-wave115-test',
      building: {
        id: 'dc-wave115-test',
        address: '서울 마포구 서교동 998-21',
        area_signal: '서울 마포구 서교동',
        asset_type: '신축·개발 부지',
        price_band: '110억대',
        investment_posture: 'value_add',
      } as any,
      signalCard: null,
      teaserDoc: {
        id: 'doc-1',
        status: 'published',
        body: {
          card4: {
            posture: 'value_add',
            headline: '서교동 2종일반주거 신축부지',
            region: '서울 마포구 서교동',
            use: '신축·개발 부지',
            area: '토지 100~200평',
            priceBand: '110억대',
            points: [
              '다필지 일괄 매입, 대형 개발 규모',
              '대로변 코너 접면, 전면 노출 우수',
              '건축허가 취득 전·인허가 확인',
            ],
            dealNote: '참고: 일부 층 명도 소송 진행 중',
            dealNoteCode: 'eviction_lawsuit',
          },
        },
      } as any,
      brokerProfile: {
        display_name: '테스트중개사',
        phone: '02-555-0000',
        company: '크리딜중개법인',
      } as any,
      hasImDoc: false,
      isPptxApproved: false,
      pptxDownloadUrl: '',
    });

    expect(dto.dealNote).toBe('참고: 일부 층 명도 소송 진행 중');
    expect(dto.og.description).toContain('참고: 일부 층 명도 소송 진행 중');
    expect(dto.og.description).toContain('다필지 일괄 매입, 대형 개발 규모');
  });

  it('T1/T2-Seam-04: UpdateSchema, patch-upsert, KakaoBubblePreview, PreSendConfirmationSheet, from-dealcard, and im-points-generator wire all Wave 11.5 contracts', () => {
    const patchIdRoute = readRepo('src/app/api/broker/deal-card/[id]/route.ts');
    expect(patchIdRoute).toContain('dealNote: z.string().max(40).optional()');
    expect(patchIdRoute).toContain('dealNoteCode: z.string().max(40).optional()');

    const patchUpsert = readRepo('src/lib/workspace/summary/patch-upsert.ts');
    expect(patchUpsert).toContain('card4.dealNote');

    const kakaoPreview = readRepo('src/components/broker/deal-card/KakaoBubblePreview.tsx');
    expect(kakaoPreview).toContain('card4.dealNote?.trim()');

    const presendSheet = readRepo('src/components/broker/deal-card/PreSendConfirmationSheet.tsx');
    expect(presendSheet).toContain('data-testid="presend-deal-note"');

    const fromDealcard = readRepo('src/app/api/broker/workspace/im/from-dealcard/route.ts');
    expect(fromDealcard).toContain('dealCardSubPosture:');
    expect(fromDealcard).toContain('dealCardDealNote:');

    const imPointsGen = readRepo('src/domain/building/mobile-im/im-points-generator.ts');
    expect(imPointsGen).toContain('rentFreeIsOneTimeOrFirstYear');
    expect(imPointsGen).toContain('hasStaleFinancialHighlight');
  });
});
