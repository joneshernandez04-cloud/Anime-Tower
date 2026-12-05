#!/usr/bin/env node
/**
 * Vegeta V3.1 Full Animation Pilot (Batch 2I - Pass 2)
 *
 * Non-destructive anatomical-layer animation builder using the immutable
 * src/assets/avatars/_art_review/v3_1/vegeta_v3_1.png (64x96 RGBA, anchor {32, 91}).
 *
 * Pass 2 refinements:
 *  - Draws ALL ki aura, propulsion jets, sparks, and landing dust strictly BEHIND Vegeta (zero front bleed)
 *  - Removes residual cyan pixels on climb_01/02/08, land_01, victory_01/06 and clamps all VFX to maxY <= 91
 *  - Upgrades ki palette to vibrant electric cyan-blue + crisp white/gold core (no dull beige blocks)
 *  - Splits upperTorso (y=56..69) from intact lowerBody (y=70..90) so knees/tassets never produce black spikes or thigh bars
 *  - Moderates idle_03 lift and land_03 rebound to 1px crisp motion
 *  - Aligns climb_06..08 (footLift 11->8->6) seamlessly into land_01 (dy=-4) with zero upward reverse jump
 *  - Makes victory unmistakably distinct from idle at 1x with proud raised chin, readable Saiyan smirk, and clean pulsing ki loop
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
  writePilotOutputs,
} from './pilotAnimUtils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '..');
const REF_PATH = path.join(AVATARS_DIR, '_art_review', 'v3_1', 'vegeta_v3_1.png');
const OUT_DIR = path.join(AVATARS_DIR, '_art_review', 'animation_pilots', 'vegeta');

/* ----------------------------- VEGETA PALETTE & VFX COLORS ----------------------------- */
const PAL = {
  ink: [12, 0, 23, 255],
  skinBase: [252, 200, 157, 255],
  skinMid: [220, 145, 103, 255],
  skinShad: [219, 142, 101, 255],
  whitePure: [255, 255, 255, 255],
  blueBase: [26, 74, 178, 255],
  blueDark: [2, 13, 73, 255],
  // Vibrant Saiyan Ki Palette (saturated electric blue-cyan + luminous white & bright gold highlights)
  kiDeep: [26, 108, 255, 195],
  kiCyan: [76, 204, 255, 225],
  kiBright: [180, 242, 255, 240],
  kiWhite: [242, 252, 255, 250],
  kiGoldBright: [255, 222, 82, 240],
  kiGoldWhite: [255, 246, 178, 245],
  // Dust / Impact shockwave (drawn strictly behind boots, clamped maxY <= 91)
  dustLight: [232, 240, 252, 215],
  dustMid: [158, 174, 204, 175],
  dustRing: [198, 224, 255, 185],
};

/* ----------------------------- ANATOMICAL SEGMENTATION ----------------------------- */
function isHeadPixel(x, y) {
  if (y <= 53) return true;
  if (y === 54 && x >= 26) return true;
  if (y === 55 && x >= 26 && x <= 40) return true;
  if (y === 56 && x >= 28 && x <= 40) return true;
  if (y === 57 && x >= 30 && x <= 39) return true;
  if (y === 58 && x >= 31 && x <= 37) return true;
  return false;
}

function isLeftShoulderPixel(x, y) {
  if (y === 54 && x <= 25) return true;
  if (y === 55 && x <= 25) return true;
  if (y === 56 && x <= 27) return true;
  if (y === 57 && x <= 29) return true;
  if (y === 58 && x <= 27) return true;
  if (y === 59 && x <= 24) return true;
  return false;
}

function isRightShoulderPixel(x, y) {
  if (y === 55 && x >= 41) return true;
  if (y === 56 && x >= 41) return true;
  if (y === 57 && x >= 40) return true;
  if (y === 58 && x >= 40) return true;
  if (y === 59 && x >= 40) return true;
  if (y === 60 && x >= 42) return true;
  return false;
}

