#!/usr/bin/env node
/**
 * Post-processes a native 64x64 RGBA avatar portrait from PixelLab MCP
 * without rescaling:
 *  - Enforces binary alpha (0 or 255)
 *  - Strips residual white/near-white exterior halos touching alpha=0
 *  - Removes isolated 4-way orphan pixels
 *  - Centers the opaque bounding box inside 64x64 without clipping
 *
 * Usage:
 *   node scripts/processAvatarPortrait.mjs <inputPngPathOrUrl> <avatarId>
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PixelCanvas, encodePng } from '../src/assets/avatars/_shared/pixelSpriteBuilder.mjs';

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
    throw new Error(`Unsupported PNG format (${bitDepth}-bit type ${colorType})`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const scan = Buffer.alloc(w * h * bpp);

  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)];
    const r = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const prev = y > 0 ? scan.subarray((y - 1) * stride, y * stride) : null;
    const dst = scan.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i += 1) {
      const a = i >= bpp ? dst[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      const pred =
        f === 1
          ? a
          : f === 2
            ? b
            : f === 3
              ? Math.floor((a + b) / 2)
              : f === 4
                ? paeth(a, b, c)
                : 0;
      dst[i] = (r[i] + pred) & 255;
    }
  }

  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    const s = i * bpp;
    const d = i * 4;
    rgba[d] = scan[s];
    rgba[d + 1] = scan[s + 1];
    rgba[d + 2] = scan[s + 2];
    rgba[d + 3] = bpp === 4 ? scan[s + 3] : 255;
  }
  return { w, h, rgba };
}

function processNative64(w, h, rgba) {
  if (w !== 64 || h !== 64) {
    throw new Error(
      `Expected native 64x64 portrait without rescaling, received ${w}x${h}.`
    );
  }

  // 1. Binary alpha hardening
  for (let i = 0; i < w * h; i += 1) {
    rgba[i * 4 + 3] = rgba[i * 4 + 3] >= 128 ? 255 : 0;
  }

  // 2. Clean residual white/near-white fringe touching transparent exterior
  const clearIdx = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const idx = i * 4;
      if (rgba[idx + 3] === 0) continue;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (minC >= 228 && maxC - minC <= 20) {
        const touchesZero =
          x === 0 ||
          x === w - 1 ||
          y === 0 ||
          y === h - 1 ||
          rgba[(i - 1) * 4 + 3] === 0 ||
          rgba[(i + 1) * 4 + 3] === 0 ||
          rgba[(i - w) * 4 + 3] === 0 ||
          rgba[(i + w) * 4 + 3] === 0;
        if (touchesZero) clearIdx.push(idx);
      }
    }
  }
  for (const idx of clearIdx) rgba[idx + 3] = 0;

  // 3. Remove isolated 4-way orphan pixels
  const orphanIdx = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      const idx = i * 4;
      if (rgba[idx + 3] === 0) continue;
      const neighbors =
        (x > 0 && rgba[(i - 1) * 4 + 3] > 0 ? 1 : 0) +
        (x < w - 1 && rgba[(i + 1) * 4 + 3] > 0 ? 1 : 0) +
        (y > 0 && rgba[(i - w) * 4 + 3] > 0 ? 1 : 0) +
        (y < h - 1 && rgba[(i + w) * 4 + 3] > 0 ? 1 : 0);
      if (neighbors === 0) orphanIdx.push(idx);
    }
  }
  for (const idx of orphanIdx) rgba[idx + 3] = 0;

  // 4. Center opaque bounding box inside 64x64 without rescaling or clipping
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (rgba[(y * w + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error('Portrait image has no opaque pixels after cleanup.');
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const offX = Math.floor((64 - cropW) / 2);
  const offY = Math.floor((64 - cropH) / 2);

  const out = new PixelCanvas(64, 64);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const idx = (y * w + x) * 4;
      if (rgba[idx + 3] > 0) {
        out.setPixel(offX + (x - minX), offY + (y - minY), [
          rgba[idx],
          rgba[idx + 1],
          rgba[idx + 2],
          255,
        ]);
      }
    }
  }

  return { out, cropW, cropH, offX, offY };
}

async function main() {
  const [inputArg, avatarId] = process.argv.slice(2);
  if (!inputArg || !avatarId) {
    console.error(
      'Usage: node scripts/processAvatarPortrait.mjs <inputPngPathOrUrl> <avatarId>'
    );
    process.exit(1);
  }

  let buf;
  if (/^https?:\/\//i.test(inputArg)) {
    const res = await fetch(inputArg);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${inputArg}: HTTP ${res.status}`);
    }
    buf = Buffer.from(await res.arrayBuffer());
  } else {
    buf = fs.readFileSync(path.resolve(inputArg));
  }

  const { w, h, rgba } = decodePngBuffer(buf, inputArg);
  const { out, cropW, cropH, offX, offY } = processNative64(w, h, rgba);
  const outPath = path.resolve('src/assets/avatars', avatarId, 'portrait.png');
  fs.writeFileSync(outPath, encodePng(out));
  console.log(
    `Processed ${avatarId}: native ${w}x${h}, bbox ${cropW}x${cropH} centered at (${offX},${offY}) -> ${outPath}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
