#!/usr/bin/env node
/**
 * Luffy V3.1 Full Animation Pilot (Batch 2H - Pass 2)
 *
 * Non-destructive anatomical-layer animation builder using the immutable
 * src/assets/avatars/_art_review/v3_1/luffy_v3_1.png (64x96 RGBA, anchor {32, 91}).
 *
 * Pass 2 refinements:
 *  - Eliminates stray armpit/neck outline artifacts (no blind internal outline fill)
 *  - Fixes blue thigh bleed under white shorts cuffs in drawBentLeg
 *  - Reconnects climb_06 ankles cleanly to shorts cuffs
 *  - Adds true elastic mid-limb taper on Gomu Gomu stretch (climb_02..04)
 *  - Adds real bent knees on crouch/squash poses & dynamic curved victory arms
 *  - Bridges victory_06 smoothly back to victory_01 for seamless loop
 *  - Uses variable per-frame durationMs for weight, snappy blink, and pose holds
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  PixelCanvas,
  encodePng,
  FRAME_W,
  FRAME_H,
  ANCHOR_X,
  ANCHOR_Y,
} from './pixelSpriteBuilder.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '..');
const REF_PATH = path.join(AVATARS_DIR, '_art_review', 'v3_1', 'luffy_v3_1.png');
const OUT_DIR = path.join(AVATARS_DIR, '_art_review', 'luffy_v3_1_pilot');
const FRAMES_DIR = path.join(OUT_DIR, 'frames');

/* ----------------------------- V3.1 LUFFY PALETTE ----------------------------- */
const PAL = {
  ink: [8, 11, 22, 255],           // #080B16
  inkDark: [11, 0, 10, 255],       // #0b000a
  skinHi: [253, 193, 147, 255],    // #fdc193
  skinBase: [251, 189, 140, 255],  // #fbbd8c
  skinMid: [248, 169, 120, 255],   // #f8a978
  skinShad: [219, 124, 86, 255],   // #db7c56
  skinDeep: [165, 74, 57, 255],    // #a54a39
  vestHi: [226, 57, 58, 255],      // #e2393a
  vestBase: [216, 39, 45, 255],    // #d8272d
  vestDark: [100, 3, 33, 255],     // #640321
  sashHi: [253, 211, 118, 255],    // #fdd376
  sashBase: [253, 198, 86, 255],   // #fdc656
  sashShad: [202, 120, 23, 255],   // #ca7817
  shortsHi: [100, 138, 199, 255],  // #648ac7
  shortsBase: [91, 131, 195, 255], // #5b83c3
  shortsShad: [28, 52, 100, 255],  // #1c3464
  cuffWhite: [230, 248, 250, 255], // #e6f8fa
  cuffShad: [167, 183, 200, 255],  // #a7b7c8
  white: [253, 252, 251, 255],     // #fdfcfb
  dustLight: [225, 233, 246, 200],
  dustMid: [155, 168, 192, 155],
};

/* ----------------------------- PNG DECODER ----------------------------- */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToCanvas(filePath) {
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

  if (bitDepth !== 8 || colorType !== 6) {
    throw new Error(`Expected 8-bit RGBA PNG, got ${bitDepth}-bit type ${colorType}`);
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4;
  const canvas = new PixelCanvas(width, height);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const val = raw[rowStart + x];
      const a = x >= 4 ? canvas.data[outStart + x - 4] : 0;
      const b = y > 0 ? canvas.data[outStart - stride + x] : 0;
      const c = x >= 4 && y > 0 ? canvas.data[outStart - stride + x - 4] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      canvas.data[outStart + x] = recon;
    }
  }
  return canvas;
}