function segmentVegeta(ref) {
  const hairCrown = extractLayer(ref, (_x, y) => y >= 17 && y <= 37);
  const head = extractLayer(ref, (x, y) => isHeadPixel(x, y));
  const leftShoulder = extractLayer(ref, (x, y) => isLeftShoulderPixel(x, y));
  const rightShoulder = extractLayer(ref, (x, y) => isRightShoulderPixel(x, y));

  // Upper torso & crossed arms (y=56..69) — moves cleanly for breathing/victory without disturbing tassets/knees
  const upperTorso = extractLayer(
    ref,
    (x, y) =>
      y >= 56 &&
      y <= 69 &&
      !isHeadPixel(x, y) &&
      !isLeftShoulderPixel(x, y) &&
      !isRightShoulderPixel(x, y)
  );

  // Intact lower body: belt + gold tassets + thighs + knees + boots (y=70..90)
  // Keeping y=70..90 unified guarantees zero black knee spikes and zero thigh seam bars!
  const lowerBody = extractLayer(ref, (_x, y) => y >= 70);

  return {
    ref,
    hairCrown,
    head,
    leftShoulder,
    rightShoulder,
    upperTorso,
    lowerBody,
  };
}

/* ----------------------------- EXPRESSION HELPERS ----------------------------- */
function applySternBlink(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let y = 49; y <= 51; y += 1) {
    for (let x = 29; x <= 42; x += 1) {
      const px = canvas.getPixel(x + ox, y + oy);
      if (px[3] === 0) continue;
      const isWhiteEye = px[0] > 210 && px[1] > 210 && px[2] > 210;
      const isPupil = y === 50 && x === 31 && px[0] < 40 && px[1] < 40 && px[2] < 55;
      if (isWhiteEye || isPupil) {
        if (y === 51) {
          canvas.setPixel(x + ox, y + oy, PAL.ink);
        } else {
          canvas.setPixel(x + ox, y + oy, y === 49 ? PAL.skinMid : PAL.skinBase);
        }
      }
    }
  }
  canvas.setPixel(29 + ox, 50 + oy, PAL.ink);
  canvas.setPixel(30 + ox, 50 + oy, PAL.ink);
  canvas.setPixel(31 + ox, 50 + oy, PAL.ink);
  canvas.setPixel(39 + ox, 50 + oy, PAL.ink);
  canvas.setPixel(40 + ox, 50 + oy, PAL.ink);
}

function applyProudSmirk(canvas, dx = 0, dy = 0, fullGrin = true) {
  // Clearly readable confident Saiyan smirk at 1x scale on Vegeta's mouth (y=52..54, x=34..39)
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  // Clear neutral frown pixels slightly
  canvas.setPixel(35 + ox, 53 + oy, PAL.skinBase);
  canvas.setPixel(36 + ox, 53 + oy, PAL.skinBase);
  // Upward-curving confident smirk outline
  canvas.setPixel(34 + ox, 53 + oy, PAL.ink);
  canvas.setPixel(35 + ox, 53 + oy, fullGrin ? PAL.whitePure : PAL.ink);
  canvas.setPixel(36 + ox, 53 + oy, fullGrin ? PAL.whitePure : PAL.ink);
  canvas.setPixel(37 + ox, 53 + oy, PAL.ink);
  canvas.setPixel(38 + ox, 52 + oy, PAL.ink);
  if (fullGrin) {
    canvas.setPixel(35 + ox, 54 + oy, PAL.ink);
    canvas.setPixel(36 + ox, 54 + oy, PAL.ink);
  }
}

