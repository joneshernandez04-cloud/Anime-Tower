/**
 * Proveedor oficial de preguntas para Capitán Otaku Online.
 * - Fuente principal (80% ponderado): Catálogo Wiki Lore (590 preguntas, 50 animes, incluye esMangaAvanzado).
 * - Fuente complementaria (20% ponderado): AniList popular (`top`, 4 tipos aprobados).
 * - Fallback automático al 100% Wiki Lore si AniList falla o no devuelve datos válidos.
 * - Precisión decimal exacta (cadenas canónicas + BigInt escalado 10^6), sin redondeo ni truncamiento.
 * - Cero dependencias de Gemini o generación mediante IA.
 * - Secuencias congeladas (inmutables) para que no cambien durante una partida.
 */

import crypto from 'node:crypto';
import {
  CapitanOtakuAniListClient,
  type ApprovedAniListQuestionKind,
} from './capitanOtaku/anilistClient.ts';
import { normalizeTextKey, parseCanonicalDecimal } from './capitanOtaku/decimal.ts';
import {
  ALL_LORE_QUESTIONS,
  LORE_CATEGORY_LABELS,
  type LoreEntry,
} from './capitanOtaku/lore/index.ts';

export type CapitanOtakuQuestionSource = 'wiki' | 'anilist';

export const WIKI_SELECTION_WEIGHT = 0.8;
export const DEFAULT_MATCH_ROUNDS = 7;

/**
 * Pregunta congelada de uso exclusivo en servidor.
 * Contiene `exactAnswerCanonical`, `exactAnswerScaled` y `explanation`,
 * que NUNCA deben enviarse al cliente antes de `round_reveal`.
 */
export interface CapitanOtakuPreparedQuestion {
  readonly questionId: string;
  readonly prompt: string;
  readonly anime: string;
  readonly exactAnswerCanonical: string;
  readonly exactAnswerScaled: bigint;
  readonly explanation: string;
  readonly source: CapitanOtakuQuestionSource;
  readonly categoryLabel: string;
  readonly sourceUrl: string;
  readonly isAdvancedManga: boolean;
  readonly anilistKind?: ApprovedAniListQuestionKind;
}

/**
 * Proyección pública segura para enviar al cliente durante `betting`.
 * Excluye respuesta exacta, explicación y URL de origen.
 */
export interface CapitanOtakuPublicQuestion {
  readonly questionId: string;
  readonly prompt: string;
  readonly anime: string;
  readonly source: CapitanOtakuQuestionSource;
  readonly categoryLabel: string;
}

export interface InvalidLoreRecordReport {
  readonly index: number;
  readonly anime: string;
  readonly prompt: string;
  readonly rawAnswer: unknown;
  readonly reason: string;
}

export interface ValidatedWikiCatalog {
  readonly validQuestions: readonly CapitanOtakuPreparedQuestion[];
  readonly invalidRecords: readonly InvalidLoreRecordReport[];
  readonly totalInputCount: number;
  readonly advancedMangaCount: number;
}

export interface CapitanOtakuCatalogSummary {
  readonly wikiValidCount: number;
  readonly wikiInvalidCount: number;
  readonly wikiAdvancedMangaCount: number;
  readonly anilistValidCount: number;
  readonly anilistByKind: Readonly<Record<ApprovedAniListQuestionKind, number>>;
}

export function buildStableLoreQuestionId(entry: LoreEntry): string {
  const digest = crypto
    .createHash('sha1')
    .update(`${normalizeTextKey(entry.anime)}::${normalizeTextKey(entry.pregunta)}`)
    .digest('hex')
    .slice(0, 12);
  return `wiki:${normalizeTextKey(entry.anime).replace(/\s+/g, '-')}:${digest}`;
}

