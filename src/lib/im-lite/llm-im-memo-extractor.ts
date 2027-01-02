/**
 * @file llm-im-memo-extractor.ts
 * @description Case B Axis ①-B (T2) — Strict JSON LLM Primary Extractor for `from-dealcard`.
 *
 * Parses multi-parcel land areas, physical specs (preserving `null` when unconfirmed),
 * and full floor-by-floor leases (including `미확인`, `전세`, `공실`, `자가사용`, rent-free
 * recurrence & end dates) in a single isolated `callLLM` call, while keeping regex extractors
 * strictly as deterministic verifier / fallback.
 */
import { z } from 'zod';
import { callLLM } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';
import {
  extractRentFreeDetail,
  type ParsedMemoLeaseSummary,
} from '@/lib/rent-roll/memo-rent-roll-parser';
import type { RentRollRowItem, RentRollStatus } from '@/lib/rent-roll/tsv-parser';
import type { extractMemoExactAddressAndPrice } from '@/lib/deal-card/memo-pairing';

export const LlmImParcelSchema = z.object({
  jibun: z.string().trim().min(1).max(60),
  areaSqm: z
    .number()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? Math.round(v * 100) / 100 : null)),
  landCategory: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => v?.trim() || null),
  officialPricePerM2: z
    .number()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? Math.round(v) : null)),
});

export const LlmImFloorLeaseSchema = z.object({
  floor: z.string().trim().min(1).max(20),
  tenant_name: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v?.trim() || undefined),
  tenant_type: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v?.trim() || undefined),
  area_sqm: z
    .number()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? Math.round(v * 100) / 100 : undefined)),
  deposit_manwon: z
    .number()
    .min(0)
    .nullish()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null)),
  rent_manwon: z
    .number()
    .min(0)
    .nullish()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null)),
  mgmt_fee_manwon: z
    .number()
    .min(0)
    .nullish()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null)),
  lease_state: z.enum(['임대중', '전세', '공실', '자가사용', '미확인']),
  is_vacant: z
    .boolean()
    .nullish()
    .transform((v) => (typeof v === 'boolean' ? v : null)),
  rent_free_months: z
    .number()
    .min(0)
    .max(36)
    .nullish()
    .transform((v) => (typeof v === 'number' && v > 0 ? v : undefined)),
  rent_free_recurrence: z.enum(['annual', 'first_year', 'one_time', 'unspecified']).nullish(),
  rent_free_stage: z.enum(['contracted', 'proposed']).nullish(),
  rent_free_end_date: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v?.trim() || undefined),
  expiry: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v?.trim() || undefined),
  note: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v?.trim() || undefined),
});

export const LlmImMemoExtractionSchema = z.object({
  parcels: z.array(LlmImParcelSchema).max(24).default([]),
  totalLandAreaSqm: z
    .number()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? Math.round(v * 100) / 100 : null)),
  totalGfaSqm: z
    .number()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? Math.round(v * 100) / 100 : null)),
  askingPriceManwon: z
    .number()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? Math.round(v) : null)),
  floorsAbove: z
    .number()
    .int()
    .positive()
    .max(120)
    .nullish()
    .transform((v) => (v && v > 0 ? v : null)),
  floorsBelow: z
    .number()
    .int()
    .min(0)
    .max(20)
    .nullish()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
  parkingCount: z
    .number()
    .int()
    .min(0)
    .max(500)
    .nullish()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
  elevatorCount: z
    .number()
    .int()
    .min(0)
    .max(30)
    .nullish()
    .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
  completionYear: z
    .number()
    .int()
    .min(1900)
    .max(2035)
    .nullish()
    .transform((v) => (v && v >= 1900 ? v : null)),
  zoning: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v?.trim() || null),
  buildingName: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v?.trim() || null),
  floorLeases: z.array(LlmImFloorLeaseSchema).max(80).default([]),
});

export type LlmImMemoExtraction = z.infer<typeof LlmImMemoExtractionSchema>;

