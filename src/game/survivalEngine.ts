import {
  ALL_TOPICS,
  CATEGORY_TOPICS,
  FRANCHISE_TOPICS,
} from './catalog';
import { sanitizeTeamName } from './storage';
import type {
  RoulettePoolFilter,
  SurvivalConfig,
  SurvivalPlayerState,
  SurvivalSeatSlot,
  TopicDefinition,
} from './types';

export interface SurvivalSeatStyle {
  slot: SurvivalSeatSlot;
  code: string;
  colorName: string;
  defaultName: string;
  iconName: 'flame' | 'shield' | 'star' | 'leaf';
  panelClass: string;
  btnClass: string;
  textAccentClass: string;
  borderHex: string;
  barBgClass: string;
}

export const SURVIVAL_SEAT_META: Record<SurvivalSeatSlot, SurvivalSeatStyle> = {
  0: {
    slot: 0,
    code: 'J1',
    colorName: 'ROJO',
    defaultName: 'Jugador 1',
    iconName: 'flame',
    panelClass: 'rpg-panel-red',
    btnClass: 'rpg-btn-red',
    textAccentClass: 'text-[#F2ACA6]',
    borderHex: '#D87872',
    barBgClass: 'bg-[#D87872]',
  },
  1: {
    slot: 1,
    code: 'J2',
    colorName: 'AZUL',
    defaultName: 'Jugador 2',
    iconName: 'shield',
    panelClass: 'rpg-panel-blue',
    btnClass: 'rpg-btn-primary',
    textAccentClass: 'text-[#77D8D5]',
    borderHex: '#39B9D0',
    barBgClass: 'bg-[#39B9D0]',
  },
  2: {
    slot: 2,
    code: 'J3',
    colorName: 'ORO',
    defaultName: 'Jugador 3',
    iconName: 'star',
    panelClass: 'rpg-panel-gold',
    btnClass: 'rpg-btn-gold',
    textAccentClass: 'text-[#F0C66A]',
    borderHex: '#F0C66A',
    barBgClass: 'bg-[#F0C66A]',
  },
  3: {
    slot: 3,
    code: 'J4',
    colorName: 'ESMERALDA',
    defaultName: 'Jugador 4',
    iconName: 'leaf',
    panelClass: 'rpg-panel-emerald',
    btnClass: 'rpg-btn-emerald',
    textAccentClass: 'text-[#7FB5A4]',
    borderHex: '#557A70',
    barBgClass: 'bg-[#7FB5A4]',
  },
};

export function createSurvivalPlayers(
  config: SurvivalConfig
): SurvivalPlayerState[] {
  const lives = Math.max(1, Math.min(5, Math.floor(config.initialLives)));
  const slots = ([0, 1, 2, 3] as SurvivalSeatSlot[]).slice(
    0,
    config.playerCount
  );

  const orderedSlots =
    config.orderMode === 'random'
      ? [...slots].sort(() => Math.random() - 0.5)
      : slots;

  return orderedSlots.map((slot) => ({
    id: `survival-p-${slot + 1}`,
    slot,
    name: sanitizeTeamName(
      config.playerNames[slot] ?? '',
      SURVIVAL_SEAT_META[slot].defaultName
    ),
    ...(config.playerAvatars?.[slot]
      ? { avatarId: config.playerAvatars[slot] }
      : {}),
    lives,
    maxLives: lives,
    eliminated: false,
    eliminatedAtOrder: null,
    floorsCleared: 0,
    score: 0,
    fastestSeconds: null,
    towersSurvived: 0,
  }));
}

/**
 * Finds the next living player index strictly after `fromIndex` (wrapping around).
 * Falls back to the sole remaining living player if only one is alive.
 */
export function getNextLivingPlayerIndex(
  players: SurvivalPlayerState[],
  fromIndex: number
): number {
  const n = players.length;
  if (n === 0) return 0;

  for (let step = 1; step <= n; step += 1) {
    const candidateIdx = (fromIndex + step) % n;
    const candidate = players[candidateIdx];
    if (candidate && !candidate.eliminated && candidate.lives > 0) {
      return candidateIdx;
    }
  }
  return fromIndex;
}

