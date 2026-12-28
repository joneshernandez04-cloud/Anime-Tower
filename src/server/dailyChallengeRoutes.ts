import express from 'express';
import {
  getCurrentUtcDateString,
  isDailyChallengeMode,
  isValidUtcDateString,
  type DailyChallengeMode,
} from './dailyChallengeQuestionProvider.ts';
import {
  DailyChallengeRepository,
  toPublicAttemptDTO,
  toPublicChallengeMeta,
  toPublicFloorQuestion,
  type PersistedDailyChallengeAttempt,
  type PersistedDailyChallengeRecord,
} from './dailyChallengeRepository.ts';
import type { AuthRepository } from './db/authRepository.ts';
import {
  DatabaseUnavailableError,
  type DbQueryExecutor,
  type PlayerPublicProfile,
} from './db/types.ts';
import {
  createCsrfOriginMiddleware,
  extractSessionTokenFromRequest,
} from './security/authSecurity.ts';
import {
  createRateLimitMiddleware,
  MemoryRateLimiter,
  type RateLimitConfig,
} from './security/rateLimiter.ts';
import { logServerError } from './security/safeLogger.ts';

export interface DailyChallengeRateLimitOverrides {
  today?: RateLimitConfig;
  start?: RateLimitConfig;
  answer?: RateLimitConfig;
  abandon?: RateLimitConfig;
  ranking?: RateLimitConfig;
}

export interface MountDailyChallengeRoutesOptions {
  app: express.Express;
  db: DbQueryExecutor;
  authRepo: AuthRepository;
  dailyChallengeRepo?: DailyChallengeRepository;
  allowedOrigins: Set<string>;
  isProduction: boolean;
  rateLimits?: DailyChallengeRateLimitOverrides;
  getNow?: () => Date;
  /** Optional asynchronous recovery hook invoked when today's pre-generated challenge is missing */
  onMissingChallenge?: (challengeDate: string) => void;
}

export interface MountedDailyChallengeHandles {
  limiters: MemoryRateLimiter[];
  repo: DailyChallengeRepository;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleDailyError(
  context: string,
  error: unknown,
  res: express.Response
): void {
  if (error instanceof DatabaseUnavailableError) {
    logServerError(context, error);
    res.status(503).json({
      error:
        'La base de datos no está disponible temporalmente. El Reto Diario no puede guardarse ahora mismo.',
      code: error.code,
    });
    return;
  }
  logServerError(context, error);
  res.status(500).json({
    error: 'Error interno al procesar el Reto Diario.',
    code: 'INTERNAL_ERROR',
  });
}

/**
 * Strictly read-only lookup for today's pre-generated challenge.
 * NEVER creates or generates a challenge as a side effect of a player request.
 */
function parseDailyMode(raw: unknown): { ok: true; mode: DailyChallengeMode } | { ok: false } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return { ok: true, mode: 'expert' };
  }
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
  if (isDailyChallengeMode(normalized)) {
    return { ok: true, mode: normalized };
  }
  return { ok: false };
}

async function readTodayChallenge(
  repo: DailyChallengeRepository,
  now: Date,
  mode: DailyChallengeMode,
  onMissingChallenge?: (challengeDate: string) => void
): Promise<PersistedDailyChallengeRecord | null> {
  const challengeDate = getCurrentUtcDateString(now);
  const challenge = await repo.getChallengeByDate(challengeDate, mode);
  if (!challenge) {
    onMissingChallenge?.(challengeDate);
    return null;
  }
  return challenge;
}

function serializeAttemptResponse(
  attempt: PersistedDailyChallengeAttempt,
  challenge: PersistedDailyChallengeRecord,
  nowMs: number
) {
  const attemptDto = toPublicAttemptDTO(attempt, nowMs);
  const challengeMode: DailyChallengeMode = challenge.mode === 'classic' ? 'classic' : 'expert';
  const activeQuestion =
    attempt.status === 'in_progress'
      ? toPublicFloorQuestion(
          challenge.questions[attempt.currentFloor - 1],
          attempt.floorStartedAt,
          attempt.floorEndsAt,
          nowMs,
          challengeMode
        )
      : null;

  return {
    attempt: attemptDto,
    question: activeQuestion,
  };
}

