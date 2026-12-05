#!/usr/bin/env node
/**
 * Editable Pixel-Art Source for ANIME TOWER — Son Goku (Chibi JRPG 16-bit)
 * Internal non-commercial prototype; requires official license before public release.
 */
import path from 'node:path';
import {
  ANCHOR_X,
  ANCHOR_Y,
  BASE_Y,
  FOOT_Y,
  FRAME_H,
  FRAME_W,
  PixelCanvas,
  SHARED_COLORS,
  SHEET_COLS,
  SHEET_ROWS,
  buildAndWriteAvatarAssets,
  drawGroundShadow,
  drawKiAuraBack,
  drawPixelStar,
} from '../../_shared/pixelSpriteBuilder.mjs';

const OUT_DIR = path.resolve(import.meta.dirname, '..');

const P = {
  ink: SHARED_COLORS.ink,
  white: SHARED_COLORS.white,
  skinHi: [255, 224, 194, 255],
  skinMid: [244, 196, 155, 255],
  skinSh: [196, 138, 98, 255],
  hairHi: [59, 66, 92, 255],
  hairMid: [21, 24, 38, 255],
  giHi: [255, 164, 91, 255],
  giMid: [255, 107, 26, 255],
  giSh: [194, 65, 12, 255],
  blueHi: [59, 130, 246, 255],
  blueMid: [29, 78, 216, 255],
  blueSh: [30, 58, 138, 255],
  bootTrim: [250, 204, 21, 255],
  kiGold: [255, 232, 102, 255],
  kiAmber: [255, 158, 44, 255],
  mouth: [164, 44, 58, 255],
};

function drawGokuHead(c, cx, cy, expr = 'cheerful') {
  // Signature asymmetric Goku hair: 4 large spikes left, 3 large spikes right
  c.ellipse(cx, cy - 1, 12, 9.5, P.hairMid);
  const leftSpikes = [
    [-16, -7, 6, 4],
    [-17, -2, 7, 4],
    [-15, 2, 6, 4],
    [-11, -12, 6, 5],
  ];
  const rightSpikes = [
    [10, -8, 6, 4],
    [11, -3, 6, 4],
    [9, 2, 5, 4],
  ];
  for (const [sx, sy, sw, sh] of [...leftSpikes, ...rightSpikes]) {
    c.rect(cx + sx, cy + sy, sw, sh, P.hairMid);
  }
  c.rect(cx - 4, cy - 12, 8, 5, P.hairMid);
  c.rect(cx - 10, cy - 9, 4, 2, P.hairHi);
  c.rect(cx - 2, cy - 10, 4, 2, P.hairHi);

  // Ears & warm chibi face
  c.ellipse(cx - 10, cy + 2, 2, 2.5, P.skinMid);
  c.ellipse(cx + 10, cy + 2, 2, 2.5, P.skinSh);
  c.ellipse(cx, cy + 2, 10, 9, P.skinMid);
  c.ellipse(cx - 3.5, cy + 1, 4.5, 4, P.skinHi);
  c.ellipse(cx + 6, cy + 4, 3, 4, P.skinSh);

  // Forehead bangs
  c.rect(cx - 8, cy - 6, 16, 4, P.hairMid);
  c.rect(cx - 7, cy - 2, 3, 4, P.hairMid);
  c.rect(cx - 1, cy - 2, 3, 5, P.hairMid);
  c.rect(cx + 5, cy - 2, 3, 4, P.hairMid);

  // Expressive eyes
  c.rect(cx - 7, cy + 1, 3, 4, P.ink);
  c.setPixel(cx - 7, cy + 1, P.white);
  c.rect(cx + 4, cy + 1, 3, 4, P.ink);
  c.setPixel(cx + 4, cy + 1, P.white);

  if (expr === 'fierce') {
    c.rect(cx - 8, cy, 4, 1, P.ink);
    c.rect(cx + 4, cy, 4, 1, P.ink);
    c.rect(cx - 3, cy + 7, 6, 1, P.ink);
  } else {
    c.rect(cx - 4, cy + 6, 8, 3, P.ink);
    c.rect(cx - 3, cy + 7, 6, 1, P.white);
    c.rect(cx - 3, cy + 8, 6, 1, P.mouth);
  }
}

