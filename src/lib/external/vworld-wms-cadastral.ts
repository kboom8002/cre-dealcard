/**
 * @file vworld-wms-cadastral.ts
 * @description V-World WMS GetMap API를 통한 지적도(연속지적도) 이미지 취득
 *
 * D45: 배경 레이어(V-World Base 타일) 합성으로 고품질 지적도 제공
 * G-08: V-World WFS/Data API로 대상 필지 폴리곤을 가져와 골드 하이라이트 오버레이
 * 레이어: lp_pa_cbnd_bonbun (본번) + lp_pa_cbnd_bubun (부번)
 * 좌표계: EPSG:3857 (Web Mercator)
 *
 * 필지 맞춤 축척: 대상 필지(다필지 합집합) 폴리곤이 이미지 면적의 15% 이상(목표 20%)을 차지하고
 * 모든 필지가 여백 안쪽에 들어오도록 뷰포트를 폴리곤에서 직접 산출 (cadastral-viewport.ts).
 * 폴리곤을 얻지 못한 경우에만 기존 반경(radiusM) 기반 뷰포트로 폴백.
 *
 * Rule 66: SVG 오버레이에는 텍스트를 넣지 않는다 (단일 마커만). '본건' 라벨은 PPTX 네이티브 텍스트로
 * 렌더링하며, 마커 위치(0..1)는 결과 객체와 PNG tEXt 청크(map-overlay-meta.ts)에 함께 기록한다.
 */

import { getVWorldApiKey, getVWorldReferer, getVWorldDomain } from './vworld-config';
import { computeParcelViewport, ringsCentroid } from './cadastral-viewport';
import { embedMapMarkerMeta } from './map-overlay-meta';
import {
  buildNorthArrowSvg,
  buildScaleBarSvg,
} from '@/domain/building/mobile-im/pptx/utils/location-map-overlay';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('vworld-wms-cadastral');


let sharp: typeof import('sharp') | null = null;
try { sharp = require('sharp'); } catch { /* sharp 미설치 환경 무시 */ }

export interface CadastralMapResult {
  buffer: Buffer;
  base64: string; // 'image/png;base64,...'
  width: number;
  height: number;
  bbox: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat] (WGS84)
  _source: 'vworld_wms';
  /** 본건 마커 위치 (이미지 정규화 좌표 0..1) — PPTX 네이티브 '본건' 라벨 배치용 (PNG tEXt에도 기록) */
  marker?: { x: number; y: number } | null;
  /** 대상 필지 폴리곤 면적 / 이미지 면적 (폴리곤 취득 시에만) */
  parcelCoverage?: number | null;
  /** 뷰포트 산출 방식 */
  viewportMode?: 'parcel_fit' | 'radius';
  /** 필지 폴리곤 경계 오버레이 포함 여부 */
  hasPolygon?: boolean;
  /** 공간 BOX 폴백 등으로 보정된 실제 PNU (19자리) */
  resolvedPnu?: string | null;
  /** 용도지역 레이어(lt_c_uq111..114) 합성 여부 */
  hasZoningLayer?: boolean;
  /** 도시계획시설 도로(lt_c_upisuq151) 실픽셀 합성 여부 */
  hasUrbanRoadLayer?: boolean;
  /** 지구단위계획구역(lt_c_upisuq161) 실픽셀 합성 여부 */
  hasDistrictPlanLayer?: boolean;
}

/** EPSG:3857 원점 반경 */
const MERC_ORIGIN = 20037508.34;

interface Bbox3857 { minX: number; minY: number; maxX: number; maxY: number }

const VWORLD_MAINTENANCE_COOLDOWN_MS = 60_000;
let vworldMaintenanceUntilMs = 0;

export function isVWorldMaintenanceHtml(contentType: string, bodyText: string): boolean {
  const ct = String(contentType || '').toLowerCase();
  if (!ct.includes('text/html') && !/^\s*<!doctype\s+html/i.test(bodyText || '')) {
    return false;
  }
  return /브이월드|V-world|서비스\s*중단|점검/i.test(bodyText || '');
}

export function isVWorldMaintenanceActive(): boolean {
  return Date.now() < vworldMaintenanceUntilMs;
}

export function resetVWorldMaintenanceStateForTest(): void {
  vworldMaintenanceUntilMs = 0;
}

function markVWorldMaintenance(): void {
  vworldMaintenanceUntilMs = Date.now() + VWORLD_MAINTENANCE_COOLDOWN_MS;
}

/**
 * G-08: V-World Data API로 대상 PNU의 필지 폴리곤(GeoJSON)을 가져옵니다.
 * 실패 시 null 반환 (graceful fallback).
 */
