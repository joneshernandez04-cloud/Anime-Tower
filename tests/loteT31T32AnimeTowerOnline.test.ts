import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AvatarStoreScreen } from '../src/components/AvatarStoreScreen';
import { OwnedAvatarQuickPicker } from '../src/components/OwnedAvatarQuickPicker';
import { TitleScreen } from '../src/components/TitleScreen';
import { TowerScene } from '../src/components/tower/TowerScene';
import { VersusArenaView } from '../src/components/versus-online/VersusArenaView';
import { VersusIntroStage } from '../src/components/versus-online/VersusIntroStage';
import { VersusPodiumView } from '../src/components/versus-online/VersusPodiumView';
import { AVATAR_CATALOG, DEFAULT_AVATAR_ID } from '../src/game/avatarCatalog';
import { ALL_TOPICS, getTopicById } from '../src/game/catalog';
import type { ServerRoomMessage, VersusPublicState } from '../src/game/roomTypes';
import {
  AVAILABLE_TOWERS,
  AVAILABLE_TOWER_IDS,
  FLOOR_STEP,
  getDefaultTowerIdForTopic,
  getTowerSceneConfig,
  isValidTowerId,
} from '../src/game/towerSceneRegistry';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager';
import { parseAndValidateWsMessage } from '../src/server/security/validators';

const ROOT = path.resolve(import.meta.dirname, '..');

function decodePngMetadata(relPath: string): {
  width: number;
  height: number;
  semiTransparentPixels: number;
  uniqueColors: number;
} {
  const buf = fs.readFileSync(path.join(ROOT, relPath));
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const idatChunks: Buffer[] = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    if (type === 'IDAT') {
      idatChunks.push(buf.subarray(off + 8, off + 8 + len));
    }
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4;
  let semi = 0;
  const colors = new Set<number>();
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1) + 1;
    for (let x = 0; x < width; x += 1) {
      const p = rowStart + x * 4;
      const a = raw[p + 3];
      if (a > 0 && a < 255) semi += 1;
      if (a === 255) {
        colors.add((raw[p] << 16) | (raw[p + 1] << 8) | raw[p + 2]);
      }
    }
  }
  return { width, height, semiTransparentPixels: semi, uniqueColors: colors.size };
}

class MockRoomSocket implements RoomSocketLike {
  public readyState = 1;
  public messages: ServerRoomMessage[] = [];
  public send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }
  public lastOfType<T extends ServerRoomMessage['type']>(
    type: T
  ): Extract<ServerRoomMessage, { type: T }> | undefined {
    for (let i = this.messages.length - 1; i >= 0; i -= 1) {
      if (this.messages[i].type === type) {
        return this.messages[i] as Extract<ServerRoomMessage, { type: T }>;
      }
    }
    return undefined;
  }
}

