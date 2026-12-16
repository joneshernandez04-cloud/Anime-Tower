#!/usr/bin/env node
/**
 * V3.1 Chibi JRPG Pixel-Art Portrait Generator.
 * Authors crisp 32x32 pixel-art busts using the EXACT V3.1 palettes from
 * each character's spritesheet.png, then upscales 2x nearest-neighbor to
 * 64x64 RGBA so every pixel sits on a strict uniform 2x2 grid (zero mixels,
 * zero anti-aliasing, transparent outer chamfered corners).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PixelCanvas, encodePng } from './pixelSpriteBuilder.mjs';

const AVATARS_ROOT = path.resolve('src/assets/avatars');
const INK = [8, 11, 22, 255]; // #080B16
const WHITE = [253, 252, 251, 255]; // #fdfcfb

function hex(h, a = 255) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}

function pxl(fg, x, y, col) {
  if (x >= 1 && x <= 30 && y >= 1 && y <= 30) {
    fg.setPixel(x, y, col);
  }
}

function fillRect(fg, x, y, w, h, col) {
  for (let dy = 0; dy < h; dy += 1) {
    for (let dx = 0; dx < w; dx += 1) {
      pxl(fg, x + dx, y + dy, col);
    }
  }
}

function hline(fg, x0, x1, y, col) {
  const a = Math.min(x0, x1);
  const b = Math.max(x0, x1);
  for (let x = a; x <= b; x += 1) pxl(fg, x, y, col);
}

function vline(fg, x, y0, y1, col) {
  const a = Math.min(y0, y1);
  const b = Math.max(y0, y1);
  for (let y = a; y <= b; y += 1) pxl(fg, x, y, col);
}

function drawUnifiedBackdrop32(bg, glowHex, borderHex) {
  const bgTop = hex('#12182D');
  const bgBot = hex('#1B2442');
  const glow = hex(glowHex);
  const border = hex(borderHex);
  const borderDark = hex('#080B16');

  // 30x30 chamfered card inside 32x32 (1px transparent outer margin + corners)
  for (let y = 1; y <= 30; y += 1) {
    for (let x = 1; x <= 30; x += 1) {
      const dx = Math.min(x - 1, 30 - x);
      const dy = Math.min(y - 1, 30 - y);
      if (dx + dy < 2) continue;

      const isOuter = x === 1 || x === 30 || y === 1 || y === 30 || dx + dy === 2;
      const isRim =
        !isOuter && (x === 2 || x === 29 || y === 2 || y === 29 || dx + dy === 3);

      if (isOuter) {
        bg.setPixel(x, y, borderDark);
      } else if (isRim) {
        bg.setPixel(x, y, border);
      } else {
        const t = (y - 3) / 26;
        let r = Math.round(bgTop[0] + (bgBot[0] - bgTop[0]) * t);
        let g = Math.round(bgTop[1] + (bgBot[1] - bgTop[1]) * t);
        let b = Math.round(bgTop[2] + (bgBot[2] - bgTop[2]) * t);

        // Subtle radial aura behind bust (binary alpha=255, blended into bg)
        const dist = Math.hypot(x - 15.5, y - 16.5);
        if (dist < 10.5) {
          const strength = dist < 6.5 ? 0.34 : 0.18;
          r = Math.round(r * (1 - strength) + glow[0] * strength);
          g = Math.round(g * (1 - strength) + glow[1] * strength);
          b = Math.round(b * (1 - strength) + glow[2] * strength);
        }
        bg.setPixel(x, y, [r, g, b, 255]);
      }
    }
  }
}

function compositeAndUpscale2x(bg, fg) {
  const isOp = (x, y) =>
    x >= 0 && y >= 0 && x < 32 && y < 32 && fg.getPixel(x, y)[3] >= 240;

  // Crisp 1px ink outline strictly inside the inner card (3..28)
  for (let y = 3; y <= 28; y += 1) {
    for (let x = 3; x <= 28; x += 1) {
      if (isOp(x, y)) continue;
      if (isOp(x - 1, y) || isOp(x + 1, y) || isOp(x, y - 1) || isOp(x, y + 1)) {
        bg.setPixel(x, y, INK);
      }
    }
  }

  for (let y = 3; y <= 28; y += 1) {
    for (let x = 3; x <= 28; x += 1) {
      const c = fg.getPixel(x, y);
      if (c[3] >= 240) {
        bg.setPixel(x, y, [c[0], c[1], c[2], 255]);
      }
    }
  }

  // Nearest-neighbor 2x upscale 32x32 -> 64x64
  const out = new PixelCanvas(64, 64);
  for (let y = 0; y < 32; y += 1) {
    for (let x = 0; x < 32; x += 1) {
      const c = bg.getPixel(x, y);
      if (c[3] === 0) continue;
      out.setPixel(x * 2, y * 2, c);
      out.setPixel(x * 2 + 1, y * 2, c);
      out.setPixel(x * 2, y * 2 + 1, c);
      out.setPixel(x * 2 + 1, y * 2 + 1, c);
    }
  }
  return out;
}

/**
 * Shared 32x32 chibi head/neck base with ears & 3-tone hue-shifted skin ramp.
 * Face occupies x=10..21, y=12..22 (12x11px) leaving generous room for hair/hat & collar.
 */
