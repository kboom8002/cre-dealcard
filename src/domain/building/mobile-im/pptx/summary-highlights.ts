/**
 * Basic IM 요약 슬라이드 — 실데이터 기반 "3대 핵심 투자 포인트" / 리드 문장 / 자산 하이라이트 합성기
 *
 * 배경 (2026-10-05 사용자 피드백 & R3 고도화):
 *   - 요약 슬라이드의 투자 포인트가 고정 템플릿 문구로 채워지거나 물건 개요·입지 슬라이드의
 *     단순 제원(역 거리·대지면적·호실수)을 그대로 반복하는 문제를 해결.
 *   - 3대 핵심 투자 포인트를 투자 판단 가치 중심의 3축으로 고도화:
 *     ① 우량 임차인·장기 재계약 안정성 (pointTenantQuality → 폴백 pointLease)
 *     ② 인근 시세 대비 가격 경쟁력 + 공시지가 추세 (pointPriceVsComps → 폴백 pointLand)
 *     ③ 매입 후 자가사용/공실 임대 전환 업사이드 (pointUpside → 폴백 pointFar)
 *   - 역세권·용도지역·준공연도·건축규모·포스처는 리드 문장(buildLeadSentence)에 압축 통합.
 *
 * 원칙:
 *   - Rule 34: 입력 데이터에 없는 수치·명칭은 절대 생성하지 않는다 (데이터가 없으면 해당 포인트를 만들지 않음).
 *   - Rule 4: 리드 문장과 포인트, 포인트 상호 간 중복 금지.
 *   - Rule 77: 상가건물 임대차보호법 비공식 숫자 한도 언급 금지.
 *   - 투자 보장/단정 표현("유력", "확실", "보장", "확정", "최고" 등) 금지 — 사실 서술형.
 *   - 순수 함수 (LLM 호출 없음) → LLM record/replay 무영향, 결정론적.
 */

import { hasImBoilerplateCopy } from '@/domain/editorial';
import { parseStationName } from './binder/station-name';
import { formatLinesLabel, resolveMergedStations } from './station-lines';
import { walkMinutesOf } from './location-poi-selector';
import { normalizeBuildingRegister } from '@/lib/external/building-register-normalize';
import { isNonLeasableLeaseRow, resolveLeaseOccupancy, summarizeLeaseOccupancy } from '../lease-vacancy';
import { verifiedLegalLimits, verifiedLegalLimitsFromSsot } from './binder/legal-limits';
import { resolveDisplayAreas } from './binder/display-areas';
import { buildYieldSetFromBody } from '../yield-set';
import { sanitizeImCopyLexicon } from '../im-copy-lexicon-ssot';
import { formatPyeong } from '@/lib/utils/area-conversion';
import { computeDisplayedLandPriceMetrics } from '../land-price-metrics';
import { resolveHotelOperating } from './binder/broker-memo-facts';
import { resolveBasicImLayoutProfile } from './basic-im-layout-profile';

export interface SummaryLeaseFacts {
  /** 임대 대상 호실 수 (비임대 공용·설비 행 제외, 자가사용 포함) */
  totalUnits: number;
  /** 임대중 호실 수 (공실·자가사용 제외) */
  leasedUnits: number;
  /** 자가사용 호실 수 */
  ownerUseUnits?: number;
  vacantFloors: string[];
  monthlyRentManwon?: number;
  depositManwon?: number;
  expiryRangeLabel?: string;
  nearTermSentence?: string;
  /** 바텀시트 합계 ↔ 렌트롤 합계 불일치 시 경고 (렌더 warnings 용) */
  reconcileWarning?: string;
  /** 임대중 호실 중 상위 1위/1·2위 합계 월 임대료 비중(%) */
  top1SharePct?: number;
  top2SharePct?: number;
  /** 임대대상 면적 합계 / 공실 면적 합계 (㎡) */
  leasableAreaSqm?: number;
  vacantAreaSqm?: number;
}

export interface SummaryTenantQualityFacts {
  anchorNames: string[];
  anchorCategoryLabel: string;
  rentSharePct: number;
  anchorRentManwon: number;
  maxTenureYears?: number;
  hasBrokerTenureNote?: boolean;
}

export interface SummaryPriceVsCompsFacts {
  subjectLandPerPyeongManwon: number;
  compsAvgManwon: number;
  compsKindLabel: '인근 매물 평균' | '인근 실거래 평균';
  discountPct: number;
  hasBrokerComps: boolean;
}

export interface SummaryUpsideFacts {
  currentYieldPct: number;
  stabilizedYieldPct: number;
  diffPctP: number;
  targetFloorsLabel?: string;
  hasOwnerUse?: boolean;
  hasVacant?: boolean;
  kind: 'broker_plan' | 'target_rent' | 'market_rent';
  hasBrokerInput: boolean;
}

export interface SummaryFacts {
  isV25?: boolean;
  posture?: string;
  assetType?: string;
  areaSignal?: string;
  stationName?: string;   // '당산역'
  stationLine?: string;   // '2·9호선' 또는 '9호선'
  stationWalkMin?: number;
  stationDistanceM?: number;
  roadCondition?: string; // '광대세각'
  zoning?: string;
  completionYear?: number;
  floorsAbove?: number;
  floorsBelow?: number;
  gfaSqm?: number;
  landSqm?: number;
  parcelCount?: number;
  farPct?: number;
  bcrPct?: number;
  maxFarPct?: number;
  lease?: SummaryLeaseFacts;
  landPriceCagrPct?: number;
  landPriceYears?: number;
  isSyntheticLandPrice?: boolean;
  tenantQuality?: SummaryTenantQualityFacts;
  priceVsComps?: SummaryPriceVsCompsFacts;
  upside?: SummaryUpsideFacts;
  currentYieldPct?: number;
  stabilizedYieldPct?: number;
  brokerInvestmentPoints?: string[];
  devTargetScalePyeong?: number;
  devMaxFarPct?: number;
  devUse?: string;
  isBlind?: boolean;
  hotelOperating?: {
    totalRooms?: number;
    adrKrw?: number;
    occPct?: number;
    revparKrw?: number;
    gopMarginPct?: number;
    annualRevenueKrw?: number;
    annualGopKrw?: number;
    operatorName?: string;
    roomMixNote?: string;
    lastRenovationYear?: number;
    contractRemainingNote?: string;
  };
}

export interface SummaryHighlights {
  lead: string;
  points: string[];
  /** 물건 개요 슬라이드 '자산 하이라이트' 박스용 짧은 문구 (≤ 약 32자) */
  shortHighlights: string[];
  /** 중개인 입력 데이터(시세 비교·경과연수·전환 계획·투자포인트)가 반영되었는지 여부 */
  hasBrokerInput?: boolean;
  /** 수치 충돌 등으로 제외된 중개인 입력 경고 목록 */
  warnings?: string[];
}

// ─── 템플릿/상투 문구 탐지 (단일 SSoT: src/domain/editorial/cre-editorial-lexicon-ssot.ts) ───
const FORBIDDEN_GUARANTEE_RE = /보장|확정|최고|유력|확실/;
const RULE77_FORBIDDEN_RE = /법정\s*(?:상한\s*|한도\s*)?\d+(?:\.\d+)?\s*%/g;

export function isBoilerplateHighlight(text: string): boolean {
  return hasImBoilerplateCopy(text);
}

