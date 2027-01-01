/**
 * @file broker-extras-slides.ts
 * @description D4/D8 RENDER 측: 중개인 추가 정보(doc.body.broker_extras)를 Basic IM 선택 면의 dataMap 으로 변환.
 *
 * 원칙 (d4_d12_plan §0)
 *  - 중개인이 준 문자열은 원문 그대로 렌더한다 (AI·재작성·요약 없음). 출처 태그 '● 중개인입력'.
 *  - 계산은 결정론만: 실거래/매물 토지평당가 평균, 본건 환산 토지평당가(매매가 ÷ 대지평수), 괴리율.
 *  - 입력이 없으면 아무 면도 만들지 않는다 (기본 9면 불변, Rule 4/34).
 *
 * 순수 함수 모듈 — pptxgenjs / sharp 에 의존하지 않는다 (단위 테스트 용이).
 */
import type { BrokerExtras, BrokerMarketComp, BrokerRegulatoryNote } from '../broker-extras';
import { COMP_KIND_LABELS, REGULATORY_KIND_LABELS } from '../broker-extras';
import { sqmToPyeong } from '@/lib/utils/area-conversion';
import { isNearDuplicate } from './summary-highlights';

/** 지면에 쓰는 비사진(문서) 이미지 카테고리 — 일반 갤러리('현장 사진')에서 제외된다. */
export const BROKER_IMAGE_CATEGORIES: ReadonlySet<string> = new Set(['location_map', 'district_plan_map', 'floor_plan']);

/** 규제·계획 도면 면에 들어가는 카테고리 (위치도는 입지 면에 병합) */
export const BROKER_PLAN_IMAGE_CATEGORIES: ReadonlySet<string> = new Set(['district_plan_map', 'floor_plan']);

/** 출처 태그 (provenance 'broker' 라벨과 동일: imlib.PV.broker) */
export const BROKER_SOURCE_TAG = '● 중개인입력';
export const BROKER_UNVERIFIED_TAG = '중개인 제공 · 미검증';
export const COMPS_FOOTNOTE = '※ 중개인 제공 자료(기준일 미검증) · 본건 환산 = 매매가 ÷ 대지평수';
export const COMPS_GAP_FORMULA = '괴리율 = (본건 환산 − 실거래 평균) ÷ 실거래 평균';

export interface BrokerImage {
  url: string;
  category: 'location_map' | 'district_plan_map' | 'floor_plan';
  caption?: string;
}

// ──────────────────────────────────────────────────────────────────
// 읽기 (영속화된 값을 관대하게 정규화 — 원문은 보존, 빈 값만 제거)
// ──────────────────────────────────────────────────────────────────

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function posNum(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(/,/g, '')) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * body.broker_extras 를 읽는다. 비어 있거나 형식이 맞지 않으면 null.
 * 한도(건수·길이)는 입력 단계(broker-extras.ts parse)에서 이미 강제되므로 여기서는 재절단하지 않는다.
 */
