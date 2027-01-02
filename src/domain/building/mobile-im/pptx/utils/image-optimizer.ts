/**
 * 이미지 최적화 및 정적 지도 유틸리티
 * sharp 기반 리사이즈/압축 → Buffer 반환 (Base64 대비 33% 용량 절감)
 * Vercel Pro (3GB 메모리) 환경 최적화
 */
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import sharp from 'sharp';
import { isRealProductionRuntime } from '@/lib/env';
import { selectLocationPois, classifyPoi, bearingDeg, directionKo, formatOffViewLabel, type PoiCandidate, type SelectedPoi } from '../location-poi-selector';
import {
  TARGET_PIN,
  POI_MARKER_R,
  buildNumberedPoiLayer,
  buildTargetPinSvg,
  buildWalkCircleSvg,
  buildNorthArrowSvg,
  buildScaleBarSvg,
  chooseWalkCircle,
  chooseLocationZoom,
  placeEdgeMarkers,
  ANCHOR_LANDMARK_MAX_M,
  type PlacedPoi,
  type ViewRect,
} from './location-map-overlay';
import { scrubKakaoExitMarkers } from './kakao-basemap-scrub';
import { C } from '../imlib';
import { getVWorldReferer } from '@/lib/external/vworld-config';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('image-optimizer');

// Bound libvips off-heap arena/cache on serverless to prevent RSS OOM spikes (>2GB)
try {
  sharp.cache({ memory: 32, files: 0, items: 64 });
  sharp.concurrency(2);
} catch {
  // Safe no-op when sharp is mocked in unit tests
}


export interface OptimizedImage {
  /** 원본 요청 URL 또는 경로 */
  sourceUrl?: string;
  /** Buffer 직접 전달용 (PPTX 삽입 시 data: Buffer 사용) */
  buffer: Buffer;
  /** 하위 호환 — base64 문자열 */
  base64: string;
  width: number;
  height: number;
  sizeBytes: number;
  // D31 M-1: DPI 메타데이터
  /** 리사이즈 전 원본 폭 (px) */
  originalWidth: number;
  /** 리사이즈 전 원본 높이 (px) */
  originalHeight: number;
  /** 원본 비율 (width / height) */
  aspectRatio: number;
  /** 알파 채널이 포함된 투명 그래픽(배너·로고 등) 여부 */
  isTransparentGraphic?: boolean;
  /** 알파 채널 평균값 (0=완전 투명 ~ 255=불투명) */
  alphaMean?: number;
  /** 이미지 섀넌 엔트로피 (단색/표 텍스트 스크린샷 판별용) */
  entropy?: number;
  /** RGB 채널 평균 편차 (무채색 UI 캡처/문서 판별용) */
  rgbSpread?: number;
}

/**
 * 명함·로고·UI 표 캡처 등 현장 실사 사진이 아닌 비사진 그래픽 여부 판별
 */
export function isNonPhotoGraphic(opt: OptimizedImage): boolean {
  if (opt.isTransparentGraphic && (opt.alphaMean ?? 255) < 200) return true;
  if (opt.aspectRatio > 3.0 || opt.aspectRatio < 0.30) return true;
  if (opt.originalWidth >= 64 && opt.originalHeight >= 64) {
    if (opt.originalHeight < 180) return true;
    if (opt.entropy !== undefined && opt.entropy < 3.5 && (opt.rgbSpread ?? 99) < 3.0) return true;
  }
  return false;
}

const MAX_INTAKE_BYTES = 10 * 1024 * 1024; // 10MB intake guard against serverless OOM
const ALLOWED_LOCAL_IMAGE_EXT_RE = /\.(?:jpe?g|png|webp|gif|avif)$/i;

function isBlockedIpv4(v4: string): boolean {
  const parts = v4.split('.');
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = nums;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 cloud IMDS & link-local
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function parseIpv6Groups(v6: string): number[] | null {
  let working = v6;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = working.slice(lastColon + 1);
    const parts = ipv4Tail.split('.');
    if (parts.length !== 4) return null;
    const octets = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblParts = working.split('::');
  if (dblParts.length > 2) return null;
  const head = dblParts[0] ? dblParts[0].split(':') : [];
  const tail = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':') : [];
  const missing = 8 - (head.length + tail.length);
  if (dblParts.length === 1 && missing !== 0) return null;
  if (dblParts.length === 2 && missing < 1) return null;

  const full = [...head, ...Array<string>(dblParts.length === 2 ? missing : 0).fill('0'), ...tail];
  if (full.length !== 8) return null;
  const groups = full.map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN));
  if (groups.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return groups;
}

export function isBlockedPrivateOrInternalIp(rawIp: string): boolean {
  const cleaned = String(rawIp || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0]
    .toLowerCase();
  if (!cleaned) return true;

  const mappedDotted = cleaned.match(/^(?:::ffff:|0{1,4}(?::0{1,4}){4}:ffff:)(\d+\.\d+\.\d+\.\d+)$/i);
  if (mappedDotted) {
    return isBlockedIpv4(mappedDotted[1]);
  }

  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    return isBlockedIpv4(cleaned);
  }
  if (ipVersion !== 6) {
    return true;
  }

  const groups = parseIpv6Groups(cleaned);
  if (!groups) return true;

  const allZeroPrefix6 = groups.slice(0, 6).every((g) => g === 0);
  const allZeroPrefix5 = groups.slice(0, 5).every((g) => g === 0);

  // :: (unspecified) and ::1 (loopback)
  if (allZeroPrefix6 && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }
  // fc00::/7 Unique Local Address (ULA)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 Link-local
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 Multicast
  if ((groups[0] & 0xff00) === 0xff00) return true;
  // ::ffff:0:0/96 IPv4-mapped IPv6
  if (allZeroPrefix5 && groups[5] === 0xffff) {
    const v4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }
  // ::x.x.x.x IPv4-compatible IPv6
  if (allZeroPrefix6 && (groups[6] !== 0 || groups[7] > 1)) {
    const v4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
    if (isBlockedIpv4(v4)) return true;
  }
  // 64:ff9b::/96 NAT64 well-known prefix
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  ) {
    const v4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
    if (isBlockedIpv4(v4)) return true;
  }

  return false;
}

export function isPathInsideRoot(targetPath: string, rootDir: string): boolean {
  if (!targetPath || !rootDir || targetPath.includes('\0')) return false;
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return (
    Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel)) &&
    ALLOWED_LOCAL_IMAGE_EXT_RE.test(resolvedTarget)
  );
}

