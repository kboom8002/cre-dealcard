/**
 * @file scripts/qa/council-fixtures/fictionalize-golden.ts
 * @description Generates 5 posture-isolated, 100% synthetic IM snapshots (`CC-05` External Egress Safe)
 *   under `e2e/golden-snapshots/council-fictional/` while preserving internal numerical consistency (Q1 default).
 *
 * Usage:
 *   npx tsx scripts/qa/council-fixtures/fictionalize-golden.ts --all
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import sharp from 'sharp';
import { computeDeterministicSha256Hex } from '../../../src/lib/qa/p-score-ssot';
import {
  auditEgressText,
  DEMO_SYNTHETIC_UUIDS,
  type ImPosture,
} from '../../../src/lib/qa/frontier-council';
import {
  EMAIL_SCRUB_RE,
  KR_PHONE_SCRUB_RE,
  RAW_UUID_SCRUB_RE,
  SHARE_TOKEN_SCRUB_RE,
  UNMASKED_JIBUN_DASH_RE,
  UNMASKED_LOT_SCRUB_RE,
  UNMASKED_ROAD_BLDG_RE,
} from '../../../src/lib/qa/telemetry-scrubber';

export interface PostureFictionalSpec {
  posture: ImPosture;
  sourceGoldenName: string;
  demoUuid: string;
  fictionalBuildingName: string;
  fictionalTitle: string;
  accentHex: string;
}

export const COUNCIL_FICTIONAL_POSTURE_SPECS: readonly PostureFictionalSpec[] = [
  {
    posture: 'income',
    sourceGoldenName: 'income-wellbing-r3',
    demoUuid: DEMO_SYNTHETIC_UUIDS[0],
    fictionalBuildingName: '샘플빌딩 INCOME',
    fictionalTitle: '샘플권역 수익형 근생빌딩 (샘플빌딩)',
    accentHex: '#18335F',
  },
  {
    posture: 'owner_occupied',
    sourceGoldenName: 'owner-seocho-r3',
    demoUuid: DEMO_SYNTHETIC_UUIDS[1],
    fictionalBuildingName: '샘플빌딩 OWNER',
    fictionalTitle: '샘플권역 사옥형 오피스빌딩 (샘플빌딩)',
    accentHex: '#0F4C5C',
  },
  {
    posture: 'development',
    sourceGoldenName: 'development-jamwon-r3',
    demoUuid: DEMO_SYNTHETIC_UUIDS[2],
    fictionalBuildingName: '샘플빌딩 DEV',
    fictionalTitle: '샘플권역 개발형 부지·빌딩 (샘플빌딩)',
    accentHex: '#3B3F70',
  },
  {
    posture: 'operating',
    sourceGoldenName: 'operating-hotel-r2',
    demoUuid: DEMO_SYNTHETIC_UUIDS[3],
    fictionalBuildingName: '샘플스테이 OPERATING',
    fictionalTitle: '샘플권역 운영형 스테이 매각 (샘플스테이)',
    accentHex: '#1E4D3B',
  },
  {
    posture: 'trading',
    sourceGoldenName: 'trading-sinsa-r3',
    demoUuid: DEMO_SYNTHETIC_UUIDS[4],
    fictionalBuildingName: '샘플프라자 TRADING',
    fictionalTitle: '샘플권역 매매형 상업빌딩 (샘플프라자)',
    accentHex: '#4A3525',
  },
] as const;

const KNOWN_SOURCE_BUILDING_AND_LANDMARK_NEEDLES = [
  '웰빙프라자',
  '신촌로47번길',
  '보정동',
  '보정권역',
  '기흥구',
  '용인시',
  '죽전역',
  '보정역',
  '서교석',
  'JS부동산중개법인',
  'FM빌딩',
  '서운로6길',
  '서초동',
  '서초권역',
  '양재역',
  '두원빌딩',
  '신반포로47길',
  '잠원동',
  '잠원·신사권역',
  '신사역',
  '논현역',
  '에이치에비뉴호텔',
  '에이치 에비뉴',
  '에이치에비뉴',
  '이화여대길',
  '대현동',
  '이대역',
  '이대점',
  '이대권역',
  '신촌역',
  'ICL빌딩',
  '논현로',
  '신사동',
  '신사·압구정권역',
  '압구정역',
  '을지병원',
  '도산대로',
];

const GENERIC_TENANT_WORDS = new Set([
  '공실',
  '자가',
  '자가사용',
  '임대중',
  '기계실',
  '주차장',
  '관리실',
  '창고',
  '카페',
  '제과점',
  '미용실',
  '음식점',
  '편의점',
  '약국',
  '의원',
  '병원',
  '학원',
  '사무실',
  '오피스',
  '상가',
  '근린생활시설',
  '근생',
  '파티룸',
  '스튜디오',
  '소매점',
  '일반음식점',
  '휴게음식점',
]);

/**
 * Extracts specific real-world needles from the 5 tracked source golden snapshots at runtime
 * so `egress.ts` and tests can verify zero leak without committing raw PII needles.
 */
