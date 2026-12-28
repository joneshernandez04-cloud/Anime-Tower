import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTopicById } from '../game/catalog';
import { buildGameSummary, getDifficultyForLevel } from '../game/scoring';
import type {
  GameSettings,
  GameSummary,
  LevelOutcome,
  TopicDefinition,
  TowerQuestion,
  UsedAnswerRecord,
} from '../game/types';
import { useModeTutorial } from '../hooks/useModeTutorial';
import { ModeTutorialOverlay } from './ModeTutorialOverlay';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import {
  DailyChallengeApiError,
  abandonDailyChallengeAttempt,
  fetchDailyChallengeRanking,
  fetchDailyChallengeToday,
  startDailyChallengeAttempt,
  submitDailyChallengeAnswer,
  type DailyChallengeAttemptDTO,
  type DailyChallengeMode,
  type DailyChallengePublicMeta,
  type DailyChallengePublicQuestion,
  type DailyChallengeRankingEntryDTO,
  type DailyChallengeRankingResponse,
} from '../services/dailyChallengeApi';
import { AvatarPortrait } from './AvatarSprite';
import {
  GamePlayScreen,
  type DailyChallengePlayAdapter,
} from './GamePlayScreen';
import { ResultsScreen } from './ResultsScreen';
import { PixelUiIcon } from './ui/PixelUiIcon';

interface DailyChallengeScreenProps {
  activeAvatarId?: string;
  settings: GameSettings;
  soundEnabled: boolean;
  onToggleSound: () => void;
  playerDisplayName?: string;
  authenticated: boolean;
  onRequestAuth: () => void;
  onBack: () => void;
}

function formatDurationMs(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  return `${(clamped / 1000).toFixed(1)}s`;
}

function getDailyModeLabel(mode: DailyChallengeMode): string {
  return mode === 'classic' ? 'Clásico' : 'Experto';
}

function getDailyModeTitle(mode: DailyChallengeMode): string {
  return mode === 'classic' ? 'Reto Diario · Clásico' : 'Reto Diario · Experto';
}

function toAdapterTowerQuestion(
  q: DailyChallengePublicQuestion,
  topic: TopicDefinition,
  mode: DailyChallengeMode
): TowerQuestion {
  return {
    id: q.opaqueQuestionId,
    level: q.floor,
    topicId: topic.id,
    topicName: topic.name,
    difficulty: (q.difficultyLabel ||
      getDifficultyForLevel(q.floor)) as TowerQuestion['difficulty'],
    prompt: q.prompt,
    mostObviousAnswer: '',
    mostObviousCanonicalId: '',
    obviousAnswers: [],
    knownAnswers: [],
    closedCanonicalPool: mode === 'expert',
    referenceNotes: '',
  };
}

function buildOutcomesFromAttempt(
  attempt: DailyChallengeAttemptDTO
): LevelOutcome[] {
  const out: LevelOutcome[] = [];
  for (let floor = 1; floor <= 7; floor += 1) {
    const res = attempt.floorResults.find((r) => r.floor === floor);
    const display = attempt.usedAnswersDisplay.find((d) => d.floor === floor);
    if (res?.status === 'completed' || display) {
      const timeUsedSec = Math.max(
        0,
        Math.round((res?.timeMs ?? 0) / 1000)
      );
      out.push({
        level: floor,
        prompt: '',
        difficulty: getDifficultyForLevel(floor),
        status: 'completed',
        acceptedAnswer: display?.canonicalName,
        timeUsedSeconds: timeUsedSec,
        timeRemainingSeconds: Math.max(0, 30 - timeUsedSec),
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        attempts: 1,
      });
    } else if (res?.status === 'timeout') {
      out.push({
        level: floor,
        prompt: '',
        difficulty: getDifficultyForLevel(floor),
        status: 'failed',
        timeUsedSeconds: 30,
        timeRemainingSeconds: 0,
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        attempts: 0,
      });
    } else {
      out.push({
        level: floor,
        prompt: '',
        difficulty: getDifficultyForLevel(floor),
        status: 'unreached',
        timeUsedSeconds: 0,
        timeRemainingSeconds: 0,
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        attempts: 0,
      });
    }
  }
  return out;
}

