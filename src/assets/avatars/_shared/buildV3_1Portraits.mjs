#!/usr/bin/env node
/**
 * V3.1 Chibi JRPG Pixel-Art Portrait Generator (Batch 2K.1).
 * Authors native 64x64 RGBA presentation busts for all 6 characters
 * matching the exact V3.1 palettes, facial features, hair silhouettes,
 * and outfits, framed on a coherent JRPG vignette backdrop with
 * transparent outer corners.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PixelCanvas, encodePng } from './pixelSpriteBuilder.mjs';

const AVATARS_ROOT = path.resolve('src/assets/avatars');
const INK = [8, 11, 22, 255]; // #080B16
const WHITE = [253, 252, 251, 255];

function hex(h, a = 255) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}

function drawUnifiedBackdrop(c, glowHex, borderHex) {
  const bgTop = hex('#12182D');
  const bgBot = hex('#1B2442');
  const glow = hex(glowHex, 70);
  const glowInner = hex(glowHex, 115);
  const border = hex(borderHex);
  const borderDark = hex('#080B16');

  // Rounded 60x60 card inside 64x64 (outer 2px margin + rounded corners stay alpha=0)
  for (let y = 2; y <= 61; y += 1) {
    for (let x = 2; x <= 61; x += 1) {
      const dx = Math.min(x - 2, 61 - x);
      const dy = Math.min(y - 2, 61 - y);
      if (dx + dy < 2) continue; // crisp 2px chamfered pixel corner

      const isOuterBorder =
        x === 2 || x === 61 || y === 2 || y === 61 || dx + dy === 2;
      const isInnerRim =
        !isOuterBorder &&
        (x === 3 || x === 60 || y === 3 || y === 60 || dx + dy === 3);

      if (isOuterBorder) {
        c.setPixel(x, y, borderDark);
      } else if (isInnerRim) {
        c.setPixel(x, y, border);
      } else {
        const t = (y - 4) / 56;
        const r = Math.round(bgTop[0] + (bgBot[0] - bgTop[0]) * t);
        const g = Math.round(bgTop[1] + (bgBot[1] - bgTop[1]) * t);
        const b = Math.round(bgTop[2] + (bgBot[2] - bgTop[2]) * t);
        c.setPixel(x, y, [r, g, b, 255]);
      }
    }
  }

  // Subtle centered character aura/vignette behind bust
  c.ellipse(32, 34, 21, 21, glow);
  c.ellipse(32, 33, 13, 13, glowInner);
}

function clipToInnerFrame(c) {
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      if (x < 4 || x > 59 || y < 4 || y > 59) {
        // Keep the 2px frame border intact, clear anything outside frame
        if (x < 2 || x > 61 || y < 2 || y > 61) {
          c.setPixel(x, y, [0, 0, 0, 0]);
        } else {
          const dx = Math.min(x - 2, 61 - x);
          const dy = Math.min(y - 2, 61 - y);
          if (dx + dy < 2) c.setPixel(x, y, [0, 0, 0, 0]);
        }
      }
    }
  }
}

/**
 * Applies a crisp 1px dark ink outline ONLY around pixels drawn in the
 * foreground bust layer (`fg`), then composites `fg` onto `bg`.
 */
function compositeBustWithOutline(bg, fg) {
  const isOp = (x, y) =>
    x >= 0 && y >= 0 && x < 64 && y < 64 && fg.getPixel(x, y)[3] >= 240;

  for (let y = 3; y <= 60; y += 1) {
    for (let x = 3; x <= 60; x += 1) {
      if (isOp(x, y)) continue;
      if (isOp(x - 1, y) || isOp(x + 1, y) || isOp(x, y - 1) || isOp(x, y + 1)) {
        bg.setPixel(x, y, INK);
      }
    }
  }
  fg.blitTo(bg, 0, 0);
  clipToInnerFrame(bg);
  return bg;
}