export function validateAndBuildWikiCatalog(
  entries: readonly LoreEntry[] = ALL_LORE_QUESTIONS
): ValidatedWikiCatalog {
  const validQuestions: CapitanOtakuPreparedQuestion[] = [];
  const invalidRecords: InvalidLoreRecordReport[] = [];
  let advancedMangaCount = 0;

  entries.forEach((entry, index) => {
    const parsed = parseCanonicalDecimal(entry.respuesta_exacta);
    if (!parsed.ok) {
      invalidRecords.push(
        Object.freeze({
          index,
          anime: entry.anime,
          prompt: entry.pregunta,
          rawAnswer: entry.respuesta_exacta,
          reason: parsed.reason,
        })
      );
      return;
    }

    if (entry.esMangaAvanzado) {
      advancedMangaCount += 1;
    }

    validQuestions.push(
      Object.freeze({
        questionId: buildStableLoreQuestionId(entry),
        prompt: entry.pregunta,
        anime: entry.anime,
        exactAnswerCanonical: parsed.value.canonical,
        exactAnswerScaled: parsed.value.scaled,
        explanation: entry.explicacion,
        source: 'wiki' as const,
        categoryLabel: LORE_CATEGORY_LABELS[entry.categoria],
        sourceUrl: entry.wikiUrl,
        isAdvancedManga: Boolean(entry.esMangaAvanzado),
      })
    );
  });

  return Object.freeze({
    validQuestions: Object.freeze(validQuestions),
    invalidRecords: Object.freeze(invalidRecords),
    totalInputCount: entries.length,
    advancedMangaCount,
  });
}

const ANILIST_KIND_LABELS: Readonly<Record<ApprovedAniListQuestionKind, string>> = {
  episodes: 'Episodios',
  premiere_year: 'Año de estreno',
  end_year: 'Año de cierre',
  movie_duration: 'Duración',
};

export function toPublicCapitanOtakuQuestion(
  prepared: CapitanOtakuPreparedQuestion
): CapitanOtakuPublicQuestion {
  return Object.freeze({
    questionId: prepared.questionId,
    prompt: prepared.prompt,
    anime: prepared.anime,
    source: prepared.source,
    categoryLabel: prepared.categoryLabel,
  });
}

function pickFromPool(
  pool: readonly CapitanOtakuPreparedQuestion[],
  usedKeys: ReadonlySet<string>,
  recentAnimes: readonly string[],
  lastCategory: string | null,
  random: () => number
): CapitanOtakuPreparedQuestion | null {
  const unused = pool.filter((q) => {
    const key = normalizeTextKey(`${q.anime} ${q.prompt}`);
    return !usedKeys.has(key) && !usedKeys.has(q.questionId);
  });
  if (unused.length === 0) return null;

  const recentSet = new Set(recentAnimes.slice(-2).map(normalizeTextKey));
  const variedByAnime = unused.filter((q) => !recentSet.has(normalizeTextKey(q.anime)));
  let candidates = variedByAnime.length > 0 ? variedByAnime : unused;

  if (lastCategory) {
    const normLast = normalizeTextKey(lastCategory);
    const variedByCat = candidates.filter(
      (q) => normalizeTextKey(q.categoryLabel) !== normLast
    );
    if (variedByCat.length > 0) {
      candidates = variedByCat;
    }
  }

  const idx = Math.min(
    candidates.length - 1,
    Math.max(0, Math.floor(random() * candidates.length))
  );
  return candidates[idx];
}

export interface CapitanOtakuQuestionProviderOptions {
  readonly loreEntries?: readonly LoreEntry[];
  readonly anilistClient?: CapitanOtakuAniListClient | null;
  readonly wikiWeight?: number;
  readonly random?: () => number;
}

export class CapitanOtakuQuestionProvider {
  public readonly wikiCatalog: ValidatedWikiCatalog;
  private readonly anilistClient: CapitanOtakuAniListClient | null;
  private readonly wikiWeight: number;
  private readonly random: () => number;

  constructor(options?: CapitanOtakuQuestionProviderOptions) {
    this.wikiCatalog = validateAndBuildWikiCatalog(
      options?.loreEntries ?? ALL_LORE_QUESTIONS
    );
    this.anilistClient =
      options?.anilistClient === undefined
        ? new CapitanOtakuAniListClient()
        : options.anilistClient;
    this.wikiWeight =
      typeof options?.wikiWeight === 'number' &&
      options.wikiWeight >= 0 &&
      options.wikiWeight <= 1
        ? options.wikiWeight
        : WIKI_SELECTION_WEIGHT;
    this.random = options?.random ?? Math.random;
  }

