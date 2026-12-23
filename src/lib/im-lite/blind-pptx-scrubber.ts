/**
 * Deep blind scrubbing helper for PPTX/PDF export inputs when
 * `disclosurePolicy.hideAddressDetail` is enabled.
 *
 * Ensures multi-parcel lot numbers (e.g. `289-10`, `289-11`), 19-digit PNUs,
 * raw addresses, and proprietary building names never enter PPTX slide binders
 * before leak-scanning runs.
 */
import {
  maskImAddressToDong,
  type ImDisclosurePolicy,
} from '@/domain/building/mobile-im/disclosure-policy';
import {
  sanitizeTextWithDisclosurePolicy,
  type DisclosureDenyTokens,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { stripLotNumberForPublicCopy } from '@/domain/building/mobile-im/workspace-ai-enhancer';

function maskParcelsArray(arr: unknown): unknown {
  if (!Array.isArray(arr)) return arr;
  return arr.map((p: any, idx: number) => {
    if (!p || typeof p !== 'object') return p;
    const next: Record<string, any> = { ...p };
    delete next.pnu;
    if ('jibun' in next) next.jibun = `필지 ${idx + 1}`;
    if ('address' in next) next.address = `필지 ${idx + 1}`;
    if ('label' in next && typeof next.label === 'string') {
      next.label = stripLotNumberForPublicCopy(next.label);
    }
    return next;
  });
}

const GENERIC_BLDG_NAMES = new Set([
  '빌딩',
  '상업용 빌딩',
  '근생빌딩',
  '사옥빌딩',
  '꼬마빌딩',
  '상가빌딩',
  '건물',
]);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scrubString(
  val: unknown,
  role: 'title' | 'prose',
  policy: ImDisclosurePolicy,
  denyTokens?: DisclosureDenyTokens,
  extraBuildingNames: readonly string[] = [],
): string {
  if (typeof val !== 'string') return '';
  let text = sanitizeTextWithDisclosurePolicy(val, role, policy, denyTokens);
  text = stripLotNumberForPublicCopy(text);
  for (const name of extraBuildingNames) {
    text = text.replace(new RegExp(escapeRegExp(name), 'g'), '');
  }
  return text.replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

export function scrubBodyForBlindPptxExport<T extends Record<string, any>>(
  rawBody: T,
  policy: ImDisclosurePolicy,
  denyTokens?: DisclosureDenyTokens,
): T {
  if (!policy.hideAddressDetail || !rawBody || typeof rawBody !== 'object') {
    return rawBody;
  }

  const out: Record<string, any> = { ...rawBody };
  const extraNameSet = new Set<string>();
  const collectName = (candidate: unknown) => {
    if (typeof candidate !== 'string') return;
    const trimmed = candidate.trim();
    if (trimmed.length >= 2 && !GENERIC_BLDG_NAMES.has(trimmed)) {
      extraNameSet.add(trimmed);
    }
  };
  collectName(out.building_name);
  collectName(out.buildingName);
  collectName(out.rawBuildingName);
  collectName(out.internalBuildingName);
  if (out.ssot_summary && typeof out.ssot_summary === 'object') {
    collectName(out.ssot_summary.building_name);
    collectName(out.ssot_summary.buildingName);
    collectName(out.ssot_summary.rawBuildingName);
    collectName(out.ssot_summary.internalBuildingName);
  }
  const extraBuildingNames = Array.from(extraNameSet).sort((a, b) => b.length - a.length);

  const stripKeys = (obj: Record<string, any>) => {
    delete obj.pnu;
    delete obj.pnus;
    delete obj.building_name;
    delete obj.buildingName;
    delete obj.rawBuildingName;
    delete obj.internalBuildingName;
    delete obj.jibun_address;
    delete obj.road_address;
    delete obj.resolved_address;
  };
  stripKeys(out);

  if (typeof out.address === 'string' && out.address.trim()) {
    out.address = stripLotNumberForPublicCopy(maskImAddressToDong(out.address, policy));
  }
  if (typeof out.title === 'string' && out.title.trim()) {
    out.title = scrubString(out.title, 'title', policy, denyTokens, extraBuildingNames);
  }
  if (out.parcels) {
    out.parcels = maskParcelsArray(out.parcels);
  }

  if (out.ssot_summary && typeof out.ssot_summary === 'object') {
    const s: Record<string, any> = { ...out.ssot_summary };
    stripKeys(s);
    if (typeof s.address === 'string' && s.address.trim()) {
      s.address = stripLotNumberForPublicCopy(maskImAddressToDong(s.address, policy));
    }
    if (s.parcels) {
      s.parcels = maskParcelsArray(s.parcels);
    }
    out.ssot_summary = s;
  }

  if (out.enrichment && typeof out.enrichment === 'object') {
    const enr: Record<string, any> = { ...out.enrichment };
    stripKeys(enr);
    if (enr.meta && typeof enr.meta === 'object') {
      const m: Record<string, any> = { ...enr.meta };
      stripKeys(m);
      if (typeof m.address === 'string' && m.address.trim()) {
        m.address = stripLotNumberForPublicCopy(maskImAddressToDong(m.address, policy));
      }
      enr.meta = m;
    }
    out.enrichment = enr;
  }

  const scrubHighlights = (list: unknown) => {
    if (!Array.isArray(list)) return list;
    return list.map((item: any) => {
      if (typeof item === 'string') {
        return scrubString(item, 'prose', policy, denyTokens, extraBuildingNames);
      }
      if (item && typeof item === 'object') {
        return {
          ...item,
          ...(typeof item.headline === 'string'
            ? { headline: scrubString(item.headline, 'title', policy, denyTokens, extraBuildingNames) }
            : {}),
          ...(typeof item.title === 'string'
            ? { title: scrubString(item.title, 'title', policy, denyTokens, extraBuildingNames) }
            : {}),
          ...(typeof item.brief === 'string'
            ? { brief: scrubString(item.brief, 'prose', policy, denyTokens, extraBuildingNames) }
            : {}),
          ...(typeof item.body === 'string'
            ? { body: scrubString(item.body, 'prose', policy, denyTokens, extraBuildingNames) }
            : {}),
          ...(Array.isArray(item.bullets)
            ? {
                bullets: item.bullets.map((b: unknown) =>
                  typeof b === 'string' ? scrubString(b, 'prose', policy, denyTokens, extraBuildingNames) : b,
                ),
              }
            : {}),
        };
      }
      return item;
    });
  };

  if (out.axiosHighlights) out.axiosHighlights = scrubHighlights(out.axiosHighlights);
  if (out.axios_highlights) out.axios_highlights = scrubHighlights(out.axios_highlights);
  if (out.highlights) out.highlights = scrubHighlights(out.highlights);
  if (out.key_points) out.key_points = scrubHighlights(out.key_points);
  if (out.points) out.points = scrubHighlights(out.points);

  return out as T;
}

export function scrubBuildingForBlindPptxExport<T extends Record<string, any> | null | undefined>(
  building: T,
  policy: ImDisclosurePolicy,
): T {
  if (!building || !policy.hideAddressDetail || typeof building !== 'object') {
    return building;
  }
  const cloned: Record<string, any> = { ...building };
  delete cloned.pnu;
  delete cloned.building_name;
  delete cloned.buildingName;
  delete cloned.name;
  if (typeof cloned.address === 'string' && cloned.address.trim()) {
    cloned.address = stripLotNumberForPublicCopy(maskImAddressToDong(cloned.address, policy));
  }
  return cloned as T;
}
