#!/usr/bin/env node
/**
 * Zoro V3.1 Full Animation Pilot (Batch 2I - Pass 1)
 *
 * Non-destructive anatomical-layer animation builder using the immutable
 * src/assets/avatars/_art_review/v3_1/zoro_v3_1.png (64x96 RGBA, anchor {32, 91}).
 *
 * Artistic direction:
 *  - IDLE (6f, loop): firm swordsman breathing, subtle sway of the 3 katanas
 *    at his hip and green coat/red sash, natural 1-frame blink on his open
 *    right eye without ever deforming the scarred left eye.
 *  - CLIMB (8f, no-loop): agile swordsman ascent with balanced posture and
 *    quick impulses; katanas act as counterweight with a subtle green-white
 *    wind trail behind the body on climb_02..05; smooth airborne transition
 *    to land; zero leg/boot gaps or border clipping.
 *  - LAND (4f, no-loop): controlled airborne fall -> firm stable landing with
 *    controlled knee flexion and discreet dust -> brief recovery -> firm stance.
 *  - VICTORY (6f, loop): proud confident stance with right hand moving onto
 *    the katana hilts, subtle metallic gold-white glint on the guard (tsuba),
 *    heroic breeze on coat/sash, and smooth bridge victory_06 -> victory_01.
 */
import fs from 'node:fs';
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
  auditFrame,
  writePilotOutputs,
} from './pilotAnimUtils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '..');
const REF_PATH = path.join(AVATARS_DIR, '_art_review', 'v3_1', 'zoro_v3_1.png');
const OUT_DIR = path.join(AVATARS_DIR, '_art_review', 'animation_pilots', 'zoro');

/* ----------------------------- ZORO V3.1 PALETTE ----------------------------- */
const PAL = {
  ink: [17, 5, 30, 255],
  lashDark: [18, 20, 16, 255],
  skinHi: [238, 176, 130, 255],
  skinMid: [216, 152, 110, 255],
  skinShad: [194, 124, 92, 255],
  coatHi: [72, 110, 85, 255],
  coatMid: [54, 88, 68, 255],
  coatDark: [36, 62, 48, 255],
  sashHi: [152, 66, 80, 255],
  sashMid: [122, 46, 62, 255],
  sashDark: [78, 26, 40, 255],
  pantsDark: [24, 34, 38, 255],
  pantsMid: [38, 46, 52, 255],
  bootDark: [32, 31, 37, 255],
  bootMid: [54, 53, 58, 255],
  bootHi: [76, 76, 84, 255],
  scabbardPurple: [74, 48, 96, 255],
  scabbardRed: [126, 44, 52, 255],
  tsubaGold: [244, 208, 108, 255],
  glintWhite: [255, 255, 245, 255],
  glintGold: [248, 220, 124, 255],
  windDark: [78, 178, 118, 255],
  windOuter: [144, 232, 176, 255],
  windInner: [234, 255, 242, 255],
  dustLight: [222, 232, 242, 255],
  dustMid: [152, 166, 184, 255],
};