/* ----------------------------- STRICTLY-BEHIND KI & DUST VFX ----------------------------- */
function drawSaiyanKiBackdrop(
  canvas,
  { cx = 31, cy = 54, rx = 17, ry = 26, phase = 0, goldRim = false, maxBotY = 90 } = {}
) {
  // Vibrant electric cyan-blue + luminous white/gold Saiyan flame aura (drawn strictly BEFORE sprite)
  const clampY = (y) => Math.max(3, Math.min(maxBotY, Math.round(y)));
  const clampX = (x) => Math.max(3, Math.min(60, Math.round(x)));

  const topY = clampY(cy - ry);
  const botY = clampY(cy + ry);

  for (let y = topY; y <= botY; y += 1) {
    const t = (y - topY) / Math.max(1, botY - topY); // 0 top, 1 bottom
    const profile = t < 0.72 ? Math.pow(t / 0.72, 0.62) : 1 - (t - 0.72) * 0.55;
    const wave = Math.sin(y * 0.48 + phase * 2.1) * 1.5;
    const halfW = Math.max(1, Math.round(rx * profile + wave));
    const x0 = clampX(cx - halfW);
    const x1 = clampX(cx + halfW);
    if (x1 > x0) {
      canvas.rect(x0, y, x1 - x0 + 1, 1, PAL.kiDeep);
    }

    const midHalf = Math.max(1, Math.round(halfW * 0.74));
    if (midHalf >= 2 && t > 0.12 && t < 0.94) {
      const mx0 = clampX(cx - midHalf);
      const mx1 = clampX(cx + midHalf);
      canvas.rect(mx0, y, mx1 - mx0 + 1, 1, PAL.kiCyan);
    }

    const coreHalf = Math.max(1, Math.round(halfW * 0.44));
    if (coreHalf >= 2 && t > 0.2 && t < 0.88) {
      const cx0 = clampX(cx - coreHalf);
      const cx1 = clampX(cx + coreHalf);
      canvas.rect(cx0, y, cx1 - cx0 + 1, 1, goldRim ? PAL.kiGoldWhite : PAL.kiBright);
    }
  }

  // Crisp upward-licking Saiyan flame tongues outside the sprite silhouette
  const tongues = [
    [cx - rx + 1, cy - Math.round(ry * 0.32) + (phase % 2 === 0 ? -2 : 1), 6],
    [cx + rx - 2, cy - Math.round(ry * 0.24) + (phase % 2 === 0 ? 1 : -2), 6],
    [cx - Math.round(rx * 0.55), cy - ry + 3 + (phase % 2), 5],
    [cx + Math.round(rx * 0.5), cy - ry + 4 - (phase % 2), 5],
    [cx - rx + 3, cy + Math.round(ry * 0.28) + (phase % 2 === 0 ? -1 : 1), 5],
    [cx + rx - 4, cy + Math.round(ry * 0.22) + (phase % 2 === 0 ? 1 : -1), 5],
  ];
  for (let i = 0; i < tongues.length; i += 1) {
    const [tx, ty, h] = tongues[i];
    const x = clampX(tx);
    const y = clampY(ty);
    const len = Math.max(2, Math.min(h, maxBotY - y));
    canvas.rect(x, y, 2, len, PAL.kiCyan);
    const tipY = clampY(y - 2);
    const tipCol = goldRim && i % 2 === 0 ? PAL.kiGoldBright : PAL.kiWhite;
    canvas.rect(x, tipY, 1, Math.max(2, Math.min(h - 1, maxBotY - tipY)), tipCol);
  }
}

function drawKiJetBelowBoots(canvas, { cx = 31, topY = 78, intensity = 1.0, phase = 0 } = {}) {
  // Sharp downward-tapering vertical Saiyan ki jet strictly behind boots, clamped maxY <= 91
  const maxBot = 91;
  const h = Math.max(4, Math.min(maxBot - topY + 1, Math.round(13 * intensity)));
  const maxHalfW = Math.max(5, Math.round(10 * intensity));

  for (let dy = 0; dy < h; dy += 1) {
    const y = topY + dy;
    if (y > maxBot) break;
    const t = dy / Math.max(1, h - 1);
    const taper = Math.pow(1 - t, 0.72);
    const flicker = (dy + phase) % 2 === 0 ? 0 : 1;
    const hw = Math.max(1, Math.round(maxHalfW * taper) - (t > 0.65 ? flicker : 0));
    canvas.rect(cx - hw, y, hw * 2 + 1, 1, PAL.kiDeep);

    const mhw = Math.max(1, Math.round(hw * 0.72));
    if (t < 0.88) {
      canvas.rect(cx - mhw, y, mhw * 2 + 1, 1, PAL.kiCyan);
    }

    const ihw = Math.max(1, Math.round(hw * 0.45));
    if (t < 0.75) {
      canvas.rect(cx - ihw, y, ihw * 2 + 1, 1, t < 0.35 ? PAL.kiGoldWhite : PAL.kiWhite);
    }
  }

  // Connected vertical propulsion streaks (strictly inside y <= 91)
  const streakOffsets = phase % 2 === 0 ? [-8, -3, 3, 8] : [-7, -2, 4, 9];
  for (let i = 0; i < streakOffsets.length; i += 1) {
    const sx = Math.max(3, Math.min(60, cx + streakOffsets[i]));
    const sy = Math.min(maxBot - 2, topY + 1 + (i % 2) * 2);
    const len = Math.min(maxBot - sy + 1, Math.round(5 * intensity));
    if (len >= 2) {
      canvas.rect(sx, sy, 1, len, i % 2 === 0 ? PAL.kiCyan : PAL.kiWhite);
    }
  }
}

