#!/usr/bin/env node
/**
 * Shared utilities for V3.1 animation pilot builders (Batch 2I).
 * Zero external dependencies — deterministic 64x96 RGBA PNG decoding,
 * region blitting, VFX helpers, contact sheet rendering, and QA audit.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  PixelCanvas,
  encodePng,
  FRAME_W,
  FRAME_H,
  ANCHOR_X,
  ANCHOR_Y,
} from './pixelSpriteBuilder.mjs';

export { PixelCanvas, encodePng, FRAME_W, FRAME_H, ANCHOR_X, ANCHOR_Y };

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePngToCanvas(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i += 1) {
    if (buf[i] !== sig[i]) throw new Error(`Invalid PNG signature: ${filePath}`);
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Expected 8-bit RGB/RGBA PNG, got ${bitDepth}-bit type ${colorType}`);
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  const canvas = new PixelCanvas(width, height);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i += 1) {
      const val = raw[rowStart + i];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      cur[i] = recon;
    }
    for (let x = 0; x < width; x += 1) {
      const di = (y * width + x) * 4;
      const si = x * bpp;
      canvas.data[di] = cur[si];
      canvas.data[di + 1] = cur[si + 1];
      canvas.data[di + 2] = cur[si + 2];
      canvas.data[di + 3] = bpp === 4 ? cur[si + 3] : 255;
    }
    prev.set(cur);
  }

  return canvas;
}

export function extractLayer(src, predicate) {
  const layer = new PixelCanvas(src.width, src.height);
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const px = src.getPixel(x, y);
      if (px[3] > 0 && predicate(x, y, px)) {
        layer.setPixel(x, y, px);
      }
    }
  }
  return layer;
}

export function blitLayer(src, dst, dx = 0, dy = 0) {
  const ix = Math.round(dx);
  const iy = Math.round(dy);
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const px = src.getPixel(x, y);
      if (px[3] > 0) {
        dst.setPixel(x + ix, y + iy, px);
      }
    }
  }
}

export function blitTransformed(
  src,
  dst,
  { pivotX = 32, pivotY = 70, scaleX = 1, scaleY = 1, dx = 0, dy = 0 } = {}
) {
  for (let y = 0; y < dst.height; y += 1) {
    for (let x = 0; x < dst.width; x += 1) {
      const sx = Math.round((x - dx - pivotX) / scaleX + pivotX);
      const sy = Math.round((y - dy - pivotY) / scaleY + pivotY);
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const px = src.getPixel(sx, sy);
      if (px[3] > 0) {
        dst.setPixel(x, y, px);
      }
    }
  }
}

export function drawDustPuffs(
  canvas,
  cx = 32,
  groundY = 90,
  spread = 11,
  light = [225, 233, 246, 200],
  mid = [155, 168, 192, 155]
) {
  canvas.ellipse(cx - spread, groundY - 1, 3.2, 1.8, mid);
  canvas.ellipse(cx - spread - 1, groundY - 2, 2.0, 1.2, light);
  canvas.ellipse(cx + spread, groundY - 1, 3.2, 1.8, mid);
  canvas.ellipse(cx + spread + 1, groundY - 2, 2.0, 1.2, light);
}

export function drawAuraPlume(
  canvas,
  cx,
  cy,
  rx,
  ry,
  outerRgba,
  innerRgba,
  sparks = []
) {
  canvas.ellipse(cx, cy, rx, ry, outerRgba);
  canvas.ellipse(cx, cy + 1, Math.max(1, rx * 0.62), Math.max(1, ry * 0.65), innerRgba);
  for (const [sx, sy, col] of sparks) {
    canvas.setPixel(sx, sy, col);
    canvas.setPixel(sx, sy - 1, col);
  }
}

export function removeOrphanPixels(canvas) {
  const { width, height, data } = canvas;
  const copy = new Uint8Array(data);
  const isOp = (x, y) =>
    x >= 0 && y >= 0 && x < width && y < height && copy[(y * width + x) * 4 + 3] > 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (copy[i + 3] === 0) continue;
      if (!isOp(x - 1, y) && !isOp(x + 1, y) && !isOp(x, y - 1) && !isOp(x, y + 1)) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
      }
    }
  }
}

export function auditFrame(canvas) {
  const { width, height, data } = canvas;
  let semiAlpha = 0;
  let opaque = 0;
  let orphans = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  const isOp = (x, y) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 0 && a < 255) semiAlpha += 1;
      if (a > 0) {
        opaque += 1;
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
    width,
    height,
    opaque,
    semiAlpha,
    orphans,
    bounds: { minX, maxX, minY, maxY },
    clipped: minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1,
  };
}

export function writePilotOutputs({
  character,
  version,
  refPath,
  outDir,
  animations, // { idle: { fps, loop, frames: [{ canvas, durationMs, description }] }, ... }
}) {
  const framesDir = path.join(outDir, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });

  const ORDER = ['idle', 'climb', 'land', 'victory'];
  const COLS = 8;
  const ROWS = 4;
  const sheet = new PixelCanvas(FRAME_W * COLS, FRAME_H * ROWS);

  const metaAnims = {};
  const qaFrames = [];
  let badDimensions = 0;
  let totalOrphans = 0;
  let clippedCount = 0;

  ORDER.forEach((animName, rowIdx) => {
    const spec = animations[animName];
    const totalMs = spec.frames.reduce((acc, f) => acc + f.durationMs, 0);
    const metaFrames = [];

    spec.frames.forEach((fr, colIdx) => {
      removeOrphanPixels(fr.canvas);
      const fname = `${animName}_${String(colIdx + 1).padStart(2, '0')}.png`;
      fs.writeFileSync(path.join(framesDir, fname), encodePng(fr.canvas));
      fr.canvas.blitTo(sheet, colIdx * FRAME_W, rowIdx * FRAME_H);

      const qa = auditFrame(fr.canvas);
      if (qa.width !== FRAME_W || qa.height !== FRAME_H) badDimensions += 1;
      totalOrphans += qa.orphans;
      if (qa.clipped) clippedCount += 1;

      qaFrames.push({
        animation: animName,
        index: colIdx,
        file: `frames/${fname}`,
        ...qa,
      });

      metaFrames.push({
        index: colIdx,
        file: `frames/${fname}`,
        durationMs: fr.durationMs,
        description: fr.description,
      });
    });

    metaAnims[animName] = {
      row: rowIdx,
      frameCount: spec.frames.length,
      fps: spec.fps,
      durationMs: totalMs,
      loop: spec.loop,
      ...(spec.footLiftNativePx ? { footLiftNativePx: spec.footLiftNativePx } : {}),
      frames: metaFrames,
    };
  });

  // Render 3x contact sheet with baseline guide at y=91
  const scale = 3;
  const pad = 8;
  const cellW = FRAME_W * scale;
  const cellH = FRAME_H * scale;
  const contact = new PixelCanvas(
    pad + COLS * (cellW + pad),
    pad + ROWS * (cellH + pad)
  );
  contact.rect(0, 0, contact.width, contact.height, [20, 24, 38, 255]);

  ORDER.forEach((animName, rowIdx) => {
    const spec = animations[animName];
    const cy = pad + rowIdx * (cellH + pad);
    spec.frames.forEach((fr, colIdx) => {
      const cx = pad + colIdx * (cellW + pad);
      contact.rect(cx, cy, cellW, cellH, [30, 36, 54, 255]);
      // Baseline guide at y = 91
      contact.rect(cx, cy + ANCHOR_Y * scale, cellW, 1, [52, 211, 153, 140]);
      for (let y = 0; y < FRAME_H; y += 1) {
        for (let x = 0; x < FRAME_W; x += 1) {
          const px = fr.canvas.getPixel(x, y);
          if (px[3] > 0) {
            contact.rect(cx + x * scale, cy + y * scale, scale, scale, px);
          }
        }
      }
    });
  });

  const metadata = {
    character,
    version,
    reference: refPath,
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    anchor: { x: ANCHOR_X, y: ANCHOR_Y },
    sheetColumns: COLS,
    sheetRows: ROWS,
    animations: metaAnims,
  };

  const qaReport = {
    character,
    version,
    totalFrames: qaFrames.length,
    badDimensions,
    totalOrphans,
    clippedCount,
    passedMechanicalQa: badDimensions === 0 && totalOrphans === 0 && clippedCount === 0,
    frames: qaFrames,
  };

  fs.writeFileSync(path.join(outDir, 'spritesheet.png'), encodePng(sheet));
  fs.writeFileSync(path.join(outDir, 'contact_sheet.png'), encodePng(contact));
  fs.writeFileSync(
    path.join(outDir, 'metadata.json'),
    JSON.stringify(metadata, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(outDir, 'qa_report.json'),
    JSON.stringify(qaReport, null, 2) + '\n',
    'utf8'
  );

  return { metadata, qaReport };
}