const IM_MEMO_SYSTEM_PROMPT = [
  '당신은 한국 상업용 부동산 중개 메모를 제안서(IM) 원장 JSON으로 구조화하는 전문 파서입니다.',
  '반드시 순수 JSON 객체 하나만 출력하십시오. 설명·마크다운 금지.',
  '스키마:',
  '{"parcels":[{"jibun":"동교동 987-81","areaSqm":150.31,"landCategory":"대","officialPricePerM2":null}],"totalLandAreaSqm":null,"totalGfaSqm":null,"askingPriceManwon":null,"floorsAbove":null,"floorsBelow":null,"parkingCount":null,"elevatorCount":null,"completionYear":null,"zoning":null,"buildingName":null,"floorLeases":[{"floor":"1F","tenant_name":"카페모모","tenant_type":"카페","area_sqm":64.2,"deposit_manwon":10000,"rent_manwon":800,"lease_state":"임대중","is_vacant":false,"rent_free_months":null,"rent_free_recurrence":null,"rent_free_end_date":null,"expiry":null,"note":null}]}',
  '규칙:',
  '1) 다필지: 각 필지의 개별 areaSqm을 절대 합계로 덮어쓰지 말고 필지별로 분리 보존할 것. 합계는 totalLandAreaSqm에 별도 기재.',
  '2) 미확인 값 보호: 지상 총 층수·지하층 유무·주차·승강기·준공연도 등이 미확인이거나 미기재면 반드시 null로 둘 것 (0으로 채우지 말 것!).',
  '3) 임대차 행: floor는 "B1", "1F", "2F", "2F~3F" 형식. tenant_name에서 평수("81평")와 한국어 조사("이/가/은/는/에게/에서/과는")만 제거하되, "포레결짐", "어라운드결카페", "모아린결디자인" 같은 복합 상호의 끝 업종 음절을 절대 잘라내지 말고 상호 전체를 그대로 tenant_name에 보존하고 업종만 tenant_type에 별도 기재할 것.',
  '4) 점유 상태(lease_state):',
  '   - "임대중": 월세 계약 중',
  '   - "전세": 전세 보증금 계약 (rent_manwon: 0, is_vacant: false)',
  '   - "공실": 명시적 공실만 (is_vacant: true)',
  '   - "자가사용": 자가/사옥/직영',
  '   - "미확인": "임대 여부 미확인", "임대 현황 미확인", "공실 여부 미확인"인 경우 반드시 "미확인" (is_vacant: false, deposit_manwon: null, rent_manwon: null — 절대 0으로 채우지 말 것!)',
  '   - 보증금이나 월세 중 원문에 기재되지 않은 항목은 0이 아니라 반드시 null로 둘 것(명시적 "보증금 0원"이나 전세의 월세만 0 기재).',
  '5) 금액 단위는 만원(1억=10000). 매매가 만원 단위 엄수: 128억 = 1280000, 142억 = 1420000 (0 누락 금지!). 면적이 평이면 ×3.305785로 ㎡ 환산해 소수 둘째 자리까지 기재.',
  '6) 개별 층 계약이 1건 이상 있으면 "전층 합계"·"확인분 합계"·"건물 전체" 같은 집계행은 floorLeases에 절대 넣지 말 것! 별도 관리비가 있으면 mgmt_fee_manwon(만원)에 기재.',
  '7) 렌트프리: rent_free_months(개월), rent_free_recurrence("annual"|"first_year"|"one_time"|"unspecified"), rent_free_end_date("2027년 3월 31일까지", "2027-02-28까지", "2월 말까지" 등 원문). "렌트프리 YYYY년 M월 D일까지 1회성"처럼 개월 수 없이 종료일만 있어도 반드시 rent_free_end_date와 rent_free_recurrence="one_time"을 보존할 것.',
  '8) "2009년 준공", "주차 3대", "매매가 80억" 같은 건물 전체 정보는 절대 임대차 행 tenant_name/floor에 섞지 말 것.',
].join('\n');

