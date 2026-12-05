import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AVATAR_CATALOG,
  DEFAULT_AVATAR_ID,
} from '../src/game/avatarCatalog.ts';
import { loadGuestEconomyState } from '../src/game/guestEconomyStorage.ts';
import {
  claimGuestMissionReward,
  getGuestProgressionView,
  GUEST_PROGRESSION_STORAGE_KEY,
  recordGuestMatchProgression,
} from '../src/game/guestProgressionStorage.ts';
import {
  ACHIEVEMENT_CATALOG,
  MISSION_CATALOG,
} from '../src/game/progressionCatalog.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { AuthRepository } from '../src/server/db/authRepository.ts';
import { EconomyRepository } from '../src/server/db/economyRepository.ts';
import { MatchRepository } from '../src/server/db/matchRepository.ts';
import { ProgressionRepository } from '../src/server/db/progressionRepository.ts';
import {
  createMigratedTestDb,
  type PgliteTestDatabase,
} from './helpers/pgliteExecutor.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Lote 2L — Refinamiento de descripciones en la tienda de avatares', () => {
  const FORBIDDEN_TECHNICAL_PATTERNS = [
    /chibi\s*jrpg/i,
    /v3\.?1/i,
    /spritesheet/i,
    /\bframes?\b/i,
    /64\s*[×x]\s*96/i,
    /384\s*[×x]\s*384/i,
    /\bpiloto\b/i,
  ];

  it('mantiene los 6 personajes V3.1 a 300 Fragmentos y el Clásico gratuito sin tecnicismos en descripciones', () => {
    const classic = AVATAR_CATALOG.find((a) => a.id === DEFAULT_AVATAR_ID);
    expect(classic?.price).toBe(0);

    const paidAvatars = AVATAR_CATALOG.filter((a) => a.id !== DEFAULT_AVATAR_ID);
    expect(paidAvatars).toHaveLength(6);

    for (const avatar of paidAvatars) {
      expect(avatar.price).toBe(300);
      expect(avatar.description.trim().length).toBeGreaterThan(20);
      for (const pattern of FORBIDDEN_TECHNICAL_PATTERNS) {
        expect(
          avatar.description,
          `${avatar.id} no debe contener tecnicismos (${pattern})`
        ).not.toMatch(pattern);
      }
    }
  });

  it('no renderiza metadatos técnicos de spritesheet/frame en AvatarStoreScreen.tsx', () => {
    const storeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AvatarStoreScreen.tsx'),
      'utf8'
    );
    expect(storeSource).not.toMatch(/SPRITESHEET\s+\{inspectedAvatar/);
    expect(storeSource).not.toMatch(/FRAME\s+\{inspectedAvatar/);
  });
});

