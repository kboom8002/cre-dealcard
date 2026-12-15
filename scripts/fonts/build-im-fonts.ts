/**
 * @file scripts/fonts/build-im-fonts.ts
 * @description Builds static SIL OFL font subsets (`.woff2` for Vector PDF/HTML + `.fntdata` EOT v0x00020002 for PPTX OOXML embedding)
 * under `public/fonts/im/`.
 *
 * Usage:
 *   npx tsx scripts/fonts/build-im-fonts.ts
 */

import * as crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import AdmZip from 'adm-zip';
import subsetFont from 'subset-font';

interface FontJobSpec {
  id: string;
  familyName: string;
  styleName: 'Regular' | 'Bold';
  weight: 400 | 700;
  charset: number; // 129 = HANGEUL_CHARSET, 0 = ANSI_CHARSET
  pitchFamily: number; // 34 = FF_SWISS|VARIABLE, 18 = FF_ROMAN|VARIABLE
  subsetKind: 'korean' | 'latin';
  outStem: string;
  sourceKind: 'pretendard-zip' | 'gowun-raw' | 'inter-zip';
  sourceKey: string;
}

const FONT_JOBS: readonly FontJobSpec[] = [
  {
    id: 'pretendard-regular',
    familyName: 'Pretendard',
    styleName: 'Regular',
    weight: 400,
    charset: 129,
    pitchFamily: 34,
    subsetKind: 'korean',
    outStem: 'Pretendard-Regular',
    sourceKind: 'pretendard-zip',
    sourceKey: 'Pretendard-Regular.ttf',
  },
  {
    id: 'pretendard-bold',
    familyName: 'Pretendard',
    styleName: 'Bold',
    weight: 700,
    charset: 129,
    pitchFamily: 34,
    subsetKind: 'korean',
    outStem: 'Pretendard-Bold',
    sourceKind: 'pretendard-zip',
    sourceKey: 'Pretendard-Bold.ttf',
  },
  {
    id: 'gowun-batang-regular',
    familyName: 'Gowun Batang',
    styleName: 'Regular',
    weight: 400,
    charset: 129,
    pitchFamily: 18,
    subsetKind: 'korean',
    outStem: 'GowunBatang-Regular',
    sourceKind: 'gowun-raw',
    sourceKey: 'GowunBatang-Regular.ttf',
  },
  {
    id: 'gowun-batang-bold',
    familyName: 'Gowun Batang',
    styleName: 'Bold',
    weight: 700,
    charset: 129,
    pitchFamily: 18,
    subsetKind: 'korean',
    outStem: 'GowunBatang-Bold',
    sourceKind: 'gowun-raw',
    sourceKey: 'GowunBatang-Bold.ttf',
  },
  {
    id: 'inter-regular',
    familyName: 'Inter',
    styleName: 'Regular',
    weight: 400,
    charset: 0,
    pitchFamily: 34,
    subsetKind: 'latin',
    outStem: 'Inter-Regular',
    sourceKind: 'inter-zip',
    sourceKey: 'Inter-Regular.ttf',
  },
  {
    id: 'inter-bold',
    familyName: 'Inter',
    styleName: 'Bold',
    weight: 700,
    charset: 0,
    pitchFamily: 34,
    subsetKind: 'latin',
    outStem: 'Inter-Bold',
    sourceKind: 'inter-zip',
    sourceKey: 'Inter-Bold.ttf',
  },
];

const DOWNLOAD_URLS = {
  pretendardZip:
    'https://github.com/orioncactus/pretendard/releases/download/v1.3.9/Pretendard-1.3.9.zip',
  gowunRegular:
    'https://raw.githubusercontent.com/google/fonts/main/ofl/gowunbatang/GowunBatang-Regular.ttf',
  gowunBold:
    'https://raw.githubusercontent.com/google/fonts/main/ofl/gowunbatang/GowunBatang-Bold.ttf',
  interZip: 'https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip',
} as const;

