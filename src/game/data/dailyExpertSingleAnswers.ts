export const DAILY_EXPERT_SINGLE_SCHEMA_VERSION = '1.0.0' as const;

export interface DailyExpertSingleAnswerEntry {
  readonly id: string;
  readonly topicId: string;
  readonly prompt: string;
  readonly canonicalId: string;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
  readonly mostObviousAnswer: string;
  readonly evidence: string;
  readonly curationNotes: string;
  readonly verifiedAt: string; // YYYY-MM-DD (UTC)
  readonly schemaVersion: typeof DAILY_EXPERT_SINGLE_SCHEMA_VERSION;
}

/**
 * Curated pilot bank of strictly unambiguous, single-canonical-entity questions
 * reserved exclusively for Floor 7 of the Expert Daily Challenge.
 *
 * Pilot coverage: 10 eligible franchise topics x 2 verified entries = 20 questions.
 * Every entry maps all aliases strictly to a single canonicalId.
 */
export const DAILY_EXPERT_SINGLE_ANSWERS: Readonly<
  Record<string, readonly DailyExpertSingleAnswerEntry[]>
> = Object.freeze({
  'one-punch-man': [
    {
      id: 'opm-single-1',
      topicId: 'one-punch-man',
      prompt:
        '¿Qué personaje de One-Punch Man es la heroína rango 1 de la Clase B y líder del Grupo Ventisca?',
      canonicalId: 'fubuki',
      canonicalName: 'Fubuki',
      aliases: ['Ventisca Infernal', 'Hellish Blizzard', 'Blizzard of Hell'],
      mostObviousAnswer: 'Fubuki',
      evidence:
        'Manga y anime de One-Punch Man: Fubuki ocupa de forma única el rango 1 de Clase B y lidera el Grupo Ventisca.',
      curationNotes:
        'Unicidad canónica verificada. No confundir con Tatsumaki (Clase S rango 2).',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'opm-single-2',
      topicId: 'one-punch-man',
      prompt:
        '¿Qué héroe de One-Punch Man ocupa el rango 1 de la Clase A y bloquea el ascenso de otros héroes hacia la Clase S?',
      canonicalId: 'amai-mask',
      canonicalName: 'Amai Mask',
      aliases: ['Sweet Mask', 'Mascara Dulce', 'Máscara Dulce', 'Handsomely Masked Sweet Mask'],
      mostObviousAnswer: 'Amai Mask',
      evidence:
        'Asociación de Héroes en One-Punch Man: Amai Mask mantiene el rango 1 de Clase A como filtro deliberado.',
      curationNotes:
        'Unicidad canónica verificada. Solo un titular en el rango 1 de Clase A.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  'attack-on-titan': [
    {
      id: 'aot-single-1',
      topicId: 'attack-on-titan',
      prompt:
        '¿Qué personaje de Attack on Titan hereda simultáneamente el Titán de Ataque y el Titán Fundador de su padre Grisha Jaeger?',
      canonicalId: 'eren-jaeger',
      canonicalName: 'Eren Jaeger',
      aliases: ['Eren Yeager', 'Eren'],
      mostObviousAnswer: 'Eren Jaeger',
      evidence:
        'Canon de Shingeki no Kyojin: Grisha transfiere ambos titanes exclusivamente a Eren Jaeger.',
      curationNotes:
        'Unicidad canónica verificada. Todos los alias remiten a la misma entidad.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'aot-single-2',
      topicId: 'attack-on-titan',
      prompt:
        '¿Qué comandante del Cuerpo de Exploración pierde el brazo derecho al ser mordido por un titán durante el rescate de Eren y ordena seguir avanzando?',
      canonicalId: 'erwin-smith',
      canonicalName: 'Erwin Smith',
      aliases: ['Erwin', 'Comandante Erwin'],
      mostObviousAnswer: 'Erwin Smith',
      evidence:
        'Arco del Choque de Titanes (Attack on Titan): Erwin Smith pierde el brazo derecho y continúa la carga.',
      curationNotes:
        'Unicidad canónica verificada. Especifica cargo y evento exacto.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  haikyuu: [
    {
      id: 'haikyuu-single-1',
      topicId: 'haikyuu',
      prompt:
        '¿Qué armador del Karasuno recibió el apodo de "Rey de la Cancha" durante su etapa en Kitagawa Daiichi?',
      canonicalId: 'tobio-kageyama',
      canonicalName: 'Tobio Kageyama',
      aliases: ['Kageyama', 'Kageyama Tobio'],
      mostObviousAnswer: 'Tobio Kageyama',
      evidence:
        'Canon de Haikyuu!!: el apodo "Rey de la Cancha" pertenece únicamente a Tobio Kageyama.',
      curationNotes:
        'Unicidad canónica verificada. Sin otro jugador con ese apodo en la serie.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'haikyuu-single-2',
      topicId: 'haikyuu',
      prompt:
        '¿Qué líbero del Karasuno es apodado la "Deidad Guardiana" del equipo en Haikyuu!!?',
      canonicalId: 'yu-nishinoya',
      canonicalName: 'Yu Nishinoya',
      aliases: ['Nishinoya', 'Yuu Nishinoya', 'Noya'],
      mostObviousAnswer: 'Yu Nishinoya',
      evidence:
        'Canon de Haikyuu!!: Yu Nishinoya es el único líbero del Karasuno reconocido como la "Deidad Guardiana".',
      curationNotes:
        'Unicidad canónica verificada. Alias incluyen romanización alternativa "Yuu".',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  'blue-lock': [
    {
      id: 'bluelock-single-1',
      topicId: 'blue-lock',
      prompt:
        '¿Quién es el director e ideólogo principal del proyecto Blue Lock encargado de crear al mejor delantero de Japón?',
      canonicalId: 'jinpachi-ego',
      canonicalName: 'Jinpachi Ego',
      aliases: ['Ego Jinpachi', 'Ego'],
      mostObviousAnswer: 'Jinpachi Ego',
      evidence:
        'Canon de Blue Lock: Jinpachi Ego es el único director del programa desde el episodio 1.',
      curationNotes:
        'Unicidad canónica verificada. Anri Teieri es impulsora administrativa, no directora e ideóloga principal.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'bluelock-single-2',
      topicId: 'blue-lock',
      prompt:
        '¿Qué delantero de Blue Lock anota el gol decisivo de la victoria del equipo Blue Lock Eleven contra la selección sub-20 de Japón?',
      canonicalId: 'yoichi-isagi',
      canonicalName: 'Yoichi Isagi',
      aliases: ['Isagi', 'Isagi Yoichi'],
      mostObviousAnswer: 'Yoichi Isagi',
      evidence:
        'Final del partido Blue Lock Eleven vs Japón Sub-20: Yoichi Isagi marca el gol del 4-3 definitivo.',
      curationNotes:
        'Unicidad canónica verificada. Evento único de cierre del arco Sub-20.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  bleach: [
    {
      id: 'bleach-single-1',
      topicId: 'bleach',
      prompt:
        '¿Qué capitán del Gotei 13 lidera la Sexta División durante la saga de la Sociedad de Almas y es hermano adoptivo de Rukia Kuchiki?',
      canonicalId: 'byakuya-kuchiki',
      canonicalName: 'Byakuya Kuchiki',
      aliases: ['Byakuya', 'Kuchiki Byakuya'],
      mostObviousAnswer: 'Byakuya Kuchiki',
      evidence:
        'Canon de Bleach: Byakuya Kuchiki es el único capitán de la Sexta División y hermano adoptivo de Rukia.',
      curationNotes:
        'Unicidad canónica verificada. Sin ambigüedad de época gracias al anclaje a la saga.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'bleach-single-2',
      topicId: 'bleach',
      prompt:
        '¿Qué capitán de la Quinta División finge su muerte en la Sociedad de Almas y posee la Zanpakuto Kyoka Suigetsu?',
      canonicalId: 'sosuke-aizen',
      canonicalName: 'Sosuke Aizen',
      aliases: ['Aizen', 'Aizen Sosuke', 'Sōsuke Aizen'],
      mostObviousAnswer: 'Sosuke Aizen',
      evidence:
        'Saga de la Sociedad de Almas (Bleach): Sosuke Aizen es el único portador de Kyoka Suigetsu.',
      curationNotes:
        'Unicidad canónica verificada. La Zanpakuto identifica de forma única al personaje.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  'demon-slayer': [
    {
      id: 'ds-single-1',
      topicId: 'demon-slayer',
      prompt:
        '¿Quién es el progenitor original de los demonios y líder supremo de las Doce Lunas Demoníacas en Demon Slayer?',
      canonicalId: 'muzan-kibutsuji',
      canonicalName: 'Muzan Kibutsuji',
      aliases: ['Muzan', 'Kibutsuji Muzan'],
      mostObviousAnswer: 'Muzan Kibutsuji',
      evidence:
        'Canon de Kimetsu no Yaiba: Muzan Kibutsuji es el primer demonio y único creador de las Doce Lunas.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'ds-single-2',
      topicId: 'demon-slayer',
      prompt:
        '¿Qué Pilar del Cuerpo de Exterminio de Demonios es ciego y domina la Respiración de la Roca?',
      canonicalId: 'gyomei-himejima',
      canonicalName: 'Gyomei Himejima',
      aliases: ['Gyomei', 'Himejima Gyomei', 'Pilar de la Roca'],
      mostObviousAnswer: 'Gyomei Himejima',
      evidence:
        'Canon de Kimetsu no Yaiba: Gyomei Himejima es el único Pilar de la Roca y ciego.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  'chainsaw-man': [
    {
      id: 'csm-single-1',
      topicId: 'chainsaw-man',
      prompt:
        '¿Qué personaje de Chainsaw Man es la encarnación del Demonio del Control que dirige la División Especial 4 en la Parte 1?',
      canonicalId: 'makima',
      canonicalName: 'Makima',
      aliases: ['Demonio del Control'],
      mostObviousAnswer: 'Makima',
      evidence:
        'Parte 1 de Chainsaw Man: Makima es exclusivamente el Demonio del Control a cargo de la División Especial 4.',
      curationNotes:
        'Unicidad canónica verificada. Anclado a la Parte 1 para excluir a Nayuta.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'csm-single-2',
      topicId: 'chainsaw-man',
      prompt:
        '¿Qué cazador de la División Especial 4 de Chainsaw Man establece un contrato con el Demonio de la Maldición y más tarde con el Demonio del Futuro?',
      canonicalId: 'aki-hayakawa',
      canonicalName: 'Aki Hayakawa',
      aliases: ['Aki', 'Hayakawa Aki'],
      mostObviousAnswer: 'Aki Hayakawa',
      evidence:
        'Parte 1 de Chainsaw Man: Aki Hayakawa es el único personaje que contrata con ambos demonios.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  frieren: [
    {
      id: 'frieren-single-1',
      topicId: 'frieren',
      prompt:
        '¿Qué maga elfa integró el grupo del héroe Himmel que derrotó al Rey Demonio y protagoniza la obra Frieren?',
      canonicalId: 'frieren',
      canonicalName: 'Frieren',
      aliases: [],
      mostObviousAnswer: 'Frieren',
      evidence:
        'Canon de Sousou no Frieren: el grupo del héroe Himmel incluye una única maga elfa, Frieren.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'frieren-single-2',
      topicId: 'frieren',
      prompt:
        '¿Qué aprendiz humana de Frieren fue criada inicialmente por el sacerdote Heiter antes de viajar con la elfa?',
      canonicalId: 'fern',
      canonicalName: 'Fern',
      aliases: [],
      mostObviousAnswer: 'Fern',
      evidence:
        'Canon de Sousou no Frieren: Heiter adopta y cría únicamente a Fern, confiándola luego a Frieren.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  'jojos-bizarre-adventure': [
    {
      id: 'jojo-single-1',
      topicId: 'jojos-bizarre-adventure',
      prompt:
        '¿Qué protagonista principal de la Parte 3 de JoJo\'s Bizarre Adventure es usuario del Stand Star Platinum?',
      canonicalId: 'jotaro-kujo',
      canonicalName: 'Jotaro Kujo',
      aliases: ['Jotaro', 'Kujo Jotaro'],
      mostObviousAnswer: 'Jotaro Kujo',
      evidence:
        'Stardust Crusaders (Parte 3): Jotaro Kujo es el único usuario del Stand Star Platinum.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'jojo-single-2',
      topicId: 'jojos-bizarre-adventure',
      prompt:
        '¿Qué antagonista principal de la Parte 4 de JoJo\'s Bizarre Adventure vive en Morioh y utiliza el Stand Killer Queen?',
      canonicalId: 'yoshikage-kira',
      canonicalName: 'Yoshikage Kira',
      aliases: ['Kira Yoshikage', 'Kira', 'Kosaku Kawajiri'],
      mostObviousAnswer: 'Yoshikage Kira',
      evidence:
        'Diamond is Unbreakable (Parte 4): Killer Queen pertenece únicamente a Yoshikage Kira (alias Kosaku Kawajiri).',
      curationNotes:
        'Unicidad canónica verificada. "Kosaku Kawajiri" se incluye como alias de identidad adoptada por el mismo personaje.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
  'my-hero-academia': [
    {
      id: 'mha-single-1',
      topicId: 'my-hero-academia',
      prompt:
        '¿Qué héroe profesional de My Hero Academia fue conocido como el Símbolo de la Paz y es el octavo portador de One For All?',
      canonicalId: 'all-might',
      canonicalName: 'All Might',
      aliases: ['Toshinori Yagi', 'Yagi Toshinori'],
      mostObviousAnswer: 'All Might',
      evidence:
        'Canon de My Hero Academia: Toshinori Yagi (All Might) es el único octavo portador de One For All.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
    {
      id: 'mha-single-2',
      topicId: 'my-hero-academia',
      prompt:
        '¿Qué profesor titular de la clase 1-A de la U.A. en My Hero Academia posee el don Borrado (Erasure)?',
      canonicalId: 'shota-aizawa',
      canonicalName: 'Shota Aizawa',
      aliases: ['Aizawa', 'Aizawa Shota', 'Eraser Head', 'Eraserhead'],
      mostObviousAnswer: 'Shota Aizawa',
      evidence:
        'Canon de My Hero Academia: Shota Aizawa es el único profesor titular de la clase 1-A y portador de Erasure.',
      curationNotes: 'Unicidad canónica verificada.',
      verifiedAt: '2026-12-19',
      schemaVersion: DAILY_EXPERT_SINGLE_SCHEMA_VERSION,
    },
  ],
});

export function getExpertSingleAnswerEntriesForTopic(
  topicId: string
): readonly DailyExpertSingleAnswerEntry[] {
  return DAILY_EXPERT_SINGLE_ANSWERS[topicId] ?? [];
}

export function getRegisteredExpertSingleTopicIds(): string[] {
  return Object.keys(DAILY_EXPERT_SINGLE_ANSWERS);
}
