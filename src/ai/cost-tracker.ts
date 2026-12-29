// src/ai/cost-tracker.ts
// Phase 1: 모델 요금표 갱신 + 타겟 테이블 im_generation_metrics로 변경

import { isRealProductionRuntime } from '@/lib/env';
import { createModuleLogger } from '@/lib/logger';

const log = createModuleLogger('cost-tracker');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toNullableUuid(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  // OpenAI GPT-4o 계열
  'gpt-4o': { input: 2.5 / 1_000_000, output: 10.0 / 1_000_000 },
  'gpt-4o-mini': { input: 0.15 / 1_000_000, output: 0.60 / 1_000_000 },
  // OpenAI GPT-5.6 / GPT-6.x 계열
  'gpt-5.6-terra': { input: 3.0 / 1_000_000, output: 12.0 / 1_000_000 },
  'gpt-6.1-terra': { input: 3.0 / 1_000_000, output: 12.0 / 1_000_000 },
  'gpt-5.6-sol': { input: 5.0 / 1_000_000, output: 20.0 / 1_000_000 },
  'gpt-6.2-sol': { input: 5.0 / 1_000_000, output: 20.0 / 1_000_000 },
  'gpt-5.6-luna': { input: 1.0 / 1_000_000, output: 4.0 / 1_000_000 },
  'gpt-6-luna': { input: 1.0 / 1_000_000, output: 4.0 / 1_000_000 },
  // Google Gemini 계열
  'gemini-2.5-flash': { input: 0.15 / 1_000_000, output: 0.60 / 1_000_000 },
  'gemini-2.5-pro': { input: 1.25 / 1_000_000, output: 10.0 / 1_000_000 },
  // Anthropic Claude 계열
  'claude-sonnet-4-5': { input: 3.0 / 1_000_000, output: 15.0 / 1_000_000 },
  'claude-opus-4': { input: 15.0 / 1_000_000, output: 75.0 / 1_000_000 },
};

export function calculateCost(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = MODEL_PRICING[model] || MODEL_PRICING['gpt-4o-mini'];
  return inputTokens * pricing.input + outputTokens * pricing.output;
}

export interface BatchCostCallEntry {
  requestId: string;
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  isRetry?: boolean;
  failedBilled?: boolean;
}

export interface BatchCostLedgerSummary {
  pricingTableVersion: 'r22-internal-2026-12';
  totalCalls: number;
  dedupedCallIds: string[];
  totalInputTokens: number | null;
  totalOutputTokens: number | null;
  totalCostUsd: number | null;
  hasUnmeasuredCalls: boolean;
  costPerActiveEditionUsd: number | null;
}

/**
 * W20 비용 원장 집계:
 * - 동일 requestId 재집계(이중 합산) 차단
 * - 미측정 호출은 0이 아닌 null로 구분
 * - 활성 호 0개일 때 호당 단가 null 반환
 */
export function computeBatchCostLedger(
  calls: readonly BatchCostCallEntry[],
  activeUniqueEditions: number,
): BatchCostLedgerSummary {
  const seen = new Set<string>();
  let totalIn = 0;
  let totalOut = 0;
  let totalCost = 0;
  let measuredCount = 0;
  let hasUnmeasuredCalls = false;

  for (const c of calls) {
    if (!c.requestId || seen.has(c.requestId)) continue;
    seen.add(c.requestId);
    if (
      typeof c.inputTokens !== 'number' ||
      !Number.isFinite(c.inputTokens) ||
      typeof c.outputTokens !== 'number' ||
      !Number.isFinite(c.outputTokens)
    ) {
      hasUnmeasuredCalls = true;
      continue;
    }
    const pricing = MODEL_PRICING[c.model] || MODEL_PRICING['gpt-4o-mini'];
    const iTok = Math.max(0, c.inputTokens);
    const oTok = Math.max(0, c.outputTokens);
    totalIn += iTok;
    totalOut += oTok;
    totalCost += iTok * pricing.input + oTok * pricing.output;
    measuredCount += 1;
  }

  const resolvedCost = measuredCount > 0 ? Number(totalCost.toFixed(6)) : null;
  return {
    pricingTableVersion: 'r22-internal-2026-12',
    totalCalls: seen.size,
    dedupedCallIds: Array.from(seen),
    totalInputTokens: measuredCount > 0 ? totalIn : null,
    totalOutputTokens: measuredCount > 0 ? totalOut : null,
    totalCostUsd: resolvedCost,
    hasUnmeasuredCalls,
    costPerActiveEditionUsd:
      resolvedCost !== null && activeUniqueEditions > 0
        ? Number((resolvedCost / activeUniqueEditions).toFixed(6))
        : null,
  };
}

