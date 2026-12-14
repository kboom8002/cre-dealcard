import type { SupabaseClient } from "@supabase/supabase-js";
import { xmlText, xmlAll } from "@/lib/utils/xml-parser";
import { fetchLandPrice } from "@/lib/external/land-price-api";
import { todayKst, parseIssueDate } from "@/lib/magazine/kst";
import { syncMolitTransactionsRolling } from "./molit-tx-etl";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('gov-premium-apis');


// ─── 환경변수 ───────────────────────────────────────────────────────────────────
const MOLIT_API_KEY = process.env.MOLIT_API_KEY || process.env.DATA_GO_KR_API_KEY || "";
const SEMAS_API_KEY = process.env.SEMAS_API_KEY || process.env.DATA_GO_KR_API_KEY || "";
const ENERGY_API_KEY = process.env.ENERGY_API_KEY || process.env.DATA_GO_KR_API_KEY || "";

// ─── 권역별 법정동 코드 ─────────────────────────────────────────────────────────
const REGION_LAWD: Record<string, string[]> = {
  gbd:           ["11680", "11650"], // 강남구·서초구
  seongsu:       ["11200", "11215"], // 성동구·광진구
  ybd:           ["11560"],          // 영등포구
  mapo:          ["11440", "11170"], // 마포구·용산구
  mapo_yongsan:  ["11440", "11170"], // 마포구·용산구
  cbd:           ["11110", "11140"], // 종로구·중구
  songpa:          ["11710", "11740"], // 송파구·강동구
  songpa_gangdong: ["11710", "11740"], // 송파구·강동구
  bundang:         ["41135"],          // 성남시 분당구
  bundang_pangyo:  ["41135"],          // 성남시 분당구
  west_gyeonggi:   ["28237", "41192"], // 부평구·부천시
};

const DISTRICT_NAME_BY_LAWD: Record<string, string> = {
  "11680": "강남구",
  "11650": "서초구",
  "11200": "성동구",
  "11215": "광진구",
  "11560": "영등포구",
  "11440": "마포구",
  "11170": "용산구",
  "11110": "종로구",
  "11140": "중구",
  "11710": "송파구",
  "11740": "강동구",
  "41135": "분당구",
  "28237": "부평구",
  "41192": "부천시",
};

// ─── A1: MOLIT 상업·업무용 부동산 실거래가 API (통합 RTMSDataSvcNrgTrade ETL 위임) ──
// 기존 RTMSDataSvcSh(단독/다가구) 오호출 및 당월 1개월 단건 조회 결함을 해소하고
// 최근 3개월 롤링 통건물(일반·비지분·비해제) 실거래를 멱등 적재한다.
export async function fetchCommercialTransactions(
  supabase: SupabaseClient,
  region: string,
): Promise<any[]> {
  if (!MOLIT_API_KEY) {
    log.warn("[MOLIT] API key missing — skipping real transaction fetch");
    return [];
  }

  const lawdCodes = REGION_LAWD[region] || ["11680"];
  const res = await syncMolitTransactionsRolling(supabase, {
    sigunguCodes: lawdCodes,
    months: 3,
    delayMs: 50,
    maxPages: 3,
  });

  if (res.errors.length > 0) {
    log.warn(`[MOLIT] Region ${region} completed with ${res.errors.length} warnings`, {
      sampleError: res.errors[0],
    });
  }

  // 기존 호출부 호환: 적재/유지된 건수 요약 배열 반환
  const { data } = await supabase
    .from("external_transactions")
    .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date")
    .in(
      "district",
      lawdCodes.map((c) => DISTRICT_NAME_BY_LAWD[c] ?? region),
    )
    .order("transaction_date", { ascending: false })
    .limit(50);

  return data ?? [];
}

