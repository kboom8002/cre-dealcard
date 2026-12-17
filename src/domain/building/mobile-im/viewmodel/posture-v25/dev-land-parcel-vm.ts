/**
 * @file dev-land-parcel-vm.ts
 * @description 신축·개발부지형(development) 전용 A29 개발 규모·필지 및 명도 검토 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - 검토 용적률(plannedFarPct) 또는 가설계 첨부(prelimDesignAttached + explicit plannedGfa)가 없으면
 *   임의 신축 연면적·사업성을 산출하지 않는다.
 * - 국토계획법 제84조(330㎡ / 노선상업 660㎡ / 녹지 혼재 특칙)는 C1 교정본(evaluateNationalPlanningArticle84)을 연동한다.
 * - 대지 평당가는 도로지분 포함·제외 여부를 명시한다.
 */

import {
  evaluateNationalPlanningArticle84,
  lookupMunicipalZoningOrdinance,
  type Article84EvaluationResult,
} from '../../municipal-zoning-ordinance';

export interface ZoningShareItem {
  zone: string;
  areaSqm?: number;
  sharePct: number;
}
import { POSTURE_LEGAL_ONE_LINERS } from './fact-guards';
import { normalizeV25FloorTableRows, type V25FloorRowLike } from './layout-spec';
import { formatPyeong, sqmToPyeong } from '@/lib/utils/area-conversion';

export interface DevParcelRow extends V25FloorRowLike {
  jibun: string;
  jimok: string;
  areaDisplay: string;
  zoning: string;
}