function drawSharpSpike(fg, bx, by, baseR, tx, ty, baseCol, hiCol = null) {
  const steps = Math.max(Math.abs(tx - bx), Math.abs(ty - by), 4) * 2;
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const x = bx + (tx - bx) * t;
    const y = by + (ty - by) * t;
    const r = Math.max(0.45, baseR * (1 - t));
    fg.ellipse(x, y, r, r, baseCol);
    if (hiCol && t > 0.15 && t < 0.75) {
      fg.setPixel(Math.round(x - r * 0.35), Math.round(y - r * 0.35), hiCol);
    }
  }
}

function drawStandardChibiHead(fg, {
  skinHi = '#fdc193',
  skinBase = '#fbbd8c',
  skinShad = '#db7c56',
  cx = 32,
  cy = 34,
  rx = 12,
  ry = 11,
}) {
  // Ears
  fg.ellipse(cx - rx - 1, cy + 2, 2.2, 3.0, hex(skinBase));
  fg.setPixel(cx - rx - 1, cy + 2, hex(skinShad));
  fg.ellipse(cx + rx + 1, cy + 2, 2.2, 3.0, hex(skinShad));

  // Neck
  fg.rect(cx - 4, cy + ry - 2, 8, 6, hex(skinShad));
  fg.rect(cx - 3, cy + ry - 1, 5, 5, hex(skinBase));

  // Cranium + jaw
  fg.ellipse(cx, cy, rx, ry, hex(skinShad));
  fg.ellipse(cx - 0.5, cy - 0.5, rx - 0.8, ry - 0.8, hex(skinBase));
  fg.ellipse(cx - 3, cy - 3, rx * 0.45, ry * 0.4, hex(skinHi));

  // Subtle nose pixel
  fg.setPixel(cx + 1, cy + 3, hex(skinShad));
}

/* ----------------------------- 1. LUFFY ----------------------------- */
function buildLuffyPortrait() {
  const bg = new PixelCanvas(64, 64);
  drawUnifiedBackdrop(bg, '#E2393A', '#F2C44E');
  const fg = new PixelCanvas(64, 64);

  // Shoulders + Open Red Vest + Chest with X-scar
  fg.ellipse(32, 56, 17, 10, hex('#640321'));
  fg.ellipse(31, 55, 16, 9, hex('#d8272d'));
  fg.ellipse(24, 52, 6, 4, hex('#e2393a'));
  fg.rect(27, 47, 10, 14, hex('#fbbd8c'));
  fg.rect(28, 47, 7, 13, hex('#fdc193'));
  // Gold vest buttons
  fg.rect(24, 52, 2, 2, hex('#fdc656'));
  fg.rect(24, 56, 2, 2, hex('#fdc656'));
  // X-scar on chest
  fg.setPixel(30, 53, hex('#a54a39'));
  fg.setPixel(34, 53, hex('#a54a39'));
  fg.setPixel(31, 54, hex('#a54a39'));
  fg.setPixel(33, 54, hex('#a54a39'));
  fg.setPixel(32, 55, hex('#a54a39'));
  fg.setPixel(31, 56, hex('#a54a39'));
  fg.setPixel(33, 56, hex('#a54a39'));
  fg.setPixel(30, 57, hex('#a54a39'));
  fg.setPixel(34, 57, hex('#a54a39'));

  // Back hair
  fg.ellipse(32, 31, 14, 12, hex('#0c0f1d'));

  // Head
  drawStandardChibiHead(fg, { cx: 32, cy: 35, rx: 12, ry: 10.5 });

  // Luffy big bright eyes + brows + wide grin + left cheek scar
  // Left eye
  fg.rect(23, 32, 5, 5, WHITE);
  fg.rect(25, 33, 2, 3, INK);
  fg.setPixel(25, 33, WHITE);
  fg.line(22, 31, 27, 32, INK, 1);
  // Right eye
  fg.rect(35, 32, 5, 5, WHITE);
  fg.rect(36, 33, 2, 3, INK);
  fg.setPixel(36, 33, WHITE);
  fg.line(36, 32, 41, 31, INK, 1);

  // Big confident Luffy grin
  fg.rect(27, 40, 10, 3, WHITE);
  fg.line(26, 40, 27, 41, INK, 1);
  fg.line(37, 40, 36, 41, INK, 1);
  fg.line(27, 43, 36, 43, hex('#a54a39'), 1);

  // Under-eye scar (character's left = viewer's right)
  fg.line(36, 38, 39, 39, hex('#833537'), 1);
  fg.setPixel(37, 40, hex('#833537'));

  // Front messy black hair bangs
  const hair = hex('#11162a');
  fg.ellipse(32, 26, 13, 5, hair);
  fg.line(22, 27, 20, 32, hair, 2);
  fg.line(26, 26, 25, 31, hair, 2);
  fg.line(31, 26, 30, 31, hair, 2);
  fg.line(35, 26, 36, 31, hair, 2);
  fg.line(40, 27, 42, 32, hair, 2);

  // Iconic Straw Hat (warm straw gold + crimson band)
  fg.ellipse(32, 23, 21, 5.5, hex('#ca7817'));
  fg.ellipse(31.5, 22.3, 20.5, 4.8, hex('#e5a93b'));
  fg.ellipse(29, 21.5, 13, 3.0, hex('#fdd376'));
  // Crown
  fg.ellipse(32, 16, 13.5, 8.5, hex('#ca7817'));
  fg.ellipse(31, 15.5, 12.5, 7.8, hex('#f3be4b'));
  fg.ellipse(27, 13, 6, 3.5, hex('#fde68a'));
  // Red ribbon band
  fg.rect(20, 19, 24, 3, hex('#b91c1c'));
  fg.rect(21, 19, 14, 2, hex('#dc2626'));

  return compositeBustWithOutline(bg, fg);
}