export function collectSourceGoldenNeedles(rootDir = process.cwd()): string[] {
  const snapDir = path.join(rootDir, 'e2e', 'golden-snapshots');
  const needles = new Set<string>(KNOWN_SOURCE_BUILDING_AND_LANDMARK_NEEDLES);

  for (const spec of COUNCIL_FICTIONAL_POSTURE_SPECS) {
    const p = path.join(snapDir, `${spec.sourceGoldenName}.json`);
    if (!fs.existsSync(p)) continue;
    const snap = JSON.parse(fs.readFileSync(p, 'utf8')) as Record<string, any>;

    for (const val of [
      snap.docId,
      snap.buildingId,
      snap.doc?.id,
      snap.building?.id,
      snap.building?.address,
      snap.building?.pnu,
      snap.building?.lat ? String(snap.building.lat).slice(0, 8) : '',
      snap.building?.lng ? String(snap.building.lng).slice(0, 9) : '',
      snap.doc?.body?.resolved_address,
      snap.broker?.display_name,
      snap.broker?.company_name,
      snap.broker?.registration_no,
    ]) {
      if (typeof val === 'string' && val.trim().length >= 3 && !val.includes('E2E 테스트')) {
        needles.add(val.trim());
      }
    }

    const poi = snap.liveEnrichment?.locationPoi;
    if (poi && typeof poi === 'object') {
      if (typeof poi.nearestStation?.name === 'string' && poi.nearestStation.name.length >= 2) {
        needles.add(poi.nearestStation.name.trim());
      }
      for (const arrKey of ['keySpots', 'candidateSpots', 'apartmentTopComplexes']) {
        const arr = poi[arrKey];
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (typeof item?.name === 'string' && item.name.trim().length >= 3) {
              needles.add(item.name.trim());
            }
          }
        }
      }
    }

    const leases = snap.doc?.body?.floor_leases;
    if (Array.isArray(leases)) {
      for (const l of leases) {
        const tn = typeof l?.tenant_name === 'string' ? l.tenant_name.trim() : '';
        if (tn.length >= 3 && !GENERIC_TENANT_WORDS.has(tn)) {
          needles.add(tn);
        }
      }
    }
  }

  return [...needles].sort((a, b) => b.length - a.length);
}