export function mountDailyChallengeRoutes(
  options: MountDailyChallengeRoutesOptions
): MountedDailyChallengeHandles {
  const {
    app,
    db,
    authRepo,
    dailyChallengeRepo = new DailyChallengeRepository(db),
    allowedOrigins,
    isProduction,
    rateLimits = {},
    getNow = () => new Date(),
    onMissingChallenge,
  } = options;

  const todayLimiter = new MemoryRateLimiter(
    rateLimits.today ?? { windowMs: 60_000, maxRequests: 60 }
  );
  const startLimiter = new MemoryRateLimiter(
    rateLimits.start ?? { windowMs: 60_000, maxRequests: 20 }
  );
  const answerLimiter = new MemoryRateLimiter(
    rateLimits.answer ?? { windowMs: 60_000, maxRequests: 60 }
  );
  const abandonLimiter = new MemoryRateLimiter(
    rateLimits.abandon ?? { windowMs: 60_000, maxRequests: 20 }
  );
  const rankingLimiter = new MemoryRateLimiter(
    rateLimits.ranking ?? { windowMs: 60_000, maxRequests: 60 }
  );

  const csrfGuard = createCsrfOriginMiddleware(allowedOrigins, { isProduction });
  const jsonParser = express.json({ limit: '8kb', strict: true });

  const noStore: express.RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  };

  const resolveAuthenticatedPlayer = async (
    req: express.Request
  ): Promise<PlayerPublicProfile | null> => {
    const token = extractSessionTokenFromRequest(req);
    if (!token) return null;
    return authRepo.resolveSession(token);
  };

  /* -------------------- GET /api/daily-challenge/today -------------------- */

  app.get(
    '/api/daily-challenge/today',
    noStore,
    createRateLimitMiddleware(todayLimiter, {
      errorMessage: 'Demasiadas consultas al Reto Diario. Espera unos segundos.',
    }),
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'La base de datos no está configurada. El Reto Diario requiere persistencia en servidor.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const parsedMode = parseDailyMode(req.query.mode);
        if (!parsedMode.ok) {
          res.status(400).json({
            error: 'Modalidad de Reto Diario inválida. Usa "expert" o "classic".',
            code: 'INVALID_MODE',
          });
          return;
        }
        const now = getNow();
        const nowMs = now.getTime();
        const challenge = await readTodayChallenge(
          dailyChallengeRepo,
          now,
          parsedMode.mode,
          onMissingChallenge
        );
        if (!challenge) {
          res.status(503).json({
            error:
              'El Reto Diario de hoy aún se está preparando. Intenta de nuevo en unos momentos.',
            code: 'DAILY_CHALLENGE_NOT_PREPARED',
          });
          return;
        }
        const player = await resolveAuthenticatedPlayer(req);
        const meta = toPublicChallengeMeta(challenge);

        if (!player) {
          res.json({
            challenge: meta,
            serverNow: now.toISOString(),
            authenticated: false,
            attempt: null,
            question: null,
          });
          return;
        }

        const attempt = await dailyChallengeRepo.getPlayerAttemptForDate(
          player.id,
          challenge.challengeDate,
          nowMs,
          parsedMode.mode
        );

        res.json({
          challenge: meta,
          serverNow: now.toISOString(),
          authenticated: true,
          ...(attempt
            ? serializeAttemptResponse(attempt, challenge, nowMs)
            : { attempt: null, question: null }),
        });
      } catch (error) {
        handleDailyError('/api/daily-challenge/today error', error, res);
      }
    }
  );

  /* -------------------- POST /api/daily-challenge/start -------------------- */

  app.post(
    '/api/daily-challenge/start',
    noStore,
    csrfGuard,
    createRateLimitMiddleware(startLimiter, {
      errorMessage: 'Demasiadas solicitudes para iniciar el Reto Diario.',
    }),
    jsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'La base de datos no está configurada. El Reto Diario requiere persistencia en servidor.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para participar en el Reto Diario.',
            code: 'AUTH_REQUIRED',
          });
          return;
        }

        const bodyObj =
          req.body && typeof req.body === 'object' && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : undefined;
        const parsedMode = parseDailyMode(bodyObj?.mode ?? req.query.mode);
        if (!parsedMode.ok) {
          res.status(400).json({
            error: 'Modalidad de Reto Diario inválida. Usa "expert" o "classic".',
            code: 'INVALID_MODE',
          });
          return;
        }

        const now = getNow();
        const nowMs = now.getTime();
        const challenge = await readTodayChallenge(
          dailyChallengeRepo,
          now,
          parsedMode.mode,
          onMissingChallenge
        );
        if (!challenge) {
          res.status(503).json({
            error:
              'El Reto Diario de hoy aún se está preparando. Intenta de nuevo en unos momentos.',
            code: 'DAILY_CHALLENGE_NOT_PREPARED',
          });
          return;
        }

        const started = await dailyChallengeRepo.startOrResumeAttempt({
          playerId: player.id,
          challenge,
          nowMs,
        });

        if (started.outcome === 'already_finished') {
          res.status(409).json({
            error: 'Ya completaste o agotaste tu intento del Reto Diario de hoy.',
            code: 'DAILY_ATTEMPT_ALREADY_FINISHED',
            challenge: toPublicChallengeMeta(challenge),
            attempt: toPublicAttemptDTO(started.attempt, nowMs),
            question: null,
          });
          return;
        }

        res.status(started.outcome === 'created' ? 201 : 200).json({
          resumed: started.outcome === 'resumed',
          challenge: toPublicChallengeMeta(challenge),
          attempt: toPublicAttemptDTO(started.attempt, nowMs),
          question: toPublicFloorQuestion(
            started.question,
            started.attempt.floorStartedAt,
            started.attempt.floorEndsAt,
            nowMs,
            parsedMode.mode
          ),
        });
      } catch (error) {
        handleDailyError('/api/daily-challenge/start error', error, res);
      }
    }
  );

  /* -------------------- POST /api/daily-challenge/answer -------------------- */

  app.post(
    '/api/daily-challenge/answer',
    noStore,
    csrfGuard,
    createRateLimitMiddleware(answerLimiter, {
      errorMessage: 'Demasiados intentos de respuesta. Espera un momento.',
    }),
    jsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'La base de datos no está configurada. El Reto Diario requiere persistencia en servidor.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para enviar respuestas en el Reto Diario.',
            code: 'AUTH_REQUIRED',
          });
          return;
        }

        const body = req.body as Record<string, unknown> | undefined;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          res.status(400).json({
            verdict: 'invalid_attempt',
            error: 'Payload inválido.',
            code: 'INVALID_PAYLOAD',
          });
          return;
        }

        const attemptId =
          typeof body.attemptId === 'string' ? body.attemptId.trim() : '';
        const floor =
          typeof body.floor === 'number' && Number.isInteger(body.floor)
            ? body.floor
            : NaN;
        const answer =
          typeof body.answer === 'string' ? body.answer.trim() : '';

        if (!UUID_RE.test(attemptId)) {
          res.status(400).json({
            verdict: 'invalid_attempt',
            error: 'Identificador de intento inválido.',
            code: 'INVALID_ATTEMPT_ID',
          });
          return;
        }

        if (!Number.isInteger(floor) || floor < 1 || floor > 7) {
          res.status(400).json({
            verdict: 'invalid_floor',
            error: 'Número de piso inválido.',
            code: 'INVALID_FLOOR',
          });
          return;
        }

        if (answer.length === 0 || answer.length > 160) {
          res.status(400).json({
            verdict: 'incorrect',
            error: 'Escribe una respuesta válida (máximo 160 caracteres).',
            code: 'INVALID_ANSWER',
          });
          return;
        }

        const now = getNow();
        const nowMs = now.getTime();
        const outcome = await dailyChallengeRepo.submitAttemptAnswer({
          playerId: player.id,
          attemptId,
          floor,
          answer,
          nowMs,
        });

        if (outcome.verdict === 'invalid_attempt') {
          res.status(404).json({
            verdict: outcome.verdict,
            message: outcome.message,
            finished: false,
            serverNow: now.toISOString(),
          });
          return;
        }

        if (outcome.verdict === 'invalid_floor') {
          res.status(409).json({
            verdict: outcome.verdict,
            message: outcome.message,
            finished: false,
            serverNow: now.toISOString(),
            attempt: outcome.attempt
              ? toPublicAttemptDTO(outcome.attempt, nowMs)
              : null,
          });
          return;
        }

        if (outcome.verdict === 'attempt_finished') {
          res.status(409).json({
            verdict: outcome.verdict,
            message: outcome.message,
            finished: true,
            serverNow: now.toISOString(),
            attempt: outcome.attempt
              ? toPublicAttemptDTO(outcome.attempt, nowMs)
              : null,
            question: null,
          });
          return;
        }

        res.json({
          verdict: outcome.verdict,
          message: outcome.message,
          finished: outcome.finished,
          ...(outcome.acceptedAnswerName
            ? { acceptedAnswerName: outcome.acceptedAnswerName }
            : {}),
          serverNow: now.toISOString(),
          attempt: outcome.attempt
            ? toPublicAttemptDTO(outcome.attempt, nowMs)
            : null,
          question:
            outcome.nextQuestion && outcome.attempt && !outcome.finished
              ? toPublicFloorQuestion(
                  outcome.nextQuestion,
                  outcome.attempt.floorStartedAt,
                  outcome.attempt.floorEndsAt,
                  nowMs,
                  outcome.attempt.mode
                )
              : null,
        });
      } catch (error) {
        handleDailyError('/api/daily-challenge/answer error', error, res);
      }
    }
  );

  /* -------------------- POST /api/daily-challenge/abandon -------------------- */

  app.post(
    '/api/daily-challenge/abandon',
    noStore,
    csrfGuard,
    createRateLimitMiddleware(abandonLimiter, {
      errorMessage: 'Demasiadas solicitudes de abandono. Espera un momento.',
    }),
    jsonParser,
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'La base de datos no está configurada. El Reto Diario requiere persistencia en servidor.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const player = await resolveAuthenticatedPlayer(req);
        if (!player) {
          res.status(401).json({
            error: 'Inicia sesión para gestionar tu intento del Reto Diario.',
            code: 'AUTH_REQUIRED',
          });
          return;
        }

        const body = req.body as Record<string, unknown> | undefined;
        const attemptId =
          body && typeof body === 'object' && !Array.isArray(body) && typeof body.attemptId === 'string'
            ? body.attemptId.trim()
            : '';

        if (!UUID_RE.test(attemptId)) {
          res.status(400).json({
            verdict: 'invalid_attempt',
            error: 'Identificador de intento inválido.',
            code: 'INVALID_ATTEMPT_ID',
          });
          return;
        }

        const now = getNow();
        const nowMs = now.getTime();
        const outcome = await dailyChallengeRepo.abandonAttempt({
          playerId: player.id,
          attemptId,
          nowMs,
        });

        if (outcome.verdict === 'invalid_attempt') {
          res.status(404).json({
            verdict: outcome.verdict,
            message: outcome.message,
            finished: false,
            serverNow: now.toISOString(),
          });
          return;
        }

        if (outcome.verdict === 'attempt_finished') {
          res.status(409).json({
            verdict: outcome.verdict,
            message: outcome.message,
            finished: true,
            serverNow: now.toISOString(),
            attempt: outcome.attempt
              ? toPublicAttemptDTO(outcome.attempt, nowMs)
              : null,
          });
          return;
        }

        res.json({
          verdict: outcome.verdict,
          message: outcome.message,
          finished: true,
          serverNow: now.toISOString(),
          attempt: outcome.attempt
            ? toPublicAttemptDTO(outcome.attempt, nowMs)
            : null,
        });
      } catch (error) {
        handleDailyError('/api/daily-challenge/abandon error', error, res);
      }
    }
  );

  /* -------------------- GET /api/daily-challenge/ranking -------------------- */

  app.get(
    '/api/daily-challenge/ranking',
    noStore,
    createRateLimitMiddleware(rankingLimiter, {
      errorMessage: 'Demasiadas consultas al ranking diario. Espera unos segundos.',
    }),
    async (req, res) => {
      if (!db.isConfigured()) {
        res.status(503).json({
          error:
            'La base de datos no está configurada. El ranking diario requiere persistencia en servidor.',
          code: 'DATABASE_UNAVAILABLE',
        });
        return;
      }

      try {
        const now = getNow();
        const todayUtc = getCurrentUtcDateString(now);
        const rawDate = req.query.date;
        const targetDate =
          typeof rawDate === 'string' && rawDate.trim().length > 0
            ? rawDate.trim()
            : todayUtc;

        if (!isValidUtcDateString(targetDate)) {
          res.status(400).json({
            error: 'Formato de fecha inválido. Usa YYYY-MM-DD en UTC.',
            code: 'INVALID_DATE',
          });
          return;
        }

        if (targetDate > todayUtc) {
          res.status(400).json({
            error: 'No se puede consultar el ranking de una fecha futura.',
            code: 'FUTURE_DATE_NOT_ALLOWED',
          });
          return;
        }

        const parsedMode = parseDailyMode(req.query.mode);
        if (!parsedMode.ok) {
          res.status(400).json({
            error: 'Modalidad de Reto Diario inválida. Usa "expert" o "classic".',
            code: 'INVALID_MODE',
          });
          return;
        }

        if (targetDate === todayUtc) {
          const existsToday = await dailyChallengeRepo.hasChallengeForDate(todayUtc, parsedMode.mode);
          if (!existsToday) {
            onMissingChallenge?.(todayUtc);
          }
        }

        const player = await resolveAuthenticatedPlayer(req);
        const ranking = await dailyChallengeRepo.getDailyRanking({
          challengeDate: targetDate,
          mode: parsedMode.mode,
          playerId: player?.id ?? null,
          limit: 50,
        });

        res.json({
          ...ranking,
          serverNow: now.toISOString(),
        });
      } catch (error) {
        handleDailyError('/api/daily-challenge/ranking error', error, res);
      }
    }
  );

  return {
    limiters: [todayLimiter, startLimiter, answerLimiter, abandonLimiter, rankingLimiter],
    repo: dailyChallengeRepo,
  };
}