/* ----------------------------- 2. ZORO ----------------------------- */
function buildZoroPortrait() {
  const bg = new PixelCanvas(64, 64);
  drawUnifiedBackdrop(bg, '#34D399', '#34D399');
  const fg = new PixelCanvas(64, 64);

  // Green coat shoulders + chest + haramaki + 3 katana hilts at hip/back
  // Katana hilts peeking behind right shoulder/waist
  fg.line(13, 46, 22, 54, hex('#e6f8fa'), 2); // Wado white
  fg.setPixel(12, 45, hex('#fdc656'));
  fg.line(11, 51, 20, 58, hex('#991b1b'), 2); // Kitetsu red
  fg.setPixel(10, 50, hex('#fdc656'));

  // Green coat bust
  fg.ellipse(32, 56, 17, 10, hex('#143b2a'));
  fg.ellipse(31, 55, 16, 9, hex('#235e43'));
  fg.ellipse(23, 52, 6, 4, hex('#357c58'));
  // Open chest
  fg.rect(28, 47, 8, 14, hex('#e8a77d'));
  fg.rect(29, 47, 5, 13, hex('#f7be95'));
  // Diagonal chest scar hint
  fg.line(29, 52, 34, 57, hex('#a54a39'), 1);
  // Red sash bottom
  fg.rect(24, 58, 16, 3, hex('#991b1b'));

  // Head
  drawStandardChibiHead(fg, {
    skinHi: '#f7be95',
    skinBase: '#e8a77d',
    skinShad: '#c87c63',
    cx: 32,
    cy: 35,
    rx: 12,
    ry: 10.5,
  });

  // 3 Gold earrings on character's right ear (viewer's left)
  fg.rect(17, 39, 1, 3, hex('#fdc656'));
  fg.rect(19, 39, 1, 3, hex('#fdc656'));
  fg.rect(21, 39, 1, 3, hex('#e5a93b'));

  // Zoro serious smirk
  fg.line(29, 41, 35, 41, hex('#833537'), 1);
  fg.setPixel(36, 40, hex('#833537'));

  // Right eye (viewer's left) sharp & open
  fg.rect(23, 33, 5, 3, WHITE);
  fg.rect(25, 33, 2, 3, INK);
  fg.line(22, 31, 28, 33, INK, 1);

  // Left eye (viewer's right) closed + vertical scar
  fg.line(35, 32, 41, 31, INK, 1);
  fg.line(35, 34, 40, 34, INK, 1);
  fg.line(38, 28, 38, 40, hex('#833537'), 1);

  // Spiky Marimo green hair
  const gDark = hex('#275b41');
  const gBase = hex('#4a8f63');
  const gHi = hex('#74b886');
  fg.ellipse(32, 23, 14, 8, gDark);
  fg.ellipse(31, 22, 13, 7, gBase);
  // Hair spikes (sharp tapered pixel spikes)
  const spikes = [
    [19, 25, 2.2, 16, 19],
    [22, 21, 2.5, 19, 13],
    [26, 18, 2.6, 25, 10],
    [31, 17, 2.8, 32, 9],
    [36, 18, 2.6, 39, 10],
    [40, 21, 2.5, 45, 14],
    [43, 25, 2.2, 47, 20],
  ];
  for (const [x0, y0, r, x1, y1] of spikes) {
    drawSharpSpike(fg, x0, y0, r, x1, y1, gBase, gHi);
  }
  fg.ellipse(28, 18, 5, 2.2, gHi);

  return compositeBustWithOutline(bg, fg);
}

