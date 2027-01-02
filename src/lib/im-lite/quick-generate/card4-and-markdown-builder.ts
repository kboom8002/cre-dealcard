/**
 * @file src/lib/im-lite/quick-generate/card4-and-markdown-builder.ts
 * @description Canonical Card4 synthesis, blind-guard companion sanitization, ssot_summary,
 * and PPTX Markdown section builders with CRE Lexicon polishing.
 */

import { m2ToPyeong, pyeongToM2 } from '@/domain/building/im-core/facts/area';
import { healCorruptedRegionLabel } from '@/domain/building/dealcard-publication/banding-engine';
import {
  applyBrokerExtrasToSections,
  parseBrokerExtras,
  type BrokerExtras,
} from '@/domain/building/mobile-im/broker-extras';
import { polishImCopyWithLexiconSync } from '@/domain/building/mobile-im/workspace-ai-enhancer';
import { cleanBlindPoints, suggestFallbackRegion } from '@/lib/deal-card/blind-guard';
import { Card4Schema, computeCard4Hash, type Card4Data } from '@/lib/deal-card/card4-schema';
import {
  isGenericAssetUse,
  isLandPriorityPosture,
  resolveCanonicalDealHeadline,
  resolveCanonicalDealSummary,
  sqmToRoundedPyeong,
} from '@/lib/deal-card/canonical-summary';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';
import { bandPublicSpecClauseForBlindCard } from '@/lib/deal-card/memo-pairing';
import { formatPriceRange, validateBlindPriceBand } from '@/lib/deal-card/price-band';
import { DEALCARD_PLACEHOLDER_REGION } from '@/lib/deal-card/publish-content-gate';
import type { WorkspaceItemRecord } from '@/lib/workspace/workspace-repository';
import type { Card4Posture } from './posture-normalizer';
import type { LiveDbCompItem } from './parcel-and-spatial-enricher';

export interface MappedFloorLeaseRow {
  floor: string;
  unit_label?: string;
  tenant_name?: string;
  tenant_type?: string;
  area_pyeong?: number | null;
  area_sqm?: number | null;
  deposit_manwon: number | null;
  rent_manwon: number | null;
  mgmt_fee_manwon?: number | null;
  lease_end?: string;
  lease_state?: string;
  status?: string;
  is_vacant?: boolean;
  rent_free_months?: number;
  note?: string;
  [key: string]: unknown;
}

/** Strict union-compatible rent-roll row covering both camelCase editor rows and snake_case DB/PPTX rows. */
export interface QuickGenerateRentRollRow {
  id?: string;
  floor?: string;
  unit?: string;
  unit_label?: string;
  use?: string;
  tenant?: string;
  tenantName?: string;
  tenant_name?: string;
  tenant_type?: string;
  area_m2?: number | string | null;
  area_sqm?: number | string | null;
  areaSqm?: number | string | null;
  exclusive_area_sqm?: number | string | null;
  exclusiveAreaSqm?: number | string | null;
  area_pyeong?: number | string | null;
  areaPyeong?: number | string | null;
  area_sqm_is_proxy?: boolean;
  areaSqmIsProxy?: boolean;
  depositManwon?: number | null;
  deposit_manwon?: number | null;
  deposit?: number | null;
  monthlyRentManwon?: number | null;
  monthly_rent_manwon?: number | null;
  rent_manwon?: number | null;
  monthlyRent?: number | null;
  rent?: number | null;
  mgmt_fee_manwon?: number;
  maintenanceManwon?: number;
  maintenance?: number;
  status?: string;
  lease_state?: string;
  lease_end?: string;
  leaseExpiry?: string;
  expiryDate?: string;
  expiry_date?: string;
  contract_end?: string;
  is_vacant?: boolean;
  rent_free_months?: number | null;
  rentFreeMonths?: number | null;
  contract_group?: string;
  contractGroup?: string;
  parentContractId?: string;
  parent_contract_id?: string;
  legal_basis?: unknown;
  legalBasis?: unknown;
  first_contract_date?: string;
  firstContractDate?: string;
  note?: string;
  remark?: string;
  notes?: string;
  [key: string]: unknown;
}

/** Strict photo metadata record used across quick-generate resolver, payload assembly, and persistence. */
export interface QuickGeneratePhotoRecord {
  url?: string;
  dataUrl?: string;
  caption?: string;
  category?: string;
  label?: string;
  [key: string]: unknown;
}

const DEFAULT_SAMPLE_HEADLINES = new Set([
  '역세권 도보 3분 코너 · 전 층 우량 임차인 만실 운영',
  '순투자금 대비 연 4.2% 안정 수익 · 공실 위험 낮음',
  '제3종일반주거지역 토지 가치 · 중장기 리모델링 여력',
]);

/**
 * 원장 기준 대지 평당가(만원/평) 단일 산식 SSOT (3/3 한국 CRE 합의 표준 §2.8 & 도메인 헌법 §3).
 * - `im-core/facts/land.ts` + `transaction.ts`와 100% 동일한 2자리 소수 평 환산 후 원화 단가 반올림을 사용하여
 *   표지(10,952만 원/평)와 본문·슬라이드(기존 10,953만 원/평) 간 1만 원 반올림 불일치를 원천 차단한다.
 */
export function computeCanonicalLandPricePerPyeongManwon(params: {
  askingPriceManwon: number;
  landAreaSqm: number;
  explicitLandPyeong?: number | null;
}): number {
  const { askingPriceManwon, landAreaSqm, explicitLandPyeong } = params;
  if (!Number.isFinite(askingPriceManwon) || askingPriceManwon <= 0) return 0;
  const canonicalLandPyeong =
    typeof explicitLandPyeong === 'number' && Number.isFinite(explicitLandPyeong) && explicitLandPyeong > 0
      ? Math.round(explicitLandPyeong * 100) / 100
      : landAreaSqm > 0
        ? Math.round(m2ToPyeong(landAreaSqm) * 100) / 100
        : 0;
  if (canonicalLandPyeong <= 0) return 0;
  const pricePerPyeongLandWon = Math.round((askingPriceManwon * 10000) / canonicalLandPyeong);
  return Math.round(pricePerPyeongLandWon / 10000);
}

function formatCompPriceKoConstitution(manwon: number): string {
  const v = Math.round(manwon);
  if (!Number.isFinite(v) || v <= 0) return '금액 미기재';
  if (v < 10_000) return `${v.toLocaleString('ko-KR')}만 원`;
  const eok = Math.floor(v / 10_000);
  const rem = v % 10_000;
  if (rem === 0) return `${eok.toLocaleString('ko-KR')}억 원`;
  return `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원`;
}

function formatDepositManwonKoShort(manwon: number): string {
  const v = Math.round(manwon);
  if (!Number.isFinite(v) || v <= 0) return '';
  const eok = Math.floor(v / 10000);
  const rest = v % 10000;
  if (eok > 0 && rest > 0) return `${eok}억 ${rest.toLocaleString('ko-KR')}만 원`;
  if (eok > 0) return `${eok}억 원`;
  return `${rest.toLocaleString('ko-KR')}만 원`;
}