/** 비교용 정규화 — 공백·구두점·마크다운 제거 */
function norm(s: string): string {
  return String(s || '').replace(/\*\*/g, '').replace(/[\s.,·:：\-—()（）"'“”]/g, '').toLowerCase();
}

/** 두 문장이 사실상 같은지 (한쪽이 다른 쪽을 포함하거나 앞 24자가 동일) */
export function isNearDuplicate(a: string, b: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 12 && nb.includes(na)) return true;
  if (nb.length >= 12 && na.includes(nb)) return true;
  const k = Math.min(24, na.length, nb.length);
  return k >= 16 && na.slice(0, k) === nb.slice(0, k);
}

// ─── 포맷 헬퍼 ───────────────────────────────────────────────────────────────
const fmtInt = (n: number) => Math.round(n).toLocaleString('ko-KR');
const fmtArea1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const fmtPct2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** 만원 → '5억 3,700만 원' / '5,147만 원' */
export function formatManwonKo(manwon: number): string {
  const v = Math.round(manwon);
  if (!Number.isFinite(v) || v <= 0) return '';
  const eok = Math.floor(v / 10000);
  const rest = v % 10000;
  if (eok > 0 && rest > 0) return `${eok}억 ${rest.toLocaleString('ko-KR')}만 원`;
  if (eok > 0) return `${eok}억 원`;
  return `${rest.toLocaleString('ko-KR')}만 원`;
}

function stationLabel(f: SummaryFacts): string {
  if (!f.stationName) return '';
  if (!f.stationLine) return f.stationName;
  if (/광역/.test(f.stationLine)) {
    return `${f.stationName}(${f.stationLine.trim()})`;
  }
  const rawLines = f.stationLine
    .split(/[·,/]/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => (/^\d+$/.test(s) ? `${s}호선` : s));
  const formatted = formatLinesLabel(rawLines) || f.stationLine;
  return `${f.stationName}(${formatted})`;
}

function floorsLabel(f: SummaryFacts): string {
  const a = f.floorsAbove && f.floorsAbove > 0 ? f.floorsAbove : 0;
  const b = f.floorsBelow && f.floorsBelow > 0 ? f.floorsBelow : 0;
  if (a && b) return `지하 ${b}층·지상 ${a}층`;
  if (a) return `지상 ${a}층`;
  return '';
}

/**
 * '선유도역 9호선' / '선유도역(9호선)' / '선유도' → { name: '선유도역', line: '9호선' }
 * '동대문역사문화공원역 5호선' → { name: '동대문역사문화공원역', line: '5호선' }
 * 다중 노선('(2·4·5호선)')은 line = '2호선·4호선·5호선'.
 */
export function parseStation(raw: string | undefined | null, line?: string | null): { name?: string; line?: string } {
  const parsed = parseStationName(raw);
  if (!parsed.name) return {};
  let ln = parsed.lines.join('·');
  if (!ln && line) {
    const fromParam = parseStationName(`${parsed.name} ${String(line)}`).lines.join('·');
    ln = fromParam || String(line).trim();
  }
  return { name: parsed.name, line: ln || undefined };
}

// ─── 3대 핵심 투자 포인트 생성기 (데이터 없으면 null) ─────────────────────────

/**
 * ① 우량 임차인·장기 재계약 안정성 (병·의원·약국·금융 등 앵커 비중 ≥ 30% + 장기 재계약/다수 호실)
 */
export function pointTenantQuality(f: SummaryFacts): string | null {
  const tq = f.tenantQuality;
  if (!tq || tq.anchorNames.length === 0 || tq.rentSharePct < 30 || tq.anchorRentManwon <= 0) {
    return null;
  }
  const names = tq.anchorNames.slice(0, 2).join('·');
  const rentStr = formatManwonKo(tq.anchorRentManwon);
  if (tq.maxTenureYears && tq.maxTenureYears >= 5) {
    return `${tq.anchorCategoryLabel} — ${names}이 월 임대료의 ${tq.rentSharePct}%(${rentStr})를 차지하며, 일부 계약은 ${tq.maxTenureYears}년째 유지되고 있습니다.`;
  }
  return `${tq.anchorCategoryLabel} — ${names} 등 핵심 임차인이 월 임대료의 ${tq.rentSharePct}%(${rentStr})를 차지하고 있습니다.`;
}

/**
 * ② 인근 시세 대비 가격 경쟁력 + 공시지가 상승 추세
 */
export function pointPriceVsComps(f: SummaryFacts): string | null {
  const pvc = f.priceVsComps;
  if (!pvc || pvc.subjectLandPerPyeongManwon <= 0 || pvc.compsAvgManwon <= 0 || pvc.discountPct <= 0) {
    return null;
  }
  const subjStr = formatManwonKo(pvc.subjectLandPerPyeongManwon);
  const avgStr = formatManwonKo(pvc.compsAvgManwon);
  const discStr = pvc.discountPct < 10 && pvc.discountPct % 1 !== 0
    ? `${pvc.discountPct.toFixed(1)}%`
    : `약 ${pvc.discountPct}%`;
  const cagr = f.landPriceCagrPct != null && Number.isFinite(f.landPriceCagrPct) && f.landPriceCagrPct > 0
    ? f.landPriceCagrPct
    : undefined;
  const yrs = f.landPriceYears && f.landPriceYears >= 2 ? `${f.landPriceYears}년간 ` : '';
  if (cagr != null && f.posture !== 'trading') {
    return `가격 수준 — 토지 평당가는 ${subjStr}으로 ${pvc.compsKindLabel}(${avgStr}) 대비 ${discStr} 낮고, 공시지가는 ${yrs}연 ${cagr}% 상승했습니다.`;
  }
  return `가격 수준 — 토지 평당가는 ${subjStr}으로 중개인 제공 ${pvc.compsKindLabel}(${avgStr}, 미검증) 대비 ${discStr} 낮은 수준입니다.`;
}

/**
 * ③ 매입 후 자가사용/공실 임대 전환 업사이드
 */
export function pointUpside(f: SummaryFacts): string | null {
  const up = f.upside;
  if (!up || up.stabilizedYieldPct <= up.currentYieldPct || up.diffPctP <= 0.05) {
    return null;
  }
  const curStr = fmtPct2(up.currentYieldPct);
  const stabStr = fmtPct2(up.stabilizedYieldPct);
  const diffStr = fmtPct2(up.diffPctP);
  const floorPart = up.targetFloorsLabel ? `(${up.targetFloorsLabel})` : '';
  const targetGroupLabel =
    up.hasOwnerUse && up.hasVacant
      ? '공실·자가사용 호실'
      : up.hasOwnerUse
        ? '자가사용 호실'
        : up.hasVacant
          ? '공실 호실'
          : '전환 대상 호실';
  if (up.kind === 'broker_plan') {
    const planTargetLabel = up.hasOwnerUse && up.hasVacant ? '공실·자가사용 호실' : '자가사용 호실';
    return `매입 후 업사이드 — ${planTargetLabel}${floorPart} 임대 전환 시 안정화 기대수익률 ${stabStr}%로 현행(${curStr}%) 대비 +${diffStr}%p 개선됩니다.`;
  }
  return `임대 안정화 여력 — ${targetGroupLabel}${floorPart} 임대 전환 시 안정화 기대수익률 ${stabStr}%로 현행(${curStr}%) 대비 +${diffStr}%p 상승 여력이 있습니다.`;
}

function withRoParticle(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return '으로';
  const lastCode = trimmed.charCodeAt(trimmed.length - 1);
  if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
    const jong = (lastCode - 0xac00) % 28;
    return jong === 0 || jong === 8 ? `${trimmed}로` : `${trimmed}으로`;
  }
  return `${trimmed}로`;
}

function normalizeRoadClause(rawRoad?: string): string {
  if (!rawRoad) return '에 위치합니다';
  const clean = rawRoad
    .replace(/\s*에\s*접해\s*있습니다\.?$/, '')
    .replace(/\s*접면$/, '')
    .trim();
  if (!clean) return '에 위치합니다';
  if (/(?:도로|대로변|대로|길|각지)/.test(clean)) {
    return `, ${clean}에 접해 있습니다`;
  }
  return `, ${clean} 도로에 접해 있습니다`;
}

function pointLocation(f: SummaryFacts): string | null {
  const st = stationLabel(f);
  if (!st) return null;
  const hasDist = Boolean(f.stationDistanceM && f.stationDistanceM > 0);
  const walk = f.stationWalkMin && f.stationWalkMin > 0
    ? (hasDist ? ` 도보 ${Math.round(f.stationWalkMin)}분` : ` 도보 ${Math.round(f.stationWalkMin)}분 이내`)
    : '';
  const dist = hasDist ? `(약 ${fmtInt(f.stationDistanceM!)}m)` : '';
  const road = normalizeRoadClause(f.roadCondition);
  return `역세권 입지 — ${st}${walk}${dist} 이내이며${road}.`;
}

function pointHotelOperating(f: SummaryFacts): string | null {
  const h = f.hotelOperating;
  if (!h) return null;
  const revBil = h.annualRevenueKrw && h.annualRevenueKrw > 0 ? (h.annualRevenueKrw / 1e8).toFixed(1) : '';
  const gopEokVal = h.annualGopKrw && h.annualGopKrw > 0 ? h.annualGopKrw / 1e8 : 0;
  const gopBil = gopEokVal > 0
    ? f.isV25
      ? gopEokVal.toFixed(Math.abs(Math.round(gopEokVal * 100) % 10) > 0 ? 2 : 1)
      : gopEokVal.toFixed(1)
    : '';
  const opPrefix = h.operatorName ? `${h.operatorName}가 위탁 운영 중이며, ` : '';
  if (revBil && gopBil && h.gopMarginPct != null && Number.isFinite(h.gopMarginPct)) {
    if (f.isV25) {
      const kpiBits: string[] = [];
      if (h.occPct != null && Number.isFinite(h.occPct)) kpiBits.push(`가동률 ${Number(h.occPct).toFixed(1)}%`);
      if (h.adrKrw && h.adrKrw > 0) kpiBits.push(`ADR ${fmtInt(h.adrKrw)}원`);
      if (h.revparKrw && h.revparKrw > 0) kpiBits.push(`RevPAR ${fmtInt(h.revparKrw)}원`);
      const opTag = h.operatorName ? `${h.operatorName} 위탁 운영 · ` : '';
      return kpiBits.length > 0
        ? `운영 실적 — 최근 12개월 기준 ${kpiBits.join(', ')}입니다(${opTag}운영사 제공 · 미검증).`
        : `운영 실적 — 최근 12개월 운영 실적을 확보한 숙박시설입니다(${opTag}운영사 제공 · 미검증).`;
    }
    return `운영 실적 — ${opPrefix}제시 ADR·가동률 기준 365일 환산 연 객실 매출은 약 ${revBil}억 원(추정)입니다. 제시 영업이익률 ${h.gopMarginPct}%(수수료 차감 여부 실사 확인) 적용 시 영업이익은 약 ${gopBil}억 원으로 추산됩니다.`;
  }
  const parts: string[] = [];
  if (h.revparKrw && h.revparKrw > 0) parts.push(`RevPAR(가용객실당 매출) ${fmtInt(h.revparKrw)}원`);
  if (h.gopMarginPct != null && Number.isFinite(h.gopMarginPct)) {
    parts.push(`${f.isV25 ? '영업총이익률' : '영업이익률'} ${h.gopMarginPct}%`);
  }
  if (parts.length === 0) {
    if (h.totalRooms && h.totalRooms > 0) parts.push(`총 ${fmtInt(h.totalRooms)}실`);
    if (h.occPct != null && Number.isFinite(h.occPct)) parts.push(`가동률 ${h.occPct}%`);
    if (h.adrKrw && h.adrKrw > 0) parts.push(`ADR ${fmtInt(h.adrKrw)}원`);
  }
  if (parts.length === 0 && !h.operatorName) return null;
  const metricPart = parts.length > 0 ? `최근 12개월 기준 ${parts.join(' · ')}` : '운영 지표 확보';
  return `운영 실적 — ${opPrefix}${metricPart} 수준입니다(운영사 제공 · 미검증).`;
}

