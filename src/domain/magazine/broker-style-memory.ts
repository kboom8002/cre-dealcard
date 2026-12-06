/**
 * src/domain/magazine/broker-style-memory.ts
 * WP-P1-4: 브로커 개인 문체 DNA (BYOD Editorial Style Memory)
 *
 * 원칙:
 *  - 최근 발행본(최대 5회)에서 중개사가 선택한 `toneStance`, `voicePreset`, 삭제한 상투어(`avoidPhrases`),
 *    그리고 최근 표지 제목(`recentHeadlines`)을 집계한다.
 *  - 전화번호·이메일·상세 지번(736-12 등) PII는 저장 전 100% 마스킹·배제한다.
 */
import { maskAddress, redactPiiInText } from '@/lib/magazine/pii';

export type StyleToneStance = 'positive' | 'neutral' | 'negative';
export type StyleVoicePreset = 'calm_advisor' | 'field_broker' | 'yield_focused';

export interface BrokerStyleProfile {
  preferredToneStance: StyleToneStance | null;
  preferredVoicePreset: StyleVoicePreset | null;
  avoidPhrases: string[];
  recentHeadlines: string[];
  sampleCount: number;
  updatedAt: string;
}

export interface EditionStyleSample {
  baselineContent?: unknown;
  publishedContent: unknown;
}

const LOT_OR_PHONE_TOKEN_RE = /\d{2,4}-\d{1,4}|\d{6,}|@/;
const KOREAN_STOPWORDS = new Set([
  '그리고',
  '하지만',
  '이번',
  '금주',
  '이달',
  '시장',
  '부동산',
  '상업용',
  '빌딩',
  '매물',
  '문의',
  '바랍니다',
  '있습니다',
  '합니다',
]);

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function sanitizePhraseToken(raw: string): string | null {
  const masked = redactPiiInText(maskAddress(raw))
    .replace(/[^\p{L}\p{N}\s·]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (masked.length < 2 || masked.length > 18) return null;
  if (LOT_OR_PHONE_TOKEN_RE.test(masked)) return null;
  if (/^\d+$/.test(masked)) return null;
  if (KOREAN_STOPWORDS.has(masked)) return null;
  if (masked.includes('[REDACTED') || masked.includes('***')) return null;
  return masked;
}

function extractDeletedPhrases(beforeText: string, afterText: string): string[] {
  if (!beforeText.trim() || !afterText.trim()) return [];
  const afterNorm = afterText.replace(/\s+/g, ' ');
  const beforeTokens = beforeText
    .split(/[\s,./|•·\-:\n]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && t.length <= 14);

  const removed: string[] = [];
  for (const tok of beforeTokens) {
    if (LOT_OR_PHONE_TOKEN_RE.test(tok)) continue;
    if (!afterNorm.includes(tok)) {
      const clean = sanitizePhraseToken(tok);
      if (clean && !removed.includes(clean)) {
        removed.push(clean);
      }
    }
    if (removed.length >= 6) break;
  }
  return removed;
}

export function deriveBrokerStyleProfile(
  samples: EditionStyleSample[],
  nowIso: string = new Date().toISOString(),
): BrokerStyleProfile {
  const recent = samples.slice(0, 5);
  const toneCounts = new Map<StyleToneStance, number>();
  const voiceCounts = new Map<StyleVoicePreset, number>();
  const avoidSet = new Set<string>();
  const recentHeadlines: string[] = [];

  for (const sample of recent) {
    const pub = asObj(sample.publishedContent);
    const base = asObj(sample.baselineContent);

    const rawTone = String(pub.toneStance ?? pub.tone_stance ?? '').trim();
    if (rawTone === 'positive' || rawTone === 'neutral' || rawTone === 'negative') {
      toneCounts.set(rawTone, (toneCounts.get(rawTone) ?? 0) + 1);
    }

    const rawVoice = String(pub.voicePreset ?? pub.voice_preset ?? '').trim();
    if (rawVoice === 'calm_advisor' || rawVoice === 'field_broker' || rawVoice === 'yield_focused') {
      voiceCounts.set(rawVoice, (voiceCounts.get(rawVoice) ?? 0) + 1);
    }

    const rawHeadline = typeof pub.headline === 'string' ? pub.headline.trim() : '';
    if (rawHeadline) {
      const safeHead = redactPiiInText(maskAddress(rawHeadline)).replace(/\s+/g, ' ').trim();
      if (safeHead && !LOT_OR_PHONE_TOKEN_RE.test(safeHead) && !recentHeadlines.includes(safeHead)) {
        recentHeadlines.push(safeHead.slice(0, 60));
      }
    }

    const beforeBrief = String(base.briefing ?? base.ai_briefing ?? '');
    const afterBrief = String(pub.briefing ?? pub.ai_briefing ?? '');
    for (const phrase of extractDeletedPhrases(beforeBrief, afterBrief)) {
      avoidSet.add(phrase);
      if (avoidSet.size >= 8) break;
    }
  }

  const preferredToneStance =
    Array.from(toneCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const preferredVoicePreset =
    Array.from(voiceCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    preferredToneStance,
    preferredVoicePreset,
    avoidPhrases: Array.from(avoidSet).slice(0, 8),
    recentHeadlines: recentHeadlines.slice(0, 5),
    sampleCount: recent.length,
    updatedAt: nowIso,
  };
}

export async function loadBrokerStyleProfile(
  supabase: { from: (table: string) => unknown },
  brokerUserId: string | null | undefined,
): Promise<BrokerStyleProfile | null> {
  if (!brokerUserId) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q = (supabase as any)
      .from('magazine_settings')
      .select('style_profile')
      .eq('broker_user_id', brokerUserId)
      .maybeSingle();
    const res = await q;
    const raw = res?.data?.style_profile;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    return {
      preferredToneStance:
        obj.preferredToneStance === 'positive' ||
        obj.preferredToneStance === 'neutral' ||
        obj.preferredToneStance === 'negative'
          ? obj.preferredToneStance
          : null,
      preferredVoicePreset:
        obj.preferredVoicePreset === 'calm_advisor' ||
        obj.preferredVoicePreset === 'field_broker' ||
        obj.preferredVoicePreset === 'yield_focused'
          ? obj.preferredVoicePreset
          : null,
      avoidPhrases: Array.isArray(obj.avoidPhrases)
        ? obj.avoidPhrases.filter((x): x is string => typeof x === 'string').slice(0, 8)
        : [],
      recentHeadlines: Array.isArray(obj.recentHeadlines)
        ? obj.recentHeadlines.filter((x): x is string => typeof x === 'string').slice(0, 5)
        : [],
      sampleCount: typeof obj.sampleCount === 'number' ? obj.sampleCount : 0,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export async function refreshBrokerStyleProfileNonBlocking(
  supabase: { from: (table: string) => unknown },
  brokerUserId: string,
  brokerKeys: string[],
  latestSample: EditionStyleSample,
): Promise<BrokerStyleProfile | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    const recentRes = await db
      .from('magazine_editions')
      .select('content')
      .in('broker_id', brokerKeys.length > 0 ? brokerKeys : [brokerUserId])
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(4);

    const historySamples: EditionStyleSample[] = Array.isArray(recentRes?.data)
      ? recentRes.data.map((r: { content?: unknown }) => ({ publishedContent: r.content }))
      : [];

    const profile = deriveBrokerStyleProfile([latestSample, ...historySamples]);

    await db
      .from('magazine_settings')
      .upsert(
        {
          broker_user_id: brokerUserId,
          style_profile: profile,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'broker_user_id' },
      );

    return profile;
  } catch {
    return null;
  }
}
