#!/usr/bin/env node
/**
 * PixelForge-inspired V3 Sprite Refinement & QA Pipeline (Zero external deps).
 * Reads V3 64x96 PNGs from _art_review/v3/ and outputs non-destructive
 * refined 64x96 PNGs + 4x comparison contact sheet to _art_review/v3_refined/.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PixelCanvas, SHARED_COLORS, encodePng } from './pixelSpriteBuilder.mjs';

const V3_DIR = path.resolve('src/assets/avatars/_art_review/v3');
const OUT_DIR = path.resolve('src/assets/avatars/_art_review/v3_refined');

const CHARACTERS = [
  { id: 'luffy', file: 'luffy_v3.png', maxColors: 24 },
  { id: 'zoro', file: 'zoro_v3.png', maxColors: 26 },
  { id: 'naruto', file: 'naruto_v3.png', maxColors: 24 },
  { id: 'sasuke', file: 'sasuke_v3.png', maxColors: 24 },
  { id: 'goku', file: 'goku_v3.png', maxColors: 24 },
  { id: 'vegeta', file: 'vegeta_v3.png', maxColors: 24 },
];

/* ----------------------------- PNG DECODER ----------------------------- */
function decodePng(buf) {
  let off = 8;
  let w = 0;
  let h = 0;
  let colorType = 6;
  const idats = [];

  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idats.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }

  const raw = zlib.inflateSync(Buffer.concat(idats));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 4;
  const stride = w * bpp;
  const out = new Uint8Array(w * h * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);

  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  for (let y = 0; y < h; y += 1) {
    const ft = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const x = raw[y * (stride + 1) + 1 + i];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      cur[i] =
        (ft === 0
          ? x
          : ft === 1
            ? x + a
            : ft === 2
              ? x + b
              : ft === 3
                ? x + ((a + b) >> 1)
                : x + paeth(a, b, c)) & 0xff;
    }
    for (let x = 0; x < w; x += 1) {
      const di = (y * w + x) * 4;
      const si = x * bpp;
      out[di] = cur[si];
      out[di + 1] = cur[si + 1];
      out[di + 2] = cur[si + 2];
      out[di + 3] = bpp === 4 ? cur[si + 3] : 255;
    }
    prev.set(cur);
  }

  const canvas = new PixelCanvas(w, h);
  canvas.data.set(out);
  return canvas;
}

/* ----------------------------- COLOR & PIXELFORGE HELPERS ----------------------------- */
function redmeanDistSq(c1, c2) {
  const rmean = (c1[0] + c2[0]) * 0.5;
  const dr = c1[0] - c2[0];
  const dg = c1[1] - c2[1];
  const db = c1[2] - c2[2];
  return (
    (2 + rmean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rmean) / 256) * db * db
  );
}

function luma(c) {
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Applies PixelForge hue-shift discipline to a quantized palette color:
 * - Very dark colors snap toward crisp tower ink (#080B16)
 * - Shadows cool slightly toward blue/purple
 * - Highlights warm slightly toward cream/yellow
 */
function applyHueShiftPolish(rgb) {
  const y = luma(rgb);
  if (y < 28) {
    return [SHARED_COLORS.ink[0], SHARED_COLORS.ink[1], SHARED_COLORS.ink[2]];
  }
  if (y > 242 && Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]) < 18) {
    return [SHARED_COLORS.white[0], SHARED_COLORS.white[1], SHARED_COLORS.white[2]];
  }
  let [r, g, b] = rgb;
  if (y < 85) {
    // Cool shadow nudge (blue/purple)
    r = clampByte(r * 0.96);
    g = clampByte(g * 0.96);
    b = clampByte(b + 5);
  } else if (y > 195) {
    // Warm highlight nudge (cream/yellow)
    r = clampByte(r + 4);
    g = clampByte(g + 2);
    b = clampByte(b * 0.97);
  }
  return [r, g, b];
}

/**
 * Weighted k-means quantization in perceptual Redmean space with locked
 * ink (#080B16) and white (#FFFDF7) anchors.
 */