// ─── A1b: 한국부동산원 임대동향 (공공데이터포털) ──────────────────────────────────
export async function fetchRentalTrend(supabase: SupabaseClient, region: string): Promise<any> {
  if (!MOLIT_API_KEY) {
    log.warn("[RentalTrend] MOLIT_API_KEY missing — skipping");
    return null;
  }

  // Real: 한국부동산원 오피스시장동향 API
  // https://apis.data.go.kr/1611000/OfcMktService/getOfcMktInfo
  try {
    const regionCode = region === "gbd" ? "1" : region === "seongsu" ? "2" : "3";
    const url = `https://apis.data.go.kr/1611000/OfcMktService/getOfcMktInfo?serviceKey=${encodeURIComponent(MOLIT_API_KEY)}&regionCode=${regionCode}&numOfRows=1&pageNo=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const xml = await res.text();
      const vacancyRaw = xmlText(xml, "vacancyRate");
      const indexRaw = xmlText(xml, "rentalIndex");
      const quarter = xmlText(xml, "quarter");
      const vacancyRate = parseFloat(vacancyRaw);
      const rentalIndex = parseFloat(indexRaw);
      // 응답에 분기·공실률·임대지수가 모두 있어야 저장한다 (가짜 기본값 금지)
      if (!quarter || !Number.isFinite(vacancyRate) || !Number.isFinite(rentalIndex)) {
        log.warn(`[RentalTrend] ${region} — response missing quarter/vacancyRate/rentalIndex; nothing stored`);
        return null;
      }
      const trend = { region, quarter, vacancy_rate: vacancyRate, rental_index: rentalIndex };
      const { error: delErr } = await supabase.from("rental_trend_data").delete().eq("region", region).eq("quarter", trend.quarter);
      if (delErr) throw delErr;
      const { data, error } = await supabase.from("rental_trend_data").insert(trend).select().single();
      if (error) throw error;
      return data;
    }
  } catch (err) {
    log.warn(`[RentalTrend] ${region} API failed:`, err);
  }

  // API 실패 시 null 반환 (더미 fallback 없음)
  log.warn(`[RentalTrend] ${region} — no data available`);
  return null;
}

// ─── A2: 토지이음 용도지역 (공간정보 플랫폼) ──────────────────────────────────────
// 실제 연동 API 가 없다. 과거에는 하드코딩 용도지역을 land_use_plans 에 upsert 했으나(M2-05 동류의 가짜 적재),
// 정직하게 null 을 반환한다. 실제 용도지역 조회는 `@/lib/external/land-use-api` 의 fetchLandUsePlan(pnu) 사용.
export async function fetchLandUsePlan(_supabase: SupabaseClient, pnu: string): Promise<any> {
  log.warn(`[LandUsePlan] No real integration here — returning null for PNU ${pnu} (use lib/external/land-use-api)`);
  return null;
}

// ─── A3: 등기부등본 (미연동) ───────────────────────────────────────────────────────
// 과거 스텁은 가짜 소유자·근저당·청결점수를 반환했다. 연동 전에는 "사용 불가"를 명시한다.
export async function fetchRegisterSummary(buildingId: string): Promise<any> {
  return {
    ok: false, buildingId, status: "unavailable",
    message: "등기부등본 자동 연동 API 미연동 — 제공 가능한 데이터 없음",
    summary: null,
  };
}

// ─── A4: 건물에너지효율등급 API (한국에너지공단) ───────────────────────────────────
// https://apis.data.go.kr/1611000/BldrgEnergyRatingService/getBldrgEnergyRatingInfo
export async function fetchEnergyRating(supabase: SupabaseClient, buildingId: string): Promise<any> {
  if (!ENERGY_API_KEY) {
    log.warn("[EnergyRating] API key missing — skipping");
    return null;
  }

  try {
    const url = `https://apis.data.go.kr/1611000/BldrgEnergyRatingService/getBldrgEnergyRatingInfo?serviceKey=${encodeURIComponent(ENERGY_API_KEY)}&buildingId=${buildingId}&numOfRows=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    
    const xml = await res.text();
    const grade = xmlText(xml, "energyRatingGrade");
    if (!grade) return null;
    
    const energy = parseFloat(xmlText(xml, "primaryEnergyConsumption") || "0");
    const rating = {
      building_id: buildingId,
      rating: grade,
      annual_energy_consumption: energy || 0,
      updated_at: new Date().toISOString(),
    };
    
    await supabase.from("energy_ratings").delete().eq("building_id", buildingId);
    const { data, error } = await supabase.from("energy_ratings").insert(rating).select().single();
    if (error) throw error;
    return data;
  } catch (err) {
    log.warn("[EnergyRating] API failed:", err);
    return null;
  }
}

