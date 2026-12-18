import { recordFunnelEvent, redactFunnelPii } from '@/lib/observability/funnel-slo';
import { persistStudioTelemetryToActivityEvents } from '@/lib/observability/studio-telemetry-persist';
import { runAfterResponse } from '@/lib/server/after-safe';

export type StudioTelemetryAction =
  | 'slide_override'
  | 'slide_reset'
  | 'slide_reorder'
  | 'slide_toggle'
  | 'slide_layout'
  | 'theme_update'
  | 'ai_text_refine'
  | 'export_pptx'
  | 'export_pdf'
  | 'export_print_preview';

export interface StudioTelemetryInput {
  action: StudioTelemetryAction;
  dealId: string;
  projectId?: string;
  dataKey?: string;
  editedFieldKeys?: string[];
  layoutProfile?: 'v2.0' | 'v2.5' | string;
  editorialEdition?: string;
  posture?: string;
  channel?: 'pptx' | 'pdf' | 'html_preview';
  slideCount?: number;
  embeddedFontCount?: number;
  aiTone?: string;
  aiSource?: 'llm' | 'deterministic_fallback';
  l0AutoRepairedCount?: number;
  isBlind?: boolean;
  latencyMs?: number;
  outcome?: 'ok' | 'degraded' | 'failed';
  errorCode?: string;
  skipDbPersist?: boolean;
}

export interface StudioTelemetryRecord {
  action: StudioTelemetryAction;
  dealId: string;
  projectId?: string;
  dataKey?: string;
  editedFieldKeys: string[];
  layoutProfile?: string;
  editorialEdition?: string;
  posture?: string;
  channel?: 'pptx' | 'pdf' | 'html_preview';
  slideCount?: number;
  embeddedFontCount?: number;
  aiTone?: string;
  aiSource?: 'llm' | 'deterministic_fallback';
  l0AutoRepairedCount?: number;
  isBlind?: boolean;
  latencyMs?: number;
  outcome: 'ok' | 'degraded' | 'failed';
  errorCode?: string;
  timestamp: string;
}

export interface StudioTelemetrySummary {
  totalEvents: number;
  byAction: Record<string, number>;
  topEditedSlides: Array<{ dataKey: string; count: number }>;
  topEditedFields: Array<{ field: string; count: number }>;
  layoutProfileShare: Record<string, number>;
  editionShare: Record<string, number>;
  exportChannelShare: Record<string, number>;
  aiRefineStats: {
    totalCalls: number;
    llmCount: number;
    fallbackCount: number;
    totalL0AutoRepaired: number;
  };
}

const SAFE_FIELD_KEY_RE = /^[a-zA-Z0-9_.-]{1,48}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RING_BUFFER_SIZE = 200;

const telemetryRingBuffer: StudioTelemetryRecord[] = [];

function sanitizeShortToken(raw: unknown, maxLen = 64): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = redactFunnelPii(raw).trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

/**
 * Extracts only safe field names (never raw text, addresses, tenant names, or phone numbers).
 */
export function extractSafeEditedFieldKeys(
  nextObj: Record<string, unknown> | undefined | null,
  prevObj?: Record<string, unknown> | undefined | null,
): string[] {
  if (!nextObj || typeof nextObj !== 'object') return [];
  const safeKeys = Object.keys(nextObj).filter((k) => SAFE_FIELD_KEY_RE.test(k));
  if (safeKeys.length === 0) return [];

  let selected: string[] = safeKeys;
  if (prevObj && typeof prevObj === 'object') {
    const changed = safeKeys.filter((k) => {
      try {
        return JSON.stringify(prevObj[k]) !== JSON.stringify(nextObj[k]);
      } catch {
        return true;
      }
    });
    if (changed.length > 0) {
      selected = changed;
    }
  }

  return Array.from(new Set(selected)).sort().slice(0, 20);
}

export function getRecentStudioTelemetryEvents(): StudioTelemetryRecord[] {
  return [...telemetryRingBuffer];
}