/* ----------------------------- ANATOMICAL LAYER SEGMENTATION ----------------------------- */
function segmentLuffyLayers(ref) {
  const mk = () => new PixelCanvas(FRAME_W, FRAME_H);
  const hat = mk();
  const head = mk();
  const torso = mk();
  const sashTail = mk();
  const leftArm = mk();
  const rightArm = mk();
  const shorts = mk();
  const leftLeg = mk();
  const rightLeg = mk();

  for (let y = 0; y < FRAME_H; y += 1) {
    for (let x = 0; x < FRAME_W; x += 1) {
      const px = ref.getPixel(x, y);
      if (px[3] === 0) continue;

      const isDarkHair = px[0] < 38 && px[1] < 30 && px[2] < 35;
      if (
        y <= 35 ||
        (y <= 50 && x <= 21) ||
        (y === 50 && x <= 23) ||
        (y <= 40 && x >= 43) ||
        (y === 36 && !isDarkHair && x >= 22 && x <= 42) ||
        (y === 37 && x >= 41)
      ) {
        hat.setPixel(x, y, px);
        continue;
      }

      if (y >= 36 && y <= 54) {
        if (y === 54 && (x <= 24 || x >= 40)) {
          torso.setPixel(x, y, px);
        } else {
          head.setPixel(x, y, px);
        }
        continue;
      }

      if (y >= 55 && y <= 75 && (
        (y === 55 && x <= 24) ||
        (y >= 56 && y <= 58 && x <= 23) ||
        (y >= 59 && y <= 63 && x <= 24) ||
        (y >= 64 && y <= 70 && x <= 23) ||
        (y >= 71 && y <= 75 && x <= 24)
      )) {
        leftArm.setPixel(x, y, px);
        continue;
      }

      if (y >= 55 && y <= 74 && (
        (y >= 55 && y <= 66 && x >= 41) ||
        (y >= 67 && y <= 74 && x >= 42)
      )) {
        rightArm.setPixel(x, y, px);
        continue;
      }

      if (y >= 70 && y <= 76 && x >= 38 && x <= 41) {
        sashTail.setPixel(x, y, px);
        // Backfill shorts underneath sashTail so swaying sash never leaves a 1px gap
        if (x <= 39) {
          shorts.setPixel(x, y, y <= 74 ? PAL.shortsBase : PAL.shortsShad);
        }
        continue;
      }

      if (y >= 55 && y <= 69) {
        torso.setPixel(x, y, px);
        continue;
      }

      if (y >= 70 && y <= 80) {
        shorts.setPixel(x, y, px);
        continue;
      }

      if (y >= 81) {
        if (x < 32) {
          leftLeg.setPixel(x, y, px);
        } else {
          rightLeg.setPixel(x, y, px);
        }
      }
    }
  }

  // Backfill 1px dark hair/ink under the hat-head seam so hat follow-through never cracks open
  for (let x = 22; x <= 41; x += 1) {
    for (let y = 34; y <= 37; y += 1) {
      if (head.getPixel(x, y)[3] === 0 && hat.getPixel(x, y)[3] > 0) {
        head.setPixel(x, y, PAL.ink);
      }
    }
  }
  for (let y = 38; y <= 49; y += 1) {
    for (let x = 19; x <= 23; x += 1) {
      if (head.getPixel(x, y)[3] === 0 && hat.getPixel(x, y)[3] > 0) {
        head.setPixel(x, y, PAL.ink);
      }
    }
  }

  return {
    hat,
    head,
    torso,
    sashTail,
    leftArm,
    rightArm,
    shorts,
    leftLeg,
    rightLeg,
  };
}

/* ----------------------------- COMPOSITING & PROCEDURAL HELPERS ----------------------------- */
function blitLayer(dst, src, dx = 0, dy = 0) {
  const idx = Math.round(dx);
  const idy = Math.round(dy);
  for (let y = 0; y < src.height; y += 1) {
    for (let x = 0; x < src.width; x += 1) {
      const px = src.getPixel(x, y);
      if (px[3] > 0) {
        dst.setPixel(x + idx, y + idy, px);
      }
    }
  }
}

function blitTransformed(dst, src, dx, dy, cx, cy, sx = 1, sy = 1) {
  if (sx === 1 && sy === 1) {
    blitLayer(dst, src, dx, dy);
    return;
  }
  for (let y = 24; y <= 92; y += 1) {
    for (let x = 12; x <= 52; x += 1) {
      const srcX = Math.round(cx + (x - cx - dx) / sx);
      const srcY = Math.round(cy + (y - cy - dy) / sy);
      const px = src.getPixel(srcX, srcY);
      if (px[3] > 0) {
        dst.setPixel(x, y, px);
      }
    }
  }
}

function blitSquashedWaist(dst, L, dy, sx, syShorts, syTorso) {
  blitTransformed(dst, L.shorts, 0, dy, 32, 70, sx, syShorts);
  blitTransformed(dst, L.torso, 0, dy, 32, 70, sx, syTorso);
}

/**
 * Fills a clean 2px skin neck bridge behind the head/torso seam so head bobbing
 * or squashing never leaves a transparent gap or triggers an artificial black neck line.
 */
function drawNeckBridge(dst, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let y = 52; y <= 56; y += 1) {
    for (let x = 29; x <= 35; x += 1) {
      dst.setPixel(x + ox, y + oy, y <= 54 ? PAL.skinShad : PAL.skinBase);
    }
  }
}

/**
 * Natural 1-frame blink preserving brow (y=44) and cheek scar (y=49).
 */
function applyBlinkToHead(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let x = 28; x <= 32; x += 1) {
    canvas.setPixel(x + ox, 45 + oy, PAL.skinBase);
    canvas.setPixel(x + ox, 46 + oy, PAL.skinMid);
    canvas.setPixel(x + ox, 47 + oy, PAL.inkDark);
    canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
  }
  for (let x = 37; x <= 40; x += 1) {
    canvas.setPixel(x + ox, 45 + oy, PAL.skinBase);
    canvas.setPixel(x + ox, 46 + oy, PAL.skinMid);
    canvas.setPixel(x + ox, 47 + oy, PAL.inkDark);
    canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
  }
}

