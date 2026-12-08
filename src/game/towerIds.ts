/**
 * Shared pure-TypeScript tower identifiers & default topic->tower mapping.
 * Safe for both browser (Vite) and Node.js server (Express/WS) imports.
 */

export type TowerId = 'anime-tower' | 'konoha' | 'sunny';

export const AVAILABLE_TOWER_IDS: readonly TowerId[] = [
  'anime-tower',
  'konoha',
  'sunny',
] as const;

export const DEFAULT_GENERAL_TOWER_ID: TowerId = 'anime-tower';

/** Topics that currently have their own dedicated complete Diorama V2 tower */
export const TOPIC_COMPLETE_TOWER_MAP: Readonly<Record<string, TowerId>> = {
  naruto: 'konoha',
  'one-piece': 'sunny',
};

export function isValidTowerId(value: unknown): value is TowerId {
  return (
    typeof value === 'string' &&
    (AVAILABLE_TOWER_IDS as readonly string[]).includes(value)
  );
}

/**
 * Resolves the default tower for any topic:
 * - Dedicated complete tower when available (naruto -> konoha, one-piece -> sunny)
 * - Automatic fallback to 'anime-tower' for all other topics
 */
export function getDefaultTowerIdForTopic(topicId: string): TowerId {
  return TOPIC_COMPLETE_TOWER_MAP[topicId] ?? DEFAULT_GENERAL_TOWER_ID;
}