export async function fetchSafeImageBuffer(
  rawUrl: string,
  extraHeaders?: Record<string, string>,
): Promise<Buffer | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  // Reject cleartext http:// (and any non-HTTPS scheme), URL credentials, and non-443 ports
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;

  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return null;
  }

  let validatedRecords: Array<{ address: string; family: 4 | 6 }> = [];
  if (net.isIP(host) !== 0) {
    if (isBlockedPrivateOrInternalIp(host)) return null;
  } else {
    let records: dns.LookupAddress[];
    try {
      records = await dns.promises.lookup(host, { all: true });
    } catch {
      return null;
    }
    if (!Array.isArray(records) || records.length === 0) return null;
    if (records.some((rec) => !rec?.address || isBlockedPrivateOrInternalIp(rec.address))) {
      return null;
    }
    validatedRecords = records.map((rec) => ({
      address: rec.address,
      family: rec.family === 6 || net.isIP(rec.address) === 6 ? 6 : 4,
    }));
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  let pinnedDispatcher: { close?: () => Promise<void> } | undefined;

  try {
    const isFetchMocked = Boolean((fetch as unknown as { mock?: unknown }).mock);
    if (validatedRecords.length > 0 && !isFetchMocked) {
      try {
        type LookupCb = (
          err: NodeJS.ErrnoException | null,
          address: string | dns.LookupAddress[],
          family?: number,
        ) => void;
        const pinnedLookup = (
          lookupHost: string,
          optsOrCb: { all?: boolean; family?: number } | LookupCb,
          maybeCb?: LookupCb,
        ): void => {
          const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
          const opts = typeof optsOrCb === 'object' && optsOrCb !== null ? optsOrCb : {};
          if (!cb) return;
          const filtered =
            opts.family === 4 || opts.family === 6
              ? validatedRecords.filter((r) => r.family === opts.family)
              : validatedRecords;
          if ((opts.family === 4 || opts.family === 6) && filtered.length === 0) {
            const notFoundErr = Object.assign(new Error(`queryA/AAAA ENOTFOUND ${lookupHost}`), {
              code: 'ENOTFOUND',
            });
            cb(notFoundErr, '');
            return;
          }
          const chosen = filtered.length > 0 ? filtered : validatedRecords;
          if (opts.all) {
            cb(null, chosen);
          } else {
            cb(null, chosen[0].address, chosen[0].family);
          }
        };

        const undiciSpecifier = 'undici';
        const undiciMod = (await import(/* turbopackIgnore: true */ undiciSpecifier)) as {
          Agent?: new (options: { connect: { lookup: typeof pinnedLookup } }) => {
            close?: () => Promise<void>;
          };
        };
        if (typeof undiciMod.Agent === 'function') {
          pinnedDispatcher = new undiciMod.Agent({ connect: { lookup: pinnedLookup } });
        }
      } catch {
        // Gracefully fall back to post-connect DNS re-verification if undici is unavailable
      }
    }

    const fetchInit: RequestInit & { dispatcher?: unknown } = {
      redirect: 'error',
      signal: controller.signal,
      ...(extraHeaders ? { headers: extraHeaders } : {}),
      ...(pinnedDispatcher ? { dispatcher: pinnedDispatcher } : {}),
    };

    const response = await fetch(parsed.toString(), fetchInit);
    if (!response.ok) return null;

    if (validatedRecords.length > 0 && !isFetchMocked && !pinnedDispatcher) {
      const postRecords = await dns.promises.lookup(host, { all: true }).catch(() => []);
      if (
        !Array.isArray(postRecords) ||
        postRecords.length === 0 ||
        postRecords.some((rec) => !rec?.address || isBlockedPrivateOrInternalIp(rec.address))
      ) {
        controller.abort();
        return null;
      }
    }

    const contentLength = response.headers?.get?.('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_INTAKE_BYTES) {
      log.warn(`[optimizeImageForPptx] Content-Length (${contentLength} bytes) exceeds 10MB limit: ${rawUrl}`);
      controller.abort();
      return null;
    }

    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let receivedBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          receivedBytes += value.byteLength;
          if (receivedBytes > MAX_INTAKE_BYTES) {
            await reader.cancel().catch(() => undefined);
            controller.abort();
            log.warn(`[optimizeImageForPptx] Stream exceeded 10MB limit (${receivedBytes} bytes): ${rawUrl}`);
            return null;
          }
          chunks.push(Buffer.from(value));
        }
      }
      return Buffer.concat(chunks, receivedBytes);
    }

    // Fallback ONLY if response.body is absent in a unit-test mock
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_INTAKE_BYTES) {
      return null;
    }
    return Buffer.from(arrayBuffer);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    if (pinnedDispatcher?.close) {
      await pinnedDispatcher.close().catch(() => undefined);
    }
  }
}

/**
 * URL에서 이미지를 가져와 PPTX 삽입용으로 최적화
 * - 최대 1280px 리사이즈 (SOTA: 슬라이드 가로폭 이상으로 커지지 않도록)
 * - JPEG 75% 품질 (mozjpeg)
 * - WebP → JPEG 강제 변환
 */
