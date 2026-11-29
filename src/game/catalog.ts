import type { TopicDefinition } from './types.ts';

export const CATEGORY_TOPICS: TopicDefinition[] = [
  // Géneros principales (12)
  {
    id: 'shonen',
    name: 'Shonen',
    mode: 'category',
    group: 'genre',
    subtitle: 'Combate, superación y grandes torneos',
    jpKicker: '少年',
    keywords: ['shonen', 'batalla', 'jump', 'peleas', 'accion'],
  },
  {
    id: 'seinen',
    name: 'Seinen',
    mode: 'category',
    group: 'genre',
    subtitle: 'Tramas maduras, dilemas y mundos crudos',
    jpKicker: '青年',
    keywords: ['seinen', 'berserk', 'vinland', 'monster', 'adulto'],
  },
  {
    id: 'isekai',
    name: 'Isekai',
    mode: 'category',
    group: 'genre',
    subtitle: 'Reencarnación y viajes a otros mundos',
    jpKicker: '異世界',
    keywords: ['isekai', 'otro mundo', 'reencarnacion', 'sao', 're zero'],
  },
  {
    id: 'romance',
    name: 'Romance',
    mode: 'category',
    group: 'genre',
    subtitle: 'Confesiones, parejas y dramas escolares',
    jpKicker: '恋愛',
    keywords: ['romance', 'amor', 'kaguya', 'toradora', 'horimiya'],
  },
  {
    id: 'deportes',
    name: 'Deportes',
    mode: 'category',
    group: 'genre',
    subtitle: 'Spokon, espíritu de equipo y rivalidades',
    jpKicker: 'スポーツ',
    keywords: ['deportes', 'spokon', 'futbol', 'basquet', 'voley', 'boxeo'],
  },
  {
    id: 'accion-aventura',
    name: 'Acción y aventura',
    mode: 'category',
    group: 'genre',
    subtitle: 'Expediciones épicas y batallas memorables',
    jpKicker: '冒険',
    keywords: ['accion', 'aventura', 'viaje', 'combate', 'tesoro'],
  },
  {
    id: 'fantasia',
    name: 'Fantasía',
    mode: 'category',
    group: 'genre',
    subtitle: 'Hechicería, gremios y reinos míticos',
    jpKicker: '幻想',
    keywords: ['fantasia', 'magia', 'dragones', 'elfos', 'alquimia'],
  },
  {
    id: 'ciencia-ficcion',
    name: 'Ciencia ficción',
    mode: 'category',
    group: 'genre',
    subtitle: 'Mechas, viajes en el tiempo y distopías',
    jpKicker: 'SF',
    keywords: ['sci-fi', 'ciencia ficcion', 'mecha', 'espacio', 'futuro'],
  },
  {
    id: 'terror-sobrenatural',
    name: 'Terror y sobrenatural',
    mode: 'category',
    group: 'genre',
    subtitle: 'Maldiciones, espectros y horror psicológico',
    jpKicker: '怪奇',
    keywords: ['terror', 'horror', 'sobrenatural', 'demonios', 'fantasmas'],
  },
  {
    id: 'misterio-psicologico',
    name: 'Misterio y psicológico',
    mode: 'category',
    group: 'genre',
    subtitle: 'Duelos de ingenio, enigmas y suspense',
    jpKicker: '推理',
    keywords: ['misterio', 'psicologico', 'detective', 'suspense', 'thriller'],
  },
  {
    id: 'comedia',
    name: 'Comedia',
    mode: 'category',
    group: 'genre',
    subtitle: 'Parodia, absurdo y risas sin filtro',
    jpKicker: '喜劇',
    keywords: ['comedia', 'humor', 'gintama', 'konosuba', 'spy'],
  },
  {
    id: 'slice-of-life',
    name: 'Slice of Life',
    mode: 'category',
    group: 'genre',
    subtitle: 'Calma cotidiana, clubes y amistad',
    jpKicker: '日常',
    keywords: ['slice of life', 'cotidiano', 'k-on', 'bocchi', 'yuru camp'],
  },

  // Categorías adicionales (7)
  {
    id: 'personajes',
    name: 'Personajes',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Héroes, mentores y secundarios icónicos',
    jpKicker: '人物',
    keywords: ['personajes', 'characters', 'heroes', 'mentores'],
  },
  {
    id: 'antagonistas',
    name: 'Antagonistas',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Villanos legendarios y mentes maestras',
    jpKicker: '敵役',
    keywords: ['antagonistas', 'villanos', 'enemigos', 'jefes'],
  },
  {
    id: 'protagonistas',
    name: 'Protagonistas',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Líderes que definen cada gran historia',
    jpKicker: '主人公',
    keywords: ['protagonistas', 'mc', 'principales', 'heroes'],
  },
  {
    id: 'poderes-habilidades',
    name: 'Poderes y habilidades',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Técnicas definitivas y sistemas de energía',
    jpKicker: '能力',
    keywords: ['poderes', 'tecnicas', 'ataques', 'habilidades', 'magia'],
  },
  {
    id: 'organizaciones-grupos',
    name: 'Organizaciones y grupos',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Tripulaciones, gremios y facciones secretas',
    jpKicker: '組織',
    keywords: ['organizaciones', 'grupos', 'gremios', 'facciones', 'akatsuki'],
  },
  {
    id: 'cultura-general',
    name: 'Cultura general del anime',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Clásicos, premios, música y términos',
    jpKicker: '文化',
    keywords: ['cultura', 'general', 'historia', 'clasicos', 'otaku'],
  },
  {
    id: 'manga-adaptaciones',
    name: 'Manga y adaptaciones',
    mode: 'category',
    group: 'knowledge',
    subtitle: 'Mangakas, revistas y obras adaptadas',
    jpKicker: '漫画',
    keywords: ['manga', 'mangakas', 'revistas', 'adaptaciones', 'novelas'],
  },
];