function pointHotelStructure(f: SummaryFacts): string | null {
  const h = f.hotelOperating;
  if (!h) return null;
  if (!h.lastRenovationYear && !h.roomMixNote && !h.contractRemainingNote && !h.totalRooms) return null;
  const renoPart = h.lastRenovationYear ? `${Math.round(h.lastRenovationYear)}년 리노베이션을 마친 ` : '';
  const roomPart = h.totalRooms ? `총 ${fmtInt(h.totalRooms)}실` : '';
  const mixPart = h.roomMixNote ? `(${h.roomMixNote})` : '';
  if (f.isV25) {
    const cleanRemaining = h.contractRemainingNote
      ? h.contractRemainingNote.replace(/\s*\([^)]*실사\s*확인[^)]*\)/g, '').trim()
      : '';
    const contractClause = cleanRemaining
      ? `위탁운영계약은 ${cleanRemaining}이며, 협의 해지·승계 조건은 실사에서 확인합니다.`
      : '위탁운영계약 해지·승계 조건은 실사에서 확인합니다.';
    return `시설·계약 현황 — ${renoPart}${roomPart}${mixPart} 규모입니다. ${contractClause}`;
  }
  const contractPart = h.contractRemainingNote
    ? `위탁운영계약 ${h.contractRemainingNote} 조건`
    : '위탁운영 구조';
  return `시설·계약 현황 — ${renoPart}${roomPart}${mixPart} 숙박시설이며, ${contractPart}입니다(세부 해지·승계 조건 실사 확인).`;
}

function pointLeaseDiversification(f: SummaryFacts): string | null {
  if (!f.isV25 || f.isBlind) return null;
  const l = f.lease;
  if (!l || l.totalUnits < 8 || l.leasedUnits <= 0) return null;
  if (l.top1SharePct != null && l.top2SharePct != null) {
    return `임차 구성 — ${l.totalUnits}개 호실 중 최대 임차인 월임대료 비중 ${l.top1SharePct.toFixed(1)}%, 상위 2개사 합계 ${l.top2SharePct.toFixed(1)}%로 특정 임차인 편중도가 낮습니다.`;
  }
  return `임차 구성 — ${l.totalUnits}개 호실에 복수 임차인이 분산 입주해 있습니다.`;
}

function pointTradingValueAdd(f: SummaryFacts): string | null {
  if (!f.isV25 || f.posture !== 'trading' || f.isBlind) return null;
  const l = f.lease;
  if (!l || !l.vacantAreaSqm || !l.leasableAreaSqm || l.leasableAreaSqm <= 0) return null;
  const vacRatio = l.vacantAreaSqm / l.leasableAreaSqm;
  if (vacRatio < 0.25) return null;
  const vacPct = (vacRatio * 100).toFixed(1);
  const farPart =
    f.farPct && f.farPct > 0
      ? `와 현황 용적률(${fmtArea1(f.farPct)}%) 대비 관할 조례 상한 여지`
      : '';
  return `가치개선 여지 — 미임대 ${fmtArea1(l.vacantAreaSqm)}㎡(${formatPyeong(l.vacantAreaSqm, 1)}평, 임대가능 면적의 ${vacPct}%)의 신규 임차 유치${farPart}를 실사에서 검토할 수 있습니다.`;
}

function pointAllVacantSuitability(f: SummaryFacts): string | null {
  const l = f.lease;
  if (!l || l.totalUnits <= 0 || l.leasedUnits > 0 || (l.ownerUseUnits ?? 0) > 0) return null;
  if (f.isV25) {
    return '사옥 전환·통임대 검토 — 승계 임차인이 없어 잔금일 인도를 협의할 수 있으며, 인수 후 자가 사옥 전환 또는 통임대 유치를 검토할 수 있습니다(인도·설비 조건 실사 확인).';
  }
  return '즉시 활용·전환 — 승계 임차인이 없어 잔금일 인도를 조건으로 자가 사옥 전환 또는 통임대 유치를 협의할 수 있습니다(인도·설비 조건 실사 확인).';
}

function pointLease(f: SummaryFacts): string | null {
  const l = f.lease;
  if (!l || l.totalUnits <= 0) return null;
  const rent = l.monthlyRentManwon && l.monthlyRentManwon > 0 ? formatManwonKo(l.monthlyRentManwon) : '';
  const dep = l.depositManwon && l.depositManwon > 0 ? formatManwonKo(l.depositManwon) : '';
  const owner = l.ownerUseUnits && l.ownerUseUnits > 0 ? l.ownerUseUnits : 0;
  const vacantCount = Math.max(0, l.totalUnits - l.leasedUnits - owner);
  let occ: string;
  if (vacantCount === 0 && owner === 0) {
    occ = l.expiryRangeLabel
      ? `${l.totalUnits}개 호실 모두 임차 중(만기 ${l.expiryRangeLabel})`
      : `${l.totalUnits}개 호실 모두 임차 중`;
  }
  else if (l.leasedUnits <= 0 && owner === 0) occ = `${l.totalUnits}개 호실 전체 공실`;
  else if (l.leasedUnits <= 0 && vacantCount === 0) occ = `${l.totalUnits}개 호실 전체 자가사용`;
  else {
    const parts: string[] = [];
    if (vacantCount > 0) parts.push(l.vacantFloors.length > 0 && l.vacantFloors.length <= 3 ? `공실 ${l.vacantFloors.join('·')}` : `공실 ${vacantCount}`);
    if (owner > 0) parts.push(`자가사용 ${owner}`);
    occ = `${l.totalUnits}개 호실 중 ${l.leasedUnits}개 임차 중${parts.length ? `(${parts.join('·')})` : ''}`;
  }
  if (l.leasedUnits <= 0 && owner === 0) {
    return `임대 현황 — 현재 ${withRoParticle(occ)} 신규 임차인 구성을 계획할 수 있습니다(임대 개시 전 공실 유지비 별도).`;
  }
  if (l.leasedUnits <= 0) {
    return `임대 현황 — ${withRoParticle(occ)}, 인계 조건에 따라 입주·임대 구조를 설계할 수 있습니다.`;
  }
  const nearTermTail = f.isV25 && l.nearTermSentence ? ` ${l.nearTermSentence}` : '';
  if (rent && dep) {
    return `임대 현황 — ${occ}이며, 보증금 합계 ${dep}·월 임대료 합계 ${rent}입니다.${nearTermTail}`;
  }
  if (rent) {
    return `임대 현황 — ${occ}이며, 월 임대료 합계 ${rent}입니다.${nearTermTail}`;
  }
  if (dep) {
    return `임대 현황 — ${occ}, 임대보증금 ${dep}이 예치되어 있습니다.${nearTermTail}`;
  }
  return `임대 현황 — ${occ} 상태입니다.${nearTermTail}`;
}

function pointLand(f: SummaryFacts): string | null {
  const land = f.landSqm && f.landSqm > 0 ? f.landSqm : 0;
  const cagr = f.landPriceCagrPct != null && Number.isFinite(f.landPriceCagrPct) ? f.landPriceCagrPct : undefined;
  if (!land && cagr == null) return null;
  const parcel = f.parcelCount && f.parcelCount > 1 ? `${f.parcelCount}필지 통합 ` : '';
  const zone = f.zoning ? `${f.zoning} ` : '';
  const landPart = land
    ? f.isV25 && !f.isBlind
      ? `${zone}${parcel}대지 ${fmtArea1(land)}㎡(${formatPyeong(land, 1)}평)`
      : `${zone}${parcel}대지 ${fmtArea1(land)}㎡`
    : '';
  if (cagr != null && cagr > 0) {
    const cagrStr = cagr.toFixed(1);
    const yrs =
      f.landPriceYears && f.landPriceYears >= 1
        ? `최근 ${f.landPriceYears}년간 `
        : '';
    const parcelCagrPrefix =
      f.posture === 'development' && f.parcelCount && f.parcelCount > 1
        ? `${f.parcelCount}필지 면적 가중평균 기준 `
        : '';
    const landPriceClause =
      f.isV25 && f.isSyntheticLandPrice
        ? `${parcelCagrPrefix}예시 공시지가는 ${yrs}연평균 ${cagrStr}% 상승 추이입니다(가상 시뮬레이션).`
        : `${parcelCagrPrefix}개별공시지가는 ${yrs}연평균 ${cagrStr}% 상승했습니다.`;
    return landPart
      ? `토지 현황 — ${landPart}이며, ${landPriceClause}`
      : `토지 현황 — ${landPriceClause}`;
  }
  if (!landPart) return null;
  const { bcrPct: bcr, farPct: far } = f;
  if (bcr && bcr > 0 && far && far > 0) {
    if (f.isV25 && !f.isBlind) {
      return `토지 여건 — ${landPart}에 현황 건폐율 ${fmtArea1(bcr)}% · 용적률 ${fmtArea1(far)}% 건물이 소재하며, 관할 조례 상한 대비 증축·리모델링 여지는 실사에서 확인합니다.`;
    }
    return `토지 여건 — ${landPart}에 건축물대장 기준 현황 건폐율 ${fmtArea1(bcr)}% · 용적률 ${fmtArea1(far)}% 건물이 들어서 있습니다.`;
  }
  return `토지 여건 — ${landPart} 규모로 공급되는 자산입니다.`;
}