export function readBrokerExtras(body: unknown): BrokerExtras | null {
  const raw = (body as { broker_extras?: unknown } | null | undefined)?.broker_extras;
  const manualComps = (body as { manual_comps?: unknown } | null | undefined)?.manual_comps;
  const hasRawObj = !!raw && typeof raw === 'object' && !Array.isArray(raw);
  if (!hasRawObj && !Array.isArray(manualComps)) return null;
  const r = (hasRawObj ? raw : {}) as Record<string, unknown>;
  const out: BrokerExtras = {};

  if (Array.isArray(r.investment_points)) {
    const pts = r.investment_points.map(str).filter(Boolean);
    if (pts.length) out.investment_points = pts;
  }
  const closing = str(r.closing_line);
  if (closing) out.closing_line = closing;

  if (Array.isArray(r.regulatory_notes)) {
    const notes: BrokerRegulatoryNote[] = [];
    for (const n of r.regulatory_notes) {
      if (!n || typeof n !== 'object') continue;
      const o = n as Record<string, unknown>;
      const detail = str(o.detail);
      if (!detail) continue;
      const kind = (['district_plan', 'dev_restriction', 'zoning_special', 'other'] as const).find(k => k === o.kind) ?? 'other';
      const note: BrokerRegulatoryNote = { kind, detail };
      if (str(o.title)) note.title = str(o.title);
      if (str(o.basis)) note.basis = str(o.basis);
      if (str(o.restricted_acts)) note.restricted_acts = str(o.restricted_acts);
      if (str(o.period)) note.period = str(o.period);
      notes.push(note);
    }
    if (notes.length) out.regulatory_notes = notes;
  }

  if (Array.isArray(r.market_comps)) {
    const comps: BrokerMarketComp[] = [];
    for (const c of r.market_comps) {
      if (!c || typeof c !== 'object') continue;
      const o = c as Record<string, unknown>;
      const location = str(o.location);
      const price = posNum(o.price_eok);
      const land = posNum(o.land_price_per_pyeong_manwon);
      if (!location || (price === undefined && land === undefined)) continue;
      const comp: BrokerMarketComp = { kind: o.kind === 'listing' ? 'listing' : 'transaction', location };
      if (price !== undefined) comp.price_eok = price;
      if (land !== undefined) comp.land_price_per_pyeong_manwon = land;
      if (str(o.note)) comp.note = str(o.note);
      if (str(o.road_side)) comp.road_side = str(o.road_side);
      if (str(o.station_walk)) comp.station_walk = str(o.station_walk);
      if (str(o.station_name)) comp.station_name = str(o.station_name);
      const walkMin = posNum(o.station_walk_min);
      if (walkMin !== undefined) comp.station_walk_min = walkMin;
      const landSqm = posNum(o.land_area_sqm);
      if (landSqm !== undefined) comp.land_area_sqm = landSqm;
      const landPy = posNum(o.land_area_pyeong);
      if (landPy !== undefined) comp.land_area_pyeong = landPy;
      const gfaSqm = posNum(o.gfa_sqm);
      if (gfaSqm !== undefined) comp.gfa_sqm = gfaSqm;
      const gfaPy = posNum(o.gfa_pyeong);
      if (gfaPy !== undefined) comp.gfa_pyeong = gfaPy;
      if (str(o.as_of)) comp.as_of = str(o.as_of);
      if (typeof o.selected === 'boolean') comp.selected = o.selected;
      if (o.source === 'broker' || o.source === 'molit_tx' || o.source === 'broker_listing') comp.source = o.source;
      comps.push(comp);
    }
    if (comps.length) out.market_comps = comps;
  }

  if (!out.market_comps?.length && Array.isArray(manualComps)) {
    const comps: BrokerMarketComp[] = [];
    for (const c of manualComps) {
      if (!c || typeof c !== 'object') continue;
      const o = c as Record<string, unknown>;
      const location = str(o.address ?? o.location);
      const priceManwon = posNum(o.priceManwon ?? o.price_manwon);
      const priceEok = posNum(o.price_eok) ?? (priceManwon !== undefined ? Math.round((priceManwon / 10000) * 100) / 100 : undefined);
      const landPy = posNum(o.landAreaPyeong ?? o.land_area_pyeong ?? o.area_pyeong);
      const landPrice = posNum(o.pricePerPyeongManwon ?? o.land_price_per_pyeong_manwon)
        ?? (priceManwon !== undefined && landPy !== undefined ? Math.round(priceManwon / landPy) : undefined);
      if (!location || (priceEok === undefined && landPrice === undefined)) continue;
      const comp: BrokerMarketComp = {
        kind: 'transaction',
        location,
        ...(priceEok !== undefined ? { price_eok: priceEok } : {}),
        ...(landPrice !== undefined ? { land_price_per_pyeong_manwon: landPrice } : {}),
        ...(landPy !== undefined ? { land_area_pyeong: landPy, note: str(o.note) || `대지 ${landPy}평` } : {}),
      };
      comps.push(comp);
    }
    if (comps.length) out.market_comps = comps;
  }

  const loc = str(r.location_note);
  if (loc) out.location_note = loc;

  if (Array.isArray(r.post_acquisition_plan)) {
    const plan = r.post_acquisition_plan.map(str).filter(Boolean);
    if (plan.length) out.post_acquisition_plan = plan;
  }
  if (Array.isArray(r.post_acquisition_units)) {
    const units = r.post_acquisition_units
      .filter((u): u is Record<string, unknown> => !!u && typeof u === 'object')
      .map((u) => ({
        floor: str(u.floor),
        action: (u.action === 'vacant_lease' || u.action === 'owner_use_to_lease' || u.action === 'rerent'
          ? u.action
          : 'owner_use_to_lease') as 'vacant_lease' | 'owner_use_to_lease' | 'rerent',
        ...(posNum(u.area_pyeong) !== undefined ? { area_pyeong: posNum(u.area_pyeong) } : {}),
        deposit_manwon: posNum(u.deposit_manwon) ?? 0,
        rent_manwon: posNum(u.rent_manwon) ?? 0,
        ...(str(u.note) ? { note: str(u.note) } : {}),
      }))
      .filter((u) => u.floor && (u.deposit_manwon > 0 || u.rent_manwon > 0));
    if (units.length) out.post_acquisition_units = units;
  }
  const rent = posNum(r.target_rent_per_pyeong_manwon);
  if (rent !== undefined) out.target_rent_per_pyeong_manwon = rent;
  if (r.summary_yield_basis === 'auto' || r.summary_yield_basis === 'current' || r.summary_yield_basis === 'stabilized') {
    out.summary_yield_basis = r.summary_yield_basis;
  }
  if (r.layout_profile === 'v2.0' || r.layout_profile === 'v2.5') {
    out.layout_profile = r.layout_profile;
  }

  // Wave C3 v2.5 포스처 심화 필드 보존 (단, private_broker_memo는 인쇄/PPTX 경로 비공개 유지를 위해 의도적으로 제외)
  const v25StrKeys = [
    'vacancy_reason',
    'vacancy_since',
    'vacancy_carrying_cost_note',
    'hq_handover_note',
    'hq_signage_note',
    'hq_benchmark_source',
    'hq_benchmark_as_of',
    'hq_ownership_cost_note',
    'eviction_responsibility',
    'eviction_note',
    'lodging_license_type',
    'operating_structure',
    'management_contract_remaining',
    'management_termination_terms',
    'ffe_employment_note',
    'hotel_ops_source',
    'hotel_ops_period',
    'room_mix_note',
  ] as const;
  for (const k of v25StrKeys) {
    const v = str(r[k]);
    if (v) (out as Record<string, unknown>)[k] = v;
  }
  const v25NumKeys = [
    'monthly_mgmt_fee_krw',
    'hq_benchmark_rent_per_py_manwon',
    'hq_benchmark_monthly_rent_manwon',
    'hq_annual_ownership_cost_krw',
    'planned_far_pct',
    'planned_gfa_sqm',
    'road_share_sqm',
    'road_width_m',
    'last_renovation_year',
  ] as const;
  for (const k of v25NumKeys) {
    const n = posNum(r[k]);
    if (n !== undefined) (out as Record<string, unknown>)[k] = n;
  }
  const v25BoolKeys = [
    'prelim_design_attached',
    'bulk_sale_confirmed',
    'handover_agreement_confirmed',
    'road_share_included_in_price',
    'seismic_confirmed',
    'gop_definition_confirmed',
  ] as const;
  for (const k of v25BoolKeys) {
    if (typeof r[k] === 'boolean') (out as Record<string, unknown>)[k] = r[k];
  }

  dedupeBrokerPointsAgainstLocation(out);
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Rule 4 (비중복 렌더링): 같은 문장이 '투자 포인트' 면과 '입지' 면 callout 에 이중 렌더되지 않도록 정리.
 *  - 입지 설명(location_note)과 사실상 같은 투자 포인트는 포인트에서 제거 (입지 문장은 입지 면이 정본).
 *  - 제거 결과 포인트가 0개가 되면 포인트를 유지하고 입지 callout 을 생략 (투자 포인트 면 소실 방지).
 * 원문 문자열은 바꾸지 않는다 (선택만).
 */
export function dedupeBrokerPointsAgainstLocation(extras: BrokerExtras): void {
  const loc = extras.location_note;
  const pts = extras.investment_points;
  if (!loc || !pts?.length) return;
  const kept = pts.filter(p => !isNearDuplicate(p, loc));
  if (kept.length === pts.length) return;
  if (kept.length > 0) extras.investment_points = kept;
  else delete extras.location_note;
}

/**
 * photos_v2 / photos 에서 중개인 업로드 도면·지도 이미지를 추출한다.
 * resolvePhotos 는 앞 12장만 취하므로(문서 이미지가 밀려날 수 있음) 원본 배열에서 직접 읽는다.
 */
export function extractBrokerImages(body: unknown): BrokerImage[] {
  const b = (body ?? {}) as { photos_v2?: unknown; photos?: unknown };
  const raw = Array.isArray(b.photos_v2) && b.photos_v2.length > 0
    ? b.photos_v2
    : (Array.isArray(b.photos) ? b.photos : []);
  const out: BrokerImage[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue;
    const o = p as Record<string, unknown>;
    const url = str(o.url);
    if (!url || url.split('?')[0].toLowerCase().endsWith('.wdp')) continue;
    if (o.excluded === true) continue;
    const cat = String(o.category ?? o.type ?? '').toLowerCase();
    if (!BROKER_IMAGE_CATEGORIES.has(cat)) continue;
    const caption = str(o.caption);
    out.push({ url, category: cat as BrokerImage['category'], ...(caption ? { caption } : {}) });
  }
  return out;
}

export interface BrokerAvailability {
  hasBrokerPoints: boolean;
  hasBrokerRegulation: boolean;
  hasBrokerRegulationNotes: boolean;
  hasBrokerRegulationImages: boolean;
  hasBrokerComps: boolean;
}

export function deriveBrokerAvailability(body: unknown): BrokerAvailability {
  const extras = readBrokerExtras(body);
  const images = extractBrokerImages(body);
  const hasNotes = (extras?.regulatory_notes?.length ?? 0) > 0;
  const hasPlanImages = images.some(i => BROKER_PLAN_IMAGE_CATEGORIES.has(i.category));
  const selectedComps = (extras?.market_comps ?? []).filter(c => c.selected !== false);
  return {
    hasBrokerPoints: (extras?.investment_points?.length ?? 0) > 0,
    hasBrokerRegulation: hasNotes || hasPlanImages,
    hasBrokerRegulationNotes: hasNotes,
    hasBrokerRegulationImages: hasPlanImages,
    hasBrokerComps: selectedComps.length > 0,
  };
}

// ──────────────────────────────────────────────────────────────────
// 결정론 계산 — 인근 시세 비교
// ──────────────────────────────────────────────────────────────────

/** 본건 환산 토지평당가(만원/평) = 매매가(만원) ÷ 대지평수(소수 2자리 정본). Rule 75 & 헌법 §3에 따라 Web IM(im-core/facts)과 100% 동일한 산식으로 전 슬라이드·웹 일치 보장. */
export function subjectLandPricePerPyeongManwon(
  ssot: Record<string, unknown> | null | undefined,
  body?: Record<string, unknown> | null,
): number | undefined {
  const s = ssot ?? {};
  const ask = posNum(s.asking_price_manwon) ?? posNum(body?.asking_price_manwon);
  const sqm = posNum(s.land_area_sqm) ?? posNum((body as any)?.heroCard?.landAreaM2);
  const py = posNum(s.land_area_pyeong);
  const rawLandPy =
    (sqm !== undefined ? Math.round(sqmToPyeong(sqm) * 100) / 100 : undefined) ?? py;
  if (ask === undefined || rawLandPy === undefined || rawLandPy <= 0) return undefined;
  // Align denominator with im-core/facts/land.ts:68 (2-decimal rounded pyeong SSOT -> 137.20㎡ = 41.50평 -> 1억 8,554만 원/평)
  const unitWon = Math.round((ask * 10_000) / rawLandPy);
  const unit = Math.round(unitWon / 10_000);
  return Number.isFinite(unit) && unit > 0 ? unit : undefined;
}

export interface CompsStats {
  transactionAvg?: number;   // 실거래 평균 토지평당가 (만원/평, 반올림)
  transactionCount: number;  // 평균에 사용된 실거래 건수 (값이 있는 행만)
  listingAvg?: number;
  listingCount: number;
  subject?: number;          // 본건 환산 토지평당가
  txGapPct?: number;         // (본건 − 실거래 평균) ÷ 실거래 평균 × 100, 소수 1자리
  listingGapPct?: number;    // (본건 − 매물 평균) ÷ 매물 평균 × 100, 소수 1자리
  gapPct?: number;           // txGapPct ?? listingGapPct
  gapBasis?: '실거래 평균' | '매물 평균' | null;
  levelPct?: number | null;  // 본건 환산 토지평당가가 기준 평균의 몇 % 수준인지 (예: 55.4)
}

function mean(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined;
  return Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
}

/** 토지평당가 값이 있는 선택된 행만 평균에 반영 (값 없는 행 및 selected===false 행은 무시). */
export function computeCompsStats(comps: readonly BrokerMarketComp[], subjectPerPyeong?: number): CompsStats {
  const active = comps.filter(c => c.selected !== false);
  const tx = active
    .filter(c => c.kind === 'transaction' && c.land_price_per_pyeong_manwon !== undefined)
    .map(c => c.land_price_per_pyeong_manwon as number);
  const ls = active
    .filter(c => c.kind === 'listing' && c.land_price_per_pyeong_manwon !== undefined)
    .map(c => c.land_price_per_pyeong_manwon as number);
  const transactionAvg = mean(tx);
  const listingAvg = mean(ls);
  const subject = subjectPerPyeong !== undefined && subjectPerPyeong > 0 ? subjectPerPyeong : undefined;
  const txGapPct = (transactionAvg !== undefined && transactionAvg > 0 && subject !== undefined)
    ? Math.round(((subject - transactionAvg) / transactionAvg) * 1000) / 10
    : undefined;
  const listingGapPct = (listingAvg !== undefined && listingAvg > 0 && subject !== undefined)
    ? Math.round(((subject - listingAvg) / listingAvg) * 1000) / 10
    : undefined;
  const gapPct = txGapPct ?? listingGapPct;
  const gapBasis: '실거래 평균' | '매물 평균' | null =
    txGapPct !== undefined ? '실거래 평균' : (listingGapPct !== undefined ? '매물 평균' : null);
  const levelPct: number | null = gapPct !== undefined ? Math.round((100 + gapPct) * 10) / 10 : null;
  return {
    transactionAvg,
    transactionCount: tx.length,
    listingAvg,
    listingCount: ls.length,
    subject,
    txGapPct,
    listingGapPct,
    gapPct,
    gapBasis,
    levelPct,
  };
}

function fmtNum(n: number, maxFrac = 2): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: maxFrac });
}

