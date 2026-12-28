import { describe, expect, it } from 'vitest';
import { ALL_LORE_QUESTIONS } from '../src/server/capitanOtaku/lore/index.ts';
import { normalizeTextKey } from '../src/server/capitanOtaku/decimal.ts';

describe('Ciclo #5 Lote 2 — Calidad editorial y prevención de spoilers en el banco de Capitán Otaku', () => {
  it('mantiene exactamente 590 preguntas activas sin duplicados ni campos vacíos', () => {
    expect(ALL_LORE_QUESTIONS).toHaveLength(590);

    const seenKeys = new Set<string>();
    for (const entry of ALL_LORE_QUESTIONS) {
      expect(entry.pregunta.trim().length).toBeGreaterThanOrEqual(20);
      expect(entry.anime.trim().length).toBeGreaterThan(0);
      expect(Number.isFinite(entry.respuesta_exacta)).toBe(true);
      const key = normalizeTextKey(`${entry.anime} ${entry.pregunta}`);
      expect(seenKeys.has(key)).toBe(false);
      seenKeys.add(key);
    }
  });

  it('no contiene los spoilers P0/P1 documentados en la auditoría del Lote 1', () => {
    const bannedPatterns: Array<{ label: string; regex: RegExp }> = [
      { label: 'Death Note conversión 400s', regex: /6 minutos y 40 segundos/i },
      { label: 'Gurren Lagann conversión 21d', regex: /3 semanas exactas/i },
      { label: 'Steins;Gate equivalencia 36 bytes', regex: /equivalentes a 36 caracteres latinos/i },
      { label: 'Hajime no Ippo suma 23+3', regex: /23 victorias y 3 derrotas/i },
      { label: 'MHA suma 1+6 Quirks', regex: /contando la base acumuladora y los 6/i },
      { label: 'HxH cálculo 2x2 toneladas', regex: /2 toneladas cada hoja/i },
      { label: 'FMA fecha literal 3.Oct.11', regex: /3\.Oct\.11/i },
      { label: 'Mob Psycho Ultimate 5', regex: /Ultimate 5|los 5 Supremos/i },
      { label: 'Slam Dunk marcador 79-78', regex: /79-78/i },
      { label: 'Kuroko marcador 106-105', regex: /106-105/i },
      { label: 'Captain Tsubasa tricampeonato', regex: /tricampeonato/i },
      { label: 'Mashle contando a Mash como el sexto', regex: /contando a Mash como el sexto/i },
      { label: 'Artefacto borrador Chainsaw Man', regex: /No — ¿cuánto/i },
      { label: 'Enum lista fuera de paréntesis Yu Yu Hakusho', regex: /Raizen,\s*Mukuro y Yomi/i },
      { label: 'Enum lista fuera de paréntesis Toman', regex: /Mikey,\s*Draken,\s*Baji/i },
    ];

    for (const entry of ALL_LORE_QUESTIONS) {
      for (const { label, regex } of bannedPatterns) {
        expect(
          regex.test(entry.pregunta),
          `Spoiler detectado (${label}) en [${entry.anime}]: ${entry.pregunta}`
        ).toBe(false);
      }
    }
  });

  it('no revela la respuesta con paréntesis de conversión, enumeraciones completas ni cifras literales de >= 100', () => {
    const conversionParenRe = /\([^)]*(?:minutos?|segundos?|semanas?|victorias?|derrotas?|equivale|toneladas? cada|sobre 100)[^)]*\)/i;
    const exactMatchAllowed = new Set<string>([
      // Excepciones legítimas donde la cifra de la pregunta no regala la respuesta
    ]);

    for (const entry of ALL_LORE_QUESTIONS) {
      const p = entry.pregunta;
      // 1. Longitud máxima arcade razonable tras limpieza
      expect(
        p.length,
        `Pregunta demasiado larga (${p.length} chars) en [${entry.anime}]: ${p}`
      ).toBeLessThanOrEqual(125);

      // 2. Sin conversiones o pistas numéricas evidentes dentro de paréntesis
      expect(
        conversionParenRe.test(p),
        `Paréntesis con conversión/pista sospechosa en [${entry.anime}]: ${p}`
      ).toBe(false);

      // 3. Sin listas enumeradas en paréntesis cuando la pregunta pide contar elementos (no unidades como cm/años/días)
      if (
        /^¿(cuántos|cuántas|en cuántas|en cuántos)/i.test(p.trim()) &&
        !/^¿(cuántos|cuántas)\s+(centímetros|metros|años|días|segundos|minutos|horas|bytes|puntos|berries|yenes|grados|toneladas|kilos|libras|milímetros)\b/i.test(
          p.trim()
        )
      ) {
        const parens = p.match(/\([^)]+\)/g) ?? [];
        for (const par of parens) {
          expect(
            /,\s*|(?:\s+y\s+)/i.test(par),
            `Enumeración en paréntesis que puede delatar el conteo (${entry.respuesta_exacta}) en [${entry.anime}]: ${p}`
          ).toBe(false);
        }
      }

      // 4. Ninguna respuesta entera >= 100 aparece literalmente dentro de la propia pregunta
      if (entry.respuesta_exacta >= 100 && Number.isInteger(entry.respuesta_exacta)) {
        const key = `${entry.anime}:${entry.respuesta_exacta}`;
        if (!exactMatchAllowed.has(key)) {
          const literalRe = new RegExp(`(?<!\\d)${entry.respuesta_exacta}(?!\\d)`);
          expect(
            literalRe.test(p),
            `Respuesta literal (${entry.respuesta_exacta}) expuesta en [${entry.anime}]: ${p}`
          ).toBe(false);
        }
      }
    }
  });
});