/* ----------------------------- 3. NARUTO ----------------------------- */
function buildNarutoPortrait() {
  const bg = new PixelCanvas(64, 64);
  drawUnifiedBackdrop(bg, '#FB923C', '#FDBA74');
  const fg = new PixelCanvas(64, 64);

  // Shippuden Black/Orange Jacket bust
  fg.ellipse(32, 56, 17, 10, hex('#1a1e2e'));
  fg.ellipse(31, 55, 16, 9, hex('#2a3042'));
  fg.rect(24, 54, 16, 7, hex('#ea580c'));
  fg.rect(26, 54, 10, 6, hex('#f97316'));
  // High collar + central zipper
  fg.rect(25, 46, 14, 5, hex('#2a3042'));
  fg.rect(31, 47, 2, 14, hex('#11162a'));
  fg.setPixel(32, 51, hex('#cbd5e1'));

  // Headband ribbon tail behind right side
  fg.line(18, 28, 14, 41, hex('#1e3a8a'), 3);
  fg.line(16, 32, 13, 43, hex('#172554'), 2);

  // Head
  drawStandardChibiHead(fg, { cx: 32, cy: 35, rx: 12, ry: 10.5 });

  // Bright blue eyes + big Naruto grin + 3 whiskers per cheek
  fg.rect(23, 33, 5, 4, WHITE);
  fg.rect(25, 33, 2, 4, hex('#0284c7'));
  fg.setPixel(25, 34, hex('#38bdf8'));
  fg.setPixel(26, 35, INK);
  fg.line(22, 31, 27, 32, hex('#b45309'), 1);

  fg.rect(35, 33, 5, 4, WHITE);
  fg.rect(36, 33, 2, 4, hex('#0284c7'));
  fg.setPixel(36, 34, hex('#38bdf8'));
  fg.setPixel(37, 35, INK);
  fg.line(36, 32, 41, 31, hex('#b45309'), 1);

  // Whiskers
  for (const wy of [37, 39, 41]) {
    fg.line(21, wy, 24, wy, hex('#7c2d12'), 1);
    fg.line(39, wy, 42, wy, hex('#7c2d12'), 1);
  }
  // Grin
  fg.rect(28, 41, 8, 3, WHITE);
  fg.line(28, 43, 35, 43, hex('#a54a39'), 1);

  // Navy Konoha headband + silver plate
  fg.rect(19, 24, 26, 6, hex('#1e3a8a'));
  fg.rect(20, 24, 24, 2, hex('#2563eb'));
  fg.rect(25, 24, 14, 5, hex('#94a3b8'));
  fg.rect(26, 25, 12, 3, hex('#e2e8f0'));
  // Konoha spiral hint
  fg.setPixel(31, 26, hex('#334155'));
  fg.setPixel(32, 26, hex('#334155'));
  fg.setPixel(33, 27, hex('#334155'));
  fg.setPixel(31, 27, hex('#334155'));

  // Spiky golden blonde hair
  const yShad = hex('#d97706');
  const yBase = hex('#facc15');
  const yHi = hex('#fef08a');
  fg.ellipse(32, 19, 14, 6, yShad);
  fg.ellipse(31, 18, 13, 5.5, yBase);
  const spikes = [
    [19, 24, 2.4, 13, 18],
    [22, 20, 2.6, 17, 11],
    [26, 17, 2.8, 24, 8],
    [31, 16, 3.0, 32, 7],
    [36, 17, 2.8, 39, 8],
    [40, 19, 2.6, 46, 12],
    [43, 23, 2.4, 49, 19],
  ];
  for (const [x0, y0, r, x1, y1] of spikes) {
    drawSharpSpike(fg, x0, y0, r, x1, y1, yBase, yHi);
  }
  // Sharp bangs over headband
  drawSharpSpike(fg, 23, 23, 1.8, 22, 29, yBase, yHi);
  drawSharpSpike(fg, 32, 22, 1.5, 32, 26, yBase, yHi);
  drawSharpSpike(fg, 40, 23, 1.8, 41, 29, yBase, yHi);

  return compositeBustWithOutline(bg, fg);
}

