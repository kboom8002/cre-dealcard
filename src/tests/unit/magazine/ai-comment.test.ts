import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';

const llm: { result: { content: string; isMock?: boolean } | Error } = {
  result: { content: '' },
};

vi.mock('@/lib/auth-guard', () => ({
  requireBroker: async () => ({ error: null, user: { id: 'u1' } }),
}));
vi.mock('@/ai/model-selector', () => ({ getModel: () => 'test-model' }));
vi.mock('@/lib/logger', () => ({
  createModuleLogger: () => ({ warn() {}, error() {}, info() {}, debug() {} }),
}));
vi.mock('@/ai/llm-client', () => {
  class LLMMockNotAllowedError extends Error {}
  return {
    LLMMockNotAllowedError,
    callLLM: async () => {
      if (llm.result instanceof Error) throw llm.result;
      return llm.result;
    },
  };
});

import { POST } from '@/app/api/broker/studio/ai-comment/route';
import {
  AI_COMMENT_SYSTEM_PROMPT,
  AI_COMMENT_WARNING_INPUT_NOT_IN_CONTEXT,
  aiCommentRequestSchema,
  aiCommentResponseSchema,
  findNumbersNotInContext,
} from '@/lib/magazine/ai-comment-schema';
import {
  normalizeMagazineEditorialCopy,
  normalizeStatutoryTaxCopy,
  repairAxiosClusterOutputBlock,
  repairCommentOutputBlock,
  repairDraftOutputBlock,
} from '@/ai/prompts/magazine-taskflow';

