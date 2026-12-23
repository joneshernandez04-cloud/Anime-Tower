import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAnimeTowerServer } from '../../src/server/createAppServer.ts';
import {
  generateDailyChallengeDefinition,
  getCurrentUtcDateString,
} from '../../src/server/dailyChallengeQuestionProvider.ts';
import { DailyChallengeRepository } from '../../src/server/dailyChallengeRepository.ts';
import { AuthRepository } from '../../src/server/db/authRepository.ts';
import { createMigratedTestDb } from '../../tests/helpers/pgliteExecutor.ts';

// Strictly isolate from any inherited DATABASE_URL / Neon configuration.
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.NEON_DATABASE_URL;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function seedSyntheticRanking(
  db: Awaited<ReturnType<typeof createMigratedTestDb>>,
  authRepo: AuthRepository,
  challengeId: string,
  challengeDate: string
): Promise<Array<{ username: string; floorsCompleted: number; totalTimeMs: number; status: string }>> {
  const entries = [
    { username: 'RikuDemo', floorsCompleted: 7, totalTimeMs: 42300, status: 'completed' },
    { username: 'HanaDemo', floorsCompleted: 7, totalTimeMs: 58900, status: 'completed' },
    { username: 'SoraDemo', floorsCompleted: 6, totalTimeMs: 74150, status: 'timeout' },
    { username: 'KiraDemo', floorsCompleted: 5, totalTimeMs: 63200, status: 'timeout' },
  ];

  const baseStartedMs = Date.now() - 30 * 60_000;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const registered = await authRepo.registerPlayer({
      username: entry.username,
      usernameNormalized: entry.username.toLowerCase(),
      displayName: entry.username,
      password: `SyntheticSeed-${i}-999!`,
    });
    const playerId = registered.player.id;
    const attemptId = crypto.randomUUID();
    const startedAt = new Date(baseStartedMs + i * 60_000).toISOString();
    const finishedAt = new Date(baseStartedMs + i * 60_000 + entry.totalTimeMs).toISOString();
    const floorEndsAt = finishedAt;

    await db.query(
      `INSERT INTO daily_challenge_attempts (
        id, daily_challenge_id, player_id, challenge_date, status,
        current_floor, floors_completed, total_time_ms,
        used_canonical_ids, used_answers_display, floor_results,
        floor_started_at, floor_ends_at, started_at, finished_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $9, $10, $9, $11)`,
      [
        attemptId,
        challengeId,
        playerId,
        challengeDate,
        entry.status,
        Math.min(7, entry.floorsCompleted === 7 ? 7 : entry.floorsCompleted + 1),
        entry.floorsCompleted,
        entry.totalTimeMs,
        startedAt,
        floorEndsAt,
        finishedAt,
      ]
    );
  }

  return entries;
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error(`No existe dist/index.html en ${DIST_DIR}. Ejecuta npm run build primero.`);
  }

  const db = await createMigratedTestDb();
  const dailyRepo = new DailyChallengeRepository(db);
  const authRepo = new AuthRepository(db, 1);

  const todayUtc = getCurrentUtcDateString(new Date());
  const challengeResult = await dailyRepo.getOrCreateChallenge(todayUtc, () => {
    const generated = generateDailyChallengeDefinition({ challengeDate: todayUtc });
    if (!generated.ok) {
      throw new Error(`No se pudo generar Daily Challenge para ${todayUtc}: ${generated.message}`);
    }
    return generated.definition;
  });
  const challenge = challengeResult.challenge;

  const rankingSeeds = await seedSyntheticRanking(db, authRepo, challenge.id, todayUtc);

  const testUser = {
    username: 'DemoPlayer',
    password: 'DemoPassword123!',
  };
  await authRepo.registerPlayer({
    username: testUser.username,
    usernameNormalized: testUser.username.toLowerCase(),
    displayName: testUser.username,
    password: testUser.password,
  });

  const instance = createAnimeTowerServer({
    database: db,
    closeDatabaseOnShutdown: true,
    enableDailyChallengeScheduler: false,
    security: {
      isProduction: false,
      allowMissingWsOrigin: true,
      rateLimits: {
        authRegister: { windowMs: 60_000, maxRequests: 100 },
        authLogin: { windowMs: 60_000, maxRequests: 100 },
        dailyChallenge: {
          today: { windowMs: 60_000, maxRequests: 120 },
          start: { windowMs: 60_000, maxRequests: 120 },
          answer: { windowMs: 60_000, maxRequests: 120 },
          ranking: { windowMs: 60_000, maxRequests: 120 },
          abandon: { windowMs: 60_000, maxRequests: 120 },
        },
      },
    },
  });

  // Serve the compiled production frontend (zero DEV buttons).
  instance.app.use(express.static(DIST_DIR));
  instance.app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });

  await new Promise<void>((resolve) => {
    instance.httpServer.listen(0, '127.0.0.1', resolve);
  });

  const address = instance.httpServer.address();
  if (!address || typeof address === 'string') {
    throw new Error('No se pudo determinar el puerto efímero del servidor local.');
  }

  const dailyAnswers = challenge.questions.map((q) => ({
    floor: q.floor,
    prompt: q.prompt,
    answers: (q.knownAnswers ?? [])
      .map((a) => a.canonicalName ?? a.aliases?.[0] ?? '')
      .filter(Boolean),
  }));

  const payload = {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    todayUtc,
    topicId: challenge.topicId,
    topicName: challenge.topicName,
    generatorVersion: challenge.generatorVersion,
    migrationsApplied: 13,
    driver: 'pglite-memory',
    testUser,
    rankingCount: rankingSeeds.length,
    dailyAnswers,
  };

  process.stdout.write(`__SERVER_READY__${JSON.stringify(payload)}\n`);

  const shutdown = () => {
    void instance.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  process.stdin.resume();
  process.stdin.once('end', shutdown);
}

main().catch((err) => {
  console.error('[startIsolatedProdServer] Fatal:', err);
  process.exit(1);
});