function drawKiSparksBehind(canvas, coords) {
  // Always 2px connected streaks, clamped strictly inside x=3..60, y=3..91, drawn BEFORE sprite
  for (const [x, y, col] of coords) {
    const cx = Math.max(3, Math.min(60, Math.round(x)));
    const cy = Math.max(4, Math.min(91, Math.round(y)));
    canvas.setPixel(cx, cy, col);
    canvas.setPixel(cx, cy - 1, col);
  }
}

/* ----------------------------- POSE COMPOSITOR ----------------------------- */
function composeVegeta(
  L,
  canvas,
  {
    bodyDy = 0,
    upperTorsoDy = 0,
    headDx = 0,
    headDy = 0,
    hairDy = 0,
    leftShoulderDx = 0,
    leftShoulderDy = 0,
    rightShoulderDx = 0,
    rightShoulderDy = 0,
    scaleX = 1,
    scaleY = 1,
    pivotY = 90,
    blink = false,
    smirk = false,
    fullGrin = false,
  } = {}
) {
  const target = scaleX !== 1 || scaleY !== 1 ? new PixelCanvas(FRAME_W, FRAME_H) : canvas;

  // 1. Intact lower body (belt + tassets + thighs + knees + boots) -> ZERO knee spikes or thigh bars
  blitLayer(L.lowerBody, target, 0, bodyDy);

  // 1b. Clean waist bridge if upperTorso lifts above belt (y=68..70)
  if (upperTorsoDy < 0) {
    const bridgeY = 69 + bodyDy + upperTorsoDy;
    target.rect(25, bridgeY, 15, Math.abs(upperTorsoDy) + 2, PAL.ink);
    target.rect(26, bridgeY, 13, Math.abs(upperTorsoDy) + 2, PAL.blueDark);
  }

  // 2. Upper torso & crossed arms (y=56..69)
  blitLayer(L.upperTorso, target, 0, bodyDy + upperTorsoDy);

  // 2b. Shoulder-joint undersuit bridge when pauldrons flare outward/upward (prevents 1px aura peek)
  if (leftShoulderDx < 0 || leftShoulderDy < 0) {
    target.rect(23, 57 + bodyDy + upperTorsoDy, 5, 4, PAL.blueDark);
  }
  if (rightShoulderDx > 0 || rightShoulderDy < 0) {
    target.rect(38, 57 + bodyDy + upperTorsoDy, 4, 4, PAL.blueDark);
  }

  // 3. Gold shoulder pauldrons
  blitLayer(L.leftShoulder, target, leftShoulderDx, bodyDy + upperTorsoDy + leftShoulderDy);
  blitLayer(L.rightShoulder, target, rightShoulderDx, bodyDy + upperTorsoDy + rightShoulderDy);

  // 3b. Clean neck/collar bridge whenever head lifts or tilts relative to upperTorso
  if (headDy < 0 || headDx !== 0) {
    const neckY = 56 + bodyDy + upperTorsoDy + headDy;
    const neckH = Math.max(2, Math.abs(headDy) + 2);
    target.rect(28 + Math.min(0, headDx), neckY, 11, neckH, PAL.ink);
    target.rect(29 + Math.min(0, headDx), neckY, 9, neckH, PAL.blueDark);
    target.rect(31 + headDx, neckY, 5, Math.max(1, neckH - 1), PAL.skinShad);
  }

  // 4. Head & stern/smirking face
  blitLayer(L.head, target, headDx, bodyDy + upperTorsoDy + headDy);

  // 5. Optional subtle 1px hair crown follow-through
  if (hairDy !== 0) {
    blitLayer(L.hairCrown, target, headDx, bodyDy + upperTorsoDy + headDy + hairDy);
  }

  if (blink) {
    applySternBlink(target, headDx, bodyDy + upperTorsoDy + headDy);
  }
  if (smirk) {
    applyProudSmirk(target, headDx, bodyDy + upperTorsoDy + headDy, fullGrin);
  }

  if (target !== canvas) {
    blitTransformed(target, canvas, {
      pivotX: 32,
      pivotY,
      scaleX,
      scaleY,
      dx: 0,
      dy: 0,
    });
  }
}

