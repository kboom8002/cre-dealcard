import { describe, expect, it } from 'vitest';
import { parseCouncilReply } from '@/lib/qa/frontier-council';

describe('Frontier Council — Tolerant Web-App Reply Parser', () => {
  it('recovers valid JSON from chat chatter, markdown fences, smart quotes, and trailing commas', () => {
    const messyRaw = [
      '안녕하세요! 동봉해 주신 증거 번들 3종을 정밀 검토한 결과입니다.',
      '```json',
      '{',
      '  “schemaVersion”: “cre-council/1.0”,',
      '  “provider”: “openai”,',
      '  “modelLabel”: “ChatGPT o3-pro Web”,',
      '  “controlScores”: { “Sample-K”: 1.5, “Sample-L”: 1.7, “Sample-M”: 1.6, “Sample-P”: 4.6, },',
      '  “findings”: [',
      '    {',
      '      “surfaceKind”: “web”,',
      '      “routePath”: “/broker/w/dealcards”,',
      '      “targetAxisId”: “U1_first10s_clarity”,',
      '      “rootCause”: “CONTRACT_CHOICE”,',
      '      “severity”: “major”,',
      '      “selectorOrAnchor”: “ws-share-kakao-btn”,',
      '      “spanQuote”: “카톡으로 보내기 블라인드 보호”,',
      '      “affectedPersonas”: [“BRK-UX-01”, “BRK-UX-06”, “BRK-UX-10”],',
      '      “huntOrigin”: “taxonomy”,',
      '      “titleKo”: “2026-12-06 기준 서초동 1364-28 010-1234-5678 마스킹 검증”,',
      '      “summaryKo”: “slk.secretToken123 및 broker@example.com 살균 확인”,',
      '      “suggestedFixKo”: “안전 안내 보강”,',
      '    },',
      '  ],',
      '}',
      '```',
      '추가 문의 사항이 있으시면 말씀해 주세요!',
    ].join('\n');

    const res = parseCouncilReply(messyRaw, 'chatgpt');
    expect(res.ok).toBe(true);
    expect(res.reply?.provider).toBe('chatgpt');
    expect(res.reply?.findings).toHaveLength(1);

    const f = res.reply!.findings[0];
    // Sealed holdout personas BRK-UX-06 & BRK-UX-10 must be stripped with warnings
    expect(f.affectedPersonas).toEqual(['BRK-UX-01']);
    expect(res.warnings.some((w) => w.includes('BRK-UX-06'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('BRK-UX-10'))).toBe(true);

    // ISO date preserved while jibun, phone, token, and email are scrubbed
    expect(f.titleKo).toContain('2026-12-06');
    expect(f.titleKo).not.toContain('1364-28');
    expect(f.titleKo).not.toContain('010-1234-5678');
    expect(f.summaryKo).not.toContain('slk.secretToken123');
    expect(f.summaryKo).not.toContain('broker@example.com');
  });

  it('fails cleanly when controlScores are missing or non-numeric', () => {
    const missingControls = JSON.stringify({
      schemaVersion: 'cre-council/1.0',
      provider: 'claude',
      controlScores: { 'Sample-K': 1.5, 'Sample-L': 1.6 },
      findings: [],
    });
    const res = parseCouncilReply(missingControls, 'claude');
    expect(res.ok).toBe(false);
    expect(res.errorKo).toContain('Sample-M');
  });

  it('caps open-ended findings at openEndedMaxFindings (2) and infers surfaceKind', () => {
    const raw = JSON.stringify({
      schemaVersion: 'cre-council/1.0',
      provider: 'gemini',
      controlScores: { 'Sample-K': 1.4, 'Sample-L': 1.5, 'Sample-M': 1.6, 'Sample-P': 4.5 },
      findings: [1, 2, 3].map((n) => ({
        artifactRef: { posture: 'income', archetype: 'A24' },
        targetAxisId: 'U2_visual_ergonomics',
        rootCause: 'IMPL_DEFECT',
        severity: 'minor',
        selectorOrAnchor: 'A24',
        spanQuote: 'RENT ROLL 층별 임대 현황',
        affectedPersonas: [],
        huntOrigin: 'open',
        titleKo: `신종 결손 ${n}`,
        summaryKo: '요약',
        suggestedFixKo: '수정',
      })),
    });

    const res = parseCouncilReply(raw, 'gemini');
    expect(res.ok).toBe(true);
    expect(res.reply?.findings).toHaveLength(2);
    expect(res.reply?.findings[0].surfaceKind).toBe('im_slide');
    expect(res.reply?.findings[0].affectedPersonas).toEqual(['BRK-UX-01']);
    expect(res.warnings.some((w) => w.includes('상한'))).toBe(true);
  });
});