function drawBaseFace(fg, {
  skinHi,
  skinBase,
  skinShad,
  cy = 17,
  earLeft = true,
  earRight = true,
}) {
  // Neck
  fillRect(fg, 14, cy + 5, 4, 3, hex(skinShad));
  fillRect(fg, 14, cy + 5, 3, 2, hex(skinBase));

  // Ears
  if (earLeft) {
    fillRect(fg, 9, cy - 1, 1, 3, hex(skinBase));
    pxl(fg, 9, cy + 1, hex(skinShad));
  }
  if (earRight) {
    fillRect(fg, 22, cy - 1, 1, 3, hex(skinBase));
    pxl(fg, 22, cy + 1, hex(skinShad));
  }

  // Head silhouette (12px wide x 10px tall, tapered jaw)
  hline(fg, 11, 20, cy - 5, hex(skinBase));
  fillRect(fg, 10, cy - 4, 12, 6, hex(skinBase));
  hline(fg, 11, 20, cy + 2, hex(skinBase));
  hline(fg, 12, 19, cy + 3, hex(skinBase));
  hline(fg, 13, 18, cy + 4, hex(skinShad));

  // Right-side & jaw shading
  vline(fg, 21, cy - 3, cy + 1, hex(skinShad));
  pxl(fg, 20, cy + 2, hex(skinShad));
  pxl(fg, 19, cy + 3, hex(skinShad));

  // Warm forehead/cheek highlight
  fillRect(fg, 11, cy - 3, 4, 2, hex(skinHi));
}

