import type { TutorialModeId } from '../utils/modeTutorialStorage';

export type TutorialGuideAvatarId =
  | 'luffy_strawhat'
  | 'naruto_uzumaki'
  | 'goku_saiyan';

export type TutorialSpriteAnimation = 'idle' | 'climb' | 'land' | 'victory';

export interface ModeTutorialStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly avatarId: TutorialGuideAvatarId;
  readonly animation: TutorialSpriteAnimation;
  readonly badge?: string;
}

export interface ModeTutorialDefinition {
  readonly modeId: TutorialModeId;
  readonly version: number;
  readonly title: string;
  readonly subtitle?: string;
  readonly finishLabel: string;
  readonly steps: readonly ModeTutorialStep[];
}

export const ALL_TUTORIAL_MODE_IDS: readonly TutorialModeId[] = [
  'classic',
  'infinite',
  'daily',
  'versus',
  'survival',
  'tower-rush',
  'tournament',
] as const;

export const MODE_TUTORIALS: Record<TutorialModeId, ModeTutorialDefinition> = {
  classic: {
    modeId: 'classic',
    version: 1,
    title: 'Modo Clásico',
    subtitle: '7 pisos para llegar a la cima',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'classic-1',
        title: 'Escala la torre',
        body: 'Responde correctamente para subir de piso. Tienes 7 pisos para ganar.',
        avatarId: 'luffy_strawhat',
        animation: 'climb',
        badge: '7 pisos',
      },
      {
        id: 'classic-2',
        title: 'Respuestas únicas',
        body: 'No puedes repetir respuestas ya usadas en la misma partida.',
        avatarId: 'luffy_strawhat',
        animation: 'idle',
        badge: 'Sin repetir',
      },
      {
        id: 'classic-3',
        title: 'Contra el reloj',
        body: 'Cada piso tiene límite de tiempo. Llega al piso 7 para conquistar la torre.',
        avatarId: 'luffy_strawhat',
        animation: 'victory',
        badge: '30s / piso',
      },
    ],
  },
  infinite: {
    modeId: 'infinite',
    version: 1,
    title: 'Modo Infinito',
    subtitle: 'Escalada sin límite',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'infinite-1',
        title: 'Sin cima final',
        body: 'Sube tantos pisos como puedas mientras la dificultad aumenta.',
        avatarId: 'luffy_strawhat',
        animation: 'climb',
        badge: 'Infinito',
      },
      {
        id: 'infinite-2',
        title: 'Respuestas selladas',
        body: 'Cada acierto bloquea esa respuesta para el resto de la partida.',
        avatarId: 'luffy_strawhat',
        animation: 'land',
        badge: 'Estrategia',
      },
      {
        id: 'infinite-3',
        title: 'Supera tu récord',
        body: 'La partida termina cuando se agota el tiempo o te rindes. Tu mejor piso se guarda.',
        avatarId: 'luffy_strawhat',
        animation: 'victory',
        badge: 'Récord',
      },
    ],
  },
  daily: {
    modeId: 'daily',
    version: 1,
    title: 'Reto Diario',
    subtitle: 'Torre global Experto',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'daily-1',
        title: 'Mismo reto para todos',
        body: 'Cada día UTC hay una torre de 7 pisos en dificultad Experto.',
        avatarId: 'naruto_uzumaki',
        animation: 'idle',
        badge: 'Diario UTC',
      },
      {
        id: 'daily-2',
        title: 'Un intento oficial',
        body: 'Cada piso dura 30 segundos y la partida se valida en el servidor.',
        avatarId: 'naruto_uzumaki',
        animation: 'climb',
        badge: '30s / piso',
      },
      {
        id: 'daily-3',
        title: 'Ranking diario',
        body: 'Compite por completar más pisos en el menor tiempo posible.',
        avatarId: 'naruto_uzumaki',
        animation: 'victory',
        badge: 'Ranking',
      },
    ],
  },
  versus: {
    modeId: 'versus',
    version: 1,
    title: 'Versus Online',
    subtitle: 'Duelo simultáneo',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'versus-1',
        title: 'Todos a la vez',
        body: 'Todos los jugadores reciben la misma pregunta al mismo tiempo.',
        avatarId: 'goku_saiyan',
        animation: 'idle',
        badge: 'Simultáneo',
      },
      {
        id: 'versus-2',
        title: 'Sella respuestas',
        body: 'Las respuestas correctas se sellan para los demás en la misma torre.',
        avatarId: 'goku_saiyan',
        animation: 'climb',
        badge: 'Selladas',
      },
      {
        id: 'versus-3',
        title: 'Muerte súbita',
        body: 'Si hay empate en la cima, se juega Muerte Súbita para decidir al ganador.',
        avatarId: 'goku_saiyan',
        animation: 'victory',
        badge: 'Podio',
      },
    ],
  },
  survival: {
    modeId: 'survival',
    version: 1,
    title: 'Supervivencia',
    subtitle: 'Último en pie',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'survival-1',
        title: 'Turnos y vidas',
        body: 'Cada jugador tiene vidas limitadas. Fallar o agotarse el tiempo resta una vida.',
        avatarId: 'naruto_uzumaki',
        animation: 'idle',
        badge: 'Vidas',
      },
      {
        id: 'survival-2',
        title: 'Ruleta de temáticas',
        body: 'Cuando alguien cae, gira la ruleta y cambia la temática para la siguiente torre.',
        avatarId: 'naruto_uzumaki',
        animation: 'land',
        badge: 'Ruleta',
      },
      {
        id: 'survival-3',
        title: 'Sobrevive al final',
        body: 'Gana el último jugador que conserve al menos una vida.',
        avatarId: 'naruto_uzumaki',
        animation: 'victory',
        badge: 'Último en pie',
      },
    ],
  },
  'tower-rush': {
    modeId: 'tower-rush',
    version: 1,
    title: 'Tower Rush',
    subtitle: 'Carrera de velocidad',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'rush-1',
        title: 'Sé el más rápido',
        body: 'Todos reciben las mismas preguntas. Sube antes que tus rivales.',
        avatarId: 'goku_saiyan',
        animation: 'climb',
        badge: 'Velocidad',
      },
      {
        id: 'rush-2',
        title: 'Reintentos libres',
        body: 'Si fallas puedes seguir intentando en el mismo piso sin rendición.',
        avatarId: 'goku_saiyan',
        animation: 'land',
        badge: 'Sin rendirse',
      },
      {
        id: 'rush-3',
        title: 'Completa la torre',
        body: 'Gana quien complete primero todos los pisos de la carrera.',
        avatarId: 'goku_saiyan',
        animation: 'victory',
        badge: 'Carrera',
      },
    ],
  },
  tournament: {
    modeId: 'tournament',
    version: 1,
    title: 'Torneo Online',
    subtitle: 'Eliminación directa',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'tournament-1',
        title: 'Mínimo 4 jugadores',
        body: 'Crea o únete con código en torneos de 4, 8 o 16 jugadores.',
        avatarId: 'goku_saiyan',
        animation: 'idle',
        badge: '4 / 8 / 16',
      },
      {
        id: 'tournament-2',
        title: 'Rondas simultáneas',
        body: 'Cada ronda cruza a los jugadores en mesas Versus al mismo tiempo.',
        avatarId: 'goku_saiyan',
        animation: 'climb',
        badge: '1v1',
      },
      {
        id: 'tournament-3',
        title: 'Avanza en la llave',
        body: 'Quien gana avanza de ronda. La siguiente empieza cuando terminan todas las mesas.',
        avatarId: 'naruto_uzumaki',
        animation: 'land',
        badge: 'Barrera',
      },
      {
        id: 'tournament-4',
        title: 'Un solo campeón',
        body: 'Los eliminados pueden seguir la llave como espectadores hasta la gran final.',
        avatarId: 'luffy_strawhat',
        animation: 'victory',
        badge: 'Campeón',
      },
    ],
  },
};

export function getModeTutorial(modeId: TutorialModeId): ModeTutorialDefinition {
  return MODE_TUTORIALS[modeId];
}
