/**
 * Cliente AniList restringido exclusivamente para Capitán Otaku Online.
 * - Solo animes populares (segmento `top`: pág. 1 de TV/series top 50 + top 30 películas).
 * - Solo los 4 tipos aprobados: `episodes`, `premiere_year`, `end_year`, `movie_duration`.
 * - Sin Gemini, sin IA, sin character_age, anilist_score, manga_chapters ni manga_volumes.
 * - Caché en memoria con TTL de 6 horas y fallback seguro ante errores o rate limits.
 */

import { normalizeTextKey, parseCanonicalDecimal } from './decimal.ts';

export type ApprovedAniListQuestionKind =
  | 'episodes'
  | 'premiere_year'
  | 'end_year'
  | 'movie_duration';

export interface AniListRawQuestion {
  readonly stableId: string;
  readonly questionKind: ApprovedAniListQuestionKind;
  readonly prompt: string;
  readonly exactAnswerCanonical: string;
  readonly exactAnswerScaled: bigint;
  readonly anime: string;
  readonly explanation: string;
  readonly sourceUrl: string;
}

export interface AniListMediaNode {
  id: number;
  siteUrl?: string | null;
  format?: string | null;
  status?: string | null;
  title?: {
    romaji?: string | null;
    english?: string | null;
  } | null;
  episodes?: number | null;
  duration?: number | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null; month?: number | null } | null;
  endDate?: { year?: number | null } | null;
  studios?: {
    nodes?: Array<{ name?: string | null }> | null;
  } | null;
}

interface AniListPageResponse {
  data?: {
    Page?: {
      media?: AniListMediaNode[];
    };
  };
  errors?: Array<{ message?: string }>;
}

export type AniListFetcher = (
  query: string,
  variables: Record<string, string | number | undefined>
) => Promise<AniListMediaNode[]>;

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const ANILIST_TIMEOUT_MS = 9_000;
export const ANILIST_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas

const MEDIA_FIELDS_FRAGMENT = `
  id
  siteUrl
  format
  status
  title {
    romaji
    english
  }
  episodes
  duration
  seasonYear
  startDate {
    year
    month
  }
  endDate {
    year
  }
  studios(isMain: true) {
    nodes {
      name
    }
  }
`;

export const ANILIST_TOP_POPULAR_QUERY = `
  query ($page: Int, $perPage: Int, $format: MediaFormat) {
    Page(page: $page, perPage: $perPage) {
      media(
        type: ANIME
        format: $format
        sort: POPULARITY_DESC
        isAdult: false
      ) {
        ${MEDIA_FIELDS_FRAGMENT}
      }
    }
  }
`;

function getSafeAniListUrl(id: number, rawUrl?: string | null): string {
  if (rawUrl && /^https:\/\/anilist\.co\/anime\/\d+/.test(rawUrl)) {
    return rawUrl;
  }
  return `https://anilist.co/anime/${id}`;
}

function getDisplayTitle(
  title?: { romaji?: string | null; english?: string | null } | null
): string {
  const english = title?.english?.trim();
  const romaji = title?.romaji?.trim();
  return english || romaji || 'Anime';
}

function pushValidQuestion(
  results: AniListRawQuestion[],
  params: {
    mediaId: number;
    kind: ApprovedAniListQuestionKind;
    numericValue: number;
    prompt: string;
    anime: string;
    explanation: string;
    sourceUrl: string;
  }
): void {
  const parsed = parseCanonicalDecimal(params.numericValue);
  if (!parsed.ok) return;
  results.push({
    stableId: `anilist:${params.mediaId}:${params.kind}`,
    questionKind: params.kind,
    prompt: params.prompt,
    exactAnswerCanonical: parsed.value.canonical,
    exactAnswerScaled: parsed.value.scaled,
    anime: params.anime,
    explanation: params.explanation,
    sourceUrl: params.sourceUrl,
  });
}

