import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildInfiniteSeedQuestions,
  buildLocalTowerQuestions,
  mergeUniqueUpcomingQuestions,
  selectPredictiveFloor7Question,
} from '../game/questionBank';
import {
  buildGameSummary,
  calculateLevelScore,
  getDifficultyForLevel,
  getInfiniteTierLabel,
  getInfiniteTrapTier,
  LOCAL_BANK_MAX_FLOOR,
  QUESTION_TIME_LIMIT_SECONDS,
  TOTAL_TOWER_LEVELS,
} from '../game/scoring';
import { soundEngine } from '../game/sound';
import {
  loadRecentQuestionIds,
  recordRecentQuestions,
} from '../game/storage';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useIsDesktopLg } from '../hooks/useIsDesktopLg';
import {
  focusAnswerInputIfDesktop,
  useMobileKeyboardViewport,
} from '../hooks/useMobileKeyboardViewport';
import { useShakeAnimation } from '../hooks/useShakeAnimation';
import type {
  GameMode,
  GameSettings,
  GameSummary,
  LevelOutcome,
  TopicDefinition,
  TowerQuestion,
  UsedAnswerRecord,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import {
  fetchInfiniteNextQuestions,
  validatePlayerAnswer,
} from '../services/api';
import { LocalCountdownDisplay } from './CountdownDisplay';
import { TowerCinematicIntro } from './tower/TowerCinematicIntro';
import { TowerScene, type TowerSceneParticipant } from './tower/TowerScene';
import {
  TowerSealedAnswersWidget,
  type SealedAnswerItem,
} from './tower/TowerSealedAnswersWidget';

export interface DailyChallengePlayAdapter {
  challengeDate: string;
  modeLabel?: string;
  initialQuestion?: TowerQuestion | null;
  initialFloor: number; // 1..7
  initialRemainingMs: number;
  initialUsedAnswers: UsedAnswerRecord[];
  initialOutcomes: LevelOutcome[];
  skipIntro?: boolean;
  onStartAfterIntro?: () => Promise<{
    question: TowerQuestion;
    floor: number;
    remainingMs: number;
  } | null>;
  onSubmitAnswer: (params: {
    floor: number;
    answer: string;
  }) => Promise<{
    verdict: 'correct' | 'incorrect' | 'duplicate' | 'expired' | 'error';
    message: string;
    acceptedAnswerName?: string;
    nextQuestion?: TowerQuestion | null;
    nextRemainingMs?: number;
    floorTimeMs?: number;
    totalTimeMs?: number;
    finished?: boolean;
  }>;
  onTimeout: () => Promise<{
    totalTimeMs?: number;
    floorsCompleted?: number;
  }>;
  onSurrender?: () => Promise<{
    ok: boolean;
    error?: string;
    totalTimeMs?: number;
    floorsCompleted?: number;
  }>;
  onComplete: (result: {
    completedTower: boolean;
    floorsCompleted: number;
    totalTimeMs: number;
    usedAnswers: UsedAnswerRecord[];
    outcomes: LevelOutcome[];
  }) => void;
}

interface GamePlayScreenProps {
  gameMode: GameMode;
  topic: TopicDefinition;
  settings: GameSettings;
  activeAvatarId?: string;
  infiniteBestFloor: number;
  runKey: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onFinish: (summary: GameSummary) => void;
  onExitToMenu: () => void;
  onRestartRun: () => void;
  onPauseStateChange: (paused: boolean) => void;
  /** Optional server-authoritative adapter used by Expert Daily Challenge to reuse the exact Classic UI */
  dailyAdapter?: DailyChallengePlayAdapter;
  /** DEV-only: experimental classic tower PNG URL override from Dev Warehouse */
  devClassicTowerUrlOverride?: string | null;
  /** DEV-only: unified 2D world camera locking backdrop + tower during zoom */
  devUnifiedWorldCamera?: boolean;
  /** DEV-only: optional list of concurrent avatar IDs for multi-character tower validation */
  devSimultaneousAvatarIds?: string[] | null;
}

type FeedbackState =
  | { type: 'idle' }
  | { type: 'accepted'; message: string; points: number }
  | { type: 'invalid'; message: string }
  | { type: 'duplicate'; message: string }
  | { type: 'error'; message: string }
  | { type: 'timeout'; message: string };


export const GamePlayScreen: React.FC<GamePlayScreenProps> = ({
  gameMode,
  topic,
  settings,
  activeAvatarId,
  infiniteBestFloor,
  runKey,
  soundEnabled,
  onToggleSound,
  onFinish,
  onExitToMenu,
  onRestartRun,
  onPauseStateChange,
  dailyAdapter,
  devClassicTowerUrlOverride = null,
  devUnifiedWorldCamera = false,
  devSimultaneousAvatarIds = null,
}) => {
  const isInfinite = gameMode === 'infinite' && !dailyAdapter;
  const isDaily = Boolean(dailyAdapter);

  const [questions, setQuestions] = useState<TowerQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [isPrefetching, setIsPrefetching] = useState(false);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [timerResetKey, setTimerResetKey] = useState(0);
  const [isTimerUrgent, setIsTimerUrgent] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [ascendingLevel, setAscendingLevel] = useState<number | null>(null);
  const [isCardDismissedForAscent, setIsCardDismissedForAscent] = useState(false);
  const [celebrateSummit, setCelebrateSummit] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [confirmSurrenderOpen, setConfirmSurrenderOpen] = useState(false);
  const [isSurrendering, setIsSurrendering] = useState(false);
  const [surrenderError, setSurrenderError] = useState<string | null>(null);
  const [showIntroCover, setShowIntroCover] = useState(true);
  const [shakeTrigger, setShakeTrigger] = useState(0);
  const isFormShaking = useShakeAnimation(shakeTrigger);
  const isDesktopLg = useIsDesktopLg();

  const [usedAnswers, setUsedAnswers] = useState<UsedAnswerRecord[]>([]);
  const [outcomes, setOutcomes] = useState<LevelOutcome[]>([]);
  const [attemptsOnLevel, setAttemptsOnLevel] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackState>({ type: 'idle' });

  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const pauseDialogRef = useRef<HTMLDivElement | null>(null);
  const { isKeyboardOpen, keyboardInset, ensureFormVisible } = useMobileKeyboardViewport(formRef);
  const ascentTimeoutRef = useRef<number | null>(null);
  const handleClosePause = useCallback(() => setIsPaused(false), []);
  useDialogFocusTrap({
    isOpen: isPaused,
    containerRef: pauseDialogRef,
    onClose: handleClosePause,
  });
  const refocusAfterValidationRef = useRef<'none' | 'focus' | 'select'>('none');
  const remainingMsRef = useRef<number>(QUESTION_TIME_LIMIT_SECONDS * 1000);
  const finishedRef = useRef(false);
  const transitionTimeoutRef = useRef<number | null>(null);
  const prefetchInFlightRef = useRef(false);
  const runSessionRef = useRef(0);
  const dailyStartCalledRef = useRef(false);
  const questionsRef = useRef<TowerQuestion[]>([]);
  const usedAnswersRef = useRef<UsedAnswerRecord[]>([]);

  questionsRef.current = questions;
  usedAnswersRef.current = usedAnswers;

  const resetFloorTimer = useCallback(() => {
    remainingMsRef.current = QUESTION_TIME_LIMIT_SECONDS * 1000;
    setIsTimerUrgent(false);
    setTimerResetKey((k) => k + 1);
  }, []);

  // Sync pause state with document.body.dataset.state via parent
  useEffect(() => {
    onPauseStateChange(isPaused);
  }, [isPaused, onPauseStateChange]);

  // Clean up transition timers on unmount
  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current !== null) {
        window.clearTimeout(transitionTimeoutRef.current);
      }
      if (ascentTimeoutRef.current !== null) {
        window.clearTimeout(ascentTimeoutRef.current);
      }
    };
  }, []);

  // Initialize run (Classic: instant local Floors 1-7; Infinite: instant local Floors 1-6)
  useEffect(() => {
    runSessionRef.current += 1;
    finishedRef.current = false;
    dailyStartCalledRef.current = false;
    prefetchInFlightRef.current = false;
    refocusAfterValidationRef.current = 'none';

    if (transitionTimeoutRef.current !== null) {
      window.clearTimeout(transitionTimeoutRef.current);
      transitionTimeoutRef.current = null;
    }
    if (ascentTimeoutRef.current !== null) {
      window.clearTimeout(ascentTimeoutRef.current);
      ascentTimeoutRef.current = null;
    }

    setCurrentIndex(0);
    resetFloorTimer();
    setInputValue('');
    setUsedAnswers([]);
    setOutcomes([]);
    setAttemptsOnLevel(0);
    setFeedback({ type: 'idle' });
    setIsValidating(false);
    setIsTransitioning(false);
    setIsPrefetching(false);
    setAscendingLevel(null);
    setIsCardDismissedForAscent(false);
    setCelebrateSummit(false);
    setIsPaused(false);
    setShowIntroCover(dailyAdapter ? !dailyAdapter.skipIntro : true);

    if (dailyAdapter) {
      const startIndex = Math.max(
        0,
        Math.min(TOTAL_TOWER_LEVELS - 1, dailyAdapter.initialFloor - 1)
      );
      const seeded: TowerQuestion[] = [];
      if (dailyAdapter.initialQuestion) {
        seeded[startIndex] = dailyAdapter.initialQuestion;
      }
      questionsRef.current = seeded;
      setQuestions(seeded);
      setCurrentIndex(startIndex);
      usedAnswersRef.current = dailyAdapter.initialUsedAnswers;
      setUsedAnswers(dailyAdapter.initialUsedAnswers);
      setOutcomes(dailyAdapter.initialOutcomes);
      remainingMsRef.current = Math.max(0, dailyAdapter.initialRemainingMs);
      setIsTimerUrgent(remainingMsRef.current <= 5_000);
      setTimerResetKey((k) => k + 1);
      setLoading(false);
      return;
    }

    const recentIds = loadRecentQuestionIds(topic.id);

    if (isInfinite) {
      const { seedQuestions } = buildInfiniteSeedQuestions(topic.id, recentIds);
      questionsRef.current = seedQuestions;
      setQuestions(seedQuestions);
      setLoading(false);
      recordRecentQuestions(
        topic.id,
        seedQuestions.map((q) => q.prompt)
      );
      return;
    }

    // Classic Mode: Floors 1–7 come directly from the curated local bank
    // (Floor 7 is dynamically swapped after Floor 6 to predict/trap the user's exact 6 answers)
    const localTower = buildLocalTowerQuestions(topic.id, recentIds);
    questionsRef.current = localTower;
    setQuestions(localTower);
    setLoading(false);
    recordRecentQuestions(
      topic.id,
      localTower.slice(0, 6).map((q) => q.prompt)
    );
  }, [topic.id, runKey, isInfinite, isDaily]);

  // Background adaptive lookahead prefetch for Infinite Mode (strictly Floor 8+ via AI!)
  useEffect(() => {
    if (!isInfinite || loading || finishedRef.current) return;
    if (prefetchInFlightRef.current) return;
    if (questions.length === 0) return;

    // Floors 1–6 are pre-seeded from local bank; Floor 7 is selected predictively in handleSubmit
    // the moment Floor 6 is sealed (this branch is only a safety net if entering Floor 7 without it).
    if (questions.length < LOCAL_BANK_MAX_FLOOR) {
      if (currentIndex >= 6) {
        const asked = questions.map((q) => q.prompt);
        const floor7 = selectPredictiveFloor7Question({
          topicId: topic.id,
          usedAnswers: usedAnswersRef.current,
          askedPrompts: asked,
          askedQuestions: questions,
          alreadyTargetedIds: [],
        });
        setQuestions((prev) => {
          if (prev.some((q) => q.level === LOCAL_BANK_MAX_FLOOR)) return prev;
          const merged = [...prev, floor7].sort((a, b) => a.level - b.level);
          questionsRef.current = merged;
          return merged;
        });
        recordRecentQuestions(topic.id, [floor7.prompt]);
      }
      return;
    }

    // Only start prefetching Floor 8+ once Floor 6 is completed and player has entered Floor 7
    // so AI receives all 6 real answers and the finalized predictive Floor 7 prompt.
    if (currentIndex < 6) return;

    const targetBufferEnd = currentIndex + 4;
    if (questions.length >= targetBufferEnd) return;

    const sessionId = runSessionRef.current;
    const startLevel = questions.length + 1;
    if (startLevel <= LOCAL_BANK_MAX_FLOOR) return;

    const askedPrompts = questions.map((q) => q.prompt);
    const alreadyTargetedIds = questions
      .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
      .map((q) => q.mostObviousCanonicalId);

    prefetchInFlightRef.current = true;
    setIsPrefetching(true);

    const batchCount = 2;

    fetchInfiniteNextQuestions({
      topicId: topic.id,
      startLevel,
      count: batchCount,
      usedAnswers: usedAnswersRef.current,
      askedPrompts,
      alreadyTargetedIds,
      useAiGeneration: settings.useAiGeneration,
    })
      .then((res) => {
        if (runSessionRef.current !== sessionId || finishedRef.current) {
          return;
        }

        let addedPrompts: string[] = [];
        setQuestions((prev) => {
          const merged = mergeUniqueUpcomingQuestions({
            existing: prev,
            incoming: res.questions,
            topicId: topic.id,
            usedAnswers: usedAnswersRef.current,
          });
          if (merged === prev) return prev;
          const prevLevels = new Set(prev.map((q) => q.level));
          addedPrompts = merged
            .filter((q) => !prevLevels.has(q.level))
            .map((q) => q.prompt);
          questionsRef.current = merged;
          return merged;
        });

        if (addedPrompts.length > 0) {
          recordRecentQuestions(topic.id, addedPrompts);
        }
      })
      .finally(() => {
        if (runSessionRef.current === sessionId) {
          prefetchInFlightRef.current = false;
          setIsPrefetching(false);
        }
      });
  }, [
    isInfinite,
    loading,
    questions,
    currentIndex,
    usedAnswers.length,
    topic.id,
    settings.useAiGeneration,
    isPrefetching,
  ]);

  const currentQuestion = questions[currentIndex] ?? null;
  const waitingForNextFloor = isInfinite && !loading && !currentQuestion;

  // Auto-focus answer input on desktop fine-pointer devices only, OR restore focus
  // after an explicit user submission fails validation (once disabled clears in DOM)
  useEffect(() => {
    if (
      !showIntroCover &&
      !loading &&
      !waitingForNextFloor &&
      !isPaused &&
      !isTransitioning &&
      !isValidating
    ) {
      const pendingRefocus = refocusAfterValidationRef.current;
      if (pendingRefocus !== 'none') {
        refocusAfterValidationRef.current = 'none';
        if (pendingRefocus === 'select') {
          inputRef.current?.select();
        }
        inputRef.current?.focus();
        return;
      }
      focusAnswerInputIfDesktop(inputRef.current);
    }
  }, [
    showIntroCover,
    loading,
    waitingForNextFloor,
    isPaused,
    isTransitioning,
    isValidating,
    currentIndex,
  ]);

  const finalizeMatch = useCallback(
    (
      recordedOutcomes: LevelOutcome[],
      finalUsedAnswers?: UsedAnswerRecord[]
    ) => {
      if (finishedRef.current) return;
      finishedRef.current = true;

      const allQuestions = questionsRef.current;
      const byLevel = new Map<number, LevelOutcome>();
      for (const o of recordedOutcomes) {
        byLevel.set(o.level, o);
      }

      let completeOutcomes: LevelOutcome[];

      if (isInfinite) {
        completeOutcomes = [...byLevel.values()].sort(
          (a, b) => a.level - b.level
        );
      } else {
        completeOutcomes = [];
        for (let lvl = 1; lvl <= TOTAL_TOWER_LEVELS; lvl += 1) {
          const existing = byLevel.get(lvl);
          if (existing) {
            completeOutcomes.push(existing);
          } else {
            const q = allQuestions[lvl - 1];
            completeOutcomes.push({
              level: lvl,
              prompt: '',
              difficulty: q?.difficulty ?? getDifficultyForLevel(lvl),
              status: 'unreached',
              timeUsedSeconds: 0,
              timeRemainingSeconds: QUESTION_TIME_LIMIT_SECONDS,
              basePoints: 0,
              speedBonus: 0,
              totalPoints: 0,
              attempts: 0,
            });
          }
        }
      }

      const summary = buildGameSummary({
        gameMode,
        topicId: topic.id,
        topicName: topic.name,
        topicMode: topic.mode,
        outcomes: completeOutcomes,
        questions: allQuestions,
        usedAnswers: finalUsedAnswers ?? usedAnswersRef.current,
      });

      onFinish(summary);
    },
    [gameMode, isInfinite, onFinish, topic.id, topic.mode, topic.name]
  );

  // Handle level timeout
  const handleTimeout = useCallback(() => {
    if (!currentQuestion || isTransitioning || finishedRef.current) return;

    if (dailyAdapter) {
      finishedRef.current = true;
      soundEngine.play('timeout');
      setIsTransitioning(true);
      setFeedback({
        type: 'timeout',
        message: 'Se agotó el tiempo. Fin del Reto Diario.',
      });
      const failedOutcome: LevelOutcome = {
        level: currentQuestion.level,
        prompt: currentQuestion.prompt,
        difficulty: currentQuestion.difficulty,
        status: 'failed',
        timeUsedSeconds: QUESTION_TIME_LIMIT_SECONDS,
        timeRemainingSeconds: 0,
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        attempts: attemptsOnLevel,
      };
      const nextOutcomes = [...outcomes, failedOutcome];
      setOutcomes(nextOutcomes);

      void dailyAdapter.onTimeout().then((res) => {
        transitionTimeoutRef.current = window.setTimeout(() => {
          dailyAdapter.onComplete({
            completedTower: false,
            floorsCompleted:
              res.floorsCompleted ??
              nextOutcomes.filter((o) => o.status === 'completed').length,
            totalTimeMs:
              res.totalTimeMs ??
              nextOutcomes
                .filter((o) => o.status === 'completed')
                .reduce((acc, o) => acc + o.timeUsedSeconds * 1000, 0),
            usedAnswers: usedAnswersRef.current,
            outcomes: nextOutcomes,
          });
        }, 850);
      });
      return;
    }

    soundEngine.play('timeout');
    setIsTransitioning(true);
    const shouldEndRun =
      isInfinite ||
      settings.timeoutMode === 'end-run' ||
      currentIndex >= TOTAL_TOWER_LEVELS - 1;

    setFeedback({
      type: 'timeout',
      message: shouldEndRun
        ? isInfinite
          ? `Se agotó el tiempo. Tu ascenso infinito terminó en el piso ${currentQuestion.level}.`
          : 'Se agotó el tiempo. Fin del ascenso en este nivel.'
        : 'Se agotó el tiempo en este nivel. Avanzando al siguiente...',
    });

    const failedOutcome: LevelOutcome = {
      level: currentQuestion.level,
      prompt: currentQuestion.prompt,
      difficulty: currentQuestion.difficulty,
      status: 'failed',
      timeUsedSeconds: QUESTION_TIME_LIMIT_SECONDS,
      timeRemainingSeconds: 0,
      basePoints: 0,
      speedBonus: 0,
      totalPoints: 0,
      attempts: attemptsOnLevel,
    };

    const nextOutcomes = [...outcomes, failedOutcome];
    setOutcomes(nextOutcomes);

    transitionTimeoutRef.current = window.setTimeout(() => {
      if (shouldEndRun) {
        finalizeMatch(nextOutcomes);
      } else {
        // In Classic "continue" mode, dynamically tailor Floor 7 right after Floor 6
        if (!isInfinite && currentQuestion.level === 6) {
          const firstSix = questionsRef.current.slice(0, 6);
          const predictiveFloor7 = selectPredictiveFloor7Question({
            topicId: topic.id,
            usedAnswers: usedAnswersRef.current,
            askedPrompts: firstSix.map((q) => q.prompt),
            askedQuestions: firstSix,
          });
          setQuestions((prev) => {
            const updated = [...prev.slice(0, 6), predictiveFloor7];
            questionsRef.current = updated;
            return updated;
          });
          recordRecentQuestions(topic.id, [predictiveFloor7.prompt]);
        }

        setCurrentIndex((prev) => prev + 1);
        resetFloorTimer();
        setInputValue('');
        setAttemptsOnLevel(0);
        setFeedback({ type: 'idle' });
        setIsTransitioning(false);
      }
    }, 850);
  }, [
    attemptsOnLevel,
    currentIndex,
    currentQuestion,
    finalizeMatch,
    isInfinite,
    isTransitioning,
    outcomes,
    resetFloorTimer,
    settings.timeoutMode,
    topic.id,
  ]);


  // Escape key opens Pause cleanly (closing Escape is handled by useDialogFocusTrap)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !isPaused &&
        !showIntroCover &&
        !loading &&
        !finishedRef.current
      ) {
        event.preventDefault();
        setIsPaused(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPaused, loading, showIntroCover]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      !currentQuestion ||
      isValidating ||
      isTransitioning ||
      isPaused ||
      finishedRef.current
    ) {
      return;
    }

    const trimmed = inputValue.trim();
    if (!trimmed) {
      setFeedback({
        type: 'invalid',
        message: 'Escribe una respuesta antes de confirmar.',
      });
      setShakeTrigger((n) => n + 1);
      inputRef.current?.focus();
      return;
    }

    setIsValidating(true);
    const nextAttempts = attemptsOnLevel + 1;
    setAttemptsOnLevel(nextAttempts);

    if (dailyAdapter) {
      const serverRes = await dailyAdapter.onSubmitAnswer({
        floor: currentQuestion.level,
        answer: trimmed,
      });
      setIsValidating(false);
      if (finishedRef.current) return;

      if (serverRes.verdict === 'error') {
        refocusAfterValidationRef.current = 'focus';
        setFeedback({ type: 'error', message: serverRes.message });
        return;
      }

      if (serverRes.verdict === 'expired') {
        finishedRef.current = true;
        soundEngine.play('timeout');
        setIsTransitioning(true);
        setFeedback({ type: 'timeout', message: serverRes.message });
        const failedOutcome: LevelOutcome = {
          level: currentQuestion.level,
          prompt: currentQuestion.prompt,
          difficulty: currentQuestion.difficulty,
          status: 'failed',
          timeUsedSeconds: QUESTION_TIME_LIMIT_SECONDS,
          timeRemainingSeconds: 0,
          basePoints: 0,
          speedBonus: 0,
          totalPoints: 0,
          attempts: nextAttempts,
        };
        const nextOutcomes = [...outcomes, failedOutcome];
        setOutcomes(nextOutcomes);
        transitionTimeoutRef.current = window.setTimeout(() => {
          dailyAdapter.onComplete({
            completedTower: false,
            floorsCompleted: nextOutcomes.filter((o) => o.status === 'completed').length,
            totalTimeMs: serverRes.totalTimeMs ?? 0,
            usedAnswers: usedAnswersRef.current,
            outcomes: nextOutcomes,
          });
        }, 850);
        return;
      }

      if (serverRes.verdict === 'duplicate') {
        soundEngine.play('duplicate');
        refocusAfterValidationRef.current = 'select';
        setFeedback({ type: 'duplicate', message: serverRes.message });
        setShakeTrigger((n) => n + 1);
        return;
      }

      if (serverRes.verdict === 'incorrect') {
        soundEngine.play('incorrect');
        refocusAfterValidationRef.current = 'select';
        setFeedback({ type: 'invalid', message: serverRes.message });
        setShakeTrigger((n) => n + 1);
        return;
      }

      // Server-verified correct answer!
      refocusAfterValidationRef.current = 'none';
      const acceptedName = serverRes.acceptedAnswerName ?? trimmed;
      const floorMs = Math.max(0, serverRes.floorTimeMs ?? 0);
      const timeUsedSec = Math.max(1, Math.round(floorMs / 1000));
      const remainingSec = Math.max(0, QUESTION_TIME_LIMIT_SECONDS - timeUsedSec);
      const scoreBreakdown = calculateLevelScore(currentQuestion.level, remainingSec);

      const newUsedRecord: UsedAnswerRecord = {
        level: currentQuestion.level,
        canonicalId: `daily-${currentQuestion.level}-${acceptedName.toLowerCase()}`,
        canonicalName: acceptedName,
        rawInput: trimmed,
        aliases: [],
        questionPrompt: currentQuestion.prompt,
      };
      const nextUsed = [...usedAnswers, newUsedRecord];
      usedAnswersRef.current = nextUsed;
      setUsedAnswers(nextUsed);

      const completedOutcome: LevelOutcome = {
        level: currentQuestion.level,
        prompt: currentQuestion.prompt,
        difficulty: currentQuestion.difficulty,
        status: 'completed',
        acceptedAnswer: acceptedName,
        timeUsedSeconds: timeUsedSec,
        timeRemainingSeconds: remainingSec,
        basePoints: scoreBreakdown.basePoints,
        speedBonus: scoreBreakdown.speedBonus,
        totalPoints: scoreBreakdown.totalPoints,
        attempts: nextAttempts,
      };
      const nextOutcomes = [...outcomes, completedOutcome];
      setOutcomes(nextOutcomes);
      setIsTransitioning(true);
      setInputValue(acceptedName);
      setFeedback({
        type: 'accepted',
        message: acceptedName,
        points: scoreBreakdown.totalPoints,
      });

      if (serverRes.finished || currentIndex >= TOTAL_TOWER_LEVELS - 1) {
        finishedRef.current = true;
        setCelebrateSummit(true);
        soundEngine.play('victory');
        transitionTimeoutRef.current = window.setTimeout(() => {
          dailyAdapter.onComplete({
            completedTower: true,
            floorsCompleted: TOTAL_TOWER_LEVELS,
            totalTimeMs: serverRes.totalTimeMs ?? 0,
            usedAnswers: nextUsed,
            outcomes: nextOutcomes,
          });
        }, 1850);
      } else {
        soundEngine.play('correct');
        const nextQ = serverRes.nextQuestion ?? null;
        if (nextQ) {
          setQuestions((prev) => {
            const copy = [...prev];
            copy[currentIndex + 1] = nextQ;
            questionsRef.current = copy;
            return copy;
          });
        }
        const nextRemMs =
          serverRes.nextRemainingMs ?? QUESTION_TIME_LIMIT_SECONDS * 1000;
        transitionTimeoutRef.current = window.setTimeout(() => {
          setIsCardDismissedForAscent(true);
          setAscendingLevel(currentQuestion.level);
          ascentTimeoutRef.current = window.setTimeout(() => {
            soundEngine.play('levelUp');
            setCurrentIndex((prev) => prev + 1);
            remainingMsRef.current = Math.max(0, nextRemMs);
            setIsTimerUrgent(nextRemMs <= 5_000);
            setTimerResetKey((k) => k + 1);
            setInputValue('');
            setAttemptsOnLevel(0);
            setFeedback({ type: 'idle' });
            setAscendingLevel(null);
            setIsCardDismissedForAscent(false);
            setIsTransitioning(false);
          }, 1220);
        }, 1150);
      }
      return;
    }

    const verdict = await validatePlayerAnswer({
      userAnswer: trimmed,
      question: currentQuestion,
      usedAnswers,
      confidenceThreshold: settings.confidenceThreshold,
    });

    setIsValidating(false);

    if (finishedRef.current) return;

    if (verdict.connectionError) {
      refocusAfterValidationRef.current = 'focus';
      setFeedback({
        type: 'error',
        message: verdict.reason,
      });
      return;
    }

    if (verdict.alreadyUsed) {
      soundEngine.play('duplicate');
      refocusAfterValidationRef.current = 'select';
      setFeedback({
        type: 'duplicate',
        message: verdict.reason,
      });
      setShakeTrigger((n) => n + 1);
      return;
    }

    if (!verdict.isValid) {
      soundEngine.play('incorrect');
      refocusAfterValidationRef.current = 'select';
      setFeedback({
        type: 'invalid',
        message: verdict.reason,
      });
      setShakeTrigger((n) => n + 1);
      return;
    }

    refocusAfterValidationRef.current = 'none';

    // Valid answer!
    const remainingSec = Math.ceil(remainingMsRef.current / 1000);
    const timeUsedSec = Math.max(
      1,
      QUESTION_TIME_LIMIT_SECONDS - remainingSec
    );
    const scoreBreakdown = calculateLevelScore(
      currentQuestion.level,
      remainingSec
    );

    const knownEntry = currentQuestion.knownAnswers.find(
      (k) => k.canonicalId === verdict.canonicalId
    );

    const newUsedRecord: UsedAnswerRecord = {
      level: currentQuestion.level,
      canonicalId: verdict.canonicalId,
      canonicalName: verdict.canonicalAnswer,
      rawInput: trimmed,
      aliases: knownEntry?.aliases ?? [],
      questionPrompt: currentQuestion.prompt,
    };

    const nextUsed = [...usedAnswers, newUsedRecord];
    usedAnswersRef.current = nextUsed;
    setUsedAnswers(nextUsed);

    // After Question 6 completes (both Classic & Infinite), select predictive closed-pool Floor 7
    // from the local bank using the exact 6 answers the player just spent (strictly 1–3 remaining).
    if (currentQuestion.level === 6) {
      const firstSix = questionsRef.current.slice(0, 6);
      const predictiveFloor7 = selectPredictiveFloor7Question({
        topicId: topic.id,
        usedAnswers: nextUsed,
        askedPrompts: firstSix.map((q) => q.prompt),
        askedQuestions: firstSix,
      });
      setQuestions((prev) => {
        const beforeSeven = prev.filter((q) => q.level < LOCAL_BANK_MAX_FLOOR);
        const afterSeven = prev.filter((q) => q.level > LOCAL_BANK_MAX_FLOOR);
        const updated = [...beforeSeven, predictiveFloor7, ...afterSeven].sort(
          (a, b) => a.level - b.level
        );
        questionsRef.current = updated;
        return updated;
      });
      recordRecentQuestions(topic.id, [predictiveFloor7.prompt]);
    }

    const completedOutcome: LevelOutcome = {
      level: currentQuestion.level,
      prompt: currentQuestion.prompt,
      difficulty: currentQuestion.difficulty,
      status: 'completed',
      acceptedAnswer: verdict.canonicalAnswer,
      timeUsedSeconds: timeUsedSec,
      timeRemainingSeconds: remainingSec,
      basePoints: scoreBreakdown.basePoints,
      speedBonus: scoreBreakdown.speedBonus,
      totalPoints: scoreBreakdown.totalPoints,
      attempts: nextAttempts,
    };

    const nextOutcomes = [...outcomes, completedOutcome];
    setOutcomes(nextOutcomes);
    setIsTransitioning(true);
    // Fase 9.1: Keep the exact same card, turn ONLY the <input> light green with canonical full name
    setInputValue(verdict.canonicalAnswer);
    setFeedback({
      type: 'accepted',
      message: verdict.canonicalAnswer,
      points: scoreBreakdown.totalPoints,
    });

    const isSummit = !isInfinite && currentIndex >= TOTAL_TOWER_LEVELS - 1;
    if (isSummit) {
      setCelebrateSummit(true);
      soundEngine.play('victory');
      transitionTimeoutRef.current = window.setTimeout(() => {
        finalizeMatch(nextOutcomes, nextUsed);
      }, 1850);
    } else {
      soundEngine.play('correct');
      // 1) Hold light-green canonical input in same card (~1.15s) -> 2) Dismiss card + ascend visibly -> 3) Next floor
      transitionTimeoutRef.current = window.setTimeout(() => {
        setIsCardDismissedForAscent(true);
        setAscendingLevel(currentQuestion.level);
        ascentTimeoutRef.current = window.setTimeout(() => {
          soundEngine.play('levelUp');
          setCurrentIndex((prev) => prev + 1);
          resetFloorTimer();
          setInputValue('');
          setAttemptsOnLevel(0);
          setFeedback({ type: 'idle' });
          setAscendingLevel(null);
          setIsCardDismissedForAscent(false);
          setIsTransitioning(false);
        }, 1220);
      }, 1150);
    }
  };

  const currentScore = useMemo(
    () => outcomes.reduce((acc, item) => acc + item.totalPoints, 0),
    [outcomes]
  );

  const completedTotal = useMemo(
    () => outcomes.filter((o) => o.status === 'completed').length,
    [outcomes]
  );

  const activeFloorNumber = currentIndex + 1;
  const activeTrapTier = getInfiniteTrapTier(activeFloorNumber);
  const isExtremeFloor = isInfinite && activeFloorNumber >= 11;

  const soloParticipants: TowerSceneParticipant[] = useMemo(() => {
    const devRoster =
      import.meta.env.DEV && devSimultaneousAvatarIds && devSimultaneousAvatarIds.length > 0
        ? devSimultaneousAvatarIds
        : null;
    if (devRoster) {
      return devRoster.map((avatarId, index) => ({
        id: index === 0 ? 'solo' : `dev-peer-${index + 1}`,
        name: index === 0 ? 'Jugador' : `DEV ${index + 1}`,
        avatarId,
        floor: ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber,
        ascendingFromFloor: ascendingLevel,
        ascentTriggerKey: ascendingLevel ?? 0,
        isLocal: index === 0,
      }));
    }
    return [
      {
        id: 'solo',
        name: 'Jugador',
        avatarId: activeAvatarId,
        floor: ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber,
        ascendingFromFloor: ascendingLevel,
        ascentTriggerKey: ascendingLevel ?? 0,
        isLocal: true,
      },
    ];
  }, [activeAvatarId, ascendingLevel, activeFloorNumber, devSimultaneousAvatarIds]);

  const sealedItems: SealedAnswerItem[] = useMemo(
    () =>
      usedAnswers.map((item) => ({
        key: `${item.level}-${item.canonicalId}`,
        canonicalName: item.canonicalName,
        floor: item.level,
      })),
    [usedAnswers]
  );

  const isTimerRunning =
    !showIntroCover &&
    !loading &&
    !waitingForNextFloor &&
    !isPaused &&
    !isValidating &&
    !isTransitioning &&
    Boolean(currentQuestion) &&
    !finishedRef.current;

  const suppressUrgent = isTransitioning || loading || waitingForNextFloor;
  const isUrgent = isTimerUrgent && !suppressUrgent;

  const countdownHeaderLeft = useMemo(
    () => (
      <div className="flex items-center gap-2">
        {isExtremeFloor && <PixelIcon name="flame" size={18} />}
        <span
          className={`font-pixel-title text-xs sm:text-sm px-text-shadow ${
            isExtremeFloor ? 'text-[#F0C66A]' : 'text-[#77D8D5]'
          }`}
        >
          {isInfinite
            ? `PISO ${activeFloorNumber}`
            : `NIVEL ${currentQuestion?.level ?? activeFloorNumber}`}
        </span>
        <span aria-hidden="true" className="text-[#8993A8]">
          ·
        </span>
        <span className="font-pixel-hud text-xl leading-none text-[#D8CCB6] uppercase">
          {currentQuestion?.difficulty ??
            getDifficultyForLevel(activeFloorNumber)}
        </span>
      </div>
    ),
    [
      isExtremeFloor,
      isInfinite,
      activeFloorNumber,
      currentQuestion?.level,
      currentQuestion?.difficulty,
    ]
  );

  const isInputInvalid =
    feedback.type === 'invalid' ||
    feedback.type === 'duplicate' ||
    feedback.type === 'error';

  const inputStateClass =
    feedback.type === 'invalid' ||
    feedback.type === 'duplicate' ||
    feedback.type === 'timeout'
      ? 'rpg-input-error'
      : feedback.type === 'accepted'
        ? 'rpg-input-accepted'
        : '';

  if (showIntroCover) {
    return (
      <TowerCinematicIntro
        topicId={topic.id}
        topic={topic}
        mode={isInfinite ? 'infinite' : 'classic'}
        modeLabel={
          isDaily
            ? (dailyAdapter?.modeLabel ?? 'Reto Diario · Experto')
            : isInfinite
              ? 'Modo Infinito'
              : 'Torre Clásica'
        }
        participants={
          import.meta.env.DEV && devSimultaneousAvatarIds && devSimultaneousAvatarIds.length > 0
            ? devSimultaneousAvatarIds.map((avatarId, index) => ({
                id: index === 0 ? 'solo' : `dev-peer-${index + 1}`,
                name: index === 0 ? 'Jugador' : `DEV ${index + 1}`,
                avatarId,
                floor: 1,
                isLocal: index === 0,
              }))
            : [
                {
                  id: 'solo',
                  name: 'Jugador',
                  avatarId: activeAvatarId,
                  floor: 1,
                  isLocal: true,
                },
              ]
        }
        classicTowerUrlOverride={devClassicTowerUrlOverride}
        unifiedWorldCamera={devUnifiedWorldCamera}
        onComplete={() => {
          if (dailyAdapter?.onStartAfterIntro) {
            if (dailyStartCalledRef.current) return;
            dailyStartCalledRef.current = true;
            setLoading(true);
            setShowIntroCover(false);
            void dailyAdapter.onStartAfterIntro().then((started) => {
              if (!started) {
                setLoading(false);
                onExitToMenu();
                return;
              }
              const idx = Math.max(
                0,
                Math.min(TOTAL_TOWER_LEVELS - 1, started.floor - 1)
              );
              const arr: TowerQuestion[] = [];
              arr[idx] = started.question;
              questionsRef.current = arr;
              setQuestions(arr);
              setCurrentIndex(idx);
              remainingMsRef.current = Math.max(0, started.remainingMs);
              setIsTimerUrgent(remainingMsRef.current <= 5_000);
              setTimerResetKey((k) => k + 1);
              setLoading(false);
            });
            return;
          }
          setShowIntroCover(false);
        }}
      />
    );
  }

  return (
    <div className="app-screen-shell relative h-[100dvh] w-full overflow-hidden bg-[#101426] text-[#F2E8D5] flex flex-col">
      {/* Shared Monumental 16-Bit TowerScene (Independent of mobile virtual keyboard!) */}
      <div className="absolute inset-0 z-0">
        <TowerScene
          topicId={topic.id}
          mode={isInfinite ? 'infinite' : 'classic'}
          participants={soloParticipants}
          focusFloor={ascendingLevel !== null ? ascendingLevel + 1 : activeFloorNumber}
          cameraMode="zoom"
          layout="stage"
          showBackdrop
          dimmed={!isCardDismissedForAscent && !loading}
          isUrgent={isUrgent}
          classicTowerUrlOverride={devClassicTowerUrlOverride}
          unifiedWorldCamera={devUnifiedWorldCamera}
          testId="gameplay-tower-scene"
        />
      </div>

      {/* Retro Game HUD Top Bar */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-3.5 py-2 sm:px-8 sm:py-2.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          {/* Topic Emblem + Floor + Difficulty */}
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="rpg-inset hidden sm:flex h-10 w-10 shrink-0 items-center justify-center">
              <TopicPixelIcon topicId={topic.id} size={24} />
            </div>

            {isInfinite && (
              <span
                className="inline-flex shrink-0 items-center"
                title="Modo Infinito"
              >
                <PixelIcon name="infinity" size={18} />
              </span>
            )}

            <span className="font-pixel-body text-base sm:text-lg font-bold text-[#F2E8D5] truncate px-text-shadow">
              {topic.name}
            </span>

            <span aria-hidden="true" className="text-[#8993A8]">
              ·
            </span>

            <span
              data-testid="hud-floor"
              className={`font-pixel-hud text-xl sm:text-2xl leading-none whitespace-nowrap ${
                isExtremeFloor ? 'text-[#F0C66A]' : 'text-[#77D8D5]'
              }`}
            >
              {isInfinite
                ? `PISO ${activeFloorNumber}`
                : `NIVEL ${Math.min(currentIndex + 1, TOTAL_TOWER_LEVELS)}/7`}
            </span>

            {(currentQuestion || isInfinite) && (
              <>
                <span
                  aria-hidden="true"
                  className="hidden md:inline text-[#8993A8]"
                >
                  ·
                </span>
                <span
                  className={`hidden md:inline font-pixel-hud text-xl leading-none whitespace-nowrap ${
                    isExtremeFloor ? 'text-[#F0C66A]' : 'text-[#AEBAD0]'
                  }`}
                >
                  {(isInfinite
                    ? getInfiniteTierLabel(activeTrapTier)
                    : currentQuestion?.difficulty ?? ''
                  ).toUpperCase()}
                </span>
              </>
            )}
          </div>

          {/* Live Score + Retro Audio & Pause Controls */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="rpg-inset px-3 py-1 text-right">
              <span className="block font-pixel-hud text-sm leading-none tracking-[0.14em] text-[#AEBAD0]">
                PTS
              </span>
              <span
                data-testid="live-score"
                className="font-pixel-hud text-2xl leading-none text-[#F0C66A]"
              >
                {currentScore}
              </span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleSound();
              }}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
            </button>

            <button
              type="button"
              onClick={() => setIsPaused(true)}
              aria-label="Pausar partida"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name="pause" size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Arena Overlay (Reference 1792x850 Composition: Tower Upper-Center, Card Bottom-Left, Sealed Right) */}
      <main
        className="keyboard-safe-main landscape-compact-main pointer-events-none relative z-10 mx-auto flex w-full max-w-[1180px] flex-1 flex-col justify-end px-3 sm:px-6 lg:px-10 transition-[padding] duration-150"
        style={{
          paddingBottom:
            !isDesktopLg && isKeyboardOpen
              ? `${Math.max(12, keyboardInset + 8)}px`
              : '20px',
        }}
      >
        {!loading && currentQuestion && (
          <p role="status" aria-live="polite" className="sr-only">
            {isInfinite
              ? `Piso ${activeFloorNumber}, dificultad ${currentQuestion.difficulty}.`
              : `Nivel ${currentQuestion.level} de ${TOTAL_TOWER_LEVELS}, dificultad ${currentQuestion.difficulty}.`}
          </p>
        )}
        {loading ? (
          <div className="rpg-panel pointer-events-auto mx-auto my-auto flex max-w-md flex-col items-center justify-center px-8 py-12 text-center">
            <PixelIcon name="hourglass" size={40} className="animate-px-float" />
            <h2 className="mt-5 font-pixel-title text-sm sm:text-base leading-relaxed text-[#F0C66A] px-text-shadow">
              CONSTRUYENDO TORRE DE {topic.name.toUpperCase()}
            </h2>
            <p className="mt-3 font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
              Preparando siete pisos progresivos sin contradicciones...
            </p>
          </div>
        ) : !isCardDismissedForAscent ? (
          <div className="pointer-events-auto flex w-full flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            {/* BOTTOM-LEFT QUESTION CARD (Same card kept on accepted; ONLY <input> turns light green!) */}
            <section
              aria-label="Pregunta actual y respuesta"
              className={`flex w-full flex-col bg-[#151B32]/95 p-3.5 sm:p-5 lg:max-w-[580px] ${
                isExtremeFloor ? 'rpg-panel-gold' : 'rpg-panel-cyan'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <LocalCountdownDisplay
                    resetKey={timerResetKey}
                    isRunning={isTimerRunning}
                    isWaiting={waitingForNextFloor}
                    suppressUrgent={suppressUrgent}
                    remainingMsRef={remainingMsRef}
                    onTimeout={handleTimeout}
                    onUrgentChange={setIsTimerUrgent}
                    headerLeft={countdownHeaderLeft}
                    timerTextClass={
                      isExtremeFloor ? 'text-[#F0C66A]' : 'text-[#77D8D5]'
                    }
                    barTheme={isExtremeFloor ? 'extreme' : 'classic'}
                  />
                </div>
                {!isDesktopLg && (
                  <div className="shrink-0 self-start">
                    <TowerSealedAnswersWidget
                      items={sealedItems}
                      variant="mobile"
                      isKeyboardOpen={isKeyboardOpen}
                    />
                  </div>
                )}
              </div>

              {waitingForNextFloor ? (
                <div
                  data-testid="forging-next-floor"
                  className="my-8 flex flex-col items-center justify-center text-center"
                >
                  <PixelIcon
                    name="hourglass"
                    size={36}
                    className="animate-px-float"
                  />
                  <h2 className="mt-4 font-pixel-title text-sm sm:text-base leading-relaxed text-[#F0C66A] px-text-shadow">
                    FORJANDO EL PISO {activeFloorNumber}...
                  </h2>
                  <p className="mt-2 max-w-sm font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                    Analizando tus respuestas gastadas para preparar la siguiente trampa. El reloj está pausado.
                  </p>
                </div>
              ) : currentQuestion ? (
                <>
                  {/* Protagonist Question Text inside Recessed Dialogue Box */}
                  <div className="rpg-inset landscape-compact-question mt-2.5 mb-3 sm:mt-3.5 sm:mb-4 flex items-center px-3.5 py-2.5 sm:px-4 sm:py-3.5">
                    <h1
                      data-testid="question-prompt"
                      className="font-pixel-body text-[15px] sm:text-[18px] font-bold leading-snug text-[#FFFDF7]"
                    >
                      {currentQuestion.prompt}
                    </h1>
                  </div>

                  {/* Retro Answer Input Form */}
                  <form
                    ref={formRef}
                    onSubmit={handleSubmit}
                    className={`keyboard-scroll-target ${isFormShaking ? 'animate-shake' : ''}`.trim()}
                  >
                    <label htmlFor="answer-input" className="sr-only">
                      Escribe tu respuesta para el{' '}
                      {isInfinite ? 'piso' : 'nivel'} {currentQuestion.level}
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        ref={inputRef}
                        id="answer-input"
                        data-correct={feedback.type === 'accepted' ? 'true' : 'false'}
                        type="text"
                        enterKeyHint="send"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        readOnly={feedback.type === 'accepted'}
                        disabled={isValidating || (isTransitioning && feedback.type !== 'accepted') || isPaused}
                        aria-invalid={isInputInvalid || undefined}
                        aria-describedby="gameplay-feedback-banner"
                        value={inputValue}
                        onFocus={ensureFormVisible}
                        onChange={(e) => {
                          setInputValue(e.target.value);
                          if (
                            feedback.type === 'invalid' ||
                            feedback.type === 'duplicate' ||
                            feedback.type === 'error'
                          ) {
                            setFeedback({ type: 'idle' });
                          }
                        }}
                        placeholder="Escribe tu respuesta..."
                        className={`min-h-[46px] sm:min-h-[50px] flex-1 px-3.5 py-2 text-base sm:text-lg font-semibold transition-colors duration-200 disabled:opacity-60 ${
                          feedback.type === 'accepted'
                            ? 'border-2 border-[#166534] bg-[#86EFAC] font-bold text-[#080B16] shadow-[inset_2px_2px_0_rgba(255,255,255,0.45)]'
                            : `rpg-input ${inputStateClass}`
                        }`}
                      />

                      <button
                        type="submit"
                        disabled={isValidating || isTransitioning || isPaused}
                        className="rpg-btn rpg-btn-gold min-h-[46px] sm:min-h-[50px] px-4 py-2 font-pixel-title text-xs tracking-wider shrink-0"
                      >
                        {isValidating ? (
                          <>
                            <PixelIcon
                              name="hourglass"
                              size={16}
                              tone="dark"
                              className="animate-px-float"
                            />
                            VALIDANDO
                          </>
                        ) : (
                          <>
                            CONFIRMAR
                            <PixelIcon name="send" size={15} tone="dark" />
                          </>
                        )}
                      </button>
                    </div>
                    <div className="mt-1.5 flex justify-end">
                      <button
                        type="button"
                        data-testid="classic-surrender-btn"
                        disabled={isValidating || isTransitioning || isPaused}
                        onClick={() => setConfirmSurrenderOpen(true)}
                        className="px-1 py-0.5 font-pixel-title text-[11px] uppercase tracking-wider text-[#F2ACA6] transition-colors hover:text-[#FF7A7A] disabled:opacity-40"
                      >
                        Rendirse
                      </button>
                    </div>
                  </form>

                  {/* Error / Duplicate / Timeout Inline Feedback ONLY (accepted shows exclusively in green input!) */}
                  {feedback.type !== 'idle' && feedback.type !== 'accepted' && (
                    <div
                      id="gameplay-feedback-banner"
                      aria-live="polite"
                      className="mt-2.5 flex items-center"
                    >
                      {feedback.type === 'invalid' && (
                        <div className="rpg-panel-coral flex w-full items-center gap-2 px-3.5 py-2 font-pixel-body text-xs sm:text-sm font-medium text-[#F2ACA6]">
                          <PixelIcon name="cross" size={16} />
                          <span>{feedback.message}</span>
                        </div>
                      )}
                      {feedback.type === 'duplicate' && (
                        <div className="rpg-panel-gold flex w-full items-center gap-2 px-3.5 py-2 font-pixel-body text-xs sm:text-sm font-medium text-[#FCE6A6]">
                          <PixelIcon name="alert" size={16} />
                          <span>{feedback.message}</span>
                        </div>
                      )}
                      {feedback.type === 'error' && (
                        <div className="rpg-panel-cyan flex w-full items-center gap-2 px-3.5 py-2 font-pixel-body text-xs sm:text-sm font-medium text-[#77D8D5]">
                          <PixelIcon name="alert" size={16} />
                          <span>{feedback.message}</span>
                        </div>
                      )}
                      {feedback.type === 'timeout' && (
                        <div className="rpg-panel-coral flex w-full items-center gap-2 px-3.5 py-2 font-pixel-body text-xs sm:text-sm font-bold text-[#F2ACA6]">
                          <PixelIcon name="clock" size={16} />
                          <span>{feedback.message}</span>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : null}
            </section>

            {/* DESKTOP RIGHT PANEL: RESPUESTAS SELLADAS */}
            {isDesktopLg && (
              <div data-testid="used-answers-list">
                <TowerSealedAnswersWidget
                  items={sealedItems}
                  variant="desktop"
                  emptyLabel="Aún no has sellado ninguna respuesta. Las que aciertes quedarán bloqueadas aquí."
                />
              </div>
            )}
          </div>
        ) : null}
      </main>

      {/* Retro RPG Pause Dialogue Modal */}
      {isPaused && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsPaused(false);
          }}
          className="modal-viewport-overlay fixed inset-x-0 z-50 flex items-start sm:items-center justify-center bg-[#080B16]/82 p-4 overflow-y-auto"
        >
          <div
            ref={pauseDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-modal-title"
            className="rpg-panel my-auto w-full max-w-sm p-5 sm:p-6"
          >
            <h2
              id="pause-modal-title"
              className="font-pixel-title text-base sm:text-lg text-[#F0C66A] px-text-shadow"
            >
              PARTIDA EN PAUSA
            </h2>
            <p className="mt-2 font-pixel-hud text-xl text-[#D8CCB6]">
              {topic.name.toUpperCase()} ·{' '}
              {isInfinite
                ? `INFINITO P${activeFloorNumber}`
                : `NIVEL ${currentIndex + 1}/7`}{' '}
              · {currentScore} PTS
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setIsPaused(false)}
                className="rpg-btn rpg-btn-gold min-h-[48px] w-full px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon
                  name="play"
                  size={16}
                  paletteOverrides={{ y: '#101426', g: '#101426', O: '#080B16', d: '#101426' }}
                />
                REANUDAR
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPaused(false);
                  onRestartRun();
                }}
                className="rpg-btn rpg-btn-slate min-h-[44px] w-full px-4 py-2 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="restart" size={16} />
                Reiniciar torre
              </button>

              <div className="mt-1 border-t-2 border-[#394D70] pt-3 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsPaused(false);
                    const alreadyRecorded =
                      currentQuestion &&
                      outcomes.some((o) => o.level === currentQuestion.level);
                    const finalOutcomes =
                      currentQuestion && !alreadyRecorded
                        ? [
                            ...outcomes,
                            {
                              level: currentQuestion.level,
                              prompt: currentQuestion.prompt,
                              difficulty: currentQuestion.difficulty,
                              status: 'failed' as const,
                              timeUsedSeconds: Math.max(
                                1,
                                QUESTION_TIME_LIMIT_SECONDS -
                                  Math.ceil(remainingMsRef.current / 1000)
                              ),
                              timeRemainingSeconds: Math.ceil(
                                remainingMsRef.current / 1000
                              ),
                              basePoints: 0,
                              speedBonus: 0,
                              totalPoints: 0,
                              attempts: attemptsOnLevel,
                            },
                          ]
                        : outcomes;
                    finalizeMatch(finalOutcomes, usedAnswers);
                  }}
                  className="rpg-btn rpg-btn-danger min-h-[44px] w-full px-4 py-2 font-pixel-body text-base font-bold"
                >
                  <PixelIcon name="flag" size={16} />
                  Terminar y ver resultados
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPaused(false);
                    onExitToMenu();
                  }}
                  className="rpg-btn rpg-btn-slate min-h-[44px] w-full px-4 py-2 font-pixel-body text-sm font-bold text-[#D8CCB6]"
                >
                  Volver al menú principal
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmSurrenderOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar rendición"
          data-testid="classic-surrender-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SEGURO QUE QUIERES RENDIRTE?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si te rindes ahora, terminará tu ascenso actual y pasarás a la pantalla de resultados.
            </p>
            {surrenderError && (
              <p
                data-testid="surrender-error-msg"
                className="mt-3 font-pixel-body text-sm text-[#F2ACA6]"
              >
                {surrenderError}
              </p>
            )}
            <div className="mt-4 flex justify-center gap-3">
              <button
                type="button"
                data-testid="classic-surrender-cancel-btn"
                disabled={isSurrendering}
                onClick={() => {
                  setSurrenderError(null);
                  setConfirmSurrenderOpen(false);
                }}
                className="rpg-btn rpg-btn-slate px-4 py-2 font-pixel-title text-xs"
              >
                CANCELAR
              </button>
              <button
                type="button"
                data-testid="classic-surrender-confirm-btn"
                disabled={isSurrendering}
                onClick={() => {
                  if (dailyAdapter?.onSurrender) {
                    if (isSurrendering) return;
                    setIsSurrendering(true);
                    setSurrenderError(null);
                    void dailyAdapter
                      .onSurrender()
                      .then((res) => {
                        if (!res.ok) {
                          setSurrenderError(
                            res.error ||
                              'No se pudo abandonar el intento. Verifica tu conexión.'
                          );
                          return;
                        }
                        finishedRef.current = true;
                        setConfirmSurrenderOpen(false);
                        const finalOutcomes: LevelOutcome[] =
                          currentQuestion &&
                          !outcomes.some((o) => o.level === currentQuestion.level)
                            ? [
                                ...outcomes,
                                {
                                  level: currentQuestion.level,
                                  prompt: currentQuestion.prompt,
                                  difficulty: currentQuestion.difficulty,
                                  status: 'failed',
                                  timeUsedSeconds: 0,
                                  timeRemainingSeconds: 0,
                                  basePoints: 0,
                                  speedBonus: 0,
                                  totalPoints: 0,
                                  attempts: attemptsOnLevel,
                                },
                              ]
                            : outcomes;
                        dailyAdapter.onComplete({
                          completedTower: false,
                          floorsCompleted:
                            res.floorsCompleted ??
                            finalOutcomes.filter((o) => o.status === 'completed')
                              .length,
                          totalTimeMs: res.totalTimeMs ?? 0,
                          usedAnswers: usedAnswersRef.current,
                          outcomes: finalOutcomes,
                        });
                      })
                      .finally(() => {
                        setIsSurrendering(false);
                      });
                    return;
                  }
                  setConfirmSurrenderOpen(false);
                  if (!currentQuestion) {
                    onExitToMenu();
                    return;
                  }
                  const alreadyRecorded = outcomes.some(
                    (o) => o.level === currentQuestion.level
                  );
                  const finalOutcomes: LevelOutcome[] = !alreadyRecorded
                    ? [
                        ...outcomes,
                        {
                          level: currentQuestion.level,
                          prompt: currentQuestion.prompt,
                          difficulty: currentQuestion.difficulty,
                          status: 'failed',
                          timeUsedSeconds: 0,
                          timeRemainingSeconds: 0,
                          basePoints: 0,
                          speedBonus: 0,
                          totalPoints: 0,
                          attempts: attemptsOnLevel,
                        },
                      ]
                    : outcomes;
                  finalizeMatch(finalOutcomes, usedAnswers);
                }}
                className="rpg-btn rpg-btn-danger px-4 py-2 font-pixel-title text-xs"
              >
                {isSurrendering ? 'SALIENDO...' : 'SÍ, RENDIRSE'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