export function formatGapPct(g: number): string {
  return `${g > 0 ? '+' : ''}${g.toFixed(1)}%`;
}

// ──────────────────────────────────────────────────────────────────
// dataMap 빌더 (SectionData 호환 — left.rows / tableRows 로 renderer 의 hasContent 검사를 통과)
// ──────────────────────────────────────────────────────────────────

export interface BrokerDataMapOptions {
  /** ssot_summary (매매가·대지면적) */
  ssot?: Record<string, unknown> | null;
  /** body 전체 (asking_price_manwon 폴백, photos_v2) */
  body?: Record<string, unknown> | null;
}

export function buildBrokerPointsData(extras: BrokerExtras): Record<string, any> | null {
  const points = extras.investment_points ?? [];
  if (points.length === 0) return null;
  return {
    title: '투자 포인트·제안',
    kicker: 'Investment Points',
    content: '',
    tables: [],
    metrics: {},
    mode: 'points',
    points: [...points],
    closingLine: extras.closing_line ?? '',
    sourceTag: BROKER_SOURCE_TAG,
    unverifiedTag: BROKER_UNVERIFIED_TAG,
    left: { sub: '투자 포인트', rows: points.map((p, i) => [String(i + 1), p]) },
  };
}

export interface RegulationCard {
  kind: BrokerRegulatoryNote['kind'];
  kindLabel: string;
  title: string;
  detail: string;
  /** 근거 / 제한행위 / 기한 (값이 있는 것만, 원문 그대로) */
  lines: Array<{ label: string; value: string }>;
  tone: 'warn' | 'info';
}

