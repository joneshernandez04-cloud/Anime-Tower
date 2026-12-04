#!/usr/bin/env node
/**
 * Editable Pixel-Art Source for ANIME TOWER — Pilot Avatar: Monkey D. Luffy (Chibi JRPG 16-bit)
 *
 * Notice (Internal Prototype):
 *   Original hand-authored pixel art created strictly for internal prototype evaluation
 *   of ANIME TOWER Etapa 5 Fase 2.1. Formal franchise licensing is required before any
 *   public commercial distribution.
 *
 * Grid spec (Etapa 5 · Fase 2.1):
 *   - Frame size: 64 x 96 px (RGBA, true alpha transparency)
 *     - Lower 64 px holds the full chibi character at crisp 1:1 proportions
 *     - Upper 32 px provides clean vertical reach headroom for Gomu Gomu elastic arm stretch & victory stars
 *   - Spritesheet: 384 x 384 px (6 columns x 4 rows)
 *     - Row 0: idle    (4 frames, 4 fps, loop: true)  — grounded breathing, hat bob, sash sway
 *     - Row 1: climb   (6 frames, 12 fps, loop: false) — signature Gomu Gomu elastic arm-stretch ascent
 *     - Row 2: land    (3 frames, 10 fps, loop: false) — platform touchdown squash, floor dust, recovery
 *     - Row 3: victory (4 frames, 6 fps, loop: true)  — triumphant hop, raised fists, pixel stars (zero clipping)
 *   - Portrait: 64 x 64 px (RGBA transparent bust close-up for Shop & Inventory)
 *   - Light direction: Top-left key light, crisp 1px dark ink outline (#151118)
 *   - Anchor point: Bottom-center foot contact (x = 32, y = 91) across all grounded frames
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FRAME_W = 64;
const FRAME_H = 96;
const PORTRAIT_SIZE = 64;
const SHEET_COLS = 6;
const SHEET_ROWS = 4;
const BASE_Y = 32; // Vertical headroom offset so chibi body keeps identical 64x64 scale
const FOOT_Y = 58 + BASE_Y; // 90 -> sandal sole bottom at y = 91
const ANCHOR_X = 32;
const ANCHOR_Y = 91;

const OUT_DIR = path.resolve(import.meta.dirname, '..');

/* ----------------------------- PALETTE (16-bit JRPG) ----------------------------- */
const P = {
  ink: [21, 17, 24, 255],        // #151118 crisp dark outline
  inkSoft: [44, 34, 48, 255],    // #2C2230 interior dark crease
  // Straw hat
  strawHi: [255, 232, 133, 255], // #FFE885 bright sunlit straw
  strawMid: [242, 196, 78, 255], // #F2C44E golden straw
  strawSh: [198, 138, 42, 255],  // #C68A2A warm straw shadow
  strawDk: [142, 92, 24, 255],   // #8E5C18 underside brim shadow
  // Crimson ribbon & vest
  redHi: [255, 102, 107, 255],   // #FF666B highlight
  redMid: [217, 46, 58, 255],    // #D92E3A classic Luffy red
  redSh: [152, 24, 42, 255],     // #98182A deep crimson shadow
  // Hair
  hairHi: [66, 74, 96, 255],     // #424A60 cool rim sheen
  hairMid: [28, 31, 44, 255],    // #1C1F2C jet black-navy
  // Skin
  skinHi: [255, 229, 200, 255],  // #FFE5C8 warm light
  skinMid: [246, 200, 158, 255], // #F6C89E base peach
  skinSh: [214, 152, 114, 255],  // #D69872 warm shadow
  blush: [242, 144, 136, 255],   // #F29088 subtle cheek warmth
  scar: [134, 62, 58, 255],      // #863E3A iconic eye/chest scar
  // Eyes & smile
  white: [255, 253, 247, 255],   // #FFFDF7 crisp specular & grin
  mouth: [164, 44, 58, 255],     // #A42C3A open laugh mouth
  // Gold sash & buttons
  goldHi: [255, 238, 152, 255],
  goldMid: [240, 192, 68, 255],
  goldSh: [184, 128, 34, 255],
  // Blue shorts & white fur cuffs
  blueHi: [96, 150, 224, 255],   // #6096E0 denim highlight
  blueMid: [48, 96, 174, 255],   // #3060AE denim mid
  blueSh: [30, 60, 118, 255],    // #1E3C76 denim shadow
  cuffHi: [250, 247, 240, 255],  // #FAF7F0 fluffy white trim
  cuffSh: [194, 202, 218, 255],  // #C2CADA trim shadow
  // Sandals
  sandal: [196, 146, 76, 255],
  sandalDk: [122, 82, 38, 255],
  // Shadow, dust & sparkles
  groundSh: [14, 18, 34, 125],
  dustHi: [238, 240, 248, 215],
  dustMid: [182, 194, 216, 190],
  snapLine: [255, 248, 224, 220],
  starGold: [255, 236, 138, 255],
  starWhite: [255, 255, 255, 255],
};