// ─── A5: 소상공인 상권분석 API (SEMAS) ─────────────────────────────────────────
// https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInDong
const SEMAS_DISTRICT_CODES: Record<string, { signguCd: string; name: string }> = {
  "D001": { signguCd: "11200", name: "성수·성동 상권" },
  "D002": { signguCd: "11680", name: "강남·테헤란로 상권" },
  "D003": { signguCd: "11560", name: "여의도·영등포 상권" },
  "D004": { signguCd: "11440", name: "마포·홍대 상권" },
  "D005": { signguCd: "11140", name: "종로·중구 도심 상권" },
  "D006": { signguCd: "11710", name: "잠실·송파 상권" },
  "D007": { signguCd: "41135", name: "분당·판교 상권" },
  "D008": { signguCd: "28237", name: "부평·부천 경기서부 상권" },
};

/**
 * 상권 지수. SEMAS 키가 없거나 API 호출/해석에 실패하면 **아무것도 저장하지 않고 null** 을 반환한다.
 * (과거: 하드코딩 지수 D001~D003 을 commercial_district 에 upsert → 운영 DB 오염, M2-05/함정 15)
 * 호출 크론이 Promise.all 이므로 DB 오류도 throw 하지 않고 로그 후 null.
 */
export async function fetchCommercialDistrict(supabase: SupabaseClient, districtCode: string): Promise<any> {
  const dcInfo = SEMAS_DISTRICT_CODES[districtCode];

  if (!SEMAS_API_KEY) {
    log.warn(`[SEMAS] API key missing — district ${districtCode} skipped (no fallback upsert)`);
    return null;
  }
  if (!dcInfo) {
    log.warn(`[SEMAS] Unknown district code ${districtCode} — skipped`);
    return null;
  }

  try {
    const url = `https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInDong?serviceKey=${encodeURIComponent(SEMAS_API_KEY)}&divId=signguCd&key=${dcInfo.signguCd}&pageNo=1&numOfRows=1&type=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      log.warn(`[SEMAS] District ${districtCode} HTTP ${res.status} — nothing stored`);
      return null;
    }
    const json = await res.json();
    const totalStores = Number(json?.body?.totalCount);
    if (!Number.isFinite(totalStores) || totalStores <= 0) {
      log.warn(`[SEMAS] District ${districtCode} — no store count in response; nothing stored`);
      return null;
    }
    // 점포수 기반 상권 밀도 파생 지표 (등록 점포수 totalStores 에서만 계산; 실제 매출액·유동인구·폐업률은 API 미제공)
    const salesIdx = Math.min(10, totalStores / 500);
    const footfallIdx = Math.min(10, totalStores / 400);
    const district = {
      district_code: districtCode,
      district_name: `${dcInfo.name} (점포수 기반 파생)`,
      sales_volume_index: parseFloat(salesIdx.toFixed(1)),
      footfall_index: parseFloat(footfallIdx.toFixed(1)),
    };
    const { data, error } = await supabase.from("commercial_district").upsert(district, { onConflict: "district_code" }).select().single();
    if (error) {
      log.error(`[SEMAS] commercial_district upsert failed for ${districtCode}:`, error);
      return null;
    }
    return data;
  } catch (err) {
    log.warn(`[SEMAS] District ${districtCode} failed:`, err);
    return null;
  }
}

// ─── A6: 개별공시지가 API (국토부) ─────────────────────────────────────────────
// https://apis.data.go.kr/1611000/nsdi/EnsIdvLandPriceService/wgs84/getEnsIdvLandPriceInfos
export async function fetchOfficialLandPrice(supabase: SupabaseClient, pnu: string, year: number): Promise<any> {
  const result = await fetchLandPrice(pnu, year);
  const pricePerSqm = result?.pricePerSqm ?? 0;
  if (!pricePerSqm) {
    log.warn(`[OfficialLandPrice] No data for PNU ${pnu} year ${year}`);
    return null;
  }
  if (Number(result?.baseYear) !== year) {
    log.warn(
      `[OfficialLandPrice] Base year mismatch for PNU ${pnu}: requested ${year}, got ${result?.baseYear} — skipping store`,
    );
    return null;
  }

  const price = { pnu, year, price_per_sqm: pricePerSqm };
  const { data, error } = await supabase.from("official_land_prices").upsert(price, { onConflict: "pnu,year" }).select().single();
  if (error) throw error;
  return data;
}

// ─── A7: 건축허가 API (국토부 건축물대장) ────────────────────────────────────────
// https://apis.data.go.kr/1613000/ArchPmsService/getApBrPermitInfo
export async function fetchConstructionPermits(
  supabase: SupabaseClient,
  region: string,
): Promise<any[]> {
  if (!MOLIT_API_KEY) {
    log.warn("[ConstructionPermits] MOLIT_API_KEY missing — skipping");
    return [];
  }

  const REGION_SIGUNGU: Record<string, { code: string; name: string }> = {
    gbd:             { code: "11680", name: "강남구" },
    seongsu:         { code: "11200", name: "성동구" },
    ybd:             { code: "11560", name: "영등포구" },
    mapo:            { code: "11440", name: "마포구" },
    mapo_yongsan:    { code: "11440", name: "마포구" },
    yongsan:         { code: "11170", name: "용산구" },
    cbd:             { code: "11140", name: "중구" },
    songpa:          { code: "11710", name: "송파구" },
    songpa_gangdong: { code: "11710", name: "송파구" },
    bundang:         { code: "41135", name: "분당구" },
    bundang_pangyo:  { code: "41135", name: "분당구" },
  };
  const regionInfo = REGION_SIGUNGU[region];
  if (!regionInfo) {
    log.warn(`[ConstructionPermits] Unsupported region "${region}" — skipping to prevent cross-region pollution`);
    return [];
  }
  const results: any[] = [];

  try {
    const url = `https://apis.data.go.kr/1613000/ArchPmsService/getApBrPermitInfo?serviceKey=${encodeURIComponent(MOLIT_API_KEY)}&sigunguCd=${regionInfo.code}&numOfRows=5&pageNo=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = xmlAll(xml, "item");

    const permitMap = new Map<string, any>();
    for (const item of items) {
      const purposeRaw = xmlText(item, "mainPurpsCdNm") || xmlText(item, "etcPurps") || "";
      // 업무/근생 용도만 필터
      if (!/업무|근린|상업|판매/.test(purposeRaw)) continue;

      const text = `${regionInfo.name} ${xmlText(item, "platPlc") || ""} ${xmlText(item, "bldNm") || purposeRaw} 건축허가`;
      const totalArea = parseFloat(xmlText(item, "totArea") || "0");
      const floorCnt = xmlText(item, "grndFlrCnt") || "?";
      const ugFloorCnt = xmlText(item, "ugrndFlrCnt") || "0";
      const detail = `${purposeRaw} | 연면적 ${totalArea.toLocaleString()}㎡ | 지하${ugFloorCnt}층~지상${floorCnt}층`;

      permitMap.set(text, {
        text,
        detail,
        district: regionInfo.name,
        region,
      });
    }

    const permitsToUpsert = Array.from(permitMap.values());
    if (permitsToUpsert.length > 0) {
      const { data, error } = await supabase
        .from("construction_permits")
        .upsert(permitsToUpsert, { onConflict: "text" })
        .select();
      if (!error && data) results.push(...data);
    }
  } catch (err) {
    log.warn(`[ConstructionPermits] ${region} failed:`, err);
  }
  return results;
}