/* ----------------------------- LAYER SEGMENTATION ----------------------------- */
function segmentZoroLayers(ref) {
  const isScabbardTail = (x, y) =>
    (y >= 70 && y <= 73 && x <= 20) ||
    (y >= 74 && y <= 78 && x <= 21) ||
    (y >= 79 && y <= 82 && x <= 21);

  const isRightHand = (x, y) =>
    y >= 67 && y <= 73 && x >= 21 && x <= 26;

  // Compact fist-only region (y=68..73) so shifting onto the katana hilt never
  // leaves an extra skin nub poking above the green sleeve cuff.
  const isRightFist = (x, y) =>
    y >= 68 && y <= 73 && x >= 22 && x <= 26;

  const isLeftHand = (x, y) =>
    y >= 67 && y <= 71 && x >= 44 && x <= 47;

  const isSashTail = (x, y) =>
    (y === 70 && x >= 42 && x <= 44) ||
    (y >= 71 && y <= 78 && x >= 42 && x <= 46);

  const isCoatLowerLeft = (x, y) =>
    y >= 73 && y <= 80 && x >= 24 && x <= 32;

  const isCoatLowerRight = (x, y) =>
    y >= 77 && y <= 80 && x >= 43 && x <= 47;

  const isLeftLeg = (x, y) =>
    y >= 80 && x >= 20 && x <= 32;

  const isRightLeg = (x, y) =>
    y >= 80 && x >= 35 && x <= 48;

  const head = extractLayer(ref, (_x, y) => y <= 54);
  const fullUpper = extractLayer(ref, (_x, y) => y <= 80);
  // Complete cohesive torso (katanas + sash connected as one solid piece for climb/land)
  const torsoComplete = extractLayer(ref, (_x, y) => y >= 54 && y <= 80);
  const torsoBase = extractLayer(
    ref,
    (x, y) =>
      y >= 54 &&
      y <= 80 &&
      !isScabbardTail(x, y) &&
      !isSashTail(x, y)
  );
  // Victory torso: keeps all 3 katanas 100% intact and continuous behind the hand
  const torsoVictory = extractLayer(
    ref,
    (x, y) =>
      y >= 54 &&
      y <= 80 &&
      !isSashTail(x, y) &&
      !isRightHand(x, y)
  );
  const scabbardTail = extractLayer(ref, isScabbardTail);
  const rightHand = extractLayer(ref, isRightHand);
  const rightFist = extractLayer(ref, isRightFist);
  const leftHand = extractLayer(ref, isLeftHand);
  const sashTail = extractLayer(ref, isSashTail);
  const coatLowerLeft = extractLayer(ref, isCoatLowerLeft);
  const coatLowerRight = extractLayer(ref, isCoatLowerRight);
  const leftLeg = extractLayer(ref, isLeftLeg);
  const rightLeg = extractLayer(ref, isRightLeg);
  const legs = extractLayer(ref, (x, y) => isLeftLeg(x, y) || isRightLeg(x, y));

  return {
    ref,
    head,
    fullUpper,
    torsoComplete,
    torsoBase,
    torsoVictory,
    scabbardTail,
    rightHand,
    rightFist,
    leftHand,
    sashTail,
    coatLowerLeft,
    coatLowerRight,
    leftLeg,
    rightLeg,
    legs,
  };
}

/* ----------------------------- PIXEL HELPERS ----------------------------- */
/**
 * Natural 1-frame blink on Zoro's open right eye (viewer's left: x=31..36, y=46..47).
 * Never touches his fierce brow (y=43..45) or scarred left eye (x >= 38).
 */
function applyRightEyeBlink(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  // Replace upper lid/white with warm skin eyelid
  for (let x = 31; x <= 36; x += 1) {
    const col = x === 31 || x === 36 ? PAL.skinMid : PAL.skinHi;
    canvas.setPixel(x + ox, 46 + oy, col);
  }
  // Crisp closed dark lash line
  for (let x = 31; x <= 36; x += 1) {
    const col = x === 36 ? PAL.skinShad : PAL.lashDark;
    canvas.setPixel(x + ox, 47 + oy, col);
  }
}

/**
 * Fill solid thigh/pants connector between coat/pelvis (y0) and boot top (y1)
 * so dynamic poses never expose gaps between torso and boots.
 */
function drawThighBridge(canvas, xLeft, xRight, yTop, yBottom) {
  const x0 = Math.round(xLeft);
  const x1 = Math.round(xRight);
  const yt = Math.round(yTop);
  const yb = Math.round(yBottom);
  if (yb < yt) return;
  for (let y = yt; y <= yb; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const isEdge = x === x0 || x === x1;
      const col = isEdge
        ? PAL.ink
        : x === x0 + 2 || x === x0 + 3
          ? PAL.pantsMid
          : PAL.pantsDark;
      canvas.setPixel(x, y, col);
    }
  }
}

/**
 * Draw a solid bent-knee dark-pants + boot leg for agile swordsman crouches and leaps.
 * Connects cleanly from hip (hx, hy) through knee (kx, ky) to boot ankle.
 */
