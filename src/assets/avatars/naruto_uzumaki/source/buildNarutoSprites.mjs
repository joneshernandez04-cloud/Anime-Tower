#!/usr/bin/env node
/**
 * Editable Pixel-Art Source for ANIME TOWER — Naruto Uzumaki (Chibi JRPG 16-bit)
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
  drawSmokePuffs,
} from '../../_shared/pixelSpriteBuilder.mjs';

const OUT_DIR = path.resolve(import.meta.dirname, '..');

const P = {
  ink: SHARED_COLORS.ink,
  white: SHARED_COLORS.white,
  skinHi: [255, 229, 200, 255],
  skinMid: [246, 200, 158, 255],
  skinSh: [201, 140, 99, 255],
  whisker: [154, 91, 58, 255],
  hairHi: [254, 240, 138, 255],
  hairMid: [250, 204, 21, 255],
  hairSh: [202, 138, 4, 255],
  bandCloth: [30, 41, 59, 255],
  plateHi: [226, 232, 240, 255],
  plateMid: [148, 163, 184, 255],
  orangeHi: [253, 186, 116, 255],
  orangeMid: [249, 115, 22, 255],
  orangeSh: [194, 65, 12, 255],
  blackHi: [51, 58, 79, 255],
  blackMid: [30, 36, 54, 255],
  blackSh: [18, 22, 34, 255],
  blueEye: [56, 189, 248, 255],
  bandage: [241, 245, 249, 255],
  chakraHi: [255, 244, 184, 255],
  chakraMid: [249, 115, 22, 255],
  mouth: [164, 44, 58, 255],
};

function drawNarutoHead(c, cx, cy, expr = 'grin') {
  // Radial spiky blond hair silhouette
  c.ellipse(cx, cy - 1, 13, 10, P.hairSh);
  const spikes = [
    [-13, -6, 4, 6],
    [-10, -10, 4, 7],
    [-5, -12, 4, 8],
    [0, -13, 4, 8],
    [5, -11, 4, 7],
    [9, -8, 4, 6],
    [11, -4, 3, 5],
  ];
  for (const [sx, sy, sw, sh] of spikes) {
    c.rect(cx + sx, cy + sy, sw, sh, P.hairMid);
  }
  c.rect(cx - 8, cy - 10, 4, 2, P.hairHi);
  c.rect(cx - 1, cy - 11, 3, 2, P.hairHi);

  // Ears & face
  c.ellipse(cx - 10.5, cy + 2, 2, 2.5, P.skinMid);
  c.ellipse(cx + 10.5, cy + 2, 2, 2.5, P.skinSh);
  c.ellipse(cx, cy + 2, 10, 9, P.skinMid);
  c.ellipse(cx - 3.5, cy + 1, 4.5, 4, P.skinHi);
  c.ellipse(cx + 6, cy + 4, 3, 4, P.skinSh);

  // Navy forehead protector + metal plate
  c.rect(cx - 10, cy - 5, 20, 4, P.bandCloth);
  c.rect(cx - 5, cy - 5, 10, 4, P.plateMid);
  c.rect(cx - 4, cy - 5, 7, 2, P.plateHi);
  c.setPixel(cx - 4, cy - 3, P.ink);
  c.setPixel(cx + 3, cy - 3, P.ink);

  // Blond bangs peeking below headband
  c.rect(cx - 9, cy - 1, 3, 3, P.hairMid);
  c.rect(cx + 6, cy - 1, 3, 3, P.hairMid);

  // Expressive blue eyes
  c.rect(cx - 7, cy + 1, 3, 4, P.ink);
  c.setPixel(cx - 7, cy + 1, P.white);
  c.setPixel(cx - 5, cy + 3, P.blueEye);

  c.rect(cx + 4, cy + 1, 3, 4, P.ink);
  c.setPixel(cx + 4, cy + 1, P.white);
  c.setPixel(cx + 6, cy + 3, P.blueEye);

  // 3 whisker marks per cheek
  for (let w = 0; w < 3; w += 1) {
    c.rect(cx - 9, cy + 3 + w * 2, 2, 1, P.whisker);
    c.rect(cx + 7, cy + 3 + w * 2, 2, 1, P.whisker);
  }

  // Mouth
  if (expr === 'grin') {
    c.rect(cx - 4, cy + 6, 8, 3, P.ink);
    c.rect(cx - 3, cy + 7, 6, 1, P.white);
    c.rect(cx - 3, cy + 8, 6, 1, P.mouth);
  } else {
    c.rect(cx - 3, cy + 7, 6, 2, P.ink);
    c.rect(cx - 2, cy + 7, 4, 1, P.white);
  }
}

function drawNarutoTorso(c, cx, ty) {
  c.rect(cx - 2, ty - 2, 4, 3, P.skinSh);
  // Black shoulder/collar yoke
  c.rect(cx - 7, ty, 14, 5, P.blackMid);
  c.rect(cx - 7, ty, 5, 2, P.blackHi);
  // Orange Shippuden jacket body + center zipper
  c.rect(cx - 7, ty + 5, 14, 8, P.orangeMid);
  c.rect(cx - 7, ty + 5, 4, 7, P.orangeHi);
  c.rect(cx + 3, ty + 5, 4, 7, P.orangeSh);
  c.rect(cx, ty + 2, 1, 11, P.plateHi);
  // Orange pants waist
  c.rect(cx - 7, ty + 13, 14, 3, P.orangeMid);
}

function drawNarutoLeg(c, hipX, hipY, footX, footY, hasBandage = false) {
  const midX = Math.round((hipX + footX) / 2);
  const midY = Math.round(hipY + (footY - hipY) * 0.45);
  c.line(hipX, hipY, midX, midY, hasBandage ? P.orangeSh : P.orangeMid, 5);
  if (hasBandage) {
    c.rect(midX - 2, midY - 1, 5, 2, P.bandage);
  }
  c.line(midX, midY + 1, footX, footY - 2, P.orangeMid, 4);
  c.rect(footX - 3, footY - 1, 7, 2, P.blackMid);
  c.rect(footX - 3, footY + 1, 7, 1, P.blackSh);
}

function drawNarutoArm(c, x0, y0, x1, y1, isRight = false) {
  c.ellipse(x0, y0, 2.5, 2.3, isRight ? P.blackSh : P.blackMid);
  c.line(x0, y0 + 1, x1, y1, isRight ? P.orangeSh : P.orangeMid, 3);
  c.ellipse(x1, y1, 2.3, 2.2, isRight ? P.skinSh : P.skinMid);
}

function renderIdle(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const bob = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + bob;
  drawGroundShadow(c, cx);
  drawNarutoLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawNarutoLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawNarutoTorso(c, cx, ty);
  drawNarutoArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
  drawNarutoArm(c, cx + 8, ty + 2, cx + 10, ty + 9, true);
  drawNarutoHead(c, cx, 19 + BASE_Y + bob, 'grin');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderClimb(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;

  if (frame === 0) {
    // F0: low ninja crouch, hands clasped in chakra seal
    const ty = 33 + BASE_Y;
    drawGroundShadow(c, cx, FOOT_Y + 1, 10);
    drawNarutoLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y, false);
    drawNarutoLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawNarutoTorso(c, cx, ty);
    drawNarutoArm(c, cx - 8, ty + 2, cx - 2, ty + 7, false);
    drawNarutoArm(c, cx + 8, ty + 2, cx + 2, ty + 7, true);
    drawNarutoHead(c, cx, 22 + BASE_Y, 'determined');
  } else if (frame === 1) {
    // F1: burst of chakra smoke under feet
    const ty = 32 + BASE_Y;
    drawSmokePuffs(c, cx, FOOT_Y, P.chakraHi, P.chakraMid);
    drawNarutoLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y, false);
    drawNarutoLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawNarutoTorso(c, cx, ty);
    drawNarutoArm(c, cx - 8, ty + 2, cx - 11, ty + 7, false);
    drawNarutoArm(c, cx + 8, ty + 2, cx + 11, ty + 7, true);
    drawNarutoHead(c, cx, 21 + BASE_Y, 'determined');
  } else if (frame === 2) {
    // F2: agile shinobi leap, right knee up, arms swept back
    const ty = 27 + BASE_Y;
    drawSmokePuffs(c, cx, FOOT_Y - 2, P.chakraHi, P.chakraMid);
    drawNarutoLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y - 3, false);
    drawNarutoLeg(c, cx + 4, ty + 14, cx + 7, FOOT_Y - 8, true);
    drawNarutoTorso(c, cx, ty);
    drawNarutoArm(c, cx - 8, ty + 2, cx - 13, ty + 8, false);
    drawNarutoArm(c, cx + 8, ty + 2, cx + 13, ty + 8, true);
    drawNarutoHead(c, cx, 16 + BASE_Y, 'grin');
  } else if (frame === 3) {
    // F3: mid-air vault with chakra trail at heels
    const ty = 25 + BASE_Y;
    drawSmokePuffs(c, cx - 2, FOOT_Y - 5, P.chakraHi, P.chakraMid);
    drawNarutoLeg(c, cx - 4, ty + 14, cx - 7, FOOT_Y - 6, false);
    drawNarutoLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y - 6, true);
    drawNarutoTorso(c, cx, ty);
    drawNarutoArm(c, cx - 8, ty + 2, cx - 11, ty - 4, false);
    drawNarutoArm(c, cx + 8, ty + 2, cx + 12, ty + 5, true);
    drawNarutoHead(c, cx, 14 + BASE_Y, 'grin');
  } else if (frame === 4) {
    // F4: reaching upward with trailing smoke below
    const ty = 26 + BASE_Y;
    drawSmokePuffs(c, cx, FOOT_Y - 4, P.chakraHi, P.chakraMid);
    drawNarutoLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y - 5, false);
    drawNarutoLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y - 3, true);
    drawNarutoTorso(c, cx, ty);
    drawNarutoArm(c, cx - 8, ty + 2, cx - 9, ty - 7, false);
    drawNarutoArm(c, cx + 8, ty + 2, cx + 11, ty + 6, true);
    drawNarutoHead(c, cx, 15 + BASE_Y, 'determined');
  } else {
    // F5: legs opening for nimble touchdown at y = 91
    const ty = 29 + BASE_Y;
    drawNarutoLeg(c, cx - 4, ty + 15, cx - 6, FOOT_Y - 1, false);
    drawNarutoLeg(c, cx + 4, ty + 15, cx + 6, FOOT_Y - 1, true);
    drawNarutoTorso(c, cx, ty);
    drawNarutoArm(c, cx - 8, ty + 2, cx - 12, ty + 6, false);
    drawNarutoArm(c, cx + 8, ty + 2, cx + 12, ty + 6, true);
    drawNarutoHead(c, cx, 18 + BASE_Y, 'grin');
  }

  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderLand(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const squash = frame === 0 ? 3 : frame === 1 ? -1 : 0;
  const ty = 30 + BASE_Y + squash;
  drawGroundShadow(c, cx, FOOT_Y + 1, frame === 0 ? 12 : 9);
  drawNarutoLeg(c, cx - 4, ty + 14, cx - (5 + Math.max(0, squash)), FOOT_Y, false);
  drawNarutoLeg(c, cx + 4, ty + 14, cx + (5 + Math.max(0, squash)), FOOT_Y, true);
  drawNarutoTorso(c, cx, ty);
  drawNarutoArm(c, cx - 8, ty + 2, cx - 12, frame === 0 ? ty + 11 : ty + 8, false);
  drawNarutoArm(c, cx + 8, ty + 2, cx + 11, frame === 2 ? ty - 5 : ty + 8, true);
  drawNarutoHead(c, cx, 19 + BASE_Y + squash, 'grin');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderVictory(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const hop = frame === 1 ? -2 : frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + hop;
  drawGroundShadow(c, cx);
  drawNarutoLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y + hop, false);
  drawNarutoLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y + hop, true);
  drawNarutoTorso(c, cx, ty);
  // Thumbs up / raised fist celebration
  drawNarutoArm(c, cx - 8, ty + 2, cx - 11, ty - 7, false);
  drawNarutoArm(c, cx + 8, ty + 2, cx + 10, frame === 3 ? ty + 4 : ty + 8, true);
  drawNarutoHead(c, cx, 19 + BASE_Y + hop, 'grin');
  if (frame === 1 || frame === 2) {
    drawPixelStar(c, cx - 15, ty - 14, P.chakraHi);
    drawPixelStar(c, cx + 15, ty - 12, P.orangeHi);
  }
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderPortrait() {
  const c = new PixelCanvas(64, 64);
  const cx = 32;
  c.rect(cx - 5, 42, 10, 8, P.skinSh);
  c.rect(cx - 15, 48, 30, 16, P.blackMid);
  c.rect(cx - 10, 54, 20, 10, P.orangeMid);
  c.rect(cx - 1, 48, 2, 16, P.plateHi);
  c.ellipse(cx, 27, 16, 13, P.hairSh);
  const spikes = [[-16, 13, 5, 10], [-11, 9, 5, 11], [-5, 7, 5, 12], [1, 7, 5, 12], [7, 9, 5, 11], [12, 13, 4, 10]];
  for (const [sx, sy, sw, sh] of spikes) {
    c.rect(cx + sx, sy, sw, sh, P.hairMid);
  }
  c.rect(cx - 9, 11, 5, 2, P.hairHi);
  c.ellipse(cx, 31, 13, 12, P.skinMid);
  c.ellipse(cx - 5, 29, 6, 5, P.skinHi);
  // Headband
  c.rect(cx - 13, 21, 26, 5, P.bandCloth);
  c.rect(cx - 6, 21, 12, 5, P.plateMid);
  c.rect(cx - 5, 21, 8, 2, P.plateHi);
  // Eyes & whiskers
  c.rect(cx - 9, 30, 4, 5, P.ink);
  c.setPixel(cx - 9, 30, P.white);
  c.setPixel(cx - 6, 33, P.blueEye);
  c.rect(cx + 5, 30, 4, 5, P.ink);
  c.setPixel(cx + 5, 30, P.white);
  c.setPixel(cx + 8, 33, P.blueEye);
  for (let w = 0; w < 3; w += 1) {
    c.rect(cx - 11, 33 + w * 2, 3, 1, P.whisker);
    c.rect(cx + 8, 33 + w * 2, 3, 1, P.whisker);
  }
  c.rect(cx - 5, 38, 10, 4, P.ink);
  c.rect(cx - 4, 39, 8, 2, P.white);
  c.applyPixelOutline(P.ink, 63);
  return c;
}

const metadata = {
  avatarId: 'naruto_uzumaki',
  displayName: 'Naruto Uzumaki',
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
  editableSource: 'source/buildNarutoSprites.mjs',
  animations: {
    idle: { row: 0, startCol: 0, frameCount: 4, fps: 4, loop: true, durationMs: 1000 },
    climb: { row: 1, startCol: 0, frameCount: 6, fps: 12, loop: false, durationMs: 520 },
    land: { row: 2, startCol: 0, frameCount: 3, fps: 12, loop: false, durationMs: 220 },
    victory: { row: 3, startCol: 0, frameCount: 4, fps: 6, loop: true, durationMs: 667 },
  },
  ascentProfile: {
    style: 'chakra-step',
    label: 'Impulso de chakra',
    anticipationMs: 180,
    travelMs: 520,
    landingMs: 220,
    easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
    vfx: {
      kind: 'chakra-smoke',
      primaryColor: '#FFF4B8',
      secondaryColor: '#F97316',
      layer: 'behind',
      origin: 'feet',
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
console.log('Generated Naruto Uzumaki assets:', sheetPath, portraitPath, metadataPath);