  private async loadAniListPool(): Promise<readonly CapitanOtakuPreparedQuestion[]> {
    if (!this.anilistClient) return [];
    try {
      const snapshot = await this.anilistClient.getTopPopularQuestions();
      const mapped: CapitanOtakuPreparedQuestion[] = [];
      for (const raw of snapshot.questions) {
        mapped.push(
          Object.freeze({
            questionId: raw.stableId,
            prompt: raw.prompt,
            anime: raw.anime,
            exactAnswerCanonical: raw.exactAnswerCanonical,
            exactAnswerScaled: raw.exactAnswerScaled,
            explanation: raw.explanation,
            source: 'anilist' as const,
            categoryLabel: ANILIST_KIND_LABELS[raw.questionKind],
            sourceUrl: raw.sourceUrl,
            isAdvancedManga: false,
            anilistKind: raw.questionKind,
          })
        );
      }
      return mapped;
    } catch {
      // Fallback silencioso a 100% Wiki Lore
      return [];
    }
  }

  public async getCatalogSummary(): Promise<CapitanOtakuCatalogSummary> {
    const anilistPool = await this.loadAniListPool();
    const anilistByKind: Record<ApprovedAniListQuestionKind, number> = {
      episodes: 0,
      premiere_year: 0,
      end_year: 0,
      movie_duration: 0,
    };
    for (const q of anilistPool) {
      if (q.anilistKind) {
        anilistByKind[q.anilistKind] += 1;
      }
    }

    return Object.freeze({
      wikiValidCount: this.wikiCatalog.validQuestions.length,
      wikiInvalidCount: this.wikiCatalog.invalidRecords.length,
      wikiAdvancedMangaCount: this.wikiCatalog.advancedMangaCount,
      anilistValidCount: anilistPool.length,
      anilistByKind: Object.freeze(anilistByKind),
    });
  }

  /**
   * Prepara y congela una secuencia inmutable de preguntas para una partida.
   * Garantiza: cero duplicados en la secuencia, ponderación 80/20 (Wiki/AniList)
   * y fallback automático a Wiki Lore cuando AniList no está disponible.
   */
  public async prepareMatchSequence(options?: {
    count?: number;
    excludeKeys?: readonly string[];
  }): Promise<readonly CapitanOtakuPreparedQuestion[]> {
    const targetCount = Math.max(1, Math.floor(options?.count ?? DEFAULT_MATCH_ROUNDS));
    const wikiPool = this.wikiCatalog.validQuestions;
    const anilistPool = await this.loadAniListPool();

    const usedKeys = new Set<string>();
    if (options?.excludeKeys) {
      for (const k of options.excludeKeys) {
        usedKeys.add(k);
        usedKeys.add(normalizeTextKey(k));
      }
    }

    const sequence: CapitanOtakuPreparedQuestion[] = [];
    const recentAnimes: string[] = [];
    let lastCategory: string | null = null;

    for (let i = 0; i < targetCount; i++) {
      const roll = this.random();
      const preferAniList = anilistPool.length > 0 && roll >= this.wikiWeight;

      let picked: CapitanOtakuPreparedQuestion | null = null;
      if (preferAniList) {
        picked = pickFromPool(anilistPool, usedKeys, recentAnimes, lastCategory, this.random);
      }
      if (!picked) {
        picked = pickFromPool(wikiPool, usedKeys, recentAnimes, lastCategory, this.random);
      }
      if (!picked && anilistPool.length > 0) {
        picked = pickFromPool(anilistPool, usedKeys, recentAnimes, lastCategory, this.random);
      }
      if (!picked) {
        break;
      }

      // Clonar y congelar para aislar la secuencia de cualquier cambio posterior
      const frozen = Object.freeze({ ...picked });
      sequence.push(frozen);
      usedKeys.add(frozen.questionId);
      usedKeys.add(normalizeTextKey(`${frozen.anime} ${frozen.prompt}`));
      recentAnimes.push(frozen.anime);
      lastCategory = frozen.categoryLabel;
    }

    return Object.freeze(sequence);
  }
}