function makeSampleVersusState(matchPhase: VersusPublicState['matchPhase']): VersusPublicState {
  return {
    matchPhase,
    roundId: 1,
    isSuddenDeath: false,
    suddenDeathRound: 0,
    currentFloor: 2,
    introEndsAt: Date.now() + 5000,
    roundEndsAt: Date.now() + 25000,
    revealEndsAt: null,
    rematchEndsAt: matchPhase === 'podium' ? Date.now() + 15000 : null,
    currentQuestion: {
      questionId: 'q1',
      level: 2,
      difficulty: 'Fácil',
      prompt: 'Menciona un personaje de anime',
      trapTier: 'bait',
    },
    globalUsedAnswers: [],
    reveal: null,
    players: [
      {
        id: 'p1',
        slot: 0,
        name: 'Host',
        avatarId: 'luffy_strawhat',
        isHost: true,
        connected: true,
        participationState: matchPhase === 'podium' ? 'finished' : 'active',
        currentFloor: 2,
        hasAnsweredCurrentRound: false,
        isValidatingCurrentRound: false,
        wrongAttemptsCurrentRound: 0,
        effectiveDeadlineAt: null,
        answeredAtMs: null,
        eliminatedAtRound: null,
        placement: matchPhase === 'podium' ? 1 : null,
        score: 200,
        correctAnswers: 2,
        wins: matchPhase === 'podium' ? 1 : 0,
        rematchVote: 'pending',
      },
      {
        id: 'p2',
        slot: 1,
        name: 'Invitado',
        avatarId: 'naruto_uzumaki',
        isHost: false,
        connected: true,
        participationState: matchPhase === 'podium' ? 'eliminated' : 'active',
        currentFloor: 1,
        hasAnsweredCurrentRound: false,
        isValidatingCurrentRound: false,
        wrongAttemptsCurrentRound: 0,
        effectiveDeadlineAt: null,
        answeredAtMs: null,
        eliminatedAtRound: matchPhase === 'podium' ? 2 : null,
        placement: matchPhase === 'podium' ? 2 : null,
        score: 100,
        correctAnswers: 1,
        wins: 0,
        rematchVote: 'pending',
      },
    ],
    isTie: false,
    winnerPlayerIds: matchPhase === 'podium' ? ['p1'] : [],
    hasWinner: matchPhase === 'podium',
  };
}

