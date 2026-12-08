#!/usr/bin/env node
/**
 * Lote T1.1 — High-Craft 16-Bit Pixel-Art Asset Builder (Isolated Prototype)
 * Produces:
 * - Atalaya Konoha 7-Floor Classic Monument (264 x 668 native px, 76px floor stride)
 * - Atalaya Konoha Infinite Modular Kit (base + 4 distinct 76px seamless floor modules for 15+ floors)
 * - Mástil Sunny 7-Floor Classic Monument (264 x 668 native px, 76px stride, waterline foam & sel-out sails)
 * - Refined Konoha Dusk & Grand Line Ocean Backdrops (480 x 270 native px, clean short dither)
 * - Exact floor anchors (anchors.json) + Automated QA report (qa_report.json)
 */
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from './processPixelAssets.mjs';

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function hex(h, a = 255) {
  const s = h.replace('#', '');
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
    a,
  ];
}

class PixelCanvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.rgba = new Uint8Array(w * h * 4);
  }
  set(x, y, col) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const o = (iy * this.w + ix) * 4;
    if (col[3] === 0) {
      this.rgba[o] = 0; this.rgba[o + 1] = 0; this.rgba[o + 2] = 0; this.rgba[o + 3] = 0;
      return;
    }
    this.rgba[o] = col[0];
    this.rgba[o + 1] = col[1];
    this.rgba[o + 2] = col[2];
    this.rgba[o + 3] = 255;
  }
  getRgb(x, y) {
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return null;
    const o = (y * this.w + x) * 4;
    if (this.rgba[o + 3] === 0) return null;
    return [this.rgba[o], this.rgba[o + 1], this.rgba[o + 2]];
  }
  rect(x, y, w, h, col) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        this.set(px, py, col);
      }
    }
  }
  hline(x, y, len, col) { this.rect(x, y, len, 1, col); }
  vline(x, y, len, col) { this.rect(x, y, 1, len, col); }
  line(x0, y0, x1, y1, col) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    while (true) {
      this.set(x0, y0, col);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  ellipse(cx, cy, rx, ry, col) {
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) this.set(x, y, col);
      }
    }
  }
  ditherBand(x, y, w, h, colA, colB, ratio = 0.5) {
    const thresh = Math.round(ratio * 16);
    for (let py = y; py < y + h; py += 1) {
      for (let px = x; px < x + w; px += 1) {
        const b = BAYER4[((py % 4) + 4) % 4][((px % 4) + 4) % 4];
        this.set(px, py, b < thresh ? colB : colA);
      }
    }
  }
  outline(col, selOutBright = null) {
    const copy = new Uint8Array(this.rgba);
    const getAlpha = (x, y) => {
      if (x < 0 || x >= this.w || y < 0 || y >= this.h) return 0;
      return copy[(y * this.w + x) * 4 + 3];
    };
    const getLum = (x, y) => {
      if (x < 0 || x >= this.w || y < 0 || y >= this.h) return 0;
      const o = (y * this.w + x) * 4;
      if (copy[o + 3] === 0) return 0;
      return (copy[o] * 3 + copy[o + 1] * 6 + copy[o + 2]) / 10;
    };
    for (let y = 0; y < this.h; y += 1) {
      for (let x = 0; x < this.w; x += 1) {
        if (getAlpha(x, y) === 255) continue;
        const n = [
          [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1],
        ].filter(([nx, ny]) => getAlpha(nx, ny) === 255);
        if (n.length > 0) {
          if (selOutBright) {
            const maxL = Math.max(...n.map(([nx, ny]) => getLum(nx, ny)));
            this.set(x, y, maxL > 185 ? selOutBright : col);
          } else {
            this.set(x, y, col);
          }
        }
      }
    }
  }
  audit(name) {
    let semi = 0, opaque = 0;
    const colors = new Set();
    for (let i = 0; i < this.w * this.h; i += 1) {
      const o = i * 4;
      const a = this.rgba[o + 3];
      if (a > 0 && a < 255) semi += 1;
      if (a === 255) {
        opaque += 1;
        colors.add((this.rgba[o] << 16) | (this.rgba[o + 1] << 8) | this.rgba[o + 2]);
      }
    }
    return {
      asset: name,
      width: this.w,
      height: this.h,
      opaquePixels: opaque,
      semiTransparentPixels: semi,
      uniqueColors: colors.size,
      pass: semi === 0 && colors.size <= 64,
    };
  }
}

/* ============================================================================
   SHARED TOWER METRIC (FASE 2): CONSTANT VERTICAL DISTANCE BETWEEN FLOORS
   ============================================================================ */
export const FLOOR_STEP = 76; // Shared across Konoha Classic, Sunny Classic, Konoha Infinite & future towers

/* ============================================================================
   SHARED KONOHA PALETTE & ARCHITECTURAL PRIMITIVES
   ============================================================================ */
const KP = {
  ink: hex('#080B16'),
  stoneHi: hex('#A6B4C7'),
  stoneMid: hex('#6E7B94'),
  stoneSh: hex('#434E68'),
  stoneDk: hex('#262E43'),
  mossHi: hex('#6BA65D'),
  mossSh: hex('#3A6542'),
  woodHi: hex('#D1824B'),
  woodMid: hex('#99502D'),
  woodSh: hex('#632E22'),
  woodDk: hex('#381A1A'),
  redHi: hex('#E65B4C'),
  redMid: hex('#B53132'),
  redSh: hex('#731D28'),
  redDk: hex('#47131E'),
  wallHi: hex('#DFC9A4'),
  wallMid: hex('#B39A79'),
  wallSh: hex('#7B6656'),
  wallDk: hex('#56453E'),
  wallLane: hex('#4B3D3A'),
  wallLaneSh: hex('#382D2E'),
  wallLaneDk: hex('#261F24'),
  tileHi: hex('#5C9087'),
  tileMid: hex('#376260'),
  tileSh: hex('#213E46'),
  tileDk: hex('#13242E'),
  goldHi: hex('#FCE8A8'),
  goldMid: hex('#E8B44C'),
  goldSh: hex('#9A6722'),
  glowHi: hex('#FFF8D4'),
  glowMid: hex('#F7C866'),
  glowWarm: hex('#DE8638'),
};

function drawKonohaRoof(c, cx, topY, width, height = 18, isSummit = false) {
  const halfW = Math.floor(width / 2);
  for (let dy = 0; dy < height; dy += 1) {
    const t = dy / (height - 1);
    const spread = Math.round(
      halfW * (isSummit ? 0.14 + 0.86 * Math.pow(t, 0.82) : 0.74 + 0.26 * Math.pow(t, 0.78))
    );
    const x0 = cx - spread;
    const x1 = cx + spread;
    const y = topY + dy;

    for (let x = x0; x <= x1; x += 1) {
      // Strong top-left directional lighting: left 55% lit, right 45% shaded
      const normX = (x - x0) / Math.max(1, x1 - x0);
      const rib = ((x - cx) % 6 + 6) % 6 === 0;
      const course = dy % 4 === 0;
      let col;
      if (normX < 0.52) {
        col = rib ? KP.tileHi : KP.tileMid;
      } else if (normX < 0.78) {
        col = rib ? KP.tileMid : KP.tileSh;
      } else {
        col = rib ? KP.tileSh : KP.tileDk;
      }
      if (course) col = normX < 0.45 ? KP.tileSh : KP.tileDk;
      if (dy <= 1 && normX < 0.65) col = KP.tileHi;
      if (dy === height - 1) col = KP.tileDk;
      c.set(x, y, col);
    }
  }
  // Upturned eave tips with gold endcaps
  for (const side of [-1, 1]) {
    const tipX = cx + side * (halfW + 1);
    const tipY = topY + height - 3;
    c.rect(tipX - 2, tipY - 3, 5, 4, side < 0 ? KP.tileHi : KP.tileSh);
    c.rect(tipX - 1, tipY - 5, 3, 3, side < 0 ? KP.goldMid : KP.goldSh);
    c.set(tipX, tipY - 5, side < 0 ? KP.goldHi : KP.goldMid);
  }
  // Underside tokyō timber rafters & brackets
  const underW = Math.round(width * 0.86);
  c.rect(cx - underW / 2, topY + height, underW, 4, KP.woodDk);
  for (let bx = cx - Math.floor(underW / 2) + 4; bx <= cx + Math.floor(underW / 2) - 4; bx += 8) {
    const isLeft = bx < cx;
    c.rect(bx, topY + height, 3, 3, isLeft ? KP.woodMid : KP.woodSh);
    if (isLeft) c.set(bx, topY + height, KP.woodHi);
  }
}

