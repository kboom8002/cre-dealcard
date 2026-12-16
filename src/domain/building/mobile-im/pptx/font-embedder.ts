/**
 * @file font-embedder.ts
 * @description Native OOXML TrueType Font Embedder (`.fntdata` EOT v0x00020002) for PPTX IM decks.
 *
 * Scans `ppt/slides/slide*.xml` and `ppt/theme/theme1.xml` for referenced font families,
 * selectively injects matching `.fntdata` binaries from `public/fonts/im/`, and updates
 * `[Content_Types].xml`, `ppt/_rels/presentation.xml.rels`, and `ppt/presentation.xml`
 * in strict ECMA-376 `<p:presentation>` child-element order.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type JSZip from 'jszip';

export interface ImFontManifestEntry {
  id: string;
  familyName: string;
  styleName: 'Regular' | 'Bold';
  weight: 400 | 700;
  charset: number;
  pitchFamily: number;
  panose: string;
  fsType: number;
  woff2File: string;
  fntdataFile: string;
  woff2Bytes: number;
  fntdataBytes: number;
  woff2Sha256: string;
  fntdataSha256: string;
}

export interface ImFontManifest {
  schemaVersion: number;
  generatedAt: string;
  koreanGlyphCount: number;
  latinGlyphCount: number;
  fonts: ImFontManifestEntry[];
}

export interface FontEmbedResult {
  embeddedFamilies: string[];
  embeddedFiles: string[];
  totalEmbeddedBytes: number;
  skippedReason?: string;
}

interface CachedFontBundle {
  manifest: ImFontManifest;
  buffers: Map<string, Buffer>;
}

let cachedBundle: CachedFontBundle | null | undefined;

const KNOWN_IM_FNTDATA_FILES = [
  'Pretendard-Regular.fntdata',
  'Pretendard-Bold.fntdata',
  'GowunBatang-Regular.fntdata',
  'GowunBatang-Bold.fntdata',
  'Inter-Regular.fntdata',
  'Inter-Bold.fntdata',
] as const;

export function loadImFontBundle(forceReload = false): CachedFontBundle | null {
  if (!forceReload && cachedBundle !== undefined) {
    return cachedBundle;
  }
  const cwdFontsDir = path.join(/*turbopackIgnore: true*/ process.cwd(), 'public', 'fonts', 'im');
  const relFontsDir = path.resolve(/*turbopackIgnore: true*/ __dirname, '..', '..', '..', '..', '..', 'public', 'fonts', 'im');
  const dir = fs.existsSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ cwdFontsDir, 'manifest.json'))
    ? cwdFontsDir
    : relFontsDir;
  const manifestPath = path.join(/*turbopackIgnore: true*/ dir, 'manifest.json');
  if (!fs.existsSync(/*turbopackIgnore: true*/ manifestPath)) {
    cachedBundle = null;
    return null;
  }
  try {
    const manifest = JSON.parse(
      fs.readFileSync(/*turbopackIgnore: true*/ manifestPath, 'utf8'),
    ) as ImFontManifest;
    const wanted = new Set(manifest.fonts.map((e) => e.fntdataFile));
    const buffers = new Map<string, Buffer>();
    for (const staticName of KNOWN_IM_FNTDATA_FILES) {
      if (!wanted.has(staticName)) continue;
      const fntPath = path.join(/*turbopackIgnore: true*/ dir, staticName);
      if (fs.existsSync(/*turbopackIgnore: true*/ fntPath)) {
        buffers.set(staticName, fs.readFileSync(/*turbopackIgnore: true*/ fntPath));
      }
    }
    cachedBundle = { manifest, buffers };
    return cachedBundle;
  } catch {
    cachedBundle = null;
    return null;
  }
}

export function resetImFontBundleCache(): void {
  cachedBundle = undefined;
}

async function detectUsedFontFamilies(zip: JSZip): Promise<Set<string>> {
  const used = new Set<string>();
  const xmlPaths = Object.keys(zip.files).filter(
    (name) =>
      !zip.files[name].dir &&
      (/^ppt\/slides\/slide\d+\.xml$/.test(name) ||
        /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(name) ||
        /^ppt\/theme\/theme\d+\.xml$/.test(name)),
  );
  for (const p of xmlPaths) {
    const xml = await zip.files[p].async('string');
    for (const m of xml.matchAll(/typeface="([^"]+)"/g)) {
      const face = m[1].trim();
      if (face && !face.startsWith('+')) {
        used.add(face);
      }
    }
  }
  return used;
}

