import { describe, expect, it } from 'vitest';
import {
  ALL_TOPICS,
  CATEGORY_TOPICS,
  FRANCHISE_TOPICS,
  getTopicById,
  searchTopics,
} from '../src/game/catalog';
import {
  buildLocalTowerQuestions,
  getRegisteredBankTopicIds,
  getThematicQuestionPool,
} from '../src/game/questionBank';
import { normalizeAnswerText } from '../src/game/matcher';
import { TOTAL_TOWER_LEVELS } from '../src/game/scoring';

describe('Área A — Catálogo y banco de preguntas', () => {
  it('incluye las 36 temáticas esperadas (19 categorías y 17 franquicias) con IDs únicos', () => {
    expect(CATEGORY_TOPICS).toHaveLength(19);
    expect(FRANCHISE_TOPICS).toHaveLength(17);
    expect(ALL_TOPICS).toHaveLength(36);

    const ids = ALL_TOPICS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ALL_TOPICS.length);

    for (const topic of ALL_TOPICS) {
      expect(topic.id.trim().length).toBeGreaterThan(0);
      expect(topic.name.trim().length).toBeGreaterThan(0);
      expect(topic.subtitle.trim().length).toBeGreaterThan(0);
      expect(getTopicById(topic.id)).toBeDefined();
    }
  });

  it('permite buscar temáticas ignorando mayúsculas, tildes y usando etiquetas', () => {
    const shonenHits = searchTopics(CATEGORY_TOPICS, 'SHONEN');
    expect(shonenHits.some((t) => t.id === 'shonen')).toBe(true);

    const jojoHits = searchTopics(FRANCHISE_TOPICS, 'jojo');
    expect(jojoHits.some((t) => t.id === 'jojos-bizarre-adventure')).toBe(true);

    const emptyQueryAll = searchTopics(ALL_TOPICS, '   ');
    expect(emptyQueryAll).toHaveLength(ALL_TOPICS.length);

    const noMatch = searchTopics(ALL_TOPICS, 'tematica-que-no-existe-xyz');
    expect(noMatch).toHaveLength(0);
  });

  it('mantiene banco registrado completo y estructura íntegra en los 7 pisos de cada temática', () => {
    const registeredIds = new Set(getRegisteredBankTopicIds());
    for (const topic of ALL_TOPICS) {
      expect(registeredIds.has(topic.id)).toBe(true);

      const tower = buildLocalTowerQuestions(topic.id);
      expect(tower).toHaveLength(TOTAL_TOWER_LEVELS);

      const normalizedPrompts = new Set<string>();
      tower.forEach((question, idx) => {
        expect(question.level).toBe(idx + 1);
        expect(question.topicId).toBe(topic.id);
        expect(question.prompt.trim().length).toBeGreaterThan(10);
        expect(question.knownAnswers.length).toBeGreaterThan(0);
        expect(question.obviousAnswers.length).toBeGreaterThan(0);
        expect(question.mostObviousAnswer.trim().length).toBeGreaterThan(0);

        const normPrompt = normalizeAnswerText(question.prompt);
        expect(normalizedPrompts.has(normPrompt)).toBe(false);
        normalizedPrompts.add(normPrompt);

        const canonicalIds = question.knownAnswers.map((a) => a.canonicalId);
        expect(new Set(canonicalIds).size).toBe(canonicalIds.length);
        for (const answer of question.knownAnswers) {
          expect(answer.canonicalId.trim().length).toBeGreaterThan(0);
          expect(answer.canonicalName.trim().length).toBeGreaterThan(0);
          expect(Array.isArray(answer.aliases)).toBe(true);
        }
      });
    }
  });

  it('dispone de pools temáticos sin preguntas duplicadas exactas para cada temática', () => {
    for (const topic of ALL_TOPICS) {
      const pool = getThematicQuestionPool(topic.id);
      expect(pool.length).toBeGreaterThanOrEqual(7);

      const seenPrompts = new Set<string>();
      for (const q of pool) {
        const key = normalizeAnswerText(q.prompt);
        expect(seenPrompts.has(key)).toBe(false);
        seenPrompts.add(key);
        expect(q.knownAnswers.length).toBeGreaterThan(0);
      }
    }
  });
});
