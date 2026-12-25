/**
 * @file src/domain/external/permit-collector.ts
 * @description 국토교통부 건축HUB(세움터) 건축인허가·용도변경 1차 알파 수집 어댑터 (3-LLM 화이트박스 감사 합의 UP-08).
 *
 * - 자격증명: `DATA_GO_KR_API_KEY || MOLIT_API_KEY` 재사용 (미구독 401/403 시 크론 중단 없이 `skipped_unsubscribed` 진단 반환)
 * - 대상: 8대 수도권 핵심 시군구의 상업·업무용 통건물(근린생활·업무·판매·숙박) 신축/증축/대수선/용도변경 (대지 130~6,600㎡ 또는 연면적 330㎡+)
 * - 보안/헌법 §1 위생: 상세 지번·번지는 저장 단계에서 법정동 단위까지만 정규화하여 지번 노출을 원천 차단한다.
 */

import { SIGUNGU_TO_DISTRICT } from "./collector-regions";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("permit-collector");

export interface BuildingPermitCreEvent {
  permitKey: string;
  sigunguCode: string;
  district: string;
  dong: string;
  mainPurposeKo: string;
  permitKindKo: string;
  landAreaSqm: number;
  totAreaSqm: number;
  grndFlrCnt: number | null;
  ugrndFlrCnt: number | null;
  permitDateYmd: string;
  sourceUrl: string;
}

export interface BuildingPermitCollectResult {
  status: "ok" | "skipped_no_key" | "skipped_unsubscribed" | "error";
  events: BuildingPermitCreEvent[];
  diagnostics: string[];
}

const CRE_PURPOSE_RE = /(?:근린생활|업무시설|판매시설|숙박시설|교육연구|의료시설)/;
const EXCLUDE_RESIDENTIAL_PURPOSE_RE = /(?:공동주택|아파트|오피스텔|단독주택|다세대|다가구|연립주택|기숙사|창고시설)/;

const CORE_CRE_SIGUNGUS: readonly string[] = [
  "11680", // 강남구
  "11650", // 서초구
  "11200", // 성동구
  "11440", // 마포구
  "11170", // 용산구
  "11110", // 종로구
  "11140", // 중구
  "11560", // 영등포구
  "11710", // 송파구
  "41135", // 분당구
];

/** 주소에서 법정동명만 안전하게 추출하고 번지 숫자는 제거한다. */
export function extractDongOnlyFromPlatPlc(platPlc: string): string {
  const clean = String(platPlc ?? "").replace(/\s+/g, " ").trim();
  const dongMatch = clean.match(/([가-힣0-9]{1,10}(?:동\d*가|동|로|읍|면))(?=\s|$)/);
  return dongMatch ? dongMatch[1] : "";
}