/**
 * Draws one complete 76px-tall Konoha story (Feet rest at storyBotY).
 * Clear chamber headroom = 58px (fits 44px Chibi with 16px+ clearance above spiky hair!).
 */
function drawKonohaStory(c, cx, storyBotY, chamberW, roofW, balconyW, variant = 0) {
  const storyH = 58;
  const storyTopY = storyBotY - storyH;
  const x0 = cx - Math.floor(chamberW / 2);
  const x1 = x0 + chamberW;

  // 1. Directional sunlit plaster wall (left sunlit, right deeply shaded)
  c.rect(x0, storyTopY, chamberW, storyH, KP.wallMid);
  c.rect(x0, storyTopY, Math.round(chamberW * 0.22), storyH, KP.wallHi);
  c.rect(x1 - Math.round(chamberW * 0.28), storyTopY, Math.round(chamberW * 0.28), storyH, KP.wallSh);
  c.rect(x1 - 8, storyTopY, 8, storyH, KP.wallDk);

  // Subtle plaster texture bricks / timber studs
  for (let py = storyTopY + 12; py < storyBotY - 10; py += 12) {
    c.hline(x0 + 4, py, 8, KP.wallMid);
    c.hline(x1 - 12, py, 8, KP.wallDk);
  }

  // 2. Calm recessed center bay (figure-ground contrast behind Naruto/Goku)
  const laneW = Math.round(chamberW * 0.44);
  const lx0 = cx - Math.floor(laneW / 2);
  c.rect(lx0, storyTopY + 4, laneW, storyH - 4, KP.wallLane);
  c.rect(cx + 4, storyTopY + 4, Math.floor(laneW / 2) - 4, storyH - 4, KP.wallLaneSh);
  c.rect(lx0, storyTopY + 4, laneW, 7, KP.wallLaneDk); // cast shadow from eave
  // Recessed wooden alcove doorway
  c.rect(cx - 13, storyBotY - 32, 26, 32, KP.woodDk);
  c.rect(cx - 11, storyBotY - 30, 22, 30, KP.wallLaneDk);
  c.hline(cx - 13, storyBotY - 32, 26, KP.woodMid);
  c.hline(cx - 13, storyBotY - 31, 13, KP.woodHi);

  // Horizontal crossbeams
  c.rect(x0, storyTopY, chamberW, 5, KP.woodDk);
  c.rect(x0, storyTopY + 5, chamberW, 3, KP.woodMid);
  c.hline(x0, storyTopY + 5, Math.round(chamberW * 0.6), KP.woodHi);
  c.rect(x0, storyBotY - 12, chamberW, 2, KP.woodSh);

  // 3. Flanking warm Shoji windows (4 architectural variants for richness & infinite mode!)
  const winW = 22;
  const winH = 26;
  const winY = storyTopY + 16;
  for (const side of [-1, 1]) {
    const wx = side < 0 ? x0 + 11 : x1 - 11 - winW;
    const isRight = side > 0;
    c.rect(wx - 2, winY - 2, winW + 4, winH + 4, KP.woodDk);
    c.rect(wx - 1, winY - 1, winW + 2, winH + 2, isRight ? KP.redDk : KP.redSh);
    // Glowing warm shoji paper
    c.rect(wx, winY, winW, winH, KP.glowWarm);
    c.rect(wx + 1, winY + 1, winW - 2, winH - 3, KP.glowMid);
    c.rect(wx + 2, winY + 2, winW - 6, winH - 7, KP.glowHi);

    if (variant % 4 === 0) {
      // Classic shinobi grid
      c.vline(wx + Math.floor(winW / 2), winY, winH, KP.woodSh);
      c.hline(wx, winY + 8, winW, KP.woodSh);
      c.hline(wx, winY + 17, winW, KP.woodSh);
    } else if (variant % 4 === 1) {
      // Triple mullion + upper transom bar
      c.vline(wx + 7, winY, winH, KP.woodSh);
      c.vline(wx + 15, winY, winH, KP.woodSh);
      c.hline(wx, winY + 11, winW, KP.woodSh);
      c.rect(wx, winY, winW, 4, KP.woodDk);
    } else if (variant % 4 === 2) {
      // Circular moon-window shoji
      c.rect(wx, winY, winW, winH, isRight ? KP.wallSh : KP.wallMid);
      c.ellipse(wx + winW / 2, winY + winH / 2, 9, 9, KP.woodDk);
      c.ellipse(wx + winW / 2, winY + winH / 2, 7, 7, KP.glowMid);
      c.ellipse(wx + winW / 2 - 1, winY + winH / 2 - 1, 4, 4, KP.glowHi);
      c.vline(wx + Math.floor(winW / 2), winY + 4, winH - 8, KP.woodSh);
      c.hline(wx + 4, winY + Math.floor(winH / 2), winW - 8, KP.woodSh);
    } else {
      // Arched temple shoji + gold diamond center
      c.vline(wx + Math.floor(winW / 2), winY, winH, KP.woodSh);
      c.hline(wx, winY + Math.floor(winH / 2), winW, KP.woodSh);
      c.rect(wx + Math.floor(winW / 2) - 2, winY + Math.floor(winH / 2) - 2, 5, 5, KP.redMid);
      c.rect(wx + Math.floor(winW / 2) - 1, winY + Math.floor(winH / 2) - 1, 3, 3, KP.goldHi);
    }
  }

  // 4. Variant-specific architectural ornaments (banners, Konoha crest, wind chimes)
  if (variant % 4 === 0 || variant % 4 === 3) {
    for (const side of [-1, 1]) {
      const bx = cx + side * (Math.floor(laneW / 2) + 2);
      c.rect(bx - 3, storyTopY + 10, 6, 22, side < 0 ? KP.redMid : KP.redSh);
      if (side < 0) c.vline(bx - 3, storyTopY + 10, 22, KP.redHi);
      c.rect(bx - 2, storyTopY + 13, 4, 2, KP.goldHi);
      c.rect(bx - 1, storyTopY + 18, 2, 8, KP.goldMid);
    }
  } else if (variant % 4 === 1) {
    // Ornate Konoha crest plaque above doorway
    c.rect(cx - 12, storyTopY + 9, 24, 10, KP.goldSh);
    c.rect(cx - 11, storyTopY + 10, 22, 8, KP.redMid);
    c.hline(cx - 8, storyTopY + 12, 16, KP.goldHi);
    c.hline(cx - 5, storyTopY + 15, 10, KP.goldMid);
  } else {
    // Twin golden wind-bell lanterns flanking doorway
    for (const side of [-1, 1]) {
      const lx = cx + side * 18;
      c.vline(lx, storyTopY + 7, 5, KP.goldSh);
      c.rect(lx - 2, storyTopY + 12, 5, 6, KP.goldMid);
      c.rect(lx - 1, storyTopY + 13, 3, 3, KP.glowHi);
    }
  }

  // 5. Continuous structural pillars (vermilion timber with wood grain & brass collars)
  const pillarXs = [x0 - 2, lx0 - 5, lx0 + laneW + 1, x1 - 4];
  for (let pi = 0; pi < pillarXs.length; pi += 1) {
    const px = pillarXs[pi];
    const isRightSide = pi >= 2;
    c.rect(px, storyTopY, 6, storyH, isRightSide ? KP.redDk : KP.redSh);
    c.rect(px, storyTopY, 3, storyH, isRightSide ? KP.redSh : KP.redMid);
    if (!isRightSide) c.vline(px, storyTopY, storyH, KP.redHi);
    c.rect(px, storyTopY + 8, 6, 2, isRightSide ? KP.goldSh : KP.goldMid);
    c.rect(px, storyBotY - 6, 6, 2, KP.goldSh);
  }

  // 6. Hanging warm paper lanterns under outer eaves
  for (const side of [-1, 1]) {
    const lx = cx + side * (Math.floor(chamberW / 2) + 5);
    const ly = storyTopY + 6;
    c.vline(lx, storyTopY + 2, 4, KP.ink);
    c.rect(lx - 3, ly, 7, 10, KP.redSh);
    c.rect(lx - 2, ly + 1, 5, 8, KP.glowMid);
    c.rect(lx - 1, ly + 2, 2, 4, KP.glowHi);
    c.hline(lx - 2, ly, 5, KP.woodDk);
    c.hline(lx - 2, ly + 9, 5, KP.woodDk);
  }

  // 7. Cantilevered Wooden Balcony / Terrace (Top walkable surface strictly at storyBotY)
  const bx0 = cx - Math.floor(balconyW / 2);
  c.rect(bx0, storyBotY, balconyW, 3, KP.woodHi);
  c.hline(bx0, storyBotY, Math.round(balconyW * 0.65), KP.goldHi);
  c.rect(bx0 + 1, storyBotY + 3, balconyW - 2, 4, KP.redMid);
  c.rect(cx + 12, storyBotY + 3, Math.floor(balconyW / 2) - 13, 4, KP.redSh);
  c.rect(bx0 + 1, storyBotY + 7, balconyW - 2, 2, KP.woodDk);
  for (let kx = bx0 + 8; kx <= bx0 + balconyW - 12; kx += 14) {
    c.rect(kx, storyBotY + 8, 4, 4, kx < cx ? KP.woodMid : KP.woodSh);
    if (kx < cx) c.set(kx, storyBotY + 8, KP.woodHi);
  }
  // Low side railings outside center lane (<= 5px tall, never occludes character feet!)
  const railSpan = Math.floor((balconyW - laneW) / 2) - 4;
  for (const side of [-1, 1]) {
    const rx0 = side < 0 ? bx0 + 2 : bx0 + balconyW - 2 - railSpan;
    c.hline(rx0, storyBotY - 5, railSpan, side < 0 ? KP.redHi : KP.redMid);
    c.hline(rx0, storyBotY - 4, railSpan, KP.redSh);
    for (let px = rx0; px <= rx0 + railSpan - 2; px += 6) {
      c.rect(px, storyBotY - 5, 2, 5, side < 0 ? KP.redMid : KP.redSh);
    }
    const postX = side < 0 ? rx0 : rx0 + railSpan - 3;
    c.rect(postX, storyBotY - 7, 3, 7, side < 0 ? KP.redMid : KP.redSh);
    c.rect(postX, storyBotY - 8, 3, 2, side < 0 ? KP.goldHi : KP.goldMid);
  }

  // 8. Curved Japanese Tiled Roof capping this story
  drawKonohaRoof(c, cx, storyTopY - 18, roofW, 18, false);
}

