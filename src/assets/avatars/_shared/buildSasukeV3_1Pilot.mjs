#!/usr/bin/env node
/**
 * Sasuke V3.1 Animation Pilot Builder (Batch 2I - Pass 2)
 *
 * Immutable reference: src/assets/avatars/_art_review/v3_1/sasuke_v3_1.png
 * Output: src/assets/avatars/_art_review/animation_pilots/sasuke/
 *
 * Pass 2 refinements (addressing Critic review):
 *  - Zero semiAlpha across all 24 frames (100% opaque alpha=255 Chidori bolts & ground marks)
 *  - Strict baseline maxY <= 91 on all grounded/squashed frames (bodyDy=0 with pivotY=90)
 *  - Eliminated skirt/thigh horizontal gaps in land_01 (legs segmented from y>=78 with thigh bridge)
 *  - Eliminated dark shoulder/sleeve mask artifacts in climb_01/03/05/07 & victory_01..06
 *  - Clean continuous shoulder->white sleeve->dark bracer->fist right arm in victory_01..06
 *    with connected opaque Chidori crackle (zero detached cyan traces)
 *  - True alternating tucked shinobi knees & angled impulse arms in climb_02..05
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
  auditFrame,
  writePilotOutputs,
} from './pilotAnimUtils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '..');
const REF_PATH = path.join(AVATARS_DIR, '_art_review', 'v3_1', 'sasuke_v3_1.png');
const OUT_DIR = path.join(AVATARS_DIR, '_art_review', 'animation_pilots', 'sasuke');

/* ---------------------------- SASUKE V3.1 PALETTE (100% OPAQUE) ---------------------------- */
const PAL = {
  ink: [6, 5, 26, 255],
  skinBase: [250, 205, 176, 255],
  skinMid: [228, 172, 144, 255],
  skinShad: [150, 83, 84, 255],
  hairBase: [51, 69, 99, 255],
  hairDark: [17, 27, 56, 255],
  shirtWhite: [220, 225, 237, 255],
  shirtMid: [192, 198, 218, 255],
  shirtShad: [152, 160, 188, 255],
  obiBase: [30, 48, 86, 255],
  obiDark: [18, 28, 56, 255],
  gloveDark: [24, 38, 70, 255],
  gloveHi: [48, 68, 108, 255],
  pantsDark: [25, 40, 71, 255],
  pantsHi: [44, 66, 104, 255],
  sandalDark: [18, 28, 52, 255],
  // Chidori / Lightning chakra accents — 100% OPAQUE (alpha=255)
  boltCore: [244, 253, 255, 255],
  boltCyan: [112, 214, 255, 255],
  boltBlue: [42, 132, 238, 255],
  // Minimal silent landing ground whisper — 100% OPAQUE (alpha=255)
  dustLight: [204, 216, 234, 255],
  dustMid: [132, 148, 178, 255],
};

/* ------------------------- ANATOMICAL SEGMENTATION ------------------------- */
function isPurpleRopePixel(r, g, b) {
  return r > 85 && b > 105 && (r - g > 18 || b - g > 28);
}

