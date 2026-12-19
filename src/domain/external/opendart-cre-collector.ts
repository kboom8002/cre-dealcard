/**
 * src/domain/external/opendart-cre-collector.ts
 *
 * OpenDART Commercial Real Estate Disclosure Collector Adapter (v11.5 PR01).
 * Collects both:
 *  - Tangible asset acquisitions/disposals (유형자산 양수·양도, structure: 'assetDeal')
 *  - Corporate equity / REIT / SPC transfers (타법인 주식·출자증권, structure: 'shareDeal')
 * Gracefully skips with structured diagnostics when OPENDART_API_KEY is unset.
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
  regionHint?: string;
}

export interface OpenDartCollectResult {
  status: "ok" | "skipped_no_key" | "error";
  events: OpenDartCreEvent[];
  diagnostics: string[];
}

function classifyReport(reportName: string): {
  structure: "assetDeal" | "shareDeal";
  stage: "resolution" | "contract" | "closed";
} | null {
  const clean = reportName.replace(/\s+/g, "");
  const isAsset = /유형자산(양수|양도)/.test(clean);
  const isShare = /타법인주식및출자증권(양수|양도)/.test(clean) && /(리츠|부동산|위탁관리|에이엠씨|자산관리|PFV|SPC)/i.test(reportName);
  if (!isAsset && !isShare) return null;
  const stage: "resolution" | "contract" | "closed" = /완료|종결/.test(clean)
    ? "closed"
    : /계약/.test(clean)
      ? "contract"
      : "resolution";
  return { structure: isAsset ? "assetDeal" : "shareDeal", stage };
}

export async function collectOpenDartCreEvents(options: {
  bgnDe: string; // YYYYMMDD
  endDe: string; // YYYYMMDD
  apiKey?: string;
  pageCount?: number;
}): Promise<OpenDartCollectResult> {
  const apiKey = options.apiKey ?? process.env.OPENDART_API_KEY ?? "";
  if (!apiKey) {
    return {
      status: "skipped_no_key",
      events: [],
      diagnostics: ["OPENDART_API_KEY 미설정으로 공시 수집을 건너뛰었습니다."],
    };
  }

  try {
    const params = new URLSearchParams({
      crtfc_key: apiKey,
      bgn_de: options.bgnDe,
      end_de: options.endDe,
      pblntf_ty: "B", // 주요사항보고서
      page_count: String(Math.min(100, options.pageCount ?? 50)),
    });
    const res = await fetch(`https://opendart.fss.or.kr/api/list.json?${params.toString()}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return {
        status: "error",
        events: [],
        diagnostics: [`OpenDART HTTP ${res.status}`],
      };
    }
    const json = (await res.json()) as {
      status?: string;
      message?: string;
      list?: Array<{
        rcept_no?: string;
        corp_name?: string;
        report_nm?: string;
        rcept_dt?: string;
      }>;
    };
    if (json.status !== "000" || !Array.isArray(json.list)) {
      return {
        status: json.status === "013" ? "ok" : "error",
        events: [],
        diagnostics: [json.message ?? `OpenDART status=${json.status ?? "unknown"}`],
      };
    }

    const events: OpenDartCreEvent[] = [];
    for (const row of json.list) {
      const reportName = String(row.report_nm ?? "").trim();
      const classified = classifyReport(reportName);
      if (!classified || !row.rcept_no || !row.rcept_dt) continue;
      const ymd = `${row.rcept_dt.slice(0, 4)}-${row.rcept_dt.slice(4, 6)}-${row.rcept_dt.slice(6, 8)}`;
      events.push({
        rceptNo: row.rcept_no,
        corpName: String(row.corp_name ?? "").trim(),
        reportName,
        publishedAtYmd: ymd,
        structure: classified.structure,
        stage: classified.stage,
        sourceUrl: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${encodeURIComponent(row.rcept_no)}`,
      });
    }

    return { status: "ok", events, diagnostics: [] };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[OpenDART] collect failed: ${msg}`);
    return { status: "error", events: [], diagnostics: [msg] };
  }
}