function drawBentLeg(canvas, hx, hy, kx, ky, bootLayer, bootDx, bootDy) {
  const steps = 10;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const cx = Math.round(hx + (kx - hx) * t);
    const cy = Math.round(hy + (ky - hy) * t);
    canvas.rect(cx - 3, cy - 1, 7, 3, PAL.ink);
    canvas.rect(cx - 2, cy - 1, 5, 3, PAL.pantsDark);
    canvas.setPixel(cx, cy, PAL.pantsMid);
  }
  // Connect knee to boot top
  const bTopX = Math.round(bootDx + (hx < 34 ? 26 : 40));
  const bTopY = Math.round(bootDy + 82);
  for (let i = 0; i <= 8; i += 1) {
    const t = i / 8;
    const cx = Math.round(kx + (bTopX - kx) * t);
    const cy = Math.round(ky + (bTopY - ky) * t);
    canvas.rect(cx - 3, cy - 1, 6, 3, PAL.ink);
    canvas.rect(cx - 2, cy - 1, 4, 3, PAL.pantsDark);
  }
  blitLayer(bootLayer, canvas, bootDx, bootDy);
}

/**
 * Crisp opaque pixel-art wind streaks drawn strictly behind Zoro during climb impulses.
 * Zero semiAlpha blur and zero overlap over scabbards.
 */
function drawWindStreaks(canvas, streaks) {
  for (const s of streaks) {
    const { x0, y0, x1, y1, bright = false } = s;
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = Math.round(x0 + (x1 - x0) * t);
      const y = Math.round(y0 + (y1 - y0) * t);
      if (t < 0.15 || t > 0.88) {
        canvas.setPixel(x, y, PAL.windDark);
      } else {
        canvas.setPixel(x, y, bright ? PAL.windInner : PAL.windOuter);
        canvas.setPixel(x + 1, y, bright ? PAL.windOuter : PAL.windDark);
      }
    }
  }
}

/**
 * Crisp metallic cross-star glint on Zoro's katana guard (tsuba) during Victory.
 */
function drawKatanaGlint(canvas, cx, cy, intensity = 2) {
  const x = Math.round(cx);
  const y = Math.round(cy);
  if (intensity === 1) {
    // Small emerging/fading sparkle (connected 3x3 cross)
    canvas.setPixel(x, y, PAL.glintWhite);
    canvas.setPixel(x - 1, y, PAL.glintGold);
    canvas.setPixel(x + 1, y, PAL.glintGold);
    canvas.setPixel(x, y - 1, PAL.glintGold);
    canvas.setPixel(x, y + 1, PAL.glintGold);
  } else if (intensity >= 2) {
    // Bright heroic metallic gleam on the guard
    canvas.setPixel(x, y, PAL.glintWhite);
    canvas.setPixel(x - 1, y, PAL.glintWhite);
    canvas.setPixel(x + 1, y, PAL.glintWhite);
    canvas.setPixel(x, y - 1, PAL.glintWhite);
    canvas.setPixel(x, y + 1, PAL.glintWhite);
    canvas.setPixel(x - 2, y, PAL.glintGold);
    canvas.setPixel(x + 2, y, PAL.glintGold);
    canvas.setPixel(x, y - 2, PAL.glintGold);
    canvas.setPixel(x, y + 2, PAL.glintGold);
    canvas.setPixel(x - 1, y - 1, PAL.glintGold);
    canvas.setPixel(x + 1, y + 1, PAL.glintGold);
  }
}

/**
 * Fill solid backing behind shifted sash tail (x=41..44, y=70..78) so moving the
 * red sash never opens a transparent slit between the pants and sash.
 */
function patchSashBacking(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let y = 70; y <= 78; y += 1) {
    canvas.setPixel(41 + ox, y + oy, PAL.pantsDark);
    canvas.setPixel(42 + ox, y + oy, y >= 76 ? PAL.coatDark : PAL.pantsDark);
    canvas.setPixel(43 + ox, y + oy, y >= 76 ? PAL.coatMid : PAL.sashDark);
  }
  // Keep top of sash tucked cleanly into waist belt
  canvas.rect(41 + ox, 69 + oy, 4, 2, PAL.sashDark);
}

