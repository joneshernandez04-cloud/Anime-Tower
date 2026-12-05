import type { PixelIconName } from '../pixel/PixelIcons.tsx';

/* ============================================================================
   ANIME TOWER — LOTE 2L
   Pure, deterministic catalog & evaluation engine for Missions and Permanent
   Achievements. Shared by server-authoritative PostgreSQL persistence and
   browser-local Guest Mode storage.
   ============================================================================ */

export type MissionMetricKey =
  | 'classicValidMatches'
  | 'totalCorrectAnswers'
  | 'classicMaxFloor'
  | 'classicTowersCompleted'
  | 'infiniteBestFloor'
  | 'bestStreak'
  | 'distinctValidTopics'
  | 'onlineVerifiedMatches';

export type AchievementMetricKey =
  | 'totalValidMatches'
  | 'classicTowersCompleted'
  | 'totalCorrectAnswers'
  | 'bestStreak'
  | 'distinctValidTopics'
  | 'infiniteBestFloor'
  | 'unlockedAvatarsCount'
  | 'onlineVerifiedWins';

export type MissionStatus = 'pending' | 'in_progress' | 'completed' | 'claimed';

export interface ProgressionMetrics {
  /** Valid solo Classic matches (at least 1 correct answer) */
  classicValidMatches: number;
  /** Classic towers conquered (7/7) */
  classicTowersCompleted: number;
  /** Highest floor reached in a valid Classic match (0..7) */
  classicMaxFloor: number;
  /** Highest floor reached in a valid Infinite match */
  infiniteBestFloor: number;
  /** Total valid matches across Classic, Infinite, and verified Online */
  totalValidMatches: number;
  /** Total correct answers across valid matches */
  totalCorrectAnswers: number;
  /** Best consecutive correct answer streak in a valid match */
  bestStreak: number;
  /** Number of distinct official topics played with >= 1 correct answer */
  distinctValidTopics: number;
  /** Server-verified online multiplayer matches completed */
  onlineVerifiedMatches: number;
  /** Server-verified online multiplayer wins */
  onlineVerifiedWins: number;
  /** Total unlocked avatars (including default classic_climber) */
  unlockedAvatarsCount: number;
}

export interface MissionDefinition {
  id: string;
  title: string;
  description: string;
  metric: MissionMetricKey;
  target: number;
  rewardFragments: number;
  icon: PixelIconName;
  requiresAccount?: boolean;
  progressUnit: string;
}

export interface AchievementDefinition {
  id: string;
  name: string;
  description: string;
  conditionLabel: string;
  metric: AchievementMetricKey;
  target: number;
  icon: PixelIconName;
  accentHex: string;
  requiresAccount?: boolean;
}

export interface StoredMissionProgressRecord {
  missionId: string;
  progress: number;
  completedAt: string | null;
  claimedAt: string | null;
  rewardTransactionId?: string | null;
}

export interface StoredAchievementRecord {
  achievementId: string;
  unlockedAt: string;
}

export interface MissionView {
  id: string;
  title: string;
  description: string;
  icon: PixelIconName;
  metric: MissionMetricKey;
  progress: number;
  target: number;
  progressPct: number;
  progressUnit: string;
  rewardFragments: number;
  status: MissionStatus;
  completedAt: string | null;
  claimedAt: string | null;
  canClaim: boolean;
  requiresAccount: boolean;
}

export interface AchievementView {
  id: string;
  name: string;
  description: string;
  conditionLabel: string;
  icon: PixelIconName;
  accentHex: string;
  metric: AchievementMetricKey;
  progress: number;
  target: number;
  unlocked: boolean;
  unlockedAt: string | null;
  requiresAccount: boolean;
}

export interface ProgressionSummary {
  totalMissions: number;
  completedMissions: number;
  claimedMissions: number;
  claimableMissions: number;
  totalAchievements: number;
  unlockedAchievements: number;
}

export interface ProgressionDelta {
  newlyCompletedMissionIds: string[];
  newlyUnlockedAchievementIds: string[];
}

export const PROGRESSION_LOCAL_LIMITATIONS_NOTICE =
  'Los modos locales en el mismo dispositivo (Versus local y Supervivencia local) y las partidas sin respuestas correctas no suman progreso de misiones ni logros.';