/* ----------------------------- PIXEL CANVAS HELPERS ----------------------------- */
class PixelCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
  }

  getPixel(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return [0, 0, 0, 0];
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
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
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

  /** Draws a smooth quadratic Bezier pixel stroke (ideal for coherent elastic rubber arms) */
  quadCurve(x0, y0, cx, cy, x1, y1, rgba, thickness = 2.4) {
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

  /** Adds a crisp 1px dark outline around all opaque pixels (ignoring semi-transparent shadows/FX) */
  applyPixelOutline(outlineRgba = P.ink, skipYBelow = 999) {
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

/* ----------------------------- MINIMAL PNG ENCODER (ZERO DEPS) ----------------------------- */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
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

function encodePng(canvas) {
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
    raw[rowStart] = 0; // filter: None
    raw.set(data.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ----------------------------- LUFFY CHIBI DRAWING PARTS ----------------------------- */
function drawStrawHat(c, cx, cy, tilt = 0, scale = 1) {
  // Back underside of brim
  c.ellipse(cx, cy + 5 * scale, 19 * scale, 5.2 * scale, P.strawDk);
  // Wide sunlit brim
  c.ellipse(cx, cy + 3.5 * scale, 18.5 * scale, 4.6 * scale, P.strawMid);
  // Top-left brim highlight
  c.ellipse(cx - 4 * scale, cy + 2.5 * scale, 10 * scale, 2.2 * scale, P.strawHi);
  // Right brim shadow
  c.ellipse(cx + 9 * scale, cy + 4 * scale, 6 * scale, 2.2 * scale, P.strawSh);

  // Crown dome
  const domeCx = cx + tilt;
  c.ellipse(domeCx, cy - 2 * scale, 11.5 * scale, 8.2 * scale, P.strawMid);
  // Sunlit top-left of crown
  c.ellipse(domeCx - 3 * scale, cy - 5 * scale, 6.5 * scale, 4.2 * scale, P.strawHi);
  // Shaded right edge of crown
  c.ellipse(domeCx + 6.5 * scale, cy - 1 * scale, 4 * scale, 5.5 * scale, P.strawSh);

  // Subtle woven pixel texture dots on straw dome
  for (let dy = -7; dy <= 0; dy += 2) {
    for (let dx = -8; dx <= 8; dx += 3) {
      const px = Math.round(domeCx + (dx + (dy % 4 === 0 ? 1 : 0)) * scale);
      const py = Math.round(cy + dy * scale);
      const existing = c.getPixel(px, py);
      if (existing[3] === 255 && dx > -4) {
        c.setPixel(px, py, dx > 3 ? P.strawDk : P.strawSh);
      }
    }
  }

  // Iconic bold crimson ribbon band around crown base
  const ribbonHalfW = Math.round(11 * scale);
  const ribbonHeight = Math.max(3, Math.round(3.2 * scale));
  for (let px = -ribbonHalfW; px <= ribbonHalfW; px += 1) {
    const normDx = px / scale;
    const x = Math.round(domeCx + px);
    const curveY = Math.round(cy + (2 + (normDx * normDx) / 95) * scale);
    const bandColor = normDx < -3.5 ? P.redHi : normDx > 4 ? P.redSh : P.redMid;
    c.rect(x, curveY - Math.round(2 * scale), 1, ribbonHeight, bandColor);
  }
}

function drawChibiHead(c, cx, cy, expr = 'smile') {
  // Back hair silhouette framing ears/neck
  c.ellipse(cx, cy + 1, 12.5, 10.5, P.hairMid);
  // Ear tufts
  c.ellipse(cx - 11.5, cy + 2, 2.2, 2.8, P.skinMid);
  c.ellipse(cx + 11.5, cy + 2, 2.2, 2.8, P.skinSh);

  // Chibi rounded face
  c.ellipse(cx, cy + 2, 10.2, 9.2, P.skinMid);
  // Left cheek sunlight
  c.ellipse(cx - 3.5, cy + 1, 5, 4.5, P.skinHi);
  // Right jaw subtle shading
  c.ellipse(cx + 6.5, cy + 4.5, 3.2, 4.2, P.skinSh);

  // Soft chibi cheek warmth
  c.rect(cx - 8, cy + 4, 2, 1, P.blush);
  c.rect(cx + 6, cy + 4, 2, 1, P.blush);

  // Spiky jet-black anime bangs over forehead
  c.rect(cx - 10, cy - 6, 20, 4, P.hairMid);
  const spikes = [
    [-9, -2, 3, 5],
    [-6, -2, 3, 4],
    [-3, -2, 3, 5],
    [0, -2, 2, 3],
    [2, -2, 3, 5],
    [5, -2, 3, 4],
    [8, -2, 3, 5],
  ];
  for (const [sx, sy, sw, sh] of spikes) {
    c.rect(cx + sx, cy + sy, sw, sh, P.hairMid);
  }
  // Hair cool highlight pixels (top-left light)
  c.rect(cx - 8, cy - 4, 3, 1, P.hairHi);
  c.rect(cx - 3, cy - 3, 2, 1, P.hairHi);
  c.rect(cx + 3, cy - 4, 2, 1, P.hairHi);

  // Expressive JRPG Chibi Eyes
  if (expr === 'happy') {
    c.rect(cx - 7, cy + 2, 4, 1, P.ink);
    c.setPixel(cx - 8, cy + 3, P.ink);
    c.setPixel(cx - 3, cy + 3, P.ink);

    c.rect(cx + 3, cy + 2, 4, 1, P.ink);
    c.setPixel(cx + 2, cy + 3, P.ink);
    c.setPixel(cx + 7, cy + 3, P.ink);
  } else {
    c.rect(cx - 7, cy + 1, 3, 4, P.ink);
    c.setPixel(cx - 7, cy + 1, P.white);
    c.setPixel(cx - 5, cy + 4, P.hairHi);

    c.rect(cx + 4, cy + 1, 3, 4, P.ink);
    c.setPixel(cx + 4, cy + 1, P.white);
    c.setPixel(cx + 6, cy + 4, P.hairHi);

    if (expr === 'determined') {
      c.rect(cx - 7, cy, 3, 1, P.ink);
      c.rect(cx + 4, cy, 3, 1, P.ink);
    }
  }

  // Tiny nose dot
  c.setPixel(cx, cy + 4, P.skinSh);

  // Iconic small stitch scar under Luffy's left eye (viewer's right)
  c.rect(cx + 4, cy + 6, 4, 1, P.scar);
  c.setPixel(cx + 5, cy + 5, P.scar);
  c.setPixel(cx + 7, cy + 7, P.scar);

  // Mouth / Grin
  if (expr === 'happy' || expr === 'grin') {
    c.rect(cx - 4, cy + 6, 8, 3, P.ink);
    c.rect(cx - 3, cy + 7, 6, 1, P.white);
    if (expr === 'happy') {
      c.rect(cx - 3, cy + 8, 6, 1, P.mouth);
    }
  } else if (expr === 'determined') {
    c.rect(cx - 3, cy + 7, 6, 1, P.ink);
    c.setPixel(cx + 3, cy + 6, P.ink);
  } else {
    c.rect(cx - 3, cy + 7, 6, 2, P.ink);
    c.rect(cx - 2, cy + 7, 4, 1, P.white);
  }
}

function drawArm(c, x0, y0, x1, y1, isRight = false) {
  const skin = isRight ? P.skinSh : P.skinMid;
  // Sleeve shoulder stub (red vest edge)
  c.ellipse(x0, y0, 2.6, 2.4, isRight ? P.redSh : P.redMid);
  // Arm shaft
  c.line(x0, y0 + 1, x1, y1, skin, 3);
  if (!isRight) {
    c.line(x0 - 1, y0 + 1, x1 - 1, y1, P.skinHi, 1);
  }
  // Fist / hand
  c.ellipse(x1, y1, 2.5, 2.4, P.skinMid);
  c.setPixel(x1 - 1, y1 - 1, P.skinHi);
}

/**
 * Draws a coherent Gomu Gomu elastic arm curve extending upward toward the next tower ledge.
 * Uses controlled pixel-art curve thickness (taut rubber core + top-left specular highlight)
 * and a gripping hand/fist at the distal tip.
 */
function drawElasticStretchArm(
  c,
  shoulderX,
  shoulderY,
  ctrlX,
  ctrlY,
  handX,
  handY,
  { shaftThickness = 2.6, gripping = true, isRight = true } = {}
) {
  // Shoulder vest sleeve
  c.ellipse(shoulderX, shoulderY, 2.8, 2.5, isRight ? P.redSh : P.redMid);

  // Shaded outer edge of rubber arm for 16-bit volume
  c.quadCurve(
    shoulderX + 0.6,
    shoulderY,
    ctrlX + 0.6,
    ctrlY,
    handX + 0.6,
    handY,
    P.skinSh,
    shaftThickness
  );
  // Main peach rubber core
  c.quadCurve(
    shoulderX,
    shoulderY,
    ctrlX,
    ctrlY,
    handX,
    handY,
    P.skinMid,
    shaftThickness
  );
  // Crisp sunlit highlight running along the taut rubber stretch
  c.quadCurve(
    shoulderX - 0.7,
    shoulderY,
    ctrlX - 0.8,
    ctrlY,
    handX - 0.7,
    handY,
    P.skinHi,
    1
  );

  // Distal hand / gripping fist anchored to the upper ledge
  if (gripping) {
    c.ellipse(handX, handY, 3.2, 2.6, P.skinMid);
    c.ellipse(handX - 1, handY - 0.8, 1.5, 1.2, P.skinHi);
    c.rect(handX - 2, handY + 1, 5, 1, P.skinSh);
    // Finger grip creases showing the fist clamping onto the platform edge
    c.setPixel(handX - 1, handY, P.inkSoft);
    c.setPixel(handX + 1, handY, P.inkSoft);
  } else {
    c.ellipse(handX, handY, 2.8, 2.5, P.skinMid);
    c.setPixel(handX - 1, handY - 1, P.skinHi);
  }
}

function drawLeg(c, hipX, hipY, footX, footY, isRight = false, kneeBendX = 0) {
  const midX = Math.round((hipX + footX) / 2) + kneeBendX;
  const midY = Math.round(hipY + (footY - hipY) * 0.45);
  c.line(hipX, hipY, midX, midY, isRight ? P.blueSh : P.blueMid, 5);
  if (!isRight) {
    c.line(hipX - 1, hipY, midX - 1, midY, P.blueHi, 2);
  }

  // Fluffy white shorts cuff
  c.ellipse(midX, midY + 1, 3.2, 1.8, P.cuffHi);
  c.rect(midX - 2, midY + 2, 5, 1, P.cuffSh);

  // Lower shin (skin)
  c.line(midX, midY + 2, footX, footY - 2, isRight ? P.skinSh : P.skinMid, 3);

  // Straw sandal + foot firmly anchored at footY (sole bottom = footY + 1)
  c.rect(footX - 3, footY - 2, 7, 2, P.skinMid);
  c.rect(footX - 3, footY, 7, 2, P.sandal);
  c.rect(footX - 3, footY + 1, 7, 1, P.sandalDk);
  // Sandal strap
  c.rect(footX - 1, footY - 1, 3, 1, P.inkSoft);
}

function drawTorso(c, cx, ty, sashFlutter = 0) {
  // Neck
  c.rect(cx - 2, ty - 2, 4, 3, P.skinSh);

  // Open chest with subtle X-scar detail
  c.rect(cx - 3, ty, 6, 9, P.skinMid);
  c.rect(cx - 2, ty + 1, 2, 6, P.skinHi);
  c.setPixel(cx - 1, ty + 3, P.scar);
  c.setPixel(cx + 1, ty + 3, P.scar);
  c.setPixel(cx, ty + 4, P.scar);
  c.setPixel(cx - 1, ty + 5, P.scar);
  c.setPixel(cx + 1, ty + 5, P.scar);

  // Crimson vest left & right panels
  c.rect(cx - 7, ty, 5, 10, P.redMid);
  c.rect(cx - 7, ty, 2, 9, P.redHi);
  c.rect(cx + 2, ty, 5, 10, P.redMid);
  c.rect(cx + 5, ty, 2, 9, P.redSh);

  // Gold vest buttons
  c.rect(cx - 3, ty + 2, 1, 1, P.goldHi);
  c.rect(cx - 3, ty + 5, 1, 1, P.goldMid);
  c.rect(cx + 2, ty + 2, 1, 1, P.goldHi);
  c.rect(cx + 2, ty + 5, 1, 1, P.goldMid);

  // Golden yellow waist sash
  c.rect(cx - 7, ty + 9, 14, 3, P.goldMid);
  c.rect(cx - 6, ty + 9, 6, 1, P.goldHi);
  c.rect(cx + 1, ty + 11, 6, 1, P.goldSh);

  // Compact tucked sash knot tail at left hip
  const tailX = cx - 8 + Math.max(-1, Math.min(1, sashFlutter));
  c.rect(tailX, ty + 11, 2, 3, P.goldMid);
  c.setPixel(tailX, ty + 11, P.goldHi);
  c.setPixel(tailX + 1, ty + 13, P.goldSh);

  // Shorts waist base
  c.rect(cx - 7, ty + 12, 14, 4, P.blueMid);
  c.rect(cx - 6, ty + 12, 5, 2, P.blueHi);
  c.rect(cx + 2, ty + 13, 5, 3, P.blueSh);
}

function drawPixelStar(c, x, y, color = P.starGold) {
  c.setPixel(x, y, P.starWhite);
  c.setPixel(x - 1, y, color);
  c.setPixel(x + 1, y, color);
  c.setPixel(x, y - 1, color);
  c.setPixel(x, y + 1, color);
  c.setPixel(x - 2, y, P.ink);
  c.setPixel(x + 2, y, P.ink);
  c.setPixel(x, y - 2, P.ink);
  c.setPixel(x, y + 2, P.ink);
}

/** Subtle floor-level landing dust wisps strictly beside sandals (never near face/torso) */
function drawLandingDust(c, cx, floorY) {
  // Left puff
  c.rect(cx - 15, floorY - 1, 3, 2, P.dustMid);
  c.rect(cx - 14, floorY - 2, 2, 1, P.dustHi);
  c.setPixel(cx - 17, floorY, P.dustMid);
  // Right puff
  c.rect(cx + 13, floorY - 1, 3, 2, P.dustMid);
  c.rect(cx + 13, floorY - 2, 2, 1, P.dustHi);
  c.setPixel(cx + 17, floorY, P.dustMid);
}

/* ----------------------------- FRAME GENERATORS (64 x 96) ----------------------------- */

/** Row 0: Idle (4 frames) — grounded firmly on platform at anchor (32, 91) */
function renderIdleFrame(frameIdx) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = ANCHOR_X;
  const breath = frameIdx === 1 || frameIdx === 2 ? 1 : 0;
  const hatBob = frameIdx === 2 ? 1 : 0;
  const sashFlutter = frameIdx === 1 ? -1 : frameIdx === 3 ? 1 : 0;
  const armSway = frameIdx === 1 ? -1 : frameIdx === 3 ? 1 : 0;

  const torsoY = BASE_Y + 34 + breath;
  const headY = BASE_Y + 23 + breath;
  const hatY = BASE_Y + 14 + breath + hatBob;

  // Legs planted firmly at FOOT_Y (90 -> sandal sole at 91)
  drawLeg(c, cx - 4, torsoY + 14, cx - 5, FOOT_Y, false);
  drawLeg(c, cx + 4, torsoY + 14, cx + 5, FOOT_Y, true);

  // Relaxed arms
  drawArm(c, cx - 8, torsoY + 2, cx - 12, torsoY + 11 + armSway, false);
  drawArm(c, cx + 8, torsoY + 2, cx + 12, torsoY + 11 - armSway, true);

  drawTorso(c, cx, torsoY, sashFlutter);
  drawChibiHead(c, cx, headY, frameIdx === 2 ? 'grin' : 'smile');
  drawStrawHat(c, cx, hatY, frameIdx === 3 ? 1 : 0, 1);

  c.applyPixelOutline(P.ink);
  // Ground contact shadow right under sandals
  c.ellipse(cx, FOOT_Y + 2, 11, 2, P.groundSh);
  return c;
}

/**
 * Row 1: Climb (6 frames, 12 fps, loop: false) — Monkey D. Luffy signature Gomu Gomu ascent!
 *   0: Anticipación (flexión de rodillas sobre plataforma, brazo listo)
 *   1: Estiramiento Gomu Gomu (brazo derecho se estira verticalmente hasta y = 8)
 *   2: Enganche e impulso inicial (puño aferrado al borde superior en y = 5, pies despegando)
 *   3: Tracción elástica / Catapulta (el brazo se contrae jalando el cuerpo hacia arriba)
 *   4: Vuelo y recogida (brazo recuperado, cuerpo compacto en la cresta del ascenso)
 *   5: Pre-aterrizaje (piernas extendiéndose hacia la nueva plataforma)
 */
function renderClimbFrame(frameIdx) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = ANCHOR_X;

  if (frameIdx === 0) {
    // 0: Anticipation crouch firmly planted on origin platform
    const torsoY = BASE_Y + 38;
    const headY = BASE_Y + 27;
    const hatY = BASE_Y + 19;

    drawLeg(c, cx - 5, torsoY + 12, cx - 6, FOOT_Y, false, -2);
    drawLeg(c, cx + 5, torsoY + 12, cx + 6, FOOT_Y, true, 2);

    // Left arm braces low, right arm winds back ready to whip up
    drawArm(c, cx - 8, torsoY + 2, cx - 13, torsoY + 9, false);
    drawArm(c, cx + 8, torsoY + 2, cx + 14, torsoY + 5, true);

    drawTorso(c, cx, torsoY, -1);
    drawChibiHead(c, cx, headY, 'determined');
    drawStrawHat(c, cx, hatY, 1, 1);

    c.applyPixelOutline(P.ink);
    c.ellipse(cx, FOOT_Y + 2, 12, 2, P.groundSh);
    return c;
  }

  if (frameIdx === 1) {
    // 1: Gomu Gomu elastic arm shoots straight upward to grab the upper platform!
    const torsoY = BASE_Y + 35;
    const headY = BASE_Y + 24;
    const hatY = BASE_Y + 15;

    drawLeg(c, cx - 5, torsoY + 13, cx - 6, FOOT_Y, false, -1);
    drawLeg(c, cx + 5, torsoY + 13, cx + 5, FOOT_Y, true, 1);

    // Left arm balances low-left
    drawArm(c, cx - 8, torsoY + 2, cx - 13, torsoY + 10, false);

    // Right arm stretches cleanly around hat brim straight up to y = 8!
    drawElasticStretchArm(
      c,
      cx + 8,
      torsoY + 2,
      cx + 21,
      torsoY - 12,
      cx + 12,
      8,
      { shaftThickness: 2.5, gripping: true, isRight: true }
    );

    drawTorso(c, cx, torsoY, -1);
    drawChibiHead(c, cx, headY, 'determined');
    drawStrawHat(c, cx, hatY, -1, 1);

    c.applyPixelOutline(P.ink);
    // Crisp high-altitude elastic snap streaks strictly beside stretched arm (never over face/torso)
    c.rect(cx + 18, 12, 1, 6, P.snapLine);
    c.rect(cx + 7, 15, 1, 5, P.snapLine);
    c.ellipse(cx, FOOT_Y + 2, 10, 2, P.groundSh);
    return c;
  }

  if (frameIdx === 2) {
    // 2: Anchor grip & full rubber tension — fist locked high at y = 5, legs launching off platform
    const torsoY = BASE_Y + 30;
    const headY = BASE_Y + 19;
    const hatY = BASE_Y + 10;

    // Legs lifting off the origin floor with dynamic knee tuck
    drawLeg(c, cx - 4, torsoY + 13, cx - 7, FOOT_Y - 5, false, -2);
    drawLeg(c, cx + 4, torsoY + 13, cx + 5, FOOT_Y - 8, true, 2);

    // Left arm swings downward for pull momentum
    drawArm(c, cx - 8, torsoY + 2, cx - 13, torsoY + 11, false);

    // Taut elastic right arm anchored at upper platform ledge (y = 5)
    drawElasticStretchArm(
      c,
      cx + 8,
      torsoY + 1,
      cx + 19,
      torsoY - 14,
      cx + 10,
      5,
      { shaftThickness: 2.2, gripping: true, isRight: true }
    );

    drawTorso(c, cx, torsoY, 1);
    drawChibiHead(c, cx, headY, 'determined');
    drawStrawHat(c, cx, hatY, -1, 1);

    c.applyPixelOutline(P.ink);
    // Subtle kinetic rubber-tension lines strictly near the high fist
    c.rect(cx + 16, 8, 1, 7, P.snapLine);
    c.rect(cx + 4, 7, 1, 4, P.snapLine);
    return c;
  }

  if (frameIdx === 3) {
    // 3: Elastic catapult impulse — arm snaps back as Luffy rockets upward!
    const torsoY = BASE_Y + 21;
    const headY = BASE_Y + 10;
    const hatY = BASE_Y + 2;

    // Legs tucked & trailing slightly during upward surge
    drawLeg(c, cx - 4, torsoY + 13, cx - 6, torsoY + 25, false, -1);
    drawLeg(c, cx + 4, torsoY + 13, cx + 6, torsoY + 22, true, 2);

    // Left arm raised dynamically, right elastic arm visibly snapping back from above the brim
    drawArm(c, cx - 8, torsoY + 2, cx - 13, torsoY - 5, false);
    drawElasticStretchArm(
      c,
      cx + 8,
      torsoY + 1,
      cx + 20,
      torsoY - 12,
      cx + 14,
      14,
      { shaftThickness: 2.4, gripping: false, isRight: true }
    );

    drawTorso(c, cx, torsoY, 1);
    drawChibiHead(c, cx, headY, 'grin');
    drawStrawHat(c, cx, hatY, -1, 1);

    c.applyPixelOutline(P.ink);
    // Crisp upward-velocity streaks near feet/sides (zero overlap with face/torso)
    c.rect(cx - 12, torsoY + 20, 1, 6, P.snapLine);
    c.rect(cx + 12, torsoY + 18, 1, 6, P.snapLine);
    return c;
  }

  if (frameIdx === 4) {
    // 4: Mid-air crest & arm recoil back to normal chibi proportion
    const torsoY = BASE_Y + 19;
    const headY = BASE_Y + 8;
    const hatY = BASE_Y + 0;

    drawLeg(c, cx - 4, torsoY + 13, cx - 6, torsoY + 23, false, -2);
    drawLeg(c, cx + 4, torsoY + 13, cx + 6, torsoY + 24, true, 1);

    drawArm(c, cx - 8, torsoY + 2, cx - 13, torsoY + 4, false);
    drawArm(c, cx + 8, torsoY + 2, cx + 13, torsoY - 4, true);

    drawTorso(c, cx, torsoY, 0);
    drawChibiHead(c, cx, headY, 'grin');
    drawStrawHat(c, cx, hatY, 0, 1);

    c.applyPixelOutline(P.ink);
    return c;
  }

  // 5: Pre-landing alignment — legs extending down smoothly toward destination platform
  const torsoY = BASE_Y + 28;
  const headY = BASE_Y + 17;
  const hatY = BASE_Y + 9;

  drawLeg(c, cx - 4, torsoY + 13, cx - 5, FOOT_Y - 5, false);
  drawLeg(c, cx + 4, torsoY + 13, cx + 5, FOOT_Y - 5, true);

  drawArm(c, cx - 8, torsoY + 2, cx - 14, torsoY + 6, false);
  drawArm(c, cx + 8, torsoY + 2, cx + 14, torsoY + 6, true);

  drawTorso(c, cx, torsoY, -1);
  drawChibiHead(c, cx, headY, 'smile');
  drawStrawHat(c, cx, hatY, 0, 1);

  c.applyPixelOutline(P.ink);
  c.ellipse(cx, FOOT_Y + 2, 8, 1.6, P.groundSh);
  return c;
}

/**
 * Row 2: Land (3 frames, 10 fps, loop: false) — Platform touchdown, knee squash & upright settle
 */
function renderLandFrame(frameIdx) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = ANCHOR_X;

  if (frameIdx === 0) {
    // 0: Firm touchdown squash — sandals planted on platform, knees bent, hat dips from inertia
    const torsoY = BASE_Y + 38;
    const headY = BASE_Y + 27;
    const hatY = BASE_Y + 19;

    drawLeg(c, cx - 5, torsoY + 12, cx - 6, FOOT_Y, false, -2);
    drawLeg(c, cx + 5, torsoY + 12, cx + 6, FOOT_Y, true, 2);

    drawArm(c, cx - 8, torsoY + 2, cx - 14, torsoY + 8, false);
    drawArm(c, cx + 8, torsoY + 2, cx + 14, torsoY + 8, true);

    drawTorso(c, cx, torsoY, -1);
    drawChibiHead(c, cx, headY, 'determined');
    drawStrawHat(c, cx, hatY, 0, 1);

    c.applyPixelOutline(P.ink);
    c.ellipse(cx, FOOT_Y + 2, 13, 2, P.groundSh);
    drawLandingDust(c, cx, FOOT_Y + 1);
    return c;
  }

  if (frameIdx === 1) {
    // 1: Rebound recovery — legs straightening, smile returning
    const torsoY = BASE_Y + 35;
    const headY = BASE_Y + 24;
    const hatY = BASE_Y + 15;

    drawLeg(c, cx - 4, torsoY + 14, cx - 5, FOOT_Y, false, -1);
    drawLeg(c, cx + 4, torsoY + 14, cx + 5, FOOT_Y, true, 1);

    drawArm(c, cx - 8, torsoY + 2, cx - 13, torsoY + 10, false);
    drawArm(c, cx + 8, torsoY + 2, cx + 13, torsoY + 10, true);

    drawTorso(c, cx, torsoY, 0);
    drawChibiHead(c, cx, headY, 'grin');
    drawStrawHat(c, cx, hatY, 0, 1);

    c.applyPixelOutline(P.ink);
    c.ellipse(cx, FOOT_Y + 2, 11.5, 2, P.groundSh);
    return c;
  }

  // 2: Settled upright stance matching Idle Frame 0 cleanly
  const torsoY = BASE_Y + 34;
  const headY = BASE_Y + 23;
  const hatY = BASE_Y + 14;

  drawLeg(c, cx - 4, torsoY + 14, cx - 5, FOOT_Y, false);
  drawLeg(c, cx + 4, torsoY + 14, cx + 5, FOOT_Y, true);

  drawArm(c, cx - 8, torsoY + 2, cx - 12, torsoY + 11, false);
  drawArm(c, cx + 8, torsoY + 2, cx + 12, torsoY + 11, true);

  drawTorso(c, cx, torsoY, 0);
  drawChibiHead(c, cx, headY, 'smile');
  drawStrawHat(c, cx, hatY, 0, 1);

  c.applyPixelOutline(P.ink);
  c.ellipse(cx, FOOT_Y + 2, 11, 2, P.groundSh);
  return c;
}

/** Row 3: Victory (4 frames, 6 fps, loop: true) — zero top clipping with 64x96 headroom */
function renderVictoryFrame(frameIdx) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const jumpOffsets = [0, -3, -6, -2];
  const dy = jumpOffsets[frameIdx];
  const cx = ANCHOR_X;
  const torsoY = BASE_Y + 35 + dy;
  const headY = BASE_Y + 24 + dy;
  const hatY = BASE_Y + 15 + dy;

  const footSpread = frameIdx === 1 || frameIdx === 2 ? 7 : 5;
  const footY = FOOT_Y + dy;

  drawLeg(c, cx - 4, torsoY + 14, cx - footSpread, footY, false);
  drawLeg(c, cx + 4, torsoY + 14, cx + footSpread, footY, true);

  // Arms raised in triumphant fist-pump
  const armHigh = frameIdx === 1 || frameIdx === 2 ? -12 : -8;
  drawArm(c, cx - 7, torsoY + 2, cx - 13, torsoY + armHigh, false);
  drawArm(c, cx + 7, torsoY + 2, cx + 13, torsoY + armHigh - (frameIdx === 2 ? 2 : 0), true);

  drawTorso(c, cx, torsoY, frameIdx % 2 === 0 ? -1 : 0);
  drawChibiHead(c, cx, headY, frameIdx === 0 ? 'grin' : 'happy');
  drawStrawHat(c, cx, hatY, frameIdx === 2 ? -1 : 0, 1);

  c.applyPixelOutline(P.ink);

  // Ground shadow stays anchored on platform surface and shrinks at jump peak
  const shRadius = frameIdx === 2 ? 8 : frameIdx === 1 ? 9 : 11;
  c.ellipse(cx, FOOT_Y + 2, shRadius, 2, P.groundSh);

  // Celebratory pixel stars cleanly positioned inside headroom (zero edge clipping)
  if (frameIdx === 1) {
    drawPixelStar(c, 10, BASE_Y + 12, P.starGold);
    drawPixelStar(c, 54, BASE_Y + 15, P.starGold);
  } else if (frameIdx === 2) {
    drawPixelStar(c, 8, BASE_Y + 8, P.starGold);
    drawPixelStar(c, 56, BASE_Y + 8, P.starGold);
    drawPixelStar(c, 16, BASE_Y + 1, P.starGold);
    drawPixelStar(c, 48, BASE_Y + 1, P.starGold);
  } else if (frameIdx === 3) {
    drawPixelStar(c, 12, BASE_Y + 16, P.starGold);
    drawPixelStar(c, 52, BASE_Y + 13, P.starGold);
  }

  return c;
}

function renderPortrait() {
  // 64x64 close-up JRPG bust portrait with real alpha transparency
  const c = new PixelCanvas(PORTRAIT_SIZE, PORTRAIT_SIZE);
  const cx = 32;

  // Shoulders & crimson vest collar
  c.ellipse(cx, 56, 19, 10, P.redMid);
  c.ellipse(cx - 8, 55, 8, 6, P.redHi);
  c.ellipse(cx + 10, 56, 8, 7, P.redSh);
  for (let y = 47; y <= 61; y += 1) {
    const half = Math.max(2, Math.round(7 - (y - 47) * 0.2));
    c.rect(cx - half, y, half * 2, 1, P.skinMid);
  }
  c.rect(cx - 4, 48, 3, 10, P.skinHi);
  c.rect(cx - 5, 45, 10, 4, P.skinSh);
  c.setPixel(cx - 2, 54, P.scar);
  c.setPixel(cx + 2, 54, P.scar);
  c.setPixel(cx - 1, 55, P.scar);
  c.setPixel(cx + 1, 55, P.scar);
  c.setPixel(cx, 56, P.scar);
  c.setPixel(cx - 1, 57, P.scar);
  c.setPixel(cx + 1, 57, P.scar);
  c.rect(cx - 8, 53, 2, 2, P.goldHi);
  c.rect(cx + 6, 53, 2, 2, P.goldMid);

  // Back hair & ears
  c.ellipse(cx, 32, 17, 15, P.hairMid);
  c.ellipse(cx - 16, 34, 3, 4, P.skinMid);
  c.ellipse(cx + 16, 34, 3, 4, P.skinSh);

  // Expressive chibi face
  c.ellipse(cx, 34, 14, 13, P.skinMid);
  c.ellipse(cx - 4, 32, 7, 6, P.skinHi);
  c.ellipse(cx + 9, 37, 4, 6, P.skinSh);

  c.rect(cx - 11, 37, 3, 2, P.blush);
  c.rect(cx + 8, 37, 3, 2, P.blush);

  // Spiky black bangs
  c.rect(cx - 14, 22, 28, 6, P.hairMid);
  const bangs = [
    [-13, 27, 4, 7],
    [-9, 27, 4, 5],
    [-5, 27, 4, 7],
    [-1, 27, 3, 4],
    [2, 27, 4, 7],
    [6, 27, 4, 5],
    [10, 27, 4, 7],
  ];
  for (const [bx, by, bw, bh] of bangs) {
    c.rect(cx + bx, by, bw, bh, P.hairMid);
  }
  c.rect(cx - 11, 24, 4, 2, P.hairHi);
  c.rect(cx - 4, 25, 3, 1, P.hairHi);
  c.rect(cx + 4, 24, 3, 2, P.hairHi);

  // Large expressive JRPG eyes
  c.rect(cx - 10, 32, 5, 6, P.ink);
  c.rect(cx - 9, 33, 2, 2, P.white);
  c.setPixel(cx - 6, 36, P.hairHi);

  c.rect(cx + 5, 32, 5, 6, P.ink);
  c.rect(cx + 6, 33, 2, 2, P.white);
  c.setPixel(cx + 9, 36, P.hairHi);

  c.rect(cx - 1, 37, 2, 1, P.skinSh);

  // Stitch scar under left eye
  c.rect(cx + 5, 40, 6, 1, P.scar);
  c.setPixel(cx + 7, 39, P.scar);
  c.setPixel(cx + 7, 41, P.scar);
  c.setPixel(cx + 9, 39, P.scar);
  c.setPixel(cx + 9, 41, P.scar);

  // Signature wide confident Luffy grin
  c.rect(cx - 6, 40, 12, 4, P.ink);
  c.rect(cx - 5, 41, 10, 2, P.white);
  c.setPixel(cx - 2, 41, P.cuffSh);
  c.setPixel(cx + 2, 41, P.cuffSh);

  // Oversized straw hat
  drawStrawHat(c, cx, 18, 0, 1.32);

  c.applyPixelOutline(P.ink, 63);
  return c;
}

/* ----------------------------- BUILD & EXPORT ----------------------------- */
function buildAll() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const sheet = new PixelCanvas(FRAME_W * SHEET_COLS, FRAME_H * SHEET_ROWS);

  // Row 0: idle (4 frames)
  for (let i = 0; i < 4; i += 1) {
    renderIdleFrame(i).blitTo(sheet, i * FRAME_W, 0 * FRAME_H);
  }
  // Row 1: climb — Gomu Gomu elastic ascent (6 frames)
  for (let i = 0; i < 6; i += 1) {
    renderClimbFrame(i).blitTo(sheet, i * FRAME_W, 1 * FRAME_H);
  }
  // Row 2: land — platform touchdown & recovery (3 frames)
  for (let i = 0; i < 3; i += 1) {
    renderLandFrame(i).blitTo(sheet, i * FRAME_W, 2 * FRAME_H);
  }
  // Row 3: victory (4 frames)
  for (let i = 0; i < 4; i += 1) {
    renderVictoryFrame(i).blitTo(sheet, i * FRAME_W, 3 * FRAME_H);
  }

  const portrait = renderPortrait();

  const sheetPath = path.join(OUT_DIR, 'spritesheet.png');
  const portraitPath = path.join(OUT_DIR, 'portrait.png');
  const metadataPath = path.join(OUT_DIR, 'metadata.json');

  fs.writeFileSync(sheetPath, encodePng(sheet));
  fs.writeFileSync(portraitPath, encodePng(portrait));

  const metadata = {
    avatarId: 'luffy_strawhat',
    displayName: 'Monkey D. Luffy',
    franchise: 'One Piece',
    artDirection: 'Chibi JRPG detallado + Pixel Art retro 16-bit',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice:
      'Prototipo interno no comercial generado desde cero. Requiere licencia oficial de los titulares de derechos antes de cualquier lanzamiento público.',
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    sheetWidth: FRAME_W * SHEET_COLS,
    sheetHeight: FRAME_H * SHEET_ROWS,
    columns: SHEET_COLS,
    rows: SHEET_ROWS,
    anchor: { x: ANCHOR_X, y: ANCHOR_Y },
    visualBodyHeight: 64,
    lightDirection: 'top-left',
    transparentBackground: true,
    editableSource: 'source/buildLuffySprites.mjs',
    animations: {
      idle: {
        row: 0,
        startCol: 0,
        frameCount: 4,
        fps: 4,
        loop: true,
        durationMs: 1000,
      },
      climb: {
        row: 1,
        startCol: 0,
        frameCount: 6,
        fps: 12,
        loop: false,
        durationMs: 520,
      },
      land: {
        row: 2,
        startCol: 0,
        frameCount: 3,
        fps: 10,
        loop: false,
        durationMs: 240,
      },
      victory: {
        row: 3,
        startCol: 0,
        frameCount: 4,
        fps: 6,
        loop: true,
        durationMs: 667,
      },
    },
    ascentProfile: {
      style: 'elastic-grapple',
      label: 'Impulso elástico Gomu Gomu',
      anticipationMs: 170,
      travelMs: 360,
      landingMs: 230,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      vfx: {
        kind: 'rubber-snap',
        primaryColor: '#FFE885',
        secondaryColor: '#F6C89E',
        layer: 'behind',
        origin: 'feet',
      },
    },
    files: {
      spritesheet: 'spritesheet.png',
      portrait: 'portrait.png',
    },
  };

  fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2) + '\n', 'utf8');

  console.log('Generated pilot avatar assets (64x96 · 6x4):');
  console.log(`  - ${sheetPath} (${fs.statSync(sheetPath).size} bytes)`);
  console.log(`  - ${portraitPath} (${fs.statSync(portraitPath).size} bytes)`);
  console.log(`  - ${metadataPath}`);
}

buildAll();
