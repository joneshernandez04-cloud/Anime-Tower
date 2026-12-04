import { describe, expect, it } from 'vitest';
import {
  extractDigitSignature,
  findMatchingKnownAnswer,
  findUsedCollision,
  getVariantMatchDistance,
  normalizeAnswerText,
  validateAnswerLocally,
} from '../src/game/matcher';
import type { TowerQuestion, UsedAnswerRecord } from '../src/game/types';

function makeSampleQuestion(): TowerQuestion {
  return {
    id: 'q-matcher-sample',
    level: 2,
    topicId: 'dragon-ball',
    topicName: 'Dragon Ball',
    difficulty: 'Fácil',
    prompt: 'Nombra un guerrero de Dragon Ball.',
    mostObviousAnswer: 'Goku',
    mostObviousCanonicalId: 'goku',
    obviousAnswers: ['Goku', 'Vegeta'],
    referenceNotes: '',
    knownAnswers: [
      {
        canonicalId: 'son-goku',
        canonicalName: 'Son Goku',
        aliases: ['Goku', 'Kakarotto', 'Kakarot'],
      },
      {
        canonicalId: 'ten-shin-han',
        canonicalName: 'Ten Shin Han',
        aliases: ['Tenshinhan', 'Tien Shinhan'],
      },
      {
        canonicalId: 'androide-18',
        canonicalName: 'Androide 18',
        aliases: ['Android 18', 'Lazuli', 'Número 18'],
      },
      {
        canonicalId: 'androide-17',
        canonicalName: 'Androide 17',
        aliases: ['Android 17', 'Lapis', 'Número 17'],
      },
      {
        canonicalId: 'naruto-uzumaki',
        canonicalName: 'Naruto Uzumaki',
        aliases: ['Naruto'],
      },
      {
        canonicalId: 'boruto-uzumaki',
        canonicalName: 'Boruto Uzumaki',
        aliases: ['Boruto'],
      },
      {
        canonicalId: 'maki-zenin',
        canonicalName: 'Maki Zenin',
        aliases: ['Maki'],
      },
      {
        canonicalId: 'mai-zenin',
        canonicalName: 'Mai Zenin',
        aliases: ['Mai'],
      },
      {
        canonicalId: 'tanjiro-kamado',
        canonicalName: 'Tanjiro Kamado',
        aliases: ['Tanjiro'],
      },
      {
        canonicalId: 'tanjuro-kamado',
        canonicalName: 'Tanjuro Kamado',
        aliases: ['Tanjuro'],
      },
      {
        canonicalId: 'one-for-all',
        canonicalName: 'One For All',
        aliases: ['OFA'],
      },
      {
        canonicalId: 'all-for-one',
        canonicalName: 'All For One',
        aliases: ['AFO'],
      },
    ],
  };
}