/**
 * Joyful celebration grin & optional '^ ^' happy eyes.
 */
function applyVictoryExpression(canvas, dx = 0, dy = 0, happyEyes = false) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let x = 30; x <= 37; x += 1) {
    canvas.setPixel(x + ox, 50 + oy, PAL.white);
    canvas.setPixel(x + ox, 51 + oy, x >= 31 && x <= 36 ? PAL.vestBase : PAL.white);
  }
  for (let x = 31; x <= 36; x += 1) {
    canvas.setPixel(x + ox, 52 + oy, PAL.inkDark);
  }

  if (happyEyes) {
    for (let x = 28; x <= 32; x += 1) {
      canvas.setPixel(x + ox, 45 + oy, PAL.skinBase);
      canvas.setPixel(x + ox, 46 + oy, x === 30 ? PAL.inkDark : PAL.skinBase);
      canvas.setPixel(x + ox, 47 + oy, x === 29 || x === 31 ? PAL.inkDark : PAL.skinBase);
      canvas.setPixel(x + ox, 48 + oy, x === 28 || x === 32 ? PAL.inkDark : PAL.skinBase);
    }
    for (let x = 37; x <= 40; x += 1) {
      canvas.setPixel(x + ox, 45 + oy, PAL.skinBase);
      canvas.setPixel(x + ox, 46 + oy, x === 38 || x === 39 ? PAL.inkDark : PAL.skinBase);
      canvas.setPixel(x + ox, 47 + oy, x === 37 || x === 40 ? PAL.inkDark : PAL.skinBase);
      canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
    }
  }
}

/**
 * Draws an articulated or Gomu-Gomu elastic arm along a quadratic Bezier curve.
 * @param {number} elasticTaper - 0.12 for normal bent arms, 0.38 for high-tension Gomu stretch.
 */
function drawGomuArm(dst, x0, y0, cx, cy, x1, y1, radius = 1.65, fistMode = 'fist', elasticTaper = 0.12) {
  const armLayer = new PixelCanvas(FRAME_W, FRAME_H);
  const steps = Math.max(Math.ceil((Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)) * 2), 20);

  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const inv = 1 - t;
    const x = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
    const y = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
    const r = Math.max(1.05, radius * (1 - elasticTaper * Math.sin(t * Math.PI)));
    armLayer.ellipse(x, y, r, r, PAL.skinBase);
    armLayer.setPixel(Math.round(x - r * 0.35), Math.round(y - r * 0.25), PAL.skinHi);
    armLayer.setPixel(Math.round(x + r * 0.35), Math.round(y + r * 0.35), PAL.skinMid);
  }

  const fx = Math.round(x1);
  const fy = Math.round(y1);
  if (fistMode === 'grab') {
    armLayer.ellipse(fx, fy, 2.35, 2.15, PAL.skinBase);
    armLayer.setPixel(fx - 1, fy - 2, PAL.skinHi);
    armLayer.setPixel(fx + 1, fy - 2, PAL.skinHi);
    armLayer.setPixel(fx - 2, fy - 1, PAL.skinShad);
    armLayer.setPixel(fx + 2, fy, PAL.skinMid);
    armLayer.setPixel(fx, fy - 1, PAL.skinShad);
  } else {
    armLayer.ellipse(fx, fy, 2.35, 2.15, PAL.skinBase);
    armLayer.setPixel(fx - 1, fy - 1, PAL.skinHi);
    armLayer.setPixel(fx, fy - 1, PAL.skinHi);
    armLayer.setPixel(fx + 1, fy + 1, PAL.skinShad);
    armLayer.setPixel(fx, fy + 1, PAL.skinMid);
  }

  armLayer.applyPixelOutline(PAL.ink);
  blitLayer(dst, armLayer, 0, 0);
}

/**
 * Draws a bent/crouched/tucked leg + sandal with zero blue bleed below the white cuff.
 * Order: lower skin shin -> sandal -> blue thigh (stops above cuff) -> white cuff -> 1px outline.
 */