export const FRANCHISE_TOPICS: TopicDefinition[] = [
  {
    id: 'naruto',
    name: 'Naruto',
    mode: 'franchise',
    subtitle: 'Shinobis, aldeas ocultas y técnicas ninja',
    jpKicker: 'ナルト',
    keywords: ['naruto', 'shippuden', 'konoha', 'uzumaki', 'akatsuki'],
  },
  {
    id: 'one-piece',
    name: 'One Piece',
    mode: 'franchise',
    subtitle: 'Piratas, Frutas del Diablo y el Grand Line',
    jpKicker: 'ワンピース',
    keywords: ['one piece', 'luffy', 'sombrero de paja', 'marina', 'yonko'],
  },
  {
    id: 'dragon-ball',
    name: 'Dragon Ball',
    mode: 'franchise',
    subtitle: 'Saiyajins, torneos y guerreros Z',
    jpKicker: 'ドラゴンボール',
    keywords: ['dragon ball', 'goku', 'vegeta', 'dbz', 'super'],
  },
  {
    id: 'bleach',
    name: 'Bleach',
    mode: 'franchise',
    subtitle: 'Shinigamis, Zanpakuto y la Sociedad de Almas',
    jpKicker: 'ブリーチ',
    keywords: ['bleach', 'ichigo', 'bankai', 'gotei 13', 'espada'],
  },
  {
    id: 'attack-on-titan',
    name: 'Attack on Titan',
    mode: 'franchise',
    subtitle: 'Titanes, murallas y el Cuerpo de Exploración',
    jpKicker: '進撃の巨人',
    keywords: ['attack on titan', 'shingeki no kyojin', 'aot', 'eren', 'levi'],
  },
  {
    id: 'demon-slayer',
    name: 'Demon Slayer',
    mode: 'franchise',
    subtitle: 'Respiraciones, Pilares y Doce Lunas',
    jpKicker: '鬼滅の刃',
    keywords: ['demon slayer', 'kimetsu no yaiba', 'tanjiro', 'hashira', 'muzan'],
  },
  {
    id: 'jujutsu-kaisen',
    name: 'Jujutsu Kaisen',
    mode: 'franchise',
    subtitle: 'Hechiceros, maldiciones y expansiones de dominio',
    jpKicker: '呪術廻戦',
    keywords: ['jujutsu kaisen', 'jjk', 'gojo', 'sukuna', 'yuji'],
  },
  {
    id: 'my-hero-academia',
    name: 'My Hero Academia',
    mode: 'franchise',
    subtitle: 'Dones, Academia U.A. y héroes profesionales',
    jpKicker: 'ヒロアカ',
    keywords: ['my hero academia', 'boku no hero', 'mha', 'deku', 'all might'],
  },
  {
    id: 'hunter-x-hunter',
    name: 'Hunter x Hunter',
    mode: 'franchise',
    subtitle: 'Cazadores, Nen y la Brigada Fantasma',
    jpKicker: 'ハンター',
    keywords: ['hunter x hunter', 'hxh', 'gon', 'killua', 'nen', 'hisoka'],
  },
  {
    id: 'fullmetal-alchemist',
    name: 'Fullmetal Alchemist',
    mode: 'franchise',
    subtitle: 'Alquimia, Amestris y los Homúnculos',
    jpKicker: '鋼の錬金術師',
    keywords: ['fullmetal alchemist', 'fma', 'fmab', 'edward', 'elric'],
  },
  {
    id: 'one-punch-man',
    name: 'One Punch Man',
    mode: 'franchise',
    subtitle: 'Asociación de Héroes y amenazas nivel Dragón',
    jpKicker: 'ワンパンマン',
    keywords: ['one punch man', 'opm', 'saitama', 'genos', 'garou'],
  },
  {
    id: 'haikyuu',
    name: 'Haikyuu!!',
    mode: 'franchise',
    subtitle: 'Karasuno, voleibol y torneos nacionales',
    jpKicker: 'ハイキュー',
    keywords: ['haikyuu', 'haikyu', 'hinata', 'kageyama', 'karasuno'],
  },
  {
    id: 'blue-lock',
    name: 'Blue Lock',
    mode: 'franchise',
    subtitle: 'Delanteros egoístas y evolución en el campo',
    jpKicker: 'ブルーロック',
    keywords: ['blue lock', 'isagi', 'bachira', 'rin', 'nagi', 'futbol'],
  },
  {
    id: 'chainsaw-man',
    name: 'Chainsaw Man',
    mode: 'franchise',
    subtitle: 'Demonios, Seguridad Pública y contratos letales',
    jpKicker: 'チェンソーマン',
    keywords: ['chainsaw man', 'csm', 'denji', 'makima', 'power', 'pochita'],
  },
  {
    id: 'frieren',
    name: 'Frieren',
    mode: 'franchise',
    subtitle: 'Magia milenaria y viaje tras vencer al Rey Demonio',
    jpKicker: 'フリーレン',
    keywords: ['frieren', 'fern', 'stark', 'himmel', 'sousou no frieren'],
  },
  {
    id: 'black-clover',
    name: 'Black Clover',
    mode: 'franchise',
    subtitle: 'Grimorios, Caballeros Mágicos y Toros Negros',
    jpKicker: 'ブラッククローバー',
    keywords: ['black clover', 'asta', 'yuno', 'yami', 'rey mago'],
  },
  {
    id: 'jojos-bizarre-adventure',
    name: "JoJo's Bizarre Adventure",
    mode: 'franchise',
    subtitle: 'Linaje Joestar, Hamon, Stands y Steel Ball Run',
    jpKicker: 'ジョジョ',
    keywords: [
      'jojo',
      'jojos',
      'bizarre adventure',
      'joestar',
      'jotaro',
      'dio',
      'stands',
      'hamon',
      'steel ball run',
      'giorno',
      'joseph',
      'josuke',
      'jolyne',
      'johnny',
    ],
  },
];

export const ALL_TOPICS: TopicDefinition[] = [
  ...CATEGORY_TOPICS,
  ...FRANCHISE_TOPICS,
];

export function getTopicById(topicId: string): TopicDefinition | undefined {
  return ALL_TOPICS.find((topic) => topic.id === topicId);
}

export function searchTopics(
  topics: TopicDefinition[],
  query: string
): TopicDefinition[] {
  const normalized = query
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!normalized) return topics;

  return topics.filter((topic) => {
    const haystack = [topic.name, topic.subtitle, ...topic.keywords]
      .join(' ')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(normalized);
  });
}

export function pickRandomTopic(mode?: 'category' | 'franchise'): TopicDefinition {
  const pool =
    mode === 'category'
      ? CATEGORY_TOPICS
      : mode === 'franchise'
        ? FRANCHISE_TOPICS
        : ALL_TOPICS;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}
