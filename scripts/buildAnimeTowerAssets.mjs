#!/usr/bin/env node
/**
 * T3.1 — ANIME TOWER General Monumental 16-Bit Pixel-Art Asset Builder
 *
 * Produces the official representative tower of ANIME TOWER ("Anime Tower" —
 * Grand Celestial Citadel, original non-franchise architecture) in strict
 * compliance with `.agents/skills/anime-tower-art-direction/SKILL.md`:
 *
 * - `src/assets/towers/anime_tower.png`     (264 x 668, 7 exact playable floors)
 *   CLASSIC_FLOOR_FEET_Y = [576, 500, 424, 348, 272, 196, 120]
 * - `src/assets/towers/anime_inf_base.png`  (264 x 100, grounded gatehouse base)
 * - `src/assets/towers/anime_inf_mod_0.png` (264 x 88, seamless infinite module 0)
 * - `src/assets/towers/anime_inf_mod_1.png` (264 x 88, seamless infinite module 1)
 * - `src/assets/towers/anime_inf_mod_2.png` (264 x 88, seamless infinite module 2)
 * - `src/assets/towers/anime_inf_mod_3.png` (264 x 88, seamless infinite module 3)
 *
 * Hard guarantees:
 * - FLOOR_STEP = 76 px exact across Classic & Infinite
 * - Binary RGBA transparency (0 or 255 only, zero semi-transparent pixels)
 * - Hue-shifted 16-bit palette (<= 48 unique colors), crisp 1px #080B16 outline
 * - High-contrast recessed central climbing lane for Chibi JRPG V3.1 sprites
 * - Reuses the existing main menu backdrop (no duplicate backdrop generated)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const FLOOR_STEP = 76;
const TOWER_W = 264;
const CLASSIC_H = 668;
const CLASSIC_FLOOR_1_FEET_Y = 576;
const INF_BASE_H = 100;
const INF_MOD_H = 88;

/* ============================================================================
   SELF-CONTAINED PNG ENCODER (RGBA, binary alpha, zero external deps)
   ============================================================================ */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter: None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOff + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ============================================================================
   PIXEL CANVAS PRIMITIVES
   ============================================================================ */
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
      this.rgba[o] = 0;
      this.rgba[o + 1] = 0;
      this.rgba[o + 2] = 0;
      this.rgba[o + 3] = 0;
      return;
    }
    this.rgba[o] = col[0];
    this.rgba[o + 1] = col[1];
    this.rgba[o + 2] = col[2];
    this.rgba[o + 3] = 255;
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
  hline(x, y, len, col) {
    this.rect(x, y, len, 1, col);
  }
  vline(x, y, len, col) {
    this.rect(x, y, 1, len, col);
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
  outline(col) {
    const copy = new Uint8Array(this.rgba);
    const isOpaque = (x, y) => {
      if (x < 0 || x >= this.w || y < 0 || y >= this.h) return false;
      return copy[(y * this.w + x) * 4 + 3] === 255;
    };
    for (let y = 0; y < this.h; y += 1) {
      for (let x = 0; x < this.w; x += 1) {
        if (isOpaque(x, y)) continue;
        if (
          isOpaque(x - 1, y) ||
          isOpaque(x + 1, y) ||
          isOpaque(x, y - 1) ||
          isOpaque(x, y + 1)
        ) {
          this.set(x, y, col);
        }
      }
    }
  }
  audit(name) {
    let semi = 0;
    let opaque = 0;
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
      pass: semi === 0 && colors.size <= 48 && opaque > 0,
    };
  }
}

/* ============================================================================
   ANIME TOWER — CELESTIAL CITADEL HUE-SHIFTED 16-BIT PALETTE
   Harmonizes with the starlit indigo/gold/turquoise title backdrop while
   providing crisp silhouette separation and high-contrast climbing lane.
   ============================================================================ */
