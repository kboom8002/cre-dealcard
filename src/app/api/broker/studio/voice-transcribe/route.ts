import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { callLLM, LLMMockNotAllowedError } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';
import {
  buildTf8BriefingPolishPrompt,
  repairBriefingPolishOutputBlock,
} from '@/ai/prompts/magazine-taskflow';
import { formatMarketBriefingThreeBullets, MARKET_BRIEFING_LINE_MAX_CHARS } from '@/domain/magazine/issue-clustering';
import { requireBroker } from '@/lib/auth-guard';
import { AI_SERVER_UNAVAILABLE_KO, enforceBrokerAiQuota, isLLMMockNotAllowedError } from '@/lib/ai-quota-guard';
import { maskAddress, redactPiiInText } from '@/lib/magazine/pii';

export const maxDuration = 45;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (≤30s memo)

const jsonRequestSchema = z.object({
  transcript: z.string().trim().min(2, '음성 메모 내용이 너무 짧습니다.').max(1500),
  fallbackContext: z.string().trim().max(800).optional(),
  cadence: z.enum(['daily', 'weekly', 'monthly']).optional().default('weekly'),
  toneStance: z.enum(['positive', 'neutral', 'negative']).optional().default('neutral'),
});

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

async function transcribeAudioBlob(file: Blob): Promise<{ ok: true; text: string } | { ok: false; code: string; message: string }> {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 'VOICE_STT_KEY_MISSING',
      message: '서버 음성인식 키가 설정되지 않았습니다. 크롬/엣지 브라우저의 실시간 음성 받아쓰기를 이용해 주세요.',
    };
  }

  const form = new FormData();
  form.append('file', file, 'memo.webm');
  form.append('model', 'whisper-1');
  form.append('language', 'ko');

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    return { ok: false, code: 'STT_FAILED', message: '음성 인식 처리에 실패했습니다. 다시 말씀해 주세요.' };
  }
  const data = (await res.json().catch(() => ({}))) as { text?: string };
  const text = (data.text || '').trim();
  if (text.length < 2) {
    return { ok: false, code: 'EMPTY_SPEECH', message: '인식된 음성이 없습니다. 마이크 가까이에서 말씀해 주세요.' };
  }
  return { ok: true, text };
}

/**
 * POST /api/broker/studio/voice-transcribe
 * WP-P1-4: 시니어 중개사용 음성 메모 → 3줄 44자 개조식 시장 브리핑 변환 엔드포인트
 */
export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  const quotaErr = await enforceBrokerAiQuota(req, auth.user?.id ?? '', 'studio_voice_transcribe');
  if (quotaErr) return quotaErr;

  let rawTranscript = '';
  let fallbackContext = '';
  let cadence: 'daily' | 'weekly' | 'monthly' = 'weekly';
  let toneStance: 'positive' | 'neutral' | 'negative' = 'neutral';

  const contentType = req.headers.get('content-type') || '';
  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData().catch(() => null);
    const audio = formData?.get('audio');
    if (!(audio instanceof Blob)) {
      return fail(400, 'MISSING_AUDIO', '오디오 파일이 전달되지 않았습니다.');
    }
    if (audio.size > MAX_AUDIO_BYTES) {
      return fail(413, 'AUDIO_TOO_LARGE', '30초 이내(4MB 이하) 음성 메모만 변환할 수 있습니다.');
    }
    const stt = await transcribeAudioBlob(audio);
    if (!stt.ok) return fail(502, stt.code, stt.message);
    rawTranscript = stt.text;
    fallbackContext = String(formData?.get('fallbackContext') || '').slice(0, 800);
  } else {
    const body = await req.json().catch(() => null);
    const parsed = jsonRequestSchema.safeParse(body);
    if (!parsed.success) {
      return fail(400, 'BAD_REQUEST', parsed.error.issues[0]?.message ?? '음성 텍스트를 확인해 주세요.');
    }
    rawTranscript = parsed.data.transcript;
    fallbackContext = parsed.data.fallbackContext ?? '';
    cadence = parsed.data.cadence;
    toneStance = parsed.data.toneStance;
  }

  const safeTranscript = redactPiiInText(maskAddress(rawTranscript));
  const combinedInput = [safeTranscript, fallbackContext].filter(Boolean).join('\n참고 맥락: ');
  const tf8 = buildTf8BriefingPolishPrompt({
    draftText: safeTranscript,
    contextText: combinedInput,
    cadence,
    toneStance,
  });

  try {
    const llmRes = await callLLM(
      {
        systemPrompt: tf8.systemPrompt,
        userPrompt: tf8.userPrompt,
        model: getModel('luna'),
        temperature: 0.35,
        maxTokens: 450,
      },
      { allowMock: false },
    );

    const repaired = repairBriefingPolishOutputBlock(llmRes.content || safeTranscript, combinedInput);
    const formatted = formatMarketBriefingThreeBullets(
      repaired.comment || llmRes.content || safeTranscript,
      MARKET_BRIEFING_LINE_MAX_CHARS,
    );

    return NextResponse.json({
      ok: true,
      transcript: safeTranscript,
      briefingBody: formatted,
    });
  } catch (err) {
    if (err instanceof LLMMockNotAllowedError || isLLMMockNotAllowedError(err)) {
      return fail(503, 'LLM_UNAVAILABLE', AI_SERVER_UNAVAILABLE_KO);
    }
    // LLM 일시 장애 시에도 받아쓰기 원문을 3줄 개조식으로 결정론 정돈해 작업이 끊기지 않게 보호
    const deterministic = formatMarketBriefingThreeBullets(safeTranscript, MARKET_BRIEFING_LINE_MAX_CHARS);
    return NextResponse.json({
      ok: true,
      transcript: safeTranscript,
      briefingBody: deterministic,
      fallback: true,
    });
  }
}