function segmentSasuke(src) {
  // Legs & shinobi sandals strictly below skirt hem (y >= 78 inner thighs only) so skirt never splits
  const leftLeg = extractLayer(src, (x, y) => {
    if (y >= 79 && x <= 32) return true;
    if (y === 78 && x >= 22 && x <= 30) return true;
    return false;
  });
  const rightLeg = extractLayer(src, (x, y) => {
    if (y >= 79 && x >= 33) return true;
    if (y === 78 && x >= 34 && x <= 42) return true;
    return false;
  });

  // Add clean hidden thigh bridge at y=76..78 behind skirt so leg/torso vertical offset never leaves a gap
  for (let y = 76; y <= 78; y += 1) {
    for (let x = 23; x <= 30; x += 1) leftLeg.setPixel(x, y, PAL.pantsDark);
    for (let x = 34; x <= 41; x += 1) rightLeg.setPixel(x, y, PAL.pantsDark);
  }

  // Hanging shimenawa purple rope tails (y = 69..76, x = 25..38)
  const ropeTail = extractLayer(src, (x, y, [r, g, b]) => {
    if (y < 69 || y > 76 || x < 25 || x > 38) return false;
    return isPurpleRopePixel(r, g, b);
  });

  // Full torso including shoulders & complete skirt (y = 50..78), excluding hanging rope tails
  const torsoFull = extractLayer(src, (x, y, [r, g, b]) => {
    if (y < 50 || y > 78) return false;
    if (y <= 52 && x >= 27 && x <= 39) return false;
    if (y >= 69 && y <= 76 && x >= 25 && x <= 38 && isPurpleRopePixel(r, g, b)) {
      return false;
    }
    return true;
  });

  // Backfill dark navy skirt behind extracted rope tails so ±1px rope sway never shows holes
  for (let y = 69; y <= 76; y += 1) {
    for (let x = 25; x <= 38; x += 1) {
      if (ropeTail.getPixel(x, y)[3] > 0) {
        torsoFull.setPixel(x, y, y <= 73 ? PAL.obiBase : PAL.obiDark);
      }
    }
  }

  // Lower forearm/sleeve layers (cleanly below shoulder seam to avoid double-outline artifacts)
  const leftForearm = extractLayer(src, (x, y) => y >= 63 && y <= 75 && x <= 24);
  const rightForearm = extractLayer(src, (x, y) => y >= 63 && y <= 75 && x >= 41);

  // Torso without right lower arm/sleeve (for clean raised right arm in Victory & Climb)
  const torsoNoRightArm = extractLayer(torsoFull, (x, y) => {
    if (y >= 59 && y <= 75 && x >= 41) return false;
    if (y >= 57 && y <= 58 && x >= 42) return false;
    return true;
  });
  // Smooth right shoulder cap on torsoNoRightArm so raised arm joins cleanly without dark patches
  for (let y = 57; y <= 62; y += 1) {
    torsoNoRightArm.setPixel(40, y, y <= 60 ? PAL.shirtWhite : PAL.shirtShad);
    torsoNoRightArm.setPixel(41, y, PAL.shirtMid);
  }

  // Torso without both outer arms (for articulated climb poses)
  const torsoCore = extractLayer(torsoNoRightArm, (x, y) => {
    if (y >= 58 && y <= 75 && x <= 23) return false;
    return true;
  });
  // Smooth left shoulder cap on torsoCore + dark skirt edge behind fist
  for (let y = 57; y <= 62; y += 1) {
    torsoCore.setPixel(23, y, PAL.shirtMid);
    torsoCore.setPixel(24, y, PAL.shirtWhite);
  }
  for (let y = 68; y <= 74; y += 1) {
    for (let x = 23; x <= 25; x += 1) {
      if (torsoCore.getPixel(x, y)[3] === 0) {
        torsoCore.setPixel(x, y, PAL.obiDark);
      }
    }
  }

  // Head + full hair (y <= 53, excluding high white collar on far left/right)
  const head = extractLayer(src, (x, y) => {
    if (y > 53) return false;
    if (y >= 50 && x <= 26) return false;
    if (y >= 52 && x >= 41) return false;
    return true;
  });

  // Front right bangs tip & back hair lower spikes for subtle follow-through
  const frontBangTip = extractLayer(src, (x, y) => y >= 47 && y <= 53 && x >= 41 && x <= 45);
  const backHairTips = extractLayer(src, (x, y) => y >= 34 && y <= 46 && x <= 21);

  return {
    leftLeg,
    rightLeg,
    torsoFull,
    torsoNoRightArm,
    torsoCore,
    leftForearm,
    rightForearm,
    ropeTail,
    head,
    frontBangTip,
    backHairTips,
  };
}

/* ----------------------------- DRAWING HELPERS ----------------------------- */
function drawNeckBridge(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let y = 52; y <= 55; y += 1) {
    for (let x = 32; x <= 38; x += 1) {
      canvas.setPixel(x + ox, y + oy, y <= 53 ? PAL.skinShad : PAL.skinBase);
    }
  }
}

/**
 * Calm, natural 1-frame blink on Sasuke's eyes (y=44..45), keeping eyebrows at y=43 intact.
 */
function applyBlink(canvas, dx = 0, dy = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let x = 31; x <= 34; x += 1) {
    canvas.setPixel(x + ox, 44 + oy, PAL.skinBase);
    canvas.setPixel(x + ox, 45 + oy, PAL.ink);
  }
  for (let x = 38; x <= 41; x += 1) {
    canvas.setPixel(x + ox, 44 + oy, PAL.skinBase);
    canvas.setPixel(x + ox, 45 + oy, PAL.ink);
  }
}

/**
 * Draws a crisp 100% OPAQUE (alpha=255) connected Chidori lightning arc:
 * 1px deep-blue edge accent + crisp cyan body + bright white-blue core vertices.
 * Zero semi-transparency and zero orphan pixels.
 */
function drawOpaqueLightningArc(canvas, points, bold = true) {
  if (bold) {
    for (let i = 0; i < points.length - 1; i += 1) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[i + 1];
      canvas.line(x0 + 1, y0, x1 + 1, y1, PAL.boltBlue, 1);
      canvas.line(x0, y0 + 1, x1, y1 + 1, PAL.boltBlue, 1);
    }
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    canvas.line(x0, y0, x1, y1, PAL.boltCyan, 1);
  }
  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = points[i];
    canvas.setPixel(x, y, PAL.boltCore);
    if (i < points.length - 1) {
      const [nx, ny] = points[i + 1];
      canvas.setPixel(Math.round((x + nx) / 2), Math.round((y + ny) / 2), PAL.boltCore);
    }
  }
}