export async function optimizeImageForPptx(
  imageUrl: string | Buffer,
  maxWidth = 1800, // D29 M-11: 실효 dpi 180 기반 (10" × 180dpi)
  quality = 75,
  minWidth = 0
): Promise<OptimizedImage | null> {
  try {
    if (!imageUrl) {
      return null;
    }
    let inputBuffer: Buffer | null = null;

    if (Buffer.isBuffer(imageUrl)) {
      inputBuffer = imageUrl;
    } else if (typeof imageUrl !== 'string' || imageUrl.startsWith('blob:') || imageUrl.includes('\0')) {
      return null;
    } else if (imageUrl.startsWith('data:') || /^image\/[a-zA-Z0-9.+-]+;base64,/.test(imageUrl)) {
      const base64Data = imageUrl.split(',')[1];
      if (!base64Data) return null;
      if (base64Data.length * 0.75 > MAX_INTAKE_BYTES) {
        log.warn('[optimizeImageForPptx] Data URL exceeds 10MB guard, aborting to prevent OOM');
        return null;
      }
      inputBuffer = Buffer.from(base64Data, 'base64');
    } else if (/^(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR)/.test(imageUrl) && imageUrl.length > 256) {
      if (imageUrl.length * 0.75 > MAX_INTAKE_BYTES) {
        log.warn('[optimizeImageForPptx] Raw base64 exceeds 10MB guard, aborting to prevent OOM');
        return null;
      }
      inputBuffer = Buffer.from(imageUrl, 'base64');
    } else if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
      inputBuffer = await fetchSafeImageBuffer(imageUrl);
      if (!inputBuffer) return null;
    } else if (imageUrl.startsWith('/api/public/testguide-assets/')) {
      let relSlug = '';
      try {
        relSlug = decodeURIComponent(imageUrl.replace(/^\/api\/public\/testguide-assets\//, ''));
      } catch {
        return null;
      }
      const im261110Root = path.join(/*turbopackIgnore: true*/ process.cwd(), 'docs', 'im261110');
      const testguideRoot = path.join(/*turbopackIgnore: true*/ process.cwd(), 'docs', 'testguide');
      const im261110Path = path.join(/*turbopackIgnore: true*/ im261110Root, relSlug);
      const testguidePath = path.join(/*turbopackIgnore: true*/ testguideRoot, relSlug);
      const safeIm261110 = isPathInsideRoot(im261110Path, im261110Root);
      const safeTestguide = isPathInsideRoot(testguidePath, testguideRoot);

      if (!safeIm261110 && !safeTestguide) {
        log.warn(`[optimizeImageForPptx] Rejected unsafe testguide-assets path: ${imageUrl}`);
        return null;
      }

      if (safeIm261110 && fs.existsSync(/*turbopackIgnore: true*/ im261110Path)) {
        inputBuffer = fs.readFileSync(/*turbopackIgnore: true*/ im261110Path);
      } else if (safeTestguide && fs.existsSync(/*turbopackIgnore: true*/ testguidePath)) {
        inputBuffer = fs.readFileSync(/*turbopackIgnore: true*/ testguidePath);
      } else {
        const baseFilename = path.basename(relSlug);
        try {
          const { TESTGUIDE_IMAGE_CDN_MAP } = await import('@/lib/testguide/testguide-data');
          const cdnUrl = TESTGUIDE_IMAGE_CDN_MAP[baseFilename];
          if (cdnUrl) {
            inputBuffer = await fetchSafeImageBuffer(cdnUrl);
          }
        } catch {
          // Fall through to deterministic sharp placeholder
        }
        if (!inputBuffer) {
          inputBuffer = await sharp({
            create: {
              width: 1280,
              height: 853,
              channels: 3,
              background: { r: 30, g: 41, b: 59 },
            },
          })
            .jpeg({ quality: 88, mozjpeg: true })
            .toBuffer();
        }
      }
    } else {
      // Reject non-path URI schemes (e.g. file://, ftp://) while preserving Windows drive paths (C:\...)
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(imageUrl) && !/^[a-zA-Z]:[\\/]/.test(imageUrl)) {
        return null;
      }

      const publicRoot = path.join(/*turbopackIgnore: true*/ process.cwd(), 'public');
      if (isRealProductionRuntime()) {
        const candidate = imageUrl.startsWith('/')
          ? path.join(/*turbopackIgnore: true*/ publicRoot, imageUrl.replace(/^\/+/, ''))
          : path.resolve(/*turbopackIgnore: true*/ publicRoot, imageUrl);
        if (!isPathInsideRoot(candidate, publicRoot) || !fs.existsSync(/*turbopackIgnore: true*/ candidate)) {
          log.warn(`[optimizeImageForPptx] Local image file outside public/ or missing in prod: ${imageUrl}`);
          return null;
        }
        inputBuffer = fs.readFileSync(/*turbopackIgnore: true*/ candidate);
      } else {
        const allowedNonProdRoots = [
          publicRoot,
          path.join(/*turbopackIgnore: true*/ process.cwd(), 'docs'),
          path.join(/*turbopackIgnore: true*/ process.cwd(), 'e2e'),
        ];
        const candidates: string[] = [];
        if (imageUrl.startsWith('/') && !imageUrl.startsWith('//')) {
          candidates.push(path.join(/*turbopackIgnore: true*/ publicRoot, imageUrl.replace(/^\/+/, '')));
        }
        candidates.push(path.resolve(/*turbopackIgnore: true*/ process.cwd(), imageUrl));
        candidates.push(path.resolve(/*turbopackIgnore: true*/ publicRoot, imageUrl));

        let resolvedSafeFile: string | null = null;
        for (const candidate of candidates) {
          if (
            allowedNonProdRoots.some((root) => isPathInsideRoot(candidate, root)) &&
            fs.existsSync(/*turbopackIgnore: true*/ candidate)
          ) {
            resolvedSafeFile = candidate;
            break;
          }
        }
        if (!resolvedSafeFile) {
          log.warn(`[optimizeImageForPptx] Local image file outside allowed roots or not found: ${imageUrl}`);
          return null;
        }
        inputBuffer = fs.readFileSync(/*turbopackIgnore: true*/ resolvedSafeFile);
      }
    }

    if (!inputBuffer) {
      return null;
    }

    if (inputBuffer.length > MAX_INTAKE_BYTES) {
      const safeSourceLabel = typeof imageUrl === 'string' ? imageUrl.slice(0, 200) : '<Buffer>';
      log.warn(`[optimizeImageForPptx] Buffer size (${inputBuffer.length} bytes) exceeds 10MB limit: ${safeSourceLabel}`);
      return null;
    }

    const metadata = await sharp(inputBuffer).metadata();
    const isQuarterTurnRotated = typeof metadata.orientation === 'number' && metadata.orientation >= 5 && metadata.orientation <= 8;
    const rawW = metadata.width || 1280;
    const rawH = metadata.height || 960;
    const originalWidth = isQuarterTurnRotated ? rawH : rawW;
    const originalHeight = isQuarterTurnRotated ? rawW : rawH;

    let isTransparentGraphic = false;
    let alphaMean: number | undefined;
    let entropy: number | undefined;
    let rgbSpread: number | undefined;
    try {
      const stats = await sharp(inputBuffer).stats();
      entropy = stats.entropy;
      if (stats.channels.length >= 3) {
        const means = [stats.channels[0].mean, stats.channels[1].mean, stats.channels[2].mean];
        rgbSpread = Math.round((Math.max(...means) - Math.min(...means)) * 100) / 100;
      }
      if (metadata.hasAlpha) {
        const alphaChannel = stats.channels.length >= 4 ? stats.channels[3] : undefined;
        alphaMean = alphaChannel ? Math.round(alphaChannel.mean * 100) / 100 : undefined;
        if (!stats.isOpaque && alphaMean !== undefined && alphaMean < 245) {
          isTransparentGraphic = true;
        }
      }
    } catch {
      // Fallback to JPEG path if stats extraction fails
    }

    const needsMinUpscale =
      minWidth > 0 &&
      originalWidth >= 180 &&
      originalHeight >= 180 &&
      originalWidth < minWidth;
    const targetWidth = needsMinUpscale
      ? Math.min(minWidth, maxWidth)
      : Math.min(originalWidth, maxWidth);

    let pipeline = sharp(inputBuffer).rotate() // EXIF Orientation 자동 보정 (출력 시 EXIF 제거되므로 필수)
      .resize({
        width: targetWidth,
        ...(needsMinUpscale ? { kernel: sharp.kernel.lanczos3 } : { withoutEnlargement: true }),
      });
    if (needsMinUpscale) {
      pipeline = pipeline.sharpen({ sigma: 0.6 });
    }

    const encodedOutput = await pipeline
      .flatten({ background: '#ffffff' })
      .jpeg({
        quality,
        progressive: true,
        mozjpeg: true,
      })
      .toBuffer({ resolveWithObject: true });

    // Support both `{ data, info }` (real sharp with resolveWithObject) and plain `Buffer` (unit test mocks)
    const isResolvedObj =
      encodedOutput !== null &&
      typeof encodedOutput === 'object' &&
      !Buffer.isBuffer(encodedOutput) &&
      'data' in encodedOutput;
    const resizedBuffer: Buffer = isResolvedObj
      ? (encodedOutput as { data: Buffer; info?: { width?: number; height?: number } }).data
      : (encodedOutput as unknown as Buffer);
    const resizedMeta = isResolvedObj
      ? (encodedOutput as { data: Buffer; info?: { width?: number; height?: number } }).info
      : undefined;

    const finalW = resizedMeta?.width || originalWidth;
    const finalH = resizedMeta?.height || originalHeight;
    const mimeType = 'image/jpeg';

    let cachedB64: string | undefined;
    const resultObj = {
      sourceUrl: typeof imageUrl === 'string' ? imageUrl : undefined,
      buffer: resizedBuffer,
      width: finalW,
      height: finalH,
      sizeBytes: resizedBuffer.length,
      // D31 M-1: DPI 메타데이터 (EXIF 회전 반영된 실제 표시 기준)
      originalWidth,
      originalHeight,
      aspectRatio: finalH > 0 ? finalW / finalH : originalWidth / originalHeight,
      ...(isTransparentGraphic ? { isTransparentGraphic, alphaMean } : {}),
      ...(entropy !== undefined ? { entropy } : {}),
      ...(rgbSpread !== undefined ? { rgbSpread } : {}),
    } as OptimizedImage;

    Object.defineProperty(resultObj, 'base64', {
      enumerable: true,
      configurable: true,
      get(): string {
        if (!cachedB64) {
          cachedB64 = `${mimeType};base64,${resizedBuffer.toString('base64')}`;
        }
        return cachedB64;
      },
    });

    return resultObj;
  } catch (err) {
    log.warn('[optimizeImageForPptx] Failed:', imageUrl, err);
    return null;
  }
}