function drawBentLeg(dst, hipX, hipY, kneeX, kneeY, footX, footY, isLeft, withCuff = true) {
  const leg = new PixelCanvas(FRAME_W, FRAME_H);

  // 1. Lower shin (skin) from knee/cuff to ankle
  leg.line(kneeX, withCuff ? kneeY + 1 : hipY, footX, footY - 2, PAL.skinBase, 2.4);
  leg.setPixel(footX - 1, footY - 2, PAL.skinMid);

  // 2. Sandal sole & strap
  const dir = isLeft ? -1 : 1;
  leg.line(footX - 2, footY, footX + 2 + dir, footY, PAL.sashShad, 1.4);
  leg.setPixel(footX, footY - 1, PAL.vestDark);
  leg.setPixel(footX + dir, footY - 1, PAL.skinBase);

  if (withCuff) {
    // 3. Blue shorts thigh stopping cleanly ABOVE cuff so zero blue leaks below
    leg.line(hipX, hipY, kneeX, kneeY - 3.2, PAL.shortsBase, 3.0);
    leg.setPixel(kneeX, kneeY - 3, PAL.shortsHi);

    // 4. Crisp 2px-tall white rolled cuff covering kneeY-1..kneeY
    leg.line(kneeX - 2, kneeY - 1, kneeX + 2, kneeY - 1, PAL.cuffWhite, 1.3);
    leg.line(kneeX - 2, kneeY, kneeX + 2, kneeY, PAL.cuffShad, 1.1);
    for (let cx = kneeX - 3; cx <= kneeX + 3; cx += 1) {
      for (let cy = kneeY + 1; cy <= kneeY + 2; cy += 1) {
        const pBelow = leg.getPixel(cx, cy);
        if (pBelow[3] > 0 && pBelow[2] > pBelow[0] + 15) {
          leg.setPixel(cx, cy, PAL.skinBase);
        }
      }
    }
  }

  leg.applyPixelOutline(PAL.ink);
  blitLayer(dst, leg, 0, 0);
}

function drawDustPuffs(dst, cx, y, spread = 12) {
  // Grounded two-tone landing dust puffs with soft outline-free dissipation
  dst.ellipse(cx - spread, y - 1, 3.8, 1.8, PAL.dustMid);
  dst.ellipse(cx - spread + 1, y - 2.5, 2.4, 1.4, PAL.dustLight);
  dst.setPixel(cx - spread - 4, y - 2, PAL.dustLight);

  dst.ellipse(cx + spread, y - 1, 3.8, 1.8, PAL.dustMid);
  dst.ellipse(cx + spread - 1, y - 2.5, 2.4, 1.4, PAL.dustLight);
  dst.setPixel(cx + spread + 4, y - 2, PAL.dustLight);
}

/* ----------------------------- ANIMATION BUILDERS ----------------------------- */

function buildIdleFrames(L) {
  // 6 frames @ 6 FPS nominal, varied durationMs summing to 1000 ms
  const specs = [
    { desc: 'Neutral idle stance at anchor {32,91}', durationMs: 220, bodyY: 0, headY: 0, hatY: 0, sashX: 0, blink: false },
    { desc: 'Inhale begin: head/torso rising, sash tail +1px right', durationMs: 160, bodyY: 0, headY: -1, hatY: 0, sashX: 1, blink: false },
    { desc: 'Inhale peak hold: upper body +1px up, clean shoulder join', durationMs: 220, bodyY: -1, headY: -1, hatY: -1, sashX: 1, blink: false },
    { desc: 'Quick 1-frame natural blink + exhale begin, hat trails', durationMs: 85, bodyY: 0, headY: 0, hatY: -1, sashX: 0, blink: true },
    { desc: 'Exhale settle: eyes open, sash follow-through -1px left', durationMs: 155, bodyY: 0, headY: 0, hatY: 0, sashX: -1, blink: false },
    { desc: 'Weight recovery back to neutral loop point', durationMs: 160, bodyY: 0, headY: 0, hatY: 0, sashX: 0, blink: false },
  ];

  return specs.map((s) => {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    blitLayer(c, L.shorts, 0, s.bodyY);
    drawNeckBridge(c, 0, s.bodyY);
    blitLayer(c, L.torso, 0, s.bodyY);
    blitLayer(c, L.sashTail, s.sashX, s.bodyY);
    blitLayer(c, L.leftArm, 0, s.bodyY);
    blitLayer(c, L.rightArm, 0, s.bodyY);
    blitLayer(c, L.head, 0, s.headY);
    if (s.blink) applyBlinkToHead(c, 0, s.headY);
    blitLayer(c, L.hat, 0, s.hatY);
    return { canvas: c, desc: s.desc, durationMs: s.durationMs };
  });
}

