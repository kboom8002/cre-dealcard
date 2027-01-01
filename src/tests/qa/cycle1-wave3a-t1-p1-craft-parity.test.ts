import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deriveDealCardHeadline } from '@/lib/deal-card/copy-limits';
import {
  ensureMemoLeaseConstraintsInPoints,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Cycle 1 Wave 3-A — T1 P1 copy honesty, constraints & preview/dc/OG parity', () => {
  it('does not invent "역세권" in dev headline when memo/points lack station evidence', () => {
    const headline = deriveDealCardHeadline({
      region: '마포구 서교동',
      use: '신축부지',
      posture: 'value_add',
      points: ['제2종일반주거지역', '명도 협의 진행 중', '철거비 매수자 부담'],
    });
    expect(headline).not.toContain('역세권');
    expect(headline).toContain('신축부지');

    const withStation = deriveDealCardHeadline({
      region: '마포구 서교동',
      use: '신축부지',
      posture: 'value_add',
      points: ['홍대입구역 도보 4분', '명도 협의 진행 중', '철거비 매수자 부담'],
    });
    expect(withStation).toContain('신축부지');
  });

  it('prioritizes explicit dev constraints and avoids ungrounded spin fallbacks', () => {
    const card = parseMemoIntoCard4(
      [
        '서울 마포구 서교동 신축부지 매매 65억',
        '대지 60평 / 제2종일반주거지역 / 도로 4m',
        '명도 아직 안끝남 / 3층 공실 / 지하 전세 8천',
        '2층 렌트프리 2개월 / 철거비 매수자 부담 / 인허가 미확정',
      ].join('\n'),
    );
    const joined = card.points.join(' | ');
    expect(joined).toMatch(/명도|인허가|철거비|공실/);
    expect(joined).not.toContain('안정 운영');
    expect(joined).not.toContain('업종 재구성·수익 개선 여지');
    expect(joined).not.toContain('배후 업무·상업 수요 형성');
  });

  it('prioritizes owner-occupied eviction/handover constraints and forbids "단독 사옥" when retained tenants exist', () => {
    const card = parseMemoIntoCard4(
      [
        '서울 강서구 마곡동 사옥용 빌딩 매매 110억',
        '연면적 250평 / 주차 5대',
        '전층 명도 미합의 / 잔금일 전체 입주 불가 / 4층 전세 승계',
        '5층 공실 즉시 입주 / 2~3층 잔금 시 명도',
      ].join('\n'),
    );
    const joined = card.points.join(' | ');
    expect(joined).toMatch(/명도|입주|전세\s*승계/);
    expect(joined).not.toContain('단독 사옥');
  });

  it('preserves rent-free duration and recurrence instead of flattening to "일부 렌트프리"', () => {
    const m1 = '총 보증금 2억 2700만원(전세 포함)\n매년 1개월 렌트프리\n3층 전세 1억';
    const p1 = ensureMemoLeaseConstraintsInPoints(m1, ['역세권', '주차 확보', '안내 가능']);
    expect(p1[2]).toContain('매년 1개월 렌트프리');

    const m2 = '보증금 합계 3억 4600만원(전세 포함)\n첫해 2개월 렌트프리\n4층 전세 1억';
    const p2 = ensureMemoLeaseConstraintsInPoints(m2, ['역세권', '주차 확보', '안내 가능']);
    expect(p2[2]).toContain('첫해 2개월 렌트프리');
  });

  it('keeps ai-copy, Card4ConfirmCard, KakaoBubblePreview, OG, and teaser-projector parity contracts', () => {
    const aiCopySrc = readSrc('src/app/api/broker/deal-card/ai-copy/route.ts');
    expect(aiCopySrc).not.toContain("'배후 상권 임차 수요 형성'");
    expect(aiCopySrc).not.toContain("'업종 재구성·수익 개선 여지'");
    expect(aiCopySrc).not.toContain("'배후 업무·상업 수요 형성'");

    const card4Src = readSrc('src/components/broker/deal-card/Card4ConfirmCard.tsx');
    expect(card4Src).toContain('enrichedMeta?.matched && !hasAiFallbackWarning');
    expect(card4Src).toContain("label: '직접 입력'");
    expect(card4Src).not.toContain("'AI로 6개 추천'");

    const bubbleSrc = readSrc('src/components/broker/deal-card/KakaoBubblePreview.tsx');
    expect(bubbleSrc).toContain('매매 희망가');
    expect(bubbleSrc).toContain('dealcard-detail-posture-badge');
    expect(bubbleSrc).toContain('연락처 복사');

    const ogSrc = readSrc('src/app/api/og/deal/[id]/kakao-v2/route.tsx');
    expect(ogSrc).toContain('ogAreaFieldLabel');
    expect(ogSrc).toContain('{ogAreaFieldLabel}');

    const teaserSrc = readSrc('src/domain/deal/teaser/teaser-projector.ts');
    expect(teaserSrc).toContain("postureLabel = '사옥용'");
  });
});
