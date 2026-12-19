import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTopicById } from '../game/catalog';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import {
  DailyChallengeApiError,
  fetchDailyChallengeRanking,
  fetchDailyChallengeToday,
  startDailyChallengeAttempt,
  submitDailyChallengeAnswer,
  type DailyChallengeAttemptDTO,
  type DailyChallengePublicMeta,
  type DailyChallengePublicQuestion,
  type DailyChallengeRankingEntryDTO,
  type DailyChallengeRankingResponse,
} from '../services/dailyChallengeApi';
import { AvatarPortrait } from './AvatarSprite';
import { useIsDesktopLg } from '../hooks/useIsDesktopLg';
import { useMobileKeyboardViewport } from '../hooks/useMobileKeyboardViewport';
import { useShakeAnimation } from '../hooks/useShakeAnimation';
import { TowerScene, type TowerSceneParticipant } from './tower/TowerScene';
import {
  TowerSealedAnswersWidget,
  type SealedAnswerItem,
} from './tower/TowerSealedAnswersWidget';
import { PixelUiIcon } from './ui/PixelUiIcon';

interface DailyChallengeScreenProps {
  activeAvatarId?: string;
  playerDisplayName?: string;
  authenticated: boolean;
  onRequestAuth: () => void;
  onBack: () => void;
}

type FeedbackState =
  | { type: 'idle' }
  | { type: 'correct'; message: string }
  | { type: 'incorrect'; message: string }
  | { type: 'duplicate'; message: string }
  | { type: 'expired'; message: string }
  | { type: 'error'; message: string };

function formatDurationMs(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalSeconds = clamped / 1000;
  return `${totalSeconds.toFixed(1)}s`;
}