/**
 * Draws Sasuke's raised/adjusted right arm for Victory (or upward climb guard),
 * seamlessly connected from right shoulder (x=40..41, y=57..62) -> white sleeve ->
 * dark shinobi bracer -> firm fist, with crisp 1px ink outline and zero dark patches.
 */
function drawVictoryRightArm(canvas, dx = 0, dy = 0, lift = 0) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  const l = Math.round(lift); // 0 = poised low, 1 = mid, 2 = confident raised hold

  // White sleeve bridging cleanly from shoulder (x=40, y=57..62) outward to (x=45, y=60-l..64-l)
  canvas.line(40 + ox, 57 + oy, 44 + ox, 58 + oy - l, PAL.ink, 1);
  canvas.line(44 + ox, 58 + oy - l, 46 + ox, 62 + oy - l, PAL.ink, 1);
  canvas.rect(40 + ox, 58 + oy, 4, 5, PAL.shirtWhite);
  canvas.rect(42 + ox, 59 + oy - l, 3, 4, PAL.shirtWhite);
  canvas.rect(41 + ox, 62 + oy - Math.floor(l / 2), 4, 2, PAL.shirtShad);
  canvas.line(41 + ox, 64 + oy - l, 45 + ox, 64 + oy - l, PAL.ink, 1);

  // Dark shinobi bracer extending slightly forward/upward
  const bx = 44 + ox;
  const by = 63 + oy - l;
  canvas.rect(bx, by, 4, 4, PAL.gloveDark);
  canvas.setPixel(bx + 1, by + 1, PAL.gloveHi);
  canvas.setPixel(bx + 2, by + 1, PAL.gloveHi);
  canvas.line(bx - 1, by + 1, bx - 1, by + 4, PAL.ink, 1);
  canvas.line(bx + 4, by, bx + 4, by + 4, PAL.ink, 1);
  canvas.line(bx, by - 1, bx + 3, by - 1, PAL.ink, 1);

  // Firm closed fist at end of bracer
  const fx = bx + 1;
  const fy = by + 3;
  canvas.rect(fx, fy, 3, 2, PAL.skinBase);
  canvas.setPixel(fx, fy + 1, PAL.skinMid);
  canvas.line(fx - 1, fy + 2, fx + 3, fy + 2, PAL.ink, 1);
  canvas.setPixel(fx + 3, fy, PAL.ink);
  canvas.setPixel(fx + 3, fy + 1, PAL.ink);
}

/**
 * Draws angled shinobi arms for dynamic climb poses (back sweep or forward impulse),
 * seamlessly anchored to torsoCore shoulders.
 */
function drawClimbLeftArm(canvas, dx = 0, dy = 0, mode = 'back') {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  if (mode === 'back') {
    // Swept slightly back/outward for aerodynamic ninja ascent
    canvas.line(23 + ox, 57 + oy, 18 + ox, 60 + oy, PAL.ink, 1);
    canvas.line(18 + ox, 60 + oy, 15 + ox, 66 + oy, PAL.ink, 1);
    canvas.rect(19 + ox, 58 + oy, 5, 5, PAL.shirtWhite);
    canvas.rect(17 + ox, 61 + oy, 6, 5, PAL.shirtWhite);
    canvas.rect(16 + ox, 65 + oy, 6, 2, PAL.shirtShad);
    canvas.line(16 + ox, 67 + oy, 22 + ox, 67 + oy, PAL.ink, 1);
    canvas.line(23 + ox, 63 + oy, 23 + ox, 67 + oy, PAL.ink, 1);
    // Bracer + fist angled back
    canvas.rect(17 + ox, 68 + oy, 4, 4, PAL.gloveDark);
    canvas.setPixel(18 + ox, 69 + oy, PAL.gloveHi);
    canvas.line(16 + ox, 68 + oy, 16 + ox, 72 + oy, PAL.ink, 1);
    canvas.line(21 + ox, 68 + oy, 21 + ox, 72 + oy, PAL.ink, 1);
    canvas.rect(17 + ox, 72 + oy, 3, 2, PAL.skinBase);
    canvas.line(17 + ox, 74 + oy, 20 + ox, 74 + oy, PAL.ink, 1);
  } else {
    // Forward/upward guard impulse (climb_04 alternating arm)
    canvas.line(23 + ox, 57 + oy, 18 + ox, 59 + oy, PAL.ink, 1);
    canvas.line(18 + ox, 59 + oy, 16 + ox, 64 + oy, PAL.ink, 1);
    canvas.rect(19 + ox, 58 + oy, 5, 5, PAL.shirtWhite);
    canvas.rect(17 + ox, 60 + oy, 6, 5, PAL.shirtWhite);
    canvas.rect(17 + ox, 64 + oy, 5, 1, PAL.shirtShad);
    canvas.line(17 + ox, 65 + oy, 22 + ox, 65 + oy, PAL.ink, 1);
    // Raised forearm/fist forward
    canvas.rect(19 + ox, 65 + oy, 4, 3, PAL.gloveDark);
    canvas.setPixel(20 + ox, 66 + oy, PAL.gloveHi);
    canvas.line(18 + ox, 65 + oy, 18 + ox, 69 + oy, PAL.ink, 1);
    canvas.line(23 + ox, 65 + oy, 23 + ox, 69 + oy, PAL.ink, 1);
    canvas.rect(20 + ox, 68 + oy, 3, 2, PAL.skinBase);
    canvas.line(19 + ox, 70 + oy, 23 + ox, 70 + oy, PAL.ink, 1);
  }
}