/* ----------------------------- 1. IDLE (6 FRAMES, LOOP) ----------------------------- */
function buildIdle(L) {
  const frames = [];

  // idle_01: Proud neutral base stance (exact reference fidelity at y=90)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(L.ref, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 220,
      description: 'Proud arms-crossed neutral stance, feet anchored firmly at y=90.',
    });
  }

  // idle_02: Controlled inhale — upper chest & crossed arms lift 1px, pauldrons brace subtly
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDy: 0,
      leftShoulderDx: -1,
      rightShoulderDx: 1,
    });
    frames.push({
      canvas: c,
      durationMs: 160,
      description: 'Controlled inhale: upper chest rises 1px and golden pauldrons brace outward.',
    });
  }

  // idle_03: Inhale apex hold — moderated 1px total lift (no over-stretch, zero knee spikes)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDy: 0,
      hairDy: -1,
      leftShoulderDx: -1,
      rightShoulderDx: 1,
    });
    frames.push({
      canvas: c,
      durationMs: 260,
      description: 'Inhale apex hold: moderated 1px chest & flame-hair lift with crisp silhouette.',
    });
  }

  // idle_04: Exhale settle — upper torso returns while hair trails 1 frame behind
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    composeVegeta(L, c, {
      upperTorsoDy: 0,
      headDy: 0,
      hairDy: -1,
    });
    frames.push({
      canvas: c,
      durationMs: 150,
      description: 'Exhale settle: chest and pauldrons relax to rest while flame hair follows through.',
    });
  }

  // idle_05: Snappy 1-frame stern blink at grounded rest
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    composeVegeta(L, c, {
      blink: true,
    });
    frames.push({
      canvas: c,
      durationMs: 110,
      description: 'Snappy 1-frame stern blink preserving furrowed brows and grounded posture.',
    });
  }

  // idle_06: Grounded proud hold bridging cleanly to idle_01
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(L.ref, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 210,
      description: 'Grounded proud hold bridging cleanly back into idle_01.',
    });
  }

  return {
    fps: 8,
    loop: true,
    frames,
  };
}