const AP = {
  ink: hex('#080B16'),

  // Nocturnal moonlit stone ramp harmonized with pixel_bg_title (cool silver-slate -> deep indigo-mauve)
  stoneHi: hex('#8699B8'),
  stoneMid: hex('#516182'),
  stoneSh: hex('#323E5C'),
  stoneDk: hex('#1D253B'),
  stoneAbyss: hex('#111728'),

  // Moonlit slate-indigo cornices & spire ramp (less saturated, deeper nocturnal depth)
  eaveHi: hex('#4A5D8C'),
  eaveMid: hex('#2C3A63'),
  eaveSh: hex('#1C2545'),
  eaveDk: hex('#10162C'),

  // Moonlit parchment-stone walkable deck rim (crisp floor readability without harsh white cutout)
  ivoryHi: hex('#DFD5BE'),
  ivoryMid: hex('#B5A990'),
  ivorySh: hex('#7B715F'),

  // Recessed central climbing lane (calm dark starlit slate for Chibi V3.1 pop)
  laneHi: hex('#232D48'),
  laneMid: hex('#182036'),
  laneSh: hex('#111729'),
  laneDk: hex('#0B0F1D'),

  // Tempered antique-moonlight gold trim (rich without glowing unnaturally against night sky)
  goldHi: hex('#EDD89C'),
  goldMid: hex('#C79B48'),
  goldSh: hex('#8A6224'),
  goldDk: hex('#4F3615'),

  // Soft moonlit arcane teal & subtle amethyst shrine-lantern accents matching backdrop
  cyanHi: hex('#A7EBE6'),
  cyanMid: hex('#4CB8B6'),
  cyanSh: hex('#26737D'),
  cyanDk: hex('#153C4B'),

  // Warm shrine-lantern amber glow (harmonized with menu shrine doorway)
  glowHi: hex('#FADF9E'),
  glowMid: hex('#DDA34F'),
  glowSh: hex('#9C6026'),

  // Nocturnal amethyst-plum banners & moss grounding accents
  bannerHi: hex('#8F5888'),
  bannerMid: hex('#5E335E'),
  bannerSh: hex('#381D3D'),
  mossHi: hex('#2E4C4A'),
  mossSh: hex('#1A2E33'),
};

/* ============================================================================
   ARCHITECTURAL DRAWING PRIMITIVES
   ============================================================================ */

/**
 * Draws the sculpted Celestial Citadel cornice / architrave crowning a story.
 * Sits cleanly in the upper ~16px of each 76px floor stride so characters
 * have full vertical headroom (60px clear chamber height for 64x96 Chibi V3.1).
 */
function drawCitadelCornice(c, cx, topY, corniceW, isCrown = false) {
  const half = Math.floor(corniceW / 2);
  const left = cx - half;
  const right = cx + half;

  // Deep shadow underside cast onto story walls below
  c.rect(left + 4, topY + 13, corniceW - 8, 3, AP.ink);
  c.rect(left + 6, topY + 12, corniceW - 12, 2, AP.eaveDk);

  // Main stepped overhanging eave body (top-left lighting)
  c.rect(left + 2, topY + 4, corniceW - 4, 8, AP.eaveMid);
  c.rect(left + 2, topY + 4, Math.floor((corniceW - 4) * 0.45), 8, AP.eaveHi);
  c.rect(cx + Math.floor(half * 0.35), topY + 4, Math.floor(half * 0.65) - 2, 8, AP.eaveSh);

  // Upper beveled crown ridge
  c.rect(left + 6, topY + 1, corniceW - 12, 3, AP.eaveHi);
  c.hline(left + 8, topY, corniceW - 16, AP.stoneHi);

  // Horizontal gilded filigree band
  c.hline(left + 4, topY + 7, corniceW - 8, AP.goldMid);
  c.hline(left + 4, topY + 8, corniceW - 8, AP.goldSh);
  // Dentil rhythm along cornice
  for (let dx = left + 8; dx <= right - 10; dx += 8) {
    c.rect(dx, topY + 10, 4, 2, dx < cx ? AP.ivoryMid : AP.stoneMid);
    c.rect(dx + 1, topY + 6, 2, 1, AP.goldHi);
  }

  // Vertical astral-citadel corner merlons & crystal finials (distinct from curved shinobi pagoda eaves!)
  for (const side of [-1, 1]) {
    const baseX = side < 0 ? left + 1 : right - 7;
    c.rect(baseX, topY + 2, 6, 10, side < 0 ? AP.stoneHi : AP.stoneMid);
    c.rect(baseX + 1, topY + 3, 4, 8, side < 0 ? AP.stoneMid : AP.stoneSh);
    c.rect(baseX + 1, topY + 1, 4, 2, AP.goldMid);
    c.rect(baseX + 2, topY, 2, 2, AP.cyanMid);
    c.set(baseX + 2, topY, AP.cyanHi);
  }

  // Central gilded crest medallion on cornice
  c.rect(cx - 8, topY + 2, 16, 9, AP.goldSh);
  c.rect(cx - 7, topY + 3, 14, 7, AP.goldMid);
  c.rect(cx - 5, topY + 4, 10, 5, AP.eaveDk);
  c.rect(cx - 2, topY + 5, 4, 3, isCrown ? AP.glowHi : AP.cyanMid);
  c.set(cx - 1, topY + 5, isCrown ? AP.glowHi : AP.cyanHi);
}

