#!/usr/bin/env node
/**
 * Surgical V3 -> V3.1 pixel-art refinement pass (Pass 1) for Anime Tower.
 * Reads the original 64x96 RGBA PNGs from src/assets/avatars/_art_review/v3/,
 * applies minimal, coordinate-exact pixel edits, writes V3.1 outputs to
 * src/assets/avatars/_art_review/v3_1/, and generates a 4x comparison sheet.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PixelCanvas, encodePng, FRAME_W, FRAME_H } from './pixelSpriteBuilder.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AVATARS_DIR = path.resolve(__dirname, '..');
const V3_DIR = path.join(AVATARS_DIR, '_art_review', 'v3');
const V3_1_DIR = path.join(AVATARS_DIR, '_art_review', 'v3_1');
const SHEET_OUT = path.join(V3_1_DIR, 'contact_sheet_v3_vs_v3_1.png');

const CHARS = ['luffy', 'zoro', 'naruto', 'sasuke', 'goku', 'vegeta'];

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToCanvas(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i += 1) {
    if (buf[i] !== sig[i]) throw new Error(`Invalid PNG signature: ${filePath}`);
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || colorType !== 6) {
    throw new Error(`Expected 8-bit RGBA PNG, got ${bitDepth}-bit type ${colorType}`);
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4;
  const canvas = new PixelCanvas(width, height);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const val = raw[rowStart + x];
      const a = x >= 4 ? canvas.data[outStart + x - 4] : 0;
      const b = y > 0 ? canvas.data[outStart - stride + x] : 0;
      const c = x >= 4 && y > 0 ? canvas.data[outStart - stride + x - 4] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      canvas.data[outStart + x] = recon;
    }
  }
  return canvas;
}

function hexToRgba(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    255,
  ];
}

function applyEdits(canvas, edits) {
  for (const [x, y, hex] of edits) {
    canvas.setPixel(x, y, hexToRgba(hex));
  }
}

const SURGICAL_EDITS = {
  // 1. Luffy: fill the 2 missing 1px outline gaps on right cheek/scar (42,47) and left chin/neck (26,53)
  luffy: [
    [42, 47, '#0b000a'],
    [26, 53, '#090209'],
    [39, 48, '#fdfcfb'], // two white pixels below right eye
    [40, 48, '#fdfcfb'], // two white pixels below right eye
    [39, 49, '#fbbc89'], // replace dark pixels below eye with skin tone
    [40, 49, '#fbbc89'], // replace dark pixels below eye with skin tone
  ],

  // 2. Zoro: define left closed/scarred eye clearly (separate brow y=45, warm eyelid skin y=46, crisp closed lash y=47, clean vertical scar x=42)
  zoro: [
    [40, 45, '#15030e'], // extend left brow inner corner
    [40, 46, '#ecb182'], // warm eyelid skin between brow and closed lash
    [41, 46, '#e8a77d'], // warm eyelid skin
    [42, 46, '#833537'], // vertical scar crossing eyelid
    [43, 47, '#c87c63'], // clean cheek edge so closed lash doesn't bleed into side outline
  ],

  // 3. Naruto: sharpen Konoha spiral on headband, add bright cyan-blue glint to left eye, balance 3rd cheek whisker & subtle far-cheek whiskers
  naruto: [
    [36, 43, '#353755'], // Konoha spiral upper curve
    [37, 43, '#474b6a'], // Konoha spiral center
    [38, 44, '#353755'], // Konoha spiral lower-right curve
    [41, 51, '#44a9e7'], // left eye bright cyan-blue highlight matching right eye
    [29, 56, '#673333'], // middle whisker extension on right cheek
    [29, 57, '#673333'], // 3rd whisker on right cheek
    [42, 54, '#673333'], // subtle upper whisker on far cheek
    [42, 56, '#673333'], // subtle lower whisker on far cheek
  ],

  // 4. Sasuke: add crisp white sclera to both eyes (especially missing left-eye sclera) & refine mouth from 2px dot to stoic 3px line
  sasuke: [
    [31, 44, '#f4f7fc'], // right eye outer sclera height
    [34, 44, '#f5f5f9'], // right eye inner sclera height
    [38, 45, '#f4f7fc'], // left eye inner sclera (was completely missing)
    [35, 50, '#87484b'], // stoic mouth line left
    [36, 50, '#87484b'], // stoic mouth line center
    [37, 50, '#9a5553'], // stoic mouth line right
    [35, 51, '#facdb1'], // remove chin-dot smudge under mouth
  ],

  // 5. Goku: sonrisa confiada asimetrica (comisura izquierda en y=53, centro y comisura derecha en y=54)
  goku: [
    [33, 53, '#a8573d'],
    [34, 54, '#954833'],
    [35, 54, '#954833'],
    [36, 54, '#a8573d'],
  ],

  // 6. Vegeta: define serious/proud Vegeta scowl below nose (y=55, x=35..38)
  vegeta: [
    [35, 55, '#975439'],
    [36, 55, '#280811'],
    [37, 55, '#280811'],
    [38, 55, '#975439'],
  ],
};

function renderComparisonSheet(v3Map, v31Map) {
  const scale = 4;
  const cellW = FRAME_W * scale;
  const cellH = FRAME_H * scale;
  const sheet = new PixelCanvas(cellW * CHARS.length, cellH * 2);

  // Neutral dark-slate checkerboard background for crisp readability
  for (let y = 0; y < sheet.height; y += 1) {
    for (let x = 0; x < sheet.width; x += 1) {
      const gx = Math.floor(x / 16);
      const gy = Math.floor(y / 16);
      const bg = (gx + gy) % 2 === 0 ? [34, 38, 52, 255] : [42, 47, 64, 255];
      sheet.setPixel(x, y, bg);
    }
  }

  CHARS.forEach((name, idx) => {
    const ox = idx * cellW;
    const drawScaled = (src, oy) => {
      for (let sy = 0; sy < FRAME_H; sy += 1) {
        for (let sx = 0; sx < FRAME_W; sx += 1) {
          const px = src.getPixel(sx, sy);
          if (px[3] > 0) {
            sheet.rect(ox + sx * scale, oy + sy * scale, scale, scale, px);
          }
        }
      }
    };
    drawScaled(v3Map.get(name), 0);
    drawScaled(v31Map.get(name), cellH);
  });

  // Subtle horizontal divider between V3 (top) and V3.1 (bottom)
  for (let x = 0; x < sheet.width; x += 1) {
    sheet.setPixel(x, cellH, [255, 255, 255, 90]);
  }

  fs.mkdirSync(path.dirname(SHEET_OUT), { recursive: true });
  fs.writeFileSync(SHEET_OUT, encodePng(sheet));
}

function main() {
  fs.mkdirSync(V3_1_DIR, { recursive: true });
  const v3Map = new Map();
  const v31Map = new Map();

  for (const name of CHARS) {
    const inPath = path.join(V3_DIR, `${name}_v3.png`);
    const outPath = path.join(V3_1_DIR, `${name}_v3_1.png`);

    const orig = decodePngToCanvas(inPath);
    const edited = decodePngToCanvas(inPath);
    const edits = SURGICAL_EDITS[name] || [];
    applyEdits(edited, edits);

    fs.writeFileSync(outPath, encodePng(edited));
    v3Map.set(name, orig);
    v31Map.set(name, edited);
    console.log(`[V3.1] ${name}: applied ${edits.length} pixel edits -> ${outPath}`);
  }

  renderComparisonSheet(v3Map, v31Map);
  console.log(`[V3.1] Comparison sheet (4x) -> ${SHEET_OUT}`);
}

main();