function ensureFntdataContentType(contentTypesXml: string): string {
  if (/Extension="fntdata"/i.test(contentTypesXml)) {
    return contentTypesXml;
  }
  const defaultEntry = '<Default Extension="fntdata" ContentType="application/x-fontdata"/>';
  if (contentTypesXml.includes('<Override ')) {
    return contentTypesXml.replace('<Override ', `${defaultEntry}<Override `);
  }
  return contentTypesXml.replace('</Types>', `${defaultEntry}</Types>`);
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Inserts `<p:embeddedFontLst>` in strict ECMA-376 `<p:presentation>` child-element order
 * and enables `embedTrueTypeFonts="1"` on the `<p:presentation>` root tag.
 */
function updatePresentationXmlWithFonts(
  presXml: string,
  embeddedFontNodes: string[],
): string {
  let out = presXml;

  // 1. Add embedTrueTypeFonts="1" and set saveSubsetFonts="0" so full KS X 1001 subset stays editable
  if (!/\bembedTrueTypeFonts=/.test(out)) {
    out = out.replace(
      /<p:presentation\b([^>]*)>/,
      '<p:presentation$1 embedTrueTypeFonts="1">',
    );
  } else {
    out = out.replace(/\bembedTrueTypeFonts="[^"]*"/, 'embedTrueTypeFonts="1"');
  }
  if (/\bsaveSubsetFonts=/.test(out)) {
    out = out.replace(/\bsaveSubsetFonts="[^"]*"/, 'saveSubsetFonts="0"');
  }

  // 2. Remove any prior <p:embeddedFontLst> block before inserting fresh one
  out = out.replace(/<p:embeddedFontLst>[\s\S]*?<\/p:embeddedFontLst>/g, '');
  out = out.replace(/<p:embeddedFontLst\s*\/>/g, '');

  const listXml = `<p:embeddedFontLst>${embeddedFontNodes.join('')}</p:embeddedFontLst>`;

  // ECMA-376 CT_Presentation sequence after embeddedFontLst:
  const beforeAnchorRe =
    /(<(?:p:custShowLst|p:photoAlbum|p:custDataLst|p:kinsoku|p:defaultTextStyle|p:modifyVerifier|p:extLst)\b|<\/p:presentation>)/;
  if (beforeAnchorRe.test(out)) {
    return out.replace(beforeAnchorRe, `${listXml}$1`);
  }
  return out.replace('</p:presentation>', `${listXml}</p:presentation>`);
}

/**
 * Embeds matching static TrueType (EOT `.fntdata`) fonts directly into an OpenXML `.pptx` JSZip package.
 */
export async function embedFontsInPptxZip(
  zip: JSZip,
  opts?: { enabled?: boolean; forceFamilies?: readonly string[]; strict?: boolean },
): Promise<FontEmbedResult> {
  if (opts?.enabled === false) {
    return {
      embeddedFamilies: [],
      embeddedFiles: [],
      totalEmbeddedBytes: 0,
      skippedReason: 'disabled',
    };
  }

  const bundle = loadImFontBundle();
  if (!bundle || bundle.manifest.fonts.length === 0) {
    if (opts?.strict) {
      throw new Error('IM font bundle (public/fonts/im/manifest.json) is missing');
    }
    return {
      embeddedFamilies: [],
      embeddedFiles: [],
      totalEmbeddedBytes: 0,
      skippedReason: 'manifest_missing',
    };
  }

  const presFile = zip.files['ppt/presentation.xml'];
  const relsFile = zip.files['ppt/_rels/presentation.xml.rels'];
  const contentTypesFile = zip.files['[Content_Types].xml'];
  if (!presFile || !relsFile || !contentTypesFile) {
    return {
      embeddedFamilies: [],
      embeddedFiles: [],
      totalEmbeddedBytes: 0,
      skippedReason: 'not_a_pptx_package',
    };
  }

  const usedFamilies = await detectUsedFontFamilies(zip);
  if (opts?.forceFamilies) {
    for (const f of opts.forceFamilies) usedFamilies.add(f);
  }

  // Group available fonts by familyName (sorted deterministically)
  const byFamily = new Map<string, ImFontManifestEntry[]>();
  for (const entry of bundle.manifest.fonts) {
    if (!usedFamilies.has(entry.familyName)) continue;
    if (!bundle.buffers.has(entry.fntdataFile)) continue;
    const list = byFamily.get(entry.familyName) ?? [];
    list.push(entry);
    byFamily.set(entry.familyName, list);
  }

  if (byFamily.size === 0) {
    return {
      embeddedFamilies: [],
      embeddedFiles: [],
      totalEmbeddedBytes: 0,
      skippedReason: 'no_matching_families_used',
    };
  }

  let relsXml = await relsFile.async('string');
  // Strip any previously injected rIdCreFont* relationships
  relsXml = relsXml.replace(
    /<Relationship\b[^>]*Id="rIdCreFont\d+"[^>]*\/>/g,
    '',
  );

  const fontRelType =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font';
  const sortedFamilies = Array.from(byFamily.keys()).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );

  let fontCounter = 0;
  let totalEmbeddedBytes = 0;
  const embeddedFiles: string[] = [];
  const relAdditions: string[] = [];
  const embeddedFontNodes: string[] = [];

  for (const familyName of sortedFamilies) {
    const entries = byFamily.get(familyName)!;
    const regular = entries.find((e) => e.styleName === 'Regular') ?? entries[0];
    const bold = entries.find((e) => e.styleName === 'Bold');

    const childTags: string[] = [];

    if (regular) {
      const buf = bundle.buffers.get(regular.fntdataFile)!;
      fontCounter += 1;
      const targetRel = `fonts/font${fontCounter}.fntdata`;
      const zipPath = `ppt/${targetRel}`;
      const rId = `rIdCreFont${fontCounter}`;
      zip.file(zipPath, buf);
      embeddedFiles.push(zipPath);
      totalEmbeddedBytes += buf.length;
      relAdditions.push(
        `<Relationship Id="${rId}" Type="${fontRelType}" Target="${targetRel}"/>`,
      );
      childTags.push(`<p:regular r:id="${rId}"/>`);
    }

    if (bold) {
      const buf = bundle.buffers.get(bold.fntdataFile)!;
      fontCounter += 1;
      const targetRel = `fonts/font${fontCounter}.fntdata`;
      const zipPath = `ppt/${targetRel}`;
      const rId = `rIdCreFont${fontCounter}`;
      zip.file(zipPath, buf);
      embeddedFiles.push(zipPath);
      totalEmbeddedBytes += buf.length;
      relAdditions.push(
        `<Relationship Id="${rId}" Type="${fontRelType}" Target="${targetRel}"/>`,
      );
      childTags.push(`<p:bold r:id="${rId}"/>`);
    }

    const meta = regular ?? bold!;
    const xmlCharset = meta.charset > 127 ? meta.charset - 256 : meta.charset;
    const xmlPitchFamily =
      meta.pitchFamily >= 16 ? meta.pitchFamily : familyName === 'Gowun Batang' ? 18 : 34;
    embeddedFontNodes.push(
      `<p:embeddedFont><p:font typeface="${escapeXmlAttr(familyName)}" panose="${escapeXmlAttr(meta.panose)}" pitchFamily="${xmlPitchFamily}" charset="${xmlCharset}"/>${childTags.join('')}</p:embeddedFont>`,
    );
  }

  relsXml = relsXml.replace(
    '</Relationships>',
    `${relAdditions.join('')}</Relationships>`,
  );
  zip.file('ppt/_rels/presentation.xml.rels', relsXml);

  const rawContentTypes = await contentTypesFile.async('string');
  zip.file('[Content_Types].xml', ensureFntdataContentType(rawContentTypes));

  const rawPresXml = await presFile.async('string');
  zip.file(
    'ppt/presentation.xml',
    updatePresentationXmlWithFonts(rawPresXml, embeddedFontNodes),
  );

  return {
    embeddedFamilies: sortedFamilies,
    embeddedFiles,
    totalEmbeddedBytes,
  };
}