export const MISSION_CATALOG: readonly MissionDefinition[] = [
  {
    id: 'reach_floor_three',
    title: 'Primeros Escalones',
    description: 'Alcanza al menos el piso 3 en una partida de Torre Clásica.',
    metric: 'classicMaxFloor',
    target: 3,
    rewardFragments: 30,
    icon: 'arrowUp',
    progressUnit: 'pisos',
  },
  {
    id: 'classic_three_runs',
    title: 'Veterano de la Torre',
    description: 'Completa 3 partidas válidas en modo Clásico (mínimo 1 acierto por partida).',
    metric: 'classicValidMatches',
    target: 3,
    rewardFragments: 40,
    icon: 'flag',
    progressUnit: 'partidas',
  },
  {
    id: 'correct_twenty_answers',
    title: 'Enciclopedia Otaku',
    description: 'Responde correctamente 20 preguntas acumuladas en partidas válidas.',
    metric: 'totalCorrectAnswers',
    target: 20,
    rewardFragments: 45,
    icon: 'star',
    progressUnit: 'aciertos',
  },
  {
    id: 'streak_five_correct',
    title: 'Racha en Llamas',
    description: 'Consigue una racha de 5 respuestas correctas consecutivas en una partida.',
    metric: 'bestStreak',
    target: 5,
    rewardFragments: 50,
    icon: 'flame',
    progressUnit: 'racha',
  },
  {
    id: 'infinite_first_run',
    title: 'Más Allá del Límite',
    description: 'Alcanza al menos el piso 3 en una partida del modo Infinito.',
    metric: 'infiniteBestFloor',
    target: 3,
    rewardFragments: 45,
    icon: 'infinity',
    progressUnit: 'pisos',
  },
  {
    id: 'explore_three_topics',
    title: 'Explorador de Mundos',
    description: 'Juega partidas válidas en 3 categorías o franquicias de anime distintas.',
    metric: 'distinctValidTopics',
    target: 3,
    rewardFragments: 50,
    icon: 'grid',
    progressUnit: 'temáticas',
  },
  {
    id: 'complete_classic_tower',
    title: 'Conquistador de la Cima',
    description: 'Conquista los 7 pisos de una torre completa en modo Clásico.',
    metric: 'classicTowersCompleted',
    target: 1,
    rewardFragments: 60,
    icon: 'crown',
    progressUnit: 'torre',
  },
  {
    id: 'online_first_match',
    title: 'Duelo en la Arena',
    description: 'Completa una partida multijugador online verificada con tu cuenta.',
    metric: 'onlineVerifiedMatches',
    target: 1,
    rewardFragments: 60,
    icon: 'swords',
    requiresAccount: true,
    progressUnit: 'partida',
  },
] as const;

export const ACHIEVEMENT_CATALOG: readonly AchievementDefinition[] = [
  {
    id: 'first_ascent',
    name: 'Primer Ascenso',
    description: 'Has dado el primer paso en la torre respondiendo con éxito.',
    conditionLabel: 'Completa 1 partida válida con al menos 1 acierto',
    metric: 'totalValidMatches',
    target: 1,
    icon: 'arrowUp',
    accentHex: '#25D9C4',
  },
  {
    id: 'experienced_climber',
    name: 'Escalador Experimentado',
    description: 'Dominaste los siete pisos y conquistaste la cima de la torre.',
    conditionLabel: 'Alcanza y completa el piso 7 en modo Clásico',
    metric: 'classicTowersCompleted',
    target: 1,
    icon: 'crown',
    accentHex: '#F0C66A',
  },
  {
    id: 'otaku_knowledge',
    name: 'Conocimiento Otaku',
    description: 'Tu memoria anime supera ya el centenar de respuestas válidas.',
    conditionLabel: 'Responde correctamente 100 preguntas acumuladas',
    metric: 'totalCorrectAnswers',
    target: 100,
    icon: 'star',
    accentHex: '#F59E0B',
  },
  {
    id: 'unstoppable_streak',
    name: 'Racha Imparable',
    description: 'Diez aciertos consecutivos sin titubear ni caer en trampas.',
    conditionLabel: 'Consigue una racha de 10 respuestas correctas seguidas',
    metric: 'bestStreak',
    target: 10,
    icon: 'flame',
    accentHex: '#F97316',
  },
  {
    id: 'topic_explorer',
    name: 'Explorador',
    description: 'Has puesto a prueba tu conocimiento en múltiples universos anime.',
    conditionLabel: 'Juega partidas válidas en 5 temáticas distintas',
    metric: 'distinctValidTopics',
    target: 5,
    icon: 'grid',
    accentHex: '#60A5FA',
  },
  {
    id: 'infinite_challenger',
    name: 'Sin Techo',
    description: 'Superaste la barrera de los diez pisos en el desafío Infinito.',
    conditionLabel: 'Alcanza el piso 10 en modo Infinito',
    metric: 'infiniteBestFloor',
    target: 10,
    icon: 'infinity',
    accentHex: '#A78BFA',
  },
  {
    id: 'avatar_collector',
    name: 'Coleccionista',
    description: 'Reuniste varios avatares animados para escalar la torre con estilo.',
    conditionLabel: 'Desbloquea 3 avatares en total (incluyendo el Clásico)',
    metric: 'unlockedAvatarsCount',
    target: 3,
    icon: 'trophy',
    accentHex: '#34D399',
  },
  {
    id: 'online_victor',
    name: 'Campeón de la Arena',
    description: 'Obtuviste la victoria en una sala multijugador verificada.',
    conditionLabel: 'Gana 1 partida online verificada con tu cuenta',
    metric: 'onlineVerifiedWins',
    target: 1,
    icon: 'swords',
    accentHex: '#F43F5E',
    requiresAccount: true,
  },
] as const;