/* ----------------------------- 1. LUFFY ----------------------------- */
// Palette from luffy_strawhat/spritesheet.png:
// hat: #fde68a / #fcca6b / #ca7817, ribbon: #e2393a / #991b1b
// skin: #fdc193 / #fbbc89 / #db7c56, vest: #e2393a / #d8272d / #640321
// hair: #11162a / #090302
function buildLuffyPortrait() {
  const bg = new PixelCanvas(32, 32);
  drawUnifiedBackdrop32(bg, '#E2393A', '#F2C44E');
  const fg = new PixelCanvas(32, 32);

  // Open Red Vest + Chest + X-scar
  fillRect(fg, 7, 25, 18, 4, hex('#d8272d'));
  hline(fg, 8, 23, 24, hex('#d8272d'));
  fillRect(fg, 8, 25, 4, 3, hex('#e2393a'));
  fillRect(fg, 21, 25, 4, 4, hex('#640321'));
  // Bare chest
  fillRect(fg, 13, 23, 6, 6, hex('#fbbc89'));
  fillRect(fg, 13, 24, 4, 4, hex('#fdc193'));
  // Gold vest buttons
  pxl(fg, 12, 25, hex('#fdc656'));
  pxl(fg, 12, 27, hex('#fdc656'));
  // X-scar on chest
  pxl(fg, 15, 25, hex('#a54a39'));
  pxl(fg, 17, 25, hex('#a54a39'));
  pxl(fg, 16, 26, hex('#a54a39'));
  pxl(fg, 15, 27, hex('#a54a39'));
  pxl(fg, 17, 27, hex('#a54a39'));

  // Back messy black hair
  const hairDark = hex('#090302');
  const hairMid = hex('#181f38');
  fillRect(fg, 9, 13, 14, 7, hairDark);
  pxl(fg, 8, 16, hairDark);
  pxl(fg, 23, 16, hairDark);

  // Face
  drawBaseFace(fg, {
    skinHi: '#fdc193',
    skinBase: '#fbbc89',
    skinShad: '#db7c56',
    cy: 17,
  });

  // Shadow under straw hat brim across upper forehead
  hline(fg, 10, 21, 13, hex('#db7c56'));

  // Expressive Luffy eyes (3x3 sclera + dark pupil + catchlight + determined brows)
  fillRect(fg, 11, 16, 3, 2, WHITE);
  fillRect(fg, 12, 16, 2, 2, INK);
  pxl(fg, 12, 16, WHITE);
  hline(fg, 11, 13, 15, INK);

  fillRect(fg, 18, 16, 3, 2, WHITE);
  fillRect(fg, 18, 16, 2, 2, INK);
  pxl(fg, 19, 16, WHITE);
  hline(fg, 18, 20, 15, INK);

  // Under-eye scar (Luffy's left cheek = viewer's right)
  hline(fg, 18, 20, 18, hex('#833537'));
  pxl(fg, 19, 19, hex('#833537'));

  // Big confident toothy Luffy grin
  fillRect(fg, 13, 20, 6, 2, WHITE);
  pxl(fg, 12, 20, hex('#a54a39'));
  pxl(fg, 19, 20, hex('#a54a39'));
  hline(fg, 13, 18, 21, hex('#a54a39'));

  // Messy black bangs peeking below hat brim
  pxl(fg, 10, 14, hairDark);
  pxl(fg, 11, 14, hairMid);
  pxl(fg, 13, 14, hairDark);
  pxl(fg, 15, 14, hairMid);
  pxl(fg, 16, 14, hairDark);
  pxl(fg, 18, 14, hairDark);
  pxl(fg, 21, 14, hairDark);

  // Iconic Straw Hat (crown + red ribbon + wide brim)
  hline(fg, 12, 19, 6, hex('#fcca6b'));
  fillRect(fg, 10, 7, 12, 4, hex('#fcca6b'));
  fillRect(fg, 11, 7, 5, 2, hex('#fde68a'));
  vline(fg, 21, 7, 10, hex('#ca7817'));
  // Red ribbon band
  hline(fg, 10, 21, 10, hex('#b91c1c'));
  hline(fg, 11, 17, 10, hex('#e2393a'));
  // Wide straw brim
  hline(fg, 6, 25, 11, hex('#fcca6b'));
  hline(fg, 5, 26, 12, hex('#ca7817'));
  hline(fg, 7, 17, 11, hex('#fde68a'));
  hline(fg, 8, 23, 13, hex('#ca7817'));

  return compositeAndUpscale2x(bg, fg);
}

