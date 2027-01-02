
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('kakao-map-api');

// src/lib/external/kakao-map-api.ts
// 카카오 로컬 API — 최근접 지하철역, 반경 500m POI 카운트, 주요 스폿 좌표

export interface PoiSpot {
  name: string;
  lat: number;
  lng: number;
  distanceM: number | null;
  category: 'subway' | 'landmark' | 'hospital' | 'university' | 'shopping' | 'public';
  /** 카카오 category_name 원문 (예: "교통,수송 > 지하철,전철 > 수도권9호선") — POI 정밀 선별용 */
  categoryName?: string;
}

export interface LocationPoiData {
  nearestStation: {
    name: string;
    lat: number;
    lng: number;
    distanceM: number | null;
    walkMinutes: number | null;
  } | null;
  poiCounts: {
    subway: number;
    busStop: number;
    cafe: number;
    parking: number;
    restaurant: number;
    convenience: number;
  };
  /** 지도 오버레이용 주요 스폿 (최대 5개) */
  keySpots: PoiSpot[];
  /**
   * 입지 POI 정밀 선별(location-poi-selector)용 실조회 후보 풀 (중복 제거, 거리순, 최대 60개).
   * 카카오 응답에 실제 존재하는 장소만 포함 — 이름/거리 임의 생성 금지 (Rule 34).
   */
  candidateSpots?: PoiSpot[];
  _isFallback?: boolean;
}

export const KAKAO_POI_CACHE_TTL_MS = 15 * 60 * 1000; // 15분
export const KAKAO_POI_CACHE_MAX_ENTRIES = 300;

interface LocationPoiCacheEntry {
  value: LocationPoiData;
  expiresAt: number;
}

const locationPoiCache = new Map<string, LocationPoiCacheEntry>();

export function buildKakaoPoiCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export function clearLocationPoiCache(): void {
  locationPoiCache.clear();
}

function readLocationPoiCache(key: string): LocationPoiData | null {
  const entry = locationPoiCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    locationPoiCache.delete(key);
    return null;
  }
  // LRU 순서 갱신
  locationPoiCache.delete(key);
  locationPoiCache.set(key, entry);
  return structuredClone(entry.value);
}

function writeLocationPoiCache(key: string, value: LocationPoiData): void {
  const now = Date.now();
  if (locationPoiCache.size >= KAKAO_POI_CACHE_MAX_ENTRIES) {
    for (const [k, v] of locationPoiCache.entries()) {
      if (now >= v.expiresAt) locationPoiCache.delete(k);
    }
    while (locationPoiCache.size >= KAKAO_POI_CACHE_MAX_ENTRIES) {
      const oldestKey = locationPoiCache.keys().next().value;
      if (oldestKey === undefined) break;
      locationPoiCache.delete(oldestKey);
    }
  }
  locationPoiCache.set(key, {
    value: structuredClone(value),
    expiresAt: now + KAKAO_POI_CACHE_TTL_MS,
  });
}

/**
 * 카카오 로컬 API `distance` 문자열 정규화.
 * - `""` (좌표 미지정 등) 또는 `NaN`은 `null`로 처리 (절대 `0`이나 `500`으로 날조하지 않음)
 * - 오직 `distance === '0'` (또는 숫자 `0`)인 경우에만 `0`을 허용
 */
export function parseKakaoDistanceM(rawDistance: unknown): number | null {
  if (rawDistance === null || rawDistance === undefined) return null;
  if (typeof rawDistance === 'number') {
    if (!Number.isFinite(rawDistance) || rawDistance < 0) return null;
    return rawDistance === 0 ? 0 : Math.round(rawDistance);
  }
  if (typeof rawDistance === 'string') {
    const trimmed = rawDistance.trim();
    if (trimmed === '') return null;
    if (trimmed === '0') return 0;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || Number.isNaN(num) || num <= 0) return null;
    return Math.round(num);
  }
  return null;
}

