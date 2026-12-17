/**
 * @file municipal-zoning-ordinance.ts
 * @description 지자체 도시계획조례 건폐율·용적률 참고표 + 국토계획법 제84조(330㎡ 이하) 계산기 (Track 3).
 *
 * ⚠ Rule 77 준수:
 *  - 본 모듈은 지자체 일반 도시계획조례의 기준 한도를 '참고(조례 기준)'로만 제공하며,
 *    개별 필지의 지구단위계획·특별계획구역·완화 특례를 대체하거나 "법정"으로 표기하지 않습니다.
 *  - `legal-limits.ts` (`limitsSource === 'official'`)와 완전히 분리된 비법정 참고 필드(`ordinanceReference`)로만 소비됩니다.
 */

export type OrdinanceDistrictKey =
  | '제1종전용주거지역'
  | '제2종전용주거지역'
  | '제1종일반주거지역'
  | '제2종일반주거지역'
  | '제3종일반주거지역'
  | '준주거지역'
  | '중심상업지역'
  | '일반상업지역'
  | '근린상업지역'
  | '유통상업지역'
  | '준공업지역'
  | '일반공업지역'
  | '자연녹지지역';

interface MunicipalOrdinanceSpec {
  jurisdiction: string;
  ordinanceTitle: string;
  effectiveYear: number;
  limits: Partial<Record<OrdinanceDistrictKey, { bcrPct: number; farPct: number }>>;
}

const SEOUL_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '서울특별시',
  ordinanceTitle: '서울시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종전용주거지역: { bcrPct: 50, farPct: 100 },
    제2종전용주거지역: { bcrPct: 40, farPct: 150 },
    제1종일반주거지역: { bcrPct: 60, farPct: 150 },
    제2종일반주거지역: { bcrPct: 60, farPct: 200 },
    제3종일반주거지역: { bcrPct: 50, farPct: 250 },
    준주거지역: { bcrPct: 60, farPct: 400 },
    중심상업지역: { bcrPct: 60, farPct: 1000 },
    일반상업지역: { bcrPct: 60, farPct: 800 },
    근린상업지역: { bcrPct: 60, farPct: 600 },
    유통상업지역: { bcrPct: 60, farPct: 600 },
    준공업지역: { bcrPct: 60, farPct: 400 },
    일반공업지역: { bcrPct: 60, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 50 },
  },
};

