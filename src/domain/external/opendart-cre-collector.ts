/**
 * src/domain/external/opendart-cre-collector.ts
 *
 * OpenDART Commercial Real Estate Disclosure Collector Adapter (v12 3-LLM Consensus UP-08).
 * - Queries BOTH `pblntf_ty='B'` (주요사항보고서) AND `pblntf_ty='I'` (거래소 공정공시/수시공시: 유형자산취득·처분결정 집중 구간)
 * - Paginates `1..Math.min(total_page, 5)` with `page_count=100` so mid-day disclosures are never truncated
 * - Excludes non-real-estate machinery/ship/aircraft asset disclosures
 * - Falls back to keyless public DART `todayRSS.xml` when `OPENDART_API_KEY` is unset, while surfacing explicit diagnostics
 */

import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("opendart-cre-collector");

export interface OpenDartCreEvent {
  rceptNo: string;
  corpName: string;
  reportName: string;
  publishedAtYmd: string;
  structure: "assetDeal" | "shareDeal";
  stage: "resolution" | "contract" | "closed";
  sourceUrl: string;
  pblntfTy?: "B" | "I" | "RSS";
  regionHint?: string;
  detailSummary?: string;
}

export interface OpenDartCollectResult {
  status: "ok" | "skipped_no_key" | "error";
  events: OpenDartCreEvent[];
  diagnostics: string[];
}

const NON_CRE_TANGIBLE_ASSET_RE = /(?:선박|항공기|기계\s*장치|설비\s*투자|생산\s*설비|금형|차량\s*운반구)/;
const REIT_OR_PROP_VEHICLE_RE = /(?:리츠|부동산|위탁관리|에이엠씨|자산관리|PFV|SPC|개발|빌딩|타워|오피스)/i;

export function classifyOpenDartCreReport(reportName: string, corpName = ""): {
  structure: "assetDeal" | "shareDeal";
  stage: "resolution" | "contract" | "closed";
} | null {
  const combined = `${corpName} ${reportName}`;
  if (NON_CRE_TANGIBLE_ASSET_RE.test(combined)) return null;

  const clean = reportName.replace(/\s+/g, "");
  // B(주요사항): 유형자산양수결정/양도결정 | I(거래소공시): 유형자산취득결정/처분결정, 부동산취득/처분, 영업양수/양도(리츠·부동산법인)
  const isAsset =
    /유형자산(?:양수|양도|취득|처분)/.test(clean) ||
    /(?:부동산|토지및건물|사옥|오피스)(?:취득|처분|양수|양도|매입|매각)/.test(clean) ||
    (/영업(?:양수|양도)결정/.test(clean) && REIT_OR_PROP_VEHICLE_RE.test(combined));
  const isShare =
    /타법인주식및출자증권(?:양수|양도|취득|처분)/.test(clean) &&
    REIT_OR_PROP_VEHICLE_RE.test(combined);

  if (!isAsset && !isShare) return null;

  // 정정공시 중 기재정정 외 철회/해제는 제외하지 않되 단계 구분
  const stage: "resolution" | "contract" | "closed" = /완료|종결|등기/.test(clean)
    ? "closed"
    : /계약체결/.test(clean)
      ? "contract"
      : "resolution";
  return { structure: isAsset ? "assetDeal" : "shareDeal", stage };
}