describe('Área B — Validación y emparejamiento de respuestas', () => {
  const question = makeSampleQuestion();

  it('normaliza mayúsculas, tildes, signos de puntuación y espacios múltiples', () => {
    expect(normalizeAnswerText('  ¡Són   Gokú!  ')).toBe('¡son goku');
    expect(normalizeAnswerText('  Número-18...  ')).toBe('numero 18');
    expect(normalizeAnswerText('Ten   Shin   Han')).toBe('ten shin han');
  });

  it('acepta respuestas exactas, sin distinción de mayúsculas, con espacios extra y mediante alias', () => {
    const exact = validateAnswerLocally('Son Goku', question, []);
    expect(exact?.isValid).toBe(true);
    expect(exact?.canonicalId).toBe('son-goku');

    const uppercaseSpaces = validateAnswerLocally('   KAKAROTTO   ', question, []);
    expect(uppercaseSpaces?.isValid).toBe(true);
    expect(uppercaseSpaces?.canonicalId).toBe('son-goku');

    const accentVariant = validateAnswerLocally('numero 18', question, []);
    expect(accentVariant?.isValid).toBe(true);
    expect(accentVariant?.canonicalId).toBe('androide-18');
  });

  it('acepta variantes compuestas sin espacios y orden invertido de 2 palabras', () => {
    const compact = validateAnswerLocally('Tenshinhan', question, []);
    expect(compact?.isValid).toBe(true);
    expect(compact?.canonicalId).toBe('ten-shin-han');

    const reversed = validateAnswerLocally('Uzumaki Naruto', question, []);
    expect(reversed?.isValid).toBe(true);
    expect(reversed?.canonicalId).toBe('naruto-uzumaki');
  });

  it('rechaza respuestas vacías y delega respuestas desconocidas (null) al validador IA', () => {
    const empty = validateAnswerLocally('    ', question, []);
    expect(empty?.isValid).toBe(false);
    expect(empty?.alreadyUsed).toBe(false);

    const unknown = validateAnswerLocally('Ichigo Kurosaki', question, []);
    expect(unknown).toBeNull();
  });

  it('evita colisiones falsas entre entidades numeradas, hermanos o frases ambiguas', () => {
    expect(extractDigitSignature('androide 18')).toBe('18');
    expect(extractDigitSignature('androide 17')).toBe('17');
    expect(getVariantMatchDistance('androide 18', 'androide 17')).toBeNull();
    expect(getVariantMatchDistance('one for all', 'all for one')).toBeNull();
    expect(getVariantMatchDistance('hanami', 'nanami')).toBeNull();

    expect(findMatchingKnownAnswer('Boruto Uzumaki', question.knownAnswers)?.canonicalId).toBe(
      'boruto-uzumaki'
    );
    expect(findMatchingKnownAnswer('Mai Zenin', question.knownAnswers)?.canonicalId).toBe(
      'mai-zenin'
    );
    expect(findMatchingKnownAnswer('Tanjuro Kamado', question.knownAnswers)?.canonicalId).toBe(
      'tanjuro-kamado'
    );
    expect(findMatchingKnownAnswer('All For One', question.knownAnswers)?.canonicalId).toBe(
      'all-for-one'
    );

    const used: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'androide-18',
        canonicalName: 'Androide 18',
        rawInput: 'Androide 18',
        aliases: ['Android 18', 'Lazuli'],
      },
      {
        level: 1,
        canonicalId: 'naruto-uzumaki',
        canonicalName: 'Naruto Uzumaki',
        rawInput: 'Naruto Uzumaki',
        aliases: ['Naruto'],
      },
      {
        level: 1,
        canonicalId: 'tanjiro-kamado',
        canonicalName: 'Tanjiro Kamado',
        rawInput: 'Tanjiro Kamado',
        aliases: ['Tanjiro'],
      },
    ];

    // Hermanos y números distintos NO deben bloquearse
    expect(validateAnswerLocally('Androide 17', question, used)?.isValid).toBe(true);
    expect(validateAnswerLocally('Boruto Uzumaki', question, used)?.isValid).toBe(true);
    expect(validateAnswerLocally('Tanjuro Kamado', question, used)?.isValid).toBe(true);
  });

  it('bloquea respuestas ya utilizadas aunque se escriban con otro alias o espaciado', () => {
    const used: UsedAnswerRecord[] = [
      {
        level: 1,
        canonicalId: 'ten-shin-han',
        canonicalName: 'Ten Shin Han',
        rawInput: 'Ten Shin Han',
        aliases: ['Tenshinhan', 'Tien Shinhan'],
      },
      {
        level: 2,
        canonicalId: 'son-goku',
        canonicalName: 'Son Goku',
        rawInput: 'Goku',
        aliases: ['Goku', 'Kakarotto'],
      },
    ];

    const dupAlias = validateAnswerLocally('Kakarotto', question, used);
    expect(dupAlias?.isValid).toBe(false);
    expect(dupAlias?.alreadyUsed).toBe(true);

    const dupCompact = validateAnswerLocally('tenshinhan', question, used);
    expect(dupCompact?.isValid).toBe(false);
    expect(dupCompact?.alreadyUsed).toBe(true);

    // Incluso para un texto no listado en knownAnswers, detecta colisión directa con usadas
    const directHit = findUsedCollision('Tien Shinhan', used);
    expect(directHit?.canonicalId).toBe('ten-shin-han');
  });
});
