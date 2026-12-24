/**
 * src/domain/external/primary-events-persister.ts
 *
 * Pure mapper + idempotent persister for primary official CRE disclosures/notices
 * (OpenDART tangible-asset & REIT share deals + Seoul Urban Planning / Architecture Committee)
 * into `external_news` so the v11.5 newsroom pipeline actually consumes them instead of discarding.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { detectRegions } from "./naver-search";
import type { OpenDartCreEvent } from "./opendart-cre-collector";
import type { SeoulUrbanPlanEvent } from "./seoul-urban-plan-collector";

export interface ExternalNewsInsertRow {
  title: string;
  summary: string;
  url: string;
  source: string;
  published_at: string;
  regions: string[];
  channel: string;
  event_cluster_id: string;
}

const DART_STAGE_KO: Readonly<Record<OpenDartCreEvent["stage"], string>> = {
  closed: "거래종결",
  contract: "계약체결",
  resolution: "이사회결의",
};

const DART_STRUCTURE_KO: Readonly<Record<OpenDartCreEvent["structure"], string>> = {
  assetDeal: "유형자산(실물) 거래",
  shareDeal: "지분·리츠·SPC 거래",
};

export function buildExternalNewsRowsFromPrimaryEvents(input: {
  openDartEvents: readonly OpenDartCreEvent[];
  seoulPlanEvents: readonly SeoulUrbanPlanEvent[];
}): ExternalNewsInsertRow[] {
  const rows: ExternalNewsInsertRow[] = [];

  for (const ev of input.openDartEvents) {
    if (!ev.rceptNo || !ev.corpName || !ev.reportName || !ev.sourceUrl) continue;
    const regionText = `${ev.corpName} ${ev.reportName} ${ev.regionHint ?? ""}`;
    const detected = detectRegions(regionText);
    const regions = detected.length > 0 ? detected : ["all"];
    const stageKo = DART_STAGE_KO[ev.stage] ?? "공시";
    const structKo = DART_STRUCTURE_KO[ev.structure] ?? "자산 거래";

    rows.push({
      title: `[공시] ${ev.corpName}, ${ev.reportName}`,
      summary: `금융감독원 전자공시(DART) ${ev.publishedAtYmd} 접수 주요사항보고서 기준 ${ev.corpName}의 ${ev.reportName}(${structKo} · ${stageKo} 단계) 공시가 확인됐습니다. 실제 취득·처분 완료 여부와 금액·자금조달 조건은 원문 공시 세부 내역을 기준으로 점검해야 합니다.`,
      url: ev.sourceUrl,
      source: "금융감독원 전자공시(DART)",
      published_at: `${ev.publishedAtYmd}T00:00:00.000Z`,
      regions,
      channel: "real_estate",
      event_cluster_id: `ev-dart-${ev.rceptNo}`,
    });
  }

  for (const ev of input.seoulPlanEvents) {
    if (!ev.title || !ev.meetingDateYmd || !ev.sourceUrl) continue;
    const regionText = `${ev.district} ${ev.title}`;
    const detected = detectRegions(regionText);
    const regions = detected.length > 0 ? detected : ["seoul_other"];
    const slugTitle = encodeURIComponent(ev.title.replace(/\s+/g, "").slice(0, 24));
    const uniqueUrl = `${ev.sourceUrl}#${ev.datasetId}-${ev.meetingDateYmd}-${slugTitle}`;
    const isConditional =
      ev.decisionStatus === "수정가결" || ev.decisionStatus === "조건부가결";

    rows.push({
      title: `[서울시 심의] ${ev.district} ${ev.title} ${ev.decisionStatus}`,
      summary: `${ev.meetingDateYmd} 서울특별시 도시·건축공동위원회 심의 결과 ${ev.district} ${ev.title} 안건이 '${ev.decisionStatus}' 처리됐습니다(위원회 심의 단계 기준${isConditional ? ", 보완 조건 이행 및 최종 고시 확인 필수" : ""}). ${ev.attribution}.`,
      url: uniqueUrl,
      source: "서울특별시 도시계획위원회",
      published_at: `${ev.meetingDateYmd}T00:00:00.000Z`,
      regions,
      channel: "real_estate",
      event_cluster_id: `ev-seoulplan-${ev.datasetId}-${ev.meetingDateYmd}-${ev.district}`,
    });
  }

  return rows;
}

export async function persistPrimaryEventsToExternalNews(
  supabase: SupabaseClient,
  input: {
    openDartEvents: readonly OpenDartCreEvent[];
    seoulPlanEvents: readonly SeoulUrbanPlanEvent[];
  },
): Promise<{ attempted: number; inserted: number; skippedExisting: number; error?: string }> {
  const candidates = buildExternalNewsRowsFromPrimaryEvents(input);
  if (candidates.length === 0) {
    return { attempted: 0, inserted: 0, skippedExisting: 0 };
  }

  const dedupedByUrl = new Map<string, ExternalNewsInsertRow>();
  for (const row of candidates) {
    if (!dedupedByUrl.has(row.url)) dedupedByUrl.set(row.url, row);
  }
  const uniqueRows = [...dedupedByUrl.values()];
  const urls = uniqueRows.map((r) => r.url);

  try {
    const { data: existingRows } = await supabase
      .from("external_news")
      .select("url")
      .in("url", urls);
    const existingSet = new Set(
      (existingRows ?? []).map((r) => String((r as { url?: unknown }).url ?? "")),
    );
    const toInsert = uniqueRows.filter((r) => !existingSet.has(r.url));
    if (toInsert.length === 0) {
      return {
        attempted: uniqueRows.length,
        inserted: 0,
        skippedExisting: existingSet.size,
      };
    }
    const { error } = await supabase.from("external_news").insert(toInsert);
    if (error) {
      return {
        attempted: uniqueRows.length,
        inserted: 0,
        skippedExisting: existingSet.size,
        error: error.message,
      };
    }
    return {
      attempted: uniqueRows.length,
      inserted: toInsert.length,
      skippedExisting: existingSet.size,
    };
  } catch (err) {
    return {
      attempted: uniqueRows.length,
      inserted: 0,
      skippedExisting: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
