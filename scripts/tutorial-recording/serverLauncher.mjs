import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

/**
 * Spawns the isolated local production server (dist/ + Express + WS + in-memory PGlite)
 * on an ephemeral port on 127.0.0.1, never touching localhost:3000 or Neon.
 */
export async function startIsolatedProdServer() {
  const tsxCli = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const scriptPath = path.join(__dirname, 'startIsolatedProdServer.ts');

  const env = { ...process.env };
  delete env.DATABASE_URL;
  delete env.POSTGRES_URL;
  delete env.NEON_DATABASE_URL;

  const child = spawn(process.execPath, [tsxCli, scriptPath], {
    cwd: REPO_ROOT,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const meta = await new Promise((resolve, reject) => {
    let buffer = '';
    let stderrBuf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timeout esperando __SERVER_READY__. stderr=${stderrBuf.slice(0, 500)}`));
    }, 30000);

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const marker = '__SERVER_READY__';
      const idx = buffer.indexOf(marker);
      if (idx !== -1) {
        const lineEnd = buffer.indexOf('\n', idx);
        if (lineEnd !== -1) {
          clearTimeout(timer);
          const jsonStr = buffer.slice(idx + marker.length, lineEnd).trim();
          try {
            resolve(JSON.parse(jsonStr));
          } catch (err) {
            reject(err);
          }
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`El servidor aislado salió antes de estar listo (code=${code}). stderr=${stderrBuf.slice(0, 600)}`));
    });
  });

  const close = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null || child.killed) {
        resolve();
        return;
      }
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 4000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        child.stdin.end();
        child.kill('SIGTERM');
      } catch {
        resolve();
      }
    });

  return { url: meta.url, meta, close };
}
