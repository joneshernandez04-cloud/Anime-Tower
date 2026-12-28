/**
 * Repositorio de persistencia específica para Capitán Otaku Online.
 * - Reutiliza `DbQueryExecutor` existente (sin crear segundo cliente PostgreSQL).
 * - Preserva puntuaciones negativas (`total_score INTEGER`, sin clamp a 0).
 * - Resolución de ronda estrictamente transaccional e idempotente garantizada por
 *   restricción UNIQUE (match_id, round_number) en PostgreSQL.
 * - No concede Fragmentos de Torre ni modifica `online_reward_pair_grants`.
 */

import crypto from 'node:crypto';
import type {
  CapitanOtakuCompletedRoundRecord,
  CapitanOtakuRoundOutcome,
  CapitanOtakuRoundRole,
} from './capitanOtakuMatchEngine.ts';
import type { CapitanOtakuQuestionSource } from './capitanOtakuQuestionProvider.ts';
import type { DbQueryExecutor } from './db/types.ts';

export interface CapitanOtakuParticipantInit {
  readonly participantKey: string;
  readonly playerId: string | null;
  readonly displayName: string;
  readonly avatarId: string;
  readonly seatIndex: number;
}

export interface CapitanOtakuPersistedParticipant {
  readonly id: string;
  readonly matchId: string;
  readonly participantKey: string;
  readonly playerId: string | null;
  readonly displayName: string;
  readonly avatarId: string;
  readonly seatIndex: number;
  readonly totalScore: number;
  readonly captainRounds: number;
  readonly status: 'active' | 'left' | 'finished';
  readonly placement: number | null;
}

export interface CapitanOtakuStandingEntry {
  readonly placement: number;
  readonly participantKey: string;
  readonly playerId: string | null;
  readonly displayName: string;
  readonly avatarId: string;
  readonly totalScore: number;
  readonly captainRounds: number;
}

export interface CapitanOtakuPersistedRound {
  readonly id: string;
  readonly matchId: string;
  readonly roundNumber: number;
  readonly questionId: string;
  readonly questionSource: CapitanOtakuQuestionSource;
  readonly exactAnswerCanonical: string;
  readonly bidCanonical: string | null;
  readonly captainParticipantKey: string | null;
  readonly outcome: CapitanOtakuRoundOutcome;
  readonly roles: Readonly<Record<string, CapitanOtakuRoundRole>>;
  readonly pointsDelta: Readonly<Record<string, number>>;
  readonly resolvedAt: string;
}

export interface CreateCapitanOtakuMatchInput {
  readonly matchId: string;
  readonly idempotencyKey: string;
  readonly roomCode: string | null;
  readonly participants: readonly CapitanOtakuParticipantInit[];
}

export interface PersistResolvedRoundInput {
  readonly matchId: string;
  readonly round: CapitanOtakuCompletedRoundRecord;
  readonly questionSource: CapitanOtakuQuestionSource;
}

export interface PersistResolvedRoundResult {
  readonly applied: boolean;
  readonly duplicate: boolean;
  readonly roundNumber: number;
}

interface ParticipantRow {
  id: string;
  match_id: string;
  participant_key: string;
  player_id: string | null;
  display_name: string;
  avatar_id: string;
  seat_index: number;
  total_score: number;
  captain_rounds: number;
  status: 'active' | 'left' | 'finished';
  placement: number | null;
}

interface RoundRow {
  id: string;
  match_id: string;
  round_number: number;
  question_id: string;
  question_source: CapitanOtakuQuestionSource;
  exact_answer_canonical: string;
  bid_canonical: string | null;
  captain_participant_key: string | null;
  outcome: CapitanOtakuRoundOutcome;
  roles_json: Record<string, CapitanOtakuRoundRole>;
  points_delta_json: Record<string, number>;
  resolved_at: Date | string;
}

function mapParticipant(row: ParticipantRow): CapitanOtakuPersistedParticipant {
  return {
    id: row.id,
    matchId: row.match_id,
    participantKey: row.participant_key,
    playerId: row.player_id,
    displayName: row.display_name,
    avatarId: row.avatar_id,
    seatIndex: Number(row.seat_index),
    totalScore: Number(row.total_score),
    captainRounds: Number(row.captain_rounds),
    status: row.status,
    placement: row.placement === null ? null : Number(row.placement),
  };
}

function mapRound(row: RoundRow): CapitanOtakuPersistedRound {
  return {
    id: row.id,
    matchId: row.match_id,
    roundNumber: Number(row.round_number),
    questionId: row.question_id,
    questionSource: row.question_source,
    exactAnswerCanonical: row.exact_answer_canonical,
    bidCanonical: row.bid_canonical,
    captainParticipantKey: row.captain_participant_key,
    outcome: row.outcome,
    roles: row.roles_json ?? {},
    pointsDelta: row.points_delta_json ?? {},
    resolvedAt:
      row.resolved_at instanceof Date
        ? row.resolved_at.toISOString()
        : new Date(row.resolved_at).toISOString(),
  };
}

export class CapitanOtakuRepository {
  private readonly db: DbQueryExecutor;

  constructor(db: DbQueryExecutor) {
    this.db = db;
  }

