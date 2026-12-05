#!/usr/bin/env node
/**
 * Naruto V3.1 Full Animation Pilot (Batch 2I - Pass 1)
 *
 * Non-destructive anatomical-layer animation builder using the immutable
 * src/assets/avatars/_art_review/v3_1/naruto_v3_1.png (64x96 RGBA, anchor {32, 91}).
 *
 * Animations (24 frames total):
 *  - idle (6f, loop): spring-loaded shinobi breathing, Konoha headband ribbon sway,
 *    agile 1-frame blink preserving whiskers and grin.
 *  - climb (8f, non-loop): dynamic ninja chakra-step ascent with alternating knee-drives,
 *    whipping headband ribbons, and subtle cyan/orange chakra bursts at sandals.
 *  - land (4f, non-loop): light agile shinobi drop -> impact crouch with dust ->
 *    elastic rebound with ribbon follow-through -> neutral rest at y=90.
 *  - victory (6f, loop): exuberant fist-pump hop with radiant happy eyes (^ ^),
 *    sparkling ninja energy, lifted ribbons, and seamless victory_06 -> victory_01 loop.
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
const REF_PATH = path.join(AVATARS_DIR, '_art_review', 'v3_1', 'naruto_v3_1.png');
const OUT_DIR = path.join(AVATARS_DIR, '_art_review', 'animation_pilots', 'naruto');

/* ----------------------------- NARUTO V3.1 PALETTE ----------------------------- */
const PAL = {
  ink: [11, 4, 24, 255],
  inkSoft: [25, 16, 38, 255],
  skinHi: [249, 187, 150, 255],
  skinBase: [248, 185, 147, 255],
  skinShad: [210, 123, 98, 255],
  skinDeep: [140, 66, 52, 255],
  ribbonHi: [72, 92, 148, 255],
  ribbonBase: [53, 64, 109, 255],
  ribbonDark: [24, 31, 64, 255],
  jacketHi: [54, 58, 78, 255],
  jacketMid: [30, 31, 48, 255],
  jacketDark: [18, 18, 35, 255],
  orangeHi: [250, 125, 43, 255],
  orangeBase: [224, 92, 24, 255],
  orangeShad: [152, 46, 16, 255],
  orangeDeep: [106, 14, 12, 255],
  bandageW: [216, 218, 226, 255],
  bandageShad: [152, 156, 170, 255],
  sandalHi: [36, 56, 118, 255],
  sandalBase: [18, 32, 82, 255],
  sandalDark: [10, 17, 58, 255],
  // Subtle chakra VFX (cyan wind/rasengan + warm orange Kyuubi accent)
  chakraCyanOuter: [56, 189, 248, 155],
  chakraCyanInner: [204, 251, 255, 225],
  chakraOrangeOuter: [251, 146, 60, 150],
  chakraOrangeInner: [254, 240, 138, 220],
  sparkGold: [254, 240, 138, 235],
  sparkOrange: [251, 146, 60, 215],
  dustLight: [225, 233, 246, 195],
  dustMid: [155, 168, 192, 145],
};

/* ----------------------------- LAYER SEGMENTATION ----------------------------- */
function segmentNaruto(ref) {
  const isOuterRibbon = (x, y) => y >= 49 && y <= 62 && x <= 18;
  const isInnerRibbon = (x, y) => y >= 57 && y <= 62 && x >= 19 && x <= 22;
  const isRibbon = (x, y) => isOuterRibbon(x, y) || isInnerRibbon(x, y);

  const isHead = (x, y) => {
    if (isRibbon(x, y)) return false;
    if (y <= 59) return true;
    // Chin pixels at y=60
    if (y === 60 && x >= 30 && x <= 41) return true;
    return false;
  };

  const isLeftArm = (x, y) => {
    if (isRibbon(x, y) || isHead(x, y)) return false;
    if (y === 63 && x <= 23) return true;
    if (y >= 64 && y <= 71 && x <= 25) return true;
    if (y >= 72 && y <= 77 && x <= 24) return true;
    return false;
  };

  const isRightArm = (x, y) => {
    if (isHead(x, y)) return false;
    if (y >= 65 && y <= 70 && x >= 41) return true;
    if (y >= 71 && y <= 76 && x >= 40) return true;
    return false;
  };

  const isTorso = (x, y) => {
    if (isRibbon(x, y) || isHead(x, y) || isLeftArm(x, y) || isRightArm(x, y)) return false;
    return y >= 60 && y <= 73;
  };

  const isLeftLeg = (x, y) => {
    if (isLeftArm(x, y)) return false;
    // Include y=73 belt overlap so -1px torso lift never creates a 1px waist gap
    return y >= 73 && y <= 90 && x <= 32;
  };

  const isRightLeg = (x, y) => {
    if (isRightArm(x, y)) return false;
    return y >= 73 && y <= 90 && x >= 33;
  };

  return {
    outerRibbon: extractLayer(ref, isOuterRibbon),
    innerRibbon: extractLayer(ref, isInnerRibbon),
    head: extractLayer(ref, isHead),
    torso: extractLayer(ref, isTorso),
    leftArm: extractLayer(ref, isLeftArm),
    rightArm: extractLayer(ref, isRightArm),
    leftLeg: extractLayer(ref, isLeftLeg),
    rightLeg: extractLayer(ref, isRightLeg),
  };
}