/**
 * Draws a genuinely articulated bent/tucked shinobi leg for aerial climb frames,
 * clearly showing knee tuck and shinobi sandal angle instead of rigid vertical translation.
 */
function drawTuckedShinobiLeg(canvas, side, dx = 0, dy = 0, tuckLevel = 1) {
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  const lift = tuckLevel === 2 ? 4 : 2;

  if (side === 'right') {
    // Right leg tucked upward & slightly forward (viewer's right: hip x=35..41, y=77)
    const kx = 37 + ox;
    const ky = 78 + oy - Math.floor(lift / 2);
    // Angled thigh + bent knee
    canvas.rect(35 + ox, 76 + oy, 6, 3, PAL.pantsDark);
    canvas.rect(kx, ky, 6, 4, PAL.pantsDark);
    canvas.rect(kx + 1, ky + 1, 3, 2, PAL.pantsHi);
    canvas.line(kx + 6, ky, kx + 6, ky + 4, PAL.ink, 1);
    canvas.line(kx - 1, ky + 2, kx - 1, ky + 5, PAL.ink, 1);
    // Tucked shin & shinobi sandal angled under knee
    const sx = kx;
    const sy = ky + 4;
    canvas.rect(sx, sy, 5, 2, PAL.sandalDark);
    canvas.rect(sx + 2, sy + 1, 3, 1, PAL.skinBase); // toes
    canvas.line(sx - 1, sy, sx - 1, sy + 2, PAL.ink, 1);
    canvas.line(sx, sy + 2, sx + 5, sy + 2, PAL.ink, 1);
    canvas.line(sx + 5, sy, sx + 5, sy + 2, PAL.ink, 1);
  } else {
    // Left leg tucked upward (viewer's left: hip x=23..29, y=77)
    const kx = 22 + ox;
    const ky = 78 + oy - Math.floor(lift / 2);
    canvas.rect(24 + ox, 76 + oy, 6, 3, PAL.pantsDark);
    canvas.rect(kx, ky, 6, 4, PAL.pantsDark);
    canvas.rect(kx + 1, ky + 1, 3, 2, PAL.pantsHi);
    canvas.line(kx - 1, ky, kx - 1, ky + 4, PAL.ink, 1);
    canvas.line(kx + 6, ky + 2, kx + 6, ky + 5, PAL.ink, 1);
    // Tucked shin & sandal
    const sx = kx + 1;
    const sy = ky + 4;
    canvas.rect(sx, sy, 5, 2, PAL.sandalDark);
    canvas.rect(sx + 1, sy + 1, 3, 1, PAL.skinBase); // toes
    canvas.line(sx - 1, sy, sx - 1, sy + 2, PAL.ink, 1);
    canvas.line(sx, sy + 2, sx + 5, sy + 2, PAL.ink, 1);
    canvas.line(sx + 5, sy, sx + 5, sy + 2, PAL.ink, 1);
  }
}

/**
 * Composes Sasuke from segmented layers with clean seams and zero semiAlpha.
 */