/**
 * Reconnect all 3 diagonal scabbards + green coat edge cleanly behind Zoro's lifted
 * right hand in Victory so there are zero cuts, zero gaps, and zero blocky patches.
 */
function patchRightHandBacking(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  // Green coat shadow under sleeve cuff
  canvas.rect(22 + ox, 67 + oy, 5, 2, PAL.coatDark);
  // Continuous diagonal purple scabbard (Enma/Shusui)
  for (let i = 0; i < 6; i += 1) {
    canvas.setPixel(20 + i + ox, 71 - Math.floor(i / 2) + oy, PAL.ink);
    canvas.setPixel(21 + i + ox, 71 - Math.floor(i / 2) + oy, PAL.scabbardPurple);
    canvas.setPixel(21 + i + ox, 72 - Math.floor(i / 2) + oy, PAL.scabbardPurple);
  }
  // Continuous diagonal red scabbard (Sandai Kitetsu)
  for (let i = 0; i < 6; i += 1) {
    canvas.setPixel(20 + i + ox, 73 - Math.floor(i / 2) + oy, PAL.ink);
    canvas.setPixel(21 + i + ox, 73 - Math.floor(i / 2) + oy, PAL.scabbardRed);
  }
  // Green coat flap seamlessly meeting lower coat at y=73..74
  canvas.rect(23 + ox, 73 + oy, 4, 2, PAL.coatMid);
  canvas.setPixel(22 + ox, 73 + oy, PAL.coatDark);
  canvas.setPixel(22 + ox, 74 + oy, PAL.coatDark);
}

/**
 * Unify green sleeve cuff + forearm cleanly into the shifted right fist on the katana hilt.
 */
function drawVictoryForearm(canvas, handDx, handDy, torsoDy) {
  const yCuff = 66 + torsoDy;
  const xEnd = 22 + handDx;
  const yEnd = 68 + handDy;
  const steps = Math.max(Math.abs(xEnd - 22), 2);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(22 + (xEnd - 22) * t);
    const y = Math.round(yCuff + (yEnd - yCuff) * t);
    canvas.setPixel(x, y - 1, PAL.ink);
    canvas.setPixel(x, y, PAL.coatMid);
    canvas.setPixel(x, y + 1, PAL.coatDark);
    canvas.setPixel(x, y + 2, PAL.ink);
  }
}