export function extractApprovedAniListQuestions(
  media: AniListMediaNode
): AniListRawQuestion[] {
  const results: AniListRawQuestion[] = [];
  const animeTitle = getDisplayTitle(media.title);
  if (!animeTitle || animeTitle.length < 2) return results;

  const anilistUrl = getSafeAniListUrl(media.id, media.siteUrl);
  const mainStudio = media.studios?.nodes?.[0]?.name?.trim();
  const studioNote = mainStudio ? ` producida por ${mainStudio}` : '';
  const startYear = media.startDate?.year ?? media.seasonYear ?? null;
  const endYear = media.endDate?.year ?? null;

  // 1. episodes — series/OVAs finalizadas (no películas, >= 6 episodios)
  if (
    media.status === 'FINISHED' &&
    media.format !== 'MOVIE' &&
    typeof media.episodes === 'number' &&
    media.episodes >= 6
  ) {
    pushValidQuestion(results, {
      mediaId: media.id,
      kind: 'episodes',
      numericValue: media.episodes,
      prompt: `¿Cuántos episodios en total tiene "${animeTitle}"?`,
      anime: animeTitle,
      explanation: `Según AniList, "${animeTitle}"${studioNote} finalizó su emisión con exactamente ${media.episodes} episodios.`,
      sourceUrl: anilistUrl,
    });
  }

  // 2. premiere_year — año oficial de estreno en Japón (1970..2026)
  if (typeof startYear === 'number' && startYear >= 1970 && startYear <= 2026) {
    const formatLabel = media.format === 'MOVIE' ? 'la película' : 'el anime';
    pushValidQuestion(results, {
      mediaId: media.id,
      kind: 'premiere_year',
      numericValue: startYear,
      prompt: `¿En qué año se estrenó oficialmente en Japón ${formatLabel} "${animeTitle}"?`,
      anime: animeTitle,
      explanation: `El estreno oficial de "${animeTitle}"${studioNote} tuvo lugar en ${startYear} según la base de datos de AniList.`,
      sourceUrl: anilistUrl,
    });
  }

  // 3. end_year — año de finalización en series emitidas durante >= 2 años
  if (
    media.status === 'FINISHED' &&
    typeof startYear === 'number' &&
    typeof endYear === 'number' &&
    endYear - startYear >= 2
  ) {
    pushValidQuestion(results, {
      mediaId: media.id,
      kind: 'end_year',
      numericValue: endYear,
      prompt: `¿En qué año terminó la emisión original de "${animeTitle}" en Japón?`,
      anime: animeTitle,
      explanation: `"${animeTitle}" se emitió desde ${startYear} hasta su episodio final en ${endYear}.`,
      sourceUrl: anilistUrl,
    });
  }

  // 4. movie_duration — duración en minutos de películas (50..240 min)
  if (
    media.format === 'MOVIE' &&
    typeof media.duration === 'number' &&
    media.duration >= 50 &&
    media.duration <= 240
  ) {
    pushValidQuestion(results, {
      mediaId: media.id,
      kind: 'movie_duration',
      numericValue: media.duration,
      prompt: `¿Cuántos minutos dura la película de anime "${animeTitle}"?`,
      anime: animeTitle,
      explanation: `"${animeTitle}"${studioNote} tiene una duración oficial registrada de ${media.duration} minutos en AniList.`,
      sourceUrl: anilistUrl,
    });
  }

  return results;
}

export async function defaultAniListFetcher(
  query: string,
  variables: Record<string, string | number | undefined>
): Promise<AniListMediaNode[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ANILIST_TIMEOUT_MS);

  try {
    const response = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`ANILIST_HTTP_${response.status}`);
    }

    const payload = (await response.json()) as AniListPageResponse;
    if (payload.errors && payload.errors.length > 0 && !payload.data?.Page?.media) {
      throw new Error(payload.errors[0].message || 'ANILIST_GRAPHQL_ERROR');
    }

    return payload.data?.Page?.media ?? [];
  } finally {
    clearTimeout(timeout);
  }
}

export interface AniListTopCatalogCache {
  readonly questions: readonly AniListRawQuestion[];
  readonly animeCount: number;
  readonly syncedAt: number;
}

export class CapitanOtakuAniListClient {
  private readonly fetcher: AniListFetcher;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;
  private cache: AniListTopCatalogCache | null = null;
  private pending: Promise<AniListTopCatalogCache> | null = null;

  constructor(options?: {
    fetcher?: AniListFetcher;
    cacheTtlMs?: number;
    now?: () => number;
  }) {
    this.fetcher = options?.fetcher ?? defaultAniListFetcher;
    this.cacheTtlMs = options?.cacheTtlMs ?? ANILIST_CACHE_TTL_MS;
    this.now = options?.now ?? (() => Date.now());
  }

  public async getTopPopularQuestions(options?: {
    forceRefresh?: boolean;
  }): Promise<AniListTopCatalogCache> {
    const currentNow = this.now();
    if (
      !options?.forceRefresh &&
      this.cache &&
      currentNow - this.cache.syncedAt < this.cacheTtlMs
    ) {
      return this.cache;
    }

    if (this.pending && !options?.forceRefresh) {
      return this.pending;
    }

    this.pending = (async () => {
      // Solo segmento `top`: pág. 1 (50 más populares) + pág. 1 películas (top 30)
      const settled = await Promise.allSettled([
        this.fetcher(ANILIST_TOP_POPULAR_QUERY, { page: 1, perPage: 50 }),
        this.fetcher(ANILIST_TOP_POPULAR_QUERY, {
          page: 1,
          perPage: 30,
          format: 'MOVIE',
        }),
      ]);

      const seenMediaIds = new Set<number>();
      const seenPromptKeys = new Set<string>();
      const uniqueQuestions: AniListRawQuestion[] = [];

      for (const result of settled) {
        if (result.status !== 'fulfilled') continue;
        for (const node of result.value) {
          if (!node || typeof node.id !== 'number' || seenMediaIds.has(node.id)) {
            continue;
          }
          seenMediaIds.add(node.id);
          for (const q of extractApprovedAniListQuestions(node)) {
            const promptKey = normalizeTextKey(q.prompt);
            if (!seenPromptKeys.has(promptKey)) {
              seenPromptKeys.add(promptKey);
              uniqueQuestions.push(Object.freeze(q));
            }
          }
        }
      }

      const snapshot: AniListTopCatalogCache = Object.freeze({
        questions: Object.freeze(uniqueQuestions),
        animeCount: seenMediaIds.size,
        syncedAt: this.now(),
      });

      if (uniqueQuestions.length > 0) {
        this.cache = snapshot;
      }

      return snapshot;
    })();

    try {
      return await this.pending;
    } finally {
      this.pending = null;
    }
  }
}