async function downloadIfMissing(url: string, destPath: string): Promise<Buffer> {
  if (fs.existsSync(destPath)) {
    return fs.readFileSync(destPath);
  }
  console.log(`[fonts] Downloading ${url} ...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
  return buf;
}

function collectProjectCharacters(rootDir: string): string {
  const dirs = [
    path.join(rootDir, 'src', 'domain', 'building', 'mobile-im'),
    path.join(rootDir, 'src', 'lib', 'qa'),
  ];
  const chars = new Set<string>();
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === '__tests__' || ent.name === 'node_modules') continue;
        walk(full);
      } else if (ent.isFile() && /\.(ts|tsx)$/.test(ent.name)) {
        const content = fs.readFileSync(full, 'utf8');
        for (const ch of content) {
          const cp = ch.codePointAt(0)!;
          if (
            (cp >= 0xac00 && cp <= 0xd7af) ||
            (cp >= 0x3130 && cp <= 0x318f) ||
            (cp >= 0x2000 && cp <= 0x27ff) ||
            (cp >= 0x3000 && cp <= 0x33ff)
          ) {
            chars.add(ch);
          }
        }
      }
    }
  };
  for (const d of dirs) walk(d);
  return Array.from(chars).join('');
}

function buildSubsetText(kind: 'korean' | 'latin', rootDir: string): string {
  const set = new Set<string>();

  // Printable ASCII + Latin-1 Supplement
  for (let cp = 0x0020; cp <= 0x007e; cp++) set.add(String.fromCodePoint(cp));
  for (let cp = 0x00a0; cp <= 0x00ff; cp++) set.add(String.fromCodePoint(cp));

  const creSymbols =
    '㎡㎢坪₩￦%‰±×÷·•◦▪■□▲▼◆◇◈★☆✓✔●○◎①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳「」『』《》〈〉—–―…→←↑↓↔≥≤≈※㈜·・';
  for (const ch of creSymbols) set.add(ch);

  if (kind === 'korean') {
    // Full KS X 1001 2,350 Hangul syllables (EUC-KR rows 16..40: lead 0xB0..0xC8, trail 0xA1..0xFE)
    const dec = new TextDecoder('euc-kr');
    for (let lead = 0xb0; lead <= 0xc8; lead++) {
      for (let trail = 0xa1; trail <= 0xfe; trail++) {
        const ch = dec.decode(Uint8Array.of(lead, trail));
        if (ch.length === 1) {
          const cp = ch.codePointAt(0)!;
          if (cp >= 0xac00 && cp <= 0xd7af) {
            set.add(ch);
          }
        }
      }
    }
    // Add any extra Hangul/symbol glyphs observed in IM domain & QA files
    for (const ch of collectProjectCharacters(rootDir)) {
      set.add(ch);
    }
  }

  return Array.from(set).sort().join('');
}

interface SfntTables {
  head?: Buffer;
  os2?: Buffer;
  name?: Buffer;
}

function parseSfntTables(ttfBuf: Buffer): SfntTables {
  const sfntVer = ttfBuf.readUInt32BE(0);
  if (sfntVer !== 0x00010000) {
    throw new Error(
      `Expected TrueType sfnt version 0x00010000, got 0x${sfntVer.toString(16)}`,
    );
  }
  const numTables = ttfBuf.readUInt16BE(4);
  const out: SfntTables = {};
  for (let i = 0; i < numTables; i++) {
    const recOff = 12 + i * 16;
    const tag = ttfBuf.toString('ascii', recOff, recOff + 4);
    const offset = ttfBuf.readUInt32BE(recOff + 8);
    const length = ttfBuf.readUInt32BE(recOff + 12);
    const slice = ttfBuf.subarray(offset, offset + length);
    if (tag === 'head') out.head = slice;
    else if (tag === 'OS/2') out.os2 = slice;
    else if (tag === 'name') out.name = slice;
  }
  return out;
}

function readTtfNameRecords(nameBuf?: Buffer): Record<number, string> {
  const res: Record<number, string> = {};
  if (!nameBuf || nameBuf.length < 6) return res;
  const count = nameBuf.readUInt16BE(2);
  const stringOffset = nameBuf.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 12;
    if (off + 12 > nameBuf.length) break;
    const platformId = nameBuf.readUInt16BE(off);
    const encodingId = nameBuf.readUInt16BE(off + 2);
    const nameId = nameBuf.readUInt16BE(off + 6);
    const len = nameBuf.readUInt16BE(off + 8);
    const strOff = stringOffset + nameBuf.readUInt16BE(off + 10);
    if (strOff + len > nameBuf.length) continue;
    if (platformId === 3 && encodingId === 1) {
      // UTF-16BE
      const raw = Buffer.from(nameBuf.subarray(strOff, strOff + len));
      raw.swap16();
      res[nameId] = raw.toString('utf16le');
    }
  }
  return res;
}

function encodeUtf16LeBlock(str: string): Buffer {
  const strBuf = Buffer.from(str, 'utf16le');
  const out = Buffer.alloc(2 + strBuf.length + 2);
  out.writeUInt16LE(strBuf.length, 0);
  strBuf.copy(out, 2);
  out.writeUInt16LE(0, 2 + strBuf.length); // trailing Padding (0x0000)
  return out;
}

export interface EotEncodeResult {
  eotBuffer: Buffer;
  panoseHex: string;
  fsType: number;
  weight: number;
  familyName: string;
}

/**
 * Encodes a static TrueType `.ttf` buffer into an uncompressed W3C EOT v0x00020002 buffer (`.fntdata`).
 */
function encodeTtfToEot(
  ttfBuf: Buffer,
  spec: Pick<FontJobSpec, 'familyName' | 'styleName' | 'weight' | 'charset'>,
): EotEncodeResult {
  const tables = parseSfntTables(ttfBuf);
  if (!tables.head || !tables.os2) {
    throw new Error(`Font ${spec.familyName} missing required head/OS2 table`);
  }

  const os2 = tables.os2;
  const head = tables.head;
  const names = readTtfNameRecords(tables.name);

  const os2Weight = os2.length >= 6 ? os2.readUInt16BE(4) : spec.weight;
  const fsType = os2.length >= 10 ? os2.readUInt16BE(8) : 0;
  if (fsType !== 0) {
    throw new Error(
      `Font ${spec.familyName} ${spec.styleName} has non-zero fsType=${fsType}; installable embedding required`,
    );
  }

  const panose = os2.length >= 42 ? os2.subarray(32, 42) : Buffer.alloc(10);
  const panoseHex = Array.from(panose)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();

  const unicodeRange =
    os2.length >= 58
      ? [
          os2.readUInt32BE(42),
          os2.readUInt32BE(46),
          os2.readUInt32BE(50),
          os2.readUInt32BE(54),
        ]
      : [0, 0, 0, 0];
  const codePageRange =
    os2.length >= 86 ? [os2.readUInt32BE(78), os2.readUInt32BE(82)] : [0, 0];
  const checkSumAdjustment = head.length >= 12 ? head.readUInt32BE(8) : 0;

  const familyName = spec.familyName;
  const styleName = names[2] || spec.styleName;
  const versionName = names[5] || 'Version 1.0';
  const fullName = names[4] || `${familyName} ${styleName}`;

  // Fixed header part before variable strings: 82 bytes (including Padding1)
  const fixedHeader = Buffer.alloc(82);
  let pos = 0;
  // EOTSize (filled after total calculation)
  pos += 4;
  fixedHeader.writeUInt32LE(ttfBuf.length, pos);
  pos += 4; // FontDataSize
  fixedHeader.writeUInt32LE(0x00020002, pos);
  pos += 4; // Version
  fixedHeader.writeUInt32LE(0x00000000, pos);
  pos += 4; // Flags (uncompressed, unencrypted)
  panose.copy(fixedHeader, pos);
  pos += 10; // FontPANOSE[10]
  fixedHeader.writeUInt8(spec.charset, pos);
  pos += 1; // Charset
  fixedHeader.writeUInt8(0x00, pos);
  pos += 1; // Italic
  fixedHeader.writeUInt32LE(os2Weight || spec.weight, pos);
  pos += 4; // Weight
  fixedHeader.writeUInt16LE(fsType, pos);
  pos += 2; // fsType
  fixedHeader.writeUInt16LE(0x504c, pos);
  pos += 2; // MagicNumber ('LP')
  for (const ur of unicodeRange) {
    fixedHeader.writeUInt32LE(ur >>> 0, pos);
    pos += 4;
  }
  for (const cp of codePageRange) {
    fixedHeader.writeUInt32LE(cp >>> 0, pos);
    pos += 4;
  }
  fixedHeader.writeUInt32LE(checkSumAdjustment >>> 0, pos);
  pos += 4; // CheckSumAdjustment
  pos += 16; // Reserved1..Reserved4 (0)
  fixedHeader.writeUInt16LE(0, pos);
  pos += 2; // Padding1 (0x0000)

  const familyBlock = encodeUtf16LeBlock(familyName); // ends with Padding2
  const styleBlock = encodeUtf16LeBlock(styleName); // ends with Padding3
  const versionBlock = encodeUtf16LeBlock(versionName); // ends with Padding4
  const fullBlock = encodeUtf16LeBlock(fullName); // ends with Padding5

  // EOT v0x00020002 tail before FontData: 22 bytes
  const tailBuf = Buffer.alloc(22);
  let tpos = 0;
  tailBuf.writeUInt16LE(0, tpos);
  tpos += 2; // RootStringSize
  tailBuf.writeUInt32LE(0x50475342, tpos);
  tpos += 4; // RootStringCheckSum
  tailBuf.writeUInt32LE(spec.charset === 129 ? 949 : 1252, tpos);
  tpos += 4; // EUDCCodePage (949 Korean, 1252 Western)
  tailBuf.writeUInt16LE(0, tpos);
  tpos += 2; // Padding6
  tailBuf.writeUInt16LE(0, tpos);
  tpos += 2; // SignatureSize
  tailBuf.writeUInt32LE(0, tpos);
  tpos += 4; // EUDCFlags
  tailBuf.writeUInt32LE(0, tpos);
  tpos += 4; // EUDCFontSize

  const eotBuffer = Buffer.concat([
    fixedHeader,
    familyBlock,
    styleBlock,
    versionBlock,
    fullBlock,
    tailBuf,
    ttfBuf,
  ]);
  eotBuffer.writeUInt32LE(eotBuffer.length, 0); // EOTSize

  return {
    eotBuffer,
    panoseHex,
    fsType,
    weight: os2Weight || spec.weight,
    familyName,
  };
}

function extractFromZipBySuffix(zipBuf: Buffer, exactFileName: string, pathMustInclude: string): Buffer {
  const zip = new AdmZip(zipBuf);
  const entry = zip
    .getEntries()
    .find(
      (e) =>
        !e.isDirectory &&
        e.entryName.replace(/\\/g, '/').includes(pathMustInclude) &&
        path.posix.basename(e.entryName.replace(/\\/g, '/')) === exactFileName,
    );
  if (!entry) {
    throw new Error(`Could not find ${exactFileName} (${pathMustInclude}) inside ZIP`);
  }
  return entry.getData();
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const cacheDir = path.join(rootDir, '.cache', 'font-sources');
  const outDir = path.join(rootDir, 'public', 'fonts', 'im');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const pretendardZip = await downloadIfMissing(
    DOWNLOAD_URLS.pretendardZip,
    path.join(cacheDir, 'Pretendard-1.3.9.zip'),
  );
  const gowunReg = await downloadIfMissing(
    DOWNLOAD_URLS.gowunRegular,
    path.join(cacheDir, 'GowunBatang-Regular.ttf'),
  );
  const gowunBold = await downloadIfMissing(
    DOWNLOAD_URLS.gowunBold,
    path.join(cacheDir, 'GowunBatang-Bold.ttf'),
  );
  const interZip = await downloadIfMissing(
    DOWNLOAD_URLS.interZip,
    path.join(cacheDir, 'Inter-4.1.zip'),
  );

  const sourceMap = new Map<string, Buffer>([
    [
      'Pretendard-Regular.ttf',
      extractFromZipBySuffix(pretendardZip, 'Pretendard-Regular.ttf', 'public/static/'),
    ],
    [
      'Pretendard-Bold.ttf',
      extractFromZipBySuffix(pretendardZip, 'Pretendard-Bold.ttf', 'public/static/'),
    ],
    ['GowunBatang-Regular.ttf', gowunReg],
    ['GowunBatang-Bold.ttf', gowunBold],
    ['Inter-Regular.ttf', extractFromZipBySuffix(interZip, 'Inter-Regular.ttf', 'extras/ttf/')],
    ['Inter-Bold.ttf', extractFromZipBySuffix(interZip, 'Inter-Bold.ttf', 'extras/ttf/')],
  ]);

  const koreanText = buildSubsetText('korean', rootDir);
  const latinText = buildSubsetText('latin', rootDir);
  console.log(
    `[fonts] Subset glyph counts -> korean: ${koreanText.length} chars, latin: ${latinText.length} chars`,
  );

  const subsetTtfDir = path.join(cacheDir, 'subset');
  const psScriptPath = path.join(rootDir, 'scripts', 'fonts', 'ttf-to-fntdata.ps1');
  fs.mkdirSync(subsetTtfDir, { recursive: true });

  const manifestEntries: Array<Record<string, unknown>> = [];

  for (const job of FONT_JOBS) {
    const srcTtf = sourceMap.get(job.sourceKey);
    if (!srcTtf) throw new Error(`Missing source buffer for ${job.sourceKey}`);
    parseSfntTables(srcTtf);

    const subsetText = job.subsetKind === 'korean' ? koreanText : latinText;
    const subsetTtf = Buffer.from(
      await subsetFont(srcTtf, subsetText, {
        targetFormat: 'truetype',
        preserveNameIds: [1, 2, 3, 4, 5, 6, 16, 17],
      }),
    );
    const subsetWoff2 = Buffer.from(
      await subsetFont(srcTtf, subsetText, {
        targetFormat: 'woff2',
        preserveNameIds: [1, 2, 3, 4, 5, 6, 16, 17],
      }),
    );

    const eot = encodeTtfToEot(subsetTtf, {
      familyName: job.familyName,
      styleName: job.styleName,
      weight: job.weight,
      charset: job.charset,
    });

    const woff2Name = `${job.outStem}.woff2`;
    const fntdataName = `${job.outStem}.fntdata`;
    const subsetTtfPath = path.join(subsetTtfDir, `${job.outStem}.ttf`);
    const fntOutPath = path.join(outDir, fntdataName);

    fs.writeFileSync(subsetTtfPath, subsetTtf);
    fs.writeFileSync(path.join(outDir, woff2Name), subsetWoff2);

    let fntBuffer: Buffer;
    let resolvedPitchFamily = job.pitchFamily;
    let resolvedPanose = eot.panoseHex;

    if (process.platform === 'win32' && fs.existsSync(psScriptPath)) {
      const stdout = execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          psScriptPath,
          '-TtfPath',
          subsetTtfPath,
          '-OutPath',
          fntOutPath,
          '-FamilyName',
          job.familyName,
          '-Weight',
          String(job.weight),
          '-Charset',
          String(job.charset),
        ],
        { encoding: 'utf8', windowsHide: true },
      ).trim();
      const psMeta = JSON.parse(stdout) as {
        bytes: number;
        privStatus: number;
        status: number;
        pitchFamily: number;
        charSet: number;
      };
      fntBuffer = fs.readFileSync(fntOutPath);
      if (Number.isFinite(psMeta.pitchFamily) && psMeta.pitchFamily > 0) {
        resolvedPitchFamily = psMeta.pitchFamily;
      }
      if (fntBuffer.length >= 26) {
        resolvedPanose = Array.from(fntBuffer.subarray(16, 26))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase();
      }
    } else {
      fntBuffer = eot.eotBuffer;
      fs.writeFileSync(fntOutPath, fntBuffer);
    }

    const sha256Fnt = crypto.createHash('sha256').update(fntBuffer).digest('hex');
    const sha256Woff2 = crypto.createHash('sha256').update(subsetWoff2).digest('hex');

    console.log(
      `[fonts] Built ${job.outStem}: fntdata=${(fntBuffer.length / 1024).toFixed(1)}KB, woff2=${(subsetWoff2.length / 1024).toFixed(1)}KB, pitchFamily=${resolvedPitchFamily}, panose=${resolvedPanose}`,
    );

    manifestEntries.push({
      id: job.id,
      familyName: job.familyName,
      styleName: job.styleName,
      weight: job.weight,
      charset: job.charset,
      pitchFamily: resolvedPitchFamily,
      panose: resolvedPanose,
      fsType: eot.fsType,
      woff2File: woff2Name,
      fntdataFile: fntdataName,
      woff2Bytes: subsetWoff2.length,
      fntdataBytes: fntBuffer.length,
      woff2Sha256: sha256Woff2,
      fntdataSha256: sha256Fnt,
    });
  }

  const manifest = {
    schemaVersion: 1,
    generatedAt: '2026-12-14T00:00:00.000Z',
    koreanGlyphCount: koreanText.length,
    latinGlyphCount: latinText.length,
    fonts: manifestEntries,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const licenseText = [
    'CREDEAL IM Typography Bundle — SIL Open Font License (OFL 1.1)',
    '================================================================',
    '',
    'All bundled fonts below are licensed under the SIL Open Font License 1.1 (fsType=0, unrestricted embedding):',
    '1. Pretendard (v1.3.9) — Copyright (c) 2021 Kil Hyung-jin (orioncactus)',
    '   https://github.com/orioncactus/pretendard',
    '2. Gowun Batang — Copyright 2021 The Gowun Batang Project Authors (Yanghee Ryu)',
    '   https://github.com/google/fonts/tree/main/ofl/gowunbatang',
    '3. Inter (v4.1) — Copyright 2020 The Inter Project Authors (Rasmus Andersson)',
    '   https://github.com/rsms/inter',
    '',
    'These fonts are subsetted to KS X 1001 (2,350 Hangul syllables) + CRE domain glyphs & symbols',
    'for fast, zero-font-install rendering across PPTX (OOXML EOT) and Chromium Vector PDF (WOFF2).',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'OFL-LICENSE.txt'), licenseText, 'utf8');
  console.log(`[fonts] Complete! Manifest written to ${path.join(outDir, 'manifest.json')}`);
}

main().catch((err) => {
  console.error('[fonts] Failed:', err);
  process.exit(1);
});