const BUSAN_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '부산광역시',
  ordinanceTitle: '부산시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종전용주거지역: { bcrPct: 50, farPct: 100 },
    제2종전용주거지역: { bcrPct: 50, farPct: 150 },
    제1종일반주거지역: { bcrPct: 60, farPct: 200 },
    제2종일반주거지역: { bcrPct: 60, farPct: 220 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 60, farPct: 450 },
    중심상업지역: { bcrPct: 80, farPct: 1300 },
    일반상업지역: { bcrPct: 70, farPct: 1000 },
    근린상업지역: { bcrPct: 70, farPct: 700 },
    유통상업지역: { bcrPct: 70, farPct: 900 },
    준공업지역: { bcrPct: 60, farPct: 380 },
    일반공업지역: { bcrPct: 60, farPct: 300 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const DAEGU_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '대구광역시',
  ordinanceTitle: '대구시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종전용주거지역: { bcrPct: 50, farPct: 100 },
    제2종전용주거지역: { bcrPct: 50, farPct: 150 },
    제1종일반주거지역: { bcrPct: 60, farPct: 200 },
    제2종일반주거지역: { bcrPct: 60, farPct: 250 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 450 },
    중심상업지역: { bcrPct: 80, farPct: 1300 },
    일반상업지역: { bcrPct: 80, farPct: 1000 },
    근린상업지역: { bcrPct: 70, farPct: 700 },
    유통상업지역: { bcrPct: 80, farPct: 900 },
    준공업지역: { bcrPct: 70, farPct: 400 },
    일반공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const INCHEON_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '인천광역시',
  ordinanceTitle: '인천시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종전용주거지역: { bcrPct: 50, farPct: 100 },
    제2종전용주거지역: { bcrPct: 50, farPct: 150 },
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 250 },
    제3종일반주거지역: { bcrPct: 50, farPct: 300 },
    준주거지역: { bcrPct: 70, farPct: 500 },
    중심상업지역: { bcrPct: 80, farPct: 1300 },
    일반상업지역: { bcrPct: 70, farPct: 1000 },
    근린상업지역: { bcrPct: 70, farPct: 700 },
    유통상업지역: { bcrPct: 70, farPct: 900 },
    준공업지역: { bcrPct: 70, farPct: 400 },
    일반공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const GWANGJU_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '광주광역시',
  ordinanceTitle: '광주시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 220 },
    제3종일반주거지역: { bcrPct: 50, farPct: 250 },
    준주거지역: { bcrPct: 60, farPct: 400 },
    중심상업지역: { bcrPct: 80, farPct: 1200 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const DAEJEON_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '대전광역시',
  ordinanceTitle: '대전시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 220 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 450 },
    중심상업지역: { bcrPct: 80, farPct: 1300 },
    일반상업지역: { bcrPct: 70, farPct: 1000 },
    근린상업지역: { bcrPct: 70, farPct: 700 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const ULSAN_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '울산광역시',
  ordinanceTitle: '울산시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 200 },
    제2종일반주거지역: { bcrPct: 60, farPct: 250 },
    제3종일반주거지역: { bcrPct: 50, farPct: 300 },
    준주거지역: { bcrPct: 70, farPct: 500 },
    중심상업지역: { bcrPct: 80, farPct: 1300 },
    일반상업지역: { bcrPct: 80, farPct: 1000 },
    근린상업지역: { bcrPct: 70, farPct: 700 },
    준공업지역: { bcrPct: 70, farPct: 400 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const SEJONG_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '세종특별자치시',
  ordinanceTitle: '세종시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 150 },
    제2종일반주거지역: { bcrPct: 60, farPct: 200 },
    제3종일반주거지역: { bcrPct: 50, farPct: 250 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    중심상업지역: { bcrPct: 80, farPct: 1100 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 60, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 80 },
  },
};

const SUWON_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '수원시',
  ordinanceTitle: '수원시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 230 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    중심상업지역: { bcrPct: 80, farPct: 1100 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const SEONGNAM_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '성남시',
  ordinanceTitle: '성남시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 230 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    중심상업지역: { bcrPct: 80, farPct: 1100 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 70, farPct: 360 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const YONGIN_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '용인시',
  ordinanceTitle: '용인시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 230 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const GOYANG_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '고양시',
  ordinanceTitle: '고양시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 220 },
    제3종일반주거지역: { bcrPct: 50, farPct: 250 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    중심상업지역: { bcrPct: 80, farPct: 1000 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 80 },
  },
};

const HWASEONG_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '화성시',
  ordinanceTitle: '화성시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 230 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    중심상업지역: { bcrPct: 80, farPct: 1100 },
    일반상업지역: { bcrPct: 70, farPct: 800 },
    근린상업지역: { bcrPct: 70, farPct: 600 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const GURI_ORDINANCE: MunicipalOrdinanceSpec = {
  jurisdiction: '구리시',
  ordinanceTitle: '구리시 도시계획조례',
  effectiveYear: 2025,
  limits: {
    제1종일반주거지역: { bcrPct: 60, farPct: 180 },
    제2종일반주거지역: { bcrPct: 60, farPct: 230 },
    제3종일반주거지역: { bcrPct: 50, farPct: 280 },
    준주거지역: { bcrPct: 70, farPct: 400 },
    일반상업지역: { bcrPct: 80, farPct: 1000 },
    근린상업지역: { bcrPct: 70, farPct: 700 },
    준공업지역: { bcrPct: 70, farPct: 350 },
    자연녹지지역: { bcrPct: 20, farPct: 100 },
  },
};

const BY_SIGUNGU_PREFIX4: Array<[string, MunicipalOrdinanceSpec]> = [
  ['4111', SUWON_ORDINANCE],
  ['4113', SEONGNAM_ORDINANCE],
  ['4146', YONGIN_ORDINANCE],
  ['4128', GOYANG_ORDINANCE],
  ['4159', HWASEONG_ORDINANCE],
  ['4131', GURI_ORDINANCE],
];

const BY_SIDO_CODE: Record<string, MunicipalOrdinanceSpec> = {
  '11': SEOUL_ORDINANCE,
  '26': BUSAN_ORDINANCE,
  '27': DAEGU_ORDINANCE,
  '28': INCHEON_ORDINANCE,
  '29': GWANGJU_ORDINANCE,
  '30': DAEJEON_ORDINANCE,
  '31': ULSAN_ORDINANCE,
  '36': SEJONG_ORDINANCE,
};

function resolveMunicipalOrdinanceSpec(pnu?: string | null, address?: string | null): MunicipalOrdinanceSpec | null {
  const cleanPnu = String(pnu ?? '').trim();
  const rawAddr = String(address ?? '').trim();

  // Synthetic/fictional addresses or placeholders must never match a real municipal ordinance.
  if (/(?:샘플|해오름|미래밸리|프라임거리|한빛구|가람구|가상|서원구|예시)/.test(rawAddr)) {
    return null;
  }

  if (/^\d{10,19}$/.test(cleanPnu)) {
    for (const [prefix, spec] of BY_SIGUNGU_PREFIX4) {
      if (cleanPnu.startsWith(prefix)) return spec;
    }
    const sido = cleanPnu.slice(0, 2);
    if (BY_SIDO_CODE[sido]) return BY_SIDO_CODE[sido];
  }

  if (!rawAddr) return null;
  if (/^(?:서울특별시|서울시|서울\s)/.test(rawAddr) || /(?:강남구|서초구|송파구|영등포구|마포구|용산구|종로구|중구|성동구|광진구|동대문구|성북구|강북구|도봉구|노원구|은평구|서대문구|양천구|강서구|구로구|금천구|동작구|관악구|강동구|중랑구)/.test(rawAddr)) {
    return SEOUL_ORDINANCE;
  }
  if (/^(?:부산광역시|부산시|부산\s)/.test(rawAddr)) return BUSAN_ORDINANCE;
  if (/^(?:대구광역시|대구시|대구\s)/.test(rawAddr)) return DAEGU_ORDINANCE;
  if (/^(?:인천광역시|인천시|인천\s)/.test(rawAddr)) return INCHEON_ORDINANCE;
  if (/^(?:광주광역시|광주시|광주\s)/.test(rawAddr)) return GWANGJU_ORDINANCE;
  if (/^(?:대전광역시|대전시|대전\s)/.test(rawAddr)) return DAEJEON_ORDINANCE;
  if (/^(?:울산광역시|울산시|울산\s)/.test(rawAddr)) return ULSAN_ORDINANCE;
  if (/^(?:세종특별자치시|세종시|세종\s)/.test(rawAddr)) return SEJONG_ORDINANCE;
  if (/수원시/.test(rawAddr)) return SUWON_ORDINANCE;
  if (/성남시/.test(rawAddr)) return SEONGNAM_ORDINANCE;
  if (/용인시/.test(rawAddr)) return YONGIN_ORDINANCE;
  if (/고양시/.test(rawAddr)) return GOYANG_ORDINANCE;
  if (/화성시/.test(rawAddr)) return HWASEONG_ORDINANCE;
  if (/구리시/.test(rawAddr)) return GURI_ORDINANCE;

  return null;
}

export function normalizeZoningDistrictKey(zoningDistrict?: string | null): OrdinanceDistrictKey | null {
  const s = String(zoningDistrict ?? '').replace(/\s+/g, '').trim();
  if (!s) return null;
  if (s.includes('제1종전용주거') || s.includes('1종전용주거')) return '제1종전용주거지역';
  if (s.includes('제2종전용주거') || s.includes('2종전용주거')) return '제2종전용주거지역';
  if (s.includes('제1종일반주거') || s.includes('1종일반주거')) return '제1종일반주거지역';
  if (s.includes('제2종일반주거') || s.includes('2종일반주거')) return '제2종일반주거지역';
  if (s.includes('제3종일반주거') || s.includes('3종일반주거')) return '제3종일반주거지역';
  if (s.includes('준주거')) return '준주거지역';
  if (s.includes('중심상업')) return '중심상업지역';
  if (s.includes('일반상업')) return '일반상업지역';
  if (s.includes('근린상업')) return '근린상업지역';
  if (s.includes('유통상업')) return '유통상업지역';
  if (s.includes('준공업')) return '준공업지역';
  if (s.includes('일반공업')) return '일반공업지역';
  if (s.includes('자연녹지')) return '자연녹지지역';
  return null;
}

export interface MunicipalOrdinanceReference {
  bcrPct: number;
  farPct: number;
  ordinanceTitle: string;
  effectiveYear: number;
  jurisdiction: string;
  referenceLabel: string;
}

/**
 * PNU 또는 주소 기반 지자체 도시계획조례 참고 한도 조회.
 * 절대 "법정"이라는 단어를 생성하지 않습니다 (Rule 77).
 */
export function lookupMunicipalZoningOrdinance(params: {
  pnu?: string | null;
  address?: string | null;
  zoningDistrict?: string | null;
}): MunicipalOrdinanceReference | null {
  const spec = resolveMunicipalOrdinanceSpec(params.pnu, params.address);
  if (!spec) return null;
  const key = normalizeZoningDistrictKey(params.zoningDistrict);
  if (!key) return null;
  const entry = spec.limits[key];
  if (!entry) return null;
  return {
    bcrPct: entry.bcrPct,
    farPct: entry.farPct,
    ordinanceTitle: spec.ordinanceTitle,
    effectiveYear: spec.effectiveYear,
    jurisdiction: spec.jurisdiction,
    referenceLabel: `조례 기준 ${entry.bcrPct}% / ${entry.farPct}% (${spec.ordinanceTitle} · 지구단위 별도 확인)`,
  };
}

export interface Article84EvaluationResult {
  rule: 'article84_weighted_under_limit' | 'article84_separate_over_limit' | 'article84_green_separate';
  minZoneAreaSqm?: number;
  limitThresholdSqm?: number;
  weightedBcrPct?: number;
  weightedFarPct?: number;
  summary: string;
}

/**
 * 2개 이상 용도지역 혼재 필지에 대해 국토계획법 제84조(시행령 제94조) 기준을 평가합니다.
 * - 녹지지역 혼재 시 각 부분 규정 개별 적용 원칙 (특례 별도 검토)
 * - 최소 부분 면적이 330㎡ 이하(노선상업지역 660㎡ 이하)일 때 건폐·용적률 면적 가중평균 + 건축제한은 최대면적 기준
 * - 기준 초과 시 각 용도지역별 개별 적용 (단일 가중률 미적용)
 */
export function evaluateNationalPlanningArticle84(params: {
  zoningShares?: Array<{ zone: string; areaSqm?: number; totalAreaSqm?: number; sharePct: number }> | null;
  totalAreaSqm?: number | null;
  pnu?: string | null;
  address?: string | null;
  isRoadsideStripCommercial?: boolean;
}): Article84EvaluationResult | null {
  const shares = params.zoningShares;
  if (!Array.isArray(shares) || shares.length < 2) return null;

  const fallbackTotal = Number(params.totalAreaSqm || 0) || 0;
  const resolvedTotal =
    shares[0]?.totalAreaSqm && shares[0].totalAreaSqm > 0
      ? Number(shares[0].totalAreaSqm)
      : fallbackTotal > 0
        ? fallbackTotal
        : shares.reduce((s, item) => s + (Number(item.areaSqm) || 0), 0);

  const areaPerZone = shares.map((item) => {
    const a = Number(item.areaSqm || 0);
    if (a > 0) return a;
    if (resolvedTotal > 0 && item.sharePct > 0) return (resolvedTotal * item.sharePct) / 100;
    return 0;
  });
  const positiveAreas = areaPerZone.filter((a) => a > 0);
  const minZoneAreaSqm = positiveAreas.length > 0 ? Math.min(...positiveAreas) : 0;
  const limitSqm = params.isRoadsideStripCommercial ? 660 : 330;

  // 녹지지역 혼재 시 특칙 예외(녹지 최소 부분) 판단 전에는 개별 적용 원칙
  if (shares.some((s) => /녹지/.test(String(s.zone || '')))) {
    return {
      rule: 'article84_green_separate',
      ...(minZoneAreaSqm > 0 ? { minZoneAreaSqm: Math.round(minZoneAreaSqm * 10) / 10 } : {}),
      limitThresholdSqm: limitSqm,
      summary:
        '국토계획법 제84조(녹지지역 혼재): 각 용도지역별 건폐·용적률 개별 적용 원칙 (녹지 최소 부분 특례·인허가 별도 확인)',
    };
  }

  // 최소 부분 면적이 기준 이하(<= 330㎡ 또는 노선상업 <= 660㎡)일 때 건폐·용적률 가중평균
  if (minZoneAreaSqm > 0 && minZoneAreaSqm <= limitSqm) {
    let weightSum = 0;
    let bcrWeighted = 0;
    let farWeighted = 0;
    let allResolved = true;
    let ordTitle = '';

    for (const item of shares) {
      const ref = lookupMunicipalZoningOrdinance({
        pnu: params.pnu,
        address: params.address,
        zoningDistrict: item.zone,
      });
      if (!ref || !(item.sharePct > 0)) {
        allResolved = false;
        break;
      }
      ordTitle = ref.ordinanceTitle;
      bcrWeighted += ref.bcrPct * item.sharePct;
      farWeighted += ref.farPct * item.sharePct;
      weightSum += item.sharePct;
    }

    if (allResolved && weightSum > 0) {
      const weightedBcrPct = Math.round((bcrWeighted / weightSum) * 10) / 10;
      const weightedFarPct = Math.round((farWeighted / weightSum) * 10) / 10;
      return {
        rule: 'article84_weighted_under_limit',
        minZoneAreaSqm: Math.round(minZoneAreaSqm * 10) / 10,
        limitThresholdSqm: limitSqm,
        weightedBcrPct,
        weightedFarPct,
        summary: `국토계획법 제84조(${limitSqm}㎡ 이하): 건폐·용적 조례 가중평균 참고 ${weightedBcrPct}% / ${weightedFarPct}% · 건축제한은 최대면적 기준 (${ordTitle} · 인허가 확인 필요)`,
      };
    }

    return {
      rule: 'article84_weighted_under_limit',
      minZoneAreaSqm: Math.round(minZoneAreaSqm * 10) / 10,
      limitThresholdSqm: limitSqm,
      summary: `국토계획법 제84조(최소 용도지역 면적 ${limitSqm}㎡ 이하): 단일 대지·합필 전제 시 건폐율·용적률 가중평균 적용 검토 (관할 조례·인허가 확인 필요)`,
    };
  }

  return {
    rule: 'article84_separate_over_limit',
    ...(minZoneAreaSqm > 0 ? { minZoneAreaSqm: Math.round(minZoneAreaSqm * 10) / 10 } : {}),
    limitThresholdSqm: limitSqm,
    summary: `국토계획법 제84조(${limitSqm}㎡ 초과): 각 용도지역별 건폐·용적률·건축제한 개별 적용 원칙 (단일 가중률 미적용 · 인허가 확인 필요)`,
  };
}
