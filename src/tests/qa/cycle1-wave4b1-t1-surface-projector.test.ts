import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEALCARD_POSTURE_BADGE_LABELS,
  DEALCARD_RECIPIENT_CTAS,
  DEALCARD_SURFACE_LABELS,
  formatDealCardAreaProjection,
  projectDealCardSurface,
} from '@/lib/deal-card/surface-projector';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Cycle 1 Wave 4B-1 — Single DealCard surface projector SSOT', () => {
  it('projects consistent labels, compact ranges, ㎡ bands, posture badges, and CTAs across all 3 postures', () => {
    const income = projectDealCardSurface({
      posture: 'income',
      region: '마포구 동교동',
      use: '임대형 빌딩',
      area: '연면적 100평 이상 200평 미만',
      gfaPyung: 128.9,
      priceBand: '70억대',
      headline: '동교동 경의선숲길 근생빌딩',
      points: ['월 임대료 1,800만원대', '지상층 만실 운영', '공원 정면 입지'],
    });
    expect(income.areaLabel).toBe('연면적');
    expect(income.areaValue).toBe('100~200평');
    expect(income.areaSqmSuffix).toBe('약 330~665㎡');
    expect(income.priceLabel).toBe('매매 희망가');
    expect(income.postureBadgeLabel).toBe('임대수익형');
    expect(income.recipientCtas).toEqual(DEALCARD_RECIPIENT_CTAS);

    const owner = projectDealCardSurface({
      posture: 'owner_occupied',
      region: '강남구 역삼동',
      use: '사옥용 빌딩',
      area: '연면적 500~600평',
      gfaPyung: 540,
      priceBand: '180억대',
      headline: '역삼동 사옥용 빌딩',
      points: ['5층 공실 즉시 입주', '2~3층 잔금 시 명도', '주차 5대 이상 확보'],
    });
    expect(owner.postureBadgeLabel).toBe(DEALCARD_POSTURE_BADGE_LABELS.owner_occupied);
    expect(owner.areaLabel).toBe('연면적');
    expect(owner.areaValue).toBe('500~600평');
    expect(owner.areaSqmSuffix).toContain('㎡');

    const dev = projectDealCardSurface({
      posture: 'value_add',
      region: '마포구 서교동',
      use: '신축부지',
      area: '대지 50~100평',
      landAreaPyung: 55.3,
      priceBand: '60억대',
      headline: '서교동 2종일반주거 신축부지',
      points: ['명도 협의 중·3층 공실', '철거비 매수자 부담', '도로 4m 접면'],
    });
    expect(dev.areaLabel).toBe('대지');
    expect(dev.areaValue).toBe('50~100평');
    expect(dev.areaSqmSuffix).toBe('약 165~335㎡');
    expect(dev.postureBadgeLabel).toBe('신축·개발용');
  });

  it('handles hidden inquiry and unprefixed land postures cleanly', () => {
    const hidden = formatDealCardAreaProjection('별도 문의', {
      posture: 'income',
      areaMode: 'hidden',
    });
    expect(hidden.areaLabel).toBe(DEALCARD_SURFACE_LABELS.areaFallback);
    expect(hidden.areaSqmSuffix).toBeNull();

    const devUnprefixed = formatDealCardAreaProjection('50~100평', {
      posture: 'value_add',
    });
    expect(devUnprefixed.areaLabel).toBe('토지');
    expect(devUnprefixed.areaValue).toBe('50~100평');
  });

  it('wires all 4 DealCard surfaces to the shared surface-projector module', () => {
    expect(readSrc('src/components/broker/deal-card/KakaoBubblePreview.tsx')).toContain(
      'projectDealCardSurface',
    );
    expect(readSrc('src/components/broker/deal-card/PreSendConfirmationSheet.tsx')).toContain(
      'projectDealCardSurface',
    );
    expect(readSrc('src/app/(public)/dc/[id]/page.tsx')).toContain(
      'formatDealCardAreaProjection',
    );
    expect(readSrc('src/app/api/og/deal/[id]/kakao-v2/route.tsx')).toContain(
      'formatDealCardAreaProjection',
    );
  });
});