/* ----------------------------- 2. CLIMB (8 FRAMES, NO-LOOP) ----------------------------- */
function buildClimb(L) {
  const frames = [];
  // Monotonic ascent & braking curve aligning smoothly with land_01 (dy=-4):
  // climb_06..08 = 11 -> 8 -> 6, then land_01 = 4 -> land_02 = 0 (zero upward jump!)
  const footLiftNativePx = [0, 4, 9, 13, 13, 11, 8, 6];

  // climb_01: Anticipation crouch & clean ki charge strictly behind boots (footLift: 0)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    // Compact vibrant cyan-gold ground charge behind legs (maxY <= 90)
    c.ellipse(31, 85, 14, 5, PAL.kiDeep);
    c.ellipse(31, 86, 10, 3.5, PAL.kiCyan);
    c.ellipse(31, 87, 6, 2.2, PAL.kiWhite);
    composeVegeta(L, c, {
      upperTorsoDy: 1,
      headDy: 0,
      scaleX: 1.04,
      scaleY: 0.96,
      pivotY: 90,
    });
    frames.push({
      canvas: c,
      durationMs: 110,
      description: 'Anticipation coil: grounded crouch with clean Saiyan ki charging behind boots.',
    });
  }

  // climb_02: Ignition ki launch (footLift: 4) — all VFX strictly behind sprite
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 56, rx: 16, ry: 24, phase: 0, goldRim: false, maxBotY: 88 });
    drawKiJetBelowBoots(c, { cx: 31, topY: 81, intensity: 0.95, phase: 0 });
    composeVegeta(L, c, {
      bodyDy: -4,
      leftShoulderDy: -1,
      rightShoulderDy: -1,
      scaleX: 0.97,
      scaleY: 1.03,
      pivotY: 64,
    });
    frames.push({
      canvas: c,
      durationMs: 70,
      description: 'Ignition ki thrust: vertical launch with bright cyan-white & gold boot exhaust behind sprite.',
    });
  }

  // climb_03: High-power vertical boost (footLift: 9)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 50, rx: 18, ry: 28, phase: 1, goldRim: true, maxBotY: 84 });
    drawKiJetBelowBoots(c, { cx: 31, topY: 76, intensity: 1.15, phase: 1 });
    drawKiSparksBehind(c, [
      [11, 52, PAL.kiWhite],
      [51, 56, PAL.kiGoldBright],
      [14, 74, PAL.kiCyan],
      [48, 76, PAL.kiWhite],
    ]);
    composeVegeta(L, c, {
      bodyDy: -9,
      hairDy: -1,
      leftShoulderDy: -1,
      rightShoulderDy: -1,
      scaleX: 0.97,
      scaleY: 1.02,
      pivotY: 56,
    });
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'High-speed ki propulsion: compact Saiyan flight stance with roaring blue-gold jet.',
    });
  }

  // climb_04: Peak altitude burst (footLift: 13 -> minY safely >= 4)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 46, rx: 19, ry: 29, phase: 0, goldRim: true, maxBotY: 80 });
    drawKiJetBelowBoots(c, { cx: 31, topY: 72, intensity: 1.25, phase: 0 });
    drawKiSparksBehind(c, [
      [10, 42, PAL.kiGoldBright],
      [52, 46, PAL.kiCyan],
      [14, 68, PAL.kiWhite],
      [48, 70, PAL.kiGoldBright],
    ]);
    composeVegeta(L, c, {
      bodyDy: -13,
      leftShoulderDx: -1,
      rightShoulderDx: 1,
    });
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'Peak ki ascent: full vibrant blue-gold Saiyan aura at max safe altitude (minY >= 4).',
    });
  }

  // climb_05: Controlled apex hold (footLift: 13)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 46, rx: 17, ry: 26, phase: 1, goldRim: false, maxBotY: 79 });
    drawKiJetBelowBoots(c, { cx: 31, topY: 73, intensity: 1.0, phase: 1 });
    drawKiSparksBehind(c, [
      [12, 48, PAL.kiCyan],
      [50, 50, PAL.kiWhite],
    ]);
    composeVegeta(L, c, {
      bodyDy: -13,
    });
    frames.push({
      canvas: c,
      durationMs: 75,
      description: 'Controlled apex hover: ki aura tightens while Vegeta maintains disciplined posture.',
    });
  }

  // climb_06: Top braking descent (footLift: 11)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 50, rx: 15, ry: 22, phase: 0, goldRim: false, maxBotY: 81 });
    drawKiJetBelowBoots(c, { cx: 31, topY: 76, intensity: 0.72, phase: 0 });
    composeVegeta(L, c, {
      bodyDy: -11,
    });
    frames.push({
      canvas: c,
      durationMs: 80,
      description: 'Controlled top brake: ki aura contracts as Vegeta initiates disciplined descent.',
    });
  }

  // climb_07: Mid descent approach (footLift: 8)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawKiJetBelowBoots(c, { cx: 31, topY: 80, intensity: 0.55, phase: 1 });
    composeVegeta(L, c, {
      bodyDy: -8,
    });
    frames.push({
      canvas: c,
      durationMs: 80,
      description: 'Mid descent: compact boot-thruster plume eases downward toward landing height.',
    });
  }

  // climb_08: Pre-land descent handoff (footLift: 6 -> flows directly into land_01 at dy=-4)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawKiJetBelowBoots(c, { cx: 31, topY: 83, intensity: 0.35, phase: 0 });
    composeVegeta(L, c, {
      bodyDy: -6,
    });
    frames.push({
      canvas: c,
      durationMs: 85,
      description: 'Clean descent handoff at footLift=6, flowing seamlessly into land_01 (dy=-4).',
    });
  }

  return {
    fps: 12,
    loop: false,
    footLiftNativePx,
    frames,
  };
}

