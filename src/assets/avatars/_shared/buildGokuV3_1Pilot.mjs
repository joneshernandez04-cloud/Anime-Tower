#!/usr/bin/env node
/**
 * Goku V3.1 Full Animation Pilot (Batch 2I - Pass 1)
 *
 * Non-destructive anatomical-layer animation builder using the immutable
 * src/assets/avatars/_art_review/v3_1/goku_v3_1.png (64x96 RGBA, anchor {32, 91}).
 *
 * Animations (24 frames total):
 *  - idle    (6f, loop: true):  Martial guard breathing, hair & belt sway, 1f natural blink
 *  - climb   (8f, loop: false): Bukujutsu ki-burst flight ascent (crouch -> ki launch -> dynamic flight -> soft hover/land)
 *  - land    (4f, loop: false): Controlled descent -> balanced squash touchdown -> martial rebound -> guard rest
 *  - victory (6f, loop: true):  Energetic raised-fist pump, joyful wide grin, hair/belt follow-through, seamless loop
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PixelCanvas,
  FRAME_W,
  FRAME_H,
  decodePngToCanvas,
  extractLayer,
  blitLayer,
  blitTransformed,
  drawDustPuffs,
  drawAuraPlume,
  writePilotOutputs,
} from './pilotAnimUtils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '..');
const REF_PATH = path.join(AVATARS_DIR, '_art_review', 'v3_1', 'goku_v3_1.png');
const OUT_DIR = path.join(AVATARS_DIR, '_art_review', 'animation_pilots', 'goku');

/* ----------------------------- V3.1 GOKU PALETTE ----------------------------- */
const PAL = {
  ink: [0, 6, 31, 255],
  inkSoft: [15, 26, 50, 255],
  hairHi: [98, 121, 136, 255],
  hairMid: [32, 52, 68, 255],
  skinHi: [251, 195, 152, 255],
  skinBase: [249, 186, 141, 255],
  skinMid: [212, 116, 77, 255],
  skinShad: [149, 72, 51, 255],
  giHi: [255, 152, 42, 255],
  giBase: [244, 116, 13, 255],
  giMid: [195, 76, 12, 255],
  giShad: [115, 24, 11, 255],
  blueHi: [62, 118, 212, 255],
  blueBase: [35, 82, 178, 255],
  blueMid: [16, 42, 108, 255],
  blueShad: [5, 16, 58, 255],
  bootRed: [187, 33, 29, 255],
  bootRedDark: [110, 18, 28, 255],
  bootYellow: [188, 138, 42, 255],
  white: [242, 246, 252, 255],
  mouthInside: [142, 34, 38, 255],
  // Ki energy flight aura (cyan-white core + golden-white sparks)
  kiOuter: [64, 178, 255, 145],
  kiMid: [142, 224, 255, 190],
  kiCore: [238, 250, 255, 235],
  kiGold: [255, 224, 118, 230],
  kiGoldSoft: [255, 196, 64, 165],
  dustLight: [225, 236, 248, 195],
  dustMid: [152, 170, 196, 150],
};

/* ----------------------------- LAYER EXTRACTION ----------------------------- */
function extractGokuLayers(ref) {
  // Right arm (viewer's right, Goku's left raised fist & forearm)
  const isRightArm = (x, y) =>
    (y >= 51 && y <= 55 && x >= 44) ||
    (y >= 56 && y <= 66 && x >= 40);

  // Left arm (viewer's left, Goku's right guard fist & bicep, including top shoulder edge at y=53..54)
  const isLeftArm = (x, y) =>
    (y === 53 && x <= 24) ||
    (y >= 54 && y <= 57 && x <= 23) ||
    (y >= 58 && y <= 66 && x <= 28);

  // Head & spiky hair (above y=55, excluding right fist and left shoulder cap at y=53..54)
  const isHead = (x, y) =>
    (y <= 50) ||
    (y >= 51 && y <= 52 && x <= 42) ||
    (y === 53 && x >= 25 && x <= 42) ||
    (y === 54 && x >= 24 && x <= 42);

  // Outer hair spikes with 2px overlap into scalp so +/-1px secondary sway NEVER opens a seam
  const isLeftSpikes = (x, y) => y >= 37 && y <= 47 && x <= 25;
  const isTopSpike = (x, y) => y >= 23 && y <= 33 && x >= 27 && x <= 39;
  const isRightSpikes = (x, y) => y >= 30 && y <= 45 && x >= 40;

  // Blue hanging belt sash tails between legs
  const isBeltTails = (x, y, px) => {
    if (y < 68 || y > 79 || x < 28 || x > 35) return false;
    const [r, g, b] = px;
    // Blue cloth or dark outline belonging to the central hanging tails
    const isOrange = r > 150 && g > 50 && b < 60;
    return !isOrange && (x >= 29 && x <= 34 || (y >= 76 && x >= 28 && x <= 33));
  };

  // Torso (gi chest, blue undershirt, belt knot)
  const isTorso = (x, y) =>
    y >= 54 && y <= 67 && !isHead(x, y) && !isLeftArm(x, y) && !isRightArm(x, y);

  // Lower body / legs
  const isLegs = (x, y, px) => y >= 68 && !isBeltTails(x, y, px);
  const isLeftLeg = (x, y, px) => y >= 68 && x <= 30 && !isBeltTails(x, y, px);
  const isRightLeg = (x, y, px) => y >= 68 && x >= 34 && !isBeltTails(x, y, px);

  const head = extractLayer(ref, isHead);
  // Head core retains scalp/ear base (y>=31, x=23..42) so moving spikes never expose transparent slits
  const headCore = extractLayer(
    ref,
    (x, y) =>
      isHead(x, y) &&
      !(y <= 30 && x >= 27 && x <= 39) &&
      !(y >= 37 && y <= 47 && x <= 22) &&
      !(y >= 30 && y <= 45 && x >= 43)
  );
  const leftSpikes = extractLayer(ref, isLeftSpikes);
  const topSpike = extractLayer(ref, isTopSpike);
  const rightSpikes = extractLayer(ref, isRightSpikes);
  const torso = extractLayer(ref, isTorso);
  const leftArm = extractLayer(ref, isLeftArm);
  const rightArm = extractLayer(ref, isRightArm);
  const beltTails = extractLayer(ref, isBeltTails);
  const legs = extractLayer(ref, isLegs);
  const leftLeg = extractLayer(ref, isLeftLeg);
  const rightLeg = extractLayer(ref, isRightLeg);

  // Build legs with solid orange gi underfill behind central belt sash so belt sway never reveals holes
  const legsFilled = new PixelCanvas(FRAME_W, FRAME_H);
  legsFilled.rect(27, 67, 10, 6, PAL.giBase);
  legsFilled.rect(28, 72, 8, 2, PAL.giMid);
  legsFilled.rect(29, 74, 6, 1, PAL.giShad);
  legsFilled.rect(29, 75, 6, 1, PAL.ink);
  blitLayer(legs, legsFilled, 0, 0);

  // Build torso with clean underfill behind neck, shoulders, and fists (no stray overhang under left ear)
  const torsoFilled = new PixelCanvas(FRAME_W, FRAME_H);
  // Tight neck underfill strictly under chin (x=29..36) so head/torso stretch never opens a neck slit
  torsoFilled.rect(29, 54, 8, 3, PAL.skinMid);
  // Orange gi chest & blue shoulder fill behind arms
  torsoFilled.ellipse(31, 61, 8.5, 5.5, PAL.giBase);
  torsoFilled.ellipse(27, 62, 4.0, 4.0, PAL.giMid);
  torsoFilled.ellipse(38, 60, 4.0, 4.0, PAL.giBase);
  torsoFilled.ellipse(24, 58, 2.6, 2.2, PAL.blueBase);
  torsoFilled.ellipse(40, 58, 2.6, 2.2, PAL.blueBase);
  torsoFilled.rect(24, 65, 15, 3, PAL.blueMid);
  torsoFilled.applyPixelOutline(PAL.ink);
  blitLayer(torso, torsoFilled, 0, 0);

  return {
    head,
    headCore,
    leftSpikes,
    topSpike,
    rightSpikes,
    torso,
    torsoFilled,
    leftArm,
    rightArm,
    beltTails,
    legs: legsFilled,
    leftLeg,
    rightLeg,
  };
}

