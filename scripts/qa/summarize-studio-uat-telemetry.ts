import * as dotenv from 'dotenv';
import * as path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import type { StudioTelemetryRecord } from '../../src/domain/building/pptx-studio/studio-telemetry';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

function parseCliArgs(argv: string[]) {
  let days = 14;
  let since: string | null = null;
  let asJson = false;

  for (const arg of argv) {
    if (arg.startsWith('--days=')) {
      const parsed = Number(arg.slice('--days='.length));
      if (Number.isFinite(parsed) && parsed > 0) days = parsed;
    } else if (arg.startsWith('--since=')) {
      const val = arg.slice('--since='.length).trim();
      if (val) since = val;
    } else if (arg === '--json') {
      asJson = true;
    }
  }

  const sinceIso = since
    ? new Date(since).toISOString()
    : new Date(Date.now() - days * 86_400_000).toISOString();

  return { days, sinceIso, asJson };
}

function formatRecordTable(title: string, record: Record<string, number>): string {
  const entries = Object.entries(record).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (entries.length === 0) return `### ${title}\n- (데이터 없음)\n`;
  const lines = [`### ${title}`, '| 항목 | 건수 |', '|:---|---:|'];
  for (const [k, v] of entries) {
    lines.push(`| \`${k}\` | ${v} |`);
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const { days, sinceIso, asJson } = parseCliArgs(process.argv.slice(2));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
    process.exit(1);
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from('activity_events')
    .select('id, entity_id, metadata, created_at')
    .eq('event_type', 'studio_edit_telemetry')
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(2000);

  if (error) {
    console.error('Supabase query error:', error.message);
    process.exit(1);
  }

  const records: StudioTelemetryRecord[] = (data || [])
    .map((row: any) => row?.metadata as StudioTelemetryRecord | undefined)
    .filter((m): m is StudioTelemetryRecord => Boolean(m && typeof m === 'object' && m.action));

  const { summarizeStudioTelemetryEvents } = await import(
    '../../src/domain/building/pptx-studio/studio-telemetry'
  );
  const summary = summarizeStudioTelemetryEvents(records);
  const blindEvents = records.filter((r) => r.isBlind === true).length;
  const exportEvents = records.filter(
    (r) =>
      r.action === 'export_pptx' ||
      r.action === 'export_pdf' ||
      r.action === 'export_print_preview',
  );
  const blindExportEvents = exportEvents.filter((r) => r.isBlind === true).length;

  const payload = {
    window: { days, sinceIso },
    rowCount: (data || []).length,
    blindShare: {
      blindEvents,
      totalEvents: summary.totalEvents,
      blindExportEvents,
      totalExportEvents: exportEvents.length,
    },
    summary,
  };

  if (asJson) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(`# Basic IM Studio UAT 텔레메트리 요약 (since ${sinceIso})`);
  console.log(`- **총 이벤트**: ${summary.totalEvents}건 (DB 행 ${payload.rowCount}건)`);
  console.log(
    `- **블라인드 비율**: 전체 ${blindEvents}/${summary.totalEvents}건 · 반출 ${blindExportEvents}/${exportEvents.length}건`,
  );
  console.log(
    `- **AI 문구 다듬기**: 총 ${summary.aiRefineStats.totalCalls}건 (LLM ${summary.aiRefineStats.llmCount} / 폴백 ${summary.aiRefineStats.fallbackCount} / L0 자동교정 ${summary.aiRefineStats.totalL0AutoRepaired}건)\n`,
  );

  console.log(formatRecordTable('액션별 분포', summary.byAction));
  console.log(formatRecordTable('구성(layoutProfile) 분포', summary.layoutProfileShare));
  console.log(formatRecordTable('에디션(editorialEdition) 분포', summary.editionShare));
  console.log(formatRecordTable('반출 채널(channel) 분포', summary.exportChannelShare));

  console.log('### 최빈 수정 슬라이드 TOP 10');
  if (summary.topEditedSlides.length === 0) {
    console.log('- (데이터 없음)\n');
  } else {
    console.log('| 슬라이드 Key | 수정 건수 |\n|:---|---:|');
    for (const s of summary.topEditedSlides) {
      console.log(`| \`${s.dataKey}\` | ${s.count} |`);
    }
    console.log('');
  }

  console.log('### 최빈 수정 필드 TOP 15');
  if (summary.topEditedFields.length === 0) {
    console.log('- (데이터 없음)\n');
  } else {
    console.log('| 필드 (`slide.field`) | 수정 건수 |\n|:---|---:|');
    for (const f of summary.topEditedFields) {
      console.log(`| \`${f.field}\` | ${f.count} |`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
