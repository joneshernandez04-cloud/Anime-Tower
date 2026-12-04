import { describe, expect, it } from 'vitest';
import {
  detectFactAuditContradiction,
  isBroadOrGeneralPrompt,
  isCandidateReasonContradictingAcceptance,
  pruneAndValidateCandidateAnswers,
  validateFactAuditResult,
  type FactAuditQuestionResult,
} from '../src/game/infiniteEngine.ts';
import {
  generateInfiniteNextQuestionsWithAI,
  parseFactAuditResponse,
} from '../src/server/geminiService.ts';

describe('Etapa 0 · Lote 0K — Auditor factual de Gemini (factAudit)', () => {
  it('Caso 1: conserva respuestas válidas de One Piece P8/P9 cuando el auditor las confirma', () => {
    const sweetCommandersPrompt =
      'Nombra un Comandante Dulce con recompensa superior a 900 millones en Whole Cake.';
    expect(isBroadOrGeneralPrompt(sweetCommandersPrompt)).toBe(false);

    const p8Result = pruneAndValidateCandidateAnswers({
      prompt: sweetCommandersPrompt,
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'charlotte-katakuri', canonicalName: 'Charlotte Katakuri', aliases: ['Katakuri'] },
        { canonicalId: 'charlotte-smoothie', canonicalName: 'Charlotte Smoothie', aliases: ['Smoothie'] },
      ],
      rawMostObviousAnswer: 'Charlotte Katakuri',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 2,
        auditSummary: 'Pregunta específica acotada a dos Comandantes Dulces sobre 900M.',
        candidateVerdicts: [
          {
            canonicalName: 'Charlotte Katakuri',
            satisfiesLiterally: true,
            confidence: 0.99,
            canonReason: 'Comandante Dulce con recompensa de 1.057 millones.',
          },
          {
            canonicalName: 'Charlotte Smoothie',
            satisfiesLiterally: true,
            confidence: 0.98,
            canonReason: 'Comandante Dulce con recompensa de 932 millones.',
          },
        ],
      },
      usedAnswers: [],
    });

    expect(p8Result.ok).toBe(true);
    expect(p8Result.prunedNames).toEqual([]);
    expect(p8Result.verifiedAnswers.map((a) => a.canonicalName)).toEqual([
      'Charlotte Katakuri',
      'Charlotte Smoothie',
    ]);

    const admiralsPrompt =
      'Nombra uno de los tres almirantes presentes en la Guerra de Marineford.';
    expect(isBroadOrGeneralPrompt(admiralsPrompt)).toBe(false);

    const p9Result = pruneAndValidateCandidateAnswers({
      prompt: admiralsPrompt,
      targetFloor: 9,
      proposedAnswers: [
        { canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: ['Akainu'] },
        { canonicalId: 'kuzan', canonicalName: 'Kuzan', aliases: ['Aokiji'] },
        { canonicalId: 'borsalino', canonicalName: 'Borsalino', aliases: ['Kizaru'] },
      ],
      rawMostObviousAnswer: 'Sakazuki',
      audit: {
        level: 9,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Grupo cerrado de tres almirantes de Marineford.',
        candidateVerdicts: [
          { canonicalName: 'Sakazuki', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante presente en Marineford.' },
          { canonicalName: 'Kuzan', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante presente en Marineford.' },
          { canonicalName: 'Borsalino', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante presente en Marineford.' },
        ],
      },
      usedAnswers: [],
    });

    expect(p9Result.ok).toBe(true);
    expect(p9Result.prunedNames).toEqual([]);
    expect(p9Result.verifiedAnswers).toHaveLength(3);
  });

  it('Caso 2: poda únicamente las respuestas objetivamente incorrectas y mantiene las válidas', () => {
    const result = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra un Comandante Dulce con recompensa superior a 900 millones en Whole Cake.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'charlotte-katakuri', canonicalName: 'Charlotte Katakuri', aliases: ['Katakuri'] },
        { canonicalId: 'charlotte-smoothie', canonicalName: 'Charlotte Smoothie', aliases: ['Smoothie'] },
        { canonicalId: 'charlotte-cracker', canonicalName: 'Charlotte Cracker', aliases: ['Cracker'] },
      ],
      rawMostObviousAnswer: 'Charlotte Katakuri',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 2,
        auditSummary: 'Dos candidatos cumplen literalmente; Cracker tiene 860M.',
        candidateVerdicts: [
          {
            canonicalName: 'Charlotte Katakuri',
            satisfiesLiterally: true,
            confidence: 0.99,
            canonReason: 'Tiene recompensa de 1.057 millones.',
          },
          {
            canonicalName: 'Charlotte Smoothie',
            satisfiesLiterally: true,
            confidence: 0.98,
            canonReason: 'Tiene recompensa de 932 millones.',
          },
          {
            canonicalName: 'Charlotte Cracker',
            satisfiesLiterally: false,
            confidence: 0.97,
            canonReason: 'Su recompensa es de 860 millones, inferior a 900 millones.',
          },
        ],
      },
      usedAnswers: [],
    });

    expect(result.ok).toBe(true);
    expect(result.prunedNames).toEqual(['Charlotte Cracker']);
    expect(result.verifiedAnswers.map((a) => a.canonicalName)).toEqual([
      'Charlotte Katakuri',
      'Charlotte Smoothie',
    ]);
  });

  it('Caso 3: detecta contradicciones entre veredicto estructurado y explicación sin auto-aceptar ni culpar respuestas válidas', () => {
    // 3A. Contradicción observada en producción: isBroadOrGeneral=true con totalCanonicalMatchesInCanon=3 y summary aprobatorio
    const contradictoryAudit: FactAuditQuestionResult = {
      level: 8,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      isBroadOrGeneral: true,
      totalCanonicalMatchesInCanon: 3,
      auditSummary: 'La pregunta es válida. Charlotte Katakuri y Charlotte Smoothie cumplen con la recompensa superior a 900 millones.',
      candidateVerdicts: [
        { canonicalName: 'Charlotte Katakuri', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Cumple literalmente' },
        { canonicalName: 'Charlotte Smoothie', satisfiesLiterally: true, confidence: 0.98, canonReason: 'Cumple literalmente' },
      ],
    };

    expect(detectFactAuditContradiction(contradictoryAudit, 8)).toMatch(/contradice/i);

    const outcome = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra un Comandante Dulce con recompensa superior a 900 millones en Whole Cake.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'charlotte-katakuri', canonicalName: 'Charlotte Katakuri', aliases: [] },
        { canonicalId: 'charlotte-smoothie', canonicalName: 'Charlotte Smoothie', aliases: [] },
      ],
      rawMostObviousAnswer: 'Charlotte Katakuri',
      audit: contradictoryAudit,
      usedAnswers: [],
    });

    // Fail-closed: nunca auto-acepta por el texto ni marca falsamente las respuestas como podadas
    expect(outcome.ok).toBe(false);
    expect(outcome.prunedNames).toEqual([]);
    expect(outcome.rejectReason).toMatch(/contradictoria/i);

    // 3B. Candidato marcado satisfiesLiterally=true pero cuya canonReason indica invalidez -> política segura fail-closed sobre toda la auditoría
    expect(
      isCandidateReasonContradictingAcceptance('No cumple el requisito de recompensa.')
    ).toBe(true);

    const candidateContradiction = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en Marineford.',
      targetFloor: 9,
      proposedAnswers: [
        { canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: [] },
        { canonicalId: 'kuzan', canonicalName: 'Kuzan', aliases: [] },
        { canonicalId: 'koby', canonicalName: 'Koby', aliases: [] },
      ],
      rawMostObviousAnswer: 'Sakazuki',
      audit: {
        level: 9,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Almirantes de Marineford evaluados.',
        candidateVerdicts: [
          { canonicalName: 'Sakazuki', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante oficial en Marineford.' },
          { canonicalName: 'Kuzan', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante oficial en Marineford.' },
          { canonicalName: 'Koby', satisfiesLiterally: true, confidence: 0.95, canonReason: 'No cumple el rango de almirante en Marineford.' },
        ],
      },
      usedAnswers: [],
    });

    expect(candidateContradiction.ok).toBe(false);
    expect(candidateContradiction.prunedNames).toEqual([]);
    expect(candidateContradiction.rejectReason).toMatch(/contradictoria/i);

    // 3C. Candidato marcado satisfiesLiterally=false aunque su texto parezca positivo -> sigue podado (fail-closed)
    const falseFlagPositiveText = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en Marineford.',
      targetFloor: 9,
      proposedAnswers: [
        { canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: [] },
        { canonicalId: 'kuzan', canonicalName: 'Kuzan', aliases: [] },
        { canonicalId: 'borsalino', canonicalName: 'Borsalino', aliases: [] },
      ],
      rawMostObviousAnswer: 'Sakazuki',
      audit: {
        level: 9,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Validación completada.',
        candidateVerdicts: [
          { canonicalName: 'Sakazuki', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante en Marineford.' },
          { canonicalName: 'Kuzan', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante en Marineford.' },
          { canonicalName: 'Borsalino', satisfiesLiterally: false, confidence: 0.99, canonReason: 'La pregunta es válida y cumple.' },
        ],
      },
      usedAnswers: [],
    });

    expect(falseFlagPositiveText.ok).toBe(true);
    expect(falseFlagPositiveText.prunedNames).toEqual(['Borsalino']);
  });

  it('Caso 4: maneja de forma segura respuestas malformadas o incompletas', () => {
    expect(validateFactAuditResult(null).ok).toBe(false);
    expect(validateFactAuditResult({ level: 8 }).ok).toBe(false);
    expect(
      validateFactAuditResult({
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 2,
        auditSummary: 'Resumen',
        candidateVerdicts: [
          { canonicalName: 'Luffy', satisfiesLiterally: true, confidence: 1.5, canonReason: 'Fuera de rango' },
        ],
      }).ok
    ).toBe(false);

    const parsedInvalidJson = parseFactAuditResponse('no es json válido');
    expect(parsedInvalidJson.audits.size).toBe(0);
    expect(parsedInvalidJson.malformedCount).toBe(1);

    const parsedMissingFields = parseFactAuditResponse(
      JSON.stringify({
        audits: [
          { level: 8, isSolvable: true },
        ],
      })
    );
    expect(parsedMissingFields.audits.size).toBe(0);
    expect(parsedMissingFields.malformedCount).toBe(1);

    const malformedPrune = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en Marineford.',
      targetFloor: 9,
      proposedAnswers: [{ canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: [] }],
      rawMostObviousAnswer: 'Sakazuki',
      audit: { level: 9 } as unknown as FactAuditQuestionResult,
      usedAnswers: [],
    });
    expect(malformedPrune.ok).toBe(false);
    expect(malformedPrune.prunedNames).toEqual([]);
    expect(malformedPrune.rejectReason).toMatch(/malformado/i);
  });

  it('Caso 5: procesa preguntas con múltiples respuestas válidas y calcula escapes disponibles correctamente', () => {
    const outcome = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres hermanos que sellaron su juramento de hermandad con copas de sake en el Monte Colubo.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'monkey-d-luffy', canonicalName: 'Monkey D. Luffy', aliases: ['Luffy'] },
        { canonicalId: 'portgas-d-ace', canonicalName: 'Portgas D. Ace', aliases: ['Ace'] },
        { canonicalId: 'sabo', canonicalName: 'Sabo', aliases: [] },
      ],
      rawMostObviousAnswer: 'Monkey D. Luffy',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Los tres hermanos ASL están verificados.',
        candidateVerdicts: [
          { canonicalName: 'Monkey D. Luffy', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Hermano jurado ASL.' },
          { canonicalName: 'Portgas D. Ace', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Hermano jurado ASL.' },
          { canonicalName: 'Sabo', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Hermano jurado ASL.' },
        ],
      },
      usedAnswers: [
        {
          level: 2,
          canonicalId: 'monkey-d-luffy',
          canonicalName: 'Monkey D. Luffy',
          rawInput: 'Luffy',
          aliases: ['Luffy'],
        },
      ],
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.verifiedAnswers).toHaveLength(3);
    expect(outcome.unusedEscapeCount).toBe(2);
    expect(outcome.prunedNames).toEqual([]);
  });

  it('Caso 6: activa fallback seguro cuando la auditoría falla o no es confiable sin bloquear la generación', async () => {
    const missingAudit = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en Marineford.',
      targetFloor: 9,
      proposedAnswers: [{ canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: [] }],
      rawMostObviousAnswer: 'Sakazuki',
      audit: undefined,
      usedAnswers: [],
    });
    expect(missingAudit.ok).toBe(false);
    expect(missingAudit.prunedNames).toEqual([]);

    const fallbackBatch = await generateInfiniteNextQuestionsWithAI({
      topicId: 'one-piece',
      startLevel: 8,
      count: 2,
      usedAnswers: [],
      useAiGeneration: false,
    });
    expect(fallbackBatch.source).toBe('local');
    expect(fallbackBatch.questions).toHaveLength(2);
    expect(fallbackBatch.questions[0].knownAnswers.length).toBeGreaterThan(0);
  });

  it('Caso 7: regresión por temática (One Piece, Naruto, Dragon Ball) manteniendo rigor anti-preguntas-generales', () => {
    // Preguntas amplias siguen rechazándose desde piso 7+
    expect(isBroadOrGeneralPrompt('Nombra un pirata de One Piece')).toBe(true);
    expect(isBroadOrGeneralPrompt('Nombra un ninja de Konoha')).toBe(true);
    expect(isBroadOrGeneralPrompt('Nombra un saiyajin de Dragon Ball')).toBe(true);

    // One Piece válido
    const op = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en la Guerra de Marineford.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: ['Akainu'] },
        { canonicalId: 'kuzan', canonicalName: 'Kuzan', aliases: ['Aokiji'] },
        { canonicalId: 'borsalino', canonicalName: 'Borsalino', aliases: ['Kizaru'] },
      ],
      rawMostObviousAnswer: 'Sakazuki',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Almirantes de Marineford válidos.',
        candidateVerdicts: [
          { canonicalName: 'Sakazuki', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante en Marineford.' },
          { canonicalName: 'Kuzan', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante en Marineford.' },
          { canonicalName: 'Borsalino', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante en Marineford.' },
        ],
      },
      usedAnswers: [],
    });
    expect(op.ok).toBe(true);

    // Naruto válido
    const naruto = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres integrantes genin originales del Equipo 7 bajo Kakashi Hatake.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'naruto-uzumaki', canonicalName: 'Naruto Uzumaki', aliases: ['Naruto'] },
        { canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', aliases: ['Sasuke'] },
        { canonicalId: 'sakura-haruno', canonicalName: 'Sakura Haruno', aliases: ['Sakura'] },
      ],
      rawMostObviousAnswer: 'Naruto Uzumaki',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Trío genin original del Equipo 7 validado.',
        candidateVerdicts: [
          { canonicalName: 'Naruto Uzumaki', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Genin original del Equipo 7.' },
          { canonicalName: 'Sasuke Uchiha', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Genin original del Equipo 7.' },
          { canonicalName: 'Sakura Haruno', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Genin original del Equipo 7.' },
        ],
      },
      usedAnswers: [],
    });
    expect(naruto.ok).toBe(true);

    // Dragon Ball válido
    const db = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra un miembro del Trío del Peligro que representó al Universo 9 en el Torneo de la Fuerza.',
      targetFloor: 9,
      proposedAnswers: [
        { canonicalId: 'bergamo', canonicalName: 'Bergamo', aliases: [] },
        { canonicalId: 'lavender', canonicalName: 'Lavender', aliases: [] },
        { canonicalId: 'basil', canonicalName: 'Basil', aliases: [] },
      ],
      rawMostObviousAnswer: 'Bergamo',
      audit: {
        level: 9,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Trío del Peligro del Universo 9 validado.',
        candidateVerdicts: [
          { canonicalName: 'Bergamo', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Miembro del Trío del Peligro.' },
          { canonicalName: 'Lavender', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Miembro del Trío del Peligro.' },
          { canonicalName: 'Basil', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Miembro del Trío del Peligro.' },
        ],
      },
      usedAnswers: [],
    });
    expect(db.ok).toBe(true);
  });

  it('Caso 8 (Adversarial P2-1): explicaciones positivas con negaciones no disparan falsos positivos; explicaciones negativas con datos inválidos siguen rechazándose', () => {
    const safeReasons = [
      'Personaje canónico, no es relleno.',
      'No existe otro personaje con ese título en el arco.',
      'Personaje real del manga, no es inventado.',
    ];
    for (const reason of safeReasons) {
      expect(isCandidateReasonContradictingAcceptance(reason)).toBe(false);
    }

    const acceptedWithNegations = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en la Guerra de Marineford.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: [] },
        { canonicalId: 'kuzan', canonicalName: 'Kuzan', aliases: [] },
        { canonicalId: 'borsalino', canonicalName: 'Borsalino', aliases: [] },
      ],
      rawMostObviousAnswer: 'Sakazuki',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Tres almirantes verificados.',
        candidateVerdicts: [
          { canonicalName: 'Sakazuki', satisfiesLiterally: true, confidence: 0.99, canonReason: safeReasons[0] },
          { canonicalName: 'Kuzan', satisfiesLiterally: true, confidence: 0.99, canonReason: safeReasons[1] },
          { canonicalName: 'Borsalino', satisfiesLiterally: true, confidence: 0.99, canonReason: safeReasons[2] },
        ],
      },
      usedAnswers: [],
    });

    expect(acceptedWithNegations.ok).toBe(true);
    expect(acceptedWithNegations.prunedNames).toEqual([]);
    expect(acceptedWithNegations.verifiedAnswers).toHaveLength(3);

    const invalidNegatives = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los tres almirantes presentes en la Guerra de Marineford.',
      targetFloor: 8,
      proposedAnswers: [
        { canonicalId: 'sakazuki', canonicalName: 'Sakazuki', aliases: [] },
        { canonicalId: 'kuzan', canonicalName: 'Kuzan', aliases: [] },
        { canonicalId: 'jonathan', canonicalName: 'Almirante Jonathan', aliases: [] },
      ],
      rawMostObviousAnswer: 'Sakazuki',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 3,
        auditSummary: 'Jonathan es no canónico.',
        candidateVerdicts: [
          { canonicalName: 'Sakazuki', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante canónico en Marineford.' },
          { canonicalName: 'Kuzan', satisfiesLiterally: true, confidence: 0.99, canonReason: 'Almirante canónico en Marineford.' },
          { canonicalName: 'Almirante Jonathan', satisfiesLiterally: false, confidence: 0.98, canonReason: 'Personaje de relleno no canónico, respuesta inventada.' },
        ],
      },
      usedAnswers: [],
    });

    expect(invalidNegatives.ok).toBe(true);
    expect(invalidNegatives.prunedNames).toEqual(['Almirante Jonathan']);
  });

  it('Caso 9 (Adversarial P2-2): distingue contexto amplio de delimitación real en grupos cerrados de 2, 3 y 4 respuestas', () => {
    expect(isBroadOrGeneralPrompt('Nombra un personaje presente en Marineford')).toBe(true);
    expect(isBroadOrGeneralPrompt('Nombra un personaje durante la guerra')).toBe(true);
    expect(isBroadOrGeneralPrompt('Nombra un personaje con recompensa superior a 100 millones')).toBe(true);

    const makeAnswers = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        canonicalId: `entity-${idx + 1}`,
        canonicalName: `Entity ${idx + 1}`,
        aliases: [],
      }));
    const makeVerdicts = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        canonicalName: `Entity ${idx + 1}`,
        satisfiesLiterally: true,
        confidence: 0.97,
        canonReason: 'Pertenece al grupo cerrado.',
      }));

    // 2 y 3 respuestas en piso 8 -> aceptadas
    for (const n of [2, 3]) {
      const res = pruneAndValidateCandidateAnswers({
        prompt: 'Nombra uno de los tres almirantes presentes en la Guerra de Marineford.',
        targetFloor: 8,
        proposedAnswers: makeAnswers(n),
        rawMostObviousAnswer: 'Entity 1',
        audit: {
          level: 8,
          isSolvable: true,
          isSingleCharacterSignatureTrap: false,
          isAmbiguous: false,
          isBroadOrGeneral: false,
          totalCanonicalMatchesInCanon: n,
          auditSummary: 'Grupo cerrado acotado.',
          candidateVerdicts: makeVerdicts(n),
        },
        usedAnswers: [],
      });
      expect(res.ok).toBe(true);
    }

    // 4 respuestas en piso 8 con 1 ya usada -> 3 escapes disponibles (límite permitido <= 3) -> aceptada
    const fourWithOneUsed = pruneAndValidateCandidateAnswers({
      prompt: 'Nombra uno de los cuatro emperadores originales del mar antes de la Guerra de Marineford.',
      targetFloor: 8,
      proposedAnswers: makeAnswers(4),
      rawMostObviousAnswer: 'Entity 1',
      audit: {
        level: 8,
        isSolvable: true,
        isSingleCharacterSignatureTrap: false,
        isAmbiguous: false,
        isBroadOrGeneral: false,
        totalCanonicalMatchesInCanon: 4,
        auditSummary: 'Cuatro emperadores originales validados.',
        candidateVerdicts: makeVerdicts(4),
      },
      usedAnswers: [
        { level: 1, canonicalId: 'entity-1', canonicalName: 'Entity 1', rawInput: 'Entity 1', aliases: [] },
      ],
    });
    expect(fourWithOneUsed.ok).toBe(true);
    expect(fourWithOneUsed.unusedEscapeCount).toBe(3);
  });

  it('Caso 10 (Adversarial P3 Parser): maneja array vacío, niveles duplicados y sanea campos adicionales sin propagarlos', () => {
    const emptyArr = parseFactAuditResponse(JSON.stringify({ audits: [] }));
    expect(emptyArr.audits.size).toBe(0);
    expect(emptyArr.malformedCount).toBe(0);

    const duplicatedLevel = parseFactAuditResponse(
      JSON.stringify({
        audits: [
          {
            level: 8,
            isSolvable: true,
            isSingleCharacterSignatureTrap: false,
            isAmbiguous: false,
            isBroadOrGeneral: false,
            totalCanonicalMatchesInCanon: 2,
            auditSummary: 'Primera entrada.',
            candidateVerdicts: [
              { canonicalName: 'A', satisfiesLiterally: true, confidence: 0.9, canonReason: 'OK' },
            ],
          },
          {
            level: 8,
            isSolvable: false,
            isSingleCharacterSignatureTrap: false,
            isAmbiguous: true,
            isBroadOrGeneral: true,
            totalCanonicalMatchesInCanon: 20,
            auditSummary: 'Segunda entrada duplicada.',
            candidateVerdicts: [
              { canonicalName: 'A', satisfiesLiterally: false, confidence: 0.9, canonReason: 'No' },
            ],
          },
        ],
      })
    );
    expect(duplicatedLevel.audits.has(8)).toBe(false);
    expect(duplicatedLevel.malformedCount).toBe(1);

    const withExtraFields = validateFactAuditResult({
      level: 8,
      isSolvable: true,
      isSingleCharacterSignatureTrap: false,
      isAmbiguous: false,
      isBroadOrGeneral: false,
      totalCanonicalMatchesInCanon: 2,
      auditSummary: 'Válido.',
      injectedRootKey: 'should-not-propagate',
      candidateVerdicts: [
        {
          canonicalName: 'Naruto Uzumaki',
          satisfiesLiterally: true,
          confidence: 0.95,
          canonReason: 'Canónico.',
          injectedNestedKey: 123,
        },
      ],
    });
    expect(withExtraFields.ok).toBe(true);
    if (withExtraFields.ok) {
      expect('injectedRootKey' in withExtraFields.value).toBe(false);
      expect('injectedNestedKey' in withExtraFields.value.candidateVerdicts[0]).toBe(false);
    }
  });
});