function drawGokuTorso(c, cx, ty, beltFlutter = 0) {
  c.rect(cx - 2, ty - 2, 4, 3, P.skinSh);
  // Royal blue undershirt V-neck
  c.rect(cx - 3, ty, 6, 4, P.blueMid);
  // Orange gi torso
  c.rect(cx - 7, ty + 1, 5, 9, P.giMid);
  c.rect(cx - 7, ty + 1, 2, 8, P.giHi);
  c.rect(cx + 2, ty + 1, 5, 9, P.giMid);
  c.rect(cx + 5, ty + 1, 2, 8, P.giSh);
  c.rect(cx - 3, ty + 4, 6, 6, P.giMid);
  // Royal blue tied belt + short tails
  c.rect(cx - 7, ty + 9, 14, 3, P.blueMid);
  c.rect(cx - 6, ty + 9, 6, 1, P.blueHi);
  c.rect(cx - 2, ty + 11, 2, 3 + Math.abs(beltFlutter), P.blueMid);
  c.rect(cx + 1 + beltFlutter, ty + 11, 2, 3, P.blueSh);
  // Orange gi pants waist
  c.rect(cx - 7, ty + 12, 14, 4, P.giMid);
}

function drawGokuLeg(c, hipX, hipY, footX, footY, isRight = false) {
  const midX = Math.round((hipX + footX) / 2);
  const midY = Math.round(hipY + (footY - hipY) * 0.45);
  c.line(hipX, hipY, midX, midY, isRight ? P.giSh : P.giMid, 5);
  c.line(midX, midY + 1, footX, footY - 2, isRight ? P.blueSh : P.blueMid, 4);
  c.rect(footX - 3, footY - 2, 7, 1, P.bootTrim);
  c.rect(footX - 3, footY - 1, 7, 2, P.blueMid);
  c.rect(footX - 3, footY + 1, 7, 1, P.blueSh);
}

function drawGokuArm(c, x0, y0, x1, y1, isRight = false) {
  c.ellipse(x0, y0, 2.5, 2.3, isRight ? P.giSh : P.giMid);
  c.line(x0, y0 + 1, x1, y1, isRight ? P.skinSh : P.skinMid, 3);
  // Royal blue wristband near hand
  const wx = Math.round(x0 + (x1 - x0) * 0.72);
  const wy = Math.round(y0 + (y1 - y0) * 0.72);
  c.ellipse(wx, wy, 2.1, 2.1, P.blueMid);
  c.ellipse(x1, y1, 2.4, 2.3, isRight ? P.skinSh : P.skinMid);
}