async function createPlaceholderPng(
  outPath: string,
  opts: { width: number; height: number; hex: string; variant: 'photo' | 'cadastral' },
): Promise<void> {
  // Pure geometric architectural SVG — zero <text> tags (Rule 66 Sharp CJK safe!)
  const svg =
    opts.variant === 'cadastral'
      ? `<svg width="${opts.width}" height="${opts.height}" xmlns="http://www.w3.org/2000/svg">
          <rect width="100%" height="100%" fill="#F1F5F9"/>
          <path d="M0 95 L${opts.width} 82 M0 340 L${opts.width} 355 M145 0 L165 ${opts.height} M485 0 L465 ${opts.height}" stroke="#CBD5E1" stroke-width="14"/>
          <path d="M165 88 L325 84 L320 215 L158 220 Z M325 84 L472 80 L468 210 L320 215 Z M158 220 L230 218 L224 346 L152 344 Z M415 212 L468 210 L462 350 L408 348 Z" fill="#E2E8F0" stroke="#94A3B8" stroke-width="2"/>
          <polygon points="232,128 416,118 408,314 224,322" fill="${opts.hex}" fill-opacity="0.24" stroke="#DC2626" stroke-width="4.5"/>
          <circle cx="320" cy="220" r="8" fill="#DC2626" stroke="#FFFFFF" stroke-width="2.5"/>
        </svg>`
      : `<svg width="${opts.width}" height="${opts.height}" xmlns="http://www.w3.org/2000/svg">
          <rect width="100%" height="100%" fill="#E2E8F0"/>
          <rect x="0" y="${Math.round(opts.height * 0.78)}" width="${opts.width}" height="${Math.round(opts.height * 0.22)}" fill="#CBD5E1"/>
          <rect x="${Math.round(opts.width * 0.24)}" y="${Math.round(opts.height * 0.14)}" width="${Math.round(opts.width * 0.52)}" height="${Math.round(opts.height * 0.64)}" rx="6" fill="${opts.hex}"/>
          <rect x="${Math.round(opts.width * 0.30)}" y="${Math.round(opts.height * 0.22)}" width="${Math.round(opts.width * 0.40)}" height="${Math.round(opts.height * 0.10)}" fill="#F8FAFC" fill-opacity="0.65"/>
          <rect x="${Math.round(opts.width * 0.30)}" y="${Math.round(opts.height * 0.38)}" width="${Math.round(opts.width * 0.40)}" height="${Math.round(opts.height * 0.10)}" fill="#F8FAFC" fill-opacity="0.65"/>
          <rect x="${Math.round(opts.width * 0.30)}" y="${Math.round(opts.height * 0.54)}" width="${Math.round(opts.width * 0.40)}" height="${Math.round(opts.height * 0.10)}" fill="#F8FAFC" fill-opacity="0.65"/>
        </svg>`;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await sharp(Buffer.from(svg)).png({ palette: true, quality: 90 }).toFile(outPath);
}

function scrubStringPreservingStructure(
  raw: string,
  replacements: ReadonlyArray<[string, string]>,
  demoUuid: string,
): string {
  let s = raw;
  for (const [needle, repl] of replacements) {
    if (!needle) continue;
    s = s.split(needle).join(repl);
  }

  // Protect ISO dates, year-quarters, floor ranges, and demo UUIDs before regex scrubbing
  const savedTokens: string[] = [];
  const protect = (re: RegExp) => {
    s = s.replace(re, (m) => {
      const idx = savedTokens.length;
      savedTokens.push(m);
      return `__PROT_${idx}__`;
    });
  };
  protect(/\b(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])(?:[./-](?:0?[1-9]|[12]\d|3[01]))?\b/g);
  protect(/\b20\d{2}-\d{1,2}(?:분기|월|호)\b/g);
  protect(/(?:지하|지상|B)?\d{1,2}\s*[-~]\s*\d{1,2}\s*(?:층|F|호)/gi);
  protect(/\b(?:A\d{2}|BRK-UX-\d{2})\b/g);

  s = s
    .replace(SHARE_TOKEN_SCRUB_RE, 'redacted-token')
    .replace(EMAIL_SCRUB_RE, 'contact-redacted')
    .replace(/\b\d{5}-20\d{2}-\d{5}\b/g, '예시-등록번호')
    .replace(KR_PHONE_SCRUB_RE, '연락처 비공개')
    .replace(RAW_UUID_SCRUB_RE, demoUuid)
    .replace(/\b\d{19}\b/g, '0000000000000000000')
    .replace(/\b3[3-8]\.\d{4,}\b/g, '0')
    .replace(/\b12[4-9]\.\d{4,}\b/g, '0')
    .replace(UNMASKED_LOT_SCRUB_RE, '샘플동 ')
    .replace(UNMASKED_ROAD_BLDG_RE, '예시로 ')
    .replace(/\b\d{1,4}번지\b/g, '번지비공개')
    .replace(UNMASKED_JIBUN_DASH_RE, '일대');

  s = s.replace(/__PROT_(\d+)__/g, (_, i) => savedTokens[Number(i)] ?? '');
  s = s.replace(/\b(샘플시|샘플구|샘플동)(?:\s+\1)+/g, '$1');
  return s;
}