/* ----------------------------- DRAWING HELPERS ----------------------------- */
/**
 * Render one or more connected capsule segments into a SINGLE unified silhouette mask
 * so the 1px dark outline only wraps the outer contour (zero internal joint seams!).
 */
function drawUnifiedCapsules(canvas, segments, fillFn) {
  const mask = new Uint8Array(FRAME_W * FRAME_H);
  const segId = new Int8Array(FRAME_W * FRAME_H).fill(-1);

  const setM = (x, y, v, idx) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 1 && ix < FRAME_W - 1 && iy >= 1 && iy < FRAME_H - 1) {
      const p = iy * FRAME_W + ix;
      if (v > mask[p]) {
        mask[p] = v;
        if (v === 2) segId[p] = idx;
      } else if (v === 2 && mask[p] === 2) {
        segId[p] = idx;
      }
    }
  };

  segments.forEach((seg, idx) => {
    const { x0, y0, x1, y1, r } = seg;
    const steps = Math.max(4, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2.5));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      const ri = Math.ceil(r + 1.2);
      for (let dy = -ri; dy <= ri; dy += 1) {
        for (let dx = -ri; dx <= ri; dx += 1) {
          const d = Math.hypot(dx, dy);
          if (d <= r) setM(cx + dx, cy + dy, 2, idx);
          else if (d <= r + 0.92) setM(cx + dx, cy + dy, 1, idx);
        }
      }
    }
  });

  for (let y = 1; y < FRAME_H - 1; y += 1) {
    for (let x = 1; x < FRAME_W - 1; x += 1) {
      const p = y * FRAME_W + x;
      const m = mask[p];
      if (m === 1) canvas.setPixel(x, y, PAL.ink);
      else if (m === 2) canvas.setPixel(x, y, fillFn(x, y, segId[p]));
    }
  }
}

/**
 * Draw a small black collar fill behind the chin so head/torso vertical offsets
 * or squash transforms NEVER leave a 1px transparent neck gap.
 */
function drawNeckCollarBridge(canvas, dx = 0, dy = 0) {
  for (let y = 59; y <= 63; y += 1) {
    for (let x = 27; x <= 38; x += 1) {
      canvas.setPixel(x + dx, y + dy, y === 59 ? PAL.ink : PAL.jacketDark);
    }
  }
}

/**
 * Draw solid dark-jacket shoulder/armpit fill behind arms so outward arm shifts
 * or custom raised/swept arms NEVER create a 1px transparent shoulder/armpit slit.
 */
function drawShoulderBridges(canvas, dx = 0, dy = 0, { left = true, right = true } = {}) {
  if (left) {
    for (let y = 63; y <= 70; y += 1) {
      for (let x = 22; x <= 26; x += 1) {
        canvas.setPixel(x + dx, y + dy, y === 63 ? PAL.ink : PAL.jacketDark);
      }
    }
  }
  if (right) {
    for (let y = 65; y <= 71; y += 1) {
      for (let x = 39; x <= 42; x += 1) {
        canvas.setPixel(x + dx, y + dy, y === 65 ? PAL.ink : PAL.jacketDark);
      }
    }
  }
}

/**
 * Draw a solid dark-belt waist bridge behind the torso/hips so vertical breathing
 * or rebound (-1px) NEVER creates a 1px transparent slit at the waist.
 */
function drawWaistBridge(canvas, dx = 0, dy = 0) {
  for (let y = 72; y <= 73; y += 1) {
    for (let x = 26; x <= 39; x += 1) {
      canvas.setPixel(x + dx, y + dy, PAL.jacketDark);
    }
  }
}

/**
 * Draw Naruto's two Konoha headband ribbons procedurally with unified smooth contours
 * matching the slender V3.1 reference ribbons (zero internal joint seams).
 */
function drawRibbons(canvas, { dx = 0, dy = 0, swayX = 0, liftY = 0, spread = 0 } = {}) {
  const ax = 19 + dx;
  const ay = 49 + dy;

  // Outer ribbon (longer, further left)
  const oMidX = ax - 3.2 + swayX * 0.55;
  const oMidY = ay + 6.0 + liftY * 0.5;
  const oEndX = ax - 4.0 + swayX - spread * 0.4;
  const oEndY = ay + 11.8 + liftY;

  // Inner ribbon (shorter, closer to ear/neck)
  const iStartX = ax + 1.4;
  const iStartY = ay + 5.5;
  const iMidX = ax + 0.8 + swayX * 0.45 + spread * 0.2;
  const iMidY = ay + 8.8 + liftY * 0.45;
  const iEndX = ax + 0.5 + swayX * 0.85 + spread * 0.35;
  const iEndY = ay + 12.2 + liftY * 0.85;

  const ribbonFill = (x, y, refX) => {
    if (x < refX - 0.5) return PAL.ribbonDark;
    if ((x + y) % 4 === 0) return PAL.ribbonHi;
    return PAL.ribbonBase;
  };

  // Inner ribbon first, then outer ribbon on top (each as a unified silhouette)
  drawUnifiedCapsules(
    canvas,
    [
      { x0: iStartX, y0: iStartY, x1: iMidX, y1: iMidY, r: 0.95 },
      { x0: iMidX, y0: iMidY, x1: iEndX, y1: iEndY, r: 0.88 },
    ],
    (x, y) => ribbonFill(x, y, iMidX)
  );

  drawUnifiedCapsules(
    canvas,
    [
      { x0: ax, y0: ay, x1: oMidX, y1: oMidY, r: 1.08 },
      { x0: oMidX, y0: oMidY, x1: oEndX, y1: oEndY, r: 0.96 },
    ],
    (x, y) => ribbonFill(x, y, oMidX)
  );
}

