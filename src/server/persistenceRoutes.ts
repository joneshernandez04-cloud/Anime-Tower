import express from 'express';
import { getTopicById } from '../game/catalog.ts';
import type { AuthRepository } from './db/authRepository.ts';
import { EconomyRepository } from './db/economyRepository.ts';
import type { MatchRepository } from './db/matchRepository.ts';
import { ProgressionRepository } from './db/progressionRepository.ts';
import type { RankingRepository } from './db/rankingRepository.ts';
import {
  DatabaseConflictError,
  DatabaseUnavailableError,
  type DbQueryExecutor,
  type MatchMode,
  type PlayerPublicProfile,
  type VerificationSource,
} from './db/types.ts';
import {
  clearSessionCookie,
  createCsrfOriginMiddleware,
  extractSessionTokenFromRequest,
  setSessionCookie,
  validateAvatarIdPayload,
  validateClientMatchPayload,
  validateEconomyStateQuery,
  validateEconomyTransactionsQuery,
  validateGoogleAuthPayload,
  validateGoogleLinkPayload,
  validateLocalMigrationPayload,
  validateLoginPayload,
  validateRegisterPayload,
  validateUsernameUpdatePayload,
} from './security/authSecurity.ts';
import {
  createGoogleIdTokenVerifier,
  GoogleTokenVerificationError,
  type GoogleIdTokenVerifier,
} from './security/googleAuth.ts';
import {
  createRateLimitMiddleware,
  MemoryRateLimiter,
  type RateLimitConfig,
} from './security/rateLimiter.ts';
import { logServerError } from './security/safeLogger.ts';

export interface PersistenceRateLimitOverrides {
  authRegister?: RateLimitConfig;
  authLogin?: RateLimitConfig;
  authSession?: RateLimitConfig;
  profileRead?: RateLimitConfig;
  matchRecord?: RateLimitConfig;
  localMigrate?: RateLimitConfig;
  rankings?: RateLimitConfig;
  economyRead?: RateLimitConfig;
  avatarPurchase?: RateLimitConfig;
  avatarEquip?: RateLimitConfig;
  progressionRead?: RateLimitConfig;
  missionClaim?: RateLimitConfig;
}

export interface MountPersistenceRoutesOptions {
  app: express.Express;
  db: DbQueryExecutor;
  authRepo: AuthRepository;
  matchRepo: MatchRepository;
  rankingRepo: RankingRepository;
  economyRepo?: EconomyRepository;
  progressionRepo?: ProgressionRepository;
  allowedOrigins: Set<string>;
  isProduction: boolean;
  rateLimits?: PersistenceRateLimitOverrides;
  googleClientId?: string | null;
  verifyGoogleIdToken?: GoogleIdTokenVerifier;
}

export interface MountedPersistenceHandles {
  limiters: MemoryRateLimiter[];
}

function handlePersistenceError(
  context: string,
  error: unknown,
  res: express.Response
): void {
  if (error instanceof DatabaseUnavailableError) {
    logServerError(context, error);
    res.status(503).json({
      error: 'La base de datos no está disponible temporalmente. El modo invitado sigue operativo.',
      code: error.code,
    });
    return;
  }
  if (error instanceof DatabaseConflictError) {
    res.status(409).json({
      error: error.message,
      code: error.code,
    });
    return;
  }
  logServerError(context, error);
  res.status(500).json({
    error: 'Error interno al procesar la operación de persistencia.',
    code: 'INTERNAL_ERROR',
  });
}

function parseBoundedInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    return fallback;
  }
  const n = Number(raw.trim());
  if (!Number.isInteger(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function mountPersistenceRoutes(
  options: MountPersistenceRoutesOptions
): MountedPersistenceHandles {
  const {
    app,
    db,
    authRepo,
    matchRepo,
    rankingRepo,
    economyRepo = new EconomyRepository(db),
    progressionRepo = new ProgressionRepository(db, economyRepo),
    allowedOrigins,
    isProduction,
    rateLimits = {},
    googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || null,
    verifyGoogleIdToken = createGoogleIdTokenVerifier({ clientId: googleClientId }) ?? undefined,
  } = options;
  const googleAuthEnabled = Boolean(googleClientId && verifyGoogleIdToken);

  const authRegisterLimiter = new MemoryRateLimiter(
    rateLimits.authRegister ?? { windowMs: 15 * 60_000, maxRequests: 8 }
  );
  const authLoginLimiter = new MemoryRateLimiter(
    rateLimits.authLogin ?? { windowMs: 15 * 60_000, maxRequests: 15 }
  );
  const authSessionLimiter = new MemoryRateLimiter(
    rateLimits.authSession ?? { windowMs: 60_000, maxRequests: 60 }
  );
  const profileReadLimiter = new MemoryRateLimiter(
    rateLimits.profileRead ?? { windowMs: 60_000, maxRequests: 60 }
  );
  const matchRecordLimiter = new MemoryRateLimiter(
    rateLimits.matchRecord ?? { windowMs: 60_000, maxRequests: 30 }
  );
  const localMigrateLimiter = new MemoryRateLimiter(
    rateLimits.localMigrate ?? { windowMs: 15 * 60_000, maxRequests: 8 }
  );
  const rankingsLimiter = new MemoryRateLimiter(
    rateLimits.rankings ?? { windowMs: 60_000, maxRequests: 45 }
  );
  const economyReadLimiter = new MemoryRateLimiter(
    rateLimits.economyRead ?? { windowMs: 60_000, maxRequests: 60 }
  );
  const avatarPurchaseLimiter = new MemoryRateLimiter(
    rateLimits.avatarPurchase ?? { windowMs: 60_000, maxRequests: 15 }
  );
  const avatarEquipLimiter = new MemoryRateLimiter(
    rateLimits.avatarEquip ?? { windowMs: 60_000, maxRequests: 30 }
  );
  const progressionReadLimiter = new MemoryRateLimiter(
    rateLimits.progressionRead ?? { windowMs: 60_000, maxRequests: 60 }
  );
  const missionClaimLimiter = new MemoryRateLimiter(
    rateLimits.missionClaim ?? { windowMs: 60_000, maxRequests: 20 }
  );

  const limiters = [
    authRegisterLimiter,
    authLoginLimiter,
    authSessionLimiter,
    profileReadLimiter,
    matchRecordLimiter,
    localMigrateLimiter,
    rankingsLimiter,
    economyReadLimiter,
    avatarPurchaseLimiter,
    avatarEquipLimiter,
    progressionReadLimiter,
    missionClaimLimiter,
  ];

  const noStoreMiddleware: express.RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  };
  const csrfGuard = createCsrfOriginMiddleware(allowedOrigins, { isProduction });
  const authJsonParser = express.json({ limit: '8kb', strict: true });
  const avatarJsonParser = express.json({ limit: '4kb', strict: true });
  const matchJsonParser = express.json({ limit: '16kb', strict: true });
  const migrationJsonParser = express.json({ limit: '48kb', strict: true });

  const resolveAuthenticatedPlayer = async (
    req: express.Request
  ): Promise<PlayerPublicProfile | null> => {
    const token = extractSessionTokenFromRequest(req);
    if (!token) return null;
    return authRepo.resolveSession(token);
  };

  /* -------------------- AUTH ROUTES -------------------- */

  app.get(
    '/api/auth/me',
    createRateLimitMiddleware(authSessionLimiter, {
      errorMessage: 'Demasiadas consultas de sesión. Espera unos segundos.',
    }),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.json({
          authenticated: false,
          mode: 'guest',
          persistenceEnabled: false,
          googleAuthEnabled: false,
          googleClientId: null,
          player: null,
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        res.json({
          authenticated: Boolean(player),
          mode: player ? 'account' : 'guest',
          persistenceEnabled: true,
          googleAuthEnabled,
          googleClientId: googleAuthEnabled ? googleClientId : null,
          player,
        });
      } catch (error) {
        if (error instanceof DatabaseUnavailableError) {
          logServerError('/api/auth/me error', error);
          res.status(503).json({
            authenticated: false,
            mode: 'guest',
            persistenceEnabled: true,
            googleAuthEnabled,
            googleClientId: googleAuthEnabled ? googleClientId : null,
            player: null,
            error: 'La base de datos no está disponible temporalmente. El modo invitado sigue operativo.',
            code: error.code,
          });
          return;
        }
        handlePersistenceError('/api/auth/me error', error, res);
      }
    }
  );

  app.post(
    '/api/auth/register',
    createRateLimitMiddleware(authRegisterLimiter, {
      errorMessage: 'Demasiados intentos de registro. Espera unos minutos.',
    }),
    csrfGuard,
    authJsonParser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'El registro de cuentas requiere PostgreSQL configurado (DATABASE_URL). Puedes seguir jugando en modo invitado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      const validated = validateRegisterPayload(req.body);
      if (!validated.ok) {
        res.status(validated.status).json({
          error: validated.error,
          code: validated.code,
        });
        return;
      }

      try {
        const session = await authRepo.registerPlayer(validated.value);
        setSessionCookie(req, res, session.sessionToken, session.ttlSeconds, isProduction);
        res.status(201).json({
          authenticated: true,
          mode: 'account',
          player: session.player,
          expiresAt: session.expiresAt,
        });
      } catch (error) {
        handlePersistenceError('/api/auth/register error', error, res);
      }
    }
  );

  app.post(
    '/api/auth/login',
    createRateLimitMiddleware(authLoginLimiter, {
      errorMessage: 'Demasiados intentos de inicio de sesión. Espera unos minutos.',
    }),
    csrfGuard,
    authJsonParser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'El inicio de sesión requiere PostgreSQL configurado (DATABASE_URL). Puedes seguir jugando en modo invitado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      const validated = validateLoginPayload(req.body);
      if (!validated.ok) {
        res.status(validated.status).json({
          error: validated.error,
          code: validated.code,
        });
        return;
      }

      try {
        const session = await authRepo.loginPlayer(validated.value);
        if (!session) {
          res.status(401).json({
            error: 'Usuario o contraseña incorrectos.',
            code: 'INVALID_CREDENTIALS',
          });
          return;
        }
        setSessionCookie(req, res, session.sessionToken, session.ttlSeconds, isProduction);
        res.json({
          authenticated: true,
          mode: 'account',
          player: session.player,
          expiresAt: session.expiresAt,
        });
      } catch (error) {
        handlePersistenceError('/api/auth/login error', error, res);
      }
    }
  );

  app.post(
    '/api/auth/logout',
    createRateLimitMiddleware(authSessionLimiter, {
      errorMessage: 'Demasiadas solicitudes de cierre de sesión.',
    }),
    csrfGuard,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const token = extractSessionTokenFromRequest(req);
      clearSessionCookie(req, res, isProduction);
      if (token && db.isConfigured()) {
        try {
          await authRepo.revokeSession(token);
        } catch (error) {
          logServerError('/api/auth/logout revoke error', error);
        }
      }
      res.json({ authenticated: false, mode: 'guest' });
    }
  );

  app.post(
    '/api/auth/google',
    noStoreMiddleware,
    createRateLimitMiddleware(authLoginLimiter, {
      errorMessage: 'Demasiados intentos de acceso con Google. Espera unos minutos.',
    }),
    csrfGuard,
    authJsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'El acceso con Google requiere PostgreSQL configurado. Puedes seguir jugando en modo invitado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }
      if (!googleAuthEnabled || !verifyGoogleIdToken) {
        res.status(503).json({
          error: 'El acceso con Google no está configurado en este entorno.',
          code: 'GOOGLE_AUTH_NOT_CONFIGURED',
        });
        return;
      }

      const validated = validateGoogleAuthPayload(req.body);
      if (!validated.ok) {
        res.status(validated.status).json({
          error: validated.error,
          code: validated.code,
        });
        return;
      }

      try {
        const verified = await verifyGoogleIdToken(validated.value.credential);
        const session = await authRepo.authenticateWithGoogle(verified);
        setSessionCookie(
          req,
          res,
          session.sessionToken,
          session.ttlSeconds,
          isProduction
        );
        res.status(session.isNewAccount ? 201 : 200).json({
          authenticated: true,
          mode: 'account',
          isNewAccount: Boolean(session.isNewAccount),
          player: session.player,
          expiresAt: session.expiresAt,
        });
      } catch (error) {
        if (error instanceof GoogleTokenVerificationError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
          });
          return;
        }
        handlePersistenceError('/api/auth/google error', error, res);
      }
    }
  );

  app.post(
    '/api/auth/google/link',
    noStoreMiddleware,
    createRateLimitMiddleware(authLoginLimiter, {
      errorMessage: 'Demasiados intentos de vinculación con Google. Espera unos minutos.',
    }),
    csrfGuard,
    authJsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La vinculación de cuenta requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }
      if (!googleAuthEnabled || !verifyGoogleIdToken) {
        res.status(503).json({
          error: 'El acceso con Google no está configurado en este entorno.',
          code: 'GOOGLE_AUTH_NOT_CONFIGURED',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión en tu cuenta antes de vincular Google.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validated = validateGoogleLinkPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const verified = await verifyGoogleIdToken(validated.value.credential);
        const outcome = await authRepo.linkGoogleToPlayer({
          playerId: player.id,
          verifiedUser: verified,
          currentPassword: validated.value.currentPassword,
        });

        if (!outcome.ok) {
          res.status(outcome.status).json({
            error: outcome.error,
            code: outcome.code,
          });
          return;
        }

        res.json({
          ok: true,
          alreadyLinked: outcome.alreadyLinked,
          player: outcome.player,
        });
      } catch (error) {
        if (error instanceof GoogleTokenVerificationError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
          });
          return;
        }
        handlePersistenceError('/api/auth/google/link error', error, res);
      }
    }
  );

  /* -------------------- PROFILE, STATS & HISTORY ROUTES -------------------- */

  app.post(
    '/api/profile/username',
    createRateLimitMiddleware(authSessionLimiter, {
      errorMessage: 'Demasiados cambios de nombre seguidos. Espera unos segundos.',
    }),
    csrfGuard,
    authJsonParser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia en base de datos no está configurada.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      const validated = validateUsernameUpdatePayload(req.body);
      if (!validated.ok) {
        res.status(validated.status).json({
          error: validated.error,
          code: validated.code,
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Debes iniciar sesión para configurar o cambiar tu nombre de usuario.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const outcome = await authRepo.updateUsername({
          playerId: player.id,
          username: validated.value.username,
          usernameNormalized: validated.value.usernameNormalized,
        });
        if (!outcome.ok) {
          res.status(outcome.status).json({
            error: outcome.error,
            code: outcome.code,
          });
          return;
        }

        res.json({
          ok: true,
          changed: outcome.changed,
          player: outcome.player,
        });
      } catch (error) {
        handlePersistenceError('/api/profile/username error', error, res);
      }
    }
  );

  app.get(
    '/api/profile/stats',
    createRateLimitMiddleware(profileReadLimiter, {
      errorMessage: 'Demasiadas consultas de estadísticas.',
    }),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia en base de datos no está configurada.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para consultar tus estadísticas sincronizadas.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const data = await matchRepo.getPlayerStatsAndTopics(player.id);
        res.json({
          player,
          ...data,
        });
      } catch (error) {
        handlePersistenceError('/api/profile/stats error', error, res);
      }
    }
  );

  app.get(
    '/api/profile/history',
    createRateLimitMiddleware(profileReadLimiter, {
      errorMessage: 'Demasiadas consultas de historial.',
    }),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia en base de datos no está configurada.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para consultar tu historial de partidas.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const limit = parseBoundedInt(req.query.limit, 20, 1, 50);
        const offset = parseBoundedInt(req.query.offset, 0, 0, 2000);
        const rawMode = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
        const mode: MatchMode | undefined =
          rawMode === 'classic' ||
          rawMode === 'infinite' ||
          rawMode === 'versus' ||
          rawMode === 'survival'
            ? rawMode
            : undefined;

        const rawSource =
          typeof req.query.source === 'string' ? req.query.source.trim() : '';
        const verificationSource: VerificationSource | undefined =
          rawSource === 'server_verified' ||
          rawSource === 'unverified_client' ||
          rawSource === 'local_import'
            ? rawSource
            : undefined;

        const history = await matchRepo.getPlayerMatchHistory(player.id, {
          limit,
          offset,
          mode,
          verificationSource,
        });

        res.json({
          playerId: player.id,
          limit,
          offset,
          ...history,
        });
      } catch (error) {
        handlePersistenceError('/api/profile/history error', error, res);
      }
    }
  );

  app.post(
    '/api/matches/record',
    noStoreMiddleware,
    createRateLimitMiddleware(matchRecordLimiter, {
      errorMessage: 'Demasiados envíos de partidas seguidos. Espera un momento.',
    }),
    csrfGuard,
    matchJsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia en base de datos no está configurada.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Debes iniciar sesión para guardar partidas en la nube.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validated = validateClientMatchPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const outcome = await matchRepo.recordClientMatch(
          player.id,
          player.displayName,
          validated.value
        );

        res.status(outcome.duplicate ? 200 : 201).json(outcome);
      } catch (error) {
        handlePersistenceError('/api/matches/record error', error, res);
      }
    }
  );

  app.post(
    '/api/profile/migrate-local',
    createRateLimitMiddleware(localMigrateLimiter, {
      errorMessage: 'Demasiados intentos de migración local. Espera unos minutos.',
    }),
    csrfGuard,
    migrationJsonParser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia en base de datos no está configurada.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para migrar tu progreso local.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validated = validateLocalMigrationPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const outcome = await matchRepo.migrateLocalProgress(
          player.id,
          player.displayName,
          validated.value
        );

        res.status(outcome.duplicate ? 200 : 201).json(outcome);
      } catch (error) {
        handlePersistenceError('/api/profile/migrate-local error', error, res);
      }
    }
  );

  /* -------------------- COMPETITIVE RANKINGS (SERVER-VERIFIED ONLY) -------------------- */

  app.get(
    '/api/rankings',
    createRateLimitMiddleware(rankingsLimiter, {
      errorMessage: 'Demasiadas consultas de ranking. Espera unos segundos.',
    }),
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'Los rankings persistentes requieren PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      const rawScope =
        typeof req.query.scope === 'string' ? req.query.scope.trim() : 'global';
      const scope =
        rawScope === 'mode' || rawScope === 'topic' ? rawScope : 'global';

      let mode: MatchMode | undefined;
      if (scope === 'mode') {
        const rawMode =
          typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
        if (
          rawMode !== 'versus' &&
          rawMode !== 'survival' &&
          rawMode !== 'classic' &&
          rawMode !== 'infinite'
        ) {
          res.status(400).json({
            error: 'Parámetro mode inválido para el ranking.',
            code: 'INVALID_MODE',
          });
          return;
        }
        mode = rawMode;
      }

      let topicId: string | undefined;
      if (scope === 'topic') {
        const rawTopic =
          typeof req.query.topicId === 'string' ? req.query.topicId.trim() : '';
        const topic = getTopicById(rawTopic);
        if (!topic) {
          res.status(400).json({
            error: 'La temática solicitada no existe en el catálogo oficial.',
            code: 'UNKNOWN_TOPIC',
          });
          return;
        }
        topicId = topic.id;
      }

      const limit = parseBoundedInt(req.query.limit, 20, 1, 50);
      const offset = parseBoundedInt(req.query.offset, 0, 0, 1000);

      try {
        const result = await rankingRepo.getRankings({
          scope,
          mode,
          topicId,
          limit,
          offset,
        });
        res.json({
          ...result,
          mode: mode ?? null,
          topicId: topicId ?? null,
          verificationPolicy: 'server_verified_only',
          limit,
          offset,
        });
      } catch (error) {
        handlePersistenceError('/api/rankings error', error, res);
      }
    }
  );

  /* -------------------- INTERNAL ECONOMY & AVATAR ROUTES (ETAPA 5 · FASE 3) -------------------- */

  app.get(
    '/api/economy/state',
    noStoreMiddleware,
    createRateLimitMiddleware(economyReadLimiter, {
      errorMessage: 'Demasiadas consultas de economía. Espera unos segundos.',
    }),
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia de economía requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para consultar tu saldo y avatares sincronizados.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validatedQuery = validateEconomyStateQuery(
          req.query as Record<string, unknown>
        );
        if (!validatedQuery.ok) {
          res.status(validatedQuery.status).json({
            error: validatedQuery.error,
            code: validatedQuery.code,
          });
          return;
        }

        const state = await economyRepo.getPlayerEconomyState(player.id, {
          recentTransactionsLimit: validatedQuery.value.recentTransactionsLimit,
        });
        res.json(state);
      } catch (error) {
        handlePersistenceError('/api/economy/state error', error, res);
      }
    }
  );

  app.get(
    '/api/economy/transactions',
    noStoreMiddleware,
    createRateLimitMiddleware(economyReadLimiter, {
      errorMessage: 'Demasiadas consultas de historial económico. Espera unos segundos.',
    }),
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia de economía requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para consultar tus movimientos de Fragmentos de Torre.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validatedQuery = validateEconomyTransactionsQuery(
          req.query as Record<string, unknown>
        );
        if (!validatedQuery.ok) {
          res.status(validatedQuery.status).json({
            error: validatedQuery.error,
            code: validatedQuery.code,
          });
          return;
        }

        const ledger = await economyRepo.listPlayerTransactions(player.id, {
          limit: validatedQuery.value.limit,
          offset: validatedQuery.value.offset,
        });
        res.json({
          playerId: player.id,
          limit: validatedQuery.value.limit,
          offset: validatedQuery.value.offset,
          ...ledger,
        });
      } catch (error) {
        handlePersistenceError('/api/economy/transactions error', error, res);
      }
    }
  );

  app.post(
    '/api/avatars/purchase',
    noStoreMiddleware,
    createRateLimitMiddleware(avatarPurchaseLimiter, {
      errorMessage: 'Demasiados intentos de compra seguidos. Espera unos segundos.',
    }),
    csrfGuard,
    avatarJsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La compra de avatares en cuenta requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para desbloquear avatares en tu cuenta.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validated = validateAvatarIdPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const outcome = await economyRepo.purchaseAvatar(
          player.id,
          validated.value.avatarId
        );

        if (!outcome.ok) {
          const status =
            outcome.code === 'UNKNOWN_AVATAR' ? 400 : 409;
          res.status(status).json(outcome);
          return;
        }

        try {
          await progressionRepo.getPlayerProgressionState(player.id);
        } catch (syncErr) {
          logServerError('/api/avatars/purchase progression sync warning', syncErr);
        }

        res.status(201).json(outcome);
      } catch (error) {
        handlePersistenceError('/api/avatars/purchase error', error, res);
      }
    }
  );

  app.put(
    '/api/avatars/active',
    noStoreMiddleware,
    createRateLimitMiddleware(avatarEquipLimiter, {
      errorMessage: 'Demasiados cambios de avatar seguidos. Espera unos segundos.',
    }),
    csrfGuard,
    avatarJsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'Equipar avatares en cuenta requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para equipar avatares en tu cuenta.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const validated = validateAvatarIdPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const outcome = await economyRepo.setActiveAvatar(
          player.id,
          validated.value.avatarId
        );

        if (!outcome.ok) {
          const status =
            outcome.code === 'AVATAR_NOT_OWNED' ? 403 : 400;
          res.status(status).json(outcome);
          return;
        }

        res.json(outcome);
      } catch (error) {
        handlePersistenceError('/api/avatars/active error', error, res);
      }
    }
  );

  /* -------------------- MISSIONS & ACHIEVEMENTS PROGRESSION (LOTE 2L) -------------------- */

  app.get(
    '/api/progression/state',
    noStoreMiddleware,
    createRateLimitMiddleware(progressionReadLimiter, {
      errorMessage: 'Demasiadas consultas de misiones y logros. Espera unos segundos.',
    }),
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'La persistencia de misiones y logros requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para consultar tus misiones y logros sincronizados.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const state = await progressionRepo.getPlayerProgressionState(player.id);
        res.json(state);
      } catch (error) {
        handlePersistenceError('/api/progression/state error', error, res);
      }
    }
  );

  app.post(
    '/api/progression/missions/:missionId/claim',
    noStoreMiddleware,
    createRateLimitMiddleware(missionClaimLimiter, {
      errorMessage: 'Demasiados intentos de reclamar recompensas seguidos. Espera unos segundos.',
    }),
    csrfGuard,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error: 'Reclamar recompensas en cuenta requiere PostgreSQL configurado.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para reclamar recompensas de misiones en tu cuenta.',
            code: 'UNAUTHENTICATED',
          });
          return;
        }

        const rawMissionId =
          typeof req.params.missionId === 'string'
            ? req.params.missionId.trim()
            : '';

        if (!rawMissionId || !/^[a-z0-9_]{3,64}$/.test(rawMissionId)) {
          res.status(400).json({
            ok: false,
            duplicate: false,
            code: 'UNKNOWN_MISSION',
            error: 'El identificador de misión tiene un formato inválido.',
          });
          return;
        }

        const outcome = await progressionRepo.claimMissionReward(
          player.id,
          rawMissionId
        );

        if (!outcome.ok) {
          const status = outcome.code === 'UNKNOWN_MISSION' ? 400 : 409;
          res.status(status).json(outcome);
          return;
        }

        res.status(200).json(outcome);
      } catch (error) {
        handlePersistenceError('/api/progression/missions/claim error', error, res);
      }
    }
  );

  return { limiters };
}