function pointFar(f: SummaryFacts): string | null {
  const { farPct: far, maxFarPct } = f;
  if (!(far && far > 0 && maxFarPct && maxFarPct > 0)) return null;
  const gap = maxFarPct - far;
  if (gap <= 5) return null;
  return `용적률 여유 — 현 용적률 ${fmtArea1(far)}%로, ${f.zoning ? `${f.zoning} ` : ''}법정 상한 ${fmtArea1(maxFarPct)}% 대비 ${fmtArea1(gap)}%p 여유가 있습니다.`;
}

function pointSpace(f: SummaryFacts): string | null {
  if (f.isV25) {
    return '사옥 공간 — 전 층을 매도인이 단독 사용 중이며, 잔금일 기준 일괄 인도를 협의해 매수인 입주 일정에 맞춘 전용 사옥 전환을 계획할 수 있습니다.';
  }
  const fl = floorsLabel(f);
  const gfa = f.gfaSqm && f.gfaSqm > 0 ? `연면적 ${fmtArea1(f.gfaSqm)}㎡` : '';
  if (!fl && !gfa) return null;
  const specSummary = [gfa, fl].filter(Boolean).join(' · ');
  const spaceLead = specSummary ? `${specSummary} 규모 전 층을 ` : '전 층을 ';
  return `사옥 공간 — ${spaceLead}매도인이 단독 사용 중이며, 매수자 입주 일정에 맞춰 인도 시기를 협의할 수 있습니다.`;
}

function pointBuildingScale(f: SummaryFacts): string | null {
  const fl = floorsLabel(f);
  const gfa = f.gfaSqm && f.gfaSqm > 0
    ? `연면적 ${fmtArea1(f.gfaSqm)}㎡(${formatPyeong(f.gfaSqm, 1)}평)`
    : '';
  if (!fl && !gfa) return null;
  const yr = f.completionYear ? `${f.completionYear}년 준공 ` : '';
  const body = [fl, gfa].filter(Boolean).join(', ');
  return `건축 규모 — ${yr}${body} 규모의 자산입니다.`;
}

function pointDevPlan(f: SummaryFacts): string | null {
  const scalePy = f.devTargetScalePyeong && f.devTargetScalePyeong > 0 ? `지하층 포함 약 ${fmtInt(f.devTargetScalePyeong)}평` : '';
  const maxFar = f.devMaxFarPct && f.devMaxFarPct > 0
    ? `${f.isV25 ? '사업성 가정 용적률' : '검토 용적률'} 약 ${fmtInt(f.devMaxFarPct)}%`
    : '';
  if (!scalePy && !maxFar) return null;
  const verb = f.isV25 ? '계획할 수 있습니다.' : '검토할 수 있습니다.';
  const farQual = f.isV25 ? '(인허가 미확정)' : '(사업성 가정·인허가 미확정)';
  const firstClause = maxFar && scalePy
    ? `${maxFar}${farQual} 적용 시 ${scalePy} 규모의 신축을 ${verb}`
    : maxFar
      ? `${maxFar}${farQual} 기준의 신축 개발을 ${verb}`
      : `${scalePy} 규모의 신축을 ${verb}`;
  const secondClause = f.parcelCount && f.parcelCount > 1
    ? '필지 합필과 허용 용도·명도 조건은 인허가 및 실사에서 확인합니다.'
    : '허용 용도 및 명도 조건은 인허가 및 실사에서 확인합니다.';
  return `개발 규모 — ${firstClause} ${secondClause}`;
}

// ─── 리드 문장 ───────────────────────────────────────────────────────────────
export function buildLeadSentence(f: SummaryFacts, includeStationInLead = false): string {
  const st = stationLabel(f);
  const walk = f.stationWalkMin && f.stationWalkMin > 0 ? ` 도보 ${Math.round(f.stationWalkMin)}분` : '';
  const yr = f.completionYear ? `${f.completionYear}년 준공` : '';
  const fl = floorsLabel(f);
  const rawAt = f.assetType?.trim();
  const at = (!rawAt || rawAt === '기타' || rawAt === '미분류') ? '빌딩' : rawAt;
  const kind = (() => {
    switch (f.posture) {
      case 'owner_occupied': {
        const hasLeasedUnits = Boolean(f.lease && f.lease.leasedUnits > 0);
        const cleanAt = at.replace(/\(사옥\)/g, '').trim() || '건물';
        if (hasLeasedUnits) {
          return cleanAt.includes('사옥')
            ? `${cleanAt} (일부 층 임차 중)`
            : `사옥용 ${cleanAt} (일부 층 임차 중)`;
        }
        return cleanAt.includes('사옥') ? cleanAt : `단독 사옥용 ${cleanAt}`;
      }
      case 'development': {
        const baseUse = at
          .replace(/개발부지/g, '')
          .replace(/근생/g, '근린생활시설')
          .replace(/^[·\s/]+|[·\s/]+$/g, '')
          .replace(/\s*·\s*$/g, '')
          .trim() || '근린생활시설';
        const parcelPrefix = f.parcelCount && f.parcelCount > 1 ? `${f.parcelCount}필지 ` : '';
        return `${parcelPrefix}통합 개발 검토 부지 (현황 ${baseUse})`;
      }
      case 'operating': {
        const cleanOpAt = f.isV25 ? (at.replace(/\s*\(숙박업\s*신고\)/g, '').trim() || '숙박시설') : at;
        return `운영형 ${cleanOpAt}`;
      }
      case 'trading': return at;
      default:
        if (f.lease && f.lease.totalUnits > 0 && f.lease.leasedUnits === 0 && (f.lease.ownerUseUnits ?? 0) === 0) {
          return `${at}로, 현재 전 층 공실`;
        }
        return `임대수익형 ${at}`;
    }
  })();

  const safeZoning =
    f.zoning && !/확인\s*필요|미확인|미입력|보류|^-$/.test(f.zoning.trim())
      ? f.zoning.trim()
      : '';

  if (f.posture === 'development') {
    const devWhere = f.areaSignal
      ? `${f.areaSignal} ${safeZoning ? `${safeZoning}에 위치한 ` : ''}`
      : (safeZoning ? `${safeZoning}에 위치한 ` : '');
    const existingDetail = [yr, fl].filter(Boolean).join(', ');
    const devBaseUse = at.replace(/개발부지/g, '').replace(/근생/g, '근린생활시설').replace(/^[·\s/]+|[·\s/]+$/g, '').trim() || '근린생활시설';
    const parcelTag = f.parcelCount && f.parcelCount > 1 ? `${f.parcelCount}필지 ` : '';
    if (!devWhere && !existingDetail) return '';
    const existingSentence = existingDetail
      ? f.isV25
        ? ` 현재 부지에는 ${yr ? `${yr}된 ` : ''}${fl ? `${fl} ` : ''}${devBaseUse}${f.gfaSqm && f.gfaSqm > 0 ? `(연면적\u00A0${Math.round(f.gfaSqm).toLocaleString('ko-KR')}㎡)` : ''}이 있으며, 신축 시 철거 대상입니다.`
        : ` 현재는 ${existingDetail} ${devBaseUse}이 있습니다.`
      : '';
    return f.isV25
      ? `${devWhere}인접한 ${parcelTag}통합 개발을 검토하는 부지입니다.${existingSentence}`.replace(/\s+/g, ' ').trim()
      : `${devWhere}${parcelTag}통합 개발 부지입니다.${existingSentence}`.replace(/\s+/g, ' ').trim();
  }

  if (includeStationInLead && st) {
    const zonePart = safeZoning ? `${safeZoning}의 ` : '';
    const scalePart = [yr, fl].filter(Boolean).join(' ');
    return `${st}${walk}, ${zonePart}${scalePart ? `${scalePart} ` : ''}${kind}입니다.`.replace(/\s+/g, ' ').trim();
  }

  const where = f.areaSignal
    ? `${f.areaSignal}${safeZoning ? ` ${safeZoning}` : ''}에 위치한 `
    : (safeZoning ? `${safeZoning}에 위치한 ` : '');
  const spec = [yr, fl ? `${fl} 규모의` : ''].filter(Boolean).join(', ');
  if (!where && !spec) return '';
  return `${where}${spec ? `${spec} ` : ''}${kind}입니다.`.replace(/\s+/g, ' ').trim();
}

const buildLead = buildLeadSentence;

// ─── 짧은 하이라이트 (물건 개요 박스) ───────────────────────────────────────
function buildShortHighlights(f: SummaryFacts): string[] {
  const out: string[] = [];
  const st = stationLabel(f);
  if (st) {
    const walk = f.stationWalkMin && f.stationWalkMin > 0 ? ` 도보 ${Math.round(f.stationWalkMin)}분` : '';
    const cleanRoadShort = f.roadCondition ? f.roadCondition.replace(/\s*접면$/, '').trim() : '';
    out.push(`${st}${walk} 역세권${cleanRoadShort ? ` · ${cleanRoadShort} 접면` : ''}`);
  }
  const l = f.lease;
  if (l && l.totalUnits > 0 && f.posture !== 'owner_occupied' && f.posture !== 'development') {
    const owner = l.ownerUseUnits && l.ownerUseUnits > 0 ? l.ownerUseUnits : 0;
    const leasable = l.totalUnits - owner;
    const rent = l.monthlyRentManwon && l.monthlyRentManwon > 0 ? ` · 월 임대료 ${formatManwonKo(l.monthlyRentManwon)}` : '';
    if (leasable > 0) {
      const rate = Math.round((l.leasedUnits / leasable) * 1000) / 10;
      out.push(`임차 ${l.leasedUnits}/${leasable}개 호실(${rate}%)${owner ? ` · 자가사용 ${owner}` : ''}${rent}`);
    }
  }
  if (f.landSqm && f.landSqm > 0) {
    const parcel = f.parcelCount && f.parcelCount > 1 ? `${f.parcelCount}필지 통합 ` : '';
    out.push(`${parcel}대지 ${fmtArea1(f.landSqm)}㎡${f.zoning ? ` · ${f.zoning}` : ''}`);
  }
  if (out.length < 3 && f.landPriceCagrPct != null && f.landPriceCagrPct > 0) {
    out.push(`개별공시지가 연평균 ${f.landPriceCagrPct}% 상승`);
  }
  if (out.length < 3 && f.completionYear) {
    const fl = floorsLabel(f);
    out.push(`${f.completionYear}년 준공${fl ? ` · ${fl}` : ''}`);
  }
  return out.slice(0, 3);
}