/* ----------------------------- FACE EXPRESSIONS ----------------------------- */
/**
 * Natural 1-frame blink on Goku's eyes (x=30..33 & x=37..39, y=48..50)
 * without touching his confident smile or eyebrows.
 */
function applyBlink(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  // Viewer's left eye (x=30..33, y=48..50)
  for (let x = 30; x <= 33; x += 1) {
    canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
    canvas.setPixel(x + ox, 49 + oy, PAL.skinMid);
    canvas.setPixel(x + ox, 50 + oy, PAL.ink);
  }
  // Viewer's right eye (x=37..39, y=48..50)
  for (let x = 37; x <= 39; x += 1) {
    canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
    canvas.setPixel(x + ox, 49 + oy, PAL.skinMid);
    canvas.setPixel(x + ox, 50 + oy, PAL.ink);
  }
}

/**
 * Determined focused expression for ki flight ascent.
 */
function applyFlightFocus(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  // Subtle confident smirk
  canvas.setPixel(34 + ox, 54 + oy, PAL.skinShad);
  canvas.setPixel(35 + ox, 54 + oy, PAL.white);
  canvas.setPixel(36 + ox, 54 + oy, PAL.white);
  canvas.setPixel(37 + ox, 53 + oy, PAL.skinShad);
}

/**
 * Joyful Goku celebration grin & optional '^ ^' happy eyes.
 */
function applyVictoryFace(canvas, dx = 0, dy = 0, happyEyes = true) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  // Broad joyful open grin at y=53..55, x=32..37
  for (let x = 32; x <= 37; x += 1) {
    canvas.setPixel(x + ox, 53 + oy, x === 32 || x === 37 ? PAL.skinShad : PAL.white);
    canvas.setPixel(x + ox, 54 + oy, x >= 33 && x <= 36 ? PAL.mouthInside : PAL.white);
  }
  for (let x = 33; x <= 36; x += 1) {
    canvas.setPixel(x + ox, 55 + oy, PAL.ink);
  }

  if (happyEyes) {
    // Left happy '^' eye (x=30..33, y=48..50)
    for (let x = 30; x <= 33; x += 1) {
      canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
      canvas.setPixel(x + ox, 49 + oy, x === 31 || x === 32 ? PAL.ink : PAL.skinBase);
      canvas.setPixel(x + ox, 50 + oy, x === 30 || x === 33 ? PAL.ink : PAL.skinBase);
    }
    // Right happy '^' eye (x=37..39, y=48..50)
    for (let x = 37; x <= 39; x += 1) {
      canvas.setPixel(x + ox, 48 + oy, PAL.skinBase);
      canvas.setPixel(x + ox, 49 + oy, x === 38 ? PAL.ink : PAL.skinBase);
      canvas.setPixel(x + ox, 50 + oy, x === 37 || x === 39 ? PAL.ink : PAL.skinBase);
    }
  }
}

/* ----------------------------- PROCEDURAL LIMBS ----------------------------- */
/**
 * Draws an articulated Goku arm (blue sleeve cap -> muscular skin arm -> blue wristband -> clenched fist)
 * along a quadratic Bezier curve with crisp 1px dark outline.
 */
