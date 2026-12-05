#!/usr/bin/env node
/**
 * Editable Pixel-Art Source for ANIME TOWER — Roronoa Zoro (Chibi JRPG 16-bit)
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
  inkSoft: SHARED_COLORS.inkSoft,
  white: SHARED_COLORS.white,
  skinHi: [255, 224, 196, 255],
  skinMid: [242, 198, 158, 255],
  skinSh: [196, 143, 105, 255],
  scar: [134, 62, 58, 255],
  hairHi: [106, 208, 130, 255],
  hairMid: [68, 168, 95, 255],
  hairSh: [40, 107, 59, 255],
  coatHi: [52, 133, 92, 255],
  coatMid: [30, 86, 59, 255],
  coatSh: [18, 54, 38, 255],
  haramaki: [42, 110, 73, 255],
  sashHi: [224, 78, 86, 255],
  sashMid: [184, 50, 58, 255],
  pantsMid: [32, 38, 54, 255],
  pantsSh: [20, 24, 36, 255],
  bootMid: [48, 36, 32, 255],
  bootDk: [26, 18, 18, 255],
  steelHi: [230, 244, 249, 255],
  steelMid: [164, 194, 212, 255],
  slashTeal: [119, 229, 200, 215],
  slashWhite: [230, 244, 249, 235],
  hiltWado: [244, 244, 240, 255],
  hiltKitetsu: [196, 62, 66, 255],
  hiltEnma: [142, 94, 178, 255],
  gold: [234, 179, 8, 255],
  scabbard: [26, 28, 40, 255],
  dust: [210, 224, 232, 185],
};

function drawZoroHead(c, cx, cy, expr = 'calm') {
  // Back spiky moss-green hair
  c.ellipse(cx, cy, 11.5, 9.5, P.hairSh);
  c.ellipse(cx, cy - 1, 10.5, 8.5, P.hairMid);

  // Ears
  c.ellipse(cx - 10.5, cy + 2, 2, 2.5, P.skinMid);
  c.ellipse(cx + 10.5, cy + 2, 2, 2.5, P.skinSh);

  // Face
  c.ellipse(cx, cy + 2, 9.8, 8.8, P.skinMid);
  c.ellipse(cx - 3.5, cy + 1, 4.5, 4, P.skinHi);
  c.ellipse(cx + 6, cy + 4, 3, 4, P.skinSh);

  // Short spiky moss-green hair tufts
  const tufts = [
    [-10, -8, 4, 6],
    [-6, -10, 4, 8],
    [-2, -11, 4, 8],
    [2, -10, 4, 7],
    [6, -9, 4, 6],
    [9, -6, 3, 5],
    [-12, -5, 3, 5],
  ];
  for (const [tx, ty, tw, th] of tufts) {
    c.rect(cx + tx, cy + ty, tw, th, P.hairMid);
  }
  c.rect(cx - 7, cy - 8, 4, 2, P.hairHi);
  c.rect(cx - 2, cy - 9, 3, 2, P.hairHi);
  c.rect(cx + 3, cy - 7, 2, 1, P.hairHi);

  // Right eye (viewer's left): sharp determined JRPG eye
  c.rect(cx - 7, cy + 1, 3, 3, P.ink);
  c.setPixel(cx - 7, cy + 1, P.white);
  c.rect(cx - 8, cy, 4, 1, P.ink);

  // Left eye (viewer's right): closed with iconic vertical scar
  c.rect(cx + 4, cy + 2, 4, 1, P.ink);
  c.rect(cx + 5, cy - 2, 1, 8, P.scar);

  // Nose & composed/determined mouth
  c.setPixel(cx, cy + 4, P.skinSh);
  if (expr === 'fierce') {
    c.rect(cx - 3, cy + 6, 6, 2, P.ink);
    c.rect(cx - 2, cy + 6, 4, 1, P.white);
  } else if (expr === 'smirk') {
    c.rect(cx - 3, cy + 7, 5, 1, P.ink);
    c.setPixel(cx + 2, cy + 6, P.ink);
  } else {
    c.rect(cx - 2, cy + 7, 5, 1, P.ink);
  }
}

function drawScabbards(c, cx, ty, tilt = 0) {
  // Three scabbards angled cleanly at Zoro's left hip (viewer's left)
  const hilts = [P.hiltWado, P.hiltKitetsu, P.hiltEnma];
  for (let i = 0; i < 3; i += 1) {
    const oy = i * 3;
    c.line(cx - 12, ty + 6 + oy + tilt, cx + 6, ty + 14 + oy, P.scabbard, 2);
    c.rect(cx - 13, ty + 5 + oy + tilt, 2, 2, P.gold);
    c.rect(cx - 15, ty + 4 + oy + tilt, 2, 2, hilts[i]);
  }
}

function drawZoroTorso(c, cx, ty, coatFlare = 0) {
  c.rect(cx - 2, ty - 2, 4, 3, P.skinSh);
  // Open chest with diagonal scar
  c.rect(cx - 3, ty, 6, 8, P.skinMid);
  c.rect(cx - 2, ty + 1, 2, 5, P.skinHi);
  c.line(cx - 2, ty + 1, cx + 2, ty + 6, P.scar, 1);

  // Dark forest-green open coat
  c.rect(cx - 8 - coatFlare, ty, 6 + coatFlare, 11, P.coatMid);
  c.rect(cx - 8 - coatFlare, ty, 2, 10, P.coatHi);
  c.rect(cx + 2, ty, 6 + coatFlare, 11, P.coatMid);
  c.rect(cx + 6 + coatFlare, ty, 2, 10, P.coatSh);

  // Crimson sash + green haramaki waist
  c.rect(cx - 7, ty + 8, 14, 2, P.sashMid);
  c.rect(cx - 6, ty + 8, 5, 1, P.sashHi);
  c.rect(cx - 7, ty + 10, 14, 3, P.haramaki);
  c.rect(cx - 7, ty + 13, 14, 3, P.pantsMid);
}

function drawZoroLeg(c, hipX, hipY, footX, footY, isRight = false) {
  const midX = Math.round((hipX + footX) / 2);
  const midY = Math.round(hipY + (footY - hipY) * 0.45);
  c.line(hipX, hipY, midX, midY, isRight ? P.pantsSh : P.pantsMid, 5);
  c.line(midX, midY, footX, footY - 2, isRight ? P.bootDk : P.bootMid, 4);
  c.rect(footX - 3, footY - 1, 7, 2, P.bootMid);
  c.rect(footX - 3, footY + 1, 7, 1, P.bootDk);
}

function drawZoroArm(c, x0, y0, x1, y1, isRight = false) {
  c.ellipse(x0, y0, 2.5, 2.3, isRight ? P.coatSh : P.coatMid);
  c.line(x0, y0 + 1, x1, y1, isRight ? P.coatSh : P.coatMid, 3);
  c.ellipse(x1, y1, 2.3, 2.2, isRight ? P.skinSh : P.skinMid);
}

function drawBladeSlashArc(c, x0, y0, cx, cy, x1, y1) {
  c.quadCurve(x0, y0, cx, cy, x1, y1, P.slashTeal, 3);
  c.quadCurve(x0, y0 - 1, cx, cy - 1, x1, y1 - 1, P.slashWhite, 1.5);
}

function renderIdle(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const bob = frame === 1 || frame === 2 ? -1 : 0;
  const ty = 30 + BASE_Y + bob;
  drawGroundShadow(c, cx);
  drawScabbards(c, cx, ty, frame === 2 ? -1 : 0);
  drawZoroLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawZoroLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawZoroTorso(c, cx, ty);
  drawZoroArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
  drawZoroArm(c, cx + 8, ty + 2, cx + 9, ty + 10, true);
  drawZoroHead(c, cx, 19 + BASE_Y + bob, 'calm');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderClimb(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;

  if (frame === 0) {
    // F0: low crouch gripping Wado Ichimonji hilt
    const ty = 33 + BASE_Y;
    drawGroundShadow(c, cx, FOOT_Y + 1, 10);
    drawScabbards(c, cx, ty, 0);
    drawZoroLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y, false);
    drawZoroLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawZoroTorso(c, cx, ty, 1);
    drawZoroArm(c, cx - 8, ty + 2, cx - 12, ty + 7, false);
    drawZoroArm(c, cx + 8, ty + 2, cx + 5, ty + 8, true);
    drawZoroHead(c, cx, 22 + BASE_Y, 'fierce');
  } else if (frame === 1) {
    // F1: diagonal draw backward with gleaming blade
    const ty = 32 + BASE_Y;
    drawGroundShadow(c, cx, FOOT_Y + 1, 9);
    c.line(cx + 8, ty + 4, cx + 22, ty - 10, P.steelMid, 2);
    c.line(cx + 8, ty + 3, cx + 22, ty - 11, P.steelHi, 1);
    drawScabbards(c, cx, ty, -1);
    drawZoroLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y, false);
    drawZoroLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y, true);
    drawZoroTorso(c, cx, ty, 1);
    drawZoroArm(c, cx - 8, ty + 2, cx - 10, ty + 9, false);
    drawZoroArm(c, cx + 8, ty + 2, cx + 11, ty + 3, true);
    drawZoroHead(c, cx, 21 + BASE_Y, 'fierce');
  } else if (frame === 2) {
    // F2: upward diagonal slash ascent (blade-slash arc behind/around)
    const ty = 28 + BASE_Y;
    drawBladeSlashArc(c, cx - 18, ty + 8, cx - 6, ty - 22, cx + 18, ty - 18);
    drawScabbards(c, cx, ty, -1);
    drawZoroLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y - 3, false);
    drawZoroLeg(c, cx + 4, ty + 14, cx + 6, FOOT_Y - 5, true);
    drawZoroTorso(c, cx, ty, 1);
    drawZoroArm(c, cx - 8, ty + 2, cx - 13, ty - 4, false);
    drawZoroArm(c, cx + 8, ty + 2, cx + 12, ty - 8, true);
    c.line(cx + 12, ty - 8, cx + 20, ty - 22, P.steelHi, 2);
    drawZoroHead(c, cx, 17 + BASE_Y, 'fierce');
  } else if (frame === 3) {
    // F3: dual crossed blades in X-guard mid-climb
    const ty = 26 + BASE_Y;
    drawBladeSlashArc(c, cx - 20, ty - 4, cx, ty - 24, cx + 20, ty - 4);
    drawScabbards(c, cx, ty, 0);
    drawZoroLeg(c, cx - 4, ty + 14, cx - 6, FOOT_Y - 5, false);
    drawZoroLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y - 5, true);
    drawZoroTorso(c, cx, ty, 1);
    c.line(cx - 11, ty + 4, cx + 12, ty - 14, P.steelHi, 2);
    c.line(cx + 11, ty + 4, cx - 12, ty - 14, P.steelMid, 2);
    drawZoroArm(c, cx - 8, ty + 2, cx - 11, ty + 4, false);
    drawZoroArm(c, cx + 8, ty + 2, cx + 11, ty + 4, true);
    drawZoroHead(c, cx, 15 + BASE_Y, 'fierce');
  } else if (frame === 4) {
    // F4: high vertical slash trail in upper headroom
    const ty = 27 + BASE_Y;
    drawBladeSlashArc(c, cx + 2, ty + 4, cx + 16, ty - 24, cx - 8, ty - 26);
    drawScabbards(c, cx, ty, 0);
    drawZoroLeg(c, cx - 4, ty + 14, cx - 5, FOOT_Y - 4, false);
    drawZoroLeg(c, cx + 4, ty + 14, cx + 5, FOOT_Y - 3, true);
    drawZoroTorso(c, cx, ty, 1);
    drawZoroArm(c, cx - 8, ty + 2, cx - 10, ty + 7, false);
    drawZoroArm(c, cx + 8, ty + 2, cx + 10, ty - 7, true);
    c.line(cx + 10, ty - 7, cx + 4, ty - 25, P.steelHi, 2);
    drawZoroHead(c, cx, 16 + BASE_Y, 'fierce');
  } else {
    // F5: clean sheathe descent toward anchor y = 91
    const ty = 29 + BASE_Y;
    drawScabbards(c, cx, ty, 0);
    drawZoroLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y - 1, false);
    drawZoroLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y - 1, true);
    drawZoroTorso(c, cx, ty);
    drawZoroArm(c, cx - 8, ty + 2, cx - 11, ty + 7, false);
    drawZoroArm(c, cx + 8, ty + 2, cx + 9, ty + 9, true);
    drawZoroHead(c, cx, 18 + BASE_Y, 'calm');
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
  if (frame === 0) {
    c.ellipse(cx - 12, FOOT_Y, 4, 2, P.dust);
    c.ellipse(cx + 12, FOOT_Y, 4, 2, P.dust);
  }
  drawScabbards(c, cx, ty, frame === 0 ? 1 : 0);
  drawZoroLeg(c, cx - 4, ty + 14, cx - (5 + squash), FOOT_Y, false);
  drawZoroLeg(c, cx + 4, ty + 14, cx + (5 + squash), FOOT_Y, true);
  drawZoroTorso(c, cx, ty, frame === 0 ? 1 : 0);
  drawZoroArm(c, cx - 8, ty + 2, cx - 12, ty + 8, false);
  drawZoroArm(c, cx + 8, ty + 2, cx + 11, ty + 8, true);
  drawZoroHead(c, cx, 19 + BASE_Y + squash, 'calm');
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderVictory(frame) {
  const c = new PixelCanvas(FRAME_W, FRAME_H);
  const cx = 32;
  const lift = frame === 1 ? -1 : 0;
  const ty = 30 + BASE_Y + lift;
  drawGroundShadow(c, cx);
  drawScabbards(c, cx, ty, frame === 2 ? -1 : 0);
  drawZoroLeg(c, cx - 4, ty + 15, cx - 5, FOOT_Y, false);
  drawZoroLeg(c, cx + 4, ty + 15, cx + 5, FOOT_Y, true);
  drawZoroTorso(c, cx, ty, frame === 2 ? 1 : 0);
  // Proud crossed-arms stance
  drawZoroArm(c, cx - 8, ty + 2, cx + 2, ty + 5, false);
  drawZoroArm(c, cx + 8, ty + 2, cx - 2, ty + 5, true);
  drawZoroHead(c, cx, 19 + BASE_Y + lift, 'smirk');
  if (frame === 1 || frame === 2) {
    drawPixelStar(c, cx - 15, ty - 14, P.slashTeal);
    drawPixelStar(c, cx + 16, ty - 10, P.steelHi);
  }
  c.applyPixelOutline(P.ink, 91);
  return c;
}

function renderPortrait() {
  const c = new PixelCanvas(64, 64);
  const cx = 32;
  // Neck + Coat shoulders
  c.rect(cx - 5, 42, 10, 8, P.skinSh);
  c.rect(cx - 15, 48, 30, 16, P.coatMid);
  c.rect(cx - 15, 48, 6, 16, P.coatHi);
  c.rect(cx + 9, 48, 6, 16, P.coatSh);
  c.rect(cx - 6, 48, 12, 16, P.skinMid);
  c.line(cx - 4, 51, cx + 4, 60, P.scar, 1);
  // Hilt peek bottom-left
  c.rect(cx - 18, 52, 4, 4, P.hiltWado);
  c.rect(cx - 15, 55, 3, 3, P.gold);
  // Head (larger bust scale)
  c.ellipse(cx, 28, 15, 13, P.hairSh);
  c.ellipse(cx, 27, 14, 12, P.hairMid);
  c.ellipse(cx, 31, 13, 12, P.skinMid);
  c.ellipse(cx - 5, 29, 6, 5, P.skinHi);
  c.ellipse(cx + 8, 34, 4, 5, P.skinSh);
  // Spiky green hair crown
  const spikes = [[-13, 14, 5, 9], [-8, 11, 5, 11], [-3, 10, 6, 11], [3, 11, 5, 10], [8, 13, 5, 9]];
  for (const [sx, sy, sw, sh] of spikes) {
    c.rect(cx + sx, sy, sw, sh, P.hairMid);
  }
  c.rect(cx - 9, 14, 5, 2, P.hairHi);
  c.rect(cx - 2, 13, 4, 2, P.hairHi);
  // Right eye
  c.rect(cx - 9, 30, 4, 5, P.ink);
  c.rect(cx - 8, 31, 2, 2, P.white);
  c.rect(cx - 10, 29, 5, 1, P.ink);
  // Left scarred closed eye
  c.rect(cx + 5, 32, 5, 1, P.ink);
  c.rect(cx + 7, 25, 1, 13, P.scar);
  // Smirk
  c.rect(cx - 4, 39, 7, 1, P.ink);
  c.setPixel(cx + 3, 38, P.ink);
  c.applyPixelOutline(P.ink, 63);
  return c;
}

const metadata = {
  avatarId: 'zoro_santoryu',
  displayName: 'Roronoa Zoro',
  franchise: 'One Piece',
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
  editableSource: 'source/buildZoroSprites.mjs',
  animations: {
    idle: { row: 0, startCol: 0, frameCount: 4, fps: 4, loop: true, durationMs: 1000 },
    climb: { row: 1, startCol: 0, frameCount: 6, fps: 12, loop: false, durationMs: 500 },
    land: { row: 2, startCol: 0, frameCount: 3, fps: 12, loop: false, durationMs: 220 },
    victory: { row: 3, startCol: 0, frameCount: 4, fps: 6, loop: true, durationMs: 667 },
  },
  ascentProfile: {
    style: 'blade-dash',
    label: 'Corte ascendente Santoryu',
    anticipationMs: 200,
    travelMs: 500,
    landingMs: 220,
    easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
    vfx: {
      kind: 'blade-slash',
      primaryColor: '#E6F4F9',
      secondaryColor: '#34D399',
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
console.log('Generated Roronoa Zoro assets:', sheetPath, portraitPath, metadataPath);