async function fetchParcelPolygon(
  pnu: string,
  apiKey: string,
): Promise<Array<[number, number][]> | null> {
  if (isVWorldMaintenanceActive()) return null;
  try {
    const primaryDomain = getVWorldDomain();
    const altDomain = primaryDomain.startsWith('www.')
      ? primaryDomain.slice(4)
      : `www.${primaryDomain}`;
    const domainCandidates = [
      { domain: primaryDomain, referer: getVWorldReferer() },
      { domain: altDomain, referer: `https://${altDomain}/` },
    ];
    // PNU 부번이 0000이면 본번 필지 → BONBUN 레이어 우선
    const isBonbun = pnu.length >= 19 && pnu.slice(15) === '0000';
    const layerOrder = isBonbun
      ? ['LP_PA_CBND_BONBUN', 'LP_PA_CBND_BUBUN']
      : ['LP_PA_CBND_BUBUN', 'LP_PA_CBND_BONBUN'];

    let features: any[] | undefined;
    let lastStatus = 0;

    outer: for (const cand of domainCandidates) {
      for (const layer of layerOrder) {
        const url =
          `https://api.vworld.kr/req/data?service=data&request=GetFeature` +
          `&data=${layer}&key=${apiKey}&domain=${encodeURIComponent(cand.domain)}` +
          `&format=json&geometry=true&attribute=true&crs=EPSG:4326` +
          `&attrFilter=pnu:=:${pnu}`;
        const res = await fetch(url, {
          headers: { Referer: cand.referer },
          signal: AbortSignal.timeout(6_000),
        });
        lastStatus = res.status;
        const ct = res.headers.get('content-type') || '';
        if (ct.toLowerCase().includes('text/html')) {
          const html = await res.text().catch(() => '');
          if (isVWorldMaintenanceHtml(ct, html)) {
            markVWorldMaintenance();
            log.warn('[vworld-wfs] 브이월드 점검 응답 감지 — 60초 쿨다운 활성화');
            return null;
          }
          continue;
        }
        if (!res.ok) continue;
        const json = await res.json().catch(() => null);
        const found = json?.response?.result?.featureCollection?.features;
        if (Array.isArray(found) && found.length > 0) {
          features = found;
          break outer;
        }
      }
    }

    if (!features || features.length === 0) {
      log.warn(`[vworld-wfs] PNU ${pnu} 필지 조회 없음 (status=${lastStatus})`);
      return null;
    }

    // GeoJSON 좌표 추출 (Polygon 또는 MultiPolygon)
    const rings: Array<[number, number][]> = [];
    for (const feature of features) {
      const geom = feature.geometry;
      if (!geom) continue;
      if (geom.type === 'Polygon') {
        if (Array.isArray(geom.coordinates?.[0]) && geom.coordinates[0].length >= 3) {
          rings.push(geom.coordinates[0]);
        }
      } else if (geom.type === 'MultiPolygon') {
        for (const poly of geom.coordinates) {
          if (Array.isArray(poly?.[0]) && poly[0].length >= 3) {
            rings.push(poly[0]);
          }
        }
      }
    }
    log.info(`[vworld-wfs] ✅ PNU ${pnu} 폴리곤 취득 (${rings.length}개 링, ${rings.reduce((s, r) => s + r.length, 0)}개 정점)`);
    return rings.length > 0 ? rings : null;
  } catch (err) {
    log.warn({ err: err }, '[vworld-wfs] 필지 폴리곤 취득 실패:');
    return null;
  }
}

/** EPSG:3857 좌표 → 이미지 픽셀 좌표 */
function toPixel(x: number, y: number, bbox: Bbox3857, imgW: number, imgH: number): { px: number; py: number } {
  return {
    px: ((x - bbox.minX) / (bbox.maxX - bbox.minX)) * imgW,
    py: ((bbox.maxY - y) / (bbox.maxY - bbox.minY)) * imgH, // y축 반전
  };
}

function extractFeatureRingsWgs84(feature: any): Array<[number, number][]> {
  const rings: Array<[number, number][]> = [];
  const geom = feature?.geometry;
  if (!geom) return rings;
  if (geom.type === 'Polygon') {
    if (Array.isArray(geom.coordinates?.[0]) && geom.coordinates[0].length >= 3) {
      rings.push(geom.coordinates[0]);
    }
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      if (Array.isArray(poly?.[0]) && poly[0].length >= 3) {
        rings.push(poly[0]);
      }
    }
  }
  return rings;
}

