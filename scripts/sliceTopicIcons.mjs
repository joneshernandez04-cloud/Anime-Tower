#!/usr/bin/env node
/**
 * Slices 5x4 pixel-art topic icon sprite sheets into individual 48x48 RGBA
 * PNG icons in src/assets/topics/<topic_id>.png:
 *  1. Splits each sheet into 5 columns x 4 rows with an 8px inner margin
 *     to discard any grid divider lines.
 *  2. Flood-fills outer white/near-white background from cell edges + strips
 *     residual anti-aliased white halos touching transparency.
 *  3. Crops the tight opaque bounding box and downscales via nearest-neighbor
 *     (aspect-preserved) to 48x48 RGBA centered with a 2px margin.
 *  4. Removes isolated 4-way orphan pixels.
 *
 * Usage:
 *   node scripts/sliceTopicIcons.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PixelCanvas, encodePng } from '../src/assets/avatars/_shared/pixelSpriteBuilder.mjs';

const TARGET_SIZE = 48;
const TARGET_MARGIN = 2;
const CELL_TRIM_PX = 8;

const FRANCHISE_IDS = [
  // Row 1
  'naruto',
  'one-piece',
  'dragon-ball',
  'bleach',
  'attack-on-titan',
  // Row 2
  'demon-slayer',
  'jujutsu-kaisen',
  'my-hero-academia',
  'hunter-x-hunter',
  'fullmetal-alchemist',
  // Row 3
  'one-punch-man',
  'haikyuu',
  'blue-lock',
  'chainsaw-man',
  'frieren',
  // Row 4
  'black-clover',
  'jojos-bizarre-adventure',
];

const CATEGORY_IDS = [
  // Row 1
  'shonen',
  'seinen',
  'isekai',
  'romance',
  'deportes',
  // Row 2
  'accion-aventura',
  'fantasia',
  'ciencia-ficcion',
  'terror-sobrenatural',
  'misterio-psicologico',
  // Row 3
  'comedia',
  'slice-of-life',
  'personajes',
  'antagonistas',
  'protagonistas',
  // Row 4
  'poderes-habilidades',
  'organizaciones-grupos',
  'cultura-general',
  'manga-adaptaciones',
];

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngBuffer(buf, label = 'input') {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i += 1) {
    if (buf[i] !== sig[i]) throw new Error(`Invalid PNG signature: ${label}`);
  }
  let off = 8;
  let w = 0;
  let h = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format (${bitDepth}-bit type ${colorType}) in ${label}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(w * h * 4);

  let prevRow = Buffer.alloc(stride);
  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const row = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const val = raw[rowStart + 1 + x];
      const left = x >= bpp ? row[x - bpp] : 0;
      const up = prevRow[x];
      const upLeft = x >= bpp ? prevRow[x - bpp] : 0;
      if (filter === 0) row[x] = val;
      else if (filter === 1) row[x] = (val + left) & 0xff;
      else if (filter === 2) row[x] = (val + up) & 0xff;
      else if (filter === 3) row[x] = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) row[x] = (val + paeth(left, up, upLeft)) & 0xff;
      else throw new Error(`Unsupported PNG filter ${filter}`);
    }
    for (let x = 0; x < w; x += 1) {
      const si = x * bpp;
      const di = (y * w + x) * 4;
      out[di] = row[si];
      out[di + 1] = row[si + 1];
      out[di + 2] = row[si + 2];
      out[di + 3] = bpp === 4 ? row[si + 3] : 255;
    }
    prevRow = row;
  }
  return { width: w, height: h, data: out };
}

function isNearWhite(r, g, b, threshold = 228, maxSat = 32) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return r >= threshold && g >= threshold && b >= threshold && max - min <= maxSat;
}

function getLuma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function clearEnclosedWhiteHoles(buf, w, h) {
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);

  for (let sy = 0; sy < h; sy += 1) {
    for (let sx = 0; sx < w; sx += 1) {
      const startIdx = sy * w + sx;
      if (visited[startIdx]) continue;
      const sdi = startIdx * 4;
      if (buf[sdi + 3] === 0) continue;
      if (!isNearWhite(buf[sdi], buf[sdi + 1], buf[sdi + 2], 224, 26)) continue;

      let head = 0;
      let tail = 0;
      visited[startIdx] = 1;
      queue[tail++] = startIdx;
      const region = [];
      let touchesImageEdge = false;
      let boundaryCount = 0;
      let darkOutlineCount = 0;

      while (head < tail) {
        const idx = queue[head++];
        region.push(idx);
        const x = idx % w;
        const y = (idx - x) / w;
        for (const [nx, ny] of [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ]) {
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) {
            touchesImageEdge = true;
            continue;
          }
          const nIdx = ny * w + nx;
          const ndi = nIdx * 4;
          if (buf[ndi + 3] === 0) continue;
          if (isNearWhite(buf[ndi], buf[ndi + 1], buf[ndi + 2], 224, 26)) {
            if (!visited[nIdx]) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          } else {
            boundaryCount += 1;
            if (getLuma(buf[ndi], buf[ndi + 1], buf[ndi + 2]) < 115) {
              darkOutlineCount += 1;
            }
          }
        }
      }

      if (touchesImageEdge || region.length < 3 || boundaryCount === 0) continue;
      if (darkOutlineCount / boundaryCount >= 0.55) {
        for (const idx of region) buf[idx * 4 + 3] = 0;
      }
    }
  }
}

function processCell(sheet, x0, y0, w, h) {
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const srcRow = ((y0 + y) * sheet.width + x0) * 4;
    sheet.data.copy(buf, y * w * 4, srcRow, srcRow + w * 4);
  }

  // 1. Flood-fill background from all 4 borders
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryEnqueue = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = y * w + x;
    if (visited[idx]) return;
    const di = idx * 4;
    const a = buf[di + 3];
    if (a < 128 || isNearWhite(buf[di], buf[di + 1], buf[di + 2])) {
      visited[idx] = 1;
      buf[di + 3] = 0;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x += 1) {
    tryEnqueue(x, 0);
    tryEnqueue(x, h - 1);
  }
  for (let y = 1; y < h - 1; y += 1) {
    tryEnqueue(0, y);
    tryEnqueue(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    tryEnqueue(x - 1, y);
    tryEnqueue(x + 1, y);
    tryEnqueue(x, y - 1);
    tryEnqueue(x, y + 1);
  }

  // 2. Clear enclosed background holes trapped by dark outlines
  clearEnclosedWhiteHoles(buf, w, h);

  // 3. Strip 2 passes of light-grey/white halo pixels touching alpha=0
  for (let pass = 0; pass < 2; pass += 1) {
    const toClear = [];
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = y * w + x;
        const di = idx * 4;
        if (buf[di + 3] === 0) continue;
        if (!isNearWhite(buf[di], buf[di + 1], buf[di + 2], 195, 34)) continue;
        const touchesTransparent =
          x === 0 ||
          x === w - 1 ||
          y === 0 ||
          y === h - 1 ||
          buf[((y - 1) * w + x) * 4 + 3] === 0 ||
          buf[((y + 1) * w + x) * 4 + 3] === 0 ||
          buf[(y * w + (x - 1)) * 4 + 3] === 0 ||
          buf[(y * w + (x + 1)) * 4 + 3] === 0;
        if (touchesTransparent) toClear.push(di);
      }
    }
    for (const di of toClear) buf[di + 3] = 0;
  }

  // 3. Binary alpha & bounding box
  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const di = (y * w + x) * 4;
      if (buf[di + 3] >= 128) {
        buf[di + 3] = 255;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      } else {
        buf[di + 3] = 0;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error('Empty icon cell detected after background removal');
  }

  // 4. Nearest-neighbor downscale to TARGET_SIZE x TARGET_SIZE with TARGET_MARGIN
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const maxInner = TARGET_SIZE - TARGET_MARGIN * 2;
  const scale = Math.min(maxInner / cropW, maxInner / cropH);
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));
  const offsetX = Math.floor((TARGET_SIZE - outW) / 2);
  const offsetY = Math.floor((TARGET_SIZE - outH) / 2);

  const canvas = new PixelCanvas(TARGET_SIZE, TARGET_SIZE);
  for (let dy = 0; dy < outH; dy += 1) {
    const sy = minY + Math.min(cropH - 1, Math.floor(((dy + 0.5) * cropH) / outH));
    for (let dx = 0; dx < outW; dx += 1) {
      const sx = minX + Math.min(cropW - 1, Math.floor(((dx + 0.5) * cropW) / outW));
      const si = (sy * w + sx) * 4;
      if (buf[si + 3] === 255) {
        canvas.setPixel(offsetX + dx, offsetY + dy, [
          buf[si],
          buf[si + 1],
          buf[si + 2],
          255,
        ]);
      }
    }
  }

  // 5. Remove isolated 4-way orphan pixels
  const toErase = [];
  for (let y = 0; y < TARGET_SIZE; y += 1) {
    for (let x = 0; x < TARGET_SIZE; x += 1) {
      const idx = (y * TARGET_SIZE + x) * 4;
      if (canvas.data[idx + 3] === 0) continue;
      const hasNeighbor =
        (x > 0 && canvas.data[(y * TARGET_SIZE + (x - 1)) * 4 + 3] > 0) ||
        (x < TARGET_SIZE - 1 && canvas.data[(y * TARGET_SIZE + (x + 1)) * 4 + 3] > 0) ||
        (y > 0 && canvas.data[((y - 1) * TARGET_SIZE + x) * 4 + 3] > 0) ||
        (y < TARGET_SIZE - 1 && canvas.data[((y + 1) * TARGET_SIZE + x) * 4 + 3] > 0);
      if (!hasNeighbor) toErase.push([x, y]);
    }
  }
  for (const [x, y] of toErase) {
    canvas.setPixel(x, y, [0, 0, 0, 0]);
  }

  return canvas;
}

function findSheetFile(preferredBase) {
  const candidates = [
    path.join('tmp-topics', `${preferredBase}.png`),
    path.join('tmp-topics', `tmp-topics${preferredBase}.png.png`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Sheet not found for ${preferredBase} in tmp-topics/`);
}

function sliceSheet(sheetPath, ids, outDir) {
  const sheet = decodePngBuffer(fs.readFileSync(sheetPath), sheetPath);
  const cols = 5;
  const rows = 4;
  const cellW = sheet.width / cols;
  const cellH = sheet.height / rows;

  ids.forEach((topicId, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = Math.round(col * cellW) + CELL_TRIM_PX;
    const y0 = Math.round(row * cellH) + CELL_TRIM_PX;
    const x1 = Math.round((col + 1) * cellW) - CELL_TRIM_PX;
    const y1 = Math.round((row + 1) * cellH) - CELL_TRIM_PX;
    const canvas = processCell(sheet, x0, y0, x1 - x0, y1 - y0);
    const outPath = path.join(outDir, `${topicId}.png`);
    fs.writeFileSync(outPath, encodePng(canvas));
  });
}

const outDir = path.resolve('src/assets/topics');
fs.mkdirSync(outDir, { recursive: true });

const franchisesPath = findSheetFile('franchises-sheet');
const categoriesPath = findSheetFile('categories-sheet');

sliceSheet(franchisesPath, FRANCHISE_IDS, outDir);
sliceSheet(categoriesPath, CATEGORY_IDS, outDir);

console.log(
  `Sliced ${FRANCHISE_IDS.length} franchises + ${CATEGORY_IDS.length} categories (${TARGET_SIZE}x${TARGET_SIZE} RGBA) -> ${outDir}`
);
