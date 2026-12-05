#!/usr/bin/env node
/**
 * Editable Pixel-Art Source for ANIME TOWER — Sasuke Uchiha (Chibi JRPG 16-bit)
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
  drawPixelStar,
} from '../../_shared/pixelSpriteBuilder.mjs';

const OUT_DIR = path.resolve(import.meta.dirname, '..');

const P = {
  ink: SHARED_COLORS.ink,
  white: SHARED_COLORS.white,
  skinHi: [255, 236, 224, 255],
  skinMid: [245, 216, 200, 255],
  skinSh: [196, 161, 148, 255],
  hairHi: [51, 65, 85, 255],
  hairMid: [20, 25, 43, 255],
  shirtHi: [255, 255, 255, 255],
  shirtMid: [221, 228, 240, 255],
  shirtSh: [154, 168, 199, 255],
  ropeHi: [167, 139, 250, 255],
  ropeMid: [126, 87, 194, 255],
  ropeSh: [74, 46, 131, 255],
  clothMid: [39, 50, 77, 255],
  clothSh: [24, 32, 52, 255],
  sharingan: [239, 68, 68, 255],
  sparkCyan: [125, 249, 255, 225],
  sparkViolet: [167, 139, 250, 205],
};

function drawSasukeHead(c, cx, cy, expr = 'serene') {
  // Back duck-butt blue-black spikes
  c.ellipse(cx, cy - 1, 12.5, 9.5, P.hairMid);
  c.rect(cx - 14, cy - 8, 5, 6, P.hairMid);
  c.rect(cx + 9, cy - 9, 5, 6, P.hairMid);
  c.rect(cx - 4, cy - 12, 8, 5, P.hairMid);

  // Ears & cool pale chibi face
  c.ellipse(cx - 10, cy + 2, 2, 2.5, P.skinMid);
  c.ellipse(cx + 10, cy + 2, 2, 2.5, P.skinSh);
  c.ellipse(cx, cy + 2, 9.6, 8.8, P.skinMid);
  c.ellipse(cx - 3.5, cy + 1, 4.5, 4, P.skinHi);
  c.ellipse(cx + 6, cy + 4, 3, 4, P.skinSh);

  // Forehead hair & symmetric side bangs framing cheeks
  c.rect(cx - 10, cy - 7, 20, 5, P.hairMid);
  c.rect(cx - 11, cy - 2, 3, 9, P.hairMid);
  c.rect(cx + 8, cy - 2, 3, 9, P.hairMid);
  c.rect(cx - 5, cy - 3, 3, 4, P.hairMid);
  c.rect(cx + 2, cy - 3, 3, 4, P.hairMid);
  c.rect(cx - 7, cy - 6, 4, 2, P.hairHi);
  c.rect(cx + 2, cy - 6, 3, 1, P.hairHi);

  // Calm sharp eyes (Sharingan glint when charging/active)
  const isActive = expr === 'active' || expr === 'glint';
  c.rect(cx - 7, cy + 1, 3, 3, P.ink);
  c.setPixel(cx - 7, cy + 1, P.white);
  if (isActive) c.setPixel(cx - 6, cy + 2, P.sharingan);

  c.rect(cx + 4, cy + 1, 3, 3, P.ink);
  c.setPixel(cx + 4, cy + 1, P.white);
  if (isActive) c.setPixel(cx + 5, cy + 2, P.sharingan);

  c.setPixel(cx, cy + 4, P.skinSh);
  // Composed line mouth
  c.rect(cx - 2, cy + 7, 4, 1, P.ink);
}

function drawSasukeTorso(c, cx, ty, ropeSway = 0) {
  // High open collar
  c.rect(cx - 6, ty - 2, 12, 4, P.shirtMid);
  c.rect(cx - 3, ty - 2, 6, 4, P.skinMid);
  // Light grey-white shirt torso
  c.rect(cx - 7, ty + 1, 14, 9, P.shirtMid);
  c.rect(cx - 7, ty + 1, 5, 8, P.shirtHi);
  c.rect(cx + 3, ty + 2, 4, 7, P.shirtSh);
  // Thick twisted purple shimenawa rope belt
  c.rect(cx - 8, ty + 9, 16, 3, P.ropeMid);
  c.rect(cx - 7, ty + 9, 6, 1, P.ropeHi);
  c.rect(cx + 1, ty + 11, 7, 1, P.ropeSh);
  // Rope knot tail
  c.rect(cx + 5 + ropeSway, ty + 11, 3, 4, P.ropeMid);
  // Dark slate-blue waist cloth
  c.rect(cx - 7, ty + 12, 14, 4, P.clothMid);
  c.rect(cx + 2, ty + 12, 5, 4, P.clothSh);
}

function drawSasukeLeg(c, hipX, hipY, footX, footY, isRight = false) {
  const midX = Math.round((hipX + footX) / 2);
  const midY = Math.round(hipY + (footY - hipY) * 0.45);
  c.line(hipX, hipY, midX, midY, isRight ? P.clothSh : P.clothMid, 5);
  c.line(midX, midY + 1, footX, footY - 2, isRight ? P.skinSh : P.skinMid, 3);
  c.rect(footX - 3, footY - 1, 7, 2, P.clothMid);
  c.rect(footX - 3, footY + 1, 7, 1, P.clothSh);
}

function drawSasukeArm(c, x0, y0, x1, y1, isRight = false) {
  c.ellipse(x0, y0, 2.4, 2.2, isRight ? P.shirtSh : P.shirtMid);
  c.line(x0, y0 + 1, x1, y1, isRight ? P.shirtSh : P.shirtMid, 3);
  // Black forearm guard
  const mx = Math.round((x0 + x1) / 2);
  const my = Math.round((y0 + y1) / 2);
  c.line(mx, my, x1, y1, P.clothSh, 3);
  c.ellipse(x1, y1, 2.2, 2.2, isRight ? P.skinSh : P.skinMid);
}

function drawElectricArcs(c, x, y, spread = 1) {
  c.line(x - 4 * spread, y - 3, x + 2 * spread, y - 9, P.sparkCyan, 1);
  c.line(x + 3 * spread, y - 2, x - 2 * spread, y - 10, P.sparkViolet, 1);
  c.setPixel(x, y - 12, P.white);
}

function renderIdle(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const bob = frame === 1 || frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + bob;
  drawGroundShadow(c, cx);
  drawSasukeLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawSasukeLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawSasukeTorso(c, cx, ty, frame === 2 ? 1 : 0);
  drawSasukeArm(c, cx - 8, ty + 2, cx - 9, ty + 10, false);
  drawSasukeArm(c, cx + 8, ty + 2, cx + 9, ty + 10, true);
  drawSasukeHead(c, cx, 19 + BASE_Y + bob, frame === 2 ? 'glint' : 'serene');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderClimb(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;

  if (frame === 0) {
    // F0: composed slight lean, left hand lowered charging cyan sparks
    const ty = 32 + BASE_Y;
    drawGroundShadow(c, cx, FOOT_Y + 1, 9);
    drawSasukeLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y, false);
    drawSasukeLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y, true);
    drawSasukeTorso(c, cx, ty, 0);
    drawSasukeArm(c, cx - 8, ty + 2, cx - 12, ty + 10, false);
    drawSasukeArm(c, cx + 8, ty + 2, cx + 9, ty + 9, true);
    drawElectricArcs(c, cx - 12, ty + 10, 1);
    drawSasukeHead(c, cx, 21 + BASE_Y, 'active');
  } else if (frame === 1) {
    // F1: crisp electric spark flash around lowered hand & rear heel
    const ty = 31 + BASE_Y;
    drawElectricArcs(c, cx - 12, ty + 9, 1.5);
    drawElectricArcs(c, cx + 6, FOOT_Y, 1);
    drawSasukeLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y, false);
    drawSasukeLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawSasukeTorso(c, cx, ty, 1);
    drawSasukeArm(c, cx - 8, ty + 2, cx - 12, ty + 8, false);
    drawSasukeArm(c, cx + 8, ty + 2, cx + 10, ty + 8, true);
    drawSasukeHead(c, cx, 20 + BASE_Y, 'active');
  } else if (frame === 2) {
    // F2: sleek vertical arrow-dash upward with cyan streaks
    const ty = 26 + BASE_Y;
    c.line(cx - 5, ty + 14, cx - 5, FOOT_Y - 1, P.sparkCyan, 2);
    c.line(cx + 5, ty + 14, cx + 5, FOOT_Y - 1, P.sparkViolet, 2);
    drawSasukeLeg(c, cx - 4, ty + 14, cx - 4, FOOT_Y - 4, false);
    drawSasukeLeg(c, cx + 4, ty + 14, cx + 4, FOOT_Y - 3, true);
    drawSasukeTorso(c, cx, ty, 1);
    drawSasukeArm(c, cx - 8, ty + 2, cx - 10, ty + 11, false);
    drawSasukeArm(c, cx + 8, ty + 2, cx + 10, ty + 11, true);
    drawSasukeHead(c, cx, 15 + BASE_Y, 'active');
  } else if (frame === 3) {
    // F3: high-speed precision glide, purple rope streaming cleanly
    const ty = 25 + BASE_Y;
    c.line(cx, ty + 16, cx, FOOT_Y - 2, P.sparkCyan, 1);
    drawSasukeLeg(c, cx - 4, ty + 14, cx - 4, FOOT_Y - 5, false);
    drawSasukeLeg(c, cx + 4, ty + 14, cx + 4, FOOT_Y - 5, true);
    drawSasukeTorso(c, cx, ty, 1);
    drawSasukeArm(c, cx - 8, ty + 2, cx - 9, ty + 10, false);
    drawSasukeArm(c, cx + 8, ty + 2, cx + 9, ty + 10, true);
    drawSasukeHead(c, cx, 14 + BASE_Y, 'active');
  } else if (frame === 4) {
    // F4: controlled downward-reaching lead foot
    const ty = 27 + BASE_Y;
    drawSasukeLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y - 2, false);
    drawSasukeLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y - 4, true);
    drawSasukeTorso(c, cx, ty, 0);
    drawSasukeArm(c, cx - 8, ty + 2, cx - 9, ty + 9, false);
    drawSasukeArm(c, cx + 8, ty + 2, cx + 9, ty + 9, true);
    drawSasukeHead(c, cx, 16 + BASE_Y, 'serene');
  } else {
    // F5: silent vertical deceleration into y = 91
    const ty = 29 + BASE_Y;
    drawSasukeLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y - 1, false);
    drawSasukeLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y - 1, true);
    drawSasukeTorso(c, cx, ty, 0);
    drawSasukeArm(c, cx - 8, ty + 2, cx - 9, ty + 10, false);
    drawSasukeArm(c, cx + 8, ty + 2, cx + 9, ty + 10, true);
    drawSasukeHead(c, cx, 18 + BASE_Y, 'serene');
  }

  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderLand(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const squash = frame === 0 ? 2 : frame === 1 ? 1 : 0;
  const ty = 30 + BASE_Y + squash;
  drawGroundShadow(c, cx, FOOT_Y + 1, frame === 0 ? 10 : 8);
  drawSasukeLeg(c, cx - 4, ty + 14, cx - (4 + squash), FOOT_Y, false);
  drawSasukeLeg(c, cx + 4, ty + 14, cx + (4 + squash), FOOT_Y, true);
  drawSasukeTorso(c, cx, ty, 0);
  drawSasukeArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
  drawSasukeArm(c, cx + 8, ty + 2, cx + 10, ty + 9, true);
  drawSasukeHead(c, cx, 19 + BASE_Y + squash, 'serene');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderVictory(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const ty = 30 + BASE_Y;
  drawGroundShadow(c, cx);
  drawSasukeLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawSasukeLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawSasukeTorso(c, cx, ty, frame === 2 ? 1 : 0);
  // Serene crossed arms
  drawSasukeArm(c, cx - 8, ty + 2, cx + 2, ty + 6, false);
  drawSasukeArm(c, cx + 8, ty + 2, cx - 2, ty + 6, true);
  drawSasukeHead(c, cx, 19 + BASE_Y, frame === 2 ? 'glint' : 'serene');
  if (frame === 1 || frame === 2) {
    drawPixelStar(c, cx - 15, ty - 12, P.sparkCyan);
    drawPixelStar(c, cx + 15, ty - 10, P.ropeHi);
  }
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderPortrait() {
  const c = new PixelCanvas(64, 64);
  const cx = 32;
  // High white collar + purple rope hint
  c.rect(cx - 15, 48, 30, 16, P.shirtMid);
  c.rect(cx - 15, 48, 6, 16, P.shirtHi);
  c.rect(cx - 10, 44, 20, 8, P.shirtMid);
  c.rect(cx - 6, 42, 12, 22, P.skinMid);
  c.rect(cx - 12, 59, 24, 5, P.ropeMid);
  // Head
  c.ellipse(cx, 28, 16, 13, P.hairMid);
  c.rect(cx - 18, 18, 6, 8, P.hairMid);
  c.rect(cx + 12, 17, 6, 8, P.hairMid);
  c.ellipse(cx, 31, 13, 12, P.skinMid);
  c.ellipse(cx - 5, 29, 6, 5, P.skinHi);
  c.rect(cx - 14, 16, 28, 7, P.hairMid);
  c.rect(cx - 14, 23, 4, 11, P.hairMid);
  c.rect(cx + 10, 23, 4, 11, P.hairMid);
  c.rect(cx - 6, 22, 4, 6, P.hairMid);
  c.rect(cx + 2, 22, 4, 6, P.hairMid);
  c.rect(cx - 9, 17, 5, 2, P.hairHi);
  // Sharp eyes
  c.rect(cx - 9, 31, 4, 4, P.ink);
  c.setPixel(cx - 9, 31, P.white);
  c.rect(cx + 5, 31, 4, 4, P.ink);
  c.setPixel(cx + 5, 31, P.white);
  c.rect(cx - 3, 40, 6, 1, P.ink);
  c.applyPixelOutline(P.ink, 63);
  return c;
}

const metadata = {
  avatarId: 'sasuke_uchiha',
  displayName: 'Sasuke Uchiha',
  franchise: 'Naruto',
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
  editableSource: 'source/buildSasukeSprites.mjs',
  animations: {
    idle: { row: 0, startCol: 0, frameCount: 4, fps: 4, loop: true, durationMs: 1000 },
    climb: { row: 1, startCol: 0, frameCount: 6, fps: 14, loop: false, durationMs: 440 },
    land: { row: 2, startCol: 0, frameCount: 3, fps: 14, loop: false, durationMs: 180 },
    victory: { row: 3, startCol: 0, frameCount: 4, fps: 6, loop: true, durationMs: 667 },
  },
  ascentProfile: {
    style: 'chakra-step',
    label: 'Paso relámpago',
    anticipationMs: 140,
    travelMs: 440,
    landingMs: 180,
    easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
    vfx: {
      kind: 'sparks',
      primaryColor: '#7DF9FF',
      secondaryColor: '#818CF8',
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
console.log('Generated Sasuke Uchiha assets:', sheetPath, portraitPath, metadataPath);
