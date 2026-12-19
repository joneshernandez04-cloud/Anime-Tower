import crypto from 'node:crypto';
import type { DbQueryExecutor, DbTransactionClient } from './db/types.ts';
import {
  TOURNAMENT_GENERATOR_VERSION,
  generateTournamentBracket,
  type GenerateBracketOptions,
  type TournamentCapacity,
  type TournamentMatchStatus,
} from './tournamentBracketGenerator.ts';

export type TournamentStatus = 'lobby' | 'in_progress' | 'completed' | 'cancelled';
export type TournamentParticipantStatus =
  | 'registered'
  | 'active'
  | 'eliminated'
  | 'winner'
  | 'no_show'
  | 'left';
export type TournamentEliminationReason =
  | 'versus_loss'
  | 'forfeit'
  | 'no_show'
  | 'double_no_show'
  | 'left_lobby'
  | 'cancelled';
export type TournamentRoundStatus = 'check_in' | 'playing' | 'barrier' | 'completed';
export type TournamentMatchFinishReason =
  | 'versus_win'
  | 'forfeit'
  | 'bye'
  | 'walkover'
  | 'no_show'
  | 'double_no_show'
  | 'cancelled';

export interface TournamentErrorDetails {
  readonly code:
    | 'INVALID_CAPACITY'
    | 'TOURNAMENT_NOT_FOUND'
    | 'TOURNAMENT_NOT_IN_LOBBY'
    | 'TOURNAMENT_FULL'
    | 'TOURNAMENT_ALREADY_STARTED'
    | 'NOT_HOST'
    | 'NOT_ENOUGH_PLAYERS'
    | 'INVALID_STATE'
    | 'PARTICIPANT_NOT_FOUND'
    | 'CODE_GENERATION_FAILED';
  readonly statusCode: number;
}

export class TournamentRepositoryError extends Error {
  public readonly code: TournamentErrorDetails['code'];
  public readonly statusCode: number;

