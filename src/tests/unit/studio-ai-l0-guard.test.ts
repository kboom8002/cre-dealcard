import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockRequireBroker = vi.fn();
const mockCallLLM = vi.fn();
const mockAssertStudioDealOwner = vi.fn();
const mockGetProject = vi.fn();

vi.mock('@/lib/auth-guard', () => ({
  requireBroker: (...args: unknown[]) => mockRequireBroker(...args),
}));

vi.mock('@/ai/llm-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ai/llm-client')>();
  return {
    ...actual,
    callLLM: (...args: unknown[]) => mockCallLLM(...args),
  };
});

vi.mock('@/lib/authz/studio-owner', () => ({
  assertStudioDealOwner: (...args: unknown[]) => mockAssertStudioDealOwner(...args),
}));

vi.mock('@/domain/building/pptx-studio/studio-service', () => ({
  studioService: {
    getProject: (...args: unknown[]) => mockGetProject(...args),
    findProjectByDealId: (...args: unknown[]) => mockGetProject(...args),
  },
}));

import {
  auditStudioAiCopyL0,
  buildStudioAiL0PromptGuard,
  enforceStudioAiCopyL0,
} from '@/domain/building/mobile-im/studio-ai-l0-guard';
import { POST as postStudioAiText } from '@/app/api/broker/basic-im-studio/[id]/ai-text/route';