function buildClimbFrames(L) {
  // 8 frames @ 12 FPS nominal (667 ms total, loop: false)
  const frames = [];

  // 1. Anticipation crouch with real knee bend & clean neck
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 26, 77, 23, 83, 23, 90, true);
    drawBentLeg(c, 36, 77, 39, 83, 39, 89, false);
    drawGomuArm(c, 23, 59, 18, 65, 19, 71, 1.65, 'fist', 0.10);
    drawGomuArm(c, 40, 59, 45, 65, 44, 71, 1.65, 'fist', 0.10);
    blitSquashedWaist(c, L, 2, 1.04, 0.92, 0.94);
    drawNeckBridge(c, 0, 2);
    blitLayer(c, L.sashTail, 1, 2);
    blitLayer(c, L.head, 0, 2);
    blitLayer(c, L.hat, 0, 2);
    frames.push({ canvas: c, durationMs: 100, desc: 'Anticipation crouch with bent knees before Gomu Gomu reach' });
  }

  // 2. Gomu Gomu elastic right-arm shoot upward (tapered mid-stretch, behind hat & vest)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    drawGomuArm(c, 40, 58, 47, 33, 42, 7, 1.7, 'grab', 0.36);
    blitLayer(c, L.shorts, 0, 0);
    drawNeckBridge(c, 0, 0);
    blitLayer(c, L.torso, 0, 0);
    blitLayer(c, L.sashTail, 1, 0);
    blitLayer(c, L.leftArm, 0, 0);
    blitLayer(c, L.head, 0, -1);
    blitLayer(c, L.hat, -1, 0);
    frames.push({ canvas: c, durationMs: 70, desc: 'Gomu Gomu elastic right-arm shoot upward to y=7 with rubber taper' });
  }

  // 3. Peak grab & pull-up begin (clean skin shins, no blue bleed)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 26, 73, 23, 79, 22, 85, true);
    drawBentLeg(c, 36, 73, 39, 78, 39, 84, false);
    drawGomuArm(c, 23, 54, 17, 38, 20, 22, 1.6, 'grab', 0.22);
    drawGomuArm(c, 40, 54, 45, 29, 41, 6, 1.7, 'grab', 0.34);
    blitLayer(c, L.shorts, 0, -4);
    drawNeckBridge(c, 0, -4);
    blitLayer(c, L.torso, 0, -4);
    blitLayer(c, L.sashTail, 1, -3);
    blitLayer(c, L.head, 0, -5);
    blitLayer(c, L.hat, 0, -4);
    frames.push({ canvas: c, durationMs: 75, desc: 'Right hand anchored at top, left reaching, body pulling -4px' });
  }

  // 4. Elastic pull-up stretch (-8px, tapered rubber reach, hat trails +2px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 27, 69, 23, 74, 24, 80, true);
    drawBentLeg(c, 36, 69, 40, 74, 39, 79, false);
    drawGomuArm(c, 23, 50, 17, 30, 22, 10, 1.65, 'grab', 0.32);
    drawGomuArm(c, 40, 50, 45, 33, 42, 18, 1.6, 'fist', 0.22);
    blitSquashedWaist(c, L, -8, 0.94, 1.08, 1.08);
    drawNeckBridge(c, 0, -8);
    blitLayer(c, L.sashTail, 0, -6);
    blitLayer(c, L.head, 0, -9);
    blitLayer(c, L.hat, 0, -7);
    frames.push({ canvas: c, durationMs: 70, desc: 'Elastic upward pull (-8px) with vertical stretch and hat drag' });
  }

  // 5. Peak tuck (-10px y, knees tucked high)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 27, 66, 22, 70, 24, 76, true);
    drawBentLeg(c, 36, 66, 41, 70, 39, 76, false);
    drawGomuArm(c, 23, 48, 16, 35, 21, 22, 1.6, 'fist', 0.14);
    drawGomuArm(c, 40, 48, 46, 35, 42, 24, 1.6, 'fist', 0.14);
    blitLayer(c, L.shorts, 0, -10);
    drawNeckBridge(c, 0, -10);
    blitLayer(c, L.torso, 0, -10);
    blitLayer(c, L.sashTail, -1, -8);
    blitLayer(c, L.head, 0, -10);
    blitLayer(c, L.hat, 0, -9);
    frames.push({ canvas: c, durationMs: 90, desc: 'Peak climb tuck (-10px) with knees gathered' });
  }

  // 6. Descent (-5px y) — legs & ankles connected cleanly to shorts cuffs!
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, -5);
    blitLayer(c, L.rightLeg, 0, -5);
    drawGomuArm(c, 23, 53, 17, 57, 17, 63, 1.6, 'fist', 0.10);
    drawGomuArm(c, 40, 53, 46, 57, 46, 63, 1.6, 'fist', 0.10);
    blitLayer(c, L.shorts, 0, -5);
    drawNeckBridge(c, 0, -5);
    blitLayer(c, L.torso, 0, -5);
    blitLayer(c, L.sashTail, 1, -4);
    blitLayer(c, L.head, 0, -5);
    blitLayer(c, L.hat, 0, -6);
    frames.push({ canvas: c, durationMs: 72, desc: 'Descent (-5px) with ankles connected cleanly to cuffs' });
  }

  // 7. Touchdown squash (real bent knees at y=90, relaxed natural arms, clean neck)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 32, 91, 12);
    drawBentLeg(c, 26, 77, 22, 83, 23, 90, true);
    drawBentLeg(c, 36, 77, 40, 83, 39, 89, false);
    drawGomuArm(c, 23, 60, 18, 66, 20, 72, 1.65, 'fist', 0.10);
    drawGomuArm(c, 40, 60, 45, 66, 43, 72, 1.65, 'fist', 0.10);
    blitSquashedWaist(c, L, 2, 1.07, 0.90, 0.93);
    drawNeckBridge(c, 0, 2);
    blitLayer(c, L.sashTail, 1, 2);
    blitLayer(c, L.head, 0, 2);
    blitLayer(c, L.hat, 0, 3);
    frames.push({ canvas: c, durationMs: 105, desc: 'Touchdown squash at y=90 with bent knees and volume preservation' });
  }

  // 8. Recovery to anchor {32, 91}
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    blitLayer(c, L.shorts, 0, 0);
    blitLayer(c, L.torso, 0, 0);
    blitLayer(c, L.sashTail, 0, 0);
    blitLayer(c, L.leftArm, 0, 0);
    blitLayer(c, L.rightArm, 0, 0);
    blitLayer(c, L.head, 0, 0);
    blitLayer(c, L.hat, 0, 0);
    frames.push({ canvas: c, durationMs: 85, desc: 'Clean recovery to neutral anchor {32,91}' });
  }

  return frames;
}

