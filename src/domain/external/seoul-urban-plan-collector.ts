/**
 * src/domain/external/seoul-urban-plan-collector.ts
 *
 * Seoul Open Data KOGL-1 Urban Planning & Architecture Committee Collector Adapter (v11.5 PR01).
 * Targets OA-22869 / OA-20283 endpoints; preserves `stage: 'committee'` and conditional/modified
 * approval qualifiers (수정가결 · 조건부가결) so downstream copy never drops legal caveats.
 */

import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("seoul-urban-plan-collector");

export interface SeoulUrbanPlanEvent {
  datasetId: "OA-22869" | "OA-20283";
  title: string;
  district: string;
  decisionStatus: "원안가결" | "수정가결" | "조건부가결" | "보류" | "기타";
  stage: "committee";
  meetingDateYmd: string;
  summary: string;
  sourceUrl: string;
  attribution: string;
}

export interface SeoulUrbanPlanCollectResult {
  status: "ok" | "skipped_no_key" | "error";
  events: SeoulUrbanPlanEvent[];
  diagnostics: string[];
}

function parseDecisionStatus(raw: string): SeoulUrbanPlanEvent["decisionStatus"] {
  if (/수정\s*가결/.test(raw)) return "수정가결";
  if (/조건부\s*가결/.test(raw)) return "조건부가결";
  if (/원안\s*가결/.test(raw)) return "원안가결";
  if (/보류/.test(raw)) return "보류";
  return "기타";
}

export async function collectSeoulUrbanPlanEvents(options: {
  apiKey?: string;
  maxRows?: number;
} = {}): Promise<SeoulUrbanPlanCollectResult> {
  const apiKey = options.apiKey ?? process.env.SEOUL_OPEN_DATA_API_KEY ?? "";
  if (!apiKey) {
    return {
      status: "skipped_no_key",
      events: [],
      diagnostics: ["SEOUL_OPEN_DATA_API_KEY 미설정으로 서울시 도시계획 API 수집을 건너뛰었습니다."],
    };
  }

  const maxRows = Math.min(50, Math.max(5, options.maxRows ?? 20));
  const endpoints: Array<{ datasetId: "OA-22869" | "OA-20283"; service: string }> = [
    { datasetId: "OA-22869", service: "tbUrbanPlanResult" },
    { datasetId: "OA-20283", service: "tbCityArchComResult" },
  ];

  const events: SeoulUrbanPlanEvent[] = [];
  const diagnostics: string[] = [];

  for (const ep of endpoints) {
    try {
      const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(apiKey)}/json/${ep.service}/1/${maxRows}/`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) {
        diagnostics.push(`${ep.datasetId} HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as Record<string, { row?: Array<Record<string, unknown>> }>;
      const rows = data[ep.service]?.row;
      if (!Array.isArray(rows)) {
        diagnostics.push(`${ep.datasetId} 응답 row 없음`);
        continue;
      }
      for (const r of rows) {
        const title = String(r.TITLE ?? r.SJ ?? r.BIZ_NM ?? "").trim();
        const district = String(r.GU_NM ?? r.SIGNGU_NM ?? "서울").trim();
        const rawDecision = String(r.RESULT ?? r.DCSN_RESULT ?? title).trim();
        const rawDate = String(r.MTG_DE ?? r.REG_DT ?? "").replace(/[^0-9]/g, "");
        if (!title || rawDate.length < 8) continue;
        const meetingDateYmd = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
        const decisionStatus = parseDecisionStatus(rawDecision);
        events.push({
          datasetId: ep.datasetId,
          title,
          district,
          decisionStatus,
          stage: "committee",
          meetingDateYmd,
          summary: `${district} ${title} (${decisionStatus})`,
          sourceUrl: `https://data.seoul.go.kr/dataList/${ep.datasetId}/S/1/datasetView.do`,
          attribution: "서울특별시 열린데이터광장 (공공누리 제1유형)",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn(`[SeoulUrbanPlan] ${ep.datasetId} failed: ${msg}`);
      diagnostics.push(`${ep.datasetId}: ${msg}`);
    }
  }

  return {
    status: events.length > 0 ? "ok" : diagnostics.length > 0 ? "error" : "ok",
    events,
    diagnostics,
  };
}