function drawGokuArm(dst, x0, y0, cx, cy, x1, y1, radius = 2.3) {
  const arm = new PixelCanvas(FRAME_W, FRAME_H);
  const steps = Math.max(
    Math.ceil((Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)) * 2),
    24
  );

  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const inv = 1 - t;
    const x = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
    const y = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;

    if (t < 0.26) {
      // Blue gi undershirt sleeve
      arm.ellipse(x, y, radius * 1.18, radius * 1.12, PAL.blueBase);
      arm.setPixel(Math.round(x - 1), Math.round(y - 1), PAL.blueHi);
    } else if (t > 0.70 && t < 0.89) {
      // Blue martial wristband
      arm.ellipse(x, y, radius * 1.12, radius * 1.08, PAL.blueBase);
      arm.setPixel(Math.round(x - 1), Math.round(y - 1), PAL.blueHi);
      arm.setPixel(Math.round(x + 1), Math.round(y + 1), PAL.blueShad);
    } else {
      // Muscular skin arm
      arm.ellipse(x, y, radius, radius, PAL.skinBase);
      arm.setPixel(Math.round(x - 1), Math.round(y - 1), PAL.skinHi);
      arm.setPixel(Math.round(x + 1), Math.round(y + 1), PAL.skinMid);
    }
  }

  // Clenched fist at (x1, y1)
  const fx = Math.round(x1);
  const fy = Math.round(y1);
  arm.ellipse(fx, fy, 2.9, 2.6, PAL.skinBase);
  arm.setPixel(fx - 1, fy - 1, PAL.skinHi);
  arm.setPixel(fx, fy - 1, PAL.skinHi);
  arm.setPixel(fx + 1, fy, PAL.skinMid);
  arm.setPixel(fx + 1, fy + 1, PAL.skinShad);
  arm.setPixel(fx - 1, fy + 1, PAL.skinMid);

  arm.applyPixelOutline(PAL.ink);
  blitLayer(arm, dst, 0, 0);
}

/**
 * Draws a baggy Goku martial-arts leg (full-volume orange gi trousers + chunky blue/yellow/red boot)
 * matching the reference sprite's silhouette weight.
 * Note: boot sole lands at bottomY (outline at bottomY + 1), so pass bottomY = 89 for y=90 ground contact.
 */
function drawGokuLeg(dst, hipX, hipY, kneeX, kneeY, ankleX, bottomY, footDir = 1) {
  const leg = new PixelCanvas(FRAME_W, FRAME_H);

  // 1. Chunky blue martial boot (bottom pixel at bottomY, outline will sit at bottomY + 1)
  const bootTopY = bottomY - 5;
  const toeX = ankleX + footDir * 4;
  // Upper boot cuff & shaft
  leg.ellipse(ankleX, bootTopY + 2, 3.3, 2.8, PAL.blueBase);
  // Foot body extending to toe
  leg.ellipse(ankleX + footDir * 1.6, bottomY - 1.5, 3.8, 1.9, PAL.blueBase);
  // Highlight on shin of boot
  leg.setPixel(Math.round(ankleX - footDir), Math.round(bootTopY + 1), PAL.blueHi);
  leg.setPixel(Math.round(ankleX), Math.round(bootTopY + 1), PAL.blueHi);
  // Yellow horizontal boot tie band
  leg.line(ankleX - 2, bootTopY + 2, ankleX + 2, bootTopY + 2, PAL.bootYellow, 1.1);
  // Red sole & toe cap
  leg.line(ankleX - footDir * 2, bottomY, toeX, bottomY, PAL.bootRed, 1.3);
  leg.setPixel(Math.round(toeX), Math.round(bottomY - 1), PAL.bootRed);

  // 2. Baggy orange gi trousers (thick thigh & flared lower leg stopping cleanly at bootTopY)
  const steps = 14;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = hipX + (kneeX - hipX) * t;
    const y = hipY + (kneeY - hipY) * t;
    const rx = 4.6 - t * 0.4;
    const ry = 4.2 - t * 0.3;
    leg.ellipse(x, y, rx, ry, PAL.giBase);
    leg.ellipse(x - 1, y - 1, rx * 0.55, ry * 0.5, PAL.giHi);
  }
  const calfEndY = bootTopY;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = kneeX + (ankleX - kneeX) * t;
    const y = kneeY + (calfEndY - kneeY) * t;
    const rx = 4.2 - t * 0.7;
    const ry = 3.8 - t * 0.6;
    leg.ellipse(x, y, rx, ry, PAL.giBase);
    leg.ellipse(x + 1, y + 1, rx * 0.55, ry * 0.45, PAL.giMid);
  }
  // Baggy trouser fold shadow near knee/cuff
  leg.line(kneeX + footDir * 1, kneeY + 1, ankleX + footDir * 1, calfEndY, PAL.giShad, 1.2);
  leg.ellipse(kneeX - footDir * 1, kneeY - 1, 2.0, 1.5, PAL.giHi);

  leg.applyPixelOutline(PAL.ink);
  blitLayer(leg, dst, 0, 0);
}

/**
 * Draws dynamic billowing blue belt sash tails for flight / victory follow-through.
 */
function drawDynamicBeltTails(dst, rootX, rootY, swayX = 0, liftY = 0) {
  const belt = new PixelCanvas(FRAME_W, FRAME_H);
  // Left tail
  belt.line(rootX - 1, rootY, rootX - 2 + swayX, rootY + 7 + liftY, PAL.blueBase, 2.1);
  belt.line(rootX - 1, rootY + 1, rootX - 2 + swayX, rootY + 5 + liftY, PAL.blueHi, 1.0);
  // Right tail
  belt.line(rootX + 1, rootY, rootX + 3 + swayX, rootY + 6 + liftY, PAL.blueMid, 2.0);
  belt.setPixel(Math.round(rootX + 2 + swayX), Math.round(rootY + 4 + liftY), PAL.blueBase);
  belt.applyPixelOutline(PAL.ink);
  blitLayer(belt, dst, 0, 0);
}

