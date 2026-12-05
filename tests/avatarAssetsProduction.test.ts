import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { AVATAR_CATALOG } from '../src/game/avatarCatalog';
import {
  LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX,
  sampleAscentFrame,
} from '../src/components/TowerVisual';

const AVATARS_ROOT = path.resolve(process.cwd(), 'src/assets/avatars');

const PRODUCED_AVATARS = [
  { id: 'zoro_santoryu', script: 'buildZoroSprites.mjs' },
  { id: 'naruto_uzumaki', script: 'buildNarutoSprites.mjs' },
  { id: 'sasuke_uchiha', script: 'buildSasukeSprites.mjs' },
  { id: 'goku_saiyan', script: 'buildGokuSprites.mjs' },
  { id: 'vegeta_prince', script: 'buildVegetaSprites.mjs' },
] as const;

function parsePngInfo(filePath: string) {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8)).toEqual(
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  );
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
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
    offset += 12 + len;
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    expect(filter).toBe(0);
    raw.copy(rgba, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1));
  }
  return { width, height, bitDepth, colorType, rgba };
}

describe('Lote 2K — Producción e integración de spritesheets V3.1 (64×96, 8×4, 24 frames)', () => {
  it('integra los 7 avatares en AVATAR_CATALOG con precios consistentes', () => {
    expect(AVATAR_CATALOG.map((a) => a.id)).toEqual([
      'classic_climber',
      'luffy_strawhat',
      'zoro_santoryu',
      'naruto_uzumaki',
      'sasuke_uchiha',
      'goku_saiyan',
      'vegeta_prince',
    ]);
    for (const entry of PRODUCED_AVATARS) {
      const av = AVATAR_CATALOG.find((a) => a.id === entry.id);
      expect(av?.price).toBe(300);
      expect(av?.unlockedByDefault).toBe(false);
    }
  });

  for (const entry of PRODUCED_AVATARS) {
    it(`valida assets, transparencia, dimensiones y anclas de ${entry.id}`, () => {
      const dir = path.join(AVATARS_ROOT, entry.id);
      const sheetPath = path.join(dir, 'spritesheet.png');
      const portraitPath = path.join(dir, 'portrait.png');
      const metadataPath = path.join(dir, 'metadata.json');
      const scriptPath = path.join(dir, 'source', entry.script);

      expect(fs.existsSync(sheetPath)).toBe(true);
      expect(fs.existsSync(portraitPath)).toBe(true);
      expect(fs.existsSync(metadataPath)).toBe(true);
      expect(fs.existsSync(scriptPath)).toBe(true);

      const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
      expect(metadata.avatarId).toBe(entry.id);
      expect(metadata.licenseStatus).toBe('internal_prototype_requires_license');
      expect(metadata.frameWidth).toBe(64);
      expect(metadata.frameHeight).toBe(96);
      expect(metadata.sheetWidth).toBe(512);
      expect(metadata.sheetHeight).toBe(384);
      expect(metadata.columns).toBe(8);
      expect(metadata.rows).toBe(4);
      expect(metadata.anchor).toEqual({ x: 32, y: 91 });
      expect(metadata.transparentBackground).toBe(true);
      expect(metadata.animations.idle.frameCount).toBe(6);
      expect(metadata.animations.climb.frameCount).toBe(8);
      expect(metadata.animations.land.frameCount).toBe(4);
      expect(metadata.animations.victory.frameCount).toBe(6);

      const sheet = parsePngInfo(sheetPath);
      expect(sheet.width).toBe(512);
      expect(sheet.height).toBe(384);
      expect(sheet.bitDepth).toBe(8);
      expect(sheet.colorType).toBe(6);
      // Top-left corner of frame 0 must be transparent
      expect(sheet.rgba[3]).toBe(0);

      // Verify each of the 24 populated animation cells (6 + 8 + 4 + 6) has opaque sprite pixels
      const rowCounts = [6, 8, 4, 6];
      for (let row = 0; row < rowCounts.length; row += 1) {
        for (let col = 0; col < rowCounts[row]; col += 1) {
          let opaqueCount = 0;
          for (let y = row * 96; y < (row + 1) * 96; y += 1) {
            for (let x = col * 64; x < (col + 1) * 64; x += 1) {
              if (sheet.rgba[(y * 512 + x) * 4 + 3] >= 240) {
                opaqueCount += 1;
              }
            }
          }
          expect(opaqueCount).toBeGreaterThan(200);
        }
      }

      const portrait = parsePngInfo(portraitPath);
      expect(portrait.width).toBe(64);
      expect(portrait.height).toBe(64);
      expect(portrait.bitDepth).toBe(8);
      expect(portrait.colorType).toBe(6);
      expect(portrait.rgba[3]).toBe(0);
    });
  }

  it('acota LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX para que no afecte a personajes sin elastic-grapple', () => {
    const luffySample = sampleAscentFrame({
      elapsedMs: 420,
      originX: 120,
      originY: 300,
      destX: 120,
      destY: 200,
      anticipationMs: 200,
      travelMs: 500,
      landingMs: 220,
      orientation: 'vertical',
      isChibi: true,
      hasElasticTether: true,
      spriteScale: 1,
    });
    expect(luffySample.spriteOffsetY).toBe(
      LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX[luffySample.frameIndex ?? 0]
    );

    const nonLuffySample = sampleAscentFrame({
      elapsedMs: 420,
      originX: 120,
      originY: 300,
      destX: 120,
      destY: 200,
      anticipationMs: 200,
      travelMs: 500,
      landingMs: 220,
      orientation: 'vertical',
      isChibi: true,
      hasElasticTether: false,
      spriteScale: 1,
    });
    expect(nonLuffySample.spriteOffsetY).toBe(0);
  });
});