function req(body: unknown) {
  return new NextRequest('http://localhost/api/broker/studio/ai-comment', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

describe('ai-comment 스키마 계약', () => {
  it('{comment} 와 구 {context} 별칭을 모두 받는다', () => {
    expect(aiCommentRequestSchema.safeParse({ comment: ' 안녕 ' })).toMatchObject({ success: true, data: { comment: '안녕' } });
    expect(aiCommentRequestSchema.safeParse({ context: '별칭' })).toMatchObject({ success: true, data: { comment: '별칭' } });
    expect(aiCommentRequestSchema.safeParse({ comment: '   ' }).success).toBe(false);
    expect(aiCommentRequestSchema.safeParse({}).success).toBe(false);
  });

  it('응답 스키마: result.comment 필수', () => {
    expect(aiCommentResponseSchema.safeParse({ ok: true, result: { comment: 'x' } }).success).toBe(true);
    expect(aiCommentResponseSchema.safeParse({ ok: true, data: { comment: 'x' } }).success).toBe(false);
  });

  it("시스템 프롬프트/라우트 소스에 '지어내' 유도 문구가 없다", () => {
    expect(AI_COMMENT_SYSTEM_PROMPT).not.toContain('지어내');
    const src = fs.readFileSync(path.resolve(__dirname, '../../../app/api/broker/studio/ai-comment/route.ts'), 'utf-8');
    expect(src).not.toContain('지어내');
  });

  it('입력에 없는 숫자를 찾는다', () => {
    expect(findNumbersNotInContext('매수 문의가 30% 늘었습니다', '매수 문의가 늘어남')).toEqual(['30']);
    expect(findNumbersNotInContext('문의 30% 증가', '문의 30% 증가했다')).toEqual([]);
  });
});

describe('ai-comment 라우트', () => {
  it('Mock 응답은 502 로 거부한다', async () => {
    llm.result = { content: '모의 응답', isMock: true };
    const res = await POST(req({ comment: '금리 인하 기대' }));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe('LLM_UNAVAILABLE');
  });

  it('빈 응답은 502', async () => {
    llm.result = { content: '   ' };
    expect((await POST(req({ comment: '금리' }))).status).toBe(502);
  });

  it('정상 응답은 result.comment, 입력에 없는 숫자는 warnings 로 표시', async () => {
    llm.result = { content: '최근 매수 문의가 40% 늘었습니다.' };
    const res = await POST(req({ comment: '매수 문의가 늘어남' }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.result.comment).toContain('매수 문의');
    expect(json.warnings).toEqual([AI_COMMENT_WARNING_INPUT_NOT_IN_CONTEXT]);
  });

  it('숫자가 모두 입력에 있으면 warnings 없음, 구 {context} 요청도 처리', async () => {
    llm.result = { content: '문의가 30% 늘었습니다.' };
    const json = await (await POST(req({ context: '문의 30% 증가' }))).json();
    expect(json.ok).toBe(true);
    expect('warnings' in json).toBe(false);
  });

  it('잘못된 요청은 400', async () => {
    expect((await POST(req({}))).status).toBe(400);
  });
});

describe('magazine-taskflow Round 7 SSOT 정규화 계약', () => {
  it('normalizeStatutoryTaxCopy: 약칭 60조와 평가기간 전후 6개월을 법령 기준 문구로 교정한다', () => {
    expect(normalizeStatutoryTaxCopy('60조 관련 평가기간 전후 6개월 기준 적용')).toBe(
      '상증세법 제60조 관련 평가기간 증여일 전 6개월·후 3개월 기준 적용',
    );
    expect(normalizeMagazineEditorialCopy('대형 프랜차이즈가 임차 중입니다')).toBe(
      '대형 브랜드 매장이 입점해 있습니다',
    );
  });

  it('repairDraftOutputBlock: 1번 이슈와 중복되는 12배 표지 제목 재작성 시 거래액 지표명을 보존한다', () => {
    const dupTitle = '서울 오피스 10월 거래 전월의 12배';
    const { result } = repairDraftOutputBlock(
      {
        headline: dupTitle,
        briefingBody: '• 서울 오피스빌딩 10월 거래액이 전월의 12배로 집계됐습니다.',
      },
      '삼성동 브이플렉스 매각으로 서울 오피스빌딩 10월 거래액 전월의 약 12배',
      {
        monthLabel: '2026년 12월',
        preferredRegions: ['강남구'],
        fallbackHeadline: '서울 오피스 10월 거래 전월의 약 12배',
      },
    );

    expect(result.headline).toContain('거래액');
    expect(result.headline).toContain('12배');
    expect(result.briefingBody).toContain('약 12배');
  });

  it('repairAxiosClusterOutputBlock / repairCommentOutputBlock: 프랜차이즈 계약 단정 및 리모델링 연도 노출을 교정한다', () => {
    const cluster = repairAxiosClusterOutputBlock(
      [
        {
          id: 'issue-1',
          title: '상속세 및 증여세법 60조 평가 기준 점검',
          brief: '60조 관련 시가 평가 시 대형 프랜차이즈가 임차 중인 상가도 비교해 볼 수 있습니다.',
          channel: 'tax_wealth',
          sentiment: 'neutral',
          sources: ['세무경제'],
        },
      ],
      [
        {
          id: 'issue-1',
          title: '상속세 및 증여세법 제60조 평가 기준 점검',
          brief: '상증세법 제60조 기준에 따라 시가 산정 요건을 함께 확인합니다.',
          memoTone: 'lavender',
          channel: 'tax_wealth',
          sentiment: 'neutral',
          sources: ['세무경제'],
        },
      ],
      '상속세 및 증여세법 제60조 시가 대형 프랜차이즈',
    );
    expect(cluster.unitIssues[0].title).toContain('제60조');
    expect(cluster.unitIssues[0].brief).toContain('상증세법 제60조');
    expect(cluster.unitIssues[0].brief).toContain('대형 브랜드 매장');

    const commentRes = repairCommentOutputBlock(
      '1층 대형 프랜차이즈가 임차 중이며 2022년 외관 리모델링을 마쳤습니다.',
      '1층 대형 프랜차이즈 2022년 외관 리모델링',
    );
    expect(commentRes.comment).toContain('대형 브랜드 매장이 입점해 있');
    expect(commentRes.comment).toContain('2020년대 외관 리모델링');
    expect(commentRes.comment).not.toContain('2022년');
  });
});
