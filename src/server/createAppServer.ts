import crypto from 'node:crypto';
import express from 'express';
import http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { APP_VERSION } from '../game/version.ts';
import {
  generateInfiniteNextQuestionsWithAI,
  generateTowerQuestionsWithAI,
  getGeminiHealthDiagnostics,
  probeGeminiValidatorLive,
  validateAnswerWithAI,
} from './geminiService.ts';
import { AuthRepository } from './db/authRepository.ts';
import { AnswerLearningRepository } from './db/answerLearningRepository.ts';
import { AiQuestionBankRepository } from './db/aiQuestionBankRepository.ts';
import { QuestionAnalyticsRepository } from './db/questionAnalyticsRepository.ts';
import {
  AnswerLearningService,
  buildStableQuestionKey,
} from './answerLearningService.ts';
import {
  AiQuestionBankIndex,
  AiQuestionBankService,
} from './aiQuestionBankService.ts';
import {
  LOCAL_REPORT_LIMITS,
  validateLocalReportPayload,
} from './security/localStatsReport.ts';
import { QuestionAnalyticsService } from './questionAnalyticsService.ts';
import { ApprovedAliasIndex } from './approvedAliasIndex.ts';
import { EconomyRepository } from './db/economyRepository.ts';
import { MatchRepository } from './db/matchRepository.ts';
import { OnlineMatchSettlementService } from './onlineMatchSettlementService.ts';
import { createDatabaseFromEnv } from './db/pool.ts';
import { ProgressionRepository } from './db/progressionRepository.ts';
import { RankingRepository } from './db/rankingRepository.ts';
import { RoomSnapshotRepository } from './db/roomSnapshotRepository.ts';
import type { DbQueryExecutor } from './db/types.ts';
import {
  mountPersistenceRoutes,
  type PersistenceRateLimitOverrides,
} from './persistenceRoutes.ts';
import {
  mountDailyChallengeRoutes,
  type DailyChallengeRateLimitOverrides,
} from './dailyChallengeRoutes.ts';
import { DailyChallengeRepository } from './dailyChallengeRepository.ts';
import { DailyChallengeScheduler } from './dailyChallengeScheduler.ts';
import { TournamentRepository } from './tournamentRepository.ts';
import { TournamentWsHub } from './tournamentWsHub.ts';
import { CapitanOtakuQuestionProvider } from './capitanOtakuQuestionProvider.ts';
import { CapitanOtakuRepository } from './capitanOtakuRepository.ts';
import {
  createGoogleIdTokenVerifier,
  type GoogleIdTokenVerifier,
} from './security/googleAuth.ts';
import {
  isValidRoomCode,
  normalizeRoomCode,
  RoomManager,
} from './roomManager.ts';
import {
  DEFAULT_SESSION_TTL_DAYS,
  extractSessionTokenFromRequest,
} from './security/authSecurity.ts';
import {
  applyRateLimitHeaders,
  createRateLimitMiddleware,
  MemoryRateLimiter,
  type RateLimitConfig,
  resolveExpressClientIp,
  resolveRawClientIp,
} from './security/rateLimiter.ts';
import {
  logServerError,
  logServerWarn,
  safeSecretEquals,
} from './security/safeLogger.ts';
import { createSecurityHeadersMiddleware } from './security/securityHeaders.ts';
import {
  parseAndValidateWsMessage,
  validateAnswerRequestPayload,
  validateGenerateQuestionsPayload,
  validateInfiniteNextPayload,
} from './security/validators.ts';
import {
  buildAllowedOriginsSet,
  evaluateWsOrigin,
} from './security/wsOriginPolicy.ts';

export interface ServerSecurityOptions {
  isProduction?: boolean;
  allowedOrigins?: string[];
  allowMissingWsOrigin?: boolean;
  healthProbeToken?: string | null;
  wsMaxConnectionsPerIp?: number;
  wsMaxTotalConnections?: number;
  wsMaxPayloadBytes?: number;
  wsIdleUnattachedMs?: number;
  wsMaxViolationsBeforeClose?: number;
  rateLimits?: {
    health?: RateLimitConfig;
    healthProbe?: RateLimitConfig;
    roomPreview?: RateLimitConfig;
    generateQuestions?: RateLimitConfig;
    infiniteNext?: RateLimitConfig;
    validateAnswer?: RateLimitConfig;
    localStatsReport?: RateLimitConfig;
    wsHandshake?: RateLimitConfig;
    wsMessagesPerSocket?: RateLimitConfig;
    wsRoomCreatePerIp?: RateLimitConfig;
    wsRoomJoinPerIp?: RateLimitConfig;
    wsRoomRejoinPerIp?: RateLimitConfig;
  } & PersistenceRateLimitOverrides & {
      dailyChallenge?: DailyChallengeRateLimitOverrides;
    };
}

export interface CreateAppServerOptions {
  validateAnswer?: typeof validateAnswerWithAI;
  generateTowerQuestions?: typeof generateTowerQuestionsWithAI;
  generateInfiniteNext?: typeof generateInfiniteNextQuestionsWithAI;
  probeGemini?: typeof probeGeminiValidatorLive;
  getHealthDiagnostics?: typeof getGeminiHealthDiagnostics;
  roomManager?: RoomManager;
  roomManagerOptions?: ConstructorParameters<typeof RoomManager>[0];
  wsKeepAliveMs?: number;
  security?: ServerSecurityOptions;
  database?: DbQueryExecutor;
  closeDatabaseOnShutdown?: boolean;
  reconcileOrphanedRooms?: boolean;
  googleClientId?: string | null;
  verifyGoogleIdToken?: GoogleIdTokenVerifier;
  dailyChallengeGetNow?: () => Date;
  enableDailyChallengeScheduler?: boolean;
  answerLearningService?: AnswerLearningService;
  questionAnalyticsService?: QuestionAnalyticsService;
  approvedAliasIndex?: ApprovedAliasIndex;
  aiQuestionBankService?: AiQuestionBankService;
  aiQuestionBankIndex?: AiQuestionBankIndex;
}

export interface AnimeTowerServerInstance {
  app: express.Express;
  httpServer: http.Server;
  roomWss: WebSocketServer;
  roomManager: RoomManager;
  database: DbQueryExecutor;
  answerLearningService: AnswerLearningService;
  questionAnalyticsService: QuestionAnalyticsService;
  approvedAliasIndex: ApprovedAliasIndex;
  aiQuestionBankService: AiQuestionBankService;
  aiQuestionBankIndex: AiQuestionBankIndex;
  dailyChallengeReady: Promise<void>;
  tournamentWsHub: TournamentWsHub;
  close: () => Promise<void>;
}

