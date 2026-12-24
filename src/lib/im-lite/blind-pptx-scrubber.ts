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
  if ((!policy.hideAddressDetail && !policy.hideBuildingName) || !rawBody || typeof rawBody !== 'object') {
    return rawBody;
  }
  const hideAddr = Boolean(policy.hideAddressDetail);
  const hideBldg = Boolean(policy.hideBuildingName) || hideAddr;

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
  collectName(out.registerBuildingName);
  collectName(out.register_building_name);
  collectName(out.bldNm);
  collectName(out.bld_nm);
  if (out.ssot_summary && typeof out.ssot_summary === 'object') {
    collectName(out.ssot_summary.building_name);
    collectName(out.ssot_summary.buildingName);
    collectName(out.ssot_summary.rawBuildingName);
    collectName(out.ssot_summary.internalBuildingName);
    collectName(out.ssot_summary.bldNm);
    collectName(out.ssot_summary.bld_nm);
  }
  if (out.enrichment?.buildingRegister && typeof out.enrichment.buildingRegister === 'object') {
    collectName(out.enrichment.buildingRegister.buildingName);
    collectName(out.enrichment.buildingRegister.bldNm);
    collectName(out.enrichment.buildingRegister.bld_nm);
  }
  const extraBuildingNames = Array.from(extraNameSet).sort((a, b) => b.length - a.length);

  const stripKeys = (obj: Record<string, any>) => {
    if (hideAddr) {
      delete obj.pnu;
      delete obj.pnus;
      delete obj.jibun_address;
      delete obj.road_address;
      delete obj.resolved_address;
    }
    if (hideBldg) {
      delete obj.building_name;
      delete obj.buildingName;
      delete obj.rawBuildingName;
      delete obj.internalBuildingName;
      delete obj.registerBuildingName;
      delete obj.register_building_name;
      delete obj.bldNm;
      delete obj.bld_nm;
    }
  };
  stripKeys(out);

  if (hideAddr && typeof out.address === 'string' && out.address.trim()) {
    out.address = stripLotNumberForPublicCopy(maskImAddressToDong(out.address, policy));
  }
  if (typeof out.title === 'string' && out.title.trim()) {
    out.title = scrubString(out.title, 'title', policy, denyTokens, extraBuildingNames);
  }
  if (hideAddr && out.parcels) {
    out.parcels = maskParcelsArray(out.parcels);
  }

  if (out.ssot_summary && typeof out.ssot_summary === 'object') {
    const s: Record<string, any> = { ...out.ssot_summary };
    stripKeys(s);
    if (hideAddr && typeof s.address === 'string' && s.address.trim()) {
      s.address = stripLotNumberForPublicCopy(maskImAddressToDong(s.address, policy));
    }
    if (hideAddr && s.parcels) {
      s.parcels = maskParcelsArray(s.parcels);
    }
    out.ssot_summary = s;
  }

  if (out.enrichment && typeof out.enrichment === 'object') {
    const enr: Record<string, any> = { ...out.enrichment };
    stripKeys(enr);
    if (enr.buildingRegister && typeof enr.buildingRegister === 'object') {
      const br: Record<string, any> = { ...enr.buildingRegister };
      stripKeys(br);
      if (hideAddr && typeof br.platPlc === 'string' && br.platPlc.trim()) {
        br.platPlc = stripLotNumberForPublicCopy(maskImAddressToDong(br.platPlc, policy));
      }
      if (hideAddr && typeof br.newPlatPlc === 'string' && br.newPlatPlc.trim()) {
        br.newPlatPlc = stripLotNumberForPublicCopy(maskImAddressToDong(br.newPlatPlc, policy));
      }
      enr.buildingRegister = br;
    }
    if (enr.meta && typeof enr.meta === 'object') {
      const m: Record<string, any> = { ...enr.meta };
      stripKeys(m);
      if (hideAddr && typeof m.address === 'string' && m.address.trim()) {
        m.address = stripLotNumberForPublicCopy(maskImAddressToDong(m.address, policy));
      }
      enr.meta = m;
    }
    out.enrichment = enr;
  }

  for (const proseKey of ['handover_note', 'handoverNote', 'closing_line', 'closingLine', 'subtitle', 'transportNote'] as const) {
    if (typeof out[proseKey] === 'string' && out[proseKey].trim()) {
      out[proseKey] = scrubString(out[proseKey], 'prose', policy, denyTokens, extraBuildingNames);
    }
  }

  if (out.heroCard && typeof out.heroCard === 'object') {
    const hc: Record<string, any> = { ...out.heroCard };
    stripKeys(hc);
    if (hideAddr && typeof hc.address === 'string' && hc.address.trim()) {
      hc.address = stripLotNumberForPublicCopy(maskImAddressToDong(hc.address, policy));
    }
    for (const k of ['hookText', 'keyInvestmentPoint'] as const) {
      if (typeof hc[k] === 'string' && hc[k].trim()) {
        hc[k] = scrubString(hc[k], 'prose', policy, denyTokens, extraBuildingNames);
      }
    }
    if (Array.isArray(hc.keyPoints)) {
      hc.keyPoints = hc.keyPoints.map((kp: unknown) =>
        typeof kp === 'string' ? scrubString(kp, 'prose', policy, denyTokens, extraBuildingNames) : kp,
      );
    }
    out.heroCard = hc;
  }

  if (out.broker_extras && typeof out.broker_extras === 'object') {
    const be: Record<string, any> = { ...out.broker_extras };
    for (const k of ['location_note', 'regulation_note', 'comps_note'] as const) {
      if (typeof be[k] === 'string' && be[k].trim()) {
        be[k] = scrubString(be[k], 'prose', policy, denyTokens, extraBuildingNames);
      }
    }
    for (const k of ['investment_points', 'post_acquisition_plan'] as const) {
      if (Array.isArray(be[k])) {
        be[k] = be[k].map((it: unknown) =>
          typeof it === 'string' ? scrubString(it, 'prose', policy, denyTokens, extraBuildingNames) : it,
        );
      }
    }
    out.broker_extras = be;
  }

  if (Array.isArray(out.sections)) {
    out.sections = out.sections.map((sec: any) => {
      if (!sec || typeof sec !== 'object') return sec;
      return {
        ...sec,
        ...(typeof sec.title === 'string' ? { title: scrubString(sec.title, 'title', policy, denyTokens, extraBuildingNames) } : {}),
        ...(typeof sec.markdown === 'string' ? { markdown: scrubString(sec.markdown, 'prose', policy, denyTokens, extraBuildingNames) } : {}),
        ...(typeof sec.content === 'string' ? { content: scrubString(sec.content, 'prose', policy, denyTokens, extraBuildingNames) } : {}),
      };
    });
  }

  const scrubDeepSkipBroker = (node: unknown, depth = 0): unknown => {
    if (depth > 8 || node === null || node === undefined) return node;
    if (typeof node === 'string') {
      if (/^https?:\/\//i.test(node) || (node.startsWith('/') && !node.includes(' ')) || node.startsWith('data:')) {
        return node;
      }
      return scrubString(node, 'prose', policy, denyTokens, extraBuildingNames);
    }
    if (Array.isArray(node)) {
      return node.map((item) => scrubDeepSkipBroker(item, depth + 1));
    }
    if (typeof node === 'object') {
      const nextObj: Record<string, any> = {};
      for (const [k, v] of Object.entries(node as Record<string, any>)) {
        if (k === 'broker' || k === 'brokerOffice' || k === 'broker_office' || k === 'brokerProfile' || k === 'broker_contact') {
          nextObj[k] = v;
        } else if (
          (hideAddr && (k === 'pnu' || k === 'pnus')) ||
          (hideBldg && (k === 'bldNm' || k === 'bld_nm' || k === 'rawBuildingName' || k === 'internalBuildingName'))
        ) {
          continue;
        } else if (hideAddr && k === 'address' && typeof v === 'string' && v.trim()) {
          nextObj[k] = stripLotNumberForPublicCopy(maskImAddressToDong(v, policy));
        } else {
          nextObj[k] = scrubDeepSkipBroker(v, depth + 1);
        }
      }
      return nextObj;
    }
    return node;
  };
  if (out.pptx_sections && typeof out.pptx_sections === 'object') {
    out.pptx_sections = scrubDeepSkipBroker(out.pptx_sections);
  }
  if (out.basicImDocument && typeof out.basicImDocument === 'object') {
    out.basicImDocument = scrubDeepSkipBroker(out.basicImDocument);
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