function quantizeToCoherentPalette(canvas, maxColors) {
  const { width, height, data } = canvas;
  const colorCounts = new Map();

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    colorCounts.set(key, (colorCounts.get(key) || 0) + 1);
  }

  const samples = [];
  for (const [key, count] of colorCounts.entries()) {
    const r = (key >> 16) & 0xff;
    const g = (key >> 8) & 0xff;
    const b = key & 0xff;
    const lum = luma([r, g, b]);
    if (lum < 28) continue; // locked to ink
    if (lum > 242 && Math.max(r, g, b) - Math.min(r, g, b) < 18) continue; // locked to white
    samples.push({ rgb: [r, g, b], weight: count });
  }

  // Farthest-point seeding for deterministic, well-spread initial centroids
  const k = Math.max(4, maxColors - 2);
  const centroids = [];
  if (samples.length > 0) {
    // Start with highest-weight sample
    samples.sort((a, b) => b.weight - a.weight);
    centroids.push([...samples[0].rgb]);

    while (centroids.length < k && centroids.length < samples.length) {
      let bestSample = null;
      let bestScore = -1;
      for (const s of samples) {
        let minD = Infinity;
        for (const c of centroids) {
          const d = redmeanDistSq(s.rgb, c);
          if (d < minD) minD = d;
        }
        const score = minD * Math.sqrt(s.weight);
        if (score > bestScore) {
          bestScore = score;
          bestSample = s;
        }
      }
      if (!bestSample) break;
      centroids.push([...bestSample.rgb]);
    }
  }

  // 10 iterations of weighted k-means
  for (let iter = 0; iter < 10; iter += 1) {
    const sums = centroids.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let ci = 0; ci < centroids.length; ci += 1) {
        const d = redmeanDistSq(s.rgb, centroids[ci]);
        if (d < bestD) {
          bestD = d;
          bestIdx = ci;
        }
      }
      sums[bestIdx][0] += s.rgb[0] * s.weight;
      sums[bestIdx][1] += s.rgb[1] * s.weight;
      sums[bestIdx][2] += s.rgb[2] * s.weight;
      sums[bestIdx][3] += s.weight;
    }
    for (let ci = 0; ci < centroids.length; ci += 1) {
      if (sums[ci][3] > 0) {
        centroids[ci] = [
          Math.round(sums[ci][0] / sums[ci][3]),
          Math.round(sums[ci][1] / sums[ci][3]),
          Math.round(sums[ci][2] / sums[ci][3]),
        ];
      }
    }
  }

  // Deduplicate any centroids that converged within tol <= 14
  const polished = [
    [SHARED_COLORS.ink[0], SHARED_COLORS.ink[1], SHARED_COLORS.ink[2]],
    [SHARED_COLORS.white[0], SHARED_COLORS.white[1], SHARED_COLORS.white[2]],
  ];
  for (const c of centroids) {
    const p = applyHueShiftPolish(c);
    if (!polished.some((e) => redmeanDistSq(e, p) < 196)) {
      polished.push(p);
    }
  }

  const out = new PixelCanvas(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const px = canvas.getPixel(x, y);
      if (px[3] < 128) continue;
      let best = polished[0];
      let bestD = Infinity;
      for (const p of polished) {
        const d = redmeanDistSq(px, p);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      out.setPixel(x, y, [best[0], best[1], best[2], 255]);
    }
  }
  return out;
}

/**
 * Removes isolated 1px interior salt-and-pepper noise where a pixel differs
 * from all 4 cardinal neighbors and >= 3 neighbors share the same color
 * (while preserving high-contrast intentional details like eyes/scars).
 */