/**
 * Draws Goku's head with optional independent outer hair-spike secondary motion.
 */
function blitGokuHead(
  layers,
  dst,
  { dx = 0, dy = 0, topSpikeDy = 0, sideSpikeDx = 0, sideSpikeDy = 0 } = {}
) {
  blitLayer(layers.leftSpikes, dst, dx - sideSpikeDx, dy + sideSpikeDy);
  blitLayer(layers.topSpike, dst, dx, dy + topSpikeDy);
  blitLayer(layers.rightSpikes, dst, dx + sideSpikeDx, dy + sideSpikeDy);
  blitLayer(layers.headCore, dst, dx, dy);
}

/**
 * Draws a DBZ-style jagged flaming Bukujutsu ki aura wrapping behind Goku's torso & shoulders
 * plus downward-streaming propulsion jet streaks beneath his boots (no round bubble egg).
 */
function drawKiFlightAura(dst, cx, bodyCy, feetY, intensity = 1.0, phase = 0) {
  const outer = [
    PAL.kiOuter[0],
    PAL.kiOuter[1],
    PAL.kiOuter[2],
    Math.round(115 * intensity),
  ];
  const mid = [
    PAL.kiMid[0],
    PAL.kiMid[1],
    PAL.kiMid[2],
    Math.round(170 * intensity),
  ];
  const core = [
    PAL.kiCore[0],
    PAL.kiCore[1],
    PAL.kiCore[2],
    Math.round(215 * intensity),
  ];
  const gold = [
    PAL.kiGold[0],
    PAL.kiGold[1],
    PAL.kiGold[2],
    Math.round(210 * intensity),
  ];

  // 1. Subtle aura halo framing shoulders & upper body (drawn behind Goku)
  const auraRx = Math.round(15 + (phase % 2));
  const auraRy = Math.round(16 + ((phase + 1) % 2));
  drawAuraPlume(dst, cx, bodyCy, auraRx, auraRy, outer, mid, []);

  // 2. Tapered organic upward-flaring ki flame spikes flanking left & right of body
  const flicker = phase % 2 === 0 ? 0 : 2;
  const sideSpikes = [
    [cx - 16, bodyCy + 7, cx - 21, bodyCy - 9 - flicker, 2.9],
    [cx + 16, bodyCy + 6, cx + 21, bodyCy - 10 + flicker, 2.9],
    [cx - 12, bodyCy - 2, cx - 16, bodyCy - 17 + flicker, 2.3],
    [cx + 12, bodyCy - 3, cx + 16, bodyCy - 18 - flicker, 2.3],
  ];
  for (const [x0, y0, x1, y1, baseRx] of sideSpikes) {
    const steps = 14;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const sway = Math.sin(t * Math.PI + phase * 0.9) * 1.1;
      const sx = x0 + (x1 - x0) * t + sway;
      const sy = y0 + (y1 - y0) * t;
      if (sx < 2 || sx > FRAME_W - 3 || sy < 2 || sy > 89) continue;
      const w = Math.max(0.55, baseRx * Math.pow(1 - t, 0.85));
      dst.ellipse(sx, sy, w, Math.max(0.6, w * 0.85), outer);
      if (t < 0.65) {
        dst.ellipse(sx, sy, Math.max(0.5, w * 0.58), Math.max(0.5, w * 0.55), mid);
      }
      if (t < 0.35) {
        dst.setPixel(Math.round(sx), Math.round(sy), gold);
      }
    }
  }

  // 3. Tapered organic ki flame jets beneath boots (strictly clamped to y <= 90)
  const jetLen = Math.round(10 * intensity);
  const jets = [
    [cx - 10, feetY - 2, Math.min(89, feetY + jetLen - (phase % 2)), 3.2],
    [cx + 9, feetY - 5, Math.min(88, feetY + jetLen - 3 + (phase % 2)), 2.8],
    [cx - 1, feetY - 3, Math.min(90, feetY + jetLen + 1), 3.6],
  ];
  for (const [jx, jy0, jy1, startRx] of jets) {
    const span = jy1 - jy0;
    if (span > 2) {
      for (let s = 0; s <= span; s += 1) {
        const t = s / span;
        const y = jy0 + s;
        if (y > 90) break;
        const w = Math.max(0.6, startRx * (1 - t * 0.85));
        const xOff = Math.round(Math.sin(t * Math.PI * 1.5 + phase) * 0.8);
        dst.ellipse(jx + xOff, y, w, 0.9, outer);
        if (t < 0.72) {
          dst.ellipse(jx + xOff, y, Math.max(0.5, w * 0.6), 0.8, core);
        }
        if (t < 0.45) {
          dst.setPixel(jx + xOff, y, gold);
        }
      }
    }
  }

  // 4. Vertical energy sparks (2px tall clusters so zero orphan pixels, strictly <= y=89)
  const sparkCol = phase % 2 === 0 ? gold : core;
  const sparkCoords = [
    [cx - 19, bodyCy - 2 + (phase % 3)],
    [cx + 19, bodyCy - 4 - (phase % 2)],
    [cx - 6, Math.min(89, feetY + 5)],
    [cx + 5, Math.min(88, feetY + 3)],
  ];
  for (const [sx, sy] of sparkCoords) {
    if (sx >= 3 && sx <= FRAME_W - 4 && sy >= 4 && sy <= 89) {
      dst.setPixel(sx, sy, sparkCol);
      dst.setPixel(sx, sy - 1, sparkCol);
    }
  }
}