export function buildBrokerRegulationData(extras: BrokerExtras): Record<string, any> | null {
  const notes = extras.regulatory_notes ?? [];
  if (notes.length === 0) return null;
  const cards: RegulationCard[] = notes.map(n => {
    const lines: Array<{ label: string; value: string }> = [];
    if (n.basis) lines.push({ label: '근거', value: n.basis });
    if (n.restricted_acts) lines.push({ label: '제한행위', value: n.restricted_acts });
    if (n.period) lines.push({ label: '기한', value: n.period });
    return {
      kind: n.kind,
      kindLabel: REGULATORY_KIND_LABELS[n.kind],
      title: n.title ?? '',
      detail: n.detail,
      lines,
      tone: n.kind === 'dev_restriction' ? 'warn' : 'info',
    };
  });
  return {
    title: '규제·계획',
    kicker: 'Regulation & Plan',
    content: '',
    tables: [],
    metrics: {},
    mode: 'regulation',
    cards,
    sourceTag: BROKER_SOURCE_TAG,
    unverifiedTag: BROKER_UNVERIFIED_TAG,
    left: { sub: '규제·계획', rows: cards.map(c => [c.kindLabel, c.detail]) },
  };
}

export function buildBrokerRegulationImagesData(images: readonly BrokerImage[]): Record<string, any> | null {
  const plan = images.filter(i => BROKER_PLAN_IMAGE_CATEGORIES.has(i.category)).slice(0, 3);
  if (plan.length === 0) return null;
  return {
    title: '지구단위계획·도면',
    kicker: 'Plan Drawings',
    content: '',
    tables: [],
    metrics: {},
    photos: plan.map(i => ({ url: i.url, category: i.category, ...(i.caption ? { caption: i.caption } : {}) })),
    photoUrls: plan.map(i => i.url),
    layout: plan.length === 1 ? 'FULL_WIDE' : plan.length === 2 ? 'DUAL_LANDSCAPE' : 'ONE_LARGE_TWO_SMALL_H',
    // 이미지를 불러오지 못하면 '현장 실사 예정' 대체 카드 대신 면 자체를 생략한다
    suppressOnEmpty: true,
  };
}

