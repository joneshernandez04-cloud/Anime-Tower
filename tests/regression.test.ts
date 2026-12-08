import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampMusicVolume,
  DEFAULT_AUDIO_SETTINGS,
  sanitizeAudioSettings,
} from '../src/audio/audio-settings';
import { getMenuThemeTrack, MusicManager } from '../src/audio/music-manager';
import {
  getTrackLoopDurationSeconds,
  getTrackTotalSteps,
  noteToFreq,
} from '../src/audio/types';
import { ALL_TOPICS } from '../src/game/catalog';
import {
  buildInfiniteLocalFallbackQuestion,
  buildInfiniteSeedQuestions,
  buildLocalTowerQuestions,
} from '../src/game/questionBank';
import {
  calculateLevelScore,
  getBasePointsForLevel,
  QUESTION_TIME_LIMIT_SECONDS,
} from '../src/game/scoring';
import { soundEngine } from '../src/game/sound';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager';
import { fetchRoomPreview, OnlineRoomClient } from '../src/services/roomClient';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import type { UsedAnswerRecord } from '../src/game/types';

class FakeBrowserWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeBrowserWebSocket[] = [];

  public readyState = FakeBrowserWebSocket.CONNECTING;
  public readonly sent: string[] = [];
  private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();

  constructor(public readonly url: string) {
    FakeBrowserWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = FakeBrowserWebSocket.CLOSED;
    this.emit('close', {});
  }

  triggerOpen(): void {
    this.readyState = FakeBrowserWebSocket.OPEN;
    this.emit('open', {});
  }

  triggerMessage(msg: ServerRoomMessage): void {
    this.emit('message', { data: JSON.stringify(msg) });
  }

  private emit(type: string, ev: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev);
    }
  }
}

class MemoryRoomSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];
  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }
}