/**
 * Draw a clean 1-frame blink on Naruto's face (shifted by headDx, headDy).
 * Preserves whiskers (y=54..57) and grin (y=57..58) completely untouched.
 */
function applyBlink(canvas, dx = 0, dy = 0) {
  // Left eye region: x=29..34, y=50..52
  for (let y = 50; y <= 52; y += 1) {
    for (let x = 29; x <= 34; x += 1) {
      canvas.setPixel(x + dx, y + dy, PAL.skinBase);
    }
  }
  // Curved closed left lash
  canvas.setPixel(29 + dx, 51 + dy, PAL.inkSoft);
  canvas.setPixel(30 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(31 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(32 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(33 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(34 + dx, 51 + dy, PAL.inkSoft);
  canvas.setPixel(31 + dx, 52 + dy, PAL.skinShad);
  canvas.setPixel(32 + dx, 52 + dy, PAL.skinShad);

  // Right eye region: x=40..42, y=50..52
  for (let y = 50; y <= 52; y += 1) {
    for (let x = 40; x <= 42; x += 1) {
      canvas.setPixel(x + dx, y + dy, PAL.skinBase);
    }
  }
  // Curved closed right lash
  canvas.setPixel(40 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(41 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(42 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(41 + dx, 52 + dy, PAL.skinShad);
}

/**
 * Draw joyful curved happy eyes (^ ^) for Naruto's victory peak.
 * Preserves whiskers and grin.
 */
function applyHappyEyes(canvas, dx = 0, dy = 0) {
  // Left eye x=29..34, y=49..52
  for (let y = 50; y <= 52; y += 1) {
    for (let x = 29; x <= 34; x += 1) {
      canvas.setPixel(x + dx, y + dy, PAL.skinBase);
    }
  }
  // ^ arc for left eye
  canvas.setPixel(29 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(30 + dx, 50 + dy, PAL.ink);
  canvas.setPixel(31 + dx, 50 + dy, PAL.ink);
  canvas.setPixel(32 + dx, 50 + dy, PAL.ink);
  canvas.setPixel(33 + dx, 50 + dy, PAL.ink);
  canvas.setPixel(34 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(30 + dx, 51 + dy, PAL.skinShad);
  canvas.setPixel(33 + dx, 51 + dy, PAL.skinShad);

  // Right eye x=40..42, y=50..52
  for (let y = 50; y <= 52; y += 1) {
    for (let x = 40; x <= 42; x += 1) {
      canvas.setPixel(x + dx, y + dy, PAL.skinBase);
    }
  }
  // ^ arc for right eye
  canvas.setPixel(40 + dx, 51 + dy, PAL.ink);
  canvas.setPixel(41 + dx, 50 + dy, PAL.ink);
  canvas.setPixel(42 + dx, 50 + dy, PAL.ink);
  canvas.setPixel(41 + dx, 51 + dy, PAL.skinShad);
}

/**
 * Draw a custom Naruto Shippuden arm (black sleeve + orange cuff accent + skin fist)
 * using a unified silhouette mask (zero internal elbow seams).
 */
function drawNarutoArm(canvas, shX, shY, elX, elY, fistX, fistY, { fistRadius = 2.05 } = {}) {
  // Unified black sleeve (upper arm + forearm)
  drawUnifiedCapsules(
    canvas,
    [
      { x0: shX, y0: shY, x1: elX, y1: elY, r: 2.1 },
      { x0: elX, y0: elY, x1: fistX, y1: fistY, r: 1.85 },
    ],
    (x, y, segIdx) => {
      if (segIdx === 0 && y < (shY + elY) * 0.5) return PAL.jacketHi;
      if ((x + y) % 4 === 0) return PAL.jacketDark;
      return PAL.jacketMid;
    }
  );
  // Subtle orange cuff band near wrist
  const cuffX = elX + (fistX - elX) * 0.72;
  const cuffY = elY + (fistY - elY) * 0.72;
  canvas.ellipse(cuffX, cuffY, 1.45, 1.25, PAL.orangeHi);
  // Skin fist
  drawUnifiedCapsules(
    canvas,
    [{ x0: fistX, y0: fistY, x1: fistX + 0.1, y1: fistY + 0.1, r: fistRadius }],
    (x, y) => (y > fistY + 0.6 ? PAL.skinShad : PAL.skinBase)
  );
}

/**
 * Draw a dynamic Naruto leg (orange pants + crisp white thigh bandage + navy shinobi sandal)
 * using a unified silhouette mask for thigh+shin so there is ZERO dark line across the knee
 * and ZERO 1px exterior spikes on sandals.
 */
function drawNarutoLeg(
  canvas,
  hipX,
  hipY,
  kneeX,
  kneeY,
  ankleX,
  ankleY,
  { hasBandage = false, footDir = 1 } = {}
) {
  const midThighX = (hipX + kneeX) * 0.5;
  const midThighY = (hipY + kneeY) * 0.5;

  // Unified orange pant leg (thigh + shin)
  drawUnifiedCapsules(
    canvas,
    [
      { x0: hipX, y0: hipY, x1: kneeX, y1: kneeY, r: 2.45 },
      { x0: kneeX, y0: kneeY, x1: ankleX, y1: ankleY, r: 2.05 },
    ],
    (x, y, segIdx) => {
      if (segIdx === 0 && hasBandage) {
        // Bold diagonal white shinobi bandage wrap + navy pouch accent on outer thigh
        const bandLine = (y - midThighY) - (x - midThighX) * 0.35;
        if (Math.abs(bandLine) <= 1.25) {
          if (x <= midThighX - 1.6) return PAL.sandalBase;
          return bandLine > 0.45 ? PAL.bandageShad : PAL.bandageW;
        }
      }
      if (segIdx === 1 && y > ankleY - 1.5) return PAL.sandalBase;
      if (x < (segIdx === 0 ? midThighX - 0.5 : ankleX - 0.3)) {
        return segIdx === 0 ? PAL.orangeShad : PAL.orangeBase;
      }
      return PAL.orangeHi;
    }
  );
  // Smooth rounded shinobi sandal foot with open toes (r=1.82 avoids 1px cardinal spikes)
  const toeX = ankleX + footDir * 2.1;
  const toeY = ankleY + 1.3;
  drawUnifiedCapsules(
    canvas,
    [{ x0: ankleX - footDir * 0.65, y0: ankleY + 1.1, x1: toeX, y1: toeY, r: 1.82 }],
    (x, y) => {
      if (y >= toeY - 0.45 && (footDir > 0 ? x >= toeX - 1.1 : x <= toeX + 1.1)) {
        return PAL.skinBase;
      }
      if (y < ankleY + 0.8) return PAL.sandalHi;
      return PAL.sandalDark;
    }
  );
}

/**
 * Draw subtle Naruto chakra burst/wisps (cyan + warm orange sparks) under pushing foot.
 */
function drawChakraStepVfx(canvas, cx, cy, intensity = 1) {
  const rx = 4.2 * intensity;
  const ry = 2.0 * intensity;
  drawAuraPlume(
    canvas,
    cx,
    cy,
    rx,
    ry,
    PAL.chakraCyanOuter,
    PAL.chakraCyanInner,
    [
      [Math.round(cx - rx - 1), Math.round(cy - 1), PAL.chakraOrangeOuter],
      [Math.round(cx + rx + 1), Math.round(cy - 1), PAL.chakraOrangeOuter],
      [Math.round(cx), Math.round(cy + 2), PAL.chakraCyanInner],
    ]
  );
  // Crisp orange energy ring accents
  canvas.setPixel(Math.round(cx - 2), Math.round(cy + 1), PAL.chakraOrangeInner);
  canvas.setPixel(Math.round(cx + 2), Math.round(cy + 1), PAL.chakraOrangeInner);
}

/**
 * Draw small golden/orange ninja victory sparkles (2x2+ cross, zero orphan pixels).
 */
function drawVictorySparkle(canvas, cx, cy, colA = PAL.sparkGold, colB = PAL.sparkOrange) {
  canvas.setPixel(cx, cy, colA);
  canvas.setPixel(cx - 1, cy, colB);
  canvas.setPixel(cx + 1, cy, colB);
  canvas.setPixel(cx, cy - 1, colB);
  canvas.setPixel(cx, cy + 1, colB);
}

/* ----------------------------- COMPOSER HELPERS ----------------------------- */
function measureMaxY(canvas) {
  for (let y = FRAME_H - 1; y >= 0; y -= 1) {
    for (let x = 0; x < FRAME_W; x += 1) {
      if (canvas.getPixel(x, y)[3] > 0) return y;
    }
  }
  return 90;
}

/* ----------------------------- ANIMATION BUILDERS ----------------------------- */

function buildIdleFrames(layers) {
  const frames = [];

  // idle_01: Neutral energetic shinobi base pose
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.outerRibbon, c, 0, 0);
    blitLayer(layers.innerRibbon, c, 0, 0);
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    blitLayer(layers.rightArm, c, 0, 0);
    blitLayer(layers.torso, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, 0);
    blitLayer(layers.head, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 200,
      description: 'Neutral shinobi stance grounded at y=90, ribbons resting.',
    });
  }

  // idle_02: Inhale rise (-1px torso/arms/head), ribbons lag 1 frame behind
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -1, swayX: -0.6, liftY: 0.2 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    drawWaistBridge(c, 0, 0);
    blitLayer(layers.rightArm, c, 0, -1);
    blitLayer(layers.torso, c, 0, -1);
    blitLayer(layers.leftArm, c, 0, -1);
    blitLayer(layers.head, c, 0, -1);
    frames.push({
      canvas: c,
      durationMs: 140,
      description: 'Inhale rise (-1px upper body), headband ribbons trailing slightly.',
    });
  }

  // idle_03: Inhale peak — head/torso at -1px, fists subtly braced, ribbons flutter back-up
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -1, swayX: -1.8, liftY: -1.2, spread: 0.8 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    drawWaistBridge(c, 0, 0);
    drawShoulderBridges(c, 0, -1);
    blitLayer(layers.rightArm, c, 1, -1);
    blitLayer(layers.torso, c, 0, -1);
    blitLayer(layers.leftArm, c, -1, -1);
    blitLayer(layers.head, c, 0, -1);
    frames.push({
      canvas: c,
      durationMs: 170,
      description: 'Inhale peak hold, shoulders energized outward, Konoha ribbons fluttering.',
    });
  }

  // idle_04: Exhale settle — torso returns to 0, head still -1px (overlap), ribbons elevated
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -1, swayX: -1.4, liftY: -1.0, spread: 0.5 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    blitLayer(layers.rightArm, c, 0, 0);
    drawNeckCollarBridge(c, 0, 0);
    blitLayer(layers.torso, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, 0);
    blitLayer(layers.head, c, 0, -1);
    frames.push({
      canvas: c,
      durationMs: 140,
      description: 'Exhale begins: torso settles while head and ribbons lag in follow-through.',
    });
  }

  // idle_05: Agile 1-frame blink with slight knee bounce, preserving whiskers & grin
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: 0, swayX: -0.5, liftY: -0.3 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    blitLayer(layers.rightArm, c, 0, 0);
    blitLayer(layers.torso, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, 0);
    blitLayer(layers.head, c, 0, 0);
    applyBlink(c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 100,
      description: 'Quick 1-frame ninja blink keeping whiskers and grin crisp, ribbons settling.',
    });
  }

  // idle_06: Eyes bright open, ribbons gently trailing to bridge smoothly back to idle_01
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: 0, swayX: 0.4, liftY: 0.2 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    blitLayer(layers.rightArm, c, 0, 0);
    blitLayer(layers.torso, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, 0);
    blitLayer(layers.head, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 150,
      description: 'Eyes open, gentle ribbon settle bridging smoothly into idle_01.',
    });
  }

  return frames;
}