export async function collectBuildingPermitCreEvents(options: {
  apiKey?: string;
  sigunguCodes?: readonly string[];
  lookbackDays?: number;
  numOfRows?: number;
} = {}): Promise<BuildingPermitCollectResult> {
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
      diagnostics: ["DATA_GO_KR_API_KEY / MOLIT_API_KEY 미설정으로 건축인허가 수집을 건너뛰었습니다."],
    };
  }

  const now = new Date();
  const lookbackDays = Math.min(30, Math.max(3, options.lookbackDays ?? 14));
  const endYmdCompact = now.toISOString().slice(0, 10).replace(/-/g, "");
  const startYmdCompact = new Date(now.getTime() - lookbackDays * 86_400_000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, "");

  // 시간당 슬롯에 따라 5개 시군구씩 순환 조회해 타임아웃 방지
  const hourIndex = now.getUTCHours() % 2;
  const targetSigungus =
    options.sigunguCodes ??
    (hourIndex === 0 ? CORE_CRE_SIGUNGUS.slice(0, 5) : CORE_CRE_SIGUNGUS.slice(5, 10));

  const events: BuildingPermitCreEvent[] = [];
  const diagnostics: string[] = [];
  let unsubscribedCount = 0;

  for (const sigunguCd of targetSigungus) {
    try {
      const serviceKeyParam = apiKey.includes("%") ? apiKey : encodeURIComponent(apiKey);
      const url =
        `https://apis.data.go.kr/1613000/ArchPmsHubService/getApBasisOulnInfo` +
        `?serviceKey=${serviceKeyParam}&sigunguCd=${sigunguCd}` +
        `&startDate=${startYmdCompact}&endDate=${endYmdCompact}` +
        `&numOfRows=${Math.min(50, options.numOfRows ?? 30)}&pageNo=1&_type=json`;

      const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      if (res.status === 401 || res.status === 403) {
        unsubscribedCount += 1;
        diagnostics.push(`ArchPmsHubService(${sigunguCd}) HTTP ${res.status} (활용신청 필요)`);
        break;
      }
      if (!res.ok) {
        diagnostics.push(`ArchPmsHubService(${sigunguCd}) HTTP ${res.status}`);
        continue;
      }
      const text = await res.text();
      if (/SERVICE_KEY_IS_NOT_REGISTERED|APPLICATION_ERROR|LIMITED_NUMBER_OF_SERVICE/i.test(text)) {
        unsubscribedCount += 1;
        diagnostics.push(`ArchPmsHubService 미구독 또는 한도 초과 응답`);
        break;
      }
      const json = JSON.parse(text) as {
        response?: {
          body?: {
            items?: { item?: Array<Record<string, unknown>> | Record<string, unknown> };
          };
        };
      };
      const rawItem = json.response?.body?.items?.item;
      const rows = Array.isArray(rawItem) ? rawItem : rawItem ? [rawItem] : [];

      for (const r of rows) {
        const mainPurps = String(r.mainPurpsCdNm ?? "").trim();
        if (!CRE_PURPOSE_RE.test(mainPurps) || EXCLUDE_RESIDENTIAL_PURPOSE_RE.test(mainPurps)) continue;

        const landAreaSqm = Number(r.platArea ?? 0);
        const totAreaSqm = Number(r.totArea ?? 0);
        if (
          !(
            (Number.isFinite(landAreaSqm) && landAreaSqm >= 130 && landAreaSqm <= 6600) ||
            (Number.isFinite(totAreaSqm) && totAreaSqm >= 330)
          )
        ) {
          continue;
        }

        const rawPmsDay = String(r.archPmsDay ?? r.stcnsDay ?? "").replace(/[^0-9]/g, "");
        if (rawPmsDay.length < 8) continue;
        const permitDateYmd = `${rawPmsDay.slice(0, 4)}-${rawPmsDay.slice(4, 6)}-${rawPmsDay.slice(6, 8)}`;
        const district = SIGUNGU_TO_DISTRICT.get(sigunguCd) ?? "서울";
        const dong = extractDongOnlyFromPlatPlc(String(r.platPlc ?? ""));
        const permitKindKo = String(r.archGbCdNm ?? "신축").trim() || "건축허가";
        const grndFlrCnt = Number(r.grndFlrCnt ?? 0) || null;
        const ugrndFlrCnt = Number(r.ugrndFlrCnt ?? 0) || null;
        const mgmPmsrgstPk = String(
          r.mgmPmsrgstPk ?? `${sigunguCd}-${rawPmsDay}-${Math.round(totAreaSqm || landAreaSqm)}`,
        ).trim();

        events.push({
          permitKey: mgmPmsrgstPk,
          sigunguCode: sigunguCd,
          district,
          dong,
          mainPurposeKo: mainPurps,
          permitKindKo,
          landAreaSqm: Number.isFinite(landAreaSqm) ? landAreaSqm : 0,
          totAreaSqm: Number.isFinite(totAreaSqm) ? totAreaSqm : 0,
          grndFlrCnt,
          ugrndFlrCnt,
          permitDateYmd,
          sourceUrl: `https://cloud.eais.go.kr/#archpms-${encodeURIComponent(mgmPmsrgstPk)}`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn(`[PermitCollector] sigungu=${sigunguCd} failed: ${msg}`);
      diagnostics.push(`ArchPmsHubService(${sigunguCd}): ${msg}`);
    }
  }

  if (unsubscribedCount > 0 && events.length === 0) {
    return { status: "skipped_unsubscribed", events: [], diagnostics };
  }
  return {
    status: events.length > 0 ? "ok" : diagnostics.length > 0 ? "error" : "ok",
    events,
    diagnostics,
  };
}