describe('Lote 2L — Progreso de invitados (misiones, logros, persistencia y anti-duplicados)', () => {
  it('actualiza progreso de misiones, desbloquea logros, persiste tras recarga y bloquea reclamos duplicados', () => {
    const storage = createMemoryStorage();
    const now = Date.parse('2026-12-05T15:00:00.000Z');

    // Partida con 0 aciertos no debe sumar progreso
    const zeroCorrect = recordGuestMatchProgression(
      {
        matchKey: 'guest_zero_0001',
        mode: 'classic',
        topicId: 'naruto',
        score: 0,
        correctCount: 0,
        failedCount: 1,
        maxLevelReached: 1,
        bestStreak: 0,
        completedTower: false,
      },
      { storage, nowMs: now }
    );
    expect(zeroCorrect.recorded).toBe(false);
    expect(zeroCorrect.view.summary.completedMissions).toBe(0);
    expect(zeroCorrect.view.summary.unlockedAchievements).toBe(0);

    // Modo local no elegible (versus) no suma progreso
    const versusAttempt = recordGuestMatchProgression(
      {
        matchKey: 'guest_versus_0001',
        mode: 'versus',
        topicId: 'naruto',
        score: 500,
        correctCount: 5,
        failedCount: 0,
        maxLevelReached: 5,
        bestStreak: 5,
        completedTower: false,
      },
      { storage, nowMs: now + 1000 }
    );
    expect(versusAttempt.recorded).toBe(false);

    // Partida válida Clásico hasta piso 7 (torre completada, racha 7)
    const classicWin = recordGuestMatchProgression(
      {
        matchKey: 'guest_classic_win_01',
        mode: 'classic',
        topicId: 'one-piece',
        score: 2100,
        correctCount: 7,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 7,
        completedTower: true,
      },
      { storage, nowMs: now + 2000 }
    );
    expect(classicWin.recorded).toBe(true);
    expect(classicWin.delta.newlyCompletedMissionIds).toContain('reach_floor_three');
    expect(classicWin.delta.newlyCompletedMissionIds).toContain('streak_five_correct');
    expect(classicWin.delta.newlyCompletedMissionIds).toContain('complete_classic_tower');
    expect(classicWin.delta.newlyUnlockedAchievementIds).toContain('first_ascent');
    expect(classicWin.delta.newlyUnlockedAchievementIds).toContain('experienced_climber');

    // Repetición idempotente con mismo matchKey no duplica progreso
    const replay = recordGuestMatchProgression(
      {
        matchKey: 'guest_classic_win_01',
        mode: 'classic',
        topicId: 'one-piece',
        score: 2100,
        correctCount: 7,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 7,
        completedTower: true,
      },
      { storage, nowMs: now + 3000 }
    );
    expect(replay.recorded).toBe(false);
    expect(replay.duplicate).toBe(true);

    // Reclamar misión completada acredita Fragmentos en la economía local
    const claim1 = claimGuestMissionReward('reach_floor_three', {
      storage,
      nowMs: now + 4000,
    });
    expect(claim1.ok).toBe(true);
    if (claim1.ok) {
      expect(claim1.rewardFragments).toBe(30);
      expect(claim1.balanceAfter).toBe(30);
    }

    // Segundo reclamo de la misma misión debe bloquearse sin volver a acreditar
    const claim2 = claimGuestMissionReward('reach_floor_three', {
      storage,
      nowMs: now + 5000,
    });
    expect(claim2.ok).toBe(false);
    if (!claim2.ok) {
      expect(claim2.duplicate).toBe(true);
      expect(claim2.code).toBe('ALREADY_CLAIMED');
    }

    // Misión incompleta no puede reclamarse
    const incompleteClaim = claimGuestMissionReward('classic_three_runs', {
      storage,
      nowMs: now + 6000,
    });
    expect(incompleteClaim.ok).toBe(false);
    if (!incompleteClaim.ok) {
      expect(incompleteClaim.code).toBe('MISSION_NOT_COMPLETED');
    }

    // Misión que requiere cuenta registrada está bloqueada en invitado
    const onlineClaim = claimGuestMissionReward('online_first_match', {
      storage,
      nowMs: now + 6500,
    });
    expect(onlineClaim.ok).toBe(false);
    if (!onlineClaim.ok) {
      expect(onlineClaim.code).toBe('ACCOUNT_REQUIRED');
    }

    // Simular recarga: estado persiste intacto en storage
    const reloaded = getGuestProgressionView({ storage, nowMs: now + 7000 });
    const reloadedMission = reloaded.view.missions.find(
      (m) => m.id === 'reach_floor_three'
    );
    expect(reloadedMission?.status).toBe('claimed');
    expect(reloadedMission?.canClaim).toBe(false);

    const reloadedAch = reloaded.view.achievements.find(
      (a) => a.id === 'experienced_climber'
    );
    expect(reloadedAch?.unlocked).toBe(true);
    expect(reloadedAch?.unlockedAt).toBeTruthy();

    const econ = loadGuestEconomyState(storage, now + 7000);
    expect(econ.balance).toBe(30);
  });

  it('se recupera limpiamente si localStorage contiene JSON corrupto', () => {
    const storage = createMemoryStorage();
    storage.setItem(GUEST_PROGRESSION_STORAGE_KEY, '{corrupt_json');
    const { view } = getGuestProgressionView({ storage });
    expect(view.missions).toHaveLength(MISSION_CATALOG.length);
    expect(view.achievements).toHaveLength(ACHIEVEMENT_CATALOG.length);
    expect(view.summary.completedMissions).toBe(0);
  });
});

