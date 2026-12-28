import { describe, expect, it, vi } from 'vitest';
import {
  CapitanOtakuAniListClient,
  extractApprovedAniListQuestions,
  type AniListMediaNode,
} from '../src/server/capitanOtaku/anilistClient';
import {
  compareScaledDecimals,
  doesBidSurvive,
  parseCanonicalDecimal,
} from '../src/server/capitanOtaku/decimal';
import { ALL_LORE_QUESTIONS, type LoreEntry } from '../src/server/capitanOtaku/lore/index';
import {
  CapitanOtakuQuestionProvider,
  toPublicCapitanOtakuQuestion,
  validateAndBuildWikiCatalog,
} from '../src/server/capitanOtakuQuestionProvider';

const MOCK_ANILIST_SERIES: AniListMediaNode[] = [
  {
    id: 16498,
    siteUrl: 'https://anilist.co/anime/16498',
    format: 'TV',
    status: 'FINISHED',
    title: { english: 'Attack on Titan', romaji: 'Shingeki no Kyojin' },
    episodes: 25,
    duration: 24,
    startDate: { year: 2013, month: 4 },
    endDate: { year: 2013 },
    studios: { nodes: [{ name: 'WIT STUDIO' }] },
  },
  {
    id: 20,
    siteUrl: 'https://anilist.co/anime/20',
    format: 'TV',
    status: 'FINISHED',
    title: { english: 'Naruto', romaji: 'Naruto' },
    episodes: 220,
    duration: 23,
    startDate: { year: 2002, month: 10 },
    endDate: { year: 2007 },
    studios: { nodes: [{ name: 'Studio Pierrot' }] },
  },
];

const MOCK_ANILIST_MOVIES: AniListMediaNode[] = [
  {
    id: 199,
    siteUrl: 'https://anilist.co/anime/199',
    format: 'MOVIE',
    status: 'FINISHED',
    title: { english: 'Spirited Away', romaji: 'Sen to Chihiro no Kamikakushi' },
    episodes: 1,
    duration: 125,
    startDate: { year: 2001, month: 7 },
    endDate: { year: 2001 },
    studios: { nodes: [{ name: 'Studio Ghibli' }] },
  },
];

function createSequenceRandom(values: number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx += 1;
    return val;
  };
}

describe('CapitanOtaku decimal precision', () => {
  it('conserva valores decimales exactos sin redondeo ni truncamiento', () => {
    for (const expected of ['0.2', '1.048596', '5.5', '9.8', '189.2', '10000000000']) {
      const parsed = parseCanonicalDecimal(expected);
      expect(parsed.ok, `Expected ${expected} to parse`).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.value.canonical).toBe(expected);
    }

    const a = parseCanonicalDecimal('0.2');
    const b = parseCanonicalDecimal(0.2);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(compareScaledDecimals(a.value.scaled, b.value.scaled)).toBe(0);
      expect(doesBidSurvive(a.value.scaled, b.value.scaled)).toBe(true);
    }

    const d1 = parseCanonicalDecimal('1.048596');
    const d2 = parseCanonicalDecimal(1.048596);
    expect(d1.ok && d2.ok).toBe(true);
    if (d1.ok && d2.ok) {
      expect(d1.value.canonical).toBe('1.048596');
      expect(doesBidSurvive(d1.value.scaled, d2.value.scaled)).toBe(true);
    }

    const s55 = parseCanonicalDecimal('5.5');
    const s54 = parseCanonicalDecimal('5.4');
    expect(s55.ok && s54.ok).toBe(true);
    if (s55.ok && s54.ok) {
      expect(doesBidSurvive(s55.value.scaled, s54.value.scaled)).toBe(false);
      expect(doesBidSurvive(s54.value.scaled, s55.value.scaled)).toBe(true);
    }
  });

  it('rechaza valores inválidos (>6 decimales, <=0, no finitos, >MAX_SAFE_INTEGER)', () => {
    expect(parseCanonicalDecimal('0').ok).toBe(false);
    expect(parseCanonicalDecimal(-5).ok).toBe(false);
    expect(parseCanonicalDecimal('1.1234567').ok).toBe(false);
    expect(parseCanonicalDecimal(Number.NaN).ok).toBe(false);
    expect(parseCanonicalDecimal(Number.POSITIVE_INFINITY).ok).toBe(false);
    expect(parseCanonicalDecimal('9007199254740992').ok).toBe(false); // MAX_SAFE_INTEGER + 1
    expect(parseCanonicalDecimal('abc').ok).toBe(false);
  });
});