/* ----------------------------- 2. ZORO ----------------------------- */
// Palette from zoro_santoryu/spritesheet.png:
// hair: #82b276 / #6c9361 / #456a53 / #32523c
// skin: #f0b182 / #d8986e / #c27c5c, coat: #486e55 / #365844 / #243e30
// earrings: #f4d06c
function buildZoroPortrait() {
  const bg = new PixelCanvas(32, 32);
  drawUnifiedBackdrop32(bg, '#34D399', '#34D399');
  const fg = new PixelCanvas(32, 32);

  // Green coat collar & chest
  fillRect(fg, 7, 25, 18, 4, hex('#365844'));
  hline(fg, 8, 23, 24, hex('#365844'));
  fillRect(fg, 8, 25, 4, 3, hex('#486e55'));
  fillRect(fg, 21, 25, 4, 4, hex('#243e30'));
  // Coat lapels
  vline(fg, 12, 23, 28, hex('#243e30'));
  vline(fg, 19, 23, 28, hex('#243e30'));
  // Chest + diagonal scar hint
  fillRect(fg, 13, 23, 6, 6, hex('#d8986e'));
  fillRect(fg, 13, 24, 4, 4, hex('#f0b182'));
  pxl(fg, 14, 26, hex('#a54a39'));
  pxl(fg, 15, 27, hex('#a54a39'));
  pxl(fg, 16, 28, hex('#a54a39'));

  // Face
  drawBaseFace(fg, {
    skinHi: '#f0b182',
    skinBase: '#d8986e',
    skinShad: '#c27c5c',
    cy: 17,
  });

  // 3 Gold earrings on Zoro's LEFT ear (viewer's right: x=22..23)
  pxl(fg, 23, 17, hex('#f4d06c'));
  pxl(fg, 23, 19, hex('#f4d06c'));
  pxl(fg, 22, 20, hex('#e5a93b'));

  // Zoro sharp right eye (viewer's left) + furrowed brow
  fillRect(fg, 11, 16, 3, 2, WHITE);
  fillRect(fg, 12, 16, 2, 2, INK);
  pxl(fg, 12, 16, WHITE);
  hline(fg, 11, 14, 15, INK);

  // Left eye (viewer's right) closed + vertical scar across eye
  hline(fg, 18, 20, 16, INK);
  hline(fg, 18, 20, 15, INK);
  vline(fg, 19, 14, 20, hex('#833537'));

  // Serious smirk
  hline(fg, 14, 17, 20, hex('#833537'));
  pxl(fg, 18, 19, hex('#833537'));

  // Spiky Marimo green hair with solid connected spikes
  const gDark = hex('#32523c');
  const gBase = hex('#6c9361');
  const gHi = hex('#88b878');

  fillRect(fg, 10, 9, 12, 5, gBase);
  hline(fg, 9, 22, 12, gBase);
  hline(fg, 9, 22, 13, gBase);
  vline(fg, 21, 9, 13, hex('#456a53'));
  // Solid connected marimo spikes
  fillRect(fg, 8, 10, 2, 3, gBase);
  pxl(fg, 8, 9, gHi);
  fillRect(fg, 10, 8, 3, 2, gBase);
  pxl(fg, 11, 7, gHi);
  fillRect(fg, 14, 7, 3, 2, gHi);
  pxl(fg, 15, 6, gHi);
  fillRect(fg, 18, 7, 3, 3, gBase);
  pxl(fg, 19, 6, gHi);
  fillRect(fg, 21, 9, 2, 3, gDark);
  pxl(fg, 23, 11, gDark);
  // Textured bangs
  hline(fg, 11, 13, 10, gHi);
  hline(fg, 15, 17, 10, gHi);
  pxl(fg, 10, 13, gBase);
  pxl(fg, 13, 13, gHi);
  pxl(fg, 16, 13, gBase);
  pxl(fg, 20, 13, gDark);

  return compositeAndUpscale2x(bg, fg);
}

