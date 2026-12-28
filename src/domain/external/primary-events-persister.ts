/**
 * src/domain/external/primary-events-persister.ts
 *
 * Pure mapper + idempotent persister for primary official CRE disclosures/notices
 * (OpenDART tangible-asset & REIT share deals + Seoul Urban Planning / Official Gosi +
 *  Seumteo Building Permits + KAMCO Onbid 30~300억 Commercial Auctions)
 * into `external_news` so both Market Trends and v12 Newsletter consume them seamlessly.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { detectRegions } from "./naver-search";
import type { OnbidCreAuctionEvent } from "./onbid-collector";
import type { OpenDartCreEvent } from "./opendart-cre-collector";
import type { BuildingPermitCreEvent } from "./permit-collector";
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
  license_kind?: "gov_notice_fact" | "public_stat_open";
  source_tier?: "official_kogl1";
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

function formatEokShort(krw: number): string {
  const eok = krw / 100_000_000;
  return `${Number.isInteger(eok) ? eok.toLocaleString("ko-KR") : eok.toFixed(1)}억 원`;
}

export function buildExternalNewsRowsFromPrimaryEvents(input: {
  openDartEvents: readonly OpenDartCreEvent[];
  seoulPlanEvents: readonly SeoulUrbanPlanEvent[];
  permitEvents?: readonly BuildingPermitCreEvent[];
  onbidEvents?: readonly OnbidCreAuctionEvent[];
}): ExternalNewsInsertRow[] {
  const rows: ExternalNewsInsertRow[] = [];

  for (const ev of input.openDartEvents) {
    if (!ev.rceptNo || !ev.corpName || !ev.reportName || !ev.sourceUrl) continue;
    const regionText = `${ev.corpName} ${ev.reportName} ${ev.regionHint ?? ""} ${ev.detailSummary ?? ""}`;
    const detected = detectRegions(regionText);
    const regions = detected.length > 0 ? detected : ["all"];
    const stageKo = DART_STAGE_KO[ev.stage] ?? "공시";
    const structKo = DART_STRUCTURE_KO[ev.structure] ?? "자산 거래";
    const tyLabel = ev.pblntfTy === "I" ? "거래소 수시공시" : "주요사항보고서";

    rows.push({
      title: `[공시] ${ev.corpName}, ${ev.reportName}`,
      summary: `금융감독원 전자공시(DART) ${ev.publishedAtYmd} 접수 ${tyLabel} 기준 ${ev.corpName}의 ${ev.reportName}(${structKo} · ${stageKo} 단계) 공시가 확인됐습니다.${ev.detailSummary ? ` ${ev.detailSummary}` : ""} 실제 취득·처분 완료 여부와 금액·자금조달 조건은 원문 공시 세부 내역을 기준으로 점검해야 합니다.`,
      url: ev.sourceUrl,
      source: "금융감독원 전자공시(DART)",
      published_at: `${ev.publishedAtYmd}T00:00:00.000Z`,
      regions,
      channel: "real_estate",
      event_cluster_id: `ev-dart-${ev.rceptNo}`,
      license_kind: "gov_notice_fact",
      source_tier: "official_kogl1",
    });
  }

  for (const ev of input.seoulPlanEvents) {
    if (!ev.title || !ev.meetingDateYmd || !ev.sourceUrl) continue;
    const regionText = `${ev.district} ${ev.title}`;
    const detected = detectRegions(regionText);
    const regions = detected.length > 0 ? detected : ["seoul_other"];
    const slugTitle = encodeURIComponent(ev.title.replace(/\s+/g, "").slice(0, 24));
    const uniqueUrl = `${ev.sourceUrl}#${ev.datasetId}-${ev.meetingDateYmd}-${slugTitle}`;
    const isGosi = ev.stage === "gosi";
    const isConditional =
      !isGosi && (ev.decisionStatus === "수정가결" || ev.decisionStatus === "조건부가결");

    rows.push({
      title: isGosi
        ? `[서울시 고시] ${ev.district} ${ev.title} 결정고시`
        : `[서울시 심의] ${ev.district} ${ev.title} ${ev.decisionStatus}`,
      summary: isGosi
        ? `${ev.meetingDateYmd} 서울특별시 도시관리계획 결정고시 기준 ${ev.district} ${ev.title} 안건이 공식 고시됐습니다(결정고시 완료 단계). ${ev.attribution}.`
        : `${ev.meetingDateYmd} 서울특별시 도시·건축공동위원회 심의 결과 ${ev.district} ${ev.title} 안건이 '${ev.decisionStatus}' 처리됐습니다(위원회 심의 단계 기준${isConditional ? ", 보완 조건 이행 및 최종 고시 확인 필수" : ""}). ${ev.attribution}.`,
      url: uniqueUrl,
      source: isGosi ? "서울특별시 도시계획 고시" : "서울특별시 도시계획위원회",
      published_at: `${ev.meetingDateYmd}T00:00:00.000Z`,
      regions,
      channel: "real_estate",
      event_cluster_id: `ev-seoulplan-${ev.datasetId}-${ev.meetingDateYmd}-${ev.district}`,
      license_kind: "gov_notice_fact",
      source_tier: "official_kogl1",
    });
  }

  for (const ev of input.permitEvents ?? []) {
    if (!ev.permitKey || !ev.permitDateYmd) continue;
    const loc = `${ev.district} ${ev.dong}`.trim();
    const detected = detectRegions(loc);
    const regions = detected.length > 0 ? detected : ["seoul_other"];
    const landPy = ev.landAreaSqm > 0 ? Math.round(ev.landAreaSqm / 3.305785) : 0;
    const totPy = ev.totAreaSqm > 0 ? Math.round(ev.totAreaSqm / 3.305785) : 0;
    const flrNote =
      ev.grndFlrCnt
        ? `${ev.ugrndFlrCnt ? `지하 ${ev.ugrndFlrCnt}층~` : ""}지상 ${ev.grndFlrCnt}층 `
        : "";

    rows.push({
      title: `[건축인허가] ${loc} ${ev.mainPurposeKo} ${ev.permitKindKo}(연면적 약 ${totPy || landPy}평)`,
      summary: `국토교통부 세움터 건축인허가 원장 기준 ${ev.permitDateYmd} ${loc} 일대 ${flrNote}${ev.mainPurposeKo} ${ev.permitKindKo} 건(대지 ${ev.landAreaSqm.toFixed(1)}㎡·약 ${landPy}평, 연면적 ${ev.totAreaSqm.toFixed(1)}㎡·약 ${totPy}평)이 접수·허가됐습니다(인허가 단계이며 실제 착공·준공 일정은 별도 확인 필요).`,
      url: ev.sourceUrl,
      source: "국토교통부 건축HUB(세움터)",
      published_at: `${ev.permitDateYmd}T00:00:00.000Z`,
      regions,
      channel: "real_estate",
      event_cluster_id: `ev-permit-${ev.permitKey}`,
      license_kind: "gov_notice_fact",
      source_tier: "official_kogl1",
    });
  }

  for (const ev of input.onbidEvents ?? []) {
    if (!ev.cltrNo || !ev.minBidPriceKrw) continue;
    const loc = `${ev.district} ${ev.dong}`.trim();
    const detected = detectRegions(loc);
    const regions = detected.length > 0 ? detected : ["seoul_other"];
    const minBidLabel = formatEokShort(ev.minBidPriceKrw);
    const apprLabel = ev.appraisalKrw > 0 ? `감정가 ${formatEokShort(ev.appraisalKrw)}, ` : "";
    const rateLabel = ev.bidRatePct !== null ? `최저입찰가율 ${ev.bidRatePct.toFixed(1)}%` : "";
    const failNote = ev.uscbdCnt > 0 ? `(${ev.uscbdCnt}회 유찰)` : "(신규 공매)";

    rows.push({
      title: `[온비드 공매] ${loc} 상업·업무 빌딩 최저입찰가 ${minBidLabel}${failNote}`,
      summary: `한국자산관리공사(KAMCO) 온비드 공매 공고 기준 ${loc} 소재 ${ev.assetKindKo} 물건이 최저입찰가 ${minBidLabel}(${apprLabel}${rateLabel}, ${ev.uscbdCnt}회 유찰, 입찰마감 ${ev.bidEndYmd}) 조건으로 매각 진행 중입니다.`,
      url: ev.sourceUrl,
      source: "한국자산관리공사 온비드",
      published_at: `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`,
      regions,
      channel: "real_estate",
      event_cluster_id: `ev-onbid-${ev.cltrNo}`,
      license_kind: "gov_notice_fact",
      source_tier: "official_kogl1",
    });
  }

  return rows;
}

export async function persistPrimaryEventsToExternalNews(
  supabase: SupabaseClient,
  input: {
    openDartEvents: readonly OpenDartCreEvent[];
    seoulPlanEvents: readonly SeoulUrbanPlanEvent[];
    permitEvents?: readonly BuildingPermitCreEvent[];
    onbidEvents?: readonly OnbidCreAuctionEvent[];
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