function drawKonohaBastion(c, cx, baseTopY, baseBotY) {
  for (let y = baseTopY; y <= baseBotY; y += 1) {
    const t = (y - baseTopY) / (baseBotY - baseTopY);
    const halfW = Math.round(92 + t * 28);
    const x0 = cx - halfW;
    const x1 = cx + halfW;
    for (let x = x0; x <= x1; x += 1) {
      const row = Math.floor((y - baseTopY) / 8);
      const localY = (y - baseTopY) % 8;
      const offset = (row % 2) * 9;
      const localX = ((x - x0 + offset) % 18 + 18) % 18;
      const isMortar = localY === 0 || localX === 0;
      const normX = (x - x0) / Math.max(1, x1 - x0);
      let col = normX < 0.55 ? KP.stoneMid : KP.stoneSh;
      if (localY === 1 && localX > 1 && normX < 0.52) col = KP.stoneHi;
      if (localY === 7 || localX === 17 || normX > 0.82) col = KP.stoneDk;
      if (isMortar) col = KP.stoneDk;
      if (y < baseTopY + 8) col = KP.stoneDk;
      c.set(x, y, col);
    }
  }
  // Moss tufts
  for (const [mx, my] of [[cx - 94, baseTopY + 18], [cx - 102, baseTopY + 38], [cx - 82, baseTopY + 56], [cx + 84, baseTopY + 24], [cx + 94, baseTopY + 46]]) {
    c.rect(mx, my, 8, 3, KP.mossSh);
    c.rect(mx + 1, my - 1, 5, 2, KP.mossHi);
  }
  // Arched Shinobi Gatehouse
  const gateW = 48;
  const gateH = 46;
  const gx0 = cx - gateW / 2;
  const gy0 = baseBotY - gateH;
  c.rect(gx0 - 4, gy0 - 4, gateW + 8, gateH + 4, KP.woodDk);
  c.rect(gx0 - 3, gy0 - 3, gateW + 6, gateH + 3, KP.redSh);
  c.rect(gx0 - 3, gy0 - 3, 4, gateH + 3, KP.redMid);
  c.rect(gx0 - 3, gy0 - 3, 1, gateH + 3, KP.redHi);
  c.rect(gx0 + 2, gy0 + 4, gateW - 4, gateH - 4, KP.woodDk);
  c.rect(gx0 + 4, gy0 + 6, (gateW - 10) / 2, gateH - 6, KP.woodMid);
  c.rect(gx0 + 4, gy0 + 6, 2, gateH - 6, KP.woodHi);
  c.rect(cx + 1, gy0 + 6, (gateW - 10) / 2, gateH - 6, KP.woodSh);
  for (let sy = gy0 + 10; sy < baseBotY - 4; sy += 9) {
    c.hline(gx0 + 4, sy, gateW - 8, KP.woodDk);
    c.set(gx0 + 8, sy + 1, KP.goldMid);
    c.set(cx + 12, sy + 1, KP.goldSh);
  }
  c.rect(cx - 5, gy0 + 25, 3, 3, KP.goldHi);
  c.rect(cx + 3, gy0 + 25, 3, 3, KP.goldMid);
  c.rect(gx0 - 6, gy0 - 6, gateW + 12, 6, KP.tileMid);
  c.hline(gx0 - 6, gy0 - 6, Math.round((gateW + 12) * 0.65), KP.tileHi);
  c.rect(cx - 8, gy0 - 2, 16, 7, KP.goldSh);
  c.rect(cx - 7, gy0 - 1, 14, 5, KP.goldMid);
  c.rect(cx - 5, gy0, 10, 3, KP.redMid);
  c.hline(cx - 3, gy0 + 1, 6, KP.goldHi);

  // Twin Stone Lanterns
  for (const side of [-1, 1]) {
    const lx = cx + side * 48;
    const ly = baseBotY - 22;
    c.rect(lx - 4, ly + 18, 9, 4, KP.stoneMid);
    c.rect(lx - 2, ly + 10, 5, 8, KP.stoneSh);
    c.rect(lx - 4, ly + 3, 9, 7, KP.stoneMid);
    c.rect(lx - 2, ly + 4, 5, 5, KP.glowMid);
    c.rect(lx - 1, ly + 5, 2, 3, KP.glowHi);
    c.rect(lx - 6, ly, 13, 3, KP.tileMid);
    c.hline(lx - 5, ly, 11, KP.tileHi);
    c.rect(lx - 2, ly - 2, 5, 2, KP.tileSh);
  }

  // Wide architectural stone retaining plinth + foundation buttress columns + stepped plaza
  c.rect(cx - 34, baseBotY - 3, 68, 3, KP.stoneHi);
  c.rect(cx - 42, baseBotY, 84, 5, KP.stoneMid);
  // Flanking stone foundation buttress piers anchoring bastion into the ground
  for (const side of [-1, 1]) {
    const px = side < 0 ? cx - 122 : cx + 106;
    c.rect(px, baseBotY - 12, 16, 18, side < 0 ? KP.stoneMid : KP.stoneSh);
    c.hline(px, baseBotY - 12, 16, KP.stoneHi);
    c.rect(px + 2, baseBotY - 9, 12, 12, side < 0 ? KP.stoneHi : KP.stoneMid);
    c.rect(px, baseBotY + 3, 16, 4, KP.stoneDk);
  }
  // Stepped stone foundation apron + ground contact shadow (integrates tower into plaza)
  c.rect(cx - 128, baseBotY + 3, 256, 7, KP.stoneSh);
  c.hline(cx - 128, baseBotY + 3, 256, KP.stoneHi);
  c.rect(cx - 130, baseBotY + 10, 260, 7, KP.stoneDk);
  c.hline(cx - 130, baseBotY + 10, 260, KP.stoneMid);
  // Perspective mortar joints on foundation apron
  for (let mx = cx - 114; mx <= cx + 114; mx += 19) {
    c.vline(mx, baseBotY + 4, 6, KP.stoneDk);
    c.vline(mx + 9, baseBotY + 11, 5, KP.ink);
  }
  c.ellipse(cx, baseBotY + 18, 126, 4, KP.ink);
}