/**
 * Draws the walkable landing deck platform at EXACT `feetY`.
 * Top walkable surface is strictly at y = feetY (1-2px ivory-gold rim).
 * Under-deck corbels extend down to feetY + 10 for seamless stacking.
 */
function drawWalkableDeck(c, cx, feetY, deckW) {
  const half = Math.floor(deckW / 2);
  const left = cx - half;
  const right = cx + half;

  // Walkable surface rim (exact feetY = top pixel where character soles touch!)
  c.hline(left + 2, feetY, deckW - 4, AP.ivoryHi);
  c.hline(left + 1, feetY + 1, deckW - 2, AP.ivoryMid);
  c.hline(cx + Math.floor(half * 0.4), feetY + 1, Math.floor(half * 0.6) - 1, AP.ivorySh);

  // Structural stone deck slab
  c.rect(left, feetY + 2, deckW, 4, AP.stoneMid);
  c.rect(left, feetY + 2, Math.floor(deckW * 0.42), 4, AP.stoneHi);
  c.rect(cx + Math.floor(half * 0.35), feetY + 2, Math.floor(half * 0.65), 4, AP.stoneSh);
  c.hline(left + 1, feetY + 5, deckW - 2, AP.stoneDk);

  // Gold edge trim along front of deck
  c.hline(left + 4, feetY + 3, deckW - 8, AP.goldMid);
  c.hline(left + 4, feetY + 4, deckW - 8, AP.goldSh);

  // Carved stone support corbels underneath deck (feetY + 6 .. feetY + 10)
  for (let bx = left + 8; bx <= right - 12; bx += 16) {
    c.rect(bx, feetY + 6, 6, 3, bx < cx ? AP.stoneMid : AP.stoneSh);
    c.rect(bx + 1, feetY + 9, 4, 2, AP.stoneDk);
    c.hline(bx, feetY + 6, 6, AP.stoneDk);
  }

  // Subtle flanking low parapet posts at far outer corners ONLY (never blocks 1..4 player lanes)
  for (const side of [-1, 1]) {
    const px = side < 0 ? left + 2 : right - 8;
    c.rect(px, feetY - 7, 6, 7, side < 0 ? AP.stoneHi : AP.stoneMid);
    c.rect(px + 1, feetY - 6, 4, 5, side < 0 ? AP.stoneMid : AP.stoneSh);
    c.rect(px - 1, feetY - 9, 8, 2, AP.goldMid);
    c.hline(px, feetY - 9, 6, AP.goldHi);
    c.rect(px + 2, feetY - 11, 2, 2, AP.cyanMid);
    c.set(px + 2, feetY - 11, AP.cyanHi);
  }
}

/**
 * Draws one full 76px-tall playable floor story of Anime Tower.
 * - `feetY`: exact Y of this floor's walkable deck top surface.
 * - Story chamber spans `[feetY - 60, feetY - 1]`; upper cornice sits `[feetY - 76, feetY - 60]`.
 * - `variant`: 0..3 distinct architectural motif for rich visual rhythm.
 */