/**
 * 여러 이미지를 병렬로 최적화 (최대 8장 — Pro 갤러리 슬라이드 대응)
 * 서버리스 OOM 방지를 위해 동시 Sharp 디코딩 수를 최대 4개로 스로틀링합니다.
 */
export async function optimizeImagesForPptx(
  urls: string[],
  maxCount = 8,
  maxWidth = 1800, // D29 M-11: 실효 dpi 180 기반 (10" × 180dpi)
  quality = 75,
  minWidth = 0
): Promise<OptimizedImage[]> {
  const targets = urls.slice(0, maxCount);
  const CONCURRENCY_LIMIT = 4;
  const results: PromiseSettledResult<OptimizedImage | null>[] = [];

  for (let i = 0; i < targets.length; i += CONCURRENCY_LIMIT) {
    const chunk = targets.slice(i, i + CONCURRENCY_LIMIT);
    const chunkResults = await Promise.allSettled(
      chunk.map(url => optimizeImageForPptx(url, maxWidth, quality, minWidth))
    );
    results.push(...chunkResults);
  }

  return results
    .filter((r): r is PromiseFulfilledResult<OptimizedImage | null> => r.status === 'fulfilled')
    .map(r => r.value)
    .filter((img): img is OptimizedImage => img !== null);
}

/**
 * POI 스폿 마커 정보 (지도 오버레이용)
 */
export interface MapPoiSpot {
  name: string;
  lat: number;
  lng: number;
  category: 'subway' | 'landmark' | 'hospital' | 'university' | 'shopping' | 'public';
  distanceM?: number;
}

/** 카테고리별 마커 색상 */
function poiMarkerColor(category: MapPoiSpot['category']): string {
  switch (category) {
    case 'subway': return '#3B82F6';     // blue
    case 'hospital': return '#EF4444';   // red
    case 'university': return '#22C55E'; // green
    case 'shopping': return '#A855F7';   // purple
    case 'public': return '#F59E0B';     // amber
    default: return '#6B7280';           // gray
  }
}

/** 카테고리별 이모지/라벨 */
function poiMarkerEmoji(category: MapPoiSpot['category']): string {
  switch (category) {
    case 'subway': return '🚇';
    case 'hospital': return '🏥';
    case 'university': return '🏫';
    case 'shopping': return '🛒';
    default: return '📍';
  }
}

/**
 * 위경도를 이미지 픽셀 좌표로 변환 (Kakao Static Map level 기반)
 * Kakao Level 4 ≈ 2.0 m/px, Level 6 ≈ 8.0 m/px
 */
function latlngToPixel(
  lat: number, lng: number,
  centerLat: number, centerLng: number,
  metersPerPx: number, imgW: number, imgH: number
): { px: number; py: number } {
  if (
    !Number.isFinite(lat) || !Number.isFinite(lng) ||
    !Number.isFinite(centerLat) || !Number.isFinite(centerLng) ||
    !Number.isFinite(metersPerPx) || metersPerPx <= 0
  ) {
    return { px: NaN, py: NaN };
  }
  const dxMeters = (lng - centerLng) * 111320 * Math.cos(centerLat * Math.PI / 180);
  const dyMeters = (lat - centerLat) * 111320;
  const px = Math.round(imgW / 2 + dxMeters / metersPerPx);
  const py = Math.round(imgH / 2 - dyMeters / metersPerPx);
  return { px, py };
}

/** 선택 POI 간 최소 이격 (m) — 줌과 무관한 고정값 (줌 ≥1.0 에서 마커 지름 36px 이상 확보). 선별 결과가 줌에 의존하지 않도록 한다 */
const POI_MIN_SEPARATION_M = 40;

