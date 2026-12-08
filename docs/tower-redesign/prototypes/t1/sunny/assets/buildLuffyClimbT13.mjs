#!/usr/bin/env node
/**
 * Isolated Lote T1.3 Ampliación — Luffy 2-Arm Continuous Grip & 100% Unclipped Hat Builder
 * Reads `src/assets/avatars/luffy_strawhat/spritesheet.png` (READ-ONLY)
 * and produces `luffy_climb_t13.png` (40 frames of 64 x 192 = 2560 x 192, anchor { x: 32, y: 187 })
 *
 * Guarantees:
 * 1. Straw hat crown & brim copied 100% cleanly from unobstructed col 0 head + hat pixels -> ZERO clipping anywhere!
 * 2. Strictly Luffy's TWO original anatomical arms (zero 3rd arm / zero SVG).
 * 3. Overhead fists/forearms ALWAYS render behind existing head/hat pixels (`getAlpha === 0`), never overwriting brim!
 * 4. Traction & platform-clearing frames encode 3-native-px steps from gripY = 76 all the way to gripY = 175
 *    (beyond tucked feet y = 173), so BOTH hands remain nailed to P_next until Luffy's feet clear the deck!
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from '../../processPixelAssets.mjs';

const INK = [8, 11, 22, 255];
const SKIN_HI = [255, 229, 200, 255];
const SKIN_MID = [246, 200, 158, 255];
const SKIN_SH = [201, 140, 99, 255];

export const LUFFY_T13_FRAME_COUNT = 40;
export const LUFFY_T13_FRAME_W = 64;
export const LUFFY_T13_FRAME_H = 192;
export const LUFFY_T13_ANCHOR_Y = 187;
const Y_OFF = 96; // Orig 96px frame sits at y=96..191 -> orig anchor y=91 maps to 187

function setPx(rgba, w, h, x, y, col) {
  if (x < 0 || x >= w || y < 0 || y >= h) return;
  const o = (y * w + x) * 4;
  rgba[o] = col[0];
  rgba[o + 1] = col[1];
  rgba[o + 2] = col[2];
  rgba[o + 3] = col[3];
}

function getAlpha(rgba, w, h, x, y) {
  if (x < 0 || x >= w || y < 0 || y >= h) return 0;
  return rgba[(y * w + x) * 4 + 3];
}

/**
 * Copies authentic V3.1 Luffy pose with 100% unclipped straw hat:
 * - For cols 2, 3, 4: copies the completely unobstructed hat + face from col 0 aligned by headLift
 *   (-6px for col 2, -9px for col 3, -11px for col 4), and copies vest/shorts/tucked legs from the
 *   target climb col (with only the outer stub of short raised arms stripped on shoulder rows).
 */
