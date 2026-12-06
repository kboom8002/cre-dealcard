/**
 * @file scripts/qa/council-pack/contact-sheet.ts
 * @description Sharp Contact-Sheet Grid Composer (`contact-sheet-web.png` & `contact-sheet-artifacts.png`).
 *   Composes screenshots onto a dark studio canvas with zero `<text>` SVG tags (Rule 66 Sharp CJK safe).
 */

import * as fs from 'node:fs';
import sharp from 'sharp';

export interface ContactSheetCell {
  pngPath: string;
}

export async function composeContactSheetPng(params: {
  cells: readonly ContactSheetCell[];
  outFile: string;
  columns: number;
  cellWidth: number;
  cellHeight: number;
  gapPx?: number;
}): Promise<{ written: boolean; cellCount: number }> {
  const validCells = params.cells.filter((c) => fs.existsSync(c.pngPath));
  if (validCells.length === 0) {
    return { written: false, cellCount: 0 };
  }

  const cols = Math.max(1, params.columns);
  const gap = params.gapPx ?? 16;
  const rows = Math.ceil(validCells.length / cols);
  const totalW = cols * params.cellWidth + (cols + 1) * gap;
  const totalH = rows * params.cellHeight + (rows + 1) * gap;

  const resizedBuffers = await Promise.all(
    validCells.map((c) =>
      sharp(c.pngPath)
        .resize(params.cellWidth, params.cellHeight, {
          fit: 'contain',
          background: { r: 24, g: 26, b: 32, alpha: 1 },
        })
        .png()
        .toBuffer(),
    ),
  );

  const composites = resizedBuffers.map((input, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return {
      input,
      left: gap + col * (params.cellWidth + gap),
      top: gap + row * (params.cellHeight + gap),
    };
  });

  await sharp({
    create: {
      width: totalW,
      height: totalH,
      channels: 4,
      background: { r: 14, g: 15, b: 20, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ palette: true, quality: 92 })
    .toFile(params.outFile);

  return { written: true, cellCount: validCells.length };
}