/**
 * 중개인 투자 포인트와 산출 수익률 간 충돌 검사.
 * 수익률(%) 언급이 산출된 현행/안정화 수익률과 >0.1%p 이상 차이 나면 제외하고 경고를 기록한다.
 */
function filterBrokerInvestmentPoints(
  rawPoints: string[] | undefined,
  facts: SummaryFacts,
  warnings: string[],
): string[] {
  if (!Array.isArray(rawPoints) || rawPoints.length === 0) return [];
  const validYields = [
    facts.currentYieldPct,
    facts.stabilizedYieldPct,
    facts.upside?.currentYieldPct,
    facts.upside?.stabilizedYieldPct,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);

  const accepted: string[] = [];
  for (const raw of rawPoints) {
    let cleaned = String(raw || '')
      .replace(RULE77_FORBIDDEN_RE, '법정 상한')
      .replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1')
      .replace(/^(?:[-•·*]+\s*|\d+[.)]\s+)/, '')
      .trim();
    if (!cleaned || FORBIDDEN_GUARANTEE_RE.test(cleaned)) continue;

    // 수익률 수치 언급 검사 (예: '수익률 3.1%로 상승', '기대수익률 3.1%')
    const yieldMatch = /(?:수익률|Cap\s*Rate)[^0-9%]{0,16}(\d+(?:\.\d+)?)\s*%/i.exec(cleaned)
      ?? /(\d+(?:\.\d+)?)\s*%\s*(?:수익률|로\s*상승)/.exec(cleaned);
    if (yieldMatch && validYields.length > 0) {
      const claimed = parseFloat(yieldMatch[1]);
      if (Number.isFinite(claimed)) {
        const matchesAny = validYields.some(vy => Math.abs(vy - claimed) <= 0.101);
        if (!matchesAny) {
          const refYield = facts.upside?.stabilizedYieldPct ?? facts.stabilizedYieldPct ?? validYields[validYields.length - 1];
          warnings.push(
            `[HIGHLIGHT-CONFLICT] 중개인 투자포인트 수익률(${claimed}%)이 산출 수익률(${fmtPct2(refYield)}%)과 불일치하여 제외`
          );
          continue;
        }
      }
    }
    accepted.push(cleaned);
  }
  return accepted;
}

/**
 * 실데이터 기반 요약 하이라이트 합성.
 * @param facts 검증된 사실 데이터
 * @param aiPoints (선택) AI/섹션 bullet — 템플릿·중복이 아니면 데이터 포인트가 3개 미만일 때 보충용
 */