/* ----------------------------- 4. SASUKE ----------------------------- */
function buildSasukePortrait() {
  const bg = new PixelCanvas(64, 64);
  drawUnifiedBackdrop(bg, '#60A5FA', '#60A5FA');
  const fg = new PixelCanvas(64, 64);

  // High-collar white/slate Shippuden shirt + chest + purple shimenawa hint
  fg.ellipse(32, 56, 17, 10, hex('#94a3b8'));
  fg.ellipse(31, 55, 16, 9, hex('#e2e8f0'));
  fg.ellipse(25, 52, 6, 4, hex('#f8fafc'));
  // High collar up to cheeks
  fg.rect(20, 42, 6, 9, hex('#cbd5e1'));
  fg.rect(21, 42, 4, 8, hex('#f1f5f9'));
  fg.rect(38, 42, 6, 9, hex('#94a3b8'));
  fg.rect(39, 42, 4, 8, hex('#e2e8f0'));
  // Open V-chest
  fg.rect(28, 46, 8, 12, hex('#fbbd8c'));
  fg.rect(29, 46, 5, 11, hex('#fdc193'));
  // Purple rope hint at bottom
  fg.rect(23, 58, 18, 3, hex('#7e22ce'));
  fg.rect(25, 58, 12, 2, hex('#a855f7'));

  // Back spiky Uchiha duckbutt hair
  const nDark = hex('#0f172a');
  const nBase = hex('#1e293b');
  const nHi = hex('#475569');
  fg.ellipse(32, 27, 14, 10, nDark);
  drawSharpSpike(fg, 20, 24, 3.0, 11, 19, nDark, nHi);
  drawSharpSpike(fg, 19, 29, 3.0, 10, 28, nBase, nHi);
  drawSharpSpike(fg, 21, 34, 2.5, 13, 36, nDark);
  drawSharpSpike(fg, 44, 25, 2.8, 51, 20, nDark, nHi);

  // Head
  drawStandardChibiHead(fg, { cx: 32, cy: 35, rx: 11.5, ry: 10.5 });

  // Sharp dark Uchiha eyes with white sclera + stoic mouth
  fg.rect(23, 33, 5, 3, WHITE);
  fg.rect(25, 33, 3, 3, INK);
  fg.setPixel(25, 33, WHITE);
  fg.line(22, 31, 28, 32, INK, 1);

  fg.rect(35, 33, 5, 3, WHITE);
  fg.rect(35, 33, 3, 3, INK);
  fg.setPixel(36, 33, WHITE);
  fg.line(35, 32, 41, 31, INK, 1);

  // Stoic mouth
  fg.line(30, 41, 34, 41, hex('#87484b'), 1);

  // Front framing bangs (long side locks + center parted bangs)
  fg.ellipse(32, 22, 13, 6, nBase);
  fg.ellipse(29, 19, 6, 3, nHi);
  fg.line(21, 24, 19, 40, nBase, 3);
  fg.line(43, 24, 44, 40, nBase, 3);
  fg.line(27, 23, 26, 32, nBase, 2);
  fg.line(37, 23, 38, 32, nBase, 2);
  fg.line(32, 22, 32, 29, nBase, 2);

  return compositeBustWithOutline(bg, fg);
}