function composeSasuke(L, opts = {}) {
  const {
    bodyDx = 0,
    bodyDy = 0,
    scaleX = 1,
    scaleY = 1,
    pivotX = 32,
    pivotY = 90,
    torsoDy = 0,
    headDx = 0,
    headDy = 0,
    leftLegDx = 0,
    leftLegDy = 0,
    rightLegDx = 0,
    rightLegDy = 0,
    customLeftLeg = null,
    customRightLeg = null,
    torsoMode = 'full', // 'full' | 'noRightArm' | 'core'
    leftArmDx = 0,
    leftArmDy = 0,
    rightArmDx = 0,
    rightArmDy = 0,
    customLeftArm = null,
    customRightArm = null,
    ropeDx = 0,
    ropeDy = 0,
    bangDx = 0,
    bangDy = 0,
    backHairDx = 0,
    backHairDy = 0,
    blink = false,
    behindVfx = null,
    frontVfx = null,
  } = opts;

  const canvas = new PixelCanvas(FRAME_W, FRAME_H);

  // 1. Optional VFX behind Sasuke
  if (behindVfx) behindVfx(canvas);

  const useTransform = scaleX !== 1 || scaleY !== 1;
  const place = (layer, dx, dy) => {
    if (useTransform) {
      blitTransformed(layer, canvas, {
        pivotX,
        pivotY,
        scaleX,
        scaleY,
        dx: bodyDx + dx,
        dy: bodyDy + dy,
      });
    } else {
      blitLayer(layer, canvas, bodyDx + dx, bodyDy + dy);
    }
  };

  // 2. Legs (behind torso/skirt)
  if (customLeftLeg) {
    customLeftLeg(canvas, bodyDx + leftLegDx, bodyDy + leftLegDy);
  } else {
    place(L.leftLeg, leftLegDx, leftLegDy);
  }
  if (customRightLeg) {
    customRightLeg(canvas, bodyDx + rightLegDx, bodyDy + rightLegDy);
  } else {
    place(L.rightLeg, rightLegDx, rightLegDy);
  }

  // 3. Neck bridge + torso
  drawNeckBridge(canvas, bodyDx, bodyDy + torsoDy);
  const torsoLayer =
    torsoMode === 'core'
      ? L.torsoCore
      : torsoMode === 'noRightArm'
        ? L.torsoNoRightArm
        : L.torsoFull;
  place(torsoLayer, 0, torsoDy);

  // 4. Shimenawa purple rope tails (secondary motion)
  place(L.ropeTail, ropeDx, torsoDy + ropeDy);

  // 5. Arms (only custom or explicitly shifted forearms; full torso already includes neutral arms)
  if (customRightArm) {
    customRightArm(canvas, bodyDx + rightArmDx, bodyDy + torsoDy + rightArmDy);
  } else if (torsoMode !== 'full') {
    place(L.rightForearm, rightArmDx, torsoDy + rightArmDy);
  }

  if (customLeftArm) {
    customLeftArm(canvas, bodyDx + leftArmDx, bodyDy + torsoDy + leftArmDy);
  } else if (torsoMode === 'core') {
    place(L.leftForearm, leftArmDx, torsoDy + leftArmDy);
  }

  // 6. Head + subtle hair secondary accents
  place(L.head, headDx, torsoDy + headDy);
  if (bangDx !== 0 || bangDy !== 0) {
    place(L.frontBangTip, headDx + bangDx, torsoDy + headDy + bangDy);
  }
  if (backHairDx !== 0 || backHairDy !== 0) {
    place(L.backHairTips, headDx + backHairDx, torsoDy + headDy + backHairDy);
  }

  // 7. Optional blink (idle_05)
  if (blink) {
    applyBlink(canvas, bodyDx + headDx, bodyDy + torsoDy + headDy);
  }

  // 8. Optional foreground VFX (100% opaque)
  if (frontVfx) frontVfx(canvas);

  return canvas;
}

/* ----------------------------- 1. IDLE (6f, loop) ----------------------------- */
/* Approved in Pass 1 — preserved faithfully with strict zero semiAlpha & maxY=90 */
function buildIdle(L, ref) {
  return {
    fps: 7,
    loop: true,
    frames: [
      {
        canvas: (() => {
          const c = new PixelCanvas(FRAME_W, FRAME_H);
          blitLayer(ref, c, 0, 0);
          return c;
        })(),
        durationMs: 240,
        description: 'Calm composed stance (canonical V3.1 reference)',
      },
      {
        canvas: composeSasuke(L, {
          torsoDy: -1,
          headDy: 0,
          ropeDx: 0,
          ropeDy: 1,
        }),
        durationMs: 160,
        description: 'Minimal inhale lift (-1px upper body), rope lags 1 frame',
      },
      {
        canvas: composeSasuke(L, {
          torsoDy: -1,
          headDy: 0,
          ropeDx: 1,
          ropeDy: 0,
          bangDx: 1,
        }),
        durationMs: 200,
        description: 'Composed peak breath with subtle purple rope & bangs sway',
      },
      {
        canvas: composeSasuke(L, {
          torsoDy: 0,
          headDy: 0,
          ropeDx: 1,
          bangDx: 0,
        }),
        durationMs: 160,
        description: 'Controlled exhale settling, rope follow-through',
      },
      {
        canvas: composeSasuke(L, {
          torsoDy: 0,
          headDy: 0,
          ropeDx: 0,
          blink: true,
        }),
        durationMs: 90,
        description: 'Natural 1-frame calm blink, rope centered',
      },
      {
        canvas: composeSasuke(L, {
          torsoDy: 0,
          headDy: 0,
          ropeDx: -1,
          backHairDx: -1,
        }),
        durationMs: 190,
        description: 'Firm gaze restored, gentle rope settle into loop',
      },
    ],
  };
}

