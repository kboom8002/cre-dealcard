// src/domain/building/mobile-im/photo-url-transformer.ts
// 브로커가 입력한 photo URL 배열 / PhotoMeta를 갤러리용 typed photos로 변환 및 그룹핑

import type { PhotoCategory, GalleryGroup } from '@/domain/ontology';
import type { PhotoMeta, MobileIMSupplementalInput } from './types';
import { sanitizePhotoCaption } from '@/lib/im-lite/photo-caption-sanitize';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('photo-url-transformer');


export type { PhotoCategory, GalleryGroup };

/** 레거시 호환용 PhotoType 별칭 */
export type PhotoType = PhotoCategory;

export interface TransformedPhoto {
  url: string;
  type: PhotoCategory;
  label: string;
  caption?: string;
  order?: number;
  isHero?: boolean;
  role?: 'cover' | 'exterior' | 'general';  // 사용자 지정 역할 (PPTX 슬라이드 배치용)
}

/** 사진 카테고리별 공식 한글 명칭 */
export const PHOTO_CATEGORY_LABELS: Record<PhotoCategory, string> = {
  exterior: '건물 외관',
  aerial: '항공/드론뷰',
  entrance: '주 출입구',
  surroundings: '주변 도로/환경',
  signage: '건물 간판/사인',
  lobby: '1층 로비',
  corridor: '복도/공용부',
  elevator: '엘리베이터홀',
  interior: '실내 공간',
  tenant_space: '임차 전용부',
  floor_plan: '층별 도면',
  parking: '주차장',
  rooftop: '옥상/테라스',
  mechanical: '기계/전기설비',
  storage: '창고/부대시설',
  map: '위치 지도',
  hero: '대표 사진',
  location_map: '위치도',
  district_plan_map: '지구단위계획도',
  cadastral: '지적도',
};

/**
 * 사진 카테고리별 전문 캡션 프리셋 (11개 핵심 카테고리 SSOT)
 */
export const PHOTO_CAPTION_PRESETS: Record<string, string[]> = {
  exterior: ['건물 전면 외관', '도로변 가시성 전경', '코너 외관 전경', '건물 측면 외관', '야간 외관 전경'],
  lobby: ['1층 메인 로비', '1층 주출입구 홀', '엘리베이터 홀'],
  interior: ['기준층 전용 내부', '1층 근생 매장 내부', '오피스 전용 공간', '채광·조망 전경', '공용 복도 및 화장실'],
  parking: ['자주식 주차장', '기계식 주차 설비', '지하 주차장 진출입로', '옥외 주차 공간'],
  rooftop: ['옥상 전경', '옥상 테라스·휴게공간', '옥상 방수 및 설비 현황'],
  entrance: ['주 출입구', '차량 진출입구', '보행자 출입 동선'],
  mechanical: ['승강기 홀', '전기·기계실 설비', '소방·공조 설비'],
  floor_plan: ['기준층 평면도', '1층 평면도', '층별 건축도면'],
  location_map: ['주변 입지 위치도', '역세권·상권 안내도'],
  district_plan_map: ['지구단위계획 결정도'],
  cadastral: ['지적도'],
};

/** 카테고리 안전 프리셋 조회 헬퍼 (미매칭 카테고리는 interior 또는 exterior로 안전 폴백) */
export function getPhotoCaptionPresets(category?: string): string[] {
  if (!category) return PHOTO_CAPTION_PRESETS.exterior;
  return PHOTO_CAPTION_PRESETS[category] || PHOTO_CAPTION_PRESETS.interior || [];
}

/** 카테고리 -> 갤러리 그룹 매핑 (4대 그룹) */
export const CATEGORY_TO_GROUP: Record<PhotoCategory, GalleryGroup | 'special'> = {
  exterior: 'G1_exterior',
  aerial: 'G1_exterior',
  entrance: 'G1_exterior',
  surroundings: 'G1_exterior',
  signage: 'G1_exterior',

  lobby: 'G2_common',
  corridor: 'G2_common',
  elevator: 'G2_common',

  interior: 'G3_leasable',
  tenant_space: 'G3_leasable',
  floor_plan: 'G3_leasable',

  parking: 'G4_facility',
  rooftop: 'G4_facility',
  mechanical: 'G4_facility',
  storage: 'G4_facility',

  map: 'special',
  hero: 'special',
  location_map: 'special',
  district_plan_map: 'special',
  cadastral: 'special',
};

/** 갤러리 그룹별 슬라이드 서브타이틀 맵 */
export const GALLERY_GROUP_TITLES: Record<GalleryGroup, { kicker: string; title: string }> = {
  G1_exterior: { kicker: 'Exterior & Context', title: '건물 외관 및 입지 전경' },
  G2_common:   { kicker: 'Common & Lobby',     title: '로비 및 공용부 시설' },
  G3_leasable: { kicker: 'Leasable Space',     title: '층별 전용 임대공간' },
  G4_facility: { kicker: 'Facilities',         title: '주차·설비·부대시설' },
};