/* ----------------------------- 5. GOKU ----------------------------- */
function buildGokuPortrait() {
  const bg = new PixelCanvas(64, 64);
  drawUnifiedBackdrop(bg, '#F97316', '#FACC15');
  const fg = new PixelCanvas(64, 64);

  // Orange & Blue Turtle School Gi bust
  fg.ellipse(32, 56, 17, 10, hex('#c2410c'));
  fg.ellipse(31, 55, 16, 9, hex('#f97316'));
  fg.ellipse(24, 52, 6, 4, hex('#fb923c'));
  // Blue undershirt V
  fg.rect(26, 48, 12, 13, hex('#1d4ed8'));
  fg.rect(28, 48, 8, 11, hex('#2563eb'));
  // Orange gi lapels crossing over
  fg.line(24, 48, 31, 58, hex('#f97316'), 3);
  fg.line(40, 48, 33, 58, hex('#ea580c'), 3);

  // Iconic Goku asymmetric spiky black hair behind
  const bDark = hex('#0c0f1d');
  const bMid = hex('#1e293b');
  const bHi = hex('#475569');
  fg.ellipse(32, 27, 13, 9, bDark);
  // Left 3 big sharp spikes
  drawSharpSpike(fg, 22, 23, 3.2, 9, 20, bDark, bHi);
  drawSharpSpike(fg, 21, 28, 3.0, 10, 30, bDark, bHi);
  drawSharpSpike(fg, 22, 33, 2.4, 14, 37, bMid);
  // Top-right tall iconic sharp spikes
  drawSharpSpike(fg, 30, 21, 4.0, 35, 6, bDark, bHi);
  drawSharpSpike(fg, 35, 23, 3.8, 49, 13, bDark, bHi);
  drawSharpSpike(fg, 40, 28, 3.2, 53, 24, bDark, bHi);
  drawSharpSpike(fg, 41, 33, 2.4, 49, 35, bMid);

  // Head
  drawStandardChibiHead(fg, { cx: 32, cy: 36, rx: 11.5, ry: 10 });

  // Determined Goku eyes + confident smirk
  fg.rect(23, 33, 5, 4, WHITE);
  fg.rect(25, 34, 3, 3, INK);
  fg.setPixel(25, 34, WHITE);
  fg.line(22, 32, 28, 33, INK, 2);

  fg.rect(35, 33, 5, 4, WHITE);
  fg.rect(35, 34, 3, 3, INK);
  fg.setPixel(36, 34, WHITE);
  fg.line(35, 33, 41, 32, INK, 2);

  // Confident asymmetric Goku smirk
  fg.setPixel(29, 41, hex('#a8573d'));
  fg.line(30, 42, 33, 42, hex('#954833'), 1);
  fg.setPixel(34, 42, hex('#a8573d'));

  // Front bangs
  fg.line(26, 25, 24, 32, bMid, 2);
  fg.line(32, 24, 32, 32, bMid, 2);
  fg.line(38, 25, 40, 31, bMid, 2);
  fg.ellipse(30, 22, 6, 2.5, bHi);

  return compositeBustWithOutline(bg, fg);
}