/* ============================================================================
   1. ATALAYA KONOHA — 7-FLOOR CLASSIC MONUMENT (264 x 668 native)
   ============================================================================ */
function buildKonohaTower7F() {
  const W = 264;
  const H = 668;
  const cx = W / 2; // 132
  const c = new PixelCanvas(W, H);

  const floor1FeetY = 576; // Base bastion sits 576..646, foundation plinth 646..665

  const floors = Array.from({ length: 7 }, (_, idx) => {
    const level = idx + 1;
    const feetY = floor1FeetY - idx * FLOOR_STEP;
    const chamberW = 164 - idx * 7; // 164 -> 122
    const roofW = chamberW + 44;
    const balconyW = chamberW + 20;
    return { level, feetY, chamberW, roofW, balconyW, variant: idx % 4 };
  });

  // Base Bastion
  drawKonohaBastion(c, cx, floor1FeetY, 646);

  // 7 Continuous Stories
  for (const f of floors) {
    drawKonohaStory(c, cx, f.feetY, f.chamberW, f.roofW, f.balconyW, f.variant);
  }

  // Summit Watchtower Crown above Floor 7 (Floor 7 roof top is at 576 - 6*76 - 58 - 18 = 44)
  const topRoofTopY = floors[6].feetY - 58 - 18;
  c.rect(cx - 26, topRoofTopY - 12, 52, 14, KP.redSh);
  c.rect(cx - 24, topRoofTopY - 12, 48, 12, KP.wallLane);
  c.rect(cx - 10, topRoofTopY - 10, 20, 8, KP.glowMid);
  c.rect(cx - 8, topRoofTopY - 9, 16, 6, KP.glowHi);
  c.vline(cx, topRoofTopY - 10, 8, KP.woodSh);

  drawKonohaRoof(c, cx, topRoofTopY - 26, 118, 18, true);

  // Ornate Konoha Leaf-Spiral Gold Crest & Spire Finial
  const spireY = topRoofTopY - 26;
  c.rect(cx - 10, spireY - 8, 20, 10, KP.redMid);
  c.rect(cx - 8, spireY - 7, 16, 8, KP.goldMid);
  c.rect(cx - 6, spireY - 6, 12, 6, KP.redSh);
  c.hline(cx - 4, spireY - 4, 8, KP.goldHi);
  c.vline(cx + 3, spireY - 4, 3, KP.goldHi);
  c.hline(cx - 2, spireY - 2, 5, KP.goldHi);
  c.rect(cx - 3, spireY - 14, 6, 6, KP.goldMid);
  c.rect(cx - 2, spireY - 18, 4, 4, KP.goldHi);
  c.rect(cx - 1, Math.max(2, spireY - 22), 2, 6, KP.goldHi);

  c.outline(KP.ink);

  return {
    canvas: c,
    anchors: {
      width: W,
      height: H,
      axisX: cx,
      floorStep: FLOOR_STEP,
      floorStride: FLOOR_STEP,
      detailFocalY: 380,
      floors: floors.map((f) => ({
        level: f.level,
        feetY: f.feetY, // Exact top pixel of walkable balcony deck!
        laneWidth: Math.round(f.chamberW * 0.44),
        balconyWidth: f.balconyW,
      })),
    },
  };
}

/* ============================================================================
   1B. ATALAYA KONOHA — INFINITE MODULAR KIT (Base + 4 Seamless 76px Modules)
   ============================================================================ */
function buildKonohaInfiniteKit() {
  const W = 264;
  const cx = W / 2;

  // Base piece (264 x 100)
  const baseCanvas = new PixelCanvas(W, 100);
  drawKonohaBastion(baseCanvas, cx, 8, 78);
  baseCanvas.outline(KP.ink);

  // 4 distinct seamless FLOOR_STEP-tall floor modules (no summit cap — stacks infinitely!)
  const modules = [];
  for (let v = 0; v < 4; v += 1) {
    const mod = new PixelCanvas(W, 88);
    const widths = [148, 144, 152, 146];
    const cw = widths[v];
    drawKonohaStory(mod, cx, FLOOR_STEP, cw, cw + 44, cw + 20, v);
    mod.outline(KP.ink);
    modules.push({ variant: v, canvas: mod, width: W, height: 88, stride: FLOOR_STEP, feetY: FLOOR_STEP });
  }

  return { baseCanvas, modules };
}

/* ============================================================================
   2. MÁSTIL SUNNY — 7-FLOOR CLASSIC MONUMENT (264 x 668 native, waterline foam!)
   ============================================================================ */