/* ---------------------------- 2. CLIMB (8f, no-loop) ---------------------------- */
function buildClimb(L) {
  const frames = [
    {
      // climb_01: Compact ninja anticipation crouch — feet locked at maxY=90 (bodyDy=0, pivotY=90)
      canvas: composeSasuke(L, {
        bodyDy: 0,
        scaleX: 1.04,
        scaleY: 0.94,
        pivotY: 90,
        torsoDy: 1,
        headDy: 1,
        ropeDy: 1,
        behindVfx: (c) => {
          drawOpaqueLightningArc(c, [[18, 86], [16, 88], [19, 90]], false);
        },
      }),
      durationMs: 85,
      description: 'Compact ninja anticipation crouch on y=90, opaque chakra spark at heel',
    },
    {
      // climb_02: Precise launch upward — right knee tucked, left leg driving down, crisp Chidori behind
      canvas: composeSasuke(L, {
        bodyDy: -5,
        scaleX: 0.97,
        scaleY: 1.02,
        pivotY: 70,
        torsoMode: 'core',
        leftLegDy: 1,
        customRightLeg: (c, dx, dy) => drawTuckedShinobiLeg(c, 'right', dx, dy, 1),
        customLeftArm: (c, dx, dy) => drawClimbLeftArm(c, dx, dy, 'back'),
        customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 1),
        ropeDx: -1,
        ropeDy: 1,
        behindVfx: (c) => {
          drawOpaqueLightningArc(c, [[21, 84], [18, 80], [22, 76]], true);
          drawOpaqueLightningArc(c, [[41, 80], [44, 77], [42, 74]], false);
        },
      }),
      durationMs: 65,
      description: 'Controlled ninja launch: right knee tuck, angled arms & opaque Chidori spark',
    },
    {
      // climb_03: Fast ascent I — high tucked right knee, extended left drive, swept impulse arms
      canvas: composeSasuke(L, {
        bodyDy: -10,
        torsoMode: 'core',
        leftLegDy: 1,
        customRightLeg: (c, dx, dy) => drawTuckedShinobiLeg(c, 'right', dx, dy, 2),
        customLeftArm: (c, dx, dy) => drawClimbLeftArm(c, dx, dy, 'back'),
        customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 2),
        ropeDx: -1,
        ropeDy: 2,
        backHairDy: 1,
        behindVfx: (c) => {
          drawOpaqueLightningArc(c, [[19, 80], [16, 75], [20, 70], [17, 65]], true);
          drawOpaqueLightningArc(c, [[40, 76], [44, 72], [41, 67]], true);
        },
      }),
      durationMs: 65,
      description: 'Fast ascent I: high tucked right knee, angled ninja arms & crisp electric trail',
    },
    {
      // climb_04: Peak impulse (-13px) — alternating tucked LEFT knee + forward left guard arm
      canvas: composeSasuke(L, {
        bodyDy: -13,
        torsoMode: 'core',
        customLeftLeg: (c, dx, dy) => drawTuckedShinobiLeg(c, 'left', dx, dy, 2),
        rightLegDy: 0,
        customLeftArm: (c, dx, dy) => drawClimbLeftArm(c, dx, dy, 'forward'),
        customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 0),
        ropeDx: 1,
        ropeDy: 2,
        backHairDy: 1,
        behindVfx: (c) => {
          drawOpaqueLightningArc(c, [[23, 74], [19, 69], [23, 64]], true);
          drawOpaqueLightningArc(c, [[42, 72], [45, 68], [42, 63]], false);
        },
      }),
      durationMs: 65,
      description: 'Peak impulse height: alternating tucked left knee, switched guard & Chidori spark',
    },
    {
      // climb_05: Controlled apex — both knees compactly tucked in midair, balanced arms
      canvas: composeSasuke(L, {
        bodyDy: -11,
        torsoMode: 'full',
        customLeftLeg: (c, dx, dy) => drawTuckedShinobiLeg(c, 'left', dx, dy, 1),
        customRightLeg: (c, dx, dy) => drawTuckedShinobiLeg(c, 'right', dx, dy, 1),
        ropeDx: 0,
        ropeDy: 1,
        behindVfx: (c) => {
          drawOpaqueLightningArc(c, [[21, 74], [18, 71], [20, 68]], false);
        },
      }),
      durationMs: 75,
      description: 'Controlled airborne apex: symmetrical compact knee tuck, fading spark',
    },
    {
      // climb_06: Controlled aerial descent — legs extending cleanly to bridge into land_01/land_02
      canvas: composeSasuke(L, {
        bodyDy: -6,
        torsoMode: 'full',
        leftLegDy: 1,
        rightLegDy: 0,
        ropeDx: 0,
        ropeDy: -1,
        bangDy: -1,
      }),
      durationMs: 75,
      description: 'Controlled descent bridging cleanly into landing, rope lifting slightly',
    },
    {
      // climb_07: Silent step contact — feet locked on maxY=90, clean torso (no dark shirt patches)
      canvas: composeSasuke(L, {
        bodyDy: 0,
        scaleX: 1.03,
        scaleY: 0.96,
        pivotY: 90,
        torsoMode: 'full',
        torsoDy: 1,
        ropeDy: 1,
      }),
      durationMs: 70,
      description: 'Silent shinobi step contact on y=90, clean controlled absorption',
    },
    {
      // climb_08: Composed stabilization on step
      canvas: composeSasuke(L, {
        bodyDy: 0,
        torsoMode: 'full',
        ropeDx: -1,
      }),
      durationMs: 110,
      description: 'Balanced ninja stabilization back to composed stance',
    },
  ];

  // Measure footLiftNativePx dynamically from each frame's maxY vs baseline y=90
  const footLiftNativePx = frames.map((f) => {
    const qa = auditFrame(f.canvas);
    return Math.max(0, 90 - qa.bounds.maxY);
  });

  return {
    fps: 12,
    loop: false,
    footLiftNativePx,
    frames,
  };
}