function rejectHttpUpgrade(
  socket: Duplex,
  statusCode: number,
  statusText: string,
  extraHeaders: Record<string, string> = {}
): void {
  try {
    const headerLines = [
      `HTTP/1.1 ${statusCode} ${statusText}`,
      'Connection: close',
      'Content-Type: text/plain; charset=utf-8',
      ...Object.entries(extraHeaders).map(([k, v]) => `${k}: ${v}`),
      '',
      statusText,
    ];
    socket.write(headerLines.join('\r\n'));
  } catch {
    // ignore write failures on half-closed sockets
  } finally {
    socket.destroy();
  }
}

function extractProbeToken(req: express.Request): string {
  const customHeader = req.headers['x-health-probe-token'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && /^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

function sendWsError(
  ws: WebSocket,
  code: string,
  message: string
): void {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify({ type: 'room:error', code, message }));
  } catch {
    // ignore closed sockets
  }
}

/**
 * Constructs the ANIME TOWER Express HTTP + WebSocket (/ws/rooms) server
 * without binding a port or mounting Vite/static fallback middleware.
 * Used both by production/dev `server.ts` and isolated HTTP/WebSocket tests.
 */
export function createAnimeTowerServer(
  options: CreateAppServerOptions = {}
): AnimeTowerServerInstance {
  const app = express();
  const httpServer = http.createServer(app);

  const securityOpts = options.security ?? {};
  const isProduction =
    securityOpts.isProduction ?? process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(createSecurityHeadersMiddleware({ isProduction }));

  // Differentiated in-memory HTTP rate limiters (single-instance process scope)
  const rl = securityOpts.rateLimits ?? {};
  const healthLimiter = new MemoryRateLimiter(
    rl.health ?? { windowMs: 60_000, maxRequests: 120 }
  );
  const healthProbeLimiter = new MemoryRateLimiter(
    rl.healthProbe ?? { windowMs: 60_000, maxRequests: 3 }
  );
  const roomPreviewLimiter = new MemoryRateLimiter(
    rl.roomPreview ?? { windowMs: 60_000, maxRequests: 30 }
  );
  const generateQuestionsLimiter = new MemoryRateLimiter(
    rl.generateQuestions ?? { windowMs: 60_000, maxRequests: 20 }
  );
  const infiniteNextLimiter = new MemoryRateLimiter(
    rl.infiniteNext ?? { windowMs: 60_000, maxRequests: 15 }
  );
  const validateAnswerLimiter = new MemoryRateLimiter(
    rl.validateAnswer ?? { windowMs: 60_000, maxRequests: 40 }
  );
  const localStatsReportLimiter = new MemoryRateLimiter(
    rl.localStatsReport ?? { windowMs: 60_000, maxRequests: 12 }
  );
  const wsHandshakeLimiter = new MemoryRateLimiter(
    rl.wsHandshake ?? { windowMs: 60_000, maxRequests: 25 }
  );
  const wsRoomCreateLimiter = new MemoryRateLimiter(
    rl.wsRoomCreatePerIp ?? { windowMs: 60_000, maxRequests: 6 }
  );
  const wsRoomJoinLimiter = new MemoryRateLimiter(
    rl.wsRoomJoinPerIp ?? { windowMs: 60_000, maxRequests: 20 }
  );
  const wsRoomRejoinLimiter = new MemoryRateLimiter(
    rl.wsRoomRejoinPerIp ?? { windowMs: 60_000, maxRequests: 20 }
  );
  const wsRoomChatLimiter = new MemoryRateLimiter({
    windowMs: 10_000,
    maxRequests: 8,
  });

  const allSharedLimiters = [
    healthLimiter,
    healthProbeLimiter,
    roomPreviewLimiter,
    generateQuestionsLimiter,
    infiniteNextLimiter,
    validateAnswerLimiter,
    localStatsReportLimiter,
    wsHandshakeLimiter,
    wsRoomCreateLimiter,
    wsRoomJoinLimiter,
    wsRoomRejoinLimiter,
    wsRoomChatLimiter,
  ];

  const allowedOrigins = buildAllowedOriginsSet(
    process.env.ALLOWED_ORIGINS,
    process.env.APP_URL,
    securityOpts.allowedOrigins
  );

  const ownsDatabase = options.database === undefined;
  const database = options.database ?? createDatabaseFromEnv();
  const sessionTtlDaysEnv = Number(process.env.SESSION_TTL_DAYS);
  const sessionTtlDays =
    Number.isInteger(sessionTtlDaysEnv) && sessionTtlDaysEnv >= 1 && sessionTtlDaysEnv <= 90
      ? sessionTtlDaysEnv
      : DEFAULT_SESSION_TTL_DAYS;

  const authRepo = new AuthRepository(database, sessionTtlDays);
  const dailyChallengeRepo = new DailyChallengeRepository(database);
  const dailyChallengeSchedulerEnabled =
    options.enableDailyChallengeScheduler ?? database.isConfigured();
  const dailyChallengeScheduler = new DailyChallengeScheduler(
    dailyChallengeRepo,
    {
      getNow: options.dailyChallengeGetNow,
      autoStart: dailyChallengeSchedulerEnabled,
    }
  );
  const dailyChallengeReady: Promise<void> =
    dailyChallengeSchedulerEnabled && database.isConfigured()
      ? dailyChallengeScheduler.ensureHorizon().then(() => undefined)
      : Promise.resolve();
  const economyRepo = new EconomyRepository(database);
  const progressionRepo = new ProgressionRepository(database, economyRepo);
  const matchRepo = new MatchRepository(database, economyRepo, progressionRepo);
  const rankingRepo = new RankingRepository(database);
  const roomSnapshotRepo = new RoomSnapshotRepository(database);
  const answerLearningRepo = new AnswerLearningRepository(database);
  const questionAnalyticsRepo = new QuestionAnalyticsRepository(database);
  const aiQuestionBankRepo = new AiQuestionBankRepository(database);
  const answerLearningService =
    options.answerLearningService ??
    new AnswerLearningService(
      database.isConfigured() ? answerLearningRepo : null
    );
  const questionAnalyticsService =
    options.questionAnalyticsService ??
    new QuestionAnalyticsService(
      database.isConfigured() ? questionAnalyticsRepo : null
    );
  const aiQuestionBankService =
    options.aiQuestionBankService ??
    new AiQuestionBankService(
      database.isConfigured() ? aiQuestionBankRepo : null
    );
  const approvedAliasIndex =
    options.approvedAliasIndex ??
    new ApprovedAliasIndex(
      database.isConfigured() ? answerLearningRepo : null
    );
  const aiQuestionBankIndex =
    options.aiQuestionBankIndex ??
    new AiQuestionBankIndex(
      database.isConfigured() ? aiQuestionBankRepo : null
    );
  if (database.isConfigured()) {
    void approvedAliasIndex.refreshNow();
    void aiQuestionBankIndex.refreshNow();
  }

  let cachedDbHealth: { value: Awaited<ReturnType<DbQueryExecutor['ping']>>; expiresAt: number } | null = null;
  const probeDatabaseHealthBounded = async (bypassCache: boolean) => {
    if (!database.isConfigured()) {
      return database.ping();
    }
    const now = Date.now();
    if (!bypassCache && cachedDbHealth && cachedDbHealth.expiresAt > now) {
      return cachedDbHealth.value;
    }
    const started = Date.now();
    const result = await Promise.race([
      database.ping().catch(() => ({
        configured: true,
        status: 'degraded' as const,
        driver: database.driverName,
        latencyMs: Date.now() - started,
      })),
      new Promise<Awaited<ReturnType<DbQueryExecutor['ping']>>>((resolve) => {
        const timer = setTimeout(
          () =>
            resolve({
              configured: true,
              status: 'degraded',
              driver: database.driverName,
              latencyMs: Date.now() - started,
            }),
          2_000
        );
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    cachedDbHealth = { value: result, expiresAt: Date.now() + 10_000 };
    return result;
  };

  if (database.isConfigured() && options.reconcileOrphanedRooms !== false) {
    void roomSnapshotRepo.reconcileOrphanedRoomsOnStartup().catch((error) => {
      logServerWarn('Startup room snapshot reconciliation skipped', error);
    });
  }

  const baseValidateAnswer = options.validateAnswer ?? validateAnswerWithAI;
  const validateAnswer: typeof validateAnswerWithAI = (params) =>
    baseValidateAnswer({
      ...params,
      dynamicAliasesByCanonicalId:
        params.dynamicAliasesByCanonicalId ??
        approvedAliasIndex.getAliasesForTopic(params.question.topicId),
      learningObserver:
        params.learningObserver ??
        ((outcome) => {
          answerLearningService.recordGeminiOutcome(outcome);
        }),
    });
  const generateTowerQuestions =
    options.generateTowerQuestions ?? generateTowerQuestionsWithAI;
  const baseGenerateInfiniteNext =
    options.generateInfiniteNext ?? generateInfiniteNextQuestionsWithAI;
  const generateInfiniteNext: typeof generateInfiniteNextQuestionsWithAI = (
    params
  ) =>
    baseGenerateInfiniteNext({
      ...params,
      aiQuestionBankIndex: params.aiQuestionBankIndex ?? aiQuestionBankIndex,
      onPersistAiQuestionCandidate:
        params.onPersistAiQuestionCandidate ??
        ((candidate) => {
          aiQuestionBankService.enqueueCandidate(candidate);
        }),
      onAiBankQuestionServed:
        params.onAiBankQuestionServed ??
        (({ topicId, questionKey }) => {
          aiQuestionBankService.enqueueUsage({
            topicId,
            questionKey,
            verifiedMatchObserved: false,
          });
        }),
    });
  const roomGenerateInfiniteNext: typeof generateInfiniteNextQuestionsWithAI = (
    params
  ) =>
    baseGenerateInfiniteNext({
      ...params,
      aiQuestionBankIndex: params.aiQuestionBankIndex ?? aiQuestionBankIndex,
      onPersistAiQuestionCandidate:
        params.onPersistAiQuestionCandidate ??
        ((candidate) => {
          aiQuestionBankService.enqueueCandidate(candidate);
        }),
      // Online rooms account AI bank exposures exclusively on presentation via onPlayerQuestion.
      onAiBankQuestionServed: params.onAiBankQuestionServed ?? (() => {}),
    });
  const probeGemini = options.probeGemini ?? probeGeminiValidatorLive;
  const getHealthDiagnostics =
    options.getHealthDiagnostics ?? getGeminiHealthDiagnostics;

  const onlineMatchSettlementService = new OnlineMatchSettlementService(
    database,
    matchRepo,
    economyRepo
  );

  const persistenceHooks = database.isConfigured()
    ? {
        onSnapshot: (snapshot: Parameters<RoomSnapshotRepository['upsertSnapshot']>[0]) =>
          roomSnapshotRepo.upsertSnapshot(snapshot),
        onRoomClosed: (
          roomCode: string,
          status: 'expired' | 'finished',
          reason?: string
        ) => roomSnapshotRepo.markRoomStatus(roomCode, status, reason ?? null),
        onMatchFinished: (input: Parameters<MatchRepository['recordServerVerifiedMatch']>[0]) =>
          onlineMatchSettlementService.settleMatch(input).then(() => undefined),
      }
    : undefined;

  const seenVerifiedBankMatches = new Set<string>();
  const recordVerifiedAiBankExposure = (
    eventId: string,
    question: Parameters<typeof questionAnalyticsService.recordPlayerQuestion>[0]['question']
  ) => {
    if (!question.id.includes('-inf-bank-')) return;
    const questionKey = buildStableQuestionKey(
      question.topicId,
      question.prompt
    );
    const matchPrefix = eventId.split(/:r\d+/)[0] || eventId;
    const matchDedupeKey = `${matchPrefix}|${questionKey}`;
    if (!seenVerifiedBankMatches.has(matchDedupeKey)) {
      if (seenVerifiedBankMatches.size >= 5_000) {
        const oldest = seenVerifiedBankMatches.values().next().value;
        if (oldest !== undefined) {
          seenVerifiedBankMatches.delete(oldest);
        }
      }
      seenVerifiedBankMatches.add(matchDedupeKey);
      aiQuestionBankService.enqueueUsage({
        topicId: question.topicId,
        questionKey,
        verifiedMatchObserved: true,
      });
    }
  };

  const captainQuestionProvider = new CapitanOtakuQuestionProvider();
  const captainRepository = database.isConfigured()
    ? new CapitanOtakuRepository(database)
    : undefined;

  const roomManager =
    options.roomManager ??
    new RoomManager({
      validateAnswer,
      getDynamicAliasesForTopic: (topicId) =>
        approvedAliasIndex.getAliasesForTopic(topicId),
      onQuestionAnalytics: (event) => {
        questionAnalyticsService.recordQuestionOutcome(event);
      },
      onPlayerQuestion: (event) => {
        questionAnalyticsService.recordPlayerQuestion(event);
        if (event.trustLevel === 'server_verified') {
          recordVerifiedAiBankExposure(event.eventId, event.question);
        }
      },
      onAiBankQuestionExposed: ({ eventId, question }) => {
        recordVerifiedAiBankExposure(eventId, question);
      },
      generateInfiniteNext: roomGenerateInfiniteNext,
      aiQuestionBankIndex,
      captainQuestionProvider,
      captainRepository,
      persistenceHooks,
      ...options.roomManagerOptions,
    });

  // Per-route strict JSON body limits
  const generateJsonParser = express.json({ limit: '16kb', strict: true });
  const infiniteNextJsonParser = express.json({ limit: '64kb', strict: true });
  const validateAnswerJsonParser = express.json({ limit: '48kb', strict: true });
  const localStatsJsonParser = express.json({
    limit: `${LOCAL_REPORT_LIMITS.maxBodyBytes}b`,
    strict: true,
  });

  const tournamentRepo = new TournamentRepository(database);
  const tournamentWsHub = new TournamentWsHub({
    repo: tournamentRepo,
    roomManager,
    onWarn: (msg) => logServerWarn(msg, null),
  });

  app.get('/api/ping', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/health', async (req, res) => {
    const clientIp = resolveExpressClientIp(req);
    const wantsProbe =
      req.query.probe === '1' || req.query.probe === 'true';

    const decision = (wantsProbe ? healthProbeLimiter : healthLimiter).consume(
      clientIp
    );
    applyRateLimitHeaders(res, decision);
    if (!decision.allowed) {
      res.status(429).json({
        error: wantsProbe
          ? 'Demasiadas sondas de diagnóstico. Espera un momento antes de reintentar.'
          : 'Demasiadas solicitudes al endpoint de salud.',
        code: 'RATE_LIMITED',
        retryAfterSeconds: decision.retryAfterSeconds,
      });
      return;
    }

    const cleanKey = (process.env.GEMINI_API_KEY ?? '')
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .trim();
    const geminiConfigured = Boolean(
      cleanKey !== '' && cleanKey !== 'MY_GEMINI_API_KEY'
    );

    if (wantsProbe) {
      const configuredProbeToken =
        securityOpts.healthProbeToken !== undefined
          ? securityOpts.healthProbeToken
          : process.env.HEALTH_PROBE_TOKEN?.trim() || null;

      if (configuredProbeToken) {
        const providedToken = extractProbeToken(req);
        if (!safeSecretEquals(configuredProbeToken, providedToken)) {
          res.status(401).json({
            error: 'Se requiere un token válido para ejecutar la sonda en vivo.',
            code: 'UNAUTHORIZED_PROBE',
          });
          return;
        }
      }

      const probe = await probeGemini();
      const persistence = await probeDatabaseHealthBounded(true);
      res.json({
        status: 'ok',
        version: APP_VERSION,
        geminiConfigured,
        probe,
        ai: getHealthDiagnostics(),
        persistence,
        dailyChallenge: dailyChallengeScheduler.getStatus(),
      });
      return;
    }

    const persistence = await probeDatabaseHealthBounded(false);
    res.json({
      status: 'ok',
      version: APP_VERSION,
      geminiConfigured,
      ai: getHealthDiagnostics(),
      persistence,
      dailyChallenge: dailyChallengeScheduler.getStatus(),
    });
  });

  app.get(
    '/api/rooms/:code',
    createRateLimitMiddleware(roomPreviewLimiter, {
      errorMessage:
        'Demasiadas consultas de códigos de sala. Espera unos segundos.',
    }),
    async (req, res) => {
      const code = normalizeRoomCode(req.params.code);
      if (!isValidRoomCode(code)) {
        res.status(400).json({ exists: false, code });
        return;
      }
      const livePreview = roomManager.getRoomPreview(code);
      if (livePreview.exists || !database.isConfigured()) {
        res.json(livePreview);
        return;
      }

      try {
        const snapshot = await roomSnapshotRepo.getSnapshotByCode(code);
        if (!snapshot) {
          res.json(livePreview);
          return;
        }
        const interrupted = snapshot.status === 'interrupted_by_restart';
        const notice =
          snapshot.interruptedReason ??
          (interrupted
            ? 'La sala fue interrumpida por un reinicio del servidor. Crea una sala nueva para continuar.'
            : snapshot.status === 'finished'
              ? 'Esta sala ya finalizó su partida y no está activa.'
              : 'Esta sala expiró por inactividad.');

        res.json({
          exists: false,
          code: snapshot.roomCode,
          mode: snapshot.mode,
          hostName: snapshot.hostLabel,
          canJoin: false,
          interrupted,
          status: snapshot.status,
          notice,
        });
      } catch (error) {
        logServerWarn('/api/rooms/:code snapshot lookup failed', error);
        res.json(livePreview);
      }
    }
  );

  app.post(
    '/api/questions/generate',
    createRateLimitMiddleware(generateQuestionsLimiter, {
      errorMessage:
        'Demasiadas solicitudes de generación de torre. Espera unos segundos.',
    }),
    generateJsonParser,
    async (req, res) => {
      try {
        const validated = validateGenerateQuestionsPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const result = await generateTowerQuestions(validated.value);
        res.json(result);
      } catch (error) {
        logServerError('/api/questions/generate error', error);
        res
          .status(500)
          .json({ error: 'No se pudieron generar las preguntas de la torre.' });
      }
    }
  );

  app.post(
    '/api/questions/infinite-next',
    createRateLimitMiddleware(infiniteNextLimiter, {
      errorMessage:
        'Demasiadas solicitudes de pisos infinitos. Espera unos segundos.',
    }),
    infiniteNextJsonParser,
    async (req, res) => {
      try {
        const validated = validateInfiniteNextPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const result = await generateInfiniteNext(validated.value);
        res.json(result);
      } catch (error) {
        logServerError('/api/questions/infinite-next error', error);
        res.status(500).json({
          error: 'No se pudieron generar los siguientes pisos del modo infinito.',
        });
      }
    }
  );

  app.post(
    '/api/answers/validate',
    createRateLimitMiddleware(validateAnswerLimiter, {
      errorMessage:
        'Demasiados intentos de validación en poco tiempo. Espera unos segundos.',
    }),
    validateAnswerJsonParser,
    async (req, res) => {
      try {
        const validated = validateAnswerRequestPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        const verdict = await validateAnswer({
          ...validated.value,
          learningContext: {
            accountPlayerId: null,
            verifiedMatchKey: null,
          },
        });
        res.json(verdict);
      } catch (error) {
        logServerError('/api/answers/validate error', error);
        res.status(500).json({
          isValid: false,
          canonicalAnswer: '',
          canonicalId: '',
          confidence: 0,
          reason:
            'Error de conexión con el servidor de validación. Inténtalo de nuevo sin penalización.',
          alreadyUsed: false,
          source: 'local',
          connectionError: true,
        });
      }
    }
  );

  // Local-mode (Classic / Infinite / Survival local / Versus local) aggregated reports.
  // Everything is classified `low_confidence` by the SERVER; the browser can only report.
  app.post(
    '/api/stats/local-report',
    createRateLimitMiddleware(localStatsReportLimiter, {
      errorMessage:
        'Demasiados reportes de estadísticas en poco tiempo. Espera unos segundos.',
    }),
    localStatsJsonParser,
    (req, res) => {
      try {
        const validated = validateLocalReportPayload(req.body);
        if (!validated.ok) {
          res.status(validated.status).json({
            error: validated.error,
            code: validated.code,
          });
          return;
        }

        let queued = 0;
        for (const entry of validated.value.entries) {
          const accepted = questionAnalyticsService.recordPlayerQuestion({
            eventId: entry.eventId,
            question: entry.question,
            floor: entry.floor,
            questionOrigin: 'local',
            trustLevel: 'low_confidence',
            resolution: entry.resolution,
            attempts: entry.attempts,
            solveTimeMs: entry.solveTimeMs,
            canonicalId: entry.canonicalId,
          });
          if (accepted) queued += 1;
        }

        // Acknowledge immediately: persistence is asynchronous and never blocks the client.
        res.status(202).json({
          accepted: queued,
          rejected:
            validated.value.rejectedEntries +
            (validated.value.entries.length - queued),
        });
      } catch (error) {
        logServerError('/api/stats/local-report error', error);
        res.status(202).json({ accepted: 0, rejected: 0 });
      }
    }
  );

  const googleClientId =
    options.googleClientId !== undefined
      ? (options.googleClientId?.trim() || null)
      : (process.env.GOOGLE_CLIENT_ID?.trim() || null);
  const verifyGoogleIdToken =
    options.verifyGoogleIdToken ??
    createGoogleIdTokenVerifier({ clientId: googleClientId }) ??
    undefined;

  // Persistence, accounts, match history, localStorage migration & verified rankings routes
  const persistenceHandles = mountPersistenceRoutes({
    app,
    db: database,
    authRepo,
    matchRepo,
    rankingRepo,
    economyRepo,
    progressionRepo,
    allowedOrigins,
    isProduction,
    rateLimits: rl,
    googleClientId,
    verifyGoogleIdToken,
  });
  allSharedLimiters.push(...persistenceHandles.limiters);

  // Authoritative Expert Daily Challenge routes
  const dailyChallengeHandles = mountDailyChallengeRoutes({
    app,
    db: database,
    authRepo,
    dailyChallengeRepo,
    allowedOrigins,
    isProduction,
    rateLimits: rl.dailyChallenge,
    getNow: options.dailyChallengeGetNow,
    onMissingChallenge: (challengeDate) => {
      logServerWarn(
        `DailyChallenge missing for ${challengeDate}; GET/POST route stayed strictly read-only awaiting independent scheduler.`,
        null
      );
    },
  });
  allSharedLimiters.push(...dailyChallengeHandles.limiters);

  // Return JSON 404 for unknown API routes instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint no encontrado.' });
  });

  // Safe JSON error handler for malformed JSON bodies, payload-too-large, and unexpected API errors
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!err) {
        next();
        return;
      }
      const typed = err as {
        status?: number;
        statusCode?: number;
        type?: string;
        name?: string;
      };
      if (
        typed.type === 'entity.too.large' ||
        typed.status === 413 ||
        typed.statusCode === 413
      ) {
        res.status(413).json({
          error: 'El cuerpo de la solicitud excede el tamaño máximo permitido.',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      if (
        typed.type === 'entity.parse.failed' ||
        (err instanceof SyntaxError &&
          (typed.status === 400 || typed.statusCode === 400))
      ) {
        res.status(400).json({
          error: 'JSON malformado en el cuerpo de la solicitud.',
          code: 'INVALID_JSON',
        });
        return;
      }
      logServerError(`Unhandled HTTP error on ${req.method} ${req.path}`, err);
      if (res.headersSent) {
        next(err);
        return;
      }
      res.status(500).json({
        error: 'Error interno del servidor.',
        code: 'INTERNAL_ERROR',
      });
    }
  );

  /* ============================================================================
     WEBSOCKET SERVER (/ws/rooms) WITH ORIGIN, CONNECTION, RATE & SCHEMA GUARDS
     ============================================================================ */

  const wsMaxConnectionsPerIp = Math.max(
    1,
    securityOpts.wsMaxConnectionsPerIp ?? 12
  );
  const wsMaxTotalConnections = Math.max(
    wsMaxConnectionsPerIp,
    securityOpts.wsMaxTotalConnections ?? 500
  );
  const wsMaxPayloadBytes = Math.max(
    1024,
    securityOpts.wsMaxPayloadBytes ?? 8 * 1024
  );
  const wsIdleUnattachedMs = Math.max(
    1000,
    securityOpts.wsIdleUnattachedMs ?? 60_000
  );
  const wsMaxViolationsBeforeClose = Math.max(
    2,
    securityOpts.wsMaxViolationsBeforeClose ?? 6
  );
  const wsMsgRateConfig: RateLimitConfig = rl.wsMessagesPerSocket ?? {
    windowMs: 10_000,
    maxRequests: 35,
    maxEntries: 10,
  };

  const activeSocketsByIp = new Map<string, number>();
  const socketMeta = new WeakMap<
    WebSocket,
    {
      ip: string;
      sessionToken: string | null;
      accountPlayerId: string | null;
      accountUsername: string | null;
      needsUsernameSetup: boolean;
      unlockedAvatarIds: string[];
      isAlive: boolean;
      cleanedUp: boolean;
      violations: number;
      msgLimiter: MemoryRateLimiter;
      idleTimer: ReturnType<typeof setTimeout> | null;
    }
  >();

  const roomWss = new WebSocketServer({
    noServer: true,
    maxPayload: wsMaxPayloadBytes,
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const parsed = new URL(request.url ?? '/', 'http://localhost');
      if (parsed.pathname !== '/ws/rooms') {
        return;
      }

      // 1. Origin allowlist enforcement
      const originCheck = evaluateWsOrigin(request, allowedOrigins, {
        isProduction,
        allowMissingOrigin: securityOpts.allowMissingWsOrigin,
      });
      if (!originCheck.allowed) {
        logServerWarn(
          'WS upgrade rejected by Origin policy',
          `${originCheck.reason} (origin=${originCheck.origin ?? 'none'})`
        );
        rejectHttpUpgrade(socket, 403, 'Forbidden');
        return;
      }

      // 2. Handshake rate limit per IP
      const clientIp = resolveRawClientIp(request, true);
      const handshakeDecision = wsHandshakeLimiter.consume(clientIp);
      if (!handshakeDecision.allowed) {
        rejectHttpUpgrade(socket, 429, 'Too Many Requests', {
          'Retry-After': String(handshakeDecision.retryAfterSeconds),
        });
        return;
      }

      // 3. Global & per-IP simultaneous connection limits
      if (roomWss.clients.size >= wsMaxTotalConnections) {
        rejectHttpUpgrade(socket, 503, 'Service Unavailable');
        return;
      }

      const currentForIp = activeSocketsByIp.get(clientIp) ?? 0;
      if (currentForIp >= wsMaxConnectionsPerIp) {
        rejectHttpUpgrade(socket, 429, 'Too Many Requests', {
          'Retry-After': '15',
        });
        return;
      }

      const completeUpgrade = (
        accountPlayerId: string | null,
        accountUsername: string | null,
        needsUsernameSetup: boolean,
        unlockedAvatarIds: string[]
      ) => {
        if (socket.destroyed) return;
        roomWss.handleUpgrade(request, socket, head, (ws) => {
          // Re-check inside callback to guard against concurrent upgrade races
          const latestForIp = activeSocketsByIp.get(clientIp) ?? 0;
          if (latestForIp >= wsMaxConnectionsPerIp) {
            ws.close(1008, 'Too many connections');
            return;
          }
          activeSocketsByIp.set(clientIp, latestForIp + 1);
          socketMeta.set(ws, {
            ip: clientIp,
            sessionToken,
            accountPlayerId,
            accountUsername,
            needsUsernameSetup,
            unlockedAvatarIds,
            isAlive: true,
            cleanedUp: false,
            violations: 0,
            msgLimiter: new MemoryRateLimiter(wsMsgRateConfig),
            idleTimer: null,
          });
          roomWss.emit('connection', ws, request);
        });
      };

      const sessionToken = database.isConfigured()
        ? extractSessionTokenFromRequest(request)
        : null;

      if (!sessionToken) {
        completeUpgrade(null, null, false, ['classic_climber']);
        return;
      }

      // Resolve optional authenticated account + unlocked avatars from HttpOnly cookie with bounded timeout
      // so DB latency or outage never blocks or breaks guest WebSocket connections.
      void Promise.race([
        authRepo
          .resolveSession(sessionToken)
          .then(async (player) => {
            if (!player) {
              return {
                accountPlayerId: null,
                accountUsername: null,
                needsUsernameSetup: false,
                unlockedAvatarIds: ['classic_climber'],
              };
            }
            try {
              const eco = await economyRepo.getPlayerEconomyState(player.id);
              return {
                accountPlayerId: player.id,
                accountUsername: player.username,
                needsUsernameSetup: Boolean(player.needsUsernameSetup),
                unlockedAvatarIds: eco.unlockedAvatarIds,
              };
            } catch {
              return {
                accountPlayerId: player.id,
                accountUsername: player.username,
                needsUsernameSetup: Boolean(player.needsUsernameSetup),
                unlockedAvatarIds: ['classic_climber'],
              };
            }
          })
          .catch(() => ({
            accountPlayerId: null,
            accountUsername: null,
            needsUsernameSetup: false,
            unlockedAvatarIds: ['classic_climber'],
          })),
        new Promise<{
          accountPlayerId: null;
          accountUsername: null;
          needsUsernameSetup: false;
          unlockedAvatarIds: string[];
        }>((resolve) => {
          const t = setTimeout(
            () =>
              resolve({
                accountPlayerId: null,
                accountUsername: null,
                needsUsernameSetup: false,
                unlockedAvatarIds: ['classic_climber'],
              }),
            1500
          );
          if (typeof t.unref === 'function') t.unref();
        }),
      ]).then(({ accountPlayerId, accountUsername, needsUsernameSetup, unlockedAvatarIds }) => {
        completeUpgrade(
          accountPlayerId,
          accountUsername,
          needsUsernameSetup,
          unlockedAvatarIds
        );
      });
    } catch {
      socket.destroy();
    }
  });

  roomWss.on('connection', (ws) => {
    const meta = socketMeta.get(ws);
    if (!meta) {
      ws.close(1011, 'Missing connection metadata');
      return;
    }

    const cleanupConnection = () => {
      if (meta.cleanedUp) return;
      meta.cleanedUp = true;
      if (meta.idleTimer) {
        clearTimeout(meta.idleTimer);
        meta.idleTimer = null;
      }
      meta.msgLimiter.dispose();
      const remaining = (activeSocketsByIp.get(meta.ip) ?? 1) - 1;
      if (remaining <= 0) {
        activeSocketsByIp.delete(meta.ip);
      } else {
        activeSocketsByIp.set(meta.ip, remaining);
      }
      roomManager.handleDisconnect(ws);
      tournamentWsHub.cleanupSocket(ws);
    };

    const scheduleIdleUnattachedCheck = () => {
      if (meta.idleTimer) {
        clearTimeout(meta.idleTimer);
      }
      meta.idleTimer = setTimeout(() => {
        meta.idleTimer = null;
        if (!meta.cleanedUp && !roomManager.isSocketInRoom(ws)) {
          try {
            ws.close(4008, 'Idle connection timeout');
          } catch {
            ws.terminate();
          }
        }
      }, wsIdleUnattachedMs);
      if (typeof meta.idleTimer.unref === 'function') {
        meta.idleTimer.unref();
      }
    };

    const recordViolation = (code: string, message: string) => {
      meta.violations += 1;
      sendWsError(ws, code, message);
      if (meta.violations >= wsMaxViolationsBeforeClose) {
        try {
          ws.close(1008, 'Policy violation');
        } catch {
          ws.terminate();
        }
      }
    };

    scheduleIdleUnattachedCheck();

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    const refreshSocketIdentity = async (
      targetMeta: NonNullable<ReturnType<typeof socketMeta.get>>
    ): Promise<void> => {
      if (!targetMeta.sessionToken || !database.isConfigured()) {
        return;
      }
      try {
        const player = await Promise.race([
          authRepo.resolveSession(targetMeta.sessionToken),
          new Promise<null>((resolve) => {
            const t = setTimeout(() => resolve(null), 1500);
            if (typeof t.unref === 'function') t.unref();
          }),
        ]);
        if (!player) {
          targetMeta.accountPlayerId = null;
          targetMeta.accountUsername = null;
          targetMeta.needsUsernameSetup = false;
          targetMeta.unlockedAvatarIds = ['classic_climber'];
          return;
        }
        targetMeta.accountPlayerId = player.id;
        targetMeta.accountUsername = player.username;
        targetMeta.needsUsernameSetup = Boolean(player.needsUsernameSetup);
        try {
          const eco = await economyRepo.getPlayerEconomyState(player.id);
          targetMeta.unlockedAvatarIds = eco.unlockedAvatarIds;
        } catch {
          // Keep existing unlockedAvatarIds if economy lookup fails transiently
        }
      } catch {
        // Keep fail-closed existing metadata on transient DB error
      }
    };

    ws.on('message', async (raw) => {
      meta.isAlive = true;

      // Per-socket message flood protection
      const msgDecision = meta.msgLimiter.consume('socket');
      if (!msgDecision.allowed) {
        recordViolation(
          'RATE_LIMITED',
          'Estás enviando demasiados mensajes. Espera un momento.'
        );
        return;
      }

      const text =
        typeof raw === 'string'
          ? raw
          : Buffer.isBuffer(raw)
            ? raw.toString('utf8')
            : Array.isArray(raw)
              ? Buffer.concat(raw).toString('utf8')
              : Buffer.from(raw).toString('utf8');

      const validated = parseAndValidateWsMessage(text);
      if (!validated.ok) {
        recordViolation(validated.code, validated.error);
        return;
      }

      const msg = validated.value;
      // Valid traffic refreshes the unattached idle check if not in a room yet
      if (!roomManager.isSocketInRoom(ws)) {
        scheduleIdleUnattachedCheck();
      }

      switch (msg.type) {
        case 'ping':
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'pong', serverNow: Date.now() }));
          }
          break;
        case 'room:create': {
          const createDecision = wsRoomCreateLimiter.consume(meta.ip);
          if (!createDecision.allowed) {
            sendWsError(
              ws,
              'RATE_LIMITED',
              'Has creado demasiadas salas seguidas. Espera un minuto.'
            );
            return;
          }
          await refreshSocketIdentity(meta);
          if (meta.accountPlayerId && meta.needsUsernameSetup) {
            sendWsError(
              ws,
              'USERNAME_SETUP_REQUIRED',
              'Debes configurar tu nombre de usuario permanente antes de crear una sala.'
            );
            return;
          }
          roomManager.createRoom(
            {
              mode: msg.mode,
              visibility: msg.visibility,
              playerName: msg.playerName,
              avatarId: msg.avatarId,
              topicMode: msg.topicMode,
              selectedTopicId: msg.selectedTopicId,
              selectedTowerId: msg.selectedTowerId,
              towerFloors: msg.towerFloors,
              captainWinMode: msg.captainWinMode,
              captainRounds: msg.captainRounds,
              captainTargetScore: msg.captainTargetScore,
              captainTurnSeconds: msg.captainTurnSeconds,
              poolFilter: msg.poolFilter,
              initialLives: msg.initialLives,
              accountPlayerId: meta.accountPlayerId,
              accountUsername: meta.accountUsername,
              needsUsernameSetup: meta.needsUsernameSetup,
              unlockedAvatarIds: meta.unlockedAvatarIds,
            },
            ws
          );
          break;
        }
        case 'room:join': {
          const joinDecision = wsRoomJoinLimiter.consume(meta.ip);
          if (!joinDecision.allowed) {
            sendWsError(
              ws,
              'RATE_LIMITED',
              'Demasiados intentos de unión a salas. Espera unos segundos.'
            );
            return;
          }
          await refreshSocketIdentity(meta);
          if (meta.accountPlayerId && meta.needsUsernameSetup) {
            sendWsError(
              ws,
              'USERNAME_SETUP_REQUIRED',
              'Debes configurar tu nombre de usuario permanente antes de unirte a una sala.'
            );
            return;
          }
          const joined = roomManager.joinRoom(
            {
              code: msg.code,
              playerName: msg.playerName,
              avatarId: msg.avatarId,
              accountPlayerId: meta.accountPlayerId,
              accountUsername: meta.accountUsername,
              needsUsernameSetup: meta.needsUsernameSetup,
              unlockedAvatarIds: meta.unlockedAvatarIds,
            },
            ws
          );
          if (joined && meta.accountPlayerId) {
            const tmMeta = roomManager.getTournamentRoomMeta(joined.code);
            if (tmMeta) {
              void tournamentWsHub.coordinator.registerPresence({
                tournamentId: tmMeta.tournamentId,
                matchId: tmMeta.matchId,
                playerId: meta.accountPlayerId,
              });
            }
          }
          break;
        }
        case 'room:select-avatar':
          if (meta.accountPlayerId && database.isConfigured()) {
            void Promise.race([
              economyRepo
                .getPlayerEconomyState(meta.accountPlayerId)
                .then((eco) => eco.unlockedAvatarIds)
                .catch(() => meta.unlockedAvatarIds),
              new Promise<string[]>((resolve) => {
                const t = setTimeout(() => resolve(meta.unlockedAvatarIds), 1500);
                if (typeof t.unref === 'function') t.unref();
              }),
            ]).then((freshUnlocked) => {
              meta.unlockedAvatarIds = freshUnlocked;
              roomManager.selectAvatar(
                {
                  ...msg,
                  unlockedAvatarIds: freshUnlocked,
                },
                ws
              );
            });
          } else {
            roomManager.selectAvatar(
              {
                ...msg,
                unlockedAvatarIds: meta.unlockedAvatarIds,
              },
              ws
            );
          }
          break;
        case 'room:rejoin': {
          const rejoinDecision = wsRoomRejoinLimiter.consume(meta.ip);
          if (!rejoinDecision.allowed) {
            sendWsError(
              ws,
              'RATE_LIMITED',
              'Demasiados intentos de reconexión. Espera unos segundos.'
            );
            return;
          }
          const normalizedCode = normalizeRoomCode(msg.code);
          const roomExistsLive = roomManager.getRoomPreview(normalizedCode).exists;
          if (!roomExistsLive && database.isConfigured() && isValidRoomCode(normalizedCode)) {
            void roomSnapshotRepo
              .getSnapshotByCode(normalizedCode)
              .then((snapshot) => {
                if (snapshot && snapshot.status === 'interrupted_by_restart') {
                  sendWsError(
                    ws,
                    'ROOM_INTERRUPTED',
                    snapshot.interruptedReason ??
                      'El servidor se reinició y la sala anterior caducó. Crea una nueva sala para volver a jugar.'
                  );
                } else if (snapshot && (snapshot.status === 'expired' || snapshot.status === 'finished')) {
                  sendWsError(
                    ws,
                    'ROOM_EXPIRED',
                    snapshot.interruptedReason ?? 'Esta sala ya finalizó o expiró.'
                  );
                } else {
                  sendWsError(ws, 'NOT_FOUND', 'La sala ya no existe.');
                }
              })
              .catch(() => {
                sendWsError(ws, 'NOT_FOUND', 'La sala ya no existe.');
              });
            return;
          }
          const ok = roomManager.rejoinRoom(
            {
              code: msg.code,
              playerId: msg.playerId,
              playerToken: msg.playerToken,
              accountPlayerId: meta.accountPlayerId,
            },
            ws
          );
          if (!ok) {
            meta.violations += 1;
            if (meta.violations >= wsMaxViolationsBeforeClose) {
              try {
                ws.close(1008, 'Policy violation');
              } catch {
                ws.terminate();
              }
            }
          }
          break;
        }
        case 'room:update-settings':
          roomManager.updateSettings(msg, ws);
          break;
        case 'room:kick':
          roomManager.kickPlayer(msg, ws);
          break;
        case 'room:start':
          roomManager.startMatch(msg, ws);
          break;
        case 'room:submit-answer':
          void roomManager.submitAnswer(msg, ws);
          break;
        case 'room:forfeit':
          roomManager.forfeitTurn(msg, ws);
          break;
        case 'room:rematch':
          roomManager.handleRematchRequest(msg, ws);
          break;
        case 'room:return-lobby':
          roomManager.returnToLobby(msg, ws);
          break;
        case 'room:leave':
          roomManager.leaveRoom(msg, ws);
          scheduleIdleUnattachedCheck();
          break;
        case 'room:chat': {
          const chatDecision = wsRoomChatLimiter.consume(meta.ip);
          if (!chatDecision.allowed) {
            sendWsError(
              ws,
              'RATE_LIMITED',
              'Envías mensajes demasiado rápido. Espera un segundo.'
            );
            break;
          }
          roomManager.sendChatMessage(msg, ws);
          break;
        }
        case 'versus:submit-answer':
          void roomManager.submitVersusAnswer(msg, ws);
          break;
        case 'versus:spectate-leave':
          roomManager.spectateLeaveVersus(msg, ws);
          scheduleIdleUnattachedCheck();
          break;
        case 'versus:rematch-vote':
          roomManager.voteVersusRematch(msg, ws);
          break;
        case 'rush:submit-answer':
          void roomManager.submitTowerRushAnswer(msg, ws);
          break;
        case 'rush:rematch-vote':
          roomManager.voteTowerRushRematch(msg, ws);
          break;
        case 'captain:action':
          void roomManager.submitCaptainAction(msg, ws);
          break;
        case 'captain:sync':
          roomManager.syncCaptainState(msg, ws);
          break;
        case 'captain:continue':
          void roomManager.submitCaptainContinue(msg, ws);
          break;
        case 'tournament:create':
        case 'tournament:join':
        case 'tournament:leave':
        case 'tournament:start':
        case 'tournament:spectate':
        case 'tournament:sync': {
          const identity =
            meta.accountPlayerId && meta.accountUsername
              ? {
                  playerId: meta.accountPlayerId,
                  displayName: meta.accountUsername,
                  avatarId: meta.unlockedAvatarIds?.[0] ?? 'classic_climber',
                }
              : null;
          void tournamentWsHub.handleMessage(msg, ws, identity);
          break;
        }
        case 'directory:subscribe':
          roomManager.subscribeDirectory(msg.mode, ws);
          break;
        case 'directory:unsubscribe':
          roomManager.unsubscribeDirectory(ws, msg.mode);
          break;
        case 'quickmatch:join': {
          const joinDecision = wsRoomJoinLimiter.consume(meta.ip);
          if (!joinDecision.allowed) {
            sendWsError(
              ws,
              'RATE_LIMITED',
              'Demasiados intentos de partida rápida. Espera unos segundos.'
            );
            return;
          }
          await refreshSocketIdentity(meta);
          if (meta.accountPlayerId && meta.needsUsernameSetup) {
            sendWsError(
              ws,
              'USERNAME_SETUP_REQUIRED',
              'Debes configurar tu nombre de usuario permanente antes de buscar partida.'
            );
            return;
          }
          roomManager.requestQuickMatch(
            {
              mode: msg.mode,
              playerName: msg.playerName,
              avatarId: msg.avatarId,
              accountPlayerId: meta.accountPlayerId,
              accountUsername: meta.accountUsername,
              needsUsernameSetup: meta.needsUsernameSetup,
              unlockedAvatarIds: meta.unlockedAvatarIds,
            },
            ws
          );
          break;
        }
        case 'quickmatch:cancel':
          roomManager.cancelQuickMatch(ws);
          break;
      }
    });

    ws.on('close', cleanupConnection);
    ws.on('error', cleanupConnection);
  });

  // Keep WebSocket connections alive across Render / cloud reverse proxies
  // and terminate unresponsive zombie sockets.
  const keepAliveMs = options.wsKeepAliveMs ?? 25_000;
  const wsKeepAliveTimer = setInterval(() => {
    for (const client of roomWss.clients) {
      const meta = socketMeta.get(client);
      if (meta && !meta.isAlive) {
        try {
          client.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      if (meta) {
        meta.isAlive = false;
      }
      if (client.readyState === 1) {
        try {
          client.ping();
        } catch {
          // ignore broken sockets
        }
      }
    }
  }, keepAliveMs);
  wsKeepAliveTimer.unref();

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      clearInterval(wsKeepAliveTimer);
      dailyChallengeScheduler.stop();
      tournamentWsHub.dispose();
      for (const limiter of allSharedLimiters) {
        limiter.dispose();
      }
      roomManager.dispose();
      for (const client of roomWss.clients) {
        const meta = socketMeta.get(client);
        if (meta?.idleTimer) {
          clearTimeout(meta.idleTimer);
          meta.idleTimer = null;
        }
        meta?.msgLimiter.dispose();
        try {
          client.terminate();
        } catch {
          // ignore
        }
      }
      activeSocketsByIp.clear();
      const shouldCloseDb = options.closeDatabaseOnShutdown ?? ownsDatabase;
      const finalize = () => {
        approvedAliasIndex.stop();
        aiQuestionBankIndex.stop();
        void Promise.allSettled([
          answerLearningService.flushAndStop(3_000),
          questionAnalyticsService.flushAndStop(3_000),
          aiQuestionBankService.flushAndStop(3_000),
        ]).finally(() => {
          if (shouldCloseDb) {
            void database.close().finally(() => resolve());
          } else {
            resolve();
          }
        });
      };

      roomWss.close(() => {
        if (httpServer.listening) {
          httpServer.close(() => finalize());
        } else {
          finalize();
        }
      });
    });

  return {
    app,
    httpServer,
    roomWss,
    roomManager,
    database,
    answerLearningService,
    questionAnalyticsService,
    approvedAliasIndex,
    aiQuestionBankService,
    aiQuestionBankIndex,
    dailyChallengeReady,
    tournamentWsHub,
    close,
  };
}