export function clearStudioTelemetryBuffer(): void {
  telemetryRingBuffer.length = 0;
}

export function recordStudioTelemetryEvent(input: StudioTelemetryInput): StudioTelemetryRecord {
  const safeDealId = sanitizeShortToken(input.dealId, 64) || 'unknown';
  const safeProjectId = sanitizeShortToken(input.projectId, 64);
  const safeDataKey = sanitizeShortToken(input.dataKey, 48);
  const safeFieldKeys = Array.from(
    new Set(
      (input.editedFieldKeys || [])
        .map((k) => String(k || '').trim())
        .filter((k) => SAFE_FIELD_KEY_RE.test(k)),
    ),
  )
    .sort()
    .slice(0, 20);

  const outcome: 'ok' | 'degraded' | 'failed' = input.outcome ?? 'ok';
  const latencyMs =
    typeof input.latencyMs === 'number' && Number.isFinite(input.latencyMs) && input.latencyMs >= 0
      ? Math.round(input.latencyMs)
      : undefined;

  const record: StudioTelemetryRecord = {
    action: input.action,
    dealId: safeDealId,
    ...(safeProjectId ? { projectId: safeProjectId } : {}),
    ...(safeDataKey ? { dataKey: safeDataKey } : {}),
    editedFieldKeys: safeFieldKeys,
    ...(sanitizeShortToken(input.layoutProfile, 16)
      ? { layoutProfile: sanitizeShortToken(input.layoutProfile, 16) }
      : {}),
    ...(sanitizeShortToken(input.editorialEdition, 48)
      ? { editorialEdition: sanitizeShortToken(input.editorialEdition, 48) }
      : {}),
    ...(sanitizeShortToken(input.posture, 32)
      ? { posture: sanitizeShortToken(input.posture, 32) }
      : {}),
    ...(input.channel ? { channel: input.channel } : {}),
    ...(typeof input.slideCount === 'number' && Number.isFinite(input.slideCount)
      ? { slideCount: Math.max(0, Math.round(input.slideCount)) }
      : {}),
    ...(typeof input.embeddedFontCount === 'number' && Number.isFinite(input.embeddedFontCount)
      ? { embeddedFontCount: Math.max(0, Math.round(input.embeddedFontCount)) }
      : {}),
    ...(sanitizeShortToken(input.aiTone, 24)
      ? { aiTone: sanitizeShortToken(input.aiTone, 24) }
      : {}),
    ...(input.aiSource ? { aiSource: input.aiSource } : {}),
    ...(typeof input.l0AutoRepairedCount === 'number' && Number.isFinite(input.l0AutoRepairedCount)
      ? { l0AutoRepairedCount: Math.max(0, Math.round(input.l0AutoRepairedCount)) }
      : {}),
    ...(typeof input.isBlind === 'boolean' ? { isBlind: input.isBlind } : {}),
    ...(latencyMs !== undefined ? { latencyMs } : {}),
    outcome,
    ...(sanitizeShortToken(input.errorCode, 64)
      ? { errorCode: sanitizeShortToken(input.errorCode, 64) }
      : {}),
    timestamp: new Date().toISOString(),
  };

  try {
    telemetryRingBuffer.push(record);
    if (telemetryRingBuffer.length > MAX_RING_BUFFER_SIZE) {
      telemetryRingBuffer.splice(0, telemetryRingBuffer.length - MAX_RING_BUFFER_SIZE);
    }

    recordFunnelEvent({
      funnel: 'deal_creation',
      outcome,
      code: `studio_${input.action}`,
      latencyMs,
      entityId: safeDealId,
      meta: {
        surface: 'basic_im_studio',
        projectId: safeProjectId,
        dataKey: safeDataKey,
        editedFields: safeFieldKeys.join(','),
        editedFieldCount: safeFieldKeys.length,
        layoutProfile: record.layoutProfile,
        editorialEdition: record.editorialEdition,
        posture: record.posture,
        channel: record.channel,
        slideCount: record.slideCount,
        embeddedFontCount: record.embeddedFontCount,
        aiTone: record.aiTone,
        aiSource: record.aiSource,
        l0AutoRepairedCount: record.l0AutoRepairedCount,
        isBlind: record.isBlind,
        errorCode: record.errorCode,
      },
    });

    if (
      input.skipDbPersist !== true &&
      process.env.NODE_ENV !== 'test' &&
      UUID_RE.test(safeDealId)
    ) {
      runAfterResponse('studio-telemetry-persist', () =>
        persistStudioTelemetryToActivityEvents(
          safeDealId,
          record as unknown as Record<string, unknown>,
        ),
      );
    }
  } catch {
    // Non-blocking telemetry guarantee
  }

  return record;
}