/* ----------------------------- 6. VEGETA ----------------------------- */
function buildVegetaPortrait() {
  const bg = new PixelCanvas(64, 64);
  drawUnifiedBackdrop(bg, '#38BDF8', '#38BDF8');
  const fg = new PixelCanvas(64, 64);

  // Saiyan Armor bust (blue undersuit, white chestplate, gold shoulder pads)
  fg.ellipse(32, 56, 17, 10, hex('#1e3a8a'));
  fg.ellipse(31, 55, 16, 9, hex('#1d4ed8'));
  // White chestplate
  fg.rect(22, 48, 20, 12, hex('#cbd5e1'));
  fg.rect(23, 48, 17, 10, hex('#f8fafc'));
  // Gold ribbed shoulder pads
  fg.line(15, 48, 25, 51, hex('#ca8a04'), 5);
  fg.line(16, 47, 25, 50, hex('#facc15'), 3);
  fg.line(39, 51, 49, 48, hex('#ca8a04'), 5);
  fg.line(39, 50, 48, 47, hex('#eab308'), 3);

  // Tall flame-shaped Vegeta hair with cool slate-blue highlights
  const vDark = hex('#0c0f1d');
  const vSlate = hex('#334155');
  const vHi = hex('#64748b');
  fg.ellipse(32, 24, 12, 10, vDark);
  drawSharpSpike(fg, 32, 21, 5.2, 32, 5, vDark, vSlate);
  drawSharpSpike(fg, 26, 22, 3.5, 19, 10, vDark, vSlate);
  drawSharpSpike(fg, 38, 22, 3.5, 45, 10, vDark, vSlate);
  drawSharpSpike(fg, 21, 27, 2.8, 16, 19, vDark);
  drawSharpSpike(fg, 43, 27, 2.8, 48, 19, vDark);
  // Slate flame ridges
  drawSharpSpike(fg, 30, 20, 1.8, 32, 9, vSlate, vHi);
  drawSharpSpike(fg, 36, 20, 1.4, 42, 12, vSlate);
  drawSharpSpike(fg, 25, 21, 1.4, 21, 13, vSlate);

  // Head (high forehead + sharp widow's peak)
  drawStandardChibiHead(fg, { cx: 32, cy: 36, rx: 11.5, ry: 10 });

  // Widow's peak
  fg.rect(30, 26, 4, 3, vDark);
  fg.rect(31, 29, 2, 2, vDark);

  // Sharp Vegeta scowl + eyes + serious proud mouth
  fg.rect(23, 34, 5, 3, WHITE);
  fg.rect(25, 34, 3, 3, INK);
  fg.setPixel(25, 34, WHITE);
  fg.line(22, 32, 29, 34, INK, 2);

  fg.rect(35, 34, 5, 3, WHITE);
  fg.rect(35, 34, 3, 3, INK);
  fg.setPixel(36, 34, WHITE);
  fg.line(34, 34, 41, 32, INK, 2);

  // Proud scowl mouth
  fg.setPixel(29, 42, hex('#975439'));
  fg.rect(30, 42, 3, 1, hex('#280811'));
  fg.setPixel(33, 42, hex('#975439'));

  return compositeBustWithOutline(bg, fg);
}

const PORTRAITS = [
  { id: 'luffy_strawhat', build: buildLuffyPortrait },
  { id: 'zoro_santoryu', build: buildZoroPortrait },
  { id: 'naruto_uzumaki', build: buildNarutoPortrait },
  { id: 'sasuke_uchiha', build: buildSasukePortrait },
  { id: 'goku_saiyan', build: buildGokuPortrait },
  { id: 'vegeta_prince', build: buildVegetaPortrait },
];

for (const { id, build } of PORTRAITS) {
  const canvas = build();
  const outPath = path.join(AVATARS_ROOT, id, 'portrait.png');
  fs.writeFileSync(outPath, encodePng(canvas));
  console.log('Generated 64x64 V3.1 portrait ->', outPath);
}