/* ----------------------------- 3. LAND (4 FRAMES, NO-LOOP) ----------------------------- */
function buildLand(L) {
  const frames = [];

  // land_01: Firm airborne fall (dy=-4, seamless continuation from climb_08 dy=-6, zero stray sparks)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    composeVegeta(L, c, {
      bodyDy: -4,
      scaleX: 0.98,
      scaleY: 1.02,
      pivotY: 66,
    });
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'Firm airborne drop continuing seamlessly from climb_08 (dy=-4), boots braced.',
    });
  }

  // land_02: Heavy authoritative impact — ALL dust & shockwave strictly BEHIND boots, maxY <= 91
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    // Shockwave & dust puffs drawn BEFORE Vegeta so golden toe tips stay 100% crisp & unoccluded
    c.ellipse(31, 89, 17, 1.8, PAL.dustMid);
    c.ellipse(31, 89, 13, 1.2, PAL.dustRing);
    drawDustPuffs(c, 31, 90, 15, PAL.dustLight, PAL.dustMid);

    composeVegeta(L, c, {
      upperTorsoDy: 1,
      headDy: 1,
      hairDy: -1, // 1-frame follow-through lag on tall Saiyan hair
      scaleX: 1.06,
      scaleY: 0.93,
      pivotY: 90,
    });
    frames.push({
      canvas: c,
      durationMs: 115,
      description: 'Authoritative impact: brief squash with shockwave & dust strictly behind boots (maxY<=91).',
    });
  }

  // land_03: Moderated 1px commanding rebound recovery (zero knee spikes, dust dispersing behind)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 31, 90, 19, PAL.dustLight, PAL.dustMid);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDy: 0,
      leftShoulderDy: -1,
      rightShoulderDy: -1,
    });
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Commanding recovery: moderated 1px chest & pauldron rebound while dust disperses.',
    });
  }

  // land_04: Proud grounded settle (exact match to idle_01 at y=90)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(L.ref, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 130,
      description: 'Proud grounded settle at y=90, matching idle_01 cleanly.',
    });
  }

  return {
    fps: 12,
    loop: false,
    frames,
  };
}

