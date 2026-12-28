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

const SEOUL_GU_RE =
  /(강남구|서초구|송파구|강동구|성동구|광진구|마포구|용산구|종로구|중구|영등포구|구로구|금천구|동작구|관악구|양천구|강서구|서대문구|은평구|노원구|도봉구|강북구|성북구|동대문구|중랑구)/;

const URBAN_PLAN_CRE_RE =
  /(?:지구단위계획|역세권|특별계획구역|도시관리계획|상업지역|준주거|업무|복합|정비구역|재정비촉진|개발행위|용도지역|용적률|도시[·ㆍ\s]*건축공동위|도시계획위)/;

function extractDistrictFromText(inst: string, text: string): string {
  if (SEOUL_GU_RE.test(inst)) return inst.match(SEOUL_GU_RE)![1]!;
  const m = text.match(SEOUL_GU_RE);
  return m ? m[1]! : "서울특별시";
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .replace(/&#821[67];|&#039;/g, "'")
    .replace(/&#822[01];/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchSeoulCitybuildCommitteeFeed(maxItems = 15): Promise<{
  events: SeoulUrbanPlanEvent[];
  diagnostics: string[];
}> {
  try {
    const res = await fetch("https://news.seoul.go.kr/citybuild/feed", {
      headers: { "User-Agent": "CREDealCard-Bot/1.0" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      return { events: [], diagnostics: [`citybuild KOGL-1 RSS HTTP ${res.status}`] };
    }
    const xml = await res.text();
    const events: SeoulUrbanPlanEvent[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml)) !== null && events.length < maxItems) {
      const block = m[1] ?? "";
      const title = stripHtmlTags(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
      const link = stripHtmlTags(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "");
      const pubRaw = stripHtmlTags(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "");
      const contentEncoded = stripHtmlTags(
        block.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i)?.[1] ??
          block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ??
          "",
      );
      if (!title || !link) continue;
      const combined = `${title} ${contentEncoded}`;
      if (!/(?:도시[·ㆍ\s]*건축공동위|도시계획위|건축위|지구단위계획|역세권)/.test(combined)) continue;

      const pubMs = Date.parse(pubRaw);
      const meetingDateYmd = Number.isFinite(pubMs)
        ? new Date(pubMs + 9 * 3_600_000).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
      const district = extractDistrictFromText("", combined);
      const isJointComm = /도시[·ㆍ\s]*건축공동위/.test(combined);
      const datasetId: "OA-22870" | "OA-22869" = isJointComm ? "OA-22870" : "OA-22869";
      const { stage, decisionStatus } = classifySeoulUrbanPlanStageAndDecision(
        contentEncoded.slice(0, 500),
        title,
        "committee",
      );

      events.push({
        datasetId,
        title,
        district,
        decisionStatus,
        stage,
        meetingDateYmd,
        summary: contentEncoded.slice(0, 420) || `${district} ${title} (${decisionStatus})`,
        sourceUrl: link,
        attribution: "서울특별시 도시공간본부·주택실 보도자료 (공공누리 제1유형)",
      });
    }
    return { events, diagnostics: [] };
  } catch (err) {
    return {
      events: [],
      diagnostics: [`citybuild RSS 오류: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
}

export async function collectSeoulUrbanPlanEvents(options: {
  apiKey?: string;
  maxRows?: number;
} = {}): Promise<SeoulUrbanPlanCollectResult> {
  const apiKey = (options.apiKey ?? process.env.SEOUL_OPEN_DATA_API_KEY ?? "").trim();
  if (!apiKey) {
    return {
      status: "skipped_no_key",
      events: [],
      diagnostics: ["SEOUL_OPEN_DATA_API_KEY 미설정으로 서울시 도시계획·고시 API 수집을 건너뛰었습니다."],
    };
  }

  const maxRows = Math.min(80, Math.max(10, options.maxRows ?? 30));
  const events: SeoulUrbanPlanEvent[] = [];
  const diagnostics: string[] = [];

  // 1) 서울시 열린데이터광장 실존 OpenAPI: `upisAnnouncement` (OA-20283 서울시 도시계획 결정고시 정보)
  try {
    const apiUrl = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(apiKey)}/json/upisAnnouncement/1/${maxRows}/`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(7_000) });
    if (!res.ok) {
      diagnostics.push(`OA-20283(upisAnnouncement) HTTP ${res.status}`);
    } else {
      const data = (await res.json()) as {
        upisAnnouncement?: {
          RESULT?: { CODE?: string; MESSAGE?: string };
          row?: Array<Record<string, unknown>>;
        };
        RESULT?: { CODE?: string; MESSAGE?: string };
      };
      const rows = data.upisAnnouncement?.row;
      if (!Array.isArray(rows)) {
        const errCode = data.RESULT?.CODE ?? data.upisAnnouncement?.RESULT?.CODE ?? "NO_ROW";
        diagnostics.push(`OA-20283(upisAnnouncement) 응답 없음(${errCode})`);
      } else {
        for (const r of rows) {
          const title = String(r.TTL ?? r.TITLE ?? r.GOSI_TITLE ?? "").trim();
          const cn = String(r.CN ?? "").replace(/\s+/g, " ").trim();
          const inst = String(r.ANCMNT_INST ?? r.TKCG_INST ?? "서울특별시").trim();
          const ancmntNo = String(r.ANCMNT_NO ?? "").trim();
          const rawDate = String(r.ANCMNT_YMD ?? r.GOSI_DE ?? "").replace(/[^0-9]/g, "");
          if (!title || rawDate.length < 8) continue;
          if (!URBAN_PLAN_CRE_RE.test(`${title} ${cn}`)) continue;

          const meetingDateYmd = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
          const district = extractDistrictFromText(inst, `${title} ${cn.slice(0, 300)}`);
          const gosiPrefix = ancmntNo ? `고시 제${ancmntNo}호 · ` : "";
          events.push({
            datasetId: "OA-20283",
            title,
            district,
            decisionStatus: "결정고시",
            stage: "gosi",
            meetingDateYmd,
            summary: `${gosiPrefix}${cn.slice(0, 380) || `${district} ${title} (결정고시)`}`,
            sourceUrl: "https://data.seoul.go.kr/dataList/OA-20283/S/1/datasetView.do",
            attribution: "서울특별시 열린데이터광장 도시계획 결정고시 (공공누리 제1유형)",
          });
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[SeoulUrbanPlan] OA-20283(upisAnnouncement) failed: ${msg}`);
    diagnostics.push(`OA-20283: ${msg}`);
  }

  // 2) 서울시 도시·건축공동위 / 도시계획위 공식 KOGL-1 심의 발표 피드 (OA-22870 · OA-22869 실시간 보완)
  const commFeed = await fetchSeoulCitybuildCommitteeFeed(15);
  events.push(...commFeed.events);
  diagnostics.push(...commFeed.diagnostics);

  return {
    status: events.length > 0 ? "ok" : diagnostics.length > 0 ? "error" : "ok",
    events,
    diagnostics,
  };
}