function buildClimbFrames(layers) {
  const frames = [];
  const footLiftNativePx = [];

  // climb_01: Shinobi launch crouch (anticipation) on ground y=90
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: 3, swayX: -2.4, liftY: -2.0, spread: 1.0 });
    // Bent shinobi crouch legs planted at y=90
    drawNarutoLeg(c, 36, 76, 40, 81, 39, 86, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 76, 23, 81, 25, 87, { hasBandage: true, footDir: -1 });
    // Right arm swept back
    drawNarutoArm(c, 40, 69, 44, 73, 46, 76);
    // Compressed torso
    drawNeckCollarBridge(c, 0, 3);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 70, scaleX: 1.05, scaleY: 0.94, dx: 0, dy: 3 });
    // Left arm braced forward-down
    drawNarutoArm(c, 23, 69, 19, 73, 18, 77);
    blitLayer(layers.head, c, 0, 3);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    // Subtle gathering chakra sparks at sandals
    drawChakraStepVfx(c, 32, 89, 0.72);
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Shinobi crouch anticipation with bent knees and chakra gathering at sandals.',
    });
  }

  // climb_02: Explosive chakra-step takeoff (footLift ~4px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: -4, swayX: -3.2, liftY: 2.2, spread: 1.2 });
    // Pushing left leg extended down, driving right knee up
    drawNarutoLeg(c, 36, 69, 41, 72, 39, 78, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 70, 26, 77, 25, 83, { hasBandage: true, footDir: -1 });
    drawNarutoArm(c, 40, 62, 45, 65, 47, 68);
    drawNeckCollarBridge(c, 0, -4);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 66, scaleX: 0.96, scaleY: 1.04, dx: 0, dy: -4 });
    drawNarutoArm(c, 23, 62, 18, 66, 17, 70);
    blitLayer(layers.head, c, 0, -4);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    // Crisp chakra burst beneath pushing sandal
    drawChakraStepVfx(c, 26, 86, 1.05);
    frames.push({
      canvas: c,
      durationMs: 70,
      description: 'Explosive chakra-step launch: right knee drives up, cyan-orange burst under sandal.',
    });
  }

  // climb_03: Fast agile ninja ascent (footLift ~9px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: -9, swayX: -4.2, liftY: 3.4, spread: 1.4 });
    // Compact airborne shinobi stride
    drawNarutoLeg(c, 36, 64, 41, 68, 38, 74, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 65, 24, 71, 26, 78, { hasBandage: true, footDir: -1 });
    drawNarutoArm(c, 40, 57, 45, 61, 47, 65);
    drawNeckCollarBridge(c, 0, -9);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 61, scaleX: 0.97, scaleY: 1.03, dx: 0, dy: -9 });
    drawNarutoArm(c, 23, 57, 18, 61, 16, 65);
    blitLayer(layers.head, c, 0, -9);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    drawChakraStepVfx(c, 28, 82, 0.9);
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'High-speed ninja ascent with swept-back arms, streaming ribbons, and chakra trail.',
    });
  }

  // climb_04: Mid-air alternating chakra-step boost (footLift ~12px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: -12, swayX: -4.5, liftY: 3.2, spread: 1.5 });
    // Alternating stride: left knee tucked high, right leg kicks down off chakra pulse
    drawNarutoLeg(c, 36, 62, 39, 69, 38, 75, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 61, 23, 64, 25, 70, { hasBandage: true, footDir: -1 });
    drawNarutoArm(c, 40, 54, 44, 57, 46, 53);
    drawNeckCollarBridge(c, 0, -12);
    blitLayer(layers.torso, c, 0, -12);
    drawNarutoArm(c, 23, 54, 18, 58, 17, 62);
    blitLayer(layers.head, c, 0, -12);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    drawChakraStepVfx(c, 38, 79, 0.95);
    frames.push({
      canvas: c,
      durationMs: 80,
      description: 'Mid-air alternating chakra-step boost: left knee high, right sandal kicks off chakra pulse.',
    });
  }

  // climb_05: Readable apex tuck (footLift ~14px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: -13, swayX: -3.4, liftY: 0.5, spread: 1.1 });
    // Compact shinobi apex tuck
    drawNarutoLeg(c, 36, 60, 41, 64, 38, 70, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 60, 23, 64, 26, 71, { hasBandage: true, footDir: -1 });
    drawNarutoArm(c, 40, 53, 44, 55, 45, 59);
    drawNeckCollarBridge(c, 0, -13);
    blitLayer(layers.torso, c, 0, -13);
    drawNarutoArm(c, 23, 53, 19, 55, 18, 59);
    blitLayer(layers.head, c, 0, -13);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    // Subtle apex chakra gleam
    drawChakraStepVfx(c, 32, 75, 0.68);
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Apex hang-time in compact ninja tuck, ribbons beginning to float up.',
    });
  }

  // climb_06: Arc over into agile descent (footLift ~10px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: -10, swayX: -3.0, liftY: -2.6, spread: 1.2 });
    // Legs extending downward to spot landing
    drawNarutoLeg(c, 36, 64, 39, 70, 38, 76, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 64, 25, 70, 26, 77, { hasBandage: true, footDir: -1 });
    drawShoulderBridges(c, 0, -10);
    drawNarutoArm(c, 39.5, 57, 45, 59, 47, 62);
    blitLayer(layers.torso, c, 0, -10);
    drawNarutoArm(c, 24.5, 57, 18, 59, 17, 63);
    blitLayer(layers.head, c, 0, -10);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    frames.push({
      canvas: c,
      durationMs: 75,
      description: 'Arcing into descent: legs extend cleanly to spot landing, ribbons float high.',
    });
  }

  // climb_07: Fast controlled descent (footLift ~6px)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: -1, dy: -6, swayX: -2.6, liftY: -3.4, spread: 1.1 });
    blitLayer(layers.rightLeg, c, 0, -6);
    blitLayer(layers.leftLeg, c, 0, -6);
    drawShoulderBridges(c, 0, -6);
    drawNarutoArm(c, 39.5, 61, 45, 62, 47, 65);
    blitLayer(layers.torso, c, 0, -6);
    drawNarutoArm(c, 24.5, 61, 18, 62, 17, 66);
    blitLayer(layers.head, c, 0, -6);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    frames.push({
      canvas: c,
      durationMs: 70,
      description: 'Controlled fast ninja descent with sandals angled toward platform.',
    });
  }

  // climb_08: Pre-land transition (footLift ~2px), connects cleanly to land[0..2]
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -2, swayX: -2.0, liftY: -2.5, spread: 0.9 });
    blitLayer(layers.rightLeg, c, 0, -2);
    blitLayer(layers.leftLeg, c, 0, -2);
    drawShoulderBridges(c, 0, -2);
    blitLayer(layers.rightArm, c, 1, -2);
    blitLayer(layers.torso, c, 0, -2);
    blitLayer(layers.leftArm, c, -1, -2);
    blitLayer(layers.head, c, 0, -2);
    const bodyMaxY = measureMaxY(c);
    footLiftNativePx.push(Math.max(0, 90 - bodyMaxY));
    frames.push({
      canvas: c,
      durationMs: 80,
      description: 'Pre-landing ninja touch-down transition, bridging seamlessly into land.',
    });
  }

  return { frames, footLiftNativePx };
}

