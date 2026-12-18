import JSZip from 'jszip';
import { embedFontsInPptxZip, type FontEmbedResult } from './font-embedder';

export interface CanonicalPptxZipResult {
  buffer: Buffer;
  fontEmbedResult: FontEmbedResult | null;
}

const DEFAULT_CANONICAL_ISO = '2026-01-01T00:00:00.000Z';

function resolveCanonicalDate(isoCandidate?: unknown): { date: Date; iso: string } {
  if (typeof isoCandidate === 'string' && isoCandidate.trim()) {
    const parsed = new Date(isoCandidate.trim());
    if (!Number.isNaN(parsed.getTime())) {
      // Round to even UTC second so ZIP DOS 2-second timestamp granularity is 100% stable
      const evenSecMs = Math.floor(parsed.getTime() / 2000) * 2000;
      const evenDate = new Date(evenSecMs);
      return { date: evenDate, iso: evenDate.toISOString().replace(/\.\d{3}Z$/, 'Z') };
    }
  }
  const fallback = new Date(DEFAULT_CANONICAL_ISO);
  return { date: fallback, iso: '2026-01-01T00:00:00Z' };
}

/**
 * Canonicalizes OpenXML (.pptx) ZIP archive timestamps and entry ordering while
 * returning the native font-embedding report alongside the deterministic buffer.
 */
export async function canonicalizePptxZipWithReport(
  rawBuffer: Buffer,
  fixedIsoTimestamp?: unknown,
  options?: { embedFonts?: boolean; forceFontFamilies?: readonly string[] }
): Promise<CanonicalPptxZipResult> {
  const { date: fixedDate, iso: fixedIso } = resolveCanonicalDate(fixedIsoTimestamp);
  const loaded = await JSZip.loadAsync(rawBuffer);
  let fontEmbedResult: FontEmbedResult | null = null;
  if (options?.embedFonts !== false) {
    fontEmbedResult = await embedFontsInPptxZip(loaded, {
      enabled: true,
      forceFamilies: options?.forceFontFamilies,
    });
  }
  const sortedNames = Object.keys(loaded.files)
    .filter((name) => !loaded.files[name].dir)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const cleanZip = new JSZip();
  for (const name of sortedNames) {
    const entry = loaded.files[name];
    if (name === 'docProps/core.xml') {
      const rawXml = await entry.async('string');
      const normalizedXml = rawXml
        .replace(
          /(<dcterms:created\b[^>]*>)[^<]*(<\/dcterms:created>)/g,
          `$1${fixedIso}$2`
        )
        .replace(
          /(<dcterms:modified\b[^>]*>)[^<]*(<\/dcterms:modified>)/g,
          `$1${fixedIso}$2`
        );
      cleanZip.file(name, normalizedXml, {
        date: fixedDate,
        createFolders: false,
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
    } else {
      const content = await entry.async('uint8array');
      cleanZip.file(name, content, {
        date: fixedDate,
        createFolders: false,
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
    }
  }

  const buffer = await cleanZip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'DOS',
  });

  return { buffer, fontEmbedResult };
}

/**
 * Canonicalizes OpenXML (.pptx) ZIP archive timestamps and entry ordering so
 * two renders of the same approved IM snapshot produce bit-for-bit identical
 * SHA-256 file bytes regardless of wall-clock execution time.
 */
export async function canonicalizePptxZipTimestamps(
  rawBuffer: Buffer,
  fixedIsoTimestamp?: unknown,
  options?: { embedFonts?: boolean; forceFontFamilies?: readonly string[] }
): Promise<Buffer> {
  const { buffer } = await canonicalizePptxZipWithReport(rawBuffer, fixedIsoTimestamp, options);
  return buffer;
}