export function salvageLlmImMemoJson(raw: unknown): LlmImMemoExtraction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const direct = LlmImMemoExtractionSchema.safeParse(raw);
  if (direct.success) return direct.data;

  const rec = raw as Record<string, unknown>;
  const parcels = Array.isArray(rec.parcels)
    ? rec.parcels
        .map((p) => LlmImParcelSchema.safeParse(p))
        .filter((r) => r.success)
        .map((r) => r.data)
        .slice(0, 24)
    : [];
  const floorLeases = Array.isArray(rec.floorLeases)
    ? rec.floorLeases
        .map((fl) => LlmImFloorLeaseSchema.safeParse(fl))
        .filter((r) => r.success)
        .map((r) => r.data)
        .slice(0, 80)
    : [];
  const baseOnly = LlmImMemoExtractionSchema.safeParse({
    ...rec,
    parcels: [],
    floorLeases: [],
  });
  if (baseOnly.success) {
    return {
      ...baseOnly.data,
      parcels,
      floorLeases,
    };
  }
  return {
    parcels,
    totalLandAreaSqm:
      typeof rec.totalLandAreaSqm === 'number' && rec.totalLandAreaSqm > 0
        ? Math.round(rec.totalLandAreaSqm * 100) / 100
        : null,
    totalGfaSqm:
      typeof rec.totalGfaSqm === 'number' && rec.totalGfaSqm > 0
        ? Math.round(rec.totalGfaSqm * 100) / 100
        : null,
    askingPriceManwon:
      typeof rec.askingPriceManwon === 'number' && rec.askingPriceManwon > 0
        ? Math.round(rec.askingPriceManwon)
        : null,
    floorsAbove:
      typeof rec.floorsAbove === 'number' && Number.isInteger(rec.floorsAbove) && rec.floorsAbove > 0
        ? rec.floorsAbove
        : null,
    floorsBelow:
      typeof rec.floorsBelow === 'number' && Number.isInteger(rec.floorsBelow) && rec.floorsBelow >= 0
        ? rec.floorsBelow
        : null,
    parkingCount:
      typeof rec.parkingCount === 'number' && Number.isInteger(rec.parkingCount) && rec.parkingCount >= 0
        ? rec.parkingCount
        : null,
    elevatorCount:
      typeof rec.elevatorCount === 'number' && Number.isInteger(rec.elevatorCount) && rec.elevatorCount >= 0
        ? rec.elevatorCount
        : null,
    completionYear:
      typeof rec.completionYear === 'number' &&
      Number.isInteger(rec.completionYear) &&
      rec.completionYear >= 1900 &&
      rec.completionYear <= 2035
        ? rec.completionYear
        : null,
    zoning: typeof rec.zoning === 'string' && rec.zoning.trim() ? rec.zoning.trim().slice(0, 40) : null,
    buildingName:
      typeof rec.buildingName === 'string' && rec.buildingName.trim()
        ? rec.buildingName.trim().slice(0, 60)
        : null,
    floorLeases,
  };
}

export async function extractImMemoStructuredWithLlm(
  memoText: string,
): Promise<LlmImMemoExtraction | null> {
  const source = String(memoText || '').trim();
  if (source.length < 15) return null;
  if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return null;

  try {
    const llmRes = await callLLM(
      {
        systemPrompt: IM_MEMO_SYSTEM_PROMPT,
        userPrompt: source.slice(0, 10_000),
        model: getModel('sol'),
        reasoningEffort: 'low',
        temperature: 0,
        maxTokens: 2200,
        responseFormat: 'json_object',
      },
      { allowMock: false, timeoutMs: 12_000 },
    );
    if ((llmRes as { isMock?: boolean }).isMock) return null;
    const rawContent = typeof llmRes.content === 'string' ? llmRes.content.trim() : '';
    if (!rawContent) return null;
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsedJson = JSON.parse(jsonMatch[0]) as unknown;
    return salvageLlmImMemoJson(parsedJson);
  } catch {
    return null;
  }
}

export interface ReconciledImMemoExtraction {
  parcels: Array<{
    jibun: string;
    areaM2?: number;
    landCategory?: string;
    officialPricePerM2?: number;
  }>;
  totalLandAreaSqm?: number;
  gfaSqm?: number;
  askingPriceManwon?: number;
  floorsAbove?: number;
  floorsBelow?: number;
  parkingCount?: number;
  elevatorCount?: number;
  completionYear?: number;
  zoning?: string;
  buildingName?: string;
  leases: ParsedMemoLeaseSummary;
}

function mapLeaseStateToStatus(
  state: z.infer<typeof LlmImFloorLeaseSchema>['lease_state'],
): RentRollStatus {
  if (state === '공실') return 'vacant';
  if (state === '전세') return 'jeonse';
  if (state === '자가사용') return 'owner';
  if (state === '미확인') return 'unconfirmed';
  return 'occupied';
}

function normalizeFloorKey(fl: string): string {
  return String(fl || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/^지하(\d+)층?$/, 'B$1')
    .replace(/층$/, 'F');
}