function buildLandFrames(layers) {
  const frames = [];

  // land_01: Aerial drop just before impact (5px above ground)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -5, swayX: -2.8, liftY: -3.5, spread: 1.1 });
    blitLayer(layers.rightLeg, c, 0, -5);
    blitLayer(layers.leftLeg, c, 0, -5);
    drawShoulderBridges(c, 0, -5);
    drawNarutoArm(c, 39.5, 62, 45, 63, 47, 66);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 65, scaleX: 0.97, scaleY: 1.03, dx: 0, dy: -5 });
    drawNarutoArm(c, 24.5, 62, 18, 63, 17, 66);
    blitLayer(layers.head, c, 0, -5);
    frames.push({
      canvas: c,
      durationMs: 65,
      description: 'Aerial drop approaching platform, limbs extended and ribbons trailing upward.',
    });
  }

  // land_02: Agile shinobi impact crouch (squash with volume preservation + dust)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawDustPuffs(c, 32, 90, 12, PAL.dustLight, PAL.dustMid);
    drawRibbons(c, { dx: 0, dy: 3, swayX: -2.2, liftY: 1.6, spread: 1.0 });
    // Bent ninja crouch knees planted at y=90
    drawNarutoLeg(c, 36, 76, 41, 81, 39, 86, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 76, 22, 81, 25, 87, { hasBandage: true, footDir: -1 });
    // Arms flung out low for ninja balance
    drawShoulderBridges(c, 0, 3);
    drawNarutoArm(c, 39.5, 69, 45, 72, 47, 75);
    drawNeckCollarBridge(c, 0, 3);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 70, scaleX: 1.06, scaleY: 0.94, dx: 0, dy: 3 });
    drawNarutoArm(c, 24.5, 69, 18, 72, 16, 75);
    blitLayer(layers.head, c, 0, 3);
    frames.push({
      canvas: c,
      durationMs: 110,
      description: 'Agile shinobi impact squash at y=90 with bent knees, balance arms, and subtle dust.',
    });
  }

  // land_03: Elastic shinobi rebound (-1px overshoot, ribbons in follow-through)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -1, swayX: -1.8, liftY: 1.2, spread: 0.7 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    drawWaistBridge(c, 0, 0);
    drawShoulderBridges(c, 0, -1);
    blitLayer(layers.rightArm, c, 1, -1);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 68, scaleX: 0.99, scaleY: 1.01, dx: 0, dy: -1 });
    blitLayer(layers.leftArm, c, -1, -1);
    blitLayer(layers.head, c, 0, -1);
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Elastic rebound upward (-1px overshoot) with headband ribbons in follow-through.',
    });
  }

  // land_04: Settled neutral rest at y=90
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    blitLayer(layers.outerRibbon, c, 0, 0);
    blitLayer(layers.innerRibbon, c, 0, 0);
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    blitLayer(layers.rightArm, c, 0, 0);
    blitLayer(layers.torso, c, 0, 0);
    blitLayer(layers.leftArm, c, 0, 0);
    blitLayer(layers.head, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 130,
      description: 'Clean return to neutral shinobi rest stance anchored at y=90.',
    });
  }

  return frames;
}

