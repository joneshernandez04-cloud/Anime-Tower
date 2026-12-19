import { PGlite } from '@electric-sql/pglite';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  generateDailyChallengeDefinition,
  type DailyChallengeDefinition,
} from '../src/server/dailyChallengeQuestionProvider.ts';
import { DailyChallengeRepository } from '../src/server/dailyChallengeRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import { DatabaseUnavailableError } from '../src/server/db/types.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function mustGenerate(date: string, topicIdOverride?: string): DailyChallengeDefinition {
  const res = generateDailyChallengeDefinition({
    challengeDate: date,
    topicIdOverride,
    createdAt: `${date}T00:00:00.000Z`,
  });
  if (!res.ok) {
    throw new Error(`Expected valid generation for ${date}: ${res.message}`);
  }
  return res.definition;
}

describe('DailyChallengeRepository & migration 011_daily_challenge.sql', () => {
  let db: PgliteTestDatabase;
  let repo: DailyChallengeRepository;

  beforeEach(async () => {
    db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    repo = new DailyChallengeRepository(db);
  });

  afterEach(async () => {
    await db.close();
  });

  it('inserts and retrieves a frozen daily challenge definition accurately', async () => {
    const def = mustGenerate('2026-12-19', 'one-punch-man');
    expect(await repo.hasChallengeForDate('2026-12-19')).toBe(false);
    expect(await repo.getChallengeByDate('2026-12-19')).toBeNull();

    const { challenge, created } = await repo.createChallengeIfNotExists(def);
    expect(created).toBe(true);
    expect(challenge.id).toBeTruthy();
    expect(challenge.challengeDate).toBe('2026-12-19');
    expect(challenge.topicId).toBe('one-punch-man');
    expect(challenge.questions).toHaveLength(7);
    expect(challenge.witnessRouteCanonicalIds).toHaveLength(7);
    expect(challenge.questions[6].allowedCanonicalIds).toHaveLength(1);

    expect(await repo.hasChallengeForDate('2026-12-19')).toBe(true);
    const loaded = await repo.getChallengeByDate('2026-12-19');
    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe(challenge.id);
    expect(loaded?.seedHash).toBe(def.seedHash);
    expect(loaded?.questions).toEqual(def.questions);
  });

  it('never overwrites an already frozen challenge even if bank or generator changes', async () => {
    const original = mustGenerate('2026-12-20', 'bleach');
    const first = await repo.createChallengeIfNotExists(original);
    expect(first.created).toBe(true);

    const changed = {
      ...mustGenerate('2026-12-20', 'haikyuu'),
      generatorVersion: 'daily-expert-v2-modified',
    };
    const second = await repo.createChallengeIfNotExists(changed);
    expect(second.created).toBe(false);
    expect(second.challenge.id).toBe(first.challenge.id);
    expect(second.challenge.topicId).toBe('bleach');
    expect(second.challenge.generatorVersion).toBe('daily-expert-v1');
    expect(second.challenge.seedHash).toBe(original.seedHash);
  });

  it('handles concurrent creation attempts idempotently', async () => {
    const defA = mustGenerate('2026-12-21', 'attack-on-titan');
    const defB = mustGenerate('2026-12-21', 'demon-slayer');

    const [resA, resB] = await Promise.all([
      repo.createChallengeIfNotExists(defA),
      repo.createChallengeIfNotExists(defB),
    ]);

    expect([resA.created, resB.created].filter(Boolean)).toHaveLength(1);
    expect(resA.challenge.id).toBe(resB.challenge.id);
    expect(resA.challenge.topicId).toBe(resB.challenge.topicId);

    const countRes = await db.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM daily_challenges WHERE challenge_date = '2026-12-21'::date`
    );
    expect(Number(countRes.rows[0].count)).toBe(1);
  });

  it('enforces uniqueness and referential integrity on daily_challenge_attempts', async () => {
    const def = mustGenerate('2026-12-22', 'frieren');
    const { challenge } = await repo.createChallengeIfNotExists(def);

    const playerId = crypto.randomUUID();
    await db.query(
      `
      INSERT INTO players (id, username, username_normalized, display_name)
      VALUES ($1, 'daily_tester', 'daily_tester', 'Daily Tester')
      `,
      [playerId]
    );

    const attemptId = crypto.randomUUID();
    await db.query(
      `
      INSERT INTO daily_challenge_attempts (
        id, daily_challenge_id, player_id, challenge_date, status,
        current_floor, floors_completed, total_time_ms, floor_started_at, floor_ends_at
      )
      VALUES ($1, $2, $3, $4::date, 'in_progress', 1, 0, 0, NOW(), NOW() + INTERVAL '30 seconds')
      `,
      [attemptId, challenge.id, playerId, challenge.challengeDate]
    );

    // Duplicate (player_id, challenge_date) must fail
    await expect(
      db.query(
        `
        INSERT INTO daily_challenge_attempts (
          id, daily_challenge_id, player_id, challenge_date, status,
          current_floor, floors_completed, total_time_ms, floor_started_at, floor_ends_at
        )
        VALUES ($1, $2, $3, $4::date, 'in_progress', 1, 0, 0, NOW(), NOW() + INTERVAL '30 seconds')
        `,
        [crypto.randomUUID(), challenge.id, playerId, challenge.challengeDate]
      )
    ).rejects.toThrow();

    // Finished status without finished_at must fail CHECK constraint
    await expect(
      db.query(
        `UPDATE daily_challenge_attempts SET status = 'completed', finished_at = NULL WHERE id = $1`,
        [attemptId]
      )
    ).rejects.toThrow();
  });

  it('honestly fails with DatabaseUnavailableError when DisabledDatabase is used', async () => {
    const disabledRepo = new DailyChallengeRepository(new DisabledDatabase());
    const def = mustGenerate('2026-12-23', 'blue-lock');

    await expect(disabledRepo.hasChallengeForDate('2026-12-23')).rejects.toBeInstanceOf(
      DatabaseUnavailableError
    );
    await expect(disabledRepo.getChallengeByDate('2026-12-23')).rejects.toBeInstanceOf(
      DatabaseUnavailableError
    );
    await expect(
      disabledRepo.createChallengeIfNotExists(def)
    ).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });
});
