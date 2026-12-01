import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { getTopicById } from './src/game/catalog.ts';
import type { ClientRoomMessage } from './src/game/roomTypes.ts';
import type { TowerQuestion, UsedAnswerRecord } from './src/game/types.ts';
import { APP_VERSION } from './src/game/version.ts';
import {
  generateInfiniteNextQuestionsWithAI,
  generateTowerQuestionsWithAI,
  getGeminiHealthDiagnostics,
  probeGeminiValidatorLive,
  validateAnswerWithAI,
} from './src/server/geminiService.ts';
import {
  isValidRoomCode,
  normalizeRoomCode,
  RoomManager,
} from './src/server/roomManager.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';

function parseCliFlag(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag && i + 1 < args.length) {
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

function resolvePort(): number {
  const cliPort = Number(parseCliFlag('--port'));
  if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
    return cliPort;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) {
    // In dev mode inside Cloud Run containers, PORT=8080 belongs to nginx proxy;
    // always bind the dev server to 3000 unless explicitly passed via --port.
    if (!IS_PROD && envPort === 8080) {
      return 3000;
    }
    return envPort;
  }
  return 3000;
}

const PORT = resolvePort();
const HOST = parseCliFlag('--host') ?? process.env.HOST ?? '0.0.0.0';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  const roomManager = new RoomManager();

  app.get('/api/health', async (req, res) => {
    const cleanKey = (process.env.GEMINI_API_KEY ?? '')
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .trim();
    const geminiConfigured = Boolean(
      cleanKey !== '' && cleanKey !== 'MY_GEMINI_API_KEY'
    );

    const wantsProbe =
      req.query.probe === '1' || req.query.probe === 'true';

    if (wantsProbe) {
      const probe = await probeGeminiValidatorLive();
      res.json({
        status: 'ok',
        version: APP_VERSION,
        geminiConfigured,
        probe,
        ai: getGeminiHealthDiagnostics(),
      });
      return;
    }

    res.json({
      status: 'ok',
      version: APP_VERSION,
      geminiConfigured,
      ai: getGeminiHealthDiagnostics(),
    });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    if (!isValidRoomCode(code)) {
      res.status(400).json({ exists: false, code });
      return;
    }
    res.json(roomManager.getRoomPreview(code));
  });

  app.post('/api/questions/generate', async (req, res) => {
    try {
      const body = req.body as {
        topicId?: unknown;
        recentPrompts?: unknown;
        recentQuestionIds?: unknown;
        useAiGeneration?: unknown;
      };

      if (typeof body?.topicId !== 'string' || body.topicId.length > 64) {
        res.status(400).json({ error: 'Temática inválida.' });
        return;
      }

      const topic = getTopicById(body.topicId);
      if (!topic) {
        res.status(404).json({ error: 'La temática solicitada no existe.' });
        return;
      }

      const recentPrompts = Array.isArray(body.recentPrompts)
        ? body.recentPrompts
            .filter((item): item is string => typeof item === 'string')
            .map((s) => s.slice(0, 220))
            .slice(0, 20)
        : [];

      const recentQuestionIds = Array.isArray(body.recentQuestionIds)
        ? body.recentQuestionIds
            .filter((item): item is string => typeof item === 'string')
            .map((s) => s.slice(0, 120))
            .slice(0, 28)
        : [];

      const useAiGeneration =
        typeof body.useAiGeneration === 'boolean' ? body.useAiGeneration : true;

      const result = await generateTowerQuestionsWithAI({
        topicId: topic.id,
        recentPrompts,
        recentQuestionIds,
        useAiGeneration,
      });

      res.json(result);
    } catch (error) {
      console.error('[ANIME TOWER] /api/questions/generate error:', error);
      res
        .status(500)
        .json({ error: 'No se pudieron generar las preguntas de la torre.' });
    }
  });

  app.post('/api/questions/infinite-next', async (req, res) => {
    try {
      const body = req.body as {
        topicId?: unknown;
        startLevel?: unknown;
        count?: unknown;
        usedAnswers?: unknown;
        askedPrompts?: unknown;
        alreadyTargetedIds?: unknown;
        useAiGeneration?: unknown;
      };

      if (typeof body?.topicId !== 'string' || body.topicId.length > 64) {
        res.status(400).json({ error: 'Temática inválida.' });
        return;
      }

      const topic = getTopicById(body.topicId);
      if (!topic) {
        res.status(404).json({ error: 'La temática solicitada no existe.' });
        return;
      }

      const rawStartLevel = Number(body.startLevel);
      const startLevel = Number.isFinite(rawStartLevel)
        ? Math.max(1, Math.min(200, Math.floor(rawStartLevel)))
        : 4;

      const rawCount = Number(body.count);
      const count = Number.isFinite(rawCount)
        ? Math.max(1, Math.min(3, Math.floor(rawCount)))
        : 2;

      const usedAnswers: UsedAnswerRecord[] = Array.isArray(body.usedAnswers)
        ? body.usedAnswers
            .slice(0, 120)
            .filter(
              (u): u is UsedAnswerRecord =>
                Boolean(u) &&
                typeof u.canonicalName === 'string' &&
                typeof u.level === 'number'
            )
            .map((u) => ({
              level: Math.max(1, Math.min(200, Math.floor(u.level))),
              canonicalId: String(u.canonicalId ?? u.canonicalName).slice(0, 80),
              canonicalName: u.canonicalName.slice(0, 100),
              rawInput: String(u.rawInput ?? u.canonicalName).slice(0, 120),
              aliases: Array.isArray(u.aliases)
                ? u.aliases
                    .filter((a): a is string => typeof a === 'string')
                    .slice(0, 12)
                : [],
              questionPrompt:
                typeof u.questionPrompt === 'string'
                  ? u.questionPrompt.slice(0, 260)
                  : undefined,
            }))
        : [];

      const askedPrompts = Array.isArray(body.askedPrompts)
        ? body.askedPrompts
            .filter((item): item is string => typeof item === 'string')
            .map((s) => s.slice(0, 260))
            .slice(0, 120)
        : [];

      const alreadyTargetedIds = Array.isArray(body.alreadyTargetedIds)
        ? body.alreadyTargetedIds
            .filter((item): item is string => typeof item === 'string')
            .map((s) => s.slice(0, 80))
            .slice(0, 120)
        : [];

      const useAiGeneration =
        typeof body.useAiGeneration === 'boolean' ? body.useAiGeneration : true;

      const result = await generateInfiniteNextQuestionsWithAI({
        topicId: topic.id,
        startLevel,
        count,
        usedAnswers,
        askedPrompts,
        alreadyTargetedIds,
        useAiGeneration,
      });

      res.json(result);
    } catch (error) {
      console.error('[ANIME TOWER] /api/questions/infinite-next error:', error);
      res.status(500).json({
        error: 'No se pudieron generar los siguientes pisos del modo infinito.',
      });
    }
  });

  app.post('/api/answers/validate', async (req, res) => {
    try {
      const body = req.body as {
        userAnswer?: unknown;
        question?: unknown;
        usedAnswers?: unknown;
        confidenceThreshold?: unknown;
      };

      if (
        typeof body?.userAnswer !== 'string' ||
        body.userAnswer.length > 140
      ) {
        res.status(400).json({ error: 'Respuesta de texto inválida.' });
        return;
      }

      const question = body.question as Partial<TowerQuestion> | undefined;
      if (
        !question ||
        typeof question.prompt !== 'string' ||
        typeof question.topicId !== 'string' ||
        typeof question.level !== 'number' ||
        !Array.isArray(question.knownAnswers)
      ) {
        res.status(400).json({ error: 'Datos de pregunta incompletos.' });
        return;
      }

      const knownAnswers = question.knownAnswers
        .filter(
          (ka) =>
            ka &&
            typeof ka.canonicalName === 'string' &&
            typeof ka.canonicalId === 'string'
        )
        .slice(0, 60)
        .map((ka) => ({
          canonicalId: ka.canonicalId.slice(0, 80),
          canonicalName: ka.canonicalName.slice(0, 100),
          aliases: Array.isArray(ka.aliases)
            ? ka.aliases
                .filter((a): a is string => typeof a === 'string')
                .slice(0, 12)
            : [],
        }));

      const obviousAnswers = Array.isArray(question.obviousAnswers)
        ? question.obviousAnswers
            .filter((x): x is string => typeof x === 'string')
            .slice(0, 10)
        : [];

      const mostObviousAnswer =
        typeof question.mostObviousAnswer === 'string' &&
        question.mostObviousAnswer.trim().length > 0
          ? question.mostObviousAnswer.trim().slice(0, 100)
          : obviousAnswers[0] ?? knownAnswers[0]?.canonicalName ?? '';

      const mostObviousCanonicalId =
        typeof question.mostObviousCanonicalId === 'string' &&
        question.mostObviousCanonicalId.trim().length > 0
          ? question.mostObviousCanonicalId.trim().slice(0, 80)
          : knownAnswers[0]?.canonicalId ?? '';

      const sanitizedQuestion: TowerQuestion = {
        id: String(question.id ?? 'q').slice(0, 120),
        level: Math.max(1, Math.min(200, Math.floor(question.level))),
        topicId: String(question.topicId).slice(0, 64),
        topicName: String(question.topicName ?? question.topicId).slice(0, 80),
        difficulty: question.difficulty ?? 'Intermedio',
        prompt: question.prompt.slice(0, 320),
        mostObviousAnswer,
        mostObviousCanonicalId,
        trapSourceLevel:
          typeof question.trapSourceLevel === 'number'
            ? Math.max(1, Math.min(200, Math.floor(question.trapSourceLevel)))
            : undefined,
        obviousAnswers,
        knownAnswers,
        closedCanonicalPool:
          typeof question.closedCanonicalPool === 'boolean'
            ? question.closedCanonicalPool
            : undefined,
        referenceNotes: String(question.referenceNotes ?? '').slice(0, 320),
      };

      const usedAnswers: UsedAnswerRecord[] = Array.isArray(body.usedAnswers)
        ? body.usedAnswers
            .slice(0, 120)
            .filter(
              (u): u is UsedAnswerRecord =>
                Boolean(u) &&
                typeof u.canonicalName === 'string' &&
                typeof u.level === 'number'
            )
            .map((u) => ({
              level: Math.max(1, Math.min(200, Math.floor(u.level))),
              canonicalId: String(u.canonicalId ?? u.canonicalName).slice(0, 80),
              canonicalName: u.canonicalName.slice(0, 100),
              rawInput: String(u.rawInput ?? u.canonicalName).slice(0, 120),
              aliases: Array.isArray(u.aliases)
                ? u.aliases
                    .filter((a): a is string => typeof a === 'string')
                    .slice(0, 12)
                : [],
            }))
        : [];

      const confidenceThreshold =
        typeof body.confidenceThreshold === 'number'
          ? body.confidenceThreshold
          : 0.72;

      const verdict = await validateAnswerWithAI({
        userAnswer: body.userAnswer,
        question: sanitizedQuestion,
        usedAnswers,
        confidenceThreshold,
      });

      res.json(verdict);
    } catch (error) {
      console.error('[ANIME TOWER] /api/answers/validate error:', error);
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
  });

  let viteServer: { close: () => Promise<void> } | null = null;

  // Return JSON 404 for unknown API routes instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint no encontrado.' });
  });

  if (!IS_PROD) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  // Multiplayer Rooms WebSocket Server (/ws/rooms) using noServer mode so
  // Vite dev HMR upgrades on other paths pass through completely untouched.
  const roomWss = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const parsed = new URL(request.url ?? '/', 'http://localhost');
      if (parsed.pathname !== '/ws/rooms') {
        return;
      }
      roomWss.handleUpgrade(request, socket, head, (ws) => {
        roomWss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  roomWss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: ClientRoomMessage;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        msg = JSON.parse(text) as ClientRoomMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'ping':
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'pong', serverNow: Date.now() }));
          }
          break;
        case 'room:create':
          roomManager.createRoom(
            {
              mode: msg.mode,
              playerName: msg.playerName,
              topicMode: msg.topicMode,
              selectedTopicId: msg.selectedTopicId,
              poolFilter: msg.poolFilter,
              initialLives: msg.initialLives,
            },
            ws
          );
          break;
        case 'room:join':
          roomManager.joinRoom(
            { code: msg.code, playerName: msg.playerName },
            ws
          );
          break;
        case 'room:rejoin':
          roomManager.rejoinRoom(
            {
              code: msg.code,
              playerId: msg.playerId,
              playerToken: msg.playerToken,
            },
            ws
          );
          break;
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
          roomManager.startMatch(msg, ws);
          break;
        case 'room:return-lobby':
          roomManager.returnToLobby(msg, ws);
          break;
        case 'room:leave':
          roomManager.leaveRoom(msg, ws);
          break;
        default:
          break;
      }
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });

    ws.on('error', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  // Keep WebSocket connections alive across Render / cloud reverse proxies
  const wsKeepAliveTimer = setInterval(() => {
    for (const client of roomWss.clients) {
      if (client.readyState === 1) {
        try {
          client.ping();
        } catch {
          // ignore broken sockets
        }
      }
    }
  }, 25_000);
  wsKeepAliveTimer.unref();

  httpServer.listen(PORT, HOST, () => {
    console.log(`ANIME TOWER server running at http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(wsKeepAliveTimer);
    roomManager.dispose();
    roomWss.close();
    httpServer.close(() => {
      if (viteServer) {
        void viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((error) => {
  console.error('[ANIME TOWER] Failed to start server:', error);
  process.exit(1);
});