/**
 * Draws a celebratory golden-white victory sparkle (cross of 5px, zero orphans).
 */
function drawVictorySparkle(dst, cx, cy, big = true) {
  const col = big ? PAL.kiGold : PAL.kiCore;
  dst.setPixel(cx, cy, PAL.white);
  dst.setPixel(cx - 1, cy, col);
  dst.setPixel(cx + 1, cy, col);
  dst.setPixel(cx, cy - 1, col);
  dst.setPixel(cx, cy + 1, col);
  if (big) {
    dst.setPixel(cx - 2, cy, PAL.kiGoldSoft);
    dst.setPixel(cx + 2, cy, PAL.kiGoldSoft);
    dst.setPixel(cx, cy - 2, PAL.kiGoldSoft);
    dst.setPixel(cx, cy + 2, PAL.kiGoldSoft);
  }
}

/* ----------------------------- 1. IDLE (6f, loop) ----------------------------- */
function buildIdleFrames(ref, layers) {
  const frames = [];

  // idle_01: Neutral martial guard stance (reference)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(ref, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 155,
      description: 'Neutral martial arts guard stance grounded at y=90',
    });
  }

  // idle_02: Inhale rise — chest & guard fists lift -1px, hair trails slightly
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, -1);
    blitLayer(layers.beltTails, c, 1, -1);
    blitLayer(layers.leftArm, c, 1, -1);
    blitLayer(layers.rightArm, c, 0, -1);
    blitGokuHead(layers, c, { dx: 0, dy: -1, topSpikeDy: 1, sideSpikeDy: 1 });
    frames.push({
      canvas: c,
      durationMs: 140,
      description: 'Inhale rise: torso and guard fists lift 1px, hair tips trail, belt sways',
    });
  }

  // idle_03: Peak inhale hold — head & hair spikes lifted, alert guard pulse
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, -1);
    blitLayer(layers.beltTails, c, 0, -1);
    blitLayer(layers.leftArm, c, 0, -2);
    blitLayer(layers.rightArm, c, 1, -2);
    blitGokuHead(layers, c, { dx: 0, dy: -1, topSpikeDy: -1, sideSpikeDy: 0 });
    frames.push({
      canvas: c,
      durationMs: 165,
      description: 'Peak inhale hold: full martial guard lift, spiky hair apex',
    });
  }

  // idle_04: Snappy 1-frame natural blink as exhale begins
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, 0);
    blitLayer(layers.beltTails, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, -1);
    blitLayer(layers.rightArm, c, 0, -1);
    blitGokuHead(layers, c, { dx: 0, dy: 0, topSpikeDy: 0, sideSpikeDy: 0 });
    applyBlink(c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 85,
      description: 'Natural 1-frame blink while beginning exhale, confident smile preserved',
    });
  }

  // idle_05: Exhale settle — eyes open, subtle 1px knee/torso settle, belt counter-sway
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitTransformed(layers.legs, c, {
      pivotX: 31,
      pivotY: 90,
      scaleX: 1.02,
      scaleY: 0.97,
      dx: 0,
      dy: 0,
    });
    blitLayer(layers.torsoFilled, c, 0, 1);
    blitLayer(layers.beltTails, c, -1, 1);
    blitLayer(layers.leftArm, c, 0, 1);
    blitLayer(layers.rightArm, c, -1, 1);
    blitGokuHead(layers, c, { dx: 0, dy: 1, topSpikeDy: -1, sideSpikeDy: -1 });
    frames.push({
      canvas: c,
      durationMs: 150,
      description: 'Exhale settle: torso settles +1px with subtle knee weight, belt sways left',
    });
  }

  // idle_06: Recovery back to neutral with hair follow-through
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, 0);
    blitLayer(layers.beltTails, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, 0);
    blitLayer(layers.rightArm, c, 0, 0);
    blitGokuHead(layers, c, { dx: 0, dy: 0, topSpikeDy: 1, sideSpikeDy: 1 });
    frames.push({
      canvas: c,
      durationMs: 140,
      description: 'Recovery to neutral guard with subtle hair spike follow-through into idle_01',
    });
  }

  return frames;
}