function drawAnimeTowerStory(c, cx, feetY, chamberW, corniceW, deckW, variant) {
  const topY = feetY - FLOOR_STEP; // top of cornice
  const wallTopY = topY + 14;
  const wallH = feetY - wallTopY; // 62px clear height
  const half = Math.floor(chamberW / 2);
  const left = cx - half;
  const right = cx + half;

  // 1. Main stone facade masonry (left-lit, right-shaded)
  c.rect(left, wallTopY, chamberW, wallH, AP.stoneMid);
  c.rect(left, wallTopY, Math.floor(chamberW * 0.32), wallH, AP.stoneHi);
  c.rect(cx + Math.floor(half * 0.34), wallTopY, Math.floor(half * 0.66), wallH, AP.stoneSh);

  // Subtle horizontal masonry coursing + staggered ashlar mortar lines
  for (let row = 0; row < Math.floor(wallH / 8); row += 1) {
    const ry = wallTopY + row * 8;
    c.hline(left + 2, ry, chamberW - 4, AP.stoneDk);
    const offset = (row % 2) * 8;
    for (let mx = left + 8 + offset; mx < right - 6; mx += 16) {
      c.vline(mx, ry + 1, 7, AP.stoneSh);
    }
  }

  // 2. Central recessed high-contrast climbing lane (clean dark slate behind characters!)
  const laneW = Math.round(chamberW * 0.56);
  const laneHalf = Math.floor(laneW / 2);
  const laneLeft = cx - laneHalf;
  const laneRight = cx + laneHalf;

  c.rect(laneLeft, wallTopY, laneW, wallH, AP.laneMid);
  // Subtle vertical dithered depth shading inside central climbing lane
  c.ditherBand(laneLeft + 2, wallTopY + 2, laneW - 4, 12, AP.laneSh, AP.laneDk, 0.45);
  c.rect(laneLeft, wallTopY, 3, wallH, AP.laneDk);
  c.rect(laneRight - 3, wallTopY, 3, wallH, AP.laneDk);
  // Subtle vertical fluted stone grooves inside lane (low contrast so sprites always pop)
  for (let gx = laneLeft + 10; gx < laneRight - 8; gx += 12) {
    c.vline(gx, wallTopY + 6, wallH - 10, AP.laneSh);
    c.vline(gx + 1, wallTopY + 6, wallH - 10, AP.laneHi);
  }
  // Subtle pointed Gothic/celestial arch header framing top of central lane
  c.hline(laneLeft + 2, wallTopY + 1, laneW - 4, AP.stoneDk);
  c.hline(laneLeft + 4, wallTopY + 2, laneW - 8, AP.goldSh);

  // 3. Sculpted inner pilasters framing the climbing lane
  for (const side of [-1, 1]) {
    const px = side < 0 ? laneLeft - 7 : laneRight;
    c.rect(px, wallTopY, 7, wallH, side < 0 ? AP.stoneHi : AP.stoneMid);
    c.rect(px + 1, wallTopY + 2, 5, wallH - 4, side < 0 ? AP.stoneMid : AP.stoneSh);
    c.vline(side < 0 ? px + 6 : px, wallTopY, wallH, AP.stoneDk);
    // Pilaster capital & base gold rings
    c.rect(px - 1, wallTopY + 2, 9, 3, AP.goldMid);
    c.hline(px, wallTopY + 2, 7, AP.goldHi);
    c.rect(px - 1, feetY - 5, 9, 4, AP.stoneDk);
    c.hline(px, feetY - 5, 7, AP.ivoryMid);
  }

  // 4. Outer corner flying-buttress columns with stepped stone quoins
  for (const side of [-1, 1]) {
    const bx = side < 0 ? left - 4 : right - 4;
    c.rect(bx, wallTopY + 2, 8, wallH - 2, side < 0 ? AP.stoneHi : AP.stoneSh);
    c.rect(bx + 1, wallTopY + 4, 6, wallH - 6, side < 0 ? AP.stoneMid : AP.stoneDk);
    for (let qy = wallTopY + 6; qy < feetY - 8; qy += 10) {
      c.rect(bx, qy, 8, 4, side < 0 ? AP.ivoryMid : AP.stoneMid);
      c.hline(bx, qy + 4, 8, AP.stoneDk);
    }
  }

  // 5. Flanking Architectural Story Motifs (4 variants for rich non-repetitive detail)
  const wingW = laneLeft - 7 - (left + 4);
  if (wingW >= 12) {
    for (const side of [-1, 1]) {
      const wx = side < 0 ? left + 5 : laneRight + 8;
      const wCenter = wx + Math.floor((wingW - 1) / 2);

      if (variant === 0) {
        // Variant 0: Stained-glass arched lancet window + warm wall lantern
        const winH = 26;
        const winY = wallTopY + 14;
        c.rect(wCenter - 5, winY - 2, 10, winH + 4, AP.stoneDk);
        c.rect(wCenter - 4, winY, 8, winH, AP.cyanDk);
        c.rect(wCenter - 3, winY + 2, 6, winH - 4, AP.cyanSh);
        c.rect(wCenter - 2, winY + 4, 4, winH - 10, AP.cyanMid);
        c.rect(wCenter - 1, winY + 5, 2, 6, AP.cyanHi);
        // Window mullion & sill
        c.hline(wCenter - 4, winY + 13, 8, AP.goldSh);
        c.rect(wCenter - 6, winY + winH + 1, 12, 3, AP.ivoryMid);
        // Small warm sconce below
        c.rect(wCenter - 2, winY + winH + 6, 4, 5, AP.goldSh);
        c.rect(wCenter - 1, winY + winH + 7, 2, 3, AP.glowHi);
      } else if (variant === 1) {
        // Variant 1: Royal heraldic pennant banner + upper rose medallion
        const medY = wallTopY + 11;
        c.ellipse(wCenter, medY, 5, 5, AP.goldSh);
        c.ellipse(wCenter, medY, 3, 3, AP.goldMid);
        c.rect(wCenter - 1, medY - 1, 2, 2, AP.glowHi);
        // Hanging notched banner
        const banY = wallTopY + 21;
        c.rect(wCenter - 6, banY, 12, 2, AP.goldMid);
        c.rect(wCenter - 4, banY + 2, 8, 22, AP.bannerMid);
        c.rect(wCenter - 4, banY + 2, 3, 22, AP.bannerHi);
        c.rect(wCenter + 2, banY + 2, 2, 22, AP.bannerSh);
        // Gold vertical emblem stripe
        c.vline(wCenter, banY + 4, 16, AP.goldMid);
        c.rect(wCenter - 1, banY + 8, 3, 3, AP.goldHi);
        // Notched swallowtail bottom
        c.rect(wCenter - 1, banY + 22, 2, 2, AP.stoneMid);
      } else if (variant === 2) {
        // Variant 2: Arcane turquoise crystal inlay + arched niche
        const nicheY = wallTopY + 12;
        c.rect(wCenter - 5, nicheY, 10, 32, AP.laneDk);
        c.rect(wCenter - 4, nicheY + 1, 8, 30, AP.laneSh);
        // Floating glowing crystal diamond
        const cy = nicheY + 15;
        c.rect(wCenter - 1, cy - 8, 2, 16, AP.cyanMid);
        c.rect(wCenter - 2, cy - 5, 4, 10, AP.cyanMid);
        c.rect(wCenter - 3, cy - 2, 6, 4, AP.cyanSh);
        c.rect(wCenter - 1, cy - 4, 2, 6, AP.cyanHi);
        // Gold mounting brackets
        c.rect(wCenter - 4, nicheY + 2, 8, 2, AP.goldMid);
        c.rect(wCenter - 4, nicheY + 28, 8, 2, AP.goldMid);
      } else {
        // Variant 3: Brass astrolabe observatory alcove + warm amber lantern
        const orbY = wallTopY + 18;
        c.rect(wCenter - 5, orbY - 6, 10, 12, AP.laneDk);
        c.ellipse(wCenter, orbY, 4, 4, AP.goldMid);
        c.ellipse(wCenter, orbY, 2, 2, AP.laneDk);
        c.set(wCenter, orbY, AP.glowHi);
        // Warm amber lantern niche below
        const lanY = wallTopY + 30;
        c.rect(wCenter - 4, lanY, 8, 14, AP.stoneDk);
        c.rect(wCenter - 3, lanY + 2, 6, 10, AP.glowSh);
        c.rect(wCenter - 2, lanY + 3, 4, 8, AP.glowMid);
        c.rect(wCenter - 1, lanY + 4, 2, 5, AP.glowHi);
        c.rect(wCenter - 5, lanY + 13, 10, 2, AP.goldSh);
      }
    }
  }

  // 6. Upper sculpted cornice & lower walkable deck at exact feetY
  drawCitadelCornice(c, cx, topY, corniceW, false);
  drawWalkableDeck(c, cx, feetY, deckW);
}