function resolveCompStationText(c: BrokerMarketComp): string {
  if (c.station_walk?.trim()) return c.station_walk.trim();
  if (c.station_name?.trim()) {
    return c.station_walk_min != null && c.station_walk_min > 0
      ? `${c.station_name.trim()} 도보 ${c.station_walk_min}분`
      : c.station_name.trim();
  }
  return '';
}

function resolveCompLandPy(c: BrokerMarketComp): number | undefined {
  if (c.land_area_pyeong !== undefined && c.land_area_pyeong > 0) return c.land_area_pyeong;
  if (c.land_area_sqm !== undefined && c.land_area_sqm > 0) return Math.round(sqmToPyeong(c.land_area_sqm) * 10) / 10;
  return undefined;
}

function resolveCompGfaPy(c: BrokerMarketComp): number | undefined {
  if (c.gfa_pyeong !== undefined && c.gfa_pyeong > 0) return c.gfa_pyeong;
  if (c.gfa_sqm !== undefined && c.gfa_sqm > 0) return Math.round(sqmToPyeong(c.gfa_sqm) * 10) / 10;
  return undefined;
}

export function buildBrokerCompsData(extras: BrokerExtras, opts: BrokerDataMapOptions = {}): Record<string, any> | null {
  const comps = (extras.market_comps ?? []).filter(c => c.selected !== false);
  if (comps.length === 0) return null;
  const subject = subjectLandPricePerPyeongManwon(opts.ssot, opts.body);
  const stats = computeCompsStats(comps, subject);

  const hasRoadSide = comps.some(c => (c.road_side ?? '').trim() !== '');
  const hasStation = comps.some(c => resolveCompStationText(c) !== '');
  const hasLandArea = comps.some(c => resolveCompLandPy(c) !== undefined);
  const hasGfa = comps.some(c => resolveCompGfaPy(c) !== undefined);
  const hasVsSubject =
    subject !== undefined &&
    subject > 0 &&
    comps.some(c => c.land_price_per_pyeong_manwon !== undefined && c.land_price_per_pyeong_manwon > 0);
  const hasNote = comps.some(c => (c.note ?? '').trim() !== '' || (c.as_of ?? '').trim() !== '');

  const tableHead: string[] = [
    '구분',
    '소재지',
    ...(hasRoadSide ? ['도로'] : []),
    ...(hasStation ? ['지하철'] : []),
    ...(hasLandArea ? ['토지면적(평)'] : []),
    ...(hasGfa ? ['연면적(평)'] : []),
    '가격(억)',
    '토지평당가(만원)',
    ...(hasVsSubject ? ['본건 대비'] : []),
    ...(hasNote ? ['비고'] : []),
  ];

  const rawLandPy = posNum(opts.ssot?.land_area_sqm)
    ? sqmToPyeong(posNum(opts.ssot?.land_area_sqm)!)
    : posNum(opts.ssot?.land_area_pyeong);
  const rawAskManwon =
    posNum(opts.ssot?.asking_price_manwon) ?? posNum(opts.body?.asking_price_manwon);
  const rawSubject =
    rawAskManwon && rawLandPy && rawLandPy > 0
      ? rawAskManwon / rawLandPy
      : subject;
  const tableRows = comps.map(c => {
    const landPy = resolveCompLandPy(c);
    const gfaPy = resolveCompGfaPy(c);
    const stationTxt = resolveCompStationText(c);
    const rawComp =
      c.price_eok && c.price_eok > 0 && landPy && landPy > 0
        ? (c.price_eok * 10_000) / landPy
        : c.land_price_per_pyeong_manwon;
    const vsPct =
      rawSubject !== undefined && rawComp !== undefined && rawComp > 0
        ? Math.round(((rawSubject / rawComp) - 1) * 1000) / 10
        : undefined;
    const noteParts = [c.as_of?.trim(), c.note?.trim()].filter(Boolean);
    return [
      COMP_KIND_LABELS[c.kind],
      c.location,
      ...(hasRoadSide ? [c.road_side?.trim() ? c.road_side.trim() : '-'] : []),
      ...(hasStation ? [stationTxt || '-'] : []),
      ...(hasLandArea ? [landPy !== undefined ? fmtNum(landPy, 1) : '-'] : []),
      ...(hasGfa ? [gfaPy !== undefined ? fmtNum(gfaPy, 1) : '-'] : []),
      c.price_eok !== undefined ? fmtNum(c.price_eok) : '-',
      c.land_price_per_pyeong_manwon !== undefined ? fmtNum(c.land_price_per_pyeong_manwon) : '-',
      ...(hasVsSubject ? [vsPct !== undefined ? formatGapPct(vsPct) : '-'] : []),
      ...(hasNote ? [noteParts.length > 0 ? noteParts.join(' · ') : '-'] : []),
    ];
  });

  const summaryCards: Array<{ label: string; value: string; sub: string }> = [];
  if (stats.transactionAvg !== undefined) {
    summaryCards.push({ label: '실거래 평균', value: `${fmtNum(stats.transactionAvg, 0)}만 원/평`, sub: `토지평당가 · ${stats.transactionCount}건` });
  }
  if (stats.listingAvg !== undefined) {
    summaryCards.push({ label: '매물 평균', value: `${fmtNum(stats.listingAvg, 0)}만 원/평`, sub: `토지평당가 · ${stats.listingCount}건` });
  }
  if (stats.subject !== undefined) {
    summaryCards.push({ label: '본건 환산', value: `${fmtNum(stats.subject, 0)}만 원/평`, sub: '매매가 ÷ 대지평수 기준' });
  }
  if (stats.gapPct !== undefined && stats.gapBasis) {
    const absGap = Math.abs(stats.gapPct).toFixed(1);
    const gapDirectionSub =
      stats.gapPct < 0
        ? `${stats.gapBasis} 대비 ${absGap}% 낮음`
        : stats.gapPct > 0
          ? `${stats.gapBasis} 대비 ${absGap}% 높음`
          : `${stats.gapBasis}과 동일 수준`;
    summaryCards.push({
      label: '괴리율',
      value: formatGapPct(stats.gapPct),
      sub: gapDirectionSub,
    });
  }

  const gapFormula = stats.gapBasis === '매물 평균'
    ? '괴리율 = (본건 환산 − 매물 평균) ÷ 매물 평균'
    : COMPS_GAP_FORMULA;
  const gapWithDirection = `${gapFormula} · 사례 대비 차이(%) = (본건−사례)÷사례 (음수일수록 본건 단가 저렴)`;

  // F-11: Preserve actual source provenance (`molit_tx` / `rtms`) instead of stamping '중개인 제공 · 미검증' on public comps
  const isMolitSource = (src?: string) => src === 'molit_tx' || src === 'rtms';
  const molitCount = comps.filter((c) => isMolitSource(c.source)).length;
  const allMolit = molitCount === comps.length;
  const mixedMolit = molitCount > 0 && molitCount < comps.length;
  const resolvedSourceTag = allMolit
    ? '● 국토교통부 실거래가'
    : mixedMolit
      ? '● 국토교통부 실거래가 · 중개인 입력 병기'
      : BROKER_SOURCE_TAG;
  const resolvedUnverifiedTag = allMolit
    ? '국토교통부 실거래가 기준'
    : mixedMolit
      ? '공공 실거래 · 중개인 입력 병기'
      : BROKER_UNVERIFIED_TAG;
  const resolvedCompsFootnote = allMolit
    ? '※ 국토교통부 상업·업무용 실거래가 기준 · 본건 환산 = 매매가 ÷ 대지평수'
    : mixedMolit
      ? '※ 국토교통부 실거래가 및 중개인 입력 사례 병기 · 본건 환산 = 매매가 ÷ 대지평수'
      : COMPS_FOOTNOTE;

  return {
    title: '인근 시세 비교',
    kicker: 'MARKET COMPS',
    content: '',
    tables: [],
    metrics: {},
    mode: 'comps',
    tableHead,
    tableRows,
    stats,
    summaryCards,
    footnotes: stats.gapPct !== undefined ? [resolvedCompsFootnote, gapWithDirection] : [resolvedCompsFootnote],
    sourceTag: resolvedSourceTag,
    unverifiedTag: resolvedUnverifiedTag,
  };
}