describe('T3.1 — ANIME TOWER General (Assets, Registry, Menú y Tienda)', () => {
  it('verifica que los 6 PNG de Anime Tower existen con dimensiones exactas, alfa binario (0 semitransparentes) y paleta limpia', () => {
    const specs = [
      { file: 'src/assets/towers/anime_tower.png', w: 264, h: 668 },
      { file: 'src/assets/towers/anime_inf_base.png', w: 264, h: 100 },
      { file: 'src/assets/towers/anime_inf_mod_0.png', w: 264, h: 88 },
      { file: 'src/assets/towers/anime_inf_mod_1.png', w: 264, h: 88 },
      { file: 'src/assets/towers/anime_inf_mod_2.png', w: 264, h: 88 },
      { file: 'src/assets/towers/anime_inf_mod_3.png', w: 264, h: 88 },
    ];
    for (const s of specs) {
      expect(fs.existsSync(path.join(ROOT, s.file)), `Falta ${s.file}`).toBe(true);
      const meta = decodePngMetadata(s.file);
      expect(meta.width).toBe(s.w);
      expect(meta.height).toBe(s.h);
      expect(meta.semiTransparentPixels).toBe(0);
      expect(meta.uniqueColors).toBeLessThanOrEqual(48);
    }
  });

  it('registra exactamente 3 torres completas independientes de topicId y usa anime-tower como fallback para 34 temáticas', () => {
    expect(AVAILABLE_TOWER_IDS).toEqual(['anime-tower', 'konoha', 'sunny']);
    expect(AVAILABLE_TOWERS).toHaveLength(3);
    expect(isValidTowerId('anime-tower')).toBe(true);
    expect(isValidTowerId('konoha')).toBe(true);
    expect(isValidTowerId('sunny')).toBe(true);
    expect(isValidTowerId('dragon-ball')).toBe(false);
    expect(isValidTowerId('invalid')).toBe(false);

    expect(getDefaultTowerIdForTopic('naruto')).toBe('konoha');
    expect(getDefaultTowerIdForTopic('one-piece')).toBe('sunny');
    expect(getDefaultTowerIdForTopic('dragon-ball')).toBe('anime-tower');
    expect(getDefaultTowerIdForTopic('jujutsu-kaisen')).toBe('anime-tower');

    const animeCfg = getTowerSceneConfig('dragon-ball');
    expect(animeCfg.towerId).toBe('anime-tower');
    expect(animeCfg.isFallbackTower).toBe(true);
    expect(animeCfg.metrics.floorStep).toBe(FLOOR_STEP);
    expect(animeCfg.assets?.backdropUrl).toBeNull();
    expect(animeCfg.assets?.backdropComponentVariant).toBe('title');

    // Explicit tower override decouples tower from topic (e.g. dragon-ball on sunny)
    const overrideCfg = getTowerSceneConfig('dragon-ball', 'sunny');
    expect(overrideCfg.towerId).toBe('sunny');
    expect(overrideCfg.isFallbackTower).toBe(false);
    expect(overrideCfg.presentation.locationTitle).toBe('Mástil Sunny');
  });

  it('integra Anime Tower en el menú principal sin selector de torre y sobre el fondo existente', () => {
    const html = renderToStaticMarkup(
      React.createElement(TitleScreen, {
        activeAvatarId: 'luffy_strawhat',
        onPlay: vi.fn(),
        onOpenAvatars: vi.fn(),
        onOpenOnlineRoom: vi.fn(),
        onOpenStats: vi.fn(),
        onOpenHowToPlay: vi.fn(),
        onOpenSettings: vi.fn(),
        soundEnabled: true,
        onToggleSound: vi.fn(),
        hasModalOpen: false,
      })
    );
    expect(html).toContain('data-testid="title-anime-tower-scene"');
    expect(html).toContain('data-tower-id="anime-tower"');
    expect(html).not.toContain('data-testid="online-tower-selector"');
    expect(html).not.toContain('data-testid="tower-ground-apron"');
    expect(html).toContain('JUGAR');
  });

  it('integra Anime Tower en la tienda de avatares para demostrar animaciones incluso en avatares bloqueados', () => {
    const html = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: 'goku_saiyan',
        onSelectAvatar: vi.fn(),
        onBack: vi.fn(),
        onOpenSettings: vi.fn(),
        soundEnabled: true,
        onToggleSound: vi.fn(),
        balance: 0,
        unlockedAvatarIds: [DEFAULT_AVATAR_ID],
      })
    );
    expect(html).toContain('data-testid="avatar-store-anime-tower-scene"');
    expect(html).toContain('data-tower-id="anime-tower"');
    expect(html).toContain('data-testid="avatar-demo-btn"');
    expect(html).toContain('data-testid="avatar-demo-state-idle"');
    expect(html).toContain('data-testid="avatar-demo-state-climb"');
    expect(html).toContain('data-testid="avatar-demo-state-victory"');
    expect(html).toContain('data-testid="avatar-demo-state-defeat"');
    expect(html).toContain('data-testid="avatar-purchase-btn"');
  });

  it('renderiza Anime Tower en modo Clásico (7 pisos) e Infinito (piso 30+) usando el mismo motor TowerScene', () => {
    const classicHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'frieren',
        mode: 'classic',
        focusFloor: 7,
        participants: [{ id: 'p1', name: 'P1', avatarId: 'naruto_uzumaki', floor: 7 }],
      })
    );
    expect(classicHtml).toContain('data-tower-id="anime-tower"');
    expect(classicHtml).toContain('anime_tower.png');

    const infHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'jujutsu-kaisen',
        mode: 'infinite',
        focusFloor: 32,
        participants: [{ id: 'p1', name: 'P1', avatarId: 'luffy_strawhat', floor: 32 }],
      })
    );
    expect(infHtml).toContain('data-tower-id="anime-tower"');
    expect(infHtml).toContain('anime_inf_base.png');
    expect(infHtml).toContain('data-testid="versus-tower-floor-32"');
  });
});