/**
 * Draws the solid grounded Citadel Gatehouse Bastion (below Floor 1 — NOT a playable floor).
 * Anchors the entire tower firmly to the ground with stepped buttresses, grand double portal,
 * twin arcane braziers, and wide foundation stone apron.
 */
function drawAnimeTowerBastion(c, cx, topDeckY, baseBotY) {
  const bastionH = baseBotY - topDeckY;
  const topW = 194;
  const botW = 228;

  // Tapered trapezoidal fortress bastion walls (solid all the way down into foundation plinth!)
  for (let y = topDeckY; y < baseBotY + 4; y += 1) {
    const t = Math.min(1, (y - topDeckY) / Math.max(1, bastionH));
    const w = Math.round(topW + (botW - topW) * t);
    const half = Math.floor(w / 2);
    c.hline(cx - half, y, w, AP.stoneMid);
    c.hline(cx - half, y, Math.floor(w * 0.32), AP.stoneHi);
    c.hline(cx + Math.floor(half * 0.36), y, Math.floor(half * 0.64), AP.stoneSh);
  }

  // Monumental stone coursing on bastion
  for (let y = topDeckY + 8; y < baseBotY - 4; y += 10) {
    const t = (y - topDeckY) / Math.max(1, bastionH);
    const w = Math.round(topW + (botW - topW) * t) - 6;
    const half = Math.floor(w / 2);
    c.hline(cx - half, y, w, AP.stoneDk);
    const shift = ((Math.floor((y - topDeckY) / 10)) % 2) * 9;
    for (let mx = cx - half + 10 + shift; mx < cx + half - 6; mx += 18) {
      c.vline(mx, y + 1, 9, AP.stoneSh);
    }
  }

  // Grand arched citadel entrance portal (center)
  const doorW = 46;
  const doorH = 44;
  const doorTopY = baseBotY - doorH - 2;
  // Outer gilded arch surround
  c.rect(cx - doorW / 2 - 5, doorTopY - 4, doorW + 10, doorH + 6, AP.stoneDk);
  c.rect(cx - doorW / 2 - 3, doorTopY - 2, doorW + 6, doorH + 4, AP.goldSh);
  c.hline(cx - doorW / 2 - 3, doorTopY - 2, doorW + 6, AP.goldHi);
  // Recessed dark double doors
  c.rect(cx - doorW / 2, doorTopY + 2, doorW, doorH, AP.eaveDk);
  c.rect(cx - doorW / 2 + 2, doorTopY + 4, doorW / 2 - 3, doorH - 4, AP.eaveSh);
  c.rect(cx + 1, doorTopY + 4, doorW / 2 - 3, doorH - 4, AP.eaveSh);
  // Center seam & gold astral crest on doors
  c.vline(cx, doorTopY + 2, doorH, AP.ink);
  c.rect(cx - 8, doorTopY + 14, 16, 12, AP.goldSh);
  c.rect(cx - 6, doorTopY + 16, 12, 8, AP.goldMid);
  c.rect(cx - 3, doorTopY + 18, 6, 4, AP.cyanMid);
  c.rect(cx - 1, doorTopY + 19, 2, 2, AP.cyanHi);
  // Glowing stained-glass transom above doors
  c.rect(cx - 14, doorTopY + 3, 28, 7, AP.cyanSh);
  c.rect(cx - 10, doorTopY + 4, 20, 5, AP.cyanMid);
  c.rect(cx - 4, doorTopY + 5, 8, 3, AP.cyanHi);

  // Twin flanking arcane braziers & obelisk piers (positioned cleanly below Floor 1 corbels)
  for (const side of [-1, 1]) {
    const px = side < 0 ? cx - 64 : cx + 52;
    c.rect(px, topDeckY + 21, 12, bastionH - 21, side < 0 ? AP.stoneHi : AP.stoneSh);
    c.rect(px + 2, topDeckY + 23, 8, bastionH - 25, side < 0 ? AP.stoneMid : AP.stoneDk);
    // Brazier pedestal & glowing cyan-gold flame
    c.rect(px - 1, topDeckY + 19, 14, 4, AP.goldMid);
    c.hline(px, topDeckY + 19, 12, AP.goldHi);
    c.rect(px + 3, topDeckY + 14, 6, 5, AP.glowMid);
    c.rect(px + 4, topDeckY + 12, 4, 5, AP.glowHi);
    c.rect(px + 5, topDeckY + 10, 2, 3, AP.cyanHi);
  }

  // Grand stone entry steps leading to portal
  c.rect(cx - 34, baseBotY - 3, 68, 4, AP.ivoryMid);
  c.hline(cx - 34, baseBotY - 3, 68, AP.ivoryHi);
  c.rect(cx - 42, baseBotY + 1, 84, 5, AP.stoneMid);
  c.hline(cx - 42, baseBotY + 1, 84, AP.ivoryMid);

  // Flanking outer foundation buttress piers
  for (const side of [-1, 1]) {
    const bx = side < 0 ? cx - 122 : cx + 106;
    c.rect(bx, baseBotY - 16, 16, 22, side < 0 ? AP.stoneMid : AP.stoneSh);
    c.hline(bx, baseBotY - 16, 16, AP.stoneHi);
    c.rect(bx + 2, baseBotY - 13, 12, 14, side < 0 ? AP.stoneHi : AP.stoneMid);
    c.rect(bx + 4, baseBotY - 10, 8, 4, AP.cyanSh);
    c.rect(bx + 5, baseBotY - 9, 6, 2, AP.cyanMid);
    c.rect(bx, baseBotY + 3, 16, 4, AP.stoneDk);
  }

  // Wide stepped nocturnal foundation plinth + organic moss/stone contact grounding
  c.rect(cx - 128, baseBotY + 4, 256, 7, AP.stoneSh);
  c.hline(cx - 128, baseBotY + 4, 256, AP.stoneMid);
  c.rect(cx - 130, baseBotY + 11, 260, 7, AP.stoneDk);
  c.hline(cx - 130, baseBotY + 11, 260, AP.stoneSh);
  for (let mx = cx - 114; mx <= cx + 114; mx += 19) {
    c.vline(mx, baseBotY + 5, 6, AP.stoneDk);
    c.vline(mx + 9, baseBotY + 12, 5, AP.ink);
  }
  // Subtle nocturnal pine-moss tufts hugging the outer stone base corners (blends tower into hillside)
  for (const side of [-1, 1]) {
    const gx = side < 0 ? cx - 126 : cx + 104;
    c.rect(gx, baseBotY + 2, 18, 3, AP.mossSh);
    c.rect(gx + 3, baseBotY + 1, 10, 2, AP.mossHi);
    c.rect(gx + (side < 0 ? 18 : -10), baseBotY + 8, 12, 3, AP.mossSh);
    c.rect(gx + (side < 0 ? 20 : -8), baseBotY + 7, 6, 2, AP.mossHi);
  }
  // Grounded deep nocturnal ambient contact shadow under entire foundation
  c.rect(cx - 131, baseBotY + 17, 262, 2, AP.stoneAbyss);
  c.ellipse(cx, baseBotY + 19, 128, 3, AP.ink);
}