/* ----------------------------- 1. IDLE (6f, loop) ----------------------------- */
function buildIdleFrames(L) {
  const specs = [
    {
      durationMs: 220,
      headDy: 0,
      torsoDy: 0,
      scabDx: 0,
      scabDy: 0,
      sashDx: 0,
      sashDy: 0,
      coatFlare: 0,
      blink: false,
      description: 'Neutral grounded swordsman stance (exact V3.1 reference)',
    },
    {
      durationMs: 160,
      headDy: -1,
      torsoDy: -1,
      scabDx: 0,
      scabDy: 0,
      sashDx: 0,
      sashDy: 0,
      coatFlare: 0,
      blink: false,
      description: 'Firm inhale begin: chest and head lift 1px while katanas and sash trail',
    },
    {
      durationMs: 240,
      headDy: -1,
      torsoDy: -1,
      scabDx: -1,
      scabDy: -1,
      sashDx: 1,
      sashDy: -1,
      coatFlare: 0,
      blink: false,
      description: 'Inhale hold: katanas and red sash follow through with subtle sway',
    },
    {
      durationMs: 95,
      headDy: 0,
      torsoDy: 0,
      scabDx: 0,
      scabDy: -1,
      sashDx: 1,
      sashDy: 0,
      coatFlare: 0,
      blink: true,
      description: 'Natural 1-frame blink on open right eye (scarred eye untouched) as exhale starts',
    },
    {
      durationMs: 175,
      headDy: 0,
      torsoDy: 0,
      scabDx: 0,
      scabDy: 1,
      sashDx: 0,
      sashDy: 0,
      coatFlare: 1,
      blink: false,
      description: 'Exhale settle: eyes open, katanas dip slightly with weight, coat hem settles',
    },
    {
      durationMs: 150,
      headDy: 0,
      torsoDy: 0,
      scabDx: 0,
      scabDy: 0,
      sashDx: 0,
      sashDy: 0,
      coatFlare: 0,
      blink: false,
      description: 'Calm recovery easing smoothly back into idle_01',
    },
  ];

  return specs.map((s, idx) => {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    if (idx === 0) {
      blitLayer(L.ref, c, 0, 0);
      return { canvas: c, durationMs: s.durationMs, description: s.description };
    }

    // 1. Grounded legs & boots locked at y=90
    blitLayer(L.legs, c, 0, 0);
    // Bridge thighs when torso lifts -1px so zero gap appears under coat
    if (s.torsoDy < 0) {
      drawThighBridge(c, 24, 30, 79, 81);
      drawThighBridge(c, 36, 42, 79, 81);
    }

    // 2. Scabbard tails (secondary motion behind torso)
    blitLayer(L.scabbardTail, c, s.scabDx, s.scabDy);
    // Reconnect scabbard root if shifted by 1px
    if (s.scabDx !== 0 || s.scabDy !== 0) {
      c.rect(20, 71 + Math.min(0, s.scabDy), 3, 4, PAL.scabbardPurple);
      c.rect(20, 74 + Math.min(0, s.scabDy), 3, 3, PAL.scabbardRed);
    }

    // 3. Torso core + solid sash backing
    blitLayer(L.torsoBase, c, 0, s.torsoDy);
    if (s.sashDx !== 0 || s.sashDy !== s.torsoDy) {
      patchSashBacking(c, 0, s.torsoDy);
    }

    // 4. Subtle coat hem settle on exhale
    if (s.coatFlare !== 0) {
      blitLayer(L.coatLowerLeft, c, -1, 0);
      blitLayer(L.coatLowerRight, c, 1, 0);
    }

    // 5. Red sash tail follow-through
    blitLayer(L.sashTail, c, s.sashDx, s.sashDy);

    // 6. Head (on top of collar)
    blitLayer(L.head, c, 0, s.headDy);

    // 7. Right eye blink (only viewer's left eye, never scarred left eye)
    if (s.blink) {
      applyRightEyeBlink(c, 0, s.headDy);
    }

    return { canvas: c, durationMs: s.durationMs, description: s.description };
  });
}