function copyLuffyUnclippedPose(src, out, sheetW, frameX, col) {
  if (col === 0 || col === 6 || col === 7) {
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < LUFFY_T13_FRAME_W; x += 1) {
        if (col === 6 && y >= 88 && (x < 22 || x > 41 || (x > 26 && x < 37))) continue;
        const so = ((96 + y) * src.width + (col * LUFFY_T13_FRAME_W + x)) * 4;
        if (src.rgba[so + 3] === 0) continue;
        const doff = ((y + Y_OFF) * sheetW + (frameX + x)) * 4;
        out[doff] = src.rgba[so];
        out[doff + 1] = src.rgba[so + 1];
        out[doff + 2] = src.rgba[so + 2];
        out[doff + 3] = 255;
      }
    }
    return;
  }

  const headShift = col === 2 ? -6 : col === 3 ? -9 : -11;
  const bodyStartOrigY = col === 2 ? 50 : col === 3 ? 47 : 44;

  // 1. Copy torso + tucked legs from row-1 target climb column (strictly below chin/collar)
  for (let y = bodyStartOrigY; y < 96; y += 1) {
    for (let x = 0; x < LUFFY_T13_FRAME_W; x += 1) {
      // Skip original detached raised-arm shoulder edges outside red vest
      if (y <= bodyStartOrigY + 4 && (x <= 19 || x >= 44)) continue;
      const so = ((96 + y) * src.width + (col * LUFFY_T13_FRAME_W + x)) * 4;
      if (src.rgba[so + 3] === 0) continue;
      const doff = ((y + Y_OFF) * sheetW + (frameX + x)) * 4;
      out[doff] = src.rgba[so];
      out[doff + 1] = src.rgba[so + 1];
      out[doff + 2] = src.rgba[so + 2];
      out[doff + 3] = 255;
    }
  }

  // 2. Copy 100% pure, unobstructed straw hat & head from col 0 (y = 26..58), shifted by headShift
  for (let y = 26; y <= 58; y += 1) {
    const destOrigY = y + headShift;
    if (destOrigY < 0 || destOrigY >= bodyStartOrigY + 5) continue;
    for (let x = 13; x <= 49; x += 1) {
      // Skip col 0's lower hanging arms around neck/chin if below y=54
      if (y >= 54 && (x <= 21 || x >= 42)) continue;
      const so = ((96 + y) * src.width + x) * 4;
      if (src.rgba[so + 3] === 0) continue;
      const doff = ((destOrigY + Y_OFF) * sheetW + (frameX + x)) * 4;
      out[doff] = src.rgba[so];
      out[doff + 1] = src.rgba[so + 1];
      out[doff + 2] = src.rgba[so + 2];
      out[doff + 3] = 255;
    }
  }
}

/**
 * Draws one crisp 16-bit pixel-art anatomical arm segment between shoulderY and gripY.
 * Overhead pull arms & fists strictly respect `getAlpha === 0` so they NEVER overwrite straw hat pixels.
 * Mantle arms draw cleanly beside shoulders/torso down to P_next deck without intersecting the hat.
 */
function drawAnatomicalArm(rgba, sheetW, sheetH, frameX, shoulderX, handX, shoulderY, gripY, gripClosed, isMantle) {
  const topHandY = Math.max(4, Math.round(gripY));
  const yStart = Math.round(shoulderY);
  const steps = Math.max(1, Math.abs(topHandY - yStart));
  const armColors = [INK, SKIN_HI, SKIN_MID, SKIN_SH, INK];

  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const cy = Math.round(yStart + (topHandY - yStart) * t);
    const cx = Math.round(shoulderX + (handX - shoulderX) * t);
    const x0 = frameX + cx - 2;

    for (let dx = 0; dx < 5; dx += 1) {
      const px = x0 + dx;
      if (isMantle ? cy >= yStart : getAlpha(rgba, sheetW, sheetH, px, cy) === 0) {
        setPx(rgba, sheetW, sheetH, px, cy, armColors[dx]);
      }
    }
  }

  const fx = frameX + Math.round(handX) - 3;
  const fy = topHandY;
  const fistPattern = gripClosed
    ? isMantle
      ? [
          '.kkkkk.',
          'kHHMMMk',
          'kHMMSSk',
          'kMMSSSk',
          'kkkkkkk',
          '.......',
        ]
      : [
          '.kkkkk.',
          'kHHMMMk',
          'kHkkMkk',
          'kHMMSSk',
          'kMMSSSk',
          '.kkkkk.',
        ]
    : [
        '.k.k.k.',
        'kHHMMMk',
        'kHMMMSk',
        'kMMSSSk',
        '.kMSSk.',
        '..kkk..',
      ];
  const cmap = { k: INK, H: SKIN_HI, M: SKIN_MID, S: SKIN_SH };
  for (let row = 0; row < fistPattern.length; row += 1) {
    for (let col = 0; col < fistPattern[row].length; col += 1) {
      const ch = fistPattern[row][col];
      if (ch === '.') continue;
      const px = fx + col;
      const py = fy + row;
      // Preserve 100% of straw hat silhouette even when hands pass beside the brim!
      if (isMantle || getAlpha(rgba, sheetW, sheetH, px, py) === 0) {
        setPx(rgba, sheetW, sheetH, px, py, cmap[ch]);
      }
    }
  }
}