describe('Lote 2L — Persistencia PostgreSQL, API HTTP y seguridad en servidor', () => {
  let db: PgliteTestDatabase;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let authRepo: AuthRepository;
  let economyRepo: EconomyRepository;
  let progressionRepo: ProgressionRepository;
  let matchRepo: MatchRepository;

  beforeAll(async () => {
    db = await createMigratedTestDb();
    authRepo = new AuthRepository(db, 7);
    economyRepo = new EconomyRepository(db);
    progressionRepo = new ProgressionRepository(db, economyRepo);
    matchRepo = new MatchRepository(db, economyRepo, progressionRepo);

    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: false,
      security: {
        isProduction: false,
        allowedOrigins: ['http://127.0.0.1'],
      },
    });

    await new Promise<void>((resolve) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () => server.close();
  });

  afterAll(async () => {
    await closeServer();
    await db.close();
  });

  async function registerAndGetCookie(username: string): Promise<{
    cookie: string;
    playerId: string;
  }> {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        username,
        displayName: username,
        password: 'PasswordSegura123!',
      }),
    });
    expect(res.status).toBe(201);
    const setCookie = res.headers.get('set-cookie') ?? '';
    const cookie = setCookie.split(';')[0];
    const json = (await res.json()) as { player: { id: string } };
    return { cookie, playerId: json.player.id };
  }

  it('rechaza acceso no autenticado a /api/progression/state y /claim con 401', async () => {
    const resState = await fetch(`${baseUrl}/api/progression/state`);
    expect(resState.status).toBe(401);

    const resClaim = await fetch(
      `${baseUrl}/api/progression/missions/reach_floor_three/claim`,
      {
        method: 'POST',
        headers: { Origin: baseUrl },
      }
    );
    expect(resClaim.status).toBe(401);
  });

  it('sincroniza misiones/logros desde partidas registradas, previene reclamos concurrentes/duplicados y valida en servidor', async () => {
    const { cookie, playerId } = await registerAndGetCookie('otaku_prog_01');

    // Intentar reclamar misión no completada -> 409
    const earlyClaim = await fetch(
      `${baseUrl}/api/progression/missions/reach_floor_three/claim`,
      {
        method: 'POST',
        headers: { Cookie: cookie, Origin: baseUrl },
      }
    );
    expect(earlyClaim.status).toBe(409);
    const earlyJson = (await earlyClaim.json()) as { code: string };
    expect(earlyJson.code).toBe('MISSION_NOT_COMPLETED');

    // Intentar reclamar misión desconocida -> 400
    const unknownClaim = await fetch(
      `${baseUrl}/api/progression/missions/not_a_real_mission/claim`,
      {
        method: 'POST',
        headers: { Cookie: cookie, Origin: baseUrl },
      }
    );
    expect(unknownClaim.status).toBe(400);

    // Registrar 1 partida válida de Torre Clásica (7/7)
    const matchRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        idempotencyKey: `solo_${playerId.slice(0, 8)}_classic_01`,
        mode: 'classic',
        topicId: 'naruto',
        score: 2100,
        correctCount: 7,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 7,
        completedTower: true,
        rank: 'Leyenda Otaku',
        playedAt: '2026-12-05T15:10:00.000Z',
        durationMs: 95000,
      }),
    });
    expect(matchRes.status).toBe(201);
    const matchJson = (await matchRes.json()) as {
      reward?: { newBalance: number };
      progressionDelta?: {
        newlyCompletedMissionIds: string[];
        newlyUnlockedAchievementIds: string[];
      };
    };
    expect(matchJson.progressionDelta?.newlyCompletedMissionIds).toContain(
      'reach_floor_three'
    );
    expect(matchJson.progressionDelta?.newlyUnlockedAchievementIds).toContain(
      'experienced_climber'
    );
    const balanceBeforeClaim = matchJson.reward?.newBalance ?? 0;

    // Dispara 2 reclamos concurrentes de la misma misión: exactamente 1 debe ganar
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/progression/missions/reach_floor_three/claim`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: baseUrl },
      }),
      fetch(`${baseUrl}/api/progression/missions/reach_floor_three/claim`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: baseUrl },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    // Verificar saldo final en /api/economy/state: exactamente +30 Fragmentos
    const econRes = await fetch(`${baseUrl}/api/economy/state`, {
      headers: { Cookie: cookie },
    });
    expect(econRes.status).toBe(200);
    const econJson = (await econRes.json()) as { balance: number };
    expect(econJson.balance).toBe(balanceBeforeClaim + 30);

    // Verificar persistencia al consultar /api/progression/state tras recarga
    const progRes = await fetch(`${baseUrl}/api/progression/state`, {
      headers: { Cookie: cookie },
    });
    expect(progRes.status).toBe(200);
    const progJson = (await progRes.json()) as {
      missions: Array<{ id: string; status: string; claimedAt: string | null }>;
      achievements: Array<{ id: string; unlocked: boolean; unlockedAt: string | null }>;
    };
    const claimedMission = progJson.missions.find(
      (m) => m.id === 'reach_floor_three'
    );
    expect(claimedMission?.status).toBe('claimed');
    expect(claimedMission?.claimedAt).toBeTruthy();

    const climberAch = progJson.achievements.find(
      (a) => a.id === 'experienced_climber'
    );
    expect(climberAch?.unlocked).toBe(true);
    expect(climberAch?.unlockedAt).toBeTruthy();
  });

  it('actualiza misiones y logros online desde partidas server_verified y excluye local_import', async () => {
    const reg = await authRepo.registerPlayer({
      username: 'arena_hero_01',
      usernameNormalized: 'arena_hero_01',
      displayName: 'Arena Hero',
      password: 'PasswordSegura123!',
    });
    const playerId = reg.player.id;

    // Migrar datos locales (local_import) NO debe completar misiones reclamables
    await matchRepo.migrateLocalProgress(playerId, 'Arena Hero', {
      sourceVersion: 'anime_tower_stats_v1',
      fingerprintSeed: 'fp_local_import_test_0001',
      stats: {
        gamesPlayed: 5,
        gamesCompleted: 2,
        bestScore: 2000,
        totalScoreAccumulated: 8000,
        totalQuestionsAnswered: 35,
        totalQuestionsCorrect: 30,
        bestStreak: 7,
        maxLevelRecord: 7,
        infiniteGamesPlayed: 2,
        infiniteBestFloor: 6,
        infiniteBestScore: 1500,
        infiniteTotalFloorsCleared: 10,
        topicStats: [],
        recentMatches: [
          {
            gameMode: 'classic',
            topicId: 'dragon-ball',
            topicName: 'Dragon Ball',
            score: 2000,
            correctCount: 7,
            maxLevelReached: 7,
            completedTower: true,
            rank: 'Leyenda Otaku',
            playedAt: '2026-12-01T10:00:00.000Z',
          },
        ],
      },
    });

    const afterImport = await progressionRepo.getPlayerProgressionState(playerId);
    expect(afterImport.summary.completedMissions).toBe(0);

    // Partida online verificada por RoomManager SÍ completa misión y logro online
    await matchRepo.recordServerVerifiedMatch({
      idempotencyKey: 'online_room_verify_001',
      mode: 'versus',
      topicId: 'one-piece',
      topicName: 'One Piece',
      roomCode: 'AB12CD',
      totalFloorsCleared: 6,
      durationMs: 72000,
      participants: [
        {
          playerId,
          seatIndex: 0,
          displayLabel: 'Arena Hero',
          score: 1200,
          correctAnswers: 4,
          totalAnswers: 4,
          maxStreak: 4,
          floorReached: 6,
          placement: 1,
          won: true,
        },
      ],
    });

    const afterOnline = await progressionRepo.getPlayerProgressionState(playerId);
    const onlineMission = afterOnline.missions.find(
      (m) => m.id === 'online_first_match'
    );
    expect(onlineMission?.status).toBe('completed');
    expect(onlineMission?.canClaim).toBe(true);

    const onlineAch = afterOnline.achievements.find(
      (a) => a.id === 'online_victor'
    );
    expect(onlineAch?.unlocked).toBe(true);
    expect(onlineAch?.unlockedAt).toBeTruthy();

    // Reclamar la misión online otorga +60 Fragmentos
    const claimOnline = await progressionRepo.claimMissionReward(
      playerId,
      'online_first_match'
    );
    expect(claimOnline.ok).toBe(true);
    if (claimOnline.ok) {
      expect(claimOnline.rewardFragments).toBe(60);
      expect(claimOnline.balanceAfter).toBe(60);
    }
  });

  it('bloquea el farmeo vía partidas versus/survival enviadas por cliente y victorias online con 0 aciertos', async () => {
    const { cookie, playerId } = await registerAndGetCookie('anti_abuse_01');

    // Intento de enviar una partida versus con 500 aciertos vía cliente
    await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        idempotencyKey: `client_versus_abuse_${playerId.slice(0, 8)}`,
        mode: 'versus',
        topicId: 'one-piece',
        score: 50000,
        correctCount: 500,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 500,
        completedTower: true,
        rank: 'Leyenda Otaku',
        playedAt: '2026-12-05T15:20:00.000Z',
        durationMs: 10000,
      }),
    });

    // Victoria online con 0 aciertos (ej. abandono rival) no desbloquea logros
    await matchRepo.recordServerVerifiedMatch({
      idempotencyKey: 'online_zero_correct_win_001',
      mode: 'versus',
      topicId: 'naruto',
      topicName: 'Naruto',
      roomCode: 'ZZ99YY',
      totalFloorsCleared: 0,
      durationMs: 5000,
      participants: [
        {
          playerId,
          seatIndex: 0,
          displayLabel: 'Anti Abuse',
          score: 0,
          correctAnswers: 0,
          totalAnswers: 0,
          maxStreak: 0,
          floorReached: 0,
          placement: 1,
          won: true,
        },
      ],
    });

    const state = await progressionRepo.getPlayerProgressionState(playerId);
    expect(state.metrics.totalValidMatches).toBe(0);
    expect(state.metrics.totalCorrectAnswers).toBe(0);
    expect(state.metrics.bestStreak).toBe(0);
    expect(state.metrics.onlineVerifiedWins).toBe(0);
    expect(state.summary.completedMissions).toBe(0);
    expect(state.summary.unlockedAchievements).toBe(0);
  });
});
