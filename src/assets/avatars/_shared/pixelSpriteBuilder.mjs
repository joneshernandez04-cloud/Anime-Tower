#!/usr/bin/env node
/**
 * Shared 16-bit Chibi JRPG Pixel-Art Sprite & PNG Builder for ANIME TOWER.
 * Zero external dependencies — deterministic RGBA PNG output with true alpha transparency.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const FRAME_W = 64;
export const FRAME_H = 96;
export const PORTRAIT_SIZE = 64;
export const SHEET_COLS = 6;
export const SHEET_ROWS = 4;
export const BASE_Y = 32;
export const FOOT_Y = 58 + BASE_Y; // 90 -> sole bottom at y = 91
export const ANCHOR_X = 32;
export const ANCHOR_Y = 91;

export const SHARED_COLORS = {
  ink: [8, 11, 22, 255], // #080B16 tower-consistent crisp outline
  inkSoft: [38, 32, 48, 255],
  white: [255, 253, 247, 255],
  groundSh: [14, 18, 34, 125],
};

export class PixelCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
  }

  getPixel(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) {
      return [0, 0, 0, 0];
    }
    const i = (iy * this.width + ix) * 4;
    return [this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]];
  }

  setPixel(x, y, rgba) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    const i = (iy * this.width + ix) * 4;
    const a = rgba[3];
    if (a === 0) {
      this.data[i] = 0;
      this.data[i + 1] = 0;
      this.data[i + 2] = 0;
      this.data[i + 3] = 0;
      return;
    }
    if (a === 255 || this.data[i + 3] === 0) {
      this.data[i] = rgba[0];
      this.data[i + 1] = rgba[1];
      this.data[i + 2] = rgba[2];
      this.data[i + 3] = a;
      return;
    }
    const sa = a / 255;
    const da = this.data[i + 3] / 255;
    const outA = sa + da * (1 - sa);
    this.data[i] = Math.round((rgba[0] * sa + this.data[i] * da * (1 - sa)) / outA);
    this.data[i + 1] = Math.round((rgba[1] * sa + this.data[i + 1] * da * (1 - sa)) / outA);
    this.data[i + 2] = Math.round((rgba[2] * sa + this.data[i + 2] * da * (1 - sa)) / outA);
    this.data[i + 3] = Math.round(outA * 255);
  }

  rect(x, y, w, h, rgba) {
    const rw = Math.round(w);
    const rh = Math.round(h);
    for (let dy = 0; dy < rh; dy += 1) {
      for (let dx = 0; dx < rw; dx += 1) {
        this.setPixel(x + dx, y + dy, rgba);
      }
    }
  }

  ellipse(cx, cy, rx, ry, rgba) {
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) {
          this.setPixel(x, y, rgba);
        }
      }
    }
  }

  line(x0, y0, x1, y1, rgba, thickness = 1) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const x = Math.round(x0 + (x1 - x0) * t);
      const y = Math.round(y0 + (y1 - y0) * t);
      if (thickness <= 1) {
        this.setPixel(x, y, rgba);
      } else {
        this.ellipse(x, y, thickness / 2, thickness / 2, rgba);
      }
    }
  }

  quadCurve(x0, y0, cx, cy, x1, y1, rgba, thickness = 2) {
    const approxLen =
      Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
    const steps = Math.max(Math.ceil(approxLen * 1.5), 12);
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const inv = 1 - t;
      const x = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
      const y = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
      if (thickness <= 1) {
        this.setPixel(x, y, rgba);
      } else {
        this.ellipse(x, y, thickness / 2, thickness / 2, rgba);
      }
    }
  }

  /**
   * Adds a crisp 1px dark ink outline around opaque pixels (alpha >= 240).
   * Semi-transparent shadows, auras, and smoke (alpha < 240) are intentionally excluded.
   */
  applyPixelOutline(outlineRgba = SHARED_COLORS.ink, skipYBelow = 999) {
    const copy = new Uint8Array(this.data);
    const isOpaque = (x, y) => {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
      return copy[(y * this.width + x) * 4 + 3] >= 240;
    };
    for (let y = 0; y < this.height; y += 1) {
      if (y >= skipYBelow) continue;
      for (let x = 0; x < this.width; x += 1) {
        if (isOpaque(x, y)) continue;
        if (
          isOpaque(x - 1, y) ||
          isOpaque(x + 1, y) ||
          isOpaque(x, y - 1) ||
          isOpaque(x, y + 1)
        ) {
          this.setPixel(x, y, outlineRgba);
        }
      }
    }
  }

  blitTo(target, destX, destY) {
    for (let y = 0; y < this.height; y += 1) {
      for (let x = 0; x < this.width; x += 1) {
        const px = this.getPixel(x, y);
        if (px[3] > 0) {
          target.setPixel(destX + x, destY + y, px);
        }
      }
    }
  }
}