export const DailyChallengeScreen: React.FC<DailyChallengeScreenProps> = ({
  activeAvatarId,
  playerDisplayName = 'Jugador',
  authenticated,
  onRequestAuth,
  onBack,
}) => {
  const isDesktopLg = useIsDesktopLg();
  const { isKeyboardOpen } = useMobileKeyboardViewport();
  const [shakeCount, setShakeCount] = useState(0);
  const isShaking = useShakeAnimation(shakeCount);
  const triggerShake = useCallback(() => setShakeCount((c) => c + 1), []);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<DailyChallengePublicMeta | null>(null);
  const [attempt, setAttempt] = useState<DailyChallengeAttemptDTO | null>(null);
  const [question, setQuestion] = useState<DailyChallengePublicQuestion | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(30);

  const [answerInput, setAnswerInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState>({ type: 'idle' });
  const [ascentKey, setAscentKey] = useState(0);
  const [ascentFromFloor, setAscentFromFloor] = useState<number | null>(null);
  const [ranking, setRanking] = useState<DailyChallengeRankingResponse | null>(null);
  const [rankingLoading, setRankingLoading] = useState(false);
  const [rankingError, setRankingError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timeoutTriggeredRef = useRef(false);

  const loadRanking = useCallback(async (date?: string) => {
    setRankingLoading(true);
    setRankingError(null);
    try {
      const data = await fetchDailyChallengeRanking(date);
      setRanking(data);
    } catch (err) {
      if (err instanceof DailyChallengeApiError) {
        setRankingError(err.message);
      } else {
        setRankingError('No se pudo cargar el ranking.');
      }
    } finally {
      setRankingLoading(false);
    }
  }, []);

  const syncServerClock = useCallback((serverNowIso: string, floorEndsAtIso?: string) => {
    const serverMs = Date.parse(serverNowIso);
    const localMs = Date.now();
    const offset = Number.isFinite(serverMs) ? serverMs - localMs : 0;
    setClockOffsetMs(offset);
    if (floorEndsAtIso) {
      const endsMs = Date.parse(floorEndsAtIso);
      if (Number.isFinite(endsMs)) {
        const rem = Math.max(0, Math.ceil((endsMs - (localMs + offset)) / 1000));
        setRemainingSeconds(rem);
      }
    }
  }, []);

  const loadToday = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchDailyChallengeToday();
      setChallenge(data.challenge);
      setAttempt(data.attempt);
      setQuestion(data.question);
      timeoutTriggeredRef.current = false;
      syncServerClock(data.serverNow, data.question?.floorEndsAt);
      void loadRanking(data.challenge.challengeDate);
    } catch (err) {
      if (err instanceof DailyChallengeApiError) {
        setLoadError(err.message);
      } else {
        setLoadError('No se pudo conectar con el servidor del Reto Diario.');
      }
    } finally {
      setLoading(false);
    }
  }, [syncServerClock, loadRanking]);

  useEffect(() => {
    void loadToday();
  }, [loadToday, authenticated]);

  // Synchronized countdown ticker derived exclusively from server floorEndsAt + offset
  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress' || !question) return;

    const tick = () => {
      const endsMs = Date.parse(question.floorEndsAt);
      const estimatedServerNow = Date.now() + clockOffsetMs;
      const remMs = endsMs - estimatedServerNow;
      const nextSec = Math.max(0, Math.ceil(remMs / 1000));
      setRemainingSeconds(nextSec);

      if (remMs <= 0 && !timeoutTriggeredRef.current) {
        timeoutTriggeredRef.current = true;
        // Reconcile state with server so DB finalizes as timeout authoritatively
        void loadToday();
      }
    };

    tick();
    const interval = window.setInterval(tick, 200);
    return () => window.clearInterval(interval);
  }, [attempt, question, clockOffsetMs, loadToday]);

  const handleStart = async () => {
    if (!authenticated) {
      onRequestAuth();
      return;
    }
    setIsStarting(true);
    setFeedback({ type: 'idle' });
    try {
      const data = await startDailyChallengeAttempt();
      setChallenge(data.challenge);
      setAttempt(data.attempt);
      setQuestion(data.question);
      timeoutTriggeredRef.current = false;
      syncServerClock(data.attempt.serverNow, data.question.floorEndsAt);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    } catch (err) {
      if (err instanceof DailyChallengeApiError) {
        if (err.status === 401) {
          onRequestAuth();
          return;
        }
        if (err.status === 409 && err.attempt) {
          setAttempt(err.attempt);
          setQuestion(null);
          return;
        }
        setFeedback({ type: 'error', message: err.message });
      } else {
        setFeedback({
          type: 'error',
          message: 'Error de conexión al iniciar el Reto Diario.',
        });
      }
    } finally {
      setIsStarting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attempt || !question || isSubmitting || attempt.status !== 'in_progress') {
      return;
    }
    const trimmed = answerInput.trim();
    if (!trimmed) {
      setFeedback({ type: 'incorrect', message: 'Escribe una respuesta.' });
      triggerShake();
      return;
    }

    setIsSubmitting(true);
    try {
      const prevFloor = attempt.currentFloor;
      const res = await submitDailyChallengeAnswer({
        attemptId: attempt.attemptId,
        floor: question.floor,
        answer: trimmed,
      });

      syncServerClock(res.serverNow, res.question?.floorEndsAt);
      if (res.attempt) {
        setAttempt(res.attempt);
      }

      if (res.verdict === 'correct') {
        setAnswerInput('');
        setQuestion(res.question);
        setFeedback({ type: 'correct', message: res.message });
        timeoutTriggeredRef.current = false;
        if (!res.finished && res.attempt) {
          setAscentFromFloor(prevFloor);
          setAscentKey((k) => k + 1);
          window.setTimeout(() => inputRef.current?.focus(), 60);
        } else if (res.finished && challenge) {
          void loadRanking(challenge.challengeDate);
        }
      } else if (res.verdict === 'duplicate') {
        setFeedback({ type: 'duplicate', message: res.message });
        triggerShake();
      } else if (res.verdict === 'incorrect') {
        setFeedback({ type: 'incorrect', message: res.message });
        triggerShake();
      } else if (res.verdict === 'expired' || res.verdict === 'attempt_finished') {
        setQuestion(null);
        setFeedback({ type: 'expired', message: res.message });
        if (challenge) {
          void loadRanking(challenge.challengeDate);
        }
      } else {
        setFeedback({ type: 'error', message: res.message });
      }
    } catch (err) {
      if (err instanceof DailyChallengeApiError && err.attempt) {
        setAttempt(err.attempt);
        if (err.attempt.status !== 'in_progress') {
          setQuestion(null);
        }
      }
      const message =
        err instanceof DailyChallengeApiError
          ? err.message
          : 'Error de conexión al validar la respuesta.';
      setFeedback({ type: 'error', message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const sealedItems: SealedAnswerItem[] = useMemo(() => {
    if (!attempt) return [];
    return attempt.usedAnswersDisplay.map((entry, idx) => ({
      key: `${entry.floor}-${idx}-${entry.canonicalName}`,
      canonicalName: entry.canonicalName,
      floor: entry.floor,
    }));
  }, [attempt]);

  const participants: TowerSceneParticipant[] = useMemo(
    () => [
      {
        id: 'daily-player',
        name: playerDisplayName,
        avatarId: activeAvatarId,
        floor:
          attempt?.status === 'completed'
            ? 7
            : attempt?.currentFloor ?? 1,
        ascendingFromFloor: ascentFromFloor,
        ascentTriggerKey: ascentKey,
        eliminated: attempt?.status === 'timeout',
        animationOverride:
          attempt?.status === 'completed'
            ? 'victory'
            : attempt?.status === 'timeout'
              ? 'defeat'
              : undefined,
        isLocal: true,
        accentHex: '#F0C66A',
      },
    ],
    [activeAvatarId, attempt, ascentFromFloor, ascentKey, playerDisplayName]
  );

  const topicMeta = challenge ? getTopicById(challenge.topicId) : undefined;
  const isPlaying =
    Boolean(attempt) && attempt!.status === 'in_progress' && Boolean(question);
  const isFinished =
    Boolean(attempt) && attempt!.status !== 'in_progress';

  return (
    <div
      data-testid="daily-challenge-screen"
      className="app-screen-shell relative w-full min-h-screen bg-[#101426] text-[#F2E8D5] flex flex-col"
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top HUD Bar */}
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
              RETO DIARIO — EXPERTO
            </span>
            {challenge && (
              <span className="border border-[#F0C66A]/60 bg-[#2B2210] px-2 py-0.5 font-pixel-hud text-xs text-[#FCE6A6]">
                {challenge.challengeDate} UTC
              </span>
            )}
          </div>

          <div className="min-w-[70px] flex justify-end">
            {isPlaying && (
              <div
                data-testid="daily-timer"
                className={`border-2 px-3 py-1 font-pixel-hud text-sm font-bold ${
                  remainingSeconds <= 5
                    ? 'border-[#D87872] bg-[#361D2E] text-[#F2ACA6]'
                    : 'border-[#F0C66A] bg-[#2B2210] text-[#FCE6A6]'
                }`}
              >
                {remainingSeconds}s
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 flex flex-col justify-center">
        {loading && (
          <div className="rpg-panel-gold mx-auto max-w-lg p-6 text-center">
            <p className="font-pixel-body text-base text-[#F2E8D5]">
              Cargando reto diario...
            </p>
          </div>
        )}

        {!loading && loadError && (
          <div className="rpg-panel-red mx-auto max-w-lg p-6 text-center space-y-4">
            <p className="font-pixel-title text-sm text-[#F2ACA6]">
              RETO NO DISPONIBLE
            </p>
            <p className="font-pixel-body text-sm text-[#E9DFC9]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadToday()}
              className="rpg-btn rpg-btn-slate px-4 py-2 font-pixel-body text-sm font-bold"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* Lobby / Guest Card */}
        {!loading && !loadError && challenge && !isPlaying && !isFinished && (
          <section className="rpg-panel-gold mx-auto w-full max-w-2xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="border-2 border-[#F0C66A] bg-[#101426] p-3">
                  <TopicPixelIcon topicId={challenge.topicId} size={36} />
                </div>
                <div>
                  <p className="font-pixel-hud text-xs tracking-wider text-[#F0C66A]">
                    TEMÁTICA DEL DÍA
                  </p>
                  <h1 className="font-pixel-title text-xl sm:text-2xl text-[#FFFDF7] px-text-shadow">
                    {topicMeta?.name ?? challenge.topicName}
                  </h1>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="border border-[#F0C66A]/60 bg-[#2B2210] px-2.5 py-1 font-pixel-hud text-xs text-[#FCE6A6]">
                  7 pisos
                </span>
                <span className="border border-[#D87872]/70 bg-[#361D2E] px-2.5 py-1 font-pixel-hud text-xs text-[#F2ACA6]">
                  Experto
                </span>
                <span className="border border-[#394D70] bg-[#101426] px-2.5 py-1 font-pixel-hud text-xs text-[#77D8D5]">
                  30s / piso
                </span>
              </div>
            </div>

            {/* Max canonical answers per floor strip */}
            <div>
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
                    <div className="font-pixel-title text-sm">{maxCount}</div>
                  </div>
                ))}
              </div>
            </div>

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
                  disabled={isStarting}
                  onClick={() => void handleStart()}
                  className="rpg-btn rpg-btn-gold min-h-[48px] px-7 py-2.5 font-pixel-title text-sm tracking-wider w-full sm:w-auto"
                >
                  <PixelIcon name="crown" size={16} />
                  {isStarting ? 'Iniciando...' : 'Jugar'}
                </button>
              </div>
            )}

            {feedback.type === 'error' && (
              <p className="font-pixel-body text-sm text-[#F2ACA6]">
                {feedback.message}
              </p>
            )}
          </section>
        )}

        {/* Daily Ranking Section in Lobby & Results */}
        {!loading && !loadError && challenge && !isPlaying && (
          <section
            data-testid="daily-ranking-section"
            className="rpg-panel-cyan mx-auto w-full max-w-2xl mt-6 p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-pixel-title text-sm sm:text-base text-[#FFFDF7] px-text-shadow">
                  RANKING DEL DÍA
                </h2>
                <p className="font-pixel-hud text-[11px] text-[#9EB0CE]">
                  {challenge.challengeDate} UTC · {challenge.topicName}
                  {ranking ? ` · ${ranking.totalParticipants} clasificados` : ''}
                </p>
              </div>
              <button
                type="button"
                data-testid="daily-ranking-refresh-btn"
                disabled={rankingLoading}
                onClick={() => void loadRanking(challenge.challengeDate)}
                className="rpg-btn rpg-btn-slate min-h-[38px] px-3 py-1.5 font-pixel-hud text-xs"
              >
                {rankingLoading ? 'Cargando...' : 'Actualizar'}
              </button>
            </div>

            {ranking && ranking.myRank !== null && isFinished && (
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
                      <span className="text-[#FCE6A6]">
                        {entry.floorsCompleted}/7
                      </span>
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
            {ranking && ranking.myStatus === 'unranked' && !isFinished && (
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
        )}

        {/* Active Gameplay View */}
        {!loading && !loadError && challenge && isPlaying && question && attempt && (
          <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr_240px] gap-4 items-start">
            {/* Tower column (desktop) */}
            {isDesktopLg && (
              <div className="border-4 border-[#080B16] bg-[#151B32]/90 overflow-hidden h-[440px] relative">
                <TowerScene
                  topicId={challenge.topicId}
                  mode="classic"
                  participants={participants}
                  focusFloor={attempt.currentFloor}
                  cameraMode="zoom"
                  layout="embedded"
                  showBackdrop={false}
                  isUrgent={remainingSeconds <= 5}
                />
              </div>
            )}

            {/* Question & Answer Panel */}
            <section
              className={`rpg-panel-gold p-5 sm:p-6 space-y-5 ${
                isShaking ? 'animate-shake' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="border border-[#F0C66A] bg-[#2B2210] px-2.5 py-0.5 font-pixel-hud text-xs text-[#FCE6A6]">
                    Piso {question.floor} / {challenge.totalFloors}
                  </span>
                  <span className="border border-[#D87872]/70 bg-[#361D2E] px-2.5 py-0.5 font-pixel-hud text-xs text-[#F2ACA6]">
                    Máx. {question.maxAnswersAllowed}
                  </span>
                </div>
                <span className="font-pixel-hud text-xs text-[#9EB0CE]">
                  {challenge.topicName}
                </span>
              </div>

              <h2
                data-testid="daily-question-prompt"
                className="font-pixel-body text-lg sm:text-xl leading-snug text-[#FFFDF7]"
              >
                {question.prompt}
              </h2>

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    ref={inputRef}
                    type="text"
                    data-testid="daily-answer-input"
                    value={answerInput}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    disabled={isSubmitting}
                    maxLength={160}
                    autoComplete="off"
                    placeholder="Escribe tu respuesta..."
                    className="flex-1 min-h-[48px] border-2 border-[#394D70] bg-[#0B0F1E] px-4 py-2 font-pixel-body text-base text-[#FFFDF7] focus:border-[#F0C66A] focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="daily-submit-btn"
                    disabled={isSubmitting}
                    className="rpg-btn rpg-btn-gold min-h-[48px] px-6 py-2 font-pixel-title text-xs tracking-wider"
                  >
                    {isSubmitting ? '...' : 'Enviar'}
                  </button>
                </div>

                {feedback.type !== 'idle' && (
                  <div
                    data-testid="daily-feedback"
                    className={`border px-3 py-2 font-pixel-body text-sm ${
                      feedback.type === 'correct'
                        ? 'border-[#557A70] bg-[#1A3533] text-[#BCEAD8]'
                        : feedback.type === 'duplicate'
                          ? 'border-[#F0C66A] bg-[#2B2210] text-[#FCE6A6]'
                          : 'border-[#D87872] bg-[#361D2E] text-[#F2ACA6]'
                    }`}
                  >
                    {feedback.message}
                  </div>
                )}
              </form>

              {/* Progress dots */}
              <div className="grid grid-cols-7 gap-1.5 pt-2">
                {Array.from({ length: 7 }, (_, i) => {
                  const fl = i + 1;
                  const done = fl <= attempt.floorsCompleted;
                  const active = fl === attempt.currentFloor;
                  return (
                    <div
                      key={fl}
                      className={`h-2.5 border ${
                        done
                          ? 'border-[#7FB5A4] bg-[#557A70]'
                          : active
                            ? 'border-[#F0C66A] bg-[#F0C66A]/60'
                            : 'border-[#394D70] bg-[#101426]'
                      }`}
                    />
                  );
                })}
              </div>

              {!isDesktopLg && (
                <TowerSealedAnswersWidget
                  items={sealedItems}
                  variant="mobile"
                  isKeyboardOpen={isKeyboardOpen}
                  pulseToken={attempt.floorsCompleted}
                />
              )}
            </section>

            {/* Sealed answers ledger (desktop) */}
            {isDesktopLg && (
              <TowerSealedAnswersWidget
                items={sealedItems}
                variant="desktop"
                pulseToken={attempt.floorsCompleted}
              />
            )}
          </div>
        )}

        {/* Finished Result View */}
        {!loading && !loadError && challenge && isFinished && attempt && (
          <section
            data-testid="daily-result-screen"
            className={`${
              attempt.status === 'completed' ? 'rpg-panel-gold' : 'rpg-panel-red'
            } mx-auto w-full max-w-xl p-6 sm:p-8 space-y-6 text-center`}
          >
            <div className="space-y-2">
              <p className="font-pixel-hud text-xs tracking-wider text-[#F0C66A]">
                {challenge.challengeDate} UTC · {challenge.topicName}
              </p>
              <h1 className="font-pixel-title text-2xl text-[#FFFDF7] px-text-shadow">
                {attempt.status === 'completed'
                  ? 'TORRE COMPLETADA'
                  : 'TIEMPO AGOTADO'}
              </h1>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="border-2 border-[#394D70] bg-[#101426]/85 p-4">
                <div className="font-pixel-hud text-xs text-[#9EB0CE]">
                  PISOS
                </div>
                <div className="font-pixel-title text-xl text-[#FCE6A6] mt-1">
                  {attempt.floorsCompleted} / {challenge.totalFloors}
                </div>
              </div>
              <div className="border-2 border-[#394D70] bg-[#101426]/85 p-4">
                <div className="font-pixel-hud text-xs text-[#9EB0CE]">
                  TIEMPO TOTAL
                </div>
                <div className="font-pixel-title text-xl text-[#77D8D5] mt-1">
                  {formatDurationMs(attempt.totalTimeMs)}
                </div>
              </div>
            </div>

            {attempt.usedAnswersDisplay.length > 0 && (
              <div className="border-2 border-[#394D70] bg-[#101426]/70 p-4 text-left space-y-2">
                <p className="font-pixel-hud text-xs text-[#D8CCB6]">
                  PISOS SUPERADOS
                </p>
                <ul className="space-y-1.5">
                  {attempt.usedAnswersDisplay.map((entry) => (
                    <li
                      key={`${entry.floor}-${entry.canonicalName}`}
                      className="flex items-center justify-between font-pixel-body text-sm text-[#E9DFC9]"
                    >
                      <span className="text-[#9EB0CE]">Piso {entry.floor}</span>
                      <span>{entry.canonicalName}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={onBack}
              className="rpg-btn rpg-btn-slate min-h-[46px] px-6 py-2 font-pixel-title text-xs tracking-wider"
            >
              Volver
            </button>
          </section>
        )}
      </main>
    </div>
  );
};
