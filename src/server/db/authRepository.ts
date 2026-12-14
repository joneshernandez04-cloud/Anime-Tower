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
import type { VerifiedGoogleIdentity } from '../security/googleAuth.ts';
import {
  DatabaseConflictError,
  type DbQueryExecutor,
  type DbTransactionClient,
  type PlayerPublicProfile,
} from './types.ts';

interface PlayerRow {
  id: string;
  username: string;
  username_normalized: string;
  display_name: string;
  email: string | null;
  email_normalized: string | null;
  password_hash: string | null;
  password_salt: string | null;
  role: 'player' | 'admin';
  created_at: Date | string;
  last_login_at: Date | string | null;
  needs_username_setup?: boolean;
  free_username_changes_used?: number;
  username_changed_at?: Date | string | null;
  has_google_linked?: boolean;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toPublicProfile(
  row: Omit<PlayerRow, 'username_normalized' | 'email_normalized' | 'password_hash' | 'password_salt'> & {
    password_hash?: string | null;
    password_salt?: string | null;
    has_password?: boolean;
    has_google_linked?: boolean;
  }
): PlayerPublicProfile {
  const needsUsernameSetup = Boolean(row.needs_username_setup);
  const freeUsernameChangesUsed = Math.max(
    0,
    Number(row.free_username_changes_used ?? 0)
  );
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email ?? null,
    hasPassword:
      row.has_password ?? Boolean(row.password_hash && row.password_salt),
    hasGoogleLinked: Boolean(row.has_google_linked),
    needsUsernameSetup,
    freeUsernameChangesUsed,
    canChangeUsernameFree: !needsUsernameSetup && freeUsernameChangesUsed < 1,
    usernameChangedAt: toIso(row.username_changed_at),
    role: row.role === 'admin' ? 'admin' : 'player',
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    lastLoginAt: toIso(row.last_login_at),
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { code?: unknown }).code === '23505';
}

function getPgConstraintName(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  return String((error as { constraint?: unknown }).constraint ?? '');
}

function sanitizeUsernameBase(emailOrName: string): string {
  const localPart = emailOrName.includes('@')
    ? emailOrName.split('@')[0]
    : emailOrName;
  const cleaned = localPart
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 16);
  return cleaned.length >= 3 ? cleaned : 'jugador';
}

export interface AuthSessionOutcome {
  player: PlayerPublicProfile;
  sessionToken: string;
  ttlSeconds: number;
  expiresAt: string;
  isNewAccount?: boolean;
}

