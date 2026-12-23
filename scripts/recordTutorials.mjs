#!/usr/bin/env node
/**
 * Reusable Playwright tutorial recorder for ANIME TOWER.
 *
 * Uses `playwright` (`page.screencast.start/stop`) directly — no `@playwright/test`.
 *
 * Lote 3 dual-profile example (zero DEV buttons + isolated in-memory PGlite):
 *   node scripts/recordTutorials.mjs \
 *     --scenes=classic-1,classic-2,classic-3,infinite-1,infinite-2,infinite-3,daily-1,daily-2,daily-3 \
 *     --profile=dual --isolated-prod --batch-layout --show-actions \
 *     --out-dir=%LOCALAPPDATA%\AnimeTower\tutorial-batches\lot-3
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { CLASSIC_SCENES, seedDeterministicRandom, seedTutorialSeen } from './tutorial-recording/scenes/classic.mjs';
import { DAILY_SCENES } from './tutorial-recording/scenes/daily.mjs';
import { INFINITE_SCENES } from './tutorial-recording/scenes/infinite.mjs';
import { SURVIVAL_SCENES } from './tutorial-recording/scenes/survival.mjs';
import { TOWER_RUSH_SCENES } from './tutorial-recording/scenes/towerRush.mjs';
import { TOURNAMENT_SCENES } from './tutorial-recording/scenes/tournament.mjs';
import { VERSUS_SCENES } from './tutorial-recording/scenes/versus.mjs';
import { startIsolatedProdServer } from './tutorial-recording/serverLauncher.mjs';

const ALL_SCENES = {
  ...CLASSIC_SCENES,
  ...INFINITE_SCENES,
  ...DAILY_SCENES,
  ...VERSUS_SCENES,
  ...SURVIVAL_SCENES,
  ...TOWER_RUSH_SCENES,
  ...TOURNAMENT_SCENES,
};

function parseArgs(argv) {
  const args = {
    scenes: ['classic-1', 'classic-2'],
    formats: ['webm', 'mp4'],
    sizes: ['960x540', '1280x720'],
    profile: null, // 'dual' => MP4/AV1 1280x720 + WebM/VP9 960x540 (quality 62) + poster.webp
    mp4Size: '1280x720',
    webmSize: '960x540',
    fps: 25,
    webmQuality: 62,
    posterQuality: 82,
    baseUrl: 'http://localhost:3000',
    outDir: process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'AnimeTower', 'tutorial-pilot')
      : path.join(os.tmpdir(), 'anime-tower-tutorial-pilot'),
    showActions: false,
    isolatedProd: false,
    batchLayout: false,
    seed: 20261219,
  };

  for (const raw of argv) {
    if (raw === '--show-actions') {
      args.showActions = true;
      continue;
    }
    if (raw === '--isolated-prod') {
      args.isolatedProd = true;
      continue;
    }
    if (raw === '--batch-layout') {
      args.batchLayout = true;
      continue;
    }
    const eqIdx = raw.indexOf('=');
    if (eqIdx === -1) continue;
    const flag = raw.slice(0, eqIdx);
    const val = raw.slice(eqIdx + 1);
    if (!val) continue;
    switch (flag) {
      case '--scenes':
        args.scenes = val.split(',').map((s) => s.trim()).filter(Boolean);
        break;
      case '--formats':
        args.formats = val.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        break;
      case '--sizes':
        args.sizes = val.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        break;
      case '--profile':
        args.profile = val.trim().toLowerCase();
        break;
      case '--mp4-size':
        args.mp4Size = val.trim().toLowerCase();
        break;
      case '--webm-size':
        args.webmSize = val.trim().toLowerCase();
        break;
      case '--fps':
        args.fps = Number(val);
        break;
      case '--webm-quality':
        args.webmQuality = Number(val);
        break;
      case '--poster-quality':
        args.posterQuality = Number(val);
        break;
      case '--base-url':
        args.baseUrl = val.replace(/\/+$/, '');
        break;
      case '--out-dir':
        args.outDir = path.resolve(val);
        break;
      case '--seed':
        args.seed = Number(val);
        break;
      default:
        break;
    }
  }
  return args;
}

function parseSize(sizeStr) {
  const match = /^(\d+)x(\d+)$/.exec(sizeStr);
  if (!match) throw new Error(`Tamaño inválido: "${sizeStr}" (esperado WxH)`);
  return { width: Number(match[1]), height: Number(match[2]), label: sizeStr };
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function formatMb(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(3));
}

function buildRenderTargets(args) {
  if (args.profile === 'dual') {
    return [
      { format: 'mp4', size: parseSize(args.mp4Size) },
      { format: 'webm', size: parseSize(args.webmSize) },
    ];
  }
  const targets = [];
  for (const sizeStr of args.sizes) {
    const size = parseSize(sizeStr);
    for (const format of args.formats) {
      if (format !== 'webm' && format !== 'mp4') {
        throw new Error(`Formato no soportado: "${format}"`);
      }
      targets.push({ format, size });
    }
  }
  return targets;
}

async function startStaticServer(rootDir) {
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.join(rootDir, safePath);
    if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const mime =
      ext === '.webm'
        ? 'video/webm'
        : ext === '.mp4'
          ? 'video/mp4'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.jpg' || ext === '.jpeg'
              ? 'image/jpeg'
              : 'application/octet-stream';
    const stat = fs.statSync(fullPath);
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(fullPath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function validateVideoInChromium(browser, staticUrl, relativePath) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    const videoUrl = `${staticUrl}/${relativePath.replace(/\\/g, '/')}`;
    await page.setContent(`
      <!doctype html>
      <html>
        <body style="margin:0;background:#111;display:flex;align-items:center;justify-content:center;height:100vh;">
          <video id="v" src="${videoUrl}" muted playsinline preload="auto" controls style="max-width:100%;max-height:100%;"></video>
        </body>
      </html>
    `);

    return await page.evaluate(async () => {
      const v = document.getElementById('v');
      const events = [];
      let errorMsg = null;

      await new Promise((resolve) => {
        const timeout = setTimeout(resolve, 10000);
        const done = () => {
          clearTimeout(timeout);
          resolve();
        };
        v.addEventListener('loadedmetadata', () => events.push('loadedmetadata'));
        v.addEventListener('canplay', () => {
          events.push('canplay');
          done();
        });
        v.addEventListener('error', () => {
          events.push('error');
          errorMsg = v.error ? `${v.error.code}: ${v.error.message || 'decode error'}` : 'unknown error';
          done();
        });
        if (v.readyState >= 3) done();
      });

      let played = false;
      try {
        await v.play();
        await new Promise((r) => setTimeout(r, 250));
        played = !v.paused && v.currentTime > 0;
        v.pause();
      } catch (err) {
        errorMsg = errorMsg ?? String(err);
      }

      return {
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        duration: Number.isFinite(v.duration) ? Number(v.duration.toFixed(3)) : null,
        readyState: v.readyState,
        events,
        played,
        error: errorMsg,
      };
    });
  } finally {
    await context.close();
  }
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const targets = buildRenderTargets(args);
  ensureDir(args.outDir);

  let isolatedServer = null;
  let effectiveBaseUrl = args.baseUrl;
  let serverMeta = null;

  if (args.isolatedProd) {
    console.log('[recordTutorials] Launching isolated local production server (dist/ + in-memory PGlite)...');
    isolatedServer = await startIsolatedProdServer();
    effectiveBaseUrl = isolatedServer.url;
    serverMeta = isolatedServer.meta;
    console.log(
      `[recordTutorials] Isolated server ready at ${effectiveBaseUrl} (driver=${serverMeta.driver}, migrations=${serverMeta.migrationsApplied}, daily=${serverMeta.todayUtc}/${serverMeta.topicId}, ranking=${serverMeta.rankingCount})`
    );
  }

  console.log('[recordTutorials] Output directory:', args.outDir);
  console.log('[recordTutorials] Scenes:', args.scenes.join(', '));
  console.log('[recordTutorials] Targets:', targets.map((t) => `${t.format}:${t.size.label}`).join(', '));

  const results = [];
  const posters = [];
  const posterCaptured = new Set();

  let browser = null;
  try {
    browser = await chromium.launch({ headless: true });

    for (const sceneId of args.scenes) {
      const scene = ALL_SCENES[sceneId];
      if (!scene) {
        throw new Error(`Escena desconocida: "${sceneId}". Disponibles: ${Object.keys(ALL_SCENES).join(', ')}`);
      }

      for (const target of targets) {
        const { format, size } = target;
        const targetDir = args.batchLayout
          ? path.join(args.outDir, scene.modeId)
          : path.join(args.outDir, format);
        ensureDir(targetDir);

        const fileName = args.batchLayout
          ? `${scene.id}.${format}`
          : `${scene.id}-${size.label}.${format}`;
        const outputPath = path.join(targetDir, fileName);

        const postersDir = args.batchLayout
          ? path.join(args.outDir, scene.modeId)
          : path.join(args.outDir, 'posters');
        ensureDir(postersDir);

        console.log(`\n[record] ${scene.id} | ${format.toUpperCase()} | ${size.label}`);

        const context = await browser.newContext({
          viewport: { width: 1280, height: 720 },
          deviceScaleFactor: 1,
          reducedMotion: 'no-preference',
        });

        let page = null;
        let started = false;
        let prepared = null;
        const startedAt = Date.now();
        let recordElapsedMs = null;
        let recordError = null;
        let devButtonsDetected = false;

        try {
          await seedTutorialSeen(context);
          await seedDeterministicRandom(context, args.seed);
          page = await context.newPage();

          prepared = await scene.prepare(page, {
            baseUrl: effectiveBaseUrl,
            serverMeta,
            format,
            browser,
            seed: args.seed,
          });

          // Confirm zero DEV buttons are visible when recording in isolated production mode.
          devButtonsDetected = await page.evaluate(() => {
            const text = document.body.innerText || '';
            return text.includes('DEV · AVATARES') || text.includes('DEV · STAGE LAB');
          });
          if (devButtonsDetected) {
            console.warn(`  [warn] DEV buttons detected during ${scene.id} (${format})!`);
          }

          if (args.showActions) {
            await page.screencast.showActions({ cursor: 'pointer', duration: 400 });
          }

          const screencastOpts = {
            path: outputPath,
            size: { width: size.width, height: size.height },
            fps: args.fps,
          };
          if (format === 'webm') {
            screencastOpts.quality = args.webmQuality;
          }

          const recordStart = Date.now();
          await page.screencast.start(screencastOpts);
          started = true;

          const capturePoster = async () => {
            if (posterCaptured.has(scene.id)) return;
            posterCaptured.add(scene.id);
            const webpPath = path.join(
              postersDir,
              args.batchLayout ? `${scene.id}.poster.webp` : `${scene.id}.webp`
            );
            await page.screenshot({ path: webpPath, type: 'webp', quality: args.posterQuality });
            const webpStat = fs.statSync(webpPath);
            posters.push({
              sceneId: scene.id,
              modeId: scene.modeId,
              format: 'webp',
              path: webpPath,
              relativePath: path.relative(args.outDir, webpPath).replace(/\\/g, '/'),
              bytes: webpStat.size,
              mb: formatMb(webpStat.size),
              quality: args.posterQuality,
            });
            console.log(`  [poster] ${path.basename(webpPath)} (${webpStat.size} B)`);
          };

          await scene.record(page, {
            capturePoster,
            prepared,
            baseUrl: effectiveBaseUrl,
            serverMeta,
            format,
          });
          recordElapsedMs = Date.now() - recordStart;
        } catch (err) {
          recordError = err instanceof Error ? err.message : String(err);
          console.error(`  [error] ${scene.id} ${format} ${size.label}: ${recordError}`);
        } finally {
          if (started && page) {
            try {
              await page.screencast.stop();
            } catch (stopErr) {
              console.error('  [stop error]', stopErr);
            }
          }
          if (prepared && Array.isArray(prepared.extraContexts)) {
            for (const extraCtx of prepared.extraContexts) {
              try {
                await extraCtx.close();
              } catch {
                // ignore
              }
            }
          }
          await context.close();
        }

        const wallElapsedMs = Date.now() - startedAt;
        const exists = fs.existsSync(outputPath);
        const bytes = exists ? fs.statSync(outputPath).size : 0;

        results.push({
          sceneId: scene.id,
          modeId: scene.modeId,
          title: scene.title,
          format,
          codecNote: format === 'webm' ? 'VP9 (screencast)' : 'AV1 (Chromium built-in)',
          requestedSize: size.label,
          viewport: '1280x720',
          configuredFps: args.fps,
          webmQualityApplied: format === 'webm' ? args.webmQuality : null,
          showActions: args.showActions,
          devButtonsDetected,
          path: outputPath,
          relativePath: path.relative(args.outDir, outputPath).replace(/\\/g, '/'),
          exists,
          bytes,
          mb: formatMb(bytes),
          recordElapsedMs,
          wallElapsedMs,
          recordError,
          validation: null,
        });
      }
    }

    // Validate playback of every generated clip inside Chromium
    const server = await startStaticServer(args.outDir);
    try {
      for (const entry of results) {
        if (!entry.exists || entry.bytes === 0) continue;
        entry.validation = await validateVideoInChromium(browser, server.url, entry.relativePath);
        const v = entry.validation;
        console.log(
          `[validate] ${entry.relativePath} -> ${v.videoWidth}x${v.videoHeight} | dur=${v.duration}s | rec=${entry.recordElapsedMs}ms | ${entry.mb} MB | played=${v.played} | err=${v.error ?? 'none'}`
        );
      }
    } finally {
      await server.close();
    }
  } finally {
    if (browser) {
      await browser.close();
    }
    if (isolatedServer) {
      await isolatedServer.close();
      console.log('[recordTutorials] Isolated PGlite server closed.');
    }
  }

  const totalVideoBytes = results.reduce((sum, r) => sum + (r.bytes || 0), 0);
  const totalPosterBytes = posters.reduce((sum, p) => sum + (p.bytes || 0), 0);

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: effectiveBaseUrl,
    isolatedProd: args.isolatedProd,
    serverInfo: serverMeta
      ? {
          driver: serverMeta.driver,
          migrationsApplied: serverMeta.migrationsApplied,
          todayUtc: serverMeta.todayUtc,
          topicId: serverMeta.topicId,
          topicName: serverMeta.topicName,
          generatorVersion: serverMeta.generatorVersion,
          rankingCount: serverMeta.rankingCount,
        }
      : null,
    outDir: args.outDir,
    profile: args.profile,
    seed: args.seed,
    configuredFps: args.fps,
    webmQuality: args.webmQuality,
    posterQuality: args.posterQuality,
    showActions: args.showActions,
    totals: {
      videos: results.length,
      posters: posters.length,
      totalVideoBytes,
      totalVideoMb: formatMb(totalVideoBytes),
      totalPosterBytes,
      totalPosterMb: formatMb(totalPosterBytes),
      totalBytes: totalVideoBytes + totalPosterBytes,
      totalMb: formatMb(totalVideoBytes + totalPosterBytes),
    },
    results,
    posters,
  };

  const reportName = args.batchLayout ? 'report.json' : 'pilot-report.json';
  const reportPath = path.join(args.outDir, reportName);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n[recordTutorials] Report written to: ${reportPath}`);
}

run().catch((err) => {
  console.error('[recordTutorials] Fatal error:', err);
  process.exit(1);
});
