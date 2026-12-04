import type {
  DbQueryExecutor,
  RoomSnapshotRecord,
  RoomSnapshotStatus,
} from './types.ts';

interface RoomSnapshotRow {
  room_code: string;
  room_id: string;
  mode: 'versus' | 'survival';
  status: RoomSnapshotStatus;
  phase: string;
  host_label: string;
  host_player_id: string | null;
  current_topic_id: string | null;
  current_topic_name: string | null;
  round_number: number;
  series_matches_played: number;
  player_count: number;
  state_summary: Record<string, unknown>;
  interrupted_reason: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  expires_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapSnapshot(row: RoomSnapshotRow): RoomSnapshotRecord {
  return {
    roomCode: row.room_code,
    roomId: row.room_id,
    mode: row.mode,
    status: row.status,
    phase: row.phase,
    hostLabel: row.host_label,
    hostPlayerId: row.host_player_id,
    currentTopicId: row.current_topic_id,
    currentTopicName: row.current_topic_name,
    roundNumber: Number(row.round_number ?? 0),
    seriesMatchesPlayed: Number(row.series_matches_played ?? 0),
    playerCount: Number(row.player_count ?? 0),
    stateSummary:
      row.state_summary && typeof row.state_summary === 'object'
        ? row.state_summary
        : {},
    interruptedReason: row.interrupted_reason ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    expiresAt: toIso(row.expires_at),
  };
}

export interface UpsertRoomSnapshotInput {
  roomCode: string;
  roomId: string;
  mode: 'versus' | 'survival';
  status: RoomSnapshotStatus;
  phase: string;
  hostLabel: string;
  hostPlayerId: string | null;
  currentTopicId: string | null;
  currentTopicName: string | null;
  roundNumber: number;
  seriesMatchesPlayed: number;
  playerCount: number;
  stateSummary: Record<string, unknown>;
  expiresAt: string;
  interruptedReason?: string | null;
}

export class RoomSnapshotRepository {
  private readonly db: DbQueryExecutor;

  constructor(db: DbQueryExecutor) {
    this.db = db;
  }

  public async upsertSnapshot(input: UpsertRoomSnapshotInput): Promise<void> {
    await this.db.query(
      `
      INSERT INTO room_snapshots (
        room_code, room_id, mode, status, phase, host_label, host_player_id,
        current_topic_id, current_topic_name, round_number, series_matches_played,
        player_count, state_summary, interrupted_reason, updated_at, expires_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13::jsonb, $14, NOW(), $15
      )
      ON CONFLICT (room_code) DO UPDATE SET
        room_id = EXCLUDED.room_id,
        mode = EXCLUDED.mode,
        status = EXCLUDED.status,
        phase = EXCLUDED.phase,
        host_label = EXCLUDED.host_label,
        host_player_id = EXCLUDED.host_player_id,
        current_topic_id = EXCLUDED.current_topic_id,
        current_topic_name = EXCLUDED.current_topic_name,
        round_number = EXCLUDED.round_number,
        series_matches_played = EXCLUDED.series_matches_played,
        player_count = EXCLUDED.player_count,
        state_summary = EXCLUDED.state_summary,
        interrupted_reason = EXCLUDED.interrupted_reason,
        updated_at = NOW(),
        expires_at = EXCLUDED.expires_at
      `,
      [
        input.roomCode,
        input.roomId,
        input.mode,
        input.status,
        input.phase,
        input.hostLabel,
        input.hostPlayerId,
        input.currentTopicId,
        input.currentTopicName,
        Math.max(0, Math.floor(input.roundNumber)),
        Math.max(0, Math.floor(input.seriesMatchesPlayed)),
        Math.max(0, Math.floor(input.playerCount)),
        JSON.stringify(input.stateSummary),
        input.interruptedReason ?? null,
        input.expiresAt,
      ]
    );
  }

  public async markRoomStatus(
    roomCode: string,
    status: RoomSnapshotStatus,
    interruptedReason: string | null = null
  ): Promise<void> {
    await this.db.query(
      `
      UPDATE room_snapshots
      SET status = $2,
          interrupted_reason = COALESCE($3, interrupted_reason),
          updated_at = NOW()
      WHERE room_code = $1
      `,
      [roomCode, status, interruptedReason]
    );
  }

  /**
   * Called once on server boot. Any room snapshot left in `lobby` or `active`
   * belonged to a previous server process whose in-memory sockets/timers no
   * longer exist. Marking them `interrupted_by_restart` guarantees clean,
   * honest recovery notices without corrupting timers or faking live sockets.
   */
  public async reconcileOrphanedRoomsOnStartup(
    reason = 'El servidor se reinició y la sala en tiempo real anterior caducó.'
  ): Promise<number> {
    const res = await this.db.query(
      `
      UPDATE room_snapshots
      SET status = 'interrupted_by_restart',
          interrupted_reason = $1,
          updated_at = NOW()
      WHERE status IN ('lobby', 'active')
      `,
      [reason]
    );
    return res.rowCount;
  }

  public async getSnapshotByCode(roomCode: string): Promise<RoomSnapshotRecord | null> {
    const res = await this.db.query<RoomSnapshotRow>(
      `SELECT * FROM room_snapshots WHERE room_code = $1 LIMIT 1`,
      [roomCode]
    );
    if (res.rows.length === 0) return null;
    return mapSnapshot(res.rows[0]);
  }
}