/* ----------------------------- 2. CLIMB (8f, no-loop) ----------------------------- */
function buildClimbFrames(L) {
  const frames = [];

  // climb_01: Deep coiled swordsman anticipation crouch (grounded, maxY=90)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawBentLeg(c, 28, 80, 23, 84, L.leftLeg, -2, 0);
    drawBentLeg(c, 39, 80, 45, 84, L.rightLeg, 2, 0);
    blitTransformed(L.torsoComplete, c, {
      pivotX: 32,
      pivotY: 68,
      scaleX: 1.06,
      scaleY: 0.93,
      dx: 0,
      dy: 3,
    });
    blitLayer(L.head, c, 0, 3);
    frames.push({
      canvas: c,
      durationMs: 70,
      description: 'Coiled anticipation crouch: deep knee bend, katanas solid at hip, maxY=90',
    });
  }

  // climb_02: Explosive take-off with high left knee drive + crisp opaque wind streaks behind
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawWindStreaks(c, [
      { x0: 21, y0: 88, x1: 26, y1: 77, bright: true },
      { x0: 46, y0: 85, x1: 42, y1: 74, bright: true },
      { x0: 49, y0: 78, x1: 46, y1: 69, bright: false },
    ]);
    // High left knee drive, right leg extending downward pushing off
    drawBentLeg(c, 28, 74, 22, 73, L.leftLeg, -3, -11);
    drawThighBridge(c, 36, 42, 72, 79);
    blitLayer(L.rightLeg, c, 1, -3);
    blitTransformed(L.torsoComplete, c, {
      pivotX: 32,
      pivotY: 66,
      scaleX: 0.95,
      scaleY: 1.06,
      dx: 0,
      dy: -5,
    });
    blitLayer(L.head, c, 0, -6);
    frames.push({
      canvas: c,
      durationMs: 55,
      description: 'Explosive launch: high left knee drive, solid katanas, crisp wind streaks behind',
    });
  }

  // climb_03: Fast ascent impulse 1 (strong alternating right knee tuck)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawWindStreaks(c, [
      { x0: 22, y0: 83, x1: 27, y1: 71, bright: true },
      { x0: 49, y0: 76, x1: 45, y1: 64, bright: true },
      { x0: 46, y0: 81, x1: 43, y1: 72, bright: false },
    ]);
    // Right knee drives high while left leg trails lower
    drawThighBridge(c, 24, 30, 69, 74);
    blitLayer(L.leftLeg, c, -1, -8);
    drawBentLeg(c, 39, 68, 45, 68, L.rightLeg, 3, -15);
    blitLayer(L.torsoComplete, c, 1, -10);
    blitLayer(L.head, c, 1, -10);
    frames.push({
      canvas: c,
      durationMs: 55,
      description: 'Fast ascent impulse 1: strong right knee tuck, left leg trailing, crisp wind streaks',
    });
  }

  // climb_04: Peak ascent impulse 2 (alternating high left knee tuck)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawWindStreaks(c, [
      { x0: 23, y0: 77, x1: 28, y1: 67, bright: true },
      { x0: 48, y0: 73, x1: 44, y1: 62, bright: true },
      { x0: 36, y0: 79, x1: 37, y1: 70, bright: false },
    ]);
    drawBentLeg(c, 28, 65, 22, 65, L.leftLeg, -3, -17);
    drawBentLeg(c, 39, 66, 43, 70, L.rightLeg, 2, -12);
    blitLayer(L.torsoComplete, c, 0, -13);
    blitLayer(L.head, c, 0, -13);
    frames.push({
      canvas: c,
      durationMs: 60,
      description: 'High ascent impulse 2: alternating high left knee tuck, solid katanas, crisp wind arc',
    });
  }

  // climb_05: Martial apex poise (both knees tucked high, brief hang)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawWindStreaks(c, [
      { x0: 47, y0: 69, x1: 44, y1: 61, bright: false },
      { x0: 25, y0: 72, x1: 28, y1: 65, bright: false },
    ]);
    drawBentLeg(c, 28, 65, 23, 66, L.leftLeg, -2, -17);
    drawBentLeg(c, 39, 65, 44, 66, L.rightLeg, 2, -16);
    blitLayer(L.torsoComplete, c, 0, -14);
    blitLayer(L.head, c, 0, -14);
    frames.push({
      canvas: c,
      durationMs: 75,
      description: 'Apex martial poise: both knees tucked cleanly high, subtle trailing wind wisps',
    });
  }

  // climb_06: Controlled turnover / descent start (bridges cleanly into land)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawThighBridge(c, 24, 30, 69, 73);
    drawThighBridge(c, 36, 42, 69, 73);
    blitLayer(L.leftLeg, c, 0, -10);
    blitLayer(L.rightLeg, c, 0, -10);
    blitLayer(L.torsoComplete, c, 0, -10);
    blitLayer(L.head, c, 0, -10);
    frames.push({
      canvas: c,
      durationMs: 75,
      description: 'Controlled descent start: legs extend downward smoothly toward landing',
    });
  }

  // climb_07: Landing approach
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawThighBridge(c, 24, 30, 75, 78);
    drawThighBridge(c, 36, 42, 75, 78);
    blitLayer(L.leftLeg, c, 0, -4);
    blitLayer(L.rightLeg, c, 0, -4);
    blitLayer(L.torsoComplete, c, 0, -4);
    blitLayer(L.head, c, 0, -4);
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'Landing approach: feet squarely aligned beneath center of mass',
    });
  }

  // climb_08: Touchdown follow-through on ledge (maxY=90)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 33, 90, 11, PAL.dustLight, PAL.dustMid);
    drawBentLeg(c, 28, 79, 25, 84, L.leftLeg, -1, 0);
    drawBentLeg(c, 39, 79, 42, 84, L.rightLeg, 1, 0);
    blitLayer(L.torsoComplete, c, 0, 1);
    blitLayer(L.head, c, 0, 1);
    frames.push({
      canvas: c,
      durationMs: 90,
      description: 'Touchdown follow-through: boots planted firmly at y=90 with subtle knee absorb',
    });
  }

  return frames;
}