/** 뷰 밖 POI 표기 변환: 가장자리 마커 + 방위/거리 범례 (방위는 실제 좌표로 계산한 8방위) */
function asOffViewPoi(poi: SelectedPoi, center: { lat: number; lng: number }): SelectedPoi {
  const bearing = poi.bearingDeg ?? bearingDeg(center.lat, center.lng, poi.lat, poi.lng);
  const direction = poi.direction ?? directionKo(bearing);
  return {
    ...poi,
    bearingDeg: Math.round(bearing * 10) / 10,
    direction,
    offView: true,
    label: formatOffViewLabel(poi.displayName, direction, poi.distanceM),
  };
}

/**
 * POI 정밀 선별(location-poi-selector) 후 지도 픽셀 좌표에 배치.
 * 선별은 줌/뷰와 무관하게 결정된다 (본건 핀 영역과 겹치는 후보만 제외). 뷰 밖 후보는 버리지 않고
 * 프레임 가장자리에 방향 마커(번호 + 화살표)로 배치하며, 범례(네이티브 텍스트)에는 "이름 방위 거리"가 표기된다.
 * 마커 번호 = 범례 번호 (뷰 안/밖 동일).
 */
function selectAndPlacePois(
  pool: PoiCandidate[],
  toPx: (lat: number, lng: number) => { px: number; py: number },
  view: ViewRect,
  target: { cx: number; cy: number },
  metersPerPx: number,
  center: { lat: number; lng: number },
  options?: LocationMapOptions,
): PlacedPoi[] {
  const safeInset = POI_MARKER_R + 24;
  const margin = safeInset;
  const inViewPx = (px: number, py: number): boolean =>
    px >= view.x0 + margin && px <= view.x1 - margin && py >= view.y0 + margin && py <= view.y1 - margin;
  const isPlaceable = (c: PoiCandidate): boolean => {
    const { px, py } = toPx(Number(c.lat), Number(c.lng));
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    // 본건 핀(끝=좌표, 높이 72px) 영역과 겹치는 후보 제외
    if (Math.abs(px - target.cx) < 34 && py > target.cy - TARGET_PIN.tipY - POI_MARKER_R && py < target.cy + POI_MARKER_R + 4) return false;
    return true;
  };
  const selected = selectLocationPois(pool, {
    posture: options?.posture,
    assetType: options?.assetType,
    center,
    isPlaceable,
    minSeparationM: Math.max(POI_MIN_SEPARATION_M, (POI_MARKER_R * 2 + 4) * metersPerPx),
    mentionTexts: options?.mentionTexts,
    guaranteeMajorInstitutions: true,
  });
  const raw = selected.map(poi => ({ poi, ...toPx(poi.lat, poi.lng) }));
  const inside = raw.filter(r => inViewPx(r.px, r.py));
  const outside = raw.filter(r => !inViewPx(r.px, r.py));
  const reservedCorners = [
    { px: view.x1 - 31, py: view.y0 + 36 },
    { px: view.x1 - 66, py: view.y1 - 29 },
  ];
  const edgePos = placeEdgeMarkers(
    outside.map(r => ({ index: r.poi.index, angle: Math.atan2(r.py - target.cy, r.px - target.cx) })),
    view,
    target,
    [...inside.map(r => ({ px: r.px, py: r.py })), { px: target.cx, py: target.cy - Math.round(TARGET_PIN.tipY / 2) }, ...reservedCorners],
    safeInset,
  );
  return raw.map((r): PlacedPoi => {
    if (inViewPx(r.px, r.py)) return { poi: r.poi, px: r.px, py: r.py };
    const p = edgePos.get(r.poi.index) ?? { px: r.px, py: r.py };
    return {
      poi: asOffViewPoi(r.poi, center),
      px: p.px,
      py: p.py,
      edgeAngle: Math.atan2(r.py - target.cy, r.px - target.cx),
    };
  });
}

/** 후보 풀에서 최근접 지하철역의 본건 기준 동/북 변위 (m) — 확대 배율 결정용 */
function nearestStationOffset(pool: PoiCandidate[], lat: number, lng: number): { dxM: number; dyM: number } | null {
  let best: PoiCandidate | null = null;
  for (const c of pool) {
    if (!c || classifyPoi(c) !== 'station') continue;
    const d = Number(c.distanceM);
    if (!Number.isFinite(d) || d > 1500) continue;
    if (!best || d < Number(best.distanceM)) best = c;
  }
  if (!best) return null;
  return {
    dxM: (Number(best.lng) - lng) * 111320 * Math.cos(lat * Math.PI / 180),
    dyM: (Number(best.lat) - lat) * 111320,
  };
}

/**
 * 뷰 정책용: 선별된 랜드마크(역 제외) 중 본건 1km 이내 앵커의 동/북 변위 (m).
 * 줌을 1.0 하한까지 낮춰서라도 뷰 안에 들어오는 경우에만 chooseLocationZoom 이 줌을 낮춘다.
 */
function anchorLandmarkOffsets(
  pool: PoiCandidate[],
  lat: number,
  lng: number,
  options?: LocationMapOptions,
): Array<{ dxM: number; dyM: number }> {
  const sel = selectLocationPois(pool, {
    posture: options?.posture,
    assetType: options?.assetType,
    center: { lat, lng },
    minSeparationM: POI_MIN_SEPARATION_M,
    mentionTexts: options?.mentionTexts,
    guaranteeMajorInstitutions: true,
  });
  return sel
    .filter(p => p.kind !== 'station' && p.distanceM <= ANCHOR_LANDMARK_MAX_M)
    .map(p => ({
      dxM: (p.lng - lng) * 111320 * Math.cos(lat * Math.PI / 180),
      dyM: (p.lat - lat) * 111320,
    }));
}

/** 선택된 역까지 점선 (본건 → 역) */
function buildStationLineSvg(placed: PlacedPoi[], canvasW: number, canvasH: number, cx: number, cy: number): Buffer | null {
  const lines = placed
    .filter(p => p.poi.kind === 'station')
    .slice(0, 1)
    .map(p => {
      const tx = p.px.toFixed(1);
      const ty = p.py.toFixed(1);
      return (
        `<line x1="${cx}" y1="${cy}" x2="${tx}" y2="${ty}" stroke="#FFFFFF" stroke-width="5" stroke-opacity="0.85" stroke-dasharray="8,6" stroke-linecap="round"/>` +
        `<line x1="${cx}" y1="${cy}" x2="${tx}" y2="${ty}" stroke="#F59E0B" stroke-width="2.6" stroke-dasharray="8,6" stroke-linecap="round"/>`
      );
    })
    .join('');
  if (!lines) return null;
  return Buffer.from(`<svg width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}" xmlns="http://www.w3.org/2000/svg">${lines}</svg>`);
}