export function buildSummaryHighlights(facts: SummaryFacts, aiPoints: string[] = []): SummaryHighlights {
  const warnings: string[] = [];
  const validBrokerPoints = filterBrokerInvestmentPoints(facts.brokerInvestmentPoints, facts, warnings);

  const isIncomeDefault =
    !facts.posture ||
    facts.posture === 'income';
  const hasValueAnchors = Boolean(facts.tenantQuality || facts.priceVsComps || facts.upside);

  let usedBrokerInput = false;
  const points: string[] = [];

  const pushUnique = (p: string | null | undefined, fromBroker = false, leadRef = ''): boolean => {
    if (!p) return false;
    const t = p.trim();
    if (!t || isBoilerplateHighlight(t)) return false;
    if (leadRef && isNearDuplicate(leadRef, t)) return false;
    if (points.some(x => isNearDuplicate(x, t))) return false;
    points.push(t);
    if (fromBroker) usedBrokerInput = true;
    return true;
  };

  if (isIncomeDefault && hasValueAnchors) {
    // R3: 3대 가치 중심 포인트 우선 합성 (우량 임차인 / 시세 대비 가격경쟁력 / 매입 후 전환 업사이드)
    const candidateLead = buildLeadSentence(facts, true);

    const tqText = pointTenantQuality(facts);
    if (tqText) {
      pushUnique(tqText, Boolean(facts.tenantQuality?.hasBrokerTenureNote), candidateLead);
    } else {
      pushUnique(pointLease(facts), false, candidateLead);
    }

    const pvcText = pointPriceVsComps(facts);
    if (pvcText) {
      pushUnique(pvcText, Boolean(facts.priceVsComps?.hasBrokerComps), candidateLead);
    } else if (!pushUnique(pointLeaseDiversification(facts), false, candidateLead)) {
      pushUnique(pointLand(facts), false, candidateLead);
    }

    const upText = pointUpside(facts);
    if (upText) {
      pushUnique(upText, Boolean(facts.upside?.hasBrokerInput), candidateLead);
    } else if (points.length < 3) {
      pushUnique(pointFar(facts), false, candidateLead);
    }

    for (const bp of validBrokerPoints) {
      if (points.length >= 3) break;
      pushUnique(bp, true, candidateLead);
    }

    let usedLocationFallback = false;
    if (points.length < 3) {
      const locText = pointLocation(facts);
      if (locText && !points.some(x => isNearDuplicate(x, locText))) {
        points.push(locText);
        usedLocationFallback = true;
      }
    }
    for (const ai of aiPoints) {
      if (points.length >= 3) break;
      const cleaned = String(ai || '').replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1').replace(/^(?:[-•·*]+\s*|\d+[.)]\s+)/, '');
      pushUnique(cleaned, false, candidateLead);
    }

    const finalLead = usedLocationFallback
      ? buildLeadSentence(facts, false)
      : candidateLead;

    const TODO_HIGHLIGHT_RE = /확인\s*필요|확인\s*중|공적장부|검증\s*필요|추후\s*(?:확인|안내)/;
    return {
      lead: sanitizeImCopyLexicon(finalLead),
      points: points
        .slice(0, 3)
        .map((p) => sanitizeImCopyLexicon(p))
        .filter((p) => !TODO_HIGHLIGHT_RE.test(p)),
      shortHighlights: buildShortHighlights(facts)
        .map((h) => sanitizeImCopyLexicon(h))
        .filter((h) => !TODO_HIGHLIGHT_RE.test(h)),
      hasBrokerInput: usedBrokerInput,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  const order: Array<(f: SummaryFacts) => string | null> = (() => {
    const isAllVacantIncome = Boolean(
      facts.lease &&
        facts.lease.totalUnits > 0 &&
        facts.lease.leasedUnits === 0 &&
        (facts.lease.ownerUseUnits ?? 0) === 0,
    );
    switch (facts.posture) {
      case 'owner_occupied':
        return facts.isV25 ? [pointSpace, pointLocation, pointLand, pointFar] : [pointLocation, pointSpace, pointLand, pointFar];
      case 'development': return [pointDevPlan, pointLocation, pointLand, pointFar, pointBuildingScale, pointLease];
      case 'operating':
        return facts.isV25
          ? [pointHotelOperating, pointHotelStructure, pointLocation, pointLand]
          : [pointHotelOperating, pointLocation, pointLand, pointLease, pointFar];
      case 'trading':
        return facts.isV25
          ? [pointPriceVsComps, pointLocation, pointTradingValueAdd, pointLand, pointLease, pointFar, pointBuildingScale]
          : [pointPriceVsComps, pointLocation, pointLand, pointLease, pointFar, pointBuildingScale];
      default:
        if (facts.isV25) {
          return isAllVacantIncome
            ? [pointAllVacantSuitability, pointLocation, pointLand, pointFar]
            : [pointLease, pointLocation, pointLeaseDiversification, pointLand, pointFar, pointBuildingScale];
        }
        return [pointLocation, pointLease, pointLand, pointFar, pointBuildingScale];
    }
  })();

  const lead = buildLead(facts, false);
  for (const gen of order) {
    if (points.length >= 3) break;
    pushUnique(gen(facts), gen === pointDevPlan, lead);
  }
  for (const bp of validBrokerPoints) {
    if (points.length >= 3) break;
    pushUnique(bp, true, lead);
  }
  for (const ai of aiPoints) {
    if (points.length >= 3) break;
    pushUnique(String(ai || '').replace(/\*\*([^\s*][^*]*?)\*\*/g, '$1').replace(/^(?:[-•·*]+\s*|\d+[.)]\s+)/, ''), false, lead);
  }

  const TODO_HIGHLIGHT_RE = /확인\s*필요|확인\s*중|공적장부|검증\s*필요|추후\s*(?:확인|안내)/;
  return {
    lead: sanitizeImCopyLexicon(lead),
    points: points
      .map((p) => sanitizeImCopyLexicon(p))
      .filter((p) => !TODO_HIGHLIGHT_RE.test(p)),
    shortHighlights: buildShortHighlights(facts)
      .map((h) => sanitizeImCopyLexicon(h))
      .filter((h) => !TODO_HIGHLIGHT_RE.test(h)),
    ...(usedBrokerInput ? { hasBrokerInput: true } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

// ─── doc.body → SummaryFacts 추출 (순수) ────────────────────────────────────
const num = (v: unknown): number | undefined => {
  if (v == null || v === '') return undefined;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
};
const pos = (v: unknown): number | undefined => {
  const n = num(v);
  return n != null && n > 0 ? n : undefined;
};

export function extractLeaseFacts(leases: unknown, ssot?: Record<string, any>): SummaryLeaseFacts | undefined {
  if (!Array.isArray(leases) || leases.length === 0) return undefined;
  const rows = (leases as Record<string, any>[]).filter(Boolean);
  if (rows.length === 0) return undefined;
  // 점유 SSOT — 자가사용은 임차로 세지 않고, 비임대(기계실·주차장 등) 행은 호실 수에서 제외
  const occ = summarizeLeaseOccupancy(rows);
  // 금액: 렌트롤 임대중 행 합 (A24 합계 행과 같은 모집단 — 공실·자가사용·비임대 제외)
  const incomeRows = rows.filter(r => !isNonLeasableLeaseRow(r) && resolveLeaseOccupancy(r) === '임대중');
  const sumRent = incomeRows.reduce((a, r) => a + (num(r.rent_manwon ?? r.monthly_rent_manwon) ?? 0), 0);
  const sumDep = incomeRows.reduce((a, r) => a + (num(r.deposit_manwon) ?? 0), 0);
  const ssotRentKrw = pos(ssot?.monthly_rent_total_krw);
  const ssotRent = ssotRentKrw ? Math.round(ssotRentKrw / 10000) : undefined;
  const ssotDep = pos(ssot?.total_deposit_manwon);
  // 렌트롤에 금액이 있으면 렌트롤이 SSOT. 바텀시트 합계는 렌트롤 금액이 비었을 때만 폴백.
  const monthlyRentManwon = sumRent > 0 ? sumRent : ssotRent;
  const depositManwon = sumRent > 0 ? (sumDep > 0 ? sumDep : undefined) : (ssotDep ?? (sumDep > 0 ? sumDep : undefined));
  const diff = (a?: number, b?: number) => (a && b ? Math.abs(a - b) / b : 0);
  const reconcileWarning = sumRent > 0 && (diff(ssotRent, sumRent) > 0.005 || diff(ssotDep, sumDep) > 0.005)
    ? `바텀시트 합계(월 ${ssotRent ?? '-'}만·보증금 ${ssotDep ?? '-'}만)와 렌트롤 합계(월 ${sumRent}만·보증금 ${sumDep}만)가 달라 렌트롤 기준으로 표기`
    : undefined;
  const expDates = incomeRows
    .map((r) => String(r.expiryDate ?? r.expiry_date ?? r.contract_end ?? r.lease_end ?? '').trim())
    .map((s) => s.match(/^(20\d{2})[.\-/]?(\d{2})?/))
    .filter((m): m is RegExpMatchArray => Boolean(m));
  const expYears = Array.from(new Set(expDates.map((m) => m[1]))).sort();
  let nearTermSentence = '';
  const asOfMatch = String(ssot?.as_of_date ?? '').trim().match(/^(20\d{2})[.\-/](\d{2})/);
  if (asOfMatch && incomeRows.length > 0) {
    const asOfMonths = Number(asOfMatch[1]) * 12 + Number(asOfMatch[2]);
    const ymCounts = new Map<string, number>();
    const ymRents = new Map<string, number>();
    for (const r of incomeRows) {
      const rawExp = String(r.expiryDate ?? r.expiry_date ?? r.contract_end ?? r.lease_end ?? '').trim();
      const m = rawExp.match(/^(20\d{2})[.\-/]?(\d{2})?/);
      if (!m || !m[2]) continue;
      const expMonths = Number(m[1]) * 12 + Number(m[2]);
      if (expMonths >= asOfMonths && expMonths - asOfMonths <= 2) {
        const key = `${m[1]}.${m[2]}`;
        ymCounts.set(key, (ymCounts.get(key) ?? 0) + 1);
        ymRents.set(key, (ymRents.get(key) ?? 0) + (num(r.rent_manwon ?? r.monthly_rent_manwon) ?? 0));
      }
    }
    if (ymCounts.size > 0) {
      const [earliestYm, earliestCnt] = Array.from(ymCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]))[0];
      const earliestRent = ymRents.get(earliestYm) ?? 0;
      if (earliestRent > 0 && sumRent > 0) {
        const sharePct = ((earliestRent / sumRent) * 100).toFixed(1);
        nearTermSentence = `다만 ${earliestYm} 만기 ${earliestCnt}건(월 ${Math.round(earliestRent).toLocaleString('ko-KR')}만 원·전체의 ${sharePct}%)이 기준일 후 곧 도래합니다.`;
      } else {
        nearTermSentence = `다만 ${earliestYm} 만기 ${earliestCnt}건이 기준일 후 곧 도래합니다.`;
      }
    }
  }
  const sortedRentsDesc = incomeRows
    .map((r) => num(r.rent_manwon ?? r.monthly_rent_manwon) ?? 0)
    .filter((v) => v > 0)
    .sort((a, b) => b - a);
  const top1SharePct =
    sumRent > 0 && sortedRentsDesc.length >= 2
      ? Math.round((sortedRentsDesc[0] / sumRent) * 1000) / 10
      : undefined;
  const top2SharePct =
    sumRent > 0 && sortedRentsDesc.length >= 2
      ? Math.round(((sortedRentsDesc[0] + sortedRentsDesc[1]) / sumRent) * 1000) / 10
      : undefined;
  const leasableRowsAll = rows.filter((r) => !isNonLeasableLeaseRow(r));
  const leasableAreaSqm = leasableRowsAll.reduce((a, r) => a + (num(r.area_sqm) ?? 0), 0);
  const vacantAreaSqm = leasableRowsAll
    .filter((r) => resolveLeaseOccupancy(r) === '공실')
    .reduce((a, r) => a + (num(r.area_sqm) ?? 0), 0);
  const expiryRangeLabel = expYears.length >= 2
    ? `${expYears[0]}~${expYears[expYears.length - 1]}년 분산`
    : undefined;
  return {
    totalUnits: occ.total,
    leasedUnits: occ.leased,
    ownerUseUnits: occ.ownerUse,
    vacantFloors: occ.vacantFloors,
    monthlyRentManwon,
    depositManwon,
    ...(top1SharePct != null ? { top1SharePct } : {}),
    ...(top2SharePct != null ? { top2SharePct } : {}),
    ...(leasableAreaSqm > 0 ? { leasableAreaSqm } : {}),
    ...(vacantAreaSqm > 0 ? { vacantAreaSqm } : {}),
    ...(expiryRangeLabel ? { expiryRangeLabel } : {}),
    ...(nearTermSentence ? { nearTermSentence } : {}),
    ...(reconcileWarning ? { reconcileWarning } : {}),
  };
}

const MEDICAL_TENANT_RE = /(의원|내과|외과|소아과|피부과|안과|이비인후과|정형외과|신경외과|산부인과|비뇨기과|정신건강|가정의학과|재활의학과|마취통증|치과|한의원|병원|약국|클리닉|메디컬|검진)/;
const CORP_ANCHOR_RE = /(은행|증권|보험|금융|스타벅스|올리브영|다이소|대기업|법인)/;

function cleanTenantName(raw: string): string {
  return String(raw || '')
    .replace(/\s*\([^)]*\)\s*/g, '')
    .trim();
}

function extractTenantQualityFacts(leases: unknown): SummaryTenantQualityFacts | undefined {
  if (!Array.isArray(leases) || leases.length === 0) return undefined;
  const rows = (leases as Record<string, any>[]).filter(Boolean);
  const incomeRows = rows.filter(r => !isNonLeasableLeaseRow(r) && resolveLeaseOccupancy(r) === '임대중');
  if (incomeRows.length === 0) return undefined;

  const totalRent = incomeRows.reduce((a, r) => a + (num(r.rent_manwon ?? r.monthly_rent_manwon) ?? 0), 0);
  if (totalRent <= 0) return undefined;

  let maxTenureYears: number | undefined;
  let hasBrokerTenureNote = false;
  for (const r of incomeRows) {
    const note = String(r.note ?? '');
    const m = /(?:임대|장기\s*임차|계약)?\s*(\d+)\s*년\s*(?:경과|차|이상|째|유지)/.exec(note);
    if (m) {
      const yrs = parseInt(m[1], 10);
      if (Number.isFinite(yrs) && yrs > 0 && (!maxTenureYears || yrs > maxTenureYears)) {
        maxTenureYears = yrs;
        hasBrokerTenureNote = true;
      }
    }
  }

  // 1) 병·의원·약국 의료 앵커 집계
  const medByTenant = new Map<string, number>();
  let medTotalRent = 0;
  for (const r of incomeRows) {
    const rawName = String(r.tenant_type ?? r.tenant_name ?? '').trim();
    if (!MEDICAL_TENANT_RE.test(rawName)) continue;
    const rent = num(r.rent_manwon ?? r.monthly_rent_manwon) ?? 0;
    if (rent <= 0) continue;
    medTotalRent += rent;
    const cname = cleanTenantName(rawName);
    if (cname) {
      medByTenant.set(cname, (medByTenant.get(cname) ?? 0) + rent);
    }
  }

  const medSharePct = Math.round((medTotalRent / totalRent) * 100);
  if (medSharePct >= 30 && medByTenant.size > 0 && ((maxTenureYears && maxTenureYears >= 5) || medByTenant.size >= 2)) {
    const sortedNames = Array.from(medByTenant.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
    return {
      anchorNames: sortedNames,
      anchorCategoryLabel: '의료 임차',
      rentSharePct: medSharePct,
      anchorRentManwon: Math.round(medTotalRent),
      ...(maxTenureYears ? { maxTenureYears } : {}),
      ...(hasBrokerTenureNote ? { hasBrokerTenureNote } : {}),
    };
  }

  // 2) 금융·우량 법인 앵커 집계 (장기 계약 동반 시)
  const corpByTenant = new Map<string, number>();
  let corpTotalRent = 0;
  for (const r of incomeRows) {
    const rawName = String(r.tenant_type ?? r.tenant_name ?? '').trim();
    if (!CORP_ANCHOR_RE.test(rawName)) continue;
    const rent = num(r.rent_manwon ?? r.monthly_rent_manwon) ?? 0;
    if (rent <= 0) continue;
    corpTotalRent += rent;
    const cname = cleanTenantName(rawName);
    if (cname) {
      corpByTenant.set(cname, (corpByTenant.get(cname) ?? 0) + rent);
    }
  }
  const corpSharePct = Math.round((corpTotalRent / totalRent) * 100);
  if (corpSharePct >= 35 && corpByTenant.size > 0 && maxTenureYears && maxTenureYears >= 5) {
    const sortedNames = Array.from(corpByTenant.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
    return {
      anchorNames: sortedNames,
      anchorCategoryLabel: '핵심 임차',
      rentSharePct: corpSharePct,
      anchorRentManwon: Math.round(corpTotalRent),
      maxTenureYears,
      hasBrokerTenureNote,
    };
  }

  return undefined;
}

function extractPriceVsCompsFacts(
  askingPriceManwon: number | undefined,
  landSqm: number | undefined,
  brokerExtras: Record<string, any> | undefined,
): SummaryPriceVsCompsFacts | undefined {
  if (!askingPriceManwon || askingPriceManwon <= 0 || !landSqm || landSqm <= 0) return undefined;
  const comps = Array.isArray(brokerExtras?.market_comps) ? brokerExtras!.market_comps : [];
  if (comps.length === 0) return undefined;

  const landPyeong = landSqm * 0.3025;
  if (landPyeong <= 0) return undefined;
  const subjectPerPyeong = Math.round(askingPriceManwon / landPyeong);

  const dealVals: number[] = [];
  const listingVals: number[] = [];
  for (const c of comps) {
    if (!c || typeof c !== 'object') continue;
    const direct = pos(c.land_price_per_pyeong_manwon ?? c.price_per_pyeong_manwon);
    const derived =
      !direct && pos(c.price_manwon) && pos(c.land_area_pyeong)
        ? Math.round(pos(c.price_manwon)! / pos(c.land_area_pyeong)!)
        : undefined;
    const val = direct ?? derived;
    if (val && val > 0) {
      if (c.kind === 'transaction' || c.kind === 'deal') dealVals.push(val);
      else listingVals.push(val);
    }
  }

  const useDeals = dealVals.length > 0;
  const selectedVals = useDeals ? dealVals : listingVals;
  if (selectedVals.length === 0) return undefined;
  const compsAvgManwon = Math.round(selectedVals.reduce((a, b) => a + b, 0) / selectedVals.length);
  if (compsAvgManwon <= subjectPerPyeong) return undefined;
  const rawDisc = (1 - subjectPerPyeong / compsAvgManwon) * 100;
  const discountPct = rawDisc < 10 ? Math.round(rawDisc * 10) / 10 : Math.round(rawDisc);
  if (discountPct <= 0) return undefined;

  const compsKindLabel = useDeals ? '인근 실거래 평균' : '인근 매물 평균';
  return {
    subjectLandPerPyeongManwon: subjectPerPyeong,
    compsAvgManwon,
    compsKindLabel,
    discountPct,
    hasBrokerComps: true,
  };
}

function extractUpsideFacts(
  body: Record<string, any>,
  askingPriceManwon: number | undefined,
  leaseFacts: SummaryLeaseFacts | undefined,
): { upside?: SummaryUpsideFacts; currentYieldPct?: number; stabilizedYieldPct?: number } {
  const yieldSet = buildYieldSetFromBody(body);
  const curRent = leaseFacts?.monthlyRentManwon ?? 0;
  const curDep = leaseFacts?.depositManwon ?? 0;
  const netAsk = askingPriceManwon && askingPriceManwon > curDep ? askingPriceManwon - curDep : undefined;
  const fallbackCurYield =
    netAsk && netAsk > 0 && curRent > 0
      ? Math.round(((curRent * 12) / netAsk) * 10000) / 100
      : undefined;
  const currentYieldPct =
    yieldSet.grossYieldNetOfDeposit != null
      ? Math.round(yieldSet.grossYieldNetOfDeposit * 100) / 100
      : fallbackCurYield;

  if (!currentYieldPct || currentYieldPct <= 0 || !askingPriceManwon || askingPriceManwon <= 0) {
    return { currentYieldPct };
  }

  const brokerExtras = body.broker_extras ?? {};
  const planText = String(brokerExtras.post_acquisition_plan ?? '').trim();
  const rows = Array.isArray(body.floor_leases) ? (body.floor_leases as Record<string, any>[]) : [];
  const ownerRows = rows.filter(r => r && !isNonLeasableLeaseRow(r) && resolveLeaseOccupancy(r) === '자가사용');
  const vacantRows = rows.filter(r => r && !isNonLeasableLeaseRow(r) && resolveLeaseOccupancy(r) === '공실');

  // 1) 중개인 매입 후 전환 계획(post_acquisition_plan) 내 '보증 X만 / 월 Y만' 파싱
  if (planText) {
    const convRe = /보증(?:금)?\s*([\d,]+)\s*만(?:원)?\s*[/·,]\s*월(?:세|임대료)?\s*([\d,]+)\s*만/g;
    let addedDep = 0;
    let addedRent = 0;
    let matchCount = 0;
    let m: RegExpExecArray | null;
    while ((m = convRe.exec(planText)) !== null) {
      const d = parseFloat(m[1].replace(/,/g, ''));
      const r = parseFloat(m[2].replace(/,/g, ''));
      if (Number.isFinite(d) && d >= 0 && Number.isFinite(r) && r > 0) {
        addedDep += d;
        addedRent += r;
        matchCount++;
      }
    }

    if (matchCount > 0 && addedRent > 0) {
      const stabNetAsk = askingPriceManwon - (curDep + addedDep);
      const stabAnnualRent = (curRent + addedRent) * 12;
      if (stabNetAsk > 0) {
        const stabilizedYieldPct = Math.round((stabAnnualRent / stabNetAsk) * 10000) / 100;
        const diffPctP = Math.round((stabilizedYieldPct - currentYieldPct) * 100) / 100;
        if (diffPctP > 0.05) {
          const ownerFloorNames = Array.from(
            new Set(ownerRows.map(r => String(r.floor || '').trim()).filter(Boolean))
          );
          const hasPartialFloor = ownerFloorNames.some(fl =>
            rows.some(r => String(r?.floor || '').trim() === fl && resolveLeaseOccupancy(r) === '임대중')
          );
          const targetFloorsLabel =
            ownerFloorNames.length > 0
              ? `${ownerFloorNames.join('·')}${hasPartialFloor ? ' 일부' : ''}`
              : undefined;
          return {
            currentYieldPct,
            stabilizedYieldPct,
            upside: {
              currentYieldPct,
              stabilizedYieldPct,
              diffPctP,
              targetFloorsLabel,
              hasOwnerUse: ownerRows.length > 0,
              hasVacant: vacantRows.length > 0,
              kind: 'broker_plan',
              hasBrokerInput: true,
            },
          };
        }
      }
    }
  }

  // 2) yieldSet.stabilized (broker_plan, market_rent 또는 target_rent 가정) 폴백 — reserve_excluded 제외
  const stab = yieldSet.stabilized;
  if (
    stab &&
    stab.value != null &&
    (stab.kind === 'broker_plan' || stab.kind === 'market_rent' || stab.kind === 'target_rent')
  ) {
    const stabilizedYieldPct = Math.round(stab.value * 100) / 100;
    const diffPctP = Math.round((stabilizedYieldPct - currentYieldPct) * 100) / 100;
    if (diffPctP > 0.05) {
      const targetFloors = Array.from(
        new Set([...ownerRows, ...vacantRows].map(r => String(r.floor || '').trim()).filter(Boolean))
      );
      return {
        currentYieldPct,
        stabilizedYieldPct,
        upside: {
          currentYieldPct,
          stabilizedYieldPct,
          diffPctP,
          targetFloorsLabel: targetFloors.length > 0 ? targetFloors.slice(0, 3).join('·') : undefined,
          hasOwnerUse: ownerRows.length > 0,
          hasVacant: vacantRows.length > 0,
          kind: stab.kind,
          hasBrokerInput: stab.kind === 'broker_plan' || stab.kind === 'target_rent',
        },
      };
    }
  }

  return { currentYieldPct };
}

export interface ExtractFactsInput {
  posture?: string;
  body?: Record<string, any>;
  building?: Record<string, any>;
  enrichment?: Record<string, any>;
  /** IMCore (있으면 physical 제원 보조 소스) */
  core?: Record<string, any> | null;
  /** 같은 덱 물건 개요 표의 [라벨, 값] 행 — 위 소스에 없을 때만 층수/용도지역 보조 파싱 */
  specRows?: Array<[string, string]>;
}

function fromSpecRows(rows: Array<[string, string]> | undefined) {
  const out: { above?: number; below?: number; zoning?: string } = {};
  for (const r of rows ?? []) {
    const k = String(r?.[0] ?? '').replace(/\s+/g, '');
    const v = String(r?.[1] ?? '');
    if (/층수|건축규모/.test(k)) {
      const a = v.match(/지상\s*(\d+)\s*층/);
      const b = v.match(/지하\s*(\d+)\s*층/);
      if (a) out.above = parseInt(a[1], 10);
      if (b) out.below = parseInt(b[1], 10);
    } else if (/용도지역|지역\/지구/.test(k) && v.trim() && v.trim() !== '-') {
      out.zoning = v.trim();
    }
  }
  return out;
}

export function extractSummaryFacts(input: ExtractFactsInput): SummaryFacts {
  const body = input.body ?? {};
  const ssot: Record<string, any> = body.ssot_summary ?? {};
  const hero: Record<string, any> = body.heroCard ?? {};
  const bldg: Record<string, any> = input.building ?? {};
  const enr: Record<string, any> = input.enrichment ?? body.enrichment ?? {};
  const br: Record<string, any> = enr.buildingRegister ?? {};
  const nbr = normalizeBuildingRegister(br); // 대장 키 별칭 단일 흡수 (grndFlrCnt/farPct/… → canonical)
  const lup: Record<string, any> = enr.landUsePlan ?? body.enrichment?.landUsePlan ?? {};
  const phys: Record<string, any> = input.core?.physical ?? {};
  const poi = enr.locationPoi ?? body.external_data?.locationPoi;
  const nearest = poi && !poi._isFallback ? poi.nearestStation : undefined;

  // 지하철 노선 병합기(resolveMergedStations) 우선 적용: 당산역 2호선 + 당산역 9호선 → 당산역(2·9호선)
  const mergedStations = poi && !poi._isFallback
    ? resolveMergedStations(poi, enr.landmarkPool ?? body.landmarkPool)
    : [];
  const primaryMerged = mergedStations[0];
  const st = primaryMerged
    ? {
        name: primaryMerged.baseName,
        line: formatLinesLabel(primaryMerged.lines) || undefined,
      }
    : parseStation(nearest?.name ?? ssot.station_name, nearest?.line ?? nearest?.lineName);

  const yrRaw = ssot.completion_year ?? hero.completionYear ?? bldg.built_year ?? phys.completionYear ?? nbr.useAprDay;
  const yr = yrRaw ? parseInt(String(yrRaw).slice(0, 4), 10) : NaN;
  const lph = enr.landPriceHistory ?? body.enrichment?.landPriceHistory;
  const parcels = Array.isArray(body.parcels) ? body.parcels : [];
  const str = (v: unknown): string | undefined => {
    const s = v == null ? '' : String(v).trim();
    return s && s !== '-' ? s : undefined;
  };
  const spec = fromSpecRows(input.specRows);
  const areas = resolveDisplayAreas({
    brokerLandSqm: pos(ssot.land_area_sqm ?? hero.landAreaM2 ?? bldg.land_area_sqm),
    brokerGfaSqm: pos(ssot.total_gross_area_sqm ?? hero.totalGrossAreaSqm ?? bldg.total_area_sqm),
    register: br,
  });

  // Claude T2-03 (R10): Always extract lease facts even on owner_occupied so buildings with active tenants
  // never falsely claim "단독 사옥용" in lead sentences.
  const lease = extractLeaseFacts(body.floor_leases, ssot);
  const askingPriceManwon = pos(ssot.asking_price_manwon ?? hero.asking_price_manwon ?? bldg.asking_price_manwon);
  const tenantQuality = input.posture === 'owner_occupied' ? undefined : extractTenantQualityFacts(body.floor_leases);
  const priceVsComps = extractPriceVsCompsFacts(askingPriceManwon, areas.landSqm, body.broker_extras);
  const { upside, currentYieldPct, stabilizedYieldPct } = extractUpsideFacts(body, askingPriceManwon, lease);
  const rawBrokerPoints = Array.isArray(body.broker_extras?.investment_points)
    ? body.broker_extras.investment_points.map((p: unknown) => String(p ?? '').trim()).filter(Boolean)
    : undefined;
  const devSpec = body.developmentSpec ?? {};
  const rawDevUse = str(devSpec.use ?? devSpec.targetUse);
  const DEV_USE_KO: Record<string, string> = {
    office: '업무시설(오피스)',
    officetel: '오피스텔',
    retail: '근린생활시설',
    mixed: '복합개발',
    residential: '주거시설',
    hotel: '숙박시설',
  };
  const devUseKo = rawDevUse ? (DEV_USE_KO[rawDevUse.toLowerCase()] ?? rawDevUse) : undefined;

  const hotelResolved =
    input.posture === 'operating' ? resolveHotelOperating(body, bldg) : null;
  const hasHotelData = Boolean(
    hotelResolved &&
      (hotelResolved.total_rooms ||
        hotelResolved.adr_krw ||
        hotelResolved.occupancy_rate_pct != null ||
        hotelResolved.revpar_krw ||
        hotelResolved.operator_name),
  );

  const hasUnresolvedLedgerConflict = Boolean(
    body.ledger_conflict_candidate ||
      body.ledgerConflictCandidate ||
      ssot.ledger_conflict_candidate ||
      ssot.ledgerConflictCandidate,
  );
  const rawAssetTypeForLead = ssot.asset_type ?? bldg.asset_type ?? hero.assetType;
  const resolvedAssetTypeForLead =
    (hasUnresolvedLedgerConflict || (!nbr.mainPurpose && !ssot.main_purpose)) &&
    (!rawAssetTypeForLead || /^근린생활시설$|^근생$|^기타$|^미분류$/.test(String(rawAssetTypeForLead).trim()))
      ? '빌딩'
      : rawAssetTypeForLead;

  return {
    isV25: resolveBasicImLayoutProfile(body) === 'v2.5',
    isBlind: Boolean(body.blind || body.is_blind),
    posture: input.posture,
    assetType: resolvedAssetTypeForLead,
    areaSignal: bldg.area_signal ?? ssot.area_signal ?? hero.areaSignal,
    stationName: st.name,
    stationLine: st.line,
    stationWalkMin:
      primaryMerged?.walkMinutes ??
      ((primaryMerged?.distanceM ?? pos(nearest?.distanceM))
        ? walkMinutesOf(Number(primaryMerged?.distanceM ?? nearest?.distanceM))
        : pos(nearest?.walkMinutes ?? ssot.station_walk_min)),
    stationDistanceM: primaryMerged?.distanceM ?? pos(nearest?.distanceM),
    roadCondition: str(ssot.road_condition) ?? str(bldg.road_condition) ?? str(lup.roadAccess) ?? str(phys.roadAccess),
    zoning: str(ssot.zoning) ?? str(ssot.zone_type) ?? str(lup.zoningDistrict) ?? str(phys.zoning) ?? str(br.useZone) ?? str(bldg.use_zone) ?? spec.zoning,
    completionYear: Number.isFinite(yr) && yr > 1900 ? yr : undefined,
    floorsAbove: pos(ssot.floors_above ?? hero.floorsAbove ?? bldg.floors_above ?? phys.floorsAbove ?? nbr.floorsAbove ?? spec.above),
    floorsBelow: pos(ssot.floors_below ?? hero.floorsBelow ?? bldg.floors_below ?? phys.floorsBelow ?? nbr.floorsBelow ?? spec.below),
    gfaSqm: areas.gfaSqm,
    landSqm: areas.landSqm,
    parcelCount: pos(ssot.parcel_count) ?? (parcels.length > 0 ? parcels.length : undefined),
    farPct: pos(ssot.far_pct ?? nbr.vlRat),
    bcrPct: pos(ssot.bcr_pct ?? nbr.bcRat),
    maxFarPct: verifiedLegalLimitsFromSsot(ssot).farMax ?? verifiedLegalLimits(lup).farMax,
    devTargetScalePyeong: pos(devSpec.targetScalePyeong ?? devSpec.targetScalePyung ?? bldg.layers?.planned_floor_area_pyung),
    devMaxFarPct: pos(devSpec.maxFAR ?? devSpec.maxFarPct),
    devUse: devUseKo,
    lease,
    landPriceCagrPct: (() => {
      const lphM = computeDisplayedLandPriceMetrics(lph, { maxYears: 10 });
      if (lphM.recent5CagrPct !== null && lphM.recent5CagrPct < 0) return undefined;
      return lphM.fullSpanCagrPct ?? num(lph?.cagrPct);
    })(),
    landPriceYears: Array.isArray(lph?.history) && lph.history.length >= 2 ? lph.history.length - 1 : undefined,
    isSyntheticLandPrice: lph?.source === 'synthetic_sample',
    ...(hasHotelData && hotelResolved
      ? {
          hotelOperating: {
            totalRooms: hotelResolved.total_rooms,
            adrKrw: hotelResolved.adr_krw,
            occPct: hotelResolved.occupancy_rate_pct,
            revparKrw: hotelResolved.revpar_krw,
            gopMarginPct: hotelResolved.gop_margin_pct,
            annualRevenueKrw: hotelResolved.annual_revenue_krw,
            annualGopKrw: hotelResolved.annual_gop_krw,
            operatorName: hotelResolved.operator_name,
            roomMixNote: str(body.broker_extras?.room_mix_note),
            lastRenovationYear: pos(body.broker_extras?.last_renovation_year),
            contractRemainingNote: str(body.broker_extras?.management_contract_remaining),
          },
        }
      : {}),
    ...(tenantQuality ? { tenantQuality } : {}),
    ...(priceVsComps ? { priceVsComps } : {}),
    ...(upside ? { upside } : {}),
    ...(currentYieldPct != null ? { currentYieldPct } : {}),
    ...(stabilizedYieldPct != null ? { stabilizedYieldPct } : {}),
    ...(rawBrokerPoints && rawBrokerPoints.length > 0 ? { brokerInvestmentPoints: rawBrokerPoints } : {}),
  };
}