/* ----------------------------- 3. LAND (4f, no-loop) ----------------------------- */
function buildLandFrames(L) {
  const frames = [];

  // land_01: Distinct controlled airborne fall (solid katanas, clean sash, staggered ready boots)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawThighBridge(c, 23, 29, 71, 76);
    drawThighBridge(c, 37, 43, 71, 75);
    blitLayer(L.leftLeg, c, -1, -6);
    blitLayer(L.rightLeg, c, 1, -7);
    blitTransformed(L.torsoComplete, c, {
      pivotX: 32,
      pivotY: 66,
      scaleX: 0.96,
      scaleY: 1.05,
      dx: 0,
      dy: -7,
    });
    blitLayer(L.head, c, 0, -7);
    frames.push({
      canvas: c,
      durationMs: 60,
      description: 'Controlled airborne fall: stretched descent, staggered ready boots, solid katanas',
    });
  }

  // land_02: Firm stable impact with reinforced knee compression, squash & discreet dust (maxY=90)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 33, 90, 12, PAL.dustLight, PAL.dustMid);
    drawBentLeg(c, 28, 80, 23, 84, L.leftLeg, -2, 0);
    drawBentLeg(c, 39, 80, 45, 84, L.rightLeg, 2, 0);
    blitTransformed(L.torsoComplete, c, {
      pivotX: 32,
      pivotY: 68,
      scaleX: 1.06,
      scaleY: 0.93,
      dx: 0,
      dy: 3,
    });
    blitLayer(L.head, c, 0, 3);
    frames.push({
      canvas: c,
      durationMs: 115,
      description: 'Firm stable landing: reinforced knee flexion, volume-preserving squash, discreet dust',
    });
  }

  // land_03: Clean brief recovery rebound (zero stray dust, zero fist smudge)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(L.legs, c, 0, 0);
    drawThighBridge(c, 24, 30, 79, 81);
    drawThighBridge(c, 36, 42, 79, 81);
    blitLayer(L.torsoComplete, c, 0, -1);
    blitLayer(L.head, c, 0, -1);
    frames.push({
      canvas: c,
      durationMs: 80,
      description: 'Clean recovery rebound: knees straighten, torso lifts 1px into poised stance',
    });
  }

  // land_04: Firm neutral stance (matches idle_01 cleanly)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(L.ref, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 130,
      description: 'Firm grounded swordsman stance at y=90',
    });
  }

  return frames;
}