function buildLandFrames(L) {
  // 4 frames @ 12 FPS nominal (333 ms total, loop: false)
  const frames = [];

  // 1. True airborne falling pose (-4px, single cuff from L.shorts, skin shins bent back, arms up)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 25, 75, 24, 78, 22, 84, true, false);
    drawBentLeg(c, 37, 75, 39, 78, 40, 83, false, false);
    drawGomuArm(c, 23, 54, 15, 51, 14, 44, 1.6, 'fist', 0.12);
    drawGomuArm(c, 40, 54, 48, 51, 49, 44, 1.6, 'fist', 0.12);
    blitLayer(c, L.shorts, 0, -4);
    drawNeckBridge(c, 0, -4);
    blitLayer(c, L.torso, 0, -4);
    blitLayer(c, L.sashTail, 1, -5);
    blitLayer(c, L.head, 0, -4);
    blitLayer(c, L.hat, 0, -5);
    frames.push({ canvas: c, durationMs: 70, desc: 'Airborne fall pose (-4px): legs tucked, arms up from air drag' });
  }

  // 2. Heavy impact squash (bent knees outward, wider silhouette, feet at y=90, dust puffs)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 32, 91, 13);
    drawBentLeg(c, 26, 78, 21, 84, 23, 90, true);
    drawBentLeg(c, 36, 78, 41, 84, 39, 89, false);
    drawGomuArm(c, 23, 60, 16, 65, 17, 71, 1.7, 'fist', 0.10);
    drawGomuArm(c, 40, 60, 47, 65, 46, 71, 1.7, 'fist', 0.10);
    blitSquashedWaist(c, L, 3, 1.10, 0.87, 0.91);
    drawNeckBridge(c, 0, 3);
    blitLayer(c, L.sashTail, 2, 3);
    blitLayer(c, L.head, 0, 3);
    blitLayer(c, L.hat, 0, 4);
    frames.push({ canvas: c, durationMs: 115, desc: 'Heavy impact squash (+3px down, knees bent out, dust puffs)' });
  }

  // 3. Visible upward rebound (-1px body, +1px hat/sash bounce, zero torso/arm gap)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    blitLayer(c, L.shorts, 0, -1);
    drawNeckBridge(c, 0, -1);
    blitLayer(c, L.torso, 0, -1);
    blitLayer(c, L.sashTail, 0, 1);
    blitLayer(c, L.leftArm, 0, -1);
    blitLayer(c, L.rightArm, 0, -1);
    blitLayer(c, L.head, 0, -1);
    blitLayer(c, L.hat, 0, -2);
    frames.push({ canvas: c, durationMs: 75, desc: 'Upward rebound (-1px body, hat -2px / sash +1px bounce)' });
  }

  // 4. Settle to neutral
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    blitLayer(c, L.shorts, 0, 0);
    blitLayer(c, L.torso, 0, 0);
    blitLayer(c, L.sashTail, 0, 0);
    blitLayer(c, L.leftArm, 0, 0);
    blitLayer(c, L.rightArm, 0, 0);
    blitLayer(c, L.head, 0, 0);
    blitLayer(c, L.hat, 0, 0);
    frames.push({ canvas: c, durationMs: 73, desc: 'Settled neutral posture at anchor {32,91}' });
  }

  return frames;
}