  constructor(
    code: TournamentErrorDetails['code'],
    statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'TournamentRepositoryError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface PublicTournamentParticipantDTO {
  readonly playerId: string;
  readonly displayName: string;
  readonly avatarId: string;
  readonly seedSlot: number | null;
  readonly status: TournamentParticipantStatus;
  readonly eliminationReason: TournamentEliminationReason | null;
  readonly eliminatedRound: number | null;
  readonly joinedAt: string;
}

export interface PublicTournamentRoundDTO {
  readonly roundNumber: number;
  readonly status: TournamentRoundStatus;
  readonly checkInStartedAt: string | null;
  readonly checkInDeadlineAt: string | null;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface PublicTournamentMatchDTO {
  readonly id: string;
  readonly roundNumber: number;
  readonly matchIndex: number;
  readonly slotAPlayerId: string | null;
  readonly slotBPlayerId: string | null;
  readonly winnerPlayerId: string | null;
  readonly loserPlayerId: string | null;
  readonly nextMatchId: string | null;
  readonly nextMatchSlot: 'a' | 'b' | null;
  readonly isBye: boolean;
  readonly status: TournamentMatchStatus;
  readonly finishReason: TournamentMatchFinishReason | null;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface PublicTournamentStateDTO {
  readonly id: string;
  readonly code: string;
  readonly hostPlayerId: string;
  readonly topicId: string;
  readonly towerId: string | null;
  readonly status: TournamentStatus;
  readonly maxPlayers: TournamentCapacity;
  readonly bracketSize: number | null;
  readonly currentRound: number;
  readonly totalRounds: number;
  readonly championPlayerId: string | null;
  readonly noShowTimeoutMs: number;
  readonly participantCount: number;
  readonly participants: readonly PublicTournamentParticipantDTO[];
  readonly rounds: readonly PublicTournamentRoundDTO[];
  readonly matches: readonly PublicTournamentMatchDTO[];
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface InternalTournamentRoundRecord {
  readonly id: string;
  readonly tournamentId: string;
  readonly roundNumber: number;
  readonly status: TournamentRoundStatus;
  readonly checkInStartedAt: string | null;
  readonly checkInDeadlineAt: string | null;
  readonly questionsJson: unknown[] | null;
  readonly providerVersion: string | null;
  readonly roundSeed: string | null;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface InternalTournamentMatchRecord {
  readonly id: string;
  readonly tournamentId: string;
  readonly roundNumber: number;
  readonly matchIndex: number;
  readonly slotAPlayerId: string | null;
  readonly slotBPlayerId: string | null;
  readonly winnerPlayerId: string | null;
  readonly loserPlayerId: string | null;
  readonly nextMatchId: string | null;
  readonly nextMatchSlot: 'a' | 'b' | null;
  readonly isBye: boolean;
  readonly status: TournamentMatchStatus;
  readonly roomCode: string | null;
  readonly finishReason: TournamentMatchFinishReason | null;
  readonly suspensionReason: string | null;
  readonly version: number;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface InternalTournamentRecoveryData {
  readonly tournament: Omit<
    PublicTournamentStateDTO,
    'participants' | 'rounds' | 'matches' | 'participantCount'
  > & { readonly generatorVersion: string };
  readonly participants: readonly PublicTournamentParticipantDTO[];
  readonly rounds: readonly InternalTournamentRoundRecord[];
  readonly matches: readonly InternalTournamentMatchRecord[];
}

export interface AuthenticatedParticipantIdentity {
  readonly playerId: string;
  readonly displayName: string;
  readonly avatarId: string;
}

export interface TournamentRepositoryOptions {
  /** Must remain false in production until Lote 8 load tests approve 32-player tournaments. */
  allow32Players?: boolean;
  /** Optional deterministic RNG hook for bracket generation in tests. */
  bracketOptions?: GenerateBracketOptions;
}

interface TournamentRow {
  id: string;
  code: string;
  host_player_id: string;
  topic_id: string;
  tower_id: string | null;
  status: TournamentStatus;
  max_players: number;
  bracket_size: number | null;
  current_round: number;
  total_rounds: number;
  champion_player_id: string | null;
  no_show_timeout_ms: number;
  generator_version: string;
  created_at: Date | string;
  started_at: Date | string | null;
  finished_at: Date | string | null;
  updated_at: Date | string;
}

interface ParticipantRow {
  id: string;
  tournament_id: string;
  player_id: string;
  display_name: string;
  avatar_id: string;
  seed_slot: number | null;
  status: TournamentParticipantStatus;
  elimination_reason: TournamentEliminationReason | null;
  eliminated_round: number | null;
  joined_at: Date | string;
  left_at: Date | string | null;
}

interface RoundRow {
  id: string;
  tournament_id: string;
  round_number: number;
  status: TournamentRoundStatus;
  check_in_started_at: Date | string | null;
  check_in_deadline_at: Date | string | null;
  questions_json: unknown[] | null;
  provider_version: string | null;
  round_seed: string | null;
  started_at: Date | string | null;
  finished_at: Date | string | null;
}

interface MatchRow {
  id: string;
  tournament_id: string;
  round_number: number;
  match_index: number;
  slot_a_player_id: string | null;
  slot_b_player_id: string | null;
  winner_player_id: string | null;
  loser_player_id: string | null;
  next_match_id: string | null;
  next_match_slot: 'a' | 'b' | null;
  is_bye: boolean;
  status: TournamentMatchStatus;
  room_code: string | null;
  finish_reason: TournamentMatchFinishReason | null;
  suspension_reason: string | null;
  version: number;
  started_at: Date | string | null;
  finished_at: Date | string | null;
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_NO_SHOW_TIMEOUT_MS = 60_000;

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function generateInviteCode(length = 8): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function mapParticipantPublic(row: ParticipantRow): PublicTournamentParticipantDTO {
  return {
    playerId: row.player_id,
    displayName: row.display_name,
    avatarId: row.avatar_id,
    seedSlot: row.seed_slot === null ? null : Number(row.seed_slot),
    status: row.status,
    eliminationReason: row.elimination_reason,
    eliminatedRound: row.eliminated_round === null ? null : Number(row.eliminated_round),
    joinedAt: toIso(row.joined_at)!,
  };
}

function mapRoundPublic(row: RoundRow): PublicTournamentRoundDTO {
  return {
    roundNumber: Number(row.round_number),
    status: row.status,
    checkInStartedAt: toIso(row.check_in_started_at),
    checkInDeadlineAt: toIso(row.check_in_deadline_at),
    startedAt: toIso(row.started_at),
    finishedAt: toIso(row.finished_at),
  };
}

function mapMatchPublic(row: MatchRow): PublicTournamentMatchDTO {
  return {
    id: row.id,
    roundNumber: Number(row.round_number),
    matchIndex: Number(row.match_index),
    slotAPlayerId: row.slot_a_player_id,
    slotBPlayerId: row.slot_b_player_id,
    winnerPlayerId: row.winner_player_id,
    loserPlayerId: row.loser_player_id,
    nextMatchId: row.next_match_id,
    nextMatchSlot: row.next_match_slot,
    isBye: Boolean(row.is_bye),
    status: row.status,
    finishReason: row.finish_reason,
    startedAt: toIso(row.started_at),
    finishedAt: toIso(row.finished_at),
  };
}

function mapRoundInternal(row: RoundRow): InternalTournamentRoundRecord {
  return {
    id: row.id,
    tournamentId: row.tournament_id,
    roundNumber: Number(row.round_number),
    status: row.status,
    checkInStartedAt: toIso(row.check_in_started_at),
    checkInDeadlineAt: toIso(row.check_in_deadline_at),
    questionsJson: Array.isArray(row.questions_json) ? row.questions_json : null,
    providerVersion: row.provider_version,
    roundSeed: row.round_seed,
    startedAt: toIso(row.started_at),
    finishedAt: toIso(row.finished_at),
  };
}

function mapMatchInternal(row: MatchRow): InternalTournamentMatchRecord {
  return {
    id: row.id,
    tournamentId: row.tournament_id,
    roundNumber: Number(row.round_number),
    matchIndex: Number(row.match_index),
    slotAPlayerId: row.slot_a_player_id,
    slotBPlayerId: row.slot_b_player_id,
    winnerPlayerId: row.winner_player_id,
    loserPlayerId: row.loser_player_id,
    nextMatchId: row.next_match_id,
    nextMatchSlot: row.next_match_slot,
    isBye: Boolean(row.is_bye),
    status: row.status,
    roomCode: row.room_code,
    finishReason: row.finish_reason,
    suspensionReason: row.suspension_reason,
    version: Number(row.version),
    startedAt: toIso(row.started_at),
    finishedAt: toIso(row.finished_at),
  };
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

/**
 * Authoritative PostgreSQL repository for Online Tournaments.
 * - Uses strict row-level locking (SELECT ... FOR UPDATE) and atomic transactions.
 * - Never exposes private round fields (questions_json, round_seed, provider_version) in public DTOs.
 */
export class TournamentRepository {
  private readonly db: DbQueryExecutor;
  private readonly allow32Players: boolean;
  private readonly bracketOptions: GenerateBracketOptions;

  constructor(db: DbQueryExecutor, options: TournamentRepositoryOptions = {}) {
    this.db = db;
    this.allow32Players = Boolean(options.allow32Players);
    this.bracketOptions = options.bracketOptions ?? {};
  }

  private assertAllowedCapacity(maxPlayers: number): asserts maxPlayers is TournamentCapacity {
    if (maxPlayers === 4 || maxPlayers === 8 || maxPlayers === 16) return;
    if (maxPlayers === 32 && this.allow32Players) return;
    throw new TournamentRepositoryError(
      'INVALID_CAPACITY',
      400,
      this.allow32Players
        ? 'La capacidad del torneo debe ser 4, 8, 16 o 32.'
        : 'La capacidad del torneo debe ser 4, 8 o 16.'
    );
  }

  private async loadPublicStateInClient(
    client: DbTransactionClient | DbQueryExecutor,
    tournamentRow: TournamentRow
  ): Promise<PublicTournamentStateDTO> {
    const [participantsRes, roundsRes, matchesRes] = await Promise.all([
      client.query<ParticipantRow>(
        `SELECT id, tournament_id, player_id, display_name, avatar_id, seed_slot,
                status, elimination_reason, eliminated_round, joined_at, left_at
         FROM tournament_participants
         WHERE tournament_id = $1 AND status <> 'left'
         ORDER BY COALESCE(seed_slot, 999) ASC, joined_at ASC, id ASC`,
        [tournamentRow.id]
      ),
      client.query<RoundRow>(
        `SELECT id, tournament_id, round_number, status, check_in_started_at,
                check_in_deadline_at, started_at, finished_at
         FROM tournament_rounds
         WHERE tournament_id = $1
         ORDER BY round_number ASC`,
        [tournamentRow.id]
      ),
      client.query<MatchRow>(
        `SELECT id, tournament_id, round_number, match_index, slot_a_player_id,
                slot_b_player_id, winner_player_id, loser_player_id, next_match_id,
                next_match_slot, is_bye, status, finish_reason, started_at, finished_at
         FROM tournament_matches
         WHERE tournament_id = $1
         ORDER BY round_number ASC, match_index ASC`,
        [tournamentRow.id]
      ),
    ]);

    const participants = participantsRes.rows.map(mapParticipantPublic);
    return {
      id: tournamentRow.id,
      code: tournamentRow.code,
      hostPlayerId: tournamentRow.host_player_id,
      topicId: tournamentRow.topic_id,
      towerId: tournamentRow.tower_id,
      status: tournamentRow.status,
      maxPlayers: Number(tournamentRow.max_players) as TournamentCapacity,
      bracketSize:
        tournamentRow.bracket_size === null ? null : Number(tournamentRow.bracket_size),
      currentRound: Number(tournamentRow.current_round),
      totalRounds: Number(tournamentRow.total_rounds),
      championPlayerId: tournamentRow.champion_player_id,
      noShowTimeoutMs: Number(tournamentRow.no_show_timeout_ms),
      participantCount: participants.length,
      participants,
      rounds: roundsRes.rows.map(mapRoundPublic),
      matches: matchesRes.rows.map(mapMatchPublic),
      createdAt: toIso(tournamentRow.created_at)!,
      startedAt: toIso(tournamentRow.started_at),
      finishedAt: toIso(tournamentRow.finished_at),
    };
  }

  public async createTournament(params: {
    host: AuthenticatedParticipantIdentity;
    topicId: string;
    towerId?: string | null;
    maxPlayers: number;
    noShowTimeoutMs?: number;
    now?: Date;
  }): Promise<PublicTournamentStateDTO> {
    this.assertAllowedCapacity(params.maxPlayers);
    const now = (params.now ?? new Date()).toISOString();
    const noShowTimeoutMs = Math.max(
      5_000,
      Math.min(300_000, Math.floor(params.noShowTimeoutMs ?? DEFAULT_NO_SHOW_TIMEOUT_MS))
    );

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = generateInviteCode(8);
      const tournamentId = crypto.randomUUID();
      const participantRowId = crypto.randomUUID();

      try {
        return await this.db.withTransaction(async (client) => {
          const tRes = await client.query<TournamentRow>(
            `INSERT INTO tournaments (
               id, code, host_player_id, topic_id, tower_id, status, max_players,
               current_round, total_rounds, no_show_timeout_ms, generator_version,
               created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, 'lobby', $6, 0, 0, $7, $8, $9, $9)
             RETURNING *`,
            [
              tournamentId,
              code,
              params.host.playerId,
              params.topicId,
              params.towerId ?? null,
              params.maxPlayers,
              noShowTimeoutMs,
              TOURNAMENT_GENERATOR_VERSION,
              now,
            ]
          );

          await client.query(
            `INSERT INTO tournament_participants (
               id, tournament_id, player_id, display_name, avatar_id, status, joined_at
             ) VALUES ($1, $2, $3, $4, $5, 'registered', $6)`,
            [
              participantRowId,
              tournamentId,
              params.host.playerId,
              params.host.displayName,
              params.host.avatarId,
              now,
            ]
          );

          return this.loadPublicStateInClient(client, tRes.rows[0]);
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          continue;
        }
        throw err;
      }
    }

    throw new TournamentRepositoryError(
      'CODE_GENERATION_FAILED',
      503,
      'No se pudo generar un código único para el torneo.'
    );
  }

  public async getTournamentByCode(rawCode: string): Promise<PublicTournamentStateDTO | null> {
    const code = normalizeCode(rawCode);
    if (!code) return null;
    const res = await this.db.query<TournamentRow>(
      `SELECT * FROM tournaments WHERE code = $1`,
      [code]
    );
    if (res.rows.length === 0) return null;
    return this.loadPublicStateInClient(this.db, res.rows[0]);
  }

  public async getPublicTournamentState(
    tournamentId: string
  ): Promise<PublicTournamentStateDTO | null> {
    const res = await this.db.query<TournamentRow>(
      `SELECT * FROM tournaments WHERE id = $1`,
      [tournamentId]
    );
    if (res.rows.length === 0) return null;
    return this.loadPublicStateInClient(this.db, res.rows[0]);
  }

  public async getTournamentRecoveryData(
    tournamentId: string
  ): Promise<InternalTournamentRecoveryData | null> {
    const tRes = await this.db.query<TournamentRow>(
      `SELECT * FROM tournaments WHERE id = $1`,
      [tournamentId]
    );
    if (tRes.rows.length === 0) return null;
    const row = tRes.rows[0];
    const [pRes, rRes, mRes] = await Promise.all([
      this.db.query<ParticipantRow>(
        `SELECT * FROM tournament_participants
         WHERE tournament_id = $1
         ORDER BY COALESCE(seed_slot, 999) ASC, joined_at ASC, id ASC`,
        [tournamentId]
      ),
      this.db.query<RoundRow>(
        `SELECT * FROM tournament_rounds
         WHERE tournament_id = $1
         ORDER BY round_number ASC`,
        [tournamentId]
      ),
      this.db.query<MatchRow>(
        `SELECT * FROM tournament_matches
         WHERE tournament_id = $1
         ORDER BY round_number ASC, match_index ASC`,
        [tournamentId]
      ),
    ]);

    return {
      tournament: {
        id: row.id,
        code: row.code,
        hostPlayerId: row.host_player_id,
        topicId: row.topic_id,
        towerId: row.tower_id,
        status: row.status,
        maxPlayers: Number(row.max_players) as TournamentCapacity,
        bracketSize: row.bracket_size === null ? null : Number(row.bracket_size),
        currentRound: Number(row.current_round),
        totalRounds: Number(row.total_rounds),
        championPlayerId: row.champion_player_id,
        noShowTimeoutMs: Number(row.no_show_timeout_ms),
        generatorVersion: row.generator_version,
        createdAt: toIso(row.created_at)!,
        startedAt: toIso(row.started_at),
        finishedAt: toIso(row.finished_at),
      },
      participants: pRes.rows.map(mapParticipantPublic),
      rounds: rRes.rows.map(mapRoundInternal),
      matches: mRes.rows.map(mapMatchInternal),
    };
  }

  public async listParticipants(
    tournamentId: string
  ): Promise<PublicTournamentParticipantDTO[]> {
    const res = await this.db.query<ParticipantRow>(
      `SELECT id, tournament_id, player_id, display_name, avatar_id, seed_slot,
              status, elimination_reason, eliminated_round, joined_at, left_at
       FROM tournament_participants
       WHERE tournament_id = $1 AND status <> 'left'
       ORDER BY COALESCE(seed_slot, 999) ASC, joined_at ASC, id ASC`,
      [tournamentId]
    );
    return res.rows.map(mapParticipantPublic);
  }

  public async listRounds(tournamentId: string): Promise<PublicTournamentRoundDTO[]> {
    const res = await this.db.query<RoundRow>(
      `SELECT id, tournament_id, round_number, status, check_in_started_at,
              check_in_deadline_at, started_at, finished_at
       FROM tournament_rounds
       WHERE tournament_id = $1
       ORDER BY round_number ASC`,
      [tournamentId]
    );
    return res.rows.map(mapRoundPublic);
  }

  public async listMatches(tournamentId: string): Promise<PublicTournamentMatchDTO[]> {
    const res = await this.db.query<MatchRow>(
      `SELECT id, tournament_id, round_number, match_index, slot_a_player_id,
              slot_b_player_id, winner_player_id, loser_player_id, next_match_id,
              next_match_slot, is_bye, status, finish_reason, started_at, finished_at
       FROM tournament_matches
       WHERE tournament_id = $1
       ORDER BY round_number ASC, match_index ASC`,
      [tournamentId]
    );
    return res.rows.map(mapMatchPublic);
  }

  public async joinTournament(params: {
    code: string;
    player: AuthenticatedParticipantIdentity;
    now?: Date;
  }): Promise<{ state: PublicTournamentStateDTO; alreadyJoined: boolean }> {
    const normalizedCode = normalizeCode(params.code);
    const now = (params.now ?? new Date()).toISOString();

    return this.db.withTransaction(async (client) => {
      const tRes = await client.query<TournamentRow>(
        `SELECT * FROM tournaments WHERE code = $1 FOR UPDATE`,
        [normalizedCode]
      );
      if (tRes.rows.length === 0) {
        throw new TournamentRepositoryError(
          'TOURNAMENT_NOT_FOUND',
          404,
          'Torneo no encontrado.'
        );
      }
      const tournament = tRes.rows[0];
      if (tournament.status !== 'lobby') {
        throw new TournamentRepositoryError(
          'TOURNAMENT_NOT_IN_LOBBY',
          409,
          'La inscripción del torneo ya está cerrada.'
        );
      }

      const existingRes = await client.query<ParticipantRow>(
        `SELECT * FROM tournament_participants
         WHERE tournament_id = $1 AND player_id = $2
         FOR UPDATE`,
        [tournament.id, params.player.playerId]
      );

      if (existingRes.rows.length > 0 && existingRes.rows[0].status !== 'left') {
        const state = await this.loadPublicStateInClient(client, tournament);
        return { state, alreadyJoined: true };
      }

      const countRes = await client.query<{ count: string | number }>(
        `SELECT COUNT(*) AS count
         FROM tournament_participants
         WHERE tournament_id = $1 AND status <> 'left'`,
        [tournament.id]
      );
      const currentCount = Number(countRes.rows[0].count);
      if (currentCount >= Number(tournament.max_players)) {
        throw new TournamentRepositoryError(
          'TOURNAMENT_FULL',
          409,
          'El torneo ya alcanzó su capacidad máxima.'
        );
      }

      if (existingRes.rows.length > 0) {
        await client.query(
          `UPDATE tournament_participants
           SET status = 'registered',
               display_name = $3,
               avatar_id = $4,
               elimination_reason = NULL,
               eliminated_round = NULL,
               left_at = NULL,
               joined_at = $5
           WHERE tournament_id = $1 AND player_id = $2`,
          [
            tournament.id,
            params.player.playerId,
            params.player.displayName,
            params.player.avatarId,
            now,
          ]
        );
      } else {
        await client.query(
          `INSERT INTO tournament_participants (
             id, tournament_id, player_id, display_name, avatar_id, status, joined_at
           ) VALUES ($1, $2, $3, $4, $5, 'registered', $6)`,
          [
            crypto.randomUUID(),
            tournament.id,
            params.player.playerId,
            params.player.displayName,
            params.player.avatarId,
            now,
          ]
        );
      }

      await client.query(
        `UPDATE tournaments SET updated_at = $2 WHERE id = $1`,
        [tournament.id, now]
      );

      const state = await this.loadPublicStateInClient(client, tournament);
      return { state, alreadyJoined: false };
    });
  }

  public async leaveTournament(params: {
    tournamentId: string;
    playerId: string;
    now?: Date;
  }): Promise<{ state: PublicTournamentStateDTO; newHostPlayerId: string | null; cancelled: boolean }> {
    const now = (params.now ?? new Date()).toISOString();

    return this.db.withTransaction(async (client) => {
      const tRes = await client.query<TournamentRow>(
        `SELECT * FROM tournaments WHERE id = $1 FOR UPDATE`,
        [params.tournamentId]
      );
      if (tRes.rows.length === 0) {
        throw new TournamentRepositoryError(
          'TOURNAMENT_NOT_FOUND',
          404,
          'Torneo no encontrado.'
        );
      }
      const tournament = tRes.rows[0];
      if (tournament.status !== 'lobby') {
        throw new TournamentRepositoryError(
          'TOURNAMENT_NOT_IN_LOBBY',
          409,
          'No puedes salir del lobby una vez iniciado el torneo; usa rendición.'
        );
      }

      const pRes = await client.query<ParticipantRow>(
        `SELECT * FROM tournament_participants
         WHERE tournament_id = $1 AND player_id = $2 AND status = 'registered'
         FOR UPDATE`,
        [tournament.id, params.playerId]
      );
      if (pRes.rows.length === 0) {
        throw new TournamentRepositoryError(
          'PARTICIPANT_NOT_FOUND',
          404,
          'El jugador no está inscrito en este torneo.'
        );
      }

      await client.query(
        `UPDATE tournament_participants
         SET status = 'left',
             elimination_reason = 'left_lobby',
             left_at = $3
         WHERE tournament_id = $1 AND player_id = $2`,
        [tournament.id, params.playerId, now]
      );

      const remainingRes = await client.query<ParticipantRow>(
        `SELECT * FROM tournament_participants
         WHERE tournament_id = $1 AND status = 'registered'
         ORDER BY joined_at ASC, id ASC`,
        [tournament.id]
      );

      let updatedTournament = tournament;
      let newHostPlayerId: string | null = tournament.host_player_id;
      let cancelled = false;

      if (remainingRes.rows.length === 0) {
        const upd = await client.query<TournamentRow>(
          `UPDATE tournaments
           SET status = 'cancelled',
               finished_at = $2,
               updated_at = $2
           WHERE id = $1
           RETURNING *`,
          [tournament.id, now]
        );
        updatedTournament = upd.rows[0];
        newHostPlayerId = null;
        cancelled = true;
      } else if (tournament.host_player_id === params.playerId) {
        newHostPlayerId = remainingRes.rows[0].player_id;
        const upd = await client.query<TournamentRow>(
          `UPDATE tournaments
           SET host_player_id = $2,
               updated_at = $3
           WHERE id = $1
           RETURNING *`,
          [tournament.id, newHostPlayerId, now]
        );
        updatedTournament = upd.rows[0];
      } else {
        await client.query(
          `UPDATE tournaments SET updated_at = $2 WHERE id = $1`,
          [tournament.id, now]
        );
      }

      const state = await this.loadPublicStateInClient(client, updatedTournament);
      return { state, newHostPlayerId, cancelled };
    });
  }

  public async startTournament(params: {
    tournamentId: string;
    requesterPlayerId: string;
    now?: Date;
  }): Promise<PublicTournamentStateDTO> {
    const nowDate = params.now ?? new Date();
    const now = nowDate.toISOString();

    return this.db.withTransaction(async (client) => {
      const tRes = await client.query<TournamentRow>(
        `SELECT * FROM tournaments WHERE id = $1 FOR UPDATE`,
        [params.tournamentId]
      );
      if (tRes.rows.length === 0) {
        throw new TournamentRepositoryError(
          'TOURNAMENT_NOT_FOUND',
          404,
          'Torneo no encontrado.'
        );
      }
      const tournament = tRes.rows[0];
      if (tournament.status !== 'lobby') {
        throw new TournamentRepositoryError(
          'TOURNAMENT_ALREADY_STARTED',
          409,
          'El torneo ya fue iniciado o finalizado.'
        );
      }
      if (tournament.host_player_id !== params.requesterPlayerId) {
        throw new TournamentRepositoryError(
          'NOT_HOST',
          403,
          'Solo el anfitrión puede iniciar el torneo.'
        );
      }

      const pRes = await client.query<ParticipantRow>(
        `SELECT * FROM tournament_participants
         WHERE tournament_id = $1 AND status = 'registered'
         ORDER BY joined_at ASC, id ASC
         FOR UPDATE`,
        [tournament.id]
      );

      if (pRes.rows.length < 4) {
        throw new TournamentRepositoryError(
          'NOT_ENOUGH_PLAYERS',
          409,
          'Se necesitan al menos 4 participantes para iniciar el torneo.'
        );
      }

      const bracket = generateTournamentBracket(
        pRes.rows.map((p) => ({
          playerId: p.player_id,
          displayName: p.display_name,
          avatarId: p.avatar_id,
        })),
        this.bracketOptions
      );

      // Persist seed slots & move participants to active
      for (const seed of bracket.seeds) {
        await client.query(
          `UPDATE tournament_participants
           SET seed_slot = $3,
               status = 'active'
           WHERE tournament_id = $1 AND player_id = $2`,
          [tournament.id, seed.playerId, seed.seedSlot]
        );
      }

      // Persist Round 1 as check_in (subsequent rounds created on demand or at start;
      // creating Round 1..totalRounds rows here makes recovery straightforward).
      const checkInDeadline = new Date(
        nowDate.getTime() + Number(tournament.no_show_timeout_ms)
      ).toISOString();

      await client.query(
        `INSERT INTO tournament_rounds (
           id, tournament_id, round_number, status, check_in_started_at,
           check_in_deadline_at, created_at, updated_at
         ) VALUES ($1, $2, 1, 'check_in', $3, $4, $3, $3)`,
        [crypto.randomUUID(), tournament.id, now, checkInDeadline]
      );

      // Insert matches from FINAL down to ROUND 1 so self-referencing next_match_id FK is always satisfied.
      const matchesDescending = [...bracket.matches].sort(
        (a, b) => b.roundNumber - a.roundNumber || a.matchIndex - b.matchIndex
      );

      for (const m of matchesDescending) {
        await client.query(
          `INSERT INTO tournament_matches (
             id, tournament_id, round_number, match_index, slot_a_player_id,
             slot_b_player_id, winner_player_id, loser_player_id, next_match_id,
             next_match_slot, is_bye, status, finish_reason, version,
             finished_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, NULL, $8,
             $9, $10, $11, $12, 1,
             $13, $14, $14
           )`,
          [
            m.id,
            tournament.id,
            m.roundNumber,
            m.matchIndex,
            m.slotAPlayerId,
            m.slotBPlayerId,
            m.winnerPlayerId,
            m.nextMatchId,
            m.nextMatchSlot,
            m.isBye,
            m.status,
            m.finishReason,
            m.isBye ? now : null,
            now,
          ]
        );
      }

      const updTournament = await client.query<TournamentRow>(
        `UPDATE tournaments
         SET status = 'in_progress',
             bracket_size = $2,
             current_round = 1,
             total_rounds = $3,
             generator_version = $4,
             started_at = $5,
             updated_at = $5
         WHERE id = $1
         RETURNING *`,
        [
          tournament.id,
          bracket.bracketSize,
          bracket.totalRounds,
          bracket.generatorVersion,
          now,
        ]
      );

      return this.loadPublicStateInClient(client, updTournament.rows[0]);
    });
  }

  public async saveRoundQuestions(params: {
    tournamentId: string;
    roundNumber: number;
    questionsJson: readonly unknown[];
    providerVersion: string;
    roundSeed: string;
    now?: Date;
  }): Promise<void> {
    const now = (params.now ?? new Date()).toISOString();
    await this.db.query(
      `UPDATE tournament_rounds
       SET questions_json = COALESCE(questions_json, $3::jsonb),
           provider_version = COALESCE(provider_version, $4),
           round_seed = COALESCE(round_seed, $5),
           updated_at = $6
       WHERE tournament_id = $1 AND round_number = $2`,
      [
        params.tournamentId,
        params.roundNumber,
        JSON.stringify(params.questionsJson),
        params.providerVersion,
        params.roundSeed,
        now,
      ]
    );
  }

  public async getRoundPrivateData(
    tournamentId: string,
    roundNumber: number
  ): Promise<InternalTournamentRoundRecord | null> {
    const res = await this.db.query<RoundRow>(
      `SELECT * FROM tournament_rounds
       WHERE tournament_id = $1 AND round_number = $2`,
      [tournamentId, roundNumber]
    );
    return res.rows.length > 0 ? mapRoundInternal(res.rows[0]) : null;
  }

  public async listActiveOrCheckInMatches(
    tournamentId: string,
    roundNumber?: number
  ): Promise<InternalTournamentMatchRecord[]> {
    const params: unknown[] = [tournamentId];
    let roundFilter = '';
    if (typeof roundNumber === 'number') {
      params.push(roundNumber);
      roundFilter = ` AND round_number = $2`;
    }
    const res = await this.db.query<MatchRow>(
      `SELECT * FROM tournament_matches
       WHERE tournament_id = $1${roundFilter}
         AND status IN ('check_in', 'ready', 'active')
       ORDER BY round_number ASC, match_index ASC`,
      params
    );
    return res.rows.map(mapMatchInternal);
  }

  public async listInProgressTournaments(): Promise<PublicTournamentStateDTO[]> {
    const res = await this.db.query<TournamentRow>(
      `SELECT * FROM tournaments
       WHERE status = 'in_progress'
       ORDER BY started_at ASC`
    );
    return Promise.all(res.rows.map((r) => this.loadPublicStateInClient(this.db, r)));
  }

  public async listSuspendedMatches(
    tournamentId: string
  ): Promise<InternalTournamentMatchRecord[]> {
    const res = await this.db.query<MatchRow>(
      `SELECT * FROM tournament_matches
       WHERE tournament_id = $1 AND status = 'suspended'
       ORDER BY round_number ASC, match_index ASC`,
      [tournamentId]
    );
    return res.rows.map(mapMatchInternal);
  }

  public async ensureRoundPrepared(params: {
    tournamentId: string;
    roundNumber: number;
    checkInTimeoutMs: number;
    questionsJson: readonly unknown[];
    providerVersion: string;
    roundSeed: string;
    now?: Date;
  }): Promise<{ round: InternalTournamentRoundRecord; created: boolean }> {
    const nowDate = params.now ?? new Date();
    const now = nowDate.toISOString();
    const deadline = new Date(
      nowDate.getTime() + Math.max(5_000, params.checkInTimeoutMs)
    ).toISOString();

    return this.db.withTransaction(async (client) => {
      await client.query<TournamentRow>(
        `SELECT id FROM tournaments WHERE id = $1 FOR UPDATE`,
        [params.tournamentId]
      );

      const existing = await client.query<RoundRow>(
        `SELECT * FROM tournament_rounds
         WHERE tournament_id = $1 AND round_number = $2
         FOR UPDATE`,
        [params.tournamentId, params.roundNumber]
      );

      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        if (row.questions_json === null) {
          const updated = await client.query<RoundRow>(
            `UPDATE tournament_rounds
             SET questions_json = $3::jsonb,
                 provider_version = $4,
                 round_seed = $5,
                 updated_at = $6
             WHERE id = $1 AND tournament_id = $2
             RETURNING *`,
            [
              row.id,
              params.tournamentId,
              JSON.stringify(params.questionsJson),
              params.providerVersion,
              params.roundSeed,
              now,
            ]
          );
          return { round: mapRoundInternal(updated.rows[0]), created: false };
        }
        return { round: mapRoundInternal(row), created: false };
      }

      const inserted = await client.query<RoundRow>(
        `INSERT INTO tournament_rounds (
           id, tournament_id, round_number, status, check_in_started_at,
           check_in_deadline_at, questions_json, provider_version, round_seed,
           created_at, updated_at
         ) VALUES ($1, $2, $3, 'check_in', $4, $5, $6::jsonb, $7, $8, $4, $4)
         RETURNING *`,
        [
          crypto.randomUUID(),
          params.tournamentId,
          params.roundNumber,
          now,
          deadline,
          JSON.stringify(params.questionsJson),
          params.providerVersion,
          params.roundSeed,
        ]
      );

      await client.query(
        `UPDATE tournaments
         SET current_round = GREATEST(current_round, $2),
             updated_at = $3
         WHERE id = $1 AND status = 'in_progress'`,
        [params.tournamentId, params.roundNumber, now]
      );

      // Move any pending matches in this round that already have both players into check_in
      await client.query(
        `UPDATE tournament_matches
         SET status = 'check_in',
             updated_at = $3
         WHERE tournament_id = $1
           AND round_number = $2
           AND status = 'pending'
           AND slot_a_player_id IS NOT NULL
           AND slot_b_player_id IS NOT NULL`,
        [params.tournamentId, params.roundNumber, now]
      );

      return { round: mapRoundInternal(inserted.rows[0]), created: true };
    });
  }

  public async assignMatchRoom(params: {
    tournamentId: string;
    matchId: string;
    roomCode: string;
    now?: Date;
  }): Promise<void> {
    const now = (params.now ?? new Date()).toISOString();
    await this.db.query(
      `UPDATE tournament_matches
       SET room_code = $3,
           updated_at = $4
       WHERE tournament_id = $1
         AND id = $2
         AND status IN ('check_in', 'ready', 'active', 'suspended')`,
      [params.tournamentId, params.matchId, params.roomCode, now]
    );
  }

  public async markRoundPlaying(params: {
    tournamentId: string;
    roundNumber: number;
    matchIds: readonly string[];
    startedAt?: Date;
  }): Promise<void> {
    const now = (params.startedAt ?? new Date()).toISOString();
    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE tournament_rounds
         SET status = 'playing',
             started_at = COALESCE(started_at, $3),
             updated_at = $3
         WHERE tournament_id = $1 AND round_number = $2 AND status = 'check_in'`,
        [params.tournamentId, params.roundNumber, now]
      );
      if (params.matchIds.length > 0) {
        for (const matchId of params.matchIds) {
          await client.query(
            `UPDATE tournament_matches
             SET status = 'active',
                 started_at = COALESCE(started_at, $3),
                 version = version + 1,
                 updated_at = $3
             WHERE tournament_id = $1
               AND id = $2
               AND status IN ('check_in', 'ready')`,
            [params.tournamentId, matchId, now]
          );
        }
      }
    });
  }

  public async markMatchSuspended(params: {
    tournamentId: string;
    matchId: string;
    reason: string;
    now?: Date;
  }): Promise<boolean> {
    const now = (params.now ?? new Date()).toISOString();
    const res = await this.db.query(
      `UPDATE tournament_matches
       SET status = 'suspended',
           suspension_reason = $3,
           version = version + 1,
           updated_at = $4
       WHERE tournament_id = $1
         AND id = $2
         AND status IN ('check_in', 'ready', 'active')`,
      [params.tournamentId, params.matchId, params.reason.slice(0, 240), now]
    );
    return res.rowCount > 0;
  }

  public async resetSuspendedMatchToReady(params: {
    tournamentId: string;
    matchId: string;
    now?: Date;
  }): Promise<boolean> {
    const now = (params.now ?? new Date()).toISOString();
    const res = await this.db.query(
      `UPDATE tournament_matches
       SET status = 'ready',
           suspension_reason = NULL,
           version = version + 1,
           updated_at = $3
       WHERE tournament_id = $1
         AND id = $2
         AND status = 'suspended'`,
      [params.tournamentId, params.matchId, now]
    );
    return res.rowCount > 0;
  }

  /**
   * Atomically resolves a match once, updates participant statuses, propagates the
   * winner (or empty slot on double_no_show) into the downstream bracket node,
   * recursively resolves any downstream nodes whose feeders are ALL terminal,
   * and evaluates the round barrier.
   */
  public async recordMatchResolution(params: {
    tournamentId: string;
    matchId: string;
    outcome: 'completed' | 'walkover' | 'double_no_show';
    winnerPlayerId?: string | null;
    loserPlayerId?: string | null;
    finishReason: Exclude<TournamentMatchFinishReason, 'bye' | 'cancelled'>;
    now?: Date;
  }): Promise<{
    applied: boolean;
    roundCompleted: boolean;
    nextRoundNumber: number | null;
    tournamentStatus: TournamentStatus;
    championPlayerId: string | null;
    state: PublicTournamentStateDTO;
  }> {
    const now = (params.now ?? new Date()).toISOString();
    const TERMINAL_STATUSES = [
      'completed',
      'bye',
      'walkover',
      'double_no_show',
      'cancelled',
    ];

    return this.db.withTransaction(async (client) => {
      // Lock order: tournament -> round -> match (prevents deadlocks)
      const tRes = await client.query<TournamentRow>(
        `SELECT * FROM tournaments WHERE id = $1 FOR UPDATE`,
        [params.tournamentId]
      );
      if (tRes.rows.length === 0) {
        throw new TournamentRepositoryError(
          'TOURNAMENT_NOT_FOUND',
          404,
          'Torneo no encontrado.'
        );
      }
      let tournament = tRes.rows[0];

      const mRes = await client.query<MatchRow>(
        `SELECT * FROM tournament_matches
         WHERE tournament_id = $1 AND id = $2
         FOR UPDATE`,
        [params.tournamentId, params.matchId]
      );
      if (mRes.rows.length === 0) {
        throw new TournamentRepositoryError(
          'INVALID_STATE',
          404,
          'Enfrentamiento no encontrado.'
        );
      }
      const match = mRes.rows[0];

      // Idempotent ignore if already terminal
      if (TERMINAL_STATUSES.includes(match.status)) {
        const state = await this.loadPublicStateInClient(client, tournament);
        return {
          applied: false,
          roundCompleted: false,
          nextRoundNumber: null,
          tournamentStatus: tournament.status,
          championPlayerId: tournament.champion_player_id,
          state,
        };
      }

      if (params.outcome === 'double_no_show') {
        await client.query(
          `UPDATE tournament_matches
           SET status = 'double_no_show',
               winner_player_id = NULL,
               loser_player_id = NULL,
               finish_reason = 'double_no_show',
               suspension_reason = NULL,
               version = version + 1,
               finished_at = $3,
               updated_at = $3
           WHERE tournament_id = $1 AND id = $2`,
          [params.tournamentId, match.id, now]
        );
        for (const pid of [match.slot_a_player_id, match.slot_b_player_id]) {
          if (pid) {
            await client.query(
              `UPDATE tournament_participants
               SET status = 'no_show',
                   elimination_reason = 'double_no_show',
                   eliminated_round = $3
               WHERE tournament_id = $1 AND player_id = $2`,
              [params.tournamentId, pid, match.round_number]
            );
          }
        }
      } else {
        const winnerId = params.winnerPlayerId ?? null;
        if (
          !winnerId ||
          (winnerId !== match.slot_a_player_id && winnerId !== match.slot_b_player_id)
        ) {
          throw new TournamentRepositoryError(
            'INVALID_STATE',
            400,
            'El ganador no pertenece a este enfrentamiento.'
          );
        }
        const computedLoserId =
          winnerId === match.slot_a_player_id
            ? match.slot_b_player_id
            : match.slot_a_player_id;
        const loserId = params.loserPlayerId ?? computedLoserId;

        await client.query(
          `UPDATE tournament_matches
           SET status = $3,
               winner_player_id = $4,
               loser_player_id = $5,
               finish_reason = $6,
               suspension_reason = NULL,
               version = version + 1,
               finished_at = $7,
               updated_at = $7
           WHERE tournament_id = $1 AND id = $2`,
          [
            params.tournamentId,
            match.id,
            params.outcome,
            winnerId,
            loserId,
            params.finishReason,
            now,
          ]
        );

        if (loserId) {
          const isNoShow = params.finishReason === 'no_show';
          const elimReason: TournamentEliminationReason =
            params.finishReason === 'forfeit'
              ? 'forfeit'
              : isNoShow
                ? 'no_show'
                : 'versus_loss';
          await client.query(
            `UPDATE tournament_participants
             SET status = $3,
                 elimination_reason = $4,
                 eliminated_round = $5
             WHERE tournament_id = $1 AND player_id = $2`,
            [
              params.tournamentId,
              loserId,
              isNoShow ? 'no_show' : 'eliminated',
              elimReason,
              match.round_number,
            ]
          );
        }

        // Place winner into downstream bracket node
        if (match.next_match_id && match.next_match_slot) {
          const col =
            match.next_match_slot === 'a' ? 'slot_a_player_id' : 'slot_b_player_id';
          await client.query(
            `UPDATE tournament_matches
             SET ${col} = $3,
                 version = version + 1,
                 updated_at = $4
             WHERE tournament_id = $1 AND id = $2`,
            [params.tournamentId, match.next_match_id, winnerId, now]
          );
        }
      }

      // Recursively auto-resolve downstream nodes whose feeders are ALL terminal
      const queue: Array<string> = match.next_match_id ? [match.next_match_id] : [];
      while (queue.length > 0) {
        const downstreamId = queue.shift()!;
        const dRes = await client.query<MatchRow>(
          `SELECT * FROM tournament_matches
           WHERE tournament_id = $1 AND id = $2
           FOR UPDATE`,
          [params.tournamentId, downstreamId]
        );
        if (dRes.rows.length === 0) continue;
        const dMatch = dRes.rows[0];
        if (TERMINAL_STATUSES.includes(dMatch.status)) continue;

        const feedersRes = await client.query<MatchRow>(
          `SELECT status FROM tournament_matches
           WHERE tournament_id = $1 AND next_match_id = $2`,
          [params.tournamentId, dMatch.id]
        );
        const allFeedersTerminal =
          feedersRes.rows.length > 0 &&
          feedersRes.rows.every((f) => TERMINAL_STATUSES.includes(f.status));
        if (!allFeedersTerminal) continue;

        const hasA = dMatch.slot_a_player_id !== null;
        const hasB = dMatch.slot_b_player_id !== null;

        if (hasA && hasB) {
          // Both slots filled -> real match waits for its round to start
          continue;
        } else if (hasA || hasB) {
          const advancer = (dMatch.slot_a_player_id ?? dMatch.slot_b_player_id)!;
          await client.query(
            `UPDATE tournament_matches
             SET status = 'walkover',
                 winner_player_id = $3,
                 loser_player_id = NULL,
                 finish_reason = 'walkover',
                 version = version + 1,
                 finished_at = $4,
                 updated_at = $4
             WHERE tournament_id = $1 AND id = $2`,
            [params.tournamentId, dMatch.id, advancer, now]
          );
          if (dMatch.next_match_id && dMatch.next_match_slot) {
            const col =
              dMatch.next_match_slot === 'a' ? 'slot_a_player_id' : 'slot_b_player_id';
            await client.query(
              `UPDATE tournament_matches
               SET ${col} = $3,
                   version = version + 1,
                   updated_at = $4
               WHERE tournament_id = $1 AND id = $2`,
              [params.tournamentId, dMatch.next_match_id, advancer, now]
            );
            queue.push(dMatch.next_match_id);
          }
        } else {
          // 0 players advanced -> double_no_show propagates downstream
          await client.query(
            `UPDATE tournament_matches
             SET status = 'double_no_show',
                 winner_player_id = NULL,
                 loser_player_id = NULL,
                 finish_reason = 'double_no_show',
                 version = version + 1,
                 finished_at = $3,
                 updated_at = $3
             WHERE tournament_id = $1 AND id = $2`,
            [params.tournamentId, dMatch.id, now]
          );
          if (dMatch.next_match_id) {
            queue.push(dMatch.next_match_id);
          }
        }
      }

      // Check Final match status to finalize tournament (champion or cancelled)
      const finalRes = await client.query<MatchRow>(
        `SELECT * FROM tournament_matches
         WHERE tournament_id = $1 AND next_match_id IS NULL
         FOR UPDATE`,
        [params.tournamentId]
      );
      const finalMatch = finalRes.rows[0];
      if (finalMatch && TERMINAL_STATUSES.includes(finalMatch.status)) {
        // Close any open rounds
        await client.query(
          `UPDATE tournament_rounds
           SET status = 'completed',
               finished_at = COALESCE(finished_at, $2),
               updated_at = $2
           WHERE tournament_id = $1 AND status <> 'completed'`,
          [params.tournamentId, now]
        );

        if (finalMatch.winner_player_id) {
          await client.query(
            `UPDATE tournament_participants
             SET status = 'winner'
             WHERE tournament_id = $1 AND player_id = $2`,
            [params.tournamentId, finalMatch.winner_player_id]
          );
          const upd = await client.query<TournamentRow>(
            `UPDATE tournaments
             SET status = 'completed',
                 champion_player_id = $2,
                 finished_at = $3,
                 updated_at = $3
             WHERE id = $1
             RETURNING *`,
            [params.tournamentId, finalMatch.winner_player_id, now]
          );
          tournament = upd.rows[0];
        } else {
          const upd = await client.query<TournamentRow>(
            `UPDATE tournaments
             SET status = 'cancelled',
                 champion_player_id = NULL,
                 finished_at = $2,
                 updated_at = $2
             WHERE id = $1
             RETURNING *`,
            [params.tournamentId, now]
          );
          tournament = upd.rows[0];
        }

        const state = await this.loadPublicStateInClient(client, tournament);
        return {
          applied: true,
          roundCompleted: true,
          nextRoundNumber: null,
          tournamentStatus: tournament.status,
          championPlayerId: tournament.champion_player_id,
          state,
        };
      }

      // Evaluate round barrier for current round
      const remRes = await client.query<{ count: string | number }>(
        `SELECT COUNT(*) AS count
         FROM tournament_matches
         WHERE tournament_id = $1
           AND round_number = $2
           AND status NOT IN ('completed', 'bye', 'walkover', 'double_no_show', 'cancelled')`,
        [params.tournamentId, match.round_number]
      );
      const roundCompleted = Number(remRes.rows[0].count) === 0;
      let nextRoundNumber: number | null = null;

      if (roundCompleted) {
        await client.query(
          `UPDATE tournament_rounds
           SET status = 'completed',
               finished_at = COALESCE(finished_at, $3),
               updated_at = $3
           WHERE tournament_id = $1 AND round_number = $2`,
          [params.tournamentId, match.round_number, now]
        );
        const candidateNext = match.round_number + 1;
        if (candidateNext <= Number(tournament.total_rounds)) {
          nextRoundNumber = candidateNext;
        }
      }

      const state = await this.loadPublicStateInClient(client, tournament);
      return {
        applied: true,
        roundCompleted,
        nextRoundNumber,
        tournamentStatus: tournament.status,
        championPlayerId: tournament.champion_player_id,
        state,
      };
    });
  }
}
