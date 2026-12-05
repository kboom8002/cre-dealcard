/**
 * src/domain/external/active-region-resolver.ts
 * WP-P1-2: 활성 브로커 주력 권역 기반 하이퍼로컬 동적 ETL 권역 리졸버 (8대 권역 지원).
 *
 * 원칙:
 *  - 고정 3권역(gbd, seongsu, ybd) 대신 `broker_profiles.specialty_regions` 분포를 집계해 우선순위 순으로 수집한다.
 *  - 가짜/하드코딩 PNU 호출 금지: `building_ssot_lite`에 등록된 실제 19자리 PNU가 있을 때만 공시지가 API 대상을 반환한다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BROKER_REGION_PRESETS } from '@/domain/magazine/broker-preferences';

export interface ActiveRegionTarget {
  presetId: string;
  label: string;
  lawdCd: string;
  districtCode: string;
  brokerCount: number;
}

interface RegionGovMeta {
  lawdCd: string;
  districtCode: string;
}

const REGION_GOV_META: Readonly<Record<string, RegionGovMeta>> = {
  gbd: { lawdCd: '11680', districtCode: 'D002' },
  seongsu: { lawdCd: '11200', districtCode: 'D001' },
  ybd: { lawdCd: '11560', districtCode: 'D003' },
  mapo: { lawdCd: '11440', districtCode: 'D004' },
  cbd: { lawdCd: '11110', districtCode: 'D005' },
  songpa: { lawdCd: '11710', districtCode: 'D006' },
  bundang: { lawdCd: '41135', districtCode: 'D007' },
  west_gyeonggi: { lawdCd: '28237', districtCode: 'D008' },
};

const DEFAULT_FALLBACK_ORDER = ['gbd', 'seongsu', 'ybd', 'mapo', 'cbd'] as const;
const VALID_PNU_RE = /^\d{19}$/;

export function matchBrokerRegionPresetId(rawRegion: string): string | null {
  const clean = rawRegion.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();

  for (const preset of BROKER_REGION_PRESETS) {
    if (preset.id.toLowerCase() === lower) return preset.id;
    if (clean.includes(preset.label) || clean.includes(preset.shortLabel)) return preset.id;
    if (preset.keywords.some((kw) => clean.toLowerCase().includes(kw.toLowerCase()))) {
      return preset.id;
    }
  }
  return null;
}

export function rankActiveBrokerRegions(
  brokerInputs: Array<{ specialtyRegions?: string[] | null }>,
  opts: { minRegions?: number; maxRegions?: number } = {},
): ActiveRegionTarget[] {
  const minRegions = Math.max(1, opts.minRegions ?? 5);
  const maxRegions = Math.max(minRegions, opts.maxRegions ?? 8);

  const counts = new Map<string, number>();
  for (const b of brokerInputs) {
    const seenForBroker = new Set<string>();
    for (const raw of b.specialtyRegions ?? []) {
      if (typeof raw !== 'string') continue;
      const presetId = matchBrokerRegionPresetId(raw);
      if (presetId && REGION_GOV_META[presetId]) {
        seenForBroker.add(presetId);
      }
    }
    for (const pid of seenForBroker) {
      counts.set(pid, (counts.get(pid) ?? 0) + 1);
    }
  }

  const orderedIds = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id);

  for (const fallbackId of DEFAULT_FALLBACK_ORDER) {
    if (orderedIds.length >= minRegions) break;
    if (!orderedIds.includes(fallbackId)) {
      orderedIds.push(fallbackId);
    }
  }

  return orderedIds.slice(0, maxRegions).map((presetId) => {
    const preset = BROKER_REGION_PRESETS.find((p) => p.id === presetId);
    const gov = REGION_GOV_META[presetId] ?? REGION_GOV_META.gbd;
    return {
      presetId,
      label: preset?.label ?? presetId,
      lawdCd: gov.lawdCd,
      districtCode: gov.districtCode,
      brokerCount: counts.get(presetId) ?? 0,
    };
  });
}

export async function resolveActiveBrokerRegions(
  supabase: SupabaseClient,
  opts: { minRegions?: number; maxRegions?: number; maxRealPnus?: number } = {},
): Promise<{
  regions: ActiveRegionTarget[];
  realBuildingPnus: string[];
}> {
  let brokerRows: Array<{ specialtyRegions?: string[] | null }> = [];
  try {
    const { data } = await supabase
      .from('broker_profiles')
      .select('specialty_regions')
      .limit(300);
    if (Array.isArray(data)) {
      brokerRows = data.map((r) => ({
        specialtyRegions: Array.isArray((r as { specialty_regions?: unknown }).specialty_regions)
          ? ((r as { specialty_regions: string[] }).specialty_regions)
          : null,
      }));
    }
  } catch {
    brokerRows = [];
  }

  const regions = rankActiveBrokerRegions(brokerRows, opts);

  const realBuildingPnus: string[] = [];
  const maxPnus = Math.max(0, opts.maxRealPnus ?? 5);
  if (maxPnus > 0) {
    try {
      const { data: bRows } = await supabase
        .from('building_ssot_lite')
        .select('pnu')
        .not('pnu', 'is', null)
        .limit(40);
      if (Array.isArray(bRows)) {
        const seenSigungu = new Set<string>();
        for (const row of bRows) {
          const pnu = String((row as { pnu?: unknown }).pnu ?? '').trim();
          if (!VALID_PNU_RE.test(pnu)) continue;
          const sigungu = pnu.slice(0, 5);
          if (seenSigungu.has(sigungu)) continue;
          seenSigungu.add(sigungu);
          realBuildingPnus.push(pnu);
          if (realBuildingPnus.length >= maxPnus) break;
        }
      }
    } catch {
      // pnu 컬럼 부재 또는 비어있을 경우 가짜 PNU 호출 없이 빈 배열 반환
    }
  }

  return { regions, realBuildingPnus };
}
