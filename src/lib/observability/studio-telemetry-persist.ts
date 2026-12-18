import { createServiceClient } from '@/lib/supabase/service';

export async function persistStudioTelemetryToActivityEvents(
  dealId: string,
  record: Record<string, unknown>,
): Promise<void> {
  try {
    const supabase = createServiceClient();
    await supabase.from('activity_events').insert({
      event_type: 'studio_edit_telemetry',
      entity_id: dealId,
      metadata: record,
    });
  } catch {
    // Telemetry persistence must never interrupt user actions
  }
}
