/**
 * src/domain/external/seoul-urban-plan-collector.ts
 *
 * Seoul Open Data KOGL-1 Urban Planning & Architecture Committee / Official Gosi Collector Adapter (v12 UP-08).
 * Explicitly separates:
 *  - `stage: 'committee'` (OA-22870 도시·건축공동위, OA-22869 도시계획위, OA-20283 건축위 심의 결과: 수정가결·조건부가결 등)
 *  - `stage: 'gosi'` (결정고시·지형도면고시 등 최종 고시 단계)
 */

import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("seoul-urban-plan-collector");

export interface SeoulUrbanPlanEvent {
  datasetId: "OA-22870" | "OA-22869" | "OA-20283";
  title: string;
  district: string;
  decisionStatus: "원안가결" | "수정가결" | "조건부가결" | "결정고시" | "보류" | "기타";
  stage: "committee" | "gosi";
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

export function classifySeoulUrbanPlanStageAndDecision(
  rawDecision: string,
  title: string,
  defaultStage: "committee" | "gosi" = "committee",
): {
  stage: "committee" | "gosi";
  decisionStatus: SeoulUrbanPlanEvent["decisionStatus"];
} {
  const combined = `${rawDecision} ${title}`;
  if (/(?:결정\s*고시|지형도면\s*고시|고시문)/.test(combined) && !/(?:심의|가결|보류)/.test(rawDecision)) {
    return { stage: "gosi", decisionStatus: "결정고시" };
  }
  if (/수정\s*가결/.test(combined)) return { stage: "committee", decisionStatus: "수정가결" };
  if (/조건부\s*가결/.test(combined)) return { stage: "committee", decisionStatus: "조건부가결" };
  if (/원안\s*가결/.test(combined)) return { stage: "committee", decisionStatus: "원안가결" };
  if (/보류/.test(combined)) return { stage: "committee", decisionStatus: "보류" };
  return {
    stage: defaultStage,
    decisionStatus: defaultStage === "gosi" ? "결정고시" : "기타",
  };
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
      diagnostics: ["SEOUL_OPEN_DATA_API_KEY 미설정으로 서울시 도시계획·고시 API 수집을 건너뛰었습니다."],
    };
  }

  const maxRows = Math.min(50, Math.max(5, options.maxRows ?? 20));
  const endpoints: Array<{
    datasetId: "OA-22870" | "OA-22869" | "OA-20283";
    service: string;
    defaultStage: "committee" | "gosi";
  }> = [
    { datasetId: "OA-22870", service: "tbCityPlanComResult", defaultStage: "committee" },
    { datasetId: "OA-22869", service: "tbUrbanPlanResult", defaultStage: "committee" },
    { datasetId: "OA-20283", service: "tbUrbanPlanGosi", defaultStage: "gosi" },
  ];

  const events: SeoulUrbanPlanEvent[] = [];
  const diagnostics: string[] = [];

  for (const ep of endpoints) {
    try {
      // 서울시 열린데이터광장 HTTPS 우선 시도 후 구형 8088 포트 폴백
      const httpsUrl = `https://openapi.seoul.go.kr/${encodeURIComponent(apiKey)}/json/${ep.service}/1/${maxRows}/`;
      const httpFallbackUrl = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(apiKey)}/json/${ep.service}/1/${maxRows}/`;
      let res = await fetch(httpsUrl, { signal: AbortSignal.timeout(6_000) }).catch(() => null);
      if (!res || !res.ok) {
        res = await fetch(httpFallbackUrl, { signal: AbortSignal.timeout(6_000) });
      }
      if (!res.ok) {
        diagnostics.push(`${ep.datasetId}(${ep.service}) HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as Record<string, { row?: Array<Record<string, unknown>> }>;
      const rows = data[ep.service]?.row;
      if (!Array.isArray(rows)) {
        diagnostics.push(`${ep.datasetId}(${ep.service}) 응답 row 없음`);
        continue;
      }
      for (const r of rows) {
        const title = String(r.TITLE ?? r.SJ ?? r.BIZ_NM ?? r.GOSI_TITLE ?? "").trim();
        const district = String(r.GU_NM ?? r.SIGNGU_NM ?? r.CGG_NM ?? "서울").trim();
        const rawDecision = String(r.RESULT ?? r.DCSN_RESULT ?? "").trim();
        const rawDate = String(r.MTG_DE ?? r.GOSI_DE ?? r.REG_DT ?? "").replace(/[^0-9]/g, "");
        if (!title || rawDate.length < 8) continue;
        const meetingDateYmd = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
        const { stage, decisionStatus } = classifySeoulUrbanPlanStageAndDecision(
          rawDecision,
          title,
          ep.defaultStage,
        );
        events.push({
          datasetId: ep.datasetId,
          title,
          district,
          decisionStatus,
          stage,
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
