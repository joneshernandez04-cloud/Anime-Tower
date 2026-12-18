import { describe, expect, it, vi } from 'vitest';
import { ALL_TOPICS } from '../src/game/catalog';
import type { TowerQuestion } from '../src/game/types';
import {
  buildClosedEntityUniverse,
  computeMaxBipartiteMatching,
  isSequenceFeasibleForHall,
  prepareTowerRushSequence,
} from '../src/server/towerRushQuestionProvider';

function makeQuestion(params: {
  id: string;
  prompt: string;
  topicId?: string;
  entities?: Array<{ id: string; name: string; aliases?: string[] }>;
  obviousAnswers?: string[];
}): TowerQuestion {
  const entities = params.entities ?? [];
  return {
    id: params.id,
    level: 1,
    topicId: params.topicId ?? 'naruto',
    topicName: 'Naruto',
    difficulty: 'Fácil',
    difficultyTag: 'facil',
    prompt: params.prompt,
    mostObviousAnswer: entities[0]?.name ?? params.obviousAnswers?.[0] ?? '',
    mostObviousCanonicalId: entities[0]?.id ?? '',
    obviousAnswers: params.obviousAnswers ?? entities.map((e) => e.name),
    knownAnswers: entities.map((e) => ({
      canonicalId: e.id,
      canonicalName: e.name,
      aliases: e.aliases ?? [],
    })),
    referenceNotes: '',
  };
}

describe('TowerRushQuestionProvider — Universo cerrado y factibilidad bipartita', () => {
  it('prepara secuencias válidas de 7 y 10 pisos para todas las temáticas curadas sin usar IA en carrera', async () => {
    for (const topic of ALL_TOPICS) {
      for (const floors of [7, 10] as const) {
        const res = await prepareTowerRushSequence({
          topicId: topic.id,
          totalFloors: floors,
          useAi: false,
        });
        expect(res.ok, `Expected ${topic.id} (${floors} pisos) to prepare`).toBe(true);
        if (!res.ok) continue;
        expect(res.questions).toHaveLength(floors);
        expect(
          isSequenceFeasibleForHall(res.questions.map((q) => q.allowedCanonicalIds))
        ).toBe(true);
        for (const q of res.questions) {
          expect(q.allowedCanonicalIds.size).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });

  it('descarta preguntas sin identidades canónicas verificables', () => {
    const emptyQ = makeQuestion({
      id: 'empty-1',
      prompt: 'Pregunta sin identidades curadas en absoluto en la torre',
      entities: [],
      obviousAnswers: ['Entidad Inventada Que No Existe X99'],
    });
    const res = buildClosedEntityUniverse(emptyQ);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('NO_VERIFIABLE_ENTITIES');
    }
  });

  it('resuelve preguntas heredadas con obviousAnswers solo si existen inequívocamente en el catálogo de la temática', () => {
    const legacyCurated = makeQuestion({
      id: 'legacy-naruto',
      prompt: 'Menciona un miembro histórico del Equipo 7 de Konoha',
      topicId: 'naruto',
      entities: [],
      obviousAnswers: ['Naruto Uzumaki', 'Entidad Desconocida Inventada'],
    });
    const res = buildClosedEntityUniverse(legacyCurated);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.allowedCanonicalIds.size).toBe(1);
      const onlyId = Array.from(res.allowedCanonicalIds)[0];
      expect(onlyId).toContain('naruto');
    }
  });

  it('detecta colisiones entre entidades distintas normalizadas al mismo canonicalId sin fusionarlas silenciosamente', () => {
    const collidingQ = makeQuestion({
      id: 'collision-1',
      prompt: 'Pregunta con colisión explícita de identidades canónicas',
      entities: [
        { id: 're-zero', name: 'Re:Zero' },
        {
          id: 're-zero-starting-life-in-another-world',
          name: 'Sub-entidad Distinta',
        },
      ],
    });
    const res = buildClosedEntityUniverse(collidingQ);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('CANONICAL_ID_COLLISION');
    }
  });

  it('rechaza secuencias que incumplen la condición de Hall (M_k === |S_k|)', async () => {
    // 3 questions in floors 1..3 can jointly consume {a, b, c}, leaving 0 escapes for floor 4 {a, b, c}
    const q1 = makeQuestion({
      id: 'h1',
      prompt: 'Pregunta de prueba uno sobre shinobis iniciales de la aldea',
      entities: [
        { id: 'ent-a', name: 'Entidad Alfa' },
        { id: 'ent-d', name: 'Entidad Delta' },
        { id: 'ent-e', name: 'Entidad Epsilon' },
      ],
    });
    const q2 = makeQuestion({
      id: 'h2',
      prompt: 'Pregunta de prueba dos sobre capitanes veteranos de escuadrón',
      entities: [
        { id: 'ent-b', name: 'Entidad Beta' },
        { id: 'ent-f', name: 'Entidad Zeta' },
        { id: 'ent-g', name: 'Entidad Eta' },
      ],
    });
    const q3 = makeQuestion({
      id: 'h3',
      prompt: 'Pregunta de prueba tres sobre rivales legendarios del torneo',
      entities: [
        { id: 'ent-c', name: 'Entidad Gamma' },
        { id: 'ent-h', name: 'Entidad Theta' },
        { id: 'ent-i', name: 'Entidad Iota' },
      ],
    });
    const q4Exhausted = makeQuestion({
      id: 'h4',
      prompt: 'Pregunta de prueba cuatro sobre trío exacto de los pisos previos',
      entities: [
        { id: 'ent-a', name: 'Entidad Alfa' },
        { id: 'ent-b', name: 'Entidad Beta' },
        { id: 'ent-c', name: 'Entidad Gamma' },
      ],
    });

    const sets = [q1, q2, q3, q4Exhausted].map(
      (q) => new Set(q.knownAnswers.map((k) => k.canonicalId))
    );
    expect(computeMaxBipartiteMatching(sets.slice(0, 3), sets[3])).toBe(3);
    expect(isSequenceFeasibleForHall(sets)).toBe(false);

    // Even with 7 total pool questions where 4 of them only have 3-entity overlap trapping later floors:
    const res = await prepareTowerRushSequence({
      topicId: 'naruto',
      totalFloors: 7,
      useAi: false,
      localPoolOverride: [q1, q2, q3, q4Exhausted],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('INSUFFICIENT_QUESTIONS');
    }
  });

  it('invoca generación Gemini solo en preparación previa si falta piscina local y nunca si local basta', async () => {
    const generateMock = vi.fn(async () => ({
      questions: [],
      source: 'local' as const,
      usedFallback: false,
    }));

    const sufficientRes = await prepareTowerRushSequence({
      topicId: 'naruto',
      totalFloors: 7,
      useAi: true,
      generateInfiniteNext: generateMock,
    });
    expect(sufficientRes.ok).toBe(true);
    expect(generateMock).not.toHaveBeenCalled();
  });
});
