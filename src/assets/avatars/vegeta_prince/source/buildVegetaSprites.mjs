#!/usr/bin/env node
/**
 * Editable Pixel-Art Source for ANIME TOWER — Vegeta (Chibi JRPG 16-bit)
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
  skinHi: [255, 226, 202, 255],
  skinMid: [242, 200, 168, 255],
  skinSh: [192, 143, 114, 255],
  hairHi: [56, 65, 94, 255],
  hairMid: [20, 23, 36, 255],
  armorHi: [255, 255, 255, 255],
  armorMid: [241, 245, 249, 255],
  armorSh: [148, 163, 184, 255],
  goldHi: [254, 240, 138, 255],
  goldMid: [234, 179, 8, 255],
  suitHi: [59, 130, 246, 255],
  suitMid: [30, 58, 138, 255],
  suitSh: [15, 31, 82, 255],
  kiBlue: [96, 165, 250, 255],
  kiIce: [224, 242, 254, 255],
};

function drawVegetaHead(c, cx, cy, expr = 'scowl') {
  // Tall vertical flame-shaped hair (distinct from Goku's lateral spikes)
  c.ellipse(cx, cy - 4, 11, 10, P.hairMid);
  c.rect(cx - 9, cy - 17, 18, 9, P.hairMid);
  c.rect(cx - 6, cy - 21, 12, 6, P.hairMid);
  c.rect(cx - 3, cy - 23, 6, 4, P.hairMid);
  c.rect(cx - 6, cy - 16, 4, 3, P.hairHi);
  c.rect(cx - 2, cy - 20, 3, 2, P.hairHi);

  // Ears & proud chibi face
  c.ellipse(cx - 10, cy + 2, 2, 2.5, P.skinMid);
  c.ellipse(cx + 10, cy + 2, 2, 2.5, P.skinSh);
  c.ellipse(cx, cy + 2, 9.6, 8.8, P.skinMid);
  c.ellipse(cx - 3.5, cy + 1, 4.5, 4, P.skinHi);
  c.ellipse(cx + 6, cy + 4, 3, 4, P.skinSh);

  // Prominent M-shaped widow's peak hairline
  c.rect(cx - 9, cy - 7, 18, 3, P.hairMid);
  c.rect(cx - 2, cy - 4, 4, 3, P.hairMid);
  c.rect(cx - 1, cy - 2, 2, 2, P.hairMid);

  // Sharp angled brows & proud eyes
  c.rect(cx - 7, cy + 1, 3, 3, P.ink);
  c.setPixel(cx - 7, cy + 1, P.white);
  c.rect(cx - 8, cy, 4, 1, P.ink);

  c.rect(cx + 4, cy + 1, 3, 3, P.ink);
  c.setPixel(cx + 4, cy + 1, P.white);
  c.rect(cx + 4, cy, 4, 1, P.ink);

  c.setPixel(cx, cy + 4, P.skinSh);
  if (expr === 'smirk') {
    c.rect(cx - 3, cy + 7, 5, 1, P.ink);
    c.setPixel(cx + 2, cy + 6, P.ink);
  } else {
    c.rect(cx - 3, cy + 7, 6, 1, P.ink);
  }
}

function drawVegetaTorso(c, cx, ty) {
  c.rect(cx - 2, ty - 2, 4, 3, P.skinSh);
  // Navy bodysuit neck & base
  c.rect(cx - 7, ty, 14, 15, P.suitMid);
  // White Saiyan battle armor chestplate + gold straps/ribs
  c.rect(cx - 7, ty + 1, 14, 11, P.armorMid);
  c.rect(cx - 7, ty + 1, 5, 10, P.armorHi);
  c.rect(cx + 3, ty + 2, 4, 9, P.armorSh);
  c.rect(cx - 6, ty, 3, 4, P.goldMid);
  c.rect(cx + 3, ty, 3, 4, P.goldMid);
  c.rect(cx - 6, ty + 8, 12, 2, P.goldMid);
  c.rect(cx - 5, ty + 8, 5, 1, P.goldHi);
  // Navy bodysuit waist
  c.rect(cx - 7, ty + 12, 14, 4, P.suitMid);
  c.rect(cx + 2, ty + 12, 5, 4, P.suitSh);
}

function drawVegetaLeg(c, hipX, hipY, footX, footY, isRight = false) {
  const midX = Math.round((hipX + footX) / 2);
  const midY = Math.round(hipY + (footY - hipY) * 0.45);
  c.line(hipX, hipY, midX, midY, isRight ? P.suitSh : P.suitMid, 5);
  // White Saiyan boots with golden toe cap
  c.line(midX, midY + 1, footX, footY - 2, isRight ? P.armorSh : P.armorMid, 4);
  c.rect(footX - 3, footY - 1, 7, 2, P.armorMid);
  c.rect(footX + 1, footY - 1, 3, 2, P.goldMid);
  c.rect(footX - 3, footY + 1, 7, 1, P.armorSh);
}

function drawVegetaArm(c, x0, y0, x1, y1, isRight = false) {
  c.ellipse(x0, y0, 2.5, 2.3, isRight ? P.suitSh : P.suitMid);
  c.line(x0, y0 + 1, x1, y1, isRight ? P.suitSh : P.suitMid, 3);
  // Crisp white Saiyan gloves
  c.ellipse(x1, y1, 2.5, 2.4, isRight ? P.armorSh : P.armorHi);
}

function renderIdle(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const bob = frame === 1 || frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + bob;
  drawGroundShadow(c, cx);
  drawVegetaLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawVegetaLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawVegetaTorso(c, cx, ty);
  // Arms crossed proudly over chestplate
  drawVegetaArm(c, cx - 8, ty + 2, cx + 2, ty + 5, false);
  drawVegetaArm(c, cx + 8, ty + 2, cx - 2, ty + 5, true);
  drawVegetaHead(c, cx, 19 + BASE_Y + bob, 'scowl');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderClimb(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;

  if (frame === 0) {
    // F0: uncrosses arms, fists clenched tightly at sides
    const ty = 32 + BASE_Y;
    drawGroundShadow(c, cx, FOOT_Y + 1, 9);
    drawVegetaLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y, false);
    drawVegetaLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y, true);
    drawVegetaTorso(c, cx, ty);
    drawVegetaArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 10, ty + 9, true);
    drawVegetaHead(c, cx, 21 + BASE_Y, 'scowl');
  } else if (frame === 1) {
    // F1: sharp electric-blue/white Ki explosion behind shoulders
    const ty = 31 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 2, P.kiBlue, P.kiIce, 1);
    drawVegetaLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y, false);
    drawVegetaLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y, true);
    drawVegetaTorso(c, cx, ty);
    drawVegetaArm(c, cx - 8, ty + 2, cx - 11, ty + 8, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 11, ty + 8, true);
    drawVegetaHead(c, cx, 20 + BASE_Y, 'scowl');
  } else if (frame === 2) {
    // F2: rigid high-pressure vertical propulsion, fists down/back
    const ty = 26 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 3, P.kiBlue, P.kiIce, 1.1);
    drawVegetaLeg(c, cx - 4, ty + 14, cx - 4, FOOT_Y - 4, false);
    drawVegetaLeg(c, cx + 4, ty + 14, cx + 4, FOOT_Y - 4, true);
    drawVegetaTorso(c, cx, ty);
    drawVegetaArm(c, cx - 8, ty + 2, cx - 11, ty + 10, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 11, ty + 10, true);
    drawVegetaHead(c, cx, 15 + BASE_Y, 'scowl');
  } else if (frame === 3) {
    // F3: upright royal-blue Ki-spike aura flaring behind armor
    const ty = 25 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 3, P.kiBlue, P.kiIce, 1.1);
    drawVegetaLeg(c, cx - 4, ty + 14, cx - 4, FOOT_Y - 5, false);
    drawVegetaLeg(c, cx + 4, ty + 14, cx + 4, FOOT_Y - 5, true);
    drawVegetaTorso(c, cx, ty);
    drawVegetaArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 10, ty + 9, true);
    drawVegetaHead(c, cx, 14 + BASE_Y, 'scowl');
  } else if (frame === 4) {
    // F4: crisp mid-air brake above platform, torso upright
    const ty = 27 + BASE_Y;
    drawKiAuraBack(c, cx, ty + 3, P.kiBlue, P.kiIce, 0.8);
    drawVegetaLeg(c, cx - 4, ty + 14, cx - 4, FOOT_Y - 3, false);
    drawVegetaLeg(c, cx + 4, ty + 14, cx + 4, FOOT_Y - 3, true);
    drawVegetaTorso(c, cx, ty);
    drawVegetaArm(c, cx - 8, ty + 2, cx - 10, ty + 8, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 10, ty + 8, true);
    drawVegetaHead(c, cx, 16 + BASE_Y, 'smirk');
  } else {
    // F5: parallel white boots locked for landing at y = 91
    const ty = 29 + BASE_Y;
    drawVegetaLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y - 1, false);
    drawVegetaLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y - 1, true);
    drawVegetaTorso(c, cx, ty);
    drawVegetaArm(c, cx - 8, ty + 2, cx - 9, ty + 8, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 9, ty + 8, true);
    drawVegetaHead(c, cx, 18 + BASE_Y, 'scowl');
  }

  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderLand(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const squash = frame === 0 ? 2 : frame === 1 ? 1 : 0;
  const ty = 30 + BASE_Y + squash;
  drawGroundShadow(c, cx, FOOT_Y + 1, frame === 0 ? 11 : 8);
  drawVegetaLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y, false);
  drawVegetaLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y, true);
  drawVegetaTorso(c, cx, ty);
  if (frame === 2) {
    drawVegetaArm(c, cx - 8, ty + 2, cx + 2, ty + 5, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx - 2, ty + 5, true);
  } else {
    drawVegetaArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
    drawVegetaArm(c, cx + 8, ty + 2, cx + 10, ty + 9, true);
  }
  drawVegetaHead(c, cx, 19 + BASE_Y + squash, 'scowl');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderVictory(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const ty = 30 + BASE_Y;
  drawGroundShadow(c, cx);
  if (frame === 1 || frame === 2) {
    drawKiAuraBack(c, cx, ty + 2, P.kiBlue, P.kiIce, 0.7);
  }
  drawVegetaLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawVegetaLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawVegetaTorso(c, cx, ty);
  drawVegetaArm(c, cx - 8, ty + 2, cx + 2, ty + 5, false);
  drawVegetaArm(c, cx + 8, ty + 2, cx - 2, ty + 5, true);
  drawVegetaHead(c, cx, 19 + BASE_Y, 'smirk');
  if (frame === 1 || frame === 2) {
    drawPixelStar(c, cx - 15, ty - 14, P.kiIce);
    drawPixelStar(c, cx + 15, ty - 12, P.kiBlue);
  }
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderPortrait() {
  const c = new PixelCanvas(64, 64);
  const cx = 32;
  // Neck + White/gold Saiyan armor shoulders
  c.rect(cx - 5, 43, 10, 7, P.skinSh);
  c.rect(cx - 15, 48, 30, 16, P.armorMid);
  c.rect(cx - 15, 48, 6, 16, P.armorHi);
  c.rect(cx - 12, 46, 5, 7, P.goldMid);
  c.rect(cx + 7, 46, 5, 7, P.goldMid);
  c.rect(cx - 6, 48, 12, 16, P.suitMid);
  // Tall vertical flame hair
  c.ellipse(cx, 25, 14, 12, P.hairMid);
  c.rect(cx - 11, 8, 22, 12, P.hairMid);
  c.rect(cx - 7, 3, 14, 8, P.hairMid);
  c.rect(cx - 8, 9, 5, 3, P.hairHi);
  // Face + M-shaped widow's peak
  c.ellipse(cx, 33, 13, 12, P.skinMid);
  c.ellipse(cx - 5, 31, 6, 5, P.skinHi);
  c.rect(cx - 12, 20, 24, 5, P.hairMid);
  c.rect(cx - 3, 24, 6, 5, P.hairMid);
  c.rect(cx - 1, 28, 2, 2, P.hairMid);
  // Sharp proud eyes + smirk
  c.rect(cx - 9, 32, 4, 4, P.ink);
  c.setPixel(cx - 9, 32, P.white);
  c.rect(cx - 10, 31, 5, 1, P.ink);
  c.rect(cx + 5, 32, 4, 4, P.ink);
  c.setPixel(cx + 5, 32, P.white);
  c.rect(cx + 5, 31, 5, 1, P.ink);
  c.rect(cx - 4, 41, 7, 1, P.ink);
  c.setPixel(cx + 3, 40, P.ink);
  c.applyPixelOutline(P.ink, 63);
  return c;
}

const metadata = {
  avatarId: 'vegeta_prince',
  displayName: 'Vegeta',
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
  editableSource: 'source/buildVegetaSprites.mjs',
  animations: {
    idle: { row: 0, startCol: 0, frameCount: 4, fps: 4, loop: true, durationMs: 1000 },
    climb: { row: 1, startCol: 0, frameCount: 6, fps: 12, loop: false, durationMs: 480 },
    land: { row: 2, startCol: 0, frameCount: 3, fps: 12, loop: false, durationMs: 220 },
    victory: { row: 3, startCol: 0, frameCount: 4, fps: 6, loop: true, durationMs: 667 },
  },
  ascentProfile: {
    style: 'ki-dash',
    label: 'Estallido de Ki real',
    anticipationMs: 180,
    travelMs: 480,
    landingMs: 220,
    easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
    vfx: {
      kind: 'ki-aura',
      primaryColor: '#60A5FA',
      secondaryColor: '#E0F2FE',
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
console.log('Generated Vegeta assets:', sheetPath, portraitPath, metadataPath);