function buildSunnyTower7F() {
  const W = 264;
  const H = 668;
  const cx = W / 2;
  const c = new PixelCanvas(W, H);

  const P = {
    ink: hex('#080B16'),
    selSail: hex('#48526E'), // Soft blue-slate sel-out for cream sails!
    oakHi: hex('#E6AC6A'),
    oakMid: hex('#B5743C'),
    oakSh: hex('#7B4828'),
    oakDk: hex('#46261B'),
    redHi: hex('#EC5A50'),
    redMid: hex('#B82E32'),
    redSh: hex('#741C28'),
    redDk: hex('#4A121D'),
    sailHi: hex('#FFFDF4'),
    sailMid: hex('#ECE2CC'),
    sailSh: hex('#B8B6C4'),
    sailDk: hex('#7E829C'),
    ironHi: hex('#96A4BC'),
    ironMid: hex('#56627A'),
    ironDk: hex('#283044'),
    goldHi: hex('#FFF0A8'),
    goldMid: hex('#F2B83C'),
    goldSh: hex('#A66C1E'),
    ropeHi: hex('#D8B986'),
    ropeSh: hex('#8B6B46'),
    glowHi: hex('#FFF6CC'),
    glowMid: hex('#F7C866'),
    foamHi: hex('#F2FBFF'),
    foamMid: hex('#8ECAE6'),
    seaRefl: hex('#224B78'),
  };

  const floor1FeetY = 576;
  const decks = Array.from({ length: 7 }, (_, idx) => {
    const level = idx + 1;
    const feetY = floor1FeetY - idx * FLOOR_STEP;
    const deckW = 176 - idx * 10; // 176 -> 116
    const sailW = level === 1 ? 0 : 210 - idx * 13;
    return { level, feetY, deckW, sailW };
  });

  const mastTopY = 54;
  const hullTopY = floor1FeetY + 2;

  // 1. Diagonal Rope Shrouds & Ratlines
  for (const side of [-1, 1]) {
    c.line(cx + side * 12, mastTopY + 12, cx + side * 92, hullTopY, P.ropeSh);
    c.line(cx + side * 11, mastTopY + 12, cx + side * 91, hullTopY, P.ropeHi);
    c.line(cx + side * 10, mastTopY + 14, cx + side * 62, hullTopY, P.ropeSh);
    for (let ry = mastTopY + 30; ry < hullTopY - 8; ry += 11) {
      const t = (ry - mastTopY) / (hullTopY - mastTopY);
      const xIn = Math.round(cx + side * (10 + t * 52));
      const xOut = Math.round(cx + side * (12 + t * 80));
      c.hline(Math.min(xIn, xOut), ry, Math.abs(xOut - xIn) + 1, P.ropeSh);
    }
  }

  // 2. Massive Continuous Central Timber Mainmast (darkened slightly behind character head for Luffy hat contrast!)
  for (let y = 34; y <= hullTopY + 6; y += 1) {
    const t = (y - 34) / (hullTopY - 34);
    const halfW = Math.round(9 + t * 9);
    c.hline(cx - halfW, y, halfW * 2, P.oakMid);
    c.hline(cx - halfW, y, Math.max(3, Math.round(halfW * 0.35)), P.oakHi);
    c.hline(cx + Math.round(halfW * 0.1), y, Math.round(halfW * 0.9), P.oakSh);
    c.hline(cx + halfW - 3, y, 3, P.oakDk);
    if (y % 7 < 4) c.set(cx - 2, y, P.oakSh);
    if (y % 9 < 5) c.set(cx + 4, y, P.oakDk);
  }
  for (let by = 82; by < hullTopY; by += 38) {
    const t = (by - 34) / (hullTopY - 34);
    const halfW = Math.round(9 + t * 9) + 1;
    c.rect(cx - halfW, by, halfW * 2, 5, P.ironMid);
    c.hline(cx - halfW, by, halfW, P.ironHi);
    c.hline(cx - halfW, by + 4, halfW * 2, P.ironDk);
  }

  // 3. Seven Tiered Crow's-Nest Decks + Billowing Cream Sails (58px clear headroom above each deck!)
  for (const d of decks) {
    const y = d.feetY;

    // Dark recessed mast-backing band right behind the character lane so Luffy's yellow straw hat pops cleanly!
    c.rect(cx - 16, y - 44, 32, 44, P.oakDk);
    c.rect(cx - 14, y - 44, 28, 44, P.oakSh);

    if (d.sailW > 0) {
      // Positioned strictly above the 58px character headroom zone!
      const yardY = y - 58;
      const sailH = 22;
      const sw = d.sailW;
      for (let sy = 0; sy < sailH; sy += 1) {
        const u = sy / (sailH - 1);
        const bulge = Math.round(Math.sin(u * Math.PI) * 9);
        const halfS = Math.floor(sw / 2) + bulge;
        const py = yardY + 4 + sy;
        for (let sx = cx - halfS; sx <= cx + halfS; sx += 1) {
          const distC = Math.abs(sx - cx);
          if (u > 0.78 && distC < 26 && sy > sailH - 5 + Math.floor(distC / 8)) continue;
          const nx = (sx - (cx - halfS)) / (halfS * 2);
          const fold = Math.sin(nx * Math.PI * 5 + d.level) * 0.08;
          const shade = nx * 0.62 + u * 0.48 + fold;
          let col = P.sailHi;
          if (shade > 0.30) col = P.sailMid;
          if (shade > 0.60) col = P.sailSh;
          if (shade > 0.82) col = P.sailDk;
          if (sy <= 1) col = P.ropeSh;
          else if (distC === 20 || distC === 44 || distC === 68) col = shade > 0.5 ? P.sailDk : P.sailSh;
          c.set(sx, py, col);
        }
      }
      c.rect(cx - sw / 2 - 6, yardY, sw + 12, 5, P.oakMid);
      c.hline(cx - sw / 2 - 6, yardY, Math.round((sw + 12) * 0.6), P.oakHi);
      c.hline(cx - sw / 2 - 6, yardY + 4, sw + 12, P.oakDk);
      c.rect(cx - sw / 2 - 8, yardY, 3, 5, P.goldMid);
      c.rect(cx + sw / 2 + 5, yardY, 3, 5, P.goldSh);
    }

    // Walkable Wooden Crow's-Nest Platform (Top deck strictly at d.feetY)
    const dx0 = cx - Math.floor(d.deckW / 2);
    c.rect(dx0, y, d.deckW, 3, P.oakHi);
    c.hline(dx0, y, Math.round(d.deckW * 0.62), P.goldHi);
    c.rect(dx0 + 2, y + 3, d.deckW - 4, 5, P.redMid);
    c.rect(cx + 10, y + 3, Math.floor(d.deckW / 2) - 12, 5, P.redSh);
    c.rect(dx0 + 4, y + 8, d.deckW - 8, 4, P.oakSh);
    c.hline(dx0 + 4, y + 12, d.deckW - 8, P.oakDk);

    // Support struts
    c.line(dx0 + 12, y + 12, cx - 14, y + 26, P.oakDk);
    c.line(dx0 + 13, y + 12, cx - 13, y + 26, P.oakMid);
    c.line(dx0 + d.deckW - 12, y + 12, cx + 14, y + 26, P.oakDk);
    c.line(dx0 + d.deckW - 13, y + 12, cx + 13, y + 26, P.oakSh);

    // Side railings, barrels & brass lanterns (clear of center lane!)
    const sideW = Math.floor((d.deckW - 64) / 2);
    for (const side of [-1, 1]) {
      const rx0 = side < 0 ? dx0 + 2 : dx0 + d.deckW - 2 - sideW;
      c.hline(rx0, y - 5, sideW, side < 0 ? P.oakHi : P.oakMid);
      for (let px = rx0; px <= rx0 + sideW - 2; px += 6) {
        c.rect(px, y - 5, 2, 5, side < 0 ? P.oakMid : P.oakSh);
      }
      if (d.level % 2 === 1 && sideW >= 18) {
        const bx = side < 0 ? rx0 + 4 : rx0 + sideW - 12;
        c.rect(bx, y - 11, 8, 10, P.oakSh);
        c.rect(bx + 1, y - 10, 4, 8, P.oakMid);
        c.hline(bx, y - 9, 8, P.ironMid);
        c.hline(bx, y - 4, 8, P.ironDk);
      }
      const lx = side < 0 ? dx0 + 1 : dx0 + d.deckW - 5;
      c.rect(lx, y + 10, 5, 7, P.ironDk);
      c.rect(lx + 1, y + 11, 3, 5, P.glowMid);
      c.set(lx + 1, y + 12, P.glowHi);
    }
  }

  // 4. Curved Wooden Galleon Ship Hull Base (top-left shaded!)
  for (let y = hullTopY; y <= 646; y += 1) {
    const t = (y - hullTopY) / (646 - hullTopY);
    const halfW = Math.round(104 - Math.pow(t, 1.45) * 44);
    const x0 = cx - halfW;
    const x1 = cx + halfW;
    for (let x = x0; x <= x1; x += 1) {
      const normX = (x - x0) / Math.max(1, x1 - x0);
      const plankRow = (y - hullTopY) % 8;
      let col = normX < 0.52 ? P.oakMid : P.oakSh;
      if (plankRow === 1 && normX < 0.48) col = P.oakHi;
      if (plankRow === 0 || normX > 0.82) col = P.oakDk;
      if (y < hullTopY + 8) col = normX < 0.52 ? P.redHi : normX < 0.78 ? P.redMid : P.redSh;
      if (y === hullTopY + 8 || y === hullTopY + 9) col = normX < 0.6 ? P.goldMid : P.goldSh;
      if (y > 634) col = P.oakDk;
      c.set(x, y, col);
    }
  }
  // Brass Portholes
  for (const side of [-1, 1]) {
    for (const dx of [40, 68]) {
      const px = cx + side * dx;
      const py = 604;
      c.ellipse(px, py, 7, 7, P.goldSh);
      c.ellipse(px, py, 6, 6, side < 0 ? P.goldMid : P.goldSh);
      c.ellipse(px, py, 4, 4, P.ironDk);
      c.set(px - 2, py - 2, P.glowHi);
    }
  }
  // Detailed Sunny Lion-Sun Figurehead Medallion
  const sunY = 612;
  for (let a = 0; a < 12; a += 1) {
    const ang = (a / 12) * Math.PI * 2;
    const rx = Math.round(cx + Math.cos(ang) * 19);
    const ry = Math.round(sunY + Math.sin(ang) * 19);
    c.ellipse(rx, ry, 5, 5, a % 2 === 0 ? P.redSh : P.goldSh);
    c.ellipse(rx - 1, ry - 1, 4, 4, a % 2 === 0 ? P.redMid : P.goldMid);
    c.ellipse(rx - 2, ry - 2, 2, 2, a % 2 === 0 ? P.redHi : P.goldHi);
  }
  c.ellipse(cx, sunY, 15, 15, P.goldSh);
  c.ellipse(cx - 1, sunY - 1, 13, 13, P.goldMid);
  c.ellipse(cx - 3, sunY - 3, 9, 9, P.goldHi);
  // Expressive lion cheeks, eyes, snout & grin
  c.ellipse(cx - 4, sunY + 3, 4, 3, P.sailHi);
  c.ellipse(cx + 4, sunY + 3, 4, 3, P.sailMid);
  c.rect(cx - 6, sunY - 4, 3, 4, P.ink);
  c.set(cx - 6, sunY - 4, P.sailHi);
  c.rect(cx + 3, sunY - 4, 3, 4, P.ink);
  c.set(cx + 3, sunY - 4, P.sailHi);
  c.rect(cx - 2, sunY, 4, 3, P.oakDk);
  c.hline(cx - 5, sunY + 6, 10, P.oakDk);

  // 5. Waterline Sea-Foam Waves & Reflection Integrating Hull into Ocean!
  for (let x = cx - 96; x <= cx + 96; x += 1) {
    const dist = Math.abs(x - cx);
    const wave = Math.round(Math.sin(x * 0.14) * 2);
    const wy = 645 + wave;
    if (dist < 88) {
      c.rect(x, wy, 1, 3, P.foamMid);
      if (dist < 76 && (x % 3 !== 0)) c.set(x, wy, P.foamHi);
      c.rect(x, wy + 3, 1, 5, P.seaRefl);
    }
  }
  // Extra foam crests at bow & flanks
  for (const fx of [cx - 72, cx - 36, cx + 10, cx + 54]) {
    c.hline(fx, 643, 16, P.foamHi);
    c.hline(fx + 3, 646, 12, P.foamMid);
  }

  // 6. Summit Crow's-Nest Lookout & Waving Crimson Pennant (above Floor 7!)
  const topY = decks[6].feetY - 64;
  c.rect(cx - 24, topY - 12, 48, 16, P.oakSh);
  c.rect(cx - 22, topY - 12, 22, 14, P.oakMid);
  c.hline(cx - 26, topY - 14, 52, P.goldHi);
  c.rect(cx - 26, topY - 13, 52, 3, P.redMid);
  c.rect(cx - 2, Math.max(8, topY - 46), 4, 34, P.goldMid);
  c.vline(cx - 2, Math.max(8, topY - 46), 34, P.goldHi);
  c.ellipse(cx, Math.max(8, topY - 46), 4, 4, P.goldHi);
  const flagTop = Math.max(12, topY - 42);
  for (let fx = 0; fx < 46; fx += 1) {
    const wave = Math.round(Math.sin(fx * 0.16) * 2.5);
    const fh = Math.max(4, Math.round(16 - fx * 0.24));
    const fy = flagTop + wave;
    c.vline(cx + 2 + fx, fy, fh, fx < 22 ? P.redHi : P.redMid);
    c.set(cx + 2 + fx, fy + fh - 1, P.redSh);
  }
  c.rect(cx + 12, flagTop + 4, 6, 5, P.goldHi);

  // Selective outline: dark ink on timber/hull, soft blue-slate sel-out on bright cream sails!
  c.outline(P.ink, P.selSail);

  return {
    canvas: c,
    anchors: {
      width: W,
      height: H,
      axisX: cx,
      floorStep: FLOOR_STEP,
      floorStride: FLOOR_STEP,
      detailFocalY: 420,
      floors: decks.map((d) => ({
        level: d.level,
        feetY: d.feetY,
        laneWidth: 60,
        balconyWidth: d.deckW,
      })),
    },
  };
}