/** 입지 지도 오버레이 메타 — 출력 이미지 정규화 좌표(0..1). a06-diagram 네이티브 '본건' 라벨/범례 배치용 */
export interface LocationMapOverlayMeta {
  /** 본건 좌표(핀 끝) */
  target: { x: number; y: number };
  /** 본건 핀 머리 상단 y — 네이티브 '본건' 라벨을 핀 위에 배치 */
  targetTopY: number;
  /** 번호 마커 (index = 범례 번호) */
  pois: Array<{ index: number; x: number; y: number; poi: SelectedPoi }>;
  /** 도보 반경 원 (그려진 경우) */
  walkCircle: { minutes: number; radiusM: number } | null;
  /** 출력 이미지 1px 당 지상 m */
  metersPerPx: number;
}

export interface LocationMapOptions {
  /** 투자 포스처 (income/trading/owner_occupied/development/operating) */
  posture?: string | null;
  /** 자산유형 (오피스빌딩/근생/호텔 등) */
  assetType?: string | null;
  /** 정밀 선별용 실조회 후보 풀 (kakao candidateSpots). 없으면 poiSpots 사용 */
  candidates?: PoiCandidate[] | null;
  /** 중개인 실입력 원문(메모/입지 설명/소재지) — 원문에 언급된 대형 기관을 지도에서 누락하지 않기 위한 선별 힌트 (렌더 경로 전용) */
  mentionTexts?: string[] | null;
  /** 확대 배율 — Kakao Static Map 기본(요청 1px≈1m) 대비, 기본 1.5 */
  zoom?: number;
}
/**
 * 건물 위치 기반 정적 지도 생성
 * 1차: coordinates가 있는 경우 카카오 Static Map API + POI 오버레이 (level 4)
 * 2차: 좌표가 없는 경우 dark SVG 플레이스홀더 (폰트 미의존)
 * @param poiSpots - 지도에 표시할 주요 스폿 (역, 상권 등) 최대 5개
 */
