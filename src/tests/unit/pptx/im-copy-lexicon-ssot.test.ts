import { describe, it, expect } from 'vitest';
import {
  auditImCopyLexicon,
  buildImCopyLexiconPromptGuard,
  IM_FORBIDDEN_GUARANTEE_RE,
  IM_FORBIDDEN_HYPE_RE,
  IM_FORBIDDEN_JARGON_RE,
  IM_FORBIDDEN_META_EXCUSE_RE,
  IM_FORBIDDEN_PERSONA_RE,
  IM_FORBIDDEN_UNVERIFIED_LEGAL_LIMIT_RE,
  IM_PREFERRED_TERMS,
  sanitizeImCopyLexicon,
} from '@/domain/building/mobile-im/im-copy-lexicon-ssot';

describe('IM Copy Lexicon SSOT (im-copy-lexicon-ssot.ts)', () => {
  it('flags forbidden guarantees, hype cliches, jargon, persona labels, unverified legal claims, and meta excuses', () => {
    expect(IM_FORBIDDEN_GUARANTEE_RE.test('매수 추천 및 수익률 보장 상품')).toBe(true);
    expect(IM_FORBIDDEN_HYPE_RE.test('희소성을 겸비한 독보적 빌딩이며 배후수요가 풍부하며')).toBe(true);
    expect(IM_FORBIDDEN_JARGON_RE.test('세입자 명도 완료 · 캡레이트 4.2% · 밸류업')).toBe(true);
    expect(IM_FORBIDDEN_PERSONA_RE.test('60대 자산가 맞춤 수익형 건물')).toBe(true);
    expect(IM_FORBIDDEN_UNVERIFIED_LEGAL_LIMIT_RE.test('용적률 상한 완화 확정 및 허가 없는 증축 가능')).toBe(true);
    expect(IM_FORBIDDEN_META_EXCUSE_RE.test('필지별 내역 미확보로 비워 둡니다')).toBe(true);

    const audit = auditImCopyLexicon(
      '60대 자산가 추천: 세입자 교체를 통한 밸류업으로 희소성을 겸비한 수익 보장 매물, 용적률 상한 완화 확정',
    );
    expect(audit.ok).toBe(false);
    const categories = new Set(audit.hits.map((h) => h.category));
    expect(categories.has('persona')).toBe(true);
    expect(categories.has('jargon')).toBe(true);
    expect(categories.has('hype')).toBe(true);
    expect(categories.has('guarantee')).toBe(true);
    expect(categories.has('unverified_legal_limit')).toBe(true);
  });

  it('sanitizes jargon, hype, and guarantee phrases into preferred institutional CRE terms', () => {
    const raw =
      '세입자 교체를 통한 밸류업 전략으로 희소성을 겸비한 입지와 캡레이트 4.5%가 뒷받침되며 임차 유동성이 풍부하며 매수 추천 대상입니다.';
    const cleaned = sanitizeImCopyLexicon(raw);

    expect(cleaned).not.toContain('세입자');
    expect(cleaned).not.toContain('밸류업');
    expect(cleaned).not.toContain('희소성');
    expect(cleaned).not.toContain('캡레이트');
    expect(cleaned).not.toContain('풍부하며');
    expect(cleaned).not.toContain('매수 추천');

    expect(cleaned).toContain(IM_PREFERRED_TERMS['세입자']);
    expect(cleaned).toContain('자본환원율(Cap Rate)');
  });

  it('passes valid grounded CRE IM copy without false positives', () => {
    const clean =
      '테헤란로 역세권 도보 3분 입지, 제3종일반주거지역 대지 462.8㎡ 규모의 오피스 빌딩입니다. 보증금 4억 원, 월 임대료 2,850만 원 기준 현행 자본환원율(Cap Rate) 4.18%를 유지하고 있습니다.';
    const audit = auditImCopyLexicon(clean);
    expect(audit.ok).toBe(true);
    expect(audit.hits).toEqual([]);
    expect(buildImCopyLexiconPromptGuard()).toContain('SSOT');
  });

  it('preserves road-width metrics like 전면 10m while masking street numbers', async () => {
    const { maskImAddressInProse, maskImAddressToDong } = await import(
      '@/domain/building/mobile-im/disclosure-policy'
    );
    const maskedProse = maskImAddressInProse('전면 10m 도로 접면, 서초동 123-45 소재');
    expect(maskedProse).toContain('전면 10m');
    expect(maskedProse).not.toContain('123-45');
    expect(maskedProse).not.toContain('전면m');
    expect(maskImAddressToDong('서울특별시 강남구 역삼동 123-45')).toBe('서울특별시 강남구 역삼동');
  });
});