function cleanMicroNoiseClusters(canvas) {
  const { width, height } = canvas;
  const out = new PixelCanvas(width, height);
  out.data.set(canvas.data);

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const c = canvas.getPixel(x, y);
      if (c[3] === 0) continue;
      // Preserve crisp ink & pure white eye highlights
      if (luma(c) < 30 || luma(c) > 240) continue;

      const neighbors = [
        canvas.getPixel(x - 1, y),
        canvas.getPixel(x + 1, y),
        canvas.getPixel(x, y - 1),
        canvas.getPixel(x, y + 1),
      ];
      if (neighbors.some((n) => n[3] === 0)) continue; // don't touch outer edge

      const sameAsSelf = neighbors.filter((n) => redmeanDistSq(n, c) === 0).length;
      if (sameAsSelf > 0) continue;

      // Count majority neighbor color
      const freq = new Map();
      for (const n of neighbors) {
        const k = `${n[0]},${n[1]},${n[2]}`;
        freq.set(k, (freq.get(k) || 0) + 1);
      }
      for (const [k, count] of freq.entries()) {
        if (count >= 3) {
          const [r, g, b] = k.split(',').map(Number);
          if (redmeanDistSq(c, [r, g, b]) < 2200) {
            out.setPixel(x, y, [r, g, b, 255]);
          }
          break;
        }
      }
    }
  }
  return out;
}

/**
 * PixelForge QA Audit: anti-aliasing, orphan pixels, color count, margin clipping.
 */
function auditSprite(canvas) {
  const { width, height, data } = canvas;
  let semiAlpha = 0;
  let opaque = 0;
  let orphans = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  const colors = new Set();

  const isOp = (x, y) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a > 0 && a < 255) semiAlpha += 1;
      if (a > 0) {
        opaque += 1;
        colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (!isOp(x - 1, y) && !isOp(x + 1, y) && !isOp(x, y - 1) && !isOp(x, y + 1)) {
          orphans += 1;
        }
      }
    }
  }

  return {
    opaque,
    semiAlpha,
    orphans,
    colors: colors.size,
    clipped: minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1,
  };
}

function blitScaledNearest(src, dest, destX, destY, scale) {
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const px = src.getPixel(x, y);
      if (px[3] === 0) continue;
      dest.rect(destX + x * scale, destY + y * scale, scale, scale, px);
    }
  }
}

/* ----------------------------- MAIN PIPELINE ----------------------------- */
fs.mkdirSync(OUT_DIR, { recursive: true });

const SCALE = 3;
const CELL_W = 64 * SCALE;
const CELL_H = 96 * SCALE;
const PAD = 12;
const sheet = new PixelCanvas(
  PAD + CHARACTERS.length * (CELL_W + PAD),
  PAD + 2 * (CELL_H + PAD)
);
// Subtle dark slate background for clean visual inspection
sheet.rect(0, 0, sheet.width, sheet.height, [24, 28, 44, 255]);

for (let idx = 0; idx < CHARACTERS.length; idx += 1) {
  const char = CHARACTERS[idx];
  const srcBuf = fs.readFileSync(path.join(V3_DIR, char.file));
  const orig = decodePng(srcBuf);
  const origAudit = auditSprite(orig);

  const quantized = quantizeToCoherentPalette(orig, char.maxColors);
  const refined = cleanMicroNoiseClusters(quantized);
  const refinedAudit = auditSprite(refined);

  const outFile = `${char.id}_v3_refined.png`;
  fs.writeFileSync(path.join(OUT_DIR, outFile), encodePng(refined));

  const cx = PAD + idx * (CELL_W + PAD);
  blitScaledNearest(orig, sheet, cx, PAD, SCALE);
  blitScaledNearest(refined, sheet, cx, PAD + CELL_H + PAD, SCALE);

  console.log(
    `${char.id}: V3(colors=${origAudit.colors}, semiAA=${origAudit.semiAlpha}, orphans=${origAudit.orphans}) -> ` +
      `Refined(colors=${refinedAudit.colors}, semiAA=${refinedAudit.semiAlpha}, orphans=${refinedAudit.orphans}, clipped=${refinedAudit.clipped})`
  );
}

fs.writeFileSync(
  path.join(OUT_DIR, 'contact_sheet_v3_vs_refined.png'),
  encodePng(sheet)
);
console.log('Contact sheet written to:', path.join(OUT_DIR, 'contact_sheet_v3_vs_refined.png'));