export type LinkGoogleOutcome =
  | {
      ok: true;
      alreadyLinked: boolean;
      player: PlayerPublicProfile;
    }
  | {
      ok: false;
      code:
        | 'INVALID_PASSWORD'
        | 'GOOGLE_ALREADY_LINKED_TO_OTHER'
        | 'PLAYER_ALREADY_HAS_GOOGLE'
        | 'PLAYER_NOT_FOUND';
      error: string;
      status: number;
    };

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

  private async initializeNewPlayerResourcesInTx(
    tx: DbTransactionClient,
    playerId: string,
    nowIso: string
  ): Promise<void> {
    await tx.query(
      `INSERT INTO player_stats (player_id, updated_at) VALUES ($1, $2)`,
      [playerId, nowIso]
    );

    await tx.query(
      `
      INSERT INTO player_wallets (
        player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, created_at, updated_at
      )
      VALUES ($1, 0, 0, 0, $2, $3, $3)
      ON CONFLICT (player_id) DO NOTHING
      `,
      [playerId, DEFAULT_AVATAR_ID, nowIso]
    );

    for (const defaultAvatarId of getDefaultUnlockedAvatarIds()) {
      await tx.query(
        `
        INSERT INTO player_avatars (player_id, avatar_id, unlock_source, price_paid, unlocked_at)
        VALUES ($1, $2, 'default', 0, $3)
        ON CONFLICT (player_id, avatar_id) DO NOTHING
        `,
        [playerId, defaultAvatarId, nowIso]
      );
    }
  }

  private async createSessionInTx(
    tx: DbTransactionClient,
    playerId: string,
    now: Date
  ): Promise<{ rawToken: string; ttlSeconds: number; expiresAt: string }> {
    const sessionId = crypto.randomUUID();
    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const ttlSeconds = this.getSessionTtlSeconds();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    await tx.query(
      `
      INSERT INTO player_sessions (id, player_id, token_hash, expires_at, created_at, last_seen_at)
      VALUES ($1, $2, $3, $4, $5, $5)
      `,
      [sessionId, playerId, tokenHash, expiresAt.toISOString(), now.toISOString()]
    );

    return {
      rawToken,
      ttlSeconds,
      expiresAt: expiresAt.toISOString(),
    };
  }

  public async registerPlayer(params: {
    username: string;
    usernameNormalized: string;
    displayName: string;
    email?: string | null;
    emailNormalized?: string | null;
    password: string;
  }): Promise<AuthSessionOutcome> {
    const { salt, hash } = await hashPassword(params.password);
    const playerId = crypto.randomUUID();
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      const result = await this.db.withTransaction(async (tx) => {
        const inserted = await tx.query<PlayerRow>(
          `
          INSERT INTO players (
            id, username, username_normalized, display_name, email, email_normalized,
            password_hash, password_salt, role, created_at, updated_at, last_login_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'player', $9, $9, $9)
          RETURNING id, username, display_name, email, role, created_at, last_login_at,
                    TRUE AS has_password, FALSE AS has_google_linked
          `,
          [
            playerId,
            params.username,
            params.usernameNormalized,
            params.displayName,
            params.email ?? null,
            params.emailNormalized ?? null,
            hash,
            salt,
            nowIso,
          ]
        );

        await this.initializeNewPlayerResourcesInTx(tx, playerId, nowIso);
        const session = await this.createSessionInTx(tx, playerId, now);

        return {
          player: toPublicProfile({
            ...inserted.rows[0],
            password_hash: hash,
            password_salt: salt,
          }),
          session,
        };
      });

      return {
        player: result.player,
        sessionToken: result.session.rawToken,
        ttlSeconds: result.session.ttlSeconds,
        expiresAt: result.session.expiresAt,
      };
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        const constraint = getPgConstraintName(error);
        if (constraint.includes('email')) {
          throw new DatabaseConflictError(
            'No se pudo crear la cuenta con esos datos. Verifica tu usuario o correo.',
            'REGISTRATION_CONFLICT'
          );
        }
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
    const found = await this.db.query<
      PlayerRow & { has_google_linked: boolean }
    >(
      `
      SELECT p.id, p.username, p.username_normalized, p.display_name, p.email,
             p.password_hash, p.password_salt, p.role, p.created_at, p.last_login_at,
             p.needs_username_setup, p.free_username_changes_used, p.username_changed_at,
             EXISTS (
               SELECT 1 FROM player_identities pi
               WHERE pi.player_id = p.id AND pi.provider = 'google'
             ) AS has_google_linked
      FROM players p
      WHERE p.username_normalized = $1 OR p.email_normalized = $1
      LIMIT 1
      `,
      [params.usernameNormalized]
    );

    if (found.rows.length === 0) {
      await runDummyPasswordCheck(params.password);
      return null;
    }

    const row = found.rows[0];
    if (!row.password_hash || !row.password_salt) {
      await runDummyPasswordCheck(params.password);
      return null;
    }

    const valid = await verifyPassword(
      params.password,
      row.password_salt,
      row.password_hash
    );
    if (!valid) {
      return null;
    }

    const now = new Date();
    const session = await this.db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE players SET last_login_at = $1, updated_at = $1 WHERE id = $2`,
        [now.toISOString(), row.id]
      );
      return this.createSessionInTx(tx, row.id, now);
    });

    return {
      player: toPublicProfile({
        ...row,
        last_login_at: now.toISOString(),
      }),
      sessionToken: session.rawToken,
      ttlSeconds: session.ttlSeconds,
      expiresAt: session.expiresAt,
    };
  }

  /**
   * Authenticates or registers a player via a server-verified Google OIDC identity.
   * Security guarantees:
   * - Never auto-links to an existing email/password account solely by email match.
   * - Never creates duplicate accounts when email matches an existing player.
   * - Atomically creates player, identity, stats, wallet, starter avatar, and session.
   */
  public async authenticateWithGoogle(
    verifiedUser: VerifiedGoogleIdentity
  ): Promise<AuthSessionOutcome> {
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      return await this.db.withTransaction(async (tx) => {
        const existingIdentity = await tx.query<
        PlayerRow & { has_password: boolean }
      >(
        `
        SELECT p.id, p.username, p.username_normalized, p.display_name, p.email,
               p.password_hash, p.password_salt, p.role, p.created_at, p.last_login_at,
               p.needs_username_setup, p.free_username_changes_used, p.username_changed_at,
               (p.password_hash IS NOT NULL AND p.password_salt IS NOT NULL) AS has_password
        FROM player_identities pi
        INNER JOIN players p ON p.id = pi.player_id
        WHERE pi.provider = 'google' AND pi.provider_subject = $1
        LIMIT 1
        `,
        [verifiedUser.sub]
      );

      if (existingIdentity.rows.length > 0) {
        const playerRow = existingIdentity.rows[0];
        await tx.query(
          `
          UPDATE player_identities
          SET email = $2, email_verified = TRUE, last_used_at = $3
          WHERE provider = 'google' AND provider_subject = $1
          `,
          [verifiedUser.sub, verifiedUser.email, nowIso]
        );
        await tx.query(
          `UPDATE players SET last_login_at = $2, updated_at = $2 WHERE id = $1`,
          [playerRow.id, nowIso]
        );

        const session = await this.createSessionInTx(tx, playerRow.id, now);
        return {
          player: toPublicProfile({
            ...playerRow,
            last_login_at: nowIso,
            has_google_linked: true,
          }),
          sessionToken: session.rawToken,
          ttlSeconds: session.ttlSeconds,
          expiresAt: session.expiresAt,
          isNewAccount: false,
        };
      }

      // Check if email matches an existing unlinked account — NEVER auto-link!
      const emailCollision = await tx.query<{ id: string }>(
        `SELECT id FROM players WHERE email_normalized = $1 LIMIT 1`,
        [verifiedUser.emailNormalized]
      );
      if (emailCollision.rows.length > 0) {
        throw new DatabaseConflictError(
          'No se pudo completar el acceso directo con Google. Si ya tienes una cuenta creada, inicia sesión con tu contraseña y vincula Google desde tu perfil.',
          'ACCOUNT_LINK_REQUIRED'
        );
      }

      // Generate a unique username for the new Google-backed player
      const base = sanitizeUsernameBase(verifiedUser.email);
      let candidateUsername = base;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const existingUser = await tx.query<{ id: string }>(
          `SELECT id FROM players WHERE username_normalized = $1 LIMIT 1`,
          [candidateUsername.toLowerCase()]
        );
        if (existingUser.rows.length === 0) break;
        const suffix = crypto.randomBytes(2).toString('hex');
        candidateUsername = `${base.slice(0, 19)}_${suffix}`;
      }

      const playerId = crypto.randomUUID();
      const identityId = crypto.randomUUID();
      const displayName = (verifiedUser.name || candidateUsername)
        .replace(/[\u0000-\u001F\u007F<>]/g, '')
        .trim()
        .slice(0, 24) || candidateUsername;

      const inserted = await tx.query<PlayerRow>(
        `
        INSERT INTO players (
          id, username, username_normalized, display_name, email, email_normalized,
          password_hash, password_salt, role, needs_username_setup, free_username_changes_used,
          created_at, updated_at, last_login_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, 'player', TRUE, 0, $7, $7, $7)
        RETURNING id, username, display_name, email, role,
                  needs_username_setup, free_username_changes_used, username_changed_at,
                  created_at, last_login_at
        `,
        [
          playerId,
          candidateUsername,
          candidateUsername.toLowerCase(),
          displayName,
          verifiedUser.email,
          verifiedUser.emailNormalized,
          nowIso,
        ]
      );

      await tx.query(
        `
        INSERT INTO player_identities (
          id, player_id, provider, provider_subject, email, email_verified, created_at, last_used_at
        )
        VALUES ($1, $2, 'google', $3, $4, TRUE, $5, $5)
        `,
        [identityId, playerId, verifiedUser.sub, verifiedUser.email, nowIso]
      );

      await this.initializeNewPlayerResourcesInTx(tx, playerId, nowIso);
      const session = await this.createSessionInTx(tx, playerId, now);

      return {
        player: toPublicProfile({
          ...inserted.rows[0],
          password_hash: null,
          password_salt: null,
          has_password: false,
          has_google_linked: true,
        }),
        sessionToken: session.rawToken,
        ttlSeconds: session.ttlSeconds,
        expiresAt: session.expiresAt,
        isNewAccount: true,
      };
    });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new DatabaseConflictError(
          'No se pudo completar el acceso directo con Google. Si ya tienes una cuenta creada, inicia sesión con tu contraseña y vincula Google desde tu perfil.',
          'ACCOUNT_LINK_REQUIRED'
        );
      }
      throw error;
    }
  }

  /**
   * Safely links a verified Google identity to an already-authenticated player.
   */
  public async linkGoogleToPlayer(params: {
    playerId: string;
    verifiedUser: VerifiedGoogleIdentity;
    currentPassword?: string;
  }): Promise<LinkGoogleOutcome> {
    const nowIso = new Date().toISOString();

    try {
      return await this.db.withTransaction(async (tx) => {
        const playerRes = await tx.query<PlayerRow>(
        `
        SELECT id, username, username_normalized, display_name, email, email_normalized,
               password_hash, password_salt, role,
               needs_username_setup, free_username_changes_used, username_changed_at,
               created_at, last_login_at
        FROM players
        WHERE id = $1
        FOR UPDATE
        `,
        [params.playerId]
      );

      if (playerRes.rows.length === 0) {
        return {
          ok: false,
          code: 'PLAYER_NOT_FOUND',
          error: 'No se encontró la cuenta del jugador.',
          status: 404,
        };
      }

      const playerRow = playerRes.rows[0];
      const hasPassword = Boolean(playerRow.password_hash && playerRow.password_salt);

      const subjectOwner = await tx.query<{ player_id: string }>(
        `
        SELECT player_id
        FROM player_identities
        WHERE provider = 'google' AND provider_subject = $1
        LIMIT 1
        `,
        [params.verifiedUser.sub]
      );

      if (subjectOwner.rows.length > 0) {
        if (subjectOwner.rows[0].player_id === params.playerId) {
          return {
            ok: true,
            alreadyLinked: true,
            player: toPublicProfile({
              ...playerRow,
              has_password: hasPassword,
              has_google_linked: true,
            }),
          };
        }
        return {
          ok: false,
          code: 'GOOGLE_ALREADY_LINKED_TO_OTHER',
          error: 'Esta cuenta de Google ya está vinculada a otro jugador.',
          status: 409,
        };
      }

      const existingPlayerGoogle = await tx.query<{ id: string }>(
        `
        SELECT id
        FROM player_identities
        WHERE player_id = $1 AND provider = 'google'
        LIMIT 1
        `,
        [params.playerId]
      );

      if (existingPlayerGoogle.rows.length > 0) {
        return {
          ok: false,
          code: 'PLAYER_ALREADY_HAS_GOOGLE',
          error: 'Tu cuenta ya tiene una identidad de Google vinculada.',
          status: 409,
        };
      }

      await tx.query(
        `
        INSERT INTO player_identities (
          id, player_id, provider, provider_subject, email, email_verified, created_at, last_used_at
        )
        VALUES ($1, $2, 'google', $3, $4, TRUE, $5, $5)
        `,
        [
          crypto.randomUUID(),
          params.playerId,
          params.verifiedUser.sub,
          params.verifiedUser.email,
          nowIso,
        ]
      );

      let finalEmail = playerRow.email;
      if (!playerRow.email_normalized) {
        const emailTaken = await tx.query<{ id: string }>(
          `SELECT id FROM players WHERE email_normalized = $1 AND id <> $2 LIMIT 1`,
          [params.verifiedUser.emailNormalized, params.playerId]
        );
        if (emailTaken.rows.length === 0) {
          await tx.query(
            `UPDATE players SET email = $2, email_normalized = $3, updated_at = $4 WHERE id = $1`,
            [
              params.playerId,
              params.verifiedUser.email,
              params.verifiedUser.emailNormalized,
              nowIso,
            ]
          );
          finalEmail = params.verifiedUser.email;
        }
      }

      return {
        ok: true,
        alreadyLinked: false,
        player: toPublicProfile({
          ...playerRow,
          email: finalEmail,
          has_password: hasPassword,
          has_google_linked: true,
        }),
      };
    });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        const constraint = getPgConstraintName(error);
        if (constraint.includes('player_id')) {
          return {
            ok: false,
            code: 'PLAYER_ALREADY_HAS_GOOGLE',
            error: 'Tu cuenta ya tiene una identidad de Google vinculada.',
            status: 409,
          };
        }
        return {
          ok: false,
          code: 'GOOGLE_ALREADY_LINKED_TO_OTHER',
          error: 'Esta cuenta de Google ya está vinculada a otro jugador.',
          status: 409,
        };
      }
      throw error;
    }
  }

  public async resolveSession(rawToken: string): Promise<PlayerPublicProfile | null> {
    const tokenHash = hashSessionToken(rawToken);
    const nowIso = new Date().toISOString();

    const result = await this.db.query<
      Omit<PlayerRow, 'password_hash' | 'password_salt' | 'username_normalized' | 'email_normalized'> & {
        session_id: string;
        has_password: boolean;
        has_google_linked: boolean;
      }
    >(
      `
      SELECT s.id AS session_id, p.id, p.username, p.display_name, p.email, p.role,
             p.needs_username_setup, p.free_username_changes_used, p.username_changed_at,
             p.created_at, p.last_login_at,
             (p.password_hash IS NOT NULL AND p.password_salt IS NOT NULL) AS has_password,
             EXISTS (
               SELECT 1 FROM player_identities pi
               WHERE pi.player_id = p.id AND pi.provider = 'google'
             ) AS has_google_linked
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

  /**
   * Configures the initial permanent username (when needs_username_setup = TRUE,
   * without consuming the free change) or applies the single free username change
   * atomically under SELECT ... FOR UPDATE.
   */
  public async updateUsername(params: {
    playerId: string;
    username: string;
    usernameNormalized: string;
  }): Promise<
    | { ok: true; changed: boolean; player: PlayerPublicProfile }
    | {
        ok: false;
        code: 'PLAYER_NOT_FOUND' | 'USERNAME_CHANGE_LIMIT_REACHED';
        status: 404 | 403;
        error: string;
      }
  > {
    const nowIso = new Date().toISOString();

    try {
      return await this.db.withTransaction(async (tx) => {
        const currentRes = await tx.query<
          PlayerRow & { has_password: boolean; has_google_linked: boolean }
        >(
          `
          SELECT p.id, p.username, p.username_normalized, p.display_name, p.email, p.email_normalized,
                 p.password_hash, p.password_salt, p.role,
                 p.needs_username_setup, p.free_username_changes_used, p.username_changed_at,
                 p.created_at, p.last_login_at,
                 (p.password_hash IS NOT NULL AND p.password_salt IS NOT NULL) AS has_password,
                 EXISTS (
                   SELECT 1 FROM player_identities pi
                   WHERE pi.player_id = p.id AND pi.provider = 'google'
                 ) AS has_google_linked
          FROM players p
          WHERE p.id = $1
          FOR UPDATE
          `,
          [params.playerId]
        );

        if (currentRes.rows.length === 0) {
          return {
            ok: false,
            code: 'PLAYER_NOT_FOUND',
            status: 404,
            error: 'No se encontró la cuenta del jugador.',
          };
        }

        const row = currentRes.rows[0];
        const needsSetup = Boolean(row.needs_username_setup);
        const changesUsed = Math.max(0, Number(row.free_username_changes_used ?? 0));

        // Same normalized username: confirm initial setup if pending, otherwise do not consume free change.
        if (row.username_normalized === params.usernameNormalized) {
          if (!needsSetup && row.username === params.username) {
            return {
              ok: true,
              changed: false,
              player: toPublicProfile(row),
            };
          }
          const updatedSame = await tx.query<PlayerRow>(
            `
            UPDATE players
            SET username = $2,
                display_name = CASE WHEN display_name = username THEN $2 ELSE display_name END,
                needs_username_setup = FALSE,
                username_changed_at = CASE WHEN needs_username_setup THEN $3 ELSE username_changed_at END,
                updated_at = $3
            WHERE id = $1
            RETURNING id, username, display_name, email, role,
                      needs_username_setup, free_username_changes_used, username_changed_at,
                      created_at, last_login_at
            `,
            [params.playerId, params.username, nowIso]
          );
          return {
            ok: true,
            changed: true,
            player: toPublicProfile({
              ...updatedSame.rows[0],
              has_password: row.has_password,
              has_google_linked: row.has_google_linked,
            }),
          };
        }

        if (!needsSetup && changesUsed >= 1) {
          return {
            ok: false,
            code: 'USERNAME_CHANGE_LIMIT_REACHED',
            status: 403,
            error: 'Ya utilizaste tu único cambio gratuito de nombre de usuario.',
          };
        }

        const updated = await tx.query<PlayerRow>(
          `
          UPDATE players
          SET username = $2,
              username_normalized = $3,
              display_name = CASE WHEN display_name = username THEN $2 ELSE display_name END,
              needs_username_setup = FALSE,
              free_username_changes_used = CASE
                WHEN needs_username_setup THEN free_username_changes_used
                ELSE free_username_changes_used + 1
              END,
              username_changed_at = $4,
              updated_at = $4
          WHERE id = $1
          RETURNING id, username, display_name, email, role,
                    needs_username_setup, free_username_changes_used, username_changed_at,
                    created_at, last_login_at
          `,
          [params.playerId, params.username, params.usernameNormalized, nowIso]
        );

        return {
          ok: true,
          changed: true,
          player: toPublicProfile({
            ...updated.rows[0],
            has_password: row.has_password,
            has_google_linked: row.has_google_linked,
          }),
        };
      });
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
}