/* ----------------------------- 3. LAND (4f, no-loop) ----------------------------- */
function buildLand(L, ref) {
  return {
    fps: 12,
    loop: false,
    frames: [
      {
        // land_01: Controlled airborne drop — seamless skirt/thighs (zero horizontal cuts)
        canvas: composeSasuke(L, {
          bodyDy: -5,
          torsoMode: 'full',
          leftLegDy: 1,
          rightLegDy: 0,
          ropeDy: -1,
          bangDy: -1,
        }),
        durationMs: 70,
        description: 'Controlled airborne drop, seamless skirt-to-thigh silhouette',
      },
      {
        // land_02: Silent balanced bend — feet strictly locked at maxY=90 (bodyDy=0, pivotY=90), 100% opaque dust
        canvas: composeSasuke(L, {
          bodyDy: 0,
          scaleX: 1.05,
          scaleY: 0.93,
          pivotY: 90,
          torsoMode: 'full',
          torsoDy: 1,
          headDy: 1,
          ropeDy: 1,
          frontVfx: (c) => {
            // Minimal 100% opaque 3px ground whisper marks at sole level (y=89..90)
            c.line(16, 90, 18, 90, PAL.dustMid, 1);
            c.setPixel(17, 89, PAL.dustLight);
            c.setPixel(18, 89, PAL.dustLight);
            c.line(45, 89, 47, 89, PAL.dustMid, 1);
            c.setPixel(45, 88, PAL.dustLight);
            c.setPixel(46, 88, PAL.dustLight);
          },
        }),
        durationMs: 90,
        description: 'Silent balanced landing bend locked on y=90 with subtle opaque ground whisper',
      },
      {
        // land_03: Controlled upright recovery — feet locked on y=90, rope follow-through
        canvas: composeSasuke(L, {
          bodyDy: 0,
          scaleX: 1.01,
          scaleY: 0.98,
          pivotY: 90,
          torsoMode: 'full',
          ropeDx: -1,
          ropeDy: 1,
        }),
        durationMs: 95,
        description: 'Controlled upright recovery on y=90, purple rope settling',
      },
      {
        // land_04: Serene grounded stance (canonical V3.1 reference)
        canvas: (() => {
          const c = new PixelCanvas(FRAME_W, FRAME_H);
          blitLayer(ref, c, 0, 0);
          return c;
        })(),
        durationMs: 130,
        description: 'Composed grounded rest on baseline y=90',
      },
    ],
  };
}