  public async createMatchWithParticipants(
    input: CreateCapitanOtakuMatchInput
  ): Promise<{ matchId: string; created: boolean }> {
    return this.db.withTransaction(async (tx) => {
      const insertMatch = await tx.query<{ id: string }>(
        `
        INSERT INTO matches (
          id, idempotency_key, mode, topic_id, topic_name, room_code,
          verification_source, status, total_floors_cleared, duration_ms
        )
        VALUES ($1, $2, 'capitan-otaku', 'general', 'Capitán Otaku', $3, 'server_verified', 'completed', 0, 0)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id
        `,
        [input.matchId, input.idempotencyKey, input.roomCode]
      );

      if (insertMatch.rowCount === 0) {
        const existing = await tx.query<{ id: string }>(
          `SELECT id FROM matches WHERE idempotency_key = $1 LIMIT 1`,
          [input.idempotencyKey]
        );
        return { matchId: existing.rows[0]?.id ?? input.matchId, created: false };
      }

      for (const p of input.participants) {
        await tx.query(
          `
          INSERT INTO capitan_otaku_match_participants (
            id, match_id, participant_key, player_id, display_name, avatar_id, seat_index
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          `,
          [
            crypto.randomUUID(),
            input.matchId,
            p.participantKey,
            p.playerId,
            p.displayName,
            p.avatarId,
            p.seatIndex,
          ]
        );
      }

      return { matchId: input.matchId, created: true };
    });
  }

  /**
   * Persiste una ronda resuelta de forma atómica e idempotente.
   * La garantía contra duplicados/concurrencia reside en `UNIQUE (match_id, round_number)`.
   * Si la ronda ya existía, NO se modifican puntuaciones ni `captain_rounds`.
   */
  public async persistResolvedRound(
    input: PersistResolvedRoundInput
  ): Promise<PersistResolvedRoundResult> {
    const { matchId, round, questionSource } = input;

    return this.db.withTransaction(async (tx) => {
      const inserted = await tx.query<{ id: string }>(
        `
        INSERT INTO capitan_otaku_rounds (
          id, match_id, round_number, question_id, question_source,
          exact_answer_canonical, bid_canonical, captain_participant_key,
          outcome, roles_json, points_delta_json
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb)
        ON CONFLICT (match_id, round_number) DO NOTHING
        RETURNING id
        `,
        [
          crypto.randomUUID(),
          matchId,
          round.roundNumber,
          round.questionId,
          questionSource,
          round.exactAnswerCanonical,
          round.bidCanonical,
          round.captainId,
          round.outcome,
          JSON.stringify(round.rolesByPlayerId),
          JSON.stringify(round.pointsDeltaByPlayerId),
        ]
      );

      if (inserted.rowCount === 0) {
        return {
          applied: false,
          duplicate: true,
          roundNumber: round.roundNumber,
        };
      }

      // Ronda void: se registra en el historial pero no modifica puntos ni capitanías
      if (round.outcome !== 'void') {
        for (const [participantKey, delta] of Object.entries(round.pointsDeltaByPlayerId)) {
          const capInc =
            round.captainRoundAwardedToPlayerId === participantKey ? 1 : 0;
          if (delta === 0 && capInc === 0) continue;

          // Permite puntuaciones negativas sin Math.max(0, ...)
          await tx.query(
            `
            UPDATE capitan_otaku_match_participants
            SET total_score = total_score + $1,
                captain_rounds = captain_rounds + $2,
                updated_at = NOW()
            WHERE match_id = $3 AND participant_key = $4
            `,
            [delta, capInc, matchId, participantKey]
          );
        }
      }

      return {
        applied: true,
        duplicate: false,
        roundNumber: round.roundNumber,
      };
    });
  }

  public async getParticipants(
    matchId: string
  ): Promise<CapitanOtakuPersistedParticipant[]> {
    const res = await this.db.query<ParticipantRow>(
      `
      SELECT *
      FROM capitan_otaku_match_participants
      WHERE match_id = $1
      ORDER BY seat_index ASC
      `,
      [matchId]
    );
    return res.rows.map(mapParticipant);
  }

  public async getRounds(matchId: string): Promise<CapitanOtakuPersistedRound[]> {
    const res = await this.db.query<RoundRow>(
      `
      SELECT *
      FROM capitan_otaku_rounds
      WHERE match_id = $1
      ORDER BY round_number ASC
      `,
      [matchId]
    );
    return res.rows.map(mapRound);
  }

  /**
   * Clasificación pública ordenada por `total_score DESC, captain_rounds DESC`
   * preservando empates compartidos y puntuaciones negativas (sin datos privados).
   */
  public async getStandings(matchId: string): Promise<CapitanOtakuStandingEntry[]> {
    const res = await this.db.query<ParticipantRow>(
      `
      SELECT *
      FROM capitan_otaku_match_participants
      WHERE match_id = $1
      ORDER BY total_score DESC, captain_rounds DESC
      `,
      [matchId]
    );

    const standings: CapitanOtakuStandingEntry[] = [];
    for (let i = 0; i < res.rows.length; i++) {
      const row = res.rows[i];
      const totalScore = Number(row.total_score);
      const captainRounds = Number(row.captain_rounds);
      let placement = i + 1;
      if (i > 0) {
        const prev = standings[i - 1];
        if (prev.totalScore === totalScore && prev.captainRounds === captainRounds) {
          placement = prev.placement;
        }
      }
      standings.push({
        placement,
        participantKey: row.participant_key,
        playerId: row.player_id,
        displayName: row.display_name,
        avatarId: row.avatar_id,
        totalScore,
        captainRounds,
      });
    }
    return standings;
  }
}