/** URL/파일명 패턴으로 사진 타입 자동 추론 */
const TYPE_PATTERNS: Array<[RegExp, PhotoCategory, string]> = [
  [/map|staticmap|kakaomap|vworld|cadastral|지적도|위치도|안내도|wms/i, 'map', '위치/지적 지도'],
  [/외관|exterior|facade|front/i,      'exterior',      '건물 외관'],
  [/항공|aerial|drone|bird/i,          'aerial',        '항공/드론뷰'],
  [/로비|lobby|entrance.*hall/i,       'lobby',         '1층 로비'],
  [/입구|entrance|gate/i,              'entrance',      '주 출입구'],
  [/주차|parking|garage/i,             'parking',       '주차장'],
  [/옥상|rooftop|roof|terrace/i,       'rooftop',       '옥상/테라스'],
  [/복도|corridor|hallway/i,           'corridor',      '복도/공용부'],
  [/승강기|엘리베이터|elevator/i,      'elevator',      '엘리베이터홀'],
  [/기계|mechanical|electric|설비/i,   'mechanical',    '기계/전기설비'],
  [/창고|storage/i,                    'storage',       '창고/부대시설'],
  [/간판|signage|sign/i,               'signage',       '건물 간판/사인'],
  [/주변|surround|street|환경|도로/i,  'surroundings',  '주변 도로/환경'],
  [/도면|floor.*plan|blueprint/i,      'floor_plan',    '층별 도면'],
  [/임차|tenant|office.*room/i,        'tenant_space',  '임차 전용부'],
  [/내부|interior|inside|실내/i,       'interior',      '실내 공간'],
];

/** 기본 할당 순서 (패턴 미매칭 시) */
const DEFAULT_SEQUENCE: Array<[PhotoCategory, string]> = [
  ['exterior',     '건물 외관'],
  ['interior',     '실내 공간 1'],
  ['interior',     '실내 공간 2'],
  ['lobby',        '로비/공용'],
  ['parking',      '주차장'],
  ['rooftop',      '옥상/테라스'],
  ['entrance',     '주 출입구'],
  ['corridor',     '복도/계단'],
  ['surroundings', '주변 도로/환경'],
  ['mechanical',   '기계/설비'],
  ['signage',      '건물 간판'],
  ['tenant_space', '임차 공간'],
];

/** 비표준 미디어(.wdp 등) 자동 여과 가드 */
export const isSupportedMedia = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const cleanUrl = url.split('?')[0].toLowerCase();
  return !cleanUrl.endsWith('.wdp');
};

/**
 * supplemental 입력에서 구조화된 PhotoMeta[]를 완전하게 도출합니다.
 * (v2 photos_v2 우선 -> v1 photo_urls 폴백)
 * D32 BL-1: buildingId가 주어지면, 사진의 buildingId와 일치하는 것만 반환합니다.
 */