export async function generateStaticMapPlaceholder(
  addressOrArea: string,
  w = 800,
  h = 500,
  coordinates?: { lat: number; lng: number } | null,
  poiSpots?: MapPoiSpot[] | null,
  options?: LocationMapOptions,
): Promise<OptimizedImage & { overlayMeta?: LocationMapOverlayMeta }> {
  const safeW = (typeof w === 'number' && Number.isFinite(w) && w > 0) ? Math.round(w) : 800;
  const safeH = (typeof h === 'number' && Number.isFinite(h) && h > 0) ? Math.round(h) : 500;
  // 정밀 선별 후보: candidateSpots(카테고리명 포함) 우선, 없으면 기존 keySpots
  const candidatePool: PoiCandidate[] = ((options?.candidates && options.candidates.length > 0)
    ? options.candidates
    : (poiSpots || [])) as PoiCandidate[];
  
  // ── 0차: 카카오 Static Map API (최우선) ──
  const coordLat = coordinates ? Number(coordinates.lat) : NaN;
  const coordLng = coordinates ? Number(coordinates.lng) : NaN;
  const hasValidCoords = !isNaN(coordLat) && !isNaN(coordLng) && coordLat !== 0 && coordLng !== 0;

  if (hasValidCoords) {
    try {
      const apiKey = process.env.KAKAO_REST_API_KEY;
      if (apiKey) {
        // 실측(2026-10-05): Kakao Static Map REST는 level 파라미터와 무관하게 "요청 size 1px ≈ 지상 1m"로 렌더링하고
        // 응답은 2배 해상도 이미지다. 따라서 확대는 요청 size(=뷰 범위 m)를 줄여 출력 크기로 리샘플링하여 구현한다.
        // (기존 level→m/px 매핑(level4=2m/px)은 실제와 2배 어긋나 POI 마커가 본건 쪽으로 당겨져 그려졌음)
        const kakaoW = Math.min(safeW, 1800);
        const kakaoH = Math.min(safeH, 960);
        const zoom = chooseLocationZoom(
          options?.zoom ?? 1.5, kakaoW, kakaoH,
          nearestStationOffset(candidatePool, coordLat, coordLng),
          92,
          anchorLandmarkOffsets(candidatePool, coordLat, coordLng, options),
        );
        const metersPerPx = 1 / zoom;
        const reqW = Math.max(100, Math.round(kakaoW * metersPerPx));
        const reqH = Math.max(100, Math.round(kakaoH * metersPerPx));
        const kakaoUrl = `https://dapi.kakao.com/v2/maps/staticmap?center=${coordLng},${coordLat}&size=${reqW}x${reqH}&level=3`;
        const response = await fetch(kakaoUrl, {
          headers: {
            Authorization: `KakaoAK ${apiKey}`,
          },
          signal: AbortSignal.timeout(6000),
        });
        if (response.ok) {
          const arrayBuffer = await response.arrayBuffer();
          // Kakao 베이스 타일에 구워진 지하철 출구 번호(노란 원 1~8 + 연결선)는 우리 번호 마커/범례와 혼동되므로 제거 (실패 시 원본)
          const { buffer: inputBuffer } = await scrubKakaoExitMarkers(Buffer.from(arrayBuffer));
          
          // 카카오 지도 위에 도보권 원 + 번호 POI 마커 + 건물 골드 핀 오버레이 (Sharp composite, 전부 left/top=정수)
          let resized = sharp(inputBuffer).resize({ width: kakaoW, height: kakaoH, fit: 'fill' });
          const cx = Math.round(kakaoW / 2);
          const cy = Math.round(kakaoH / 2);

          const overlays: Array<{ input: Buffer; left: number; top: number }> = [];

          // 1. 도보 반경 원 (400m가 프레임을 넘으면 240m) — 라벨은 반경 m, 범례 도보 분은 ×1.3 SSOT
          const walk = chooseWalkCircle(metersPerPx, kakaoH);
          if (walk) {
            overlays.push({ input: buildWalkCircleSvg(kakaoW, kakaoH, cx, cy, walk.radiusPx, walk.radiusM, C.brass), left: 0, top: 0 });
          }

          // 2. POI 정밀 선별 (포스처/자산유형 맞춤 3~5건) → 번호 마커
          const toPx = (lat: number, lng: number) => latlngToPixel(lat, lng, coordLat, coordLng, metersPerPx, kakaoW, kakaoH);
          const placed = selectAndPlacePois(candidatePool, toPx, { x0: 0, y0: 0, x1: kakaoW, y1: kakaoH }, { cx, cy }, metersPerPx, { lat: coordLat, lng: coordLng }, options);
          const lineSvg = buildStationLineSvg(placed, kakaoW, kakaoH, cx, cy);
          if (lineSvg) overlays.push({ input: lineSvg, left: 0, top: 0 });
          const markerLayer = buildNumberedPoiLayer(placed, kakaoW, kakaoH);
          if (markerLayer) overlays.push({ input: markerLayer, left: 0, top: 0 });

          // 3. 본건 위치 골드 핀 (텍스트 없음 — '본건' 라벨은 PPTX 네이티브, Rule 66)
          overlays.push({
            input: buildTargetPinSvg('goldhalo', C.brass, C.ink),
            left: Math.max(0, Math.floor(cx - TARGET_PIN.tipX)),
            top: Math.max(0, Math.floor(cy - TARGET_PIN.tipY)),
          });

          // 4. 방위표(우상단) + 축척바(우하단) (폰트 비의존 벡터 SVG)
          overlays.push({ input: buildNorthArrowSvg(kakaoW, kakaoH), left: 0, top: 0 });
          const scaleSvg = buildScaleBarSvg(kakaoW, kakaoH, metersPerPx);
          if (scaleSvg) overlays.push({ input: scaleSvg, left: 0, top: 0 });

          resized = sharp(await resized.png().toBuffer()).composite(overlays);
          
          const resizedBuffer = await resized.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
          return {
            buffer: resizedBuffer,
            base64: `image/jpeg;base64,${resizedBuffer.toString('base64')}`,
            width: safeW,
            height: safeH,
            sizeBytes: resizedBuffer.length,
            originalWidth: safeW,
            originalHeight: safeH,
            aspectRatio: safeW / safeH,
            overlayMeta: {
              target: { x: cx / kakaoW, y: cy / kakaoH },
              targetTopY: Math.max(0, (cy - TARGET_PIN.tipY + TARGET_PIN.topY) / kakaoH),
              pois: placed.map(p => ({ index: p.poi.index, x: p.px / kakaoW, y: p.py / kakaoH, poi: p.poi })),
              walkCircle: walk ? { minutes: walk.minutes, radiusM: walk.radiusM } : null,
              metersPerPx,
            },
          };
        }
      }
    } catch (err) {
      log.warn('[generateStaticMapPlaceholder] Kakao map failed, falling back to OSM:', err);
    }
  }
  // ── 1차: OpenStreetMap 정적 타일 3x3 합성 ──
  if (hasValidCoords) {
    try {
      // 줌 16 (약 700m 범위): 입지 지도 한 단계 확대 (기존 15) — 역세권 맥락 + 번호 POI 가독성
      const zoom = 16;
      const lat = coordLat;
      const lng = coordLng;
      const tileX = Math.floor(((lng + 180) / 360) * Math.pow(2, zoom));
      const tileY = Math.floor(
        ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * Math.pow(2, zoom)
      );

      const tileSize = 256;
      const tileBuffers: Array<{ buf: Buffer; dx: number; dy: number }> = [];

      const fetchPromises: Promise<void>[] = [];
      for (const dy of [-1, 0, 1]) {
        for (const dx of [-1, 0, 1]) {
          const url = `https://tile.openstreetmap.org/${zoom}/${tileX + dx}/${tileY + dy}.png`;
          fetchPromises.push(
            fetch(url, {
              signal: AbortSignal.timeout(4000),
              headers: { 'User-Agent': 'CREDEAL-IM/1.0' }
            })
              .then(async (res) => {
                if (res.ok) {
                  const arr = await res.arrayBuffer();
                  tileBuffers.push({ buf: Buffer.from(arr), dx, dy });
                }
              })
              .catch(() => {})
          );
        }
      }

      await Promise.all(fetchPromises);

      if (tileBuffers.length >= 4) {
        const compositeWidth = tileSize * 3;
        const compositeHeight = tileSize * 3;

        const tileOverlays = tileBuffers.map(({ buf, dx, dy }) => ({
          input: buf,
          left: (dx + 1) * tileSize,
          top: (dy + 1) * tileSize,
        }));

        const combinedBuffer = await sharp({
          create: {
            width: compositeWidth,
            height: compositeHeight,
            channels: 4,
            background: { r: 30, g: 41, b: 59, alpha: 1 },
          },
        })
          .composite(tileOverlays)
          .png()
          .toBuffer();

        // 건물 골드 핀 마커 SVG (80×85 고대비 백색 후광, 텍스트 없음 — '본건' 라벨은 PPTX 네이티브)
        const pinSvg = buildTargetPinSvg('osmhalo', C.brass, C.ink);

        const targetW = Math.max(safeW, 1120);
        const targetH = Math.max(safeH, 900);
        
        // OSM 폴백: 종횡비 보정 후 리사이즈
        const targetAspect = (Number.isFinite(targetW) && Number.isFinite(targetH) && targetH > 0)
          ? targetW / targetH
          : 1.244;
        const compositeSize = 768; // 3 tiles × 256px
        let cropW: number, cropH: number;
        if (Number.isFinite(targetAspect) && targetAspect >= 1) {
          cropW = compositeSize;
          cropH = Math.round(compositeSize / targetAspect);
        } else if (Number.isFinite(targetAspect) && targetAspect > 0) {
          cropH = compositeSize;
          cropW = Math.round(compositeSize * targetAspect);
        } else {
          cropW = compositeSize;
          cropH = compositeSize;
        }
        cropW = Math.max(1, Math.min(compositeSize, Math.round(cropW)));
        cropH = Math.max(1, Math.min(compositeSize, Math.round(cropH)));
        const cropL = Math.max(0, Math.min(compositeSize - cropW, Math.round((compositeSize - cropW) / 2)));
        const cropT = Math.max(0, Math.min(compositeSize - cropH, Math.round((compositeSize - cropH) / 2)));

        // POI 마커 오버레이 (zoom 16의 실제 픽셀당 미터 해상도 계산) — 타일 그리드의 본건 실제 픽셀 위치 기준
        const osmMeterPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom + 8);
        const n = Math.pow(2, zoom);
        const latRadOsm = (lat * Math.PI) / 180;
        const targetPx = Math.round((((lng + 180) / 360) * n - tileX + 1) * tileSize);
        const targetPy = Math.round((((1 - Math.log(Math.tan(latRadOsm) + 1 / Math.cos(latRadOsm)) / Math.PI) / 2) * n - tileY + 1) * tileSize);
        const toPxOsm = (pLat: number, pLng: number) => {
          const r = latlngToPixel(pLat, pLng, lat, lng, osmMeterPerPx, compositeWidth, compositeHeight);
          return { px: Math.round(r.px - compositeWidth / 2 + targetPx), py: Math.round(r.py - compositeHeight / 2 + targetPy) };
        };
        const placedOsm = selectAndPlacePois(
          candidatePool, toPxOsm,
          { x0: cropL, y0: cropT, x1: cropL + cropW, y1: cropT + cropH },
          { cx: targetPx, cy: targetPy },
          osmMeterPerPx,
          { lat: coordLat, lng: coordLng },
          options,
        );
        const walkOsm = chooseWalkCircle(osmMeterPerPx, cropH);
        const walkLayerOsm = walkOsm
          ? buildWalkCircleSvg(compositeWidth, compositeHeight, targetPx, targetPy, walkOsm.radiusPx, walkOsm.minutes, C.brass)
          : null;
        const lineOsm = buildStationLineSvg(placedOsm, compositeWidth, compositeHeight, targetPx, targetPy);
        const markerLayerOsm = buildNumberedPoiLayer(placedOsm, compositeWidth, compositeHeight);

        // Stage 1: Composite overlays on full-size canvas
        const compositedBuffer = await sharp(combinedBuffer)
          .composite([
            ...(walkLayerOsm ? [{ input: walkLayerOsm, left: 0, top: 0 }] : []),
            ...(lineOsm ? [{ input: lineOsm, left: 0, top: 0 }] : []),
            ...(markerLayerOsm ? [{ input: markerLayerOsm, left: 0, top: 0 }] : []),
            {
              input: pinSvg,
              left: Math.max(0, Math.floor(targetPx - TARGET_PIN.tipX)),
              top: Math.max(0, Math.floor(targetPy - TARGET_PIN.tipY)),
            },
          ])
          .png()
          .toBuffer();

        const effectiveOsmMPerPx = osmMeterPerPx * (cropW / targetW);
        const osmOverlayMeta: LocationMapOverlayMeta = {
          target: { x: (targetPx - cropL) / cropW, y: (targetPy - cropT) / cropH },
          targetTopY: Math.max(0, (targetPy - TARGET_PIN.tipY + TARGET_PIN.topY - cropT) / cropH),
          pois: placedOsm.map(p => ({ index: p.poi.index, x: (p.px - cropL) / cropW, y: (p.py - cropT) / cropH, poi: p.poi })),
          walkCircle: walkOsm ? { minutes: walkOsm.minutes, radiusM: walkOsm.radiusM } : null,
          metersPerPx: effectiveOsmMPerPx,
        };
        const scaleSvgOsm = buildScaleBarSvg(targetW, targetH, effectiveOsmMPerPx);
        // Stage 2: Crop, resize, and overlay crisp vector compass + scale bar at final resolution
        const finalMapBuffer = await sharp(compositedBuffer)
          .extract({ left: cropL, top: cropT, width: cropW, height: cropH })
          .resize({ width: targetW, height: targetH })
          .composite([
            { input: buildNorthArrowSvg(targetW, targetH), left: 0, top: 0 },
            ...(scaleSvgOsm ? [{ input: scaleSvgOsm, left: 0, top: 0 }] : []),
          ])
          .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
          .toBuffer();


        return {
          buffer: finalMapBuffer,
          base64: `image/jpeg;base64,${finalMapBuffer.toString('base64')}`,
          width: targetW,
          height: targetH,
          sizeBytes: finalMapBuffer.length,
          originalWidth: targetW,
          originalHeight: targetH,
          aspectRatio: targetW / targetH,
          overlayMeta: osmOverlayMeta,
        };
      }
    } catch (err) {
      log.warn('[generateStaticMapPlaceholder] OSM tile compositing failed, falling back to SVG:', err);
    }
  }

  // ── 2차: SVG 플레이스홀더 (한글 텍스트 없이 핀 및 그래픽 라인만 표시) ──
  const svg = `
  <svg width="${safeW}" height="${safeH}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="mapBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#10161F"/>
      </linearGradient>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#27333F" stroke-width="1" opacity="0.4"/>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#mapBg)"/>
    <rect width="100%" height="100%" fill="url(#grid)"/>
    
    <path d="M 0 180 Q 300 220 ${safeW} 120" stroke="#2E3A4A" stroke-width="16" fill="none" opacity="0.6"/>
    <path d="M 250 0 Q 320 250 400 ${safeH}" stroke="#2E3A4A" stroke-width="12" fill="none" opacity="0.6"/>
    <path d="M 0 180 Q 300 220 ${safeW} 120" stroke="#B98A2E" stroke-width="3" fill="none" stroke-dasharray="8 6" opacity="0.7"/>
    
    <circle cx="${safeW / 2}" cy="${safeH / 2}" r="32" fill="#B98A2E" opacity="0.25"/>
    <circle cx="${safeW / 2}" cy="${safeH / 2}" r="16" fill="#B98A2E"/>
    <circle cx="${safeW / 2}" cy="${safeH / 2}" r="6" fill="#10161F"/>
  </svg>`;

  const buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
  return {
    buffer,
    base64: `image/jpeg;base64,${buffer.toString('base64')}`,
    width: safeW,
    height: safeH,
    sizeBytes: buffer.length,
    originalWidth: safeW,
    originalHeight: safeH,
    aspectRatio: safeW / safeH,
  };
}

