import crypto from 'node:crypto';
import { DEFAULT_AVATAR_ID } from '../../game/avatarCatalog.ts';
import { getDefaultUnlockedAvatarIds } from '../../game/economyRules.ts';
import {
  DEFAULT_SESSION_TTL_DAYS,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  runDummyPasswordCheck,
  verifyPassword,
} from '../security/authSecurity.ts';
import {
  DatabaseConflictError,
  type DbQueryExecutor,
  type PlayerPublicProfile,
} from './types.ts';

interface PlayerRow {
  id: string;
  username: string;
  username_normalized: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
  role: 'player' | 'admin';
  created_at: Date | string;
  last_login_at: Date | string | null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toPublicProfile(row: Omit<PlayerRow, 'password_hash' | 'password_salt' | 'username_normalized'>): PlayerPublicProfile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'player',
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    lastLoginAt: toIso(row.last_login_at),
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { code?: unknown }).code === '23505';
}

export interface AuthSessionOutcome {
  player: PlayerPublicProfile;
  sessionToken: string;
  ttlSeconds: number;
  expiresAt: string;
}

export class AuthRepository {
  private readonly db: DbQueryExecutor;
  private readonly sessionTtlDays: number;

  constructor(db: DbQueryExecutor, sessionTtlDays = DEFAULT_SESSION_TTL_DAYS) {
    this.db = db;
    this.sessionTtlDays = Math.max(1, Math.min(90, Math.floor(sessionTtlDays)));
  }

  public getSessionTtlSeconds(): number {
    return this.sessionTtlDays * 24 * 60 * 60;
  }

  public async registerPlayer(params: {
    username: string;
    usernameNormalized: string;
    displayName: string;
    password: string;
  }): Promise<AuthSessionOutcome> {
    const { salt, hash } = await hashPassword(params.password);
    const playerId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const ttlSeconds = this.getSessionTtlSeconds();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    try {
      const player = await this.db.withTransaction(async (tx) => {
        const inserted = await tx.query<PlayerRow>(
          `
          INSERT INTO players (
            id, username, username_normalized, display_name,
            password_hash, password_salt, role, created_at, updated_at, last_login_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, 'player', $7, $7, $7)
          RETURNING id, username, display_name, role, created_at, last_login_at
          `,
          [
            playerId,
            params.username,
            params.usernameNormalized,
            params.displayName,
            hash,
            salt,
            now.toISOString(),
          ]
        );

        await tx.query(
          `INSERT INTO player_stats (player_id, updated_at) VALUES ($1, $2)`,
          [playerId, now.toISOString()]
        );

        await tx.query(
          `
          INSERT INTO player_wallets (
            player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, created_at, updated_at
          )
          VALUES ($1, 0, 0, 0, $2, $3, $3)
          ON CONFLICT (player_id) DO NOTHING
          `,
          [playerId, DEFAULT_AVATAR_ID, now.toISOString()]
        );

        for (const defaultAvatarId of getDefaultUnlockedAvatarIds()) {
          await tx.query(
            `
            INSERT INTO player_avatars (player_id, avatar_id, unlock_source, price_paid, unlocked_at)
            VALUES ($1, $2, 'default', 0, $3)
            ON CONFLICT (player_id, avatar_id) DO NOTHING
            `,
            [playerId, defaultAvatarId, now.toISOString()]
          );
        }

        await tx.query(
          `
          INSERT INTO player_sessions (id, player_id, token_hash, expires_at, created_at, last_seen_at)
          VALUES ($1, $2, $3, $4, $5, $5)
          `,
          [sessionId, playerId, tokenHash, expiresAt.toISOString(), now.toISOString()]
        );

        return toPublicProfile(inserted.rows[0]);
      });

      return {
        player,
        sessionToken: rawToken,
        ttlSeconds,
        expiresAt: expiresAt.toISOString(),
      };
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new DatabaseConflictError(
          'Ese nombre de usuario ya está registrado. Elige otro distinto.',
          'USERNAME_TAKEN'
        );
      }
      throw error;
    }
  }

  public async loginPlayer(params: {
    usernameNormalized: string;
    password: string;
  }): Promise<AuthSessionOutcome | null> {
    const found = await this.db.query<PlayerRow>(
      `
      SELECT id, username, username_normalized, display_name,
             password_hash, password_salt, role, created_at, last_login_at
      FROM players
      WHERE username_normalized = $1
      LIMIT 1
      `,
      [params.usernameNormalized]
    );

    if (found.rows.length === 0) {
      await runDummyPasswordCheck(params.password);
      return null;
    }

    const row = found.rows[0];
    const valid = await verifyPassword(
      params.password,
      row.password_salt,
      row.password_hash
    );
    if (!valid) {
      return null;
    }

    const sessionId = crypto.randomUUID();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const ttlSeconds = this.getSessionTtlSeconds();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE players SET last_login_at = $1, updated_at = $1 WHERE id = $2`,
        [now.toISOString(), row.id]
      );
      await tx.query(
        `
        INSERT INTO player_sessions (id, player_id, token_hash, expires_at, created_at, last_seen_at)
        VALUES ($1, $2, $3, $4, $5, $5)
        `,
        [sessionId, row.id, tokenHash, expiresAt.toISOString(), now.toISOString()]
      );
    });

    return {
      player: toPublicProfile({
        ...row,
        last_login_at: now.toISOString(),
      }),
      sessionToken: rawToken,
      ttlSeconds,
      expiresAt: expiresAt.toISOString(),
    };
  }

  public async resolveSession(rawToken: string): Promise<PlayerPublicProfile | null> {
    const tokenHash = hashSessionToken(rawToken);
    const nowIso = new Date().toISOString();

    const result = await this.db.query<
      Omit<PlayerRow, 'password_hash' | 'password_salt' | 'username_normalized'> & {
        session_id: string;
      }
    >(
      `
      SELECT s.id AS session_id, p.id, p.username, p.display_name, p.role, p.created_at, p.last_login_at
      FROM player_sessions s
      INNER JOIN players p ON p.id = s.player_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > $2
      LIMIT 1
      `,
      [tokenHash, nowIso]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    // Best-effort touch of last_seen_at without blocking auth
    void this.db
      .query(`UPDATE player_sessions SET last_seen_at = $1 WHERE id = $2`, [
        nowIso,
        row.session_id,
      ])
      .catch(() => {
        // ignore non-critical timestamp refresh failures
      });

    return toPublicProfile(row);
  }

  public async revokeSession(rawToken: string): Promise<void> {
    const tokenHash = hashSessionToken(rawToken);
    await this.db.query(
      `
      UPDATE player_sessions
      SET revoked_at = NOW()
      WHERE token_hash = $1 AND revoked_at IS NULL
      `,
      [tokenHash]
    );
  }

  public async revokeAllPlayerSessions(playerId: string): Promise<void> {
    await this.db.query(
      `
      UPDATE player_sessions
      SET revoked_at = NOW()
      WHERE player_id = $1 AND revoked_at IS NULL
      `,
      [playerId]
    );
  }

  public async purgeExpiredSessions(): Promise<number> {
    const res = await this.db.query(
      `
      DELETE FROM player_sessions
      WHERE expires_at <= NOW()
         OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days')
      `
    );
    return res.rowCount;
  }
}