export function resolvePhotos(supplemental?: MobileIMSupplementalInput | null, buildingId?: string): PhotoMeta[] {
  if (!supplemental) return [];

  let photos: PhotoMeta[] = [];

  // 1. v2 구조화 데이터(photos_v2) 또는 photos 배열이 있으면 우선 사용
  const rawPhotos = (Array.isArray(supplemental.photos_v2) && supplemental.photos_v2.length > 0)
    ? supplemental.photos_v2
    : (Array.isArray((supplemental as any).photos) && (supplemental as any).photos.length > 0)
      ? (supplemental as any).photos
      : null;

  if (rawPhotos) {
    const validRaw = rawPhotos.filter((p: any) =>
      isSupportedMedia(typeof p === 'string' ? p : p?.url)
      && !(p && typeof p === 'object' && p.excluded === true)); // 중개인 'IM 제외' 지정 자산 제거
    const docCats = new Set([
      'map', 'floor_plan', 'document', 'business_card',
      'cadastral', 'land_plan', 'location_map', 'district_plan_map',
    ]);
    let realPhotoCount = 0;
    const cappedRaw = validRaw.filter((p: any) => {
      const cat = String(p?.category || p?.type || '').toLowerCase();
      if (docCats.has(cat)) return true;
      if (realPhotoCount < 12) {
        realPhotoCount++;
        return true;
      }
      return false;
    });
    const hasExplicitHero = cappedRaw.some(
      (p: any) => p && typeof p === 'object' && (p.isHero === true || p.role === 'cover'),
    );
    photos = cappedRaw.map((p: any, idx: number) => {
      const bId = p.buildingId || p.building_id || buildingId;
      const isHero = Boolean(
        p.isHero ?? (p.role === 'cover' ? true : !hasExplicitHero && idx === 0),
      );
      return {
        ...p,
        isHero,
        order: p.order ?? idx,
        caption: sanitizePhotoCaption(p.caption ?? supplemental.photo_captions?.[idx]) || undefined,
        role: p.role ?? (isHero ? 'cover' : undefined),
        buildingId: bId,
        category: p.category || p.type || DEFAULT_SEQUENCE[idx]?.[0] || 'interior',
      };
    });
  }
  // 2. v1 photo_urls + photo_captions 폴백
  else if (Array.isArray(supplemental.photo_urls) && supplemental.photo_urls.length > 0) {
    const validUrls = supplemental.photo_urls.filter(isSupportedMedia);
    photos = validUrls.slice(0, 12).map((url, i) => {
      const filename = decodeURIComponent(url.split('/').pop()?.split('?')[0] || '');
      const matched = TYPE_PATTERNS.find(([regex]) => regex.test(filename) || regex.test(url));
      const category = matched?.[1] ?? DEFAULT_SEQUENCE[i]?.[0] ?? 'interior';
      const caption = sanitizePhotoCaption(supplemental.photo_captions?.[i]) || undefined;

      return {
        url,
        category,
        caption,
        isHero: i === 0,
        autoClassified: true,
        order: i,
        buildingId,
      };
    });
  }

  // D33 BL-B: buildingId 필수 결속 — .buildingId가 없거나 불일치하면 제외
  // D32에서는 .buildingId가 없는 사진은 통과시켰으나, 이제 제외합니다.
  if (buildingId && photos.length > 0) {
    const targetId = String(buildingId).trim().toLowerCase();
    const ownPhotos = photos.filter(p => {
      const pid = (p as any).buildingId ? String((p as any).buildingId).trim().toLowerCase() : null;
      return !pid || pid === targetId;
    });
    if (ownPhotos.length < photos.length) {
      const excluded = photos.length - ownPhotos.length;
      log.warn(`[resolvePhotos] D33 BL-B: ${excluded}장 제외 — buildingId 미일치/미설정 (대상: ${buildingId})`);
    }
    // D33 BL-B: 만약 filtering 결과 0장이 되지만 원본 사진이 제공된 경우, 갤러리 붕괴 방지를 위해 경고와 함께 사진 유지
    if (ownPhotos.length === 0) {
      log.warn(`[resolvePhotos] D33 BL-B: 모든 사진이 buildingId 필터에서 제외됨 (${photos.map(p => (p as any).buildingId).join(', ')} vs ${buildingId}) — 갤러리 유지용 폴백으로 사진 보존`);
    } else {
      photos = ownPhotos;
    }
  }

  // D11a: 분류 라벨을 빈 캡션에 자동 복사하지 않는다 — 칩(라벨)과 캡션이 중복 렌더링되던 원인.
  //       캡션이 없으면 갤러리(A14)가 칩만 표시한다.
  // N6: 위치 순서만으로 자동 부여된 레거시 템플릿 캡션/분류("실내 전용 공간", "1층 로비 및 공용부" 등)는
  //     외관/항공 사진에 오기되는 원인이므로 정규화해 1·2페이지 모두에서 오분류를 제거한다.
  const POSITIONAL_TEMPLATE_CAPTIONS = new Set([
    '건물 외관 전경',
    '주변 도로 및 접근로',
    '1층 로비 및 공용부',
    '실내 전용 공간',
  ]);
  if (
    photos.length >= 3 &&
    photos[0]?.caption === '건물 외관 전경' &&
    photos[1]?.caption === '주변 도로 및 접근로' &&
    photos[2]?.caption === '1층 로비 및 공용부'
  ) {
    photos = photos.map((p, idx) =>
      p.caption && POSITIONAL_TEMPLATE_CAPTIONS.has(String(p.caption).trim())
        ? { ...p, caption: undefined, category: idx === 0 ? (p.category || 'exterior') : 'exterior' }
        : p,
    );
  }

  return photos;
}

/**
 * 브로커가 입력한 URL 배열을 갤러리용 typed photos로 변환합니다. (하위 호환)
 */
export function transformPhotoUrls(
  urls: string[],
  captions?: Record<number, string>,
): TransformedPhoto[] {
  const validUrls = urls.filter(isSupportedMedia);
  return validUrls.slice(0, 12).map((url, i) => {
    const filename = decodeURIComponent(url.split('/').pop()?.split('?')[0] || '');
    const matched = TYPE_PATTERNS.find(([regex]) => regex.test(filename) || regex.test(url));
    const type = matched?.[1] ?? DEFAULT_SEQUENCE[i]?.[0] ?? 'interior';
    const label = PHOTO_CATEGORY_LABELS[type] || matched?.[2] || `건물 사진 ${i + 1}`;

    return {
      url,
      type,
      label,
      caption: captions?.[i],
      order: i,
      isHero: i === 0,
    };
  });
}
