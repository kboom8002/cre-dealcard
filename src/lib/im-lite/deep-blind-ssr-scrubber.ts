/**
 * Recursive deep blind scrubber for `/im-lite/[buildingId]` SSR/RSC payloads.
 *
 * Guarantees zero leakage of lot numbers (e.g. `541-12`), 19-digit PNUs,
 * raw addresses, or 13-decimal coordinates anywhere inside serialized Next.js
 * Flight JSON (`heroCard`, `raw_address`, `photos[].url`, `sections[].content`,
 * `pptx_sections`, `parcels`, `basicImDocument`, etc.) when blind mode is active.
 */
import {
  formatImPublicTitle,
  maskImAddressToDong,
  type ImDisclosurePolicy,
} from '@/domain/building/mobile-im/disclosure-policy';
import { stripLotNumberForPublicCopy } from '@/domain/building/mobile-im/workspace-ai-enhancer';

const SENSITIVE_KEYS_TO_DELETE = new Set([
  'pnu',
  'pnus',
  'raw_address',
  'rawAddress',
  'jibun_address',
  'jibunAddress',
  'road_address',
  'roadAddress',
  'resolved_address',
  'resolvedAddress',
  'rawBuildingName',
  'internalBuildingName',
  'cadastralMapImage',
  'cadastral_map_image',
  'cadastralImage',
  'cadastralImageUrl',
  'private_memo',
  'privateMemo',
  'internal_memo',
  'internalMemo',
  'private_broker_memo',
  'privateBrokerMemo',
  'owner_phone',
  'ownerPhone',
]);

const ADDRESS_MASK_KEYS = new Set([
  'address',
  'fullName',
  'blindName',
  'maskedAddress',
  'siteAddress',
]);

const BUILDING_TITLE_MASK_KEYS = new Set([
  'title',
  'fullName',
  'blindName',
  'buildingName',
  'building_name',
  'bldNm',
  'ogTitle',
  'coverTitle',
  'shortTitle',
  'caption',
  'label',
  'headline',
  'summary',
]);

const COORD_KEYS = new Set(['lat', 'lng', 'latitude', 'longitude']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const PNU_19_RE = /\b\d{19}\b/g;
const LOT_TOKEN_RE = /(?:산\s*)?\d{1,4}-\d{1,4}/g;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectDenyTokens(
  node: unknown,
  out: Set<string>,
  dp: ImDisclosurePolicy,
  seen: WeakSet<object>,
  depth = 0,
): void {
  if (depth > 10 || node === null || node === undefined) return;
  if (typeof node === 'object') {
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) {
        collectDenyTokens(item, out, dp, seen, depth + 1);
      }
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string') {
        if (k === 'pnu' && /^\d{19}$/.test(v.trim())) {
          out.add(v.trim());
        } else if (
          dp.hideBuildingName !== false &&
          (k === 'buildingName' ||
            k === 'building_name' ||
            k === 'bldNm' ||
            k === 'rawBuildingName' ||
            k === 'internalBuildingName')
        ) {
          const cleanName = v.trim();
          if (
            cleanName.length >= 2 &&
            !/^(?:빌딩|근생|근생빌딩|근린생활시설|업무시설|상업용|오피스|사옥|상가|매물|본건)$/.test(cleanName)
          ) {
            const masked = formatImPublicTitle(cleanName, dp);
            if (masked !== cleanName || !/(?:동|구|시|시설|빌딩)$/.test(cleanName)) {
              out.add(cleanName);
            }
          }
        } else if (
          k === 'address' ||
          k === 'raw_address' ||
          k === 'rawAddress' ||
          k === 'jibun' ||
          k === 'jibun_address' ||
          k === 'jibunAddress' ||
          k === 'road_address' ||
          k === 'roadAddress' ||
          k === 'resolved_address' ||
          k === 'resolvedAddress'
        ) {
          for (const m of v.matchAll(LOT_TOKEN_RE)) {
            const tok = m[0].trim();
            // Skip phone prefixes / dates like 2026-12 or 010-0000
            if (tok.length >= 3 && !/^20\d{2}-\d{1,2}$/.test(tok) && !/^0\d{1,2}-\d{3,4}$/.test(tok)) {
              out.add(tok);
            }
          }
          for (const m of v.matchAll(PNU_19_RE)) {
            out.add(m[0]);
          }
        }
      } else if (v && typeof v === 'object') {
        collectDenyTokens(v, out, dp, seen, depth + 1);
      }
    }
  }
}

function rewriteCadastralUrl(raw: string, buildingId: string): string {
  if (UUID_RE.test(buildingId)) {
    return `/api/public/map/cadastral?buildingId=${encodeURIComponent(buildingId)}`;
  }
  return raw
    .replace(/([?&])(?:pnu|pnus|lat|lng|latitude|longitude)=[^&]*&?/gi, '$1')
    .replace(/[?&]+$/, '')
    .replace(/\?&/, '?');
}