describe('T3.2 — Selector de Torre Compartida y Avatares Poseídos en Versus Online', () => {
  it('valida selectedTowerId en parseAndValidateWsMessage y rechaza torres inexistentes o incompletas', () => {
    const validCreate = parseAndValidateWsMessage(
      JSON.stringify({
        type: 'room:create',
        mode: 'versus',
        playerName: 'Host',
        selectedTowerId: 'sunny',
      })
    );
    expect(validCreate.ok).toBe(true);

    const invalidCreate = parseAndValidateWsMessage(
      JSON.stringify({
        type: 'room:create',
        mode: 'versus',
        playerName: 'Host',
        selectedTowerId: 'dragon-ball',
      })
    );
    expect(invalidCreate.ok).toBe(false);
    if (!invalidCreate.ok) {
      expect(invalidCreate.code).toBe('INVALID_TOWER_ID');
    }

    const invalidUpdate = parseAndValidateWsMessage(
      JSON.stringify({
        type: 'room:update-settings',
        code: 'ABC234',
        playerId: 'p_1',
        playerToken: 'tok_12345678',
        selectedTowerId: 'jujutsu-kaisen',
      })
    );
    expect(invalidUpdate.ok).toBe(false);
    if (!invalidUpdate.ok) {
      expect(invalidUpdate.code).toBe('INVALID_TOWER_ID');
    }
  });

  it('sincroniza la torre compartida en lobby (default por temática, override del host, rechazo a invitados, late join, bloqueo en partida y reconexión)', () => {
    const manager = new RoomManager({
      introDurationMs: 2500,
      versusRoundDurationMs: 15000,
    });
    const hostSocket = new MockRoomSocket();
    const guestSocket = new MockRoomSocket();
    const lateSocket = new MockRoomSocket();

    // 1. Default por temática manual: dragon-ball -> anime-tower
    const created = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'Anfitrion',
        topicMode: 'manual',
        selectedTopicId: 'dragon-ball',
        accountPlayerId: 'acc_host',
        unlockedAvatarIds: [DEFAULT_AVATAR_ID, 'luffy_strawhat', 'naruto_uzumaki'],
        avatarId: 'luffy_strawhat',
      },
      hostSocket
    );
    expect(created).not.toBeNull();
    expect(created!.state.selectedTowerId).toBe('anime-tower');

    // Cambiar a Naruto (sin override manual) -> actualiza automáticamente a Konoha
    manager.updateSettings(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        selectedTopicId: 'naruto',
      },
      hostSocket
    );
    expect(hostSocket.lastOfType('room:state')?.state.selectedTowerId).toBe('konoha');

    // Unirse un segundo jugador recibe la torre actual ('konoha')
    const joined = manager.joinRoom(
      {
        code: created!.code,
        playerName: 'Invitado',
        accountPlayerId: 'acc_guest',
        unlockedAvatarIds: [DEFAULT_AVATAR_ID, 'goku_saiyan'],
        avatarId: 'goku_saiyan',
      },
      guestSocket
    );
    expect(joined).not.toBeNull();
    expect(joined!.state.selectedTowerId).toBe('konoha');

    // 2. Host elige manualmente Mástil Sunny -> todos los clientes se sincronizan
    const okHostTower = manager.updateSettings(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        selectedTowerId: 'sunny',
      },
      hostSocket
    );
    expect(okHostTower).toBe(true);
    expect(hostSocket.lastOfType('room:state')?.state.selectedTowerId).toBe('sunny');
    expect(guestSocket.lastOfType('room:state')?.state.selectedTowerId).toBe('sunny');

    // 3. Elección manual del host prevalece aunque cambie la temática a Naruto
    manager.updateSettings(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        selectedTopicId: 'naruto',
      },
      hostSocket
    );
    expect(hostSocket.lastOfType('room:state')?.state.selectedTowerId).toBe('sunny');

    // 4. Invitado intenta cambiar torre -> RECHAZADO (HOST_ONLY) y torre intacta
    const guestAttempt = manager.updateSettings(
      {
        code: created!.code,
        playerId: joined!.playerId,
        playerToken: joined!.playerToken,
        selectedTowerId: 'konoha',
      },
      guestSocket
    );
    expect(guestAttempt).toBe(false);
    expect(guestSocket.lastOfType('room:error')?.code).toBe('HOST_ONLY');
    expect(hostSocket.lastOfType('room:state')?.state.selectedTowerId).toBe('sunny');

    // 5. Late joiner recibe directamente 'sunny'
    const lateJoin = manager.joinRoom(
      {
        code: created!.code,
        playerName: 'Tardio',
      },
      lateSocket
    );
    expect(lateJoin?.state.selectedTowerId).toBe('sunny');

    // 6. Al iniciar partida, la torre queda bloqueada e inmutable
    const started = manager.startMatch(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
      },
      hostSocket
    );
    expect(started).toBe(true);
    const postStartAttempt = manager.updateSettings(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        selectedTowerId: 'konoha',
      },
      hostSocket
    );
    expect(postStartAttempt).toBe(false);
    expect(hostSocket.lastOfType('room:error')?.code).toBe('MATCH_IN_PROGRESS');

    // 7. Reconexión conserva exactamente 'sunny' y los avatares de cada jugador
    const rejoinSocket = new MockRoomSocket();
    const rejoined = manager.rejoinRoom(
      {
        code: created!.code,
        playerId: joined!.playerId,
        playerToken: joined!.playerToken,
      },
      rejoinSocket
    );
    expect(rejoined).toBe(true);
    const rejoinState = rejoinSocket.lastOfType('room:joined')?.state;
    expect(rejoinState?.selectedTowerId).toBe('sunny');
    expect(rejoinState?.players.find((p) => p.id === joined!.playerId)?.avatarId).toBe(
      'goku_saiyan'
    );

    manager.dispose();
  });

  it('OwnedAvatarQuickPicker con onlyOwned muestra exclusivamente avatares poseídos sin candados ni bloqueados', () => {
    const ownedIds = [DEFAULT_AVATAR_ID, 'luffy_strawhat', 'naruto_uzumaki'];
    const html = renderToStaticMarkup(
      React.createElement(OwnedAvatarQuickPicker, {
        selectedAvatarId: 'luffy_strawhat',
        unlockedAvatarIds: ownedIds,
        onSelectAvatar: vi.fn(),
        onlyOwned: true,
        testIdPrefix: 'online-lobby-avatar',
      })
    );

    expect(html).toContain('data-only-owned="true"');
    expect(html).toContain('data-testid="online-lobby-avatar-option-classic_climber"');
    expect(html).toContain('data-testid="online-lobby-avatar-option-luffy_strawhat"');
    expect(html).toContain('data-testid="online-lobby-avatar-option-naruto_uzumaki"');

    // Avatares NO poseídos NO deben aparecer en absoluto
    for (const avatar of AVATAR_CATALOG) {
      if (!ownedIds.includes(avatar.id)) {
        expect(html).not.toContain(`online-lobby-avatar-option-${avatar.id}`);
      }
    }
    expect(html).not.toContain('data-unlocked="false"');
    expect(html).not.toContain('Bloqueado');
  });

  it('valida en servidor la propiedad del avatar en room:select-avatar (acepta propios, rechaza no poseídos, invitados y cambios post-inicio)', () => {
    const manager = new RoomManager();
    const hostSocket = new MockRoomSocket();
    const guestSocket = new MockRoomSocket();

    const created = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'Host',
        accountPlayerId: 'acc_1',
        unlockedAvatarIds: [DEFAULT_AVATAR_ID, 'luffy_strawhat'],
        avatarId: DEFAULT_AVATAR_ID,
      },
      hostSocket
    );
    expect(created).not.toBeNull();

    // Cuenta autenticada selecciona avatar que SÍ posee -> permitido y propagado
    const okOwned = manager.selectAvatar(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        avatarId: 'luffy_strawhat',
      },
      hostSocket
    );
    expect(okOwned).toBe(true);
    expect(
      hostSocket
        .lastOfType('room:state')
        ?.state.players.find((p) => p.id === created!.playerId)?.avatarId
    ).toBe('luffy_strawhat');

    // Cuenta autenticada intenta avatar NO poseído -> RECHAZADO (AVATAR_NOT_OWNED) y mantiene el último válido
    const rejectedUnowned = manager.selectAvatar(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        avatarId: 'goku_saiyan',
      },
      hostSocket
    );
    expect(rejectedUnowned).toBe(false);
    expect(hostSocket.lastOfType('room:error')?.code).toBe('AVATAR_NOT_OWNED');

    // Invitado sin cuenta intenta avatar premium -> RECHAZADO y mantiene classic_climber
    const guest = manager.joinRoom(
      {
        code: created!.code,
        playerName: 'Guest',
        accountPlayerId: null,
        avatarId: 'naruto_uzumaki',
      },
      guestSocket
    );
    expect(guest!.state.players.find((p) => p.id === guest!.playerId)?.avatarId).toBe(
      DEFAULT_AVATAR_ID
    );
    const guestSelectPremium = manager.selectAvatar(
      {
        code: created!.code,
        playerId: guest!.playerId,
        playerToken: guest!.playerToken,
        avatarId: 'luffy_strawhat',
      },
      guestSocket
    );
    expect(guestSelectPremium).toBe(false);
    expect(guestSocket.lastOfType('room:error')?.code).toBe('AVATAR_NOT_OWNED');

    // Tras iniciar partida, cambiar avatar queda bloqueado (MATCH_IN_PROGRESS)
    manager.startMatch(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
      },
      hostSocket
    );
    const postStartAvatar = manager.selectAvatar(
      {
        code: created!.code,
        playerId: created!.playerId,
        playerToken: created!.playerToken,
        avatarId: DEFAULT_AVATAR_ID,
      },
      hostSocket
    );
    expect(postStartAvatar).toBe(false);
    expect(hostSocket.lastOfType('room:error')?.code).toBe('MATCH_IN_PROGRESS');

    manager.dispose();
  });

  it('propaga selectedTowerId coherentemente en VersusIntroStage, VersusArenaView y VersusPodiumView', () => {
    const dragonBallTopic = getTopicById('dragon-ball') ?? ALL_TOPICS[0];
    const introState = makeSampleVersusState('intro');
    const arenaState = makeSampleVersusState('round_open');
    const podiumState = makeSampleVersusState('podium');

    const introHtml = renderToStaticMarkup(
      React.createElement(VersusIntroStage, {
        topic: dragonBallTopic,
        towerId: 'konoha',
        players: introState.players,
        localPlayerId: 'p1',
        introEndsAt: introState.introEndsAt,
      })
    );
    expect(introHtml).toContain('data-tower-id="konoha"');

    const arenaHtml = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        topicId: dragonBallTopic.id,
        towerId: 'sunny',
        topicName: dragonBallTopic.name,
        roomCode: 'XYZ789',
        versus: arenaState,
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        privateFeedback: null,
        errorBanner: null,
        isReconnecting: false,
        soundEnabled: true,
        onToggleSound: vi.fn(),
        onOpenSettings: vi.fn(),
        onSubmitAnswer: vi.fn(),
        onSpectateLeave: vi.fn(),
        onLeaveRoom: vi.fn(),
      })
    );
    expect(arenaHtml).toContain('data-tower-id="sunny"');

    const podiumHtml = renderToStaticMarkup(
      React.createElement(VersusPodiumView, {
        topicId: dragonBallTopic.id,
        towerId: 'anime-tower',
        topicName: dragonBallTopic.name,
        roomCode: 'XYZ789',
        versus: podiumState,
        localPlayerId: 'p1',
        soundEnabled: true,
        onToggleSound: vi.fn(),
        onOpenSettings: vi.fn(),
        onVoteRematch: vi.fn(),
        onLeaveRoom: vi.fn(),
      })
    );
    expect(podiumHtml).toContain('data-tower-id="anime-tower"');
  });
});