export function drawGroundShadow(c, cx, y = FOOT_Y + 1, rx = 9, ry = 2) {
  c.ellipse(cx, y, rx, ry, SHARED_COLORS.groundSh);
}

export function drawPixelStar(c, x, y, color, coreColor = SHARED_COLORS.white) {
  c.setPixel(x, y, coreColor);
  c.setPixel(x - 1, y, color);
  c.setPixel(x + 1, y, color);
  c.setPixel(x, y - 1, color);
  c.setPixel(x, y + 1, color);
}

export function drawKiAuraBack(c, cx, cy, primary, secondary, intensity = 1) {
  const p = [primary[0], primary[1], primary[2], Math.round(135 * intensity)];
  const s = [secondary[0], secondary[1], secondary[2], Math.round(185 * intensity)];
  c.ellipse(cx, cy, 14, 18, p);
  c.ellipse(cx - 8, cy - 10, 4, 9, p);
  c.ellipse(cx + 8, cy - 10, 4, 9, p);
  c.ellipse(cx, cy - 16, 5, 10, s);
  c.rect(cx - 11, cy - 18, 2, 7, s);
  c.rect(cx + 9, cy - 17, 2, 7, s);
}

export function drawSmokePuffs(c, cx, y, primary, secondary) {
  const p = [primary[0], primary[1], primary[2], 195];
  const s = [secondary[0], secondary[1], secondary[2], 175];
  c.ellipse(cx - 10, y - 2, 5, 3.5, s);
  c.ellipse(cx + 10, y - 2, 5, 3.5, s);
  c.ellipse(cx - 6, y - 5, 4, 3, p);
  c.ellipse(cx + 6, y - 5, 4, 3, p);
  c.ellipse(cx, y - 3, 4.5, 3, p);
}

/* ----------------------------- MINIMAL PNG ENCODER (ZERO DEPS) ----------------------------- */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodePng(canvas) {
  const { width, height, data } = canvas;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(
      raw,
      rowStart + 1
    );
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function buildAndWriteAvatarAssets({
  outDir,
  renderIdle,
  renderClimb,
  renderLand,
  renderVictory,
  renderPortrait,
  metadata,
}) {
  fs.mkdirSync(outDir, { recursive: true });
  const sheet = new PixelCanvas(FRAME_W * SHEET_COLS, FRAME_H * SHEET_ROWS);

  for (let i = 0; i < 4; i += 1) {
    renderIdle(i).blitTo(sheet, i * FRAME_W, 0 * FRAME_H);
  }
  for (let i = 0; i < 6; i += 1) {
    renderClimb(i).blitTo(sheet, i * FRAME_W, 1 * FRAME_H);
  }
  for (let i = 0; i < 3; i += 1) {
    renderLand(i).blitTo(sheet, i * FRAME_W, 2 * FRAME_H);
  }
  for (let i = 0; i < 4; i += 1) {
    renderVictory(i).blitTo(sheet, i * FRAME_W, 3 * FRAME_H);
  }

  const portrait = renderPortrait();
  const sheetPath = path.join(outDir, 'spritesheet.png');
  const portraitPath = path.join(outDir, 'portrait.png');
  const metadataPath = path.join(outDir, 'metadata.json');

  fs.writeFileSync(sheetPath, encodePng(sheet));
  fs.writeFileSync(portraitPath, encodePng(portrait));
  fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2) + '\n', 'utf8');

  return { sheetPath, portraitPath, metadataPath };
}