async function fetchOpenDartTodayRssFallback(): Promise<{
  events: OpenDartCreEvent[];
  diagnostics: string[];
}> {
  try {
    const res = await fetch("https://dart.fss.or.kr/api/todayRSS.xml", {
      headers: { "User-Agent": "CREDealCard-Bot/1.0" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      return { events: [], diagnostics: [`DART todayRSS HTTP ${res.status}`] };
    }
    const xml = await res.text();
    const events: OpenDartCreEvent[] = [];
    const seen = new Set<string>();
    const itemRe = /<item[\s>]([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml)) !== null) {
      const block = m[1] ?? "";
      const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "")
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .trim();
      const rawLink = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "")
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
        .replace(/&amp;/g, "&")
        .trim();
      const rawPub = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "").trim();
      const rcpNo = rawLink.match(/rcpNo=(\d{14})/i)?.[1] ?? "";
      if (!rawTitle || !rcpNo || seen.has(rcpNo)) continue;

      // DART RSS 제목 형식: "(유)기업명 - 보고서명" 또는 "[기업명] 보고서명"
      const parsedTitle =
        rawTitle.match(/^(?:\([^)]+\))?\s*([^-—[\]]+?)\s*[-—]\s*(.+)$/) ??
        rawTitle.match(/^\[([^\]]+)\]\s*(.+)$/);
      const corpName = (parsedTitle?.[1] ?? "").trim();
      const reportName = (parsedTitle?.[2] ?? rawTitle).trim();
      if (!corpName || !reportName) continue;

      const classified = classifyOpenDartCreReport(reportName, corpName);
      if (!classified) continue;

      const pubMs = rawPub ? Date.parse(rawPub) : NaN;
      const publishedAtYmd = Number.isFinite(pubMs)
        ? new Date(pubMs + 9 * 3_600_000).toISOString().slice(0, 10)
        : `${rcpNo.slice(0, 4)}-${rcpNo.slice(4, 6)}-${rcpNo.slice(6, 8)}`;

      seen.add(rcpNo);
      events.push({
        rceptNo: rcpNo,
        corpName,
        reportName,
        publishedAtYmd,
        structure: classified.structure,
        stage: classified.stage,
        pblntfTy: "RSS",
        sourceUrl: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${encodeURIComponent(rcpNo)}`,
      });
    }
    return { events, diagnostics: [] };
  } catch (err) {
    return {
      events: [],
      diagnostics: [`DART todayRSS fallback failed: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
}

function formatDartKrwAmount(rawPrc: unknown): string | null {
  const digits = String(rawPrc ?? "").replace(/[^0-9]/g, "");
  if (!digits) return null;
  const krw = Number(digits);
  if (!Number.isFinite(krw) || krw <= 0) return null;
  if (krw >= 1_000_000_000_000) {
    const totalEok = Math.round(krw / 100_000_000);
    const jo = Math.floor(totalEok / 10_000);
    const remEok = totalEok % 10_000;
    return remEok > 0
      ? `${jo.toLocaleString("ko-KR")}조 ${remEok.toLocaleString("ko-KR")}억 원`
      : `${jo.toLocaleString("ko-KR")}조 원`;
  }
  if (krw >= 1_000_000_000) {
    const totalCheonMan = Math.round(krw / 10_000_000);
    const eok = Math.floor(totalCheonMan / 10);
    const remMan = (totalCheonMan % 10) * 1_000;
    return remMan > 0
      ? `${eok.toLocaleString("ko-KR")}억 ${remMan.toLocaleString("ko-KR")}만 원`
      : `${eok.toLocaleString("ko-KR")}억 원`;
  }
  if (krw >= 100_000_000) {
    const eok1 = Math.round((krw / 100_000_000) * 10) / 10;
    return `${Number.isInteger(eok1) ? eok1 : eok1.toFixed(1)}억 원`;
  }
  return `${Math.round(krw / 10_000).toLocaleString("ko-KR")}만 원`;
}

async function enrichOpenDartTangibleDetails(params: {
  apiKey: string;
  bgnDe: string;
  endDe: string;
  targets: Array<{ event: OpenDartCreEvent; corpCode: string }>;
}): Promise<void> {
  await Promise.allSettled(
    params.targets.slice(0, 12).map(async ({ event, corpCode }) => {
      const isAcquisition = /양수|취득|매입/.test(event.reportName);
      const isDisposal = /양도|처분|매각/.test(event.reportName);
      if (!corpCode || (!isAcquisition && !isDisposal)) return;
      const endpoint = isAcquisition ? "tgastInhDecsn.json" : "tgastTrfDecsn.json";
      const qs = new URLSearchParams({
        crtfc_key: params.apiKey,
        corp_code: corpCode,
        bgn_de: params.bgnDe,
        end_de: params.endDe,
      });
      const res = await fetch(`https://opendart.fss.or.kr/api/${endpoint}?${qs.toString()}`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        status?: string;
        list?: Array<Record<string, unknown>>;
      };
      if (json.status !== "000" || !Array.isArray(json.list) || json.list.length === 0) return;
      const matched =
        json.list.find((item) => String(item.rcept_no ?? "").trim() === event.rceptNo) ??
        json.list[0]!;
      const astSen = String(matched.ast_sen ?? "").trim();
      const astNm = String(matched.ast_nm ?? "").trim();
      if (NON_CRE_TANGIBLE_ASSET_RE.test(`${astSen} ${astNm}`)) {
        event.detailSummary = "__EXCLUDE_NON_CRE__";
        return;
      }
      const priceLabel = formatDartKrwAmount(
        isAcquisition ? matched.inhdtl_inhprc : matched.trfdtl_trfprc,
      );
      const purpose = String((isAcquisition ? matched.inh_pp : matched.trf_pp) ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const counterparty = String(matched.dlptn_cmpnm ?? "").replace(/\s+/g, " ").trim();
      const targetDate = String(
        (isAcquisition ? matched.inh_prd_inh_std : matched.trf_prd_trf_std) ?? "",
      ).trim();

      const parts: string[] = [];
      if (astNm || astSen) parts.push(`대상 자산: ${[astSen, astNm].filter(Boolean).join(" · ")}`);
      if (priceLabel) parts.push(`${isAcquisition ? "양수금액" : "양도금액"} ${priceLabel}`);
      if (purpose) parts.push(`목적: ${purpose.slice(0, 90)}`);
      if (counterparty && counterparty !== "-") parts.push(`거래상대방: ${counterparty.slice(0, 50)}`);
      if (targetDate && targetDate !== "-") parts.push(`기준일: ${targetDate}`);
      if (parts.length > 0) {
        event.detailSummary = parts.join(", ");
        event.regionHint = `${astNm} ${purpose}`;
      }
    }),
  );
}

export async function collectOpenDartCreEvents(options: {
  bgnDe: string; // YYYYMMDD
  endDe: string; // YYYYMMDD
  apiKey?: string;
  pageCount?: number;
  maxPagesPerType?: number;
}): Promise<OpenDartCollectResult> {
  const apiKey = (options.apiKey ?? process.env.OPENDART_API_KEY ?? "").trim();
  if (!apiKey) {
    const rss = await fetchOpenDartTodayRssFallback();
    return {
      status: rss.events.length > 0 ? "ok" : "skipped_no_key",
      events: rss.events,
      diagnostics: [
        `OPENDART_API_KEY 미설정 — 무키 todayRSS.xml 폴백 실행(수집 ${rss.events.length}건)`,
        ...rss.diagnostics,
      ],
    };
  }

  const pageCount = Math.min(100, Math.max(20, options.pageCount ?? 100));
  const maxPages = Math.min(5, Math.max(1, options.maxPagesPerType ?? 4));
  const pblntfTypes: ReadonlyArray<"B" | "I"> = ["B", "I"];
  const seenRceptNos = new Set<string>();
  const events: OpenDartCreEvent[] = [];
  const enrichTargets: Array<{ event: OpenDartCreEvent; corpCode: string }> = [];
  const diagnostics: string[] = [];

  for (const pblntfTy of pblntfTypes) {
    try {
      let totalPage = 1;
      for (let pageNo = 1; pageNo <= Math.min(totalPage, maxPages); pageNo += 1) {
        const params = new URLSearchParams({
          crtfc_key: apiKey,
          bgn_de: options.bgnDe,
          end_de: options.endDe,
          pblntf_ty: pblntfTy,
          page_no: String(pageNo),
          page_count: String(pageCount),
        });
        const res = await fetch(`https://opendart.fss.or.kr/api/list.json?${params.toString()}`, {
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) {
          diagnostics.push(`OpenDART(${pblntfTy} p${pageNo}) HTTP ${res.status}`);
          break;
        }
        const json = (await res.json()) as {
          status?: string;
          message?: string;
          total_page?: number;
          list?: Array<{
            rcept_no?: string;
            corp_code?: string;
            corp_name?: string;
            report_nm?: string;
            rcept_dt?: string;
          }>;
        };
        if (json.status === "013") {
          break; // 조회된 데이타가 없습니다
        }
        if (json.status !== "000" || !Array.isArray(json.list)) {
          diagnostics.push(
            `OpenDART(${pblntfTy} p${pageNo}): ${json.message ?? `status=${json.status ?? "unknown"}`}`,
          );
          break;
        }
        totalPage = Number(json.total_page ?? 1) || 1;

        for (const row of json.list) {
          const rceptNo = String(row.rcept_no ?? "").trim();
          const corpName = String(row.corp_name ?? "").trim();
          const reportName = String(row.report_nm ?? "").trim();
          const rceptDt = String(row.rcept_dt ?? "").trim();
          if (!rceptNo || !rceptDt || seenRceptNos.has(rceptNo)) continue;
          const classified = classifyOpenDartCreReport(reportName, corpName);
          if (!classified) continue;

          seenRceptNos.add(rceptNo);
          const ymd = `${rceptDt.slice(0, 4)}-${rceptDt.slice(4, 6)}-${rceptDt.slice(6, 8)}`;
          const evObj: OpenDartCreEvent = {
            rceptNo,
            corpName,
            reportName,
            publishedAtYmd: ymd,
            structure: classified.structure,
            stage: classified.stage,
            pblntfTy,
            sourceUrl: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${encodeURIComponent(rceptNo)}`,
          };
          events.push(evObj);
          const corpCode = String(row.corp_code ?? "").trim();
          if (corpCode && pblntfTy === "B") {
            enrichTargets.push({ event: evObj, corpCode });
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn(`[OpenDART] pblntf_ty=${pblntfTy} collect failed: ${msg}`);
      diagnostics.push(`OpenDART(${pblntfTy}): ${msg}`);
    }
  }

  if (enrichTargets.length > 0) {
    await enrichOpenDartTangibleDetails({
      apiKey,
      bgnDe: options.bgnDe,
      endDe: options.endDe,
      targets: enrichTargets,
    });
  }
  const filteredEvents = events.filter((e) => e.detailSummary !== "__EXCLUDE_NON_CRE__");

  return {
    status: filteredEvents.length > 0 || diagnostics.length === 0 ? "ok" : "error",
    events: filteredEvents,
    diagnostics,
  };
}