/* ----------------------------- 2. CLIMB / KI FLIGHT (8f, no-loop) ----------------------------- */
function buildClimbFrames(layers) {
  const frames = [];
  const footLiftNativePx = [];

  // climb_01: Anticipation crouch charging ki (feet planted cleanly at y=90)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    // Initial charging ki flame halo behind crouching body
    drawKiFlightAura(c, 31, 66, 86, 0.52, 0);
    // Wide crouched baggy gi legs planted at y=90 (bottomY = 89 -> outline at 90)
    drawGokuLeg(c, 26, 72, 19, 79, 17, 89, -1);
    drawGokuLeg(c, 36, 72, 43, 79, 43, 88, 1);
    // Compressed torso & belt
    blitTransformed(layers.torsoFilled, c, {
      pivotX: 32,
      pivotY: 64,
      scaleX: 1.06,
      scaleY: 0.92,
      dx: 0,
      dy: 5,
    });
    drawDynamicBeltTails(c, 31, 71, -1, 0);
    // Fists pulled tight to ribs charging ki
    drawGokuArm(c, 23, 62, 17, 68, 22, 70, 2.25);
    drawGokuArm(c, 40, 62, 47, 68, 42, 69, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: 5, topSpikeDy: 1, sideSpikeDy: 1 });
    applyFlightFocus(c, 0, 5);
    frames.push({
      canvas: c,
      durationMs: 105,
      description: 'Anticipation crouch charging ki with fists drawn tight and initial aura flames',
    });
    footLiftNativePx.push(0);
  }

  // climb_02: Ki liftoff burst — flaring ki aura & jet streaks, dynamic flight launch (lift ~6px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -6;
    drawKiFlightAura(c, 31, 56 + lift, 89 + lift, 0.95, 1);
    // Trailing left leg + lifting right knee (baggy gi pants + chunky boots)
    drawGokuLeg(c, 26, 68 + lift, 22, 76 + lift, 19, 89 + lift, -1);
    drawGokuLeg(c, 36, 68 + lift, 43, 73 + lift, 39, 82 + lift, 1);
    // Slightly stretched ascending torso
    blitTransformed(layers.torsoFilled, c, {
      pivotX: 32,
      pivotY: 62,
      scaleX: 0.95,
      scaleY: 1.06,
      dx: 0,
      dy: lift,
    });
    drawDynamicBeltTails(c, 31, 67 + lift, -2, 2);
    // Dynamic flight arms: left tucked, right driving upward
    drawGokuArm(c, 23, 58 + lift, 18, 63 + lift, 25, 62 + lift, 2.25);
    drawGokuArm(c, 40, 58 + lift, 47, 58 + lift, 47, 52 + lift, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: lift - 1, topSpikeDy: 1, sideSpikeDy: 1 });
    applyFlightFocus(c, 0, lift - 1);
    frames.push({
      canvas: c,
      durationMs: 70,
      description: 'Ki liftoff burst: blue-white aura flares behind body and jets beneath boots',
    });
    footLiftNativePx.push(6);
  }

  // climb_03: High-speed ki ascent — blazing jagged aura, tucked front knee, trailing rear leg (lift ~13px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -13;
    drawKiFlightAura(c, 31, 56 + lift, 89 + lift, 1.0, 2);
    // Classic DBZ flight leg pose: rear leg extended down-left, front knee tucked high
    drawGokuLeg(c, 26, 68 + lift, 22, 76 + lift, 19, 89 + lift, -1);
    drawGokuLeg(c, 36, 67 + lift, 44, 70 + lift, 39, 78 + lift, 1);
    blitTransformed(layers.torsoFilled, c, {
      pivotX: 32,
      pivotY: 61,
      scaleX: 0.94,
      scaleY: 1.07,
      dx: 0,
      dy: lift,
    });
    drawDynamicBeltTails(c, 31, 67 + lift, -3, 3);
    // Fists braced in flight propulsion
    drawGokuArm(c, 23, 58 + lift, 17, 62 + lift, 24, 60 + lift, 2.25);
    drawGokuArm(c, 40, 57 + lift, 47, 56 + lift, 48, 49 + lift, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: lift - 1, topSpikeDy: 1, sideSpikeDy: 2 });
    applyFlightFocus(c, 0, lift - 1);
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'High-speed ki ascent: full Bukujutsu flight pose with tucked knee and flaming ki aura',
    });
    footLiftNativePx.push(13);
  }

  // climb_04: Peak ki flight altitude (lift ~16px, top spike safely at y>=6)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -16;
    drawKiFlightAura(c, 31, 56 + lift, 89 + lift, 1.0, 3);
    drawGokuLeg(c, 26, 68 + lift, 22, 76 + lift, 20, 89 + lift, -1);
    drawGokuLeg(c, 36, 67 + lift, 44, 69 + lift, 40, 77 + lift, 1);
    blitTransformed(layers.torsoFilled, c, {
      pivotX: 32,
      pivotY: 61,
      scaleX: 0.95,
      scaleY: 1.05,
      dx: 0,
      dy: lift,
    });
    drawDynamicBeltTails(c, 31, 67 + lift, -2, 3);
    drawGokuArm(c, 23, 58 + lift, 17, 62 + lift, 25, 60 + lift, 2.25);
    drawGokuArm(c, 40, 57 + lift, 48, 55 + lift, 48, 48 + lift, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: lift, topSpikeDy: 0, sideSpikeDy: 1 });
    applyFlightFocus(c, 0, lift);
    frames.push({
      canvas: c,
      durationMs: 75,
      description: 'Peak ki flight altitude with blazing aura trail and poised aerial martial form',
    });
    footLiftNativePx.push(16);
  }

  // climb_05: Cresting flight — aura tapering, legs beginning to un-tuck (lift ~14px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -14;
    drawKiFlightAura(c, 31, 56 + lift, 89 + lift, 0.78, 4);
    drawGokuLeg(c, 26, 68 + lift, 21, 76 + lift, 19, 89 + lift, -1);
    drawGokuLeg(c, 36, 68 + lift, 43, 73 + lift, 41, 82 + lift, 1);
    blitLayer(layers.torsoFilled, c, 0, lift);
    drawDynamicBeltTails(c, 31, 67 + lift, -1, 2);
    drawGokuArm(c, 23, 58 + lift, 18, 63 + lift, 25, 62 + lift, 2.25);
    drawGokuArm(c, 40, 58 + lift, 47, 59 + lift, 47, 53 + lift, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: lift, topSpikeDy: -1, sideSpikeDy: 0 });
    frames.push({
      canvas: c,
      durationMs: 85,
      description: 'Cresting flight: ki aura tapers slightly as front leg begins extending for landing',
    });
    footLiftNativePx.push(14);
  }

  // climb_06: Controlled deceleration — soft ki wisps, reference legs extending down (lift ~9px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -9;
    drawKiFlightAura(c, 31, 57 + lift, 89 + lift, 0.5, 5);
    blitLayer(layers.legs, c, 0, lift);
    blitLayer(layers.torsoFilled, c, 0, lift);
    drawDynamicBeltTails(c, 31, 67 + lift, 1, 1);
    blitLayer(layers.leftArm, c, 0, lift);
    blitLayer(layers.rightArm, c, 0, lift);
    blitGokuHead(layers, c, { dx: 0, dy: lift, topSpikeDy: -1, sideSpikeDy: -1 });
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Controlled flight deceleration: body levels upright with trailing ki wisps',
    });
    footLiftNativePx.push(9);
  }

  // climb_07: Pre-touchdown hover just above platform (lift ~3px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -3;
    drawKiFlightAura(c, 31, 58 + lift, 87 + lift, 0.32, 6);
    blitLayer(layers.legs, c, 0, lift);
    blitLayer(layers.torsoFilled, c, 0, lift);
    blitLayer(layers.beltTails, c, 1, lift);
    blitLayer(layers.leftArm, c, 0, lift);
    blitLayer(layers.rightArm, c, 0, lift);
    blitGokuHead(layers, c, { dx: 0, dy: lift, topSpikeDy: -1, sideSpikeDy: 0 });
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Pre-touchdown hover 3px above platform with dissipating ki glow under boots',
    });
    footLiftNativePx.push(3);
  }

  // climb_08: Soft balanced martial contact on platform at y=90 (lift 0px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 31, 90, 14, PAL.dustLight, PAL.dustMid);
    blitTransformed(layers.legs, c, {
      pivotX: 31,
      pivotY: 90,
      scaleX: 1.04,
      scaleY: 0.94,
      dx: 0,
      dy: 0,
    });
    blitLayer(layers.torsoFilled, c, 0, 2);
    blitLayer(layers.beltTails, c, 0, 2);
    blitLayer(layers.leftArm, c, -1, 2);
    blitLayer(layers.rightArm, c, 1, 2);
    blitGokuHead(layers, c, { dx: 0, dy: 2, topSpikeDy: 1, sideSpikeDy: 1 });
    frames.push({
      canvas: c,
      durationMs: 115,
      description: 'Soft martial touchdown at y=90 with balanced micro-crouch and light dust wisps',
    });
    footLiftNativePx.push(0);
  }

  return { frames, footLiftNativePx };
}

