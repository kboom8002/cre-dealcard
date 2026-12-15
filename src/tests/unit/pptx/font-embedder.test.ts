import { describe, it, expect } from 'vitest';
import * as crypto from 'node:crypto';
import AdmZip from 'adm-zip';
import PptxGenJS from 'pptxgenjs';
import { canonicalizePptxZipTimestamps } from '@/domain/building/mobile-im/pptx/deterministic-zip';
import { loadImFontBundle } from '@/domain/building/mobile-im/pptx/font-embedder';

async function buildTinySamplePptx(fonts: { title: string; body: string; num: string }): Promise<Buffer> {
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  const slide = pres.addSlide();
  slide.addText('서초구 사옥형 오피스빌딩', {
    x: 0.62,
    y: 0.6,
    w: 10,
    h: 0.6,
    fontFace: fonts.title,
    fontSize: 24,
    bold: true,
    color: '132A3A',
  });
  slide.addText('대지면적 462.8㎡ (140.0평) · 기준층 임대료 안정적 유지', {
    x: 0.62,
    y: 1.5,
    w: 10,
    h: 0.5,
    fontFace: fonts.body,
    fontSize: 12,
    color: '2B2B2B',
  });
  slide.addText('185억 원 / 4.25%', {
    x: 0.62,
    y: 2.3,
    w: 5,
    h: 0.6,
    fontFace: fonts.num,
    fontSize: 22,
    bold: true,
    color: 'B8860B',
  });
  return (await pres.write({ outputType: 'nodebuffer', compression: true })) as Buffer;
}

describe('OOXML Native Font Embedder (font-embedder.ts)', () => {
  it('loads public/fonts/im/manifest.json and all 6 static EOT font buffers with fsType=0', () => {
    const bundle = loadImFontBundle(true);
    expect(bundle).not.toBeNull();
    expect(bundle!.manifest.fonts.length).toBe(6);
    for (const f of bundle!.manifest.fonts) {
      expect(f.fsType).toBe(0);
      const buf = bundle!.buffers.get(f.fntdataFile);
      expect(buf).toBeDefined();
      expect(buf!.length).toBeGreaterThan(10_000);
      // Verify W3C EOT v0x00020002 magic number 0x504C at offset 34
      expect(buf!.readUInt32LE(8)).toBe(0x00020002);
      expect(buf!.readUInt16LE(34)).toBe(0x504c);
    }
  });

  it('selectively embeds only used font families, preserves valid ECMA-376 element order, and yields deterministic SHA-256', async () => {
    const rawSans = await buildTinySamplePptx({
      title: 'Pretendard',
      body: 'Pretendard',
      num: 'Inter',
    });

    const out1 = await canonicalizePptxZipTimestamps(rawSans, '2026-12-14T00:00:00.000Z');
    const out2 = await canonicalizePptxZipTimestamps(rawSans, '2026-12-14T00:00:00.000Z');

    const sha1 = crypto.createHash('sha256').update(out1).digest('hex');
    const sha2 = crypto.createHash('sha256').update(out2).digest('hex');
    expect(sha1).toBe(sha2);
    expect(out1.length).toBeLessThanOrEqual(4_500_000);

    const zip = new AdmZip(out1);
    const names = zip.getEntries().map((e) => e.entryName);
    const fontEntries = names.filter((n) => n.startsWith('ppt/fonts/') && n.endsWith('.fntdata'));
    // Inter (2) + Pretendard (2) = 4 files; Gowun Batang should NOT be embedded
    expect(fontEntries.length).toBe(4);

    const contentTypes = zip.readAsText('[Content_Types].xml');
    expect(contentTypes).toContain('Extension="fntdata"');
    expect(contentTypes).toContain('ContentType="application/x-fontdata"');

    const relsXml = zip.readAsText('ppt/_rels/presentation.xml.rels');
    expect(relsXml).toContain('relationships/font');
    expect(relsXml).toContain('fonts/font1.fntdata');

    const presXml = zip.readAsText('ppt/presentation.xml');
    expect(presXml).toContain('embedTrueTypeFonts="1"');
    expect(presXml).toContain('<p:embeddedFontLst>');
    expect(presXml).toContain('typeface="Pretendard"');
    expect(presXml).toContain('pitchFamily="34"');
    expect(presXml).toContain('charset="-127"');
    expect(presXml).toContain('typeface="Inter"');
    expect(presXml).toContain('charset="0"');
    expect(presXml).not.toContain('typeface="Gowun Batang"');
    expect(presXml).not.toContain('charset="129"');

    // Verify ECMA-376 order: sldIdLst / notesSz -> embeddedFontLst -> defaultTextStyle
    const notesIdx = presXml.indexOf('<p:notesSz');
    const embIdx = presXml.indexOf('<p:embeddedFontLst>');
    const defTextIdx = presXml.indexOf('<p:defaultTextStyle>');
    expect(notesIdx).toBeGreaterThan(-1);
    expect(embIdx).toBeGreaterThan(notesIdx);
    expect(defTextIdx).toBeGreaterThan(embIdx);
  });

  it('embeds Gowun Batang when referenced in serif editions and skips embedding when embedFonts=false', async () => {
    const rawSerif = await buildTinySamplePptx({
      title: 'Gowun Batang',
      body: 'Pretendard',
      num: 'Inter',
    });

    const embedded = await canonicalizePptxZipTimestamps(rawSerif, '2026-12-14T00:00:00.000Z');
    const zipEmb = new AdmZip(embedded);
    const serifPresXml = zipEmb.readAsText('ppt/presentation.xml');
    expect(serifPresXml).toContain('typeface="Gowun Batang"');
    expect(serifPresXml).toContain('pitchFamily="18"');
    expect(zipEmb.getEntries().filter((e) => e.entryName.startsWith('ppt/fonts/')).length).toBe(6);

    const unembedded = await canonicalizePptxZipTimestamps(rawSerif, '2026-12-14T00:00:00.000Z', {
      embedFonts: false,
    });
    const zipUn = new AdmZip(unembedded);
    expect(zipUn.readAsText('ppt/presentation.xml')).not.toContain('<p:embeddedFontLst>');
    expect(zipUn.getEntries().filter((e) => e.entryName.startsWith('ppt/fonts/')).length).toBe(0);
  });
});