function buildVictoryFrames(L) {
  // 6 frames @ 8 FPS nominal (750 ms total, loop: true)
  const frames = [];

  // 1. Anticipation crouch (bent knees, clean neck, arms coiled)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 26, 77, 23, 83, 23, 90, true);
    drawBentLeg(c, 36, 77, 39, 83, 39, 89, false);
    drawGomuArm(c, 23, 59, 19, 65, 20, 71, 1.65, 'fist', 0.10);
    drawGomuArm(c, 40, 59, 44, 65, 43, 71, 1.65, 'fist', 0.10);
    blitSquashedWaist(c, L, 2, 1.05, 0.92, 0.94);
    drawNeckBridge(c, 0, 2);
    blitLayer(c, L.sashTail, 1, 2);
    blitLayer(c, L.head, 0, 2);
    applyVictoryExpression(c, 0, 2, false);
    blitLayer(c, L.hat, 0, 2);
    frames.push({ canvas: c, durationMs: 110, desc: 'Celebration anticipation crouch (+2px) with bent knees' });
  }

  // 2. Leap upward (-4px, both arms thrusting up in V, single cuff from L.shorts)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 25, 75, 24, 78, 22, 84, true, false);
    drawBentLeg(c, 37, 75, 39, 78, 40, 83, false, false);
    drawGomuArm(c, 23, 54, 14, 39, 14, 22, 1.7, 'fist', 0.12);
    drawGomuArm(c, 40, 54, 49, 39, 49, 22, 1.7, 'fist', 0.12);
    blitLayer(c, L.shorts, 0, -4);
    drawNeckBridge(c, 0, -4);
    blitLayer(c, L.torso, 0, -4);
    blitLayer(c, L.sashTail, 1, -3);
    blitLayer(c, L.head, 0, -4);
    applyVictoryExpression(c, 0, -4, false);
    blitLayer(c, L.hat, 0, -3);
    frames.push({ canvas: c, durationMs: 95, desc: 'Energetic leap (-4px) with both fists thrusting upward' });
  }

  // 3. Peak triumph (-6px, curved V-arms, beaming ^ ^ grin)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 26, 71, 22, 76, 23, 82, true);
    drawBentLeg(c, 36, 71, 40, 76, 39, 82, false);
    drawGomuArm(c, 23, 52, 13, 34, 16, 17, 1.7, 'fist', 0.12);
    drawGomuArm(c, 40, 52, 50, 34, 47, 17, 1.7, 'fist', 0.12);
    blitLayer(c, L.shorts, 0, -6);
    drawNeckBridge(c, 0, -6);
    blitLayer(c, L.torso, 0, -6);
    blitLayer(c, L.sashTail, 2, -5);
    blitLayer(c, L.head, 0, -6);
    applyVictoryExpression(c, 0, -6, true);
    blitLayer(c, L.hat, 0, -6);
    frames.push({ canvas: c, durationMs: 160, desc: 'Apex triumph (-6px): double fist pump high, beaming ^ ^ grin' });
  }

  // 4. Landing squash with curved right fist held high
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, -1, 0);
    blitLayer(c, L.rightLeg, 1, 0);
    drawGomuArm(c, 40, 58, 50, 44, 46, 24, 1.7, 'fist', 0.10);
    blitSquashedWaist(c, L, 1, 1.04, 0.95, 0.96);
    drawNeckBridge(c, 0, 1);
    blitLayer(c, L.sashTail, 1, 1);
    drawGomuArm(c, 23, 58, 16, 63, 20, 68, 1.7, 'fist', 0.10);
    blitLayer(c, L.head, 0, 1);
    applyVictoryExpression(c, 0, 1, true);
    blitLayer(c, L.hat, 0, 2);
    frames.push({ canvas: c, durationMs: 100, desc: 'Landing into heroic stance, curved right arm raised' });
  }

  // 5. Iconic Luffy victory hold (dynamic curved right fist skyward, left hand on hip)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    drawGomuArm(c, 40, 56, 50, 38, 45, 20, 1.7, 'fist', 0.10);
    blitLayer(c, L.shorts, 0, 0);
    drawNeckBridge(c, 0, 0);
    blitLayer(c, L.torso, 0, 0);
    blitLayer(c, L.sashTail, 2, 0);
    drawGomuArm(c, 23, 57, 16, 62, 20, 67, 1.7, 'fist', 0.10);
    blitLayer(c, L.head, 0, 0);
    applyVictoryExpression(c, 0, 0, true);
    blitLayer(c, L.hat, 0, 0);
    frames.push({ canvas: c, durationMs: 175, desc: 'Heroic victory hold: dynamic curved fist pump, left on hip' });
  }

  // 6. Smooth loop bridge: right arm sweeps down partway toward victory_01
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(c, L.leftLeg, 0, 0);
    blitLayer(c, L.rightLeg, 0, 0);
    drawGomuArm(c, 40, 57, 49, 49, 46, 56, 1.7, 'fist', 0.10);
    blitLayer(c, L.shorts, 0, 1);
    drawNeckBridge(c, 0, 1);
    blitLayer(c, L.torso, 0, 1);
    blitLayer(c, L.sashTail, 1, 1);
    drawGomuArm(c, 23, 58, 17, 63, 21, 69, 1.65, 'fist', 0.10);
    blitLayer(c, L.head, 0, 1);
    applyVictoryExpression(c, 0, 1, false);
    blitLayer(c, L.hat, 0, 1);
    frames.push({ canvas: c, durationMs: 110, desc: 'Right arm sweeps down smoothly to bridge loop back to victory_01' });
  }

  return frames;
}