/* ============================================================================
   3. REFINED KONOHA BACKDROP (Short Clean Dither + Rich Village Silhouettes)
   ============================================================================ */
function buildKonohaBackdrop() {
  const W = 480;
  const H = 270;
  const c = new PixelCanvas(W, H);

  const S = {
    sky0: hex('#161B36'),
    sky1: hex('#23284F'),
    sky2: hex('#3A3363'),
    sky3: hex('#663D69'),
    sky4: hex('#A65162'),
    sky5: hex('#DA7A5A'),
    sky6: hex('#F2B26B'),
    sky7: hex('#FCE09B'),
    star: hex('#FFFDF7'),
    starGold: hex('#FCE6A6'),
    cloudHi: hex('#F6C284'),
    cloudMid: hex('#B8626B'),
    cloudSh: hex('#53375E'),
    farMtn: hex('#363159'),
    farMtnLit: hex('#5D4976'),
    cliffMid: hex('#262646'),
    cliffLit: hex('#4B3D63'),
    pineDk: hex('#152233'),
    pineMid: hex('#223B45'),
    pineLit: hex('#3B625B'),
    roofDk: hex('#181E34'),
    roofMid: hex('#2D3654'),
    roofLit: hex('#615878'),
    glow: hex('#F7C866'),
    glowHi: hex('#FFF6CC'),
    groundHi: hex('#5D6782'),
    groundMid: hex('#3B435D'),
    groundDk: hex('#1D2236'),
    ink: hex('#080B16'),
    petalHi: hex('#FFB8D0'),
    petalMid: hex('#E27BA4'),
  };

  // Clean short 4px dither seams (eliminates noisy wide 50/50 checkerboard!)
  const bands = [
    [0, 28, S.sky0, S.sky1],
    [28, 56, S.sky1, S.sky2],
    [56, 86, S.sky2, S.sky3],
    [86, 116, S.sky3, S.sky4],
    [116, 146, S.sky4, S.sky5],
    [146, 174, S.sky5, S.sky6],
    [174, 202, S.sky6, S.sky7],
  ];
  for (const [y0, y1, colA, colB] of bands) {
    const h = y1 - y0;
    c.rect(0, y0, W, h - 4, colA);
    c.ditherBand(0, y1 - 4, W, 4, colA, colB, 0.5);
  }
  c.rect(0, 202, W, 68, S.sky7);

  for (let i = 0; i < 32; i += 1) {
    const seed = (i + 7) * 7919;
    const sx = (seed * 19) % W;
    const sy = 6 + ((seed * 13) % 68);
    c.set(sx, sy, i % 4 === 0 ? S.starGold : S.star);
  }

  // Organic multi-puff sunlit clouds
  const cloudClusters = [
    [34, 64, [[-18, 2, 16, 6], [-4, -3, 20, 8], [14, 0, 18, 7], [28, 3, 12, 5]]],
    [152, 46, [[-14, 2, 14, 5], [0, -2, 18, 7], [16, 1, 14, 5]]],
    [340, 56, [[-22, 3, 18, 6], [-6, -3, 22, 9], [14, -1, 18, 7], [30, 3, 14, 5]]],
    [418, 88, [[-16, 2, 16, 5], [2, -2, 18, 6], [16, 2, 14, 5]]],
  ];
  for (const [cx0, cy0, puffs] of cloudClusters) {
    for (const [ox, oy, rx, ry] of puffs) c.ellipse(cx0 + ox, cy0 + oy + 2, rx, ry, S.cloudSh);
    for (const [ox, oy, rx, ry] of puffs) c.ellipse(cx0 + ox - 1, cy0 + oy, Math.max(4, rx - 1), Math.max(3, ry - 1), S.cloudMid);
    for (const [ox, oy, rx, ry] of puffs) c.ellipse(cx0 + ox - 2, cy0 + oy - 2, Math.max(3, Math.round(rx * 0.7)), Math.max(2, Math.round(ry * 0.5)), S.cloudHi);
    c.hline(cx0 - 34, cy0 + 8, 76, S.cloudSh);
  }

  // Distant Konoha mountains & carved monument cliff silhouette
  for (let x = 0; x < W; x += 1) {
    const ridgeY = 152 - Math.round(Math.sin(x * 0.017) * 18 + Math.cos(x * 0.043) * 8 + Math.sin(x * 0.008) * 12);
    c.vline(x, ridgeY, H - ridgeY, S.farMtn);
    c.vline(x, ridgeY, 3, S.farMtnLit);
  }
  for (let x = 0; x < W; x += 1) {
    const distCenter = Math.abs(x - W / 2);
    const cliffBoost = distCenter > 85 ? Math.min(28, (distCenter - 85) * 0.22) : 0;
    const hillY = 186 - Math.round(cliffBoost + Math.sin(x * 0.032) * 6 + Math.cos(x * 0.07) * 3);
    c.vline(x, hillY, H - hillY, S.cliffMid);
    if (x % 3 !== 0) c.vline(x, hillY, 2, S.cliffLit);
  }

  // Varied organic pine forest clusters
  for (let tx = 4; tx < W; tx += 8) {
    const nearCenter = Math.abs(tx - W / 2) < 74;
    const hash = (tx * 37 + 13) % 19;
    const baseY = nearCenter ? 226 : 210 + (hash % 12);
    const treeH = nearCenter ? 10 + (hash % 6) : 18 + (hash % 18);
    for (let row = 0; row < treeH; row += 1) {
      const tier = row % 6;
      const halfW = Math.max(1, Math.round((row / treeH) * 7) + (tier >= 4 ? 1 : -1));
      const y = baseY - treeH + row;
      c.hline(tx - halfW, y, halfW * 2 + 1, S.pineDk);
      c.hline(tx - halfW, y, Math.max(1, halfW), S.pineMid);
      if (tier === 1) c.set(tx - halfW + 1, y, S.pineLit);
    }
  }

  // Traditional Japanese gabled rooftops with timber framing & warm windows
  const houses = [
    [10, 206, 46, 30], [62, 215, 36, 22], [104, 224, 30, 16],
    [346, 222, 32, 18], [384, 212, 46, 26], [434, 216, 40, 24],
  ];
  for (const [hx, hy, hw, hh] of houses) {
    for (let ry = 0; ry < 11; ry += 1) {
      const spread = Math.round((ry / 10) * (hw / 2 + 7));
      const rx0 = Math.round(hx + hw / 2 - spread);
      c.hline(rx0, hy - 9 + ry, spread * 2, ry < 3 ? S.roofLit : S.roofMid);
      if (ry === 10) c.hline(rx0 - 2, hy + 1, spread * 2 + 4, S.roofLit);
    }
    c.rect(hx, hy + 2, hw, hh, S.roofDk);
    c.vline(hx + 2, hy + 2, hh, S.roofMid);
    c.vline(hx + hw - 3, hy + 2, hh, S.roofMid);
    for (let wx = hx + 6; wx < hx + hw - 8; wx += 10) {
      c.rect(wx, hy + 8, 5, 7, S.glow);
      c.rect(wx, hy + 8, 2, 3, S.glowHi);
    }
  }

  // Foreground Sakura branches
  for (const side of [-1, 1]) {
    const bx = side < 0 ? 0 : W - 1;
    const dir = side < 0 ? 1 : -1;
    c.line(bx, 188, bx + dir * 36, 174, S.ink);
    c.line(bx, 189, bx + dir * 36, 175, S.roofMid);
    for (const [ox, oy, rx, ry] of [[10, 176, 14, 9], [24, 170, 12, 8], [36, 175, 10, 7], [14, 186, 11, 6]]) {
      const px = side < 0 ? ox : W - 1 - ox;
      c.ellipse(px, oy + 2, rx, ry, S.sky4);
      c.ellipse(px - dir, oy, rx - 2, ry - 1, S.petalMid);
      c.ellipse(px - dir * 2, oy - 2, Math.max(3, rx - 5), Math.max(2, ry - 3), S.petalHi);
    }
  }

  // Ground Stone Courtyard Terrace
  const gY = 238;
  c.rect(0, gY, W, H - gY, S.groundMid);
  c.hline(0, gY, W, S.ink);
  c.hline(0, gY + 1, W, S.groundHi);
  for (let y = gY + 7; y < H; y += 7) {
    c.hline(0, y, W, S.groundDk);
    const step = 20 + Math.floor((y - gY) * 0.6);
    for (let x = ((y * 5) % step); x < W; x += step) {
      c.vline(x, y - 6, 6, S.groundDk);
    }
  }
  c.ellipse(W / 2, gY + 16, 86, 7, S.groundDk);

  return c;
}