export const IS_SUMMARY_RENT_ROW_RE =
  /^(?:전층\s*합계|건물\s*전체|임대\s*합계|전세\s*합계|합계|총계|소계|전체\s*합계|확인분\s*합계|전층)$/;

export function isSummaryRentRollRow(row: { floor?: string; unit?: string; use?: string }): boolean {
  const fl = String(row?.floor ?? '').trim();
  const unit = String(row?.unit ?? '').trim();
  const use = String(row?.use ?? '').trim();
  return (
    IS_SUMMARY_RENT_ROW_RE.test(fl) ||
    unit === '건물 전체' ||
    /^(?:임대|전세|전층|확인분)\s*합계$/.test(use)
  );
}

/**
 * Pure deterministic reconciler for `from-dealcard`:
 * LLM Strict JSON is primary when present; regex parser verifies missing floors & serves as fallback.
 */
export function reconcileImMemoLlmWithRegex(params: {
  llm: LlmImMemoExtraction | null;
  regexExtracted: ReturnType<typeof extractMemoExactAddressAndPrice>;
  regexLeases: ParsedMemoLeaseSummary;
  memoText?: string;
}): ReconciledImMemoExtraction {
  const { llm, regexExtracted, regexLeases, memoText = '' } = params;

  const stripSummaryWhenPhysicalExists = (rows: RentRollRowItem[]): RentRollRowItem[] => {
    const physical = rows.filter((r) => !isSummaryRentRollRow(r));
    return physical.length > 0 ? physical : rows;
  };

  if (!llm) {
    const cleanRows = stripSummaryWhenPhysicalExists(regexLeases.rows);
    return {
      parcels: [],
      totalLandAreaSqm: regexExtracted.landAreaSqm,
      gfaSqm: regexExtracted.gfaSqm,
      askingPriceManwon: regexExtracted.askingPriceManwon,
      zoning: regexExtracted.zoning,
      buildingName: regexExtracted.buildingName,
      leases:
        cleanRows.length === regexLeases.rows.length
          ? regexLeases
          : {
              ...regexLeases,
              rows: cleanRows,
              totalDepositManwon: cleanRows.reduce(
                (acc, r) => (r.status === 'vacant' || r.status === 'unconfirmed' ? acc : acc + (Number(r.depositManwon) || 0)),
                0,
              ),
              totalMonthlyRentManwon: cleanRows.reduce(
                (acc, r) =>
                  r.status === 'vacant' || r.status === 'unconfirmed' || r.status === 'jeonse'
                    ? acc
                    : acc + (Number(r.monthlyRentManwon) || 0),
                0,
              ),
            },
    };
  }

  // 1) Parcels — keep individual areaM2 strictly separate from totalLandAreaSqm
  const parcels = llm.parcels
    .filter((p) => p.jibun.trim().length > 0)
    .map((p) => ({
      jibun: p.jibun.trim(),
      ...(p.areaSqm && p.areaSqm > 0 ? { areaM2: p.areaSqm } : {}),
      ...(p.landCategory ? { landCategory: p.landCategory } : {}),
      ...(p.officialPricePerM2 && p.officialPricePerM2 > 0
        ? { officialPricePerM2: p.officialPricePerM2 }
        : {}),
    }));

  const parcelAreaSum =
    parcels.length >= 2 && parcels.every((p) => typeof p.areaM2 === 'number' && p.areaM2 > 0)
      ? Math.round(parcels.reduce((acc, p) => acc + (p.areaM2 || 0), 0) * 100) / 100
      : undefined;

  const totalLandAreaSqm =
    llm.totalLandAreaSqm && llm.totalLandAreaSqm > 0
      ? llm.totalLandAreaSqm
      : parcelAreaSum ?? regexExtracted.landAreaSqm;

  // 2) Floor leases — LLM primary + deterministic brand-restoration & rent-free reconciliation with regex
  const regexByFloor = new Map<string, RentRollRowItem>();
  for (const rx of regexLeases.rows) {
    const k = normalizeFloorKey(rx.floor);
    if (k && !regexByFloor.has(k)) regexByFloor.set(k, rx);
  }
  const restoreFullMemoBrandName = (
    shortName: string | undefined,
    rxRow: RentRollRowItem | undefined,
  ): string | undefined => {
    const clean = shortName?.trim();
    if (!clean) return rxRow?.tenantName;
    if (rxRow?.tenantName && rxRow.tenantName.startsWith(clean) && rxRow.tenantName.length > clean.length) {
      return rxRow.tenantName;
    }
    if (memoText && clean.length >= 2) {
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const fullM = memoText.match(new RegExp(`(?<![가-힣A-Za-z0-9])${escaped}([가-힣A-Za-z0-9]{1,8})(?=(?:에서|에게|이랑|이|가|은|는|의|도|와|과)?(?:[\\s,./()·;\\n]|$))`));
      if (fullM) {
        const candidate = `${clean}${fullM[1]}`.replace(/(?:에서|에게|이랑|이|가|은|는|의|도|와|과)$/, '');
        if (candidate.length > clean.length && candidate.length <= 24) {
          return candidate;
        }
      }
    }
    return clean;
  };
  const convertedLlmRows: RentRollRowItem[] = llm.floorLeases.map((r, idx) => {
    const floorKey = normalizeFloorKey(r.floor);
    const rxMatch = regexByFloor.get(floorKey);
    const status =
      r.is_vacant === true && r.lease_state !== '미확인'
        ? 'vacant'
        : mapLeaseStateToStatus(r.lease_state);
    const isProposedRf =
      r.rent_free_stage === 'proposed' || status === 'vacant';
    const inferredFromEnd =
      (!r.rent_free_months || r.rent_free_months <= 0) && r.rent_free_end_date
        ? extractRentFreeDetail(`렌트프리 ${r.rent_free_end_date} 1회성`)
        : null;
    const effectiveRfMonths =
      (r.rent_free_months && r.rent_free_months > 0 ? r.rent_free_months : undefined) ??
      inferredFromEnd?.months ??
      (!isProposedRf && rxMatch?.rentFreeMonths && rxMatch.rentFreeMonths > 0 ? rxMatch.rentFreeMonths : undefined);
    const effectiveRecurrence =
      r.rent_free_recurrence ??
      (r.rent_free_end_date ? 'one_time' : inferredFromEnd?.recurrence);
    const rfNote =
      !isProposedRf &&
      !(r.rent_free_months && r.rent_free_months > 0) &&
      !r.rent_free_end_date &&
      rxMatch?.note &&
      /렌트\s*프리|무상\s*임대/.test(rxMatch.note)
        ? rxMatch.note
        : effectiveRfMonths && effectiveRfMonths > 0
          ? isProposedRf
            ? `신규 임차 시 렌트프리 ${effectiveRfMonths}개월 협의 중`
            : r.rent_free_end_date
              ? `렌트프리 ${effectiveRfMonths}개월(${r.rent_free_end_date} · 첫해 일회성)`
              : `${
                  effectiveRecurrence === 'first_year' || effectiveRecurrence === 'one_time'
                    ? '첫해 '
                    : effectiveRecurrence === 'annual'
                      ? '매년 '
                      : ''
                }렌트프리 ${effectiveRfMonths}개월`
          : r.rent_free_end_date
            ? `렌트프리 ${r.rent_free_end_date}(1회)`
            : undefined;
    const combinedNote =
      [
        r.note,
        rfNote && !/렌트\s*프리|무상\s*임대/.test(r.note || '') ? rfNote : undefined,
        rxMatch?.note && /관리비\s*별도/.test(rxMatch.note) && !/관리비/.test(r.note || '')
          ? '관리비 별도(미확인)'
          : undefined,
      ]
        .filter(Boolean)
        .join(' · ') || undefined;
    const cleanTenant =
      status === 'unconfirmed'
        ? undefined
        : status === 'vacant'
          ? undefined
          : restoreFullMemoBrandName(r.tenant_name, rxMatch);
    const cleanUse =
      status === 'unconfirmed'
        ? ''
        : status === 'vacant'
          ? '공실'
          : (r.tenant_type || cleanTenant || (status === 'jeonse' ? '전세' : '임대 중')).trim();
    const hasExplicitDep = r.deposit_manwon !== null && r.deposit_manwon !== undefined;
    const hasExplicitRent = r.rent_manwon !== null && r.rent_manwon !== undefined;
    return {
      id: `llm-memo-lease-${idx + 1}`,
      floor: floorKey,
      unit: '',
      use: cleanUse,
      ...(cleanTenant ? { tenantName: cleanTenant } : {}),
      ...(r.area_sqm && r.area_sqm > 0 ? { areaSqm: r.area_sqm } : {}),
      depositManwon: status === 'unconfirmed' || status === 'vacant' ? 0 : r.deposit_manwon ?? 0,
      monthlyRentManwon:
        status === 'unconfirmed' || status === 'jeonse' || status === 'vacant'
          ? 0
          : r.rent_manwon ?? 0,
      depositInputState:
        status === 'unconfirmed'
          ? 'missing'
          : status === 'vacant' || hasExplicitDep
            ? 'entered'
            : 'missing',
      monthlyRentInputState:
        status === 'unconfirmed'
          ? 'missing'
          : status === 'vacant' || status === 'jeonse' || hasExplicitRent
            ? 'entered'
            : 'missing',
      maintenanceManwon:
        status === 'unconfirmed' || status === 'vacant' ? 0 : r.mgmt_fee_manwon ?? 0,
      leaseExpiry: r.expiry || '',
      status,
      ...(effectiveRfMonths && effectiveRfMonths > 0 && !isProposedRf
        ? { rentFreeMonths: effectiveRfMonths }
        : {}),
      ...(combinedNote ? { note: combinedNote } : {}),
    };
  });

  const physicalLlmRows = convertedLlmRows.filter((r) => !isSummaryRentRollRow(r));
  const physicalRegexRows = regexLeases.rows.filter((r) => !isSummaryRentRollRow(r));

  let mergedRows: RentRollRowItem[] =
    physicalLlmRows.length > 0 ? physicalLlmRows : convertedLlmRows;
  if (physicalLlmRows.length === 0 && physicalRegexRows.length > 0) {
    mergedRows = physicalRegexRows;
  } else if (mergedRows.length === 0) {
    mergedRows = regexLeases.rows;
  } else {
    const seenFloors = new Set(mergedRows.map((r) => normalizeFloorKey(r.floor)));
    const sourceRegex = physicalRegexRows.length > 0 ? physicalRegexRows : regexLeases.rows;
    for (const rxRow of sourceRegex) {
      if (mergedRows.some((r) => !isSummaryRentRollRow(r)) && isSummaryRentRollRow(rxRow)) {
        continue;
      }
      const key = normalizeFloorKey(rxRow.floor);
      if (key && !seenFloors.has(key)) {
        seenFloors.add(key);
        mergedRows.push(rxRow);
      }
    }
  }
  mergedRows = stripSummaryWhenPhysicalExists(mergedRows);

  let totalDepositManwon = 0;
  let totalMonthlyRentManwon = 0;
  let hasJeonse = false;
  let maxRfMonths = 0;
  for (const r of mergedRows) {
    if (r.status === 'unconfirmed' || r.status === 'vacant') continue;
    if (r.status === 'jeonse') {
      hasJeonse = true;
      totalDepositManwon += Number(r.depositManwon) || 0;
      continue;
    }
    totalDepositManwon += Number(r.depositManwon) || 0;
    totalMonthlyRentManwon += Number(r.monthlyRentManwon) || 0;
    if (typeof r.rentFreeMonths === 'number' && r.rentFreeMonths > maxRfMonths) {
      maxRfMonths = r.rentFreeMonths;
    }
  }

  return {
    parcels,
    totalLandAreaSqm,
    gfaSqm: llm.totalGfaSqm ?? regexExtracted.gfaSqm,
    // Claude T2-01 P0: ALWAYS prefer deterministic regex asking price (never let LLM drop a zero: 128억 -> 12.8억!)
    askingPriceManwon: regexExtracted.askingPriceManwon ?? llm.askingPriceManwon ?? undefined,
    floorsAbove: llm.floorsAbove ?? undefined,
    floorsBelow: llm.floorsBelow ?? undefined,
    parkingCount: llm.parkingCount ?? undefined,
    elevatorCount: llm.elevatorCount ?? undefined,
    completionYear: llm.completionYear ?? undefined,
    zoning: llm.zoning ?? regexExtracted.zoning,
    buildingName: llm.buildingName ?? regexExtracted.buildingName,
    leases: {
      rows: mergedRows,
      totalDepositManwon,
      totalMonthlyRentManwon,
      hasJeonse,
      hasRentFree: maxRfMonths > 0 || regexLeases.hasRentFree,
      ...(maxRfMonths > 0 ? { rentFreeMonths: maxRfMonths } : {}),
    },
  };
}