/* ----------------------------- 4. VICTORY (6 FRAMES, LOOP) ----------------------------- */
function buildVictory(L) {
  const frames = [];

  // victory_01: Distinct proud superiority stance — chin raised, readable confident smirk, soft ki rim behind
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 56, rx: 14, ry: 22, phase: 0, goldRim: false, maxBotY: 89 });
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDx: 1,
      headDy: -1,
      leftShoulderDx: -1,
      leftShoulderDy: -1,
      rightShoulderDx: 1,
      rightShoulderDy: -1,
      smirk: true,
      fullGrin: false,
    });
    frames.push({
      canvas: c,
      durationMs: 155,
      description: 'Proud superiority pose: squared shoulders, raised chin, confident smirk, soft ki aura behind.',
    });
  }

  // victory_02: Ki aura rises behind armor + full confident Saiyan grin
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 53, rx: 17, ry: 27, phase: 1, goldRim: true, maxBotY: 89 });
    drawKiSparksBehind(c, [
      [12, 50, PAL.kiGoldBright],
      [50, 54, PAL.kiCyan],
      [17, 30, PAL.kiWhite],
    ]);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDx: 1,
      headDy: -2,
      hairDy: -1,
      leftShoulderDx: -1,
      leftShoulderDy: -1,
      rightShoulderDx: 1,
      rightShoulderDy: -1,
      smirk: true,
      fullGrin: true,
    });
    frames.push({
      canvas: c,
      durationMs: 135,
      description: 'Ki surge rising strictly behind armor with haughty raised chin and readable Saiyan grin.',
    });
  }

  // victory_03: Superiority apex hold — vibrant cyan-gold Saiyan ki flare behind, intact knees/boots
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 51, rx: 19, ry: 30, phase: 0, goldRim: true, maxBotY: 89 });
    drawKiSparksBehind(c, [
      [10, 38, PAL.kiWhite],
      [52, 40, PAL.kiGoldBright],
      [14, 66, PAL.kiCyan],
      [49, 64, PAL.kiGoldBright],
      [23, 18, PAL.kiGoldBright],
    ]);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDx: 1,
      headDy: -2,
      hairDy: -1,
      leftShoulderDx: -1,
      leftShoulderDy: -1,
      rightShoulderDx: 1,
      rightShoulderDy: -1,
      smirk: true,
      fullGrin: true,
    });
    frames.push({
      canvas: c,
      durationMs: 215,
      description: 'Victory apex hold: vibrant cyan-gold ki aura behind sprite, proud grin, squared pauldrons.',
    });
  }

  // victory_04: Secondary ki flame wave pulse (alive flicker, sparks rising)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 52, rx: 18, ry: 29, phase: 1, goldRim: false, maxBotY: 89 });
    drawKiSparksBehind(c, [
      [11, 30, PAL.kiCyan],
      [51, 32, PAL.kiWhite],
      [15, 58, PAL.kiGoldBright],
      [48, 56, PAL.kiCyan],
    ]);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDx: 1,
      headDy: -2,
      hairDy: 0,
      leftShoulderDx: -1,
      leftShoulderDy: -1,
      rightShoulderDx: 1,
      rightShoulderDy: -1,
      smirk: true,
      fullGrin: true,
    });
    frames.push({
      canvas: c,
      durationMs: 160,
      description: 'Secondary ki pulse: electric cyan flames wave upward behind hair and pauldrons.',
    });
  }

  // victory_05: Controlled aura contraction
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 54, rx: 16, ry: 25, phase: 0, goldRim: true, maxBotY: 89 });
    drawKiSparksBehind(c, [
      [13, 44, PAL.kiGoldBright],
      [49, 46, PAL.kiCyan],
    ]);
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDx: 1,
      headDy: -1,
      leftShoulderDx: -1,
      leftShoulderDy: -1,
      rightShoulderDx: 1,
      rightShoulderDy: -1,
      smirk: true,
      fullGrin: true,
    });
    frames.push({
      canvas: c,
      durationMs: 145,
      description: 'Aura eases closer while Vegeta maintains superior raised-chin grin.',
    });
  }

  // victory_06: Clean loop bridge back into victory_01 (zero residual stray pixels)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawSaiyanKiBackdrop(c, { cx: 31, cy: 56, rx: 15, ry: 23, phase: 1, goldRim: false, maxBotY: 89 });
    composeVegeta(L, c, {
      upperTorsoDy: -1,
      headDx: 1,
      headDy: -1,
      leftShoulderDx: -1,
      leftShoulderDy: -1,
      rightShoulderDx: 1,
      rightShoulderDy: -1,
      smirk: true,
      fullGrin: false,
    });
    frames.push({
      canvas: c,
      durationMs: 150,
      description: 'Seamless loop bridge returning smoothly into victory_01.',
    });
  }

  return {
    fps: 9,
    loop: true,
    frames,
  };
}

/* ----------------------------- MAIN ----------------------------- */
function main() {
  const ref = decodePngToCanvas(REF_PATH);
  const layers = segmentVegeta(ref);

  const animations = {
    idle: buildIdle(layers),
    climb: buildClimb(layers),
    land: buildLand(layers),
    victory: buildVictory(layers),
  };

  const { qaReport } = writePilotOutputs({
    character: 'vegeta',
    version: 'v3_1_pilot_p2',
    refPath: 'src/assets/avatars/_art_review/v3_1/vegeta_v3_1.png',
    outDir: OUT_DIR,
    animations,
  });

  const minYAll = Math.min(...qaReport.frames.map((f) => f.bounds.minY));
  const maxYAll = Math.max(...qaReport.frames.map((f) => f.bounds.maxY));

  console.log(
    JSON.stringify(
      {
        character: qaReport.character,
        version: qaReport.version,
        totalFrames: qaReport.totalFrames,
        badDimensions: qaReport.badDimensions,
        totalOrphans: qaReport.totalOrphans,
        clippedCount: qaReport.clippedCount,
        passedMechanicalQa: qaReport.passedMechanicalQa,
        minYAll,
        maxYAll,
      },
      null,
      2
    )
  );
}

main();
