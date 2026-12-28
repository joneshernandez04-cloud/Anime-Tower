import { normalizeTextKey } from '../decimal.ts';
import { EXPANSION_CLASSICS_LORE } from './expansionClassics.ts';
import { EXPANSION_SEINEN_LORE } from './expansionSeinen.ts';
import { EXPANSION_SHONEN_LORE } from './expansionShonen.ts';
import { EXPANSION_SPORTS_LORE } from './expansionSports.ts';
import { FLAGSHIP_A_LORE } from './flagshipA.ts';
import { FLAGSHIP_B_LORE } from './flagshipB.ts';
import { FLAGSHIP_C_LORE } from './flagshipC.ts';
import { POPULAR_EXTRA_LORE } from './popularExtra.ts';
import type { ConcreteDifficulty, LoreCategory, LoreEntry } from './types.ts';

export type { ConcreteDifficulty, LoreCategory, LoreEntry };

export const LORE_CATEGORY_LABELS: Record<LoreCategory, string> = {
  organizacion: 'Organización',
  recompensa: 'Recompensa',
  edad: 'Edad',
  altura: 'Altura',
  tecnica: 'Técnica',
  dorsal: 'Dorsal',
  poder: 'Poder',
  historia: 'Historia',
  record: 'Récord',
};

export interface LoreAnimeSummary {
  name: string;
  count: number;
  aliases: string[];
}

export interface LoreCatalogStats {
  ready: boolean;
  totalQuestions: number;
  totalAnimeIndexed: number;
  byDifficulty: Record<ConcreteDifficulty, number>;
  availableAnimes: LoreAnimeSummary[];
  lastSyncedAt: string | null;
}

export interface PickedLoreQuestion {
  pregunta: string;
  respuesta_exacta: number;
  anime: string;
  explicacion: string;
  dificultadAplicada: ConcreteDifficulty;
  fuente: 'wiki';
  categoriaLore: string;
  sourceUrl: string;
  esMangaAvanzado: boolean;
}

function deduplicateLore(entries: LoreEntry[]): LoreEntry[] {
  const seen = new Set<string>();
  const unique: LoreEntry[] = [];
  for (const entry of entries) {
    const key = normalizeTextKey(`${entry.anime} ${entry.pregunta}`);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(entry);
    }
  }
  return unique;
}

export const ALL_LORE_QUESTIONS: LoreEntry[] = deduplicateLore([
  ...FLAGSHIP_A_LORE,
  ...FLAGSHIP_B_LORE,
  ...FLAGSHIP_C_LORE,
  ...POPULAR_EXTRA_LORE,
  ...EXPANSION_SHONEN_LORE,
  ...EXPANSION_SEINEN_LORE,
  ...EXPANSION_SPORTS_LORE,
  ...EXPANSION_CLASSICS_LORE,
]);

function buildAvailableAnimesSummary(entries: LoreEntry[]): LoreAnimeSummary[] {
  const map = new Map<string, { name: string; count: number; aliasSet: Set<string> }>();
  for (const entry of entries) {
    const key = normalizeTextKey(entry.anime);
    let record = map.get(key);
    if (!record) {
      record = { name: entry.anime, count: 0, aliasSet: new Set<string>() };
      map.set(key, record);
    }
    record.count += 1;
    for (const alias of entry.aliases) {
      record.aliasSet.add(alias);
    }
  }
  return Array.from(map.values()).map((r) => ({
    name: r.name,
    count: r.count,
    aliases: Array.from(r.aliasSet),
  }));
}

export const AVAILABLE_LORE_ANIMES: LoreAnimeSummary[] =
  buildAvailableAnimesSummary(ALL_LORE_QUESTIONS);

export function getLoreCatalogStats(): LoreCatalogStats {
  const byDifficulty: Record<ConcreteDifficulty, number> = {
    facil: 0,
    medio: 0,
    dificil: 0,
  };
  for (const entry of ALL_LORE_QUESTIONS) {
    byDifficulty[entry.dificultad] += 1;
  }
  return {
    ready: true,
    totalQuestions: ALL_LORE_QUESTIONS.length,
    totalAnimeIndexed: AVAILABLE_LORE_ANIMES.length,
    byDifficulty,
    availableAnimes: AVAILABLE_LORE_ANIMES,
    lastSyncedAt: null,
  };
}