function pointInRing2D(px: number, py: number, ring: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const NON_BUILDING_JIBUN_SUFFIX_RE = /(도|천|구|제|철|수)$/;

/**
 * PNU 기반 필지 조회가 누락/오류(폐지 지번·도로 필지 등)일 때,
 * 좌표 반경 BOX 공간 질의로 대지/건축물 필지 폴리곤과 실제 PNU를 역추적합니다.
 */
export async function fetchParcelPolygonByBox(
  lat: number,
  lng: number,
  apiKey: string,
  radiusM = 20,
  expectedPnu?: string,
): Promise<{ rings: Array<[number, number][]>; resolvedPnu: string | null } | null> {
  if (isVWorldMaintenanceActive()) return null;
  try {
    const dLat = radiusM / 111320;
    const dLng = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
    const minLng = (lng - dLng).toFixed(6);
    const minLat = (lat - dLat).toFixed(6);
    const maxLng = (lng + dLng).toFixed(6);
    const maxLat = (lat + dLat).toFixed(6);

    const primaryDomain = getVWorldDomain();
    const domainCandidates = [
      { domain: primaryDomain, referer: getVWorldReferer() },
      {
        domain: primaryDomain.startsWith('www.') ? primaryDomain.slice(4) : `www.${primaryDomain}`,
        referer: `https://${primaryDomain.startsWith('www.') ? primaryDomain.slice(4) : `www.${primaryDomain}`}/`,
      },
    ];

    const collectedFeatures: any[] = [];
    for (const cand of domainCandidates) {
      for (const layer of ['LP_PA_CBND_BUBUN', 'LP_PA_CBND_BONBUN']) {
        const url =
          `https://api.vworld.kr/req/data?service=data&request=GetFeature` +
          `&data=${layer}&key=${apiKey}&domain=${encodeURIComponent(cand.domain)}` +
          `&format=json&geometry=true&attribute=true&crs=EPSG:4326&size=15` +
          `&geomFilter=BOX(${minLng},${minLat},${maxLng},${maxLat})`;
        const res = await fetch(url, {
          headers: { Referer: cand.referer },
          signal: AbortSignal.timeout(6_000),
        }).catch(() => null);
        if (!res) continue;
        const ct = res.headers.get('content-type') || '';
        if (ct.toLowerCase().includes('text/html')) {
          const html = await res.text().catch(() => '');
          if (isVWorldMaintenanceHtml(ct, html)) {
            markVWorldMaintenance();
            log.warn('[vworld-wfs] 브이월드 점검 응답 감지(BOX) — 60초 쿨다운 활성화');
            return null;
          }
          continue;
        }
        if (!res.ok) continue;
        const json = await res.json().catch(() => null);
        const found = json?.response?.result?.featureCollection?.features;
        if (Array.isArray(found) && found.length > 0) {
          collectedFeatures.push(...found);
          break;
        }
      }
      if (collectedFeatures.length > 0) break;
    }

    if (collectedFeatures.length === 0) return null;

    // 도로('도')·하천('천')·구거('구') 등 비대지 지목 필지는 절대 본건으로 하이라이트하지 않음
    const candidates = collectedFeatures.filter((f) => {
      const jibun = String(f?.properties?.jibun || '').trim();
      return !jibun || !NON_BUILDING_JIBUN_SUFFIX_RE.test(jibun);
    });
    if (candidates.length === 0) return null;

    // expectedPnu(19자리)가 제공된 경우 산여부+본번+부번(뒤 9자리)이 일치하는 필지만 허용 (타인 인접 필지 오인 원천 차단)
    const cleanExpectedPnu = typeof expectedPnu === 'string' && /^\d{19}$/.test(expectedPnu.trim())
      ? expectedPnu.trim()
      : null;
    const pool = cleanExpectedPnu
      ? candidates.filter((f) => {
          const fp = typeof f?.properties?.pnu === 'string' ? f.properties.pnu.trim() : '';
          return /^\d{19}$/.test(fp) && fp.slice(10, 19) === cleanExpectedPnu.slice(10, 19);
        })
      : candidates;
    if (pool.length === 0) return null;

    const targetMerc = toEpsg3857(lat, lng);
    let best: { rings: Array<[number, number][]>; resolvedPnu: string | null; dist: number; contains: boolean } | null = null;

    for (const feat of pool) {
      const wgsRings = extractFeatureRingsWgs84(feat);
      if (wgsRings.length === 0) continue;
      const contains = wgsRings.some((r) => pointInRing2D(lng, lat, r));
      const mercRings = wgsRings.map((r) =>
        r
          .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
          .map(([pLng, pLat]) => {
            const p = toEpsg3857(pLat, pLng);
            return [p.x, p.y] as [number, number];
          }),
      );
      const centroid = ringsCentroid(mercRings);
      const dist = centroid ? Math.hypot(centroid.x - targetMerc.x, centroid.y - targetMerc.y) : Number.POSITIVE_INFINITY;
      const featPnu = typeof feat?.properties?.pnu === 'string' && /^\d{19}$/.test(feat.properties.pnu.trim())
        ? feat.properties.pnu.trim()
        : null;

      if (!best) {
        best = { rings: wgsRings, resolvedPnu: featPnu, dist, contains };
        continue;
      }
      if (contains && !best.contains) {
        best = { rings: wgsRings, resolvedPnu: featPnu, dist, contains };
      } else if (contains === best.contains && dist < best.dist) {
        best = { rings: wgsRings, resolvedPnu: featPnu, dist, contains };
      }
    }

    if (!best || (!best.contains && best.dist > 60)) return null;
    log.info(`[vworld-wfs] ✅ BOX 공간 폴백 필지 취득 (resolvedPnu=${best.resolvedPnu || 'N/A'}, dist=${best.dist.toFixed(1)}m, contains=${best.contains})`);
    return { rings: best.rings, resolvedPnu: best.resolvedPnu };
  } catch (err) {
    log.warn({ err }, '[vworld-wfs] BOX 공간 폴백 조회 실패:');
    return null;
  }
}

/**
 * G-08: 필지 폴리곤 좌표(EPSG:3857)를 이미지 픽셀 좌표로 변환 후 SVG 오버레이 생성.
 * 고대비 적색 테두리(#EF4444) + 외곽 백색 헤일로 + 반투명 적색 채움 + 본건 단일 마커 (텍스트 없음 — Rule 66).
 */
function buildPolygonSvgOverlay(
  rings3857: Array<Array<[number, number]>>,
  bboxEpsg3857: Bbox3857,
  imgW: number, imgH: number,
  marker: { px: number; py: number },
): Buffer | null {
  try {
    log.info(`[vworld-wfs] SVG 오버레이 생성: ${rings3857.length}개 링, bbox=(${bboxEpsg3857.minX.toFixed(0)},${bboxEpsg3857.minY.toFixed(0)})-(${bboxEpsg3857.maxX.toFixed(0)},${bboxEpsg3857.maxY.toFixed(0)}), img=${imgW}×${imgH}`);
    const polygonPaths: string[] = [];
    const ringPointsList = rings3857.map((ring) =>
      ring
        .map(([x, y]) => {
          const { px, py } = toPixel(x, y, bboxEpsg3857, imgW, imgH);
          return `${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(' '),
    );

    // 1. 외곽 흰색 테두리를 모든 폴리곤에 선행 배치 (인접 다필지 경계선 겹침 가독성 확보)
    for (const points of ringPointsList) {
      polygonPaths.push(`<polygon points="${points}" fill="none" stroke="#FFFFFF" stroke-width="8.5" stroke-linejoin="round" />`);
    }
    // 2. 고대비 적색 테두리 + 옅은 반투명 채움(내부 혼재 용도지역 색상 식별성 보존) + 다필지 내부 점선 구분선 (Rule 64)
    for (const points of ringPointsList) {
      polygonPaths.push(`<polygon points="${points}" fill="rgba(220, 38, 38, 0.09)" stroke="#DC2626" stroke-width="4.2" stroke-linejoin="round" />`);
      if (ringPointsList.length > 1) {
        polygonPaths.push(`<polygon points="${points}" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-dasharray="5,4" stroke-opacity="0.78" stroke-linejoin="round" />`);
      }
    }

    // 3. 본건 단일 마커 (핀/별/텍스트 박스 이중 표시 제거) — 라벨은 PPTX 네이티브 '본건'
    const cx = Number(marker.px.toFixed(1));
    const cy = Number(marker.py.toFixed(1));
    polygonPaths.push(
      `<circle cx="${cx}" cy="${cy}" r="11" fill="#DC2626" stroke="#FFFFFF" stroke-width="3" />` +
      `<circle cx="${cx}" cy="${cy}" r="3.5" fill="#FFFFFF" />`,
    );

    const svg = `<svg width="${imgW}" height="${imgH}" viewBox="0 0 ${imgW} ${imgH}" xmlns="http://www.w3.org/2000/svg">${polygonPaths.join('')}</svg>`;
    return Buffer.from(svg);
  } catch (err) {
    log.warn({ err: err }, '[vworld-wfs] SVG 오버레이 생성 실패:');
    return null;
  }
}

/**
 * WGS84 좌표를 EPSG:3857 (Web Mercator)로 변환합니다.
 */
function toEpsg3857(lat: number, lng: number): { x: number; y: number } {
  const x = lng * MERC_ORIGIN / 180;
  const latRad = lat * Math.PI / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + latRad / 2)) / Math.PI * MERC_ORIGIN;
  return { x, y };
}

/** EPSG:3857 → WGS84 */
function fromEpsg3857(x: number, y: number): { lat: number; lng: number } {
  const lng = (x / MERC_ORIGIN) * 180;
  const lat = (2 * Math.atan(Math.exp((y / MERC_ORIGIN) * Math.PI)) - Math.PI / 2) * 180 / Math.PI;
  return { lat, lng };
}

/**
 * PNG 내 불투명/반투명 픽셀이 유의미한 수(기본 64px) 이상 존재하는지 검사합니다.
 */
export async function hasVisibleAlphaPixels(
  sharpMod: typeof import('sharp'),
  pngBuf: Buffer,
  minPixels = 64,
): Promise<boolean> {
  try {
    const { data } = await sharpMod(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let count = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 16) {
        count++;
        if (count >= minPixels) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * lt_c_upisuq151(도시계획시설 도로) PNG를 토지이음 확인도면 톤으로 정제합니다.
 * - 도로 내부 중성 백색·회색 띠: 알파를 보강해 분홍/노랑 용도지역 위에서 도로 폭을 명확히 구분
 * - 적색 계획도로 경계선: 선명한 토지이음 계획선(#D94242)으로 정제(본건 필지 #DC2626 + 헤일로와 구분)
 */
export async function stylizeUrbanRoadLayer(
  sharpMod: typeof import('sharp'),
  pngBuf: Buffer,
  minPixels = 64,
): Promise<{ buffer: Buffer | null; hasData: boolean }> {
  try {
    const { data, info } = await sharpMod(pngBuf)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const out = Buffer.from(data);
    let visibleCount = 0;
    for (let i = 0; i < out.length; i += 4) {
      const r = out[i];
      const g = out[i + 1];
      const b = out[i + 2];
      const a = out[i + 3];
      if (a <= 16) {
        out[i + 3] = 0;
        continue;
      }
      visibleCount++;
      if (r > 215 && g > 215 && b > 215) {
        // 계획도로 내부 면: 반투명 연백색으로 용도지역 채색 위 가독성 확보
        out[i] = 255;
        out[i + 1] = 255;
        out[i + 2] = 255;
        out[i + 3] = Math.min(148, Math.round(a * 1.72));
      } else if (r > 165 && g < 175 && b < 175) {
        // 도시계획도로 경계 적색선
        out[i] = 217;
        out[i + 1] = 56;
        out[i + 2] = 56;
        out[i + 3] = Math.min(235, Math.round(a * 1.28));
      } else {
        out[i + 3] = Math.min(180, a);
      }
    }
    if (visibleCount < minPixels) {
      return { buffer: null, hasData: false };
    }
    const pngOut = await sharpMod(out, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .png()
      .toBuffer();
    return { buffer: pngOut, hasData: true };
  } catch {
    return { buffer: null, hasData: false };
  }
}

/**
 * lt_c_upisuq161(지구단위계획구역) PNG의 파랑 슬랩을
 * 토지이음 확인도면형 섬세 사선 해칭 + 실제 구역 경계선(코발트 블루 3px, 프레임 가장자리 제외)으로 변환합니다.
 */
export async function stylizeDistrictPlanLayer(
  sharpMod: typeof import('sharp'),
  pngBuf: Buffer,
  minPixels = 64,
): Promise<{ buffer: Buffer | null; hasData: boolean }> {
  try {
    const { data, info } = await sharpMod(pngBuf)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const w = info.width;
    const h = info.height;
    const total = w * h;
    const mask = new Uint8Array(total);
    let visibleCount = 0;

    for (let idx = 0; idx < total; idx++) {
      const a = data[idx * 4 + 3];
      if (a > 24) {
        visibleCount++;
        if (a > 32) mask[idx] = 1;
      }
    }
    if (visibleCount < minPixels) {
      return { buffer: null, hasData: false };
    }

    const out = Buffer.alloc(total * 4);
    const hasEmptyNeighbor = (x: number, y: number): boolean => {
      // 반경 2px 및 대각 1px 이웃 검사로 2~3px 선명한 경계선 형성
      const offsets: Array<[number, number]> = [
        [-2, 0], [2, 0], [0, -2], [0, 2],
        [-1, 0], [1, 0], [0, -1], [0, 1],
        [-1, -1], [1, -1], [-1, 1], [1, 1],
      ];
      for (const [dx, dy] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && mask[ny * w + nx] === 0) {
          return true;
        }
      }
      return false;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (mask[idx] === 0) continue;
        const p = idx * 4;
        const isFrameEdge = x < 3 || x >= w - 3 || y < 3 || y >= h - 3;

        if (!isFrameEdge && hasEmptyNeighbor(x, y)) {
          // 실제 지구단위계획구역 외곽 경계선: 코발트 블루 (#1D4ED8)
          out[p] = 29;
          out[p + 1] = 78;
          out[p + 2] = 216;
          out[p + 3] = 225;
        } else if ((x + y) % 18 < 2) {
          // 구역 내부 섬세한 45도 사선 해칭 (#2563EB, 2px 간격/18px 주기)
          out[p] = 37;
          out[p + 1] = 99;
          out[p + 2] = 235;
          out[p + 3] = 76;
        } else {
          // 용도지역 원색을 보존하는 초미세 블루 틴트
          out[p] = 59;
          out[p + 1] = 130;
          out[p + 2] = 246;
          out[p + 3] = 12;
        }
      }
    }

    const pngOut = await sharpMod(out, {
      raw: { width: w, height: h, channels: 4 },
    })
      .png()
      .toBuffer();
    return { buffer: pngOut, hasData: true };
  } catch {
    return { buffer: null, hasData: false };
  }
}

/**
 * V-World WMS GetMap으로 지적도 이미지를 취득합니다.
 * 토지이음 확인도면(크림 + 4대 용도지역 lt_c_uq111..114 + 지구단위계획구역 lt_c_upisuq161 + 도시계획도로 lt_c_upisuq151) 위에 지적도 선화(lp_pa_cbnd_bonbun/bubun)를 합성합니다.
 *
 * @param lat - 건물 위도 (WGS84)
 * @param lng - 건물 경도 (WGS84)
 * @param w - 이미지 너비 (px), 기본 800
 * @param h - 이미지 높이 (px), 기본 600
 * @param radiusM - 폴백 표시 범위 (미터), 기본 150 — 필지 폴리곤을 얻으면 폴리곤 맞춤 축척이 우선
 * @param targetPnu - G-08: 하이라이트할 대상 필지 PNU (19자리). 생략 시 하이라이트 없음.
 * @param additionalPnus - 다필지 매물의 추가 PNU 목록 (선택)
 */
export async function fetchCadastralMapImage(
  lat: number,
  lng: number,
  w = 800,
  h = 600,
  radiusM = 150,
  targetPnu?: string,
  additionalPnus?: string[],
): Promise<CadastralMapResult | null> {
  if (isVWorldMaintenanceActive()) {
    log.warn('[vworld-wms] 브이월드 점검 쿨다운 중 — 지적도 요청 생략');
    return null;
  }
  const apiKey = getVWorldApiKey();
  if (!apiKey) {
    log.warn('[vworld-wms] VWORLD_API_KEY 미설정 — 지적도 생략');
    return null;
  }
  if (!lat || !lng || isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)
      || lat < 33 || lat > 43 || lng < 124 || lng > 132) {
    log.warn({ latlng: { lat, lng } }, '[vworld-wms] Invalid coordinates, skipping cadastral map:');
    return null;
  }

  try {
    const allPnus = [targetPnu, ...(additionalPnus || [])].filter((p): p is string => Boolean(p && p.trim()));
    const center = toEpsg3857(lat, lng);
    const cosLat = Math.cos(lat * Math.PI / 180);
    const meterToUnit = 1 / cosLat; // 지상 1m → EPSG:3857 단위 (한국 위도 33~38°에서 충분히 정밀)

    // ── G-08: 대상 필지 폴리곤 선취득 (뷰포트 산출에 사용, 다필지 지원) ──
    const rings3857: Array<Array<[number, number]>> = [];
    let resolvedPnu: string | null = null;
    if (allPnus.length > 0) {
      const results = await Promise.allSettled(
        allPnus.map(pnu => fetchParcelPolygon(pnu, apiKey))
      );
      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        const pnu = allPnus[i];
        if (result.status === 'fulfilled' && result.value && result.value.length > 0) {
          for (const ring of result.value) {
            rings3857.push(ring
              .filter(pt => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
              .map(([pLng, pLat]) => {
                const p = toEpsg3857(pLat, pLng);
                return [p.x, p.y] as [number, number];
              }));
          }
          log.info(`[vworld-wfs] ✅ PNU ${pnu} 필지 폴리곤 취득 (${result.value.length}개 링)`);
        } else {
          log.warn(`[vworld-wfs] PNU ${pnu} 필지 폴리곤 조회 결과 없음`);
        }
      }
    }

    // G-08 Self-Healing: PNU 조회 실패(법정동코드 개편 등) 시 동일 본번·부번 일치 조건으로 BOX 공간 폴백 시도.
    // 정식 19자리 PNU로 이미 폴리곤(rings3857)을 취득했는데 입력 좌표만 개략치여서 괴리가 발생한 경우에는
    // 검증된 PNU 폴리곤을 유지하고 마커 중심(center)을 실제 필지 중심으로 보정한다.
    const initialCentroid = rings3857.length > 0 ? ringsCentroid(rings3857) : null;
    const isCentroidOutlier = Boolean(
      initialCentroid && Math.hypot(initialCentroid.x - center.x, initialCentroid.y - center.y) > 250 * meterToUnit
    );
    if (rings3857.length === 0 || isCentroidOutlier) {
      if (isCentroidOutlier) {
        log.warn('[vworld-wfs] PNU 폴리곤 중심이 입력 좌표와 250m 이상 괴리 — 동일 본번·부번 검증 BOX 폴백 확인');
      }
      const boxFallback = await fetchParcelPolygonByBox(lat, lng, apiKey, 25, allPnus[0]);
      if (boxFallback && boxFallback.rings.length > 0) {
        rings3857.length = 0;
        for (const ring of boxFallback.rings) {
          rings3857.push(
            ring
              .filter(pt => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
              .map(([pLng, pLat]) => {
                const p = toEpsg3857(pLat, pLng);
                return [p.x, p.y] as [number, number];
              }),
          );
        }
        resolvedPnu = boxFallback.resolvedPnu;
      } else if (isCentroidOutlier && initialCentroid) {
        center.x = initialCentroid.x;
        center.y = initialCentroid.y;
      }
    }

    // If WFS polygon lookup just detected V-World maintenance, abort before dispatching WMS fetches
    if (isVWorldMaintenanceActive()) {
      log.warn('[vworld-wms] 브이월드 점검 상태 감지 — WMS 요청 중단');
      return null;
    }

    // ── 뷰포트 산출: 1순위 필지 맞춤 (합집합 ≥15% 점유, 전 필지 여백 내 포함, 중앙 정렬) ──
    const viewport = rings3857.length > 0
      ? computeParcelViewport(rings3857, w, h, {
          targetCoverage: allPnus.length > 1 ? 0.15 : 0.18,
          marginRatio: 0.14,
          minViewWidthM: 75,
          unitsPerMeter: meterToUnit,
        })
      : null;

    let bboxEpsg3857: Bbox3857;
    let viewportMode: CadastralMapResult['viewportMode'];
    if (viewport) {
      bboxEpsg3857 = { minX: viewport.minX, minY: viewport.minY, maxX: viewport.maxX, maxY: viewport.maxY };
      viewportMode = 'parcel_fit';
      log.info(`[vworld-wms] 필지 맞춤 뷰포트: ${(viewport.viewW / meterToUnit).toFixed(1)}m × ${(viewport.viewH / meterToUnit).toFixed(1)}m, 필지 점유율 ${(viewport.coverage * 100).toFixed(1)}% (bbox ${(viewport.bboxCoverage * 100).toFixed(1)}%, ${viewport.limitedBy})`);
    } else {
      // 폴백: 반경 기반 (다필지 매물일 경우 인접 필지가 프레임 내에 모두 노출되도록 반경 자동 보정)
      const effectiveRadiusM = allPnus.length > 1 ? Math.max(radiusM, 280) : radiusM;
      const aspect = w / h;  // image aspect ratio (e.g., 4:3)
      const dy = effectiveRadiusM * meterToUnit;
      const dx = dy * aspect;  // scale X by aspect ratio to match image dimensions
      bboxEpsg3857 = { minX: center.x - dx, minY: center.y - dy, maxX: center.x + dx, maxY: center.y + dy };
      viewportMode = 'radius';
      log.info(`[vworld-wms] 반경 폴백 뷰포트: r=${effectiveRadiusM}m`);
    }

    // WGS84 bbox (메타데이터용)
    const sw = fromEpsg3857(bboxEpsg3857.minX, bboxEpsg3857.minY);
    const ne = fromEpsg3857(bboxEpsg3857.maxX, bboxEpsg3857.maxY);
    const bboxWgs84: [number, number, number, number] = [sw.lng, sw.lat, ne.lng, ne.lat];

    const primaryDomain = getVWorldDomain();
    const altDomain = primaryDomain.startsWith('www.')
      ? primaryDomain.replace(/^www\./, '')
      : `www.${primaryDomain}`;
    const candidateAuths = [
      { domain: primaryDomain, referer: getVWorldReferer() },
      { domain: altDomain, referer: `https://${altDomain}` },
    ];

    const fetchWmsOnce = async (
      domainVal: string,
      refererVal: string,
      layers = 'lp_pa_cbnd_bonbun,lp_pa_cbnd_bubun',
      styles = ',',
    ) => {
      const p = new URLSearchParams({
        SERVICE: 'WMS',
        REQUEST: 'GetMap',
        VERSION: '1.3.0',
        LAYERS: layers,
        STYLES: styles,
        CRS: 'EPSG:3857',
        BBOX: [bboxEpsg3857.minX, bboxEpsg3857.minY, bboxEpsg3857.maxX, bboxEpsg3857.maxY]
          .map((v) => v.toFixed(2))
          .join(','),
        WIDTH: String(w),
        HEIGHT: String(h),
        FORMAT: 'image/png',
        TRANSPARENT: 'TRUE',
        KEY: apiKey,
        DOMAIN: domainVal,
      });
      const reqUrl = `https://api.vworld.kr/req/wms?${p.toString()}`;
      const r = await fetch(reqUrl, {
        headers: { Referer: refererVal },
        signal: AbortSignal.timeout(10_000),
      });
      const ct = r.headers.get('content-type') ?? '';
      return { res: r, contentType: ct, url: reqUrl, params: p };
    };

    const isPngBuffer = (buf: Buffer | null): buf is Buffer =>
      Boolean(buf && buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47);

    // 지적도 + 전국 4대 용도지역(uq111..114) + 도시계획도로(upisuq151) + 지구단위계획구역(upisuq161) WMS 병렬 취득
    const auth0 = candidateAuths[0];
    const [firstAttempt, zoningMultiAttempt, urbanRoadAttempt, districtPlanAttempt] = await Promise.all([
      fetchWmsOnce(auth0.domain, auth0.referer).catch(() => null),
      sharp
        ? fetchWmsOnce(auth0.domain, auth0.referer, 'lt_c_uq111,lt_c_uq112,lt_c_uq113,lt_c_uq114', ',,,').catch(() => null)
        : Promise.resolve(null),
      sharp
        ? fetchWmsOnce(auth0.domain, auth0.referer, 'lt_c_upisuq151', '').catch(() => null)
        : Promise.resolve(null),
      sharp
        ? fetchWmsOnce(auth0.domain, auth0.referer, 'lt_c_upisuq161', '').catch(() => null)
        : Promise.resolve(null),
    ]);

    let wmsAttempt = firstAttempt;
    let firstAttemptErrText: string | null = null;
    if (wmsAttempt && (!wmsAttempt.res.ok || !wmsAttempt.contentType.includes('image'))) {
      firstAttemptErrText = await wmsAttempt.res.text().catch(() => '');
      if (isVWorldMaintenanceHtml(wmsAttempt.contentType, firstAttemptErrText)) {
        markVWorldMaintenance();
        log.warn('[vworld-wms] 브이월드 점검 응답 감지 — 60초 쿨다운 활성화');
        return null;
      }
    }
    if (!wmsAttempt || !wmsAttempt.res.ok || !wmsAttempt.contentType.includes('image')) {
      wmsAttempt = await fetchWmsOnce(candidateAuths[1].domain, candidateAuths[1].referer).catch(
        () => wmsAttempt,
      );
      if (wmsAttempt !== firstAttempt) {
        firstAttemptErrText = null;
      }
    }

    if (!wmsAttempt || !wmsAttempt.res.ok) {
      const text =
        firstAttemptErrText ??
        (wmsAttempt ? await wmsAttempt.res.text().catch(() => '') : 'network_error');
      if (wmsAttempt && isVWorldMaintenanceHtml(wmsAttempt.contentType, text)) {
        markVWorldMaintenance();
      }
      log.warn(
        { text: text.slice(0, 240), url: wmsAttempt?.url },
        `[vworld-wms] WMS 응답 오류 (${wmsAttempt?.res.status ?? 'ERR'}):`,
      );
      return null;
    }

    if (!wmsAttempt.contentType.includes('image')) {
      const text = firstAttemptErrText ?? (await wmsAttempt.res.text().catch(() => ''));
      if (isVWorldMaintenanceHtml(wmsAttempt.contentType, text)) {
        markVWorldMaintenance();
      }
      log.warn({ text: text.slice(0, 240), url: wmsAttempt.url }, '[vworld-wms] WMS 에러 응답:');
      return null;
    }

    const arrayBuffer = await wmsAttempt.res.arrayBuffer();
    let cadastralBuffer: any = Buffer.from(arrayBuffer);
    if (sharp && isPngBuffer(cadastralBuffer)) {
      try {
        cadastralBuffer = await sharp(cadastralBuffer)
          .modulate({ brightness: 0.88 })
          .sharpen({ sigma: 0.85 })
          .png()
          .toBuffer();
      } catch {
        // Keep raw cadastralBuffer if sharp enhancement fails
      }
    }

    let zoningAttempt = zoningMultiAttempt;
    if (
      sharp &&
      (!zoningAttempt || !zoningAttempt.res.ok || !zoningAttempt.contentType.includes('image'))
    ) {
      zoningAttempt = await fetchWmsOnce(auth0.domain, auth0.referer, 'lt_c_uq111', '').catch(() => null);
    }

    let zoningBuffer: Buffer | null = null;
    if (zoningAttempt && zoningAttempt.res.ok && zoningAttempt.contentType.includes('image')) {
      try {
        const zBuf = Buffer.from(await zoningAttempt.res.arrayBuffer());
        if (isPngBuffer(zBuf) && sharp && (await hasVisibleAlphaPixels(sharp, zBuf))) {
          try {
            // 분홍·노랑·녹색 용도지역 채색이 지적선·지번 가독성을 해치지 않도록 알파 불투명도를 38% 소프트 틴트로 정제
            zoningBuffer = await sharp(zBuf)
              .ensureAlpha()
              .linear([1, 1, 1, 0.38], [0, 0, 0, 0])
              .png()
              .toBuffer();
          } catch {
            zoningBuffer = zBuf;
          }
        }
      } catch {
        zoningBuffer = null;
      }
    }

    let urbanRoadBuffer: Buffer | null = null;
    if (urbanRoadAttempt && urbanRoadAttempt.res.ok && urbanRoadAttempt.contentType.includes('image') && sharp) {
      try {
        const rBuf = Buffer.from(await urbanRoadAttempt.res.arrayBuffer());
        if (isPngBuffer(rBuf)) {
          const styled = await stylizeUrbanRoadLayer(sharp, rBuf);
          urbanRoadBuffer = styled.hasData ? styled.buffer : null;
        }
      } catch {
        urbanRoadBuffer = null;
      }
    }

    let districtPlanBuffer: Buffer | null = null;
    if (districtPlanAttempt && districtPlanAttempt.res.ok && districtPlanAttempt.contentType.includes('image') && sharp) {
      try {
        const dBuf = Buffer.from(await districtPlanAttempt.res.arrayBuffer());
        if (isPngBuffer(dBuf)) {
          const styled = await stylizeDistrictPlanLayer(sharp, dBuf);
          districtPlanBuffer = styled.hasData ? styled.buffer : null;
        }
      } catch {
        districtPlanBuffer = null;
      }
    }

    // ── 본건 마커 위치: 필지 합집합 면적 가중 중심, 폴리곤이 없으면 실제 좌표 ──
    const centroid = rings3857.length > 0 ? ringsCentroid(rings3857) : null;
    const markerPx = centroid
      ? toPixel(centroid.x, centroid.y, bboxEpsg3857, w, h)
      : toPixel(center.x, center.y, bboxEpsg3857, w, h);
    const markerInside = markerPx.px >= 0 && markerPx.px <= w && markerPx.py >= 0 && markerPx.py <= h;
    const marker = markerInside
      ? { x: Number((markerPx.px / w).toFixed(4)), y: Number((markerPx.py / h).toFixed(4)) }
      : null;

    // ── 토지이음 스타일 합성: 크림 배경 + 4대 용도지역 + 지구단위계획 + 도시계획도로 + 지적도 + 폴리곤 마커 + 방위표/축척바 ──
    const viewWidthM = (bboxEpsg3857.maxX - bboxEpsg3857.minX) / meterToUnit;
    const cadastralMetersPerPx = viewWidthM / w;
    let finalBuffer: any = cadastralBuffer;

    if (sharp) {
      const compositeLayers: Array<{ input: Buffer; blend: string }> = [
        ...(zoningBuffer ? [{ input: zoningBuffer, blend: 'over' }] : []),
        ...(districtPlanBuffer ? [{ input: districtPlanBuffer, blend: 'over' }] : []),
        ...(urbanRoadBuffer ? [{ input: urbanRoadBuffer, blend: 'over' }] : []),
        { input: cadastralBuffer, blend: 'over' },
      ];

      // G-08: 대상 필지 폴리곤 하이라이트 오버레이 (다필지 지원)
      // 폴리곤 미취득 시 가짜 경계선을 그리지 않는다 (Rule 34 — 실좌표 단일 마커만 표시)
      if (marker) {
        if (rings3857.length === 0) {
          log.info(`[vworld-wfs] WFS 폴리곤 없음 — 중심 좌표(${lat}, ${lng}) 단일 마커만 표시`);
        }
        const svgBuf = buildPolygonSvgOverlay(rings3857, bboxEpsg3857, w, h, markerPx);
        if (svgBuf) {
          compositeLayers.push({ input: svgBuf, blend: 'over' });
          log.info(`[vworld-wfs] ✅ 총 ${rings3857.length}개 필지 링 오버레이 추가 (${allPnus.length}필지)`);
        }
      }

      // 방위표(우상단) + 축척바(우하단) — Rule 66 폰트 비의존 벡터 SVG
      compositeLayers.push({ input: buildNorthArrowSvg(w, h), blend: 'over' });
      const cadScaleSvg = buildScaleBarSvg(w, h, cadastralMetersPerPx);
      if (cadScaleSvg) {
        compositeLayers.push({ input: cadScaleSvg, blend: 'over' });
      }

      const bgBuffer = await sharp({
        create: { width: w, height: h, channels: 4, background: { r: 248, g: 245, b: 235, alpha: 1 } },
      }).png().toBuffer();

      try {
        finalBuffer = await sharp(bgBuffer)
          .composite(compositeLayers as any)
          .png()
          .toBuffer() as unknown as Buffer;
      } catch {
        // 보조 레이어 합성 오류 시 지적도 + 폴리곤만 안전 합성
        const optionalBuffers = new Set<Buffer>([
          ...(zoningBuffer ? [zoningBuffer] : []),
          ...(districtPlanBuffer ? [districtPlanBuffer] : []),
          ...(urbanRoadBuffer ? [urbanRoadBuffer] : []),
        ]);
        const safeLayers = compositeLayers.filter((l) => !optionalBuffers.has(l.input));
        finalBuffer = await sharp(bgBuffer)
          .composite(safeLayers as any)
          .png()
          .toBuffer() as unknown as Buffer;
      }
      log.info(
        `[vworld-wms] ✅ 지적도 + 토지이음 배경 합성 완료 (${finalBuffer.length} bytes, ${w}×${h}, zoning=${Boolean(zoningBuffer)}, road=${Boolean(urbanRoadBuffer)}, district=${Boolean(districtPlanBuffer)})`,
      );
    } else {
      log.info(`[vworld-wms] ✅ 지적도 이미지 취득 성공 (sharp 미사용, ${cadastralBuffer.length} bytes, ${w}×${h})`);
    }

    const hasZoningLayer = Boolean(zoningBuffer);
    const hasUrbanRoadLayer = Boolean(urbanRoadBuffer);
    const hasDistrictPlanLayer = Boolean(districtPlanBuffer);

    // 마커 위치 및 레이어 포함 여부를 PNG tEXt 청크에 기록
    const hasPolygon = rings3857.length > 0;
    const hasOverlayMarker = Boolean(sharp && marker);
    if (hasOverlayMarker && Buffer.isBuffer(finalBuffer)) {
      finalBuffer = embedMapMarkerMeta(finalBuffer, {
        v: 1,
        target: marker!,
        imgW: w,
        imgH: h,
        hasPolygon,
        viewWidthM: Math.round(viewWidthM),
        parcelCount: Math.max(1, allPnus.length),
        hasZoningLayer,
        hasUrbanRoadLayer,
        hasDistrictPlanLayer,
      });
    }

    return {
      buffer: finalBuffer,
      base64: `data:image/png;base64,${finalBuffer.toString('base64')}`,
      width: w,
      height: h,
      bbox: bboxWgs84,
      _source: 'vworld_wms',
      marker: hasOverlayMarker ? marker : null,
      parcelCoverage: viewport ? Number(viewport.coverage.toFixed(4)) : null,
      viewportMode,
      hasPolygon,
      resolvedPnu,
      hasZoningLayer,
      hasUrbanRoadLayer,
      hasDistrictPlanLayer,
    };
  } catch (err) {
    log.warn({ err: err }, '[vworld-wms] 지적도 이미지 취득 실패:');
    return null;
  }
}