function main() {
  const repoRoot = path.resolve(import.meta.dirname, '../../../../../..');
  const srcPath = path.join(repoRoot, 'src/assets/avatars/luffy_strawhat/spritesheet.png');
  const outPath = path.join(import.meta.dirname, 'luffy_climb_t13.png');

  const src = decodePng(srcPath);
  const sheetW = LUFFY_T13_FRAME_W * LUFFY_T13_FRAME_COUNT;
  const sheetH = LUFFY_T13_FRAME_H;
  const out = new Uint8Array(sheetW * sheetH * 4);

  const specs = [];

  // Frame 0: Beat 1 — Grounded crouch anticipation (2 natural arms)
  specs.push({ col: 0, gripY: null, grip: false });

  // Frames 1..2: Beat 1b — Both anatomical arms shooting smoothly up toward upper deck
  specs.push({ col: 2, gripY: 118, grip: false });
  specs.push({ col: 2, gripY: 94, grip: false });

  // Frame 3: Beat 2 — FULL REACH gripping P_next at gripNativeY = 76 (exact FLOOR_STEP = 76 display px!)
  specs.push({ col: 2, gripY: 76, grip: true });

  // Frames 4..36 (33 frames): Beat 3 (Tracción) & Beat 4 (Superación de la plataforma)
  // Step every 3 native px from gripY = 79 down to 175 (beyond col-4 tucked feet y = 173!)
  // so hands stay nailed to P_next UNTIL Luffy's feet & body have completely cleared P_next!
  for (let gripY = 79; gripY <= 175; gripY += 3) {
    const col = gripY <= 112 ? 2 : gripY <= 142 ? 3 : 4;
    specs.push({ col, gripY, grip: true });
  }

  // Frame 37: Beat 5 — Liberación (open-hand push-off ONLY after body & feet cleared P_next!)
  specs.push({ col: 4, gripY: 162, grip: false, mantleOverride: true });

  // Frame 38: Crest / vaulting onto deck
  specs.push({ col: 6, gripY: null, grip: false });

  // Frame 39: Touchdown prep
  specs.push({ col: 7, gripY: null, grip: false });

  if (specs.length !== LUFFY_T13_FRAME_COUNT) {
    throw new Error(`Expected ${LUFFY_T13_FRAME_COUNT} frames, built ${specs.length}`);
  }

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    const frameX = i * LUFFY_T13_FRAME_W;
    copyLuffyUnclippedPose(src, out, sheetW, frameX, spec.col);

    if (spec.gripY !== null) {
      const shoulderY =
        spec.col === 2 ? Y_OFF + 50 : spec.col === 3 ? Y_OFF + 47 : Y_OFF + 44;
      const isMantle = Boolean(spec.mantleOverride) || spec.gripY >= shoulderY - 4;
      // Smoothly flare arms outside straw hat brim when passing y=113..130 or mantling below shoulders
      const flare = spec.gripY <= 108 ? 0 : Math.min(1, (spec.gripY - 108) / 34);
      const handLX = Math.round(21 - flare * 5); // 21 -> 16 (outside brim & hips)
      const handRX = Math.round(42 + flare * 5); // 42 -> 47 (outside brim & hips)

      drawAnatomicalArm(out, sheetW, sheetH, frameX, 21, handLX, shoulderY, spec.gripY, spec.grip, isMantle);
      drawAnatomicalArm(out, sheetW, sheetH, frameX, 42, handRX, shoulderY, spec.gripY, spec.grip, isMantle);
    }
  }

  fs.writeFileSync(outPath, encodePng(sheetW, sheetH, out));
  console.log(`Built ${LUFFY_T13_FRAME_COUNT}-frame unclipped continuous-grip Luffy climb sheet: ${outPath} (${sheetW}x${sheetH})`);
}

main();
