/**
 * @file src/app/api/broker/deal-card/enrich-facts/route.ts
 * @description 딜카드 메모의 정보가 부족할 때 지번·도로명으로 공공데이터(건축물대장·토지이용계획·공시지가·역세권)를 조회해
 *              블라인드 안전 팩트 및 검증된 현장 장점 후보를 반환하는 브로커 전용 API.
 *              원문 지번·PNU·건물명은 응답 공개 필드에 절대 포함하지 않는다.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireBroker } from '@/lib/auth-guard';
import { checkRateLimit } from '@/lib/rate-limiter';
import { parseKoreanPriceKrw } from '@/lib/deal-card/price-band';
import { enrichDealCardPublicFacts } from '@/lib/deal-card/public-fact-enricher';
import { toApiError } from '@/lib/api-error';

export const maxDuration = 30;

const enrichFactsRequestSchema = z.object({
  addressQuery: z.string().trim().min(3).max(200),
  priceBand: z.string().trim().max(80).optional(),
  askingPriceKrw: z.number().positive().optional(),
  hintUse: z.string().trim().max(80).optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  const allowed = await checkRateLimit(auth.user?.id ?? 'anon', 'dealcard_enrich', 30, 60_000);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: { code: 'RATE_LIMITED', message: '조회 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' } },
      { status: 429 },
    );
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: 'BAD_REQUEST', message: '요청 형식이 올바르지 않습니다.' } },
      { status: 400 },
    );
  }

  const parsed = enrichFactsRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'BAD_REQUEST',
          message: parsed.error.issues[0]?.message ?? '지번 또는 도로명 주소를 확인해 주세요.',
        },
      },
      { status: 400 },
    );
  }

  try {
    const inferredAskKrw =
      parsed.data.askingPriceKrw ??
      (parsed.data.priceBand ? parseKoreanPriceKrw(parsed.data.priceBand) ?? undefined : undefined);

    const enrichment = await enrichDealCardPublicFacts({
      addressQuery: parsed.data.addressQuery,
      askingPriceKrw: inferredAskKrw,
      hintUse: parsed.data.hintUse,
      timeoutMs: 5000,
    });

    return NextResponse.json({
      ok: true,
      matched: enrichment.matched,
      facts: enrichment.facts,
      verifiedCandidates: enrichment.verifiedCandidates,
      sourceBadges: enrichment.sourceBadges,
    });
  } catch (err) {
    return toApiError(err);
  }
}