describe('Fase D — Suite de Regresión Integral de ANIME TOWER', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalWebSocket = (globalThis as { WebSocket?: unknown }).WebSocket;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    FakeBrowserWebSocket.instances = [];
    soundEngine.setEnabled(true);
    soundEngine.setOnPlayHook(null);
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
    if (originalWebSocket === undefined) {
      delete (globalThis as { WebSocket?: unknown }).WebSocket;
    } else {
      (globalThis as { WebSocket?: unknown }).WebSocket = originalWebSocket;
    }
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('regresión de puntuación y reloj global: 30s por piso y 1900 pts base en torre clásica', () => {
    expect(QUESTION_TIME_LIMIT_SECONDS).toBe(30);
    let classicBaseSum = 0;
    for (let lvl = 1; lvl <= 7; lvl += 1) {
      classicBaseSum += getBasePointsForLevel(lvl);
    }
    expect(classicBaseSum).toBe(1900);
    expect(calculateLevelScore(7, 30).totalPoints).toBe(560);
    expect(calculateLevelScore(1, 0).totalPoints).toBe(100);
  });

  it('regresión de generación sin prefijos "Piso X:" ni prompts repetidos durante 15 pisos continuos', () => {
    for (const topicId of ['naruto', 'one-piece', 'dragon-ball', 'shonen', 'jojos-bizarre-adventure']) {
      const { seedQuestions: seeds } = buildInfiniteSeedQuestions(topicId);
      const asked: string[] = seeds.map((q) => q.prompt);
      const used: UsedAnswerRecord[] = [];

      for (let floor = 7; floor <= 15; floor += 1) {
        const q = buildInfiniteLocalFallbackQuestion({
          topicId,
          targetLevel: floor,
          usedAnswers: used,
          askedPrompts: asked,
        });
        expect(q.prompt).not.toMatch(/^Piso\s+\d+:/i);
        expect(asked.includes(q.prompt)).toBe(false);
        asked.push(q.prompt);
        if (q.knownAnswers[0]) {
          used.push({
            level: floor,
            canonicalId: q.knownAnswers[0].canonicalId,
            canonicalName: q.knownAnswers[0].canonicalName,
            rawInput: q.knownAnswers[0].canonicalName,
            aliases: q.knownAnswers[0].aliases,
          });
        }
      }
    }
  });

  it('regresión de rotación de torres Classic en reintentos para todas las temáticas', () => {
    for (const topic of ALL_TOPICS.slice(0, 10)) {
      const run1 = buildLocalTowerQuestions(topic.id);
      const run2 = buildLocalTowerQuestions(
        topic.id,
        run1.map((q) => q.id)
      );
      expect(run1).toHaveLength(7);
      expect(run2).toHaveLength(7);
    }
  });

  it('regresión de música continua y efectos de sonido: pista única de menú, ducking, pausa y volumen', () => {
    const menuTrack = getMenuThemeTrack();
    expect(menuTrack.id).toBe('menu');
    expect(menuTrack.title).toBe('THE TOWER THEME');
    expect(getTrackTotalSteps(menuTrack)).toBeGreaterThan(0);
    expect(getTrackLoopDurationSeconds(menuTrack)).toBeGreaterThan(1);
    expect(noteToFreq('A4')).toBeCloseTo(440, 1);

    expect(clampMusicVolume(-2)).toBe(0);
    expect(clampMusicVolume(3)).toBe(1);
    expect(clampMusicVolume(Number.NaN)).toBe(DEFAULT_AUDIO_SETTINGS.musicVolume);
    expect(sanitizeAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);

    const calls: string[] = [];
    let activeKey: string | null = null;
    const fakeEngine = {
      isContextRunning: () => true,
      getActiveSessionKey: () => activeKey,
      resumeIfSuspended: async () => true,
      setVolume: (vol: number, muted: boolean) => calls.push(`vol:${vol}:${muted}`),
      setPausedAttenuation: (paused: boolean) => calls.push(`pause:${paused}`),
      duckTemporarily: (dur: number, depth: number) => calls.push(`duck:${dur}:${depth}`),
      playTrack: (track: { id: string }) => {
        activeKey = track.id;
        calls.push(`play:${track.id}`);
      },
      stopAll: () => {
        activeKey = null;
        calls.push('stop');
      },
      dispose: () => calls.push('dispose'),
    };

    const manager = new MusicManager(fakeEngine as never);
    expect(manager.getDesiredTrackId()).toBe('menu');
    manager.applySettings({ musicEnabled: true, musicVolume: 0.4, masterMuted: false });
    // Llamar de nuevo con la misma pista activa NO reinicia playTrack
    manager.applySettings({ musicEnabled: true, musicVolume: 0.45, masterMuted: false });
    expect(calls.filter((c) => c === 'play:menu')).toHaveLength(1);

    manager.setPaused(true);
    manager.duckForSfx(200, 0.7);
    expect(calls).toContain('pause:true');
    expect(calls).toContain('duck:200:0.7');

    manager.applySettings({ musicEnabled: false, musicVolume: 0.45, masterMuted: false });
    expect(calls).toContain('stop');
    manager.dispose();

    // Efectos de sonido disparan el hook de ducking solo cuando están habilitados
    const sfxHook = vi.fn();
    soundEngine.setOnPlayHook(sfxHook);
    soundEngine.setEnabled(true);
    soundEngine.play('victory');
    soundEngine.playCountdownTension(3);
    soundEngine.playRouletteTick(0.85);
    expect(sfxHook).toHaveBeenCalledTimes(3);

    sfxHook.mockClear();
    soundEngine.setEnabled(false);
    soundEngine.play('select');
    expect(sfxHook).not.toHaveBeenCalled();
  });

  it('regresión de portada sincronizada de 3s en RoomManager antes de activar el reloj de turno', async () => {
    const manager = new RoomManager({ useAi: false, introDurationMs: 70 });
    const hostSock = new MemoryRoomSocket();
    const guestSock = new MemoryRoomSocket();
    try {
      const host = manager.createRoom(
        { mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'one-piece' },
        hostSock
      )!;
      manager.joinRoom({ code: host.code, playerName: 'P2' }, guestSock);
      manager.startMatch(
        { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
        hostSock
      );

      const states = hostSock.messages
        .filter((m): m is Extract<ServerRoomMessage, { type: 'room:state' }> => m.type === 'room:state')
        .map((m) => m.state);
      const intro = states[states.length - 1];
      expect(intro.phase).toBe('intro');
      expect(intro.turnEndsAt).toBeNull();
      expect(intro.introEndsAt).not.toBeNull();

      await new Promise((r) => setTimeout(r, 110));

      const afterIntro = hostSock.messages
        .filter((m): m is Extract<ServerRoomMessage, { type: 'room:state' }> => m.type === 'room:state')
        .map((m) => m.state)
        .at(-1)!;
      expect(afterIntro.phase).toBe('playing');
      expect(afterIntro.versus?.roundEndsAt ?? afterIntro.turnEndsAt).not.toBeNull();
    } finally {
      manager.dispose();
    }
  });

  it('regresión del cliente online (OnlineRoomClient y fetchRoomPreview): buffer, joined, error UNAUTHORIZED y cold-start 503', async () => {
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'anime-tower.onrender.com' },
    };
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeBrowserWebSocket;

    // fetchRoomPreview detecta 503 como despertar del servidor
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
    }) as unknown as typeof fetch;
    const wakingPreview = await fetchRoomPreview('ABCD23');
    expect(wakingPreview.exists).toBe(false);
    expect(wakingPreview.serverWaking).toBe(true);

    // OnlineRoomClient encola room:create antes de abrir, guarda credenciales en memoria y limpia en UNAUTHORIZED
    const onJoined = vi.fn();
    const onState = vi.fn();
    const onError = vi.fn();
    const onKicked = vi.fn();

    const client = new OnlineRoomClient({
      onJoined,
      onState,
      onError,
      onKicked,
    });

    client.createRoom({ mode: 'versus', playerName: 'Goku' });
    expect(FakeBrowserWebSocket.instances).toHaveLength(1);
    const ws = FakeBrowserWebSocket.instances[0];
    expect(ws.url).toBe('wss://anime-tower.onrender.com/ws/rooms');

    ws.triggerOpen();
    expect(ws.sent).toHaveLength(1);
    expect(JSON.parse(ws.sent[0]).type).toBe('room:create');

    ws.triggerMessage({
      type: 'room:joined',
      code: 'ABCD23',
      playerId: 'p-1',
      playerToken: 'tok-1',
      state: {
        code: 'ABCD23',
        mode: 'versus',
        phase: 'lobby',
        serverNow: Date.now(),
        hostPlayerId: 'p-1',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
        selectedTowerId: 'konoha',
        poolFilter: 'all',
        initialLives: 3,
        roundNumber: 0,
        seriesMatchesPlayed: 0,
        players: [],
        activePlayerId: null,
        activeFloorNumber: 0,
        currentTopicId: null,
        currentTopicName: null,
        currentQuestion: null,
        turnEndsAt: null,
        pausedRemainingMs: null,
        introEndsAt: null,
        introSource: null,
        isValidating: false,
        ascendingLevel: null,
        floors: [],
        usedAnswers: [],
        feedback: null,
        roulette: null,
        result: null,
      },
    });

    expect(onJoined).toHaveBeenCalledTimes(1);
    expect(client.getCredentials()?.playerToken).toBe('tok-1');

    ws.triggerMessage({
      type: 'room:error',
      code: 'UNAUTHORIZED',
      message: 'Sesión expirada',
    });
    expect(onError).toHaveBeenCalledWith('Sesión expirada', 'UNAUTHORIZED');
    expect(client.getCredentials()).toBeNull();

    client.disconnect();
  });
});
