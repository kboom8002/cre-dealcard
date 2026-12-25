/**
 * @file src/domain/external/onbid-collector.ts
 * @description 한국자산관리공사(KAMCO) 온비드 30억~300억 상업·업무용 빌딩 공매 수집 어댑터 (3-LLM 화이트박스 감사 합의 UP-08).
 *
 * - 자격증명: `DATA_GO_KR_API_KEY || MOLIT_API_KEY` 재사용 (미구독 시 `skipped_unsubscribed` 진단 반환)
 * - 대상: 서울특별시·성남시 분당구 소재 근린생활·업무·상업용 부동산 매각(`DPSL_MTD_CD=0001`), 최저입찰가 30억~300억 원
 * - 보안/헌법 §1 위생: 소재지에서 지번·호수를 제거하고 시군구·법정동 단위까지만 적재한다.
 */

import { createModuleLogger } from "@/lib/logger";
import { extractDongOnlyFromPlatPlc } from "./permit-collector";

const log = createModuleLogger("onbid-collector");

export interface OnbidCreAuctionEvent {
  cltrNo: string;
  district: string;
  dong: string;
  assetKindKo: string;
  appraisalKrw: number;
  minBidPriceKrw: number;
  bidRatePct: number | null;
  uscbdCnt: number; // 유찰 횟수
  bidEndYmd: string;
  sourceUrl: string;
}

export interface OnbidCollectResult {
  status: "ok" | "skipped_no_key" | "skipped_unsubscribed" | "error";
  events: OnbidCreAuctionEvent[];
  diagnostics: string[];
}

const MIN_BID_FLOOR_KRW = 3_000_000_000; // 30억 원
const MIN_BID_CEIL_KRW = 30_000_000_000; // 300억 원
const CRE_ONBID_ASSET_RE = /(?:근린생활|업무|빌딩|상가|사옥|오피스|상업용)/;
const EXCLUDE_ONBID_ASSET_RE = /(?:아파트|연립|다세대|오피스텔|토지지분|차량|기계)/;

function innerXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim() : "";
}

export function parseOnbidXmlItems(xml: string): OnbidCreAuctionEvent[] {
  const out: OnbidCreAuctionEvent[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null) {
    const block = m[1] ?? "";
    const cltrNo = innerXmlTag(block, "CLTR_NO") || innerXmlTag(block, "PLNM_NO");
    const cltrNm = innerXmlTag(block, "CLTR_NM");
    const ctgrFullNm = innerXmlTag(block, "CTGR_FULL_NM");
    const addr = innerXmlTag(block, "LDNM_ADRS") || innerXmlTag(block, "NMRD_ADRS");
    const minBidPriceKrw = Number(innerXmlTag(block, "MIN_BID_PRC").replace(/[^0-9]/g, ""));
    const appraisalKrw = Number(innerXmlTag(block, "APSL_ASES_AVG_AMT").replace(/[^0-9]/g, ""));
    const uscbdCnt = Number(innerXmlTag(block, "USCBD_CNT").replace(/[^0-9]/g, "")) || 0;
    const rawEndDt = innerXmlTag(block, "PBCT_CLS_DTM").replace(/[^0-9]/g, "");

    if (!cltrNo || !addr) continue;
    if (!Number.isFinite(minBidPriceKrw) || minBidPriceKrw < MIN_BID_FLOOR_KRW || minBidPriceKrw > MIN_BID_CEIL_KRW) {
      continue;
    }
    const kindText = `${ctgrFullNm} ${cltrNm}`;
    if (!CRE_ONBID_ASSET_RE.test(kindText) || EXCLUDE_ONBID_ASSET_RE.test(kindText)) continue;
    if (!/(?:서울특별시|서울시|성남시\s*분당구)/.test(addr)) continue;

    const districtMatch = addr.match(/([가-힣]{2,5}구)/);
    const district = districtMatch ? districtMatch[1] : "서울";
    const dong = extractDongOnlyFromPlatPlc(addr);
    const bidEndYmd =
      rawEndDt.length >= 8
        ? `${rawEndDt.slice(0, 4)}-${rawEndDt.slice(4, 6)}-${rawEndDt.slice(6, 8)}`
        : new Date().toISOString().slice(0, 10);
    const bidRatePct =
      appraisalKrw > 0 ? Math.round((minBidPriceKrw / appraisalKrw) * 1000) / 10 : null;

    out.push({
      cltrNo,
      district,
      dong,
      assetKindKo: ctgrFullNm || "상업·업무용 빌딩",
      appraisalKrw: Number.isFinite(appraisalKrw) ? appraisalKrw : 0,
      minBidPriceKrw,
      bidRatePct,
      uscbdCnt,
      bidEndYmd,
      sourceUrl: `https://www.onbid.co.kr/#cltr-${encodeURIComponent(cltrNo)}`,
    });
  }
  return out;
}

export async function collectOnbidCreAuctionEvents(options: {
  apiKey?: string;
  numOfRows?: number;
} = {}): Promise<OnbidCollectResult> {
  const apiKey = (
    options.apiKey ??
    process.env.DATA_GO_KR_API_KEY ??
    process.env.MOLIT_API_KEY ??
    ""
  ).trim();

  if (!apiKey) {
    return {
      status: "skipped_no_key",
      events: [],
      diagnostics: ["DATA_GO_KR_API_KEY / MOLIT_API_KEY 미설정으로 온비드 공매 수집을 건너뛰었습니다."],
    };
  }

  try {
    const serviceKeyParam = apiKey.includes("%") ? apiKey : encodeURIComponent(apiKey);
    const url =
      `https://apis.data.go.kr/B010003/OnbidCltrInfoSrvc/getUnifyUsageCltr` +
      `?serviceKey=${serviceKeyParam}&DPSL_MTD_CD=0001&SIDO=%EC%84%9C%EC%9A%B8%ED%8A%B9%EB%B3%84%EC%8B%9C` +
      `&GOODS_PRICE_FROM=${MIN_BID_FLOOR_KRW}&GOODS_PRICE_TO=${MIN_BID_CEIL_KRW}` +
      `&numOfRows=${Math.min(50, options.numOfRows ?? 30)}&pageNo=1`;

    const res = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    if (res.status === 401 || res.status === 403) {
      return {
        status: "skipped_unsubscribed",
        events: [],
        diagnostics: [`OnbidCltrInfoSrvc HTTP ${res.status} (활용신청 필요)`],
      };
    }
    if (!res.ok) {
      return {
        status: "error",
        events: [],
        diagnostics: [`OnbidCltrInfoSrvc HTTP ${res.status}`],
      };
    }
    const xml = await res.text();
    if (/SERVICE_KEY_IS_NOT_REGISTERED|APPLICATION_ERROR|LIMITED_NUMBER_OF_SERVICE/i.test(xml)) {
      return {
        status: "skipped_unsubscribed",
        events: [],
        diagnostics: ["OnbidCltrInfoSrvc 미구독 응답 (공공데이터포털 활용신청 필요)"],
      };
    }
    const events = parseOnbidXmlItems(xml);
    return { status: "ok", events, diagnostics: [] };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[OnbidCollector] collect failed: ${msg}`);
    return { status: "error", events: [], diagnostics: [msg] };
  }
}