export async function fetchLocationPoi(lat: number, lng: number): Promise<LocationPoiData | null> {
  if (!lat || !lng || isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)
      || lat < 33 || lat > 43 || lng < 124 || lng > 132) {
    log.warn({ latlng: { lat, lng } }, '[kakao-map-api] Invalid coordinates, returning null:');
    return null;
  }

  const restKey = process.env.KAKAO_REST_API_KEY || process.env.NEXT_PUBLIC_KAKAO_APP_KEY;
  if (!restKey || restKey === "") {
    return null;
  }

  const cacheKey = buildKakaoPoiCacheKey(lat, lng);
  const cached = readLocationPoiCache(cacheKey);
  if (cached) {
    return cached;
  }

  if (restKey && restKey !== "") {
    try {
      // ── 1. 지하철역 (1km 반경, 최대 5개) ──
      const stationUrl = `https://dapi.kakao.com/v2/local/search/category.json?category_group_code=SW8&y=${lat}&x=${lng}&radius=2000&sort=distance&size=8`;
      let stations: any[] = [];
      try {
        const stationRes = await fetch(stationUrl, {
          headers: { Authorization: `KakaoAK ${restKey}` },
          signal: AbortSignal.timeout(3000),
        });
        if (!stationRes.ok) {
          log.warn(`[kakao-map-api] Station search returned HTTP ${stationRes.status} (401/429/error)`);
        } else {
          const stationData = await stationRes.json();
          stations = stationData?.documents || [];
        }
      } catch (err) {
        log.warn({ err: err }, '[kakao-map-api] Station search failed:');
      }

      let nearestStation: LocationPoiData['nearestStation'] = null;
      const keySpots: PoiSpot[] = [];
      // 정밀 선별용 후보 풀 (category_name 포함, keySpots 필터 이전 원본)
      const candidateSpots: PoiSpot[] = [];

      // 모든 역을 keySpots에 추가 (좌표 포함)
      for (const s of stations) {
        const sLat = parseFloat(s.y);
        const sLng = parseFloat(s.x);
        const distanceM = parseKakaoDistanceM(s.distance);
        if (!isNaN(sLat) && !isNaN(sLng)) {
          // "선유도역 9호선"처럼 이미 '역'을 포함한 이름에 '역'을 중복 부착하지 않음
          const rawName = String(s.place_name);
          keySpots.push({
            name: rawName.includes('역') ? rawName : rawName + '역',
            lat: sLat,
            lng: sLng,
            distanceM,
            category: 'subway',
          });
          if (distanceM !== null) {
            candidateSpots.push({
              name: rawName,
              lat: sLat,
              lng: sLng,
              distanceM,
              category: 'subway',
              categoryName: s.category_name ? String(s.category_name) : undefined,
            });
          }
        }
      }

      if (stations.length > 0) {
        const topStation = stations[0];
        const distanceM = parseKakaoDistanceM(topStation.distance);
        // 직선거리 기반 과장 방지(국토부 표시·광고 고시 정합): 도심 보행 우회계수(×1.3) 반영 후 보수 올림
        const walkMinutes =
          distanceM !== null ? Math.max(1, Math.ceil((distanceM * 1.3) / 80)) : null;
        nearestStation = {
          name: String(topStation.place_name),
          lat: parseFloat(topStation.y) || lat,
          lng: parseFloat(topStation.x) || lng,
          distanceM,
          walkMinutes,
        };
      }

      // ── 2. 주변 POI 카운트 (500m) ──
      const counts: Record<string, number> = {
        subway: stations.length, busStop: 0, cafe: 0, parking: 0, restaurant: 0, convenience: 0,
      };

      const categories = [
        { key: "busStop", code: "BZ2" },
        { key: "cafe", code: "CE7" },
        { key: "parking", code: "PK6" },
        { key: "restaurant", code: "FD6" },
        { key: "convenience", code: "CS2" },
      ];

      await Promise.all(
        categories.map(async (cat) => {
          try {
            const url = `https://dapi.kakao.com/v2/local/search/category.json?category_group_code=${cat.code}&y=${lat}&x=${lng}&radius=500&size=15`;
            const res = await fetch(url, {
              headers: { Authorization: `KakaoAK ${restKey}` },
              signal: AbortSignal.timeout(2000),
            });
            if (!res.ok) {
              if (res.status === 401 || res.status === 429) {
                log.warn(`[kakao-map-api] POI search HTTP ${res.status} for category ${cat.key}`);
              }
              return;
            }
            const data = await res.json();
            counts[cat.key] = data?.meta?.total_count || data?.documents?.length || 0;
          } catch {
            // 개별 카테고리 실패 시 디폴트값 유지
          }
        })
      );

      // ── 3. 상권 랜드마크 (대형마트, 백화점, 대학, 병원, 공공기관 — 2km) ──
      const landmarkCategories = [
        { code: "MT1", category: 'shopping' as const },  // 대형마트
        { code: "HP8", category: 'hospital' as const },   // 병원
        { code: "SC4", category: 'university' as const }, // 학교(대학)
        { code: "PO3", category: 'public' as const },  // 공공기관 (구청, 시청, 경찰서 등)
      ];

      await Promise.all(
        landmarkCategories.map(async (lm) => {
          try {
            const url = `https://dapi.kakao.com/v2/local/search/category.json?category_group_code=${lm.code}&y=${lat}&x=${lng}&radius=2000&sort=distance&size=8`;
            const res = await fetch(url, {
              headers: { Authorization: `KakaoAK ${restKey}` },
              signal: AbortSignal.timeout(2000),
            });
            if (!res.ok) {
              if (res.status === 401 || res.status === 429) {
                log.warn(`[kakao-map-api] Landmark search HTTP ${res.status} for category ${lm.category}`);
              }
              return;
            }
            const data = await res.json();
            const docs = data?.documents || [];
            for (const doc of docs) {
              const dLat = parseFloat(doc.y);
              const dLng = parseFloat(doc.x);
              const distanceM = parseKakaoDistanceM(doc.distance);
              if (!isNaN(dLat) && !isNaN(dLng)) {
                if (distanceM !== null) {
                  candidateSpots.push({
                    name: String(doc.place_name),
                    lat: dLat,
                    lng: dLng,
                    distanceM,
                    category: lm.category,
                    categoryName: doc.category_name ? String(doc.category_name) : undefined,
                  });
                }
                // 대학교만 필터 (초/중/고 제외)
                if (lm.code === 'SC4') {
                  const name = String(doc.place_name);
                  if (!name.includes('대학') && !name.includes('University')) continue;
                }
                // 대형 병원만 필터 (약국, 의원 제외)
                if (lm.code === 'HP8') {
                  const name = String(doc.place_name);
                  if (!name.includes('병원') && !name.includes('의료원')) continue;
                }
                keySpots.push({
                  name: String(doc.place_name),
                  lat: dLat,
                  lng: dLng,
                  distanceM,
                  category: lm.category,
                });
              }
            }
          } catch {
            // 랜드마크 조회 실패 시 무시
          }
        })
      );
      // keySpots 중복 제거 및 5개 제한 (역 우선, 거리순)
      // ── 3.5 F5: 키워드 기반 보충 검색 (백화점, 아파트단지, 대형 상업시설) ──
      const FAKE_DEPT_STORE_RE =
        /(?:가발|안경|속옷|침구|이불|가구|타이어|중고차|열쇠|축산|수산|과일|청과|꽃|철물|공구|조명|전기|자재|문구|완구|장난감|애견|반려|골프|등산|낚시|자전거|오토바이|컴퓨터|핸드폰|휴대폰|카메라|시계|귀금속|보석|떡|반찬|식자재|주류|와인|화장품|건강식품|한복|정장|구두|신발|가방)백화점/;
      const REAL_DEPT_CHAIN_RE =
        /(?:신세계|롯데|현대|갤러리아|AK플라자|NC|뉴코아|더현대|세이|동아|그랜드|행복한|마리오|태평|디큐브)[^,]*백화점/i;
      const keywordSearchTerms = ['백화점', '아파트단지', '쇼핑몰'];
      await Promise.all(
        keywordSearchTerms.map(async (keyword) => {
          try {
            const url = `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(keyword)}&y=${lat}&x=${lng}&radius=2000&sort=distance&size=3`;
            const res = await fetch(url, {
              headers: { Authorization: `KakaoAK ${restKey}` },
              signal: AbortSignal.timeout(2000),
            });
            if (!res.ok) return;
            const data = await res.json();
            const docs = data?.documents || [];
            for (const doc of docs) {
              const pName = String(doc.place_name || '');
              const pCat = String(doc.category_name || '');
              if (keyword === '백화점') {
                const isDeptCategory = /가정,생활\s*>\s*백화점(?:\s|$|>)/.test(pCat);
                const isKnownChain = REAL_DEPT_CHAIN_RE.test(pName);
                if (FAKE_DEPT_STORE_RE.test(pName) || (!isDeptCategory && !isKnownChain)) {
                  continue;
                }
              }
              const dLat = parseFloat(doc.y);
              const dLng = parseFloat(doc.x);
              const distanceM = parseKakaoDistanceM(doc.distance);
              if (!isNaN(dLat) && !isNaN(dLng) && (distanceM === null || distanceM <= 2500)) {
                keySpots.push({
                  name: pName,
                  lat: dLat,
                  lng: dLng,
                  distanceM,
                  category: 'landmark' as const,
                });
                if (distanceM !== null) {
                  candidateSpots.push({
                    name: pName,
                    lat: dLat,
                    lng: dLng,
                    distanceM,
                    category: 'landmark' as const,
                    categoryName: pCat || undefined,
                  });
                }
              }
            }
          } catch {
            // 키워드 검색 실패 시 무시
          }
        })
      );

      // ── 3.6 정밀 선별용 추가 후보 (관광명소/숙박/문화시설 + 도로시설·대형병원·대학 키워드) ──
      // keySpots(기존 5개 슬롯) 산출에는 영향을 주지 않고 candidateSpots 에만 추가한다.
      const extraCategorySearches = [
        { code: 'AT4', radius: 2000 }, // 관광명소
        { code: 'AD5', radius: 1000 }, // 숙박 (호텔 필터는 선별기에서)
        { code: 'CT1', radius: 1500 }, // 문화시설
      ];
      const extraKeywordSearches = [
        { query: '나들목', radius: 3000 },
        { query: 'IC', radius: 3000 },
        { query: '종합병원', radius: 2000 },
        { query: '대학교', radius: 2000 },
      ];
      const pushCandidateDocs = (docs: any[], category: PoiSpot['category']) => {
        for (const doc of docs) {
          const dLat = parseFloat(doc.y);
          const dLng = parseFloat(doc.x);
          const distanceM = parseKakaoDistanceM(doc.distance);
          if (isNaN(dLat) || isNaN(dLng) || distanceM === null) continue;
          candidateSpots.push({
            name: String(doc.place_name),
            lat: dLat,
            lng: dLng,
            distanceM,
            category,
            categoryName: doc.category_name ? String(doc.category_name) : undefined,
          });
        }
      };
      await Promise.all([
        ...extraCategorySearches.map(async ({ code, radius }) => {
          try {
            const url = `https://dapi.kakao.com/v2/local/search/category.json?category_group_code=${code}&y=${lat}&x=${lng}&radius=${radius}&sort=distance&size=15`;
            const res = await fetch(url, {
              headers: { Authorization: `KakaoAK ${restKey}` },
              signal: AbortSignal.timeout(2000),
            });
            if (!res.ok) return;
            const data = await res.json();
            pushCandidateDocs(data?.documents || [], 'landmark');
          } catch {
            // 보조 후보 조회 실패 시 무시
          }
        }),
        ...extraKeywordSearches.map(async ({ query, radius }) => {
          try {
            const url = `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(query)}&y=${lat}&x=${lng}&radius=${radius}&sort=distance&size=10`;
            const res = await fetch(url, {
              headers: { Authorization: `KakaoAK ${restKey}` },
              signal: AbortSignal.timeout(2000),
            });
            if (!res.ok) return;
            const data = await res.json();
            pushCandidateDocs(data?.documents || [], 'landmark');
          } catch {
            // 보조 후보 조회 실패 시 무시
          }
        }),
      ]);

      const dedupedAll = candidateSpots
        .reduce((acc, spot) => {
          const exists = acc.find(s => s.name === spot.name
            || (Math.abs(s.lat - spot.lat) < 0.00005 && Math.abs(s.lng - spot.lng) < 0.00005 && s.category === spot.category));
          if (!exists) acc.push(spot);
          return acc;
        }, [] as PoiSpot[])
        .sort((a, b) => (a.distanceM ?? Number.POSITIVE_INFINITY) - (b.distanceM ?? Number.POSITIVE_INFINITY));
      const dedupedSubways = dedupedAll.filter((s) => s.category === 'subway');
      const nonSubwayCands = dedupedAll
        .filter((s) => s.category !== 'subway')
        .slice(0, Math.max(0, 60 - dedupedSubways.length));
      const uniqueCandidates = [...dedupedSubways, ...nonSubwayCands]
        .sort((a, b) => (a.distanceM ?? Number.POSITIVE_INFINITY) - (b.distanceM ?? Number.POSITIVE_INFINITY));

      const uniqueSpots = keySpots.reduce((acc, spot) => {
        const exists = acc.find(s => Math.abs(s.lat - spot.lat) < 0.0001 && Math.abs(s.lng - spot.lng) < 0.0001);
        if (!exists) acc.push(spot);
        return acc;
      }, [] as PoiSpot[]);

      // 카테고리 쿼터제: 지하철 max 2개 + 비지하철 min 3개 보장
      const subways = uniqueSpots.filter(s => s.category === 'subway').slice(0, 2);
      const others = uniqueSpots.filter(s => s.category !== 'subway')
        .sort((a, b) => (a.distanceM ?? Number.POSITIVE_INFINITY) - (b.distanceM ?? Number.POSITIVE_INFINITY))
        .slice(0, 4);
      const balancedSpots = [...subways, ...others].slice(0, 5);

      const poiResult: LocationPoiData = {
        nearestStation,
        poiCounts: {
          subway: counts.subway, busStop: counts.busStop, cafe: counts.cafe,
          parking: counts.parking, restaurant: counts.restaurant, convenience: counts.convenience,
        },
        keySpots: balancedSpots,
        candidateSpots: uniqueCandidates,
      };

      const hasMeaningfulPoi =
        nearestStation !== null ||
        balancedSpots.length > 0 ||
        uniqueCandidates.length > 0 ||
        Object.values(counts).some((v) => v > 0);
      if (hasMeaningfulPoi) {
        writeLocationPoiCache(cacheKey, poiResult);
      }

      return poiResult;
    } catch (err) {
      log.warn({ err: err }, "[kakao-map-api] API failed, returning null to prevent hallucination:");
    }
  }

  return null;
}