/* ----------------------------- 3. LAND (4f, no-loop) ----------------------------- */
function buildLandFrames(ref, layers) {
  const frames = [];

  // land_01: Controlled airborne descent from flight (lift ~7px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    const lift = -7;
    drawKiFlightAura(c, 31, 57 + lift, 88 + lift, 0.4, 2);
    blitLayer(layers.legs, c, 0, lift);
    blitLayer(layers.torsoFilled, c, 0, lift);
    drawDynamicBeltTails(c, 31, 67 + lift, 1, -1);
    blitLayer(layers.leftArm, c, -1, lift - 1);
    blitLayer(layers.rightArm, c, 1, lift - 1);
    blitGokuHead(layers, c, { dx: 0, dy: lift, topSpikeDy: -1, sideSpikeDy: -1 });
    frames.push({
      canvas: c,
      durationMs: 70,
      description: 'Controlled descent from flight with trailing ki wisps and hair lifted by air',
    });
  }

  // land_02: Balanced soft squash touchdown at y=90 with dust puffs
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 31, 90, 15, PAL.dustLight, PAL.dustMid);
    drawGokuLeg(c, 26, 71, 19, 79, 17, 89, -1);
    drawGokuLeg(c, 36, 71, 43, 79, 43, 88, 1);
    blitTransformed(layers.torsoFilled, c, {
      pivotX: 32,
      pivotY: 58,
      scaleX: 1.07,
      scaleY: 0.91,
      dx: 0,
      dy: 4,
    });
    drawDynamicBeltTails(c, 31, 70, -1, 0);
    blitLayer(layers.leftArm, c, 0, 4);
    blitLayer(layers.rightArm, c, 1, 4);
    blitGokuHead(layers, c, { dx: 0, dy: 4, topSpikeDy: 1, sideSpikeDy: 1 });
    frames.push({
      canvas: c,
      durationMs: 105,
      description: 'Balanced martial touchdown at y=90: volume-preserving squash, wide knees, dust puffs',
    });
  }

  // land_03: Brief martial rebound overshoot
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitTransformed(layers.legs, c, {
      pivotX: 31,
      pivotY: 90,
      scaleX: 0.98,
      scaleY: 1.02,
      dx: 0,
      dy: 0,
    });
    blitLayer(layers.torsoFilled, c, 0, -1);
    blitLayer(layers.beltTails, c, 1, 0);
    blitLayer(layers.leftArm, c, 0, -1);
    blitLayer(layers.rightArm, c, 0, -1);
    blitGokuHead(layers, c, { dx: 0, dy: -1, topSpikeDy: 0, sideSpikeDy: 1 });
    frames.push({
      canvas: c,
      durationMs: 85,
      description: 'Brief martial rebound: torso springs -1px upward, fists snap into guard',
    });
  }

  // land_04: Guard stance rest at y=90
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(ref, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 125,
      description: 'Settled martial arts guard stance at y=90 matching idle_01',
    });
  }

  return frames;
}