function matchesAnimeFilter(entry: LoreEntry, filterTerms: string[]): boolean {
  const entryKeys = [
    normalizeTextKey(entry.anime),
    ...entry.aliases.map((alias) => normalizeTextKey(alias)),
  ].filter(Boolean);

  for (const rawTerm of filterTerms) {
    const term = normalizeTextKey(rawTerm);
    if (!term) continue;
    for (const key of entryKeys) {
      if (key === term) return true;
      if (term.length >= 3 && (key.includes(term) || term.includes(key))) {
        return true;
      }
    }
  }
  return false;
}

export function hasLoreCoverageForFilters(animes: string[]): boolean {
  if (animes.length === 0) return true;
  return ALL_LORE_QUESTIONS.some((entry) => matchesAnimeFilter(entry, animes));
}

export function pickLoreQuestion(
  dificultad: ConcreteDifficulty,
  animes: string[],
  historial: string[],
  lastCategory?: string,
): PickedLoreQuestion | null {
  const normalizedHistory = new Set<string>();
  for (const item of historial) {
    normalizedHistory.add(normalizeTextKey(item));
    const withoutPrefix = item.replace(/^\[[^\]]+\]\s*/, '');
    normalizedHistory.add(normalizeTextKey(withoutPrefix));
  }

  // Evitar repetir los últimos 2 animes jugados para mayor variedad
  const recentAnimes = new Set(
    historial
      .slice(-2)
      .map((item) => {
        const match = /^\[([^\]]+)\]/.exec(item);
        return match ? normalizeTextKey(match[1]) : '';
      })
      .filter(Boolean),
  );

  const normalizedLastCategory = lastCategory ? normalizeTextKey(lastCategory) : '';

  const filteredByAnime =
    animes.length > 0
      ? ALL_LORE_QUESTIONS.filter((entry) => matchesAnimeFilter(entry, animes))
      : ALL_LORE_QUESTIONS;

  if (filteredByAnime.length === 0) {
    return null;
  }

  const unused = filteredByAnime.filter((entry) => {
    const qKey = normalizeTextKey(entry.pregunta);
    const fullKey = normalizeTextKey(`[${entry.anime}] ${entry.pregunta}`);
    return !normalizedHistory.has(qKey) && !normalizedHistory.has(fullKey);
  });

  if (unused.length === 0) {
    return null;
  }

  // 1. Priorizar dificultad exacta solicitada
  let candidates = unused.filter((entry) => entry.dificultad === dificultad);
  if (candidates.length === 0) {
    // Solo flexibilizar dificultad si se agotaron las de ese nivel en el filtro actual
    candidates = unused;
  }

  // 2. Evitar repetir los últimos 2 animes
  const variedByAnime = candidates.filter(
    (entry) => !recentAnimes.has(normalizeTextKey(entry.anime)),
  );
  if (variedByAnime.length > 0) {
    candidates = variedByAnime;
  }

  // 3. Evitar repetir la misma categoría de lore consecutivamente
  if (normalizedLastCategory) {
    const variedByCategory = candidates.filter((entry) => {
      const catKey = normalizeTextKey(entry.categoria);
      const labelKey = normalizeTextKey(LORE_CATEGORY_LABELS[entry.categoria]);
      return catKey !== normalizedLastCategory && labelKey !== normalizedLastCategory;
    });
    if (variedByCategory.length > 0) {
      candidates = variedByCategory;
    }
  }

  const picked = candidates[Math.floor(Math.random() * candidates.length)];

  return {
    pregunta: picked.pregunta,
    respuesta_exacta: picked.respuesta_exacta,
    anime: picked.anime,
    explicacion: picked.explicacion,
    dificultadAplicada: picked.dificultad,
    fuente: 'wiki',
    categoriaLore: LORE_CATEGORY_LABELS[picked.categoria],
    sourceUrl: picked.wikiUrl,
    esMangaAvanzado: Boolean(picked.esMangaAvanzado),
  };
}
