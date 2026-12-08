#!/usr/bin/env node
/**
 * Deterministic 16-Bit Pixel-Art Processor & QA Auditor for Lote T1 (Isolated Prototype)
 * Pure Node.js 22 (zero external dependencies) — enforces PixelForge discipline:
 * - Exact native pixel-art grid resolution (zero mixels vs 64x96 Chibi V3.1 sprites)
 * - Clean border flood-fill chroma keying + de-fringing + hard 1-bit alpha (0 or 255)
 * - Crisp 1px #080B16 outer silhouette outline matching V3.1 characters
 * - Median-cut palette quantization for authentic 16-bit SNES/GBA color clusters
 * - Automated QA audit report (qa_report.json)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// CRC32 table for PNG encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(filePath) {
  const buf = fs.readFileSync(filePath);
  if (!buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error(`Not a valid PNG: ${filePath}`);
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8) {
    throw new Error(`Unsupported bitDepth ${bitDepth} in ${filePath}`);
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 1;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * channels;
  const recon = new Uint8Array(height * stride);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? recon[rowOut + x - channels] : 0;
      const b = y > 0 ? recon[rowOut - stride + x] : 0;
      const c = (x >= channels && y > 0) ? recon[rowOut - stride + x - channels] : 0;
      const val = raw[rowIn + x];
      let out = val;
      if (filter === 1) out = (val + a) & 0xff;
      else if (filter === 2) out = (val + b) & 0xff;
      else if (filter === 3) out = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) out = (val + paethPredictor(a, b, c)) & 0xff;
      recon[rowOut + x] = out;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    if (colorType === 6) {
      rgba[i * 4] = recon[i * 4];
      rgba[i * 4 + 1] = recon[i * 4 + 1];
      rgba[i * 4 + 2] = recon[i * 4 + 2];
      rgba[i * 4 + 3] = recon[i * 4 + 3];
    } else if (colorType === 2) {
      rgba[i * 4] = recon[i * 3];
      rgba[i * 4 + 1] = recon[i * 3 + 1];
      rgba[i * 4 + 2] = recon[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    } else if (colorType === 3 && palette) {
      const idx = recon[i];
      rgba[i * 4] = palette[idx * 3];
      rgba[i * 4 + 1] = palette[idx * 3 + 1];
      rgba[i * 4 + 2] = palette[idx * 3 + 2];
      rgba[i * 4 + 3] = trns && idx < trns.length ? trns[idx] : 255;
    } else {
      const g = recon[i * channels];
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = channels === 2 ? recon[i * channels + 1] : 255;
    }
  }
  return { width, height, rgba };
}

export function encodePng(width, height, rgba) {
  function makeChunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    const srcOff = y * width * 4;
    raw.set(rgba.subarray(srcOff, srcOff + width * 4), y * (width * 4 + 1) + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function isChromaMagenta(r, g, b, strict = false) {
  // Detect pure magenta or near-magenta chroma background
  if (strict) {
    return r >= 180 && b >= 180 && g <= 95 && (r - g) >= 100 && (b - g) >= 100;
  }
  return r >= 135 && b >= 135 && g <= 130 && (r - g) >= 55 && (b - g) >= 55 && Math.abs(r - b) <= 65;
}

function downsampleCrisp(src, targetW, targetH, keyChroma = false) {
  const out = new Uint8Array(targetW * targetH * 4);
  const scaleX = src.width / targetW;
  const scaleY = src.height / targetH;

  for (let y = 0; y < targetH; y += 1) {
    const sy0 = Math.floor(y * scaleY);
    const sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * scaleY));
    for (let x = 0; x < targetW; x += 1) {
      const sx0 = Math.floor(x * scaleX);
      const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * scaleX));

      let total = 0;
      let bgCount = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let fgCount = 0;

      for (let sy = sy0; sy < sy1; sy += 1) {
        for (let sx = sx0; sx < sx1; sx += 1) {
          const i = (sy * src.width + sx) * 4;
          const r = src.rgba[i];
          const g = src.rgba[i + 1];
          const b = src.rgba[i + 2];
          const a = src.rgba[i + 3];
          total += 1;
          if (a < 128 || (keyChroma && isChromaMagenta(r, g, b, false))) {
            bgCount += 1;
          } else {
            rSum += r;
            gSum += g;
            bSum += b;
            fgCount += 1;
          }
        }
      }

      const oi = (y * targetW + x) * 4;
      if (keyChroma && bgCount > total * 0.45) {
        out[oi] = 0;
        out[oi + 1] = 0;
        out[oi + 2] = 0;
        out[oi + 3] = 0;
      } else if (fgCount > 0) {
        out[oi] = Math.round(rSum / fgCount);
        out[oi + 1] = Math.round(gSum / fgCount);
        out[oi + 2] = Math.round(bSum / fgCount);
        out[oi + 3] = 255;
      } else {
        // Fallback center sample
        const cx = Math.min(src.width - 1, Math.floor((sx0 + sx1) / 2));
        const cy = Math.min(src.height - 1, Math.floor((sy0 + sy1) / 2));
        const ci = (cy * src.width + cx) * 4;
        out[oi] = src.rgba[ci];
        out[oi + 1] = src.rgba[ci + 1];
        out[oi + 2] = src.rgba[ci + 2];
        out[oi + 3] = keyChroma ? 0 : 255;
      }
    }
  }
  return { width: targetW, height: targetH, rgba: out };
}

function floodFillRemoveBg(img) {
  const { width, height, rgba } = img;
  const visited = new Uint8Array(width * height);
  const queue = [];

  const tryPush = (x, y) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = y * width + x;
    if (visited[idx]) return;
    const o = idx * 4;
    if (rgba[o + 3] === 0 || isChromaMagenta(rgba[o], rgba[o + 1], rgba[o + 2], false)) {
      visited[idx] = 1;
      queue.push(idx);
    }
  };

  for (let x = 0; x < width; x += 1) {
    tryPush(x, 0);
    tryPush(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    tryPush(0, y);
    tryPush(width - 1, y);
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const o = idx * 4;
    rgba[o] = 0;
    rgba[o + 1] = 0;
    rgba[o + 2] = 0;
    rgba[o + 3] = 0;
    const x = idx % width;
    const y = (idx - x) / width;
    tryPush(x - 1, y);
    tryPush(x + 1, y);
    tryPush(x, y - 1);
    tryPush(x, y + 1);
  }

  // De-fringe: any remaining opaque pixel touching transparent with strong magenta cast becomes transparent
  const toClear = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = y * width + x;
      const o = idx * 4;
      if (rgba[o + 3] === 0) continue;
      const touchesTrans =
        rgba[((y - 1) * width + x) * 4 + 3] === 0 ||
        rgba[((y + 1) * width + x) * 4 + 3] === 0 ||
        rgba[(y * width + (x - 1)) * 4 + 3] === 0 ||
        rgba[(y * width + (x + 1)) * 4 + 3] === 0;
      if (touchesTrans) {
        const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        if (r > g + 35 && b > g + 35) {
          toClear.push(o);
        }
      }
    }
  }
  for (const o of toClear) {
    rgba[o] = 0;
    rgba[o + 1] = 0;
    rgba[o + 2] = 0;
    rgba[o + 3] = 0;
  }
}

function quantizeMedianCut(img, maxColors = 48) {
  const { width, height, rgba } = img;
  const pixels = [];
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    if (rgba[o + 3] === 255) {
      pixels.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
  }
  if (pixels.length === 0) return;

  const boxes = [pixels];
  while (boxes.length < maxColors) {
    let bestIdx = -1;
    let bestRange = -1;
    let bestChan = 0;
    for (let bi = 0; bi < boxes.length; bi += 1) {
      const box = boxes[bi];
      if (box.length < 2) continue;
      let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
      for (const p of box) {
        if (p[0] < rMin) rMin = p[0];
        if (p[0] > rMax) rMax = p[0];
        if (p[1] < gMin) gMin = p[1];
        if (p[1] > gMax) gMax = p[1];
        if (p[2] < bMin) bMin = p[2];
        if (p[2] > bMax) bMax = p[2];
      }
      const rr = rMax - rMin;
      const gr = gMax - gMin;
      const br = bMax - bMin;
      const maxR = Math.max(rr, gr, br);
      if (maxR > bestRange) {
        bestRange = maxR;
        bestIdx = bi;
        bestChan = rr >= gr && rr >= br ? 0 : gr >= br ? 1 : 2;
      }
    }
    if (bestIdx === -1 || bestRange <= 2) break;
    const box = boxes.splice(bestIdx, 1)[0];
    box.sort((a, b) => a[bestChan] - b[bestChan]);
    const mid = box.length >> 1;
    boxes.push(box.slice(0, mid), box.slice(mid));
  }

  const palette = boxes.map((box) => {
    let r = 0, g = 0, b = 0;
    for (const p of box) {
      r += p[0];
      g += p[1];
      b += p[2];
    }
    const n = box.length;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  });

  // Ensure #080B16 ink is always present in palette
  palette.push([8, 11, 22]);

  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    if (rgba[o + 3] !== 255) continue;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    let bestD = Infinity;
    let bestC = palette[0];
    for (const c of palette) {
      const dr = r - c[0];
      const dg = g - c[1];
      const db = b - c[2];
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bestD) {
        bestD = d;
        bestC = c;
      }
    }
    rgba[o] = bestC[0];
    rgba[o + 1] = bestC[1];
    rgba[o + 2] = bestC[2];
  }
}

function addCrispOutline(img, outlineRgb = [8, 11, 22]) {
  const { width, height, rgba } = img;
  const copy = new Uint8Array(rgba);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const o = (y * width + x) * 4;
      if (copy[o + 3] === 255) continue;
      const hasOpaqueNeighbor =
        copy[((y - 1) * width + x) * 4 + 3] === 255 ||
        copy[((y + 1) * width + x) * 4 + 3] === 255 ||
        copy[(y * width + (x - 1)) * 4 + 3] === 255 ||
        copy[(y * width + (x + 1)) * 4 + 3] === 255;
      if (hasOpaqueNeighbor) {
        rgba[o] = outlineRgb[0];
        rgba[o + 1] = outlineRgb[1];
        rgba[o + 2] = outlineRgb[2];
        rgba[o + 3] = 255;
      }
    }
  }
}

function trimWithPadding(img, pad = 4) {
  const { width, height, rgba } = img;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] === 255) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return img;
  const nw = (maxX - minX + 1) + pad * 2;
  const nh = (maxY - minY + 1) + pad * 2;
  const out = new Uint8Array(nw * nh * 4);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const si = (y * width + x) * 4;
      const di = ((y - minY + pad) * nw + (x - minX + pad)) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return { width: nw, height: nh, rgba: out };
}

function auditImage(img, name) {
  const { width, height, rgba } = img;
  let semiTrans = 0;
  let opaque = 0;
  let magentaLeak = 0;
  const colors = new Set();

  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4;
    const a = rgba[o + 3];
    if (a > 0 && a < 255) semiTrans += 1;
    if (a === 255) {
      opaque += 1;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      colors.add((r << 16) | (g << 8) | b);
      if (isChromaMagenta(r, g, b, true)) magentaLeak += 1;
    }
  }

  return {
    asset: name,
    width,
    height,
    opaquePixels: opaque,
    semiTransparentPixels: semiTrans,
    magentaLeakPixels: magentaLeak,
    uniqueColors: colors.size,
    pass: semiTrans === 0 && magentaLeak === 0 && colors.size <= 64,
  };
}

function processAll() {
  const baseDir = import.meta.dirname;
  const jobs = [
    {
      name: 'konoha_tower',
      input: path.join(baseDir, 'konoha/assets/raw_konoha_tower.png'),
      output: path.join(baseDir, 'konoha/assets/konoha_tower.png'),
      targetW: 216,
      targetH: 384,
      keyChroma: true,
      outline: true,
      trim: true,
      maxColors: 44,
    },
    {
      name: 'konoha_backdrop',
      input: path.join(baseDir, 'konoha/assets/raw_konoha_backdrop.png'),
      output: path.join(baseDir, 'konoha/assets/konoha_backdrop.png'),
      targetW: 480,
      targetH: 270,
      keyChroma: false,
      outline: false,
      trim: false,
      maxColors: 40,
    },
    {
      name: 'sunny_tower',
      input: path.join(baseDir, 'sunny/assets/raw_sunny_tower.png'),
      output: path.join(baseDir, 'sunny/assets/sunny_tower.png'),
      targetW: 216,
      targetH: 384,
      keyChroma: true,
      outline: true,
      trim: true,
      maxColors: 44,
    },
  ];

  const reports = [];
  for (const job of jobs) {
    if (!fs.existsSync(job.input)) {
      console.warn(`Skipping missing input: ${job.input}`);
      continue;
    }
    const raw = decodePng(job.input);
    let processed = downsampleCrisp(raw, job.targetW, job.targetH, job.keyChroma);
    if (job.keyChroma) {
      floodFillRemoveBg(processed);
    }
    quantizeMedianCut(processed, job.maxColors);
    if (job.outline) {
      addCrispOutline(processed, [8, 11, 22]);
    }
    if (job.trim) {
      processed = trimWithPadding(processed, 4);
    }
    fs.writeFileSync(job.output, encodePng(processed.width, processed.height, processed.rgba));
    const report = auditImage(processed, job.name);
    reports.push(report);
    console.log('Processed:', JSON.stringify(report));
  }

  fs.writeFileSync(
    path.join(baseDir, 'qa_report.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), reports }, null, 2),
    'utf8'
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  processAll();
}