export function summarizeStudioTelemetryEvents(
  records: readonly StudioTelemetryRecord[],
): StudioTelemetrySummary {
  const byAction: Record<string, number> = {};
  const slideCounts = new Map<string, number>();
  const fieldCounts = new Map<string, number>();
  const layoutProfileShare: Record<string, number> = {};
  const editionShare: Record<string, number> = {};
  const exportChannelShare: Record<string, number> = {};

  let totalCalls = 0;
  let llmCount = 0;
  let fallbackCount = 0;
  let totalL0AutoRepaired = 0;

  for (const r of records) {
    byAction[r.action] = (byAction[r.action] || 0) + 1;

    if (r.layoutProfile) {
      layoutProfileShare[r.layoutProfile] = (layoutProfileShare[r.layoutProfile] || 0) + 1;
    }
    if (r.editorialEdition) {
      editionShare[r.editorialEdition] = (editionShare[r.editorialEdition] || 0) + 1;
    }
    if (r.channel) {
      exportChannelShare[r.channel] = (exportChannelShare[r.channel] || 0) + 1;
    }

    if (
      r.action === 'slide_override' ||
      r.action === 'slide_layout' ||
      r.action === 'slide_toggle' ||
      r.action === 'slide_reset' ||
      r.action === 'ai_text_refine'
    ) {
      if (r.dataKey) {
        slideCounts.set(r.dataKey, (slideCounts.get(r.dataKey) || 0) + 1);
      }
      const prefix = r.dataKey || 'unknown';
      for (const fk of r.editedFieldKeys || []) {
        const key = `${prefix}.${fk}`;
        fieldCounts.set(key, (fieldCounts.get(key) || 0) + 1);
      }
    }

    if (r.action === 'ai_text_refine') {
      totalCalls += 1;
      if (r.aiSource === 'llm') llmCount += 1;
      else if (r.aiSource === 'deterministic_fallback') fallbackCount += 1;
      if (typeof r.l0AutoRepairedCount === 'number' && Number.isFinite(r.l0AutoRepairedCount)) {
        totalL0AutoRepaired += r.l0AutoRepairedCount;
      }
    }
  }

  const sortDesc = <T extends { count: number }>(arr: T[], tieBreak: (item: T) => string) =>
    arr.sort((a, b) => b.count - a.count || tieBreak(a).localeCompare(tieBreak(b)));

  const topEditedSlides = sortDesc(
    Array.from(slideCounts.entries()).map(([dataKey, count]) => ({ dataKey, count })),
    (x) => x.dataKey,
  ).slice(0, 10);

  const topEditedFields = sortDesc(
    Array.from(fieldCounts.entries()).map(([field, count]) => ({ field, count })),
    (x) => x.field,
  ).slice(0, 15);

  return {
    totalEvents: records.length,
    byAction,
    topEditedSlides,
    topEditedFields,
    layoutProfileShare,
    editionShare,
    exportChannelShare,
    aiRefineStats: {
      totalCalls,
      llmCount,
      fallbackCount,
      totalL0AutoRepaired,
    },
  };
}