/**
 * Thin orchestrator for Expert Daily Challenge.
 * - Lobby & Ranking: Daily-specific metadata & leaderboard using ANIME TOWER's design tokens.
 * - Gameplay: Reuses the exact `GamePlayScreen` (with `TowerCinematicIntro`, `TowerScene`,
 *   `LocalCountdownDisplay`, `TowerSealedAnswersWidget`, shake, sounds & ascent choreography)
 *   backed by a server-authoritative adapter (`dailyAdapter`).
 * - Results: Reuses the exact `ResultsScreen` with Daily Ranking injected via `extraSection`.
 */
export const DailyChallengeScreen: React.FC<DailyChallengeScreenProps> = ({
  activeAvatarId,
  settings,
  soundEnabled,
  onToggleSound,
  authenticated,
  onRequestAuth,
  onBack,
}) => {
  const [selectedMode, setSelectedMode] = useState<DailyChallengeMode>('expert');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<DailyChallengePublicMeta | null>(null);
  const [attempt, setAttempt] = useState<DailyChallengeAttemptDTO | null>(null);
  const [question, setQuestion] = useState<DailyChallengePublicQuestion | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const [inClassicPlay, setInClassicPlay] = useState(false);
  const [activePlayMode, setActivePlayMode] = useState<DailyChallengeMode | null>(null);
  const [skipIntro, setSkipIntro] = useState(false);
  const [playRunKey, setPlayRunKey] = useState(1);
  const [finishedSummary, setFinishedSummary] = useState<GameSummary | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const [ranking, setRanking] = useState<DailyChallengeRankingResponse | null>(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingError, setRankingError] = useState<string | null>(null);

  const activeAttemptIdRef = useRef<string | null>(null);
  activeAttemptIdRef.current = attempt?.attemptId ?? null;
  const todayReqIdRef = useRef(0);
  const rankingReqIdRef = useRef(0);

  const effectiveMode: DailyChallengeMode =
    inClassicPlay && activePlayMode ? activePlayMode : selectedMode;

  const dailyTutorial = useModeTutorial('daily');
  const autoTutorialCheckedRef = useRef(false);

  useEffect(() => {
    if (
      autoTutorialCheckedRef.current ||
      loading ||
      loadError ||
      !challenge ||
      inClassicPlay ||
      finishedSummary ||
      attempt?.status === 'in_progress'
    ) {
      return;
    }
    autoTutorialCheckedRef.current = true;
    dailyTutorial.triggerIfUnseen('daily');
  }, [loading, loadError, challenge, inClassicPlay, finishedSummary, attempt?.status, dailyTutorial]);

  const syncOffset = useCallback((serverNowIso: string) => {
    const serverMs = Date.parse(serverNowIso);
    if (Number.isFinite(serverMs)) {
      setClockOffsetMs(serverMs - Date.now());
    }
  }, []);

  const loadRanking = useCallback(
    async (date?: string, mode: DailyChallengeMode = 'expert') => {
      const reqId = ++rankingReqIdRef.current;
      setRankingLoading(true);
      setRankingError(null);
      try {
        const data = await fetchDailyChallengeRanking(date, mode);
        if (reqId !== rankingReqIdRef.current) return;
        setRanking(data);
      } catch (err) {
        if (reqId !== rankingReqIdRef.current) return;
        setRankingError(
          err instanceof DailyChallengeApiError
            ? err.message
            : 'No se pudo cargar el ranking.'
        );
      } finally {
        if (reqId === rankingReqIdRef.current) {
          setRankingLoading(false);
        }
      }
    },
    []
  );

  const loadToday = useCallback(
    async (mode: DailyChallengeMode) => {
      const reqId = ++todayReqIdRef.current;
      rankingReqIdRef.current += 1;
      setLoading(true);
      setLoadError(null);
      setStartError(null);
      setFinishedSummary(null);
      setChallenge(null);
      setAttempt(null);
      setQuestion(null);
      setRanking(null);
      setRankingError(null);
      try {
        const data = await fetchDailyChallengeToday(mode);
        if (reqId !== todayReqIdRef.current) return;
        const resolvedMode: DailyChallengeMode =
          data.challenge.mode === 'classic' || data.challenge.difficulty === 'classic'
            ? 'classic'
            : 'expert';
        setChallenge({ ...data.challenge, mode: resolvedMode, difficulty: resolvedMode });
        setAttempt(data.attempt);
        setQuestion(data.question);
        syncOffset(data.serverNow);
        void loadRanking(data.challenge.challengeDate, resolvedMode);

        if (data.attempt && data.attempt.status !== 'in_progress') {
          const topicDef: TopicDefinition = getTopicById(data.challenge.topicId) ?? {
            id: data.challenge.topicId,
            name: data.challenge.topicName,
            mode: 'franchise',
            subtitle: '',
            jpKicker: '',
            keywords: [],
          };
          const baseSummary = buildGameSummary({
            gameMode: 'classic',
            topicId: topicDef.id,
            topicName: topicDef.name,
            topicMode: topicDef.mode,
            outcomes: buildOutcomesFromAttempt(data.attempt),
          });
          setFinishedSummary({
            ...baseSummary,
            totalTimeSeconds: Math.round(data.attempt.totalTimeMs / 1000),
            completedTower: data.attempt.status === 'completed',
          });
        }
      } catch (err) {
        if (reqId !== todayReqIdRef.current) return;
        setLoadError(
          err instanceof DailyChallengeApiError
            ? err.message
            : 'No se pudo conectar con el servidor del Reto Diario.'
        );
      } finally {
        if (reqId === todayReqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [syncOffset, loadRanking]
  );

  useEffect(() => {
    if (inClassicPlay) return;
    void loadToday(selectedMode);
  }, [loadToday, selectedMode, authenticated, inClassicPlay]);

  const handleSelectMode = (nextMode: DailyChallengeMode) => {
    if (inClassicPlay || nextMode === selectedMode) return;
    setSelectedMode(nextMode);
  };

  const topicDef = useMemo<TopicDefinition | null>(() => {
    if (!challenge) return null;
    return (
      getTopicById(challenge.topicId) ?? {
        id: challenge.topicId,
        name: challenge.topicName,
        mode: 'franchise',
        subtitle: '',
        jpKicker: '',
        keywords: [],
      }
    );
  }, [challenge]);

  const handleLaunchPlay = () => {
    if (!authenticated) {
      onRequestAuth();
      return;
    }
    setStartError(null);
    const isResuming =
      Boolean(attempt) && attempt!.status === 'in_progress' && Boolean(question);
    setSkipIntro(isResuming);
    setActivePlayMode(selectedMode);
    setPlayRunKey((k) => k + 1);
    setInClassicPlay(true);
  };

  const dailyAdapter = useMemo<DailyChallengePlayAdapter | null>(() => {
    if (!challenge || !topicDef) return null;

    const adapterMode: DailyChallengeMode = effectiveMode;
    const isResuming =
      Boolean(attempt) &&
      attempt!.status === 'in_progress' &&
      Boolean(question) &&
      (!attempt!.mode || attempt!.mode === adapterMode);

    const initialRemainingMs = isResuming && question
      ? Math.max(0, Date.parse(question.floorEndsAt) - (Date.now() + clockOffsetMs))
      : 30_000;

    const initialUsedAnswers: UsedAnswerRecord[] = isResuming && attempt
      ? attempt.usedAnswersDisplay.map((u) => ({
          level: u.floor,
          canonicalId: `daily-${u.floor}-${u.canonicalName.toLowerCase()}`,
          canonicalName: u.canonicalName,
          rawInput: u.canonicalName,
          aliases: [],
        }))
      : [];

    const initialOutcomes: LevelOutcome[] = isResuming && attempt
      ? buildOutcomesFromAttempt(attempt).filter((o) => o.status === 'completed')
      : [];

    return {
      challengeDate: challenge.challengeDate,
      modeLabel: getDailyModeTitle(adapterMode),
      initialQuestion: isResuming && question
        ? toAdapterTowerQuestion(question, topicDef, adapterMode)
        : null,
      initialFloor: isResuming && attempt ? attempt.currentFloor : 1,
      initialRemainingMs,
      initialUsedAnswers,
      initialOutcomes,
      skipIntro,
      onStartAfterIntro: isResuming
        ? undefined
        : async () => {
            try {
              const started = await startDailyChallengeAttempt(adapterMode);
              setChallenge(started.challenge);
              setAttempt(started.attempt);
              setQuestion(started.question);
              activeAttemptIdRef.current = started.attempt.attemptId;
              syncOffset(started.attempt.serverNow);
              const remMs = Math.max(
                0,
                Date.parse(started.question.floorEndsAt) -
                  Date.parse(started.attempt.serverNow)
              );
              return {
                question: toAdapterTowerQuestion(started.question, topicDef, adapterMode),
                floor: started.attempt.currentFloor,
                remainingMs: remMs,
              };
            } catch (err) {
              if (err instanceof DailyChallengeApiError && err.status === 409 && err.attempt) {
                setAttempt(err.attempt);
                setQuestion(null);
                setInClassicPlay(false);
                setActivePlayMode(null);
                void loadToday(adapterMode);
                return null;
              }
              setStartError(
                err instanceof DailyChallengeApiError
                  ? err.message
                  : 'Error de conexión al iniciar el Reto Diario.'
              );
              setInClassicPlay(false);
              setActivePlayMode(null);
              return null;
            }
          },
      onSubmitAnswer: async ({ floor, answer }) => {
        const attemptId = activeAttemptIdRef.current;
        if (!attemptId) {
          return {
            verdict: 'error',
            message: 'No hay un intento activo.',
          };
        }
        try {
          const res = await submitDailyChallengeAnswer({
            attemptId,
            floor,
            answer,
          });
          syncOffset(res.serverNow);
          if (res.attempt) setAttempt(res.attempt);
          if (res.question) setQuestion(res.question);

          if (res.verdict === 'correct') {
            const nextRemMs = res.question
              ? Math.max(
                  0,
                  Date.parse(res.question.floorEndsAt) - Date.parse(res.serverNow)
                )
              : 0;
            const floorRes = res.attempt?.floorResults.find(
              (r) => r.floor === floor
            );
            return {
              verdict: 'correct',
              message: res.message,
              acceptedAnswerName: res.acceptedAnswerName,
              nextQuestion: res.question
                ? toAdapterTowerQuestion(res.question, topicDef, adapterMode)
                : null,
              nextRemainingMs: nextRemMs,
              floorTimeMs: floorRes?.timeMs,
              totalTimeMs: res.attempt?.totalTimeMs,
              finished: res.finished,
            };
          }
          if (res.verdict === 'duplicate') {
            return { verdict: 'duplicate', message: res.message };
          }
          if (res.verdict === 'incorrect') {
            return { verdict: 'incorrect', message: res.message };
          }
          if (res.verdict === 'expired' || res.verdict === 'attempt_finished') {
            setQuestion(null);
            return {
              verdict: 'expired',
              message: res.message,
              totalTimeMs: res.attempt?.totalTimeMs,
            };
          }
          return { verdict: 'error', message: res.message };
        } catch (err) {
          return {
            verdict: 'error',
            message:
              err instanceof DailyChallengeApiError
                ? err.message
                : 'Error de conexión al validar la respuesta.',
          };
        }
      },
      onTimeout: async () => {
        try {
          const fresh = await fetchDailyChallengeToday(adapterMode);
          setAttempt(fresh.attempt);
          setQuestion(null);
          return {
            totalTimeMs: fresh.attempt?.totalTimeMs,
            floorsCompleted: fresh.attempt?.floorsCompleted,
          };
        } catch {
          return {};
        }
      },
      onSurrender: async () => {
        const attemptId = activeAttemptIdRef.current;
        if (!attemptId) {
          return { ok: false, error: 'No hay un intento activo.' };
        }
        try {
          const res = await abandonDailyChallengeAttempt(attemptId);
          if (res.attempt) setAttempt(res.attempt);
          setQuestion(null);
          return {
            ok: true,
            totalTimeMs: res.attempt?.totalTimeMs,
            floorsCompleted: res.attempt?.floorsCompleted,
          };
        } catch (err) {
          return {
            ok: false,
            error:
              err instanceof DailyChallengeApiError
                ? err.message
                : 'No se pudo conectar con el servidor para rendirse.',
          };
        }
      },
      onComplete: ({ completedTower, totalTimeMs, usedAnswers, outcomes }) => {
        setInClassicPlay(false);
        setActivePlayMode(null);
        const fullOutcomes: LevelOutcome[] = [];
        for (let floor = 1; floor <= 7; floor += 1) {
          const existing = outcomes.find((o) => o.level === floor);
          if (existing) {
            fullOutcomes.push(existing);
          } else {
            fullOutcomes.push({
              level: floor,
              prompt: '',
              difficulty: getDifficultyForLevel(floor),
              status: 'unreached',
              timeUsedSeconds: 0,
              timeRemainingSeconds: 0,
              basePoints: 0,
              speedBonus: 0,
              totalPoints: 0,
              attempts: 0,
            });
          }
        }
        const summary = buildGameSummary({
          gameMode: 'classic',
          topicId: topicDef.id,
          topicName: topicDef.name,
          topicMode: topicDef.mode,
          outcomes: fullOutcomes,
          usedAnswers,
        });
        setFinishedSummary({
          ...summary,
          completedTower,
          totalTimeSeconds: Math.round(totalTimeMs / 1000),
        });
        void loadRanking(challenge.challengeDate, adapterMode);
      },
    };
  }, [attempt, challenge, clockOffsetMs, effectiveMode, loadRanking, loadToday, question, skipIntro, syncOffset, topicDef]);

  const modeSelector = (
    <div
      data-testid="daily-mode-selector"
      role="group"
      aria-label="Modalidad de Reto Diario"
      className="grid grid-cols-2 gap-2"
    >
      {(['classic', 'expert'] as const).map((mode) => {
        const isActive = selectedMode === mode;
        const activeClass =
          mode === 'classic' ? 'rpg-btn-cyan' : 'rpg-btn-gold';
        return (
          <button
            key={mode}
            type="button"
            data-testid={`daily-mode-${mode}-btn`}
            aria-pressed={isActive}
            onClick={() => handleSelectMode(mode)}
            className={`rpg-btn min-h-[42px] px-3 py-2 font-pixel-title text-xs tracking-wider transition-transform ${
              isActive ? activeClass : 'rpg-btn-slate opacity-85 hover:opacity-100'
            }`}
          >
            {getDailyModeLabel(mode)}
          </button>
        );
      })}
    </div>
  );

  const rankingSection = challenge ? (
    <section
      data-testid="daily-ranking-section"
      className="rpg-panel-cyan mx-auto w-full max-w-6xl mt-6 p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-pixel-title text-sm sm:text-base text-[#FFFDF7] px-text-shadow">
            RANKING DEL DÍA · {getDailyModeLabel(effectiveMode).toUpperCase()}
          </h2>
          <p className="font-pixel-hud text-xs text-[#9EB0CE]">
            {challenge.challengeDate} UTC · {challenge.topicName}
            {ranking ? ` · ${ranking.totalParticipants} clasificados` : ''}
          </p>
        </div>
        <button
          type="button"
          data-testid="daily-ranking-refresh-btn"
          disabled={rankingLoading}
          onClick={() => void loadRanking(challenge.challengeDate, effectiveMode)}
          className="rpg-btn rpg-btn-slate min-h-[38px] px-3 py-1.5 font-pixel-hud text-xs"
        >
          {rankingLoading ? 'Cargando...' : 'Actualizar'}
        </button>
      </div>

      {ranking && ranking.myRank !== null && (
        <div
          data-testid="daily-my-rank-banner"
          className="border-2 border-[#F0C66A] bg-[#2B2210] px-4 py-2.5 flex items-center justify-between gap-3"
        >
          <span className="font-pixel-hud text-xs text-[#FCE6A6]">
            TU POSICIÓN
          </span>
          <span className="font-pixel-title text-base text-[#FFFDF7]">
            #{ranking.myRank}
            <span className="font-pixel-hud text-xs text-[#D8CCB6] ml-1.5">
              / {ranking.totalParticipants}
            </span>
          </span>
        </div>
      )}

      {rankingLoading && !ranking && (
        <p className="font-pixel-body text-sm text-[#D8CCB6] text-center py-4">
          Cargando clasificación...
        </p>
      )}
      {rankingError && (
        <p className="font-pixel-body text-sm text-[#F2ACA6] text-center py-3">
          {rankingError}
        </p>
      )}
      {!rankingLoading && !rankingError && ranking && ranking.entries.length === 0 && (
        <p
          data-testid="daily-ranking-empty"
          className="font-pixel-body text-sm text-[#9EB0CE] text-center py-4"
        >
          Aún no hay resultados clasificados hoy.
        </p>
      )}

      {ranking && ranking.entries.length > 0 && (
        <ul className="space-y-1.5">
          {ranking.entries.map((entry: DailyChallengeRankingEntryDTO) => (
            <li
              key={`rank-${entry.rank}`}
              data-testid={entry.isCurrentPlayer ? 'daily-ranking-self' : undefined}
              className={`flex items-center justify-between gap-2 border px-3 py-2 ${
                entry.isCurrentPlayer
                  ? 'border-[#F0C66A] bg-[#2B2210]/90 text-[#FFFDF7]'
                  : 'border-[#394D70] bg-[#101426]/80 text-[#E9DFC9]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-pixel-title text-xs w-7 shrink-0 text-[#F0C66A]">
                  #{entry.rank}
                </span>
                <AvatarPortrait avatarId={entry.avatarId} size={22} alt="" />
                <span className="font-pixel-body text-sm truncate">
                  {entry.displayName}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0 font-pixel-hud text-xs">
                <span className="text-[#FCE6A6]">{entry.floorsCompleted}/7</span>
                <span className="text-[#77D8D5] w-14 text-right">
                  {formatDurationMs(entry.totalTimeMs)}
                </span>
                <span
                  className={`hidden sm:inline px-1.5 py-0.5 border text-[10px] ${
                    entry.status === 'completed'
                      ? 'border-[#557A70] bg-[#1A3533] text-[#BCEAD8]'
                      : 'border-[#D87872]/70 bg-[#361D2E] text-[#F2ACA6]'
                  }`}
                >
                  {entry.status === 'completed' ? 'OK' : 'Fin'}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {ranking?.myEntry && (
        <div
          data-testid="daily-ranking-my-outside-entry"
          className="border-t-2 border-[#394D70] pt-3 space-y-1.5"
        >
          <p className="font-pixel-hud text-[11px] text-[#9EB0CE]">
            TU RESULTADO (FUERA DEL TOP 50)
          </p>
          <div className="flex items-center justify-between gap-2 border border-[#F0C66A] bg-[#2B2210]/90 px-3 py-2 text-[#FFFDF7]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-pixel-title text-xs w-9 shrink-0 text-[#F0C66A]">
                #{ranking.myEntry.rank}
              </span>
              <AvatarPortrait
                avatarId={ranking.myEntry.avatarId}
                size={22}
                alt=""
              />
              <span className="font-pixel-body text-sm truncate">
                {ranking.myEntry.displayName}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0 font-pixel-hud text-xs">
              <span className="text-[#FCE6A6]">
                {ranking.myEntry.floorsCompleted}/7
              </span>
              <span className="text-[#77D8D5] w-14 text-right">
                {formatDurationMs(ranking.myEntry.totalTimeMs)}
              </span>
            </div>
          </div>
        </div>
      )}

      {ranking && ranking.myStatus === 'guest' && (
        <p className="font-pixel-hud text-[11px] text-[#9EB0CE] text-center">
          Inicia sesión para registrar tu posición en el ranking.
        </p>
      )}
      {ranking && ranking.myStatus === 'unranked' && !finishedSummary && (
        <p className="font-pixel-hud text-[11px] text-[#9EB0CE] text-center">
          Aún no tienes un resultado clasificado hoy.
        </p>
      )}
      {ranking && ranking.myStatus === 'in_progress' && (
        <p className="font-pixel-hud text-[11px] text-[#FCE6A6] text-center">
          Tienes un intento en curso; aparecerás aquí al finalizar.
        </p>
      )}
      {ranking && ranking.myStatus === 'abandoned' && (
        <p className="font-pixel-hud text-[11px] text-[#9EB0CE] text-center">
          Tu intento anterior quedó abandonado y no entra en el ranking.
        </p>
      )}
    </section>
  ) : null;

  // 1) Active Gameplay -> EXACT Classic GamePlayScreen (intro, tower, timer, sealed answers, ascent!)
  if (inClassicPlay && topicDef && dailyAdapter) {
    return (
      <GamePlayScreen
        gameMode="classic"
        topic={topicDef}
        settings={settings}
        activeAvatarId={activeAvatarId}
        infiniteBestFloor={0}
        runKey={playRunKey}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onFinish={() => {
          // Handled strictly via dailyAdapter.onComplete
        }}
        onExitToMenu={() => {
          const modeToReload = activePlayMode ?? selectedMode;
          setInClassicPlay(false);
          setActivePlayMode(null);
          void loadToday(modeToReload);
        }}
        onRestartRun={() => {
          const modeToReload = activePlayMode ?? selectedMode;
          setInClassicPlay(false);
          setActivePlayMode(null);
          void loadToday(modeToReload);
        }}
        onPauseStateChange={() => {
          // Server clock stays authoritative
        }}
        dailyAdapter={dailyAdapter}
      />
    );
  }

  // 2) Finished Attempt -> EXACT Classic ResultsScreen with mode switcher + Daily Ranking section
  if (finishedSummary && challenge) {
    return (
      <ResultsScreen
        summary={finishedSummary}
        activeAvatarId={activeAvatarId}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onPlayAgain={onBack}
        onChangeTopic={onBack}
        onBackToMenu={onBack}
        hidePlayAgain
        hideChangeTopic
        modeBadgeLabel={`${getDailyModeTitle(effectiveMode).toUpperCase()} · ${challenge.challengeDate} UTC`}
        extraSection={
          <div className="space-y-4">
            <div className="mx-auto w-full max-w-md pt-4">{modeSelector}</div>
            {rankingSection}
          </div>
        }
      />
    );
  }

  // 3) Daily Lobby & Ranking
  return (
    <div
      data-testid="daily-challenge-screen"
      className="app-screen-shell relative w-full min-h-screen bg-[#101426] text-[#F2E8D5] flex flex-col"
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      <header className="safe-top-bar relative z-20 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <button
            type="button"
            data-testid="daily-back-btn"
            onClick={onBack}
            className="rpg-btn rpg-btn-slate min-h-[42px] px-3 py-1.5 font-pixel-body text-sm font-bold"
          >
            <PixelUiIcon name="arrow-left" size={16} />
            Volver
          </button>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="font-pixel-title text-xs sm:text-sm tracking-wider text-[#F0C66A] px-text-shadow">
              {getDailyModeTitle(selectedMode).toUpperCase()}
            </span>
            {challenge && (
              <span className="border border-[#F0C66A]/60 bg-[#2B2210] px-2 py-0.5 font-pixel-hud text-xs text-[#FCE6A6]">
                {challenge.challengeDate} UTC
              </span>
            )}
          </div>

          <div className="min-w-[44px]" />
        </div>
      </header>

      <main className="relative z-10 flex-1 mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 flex flex-col justify-center">
        {loading && (
          <div className="rpg-panel-gold mx-auto w-full max-w-2xl p-6 text-center space-y-4">
            {modeSelector}
            <p className="font-pixel-body text-base text-[#F2E8D5]">
              Cargando reto diario...
            </p>
          </div>
        )}

        {!loading && loadError && (
          <div className="rpg-panel-red mx-auto w-full max-w-2xl p-6 text-center space-y-4">
            {modeSelector}
            <p className="font-pixel-title text-sm text-[#F2ACA6]">
              RETO NO DISPONIBLE
            </p>
            <p className="font-pixel-body text-sm text-[#E9DFC9]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadToday(selectedMode)}
              className="rpg-btn rpg-btn-slate px-4 py-2 font-pixel-body text-sm font-bold"
            >
              Reintentar
            </button>
          </div>
        )}

        {!loading && !loadError && challenge && (
          <>
            <section
              className={`${
                selectedMode === 'classic' ? 'rpg-panel-cyan' : 'rpg-panel-gold'
              } mx-auto w-full max-w-2xl p-6 sm:p-8 space-y-6`}
            >
              {modeSelector}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`border-2 bg-[#101426] p-3 ${
                      selectedMode === 'classic'
                        ? 'border-[#39B9D0]'
                        : 'border-[#F0C66A]'
                    }`}
                  >
                    <TopicPixelIcon topicId={challenge.topicId} size={36} />
                  </div>
                  <div>
                    <p
                      className={`font-pixel-hud text-xs tracking-wider ${
                        selectedMode === 'classic'
                          ? 'text-[#77D8D5]'
                          : 'text-[#F0C66A]'
                      }`}
                    >
                      TEMÁTICA DEL DÍA
                    </p>
                    <h1 className="font-pixel-title text-xl sm:text-2xl text-[#FFFDF7] px-text-shadow">
                      {topicDef?.name ?? challenge.topicName}
                    </h1>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="border border-[#F0C66A]/60 bg-[#2B2210] px-2.5 py-1 font-pixel-hud text-xs text-[#FCE6A6]">
                    7 pisos
                  </span>
                  <span
                    className={`border px-2.5 py-1 font-pixel-hud text-xs ${
                      selectedMode === 'classic'
                        ? 'border-[#39B9D0]/70 bg-[#132539] text-[#77D8D5]'
                        : 'border-[#D87872]/70 bg-[#361D2E] text-[#F2ACA6]'
                    }`}
                  >
                    {getDailyModeLabel(selectedMode)}
                  </span>
                  <span className="border border-[#394D70] bg-[#101426] px-2.5 py-1 font-pixel-hud text-xs text-[#77D8D5]">
                    30s / piso
                  </span>
                  <button
                    type="button"
                    data-testid="daily-how-to-play-btn"
                    onClick={() => dailyTutorial.openManual('daily')}
                    className="border border-[#5A6C8F] bg-[#1A2236] px-2.5 py-1 font-pixel-hud text-xs text-[#E9DFC9] hover:brightness-110"
                  >
                    Cómo jugar
                  </button>
                </div>
              </div>

              {selectedMode === 'expert' && (
                <div data-testid="daily-expert-caps">
                  <p className="font-pixel-hud text-xs text-[#D8CCB6] mb-2">
                    MÁX. RESPUESTAS POR PISO
                  </p>
                  <div className="grid grid-cols-7 gap-1.5 text-center">
                    {challenge.maxCanonicalAnswersByFloor.map((maxCount, idx) => (
                      <div
                        key={idx + 1}
                        className={`border py-2 px-1 ${
                          idx === 6
                            ? 'border-[#F0C66A] bg-[#2B2210] text-[#FCE6A6]'
                            : 'border-[#394D70] bg-[#101426]/85 text-[#F2E8D5]'
                        }`}
                      >
                        <div className="font-pixel-hud text-[10px] text-[#9EB0CE]">
                          P{idx + 1}
                        </div>
                        <div className="font-pixel-body text-base font-bold">
                          {maxCount}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!authenticated ? (
                <div className="border-2 border-[#39B9D0]/60 bg-[#132539] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="font-pixel-body text-sm text-[#DCEBF5]">
                    Inicia sesión para jugar tu intento diario oficial.
                  </p>
                  <button
                    type="button"
                    data-testid="daily-auth-btn"
                    onClick={onRequestAuth}
                    className="rpg-btn rpg-btn-cyan min-h-[44px] px-5 py-2 font-pixel-title text-xs tracking-wider whitespace-nowrap"
                  >
                    Entrar
                  </button>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                  <span className="font-pixel-hud text-xs text-[#D8CCB6]">
                    1 intento por día · UTC
                  </span>
                  <button
                    type="button"
                    data-testid="daily-start-btn"
                    onClick={handleLaunchPlay}
                    className="rpg-btn rpg-btn-gold min-h-[48px] px-7 py-2.5 font-pixel-title text-sm tracking-wider w-full sm:w-auto"
                  >
                    <PixelIcon name="crown" size={16} />
                    {attempt?.status === 'in_progress' ? 'Reanudar' : 'Jugar'}
                  </button>
                </div>
              )}

              {startError && (
                <p className="font-pixel-body text-sm text-[#F2ACA6]">
                  {startError}
                </p>
              )}
            </section>

            {rankingSection}
          </>
        )}
      </main>

      <ModeTutorialOverlay
        open={dailyTutorial.open}
        tutorial={dailyTutorial.tutorial}
        onComplete={dailyTutorial.handleComplete}
        onSkip={dailyTutorial.handleSkip}
      />
    </div>
  );
};
