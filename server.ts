import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAnimeTowerServer } from './src/server/createAppServer.ts';
import { logServerError } from './src/server/security/safeLogger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';

function parseCliFlag(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag && i + 1 < args.length) {
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

function resolvePort(): number {
  const cliPort = Number(parseCliFlag('--port'));
  if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
    return cliPort;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) {
    // In dev mode inside Cloud Run containers, PORT=8080 belongs to nginx proxy;
    // always bind the dev server to 3000 unless explicitly passed via --port.
    if (!IS_PROD && envPort === 8080) {
      return 3000;
    }
    return envPort;
  }
  return 3000;
}

const PORT = resolvePort();
const HOST = parseCliFlag('--host') ?? process.env.HOST ?? '0.0.0.0';

async function startServer() {
  const instance = createAnimeTowerServer({
    roomManagerOptions: {
      allowAllAvatarsInDev: !IS_PROD && process.env.VITEST !== 'true',
    },
  });
  const { app, httpServer } = instance;

  let viteServer: { close: () => Promise<void> } | null = null;

  if (!IS_PROD) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexFile = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('/', (_req, res) => {
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
    app.get('*', (req, res) => {
      const acceptsHtml = req.accepts('html') === 'html' && !path.extname(req.path);
      if (acceptsHtml) {
        res
          .status(404)
          .type('html')
          .send(
            '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>404 — ANIME TOWER</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#101426;color:#F7F2E7;font-family:system-ui,sans-serif;text-align:center;padding:24px"><main><h1 style="margin:0 0 8px">404 — Página no encontrada</h1><p style="margin:0 0 20px;opacity:.85">Esta ruta no existe en ANIME TOWER.</p><a href="/" style="display:inline-block;padding:10px 18px;background:#F4C869;color:#101426;text-decoration:none;font-weight:700;border-radius:6px">Volver al inicio</a></main></body></html>',
          );
        return;
      }
      res.status(404).type('text/plain').send('Not found');
    });
  }

  await Promise.race([
    instance.dailyChallengeReady,
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 5_000);
      timer.unref();
    }),
  ]);

  httpServer.listen(PORT, HOST, () => {
    console.log(`ANIME TOWER server running at http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    void instance.close().finally(() => {
      if (viteServer) {
        void viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((error) => {
  logServerError('Failed to start server', error);
  process.exit(1);
});
