import type { SectionData } from './binder-types';
import type { QuickGenerateRentRollRow } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
import { isVacantLeaseRow, parseFlexibleLeaseAmountManwon, resolveLeaseOccupancy } from '../../lease-vacancy';
import { resolveAreaInputUnit, type AreaInputUnit } from '../../rentroll-meta';
import { splitFloorAndUnit } from '../../floor-unit-resolver';
import {
  formatLeaseAreaFromRow,
  leaseAreaHeader,
  stackingAreaSuffix,
} from './lease-area-format';

/**
 * 면적 표기 SSOT(1자리, 레거시): ㎡ 소수 1자리 + 천 단위 구분 (예: 2490.3 → '2,490.3')
 * 렌트롤 표·스태킹 라벨의 임대면적은 v1.5 §9.1 에 따라 `lease-area-format.formatLeaseArea`(입력 단위·소수 2자리)를 쓴다.
 * 이 함수는 레거시 스태킹 데이터(층별 ㎡ 면적) 폴백 전용.
 */
export function formatAreaSqm(v: number): string {
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
/** '1,234.5 (373.4평)' → 1234.5 (첫 숫자 토큰). 숫자가 없으면 0 */
export function parseLeadingNumber(cell: unknown): number {
  const m = String(cell ?? '').match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!m) return 0;
  const n = parseFloat(m[0].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** '공실', '(공실)', '[공실]' 등 공실 표식 문자열 */
const VACANT_MARK = /^[\s(（[]*공실[\s)）\]]*$/;

/** 0→A, 1→B … 25→Z, 26→AA */
export function maskLetter(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** 임차인 마스킹 라벨 판정 ('임차인 A', '임차인 B' …) */
export const MASKED_TENANT_RE = /^임차인\s*[A-Z]{1,2}$/;

/**
 * 렌트롤 임차인/용도 해석 (Rule 4 비중복 렌더링 · Rule 34 무날조 · D6)
 * - 용도: use / tenant_type / business_type(업종) 을 **항상** 표시 (공실 제외)
 * - 임차인: 상호(tenant_name)가 있을 때만 상호. 없으면 마스킹 라벨 '임차인 A/B/C…' (opts.maskSeq 로 행별 번호) —
 *   업종 문자열을 임차인 칸에 쓰지 않는다. 상호가 업종/용도와 같은 문자열이면 상호가 아니라 업종이므로 마스킹.
 * - 상호 없이 '카페(스타벅스)'처럼 업종(상호) 결합 문자열만 있으면 입력 문자열을 그대로 분해
 * - 공실: 임차인 '공실', 용도는 명시적 use 값이 있을 때만 (공실 표식 반복 금지)
 */
export function resolveTenantAndUse(
  l: {
    tenant_name?: unknown;
    tenant?: unknown;
    tenant_type?: unknown;
    use?: unknown;
    business_type?: unknown;
    is_vacant?: unknown;
    // 점유 상태 SSOT(lease-vacancy) 판정용 — 있으면 사용
    status?: unknown;
    lease_state?: unknown;
    note?: unknown;
    lease_start?: unknown;
    lease_end?: unknown;
  },
  opts: { maskSeq?: number } = {},
): { tenant: string; use: string; isVacant: boolean; isMasked: boolean } {
  void opts;
  const clean = (v: unknown) => (v == null ? '' : String(v).trim());
  let name = clean(l.tenant_name) || clean(l.tenant);
  let explicitUse = clean(l.use);
  let biz = clean(l.tenant_type) || clean(l.business_type);
  const slashSource = [name, explicitUse, biz].find((s) => /\s+\/\s+/.test(s));
  if (slashSource && (!name || name === slashSource)) {
    const [leftPart, ...rightParts] = slashSource.split(/\s+\/\s+/);
    const rightJoined = rightParts.join(' / ').trim();
    if (leftPart.trim() && rightJoined) {
      name = leftPart.trim();
      if (!explicitUse || explicitUse === slashSource) explicitUse = rightJoined;
      if (!biz || biz === slashSource) biz = rightJoined;
    }
  }
  if (name) {
    const stripTenantPrefix = (val: string) => {
      if (!val || !/\s+\/\s+/.test(val)) return val;
      const [left, ...rest] = val.split(/\s+\/\s+/);
      const rightJoined = rest.join(' / ').trim();
      return left.trim() === name && rightJoined ? rightJoined : val;
    };
    explicitUse = stripTenantPrefix(explicitUse);
    biz = stripTenantPrefix(biz);
  }
  // is_vacant 플래그는 점유 상태 SSOT 로 검증 — 자가사용·통합계약 후행(월세 0 추정)을 '공실'로 표기하지 않는다
  const isVacant = (l.is_vacant === true && isVacantLeaseRow(l as Record<string, any>))
    || VACANT_MARK.test(name) || VACANT_MARK.test(biz)
    || (!!name && name.includes('공실'));

  if (isVacant) {
    const use = explicitUse && !VACANT_MARK.test(explicitUse) ? explicitUse : '-';
    return { tenant: '공실', use, isVacant: true, isMasked: false };
  }

  if (biz) {
    const m = biz.match(/^(.+?)\s*[（(]\s*([^()（）]+?)\s*[)）]$/);
    if (m) {
      if (!name) {
        biz = m[1].trim();
        name = m[2].trim();
      } else if (name === m[2].trim()) {
        biz = m[1].trim();
      }
    }
  }

  // 상호가 업종/용도와 동일한 문자열이면(입력에 상호/업종 구분이 없음) 임차인 칸에 입력 그대로 표기한다.
  // IM 은 실제 임차인명 정책(오너 결정 2026-10) — 'A/B/C' 마스킹 금지. 용도 칸은 구분되는 업종이 있을 때만, 없으면 '-' (비중복 렌더링).
  if (name && (name === biz || name === explicitUse)) {
    const distinct = [explicitUse, biz].find((v) => v && v !== name && !VACANT_MARK.test(v));
    return { tenant: name, use: distinct ?? '-', isVacant: false, isMasked: false };
  }

  const useCandidate = explicitUse || biz;
  const use = useCandidate && !VACANT_MARK.test(useCandidate) ? useCandidate : '-';
  // Claude T2-05 (R10): Handle 자가사용 BEFORE returning `if (name)` so `5F | 자가사용 | 임대 중` never leaks `'임대 중'`!
  const isOwnerUseRow =
    /^자가\s*사용?$/.test(name) ||
    /^자가\s*사용?$/.test(useCandidate) ||
    l.status === 'owner' ||
    l.status === 'owner_use' ||
    l.status === 'owner_occupied' ||
    l.lease_state === '자가사용' ||
    resolveLeaseOccupancy(l as Record<string, any>) === '자가사용';
  if (isOwnerUseRow) {
    const cleanOwnerUse =
      !use || use === '-' || /^(?:자가\s*사용?|임대\s*중|임차\s*중|소유주\s*자가\s*사용|직접\s*사용)$/.test(use)
        ? '-'
        : use;
    return { tenant: '자가사용', use: cleanOwnerUse, isVacant: false, isMasked: false };
  }
  if (l.status === 'unconfirmed' || l.lease_state === '미확인') {
    return { tenant: '미확인', use: use && use !== '-' && !/^임대\s*중$/.test(use) ? use : '-', isVacant: false, isMasked: false };
  }
  if (name) return { tenant: name, use, isVacant: false, isMasked: false };
  // 상호가 비어 있고 공실·자가사용이 아닌 경우: 업종(useCandidate)을 임차인 칸에 표기하고 용도 칸은 '-' (임차인 A~Z 마스킹 금지)
  if (useCandidate && !VACANT_MARK.test(useCandidate) && useCandidate !== '-') {
    return { tenant: useCandidate, use: '-', isVacant: false, isMasked: false };
  }
  return { tenant: '-', use: '-', isVacant: false, isMasked: false };
}

/**
 * v1.4/1.5 행 단위 입력(AA 렌트프리 잔여·AB 입금 확인)에서 만든 비고 조각 — 값이 없으면 []. 날조 금지.
 *  - '렌트프리 N개월' (rent_free_months > 0)
 *  - '입금 연체' / '입금 미확인' (payment_status 가 '연체'/'미확인'. '정상'·null·그 외는 생략)
 * 공실·자가사용 행에는 붙이지 않는다. 중개인 비고에 이미 같은 사실이 있으면 중복 표기하지 않는다 (Rule 4).
 */
export function resolveLeaseFlags(
  l: { rent_free_months?: unknown; rentFreeMonths?: unknown; payment_status?: unknown; lease_state?: unknown; is_vacant?: unknown },
  existingNote = '',
): string[] {
  const state = l.lease_state == null ? '' : String(l.lease_state).trim();
  if (l.is_vacant === true || state === '공실' || state === '자가사용') return [];
  const flags: string[] = [];
  const months = Number(l.rent_free_months ?? l.rentFreeMonths);
  if (Number.isFinite(months) && months > 0 && !/렌트\s*프리|무상\s*임대/.test(existingNote)) {
    flags.push(`렌트프리 ${Math.round(months)}개월`);
  }
  const pay = l.payment_status == null ? '' : String(l.payment_status).trim();
  if (pay === '연체' && !/입금.*연체|연체/.test(existingNote)) flags.push('입금 연체');
  else if (pay === '미확인' && !/입금.*미확인/.test(existingNote)) flags.push('입금 미확인');
  return flags;
}

/**
 * 렌트롤 비고 (D6) — 입력 필드(비고/임대상태/갱신요구권)에서만 구성. 입력이 없으면 ''(날조 금지).
 * v1.5: 렌트프리 잔여·입금 상태 계산 사실(`resolveLeaseFlags`)을 뒤에 붙인다. `includeFlags:false` 는 공통 비고 추출용
 * (행별 사실이 '공통 비고'로 오인되어 각주로 빠지지 않도록 별도 취급).
 */
export function resolveLeaseNote(l: {
  note?: unknown;
  lease_state?: unknown;
  renewal_exercised?: unknown;
  is_vacant?: unknown;
  rent_free_months?: unknown;
  payment_status?: unknown;
}, opts: { includeFlags?: boolean } = {}): string {
  const clean = (v: unknown) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
  const parts: string[] = [];
  const note = clean(l.note);
  if (note && note !== '-' && !VACANT_MARK.test(note)) parts.push(note);
  const state = clean(l.lease_state);
  if (state === '자가사용' && !parts.some((p) => p.includes('자가'))) parts.push('자가사용');
  if (state === '전세' && !parts.some((p) => p.includes('전세'))) parts.push('전세');
  if (clean(l.renewal_exercised) === '있음') parts.push('갱신요구권 행사');
  if (opts.includeFlags !== false) parts.push(...resolveLeaseFlags(l, parts.join(' ')));
  return parts.join(' · ');
}

/**
 * 호실 비고 중 3개 이상 호실에 동일하게 반복되고 비고가 있는 행의 절반 이상을 차지하는 문장을 공통 비고로 분리한다.
 * (예: 전 호실 '후불, 말일 납부' → 표 열에서 제거, 각주 1회 표기). 고유 비고는 열에 유지. 값은 입력 그대로 (재작성 없음).
 */
export function extractCommonLeaseNote(notes: string[]): { common: string; notes: string[] } {
  const commons: string[] = [];
  let cur = notes;
  // 1단계: 노트 전체가 여러 호실에 동일 반복
  const counts = new Map<string, number>();
  for (const n of cur) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  const withNote = cur.filter(Boolean).length;
  let best = ''; let bestN = 0;
  for (const [n, c] of counts) if (c > bestN) { best = n; bestN = c; }
  if (best && bestN >= 3 && bestN * 2 >= withNote) {
    commons.push(best);
    cur = cur.map(n => (n === best ? '' : n));
  }
  // 2단계: 2개 이상 호실의 노트에 반복되는 '문장'(8자 이상, 예: 분할임대 면적 안분 안내)은 공통 각주로 1회만
  const split = (n: string) => n.split(/(?<=[.。])\s+/).map(s => s.trim()).filter(Boolean);
  const sentCount = new Map<string, number>();
  for (const n of cur) for (const s of new Set(split(n))) if (s.length >= 8) sentCount.set(s, (sentCount.get(s) ?? 0) + 1);
  const repeated = [...sentCount.entries()].filter(([, c]) => c >= 2).map(([s]) => s);
  if (repeated.length > 0) {
    cur = cur.map(n => (n ? split(n).filter(s => !repeated.includes(s)).join(' ').trim() : n));
    commons.push(...repeated);
  }
  if (commons.length === 0) return { common: '', notes };
  return { common: commons.join(' · '), notes: cur };
}

/**
 * A24 렌트롤 테이블 바인딩 (lease_status 섹션 처리 중 호출)
 * 1) floor_leases 기반 층별 상세 테이블 (Basic: 10열 / Pro: 7열)
 * 2) floor_leases·마크다운 표가 모두 없을 때 ssot_summary 기반 요약 합성
 */
export function normalizeLeaseExpiryDisplay(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s === '-') return '-';
  const full = s.match(/^(\d{2}|\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (full) {
    const yy = full[1].length === 2 ? `20${full[1]}` : full[1];
    return `${yy}.${full[2].padStart(2, '0')}.${full[3].padStart(2, '0')}`;
  }
  const ym = s.match(/^(\d{2}|\d{4})[-./](\d{1,2})$/);
  if (ym) {
    const yy = ym[1].length === 2 ? `20${ym[1]}` : ym[1];
    return `${yy}.${ym[2].padStart(2, '0')}`;
  }
  return s;
}

const PURE_FLOOR_TOKEN_RE =
  /^(?:B\s*\d{1,2}|지하\s*\d{1,2}\s*층?|\d{1,2}\s*(?:F|층)?)(?:\s*[~～\-–]\s*(?:B\s*\d{1,2}|지하\s*\d{1,2}\s*층?|\d{1,2}\s*(?:F|층)?))?\s*(?:F|층)?$/i;

function canonFloorToken(s: string): string {
  return s
    .replace(/\s+/g, '')
    .replace(/지하(\d+)층?/gi, 'B$1')
    .replace(/(\d+)(?:F|층)/gi, '$1F')
    .replace(/[～–\-]/g, '~')
    .toUpperCase();
}

function normalizeRangeFloorUnit(label: string): string {
  return label.replace(/^(\d+)\s*F\s*[~～\-–]\s*(\d+)\s*(?:F|층)$/i, '$1~$2층');
}

function mergeFloorAndUnitLabel(flr: string, unit: string): string {
  if (!flr) return normalizeRangeFloorUnit(unit || '-');
  if (!unit || flr.includes(unit)) return normalizeRangeFloorUnit(flr);
  if (PURE_FLOOR_TOKEN_RE.test(flr) && PURE_FLOOR_TOKEN_RE.test(unit) && /(?:F|층)$/i.test(unit)) {
    const cf = canonFloorToken(flr);
    const cu = canonFloorToken(unit);
    if (cf === cu) {
      return normalizeRangeFloorUnit(/층$/.test(unit) ? unit : flr);
    }
    if (cu.includes('~') && cu.startsWith(`${cf.replace(/F$/, '')}~`)) {
      return normalizeRangeFloorUnit(unit);
    }
    if (cf.includes('~') && cf.startsWith(`${cu.replace(/F$/, '')}~`)) {
      return normalizeRangeFloorUnit(/층$/.test(flr) ? flr : flr.replace(/F$/i, '층'));
    }
  }
  return `${flr} ${unit}`;
}

export function bindRentRollTable(
  doc: { body: Record<string, any> },
  cleanMarkdown: string,
  result: Record<string, SectionData>,
): void {
  // ─── A24 rentRoll: floor_leases 기반 층별 상세 테이블 직접 빌드 (ssot_summary 합성보다 우선) ───
  const floorLeases: QuickGenerateRentRollRow[] = (doc.body?.floor_leases ?? []).filter(Boolean);
  if (floorLeases.length > 0 && result['rentRoll']) {
    const isBasicPreset =
      doc.body?.preset === 'credeal_basic' ||
      doc.body?.tier === 'basic' ||
      (!doc.body?.preset && doc.body?.tier !== 'pro');
    // v1.5 §9.1: 렌트롤 표 면적은 입력 단위(G9 → body.rent_roll_meta.area_input_unit, 없으면 sqm)로 표기. 계산 정본은 ㎡.
    const areaUnit: AreaInputUnit = resolveAreaInputUnit(doc.body?.rent_roll_meta);
    (result['rentRoll'] as any).areaInputUnit = areaUnit;
    // D6: 비고 열은 입력(비고/임대상태/갱신요구권)이 하나라도 있을 때만 11번째 열로 추가 (없으면 기존 10열 — 빈 열 금지)
    // 공통 비고 추출은 중개인 입력 문장만 대상 — 행별 계산 사실(렌트프리·입금 상태)은 공통 각주로 빠지지 않게 분리했다가 되붙인다.
    const rawLeaseNotes: string[] = floorLeases.map((l: any) => resolveLeaseNote(l, { includeFlags: false }));
    // 대다수 호실에 같은 문장이 반복되는 공통 비고는 표 열이 아닌 각주로 (Rule 4: 같은 문장 중복 렌더 금지)
    const { common: commonLeaseNote, notes: baseLeaseNotes } = isBasicPreset
      ? extractCommonLeaseNote(rawLeaseNotes)
      : { common: '', notes: rawLeaseNotes };
    if (commonLeaseNote) (result['rentRoll'] as any).commonNote = commonLeaseNote;
    const leaseNotes: string[] = isBasicPreset
      ? floorLeases.map((l: any, i: number) => [baseLeaseNotes[i], ...resolveLeaseFlags(l, `${baseLeaseNotes[i]} ${commonLeaseNote}`)].filter(Boolean).join(' · '))
      : baseLeaseNotes;
    const hasNoteCol = isBasicPreset && leaseNotes.some(Boolean);
    const rrHeaders = isBasicPreset
      ? ['층', '임차인', '용도', leaseAreaHeader('lease', areaUnit), leaseAreaHeader('exclusive', areaUnit), '보증금', '월임대료', '관리비', '월합계', '만기일', ...(hasNoteCol ? ['비고'] : [])]
      : ['호실', '업종', '면적', '보증금', '월세', '관리비', '만기일'];
    const toAmountNum = (v: any): number => {
      if (v == null || v === '') return NaN;
      if (typeof v === 'number') return v;
      const s = String(v).trim();
      if (!/\d/.test(s)) return NaN;
      return parseFlexibleLeaseAmountManwon(s);
    };
    const isFinitePos = (v: any) => {
      const n = toAmountNum(v);
      return Number.isFinite(n) && n > 0;
    };

    // 통합계약(계약그룹): 금액은 대표 행에만 기입하므로, 같은 그룹의 금액 없는 행은 '〃'(위와 동일 계약)로 표기해 공란 오독을 막는다.
    // 합계는 '〃' 셀을 숫자로 읽지 않으므로 대표 행 금액만 합산된다 (중복 집계 없음).
    const USE_CATEGORY_GROUP_RE = /^(\(통합계약.*\)|근린생활(시설)?|근생|제?[12]종근린생활(시설)?|상가|상업(시설)?|주거(시설|용)?|주택|업무(시설|용)?|오피스|오피스텔|단독(계약)?|개별(계약)?|-|없음|해당없음)$/i;
    const rawGroupStr = (l: any) => String(l?.contract_group ?? '').trim();
    const groupKey = (l: any) => {
      const g = rawGroupStr(l);
      return !g || USE_CATEGORY_GROUP_RE.test(g.replace(/\s+/g, '')) ? '' : g;
    };
    const groupsWithAmount = new Set<string>(
      floorLeases
        .filter((l: any) => groupKey(l) && (isFinitePos(l.deposit_manwon ?? l.depositManwon) || isFinitePos(l.rent_manwon ?? l.monthly_rent_manwon ?? l.monthlyRentManwon)))
        .map(groupKey),
    );

    const rawPhysicalLeases = floorLeases.filter((l: any) => {
      const fl = String(l?.floor ?? '').trim();
      const un = String(l?.unit_label ?? l?.unit ?? '').trim();
      const us = String(l?.use ?? l?.tenant_type ?? '').trim();
      return !(
        /^(?:전층\s*합계|건물\s*전체|임대\s*합계|전세\s*합계|합계|총계|소계|전체\s*합계|확인분\s*합계|전층)$/.test(fl) ||
        un === '건물 전체' ||
        /^(?:임대|전세|전층|확인분)\s*합계$/.test(us)
      );
    });
    const effectiveFloorLeases = rawPhysicalLeases.length > 0 ? rawPhysicalLeases : floorLeases;

    let maskSeq = 0; // 상호 미기재 임차인 마스킹 라벨 순번 (임차인 A, B, C …)
    const rrRows = effectiveFloorLeases.map((l: any, rowIdx: number) => {
      const rawFlr = String(l.floor || '').trim();
      const rawUnit = String(l.unit_label || l.unit || '').trim();
      const resolvedFlr = splitFloorAndUnit(rawFlr || rawUnit, rawFlr ? rawUnit : undefined);
      const hasExplicitFloorPrefix = /^(B\d{1,2}(?:F)?(?:\s*[~,\-–]\s*\d{1,2})?(?:F|층)?(?!\d)|지하\s*\d{1,2}(?:\s*[~,\-–]\s*\d{1,2})?\s*층|지상|\d{1,2}(?:F|층)?(?:\s*[~,\-–]\s*\d{1,2})?\s*(?:F|층)|옥탑|옥상|RF|PH)/i.test(rawFlr);
      const floor = (!hasExplicitFloorPrefix && resolvedFlr.unitLabel && resolvedFlr.floor !== '-')
        ? resolvedFlr.combinedLabel
        : mergeFloorAndUnitLabel(rawFlr, rawUnit);
      // Pro(7열 '면적' 칼럼): 입력 단위 단일 값 + 단위 꼬리표 ('209.60㎡' / '63.40평'). 면적이 없으면 '-'
      const proArea = formatLeaseAreaFromRow({ sqm: l.area_sqm, pyeong: l.area_pyeong }, areaUnit);
      const areaPyeong = proArea === '-' ? '-' : `${proArea}${stackingAreaSuffix(areaUnit)}`;
      // Pro(7열 '업종' 칼럼)은 기존 표기 유지
      const tenant = l.tenant_name || l.tenant || (l.is_vacant ? '공실' : (l.tenant_type || '-'));
      // Basic(10~11열): 용도(업종)는 항상 표기, 임차인은 상호 또는 마스킹 라벨 (D6)
      const probeParty = resolveTenantAndUse(l);
      const basicParty = probeParty.isMasked ? resolveTenantAndUse(l, { maskSeq: maskSeq++ }) : probeParty;
      const rawDep = l.deposit_manwon ?? l.depositManwon;
      const rawRent = l.rent_manwon ?? l.monthly_rent_manwon ?? l.monthlyRentManwon;
      const rawMgmt =
        l.mgmt_fee_manwon ??
        l.maintenance_fee_manwon ??
        l.managementFeeManwon ??
        l.maintenanceManwon;
      const isJeonseRow = l.status === 'jeonse' || l.lease_state === '전세';
      const isUnconfirmedRow =
        l.status === 'unconfirmed' ||
        /미확인/.test(String(l.lease_state ?? '')) ||
        /미확인/.test(String(l.tenant_name ?? l.tenantName ?? l.tenant ?? '')) ||
        /임대\s*(?:여부|현황)\s*미확인/.test(String(l.note ?? l.memo ?? ''));
      // 공실·자가사용 행의 0원, 또는 임대중이나 보증금·월임대료·관리비가 전부 0(미기재 기본값)인 행은 확정 0원 계약이 아니므로 '-' (0 날조 표기 방지)
      const hasAnyPositiveAmount =
        isFinitePos(rawDep) || isFinitePos(rawRent) || isFinitePos(rawMgmt);
      const isSelfUseRow =
        l.lease_state === '자가사용' || resolveLeaseOccupancy(l) === '자가사용';
      const suppressZeroAmount = basicParty.isVacant || isSelfUseRow || !hasAnyPositiveAmount;
      const amountCell = (v: any) => {
        const n = toAmountNum(v);
        return Number.isFinite(n) && n >= 0 && !(suppressZeroAmount && n === 0)
          ? `${n.toLocaleString()}`
          : '-';
      };
      const isDepMissing = l.depositInputState === 'missing' || !isFinitePos(rawDep);
      const isRentMissing = l.monthlyRentInputState === 'missing' || !isFinitePos(rawRent);
      const isMgmtMissing = !isFinitePos(rawMgmt);
      const deposit = isUnconfirmedRow && isDepMissing ? '미확인' : amountCell(rawDep);
      const rent = isJeonseRow
        ? '0 (전세)'
        : isUnconfirmedRow && isRentMissing
          ? '미확인'
          : amountCell(rawRent);
      const noteForMgmt = String(l.note ?? l.memo ?? '');
      const isMgmtSeparateUnknown =
        isMgmtMissing &&
        !basicParty.isVacant &&
        !isSelfUseRow &&
        (/(?:관리비\s*별도|별도\s*관리비|실비\s*정산)/.test(noteForMgmt) ||
          l.maintenanceInputState === 'separate_unknown' ||
          l.maintenance_separate_unknown === true);
      const isMgmtExplicitZero =
        Boolean(l.maintenanceExplicitZero) ||
        /관리비\s*(?:없음|0\s*원|포함|무료)/.test(noteForMgmt);
      const mgmt = isUnconfirmedRow && isMgmtMissing
        ? '미확인'
        : isMgmtSeparateUnknown
          ? '별도(미확인)'
          : isMgmtMissing && !isMgmtExplicitZero
            ? '-'
            : amountCell(rawMgmt);
      const rentN = toAmountNum(rawRent) || 0;
      const mgmtN = toAmountNum(rawMgmt) || 0;
      const totalMonthRaw = isJeonseRow
        ? (mgmtN > 0 ? mgmtN.toLocaleString() : '0 (전세)')
        : isUnconfirmedRow && isRentMissing && mgmtN === 0
          ? '미확인'
          : (rentN + mgmtN) > 0
            ? (rentN + mgmtN).toLocaleString()
            : (rent !== '-' ? rent : '-');
      const isVacantOrSelfUse = basicParty.isVacant || l.is_vacant === true || l.lease_state === '공실' || l.lease_state === '자가사용' || resolveLeaseOccupancy(l) !== '임대중';
      const isGroupFollower = !isVacantOrSelfUse && !!groupKey(l) && groupsWithAmount.has(groupKey(l))
        && !isFinitePos(rawDep) && !isFinitePos(rawRent) && !isFinitePos(rawMgmt);
      const SAME_AS_ABOVE = '〃';
      const depositCell = isGroupFollower ? SAME_AS_ABOVE : deposit;
      const rentCell = isGroupFollower ? SAME_AS_ABOVE : rent;
      const mgmtCell = isGroupFollower ? SAME_AS_ABOVE : mgmt;
      const totalMonth = isGroupFollower ? SAME_AS_ABOVE : totalMonthRaw;
      const isMergedRow =
        isGroupFollower ||
        l.status === 'merged_contract' ||
        l.lease_state === '통합계약' ||
        Boolean(l.isMergedContract);
      const rawExpiry = l.lease_end || l.contract_end || '';
      const normalizedExpiry = normalizeLeaseExpiryDisplay(rawExpiry);
      const expiry =
        normalizedExpiry !== '-'
          ? normalizedExpiry
          : isMergedRow
            ? '통합계약'
            : '-';

      // 임대면적: 레거시 단일 '전용면적' 열에서 복사된 대용값(area_sqm_is_proxy)은 임대면적이 아니므로 비운다
      // §9.1: 입력 단위 단일 값 (㎡ 2자리 / 평 = ㎡÷3.305785 2자리). 면적이 없으면 '-' (날조 금지)
      const areaSqmStr = formatLeaseAreaFromRow(
        { sqm: l.area_sqm_is_proxy ? undefined : (l.area_sqm ?? l.lease_area_sqm ?? l.leasableAreaSqm), pyeong: l.area_pyeong },
        areaUnit,
      );
      // 전용면적: 미기입이면 '-' (임대면적 값을 대신 채우지 않는다). 열 표시 여부는 a24 렌더러가 데이터로 결정.
      const excSqmStr = formatLeaseAreaFromRow(
        { sqm: l.exclusive_area_sqm, pyeong: l.exclusive_area_pyeong },
        areaUnit,
      );

      return isBasicPreset
        ? [
            floor,
            isUnconfirmedRow ? '미확인' : basicParty.tenant,
            isUnconfirmedRow
              ? '-'
              : (!basicParty.isVacant && basicParty.use === '-' && rawGroupStr(l) && USE_CATEGORY_GROUP_RE.test(rawGroupStr(l).replace(/\s+/g, '')) && !/^\(통합계약|단독|개별|없음|해당없음|-/.test(rawGroupStr(l))) ? rawGroupStr(l) : basicParty.use,
            areaSqmStr,
            excSqmStr,
            depositCell,
            rentCell,
            mgmtCell,
            totalMonth,
            expiry,
            ...(hasNoteCol ? [isUnconfirmedRow ? '임대 현황 미확인' : (leaseNotes[rowIdx] || '-')] : []),
            ]
            : [floor, isUnconfirmedRow ? '미확인' : tenant, areaPyeong, depositCell, rentCell, mgmtCell, expiry];
    });
    result['rentRoll'].tableHead = rrHeaders;
    result['rentRoll'].tableRows = rrRows;
    (result['rentRoll'] as any).amountUnit = '만원';
    result['rentRoll'].tables = [{ headers: rrHeaders, rows: rrRows }];
  }

  // ─── A24 rentRoll fallback: floor_leases 미영속 + 마크다운 테이블 미생성 시 ssot_summary 기반 합성 ───
  // LLM이 서술형 텍스트만 생성하고 마크다운 테이블을 포함하지 않은 경우,
  // A24가 suppress되지 않도록 ssot_summary와 텍스트에서 최소한의 임대차 요약 테이블을 동적으로 합성합니다.
  // Rule 34: 특정 매물 데이터 하드코딩 금지 — 모든 수치는 ssot_summary에서 동적 산출
  if (result['rentRoll'] && !(result['rentRoll'].tableRows?.length > 0)) {
    const ssot = doc.body?.ssot_summary ?? {};
    const monthlyRentKrw = ssot.monthly_rent_total_krw;
    const depositManwon = ssot.total_deposit_manwon ?? (doc.body?.total_deposit_manwon);
    const askingManwon = ssot.asking_price_manwon ?? doc.body?.asking_price_manwon;
    const vacancySignal = ssot.vacancy_signal || ssot.vacancy_status;

    const isOwnerOccupiedPosture =
      doc.body?.identity?.investmentPosture === 'owner_occupied' ||
      doc.body?.posture === 'owner_occupied' ||
      doc.body?.posture === 'owner_occupier' ||
      doc.body?.investment_posture === 'owner_occupied' ||
      doc.body?.investment_posture === 'owner_occupier';
    const hasConfirmedDeposit =
      depositManwon !== undefined &&
      depositManwon !== null &&
      depositManwon !== '' &&
      Number.isFinite(Number(depositManwon));
    const hasPositiveIncomeOrDeposit =
      Boolean(monthlyRentKrw && Number(monthlyRentKrw) > 0) ||
      (hasConfirmedDeposit && Number(depositManwon) > 0);

    // ssot에 월세 또는 확인된 보증금(사옥형이 아닌 경우 확정 0원 포함) 데이터가 있으면 합성 가능
    if (hasPositiveIncomeOrDeposit || (!isOwnerOccupiedPosture && hasConfirmedDeposit)) {
      const monthlyRentManwon = monthlyRentKrw ? Math.round(monthlyRentKrw / 10000) : 0;
      const annualRentEok = monthlyRentKrw ? Number((monthlyRentKrw * 12 / 100000000).toFixed(2)) : '-';
      const depNum = hasConfirmedDeposit ? Number(depositManwon) : NaN;
      const depositDisplay = !hasConfirmedDeposit
        ? '미확인'
        : depNum === 0
        ? '0원'
        : depNum >= 10000
        ? `${Number((depNum / 10000).toFixed(2))}억 원`
        : `${Math.round(depNum).toLocaleString()}만 원`;

      // 마크다운 서술에서 공실 층수 추출 (예: "2층·4층·5층 등 총 3개 층 공실")
      const vacantMatch = cleanMarkdown.match(/(\d+)\s*개?\s*층?\s*공실/);
      const vacantCount = vacantMatch ? parseInt(vacantMatch[1]) : 0;

      const summaryRows: string[][] = [
        ['월 임대료 합계', `${monthlyRentManwon.toLocaleString()}만 원`, '연간', `약 ${annualRentEok}억 원`],
        ['보증금 합계', depositDisplay, '공실 현황', vacancySignal || `${vacantCount}개 층 공실`],
      ];
      if (askingManwon) {
        const depRatioDisplay = !hasConfirmedDeposit
          ? '미확인'
          : depNum === 0
          ? '0.0%'
          : `${((depNum / Number(askingManwon)) * 100).toFixed(1)}%`;
        summaryRows.push(['매각 희망가', `${Number((askingManwon / 10000).toFixed(2))}억 원`, '총보증금 대비', depRatioDisplay]);
      }

      result['rentRoll'].tableRows = summaryRows;
      result['rentRoll'].tableHead = ['항목', '금액', '항목', '금액'];
      // tables 배열에도 동기화 (A24 fallback 경로용)
      if (!result['rentRoll'].tables?.length) {
        result['rentRoll'].tables = [{ headers: ['항목', '금액', '항목', '금액'], rows: summaryRows }];
      }
    }
    // D45 M-2: 사옥형(owner_occupied)은 5열 사옥 점유 표와 정합되는 R2 10열 단일 전 층 행으로 합성 (4열 요약 표 오정렬 원천 차단)
    else if (isOwnerOccupiedPosture) {
      const flAbove = parseInt(String(ssot.floors_above ?? 0), 10) || 0;
      const flBelow = parseInt(String(ssot.floors_below ?? 0), 10) || 0;
      const floorRangeLabel =
        flAbove > 0
          ? flBelow > 0
            ? `전 층 (B${flBelow}~${flAbove}F)`
            : `전 층 (1~${flAbove}F)`
          : floorLeases.length > 0
            ? `전 층 (${floorLeases.length}개 층)`
            : '전 층';
      const gfaSqmVal = Number(ssot.total_gross_area_sqm ?? doc.body?.total_gross_area_sqm ?? 0);
      const useVal = String(ssot.main_usage || ssot.asset_type || '업무·근린생활시설').trim();
      const ownerRow: string[] = [
        floorRangeLabel,
        '매도인 자가사용',
        useVal,
        Number.isFinite(gfaSqmVal) && gfaSqmVal > 0 ? gfaSqmVal.toFixed(2) : '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
      ];
      const ownerHeaders = [
        '층',
        '임차인',
        '용도',
        '임대면적(㎡)',
        '전용면적(㎡)',
        '보증금(만원)',
        '월임대료(만원)',
        '관리비(만원)',
        '월합계(만원)',
        '만기일',
      ];
      result['rentRoll'].tableRows = [ownerRow];
      result['rentRoll'].tableHead = ownerHeaders;
      if (!result['rentRoll'].tables?.length) {
        result['rentRoll'].tables = [{ headers: ownerHeaders, rows: [ownerRow] }];
      }
    }
  }
}
