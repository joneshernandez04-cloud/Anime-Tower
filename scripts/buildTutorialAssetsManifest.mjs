#!/usr/bin/env node
/**
 * Lote 6 QA & Asset Manifest Builder for ANIME TOWER.
 *
 * Copies all 66 approved tutorial assets (22 steps × [mp4, webm, poster.webp])
 * from the preserved batch folders into:
 *   %LOCALAPPDATA%\AnimeTower\tutorial-assets-v2\
 * Computes exact byte sizes + SHA-256 checksums, verifies every single copy
 * matches its source checksum, and writes `manifest.json` using relative &
 * future public `/tutorials/...` paths only (zero Windows absolute paths).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const LOCAL_APP = process.env.LOCALAPPDATA || os.tmpdir();
const BATCHES_DIR = path.join(LOCAL_APP, 'AnimeTower', 'tutorial-batches');
const DEST_DIR = path.join(LOCAL_APP, 'AnimeTower', 'tutorial-assets-v2');

// Exact approved source per mode/step (never uses old failed tournament-1 or pilot Lote 2)
const SOURCES = {
  'classic-1': { dir: path.join(BATCHES_DIR, 'lot-3', 'classic'), modeId: 'classic', origin: 'lot-3' },
  'classic-2': { dir: path.join(BATCHES_DIR, 'lot-3', 'classic'), modeId: 'classic', origin: 'lot-3' },
  'classic-3': { dir: path.join(BATCHES_DIR, 'lot-3', 'classic'), modeId: 'classic', origin: 'lot-3' },
  'infinite-1': { dir: path.join(BATCHES_DIR, 'lot-3', 'infinite'), modeId: 'infinite', origin: 'lot-3' },
  'infinite-2': { dir: path.join(BATCHES_DIR, 'lot-3', 'infinite'), modeId: 'infinite', origin: 'lot-3' },
  'infinite-3': { dir: path.join(BATCHES_DIR, 'lot-3', 'infinite'), modeId: 'infinite', origin: 'lot-3' },
  'daily-1': { dir: path.join(BATCHES_DIR, 'lot-6-rerec', 'daily'), modeId: 'daily', origin: 'lot-6-rerec' },
  'daily-2': { dir: path.join(BATCHES_DIR, 'lot-3', 'daily'), modeId: 'daily', origin: 'lot-3' },
  'daily-3': { dir: path.join(BATCHES_DIR, 'lot-3', 'daily'), modeId: 'daily', origin: 'lot-3' },
  'versus-1': { dir: path.join(BATCHES_DIR, 'lot-6-rerec', 'versus'), modeId: 'versus', origin: 'lot-6-rerec' },
  'versus-2': { dir: path.join(BATCHES_DIR, 'lot-6-rerec', 'versus'), modeId: 'versus', origin: 'lot-6-rerec' },
  'versus-3': { dir: path.join(BATCHES_DIR, 'lot-4', 'versus'), modeId: 'versus', origin: 'lot-4' },
  'survival-1': { dir: path.join(BATCHES_DIR, 'lot-4', 'survival'), modeId: 'survival', origin: 'lot-4' },
  'survival-2': { dir: path.join(BATCHES_DIR, 'lot-4', 'survival'), modeId: 'survival', origin: 'lot-4' },
  'survival-3': { dir: path.join(BATCHES_DIR, 'lot-4', 'survival'), modeId: 'survival', origin: 'lot-4' },
  'rush-1': { dir: path.join(BATCHES_DIR, 'lot-5', 'tower-rush'), modeId: 'tower-rush', origin: 'lot-5' },
  'rush-2': { dir: path.join(BATCHES_DIR, 'lot-5', 'tower-rush'), modeId: 'tower-rush', origin: 'lot-5' },
  'rush-3': { dir: path.join(BATCHES_DIR, 'lot-5', 'tower-rush'), modeId: 'tower-rush', origin: 'lot-5' },
  'tournament-1': { dir: path.join(BATCHES_DIR, 'lot-6-rerec', 'tournament'), modeId: 'tournament', origin: 'lot-6-rerec' },
  'tournament-2': { dir: path.join(BATCHES_DIR, 'lot-5-final', 'tournament'), modeId: 'tournament', origin: 'lot-5-final' },
  'tournament-3': { dir: path.join(BATCHES_DIR, 'lot-5-final', 'tournament'), modeId: 'tournament', origin: 'lot-5-final' },
  'tournament-4': { dir: path.join(BATCHES_DIR, 'lot-6-rerec', 'tournament'), modeId: 'tournament', origin: 'lot-6-rerec' },
};

function sha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function loadCatalogMetadata() {
  const inline = `
    import { MODE_TUTORIALS, ALL_TUTORIAL_MODE_IDS } from './src/game/modeTutorials.ts';
    console.log('__CAT__' + JSON.stringify({ ids: ALL_TUTORIAL_MODE_IDS, tutorials: MODE_TUTORIALS }));
  `;
  const tsxCli = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const raw = execFileSync(process.execPath, [tsxCli, '-e', inline], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  const marker = '__CAT__';
  const idx = raw.lastIndexOf(marker);
  if (idx === -1) throw new Error('No se pudo leer modeTutorials.ts');
  return JSON.parse(raw.slice(idx + marker.length).trim());
}

function readReportMap(reportFile) {
  if (!fs.existsSync(reportFile)) return new Map();
  const data = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  const map = new Map();
  for (const r of data.results ?? []) {
    map.set(`${r.sceneId}:${r.format}`, r);
  }
  return map;
}

const reportMaps = {
  'lot-3': readReportMap(path.join(BATCHES_DIR, 'lot-3', 'report.json')),
  'lot-4': readReportMap(path.join(BATCHES_DIR, 'lot-4', 'report.json')),
  'lot-5': readReportMap(path.join(BATCHES_DIR, 'lot-5', 'report.json')),
  'lot-5-final': readReportMap(path.join(BATCHES_DIR, 'lot-5-final', 'report.json')),
  'lot-6-rerec': readReportMap(path.join(BATCHES_DIR, 'lot-6-rerec', 'report.json')),
};

const catalog = loadCatalogMetadata();
fs.mkdirSync(DEST_DIR, { recursive: true });

let totalBytes = 0;
let videoCount = 0;
let posterCount = 0;
let checksumMismatches = 0;
const modesOut = [];

for (const modeId of catalog.ids) {
  const def = catalog.tutorials[modeId];
  const destModeDir = path.join(DEST_DIR, modeId);
  fs.mkdirSync(destModeDir, { recursive: true });

  const stepsOut = [];
  for (const step of def.steps) {
    const src = SOURCES[step.id];
    if (!src) throw new Error(`Falta mapeo de origen para paso "${step.id}"`);

    const buildAsset = (ext, format, mimeType, kind) => {
      const fileName = kind === 'poster' ? `${step.id}.poster.webp` : `${step.id}.${ext}`;
      const srcPath = path.join(src.dir, fileName);
      const dstPath = path.join(destModeDir, fileName);
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Falta archivo de origen: ${srcPath}`);
      }
      fs.copyFileSync(srcPath, dstPath);
      const srcHash = sha256(srcPath);
      const dstHash = sha256(dstPath);
      if (srcHash !== dstHash) {
        checksumMismatches += 1;
        throw new Error(`Checksum mismatch en ${fileName}`);
      }
      const stat = fs.statSync(dstPath);
      totalBytes += stat.size;
      const relPath = `${modeId}/${fileName}`;
      const publicPath = `/tutorials/${relPath}`;

      if (kind === 'poster') {
        posterCount += 1;
        return {
          relativePath: relPath,
          publicPath,
          format: 'webp',
          mimeType,
          width: 1280,
          height: 720,
          aspectRatio: '16:9',
          bytes: stat.size,
          sha256: dstHash,
          originBatch: src.origin,
          qaStatus: 'approved',
        };
      }

      videoCount += 1;
      const meta = reportMaps[src.origin]?.get(`${step.id}:${format}`);
      return {
        relativePath: relPath,
        publicPath,
        format,
        codec: format === 'mp4' ? 'av1' : 'vp9',
        mimeType,
        width: meta?.validation?.videoWidth ?? (format === 'mp4' ? 1280 : 960),
        height: meta?.validation?.videoHeight ?? (format === 'mp4' ? 720 : 540),
        aspectRatio: '16:9',
        durationMs: meta?.validation?.duration ? Math.round(meta.validation.duration * 1000) : null,
        configuredFps: meta?.configuredFps ?? 25,
        measuredFps: null,
        bytes: stat.size,
        sha256: dstHash,
        originBatch: src.origin,
        devButtonsDetected: meta?.devButtonsDetected ?? false,
        playbackVerifiedChromium: Boolean(meta?.validation?.played && !meta?.validation?.error),
        qaStatus: 'approved',
      };
    };

    stepsOut.push({
      id: step.id,
      title: step.title,
      alt: `${def.title} — ${step.title}`,
      media: {
        mp4: buildAsset('mp4', 'mp4', 'video/mp4', 'video'),
        webm: buildAsset('webm', 'webm', 'video/webm', 'video'),
        poster: buildAsset('webp', 'webp', 'image/webp', 'poster'),
      },
    });
  }

  modesOut.push({
    modeId,
    title: def.title,
    steps: stepsOut,
  });
}

const totalMb = Number((totalBytes / (1024 * 1024)).toFixed(3));
const manifest = {
  schemaVersion: 1,
  tutorialVersion: 2,
  generatedAt: new Date().toISOString(),
  modeCount: modesOut.length,
  stepCount: modesOut.reduce((s, m) => s + m.steps.length, 0),
  videoCount,
  posterCount,
  totalAssetCount: videoCount + posterCount,
  totalBytes,
  totalMb,
  checksumMismatches,
  qaStatus: checksumMismatches === 0 && videoCount === 44 && posterCount === 22 ? 'approved' : 'incomplete',
  modes: modesOut,
};

const manifestPath = path.join(DEST_DIR, 'manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

console.log('[buildTutorialAssetsManifest] Done!');
console.log('  Destination:', DEST_DIR);
console.log('  Manifest:', manifestPath);
console.log(`  Modes: ${manifest.modeCount} | Steps: ${manifest.stepCount} | Videos: ${manifest.videoCount} | Posters: ${manifest.posterCount}`);
console.log(`  Total: ${manifest.totalBytes} bytes (${manifest.totalMb} MB) | Mismatches: ${manifest.checksumMismatches} | Status: ${manifest.qaStatus}`);