function scrubStringValue(
  key: string,
  raw: string,
  buildingId: string,
  dp: ImDisclosurePolicy,
  denyTokens: readonly string[],
): string {
  if (!raw) return raw;
  if (UUID_RE.test(raw) || ISO_DATE_RE.test(raw)) return raw;
  if (raw.includes('/api/public/map/cadastral')) {
    return '';
  }
  if (raw.startsWith('data:')) return raw;
  // External/internal image/link URLs: strip cadastral URLs in dong-only mode and round static map coords
  if (/^https?:\/\//i.test(raw) || (raw.startsWith('/') && !raw.includes(' '))) {
    if (/(?:[?&])(?:pnu|pnus)=/i.test(raw)) {
      return '';
    }
    if (raw.includes('/api/public/map/static')) {
      return raw.replace(/([?&](?:lat|lng)=)(-?\d+\.\d{3})\d+/gi, '$1$2');
    }
    return raw;
  }

  let next = ADDRESS_MASK_KEYS.has(key)
    ? stripLotNumberForPublicCopy(maskImAddressToDong(raw, dp))
    : stripLotNumberForPublicCopy(raw);

  if (dp.hideBuildingName !== false && (BUILDING_TITLE_MASK_KEYS.has(key) || key === 'content')) {
    next = formatImPublicTitle(next, dp);
  }

  // Remove any inline cadastral URL embedded inside markdown prose when dong-only policy is active
  next = next.replace(/!\[[^\]]*\]\(\/api\/public\/map\/cadastral\?[^\s"')]*\)/gi, '');
  next = next.replace(/\/api\/public\/map\/cadastral\?[^\s"')]+/gi, '');
  next = next.replace(/(?:pnu|pnus)=\d{19}(?:,\d{19})*/gi, '');
  next = next.replace(PNU_19_RE, '');

  for (const tok of denyTokens) {
    next = next.replace(new RegExp(escapeRegExp(tok), 'g'), '빌딩');
  }
  next = next.replace(/빌딩\s*빌딩/g, '빌딩');

  // Only normalize whitespace when single-line to preserve markdown newlines
  if (!next.includes('\n')) {
    next = next.replace(/\s{2,}/g, ' ').trim();
  }
  return next;
}

function scrubNodeRecursive(
  node: unknown,
  key: string,
  buildingId: string,
  dp: ImDisclosurePolicy,
  denyTokens: readonly string[],
  seen: WeakSet<object>,
  depth = 0,
): unknown {
  if (depth > 14 || node === null || node === undefined) return node;
  if (typeof node === 'string') {
    return scrubStringValue(key, node, buildingId, dp, denyTokens);
  }
  if (typeof node === 'number') {
    if (COORD_KEYS.has(key) && Number.isFinite(node)) {
      return Math.round(node * 1000) / 1000;
    }
    return node;
  }
  if (typeof node !== 'object') return node;
  if (node instanceof Date) return node;
  if (seen.has(node)) return node;
  seen.add(node);

  if (Array.isArray(node)) {
    if (key === 'parcels') {
      return node.map((p: any, idx: number) => {
        if (!p || typeof p !== 'object') return p;
        const next: Record<string, any> = {};
        for (const [pk, pv] of Object.entries(p)) {
          if (SENSITIVE_KEYS_TO_DELETE.has(pk)) continue;
          if (pk === 'jibun' || pk === 'address') {
            next[pk] = `필지 ${idx + 1}`;
          } else {
            next[pk] = scrubNodeRecursive(pv, pk, buildingId, dp, denyTokens, seen, depth + 1);
          }
        }
        return next;
      });
    }
    if (key === 'photos' || key === 'photos_v2') {
      return node
        .filter((p: any) => {
          if (!p) return false;
          if (typeof p === 'string') return !p.includes('/api/public/map/cadastral');
          const cat = String(p.type || p.category || '').toLowerCase();
          const u = String(p.url || p.dataUrl || p.previewUrl || '').toLowerCase();
          if (cat === 'cadastral' || u.includes('/api/public/map/cadastral')) return false;
          return true;
        })
        .map((item) =>
          scrubNodeRecursive(item, key, buildingId, dp, denyTokens, seen, depth + 1),
        );
    }
    return node.map((item) =>
      scrubNodeRecursive(item, key, buildingId, dp, denyTokens, seen, depth + 1),
    );
  }

  const obj = node as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (SENSITIVE_KEYS_TO_DELETE.has(k)) {
      delete obj[k];
      continue;
    }
    obj[k] = scrubNodeRecursive(obj[k], k, buildingId, dp, denyTokens, seen, depth + 1);
  }
  return obj;
}

export function deepScrubBlindImPayloadForPublic<T>(
  doc: T,
  buildingId: string,
  dp: ImDisclosurePolicy,
): T {
  if (!doc || typeof doc !== 'object' || dp.hideAddressDetail === false) {
    return doc;
  }
  const denySet = new Set<string>();
  collectDenyTokens(doc, denySet, dp, new WeakSet<object>());
  const denyTokens = Array.from(denySet).sort((a, b) => b.length - a.length);
  return scrubNodeRecursive(
    doc,
    '',
    buildingId,
    dp,
    denyTokens,
    new WeakSet<object>(),
  ) as T;
}