export async function generateFictionalizedCouncilSnapshots(
  rootDir = process.cwd(),
): Promise<{ outDir: string; postures: ImPosture[]; needleHashesCount: number }> {
  const srcSnapDir = path.join(rootDir, 'e2e', 'golden-snapshots');
  const outSnapDir = path.join(srcSnapDir, 'council-fictional');
  fs.mkdirSync(outSnapDir, { recursive: true });

  const allSourceNeedles = collectSourceGoldenNeedles(rootDir);

  for (const spec of COUNCIL_FICTIONAL_POSTURE_SPECS) {
    const srcFile = path.join(srcSnapDir, `${spec.sourceGoldenName}.json`);
    const snap = JSON.parse(fs.readFileSync(srcFile, 'utf8')) as Record<string, any>;

    // Build placeholder assets for this posture
    const assetRelPhoto1 = `${spec.posture}/photo-01.png`;
    const assetRelPhoto2 = `${spec.posture}/photo-02.png`;
    const assetRelCadastral = `${spec.posture}/cadastral.png`;
    await createPlaceholderPng(path.join(outSnapDir, assetRelPhoto1), {
      width: 800,
      height: 600,
      hex: spec.accentHex,
      variant: 'photo',
    });
    await createPlaceholderPng(path.join(outSnapDir, assetRelPhoto2), {
      width: 800,
      height: 600,
      hex: '#334155',
      variant: 'photo',
    });
    await createPlaceholderPng(path.join(outSnapDir, assetRelCadastral), {
      width: 640,
      height: 440,
      hex: spec.accentHex,
      variant: 'cadastral',
    });

    // Replace top-level IDs & metadata
    snap.name = spec.posture;
    snap.fixtureDir = `council-fictional/${spec.posture}`;
    snap.capturedAt = '2026-12-06T00:00:00.000Z';
    snap.docId = spec.demoUuid;
    snap.buildingId = spec.demoUuid;

    if (snap.doc && typeof snap.doc === 'object') {
      snap.doc.id = spec.demoUuid;
      snap.doc.title = spec.fictionalTitle;
    }

    if (snap.broker && typeof snap.broker === 'object') {
      snap.broker = {
        display_name: '가상 담당 중개사',
        company_name: '가상 부동산중개법인',
        phone: '연락처 비공개(예시)',
        email: 'contact-redacted',
        registration_no: '예시-등록번호',
      };
    }

    if (snap.building && typeof snap.building === 'object') {
      snap.building.id = spec.demoUuid;
      snap.building.address = '서울특별시 샘플구 샘플동 (상세 지번 비공개)';
      snap.building.pnu = null;
      snap.building.lat = 0;
      snap.building.lng = 0;
      snap.building.area_signal = '샘플권역';
      if (snap.building.layers && typeof snap.building.layers === 'object') {
        delete snap.building.layers.coordinates;
        delete snap.building.layers.pnu;
      }
    }

    const body = snap.doc?.body;
    if (body && typeof body === 'object') {
      body.heroTitle = spec.fictionalTitle;
      body.ogTitle = spec.fictionalTitle;
      body.resolved_address = '서울특별시 샘플구 샘플동';
      body.coordinates = null;
      body.mapImageUrl = null;
      body.photos = [`$asset-data:${assetRelPhoto1}`, `$asset-data:${assetRelPhoto2}`];
      body.photo_urls = [`$asset-data:${assetRelPhoto1}`, `$asset-data:${assetRelPhoto2}`];
      if (Array.isArray(body.photos_v2)) {
        body.photos_v2 = body.photos_v2.slice(0, 2).map((item: Record<string, any>, i: number) => ({
          ...item,
          id: `photo-synth-${i + 1}`,
          url: `$asset-data:${i === 0 ? assetRelPhoto1 : assetRelPhoto2}`,
          storage_path: null,
          caption: i === 0 ? '외관 예시 이미지 A' : '전면 예시 이미지 B',
        }));
      }
      if (Array.isArray(body.floor_leases)) {
        body.floor_leases = body.floor_leases.map((l: Record<string, any>, idx: number) => {
          const rawTn = typeof l?.tenant_name === 'string' ? l.tenant_name.trim() : '';
          const nextTenant =
            !rawTn || GENERIC_TENANT_WORDS.has(rawTn)
              ? rawTn
              : `임차인 ${String.fromCharCode(65 + (idx % 26))}`;
          return {
            ...l,
            tenant_name: nextTenant,
          };
        });
      }
      if (body.enrichment && typeof body.enrichment === 'object') {
        body.enrichment.cadastralMapImage = `$asset-data:${assetRelCadastral}`;
        body.enrichment.hasCadastralMap = true;
      }
      if ('cadastralMapImage' in body) {
        body.cadastralMapImage = `$asset-data:${assetRelCadastral}`;
      }
      if ('cadastralImage' in body) {
        body.cadastralImage = `$asset-data:${assetRelCadastral}`;
      }
    }

    if (snap.liveEnrichment && typeof snap.liveEnrichment === 'object') {
      snap.liveEnrichment.cadastralMapImage = `$asset-data:${assetRelCadastral}`;
      snap.liveEnrichment.hasCadastralMap = true;
      const poi = snap.liveEnrichment.locationPoi;
      if (poi && typeof poi === 'object') {
        if (poi.nearestStation && typeof poi.nearestStation === 'object') {
          poi.nearestStation = {
            ...poi.nearestStation,
            name: '샘플역',
            line: '샘플선',
            lat: 0,
            lng: 0,
          };
        }
        for (const [arrKey, prefix] of [
          ['keySpots', '주요 거점'],
          ['candidateSpots', '주변 상권'],
          ['apartmentTopComplexes', '배후 단지'],
        ] as const) {
          if (Array.isArray(poi[arrKey])) {
            poi[arrKey] = poi[arrKey].map((it: Record<string, any>, idx: number) => ({
              ...it,
              name: `${prefix} ${idx + 1}`,
              address: '서울특별시 샘플구 샘플동',
              roadAddress: '서울특별시 샘플구 예시로',
              lat: 0,
              lng: 0,
            }));
          }
        }
      }
    }

    // Build sorted replacement table (longest needle first)
    const replacements: Array<[string, string]> = allSourceNeedles.map((n) => {
      if (n.endsWith('역')) return [n, '샘플역'];
      if (n.endsWith('빌딩') || n.endsWith('프라자') || n.includes('호텔')) {
        return [n, spec.fictionalBuildingName];
      }
      if (n.endsWith('동')) return [n, '샘플동'];
      if (n.endsWith('특별시') || n.endsWith('광역시') || n.endsWith('자치시') || n.endsWith('자치도')) {
        return [n, n];
      }
      if (n.endsWith('시')) return [n, '샘플시'];
      if (n.endsWith('구')) return [n, '샘플구'];
      if (n.includes('권역')) return [n, '샘플권역'];
      if (n.includes('로') || n.includes('길') || n.includes('대로')) return [n, '예시로'];
      if (n.includes('중개법인')) return [n, '가상 부동산중개법인'];
      return [n, '샘플명칭'];
    });

    const deepScrub = (val: unknown, keyHint = ''): unknown => {
      if (typeof val === 'string') {
        const isCadastralKey = /cadastral|zoningmap|parcelmap/i.test(keyHint) || /cadastral/i.test(val);
        if (val.startsWith('$asset-data:')) {
          const rel = val.slice('$asset-data:'.length);
          if (rel.startsWith(`${spec.posture}/`)) return val;
          return `$asset-data:${isCadastralKey ? assetRelCadastral : assetRelPhoto1}`;
        }
        if (val.startsWith('$asset-path:')) {
          return `$asset-data:${isCadastralKey ? assetRelCadastral : assetRelPhoto1}`;
        }
        if (/^https?:\/\//i.test(val)) {
          return `$asset-data:${isCadastralKey ? assetRelCadastral : assetRelPhoto1}`;
        }
        if (val.startsWith('data:image/')) {
          return `$asset-data:${isCadastralKey ? assetRelCadastral : assetRelPhoto1}`;
        }
        return scrubStringPreservingStructure(val, replacements, spec.demoUuid);
      }
      if (Array.isArray(val)) return val.map((item) => deepScrub(item, keyHint));
      if (val && typeof val === 'object') {
        const outObj: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          if (k === 'lat' || k === 'lng' || k === 'latitude' || k === 'longitude') {
            outObj[k] = typeof v === 'number' ? 0 : null;
          } else if (k === 'pnu') {
            outObj[k] = null;
          } else {
            outObj[k] = deepScrub(v, k);
          }
        }
        return outObj;
      }
      return val;
    };

    const sanitizedSnap = deepScrub(snap);
    const serialized = JSON.stringify(sanitizedSnap, null, 2);

    // Mandatory Egress Audit (`CC-05` — fail-loud on even 1 leak!)
    const hits = auditEgressText(serialized, `council-fictional/${spec.posture}.json`, {
      needles: allSourceNeedles,
      allowDemoSeedUuids: true,
    });
    if (hits.length > 0) {
      throw new Error(
        `[fictionalize-golden] Egress audit FAILED on ${spec.posture} (${hits.length} hits): ${JSON.stringify(hits.slice(0, 8))}`,
      );
    }

    fs.writeFileSync(path.join(outSnapDir, `${spec.posture}.json`), serialized, 'utf8');
  }

  // Commit only SHA-256 hashes of source needles (zero raw PII in git!)
  const needleHashes = allSourceNeedles
    .map((n) => computeDeterministicSha256Hex(n.toLowerCase()))
    .sort();
  fs.writeFileSync(
    path.join(outSnapDir, 'needles.sha256.json'),
    JSON.stringify(
      {
        schemaVersion: 'council-fictional-needle-hashes/v1',
        generatedAt: '2026-12-06T00:00:00.000Z',
        needleCount: needleHashes.length,
        sha256Hashes: needleHashes,
      },
      null,
      2,
    ),
    'utf8',
  );

  return {
    outDir: outSnapDir,
    postures: COUNCIL_FICTIONAL_POSTURE_SPECS.map((s) => s.posture),
    needleHashesCount: needleHashes.length,
  };
}

if (require.main === module) {
  generateFictionalizedCouncilSnapshots()
    .then((res) => {
      console.log(
        `✅ [fictionalize-golden] Generated ${res.postures.length} fictionalized posture snapshots (${res.postures.join(', ')}) with 0 egress hits (${res.needleHashesCount} source needle hashes recorded).`,
      );
    })
    .catch((err) => {
      console.error('❌ [fictionalize-golden] Failed:', err);
      process.exitCode = 1;
    });
}
