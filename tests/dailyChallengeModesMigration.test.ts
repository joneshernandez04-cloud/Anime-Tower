import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { loadMigrationFiles, splitSqlStatements } from '../src/server/db/migrator';

async function applySql(pg: PGlite, sql: string) {
  for (const stmt of splitSqlStatements(sql)) {
    await pg.exec(stmt);
  }
}

describe('Lote 8 — Migración local 015_daily_challenge_modes.sql', () => {
  it('preserva íntegros los retos e intentos Experto existentes y habilita independencia Clásico/Experto', async () => {
    const pg = new PGlite();
    try {
      const migrationsDir = path.resolve(process.cwd(), 'src/server/db/migrations');
      const all = loadMigrationFiles(migrationsDir);
      const before015 = all.filter((m) => m.version < '015');
      const mig015 = all.find((m) => m.version === '015');
      expect(mig015).toBeDefined();
      expect(mig015!.name).toBe('015_daily_challenge_modes.sql');

      // 1. Aplicar migraciones 001..014 (esquema previo)
      for (const m of before015) {
        await applySql(pg, m.sql);
      }

      // 2. Sembrar jugador, reto Experto e intento Experto previos
      const playerId = crypto.randomUUID();
      const expertId = crypto.randomUUID();
      const expertAttemptId = crypto.randomUUID();
      const challengeDate = '2026-12-26';
      const questions = Array.from({ length: 7 }, (_, i) => ({ floor: i + 1, prompt: `Q${i + 1}` }));
      const witness = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'];
      const seedHash = 'a'.repeat(64);

      await pg.query(
        `INSERT INTO players (id, username, username_normalized, display_name) VALUES ($1, $2, $3, $4)`,
        [playerId, 'otaku_tester', 'otaku_tester', 'Otaku Tester']
      );
      await pg.query(
        `INSERT INTO daily_challenges (id, challenge_date, generator_version, topic_id, topic_name, seed_hash, questions_payload, witness_route)
         VALUES ($1, $2::date, 'daily-expert-v1', 'naruto', 'Naruto', $3, $4::jsonb, $5::jsonb)`,
        [expertId, challengeDate, seedHash, JSON.stringify(questions), JSON.stringify(witness)]
      );
      await pg.query(
        `INSERT INTO daily_challenge_attempts (id, daily_challenge_id, player_id, challenge_date, status, current_floor, floors_completed, total_time_ms, floor_ends_at, finished_at)
         VALUES ($1, $2, $3, $4::date, 'completed', 7, 7, 42000, NOW() + interval '30 second', NOW())`,
        [expertAttemptId, expertId, playerId, challengeDate]
      );

      // 3. Aplicar migración 015_daily_challenge_modes.sql
      const sql015 = fs.readFileSync(path.join(migrationsDir, '015_daily_challenge_modes.sql'), 'utf8');
      await applySql(pg, sql015);

      // 4. Confirmar preservación intacta del reto e intento Experto
      const preservedChallenge = await pg.query<{
        id: string;
        mode: string;
        topic_id: string;
        questions_payload: unknown[];
        witness_route: string[];
      }>(`SELECT id, mode, topic_id, questions_payload, witness_route FROM daily_challenges WHERE id = $1`, [expertId]);
      expect(preservedChallenge.rows).toHaveLength(1);
      expect(preservedChallenge.rows[0].mode).toBe('expert');
      expect(preservedChallenge.rows[0].topic_id).toBe('naruto');
      expect(preservedChallenge.rows[0].questions_payload).toEqual(questions);
      expect(preservedChallenge.rows[0].witness_route).toEqual(witness);

      const preservedAttempt = await pg.query<{
        id: string;
        mode: string;
        status: string;
        floors_completed: number;
        total_time_ms: number;
      }>(`SELECT id, mode, status, floors_completed, total_time_ms FROM daily_challenge_attempts WHERE id = $1`, [expertAttemptId]);
      expect(preservedAttempt.rows).toHaveLength(1);
      expect(preservedAttempt.rows[0].mode).toBe('expert');
      expect(preservedAttempt.rows[0].status).toBe('completed');
      expect(preservedAttempt.rows[0].floors_completed).toBe(7);
      expect(preservedAttempt.rows[0].total_time_ms).toBe(42000);

      // 5. CHECK rechaza modos inválidos
      await expect(
        pg.query(
          `INSERT INTO daily_challenges (id, challenge_date, mode, generator_version, topic_id, topic_name, seed_hash, questions_payload, witness_route)
           VALUES ($1, $2::date, 'hardcore', 'v1', 'one-piece', 'One Piece', $3, $4::jsonb, $5::jsonb)`,
          [crypto.randomUUID(), challengeDate, 'b'.repeat(64), JSON.stringify(questions), JSON.stringify(witness)]
        )
      ).rejects.toThrow();

      // 6. Permite crear reto Clásico en la MISMA fecha UTC
      const classicId = crypto.randomUUID();
      await pg.query(
        `INSERT INTO daily_challenges (id, challenge_date, mode, generator_version, topic_id, topic_name, seed_hash, questions_payload, witness_route)
         VALUES ($1, $2::date, 'classic', 'daily-classic-v1', 'one-piece', 'One Piece', $3, $4::jsonb, $5::jsonb)`,
        [classicId, challengeDate, 'c'.repeat(64), JSON.stringify(questions), JSON.stringify(witness)]
      );

      // 7. Rechaza duplicado en el mismo (fecha, modo)
      await expect(
        pg.query(
          `INSERT INTO daily_challenges (id, challenge_date, mode, generator_version, topic_id, topic_name, seed_hash, questions_payload, witness_route)
           VALUES ($1, $2::date, 'classic', 'daily-classic-v1', 'bleach', 'Bleach', $3, $4::jsonb, $5::jsonb)`,
          [crypto.randomUUID(), challengeDate, 'd'.repeat(64), JSON.stringify(questions), JSON.stringify(witness)]
        )
      ).rejects.toThrow();

      // 8. El mismo jugador puede tener intento Clásico y Experto el mismo día
      const classicAttemptId = crypto.randomUUID();
      await pg.query(
        `INSERT INTO daily_challenge_attempts (id, daily_challenge_id, player_id, challenge_date, mode, status, current_floor, floors_completed, total_time_ms, floor_ends_at)
         VALUES ($1, $2, $3, $4::date, 'classic', 'in_progress', 1, 0, 0, NOW() + interval '30 second')`,
        [classicAttemptId, classicId, playerId, challengeDate]
      );

      // 9. Rechaza segundo intento Clásico del mismo jugador ese día
      await expect(
        pg.query(
          `INSERT INTO daily_challenge_attempts (id, daily_challenge_id, player_id, challenge_date, mode, status, current_floor, floors_completed, total_time_ms, floor_ends_at)
           VALUES ($1, $2, $3, $4::date, 'classic', 'in_progress', 1, 0, 0, NOW() + interval '30 second')`,
          [crypto.randomUUID(), classicId, playerId, challengeDate]
        )
      ).rejects.toThrow();

      // 10. FK compuesta rechaza intento cuyo mode no coincide con el del reto referenciado
      const otherPlayerId = crypto.randomUUID();
      await pg.query(
        `INSERT INTO players (id, username, username_normalized, display_name) VALUES ($1, $2, $3, $4)`,
        [otherPlayerId, 'otaku_tester_2', 'otaku_tester_2', 'Otaku Tester 2']
      );
      await expect(
        pg.query(
          `INSERT INTO daily_challenge_attempts (id, daily_challenge_id, player_id, challenge_date, mode, status, current_floor, floors_completed, total_time_ms, floor_ends_at)
           VALUES ($1, $2, $3, $4::date, 'expert', 'in_progress', 1, 0, 0, NOW() + interval '30 second')`,
          [crypto.randomUUID(), classicId, otherPlayerId, challengeDate]
        )
      ).rejects.toThrow();

      // Verificar conteo final limpio
      const countChallenges = await pg.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM daily_challenges WHERE challenge_date = $1::date`,
        [challengeDate]
      );
      expect(countChallenges.rows[0].c).toBe('2');
    } finally {
      await pg.close();
    }
  });
});