/* ----------------------------- 4. VICTORY (6f, loop) ----------------------------- */
function buildVictoryFrames(L) {
  const specs = [
    {
      durationMs: 140,
      headDy: -1,
      torsoDy: -1,
      handDx: 2,
      handDy: -1,
      sashDx: 1,
      sashDy: -1,
      coatShift: 1,
      glint: 0,
      description: 'Proud stance start: chest lifted, right hand moving smoothly toward katana hilts',
    },
    {
      durationMs: 120,
      headDy: -1,
      torsoDy: -1,
      handDx: 4,
      handDy: -2,
      sashDx: 1,
      sashDy: -1,
      coatShift: 1,
      glint: 1,
      description: 'Right hand rests firmly on katana hilt; metallic guard glint begins',
    },
    {
      durationMs: 210,
      headDy: -2,
      torsoDy: -1,
      handDx: 4,
      handDy: -2,
      sashDx: 2,
      sashDy: -1,
      coatShift: 2,
      glint: 2,
      description: 'Heroic hold: chin raised proudly, bright gold-white glint on tsuba, coat billowing',
    },
    {
      durationMs: 150,
      headDy: -1,
      torsoDy: -1,
      handDx: 4,
      handDy: -2,
      sashDx: 2,
      sashDy: -1,
      coatShift: 1,
      glint: 1,
      description: 'Glint softens to secondary sparkle while proud grip and coat breeze continue',
    },
    {
      durationMs: 130,
      headDy: -1,
      torsoDy: -1,
      handDx: 3,
      handDy: -1,
      sashDx: 1,
      sashDy: -1,
      coatShift: 1,
      glint: 0,
      description: 'Hand eases slightly from full guard grip; coat and sash sway gently back',
    },
    {
      durationMs: 130,
      headDy: -1,
      torsoDy: -1,
      handDx: 2,
      handDy: -1,
      sashDx: 1,
      sashDy: -1,
      coatShift: 0,
      glint: 0,
      description: 'Smooth loop bridge returning cleanly to victory_01 without snap',
    },
  ];

  return specs.map((s) => {
    const c = new PixelCanvas(FRAME_W, FRAME_H);

    // 1. Grounded boots locked firmly at y=90
    blitLayer(L.legs, c, 0, 0);
    drawThighBridge(c, 24, 30, 78, 81);
    drawThighBridge(c, 36, 42, 78, 81);

    // 2. Cohesive torso with all 3 katanas 100% continuous + solid backing behind hand & sash
    blitLayer(L.torsoVictory, c, 0, s.torsoDy);
    patchRightHandBacking(c, 0, s.torsoDy);
    patchSashBacking(c, 0, s.torsoDy);

    // 3. Heroic coat breeze & red sash sway
    if (s.coatShift > 0) {
      blitLayer(L.coatLowerRight, c, Math.min(2, s.coatShift), s.torsoDy);
    }
    blitLayer(L.sashTail, c, s.sashDx, s.sashDy);
    if (s.sashDx >= 2) {
      c.rect(42, 70 + s.sashDy, 2, 6, PAL.sashMid);
    }

    // 4. Unified green sleeve cuff + forearm seamlessly meeting right fist on katana hilt
    drawVictoryForearm(c, s.handDx, s.handDy, s.torsoDy);
    blitLayer(L.rightFist, c, s.handDx, s.handDy);

    // 5. Proud head lifted slightly
    blitLayer(L.head, c, 0, s.headDy);

    // 6. Metallic glint on katana guard (tsuba)
    if (s.glint > 0) {
      drawKatanaGlint(c, 31, 66 + s.torsoDy, s.glint);
    }

    return { canvas: c, durationMs: s.durationMs, description: s.description };
  });
}

/* ----------------------------- MAIN ----------------------------- */
function main() {
  if (!fs.existsSync(REF_PATH)) {
    throw new Error(`Immutable reference not found: ${REF_PATH}`);
  }

  const ref = decodePngToCanvas(REF_PATH);
  const layers = segmentZoroLayers(ref);

  const idleFrames = buildIdleFrames(layers);
  const climbFrames = buildClimbFrames(layers);
  const landFrames = buildLandFrames(layers);
  const victoryFrames = buildVictoryFrames(layers);

  const footLiftNativePx = climbFrames.map((fr) => {
    const qa = auditFrame(fr.canvas);
    return Math.max(0, 90 - qa.bounds.maxY);
  });

  const { metadata, qaReport } = writePilotOutputs({
    character: 'zoro',
    version: '3.1-pilot-2I-pass2',
    refPath: 'src/assets/avatars/_art_review/v3_1/zoro_v3_1.png',
    outDir: OUT_DIR,
    animations: {
      idle: { fps: 6, loop: true, frames: idleFrames },
      climb: { fps: 12, loop: false, footLiftNativePx, frames: climbFrames },
      land: { fps: 12, loop: false, frames: landFrames },
      victory: { fps: 8, loop: true, frames: victoryFrames },
    },
  });

  console.log('Generated Zoro V3.1 Pilot (Pass 1):', {
    outDir: OUT_DIR,
    totalFrames: qaReport.totalFrames,
    passedMechanicalQa: qaReport.passedMechanicalQa,
    badDimensions: qaReport.badDimensions,
    totalOrphans: qaReport.totalOrphans,
    clippedCount: qaReport.clippedCount,
    footLiftNativePx: metadata.animations.climb.footLiftNativePx,
  });

  if (!qaReport.passedMechanicalQa) {
    process.exitCode = 1;
  }
}

main();