/** 선택 면 3종(+도면 면) dataMap. 입력이 없는 키는 포함하지 않는다. */
export function buildBrokerExtrasDataMap(body: unknown, opts: BrokerDataMapOptions = {}): Record<string, Record<string, any>> {
  const out: Record<string, Record<string, any>> = {};
  const extras = readBrokerExtras(body);
  if (extras) {
    const points = buildBrokerPointsData(extras);
    if (points) out.brokerPoints = points;
    const reg = buildBrokerRegulationData(extras);
    if (reg) out.brokerRegulation = reg;
    const comps = buildBrokerCompsData(extras, { body: body as Record<string, unknown>, ...opts });
    if (comps) out.brokerComps = comps;
  }
  const regImg = buildBrokerRegulationImagesData(extractBrokerImages(body));
  if (regImg) out.brokerRegulationImages = regImg;
  return out;
}

// ──────────────────────────────────────────────────────────────────
// 기존 면 보강 (면 추가 없음): 입지 / 렌트롤
// ──────────────────────────────────────────────────────────────────

/**
 * 입지 면: location_note → 우측 callout(원문), 위치도 이미지 → 좌측 지도 슬롯(brokerMapImage).
 * 우측 callout 공간을 위해 행 수를 5개로 제한한다. 이미 있던 자동 '입지 종합 분석' callout 은
 * 중개인 입력 설명이 대체한다 (Rule 4 — 같은 위치에 두 callout 중복 금지).
 */