describe('Studio AI Inline L0 Guard (Track 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireBroker.mockResolvedValue({
      user: { id: 'broker-l0-tester' },
      role: 'broker',
    });
    mockAssertStudioDealOwner.mockResolvedValue(null);
  });

  it('audits L0-AI-01..06 accurately and avoids false positives on non-yield ratios', () => {
    const cleanOccupancy = auditStudioAiCopyL0(
      '현행 임대 가동률 100%, 건폐율 58%, 용적률 235%, 공시지가 연 +4.3% 상승 추세를 보입니다.',
      { posture: 'income' },
    );
    expect(cleanOccupancy.ok).toBe(true);
    expect(cleanOccupancy.violations).toEqual([]);

    const yieldMissingQual = auditStudioAiCopyL0('현행 임대수익률 3.68%를 기록 중입니다.', { posture: 'income' });
    expect(yieldMissingQual.ok).toBe(false);
    expect(yieldMissingQual.p0Count).toBe(0);
    expect(yieldMissingQual.p1Count).toBe(1);
    expect(yieldMissingQual.violations[0]?.code).toBe('L0-AI-02');

    const rule77P0 = auditStudioAiCopyL0('환산보증금 9억 이하 매물로 5% 상한 일괄 적용됩니다.');
    expect(rule77P0.p0Count).toBeGreaterThanOrEqual(1);
    expect(rule77P0.violations.some((v) => v.code === 'L0-AI-03' && v.severity === 'P0')).toBe(true);

    const devConfirmedP0 = auditStudioAiCopyL0('용적률 가중평균 적용 확정 및 합필 인허가 확정입니다.', {
      posture: 'development',
    });
    expect(devConfirmedP0.violations.some((v) => v.code === 'L0-AI-04' && v.severity === 'P0')).toBe(true);

    const ownerRentP0 = auditStudioAiCopyL0('현행 임대수익률 3.5%의 안정적 임대 현금흐름을 확보했습니다.', {
      posture: 'owner_occupied',
    });
    expect(ownerRentP0.violations.some((v) => v.code === 'L0-AI-04' && v.severity === 'P0')).toBe(true);

    const vacantCashflowP0 = auditStudioAiCopyL0('현행 계약 기준 연 수익률 및 안정적 현금흐름을 창출합니다.', {
      posture: 'income',
      isAllVacant: true,
    });
    expect(vacantCashflowP0.violations.some((v) => v.code === 'L0-AI-04' && v.severity === 'P0')).toBe(true);

    const blindLeakP0 = auditStudioAiCopyL0('청람프라자(서원구 삼성동 123-45번지) 상위 1개 임차 비중 56.4% 010-1234-5678', {
      isBlind: true,
      rawBuildingName: '청람프라자',
    });
    expect(blindLeakP0.violations.some((v) => v.code === 'L0-AI-05' && v.severity === 'P0')).toBe(true);

    // Regression guards for whitebox false-positives fixed from Frontier IM Council audit
    expect(
      auditStudioAiCopyL0('한 회사가 모두 쓸 수 있습니다. 두 층 중 한 층 더 쓸 수 있습니다.', {
        posture: 'owner_occupied',
      }).ok,
    ).toBe(true);
    expect(
      auditStudioAiCopyL0('강 남 역 빌 딩 매 매 검 토 중입니다.', { posture: 'income' }).violations.some(
        (v) => v.code === 'L0-AI-01' && v.severity === 'P0',
      ),
    ).toBe(true);
    expect(
      auditStudioAiCopyL0('동교동 일대 건물로 2027-01-31 계약 만기가 도래합니다.', {
        isBlind: true,
        rawBuildingName: '청람프라자',
      }).ok,
    ).toBe(true);
    expect(
      auditStudioAiCopyL0('환산보증금 19억 원 초과 상가 계약으로 별도 법률 검토 대상입니다.', {
        posture: 'income',
      }).ok,
    ).toBe(true);
    expect(
      auditStudioAiCopyL0('용적률 확정은 인허가 단계에서 이뤄지며 관할 조례 확인 필요합니다.', {
        posture: 'development',
      }).ok,
    ).toBe(true);
    expect(
      auditStudioAiCopyL0('4~12층은 본사가 입주하고 1~3층 임대차 승계분의 월 임대료 합계는 8,200만 원입니다.', {
        posture: 'owner_occupied',
        hasRetainedLease: true,
      }).ok,
    ).toBe(true);

    const promptGuard = buildStudioAiL0PromptGuard({ posture: 'development', isBlind: true, isAllVacant: true });
    expect(promptGuard).toContain('가중평균');
    expect(promptGuard).toContain('블라인드');
    expect(promptGuard).toContain('전 층 공실');
  });

  it('enforceStudioAiCopyL0 auto-repairs P1 qualifiers and safe hygiene/lexicon tokens deterministically', () => {
    const repairedIncome = enforceStudioAiCopyL0(
      '전면m 접면 자산으로 세입자 교체를 통한 현행 임대수익률 3.68%를 기록하며 5% 증액 협의가 가능합니다.',
      { posture: 'income' },
    );
    expect(repairedIncome.audit.ok).toBe(true);
    expect(repairedIncome.audit.p0Count).toBe(0);
    expect(repairedIncome.text).toContain('운영비·제세공과금 차감 전 기준');
    expect(repairedIncome.text).toContain('환산보증금·계약갱신요구권 별도 법률 검토');
    expect(repairedIncome.text).toContain('전면 도로');
    expect(repairedIncome.text).toContain('임차인');
    expect(repairedIncome.autoRepaired).toEqual(
      expect.arrayContaining(['lexicon_sanitized', 'hygiene_fixed', 'yield_opex_qualifier', 'rule77_legal_caveat']),
    );

    const repairedHotel = enforceStudioAiCopyL0('영업이익률 41% 적용 시 영업이익 약 7.95억 원 수준입니다.', {
      posture: 'operating',
    });
    expect(repairedHotel.audit.ok).toBe(true);
    expect(repairedHotel.text).toContain('추정 영업총이익(수수료·적립금 차감 전)');

    const repairedDev = enforceStudioAiCopyL0('면적 가중평균 320% 검토 용적률입니다.', {
      posture: 'development',
    });
    expect(repairedDev.audit.ok).toBe(true);
    expect(repairedDev.text).toContain('관할 조례·단일 대지 요건 및 인허가 확인 필요');
  });

  it('POST /api/broker/basic-im-studio/[id]/ai-text repairs LLM P0 via 2nd attempt, auto-repairs P1 in 1 call, and falls back when P0 persists', async () => {
    mockGetProject.mockResolvedValue({
      id: 'proj-l0-01',
      dealId: 'deal-l0-01',
      title: '청람타워 Basic IM',
      buildingContext: {
        buildingName: '청람타워',
        address: '샘플특별시 한빛구 청람대로 일대',
        askingPriceManwon: 1_850_000,
        posture: 'income',
      },
      slides: [
        {
          id: 'slide-yield',
          dataKey: 'yield',
          slideOverrides: {
            askingPrice: '185억 원',
            grossYield: '3.68%',
            annualRent: '6.48억 원',
            zoning: '제3종일반주거지역',
          },
        },
      ],
    });

    // Case A: Attempt 1 fails L0 P0 (owner-use rental leak would only trigger for owner_occupied; use guaranteed lexicon+Rule77 P0 here), Attempt 2 succeeds & gets P1 qualifier auto-repaired
    mockCallLLM
      .mockResolvedValueOnce({
        content: JSON.stringify({
          refinedText: '수익률 보장 상품으로 환산보증금 9억 기준 5% 상한 일괄 적용됩니다.',
        }),
      })
      .mockResolvedValueOnce({
        content: JSON.stringify({
          refinedText: '매매 희망가 185억 원 기준 현행 임대수익률 3.68%(연 임대수입 6.48억 원)입니다.',
        }),
      });

    const resRepaired = await postStudioAiText(
      new NextRequest('http://localhost:3000/api/broker/basic-im-studio/proj-l0-01/ai-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slideId: 'slide-yield',
          dataKey: 'yield',
          fieldKey: 'yieldNotes',
          currentText: '매매 희망가 185억 원, 수익률 3.68%, 연 6.48억 원',
          tone: 'balanced',
        }),
      }),
      { params: Promise.resolve({ id: 'proj-l0-01' }) },
    );
    const jsonRepaired = await resRepaired.json();
    expect(resRepaired.status).toBe(200);
    expect(jsonRepaired.source).toBe('llm');
    expect(jsonRepaired.l0Guard.p0Count).toBe(0);
    expect(jsonRepaired.refinedText).toContain('운영비·제세공과금 차감 전 기준');
    expect(mockCallLLM).toHaveBeenCalledTimes(2);
    expect(mockCallLLM.mock.calls[1][0].userPrompt).toContain('[L0-AI-03]');

    // Case B: Persistent P0 across both attempts (blind building name + phone PII) triggers safe deterministic fallback
    mockCallLLM.mockClear();
    mockGetProject.mockResolvedValue({
      id: 'proj-l0-02',
      dealId: 'deal-l0-02',
      title: '청람타워 Basic IM',
      buildingContext: {
        buildingName: '청람타워',
        address: '샘플특별시 한빛구 일대',
        askingPriceManwon: 1_320_000,
        posture: 'income',
        isBlind: true,
      },
      slides: [
        {
          id: 'slide-highlights',
          dataKey: 'highlights',
          slideOverrides: {
            askingPrice: '132억 원',
            isBlind: true,
            zoning: '제2종일반주거지역',
          },
        },
      ],
    });
    mockCallLLM
      .mockResolvedValueOnce({
        content: JSON.stringify({ refinedText: '청람타워(123-45번지) 문의 010-5555-6666 바랍니다.' }),
      })
      .mockResolvedValueOnce({
        content: JSON.stringify({ refinedText: '여전히 123-45번지 문의 010-5555-6666 남깁니다.' }),
      });

    const resFallback = await postStudioAiText(
      new NextRequest('http://localhost:3000/api/broker/basic-im-studio/proj-l0-02/ai-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slideId: 'slide-highlights',
          dataKey: 'highlights',
          fieldKey: 'leadSentence',
          currentText: '',
          tone: 'conservative',
        }),
      }),
      { params: Promise.resolve({ id: 'proj-l0-02' }) },
    );
    const jsonFallback = await resFallback.json();
    expect(resFallback.status).toBe(200);
    expect(jsonFallback.source).toBe('deterministic_fallback');
    expect(jsonFallback.l0Guard.ok).toBe(true);
    expect(jsonFallback.refinedText).not.toContain('청람타워');
    expect(jsonFallback.refinedText).not.toContain('010-5555-6666');

    // Case C: Bypass deterministic mode respects owner_occupied & isAllVacant without generating rental cashflow
    const resOwner = await postStudioAiText(
      new NextRequest('http://localhost:3000/api/broker/basic-im-studio/proj-l0-02/ai-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-bypass': '1' },
        body: JSON.stringify({
          slideId: 'slide-highlights',
          dataKey: 'highlights',
          fieldKey: 'leadSentence',
          currentText: '',
          tone: 'balanced',
          overrides: { posture: 'owner_occupied', askingPrice: '160억 원', zoning: '일반상업지역' },
        }),
      }),
      { params: Promise.resolve({ id: 'proj-l0-02' }) },
    );
    const jsonOwner = await resOwner.json();
    expect(jsonOwner.l0Guard.ok).toBe(true);
    expect(jsonOwner.refinedText).toContain('사옥');
    expect(jsonOwner.refinedText).not.toContain('현행 임대수익률');

    const resVacant = await postStudioAiText(
      new NextRequest('http://localhost:3000/api/broker/basic-im-studio/proj-l0-02/ai-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-bypass': '1' },
        body: JSON.stringify({
          slideId: 'slide-yield',
          dataKey: 'yield',
          fieldKey: 'yieldNotes',
          currentText: '',
          tone: 'balanced',
          overrides: { posture: 'income', vacancySignal: '전 층 공실 100%', isAllVacant: true },
        }),
      }),
      { params: Promise.resolve({ id: 'proj-l0-02' }) },
    );
    const jsonVacant = await resVacant.json();
    expect(jsonVacant.l0Guard.ok).toBe(true);
    expect(jsonVacant.refinedText).toContain('전 층 공실');
    expect(jsonVacant.refinedText).not.toContain('현행 임대수익률');
  });
});