function renderIdle(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const bob = frame === 1 || frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + bob;
  drawGroundShadow(c, cx);
  drawGokuLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawGokuLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawGokuTorso(c, cx, ty, frame === 2 ? 1 : 0);
  // Martial arts guard
  drawGokuArm(c, cx - 8, ty + 2, cx - 11, ty + 7, false);
  drawGokuArm(c, cx + 8, ty + 2, cx + 10, ty + 5, true);
  drawGokuHead(c, cx, 19 + BASE_Y + bob, 'cheerful');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderClimb(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;

  if (frame === 0) {
    // F0: deep martial-arts crouch, palms pulled to waist
    const ty = 33 + BASE_Y;
    drawGroundShadow(c, cx, FOOT_Y + 1, 10);
    drawGokuLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y, false);
    drawGokuLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawGokuTorso(c, cx, ty, 0);
    drawGokuArm(c, cx - 8, ty + 2, cx - 7, ty + 9, false);
    drawGokuArm(c, cx + 8, ty + 2, cx + 7, ty + 9, true);
    drawGokuHead(c, cx, 22 + BASE_Y, 'fierce');
  } else if (frame === 1) {
    // F1: golden Ki aura burst behind torso
    const ty = 32 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 3, P.kiAmber, P.kiGold, 1);
    drawGokuLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y, false);
    drawGokuLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawGokuTorso(c, cx, ty, 1);
    drawGokuArm(c, cx - 8, ty + 2, cx - 11, ty + 7, false);
    drawGokuArm(c, cx + 8, ty + 2, cx + 11, ty + 7, true);
    drawGokuHead(c, cx, 21 + BASE_Y, 'fierce');
  } else if (frame === 2) {
    // F2: powerful upward Ki flight with right fist raised high
    const ty = 27 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 4, P.kiAmber, P.kiGold, 1.1);
    drawGokuLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y - 3, false);
    drawGokuLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y - 6, true);
    drawGokuTorso(c, cx, ty, 1);
    drawGokuArm(c, cx - 8, ty + 2, cx - 11, ty + 8, false);
    drawGokuArm(c, cx + 8, ty + 2, cx + 10, ty - 9, true);
    drawGokuHead(c, cx, 16 + BASE_Y, 'fierce');
  } else if (frame === 3) {
    // F3: sustained vertical Ki propulsion with golden flame aura behind
    const ty = 25 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 4, P.kiAmber, P.kiGold, 1.1);
    drawGokuLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y - 6, false);
    drawGokuLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y - 4, true);
    drawGokuTorso(c, cx, ty, 1);
    drawGokuArm(c, cx - 8, ty + 2, cx - 10, ty - 7, false);
    drawGokuArm(c, cx + 8, ty + 2, cx + 11, ty + 7, true);
    drawGokuHead(c, cx, 14 + BASE_Y, 'fierce');
  } else if (frame === 4) {
    // F4: compact Ki aura around shoulders, knee tucked slightly
    const ty = 26 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 4, P.kiAmber, P.kiGold, 0.85);
    drawGokuLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y - 5, false);
    drawGokuLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y - 3, true);
    drawGokuTorso(c, cx, ty, 0);
    drawGokuArm(c, cx - 8, ty + 2, cx - 10, ty + 6, false);
    drawGokuArm(c, cx + 8, ty + 2, cx + 10, ty - 5, true);
    drawGokuHead(c, cx, 15 + BASE_Y, 'cheerful');
  } else {
    // F5: controlled descent of boots toward y = 91
    const ty = 29 + BASE_Y;
    drawGokuLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y - 1, false);
    drawGokuLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y - 1, true);
    drawGokuTorso(c, cx, ty, 0);
    drawGokuArm(c, cx - 8, ty + 2, cx - 11, ty + 6, false);
    drawGokuArm(c, cx + 8, ty + 2, cx + 11, ty + 6, true);
    drawGokuHead(c, cx, 18 + BASE_Y, 'cheerful');
  }

  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderLand(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const squash = frame === 0 ? 3 : frame === 1 ? 1 : 0;
  const ty = 30 + BASE_Y + squash;
  drawGroundShadow(c, cx, FOOT_Y + 1, frame === 0 ? 12 : 9);
  drawGokuLeg(c, cx - 4, ty + 14, cx - (5 + squash), FOOT_Y, false);
  drawGokuLeg(c, cx + 4, ty + 14, cx + (5 + squash), FOOT_Y, true);
  drawGokuTorso(c, cx, ty, frame === 0 ? 1 : 0);
  drawGokuArm(c, cx - 8, ty + 2, cx - 11, ty + 7, false);
  drawGokuArm(c, cx + 8, ty + 2, cx + 11, ty + 7, true);
  drawGokuHead(c, cx, 19 + BASE_Y + squash, 'cheerful');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderVictory(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const hop = frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + hop;
  drawGroundShadow(c, cx);
  drawGokuLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y + hop, false);
  drawGokuLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y + hop, true);
  drawGokuTorso(c, cx, ty, frame === 2 ? 1 : 0);
  // Classic hand-behind-head + raised fist
  drawGokuArm(c, cx - 8, ty + 2, cx - 10, ty - 7, false);
  drawGokuArm(c, cx + 8, ty + 2, cx + 10, ty + 5, true);
  drawGokuHead(c, cx, 19 + BASE_Y + hop, 'cheerful');
  if (frame === 1 || frame === 2) {
    drawPixelStar(c, cx - 15, ty - 14, P.kiGold);
    drawPixelStar(c, cx + 15, ty - 12, P.giHi);
  }
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderPortrait() {
  const c = new PixelCanvas(64, 64);
  const cx = 32;
  c.rect(cx - 5, 42, 10, 8, P.skinSh);
  c.rect(cx - 15, 48, 30, 16, P.giMid);
  c.rect(cx - 15, 48, 6, 16, P.giHi);
  c.rect(cx - 6, 48, 12, 16, P.blueMid);
  // Iconic 4+3 asymmetric spikes
  c.ellipse(cx, 28, 15, 13, P.hairMid);
  const spikes = [
    [-21, 18, 8, 6], [-22, 24, 9, 5], [-19, 30, 8, 5], [-14, 11, 8, 7],
    [13, 18, 8, 6], [14, 24, 8, 5], [11, 30, 7, 5],
  ];
  for (const [sx, sy, sw, sh] of spikes) {
    c.rect(cx + sx, sy, sw, sh, P.hairMid);
  }
  c.rect(cx - 11, 14, 5, 2, P.hairHi);
  c.ellipse(cx, 31, 13, 12, P.skinMid);
  c.ellipse(cx - 5, 29, 6, 5, P.skinHi);
  c.rect(cx - 10, 19, 20, 6, P.hairMid);
  c.rect(cx - 9, 25, 4, 5, P.hairMid);
  c.rect(cx - 1, 25, 4, 6, P.hairMid);
  c.rect(cx + 6, 25, 4, 5, P.hairMid);
  c.rect(cx - 9, 31, 4, 5, P.ink);
  c.setPixel(cx - 9, 31, P.white);
  c.rect(cx + 5, 31, 4, 5, P.ink);
  c.setPixel(cx + 5, 31, P.white);
  c.rect(cx - 5, 39, 10, 4, P.ink);
  c.rect(cx - 4, 40, 8, 2, P.white);
  c.applyPixelOutline(P.ink, 63);
  return c;
}