const MISSION_BY_ID = new Map<string, MissionDefinition>(
  MISSION_CATALOG.map((m) => [m.id, m])
);

const ACHIEVEMENT_BY_ID = new Map<string, AchievementDefinition>(
  ACHIEVEMENT_CATALOG.map((a) => [a.id, a])
);

export function createEmptyProgressionMetrics(): ProgressionMetrics {
  return {
    classicValidMatches: 0,
    classicTowersCompleted: 0,
    classicMaxFloor: 0,
    infiniteBestFloor: 0,
    totalValidMatches: 0,
    totalCorrectAnswers: 0,
    bestStreak: 0,
    distinctValidTopics: 0,
    onlineVerifiedMatches: 0,
    onlineVerifiedWins: 0,
    unlockedAvatarsCount: 1,
  };
}

export function isValidMissionId(missionId: unknown): missionId is string {
  return typeof missionId === 'string' && MISSION_BY_ID.has(missionId);
}

export function getMissionById(missionId: string): MissionDefinition | undefined {
  return MISSION_BY_ID.get(missionId);
}

export function isValidAchievementId(achievementId: unknown): achievementId is string {
  return typeof achievementId === 'string' && ACHIEVEMENT_BY_ID.has(achievementId);
}

export function getAchievementById(
  achievementId: string
): AchievementDefinition | undefined {
  return ACHIEVEMENT_BY_ID.get(achievementId);
}

function clampNonNegInt(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

export function evaluateMissions(
  metrics: ProgressionMetrics,
  storedRecords: ReadonlyMap<string, StoredMissionProgressRecord>,
  options: { isGuest?: boolean } = {}
): MissionView[] {
  const isGuest = Boolean(options.isGuest);

  return MISSION_CATALOG.map((def) => {
    const stored = storedRecords.get(def.id);
    const liveValue = clampNonNegInt(metrics[def.metric]);
    const storedProgress = clampNonNegInt(stored?.progress);
    // Progress is strictly monotonic and clamped to target for display
    const effectiveRaw = Math.max(liveValue, storedProgress);
    const progress = Math.min(def.target, effectiveRaw);
    const isReached = progress >= def.target;
    const claimedAt = stored?.claimedAt ?? null;
    const completedAt = stored?.completedAt ?? null;

    let status: MissionStatus;
    if (claimedAt) {
      status = 'claimed';
    } else if (isReached || completedAt) {
      status = 'completed';
    } else if (progress > 0) {
      status = 'in_progress';
    } else {
      status = 'pending';
    }

    const canClaim =
      status === 'completed' &&
      !claimedAt &&
      !(isGuest && def.requiresAccount);

    return {
      id: def.id,
      title: def.title,
      description: def.description,
      icon: def.icon,
      metric: def.metric,
      progress,
      target: def.target,
      progressPct: Math.min(100, Math.round((progress / def.target) * 100)),
      progressUnit: def.progressUnit,
      rewardFragments: def.rewardFragments,
      status,
      completedAt,
      claimedAt,
      canClaim,
      requiresAccount: Boolean(def.requiresAccount),
    };
  });
}

export function evaluateAchievements(
  metrics: ProgressionMetrics,
  storedRecords: ReadonlyMap<string, StoredAchievementRecord>
): AchievementView[] {
  return ACHIEVEMENT_CATALOG.map((def) => {
    const stored = storedRecords.get(def.id);
    const rawProgress = clampNonNegInt(metrics[def.metric]);
    const unlocked = Boolean(stored?.unlockedAt) || rawProgress >= def.target;
    const progress = unlocked ? def.target : Math.min(def.target, rawProgress);

    return {
      id: def.id,
      name: def.name,
      description: def.description,
      conditionLabel: def.conditionLabel,
      icon: def.icon,
      accentHex: def.accentHex,
      metric: def.metric,
      progress,
      target: def.target,
      unlocked,
      unlockedAt: stored?.unlockedAt ?? null,
      requiresAccount: Boolean(def.requiresAccount),
    };
  });
}

export function summarizeProgression(
  missions: readonly MissionView[],
  achievements: readonly AchievementView[]
): ProgressionSummary {
  let completedMissions = 0;
  let claimedMissions = 0;
  let claimableMissions = 0;

  for (const m of missions) {
    if (m.status === 'completed' || m.status === 'claimed') {
      completedMissions += 1;
    }
    if (m.status === 'claimed') {
      claimedMissions += 1;
    }
    if (m.canClaim) {
      claimableMissions += 1;
    }
  }

  let unlockedAchievements = 0;
  for (const a of achievements) {
    if (a.unlocked) unlockedAchievements += 1;
  }

  return {
    totalMissions: missions.length,
    completedMissions,
    claimedMissions,
    claimableMissions,
    totalAchievements: achievements.length,
    unlockedAchievements,
  };
}