export interface SurvivalLifeLossResult {
  players: SurvivalPlayerState[];
  fallenPlayer: SurvivalPlayerState;
  wasEliminated: boolean;
  livingCount: number;
  nextActiveIndex: number;
  winner: SurvivalPlayerState | null;
}

/**
 * Applies a 1-life penalty to `fallenIndex`, records elimination order if lives hit 0,
 * increments `towersSurvived` for all other living players, and computes either the
 * sole winner or the next living player strictly after `fallenIndex`.
 */
export function applySurvivalLifeLoss(
  players: SurvivalPlayerState[],
  fallenIndex: number
): SurvivalLifeLossResult {
  const previousEliminations = players.filter((p) => p.eliminated).length;
  const nextPlayers = players.map((p, idx) => {
    if (idx === fallenIndex) {
      const nextLives = Math.max(0, p.lives - 1);
      const nowEliminated = nextLives === 0;
      return {
        ...p,
        lives: nextLives,
        eliminated: nowEliminated,
        eliminatedAtOrder: nowEliminated ? previousEliminations + 1 : null,
      };
    }
    if (!p.eliminated && p.lives > 0) {
      return {
        ...p,
        towersSurvived: p.towersSurvived + 1,
      };
    }
    return p;
  });

  const fallenPlayer = nextPlayers[fallenIndex];
  const livingPlayers = nextPlayers.filter((p) => !p.eliminated && p.lives > 0);
  const winner = livingPlayers.length === 1 ? livingPlayers[0] : null;
  const nextActiveIndex = getNextLivingPlayerIndex(nextPlayers, fallenIndex);

  return {
    players: nextPlayers,
    fallenPlayer,
    wasEliminated: fallenPlayer.eliminated,
    livingCount: livingPlayers.length,
    nextActiveIndex,
    winner,
  };
}

/**
 * Orders players into the final podium:
 * 1st = surviving winner (highest lives), then eliminated players in REVERSE
 * elimination order (last eliminated = 2nd, first eliminated = last).
 */
export function buildSurvivalPodium(
  players: SurvivalPlayerState[]
): SurvivalPlayerState[] {
  return [...players].sort((a, b) => {
    if (a.eliminated !== b.eliminated) {
      return a.eliminated ? 1 : -1;
    }
    if (!a.eliminated && !b.eliminated) {
      if (b.lives !== a.lives) return b.lives - a.lives;
      if (b.floorsCleared !== a.floorsCleared) {
        return b.floorsCleared - a.floorsCleared;
      }
      return b.score - a.score;
    }
    const orderA = a.eliminatedAtOrder ?? 0;
    const orderB = b.eliminatedAtOrder ?? 0;
    if (orderB !== orderA) return orderB - orderA;
    if (b.floorsCleared !== a.floorsCleared) {
      return b.floorsCleared - a.floorsCleared;
    }
    return b.score - a.score;
  });
}

export function getPoolTopicsByFilter(
  filter: RoulettePoolFilter
): TopicDefinition[] {
  if (filter === 'franchise') return FRANCHISE_TOPICS;
  if (filter === 'category') return CATEGORY_TOPICS;
  return ALL_TOPICS;
}

/**
 * Returns remaining unplayed topics for Survival roulette, guaranteeing previously
 * played towers cannot be re-selected. Only if an extreme marathon exhausts the
 * entire filtered pool does it recycle topics excluding the immediate last topic.
 */
export function getAvailableSurvivalTopics(
  filter: RoulettePoolFilter,
  exhaustedTopicIds: string[],
  lastTopicId?: string
): { topics: TopicDefinition[]; poolRecycled: boolean } {
  const fullPool = getPoolTopicsByFilter(filter);
  const exhaustedSet = new Set(exhaustedTopicIds);
  const unused = fullPool.filter((t) => !exhaustedSet.has(t.id));

  if (unused.length > 0) {
    return { topics: unused, poolRecycled: false };
  }

  // Emergency marathon fallback: unlock pool except the immediate last played tower
  const recycled = lastTopicId
    ? fullPool.filter((t) => t.id !== lastTopicId)
    : fullPool;
  return {
    topics: recycled.length > 0 ? recycled : fullPool,
    poolRecycled: true,
  };
}