describe('CapitanOtakuQuestionProvider — Wiki Lore + AniList (sin IA)', () => {
  it('carga exactamente las 590 preguntas válidas de Wiki Lore incluyendo las 54 de esMangaAvanzado', () => {
    const catalog = validateAndBuildWikiCatalog(ALL_LORE_QUESTIONS);
    expect(catalog.totalInputCount).toBe(590);
    expect(catalog.validQuestions).toHaveLength(590);
    expect(catalog.invalidRecords).toHaveLength(0);
    expect(catalog.advancedMangaCount).toBe(54);

    // Verificar conservación exacta de los valores decimales críticos del catálogo
    const canonicalAnswers = new Set(
      catalog.validQuestions.map((q) => q.exactAnswerCanonical)
    );
    for (const critical of ['0.2', '1.048596', '5.5', '9.8', '189.2']) {
      expect(canonicalAnswers.has(critical), `Missing ${critical} in Wiki Lore`).toBe(
        true
      );
    }

    // Verificar metadatos conservados y proyección pública sin respuesta exacta
    for (const q of catalog.validQuestions.slice(0, 10)) {
      expect(q.questionId.startsWith('wiki:')).toBe(true);
      expect(q.source).toBe('wiki');
      expect(q.sourceUrl).toMatch(/^https:\/\//);
      const pub = toPublicCapitanOtakuQuestion(q) as unknown as Record<string, unknown>;
      expect(pub.exactAnswerCanonical).toBeUndefined();
      expect(pub.exactAnswerScaled).toBeUndefined();
      expect(pub.explanation).toBeUndefined();
      expect(pub.sourceUrl).toBeUndefined();
    }
  });

  it('identifica y reporta registros inválidos de Wiki Lore sin corregirlos silenciosamente', () => {
    const badEntries: LoreEntry[] = [
      {
        pregunta: 'Pregunta inválida negativa',
        respuesta_exacta: -10,
        anime: 'Test',
        aliases: [],
        explicacion: 'N/A',
        dificultad: 'facil',
        categoria: 'historia',
        wikiUrl: 'https://example.fandom.com/wiki/Test',
      },
      {
        pregunta: 'Pregunta inválida demasiados decimales',
        respuesta_exacta: 1.1234567,
        anime: 'Test',
        aliases: [],
        explicacion: 'N/A',
        dificultad: 'medio',
        categoria: 'historia',
        wikiUrl: 'https://example.fandom.com/wiki/Test',
      },
      ALL_LORE_QUESTIONS[0],
    ];
    const catalog = validateAndBuildWikiCatalog(badEntries);
    expect(catalog.validQuestions).toHaveLength(1);
    expect(catalog.invalidRecords).toHaveLength(2);
    expect(catalog.invalidRecords[0].reason).toBe('NON_POSITIVE');
    expect(catalog.invalidRecords[1].reason).toBe('TOO_MANY_DECIMALS');
  });

  it('extrae únicamente los 4 tipos aprobados de AniList (sin age, score ni manga)', () => {
    const extracted = [
      ...extractApprovedAniListQuestions(MOCK_ANILIST_SERIES[0]),
      ...extractApprovedAniListQuestions(MOCK_ANILIST_SERIES[1]),
      ...extractApprovedAniListQuestions(MOCK_ANILIST_MOVIES[0]),
    ];
    const kinds = new Set(extracted.map((q) => q.questionKind));
    expect(kinds).toEqual(
      new Set(['episodes', 'premiere_year', 'end_year', 'movie_duration'])
    );
    expect(extracted.every((q) => q.stableId.startsWith('anilist:'))).toBe(true);
  });

  it('aplica selección ponderada 80/20 con aleatoriedad controlable y sin duplicados', async () => {
    const fetcher = vi.fn(async (_query, vars) =>
      vars.format === 'MOVIE' ? MOCK_ANILIST_MOVIES : MOCK_ANILIST_SERIES
    );
    const anilistClient = new CapitanOtakuAniListClient({ fetcher });
    // Roll 0.1 (< 0.8 => wiki), Roll 0.9 (>= 0.8 => anilist), etc.
    const provider = new CapitanOtakuQuestionProvider({
      anilistClient,
      wikiWeight: 0.8,
      random: createSequenceRandom([0.1, 0.2, 0.9, 0.5, 0.3, 0.95, 0.4, 0.15, 0.25, 0.35]),
    });

    const seq = await provider.prepareMatchSequence({ count: 7 });
    expect(seq).toHaveLength(7);
    expect(fetcher).toHaveBeenCalledTimes(2); // 1 series + 1 movies (sin llamadas extra)

    const ids = new Set(seq.map((q) => q.questionId));
    expect(ids.size).toBe(7);

    const anilistCount = seq.filter((q) => q.source === 'anilist').length;
    const wikiCount = seq.filter((q) => q.source === 'wiki').length;
    expect(anilistCount).toBeGreaterThanOrEqual(1);
    expect(wikiCount).toBeGreaterThanOrEqual(4);

    // La secuencia es inmutable / congelada
    expect(Object.isFrozen(seq)).toBe(true);
    expect(Object.isFrozen(seq[0])).toBe(true);
  });

  it('hace fallback al 100% Wiki Lore cuando AniList falla sin bloquear la partida', async () => {
    const failingFetcher = vi.fn(async () => {
      throw new Error('ANILIST_HTTP_429');
    });
    const anilistClient = new CapitanOtakuAniListClient({ fetcher: failingFetcher });
    const provider = new CapitanOtakuQuestionProvider({
      anilistClient,
      wikiWeight: 0.8,
      random: createSequenceRandom([0.95, 0.99, 0.9, 0.85, 0.91, 0.92, 0.93]),
    });

    const seq = await provider.prepareMatchSequence({ count: 7 });
    expect(seq).toHaveLength(7);
    expect(seq.every((q) => q.source === 'wiki')).toBe(true);
  });
});