export function applyBrokerLocation(
  location: Record<string, any> | undefined | null,
  extras: BrokerExtras | null,
  images: readonly BrokerImage[],
): void {
  if (!location) return;
  const map = images.find(i => i.category === 'location_map');
  if (map) {
    location.brokerMapImage = map.url;
    location.brokerMapCaption = map.caption ? `● 위치도 · ${map.caption}` : '● 위치도 (중개인 제공)';
  }
  if (extras?.location_note) {
    if (!location.right) location.right = {};
    if (Array.isArray(location.right.rows) && location.right.rows.length > 5) {
      location.right.rows = location.right.rows.slice(0, 5);
    }
    location.right.callout = {
      kind: 'info',
      title: '입지 설명 · 중개인입력',
      body: extras.location_note,
    };
  }
}

/** 렌트롤 면: post_acquisition_plan 또는 post_acquisition_units → 하단 '매입 후 전략' 박스 (A24 brokerPostAcquisitionPlan). */
export function applyBrokerRentRollPlan(rentRoll: Record<string, any> | undefined | null, extras: BrokerExtras | null): void {
  if (!rentRoll || !extras) return;
  if (extras.post_acquisition_plan?.length) {
    rentRoll.brokerPostAcquisitionPlan = [...extras.post_acquisition_plan];
  } else if (extras.post_acquisition_units?.length) {
    rentRoll.brokerPostAcquisitionPlan = extras.post_acquisition_units.map((u) => {
      const actionLabel =
        u.action === 'vacant_lease'
          ? '공실 임대 전환'
          : u.action === 'owner_use_to_lease'
            ? '자가사용 임대 전환'
            : '재임대(임대료 현실화)';
      const depVal =
        typeof u.deposit_manwon === 'number' && Number.isFinite(u.deposit_manwon)
          ? u.deposit_manwon
          : null;
      const rentVal =
        typeof u.rent_manwon === 'number' && Number.isFinite(u.rent_manwon)
          ? u.rent_manwon
          : null;
      const depStr = depVal != null && depVal > 0 ? `보증 ${depVal.toLocaleString()}만 / ` : '';
      const rentStr = rentVal != null ? `월 ${rentVal.toLocaleString()}만` : '임대료 미확인';
      return `${u.floor} ${actionLabel} (${depStr}${rentStr})`;
    });
  }
}