/* ----------------------------- 3. NARUTO ----------------------------- */
// Palette from naruto_uzumaki/spritesheet.png:
// hair: #fef08a / #f4db5d / #d97706
// skin: #f9bb96 / #f8b994 / #d27b62
// headband: #485c94 / #35406d / #181f40 + plate #d8dae2 / #989caa
// jacket: #1e1f30 / #363a4e + orange #e05c18 / #fa7d2b
function buildNarutoPortrait() {
  const bg = new PixelCanvas(32, 32);
  drawUnifiedBackdrop32(bg, '#FB923C', '#FDBA74');
  const fg = new PixelCanvas(32, 32);

  // Shippuden Black & Orange High-Collar Jacket
  fillRect(fg, 7, 25, 18, 4, hex('#1e1f30'));
  hline(fg, 8, 23, 24, hex('#1e1f30'));
  fillRect(fg, 8, 25, 4, 3, hex('#363a4e'));
  // Orange chest center
  fillRect(fg, 12, 26, 8, 3, hex('#e05c18'));
  fillRect(fg, 13, 26, 4, 2, hex('#fa7d2b'));
  // High collar + central zipper
  fillRect(fg, 12, 22, 8, 3, hex('#363a4e'));
  vline(fg, 15, 23, 28, hex('#0d1231'));
  pxl(fg, 16, 25, hex('#d8dae2'));

  // Headband ribbon tail behind left side
  vline(fg, 8, 13, 20, hex('#35406d'));
  pxl(fg, 7, 17, hex('#181f40'));
  pxl(fg, 7, 19, hex('#181f40'));

  // Face
  drawBaseFace(fg, {
    skinHi: '#f9bb96',
    skinBase: '#f8b994',
    skinShad: '#d27b62',
    cy: 17,
  });

  // Bright blue eyes + determined brows
  fillRect(fg, 11, 16, 3, 2, WHITE);
  fillRect(fg, 12, 16, 2, 2, hex('#0284c7'));
  pxl(fg, 12, 16, hex('#38bdf8'));
  hline(fg, 11, 13, 15, hex('#b45309'));

  fillRect(fg, 18, 16, 3, 2, WHITE);
  fillRect(fg, 18, 16, 2, 2, hex('#0284c7'));
  pxl(fg, 19, 16, hex('#38bdf8'));
  hline(fg, 18, 20, 15, hex('#b45309'));

  // 3 Whiskers per cheek (crisp horizontal marks)
  hline(fg, 10, 11, 18, hex('#8c4232'));
  hline(fg, 10, 11, 20, hex('#8c4232'));
  hline(fg, 20, 21, 18, hex('#8c4232'));
  hline(fg, 20, 21, 20, hex('#8c4232'));

  // Confident grin
  fillRect(fg, 14, 20, 4, 1, WHITE);
  hline(fg, 14, 17, 21, hex('#a54a39'));

  // Navy Konoha headband + crisp silver plate + spiral hint
  fillRect(fg, 9, 11, 14, 3, hex('#35406d'));
  hline(fg, 10, 21, 11, hex('#485c94'));
  fillRect(fg, 12, 11, 8, 3, hex('#989caa'));
  fillRect(fg, 13, 12, 6, 1, hex('#d8dae2'));
  pxl(fg, 15, 12, hex('#35406d'));
  pxl(fg, 16, 12, hex('#35406d'));

  // Spiky golden blonde hair with solid connected spikes
  const yShad = hex('#d97706');
  const yBase = hex('#f4db5d');
  const yHi = hex('#fef08a');
  fillRect(fg, 9, 8, 14, 3, yBase);
  // Solid connected spikes
  fillRect(fg, 7, 9, 3, 2, yBase);
  pxl(fg, 8, 8, yHi);
  fillRect(fg, 10, 6, 3, 2, yHi);
  pxl(fg, 11, 5, yHi);
  fillRect(fg, 14, 5, 4, 3, yHi);
  pxl(fg, 15, 4, yHi);
  fillRect(fg, 19, 6, 3, 2, yBase);
  pxl(fg, 20, 5, yHi);
  fillRect(fg, 22, 8, 2, 3, yShad);
  pxl(fg, 24, 9, yShad);
  // Warm shading on right crown
  hline(fg, 18, 22, 10, yShad);
  // Side locks framing headband
  fillRect(fg, 10, 13, 2, 2, yBase);
  fillRect(fg, 20, 13, 2, 2, yShad);

  return compositeAndUpscale2x(bg, fg);
}