/* ============================================================================
   4. REFINED SUNNY GRAND-LINE OCEAN BACKDROP (Organic Waves, Clean Dither)
   ============================================================================ */
function buildSunnyBackdrop() {
  const W = 480;
  const H = 270;
  const c = new PixelCanvas(W, H);

  const S = {
    sky0: hex('#112242'),
    sky1: hex('#1C3A68'),
    sky2: hex('#2C5D8A'),
    sky3: hex('#5685A6'),
    sky4: hex('#C98A6B'),
    sky5: hex('#F4C37A'),
    seaDk: hex('#102340'),
    seaMid: hex('#1B3C68'),
    seaLit: hex('#346998'),
    foam: hex('#8ECAE6'),
    glint: hex('#FCE6A6'),
    island: hex('#1B2C42'),
    islandLit: hex('#334D63'),
    cloudHi: hex('#FFF4D6'),
    cloudSh: hex('#8EA6C2'),
  };

  const bands = [
    [0, 36, S.sky0, S.sky1],
    [36, 74, S.sky1, S.sky2],
    [74, 114, S.sky2, S.sky3],
    [114, 148, S.sky3, S.sky4],
    [148, 178, S.sky4, S.sky5],
  ];
  for (const [y0, y1, a, b] of bands) {
    c.rect(0, y0, W, y1 - y0 - 4, a);
    c.ditherBand(0, y1 - 4, W, 4, a, b, 0.5);
  }

  for (const [cx0, cy0] of [[68, 56], [356, 48], [148, 98]]) {
    for (const [ox, oy, rx, ry] of [[-18, 2, 16, 5], [0, -3, 20, 8], [18, 1, 16, 6]]) {
      c.ellipse(cx0 + ox, cy0 + oy + 2, rx, ry, S.cloudSh);
      c.ellipse(cx0 + ox - 1, cy0 + oy - 1, rx - 2, ry - 1, S.cloudHi);
    }
  }

  for (let x = 0; x < 120; x += 1) {
    const t = x / 120;
    const ih = Math.max(0, Math.round(Math.sin(t * Math.PI) * 28 + Math.sin(x * 0.14) * 5));
    if (ih > 0) {
      c.vline(x, 178 - ih, ih, S.island);
      if (x < 70) c.vline(x, 178 - ih, Math.min(4, ih), S.islandLit);
    }
  }
  for (let x = 350; x < W; x += 1) {
    const t = (x - 350) / (W - 350);
    const ih = Math.max(0, Math.round(Math.sin(t * Math.PI) * 32 + Math.cos(x * 0.12) * 6));
    if (ih > 0) {
      c.vline(x, 178 - ih, ih, S.island);
      if (x < 425) c.vline(x, 178 - ih, Math.min(4, ih), S.islandLit);
    }
  }

  // Organic deep ocean all the way to bottom (no harsh artificial brown dock cutting across the sea!)
  const seaY = 178;
  c.rect(0, seaY, W, 24, S.seaLit);
  c.ditherBand(0, seaY + 24, W, 5, S.seaLit, S.seaMid, 0.5);
  c.rect(0, seaY + 29, W, 32, S.seaMid);
  c.ditherBand(0, seaY + 61, W, 5, S.seaMid, S.seaDk, 0.5);
  c.rect(0, seaY + 66, W, H - (seaY + 66), S.seaDk);

  // Organic curved wave crests & warm sunset reflection glints
  for (let wy = seaY + 5; wy < H - 4; wy += 7) {
    const step = 24 + Math.floor((wy - seaY) * 0.35);
    for (let wx = (wy * 19) % step; wx < W; wx += step) {
      const len = 7 + ((wx + wy) % 10);
      const isHorizon = wy < seaY + 28;
      c.hline(wx, wy, len, isHorizon ? S.glint : wy < seaY + 56 ? S.foam : S.seaLit);
      if (len > 11) c.hline(wx + 2, wy - 1, len - 4, isHorizon ? S.glint : S.seaLit);
    }
  }

  return c;
}