export function resolveSplitTokenCounts(usage: {
  tokens?: number;
  promptTokens?: number;
  completionTokens?: number;
}): { inputTokens: number; outputTokens: number } {
  if (
    typeof usage.promptTokens === 'number' &&
    Number.isFinite(usage.promptTokens) &&
    typeof usage.completionTokens === 'number' &&
    Number.isFinite(usage.completionTokens)
  ) {
    return {
      inputTokens: Math.max(0, Math.round(usage.promptTokens)),
      outputTokens: Math.max(0, Math.round(usage.completionTokens)),
    };
  }
  const total =
    typeof usage.tokens === 'number' && Number.isFinite(usage.tokens)
      ? Math.max(0, usage.tokens)
      : 0;
  return {
    inputTokens: Math.round(total * 0.8),
    outputTokens: Math.round(total * 0.2),
  };
}

const TRANSIENT_NET_ERR_RE = /UND_ERR_SOCKET|fetch failed|ECONNRESET|ETIMEDOUT|socket/i;

export async function logGenerationCost(params: {
  buildingId?: string | null;
  brokerId?: string;
  modelName: string;
  sectionType?: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs?: number;
  jobId?: string | null;
}) {
  const costUsd = calculateCost(params.modelName, params.inputTokens, params.outputTokens);
  const payload = {
    job_id: toNullableUuid(params.jobId),
    building_id: toNullableUuid(params.buildingId),
    section_type: params.sectionType ?? 'unknown',
    model_name: params.modelName,
    input_tokens: params.inputTokens,
    output_tokens: params.outputTokens,
    ...(typeof params.latencyMs === 'number' && Number.isFinite(params.latencyMs)
      ? { latency_ms: Math.max(0, Math.round(params.latencyMs)) }
      : {}),
    cost_usd: costUsd,
    outcome: 'completed',
  };

  try {
    const { createServiceClient } = await import('@/lib/supabase/service');
    const supabase = createServiceClient();
    // Phase 1: im_generation_cost_log → im_generation_metrics 변경 (+ transient socket 1회 재시도)
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { error } = await supabase.from('im_generation_metrics').insert(payload);
        if (!error) return;
        lastError = error;
        const msg = `${String((error as { code?: unknown }).code ?? '')} ${String(error.message ?? '')}`;
        if (attempt === 0 && TRANSIENT_NET_ERR_RE.test(msg)) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        break;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err ?? '');
        if (attempt === 0 && TRANSIENT_NET_ERR_RE.test(msg)) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        break;
      }
    }
    if (lastError) {
      log.warn({ error: lastError }, '[cost-tracker] Failed to insert generation cost into im_generation_metrics');
    }
  } catch (error) {
    log.warn({ error }, '[cost-tracker] Failed to log generation cost');
  }
}

export function trackLLMCallCostNonBlocking(params: {
  model: string;
  tokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs?: number;
  sectionType?: string;
  buildingId?: string | null;
  jobId?: string | null;
  isMock?: boolean;
  isFromCache?: boolean;
}): void {
  if (params.isMock || params.isFromCache) return;
  const shouldLog =
    process.env.ENABLE_LLM_COST_LOG === '1' ||
    (isRealProductionRuntime() && process.env.VITEST !== 'true');
  if (!shouldLog) return;

  const { inputTokens, outputTokens } = resolveSplitTokenCounts(params);
  if (inputTokens === 0 && outputTokens === 0) return;

  void logGenerationCost({
    buildingId: params.buildingId ?? null,
    brokerId: 'system',
    modelName: params.model,
    sectionType: params.sectionType ?? 'llm_call',
    inputTokens,
    outputTokens,
    latencyMs: params.latencyMs,
    jobId: params.jobId ?? null,
  }).catch((error) => {
    log.warn({ error }, '[cost-tracker] Non-blocking cost log failed');
  });
}