/* ----------------------------- 4. SASUKE ----------------------------- */
// Palette from sasuke_uchiha/spritesheet.png:
// hair: #4a6388 / #334664 / #111b38 / #02021a
// skin: #facdb0 / #e4ac90 / #965354
// shirt: #dde0ec / #c0c6da / #98a0bc, rope: #7e22ce
function buildSasukePortrait() {
  const bg = new PixelCanvas(32, 32);
  drawUnifiedBackdrop32(bg, '#60A5FA', '#60A5FA');
  const fg = new PixelCanvas(32, 32);

  // High-collar white/slate Shippuden shirt + open chest + purple rope hint
  fillRect(fg, 7, 25, 18, 4, hex('#dde0ec'));
  hline(fg, 8, 23, 24, hex('#dde0ec'));
  fillRect(fg, 20, 25, 5, 4, hex('#c0c6da'));
  // High collar framing neck/jaw
  fillRect(fg, 10, 21, 3, 4, hex('#dde0ec'));
  vline(fg, 10, 21, 24, hex('#98a0bc'));
  fillRect(fg, 19, 21, 3, 4, hex('#c0c6da'));
  vline(fg, 21, 21, 24, hex('#98a0bc'));
  // Open V-chest
  fillRect(fg, 14, 23, 4, 5, hex('#facdb0'));
  // Purple shimenawa hint
  hline(fg, 12, 19, 28, hex('#7e22ce'));

  // Back spiky Uchiha hair
  const nDark = hex('#02021a');
  const nMid = hex('#111b38');
  const nBase = hex('#334664');
  const nHi = hex('#4f6a92');

  fillRect(fg, 9, 10, 14, 7, nMid);
  // Duckbutt back spikes (solid connected silhouettes)
  fillRect(fg, 6, 10, 3, 2, nBase);
  hline(fg, 7, 9, 10, nHi);
  fillRect(fg, 6, 13, 3, 2, nMid);
  pxl(fg, 7, 13, nBase);
  fillRect(fg, 7, 16, 2, 2, nDark);
  fillRect(fg, 23, 10, 3, 2, nMid);
  fillRect(fg, 23, 13, 2, 2, nDark);

  // Face
  drawBaseFace(fg, {
    skinHi: '#facdb0',
    skinBase: '#facdb0',
    skinShad: '#e4ac90',
    cy: 17,
  });

  // Sharp Uchiha eyes with subtle Sharingan crimson glint
  fillRect(fg, 11, 16, 3, 2, WHITE);
  fillRect(fg, 12, 16, 2, 2, INK);
  pxl(fg, 12, 17, hex('#dc2626'));
  pxl(fg, 13, 16, WHITE);
  hline(fg, 11, 14, 15, INK);

  fillRect(fg, 18, 16, 3, 2, WHITE);
  fillRect(fg, 18, 16, 2, 2, INK);
  pxl(fg, 19, 17, hex('#dc2626'));
  pxl(fg, 18, 16, WHITE);
  hline(fg, 17, 20, 15, INK);

  // Stoic mouth
  hline(fg, 15, 17, 20, hex('#965354'));

  // Front framing bangs (long side locks + parted center bangs)
  fillRect(fg, 10, 9, 12, 4, nBase);
  hline(fg, 12, 18, 9, nHi);
  vline(fg, 10, 12, 20, nBase);
  vline(fg, 21, 12, 20, nMid);
  // Center bangs
  vline(fg, 13, 12, 15, nBase);
  vline(fg, 16, 12, 15, nMid);
  vline(fg, 18, 12, 15, nBase);

  return compositeAndUpscale2x(bg, fg);
}