function buildVictoryFrames(layers) {
  const frames = [];

  // victory_01: Energetic wind-up bounce on ground (right fist cocked near shoulder)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: 1, swayX: -1.2, liftY: -0.6, spread: 0.5 });
    drawNarutoLeg(c, 36, 75, 40, 81, 39, 86, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 75, 24, 81, 25, 87, { hasBandage: true, footDir: -1 });
    // Right arm cocked at chest/shoulder ready to punch up
    drawNarutoArm(c, 40, 67, 44, 68, 43, 63);
    drawNeckCollarBridge(c, 0, 1);
    blitTransformed(layers.torso, c, { pivotX: 32, pivotY: 70, scaleX: 1.03, scaleY: 0.97, dx: 0, dy: 1 });
    // Left arm energized back
    drawNarutoArm(c, 23, 67, 19, 71, 20, 75);
    blitLayer(layers.head, c, 0, 1);
    frames.push({
      canvas: c,
      durationMs: 100,
      description: 'Energetic celebration wind-up crouch with right fist cocked at shoulder.',
    });
  }

  // victory_02: Joyful hop & fist thrust skyward! (smooth mid-hop leg bend into victory_03)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -3, swayX: -2.8, liftY: 1.6, spread: 1.0 });
    drawNarutoLeg(c, 36, 71, 39, 77, 38, 83, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 71, 25, 77, 26, 84, { hasBandage: true, footDir: -1 });
    drawShoulderBridges(c, 0, -3);
    // Right arm punching straight up into the sky!
    drawNarutoArm(c, 39.5, 63, 44, 56, 46, 48, { fistRadius: 2.2 });
    blitLayer(layers.torso, c, 0, -3);
    // Left arm pumped happily out-back
    drawNarutoArm(c, 24.5, 63, 18, 66, 17, 62);
    blitLayer(layers.head, c, 0, -3);
    frames.push({
      canvas: c,
      durationMs: 85,
      description: 'Joyful victory hop (3px lift) with mid-hop knee bend thrusting right fist skyward.',
    });
  }

  // victory_03: Peak exuberant fist-pump with radiant ^ ^ eyes & energy sparkle
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -5, swayX: -3.8, liftY: -1.6, spread: 1.3 });
    // Cheerful tucked airborne feet (smooth progression from victory_02)
    drawNarutoLeg(c, 36, 69, 40, 74, 38.5, 80, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 69, 24, 74, 25.5, 81, { hasBandage: true, footDir: -1 });
    drawShoulderBridges(c, 0, -5);
    // High skyward fist pump! Clear of headband silhouette
    drawNarutoArm(c, 39.5, 61, 46, 51, 49, 40, { fistRadius: 2.25 });
    blitLayer(layers.torso, c, 0, -5);
    drawNarutoArm(c, 24.5, 61, 17, 63, 16, 58);
    blitLayer(layers.head, c, 0, -5);
    applyHappyEyes(c, 0, -5);
    drawVictorySparkle(c, 53, 35);
    frames.push({
      canvas: c,
      durationMs: 140,
      description: 'Apex fist-pump celebration with radiant happy eyes (^ ^), flared ribbons, and sparkle.',
    });
  }

  // victory_04: High triumphant hold / micro-bounce with second sparkle pulse clear of ribbons
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: -4, swayX: -3.4, liftY: -2.4, spread: 1.2 });
    drawNarutoLeg(c, 36, 70, 40, 75, 38.5, 81, { hasBandage: false, footDir: 1 });
    drawNarutoLeg(c, 28, 70, 24, 75, 25.5, 82, { hasBandage: true, footDir: -1 });
    drawShoulderBridges(c, 0, -4);
    drawNarutoArm(c, 39.5, 62, 46, 52, 48, 41, { fistRadius: 2.25 });
    blitLayer(layers.torso, c, 0, -4);
    drawNarutoArm(c, 24.5, 62, 18, 64, 17, 59);
    blitLayer(layers.head, c, 0, -4);
    applyHappyEyes(c, 0, -4);
    drawVictorySparkle(c, 53, 37, PAL.sparkOrange, PAL.sparkGold);
    drawVictorySparkle(c, 11, 49, PAL.sparkGold, PAL.sparkOrange);
    frames.push({
      canvas: c,
      durationMs: 130,
      description: 'Celebration peak hold with happy eyes, floating ribbons, and dual ninja sparkles.',
    });
  }

  // victory_05: Agile celebratory touch-down (arm stays raised in overlapping action)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: 0, swayX: -2.4, liftY: -1.5, spread: 0.9 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    // Right fist still raised in follow-through
    drawNarutoArm(c, 40, 66, 45, 59, 46, 52, { fistRadius: 2.2 });
    blitLayer(layers.torso, c, 0, 0);
    drawNarutoArm(c, 23, 66, 18, 70, 18, 73);
    blitLayer(layers.head, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 95,
      description: 'Grounded touch-down at y=90 with fist still high in overlapping action.',
    });
  }

  // victory_06: Smooth bridge pose back into victory_01 (no loop pop)
  {
    const c = new PixelCanvas(FRAME_W, FRAME_H);
    drawRibbons(c, { dx: 0, dy: 0, swayX: -1.6, liftY: -0.9, spread: 0.6 });
    blitLayer(layers.rightLeg, c, 0, 0);
    blitLayer(layers.leftLeg, c, 0, 0);
    // Right arm halfway down toward chest/shoulder for smooth loop to victory_01
    drawNarutoArm(c, 40, 66, 44, 65, 45, 58, { fistRadius: 2.1 });
    blitLayer(layers.torso, c, 0, 0);
    drawNarutoArm(c, 23, 66, 19, 71, 20, 74);
    blitLayer(layers.head, c, 0, 0);
    frames.push({
      canvas: c,
      durationMs: 110,
      description: 'Smooth transition lowering right fist halfway to bridge cleanly into victory_01.',
    });
  }

  return frames;
}