/* ----------------------------- 4. VICTORY (6f, loop) ----------------------------- */
function buildVictoryFrames(layers) {
  const frames = [];

  // victory_01: Energetic anticipation dip, arm coiled near shoulder, broad grin
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitTransformed(layers.legs, c, {
      pivotX: 31,
      pivotY: 90,
      scaleX: 1.03,
      scaleY: 0.96,
      dx: 0,
      dy: 0,
    });
    blitLayer(layers.torsoFilled, c, 0, 1);
    drawDynamicBeltTails(c, 31, 68, -1, 0);
    // Left arm braced proudly near hip/chest
    drawGokuArm(c, 23, 59, 17, 64, 24, 64, 2.25);
    // Right arm coiled to pump skyward
    drawGokuArm(c, 40, 59, 46, 60, 46, 52, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: 1, topSpikeDy: 1, sideSpikeDy: 0 });
    applyVictoryFace(c, 0, 1, false);
    frames.push({
      canvas: c,
      durationMs: 115,
      description: 'Victory anticipation dip: knees coiled, broad grin, right fist primed to pump',
    });
  }

  // victory_02: Upward fist pump launch!
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitTransformed(layers.legs, c, {
      pivotX: 31,
      pivotY: 90,
      scaleX: 0.97,
      scaleY: 1.04,
      dx: 0,
      dy: 0,
    });
    blitLayer(layers.torsoFilled, c, 0, -2);
    drawDynamicBeltTails(c, 31, 65, 2, -1);
    // Left fist pumped enthusiastically at chest
    drawGokuArm(c, 23, 56, 17, 61, 24, 59, 2.25);
    // Right fist thrust skyward!
    drawGokuArm(c, 40, 56, 48, 49, 49, 38, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: -2, topSpikeDy: -1, sideSpikeDy: 1 });
    applyVictoryFace(c, 0, -2, true);
    drawVictorySparkle(c, 53, 33, true);
    frames.push({
      canvas: c,
      durationMs: 85,
      description: 'Fist pump launch: right fist thrusts skyward with golden sparkle and joyful grin',
    });
  }

  // victory_03: Peak celebration hold — fist high, happy '^ ^' eyes, hair & belt lifted
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, -1);
    drawDynamicBeltTails(c, 31, 66, 2, 0);
    drawGokuArm(c, 23, 57, 16, 62, 23, 60, 2.25);
    drawGokuArm(c, 40, 57, 49, 48, 50, 36, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: -1, topSpikeDy: -1, sideSpikeDy: 0 });
    applyVictoryFace(c, 0, -1, true);
    drawVictorySparkle(c, 54, 31, true);
    drawVictorySparkle(c, 14, 54, false);
    frames.push({
      canvas: c,
      durationMs: 150,
      description: 'Peak victory hold: raised fist at apex, joyful happy eyes, twin celebration sparkles',
    });
  }

  // victory_04: Rhythmic celebratory bounce dip with follow-through
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitTransformed(layers.legs, c, {
      pivotX: 31,
      pivotY: 90,
      scaleX: 1.02,
      scaleY: 0.97,
      dx: 0,
      dy: 0,
    });
    blitLayer(layers.torsoFilled, c, 0, 1);
    drawDynamicBeltTails(c, 31, 68, 1, 1);
    drawGokuArm(c, 23, 59, 17, 64, 24, 62, 2.25);
    drawGokuArm(c, 40, 59, 48, 52, 48, 42, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: 1, topSpikeDy: 0, sideSpikeDy: 1 });
    applyVictoryFace(c, 0, 1, true);
    drawVictorySparkle(c, 52, 37, false);
    frames.push({
      canvas: c,
      durationMs: 110,
      description: 'Celebratory bounce dip: rhythmic follow-through on hair, fist, and belt sash',
    });
  }

  // victory_05: Second cheerful fist-pump accent
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, -1);
    drawDynamicBeltTails(c, 31, 66, -2, -1);
    drawGokuArm(c, 23, 57, 17, 61, 24, 59, 2.25);
    drawGokuArm(c, 40, 57, 48, 49, 49, 37, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: -1, topSpikeDy: -1, sideSpikeDy: 0 });
    applyVictoryFace(c, 0, -1, true);
    drawVictorySparkle(c, 53, 32, true);
    frames.push({
      canvas: c,
      durationMs: 135,
      description: 'Second cheer accent: fist pumps high again with belt counter-sway and sparkle',
    });
  }

  // victory_06: Smooth loop bridge back into victory_01
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.legs, c, 0, 0);
    blitLayer(layers.torsoFilled, c, 0, 0);
    drawDynamicBeltTails(c, 31, 67, -1, 0);
    drawGokuArm(c, 23, 58, 17, 63, 24, 63, 2.25);
    drawGokuArm(c, 40, 58, 47, 55, 47, 46, 2.25);
    blitGokuHead(layers, c, { dx: 0, dy: 0, topSpikeDy: 1, sideSpikeDy: 0 });
    applyVictoryFace(c, 0, 0, false);
    frames.push({
      canvas: c,
      durationMs: 110,
      description: 'Smooth loop bridge lowering right fist halfway back toward victory_01 coil',
    });
  }

  return frames;
}

/* ----------------------------- MAIN ----------------------------- */
function main() {
  const ref = decodePngToCanvas(REF_PATH);
  const layers = extractGokuLayers(ref);

  const idleFrames = buildIdleFrames(ref, layers);
  const climbData = buildClimbFrames(layers);
  const landFrames = buildLandFrames(ref, layers);
  const victoryFrames = buildVictoryFrames(layers);

  const { qaReport } = writePilotOutputs({
    character: 'goku',
    version: 'v3_1_pilot_p2',
    refPath: 'src/assets/avatars/_art_review/v3_1/goku_v3_1.png',
    outDir: OUT_DIR,
    animations: {
      idle: { fps: 8, loop: true, frames: idleFrames },
      climb: {
        fps: 11,
        loop: false,
        footLiftNativePx: climbData.footLiftNativePx,
        frames: climbData.frames,
      },
      land: { fps: 11, loop: false, frames: landFrames },
      victory: { fps: 9, loop: true, frames: victoryFrames },
    },
  });

  console.log('Goku V3.1 Pilot Pass 1 generated:', OUT_DIR);
  console.log(
    JSON.stringify(
      {
        totalFrames: qaReport.totalFrames,
        badDimensions: qaReport.badDimensions,
        totalOrphans: qaReport.totalOrphans,
        clippedCount: qaReport.clippedCount,
        passedMechanicalQa: qaReport.passedMechanicalQa,
      },
      null,
      2
    )
  );
}

main();
