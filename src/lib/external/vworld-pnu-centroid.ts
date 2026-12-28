/**
 * @file src/lib/external/vworld-pnu-centroid.ts
 * @description Shared helpers for resolving WGS84 centroids from a 19-digit PNU
 * via V-World Data API and deriving secondary 19-digit PNUs for multi-parcel lots
 * inside the same legal dong.
 */

import {
  getVWorldApiKey,
  getVWorldDomain,
  getVWorldReferer,
} from '@/lib/external/vworld-config';

const PNU_RE = /^\d{19}$/;

export function isValidKoreanCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 33 &&
    lat <= 43 &&
    lng >= 124 &&
    lng <= 132
  );
}

/**
 * Derive a 19-digit PNU for a sibling parcel sharing the same 10-digit legal dong code.
 * Example: primary `1144012200103720015` + jibun `"합정동 372-16"` -> `"1144012200103720016"`.
 */
export function deriveSecondaryParcelPnu(
  primaryPnu: string | null | undefined,
  jibunText: string | null | undefined,
): string | null {
  const base = String(primaryPnu || '').trim();
  if (!PNU_RE.test(base)) return null;
  const raw = String(jibunText || '').trim();
  if (!raw) return null;
  const m = raw.match(/(산\s*)?(\d{1,4})(?:-(\d{1,4}))?(?:번지)?\s*$/);
  if (!m) return null;
  const isMount = Boolean(m[1]);
  const bon = String(parseInt(m[2], 10)).padStart(4, '0');
  const bu = String(parseInt(m[3] || '0', 10)).padStart(4, '0');
  if (bon === '0000' || bon.includes('NaN')) return null;
  const derived = `${base.slice(0, 10)}${isMount ? '2' : '1'}${bon}${bu}`;
  return PNU_RE.test(derived) ? derived : null;
}

/**
 * Resolve WGS84 centroid for a 19-digit PNU via V-World Data API when lat/lng
 * query parameters or stored coordinates are missing.
 */
export async function resolveCentroidByPnu(
  pnu: string,
): Promise<{ lat: number; lng: number } | null> {
  const cleanPnu = String(pnu || '').trim();
  if (!PNU_RE.test(cleanPnu)) return null;
  const apiKey = getVWorldApiKey();
  if (!apiKey) return null;

  const isBonbun = cleanPnu.slice(15) === '0000';
  const layerOrder = isBonbun
    ? ['LP_PA_CBND_BONBUN', 'LP_PA_CBND_BUBUN']
    : ['LP_PA_CBND_BUBUN', 'LP_PA_CBND_BONBUN'];
  const domain = getVWorldDomain();
  const referer = getVWorldReferer();

  for (const layer of layerOrder) {
    try {
      const url =
        `https://api.vworld.kr/req/data?service=data&request=GetFeature` +
        `&data=${layer}&key=${apiKey}&domain=${encodeURIComponent(domain)}` +
        `&format=json&geometry=true&attribute=true&crs=EPSG:4326` +
        `&attrFilter=pnu:=:${cleanPnu}`;
      const res = await fetch(url, {
        headers: { Referer: referer },
        signal: AbortSignal.timeout(7_000),
      });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      const features = json?.response?.result?.featureCollection?.features;
      if (!Array.isArray(features) || features.length === 0) continue;

      let sumLng = 0;
      let sumLat = 0;
      let count = 0;
      for (const feat of features) {
        const geom = feat?.geometry;
        const ring: unknown =
          geom?.type === 'Polygon'
            ? geom.coordinates?.[0]
            : geom?.type === 'MultiPolygon'
              ? geom.coordinates?.[0]?.[0]
              : null;
        if (!Array.isArray(ring)) continue;
        for (const pt of ring) {
          if (
            Array.isArray(pt) &&
            Number.isFinite(pt[0]) &&
            Number.isFinite(pt[1])
          ) {
            sumLng += Number(pt[0]);
            sumLat += Number(pt[1]);
            count += 1;
          }
        }
      }
      if (count > 0) {
        const lat = sumLat / count;
        const lng = sumLng / count;
        if (isValidKoreanCoord(lat, lng)) {
          return { lat, lng };
        }
      }
    } catch {
      // ignore and fall through to next layer
    }
  }
  return null;
}