/* ----------------------------- MAIN ----------------------------- */
function main() {
  const ref = decodePngToCanvas(REF_PATH);
  const layers = segmentNaruto(ref);

  const idleFrames = buildIdleFrames(layers);
  const { frames: climbFrames, footLiftNativePx } = buildClimbFrames(layers);
  const landFrames = buildLandFrames(layers);
  const victoryFrames = buildVictoryFrames(layers);

  const { metadata, qaReport } = writePilotOutputs({
    character: 'naruto',
    version: 'v3_1_pilot_p2',
    refPath: 'src/assets/avatars/_art_review/v3_1/naruto_v3_1.png',
    outDir: OUT_DIR,
    animations: {
      idle: { fps: 8, loop: true, frames: idleFrames },
      climb: { fps: 12, loop: false, footLiftNativePx, frames: climbFrames },
      land: { fps: 12, loop: false, frames: landFrames },
      victory: { fps: 10, loop: true, frames: victoryFrames },
    },
  });

  console.log(
    JSON.stringify(
      {
        character: metadata.character,
        version: metadata.version,
        outDir: OUT_DIR,
        totalFrames: qaReport.totalFrames,
        passedMechanicalQa: qaReport.passedMechanicalQa,
        badDimensions: qaReport.badDimensions,
        totalOrphans: qaReport.totalOrphans,
        clippedCount: qaReport.clippedCount,
        footLiftNativePx,
      },
      null,
      2
    )
  );
}

main();
