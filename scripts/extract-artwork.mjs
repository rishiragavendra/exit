#!/usr/bin/env node
// Crops the original generated artwork (both themes) out of the two concept boards embedded in the
// blueprint PDF and writes optimized WebP files to packages/ui/assets/{obsidian,lunar}/.
//
// Usage: node scripts/extract-artwork.mjs <board-01.png> <board-02.png>
// (board PNGs come from: pdfimages -png -f 8 -l 9 EXIT_Lean_30_Hour_Architecture_and_UI_Blueprint.pdf board)
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [board1, board2] = process.argv.slice(2);
if (!board1 || !board2) {
  console.error('usage: node scripts/extract-artwork.mjs <board-01.png> <board-02.png>');
  process.exit(1);
}

// [board, theme, name, left, top, width, height]
const CROPS = [
  [board1, 'obsidian', 'shield-lock', 216, 180, 134, 260],
  [board1, 'obsidian', 'gift', 1190, 112, 112, 92],
  [board1, 'obsidian', 'key', 1376, 98, 128, 104],
  [board1, 'lunar', 'pod-lock', 200, 690, 146, 204],
  [board1, 'lunar', 'gift', 1192, 618, 108, 96],
  [board1, 'lunar', 'key', 1374, 612, 128, 104],
  [board2, 'obsidian', 'shield-ring', 22, 92, 284, 222],
  [board2, 'obsidian', 'shield-small', 680, 118, 86, 108],
  [board2, 'lunar', 'key-stone', 0, 664, 304, 172],
  [board2, 'lunar', 'shield-small', 642, 620, 118, 118],
  [board2, 'lunar', 'shield-check', 1124, 624, 98, 96],
];

for (const [src, theme, name, left, top, width, height] of CROPS) {
  const dir = join(root, 'packages', 'ui', 'assets', theme);
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${name}.webp`);
  await sharp(src).extract({ left, top, width, height }).resize({ width: width * 2, kernel: 'lanczos3' }).webp({ quality: 86 }).toFile(out);
  console.log(`wrote ${theme}/${name}.webp (${width}x${height} @2x)`);
}
