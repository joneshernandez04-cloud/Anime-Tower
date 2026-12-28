/**
 * Utilidades de precisión decimal exacta (escala fija 10^6 con BigInt)
 * y normalización de texto para Capitán Otaku.
 *
 * Evita errores de coma flotante binaria en comparaciones como:
 * 0.2 <= 0.2, 1.048596 <= 1.048596, 5.5 > 5.4, 5.4 <= 5.5.
 */

export const MAX_DECIMAL_PLACES = 6;
export const DECIMAL_SCALE = 1_000_000n;
export const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
export const MAX_SCALED_VALUE = MAX_SAFE_INTEGER_BIGINT * DECIMAL_SCALE;

export interface ParsedCanonicalDecimal {
  readonly canonical: string;
  readonly scaled: bigint;
}

export type ParseCanonicalDecimalResult =
  | { readonly ok: true; readonly value: ParsedCanonicalDecimal }
  | {
      readonly ok: false;
      readonly reason:
        | 'EMPTY'
        | 'INVALID_FORMAT'
        | 'NON_FINITE'
        | 'NON_POSITIVE'
        | 'TOO_MANY_DECIMALS'
        | 'EXCEEDS_MAX_SAFE';
    };

export function normalizeTextKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Convierte un número o cadena decimal exacta (máximo 6 decimales, > 0, <= Number.MAX_SAFE_INTEGER)
 * a su representación canónica sin redondear ni truncar.
 */
export function parseCanonicalDecimal(
  input: number | string
): ParseCanonicalDecimalResult {
  let raw: string;

  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      return { ok: false, reason: 'NON_FINITE' };
    }
    if (input <= 0) {
      return { ok: false, reason: 'NON_POSITIVE' };
    }
    // Evitar notación científica en JS para números pequeños/grandes seguros
    raw = input.toString();
    if (raw.includes('e') || raw.includes('E')) {
      raw = expandScientificNotation(raw);
    }
  } else if (typeof input === 'string') {
    raw = input.trim();
    if (raw.length === 0) {
      return { ok: false, reason: 'EMPTY' };
    }
    if (/^(nan|infinity|-infinity|\+infinity)$/i.test(raw)) {
      return { ok: false, reason: 'NON_FINITE' };
    }
  } else {
    return { ok: false, reason: 'INVALID_FORMAT' };
  }

  // Rechazar negativos y signos inválidos
  if (raw.startsWith('-')) {
    return { ok: false, reason: 'NON_POSITIVE' };
  }

  // Aceptar solo formato decimal estricto con punto (o entero)
  if (!/^\d+(?:\.\d+)?$/.test(raw)) {
    return { ok: false, reason: 'INVALID_FORMAT' };
  }

  const [rawInt, rawFrac = ''] = raw.split('.');

  // Conservar ceros significativos y eliminar ceros a la derecha de la fracción
  const trimmedInt = rawInt.replace(/^0+(?=\d)/, '');
  const trimmedFrac = rawFrac.replace(/0+$/, '');

  if (trimmedFrac.length > MAX_DECIMAL_PLACES) {
    return { ok: false, reason: 'TOO_MANY_DECIMALS' };
  }

  const intBig = BigInt(trimmedInt);
  const fracPadded = trimmedFrac.padEnd(MAX_DECIMAL_PLACES, '0');
  const fracBig = BigInt(fracPadded);
  const scaled = intBig * DECIMAL_SCALE + fracBig;

  if (scaled <= 0n) {
    return { ok: false, reason: 'NON_POSITIVE' };
  }

  if (scaled > MAX_SCALED_VALUE) {
    return { ok: false, reason: 'EXCEEDS_MAX_SAFE' };
  }

  const canonical = trimmedFrac.length > 0 ? `${trimmedInt}.${trimmedFrac}` : trimmedInt;
  return {
    ok: true,
    value: { canonical, scaled },
  };
}

function expandScientificNotation(sci: string): string {
  const match = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(sci);
  if (!match) return sci;
  const intPart = match[1];
  const fracPart = match[2] ?? '';
  const exp = Number(match[3]);
  if (!Number.isFinite(exp)) return sci;
  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp;

  if (decimalPos <= 0) {
    return `0.${'0'.repeat(-decimalPos)}${digits}`;
  }
  if (decimalPos >= digits.length) {
    return `${digits}${'0'.repeat(decimalPos - digits.length)}`;
  }
  return `${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`;
}

/**
 * Comparación exacta entre dos valores escalados BigInt:
 * Devuelve -1 si a < b, 0 si a === b, 1 si a > b.
 */
export function compareScaledDecimals(a: bigint, b: bigint): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Regla de Capitán Otaku: sobrevive si bid <= exactAnswer (incluye igualdad exacta).
 */
export function doesBidSurvive(bidScaled: bigint, exactScaled: bigint): boolean {
  return bidScaled <= exactScaled;
}