/**
 * Draws the ornamental Celestial Beacon Crown & Astral Spire above Floor 7
 * (Classic finite mode ONLY — clearly non-playable monumental summit).
 */
function drawAnimeTowerCrown(c, cx, floor7TopY) {
  // floor7TopY = 120 - 76 = 44
  // Octagonal gilded belfry lantern housing (y = 22..44)
  c.rect(cx - 32, floor7TopY - 14, 64, 15, AP.eaveMid);
  c.rect(cx - 30, floor7TopY - 14, 22, 15, AP.eaveHi);
  c.rect(cx + 10, floor7TopY - 14, 22, 15, AP.eaveSh);

  // Twin miniature flanking pinnacle turrets
  for (const side of [-1, 1]) {
    const tx = side < 0 ? cx - 44 : cx + 34;
    c.rect(tx, floor7TopY - 18, 10, 19, side < 0 ? AP.stoneHi : AP.stoneMid);
    c.rect(tx + 2, floor7TopY - 16, 6, 15, side < 0 ? AP.stoneMid : AP.stoneSh);
    c.rect(tx - 1, floor7TopY - 21, 12, 3, AP.goldMid);
    c.rect(tx + 2, floor7TopY - 26, 6, 5, AP.eaveHi);
    c.rect(tx + 4, floor7TopY - 31, 2, 5, AP.goldHi);
  }

  // Luminous celestial star-beacon core inside belfry
  c.rect(cx - 14, floor7TopY - 12, 28, 11, AP.ink);
  c.rect(cx - 12, floor7TopY - 11, 24, 9, AP.cyanSh);
  c.rect(cx - 9, floor7TopY - 10, 18, 7, AP.cyanMid);
  c.rect(cx - 5, floor7TopY - 9, 10, 5, AP.glowHi);
  c.vline(cx, floor7TopY - 11, 9, AP.goldMid);

  // Crown roof cornice (y = 14..24)
  drawCitadelCornice(c, cx, floor7TopY - 24, 96, true);

  // Multi-tiered golden astral spire & 4-point star finial (y = 2..20)
  const spireBaseY = floor7TopY - 24; // y = 20
  c.rect(cx - 12, spireBaseY - 4, 24, 5, AP.goldSh);
  c.rect(cx - 10, spireBaseY - 5, 20, 4, AP.goldMid);
  c.rect(cx - 6, spireBaseY - 9, 12, 5, AP.goldMid);
  c.rect(cx - 4, spireBaseY - 10, 8, 4, AP.goldHi);
  c.rect(cx - 2, spireBaseY - 14, 4, 5, AP.goldMid);
  c.rect(cx - 1, Math.max(2, spireBaseY - 18), 2, 6, AP.goldHi);
  // Crisp 4-point star finial gleam at very apex
  c.hline(cx - 4, Math.max(4, spireBaseY - 15), 9, AP.glowHi);
  c.set(cx, Math.max(2, spireBaseY - 18), AP.cyanHi);
}