const metadata = {
  avatarId: 'goku_saiyan',
  displayName: 'Son Goku',
  franchise: 'Dragon Ball',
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
  editableSource: 'source/buildGokuSprites.mjs',
  animations: {
    idle: { row: 0, startCol: 0, frameCount: 4, fps: 4, loop: true, durationMs: 1000 },
    climb: { row: 1, startCol: 0, frameCount: 6, fps: 11, loop: false, durationMs: 540 },
    land: { row: 2, startCol: 0, frameCount: 3, fps: 12, loop: false, durationMs: 240 },
    victory: { row: 3, startCol: 0, frameCount: 4, fps: 6, loop: true, durationMs: 667 },
  },
  ascentProfile: {
    style: 'ki-dash',
    label: 'Propulsión de Ki',
    anticipationMs: 220,
    travelMs: 540,
    landingMs: 240,
    easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
    vfx: {
      kind: 'ki-aura',
      primaryColor: '#FFE866',
      secondaryColor: '#FF9E2C',
      layer: 'behind',
      origin: 'body-back',
    },
  },
  files: { spritesheet: 'spritesheet.png', portrait: 'portrait.png' },
};

const { sheetPath, portraitPath, metadataPath } = buildAndWriteAvatarAssets({
  outDir: OUT_DIR,
  renderIdle,
  renderClimb,
  renderLand,
  renderVictory,
  renderPortrait,
  metadata,
});
console.log('Generated Son Goku assets:', sheetPath, portraitPath, metadataPath);