export interface DevLandParcelVm {
  mode: 'numeric' | 'verification';
  kpis: Array<{ label: string; value: string; sub: string; accent?: boolean }>;
  parcels: DevParcelRow[];
  parcelHeaderNote: string | null;
  parcelTotalRow?: { countLabel: string; areaDisplay: string; zoningSummary: string } | null;
  parcelSumMismatchNote: string | null;
  article84Summary: string | null;
  otherLawsNote: string | null;
  checklistRows: Array<{ label: string; value: string }>;
  legalNotice: string;
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

export function buildDevLandParcelVm(params: {
  landAreaSqm?: number | null;
  roadShareSqm?: number | null;
  roadShareIncludedInPrice?: boolean | null;
  askingPriceKrw: number;
  pnu?: string | null;
  address?: string | null;
  zoningDistrict?: string | null;
  zoningShares?: ZoningShareItem[] | null;
  parcels?: Array<Record<string, any>> | null;
  otherLawsText?: string | null;
  plannedFarPct?: number | null;
  plannedGfaSqm?: number | null;
  targetTotalScalePyeong?: number | null;
  prelimDesignAttached?: boolean;
  bulkSaleConfirmed?: boolean | null;
  evictionResponsibility?: string | null;
  roadWidthMeters?: number | null;
  roadConditionText?: string | null;
  existingOccupancyNote?: string | null;
  existingTenantCount?: number | null;
  handoverAgreementConfirmed?: boolean;
  isBlind?: boolean;
}): DevLandParcelVm {
  const landSqm = pos(params.landAreaSqm) ?? 0;
  const landPy = landSqm > 0 ? sqmToPyeong(landSqm) : 0;
  const roadSqm = pos(params.roadShareSqm) ?? 0;

  const shares = Array.isArray(params.zoningShares)
    ? params.zoningShares.filter((s) => s && s.zone && ((s.areaSqm ?? 0) > 0 || s.sharePct > 0))
    : [];
  const art84: Article84EvaluationResult | null =
    shares.length >= 2 && landSqm > 0
      ? evaluateNationalPlanningArticle84({
          zoningShares: shares.map((s) => ({
            zone: s.zone,
            areaSqm: s.areaSqm,
            sharePct: s.sharePct,
          })),
          totalAreaSqm: landSqm,
          pnu: str(params.pnu) || undefined,
          address: str(params.address) || undefined,
        })
      : null;

  const singleOrdinance =
    !art84 && str(params.zoningDistrict)
      ? lookupMunicipalZoningOrdinance({
          pnu: str(params.pnu) || undefined,
          address: str(params.address) || undefined,
          zoningDistrict: str(params.zoningDistrict),
        })
      : null;

  // KPI 1: 대지면적
  const kpi1 = {
    label: '대지면적 (전체)',
    value:
      params.isBlind && landSqm > 0
        ? `약 ${Math.round(landPy)}평대`
        : landSqm > 0
          ? `${formatPyeong(landSqm, 1)}평 (${Math.round(landSqm).toLocaleString('ko-KR')}㎡)`
          : '공부 면적 확인 필요',
    sub: roadSqm > 0 ? `도로지분 약 ${formatPyeong(roadSqm, 1)}평 별도 확인` : '토지대장·등기 면적 대조 기준',
  };

  // KPI 2: 조례 기준 (참고·인허가 확인 필요)
  let ordinanceVal = '조례 확인 필요';
  let ordinanceSub = '지자체 도시계획조례 및 지구단위계획 별도 확인';
  if (art84) {
    if (art84.rule === 'article84_weighted_under_limit' && art84.weightedBcrPct != null && art84.weightedFarPct != null) {
      ordinanceVal = `${art84.weightedBcrPct}% / ${art84.weightedFarPct}% (가중 검토)`;
      ordinanceSub = `국토계획법 제84조 · 단일 대지·관할 조례 확인 필요`;
    } else if (art84.rule === 'article84_weighted_under_limit') {
      ordinanceVal = '가중평균 적용 검토';
      ordinanceSub = `최소 용도지역 부분 ${art84.limitThresholdSqm}㎡ 이하 · 단일 대지·관할 조례 확인 필요`;
    } else if (art84.rule === 'article84_green_separate') {
      ordinanceVal = '구역별 분리 적용 (녹지 특칙)';
      ordinanceSub = '녹지지역 혼재 · 단일 가중평균 미적용 (인허가 확인 필요)';
    } else {
      ordinanceVal = '구역별 분리 적용 (한도 초과)';
      ordinanceSub = '최소 용도지역 부분 기준면적 초과 · 구역별 별도 적용 (인허가 확인 필요)';
    }
  } else if (singleOrdinance) {
    ordinanceVal = `${singleOrdinance.bcrPct}% / ${singleOrdinance.farPct}%`;
    ordinanceSub = singleOrdinance.referenceLabel;
  }
  const kpi2 = { label: '검토 기준 (건폐·용적률)', value: ordinanceVal, sub: ordinanceSub };

  // KPI 3: 검토 규모 (명시 검토율 또는 가설계 시에만 산출)
  const plannedFar = pos(params.plannedFarPct);
  const explicitPlannedGfa = pos(params.plannedGfaSqm);
  const hasPlannedScale = Boolean((plannedFar != null && landSqm > 0) || (params.prelimDesignAttached && explicitPlannedGfa != null));
  const computedGfaSqm = explicitPlannedGfa ?? (plannedFar != null && landSqm > 0 ? (landSqm * plannedFar) / 100 : null);
  const targetTotalPy = pos(params.targetTotalScalePyeong);
  const computedGfaPy = computedGfaSqm != null ? sqmToPyeong(computedGfaSqm) : null;
  const kpi3Sub =
    targetTotalPy != null && computedGfaPy != null && targetTotalPy > computedGfaPy + 10
      ? `지상 용적률 산입 기준 (지하 포함 검토 총 약 ${Math.round(targetTotalPy)}평 · 인허가 미확정)`
      : art84 != null
        ? '※ 가중평균 검토 가정치 — 인허가·일조·주차 확보에 따라 변동 (미확정)'
        : '※ 인허가·일조사선·주차 확보에 따라 변동 (미확정)';
  const kpi3 = hasPlannedScale && computedGfaSqm != null
    ? {
        label: params.prelimDesignAttached ? '가설계 검토 연면적' : '검토 용적률 기준 규모',
        value: params.isBlind
          ? `약 ${Math.round(sqmToPyeong(computedGfaSqm))}평대 (미확정)`
          : `약 ${sqmToPyeong(computedGfaSqm).toFixed(0)}평 (용적률 ${plannedFar ? `${plannedFar}%` : '가설계'})`,
        sub: kpi3Sub,
        accent: true,
      }
    : {
        label: '신축 검토 규모',
        value: '검토 용적률·가설계 미입력',
        sub: '인허가·가설계 입력 전 임의 사업성·연면적 산출 차단',
      };

  // KPI 4: 대지 평당가 (도로지분 포함/제외 명시)
  const unitPriceMan = landPy > 0 && params.askingPriceKrw > 0 ? Math.round(params.askingPriceKrw / 10_000 / landPy) : 0;
  const roadScopeSub =
    roadSqm > 0 && params.roadShareIncludedInPrice === true
      ? '도로지분 포함 매매가 기준'
      : roadSqm > 0 && params.roadShareIncludedInPrice === false
        ? '도로지분 제외 대지 단가 기준'
        : roadSqm > 0
          ? '도로지분 대가 포함 여부 계약 전 확인'
          : '매매 희망가 ÷ 공부상 대지면적 기준';
  const kpi4 = {
    label: '대지 평당 매매가',
    value: params.isBlind
      ? '비식별 구간 표기'
      : unitPriceMan >= 10_000
        ? `${(unitPriceMan / 10_000).toFixed(2)}억/평 (${unitPriceMan.toLocaleString('ko-KR')}만)`
        : unitPriceMan > 0
          ? `${unitPriceMan.toLocaleString('ko-KR')}만 원/평`
          : '매매가·대지면적 확인 필요',
    sub: roadScopeSub,
  };

  // 하단 좌측: 필지 구성 표 (최대 5행 정규화)
  const rawParcels = Array.isArray(params.parcels)
    ? params.parcels.filter((p): p is Record<string, any> => Boolean(p && typeof p === 'object'))
    : [];
  const mappedRows: DevParcelRow[] = rawParcels.map((p, idx) => {
    const aSqm = pos(p.areaSqm ?? p.area_sqm ?? p.lndpclAr);
    const jibun = params.isBlind ? `필지 ${idx + 1}` : str(p.jibun ?? p.address ?? p.pnu) || `필지 ${idx + 1}`;
    const jimok = str(p.jimok ?? p.lndcgrCodeNm) || '대';
    const zoning = str(p.zoning ?? p.zoningDistrict ?? params.zoningDistrict) || '확인 필요';
    const areaDisplay = params.isBlind
      ? aSqm != null
        ? `약 ${Math.round(aSqm / 10) * 10}㎡`
        : '-'
      : aSqm != null
        ? `${formatPyeong(aSqm, 1)}평 (${Math.round(aSqm).toLocaleString('ko-KR')}㎡)`
        : '-';
    return {
      floor: jibun,
      jibun,
      jimok,
      use: jimok,
      status: zoning,
      zoning,
      areaSqm: aSqm,
      areaDisplay,
      handoverLabel: zoning,
      planLabel: jimok,
    };
  });

  if (mappedRows.length === 0 && shares.length > 0) {
    shares.forEach((s, idx) => {
      const calcSqm = pos(s.areaSqm) ?? (landSqm > 0 && s.sharePct > 0 ? Math.round((landSqm * s.sharePct) / 100) : null);
      mappedRows.push({
        floor: `구획 ${idx + 1}`,
        jibun: `구획 ${idx + 1}`,
        jimok: '대',
        use: '대',
        status: s.zone,
        zoning: s.zone,
        areaSqm: calcSqm,
        areaDisplay: calcSqm != null ? `${formatPyeong(calcSqm, 1)}평 (${Math.round(calcSqm).toLocaleString('ko-KR')}㎡)` : `${s.sharePct}%`,
      });
    });
  }

  const parcels = normalizeV25FloorTableRows(mappedRows, 5);
  const splitSumSqm = rawParcels.reduce((acc, p) => acc + (pos(p.areaSqm ?? p.area_sqm ?? p.lndpclAr) ?? 0), 0);
  const totalParcelSqm =
    splitSumSqm > 0
      ? splitSumSqm
      : mappedRows.reduce((acc, r) => acc + (pos(r.areaSqm) ?? 0), 0);
  const parcelTotalRow =
    !params.isBlind && mappedRows.length >= 2 && totalParcelSqm > 0
      ? {
          countLabel: `합계 (${mappedRows.length}${rawParcels.length >= 2 ? '필지' : '구획'})`,
          areaDisplay: `${formatPyeong(totalParcelSqm, 1)}평 (${Math.round(totalParcelSqm).toLocaleString('ko-KR')}㎡)`,
          zoningSummary:
            shares.length >= 2
              ? shares.map((s) => `${s.zone.replace(/지역$/, '')} ${s.sharePct}%`).join(' / ')
              : str(params.zoningDistrict) || '복수 필지 확인',
        }
      : null;
  const parcelSumMismatchNote =
    rawParcels.length >= 2 && landSqm > 0 && splitSumSqm > 0 && Math.abs(splitSumSqm - landSqm) > 2
      ? `※ 필지 합산(${Math.round(splitSumSqm).toLocaleString('ko-KR')}㎡)과 전체 대지면적(${Math.round(landSqm).toLocaleString('ko-KR')}㎡) 차이 ${Math.round(Math.abs(splitSumSqm - landSqm))}㎡ — 합필·도로지분 확인 필요`
      : null;

  const bulkLabel = params.bulkSaleConfirmed ? '일괄 매각 조건 확인' : rawParcels.length >= 2 ? '일괄 매각·소유자 일치 여부 확인 필요' : null;
  const parcelHeaderNote = [rawParcels.length >= 2 ? `총 ${rawParcels.length}필지` : '', bulkLabel].filter(Boolean).join(' · ') || null;

  const domZone =
    shares.length > 0
      ? [...shares].sort((a, b) => (pos(b.areaSqm) ?? b.sharePct) - (pos(a.areaSqm) ?? a.sharePct))[0]?.zone
      : null;

  // 하단 우측: 명도 · 접면도로 · 인허가 리스크 체크리스트
  const occNote = str(params.existingOccupancyNote);
  const evictionOwner = str(params.evictionResponsibility) || '매매 특약 협의';
  const evictionText = params.handoverAgreementConfirmed
    ? '명도 합의 완료 (서면 특약·이행 일정 대조)'
    : occNote
      ? /명도/.test(evictionOwner)
        ? `${occNote} · ${evictionOwner.replace(/\s*\([^)]*\)/g, '')} (세부 합의서·일정 실사 확인)`
        : `${occNote} · 명도 주체(${evictionOwner}) 및 일정 확인`
      : (pos(params.existingTenantCount) ?? 0) > 0
        ? `임차 ${params.existingTenantCount}개 호실 · 갱신요구권·명도 조건(${evictionOwner}) 확인`
        : str(params.evictionResponsibility) || '기존 건물 점유·임차인 명도 책임 주체 확인 필요';

  const roadCond = str(params.roadConditionText);
  const roadW = pos(params.roadWidthMeters);
  const roadSetbackText =
    roadW != null
      ? roadW < 4
        ? `${roadCond ? `${roadCond} · ` : ''}접면 ${roadW}m (<4m) — 건축선 후퇴 면적 발생 여부 측량 확인`
        : `${roadCond || `접면 ${roadW}m`} — 건축선·가각전제 및 지구단위계획 건축한계선 확인`
      : roadCond
        ? `${roadCond} — 접면도로 폭원(4m 미만 건축선 후퇴 여부) 실사 확인`
        : '접면도로 폭원(4m 미만 건축선 후퇴 여부) 실사 확인';

  const rawOtherLaws = str(params.otherLawsText);
  const permitHit = /토지거래허가/.test(rawOtherLaws);
  const districtHit = /지구단위/.test(rawOtherLaws);
  const isGenericOtherLaws =
    !rawOtherLaws ||
    /미조회/.test(rawOtherLaws) ||
    /국토계획법\s*외\s*다른\s*법령상\s*지역·지구\s*지정사항은\s*실사\s*단계에서/.test(rawOtherLaws);
  const otherLawsNote = !isGenericOtherLaws
    ? `토지이용규제: ${rawOtherLaws.slice(0, 88)}`
    : null;

  const checklistRows = [
    { label: '임차 명도·갱신요구권', value: evictionText },
    { label: '접면도로·건축선 후퇴', value: roadSetbackText },
    {
      label: '토지거래허가·지구단위',
      value: permitHit
        ? '토지거래허가구역 포함 — 실수요·개발계획 허가 요건 검토'
        : districtHit
          ? '지구단위계획구역 해당 — 용도·높이·건폐·용적 완화/제한 확인'
          : '토지이음·지자체 지구단위계획 지정 여부 인허가 확인',
    },
    {
      label: '일조사선·석면·철거',
      value:
        shares.length >= 2 && domZone
          ? `일조 사선(건축법 제61조): 합필 시 대지 과반 용도지역(${domZone}) 기준 적용 여부(건축법 제54조) 및 석면·지장물 확인`
          : '북측 인접대지 일조권 사선(건축법 제61조) 및 기존 건물 석면·지장물 확인',
    },
  ];

  const mode: 'numeric' | 'verification' = hasPlannedScale ? 'numeric' : 'verification';

  const article84Summary = art84
    ? `건축규모 검토(최소 용도지역 ${art84.minZoneAreaSqm ?? art84.limitThresholdSqm}㎡ / 기준 ${art84.limitThresholdSqm}㎡): ${
        art84.rule === 'article84_weighted_under_limit'
          ? `${rawParcels.length >= 2 ? `${rawParcels.length}필지를 ` : ''}하나의 대지로 인정받는 경우 면적 가중평균 적용 검토${
              domZone
                ? ` (그 밖의 건축제한은 최대면적 용도지역(${domZone}) 기준 · 합필·관할 조례 확인 필요)`
                : ' (합필·대지 범위 및 관할 조례 확인 필요)'
            }`
          : art84.rule === 'article84_green_separate'
            ? '녹지지역 혼재로 각 구역별 건폐·용적률 분리 검토'
            : '최소 용도지역 부분 기준면적 초과로 각 용도지역별 건폐·용적률 분리 검토'
      }`
    : null;

  const legalNotice =
    mode === 'numeric' && !singleOrdinance && !(art84 && art84.weightedFarPct != null)
      ? '※ 사업성 검토용 가정치(관할 조례·인허가 조건 미확인)이며 접도·일조·지구단위계획·임차 명도 조건은 별도 검토 대상입니다.'
      : POSTURE_LEGAL_ONE_LINERS.development[mode];

  return {
    mode,
    kpis: [kpi1, kpi2, kpi3, kpi4],
    parcels,
    parcelHeaderNote,
    parcelTotalRow,
    parcelSumMismatchNote,
    article84Summary,
    otherLawsNote,
    checklistRows,
    legalNotice,
  };
}