/**
 * 이미 생성된 카카오 지도 URL에서 이미지를 가져와 PPTX용으로 최적화
 */
export async function fetchKakaoMapImage(
  mapUrl: string,
  w = 560,
  h = 450,
): Promise<OptimizedImage | null> {
  const safeW = (typeof w === 'number' && Number.isFinite(w) && w > 0) ? Math.round(w) : 560;
  const safeH = (typeof h === 'number' && Number.isFinite(h) && h > 0) ? Math.round(h) : 450;
  try {
    const referer = getVWorldReferer();
    const rawBuffer = await fetchSafeImageBuffer(mapUrl, { Referer: referer });
    if (!rawBuffer || rawBuffer.byteLength === 0) {
      log.warn(`[kakao-map] SSRF-safe fetch blocked or empty: ${mapUrl}`);
      return null;
    }
    const buffer = await sharp(rawBuffer)
      .resize({ width: safeW, height: safeH, fit: 'cover' })
      .jpeg({ quality: 85 })
      .toBuffer();
    return {
      buffer,
      base64: `image/jpeg;base64,${buffer.toString('base64')}`,
      width: safeW,
      height: safeH,
      sizeBytes: buffer.length,
      originalWidth: safeW,
      originalHeight: safeH,
      aspectRatio: safeW / safeH,
    };
  } catch (err) {
    log.warn('[fetchKakaoMapImage] Failed:', mapUrl, err);
    return null;
  }
}