/* ---------------------------- 4. VICTORY (6f, loop) ---------------------------- */
function buildVictory(L) {
  return {
    fps: 8,
    loop: true,
    frames: [
      {
        // victory_01: Head slightly raised, clean raised right arm entry, connected opaque spark at fist
        canvas: composeSasuke(L, {
          torsoMode: 'noRightArm',
          headDy: -1,
          customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 1),
          ropeDx: 0,
          frontVfx: (c) => {
            drawOpaqueLightningArc(c, [[47, 66], [49, 64], [50, 61]], false);
          },
        }),
        durationMs: 160,
        description: 'Serious confident pose entry: chin raised, right arm poised, initial opaque spark',
      },
      {
        // victory_02: Firm arm/shoulder lock, single connected Chidori arc wrapping fist->forearm (zero detached cyan)
        canvas: composeSasuke(L, {
          torsoMode: 'noRightArm',
          torsoDy: -1,
          headDy: 0,
          customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 2),
          ropeDx: 1,
          bangDx: 1,
          frontVfx: (c) => {
            drawOpaqueLightningArc(c, [[46, 65], [49, 63], [51, 60], [48, 58]], true);
          },
        }),
        durationMs: 140,
        description: 'Firm shoulder/arm adjustment with connected opaque Chidori spark around fist',
      },
      {
        // victory_03: Confident hold I — steady poised gaze, active opaque Chidori crackle phase A
        canvas: composeSasuke(L, {
          torsoMode: 'noRightArm',
          torsoDy: -1,
          headDy: 0,
          customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 2),
          ropeDx: 1,
          bangDx: 1,
          frontVfx: (c) => {
            drawOpaqueLightningArc(c, [[46, 65], [50, 64], [52, 61], [49, 58]], true);
            drawOpaqueLightningArc(c, [[47, 65], [49, 67], [51, 66]], false);
          },
        }),
        durationMs: 210,
        description: 'Confident serious hold I, crisp opaque blue-white Chidori crackle (phase A)',
      },
      {
        // victory_04: Confident hold II — subtle calm breath, connected opaque spark phase B
        canvas: composeSasuke(L, {
          torsoMode: 'noRightArm',
          torsoDy: 0,
          headDy: -1,
          customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 2),
          ropeDx: 1,
          frontVfx: (c) => {
            drawOpaqueLightningArc(c, [[46, 66], [49, 67], [52, 63], [50, 60]], true);
          },
        }),
        durationMs: 190,
        description: 'Confident serious hold II, calm breath with connected spark (phase B)',
      },
      {
        // victory_05: Controlled ease — arm relaxes slightly, spark tapers cleanly
        canvas: composeSasuke(L, {
          torsoMode: 'noRightArm',
          torsoDy: 0,
          headDy: -1,
          customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 1),
          ropeDx: 0,
          frontVfx: (c) => {
            drawOpaqueLightningArc(c, [[47, 66], [50, 65], [51, 62]], false);
          },
        }),
        durationMs: 150,
        description: 'Controlled poise ease, opaque spark tapering cleanly',
      },
      {
        // victory_06: Seamless loop bridge back into victory_01
        canvas: composeSasuke(L, {
          torsoMode: 'noRightArm',
          torsoDy: 0,
          headDy: -1,
          customRightArm: (c, dx, dy) => drawVictoryRightArm(c, dx, dy, 0),
          ropeDx: 0,
          frontVfx: (c) => {
            drawOpaqueLightningArc(c, [[47, 67], [49, 65], [50, 63]], false);
          },
        }),
        durationMs: 150,
        description: 'Clean loop bridge returning smoothly into victory_01',
      },
    ],
  };
}

/* ---------------------------------- MAIN ---------------------------------- */
function main() {
  const ref = decodePngToCanvas(REF_PATH);
  const layers = segmentSasuke(ref);

  const animations = {
    idle: buildIdle(layers, ref),
    climb: buildClimb(layers),
    land: buildLand(layers, ref),
    victory: buildVictory(layers),
  };

  const { metadata, qaReport } = writePilotOutputs({
    character: 'sasuke',
    version: 'v3.1-pilot-pass2',
    refPath: 'src/assets/avatars/_art_review/v3_1/sasuke_v3_1.png',
    outDir: OUT_DIR,
    animations,
  });

  const maxSemiAlpha = Math.max(...qaReport.frames.map((f) => f.semiAlpha));
  const maxFootY = Math.max(...qaReport.frames.map((f) => f.bounds.maxY));

  console.log(
    JSON.stringify(
      {
        character: metadata.character,
        version: metadata.version,
        totalFrames: qaReport.totalFrames,
        passedMechanicalQa: qaReport.passedMechanicalQa,
        badDimensions: qaReport.badDimensions,
        totalOrphans: qaReport.totalOrphans,
        clippedCount: qaReport.clippedCount,
        maxSemiAlpha,
        maxFootY,
        footLiftNativePx: metadata.animations.climb.footLiftNativePx,
      },
      null,
      2
    )
  );
}

main();
