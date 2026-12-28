export type ConcreteDifficulty = 'facil' | 'medio' | 'dificil';

export type LoreCategory =
  | 'organizacion'
  | 'recompensa'
  | 'edad'
  | 'altura'
  | 'tecnica'
  | 'dorsal'
  | 'poder'
  | 'historia'
  | 'record';

export interface LoreEntry {
  pregunta: string;
  respuesta_exacta: number;
  anime: string;
  aliases: string[];
  explicacion: string;
  dificultad: ConcreteDifficulty;
  categoria: LoreCategory;
  wikiUrl: string;
  esMangaAvanzado?: boolean;
}

export type CompactLoreTuple = [
  dificultad: ConcreteDifficulty,
  categoria: LoreCategory,
  respuesta_exacta: number,
  pregunta: string,
  explicacion: string,
  esMangaAvanzado?: boolean,
];

export function buildAnimeLore(
  anime: string,
  wikiUrl: string,
  aliases: string[],
  items: CompactLoreTuple[],
): LoreEntry[] {
  return items.map(
    ([dificultad, categoria, respuesta_exacta, pregunta, explicacion, esMangaAvanzado]) => ({
      anime,
      wikiUrl,
      aliases,
      dificultad,
      categoria,
      respuesta_exacta,
      pregunta,
      explicacion,
      esMangaAvanzado: Boolean(esMangaAvanzado),
    }),
  );
}