/* ============================================================================
   BUILDERS: CLASSIC (264x668) + INFINITE KIT (264x100 BASE + 4 x 264x88 MODS)
   ============================================================================ */
function buildAnimeTowerClassic() {
  const c = new PixelCanvas(TOWER_W, CLASSIC_H);
  const cx = TOWER_W / 2; // 132

  const floors = Array.from({ length: 7 }, (_, idx) => {
    const level = idx + 1;
    const feetY = CLASSIC_FLOOR_1_FEET_Y - idx * FLOOR_STEP;
    const chamberW = 166 - idx * 7; // 166 -> 124 subtle monumental taper
    const corniceW = chamberW + 38;
    const deckW = chamberW + 22;
    return { level, feetY, chamberW, corniceW, deckW, variant: idx % 4 };
  });

  // 1. Grounded Gatehouse Bastion (below P1, y = 576..665)
  drawAnimeTowerBastion(c, cx, CLASSIC_FLOOR_1_FEET_Y, 646);

  // 2. 7 Continuous Playable Stories (P1..P7)
  for (const f of floors) {
    drawAnimeTowerStory(c, cx, f.feetY, f.chamberW, f.corniceW, f.deckW, f.variant);
  }

  // 3. Celestial Beacon Crown above P7 (non-playable summit)
  drawAnimeTowerCrown(c, cx, floors[6].feetY - FLOOR_STEP);

  // 4. Crisp 1px exterior silhouette outline
  c.outline(AP.ink);
  return c;
}