/* ----------------------------- 5. GOKU ----------------------------- */
// Palette from goku_saiyan/spritesheet.png:
// hair: #627988 / #203444 / #00061f
// skin: #f9b98d / #d4744d / #954833
// gi: #ff982a / #f3730d / #c34c0c, blue: #2352b2 / #102a6c
function buildGokuPortrait() {
  const bg = new PixelCanvas(32, 32);
  drawUnifiedBackdrop32(bg, '#F97316', '#FACC15');
  const fg = new PixelCanvas(32, 32);

  // Orange & Blue Turtle School Gi
  fillRect(fg, 7, 25, 18, 4, hex('#f3730d'));
  hline(fg, 8, 23, 24, hex('#f3730d'));
  fillRect(fg, 8, 25, 4, 3, hex('#ff982a'));
  fillRect(fg, 20, 25, 5, 4, hex('#c34c0c'));
  // Blue undershirt V
  fillRect(fg, 13, 24, 6, 5, hex('#2352b2'));
  fillRect(fg, 14, 24, 4, 3, hex('#3e76d4'));
  vline(fg, 18, 24, 28, hex('#102a6c'));
  // Gi lapels
  pxl(fg, 12, 24, hex('#f3730d'));
  pxl(fg, 13, 26, hex('#f3730d'));
  pxl(fg, 19, 24, hex('#c34c0c'));
  pxl(fg, 18, 26, hex('#c34c0c'));

  // Iconic Goku asymmetric spiky black hair
  const bDark = hex('#00061f');
  const bMid = hex('#203444');
  const bHi = hex('#627988');

  fillRect(fg, 9, 10, 14, 6, bDark);
  // Left 3 big horizontal/diagonal spikes
  fillRect(fg, 5, 11, 4, 2, bDark);
  pxl(fg, 6, 11, bMid);
  fillRect(fg, 5, 15, 4, 2, bDark);
  pxl(fg, 7, 15, bMid);
  fillRect(fg, 7, 18, 3, 2, bDark);
  // Top-right tall iconic spikes
  fillRect(fg, 14, 5, 3, 5, bDark);
  vline(fg, 15, 5, 8, bMid);
  fillRect(fg, 19, 6, 4, 4, bDark);
  vline(fg, 21, 6, 8, bMid);
  fillRect(fg, 22, 11, 4, 3, bDark);
  hline(fg, 23, 24, 11, bMid);
  fillRect(fg, 22, 16, 3, 2, bDark);

  // Face
  drawBaseFace(fg, {
    skinHi: '#fabb91',
    skinBase: '#f9b98d',
    skinShad: '#d4744d',
    cy: 17,
  });

  // Determined Goku eyes + strong brows
  fillRect(fg, 11, 16, 3, 2, WHITE);
  fillRect(fg, 12, 16, 2, 2, INK);
  pxl(fg, 12, 16, WHITE);
  hline(fg, 11, 14, 15, INK);

  fillRect(fg, 18, 16, 3, 2, WHITE);
  fillRect(fg, 18, 16, 2, 2, INK);
  pxl(fg, 19, 16, WHITE);
  hline(fg, 17, 20, 15, INK);

  // Confident asymmetric smirk
  hline(fg, 14, 17, 20, hex('#954833'));

  // Front framing bangs
  vline(fg, 12, 12, 15, bMid);
  vline(fg, 16, 11, 14, bDark);
  vline(fg, 19, 12, 15, bMid);
  hline(fg, 12, 16, 10, bHi);

  return compositeAndUpscale2x(bg, fg);
}