function main() {
  const baseDir = import.meta.dirname;
  fs.mkdirSync(path.join(baseDir, 'konoha/assets'), { recursive: true });
  fs.mkdirSync(path.join(baseDir, 'sunny/assets'), { recursive: true });

  const konoha = buildKonohaTower7F();
  const konohaInf = buildKonohaInfiniteKit();
  const konohaBg = buildKonohaBackdrop();
  const sunny = buildSunnyTower7F();
  const sunnyBg = buildSunnyBackdrop();

  fs.writeFileSync(path.join(baseDir, 'konoha/assets/konoha_tower.png'), encodePng(konoha.canvas.w, konoha.canvas.h, konoha.canvas.rgba));
  fs.writeFileSync(path.join(baseDir, 'konoha/assets/konoha_backdrop.png'), encodePng(konohaBg.w, konohaBg.h, konohaBg.rgba));
  fs.writeFileSync(path.join(baseDir, 'konoha/assets/konoha_inf_base.png'), encodePng(konohaInf.baseCanvas.w, konohaInf.baseCanvas.h, konohaInf.baseCanvas.rgba));
  for (const m of konohaInf.modules) {
    fs.writeFileSync(path.join(baseDir, `konoha/assets/konoha_inf_mod_${m.variant}.png`), encodePng(m.canvas.w, m.canvas.h, m.canvas.rgba));
  }
  fs.writeFileSync(path.join(baseDir, 'sunny/assets/sunny_tower.png'), encodePng(sunny.canvas.w, sunny.canvas.h, sunny.canvas.rgba));
  fs.writeFileSync(path.join(baseDir, 'sunny/assets/sunny_backdrop.png'), encodePng(sunnyBg.w, sunnyBg.h, sunnyBg.rgba));

  const qa = [
    konoha.canvas.audit('konoha_tower.png (7F)'),
    konohaBg.audit('konoha_backdrop.png'),
    konohaInf.baseCanvas.audit('konoha_inf_base.png'),
    ...konohaInf.modules.map((m) => m.canvas.audit(`konoha_inf_mod_${m.variant}.png`)),
    sunny.canvas.audit('sunny_tower.png (7F)'),
    sunnyBg.audit('sunny_backdrop.png'),
  ];

  // Explicit geometric assertion: exactly 7 valid landing floors in Classic for both towers!
  if (konoha.anchors.floors.length !== 7 || sunny.anchors.floors.length !== 7) {
    throw new Error('Classic towers MUST have exactly 7 valid landing floors!');
  }

  fs.writeFileSync(
    path.join(baseDir, 'qa_report.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        classicFloorCountVerified: { konoha: konoha.anchors.floors.length, sunny: sunny.anchors.floors.length },
        infiniteModulesCount: konohaInf.modules.length,
        reports: qa,
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(
    path.join(baseDir, 'anchors.json'),
    JSON.stringify(
      {
        floorStep: FLOOR_STEP,
        konoha: konoha.anchors,
        konohaInfinite: {
          width: 264,
          axisX: 132,
          baseHeight: 100,
          moduleHeight: 88,
          floorStep: FLOOR_STEP,
          floorStride: FLOOR_STEP,
          moduleCount: konohaInf.modules.length,
        },
        sunny: sunny.anchors,
      },
      null,
      2
    ),
    'utf8'
  );

  console.log('T1.1 QA Report:', JSON.stringify(qa, null, 2));
}

main();
