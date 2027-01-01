import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repairDealCardLine, stripUngroundedNumbers } from '@/lib/deal-card/copy-limits';
import { finalizeDealCardCopyLine } from '@/lib/deal-card/ai-copy-finalize';
import {
  ensureMemoLeaseConstraintsInPoints,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';

describe('Cycle 1 Wave 5B — T1 Round-2 Craft, Constraint Preservation & Surface Parity', () => {
  it('Claude T1-05: does not duplicate "명도" when expanding "잔금시"', () => {
    const out = repairDealCardLine('잔금시 업무공간 명도 가능');
    const count = (out.match(/명도/g) || []).length;
    expect(count).toBe(1);
  });

  it('Claude T1-08: grounds "건폐60 용적200" without stripping numbers and drops dangling "용적률 이하"', () => {
    const ctx = '2종일반주거 건폐60 용적200 신축부지';
    const res = stripUngroundedNumbers('제2종일반주거지역 용적률 200% 이하', ctx);
    expect(res.stripped).toEqual([]);
    expect(res.cleaned).toContain('200%');

    const finalized = finalizeDealCardCopyLine('제2종일반주거지역 용적률 이하', {
      isHeadline: false,
      region: '서교동',
      use: '신축부지',
      factContext: '서교동 신축부지',
      posture: 'value_add',
    });
    expect(finalized.line).toBe('');
  });

  it('Claude T1-07: prefers current actual rent over post-RF rent when both are stated', () => {
    const memo = '월세 합계 4,680만(렌트프리 끝난 기준, 지금 들어오는 건 4,060만)';
    const sum = sumMemoMonthlyRentManwon(memo);
    expect(sum.totalMonthlyRentManwon).toBe(4060);
  });

  it('ChatGPT T1-01 & Claude T1-10: softens unverified "신축 가능" and filters abstract "임차 구성"', () => {
    const devLine = finalizeDealCardCopyLine('신축 가능한 송파권 개발부지', {
      isHeadline: false,
      region: '송파동',
      use: '신축부지',
      factContext: '철거 전 명도 협의 필요, 스포츠센터 신축 가능 여부 미확인',
      posture: 'value_add',
      isDevSite: true,
    });
    expect(devLine.line).not.toContain('신축 가능한');

    const abstractTenant = finalizeDealCardCopyLine('식음료·생활편의 업종 임차 구성', {
      isHeadline: false,
      region: '역삼동',
      use: '근린생활시설',
      factContext: '1층 카페, 2층 치과, 3층 세무사무소, 4층 필라테스',
      posture: 'income',
    });
    expect(abstractTenant.line).toBe('');
  });

  it('ChatGPT T1-02, T1-03, T1-04 & Claude T1-06: preserves vacancy, unsettled handover, and partial RF scope', () => {
    const partialRfPts = ensureMemoLeaseConstraintsInPoints(
      '월세 계약 3건 중 2층만 연 1개월 렌트프리, 1층 보증금 1억 월세 800만, 3층 전세 4억',
      ['역세권 상권 입지', '주차 5대 이상 확보', '보증금 2억대·전세 포함·연 1개월 렌트프리'],
      { posture: 'income' },
    );
    expect(partialRfPts.some((p) => p.includes('일부') && p.includes('렌트프리'))).toBe(true);

    const vacancyPts = ensureMemoLeaseConstraintsInPoints(
      '5층 62평 공실, 1층 카페 영업 중, 매매가 90억',
      ['1층 카페 임차 운영', '주차 5대 이상 확보', '5층 추가 임대 시 수익 개선 여력'],
      { posture: 'income' },
    );
    expect(vacancyPts.some((p) => p.includes('공실'))).toBe(true);

    const ownerPts = ensureMemoLeaseConstraintsInPoints(
      '3~5층 공실, 전층 명도 미합의, 잔금일 전체 입주 불가',
      ['3~5층 공실 직접 입주 검토', '자주식 주차 5대 이상 확보', '배후 업무 수요 형성'],
      { posture: 'owner_occupied' },
    );
    expect(ownerPts.some((p) => p.includes('명도 미합의'))).toBe(true);
    expect(ownerPts.some((p) => p.includes('공실'))).toBe(true);
  });

  it('ChatGPT T1-05, Claude T1-09/T1-12 & ChatGPT T2-05: source parity, truthful copy, and IM timeout recovery', () => {
    const previewCol = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx'),
      'utf8',
    );
    expect(previewCol).not.toContain('"상업용 부동산 중개"');

    const presend = fs.readFileSync(
      path.join(process.cwd(), 'src/components/broker/deal-card/PreSendConfirmationSheet.tsx'),
      'utf8',
    );
    expect(presend).not.toContain('[변경사항 공개본에 반영]');
    expect(presend).not.toContain('수정 중인 초안이 아닌 현재 고객이 보는 공개본을 공유·복사합니다');
    expect(presend).toContain('DEALCARD_SURFACE_LABELS.price');

    const dealcardsPage = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/dealcards/page.tsx'),
      'utf8',
    );
    expect(dealcardsPage).not.toContain('[메모로 딜카드 생성하기]');
    expect(dealcardsPage).toContain('[메모로 딜카드 초안 만들기]');
    expect(dealcardsPage).toContain('40_000');
    expect(dealcardsPage).toContain('/api/broker/workspace/summary');
  });
});