/* ----------------------------- 6. VEGETA ----------------------------- */
// Palette from vegeta_prince/spritesheet.png:
// hair: #627d9a / #334155 / #070314
// skin: #fcc79d / #dc9167 / #ab634a
// armor: #fefefe / #cbd5e1, undersuit: #1a4ab2 / #020d49, gold: #facc15 / #ca8a04
function buildVegetaPortrait() {
  const bg = new PixelCanvas(32, 32);
  drawUnifiedBackdrop32(bg, '#38BDF8', '#38BDF8');
  const fg = new PixelCanvas(32, 32);

  // Saiyan Armor bust (blue undersuit, white chestplate, gold shoulder pads)
  fillRect(fg, 7, 25, 18, 4, hex('#1a4ab2'));
  fillRect(fg, 11, 24, 10, 5, hex('#fefefe'));
  fillRect(fg, 18, 24, 3, 5, hex('#cbd5e1'));
  // Gold ribbed shoulder pads
  fillRect(fg, 6, 24, 5, 3, hex('#facc15'));
  hline(fg, 7, 10, 26, hex('#ca8a04'));
  fillRect(fg, 21, 24, 5, 3, hex('#facc15'));
  hline(fg, 21, 24, 26, hex('#ca8a04'));

  // Tall flame-shaped Vegeta hair
  const vDark = hex('#070314');
  const vSlate = hex('#334155');
  const vHi = hex('#627d9a');

  fillRect(fg, 10, 9, 12, 5, vDark);
  // Central tall flame
  fillRect(fg, 14, 4, 4, 6, vDark);
  pxl(fg, 15, 4, vSlate);
  vline(fg, 15, 5, 9, vHi);
  // Side flames
  fillRect(fg, 10, 6, 3, 4, vDark);
  vline(fg, 11, 7, 9, vSlate);
  fillRect(fg, 19, 6, 3, 4, vDark);
  vline(fg, 20, 7, 9, vSlate);
  fillRect(fg, 8, 10, 2, 4, vDark);
  fillRect(fg, 22, 10, 2, 4, vDark);

  // Wide forehead + Face
  drawBaseFace(fg, {
    skinHi: '#fcc79d',
    skinBase: '#fcc79d',
    skinShad: '#dc9167',
    cy: 18,
  });

  // Pronounced Widow's Peak
  fillRect(fg, 14, 13, 4, 2, vDark);
  fillRect(fg, 15, 15, 2, 1, vDark);
  pxl(fg, 10, 14, vDark);
  pxl(fg, 21, 14, vDark);

  // Severe Vegeta scowl + intense eyes
  fillRect(fg, 11, 17, 3, 2, WHITE);
  fillRect(fg, 12, 17, 2, 2, INK);
  pxl(fg, 12, 17, WHITE);
  hline(fg, 11, 14, 16, INK);

  fillRect(fg, 18, 17, 3, 2, WHITE);
  fillRect(fg, 18, 17, 2, 2, INK);
  pxl(fg, 19, 17, WHITE);
  hline(fg, 17, 20, 16, INK);

  // Proud scowl mouth
  hline(fg, 14, 17, 21, hex('#ab634a'));
  pxl(fg, 15, 21, hex('#280811'));
  pxl(fg, 16, 21, hex('#280811'));

  return compositeAndUpscale2x(bg, fg);
}

const PORTRAITS = [
  { id: 'luffy_strawhat', build: buildLuffyPortrait },
  { id: 'zoro_santoryu', build: buildZoroPortrait },
  { id: 'naruto_uzumaki', build: buildNarutoPortrait },
  { id: 'sasuke_uchiha', build: buildSasukePortrait },
  { id: 'goku_saiyan', build: buildGokuPortrait },
  { id: 'vegeta_prince', build: buildVegetaPortrait },
];

const forceOverwrite = process.argv.includes('--force');

for (const { id, build } of PORTRAITS) {
  const outPath = path.join(AVATARS_ROOT, id, 'portrait.png');
  if (fs.existsSync(outPath) && !forceOverwrite) {
    console.log('Preserving existing illustrated portrait (pass --force to overwrite) ->', outPath);
    continue;
  }
  const canvas = build();
  fs.writeFileSync(outPath, encodePng(canvas));
  console.log('Generated 64x64 (32x32 2x) V3.1 portrait ->', outPath);
}