export function resolveBrokerCopyAndDefaultPoints(params: {
  body: Record<string, any>;
  posture?: string;
  linkedMemoText?: string;
  brokerExtras: unknown;
  existingSsot?: Record<string, any>;
  safeRentRoll: ReadonlyArray<QuickGenerateRentRollRow>;
  derivedRegion: string;
  totalMonthlyRentManwon: number;
  effectiveMonthlyRentManwon: number;
  effectiveDepositManwon: number;
  effectiveLandSqm: number;
  effectiveGfaSqm?: number;
  effectiveFloorsAbove?: number;
  effectiveFloorsBelow?: number;
  parkingSpaces?: number;
  handoverNote?: unknown;
  priceNum: number;
}): {
  parsedExtras?: BrokerExtras;
  closingLine: string;
  defaultPoints: [string, string, string];
  memoStationName?: string;
  memoStationWalkMin?: number;
} {
  const {
    body,
    posture = 'core_income',
    linkedMemoText = '',
    brokerExtras,
    existingSsot,
    safeRentRoll,
    derivedRegion,
    totalMonthlyRentManwon,
    effectiveMonthlyRentManwon,
    effectiveDepositManwon,
    effectiveLandSqm,
    effectiveGfaSqm = 0,
    effectiveFloorsAbove = 0,
    effectiveFloorsBelow = 0,
    parkingSpaces = 0,
    handoverNote,
    priceNum,
  } = params;

  let parsedExtras: BrokerExtras | undefined;
  if (brokerExtras && typeof brokerExtras === 'object') {
    const parsed = parseBrokerExtras(brokerExtras);
    if (parsed.ok) {
      parsedExtras = parsed.value;
    }
  }

  const rawClosingLine = String(
    body.closingLine ||
      body.brokerExtras?.closingLine ||
      body.brokerExtras?.closing_line ||
      parsedExtras?.closing_line ||
      existingSsot?.closing_line ||
      '',
  ).trim();
  const earlyTenantPool = safeRentRoll.map((r: any) => ({
    tenant_name: String(r?.tenantName ?? r?.tenant_name ?? r?.use ?? ''),
    note: String(r?.note ?? ''),
  }));
  const closingLine = rawClosingLine
    ? polishImCopyWithLexiconSync(rawClosingLine, {
        tenantPoolSource: earlyTenantPool,
        isCompactHeadline: false,
      })
    : '';

  const canonicalLandPyeong =
    effectiveLandSqm > 0 ? Math.round(m2ToPyeong(effectiveLandSqm) * 100) / 100 : 0;
  const canonicalGfaPyeong =
    effectiveGfaSqm > 0 ? Math.round(m2ToPyeong(effectiveGfaSqm)) : 0;

  const contextText = [
    linkedMemoText,
    typeof body.memoText === 'string' ? body.memoText : '',
    typeof body.label === 'string' ? body.label : '',
    typeof handoverNote === 'string' ? handoverNote : '',
    typeof existingSsot?.handover_note === 'string' ? existingSsot.handover_note : '',
  ]
    .filter(Boolean)
    .join(' ');

  const stationWalkHit = contextText.match(/([가-힣0-9]{2,6}역)\s*(?:초?역세권\s*)?도보\s*(\d{1,2})\s*분/);
  const memoStationName =
    stationWalkHit && !/(?:지역|권역|구역|영역|광역|전역|내역)$/.test(stationWalkHit[1])
      ? stationWalkHit[1]
      : undefined;
  const memoStationWalkMin = stationWalkHit ? Number(stationWalkHit[2]) : undefined;
  const stationWalkPhrase =
    memoStationName && memoStationWalkMin
      ? `${memoStationName} 도보 ${memoStationWalkMin}분`
      : '';
  const hasCornerCue = /코너|각지/.test(contextText);
  const hasStationAreaCue = Boolean(stationWalkPhrase) || /역세권|초역세권|도보권/.test(contextText);

  const rawIncomingHighlights = Array.isArray(body.axiosHighlights)
    ? body.axiosHighlights
    : Array.isArray(body.axios_highlights)
      ? body.axios_highlights
      : [];
  const axiosHeadlinePoints = rawIncomingHighlights
    .map((h: any) =>
      typeof h === 'string'
        ? h.trim()
        : typeof h?.headline === 'string'
          ? h.headline.trim()
          : '',
    )
    .filter((s: string) => s.length > 0 && !DEFAULT_SAMPLE_HEADLINES.has(s));
  const customPoints =
    Array.isArray(body.investmentPoints) && body.investmentPoints.length > 0
      ? body.investmentPoints.filter(
          (p: unknown): p is string =>
            typeof p === 'string' && p.trim().length > 0 && !DEFAULT_SAMPLE_HEADLINES.has(p.trim()),
        )
      : axiosHeadlinePoints;

  const hasVacantFloor = safeRentRoll.some((r: any) => {
    const st = String(r?.status ?? r?.lease_state ?? r?.tenantName ?? r?.tenant_name ?? '').trim();
    return Boolean(r?.is_vacant || r?.isVacant) || /vacant|공실/i.test(st);
  });
  const jeonseRows = safeRentRoll.filter((r: any) => {
    const st = String(r?.status ?? r?.lease_state ?? r?.note ?? '').trim();
    return /jeonse|전세/i.test(st);
  });
  const rentFreeRows = safeRentRoll.filter((r: any) => {
    const note = String(r?.note ?? '').trim();
    const rfMonths = Number(r?.rentFreeMonthsPerYear ?? r?.rentFreeMonths ?? r?.rent_free_months ?? 0);
    return rfMonths > 0 || /렌트프리|무상|면제/i.test(note);
  });

  const normPosture = String(posture || '').trim().toLowerCase();
  const isDevPosture = normPosture === 'development';
  const isOwnerPosture =
    normPosture === 'owner_occupied' || normPosture === 'owner_occupier';

  let synthesizedPoints: [string, string, string];

  if (isDevPosture) {
    const devLandPerPy = computeCanonicalLandPricePerPyeongManwon({
      askingPriceManwon: priceNum,
      landAreaSqm: effectiveLandSqm,
    });
    const devPt1 = stationWalkPhrase && hasCornerCue
      ? `${stationWalkPhrase} 코너 신축부지 — 대지 두 면이 도로에 접해 보행 출입구와 차량 진입 방향을 유연하게 설계할 수 있습니다.`
      : hasStationAreaCue && hasCornerCue
        ? `${derivedRegion} 역세권 코너 신축부지 — 대지 두 면이 도로에 접해 건물 전면 가시성과 출입 동선 배치에 이점이 있습니다.`
        : hasCornerCue
          ? `${derivedRegion} 코너 신축부지 — 두 면이 도로에 닿아 전면 노출과 진출입 동선을 분리해 계획할 수 있습니다.`
          : hasStationAreaCue
            ? `${stationWalkPhrase || `${derivedRegion} 역세권`} 신축부지 — 역세권 유동 동선에 자리한 토지 중심 개발 부지입니다.`
            : `${derivedRegion} 신축부지 — 접면 도로 여건과 허용 건축 규모를 중심으로 신축 기획을 진행할 부지입니다.`;
    const devPt2 =
      effectiveLandSqm > 0
        ? `대지 ${effectiveLandSqm.toLocaleString('ko-KR')}㎡(약 ${Math.round(canonicalLandPyeong).toLocaleString('ko-KR')}평${devLandPerPy > 0 ? ` · 평당 ${devLandPerPy.toLocaleString('ko-KR')}만 원` : ''}) — 전면 도로 폭과 지구단위계획 기준을 대조해 허용 건축 규모를 산정하는 토지 매물입니다.`
        : `${derivedRegion} 토지 중심 매입 구조 — 용도지역과 접면 도로 조건을 기준으로 신축 규모를 산정하는 부지입니다.`;
    const devPt3 =
      effectiveGfaSqm > 0
        ? `기존 ${effectiveFloorsAbove > 0 ? `지상 ${effectiveFloorsAbove}층 ` : ''}건물(연면적 ${effectiveGfaSqm.toLocaleString('ko-KR')}㎡) — 기존 건물 철거 견적과 명도 일정을 확인한 뒤 신축 착공 일정을 세우는 구성입니다.`
        : `기존 건물 현황 및 명도 일정 확인 — 철거 범위와 인허가 일정을 함께 점검해 신축 계획을 수립합니다.`;
    synthesizedPoints = [devPt1, devPt2, devPt3];
  } else if (isOwnerPosture) {
    const handoverRaw = String(handoverNote || existingSsot?.handover_note || '').trim();
    const hasLeasedOrJeonseRow = safeRentRoll.some((r: any) => {
      const st = String(r?.status ?? r?.lease_state ?? '').trim().toLowerCase();
      if (st === 'vacant' || st === 'owner' || st === 'unconfirmed') return false;
      const dep = Number(r?.depositManwon ?? r?.deposit_manwon ?? r?.depositKrw ?? 0);
      const rent = Number(r?.monthlyRentManwon ?? r?.monthly_rent_manwon ?? r?.rentKrw ?? 0);
      return st === 'occupied' || st === 'jeonse' || dep > 0 || rent > 0;
    });
    const isHybridOwner =
      hasLeasedOrJeonseRow || /(?:승계|임대차|자가\s*사용|일부|부분|명도\s*협의)/.test(handoverRaw);
    const ownerPt1 =
      !isHybridOwner && /잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(`${handoverRaw} ${contextText}`)
        ? '잔금 시 전층 명도 조건 — 기존 임차인 퇴거 대기 없이 잔금일에 맞춰 사옥 입주 일정을 잡는 조건입니다.'
        : !isHybridOwner && /명도\s*완료/.test(`${handoverRaw} ${contextText}`)
          ? '전층 명도 완료 사옥 — 일정 조율 직후 단독 사옥 인테리어와 입주를 진행할 수 있습니다.'
          : handoverRaw
            ? `사옥 인도 조건(${handoverRaw}) — 기존 임대 승계 층과 명도·실사용 가능 층을 구분해 이전 일정을 계획하는 조건입니다.`
            : '사옥 입주 일정 협의 — 매도인 협의를 통해 명도 범위와 입주 일정을 조율할 수 있습니다.';
    const scaleParts: string[] = [];
    if (effectiveFloorsBelow > 0 && effectiveFloorsAbove > 0) {
      scaleParts.push(`지하 ${effectiveFloorsBelow}층~지상 ${effectiveFloorsAbove}층`);
    } else if (effectiveFloorsAbove > 0) {
      scaleParts.push(`지상 ${effectiveFloorsAbove}층`);
    }
    if (canonicalGfaPyeong > 0) {
      scaleParts.push(`연면적 ${canonicalGfaPyeong.toLocaleString('ko-KR')}평`);
    }
    const ownerPt2 = isHybridOwner
      ? scaleParts.length > 0
        ? `${scaleParts.join(' · ')} 임대·사옥 복합 규모 — 기존 임대차 승계 층의 수익과 실사용 가능 층의 사옥 활용을 함께 검토하는 구성입니다.`
        : `${derivedRegion} 임대·사옥 복합 구성 — 기존 임대차와 실사용 공간을 함께 운영하는 구성입니다.`
      : scaleParts.length > 0
        ? `${scaleParts.join(' · ')} 단독 사옥 규모 — 건물 전체를 한 회사가 단독으로 사용하며 업무·회의 공간을 독립적으로 배치하는 규모입니다.`
        : `${derivedRegion} 단독 사옥 공간 구성 — 법인 본사 실사용에 맞춰 층별 업무 공간을 독립적으로 구성합니다.`;
    const effectiveParking =
      parkingSpaces > 0
        ? parkingSpaces
        : (() => {
            const pm = contextText.match(/주차\s*(\d{1,3})\s*대/);
            return pm ? Number(pm[1]) : 0;
          })();
    const ownerPt3 =
      stationWalkPhrase && effectiveParking > 0
        ? `${stationWalkPhrase} · 주차 ${effectiveParking}대 — 역세권 도보 통근 여건과 차량 ${effectiveParking}대 주차 설비를 함께 갖춘 입지입니다.`
        : stationWalkPhrase
          ? `${stationWalkPhrase} 통근 입지 — 지하철 도보권에 위치해 임직원 출퇴근과 외부 고객 내방 동선이 편리합니다.`
          : effectiveParking > 0
            ? `차량 ${effectiveParking}대 주차 설비 확보 — ${derivedRegion} 소재 건물로 사옥 차량 ${effectiveParking}대를 수용할 주차 공간을 갖췄습니다.`
            : `${derivedRegion} 사옥 검토 건물 — 교통·접근성 및 현장 제원은 실사 시 확인합니다.`;
    synthesizedPoints = [ownerPt1, ownerPt2, ownerPt3];
  } else {
    // 임대수익형 (income / core_income)
    const distinctUses = Array.from(
      new Set(
        safeRentRoll
          .filter((r: any) => !Boolean(r?.is_vacant || r?.isVacant))
          .map((r: any) =>
            String(r?.businessType ?? r?.use ?? r?.tenant ?? r?.tenantName ?? r?.tenant_name ?? '').trim(),
          )
          .filter((s: string) => s.length > 0 && !/^(?:공실|미확인|-)$/.test(s)),
      ),
    );
    const usesLabel = distinctUses.slice(0, 4).join('·');

    const incPt1 =
      stationWalkPhrase && totalMonthlyRentManwon > 0
        ? `${stationWalkPhrase} · 계약 월세 ${totalMonthlyRentManwon.toLocaleString('ko-KR')}만 원 — 역세권 유동 동선에서 현행 임대차 계약을 그대로 이어받아 월세를 수취하는 수익형 빌딩입니다.`
        : totalMonthlyRentManwon > 0
          ? `계약 월세 합계 ${totalMonthlyRentManwon.toLocaleString('ko-KR')}만 원 — 현행 임대차 계약을 이어받아 인수 직후부터 임대 현금흐름이 발생하는 구조입니다.`
          : stationWalkPhrase
            ? `${stationWalkPhrase} 역세권 수익형 빌딩 — 상시 배후 유동 수요가 뒷받침되는 상업·업무 입지에 자리하고 있습니다.`
            : `${derivedRegion} 다층 수익형 빌딩 — 배후 상권 임차 수요를 바탕으로 층별 임대 운용이 이루어지는 매물입니다.`;

    let incPt2: string;
    if (rentFreeRows.length > 0) {
      const rfDetails = rentFreeRows.map((row: any) => {
        const floor = String(row?.floor ?? '').replace(/F$/i, '층').trim();
        const months = Number(
          row?.rentFreeMonthsPerYear ?? row?.rentFreeMonths ?? row?.rent_free_months ?? 1,
        );
        const safeMonths = Number.isFinite(months) && months > 0 ? months : 1;
        const rent = Number(row?.monthlyRentManwon ?? row?.rent_manwon ?? 0);
        const noteStr = `${String(row?.note ?? '')} ${String(row?.memo ?? '')}`;
        const explicitRec = String(row?.rentFreeRecurrence ?? row?.rent_free_recurrence ?? '').trim();
        const endM = noteStr.match(
          /((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지|(?:20)?\d{2}[-.]\d{1,2}[-.]\d{1,2}\s*(?:까지|종료)?)/,
        );
        const isOneTime =
          explicitRec === 'first_year' ||
          explicitRec === 'one_time' ||
          Boolean(endM) ||
          /최초|첫해|입주\s*첫해|일회성|1회성|1회/.test(noteStr);
        const isAnnual =
          !isOneTime &&
          (explicitRec === 'annual' ||
            /매년|(?:^|[\s(·,/])연\s*\d/.test(noteStr) ||
            Number(row?.rentFreeMonthsPerYear ?? 0) > 0 ||
            (!noteStr.trim() && !explicitRec));
        const endDateLabel = endM?.[1] ? endM[1].replace(/\s+/g, ' ').trim() : undefined;
        const ded = (Number.isFinite(rent) && rent > 0 ? rent : 0) * safeMonths;
        return {
          floor,
          months: safeMonths,
          isOneTime,
          isAnnual,
          endDateLabel,
          firstYearDeduction: ded,
          steadyStateDeduction: isOneTime && !isAnnual ? 0 : ded,
        };
      });
      const totalRfDeduction = rfDetails.reduce((sum, d) => sum + d.firstYearDeduction, 0);
      const steadyRfDeduction = rfDetails.reduce((sum, d) => sum + d.steadyStateDeduction, 0);
      const hasAnyOneTime = rfDetails.some((d) => d.isOneTime);
      const hasAnyAnnual = rfDetails.some((d) => d.isAnnual);
      const hasMixedRf = hasAnyOneTime && hasAnyAnnual;
      const rfTermsLabel = rfDetails
        .map((d) => {
          const flPrefix = d.floor ? `${d.floor} ` : '';
          if (d.isAnnual) return `${flPrefix}연 ${d.months}개월`;
          if (d.isOneTime) {
            return d.endDateLabel
              ? `${flPrefix}1회 ${d.months}개월(${d.endDateLabel})`
              : `${flPrefix}첫해 ${d.months}개월`;
          }
          return `${flPrefix}${d.months}개월`;
        })
        .join('·');
      const netInvManwon = Math.max(0, priceNum - effectiveDepositManwon);
      const netEqYield =
        netInvManwon > 0 && effectiveMonthlyRentManwon > 0
          ? ((effectiveMonthlyRentManwon * 12) / netInvManwon) * 100
          : 0;
      const rfAdjYield =
        netInvManwon > 0 && effectiveMonthlyRentManwon > 0 && totalRfDeduction > 0
          ? ((effectiveMonthlyRentManwon * 12 - totalRfDeduction) / netInvManwon) * 100
          : 0;
      const steadyStateYield =
        hasMixedRf && netInvManwon > 0 && effectiveMonthlyRentManwon > 0
          ? ((effectiveMonthlyRentManwon * 12 - steadyRfDeduction) / netInvManwon) * 100
          : 0;
      const dedLabel = hasAnyOneTime
        ? `첫해 ${totalRfDeduction.toLocaleString('ko-KR')}만 원 차감`
        : hasAnyAnnual
          ? `연 ${totalRfDeduction.toLocaleString('ko-KR')}만 원 차감`
          : `${totalRfDeduction.toLocaleString('ko-KR')}만 원 차감`;
      const yieldResultClause = hasAnyOneTime
        ? steadyStateYield > 0
          ? `첫해 렌트프리 반영 시 ${rfAdjYield.toFixed(2)}%, 2년차부터 ${steadyStateYield.toFixed(2)}%입니다.`
          : `첫해 렌트프리 반영 시 ${rfAdjYield.toFixed(2)}%입니다.`
        : `렌트프리 반영 시 ${rfAdjYield.toFixed(2)}%입니다.`;
      incPt2 =
        netEqYield > 0 && rfAdjYield > 0
          ? `실투자 수익률 ${netEqYield.toFixed(2)}% 현금흐름 — ${rfTermsLabel} 렌트프리(${dedLabel})를 반영하면 ${yieldResultClause}`
          : `${usesLabel || '현행 임차'} 운영 및 렌트프리 조건 — ${rfTermsLabel} 렌트프리 약정이 포함되어 있어 실수입 산정 시 함께 반영합니다.`;
    } else if (usesLabel) {
      incPt2 = hasVacantFloor
        ? `${usesLabel} 임차 운영 중 — 공실 호실에 신규 임차인을 유치하면 월 임대수입과 실투자 수익률을 추가로 높일 수 있습니다.`
        : `${usesLabel} 층별 업종 분산 — 서로 겹치지 않는 업종으로 층별 임차인이 구성되어 임대 공백 위험을 덜어줍니다.`;
    } else {
      incPt2 =
        effectiveDepositManwon > 0 && effectiveMonthlyRentManwon > 0
          ? `보증금 ${formatDepositManwonKoShort(effectiveDepositManwon)} · 월세 ${effectiveMonthlyRentManwon.toLocaleString('ko-KR')}만 원 — 확인된 층별 임대차 계약을 기준으로 안정적인 임대 수익을 이어받습니다.`
          : '층별 임대차 현금흐름 — 임대차 계약 현황표를 기준으로 호실별 보증금과 월세 구성을 확인할 수 있습니다.';
    }

    let incPt3: string;
    if (jeonseRows.length > 0) {
      const j0 = jeonseRows[0];
      const jFloor = String(j0?.floor ?? '').replace(/F$/i, '층');
      const jUse = String(j0?.tenant ?? j0?.businessType ?? j0?.use ?? '').trim();
      const jDep = Number(j0?.depositManwon ?? j0?.deposit_manwon ?? 0);
      const jDesc = [jFloor, jUse].filter(Boolean).join(' ');
      const jDepLabel = jDep > 0 ? ` ${formatDepositManwonKoShort(jDep)}` : '';
      incPt3 = `${jDesc || '일부 층'} 전세 만기 전환 여지 — 현재 전세보증금${jDepLabel}으로 운영 중이며, 만기 재계약 시 반환 보증금과 월세 전환 조건을 함께 협의할 수 있습니다.`;
    } else if (hasVacantFloor) {
      incPt3 = '공실 층 신규 임차 여력 — 공실 호실의 임대 전환을 통해 연간 임대수입과 실투자 수익률을 끌어올릴 여지가 있습니다.';
    } else if (canonicalGfaPyeong > 0 && effectiveFloorsAbove > 0) {
      incPt3 = `연면적 ${canonicalGfaPyeong.toLocaleString('ko-KR')}평 규모와 만기 관리 — ${effectiveFloorsBelow > 0 ? `지하 ${effectiveFloorsBelow}층~` : ''}지상 ${effectiveFloorsAbove}층 각 호실의 만기 시점에 맞춰 임대 조건을 단계적으로 조정할 수 있습니다.`;
    } else {
      incPt3 = '호실별 만기 및 갱신 일정 — 층별 임대차 계약 만기 분포에 맞춰 재계약 조건을 차분히 조율할 수 있습니다.';
    }
    synthesizedPoints = [incPt1, incPt2, incPt3];
  }

  const rawDefaultPoints: [string, string, string] = [
    stripLotNumbersSafe(customPoints[0] || parsedExtras?.investment_points?.[0] || synthesizedPoints[0]).trim(),
    stripLotNumbersSafe(customPoints[1] || parsedExtras?.investment_points?.[1] || synthesizedPoints[1]).trim(),
    stripLotNumbersSafe(customPoints[2] || parsedExtras?.investment_points?.[2] || synthesizedPoints[2]).trim(),
  ];

  const polishCompositePoint = (rawPt: string): string => {
    const parts = rawPt.split(/\s+—\s+/);
    if (parts.length > 1) {
      const h =
        polishImCopyWithLexiconSync(parts[0]!, {
          tenantPoolSource: earlyTenantPool,
          isCompactHeadline: true,
        }) || parts[0]!;
      const b =
        polishImCopyWithLexiconSync(parts.slice(1).join(', '), {
          tenantPoolSource: earlyTenantPool,
          isCompactHeadline: false,
        }) || parts.slice(1).join(', ');
      return `${h} — ${b}`;
    }
    return (
      polishImCopyWithLexiconSync(rawPt, {
        tenantPoolSource: earlyTenantPool,
        isCompactHeadline: false,
      }) || rawPt
    );
  };

  const defaultPoints: [string, string, string] = [
    polishCompositePoint(rawDefaultPoints[0]),
    polishCompositePoint(rawDefaultPoints[1]),
    polishCompositePoint(rawDefaultPoints[2]),
  ];

  return {
    parsedExtras,
    closingLine,
    defaultPoints,
    ...(memoStationName ? { memoStationName } : {}),
    ...(memoStationWalkMin ? { memoStationWalkMin } : {}),
  };
}

export function formatExactEokDisplay(priceNum: number): {
  exactEokNum: number;
  exactEokDisplay: string;
} {
  const exactEokNum = Math.round((priceNum / 10000) * 100) / 100;
  const exactEokWhole = Math.floor(priceNum / 10000);
  const exactRemManwon = Math.round(priceNum % 10000);
  const exactEokDisplay =
    priceNum > 0
      ? exactRemManwon > 0 && exactEokWhole > 0
        ? `${exactEokWhole.toLocaleString()}억 ${exactRemManwon.toLocaleString()}만 원`
        : exactEokWhole > 0
          ? `${exactEokWhole.toLocaleString()}억 원`
          : `${priceNum.toLocaleString()}만 원`
      : '가격 협의';
  return { exactEokNum, exactEokDisplay };
}

export function buildInitialCard4AndSizeSignal(params: {
  body: Record<string, any>;
  posture: string;
  card4Posture: Card4Posture;
  derivedRegion: string;
  priceNum: number;
  defaultPoints: [string, string, string];
  grossYieldPct: number;
  totalGrossAreaPyeong: number;
  landAreaPyeong: number;
  effectiveGfaSqm: number;
  effectiveLandSqm: number;
  knownMatch?: Record<string, any>;
  existingSsot?: Record<string, any>;
  preResolvedDealCardWs: WorkspaceItemRecord | null;
}): {
  card4: Card4Data;
  canonicalUse: string;
  resolvedSizeSignal: string;
  rawMainPurposeInput: string;
  newSpecificMainPurpose: string;
} {
  const {
    body,
    posture,
    card4Posture,
    derivedRegion,
    priceNum,
    defaultPoints,
    grossYieldPct,
    totalGrossAreaPyeong,
    landAreaPyeong,
    effectiveGfaSqm,
    effectiveLandSqm,
    knownMatch,
    existingSsot,
    preResolvedDealCardWs,
  } = params;

  const priceBand = formatPriceRange(priceNum * 10000);
  const hasExplicitThirdPoint = Boolean(
    (Array.isArray(body.axiosHighlights) &&
      typeof body.axiosHighlights[2]?.headline === 'string' &&
      body.axiosHighlights[2].headline.trim().length > 0 &&
      !DEFAULT_SAMPLE_HEADLINES.has(body.axiosHighlights[2].headline.trim())) ||
      (Array.isArray(body.axios_highlights) &&
        typeof body.axios_highlights[2]?.headline === 'string' &&
        body.axios_highlights[2].headline.trim().length > 0 &&
        !DEFAULT_SAMPLE_HEADLINES.has(body.axios_highlights[2].headline.trim())) ||
      (Array.isArray(body.investmentPoints) &&
        typeof body.investmentPoints[2] === 'string' &&
        body.investmentPoints[2].trim().length > 0 &&
        !DEFAULT_SAMPLE_HEADLINES.has(body.investmentPoints[2].trim())),
  );
  const points: [string, string, string] = [
    repairDealCardLine(defaultPoints[0]) || defaultPoints[0].slice(0, 18),
    repairDealCardLine(defaultPoints[1]) || defaultPoints[1].slice(0, 18),
    repairDealCardLine(
      hasExplicitThirdPoint
        ? defaultPoints[2]
        : grossYieldPct > 0
          ? `실투자 수익률 ${grossYieldPct.toFixed(2)}%`
          : defaultPoints[2],
    ) || defaultPoints[2].slice(0, 18),
  ];

  const rawMainPurposeInput =
    (typeof body.mainPurpose === 'string' && body.mainPurpose.trim()) ||
    (typeof knownMatch?.mainPurpose === 'string' && knownMatch.mainPurpose.trim()) ||
    (typeof existingSsot?.main_usage === 'string' && existingSsot.main_usage.trim()) ||
    '';
  const existingCompanionCard4 = (
    preResolvedDealCardWs?.draftPayload as { card4?: Partial<Card4Data> } | undefined
  )?.card4;
  const newSpecificMainPurpose =
    rawMainPurposeInput && !isGenericAssetUse(rawMainPurposeInput) ? rawMainPurposeInput : '';

  const canonicalSummary = resolveCanonicalDealSummary({
    posture,
    region: derivedRegion.slice(0, 14),
    mainPurpose: rawMainPurposeInput || undefined,
    assetType: typeof existingSsot?.asset_type === 'string' ? existingSsot.asset_type : undefined,
    gfaSqm: effectiveGfaSqm,
    landSqm: effectiveLandSqm,
    gfaPyeong: totalGrossAreaPyeong,
    landPyeong: landAreaPyeong,
    brokerHeadline:
      typeof body.headline === 'string' && body.headline.trim() ? body.headline.trim() : undefined,
    existingHeadline:
      typeof existingCompanionCard4?.headline === 'string' &&
      existingCompanionCard4.headline.trim()
        ? existingCompanionCard4.headline.trim()
        : undefined,
  });

  const roundedGfaPyeong =
    canonicalSummary.gfaPyeong ??
    sqmToRoundedPyeong(effectiveGfaSqm) ??
    Math.round(Number(totalGrossAreaPyeong || 0));
  const roundedLandPyeong =
    canonicalSummary.landPyeong ??
    sqmToRoundedPyeong(effectiveLandSqm) ??
    Math.round(Number(landAreaPyeong || 0));
  const useLandPrioritySizeSignal =
    (isLandPriorityPosture(posture) && effectiveLandSqm > 0) ||
    (effectiveGfaSqm <= 0 && effectiveLandSqm > 0);
  const resolvedSizeSignal = useLandPrioritySizeSignal
    ? `토지 ${effectiveLandSqm.toLocaleString()}㎡ (${roundedLandPyeong.toLocaleString('ko-KR')}평)`
    : `연면적 ${effectiveGfaSqm.toLocaleString()}㎡ (${roundedGfaPyeong.toLocaleString('ko-KR')}평)`;

  const isOwnerPostureForCard4 =
    posture === 'owner_occupied' || posture === 'owner_occupier' || String(card4Posture) === 'owner_occupied';
  const rawCanonicalFallback = isOwnerPostureForCard4 ? '사옥형 빌딩' : '근린생활시설';
  const canonicalUse =
    isOwnerPostureForCard4 &&
    (!rawMainPurposeInput || isGenericAssetUse(rawMainPurposeInput)) &&
    (!canonicalSummary.use || isGenericAssetUse(canonicalSummary.use))
      ? '사옥형 빌딩'
      : canonicalSummary.use || rawCanonicalFallback;
  const card4Area =
    canonicalSummary.areaLabel ||
    (useLandPrioritySizeSignal && roundedLandPyeong > 0
      ? `토지 ${roundedLandPyeong}평`
      : roundedGfaPyeong > 0
        ? `연면적 ${roundedGfaPyeong}평`
        : roundedLandPyeong > 0
          ? `토지 ${roundedLandPyeong}평`
          : undefined);
  const card4HeadlineCandidate =
    (typeof body.headline === 'string' && body.headline.trim()) ||
    canonicalSummary.headline ||
    resolveCanonicalDealHeadline({
      region: derivedRegion.slice(0, 14),
      assetType: canonicalUse,
    });

  const card4Draft = {
    posture: card4Posture,
    region: derivedRegion.slice(0, 14),
    use: canonicalUse,
    ...(card4HeadlineCandidate ? { headline: card4HeadlineCandidate } : {}),
    ...(card4Area ? { area: card4Area } : {}),
    ...(roundedGfaPyeong > 0 ? { gfaPyung: roundedGfaPyeong } : {}),
    ...(roundedLandPyeong > 0 ? { landAreaPyung: roundedLandPyeong } : {}),
    priceBand,
    points,
    provenance: {
      points: ['public', 'broker', 'ai'] as const,
    },
    card4_version: 1,
  };

  const card4_hash = computeCard4Hash(card4Draft);
  const card4: Card4Data = Card4Schema.parse({
    ...card4Draft,
    card4_hash,
  });

  return {
    card4,
    canonicalUse,
    resolvedSizeSignal,
    rawMainPurposeInput,
    newSpecificMainPurpose,
  };
}

export function buildSsotSummaryAndPptxSections(params: {
  body: Record<string, any>;
  cleanAddress: string;
  resolvedRoadAddress: string;
  resolvedJibunAddress: string;
  resolvedPnu: string;
  resolvedAllPnus: string[];
  resolvedCoords?: { lat: number; lng: number };
  resolvedTitle: string;
  canonicalUse: string;
  derivedRegion: string;
  priceNum: number;
  exactEokDisplay: string;
  effectiveMonthlyRentManwon: number;
  effectiveDepositManwon: number;
  totalMaintManwon: number;
  effectiveLandSqm: number;
  effectiveGfaSqm: number;
  resolvedSizeSignal: string;
  effectiveZoning: string;
  resolvedLandCategory: string;
  effectiveCompletionDate: string;
  effectiveFloorsAbove: number;
  effectiveFloorsBelow: number;
  rawBcrPct: number;
  bcrPct: number;
  rawFarPct: number;
  farPct: number;
  bcrMaxPct?: number;
  farMaxPct?: number;
  bcrFarIsStatutoryLimit?: boolean;
  parkingSpaces: number;
  elevators: number;
  rawMainPurposeInput: string;
  effectiveOfficialLandPriceWonSqm: number;
  resolvedParcels: any;
  vacancyPct: number;
  capRatePct: number;
  grossYieldPct: number;
  handoverNote: unknown;
  closingLine: string;
  legacyPosture: string;
  existingSsot?: Record<string, any>;
  existingEnrichment?: Record<string, any>;
  facts: any;
  mappedFloorLeases: MappedFloorLeaseRow[];
  defaultPoints: [string, string, string];
  liveLocationPoi: Record<string, any> | null;
  memoStationName?: string;
  memoStationWalkMin?: number | null;
  defaultComps: Array<{
    distance: string;
    dealDate: string;
    buildingUse: string;
    pricePerPyeongLandWon: number;
    comparisonDiffPct: number;
  }>;
  liveDbComps: LiveDbCompItem[];
  parsedExtras?: BrokerExtras;
}): {
  ssotSummary: Record<string, any>;
  pptxSections: Array<{ section_type: string; title: string; markdown: string }>;
  normalizedAxiosHighlights?: Array<{ headline: string; brief: string; tone: string }>;
} {
  const {
    body,
    cleanAddress,
    resolvedRoadAddress,
    resolvedJibunAddress,
    resolvedPnu,
    resolvedAllPnus,
    resolvedCoords,
    resolvedTitle,
    canonicalUse,
    derivedRegion,
    priceNum,
    exactEokDisplay,
    effectiveMonthlyRentManwon,
    effectiveDepositManwon,
    totalMaintManwon,
    effectiveLandSqm,
    effectiveGfaSqm,
    resolvedSizeSignal,
    effectiveZoning,
    resolvedLandCategory,
    effectiveCompletionDate,
    effectiveFloorsAbove,
    effectiveFloorsBelow,
    rawBcrPct,
    bcrPct,
    rawFarPct,
    farPct,
    bcrMaxPct,
    farMaxPct,
    bcrFarIsStatutoryLimit,
    parkingSpaces,
    elevators,
    rawMainPurposeInput,
    effectiveOfficialLandPriceWonSqm,
    resolvedParcels,
    vacancyPct,
    capRatePct,
    grossYieldPct,
    handoverNote,
    closingLine,
    legacyPosture,
    existingSsot,
    existingEnrichment,
    facts,
    mappedFloorLeases,
    defaultPoints,
    liveLocationPoi,
    memoStationName,
    memoStationWalkMin,
    defaultComps,
    liveDbComps,
    parsedExtras,
  } = params;

  const rawExplicitProperName = String(
    body.properBuildingName ||
      body.proper_building_name ||
      body.internalBuildingName ||
      existingSsot?.proper_building_name ||
      '',
  ).trim();
  const isTitleAutoProposal =
    /(?:제안서|투자설명서|매각\s*제안서|요약서|브리핑|\bIM)$/i.test(resolvedTitle);
  const ssotBuildingName = rawExplicitProperName || (isTitleAutoProposal ? '' : resolvedTitle);

  const ssotSummary = {
    address: cleanAddress,
    raw_address: cleanAddress,
    road_address: resolvedRoadAddress,
    jibun_address: resolvedJibunAddress,
    pnu: resolvedPnu,
    ...(resolvedAllPnus.length > 0
      ? { pnus: resolvedAllPnus, parcel_count: resolvedAllPnus.length }
      : {}),
    coordinates: resolvedCoords,
    building_name: ssotBuildingName,
    ...(rawExplicitProperName ? { proper_building_name: rawExplicitProperName } : {}),
    asset_type: canonicalUse,
    area_signal: derivedRegion,
    asking_price_manwon: priceNum,
    monthly_rent_total_manwon: effectiveMonthlyRentManwon,
    monthly_rent_total_krw: effectiveMonthlyRentManwon * 10000,
    total_deposit_manwon: effectiveDepositManwon,
    total_deposit_krw: effectiveDepositManwon * 10000,
    maintenance_fee_monthly_krw: totalMaintManwon * 10000,
    land_area_sqm: effectiveLandSqm,
    land_area_m2: effectiveLandSqm,
    total_gross_area_sqm: effectiveGfaSqm,
    total_gross_area_m2: effectiveGfaSqm,
    size_signal: resolvedSizeSignal,
    zoning: effectiveZoning,
    land_category: resolvedLandCategory,
    jimok: resolvedLandCategory,
    completion_date: effectiveCompletionDate,
    ...(effectiveCompletionDate ? { use_apr_day: effectiveCompletionDate } : {}),
    floors_above: effectiveFloorsAbove,
    floors_below: effectiveFloorsBelow,
    bcr_pct: bcrPct,
    far_pct: farPct,
    ...(bcrMaxPct && bcrMaxPct > 0 ? { bcr_max_pct: bcrMaxPct } : {}),
    ...(farMaxPct && farMaxPct > 0 ? { far_max_pct: farMaxPct } : {}),
    ...(bcrFarIsStatutoryLimit ? { bcr_far_is_statutory_limit: true } : {}),
    parking_total: parkingSpaces,
    parking_count: parkingSpaces,
    elevator_count: elevators,
    main_usage:
      rawMainPurposeInput ||
      (canonicalUse === '신축부지' || legacyPosture === 'development'
        ? effectiveGfaSqm > 0
          ? '기존 건물 (신축 검토 대상)'
          : ''
        : legacyPosture === 'owner_occupier' || legacyPosture === 'owner_occupied' || /사옥/.test(canonicalUse)
          ? '업무시설'
          : canonicalUse) ||
      '근린생활시설',
    ...(memoStationName
      ? {
          station_name: memoStationName,
          ...(memoStationWalkMin
            ? {
                station_walk_min: memoStationWalkMin,
                station_walk_note: `${memoStationName} 도보 ${memoStationWalkMin}분`,
              }
            : {}),
        }
      : {}),
    structure:
      (typeof body.structure === 'string' && body.structure.trim()) ||
      existingSsot?.structure ||
      '',
    official_land_price_per_sqm: effectiveOfficialLandPriceWonSqm,
    ...(resolvedParcels ? { parcels: resolvedParcels } : {}),
    vacancy_pct: vacancyPct,
    vacancy_signal: (() => {
      const confirmedLeaseRowCount = mappedFloorLeases.filter((fl: any) => {
        const st = String(fl?.status ?? '').trim().toLowerCase();
        const ls = String(fl?.lease_state ?? '').trim();
        if (st === 'unconfirmed' || ls === '미확인') return false;
        return st === 'occupied' || st === 'jeonse' || st === 'owner' || st === 'vacant' || /^(?:임대중|전세|자가|공실)/.test(ls);
      }).length;
      if (mappedFloorLeases.length === 0 || confirmedLeaseRowCount === 0) {
        const isOwnerLocal =
          legacyPosture === 'owner_occupier' || legacyPosture === 'owner_occupied';
        if (isOwnerLocal && /명도/.test(String(handoverNote || ''))) {
          return '전층 명도 예정 · 임대차 미확인';
        }
        return '임대 현황 확인 필요';
      }
      return vacancyPct === 0 ? '만실' : `공실률 ${vacancyPct}%`;
    })(),
    cap_rate_pct: capRatePct,
    gross_yield_pct: grossYieldPct,
    handover_note: handoverNote || undefined,
    ...(closingLine ? { closing_line: closingLine } : {}),
    investment_posture: legacyPosture,
    building_register_source:
      rawBcrPct > 0 || rawFarPct > 0
        ? 'api'
        : existingSsot?.building_register_source || 'manual',
  };

  const posturePointLabels: [string, string, string] =
    legacyPosture === 'development'
      ? ['필지·접도 여건', '대지 기준 규모', '기존 건물 현황']
      : legacyPosture === 'owner_occupier' || legacyPosture === 'owner_occupied'
        ? ['명도·인도 조건', '단독 사용 규모', '통근 및 주차']
        : ['입지·월세 승계', '임차 구성·조건', '수익 검토 포인트'];
  const rentTableLines = [
    '| 층 | 호수 | 임차인/업종 | 전용면적(평) | 보증금(만원) | 월임대료(만원) | 만기 | 비고 |',
    '|---|---|---|---|---|---|---|---|',
    ...mappedFloorLeases.map(
      (fl) =>
        `| ${fl.floor} | ${fl.unit_label ?? '-'} | ${fl.tenant_name ?? '-'} | ${fl.area_pyeong ?? '-'}평 | ${fl.deposit_manwon == null || !Number.isFinite(Number(fl.deposit_manwon)) ? '미확인' : Number(fl.deposit_manwon).toLocaleString()} | ${fl.rent_manwon == null || !Number.isFinite(Number(fl.rent_manwon)) ? '미확인' : Number(fl.rent_manwon).toLocaleString()} | ${fl.lease_end ?? '-'} | ${fl.lease_state ?? '-'} |`,
    ),
  ].join('\n');

  const fmtCleanPyeong = (rawPy: unknown): string => {
    const py = Number(rawPy);
    if (!Number.isFinite(py) || py <= 0) return '0';
    if (Math.abs(py - Math.round(py)) <= 0.05) {
      return Math.round(py).toLocaleString('ko-KR');
    }
    return py.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  };
  const cleanLandPyDisplay = fmtCleanPyeong(facts.land.landAreaPyeong);
  const cleanGfaPyDisplay = fmtCleanPyeong(facts.building.totalGrossAreaPyeong);
  const buildingScaleOverviewDisplay =
    effectiveFloorsAbove <= 0 && effectiveFloorsBelow <= 0
      ? '확인 중'
      : effectiveFloorsBelow > 0
        ? `지하 ${effectiveFloorsBelow}층 / 지상 ${effectiveFloorsAbove}층`
        : `지상 ${effectiveFloorsAbove}층`;
  const buildingScaleCompsDisplay =
    effectiveFloorsAbove <= 0 && effectiveFloorsBelow <= 0
      ? '확인 중'
      : effectiveFloorsBelow > 0
        ? `지상 ${effectiveFloorsAbove}층 / 지하 ${effectiveFloorsBelow}층`
        : `지상 ${effectiveFloorsAbove}층`;

  const pptxSections: Array<{ section_type: string; title: string; markdown: string }> = [
    {
      section_type: 'property_overview',
      title: '물건 개요',
      markdown: [
        `| 항목 | 내용 |`,
        `|---|---|`,
        `| 소재지 | ${cleanAddress} |`,
        `| 대지면적 | ${effectiveLandSqm > 0 ? `${effectiveLandSqm.toLocaleString()}㎡ (${cleanLandPyDisplay}평)` : '확인 중'} |`,
        `| 연면적 | ${effectiveGfaSqm > 0 ? `${effectiveGfaSqm.toLocaleString()}㎡ (${cleanGfaPyDisplay}평)` : '확인 중'} |`,
        `| 용도지역 | ${effectiveZoning} |`,
        `| 건축규모 | ${buildingScaleOverviewDisplay} |`,
        ...(bcrPct > 0 || farPct > 0
          ? [
              bcrFarIsStatutoryLimit
                ? `| 법정 건폐율 / 용적률 (상한) | ${bcrPct > 0 ? `${bcrPct}% 이하` : '-'} / ${farPct > 0 ? `${farPct}% 이하` : '-'} |`
                : `| 건폐율 / 용적률 | ${bcrPct > 0 ? `${bcrPct}%` : '-'} / ${farPct > 0 ? `${farPct}%` : '-'} |`,
            ]
          : []),
        `| 사용승인일 | ${effectiveCompletionDate} |`,
        ...(parkingSpaces > 0 || elevators > 0
          ? (() => {
              const pType = String(
                body.parkingType ||
                  (existingEnrichment?.buildingRegister as any)?.parkingType ||
                  '',
              ).trim();
              const parkingLabel =
                pType === '자주식' || pType === 'self'
                  ? `자주식 ${parkingSpaces}대`
                  : `총 ${parkingSpaces}대`;
              if (parkingSpaces > 0 && elevators > 0) {
                return [`| 주차 / 승강기 | ${parkingLabel} / 승용 ${elevators}대 |`];
              }
              if (parkingSpaces > 0) {
                return [`| 주차 | ${parkingLabel} |`];
              }
              return [`| 승강기 | 승용 ${elevators}대 |`];
            })()
          : []),
        ``,
        `- **${posturePointLabels[0]}**: ${defaultPoints[0]}`,
        `- **${posturePointLabels[1]}**: ${defaultPoints[1]}`,
        `- **${posturePointLabels[2]}**: ${defaultPoints[2]}`,
      ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'location_access',
      title: '입지 및 교통 여건',
      markdown: (() => {
        const isOwnerSec = /owner|사옥/i.test(String(legacyPosture || canonicalUse || ''));
        const isDevSec = /development|신축/i.test(String(legacyPosture || canonicalUse || ''));
        const hasSameStationMemo =
          Boolean(memoStationName && memoStationWalkMin) &&
          (!liveLocationPoi?.nearestStation?.name ||
            String(liveLocationPoi.nearestStation.name).includes(String(memoStationName).replace(/역$/, '')));
        const memoWalkMaxDistM =
          memoStationWalkMin && Number(memoStationWalkMin) > 0
            ? Number(memoStationWalkMin) * 80
            : 0;
        const rawPoiDistM = Number(liveLocationPoi?.nearestStation?.distanceM ?? 0);
        const showConsistentStraightDist =
          hasSameStationMemo &&
          rawPoiDistM > 0 &&
          (memoWalkMaxDistM <= 0 || rawPoiDistM <= memoWalkMaxDistM);
        const transitLine =
          memoStationName && memoStationWalkMin
            ? `- **대중교통 접근성**: ${memoStationName} 도보 ${memoStationWalkMin}분${
                showConsistentStraightDist
                  ? ` (직선 약 ${rawPoiDistM.toLocaleString()}m)`
                  : ''
              } 역세권 입지입니다.`
            : liveLocationPoi?.nearestStation?.name
              ? `- **대중교통 접근성**: ${liveLocationPoi.nearestStation.name}${
                  liveLocationPoi.nearestStation.distanceM != null
                    ? ` 약 ${Number(liveLocationPoi.nearestStation.distanceM).toLocaleString()}m`
                    : ''
                }${
                  liveLocationPoi.nearestStation.walkMinutes
                    ? ` (도보 약 ${liveLocationPoi.nearestStation.walkMinutes}분)`
                    : ''
                } 역세권 입지입니다.`
              : typeof (body as any)?.transportNote === 'string' && String((body as any).transportNote).trim()
                ? `- **대중교통 접근성**: ${String((body as any).transportNote).trim()}`
                : `- **대중교통 접근성**: 대중교통 확인 전 · 현장 실사 시 확인`;
        const cleanRoadSuffix =
          resolvedRoadAddress && resolvedRoadAddress !== cleanAddress && !cleanAddress.includes(resolvedRoadAddress)
            ? ` (${resolvedRoadAddress})`
            : '';
        void isOwnerSec;
        void isDevSec;
        const hinterlandLine = (() => {
          const restCnt = Number(liveLocationPoi?.poiCounts?.restaurant || 0);
          const cafeCnt = Number(liveLocationPoi?.poiCounts?.cafe || 0);
          const convCnt = Number(liveLocationPoi?.poiCounts?.convenience || 0);
          const totalCommercial = restCnt + cafeCnt + convCnt;
          if (totalCommercial > 0) {
            const parts: string[] = [];
            if (restCnt > 0) parts.push(`음식점 ${restCnt.toLocaleString('ko-KR')}곳`);
            if (cafeCnt > 0) parts.push(`카페 ${cafeCnt.toLocaleString('ko-KR')}곳`);
            if (convCnt > 0) parts.push(`편의점 ${convCnt.toLocaleString('ko-KR')}곳`);
            const busCnt = Number(liveLocationPoi?.poiCounts?.busStop || 0);
            const busSuffix = busCnt > 0 ? `, 버스정류장 ${busCnt.toLocaleString('ko-KR')}개소` : '';
            return `- **주변 환경**: 반경 500m 내 ${parts.join('·')} 등 총 ${totalCommercial.toLocaleString('ko-KR')}곳${busSuffix ? `${busSuffix}가` : '이'} 분포해 있습니다.`;
          }
          return `- **주변 환경**: 주변 상권·배후 현황 확인 전 · 현장 실사 시 확인`;
        })();
        return [
          transitLine,
          liveLocationPoi?.roadCondition
            ? `- **도로 및 가시성**: ${String(liveLocationPoi.roadCondition).trim()}`
            : '',
          hinterlandLine,
        ]
          .filter(Boolean)
          .join('\n');
      })(),
    },
    {
      section_type: 'site_analysis',
      title: '토지 및 공적 규제 현황',
      markdown: [
        `| 항목 | 내용 |`,
        `|---|---|`,
        `| 지번주소 | ${resolvedJibunAddress} |`,
        `| 지목 / 대지면적 | ${resolvedLandCategory} / ${effectiveLandSqm > 0 ? `${effectiveLandSqm.toLocaleString()}㎡ (${cleanLandPyDisplay}평)` : '확인 중'} |`,
        `| 용도지역 | ${effectiveZoning} |`,
        `| 개별공시지가 | ${effectiveOfficialLandPriceWonSqm > 0 ? `㎡당 ${effectiveOfficialLandPriceWonSqm.toLocaleString()}원` : '국토교통부 개별공시지가 고시 기준'} |`,
      ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'lease_status',
      title: '층별 임대차 현황',
      markdown: [
        `- **보증금 합계**: ${effectiveDepositManwon.toLocaleString()}만원`,
        `- **월 임대료 합계**: ${effectiveMonthlyRentManwon.toLocaleString()}만원 (연간 ${(effectiveMonthlyRentManwon * 12).toLocaleString()}만원)`,
        `- **임대 현황**: 총 ${mappedFloorLeases.length}개 호실 (${ssotSummary.vacancy_signal})`,
        ``,
        rentTableLines,
      ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'income_analysis',
      title: '매매가 및 수익률 분석',
      markdown: [
        `| 항목 | 금액 / 지표 | 비고 |`,
        `|---|---|---|`,
        `| 매매 희망가 | ${exactEokDisplay} (${priceNum.toLocaleString()}만원) | 확정 매각 희망가 |`,
        `| 총 보증금 | ${effectiveDepositManwon.toLocaleString()}만원 | 인수 보증금 합계 |`,
        `| 실투자금 (보증금 차감) | ${Math.max(0, priceNum - effectiveDepositManwon).toLocaleString()}만원 | 레버리지 전 기준 |`,
        `| 월 임대수익 / 연 임대수익 | 월 ${effectiveMonthlyRentManwon.toLocaleString()}만원 / 연 ${(effectiveMonthlyRentManwon * 12).toLocaleString()}만원 | 관리비 별도 |`,
        `| 실투자 수익률 / 총수익률 | ${
          (legacyPosture === 'owner_occupier' || legacyPosture === 'owner_occupied') &&
          effectiveMonthlyRentManwon === 0
            ? '산출 대기 (전층 명도 사옥) | 임대수익 미발생 · 실사용 사옥'
            : `${grossYieldPct.toFixed(2)}% / ${(facts.valuation.grossYieldOnPricePct ?? (priceNum > 0 ? ((effectiveMonthlyRentManwon * 12) / priceNum) * 100 : 0)).toFixed(2)}% | 보증금 차감 실투자금 기준 · 매매 희망가 기준`
        } |`,
        `| 대지 평당가 / 연면적 평당가 | 평당 ${Math.round(facts.transaction.pricePerPyeongLandWon / 10000).toLocaleString()}만원 / 평당 ${Math.round(facts.transaction.pricePerPyeongGfaWon / 10000).toLocaleString()}만원 | 대지 ${cleanLandPyDisplay}평 기준 |`,
      ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'comparable_analysis',
      title: '인근 실거래 및 시세 비교',
      markdown:
        defaultComps.length > 0
          ? [
              `| 구분 | 위치 | 거래시기 | 용도 | 토지평당가 |`,
              `|---|---|---|---|---|`,
              ...defaultComps.map(
                (c) =>
                  `| 실거래 사례 | ${c.distance} | ${c.dealDate} | ${c.buildingUse} | ${Math.round(c.pricePerPyeongLandWon / 10000).toLocaleString()}만원/평 |`,
              ),
            ].join('\n')
          : liveDbComps.length > 0
            ? [
                `| 구분 | 인근 소재지 | 거래시기 | 용도 | 거래금액 / 평당가 |`,
                `|---|---|---|---|---|`,
                ...liveDbComps.map(
                  (c) =>
                    `| 국토부 실거래 | ${c.location} | ${c.dealDate} | ${c.buildingUse} | ${formatCompPriceKoConstitution(c.transactionPriceManwon)}${
                      c.landPerPyManwon && c.landPerPyManwon > 0
                        ? ` (토지 ${c.landPerPyManwon.toLocaleString()}만원/평)`
                        : c.gfaPerPyManwon > 0
                          ? ` (건물 ${c.gfaPerPyManwon.toLocaleString()}만원/평)`
                          : ''
                    } |`,
                ),
              ].join('\n')
            : [
                `| 구분 | 산출 지표 | 단가 / 배율 | 기준 내역 |`,
                `|---|---|---|---|`,
                `| 본건 토지 단가 | 대지 ${cleanLandPyDisplay}평 기준 | 평당 ${Math.round(facts.transaction.pricePerPyeongLandWon / 10000).toLocaleString()}만원 | ${effectiveZoning || '공적장부 기준'} |`,
                `| 본건 건물 단가 | 연면적 ${cleanGfaPyDisplay}평 기준 | 평당 ${Math.round(facts.transaction.pricePerPyeongGfaWon / 10000).toLocaleString()}만원 | ${buildingScaleCompsDisplay} |`,
                ...(effectiveOfficialLandPriceWonSqm > 0
                  ? [
                      `| 공시지가 대비 배율 | 개별공시지가 ${Math.round(pyeongToM2(effectiveOfficialLandPriceWonSqm) / 10000).toLocaleString()}만원/평 | ${(
                        facts.transaction.pricePerPyeongLandWon /
                        Math.max(1, pyeongToM2(effectiveOfficialLandPriceWonSqm))
                      ).toFixed(2)}배 | 토지 호가 / 공시지가 비율 |`,
                    ]
                  : []),
              ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'risk_check',
      title: '거래 조건 및 실사 체크포인트',
      markdown: [
        `- **명도 및 인도 조건**: ${
          handoverNote ||
          ((legacyPosture === 'owner_occupier' || legacyPosture === 'owner_occupied') &&
          !mappedFloorLeases.some((fl: any) => {
            const st = String(fl?.status ?? '').trim().toLowerCase();
            return st === 'occupied' || st === 'jeonse';
          })
            ? '전 층 명도 및 사옥 입주 일정 협의'
            : '현 임대차 승계 또는 잔금 일정 협의 가능')
        }`,
        `- **공적장부 정합성**: ${
          body.ledgerApplied === true && !body.ledgerConflictCandidate
            ? '건축물대장 및 토지이용계획확인원 기준 면적·용도지역 정합 확인 완료'
            : '중개인 입력 기준 초안 (계약 전 건축물대장·토지이용계획확인원 원본 대조 권장)'
        }`,
        parkingSpaces > 0 && elevators > 0
          ? `- **시설 및 실사 체크**: 주차 ${parkingSpaces}대 · 승강기 ${elevators}대 설비 확보 (현장 실사 시 작동·정기검사 이력 점검)`
          : parkingSpaces > 0
            ? `- **시설 및 실사 체크**: 주차 ${parkingSpaces}대 확보 (현장 실사 시 내·외관 및 주요 설비 상태 점검)`
            : elevators > 0
              ? `- **시설 및 실사 체크**: 승강기 ${elevators}대 확보 (현장 실사 시 내·외관 및 주요 설비 상태 점검)`
              : `- **시설 및 실사 체크**: 현장 실사 시 내·외관 마감 및 전기·기계·소방 설비 관리 상태 점검 권장`,
      ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'investment_thesis',
      title: '핵심 투자 포인트',
      markdown: [
        `- **${posturePointLabels[0]}**: ${defaultPoints[0]}`,
        `- **${posturePointLabels[1]}**: ${defaultPoints[1]}`,
        `- **${posturePointLabels[2]}**: ${defaultPoints[2]}`,
      ].filter(Boolean).join('\n'),
    },
    {
      section_type: 'next_steps',
      title: '매입 절차 및 담당자 안내',
      markdown: [
        `- **1단계 (투자의향서 접수)**: 매입 조건 및 자금 일정 검토`,
        `- **2단계 (현장 실사 및 임대차 확인)**: 층별 임대차 계약서 및 시설 실사`,
        `- **3단계 (본계약 및 잔금)**: 매매계약 체결 및 소유권 이전 등기`,
      ].filter(Boolean).join('\n'),
    },
  ];

  if (parsedExtras) {
    applyBrokerExtrasToSections(pptxSections, parsedExtras);
  }

  for (const sec of pptxSections) {
    sec.markdown = polishImCopyWithLexiconSync(sec.markdown, {
      tenantPoolSource: mappedFloorLeases,
      preserveLinesAndMarkdown: true,
    });
  }

  const rawAxiosSource = Array.isArray(body.axiosHighlights)
    ? body.axiosHighlights
    : Array.isArray(body.axios_highlights)
      ? body.axios_highlights
      : defaultPoints.some((pt) => /\s+—\s+/.test(pt))
        ? defaultPoints.map((pt, idx) => {
            const parts = pt.split(/\s+—\s+/);
            return {
              headline: parts[0]?.trim() || pt,
              brief: parts.slice(1).join(' — ').trim(),
              tone: idx === 1 ? 'sky' : idx === 2 ? 'mint' : 'amber',
            };
          })
        : null;
  const normalizedAxiosHighlights = rawAxiosSource
    ? rawAxiosSource.slice(0, 3).map((h: any, idx: number) => {
        const rawHl = String(
          (typeof h === 'string' ? h : h?.headline) || defaultPoints[idx] || '',
        );
        const rawBr = String(typeof h === 'object' && h ? h?.brief || '' : '');
        return {
          headline:
            polishImCopyWithLexiconSync(rawHl, {
              tenantPoolSource: mappedFloorLeases,
              isCompactHeadline: true,
            }) || rawHl,
          brief: rawBr
            ? polishImCopyWithLexiconSync(rawBr, {
                tenantPoolSource: mappedFloorLeases,
                isCompactHeadline: false,
              })
            : '',
          tone:
            h?.tone === 'sky' || h?.tone === 'mint'
              ? h.tone
              : idx === 1
                ? 'sky'
                : idx === 2
                  ? 'mint'
                  : 'amber',
        };
      })
    : undefined;

  return { ssotSummary, pptxSections, normalizedAxiosHighlights };
}

export function stripLotNumbersSafe(raw: string): string {
  return raw
    .replace(
      /([가-힣0-9]+(?:동|로)\s*\d+가|[가-힣]+(?:동|읍|면|리|대로|번길|로|길))\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?(?:\s*[,/·]\s*(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?)*(?:\s*외\s*\d*\s*필지)?/g,
      '$1',
    )
    .replace(
      /(?<![가-힣0-9.,-])(?:산\s*\d{1,5}(?:-\d{1,5})?(?:\s*번지)?|\d{1,5}-\d{1,5}(?:\s*번지)?|\d{1,5}\s*번지)(?!(?:[.,-]\d|\s*(?:㎡|m2|m²|평|%|억|천|백|만|원|층|호|대|분|초|년|개월|월|일|주|개|건|배)(?![가-힣])|가|동|읍|면|리|로|길|번길|호선|역|[가-힣\d]))/gi,
      '',
    );
}

export function checkUnmaskedLotNumber(cleanedRegionCandidate: string): boolean {
  return /(?:-\d+|번지|\s+\d+(?![\d]|(?:\s*(?:가|동|읍|면|리|로|길|번길|호선|역))))/.test(
    cleanedRegionCandidate,
  );
}

const GENERIC_TENANT_LABELS = new Set([
  '-',
  '공실',
  '자가사용',
  '자가',
  '임대중',
  '임차중',
  '근린생활시설',
  '제1종근린생활시설',
  '제2종근린생활시설',
  '제1·2종 근린생활시설',
  '사무실',
  '오피스',
  'IT 오피스',
  '상가',
  '의원',
  '병원',
  '약국',
  '카페',
  '프랜차이즈 카페',
  '음식점',
  '편의점',
  '스튜디오',
  '스튜디오/창고',
  '창고',
  '주차장',
]);

const escapeRegexLiteral = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function createBlindIdentifierStripper(params: {
  derivedRegion: string;
  buildingNameCandidates: unknown[];
  safeRentRoll: ReadonlyArray<QuickGenerateRentRollRow>;
  mappedFloorLeases: MappedFloorLeaseRow[];
}): (raw: string, buildingReplacement?: string, tenantReplacement?: string) => string {
  const { derivedRegion, buildingNameCandidates, safeRentRoll, mappedFloorLeases } = params;
  const genericBuildingLabels = new Set([
    '새 IM',
    '매물',
    '근생빌딩',
    '꼬마빌딩',
    '상업용 빌딩',
    '상업용 근생빌딩',
    '오피스빌딩',
    `${derivedRegion} 근생빌딩`,
  ]);

  const knownBuildingNames = Array.from(
    new Set(
      buildingNameCandidates
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => v.length >= 2 && !genericBuildingLabels.has(v)),
    ),
  ).sort((a, b) => b.length - a.length);

  const knownTenantNames = Array.from(
    new Set(
      [
        ...safeRentRoll.flatMap((r: any) => [r?.tenantName, r?.tenant_name]),
        ...mappedFloorLeases.map((fl: any) => fl?.tenant_name),
      ]
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => v.length >= 2 && !GENERIC_TENANT_LABELS.has(v)),
    ),
  ).sort((a, b) => b.length - a.length);

  return (
    raw: string,
    buildingReplacement = '해당 건물',
    tenantReplacement = '우량 임차업종',
  ): string => {
    let out = String(raw || '').trim();
    if (!out) return '';
    for (const bName of knownBuildingNames) {
      out = out.replace(new RegExp(escapeRegexLiteral(bName), 'gi'), buildingReplacement);
    }
    for (const tName of knownTenantNames) {
      out = out.replace(new RegExp(escapeRegexLiteral(tName), 'gi'), tenantReplacement);
    }
    out = cleanBlindPoints([out])[0] || out;
    return out.replace(/\s+/g, ' ').trim();
  };
}

export function buildPublicSanitizedCard4(params: {
  body: Record<string, any>;
  card4: Card4Data;
  cleanAddress: string;
  priceNum: number;
  safePublicRegion: string;
  stripBlindIdentifiers: (
    raw: string,
    buildingReplacement?: string,
    tenantReplacement?: string,
  ) => string;
}): Card4Data {
  const { body, card4, cleanAddress, priceNum, safePublicRegion, stripBlindIdentifiers } = params;

  const cleanedPointsTuple = card4.points.map((pt, idx) => {
    const stripped = bandPublicSpecClauseForBlindCard(stripBlindIdentifiers(pt));
    const repaired = repairDealCardLine(stripped) || stripped.slice(0, 22).trim();
    if (repaired) return repaired;
    return idx === 0
      ? '역세권 가시성 우수 입지'
      : idx === 1
        ? '안정적 임대수익 운용 자산'
        : '핵심 상권 중장기 가치 우수';
  }) as [string, string, string];

  const rawHeadlineInput =
    typeof body.headline === 'string' && body.headline.trim()
      ? body.headline.trim()
      : card4.headline;
  const cleanedHeadlineCandidate = rawHeadlineInput
    ? stripBlindIdentifiers(rawHeadlineInput)
    : undefined;
  const safePublicHeadline = cleanedHeadlineCandidate
    ? /(?:OO번지|OO-OO)/.test(cleanedHeadlineCandidate)
      ? `${safePublicRegion !== DEALCARD_PLACEHOLDER_REGION ? safePublicRegion : suggestFallbackRegion(cleanAddress)} ${card4.use}`.trim()
      : cleanedHeadlineCandidate
    : undefined;

  const cleanedPointBriefs = Array.isArray(card4.pointBriefs)
    ? (card4.pointBriefs.map((br) => stripBlindIdentifiers(br || '')) as [string, string, string])
    : undefined;

  const candidatePriceBand =
    typeof body.priceBand === 'string' && body.priceBand.trim()
      ? body.priceBand.trim()
      : card4.priceBand;
  const candidateBandCheck = validateBlindPriceBand(
    candidatePriceBand,
    priceNum > 0 ? priceNum * 10000 : null,
  );
  const safePublicPriceBand = candidateBandCheck.valid
    ? candidatePriceBand
    : priceNum > 0
      ? formatPriceRange(priceNum * 10000, 'standard')
      : candidatePriceBand;

  const card4ForPublicDraft = {
    ...card4,
    ...(safePublicHeadline ? { headline: safePublicHeadline } : {}),
    region: safePublicRegion,
    priceBand: safePublicPriceBand,
    points: cleanedPointsTuple,
    ...(cleanedPointBriefs ? { pointBriefs: cleanedPointBriefs } : {}),
  };
  return Card4Schema.parse({
    ...card4ForPublicDraft,
    card4_hash: computeCard4Hash(card4ForPublicDraft),
  });
}

export function mergeExistingCompanionCard4(params: {
  existingWs: WorkspaceItemRecord | null | undefined;
  generatedCard4: Card4Data;
  newSpecificMainPurpose: string;
  cleanAddress: string;
  resolvedTitle: string;
  stripBlindIdentifiers: (
    raw: string,
    buildingReplacement?: string,
    tenantReplacement?: string,
  ) => string;
}): Card4Data {
  const {
    existingWs,
    generatedCard4,
    newSpecificMainPurpose,
    cleanAddress,
    resolvedTitle,
    stripBlindIdentifiers,
  } = params;
  const existingPayload = (
    existingWs?.draftPayload as { card4?: Partial<Card4Data> } | undefined
  )?.card4;
  if (!existingPayload) return generatedCard4;

  const existingHeadlineRaw =
    typeof existingPayload.headline === 'string' ? existingPayload.headline.trim() : '';
  const strippedExistingHeadline = existingHeadlineRaw
    ? stripBlindIdentifiers(existingHeadlineRaw).trim()
    : '';
  // L9-P02-F05: IM 제목과 기존 딜카드 제목이 같아 stripBlindIdentifiers가 '해당 건물'로 뭉개 버리는 역변조 방지
  const preservedHeadline = existingHeadlineRaw
    ? strippedExistingHeadline && strippedExistingHeadline !== '해당 건물'
      ? strippedExistingHeadline
      : existingHeadlineRaw
    : generatedCard4.headline;

  const existingUseRaw =
    typeof existingPayload.use === 'string' ? existingPayload.use.trim() : '';
  const preservedUse =
    existingUseRaw && !(isGenericAssetUse(existingUseRaw) && newSpecificMainPurpose)
      ? existingUseRaw
      : generatedCard4.use;

  const existingPts = Array.isArray(existingPayload.points) ? existingPayload.points : [];
  const hasMeaningfulExistingPts = existingPts.some(
    (p) => typeof p === 'string' && p.trim().length > 0 && p.trim() !== '-',
  );
  const preservedPoints: [string, string, string] = hasMeaningfulExistingPts
    ? ([
        (typeof existingPts[0] === 'string' && existingPts[0].trim()) || generatedCard4.points[0],
        (typeof existingPts[1] === 'string' && existingPts[1].trim()) || generatedCard4.points[1],
        (typeof existingPts[2] === 'string' && existingPts[2].trim()) || generatedCard4.points[2],
      ] as [string, string, string])
    : generatedCard4.points;

  const existingRegionRaw =
    typeof existingPayload.region === 'string' ? existingPayload.region.trim() : '';
  const isLegacyBrokenDongGa =
    /(?:동|로)가(?=$|[\s,])/.test(existingRegionRaw) &&
    /(?:동|로)\d+가(?=$|[\s,])/.test(generatedCard4.region);
  const healedExistingRegion = existingRegionRaw
    ? healCorruptedRegionLabel(
        stripBlindIdentifiers(existingRegionRaw, '', '') || existingRegionRaw,
        [generatedCard4.region, cleanAddress, resolvedTitle],
      )
    : '';
  const preservedRegion =
    healedExistingRegion &&
    healedExistingRegion !== DEALCARD_PLACEHOLDER_REGION &&
    !isLegacyBrokenDongGa
      ? healedExistingRegion
      : generatedCard4.region;

  const existingPosture = existingPayload.posture;
  const existingPriceBand =
    typeof existingPayload.priceBand === 'string' && existingPayload.priceBand.trim()
      ? existingPayload.priceBand.trim()
      : '';
  const mergedDraft = {
    ...existingPayload,
    ...generatedCard4,
    ...(existingPosture ? { posture: existingPosture } : {}),
    ...(existingPriceBand ? { priceBand: existingPriceBand } : {}),
    region: preservedRegion,
    use: preservedUse,
    ...(preservedHeadline ? { headline: preservedHeadline } : {}),
    points: preservedPoints,
    ...(existingPayload.pointTones ? { pointTones: existingPayload.pointTones } : {}),
    ...(existingPayload.pointBriefs
      ? { pointBriefs: existingPayload.pointBriefs }
      : generatedCard4.pointBriefs
        ? { pointBriefs: generatedCard4.pointBriefs }
        : {}),
    ...(existingPayload.area || generatedCard4.area
      ? { area: existingPayload.area || generatedCard4.area }
      : {}),
    ...(existingPayload.gfaPyung || generatedCard4.gfaPyung
      ? { gfaPyung: existingPayload.gfaPyung ?? generatedCard4.gfaPyung }
      : {}),
    ...(existingPayload.landAreaPyung || generatedCard4.landAreaPyung
      ? { landAreaPyung: existingPayload.landAreaPyung ?? generatedCard4.landAreaPyung }
      : {}),
    card4_version: Math.max(
      Number(existingPayload.card4_version || 1),
      Number(generatedCard4.card4_version || 1),
    ),
  };
  return Card4Schema.parse({
    ...mergedDraft,
    card4_hash: computeCard4Hash(mergedDraft),
  });
}