/* ----------------------------- CONTACT SHEET RENDERER ----------------------------- */
function buildContactSheet(animations, sheetCols) {
  const scale = 3;
  const pad = 10;
  const labelH = 16;
  const cellW = FRAME_W * scale;
  const cellH = FRAME_H * scale;
  const rows = animations.length;
  const width = pad * 2 + sheetCols * cellW + (sheetCols - 1) * 6;
  const height = pad * 2 + rows * (cellH + labelH) + (rows - 1) * 10;

  const out = new PixelCanvas(width, height);
  out.rect(0, 0, width, height, [20, 24, 38, 255]);

  animations.forEach((anim, rowIdx) => {
    const ry = pad + rowIdx * (cellH + labelH + 10);
    for (let col = 0; col < sheetCols; col += 1) {
      const rx = pad + col * (cellW + 6);
      const isFilled = col < anim.frames.length;
      out.rect(rx, ry + labelH, cellW, cellH, isFilled ? [30, 36, 56, 255] : [22, 26, 42, 255]);
      const baseLineY = ry + labelH + ANCHOR_Y * scale;
      out.rect(rx, baseLineY, cellW, 1, [65, 80, 120, 255]);

      if (!isFilled) continue;
      const src = anim.frames[col].canvas;
      for (let py = 0; py < FRAME_H; py += 1) {
        for (let px = 0; px < FRAME_W; px += 1) {
          const rgba = src.getPixel(px, py);
          if (rgba[3] === 0) continue;
          out.rect(rx + px * scale, ry + labelH + py * scale, scale, scale, rgba);
        }
      }
    }
  });

  return out;
}

/* ----------------------------- MAIN ----------------------------- */
function main() {
  if (!fs.existsSync(REF_PATH)) {
    throw new Error(`Immutable reference not found: ${REF_PATH}`);
  }
  const ref = decodePngToCanvas(REF_PATH);
  const layers = segmentLuffyLayers(ref);

  const animations = [
    { name: 'idle', fps: 6, loop: true, frames: buildIdleFrames(layers) },
    { name: 'climb', fps: 12, loop: false, frames: buildClimbFrames(layers) },
    { name: 'land', fps: 12, loop: false, frames: buildLandFrames(layers) },
    { name: 'victory', fps: 8, loop: true, frames: buildVictoryFrames(layers) },
  ];

  fs.mkdirSync(FRAMES_DIR, { recursive: true });

  const maxCols = Math.max(...animations.map((a) => a.frames.length));
  const sheet = new PixelCanvas(FRAME_W * maxCols, FRAME_H * animations.length);
  const metadataAnims = {};

  animations.forEach((anim, rowIdx) => {
    const frameList = [];
    let totalMs = 0;

    anim.frames.forEach((f, colIdx) => {
      const idxStr = String(colIdx + 1).padStart(2, '0');
      const fileName = `${anim.name}_${idxStr}.png`;
      fs.writeFileSync(path.join(FRAMES_DIR, fileName), encodePng(f.canvas));
      f.canvas.blitTo(sheet, colIdx * FRAME_W, rowIdx * FRAME_H);
      totalMs += f.durationMs;
      frameList.push({
        index: colIdx,
        file: `frames/${fileName}`,
        durationMs: f.durationMs,
        description: f.desc,
      });
    });

    metadataAnims[anim.name] = {
      row: rowIdx,
      frameCount: anim.frames.length,
      fps: anim.fps,
      durationMs: totalMs,
      loop: anim.loop,
      frames: frameList,
    };
  });

  const metadata = {
    character: 'luffy',
    version: '3.1-pilot-2H-pass2',
    reference: 'src/assets/avatars/_art_review/v3_1/luffy_v3_1.png',
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    anchor: { x: ANCHOR_X, y: ANCHOR_Y },
    sheetColumns: maxCols,
    sheetRows: animations.length,
    animations: metadataAnims,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'spritesheet.png'), encodePng(sheet));
  fs.writeFileSync(path.join(OUT_DIR, 'metadata.json'), JSON.stringify(metadata, null, 2) + '\n', 'utf8');

  const contactSheet = buildContactSheet(animations, maxCols);
  fs.writeFileSync(path.join(OUT_DIR, 'contact_sheet_pilot.png'), encodePng(contactSheet));

  console.log('Generated Luffy V3.1 Pilot (Pass 2) successfully:', {
    outDir: OUT_DIR,
    sheetSize: `${sheet.width}x${sheet.height}`,
    contactSheetSize: `${contactSheet.width}x${contactSheet.height}`,
    totalFrames: animations.reduce((acc, a) => acc + a.frames.length, 0),
  });
}

main();