function buildAnimeTowerInfiniteKit() {
  const cx = TOWER_W / 2;

  // Grounded Infinite Base (264 x 100)
  const baseCanvas = new PixelCanvas(TOWER_W, INF_BASE_H);
  drawAnimeTowerBastion(baseCanvas, cx, 8, 78);
  baseCanvas.outline(AP.ink);

  // 4 Seamless Stackable Floor Modules (264 x 88, exact FLOOR_STEP = 76 stride, NO summit cap)
  const widths = [148, 144, 150, 146];
  const modules = widths.map((cw, variant) => {
    const mod = new PixelCanvas(TOWER_W, INF_MOD_H);
    drawAnimeTowerStory(mod, cx, FLOOR_STEP, cw, cw + 38, cw + 22, variant);
    mod.outline(AP.ink);
    return { variant, canvas: mod };
  });

  return { baseCanvas, modules };
}

/* ============================================================================
   MAIN ENTRYPOINT — WRITE PNGs & PRINT AUTOMATED QA REPORT
   ============================================================================ */
function main() {
  const outDir = path.resolve(process.cwd(), 'src/assets/towers');
  fs.mkdirSync(outDir, { recursive: true });

  const classic = buildAnimeTowerClassic();
  const { baseCanvas, modules } = buildAnimeTowerInfiniteKit();

  const outputs = [
    { file: 'anime_tower.png', canvas: classic },
    { file: 'anime_inf_base.png', canvas: baseCanvas },
    ...modules.map((m) => ({
      file: `anime_inf_mod_${m.variant}.png`,
      canvas: m.canvas,
    })),
  ];

  const report = [];
  let allPassed = true;

  for (const item of outputs) {
    const qa = item.canvas.audit(item.file);
    report.push(qa);
    if (!qa.pass) allPassed = false;
    const png = encodePng(item.canvas.w, item.canvas.h, item.canvas.rgba);
    fs.writeFileSync(path.join(outDir, item.file), png);
  }

  console.log('=== ANIME TOWER T3.1 ASSET BUILD REPORT ===');
  for (const r of report) {
    console.log(
      `${r.pass ? 'PASS' : 'FAIL'} | ${r.asset.padEnd(20)} | ${r.width}x${r.height} | colors=${r.uniqueColors} | semiAlpha=${r.semiTransparentPixels} | opaquePx=${r.opaquePixels}`
    );
  }

  if (!allPassed) {
    process.exitCode = 1;
  }
}

main();
