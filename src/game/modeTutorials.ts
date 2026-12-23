import type { TutorialModeId } from '../utils/modeTutorialStorage';

export interface ModeTutorialMedia {
  readonly mp4Src: string;
  readonly webmSrc: string;
  readonly posterSrc: string;
  readonly alt: string;
}

export interface ModeTutorialStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly badge?: string;
  readonly media: ModeTutorialMedia;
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
    version: 2,
    title: 'Modo Clásico',
    subtitle: '7 pisos para llegar a la cima',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'classic-1',
        title: 'Escala la torre',
        body: 'Responde correctamente para subir de piso. Tienes 7 pisos para ganar.',
        badge: '7 pisos',
        media: {
          mp4Src: '/tutorials/classic/classic-1.mp4',
          webmSrc: '/tutorials/classic/classic-1.webm',
          posterSrc: '/tutorials/classic/classic-1.poster.webp',
          alt: 'Respuesta correcta y subida del piso 1 al piso 2 en Modo Clásico.',
        },
      },
      {
        id: 'classic-2',
        title: 'Respuestas únicas',
        body: 'No puedes repetir respuestas ya usadas en la misma partida.',
        badge: 'Sin repetir',
        media: {
          mp4Src: '/tutorials/classic/classic-2.mp4',
          webmSrc: '/tutorials/classic/classic-2.webm',
          posterSrc: '/tutorials/classic/classic-2.poster.webp',
          alt: 'Aviso real al intentar repetir una respuesta ya usada en la partida.',
        },
      },
      {
        id: 'classic-3',
        title: 'Contra el reloj',
        body: 'Cada piso tiene límite de tiempo. Llega al piso 7 para conquistar la torre.',
        badge: '30s / piso',
        media: {
          mp4Src: '/tutorials/classic/classic-3.mp4',
          webmSrc: '/tutorials/classic/classic-3.webm',
          posterSrc: '/tutorials/classic/classic-3.poster.webp',
          alt: 'Piso 7 contra reloj y pantalla de torre conquistada en Modo Clásico.',
        },
      },
    ],
  },
  infinite: {
    modeId: 'infinite',
    version: 2,
    title: 'Modo Infinito',
    subtitle: 'Escalada sin límite',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'infinite-1',
        title: 'Sin cima final',
        body: 'Sube tantos pisos como puedas mientras la dificultad aumenta.',
        badge: 'Infinito',
        media: {
          mp4Src: '/tutorials/infinite/infinite-1.mp4',
          webmSrc: '/tutorials/infinite/infinite-1.webm',
          posterSrc: '/tutorials/infinite/infinite-1.poster.webp',
          alt: 'Escalada sin límite en Modo Infinito avanzando más allá del piso 4.',
        },
      },
      {
        id: 'infinite-2',
        title: 'Respuestas selladas',
        body: 'Cada acierto bloquea esa respuesta para el resto de la partida.',
        badge: 'Estrategia',
        media: {
          mp4Src: '/tutorials/infinite/infinite-2.mp4',
          webmSrc: '/tutorials/infinite/infinite-2.webm',
          posterSrc: '/tutorials/infinite/infinite-2.poster.webp',
          alt: 'Bloqueo real al intentar reutilizar una respuesta sellada en Modo Infinito.',
        },
      },
      {
        id: 'infinite-3',
        title: 'Supera tu récord',
        body: 'La partida termina cuando se agota el tiempo o te rindes. Tu mejor piso se guarda.',
        badge: 'Récord',
        media: {
          mp4Src: '/tutorials/infinite/infinite-3.mp4',
          webmSrc: '/tutorials/infinite/infinite-3.webm',
          posterSrc: '/tutorials/infinite/infinite-3.poster.webp',
          alt: 'Rendición voluntaria y pantalla de resultados con el récord guardado.',
        },
      },
    ],
  },
  daily: {
    modeId: 'daily',
    version: 2,
    title: 'Reto Diario',
    subtitle: 'Torre global Experto',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'daily-1',
        title: 'Mismo reto para todos',
        body: 'Cada día UTC cambia la temática; todos reciben el mismo reto de 7 pisos en Experto.',
        badge: 'EJEMPLO',
        media: {
          mp4Src: '/tutorials/daily/daily-1.mp4',
          webmSrc: '/tutorials/daily/daily-1.webm',
          posterSrc: '/tutorials/daily/daily-1.poster.webp',
          alt: 'Ejemplo ilustrativo del lobby del Reto Diario con 7 pisos en dificultad Experto.',
        },
      },
      {
        id: 'daily-2',
        title: 'Un intento oficial',
        body: 'Cada piso dura 30 segundos y la partida se valida en el servidor.',
        badge: '30s / piso',
        media: {
          mp4Src: '/tutorials/daily/daily-2.mp4',
          webmSrc: '/tutorials/daily/daily-2.webm',
          posterSrc: '/tutorials/daily/daily-2.poster.webp',
          alt: 'Inicio de intento oficial, reloj de 30 segundos y validación en el servidor.',
        },
      },
      {
        id: 'daily-3',
        title: 'Ranking diario',
        body: 'Compite por completar más pisos en el menor tiempo posible.',
        badge: 'EJEMPLO',
        media: {
          mp4Src: '/tutorials/daily/daily-3.mp4',
          webmSrc: '/tutorials/daily/daily-3.webm',
          posterSrc: '/tutorials/daily/daily-3.poster.webp',
          alt: 'Ejemplo ilustrativo del panel de ranking diario con posiciones y tiempos.',
        },
      },
    ],
  },
  versus: {
    modeId: 'versus',
    version: 2,
    title: 'Versus Online',
    subtitle: 'Duelo simultáneo',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'versus-1',
        title: 'Todos a la vez',
        body: 'Todos los jugadores reciben la misma pregunta al mismo tiempo.',
        badge: 'Simultáneo',
        media: {
          mp4Src: '/tutorials/versus/versus-1.mp4',
          webmSrc: '/tutorials/versus/versus-1.webm',
          posterSrc: '/tutorials/versus/versus-1.poster.webp',
          alt: 'Dos jugadores recibiendo la misma pregunta simultáneamente en Versus Online.',
        },
      },
      {
        id: 'versus-2',
        title: 'Sella respuestas',
        body: 'Cuando un jugador acierta, la respuesta se acepta en vivo y queda sellada para los demás.',
        badge: 'Selladas',
        media: {
          mp4Src: '/tutorials/versus/versus-2.mp4',
          webmSrc: '/tutorials/versus/versus-2.webm',
          posterSrc: '/tutorials/versus/versus-2.poster.webp',
          alt: 'Actualización en vivo cuando el rival acierta y la respuesta queda aceptada.',
        },
      },
      {
        id: 'versus-3',
        title: 'Muerte súbita',
        body: 'Si hay empate en la cima, se juega Muerte Súbita para decidir al ganador.',
        badge: 'Podio',
        media: {
          mp4Src: '/tutorials/versus/versus-3.mp4',
          webmSrc: '/tutorials/versus/versus-3.webm',
          posterSrc: '/tutorials/versus/versus-3.poster.webp',
          alt: 'Activación real de Muerte Súbita tras un empate en la misma ronda.',
        },
      },
    ],
  },
  survival: {
    modeId: 'survival',
    version: 2,
    title: 'Supervivencia',
    subtitle: 'Último en pie',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'survival-1',
        title: 'Turnos y vidas',
        body: 'Cada jugador tiene vidas limitadas. Si fallas puedes reintentar; rendirte o agotar el tiempo resta una vida.',
        badge: 'Vidas',
        media: {
          mp4Src: '/tutorials/survival/survival-1.mp4',
          webmSrc: '/tutorials/survival/survival-1.webm',
          posterSrc: '/tutorials/survival/survival-1.poster.webp',
          alt: 'Pérdida de una vida en Supervivencia tras rendirse en el turno.',
        },
      },
      {
        id: 'survival-2',
        title: 'Ruleta de temáticas',
        body: 'Cuando alguien cae, gira la ruleta y cambia la temática para la siguiente torre.',
        badge: 'Ruleta',
        media: {
          mp4Src: '/tutorials/survival/survival-2.mp4',
          webmSrc: '/tutorials/survival/survival-2.webm',
          posterSrc: '/tutorials/survival/survival-2.poster.webp',
          alt: 'Ruleta sincronizada eligiendo una nueva temática tras perder una vida.',
        },
      },
      {
        id: 'survival-3',
        title: 'Sobrevive al final',
        body: 'Gana el último jugador que conserve al menos una vida.',
        badge: 'Último en pie',
        media: {
          mp4Src: '/tutorials/survival/survival-3.mp4',
          webmSrc: '/tutorials/survival/survival-3.webm',
          posterSrc: '/tutorials/survival/survival-3.poster.webp',
          alt: 'Pantalla de resultados proclamando al último superviviente.',
        },
      },
    ],
  },
  'tower-rush': {
    modeId: 'tower-rush',
    version: 2,
    title: 'Tower Rush',
    subtitle: 'Carrera de velocidad',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'rush-1',
        title: 'Sé el más rápido',
        body: 'Todos reciben las mismas preguntas. Sube antes que tus rivales.',
        badge: 'Velocidad',
        media: {
          mp4Src: '/tutorials/tower-rush/rush-1.mp4',
          webmSrc: '/tutorials/tower-rush/rush-1.webm',
          posterSrc: '/tutorials/tower-rush/rush-1.poster.webp',
          alt: 'Carrera en Tower Rush con progreso independiente entre dos jugadores.',
        },
      },
      {
        id: 'rush-2',
        title: 'Reintentos libres',
        body: 'Si fallas puedes seguir intentando en el mismo piso sin rendición.',
        badge: 'Sin rendirse',
        media: {
          mp4Src: '/tutorials/tower-rush/rush-2.mp4',
          webmSrc: '/tutorials/tower-rush/rush-2.webm',
          posterSrc: '/tutorials/tower-rush/rush-2.poster.webp',
          alt: 'Error en Tower Rush seguido de un reintento válido en el mismo piso.',
        },
      },
      {
        id: 'rush-3',
        title: 'Completa la torre',
        body: 'Gana quien complete primero todos los pisos de la carrera.',
        badge: 'Carrera',
        media: {
          mp4Src: '/tutorials/tower-rush/rush-3.mp4',
          webmSrc: '/tutorials/tower-rush/rush-3.webm',
          posterSrc: '/tutorials/tower-rush/rush-3.poster.webp',
          alt: 'Finalización de la torre y podio ganador en Tower Rush.',
        },
      },
    ],
  },
  tournament: {
    modeId: 'tournament',
    version: 2,
    title: 'Torneo Online',
    subtitle: 'Eliminación directa',
    finishLabel: '¡Jugar!',
    steps: [
      {
        id: 'tournament-1',
        title: 'Mínimo 4 jugadores',
        body: 'Crea o únete con código en torneos de 4, 8 o 16 jugadores.',
        badge: '4 / 8 / 16',
        media: {
          mp4Src: '/tutorials/tournament/tournament-1.mp4',
          webmSrc: '/tutorials/tournament/tournament-1.webm',
          posterSrc: '/tutorials/tournament/tournament-1.poster.webp',
          alt: 'Lobby real de Torneo Online con cuatro jugadores autenticados y botón Iniciar.',
        },
      },
      {
        id: 'tournament-2',
        title: 'Rondas simultáneas',
        body: 'Cada ronda cruza a los jugadores en mesas Versus al mismo tiempo.',
        badge: '1v1',
        media: {
          mp4Src: '/tutorials/tournament/tournament-2.mp4',
          webmSrc: '/tutorials/tournament/tournament-2.webm',
          posterSrc: '/tutorials/tournament/tournament-2.poster.webp',
          alt: 'Asignación de mesas simultáneas en Ronda 1 y entrada al duelo 1v1.',
        },
      },
      {
        id: 'tournament-3',
        title: 'Avanza en la llave',
        body: 'Quien gana avanza de ronda. La siguiente empieza cuando terminan todas las mesas.',
        badge: 'Barrera',
        media: {
          mp4Src: '/tutorials/tournament/tournament-3.mp4',
          webmSrc: '/tutorials/tournament/tournament-3.webm',
          posterSrc: '/tutorials/tournament/tournament-3.poster.webp',
          alt: 'Ganador avanzado a la Final mientras la otra semifinal continúa en juego.',
        },
      },
      {
        id: 'tournament-4',
        title: 'Un solo campeón',
        body: 'Los eliminados pueden seguir la llave como espectadores hasta la gran final.',
        badge: 'Campeón',
        media: {
          mp4Src: '/tutorials/tournament/tournament-4.mp4',
          webmSrc: '/tutorials/tournament/tournament-4.webm',
          posterSrc: '/tutorials/tournament/tournament-4.poster.webp',
          alt: 'Vista de espectador eliminado observando la llave hasta la proclamación del campeón.',
        },
      },
    ],
  },
};

export function getModeTutorial(modeId: TutorialModeId): ModeTutorialDefinition {
  return MODE_TUTORIALS[modeId];
}
